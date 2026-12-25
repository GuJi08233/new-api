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
	"github.com/QuantumNous/new-api/pkg/galaxies"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
	"github.com/samber/hot"
	"github.com/tidwall/gjson"
)

const (
	gameGalaxies             = "galaxies"
	galaxiesMinCenterTime    = time.Second
	galaxiesSecondsPerCenter = 30
)

func init() {
	registerGame(&gameDefinition{
		Key:  gameGalaxies,
		Kind: operation_setting.GameKindSkill,
		Info: func(ctx *gameContext) (gin.H, error) {
			ctx.Header("Cache-Control", "no-store")
			info, err := skillInfo(ctx, gameGalaxies, ctx.Setting.Galaxies)
			if err != nil {
				return nil, err
			}
			info["levels"] = galaxies.Levels
			return info, nil
		},
		Routes: func(group *gin.RouterGroup) {
			group.GET("/state", middleware.GamePollRateLimit("galaxies-state"), GetGalaxiesState)
			group.POST("/start", middleware.GamePlayRateLimit("galaxies-start"), StartGalaxies)
			limit := middleware.GamePlayRateLimit("galaxies-finish")
			group.POST("/submit", limit, FinishGalaxies)
			group.POST("/finish", limit, FinishGalaxies)
		},
	})
}

type galaxiesClockKey struct {
	userID, sessionID int
	seed              int64
}

// Retain the monotonic reading locally. Abandoned games cannot grow the
// cache without bound. A different process or an eviction uses the DB clock.
var galaxiesStarts = hot.NewHotCache[galaxiesClockKey, time.Time](hot.LRU, 16384).Build()

func galaxiesKey(session *model.GameSession) galaxiesClockKey {
	return galaxiesClockKey{session.UserId, session.Id, session.Seed}
}

type galaxiesState struct {
	galaxies.Puzzle
	StartedAtNS int64 `json:"started_at_ns"`
}

func (s *galaxiesState) load(session *model.GameSession) bool {
	return session != nil && common.UnmarshalJsonStr(session.State, s) == nil &&
		s.StartedAtNS > 0 && s.Valid() && len(s.Centers) > s.Size && len(s.Centers) < s.Size*s.Size
}

// The precise clock controls both eligibility and expiry. When restoring
// a session, the second-resolution creation time may narrow that window,
// but it must never move an expired deadline forward.
func (s galaxiesState) playWindow(session *model.GameSession) (time.Time, time.Time) {
	start, cached, _ := galaxiesStarts.Get(galaxiesKey(session))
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

func (s galaxiesState) view(id int) gin.H {
	return gin.H{
		"session_id": id, "level": s.Level, "size": s.Size, "centers": s.Centers,
	}
}

// A map gives case-sensitive keys. Also count the original keys before
// duplicate names (including escaped spellings) can silently collapse.
func galaxiesFields(c *gin.Context, count int) map[string]json.RawMessage {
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

func StartGalaxies(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gameGalaxies) {
		return
	}
	var level int
	if common.Unmarshal(galaxiesFields(c, 1)["level"], &level) != nil || level < 1 || level > len(galaxies.Levels) {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	var state galaxiesState
	var start time.Time
	session := startSkillSession(c, gameGalaxies, func(seed uint32) (string, error) {
		puzzle, _, err := galaxies.Generate(level, seed)
		if err != nil {
			return "", err
		}
		start = time.Now()
		state = galaxiesState{Puzzle: puzzle, StartedAtNS: start.UnixNano()}
		data, err := common.Marshal(state)
		return string(data), err
	})
	if session != nil {
		galaxiesStarts.Set(galaxiesKey(session), start)
		common.ApiSuccess(c, state.view(session.Id))
	}
}

func GetGalaxiesState(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gameGalaxies) {
		return
	}
	session, err := model.GetResumableSkillSession(c.GetInt("id"), gameGalaxies)
	if err != nil {
		common.ApiErrorI18n(c, i18n.MsgGamePlayFailed)
		return
	}
	var state galaxiesState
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

func FinishGalaxies(c *gin.Context) {
	submittedAt := time.Now()
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gameGalaxies) {
		return
	}
	fields := galaxiesFields(c, 2)
	var id int
	// Bound nested slice allocation. Go accepts null and -0 as zero, which
	// would otherwise let malformed input claim cells for the first center.
	raw := fields["regions"]
	maxSize := galaxies.Levels[len(galaxies.Levels)-1].Size
	var regions [][]int
	if common.Unmarshal(fields["session_id"], &id) != nil || id <= 0 ||
		bytes.Count(raw, []byte("[")) > maxSize+1 || bytes.Count(raw, []byte(",")) >= maxSize*maxSize ||
		bytes.Contains(raw, []byte("null")) || bytes.IndexByte(raw, '-') >= 0 ||
		common.Unmarshal(raw, &regions) != nil || len(regions) == 0 {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	// loadSkillSession would return an unchecked receipt for finished games.
	userID := c.GetInt("id")
	session, err := model.GetLatestGameSession(userID, gameGalaxies)
	if err == nil && session != nil && session.Id > id {
		// A prior receipt remains replayable. A prior playing row left by
		// concurrent starts must never be resumed, even after the latest win.
		session, err = model.GetUserGameSession(userID, gameGalaxies, id)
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
	var state galaxiesState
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
	if !galaxies.Verify(state.Puzzle, regions) {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	rule := operation_setting.GetGameSetting().Galaxies
	var result gin.H
	switch session.Status {
	case model.GameSessionStatusFinished:
		result, err = skillSettledView(c, session, rule)
		if err != nil {
			respondGameFinishRetry(c)
			return
		}
	case model.GameSessionStatusPlaying:
		count := len(state.Centers)
		if elapsed < time.Duration(count)*galaxiesMinCenterTime {
			common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
			return
		}
		result = settleSkillSession(c, "对称星系", rule, session, skillOutcome{
			Score:    state.Level,
			Deadline: deadline,
			Seconds:  min(int(elapsed/time.Second), count*galaxiesSecondsPerCenter),
			Detail:   gin.H{"level": state.Level, "size": state.Size, "centers": count, "won": true},
		})
		if result == nil {
			return
		}
		// Keep the bounded cache for live games. Replays never need a clock.
		galaxiesStarts.Delete(galaxiesKey(session))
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
