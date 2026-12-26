package controller

import (
	"errors"
	"fmt"
	"io"
	"net/http"
	"slices"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/middleware"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/mochikoro"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
	"github.com/samber/hot"
	"github.com/tidwall/gjson"
)

const (
	gameMochikoro = "mochikoro"
	// Use board area so alternative solutions earn identical time credit.
	mochikoroMinCellTime    = 250 * time.Millisecond
	mochikoroSecondsPerCell = 5
)

func init() {
	registerGame(&gameDefinition{
		Key:  gameMochikoro,
		Kind: operation_setting.GameKindSkill,
		Info: func(ctx *gameContext) (gin.H, error) {
			ctx.Header("Cache-Control", "no-store")
			info, err := skillInfo(ctx, gameMochikoro, ctx.Setting.Mochikoro)
			if err != nil {
				return nil, err
			}
			info["levels"] = mochikoro.Levels
			return info, nil
		},
		Routes: func(group *gin.RouterGroup) {
			group.GET("/state", middleware.GamePollRateLimit("mochikoro-state"), GetMochikoroState)
			group.POST("/start", middleware.GamePlayRateLimit("mochikoro-start"), StartMochikoro)
			limit := middleware.GamePlayRateLimit("mochikoro-finish")
			group.POST("/finish", limit, FinishMochikoro)
			group.POST("/submit", limit, FinishMochikoro)
		},
	})
}

type mochikoroState struct {
	mochikoro.Puzzle
	StartedAtNS int64 `json:"started_at_ns"`
}

// Session IDs may be reused when a database is replaced. Only a clock
// belonging to this user's exact round can constrain its persisted times.
type mochikoroClockKey struct {
	userID, sessionID int
	seed              int64
}

func mochikoroClockFor(session *model.GameSession) mochikoroClockKey {
	return mochikoroClockKey{session.UserId, session.Id, session.Seed}
}

// A bounded LRU retains the monotonic reading for live rounds. After
// eviction or restart the two persisted clocks still constrain play.
var mochikoroStarts = hot.NewHotCache[mochikoroClockKey, time.Time](hot.LRU, 16384).Build()

type mochikoroWindow struct {
	start, deadline time.Time // persisted wall clock
	local           time.Time // optional monotonic reading
}

func (s mochikoroState) window(session *model.GameSession) mochikoroWindow {
	start := time.Unix(0, s.StartedAtNS)
	deadline := start.Add(skillSessionTTL * time.Second)
	if session.CreatedAt < start.Unix() {
		// The coarse timestamp includes the whole last second.
		deadline = time.Unix(session.CreatedAt+skillSessionTTL, int64(time.Second-1))
	} else if session.CreatedAt > start.Unix() {
		start = time.Unix(session.CreatedAt, 0)
	}
	local, _, _ := mochikoroStarts.Get(mochikoroClockFor(session))
	return mochikoroWindow{start: start, deadline: deadline, local: local}
}

func (w mochikoroWindow) elapsed(now time.Time) time.Duration {
	elapsed := now.Sub(w.start)
	if !w.local.IsZero() {
		elapsed = min(elapsed, now.Sub(w.local))
	}
	return elapsed
}

// A clock adjustment during upload or lock contention can change which
// deadline comes first. Check both against the same fresh reading.
func (w mochikoroWindow) expired() bool {
	now := time.Now()
	return now.After(w.deadline) || w.elapsed(now) < 0 ||
		(!w.local.IsZero() && now.Sub(w.local) > skillSessionTTL*time.Second)
}

func (s mochikoroState) view(id int) gin.H {
	return gin.H{"session_id": id, "level": s.Level, "size": s.Size, "clues": s.Clues}
}

// Match names exactly, including escaped spellings. Consume each target
// only once so duplicate fields cannot collapse during unmarshalling.
// All public inputs are unsigned integers or binary matrices.
func mochikoroFields(raw string, targets map[string]any, stored bool) bool {
	if len(raw) > gameRequestMaxBytes || !gjson.Valid(raw) {
		return false
	}
	obj := gjson.Parse(raw)
	if !obj.IsObject() {
		return false
	}
	// Bound slice allocations before decoding. The largest matrix
	// contains n rows and n*n entries.
	const width = mochikoro.MaxSize
	ok := true
	seen := make(map[string]bool)
	obj.ForEach(func(key, value gjson.Result) bool {
		name := key.String()
		if seen[name] {
			ok = false
			return false
		}
		seen[name] = true
		target, known := targets[name]
		if !known {
			// Ignore private metadata on persisted rounds only.
			ok = stored
			return ok
		}
		ok = target != nil && !strings.Contains(value.Raw, "null") && !strings.Contains(value.Raw, "-0") &&
			strings.Count(value.Raw, "[") <= width+1 && strings.Count(value.Raw, ",") < width*width &&
			common.UnmarshalJsonStr(value.Raw, target) == nil
		delete(targets, name)
		return ok
	})
	return ok && len(targets) == 0
}

func decodeMochikoroRequest(c *gin.Context, fields map[string]any) bool {
	body, err := io.ReadAll(http.MaxBytesReader(c.Writer, c.Request.Body, gameRequestMaxBytes))
	return err == nil && mochikoroFields(string(body), fields, false)
}

func (s *mochikoroState) load(session *model.GameSession) bool {
	if session == nil || session.CreatedAt <= 0 || !mochikoroFields(session.State, map[string]any{
		"level": &s.Level, "size": &s.Size, "clues": &s.Clues, "started_at_ns": &s.StartedAtNS,
	}, true) || s.StartedAtNS <= 0 || !s.Valid() {
		return false
	}
	// The pure rules allow entirely unclued layouts. A generated session
	// always has public numbers, so a lost clue matrix cannot be resumed.
	for _, row := range s.Clues {
		if slices.Max(row) > 0 {
			return true
		}
	}
	return false
}

func StartMochikoro(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gameMochikoro) {
		return
	}
	var level int
	if !decodeMochikoroRequest(c, map[string]any{"level": &level}) || mochikoro.Size(level) == 0 {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	userID := c.GetInt("id")
	if !passGamePlayTurnstile(c, operation_setting.GetGameSetting(), gameMochikoro, userID) {
		return
	}
	seed, err := newGameSeed()
	var state mochikoroState
	if err == nil {
		state.Puzzle, _, err = mochikoro.Generate(level, seed)
	}
	var session *model.GameSession
	var startedAt time.Time
	if err == nil {
		session, err = model.CreateTimedGameSession(userID, gameMochikoro, seed, func(start time.Time) (string, error) {
			startedAt = start
			state.StartedAtNS = start.UnixNano()
			data, err := common.Marshal(state)
			return string(data), err
		})
	}
	if err != nil {
		common.SysError(fmt.Sprintf("failed to start mochikoro for user %d: %v", userID, err))
		common.ApiErrorI18n(c, i18n.MsgGameStartFailed)
		return
	}
	// Publish only after commit, using the same instant as the persisted
	// clocks so cache eviction cannot shift a threshold by the commit delay.
	mochikoroStarts.Set(mochikoroClockFor(session), startedAt)
	common.ApiSuccess(c, state.view(session.Id))
}

func GetMochikoroState(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gameMochikoro) {
		return
	}
	session, err := model.GetResumableSkillSession(c.GetInt("id"), gameMochikoro)
	if err != nil {
		common.ApiErrorI18n(c, i18n.MsgGamePlayFailed)
		return
	}
	var state mochikoroState
	if !state.load(session) || state.window(session).expired() {
		common.ApiSuccess(c, gin.H{"session": nil})
		return
	}
	common.ApiSuccess(c, gin.H{"session": state.view(session.Id)})
}

func FinishMochikoro(c *gin.Context) {
	// Never count time spent uploading or waiting for database locks as play.
	submittedAt := time.Now()
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gameMochikoro) {
		return
	}
	var id int
	var grid [][]int
	if !decodeMochikoroRequest(c, map[string]any{"session_id": &id, "grid": &grid}) || id <= 0 || len(grid) == 0 {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	userID := c.GetInt("id")
	session, err := model.GetLatestGameSession(userID, gameMochikoro)
	// A previous receipt remains replayable. Older playing rows left by
	// competing starts may never be played, even after the latest win.
	if err == nil && session != nil && session.Id > id {
		session, err = model.GetUserGameSession(userID, gameMochikoro, id)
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
	// Validate every solution against the public clues, including receipt retries.
	var state mochikoroState
	if !state.load(session) || !mochikoro.Verify(state.Puzzle, grid) {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	rule := operation_setting.GetGameSetting().Mochikoro
	var result gin.H
	switch session.Status {
	case model.GameSessionStatusFinished:
		result, err = skillSettledView(c, session, rule)
		if err != nil {
			respondGameFinishRetry(c)
			return
		}
	case model.GameSessionStatusPlaying:
		window := state.window(session)
		elapsed := window.elapsed(submittedAt)
		if elapsed < 0 || window.expired() {
			common.ApiErrorI18n(c, i18n.MsgGameSessionExpired)
			return
		}
		count := state.Size * state.Size
		if elapsed < time.Duration(count)*mochikoroMinCellTime {
			common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
			return
		}
		result = settleSkillSession(c, "麻糬连方", rule, session, skillOutcome{
			Deadline: window.deadline,
			Expired:  window.expired,
			Score:    state.Level,
			Seconds:  min(int(elapsed/time.Second), count*mochikoroSecondsPerCell),
			Detail:   gin.H{"level": state.Level, "size": state.Size, "won": true},
		})
		if result == nil {
			return
		}
	default:
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	mochikoroStarts.Delete(mochikoroClockFor(session))
	view := gin.H{}
	for _, key := range []string{"session_id", "score", "reward", "limited_by", "progress", "balance", "best_score", "rule", "free_daily_limit"} {
		view[key] = result[key]
	}
	common.ApiSuccess(c, view)
}
