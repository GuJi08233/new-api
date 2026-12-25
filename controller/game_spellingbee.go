package controller

import (
	"errors"
	"net/http"
	"strconv"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/middleware"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/spellingbee"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
)

const gameSpellingBee = "spellingbee"

func init() {
	registerGame(&gameDefinition{
		Key: gameSpellingBee, Kind: operation_setting.GameKindSkill,
		Info: func(ctx *gameContext) (gin.H, error) {
			return skillInfo(ctx, gameSpellingBee, ctx.Setting.SpellingBee)
		},
		Routes: func(group *gin.RouterGroup) {
			group.GET("/state", middleware.GamePollRateLimit("spellingbee-state"), getSpellingBeeState)
			group.POST("/start", middleware.GamePlayRateLimit("spellingbee-start"), startSpellingBee)
			group.POST("/guess", middleware.GameActionRateLimit("spellingbee-guess"), guessSpellingBee)
			group.POST("/finish", middleware.GameActionRateLimit("spellingbee-finish"), finishSpellingBee)
		},
	})
}

func spellingBeeTiers(maxScore int) []gin.H {
	tiers := make([]gin.H, 0, len(spellingbee.Ranks))
	for _, rank := range spellingbee.Ranks {
		tiers = append(tiers, gin.H{
			"name": rank.Name, "percent": rank.Percent,
			"score": (maxScore*rank.Percent + 99) / 100,
		})
	}
	return tiers
}

// Only expose the player's own words during play. Even a winning guess must
// commit before the client can see the missed pangrams.
func spellingBeeView(session *model.GameSession, game *spellingbee.Game, result gin.H) gin.H {
	tiers := spellingBeeTiers(game.State.MaxScore)
	view := gin.H{
		"session_id":           session.Id,
		"version":              session.Version,
		"center_letter":        game.State.Center,
		"outer_letters":        game.State.Outer,
		"center":               game.State.Center,
		"outer":                game.State.Outer,
		"found_words":          game.FoundWords(),
		"score":                game.State.Score,
		"max_score":            game.State.MaxScore,
		"total_score":          game.State.MaxScore,
		"progress":             game.Percent(),
		"progress_percent":     game.Percent(),
		"rank":                 game.Rank(),
		"word_count":           len(game.State.Words),
		"available_word_count": len(game.State.Words),
		"status":               game.State.Status,
		"tiers":                tiers,
		"rank_thresholds":      tiers,
	}
	if session.Status == model.GameSessionStatusFinished {
		view["missing_pangrams"] = game.MissingPangrams()
	}
	if result != nil {
		view["result"] = result
	}
	return view
}

func startSpellingBee(c *gin.Context) {
	if !requireGameEnabled(c, gameSpellingBee) {
		return
	}
	var game *spellingbee.Game
	session := startSkillSession(c, gameSpellingBee, func(seed uint32) (string, error) {
		var err error
		game, err = spellingbee.New(uint64(seed))
		if err != nil {
			return "", err
		}
		data, err := common.Marshal(game.State)
		return string(data), err
	})
	if session != nil {
		common.ApiSuccess(c, spellingBeeView(session, game, nil))
	}
}

func loadSpellingBee(c *gin.Context, id int) (*model.GameSession, *spellingbee.Game) {
	var session *model.GameSession
	var err error
	if id == 0 {
		session, err = model.GetPlayingGameSession(c.GetInt("id"), gameSpellingBee)
	} else {
		session, err = model.GetUserGameSession(c.GetInt("id"), gameSpellingBee, id)
	}
	if errors.Is(err, model.ErrGameSessionNotFound) {
		common.ApiErrorI18n(c, i18n.MsgGameSessionNotFound)
		return nil, nil
	}
	if err != nil {
		respondGameFinishRetry(c)
		return nil, nil
	}
	if session == nil {
		if c.Request.Method == http.MethodGet {
			common.ApiSuccess(c, gin.H{"session": nil})
		} else {
			common.ApiErrorI18n(c, i18n.MsgGameSessionNotFound)
		}
		return nil, nil
	}
	if session.Status == model.GameSessionStatusPlaying && common.GetTimestamp()-session.CreatedAt > skillSessionTTL {
		if c.Request.Method == http.MethodGet {
			common.ApiSuccess(c, gin.H{"session": nil})
		} else {
			common.ApiErrorI18n(c, i18n.MsgGameSessionExpired)
		}
		return nil, nil
	}
	var state spellingbee.State
	if common.UnmarshalJsonStr(session.State, &state) != nil {
		common.ApiErrorI18n(c, i18n.MsgGamePlayFailed)
		return nil, nil
	}
	game, err := spellingbee.Restore(state)
	if err != nil || session.Status != game.State.Status ||
		(session.Status == model.GameSessionStatusFinished && session.Score != game.State.Score) {
		common.ApiErrorI18n(c, i18n.MsgGamePlayFailed)
		return nil, nil
	}
	return session, game
}

func spellingBeeSessionID(c *gin.Context) (int, bool) {
	raw, ok := c.GetQuery("session_id")
	if !ok {
		return 0, true
	}
	id, err := strconv.Atoi(raw)
	if err != nil || id <= 0 {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return 0, false
	}
	return id, true
}

func getSpellingBeeState(c *gin.Context) {
	if !requireGameEnabled(c, gameSpellingBee) {
		return
	}
	id, ok := spellingBeeSessionID(c)
	if !ok {
		return
	}
	session, game := loadSpellingBee(c, id)
	if session == nil {
		return
	}
	var result gin.H
	if session.Status == model.GameSessionStatusFinished {
		var err error
		result, err = skillSettledView(c, session, operation_setting.GetGameSetting().SpellingBee)
		if err != nil {
			respondGameFinishRetry(c)
			return
		}
	}
	common.ApiSuccess(c, gin.H{"session": spellingBeeView(session, game, result)})
}

func spellingBeeGuessError(c *gin.Context, err error) {
	code := i18n.MsgSpellingBeeNotInWordList
	switch {
	case errors.Is(err, spellingbee.ErrTooShort):
		code = i18n.MsgSpellingBeeTooShort
	case errors.Is(err, spellingbee.ErrMissingCenter):
		code = i18n.MsgSpellingBeeMissingCenter
	case errors.Is(err, spellingbee.ErrInvalidLetter):
		code = i18n.MsgSpellingBeeInvalidLetter
	case errors.Is(err, spellingbee.ErrDuplicate):
		code = i18n.MsgSpellingBeeDuplicate
	case errors.Is(err, spellingbee.ErrGameOver):
		code = i18n.MsgSpellingBeeGameOver
	}
	c.JSON(http.StatusOK, gin.H{"success": false, "code": code, "message": common.TranslateMessage(c, code)})
}

func guessSpellingBee(c *gin.Context) {
	submitSpellingBee(c, false)
}

func finishSpellingBee(c *gin.Context) {
	submitSpellingBee(c, true)
}

func submitSpellingBee(c *gin.Context, finish bool) {
	if !requireGameEnabled(c, gameSpellingBee) {
		return
	}
	var req struct {
		SessionID int    `json:"session_id"`
		Version   *int   `json:"version"`
		Word      string `json:"word"`
	}
	if decodeGameRequest(c, &req) != nil || req.SessionID <= 0 || req.Version == nil || *req.Version < 0 {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	session, game := loadSpellingBee(c, req.SessionID)
	if session == nil {
		return
	}
	rule := operation_setting.GetGameSetting().SpellingBee
	if session.Status == model.GameSessionStatusFinished {
		result, err := skillSettledView(c, session, rule)
		if err != nil {
			respondGameFinishRetry(c)
			return
		}
		common.ApiSuccess(c, spellingBeeView(session, game, result))
		return
	}
	if session.Version != *req.Version {
		common.ApiErrorI18n(c, i18n.MsgGameRoundChanged)
		return
	}

	// Only accepted words earn play time. Waiting before /finish, even on an
	// empty board, must never unlock a pending reward.
	seconds := session.PlaySeconds
	if finish {
		game.Finish()
	} else {
		if err := game.Guess(req.Word); err != nil {
			spellingBeeGuessError(c, err)
			return
		}
		seconds = session.PlayedSeconds(common.GetTimestamp())
	}
	data, err := common.Marshal(game.State)
	if err != nil {
		common.ApiErrorI18n(c, i18n.MsgGamePlayFailed)
		return
	}
	if game.State.Status == spellingbee.Playing {
		if err := model.UpdateGameSessionState(session, string(data), ""); err != nil {
			respondGameError(c, gameSpellingBee, err)
			return
		}
		common.ApiSuccess(c, spellingBeeView(session, game, nil))
		return
	}

	pangrams := 0
	for _, word := range game.State.Found {
		if word.Pangram {
			pangrams++
		}
	}
	result := settleSkillSession(c, "蜂巢组词", rule, session, skillOutcome{
		Score:   game.State.Score,
		Seconds: seconds,
		State:   string(data),
		Detail:  gin.H{"words": len(game.State.Found), "pangrams": pangrams},
	})
	if result == nil {
		return
	}
	// In a race with another tab, use the board that actually won settlement.
	session, game = loadSpellingBee(c, session.Id)
	if session != nil {
		common.ApiSuccess(c, spellingBeeView(session, game, result))
	}
}
