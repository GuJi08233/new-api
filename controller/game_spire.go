package controller

import (
	"encoding/json"
	"io"
	"net/http"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/middleware"
	"github.com/QuantumNous/new-api/pkg/spire"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
)

const (
	gameSpire           = "spire"
	spireFinishMaxBytes = 40*spire.MaxActions + 1024
)

func init() {
	registerGame(&gameDefinition{
		Key:  gameSpire,
		Kind: operation_setting.GameKindSkill,
		Info: func(ctx *gameContext) (gin.H, error) {
			return skillInfo(ctx, gameSpire, ctx.Setting.Spire)
		},
		Routes: func(group *gin.RouterGroup) {
			group.POST("/start", middleware.GamePlayRateLimit("spire-start"), StartSpire)
			group.POST("/finish", middleware.GamePlayRateLimit("spire-finish"), FinishSpire)
		},
	})
}

func StartSpire(c *gin.Context) {
	if !requireGameEnabled(c, gameSpire) {
		return
	}
	session := startSkillSession(c, gameSpire, nil)
	if session != nil {
		common.ApiSuccess(c, gin.H{"session_id": session.Id, "seed": uint32(session.Seed), "max_actions_per_second": spire.MaxActionsPerSecond})
	}
}

// Only a session ID and decisions are accepted. In particular, never allow a
// client-supplied seed, victory flag or score to enter settlement.
func FinishSpire(c *gin.Context) {
	if !requireGameEnabled(c, gameSpire) {
		return
	}
	body, err := io.ReadAll(http.MaxBytesReader(c.Writer, c.Request.Body, spireFinishMaxBytes))
	var fields map[string]json.RawMessage
	var id int
	if err != nil || common.Unmarshal(body, &fields) != nil || len(fields) != 2 ||
		common.Unmarshal(fields["session_id"], &id) != nil || id <= 0 || fields["actions"] == nil {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	rule := operation_setting.GetGameSetting().Spire
	session := loadSkillSession(c, gameSpire, rule, id)
	if session == nil {
		return
	}
	elapsed := max(int64(0), common.GetTimestamp()-session.CreatedAt)
	// One second of slack for the server's whole-second timestamps.
	allowed := min(spire.MaxActions, (elapsed+1)*spire.MaxActionsPerSecond)
	var raw []map[string]json.RawMessage
	if common.Unmarshal(fields["actions"], &raw) != nil || len(raw) == 0 || int64(len(raw)) > allowed {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	actions := make([]spire.Action, len(raw))
	for i, fields := range raw {
		a := &actions[i]
		if common.Unmarshal(fields["type"], &a.Type) != nil {
			common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
			return
		}
		// Null and omitted indices must never turn into a play of card zero.
		if len(fields) != 1 && (len(fields) != 2 || common.Unmarshal(fields["index"], &a.Index) != nil || a.Index == nil) {
			common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
			return
		}
	}
	g, err := spire.Replay(uint32(session.Seed), actions)
	if err != nil {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	result := settleSkillSession(c, "秘境尖塔", rule, session, skillOutcome{
		Score: g.Score,
		// Empty turns cannot bank play time toward a future reward.
		Seconds: int(min(elapsed, int64(g.Plays)*5)),
		Detail: gin.H{"won": g.Phase == "won", "floor": g.Floor, "cleared": g.Cleared, "hp": g.HP,
			"relics": g.Relics, "moves": g.Moves, "plays": g.Plays},
	})
	if result != nil {
		common.ApiSuccess(c, result)
	}
}
