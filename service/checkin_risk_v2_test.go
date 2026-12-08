package service

import (
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/QuantumNous/new-api/setting/system_setting"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func setupCheckinRiskV2Test(t *testing.T) {
	t.Helper()
	setupRealtimeGuardTest(t)
	require.NoError(t, model.DB.AutoMigrate(&model.Checkin{}))
	require.NoError(t, model.DB.Exec("DELETE FROM checkins").Error)
	require.NoError(t, model.LOG_DB.AutoMigrate(&model.Log{}))
	require.NoError(t, model.LOG_DB.Exec("DELETE FROM logs").Error)

	originCheckin := *operation_setting.GetCheckinSetting()
	originLogConsume := common.LogConsumeEnabled
	originServerAddr := system_setting.ServerAddress
	t.Cleanup(func() {
		*operation_setting.GetCheckinSetting() = originCheckin
		common.LogConsumeEnabled = originLogConsume
		system_setting.ServerAddress = originServerAddr
		model.DB.Exec("DELETE FROM checkins")
		model.LOG_DB.Exec("DELETE FROM logs")
	})

	setting := operation_setting.GetCheckinSetting()
	setting.Enabled = true
	setting.ClientCheckEnabled = true
	common.LogConsumeEnabled = true
}

func makeBrowserCheckinCtx(host, ip, ua string, headers map[string]string, cookies ...*http.Cookie) *gin.Context {
	w := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(w)
	req := httptest.NewRequest(http.MethodPost, "https://"+host+"/api/user/checkin", nil)
	req.Host = host
	req.RemoteAddr = ip + ":44321"
	if ua != "" {
		req.Header.Set("User-Agent", ua)
	}
	for k, v := range headers {
		req.Header.Set(k, v)
	}
	for _, ck := range cookies {
		req.AddCookie(ck)
	}
	c.Request = req
	return c
}

func TestCheckinClientEnvironmentScore(t *testing.T) {
	gin.SetMode(gin.TestMode)
	originAddr := system_setting.ServerAddress
	t.Cleanup(func() { system_setting.ServerAddress = originAddr })
	system_setting.ServerAddress = "https://ui.example.com"

	chromeUA := "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36"

	cases := []struct {
		name     string
		ua       string
		headers  map[string]string
		expected int
	}{
		{
			name: "normal same-origin browser",
			ua:   chromeUA,
			headers: map[string]string{
				"Origin":          "https://api.example.com",
				"Referer":         "https://api.example.com/console/personal",
				"Sec-Fetch-Mode":  "cors",
				"Sec-Fetch-Site":  "same-origin",
				"Sec-Fetch-Dest":  "empty",
				"Accept-Language": "zh-CN,zh;q=0.9",
			},
			expected: checkinHeaderMaxScore,
		},
		{
			name: "separate configured frontend origin allowed on cross-site",
			ua:   chromeUA,
			headers: map[string]string{
				"Origin":          "https://ui.example.com",
				"Sec-Fetch-Mode":  "cors",
				"Sec-Fetch-Site":  "cross-site",
				"Sec-Fetch-Dest":  "empty",
				"Accept-Language": "en-US",
			},
			expected: checkinHeaderMaxScore,
		},
		{
			name:     "curl script UA gets zero",
			ua:       "curl/8.5.0",
			headers:  map[string]string{"Origin": "https://api.example.com"},
			expected: 0,
		},
		{
			name:     "headless chrome gets zero",
			ua:       "Mozilla/5.0 HeadlessChrome/125.0.0.0 Safari/537.36",
			headers:  map[string]string{"Origin": "https://api.example.com"},
			expected: 0,
		},
		{
			name: "foreign origin and mismatched fetch headers penalized",
			ua:   chromeUA,
			headers: map[string]string{
				"Origin":         "https://evil.example.net",
				"Sec-Fetch-Site": "cross-site",
				"Sec-Fetch-Mode": "navigate",
			},
			expected: checkinHeaderMaxScore - 36,
		},
		{
			name:     "bare Mozilla UA with all auxiliary headers missing penalized heavily",
			ua:       chromeUA,
			headers:  map[string]string{},
			expected: checkinHeaderMaxScore - 45,
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			c := makeBrowserCheckinCtx("api.example.com", "198.51.100.10", tc.ua, tc.headers)
			assert.Equal(t, tc.expected, clientEnvironmentScore(c))
		})
	}
}

func TestCheckinCircularStdDevWrapsAcrossMidnight(t *testing.T) {
	// 23:59:50 (86390s) 与 00:00:10 (10s) 在圆周上仅相距 20 秒，标准差应接近 10 秒而非 ~43200 秒
	wrapStd := circularStdDevSeconds([]float64{86390, 10, 86395, 5, 86392, 8, 0})
	assert.Less(t, wrapStd, 15.0)

	// 人类不规律签到时间（上午 8 点到晚上 11 点）离散度远大于 60 秒
	humanStd := circularStdDevSeconds([]float64{8 * 3600, 11 * 3600, 14 * 3600, 17 * 3600, 20 * 3600, 23 * 3600, 9 * 3600})
	assert.Greater(t, humanStd, 3600.0)
}

func TestCheckinBehaviorScoreCronPenaltyAndPaidUsageExemption(t *testing.T) {
	setupCheckinRiskV2Test(t)

	now := time.Date(2026, 6, 15, 12, 0, 0, 0, time.Local)
	cronUser := 7001
	paidCronUser := 7002
	newUser := 7003

	for day := 1; day <= 8; day++ {
		ts := now.AddDate(0, 0, -day).Unix()
		dateStr := time.Unix(ts, 0).Format("2006-01-02")
		require.NoError(t, model.DB.Create(&model.Checkin{UserId: cronUser, CheckinDate: dateStr, QuotaAwarded: 100, CreatedAt: ts}).Error)
		require.NoError(t, model.DB.Create(&model.Checkin{UserId: paidCronUser, CheckinDate: dateStr, QuotaAwarded: 100, CreatedAt: ts}).Error)
	}
	// 新用户不足 7 次样本
	for day := 1; day <= 3; day++ {
		ts := now.AddDate(0, 0, -day).Unix()
		require.NoError(t, model.DB.Create(&model.Checkin{UserId: newUser, CheckinDate: time.Unix(ts, 0).Format("2006-01-02"), QuotaAwarded: 100, CreatedAt: ts}).Error)
	}
	// paidCronUser 近 7 天有 2 天、3 次真实付费消费，应完全豁免时间规律扣分
	for _, offset := range []time.Duration{-24 * time.Hour, -23 * time.Hour, -48 * time.Hour} {
		require.NoError(t, model.LOG_DB.Create(&model.Log{
			UserId:    paidCronUser,
			Type:      model.LogTypeConsume,
			Quota:     50,
			CreatedAt: now.Add(offset).Unix(),
		}).Error)
	}

	assert.Equal(t, 0, checkinBehaviorScore(cronUser, now), "无真实消费且每天同一秒签到应被判为脚本定时")
	assert.Equal(t, checkinBehaviorMaxScore, checkinBehaviorScore(paidCronUser, now), "有真实多日消费的用户豁免定时扣分")
	assert.Equal(t, checkinBehaviorMaxScore, checkinBehaviorScore(newUser, now), "样本不足 7 天保持满分")
}

func TestCheckinRiskDeviceClusterAndSharedIPProtection(t *testing.T) {
	setupCheckinRiskV2Test(t)
	gin.SetMode(gin.TestMode)

	now := time.Now()
	chromeUA := "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36"
	browserHeaders := map[string]string{
		"Origin":          "https://api.example.com",
		"Sec-Fetch-Mode":  "cors",
		"Sec-Fetch-Site":  "same-origin",
		"Sec-Fetch-Dest":  "empty",
		"Accept-Language": "zh-CN",
	}

	// 1. 仅共享 IP（校园网/企业 NAT）12 个其他账号，无独立风险信号时绝不扣分
	sharedIP := "198.51.100.77"
	netHash := checkinRiskHash("network", sharedIP)
	clientHash := checkinRiskHash("client", "mozilla/5.0 (windows nt 10.0; win64; x64) applewebkit/537.36 chrome/126.0.0.0 safari/537.36")
	for i := 1; i <= 12; i++ {
		require.NoError(t, model.DB.Create(&model.Checkin{
			UserId:      8100 + i,
			CheckinDate: now.Format("2006-01-02"),
			RiskNetwork: netHash,
			RiskClient:  clientHash,
			CreatedAt:   now.Unix() - 10,
		}).Error)
	}

	cleanCtx := makeBrowserCheckinCtx("api.example.com", sharedIP, chromeUA, browserHeaders)
	cleanRes := assessCheckinRiskAt(cleanCtx, 8200, now)
	assert.Equal(t, 100, cleanRes.Score, "共享 NAT 下正常浏览器签到不应被误伤")
	assert.Empty(t, cleanRes.Reasons)

	// 2. 同网络突发 + 脚本环境矛盾交叉印证 -> 触发 synchronized_account_cluster
	scriptCtx := makeBrowserCheckinCtx("api.example.com", sharedIP, chromeUA, map[string]string{"Origin": "https://evil.test"})
	scriptRes := assessCheckinRiskAt(scriptCtx, 8201, now)
	assert.Less(t, scriptRes.Score, 80)
	assert.Contains(t, scriptRes.Reasons, "client_inconsistent")
	assert.Contains(t, scriptRes.Reasons, "synchronized_account_cluster")

	// 3. 同一签名设备 Cookie 被 4 个其他账号复用 -> 触发 multi_account_device
	devNonce := "0123456789abcdef0123456789abcdef"
	signedCookieVal := devNonce + "." + checkinRiskHash("device-signature", devNonce)
	devHash := checkinRiskHash("device", signedCookieVal)
	for i := 1; i <= 4; i++ {
		require.NoError(t, model.DB.Create(&model.Checkin{
			UserId:      8300 + i,
			CheckinDate: now.Format("2006-01-02"),
			RiskDevice:  devHash,
			CreatedAt:   now.Unix() - 60,
		}).Error)
	}
	devCtx := makeBrowserCheckinCtx("api.example.com", "203.0.113.5", chromeUA, browserHeaders, &http.Cookie{
		Name:  "checkin_device",
		Value: signedCookieVal,
	})
	devRes := assessCheckinRiskAt(devCtx, 8399, now)
	assert.Less(t, devRes.Score, 100)
	assert.Contains(t, devRes.Reasons, "multi_account_device")

	// 4. 低分签到 (<80) 写入 checkin_risk 告警事件；高分 (>=80) 不写
	RecordCheckinRiskAlert(8201, "bot_user", sharedIP, 90, []string{"client_inconsistent"}, 100)
	var count int64
	require.NoError(t, model.DB.Model(&model.RiskEvent{}).Where("rule = ?", "checkin_risk").Count(&count).Error)
	assert.Zero(t, count)

	RecordCheckinRiskAlert(8201, "bot_user", sharedIP, 40, []string{"client_inconsistent", "multi_account_device"}, 100)
	require.NoError(t, model.DB.Model(&model.RiskEvent{}).Where("rule = ?", "checkin_risk").Count(&count).Error)
	assert.EqualValues(t, 1, count)
}
