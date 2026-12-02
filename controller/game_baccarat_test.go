package controller

import (
	"net/http"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/baccarat"
	"github.com/QuantumNous/new-api/pkg/horserace"
	"github.com/QuantumNous/new-api/pkg/keno"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// dealBaccaratAs 让接下来的牌局都按 result 结算。
func dealBaccaratAs(t *testing.T, result baccarat.Result) {
	t.Helper()
	previous := playBaccarat
	playBaccarat = func() (baccarat.Result, error) { return result, nil }
	t.Cleanup(func() { playBaccarat = previous })
}

// 百家乐一次押多处：庄赢按 1.95 倍派彩，和局时押闲、押庄退回本金，和 9 倍，对子 12 倍。同一处押两次、合计超过上限、
// 不认识的位置都被拒绝，不扣游戏币。
func TestDealBaccaratPaysEverySpot(t *testing.T) {
	env := newGameTestEnv(t, gameSetting(func(s *operation_setting.GameSetting) {
		s.Baccarat = operation_setting.WagerRule{Enabled: true, MaxBet: 10}
	}))
	player := env.player(100, gameTestIpA)
	info := player.ok(http.MethodGet, "/api/game/baccarat", nil)
	assert.Len(t, info["spots"], len(baccarat.Spots))
	assert.InDelta(t, baccarat.Payback[baccarat.Banker], info["payback"].(map[string]any)[baccarat.Banker], 1e-9)

	for _, bets := range [][]map[string]any{
		{{"spot": baccarat.Player, "amount": 1}, {"spot": baccarat.Player, "amount": 1}},
		{{"spot": baccarat.Player, "amount": 6}, {"spot": baccarat.Banker, "amount": 5}},
		{{"spot": "dragon", "amount": 1}},
		{},
	} {
		player.fails(http.MethodPost, "/api/game/baccarat/deal", map[string]any{"bets": bets})
	}
	assert.Equal(t, 100.0, player.balance())

	dealBaccaratAs(t, baccarat.Result{Winner: baccarat.Banker, BankerPair: true})
	won := player.ok(http.MethodPost, "/api/game/baccarat/deal", map[string]any{"bets": []map[string]any{
		{"spot": baccarat.Banker, "amount": 2},
		{"spot": baccarat.Player, "amount": 3},
		{"spot": baccarat.BankerPair, "amount": 1},
	}})
	assert.Equal(t, 6.0, won["bet"])
	assert.Equal(t, 15.9, won["win"], "庄 2×1.95 + 庄对 1×12")
	assert.Equal(t, 109.9, player.balance())

	dealBaccaratAs(t, baccarat.Result{Winner: baccarat.Tie})
	tie := player.ok(http.MethodPost, "/api/game/baccarat/deal", map[string]any{"bets": []map[string]any{
		{"spot": baccarat.Player, "amount": 4},
		{"spot": baccarat.Tie, "amount": 1},
	}})
	assert.Equal(t, 13.0, tie["win"], "押闲退回 4，和 1×9")
	bets := tie["bets"].([]any)
	require.Len(t, bets, 2)
	assert.Equal(t, 4.0, bets[0].(map[string]any)["win"])
}

// drawKenoAs 让接下来的基诺都开出 drawn。
func drawKenoAs(t *testing.T, drawn []int) {
	t.Helper()
	previous := drawKeno
	drawKeno = func() ([]int, error) { return drawn, nil }
	t.Cleanup(func() { drawKeno = previous })
}

// 基诺按选号个数与中的个数查赔付表，派彩 = 下注 × 倍数；号码重复、越界、超过 10 个都被拒绝。
func TestPlayKenoPaysByTheTable(t *testing.T) {
	env := newGameTestEnv(t, gameSetting(func(s *operation_setting.GameSetting) {
		s.Keno = operation_setting.WagerRule{Enabled: true, MaxBet: 10}
	}))
	player := env.player(100, gameTestIpA)
	info := player.ok(http.MethodGet, "/api/game/keno", nil)
	assert.EqualValues(t, keno.Numbers, info["numbers"])
	assert.InDelta(t, keno.Payback(3), info["payback"].([]any)[3], 1e-9)

	for _, picks := range [][]int{{}, {1, 1}, {0}, {41}, {1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11}} {
		player.fails(http.MethodPost, "/api/game/keno/play", map[string]any{"bet": 1, "picks": picks})
	}
	assert.Equal(t, 100.0, player.balance())

	drawKenoAs(t, []int{1, 2, 3, 11, 12, 13, 14, 15, 16, 17})
	won := player.ok(http.MethodPost, "/api/game/keno/play", map[string]any{"bet": 2, "picks": []int{1, 2, 3}})
	assert.EqualValues(t, 3, won["hits"])
	assert.Equal(t, 84.0, won["win"], "选 3 中 3 是 42 倍")
	lost := player.ok(http.MethodPost, "/api/game/keno/play", map[string]any{"bet": 1, "picks": []int{38, 39, 40}})
	assert.EqualValues(t, 0, lost["hits"])
	assert.Equal(t, 0.0, lost["win"])
	assert.Equal(t, 181.0, player.balance())
}

// raceHorsesAs 让接下来的赛马都按 order 排名次。
func raceHorsesAs(t *testing.T, order []int) {
	t.Helper()
	previous := runHorserace
	runHorserace = func() ([]int, error) { return order, nil }
	t.Cleanup(func() { runHorserace = previous })
}

// 赛马一次押多注：独赢只认第一名，位置认前两名，按各自赔率派彩。同一匹马同一种玩法押两次、合计超过上限、不存在的马
// 或玩法都被拒绝，不扣游戏币。
func TestRunHorseracePaysWinAndPlace(t *testing.T) {
	env := newGameTestEnv(t, gameSetting(func(s *operation_setting.GameSetting) {
		s.Horserace = operation_setting.WagerRule{Enabled: true, MaxBet: 10}
	}))
	player := env.player(100, gameTestIpA)
	info := player.ok(http.MethodGet, "/api/game/horserace", nil)
	horses := info["horses"].([]any)
	require.Len(t, horses, horserace.Horses)
	assert.EqualValues(t, horserace.Odds[horserace.BetWin][0], horses[0].(map[string]any)["win_odds"])

	for _, bets := range [][]map[string]any{
		{{"kind": "win", "horse": 1, "amount": 1}, {"kind": "win", "horse": 1, "amount": 1}},
		{{"kind": "win", "horse": 1, "amount": 6}, {"kind": "place", "horse": 1, "amount": 5}},
		{{"kind": "show", "horse": 1, "amount": 1}},
		{{"kind": "win", "horse": 6, "amount": 1}},
		{},
	} {
		player.fails(http.MethodPost, "/api/game/horserace/race", map[string]any{"bets": bets})
	}
	assert.Equal(t, 100.0, player.balance())

	raceHorsesAs(t, []int{4, 1, 0, 2, 3, 5})
	won := player.ok(http.MethodPost, "/api/game/horserace/race", map[string]any{"bets": []map[string]any{
		{"kind": "win", "horse": 4, "amount": 2},
		{"kind": "place", "horse": 1, "amount": 3},
		{"kind": "win", "horse": 1, "amount": 1},
		{"kind": "place", "horse": 0, "amount": 1},
	}})
	assert.Equal(t, 7.0, won["bet"])
	assert.Equal(t, 25.51, won["win"], "独赢 4 号 2×9.5 + 位置 1 号 3×2.17")
	assert.Equal(t, []any{4.0, 1.0, 0.0, 2.0, 3.0, 5.0}, won["order"])
	assert.Equal(t, 118.51, player.balance())
}

// 百家乐和局退回的本金与同一局同时押闲+庄的对冲返还部分，不能把充入的不可提现额度洗成可提现，也不能冲抵有效流水锁。
func TestBaccaratTieAndSelfHedgeDoNotWashWithdrawableOrLockedWager(t *testing.T) {
	env := newGameTestEnv(t, gameSetting(func(s *operation_setting.GameSetting) {
		s.DepositEnabled = true
		s.DepositWagerMultiplier = 1
		s.Baccarat = operation_setting.WagerRule{Enabled: true, MaxBet: 20}
	}))
	player := env.player(0, gameTestIpA)
	unit, err := model.GameCoinUnit()
	require.NoError(t, err)
	require.NoError(t, env.db.Model(&model.User{}).Where("id = ?", player.user.Id).Update("quota", 20*unit).Error)
	ten, err := model.WholeGameCoins(10)
	require.NoError(t, err)
	_, _, err = model.DepositQuotaToGameCoins(player.user.Id, ten)
	require.NoError(t, err)

	// 1. 单押闲 4 币遇和局全额退回：可提现仍为 0，流水锁仍为 10。
	dealBaccaratAs(t, baccarat.Result{Winner: baccarat.Tie})
	player.ok(http.MethodPost, "/api/game/baccarat/deal", map[string]any{"bets": []map[string]any{
		{"spot": baccarat.Player, "amount": 4},
	}})
	acc, err := model.GetGameCoinAccount(player.user.Id)
	require.NoError(t, err)
	assert.Zero(t, acc.WithdrawableBalance)
	assert.Equal(t, ten, acc.LockedWager)

	// 2. 同局对押闲 5 + 庄 5，开闲赢拿回 10 币：对冲本金既不能洗成可提现，也不能消减流水锁。
	dealBaccaratAs(t, baccarat.Result{Winner: baccarat.Player})
	player.ok(http.MethodPost, "/api/game/baccarat/deal", map[string]any{"bets": []map[string]any{
		{"spot": baccarat.Player, "amount": 5},
		{"spot": baccarat.Banker, "amount": 5},
	}})
	acc, err = model.GetGameCoinAccount(player.user.Id)
	require.NoError(t, err)
	assert.Zero(t, acc.WithdrawableBalance)
	assert.Equal(t, ten, acc.LockedWager)

	// 3. 开庄赢拿回 9.75 币：仍不得洗成可提现，流水只按实际损失的 0.25 消减。
	dealBaccaratAs(t, baccarat.Result{Winner: baccarat.Banker})
	player.ok(http.MethodPost, "/api/game/baccarat/deal", map[string]any{"bets": []map[string]any{
		{"spot": baccarat.Player, "amount": 5},
		{"spot": baccarat.Banker, "amount": 5},
	}})
	acc, err = model.GetGameCoinAccount(player.user.Id)
	require.NoError(t, err)
	assert.Zero(t, acc.WithdrawableBalance)
	expectedLocked, err := model.ParseGameCoins("9.75")
	require.NoError(t, err)
	assert.Equal(t, expectedLocked, acc.LockedWager)
}

func TestHorseraceRejectsOverflowingPayout(t *testing.T) {
	require.NoError(t, i18n.Init())
	prevUnit := common.QuotaPerUnit
	common.QuotaPerUnit = float64(int64(1) << 50)
	t.Cleanup(func() { common.QuotaPerUnit = prevUnit })

	env := newGameTestEnv(t, gameSetting(func(s *operation_setting.GameSetting) {
		s.Horserace = operation_setting.WagerRule{Enabled: true, MaxBet: 4}
	}))
	player := env.player(4, gameTestIpA)
	raceHorsesAs(t, []int{5, 0, 1, 2, 3, 4})
	msg := player.fails(http.MethodPost, "/api/game/horserace/race", map[string]any{
		"bets": []map[string]any{{"kind": horserace.BetWin, "horse": 5, "amount": 2}},
	})
	assert.Equal(t, gameMessage(i18n.MsgGameCoinAmountInvalid), msg)
	assert.Equal(t, 4.0, player.balance())
}
