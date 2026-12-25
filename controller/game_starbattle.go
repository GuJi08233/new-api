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
	"github.com/QuantumNous/new-api/pkg/starbattle"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
	"github.com/tidwall/gjson"
)

const (
	gameStarBattle           = "starbattle"
	starBattleMinStarTime    = time.Second
	starBattleSecondsPerStar = 30
)

func init() {
	registerGame(&gameDefinition{
		Key:  gameStarBattle,
		Kind: operation_setting.GameKindSkill,
		Info: func(ctx *gameContext) (gin.H, error) {
			info, err := skillInfo(ctx, gameStarBattle, ctx.Setting.StarBattle)
			if err != nil {
				return nil, err
			}
			info["levels"] = starbattle.Levels
			return info, nil
		},
		Routes: func(group *gin.RouterGroup) {
			group.GET("/state", middleware.GamePollRateLimit("starbattle-state"), GetStarBattleState)
			group.POST("/start", middleware.GamePlayRateLimit("starbattle-start"), StartStarBattle)
			limit := middleware.GamePlayRateLimit("starbattle-finish")
			group.POST("/submit", limit, FinishStarBattle)
			group.POST("/finish", limit, FinishStarBattle)
		},
	})
}

var starBattleClockOrigin = time.Now()

type starBattleState struct {
	starbattle.Puzzle
	StartedAtNS   int64         `json:"started_at_ns"`
	ClockOriginNS int64         `json:"clock_origin_ns"`
	ClockOffset   time.Duration `json:"clock_offset_ns"`
}

func (s *starBattleState) load(session *model.GameSession) bool {
	return session != nil && common.UnmarshalJsonStr(session.State, s) == nil && s.StartedAtNS > 0 && s.Valid()
}

func (s starBattleState) elapsed(session *model.GameSession, at time.Time) time.Duration {
	// Only this process can interpret the stored monotonic offset.
	if s.ClockOriginNS == starBattleClockOrigin.UnixNano() {
		return at.Sub(starBattleClockOrigin) - s.ClockOffset
	}
	start := time.Unix(0, s.StartedAtNS)
	if session.CreatedAt > start.Unix() {
		start = time.Unix(session.CreatedAt, 0)
	}
	return at.Sub(start)
}

func (s starBattleState) view(id int) gin.H {
	return gin.H{
		"session_id":     id,
		"level":          s.Level,
		"size":           s.Size,
		"stars_per_unit": s.StarsPerUnit,
		"regions":        s.Regions,
	}
}

// A map gives case-sensitive keys. Also count the original keys before
// duplicate names (including escaped spellings) can silently collapse.
func starBattleFields(c *gin.Context, count int) map[string]json.RawMessage {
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

func StartStarBattle(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gameStarBattle) {
		return
	}
	var level int
	if common.Unmarshal(starBattleFields(c, 1)["level"], &level) != nil || level < 1 || level > len(starbattle.Levels) {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	var state starBattleState
	session := startSkillSession(c, gameStarBattle, func(seed uint32) (string, error) {
		puzzle, _, err := starbattle.Generate(level, seed)
		if err != nil {
			return "", err
		}
		now := time.Now()
		state = starBattleState{
			Puzzle:        puzzle,
			StartedAtNS:   now.UnixNano(),
			ClockOriginNS: starBattleClockOrigin.UnixNano(),
			ClockOffset:   now.Sub(starBattleClockOrigin),
		}
		data, err := common.Marshal(state)
		return string(data), err
	})
	if session != nil {
		common.ApiSuccess(c, state.view(session.Id))
	}
}

func GetStarBattleState(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gameStarBattle) {
		return
	}
	session, err := model.GetResumableSkillSession(c.GetInt("id"), gameStarBattle)
	if err != nil {
		common.ApiErrorI18n(c, i18n.MsgGamePlayFailed)
		return
	}
	var state starBattleState
	if state.load(session) {
		elapsed := state.elapsed(session, time.Now())
		if elapsed >= 0 && elapsed <= skillSessionTTL*time.Second {
			common.ApiSuccess(c, gin.H{"session": state.view(session.Id)})
			return
		}
	}
	common.ApiSuccess(c, gin.H{"session": nil})
}

// Accept a binary grid or exactly n*k zero-based [row, column] pairs.
// Reject null and signed zero before either can decode as an ordinary 0.
func starBattleGrid(fields map[string]json.RawMessage, p starbattle.Puzzle) [][]int {
	raw, matrix := fields["grid"]
	if !matrix {
		raw = fields["stars"]
	}
	n := p.Size
	var values [][]int
	if bytes.Contains(raw, []byte("null")) || bytes.IndexByte(raw, '-') >= 0 ||
		bytes.Count(raw, []byte(",")) >= n*n || common.Unmarshal(raw, &values) != nil {
		return nil
	}
	if matrix {
		return values
	}
	if len(values) != n*p.StarsPerUnit {
		return nil
	}
	grid := make([][]int, n)
	for i := range grid {
		grid[i] = make([]int, n)
	}
	for _, pair := range values {
		if len(pair) != 2 {
			return nil
		}
		r, c := pair[0], pair[1]
		if r < 0 || r >= n || c < 0 || c >= n || grid[r][c] != 0 {
			return nil
		}
		grid[r][c] = 1
	}
	return grid
}

func FinishStarBattle(c *gin.Context) {
	submittedAt := time.Now()
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gameStarBattle) {
		return
	}
	fields := starBattleFields(c, 2)
	var id int
	if common.Unmarshal(fields["session_id"], &id) != nil || id <= 0 || (fields["grid"] == nil && fields["stars"] == nil) {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	// loadSkillSession would return an unchecked receipt for finished games.
	userID := c.GetInt("id")
	session, err := model.GetLatestGameSession(userID, gameStarBattle)
	if err == nil && session != nil && session.Id > id {
		// A prior receipt remains replayable. A prior playing row left by
		// concurrent starts must never be resumed, even after the latest win.
		session, err = model.GetUserGameSession(userID, gameStarBattle, id)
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
	var state starBattleState
	if !state.load(session) {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	if session.Status == model.GameSessionStatusPlaying && state.elapsed(session, time.Now()) > skillSessionTTL*time.Second {
		common.ApiErrorI18n(c, i18n.MsgGameSessionExpired)
		return
	}
	if !starbattle.Verify(state.Puzzle, starBattleGrid(fields, state.Puzzle)) {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	rule := operation_setting.GetGameSetting().StarBattle
	var result gin.H
	switch session.Status {
	case model.GameSessionStatusFinished:
		result, err = skillSettledView(c, session, rule)
		if err != nil {
			respondGameFinishRetry(c)
			return
		}
	case model.GameSessionStatusPlaying:
		// Do not credit the request upload or time queued for the database.
		elapsed := state.elapsed(session, submittedAt)
		stars := state.Size * state.StarsPerUnit
		if elapsed < time.Duration(stars)*starBattleMinStarTime {
			common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
			return
		}
		result = settleSkillSession(c, "星战谜题", rule, session, skillOutcome{
			Score:   state.Level,
			Seconds: min(int(elapsed/time.Second), stars*starBattleSecondsPerStar),
			Detail:  gin.H{"level": state.Level, "size": state.Size, "stars_per_unit": state.StarsPerUnit, "won": true},
		})
		if result == nil {
			return
		}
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
