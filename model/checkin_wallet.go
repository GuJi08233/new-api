package model

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/logger"
	"gorm.io/gorm"
)

var ErrInsufficientWalletQuota = errors.New("wallet quota insufficient")

// WalletCharge 记录消费在当日签到额度与永久余额之间的来源分配，
// 保证消费优先扣签到额度、退款优先退永久额度且过期签到额度绝不转正为永久余额。
type WalletCharge struct {
	Id             int    `gorm:"primaryKey;autoIncrement"`
	UserId         int    `gorm:"not null;index"`
	Quota          int    `gorm:"type:bigint;not null"`
	PermanentQuota int    `gorm:"type:bigint;not null"`
	Allocations    string `gorm:"type:text"`
	Refunded       bool   `gorm:"not null"`
	CreatedAt      int64  `gorm:"bigint;index"`
}

func (WalletCharge) TableName() string {
	return "wallet_charges"
}

type walletExpiryLogsKey struct{}

func withWalletExpiryLogs(tx *gorm.DB, logs *[]Checkin) *gorm.DB {
	return tx.WithContext(context.WithValue(tx.Statement.Context, walletExpiryLogsKey{}, logs))
}

func addWalletExpiryLog(tx *gorm.DB, row Checkin, amount int) {
	if logs, ok := tx.Statement.Context.Value(walletExpiryLogsKey{}).(*[]Checkin); ok && amount > 0 {
		row.ExpiredQuota = amount
		*logs = append(*logs, row)
	}
}

type walletPart struct {
	CheckinId int `json:"checkin_id"`
	Quota     int `json:"quota"`
}

func checkinExpiresAt(now time.Time) int64 {
	return time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, now.Location()).AddDate(0, 0, 1).Unix()
}

// HasPendingCheckinGrants 判断用户是否存在尚未清算的当日有效签到额度。
// 无此类记录时钱包扣费直接走无事务 CAS 快速路径，不增加任何开销。
func HasPendingCheckinGrants(userID int) (bool, error) {
	if userID <= 0 || DB == nil {
		return false, nil
	}
	var ids []int
	err := DB.Model(&Checkin{}).
		Where("user_id = ? AND wallet_tracked = ? AND settled_at = 0", userID, true).
		Limit(1).
		Pluck("id", &ids).Error
	if err != nil && !DB.Migrator().HasTable(&Checkin{}) {
		return false, nil
	}
	return len(ids) > 0, err
}

// expireDueCheckinGrantsIfAny 在读取余额前按需惰性清算已到期的当日有效签到额度。
func expireDueCheckinGrantsIfAny(userID int) {
	if userID <= 0 || DB == nil {
		return
	}
	now := common.GetTimestamp()
	var ids []int
	err := DB.Model(&Checkin{}).
		Where("user_id = ? AND wallet_tracked = ? AND settled_at = 0 AND expires_at > 0 AND expires_at <= ?", userID, true, now).
		Limit(1).
		Pluck("id", &ids).Error
	if err != nil || len(ids) == 0 {
		return
	}
	if expErr := ExpireUserCheckinQuota(userID); expErr != nil {
		common.SysLog("failed to expire due checkin quota: " + expErr.Error())
	}
}

func lockWalletUser(tx *gorm.DB, userID int) (*User, error) {
	if common.UsingMainDatabase(common.DatabaseTypeSQLite) || tx.Dialector.Name() == "sqlite" {
		// SQLite 不支持 FOR UPDATE，先以无副作用更新升级为写锁避免并发 SQLITE_BUSY。
		if err := tx.Model(&User{}).Where("id = ?", userID).
			UpdateColumn("quota", gorm.Expr("quota")).Error; err != nil {
			return nil, err
		}
	}
	var user User
	err := lockForUpdate(tx).Select("id", "quota").First(&user, userID).Error
	return &user, err
}

func applyWalletUserQuotaDeltaTx(tx *gorm.DB, user *User, delta int) error {
	if delta == 0 {
		return nil
	}
	if delta <= common.MinQuota || delta >= common.MaxQuota {
		return ErrQuotaOutOfRange
	}
	query := tx.Model(&User{}).Where("id = ?", user.Id)
	if delta > 0 {
		query = query.Where("quota <= ?", common.MaxQuota-1-delta)
	} else {
		query = query.Where("quota >= ?", common.MinQuota+1-delta)
	}
	result := query.Update("quota", gorm.Expr("quota + ?", delta))
	if result.Error != nil {
		return result.Error
	}
	if result.RowsAffected != 1 {
		return ErrQuotaOutOfRange
	}
	user.Quota += delta
	return nil
}

func expireCheckinWalletTx(tx *gorm.DB, user *User, now int64) ([]Checkin, error) {
	var rows []Checkin
	err := tx.Where("user_id = ? AND wallet_tracked = ? AND settled_at = 0 AND expires_at > 0 AND expires_at <= ?",
		user.Id, true, now).
		Order("id asc").
		Find(&rows).Error
	if err != nil {
		return nil, err
	}
	for i := range rows {
		row := &rows[i]
		amount := min(max(0, user.Quota), max(0, row.RemainingQuota))
		if amount > 0 {
			if err := applyWalletUserQuotaDeltaTx(tx, user, -amount); err != nil {
				return nil, err
			}
		}
		if err := tx.Model(row).Updates(map[string]interface{}{
			"settled_at":      now,
			"remaining_quota": 0,
			"expired_quota":   gorm.Expr("expired_quota + ?", amount),
		}).Error; err != nil {
			return nil, err
		}
		row.ExpiredQuota = amount
		addWalletExpiryLog(tx, *row, amount)
	}
	return rows, nil
}

func walletUserTransaction(userID int, fn func(*gorm.DB, *User, int64) error) ([]Checkin, error) {
	var expired, expiryLogs []Checkin
	err := DB.Transaction(func(tx *gorm.DB) error {
		tx = withWalletExpiryLogs(tx, &expiryLogs)
		user, err := lockWalletUser(tx, userID)
		if err != nil {
			return err
		}
		now := common.GetTimestamp()
		expired, err = expireCheckinWalletTx(tx, user, now)
		if err != nil {
			return err
		}
		if fn != nil {
			return fn(tx, user, now)
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	_ = InvalidateUserCache(userID)
	recordExpiredCheckinQuota(expiryLogs)
	return expired, nil
}

func recordExpiredCheckinQuota(expired []Checkin) {
	for _, row := range expired {
		if row.ExpiredQuota > 0 {
			RecordLog(NewLogSource("", ""), row.UserId, LogTypeSystem,
				fmt.Sprintf("签到额度当日有效：%s 发放 %s，剩余回收 %s",
					row.CheckinDate, logger.LogQuota(row.QuotaAwarded), logger.LogQuota(row.ExpiredQuota)))
		}
	}
}

// ExpireUserCheckinQuota 惰性清算该用户所有已到期但未结算的签到额度。
func ExpireUserCheckinQuota(userID int) error {
	_, err := walletUserTransaction(userID, nil)
	return err
}

func debitCheckinWalletTx(tx *gorm.DB, user *User, amount int, allowOverdraw bool, now int64) ([]walletPart, int, error) {
	if amount < 0 || amount >= common.MaxQuota {
		return nil, 0, ErrQuotaOutOfRange
	}
	if !allowOverdraw && user.Quota < amount {
		return nil, 0, ErrInsufficientWalletQuota
	}
	parts := []walletPart{}
	left := amount
	if amount > 0 {
		var grants []Checkin
		err := tx.Where("user_id = ? AND wallet_tracked = ? AND settled_at = 0 AND remaining_quota > 0 AND expires_at > ?",
			user.Id, true, now).
			Order("expires_at asc, id asc").
			Find(&grants).Error
		if err != nil {
			return nil, 0, err
		}
		for _, grant := range grants {
			n := min(left, grant.RemainingQuota)
			if n <= 0 {
				break
			}
			if err := tx.Model(&Checkin{}).Where("id = ?", grant.Id).
				Update("remaining_quota", gorm.Expr("remaining_quota - ?", n)).Error; err != nil {
				return nil, 0, err
			}
			parts = append(parts, walletPart{CheckinId: grant.Id, Quota: n})
			left -= n
		}
		if err := applyWalletUserQuotaDeltaTx(tx, user, -amount); err != nil {
			return nil, 0, err
		}
	}
	return parts, left, nil
}

// ConsumeCheckinGrantsForManualAdjust 在管理员手动扣减或覆盖额度时同步扣减未过期签到剩余额，
// 防止覆盖低余额后次日签到回收再次扣减永久余额。
func ConsumeCheckinGrantsForManualAdjust(userID int, debitAmount int) error {
	if userID <= 0 || debitAmount <= 0 {
		return nil
	}
	hasGrants, err := HasPendingCheckinGrants(userID)
	if err != nil || !hasGrants {
		return err
	}
	_, err = walletUserTransaction(userID, func(tx *gorm.DB, user *User, now int64) error {
		left := debitAmount
		var grants []Checkin
		if err := tx.Where("user_id = ? AND wallet_tracked = ? AND settled_at = 0 AND remaining_quota > 0 AND expires_at > ?",
			user.Id, true, now).
			Order("expires_at asc, id asc").
			Find(&grants).Error; err != nil {
			return err
		}
		for _, grant := range grants {
			n := min(left, grant.RemainingQuota)
			if n <= 0 {
				break
			}
			if err := tx.Model(&Checkin{}).Where("id = ?", grant.Id).
				Update("remaining_quota", gorm.Expr("remaining_quota - ?", n)).Error; err != nil {
				return err
			}
			left -= n
		}
		return nil
	})
	return err
}

// ReserveWalletCharge 在同一事务内完成签到额度懒过期与源账本预扣。
func ReserveWalletCharge(userID, amount int) (*WalletCharge, error) {
	if amount < 0 || amount >= common.MaxQuota {
		return nil, ErrQuotaOutOfRange
	}
	row := &WalletCharge{UserId: userID, Allocations: "[]"}
	_, err := walletUserTransaction(userID, func(tx *gorm.DB, u *User, now int64) error {
		row.CreatedAt = now
		if err := tx.Create(row).Error; err != nil {
			return err
		}
		return setWalletChargeTx(tx, u, row, amount, false, false, now)
	})
	return row, err
}

// SetWalletChargeQuota 将一笔 WalletCharge 调整到目标绝对金额（支持流式追加预扣与最终多退少补）。
func SetWalletChargeQuota(userID, chargeID, target int, allowOverdraw bool) error {
	if target < 0 || target >= common.MaxQuota {
		return ErrQuotaOutOfRange
	}
	_, err := walletUserTransaction(userID, func(tx *gorm.DB, u *User, now int64) error {
		return changeWalletChargeTx(tx, u, chargeID, target, allowOverdraw, false, now)
	})
	return err
}

// RefundWalletCharge 幂等全额退还一笔预扣账单（已过期的签到预扣转为 expired_quota，不变成永久余额）。
func RefundWalletCharge(userID, chargeID int) error {
	_, err := walletUserTransaction(userID, func(tx *gorm.DB, u *User, now int64) error {
		return changeWalletChargeTx(tx, u, chargeID, 0, true, true, now)
	})
	return err
}

func changeWalletChargeTx(tx *gorm.DB, user *User, chargeID, target int, allowOverdraw, refund bool, now int64) error {
	var row WalletCharge
	if err := tx.Where("id = ? AND user_id = ?", chargeID, user.Id).First(&row).Error; err != nil {
		return err
	}
	return setWalletChargeTx(tx, user, &row, target, allowOverdraw, refund, now)
}

func setWalletChargeTx(tx *gorm.DB, user *User, row *WalletCharge, target int, allowOverdraw, refund bool, now int64) error {
	if row.Refunded {
		if refund {
			return nil
		}
		return errors.New("wallet charge already refunded")
	}
	parts := []walletPart{}
	if row.Allocations != "" {
		if err := common.UnmarshalJsonStr(row.Allocations, &parts); err != nil {
			return err
		}
	}
	delta := max(target, 0) - max(row.Quota, 0)
	if delta > 0 {
		added, paid, err := debitCheckinWalletTx(tx, user, delta, allowOverdraw, now)
		if err != nil {
			return err
		}
		row.PermanentQuota += paid
		for _, p := range added {
			found := false
			for i := range parts {
				if parts[i].CheckinId == p.CheckinId {
					parts[i].Quota += p.Quota
					found = true
					break
				}
			}
			if !found {
				parts = append(parts, p)
			}
		}
	} else if delta < 0 {
		left := -delta
		// 优先退还永久余额，保持「先消耗签到额度」语义；已过期签到额度的退款不再返还可用余额。
		paid := min(left, row.PermanentQuota)
		row.PermanentQuota -= paid
		left -= paid
		credit := paid
		for i := len(parts) - 1; i >= 0 && left > 0; i-- {
			n := min(left, parts[i].Quota)
			if n == 0 {
				continue
			}
			var grant Checkin
			if err := tx.Where("id = ? AND user_id = ?", parts[i].CheckinId, user.Id).First(&grant).Error; err != nil {
				return err
			}
			if grant.WalletTracked && grant.SettledAt == 0 && grant.ExpiresAt > now {
				if err := tx.Model(&grant).Update("remaining_quota", gorm.Expr("remaining_quota + ?", n)).Error; err != nil {
					return err
				}
				credit += n
			} else {
				if err := tx.Model(&grant).Update("expired_quota", gorm.Expr("expired_quota + ?", n)).Error; err != nil {
					return err
				}
				addWalletExpiryLog(tx, grant, n)
			}
			parts[i].Quota -= n
			left -= n
		}
		if left != 0 {
			return errors.New("wallet charge allocation mismatch")
		}
		if credit > 0 {
			if err := applyWalletUserQuotaDeltaTx(tx, user, credit); err != nil {
				return err
			}
		}
	}
	encoded, err := common.Marshal(parts)
	if err != nil {
		return err
	}
	row.Quota = target
	row.Allocations = string(encoded)
	row.Refunded = refund
	return tx.Model(row).Select("quota", "permanent_quota", "allocations", "refunded").Updates(row).Error
}
