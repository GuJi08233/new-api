package controller

import (
	"bytes"
	"encoding/json"
	"io"
	"net/http"
	"strconv"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/middleware"
	"github.com/QuantumNous/new-api/pkg/pyramid"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
)

const (
	gamePyramid           = "pyramid"
	pyramidSecondsPerCard = 10
)

func init() {
	registerGame(&gameDefinition{
		Key:  gamePyramid,
		Kind: operation_setting.GameKindSkill,
		Info: func(ctx *gameContext) (gin.H, error) {
			return skillInfo(ctx, gamePyramid, ctx.Setting.Pyramid)
		},
		Routes: func(group *gin.RouterGroup) {
			group.POST("/start", middleware.GamePlayRateLimit("pyramid-start"), StartPyramid)
			group.POST("/finish", middleware.GamePlayRateLimit("pyramid-finish"), FinishPyramid)
		},
	})
}

// Even three stock passes, two recycles and 52 separate removals fit in
// the standard request limit. Read the full body to reject trailing data.
func pyramidRequest(c *gin.Context) map[string]json.RawMessage {
	body, err := io.ReadAll(http.MaxBytesReader(c.Writer, c.Request.Body, gameRequestMaxBytes))
	if err != nil {
		return nil
	}
	return pyramidFields(body)
}

// All protocol keys are simple names without colons. Discount each raw value
// (including nested actions) to catch duplicate keys collapsed by map decoding.
func pyramidFields(body []byte) map[string]json.RawMessage {
	var fields map[string]json.RawMessage
	if common.Unmarshal(body, &fields) != nil {
		return nil
	}
	separators := bytes.Count(body, []byte(":"))
	for _, value := range fields {
		separators -= bytes.Count(value, []byte(":"))
	}
	if separators != len(fields) {
		return nil
	}
	return fields
}

func StartPyramid(c *gin.Context) {
	if !requireGameEnabled(c, gamePyramid) {
		return
	}
	fields := pyramidRequest(c)
	var difficulty int
	if len(fields) != 1 || common.Unmarshal(fields["difficulty"], &difficulty) != nil {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	level, ok := pyramid.LevelOf(difficulty)
	if !ok {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	session := startSkillSession(c, gamePyramid, func(uint32) (string, error) {
		return strconv.Itoa(difficulty), nil
	})
	if session != nil {
		common.ApiSuccess(c, gin.H{
			"session_id":             session.Id,
			"seed":                   uint32(session.Seed),
			"difficulty":             difficulty,
			"layers":                 level.Layers,
			"pyramid_cards":          level.PyramidCards,
			"max_recycles":           level.MaxRecycles,
			"max_actions":            pyramid.MaxActions,
			"max_actions_per_second": pyramid.MaxActionsPerSecond,
		})
	}
}

func parsePyramidActions(data json.RawMessage) ([]pyramid.Action, error) {
	var raw []json.RawMessage
	if common.Unmarshal(data, &raw) != nil || len(raw) == 0 || len(raw) > pyramid.MaxActions {
		return nil, pyramid.ErrInvalidReplay
	}
	actions := make([]pyramid.Action, len(raw))
	for i, item := range raw {
		fields := pyramidFields(item)
		if common.Unmarshal(fields["type"], &actions[i].Type) != nil {
			return nil, pyramid.ErrInvalidReplay
		}
		switch actions[i].Type {
		case "draw", "recycle":
			if len(fields) != 1 {
				return nil, pyramid.ErrInvalidReplay
			}
		case "remove_king":
			if len(fields) != 2 || common.GetJsonType(fields["a"]) != "number" || common.Unmarshal(fields["a"], &actions[i].A) != nil {
				return nil, pyramid.ErrInvalidReplay
			}
		case "pair":
			if len(fields) != 3 || common.GetJsonType(fields["a"]) != "number" || common.GetJsonType(fields["b"]) != "number" ||
				common.Unmarshal(fields["a"], &actions[i].A) != nil || common.Unmarshal(fields["b"], &actions[i].B) != nil {
				return nil, pyramid.ErrInvalidReplay
			}
		default:
			return nil, pyramid.ErrInvalidReplay
		}
	}
	return actions, nil
}

func FinishPyramid(c *gin.Context) {
	if !requireGameEnabled(c, gamePyramid) {
		return
	}
	fields := pyramidRequest(c)
	var id int
	if len(fields) != 2 || common.Unmarshal(fields["session_id"], &id) != nil || id <= 0 || fields["actions"] == nil {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	actions, err := parsePyramidActions(fields["actions"])
	if err != nil {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	rule := operation_setting.GetGameSetting().Pyramid
	session := loadSkillSession(c, gamePyramid, rule, id)
	if session == nil {
		return
	}
	elapsed := max(int64(0), common.GetTimestamp()-session.CreatedAt)
	allowed := min(pyramid.MaxActions, (elapsed+1)*pyramid.MaxActionsPerSecond)
	difficulty, err := strconv.Atoi(session.State)
	if err != nil || int64(len(actions)) > allowed {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	game, err := pyramid.Replay(uint32(session.Seed), difficulty, actions)
	if err != nil || !game.Won() {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	result := settleSkillSession(c, "金字塔纸牌", rule, session, skillOutcome{
		Score:   difficulty,
		Seconds: int(min(elapsed, int64(game.RewardMoves()*pyramidSecondsPerCard))),
		Detail: gin.H{
			"difficulty": difficulty,
			"won":        true,
			"moves":      game.Moves,
			"actions":    game.Actions,
			"draws":      game.Draws,
			"recycles":   game.Recycles,
			"removed":    game.Removed(),
		},
	})
	if result != nil {
		common.ApiSuccess(c, result)
	}
}
