package controller

import (
	"encoding/json"
	"errors"
	"io"
	"net/http"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/middleware"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/kakuro"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
)

const (
	gameKakuro              = "kakuro"
	kakuroMaxCellsPerSecond = 2
	kakuroSecondsPerCell    = 15
)

func init() {
	registerGame(&gameDefinition{
		Key:  gameKakuro,
		Kind: operation_setting.GameKindSkill,
		Info: func(ctx *gameContext) (gin.H, error) {
			info, err := skillInfo(ctx, gameKakuro, ctx.Setting.Kakuro)
			if err != nil {
				return nil, err
			}
			info["levels"] = kakuro.Levels
			return info, nil
		},
		Routes: func(group *gin.RouterGroup) {
			group.GET("/state", middleware.GamePollRateLimit("kakuro-state"), GetKakuroState)
			group.POST("/start", middleware.GamePlayRateLimit("kakuro-start"), StartKakuro)
			group.POST("/finish", middleware.GamePlayRateLimit("kakuro-finish"), FinishKakuro)
		},
	})
}

// kakuroView is the only wire representation of a round. Puzzle.Solution is
// intentionally never serialized, even if a future generator keeps one.
func kakuroView(session *model.GameSession, puzzle kakuro.Puzzle) gin.H {
	return gin.H{
		"session_id": session.Id,
		"difficulty": puzzle.Difficulty,
		"size":       puzzle.Size,
		"cells":      puzzle.Cells,
		"started_at": session.CreatedAt,
		"elapsed":    max(int64(0), common.GetTimestamp()-session.CreatedAt),
	}
}

func decodeKakuroRequest(c *gin.Context, target any) error {
	body, err := io.ReadAll(http.MaxBytesReader(c.Writer, c.Request.Body, gameRequestMaxBytes))
	if err != nil {
		return err
	}
	return common.Unmarshal(body, target)
}

func kakuroSessionPuzzle(c *gin.Context, session *model.GameSession) *kakuro.Puzzle {
	var puzzle kakuro.Puzzle
	if common.UnmarshalJsonStr(session.State, &puzzle) != nil || !puzzle.Valid() {
		common.ApiErrorI18n(c, i18n.MsgGamePlayFailed)
		return nil
	}
	return &puzzle
}

func StartKakuro(c *gin.Context) {
	if !requireGameEnabled(c, gameKakuro) {
		return
	}
	var req struct {
		Difficulty int `json:"difficulty"`
	}
	if decodeKakuroRequest(c, &req) != nil || kakuro.Size(req.Difficulty) == 0 {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	var puzzle *kakuro.Puzzle
	session := startSkillSession(c, gameKakuro, func(seed uint32) (string, error) {
		var err error
		puzzle, err = kakuro.Generate(req.Difficulty, seed)
		if err != nil {
			return "", err
		}
		state, err := common.Marshal(puzzle.Public())
		return string(state), err
	})
	if session != nil {
		c.Header("Cache-Control", "no-store")
		common.ApiSuccess(c, kakuroView(session, *puzzle))
	}
}

func GetKakuroState(c *gin.Context) {
	if !requireGameEnabled(c, gameKakuro) {
		return
	}
	c.Header("Cache-Control", "no-store")
	session, err := model.GetPlayingGameSession(c.GetInt("id"), gameKakuro)
	if err != nil {
		common.ApiErrorI18n(c, i18n.MsgGamePlayFailed)
		return
	}
	if session == nil || common.GetTimestamp()-session.CreatedAt > skillSessionTTL {
		common.ApiSuccess(c, gin.H{"session": nil})
		return
	}
	if puzzle := kakuroSessionPuzzle(c, session); puzzle != nil {
		common.ApiSuccess(c, gin.H{"session": kakuroView(session, *puzzle)})
	}
}

type kakuroFinishRequest struct {
	SessionID  int             `json:"session_id"`
	Difficulty int             `json:"difficulty"`
	Size       json.RawMessage `json:"size"`
	Cells      json.RawMessage `json:"cells"`
	Grid       []*int          `json:"grid"` // null must not become a structural zero.
}

func FinishKakuro(c *gin.Context) {
	if !requireGameEnabled(c, gameKakuro) {
		return
	}
	var req kakuroFinishRequest
	if decodeKakuroRequest(c, &req) != nil || req.SessionID <= 0 || req.Cells != nil {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	n := kakuro.Size(req.Difficulty)
	if n == 0 || len(req.Grid) != n*n {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	if req.Size != nil {
		var size int
		if common.Unmarshal(req.Size, &size) != nil || size != n {
			common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
			return
		}
	}
	grid := make([]int, len(req.Grid))
	for i, value := range req.Grid {
		if value == nil {
			common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
			return
		}
		grid[i] = *value
	}
	// loadSkillSession returns the previous receipt immediately for a finished
	// session. Here even a retry must solve the original public puzzle.
	session, err := model.GetUserGameSession(c.GetInt("id"), gameKakuro, req.SessionID)
	if errors.Is(err, model.ErrGameSessionNotFound) {
		common.ApiErrorI18n(c, i18n.MsgGameSessionNotFound)
		return
	}
	if err != nil {
		respondGameFinishRetry(c)
		return
	}
	elapsed := common.GetTimestamp() - session.CreatedAt
	if session.Status == model.GameSessionStatusPlaying && elapsed > skillSessionTTL {
		common.ApiErrorI18n(c, i18n.MsgGameSessionExpired)
		return
	}
	puzzle := kakuroSessionPuzzle(c, session)
	if puzzle == nil {
		return
	}
	if req.Difficulty != puzzle.Difficulty || !kakuro.Verify(*puzzle, grid) {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	rule := operation_setting.GetGameSetting().Kakuro
	if session.Status == model.GameSessionStatusFinished {
		respondSettledSkill(c, session, rule)
		return
	}
	white := len(puzzle.WhiteCells())
	if session.Status != model.GameSessionStatusPlaying || int64(white) > elapsed*kakuroMaxCellsPerSecond {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	result := settleSkillSession(c, "数和", rule, session, skillOutcome{
		Score:   puzzle.Difficulty,
		Seconds: int(min(elapsed, int64(white*kakuroSecondsPerCell))),
		Detail:  gin.H{"difficulty": puzzle.Difficulty, "cells": white, "won": true},
	})
	if result != nil {
		common.ApiSuccess(c, result)
	}
}
