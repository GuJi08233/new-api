package middleware

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
	"github.com/glebarez/sqlite"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

func setupMiddlewareRiskFixture(t *testing.T) {
	t.Helper()
	gin.SetMode(gin.TestMode)
	require.NoError(t, i18n.Init())
	prevDB, prevLogDB, prevRO := model.DB, model.LOG_DB, model.RO_DB
	prevRedis := common.RedisEnabled
	prevRisk := operation_setting.GetRiskControlSetting()

	db, err := gorm.Open(sqlite.Open(filepath.Join(t.TempDir(), "mw-risk.db")), &gorm.Config{})
	require.NoError(t, err)
	require.NoError(t, db.AutoMigrate(&model.User{}, &model.Token{}, &model.IpBan{}, &model.IpBanUserBan{}, &model.RiskEvent{}))
	model.DB, model.LOG_DB, model.RO_DB = db, db, db
	common.RedisEnabled = false
	require.NoError(t, model.ReloadIpBanCache())

	t.Cleanup(func() {
		model.DB, model.LOG_DB, model.RO_DB = prevDB, prevLogDB, prevRO
		common.RedisEnabled = prevRedis
		operation_setting.SetRiskControlSettingForTest(prevRisk)
		if model.DB != nil {
			_ = model.ReloadIpBanCache()
		}
		if sqlDB, err := db.DB(); err == nil {
			_ = sqlDB.Close()
		}
	})
}

func TestCheckinRateLimitPerUserAcrossIPs(t *testing.T) {
	gin.SetMode(gin.TestMode)
	prevRedis := common.RedisEnabled
	common.RedisEnabled = false
	t.Cleanup(func() { common.RedisEnabled = prevRedis })

	router := gin.New()
	router.POST("/api/user/checkin", func(c *gin.Context) {
		if c.GetHeader("X-Test-User") == "2" {
			c.Set("id", 2)
		} else {
			c.Set("id", 1)
		}
		c.Next()
	}, CheckinRateLimit(), func(c *gin.Context) {
		c.JSON(http.StatusOK, gin.H{"success": true})
	})

	// 同一用户换 6 个不同出口 IP：前 5 次通过，第 6 次返回 429 + Retry-After
	for i := 1; i <= 6; i++ {
		w := httptest.NewRecorder()
		req := httptest.NewRequest(http.MethodPost, "/api/user/checkin", nil)
		req.RemoteAddr = fmt.Sprintf("198.51.100.%d:1234", i)
		router.ServeHTTP(w, req)
		if i <= 5 {
			assert.Equal(t, http.StatusOK, w.Code)
		} else {
			assert.Equal(t, http.StatusTooManyRequests, w.Code)
			assert.Equal(t, "60", w.Header().Get("Retry-After"))
		}
	}

	// 另一用户拥有独立配额，不受影响
	w := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodPost, "/api/user/checkin", nil)
	req.Header.Set("X-Test-User", "2")
	req.RemoteAddr = "198.51.100.6:1234"
	router.ServeHTTP(w, req)
	assert.Equal(t, http.StatusOK, w.Code)
}

func TestIpBanHtmlPageNegotiationAndWebBypass(t *testing.T) {
	setupMiddlewareRiskFixture(t)

	expiresAt := time.Now().Add(2 * time.Hour).Unix()
	_, changed, err := model.UpsertIpBan("203.0.113.42", "abuse detected", expiresAt, model.RiskBanSourceManual, 1, false)
	require.NoError(t, err)
	require.True(t, changed)

	router := gin.New()
	router.GET("/api/status", IpBanGuardApi(), func(c *gin.Context) {
		c.JSON(http.StatusOK, gin.H{"success": true})
	})
	router.NoRoute(IpBanGuardWeb(), func(c *gin.Context) {
		c.String(http.StatusOK, "spa-ok")
	})

	// 1. 浏览器 HTML 访问 API 路由 -> 渲染 403 HTML 封禁页 + CSP 头 + 原因与到期时间戳
	w := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodGet, "/api/status", nil)
	req.RemoteAddr = "203.0.113.42:5555"
	req.Header.Set("Accept", "text/html,application/xhtml+xml")
	router.ServeHTTP(w, req)
	assert.Equal(t, http.StatusForbidden, w.Code)
	assert.Contains(t, w.Header().Get("Content-Type"), "text/html")
	assert.Contains(t, w.Header().Get("Content-Security-Policy"), "default-src 'none'")
	assert.Contains(t, w.Body.String(), "203.0.113.42")
	assert.Contains(t, w.Body.String(), "abuse detected")
	assert.Contains(t, w.Body.String(), fmt.Sprintf(`data-expires-at="%d"`, expiresAt))

	// 2. JSON 客户端访问 API 路由 -> 保持 JSON 403 响应
	w = httptest.NewRecorder()
	req = httptest.NewRequest(http.MethodGet, "/api/status", nil)
	req.RemoteAddr = "203.0.113.42:5555"
	req.Header.Set("Accept", "application/json")
	router.ServeHTTP(w, req)
	assert.Equal(t, http.StatusForbidden, w.Code)
	assert.Contains(t, w.Header().Get("Content-Type"), "application/json")

	// 3. 前端路由：普通页面被 HTML 封禁页拦截；/login /reset /oauth /assets 必须放行防止锁死
	w = httptest.NewRecorder()
	req = httptest.NewRequest(http.MethodGet, "/console/dashboard", nil)
	req.RemoteAddr = "203.0.113.42:5555"
	req.Header.Set("Accept", "text/html")
	router.ServeHTTP(w, req)
	assert.Equal(t, http.StatusForbidden, w.Code)
	assert.Contains(t, w.Header().Get("Content-Type"), "text/html")

	for _, bypassPath := range []string{"/login", "/reset", "/oauth/github", "/assets/main.js"} {
		w = httptest.NewRecorder()
		req = httptest.NewRequest(http.MethodGet, bypassPath, nil)
		req.RemoteAddr = "203.0.113.42:5555"
		req.Header.Set("Accept", "text/html")
		router.ServeHTTP(w, req)
		assert.Equal(t, http.StatusOK, w.Code, "path %s must bypass web IP ban page", bypassPath)
	}
}

func TestIpBanMultiProtocolCredentialCascade(t *testing.T) {
	setupMiddlewareRiskFixture(t)

	u1 := model.User{Id: 301, Username: "claude_user", Role: common.RoleCommonUser, Status: common.UserStatusEnabled, AffCode: "c1"}
	u2 := model.User{Id: 302, Username: "gemini_pub", Role: common.RoleCommonUser, Status: common.UserStatusEnabled, AffCode: "c2"}
	u3 := model.User{Id: 303, Username: "gemini_wl", Role: common.RoleCommonUser, Status: common.UserStatusEnabled, AffCode: "c3"}
	require.NoError(t, model.DB.Create(&u1).Error)
	require.NoError(t, model.DB.Create(&u2).Error)
	require.NoError(t, model.DB.Create(&u3).Error)
	require.NoError(t, model.DB.Create(&model.Token{UserId: 301, Key: "claude_key_abc", Status: common.TokenStatusEnabled, Name: "t1", ExpiredTime: -1, UnlimitedQuota: true}).Error)
	require.NoError(t, model.DB.Create(&model.Token{UserId: 302, Key: "gemini_pub_xyz", Status: common.TokenStatusEnabled, Name: "t2", ExpiredTime: -1, UnlimitedQuota: true}).Error)
	require.NoError(t, model.DB.Create(&model.Token{UserId: 303, Key: "gemini_wl_xyz", Status: common.TokenStatusEnabled, Name: "t3", ExpiredTime: -1, UnlimitedQuota: true}).Error)

	operation_setting.SetRiskControlSettingForTest(&operation_setting.RiskControlSetting{
		PublicKeyUserIds: []int{302},
		WhitelistUserIds: []int{303},
	})
	_, changed, err := model.UpsertIpBan("198.51.100.200", "cascade multi-proto", 0, model.RiskBanSourceManual, 1, true)
	require.NoError(t, err)
	require.True(t, changed)

	router := gin.New()
	router.POST("/v1/messages", IpBanGuard(), func(c *gin.Context) {
		c.JSON(http.StatusOK, gin.H{"ok": true})
	})
	router.POST("/v1beta/models/:model", IpBanGuard(), func(c *gin.Context) {
		c.JSON(http.StatusOK, gin.H{"ok": true})
	})

	// 1. 普通用户通过 Anthropic x-api-key 命中连带封禁 IP -> 请求被拦且账号被连带禁用
	w := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodPost, "/v1/messages", nil)
	req.RemoteAddr = "198.51.100.200:9999"
	req.Header.Set("x-api-key", "sk-claude_key_abc")
	router.ServeHTTP(w, req)
	assert.Equal(t, http.StatusForbidden, w.Code)

	var refreshedU1 model.User
	require.NoError(t, model.DB.First(&refreshedU1, 301).Error)
	assert.Equal(t, common.UserStatusDisabled, refreshedU1.Status)

	// 2. 公开密钥用户通过 Gemini x-goog-api-key -> 请求被拦截，但绝不连带禁用账号
	w = httptest.NewRecorder()
	req = httptest.NewRequest(http.MethodPost, "/v1beta/models/gemini-2.5-flash:generateContent", nil)
	req.RemoteAddr = "198.51.100.200:9999"
	req.Header.Set("x-goog-api-key", "sk-gemini_pub_xyz")
	router.ServeHTTP(w, req)
	assert.Equal(t, http.StatusForbidden, w.Code)

	var refreshedU2 model.User
	require.NoError(t, model.DB.First(&refreshedU2, 302).Error)
	assert.Equal(t, common.UserStatusEnabled, refreshedU2.Status)

	// 3. 全局白名单用户通过 Gemini x-goog-api-key -> 凭身份豁免拦截且账号保持启用
	w = httptest.NewRecorder()
	req = httptest.NewRequest(http.MethodPost, "/v1beta/models/gemini-2.5-flash:generateContent", nil)
	req.RemoteAddr = "198.51.100.200:9999"
	req.Header.Set("x-goog-api-key", "sk-gemini_wl_xyz")
	router.ServeHTTP(w, req)
	assert.Equal(t, http.StatusOK, w.Code)

	var refreshedU3 model.User
	require.NoError(t, model.DB.First(&refreshedU3, 303).Error)
	assert.Equal(t, common.UserStatusEnabled, refreshedU3.Status)
}
