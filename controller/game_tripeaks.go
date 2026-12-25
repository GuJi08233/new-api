package controller

import (
	"encoding/json"
	"io"
	"net/http"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/middleware"
	"github.com/QuantumNous/new-api/pkg/tripeaks"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
	"github.com/tidwall/gjson"
)

const (
	gameTriPeaks                = "tripeaks"
	triPeaksMaxActionsPerSecond = 4
	triPeaksClockSlackSeconds   = 2
	triPeaksSecondsPerAction    = 5
)

func init() {
	registerGame(&gameDefinition{
		Key:  gameTriPeaks,
		Kind: operation_setting.GameKindSkill,
		Info: func(ctx *gameContext) (gin.H, error) {
			info, err := skillInfo(ctx, gameTriPeaks, ctx.Setting.TriPeaks)
			if err != nil {
				return nil, err
			}
			info["levels"] = tripeaks.Levels
			info["max_actions_per_second"] = triPeaksMaxActionsPerSecond
			return info, nil
		},
		Routes: func(group *gin.RouterGroup) {
			group.POST("/start", middleware.GamePlayRateLimit("tripeaks-start"), StartTriPeaks)
			group.POST("/finish", middleware.GamePlayRateLimit("tripeaks-finish"), FinishTriPeaks)
		},
	})
}

type triPeaksSession struct {
	Difficulty int `json:"difficulty"`
}

// Check the original field count too. Unmarshaling into a map alone would
// silently replace a duplicate actions, type or pos with its last value.
func triPeaksObject(data []byte) (map[string]json.RawMessage, error) {
	var fields map[string]json.RawMessage
	if common.Unmarshal(data, &fields) != nil || fields == nil {
		return nil, tripeaks.ErrReplay
	}
	count := 0
	gjson.ParseBytes(data).ForEach(func(_, _ gjson.Result) bool {
		count++
		return count <= len(fields)
	})
	if count != len(fields) {
		return nil, tripeaks.ErrReplay
	}
	return fields, nil
}

func decodeTriPeaksRequest(c *gin.Context) (map[string]json.RawMessage, error) {
	data, err := io.ReadAll(http.MaxBytesReader(c.Writer, c.Request.Body, gameRequestMaxBytes))
	if err != nil {
		return nil, err
	}
	return triPeaksObject(data)
}

func StartTriPeaks(c *gin.Context) {
	if !requireGameEnabled(c, gameTriPeaks) {
		return
	}
	var req triPeaksSession
	fields, err := decodeTriPeaksRequest(c)
	if err != nil || len(fields) != 1 || common.Unmarshal(fields["difficulty"], &req.Difficulty) != nil ||
		req.Difficulty < 1 || req.Difficulty > len(tripeaks.Levels) {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	var game *tripeaks.Game
	session := startSkillSession(c, gameTriPeaks, func(seed uint32) (string, error) {
		var err error
		game, err = tripeaks.New(seed, req.Difficulty)
		if err != nil {
			return "", err
		}
		state, err := common.Marshal(req)
		return string(state), err
	})
	if session != nil {
		common.ApiSuccess(c, gin.H{
			"session_id": session.Id, "difficulty": game.Difficulty,
			"board": game.Board, "stock": game.Stock, "waste": game.Waste,
		})
	}
}

// Position zero is the left summit. Neither a missing nor a null position
// can stand for zero, and a draw must carry no position at all.
func triPeaksActions(raw []json.RawMessage) ([]tripeaks.Action, error) {
	actions := make([]tripeaks.Action, len(raw))
	for i, item := range raw {
		fields, err := triPeaksObject(item)
		action := &actions[i]
		if err != nil || common.Unmarshal(fields["type"], &action.Type) != nil {
			return nil, tripeaks.ErrReplay
		}
		switch action.Type {
		case "play":
			if len(fields) != 2 || common.Unmarshal(fields["pos"], &action.Pos) != nil ||
				action.Pos == nil || *action.Pos < 0 || *action.Pos >= tripeaks.BoardSize {
				return nil, tripeaks.ErrReplay
			}
		case "draw":
			if len(fields) != 1 {
				return nil, tripeaks.ErrReplay
			}
		default:
			return nil, tripeaks.ErrReplay
		}
	}
	return actions, nil
}

func FinishTriPeaks(c *gin.Context) {
	if !requireGameEnabled(c, gameTriPeaks) {
		return
	}
	fields, err := decodeTriPeaksRequest(c)
	var sessionID, declared int
	var raw []json.RawMessage
	if err != nil || common.Unmarshal(fields["session_id"], &sessionID) != nil || sessionID <= 0 ||
		common.Unmarshal(fields["actions"], &raw) != nil || len(raw) < tripeaks.BoardSize || len(raw) > tripeaks.MaxActions {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	if value, ok := fields["difficulty"]; ok && (common.Unmarshal(value, &declared) != nil || declared < 1 || declared > len(tripeaks.Levels)) {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	// Validate the wire format even on retries before loadSkillSession can
	// return an already settled result.
	actions, err := triPeaksActions(raw)
	if err != nil {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	rule := operation_setting.GetGameSetting().TriPeaks
	session := loadSkillSession(c, gameTriPeaks, rule, sessionID)
	if session == nil {
		return
	}
	elapsed := max(int64(0), common.GetTimestamp()-session.CreatedAt)
	count := len(actions)
	var state triPeaksSession
	if int64(count) > (elapsed+triPeaksClockSlackSeconds)*triPeaksMaxActionsPerSecond ||
		common.UnmarshalJsonStr(session.State, &state) != nil || (declared != 0 && declared != state.Difficulty) {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	game, err := tripeaks.Replay(uint32(session.Seed), state.Difficulty, actions)
	if err != nil {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	result := settleSkillSession(c, "三峰纸牌", rule, session, skillOutcome{
		Score:   state.Difficulty,
		Seconds: int(min(elapsed, int64(count)*triPeaksSecondsPerAction)),
		Detail: gin.H{
			"difficulty": state.Difficulty, "won": true,
			"points": game.Points, "best_streak": game.BestStreak, "peaks": game.Peaks,
			"draws": count - tripeaks.BoardSize,
		},
	})
	if result != nil {
		common.ApiSuccess(c, result)
	}
}
