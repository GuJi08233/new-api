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
	"github.com/QuantumNous/new-api/pkg/skyscrapers"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
	"github.com/tidwall/gjson"
)

const (
	gameSkyscrapers = "skyscrapers"
	// A completed board still needs a small amount of real play time. The
	// check is done with a duration so a fractional second cannot be truncated.
	skyscrapersCellsPerSecond = 2
	skyscrapersSecondsPerCell = 15
)

func init() {
	registerGame(&gameDefinition{
		Key:  gameSkyscrapers,
		Kind: operation_setting.GameKindSkill,
		Info: func(ctx *gameContext) (gin.H, error) {
			info, err := skillInfo(ctx, gameSkyscrapers, ctx.Setting.Skyscrapers)
			if err != nil {
				return nil, err
			}
			info["levels"] = skyscrapers.Levels
			return info, nil
		},
		Routes: func(group *gin.RouterGroup) {
			group.GET("/state", middleware.GamePollRateLimit("skyscrapers-state"), GetSkyscrapersState)
			group.POST("/start", middleware.GamePlayRateLimit("skyscrapers-start"), StartSkyscrapers)
			group.POST("/finish", middleware.GamePlayRateLimit("skyscrapers-finish"), FinishSkyscrapers)
		},
	})
}

type skyscrapersState struct {
	skyscrapers.Puzzle
	StartedAtNS int64 `json:"started_at_ns"`
}

// Session IDs may be reused when a database is replaced. Only a clock
// belonging to this user's exact round can constrain its persisted times.
type skyscrapersClockKey struct {
	userID, sessionID int
	seed              int64
}

func skyscrapersClockFor(session *model.GameSession) skyscrapersClockKey {
	return skyscrapersClockKey{session.UserId, session.Id, session.Seed}
}

var skyscrapersStartClocks = struct {
	sync.Mutex
	values    map[skyscrapersClockKey]time.Time
	nextSweep time.Time
}{values: make(map[skyscrapersClockKey]time.Time)}

func rememberSkyscrapersStart(session *model.GameSession, start time.Time) {
	clocks := &skyscrapersStartClocks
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
	clocks.values[skyscrapersClockFor(session)] = start
}

func forgetSkyscrapersStart(session *model.GameSession) {
	skyscrapersStartClocks.Lock()
	delete(skyscrapersStartClocks.values, skyscrapersClockFor(session))
	skyscrapersStartClocks.Unlock()
}

func (s skyscrapersState) timing(session *model.GameSession, now time.Time) (time.Duration, bool) {
	// Compare durations, not start instants. Reconstructing a time from Unix
	// nanoseconds strips its monotonic reading even when wall times are equal.
	wall := now.Sub(time.Unix(0, s.StartedAtNS))
	elapsed := min(wall, now.Sub(time.Unix(session.CreatedAt, 0)))
	expired := session.CreatedAt < now.Unix()-skillSessionTTL || wall > skillSessionTTL*time.Second
	skyscrapersStartClocks.Lock()
	local, ok := skyscrapersStartClocks.values[skyscrapersClockFor(session)]
	skyscrapersStartClocks.Unlock()
	if ok {
		monotonic := now.Sub(local)
		elapsed = min(elapsed, monotonic)
		expired = expired || monotonic > skillSessionTTL*time.Second
	}
	return max(0, elapsed), expired
}

// skyscrapersView is the only wire representation of a puzzle. In particular,
// neither the database seed nor a generated witness is ever copied to it.
func skyscrapersView(session *model.GameSession, puzzle skyscrapers.Puzzle, elapsed time.Duration) gin.H {
	return gin.H{
		"session_id": session.Id,
		"level":      puzzle.Level,
		"size":       puzzle.Size,
		"top":        puzzle.Top,
		"bottom":     puzzle.Bottom,
		"left":       puzzle.Left,
		"right":      puzzle.Right,
		"givens":     puzzle.Givens,
		"started_at": session.CreatedAt,
		"elapsed":    int64(elapsed / time.Second),
	}
}

// decodeSkyscrapersRequest parses one bounded JSON object, rejects unknown and
// repeated names, and rejects null values. gjson iterates repeated object keys,
// while common.Unmarshal remains the sole value decoder used by the project.
func decodeSkyscrapersRequest(c *gin.Context, fields map[string]any) bool {
	body, err := io.ReadAll(http.MaxBytesReader(c.Writer, c.Request.Body, gameRequestMaxBytes))
	return err == nil && decodeSkyscrapersFields(string(body), fields, false)
}

func decodeSkyscrapersFields(raw string, fields map[string]any, stored bool) bool {
	if !gjson.Valid(raw) {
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
		// All fields are non-negative integers or flat arrays thereof.
		// Decoding directly into int would silently turn null and -0 into
		// a hidden clue or an editable square.
		if target == nil || strings.Contains(value.Raw, "null") || strings.Contains(value.Raw, "-0") ||
			common.UnmarshalJsonStr(value.Raw, target) != nil {
			ok = false
			return false
		}
		fields[name] = nil
		return true
	})
	return ok
}

func loadSkyscrapersState(c *gin.Context, session *model.GameSession) *skyscrapersState {
	var state skyscrapersState
	valid := decodeSkyscrapersFields(session.State, map[string]any{
		"level": &state.Level, "size": &state.Size,
		"top": &state.Top, "bottom": &state.Bottom, "left": &state.Left, "right": &state.Right,
		"givens": &state.Givens, "started_at_ns": &state.StartedAtNS,
	}, true)
	if !valid || state.StartedAtNS <= 0 || session.CreatedAt <= 0 || !state.Valid() {
		common.ApiErrorI18n(c, i18n.MsgGamePlayFailed)
		return nil
	}
	return &state
}

func StartSkyscrapers(c *gin.Context) {
	if !requireGameEnabled(c, gameSkyscrapers) {
		return
	}
	var level int
	if !decodeSkyscrapersRequest(c, map[string]any{"level": &level}) || skyscrapers.Size(level) == 0 {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	var state skyscrapersState
	var startedAt time.Time
	session := startSkillSession(c, gameSkyscrapers, func(seed uint32) (string, error) {
		p, _, err := skyscrapers.Generate(level, seed)
		if err != nil {
			return "", err
		}
		startedAt = time.Now()
		state = skyscrapersState{Puzzle: p, StartedAtNS: startedAt.UnixNano()}
		data, err := common.Marshal(state)
		return string(data), err
	})
	if session != nil {
		rememberSkyscrapersStart(session, startedAt)
		c.Header("Cache-Control", "no-store")
		elapsed, _ := state.timing(session, time.Now())
		common.ApiSuccess(c, skyscrapersView(session, state.Puzzle, elapsed))
	}
}

func GetSkyscrapersState(c *gin.Context) {
	if !requireGameEnabled(c, gameSkyscrapers) {
		return
	}
	c.Header("Cache-Control", "no-store")
	session, err := model.GetResumableSkillSession(c.GetInt("id"), gameSkyscrapers)
	if err == nil && session != nil && session.CreatedAt < common.GetTimestamp()-skillSessionTTL {
		session = nil
	}
	if err != nil {
		common.ApiErrorI18n(c, i18n.MsgGamePlayFailed)
		return
	}
	if session == nil {
		common.ApiSuccess(c, gin.H{"session": nil})
		return
	}
	state := loadSkyscrapersState(c, session)
	if state == nil {
		return
	}
	elapsed, expired := state.timing(session, time.Now())
	if expired {
		common.ApiSuccess(c, gin.H{"session": nil})
		return
	}
	common.ApiSuccess(c, gin.H{"session": skyscrapersView(session, state.Puzzle, elapsed)})
}

func FinishSkyscrapers(c *gin.Context) {
	if !requireGameEnabled(c, gameSkyscrapers) {
		return
	}
	var sessionID, level int
	var size *int
	var grid []int
	if !decodeSkyscrapersRequest(c, map[string]any{
		"session_id": &sessionID,
		"level":      &level,
		"size":       &size,
		"grid":       &grid,
	}) || sessionID <= 0 {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	n := skyscrapers.Size(level)
	if n == 0 || len(grid) != n*n || (size != nil && *size != n) {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}

	now := time.Now()
	session, err := model.GetUserGameSession(c.GetInt("id"), gameSkyscrapers, sessionID)
	if errors.Is(err, model.ErrGameSessionNotFound) {
		common.ApiErrorI18n(c, i18n.MsgGameSessionNotFound)
		return
	}
	if err != nil {
		respondGameFinishRetry(c)
		return
	}
	state := loadSkyscrapersState(c, session)
	if state == nil {
		return
	}
	elapsed, expired := state.timing(session, now)
	if session.Status == model.GameSessionStatusPlaying && expired {
		common.ApiErrorI18n(c, i18n.MsgGameSessionExpired)
		return
	}
	if level != state.Level || !skyscrapers.Verify(state.Puzzle, grid) {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	rule := operation_setting.GetGameSetting().Skyscrapers
	if session.Status == model.GameSessionStatusFinished {
		view, err := skillSettledView(c, session, rule)
		if err != nil {
			respondGameFinishRetry(c)
			return
		}
		respondSkyscrapersResult(c, session, view)
		return
	}
	editable := 0
	for _, given := range state.Givens {
		if given == 0 {
			editable++
		}
	}
	minSeconds := (editable + skyscrapersCellsPerSecond - 1) / skyscrapersCellsPerSecond
	if session.Status != model.GameSessionStatusPlaying || elapsed < time.Duration(minSeconds)*time.Second {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	result := settleSkillSession(c, "摩天楼数独", rule, session, skillOutcome{
		Score:   state.Level,
		Seconds: min(int(elapsed/time.Second), editable*skyscrapersSecondsPerCell),
		Detail:  gin.H{"level": state.Level, "size": state.Size, "won": true},
	})
	if result != nil {
		respondSkyscrapersResult(c, session, result)
	}
}

// Publish the same receipt on initial settlement, concurrent retries and
// later replays. Never forward detail or other private fields by default.
func respondSkyscrapersResult(c *gin.Context, session *model.GameSession, result gin.H) {
	forgetSkyscrapersStart(session)
	view := gin.H{}
	for _, key := range []string{"session_id", "score", "reward", "limited_by", "progress", "balance", "best_score", "rule", "free_daily_limit"} {
		view[key] = result[key]
	}
	common.ApiSuccess(c, view)
}
