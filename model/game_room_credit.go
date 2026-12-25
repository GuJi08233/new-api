package model

import (
	"fmt"

	"github.com/QuantumNous/new-api/common"
	"gorm.io/gorm"
)

const (
	GameRoomCreditPending = "pending"
	GameRoomCreditPaid    = "paid"
)

// GameRoomCredit 只保留容量不足的应付款和来源需要核对的旧押注。主键是入座记录 ID，
// 离座后即使座号被复用、房间被清理，原应付款仍可独立补记。
type GameRoomCredit struct {
	SeatId        int       `json:"seat_id" gorm:"primaryKey;autoIncrement:false"`
	RoomId        int       `json:"room_id"`
	UserId        int       `json:"-" gorm:"index:idx_room_credit_user,priority:1"`
	Game          string    `json:"game" gorm:"type:varchar(32)"`
	Event         string    `json:"event" gorm:"type:varchar(16)"`
	Amount        GameCoins `json:"amount" gorm:"type:bigint;not null"`
	Withdrawable  GameCoins `json:"withdrawable" gorm:"type:bigint;not null"`
	Unrisked      GameCoins `json:"-" gorm:"type:bigint;not null"`
	NeedsReview   bool      `json:"needs_review,omitempty"`
	Status        string    `json:"status" gorm:"type:varchar(16);index:idx_room_credit_user,priority:2;index:idx_room_credit_due,priority:1"`
	Reason        string    `json:"reason" gorm:"type:varchar(32)"`
	NextAttemptAt int64     `json:"-" gorm:"type:bigint;index:idx_room_credit_due,priority:2"`
	Attempts      int       `json:"-"`
	LogId         int       `json:"-"`
	CreatedAt     int64     `json:"created_at" gorm:"type:bigint"`
	PaidAt        int64     `json:"-" gorm:"type:bigint"`
}

// bookGameRoomCreditTx 退款冲销累计下注，结算只记一次净额。优先用不可提现部分承担风险，
// 未冒险本金只恢复原有资格，赢家另计派彩。旧流水没有提现拆分，保留待核对记录。
func bookGameRoomCreditTx(tx *gorm.DB, room *GameRoom, seat GameRoomSeat, event string, amount, payout, risked GameCoins, now int64) error {
	if room.Escrow <= 0 || room.Escrow >= common.MaxQuota || risked < 0 || risked > room.Escrow ||
		amount < 0 || amount >= common.MaxQuota || payout < 0 || payout > amount {
		return ErrGameCoinAmountInvalid
	}
	credit := GameRoomCredit{
		SeatId: seat.Id, RoomId: room.Id, Game: room.Game, UserId: seat.UserId, Event: event,
		Amount: amount, Withdrawable: payout, Unrisked: room.Escrow - risked, CreatedAt: now,
	}
	if principal := seat.EscrowWithdrawable; principal != nil {
		if *principal < 0 || *principal > room.Escrow {
			return ErrGameCoinAmountInvalid
		}
		credit.Withdrawable += min(*principal, credit.Unrisked, amount-payout)
	} else {
		credit.NeedsReview = credit.Unrisked > 0
	}
	fields := map[string]any{"updated_at": now}
	if event == "refund" {
		fields["total_wagered"] = gorm.Expr("total_wagered - ?", room.Escrow)
	} else {
		fields["total_wager_net"] = gorm.Expr("total_wager_net + ?", amount-room.Escrow)
	}
	if amount > 0 {
		paid, err := credit.payTx(tx, fields, now)
		if err != nil {
			return err
		}
		if paid {
			if credit.NeedsReview {
				return tx.Create(&credit).Error
			}
			return nil
		}
		credit.Status, credit.NextAttemptAt = GameRoomCreditPending, now
		credit.Reason = "balance_limit"
		if err := tx.Create(&credit).Error; err != nil {
			return err
		}
	}
	return tx.Model(&GameCoinAccount{}).Where("user_id = ?", seat.UserId).Updates(fields).Error
}

// payTx 仅在锁内确认账户缺少容量时返回 false, nil。条件更新或流水写入失败一律回滚。
func (credit *GameRoomCredit) payTx(tx *gorm.DB, fields map[string]any, now int64) (bool, error) {
	if credit.Amount <= 0 || credit.Amount >= common.MaxQuota || credit.Withdrawable < 0 || credit.Withdrawable > credit.Amount {
		return false, ErrGameCoinAmountInvalid
	}
	var account GameCoinAccount
	if err := lockForUpdate(tx).Where("user_id = ?", credit.UserId).Take(&account).Error; err != nil {
		return false, err
	}
	if account.Balance < 0 || account.Balance >= common.MaxQuota || account.WithdrawableBalance < 0 || account.WithdrawableBalance > account.Balance {
		return false, ErrGameCoinAmountInvalid
	}
	if account.Balance > common.MaxQuota-1-credit.Amount {
		return false, nil
	}
	fields["withdrawable_balance"] = gorm.Expr("withdrawable_balance + ?", credit.Withdrawable)
	balance, err := creditGameCoinsTx(tx, credit.UserId, credit.Amount, fields)
	if err != nil {
		return false, err
	}
	log := GameCoinLog{
		UserId: credit.UserId, Type: GameCoinLogTypeGamePvp, Amount: credit.Amount, Balance: balance,
		RefId: gameRoomRef(credit.RoomId), Remark: credit.Game + ":" + credit.Event, CreatedAt: now,
	}
	if err := tx.Create(&log).Error; err != nil {
		return false, err
	}
	credit.LogId, credit.PaidAt, credit.Status = log.Id, now, GameRoomCreditPaid
	return true, nil
}

// ApplyPendingGameRoomCredit 只补余额和流水，不重放赛果、抽成或统计。返回本次是否实际入账。
func ApplyPendingGameRoomCredit(seatId int) (bool, error) {
	var credit GameRoomCredit
	var paid bool
	err := DB.Transaction(func(tx *gorm.DB) error {
		if err := lockForUpdate(tx).Where("seat_id = ?", seatId).Take(&credit).Error; err != nil {
			return err
		}
		if credit.Status != GameRoomCreditPending {
			return nil
		}
		now := common.GetTimestamp()
		var err error
		paid, err = credit.payTx(tx, map[string]any{}, now)
		if err != nil {
			return err
		}
		updates := map[string]any{"status": credit.Status, "paid_at": credit.PaidAt, "log_id": credit.LogId}
		if !paid {
			credit.Attempts++
			updates = map[string]any{"attempts": credit.Attempts, "next_attempt_at": now + (30 << min(credit.Attempts-1, 7))}
		}
		result := tx.Model(&GameRoomCredit{}).Where("seat_id = ? AND status = ?", seatId, GameRoomCreditPending).Updates(updates)
		if result.Error != nil {
			return result.Error
		}
		if result.RowsAffected != 1 {
			return ErrGameRoomChanged
		}
		return nil
	})
	if err != nil {
		return false, err
	}
	if credit.Status == GameRoomCreditPending && (credit.Attempts == 1 || credit.Attempts%24 == 0) {
		common.SysError(fmt.Sprintf("game room %d seat %d credit pending: balance limit, attempts %d", credit.RoomId, seatId, credit.Attempts))
	}
	return paid, nil
}

func ListDueGameRoomCredits(now int64, after, limit int) ([]int, error) {
	var ids []int
	err := DB.Model(&GameRoomCredit{}).Where("status = ? AND next_attempt_at <= ? AND seat_id > ?", GameRoomCreditPending, now, after).
		Order("seat_id").Limit(limit).Pluck("seat_id", &ids).Error
	return ids, err
}

// PendingGameRoomCredits 返回本人因余额上限待入账的明细，roomId 为 0 时包含已清理的旧房。
func PendingGameRoomCredits(userId, roomId int) ([]GameRoomCredit, error) {
	query := DB.Where("user_id = ? AND status = ?", userId, GameRoomCreditPending)
	if roomId > 0 {
		query = query.Where("room_id = ?", roomId)
	}
	var credits []GameRoomCredit
	err := query.Order("seat_id").Find(&credits).Error
	return credits, err
}
