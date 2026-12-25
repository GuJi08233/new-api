package controller

import (
	"net/http"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/middleware"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/kenken"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
)

const (
	gameKenKen           = "kenken"
	kenKenFinishMaxBytes = 4 << 10
	kenKenSecondsPerCell = 20
)

func init() {
	registerGame(&gameDefinition{
		Key:  gameKenKen,
		Kind: operation_setting.GameKindSkill,
		Info: func(ctx *gameContext) (gin.H, error) {
			info, err := skillInfo(ctx, gameKenKen, ctx.Setting.KenKen)
			if err != nil {
				return nil, err
			}
			info["levels"] = kenken.Levels
			return info, nil
		},
		Routes: func(group *gin.RouterGroup) {
			group.GET("/state", middleware.GamePollRateLimit("kenken-state"), GetKenKenState)
			group.POST("/start", middleware.GamePlayRateLimit("kenken-start"), StartKenKen)
			group.POST("/finish", middleware.GamePlayRateLimit("kenken-finish"), FinishKenKen)
			group.POST("/abandon", middleware.GamePlayRateLimit("kenken-abandon"), AbandonKenKen)
		},
	})
}

// 开局和恢复只公开算笼。种子可重建答案，同样不能下发。
func kenKenView(session *model.GameSession, puzzle *kenken.Puzzle) gin.H {
	// Keep the wire format independent of any future solver fields.
	cages := make([]gin.H, len(puzzle.Cages))
	for i, cage := range puzzle.Cages {
		cages[i] = gin.H{"cells": cage.Cells, "op": cage.Op, "target": cage.Target}
	}
	return gin.H{
		"session_id": session.Id,
		"difficulty": puzzle.Difficulty,
		"size":       puzzle.Size,
		"cages":      cages,
		"started_at": session.CreatedAt,
		"elapsed":    max(int64(0), common.GetTimestamp()-session.CreatedAt),
	}
}

func StartKenKen(c *gin.Context) {
	if !requireGameEnabled(c, gameKenKen) {
		return
	}
	var req struct {
		Difficulty int `json:"difficulty"`
	}
	if decodeGameRequest(c, &req) != nil || req.Difficulty < 1 || req.Difficulty > len(kenken.Levels) {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	var puzzle *kenken.Puzzle
	session := startSkillSession(c, gameKenKen, func(seed uint32) (string, error) {
		var err error
		puzzle, err = kenken.Generate(req.Difficulty, seed)
		if err != nil {
			return "", err
		}
		// 固化这局的题面，出题规则更新也不影响进行中的游戏。
		state, err := common.Marshal(puzzle)
		return string(state), err
	})
	if session != nil {
		common.ApiSuccess(c, kenKenView(session, puzzle))
	}
}

func GetKenKenState(c *gin.Context) {
	if !requireGameEnabled(c, gameKenKen) {
		return
	}
	session, err := model.GetPlayingGameSession(c.GetInt("id"), gameKenKen)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	if session == nil || common.GetTimestamp()-session.CreatedAt > skillSessionTTL {
		common.ApiSuccess(c, gin.H{"session": nil})
		return
	}
	if puzzle := kenKenSessionPuzzle(c, session); puzzle != nil {
		common.ApiSuccess(c, gin.H{"session": kenKenView(session, puzzle)})
	}
}

func kenKenSessionPuzzle(c *gin.Context, session *model.GameSession) *kenken.Puzzle {
	var p kenken.Puzzle
	if common.UnmarshalJsonStr(session.State, &p) != nil ||
		p.Difficulty < 1 || p.Difficulty > len(kenken.Levels) ||
		p.Size != kenken.Levels[p.Difficulty-1].Size || !p.ValidLayout() {
		common.ApiErrorI18n(c, i18n.MsgGamePlayFailed)
		return nil
	}
	return &p
}

func FinishKenKen(c *gin.Context) {
	settleKenKen(c, true)
}

func AbandonKenKen(c *gin.Context) {
	settleKenKen(c, false)
}

func settleKenKen(c *gin.Context, solved bool) {
	if !requireGameEnabled(c, gameKenKen) {
		return
	}
	var req struct {
		SessionID int   `json:"session_id"`
		Grid      []int `json:"grid"`
	}
	if common.DecodeJson(http.MaxBytesReader(c.Writer, c.Request.Body, kenKenFinishMaxBytes), &req) != nil || req.SessionID <= 0 {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	rule := operation_setting.GetGameSetting().KenKen
	session := loadSkillSession(c, gameKenKen, rule, req.SessionID)
	if session == nil {
		return
	}
	p := kenKenSessionPuzzle(c, session)
	if p == nil {
		return
	}
	outcome := skillOutcome{Detail: gin.H{"difficulty": p.Difficulty, "solved": solved}}
	if solved {
		// 每秒最多填两格。服务端按每格最多 20 秒计入当日累计时长，放弃不计时。
		elapsed := common.GetTimestamp() - session.CreatedAt
		cells := p.Size * p.Size
		if elapsed < int64((cells+1)/2) || !kenken.Verify(p, req.Grid) {
			common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
			return
		}
		outcome.Score = p.Difficulty
		outcome.Seconds = int(min(elapsed, int64(cells*kenKenSecondsPerCell)))
	}
	if result := settleSkillSession(c, "算独", rule, session, outcome); result != nil {
		common.ApiSuccess(c, result)
	}
}
