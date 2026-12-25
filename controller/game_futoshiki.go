package controller

import (
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/middleware"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/futoshiki"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
)

const (
	gameFutoshiki              = "futoshiki"
	futoshikiMaxCellsPerSecond = 2
	futoshikiSecondsPerCell    = 15
)

func init() {
	registerGame(&gameDefinition{
		Key:  gameFutoshiki,
		Kind: operation_setting.GameKindSkill,
		Info: func(ctx *gameContext) (gin.H, error) {
			info, err := skillInfo(ctx, gameFutoshiki, ctx.Setting.Futoshiki)
			if err != nil {
				return nil, err
			}
			info["levels"] = futoshiki.Levels
			return info, nil
		},
		Routes: func(group *gin.RouterGroup) {
			group.GET("/state", middleware.GamePollRateLimit("futoshiki-state"), GetFutoshikiState)
			group.POST("/start", middleware.GamePlayRateLimit("futoshiki-start"), StartFutoshiki)
			group.POST("/finish", middleware.GamePlayRateLimit("futoshiki-finish"), FinishFutoshiki)
		},
	})
}

// GameSession.CreatedAt has second precision. Keep the subsecond start on
// the server so crossing a wall-clock second never earns a whole second.
type futoshikiState struct {
	futoshiki.Puzzle
	StartedAtNS int64 `json:"started_at_ns"`
}

func (s futoshikiState) elapsed(session *model.GameSession) time.Duration {
	start := time.Unix(0, s.StartedAtNS)
	// Older rounds have only CreatedAt. Creation can also cross a second
	// between preparing the state and inserting it into the database.
	if start.Unix() != session.CreatedAt {
		start = time.Unix(session.CreatedAt, 0)
	}
	return time.Since(start)
}

// Only the public clues and session metadata cross the wire, including on resume.
func futoshikiView(session *model.GameSession, puzzle futoshiki.Puzzle, elapsed time.Duration) gin.H {
	return gin.H{
		"session_id":   session.Id,
		"difficulty":   puzzle.Difficulty,
		"size":         puzzle.Size,
		"givens":       puzzle.Givens,
		"inequalities": puzzle.Inequalities,
		"started_at":   session.CreatedAt,
		"elapsed":      max(0, int64(elapsed/time.Second)),
	}
}

func decodeFutoshikiRequest(c *gin.Context, target any) error {
	body, err := io.ReadAll(http.MaxBytesReader(c.Writer, c.Request.Body, gameRequestMaxBytes))
	if err != nil {
		return err
	}
	return common.Unmarshal(body, target)
}

// Reject repeated fields (including case variants). Decoding a second grid
// into the same slice can otherwise leave old digits in place of JSON nulls.
type futoshikiField[T any] struct {
	value   T
	present bool
}

func (f *futoshikiField[T]) UnmarshalJSON(data []byte) error {
	if f.present || common.GetJsonType(data) == "null" {
		return errors.New("invalid futoshiki field")
	}
	f.present = true
	return common.Unmarshal(data, &f.value)
}

func loadFutoshikiState(c *gin.Context, session *model.GameSession) *futoshikiState {
	var state futoshikiState
	if common.UnmarshalJsonStr(session.State, &state) != nil || !state.Valid() {
		common.ApiErrorI18n(c, i18n.MsgGamePlayFailed)
		return nil
	}
	return &state
}

func StartFutoshiki(c *gin.Context) {
	if !requireGameEnabled(c, gameFutoshiki) {
		return
	}
	var req struct {
		Difficulty futoshikiField[int] `json:"difficulty"`
	}
	if decodeFutoshikiRequest(c, &req) != nil || futoshiki.Size(req.Difficulty.value) == 0 {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	var state futoshikiState
	session := startSkillSession(c, gameFutoshiki, func(seed uint32) (string, error) {
		puzzle, _, err := futoshiki.Generate(req.Difficulty.value, seed)
		if err != nil {
			return "", err
		}
		state = futoshikiState{Puzzle: puzzle, StartedAtNS: time.Now().UnixNano()}
		data, err := common.Marshal(state)
		return string(data), err
	})
	if session != nil {
		c.Header("Cache-Control", "no-store")
		common.ApiSuccess(c, futoshikiView(session, state.Puzzle, state.elapsed(session)))
	}
}

func GetFutoshikiState(c *gin.Context) {
	if !requireGameEnabled(c, gameFutoshiki) {
		return
	}
	c.Header("Cache-Control", "no-store")
	session, err := model.GetPlayingGameSession(c.GetInt("id"), gameFutoshiki)
	if err != nil {
		common.ApiErrorI18n(c, i18n.MsgGamePlayFailed)
		return
	}
	if session == nil {
		common.ApiSuccess(c, gin.H{"session": nil})
		return
	}
	state := loadFutoshikiState(c, session)
	if state == nil {
		return
	}
	elapsed := state.elapsed(session)
	if elapsed > skillSessionTTL*time.Second {
		common.ApiSuccess(c, gin.H{"session": nil})
		return
	}
	common.ApiSuccess(c, gin.H{"session": futoshikiView(session, state.Puzzle, elapsed)})
}

type futoshikiFinishRequest struct {
	SessionID    futoshikiField[int]   `json:"session_id"`
	Difficulty   futoshikiField[int]   `json:"difficulty"`
	Size         futoshikiField[int]   `json:"size"`
	Givens       json.RawMessage       `json:"givens"`
	Inequalities json.RawMessage       `json:"inequalities"`
	Grid         futoshikiField[[]int] `json:"grid"`
}

func FinishFutoshiki(c *gin.Context) {
	if !requireGameEnabled(c, gameFutoshiki) {
		return
	}
	var req futoshikiFinishRequest
	if decodeFutoshikiRequest(c, &req) != nil || req.SessionID.value <= 0 || req.Givens != nil || req.Inequalities != nil {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	n := futoshiki.Size(req.Difficulty.value)
	if n == 0 || len(req.Grid.value) != n*n || (req.Size.present && req.Size.value != n) {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	// loadSkillSession returns the previous receipt immediately for a finished
	// session. Here even a retry must solve the original public puzzle.
	session, err := model.GetUserGameSession(c.GetInt("id"), gameFutoshiki, req.SessionID.value)
	if errors.Is(err, model.ErrGameSessionNotFound) {
		common.ApiErrorI18n(c, i18n.MsgGameSessionNotFound)
		return
	}
	if err != nil {
		respondGameFinishRetry(c)
		return
	}
	state := loadFutoshikiState(c, session)
	if state == nil {
		return
	}
	elapsed := state.elapsed(session)
	if session.Status == model.GameSessionStatusPlaying && elapsed > skillSessionTTL*time.Second {
		common.ApiErrorI18n(c, i18n.MsgGameSessionExpired)
		return
	}
	puzzle := state.Puzzle
	if req.Difficulty.value != puzzle.Difficulty || !futoshiki.Verify(puzzle, req.Grid.value) {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	rule := operation_setting.GetGameSetting().Futoshiki
	if session.Status == model.GameSessionStatusFinished {
		respondSettledSkill(c, session, rule)
		return
	}
	cells := 0
	for _, digit := range puzzle.Givens {
		if digit == 0 {
			cells++
		}
	}
	seconds := int(elapsed / time.Second)
	if session.Status != model.GameSessionStatusPlaying || seconds*futoshikiMaxCellsPerSecond < cells {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	result := settleSkillSession(c, "不等号数独", rule, session, skillOutcome{
		Score:   puzzle.Difficulty,
		Seconds: min(seconds, cells*futoshikiSecondsPerCell),
		Detail:  gin.H{"difficulty": puzzle.Difficulty, "cells": cells, "won": true},
	})
	if result != nil {
		common.ApiSuccess(c, result)
	}
}
