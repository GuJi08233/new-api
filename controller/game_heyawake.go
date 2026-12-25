package controller

import (
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/middleware"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/heyawake"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
	"github.com/samber/hot"
	"github.com/tidwall/gjson"
)

const (
	gameHeyawake           = "heyawake"
	heyawakeMinRoomTime    = time.Second
	heyawakeSecondsPerCell = 5
)

func init() {
	registerGame(&gameDefinition{
		Key:  gameHeyawake,
		Kind: operation_setting.GameKindSkill,
		Info: func(ctx *gameContext) (gin.H, error) {
			ctx.Header("Cache-Control", "no-store")
			info, err := skillInfo(ctx, gameHeyawake, ctx.Setting.Heyawake)
			if err != nil {
				return nil, err
			}
			info["levels"] = heyawake.Levels
			return info, nil
		},
		Routes: func(group *gin.RouterGroup) {
			group.GET("/state", middleware.GamePollRateLimit("heyawake-state"), GetHeyawakeState)
			group.POST("/start", middleware.GamePlayRateLimit("heyawake-start"), StartHeyawake)
			limit := middleware.GamePlayRateLimit("heyawake-finish")
			group.POST("/submit", limit, FinishHeyawake)
			group.POST("/finish", limit, FinishHeyawake)
		},
	})
}

type heyawakeClockKey struct {
	userID, sessionID int
	seed              int64
}

// Retain the monotonic reading locally. Abandoned games cannot grow the
// cache without bound. A different process or an eviction uses the DB clock.
var heyawakeStarts = hot.NewHotCache[heyawakeClockKey, time.Time](hot.LRU, 16384).Build()

func heyawakeKey(session *model.GameSession) heyawakeClockKey {
	return heyawakeClockKey{session.UserId, session.Id, session.Seed}
}

type heyawakeState struct {
	heyawake.Puzzle
	StartedAtNS int64 `json:"started_at_ns"`
}

func (s *heyawakeState) load(session *model.GameSession) bool {
	if session == nil || common.UnmarshalJsonStr(session.State, s) != nil || s.StartedAtNS <= 0 || !s.Valid() {
		return false
	}
	// Every generated board retains at least one positive clue.
	for _, room := range s.Rooms {
		if room.Clue > 0 {
			return true
		}
	}
	return false
}

// The precise clock controls both eligibility and expiry. When restoring
// a session, the second-resolution creation time may narrow that window,
// but it must never move an expired deadline forward.
func (s heyawakeState) playWindow(session *model.GameSession) (time.Time, time.Time) {
	start, cached, _ := heyawakeStarts.Get(heyawakeKey(session))
	if !cached {
		start = time.Unix(0, s.StartedAtNS)
	}
	deadline := start.Add(skillSessionTTL * time.Second)
	if session.CreatedAt < start.Unix() {
		// CreatedAt is truncated to seconds, so its final second is inclusive.
		deadline = time.Unix(session.CreatedAt+skillSessionTTL, int64(time.Second-1))
	} else if !cached && session.CreatedAt > start.Unix() {
		start = time.Unix(session.CreatedAt, 0)
	}
	return start, deadline
}

func (s heyawakeState) view(id int) gin.H {
	return gin.H{
		"session_id": id, "level": s.Level, "size": s.Size, "rooms": s.Rooms,
	}
}

// A map gives case-sensitive keys. Also count the original keys before
// duplicate names (including escaped spellings) can silently collapse.
func heyawakeFields(c *gin.Context, count int) map[string]json.RawMessage {
	body, err := io.ReadAll(http.MaxBytesReader(c.Writer, c.Request.Body, gameRequestMaxBytes))
	var fields map[string]json.RawMessage
	if err != nil || common.Unmarshal(body, &fields) != nil || len(fields) != count {
		return nil
	}
	gjson.ParseBytes(body).ForEach(func(_, _ gjson.Result) bool {
		count--
		return count >= 0
	})
	if count != 0 {
		return nil
	}
	return fields
}

func StartHeyawake(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gameHeyawake) {
		return
	}
	var level int
	if common.Unmarshal(heyawakeFields(c, 1)["level"], &level) != nil || level < 1 || level > len(heyawake.Levels) {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	var state heyawakeState
	var start time.Time
	session := startSkillSession(c, gameHeyawake, func(seed uint32) (string, error) {
		puzzle, _, err := heyawake.Generate(level, seed)
		if err != nil {
			return "", err
		}
		start = time.Now()
		state = heyawakeState{Puzzle: puzzle, StartedAtNS: start.UnixNano()}
		data, err := common.Marshal(state)
		return string(data), err
	})
	if session != nil {
		heyawakeStarts.Set(heyawakeKey(session), start)
		common.ApiSuccess(c, state.view(session.Id))
	}
}

func GetHeyawakeState(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gameHeyawake) {
		return
	}
	session, err := model.GetResumableSkillSession(c.GetInt("id"), gameHeyawake)
	if err != nil {
		common.ApiErrorI18n(c, i18n.MsgGamePlayFailed)
		return
	}
	var state heyawakeState
	if state.load(session) {
		start, deadline := state.playWindow(session)
		now := time.Now()
		if !now.Before(start) && !now.After(deadline) {
			common.ApiSuccess(c, gin.H{"session": state.view(session.Id)})
			return
		}
	}
	common.ApiSuccess(c, gin.H{"session": nil})
}

func FinishHeyawake(c *gin.Context) {
	submittedAt := time.Now()
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gameHeyawake) {
		return
	}
	fields := heyawakeFields(c, 2)
	var id int
	// Bound nested slice allocation. Go accepts null and -0 as zero, which
	// would otherwise silently turn malformed cells into white squares.
	raw := fields["grid"]
	maxSize := heyawake.Levels[len(heyawake.Levels)-1].Size
	var grid [][]int
	if common.Unmarshal(fields["session_id"], &id) != nil || id <= 0 ||
		bytes.Count(raw, []byte("[")) > maxSize+1 || bytes.Count(raw, []byte(",")) >= maxSize*maxSize ||
		bytes.Contains(raw, []byte("null")) || bytes.IndexByte(raw, '-') >= 0 ||
		common.Unmarshal(raw, &grid) != nil || len(grid) == 0 {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	// loadSkillSession would return an unchecked receipt for finished games.
	userID := c.GetInt("id")
	session, err := model.GetLatestGameSession(userID, gameHeyawake)
	if err == nil && session != nil && session.Id > id {
		// A prior receipt remains replayable. A prior playing row left by
		// concurrent starts must never be resumed, even after the latest win.
		session, err = model.GetUserGameSession(userID, gameHeyawake, id)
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
	var state heyawakeState
	if !state.load(session) {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	var elapsed time.Duration
	var start, deadline time.Time
	if session.Status == model.GameSessionStatusPlaying {
		start, deadline = state.playWindow(session)
		if time.Now().After(deadline) {
			common.ApiErrorI18n(c, i18n.MsgGameSessionExpired)
			return
		}
		// Do not credit the request upload or time queued for the database.
		elapsed = submittedAt.Sub(start)
	}
	if !heyawake.Verify(state.Puzzle, grid) {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	rule := operation_setting.GetGameSetting().Heyawake
	var result gin.H
	switch session.Status {
	case model.GameSessionStatusFinished:
		result, err = skillSettledView(c, session, rule)
		if err != nil {
			respondGameFinishRetry(c)
			return
		}
	case model.GameSessionStatusPlaying:
		count := len(state.Rooms)
		if elapsed < time.Duration(count)*heyawakeMinRoomTime {
			common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
			return
		}
		// Charge time only for a verified board, capped by the cells checked.
		result = settleSkillSession(c, "房间分格", rule, session, skillOutcome{
			Score:    state.Level,
			Deadline: deadline,
			Seconds:  min(int(elapsed/time.Second), state.Size*state.Size*heyawakeSecondsPerCell),
			Detail:   gin.H{"level": state.Level, "size": state.Size, "rooms": count, "won": true},
		})
		if result == nil {
			return
		}
		// Keep the bounded cache for live games. Replays never need a clock.
		heyawakeStarts.Delete(heyawakeKey(session))
	default:
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	// Project both fresh and replayed receipts. Audit detail stays private.
	common.ApiSuccess(c, gin.H{
		"session_id": session.Id, "score": result["score"], "reward": result["reward"],
		"balance": result["balance"], "best_score": result["best_score"], "limited_by": result["limited_by"],
		"progress": result["progress"], "rule": result["rule"], "free_daily_limit": result["free_daily_limit"],
	})
}
