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
	"github.com/QuantumNous/new-api/pkg/tatamibari"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
	"github.com/samber/hot"
	"github.com/tidwall/gjson"
)

const (
	gameTatamibari = "tatamibari"
	// A small per-piece floor prevents an instant replay from counting as a
	// human solve. The reward duration remains the configured 180 seconds.
	tatamibariMinRectTime = 100 * time.Millisecond
)

func init() {
	registerGame(&gameDefinition{
		Key:  gameTatamibari,
		Kind: operation_setting.GameKindSkill,
		Info: func(ctx *gameContext) (gin.H, error) {
			ctx.Header("Cache-Control", "no-store")
			info, err := skillInfo(ctx, gameTatamibari, ctx.Setting.Tatamibari)
			if err != nil {
				return nil, err
			}
			info["levels"] = tatamibari.Levels
			return info, nil
		},
		Routes: func(group *gin.RouterGroup) {
			group.GET("/state", middleware.GamePollRateLimit("tatamibari-state"), GetTatamibariState)
			group.POST("/start", middleware.GamePlayRateLimit("tatamibari-start"), StartTatamibari)
			limit := middleware.GamePlayRateLimit("tatamibari-finish")
			group.POST("/submit", limit, FinishTatamibari)
			group.POST("/finish", limit, FinishTatamibari)
		},
	})
}

type tatamibariState struct {
	tatamibari.Puzzle
	StartedAtNS int64 `json:"started_at_ns"`
}

type tatamibariClockKey struct {
	userID, sessionID int
	seed              int64
}

func tatamibariKey(session *model.GameSession) tatamibariClockKey {
	return tatamibariClockKey{session.UserId, session.Id, session.Seed}
}

// Bound both memory and lookup work when a player repeatedly replaces a
// round. Eviction falls back to the timestamps persisted in the transaction.
var tatamibariStarts = hot.NewHotCache[tatamibariClockKey, time.Time](hot.LRU, 16384).Build()

func rememberTatamibariStart(session *model.GameSession, start time.Time) {
	tatamibariStarts.Set(tatamibariKey(session), start)
}

func forgetTatamibariStart(session *model.GameSession) {
	tatamibariStarts.Delete(tatamibariKey(session))
}

type tatamibariWindow struct {
	start, wallStart, wallDeadline time.Time
}

func (s tatamibariState) playWindow(session *model.GameSession) tatamibariWindow {
	wall := time.Unix(0, s.StartedAtNS)
	start, cached, _ := tatamibariStarts.Get(tatamibariKey(session))
	if !cached {
		start = wall
	}
	deadline := wall.Add(skillSessionTTL * time.Second)
	if session.CreatedAt < wall.Unix() {
		deadline = time.Unix(session.CreatedAt+skillSessionTTL, int64(time.Second-1))
	} else if session.CreatedAt > wall.Unix() {
		wall = time.Unix(session.CreatedAt, 0)
	}
	return tatamibariWindow{start: start, wallStart: wall, wallDeadline: deadline}
}

func (w tatamibariWindow) expired() bool {
	now := time.Now()
	return now.Before(w.wallStart) || now.After(w.wallDeadline) || now.Before(w.start) || now.After(w.start.Add(skillSessionTTL*time.Second))
}

func (s tatamibariState) view(id int) gin.H {
	return gin.H{"session_id": id, "level": s.Level, "size": s.Size, "clues": s.Clues}
}

// decodeTatamibariFields walks every occurrence so escaped duplicate keys and
// unknown client fields cannot be folded away by a normal JSON decoder.
func decodeTatamibariFields(object gjson.Result, fields map[string]any, stored bool) bool {
	if !object.IsObject() {
		return false
	}
	ok := true
	object.ForEach(func(key, value gjson.Result) bool {
		name := key.String()
		target, known := fields[name]
		if !known {
			fields[name] = nil
			ok = stored
			return ok
		}
		if target == nil {
			ok = false
			return false
		}
		fields[name] = nil
		if boxes, list := target.(*[]tatamibari.Rect); list {
			ok = decodeTatamibariRects(value, boxes)
			return ok
		}
		raw := value.Raw
		// JSON null, negative zero and decimal/exponent forms are not integers.
		switch target.(type) {
		case *int, *int64, **int:
			if value.Type != gjson.Number || strings.ContainsAny(raw, "-.eE+") {
				ok = false
				return false
			}
		default:
			if strings.Contains(raw, "null") {
				ok = false
				return false
			}
		}
		ok = common.UnmarshalJsonStr(raw, target) == nil
		return ok
	})
	return ok
}

func decodeTatamibariRects(value gjson.Result, rects *[]tatamibari.Rect) bool {
	if !value.IsArray() {
		return false
	}
	ok := true
	value.ForEach(func(_, item gjson.Result) bool {
		if len(*rects) >= 100 {
			ok = false
			return false
		}
		box := tatamibari.Rect{R: -1, C: -1, H: -1, W: -1}
		fields := map[string]any{"r": &box.R, "c": &box.C, "h": &box.H, "w": &box.W}
		if !decodeTatamibariFields(item, fields, false) || box.R < 0 || box.C < 0 || box.H <= 0 || box.W <= 0 {
			ok = false
			return false
		}
		*rects = append(*rects, box)
		return true
	})
	return ok && len(*rects) > 0
}

func decodeTatamibariRequest(c *gin.Context, fields map[string]any) bool {
	body, err := io.ReadAll(http.MaxBytesReader(c.Writer, c.Request.Body, gameRequestMaxBytes))
	return err == nil && gjson.ValidBytes(body) && decodeTatamibariFields(gjson.ParseBytes(body), fields, false)
}

func loadTatamibariState(c *gin.Context, session *model.GameSession) *tatamibariState {
	var state tatamibariState
	valid := session != nil && session.CreatedAt > 0 && len(session.State) <= gameRequestMaxBytes && gjson.Valid(session.State) &&
		decodeTatamibariFields(gjson.Parse(session.State), map[string]any{
			"level": &state.Level, "size": &state.Size, "clues": &state.Clues, "started_at_ns": &state.StartedAtNS,
		}, true)
	if !valid || state.StartedAtNS <= 0 || !state.Valid() {
		common.ApiErrorI18n(c, i18n.MsgGamePlayFailed)
		return nil
	}
	return &state
}

func StartTatamibari(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gameTatamibari) {
		return
	}
	var level int
	if !decodeTatamibariRequest(c, map[string]any{"level": &level}) || tatamibari.Size(level) == 0 {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	userID := c.GetInt("id")
	if !passGamePlayTurnstile(c, operation_setting.GetGameSetting(), gameTatamibari, userID) {
		return
	}
	seed, err := newGameSeed()
	var state tatamibariState
	if err == nil {
		state.Puzzle, _, err = tatamibari.Generate(level, seed)
	}
	var session *model.GameSession
	var started time.Time
	if err == nil {
		session, err = model.CreateTimedGameSession(userID, gameTatamibari, seed, func(start time.Time) (string, error) {
			started = start
			state.StartedAtNS = start.UnixNano()
			data, marshalErr := common.Marshal(state)
			return string(data), marshalErr
		})
	}
	if err != nil {
		common.SysError(fmt.Sprintf("failed to start tatamibari for user %d: %v", userID, err))
		common.ApiErrorI18n(c, i18n.MsgGameStartFailed)
		return
	}
	rememberTatamibariStart(session, started)
	common.ApiSuccess(c, state.view(session.Id))
}

func GetTatamibariState(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gameTatamibari) {
		return
	}
	session, err := model.GetResumableSkillSession(c.GetInt("id"), gameTatamibari)
	if err != nil {
		common.ApiErrorI18n(c, i18n.MsgGamePlayFailed)
		return
	}
	if session == nil || session.CreatedAt < common.GetTimestamp()-skillSessionTTL {
		common.ApiSuccess(c, gin.H{"session": nil})
		return
	}
	state := loadTatamibariState(c, session)
	if state == nil {
		return
	}
	window := state.playWindow(session)
	if window.expired() {
		common.ApiSuccess(c, gin.H{"session": nil})
		return
	}
	common.ApiSuccess(c, gin.H{"session": state.view(session.Id)})
}

func FinishTatamibari(c *gin.Context) {
	submittedAt := time.Now()
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gameTatamibari) {
		return
	}
	var id int
	var level, size *int
	var rects []tatamibari.Rect
	if !decodeTatamibariRequest(c, map[string]any{
		"session_id": &id, "level": &level, "size": &size, "rects": &rects,
	}) || id <= 0 || len(rects) == 0 {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	userID := c.GetInt("id")
	session, err := model.GetLatestGameSession(userID, gameTatamibari)
	if err == nil && session != nil && session.Id > id {
		session, err = model.GetUserGameSession(userID, gameTatamibari, id)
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
	state := loadTatamibariState(c, session)
	if state == nil {
		return
	}
	validAnswer := tatamibari.Verify(state.Puzzle, rects)
	if (level != nil && *level != state.Level) || (size != nil && *size != state.Size) || !validAnswer {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	rule := operation_setting.GetGameSetting().Tatamibari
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
		deadline := window.start.Add(skillSessionTTL * time.Second)
		if submittedAt.After(deadline) || submittedAt.After(window.wallDeadline) || window.expired() {
			common.ApiErrorI18n(c, i18n.MsgGameSessionExpired)
			return
		}
		elapsed := min(submittedAt.Sub(window.start), submittedAt.Sub(window.wallStart))
		if elapsed < time.Duration(len(rects))*tatamibariMinRectTime {
			common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
			return
		}
		result = settleSkillSession(c, "榻榻米分格", rule, session, skillOutcome{
			Deadline: deadline,
			Expired:  window.expired,
			Score:    state.Level,
			// Even the shortest medium board must allow the default
			// 180 seconds. Never credit more than the measured play time.
			Seconds: min(int(elapsed/time.Second), max(180, len(rects)*15)),
			Detail:  gin.H{"level": state.Level, "size": state.Size, "won": true},
		})
		if result == nil {
			return
		}
		forgetTatamibariStart(session)
	default:
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	view := gin.H{}
	for _, key := range []string{"session_id", "score", "reward", "limited_by", "progress", "balance", "best_score", "rule", "free_daily_limit"} {
		view[key] = result[key]
	}
	common.ApiSuccess(c, view)
}
