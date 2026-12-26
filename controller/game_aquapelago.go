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
	"github.com/QuantumNous/new-api/pkg/aquapelago"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
	"github.com/samber/hot"
	"github.com/tidwall/gjson"
)

const (
	gameAquapelago = "aquapelago"
	// Time is bounded by board area so alternative solutions with fewer
	// black squares receive the same credit for the same puzzle.
	aquapelagoMinCellTime    = 250 * time.Millisecond
	aquapelagoSecondsPerCell = 5
	aquapelagoTTL            = skillSessionTTL * time.Second
)

func init() {
	registerGame(&gameDefinition{
		Key:  gameAquapelago,
		Kind: operation_setting.GameKindSkill,
		Info: func(ctx *gameContext) (gin.H, error) {
			ctx.Header("Cache-Control", "no-store")
			info, err := skillInfo(ctx, gameAquapelago, ctx.Setting.Aquapelago)
			if err != nil {
				return nil, err
			}
			info["levels"] = aquapelago.Levels
			return info, nil
		},
		Routes: func(group *gin.RouterGroup) {
			group.GET("/state", middleware.GamePollRateLimit("aquapelago-state"), GetAquapelagoState)
			group.POST("/start", middleware.GamePlayRateLimit("aquapelago-start"), StartAquapelago)
			limit := middleware.GamePlayRateLimit("aquapelago-finish")
			group.POST("/submit", limit, FinishAquapelago)
			group.POST("/finish", limit, FinishAquapelago)
		},
	})
}

type aquapelagoClockKey struct {
	userID, sessionID int
	seed              int64
}

// Retain the monotonic reading locally. Abandoned games cannot grow the
// cache without bound. A different process or an eviction uses the DB clock.
var aquapelagoStarts = hot.NewHotCache[aquapelagoClockKey, time.Time](hot.LRU, 16384).Build()

func aquapelagoKey(session *model.GameSession) aquapelagoClockKey {
	return aquapelagoClockKey{session.UserId, session.Id, session.Seed}
}

type aquapelagoState struct {
	aquapelago.Puzzle
	StartedAtNS int64 `json:"started_at_ns"`
}

// All numbers, including stored clues, must be nonnegative. Walking
// the original names also catches escaped duplicates before they collapse.
// Only persisted sessions can contain additional private metadata.
func decodeAquapelago(raw string, targets map[string]any, stored bool) bool {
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
			strings.Count(value.Raw, "[") > aquapelago.MaxSize+1 ||
			strings.Count(value.Raw, ",") >= aquapelago.MaxSize*aquapelago.MaxSize ||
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

func aquapelagoRequest(c *gin.Context, targets map[string]any) bool {
	body, err := io.ReadAll(http.MaxBytesReader(c.Writer, c.Request.Body, gameRequestMaxBytes))
	return err == nil && decodeAquapelago(string(body), targets, false)
}

func (s *aquapelagoState) load(session *model.GameSession) bool {
	return session != nil && session.CreatedAt > 0 && decodeAquapelago(session.State, map[string]any{
		"level": &s.Level, "size": &s.Size, "clues": &s.Clues, "started_at_ns": &s.StartedAtNS,
	}, true) && s.StartedAtNS > 0 && s.Valid()
}

// Keep the local monotonic reading separate from wall time. A jump forward
// must not earn extra seconds, and neither clock may extend the other's TTL.
type aquapelagoWindow struct {
	start, wallStart, wallDeadline time.Time
}

func (s aquapelagoState) playWindow(session *model.GameSession) aquapelagoWindow {
	wall := time.Unix(0, s.StartedAtNS)
	start, cached, _ := aquapelagoStarts.Get(aquapelagoKey(session))
	if !cached {
		start = wall
	}
	deadline := wall.Add(aquapelagoTTL)
	if session.CreatedAt < wall.Unix() {
		// CreatedAt is truncated to seconds, so its final second is inclusive.
		deadline = time.Unix(session.CreatedAt+skillSessionTTL, int64(time.Second-1))
	} else if session.CreatedAt > wall.Unix() {
		wall = time.Unix(session.CreatedAt, 0)
	}
	return aquapelagoWindow{start: start, wallStart: wall, wallDeadline: deadline}
}

func (w aquapelagoWindow) wallExpired() bool {
	now := time.Now()
	return now.Before(w.wallStart) || now.After(w.wallDeadline)
}

func (s aquapelagoState) view(id int) gin.H {
	return gin.H{
		"session_id": id, "level": s.Level, "size": s.Size, "clues": s.Clues,
	}
}

func StartAquapelago(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gameAquapelago) {
		return
	}
	var level int
	if !aquapelagoRequest(c, map[string]any{"level": &level}) || aquapelago.Size(level) == 0 {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	userID := c.GetInt("id")
	if !passGamePlayTurnstile(c, operation_setting.GetGameSetting(), gameAquapelago, userID) {
		return
	}
	seed, err := newGameSeed()
	var state aquapelagoState
	if err == nil {
		state.Puzzle, _, err = aquapelago.Generate(level, seed)
	}
	var session *model.GameSession
	var start time.Time
	if err == nil {
		// Use the same post-insert instant for the local monotonic clock
		// and the persisted fallback, including its fractional second.
		session, err = model.CreateTimedGameSession(userID, gameAquapelago, seed, func(at time.Time) (string, error) {
			start = at
			state.StartedAtNS = at.UnixNano()
			data, err := common.Marshal(state)
			return string(data), err
		})
	}
	if err != nil {
		common.SysError(fmt.Sprintf("failed to start aquapelago for user %d: %v", userID, err))
		common.ApiErrorI18n(c, i18n.MsgGameStartFailed)
		return
	}
	aquapelagoStarts.Set(aquapelagoKey(session), start)
	common.ApiSuccess(c, state.view(session.Id))
}

func GetAquapelagoState(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gameAquapelago) {
		return
	}
	session, err := model.GetResumableSkillSession(c.GetInt("id"), gameAquapelago)
	if err != nil {
		common.ApiErrorI18n(c, i18n.MsgGamePlayFailed)
		return
	}
	var state aquapelagoState
	if state.load(session) {
		window := state.playWindow(session)
		now := time.Now()
		if !now.Before(window.start) && !now.After(window.start.Add(aquapelagoTTL)) && !window.wallExpired() {
			common.ApiSuccess(c, gin.H{"session": state.view(session.Id)})
			return
		}
	}
	common.ApiSuccess(c, gin.H{"session": nil})
}

func FinishAquapelago(c *gin.Context) {
	submittedAt := time.Now()
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gameAquapelago) {
		return
	}
	var id int
	var grid [][]int
	if !aquapelagoRequest(c, map[string]any{"session_id": &id, "grid": &grid}) || id <= 0 || len(grid) == 0 {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	// loadSkillSession would return an unchecked receipt for finished games.
	userID := c.GetInt("id")
	session, err := model.GetLatestGameSession(userID, gameAquapelago)
	if err == nil && session != nil && session.Id > id {
		// A prior receipt remains replayable. A prior playing row left by
		// concurrent starts must never be resumed, even after the latest win.
		session, err = model.GetUserGameSession(userID, gameAquapelago, id)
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
	var state aquapelagoState
	// Validate the public clues on every request, including receipt retries.
	// Two different legal solutions can only settle the same session once.
	if !state.load(session) || !aquapelago.Verify(state.Puzzle, grid) {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	rule := operation_setting.GetGameSetting().Aquapelago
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
		deadline := window.start.Add(aquapelagoTTL)
		if time.Now().After(deadline) || window.wallExpired() {
			common.ApiErrorI18n(c, i18n.MsgGameSessionExpired)
			return
		}
		// Upload and lock wait time cannot make an early submission eligible.
		elapsed := min(submittedAt.Sub(window.start), submittedAt.Sub(window.wallStart))
		cells := state.Size * state.Size
		if elapsed < time.Duration(cells)*aquapelagoMinCellTime {
			common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
			return
		}
		result = settleSkillSession(c, "群岛连珠", rule, session, skillOutcome{
			Deadline: deadline,
			Expired:  window.wallExpired,
			Score:    state.Level,
			Seconds:  min(int(elapsed/time.Second), cells*aquapelagoSecondsPerCell),
			Detail:   gin.H{"level": state.Level, "size": state.Size, "won": true},
		})
		if result == nil {
			return
		}
		aquapelagoStarts.Delete(aquapelagoKey(session))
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
