package controller

import (
	"errors"
	"io"
	"net/http"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/middleware"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/ripple"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
	"github.com/samber/hot"
	"github.com/tidwall/gjson"
)

const (
	gameRipple = "ripple"
	// The board area sets both the earliest submission time and the
	// maximum credited duration for a verified solution.
	rippleMinCellTime    = 250 * time.Millisecond
	rippleSecondsPerCell = 5
	rippleTTL            = skillSessionTTL * time.Second
)

func init() {
	registerGame(&gameDefinition{
		Key:  gameRipple,
		Kind: operation_setting.GameKindSkill,
		Info: func(ctx *gameContext) (gin.H, error) {
			ctx.Header("Cache-Control", "no-store")
			info, err := skillInfo(ctx, gameRipple, ctx.Setting.Ripple)
			if err != nil {
				return nil, err
			}
			info["levels"] = ripple.Levels
			return info, nil
		},
		Routes: func(group *gin.RouterGroup) {
			group.GET("/state", middleware.GamePollRateLimit("ripple-state"), GetRippleState)
			group.POST("/start", middleware.GamePlayRateLimit("ripple-start"), StartRipple)
			limit := middleware.GamePlayRateLimit("ripple-finish")
			group.POST("/submit", limit, FinishRipple)
			group.POST("/finish", limit, FinishRipple)
		},
	})
}

type rippleClockKey struct {
	userID, sessionID int
	seed              int64
}

// Retain the monotonic reading locally. Abandoned games cannot grow the
// cache without bound. A different process or an eviction uses the DB clock.
var rippleStarts = hot.NewHotCache[rippleClockKey, time.Time](hot.LRU, 16384).Build()

func rippleKey(session *model.GameSession) rippleClockKey {
	return rippleClockKey{session.UserId, session.Id, session.Seed}
}

type rippleState struct {
	ripple.Puzzle
	StartedAtNS int64 `json:"started_at_ns"`
}

// All public fields are nonnegative integers or matrices of them. Walking
// the original names also catches escaped duplicates before they collapse.
// Only persisted sessions can contain additional private metadata.
func decodeRipple(raw string, targets map[string]any, stored bool) bool {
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
		// Go would otherwise decode null and negative zero into empty cells.
		if dest == nil || strings.Contains(value.Raw, "null") || strings.Contains(value.Raw, "-") ||
			strings.Count(value.Raw, "[") > ripple.MaxSize+1 ||
			strings.Count(value.Raw, ",") >= ripple.MaxSize*ripple.MaxSize ||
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

func rippleRequest(c *gin.Context, targets map[string]any) bool {
	body, err := io.ReadAll(http.MaxBytesReader(c.Writer, c.Request.Body, gameRequestMaxBytes))
	return err == nil && decodeRipple(string(body), targets, false)
}

func (s *rippleState) load(session *model.GameSession) bool {
	if session == nil || session.CreatedAt <= 0 || !decodeRipple(session.State, map[string]any{
		"level": &s.Level, "size": &s.Size, "regions": &s.Regions, "clues": &s.Clues, "started_at_ns": &s.StartedAtNS,
	}, true) || s.StartedAtNS <= 0 || !s.Valid() {
		return false
	}
	// An issued board always has fixed clues and playable cells.
	given := 0
	for _, row := range s.Clues {
		for _, v := range row {
			if v > 0 {
				given++
			}
		}
	}
	return given > 0 && given < s.Size*s.Size
}

// Keep the local monotonic reading separate from wall time. A jump forward
// must not earn extra seconds, and neither clock may extend the other's TTL.
type rippleWindow struct {
	start, wallStart, wallDeadline time.Time
}

func (s rippleState) playWindow(session *model.GameSession) rippleWindow {
	wall := time.Unix(0, s.StartedAtNS)
	start, cached, _ := rippleStarts.Get(rippleKey(session))
	if !cached {
		start = wall
	}
	deadline := wall.Add(rippleTTL)
	if session.CreatedAt < wall.Unix() {
		// CreatedAt is truncated to seconds, so its final second is inclusive.
		deadline = time.Unix(session.CreatedAt+skillSessionTTL, int64(time.Second-1))
	} else if session.CreatedAt > wall.Unix() {
		wall = time.Unix(session.CreatedAt, 0)
	}
	return rippleWindow{start: start, wallStart: wall, wallDeadline: deadline}
}

func (w rippleWindow) wallExpired() bool {
	now := time.Now()
	return now.Before(w.wallStart) || now.After(w.wallDeadline)
}

func (s rippleState) view(id int) gin.H {
	return gin.H{
		"session_id": id, "level": s.Level, "size": s.Size, "regions": s.Regions, "clues": s.Clues,
	}
}

func StartRipple(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gameRipple) {
		return
	}
	var level int
	if !rippleRequest(c, map[string]any{"level": &level}) || ripple.Size(level) == 0 {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	var state rippleState
	var start time.Time
	session := startSkillSession(c, gameRipple, func(seed uint32) (string, error) {
		puzzle, _, err := ripple.Generate(level, seed)
		if err != nil {
			return "", err
		}
		start = time.Now()
		state = rippleState{Puzzle: puzzle, StartedAtNS: start.UnixNano()}
		data, err := common.Marshal(state)
		return string(data), err
	})
	if session != nil {
		rippleStarts.Set(rippleKey(session), start)
		common.ApiSuccess(c, state.view(session.Id))
	}
}

func GetRippleState(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gameRipple) {
		return
	}
	session, err := model.GetResumableSkillSession(c.GetInt("id"), gameRipple)
	if err != nil {
		common.ApiErrorI18n(c, i18n.MsgGamePlayFailed)
		return
	}
	var state rippleState
	if state.load(session) {
		window := state.playWindow(session)
		now := time.Now()
		if !now.Before(window.start) && !now.After(window.start.Add(rippleTTL)) && !window.wallExpired() {
			common.ApiSuccess(c, gin.H{"session": state.view(session.Id)})
			return
		}
	}
	common.ApiSuccess(c, gin.H{"session": nil})
}

func FinishRipple(c *gin.Context) {
	submittedAt := time.Now()
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gameRipple) {
		return
	}
	var id int
	var grid [][]int
	if !rippleRequest(c, map[string]any{"session_id": &id, "grid": &grid}) || id <= 0 || len(grid) == 0 {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	// loadSkillSession would return an unchecked receipt for finished games.
	userID := c.GetInt("id")
	session, err := model.GetLatestGameSession(userID, gameRipple)
	if err == nil && session != nil && session.Id > id {
		// A prior receipt remains replayable. A prior playing row left by
		// concurrent starts must never be resumed, even after the latest win.
		session, err = model.GetUserGameSession(userID, gameRipple, id)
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
	var state rippleState
	// Validate the public partition and clues on every request, including receipt retries.
	// Two different legal solutions can only settle the same session once.
	if !state.load(session) || !ripple.Verify(state.Puzzle, grid) {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	rule := operation_setting.GetGameSetting().Ripple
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
		deadline := window.start.Add(rippleTTL)
		if time.Now().After(deadline) || window.wallExpired() {
			common.ApiErrorI18n(c, i18n.MsgGameSessionExpired)
			return
		}
		// Upload and lock wait time cannot make an early submission eligible.
		elapsed := min(submittedAt.Sub(window.start), submittedAt.Sub(window.wallStart))
		cells := state.Size * state.Size
		if elapsed < time.Duration(cells)*rippleMinCellTime {
			common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
			return
		}
		result = settleSkillSession(c, "涟漪效应", rule, session, skillOutcome{
			Deadline: deadline,
			Expired:  window.wallExpired,
			Score:    state.Level,
			Seconds:  min(int(elapsed/time.Second), cells*rippleSecondsPerCell),
			Detail:   gin.H{"level": state.Level, "size": state.Size, "won": true},
		})
		if result == nil {
			return
		}
		rippleStarts.Delete(rippleKey(session))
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
