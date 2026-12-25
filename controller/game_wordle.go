package controller

import (
	"errors"
	"net/http"
	"slices"
	"strconv"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/middleware"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/wordle"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
)

const gameWordle = "wordle"

func init() {
	registerGame(&gameDefinition{
		Key: gameWordle, Kind: operation_setting.GameKindSkill,
		Info: func(ctx *gameContext) (gin.H, error) {
			return skillInfo(ctx, gameWordle, ctx.Setting.Wordle)
		},
		Routes: func(group *gin.RouterGroup) {
			group.GET("/state", middleware.GamePollRateLimit("wordle-state"), getWordleState)
			group.POST("/start", middleware.GamePlayRateLimit("wordle-start"), startWordle)
			group.POST("/guess", middleware.GameActionRateLimit("wordle-guess"), guessWordle)
		},
	})
}

// 所有响应走同一个白名单，提交成功前不返回该步的颜色或答案。
func wordleView(session *model.GameSession, game *wordle.Game, result gin.H) gin.H {
	view := gin.H{
		"session_id": session.Id, "version": session.Version, "difficulty": game.State.Difficulty,
		"guesses": game.Guesses, "attempts": len(game.Guesses), "max_guesses": wordle.MaxGuesses,
		"keyboard": game.Keyboard, "status": game.Status, "won": game.Status == wordle.Won, "lost": game.Status == wordle.Lost,
	}
	if n := len(game.Guesses); n > 0 {
		last := game.Guesses[n-1]
		view["guess"], view["feedback"] = last.Word, last.Feedback
	}
	if session.Status == model.GameSessionStatusFinished && (game.Status == wordle.Won || game.Status == wordle.Lost) {
		view["answer"], view["result"] = game.State.Answer, result
	}
	return view
}

func startWordle(c *gin.Context) {
	if !requireGameEnabled(c, gameWordle) {
		return
	}
	var req struct {
		Difficulty int `json:"difficulty"`
	}
	if decodeGameRequest(c, &req) != nil || req.Difficulty < wordle.Classic || req.Difficulty > wordle.Hard {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	var game *wordle.Game
	session := startSkillSession(c, gameWordle, func(seed uint32) (string, error) {
		var err error
		game, err = wordle.New(req.Difficulty, uint64(seed))
		if err != nil {
			return "", err
		}
		data, err := common.Marshal(game.State)
		return string(data), err
	})
	if session != nil {
		common.ApiSuccess(c, wordleView(session, game, nil))
	}
}

// id 为 0 时只找未完局。指定编号时也可以恢复丢失的结算响应。
func loadWordle(c *gin.Context, id int) (*model.GameSession, *wordle.Game) {
	var session *model.GameSession
	var err error
	if id == 0 {
		session, err = model.GetPlayingGameSession(c.GetInt("id"), gameWordle)
	} else {
		session, err = model.GetUserGameSession(c.GetInt("id"), gameWordle, id)
	}
	if errors.Is(err, model.ErrGameSessionNotFound) {
		common.ApiErrorI18n(c, i18n.MsgGameSessionNotFound)
		return nil, nil
	}
	if err != nil {
		respondGameFinishRetry(c)
		return nil, nil
	}
	if session == nil || (session.Status == model.GameSessionStatusPlaying && common.GetTimestamp()-session.CreatedAt > skillSessionTTL) {
		if c.Request.Method == http.MethodGet {
			common.ApiSuccess(c, gin.H{"session": nil})
		} else {
			common.ApiErrorI18n(c, i18n.MsgGameSessionExpired)
		}
		return nil, nil
	}
	var state wordle.State
	if common.UnmarshalJsonStr(session.State, &state) != nil {
		common.ApiErrorI18n(c, i18n.MsgGamePlayFailed)
		return nil, nil
	}
	game, err := wordle.Restore(state)
	if err != nil || (game.Status == wordle.Playing) != (session.Status == model.GameSessionStatusPlaying) {
		common.ApiErrorI18n(c, i18n.MsgGamePlayFailed)
		return nil, nil
	}
	return session, game
}

func getWordleState(c *gin.Context) {
	if !requireGameEnabled(c, gameWordle) {
		return
	}
	var id int
	if raw, ok := c.GetQuery("session_id"); ok {
		var err error
		id, err = strconv.Atoi(raw)
		if err != nil || id <= 0 {
			common.ApiErrorI18n(c, i18n.MsgInvalidParams)
			return
		}
	}
	session, game := loadWordle(c, id)
	if session == nil {
		return
	}
	var result gin.H
	if session.Status == model.GameSessionStatusFinished {
		var err error
		result, err = skillSettledView(c, session, operation_setting.GetGameSetting().Wordle)
		if err != nil {
			respondGameFinishRetry(c)
			return
		}
	}
	common.ApiSuccess(c, gin.H{"session": wordleView(session, game, result)})
}

func guessWordle(c *gin.Context) {
	if !requireGameEnabled(c, gameWordle) {
		return
	}
	var req struct {
		SessionId int    `json:"session_id"`
		Version   *int   `json:"version"`
		Word      string `json:"word"`
	}
	if decodeGameRequest(c, &req) != nil || req.SessionId <= 0 || req.Version == nil || *req.Version < 0 {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	session, game := loadWordle(c, req.SessionId)
	if session == nil {
		return
	}
	rule := operation_setting.GetGameSetting().Wordle
	if session.Status == model.GameSessionStatusFinished {
		result, err := skillSettledView(c, session, rule)
		if err != nil {
			respondGameFinishRetry(c)
			return
		}
		common.ApiSuccess(c, wordleView(session, game, result))
		return
	}
	if session.Version != *req.Version {
		common.ApiErrorI18n(c, i18n.MsgGameRoundChanged)
		return
	}
	if err := game.Guess(req.Word); err != nil {
		code := i18n.MsgWordleInvalid
		switch err {
		case wordle.ErrGreen:
			code = i18n.MsgWordleGreen
		case wordle.ErrPresent:
			code = i18n.MsgWordlePresent
		}
		c.JSON(http.StatusOK, gin.H{"success": false, "code": code, "message": common.TranslateMessage(c, code)})
		return
	}
	data, err := common.Marshal(game.State)
	if err != nil {
		common.ApiErrorI18n(c, i18n.MsgGamePlayFailed)
		return
	}
	words := game.State.Words
	duplicate := slices.Contains(words[:len(words)-1], words[len(words)-1])
	if game.Status == wordle.Playing {
		save := model.UpdateGameSessionState
		if duplicate {
			save = model.UpdateGameSessionStateNoTime
		}
		if err := save(session, string(data), ""); err != nil {
			respondGameError(c, gameWordle, err)
			return
		}
		common.ApiSuccess(c, wordleView(session, game, nil))
		return
	}
	score, seconds := 0, session.PlaySeconds
	if game.Status == wordle.Won {
		score = game.State.Difficulty
	}
	if !duplicate {
		seconds = session.PlayedSeconds(common.GetTimestamp())
	}
	result := settleSkillSession(c, "猜词达人", rule, session, skillOutcome{
		Score: score, Seconds: seconds, State: string(data),
		Detail: gin.H{"difficulty": game.State.Difficulty, "attempts": len(words), "won": game.Status == wordle.Won},
	})
	if result == nil {
		return
	}
	// 两个请求争抢最后一步时，公共结算可能返回另一请求的结果。棋盘也必须来自已提交的那一步。
	session, game = loadWordle(c, req.SessionId)
	if session != nil {
		common.ApiSuccess(c, wordleView(session, game, result))
	}
}
