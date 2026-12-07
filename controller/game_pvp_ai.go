package controller

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"runtime"
	"strconv"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/setting/operation_setting"

	"github.com/gin-gonic/gin"
)

// pvpAiQueueTimeout 是 AI 搜索名额都占满时一步棋最多排队多久：等太久的请求直接回应失败，玩家稍后再走，而不是越积越多、
// 在客户端早已放弃之后还占着名额空算。测试里调短它。
var pvpAiQueueTimeout = 5 * time.Second

// errPvpAiBusy 表示 AI 搜索名额一直占满，这一步排队超过了 pvpAiQueueTimeout。
var errPvpAiBusy = errors.New("ai search queue is full")

// pvpAiSearches 限制同时进行的 AI 搜索：一次搜索要占满一个 CPU 核几毫秒到上百毫秒，同时搜索的不超过核数的一半，
// 其余的排队等候，别的接口不受拖累。
var pvpAiSearches = make(chan struct{}, max(runtime.NumCPU()/2, 1))

// pvpAiState 是人机对战保存在对局里的状态。玩家坐座位 0，其余座位都是 AI。Result 是结束时玩家的胜负(win、loss、draw)，
// 团队游戏里队友先出完也算玩家赢。
type pvpAiState struct {
	Level  int             `json:"level"`
	Board  json.RawMessage `json:"board"`
	ToMove int             `json:"to_move"`
	Over   bool            `json:"over"`
	Winner int             `json:"winner"`
	Result string          `json:"result,omitempty"`
	Moves  int             `json:"moves"`
	// Actions 保存本次玩家操作和多人 AI 应着的公开动作，跨轮次时也能完整展示；不含手牌或下一步计划。
	Actions []pvpAiAction `json:"actions,omitempty"`
}

type pvpAiAction struct {
	Seat int             `json:"seat"`
	Move json.RawMessage `json:"move"`
}

// pvpAiDetail 是人机对战一局的成绩明细。
type pvpAiDetail struct {
	Level  int    `json:"level"`
	Winner int    `json:"winner"`
	Result string `json:"result"`
	Moves  int    `json:"moves"`
}

type pvpAiStartRequest struct {
	Level int `json:"level"`
}

type pvpAiMoveRequest struct {
	SessionId int             `json:"session_id"`
	Version   int             `json:"version"`
	Move      json.RawMessage `json:"move"`
}

// apply 记下引擎给出的新局面，结束时按规则给出的输赢算出玩家的结果。
func (s *pvpAiState) apply(game *pvpGame, next pvpState) error {
	s.Board, s.ToMove, s.Over, s.Winner = next.Data, next.ToMove, next.Over, next.Winner
	s.Moves++
	if !s.Over {
		return nil
	}
	scores, err := game.scores(next)
	if err != nil {
		return err
	}
	s.Result = "draw"
	switch {
	case scores[0] > 0:
		s.Result = "win"
	case scores[0] < 0:
		s.Result = "loss"
	}
	return nil
}

// aiReply 让 AI 一直走到轮到玩家或对局结束，返回 AI 的最后一步。玩家无子可下只能停一手时(黑白棋)AI 会连走几步，多人游戏里
// 几个 AI 座位依次走；每一步都要改变局面，走满 pvpAiMaxReplies 步还没交还玩家说明引擎有问题。ctx 是请求的上下文，客户端
// 断开后不再排队。
func (s *pvpAiState) aiReply(ctx context.Context, game *pvpGame) (json.RawMessage, error) {
	var move json.RawMessage
	for replies := 0; !s.Over && s.ToMove != 0; replies++ {
		if replies == pvpAiMaxReplies || s.ToMove < 0 {
			return nil, fmt.Errorf("ai cannot hand the turn back after %d moves (to move %d)", replies, s.ToMove)
		}
		var err error
		move, err = pvpAiSearchMove(ctx, game.engine, s.Board, s.ToMove, s.Level)
		if err != nil {
			return nil, err
		}
		next, err := game.engine.Play(s.Board, s.ToMove, move)
		if err != nil {
			return nil, fmt.Errorf("ai chose an illegal move %s: %w", move, err)
		}
		if game.table != nil {
			s.Actions = append(s.Actions, pvpAiAction{Seat: s.ToMove, Move: move})
		}
		if err := s.apply(game, next); err != nil {
			return nil, err
		}
	}
	return move, nil
}

// acquirePvpAiSlot 占一个 pvpAiSearches 名额，名额占满时排队，最多等 pvpAiQueueTimeout，请求取消时不再等。占到了返回
// true，调用方用完必须调用 releasePvpAiSlot。
func acquirePvpAiSlot(ctx context.Context) bool {
	if ctx.Err() != nil {
		return false
	}
	queued := time.NewTimer(pvpAiQueueTimeout)
	defer queued.Stop()
	select {
	case pvpAiSearches <- struct{}{}:
		if ctx.Err() != nil {
			releasePvpAiSlot()
			return false
		}
		return true
	case <-queued.C:
		return false
	case <-ctx.Done():
		return false
	}
}

func releasePvpAiSlot() {
	<-pvpAiSearches
}

// pvpAiSearchMove 占一个名额让 AI 替 seat 想一步。名额在搜索结束时归还，引擎出错甚至 panic 也不会少掉一个。
func pvpAiSearchMove(ctx context.Context, engine pvpEngine, board []byte, seat int, level int) (json.RawMessage, error) {
	if !acquirePvpAiSlot(ctx) {
		if err := ctx.Err(); err != nil {
			return nil, err
		}
		return nil, errPvpAiBusy
	}
	defer releasePvpAiSlot()
	var move json.RawMessage
	var err error
	if contextual, ok := engine.(pvpContextAi); ok {
		move, err = contextual.AiMoveContext(ctx, board, seat, level)
	} else {
		move, err = engine.AiMove(board, seat, level)
	}
	if canceled := ctx.Err(); canceled != nil {
		return nil, canceled
	}
	return move, err
}

// pvpAiView 是人机对战一局给玩家看的样子。支持提示的游戏(象棋)另外给出提示的额度：引擎的视图不知道这一局是人机对战还是
// 房间对战，提示只在人机对战里有接口，所以额度挂在这一局的会话上而不是局面里。
func pvpAiView(game *pvpGame, session *model.GameSession) (gin.H, error) {
	var state pvpAiState
	if err := common.UnmarshalJsonStr(session.State, &state); err != nil {
		return nil, err
	}
	board, err := game.engine.View(state.Board, 0)
	if err != nil {
		return nil, err
	}
	view := gin.H{
		"session_id": session.Id,
		"version":    session.Version,
		"status":     session.Status,
		"level":      state.Level,
		"seat":       0,
		"seats":      game.seats,
		"to_move":    state.ToMove,
		"over":       state.Over,
		"winner":     state.Winner,
		"result":     state.Result,
		"moves":      state.Moves,
		"state":      board,
	}
	if game.table != nil {
		view["actions"] = state.Actions
	}
	if hint, ok := game.engine.(pvpHintAi); ok {
		if view["hint"], err = hint.HintStatus(state.Board, 0); err != nil {
			return nil, err
		}
		if !state.Over {
			if view["hint_result"], err = hint.CachedHint(state.Board, 0); err != nil {
				return nil, err
			}
		}
	}
	return view, nil
}

func getPvpAi(c *gin.Context, game *pvpGame) {
	var session *model.GameSession
	var err error
	if requested, present := c.GetQuery("session_id"); present {
		id, parseErr := strconv.Atoi(requested)
		if parseErr != nil || id < 1 {
			common.ApiErrorI18n(c, i18n.MsgGameSessionNotFound)
			return
		}
		// 丢失落子或认输的响应时按原局恢复，包括已经结算的一局；只能查询自己的同类游戏。
		session, err = model.GetUserGameSession(c.GetInt("id"), pvpAiGame(game.key), id)
		if errors.Is(err, model.ErrGameSessionNotFound) {
			common.ApiErrorI18n(c, i18n.MsgGameSessionNotFound)
			return
		}
	} else {
		session, err = model.GetPlayingGameSession(c.GetInt("id"), pvpAiGame(game.key))
	}
	if err != nil {
		common.ApiError(c, err)
		return
	}
	if session != nil && session.Status == model.GameSessionStatusFinished {
		rule, _ := operation_setting.GetGameSetting().PvpRuleOf(game.key)
		respondPvpAiSettled(c, game, rule.Ai, session, nil, nil, nil)
		return
	}
	if session == nil || session.Status != model.GameSessionStatusPlaying || common.GetTimestamp()-session.CreatedAt > skillSessionTTL {
		common.ApiSuccess(c, gin.H{"session": nil})
		return
	}
	view, err := pvpAiView(game, session)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	// 恢复的操作可能已经扣过提示或悔棋费用，余额与局面一起刷新。
	account, err := model.GetGameCoinAccount(session.UserId)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	common.ApiSuccess(c, gin.H{"session": view, "balance": account.Balance})
}

// pvpAiRule 读出人机对战的领奖规则：游戏没开放或没开放人机对战时写好错误响应并返回 false。
func pvpAiRule(c *gin.Context, game *pvpGame) (operation_setting.SkillRule, bool) {
	setting := operation_setting.GetGameSetting()
	rule, _ := setting.PvpRuleOf(game.key)
	if !setting.GameEnabled(game.key) {
		common.ApiErrorI18n(c, i18n.MsgGamePlayDisabled)
		return rule.Ai, false
	}
	if !rule.Ai.Enabled {
		common.ApiErrorI18n(c, i18n.MsgGameAiDisabled)
		return rule.Ai, false
	}
	return rule.Ai, true
}

// startPvpAi 开一局人机对战。先走的一方随机决定，AI 先走时这里就替它走第一步。赢了能领奖，所以和技巧游戏一样要过人机验证。
func startPvpAi(c *gin.Context, game *pvpGame) {
	if _, ok := pvpAiRule(c, game); !ok {
		return
	}
	var req pvpAiStartRequest
	if err := decodeGameRequest(c, &req); err != nil || req.Level < 1 || req.Level > pvpAiLevels {
		common.ApiErrorI18n(c, i18n.MsgGameAiLevelInvalid)
		return
	}
	session := startSkillSession(c, pvpAiGame(game.key), func(uint32) (string, error) {
		first, err := randomSeat(game.seats)
		if err != nil {
			return "", err
		}
		initial, err := game.engine.New(first)
		if err != nil {
			return "", err
		}
		state := pvpAiState{Level: req.Level, Board: initial.Data, ToMove: initial.ToMove, Winner: -1}
		if _, err := state.aiReply(c.Request.Context(), game); err != nil {
			return "", err
		}
		data, err := common.Marshal(state)
		return string(data), err
	})
	if session == nil {
		return
	}
	view, err := pvpAiView(game, session)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	common.ApiSuccess(c, gin.H{"session": view})
}

// loadPvpAiSession 读出进行中的一局人机对战；已经结束时回应最后的局面与结算结果。返回 nil 时已写好响应。
func loadPvpAiSession(c *gin.Context, game *pvpGame, rule operation_setting.SkillRule, sessionId int) (*model.GameSession, *pvpAiState) {
	session, err := model.GetUserGameSession(c.GetInt("id"), pvpAiGame(game.key), sessionId)
	if errors.Is(err, model.ErrGameSessionNotFound) {
		common.ApiErrorI18n(c, i18n.MsgGameSessionNotFound)
		return nil, nil
	}
	if err != nil {
		common.ApiError(c, err)
		return nil, nil
	}
	if session.Status != model.GameSessionStatusPlaying {
		respondPvpAiSettled(c, game, rule, session, nil, nil, nil)
		return nil, nil
	}
	if common.GetTimestamp()-session.CreatedAt > skillSessionTTL {
		common.ApiErrorI18n(c, i18n.MsgGameSessionExpired)
		return nil, nil
	}
	var state pvpAiState
	if err := common.UnmarshalJsonStr(session.State, &state); err != nil {
		common.ApiError(c, err)
		return nil, nil
	}
	return session, &state
}

// respondPvpAiSettled 回应一局已经结束的人机对战：最后的局面加上结算结果。result 为空时按对局记录重新组装。
func respondPvpAiSettled(c *gin.Context, game *pvpGame, rule operation_setting.SkillRule, session *model.GameSession, result gin.H, aiMove json.RawMessage, extra gin.H) {
	var err error
	if result == nil {
		if result, err = skillSettledView(c, session, rule); err != nil {
			common.ApiError(c, err)
			return
		}
	}
	view, err := pvpAiView(game, session)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	response := gin.H{"session": view, "ai_move": aiMove, "result": result}
	for key, value := range extra {
		response[key] = value
	}
	common.ApiSuccess(c, response)
}

// settlePvpAi 结算结束的一局人机对战：赢了按难度领奖，输了或和棋成绩为 0，seconds 只计已验证的玩家操作时长。extra 是
// 附加在成功响应里的字段(求和时告诉页面电脑接不接受)。
func settlePvpAi(c *gin.Context, game *pvpGame, rule operation_setting.SkillRule, session *model.GameSession, state *pvpAiState, aiMove json.RawMessage, seconds int, extra gin.H) {
	data, err := common.Marshal(state)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	score := 0
	if state.Result == "win" {
		score = state.Level
	}
	result := settleSkillSession(c, game.name+"人机对战", rule, session, skillOutcome{
		Score:   score,
		Seconds: seconds,
		Detail:  pvpAiDetail{Level: state.Level, Winner: state.Winner, Result: state.Result, Moves: state.Moves},
		State:   string(data),
	})
	if result == nil {
		return
	}
	session.Status, session.State = model.GameSessionStatusFinished, string(data)
	respondPvpAiSettled(c, game, rule, session, result, aiMove, extra)
}

// movePvpAi 玩家走一步，没结束时 AI 接着走，都在这一个请求里完成。
func movePvpAi(c *gin.Context, game *pvpGame) {
	rule, ok := pvpAiRule(c, game)
	if !ok {
		return
	}
	var req pvpAiMoveRequest
	if err := decodeGameRequest(c, &req); err != nil || len(req.Move) == 0 {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	session, state := loadPvpAiSession(c, game, rule, req.SessionId)
	if session == nil {
		return
	}
	if req.Version != session.Version {
		common.ApiErrorI18n(c, i18n.MsgGameRoundChanged)
		return
	}
	if state.ToMove != 0 {
		common.ApiErrorI18n(c, i18n.MsgGameRoomNotYourTurn)
		return
	}
	next, err := game.engine.Play(state.Board, 0, req.Move)
	if err != nil {
		respondGameRoomError(c, err)
		return
	}
	if game.table != nil {
		state.Actions = []pvpAiAction{{Seat: 0, Move: req.Move}}
	}
	if err := state.apply(game, next); err != nil {
		common.ApiError(c, err)
		return
	}
	aiMove, err := state.aiReply(c.Request.Context(), game)
	if err != nil {
		if errors.Is(err, context.Canceled) || c.Request.Context().Err() != nil {
			return
		}
		common.SysError(fmt.Sprintf("%s ai failed in session %d: %v", game.key, session.Id, err))
		common.ApiErrorI18n(c, i18n.MsgGamePlayFailed)
		return
	}
	if state.Over {
		settlePvpAi(c, game, rule, session, state, aiMove, session.PlayedSeconds(common.GetTimestamp()), nil)
		return
	}
	data, err := common.Marshal(state)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	if err := model.UpdateGameSessionState(session, string(data), ""); err != nil {
		respondGameError(c, pvpAiGame(game.key), err)
		return
	}
	view, err := pvpAiView(game, session)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	common.ApiSuccess(c, gin.H{"session": view, "ai_move": aiMove})
}

// undoPvpAi 悔棋：撤回玩家上一步和电脑的应着，又轮到玩家走。电脑总是同意，费用和房间对局一样按次数收，和新局面在同一个
// 事务里扣下。
func undoPvpAi(c *gin.Context, game *pvpGame) {
	rule, ok := pvpAiRule(c, game)
	if !ok {
		return
	}
	undo := game.engine.(pvpUndoable)
	var req pvpAiMoveRequest
	if err := decodeGameRequest(c, &req); err != nil {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	session, state := loadPvpAiSession(c, game, rule, req.SessionId)
	if session == nil {
		return
	}
	if req.Version != session.Version {
		common.ApiErrorI18n(c, i18n.MsgGameRoundChanged)
		return
	}
	if state.ToMove != 0 {
		common.ApiErrorI18n(c, i18n.MsgGameRoomNotYourTurn)
		return
	}
	asked, _, err := undo.UndoAsk(state.Board, 0)
	if err != nil {
		respondGameRoomError(c, err)
		return
	}
	answer, err := undo.UndoAnswer(asked.Data, 1, true)
	if err != nil {
		respondGameRoomError(c, err)
		return
	}
	state.Board, state.ToMove, state.Winner = answer.State.Data, answer.State.ToMove, -1
	state.Moves = max(state.Moves-answer.Steps, 0)
	data, err := common.Marshal(state)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	balance, err := model.ChargeGameSessionState(session, string(data), answer.Cost, "undo")
	if err != nil {
		respondGameError(c, pvpAiGame(game.key), err)
		return
	}
	view, err := pvpAiView(game, session)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	common.ApiSuccess(c, gin.H{"session": view, "balance": balance})
}

// drawPvpAi 向电脑提议和棋。电脑按自己的判断回应：明显占优时不接受，玩家接着下；其余情况接受，这局按和棋结算(成绩 0，
// 不发奖励)。接受与拒绝都走引擎的 DrawAnswer，和房间对局里对手回应求和是同一套规则。
func drawPvpAi(c *gin.Context, game *pvpGame) {
	rule, ok := pvpAiRule(c, game)
	if !ok {
		return
	}
	draw := game.engine.(pvpDrawable)
	judge, ok := game.engine.(pvpDrawAi)
	if !ok {
		common.ApiErrorI18n(c, i18n.MsgGameDrawUnsupported)
		return
	}
	var req pvpAiMoveRequest
	if err := decodeGameRequest(c, &req); err != nil {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	session, state := loadPvpAiSession(c, game, rule, req.SessionId)
	if session == nil {
		return
	}
	if req.Version != session.Version {
		common.ApiErrorI18n(c, i18n.MsgGameRoundChanged)
		return
	}
	if state.Over || state.ToMove != 0 {
		common.ApiErrorI18n(c, i18n.MsgGameDrawUnavailable)
		return
	}
	asked, err := draw.DrawOffer(state.Board, 0)
	if err != nil {
		respondGameRoomError(c, err)
		return
	}
	accept, err := judge.AiAcceptsDraw(asked.Data, 1)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	answered, err := draw.DrawAnswer(asked.Data, 1, accept)
	if err != nil {
		respondGameRoomError(c, err)
		return
	}
	if !answered.Over {
		// 电脑不接受，请求已经撤回，玩家接着下。
		view, err := pvpAiView(game, session)
		if err != nil {
			common.ApiError(c, err)
			return
		}
		common.ApiSuccess(c, gin.H{"accepted": false, "session": view})
		return
	}
	state.Board, state.Over, state.Winner, state.Result = answered.Data, true, -1, "draw"
	// 求和不是走棋，只保留之前合法操作已经计入的时长。
	settlePvpAi(c, game, rule, session, state, nil, session.PlaySeconds, gin.H{"accepted": true})
}

// respondPvpAiHint 同时返回已保存的提示、局面与余额，首次成功和重试恢复使用同一个响应。
func respondPvpAiHint(c *gin.Context, game *pvpGame, session *model.GameSession, hint json.RawMessage) {
	view, err := pvpAiView(game, session)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	account, err := model.GetGameCoinAccount(session.UserId)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	common.ApiSuccess(c, gin.H{"hint": hint, "session": view, "balance": account.Balance})
}

// hintPvpAi 优先返回当前局面已保存的提示；首次分析把结果、次数与费用一起提交，重试不重复收费。
func hintPvpAi(c *gin.Context, game *pvpGame) {
	rule, ok := pvpAiRule(c, game)
	if !ok {
		return
	}
	hintEngine, ok := game.engine.(pvpHintAi)
	if !ok {
		common.ApiErrorI18n(c, i18n.MsgGameHintUnsupported)
		return
	}
	var req pvpAiMoveRequest
	if err := decodeGameRequest(c, &req); err != nil {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	session, state := loadPvpAiSession(c, game, rule, req.SessionId)
	if session == nil {
		return
	}
	// 已提交提示的旧版本重试是读取操作：返回当前局面已保存的结果，不再计算或收费。
	cached, err := hintEngine.CachedHint(state.Board, 0)
	if err != nil {
		respondGameRoomError(c, err)
		return
	}
	if !state.Over && len(cached) > 0 {
		respondPvpAiHint(c, game, session, cached)
		return
	}
	if req.Version != session.Version {
		common.ApiErrorI18n(c, i18n.MsgGameRoundChanged)
		return
	}
	if state.Over || state.ToMove != 0 {
		common.ApiErrorI18n(c, i18n.MsgGameHintUnavailable)
		return
	}
	// 一次分析要占满一个 CPU 核几百毫秒，和 AI 走棋排队同一份额度，人多时不会把服务器压满。
	ctx := c.Request.Context()
	if !acquirePvpAiSlot(ctx) {
		if ctx.Err() != nil {
			return
		}
		common.ApiErrorI18n(c, i18n.MsgGamePlayFailed)
		return
	}
	defer releasePvpAiSlot()
	var answered pvpHint
	if contextual, ok := hintEngine.(pvpContextHintAi); ok {
		answered, err = contextual.HintContext(ctx, state.Board, 0)
	} else {
		answered, err = hintEngine.Hint(state.Board, 0)
	}
	// 已经取消的分析不能消耗免费次数或游戏币，即使引擎恰好已经算完。
	if ctx.Err() != nil {
		return
	}
	if err != nil {
		if errors.Is(err, errPvpHintUnavailable) {
			common.ApiErrorI18n(c, i18n.MsgGameHintUnavailable)
			return
		}
		respondGameRoomError(c, err)
		return
	}
	state.Board = answered.State.Data
	data, err := common.Marshal(state)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	if ctx.Err() != nil {
		return
	}
	_, err = model.ChargeGameSessionState(session, string(data), answered.Cost, "hint")
	if errors.Is(err, model.ErrGameRoundChanged) {
		// 并发的另一份提示可能已先提交；只返回它保存的当前分析，不用本次计算结果补写或补收费。
		current, readErr := model.GetUserGameSession(session.UserId, session.Game, session.Id)
		if readErr != nil {
			respondGameError(c, pvpAiGame(game.key), readErr)
			return
		}
		var latest pvpAiState
		if decodeErr := common.UnmarshalJsonStr(current.State, &latest); decodeErr != nil {
			respondGameError(c, pvpAiGame(game.key), decodeErr)
			return
		}
		if current.Status != model.GameSessionStatusPlaying || latest.Over {
			respondGameError(c, pvpAiGame(game.key), err)
			return
		}
		hint, hintErr := hintEngine.CachedHint(latest.Board, 0)
		if hintErr != nil {
			respondGameError(c, pvpAiGame(game.key), hintErr)
			return
		}
		if len(hint) > 0 {
			respondPvpAiHint(c, game, current, hint)
			return
		}
	}
	if err != nil {
		respondGameError(c, pvpAiGame(game.key), err)
		return
	}
	respondPvpAiHint(c, game, session, answered.Hint)
}

// resignPvpAi 认输，这局按输了结算。
func resignPvpAi(c *gin.Context, game *pvpGame) {
	rule, ok := pvpAiRule(c, game)
	if !ok {
		return
	}
	var req pvpAiMoveRequest
	if err := decodeGameRequest(c, &req); err != nil {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	session, state := loadPvpAiSession(c, game, rule, req.SessionId)
	if session == nil {
		return
	}
	state.Over, state.Winner, state.Result = true, 1, "loss"
	// 认输不是走棋，只保留之前合法操作已经计入的时长，开局或末步之后的挂机时间不算。
	settlePvpAi(c, game, rule, session, state, nil, session.PlaySeconds, nil)
}
