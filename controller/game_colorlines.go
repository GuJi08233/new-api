package controller

import (
	"io"
	"net/http"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/middleware"
	"github.com/QuantumNous/new-api/pkg/colorlines"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
)

const (
	gameColorLines              = "colorlines"
	colorLinesClockSlackSeconds = 2
	colorLinesSecondsPerMove    = 5
	colorLinesFinishMaxBytes    = 16*colorlines.MaxMoves + 1024
)

func init() {
	registerGame(&gameDefinition{
		Key:  gameColorLines,
		Kind: operation_setting.GameKindSkill,
		Info: func(ctx *gameContext) (gin.H, error) {
			return skillInfo(ctx, gameColorLines, ctx.Setting.ColorLines)
		},
		Routes: func(group *gin.RouterGroup) {
			group.POST("/start", middleware.GamePlayRateLimit("colorlines-start"), StartColorLines)
			group.POST("/finish", middleware.GamePlayRateLimit("colorlines-finish"), FinishColorLines)
		},
	})
}

func StartColorLines(c *gin.Context) {
	if !requireGameEnabled(c, gameColorLines) {
		return
	}
	session := startSkillSession(c, gameColorLines, nil)
	if session != nil {
		common.ApiSuccess(c, gin.H{"session_id": session.Id, "seed": uint32(session.Seed)})
	}
}

type colorLinesFinishRequest struct {
	SessionID int      `json:"session_id"`
	Moves     [][]*int `json:"moves"`
}

func FinishColorLines(c *gin.Context) {
	if !requireGameEnabled(c, gameColorLines) {
		return
	}
	var req colorLinesFinishRequest
	body, err := io.ReadAll(http.MaxBytesReader(c.Writer, c.Request.Body, colorLinesFinishMaxBytes))
	if err != nil || common.Unmarshal(body, &req) != nil || req.SessionID <= 0 {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	rule := operation_setting.GetGameSetting().ColorLines
	session := loadSkillSession(c, gameColorLines, rule, req.SessionID)
	if session == nil {
		return
	}
	elapsed := max(int64(0), common.GetTimestamp()-session.CreatedAt)
	allowed := (elapsed + colorLinesClockSlackSeconds) * colorlines.MaxMovesPerSecond
	if req.Moves == nil || int64(len(req.Moves)) > min(allowed, colorlines.MaxMoves) {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	moves := make([]colorlines.Move, len(req.Moves))
	for i, move := range req.Moves {
		if len(move) != 2 || move[0] == nil || move[1] == nil {
			common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
			return
		}
		moves[i] = colorlines.Move{From: *move[0], To: *move[1]}
	}
	game, err := colorlines.Replay(uint32(session.Seed), moves)
	if err != nil {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	result := settleSkillSession(c, "五子连珠", rule, session, skillOutcome{
		Score:   game.Score,
		Seconds: int(min(elapsed, int64(game.Moves)*colorLinesSecondsPerMove)),
		Detail: gin.H{
			"moves": game.Moves, "lines": game.Lines, "best_combo": game.BestCombo,
			"combo": game.Combo, "over": game.Over,
		},
	})
	if result != nil {
		common.ApiSuccess(c, result)
	}
}
