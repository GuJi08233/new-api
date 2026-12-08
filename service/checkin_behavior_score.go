package service

import (
	"math"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
)

const (
	checkinBehaviorMaxScore   = 45
	behaviorMinSamples        = 7
	behaviorSampleSize        = 14
	behaviorUsageLookbackDays = 7
)

func secondsIntoLocalDay(ts int64) float64 {
	t := time.Unix(ts, 0).In(time.Local)
	return float64(t.Hour()*3600 + t.Minute()*60 + t.Second())
}

// circularStdDevSeconds 计算一组「当天第几秒」的圆周标准差。
// 使用圆周统计而非线性方差，避免 23:59 与 00:01 被误算成相差近 24 小时。
func circularStdDevSeconds(secondsOfDay []float64) float64 {
	n := float64(len(secondsOfDay))
	if n == 0 {
		return math.Inf(1)
	}
	var sumSin, sumCos float64
	for _, s := range secondsOfDay {
		angle := 2 * math.Pi * s / 86400.0
		sumSin += math.Sin(angle)
		sumCos += math.Cos(angle)
	}
	r := math.Hypot(sumSin/n, sumCos/n)
	if r <= 0 {
		return math.Inf(1)
	}
	if r >= 1-1e-12 {
		return 0
	}
	stdRadians := math.Sqrt(-2 * math.Log(r))
	return stdRadians * 86400.0 / (2 * math.Pi)
}

// gradedScore 将观测值连续线性映射到 [0, weight]，无阈值跳变，防二分探测。
func gradedScore(value, scriptAt, humanAt float64, weight int) int {
	if math.IsInf(value, 1) || value >= humanAt {
		return weight
	}
	if value <= scriptAt {
		return 0
	}
	ratio := (value - scriptAt) / (humanAt - scriptAt)
	return int(math.Round(ratio * float64(weight)))
}

// checkinBehaviorScore 根据最近 14 天签到时刻离散度与真实付费消费记录打分（0 ~ checkinBehaviorMaxScore）。
// 样本不足或近期有真实多日付费消费的正常用户一律给满分。
func checkinBehaviorScore(userId int, now time.Time) int {
	if !common.LogConsumeEnabled {
		return checkinBehaviorMaxScore
	}
	timestamps, err := model.RecentCheckinTimestamps(userId, behaviorSampleSize)
	if err != nil {
		return checkinBehaviorMaxScore
	}
	cutoff := now.AddDate(0, 0, -behaviorSampleSize).Unix()
	recent := timestamps[:0]
	for _, ts := range timestamps {
		if ts >= cutoff && ts <= now.Unix() {
			recent = append(recent, ts)
		}
	}
	timestamps = recent
	if len(timestamps) < behaviorMinSamples {
		return checkinBehaviorMaxScore
	}
	usage, err := model.CheckinUsageSince(userId, now.Add(-behaviorUsageLookbackDays*24*time.Hour).Unix())
	if err != nil {
		return checkinBehaviorMaxScore
	}
	if usage.Days >= 2 && usage.Calls >= 3 {
		return checkinBehaviorMaxScore
	}
	seconds := make([]float64, 0, len(timestamps))
	for _, ts := range timestamps {
		seconds = append(seconds, secondsIntoLocalDay(ts))
	}
	spread := circularStdDevSeconds(seconds)
	if spread >= 60 {
		return checkinBehaviorMaxScore
	}
	penalty := checkinBehaviorMaxScore - gradedScore(spread, 2, 60, checkinBehaviorMaxScore)
	return checkinBehaviorMaxScore - penalty
}
