package controller

import (
	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/middleware"
	"github.com/QuantumNous/new-api/pkg/triplematch"
	"github.com/QuantumNous/new-api/setting/operation_setting"

	"github.com/gin-gonic/gin"
)

const gameTripleMatch = "triplematch"

func init() {
	registerGame(&gameDefinition{
		Key:  gameTripleMatch,
		Kind: operation_setting.GameKindSkill,
		Info: func(ctx *gameContext) (gin.H, error) {
			return skillInfo(ctx, gameTripleMatch, ctx.Setting.TripleMatch)
		},
		Routes: func(group *gin.RouterGroup) {
			group.POST("/start", middleware.GamePlayRateLimit("triplematch-start"), StartTripleMatch)
			group.POST("/finish", middleware.GamePlayRateLimit("triplematch-finish"), FinishTripleMatch)
		},
	})
}

type tripleMatchState struct {
	Difficulty int `json:"difficulty"`
}

func StartTripleMatch(c *gin.Context) {
	if !requireGameEnabled(c, gameTripleMatch) {
		return
	}
	var state tripleMatchState
	if decodeGameRequest(c, &state) != nil || state.Difficulty < 1 || state.Difficulty > 3 {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	var game *triplematch.Game
	session := startSkillSession(c, gameTripleMatch, func(seed uint32) (string, error) {
		var err error
		game, err = triplematch.New(state.Difficulty, seed)
		if err != nil {
			return "", err
		}
		data, err := common.Marshal(state)
		return string(data), err
	})
	if session == nil {
		return
	}
	// 发牌顺序是保底解法，浏览器只需要固定坐标顺序的牌面和独立的洗牌种子。
	common.ApiSuccess(c, gin.H{
		"session_id": session.Id, "difficulty": state.Difficulty,
		"tiles": game.Tiles, "shuffle_seed": game.ShuffleSeed,
		"max_actions_per_second": triplematch.MaxActionsPerSecond,
	})
}

func FinishTripleMatch(c *gin.Context) {
	if !requireGameEnabled(c, gameTripleMatch) {
		return
	}
	var req struct {
		SessionID int `json:"session_id"`
		Actions   []struct {
			Type   string `json:"type"`
			TileID *int   `json:"tile_id"`
		} `json:"actions"`
	}
	if decodeGameRequest(c, &req) != nil || req.SessionID <= 0 {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	rule := operation_setting.GetGameSetting().TripleMatch
	session := loadSkillSession(c, gameTripleMatch, rule, req.SessionID)
	if session == nil {
		return
	}
	var state tripleMatchState
	if err := common.UnmarshalJsonStr(session.State, &state); err != nil {
		common.ApiError(c, err)
		return
	}
	elapsed := max(int64(0), common.GetTimestamp()-session.CreatedAt)
	if len(req.Actions) > triplematch.MaxActions || int64(len(req.Actions)) > (elapsed+2)*triplematch.MaxActionsPerSecond {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	// 只有选牌动作能指定牌号。保留显式的 0，避免把带非法牌号的道具当成正常使用。
	actions := make([]triplematch.Action, len(req.Actions))
	for i, action := range req.Actions {
		if (action.Type == "pick") != (action.TileID != nil) {
			common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
			return
		}
		actions[i].Type = action.Type
		if action.TileID != nil {
			actions[i].TileID = *action.TileID
		}
	}
	game, err := triplematch.Replay(state.Difficulty, uint32(session.Seed), actions)
	if err != nil || !game.Over() {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	// 局内积分与奖励档位分开。每次有效选牌最多计 5 秒，道具本身不计时。
	score := 0
	if game.Won() {
		score = state.Difficulty
	}
	result := settleSkillSession(c, "三消叠叠乐", rule, session, skillOutcome{
		Score:   score,
		Seconds: int(min(elapsed, int64(game.Picks)*5)),
		Detail: gin.H{
			"difficulty": state.Difficulty, "won": game.Won(), "moves": len(req.Actions),
			"points": game.Score, "matches": game.Matches, "combo": game.Combo,
		},
	})
	if result != nil {
		common.ApiSuccess(c, result)
	}
}
