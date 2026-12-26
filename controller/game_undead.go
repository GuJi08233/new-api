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
	"github.com/QuantumNous/new-api/pkg/undead"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
	"github.com/samber/hot"
	"github.com/tidwall/gjson"
)

const (
	gameUndead = "undead"
	// Bound credited time by area, allowing even the smallest board to
	// contribute the full 180 seconds toward the daily reward.
	undeadMinCellTime    = 250 * time.Millisecond
	undeadSecondsPerCell = 12
	undeadTTL            = skillSessionTTL * time.Second
)

func init() {
	registerGame(&gameDefinition{
		Key:  gameUndead,
		Kind: operation_setting.GameKindSkill,
		Info: func(ctx *gameContext) (gin.H, error) {
			ctx.Header("Cache-Control", "no-store")
			info, err := skillInfo(ctx, gameUndead, ctx.Setting.Undead)
			if err != nil {
				common.SysError(fmt.Sprintf("failed to read undead progress for user %d: %v", ctx.UserId, err))
				return nil, errors.New(i18n.T(ctx.Context, i18n.MsgGamePlayFailed))
			}
			info["levels"] = undead.Levels
			return info, nil
		},
		Routes: func(group *gin.RouterGroup) {
			group.GET("/state", middleware.GamePollRateLimit("undead-state"), GetUndeadState)
			group.POST("/start", middleware.GamePlayRateLimit("undead-start"), StartUndead)
			limit := middleware.GamePlayRateLimit("undead-finish")
			group.POST("/submit", limit, FinishUndead)
			group.POST("/finish", limit, FinishUndead)
		},
	})
}

type undeadClockKey struct {
	userID, sessionID int
	seed              int64
}

// Retain the monotonic reading locally. Abandoned games cannot grow the
// cache without bound. A different process or an eviction uses the DB clock.
var undeadStarts = hot.NewHotCache[undeadClockKey, time.Time](hot.LRU, 16384).Build()

func undeadKey(session *model.GameSession) undeadClockKey {
	return undeadClockKey{session.UserId, session.Id, session.Seed}
}

type undeadState struct {
	undead.Puzzle
	StartedAtNS int64 `json:"started_at_ns"`
}

// Check decoded field names before unmarshalling, including escaped
// duplicates. Only persisted sessions may carry extra private metadata.
func decodeUndead(raw string, targets map[string]any, stored bool) bool {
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
		// Mirrors are signed. Negative zero and null must never become
		// a valid empty room or a zero clue.
		if dest == nil || strings.Contains(value.Raw, "null") || strings.Contains(value.Raw, "-0") ||
			strings.Count(value.Raw, "[") > undead.MaxSize+1 ||
			strings.Count(value.Raw, ",") >= undead.MaxSize*undead.MaxSize {
			valid = false
			return false
		}
		if counts, ok := dest.(*undead.Counts); ok {
			valid = decodeUndead(value.Raw, map[string]any{
				"ghost": &counts.Ghost, "vampire": &counts.Vampire, "zombie": &counts.Zombie,
			}, false)
		} else {
			valid = common.UnmarshalJsonStr(value.Raw, dest) == nil
		}
		if !valid {
			return false
		}
		targets[name] = nil
		remaining--
		return true
	})
	return valid && remaining == 0
}

func undeadRequest(c *gin.Context, targets map[string]any) bool {
	body, err := io.ReadAll(http.MaxBytesReader(c.Writer, c.Request.Body, gameRequestMaxBytes))
	return err == nil && decodeUndead(string(body), targets, false)
}

func (s *undeadState) load(session *model.GameSession) bool {
	return session != nil && session.CreatedAt > 0 && decodeUndead(session.State, map[string]any{
		"level": &s.Level, "size": &s.Size, "started_at_ns": &s.StartedAtNS,
		"mirrors": &s.Mirrors, "counts": &s.Counts,
		"top": &s.Top, "bottom": &s.Bottom, "left": &s.Left, "right": &s.Right,
	}, true) && s.StartedAtNS > 0 && s.Valid()
}

// Keep the local monotonic reading separate from wall time. A jump forward
// must not earn extra seconds, and neither clock may extend the other's TTL.
type undeadWindow struct {
	start, wallStart, wallDeadline time.Time
}

func (s undeadState) playWindow(session *model.GameSession) undeadWindow {
	wall := time.Unix(0, s.StartedAtNS)
	start, cached, _ := undeadStarts.Get(undeadKey(session))
	if !cached {
		start = wall
	}
	deadline := wall.Add(undeadTTL)
	if session.CreatedAt < wall.Unix() {
		// CreatedAt is truncated to seconds, so its final second is inclusive.
		deadline = time.Unix(session.CreatedAt+skillSessionTTL, int64(time.Second-1))
	} else if session.CreatedAt > wall.Unix() {
		wall = time.Unix(session.CreatedAt, 0)
	}
	return undeadWindow{start: start, wallStart: wall, wallDeadline: deadline}
}

func (w undeadWindow) wallExpired() bool {
	now := time.Now()
	return now.Before(w.wallStart) || now.After(w.wallDeadline)
}

func (s undeadState) view(id int) gin.H {
	return gin.H{
		"session_id": id, "level": s.Level, "size": s.Size,
		"mirrors": s.Mirrors, "counts": s.Counts,
		"top": s.Top, "bottom": s.Bottom, "left": s.Left, "right": s.Right,
	}
}

func StartUndead(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gameUndead) {
		return
	}
	var level int
	if !undeadRequest(c, map[string]any{"level": &level}) || undead.Size(level) == 0 {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	userID := c.GetInt("id")
	if !passGamePlayTurnstile(c, operation_setting.GetGameSetting(), gameUndead, userID) {
		return
	}
	seed, err := newGameSeed()
	var state undeadState
	if err == nil {
		state.Puzzle, _, err = undead.Generate(level, seed)
	}
	var session *model.GameSession
	var start time.Time
	if err == nil {
		// Use the same post-insert instant for the local monotonic clock
		// and the persisted fallback, including its fractional second.
		session, err = model.CreateTimedGameSession(userID, gameUndead, seed, func(at time.Time) (string, error) {
			start = at
			state.StartedAtNS = at.UnixNano()
			data, err := common.Marshal(state)
			return string(data), err
		})
	}
	if err != nil {
		common.SysError(fmt.Sprintf("failed to start undead for user %d: %v", userID, err))
		common.ApiErrorI18n(c, i18n.MsgGameStartFailed)
		return
	}
	undeadStarts.Set(undeadKey(session), start)
	common.ApiSuccess(c, state.view(session.Id))
}

func GetUndeadState(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gameUndead) {
		return
	}
	session, err := model.GetResumableSkillSession(c.GetInt("id"), gameUndead)
	if err != nil {
		common.ApiErrorI18n(c, i18n.MsgGamePlayFailed)
		return
	}
	var state undeadState
	if state.load(session) {
		window := state.playWindow(session)
		now := time.Now()
		if !now.Before(window.start) && !now.After(window.start.Add(undeadTTL)) && !window.wallExpired() {
			common.ApiSuccess(c, gin.H{"session": state.view(session.Id)})
			return
		}
	}
	common.ApiSuccess(c, gin.H{"session": nil})
}

func FinishUndead(c *gin.Context) {
	submittedAt := time.Now()
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gameUndead) {
		return
	}
	var id int
	var grid [][]int
	if !undeadRequest(c, map[string]any{"session_id": &id, "grid": &grid}) || id <= 0 || len(grid) == 0 {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	// loadSkillSession would return an unchecked receipt for finished games.
	userID := c.GetInt("id")
	session, err := model.GetLatestGameSession(userID, gameUndead)
	if err == nil && session != nil && session.Id > id {
		// A prior receipt remains replayable. A prior playing row left by
		// concurrent starts must never be resumed, even after the latest win.
		session, err = model.GetUserGameSession(userID, gameUndead, id)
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
	var state undeadState
	// Validate the public clues on every request, including receipt retries.
	// Two different legal solutions can only settle the same session once.
	if !state.load(session) || !undead.Verify(state.Puzzle, grid) {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	rule := operation_setting.GetGameSetting().Undead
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
		deadline := window.start.Add(undeadTTL)
		if time.Now().After(deadline) || window.wallExpired() {
			common.ApiErrorI18n(c, i18n.MsgGameSessionExpired)
			return
		}
		// Upload and lock wait time cannot make an early submission eligible.
		elapsed := min(submittedAt.Sub(window.start), submittedAt.Sub(window.wallStart))
		cells := state.Size * state.Size
		if elapsed < time.Duration(cells)*undeadMinCellTime {
			common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
			return
		}
		result = settleSkillSession(c, "镜影迷宫", rule, session, skillOutcome{
			Deadline: deadline,
			Expired:  window.wallExpired,
			Score:    state.Level,
			Seconds:  min(int(elapsed/time.Second), cells*undeadSecondsPerCell),
			Detail:   gin.H{"level": state.Level, "size": state.Size, "won": true},
		})
		if result == nil {
			return
		}
		undeadStarts.Delete(undeadKey(session))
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
