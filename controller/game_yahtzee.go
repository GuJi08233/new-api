package controller

import (
	"crypto/rand"
	"errors"
	"io"
	"net/http"
	"strconv"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/middleware"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/yahtzee"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
)

const gameYahtzee = "yahtzee"

func init() {
	registerGame(&gameDefinition{
		Key: gameYahtzee, Kind: operation_setting.GameKindSkill,
		Info: func(ctx *gameContext) (gin.H, error) {
			return skillInfo(ctx, gameYahtzee, ctx.Setting.Yahtzee)
		},
		Routes: func(group *gin.RouterGroup) {
			group.Use(func(c *gin.Context) {
				c.Header("Cache-Control", "no-store")
				c.Next()
			})
			group.GET("/state", middleware.GamePollRateLimit("yahtzee-state"), getYahtzeeState)
			group.POST("/start", middleware.GamePlayRateLimit("yahtzee-start"), startYahtzee)
			group.POST("/roll", middleware.GameActionRateLimit("yahtzee-roll"), rollYahtzee)
			group.POST("/score", middleware.GameActionRateLimit("yahtzee-score"), scoreYahtzee)
			group.POST("/giveup", middleware.GameActionRateLimit("yahtzee-giveup"), giveUpYahtzee)
		},
	})
}

func yahtzeeDetail(s *yahtzee.State) gin.H {
	upper, bonus, _ := s.Totals()
	return gin.H{
		"filled": len(s.Scores), "upper_total": upper, "upper_bonus": bonus,
		"yahtzee_bonus": s.Bonus, "gave_up": len(s.Scores) < yahtzee.Rounds,
	}
}

// The allowlist applies to every response, including recovery and settlement.
// Never embed the state, random key, stream position or action times.
func yahtzeeView(session *model.GameSession, s *yahtzee.State, result gin.H) gin.H {
	upper, bonus, total := s.Totals()
	options := yahtzee.Options{Candidates: map[string]int{}}
	left := 0
	if session.Status == model.GameSessionStatusPlaying {
		options = s.Options()
		left = yahtzee.MaxRolls - s.Rolls
	}
	view := gin.H{
		"session_id": session.Id, "version": session.Version, "status": session.Status,
		"dice": s.Dice, "rerolls_left": left, "scores": s.Scores, "filled": len(s.Scores),
		"candidates": options.Candidates, "joker": options.Joker, "bonus_available": options.Bonus,
		"upper_total": upper, "upper_bonus": bonus, "yahtzee_bonus": s.Bonus, "score": total,
	}
	if result != nil {
		// The shared settlement view includes raw audit JSON. Only return
		// scorecard fields, even if more data is added to the audit later.
		result["detail"] = yahtzeeDetail(s)
		view["result"] = result
	}
	return view
}

func restoreYahtzee(session *model.GameSession) (*yahtzee.State, error) {
	var s yahtzee.State
	if common.UnmarshalJsonStr(session.State, &s) != nil || !s.Valid() ||
		session.Version < len(s.Scores) || session.Version > yahtzee.Rounds*yahtzee.MaxRolls || len(s.Actions) != session.Version+1 ||
		(session.Status == model.GameSessionStatusPlaying && len(s.Scores) == yahtzee.Rounds) {
		return nil, errors.New("invalid yacht dice session")
	}
	return &s, nil
}

func startYahtzee(c *gin.Context) {
	if !requireGameEnabled(c, gameYahtzee) {
		return
	}
	userID := c.GetInt("id")
	since := common.GetTimestamp() - skillSessionTTL
	session, err := model.GetPlayingGameSession(userID, gameYahtzee)
	if err != nil {
		respondGameFinishRetry(c)
		return
	}
	if session == nil || session.CreatedAt < since {
		if !passGamePlayTurnstile(c, operation_setting.GetGameSetting(), gameYahtzee, userID) {
			return
		}
		// Serialize simultaneous starts on the player's save lock. The full
		// 256-bit key lives only in State, never in the generic 32-bit seed.
		session, err = model.CreateGameSessionWithSave(userID, gameYahtzee, 0, since, gameYahtzee, func(string) (string, error) {
			var key [32]byte
			if _, err := rand.Read(key[:]); err != nil {
				return "", err
			}
			data, err := common.Marshal(yahtzee.New(key, time.Now().UnixMilli()))
			return string(data), err
		})
		if errors.Is(err, model.ErrGameRoundOpen) {
			session, err = model.GetPlayingGameSession(userID, gameYahtzee)
		}
		if err != nil || session == nil {
			common.ApiErrorI18n(c, i18n.MsgGameStartFailed)
			return
		}
	}
	s, err := restoreYahtzee(session)
	if err != nil {
		common.ApiErrorI18n(c, i18n.MsgGamePlayFailed)
		return
	}
	common.ApiSuccess(c, yahtzeeView(session, s, nil))
}

func loadYahtzee(c *gin.Context, id int) (*model.GameSession, *yahtzee.State) {
	var session *model.GameSession
	var err error
	if id == 0 {
		session, err = model.GetPlayingGameSession(c.GetInt("id"), gameYahtzee)
	} else {
		session, err = model.GetUserGameSession(c.GetInt("id"), gameYahtzee, id)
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
	s, err := restoreYahtzee(session)
	if err != nil {
		common.ApiErrorI18n(c, i18n.MsgGamePlayFailed)
		return nil, nil
	}
	return session, s
}

func getYahtzeeState(c *gin.Context) {
	if !requireGameEnabled(c, gameYahtzee) {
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
	session, s := loadYahtzee(c, id)
	if session == nil {
		return
	}
	var result gin.H
	if session.Status == model.GameSessionStatusFinished {
		var err error
		result, err = skillSettledView(c, session, operation_setting.GetGameSetting().Yahtzee)
		if err != nil {
			respondGameFinishRetry(c)
			return
		}
	}
	common.ApiSuccess(c, gin.H{"session": yahtzeeView(session, s, result)})
}

type yahtzeeAction struct {
	SessionID int     `json:"session_id"`
	Version   *int    `json:"version"`
	Hold      []*bool `json:"hold"`
	Category  string  `json:"category"`
}

func (req *yahtzeeAction) matchesSettlement(session *model.GameSession, s *yahtzee.State, giveUp bool) bool {
	if session.Status != model.GameSessionStatusFinished || *req.Version != session.Version-1 {
		return false
	}
	if giveUp {
		return len(s.Scores) < yahtzee.Rounds
	}
	return req.Category != "" && req.Category == s.FinalCategory
}

func readYahtzeeAction(c *gin.Context) *yahtzeeAction {
	if !requireGameEnabled(c, gameYahtzee) {
		return nil
	}
	var req yahtzeeAction
	body, err := io.ReadAll(http.MaxBytesReader(c.Writer, c.Request.Body, 1024))
	if err != nil || common.Unmarshal(body, &req) != nil || req.SessionID <= 0 || req.Version == nil || *req.Version < 0 {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return nil
	}
	return &req
}

var errYahtzeeRoll = errors.New("invalid yacht dice reroll")

func rollYahtzee(c *gin.Context) {
	req := readYahtzeeAction(c)
	if req == nil {
		return
	}
	var hold [5]bool
	if len(req.Hold) != len(hold) {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	for i, held := range req.Hold {
		if held == nil {
			common.ApiErrorI18n(c, i18n.MsgInvalidParams)
			return
		}
		hold[i] = *held
	}
	var s *yahtzee.State
	session, err := model.AdvanceGameSessionState(c.GetInt("id"), gameYahtzee, req.SessionID, *req.Version, skillSessionTTL, func(session *model.GameSession) (string, error) {
		var err error
		s, err = restoreYahtzee(session)
		if err != nil {
			return "", err
		}
		if !s.Roll(hold, time.Now().UnixMilli()) {
			return "", errYahtzeeRoll
		}
		data, err := common.Marshal(s)
		return string(data), err
	})
	switch {
	case errors.Is(err, errYahtzeeRoll):
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
	case errors.Is(err, model.ErrGameSessionNotFound):
		common.ApiErrorI18n(c, i18n.MsgGameSessionNotFound)
	case err != nil:
		respondGameError(c, gameYahtzee, err)
	default:
		common.ApiSuccess(c, yahtzeeView(session, s, nil))
	}
}

func scoreYahtzee(c *gin.Context)  { submitYahtzee(c, false) }
func giveUpYahtzee(c *gin.Context) { submitYahtzee(c, true) }

// Count only the intervals between accepted actions, including the opening
// roll. Cap idle gaps and round down once so crossing a second boundary
// cannot turn a sub-180-second game into a full coin.
func yahtzeeTiming(actions []int64) (seconds int, tooFast bool) {
	const maxActionsPerSecond = 6
	if len(actions) < yahtzee.Rounds+1 || actions[len(actions)-1]-actions[0] < yahtzee.Rounds*1000 {
		return 0, true
	}
	var played int64
	for i := 1; i < len(actions); i++ {
		gap := actions[i] - actions[i-1]
		// The opening roll is automatic, so the first burst window starts at 1.
		if gap < 0 || (i > maxActionsPerSecond && actions[i]-actions[i-maxActionsPerSecond] < 1000) {
			return 0, true
		}
		played += min(gap, model.GameActionGapSeconds*1000)
	}
	return int(played / 1000), false
}

func submitYahtzee(c *gin.Context, giveUp bool) {
	req := readYahtzeeAction(c)
	if req == nil {
		return
	}
	session, s := loadYahtzee(c, req.SessionID)
	if session == nil {
		return
	}
	rule := operation_setting.GetGameSetting().Yahtzee
	if session.Status == model.GameSessionStatusFinished {
		if !req.matchesSettlement(session, s, giveUp) {
			common.ApiErrorI18n(c, i18n.MsgGameRoundChanged)
			return
		}
		result, err := skillSettledView(c, session, rule)
		if err != nil {
			respondGameFinishRetry(c)
			return
		}
		common.ApiSuccess(c, yahtzeeView(session, s, result))
		return
	}
	if session.Version != *req.Version {
		common.ApiErrorI18n(c, i18n.MsgGameRoundChanged)
		return
	}
	now := time.Now().UnixMilli()
	if giveUp {
		s.Actions = append(s.Actions, now)
	} else if !s.Score(req.Category, now) {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	data, err := common.Marshal(s)
	if err != nil {
		common.ApiErrorI18n(c, i18n.MsgGamePlayFailed)
		return
	}
	if !giveUp && len(s.Scores) < yahtzee.Rounds {
		if err := model.UpdateGameSessionStateIfCreatedAfter(session, string(data), "", common.GetTimestamp()-skillSessionTTL); err != nil {
			respondGameError(c, gameYahtzee, err)
			return
		}
		common.ApiSuccess(c, yahtzeeView(session, s, nil))
		return
	}

	outcome := skillOutcome{State: string(data), Detail: yahtzeeDetail(s)}
	if !giveUp {
		_, _, outcome.Score = s.Totals()
		var tooFast bool
		outcome.Seconds, tooFast = yahtzeeTiming(s.Actions)
		if tooFast {
			outcome.Cheat = "快艇骰子整局不足 13 秒、一秒内超过 6 次操作或操作时间异常"
		}
	}
	result := settleSkillSession(c, "快艇骰子", rule, session, outcome)
	if result == nil {
		return
	}
	// The shared settlement path can return a concurrent winner's result.
	// A different action must refresh instead of reporting a false success.
	session, s = loadYahtzee(c, req.SessionID)
	if session == nil {
		return
	}
	if !req.matchesSettlement(session, s, giveUp) {
		common.ApiErrorI18n(c, i18n.MsgGameRoundChanged)
		return
	}
	common.ApiSuccess(c, yahtzeeView(session, s, result))
}
