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
	"github.com/QuantumNous/new-api/pkg/thermometers"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
	"github.com/samber/hot"
	"github.com/tidwall/gjson"
)

const (
	gameThermometers           = "thermometers"
	thermometersMinTubeTime    = time.Second
	thermometersSecondsPerCell = 5
)

func init() {
	registerGame(&gameDefinition{
		Key:  gameThermometers,
		Kind: operation_setting.GameKindSkill,
		Info: func(ctx *gameContext) (gin.H, error) {
			ctx.Header("Cache-Control", "no-store")
			info, err := skillInfo(ctx, gameThermometers, ctx.Setting.Thermometers)
			if err != nil {
				return nil, err
			}
			info["levels"] = thermometers.Levels
			return info, nil
		},
		Routes: func(group *gin.RouterGroup) {
			group.GET("/state", middleware.GamePollRateLimit("thermometers-state"), GetThermometersState)
			group.POST("/start", middleware.GamePlayRateLimit("thermometers-start"), StartThermometers)
			limit := middleware.GamePlayRateLimit("thermometers-finish")
			group.POST("/submit", limit, FinishThermometers)
			group.POST("/finish", limit, FinishThermometers)
		},
	})
}

type thermometersClockKey struct {
	userID, sessionID int
	seed              int64
}

// Retain the monotonic reading locally. Abandoned games cannot grow the
// cache without bound. A different process or an eviction uses the DB clock.
var thermometersStarts = hot.NewHotCache[thermometersClockKey, time.Time](hot.LRU, 16384).Build()

func thermometersKey(session *model.GameSession) thermometersClockKey {
	return thermometersClockKey{session.UserId, session.Id, session.Seed}
}

type thermometersState struct {
	thermometers.Puzzle
	StartedAtNS int64 `json:"started_at_ns"`
}

func (s *thermometersState) load(session *model.GameSession) bool {
	return session != nil && common.UnmarshalJsonStr(session.State, s) == nil &&
		s.StartedAtNS > 0 && s.Valid()
}

// The precise clock controls both eligibility and expiry. When restoring
// a session, the second-resolution creation time may narrow that window,
// but it must never move an expired deadline forward.
func (s thermometersState) playWindow(session *model.GameSession) (time.Time, time.Time) {
	start, cached, _ := thermometersStarts.Get(thermometersKey(session))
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

func (s thermometersState) view(id int) gin.H {
	return gin.H{
		"session_id": id, "level": s.Level, "size": s.Size,
		"tubes": s.Tubes, "rowCounts": s.RowCounts, "colCounts": s.ColCounts,
	}
}

// A map gives case-sensitive keys. Also count the original keys before
// duplicate names (including escaped spellings) can silently collapse.
func thermometersFields(c *gin.Context, count int) map[string]json.RawMessage {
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

func StartThermometers(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gameThermometers) {
		return
	}
	var level int
	if common.Unmarshal(thermometersFields(c, 1)["level"], &level) != nil || level < 1 || level > len(thermometers.Levels) {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	var state thermometersState
	var start time.Time
	session := startSkillSession(c, gameThermometers, func(seed uint32) (string, error) {
		puzzle, _, err := thermometers.Generate(level, seed)
		if err != nil {
			return "", err
		}
		start = time.Now()
		state = thermometersState{Puzzle: puzzle, StartedAtNS: start.UnixNano()}
		data, err := common.Marshal(state)
		return string(data), err
	})
	if session != nil {
		thermometersStarts.Set(thermometersKey(session), start)
		common.ApiSuccess(c, state.view(session.Id))
	}
}

func GetThermometersState(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gameThermometers) {
		return
	}
	session, err := model.GetResumableSkillSession(c.GetInt("id"), gameThermometers)
	if err != nil {
		common.ApiErrorI18n(c, i18n.MsgGamePlayFailed)
		return
	}
	var state thermometersState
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

func FinishThermometers(c *gin.Context) {
	submittedAt := time.Now()
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gameThermometers) {
		return
	}
	fields := thermometersFields(c, 2)
	var id int
	// Bound nested slice allocation. Go accepts null and -0 as zero, which
	// would otherwise silently turn malformed cells into empty cells.
	raw := fields["grid"]
	maxSize := thermometers.Levels[len(thermometers.Levels)-1].Size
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
	session, err := model.GetLatestGameSession(userID, gameThermometers)
	if err == nil && session != nil && session.Id > id {
		// A prior receipt remains replayable. A prior playing row left by
		// concurrent starts must never be resumed, even after the latest win.
		session, err = model.GetUserGameSession(userID, gameThermometers, id)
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
	var state thermometersState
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
	if !thermometers.Verify(state.Puzzle, grid) {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	rule := operation_setting.GetGameSetting().Thermometers
	var result gin.H
	switch session.Status {
	case model.GameSessionStatusFinished:
		result, err = skillSettledView(c, session, rule)
		if err != nil {
			respondGameFinishRetry(c)
			return
		}
	case model.GameSessionStatusPlaying:
		count := len(state.Tubes)
		if elapsed < time.Duration(count)*thermometersMinTubeTime {
			common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
			return
		}
		// Charge time only for a verified board, capped by the cells checked.
		result = settleSkillSession(c, "温度计", rule, session, skillOutcome{
			Score:    state.Level,
			Deadline: deadline,
			Seconds:  min(int(elapsed/time.Second), state.Size*state.Size*thermometersSecondsPerCell),
			Detail:   gin.H{"level": state.Level, "size": state.Size, "tubes": count, "won": true},
		})
		if result == nil {
			return
		}
		// Keep the bounded cache for live games. Replays never need a clock.
		thermometersStarts.Delete(thermometersKey(session))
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
