package controller

import (
	"io"
	"net/http"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/middleware"
	"github.com/QuantumNous/new-api/pkg/suika"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
)

const gameSuika = "suika"

func init() {
	registerGame(&gameDefinition{
		Key:  gameSuika,
		Kind: operation_setting.GameKindSkill,
		Info: func(ctx *gameContext) (gin.H, error) {
			return skillInfo(ctx, gameSuika, ctx.Setting.Suika)
		},
		Routes: func(group *gin.RouterGroup) {
			group.POST("/start", middleware.GamePlayRateLimit("suika-start"), StartSuika)
			group.POST("/finish", middleware.GamePlayRateLimit("suika-finish"), FinishSuika)
		},
	})
}

func StartSuika(c *gin.Context) {
	if !requireGameEnabled(c, gameSuika) {
		return
	}
	session := startSkillSession(c, gameSuika, nil)
	if session != nil {
		common.ApiSuccess(c, gin.H{"session_id": session.Id, "seed": uint32(session.Seed)})
	}
}

func FinishSuika(c *gin.Context) {
	if !requireGameEnabled(c, gameSuika) {
		return
	}
	var req struct {
		SessionId int    `json:"session_id"`
		Drops     []*int `json:"drops"` // 0 是合法坐标，null 不是。
	}
	// 2000 个坐标至多 8001 字节，给会话编号和空白留出余量。
	body, err := io.ReadAll(http.MaxBytesReader(c.Writer, c.Request.Body, 12<<10))
	if err != nil || common.Unmarshal(body, &req) != nil {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	rule := operation_setting.GetGameSetting().Suika
	session := loadSkillSession(c, gameSuika, rule, req.SessionId)
	if session == nil {
		return
	}
	// 每次投放必须走完固定帧数。为时间戳取整和切后台时尚未落定的最后一颗留 2 秒。
	elapsed := max(int64(0), common.GetTimestamp()-session.CreatedAt)
	if len(req.Drops) > suika.MaxDrops || int64(len(req.Drops))*suika.StepsPerDrop > (elapsed+2)*suika.Hz {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	drops := make([]int, len(req.Drops))
	for i, x := range req.Drops {
		if x == nil {
			common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
			return
		}
		drops[i] = *x
	}
	game, err := suika.Replay(uint32(session.Seed), drops)
	if err != nil {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	// 包含瞄准时间，每次最多记 3 秒，挂机不累积时长。
	result := settleSkillSession(c, "仙果合成", rule, session, skillOutcome{
		Score:   game.Score,
		Seconds: int(min(elapsed, int64(game.Drops)*3)),
		Detail:  gin.H{"max_tier": game.MaxTier, "drops": game.Drops, "over": game.Over},
	})
	if result != nil {
		common.ApiSuccess(c, result)
	}
}
