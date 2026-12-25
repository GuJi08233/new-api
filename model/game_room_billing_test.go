package model

import (
	"errors"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestGameRoomEntryReceiptConcurrency(t *testing.T) {
	truncateTables(t)
	seedGameUser(t, 6811, 100)
	seedGameUser(t, 6812, 100)
	entry := GameRoomEntryReceipt{UserId: 6811, Operation: "create", RequestId: "same", RequestHash: "stake-25"}
	template := GameRoom{Game: "gomoku", HostId: 6811, Seats: 2, Stake: coin(25), Escrow: coin(25)}
	start := make(chan struct{})
	type result struct {
		id      int
		balance GameCoins
		err     error
	}
	results := make(chan result, 2)
	for range 2 {
		go func() {
			room := template
			<-start
			balance, err := entry.CreateGameRoom(&room, gameTestIp)
			results <- result{room.Id, balance, err}
		}()
	}
	close(start)
	first, second := <-results, <-results
	require.NoError(t, first.err)
	require.NoError(t, second.err)
	assert.Positive(t, first.id)
	assert.Equal(t, first.id, second.id)
	assert.Equal(t, coin(75), first.balance)
	assert.Equal(t, first.balance, second.balance)
	var receipts []GameRoomEntryReceipt
	require.NoError(t, DB.Find(&receipts).Error)
	require.Len(t, receipts, 1)
	var seats []GameRoomSeat
	require.NoError(t, DB.Find(&seats).Error)
	require.Len(t, seats, 1)
	assert.Equal(t, seats[0].Id, receipts[0].SeatId)
	var logs []GameCoinLog
	require.NoError(t, DB.Where("type = ?", GameCoinLogTypeGamePvp).Find(&logs).Error)
	require.Len(t, logs, 1)
	assert.Equal(t, -coin(25), logs[0].Amount)
	changed := entry
	changed.RequestHash = "stake-10"
	_, err := changed.CreateGameRoom(&GameRoom{Game: "gomoku", HostId: 6811, Seats: 2, Stake: coin(10), Escrow: coin(10)}, gameTestIp)
	assert.ErrorIs(t, err, ErrGameRequestConflict)
	assert.Equal(t, coin(75), gameBalance(t, 6811))

	room, err := GetGameRoom(first.id)
	require.NoError(t, err)
	join := GameRoomEntryReceipt{UserId: 6812, Operation: "join_id", RequestId: "same", RequestHash: "join"}
	openErr := errors.New("opening failed")
	_, err = join.JoinGameRoomReady(room, 6812, gameTestOtherIp, 0, func([]GameRoomSeat) (GameRoomStart, error) { return GameRoomStart{}, openErr })
	require.ErrorIs(t, err, openErr)
	var count int64
	require.NoError(t, DB.Model(&GameRoomEntryReceipt{}).Where("user_id = ?", 6812).Count(&count).Error)
	assert.Zero(t, count)
	require.NoError(t, DB.Model(&GameCoinLog{}).Where("user_id = ? AND type = ?", 6812, GameCoinLogTypeGamePvp).Count(&count).Error)
	assert.Zero(t, count)
	assert.Equal(t, coin(100), gameBalance(t, 6812))
	_, err = join.JoinGameRoomReady(room, 6812, gameTestOtherIp, 0, startTestGameRoom)
	require.NoError(t, err)
	assert.Equal(t, coin(75), gameBalance(t, 6812))
}

func TestGameRoomPendingCreditAppliedOnce(t *testing.T) {
	truncateTables(t)
	seedGameUser(t, 6821, 20)
	seedGameUser(t, 6822, 20)
	room := createTestGameRoom(t, 6821, coin(20), 0)
	_, err := JoinGameRoom(room, 6822, gameTestOtherIp, startTestGameRoom)
	require.NoError(t, err)
	capacity := GameCoins(common.MaxQuota - 1)
	limit := capacity - coin(40)
	require.NoError(t, DB.Model(&GameCoinAccount{}).Where("user_id = ?", 6822).Update("balance", limit+1).Error)
	result := GameRoomResult{Nets: coins(-20, 20), WinnerSeat: 1}
	require.NoError(t, FinishGameRoom(room, result, GameRoomEndWin, "final", tradeTestDay))
	assert.ErrorIs(t, FinishGameRoom(room, result, GameRoomEndTimeout, "other", tradeTestDay), ErrGameRoomChanged)
	latest, err := GetGameRoom(room.Id)
	require.NoError(t, err)
	assert.Equal(t, GameRoomStatusFinished, latest.Status)
	assert.Equal(t, 6822, latest.WinnerId)
	assert.Equal(t, "final", latest.State)
	blocked, err := GetGameCoinAccount(6822)
	require.NoError(t, err)
	assert.Equal(t, limit+1, blocked.Balance)
	assert.Zero(t, blocked.WithdrawableBalance)
	assert.Equal(t, coin(20), blocked.TotalWagerNet)
	pending, err := PendingGameRoomCredits(6822, room.Id)
	require.NoError(t, err)
	require.Len(t, pending, 1)
	assert.Equal(t, coin(40), pending[0].Amount)
	assert.Equal(t, coin(40), pending[0].Withdrawable)
	var logs []GameCoinLog
	payouts := DB.Where("ref_id = ? AND amount > 0", gameRoomRef(room.Id))
	require.NoError(t, payouts.Find(&logs).Error)
	assert.Empty(t, logs)
	require.NoError(t, DB.Model(&GameCoinAccount{}).Where("user_id = ?", 6822).Update("balance", limit).Error)
	start := make(chan struct{})
	type resultPayment struct {
		paid bool
		err  error
	}
	results := make(chan resultPayment, 2)
	for range 2 {
		go func() {
			<-start
			paid, err := ApplyPendingGameRoomCredit(pending[0].SeatId)
			results <- resultPayment{paid, err}
		}()
	}
	close(start)
	first, second := <-results, <-results
	require.NoError(t, first.err)
	require.NoError(t, second.err)
	assert.NotEqual(t, first.paid, second.paid)
	paid, err := GetGameCoinAccount(6822)
	require.NoError(t, err)
	assert.Equal(t, capacity, paid.Balance)
	assert.Equal(t, coin(40), paid.WithdrawableBalance)
	assert.Equal(t, coin(20), paid.TotalWagerNet)
	require.NoError(t, payouts.Find(&logs).Error)
	require.Len(t, logs, 1)
	assert.Equal(t, room.Game+":win", logs[0].Remark)
	assert.Equal(t, coin(40), logs[0].Amount)
	unpaid, err := PendingGameRoomCredits(6822, room.Id)
	require.NoError(t, err)
	assert.Empty(t, unpaid)
	net, plays, err := GetGameDayStats(6822, room.Game, tradeTestDay)
	require.NoError(t, err)
	assert.Equal(t, 1, plays)
	assert.Equal(t, coin(20), net)
}

func TestGameRoomPendingRefundPreservesPrincipalAndWagerLock(t *testing.T) {
	truncateTables(t)
	seedGameUser(t, 6831, 100)
	seedGameUser(t, 6832, 100)
	require.NoError(t, DB.Model(&GameCoinAccount{}).Where("user_id = ?", 6831).Updates(map[string]any{"withdrawable_balance": coin(90), "locked_wager": coin(7)}).Error)
	room := &GameRoom{Game: "cards", HostId: 6831, Seats: 3, Stake: coin(25), Escrow: coin(25)}
	_, err := CreateGameRoom(room, gameTestIp)
	require.NoError(t, err)
	_, err = JoinGameRoom(room, 6832, gameTestOtherIp, nil)
	require.NoError(t, err)
	require.NoError(t, DB.Model(&GameCoinAccount{}).Where("user_id = ?", 6831).Update("balance", common.MaxQuota-1).Error)
	require.NoError(t, CancelGameRoom(room, GameRoomEndCancel))
	assert.ErrorIs(t, CancelGameRoom(room, GameRoomEndCancel), ErrGameRoomChanged)
	guest, err := GetGameCoinAccount(6832)
	require.NoError(t, err)
	assert.Equal(t, coin(100), guest.Balance)
	assert.Equal(t, coin(100), guest.WithdrawableBalance)
	assert.Zero(t, guest.TotalWagered)
	pending, err := PendingGameRoomCredits(6831, room.Id)
	require.NoError(t, err)
	require.Len(t, pending, 1)
	assert.Equal(t, coin(25), pending[0].Amount)
	assert.Equal(t, coin(15), pending[0].Withdrawable)
	require.NoError(t, DB.Model(&GameCoinAccount{}).Where("user_id = ?", 6831).Updates(map[string]any{"balance": 0, "withdrawable_balance": 0}).Error)
	require.NoError(t, resetGameCoinLockedWagerIfEmptyTx(DB, 6831))
	require.NoError(t, DB.Exec("CREATE TRIGGER reject_refund BEFORE INSERT ON game_coin_logs BEGIN SELECT RAISE(ABORT, 'refund log failed'); END").Error)
	t.Cleanup(func() { require.NoError(t, DB.Exec("DROP TRIGGER IF EXISTS reject_refund").Error) })
	paid, err := ApplyPendingGameRoomCredit(pending[0].SeatId)
	require.ErrorContains(t, err, "refund log failed")
	assert.False(t, paid)
	assert.Zero(t, gameBalance(t, 6831))
	require.NoError(t, DB.Exec("DROP TRIGGER reject_refund").Error)
	paid, err = ApplyPendingGameRoomCredit(pending[0].SeatId)
	require.NoError(t, err)
	assert.True(t, paid)
	host, err := GetGameCoinAccount(6831)
	require.NoError(t, err)
	assert.Equal(t, coin(25), host.Balance)
	assert.Equal(t, coin(15), host.WithdrawableBalance)
	assert.Equal(t, coin(7), host.LockedWager)
	assert.Zero(t, host.TotalWagered)
}

func TestGameRoomLegacyPrincipalRequiresReview(t *testing.T) {
	truncateTables(t)
	seedGameUser(t, 6841, 100)
	room := createTestGameRoom(t, 6841, coin(25), 0)
	// 拆分数据损坏不能按容量不足处理。
	require.NoError(t, DB.Model(&GameRoomSeat{}).Where("room_id = ?", room.Id).Update("escrow_withdrawable", coin(26)).Error)
	assert.ErrorIs(t, CancelGameRoom(room, GameRoomEndCancel), ErrGameCoinAmountInvalid)
	assert.Equal(t, coin(75), gameBalance(t, 6841))
	// 历史空值只退还已知的余额，留存入座记录供核对。
	require.NoError(t, DB.Model(&GameRoomSeat{}).Where("room_id = ?", room.Id).Update("escrow_withdrawable", nil).Error)
	require.NoError(t, CancelGameRoom(room, GameRoomEndCancel))
	account, err := GetGameCoinAccount(6841)
	require.NoError(t, err)
	assert.Equal(t, coin(100), account.Balance)
	assert.Equal(t, coin(75), account.WithdrawableBalance)
	var review GameRoomCredit
	require.NoError(t, DB.Where("room_id = ?", room.Id).Take(&review).Error)
	assert.True(t, review.NeedsReview)
	assert.Equal(t, GameRoomCreditPaid, review.Status)
	assert.Equal(t, coin(25), review.Unrisked)
	assert.Positive(t, review.LogId)
}
