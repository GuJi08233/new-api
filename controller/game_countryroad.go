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
	"github.com/QuantumNous/new-api/pkg/countryroad"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
	"github.com/samber/hot"
	"github.com/tidwall/gjson"
)

const (
	gameCountryRoad = "countryroad"
	// Credit only time supported by the number of verified loop edges.
	countryroadMinEdgeTime    = 250 * time.Millisecond
	countryroadSecondsPerEdge = 15
)

func init() {
	registerGame(&gameDefinition{
		Key:  gameCountryRoad,
		Kind: operation_setting.GameKindSkill,
		Info: func(ctx *gameContext) (gin.H, error) {
			ctx.Header("Cache-Control", "no-store")
			info, err := skillInfo(ctx, gameCountryRoad, ctx.Setting.CountryRoad)
			if err != nil {
				return nil, err
			}
			info["levels"] = countryroad.Levels
			return info, nil
		},
		Routes: func(group *gin.RouterGroup) {
			group.GET("/state", middleware.GamePollRateLimit("countryroad-state"), GetCountryRoadState)
			group.POST("/start", middleware.GamePlayRateLimit("countryroad-start"), StartCountryRoad)
			limit := middleware.GamePlayRateLimit("countryroad-finish")
			group.POST("/finish", limit, FinishCountryRoad)
			group.POST("/submit", limit, FinishCountryRoad)
		},
	})
}

type countryroadState struct {
	countryroad.Puzzle
	StartedAtNS int64 `json:"started_at_ns"`
}

// Session IDs may be reused when a database is replaced. Only a clock
// belonging to this user's exact round can constrain its persisted times.
type countryroadClockKey struct {
	userID, sessionID int
	seed              int64
}

func countryroadClockFor(session *model.GameSession) countryroadClockKey {
	return countryroadClockKey{session.UserId, session.Id, session.Seed}
}

// A bounded LRU retains the monotonic reading for live rounds. After
// eviction or restart the two persisted clocks still constrain play.
var countryroadStarts = hot.NewHotCache[countryroadClockKey, time.Time](hot.LRU, 16384).Build()

type countryroadWindow struct {
	start, deadline time.Time // persisted wall clock
	local           time.Time // optional monotonic reading
}

func (s countryroadState) window(session *model.GameSession) countryroadWindow {
	start := time.Unix(0, s.StartedAtNS)
	deadline := start.Add(skillSessionTTL * time.Second)
	if session.CreatedAt < start.Unix() {
		// The coarse timestamp includes the whole last second.
		deadline = time.Unix(session.CreatedAt+skillSessionTTL, int64(time.Second-1))
	} else if session.CreatedAt > start.Unix() {
		start = time.Unix(session.CreatedAt, 0)
	}
	local, _, _ := countryroadStarts.Get(countryroadClockFor(session))
	return countryroadWindow{start: start, deadline: deadline, local: local}
}

func (w countryroadWindow) elapsed(now time.Time) time.Duration {
	elapsed := now.Sub(w.start)
	if !w.local.IsZero() {
		elapsed = min(elapsed, now.Sub(w.local))
	}
	return elapsed
}

// A clock adjustment during upload or lock contention can change which
// deadline comes first. Check both against the same fresh reading.
func (w countryroadWindow) expired() bool {
	now := time.Now()
	return now.After(w.deadline) || w.elapsed(now) < 0 ||
		(!w.local.IsZero() && now.Sub(w.local) > skillSessionTTL*time.Second)
}

func (s countryroadState) view(id int) gin.H {
	return gin.H{
		"session_id": id, "level": s.Level, "size": s.Size,
		"regions": s.Regions, "clues": s.Clues,
	}
}

// Match names exactly, including escaped spellings. Consume each target
// only once so duplicate fields cannot collapse during unmarshalling.
// All public inputs are unsigned integers or matrices of them.
func countryroadFields(raw string, targets map[string]any, stored bool) bool {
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
		// At most 10 rows and 100 cells or clues per field.
		// Reject null and negative zero before they collapse into integer zero.
		ok = target != nil && !strings.Contains(value.Raw, "null") && !strings.Contains(value.Raw, "-") &&
			strings.Count(value.Raw, "[") <= 11 && strings.Count(value.Raw, ",") < 100 &&
			common.UnmarshalJsonStr(value.Raw, target) == nil
		targets[name] = nil
		return ok
	})
	return ok
}

func decodeCountryRoadRequest(c *gin.Context, fields map[string]any) bool {
	body, err := io.ReadAll(http.MaxBytesReader(c.Writer, c.Request.Body, gameRequestMaxBytes))
	return err == nil && countryroadFields(string(body), fields, false)
}

func loadCountryRoadState(c *gin.Context, session *model.GameSession) *countryroadState {
	var state countryroadState
	if session.CreatedAt > 0 && countryroadFields(session.State, map[string]any{
		"level": &state.Level, "size": &state.Size, "regions": &state.Regions,
		"clues": &state.Clues, "started_at_ns": &state.StartedAtNS,
	}, true) && state.StartedAtNS > 0 && state.Valid() {
		return &state
	}
	common.ApiErrorI18n(c, i18n.MsgGamePlayFailed)
	return nil
}

func StartCountryRoad(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gameCountryRoad) {
		return
	}
	var level int
	if !decodeCountryRoadRequest(c, map[string]any{"level": &level}) || countryroad.Size(level) == 0 {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	var state countryroadState
	var startedAt time.Time
	session := startSkillSession(c, gameCountryRoad, func(seed uint32) (string, error) {
		p, _, err := countryroad.Generate(level, seed)
		if err != nil {
			return "", err
		}
		startedAt = time.Now()
		state = countryroadState{Puzzle: p, StartedAtNS: startedAt.UnixNano()}
		data, err := common.Marshal(state)
		return string(data), err
	})
	if session != nil {
		countryroadStarts.Set(countryroadClockFor(session), startedAt)
		common.ApiSuccess(c, state.view(session.Id))
	}
}

func GetCountryRoadState(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gameCountryRoad) {
		return
	}
	session, err := model.GetResumableSkillSession(c.GetInt("id"), gameCountryRoad)
	if err != nil {
		common.ApiErrorI18n(c, i18n.MsgGamePlayFailed)
		return
	}
	if session == nil || session.CreatedAt < common.GetTimestamp()-skillSessionTTL {
		common.ApiSuccess(c, gin.H{"session": nil})
		return
	}
	state := loadCountryRoadState(c, session)
	if state == nil {
		return
	}
	if state.window(session).expired() {
		common.ApiSuccess(c, gin.H{"session": nil})
		return
	}
	common.ApiSuccess(c, gin.H{"session": state.view(session.Id)})
}

func FinishCountryRoad(c *gin.Context) {
	// Never count time spent uploading or waiting for database locks as play.
	submittedAt := time.Now()
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gameCountryRoad) {
		return
	}
	var id int
	var level, size *int
	var answer countryroad.Answer
	if !decodeCountryRoadRequest(c, map[string]any{
		"session_id": &id, "level": &level, "size": &size,
		"hLinks": &answer.HLinks, "vLinks": &answer.VLinks,
	}) || id <= 0 || len(answer.HLinks) == 0 || len(answer.VLinks) == 0 {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	userID := c.GetInt("id")
	session, err := model.GetLatestGameSession(userID, gameCountryRoad)
	// A previous receipt remains replayable. Older playing rows left by
	// competing starts may never be played, even after the latest win.
	if err == nil && session != nil && session.Id > id {
		session, err = model.GetUserGameSession(userID, gameCountryRoad, id)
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
	state := loadCountryRoadState(c, session)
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
	if (level != nil && *level != state.Level) || (size != nil && *size != state.Size) || !countryroad.Verify(state.Puzzle, answer) {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	rule := operation_setting.GetGameSetting().CountryRoad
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
		if elapsed < time.Duration(count)*countryroadMinEdgeTime {
			common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
			return
		}
		result = settleSkillSession(c, "乡间小路", rule, session, skillOutcome{
			Deadline: window.deadline,
			Expired:  window.expired,
			Score:    state.Level,
			Seconds:  min(int(elapsed/time.Second), count*countryroadSecondsPerEdge),
			Detail:   gin.H{"level": state.Level, "size": state.Size, "won": true},
		})
		if result == nil {
			return
		}
	default:
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	countryroadStarts.Delete(countryroadClockFor(session))
	view := gin.H{}
	for _, key := range []string{"session_id", "score", "reward", "limited_by", "progress", "balance", "best_score", "rule", "free_daily_limit"} {
		view[key] = result[key]
	}
	common.ApiSuccess(c, view)
}
