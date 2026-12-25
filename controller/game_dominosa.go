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
	"github.com/QuantumNous/new-api/pkg/dominosa"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
	"github.com/samber/hot"
	"github.com/tidwall/gjson"
)

const (
	gameDominosa           = "dominosa"
	dominosaMinPairTime    = time.Second
	dominosaSecondsPerPair = 30
)

func init() {
	registerGame(&gameDefinition{
		Key:  gameDominosa,
		Kind: operation_setting.GameKindSkill,
		Info: func(ctx *gameContext) (gin.H, error) {
			ctx.Header("Cache-Control", "no-store")
			info, err := skillInfo(ctx, gameDominosa, ctx.Setting.Dominosa)
			if err != nil {
				return nil, err
			}
			info["levels"] = dominosa.Levels
			return info, nil
		},
		Routes: func(group *gin.RouterGroup) {
			group.GET("/state", middleware.GamePollRateLimit("dominosa-state"), GetDominosaState)
			group.POST("/start", middleware.GamePlayRateLimit("dominosa-start"), StartDominosa)
			limit := middleware.GamePlayRateLimit("dominosa-finish")
			group.POST("/submit", limit, FinishDominosa)
			group.POST("/finish", limit, FinishDominosa)
		},
	})
}

type dominosaClockKey struct {
	userID, sessionID int
	seed              int64
}

// Retain the monotonic reading locally. Abandoned games cannot grow the
// cache without bound. A different process or an eviction uses the DB clock.
var dominosaStarts = hot.NewHotCache[dominosaClockKey, time.Time](hot.LRU, 16384).Build()

func dominosaKey(session *model.GameSession) dominosaClockKey {
	return dominosaClockKey{session.UserId, session.Id, session.Seed}
}

type dominosaState struct {
	dominosa.Puzzle
	StartedAtNS int64 `json:"started_at_ns"`
}

func (s *dominosaState) load(session *model.GameSession) bool {
	return session != nil && common.UnmarshalJsonStr(session.State, s) == nil && s.StartedAtNS > 0 && s.Valid()
}

func (s dominosaState) startTime(session *model.GameSession) time.Time {
	if start, found, _ := dominosaStarts.Get(dominosaKey(session)); found {
		return start
	}
	start := time.Unix(0, s.StartedAtNS)
	if session.CreatedAt > start.Unix() {
		return time.Unix(session.CreatedAt, 0)
	}
	return start
}

func (s dominosaState) view(id int) gin.H {
	return gin.H{
		"session_id": id, "level": s.Level, "n": s.N,
		"rows": s.Rows, "cols": s.Cols, "grid": s.Grid,
	}
}

// A map gives case-sensitive keys. Also count the original keys before
// duplicate names (including escaped spellings) can silently collapse.
func dominosaFields(c *gin.Context, count int) map[string]json.RawMessage {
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

func StartDominosa(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gameDominosa) {
		return
	}
	var level int
	if common.Unmarshal(dominosaFields(c, 1)["level"], &level) != nil || level < 1 || level > len(dominosa.Levels) {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	var state dominosaState
	var start time.Time
	session := startSkillSession(c, gameDominosa, func(seed uint32) (string, error) {
		puzzle, _, err := dominosa.Generate(level, seed)
		if err != nil {
			return "", err
		}
		start = time.Now()
		state = dominosaState{Puzzle: puzzle, StartedAtNS: start.UnixNano()}
		data, err := common.Marshal(state)
		return string(data), err
	})
	if session != nil {
		dominosaStarts.Set(dominosaKey(session), start)
		common.ApiSuccess(c, state.view(session.Id))
	}
}

func GetDominosaState(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gameDominosa) {
		return
	}
	session, err := model.GetResumableSkillSession(c.GetInt("id"), gameDominosa)
	if err != nil {
		common.ApiErrorI18n(c, i18n.MsgGamePlayFailed)
		return
	}
	var state dominosaState
	if state.load(session) {
		elapsed := time.Since(state.startTime(session))
		if elapsed >= 0 && elapsed <= skillSessionTTL*time.Second {
			common.ApiSuccess(c, gin.H{"session": state.view(session.Id)})
			return
		}
	}
	common.ApiSuccess(c, gin.H{"session": nil})
}

func FinishDominosa(c *gin.Context) {
	submittedAt := time.Now()
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gameDominosa) {
		return
	}
	fields := dominosaFields(c, 2)
	var id int
	// Decode slices, not fixed-length arrays (which silently truncate or pad).
	// null and -0 would otherwise both be accepted as a zero coordinate.
	raw := fields["pairs"]
	// Bound slice allocations before decoding. Each legal board uses one
	// outer array and at most one four-coordinate array per domino.
	largest := dominosa.Levels[len(dominosa.Levels)-1]
	maxTiles := largest.Rows * largest.Cols / 2
	var pairs [][]int
	if common.Unmarshal(fields["session_id"], &id) != nil || id <= 0 ||
		bytes.Count(raw, []byte("[")) > maxTiles+1 || bytes.Count(raw, []byte(",")) >= 4*maxTiles ||
		bytes.Contains(raw, []byte("null")) || bytes.IndexByte(raw, '-') >= 0 ||
		common.Unmarshal(raw, &pairs) != nil || len(pairs) == 0 {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	// loadSkillSession would return an unchecked receipt for finished games.
	userID := c.GetInt("id")
	session, err := model.GetLatestGameSession(userID, gameDominosa)
	if err == nil && session != nil && session.Id > id {
		// A prior receipt remains replayable. A prior playing row left by
		// concurrent starts must never be resumed, even after the latest win.
		session, err = model.GetUserGameSession(userID, gameDominosa, id)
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
	var state dominosaState
	if !state.load(session) {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	var elapsed time.Duration
	if session.Status == model.GameSessionStatusPlaying {
		start := state.startTime(session)
		if time.Since(start) > skillSessionTTL*time.Second {
			common.ApiErrorI18n(c, i18n.MsgGameSessionExpired)
			return
		}
		// Do not credit the request upload or time queued for the database.
		elapsed = submittedAt.Sub(start)
	}
	if !dominosa.Verify(state.Puzzle, pairs) {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	rule := operation_setting.GetGameSetting().Dominosa
	var result gin.H
	switch session.Status {
	case model.GameSessionStatusFinished:
		result, err = skillSettledView(c, session, rule)
		if err != nil {
			respondGameFinishRetry(c)
			return
		}
	case model.GameSessionStatusPlaying:
		count := len(pairs)
		if elapsed < time.Duration(count)*dominosaMinPairTime {
			common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
			return
		}
		result = settleSkillSession(c, "多米诺骨牌谜题", rule, session, skillOutcome{
			Score:   state.Level,
			Seconds: min(int(elapsed/time.Second), count*dominosaSecondsPerPair),
			Detail:  gin.H{"level": state.Level, "n": state.N, "tiles": count, "won": true},
		})
		if result == nil {
			return
		}
		// Keep the bounded cache for live games. Replays never need a clock.
		dominosaStarts.Delete(dominosaKey(session))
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
