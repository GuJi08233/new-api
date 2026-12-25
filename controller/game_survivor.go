package controller

import (
	"io"
	"net/http"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/middleware"
	"github.com/QuantumNous/new-api/pkg/survivor"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
)

const gameSurvivor = "survivor"

func init() {
	registerGame(&gameDefinition{
		Key:  gameSurvivor,
		Kind: operation_setting.GameKindSkill,
		Info: func(ctx *gameContext) (gin.H, error) {
			return skillInfo(ctx, gameSurvivor, ctx.Setting.Survivor)
		},
		Routes: func(group *gin.RouterGroup) {
			group.POST("/start", middleware.GamePlayRateLimit("survivor-start"), StartSurvivor)
			group.POST("/finish", middleware.GamePlayRateLimit("survivor-finish"), FinishSurvivor)
		},
	})
}

func StartSurvivor(c *gin.Context) {
	if !requireGameEnabled(c, gameSurvivor) {
		return
	}
	session := startSkillSession(c, gameSurvivor, nil)
	if session != nil {
		common.ApiSuccess(c, gin.H{"session_id": session.Id, "seed": uint32(session.Seed)})
	}
}

// FinishSurvivor accepts the deliberately small RLE format used by the page.
// Each move is [direction, run length], where direction 0 is stillness and 1
// through 8 are the compass directions. Score is required only to make a
// client unable to omit the field and accidentally settle a different run.
func FinishSurvivor(c *gin.Context) {
	if !requireGameEnabled(c, gameSurvivor) {
		return
	}
	var req struct {
		SessionID int      `json:"session_id"`
		Ticks     int      `json:"ticks"`
		Score     *int     `json:"score"`
		Moves     [][]*int `json:"moves"`
		Picks     []*int   `json:"picks"`
	}
	// Even 2400 single-tick [dir,1] runs fit in 16 KiB in the compact format.
	body, err := io.ReadAll(http.MaxBytesReader(c.Writer, c.Request.Body, 16<<10))
	if err != nil || common.Unmarshal(body, &req) != nil || req.SessionID <= 0 {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	rule := operation_setting.GetGameSetting().Survivor
	session := loadSkillSession(c, gameSurvivor, rule, req.SessionID)
	if session == nil {
		return
	}
	// The simulation runs at 20 Hz. Allow one second for timestamp rounding.
	elapsed := max(int64(0), common.GetTimestamp()-session.CreatedAt)
	if req.Score == nil || req.Ticks < 1 || req.Ticks > survivor.MaxTicks ||
		int64(req.Ticks) > (elapsed+1)*survivor.Hz || len(req.Moves) > req.Ticks ||
		req.Picks == nil || len(req.Picks) > survivor.MaxPicks {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	// Direction zero and choice zero are valid inputs, JSON null is not.
	moves := make([]survivor.Move, len(req.Moves))
	for i, raw := range req.Moves {
		if len(raw) != 2 || raw[0] == nil || raw[1] == nil {
			common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
			return
		}
		moves[i] = survivor.Move{Dir: *raw[0], Ticks: *raw[1]}
	}
	picks := make([]int, len(req.Picks))
	for i, pick := range req.Picks {
		if pick == nil {
			common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
			return
		}
		picks[i] = *pick
	}
	g, err := survivor.Replay(uint32(session.Seed), moves, picks, req.Ticks)
	if err != nil || g.Score != *req.Score {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	seconds := min(int(elapsed), g.Tick/survivor.Hz)
	if g.Kills == 0 {
		seconds = 0
	}
	result := settleSkillSession(c, "星海割草", rule, session, skillOutcome{
		Score:   g.Score,
		Seconds: seconds,
		Detail: gin.H{
			"level": g.Level, "kills": g.Kills, "hp": g.HP,
			"elite": g.Elite, "boss": g.Boss, "won": g.Won, "over": g.Over,
		},
	})
	if result != nil {
		common.ApiSuccess(c, result)
	}
}
