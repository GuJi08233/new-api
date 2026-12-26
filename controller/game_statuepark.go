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
	"github.com/QuantumNous/new-api/pkg/statuepark"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
	"github.com/samber/hot"
	"github.com/tidwall/gjson"
)

const (
	gameStatuePark = "statuepark"
	// The time floor and credit cap depend only on the size of the park.
	statueparkMinCellTime    = 250 * time.Millisecond
	statueparkSecondsPerCell = 5
	statueparkTTL            = skillSessionTTL * time.Second
)

func init() {
	registerGame(&gameDefinition{
		Key:  gameStatuePark,
		Kind: operation_setting.GameKindSkill,
		Info: func(ctx *gameContext) (gin.H, error) {
			ctx.Header("Cache-Control", "no-store")
			info, err := skillInfo(ctx, gameStatuePark, ctx.Setting.StatuePark)
			if err != nil {
				return nil, err
			}
			info["levels"] = statuepark.Levels
			return info, nil
		},
		Routes: func(group *gin.RouterGroup) {
			group.GET("/state", middleware.GamePollRateLimit("statuepark-state"), GetStatueParkState)
			group.POST("/start", middleware.GamePlayRateLimit("statuepark-start"), StartStatuePark)
			limit := middleware.GamePlayRateLimit("statuepark-finish")
			group.POST("/submit", limit, FinishStatuePark)
			group.POST("/finish", limit, FinishStatuePark)
		},
	})
}

type statueparkClockKey struct {
	userID, sessionID int
	seed              int64
}

// Retain the monotonic reading locally. Abandoned games cannot grow the
// cache without bound. A different process or an eviction uses the DB clock.
var statueparkStarts = hot.NewHotCache[statueparkClockKey, time.Time](hot.LRU, 16384).Build()

func statueparkKey(session *model.GameSession) statueparkClockKey {
	return statueparkClockKey{session.UserId, session.Id, session.Seed}
}

type statueparkState struct {
	statuepark.Puzzle
	StartedAtNS int64 `json:"started_at_ns"`
}

// All numbers, including stored clues, must be nonnegative. Walking
// the original names also catches escaped duplicates before they collapse.
// Only persisted sessions can contain additional private metadata.
func decodeStatuePark(raw string, targets map[string]any, stored bool) bool {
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
			strings.Count(value.Raw, "[") > statuepark.MaxSize+1 ||
			strings.Count(value.Raw, ",") >= statuepark.MaxSize*statuepark.MaxSize ||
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

func statueparkRequest(c *gin.Context, targets map[string]any) bool {
	body, err := io.ReadAll(http.MaxBytesReader(c.Writer, c.Request.Body, gameRequestMaxBytes))
	return err == nil && decodeStatuePark(string(body), targets, false)
}

func (s *statueparkState) load(session *model.GameSession) bool {
	return session != nil && session.CreatedAt > 0 && decodeStatuePark(session.State, map[string]any{
		"level": &s.Level, "size": &s.Size, "bank": &s.Bank, "clues": &s.Clues, "started_at_ns": &s.StartedAtNS,
	}, true) && s.StartedAtNS > 0 && s.Valid()
}

// Keep the local monotonic reading separate from wall time. A jump forward
// must not earn extra seconds, and neither clock may extend the other's TTL.
type statueparkWindow struct {
	start, wallStart, wallDeadline time.Time
}

func (s statueparkState) playWindow(session *model.GameSession) statueparkWindow {
	wall := time.Unix(0, s.StartedAtNS)
	start, cached, _ := statueparkStarts.Get(statueparkKey(session))
	if !cached {
		start = wall
	}
	deadline := wall.Add(statueparkTTL)
	if session.CreatedAt < wall.Unix() {
		// CreatedAt is truncated to seconds, so its final second is inclusive.
		deadline = time.Unix(session.CreatedAt+skillSessionTTL, int64(time.Second-1))
	} else if session.CreatedAt > wall.Unix() {
		wall = time.Unix(session.CreatedAt, 0)
	}
	return statueparkWindow{start: start, wallStart: wall, wallDeadline: deadline}
}

func (w statueparkWindow) wallExpired() bool {
	now := time.Now()
	return now.Before(w.wallStart) || now.After(w.wallDeadline)
}

func (s statueparkState) view(id int) gin.H {
	return gin.H{
		"session_id": id, "level": s.Level, "size": s.Size, "bank": s.Bank, "clues": s.Clues,
	}
}

func StartStatuePark(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gameStatuePark) {
		return
	}
	var level int
	if !statueparkRequest(c, map[string]any{"level": &level}) || statuepark.Size(level) == 0 {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	userID := c.GetInt("id")
	if !passGamePlayTurnstile(c, operation_setting.GetGameSetting(), gameStatuePark, userID) {
		return
	}
	seed, err := newGameSeed()
	var state statueparkState
	if err == nil {
		state.Puzzle, _, err = statuepark.Generate(level, seed)
	}
	var session *model.GameSession
	var start time.Time
	if err == nil {
		// Use the same post-insert instant for the local monotonic clock
		// and the persisted fallback, including its fractional second.
		session, err = model.CreateTimedGameSession(userID, gameStatuePark, seed, func(at time.Time) (string, error) {
			start = at
			state.StartedAtNS = at.UnixNano()
			data, err := common.Marshal(state)
			return string(data), err
		})
	}
	if err != nil {
		common.SysError(fmt.Sprintf("failed to start statuepark for user %d: %v", userID, err))
		common.ApiErrorI18n(c, i18n.MsgGameStartFailed)
		return
	}
	statueparkStarts.Set(statueparkKey(session), start)
	common.ApiSuccess(c, state.view(session.Id))
}

func GetStatueParkState(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gameStatuePark) {
		return
	}
	session, err := model.GetResumableSkillSession(c.GetInt("id"), gameStatuePark)
	if err != nil {
		common.ApiErrorI18n(c, i18n.MsgGamePlayFailed)
		return
	}
	var state statueparkState
	if state.load(session) {
		window := state.playWindow(session)
		now := time.Now()
		if !now.Before(window.start) && !now.After(window.start.Add(statueparkTTL)) && !window.wallExpired() {
			common.ApiSuccess(c, gin.H{"session": state.view(session.Id)})
			return
		}
	}
	common.ApiSuccess(c, gin.H{"session": nil})
}

func FinishStatuePark(c *gin.Context) {
	submittedAt := time.Now()
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gameStatuePark) {
		return
	}
	var id int
	var grid [][]int
	if !statueparkRequest(c, map[string]any{"session_id": &id, "grid": &grid}) || id <= 0 || len(grid) == 0 {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	// loadSkillSession would return an unchecked receipt for finished games.
	userID := c.GetInt("id")
	session, err := model.GetLatestGameSession(userID, gameStatuePark)
	if err == nil && session != nil && session.Id > id {
		// A prior receipt remains replayable. A prior playing row left by
		// concurrent starts must never be resumed, even after the latest win.
		session, err = model.GetUserGameSession(userID, gameStatuePark, id)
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
	var state statueparkState
	// Validate the public clues on every request, including receipt retries.
	// Two different legal solutions can only settle the same session once.
	if !state.load(session) || !statuepark.Verify(state.Puzzle, grid) {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	rule := operation_setting.GetGameSetting().StatuePark
	var result gin.H
	switch session.Status {
	case model.GameSessionStatusFinished:
		result, err = skillSettledView(c, session, rule)
		if err != nil {
			respondGameFinishRetry(c)
			return
		}
	case model.GameSessionStatusPlaying:
		window := state.playWindow(session)
		deadline := window.start.Add(statueparkTTL)
		if time.Now().After(deadline) || window.wallExpired() {
			common.ApiErrorI18n(c, i18n.MsgGameSessionExpired)
			return
		}
		// Upload and lock wait time cannot make an early submission eligible.
		elapsed := min(submittedAt.Sub(window.start), submittedAt.Sub(window.wallStart))
		cells := state.Size * state.Size
		if elapsed < time.Duration(cells)*statueparkMinCellTime {
			common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
			return
		}
		result = settleSkillSession(c, "雕像公园", rule, session, skillOutcome{
			Deadline: deadline,
			Expired:  window.wallExpired,
			Score:    state.Level,
			Seconds:  min(int(elapsed/time.Second), cells*statueparkSecondsPerCell),
			Detail:   gin.H{"level": state.Level, "size": state.Size, "won": true},
		})
		if result == nil {
			return
		}
		statueparkStarts.Delete(statueparkKey(session))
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
