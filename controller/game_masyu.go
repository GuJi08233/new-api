package controller

import (
	"errors"
	"io"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/middleware"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/masyu"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
	"github.com/tidwall/gjson"
)

const (
	gameMasyu = "masyu"
	// Credit only time supported by the number of edges in the verified loop.
	masyuMinEdgeTime    = 250 * time.Millisecond
	masyuSecondsPerEdge = 15
)

func init() {
	registerGame(&gameDefinition{
		Key:  gameMasyu,
		Kind: operation_setting.GameKindSkill,
		Info: func(ctx *gameContext) (gin.H, error) {
			info, err := skillInfo(ctx, gameMasyu, ctx.Setting.Masyu)
			if err != nil {
				return nil, err
			}
			info["levels"] = masyu.Levels
			return info, nil
		},
		Routes: func(group *gin.RouterGroup) {
			group.GET("/state", middleware.GamePollRateLimit("masyu-state"), GetMasyuState)
			group.POST("/start", middleware.GamePlayRateLimit("masyu-start"), StartMasyu)
			limit := middleware.GamePlayRateLimit("masyu-finish")
			group.POST("/finish", limit, FinishMasyu)
			group.POST("/submit", limit, FinishMasyu)
		},
	})
}

type masyuState struct {
	masyu.Puzzle
	StartedAtNS int64 `json:"started_at_ns"`
}

// Session IDs may be reused when a database is replaced. Only a clock
// belonging to this user's exact round can constrain its persisted times.
type masyuClockKey struct {
	userID, sessionID int
	seed              int64
}

func masyuClockFor(session *model.GameSession) masyuClockKey {
	return masyuClockKey{session.UserId, session.Id, session.Seed}
}

var masyuStartClocks = struct {
	sync.Mutex
	values    map[masyuClockKey]time.Time
	nextSweep time.Time
}{values: make(map[masyuClockKey]time.Time)}

func rememberMasyuStart(session *model.GameSession, start time.Time) {
	clocks := &masyuStartClocks
	clocks.Lock()
	defer clocks.Unlock()
	if !start.Before(clocks.nextSweep) {
		for key, value := range clocks.values {
			if start.Sub(value) > skillSessionTTL*time.Second {
				delete(clocks.values, key)
			}
		}
		clocks.nextSweep = start.Add(time.Minute)
	}
	clocks.values[masyuClockFor(session)] = start
}

func forgetMasyuStart(session *model.GameSession) {
	masyuStartClocks.Lock()
	delete(masyuStartClocks.values, masyuClockFor(session))
	masyuStartClocks.Unlock()
}

func (s masyuState) timing(session *model.GameSession, now time.Time) (time.Duration, bool) {
	// Compare durations, not start instants. Reconstructing a time from Unix
	// nanoseconds strips its monotonic reading even when wall times are equal.
	wall := now.Sub(time.Unix(0, s.StartedAtNS))
	elapsed := min(wall, now.Sub(time.Unix(session.CreatedAt, 0)))
	expired := session.CreatedAt < now.Unix()-skillSessionTTL || wall > skillSessionTTL*time.Second
	masyuStartClocks.Lock()
	local, ok := masyuStartClocks.values[masyuClockFor(session)]
	masyuStartClocks.Unlock()
	if ok {
		monotonic := now.Sub(local)
		elapsed = min(elapsed, monotonic)
		expired = expired || monotonic > skillSessionTTL*time.Second
	}
	return max(0, elapsed), expired || elapsed < 0
}

func (s masyuState) view(id int) gin.H {
	return gin.H{"session_id": id, "level": s.Level, "size": s.Size, "pearls": s.Pearls}
}

// decodeMasyuRequest parses one bounded JSON object, rejects unknown and
// repeated names, and rejects null values. gjson iterates repeated object keys,
// while common.Unmarshal remains the sole value decoder used by the project.
func decodeMasyuRequest(c *gin.Context, fields map[string]any) bool {
	body, err := io.ReadAll(http.MaxBytesReader(c.Writer, c.Request.Body, gameRequestMaxBytes))
	return err == nil && decodeMasyuFields(string(body), fields, false)
}

func decodeMasyuFields(raw string, fields map[string]any, stored bool) bool {
	if len(raw) > gameRequestMaxBytes || !gjson.Valid(raw) {
		return false
	}
	object := gjson.Parse(raw)
	if !object.IsObject() {
		return false
	}
	ok := true
	object.ForEach(func(key, value gjson.Result) bool {
		name := key.String()
		target, known := fields[name]
		if !known {
			// Private metadata in a stored round never reaches the wire.
			ok = stored
			return ok
		}
		// All fields are non-negative integers or matrices thereof.
		// Decoding directly into int would silently turn null and -0 into
		// an empty cell or a missing edge.
		if target == nil || strings.Contains(value.Raw, "null") || strings.Contains(value.Raw, "-") ||
			common.UnmarshalJsonStr(value.Raw, target) != nil {
			ok = false
			return false
		}
		fields[name] = nil
		return true
	})
	return ok
}

func loadMasyuState(c *gin.Context, session *model.GameSession) *masyuState {
	var state masyuState
	valid := decodeMasyuFields(session.State, map[string]any{
		"level": &state.Level, "size": &state.Size,
		"pearls": &state.Pearls, "started_at_ns": &state.StartedAtNS,
	}, true)
	if !valid || state.StartedAtNS <= 0 || session.CreatedAt <= 0 || !state.Valid() {
		common.ApiErrorI18n(c, i18n.MsgGamePlayFailed)
		return nil
	}
	return &state
}

func StartMasyu(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gameMasyu) {
		return
	}
	var level int
	if !decodeMasyuRequest(c, map[string]any{"level": &level}) || masyu.Size(level) == 0 {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	var state masyuState
	var startedAt time.Time
	session := startSkillSession(c, gameMasyu, func(seed uint32) (string, error) {
		p, _, err := masyu.Generate(level, seed)
		if err != nil {
			return "", err
		}
		startedAt = time.Now()
		state = masyuState{Puzzle: p, StartedAtNS: startedAt.UnixNano()}
		data, err := common.Marshal(state)
		return string(data), err
	})
	if session != nil {
		rememberMasyuStart(session, startedAt)
		common.ApiSuccess(c, state.view(session.Id))
	}
}

func GetMasyuState(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gameMasyu) {
		return
	}
	session, err := model.GetResumableSkillSession(c.GetInt("id"), gameMasyu)
	if err != nil {
		common.ApiErrorI18n(c, i18n.MsgGamePlayFailed)
		return
	}
	if session == nil || session.CreatedAt < common.GetTimestamp()-skillSessionTTL {
		common.ApiSuccess(c, gin.H{"session": nil})
		return
	}
	state := loadMasyuState(c, session)
	if state == nil {
		return
	}
	_, expired := state.timing(session, time.Now())
	if expired {
		common.ApiSuccess(c, gin.H{"session": nil})
		return
	}
	common.ApiSuccess(c, gin.H{"session": state.view(session.Id)})
}

func FinishMasyu(c *gin.Context) {
	// Never count time spent uploading or waiting for database locks as play.
	submittedAt := time.Now()
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gameMasyu) {
		return
	}
	var id int
	var level, size *int
	var edges masyu.Edges
	if !decodeMasyuRequest(c, map[string]any{
		"session_id": &id, "level": &level, "size": &size,
		"h_edges": &edges.HEdges, "v_edges": &edges.VEdges,
	}) || id <= 0 || len(edges.HEdges) == 0 || len(edges.VEdges) == 0 {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	userID := c.GetInt("id")
	session, err := model.GetLatestGameSession(userID, gameMasyu)
	// A previous receipt remains replayable. Older playing rows left by
	// competing starts may never be played, even after the latest win.
	if err == nil && session != nil && session.Id > id {
		session, err = model.GetUserGameSession(userID, gameMasyu, id)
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
	state := loadMasyuState(c, session)
	if state == nil {
		return
	}
	elapsed, expired := state.timing(session, submittedAt)
	if session.Status == model.GameSessionStatusPlaying && expired {
		common.ApiErrorI18n(c, i18n.MsgGameSessionExpired)
		return
	}
	// Recheck the submitted geometry before returning even a settled receipt.
	if (level != nil && *level != state.Level) || (size != nil && *size != state.Size) || !masyu.Verify(state.Puzzle, edges) {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	rule := operation_setting.GetGameSetting().Masyu
	var result gin.H
	switch session.Status {
	case model.GameSessionStatusFinished:
		result, err = skillSettledView(c, session, rule)
		if err != nil {
			respondGameFinishRetry(c)
			return
		}
	case model.GameSessionStatusPlaying:
		count := edges.Length()
		if elapsed < time.Duration(count)*masyuMinEdgeTime {
			common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
			return
		}
		result = settleSkillSession(c, "珍珠项链", rule, session, skillOutcome{
			Expired: func() bool {
				_, expired := state.timing(session, time.Now())
				return expired
			},
			Score:   state.Level,
			Seconds: min(int(elapsed/time.Second), count*masyuSecondsPerEdge),
			Detail:  gin.H{"level": state.Level, "size": state.Size, "won": true},
		})
		if result == nil {
			return
		}
	default:
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	forgetMasyuStart(session)
	view := gin.H{}
	for _, key := range []string{"session_id", "score", "reward", "limited_by", "progress", "balance", "best_score", "rule", "free_daily_limit"} {
		view[key] = result[key]
	}
	common.ApiSuccess(c, view)
}
