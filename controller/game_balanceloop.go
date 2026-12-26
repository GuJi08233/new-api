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
	"github.com/QuantumNous/new-api/pkg/balanceloop"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
	"github.com/samber/hot"
	"github.com/tidwall/gjson"
)

const (
	gameBalanceLoop = "balanceloop"
	// Credit only time supported by the number of edges in the verified loop.
	balanceloopMinEdgeTime    = 250 * time.Millisecond
	balanceloopSecondsPerEdge = 15
)

func init() {
	registerGame(&gameDefinition{
		Key:  gameBalanceLoop,
		Kind: operation_setting.GameKindSkill,
		Info: func(ctx *gameContext) (gin.H, error) {
			ctx.Header("Cache-Control", "no-store")
			info, err := skillInfo(ctx, gameBalanceLoop, ctx.Setting.BalanceLoop)
			if err != nil {
				return nil, err
			}
			info["levels"] = balanceloop.Levels
			return info, nil
		},
		Routes: func(group *gin.RouterGroup) {
			group.GET("/state", middleware.GamePollRateLimit("balanceloop-state"), GetBalanceLoopState)
			group.POST("/start", middleware.GamePlayRateLimit("balanceloop-start"), StartBalanceLoop)
			limit := middleware.GamePlayRateLimit("balanceloop-finish")
			group.POST("/finish", limit, FinishBalanceLoop)
			group.POST("/submit", limit, FinishBalanceLoop)
		},
	})
}

type balanceloopState struct {
	balanceloop.Puzzle
	StartedAtNS int64 `json:"started_at_ns"`
}

// Session IDs may be reused when a database is replaced. Only a clock
// belonging to this user's exact round can constrain its persisted times.
type balanceloopClockKey struct {
	userID, sessionID int
	seed              int64
}

func balanceloopClockFor(session *model.GameSession) balanceloopClockKey {
	return balanceloopClockKey{session.UserId, session.Id, session.Seed}
}

// A bounded LRU retains the monotonic reading for live rounds. After
// eviction or restart the two persisted clocks still constrain play.
var balanceloopStarts = hot.NewHotCache[balanceloopClockKey, time.Time](hot.LRU, 16384).Build()

type balanceloopWindow struct {
	start, deadline time.Time // persisted wall clock
	local           time.Time // optional monotonic reading
}

func (s balanceloopState) window(session *model.GameSession) balanceloopWindow {
	start := time.Unix(0, s.StartedAtNS)
	deadline := start.Add(skillSessionTTL * time.Second)
	if session.CreatedAt < start.Unix() {
		// The coarse timestamp includes the whole last second.
		deadline = time.Unix(session.CreatedAt+skillSessionTTL, int64(time.Second-1))
	} else if session.CreatedAt > start.Unix() {
		start = time.Unix(session.CreatedAt, 0)
	}
	local, _, _ := balanceloopStarts.Get(balanceloopClockFor(session))
	return balanceloopWindow{start: start, deadline: deadline, local: local}
}

func (w balanceloopWindow) elapsed(now time.Time) time.Duration {
	elapsed := now.Sub(w.start)
	if !w.local.IsZero() {
		elapsed = min(elapsed, now.Sub(w.local))
	}
	return elapsed
}

// A clock adjustment during upload or lock contention can change which
// deadline comes first. Check both against the same fresh reading.
func (w balanceloopWindow) expired() bool {
	now := time.Now()
	return now.After(w.deadline) || w.elapsed(now) < 0 ||
		(!w.local.IsZero() && now.Sub(w.local) > skillSessionTTL*time.Second)
}

func (s balanceloopState) view(id int) gin.H {
	return gin.H{"session_id": id, "level": s.Level, "size": s.Size, "pearls": s.Pearls}
}

// Match names exactly, including escaped spellings. Consume each target
// only once so duplicate fields cannot collapse during unmarshalling.
// All public inputs are unsigned integers or binary matrices.
func balanceloopFields(raw string, targets map[string]any, stored bool) bool {
	if len(raw) > gameRequestMaxBytes || !gjson.Valid(raw) {
		return false
	}
	obj := gjson.Parse(raw)
	if !obj.IsObject() {
		return false
	}
	// Bound slice allocations before decoding. The largest matrix
	// contains n rows and n*(n-1) binary entries.
	const width = balanceloop.MaxSize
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
		ok = !strings.Contains(value.Raw, "null") && !strings.Contains(value.Raw, "-") &&
			(stored || strings.Count(value.Raw, "[") <= width+1 && strings.Count(value.Raw, ",") < (width-1)*width) &&
			common.UnmarshalJsonStr(value.Raw, target) == nil
		return ok
	})
	return ok
}

func decodeBalanceLoopRequest(c *gin.Context, fields map[string]any) bool {
	body, err := io.ReadAll(http.MaxBytesReader(c.Writer, c.Request.Body, gameRequestMaxBytes))
	return err == nil && balanceloopFields(string(body), fields, false)
}

func loadBalanceLoopState(c *gin.Context, session *model.GameSession) *balanceloopState {
	var state balanceloopState
	var pearls []json.RawMessage
	ok := balanceloopFields(session.State, map[string]any{
		"level": &state.Level, "size": &state.Size, "pearls": &pearls, "started_at_ns": &state.StartedAtNS,
	}, true)
	if !ok || state.StartedAtNS <= 0 || session.CreatedAt <= 0 ||
		state.Size <= 0 || state.Size != balanceloop.Size(state.Level) || len(pearls) > state.Size*state.Size {
		common.ApiErrorI18n(c, i18n.MsgGamePlayFailed)
		return nil
	}
	state.Pearls = make([]balanceloop.Pearl, 0, len(pearls))
	for _, raw := range pearls {
		// Missing coordinates or numbers must not silently become zero.
		pearl := balanceloop.Pearl{Row: -1, Col: -1, Num: -1}
		if !balanceloopFields(string(raw), map[string]any{
			"row": &pearl.Row, "col": &pearl.Col, "color": &pearl.Color, "num": &pearl.Num,
		}, false) {
			common.ApiErrorI18n(c, i18n.MsgGamePlayFailed)
			return nil
		}
		state.Pearls = append(state.Pearls, pearl)
	}
	if !state.Valid() {
		common.ApiErrorI18n(c, i18n.MsgGamePlayFailed)
		return nil
	}
	return &state
}

func StartBalanceLoop(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gameBalanceLoop) {
		return
	}
	var level int
	if !decodeBalanceLoopRequest(c, map[string]any{"level": &level}) || balanceloop.Size(level) == 0 {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	userID := c.GetInt("id")
	if !passGamePlayTurnstile(c, operation_setting.GetGameSetting(), gameBalanceLoop, userID) {
		return
	}
	seed, err := newGameSeed()
	var state balanceloopState
	if err == nil {
		state.Puzzle, _, err = balanceloop.Generate(level, seed)
	}
	var session *model.GameSession
	var startedAt time.Time
	if err == nil {
		session, err = model.CreateTimedGameSession(userID, gameBalanceLoop, seed, func(start time.Time) (string, error) {
			startedAt = start
			state.StartedAtNS = start.UnixNano()
			data, err := common.Marshal(state)
			return string(data), err
		})
	}
	if err != nil {
		common.SysError(fmt.Sprintf("failed to start balanceloop for user %d: %v", userID, err))
		common.ApiErrorI18n(c, i18n.MsgGameStartFailed)
		return
	}
	// Publish the transaction timestamp only once the new round commits.
	balanceloopStarts.Set(balanceloopClockFor(session), startedAt)
	common.ApiSuccess(c, state.view(session.Id))
}

func GetBalanceLoopState(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gameBalanceLoop) {
		return
	}
	session, err := model.GetResumableSkillSession(c.GetInt("id"), gameBalanceLoop)
	if err != nil {
		common.ApiErrorI18n(c, i18n.MsgGamePlayFailed)
		return
	}
	if session == nil || session.CreatedAt < common.GetTimestamp()-skillSessionTTL {
		common.ApiSuccess(c, gin.H{"session": nil})
		return
	}
	state := loadBalanceLoopState(c, session)
	if state == nil {
		return
	}
	if state.window(session).expired() {
		common.ApiSuccess(c, gin.H{"session": nil})
		return
	}
	common.ApiSuccess(c, gin.H{"session": state.view(session.Id)})
}

func FinishBalanceLoop(c *gin.Context) {
	// Never count time spent uploading or waiting for database locks as play.
	submittedAt := time.Now()
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gameBalanceLoop) {
		return
	}
	var id int
	var level, size *int
	var answer balanceloop.Edges
	if !decodeBalanceLoopRequest(c, map[string]any{
		"session_id": &id, "level": &level, "size": &size,
		"hEdges": &answer.HEdges, "vEdges": &answer.VEdges,
	}) || id <= 0 || len(answer.HEdges) == 0 || len(answer.VEdges) == 0 {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	userID := c.GetInt("id")
	session, err := model.GetLatestGameSession(userID, gameBalanceLoop)
	// A previous receipt remains replayable. Older playing rows left by
	// competing starts may never be played, even after the latest win.
	if err == nil && session != nil && session.Id > id {
		session, err = model.GetUserGameSession(userID, gameBalanceLoop, id)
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
	state := loadBalanceLoopState(c, session)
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
	if (level != nil && *level != state.Level) || (size != nil && *size != state.Size) || !balanceloop.Verify(state.Puzzle, answer) {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	rule := operation_setting.GetGameSetting().BalanceLoop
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
		if elapsed < time.Duration(count)*balanceloopMinEdgeTime {
			common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
			return
		}
		result = settleSkillSession(c, "平衡环路", rule, session, skillOutcome{
			Deadline: window.deadline,
			Expired:  window.expired,
			Score:    state.Level,
			Seconds:  min(int(elapsed/time.Second), count*balanceloopSecondsPerEdge),
			Detail:   gin.H{"level": state.Level, "size": state.Size, "won": true},
		})
		if result == nil {
			return
		}
	default:
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	balanceloopStarts.Delete(balanceloopClockFor(session))
	view := gin.H{}
	for _, key := range []string{"session_id", "score", "reward", "limited_by", "progress", "balance", "best_score", "rule", "free_daily_limit"} {
		view[key] = result[key]
	}
	common.ApiSuccess(c, view)
}
