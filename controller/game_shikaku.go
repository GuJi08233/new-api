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
	"github.com/QuantumNous/new-api/pkg/shikaku"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
	"github.com/tidwall/gjson"
)

const (
	gameShikaku = "shikaku"
	// Credit only time supported by the number of rectangles in the verified tiling.
	shikakuMinRectTime    = 500 * time.Millisecond
	shikakuSecondsPerRect = 30
)

func init() {
	registerGame(&gameDefinition{
		Key:  gameShikaku,
		Kind: operation_setting.GameKindSkill,
		Info: func(ctx *gameContext) (gin.H, error) {
			info, err := skillInfo(ctx, gameShikaku, ctx.Setting.Shikaku)
			if err != nil {
				return nil, err
			}
			info["levels"] = shikaku.Levels
			return info, nil
		},
		Routes: func(group *gin.RouterGroup) {
			group.GET("/state", middleware.GamePollRateLimit("shikaku-state"), GetShikakuState)
			group.POST("/start", middleware.GamePlayRateLimit("shikaku-start"), StartShikaku)
			limit := middleware.GamePlayRateLimit("shikaku-finish")
			group.POST("/finish", limit, FinishShikaku)
			group.POST("/submit", limit, FinishShikaku)
		},
	})
}

type shikakuState struct {
	shikaku.Puzzle
	StartedAtNS int64 `json:"started_at_ns"`
}

// Session IDs may be reused when a database is replaced. Only a clock
// belonging to this user's exact round can constrain its persisted times.
type shikakuClockKey struct {
	userID, sessionID int
	seed              int64
}

func shikakuClockFor(session *model.GameSession) shikakuClockKey {
	return shikakuClockKey{session.UserId, session.Id, session.Seed}
}

var shikakuStartClocks = struct {
	sync.Mutex
	values    map[shikakuClockKey]time.Time
	nextSweep time.Time
}{values: make(map[shikakuClockKey]time.Time)}

func rememberShikakuStart(session *model.GameSession, start time.Time) {
	clocks := &shikakuStartClocks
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
	clocks.values[shikakuClockFor(session)] = start
}

func forgetShikakuStart(session *model.GameSession) {
	shikakuStartClocks.Lock()
	delete(shikakuStartClocks.values, shikakuClockFor(session))
	shikakuStartClocks.Unlock()
}

func (s shikakuState) timing(session *model.GameSession, now time.Time) (time.Duration, bool) {
	// Compare durations, not start instants. Reconstructing a time from Unix
	// nanoseconds strips its monotonic reading even when wall times are equal.
	wall := now.Sub(time.Unix(0, s.StartedAtNS))
	elapsed := min(wall, now.Sub(time.Unix(session.CreatedAt, 0)))
	expired := session.CreatedAt < now.Unix()-skillSessionTTL || wall > skillSessionTTL*time.Second
	shikakuStartClocks.Lock()
	local, ok := shikakuStartClocks.values[shikakuClockFor(session)]
	shikakuStartClocks.Unlock()
	if ok {
		monotonic := now.Sub(local)
		elapsed = min(elapsed, monotonic)
		expired = expired || monotonic > skillSessionTTL*time.Second
	}
	return max(0, elapsed), expired || elapsed < 0
}

func (s shikakuState) view(id int) gin.H {
	return gin.H{"session_id": id, "level": s.Level, "size": s.Size, "clues": s.Clues}
}

// gjson iterates all occurrences, even escaped duplicates. Decode integer
// lexemes directly, without a lossy float64 conversion or struct key folding.
func decodeShikakuRequest(c *gin.Context, fields map[string]any) bool {
	body, err := io.ReadAll(http.MaxBytesReader(c.Writer, c.Request.Body, gameRequestMaxBytes))
	return err == nil && gjson.ValidBytes(body) && decodeShikakuFields(gjson.ParseBytes(body), fields, false)
}

func decodeShikakuFields(object gjson.Result, fields map[string]any, stored bool) bool {
	if !object.IsObject() {
		return false
	}
	ok := true
	object.ForEach(func(key, value gjson.Result) bool {
		name := key.String()
		target, known := fields[name]
		if !known {
			// Ignore unrelated private metadata only in the persisted state.
			ok = stored
			return ok
		}
		if target == nil {
			ok = false
			return false
		}
		fields[name] = nil
		if boxes, isList := target.(*[]shikaku.Rect); isList {
			ok = decodeShikakuRects(value, boxes)
			return ok
		}
		// null and -0 silently decode to zero in integer fields, including
		// coordinates and blank clue cells. Neither is a valid encoding.
		ok = !strings.Contains(value.Raw, "null") && !strings.Contains(value.Raw, "-") &&
			common.UnmarshalJsonStr(value.Raw, target) == nil
		return ok
	})
	return ok
}

func decodeShikakuRects(value gjson.Result, boxes *[]shikaku.Rect) bool {
	if !value.IsArray() {
		return false
	}
	maxSize := shikaku.Size(len(shikaku.Levels))
	ok := true
	value.ForEach(func(_, item gjson.Result) bool {
		// Missing coordinates must not silently become valid zeroes.
		box := shikaku.Rect{R: -1, C: -1}
		fields := map[string]any{"r": &box.R, "c": &box.C, "h": &box.H, "w": &box.W}
		if len(*boxes) >= maxSize*maxSize/2 || !decodeShikakuFields(item, fields, false) ||
			box.R < 0 || box.C < 0 || box.H <= 0 || box.W <= 0 {
			ok = false
			return false
		}
		*boxes = append(*boxes, box)
		return true
	})
	return ok && len(*boxes) > 0
}

func loadShikakuState(c *gin.Context, session *model.GameSession) *shikakuState {
	var state shikakuState
	valid := len(session.State) <= gameRequestMaxBytes && gjson.Valid(session.State) && decodeShikakuFields(gjson.Parse(session.State), map[string]any{
		"level": &state.Level, "size": &state.Size,
		"clues": &state.Clues, "started_at_ns": &state.StartedAtNS,
	}, true)
	if !valid || state.StartedAtNS <= 0 || session.CreatedAt <= 0 || !state.Valid() {
		common.ApiErrorI18n(c, i18n.MsgGamePlayFailed)
		return nil
	}
	return &state
}

func StartShikaku(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gameShikaku) {
		return
	}
	var level int
	if !decodeShikakuRequest(c, map[string]any{"level": &level}) || shikaku.Size(level) == 0 {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	var state shikakuState
	var startedAt time.Time
	session := startSkillSession(c, gameShikaku, func(seed uint32) (string, error) {
		p, _, err := shikaku.Generate(level, seed)
		if err != nil {
			return "", err
		}
		startedAt = time.Now()
		state = shikakuState{Puzzle: p, StartedAtNS: startedAt.UnixNano()}
		data, err := common.Marshal(state)
		return string(data), err
	})
	if session != nil {
		rememberShikakuStart(session, startedAt)
		common.ApiSuccess(c, state.view(session.Id))
	}
}

func GetShikakuState(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gameShikaku) {
		return
	}
	session, err := model.GetResumableSkillSession(c.GetInt("id"), gameShikaku)
	if err != nil {
		common.ApiErrorI18n(c, i18n.MsgGamePlayFailed)
		return
	}
	if session == nil || session.CreatedAt < common.GetTimestamp()-skillSessionTTL {
		common.ApiSuccess(c, gin.H{"session": nil})
		return
	}
	state := loadShikakuState(c, session)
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

func FinishShikaku(c *gin.Context) {
	// Never count time spent uploading or waiting for database locks as play.
	submittedAt := time.Now()
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gameShikaku) {
		return
	}
	var id int
	var level, size *int
	var rects []shikaku.Rect
	if !decodeShikakuRequest(c, map[string]any{
		"session_id": &id, "level": &level, "size": &size,
		"rects": &rects,
	}) || id <= 0 || len(rects) == 0 {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	userID := c.GetInt("id")
	session, err := model.GetLatestGameSession(userID, gameShikaku)
	// A previous receipt remains replayable. Older playing rows left by
	// competing starts may never be played, even after the latest win.
	if err == nil && session != nil && session.Id > id {
		session, err = model.GetUserGameSession(userID, gameShikaku, id)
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
	state := loadShikakuState(c, session)
	if state == nil {
		return
	}
	elapsed, expired := state.timing(session, submittedAt)
	if session.Status == model.GameSessionStatusPlaying && expired {
		common.ApiErrorI18n(c, i18n.MsgGameSessionExpired)
		return
	}
	// Recheck the submitted geometry before returning even a settled receipt.
	if (level != nil && *level != state.Level) || (size != nil && *size != state.Size) || !shikaku.Verify(state.Puzzle, rects) {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	rule := operation_setting.GetGameSetting().Shikaku
	var result gin.H
	switch session.Status {
	case model.GameSessionStatusFinished:
		result, err = skillSettledView(c, session, rule)
		if err != nil {
			respondGameFinishRetry(c)
			return
		}
	case model.GameSessionStatusPlaying:
		count := len(rects)
		if elapsed < time.Duration(count)*shikakuMinRectTime {
			common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
			return
		}
		result = settleSkillSession(c, "矩形分割", rule, session, skillOutcome{
			Expired: func() bool {
				_, expired := state.timing(session, time.Now())
				return expired
			},
			Score:   state.Level,
			Seconds: min(int(elapsed/time.Second), count*shikakuSecondsPerRect),
			Detail:  gin.H{"level": state.Level, "size": state.Size, "won": true},
		})
		if result == nil {
			return
		}
	default:
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	forgetShikakuStart(session)
	view := gin.H{}
	for _, key := range []string{"session_id", "score", "reward", "limited_by", "progress", "balance", "best_score", "rule", "free_daily_limit"} {
		view[key] = result[key]
	}
	common.ApiSuccess(c, view)
}
