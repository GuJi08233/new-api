package model

import (
	"context"
	"strings"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestGetGameAnalyticsAggregatesWindowAndClampsDays(t *testing.T) {
	truncateTables(t)

	emptyReport, err := GetGameAnalytics(0)
	require.NoError(t, err)
	assert.Equal(t, 7, emptyReport.Days)
	assert.NotNil(t, emptyReport.Economy.WindowFlows)
	assert.NotNil(t, emptyReport.Games)
	assert.NotNil(t, emptyReport.Pvp)
	assert.Empty(t, emptyReport.Games)

	clampedReport, err := GetGameAnalytics(120)
	require.NoError(t, err)
	assert.Equal(t, 90, clampedReport.Days)

	now := common.GetTimestamp()
	inWindow := now - 3600
	before7d := now - 10*86400

	require.NoError(t, DB.Create(&GameCoinAccount{
		UserId:              4101,
		Balance:             coin(12),
		WithdrawableBalance: coin(10),
		LockedWager:         coin(4),
		TotalEarned:         coin(15),
		TotalConverted:      coin(2),
		TotalWithdrawn:      coin(1),
		TotalWagered:        coin(30),
		TotalWagerNet:       coin(-5),
	}).Error)
	require.NoError(t, DB.Create(&GameCoinAccount{
		UserId:              4102,
		Balance:             coin(8),
		WithdrawableBalance: coin(8),
		TotalEarned:         coin(8),
	}).Error)

	logs := []GameCoinLog{
		{UserId: 4101, Type: GameCoinLogTypeGameWager, Amount: coin(2), Balance: coin(12), CreatedAt: inWindow},
		{UserId: 4101, Type: GameCoinLogTypeGameWager, Amount: coin(-1), Balance: coin(10), CreatedAt: inWindow},
		{UserId: 4101, Type: GameCoinLogTypeConvert, Amount: coin(-2), Balance: coin(8), Quota: 1000000, CreatedAt: inWindow},
		{UserId: 4101, Type: GameCoinLogTypeGameReward, Amount: coin(5), Balance: coin(5), CreatedAt: before7d},
	}
	require.NoError(t, DB.Create(&logs).Error)

	sessions := []GameSession{
		{UserId: 4101, Game: "slots", Status: GameSessionStatusFinished, Bet: coin(10), Reward: coin(15), CreatedAt: inWindow, FinishedAt: inWindow},
		{UserId: 4102, Game: "slots", Status: GameSessionStatusFinished, Bet: coin(20), Reward: 0, CreatedAt: inWindow, FinishedAt: inWindow},
		{UserId: 4101, Game: "slots", Status: GameSessionStatusPlaying, Bet: coin(5), Reward: 0, CreatedAt: inWindow},
		{UserId: 4101, Game: "slots", Status: GameSessionStatusFinished, Bet: coin(50), Reward: coin(50), CreatedAt: before7d, FinishedAt: before7d},
		{UserId: 4101, Game: "2048", Status: GameSessionStatusFinished, Bet: 0, Reward: coin(1), CreatedAt: inWindow, FinishedAt: inWindow},
		{UserId: 4102, Game: "2048", Status: GameSessionStatusFinished, Bet: 0, Reward: 0, LimitedBy: GameRewardLimitedByDaily, CreatedAt: inWindow, FinishedAt: inWindow},
	}
	require.NoError(t, DB.Create(&sessions).Error)

	rooms := []GameRoom{
		{Game: "rps", Status: GameRoomStatusFinished, Stake: coin(10), Rake: coin(1), CreatedAt: inWindow, FinishedAt: inWindow},
		{Game: "rps", Status: GameRoomStatusFinished, Stake: coin(99), Rake: coin(9), CreatedAt: before7d, FinishedAt: before7d},
		{Game: "rps", Status: GameRoomStatusPlaying, Stake: coin(5), CreatedAt: inWindow},
	}
	require.NoError(t, DB.Create(&rooms).Error)

	jackpots := []GameJackpotRound{
		{Slot: "closed-1", Status: GameJackpotStatusDrawn, Pot: coin(50), Payout: coin(47), Rake: coin(3), CreatedAt: inWindow, DrawnAt: inWindow},
		{Slot: "closed-2", Status: GameJackpotStatusDrawn, Pot: coin(40), Payout: coin(38), Rake: coin(2), CreatedAt: before7d, DrawnAt: before7d},
		{Slot: gameJackpotOpenSlot, Status: GameJackpotStatusOpen, Pot: coin(10), CreatedAt: inWindow},
	}
	require.NoError(t, DB.Create(&jackpots).Error)

	report7, err := GetGameAnalytics(7)
	require.NoError(t, err)
	assert.Equal(t, int64(2), report7.Economy.Accounts)
	assert.Equal(t, coin(20), report7.Economy.TotalBalance)
	assert.Equal(t, coin(18), report7.Economy.TotalWithdrawable)
	assert.Equal(t, coin(4), report7.Economy.TotalLockedWager)
	assert.Equal(t, coin(23), report7.Economy.TotalEarned)
	assert.Equal(t, coin(2), report7.Economy.TotalConverted)
	assert.Equal(t, coin(1), report7.Economy.TotalWithdrawn)
	assert.Equal(t, coin(30), report7.Economy.TotalWagered)
	assert.Equal(t, coin(-5), report7.Economy.TotalWagerNet)

	require.Len(t, report7.Economy.WindowFlows, 2)
	assert.Equal(t, GameCoinLogTypeConvert, report7.Economy.WindowFlows[0].Type)
	assert.Equal(t, int64(1), report7.Economy.WindowFlows[0].Count)
	assert.Equal(t, coin(0), report7.Economy.WindowFlows[0].Inflow)
	assert.Equal(t, coin(2), report7.Economy.WindowFlows[0].Outflow)
	assert.Equal(t, coin(-2), report7.Economy.WindowFlows[0].Net)
	assert.Equal(t, int64(1000000), report7.Economy.WindowFlows[0].Quota)

	assert.Equal(t, GameCoinLogTypeGameWager, report7.Economy.WindowFlows[1].Type)
	assert.Equal(t, int64(2), report7.Economy.WindowFlows[1].Count)
	assert.Equal(t, coin(2), report7.Economy.WindowFlows[1].Inflow)
	assert.Equal(t, coin(1), report7.Economy.WindowFlows[1].Outflow)
	assert.Equal(t, coin(1), report7.Economy.WindowFlows[1].Net)

	require.Len(t, report7.Games, 2)
	assert.Equal(t, "2048", report7.Games[0].Game)
	assert.Equal(t, int64(2), report7.Games[0].Sessions)
	assert.Equal(t, int64(2), report7.Games[0].Players)
	assert.Nil(t, report7.Games[0].ObservedRtp)
	assert.Equal(t, int64(1), report7.Games[0].LimitedSessions)

	assert.Equal(t, "slots", report7.Games[1].Game)
	assert.Equal(t, int64(2), report7.Games[1].Sessions)
	assert.Equal(t, int64(2), report7.Games[1].Players)
	assert.Equal(t, coin(30), report7.Games[1].TotalBet)
	assert.Equal(t, coin(15), report7.Games[1].TotalReward)
	assert.Equal(t, coin(15), report7.Games[1].HouseNet)
	require.NotNil(t, report7.Games[1].ObservedRtp)
	assert.InDelta(t, 50.0, *report7.Games[1].ObservedRtp, 0.001)

	require.Len(t, report7.Pvp, 1)
	assert.Equal(t, GameAnalyticsPvp{Game: "rps", Rooms: 1, TotalStake: coin(10), TotalRake: coin(1)}, report7.Pvp[0])
	assert.Equal(t, GameAnalyticsJackpot{Rounds: 1, TotalPot: coin(50), TotalPayout: coin(47), TotalRake: coin(3)}, report7.Jackpot)

	report30, err := GetGameAnalytics(30)
	require.NoError(t, err)
	assert.Equal(t, 30, report30.Days)
	assert.Len(t, report30.Economy.WindowFlows, 3)
	assert.Equal(t, int64(2), report30.Pvp[0].Rooms)
	assert.Equal(t, coin(10), report30.Pvp[0].TotalRake)
	assert.Equal(t, int64(2), report30.Jackpot.Rounds)
	assert.Equal(t, coin(5), report30.Jackpot.TotalRake)
}

func TestGetGameDiagnosticsDetectsAnomaliesAndScansWendaoSaves(t *testing.T) {
	truncateTables(t)

	clean, err := GetGameDiagnostics(context.Background())
	require.NoError(t, err)
	assert.True(t, clean.Healthy)
	assert.NotNil(t, clean.LimitHits24h)
	assert.NotNil(t, clean.WendaoSaves.SchemaCounts)

	now := common.GetTimestamp()
	require.NoError(t, DB.Create(&[]GameCoinAccount{
		{UserId: 4201, Balance: -10, WithdrawableBalance: 0},
		{UserId: 4202, Balance: coin(5), WithdrawableBalance: coin(6)},
		{UserId: 4203, Balance: coin(5), WithdrawableBalance: coin(1), LockedWager: -5},
		{UserId: 4204, Balance: coin(5), WithdrawableBalance: -1},
	}).Error)

	require.NoError(t, DB.Create(&[]GameSession{
		{UserId: 4201, Game: "2048", Status: GameSessionStatusPlaying, CreatedAt: now - 86500},
		{UserId: 4202, Game: "2048", Status: GameSessionStatusPlaying, CreatedAt: now - 100},
		{UserId: 4201, Game: "2048", Status: GameSessionStatusFinished, LimitedBy: GameRewardLimitedBySpeed, CreatedAt: now - 120},
		{UserId: 4202, Game: "2048", Status: GameSessionStatusFinished, LimitedBy: GameRewardLimitedByDaily, CreatedAt: now - 300},
		{UserId: 4203, Game: "2048", Status: GameSessionStatusFinished, LimitedBy: GameRewardLimitedByTime, CreatedAt: now - 90000},
	}).Error)

	require.NoError(t, DB.Create(&[]GameRoom{
		{Game: "rps", Status: GameRoomStatusWaiting, CreatedAt: now - 100},
		{Game: "rps", Status: GameRoomStatusWaiting, CreatedAt: now - 4000},
		{Game: "rps", Status: GameRoomStatusPlaying, Deadline: now + 60, CreatedAt: now - 10},
		{Game: "rps", Status: GameRoomStatusPlaying, Deadline: now - 120, CreatedAt: now - 200},
		{Game: "rps", Status: GameRoomStatusPlaying, Deadline: 0, CreatedAt: now - 200},
	}).Error)

	require.NoError(t, DB.Create(&[]GameCoinWithdrawal{
		{TradeNo: "gw-1", UserId: 4201, Amount: 1, Status: GameCoinWithdrawalStatusPending, CreatedAt: now - 100},
		{TradeNo: "gw-2", UserId: 4201, Amount: 1, Status: GameCoinWithdrawalStatusSigned, CreatedAt: now - 4000},
		{TradeNo: "gw-3", UserId: 4201, Amount: 1, Status: GameCoinWithdrawalStatusSent, CreatedAt: now - 100},
		{TradeNo: "gw-4", UserId: 4201, Amount: 1, Status: GameCoinWithdrawalStatusConfirmed, CreatedAt: now - 4000},
	}).Error)

	require.NoError(t, DB.Create(&[]GameJackpotRound{
		{Slot: gameJackpotOpenSlot, Status: GameJackpotStatusOpen, Deadline: now - 120, CreatedAt: now - 200},
		{Slot: "open-no-deadline", Status: GameJackpotStatusOpen, Deadline: 0, CreatedAt: now - 50},
		{Slot: "drawn-1", Status: GameJackpotStatusDrawn, Deadline: now - 500, CreatedAt: now - 600, DrawnAt: now - 500},
	}).Error)

	oversized := `{"schema":14,"pad":"` + strings.Repeat("a", 66*1024) + `"}`
	saves := make([]GameSave, 0, 216)
	saves = append(saves,
		GameSave{UserId: 10001, Game: "wendao", Data: ""},
		GameSave{UserId: 10002, Game: "wendao", Data: "{broken-json"},
		GameSave{UserId: 10003, Game: "wendao", Data: oversized},
		GameSave{UserId: 10004, Game: "other_game", Data: "{not-wendao"},
	)
	for i := 0; i < 12; i++ {
		saves = append(saves, GameSave{UserId: 10100 + i, Game: "wendao", Data: `{"schema":13}`})
	}
	for i := 0; i < 200; i++ {
		saves = append(saves, GameSave{UserId: 10200 + i, Game: "wendao", Data: `{"schema":14}`})
	}
	require.NoError(t, DB.CreateInBatches(&saves, 100).Error)

	diag, err := GetGameDiagnostics(context.Background())
	require.NoError(t, err)
	assert.False(t, diag.Healthy)
	assert.Equal(t, GameDiagnosticsAccounts{
		NegativeBalance:     1,
		InvalidWithdrawable: 3,
		NegativeLockedWager: 1,
	}, diag.AccountChecks)
	assert.Equal(t, int64(1), diag.StaleSessions)
	assert.Equal(t, GameDiagnosticsRooms{
		WaitingRooms:        2,
		PlayingRooms:        3,
		StaleWaitingRooms:   1,
		OverduePlayingRooms: 1,
	}, diag.RoomChecks)
	assert.Equal(t, GameDiagnosticsWithdrawals{
		Pending:         1,
		Signed:          1,
		Sent:            1,
		StaleUnfinished: 1,
	}, diag.WithdrawalChecks)
	assert.Equal(t, int64(1), diag.StaleOpenJackpots)
	assert.Equal(t, map[string]int64{
		GameRewardLimitedBySpeed: 1,
		GameRewardLimitedByDaily: 1,
	}, diag.LimitHits24h)
	assert.Equal(t, int64(215), diag.WendaoSaves.TotalSaves)
	assert.Equal(t, int64(1), diag.WendaoSaves.CorruptSaves)
	assert.Equal(t, int64(1), diag.WendaoSaves.OversizedSaves)
	assert.False(t, diag.WendaoSaves.Truncated)
	assert.Equal(t, len(oversized), diag.WendaoSaves.MaxBytes)
	assert.Equal(t, map[int]int{
		0:  1,
		13: 12,
		14: 201,
	}, diag.WendaoSaves.SchemaCounts)
}
