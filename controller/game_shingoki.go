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
	"github.com/QuantumNous/new-api/pkg/shingoki"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
	"github.com/samber/hot"
	"github.com/tidwall/gjson"
)

const (
	gameShingoki = "shingoki"
	// Credit only time supported by the number of edges in the verified loop.
	shingokiMinEdgeTime    = 250 * time.Millisecond
	shingokiSecondsPerEdge = 15
)

func init() {
	registerGame(&gameDefinition{
		Key:  gameShingoki,
		Kind: operation_setting.GameKindSkill,
		Info: func(ctx *gameContext) (gin.H, error) {
			ctx.Header("Cache-Control", "no-store")
			info, err := skillInfo(ctx, gameShingoki, ctx.Setting.Shingoki)
			if err != nil {
				return nil, err
			}
			info["levels"] = shingoki.Levels
			return info, nil
		},
		Routes: func(group *gin.RouterGroup) {
			group.GET("/state", middleware.GamePollRateLimit("shingoki-state"), GetShingokiState)
			group.POST("/start", middleware.GamePlayRateLimit("shingoki-start"), StartShingoki)
			limit := middleware.GamePlayRateLimit("shingoki-finish")
			group.POST("/finish", limit, FinishShingoki)
			group.POST("/submit", limit, FinishShingoki)
		},
	})
}

type shingokiState struct {
	shingoki.Puzzle
	StartedAtNS int64 `json:"started_at_ns"`
}

// Session IDs may be reused when a database is replaced. Only a clock
// belonging to this user's exact round can constrain its persisted times.
type shingokiClockKey struct {
	userID, sessionID int
	seed              int64
}

func shingokiClockFor(session *model.GameSession) shingokiClockKey {
	return shingokiClockKey{session.UserId, session.Id, session.Seed}
}

// A bounded LRU retains the monotonic reading for live rounds. After
// eviction or restart the two persisted clocks still constrain play.
var shingokiStarts = hot.NewHotCache[shingokiClockKey, time.Time](hot.LRU, 16384).Build()

type shingokiWindow struct {
	start, deadline time.Time // persisted wall clock
	local           time.Time // optional monotonic reading
}

func (s shingokiState) window(session *model.GameSession) shingokiWindow {
	start := time.Unix(0, s.StartedAtNS)
	deadline := start.Add(skillSessionTTL * time.Second)
	if session.CreatedAt < start.Unix() {
		// The coarse timestamp includes the whole last second.
		deadline = time.Unix(session.CreatedAt+skillSessionTTL, int64(time.Second-1))
	} else if session.CreatedAt > start.Unix() {
		start = time.Unix(session.CreatedAt, 0)
	}
	local, _, _ := shingokiStarts.Get(shingokiClockFor(session))
	return shingokiWindow{start: start, deadline: deadline, local: local}
}

func (w shingokiWindow) elapsed(now time.Time) time.Duration {
	elapsed := now.Sub(w.start)
	if !w.local.IsZero() {
		elapsed = min(elapsed, now.Sub(w.local))
	}
	return elapsed
}

// A clock adjustment during upload or lock contention can change which
// deadline comes first. Check both against the same fresh reading.
func (w shingokiWindow) expired() bool {
	now := time.Now()
	return now.After(w.deadline) || w.elapsed(now) < 0 ||
		(!w.local.IsZero() && now.Sub(w.local) > skillSessionTTL*time.Second)
}

func (s shingokiState) view(id int) gin.H {
	return gin.H{"session_id": id, "level": s.Level, "size": s.Size, "clues": s.Clues}
}

// Match names exactly, including escaped spellings. Consume each target
// only once so duplicate fields cannot collapse during unmarshalling.
// All public inputs are unsigned integers or binary matrices.
func shingokiFields(raw string, targets map[string]any, stored bool) bool {
	if len(raw) > gameRequestMaxBytes || !gjson.Valid(raw) {
		return false
	}
	obj := gjson.Parse(raw)
	if !obj.IsObject() {
		return false
	}
	// Bound slice allocations before decoding. The largest matrix
	// contains (n+1) rows and n*(n+1) binary entries.
	const width = shingoki.MaxSize + 1
	ok := true
	obj.ForEach(func(key, value gjson.Result) bool {
		name := key.String()
		target, known := targets[name]
		if !known {
			// Ignore private metadata on persisted rounds only.
			ok = stored
			return ok
		}
		ok = target != nil && !strings.Contains(value.Raw, "null") && !strings.Contains(value.Raw, "-") &&
			(stored || strings.Count(value.Raw, "[") <= width+1 && strings.Count(value.Raw, ",") < shingoki.MaxSize*width) &&
			common.UnmarshalJsonStr(value.Raw, target) == nil
		targets[name] = nil
		return ok
	})
	return ok
}

func decodeShingokiRequest(c *gin.Context, fields map[string]any) bool {
	body, err := io.ReadAll(http.MaxBytesReader(c.Writer, c.Request.Body, gameRequestMaxBytes))
	return err == nil && shingokiFields(string(body), fields, false)
}

func loadShingokiState(c *gin.Context, session *model.GameSession) *shingokiState {
	var state shingokiState
	var clues []json.RawMessage
	ok := shingokiFields(session.State, map[string]any{
		"level": &state.Level, "size": &state.Size, "clues": &clues, "started_at_ns": &state.StartedAtNS,
	}, true)
	if !ok || state.StartedAtNS <= 0 || session.CreatedAt <= 0 ||
		state.Size <= 0 || state.Size != shingoki.Size(state.Level) || len(clues) > (state.Size+1)*(state.Size+1) {
		common.ApiErrorI18n(c, i18n.MsgGamePlayFailed)
		return nil
	}
	state.Clues = make([]shingoki.Clue, 0, len(clues))
	for _, raw := range clues {
		// Missing row or column must not silently become zero.
		clue := shingoki.Clue{Row: -1, Col: -1}
		if !shingokiFields(string(raw), map[string]any{
			"row": &clue.Row, "col": &clue.Col, "color": &clue.Color, "value": &clue.Value,
		}, false) {
			common.ApiErrorI18n(c, i18n.MsgGamePlayFailed)
			return nil
		}
		state.Clues = append(state.Clues, clue)
	}
	if !state.Valid() {
		common.ApiErrorI18n(c, i18n.MsgGamePlayFailed)
		return nil
	}
	return &state
}

func StartShingoki(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gameShingoki) {
		return
	}
	var level int
	if !decodeShingokiRequest(c, map[string]any{"level": &level}) || shingoki.Size(level) == 0 {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	userID := c.GetInt("id")
	if !passGamePlayTurnstile(c, operation_setting.GetGameSetting(), gameShingoki, userID) {
		return
	}
	seed, err := newGameSeed()
	var state shingokiState
	if err == nil {
		state.Puzzle, _, err = shingoki.Generate(level, seed)
	}
	var session *model.GameSession
	if err == nil {
		session, err = model.CreateTimedGameSession(userID, gameShingoki, seed, func(start time.Time) (string, error) {
			state.StartedAtNS = start.UnixNano()
			data, err := common.Marshal(state)
			return string(data), err
		})
	}
	if err != nil {
		common.SysError(fmt.Sprintf("failed to start shingoki for user %d: %v", userID, err))
		common.ApiErrorI18n(c, i18n.MsgGameStartFailed)
		return
	}
	shingokiStarts.Set(shingokiClockFor(session), time.Now())
	common.ApiSuccess(c, state.view(session.Id))
}

func GetShingokiState(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gameShingoki) {
		return
	}
	session, err := model.GetResumableSkillSession(c.GetInt("id"), gameShingoki)
	if err != nil {
		common.ApiErrorI18n(c, i18n.MsgGamePlayFailed)
		return
	}
	if session == nil || session.CreatedAt < common.GetTimestamp()-skillSessionTTL {
		common.ApiSuccess(c, gin.H{"session": nil})
		return
	}
	state := loadShingokiState(c, session)
	if state == nil {
		return
	}
	if state.window(session).expired() {
		common.ApiSuccess(c, gin.H{"session": nil})
		return
	}
	common.ApiSuccess(c, gin.H{"session": state.view(session.Id)})
}

func FinishShingoki(c *gin.Context) {
	// Never count time spent uploading or waiting for database locks as play.
	submittedAt := time.Now()
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gameShingoki) {
		return
	}
	var id int
	var level, size *int
	var answer shingoki.Edges
	if !decodeShingokiRequest(c, map[string]any{
		"session_id": &id, "level": &level, "size": &size,
		"hEdges": &answer.HEdges, "vEdges": &answer.VEdges,
	}) || id <= 0 || len(answer.HEdges) == 0 || len(answer.VEdges) == 0 {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	userID := c.GetInt("id")
	session, err := model.GetLatestGameSession(userID, gameShingoki)
	// A previous receipt remains replayable. Older playing rows left by
	// competing starts may never be played, even after the latest win.
	if err == nil && session != nil && session.Id > id {
		session, err = model.GetUserGameSession(userID, gameShingoki, id)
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
	state := loadShingokiState(c, session)
	if state == nil {
		return
	}
	window := state.window(session)
	elapsed := window.elapsed(submittedAt)
	if session.Status == model.GameSessionStatusPlaying && (elapsed < 0 || window.expired()) {
		common.ApiErrorI18n(c, i18n.MsgGameSessionExpired)
		return
	}
	// Recheck the submitted geometry before returning even a settled receipt.
	if (level != nil && *level != state.Level) || (size != nil && *size != state.Size) || !shingoki.Verify(state.Puzzle, answer) {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	rule := operation_setting.GetGameSetting().Shingoki
	var result gin.H
	switch session.Status {
	case model.GameSessionStatusFinished:
		result, err = skillSettledView(c, session, rule)
		if err != nil {
			respondGameFinishRetry(c)
			return
		}
	case model.GameSessionStatusPlaying:
		count := answer.Length()
		if elapsed < time.Duration(count)*shingokiMinEdgeTime {
			common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
			return
		}
		result = settleSkillSession(c, "信号环路", rule, session, skillOutcome{
			Deadline: window.deadline,
			Expired:  window.expired,
			Score:    state.Level,
			Seconds:  min(int(elapsed/time.Second), count*shingokiSecondsPerEdge),
			Detail:   gin.H{"level": state.Level, "size": state.Size, "won": true},
		})
		if result == nil {
			return
		}
	default:
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	shingokiStarts.Delete(shingokiClockFor(session))
	view := gin.H{}
	for _, key := range []string{"session_id", "score", "reward", "limited_by", "progress", "balance", "best_score", "rule", "free_daily_limit"} {
		view[key] = result[key]
	}
	common.ApiSuccess(c, view)
}
