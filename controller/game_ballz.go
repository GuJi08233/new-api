package controller

import (
	"io"
	"net/http"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/middleware"
	"github.com/QuantumNous/new-api/pkg/ballz"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
)

const gameBallz = "ballz"

func init() {
	registerGame(&gameDefinition{
		Key:  gameBallz,
		Kind: operation_setting.GameKindSkill,
		Info: func(ctx *gameContext) (gin.H, error) {
			return skillInfo(ctx, gameBallz, ctx.Setting.Ballz)
		},
		Routes: func(group *gin.RouterGroup) {
			group.POST("/start", middleware.GamePlayRateLimit("ballz-start"), StartBallz)
			group.POST("/finish", middleware.GamePlayRateLimit("ballz-finish"), FinishBallz)
		},
	})
}

func StartBallz(c *gin.Context) {
	if !requireGameEnabled(c, gameBallz) {
		return
	}
	session := startSkillSession(c, gameBallz, nil)
	if session != nil {
		common.ApiSuccess(c, gin.H{"session_id": session.Id, "seed": uint32(session.Seed)})
	}
}

func FinishBallz(c *gin.Context) {
	if !requireGameEnabled(c, gameBallz) {
		return
	}
	var req struct {
		SessionId int    `json:"session_id"`
		Angles    []*int `json:"angles"` // null is not the valid vertical shot (0).
	}
	body, err := io.ReadAll(http.MaxBytesReader(c.Writer, c.Request.Body, 4<<10))
	if err != nil || common.Unmarshal(body, &req) != nil || len(req.Angles) > ballz.MaxTurns {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	rule := operation_setting.GetGameSetting().Ballz
	session := loadSkillSession(c, gameBallz, rule, req.SessionId)
	if session == nil {
		return
	}

	// Even with instant recall, launches are at least 250 ms apart. Allow
	// two seconds for clock rounding and the first shot.
	elapsed := max(int64(0), common.GetTimestamp()-session.CreatedAt)
	if int64(len(req.Angles)) > (elapsed+2)*4 {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	angles := make([]int, len(req.Angles))
	for i, angle := range req.Angles {
		if angle == nil {
			common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
			return
		}
		angles[i] = *angle
	}
	game, err := ballz.Replay(uint32(session.Seed), angles)
	if err != nil {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	// Bound idle time to two seconds of aiming per volley plus actual flight.
	seconds := game.Ticks/ballz.TicksPerSecond + 2*len(angles)
	result := settleSkillSession(c, "弹珠消块", rule, session, skillOutcome{
		Score: game.Score, Seconds: min(int(elapsed), seconds),
		Detail: gin.H{"turns": len(angles), "balls": game.Balls, "broken": game.Broken, "over": game.Over},
	})
	if result != nil {
		common.ApiSuccess(c, result)
	}
}
