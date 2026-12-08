package model

import "time"

// CheckinRiskEvidence 仅存储服务端 HMAC 哈希后的风控关联键与结构化诊断详情，不落盘原始 IP 或 Cookie。
type CheckinRiskEvidence struct {
	Network string
	Client  string
	Device  string
	Detail  string
}

type CheckinClusterStats struct {
	DeviceAccounts       int `json:"device_accounts"`
	ClientAccounts       int `json:"client_accounts"`
	ClientMinuteAccounts int `json:"client_minute_accounts"`
}

type CheckinUsage struct {
	Calls int
	Days  int
}

// CheckinUsageSince 统计用户在 since 之后产生真实付费消费的调用次数与活跃天数。
// 零费用/免费调用不作为真实使用服务的证据。
func CheckinUsageSince(userID int, since int64) (CheckinUsage, error) {
	var rows []struct {
		CreatedAt int64
		Quota     int
	}
	err := LOG_DB.Model(&Log{}).
		Select("created_at, quota").
		Where("user_id = ? AND type = ? AND quota > 0 AND created_at >= ?", userID, LogTypeConsume, since).
		Order("id desc").
		Limit(200).
		Find(&rows).Error
	result := CheckinUsage{Calls: len(rows)}
	days := map[string]bool{}
	for _, row := range rows {
		days[time.Unix(row.CreatedAt, 0).In(time.Local).Format("2006-01-02")] = true
	}
	result.Days = len(days)
	if err == nil && result.Calls >= 3 && result.Days == 1 {
		// 活跃用户最新 200 条记录可能落在同一天，向前探查 1 条更早的付费消费避免误判单日用户。
		latest := time.Unix(rows[0].CreatedAt, 0).In(time.Local)
		dayStart := time.Date(latest.Year(), latest.Month(), latest.Day(), 0, 0, 0, 0, latest.Location()).Unix()
		var earlier []int
		err = LOG_DB.Model(&Log{}).
			Where("user_id = ? AND type = ? AND quota > 0 AND created_at >= ? AND created_at < ?", userID, LogTypeConsume, since, dayStart).
			Order("id desc").
			Limit(1).
			Pluck("id", &earlier).Error
		if len(earlier) > 0 {
			result.Days = 2
		}
	}
	return result, err
}

// GetCheckinClusterStats 统计同设备 24 小时、同网段+同客户端 5 分钟及 1 分钟内的其他签到账号数。
func GetCheckinClusterStats(userID int, network, client, device string, now int64) (CheckinClusterStats, error) {
	var result CheckinClusterStats
	count := func(since int64, conditions string, args ...interface{}) (int, error) {
		var n int64
		err := DB.Model(&Checkin{}).
			Where("created_at >= ? AND created_at <= ? AND user_id <> ?", since, now, userID).
			Where(conditions, args...).
			Distinct("user_id").
			Count(&n).Error
		return int(n), err
	}
	var err error
	if device != "" {
		result.DeviceAccounts, err = count(now-86400, "risk_device = ?", device)
		if err != nil {
			return result, err
		}
	}
	if network != "" && client != "" {
		result.ClientAccounts, err = count(now-300, "risk_network = ? AND risk_client = ?", network, client)
		if err != nil {
			return result, err
		}
		result.ClientMinuteAccounts, err = count(now-60, "risk_network = ? AND risk_client = ?", network, client)
	}
	return result, err
}
