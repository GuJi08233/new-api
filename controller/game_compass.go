package controller

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/middleware"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/compass"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
	"github.com/samber/hot"
	"github.com/tidwall/gjson"
)

const (
	gameCompass = "compass"
	// Credit only time supported by the number of cells on the completed board.
	compassMinCellTime    = 250 * time.Millisecond
	compassSecondsPerCell = 15
)

func init() {
	registerGame(&gameDefinition{
		Key:  gameCompass,
		Kind: operation_setting.GameKindSkill,
		Info: func(ctx *gameContext) (gin.H, error) {
			ctx.Header("Cache-Control", "no-store")
			info, err := skillInfo(ctx, gameCompass, ctx.Setting.Compass)
			if err != nil {
				return nil, err
			}
			info["levels"] = compass.Levels
			return info, nil
		},
		Routes: func(group *gin.RouterGroup) {
			group.GET("/state", middleware.GamePollRateLimit("compass-state"), GetCompassState)
			group.POST("/start", middleware.GamePlayRateLimit("compass-start"), StartCompass)
			limit := middleware.GamePlayRateLimit("compass-finish")
			group.POST("/finish", limit, FinishCompass)
			group.POST("/submit", limit, FinishCompass)
		},
	})
}

type compassState struct {
	compass.Puzzle
	StartedAtNS int64 `json:"started_at_ns"`
}

// Session IDs may be reused when a database is replaced. Only a clock
// belonging to this user's exact round can constrain its persisted times.
type compassClockKey struct {
	userID, sessionID int
	seed              int64
}

func compassClockFor(session *model.GameSession) compassClockKey {
	return compassClockKey{session.UserId, session.Id, session.Seed}
}

// A bounded LRU retains the monotonic reading for live rounds. After
// eviction or restart the two persisted clocks still constrain play.
var compassStarts = hot.NewHotCache[compassClockKey, time.Time](hot.LRU, 16384).Build()

type compassWindow struct {
	start, deadline time.Time // persisted wall clock
	local           time.Time // optional monotonic reading
}

func (s compassState) window(session *model.GameSession) compassWindow {
	start := time.Unix(0, s.StartedAtNS)
	deadline := start.Add(skillSessionTTL * time.Second)
	if session.CreatedAt < start.Unix() {
		// The coarse timestamp includes the whole last second.
		deadline = time.Unix(session.CreatedAt+skillSessionTTL, int64(time.Second-1))
	} else if session.CreatedAt > start.Unix() {
		start = time.Unix(session.CreatedAt, 0)
	}
	local, _, _ := compassStarts.Get(compassClockFor(session))
	return compassWindow{start: start, deadline: deadline, local: local}
}

func (w compassWindow) elapsed(now time.Time) time.Duration {
	elapsed := now.Sub(w.start)
	if !w.local.IsZero() {
		elapsed = min(elapsed, now.Sub(w.local))
	}
	return elapsed
}

// A clock adjustment during upload or lock contention can change which
// deadline comes first. Check both against the same fresh reading.
func (w compassWindow) expired() bool {
	now := time.Now()
	return now.After(w.deadline) || w.elapsed(now) < 0 ||
		(!w.local.IsZero() && now.Sub(w.local) > skillSessionTTL*time.Second)
}

func (s compassState) view(id int) gin.H {
	return gin.H{"session_id": id, "level": s.Level, "size": s.Size, "compasses": s.Compasses}
}

// Match names exactly, including escaped spellings. Consume each target
// only once so duplicate fields cannot collapse during unmarshalling.
func compassFields(raw string, targets map[string]any, stored bool) bool {
	if len(raw) > gameRequestMaxBytes || !gjson.Valid(raw) {
		return false
	}
	obj := gjson.Parse(raw)
	if !obj.IsObject() {
		return false
	}
	ok := true
	seen := make(map[string]bool, len(targets))
	obj.ForEach(func(key, value gjson.Result) bool {
		name := key.String()
		if seen[name] {
			ok = false
			return false
		}
		seen[name] = true
		target, known := targets[name]
		if !known {
			// Private metadata on persisted sessions never enters the view.
			ok = stored
			return ok
		}
		delete(targets, name)
		// The integer decoder accepts null and -0 as zero. Reject both
		// literally, including inside a matrix, before decoding into ints.
		switch target.(type) {
		case *[][]int:
			ok = value.IsArray() && !strings.Contains(value.Raw, "null") && !strings.Contains(value.Raw, "-") &&
				strings.Count(value.Raw, "[") <= compass.MaxSize+1 &&
				strings.Count(value.Raw, ",") < compass.MaxSize*compass.MaxSize
		case *[]json.RawMessage:
			ok = value.IsArray() && strings.Count(value.Raw, "{") <= compass.MaxCompasses
		default:
			ok = value.Type == gjson.Number && value.Raw != "-0"
		}
		ok = ok && common.UnmarshalJsonStr(value.Raw, target) == nil
		return ok
	})
	return ok && len(targets) == 0
}

func decodeCompassRequest(c *gin.Context, fields map[string]any) bool {
	body, err := io.ReadAll(http.MaxBytesReader(c.Writer, c.Request.Body, gameRequestMaxBytes))
	return err == nil && compassFields(string(body), fields, false)
}

func loadCompassState(c *gin.Context, session *model.GameSession) *compassState {
	var state compassState
	var raw []json.RawMessage
	ok := compassFields(session.State, map[string]any{
		"level": &state.Level, "size": &state.Size, "compasses": &raw, "started_at_ns": &state.StartedAtNS,
	}, true)
	if ok && len(raw) <= compass.MaxCompasses {
		state.Compasses = make([]compass.Compass, len(raw))
		for i, data := range raw {
			a := &state.Compasses[i]
			if !compassFields(string(data), map[string]any{
				"row": &a.Row, "col": &a.Col, "north": &a.North, "south": &a.South, "east": &a.East, "west": &a.West,
			}, false) {
				ok = false
				break
			}
		}
	}
	if !ok || state.StartedAtNS <= 0 || session.CreatedAt <= 0 || !state.Valid() {
		common.ApiErrorI18n(c, i18n.MsgGamePlayFailed)
		return nil
	}
	return &state
}

func StartCompass(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gameCompass) {
		return
	}
	var level int
	if !decodeCompassRequest(c, map[string]any{"level": &level}) || compass.Size(level) == 0 {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	userID := c.GetInt("id")
	if !passGamePlayTurnstile(c, operation_setting.GetGameSetting(), gameCompass, userID) {
		return
	}
	seed, err := newGameSeed()
	var state compassState
	if err == nil {
		state.Puzzle, _, err = compass.Generate(level, seed)
	}
	var session *model.GameSession
	if err == nil {
		session, err = model.CreateTimedGameSession(userID, gameCompass, seed, func(start time.Time) (string, error) {
			state.StartedAtNS = start.UnixNano()
			data, err := common.Marshal(state)
			return string(data), err
		})
	}
	if err != nil {
		common.SysError(fmt.Sprintf("failed to start compass for user %d: %v", userID, err))
		common.ApiErrorI18n(c, i18n.MsgGameStartFailed)
		return
	}
	compassStarts.Set(compassClockFor(session), time.Now())
	common.ApiSuccess(c, state.view(session.Id))
}

func GetCompassState(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gameCompass) {
		return
	}
	session, err := model.GetResumableSkillSession(c.GetInt("id"), gameCompass)
	if err != nil {
		common.ApiErrorI18n(c, i18n.MsgGamePlayFailed)
		return
	}
	if session == nil || session.CreatedAt < common.GetTimestamp()-skillSessionTTL {
		common.ApiSuccess(c, gin.H{"session": nil})
		return
	}
	state := loadCompassState(c, session)
	if state == nil {
		return
	}
	if state.window(session).expired() {
		common.ApiSuccess(c, gin.H{"session": nil})
		return
	}
	common.ApiSuccess(c, gin.H{"session": state.view(session.Id)})
}

func FinishCompass(c *gin.Context) {
	// Never count time spent uploading or waiting for database locks as play.
	submittedAt := time.Now()
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gameCompass) {
		return
	}
	var id int
	var answer [][]int
	if !decodeCompassRequest(c, map[string]any{
		"session_id": &id, "grid": &answer,
	}) || id <= 0 || len(answer) == 0 {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	userID := c.GetInt("id")
	session, err := model.GetLatestGameSession(userID, gameCompass)
	// A previous receipt remains replayable. Older playing rows left by
	// competing starts may never be played, even after the latest win.
	if err == nil && session != nil && session.Id > id {
		session, err = model.GetUserGameSession(userID, gameCompass, id)
		if err == nil && session.Status != model.GameSessionStatusFinished {
			err = model.ErrGameSessionNotFound
		}
	}
	if errors.Is(err, model.ErrGameSessionNotFound) || (err == nil && (session == nil || session.Id != id)) {
		common.ApiErrorI18n(c, i18n.MsgGameSessionNotFound)
		return
	}
	if err != nil {
		respondGameFinishRetry(c)
		return
	}
	state := loadCompassState(c, session)
	if state == nil {
		return
	}
	window := state.window(session)
	elapsed := window.elapsed(submittedAt)
	if session.Status == model.GameSessionStatusPlaying && (elapsed < 0 || window.expired()) {
		common.ApiErrorI18n(c, i18n.MsgGameSessionExpired)
		return
	}
	// Recheck the submitted partition before returning even a settled receipt.
	if !compass.Verify(state.Puzzle, answer) {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	rule := operation_setting.GetGameSetting().Compass
	var result gin.H
	switch session.Status {
	case model.GameSessionStatusFinished:
		result, err = skillSettledView(c, session, rule)
		if err != nil {
			respondGameFinishRetry(c)
			return
		}
	case model.GameSessionStatusPlaying:
		count := state.Size * state.Size
		if elapsed < time.Duration(count)*compassMinCellTime {
			common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
			return
		}
		result = settleSkillSession(c, "罗盘分区", rule, session, skillOutcome{
			Deadline: window.deadline,
			Expired:  window.expired,
			Score:    state.Level,
			Seconds:  min(int(elapsed/time.Second), count*compassSecondsPerCell),
			Detail:   gin.H{"level": state.Level, "size": state.Size, "won": true},
		})
		if result == nil {
			return
		}
	default:
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	compassStarts.Delete(compassClockFor(session))
	view := gin.H{}
	for _, key := range []string{"session_id", "score", "reward", "limited_by", "progress", "balance", "best_score", "rule", "free_daily_limit"} {
		view[key] = result[key]
	}
	common.ApiSuccess(c, view)
}
