package model

import (
	"fmt"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// 验证余额充游戏币、免费奖励流水锁、下注/模拟盘消减流水、归零免债与链上可提现额度隔离。
func TestGameCoinDepositWagerLockAndWithdrawableIsolation(t *testing.T) {
	truncateTables(t)
	prevGame := operation_setting.GetGameSetting()
	setting := operation_setting.DefaultGameSetting()
	setting.Enabled = true
	setting.DepositEnabled = true
	setting.ConvertEnabled = true
	setting.ConvertDailyLimit = 50
	setting.DepositWagerMultiplier = 1
	setting.FreeWagerMultiplier = 3
	operation_setting.SetGameSettingForTest(setting)
	t.Cleanup(func() { operation_setting.SetGameSettingForTest(prevGame) })

	const userId = 6601
	seedTradeUser(t, userId, 20)

	// 1. 平台余额充入 10 游戏币：扣主余额、增加 1x 流水锁，但绝不增加链上可提现额度。
	bal, locked, err := DepositQuotaToGameCoins(userId, coin(10))
	require.NoError(t, err)
	assert.Equal(t, coin(10), bal)
	assert.Equal(t, coin(10), locked)
	account, err := GetGameCoinAccount(userId)
	require.NoError(t, err)
	assert.Zero(t, account.WithdrawableBalance, "quota deposit must never widen on-chain withdrawable balance")
	quota, err := GetUserQuota(userId, true)
	require.NoError(t, err)
	assert.Equal(t, tradeUsd(10), quota)

	// 2. 流水未解锁前不能换回平台额度，也不能链上提现。
	_, _, err = ConvertGameCoinsToQuota(userId, coin(1))
	require.ErrorIs(t, err, ErrGameCoinLockedWager)
	_, err = BindGameWithdrawAddress(userId, "0x1111111111111111111111111111111111111111")
	require.NoError(t, err)
	_, err = CreateGameCoinWithdrawal(&GameCoinWithdrawal{
		UserId: userId, ToAddress: "0x1111111111111111111111111111111111111111", Amount: 1, Day: tradeTestDay,
	}, 100)
	require.ErrorIs(t, err, ErrGameCoinWithdrawableInsufficient)

	// 3. 在下注游戏下注 4 币赢回 6 币：流水锁从 10 降到 6；扣除的 4 币先消耗不可提现余额，赢回的 6 币属于游戏产出，计入可提现余额。
	_, err = SettleGameWager(userId, "dice", GameWager{
		Bet: coin(4), Day: tradeTestDay, Ip: "1.1.1.1",
		Play: func() (GameCoins, string, error) { return coin(6), "{}", nil },
	})
	require.NoError(t, err)
	account, err = GetGameCoinAccount(userId)
	require.NoError(t, err)
	assert.Equal(t, coin(12), account.Balance)
	assert.Equal(t, coin(6), account.LockedWager)
	assert.Equal(t, coin(6), account.WithdrawableBalance, "wager payout becomes on-chain withdrawable")

	// 4. 后续继续投入 3 币并输掉：优先消耗充入的不可提现余额(12-6=6 够扣 3)，已产出的 6 币可提现余额不变。
	_, err = SettleGameWager(userId, "dice", GameWager{
		Bet: coin(3), Day: tradeTestDay, Ip: "1.1.1.1",
		Play: func() (GameCoins, string, error) { return 0, "{}", nil },
	})
	require.NoError(t, err)
	account, err = GetGameCoinAccount(userId)
	require.NoError(t, err)
	assert.Equal(t, coin(9), account.Balance)
	assert.Equal(t, coin(6), account.WithdrawableBalance, "subsequent wagers must consume non-withdrawable coins first")

	// 5. 转入 3 币到模拟盘并完成一笔 6 美元现货买入成交(100% 计入流水)：剩余 3 币流水锁清零，且转入模拟盘也优先消耗不可提现部分。
	_, err = TransferGameCoinsToTrade(userId, coin(3), tradeCashEquity(t, userId))
	require.NoError(t, err)
	tradeRoundTrip(t, userId, 3, 6)
	account, err = GetGameCoinAccount(userId)
	require.NoError(t, err)
	assert.Zero(t, account.LockedWager, "simulator spot fills reduce locked wager")
	assert.Equal(t, coin(6), account.WithdrawableBalance)

	// 6. 此时 6 币可提现余额可直接发起链上提现，且流水解锁后也可将游戏币换回平台额度。
	_, bal, err = ConvertGameCoinsToQuota(userId, coin(6))
	require.NoError(t, err)
	assert.Zero(t, bal)
	account, err = GetGameCoinAccount(userId)
	require.NoError(t, err)
	assert.Zero(t, account.WithdrawableBalance)
}

// 验证多步下注游戏、奖池与 PVP 对战产出的提现权限，以及退款/平局不洗白不可提现余额。
func TestGameCoinGameOutputsBecomeWithdrawableWhileRefundsDoNot(t *testing.T) {
	truncateTables(t)
	prevGame := operation_setting.GetGameSetting()
	setting := operation_setting.DefaultGameSetting()
	setting.Enabled = true
	setting.DepositEnabled = true
	operation_setting.SetGameSettingForTest(setting)
	t.Cleanup(func() { operation_setting.SetGameSettingForTest(prevGame) })

	const userId = 6604
	const rivalId = 6605
	seedTradeUser(t, userId, 100)
	seedTradeUser(t, rivalId, 100)

	_, _, err := DepositQuotaToGameCoins(userId, coin(30))
	require.NoError(t, err)
	_, _, err = DepositQuotaToGameCoins(rivalId, coin(30))
	require.NoError(t, err)

	// 1. 多步下注游戏(如挖宝/21点)：投入 10 赢回 15 -> 15 变为可提现，余额 35 中还有 20 不可提现。
	roundSession, _, err := OpenGameRound(userId, "mines", GameRound{Bet: coin(10), Ip: "1.1.1.1", State: "{}"})
	require.NoError(t, err)
	_, err = SettleGameRound(roundSession, GameRoundSettlement{Win: coin(15), State: "{}", Detail: "{}", Day: tradeTestDay})
	require.NoError(t, err)
	account, err := GetGameCoinAccount(userId)
	require.NoError(t, err)
	assert.Equal(t, coin(35), account.Balance)
	assert.Equal(t, coin(15), account.WithdrawableBalance)

	// 2. PVP 取消与平局退款不洗白不可提现余额，只有获胜派彩计入可提现。
	roomCancel := &GameRoom{Game: "rps", Stake: coin(5), Escrow: coin(5), Seats: 2, Code: "c1", HostId: userId, RakePercent: 5, MoveSeconds: 20}
	_, err = CreateGameRoom(roomCancel, "1.1.1.1")
	require.NoError(t, err)
	require.NoError(t, CancelGameRoom(roomCancel, GameRoomEndCancel))
	account, err = GetGameCoinAccount(userId)
	require.NoError(t, err)
	assert.Equal(t, coin(15), account.WithdrawableBalance, "cancelling a PVP room must not convert deposited coins into withdrawable")

	roomDraw := &GameRoom{Game: "rps", Stake: coin(5), Escrow: coin(5), Seats: 2, Code: "d1", HostId: userId, RakePercent: 5, MoveSeconds: 20}
	_, err = CreateGameRoom(roomDraw, "1.1.1.1")
	require.NoError(t, err)
	_, err = JoinGameRoom(roomDraw, rivalId, "2.2.2.2", startTestGameRoom)
	require.NoError(t, err)
	require.NoError(t, FinishGameRoom(roomDraw, GameRoomResult{WinnerSeat: -1, Nets: []GameCoins{0, 0}}, GameRoomEndDraw, "{}", tradeTestDay))
	account, err = GetGameCoinAccount(userId)
	require.NoError(t, err)
	assert.Equal(t, coin(15), account.WithdrawableBalance, "PVP draw refund must not convert deposited coins into withdrawable")

	roomWin := &GameRoom{Game: "rps", Stake: coin(10), Escrow: coin(10), Seats: 2, Code: "w1", HostId: userId, RakePercent: 5, MoveSeconds: 20}
	_, err = CreateGameRoom(roomWin, "1.1.1.1")
	require.NoError(t, err)
	_, err = JoinGameRoom(roomWin, rivalId, "2.2.2.2", startTestGameRoom)
	require.NoError(t, err)
	require.NoError(t, FinishGameRoom(roomWin, GameRoomResult{WinnerSeat: 0, Winners: []int{0}, Nets: []GameCoins{coin(10), -coin(10)}}, GameRoomEndWin, "{}", tradeTestDay))
	account, err = GetGameCoinAccount(userId)
	require.NoError(t, err)
	// 双人 10 币场抽水 5% = 1 币，赢家拿到 19 币全部为游戏产出。
	assert.Equal(t, coin(44), account.Balance)
	assert.Equal(t, coin(34), account.WithdrawableBalance)

	// 3. 奖池：单人超时退款不增加可提现，多人开奖赢家的派彩增加可提现。
	jpRule := GameJackpotEntryRule{MaxBet: coin(100), RoundSeconds: 60, RakePercent: 5}
	_, _, err = EnterGameJackpot(userId, coin(5), jpRule, "1.1.1.1")
	require.NoError(t, err)
	require.NoError(t, DB.Model(&GameJackpotRound{}).Where("status = ?", GameJackpotStatusOpen).Update("created_at", common.GetTimestamp()-3600).Error)
	_, err = RefundStaleGameJackpot(common.GetTimestamp() - 60)
	require.NoError(t, err)
	account, err = GetGameCoinAccount(userId)
	require.NoError(t, err)
	assert.Equal(t, coin(34), account.WithdrawableBalance, "stale jackpot refund must not convert deposited coins into withdrawable")

	round, _, err := EnterGameJackpot(userId, coin(10), jpRule, "1.1.1.1")
	require.NoError(t, err)
	_, _, err = EnterGameJackpot(rivalId, coin(10), jpRule, "2.2.2.2")
	require.NoError(t, err)
	require.NoError(t, DB.Model(&GameJackpotRound{}).Where("id = ?", round.Id).Update("deadline", common.GetTimestamp()-1).Error)
	drawn, err := DrawGameJackpot(func(int) (int, error) { return 0, nil }, tradeTestDay)
	require.NoError(t, err)
	require.NotNil(t, drawn)
	account, err = GetGameCoinAccount(userId)
	require.NoError(t, err)
	// 投入 10(优先扣了剩余 10 不可提现余额)，赢得 19 币派彩。
	assert.Equal(t, coin(53), account.Balance)
	assert.Equal(t, coin(53), account.WithdrawableBalance)

	// 4. 置换后可提现，提现后剩余逻辑正确。
	_, err = BindGameWithdrawAddress(userId, "0x1111111111111111111111111111111111111111")
	require.NoError(t, err)
	bal, err := CreateGameCoinWithdrawal(&GameCoinWithdrawal{
		UserId: userId, ToAddress: "0x1111111111111111111111111111111111111111", Amount: 50, Day: tradeTestDay,
	}, 100)
	require.NoError(t, err)
	assert.Equal(t, coin(3), bal)
	account, err = GetGameCoinAccount(userId)
	require.NoError(t, err)
	assert.Equal(t, coin(3), account.WithdrawableBalance)
}

func TestGameCoinLockedWagerZeroResetsOnlyWithoutOpenExposure(t *testing.T) {
	truncateTables(t)
	prevGame := operation_setting.GetGameSetting()
	setting := operation_setting.DefaultGameSetting()
	setting.Enabled = true
	setting.DepositEnabled = true
	setting.DepositWagerMultiplier = 3
	operation_setting.SetGameSettingForTest(setting)
	t.Cleanup(func() { operation_setting.SetGameSettingForTest(prevGame) })

	const userId = 6602
	seedTradeUser(t, userId, 10)
	_, _, err := DepositQuotaToGameCoins(userId, coin(5))
	require.NoError(t, err)

	// 全部押入分步下注游戏(余额为 0 但还有进行中对局)，此时不能清零流水锁。
	session, bal, err := OpenGameRound(userId, "blackjack", GameRound{Bet: coin(5), Ip: "1.1.1.1", State: "{}"})
	require.NoError(t, err)
	assert.Zero(t, bal)
	require.NoError(t, resetGameCoinLockedWagerIfEmptyTx(DB, userId))
	account, err := GetGameCoinAccount(userId)
	require.NoError(t, err)
	assert.Equal(t, coin(15), account.LockedWager, "in-flight staked round must preserve locked wager")

	// 结算输光后(余额 0 且无在途对局与模拟盘本金)，自动免债清零。
	_, err = SettleGameRound(session, GameRoundSettlement{Win: 0, State: "{}", Detail: "{}", Day: tradeTestDay})
	require.NoError(t, err)
	account, err = GetGameCoinAccount(userId)
	require.NoError(t, err)
	assert.Zero(t, account.Balance)
	assert.Zero(t, account.LockedWager, "bankrupted account clears locked wager")
}

func TestGameCoinWithdrawableMigrationBackfillsLegacyBalances(t *testing.T) {
	truncateTables(t)
	require.NoError(t, DB.AutoMigrate(&Option{}))
	require.NoError(t, DB.Where(commonKeyCol+" = ?", gameCoinWithdrawableOption).Delete(&Option{}).Error)
	const userId = 6603
	seedTradeUser(t, userId, 0)
	require.NoError(t, DB.Create(&GameCoinAccount{
		UserId:              userId,
		Balance:             coin(25),
		WithdrawableBalance: 0,
	}).Error)
	require.NoError(t, migrateGameCoinWithdrawable())
	account, err := GetGameCoinAccount(userId)
	require.NoError(t, err)
	assert.Equal(t, coin(25), account.WithdrawableBalance)

	// 二次执行幂等，不会覆盖后续新充入的不可提现余额。
	require.NoError(t, DB.Model(&GameCoinAccount{}).Where("user_id = ?", userId).Updates(map[string]any{
		"balance":              coin(40),
		"withdrawable_balance": coin(25),
	}).Error)
	require.NoError(t, migrateGameCoinWithdrawable())
	account, err = GetGameCoinAccount(userId)
	require.NoError(t, err)
	assert.Equal(t, coin(25), account.WithdrawableBalance)
	_ = common.MaxQuota
}

// 链上提现与游戏币购订阅属于价值提取/消费，余额归零时绝不能抹掉剩余流水锁；在途提现未完成时，也不能触发归零免债。
func TestGameCoinWithdrawalAndSubscriptionPreserveLockedWager(t *testing.T) {
	truncateTables(t)
	prevGame := operation_setting.GetGameSetting()
	setting := operation_setting.DefaultGameSetting()
	setting.Enabled = true
	setting.DepositEnabled = true
	setting.DepositWagerMultiplier = 3
	setting.SubscriptionEnabled = true
	setting.SubscriptionRequireUnlocked = false
	operation_setting.SetGameSettingForTest(setting)
	t.Cleanup(func() { operation_setting.SetGameSettingForTest(prevGame) })

	const userId = 6610
	seedTradeUser(t, userId, 50)
	_, locked, err := DepositQuotaToGameCoins(userId, coin(10))
	require.NoError(t, err)
	assert.Equal(t, coin(30), locked)

	// 用下注赢出 10 币可提现额度(总共投入 5 币、派彩 10 币)：余下 15 币里 10 币可提现，LockedWager 还有 25。
	_, err = SettleGameWager(userId, "dice", GameWager{
		Bet:  coin(5),
		Day:  tradeTestDay,
		Ip:   gameTestIp,
		Play: func() (GameCoins, string, error) { return coin(10), "{}", nil },
	})
	require.NoError(t, err)
	// 再输掉剩余 5 币不可提现部分(总余额归 10、可提现 10、LockedWager 20)。
	_, err = SettleGameWager(userId, "dice", GameWager{
		Bet:  coin(5),
		Day:  tradeTestDay,
		Ip:   gameTestIp,
		Play: func() (GameCoins, string, error) { return 0, "{}", nil },
	})
	require.NoError(t, err)

	_, err = BindGameWithdrawAddress(userId, "0x1111111111111111111111111111111111111111")
	require.NoError(t, err)
	w := &GameCoinWithdrawal{
		UserId: userId, ToAddress: "0x1111111111111111111111111111111111111111", Amount: 10, Day: tradeTestDay,
	}
	bal, err := CreateGameCoinWithdrawal(w, 100)
	require.NoError(t, err)
	assert.Zero(t, bal)
	account, err := GetGameCoinAccount(userId)
	require.NoError(t, err)
	assert.Equal(t, coin(20), account.LockedWager, "withdrawing to zero must not clear remaining locked_wager")

	// 在途提现存在时，即便显式调用 resetGameCoinLockedWagerIfEmptyTx 也不得清零。
	require.NoError(t, resetGameCoinLockedWagerIfEmptyTx(DB, userId))
	account, err = GetGameCoinAccount(userId)
	require.NoError(t, err)
	assert.Equal(t, coin(20), account.LockedWager, "in-flight withdrawal protects locked_wager")

	// 提现失败退款后，原有流水锁仍在。
	ok, err := FailGameCoinWithdrawal(w, "tx failed", "")
	require.NoError(t, err)
	require.True(t, ok)
	account, err = GetGameCoinAccount(userId)
	require.NoError(t, err)
	assert.Equal(t, coin(10), account.Balance)
	assert.Equal(t, coin(20), account.LockedWager)

	// 关闭解锁限制后直接用全部 10 币购买订阅至余额归零，同样不得抹掉 LockedWager。
	plan := &SubscriptionPlan{
		Title:         "Game Coin Ten",
		PriceAmount:   10,
		Currency:      "USD",
		DurationUnit:  SubscriptionDurationMonth,
		DurationValue: 1,
		Enabled:       true,
		TotalAmount:   int64(tradeUsd(10)),
	}
	require.NoError(t, DB.Create(plan).Error)
	bal, err = PurchaseSubscriptionWithGameCoins(LogSource{}, userId, plan.Id)
	require.NoError(t, err)
	assert.Zero(t, bal)
	account, err = GetGameCoinAccount(userId)
	require.NoError(t, err)
	assert.Equal(t, coin(20), account.LockedWager, "subscription purchase to zero must not clear remaining locked_wager")
}

// 下注和局与分步游戏平局退回本金，均不得把不可提现余额洗成可提现，也不得冲减有效流水锁。
func TestGameCoinWagerAndRoundRefundsDoNotWashBalanceOrBurnLockedWager(t *testing.T) {
	truncateTables(t)
	prevGame := operation_setting.GetGameSetting()
	setting := operation_setting.DefaultGameSetting()
	setting.Enabled = true
	setting.DepositEnabled = true
	setting.DepositWagerMultiplier = 1
	operation_setting.SetGameSettingForTest(setting)
	t.Cleanup(func() { operation_setting.SetGameSettingForTest(prevGame) })

	const userId = 6611
	seedTradeUser(t, userId, 20)
	_, _, err := DepositQuotaToGameCoins(userId, coin(10))
	require.NoError(t, err)

	_, err = SettleGameWager(userId, "baccarat", GameWager{
		Bet: coin(4),
		Day: tradeTestDay,
		Ip:  gameTestIp,
		PlayOutcome: func() (GameWagerOutcome, error) {
			return GameWagerOutcome{Win: coin(4), Refund: coin(4), Detail: "{}", State: "{}"}, nil
		},
	})
	require.NoError(t, err)
	account, err := GetGameCoinAccount(userId)
	require.NoError(t, err)
	assert.Equal(t, coin(10), account.Balance)
	assert.Zero(t, account.WithdrawableBalance)
	assert.Equal(t, coin(10), account.LockedWager)

	roundSession, _, err := OpenGameRound(userId, "blackjack", GameRound{Bet: coin(5), Ip: gameTestIp, State: "{}"})
	require.NoError(t, err)
	_, err = SettleGameRound(roundSession, GameRoundSettlement{Win: coin(5), Refund: coin(5), State: "{}", Detail: "{}", Day: tradeTestDay})
	require.NoError(t, err)
	account, err = GetGameCoinAccount(userId)
	require.NoError(t, err)
	assert.Equal(t, coin(10), account.Balance)
	assert.Zero(t, account.WithdrawableBalance)
	assert.Equal(t, coin(10), account.LockedWager)
}

// 三人斗地主房间里农民最多输 1 倍底注但入座预扣 2 倍：农民获胜时只有真正冒险的 1 倍底注加净赢进入可提现额度、并计入流水，
// 未冒险退回的 1 倍预扣不得洗白也不双倍计入流水。
func TestLandlordMultiplayerRoomWithdrawableAndLockedWagerReflectRisk(t *testing.T) {
	truncateTables(t)
	prevGame := operation_setting.GetGameSetting()
	setting := operation_setting.DefaultGameSetting()
	setting.Enabled = true
	setting.DepositEnabled = true
	setting.DepositWagerMultiplier = 1
	operation_setting.SetGameSettingForTest(setting)
	t.Cleanup(func() { operation_setting.SetGameSettingForTest(prevGame) })

	for _, uid := range []int{6621, 6622, 6623} {
		seedTradeUser(t, uid, 50)
		_, _, err := DepositQuotaToGameCoins(uid, coin(20))
		require.NoError(t, err)
	}
	// 两个农民分别使用全不可提和全可提本金。
	require.NoError(t, DB.Model(&GameCoinAccount{}).Where("user_id = ?", 6623).Update("withdrawable_balance", coin(20)).Error)
	room := &GameRoom{Game: "landlord", HostId: 6621, Stake: coin(10), Escrow: coin(20), Seats: 3, RakePercent: 10}
	_, err := CreateGameRoom(room, "192.0.2.1")
	require.NoError(t, err)
	_, err = JoinGameRoom(room, 6622, "192.0.2.2", startTestGameRoom)
	require.NoError(t, err)
	_, err = JoinGameRoom(room, 6623, "192.0.2.3", startTestGameRoom)
	require.NoError(t, err)

	require.NoError(t, FinishGameRoom(room, GameRoomResult{
		WinnerSeat: 1,
		Winners:    []int{1, 2},
		Nets:       coins(-20, 10, 10),
	}, GameRoomEndWin, "{}", tradeTestDay))

	landlordAcc, err := GetGameCoinAccount(6621)
	require.NoError(t, err)
	assert.Zero(t, landlordAcc.Balance)
	assert.Zero(t, landlordAcc.WithdrawableBalance)
	assert.Zero(t, landlordAcc.LockedWager)

	for farmerId, want := range map[int]GameCoins{6622: coin(19), 6623: coin(29)} {
		farmerAcc, err := GetGameCoinAccount(farmerId)
		require.NoError(t, err)
		assert.Equal(t, coin(29), farmerAcc.Balance)
		assert.Equal(t, want, farmerAcc.WithdrawableBalance)
		assert.Equal(t, coin(10), farmerAcc.LockedWager, "only risked 1x stake counts toward turnover")
	}
}

func TestGameRoomEscrowRestoresWithdrawablePrincipal(t *testing.T) {
	for _, w := range []int{100, 90, 0} {
		for _, action := range []string{"cancel", "expired", "leave", "draw"} {
			t.Run(fmt.Sprintf("%s/W=%d", action, w), func(t *testing.T) {
				truncateTables(t)
				seedGameUser(t, 6801, 100)
				seedGameUser(t, 6802, 100)
				require.NoError(t, DB.Model(&GameCoinAccount{}).Where("user_id = ?", 6801).Update("withdrawable_balance", coin(w)).Error)
				room := &GameRoom{Game: "cards", HostId: 6801, Seats: 2, Stake: coin(25), Escrow: coin(25)}
				if action == "leave" {
					room.HostId, room.Seats = 6802, 3
				}
				_, err := CreateGameRoom(room, gameTestIp)
				require.NoError(t, err)
				if action == "leave" || action == "draw" {
					guest := 6802
					if action == "leave" {
						guest = 6801
					}
					_, err = JoinGameRoom(room, guest, gameTestOtherIp, startTestGameRoom)
					require.NoError(t, err)
				}
				escrowed, err := GetGameCoinAccount(6801)
				require.NoError(t, err)
				assert.Equal(t, coin(75), escrowed.Balance)
				assert.Equal(t, coin(min(w, 75)), escrowed.WithdrawableBalance)
				// 期间其他收入不能被旧快照覆盖。
				_, err = AdjustGameCoins(6801, coin(3), "income")
				require.NoError(t, err)
				wagered := GameCoins(0)
				switch action {
				case "draw":
					require.NoError(t, FinishGameRoom(room, GameRoomResult{Nets: coins(0, 0), WinnerSeat: -1}, GameRoomEndDraw, "{}", tradeTestDay))
					wagered = coin(25)
				case "leave":
					require.NoError(t, LeaveGameRoom(room, 6801))
					assert.ErrorIs(t, LeaveGameRoom(room, 6801), ErrGameRoomNotFound)
				default:
					require.NoError(t, CancelGameRoom(room, action))
					assert.ErrorIs(t, CancelGameRoom(room, action), ErrGameRoomChanged)
				}
				after, err := GetGameCoinAccount(6801)
				require.NoError(t, err)
				assert.Equal(t, coin(103), after.Balance)
				assert.Equal(t, coin(w+3), after.WithdrawableBalance)
				assert.Equal(t, wagered, after.TotalWagered)
				var logs []GameCoinLog
				require.NoError(t, DB.Where("user_id = ? AND ref_id = ?", 6801, gameRoomRef(room.Id)).Order("id").Find(&logs).Error)
				require.Len(t, logs, 2)
				assert.Equal(t, -coin(25), logs[0].Amount)
				assert.Equal(t, coin(25), logs[1].Amount)
			})
		}
	}
}

func TestGameCoinEscrowRefundRestoresWithdrawable(t *testing.T) {
	for _, initial := range []GameCoins{coin(20), coin(15), 0} {
		t.Run(initial.Decimal().String(), func(t *testing.T) {
			truncateTables(t)
			const id = 6630
			seedTradeUser(t, id, 0)
			require.NoError(t, DB.Create(&GameCoinAccount{UserId: id, Balance: coin(20), WithdrawableBalance: initial}).Error)
			stake := coinText("8.5")
			room := createTestGameRoom(t, id, stake, 5)
			require.NoError(t, CancelGameRoom(room, GameRoomEndCancel))
			require.ErrorIs(t, CancelGameRoom(room, GameRoomEndCancel), ErrGameRoomChanged)
			account, err := GetGameCoinAccount(id)
			require.NoError(t, err)
			assert.Equal(t, coin(20), account.Balance)
			assert.Equal(t, initial, account.WithdrawableBalance)
			assert.Zero(t, account.TotalWagered)

			rule := GameJackpotEntryRule{MaxBet: coin(20), RoundSeconds: 60, RakePercent: 5}
			round, _, err := EnterGameJackpot(id, stake, rule, gameTestIp)
			require.NoError(t, err)
			refunded, err := RefundStaleGameJackpot(round.CreatedAt + 1)
			require.NoError(t, err)
			require.NotNil(t, refunded)
			account, err = GetGameCoinAccount(id)
			require.NoError(t, err)
			assert.Equal(t, coin(20), account.Balance)
			assert.Equal(t, initial, account.WithdrawableBalance)
			assert.Zero(t, account.TotalWagered)
		})
	}
}

func TestGameJackpotRefundPreservesOtherCredits(t *testing.T) {
	truncateTables(t)
	const id = 6631
	seedTradeUser(t, id, 0)
	require.NoError(t, DB.Create(&GameCoinAccount{UserId: id, Balance: coin(20), WithdrawableBalance: coin(15)}).Error)
	rule := GameJackpotEntryRule{MaxBet: coin(20), RoundSeconds: 60, RakePercent: 5}
	round, _, err := EnterGameJackpot(id, coin(6), rule, gameTestIp)
	require.NoError(t, err)
	_, _, err = EnterGameJackpot(id, coinText("2.5"), rule, gameTestIp)
	require.NoError(t, err)
	_, err = AdjustGameCoins(id, coin(3), "reward")
	require.NoError(t, err)
	refunded, err := RefundStaleGameJackpot(round.CreatedAt + 1)
	require.NoError(t, err)
	require.NotNil(t, refunded)
	refunded, err = RefundStaleGameJackpot(round.CreatedAt + 1)
	require.NoError(t, err)
	assert.Nil(t, refunded)
	account, err := GetGameCoinAccount(id)
	require.NoError(t, err)
	assert.Equal(t, coin(23), account.Balance)
	assert.Equal(t, coin(18), account.WithdrawableBalance)
	assert.Zero(t, account.TotalWagered)
}
