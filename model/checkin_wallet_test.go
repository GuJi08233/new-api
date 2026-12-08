package model

import (
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func setupCheckinWalletTest(t *testing.T, minQuota, maxQuota int, expireEnabled bool) {
	t.Helper()
	require.NoError(t, DB.AutoMigrate(&Checkin{}, &WalletCharge{}))
	truncateTables(t)
	require.NoError(t, DB.Exec("DELETE FROM checkins").Error)
	require.NoError(t, DB.Exec("DELETE FROM wallet_charges").Error)
	t.Cleanup(func() {
		DB.Exec("DELETE FROM checkins")
		DB.Exec("DELETE FROM wallet_charges")
	})

	checkin := operation_setting.GetCheckinSetting()
	origin := *checkin
	t.Cleanup(func() { *checkin = origin })
	checkin.Enabled = true
	checkin.MinQuota = minQuota
	checkin.MaxQuota = maxQuota
	checkin.ExpireEnabled = expireEnabled
	checkin.SpecialEnabled = false
	checkin.ClientCheckEnabled = false
}

func TestCheckinWalletSourceLedgerPriorityAndExpiredRefund(t *testing.T) {
	setupCheckinWalletTest(t, 300, 300, true)

	require.NoError(t, DB.Create(&User{Id: 9101, Username: "wallet-u1", Quota: 500, Status: common.UserStatusEnabled, AffCode: "wu1"}).Error)

	// 1. 当日有效签到记入源账本
	rec, err := UserCheckinWithRisk(9101, 100, CheckinRiskEvidence{})
	require.NoError(t, err)
	require.NotNil(t, rec)
	assert.True(t, rec.WalletTracked)
	assert.Equal(t, 300, rec.QuotaAwarded)
	assert.Equal(t, 300, rec.RemainingQuota)
	assert.Greater(t, rec.ExpiresAt, common.GetTimestamp())

	hasGrants, err := HasPendingCheckinGrants(9101)
	require.NoError(t, err)
	assert.True(t, hasGrants)

	// 2. 预扣 400：优先消耗 300 签到额度 + 100 永久额度，总余额剩 400
	charge, err := ReserveWalletCharge(9101, 400)
	require.NoError(t, err)
	assert.Equal(t, 100, charge.PermanentQuota)

	quota, err := GetUserQuota(9101, false)
	require.NoError(t, err)
	assert.Equal(t, 400, quota)

	var grant Checkin
	require.NoError(t, DB.First(&grant, rec.Id).Error)
	assert.Equal(t, 0, grant.RemainingQuota)

	// 3. 结算下调到 250（退 150）：先退永久 100，再退未过期签到 50
	require.NoError(t, SetWalletChargeQuota(9101, charge.Id, 250, true))
	quota, err = GetUserQuota(9101, false)
	require.NoError(t, err)
	assert.Equal(t, 550, quota)

	require.NoError(t, DB.First(&grant, rec.Id).Error)
	assert.Equal(t, 50, grant.RemainingQuota)

	// 4. 再预扣 50（全部来自签到剩余），然后模拟跨日过期再全额退款：过期签到部分绝不转正为永久余额
	charge2, err := ReserveWalletCharge(9101, 50)
	require.NoError(t, err)
	assert.Equal(t, 0, charge2.PermanentQuota)

	require.NoError(t, DB.Model(&Checkin{}).Where("id = ?", rec.Id).Update("expires_at", common.GetTimestamp()-10).Error)
	require.NoError(t, RefundWalletCharge(9101, charge2.Id))

	// 幂等重复退款无副作用
	require.NoError(t, RefundWalletCharge(9101, charge2.Id))

	quota, err = GetUserQuota(9101, false)
	require.NoError(t, err)
	assert.Equal(t, 500, quota, "过期签到预扣退款绝不能变成永久余额")

	require.NoError(t, DB.First(&grant, rec.Id).Error)
	assert.Equal(t, 0, grant.RemainingQuota)
	assert.Equal(t, 50, grant.ExpiredQuota)
	assert.Greater(t, grant.SettledAt, int64(0))
}

func TestSettleCheckinDateExpiresOnlyTrackedGrantsAndPreservesPermanentBalance(t *testing.T) {
	setupCheckinWalletTest(t, 200, 200, true)

	require.NoError(t, DB.Create(&User{Id: 9102, Username: "wallet-u2", Quota: 700, Status: common.UserStatusEnabled, AffCode: "wu2"}).Error)
	require.NoError(t, DB.Create(&User{Id: 9103, Username: "wallet-u3", Quota: 500, Status: common.UserStatusEnabled, AffCode: "wu3"}).Error)

	pastDate := "2026-01-10"
	pastExpiry := common.GetTimestamp() - 3600
	// u2 有未用完的 tracked 签到额度 200（余额 700 = 500 永久 + 200 签到）
	require.NoError(t, DB.Create(&Checkin{
		UserId:         9102,
		CheckinDate:    pastDate,
		QuotaAwarded:   200,
		WalletTracked:  true,
		RemainingQuota: 200,
		ExpiresAt:      pastExpiry,
		CreatedAt:      pastExpiry - 86400,
	}).Error)
	// u3 是旧版未跟踪的签到记录（wallet_tracked=false），清算绝不能扣减其永久余额
	require.NoError(t, DB.Create(&Checkin{
		UserId:         9103,
		CheckinDate:    pastDate,
		QuotaAwarded:   200,
		WalletTracked:  false,
		RemainingQuota: 0,
		ExpiresAt:      0,
		CreatedAt:      pastExpiry - 86400,
	}).Error)

	today := "2026-01-11"
	oldest, err := OldestUnsettledCheckinDate(today)
	require.NoError(t, err)
	assert.Equal(t, pastDate, oldest)

	settled, totalExpired, err := SettleCheckinDate(pastDate, 100)
	require.NoError(t, err)
	assert.Equal(t, 2, settled)
	assert.EqualValues(t, 200, totalExpired)

	q2, err := GetUserQuota(9102, false)
	require.NoError(t, err)
	assert.Equal(t, 500, q2, "u2 仅回收 200 未用签到额度，保留 500 永久余额")

	q3, err := GetUserQuota(9103, false)
	require.NoError(t, err)
	assert.Equal(t, 500, q3, "旧版未跟踪签到不受回收影响")

	oldestAfter, err := OldestUnsettledCheckinDate(today)
	require.NoError(t, err)
	assert.Empty(t, oldestAfter)
}

func TestCheckinSettingSpecialWeekdayAndScoreScaling(t *testing.T) {
	cfg := operation_setting.CheckinSetting{
		Enabled:        true,
		MinQuota:       100,
		MaxQuota:       500,
		SpecialEnabled: true,
		SpecialWeekday: 3, // Wednesday
		SpecialQuota:   900,
	}
	wed := time.Date(2026, 12, 9, 10, 0, 0, 0, time.Local) // 2026-12-09 is Wednesday
	thu := wed.AddDate(0, 0, 1)

	assert.Equal(t, 3, operation_setting.CheckinWeekday(wed))
	assert.True(t, cfg.IsSpecialRewardDay(wed))
	assert.False(t, cfg.IsSpecialRewardDay(thu))
	assert.Equal(t, 900, cfg.RewardQuota(wed))

	assert.Equal(t, 900, cfg.ApplyClientScore(900, 100))
	assert.Equal(t, 500, cfg.ApplyClientScore(900, 50))
	assert.Equal(t, 100, cfg.ApplyClientScore(900, 0))
	assert.Equal(t, 100, cfg.ApplyClientScore(900, -10))
	assert.Equal(t, 80, cfg.ApplyClientScore(80, 0), "奖励本身低于 MinQuota 时不应被放大")
}
