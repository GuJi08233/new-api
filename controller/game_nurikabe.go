package controller

import (
	"encoding/json"
	"io"
	"net/http"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/middleware"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/nurikabe"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
)

const (
	gameNurikabe                 = "nurikabe"
	nurikabeCellsPerSecond       = 4
	nurikabeSecondsPerCellCredit = 5
)

func init() {
	registerGame(&gameDefinition{
		Key:  gameNurikabe,
		Kind: operation_setting.GameKindSkill,
		Info: func(ctx *gameContext) (gin.H, error) {
			return skillInfo(ctx, gameNurikabe, ctx.Setting.Nurikabe)
		},
		Routes: func(group *gin.RouterGroup) {
			group.GET("/state", middleware.GamePollRateLimit("nurikabe-state"), GetNurikabeState)
			group.POST("/start", middleware.GamePlayRateLimit("nurikabe-start"), StartNurikabe)
			group.POST("/finish", middleware.GamePlayRateLimit("nurikabe-finish"), FinishNurikabe)
		},
	})
}

// nurikabeView is the only representation sent to a browser. The private
// generated island/sea grid is intentionally absent from this allowlist.
func nurikabeView(id int, puzzle nurikabe.Puzzle) gin.H {
	return gin.H{
		"session_id": id,
		"difficulty": puzzle.Difficulty,
		"size":       puzzle.Size,
		"clues":      puzzle.Clues,
	}
}

func decodeNurikabeFields(c *gin.Context) (map[string]json.RawMessage, error) {
	body, err := io.ReadAll(http.MaxBytesReader(c.Writer, c.Request.Body, gameRequestMaxBytes))
	if err != nil {
		return nil, err
	}
	var fields map[string]json.RawMessage
	if err := common.Unmarshal(body, &fields); err != nil || fields == nil {
		return nil, err
	}
	return fields, nil
}

func hasOnlyNurikabeFields(fields map[string]json.RawMessage, names ...string) bool {
	if len(fields) != len(names) {
		return false
	}
	want := make(map[string]struct{}, len(names))
	for _, name := range names {
		want[name] = struct{}{}
	}
	for name := range fields {
		if _, ok := want[name]; !ok {
			return false
		}
	}
	return true
}

func GetNurikabeState(c *gin.Context) {
	if !requireGameEnabled(c, gameNurikabe) {
		return
	}
	c.Header("Cache-Control", "no-store")
	session, err := model.GetPlayingGameSession(c.GetInt("id"), gameNurikabe)
	if err != nil {
		common.ApiErrorI18n(c, i18n.MsgGamePlayFailed)
		return
	}
	if session == nil || common.GetTimestamp()-session.CreatedAt > skillSessionTTL {
		common.ApiSuccess(c, gin.H{"session": nil})
		return
	}
	var puzzle nurikabe.Puzzle
	if err := common.UnmarshalJsonStr(session.State, &puzzle); err != nil || !puzzle.Valid() {
		common.ApiErrorI18n(c, i18n.MsgGamePlayFailed)
		return
	}
	common.ApiSuccess(c, gin.H{"session": nurikabeView(session.Id, puzzle)})
}

func StartNurikabe(c *gin.Context) {
	if !requireGameEnabled(c, gameNurikabe) {
		return
	}
	fields, err := decodeNurikabeFields(c)
	var difficulty int
	if err != nil || !hasOnlyNurikabeFields(fields, "difficulty") || common.Unmarshal(fields["difficulty"], &difficulty) != nil || nurikabe.Size(difficulty) == 0 {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	var puzzle nurikabe.Puzzle
	session := startSkillSession(c, gameNurikabe, func(seed uint32) (string, error) {
		var err error
		puzzle, _, err = nurikabe.Generate(difficulty, seed)
		if err != nil {
			return "", err
		}
		state, err := common.Marshal(puzzle)
		return string(state), err
	})
	if session == nil {
		return
	}
	c.Header("Cache-Control", "no-store")
	common.ApiSuccess(c, nurikabeView(session.Id, puzzle))
}

type nurikabeFinishRequest struct {
	SessionID  int     `json:"session_id"`
	Difficulty int     `json:"difficulty"`
	Cells      []*bool `json:"cells"`
}

func FinishNurikabe(c *gin.Context) {
	if !requireGameEnabled(c, gameNurikabe) {
		return
	}
	fields, err := decodeNurikabeFields(c)
	var req nurikabeFinishRequest
	if err != nil || !hasOnlyNurikabeFields(fields, "session_id", "difficulty", "cells") ||
		common.Unmarshal(fields["session_id"], &req.SessionID) != nil ||
		common.Unmarshal(fields["difficulty"], &req.Difficulty) != nil ||
		common.Unmarshal(fields["cells"], &req.Cells) != nil || req.SessionID <= 0 {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	rule := operation_setting.GetGameSetting().Nurikabe
	session := loadSkillSession(c, gameNurikabe, rule, req.SessionID)
	if session == nil {
		return
	}
	var puzzle nurikabe.Puzzle
	if err := common.UnmarshalJsonStr(session.State, &puzzle); err != nil || !puzzle.Valid() {
		common.ApiErrorI18n(c, i18n.MsgGamePlayFailed)
		return
	}
	if req.Difficulty != puzzle.Difficulty || len(req.Cells) != puzzle.Size*puzzle.Size {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	cells := make([]bool, len(req.Cells))
	for i, cell := range req.Cells {
		if cell == nil {
			common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
			return
		}
		cells[i] = *cell
	}
	elapsed := common.GetTimestamp() - session.CreatedAt
	if elapsed < 0 || elapsed*int64(nurikabeCellsPerSecond) < int64(len(cells)) || !nurikabe.Verify(puzzle, cells) {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	white := 0
	for _, cell := range cells {
		if cell {
			white++
		}
	}
	result := settleSkillSession(c, "海岛谜题", rule, session, skillOutcome{
		Score:   puzzle.Difficulty,
		Seconds: int(min(elapsed, int64(len(cells)*nurikabeSecondsPerCellCredit))),
		Detail:  gin.H{"difficulty": puzzle.Difficulty, "size": puzzle.Size, "white": white, "won": true},
	})
	if result != nil {
		common.ApiSuccess(c, result)
	}
}
