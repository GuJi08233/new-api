package controller

import (
	"io"
	"net/http"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/middleware"
	"github.com/QuantumNous/new-api/pkg/bubble"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
)

const gameBubble = "bubble"

func init() {
	registerGame(&gameDefinition{
		Key:  gameBubble,
		Kind: operation_setting.GameKindSkill,
		Info: func(ctx *gameContext) (gin.H, error) {
			return skillInfo(ctx, gameBubble, ctx.Setting.Bubble)
		},
		Routes: func(group *gin.RouterGroup) {
			group.POST("/start", middleware.GamePlayRateLimit("bubble-start"), StartBubble)
			group.POST("/finish", middleware.GamePlayRateLimit("bubble-finish"), FinishBubble)
		},
	})
}

func StartBubble(c *gin.Context) {
	if !requireGameEnabled(c, gameBubble) {
		return
	}
	session := startSkillSession(c, gameBubble, nil)
	if session != nil {
		common.ApiSuccess(c, gin.H{"session_id": session.Id, "seed": uint32(session.Seed)})
	}
}

func FinishBubble(c *gin.Context) {
	if !requireGameEnabled(c, gameBubble) {
		return
	}
	var req struct {
		SessionId int    `json:"session_id"`
		Shots     []*int `json:"shots"` // Preserve null even when the decoder reuses a slice.
		Score     *int   `json:"score"`
	}
	body, err := io.ReadAll(http.MaxBytesReader(c.Writer, c.Request.Body, 8<<10))
	if err != nil || common.Unmarshal(body, &req) != nil || len(req.Shots) > bubble.MaxShots {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	rule := operation_setting.GetGameSetting().Bubble
	session := loadSkillSession(c, gameBubble, rule, req.SessionId)
	if session == nil {
		return
	}
	shots := make([]int, len(req.Shots))
	for i, shot := range req.Shots {
		if shot == nil {
			common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
			return
		}
		shots[i] = *shot
	}
	game, err := bubble.Replay(uint32(session.Seed), shots)
	elapsed := max(int64(0), common.GetTimestamp()-session.CreatedAt)
	// Only completed shots enter the log. Allow one second for timestamp rounding.
	if err != nil || req.Score == nil || *req.Score != game.Score || int64(game.Ticks) > (elapsed+1)*bubble.TicksPerSecond {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	result := settleSkillSession(c, "泡泡龙", rule, session, skillOutcome{
		Score:   game.Score,
		Seconds: min(int(elapsed), game.Shots*3),
		Detail:  gin.H{"shots": game.Shots, "round": game.Round, "popped": game.Popped, "dropped": game.Dropped, "over": game.Over},
	})
	if result != nil {
		common.ApiSuccess(c, result)
	}
}
