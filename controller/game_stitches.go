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
	"github.com/QuantumNous/new-api/pkg/stitches"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
	"github.com/samber/hot"
	"github.com/tidwall/gjson"
)

const (
	gameStitches = "stitches"
	// Credit only time supported by the number of verified stitches.
	stitchesMinEdgeTime    = 500 * time.Millisecond
	stitchesSecondsPerEdge = 30
)

func init() {
	registerGame(&gameDefinition{
		Key:  gameStitches,
		Kind: operation_setting.GameKindSkill,
		Info: func(ctx *gameContext) (gin.H, error) {
			ctx.Header("Cache-Control", "no-store")
			info, err := skillInfo(ctx, gameStitches, ctx.Setting.Stitches)
			if err != nil {
				return nil, err
			}
			info["levels"] = stitches.Levels
			return info, nil
		},
		Routes: func(group *gin.RouterGroup) {
			group.GET("/state", middleware.GamePollRateLimit("stitches-state"), GetStitchesState)
			group.POST("/start", middleware.GamePlayRateLimit("stitches-start"), StartStitches)
			limit := middleware.GamePlayRateLimit("stitches-finish")
			group.POST("/finish", limit, FinishStitches)
			group.POST("/submit", limit, FinishStitches)
		},
	})
}

type stitchesState struct {
	stitches.Puzzle
	StartedAtNS int64 `json:"started_at_ns"`
}

// Session IDs may be reused when a database is replaced. Only a clock
// belonging to this user's exact round can constrain its persisted times.
type stitchesClockKey struct {
	userID, sessionID int
	seed              int64
}

func stitchesClockFor(session *model.GameSession) stitchesClockKey {
	return stitchesClockKey{session.UserId, session.Id, session.Seed}
}

// A bounded LRU retains the monotonic reading for live rounds. After
// eviction or restart the two persisted clocks still constrain play.
var stitchesStarts = hot.NewHotCache[stitchesClockKey, time.Time](hot.LRU, 16384).Build()

type stitchesWindow struct {
	start, deadline time.Time // persisted wall clock
	local           time.Time // optional monotonic reading
}

func (s stitchesState) window(session *model.GameSession) stitchesWindow {
	start := time.Unix(0, s.StartedAtNS)
	deadline := start.Add(skillSessionTTL * time.Second)
	if session.CreatedAt < start.Unix() {
		// The coarse timestamp includes the whole last second.
		deadline = time.Unix(session.CreatedAt+skillSessionTTL, int64(time.Second-1))
	} else if session.CreatedAt > start.Unix() {
		start = time.Unix(session.CreatedAt, 0)
	}
	local, _, _ := stitchesStarts.Get(stitchesClockFor(session))
	return stitchesWindow{start: start, deadline: deadline, local: local}
}

func (w stitchesWindow) elapsed(now time.Time) time.Duration {
	elapsed := now.Sub(w.start)
	if !w.local.IsZero() {
		elapsed = min(elapsed, now.Sub(w.local))
	}
	return elapsed
}

// A clock adjustment during upload or lock contention can change which
// deadline comes first. Check both against the same fresh reading.
func (w stitchesWindow) expired() bool {
	now := time.Now()
	return now.After(w.deadline) || w.elapsed(now) < 0 ||
		(!w.local.IsZero() && now.Sub(w.local) > skillSessionTTL*time.Second)
}

func (s stitchesState) view(id int) gin.H {
	return gin.H{
		"session_id": id, "level": s.Level, "size": s.Size,
		"regions": s.Regions, "rowCounts": s.RowCounts, "colCounts": s.ColCounts,
	}
}

// Match names exactly, including escaped spellings. Consume each target
// only once so duplicate fields cannot collapse during unmarshalling.
// All public inputs are unsigned integers or matrices of them.
func stitchesFields(raw string, targets map[string]any, stored bool) bool {
	if len(raw) > gameRequestMaxBytes || !gjson.Valid(raw) {
		return false
	}
	obj := gjson.Parse(raw)
	if !obj.IsObject() {
		return false
	}
	ok := true
	obj.ForEach(func(key, value gjson.Result) bool {
		name := key.String()
		target, known := targets[name]
		if !known {
			// Ignore private metadata on persisted rounds only.
			ok = stored
			return ok
		}
		// The largest array is the answer, with four numbers per edge.
		// Reject null and negative zero before they collapse into integer zero.
		ok = target != nil && !strings.Contains(value.Raw, "null") && !strings.Contains(value.Raw, "-") &&
			strings.Count(value.Raw, "[") <= 1+stitches.MaxStitches && strings.Count(value.Raw, ",") < 4*stitches.MaxStitches &&
			common.UnmarshalJsonStr(value.Raw, target) == nil
		targets[name] = nil
		return ok
	})
	return ok
}

func decodeStitchesRequest(c *gin.Context, fields map[string]any) bool {
	body, err := io.ReadAll(http.MaxBytesReader(c.Writer, c.Request.Body, gameRequestMaxBytes))
	return err == nil && stitchesFields(string(body), fields, false)
}

func loadStitchesState(c *gin.Context, session *model.GameSession) *stitchesState {
	var state stitchesState
	if session.CreatedAt > 0 && stitchesFields(session.State, map[string]any{
		"level": &state.Level, "size": &state.Size, "regions": &state.Regions,
		"rowCounts": &state.RowCounts, "colCounts": &state.ColCounts, "started_at_ns": &state.StartedAtNS,
	}, true) && state.StartedAtNS > 0 && state.Valid() {
		return &state
	}
	common.ApiErrorI18n(c, i18n.MsgGamePlayFailed)
	return nil
}

func StartStitches(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gameStitches) {
		return
	}
	var level int
	if !decodeStitchesRequest(c, map[string]any{"level": &level}) || stitches.Size(level) == 0 {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	var state stitchesState
	var startedAt time.Time
	session := startSkillSession(c, gameStitches, func(seed uint32) (string, error) {
		p, _, err := stitches.Generate(level, seed)
		if err != nil {
			return "", err
		}
		startedAt = time.Now()
		state = stitchesState{Puzzle: p, StartedAtNS: startedAt.UnixNano()}
		data, err := common.Marshal(state)
		return string(data), err
	})
	if session != nil {
		stitchesStarts.Set(stitchesClockFor(session), startedAt)
		common.ApiSuccess(c, state.view(session.Id))
	}
}

func GetStitchesState(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gameStitches) {
		return
	}
	session, err := model.GetResumableSkillSession(c.GetInt("id"), gameStitches)
	if err != nil {
		common.ApiErrorI18n(c, i18n.MsgGamePlayFailed)
		return
	}
	if session == nil || session.CreatedAt < common.GetTimestamp()-skillSessionTTL {
		common.ApiSuccess(c, gin.H{"session": nil})
		return
	}
	state := loadStitchesState(c, session)
	if state == nil {
		return
	}
	if state.window(session).expired() {
		common.ApiSuccess(c, gin.H{"session": nil})
		return
	}
	common.ApiSuccess(c, gin.H{"session": state.view(session.Id)})
}

func FinishStitches(c *gin.Context) {
	// Never count time spent uploading or waiting for database locks as play.
	submittedAt := time.Now()
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gameStitches) {
		return
	}
	var id int
	var level, size *int
	var edges [][]int
	if !decodeStitchesRequest(c, map[string]any{
		"session_id": &id, "level": &level, "size": &size,
		"stitches": &edges,
	}) || id <= 0 || len(edges) == 0 || len(edges) > stitches.MaxStitches {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	// Decode slices first. Unmarshalling directly into [4]int would pad
	// short edges with zeroes and silently discard trailing coordinates.
	answer := make(stitches.Answer, len(edges))
	for i, e := range edges {
		if len(e) != 4 {
			common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
			return
		}
		answer[i] = [4]int(e)
	}
	userID := c.GetInt("id")
	session, err := model.GetLatestGameSession(userID, gameStitches)
	// A previous receipt remains replayable. Older playing rows left by
	// competing starts may never be played, even after the latest win.
	if err == nil && session != nil && session.Id > id {
		session, err = model.GetUserGameSession(userID, gameStitches, id)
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
	state := loadStitchesState(c, session)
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
	if (level != nil && *level != state.Level) || (size != nil && *size != state.Size) || !stitches.Verify(state.Puzzle, answer) {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	rule := operation_setting.GetGameSetting().Stitches
	var result gin.H
	switch session.Status {
	case model.GameSessionStatusFinished:
		result, err = skillSettledView(c, session, rule)
		if err != nil {
			respondGameFinishRetry(c)
			return
		}
	case model.GameSessionStatusPlaying:
		count := len(answer)
		if elapsed < time.Duration(count)*stitchesMinEdgeTime {
			common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
			return
		}
		result = settleSkillSession(c, "缝线配对", rule, session, skillOutcome{
			Deadline: window.deadline,
			Expired:  window.expired,
			Score:    state.Level,
			Seconds:  min(int(elapsed/time.Second), count*stitchesSecondsPerEdge),
			Detail:   gin.H{"level": state.Level, "size": state.Size, "won": true},
		})
		if result == nil {
			return
		}
	default:
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	stitchesStarts.Delete(stitchesClockFor(session))
	view := gin.H{}
	for _, key := range []string{"session_id", "score", "reward", "limited_by", "progress", "balance", "best_score", "rule", "free_daily_limit"} {
		view[key] = result[key]
	}
	common.ApiSuccess(c, view)
}
