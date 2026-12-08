package controller

import (
	"bytes"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/oauth"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestBatchImportAndBatchUpdateIpBans(t *testing.T) {
	db := riskAdminFixture(t)

	router := gin.New()
	router.Use(func(c *gin.Context) {
		c.Set("id", 99)
		c.Set("role", common.RoleAdminUser)
		c.Next()
	})
	router.POST("/api/risk/ip_bans/batch_import", BatchImportIpBans)
	router.PUT("/api/risk/ip_bans/batch", BatchUpdateIpBans)

	// 1. 批量导入：含有效 IP、CIDR、管理员当前 IP、非法行与空行
	importPayload := map[string]interface{}{
		"lines":          "198.51.100.11 inline reason\n203.0.113.0/24\n192.0.2.50 self lock\nnot-an-ip\n\n198.51.100.11 dup",
		"default_reason": "default batch reason",
		"expire_minutes": 60,
		"auto_ban_user":  true,
	}
	rawImport, err := common.Marshal(importPayload)
	require.NoError(t, err)
	w := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodPost, "/api/risk/ip_bans/batch_import", bytes.NewReader(rawImport))
	req.RemoteAddr = "192.0.2.50:1234"
	router.ServeHTTP(w, req)
	require.Equal(t, http.StatusOK, w.Code)

	var importResp struct {
		Success bool `json:"success"`
		Data    struct {
			Created      int                     `json:"created"`
			Skipped      int                     `json:"skipped"`
			Invalid      []ipBanBatchInvalidLine `json:"invalid"`
			CreatedItems []model.IpBan           `json:"created_items"`
		} `json:"data"`
	}
	require.NoError(t, common.Unmarshal(w.Body.Bytes(), &importResp))
	require.True(t, importResp.Success)
	assert.Equal(t, 2, importResp.Data.Created)
	assert.Equal(t, 0, importResp.Data.Skipped)
	require.Len(t, importResp.Data.Invalid, 2, "当前来源 IP 与非法行都应被拒绝并汇报行号")
	assert.Equal(t, 3, importResp.Data.Invalid[0].LineNumber)
	assert.Equal(t, 4, importResp.Data.Invalid[1].LineNumber)

	var bans []model.IpBan
	require.NoError(t, db.Order("id asc").Find(&bans).Error)
	require.Len(t, bans, 2)
	assert.Equal(t, "inline reason", bans[0].Reason)
	assert.Equal(t, "default batch reason", bans[1].Reason)
	assert.True(t, bans[0].AutoBanUser)
	origExpiry := bans[0].ExpiresAt
	assert.Greater(t, origExpiry, common.GetTimestamp())

	// 2. 批量局部编辑：仅改原因与关闭连带封号，不改动原有期限
	newReason := "updated bulk reason"
	disableAuto := false
	updatePayload := map[string]interface{}{
		"ids":           []int{bans[0].Id, bans[1].Id},
		"reason":        newReason,
		"auto_ban_user": disableAuto,
	}
	rawUpdate, err := common.Marshal(updatePayload)
	require.NoError(t, err)
	w = httptest.NewRecorder()
	req = httptest.NewRequest(http.MethodPut, "/api/risk/ip_bans/batch", bytes.NewReader(rawUpdate))
	req.RemoteAddr = "192.0.2.50:1234"
	router.ServeHTTP(w, req)
	require.Equal(t, http.StatusOK, w.Code)

	var updatedBans []model.IpBan
	require.NoError(t, db.Order("id asc").Find(&updatedBans).Error)
	for _, b := range updatedBans {
		assert.Equal(t, newReason, b.Reason)
		assert.False(t, b.AutoBanUser)
		assert.Equal(t, origExpiry, b.ExpiresAt, "未提交 expire_minutes 时应保留原期限")
	}

	// 3. 批量转永久（expire_minutes: 0）
	permPayload, err := common.Marshal(map[string]interface{}{
		"ids":            []int{bans[0].Id},
		"expire_minutes": 0,
	})
	require.NoError(t, err)
	w = httptest.NewRecorder()
	req = httptest.NewRequest(http.MethodPut, "/api/risk/ip_bans/batch", bytes.NewReader(permPayload))
	req.RemoteAddr = "192.0.2.50:1234"
	router.ServeHTTP(w, req)
	require.Equal(t, http.StatusOK, w.Code)

	var permBan model.IpBan
	require.NoError(t, db.First(&permBan, bans[0].Id).Error)
	assert.Zero(t, permBan.ExpiresAt)
}

func TestManualTempDisableSingleAndBatch(t *testing.T) {
	db := riskAdminFixture(t)
	u1 := model.User{Id: 201, Username: "temp_single", Role: common.RoleCommonUser, Status: common.UserStatusEnabled, AffCode: "ts1"}
	u2 := model.User{Id: 202, Username: "temp_batch", Role: common.RoleCommonUser, Status: common.UserStatusEnabled, AffCode: "ts2"}
	require.NoError(t, db.Create(&u1).Error)
	require.NoError(t, db.Create(&u2).Error)

	// 1. 单个用户手动临时禁用 60 分钟
	resp := riskAdminRequest(t, ManageUser, common.RoleAdminUser, http.MethodPost, "/api/user/manage", ManageRequest{
		Id:            201,
		Action:        "disable",
		Reason:        "temp cool down",
		ExpireMinutes: 60,
	})
	require.Equal(t, http.StatusOK, resp.Code)
	var singleResp struct{ Success bool }
	require.NoError(t, common.Unmarshal(resp.Body.Bytes(), &singleResp))
	require.True(t, singleResp.Success)

	var refreshed1 model.User
	require.NoError(t, db.First(&refreshed1, 201).Error)
	assert.Equal(t, common.UserStatusDisabled, refreshed1.Status)
	assert.Equal(t, "temp cool down", refreshed1.DisableReason)
	assert.Greater(t, refreshed1.DisableExpiresAt, common.GetTimestamp()+30*60)

	// 2. 批量接口临时禁用 30 分钟
	resp = riskAdminRequest(t, ManageRiskBatch, common.RoleAdminUser, http.MethodPost, "/api/risk/batch", riskBatchRequest{
		Action:        "disable_user",
		Targets:       []riskBatchTarget{{Type: "user", Value: "202"}},
		Reason:        "batch temp ban",
		ExpireMinutes: 30,
	})
	require.Equal(t, http.StatusOK, resp.Code)

	var refreshed2 model.User
	require.NoError(t, db.First(&refreshed2, 202).Error)
	assert.Equal(t, common.UserStatusDisabled, refreshed2.Status)
	assert.Equal(t, "batch temp ban", refreshed2.DisableReason)
	assert.Greater(t, refreshed2.DisableExpiresAt, common.GetTimestamp()+15*60)
}

func TestBanSharedSessionUsersVerifiesEvidence(t *testing.T) {
	db := riskAdminFixture(t)
	u1 := model.User{Id: 301, Username: "sh_u1", Role: common.RoleCommonUser, Status: common.UserStatusEnabled, AffCode: "sh1"}
	u2 := model.User{Id: 302, Username: "sh_u2", Role: common.RoleCommonUser, Status: common.UserStatusEnabled, AffCode: "sh2"}
	bystander := model.User{Id: 303, Username: "bystander", Role: common.RoleCommonUser, Status: common.UserStatusEnabled, AffCode: "sh3"}
	require.NoError(t, db.Create(&u1).Error)
	require.NoError(t, db.Create(&u2).Error)
	require.NoError(t, db.Create(&bystander).Error)

	now := common.GetTimestamp()
	sessID := "shared-session-evidence-1"
	for _, uid := range []int{301, 302} {
		require.NoError(t, model.LOG_DB.Create(&model.Log{
			UserId:        uid,
			Username:      "u",
			TokenId:       uid,
			Type:          model.LogTypeConsume,
			CreatedAt:     now - 60,
			SessionId:     sessID,
			SessionSource: "header:x-claude-code-session-id",
			SessionHash:   common.SessionIdentifierHash(sessID),
		}).Error)
	}

	// 1. 篡改加入未关联该会话的 bystander (#303) -> 整批被拒绝，任何人都不被封禁
	resp := riskAdminRequest(t, BanSharedSessionUsers, common.RoleAdminUser, http.MethodPost, "/api/risk/shared_sessions/ban_users", banSharedSessionUsersRequest{
		Kind:       model.SharedSessionKindSession,
		Identifier: sessID,
		Hours:      24,
		UserIds:    []int{301, 303},
		Reason:     "tampered",
	})
	var failResp struct {
		Success bool   `json:"success"`
		Message string `json:"message"`
	}
	require.NoError(t, common.Unmarshal(resp.Body.Bytes(), &failResp))
	assert.False(t, failResp.Success)
	assert.Contains(t, failResp.Message, "#303")

	var checkU1 model.User
	require.NoError(t, db.First(&checkU1, 301).Error)
	assert.Equal(t, common.UserStatusEnabled, checkU1.Status)

	// 2. 仅选经核验的关联账号 [301, 302] -> 执行临时封禁并记录共享会话证据
	resp = riskAdminRequest(t, BanSharedSessionUsers, common.RoleAdminUser, http.MethodPost, "/api/risk/shared_sessions/ban_users", banSharedSessionUsersRequest{
		Kind:          model.SharedSessionKindSession,
		Identifier:    sessID,
		Hours:         24,
		UserIds:       []int{301, 302},
		Reason:        "confirmed pool sharing",
		ExpireMinutes: 120,
	})
	var okResp struct {
		Success bool `json:"success"`
		Data    struct {
			Success int `json:"success"`
		} `json:"data"`
	}
	require.NoError(t, common.Unmarshal(resp.Body.Bytes(), &okResp))
	require.True(t, okResp.Success)
	assert.Equal(t, 2, okResp.Data.Success)

	for _, uid := range []int{301, 302} {
		var u model.User
		require.NoError(t, db.First(&u, uid).Error)
		assert.Equal(t, common.UserStatusDisabled, u.Status)
		assert.Greater(t, u.DisableExpiresAt, now)
	}
	var events []model.RiskEvent
	require.NoError(t, db.Where("rule = ?", "shared_session").Find(&events).Error)
	assert.Len(t, events, 2)
}

func TestOAuthGitHubAccountAgeGateAndRootGuard(t *testing.T) {
	db := riskAdminFixture(t)
	now := time.Date(2026, 12, 9, 12, 0, 0, 0, time.UTC)

	operation_setting.SetRiskControlSettingForTest(&operation_setting.RiskControlSetting{
		GitHubMinAccountAgeSeconds: 30 * 86400,
	})

	w := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(w)
	c.Request = httptest.NewRequest(http.MethodGet, "/api/oauth/github", nil)
	c.Request.RemoteAddr = "198.51.100.88:1234"

	ghProvider := &oauth.GitHubProvider{}
	youngAt := now.Add(-10 * 24 * time.Hour)
	oldAt := now.Add(-60 * 24 * time.Hour)

	// 1. 10 天新 GitHub 号被拒绝，并写入 github_age_gate 告警事件
	err := validateOAuthAccountAgeForNewAssociation(c, ghProvider, &oauth.OAuthUser{
		ProviderUserID:   "777",
		Username:         "young_gh",
		AccountCreatedAt: &youngAt,
	}, now, false)
	var ageErr *OAuthAccountAgeTooLowError
	require.ErrorAs(t, err, &ageErr)

	var alertCount int64
	require.NoError(t, db.Model(&model.RiskEvent{}).Where("rule = ?", "github_age_gate").Count(&alertCount).Error)
	assert.EqualValues(t, 1, alertCount)

	// 2. 60 天老 GitHub 号放行
	require.NoError(t, validateOAuthAccountAgeForNewAssociation(c, ghProvider, &oauth.OAuthUser{
		ProviderUserID:   "888",
		Username:         "old_gh",
		AccountCreatedAt: &oldAt,
	}, now, true))

	// 3. 非 root 调用批量清扫接口被 403 拒绝
	resp := riskAdminRequest(t, ManageGitHubAgeBan, common.RoleAdminUser, http.MethodPost, "/api/risk/github_age_ban", map[string]interface{}{
		"minimum_age_seconds": 86400,
		"dry_run":             true,
	})
	assert.Equal(t, http.StatusForbidden, resp.Code)
}
