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
	"github.com/QuantumNous/new-api/pkg/tracks"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
	"github.com/samber/hot"
	"github.com/tidwall/gjson"
)

const (
	gameTracks = "tracks"
	// Credit only time supported by the number of edges in the verified route.
	tracksMinEdgeTime    = 250 * time.Millisecond
	tracksSecondsPerEdge = 15
)

func init() {
	registerGame(&gameDefinition{
		Key:  gameTracks,
		Kind: operation_setting.GameKindSkill,
		Info: func(ctx *gameContext) (gin.H, error) {
			ctx.Header("Cache-Control", "no-store")
			info, err := skillInfo(ctx, gameTracks, ctx.Setting.Tracks)
			if err != nil {
				return nil, err
			}
			info["levels"] = tracks.Levels
			return info, nil
		},
		Routes: func(group *gin.RouterGroup) {
			group.GET("/state", middleware.GamePollRateLimit("tracks-state"), GetTracksState)
			group.POST("/start", middleware.GamePlayRateLimit("tracks-start"), StartTracks)
			limit := middleware.GamePlayRateLimit("tracks-finish")
			group.POST("/finish", limit, FinishTracks)
			group.POST("/submit", limit, FinishTracks)
		},
	})
}

type tracksState struct {
	tracks.Puzzle
	StartedAtNS int64 `json:"started_at_ns"`
}

// Session IDs may be reused when a database is replaced. Only a clock
// belonging to this user's exact round can constrain its persisted times.
type tracksClockKey struct {
	userID, sessionID int
	seed              int64
}

func tracksClockFor(session *model.GameSession) tracksClockKey {
	return tracksClockKey{session.UserId, session.Id, session.Seed}
}

// A bounded LRU retains the monotonic reading for live rounds. After
// eviction or restart the two persisted clocks still constrain play.
var tracksStarts = hot.NewHotCache[tracksClockKey, time.Time](hot.LRU, 16384).Build()

type tracksWindow struct {
	start, deadline time.Time // persisted wall clock
	local           time.Time // optional monotonic reading
}

func (s tracksState) window(session *model.GameSession) tracksWindow {
	start := time.Unix(0, s.StartedAtNS)
	deadline := start.Add(skillSessionTTL * time.Second)
	if session.CreatedAt < start.Unix() {
		// The coarse timestamp includes the whole last second.
		deadline = time.Unix(session.CreatedAt+skillSessionTTL, int64(time.Second-1))
	} else if session.CreatedAt > start.Unix() {
		start = time.Unix(session.CreatedAt, 0)
	}
	local, _, _ := tracksStarts.Get(tracksClockFor(session))
	return tracksWindow{start: start, deadline: deadline, local: local}
}

func (w tracksWindow) elapsed(now time.Time) time.Duration {
	elapsed := now.Sub(w.start)
	if !w.local.IsZero() {
		elapsed = min(elapsed, now.Sub(w.local))
	}
	return elapsed
}

// A clock adjustment during upload or lock contention can change which
// deadline comes first. Check both against the same fresh reading.
func (w tracksWindow) expired() bool {
	now := time.Now()
	return now.After(w.deadline) || w.elapsed(now) < 0 ||
		(!w.local.IsZero() && now.Sub(w.local) > skillSessionTTL*time.Second)
}

func (s tracksState) view(id int) gin.H {
	return gin.H{
		"session_id": id, "level": s.Level, "size": s.Size,
		"rowClues": s.RowClues, "colClues": s.ColClues,
		"start": s.Start, "end": s.End, "givens": s.Givens,
	}
}

// Consume each exact key once, after unescaping. Reject null and negative zero
// before conversion to int can silently turn them into valid empty links.
func tracksFields(raw string, targets map[string]any, stored bool) bool {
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
			// Private metadata on stored rounds is never part of the public view.
			ok = stored
			return ok
		}
		// The largest submitted matrix has 10 rows and 90 entries.
		ok = target != nil && !strings.Contains(value.Raw, "null") && !strings.Contains(value.Raw, "-") &&
			(stored || strings.Count(value.Raw, "[") <= 11 && strings.Count(value.Raw, ",") < 90) &&
			common.UnmarshalJsonStr(value.Raw, target) == nil
		targets[name] = nil
		return ok
	})
	return ok
}

func decodeTracksRequest(c *gin.Context, fields map[string]any) bool {
	body, err := io.ReadAll(http.MaxBytesReader(c.Writer, c.Request.Body, gameRequestMaxBytes))
	return err == nil && tracksFields(string(body), fields, false)
}

func (s *tracksState) decode(raw string) bool {
	var stations [2]json.RawMessage
	var givens []json.RawMessage
	if !tracksFields(raw, map[string]any{
		"level": &s.Level, "size": &s.Size, "rowClues": &s.RowClues, "colClues": &s.ColClues,
		"start": &stations[0], "end": &stations[1], "givens": &givens, "started_at_ns": &s.StartedAtNS,
	}, true) || s.StartedAtNS <= 0 || s.Size <= 0 || s.Size != tracks.Size(s.Level) || givens == nil || len(givens) > s.Size*s.Size {
		return false
	}
	// Row and column zero are valid coordinates. Keep missing keys distinct.
	for i, station := range []*tracks.Station{&s.Start, &s.End} {
		station.Row, station.Col = -1, -1
		if !tracksFields(string(stations[i]), map[string]any{
			"row": &station.Row, "col": &station.Col, "side": &station.Side,
		}, false) {
			return false
		}
	}
	s.Givens = make([]tracks.Given, len(givens))
	for i, raw := range givens {
		g := &s.Givens[i]
		g.Row, g.Col = -1, -1
		if !tracksFields(string(raw), map[string]any{"row": &g.Row, "col": &g.Col, "mask": &g.Mask}, false) {
			return false
		}
	}
	return s.Valid()
}

func loadTracksState(c *gin.Context, session *model.GameSession) *tracksState {
	var state tracksState
	if session.CreatedAt > 0 && state.decode(session.State) {
		return &state
	}
	common.ApiErrorI18n(c, i18n.MsgGamePlayFailed)
	return nil
}

func StartTracks(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gameTracks) {
		return
	}
	var level int
	if !decodeTracksRequest(c, map[string]any{"level": &level}) || tracks.Size(level) == 0 {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	userID := c.GetInt("id")
	if !passGamePlayTurnstile(c, operation_setting.GetGameSetting(), gameTracks, userID) {
		return
	}
	seed, err := newGameSeed()
	var state tracksState
	if err == nil {
		state.Puzzle, _, err = tracks.Generate(level, seed)
	}
	var session *model.GameSession
	var startedAt time.Time
	if err == nil {
		session, err = model.CreateTimedGameSession(userID, gameTracks, seed, func(start time.Time) (string, error) {
			startedAt = start
			state.StartedAtNS = start.UnixNano()
			data, err := common.Marshal(state)
			return string(data), err
		})
	}
	if err != nil {
		common.SysError(fmt.Sprintf("failed to start tracks for user %d: %v", userID, err))
		common.ApiErrorI18n(c, i18n.MsgGameStartFailed)
		return
	}
	tracksStarts.Set(tracksClockFor(session), startedAt)
	common.ApiSuccess(c, state.view(session.Id))
}

func GetTracksState(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gameTracks) {
		return
	}
	session, err := model.GetResumableSkillSession(c.GetInt("id"), gameTracks)
	if err != nil {
		common.ApiErrorI18n(c, i18n.MsgGamePlayFailed)
		return
	}
	if session == nil || session.CreatedAt < common.GetTimestamp()-skillSessionTTL {
		common.ApiSuccess(c, gin.H{"session": nil})
		return
	}
	state := loadTracksState(c, session)
	if state == nil {
		return
	}
	if state.window(session).expired() {
		common.ApiSuccess(c, gin.H{"session": nil})
		return
	}
	common.ApiSuccess(c, gin.H{"session": state.view(session.Id)})
}

func FinishTracks(c *gin.Context) {
	// Never count time spent uploading or waiting for database locks as play.
	submittedAt := time.Now()
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gameTracks) {
		return
	}
	var id int
	var level, size *int
	var answer tracks.Answer
	if !decodeTracksRequest(c, map[string]any{
		"session_id": &id, "level": &level, "size": &size,
		"hLinks": &answer.HLinks, "vLinks": &answer.VLinks,
	}) || id <= 0 || len(answer.HLinks) == 0 || len(answer.VLinks) == 0 {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	userID := c.GetInt("id")
	session, err := model.GetLatestGameSession(userID, gameTracks)
	// A previous receipt remains replayable. Older playing rows left by
	// competing starts may never be played, even after the latest win.
	if err == nil && session != nil && session.Id > id {
		session, err = model.GetUserGameSession(userID, gameTracks, id)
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
	state := loadTracksState(c, session)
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
	if (level != nil && *level != state.Level) || (size != nil && *size != state.Size) || !tracks.Verify(state.Puzzle, answer) {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	rule := operation_setting.GetGameSetting().Tracks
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
		if elapsed < time.Duration(count)*tracksMinEdgeTime {
			common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
			return
		}
		result = settleSkillSession(c, "轨道拼图", rule, session, skillOutcome{
			Deadline: window.deadline,
			Expired:  window.expired,
			Score:    state.Level,
			Seconds:  min(int(elapsed/time.Second), count*tracksSecondsPerEdge),
			Detail:   gin.H{"level": state.Level, "size": state.Size, "won": true},
		})
		if result == nil {
			return
		}
	default:
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	tracksStarts.Delete(tracksClockFor(session))
	view := gin.H{}
	for _, key := range []string{"session_id", "score", "reward", "limited_by", "progress", "balance", "best_score", "rule", "free_daily_limit"} {
		view[key] = result[key]
	}
	common.ApiSuccess(c, view)
}
