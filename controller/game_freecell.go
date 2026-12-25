package controller

import (
	"encoding/json"
	"io"
	"net/http"
	"strconv"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/middleware"
	"github.com/QuantumNous/new-api/pkg/freecell"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
)

const gameFreeCell = "freecell"

func init() {
	registerGame(&gameDefinition{
		Key:  gameFreeCell,
		Kind: operation_setting.GameKindSkill,
		Info: func(ctx *gameContext) (gin.H, error) {
			return skillInfo(ctx, gameFreeCell, ctx.Setting.FreeCell)
		},
		Routes: func(group *gin.RouterGroup) {
			group.POST("/start", middleware.GamePlayRateLimit("freecell-start"), StartFreeCell)
			group.POST("/finish", middleware.GamePlayRateLimit("freecell-finish"), FinishFreeCell)
		},
	})
}

// Read the entire bounded body so a second JSON value or trailing data
// cannot be silently ignored when opening or settling a session.
func freeCellRequest(c *gin.Context) map[string]json.RawMessage {
	body, err := io.ReadAll(http.MaxBytesReader(c.Writer, c.Request.Body, gameRequestMaxBytes))
	var fields map[string]json.RawMessage
	if err != nil || common.Unmarshal(body, &fields) != nil {
		return nil
	}
	return fields
}

func StartFreeCell(c *gin.Context) {
	if !requireGameEnabled(c, gameFreeCell) {
		return
	}
	fields := freeCellRequest(c)
	var level int
	if len(fields) != 1 || common.Unmarshal(fields["difficulty"], &level) != nil ||
		(level != freecell.Casual && level != freecell.Classic) {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	session := startSkillSession(c, gameFreeCell, func(uint32) (string, error) {
		return strconv.Itoa(level), nil
	})
	if session != nil {
		common.ApiSuccess(c, gin.H{"session_id": session.Id, "seed": uint32(session.Seed), "difficulty": level})
	}
}

func FinishFreeCell(c *gin.Context) {
	if !requireGameEnabled(c, gameFreeCell) {
		return
	}
	// The only evidence supplied by the client is the action log. Reject
	// additional fields, including any substitute seed, score or difficulty.
	fields := freeCellRequest(c)
	var id int
	var actions string
	if len(fields) != 2 ||
		common.Unmarshal(fields["session_id"], &id) != nil || id <= 0 ||
		common.Unmarshal(fields["actions"], &actions) != nil || actions == "" {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	rule := operation_setting.GetGameSetting().FreeCell
	session := loadSkillSession(c, gameFreeCell, rule, id)
	if session == nil {
		return
	}
	elapsed := max(int64(0), common.GetTimestamp()-session.CreatedAt)
	// Allow one second for timestamp rounding. Undo consumes an action, but
	// does not increase the play time credited toward a reward.
	allowed := min(freecell.MaxActions, (elapsed+1)*freecell.MaxActionsPerSecond)
	level, err := strconv.Atoi(session.State)
	if err != nil || int64(len(actions)) > allowed*3 {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	game, err := freecell.Replay(uint32(session.Seed), level, actions)
	if err != nil || int64(game.Actions) > allowed || !game.Won() {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	result := settleSkillSession(c, "空当接龙", rule, session, skillOutcome{
		Score:   level,
		Seconds: int(min(elapsed, int64(game.RewardMoves())*5)),
		Detail:  gin.H{"difficulty": level, "moves": game.Moves(), "won": true},
	})
	if result != nil {
		common.ApiSuccess(c, result)
	}
}
