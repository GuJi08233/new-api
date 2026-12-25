package controller

import (
	"context"
	"crypto/rand"
	"encoding/json"
	"errors"
	"fmt"
	"math/big"
	"slices"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/middleware"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/setting/operation_setting"

	"github.com/gin-gonic/gin"
)

// 对战游戏的公共流程：房间的开设、加入、快速匹配、长轮询、落子、认输、超时判负与取消，以及和服务端 AI 的人机对战。
// 各游戏只提供规则引擎(pvpEngine)，在自己的文件里用 registerPvpGame 登记。

const (
	// pvpPollTimeout 是一次长轮询最多等多久，远低于常见反向代理的空闲超时。
	pvpPollTimeout = 25 * time.Second
	// pvpPollInterval 是 gameRoomWatchers 读库查看房间版本的间隔：本进程内的变化会立即唤醒，别的节点上的变化靠它发现。
	pvpPollInterval = time.Second
	// pvpWaitingSeconds 是房间等待对手的最长时间，过了就关闭并退回押注。
	pvpWaitingSeconds = 30 * 60
	// pvpReadySeconds 是五子棋友谊赛满员后开局前的准备确认窗口时长。
	pvpReadySeconds   = 15
	pvpLobbyLimit     = 50
	pvpRecentLimit    = 10
	pvpRoomCodeLength = 8
	// bcrypt 最多接受 72 字节，按 UTF-8 字节数校验，避免密码被截断。
	pvpRoomPasswordMaxBytes = 72
	// pvpAiLevels 是人机对战的难度数：1 简单、2 普通、3 困难。
	pvpAiLevels = 3
	// pvpAiMaxReplies 是 AI 一次最多连走几步，远多于任何一盘棋的步数。
	pvpAiMaxReplies = 400
	// pvpMoveAttempts 是双方同时出招时一招最多尝试写入几次。
	pvpMoveAttempts = 3
	// pvpAutoMoveSeconds 是托管中的座位轮到时，AI 替他走之前留出的秒数，让桌上的人看清上一手。
	pvpAutoMoveSeconds = 2
	// pvpAutoLevel 是托管用的 AI 难度(普通)。
	pvpAutoLevel = 2
)

// pvpEngine 是一个对战游戏的规则引擎。状态以 JSON 保存在房间或人机对局里，引擎只负责解释它。
// 房间座位 0 是房主，桌人数由游戏声明；人机对战里玩家坐座位 0，其余座位都是 AI。
type pvpEngine interface {
	// New 返回开局状态，first 是先走的座位。
	New(first int) (pvpState, error)
	// Play 让 seat 走一步。不是它走、走法不合规则时返回 errPvpIllegalMove。
	Play(state []byte, seat int, move json.RawMessage) (pvpState, error)
	// View 返回给 seat 看的状态，隐藏对手还没公开的信息；seat 为 -1 表示旁观者。
	View(state []byte, seat int) (any, error)
	// AiMove 为 seat 选一步，level 为 1 到 pvpAiLevels，只能用 seat 看得到的信息。不支持人机对战的游戏返回错误。多人游戏的
	// 托管也用它替超时的玩家走，要在几毫秒内算完。
	AiMove(state []byte, seat int, level int) (json.RawMessage, error)
}

// pvpContextAi 让需要搜索的引擎在请求取消后及时停止计算；轻量引擎继续使用 AiMove。
type pvpContextAi interface {
	AiMoveContext(ctx context.Context, state []byte, seat int, level int) (json.RawMessage, error)
}

// pvpState 是引擎给出的一个局面。
type pvpState struct {
	Data []byte
	// ToMove 是轮到哪个座位走，-1 表示同时出招。
	ToMove int
	Over   bool
	// Winner 是 Over 时的赢家座位，-1 表示平局；多人游戏里是先结束的座位，每个座位的输赢由 pvpMultiplayer.Scores 给出。
	Winner int
}

var errPvpIllegalMove = errors.New("illegal move")

// 悔棋的几种拒绝：没有自己走过的棋可撤或棋局已经结束、已经有一个请求在等、刚被拒绝过、没有等自己回应的请求。
var (
	errPvpUndoUnavailable = errors.New("nothing to undo")
	errPvpUndoPending     = errors.New("undo request pending")
	errPvpUndoDeclined    = errors.New("undo request declined")
	errPvpUndoNoRequest   = errors.New("no undo request to answer")
)

// pvpSimultaneous 由双方同时出招的引擎实现(石头剪刀布)。对手先出招只改变玩家看不到的状态，玩家的一招不取决于它，
// 由引擎按回合核对，所以落子不要求带着最新的房间版本；两人几乎同时提交、后写的一方撞上版本冲突时重新读出房间再走一次。
type pvpSimultaneous interface {
	simultaneous()
}

// pvpDuel 由双人对战的引擎实现：一方超时或认输判负。
type pvpDuel interface {
	// Timeout 返回轮到走的一方超时之后的赢家座位，-1 表示平局(例如双方同时出招都没出)。
	Timeout(state []byte) (int, error)
}

// pvpUndoable 由支持悔棋的双人对战引擎实现(象棋、五子棋、四子棋、黑白棋、点格棋)。一方提出，另一方同意后撤回到提出的一方上一次走棋之前，人机对战里电脑
// 总是同意；悔棋的次数与费用由引擎记在局面里。
type pvpUndoable interface {
	// UndoAsk 记下 seat 想悔棋，返回对方同意之后要收 seat 多少游戏币。不能悔棋时返回 errPvpUndo* 之一。
	UndoAsk(state []byte, seat int) (pvpState, model.GameCoins, error)
	// UndoAnswer 让 seat 回应对方的悔棋请求，accept 为真时撤回棋步。
	UndoAnswer(state []byte, seat int, accept bool) (pvpUndo, error)
}

// pvpUndo 是回应悔棋请求之后的局面。同意时 Payer 是提出悔棋的座位，Cost 是要收他的游戏币(免费时为 0)，Steps 是撤回了几步；
// 拒绝时 Payer 为 -1。
type pvpUndo struct {
	State pvpState
	Payer int
	Cost  model.GameCoins
	Steps int
}

// pvpDrawable 由支持求和的双人对战引擎实现(象棋)。一方提出、另一方同意时这局按和棋结束，房间结算走 draw。求和本身不
// 收游戏币也不改动棋局；同一时间只能有一个请求在等回应。
type pvpDrawable interface {
	// DrawOffer 记下 seat 提议和棋，等对方回应。对局已经结束、已有请求在等回应时返回错误。
	DrawOffer(state []byte, seat int) (pvpState, error)
	// DrawAnswer 让 seat 回应对方的求和请求，accept 为真时这局按和棋结束；拒绝时只清掉请求。
	DrawAnswer(state []byte, seat int, accept bool) (pvpState, error)
}

// pvpDrawAi 由能自己判断要不要接受和棋的引擎实现(象棋)。人机对战里玩家提议和棋时用它替电脑决定，只有电脑确实占优时才
// 拒绝。
type pvpDrawAi interface {
	// AiAcceptsDraw 让 seat 这个 AI 座位判断要不要接受对方的求和。看不清胜负、落后或已经难分胜负时接受。
	AiAcceptsDraw(state []byte, seat int) (bool, error)
}

// pvpHintAi 由能在人机对战里给玩家提示的引擎实现(象棋、五子棋、四子棋、黑白棋、点格棋)。提示只为轮到走的玩家分析局面，不会出现在押注房间里：那里有真人
// 对手，给出引擎的判断等于让一方看别人的棋。前几次免费，之后按次收游戏币。
type pvpHintAi interface {
	// HintStatus 返回 seat 现在能不能用提示、还剩几次免费、已经用了几次、下一次要花多少游戏币。
	HintStatus(state []byte, seat int) (pvpHintStatus, error)
	// CachedHint 返回当前局面已经取得的分析；读取不消耗次数或游戏币，没有时返回 nil。
	CachedHint(state []byte, seat int) (json.RawMessage, error)
	// Hint 为 seat 分析当前局面，返回提示本身、记下次数之后的新局面，以及这一次的收费(免费时为 0)。
	Hint(state []byte, seat int) (pvpHint, error)
}

type pvpContextHintAi interface {
	HintContext(ctx context.Context, state []byte, seat int) (pvpHint, error)
}

// pvpHintStatus 是一个座位此刻的提示额度：能不能用、还剩几次免费、已经用了几次、下一次要花多少游戏币。
type pvpHintStatus struct {
	Available bool            `json:"available"`
	FreeLeft  int             `json:"free_left"`
	Used      int             `json:"used"`
	Cost      model.GameCoins `json:"cost"`
}

// pvpHint 是一次提示的结果：Hint 是给页面看的分析内容，State 是记下次数之后的局面，Cost 是这一次要收的游戏币。
type pvpHint struct {
	Hint  json.RawMessage
	State pvpState
	Cost  model.GameCoins
}

// errPvpHintUnavailable 表示现在没有可以提示的着法：对局已经结束，或还没轮到这个人走。
var errPvpHintUnavailable = errors.New("hint unavailable")

// pvpMultiplayer 由多人对战的引擎实现。一个人超时不判他的队伍输(队友没有过错)，而是转为托管、由 AI 替他走，多人对局也不能
// 认输，要离开可以托管。
type pvpMultiplayer interface {
	// Seats 是桌人数，坐满才开局。
	Seats() int
	// MaxLoss 是一个座位最多输掉几倍押注：入座时按它押下游戏币，结算时退回没输掉的部分。
	MaxLoss() int
	// Scores 返回自然结束的一局里每个座位输赢几倍押注，合计为 0。
	Scores(state []byte) ([]int, error)
}

// pvpGame 是登记过的一个对战游戏。name 是写进审计日志的游戏名。duel 与 table 有且只有一个不为空。
type pvpGame struct {
	key    string
	name   string
	engine pvpEngine
	duel   pvpDuel
	table  pvpMultiplayer
	seats  int
	// maxLoss 是一个座位最多输掉几倍押注，双人对战是 1。
	maxLoss int
}

var pvpGames = map[string]*pvpGame{}

// pvpAiGame 是人机对战的对局与计数用的游戏标识，和房间对战的输赢计数分开。
func pvpAiGame(game string) string {
	return game + "_ai"
}

// registerPvpGame 登记一个对战游戏：房间接口按房间的游戏找到引擎，人机对战的接口挂在 /api/game/<key>/ai 下。
func registerPvpGame(key string, name string, engine pvpEngine) {
	game := &pvpGame{key: key, name: name, engine: engine, seats: 2, maxLoss: 1}
	if table, ok := engine.(pvpMultiplayer); ok {
		game.table, game.seats, game.maxLoss = table, table.Seats(), table.MaxLoss()
	} else if duel, ok := engine.(pvpDuel); ok {
		game.duel = duel
	}
	if game.duel == nil && game.table == nil || game.seats < 2 || game.seats > model.GameRoomMaxSeats || game.maxLoss < 1 {
		panic("invalid pvp game: " + key)
	}
	pvpGames[key] = game
	registerGame(&gameDefinition{
		Key:  key,
		Kind: operation_setting.GameKindPvp,
		Info: func(ctx *gameContext) (gin.H, error) {
			return pvpInfo(ctx, game)
		},
		Summarize: func(ctx *gameContext, summary gin.H, counts gameDayCounts) {
			rule, _ := ctx.Setting.PvpRuleOf(key)
			ai := pvpAiGame(key)
			user := counts.user[ai]
			summary["ai_enabled"] = rule.Ai.Enabled
			summary["ai_daily_rewards"] = rule.Ai.DailyRewards
			summary["ai_rewards_today"] = max(user.FreePlays, counts.ip[ai].FreePlays)
			summary["ai_earned_today"] = user.Coins
			summary["ai_seconds_today"] = user.Seconds
			summary["ai_pending_reward"] = user.PendingReward
			summary["ai_min_seconds_per_coin"] = rule.Ai.MinSecondsPerCoin
			summary["waiting_rooms"] = ctx.waitingRooms()[key]
			summary["seats"] = game.seats
		},
		Resumable: func(ctx *gameContext) bool {
			// 游戏中心列表要给每个关闭的对战游戏问一遍，查的都是玩家所有进行中的房间：同一个请求里只查一次。
			cached, ok := ctx.Get("game_active_rooms")
			if !ok {
				active, err := model.GetUserActiveGameRooms(ctx.UserId)
				if err != nil {
					return false
				}
				cached = active
				ctx.Set("game_active_rooms", active)
			}
			for _, room := range cached.([]*model.GameRoom) {
				if room.Game == key {
					return true
				}
			}
			return false
		},
		Routes: func(group *gin.RouterGroup) {
			group.GET("/ai", middleware.GamePollRateLimit("pvp-ai-state"), func(c *gin.Context) { getPvpAi(c, game) })
			group.POST("/ai/start", middleware.GamePlayRateLimit(key+"-ai-start"), func(c *gin.Context) { startPvpAi(c, game) })
			group.POST("/ai/move", middleware.GameAiRateLimit(key+"-ai-move"), func(c *gin.Context) { movePvpAi(c, game) })
			group.POST("/ai/resign", middleware.GamePlayRateLimit(key+"-ai-resign"), func(c *gin.Context) { resignPvpAi(c, game) })
			if _, ok := engine.(pvpUndoable); ok {
				group.POST("/ai/undo", middleware.GamePlayRateLimit(key+"-ai-undo"), func(c *gin.Context) { undoPvpAi(c, game) })
			}
			if _, ok := engine.(pvpDrawable); ok {
				group.POST("/ai/draw", middleware.GamePlayRateLimit(key+"-ai-draw"), func(c *gin.Context) { drawPvpAi(c, game) })
			}
			if _, ok := engine.(pvpHintAi); ok {
				group.POST("/ai/hint", middleware.GameAiRateLimit(key+"-ai-hint"), func(c *gin.Context) { hintPvpAi(c, game) })
			}
		},
	})
}

// waitingRooms 返回各对战游戏在大厅里等待对手的公开房间数，同一个请求里只查一次。
func (ctx *gameContext) waitingRooms() map[string]int {
	if cached, ok := ctx.Get("game_waiting_rooms"); ok {
		return cached.(map[string]int)
	}
	counts, err := model.CountWaitingGameRooms()
	if err != nil {
		common.SysError(fmt.Sprintf("failed to count game rooms: %v", err))
	}
	ctx.Set("game_waiting_rooms", counts)
	return counts
}

// randomSeat 用密码学安全的随机数决定先走的座位。
func randomSeat(seats int) (int, error) {
	n, err := rand.Int(rand.Reader, big.NewInt(int64(seats)))
	if err != nil {
		return 0, err
	}
	return int(n.Int64()), nil
}

// resolveGameRoom 处理到期的房间：对局中这一步已超时的，双人对战判超时一方负，多人对战由 AI 替他走并转为托管；等太久没人
// 加入的关闭并退回押注。房间有变化时返回 true，room 已更新为最新状态。
func resolveGameRoom(ctx context.Context, room *model.GameRoom) (bool, error) {
	now := common.GetTimestamp()
	var err error
	switch {
	case room.Status == model.GameRoomStatusPlaying && room.Deadline > 0 && now > room.Deadline:
		game := pvpGames[room.Game]
		if game == nil {
			return false, fmt.Errorf("unknown pvp game %s", room.Game)
		}
		if game.table != nil {
			err = autoPlayGameRoom(ctx, room, game)
			break
		}
		winnerSeat, timeoutErr := game.duel.Timeout([]byte(room.State))
		if timeoutErr != nil {
			return false, timeoutErr
		}
		err = finishPvpRoom(room, game, duelScores(winnerSeat), model.GameRoomEndTimeout, room.State)
	case room.IsReadyPending() && now > room.Deadline:
		err = model.CancelGameRoom(room, model.GameRoomEndReadyTimeout)
	case room.Status == model.GameRoomStatusWaiting && now-room.CreatedAt > pvpWaitingSeconds:
		err = model.CancelGameRoom(room, model.GameRoomEndExpired)
	default:
		return false, nil
	}
	if errors.Is(err, model.ErrGameRoomChanged) {
		// 另一个请求刚处理过，读出最新状态。
		latest, readErr := model.GetGameRoom(room.Id)
		if readErr != nil {
			return false, readErr
		}
		*room = *latest
		return true, nil
	}
	if err != nil {
		return false, err
	}
	gameRoomWatch.notify(room.Id)
	return true, nil
}

// autoPlayGameRoom 让 AI 替这一步超时的座位走，并把这个座位转为托管：之后轮到它时 pvpAutoMoveSeconds 秒后由 AI 替他走，
// 玩家自己走一步或取消托管就恢复。所有座位都在托管时桌上已经没人在玩，一口气替他们下完。AI 出错(不应发生)时这一局作废，
// 按平局退回所有人的押注，房间不会卡住、押注不会一直锁着；请求取消时中止本次处理而不误判平局。
func autoPlayGameRoom(ctx context.Context, room *model.GameRoom, game *pvpGame) error {
	next := pvpState{Data: []byte(room.State), ToMove: room.ToMove}
	auto, everyone := room.AutoSeats, 1<<room.Seats-1
	for moves := 0; ; moves++ {
		if err := ctx.Err(); err != nil {
			return err
		}
		seat := next.ToMove
		var err error
		if seat < 0 || seat >= room.Seats || moves == pvpAiMaxReplies {
			err = fmt.Errorf("seat %d to move after %d auto moves", seat, moves)
		} else {
			var move json.RawMessage
			if contextual, ok := game.engine.(pvpContextAi); ok {
				move, err = contextual.AiMoveContext(ctx, next.Data, seat, pvpAutoLevel)
			} else {
				move, err = game.engine.AiMove(next.Data, seat, pvpAutoLevel)
			}
			if err == nil {
				next, err = game.engine.Play(next.Data, seat, move)
			}
		}
		if err != nil {
			if errors.Is(err, context.Canceled) || errors.Is(err, context.DeadlineExceeded) {
				return err
			}
			common.SysError(fmt.Sprintf("auto play failed in game room %d: %v", room.Id, err))
			return finishPvpRoom(room, game, make([]int, room.Seats), model.GameRoomEndDraw, room.State)
		}
		auto |= 1 << seat
		if next.Over {
			return settlePvpRoom(room, game, next)
		}
		if auto != everyone {
			deadline := common.GetTimestamp() + pvpMoveSeconds(room, next.ToMove, auto)
			return model.UpdateGameRoomState(room, string(next.Data), next.ToMove, deadline, auto)
		}
	}
}

// pvpMoveSeconds 是轮到 toMove 时这一步有几秒：托管中的座位 pvpAutoMoveSeconds 秒后由 AI 替他走，其他座位有完整的每步限时。
// 房间的截止时间总是这一步开始的时间加上它，打开或取消托管时据此算回这一步从哪里开始。
func pvpMoveSeconds(room *model.GameRoom, toMove int, autoSeats int) int64 {
	if toMove >= 0 && autoSeats&(1<<toMove) != 0 {
		return pvpAutoMoveSeconds
	}
	return int64(room.MoveSeconds)
}

// scores 返回自然结束的一局里每个座位输赢几倍押注：多人对战由规则给出，双人对战见 duelScores。
func (g *pvpGame) scores(next pvpState) ([]int, error) {
	if g.table != nil {
		return g.table.Scores(next.Data)
	}
	return duelScores(next.Winner), nil
}

// duelScores 是双人对战 winner 获胜时双方输赢几倍押注：赢家 1、输家 -1，winner 为 -1 是平局。
func duelScores(winner int) []int {
	scores := make([]int, 2)
	if winner >= 0 {
		scores[winner], scores[1-winner] = 1, -1
	}
	return scores
}

// settlePvpRoom 结算按规则下完的一局，有人赢时结束原因是 win，否则是 draw。
func settlePvpRoom(room *model.GameRoom, game *pvpGame, next pvpState) error {
	scores, err := game.scores(next)
	if err != nil {
		return err
	}
	reason := model.GameRoomEndDraw
	if slices.ContainsFunc(scores, func(score int) bool { return score > 0 }) {
		reason = model.GameRoomEndWin
	}
	return finishPvpRoom(room, game, scores, reason, string(next.Data))
}

// finishPvpRoom 结束对局并结算：scores 是每个座位输赢几倍押注，合计为 0，为正的座位获胜，全为 0 是平局。一个座位最多输掉
// game.maxLoss 倍(入座时押下的)，规则给出的分数越界时拒绝结算。
func finishPvpRoom(room *model.GameRoom, game *pvpGame, scores []int, reason string, state string) error {
	if room.Seats != game.seats || len(scores) != room.Seats {
		return errors.New("invalid game room result")
	}
	result := model.GameRoomResult{Nets: make([]model.GameCoins, room.Seats), WinnerSeat: -1}
	for seat, score := range scores {
		if score < -game.maxLoss || score > game.maxLoss*(room.Seats-1) {
			return fmt.Errorf("game room score %d out of range", score)
		}
		absScore := score
		if absScore < 0 {
			absScore = -absScore
		}
		mag, err := safeWagerMul(room.Stake, absScore)
		if err != nil {
			return err
		}
		if score < 0 {
			result.Nets[seat] = -mag
		} else {
			result.Nets[seat] = mag
		}
		if score > 0 {
			result.Winners = append(result.Winners, seat)
			if result.WinnerSeat < 0 || score > scores[result.WinnerSeat] {
				result.WinnerSeat = seat
			}
		}
	}
	return model.FinishGameRoom(room, result, reason, state, gameCenterDay())
}

func requestCtxOrBackground(c *gin.Context) context.Context {
	if c != nil && c.Request != nil {
		return c.Request.Context()
	}
	return context.Background()
}

// pvpInfo 返回对战游戏页的信息：规则、大厅、最近的对局，以及人机对战的领奖规则、进度与进行中的一局。
func pvpInfo(ctx *gameContext, game *pvpGame) (gin.H, error) {
	rule, _ := ctx.Setting.PvpRuleOf(game.key)
	lobby, err := pvpLobby(requestCtxOrBackground(ctx.Context), ctx.UserId, game.key)
	if err != nil {
		return nil, err
	}
	recent, err := pvpRecentRooms(ctx.UserId, game.key)
	if err != nil {
		return nil, err
	}
	info := gin.H{
		"rule": gin.H{
			"seats":        game.seats,
			"max_loss":     game.maxLoss,
			"max_stake":    rule.MaxStake,
			"rake_percent": rule.RakePercent,
			"move_seconds": rule.MoveSeconds,
			"ai_enabled":   rule.Ai.Enabled,
		},
		"lobby":  lobby,
		"recent": recent,
	}
	if rule.Ai.Enabled {
		ai, err := skillInfo(ctx, pvpAiGame(game.key), rule.Ai)
		if err != nil {
			return nil, err
		}
		session, err := model.GetPlayingGameSession(ctx.UserId, pvpAiGame(game.key))
		if err != nil {
			return nil, err
		}
		// 过期的一局已经走不了也认不了输，不再恢复，玩家直接回到大厅。
		if session != nil && common.GetTimestamp()-session.CreatedAt <= skillSessionTTL {
			if ai["session"], err = pvpAiView(game, session); err != nil {
				return nil, err
			}
		}
		info["ai"] = ai
	}
	return info, nil
}
