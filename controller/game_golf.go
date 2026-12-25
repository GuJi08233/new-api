package controller

import (
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/middleware"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/golf"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
	"github.com/tidwall/gjson"
)

const (
	gameGolf                = "golf"
	golfMaxActionsPerSecond = 4
	golfClockSlackSeconds   = 2
	golfSecondsPerAction    = 5
)

func init() {
	registerGame(&gameDefinition{
		Key:  gameGolf,
		Kind: operation_setting.GameKindSkill,
		Info: func(ctx *gameContext) (gin.H, error) {
			info, err := skillInfo(ctx, gameGolf, ctx.Setting.Golf)
			if err != nil {
				return nil, err
			}
			info["levels"] = golf.Levels
			info["max_actions_per_second"] = golfMaxActionsPerSecond
			return info, nil
		},
		Routes: func(group *gin.RouterGroup) {
			group.POST("/start", middleware.GamePlayRateLimit("golf-start"), StartGolf)
			group.POST("/finish", middleware.GamePlayRateLimit("golf-finish"), FinishGolf)
		},
	})
}

type golfSession struct {
	Difficulty  int   `json:"difficulty"`
	StartedAtNS int64 `json:"started_at_ns,omitempty"`
}

// Read the entire bounded request and reject trailing data and duplicate
// fields, including escaped spellings of session_id, actions or difficulty.
func golfRequest(c *gin.Context) map[string]json.RawMessage {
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

func StartGolf(c *gin.Context) {
	if !requireGameEnabled(c, gameGolf) {
		return
	}
	fields := golfRequest(c)
	var req golfSession
	if len(fields) != 1 || common.Unmarshal(fields["difficulty"], &req.Difficulty) != nil ||
		req.Difficulty < 1 || req.Difficulty > len(golf.Levels) {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	var game *golf.Game
	session := startSkillSession(c, gameGolf, func(seed uint32) (string, error) {
		var err error
		game, err = golf.New(seed, req.Difficulty)
		if err != nil {
			return "", err
		}
		// Keep the fractional second on the server. CreatedAt alone can
		// credit almost a full second just for crossing a clock tick.
		req.StartedAtNS = time.Now().UnixNano()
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

func FinishGolf(c *gin.Context) {
	if !requireGameEnabled(c, gameGolf) {
		return
	}
	fields := golfRequest(c)
	var sessionID, declared int
	// Only the session, its moves and an optional difficulty are inputs.
	// In particular, clients cannot submit points, stock counts or time.
	if common.Unmarshal(fields["session_id"], &sessionID) != nil || sessionID <= 0 ||
		(len(fields) != 2 && (len(fields) != 3 || fields["difficulty"] == nil)) {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	if value, ok := fields["difficulty"]; ok && (common.Unmarshal(value, &declared) != nil || declared < 1 || declared > len(golf.Levels)) {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	// The request is already valid, bounded JSON. Count before allocating
	// or invoking Action.UnmarshalJSON for a potentially oversized array.
	raw := fields["actions"]
	count := gjson.GetBytes(raw, "#").Int()
	var actions []golf.Action
	if count < golf.MinActions || count > golf.MaxActions ||
		common.Unmarshal(raw, &actions) != nil || int64(len(actions)) != count {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	// loadSkillSession short-circuits finished sessions. A retry must also
	// be a legal clear of the original deal before we return its receipt.
	session, err := model.GetUserGameSession(c.GetInt("id"), gameGolf, sessionID)
	if errors.Is(err, model.ErrGameSessionNotFound) {
		common.ApiErrorI18n(c, i18n.MsgGameSessionNotFound)
		return
	}
	if err != nil {
		respondGameFinishRetry(c)
		return
	}
	var state golfSession
	if common.UnmarshalJsonStr(session.State, &state) != nil || (declared != 0 && declared != state.Difficulty) {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	start := time.Unix(0, state.StartedAtNS)
	// Creation can cross into the next second after the deal was prepared.
	if start.Unix() != session.CreatedAt {
		start = time.Unix(session.CreatedAt, 0)
	}
	age := time.Since(start)
	if session.Status == model.GameSessionStatusPlaying && age > skillSessionTTL*time.Second {
		common.ApiErrorI18n(c, i18n.MsgGameSessionExpired)
		return
	}
	elapsed := int64(age / time.Second)
	if count > (elapsed+golfClockSlackSeconds)*golfMaxActionsPerSecond {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	game, err := golf.Replay(uint32(session.Seed), state.Difficulty, actions)
	if err != nil {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	rule := operation_setting.GetGameSetting().Golf
	if session.Status == model.GameSessionStatusFinished {
		respondSettledSkill(c, session, rule)
		return
	}
	result := settleSkillSession(c, "高尔夫纸牌", rule, session, skillOutcome{
		Score:   state.Difficulty,
		Seconds: int(min(elapsed, count*golfSecondsPerAction)),
		Detail: gin.H{
			"difficulty": state.Difficulty, "won": true, "points": game.Points,
			"best_streak": game.BestStreak, "stock_left": len(game.Stock), "perfect": game.Perfect(),
		},
	})
	if result != nil {
		common.ApiSuccess(c, result)
	}
}
