package controller

import (
	"io"
	"net/http"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/middleware"
	"github.com/QuantumNous/new-api/pkg/towerdefense"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
)

const gameTowerDefense = "towerdefense"

func init() {
	registerGame(&gameDefinition{
		Key:  gameTowerDefense,
		Kind: operation_setting.GameKindSkill,
		Info: func(ctx *gameContext) (gin.H, error) {
			return skillInfo(ctx, gameTowerDefense, ctx.Setting.TowerDefense)
		},
		Routes: func(group *gin.RouterGroup) {
			group.POST("/start", middleware.GamePlayRateLimit("towerdefense-start"), StartTowerDefense)
			group.POST("/finish", middleware.GamePlayRateLimit("towerdefense-finish"), FinishTowerDefense)
		},
	})
}

func StartTowerDefense(c *gin.Context) {
	if !requireGameEnabled(c, gameTowerDefense) {
		return
	}
	session := startSkillSession(c, gameTowerDefense, nil)
	if session != nil {
		common.ApiSuccess(c, gin.H{"session_id": session.Id, "seed": uint32(session.Seed)})
	}
}

// A cell is omitted on call_wave, and kind is omitted except on build.
// Pointers conflate an omitted field with an explicit JSON null, which
// the browser rejects even on commands that don't use the field.
type towerDefenseField[T int | string] struct {
	value   T
	present bool
}

func (f *towerDefenseField[T]) UnmarshalJSON(data []byte) error {
	if common.GetJsonType(data) == "null" {
		return towerdefense.ErrReplay
	}
	f.present = true
	return common.Unmarshal(data, &f.value)
}

func FinishTowerDefense(c *gin.Context) {
	if !requireGameEnabled(c, gameTowerDefense) {
		return
	}
	var req struct {
		SessionID int  `json:"session_id"`
		Ticks     int  `json:"ticks"`
		Score     *int `json:"score"`
		Actions   []struct {
			Tick *int                      `json:"tick"`
			Op   string                    `json:"op"`
			X    towerDefenseField[int]    `json:"x"`
			Y    towerDefenseField[int]    `json:"y"`
			Kind towerDefenseField[string] `json:"kind"`
		} `json:"actions"`
	}
	body, err := io.ReadAll(http.MaxBytesReader(c.Writer, c.Request.Body, towerdefense.MaxActions*80+1024))
	if err != nil || common.Unmarshal(body, &req) != nil || req.SessionID <= 0 {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	rule := operation_setting.GetGameSetting().TowerDefense
	session := loadSkillSession(c, gameTowerDefense, rule, req.SessionID)
	if session == nil {
		return
	}

	// Only 2x advances the simulation this fast. Timestamps have whole-second precision.
	elapsed := max(int64(0), common.GetTimestamp()-session.CreatedAt)
	if req.Score == nil || len(req.Actions) > towerdefense.MaxActions || int64(req.Ticks) > (elapsed+1)*2*towerdefense.Hz {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	actions := make([]towerdefense.Action, len(req.Actions))
	for i, a := range req.Actions {
		// Tick 0 and coordinates on both axes are legal. Missing values aren't.
		needsCell := a.Op != "call_wave"
		needsKind := a.Op == "build"
		if a.Tick == nil || a.X.present != needsCell || a.Y.present != needsCell || a.Kind.present != needsKind {
			common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
			return
		}
		actions[i] = towerdefense.Action{Tick: *a.Tick, Op: a.Op, X: a.X.value, Y: a.Y.value, Kind: a.Kind.value}
	}
	g, err := towerdefense.Replay(uint32(session.Seed), actions, req.Ticks)
	if err != nil || g.Score != *req.Score {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	seconds := min(int(elapsed), g.Tick/towerdefense.Hz)
	if g.Kills == 0 {
		seconds = 0
	}
	result := settleSkillSession(c, "灵阵塔防", rule, session, skillOutcome{
		Score: g.Score, Seconds: seconds,
		Detail: gin.H{"map": g.Map, "wave": g.Wave, "lives": g.Lives, "kills": g.Kills, "won": g.Won, "over": g.Over},
	})
	if result != nil {
		common.ApiSuccess(c, result)
	}
}
