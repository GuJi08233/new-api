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
	"github.com/QuantumNous/new-api/pkg/norinori"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
	"github.com/samber/hot"
	"github.com/tidwall/gjson"
)

const (
	gameNorinori = "norinori"
	// The board area sets both the earliest submission time and the
	// maximum credited duration for a verified solution.
	norinoriMinCellTime    = 250 * time.Millisecond
	norinoriSecondsPerCell = 5
	norinoriTTL            = skillSessionTTL * time.Second
)

func init() {
	registerGame(&gameDefinition{
		Key:  gameNorinori,
		Kind: operation_setting.GameKindSkill,
		Info: func(ctx *gameContext) (gin.H, error) {
			ctx.Header("Cache-Control", "no-store")
			info, err := skillInfo(ctx, gameNorinori, ctx.Setting.Norinori)
			if err != nil {
				return nil, err
			}
			info["levels"] = norinori.Levels
			return info, nil
		},
		Routes: func(group *gin.RouterGroup) {
			group.GET("/state", middleware.GamePollRateLimit("norinori-state"), GetNorinoriState)
			group.POST("/start", middleware.GamePlayRateLimit("norinori-start"), StartNorinori)
			limit := middleware.GamePlayRateLimit("norinori-finish")
			group.POST("/submit", limit, FinishNorinori)
			group.POST("/finish", limit, FinishNorinori)
		},
	})
}

type norinoriClockKey struct {
	userID, sessionID int
	seed              int64
}

// Retain the monotonic reading locally. Abandoned games cannot grow the
// cache without bound. A different process or an eviction uses the DB clock.
var norinoriStarts = hot.NewHotCache[norinoriClockKey, time.Time](hot.LRU, 16384).Build()

func norinoriKey(session *model.GameSession) norinoriClockKey {
	return norinoriClockKey{session.UserId, session.Id, session.Seed}
}

type norinoriState struct {
	norinori.Puzzle
	StartedAtNS int64 `json:"started_at_ns"`
}

// All public fields are nonnegative integers or matrices of them. Walking
// the original names also catches escaped duplicates before they collapse.
// Only persisted sessions can contain additional private metadata.
func decodeNorinori(raw string, targets map[string]any, stored bool) bool {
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
		// Go would otherwise decode null and negative zero into white cells.
		if dest == nil || strings.Contains(value.Raw, "null") || strings.Contains(value.Raw, "-") ||
			strings.Count(value.Raw, "[") > norinori.MaxSize+1 ||
			strings.Count(value.Raw, ",") >= norinori.MaxSize*norinori.MaxSize ||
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

func norinoriRequest(c *gin.Context, targets map[string]any) bool {
	body, err := io.ReadAll(http.MaxBytesReader(c.Writer, c.Request.Body, gameRequestMaxBytes))
	return err == nil && decodeNorinori(string(body), targets, false)
}

func (s *norinoriState) load(session *model.GameSession) bool {
	if session == nil || session.CreatedAt <= 0 || !decodeNorinori(session.State, map[string]any{
		"level": &s.Level, "size": &s.Size, "regions": &s.Regions, "started_at_ns": &s.StartedAtNS,
	}, true) || s.StartedAtNS <= 0 || !s.Valid() {
		return false
	}
	// Issued boards have a tighter area bound than the classic rules.
	// Reject corrupt saves, including an all-zero partition.
	var area [norinori.MaxSize * norinori.MaxSize / 2]int
	for _, row := range s.Regions {
		for _, id := range row {
			area[id]++
			if area[id] > norinori.MaxRegionSize {
				return false
			}
		}
	}
	return true
}

// Keep the local monotonic reading separate from wall time. A jump forward
// must not earn extra seconds, and neither clock may extend the other's TTL.
type norinoriWindow struct {
	start, wallStart, wallDeadline time.Time
}

func (s norinoriState) playWindow(session *model.GameSession) norinoriWindow {
	wall := time.Unix(0, s.StartedAtNS)
	start, cached, _ := norinoriStarts.Get(norinoriKey(session))
	if !cached {
		start = wall
	}
	deadline := wall.Add(norinoriTTL)
	if session.CreatedAt < wall.Unix() {
		// CreatedAt is truncated to seconds, so its final second is inclusive.
		deadline = time.Unix(session.CreatedAt+skillSessionTTL, int64(time.Second-1))
	} else if session.CreatedAt > wall.Unix() {
		wall = time.Unix(session.CreatedAt, 0)
	}
	return norinoriWindow{start: start, wallStart: wall, wallDeadline: deadline}
}

func (w norinoriWindow) wallExpired() bool {
	now := time.Now()
	return now.Before(w.wallStart) || now.After(w.wallDeadline)
}

func (s norinoriState) view(id int) gin.H {
	return gin.H{
		"session_id": id, "level": s.Level, "size": s.Size, "regions": s.Regions,
	}
}

func StartNorinori(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gameNorinori) {
		return
	}
	var level int
	if !norinoriRequest(c, map[string]any{"level": &level}) || norinori.Size(level) == 0 {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	var state norinoriState
	var start time.Time
	session := startSkillSession(c, gameNorinori, func(seed uint32) (string, error) {
		puzzle, _, err := norinori.Generate(level, seed)
		if err != nil {
			return "", err
		}
		start = time.Now()
		state = norinoriState{Puzzle: puzzle, StartedAtNS: start.UnixNano()}
		data, err := common.Marshal(state)
		return string(data), err
	})
	if session != nil {
		norinoriStarts.Set(norinoriKey(session), start)
		common.ApiSuccess(c, state.view(session.Id))
	}
}

func GetNorinoriState(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gameNorinori) {
		return
	}
	session, err := model.GetResumableSkillSession(c.GetInt("id"), gameNorinori)
	if err != nil {
		common.ApiErrorI18n(c, i18n.MsgGamePlayFailed)
		return
	}
	var state norinoriState
	if state.load(session) {
		window := state.playWindow(session)
		now := time.Now()
		if !now.Before(window.start) && !now.After(window.start.Add(norinoriTTL)) && !window.wallExpired() {
			common.ApiSuccess(c, gin.H{"session": state.view(session.Id)})
			return
		}
	}
	common.ApiSuccess(c, gin.H{"session": nil})
}

func FinishNorinori(c *gin.Context) {
	submittedAt := time.Now()
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gameNorinori) {
		return
	}
	var id int
	var grid [][]int
	if !norinoriRequest(c, map[string]any{"session_id": &id, "grid": &grid}) || id <= 0 || len(grid) == 0 {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	// loadSkillSession would return an unchecked receipt for finished games.
	userID := c.GetInt("id")
	session, err := model.GetLatestGameSession(userID, gameNorinori)
	if err == nil && session != nil && session.Id > id {
		// A prior receipt remains replayable. A prior playing row left by
		// concurrent starts must never be resumed, even after the latest win.
		session, err = model.GetUserGameSession(userID, gameNorinori, id)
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
	var state norinoriState
	// Validate the public regions on every request, including receipt retries.
	// Two different legal solutions can only settle the same session once.
	if !state.load(session) || !norinori.Verify(state.Puzzle, grid) {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	rule := operation_setting.GetGameSetting().Norinori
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
		deadline := window.start.Add(norinoriTTL)
		if time.Now().After(deadline) || window.wallExpired() {
			common.ApiErrorI18n(c, i18n.MsgGameSessionExpired)
			return
		}
		// Upload and lock wait time cannot make an early submission eligible.
		elapsed := min(submittedAt.Sub(window.start), submittedAt.Sub(window.wallStart))
		cells := state.Size * state.Size
		if elapsed < time.Duration(cells)*norinoriMinCellTime {
			common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
			return
		}
		result = settleSkillSession(c, "双格骨牌", rule, session, skillOutcome{
			Deadline: deadline,
			Expired:  window.wallExpired,
			Score:    state.Level,
			Seconds:  min(int(elapsed/time.Second), cells*norinoriSecondsPerCell),
			Detail:   gin.H{"level": state.Level, "size": state.Size, "won": true},
		})
		if result == nil {
			return
		}
		norinoriStarts.Delete(norinoriKey(session))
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
