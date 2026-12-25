package controller

import (
	"net/http"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/middleware"
	"github.com/QuantumNous/new-api/pkg/mahjong"
	"github.com/QuantumNous/new-api/setting/operation_setting"

	"github.com/gin-gonic/gin"
)

const gameMahjong = "mahjong"

const (
	mahjongClockSlackSeconds = 2
	mahjongSecondsPerMatch   = 5
	mahjongFinishMaxBytes    = 128 << 10
)

func init() {
	registerGame(&gameDefinition{
		Key:  gameMahjong,
		Kind: operation_setting.GameKindSkill,
		Info: func(ctx *gameContext) (gin.H, error) {
			info, err := skillInfo(ctx, gameMahjong, ctx.Setting.Mahjong)
			if err != nil {
				return nil, err
			}
			info["levels"] = mahjong.Levels
			info["max_actions"] = mahjong.MaxActions
			info["max_actions_per_second"] = mahjong.MaxActionsPerSecond
			info["max_shuffles"] = mahjong.MaxShuffles
			return info, nil
		},
		Routes: func(group *gin.RouterGroup) {
			group.POST("/start", middleware.GamePlayRateLimit("mahjong-start"), StartMahjong)
			group.POST("/finish", middleware.GamePlayRateLimit("mahjong-finish"), FinishMahjong)
		},
	})
}

type mahjongStartRequest struct {
	Difficulty int `json:"difficulty"`
}

type mahjongActionRequest struct {
	Type   string `json:"type"`
	First  *int   `json:"first"`
	Second *int   `json:"second"`
	TileID *int   `json:"tile_id"`
	PairID *int   `json:"pair_id"`
	Tiles  []int  `json:"tiles"`
}

type mahjongFinishRequest struct {
	SessionID int                    `json:"session_id"`
	Actions   []mahjongActionRequest `json:"actions"`
}

type mahjongDetail struct {
	Difficulty int  `json:"difficulty"`
	Won        bool `json:"won"`
	Moves      int  `json:"moves"`
	Matches    int  `json:"matches"`
	Points     int  `json:"points"`
	Combo      int  `json:"combo"`
	Shuffles   int  `json:"shuffles"`
}

func StartMahjong(c *gin.Context) {
	if !requireGameEnabled(c, gameMahjong) {
		return
	}
	var req mahjongStartRequest
	if decodeGameRequest(c, &req) != nil {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	if _, ok := mahjong.LevelOf(req.Difficulty); !ok {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	var game *mahjong.Game
	session := startSkillSession(c, gameMahjong, func(seed uint32) (string, error) {
		var err error
		game, err = mahjong.New(req.Difficulty, seed)
		if err != nil {
			return "", err
		}
		state, err := common.Marshal(mahjongStartRequest{Difficulty: req.Difficulty})
		return string(state), err
	})
	if session == nil {
		return
	}
	common.ApiSuccess(c, gin.H{
		"session_id":             session.Id,
		"difficulty":             req.Difficulty,
		"tiles":                  game.Tiles,
		"shuffle_seed":           game.ShuffleSeed(),
		"max_actions":            mahjong.MaxActions,
		"max_actions_per_second": mahjong.MaxActionsPerSecond,
		"max_shuffles":           mahjong.MaxShuffles,
	})
}

func mahjongAction(action mahjongActionRequest) (mahjong.Action, bool) {
	result := mahjong.Action{Type: action.Type}
	hasPair := action.First != nil || action.Second != nil
	hasIDs := action.TileID != nil || action.PairID != nil
	switch action.Type {
	case "match":
		// Accept one complete encoding only. A second set of IDs must never
		// hide a malformed pair, even when a field is explicitly zero.
		switch {
		case action.Tiles != nil:
			if len(action.Tiles) != 2 || hasPair || hasIDs {
				return mahjong.Action{}, false
			}
			result.First, result.Second = action.Tiles[0], action.Tiles[1]
		case action.First != nil && action.Second != nil && !hasIDs:
			result.First, result.Second = *action.First, *action.Second
		case action.TileID != nil && action.PairID != nil && !hasPair:
			result.First, result.Second = *action.TileID, *action.PairID
		default:
			return mahjong.Action{}, false
		}
		return result, result.First > 0 && result.Second > 0 && result.First != result.Second
	case "undo", "shuffle":
		return result, !hasPair && !hasIDs && action.Tiles == nil
	default:
		return mahjong.Action{}, false
	}
}

func FinishMahjong(c *gin.Context) {
	if !requireGameEnabled(c, gameMahjong) {
		return
	}
	var req mahjongFinishRequest
	if common.DecodeJson(http.MaxBytesReader(c.Writer, c.Request.Body, mahjongFinishMaxBytes), &req) != nil || req.SessionID <= 0 {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	rule := operation_setting.GetGameSetting().Mahjong
	session := loadSkillSession(c, gameMahjong, rule, req.SessionID)
	if session == nil {
		return
	}
	if len(req.Actions) > mahjong.MaxActions {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	elapsed := max(int64(0), common.GetTimestamp()-session.CreatedAt)
	if int64(len(req.Actions)) > (elapsed+mahjongClockSlackSeconds)*mahjong.MaxActionsPerSecond {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	var state mahjongStartRequest
	if err := common.UnmarshalJsonStr(session.State, &state); err != nil {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	actions := make([]mahjong.Action, len(req.Actions))
	for i, action := range req.Actions {
		converted, ok := mahjongAction(action)
		if !ok {
			common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
			return
		}
		actions[i] = converted
	}
	game, err := mahjong.Replay(state.Difficulty, uint32(session.Seed), actions)
	if err != nil || !game.Over() {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	won := game.Won()
	score := 0
	if won {
		score = state.Difficulty
	}
	result := settleSkillSession(c, "上海麻将叠牌", rule, session, skillOutcome{
		Score:   score,
		Seconds: int(min(elapsed, int64(game.Matches)*mahjongSecondsPerMatch)),
		Detail: mahjongDetail{
			Difficulty: state.Difficulty,
			Won:        won,
			Moves:      len(req.Actions),
			Matches:    game.Matches,
			Points:     game.Score,
			Combo:      game.Combo,
			Shuffles:   game.Shuffles,
		},
	})
	if result != nil {
		common.ApiSuccess(c, result)
	}
}
