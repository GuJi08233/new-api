package controller

import (
	"fmt"
	"net/http"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/middleware"
	"github.com/QuantumNous/new-api/pkg/dino"
	"github.com/QuantumNous/new-api/setting/operation_setting"

	"github.com/gin-gonic/gin"
)

const gameDino = "dino"

const (
	// dinoClockSlackSeconds 容忍开局时间取整到秒以及请求往返带来的误差。
	dinoClockSlackSeconds = 2
	// dinoFinishMaxBytes 限制结算请求体大小。
	dinoFinishMaxBytes = 1 << 20
)

func init() {
	registerGame(&gameDefinition{
		Key:  gameDino,
		Kind: operation_setting.GameKindSkill,
		Info: func(ctx *gameContext) (gin.H, error) {
			return skillInfo(ctx, gameDino, ctx.Setting.Dino)
		},
		Routes: func(group *gin.RouterGroup) {
			group.POST("/start", middleware.GamePlayRateLimit("dino-start"), StartDino)
			group.POST("/finish", middleware.GamePlayRateLimit("dino-finish"), FinishDino)
		},
	})
}

type dinoFinishRequest struct {
	SessionId int   `json:"session_id"`
	Ticks     int   `json:"ticks"`
	Events    []int `json:"events"`
}

type dinoDetail struct {
	Ticks       int  `json:"ticks"`
	Jumps       int  `json:"jumps"`
	Over        bool `json:"over"`
	PeakPresses int  `json:"peak_presses"`
}

// StartDino 开一局恐龙快跑：记下对局，把随机种子交给浏览器，整局障碍物序列只由种子决定。
func StartDino(c *gin.Context) {
	if !requireGameEnabled(c, gameDino) {
		return
	}
	session := startSkillSession(c, gameDino, nil)
	if session == nil {
		return
	}
	common.ApiSuccess(c, gin.H{"session_id": session.Id, "seed": uint32(session.Seed)})
}

// FinishDino 结算一局恐龙快跑。浏览器上传推进过的帧数与按键状态变化记录，服务端从同一个种子重放，
// 成绩与奖励都以重放结果为准；游戏内时长不能超过开局以来实际经过的时间，操作频率快过人类极限判定为脚本。
func FinishDino(c *gin.Context) {
	rule := operation_setting.GetGameSetting().Dino
	if !requireGameEnabled(c, gameDino) {
		return
	}
	var req dinoFinishRequest
	if err := common.DecodeJson(http.MaxBytesReader(c.Writer, c.Request.Body, dinoFinishMaxBytes), &req); err != nil {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	session := loadSkillSession(c, gameDino, rule, req.SessionId)
	if session == nil {
		return
	}
	elapsed := max(int64(0), common.GetTimestamp()-session.CreatedAt)
	if int64(req.Ticks) > (elapsed+dinoClockSlackSeconds)*dino.TicksPerSecond {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	events, err := dino.DecodeEvents(req.Events)
	if err != nil {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	game, err := dino.Replay(uint32(session.Seed), req.Ticks, events)
	if err != nil {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	cheat := ""
	if game.PeakPresses > dino.HumanPressLimit {
		cheat = fmt.Sprintf("恐龙快跑对局 #%d 在 1 秒内按键 %d 次，超过人类操作极限 %d 次，判定为脚本，未发奖励，重放成绩 %d 不计入",
			session.Id, game.PeakPresses, dino.HumanPressLimit, game.Score)
	}
	result := settleSkillSession(c, "恐龙快跑", rule, session, skillOutcome{
		Score:   game.Score,
		Seconds: int(min(int64(game.Ticks/dino.TicksPerSecond), elapsed)),
		Detail: dinoDetail{
			Ticks:       game.Ticks,
			Jumps:       game.Jumps,
			Over:        game.Over,
			PeakPresses: game.PeakPresses,
		},
		Cheat: cheat,
	})
	if result == nil {
		return
	}
	common.ApiSuccess(c, result)
}
