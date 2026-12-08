package model

import (
	"errors"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"gorm.io/gorm"
)

// Checkin 签到记录
type Checkin struct {
	Id             int    `json:"id" gorm:"primaryKey;autoIncrement"`
	UserId         int    `json:"user_id" gorm:"not null;uniqueIndex:idx_user_checkin_date;index:idx_checkins_wallet_pending,priority:1"`
	CheckinDate    string `json:"checkin_date" gorm:"type:varchar(10);not null;uniqueIndex:idx_user_checkin_date"` // 格式: YYYY-MM-DD
	QuotaAwarded   int    `json:"quota_awarded" gorm:"type:bigint;not null"`
	CreatedAt      int64  `json:"created_at" gorm:"bigint;index:idx_checkin_risk_network_client_time,priority:3;index:idx_checkin_risk_device_time,priority:2"`
	WalletTracked  bool   `json:"-" gorm:"not null;index:idx_checkins_wallet_pending,priority:2"`
	RemainingQuota int    `json:"remaining_quota" gorm:"type:bigint;not null"`
	ExpiresAt      int64  `json:"expires_at" gorm:"bigint;not null;index"`
	ExpiredQuota   int    `json:"expired_quota" gorm:"type:bigint;not null"`
	SettledAt      int64  `json:"settled_at" gorm:"bigint;not null;index;index:idx_checkins_wallet_pending,priority:3"`
	RiskNetwork    string `json:"-" gorm:"type:varchar(64);index:idx_checkin_risk_network_client_time,priority:1"`
	RiskClient     string `json:"-" gorm:"type:varchar(64);index:idx_checkin_risk_network_client_time,priority:2"`
	RiskDevice     string `json:"-" gorm:"type:varchar(64);index:idx_checkin_risk_device_time,priority:1"`
	RiskScore      *int   `json:"-"`
	RiskEvidence   string `json:"-" gorm:"type:text"`
}

// CheckinRecord 用于API返回的签到记录（不包含敏感字段）
type CheckinRecord struct {
	CheckinDate  string `json:"checkin_date"`
	QuotaAwarded int    `json:"quota_awarded"`
}

func (Checkin) TableName() string {
	return "checkins"
}

// GetUserCheckinRecords 获取用户在指定日期范围内的签到记录
func GetUserCheckinRecords(userId int, startDate, endDate string) ([]Checkin, error) {
	var records []Checkin
	err := ReadDB().Where("user_id = ? AND checkin_date >= ? AND checkin_date <= ?",
		userId, startDate, endDate).
		Order("checkin_date DESC").
		Find(&records).Error
	return records, err
}

// HasCheckedInToday 检查用户今天是否已签到
func HasCheckedInToday(userId int) (bool, error) {
	today := time.Now().Format("2006-01-02")
	var count int64
	err := ReadDB().Model(&Checkin{}).
		Where("user_id = ? AND checkin_date = ?", userId, today).
		Count(&count).Error
	return count > 0, err
}

// UserCheckin 执行用户签到（不做客户端环境风控评分）。
func UserCheckin(userId int) (*Checkin, error) {
	return UserCheckinWithRisk(userId, 100, CheckinRiskEvidence{})
}

// UserCheckinWithRisk 执行用户签到，按 clientScore（0-100）压低非浏览器/脚本奖励，
// 并在同一事务内写入签到记录与增加用户余额（严格守住钱包 CAS 边界）。
func UserCheckinWithRisk(userId int, clientScore int, risk CheckinRiskEvidence) (*Checkin, error) {
	setting := operation_setting.GetCheckinSetting()
	if !setting.Enabled {
		return nil, errors.New("签到功能未启用")
	}

	hasChecked, err := HasCheckedInToday(userId)
	if err != nil {
		return nil, err
	}
	if hasChecked {
		return nil, errors.New("今日已签到")
	}

	// 奖励区间与特殊奖励直接入账，必须在执行前校验范围。
	if ValidateWalletQuota(setting.MinQuota) != nil || ValidateWalletQuota(setting.MaxQuota) != nil {
		return nil, errors.New("签到奖励额度配置超出有效范围")
	}
	now := time.Now()
	if setting.IsSpecialRewardDay(now) && ValidateWalletQuota(setting.SpecialQuota) != nil {
		return nil, errors.New("特殊签到奖励额度配置超出有效范围")
	}

	quotaAwarded := setting.ApplyClientScore(setting.RewardQuota(now), clientScore)
	if ValidateWalletQuota(quotaAwarded) != nil {
		return nil, errors.New("签到奖励额度超出有效范围")
	}

	today := now.Format("2006-01-02")
	scoreCopy := clientScore
	checkin := &Checkin{
		UserId:       userId,
		CheckinDate:  today,
		QuotaAwarded: quotaAwarded,
		CreatedAt:    now.Unix(),
		RiskNetwork:  risk.Network,
		RiskClient:   risk.Client,
		RiskDevice:   risk.Device,
		RiskScore:    &scoreCopy,
		RiskEvidence: risk.Detail,
	}
	if setting.IsExpireEnabled() {
		checkin.WalletTracked = true
		checkin.RemainingQuota = quotaAwarded
		checkin.ExpiresAt = checkinExpiresAt(now)
	}

	if common.UsingMainDatabase(common.DatabaseTypeSQLite) {
		return userCheckinWithWalletTx(checkin, userId, quotaAwarded)
	}
	return userCheckinWithWalletTx(checkin, userId, quotaAwarded)
}

func userCheckinWithWalletTx(checkin *Checkin, userId int, quotaAwarded int) (*Checkin, error) {
	_, err := walletUserTransaction(userId, func(tx *gorm.DB, user *User, _ int64) error {
		if err := tx.Create(checkin).Error; err != nil {
			return errors.New("签到失败，请稍后重试")
		}
		if quotaAwarded > 0 {
			if err := applyWalletUserQuotaDeltaTx(tx, user, quotaAwarded); err != nil {
				return errors.New("签到失败：更新额度出错")
			}
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	go func() {
		_ = cacheIncrUserQuota(userId, int64(quotaAwarded))
	}()
	return checkin, nil
}

// GetUserCheckinStats 获取用户签到统计信息
func GetUserCheckinStats(userId int, month string) (map[string]interface{}, error) {
	startDate := month + "-01"
	endDate := month + "-31"

	records, err := GetUserCheckinRecords(userId, startDate, endDate)
	if err != nil {
		return nil, err
	}

	checkinRecords := make([]CheckinRecord, len(records))
	for i, r := range records {
		checkinRecords[i] = CheckinRecord{
			CheckinDate:  r.CheckinDate,
			QuotaAwarded: r.QuotaAwarded,
		}
	}

	hasCheckedToday, _ := HasCheckedInToday(userId)

	var totalCheckins int64
	var totalQuota int64
	ReadDB().Model(&Checkin{}).Where("user_id = ?", userId).Count(&totalCheckins)
	ReadDB().Model(&Checkin{}).Where("user_id = ?", userId).Select("COALESCE(SUM(quota_awarded), 0)").Scan(&totalQuota)

	return map[string]interface{}{
		"total_quota":      totalQuota,
		"total_checkins":   totalCheckins,
		"checkin_count":    len(records),
		"checked_in_today": hasCheckedToday,
		"records":          checkinRecords,
	}, nil
}

// RecentCheckinTimestamps 返回该用户最近 limit 次签到的时间戳，供行为时间圆周统计分析。
func RecentCheckinTimestamps(userId int, limit int) ([]int64, error) {
	if limit <= 0 {
		limit = 14
	}
	var timestamps []int64
	err := DB.Model(&Checkin{}).
		Where("user_id = ? AND created_at > 0", userId).
		Order("created_at desc").
		Limit(limit).
		Pluck("created_at", &timestamps).Error
	return timestamps, err
}

// OldestUnsettledCheckinDate 返回早于 today 的最早未清算签到日期。
func OldestUnsettledCheckinDate(today string) (string, error) {
	var dates []string
	err := DB.Model(&Checkin{}).
		Where("settled_at = 0 AND checkin_date < ?", today).
		Order("checkin_date asc").
		Limit(1).
		Pluck("checkin_date", &dates).Error
	if err != nil || len(dates) == 0 {
		return "", err
	}
	return dates[0], nil
}

// SettleCheckinDate 清算指定日期的未结算签到记录：
//   - 未启用源账本追踪的历史记录（wallet_tracked=false）直接核销标记 settled_at，不扣减用户永久余额；
//   - 启用源账本追踪的记录通过 walletUserTransaction 仅回收未使用余额，绝不扣负或倒扣充值额度。
func SettleCheckinDate(date string, limit int) (int, int64, error) {
	if limit <= 0 {
		limit = 200
	}
	var rows []Checkin
	if err := DB.Where("checkin_date = ? AND settled_at = 0", date).
		Order("id asc").
		Limit(limit).
		Find(&rows).Error; err != nil {
		return 0, 0, err
	}
	settled := 0
	var total int64
	var legacyIDs []int
	for _, row := range rows {
		if !row.WalletTracked {
			legacyIDs = append(legacyIDs, row.Id)
		}
	}
	if len(legacyIDs) > 0 {
		res := DB.Model(&Checkin{}).
			Where("id IN ? AND settled_at = 0 AND wallet_tracked = ?", legacyIDs, false).
			Updates(map[string]interface{}{"settled_at": common.GetTimestamp(), "expired_quota": 0})
		if res.Error != nil {
			return 0, 0, res.Error
		}
		settled += int(res.RowsAffected)
	}
	for _, row := range rows {
		if !row.WalletTracked {
			continue
		}
		expired, err := walletUserTransaction(row.UserId, nil)
		if errors.Is(err, gorm.ErrRecordNotFound) {
			res := DB.Model(&Checkin{}).
				Where("id = ? AND settled_at = 0", row.Id).
				Updates(map[string]interface{}{"settled_at": common.GetTimestamp(), "remaining_quota": 0})
			if res.Error != nil {
				return settled, total, res.Error
			}
			settled += int(res.RowsAffected)
			continue
		}
		if err != nil {
			return settled, total, err
		}
		for _, grant := range expired {
			if grant.Id == row.Id {
				settled++
				total += int64(grant.ExpiredQuota)
			}
		}
	}
	return settled, total, nil
}
