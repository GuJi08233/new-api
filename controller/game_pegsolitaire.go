package controller

import (
	"encoding/json"
	"io"
	"net/http"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/middleware"
	"github.com/QuantumNous/new-api/pkg/pegsolitaire"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
)

const (
	gamePegSolitaire              = "pegsolitaire"
	pegSolitaireMaxJumpsPerSecond = 4
	pegSolitaireSecondsPerJump    = 6
)

func init() {
	registerGame(&gameDefinition{
		Key:  gamePegSolitaire,
		Kind: operation_setting.GameKindSkill,
		Info: func(ctx *gameContext) (gin.H, error) {
			return skillInfo(ctx, gamePegSolitaire, ctx.Setting.PegSolitaire)
		},
		Routes: func(group *gin.RouterGroup) {
			group.POST("/start", middleware.GamePlayRateLimit("pegsolitaire-start"), StartPegSolitaire)
			group.POST("/finish", middleware.GamePlayRateLimit("pegsolitaire-finish"), FinishPegSolitaire)
		},
	})
}

type pegSolitaireRound struct {
	Difficulty int `json:"difficulty"`
}

// Even the diamond board needs only 39 pairs of indices. Read the entire
// bounded request so trailing JSON and overlong payloads are rejected.
func decodePegSolitaireRequest(c *gin.Context, req any) error {
	body, err := io.ReadAll(http.MaxBytesReader(c.Writer, c.Request.Body, 4<<10))
	if err != nil {
		return err
	}
	return common.Unmarshal(body, req)
}

func StartPegSolitaire(c *gin.Context) {
	if !requireGameEnabled(c, gamePegSolitaire) {
		return
	}
	var round pegSolitaireRound
	if decodePegSolitaireRequest(c, &round) != nil {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	board, err := pegsolitaire.New(round.Difficulty)
	if err != nil {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	session := startSkillSession(c, gamePegSolitaire, func(_ uint32) (string, error) {
		state, err := common.Marshal(round)
		return string(state), err
	})
	if session != nil {
		common.ApiSuccess(c, gin.H{
			"session_id": session.Id, "difficulty": board.Difficulty,
			"size": board.Size, "board": board.Cells,
		})
	}
}

func FinishPegSolitaire(c *gin.Context) {
	if !requireGameEnabled(c, gamePegSolitaire) {
		return
	}
	var req struct {
		SessionID  int             `json:"session_id"`
		Difficulty json.RawMessage `json:"difficulty"`
		// A fixed [2]int would silently truncate extra coordinates or pad missing ones.
		Jumps [][]*int `json:"jumps"`
	}
	if decodePegSolitaireRequest(c, &req) != nil || req.SessionID <= 0 {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	rule := operation_setting.GetGameSetting().PegSolitaire
	session := loadSkillSession(c, gamePegSolitaire, rule, req.SessionID)
	if session == nil {
		return
	}
	var round pegSolitaireRound
	elapsed := max(int64(0), common.GetTimestamp()-session.CreatedAt)
	if common.UnmarshalJsonStr(session.State, &round) != nil ||
		int64(len(req.Jumps)) > elapsed*pegSolitaireMaxJumpsPerSecond {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	if req.Difficulty != nil {
		var declared int
		if common.Unmarshal(req.Difficulty, &declared) != nil || declared != round.Difficulty {
			common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
			return
		}
	}
	jumps := make([]pegsolitaire.Jump, len(req.Jumps))
	for i, pair := range req.Jumps {
		if len(pair) != 2 || pair[0] == nil || pair[1] == nil {
			common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
			return
		}
		jumps[i] = pegsolitaire.Jump{*pair[0], *pair[1]}
	}
	board, err := pegsolitaire.Replay(round.Difficulty, jumps)
	if err != nil {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	result := settleSkillSession(c, "孔明棋", rule, session, skillOutcome{
		Score:   board.Difficulty,
		Seconds: int(min(elapsed, int64(len(jumps))*pegSolitaireSecondsPerJump)),
		Detail: gin.H{
			"difficulty": board.Difficulty, "won": true, "jumps": len(jumps),
			"center_finish": board.CenterFinish(),
		},
	})
	if result != nil {
		common.ApiSuccess(c, result)
	}
}
