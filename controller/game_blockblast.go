package controller

import (
	"io"
	"net/http"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/middleware"
	"github.com/QuantumNous/new-api/pkg/blockblast"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
)

const (
	gameBlockBlast              = "blockblast"
	blockBlastClockSlackSeconds = 2
	blockBlastSecondsPerMove    = 5
	// One compact JSON move takes 27 bytes including its separator.
	blockBlastFinishMaxBytes = 32*blockblast.MaxMoves + 1024
)

func init() {
	registerGame(&gameDefinition{
		Key:  gameBlockBlast,
		Kind: operation_setting.GameKindSkill,
		Info: func(ctx *gameContext) (gin.H, error) {
			return skillInfo(ctx, gameBlockBlast, ctx.Setting.BlockBlast)
		},
		Routes: func(group *gin.RouterGroup) {
			group.POST("/start", middleware.GamePlayRateLimit("blockblast-start"), StartBlockBlast)
			group.POST("/finish", middleware.GamePlayRateLimit("blockblast-finish"), FinishBlockBlast)
		},
	})
}

func StartBlockBlast(c *gin.Context) {
	if !requireGameEnabled(c, gameBlockBlast) {
		return
	}
	session := startSkillSession(c, gameBlockBlast, nil)
	if session != nil {
		common.ApiSuccess(c, gin.H{"session_id": session.Id, "seed": uint32(session.Seed)})
	}
}

// Zero is valid on all three axes. Missing or null coordinates must not turn
// into legal placements in slot 0 at (0,0).
type blockBlastFinishRequest struct {
	SessionId int `json:"session_id"`
	Moves     []struct {
		Slot *int `json:"slot"`
		Row  *int `json:"row"`
		Col  *int `json:"col"`
	} `json:"moves"`
}

func FinishBlockBlast(c *gin.Context) {
	if !requireGameEnabled(c, gameBlockBlast) {
		return
	}
	var req blockBlastFinishRequest
	body, err := io.ReadAll(http.MaxBytesReader(c.Writer, c.Request.Body, blockBlastFinishMaxBytes))
	if err != nil || common.Unmarshal(body, &req) != nil || req.SessionId <= 0 {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	rule := operation_setting.GetGameSetting().BlockBlast
	session := loadSkillSession(c, gameBlockBlast, rule, req.SessionId)
	if session == nil {
		return
	}
	elapsed := max(int64(0), common.GetTimestamp()-session.CreatedAt)
	allowed := (elapsed + blockBlastClockSlackSeconds) * blockblast.MaxMovesPerSecond
	if req.Moves == nil || int64(len(req.Moves)) > min(allowed, blockblast.MaxMoves) {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	moves := make([]blockblast.Move, len(req.Moves))
	for i, m := range req.Moves {
		if m.Slot == nil || m.Row == nil || m.Col == nil {
			common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
			return
		}
		moves[i] = blockblast.Move{Slot: *m.Slot, Row: *m.Row, Col: *m.Col}
	}
	game, err := blockblast.Replay(uint32(session.Seed), moves)
	if err != nil {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	result := settleSkillSession(c, "方块大作战", rule, session, skillOutcome{
		Score:   game.Score,
		Seconds: int(min(elapsed, int64(game.Moves)*blockBlastSecondsPerMove)),
		Detail: gin.H{
			"moves": game.Moves, "lines": game.Lines, "best_combo": game.BestCombo,
			"all_clears": game.AllClears, "over": game.Over,
		},
	})
	if result != nil {
		common.ApiSuccess(c, result)
	}
}
