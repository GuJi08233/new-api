package controller

import (
	"io"
	"net/http"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/middleware"
	"github.com/QuantumNous/new-api/pkg/hex2048"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
)

const (
	gameHex2048              = "hex2048"
	hex2048ClockSlackSeconds = 2
	hex2048SecondsPerMove    = 5
	hex2048FinishMaxBytes    = hex2048.MaxMoves + 1024
)

func init() {
	registerGame(&gameDefinition{
		Key:  gameHex2048,
		Kind: operation_setting.GameKindSkill,
		Info: func(ctx *gameContext) (gin.H, error) {
			return skillInfo(ctx, gameHex2048, ctx.Setting.Hex2048)
		},
		Routes: func(group *gin.RouterGroup) {
			group.POST("/start", middleware.GamePlayRateLimit("hex2048-start"), StartHex2048)
			group.POST("/finish", middleware.GamePlayRateLimit("hex2048-finish"), FinishHex2048)
		},
	})
}

func StartHex2048(c *gin.Context) {
	if !requireGameEnabled(c, gameHex2048) {
		return
	}
	session := startSkillSession(c, gameHex2048, nil)
	if session != nil {
		common.ApiSuccess(c, gin.H{"session_id": session.Id, "seed": uint32(session.Seed)})
	}
}

func FinishHex2048(c *gin.Context) {
	if !requireGameEnabled(c, gameHex2048) {
		return
	}
	var req struct {
		SessionId int    `json:"session_id"`
		Moves     string `json:"moves"`
	}
	body, err := io.ReadAll(http.MaxBytesReader(c.Writer, c.Request.Body, hex2048FinishMaxBytes))
	if err != nil || common.Unmarshal(body, &req) != nil || req.SessionId <= 0 ||
		req.Moves == "" || len(req.Moves) > hex2048.MaxMoves {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	rule := operation_setting.GetGameSetting().Hex2048
	session := loadSkillSession(c, gameHex2048, rule, req.SessionId)
	if session == nil {
		return
	}
	// The browser records only effective moves. Cap replay work before simulating it.
	elapsed := max(int64(0), common.GetTimestamp()-session.CreatedAt)
	if int64(len(req.Moves)) > (elapsed+hex2048ClockSlackSeconds)*hex2048.MaxMovesPerSecond {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	game, err := hex2048.Replay(uint32(session.Seed), req.Moves)
	// Raw swipes may be blocked, but the submitted recording must contain
	// exactly one direction for every actual change to the board.
	if err != nil || game.Moves != len(req.Moves) {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	result := settleSkillSession(c, "六边形 2048", rule, session, skillOutcome{
		Score:   game.Score,
		Seconds: int(min(elapsed, int64(game.Moves)*hex2048SecondsPerMove)),
		Detail:  gin.H{"max_tile": game.MaxTile(), "moves": game.Moves, "over": game.Over},
	})
	if result != nil {
		common.ApiSuccess(c, result)
	}
}
