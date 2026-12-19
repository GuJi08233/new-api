package relay

import (
	"encoding/base64"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strconv"
	"strings"
	"sync/atomic"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/constant"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/jsplugin"
	relaycommon "github.com/QuantumNous/new-api/relay/common"
	"github.com/QuantumNous/new-api/service"
	"github.com/QuantumNous/new-api/setting/config"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/QuantumNous/new-api/setting/ratio_setting"
	"github.com/gin-gonic/gin"
	"github.com/glebarez/sqlite"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

func TestTaskRetryChecksReservationBeforeCallingUpstream(t *testing.T) {
	savedPrices := ratio_setting.ModelPrice2JSONString()
	t.Cleanup(func() { require.NoError(t, ratio_setting.UpdateModelPriceByJSONString(savedPrices)) })
	require.NoError(t, ratio_setting.UpdateModelPriceByJSONString(`{"task-retry-model":0.1}`))
	var calls atomic.Int32
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls.Add(1)
		w.WriteHeader(http.StatusInternalServerError)
	}))
	t.Cleanup(upstream.Close)
	ctx, _ := gin.CreateTestContext(httptest.NewRecorder())
	ctx.Request = httptest.NewRequest(http.MethodPost, "/v1/videos", strings.NewReader(`{"model":"task-retry-model","prompt":"p","duration":1}`))
	ctx.Request.Header.Set("Content-Type", "application/json")
	common.SetContextKey(ctx, constant.ContextKeyChannelType, constant.ChannelTypeGemini)
	common.SetContextKey(ctx, constant.ContextKeyChannelBaseUrl, upstream.URL)
	common.SetContextKey(ctx, constant.ContextKeyOriginalModel, "task-retry-model")
	session := &imagePreflightBilling{}
	info := &relaycommon.RelayInfo{OriginModelName: "task-retry-model", UserGroup: "default", UsingGroup: "default", Billing: session, TaskRelayInfo: &relaycommon.TaskRelayInfo{}}
	result, taskErr := RelayTaskSubmit(ctx, info)
	require.NotNil(t, taskErr)
	assert.Nil(t, result)
	assert.Equal(t, http.StatusForbidden, taskErr.StatusCode)
	assert.Positive(t, session.target)
	assert.True(t, info.ForcePreConsume)
	assert.Zero(t, calls.Load())
}

func TestRealtimeFetchRefundsFailedGeminiTaskOnlyOnce(t *testing.T) {
	database, err := gorm.Open(sqlite.Open(filepath.Join(t.TempDir(), "realtime-task.db")), &gorm.Config{})
	require.NoError(t, err)
	sqlDB, err := database.DB()
	require.NoError(t, err)
	previousDB, previousReadDB, previousLogDB := model.DB, model.RO_DB, model.LOG_DB
	previousMainType, previousLogType := common.MainDatabaseType(), common.LogDatabaseType()
	previousRedis, previousBatch := common.RedisEnabled, common.BatchUpdateEnabled
	model.DB, model.RO_DB, model.LOG_DB = database, database, database
	common.SetDatabaseTypes(common.DatabaseTypeSQLite, common.DatabaseTypeSQLite)
	common.RedisEnabled, common.BatchUpdateEnabled = false, false
	t.Cleanup(func() {
		model.DB, model.RO_DB, model.LOG_DB = previousDB, previousReadDB, previousLogDB
		common.SetDatabaseTypes(previousMainType, previousLogType)
		common.RedisEnabled, common.BatchUpdateEnabled = previousRedis, previousBatch
		require.NoError(t, sqlDB.Close())
	})
	require.NoError(t, database.AutoMigrate(&model.Task{}, &model.User{}, &model.Channel{}, &model.Log{}))
	service.InitHttpClient()
	previousFactory := service.GetTaskAdaptorFunc
	service.GetTaskAdaptorFunc = func(platform constant.TaskPlatform) service.TaskPollingAdaptor {
		if adaptor := GetTaskAdaptor(platform); adaptor != nil {
			return adaptor
		}
		return nil
	}
	t.Cleanup(func() { service.GetTaskAdaptorFunc = previousFactory })
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte(`{"name":"operations/task-1","done":true,"error":{"code":3,"message":"blocked by safety"}}`))
	}))
	t.Cleanup(upstream.Close)
	channel := &model.Channel{Name: "realtime-refund", Type: constant.ChannelTypeGemini, Key: "channel-key", BaseURL: &upstream.URL}
	require.NoError(t, database.Create(channel).Error)
	require.NoError(t, database.Create(&model.User{Id: 7, Username: "realtime-owner", Quota: 100, UsedQuota: 1000}).Error)
	task := &model.Task{
		TaskID: "public-task", Platform: constant.TaskPlatform(strconv.Itoa(constant.ChannelTypeGemini)), UserId: 7, ChannelId: channel.Id,
		Quota: 1000, Status: model.TaskStatusInProgress, Progress: "50%",
		PrivateData: model.TaskPrivateData{UpstreamTaskID: base64.RawURLEncoding.EncodeToString([]byte("operations/task-1"))},
	}
	require.NoError(t, database.Create(task).Error)
	stale := *task
	tryRealtimeFetch(task, true)
	tryRealtimeFetch(&stale, true)
	var saved model.Task
	require.NoError(t, database.First(&saved, task.ID).Error)
	assert.EqualValues(t, model.TaskStatusFailure, saved.Status)
	assert.Equal(t, "blocked by safety", saved.FailReason)
	assert.Zero(t, saved.Quota)
	assert.False(t, saved.RefundPending)
	tryRealtimeFetch(&saved, true)
	var user model.User
	require.NoError(t, database.First(&user, 7).Error)
	assert.Equal(t, 1100, user.Quota)
	assert.Zero(t, user.UsedQuota)
}

type taskSubmitQuotaRecorder struct {
	reserved int
}

func (r *taskSubmitQuotaRecorder) Reserve(target int) error {
	r.reserved = target
	return nil
}
func (r *taskSubmitQuotaRecorder) GetPreConsumedQuota() int { return r.reserved }
func (r *taskSubmitQuotaRecorder) Settle(int) error         { return nil }
func (r *taskSubmitQuotaRecorder) Refund(*gin.Context)      {}
func (r *taskSubmitQuotaRecorder) NeedsRefund() bool        { return false }

// 视频/任务提交必须尊重分组级定价（GroupBillingMode / GroupBillingExpr / GroupModelPrice）：
// 1. 仅在分组配置 tiered_expr + GroupBillingExpr、全局未配价时，不得误报价格未配置；
// 2. 分组 tiered_expr 未填分组表达式时，回退到全局任务表达式；
// 3. 全局为 tiered_expr、分组覆盖为 per-request 时，按分组固定价扣费；
// 4. auto 令牌命中分组后，按实际命中的分组解析表达式与倍率。
func TestRelayTaskSubmitRespectsGroupBillingExprAndOverrides(t *testing.T) {
	gin.SetMode(gin.TestMode)
	service.InitHttpClient()

	savedSelfUse := operation_setting.SelfUseModeEnabled
	savedGroupRatio := ratio_setting.GroupRatio2JSONString()
	savedGlobalPrices := ratio_setting.ModelPrice2JSONString()
	savedGlobalRatios := ratio_setting.ModelRatio2JSONString()
	savedGroupPrices := ratio_setting.GroupModelPrice2JSONString()
	savedGroupRatios := ratio_setting.GroupModelRatio2JSONString()
	savedGroupModes := ratio_setting.GroupBillingMode2JSONString()
	savedGroupExprs := ratio_setting.GroupBillingExpr2JSONString()
	savedConfig := map[string]string{}
	require.NoError(t, config.GlobalConfig.SaveToDB(func(key, value string) error {
		savedConfig[key] = value
		return nil
	}))
	operation_setting.SelfUseModeEnabled = false
	t.Cleanup(func() {
		operation_setting.SelfUseModeEnabled = savedSelfUse
		require.NoError(t, ratio_setting.UpdateGroupRatioByJSONString(savedGroupRatio))
		require.NoError(t, ratio_setting.UpdateModelPriceByJSONString(savedGlobalPrices))
		require.NoError(t, ratio_setting.UpdateModelRatioByJSONString(savedGlobalRatios))
		require.NoError(t, ratio_setting.UpdateGroupModelPriceByJSONString(savedGroupPrices))
		require.NoError(t, ratio_setting.UpdateGroupModelRatioByJSONString(savedGroupRatios))
		require.NoError(t, ratio_setting.UpdateGroupBillingModeByJSONString(savedGroupModes))
		require.NoError(t, ratio_setting.UpdateGroupBillingExprByJSONString(savedGroupExprs))
		require.NoError(t, config.GlobalConfig.LoadFromDB(savedConfig))
	})

	require.NoError(t, ratio_setting.UpdateGroupRatioByJSONString(`{"default":1,"vip":0.5}`))
	require.NoError(t, ratio_setting.UpdateModelPriceByJSONString(`{}`))
	require.NoError(t, ratio_setting.UpdateModelRatioByJSONString(`{}`))

	const pluginSource = `
export const meta = {
  apiVersion: 1,
  key: "group-video-test",
  name: "Group Video Test",
  version: "1.0.0",
  author: { name: "Test" },
  models: ["group-video-model"],
  fetchMode: "per_task",
  usageSchema: { seconds: { type: "number", unit: "second" } },
};
export function buildSubmitRequest(ctx) {
  return { url: ctx.baseUrl + "/submit", method: "POST", body: ctx.requestBody, action: "text_to_video" };
}
export function parseSubmitResponse(_ctx, resp) {
  return { taskId: resp.body.id, taskData: resp.body };
}
export function extractUsage(ctx) {
  if (ctx.usagePurpose === "billing_ratios") return null;
  return { seconds: Number((ctx.requestBody && ctx.requestBody.duration) || 5) };
}
export function buildQueryRequest() { return {}; }
export function parseTaskResult() { return { status: "SUCCESS" }; }
`
	plugin, err := jsplugin.CompilePlugin(pluginSource, jsplugin.Options{})
	require.NoError(t, err)

	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"id":"upstream-video-1"}`))
	}))
	t.Cleanup(upstream.Close)

	tests := []struct {
		name           string
		usingGroup     string
		autoGroup      string
		globalMode     string
		globalExpr     string
		groupMode      string
		groupExpr      string
		groupPrice     string
		wantQuota      int
		wantTiered     bool
		wantTieredName string
	}{
		{
			name:           "group-only tiered expr succeeds without global price",
			usingGroup:     "vip",
			globalMode:     `{}`,
			globalExpr:     `{}`,
			groupMode:      `{"vip":{"group-video-model":"tiered_expr"}}`,
			groupExpr:      `{"vip":{"group-video-model":"tier(\"vip-sec\", float(u(\"seconds\") ?? 0) * 0.2)"}}`,
			groupPrice:     `{}`,
			wantQuota:      common.QuotaRound(5 * 0.2 * common.QuotaPerUnit * 0.5),
			wantTiered:     true,
			wantTieredName: "vip-sec",
		},
		{
			name:           "auto token resolves effective group before reading group tiered expr",
			usingGroup:     "auto",
			autoGroup:      "vip",
			globalMode:     `{}`,
			globalExpr:     `{}`,
			groupMode:      `{"vip":{"group-video-model":"tiered_expr"}}`,
			groupExpr:      `{"vip":{"group-video-model":"tier(\"auto-vip\", float(u(\"seconds\") ?? 0) * 0.4)"}}`,
			groupPrice:     `{}`,
			wantQuota:      common.QuotaRound(5 * 0.4 * common.QuotaPerUnit * 0.5),
			wantTiered:     true,
			wantTieredName: "auto-vip",
		},
		{
			name:           "group tiered mode without group expr falls back to global expr",
			usingGroup:     "vip",
			globalMode:     `{"group-video-model":"tiered_expr"}`,
			globalExpr:     `{"group-video-model":"tier(\"global-sec\", float(u(\"seconds\") ?? 0) * 0.1)"}`,
			groupMode:      `{"vip":{"group-video-model":"tiered_expr"}}`,
			groupExpr:      `{}`,
			groupPrice:     `{}`,
			wantQuota:      common.QuotaRound(5 * 0.1 * common.QuotaPerUnit * 0.5),
			wantTiered:     true,
			wantTieredName: "global-sec",
		},
		{
			name:       "group per-request override takes precedence over global tiered expr",
			usingGroup: "vip",
			globalMode: `{"group-video-model":"tiered_expr"}`,
			globalExpr: `{"group-video-model":"tier(\"global-sec\", float(u(\"seconds\") ?? 0) * 1.0)"}`,
			groupMode:  `{"vip":{"group-video-model":"per-request"}}`,
			groupExpr:  `{}`,
			groupPrice: `{"vip":{"group-video-model":0.6}}`,
			wantQuota:  common.QuotaFromFloat(0.6 * common.QuotaPerUnit * 0.5),
			wantTiered: false,
		},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			require.NoError(t, config.GlobalConfig.LoadFromDB(map[string]string{
				"billing_setting.billing_mode":        tc.globalMode,
				"billing_setting.billing_expr":        tc.globalExpr,
				"billing_setting.plugin_billing_expr": `{}`,
			}))
			require.NoError(t, ratio_setting.UpdateGroupBillingModeByJSONString(tc.groupMode))
			require.NoError(t, ratio_setting.UpdateGroupBillingExprByJSONString(tc.groupExpr))
			require.NoError(t, ratio_setting.UpdateGroupModelPriceByJSONString(tc.groupPrice))
			require.NoError(t, ratio_setting.UpdateGroupModelRatioByJSONString(`{}`))

			ctx, _ := gin.CreateTestContext(httptest.NewRecorder())
			ctx.Request = httptest.NewRequest(http.MethodPost, "/v1/videos", strings.NewReader(`{"model":"group-video-model","prompt":"sunset","duration":5}`))
			ctx.Request.Header.Set("Content-Type", "application/json")
			ctx.Set(jsplugin.ContextKeyPinnedPlugin, jsplugin.PinnedPlugin{Plugin: plugin})
			ctx.Set("task_plugin_key", plugin.Meta.Key)
			if tc.autoGroup != "" {
				common.SetContextKey(ctx, constant.ContextKeyAutoGroup, tc.autoGroup)
			}
			common.SetContextKey(ctx, constant.ContextKeyChannelType, constant.ChannelTypeTaskPlugin)
			common.SetContextKey(ctx, constant.ContextKeyChannelBaseUrl, upstream.URL)
			common.SetContextKey(ctx, constant.ContextKeyOriginalModel, "group-video-model")

			billing := &taskSubmitQuotaRecorder{}
			info := &relaycommon.RelayInfo{
				OriginModelName: "group-video-model",
				UserGroup:       "default",
				UsingGroup:      tc.usingGroup,
				Billing:         billing,
				TaskRelayInfo:   &relaycommon.TaskRelayInfo{},
			}

			result, taskErr := RelayTaskSubmit(ctx, info)
			require.Nil(t, taskErr)
			require.NotNil(t, result)
			assert.Equal(t, tc.wantQuota, result.Quota)
			assert.Equal(t, tc.wantQuota, billing.reserved)
			if tc.wantTiered {
				require.NotNil(t, info.TieredBillingSnapshot)
				assert.Equal(t, tc.wantTieredName, info.TieredBillingSnapshot.EstimatedTier)
			} else {
				assert.Nil(t, info.TieredBillingSnapshot)
			}
		})
	}
}
