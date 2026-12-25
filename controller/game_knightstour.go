package controller

import (
	"errors"
	"io"
	"net/http"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/middleware"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/knightstour"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
)

const (
	gameKnightsTour              = "knightstour"
	knightsTourMaxStepsPerSecond = 2
	knightsTourSecondsPerStep    = 6
)

func init() {
	registerGame(&gameDefinition{
		Key:  gameKnightsTour,
		Kind: operation_setting.GameKindSkill,
		Info: func(ctx *gameContext) (gin.H, error) {
			return skillInfo(ctx, gameKnightsTour, ctx.Setting.KnightsTour)
		},
		Routes: func(group *gin.RouterGroup) {
			group.POST("/start", middleware.GamePlayRateLimit("knightstour-start"), StartKnightsTour)
			group.POST("/finish", middleware.GamePlayRateLimit("knightstour-finish"), FinishKnightsTour)
		},
	})
}

type knightsTourRound struct {
	knightstour.Board
	// GameSession.CreatedAt only has second resolution. A start just before a
	// clock tick must not grant almost a full extra second of play.
	StartedAt time.Time `json:"started_at"`
}

// Each supplied field must occur once and have a value, including coordinates
// where zero is valid. A plain pointer cannot distinguish null from omission.
type knightsTourField[T any] struct {
	value   T
	present bool
}

func (f *knightsTourField[T]) UnmarshalJSON(data []byte) error {
	if f.present || common.GetJsonType(data) == "null" {
		return knightstour.ErrReplay
	}
	f.present = true
	return common.Unmarshal(data, &f.value)
}

// The longest valid replay has 63 coordinates. Keep the endpoint bounded even
// when a malformed client sends a large nested array.
func decodeKnightsTourRequest(c *gin.Context, request any) error {
	body, err := io.ReadAll(http.MaxBytesReader(c.Writer, c.Request.Body, 8<<10))
	if err != nil {
		return err
	}
	return common.Unmarshal(body, request)
}

func StartKnightsTour(c *gin.Context) {
	if !requireGameEnabled(c, gameKnightsTour) {
		return
	}
	var request struct {
		Difficulty knightsTourField[int] `json:"difficulty"`
	}
	if decodeKnightsTourRequest(c, &request) != nil {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	difficulty := request.Difficulty.value
	if _, ok := knightstour.Size(difficulty); !ok {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	var round knightsTourRound
	session := startSkillSession(c, gameKnightsTour, func(seed uint32) (string, error) {
		board, err := knightstour.New(difficulty, seed)
		if err != nil {
			return "", err
		}
		round = knightsTourRound{Board: *board, StartedAt: time.Now().UTC()}
		state, err := common.Marshal(round)
		return string(state), err
	})
	if session != nil {
		c.Header("Cache-Control", "no-store")
		common.ApiSuccess(c, gin.H{
			"session_id": session.Id,
			"difficulty": round.Difficulty,
			"size":       round.Size,
			"start_r":    round.StartR,
			"start_c":    round.StartC,
		})
	}
}

func FinishKnightsTour(c *gin.Context) {
	if !requireGameEnabled(c, gameKnightsTour) {
		return
	}
	var request struct {
		SessionID  knightsTourField[int]      `json:"session_id"`
		Difficulty knightsTourField[int]      `json:"difficulty"`
		Size       knightsTourField[int]      `json:"size"`
		StartR     knightsTourField[int]      `json:"start_r"`
		StartC     knightsTourField[int]      `json:"start_c"`
		Steps      knightsTourField[[][]*int] `json:"steps"`
		Moves      knightsTourField[[][]*int] `json:"moves"`
		Path       knightsTourField[[][]*int] `json:"path"`
	}
	if decodeKnightsTourRequest(c, &request) != nil || request.SessionID.value <= 0 {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	// All spellings carry destinations only. Never trim an extra square or
	// choose between competing paths.
	wire := request.Steps.value
	for _, alias := range []knightsTourField[[][]*int]{request.Moves, request.Path} {
		if !alias.present {
			continue
		}
		if wire != nil {
			common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
			return
		}
		wire = alias.value
	}
	if len(wire) < 24 || len(wire) > 63 {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	// loadSkillSession would return a receipt before validating a retry.
	session, err := model.GetUserGameSession(c.GetInt("id"), gameKnightsTour, request.SessionID.value)
	if errors.Is(err, model.ErrGameSessionNotFound) {
		common.ApiErrorI18n(c, i18n.MsgGameSessionNotFound)
		return
	}
	if err != nil {
		respondGameFinishRetry(c)
		return
	}
	var round knightsTourRound
	if common.UnmarshalJsonStr(session.State, &round) != nil || round.StartedAt.IsZero() {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	now := time.Now()
	elapsed := now.Sub(round.StartedAt)
	if session.Status == model.GameSessionStatusPlaying &&
		(now.Unix()-session.CreatedAt > skillSessionTTL || elapsed > skillSessionTTL*time.Second) {
		common.ApiErrorI18n(c, i18n.MsgGameSessionExpired)
		return
	}
	board, err := knightstour.New(round.Difficulty, uint32(session.Seed))
	if err != nil || *board != round.Board || len(wire) != board.Size*board.Size-1 ||
		request.Difficulty.present && request.Difficulty.value != board.Difficulty ||
		request.Size.present && request.Size.value != board.Size ||
		request.StartR.present != request.StartC.present ||
		request.StartR.present && (request.StartR.value != board.StartR || request.StartC.value != board.StartC) {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	steps := make([]knightstour.Position, len(wire))
	for i, pair := range wire {
		if len(pair) != 2 || pair[0] == nil || pair[1] == nil {
			common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
			return
		}
		steps[i] = knightstour.Position{R: *pair[0], C: *pair[1]}
	}
	result, err := knightstour.Replay(board.Difficulty, board.StartR, board.StartC, steps)
	if err != nil {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	rule := operation_setting.GetGameSetting().KnightsTour
	if session.Status == model.GameSessionStatusFinished {
		respondSettledSkill(c, session, rule)
		return
	}
	// Count only full seconds actually played, both for the two-step limit
	// (12, 18 and 32 seconds) and for daily reward progress.
	seconds := int(elapsed / time.Second)
	if session.Status != model.GameSessionStatusPlaying || len(steps) > seconds*knightsTourMaxStepsPerSecond {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	settled := settleSkillSession(c, "骑士周游", rule, session, skillOutcome{
		Score:   board.Difficulty,
		Seconds: min(seconds, len(steps)*knightsTourSecondsPerStep),
		Detail: gin.H{
			"difficulty":  board.Difficulty,
			"size":        board.Size,
			"steps":       len(steps),
			"won":         true,
			"closed_tour": result.Closed,
		},
	})
	if settled != nil {
		common.ApiSuccess(c, settled)
	}
}
