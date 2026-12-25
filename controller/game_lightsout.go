package controller

import (
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/middleware"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/lightsout"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
	"github.com/tidwall/gjson"
)

const (
	gameLightsOut           = "lightsout"
	lightsOutMoveTime       = time.Second / 8
	lightsOutSecondsPerMove = 30
)

func init() {
	registerGame(&gameDefinition{
		Key:  gameLightsOut,
		Kind: operation_setting.GameKindSkill,
		Info: func(ctx *gameContext) (gin.H, error) {
			info, err := skillInfo(ctx, gameLightsOut, ctx.Setting.Lightsout)
			if err != nil {
				return nil, err
			}
			info["levels"] = lightsout.Levels
			return info, nil
		},
		Routes: func(group *gin.RouterGroup) {
			group.GET("/state", middleware.GamePollRateLimit("lightsout-state"), GetLightsOutState)
			group.POST("/start", middleware.GamePlayRateLimit("lightsout-start"), StartLightsOut)
			group.POST("/finish", middleware.GamePlayRateLimit("lightsout-finish"), FinishLightsOut)
		},
	})
}

type lightsOutState struct {
	lightsout.Puzzle
	StartedAtNS int64 `json:"started_at_ns"`
}

// CreatedAt only stores whole seconds. Never round the start down, even if
// the insert crossed a second boundary after generating the puzzle.
func (s lightsOutState) elapsed(session *model.GameSession) time.Duration {
	start := time.Unix(0, s.StartedAtNS)
	if created := time.Unix(session.CreatedAt, 0); created.After(start) {
		start = created
	}
	return time.Since(start)
}

// Pre-upgrade step sessions have neither the initial grid nor a precise
// start time. They cannot be resumed or settled under the replay rules.
func (s *lightsOutState) load(session *model.GameSession) bool {
	return session != nil && common.UnmarshalJsonStr(session.State, s) == nil &&
		s.StartedAtNS > 0 && s.Valid()
}

// Only these puzzle fields may cross the wire. Never embed the stored
// Puzzle or GameSession in a response.
type lightsOutBoardView struct {
	Grid []bool `json:"grid"`
	Size int    `json:"size"`
	Par  int    `json:"par"`
}

// Keep the existing session handle for draft recovery and /finish.
type lightsOutSessionView struct {
	SessionID int `json:"session_id"`
	lightsOutBoardView
}

func (s lightsOutState) view(id int) lightsOutSessionView {
	return lightsOutSessionView{
		SessionID:          id,
		lightsOutBoardView: lightsOutBoardView{Grid: s.Grid, Size: s.Size, Par: s.Par},
	}
}

// Unmarshal the entire bounded body to reject trailing data. Count fields
// before map deduplication as well, including escaped spellings of a key.
func lightsOutRequest(c *gin.Context) map[string]json.RawMessage {
	data, err := io.ReadAll(http.MaxBytesReader(c.Writer, c.Request.Body, gameRequestMaxBytes))
	var fields map[string]json.RawMessage
	if err != nil || common.Unmarshal(data, &fields) != nil {
		return nil
	}
	count := 0
	gjson.ParseBytes(data).ForEach(func(_, _ gjson.Result) bool {
		count++
		return count <= len(fields)
	})
	if count != len(fields) {
		return nil
	}
	return fields
}

func StartLightsOut(c *gin.Context) {
	if !requireGameEnabled(c, gameLightsOut) {
		return
	}
	fields := lightsOutRequest(c)
	var difficulty int
	if len(fields) != 1 || common.Unmarshal(fields["difficulty"], &difficulty) != nil || difficulty < 1 || difficulty > len(lightsout.Levels) {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	var state lightsOutState
	session := startSkillSession(c, gameLightsOut, func(seed uint32) (string, error) {
		puzzle, _, err := lightsout.Generate(difficulty, seed)
		if err != nil {
			return "", err
		}
		state = lightsOutState{Puzzle: puzzle, StartedAtNS: time.Now().UnixNano()}
		data, err := common.Marshal(state)
		return string(data), err
	})
	if session != nil {
		c.Header("Cache-Control", "no-store")
		common.ApiSuccess(c, state.view(session.Id))
	}
}

func GetLightsOutState(c *gin.Context) {
	if !requireGameEnabled(c, gameLightsOut) {
		return
	}
	c.Header("Cache-Control", "no-store")
	session, err := model.GetPlayingGameSession(c.GetInt("id"), gameLightsOut)
	if err != nil {
		common.ApiErrorI18n(c, i18n.MsgGamePlayFailed)
		return
	}
	var state lightsOutState
	if !state.load(session) || state.elapsed(session) > skillSessionTTL*time.Second {
		common.ApiSuccess(c, gin.H{"session": nil})
		return
	}
	common.ApiSuccess(c, gin.H{"session": state.view(session.Id)})
}

func FinishLightsOut(c *gin.Context) {
	if !requireGameEnabled(c, gameLightsOut) {
		return
	}
	fields := lightsOutRequest(c)
	var id, difficulty int
	if raw, ok := fields["difficulty"]; ok {
		if common.Unmarshal(raw, &difficulty) != nil || difficulty < 1 || difficulty > len(lightsout.Levels) {
			common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
			return
		}
		delete(fields, "difficulty")
	}
	// Moves are zero-based row-major indices. Reject null before decoding
	// (otherwise it becomes cell zero), and bound the array before allocation.
	raw := fields["moves"]
	var moves []int
	if len(fields) != 2 || common.Unmarshal(fields["session_id"], &id) != nil || id <= 0 ||
		bytes.Count(raw, []byte(",")) >= lightsout.MaxMoves || bytes.Contains(raw, []byte("null")) ||
		common.Unmarshal(raw, &moves) != nil || len(moves) == 0 {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}

	// A retry must also solve the original board before it can read a receipt.
	session, err := model.GetUserGameSession(c.GetInt("id"), gameLightsOut, id)
	if errors.Is(err, model.ErrGameSessionNotFound) {
		common.ApiErrorI18n(c, i18n.MsgGameSessionNotFound)
		return
	}
	if err != nil {
		respondGameFinishRetry(c)
		return
	}
	var state lightsOutState
	if !state.load(session) {
		common.ApiErrorI18n(c, i18n.MsgGamePlayFailed)
		return
	}
	elapsed := state.elapsed(session)
	if session.Status == model.GameSessionStatusPlaying && elapsed > skillSessionTTL*time.Second {
		common.ApiErrorI18n(c, i18n.MsgGameSessionExpired)
		return
	}
	if (difficulty != 0 && difficulty != state.Difficulty) ||
		elapsed < time.Duration(len(moves))*lightsOutMoveTime ||
		!lightsout.Verify(state.Puzzle, moves) {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	rule := operation_setting.GetGameSetting().Lightsout
	if session.Status == model.GameSessionStatusFinished {
		respondSettledSkill(c, session, rule)
		return
	}
	if session.Status != model.GameSessionStatusPlaying {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	// Cancelling pairs of presses must not extend the board's time budget.
	result := settleSkillSession(c, "熄灯谜题", rule, session, skillOutcome{
		Score:   state.Difficulty,
		Seconds: min(int(elapsed/time.Second), min(len(moves), state.Par)*lightsOutSecondsPerMove),
		Detail:  gin.H{"won": true, "difficulty": state.Difficulty, "moves": len(moves), "par": state.Par, "par_master": len(moves) <= state.Par},
	})
	if result != nil {
		common.ApiSuccess(c, result)
	}
}
