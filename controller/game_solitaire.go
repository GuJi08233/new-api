package controller

import (
	"crypto/rand"
	"errors"
	"strconv"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/middleware"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/solitaire"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
)

const gameSolitaire = "solitaire"

func init() {
	registerGame(&gameDefinition{
		Key:  gameSolitaire,
		Kind: operation_setting.GameKindSkill,
		Info: func(ctx *gameContext) (gin.H, error) {
			return skillInfo(ctx, gameSolitaire, ctx.Setting.Solitaire)
		},
		Routes: func(group *gin.RouterGroup) {
			group.GET("/state", middleware.GamePollRateLimit("solitaire-state"), GetSolitaireState)
			group.POST("/start", middleware.GamePlayRateLimit("solitaire-start"), StartSolitaire)
			group.POST("/move", middleware.GameActionRateLimit("solitaire-move"), MoveSolitaire)
		},
	})
}

type solitaireView struct {
	solitaire.View
	SessionID int    `json:"session_id"`
	Version   int    `json:"version"`
	Status    string `json:"status"`
	Elapsed   int64  `json:"elapsed"`
	Result    gin.H  `json:"result,omitempty"`
}

func solitaireSessionView(session *model.GameSession, game *solitaire.Game) solitaireView {
	end := session.FinishedAt
	if end == 0 {
		end = common.GetTimestamp()
	}
	return solitaireView{
		View:      game.View(),
		SessionID: session.Id,
		Version:   session.Version,
		Status:    session.Status,
		Elapsed:   max(0, end-session.CreatedAt),
	}
}

func StartSolitaire(c *gin.Context) {
	if !requireGameEnabled(c, gameSolitaire) {
		return
	}
	var req struct {
		Difficulty int `json:"difficulty"`
	}
	if decodeGameRequest(c, &req) != nil || (req.Difficulty != solitaire.Classic && req.Difficulty != solitaire.Challenge) {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	var game *solitaire.Game
	session := startSkillSession(c, gameSolitaire, func(uint32) (string, error) {
		// 暗牌不依赖公共的 32 位会话种子。单独洗牌，只保存服务端牌局。
		var seed [32]byte
		if _, err := rand.Read(seed[:]); err != nil {
			return "", err
		}
		var err error
		game, err = solitaire.New(req.Difficulty, seed)
		if err != nil {
			return "", err
		}
		data, err := common.Marshal(game)
		return string(data), err
	})
	if session != nil {
		common.ApiSuccess(c, solitaireSessionView(session, game))
	}
}

func GetSolitaireState(c *gin.Context) {
	if !requireGameEnabled(c, gameSolitaire) {
		return
	}
	var session *model.GameSession
	var err error
	if requested := c.Query("session_id"); requested != "" {
		id, parseErr := strconv.Atoi(requested)
		if parseErr != nil || id <= 0 {
			common.ApiErrorI18n(c, i18n.MsgInvalidParams)
			return
		}
		session, err = model.GetUserGameSession(c.GetInt("id"), gameSolitaire, id)
	} else {
		session, err = model.GetPlayingGameSession(c.GetInt("id"), gameSolitaire)
	}
	if errors.Is(err, model.ErrGameSessionNotFound) {
		common.ApiErrorI18n(c, i18n.MsgGameSessionNotFound)
		return
	}
	if err != nil {
		common.ApiError(c, err)
		return
	}
	if session == nil || (session.Status != model.GameSessionStatusFinished && common.GetTimestamp()-session.CreatedAt > skillSessionTTL) {
		common.ApiSuccess(c, gin.H{"session": nil})
		return
	}
	var game solitaire.Game
	if err := common.UnmarshalJsonStr(session.State, &game); err != nil {
		common.ApiError(c, err)
		return
	}
	view := solitaireSessionView(session, &game)
	if session.Status == model.GameSessionStatusFinished {
		view.Result, err = skillSettledView(c, session, operation_setting.GetGameSetting().Solitaire)
		if err != nil {
			respondGameFinishRetry(c)
			return
		}
	}
	common.ApiSuccess(c, gin.H{"session": view})
}

func MoveSolitaire(c *gin.Context) {
	if !requireGameEnabled(c, gameSolitaire) {
		return
	}
	var req struct {
		SessionID int    `json:"session_id"`
		Version   *int   `json:"version"`
		Action    string `json:"action"`
		From      *int   `json:"from"`
		To        *int   `json:"to"`
		Count     *int   `json:"count"`
	}
	if decodeGameRequest(c, &req) != nil || req.SessionID <= 0 || req.Version == nil {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	rule := operation_setting.GetGameSetting().Solitaire
	session := loadSkillSession(c, gameSolitaire, rule, req.SessionID)
	if session == nil {
		return
	}
	if session.Version != *req.Version {
		common.ApiErrorI18n(c, i18n.MsgGameRoundChanged)
		return
	}
	now := common.GetTimestamp()
	// 与逐步解谜一致，每秒最多 8 步，撤回也会增加会话版本。
	if int64(session.Version+1) > (max(0, now-session.CreatedAt)+2)*8 {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	var game solitaire.Game
	if err := common.UnmarshalJsonStr(session.State, &game); err != nil {
		common.ApiError(c, err)
		return
	}
	var err error
	switch req.Action {
	case "draw":
		err = game.Draw()
	case "move":
		if req.From == nil || req.To == nil {
			common.ApiErrorI18n(c, i18n.MsgInvalidParams)
			return
		}
		count := 1
		if req.Count != nil {
			count = *req.Count
		}
		err = game.Move(*req.From, *req.To, count)
	case "auto_complete":
		err = game.AutoComplete()
	case "undo":
		err = game.Undo()
	default:
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	if err != nil {
		common.ApiErrorI18n(c, i18n.MsgGameMoveInvalid)
		return
	}
	data, err := common.Marshal(game)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	if score := game.Score(); score > 0 {
		result := settleSkillSession(c, "纸牌接龙", rule, session, skillOutcome{
			Score:   score,
			Seconds: min(session.PlayedSeconds(now), game.Moves*5),
			State:   string(data),
			Detail:  gin.H{"difficulty": game.Difficulty, "moves": game.Moves, "won": true},
		})
		if result == nil {
			return
		}
		view := solitaireSessionView(session, &game)
		view.Status, view.Result = model.GameSessionStatusFinished, result
		view.Version++
		common.ApiSuccess(c, view)
		return
	}
	save := model.UpdateGameSessionState
	if req.Action == "undo" {
		save = model.UpdateGameSessionStateNoTime
	}
	if err := save(session, string(data), ""); err != nil {
		respondGameError(c, gameSolitaire, err)
		return
	}
	common.ApiSuccess(c, solitaireSessionView(session, &game))
}
