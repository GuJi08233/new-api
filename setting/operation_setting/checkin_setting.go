package operation_setting

import (
	"math/rand"
	"time"

	"github.com/QuantumNous/new-api/setting/config"
)

// CheckinSetting 签到功能配置
type CheckinSetting struct {
	Enabled        bool `json:"enabled"`         // 是否启用签到功能
	MinQuota       int  `json:"min_quota"`       // 签到最小额度奖励
	MaxQuota       int  `json:"max_quota"`       // 签到最大额度奖励
	SpecialEnabled bool `json:"special_enabled"` // 是否启用特殊星期签到奖励
	SpecialWeekday int  `json:"special_weekday"` // 特殊星期，1=周一，7=周日
	SpecialQuota   int  `json:"special_quota"`   // 特殊星期固定额度奖励
	ExpireEnabled  bool `json:"expire_enabled"`  // 是否启用签到额度当日有效（次日回收未使用部分）
	// ClientCheckEnabled 启用后，非浏览器环境、定时脚本或异常聚集账号的签到会被静默压低到区间下沿而非被拒绝。
	ClientCheckEnabled bool `json:"client_check_enabled"`
}

// 默认配置
var checkinSetting = CheckinSetting{
	Enabled:            false,
	MinQuota:           1000,
	MaxQuota:           10000,
	SpecialEnabled:     false,
	SpecialWeekday:     1,
	SpecialQuota:       0,
	ExpireEnabled:      false,
	ClientCheckEnabled: false,
}

func init() {
	// 注册到全局配置管理器
	config.GlobalConfig.Register("checkin_setting", &checkinSetting)
}

// GetCheckinSetting 获取签到配置
func GetCheckinSetting() *CheckinSetting {
	return &checkinSetting
}

// IsCheckinEnabled 是否启用签到功能
func IsCheckinEnabled() bool {
	return checkinSetting.Enabled
}

// GetCheckinQuotaRange 获取签到额度范围
func GetCheckinQuotaRange() (min, max int) {
	return checkinSetting.MinQuota, checkinSetting.MaxQuota
}

// CheckinWeekday 将 Go 的 Weekday 映射为签到配置使用的 1=周一 ... 7=周日。
func CheckinWeekday(now time.Time) int {
	weekday := int(now.Weekday())
	if weekday == 0 {
		return 7
	}
	return weekday
}

// IsSpecialRewardDay 判断指定时间是否命中特殊星期固定奖励。
func (setting CheckinSetting) IsSpecialRewardDay(now time.Time) bool {
	return setting.SpecialEnabled &&
		setting.SpecialWeekday >= 1 &&
		setting.SpecialWeekday <= 7 &&
		setting.SpecialWeekday == CheckinWeekday(now)
}

// IsExpireEnabled 是否启用签到额度当日有效。签到功能本身关闭时该开关无意义。
func (setting CheckinSetting) IsExpireEnabled() bool {
	return setting.Enabled && setting.ExpireEnabled
}

// ApplyClientScore 按签到信任分（0-100）线性压低签到奖励。
// score=100 原样返回；score=0 压到 MinQuota；中间连续插值、无阈值跳变，
// 结果始终落在 [MinQuota, reward] 内，不向调用方暴露是否命中风控。
func (setting CheckinSetting) ApplyClientScore(reward int, score int) int {
	if score >= 100 {
		return reward
	}
	if score < 0 {
		score = 0
	}
	floor := setting.MinQuota
	if floor < 0 {
		floor = 0
	}
	if reward <= floor {
		return reward
	}
	return floor + int(int64(reward-floor)*int64(score)/100)
}

// RewardQuota 获取指定时间的签到奖励额度，特殊星期命中时覆盖随机奖励。
func (setting CheckinSetting) RewardQuota(now time.Time) int {
	if setting.IsSpecialRewardDay(now) {
		return setting.SpecialQuota
	}
	quotaAwarded := setting.MinQuota
	if setting.MaxQuota > setting.MinQuota {
		quotaAwarded = setting.MinQuota + rand.Intn(setting.MaxQuota-setting.MinQuota+1)
	}
	return quotaAwarded
}
