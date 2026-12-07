package controller

import (
	"fmt"
	"net/http"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/middleware"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/klotski"
	"github.com/QuantumNous/new-api/setting/operation_setting"

	"github.com/gin-gonic/gin"
)

const gameKlotski = "klotski"

const (
	// klotskiClockSlackSeconds 容忍开局时间取整到秒以及请求往返带来的误差。
	klotskiClockSlackSeconds = 2
	// klotskiFinishMaxBytes 限制结算请求体：最多 klotski.MaxMoves 步(每步 2 字符)。
	klotskiFinishMaxBytes = 32 << 10
	// klotskiSecondsPerMove 是每一步最多算作多少秒游戏时长：防止开局后挂机混时长。
	klotskiSecondsPerMove = 5
)

func init() {
	registerGame(&gameDefinition{
		Key:  gameKlotski,
		Kind: operation_setting.GameKindSkill,
		Info: func(ctx *gameContext) (gin.H, error) {
			info, err := skillInfo(ctx, gameKlotski, ctx.Setting.Klotski)
			if err != nil {
				return nil, err
			}
			info["levels"] = klotski.Levels
			info["max_moves"] = klotski.MaxMoves
			info["max_moves_per_second"] = klotski.MaxMovesPerSecond
			return info, nil
		},
		Routes: func(group *gin.RouterGroup) {
			group.GET("/state", GetKlotskiState)
			group.POST("/start", middleware.GamePlayRateLimit("klotski-start"), StartKlotski)
			group.POST("/finish", middleware.GamePlayRateLimit("klotski-finish"), FinishKlotski)
		},
	})
}

type klotskiStartRequest struct {
	Difficulty int `json:"difficulty"`
}

type klotskiFinishRequest struct {
	SessionId int    `json:"session_id"`
	Moves     string `json:"moves"`
}

type klotskiDetail struct {
	Difficulty int    `json:"difficulty"`
	Formation  string `json:"formation"`
	Moves      int    `json:"moves"`
	Par        int    `json:"par"`
}

func klotskiView(session *model.GameSession, game *klotski.Game) gin.H {
	return gin.H{
		"session_id": session.Id,
		"difficulty": game.Difficulty,
		"formation":  game.Formation,
		"par":        game.Par,
		"pieces":     game.Pieces,
		"started_at": session.CreatedAt,
		"elapsed":    max(int64(0), common.GetTimestamp()-session.CreatedAt),
	}
}

// StartKlotski 开一局三国华容道：按难度生成经典名阵，保存开局状态并下发给浏览器。
func StartKlotski(c *gin.Context) {
	if !requireGameEnabled(c, gameKlotski) {
		return
	}
	var req klotskiStartRequest
	if err := decodeGameRequest(c, &req); err != nil {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	if _, ok := klotski.LevelOf(req.Difficulty); !ok {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	var game *klotski.Game
	session := startSkillSession(c, gameKlotski, func(seed uint32) (string, error) {
		var err error
		if game, err = klotski.New(req.Difficulty, uint64(seed)); err != nil {
			return "", err
		}
		state, err := common.Marshal(game)
		return string(state), err
	})
	if session == nil {
		return
	}
	common.ApiSuccess(c, klotskiView(session, game))
}

// FinishKlotski 结算一局三国华容道。服务端从开局阵型确定性重放浏览器上传的步骤串，
// 校验每一步合法性、步数速率上限及曹操是否抵达底部出口 (1,3)；通关按难度结算。
func FinishKlotski(c *gin.Context) {
	rule := operation_setting.GetGameSetting().Klotski
	if !requireGameEnabled(c, gameKlotski) {
		return
	}
	var req klotskiFinishRequest
	if err := common.DecodeJson(http.MaxBytesReader(c.Writer, c.Request.Body, klotskiFinishMaxBytes), &req); err != nil {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	session := loadSkillSession(c, gameKlotski, rule, req.SessionId)
	if session == nil {
		return
	}
	movesCount := klotski.MoveCount(req.Moves)
	if movesCount <= 0 {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	elapsed := max(int64(0), common.GetTimestamp()-session.CreatedAt)
	if int64(movesCount) > (elapsed+klotskiClockSlackSeconds)*klotski.MaxMovesPerSecond {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	var game klotski.Game
	if err := common.UnmarshalJsonStr(session.State, &game); err != nil {
		common.SysError(fmt.Sprintf("failed to decode klotski session %d: %v", session.Id, err))
		common.ApiErrorI18n(c, i18n.MsgGamePlayFailed)
		return
	}
	finalPieces, err := game.Replay(req.Moves)
	if err != nil || !klotski.Solved(finalPieces) {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	result := settleSkillSession(c, "华容道", rule, session, skillOutcome{
		Score:   game.Difficulty,
		Seconds: int(min(elapsed, int64(movesCount)*klotskiSecondsPerMove)),
		Detail: klotskiDetail{
			Difficulty: game.Difficulty,
			Formation:  game.Formation,
			Moves:      movesCount,
			Par:        game.Par,
		},
	})
	if result == nil {
		return
	}
	common.ApiSuccess(c, result)
}

// GetKlotskiState 返回玩家进行中的一局华容道开局状态；没有进行中的对局(或已过期)时 session 为 null。
func GetKlotskiState(c *gin.Context) {
	if !requireGameEnabled(c, gameKlotski) {
		return
	}
	session, err := model.GetPlayingGameSession(c.GetInt("id"), gameKlotski)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	if session == nil || common.GetTimestamp()-session.CreatedAt > skillSessionTTL {
		common.ApiSuccess(c, gin.H{"session": nil})
		return
	}
	var game klotski.Game
	if err := common.UnmarshalJsonStr(session.State, &game); err != nil {
		common.ApiError(c, err)
		return
	}
	common.ApiSuccess(c, gin.H{"session": klotskiView(session, &game)})
}
