package controller

import (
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
	"github.com/QuantumNous/new-api/pkg/tetrominous"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
	"github.com/samber/hot"
	"github.com/tidwall/gjson"
)

const (
	gameTetrominous = "tetrominous"
	// Use board area to cap credited time and set the minimum solve time.
	tetrominousMinCellTime    = 250 * time.Millisecond
	tetrominousSecondsPerCell = 5
	tetrominousTTL            = skillSessionTTL * time.Second
)

func init() {
	registerGame(&gameDefinition{
		Key:  gameTetrominous,
		Kind: operation_setting.GameKindSkill,
		Info: func(ctx *gameContext) (gin.H, error) {
			ctx.Header("Cache-Control", "no-store")
			info, err := skillInfo(ctx, gameTetrominous, ctx.Setting.Tetrominous)
			if err != nil {
				return nil, err
			}
			info["levels"] = tetrominous.Levels
			return info, nil
		},
		Routes: func(group *gin.RouterGroup) {
			group.GET("/state", middleware.GamePollRateLimit("tetrominous-state"), GetTetrominousState)
			group.POST("/start", middleware.GamePlayRateLimit("tetrominous-start"), StartTetrominous)
			limit := middleware.GamePlayRateLimit("tetrominous-finish")
			group.POST("/submit", limit, FinishTetrominous)
			group.POST("/finish", limit, FinishTetrominous)
		},
	})
}

type tetrominousClockKey struct {
	userID, sessionID int
	seed              int64
}

// Retain the monotonic reading locally. Abandoned games cannot grow the
// cache without bound. A different process or an eviction uses the DB clock.
var tetrominousStarts = hot.NewHotCache[tetrominousClockKey, time.Time](hot.LRU, 16384).Build()

func tetrominousKey(session *model.GameSession) tetrominousClockKey {
	return tetrominousClockKey{session.UserId, session.Id, session.Seed}
}

type tetrominousState struct {
	tetrominous.Puzzle
	StartedAtNS int64 `json:"started_at_ns"`
}

// All client fields contain unsigned integers. Walking
// the original names also catches escaped duplicates before they collapse.
// Only persisted sessions can contain additional private metadata.
func decodeTetrominous(raw string, targets map[string]any, stored bool) bool {
	if len(raw) > gameRequestMaxBytes || !gjson.Valid(raw) {
		return false
	}
	obj := gjson.Parse(raw)
	if !obj.IsObject() {
		return false
	}
	valid := true
	remaining := len(targets)
	obj.ForEach(func(key, value gjson.Result) bool {
		name := key.String()
		dest, known := targets[name]
		if !known {
			valid = stored
			return valid
		}
		// Go would otherwise decode null and negative zero as absent clues.
		if dest == nil || strings.Contains(value.Raw, "null") || strings.Contains(value.Raw, "-") ||
			strings.Count(value.Raw, "[") > tetrominous.MaxSize+1 ||
			strings.Count(value.Raw, ",") >= tetrominous.MaxSize*tetrominous.MaxSize ||
			common.UnmarshalJsonStr(value.Raw, dest) != nil {
			valid = false
			return false
		}
		targets[name] = nil
		remaining--
		return true
	})
	return valid && remaining == 0
}

func tetrominousRequest(c *gin.Context, targets map[string]any) bool {
	body, err := io.ReadAll(http.MaxBytesReader(c.Writer, c.Request.Body, gameRequestMaxBytes))
	return err == nil && decodeTetrominous(string(body), targets, false)
}

func (s *tetrominousState) load(session *model.GameSession) bool {
	return session != nil && session.CreatedAt > 0 && decodeTetrominous(session.State, map[string]any{
		"level": &s.Level, "size": &s.Size, "clues": &s.Clues, "started_at_ns": &s.StartedAtNS,
	}, true) && s.StartedAtNS > 0 && s.Valid()
}

type tetrominousWindow struct {
	start, deadline time.Time // persisted wall clock
	local           time.Time // optional monotonic reading
}

func (s tetrominousState) window(session *model.GameSession) tetrominousWindow {
	start := time.Unix(0, s.StartedAtNS)
	deadline := start.Add(tetrominousTTL)
	if session.CreatedAt < start.Unix() {
		// The coarse timestamp includes the whole last second.
		deadline = time.Unix(session.CreatedAt+skillSessionTTL, int64(time.Second-1))
	} else if session.CreatedAt > start.Unix() {
		start = time.Unix(session.CreatedAt, 0)
	}
	local, _, _ := tetrominousStarts.Get(tetrominousKey(session))
	return tetrominousWindow{start: start, deadline: deadline, local: local}
}

func (w tetrominousWindow) elapsed(now time.Time) time.Duration {
	elapsed := now.Sub(w.start)
	if !w.local.IsZero() {
		elapsed = min(elapsed, now.Sub(w.local))
	}
	return elapsed
}

// A clock adjustment during upload or lock contention can change which
// deadline comes first. Check both against the same fresh reading.
func (w tetrominousWindow) expired() bool {
	now := time.Now()
	return now.After(w.deadline) || w.elapsed(now) < 0 ||
		(!w.local.IsZero() && now.Sub(w.local) > tetrominousTTL)
}

func (s tetrominousState) view(id int) gin.H {
	return gin.H{"session_id": id, "level": s.Level, "size": s.Size, "clues": s.Clues}
}

func StartTetrominous(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gameTetrominous) {
		return
	}
	var level int
	if !tetrominousRequest(c, map[string]any{"level": &level}) || tetrominous.Size(level) == 0 {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	userID := c.GetInt("id")
	if !passGamePlayTurnstile(c, operation_setting.GetGameSetting(), gameTetrominous, userID) {
		return
	}
	seed, err := newGameSeed()
	var state tetrominousState
	if err == nil {
		state.Puzzle, _, err = tetrominous.Generate(level, seed)
	}
	var session *model.GameSession
	var startedAt time.Time
	if err == nil {
		session, err = model.CreateTimedGameSession(userID, gameTetrominous, seed, func(start time.Time) (string, error) {
			startedAt = start
			state.StartedAtNS = start.UnixNano()
			data, err := common.Marshal(state)
			return string(data), err
		})
	}
	if err != nil {
		common.SysError(fmt.Sprintf("failed to start tetrominous for user %d: %v", userID, err))
		common.ApiErrorI18n(c, i18n.MsgGameStartFailed)
		return
	}
	// Publish only committed sessions, with the same instant on both clocks.
	tetrominousStarts.Set(tetrominousKey(session), startedAt)
	common.ApiSuccess(c, state.view(session.Id))
}

func GetTetrominousState(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gameTetrominous) {
		return
	}
	session, err := model.GetResumableSkillSession(c.GetInt("id"), gameTetrominous)
	if err != nil {
		common.ApiErrorI18n(c, i18n.MsgGamePlayFailed)
		return
	}
	var state tetrominousState
	if state.load(session) && !state.window(session).expired() {
		common.ApiSuccess(c, gin.H{"session": state.view(session.Id)})
		return
	}
	common.ApiSuccess(c, gin.H{"session": nil})
}

func FinishTetrominous(c *gin.Context) {
	submittedAt := time.Now()
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gameTetrominous) {
		return
	}
	var id int
	var grid [][]int
	if !tetrominousRequest(c, map[string]any{"session_id": &id, "grid": &grid}) || id <= 0 || len(grid) == 0 {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	// loadSkillSession would return an unchecked receipt for finished games.
	userID := c.GetInt("id")
	session, err := model.GetLatestGameSession(userID, gameTetrominous)
	if err == nil && session != nil && session.Id > id {
		// A prior receipt remains replayable. A prior playing row left by
		// concurrent starts must never be resumed, even after the latest win.
		session, err = model.GetUserGameSession(userID, gameTetrominous, id)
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
	var state tetrominousState
	// Validate the public clues on every request, including receipt retries.
	// Two different legal solutions can only settle the same session once.
	if !state.load(session) || !tetrominous.Verify(state.Puzzle, grid) {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	rule := operation_setting.GetGameSetting().Tetrominous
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
		if window.expired() {
			common.ApiErrorI18n(c, i18n.MsgGameSessionExpired)
			return
		}
		// Upload and lock wait time cannot make an early submission eligible.
		elapsed := window.elapsed(submittedAt)
		cells := state.Size * state.Size
		if elapsed < time.Duration(cells)*tetrominousMinCellTime {
			common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
			return
		}
		result = settleSkillSession(c, "四联骨牌分区", rule, session, skillOutcome{
			Deadline: window.deadline,
			Expired:  window.expired,
			Score:    state.Level,
			Seconds:  min(int(elapsed/time.Second), cells*tetrominousSecondsPerCell),
			Detail:   gin.H{"level": state.Level, "size": state.Size, "won": true},
		})
		if result == nil {
			return
		}
		tetrominousStarts.Delete(tetrominousKey(session))
	default:
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	view := gin.H{}
	for _, k := range []string{"session_id", "score", "reward", "balance", "best_score", "limited_by", "progress", "rule", "free_daily_limit"} {
		view[k] = result[k]
	}
	common.ApiSuccess(c, view)
}
