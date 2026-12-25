package controller

import (
	"encoding/json"
	"io"
	"net/http"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/middleware"
	"github.com/QuantumNous/new-api/pkg/pegball"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
)

const gamePegball = "pegball"

func init() {
	registerGame(&gameDefinition{
		Key:  gamePegball,
		Kind: operation_setting.GameKindSkill,
		Info: func(ctx *gameContext) (gin.H, error) {
			return skillInfo(ctx, gamePegball, ctx.Setting.Pegball)
		},
		Routes: func(group *gin.RouterGroup) {
			group.POST("/start", middleware.GamePlayRateLimit("pegball-start"), StartPegball)
			group.POST("/finish", middleware.GamePlayRateLimit("pegball-finish"), FinishPegball)
		},
	})
}

func StartPegball(c *gin.Context) {
	if !requireGameEnabled(c, gamePegball) {
		return
	}
	session := startSkillSession(c, gamePegball, nil)
	if session != nil {
		common.ApiSuccess(c, gin.H{"session_id": session.Id, "seed": uint32(session.Seed)})
	}
}

func FinishPegball(c *gin.Context) {
	if !requireGameEnabled(c, gamePegball) {
		return
	}
	var req struct {
		SessionId int             `json:"session_id"`
		Score     json.RawMessage `json:"score"`
		Angles    []*int          `json:"angles"` // null is not the valid vertical shot (0).
	}
	body, err := io.ReadAll(http.MaxBytesReader(c.Writer, c.Request.Body, 4<<10))
	if err != nil || common.Unmarshal(body, &req) != nil ||
		req.SessionId <= 0 || len(req.Angles) == 0 || len(req.Angles) > pegball.MaxShots {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	angles := make([]int, len(req.Angles))
	for i, angle := range req.Angles {
		if angle == nil || *angle < -pegball.MaxAngle || *angle > pegball.MaxAngle {
			common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
			return
		}
		angles[i] = *angle
	}
	rule := operation_setting.GetGameSetting().Pegball
	session := loadSkillSession(c, gamePegball, rule, req.SessionId)
	if session == nil {
		return
	}

	// Unix timestamps can undercount a flight by a fraction of a second,
	// never by a whole second. Capture elapsed time before replaying.
	elapsed := common.GetTimestamp() - session.CreatedAt
	game, err := pegball.Replay(uint32(session.Seed), angles)
	if err != nil || int64(game.Ticks/pegball.TicksPerSecond) > elapsed {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	// Angle-only recordings are valid. If a score was supplied it must be
	// an integer matching the server, including for zero-score recordings.
	if len(req.Score) != 0 {
		var claimed *int
		if common.Unmarshal(req.Score, &claimed) != nil || claimed == nil || *claimed != game.Score {
			common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
			return
		}
	}

	// Credit flight time and up to two seconds of aiming per shot.
	seconds := game.Ticks/pegball.TicksPerSecond + 2*game.Shots
	result := settleSkillSession(c, "星轨弹珠台", rule, session, skillOutcome{
		Score: game.Score, Seconds: min(int(elapsed), seconds),
		Detail: gin.H{
			"shots": game.Shots, "balls": game.Balls, "caught": game.Caught,
			"cleared": game.Cleared, "oranges": game.Oranges, "over": game.Over,
		},
	})
	if result != nil {
		common.ApiSuccess(c, result)
	}
}
