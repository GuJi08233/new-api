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
	"github.com/QuantumNous/new-api/pkg/queens"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
	"github.com/tidwall/gjson"
)

const (
	gameQueens            = "queens"
	queensMinCrownTime    = time.Second
	queensSecondsPerCrown = 30
)

func init() {
	registerGame(&gameDefinition{
		Key:  gameQueens,
		Kind: operation_setting.GameKindSkill,
		Info: func(ctx *gameContext) (gin.H, error) {
			info, err := skillInfo(ctx, gameQueens, ctx.Setting.Queens)
			if err != nil {
				return nil, err
			}
			info["levels"] = queens.Levels
			return info, nil
		},
		Routes: func(group *gin.RouterGroup) {
			group.GET("/state", middleware.GamePollRateLimit("queens-state"), GetQueensState)
			group.POST("/start", middleware.GamePlayRateLimit("queens-start"), StartQueens)
			// The shared pending-replay client posts to /finish.
			limit := middleware.GamePlayRateLimit("queens-finish")
			group.POST("/finish", limit, FinishQueens)
			group.POST("/submit", limit, FinishQueens)
		},
	})
}

type queensState struct {
	queens.Puzzle
	StartedAtNS int64 `json:"started_at_ns"`
}

func (s *queensState) load(session *model.GameSession) bool {
	return session != nil && common.UnmarshalJsonStr(session.State, s) == nil &&
		s.StartedAtNS > 0 && s.Valid()
}

func (s queensState) startTime(session *model.GameSession) time.Time {
	// An insert crossing a second boundary must never round the start down.
	start := time.Unix(0, s.StartedAtNS)
	if session.CreatedAt > start.Unix() {
		start = time.Unix(session.CreatedAt, 0)
	}
	return start
}

func (s queensState) view(id int) gin.H {
	return gin.H{"session_id": id, "size": s.Size, "regions": s.Regions}
}

// Require an exact, case-sensitive field set. Count the original keys as
// well as the decoded keys so duplicate and escaped aliases can't overwrite.
func queensFields(c *gin.Context, want int) map[string]json.RawMessage {
	data, err := io.ReadAll(http.MaxBytesReader(c.Writer, c.Request.Body, gameRequestMaxBytes))
	var fields map[string]json.RawMessage
	if err != nil || common.Unmarshal(data, &fields) != nil || len(fields) != want {
		return nil
	}
	gjson.ParseBytes(data).ForEach(func(_, _ gjson.Result) bool {
		want--
		return want >= 0
	})
	if want != 0 {
		return nil
	}
	return fields
}

func StartQueens(c *gin.Context) {
	if !requireGameEnabled(c, gameQueens) {
		return
	}
	var difficulty int
	if common.Unmarshal(queensFields(c, 1)["difficulty"], &difficulty) != nil || queens.Size(difficulty) == 0 {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	var state queensState
	session := startSkillSession(c, gameQueens, func(seed uint32) (string, error) {
		puzzle, _, err := queens.Generate(difficulty, seed)
		if err != nil {
			return "", err
		}
		state = queensState{Puzzle: puzzle, StartedAtNS: time.Now().UnixNano()}
		data, err := common.Marshal(state)
		return string(data), err
	})
	if session != nil {
		c.Header("Cache-Control", "no-store")
		common.ApiSuccess(c, state.view(session.Id))
	}
}

func GetQueensState(c *gin.Context) {
	if !requireGameEnabled(c, gameQueens) {
		return
	}
	c.Header("Cache-Control", "no-store")
	session, err := model.GetLatestGameSession(c.GetInt("id"), gameQueens)
	if err != nil {
		common.ApiErrorI18n(c, i18n.MsgGamePlayFailed)
		return
	}
	var state queensState
	if session == nil || session.Status != model.GameSessionStatusPlaying || !state.load(session) {
		common.ApiSuccess(c, gin.H{"session": nil})
		return
	}
	elapsed := time.Since(state.startTime(session))
	if elapsed < 0 || elapsed > skillSessionTTL*time.Second {
		common.ApiSuccess(c, gin.H{"session": nil})
		return
	}
	common.ApiSuccess(c, gin.H{"session": state.view(session.Id)})
}

// Accept either an n×n binary grid or exactly n zero-based [row, col] pairs.
// Neither null nor a signed zero may turn into a valid zero coordinate.
func queensGrid(fields map[string]json.RawMessage, n int) [][]int {
	raw, matrix := fields["grid"]
	if !matrix {
		raw = fields["crowns"]
	}
	var values [][]int
	if bytes.Contains(raw, []byte("null")) || bytes.IndexByte(raw, '-') >= 0 ||
		bytes.Count(raw, []byte(",")) >= n*n ||
		common.Unmarshal(raw, &values) != nil || len(values) != n {
		return nil
	}
	if matrix {
		return values
	}
	grid := make([][]int, n)
	for r := range grid {
		grid[r] = make([]int, n)
	}
	for _, pair := range values {
		if len(pair) != 2 {
			return nil
		}
		r, col := pair[0], pair[1]
		if r < 0 || r >= n || col < 0 || col >= n || grid[r][col] != 0 {
			return nil
		}
		grid[r][col] = 1
	}
	return grid
}

func FinishQueens(c *gin.Context) {
	// Time spent uploading the body or waiting for the DB is not play time.
	submittedAt := time.Now()
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gameQueens) {
		return
	}
	fields := queensFields(c, 2)
	var id int
	if common.Unmarshal(fields["session_id"], &id) != nil || id <= 0 || (fields["grid"] == nil && fields["crowns"] == nil) {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	// loadSkillSession short-circuits finished rounds. Every retry must
	// independently solve the stored public puzzle before reading a receipt.
	session, err := model.GetUserGameSession(c.GetInt("id"), gameQueens, id)
	if errors.Is(err, model.ErrGameSessionNotFound) {
		common.ApiErrorI18n(c, i18n.MsgGameSessionNotFound)
		return
	}
	if err != nil {
		respondGameFinishRetry(c)
		return
	}
	var state queensState
	if !state.load(session) {
		common.ApiErrorI18n(c, i18n.MsgGamePlayFailed)
		return
	}
	start := state.startTime(session)
	elapsed := submittedAt.Sub(start)
	if session.Status == model.GameSessionStatusPlaying && time.Since(start) > skillSessionTTL*time.Second {
		common.ApiErrorI18n(c, i18n.MsgGameSessionExpired)
		return
	}
	if elapsed < time.Duration(state.Size)*queensMinCrownTime || !queens.Verify(state.Puzzle, queensGrid(fields, state.Size)) {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	rule := operation_setting.GetGameSetting().Queens
	detail := gin.H{"difficulty": state.Difficulty, "size": state.Size, "won": true}
	var result gin.H
	switch session.Status {
	case model.GameSessionStatusFinished:
		result, err = skillSettledView(c, session, rule)
		if err != nil {
			respondGameFinishRetry(c)
			return
		}
	case model.GameSessionStatusPlaying:
		result = settleSkillSession(c, "彩区皇后", rule, session, skillOutcome{
			Score:   state.Difficulty,
			Seconds: min(int(elapsed/time.Second), state.Size*queensSecondsPerCrown),
			Detail:  detail,
		})
		if result == nil {
			return
		}
	default:
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	// Both settlement paths can return a stored receipt. Never echo raw
	// session.Detail or future internal fields on the shared skill result.
	common.ApiSuccess(c, gin.H{
		"session_id": session.Id, "score": result["score"], "detail": detail,
		"reward": result["reward"], "limited_by": result["limited_by"],
		"progress": result["progress"], "balance": result["balance"],
		"best_score": result["best_score"], "rule": result["rule"],
		"free_daily_limit": result["free_daily_limit"],
	})
}
