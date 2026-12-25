package controller

import (
	"encoding/json"
	"io"
	"net/http"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/middleware"
	"github.com/QuantumNous/new-api/pkg/shisen"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
)

const (
	gameShisen              = "shisen"
	shisenMaxPairsPerSecond = 4
	shisenClockSlackSeconds = 2
	shisenSecondsPerPair    = 5
)

func init() {
	registerGame(&gameDefinition{
		Key:  gameShisen,
		Kind: operation_setting.GameKindSkill,
		Info: func(ctx *gameContext) (gin.H, error) {
			info, err := skillInfo(ctx, gameShisen, ctx.Setting.Shisen)
			if err != nil {
				return nil, err
			}
			info["levels"] = shisen.Levels
			info["max_pairs_per_second"] = shisenMaxPairsPerSecond
			return info, nil
		},
		Routes: func(group *gin.RouterGroup) {
			group.POST("/start", middleware.GamePlayRateLimit("shisen-start"), StartShisen)
			group.POST("/finish", middleware.GamePlayRateLimit("shisen-finish"), FinishShisen)
		},
	})
}

type shisenStartRequest struct {
	Difficulty int `json:"difficulty"`
}

// Require exactly one complete JSON value within the normal game body limit.
func decodeShisenRequest(c *gin.Context, req any) error {
	body, err := io.ReadAll(http.MaxBytesReader(c.Writer, c.Request.Body, gameRequestMaxBytes))
	if err != nil {
		return err
	}
	return common.Unmarshal(body, req)
}

func StartShisen(c *gin.Context) {
	if !requireGameEnabled(c, gameShisen) {
		return
	}
	var req shisenStartRequest
	if decodeShisenRequest(c, &req) != nil {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	if _, ok := shisen.LevelOf(req.Difficulty); !ok {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	var board *shisen.Board
	session := startSkillSession(c, gameShisen, func(seed uint32) (string, error) {
		var err error
		board, err = shisen.New(seed, req.Difficulty)
		if err != nil {
			return "", err
		}
		state, err := common.Marshal(req)
		return string(state), err
	})
	if session != nil {
		common.ApiSuccess(c, gin.H{
			"session_id": session.Id, "difficulty": board.Difficulty,
			"cols": board.Cols, "rows": board.Rows, "board": board.Tiles,
		})
	}
}

func FinishShisen(c *gin.Context) {
	if !requireGameEnabled(c, gameShisen) {
		return
	}
	var req struct {
		SessionID int `json:"session_id"`
		// The client may omit difficulty. An explicit value, including null,
		// must be checked against the server's original deal.
		Difficulty json.RawMessage `json:"difficulty"`
		// A fixed-size array would silently truncate extra entries and
		// turn missing or null positions into the valid tile index zero.
		Pairs [][]*int `json:"pairs"`
	}
	if decodeShisenRequest(c, &req) != nil || req.SessionID <= 0 {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	rule := operation_setting.GetGameSetting().Shisen
	session := loadSkillSession(c, gameShisen, rule, req.SessionID)
	if session == nil {
		return
	}
	elapsed := max(int64(0), common.GetTimestamp()-session.CreatedAt)
	var state shisenStartRequest
	if common.UnmarshalJsonStr(session.State, &state) != nil {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	if req.Difficulty != nil {
		var declared int
		if common.Unmarshal(req.Difficulty, &declared) != nil || declared != state.Difficulty {
			common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
			return
		}
	}
	level, ok := shisen.LevelOf(state.Difficulty)
	if !ok || len(req.Pairs) != level.PairCount() ||
		int64(len(req.Pairs)) > (elapsed+shisenClockSlackSeconds)*shisenMaxPairsPerSecond {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	pairs := make([]shisen.Pair, len(req.Pairs))
	for i, pair := range req.Pairs {
		if len(pair) != 2 || pair[0] == nil || pair[1] == nil {
			common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
			return
		}
		pairs[i] = shisen.Pair{*pair[0], *pair[1]}
	}
	if _, err := shisen.Replay(uint32(session.Seed), state.Difficulty, pairs); err != nil {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	result := settleSkillSession(c, "四川省麻将连连看", rule, session, skillOutcome{
		Score:   state.Difficulty,
		Seconds: int(min(elapsed, int64(len(pairs))*shisenSecondsPerPair)),
		Detail:  gin.H{"difficulty": state.Difficulty, "won": true, "pairs": len(pairs)},
	})
	if result != nil {
		common.ApiSuccess(c, result)
	}
}
