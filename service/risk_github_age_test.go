package service

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/dto"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestBatchBanYoungGitHubUsersDryRunRateLimitAndExecute(t *testing.T) {
	setupRealtimeGuardTest(t)

	fixedNow := time.Date(2026, 12, 9, 12, 0, 0, 0, time.UTC)
	origNow := githubAgeNow
	origLookup := githubAgeLookupFunc
	t.Cleanup(func() {
		githubAgeNow = origNow
		githubAgeLookupFunc = origLookup
	})
	githubAgeNow = func() time.Time { return fixedNow }

	users := []model.User{
		{Id: 501, Username: "young_normal", Role: common.RoleCommonUser, Status: common.UserStatusEnabled, GitHubId: "1001", AffCode: "gh1"},
		{Id: 502, Username: "old_normal", Role: common.RoleCommonUser, Status: common.UserStatusEnabled, GitHubId: "1002", AffCode: "gh2"},
		{Id: 503, Username: "young_wl", Role: common.RoleCommonUser, Status: common.UserStatusEnabled, GitHubId: "1003", AffCode: "gh3"},
		{Id: 504, Username: "young_pub", Role: common.RoleCommonUser, Status: common.UserStatusEnabled, GitHubId: "1004", AffCode: "gh4"},
		{Id: 505, Username: "young_op", Role: common.RoleCommonUser, Status: common.UserStatusEnabled, GitHubId: "1005", AffCode: "gh5"},
		{Id: 506, Username: "already_off", Role: common.RoleCommonUser, Status: common.UserStatusDisabled, GitHubId: "1006", AffCode: "gh6"},
	}
	require.NoError(t, model.DB.Create(&users).Error)

	operation_setting.SetRiskControlSettingForTest(&operation_setting.RiskControlSetting{
		WhitelistUserIds: []int{503},
		PublicKeyUserIds: []int{504},
	})

	// 模拟 GitHub 账号年龄：1002 为 100 天老号，其余为 5 天新号
	githubAgeLookupFunc = func(_ context.Context, ref string) (githubAgeLookupInfo, githubAgeRateLimit, error) {
		if ref == "1002" {
			return githubAgeLookupInfo{Id: 1002, Login: "old_dev", CreatedAt: fixedNow.Add(-100 * 24 * time.Hour)}, githubAgeRateLimit{}, nil
		}
		return githubAgeLookupInfo{Id: 1001, Login: "new_" + ref, CreatedAt: fixedNow.Add(-5 * 24 * time.Hour)}, githubAgeRateLimit{}, nil
	}

	// 1. Dry-Run 仅预览，不改动用户状态
	preview, err := BatchBanYoungGitHubUsers(context.Background(), GitHubAgeBanRequest{
		MinimumAgeSeconds: 30 * 86400,
		DryRun:            true,
	}, 505)
	require.NoError(t, err)
	assert.Equal(t, 5, preview.TotalCandidates)
	assert.Equal(t, 2, preview.Checked)
	assert.Equal(t, 1, preview.Matched)
	assert.Equal(t, 0, preview.Banned)
	assert.Equal(t, 3, preview.Skipped, "白名单、公开密钥、当前操作人均被跳过")
	require.Len(t, preview.MatchedUsers, 1)
	assert.Equal(t, 501, preview.MatchedUsers[0].Id)

	var u501 model.User
	require.NoError(t, model.DB.First(&u501, 501).Error)
	assert.Equal(t, common.UserStatusEnabled, u501.Status)

	// 2. 遇到 GitHub API 速率限制：优雅中止且绝不半截封号
	githubAgeLookupFunc = func(_ context.Context, ref string) (githubAgeLookupInfo, githubAgeRateLimit, error) {
		if ref == "1001" {
			return githubAgeLookupInfo{Id: 1001, Login: "new_1001", CreatedAt: fixedNow.Add(-2 * 24 * time.Hour)}, githubAgeRateLimit{}, nil
		}
		return githubAgeLookupInfo{}, githubAgeRateLimit{Limited: true, Reset: fixedNow.Add(15 * time.Minute).Unix()}, nil
	}
	rlRes, err := BatchBanYoungGitHubUsers(context.Background(), GitHubAgeBanRequest{
		MinimumAgeSeconds: 30 * 86400,
		DryRun:            false,
	}, 505)
	require.NoError(t, err)
	assert.True(t, rlRes.RateLimited)
	assert.Equal(t, 0, rlRes.Banned, "触发限流后不得产生半截封禁")
	require.NoError(t, model.DB.First(&u501, 501).Error)
	assert.Equal(t, common.UserStatusEnabled, u501.Status)

	// 3. 正式执行临时封禁（120 分钟），写入风控事件并保护豁免账号
	githubAgeLookupFunc = func(_ context.Context, ref string) (githubAgeLookupInfo, githubAgeRateLimit, error) {
		if ref == "1002" {
			return githubAgeLookupInfo{Id: 1002, Login: "old_dev", CreatedAt: fixedNow.Add(-100 * 24 * time.Hour)}, githubAgeRateLimit{}, nil
		}
		return githubAgeLookupInfo{Id: 1001, Login: "new_" + ref, CreatedAt: fixedNow.Add(-5 * 24 * time.Hour)}, githubAgeRateLimit{}, nil
	}
	execRes, err := BatchBanYoungGitHubUsers(context.Background(), GitHubAgeBanRequest{
		MinimumAgeSeconds: 30 * 86400,
		ExpireMinutes:     120,
		Reason:            "GitHub 新号临时复核",
		DryRun:            false,
	}, 505)
	require.NoError(t, err)
	assert.Equal(t, 1, execRes.Banned)

	require.NoError(t, model.DB.First(&u501, 501).Error)
	assert.Equal(t, common.UserStatusDisabled, u501.Status)
	assert.Equal(t, "GitHub 新号临时复核", u501.DisableReason)
	assert.Equal(t, fixedNow.Add(120*time.Minute).Unix(), u501.DisableExpiresAt)

	for _, id := range []int{502, 503, 504, 505} {
		var u model.User
		require.NoError(t, model.DB.First(&u, id).Error)
		assert.Equal(t, common.UserStatusEnabled, u.Status)
	}

	var events []model.RiskEvent
	require.NoError(t, model.DB.Where("rule = ?", "github_age_ban").Find(&events).Error)
	require.Len(t, events, 1)
	assert.Equal(t, 501, events[0].UserId)
	assert.Equal(t, model.RiskEventBanManual, events[0].EventType)
}

func TestProbePayloadFunctionCallExclusionAndTieredReasonTemplates(t *testing.T) {
	setupRealtimeGuardTest(t)
	gin.SetMode(gin.TestMode)

	cfg := &operation_setting.RiskControlSetting{
		Enabled:                        true,
		ProbePayloadEnabled:            true,
		ProbePayloadDryRun:             false,
		ProbePayloadTextRules:          "say OK",
		ProbePayloadPingEnabled:        true,
		ProbePayloadWindowSeconds:      60,
		ProbePayloadThreshold:          1,
		ProbePayloadAction:             operation_setting.RiskRuleActionDisableUser,
		IpBanEscalationMinutes:         []int{15, 60},
		IpBanPermanentOffense:          3,
		ProbePayloadFirstBanReason:     "第{count}次测活，暂停{minutes}分钟至{until}",
		ProbePayloadSecondBanReason:    "再犯第{count}次，暂停{minutes}分钟至{until}",
		ProbePayloadPermanentBanReason: "第{count}次测活永久封禁",
	}
	operation_setting.SetRiskControlSettingForTest(cfg)

	// 1. 携带 FunctionCall 的请求应跳过测活匹配
	fnReq := &dto.GeneralOpenAIRequest{
		Model:        "gpt-4o",
		FunctionCall: json.RawMessage(`"auto"`),
		Messages:     []dto.Message{{Role: "user", Content: "say OK"}},
	}
	assert.Nil(t, MatchProbePayloadRequest(fnReq, cfg))

	// 2. 分级提示模板按 1/2/3 次违规分别渲染并写入用户 DisableReason 与错误响应
	user := model.User{Id: 601, Username: "tpl_user", Role: common.RoleCommonUser, Status: common.UserStatusEnabled, AffCode: "tpl1"}
	require.NoError(t, model.DB.Create(&user).Error)

	probeReq := &dto.GeneralOpenAIRequest{
		Model:    "gpt-4o",
		Messages: []dto.Message{{Role: "user", Content: "say OK"}},
	}
	makeCtx := func() *gin.Context {
		w := httptest.NewRecorder()
		c, _ := gin.CreateTestContext(w)
		c.Request = httptest.NewRequest(http.MethodPost, "/v1/chat/completions", nil)
		c.Request.RemoteAddr = "198.51.100.33:1234"
		c.Set("id", user.Id)
		c.Set("role", common.RoleCommonUser)
		c.Set(common.RequestIdKey, "req-tpl")
		return c
	}

	now := time.Now()
	// 第 1 次违规 -> 首次模板（15 分钟）
	err1 := CheckProbePayloadGuard(makeCtx(), probeReq, now)
	require.ErrorIs(t, err1, ErrProbePayloadBlocked)
	var blocked1 *ProbePayloadBlockedError
	require.ErrorAs(t, err1, &blocked1)
	assert.Contains(t, blocked1.Message, "第1次测活，暂停15分钟至")

	// 解封后第 2 次违规 -> 再犯模板（60 分钟）
	require.NoError(t, model.DB.Model(&model.User{}).Where("id = ?", user.Id).Updates(map[string]interface{}{
		"status": common.UserStatusEnabled, "disable_expires_at": 0,
	}).Error)
	err2 := CheckProbePayloadGuard(makeCtx(), probeReq, now.Add(2*time.Minute))
	require.ErrorIs(t, err2, ErrProbePayloadBlocked)
	var blocked2 *ProbePayloadBlockedError
	require.ErrorAs(t, err2, &blocked2)
	assert.Contains(t, blocked2.Message, "再犯第2次，暂停60分钟至")

	// 解封后第 3 次违规 -> 永久封禁模板
	require.NoError(t, model.DB.Model(&model.User{}).Where("id = ?", user.Id).Updates(map[string]interface{}{
		"status": common.UserStatusEnabled, "disable_expires_at": 0,
	}).Error)
	err3 := CheckProbePayloadGuard(makeCtx(), probeReq, now.Add(4*time.Minute))
	require.ErrorIs(t, err3, ErrProbePayloadBlocked)
	var blocked3 *ProbePayloadBlockedError
	require.ErrorAs(t, err3, &blocked3)
	assert.Equal(t, "第3次测活永久封禁", blocked3.Message)

	var finalUser model.User
	require.NoError(t, model.DB.First(&finalUser, user.Id).Error)
	assert.Equal(t, common.UserStatusDisabled, finalUser.Status)
	assert.Zero(t, finalUser.DisableExpiresAt)
	assert.Equal(t, "第3次测活永久封禁", finalUser.DisableReason)
}
