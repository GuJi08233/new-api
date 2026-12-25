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
	"github.com/QuantumNous/new-api/pkg/acesup"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
	"github.com/tidwall/gjson"
)

const (
	gameAcesUp                = "acesup"
	acesUpMaxActionsPerSecond = 4
	acesUpClockSlackSeconds   = 2
	acesUpSecondsPerAction    = 5
)

func init() {
	registerGame(&gameDefinition{
		Key:  gameAcesUp,
		Kind: operation_setting.GameKindSkill,
		Info: func(ctx *gameContext) (gin.H, error) {
			info, err := skillInfo(ctx, gameAcesUp, ctx.Setting.AcesUp)
			if err != nil {
				return nil, err
			}
			info["levels"] = acesup.Levels
			info["max_actions_per_second"] = acesUpMaxActionsPerSecond
			return info, nil
		},
		Routes: func(group *gin.RouterGroup) {
			group.POST("/start", middleware.GamePlayRateLimit("acesup-start"), StartAcesUp)
			group.GET("/state", middleware.GamePollRateLimit("acesup-state"), GetAcesUpState)
			group.POST("/finish", middleware.GamePlayRateLimit("acesup-finish"), FinishAcesUp)
		},
	})
}

type acesUpSession struct {
	Difficulty  int    `json:"difficulty"`
	StartedAtNS int64  `json:"started_at_ns"`
	ReplayHash  []byte `json:"replay_hash,omitempty"`
}

func (s acesUpSession) elapsed(session *model.GameSession) time.Duration {
	start := time.Unix(0, s.StartedAtNS)
	// Insertion can cross into the next second after the shuffle. Never
	// round a later server start backwards to grant extra playing time.
	if start.Unix() < session.CreatedAt {
		start = time.Unix(session.CreatedAt, 0)
	}
	return time.Since(start)
}

// Count raw keys too, since map decoding collapses duplicate fields,
// including escaped names. Unmarshal requires exactly one JSON document.
func acesUpRequest(c *gin.Context) map[string]json.RawMessage {
	body, err := io.ReadAll(http.MaxBytesReader(c.Writer, c.Request.Body, gameRequestMaxBytes))
	var fields map[string]json.RawMessage
	if err != nil || common.Unmarshal(body, &fields) != nil {
		return nil
	}
	count := 0
	gjson.ParseBytes(body).ForEach(func(_, _ gjson.Result) bool {
		count++
		return count <= len(fields)
	})
	if count != len(fields) {
		return nil
	}
	return fields
}

func acesUpView(session *model.GameSession, game *acesup.Game) gin.H {
	return gin.H{
		"session_id": session.Id, "difficulty": game.Difficulty,
		"board": game.Board, "stock": game.Stock,
	}
}

func StartAcesUp(c *gin.Context) {
	if !requireGameEnabled(c, gameAcesUp) {
		return
	}
	fields := acesUpRequest(c)
	var state acesUpSession
	if len(fields) != 1 || common.Unmarshal(fields["difficulty"], &state.Difficulty) != nil ||
		state.Difficulty < 1 || state.Difficulty > len(acesup.Levels) {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	var game *acesup.Game
	session := startSkillSession(c, gameAcesUp, func(seed uint32) (string, error) {
		var err error
		game, err = acesup.New(seed, state.Difficulty)
		if err != nil {
			return "", err
		}
		state.StartedAtNS = time.Now().UnixNano()
		data, err := common.Marshal(state)
		return string(data), err
	})
	if session != nil {
		c.Header("Cache-Control", "no-store")
		common.ApiSuccess(c, acesUpView(session, game))
	}
}

// Resume from the original public deal. No seed, solution or client board
// is needed: the browser can replay its saved prefix against this session.
func GetAcesUpState(c *gin.Context) {
	if !requireGameEnabled(c, gameAcesUp) {
		return
	}
	c.Header("Cache-Control", "no-store")
	session, err := model.GetPlayingGameSession(c.GetInt("id"), gameAcesUp)
	if err != nil {
		common.ApiErrorI18n(c, i18n.MsgGamePlayFailed)
		return
	}
	if session == nil {
		common.ApiSuccess(c, gin.H{"session": nil})
		return
	}
	var state acesUpSession
	if common.UnmarshalJsonStr(session.State, &state) != nil || state.StartedAtNS <= 0 {
		common.ApiErrorI18n(c, i18n.MsgGamePlayFailed)
		return
	}
	if state.elapsed(session) > skillSessionTTL*time.Second {
		common.ApiSuccess(c, gin.H{"session": nil})
		return
	}
	game, err := acesup.New(uint32(session.Seed), state.Difficulty)
	if err != nil {
		common.ApiErrorI18n(c, i18n.MsgGamePlayFailed)
		return
	}
	common.ApiSuccess(c, gin.H{"session": acesUpView(session, game)})
}

func FinishAcesUp(c *gin.Context) {
	if !requireGameEnabled(c, gameAcesUp) {
		return
	}
	fields := acesUpRequest(c)
	var id, declared int
	if common.Unmarshal(fields["session_id"], &id) != nil || id <= 0 ||
		(len(fields) != 2 && (len(fields) != 3 || fields["difficulty"] == nil)) {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	if value, ok := fields["difficulty"]; ok && (common.Unmarshal(value, &declared) != nil || declared < 1 || declared > len(acesup.Levels)) {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	// Bound the number of objects before invoking the per-action decoder.
	raw := fields["actions"]
	count := gjson.GetBytes(raw, "#").Int()
	var actions []acesup.Action
	if common.GetJsonType(raw) != "array" || count < acesup.MinActions || count > acesup.MaxActions ||
		common.Unmarshal(raw, &actions) != nil || int64(len(actions)) != count {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}

	// loadSkillSession would return the receipt before validating a retry.
	session, err := model.GetUserGameSession(c.GetInt("id"), gameAcesUp, id)
	if errors.Is(err, model.ErrGameSessionNotFound) {
		common.ApiErrorI18n(c, i18n.MsgGameSessionNotFound)
		return
	}
	if err != nil {
		respondGameFinishRetry(c)
		return
	}
	var state acesUpSession
	if (session.Status != model.GameSessionStatusPlaying && session.Status != model.GameSessionStatusFinished) ||
		common.UnmarshalJsonStr(session.State, &state) != nil || state.StartedAtNS <= 0 ||
		(declared != 0 && declared != state.Difficulty) {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	age := state.elapsed(session)
	if session.Status == model.GameSessionStatusPlaying && age > skillSessionTTL*time.Second {
		common.ApiErrorI18n(c, i18n.MsgGameSessionExpired)
		return
	}
	elapsed := int64(age / time.Second)
	if count > (elapsed+acesUpClockSlackSeconds)*acesUpMaxActionsPerSecond {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	game, err := acesup.Replay(uint32(session.Seed), state.Difficulty, actions)
	if err != nil {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	// Hash decoded actions, not the request bytes. Two different legal
	// clears can have the same difficulty, move count and final board.
	canonical, err := common.Marshal(actions)
	if err != nil {
		respondGameFinishRetry(c)
		return
	}
	hash := common.Sha256Raw(canonical)
	rule := operation_setting.GetGameSetting().AcesUp
	if session.Status == model.GameSessionStatusFinished {
		if !bytes.Equal(state.ReplayHash, hash) {
			common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
			return
		}
		respondSettledSkill(c, session, rule)
		return
	}
	state.ReplayHash = hash
	finalState, err := common.Marshal(state)
	if err != nil {
		respondGameFinishRetry(c)
		return
	}
	// Moving a singleton back and forth must not increase the time cap.
	deals := acesup.Levels[game.Difficulty-1].Rounds - 1
	discarded := deals * acesup.Piles
	result := settleSkillSession(c, "四A消牌", rule, session, skillOutcome{
		Score:                game.Difficulty,
		Seconds:              min(int(elapsed), (deals+discarded)*acesUpSecondsPerAction),
		State:                string(finalState),
		RequireSameState: true,
		Detail: gin.H{
			"difficulty": game.Difficulty, "won": true, "discarded": discarded,
			"deals": deals, "moves": len(actions) - deals - discarded, "stock_left": len(game.Stock),
		},
	})
	if result != nil {
		common.ApiSuccess(c, result)
	}
}
