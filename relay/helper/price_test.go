package helper

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/constant"
	"github.com/QuantumNous/new-api/pkg/billingexpr"
	relaycommon "github.com/QuantumNous/new-api/relay/common"
	"github.com/QuantumNous/new-api/setting/billing_setting"
	"github.com/QuantumNous/new-api/setting/config"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/QuantumNous/new-api/setting/ratio_setting"
	"github.com/QuantumNous/new-api/types"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestModelPriceHelperTieredUsesPreloadedRequestInput(t *testing.T) {
	gin.SetMode(gin.TestMode)

	saved := map[string]string{}
	require.NoError(t, config.GlobalConfig.SaveToDB(func(key, value string) error {
		saved[key] = value
		return nil
	}))
	t.Cleanup(func() {
		require.NoError(t, config.GlobalConfig.LoadFromDB(saved))
	})

	require.NoError(t, config.GlobalConfig.LoadFromDB(map[string]string{
		"billing_setting.billing_mode": `{"tiered-test-model":"tiered_expr"}`,
		"billing_setting.billing_expr": `{"tiered-test-model":"param(\"stream\") == true ? tier(\"stream\", p * 3) : tier(\"base\", p * 2)"}`,
	}))

	recorder := httptest.NewRecorder()
	ctx, _ := gin.CreateTestContext(recorder)
	req := httptest.NewRequest(http.MethodPost, "/api/channel/test/1", nil)
	req.Body = nil
	req.ContentLength = 0
	req.Header.Set("Content-Type", "application/json")
	ctx.Request = req
	ctx.Set("group", "default")

	info := &relaycommon.RelayInfo{
		OriginModelName: "tiered-test-model",
		UserGroup:       "default",
		UsingGroup:      "default",
		RequestHeaders:  map[string]string{"Content-Type": "application/json"},
		BillingRequestInput: &billingexpr.RequestInput{
			Headers: map[string]string{"Content-Type": "application/json"},
			Body:    []byte(`{"stream":true}`),
		},
	}

	priceData, err := ModelPriceHelper(ctx, info, 1000, &types.TokenCountMeta{
		BillingRatios: map[string]float64{"n": 3},
	})
	require.NoError(t, err)
	require.Equal(t, 1500, priceData.QuotaToPreConsume)
	require.NotNil(t, info.TieredBillingSnapshot)
	require.Equal(t, "stream", info.TieredBillingSnapshot.EstimatedTier)
	require.Equal(t, billing_setting.BillingModeTieredExpr, info.TieredBillingSnapshot.BillingMode)
	require.Equal(t, common.QuotaPerUnit, info.TieredBillingSnapshot.QuotaPerUnit)
}

func TestModelPriceHelperTieredPreConsumeMaxTokensFallback(t *testing.T) {
	gin.SetMode(gin.TestMode)

	saved := map[string]string{}
	require.NoError(t, config.GlobalConfig.SaveToDB(func(key, value string) error {
		saved[key] = value
		return nil
	}))
	t.Cleanup(func() {
		require.NoError(t, config.GlobalConfig.LoadFromDB(saved))
	})

	require.NoError(t, config.GlobalConfig.LoadFromDB(map[string]string{
		"billing_setting.billing_mode":    `{"tiered-fallback-model":"tiered_expr"}`,
		"billing_setting.billing_expr":    `{"tiered-fallback-model":"tier(\"base\", p * 3 + c * 15)"}`,
		"group_ratio_setting.group_ratio": `{"default":1,"free":0}`,
	}))

	const promptTokens = 1000

	cases := []struct {
		name      string
		group     string
		maxTokens int
		expected  int
	}{
		{
			// max_tokens omitted in a paid group -> fall back to 8192 completion tokens.
			// p*3 + c*15 = 1000*3 + 8192*15 = 125880 -> /1e6 * 500000 = 62940
			name:      "non-free group falls back to 8192 completion tokens",
			group:     "default",
			maxTokens: 0,
			expected:  62940,
		},
		{
			// explicit max_tokens is used verbatim, no fallback.
			// 1000*3 + 100*15 = 4500 -> /1e6 * 500000 = 2250
			name:      "explicit max_tokens is used verbatim",
			group:     "default",
			maxTokens: 100,
			expected:  2250,
		},
		{
			// free group (ratio 0) stays zero; fallback is gated on non-zero group ratio.
			name:      "free group stays zero without fallback",
			group:     "free",
			maxTokens: 0,
			expected:  0,
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			recorder := httptest.NewRecorder()
			ctx, _ := gin.CreateTestContext(recorder)
			req := httptest.NewRequest(http.MethodPost, "/v1/chat/completions", nil)
			req.Header.Set("Content-Type", "application/json")
			ctx.Request = req
			ctx.Set("group", tc.group)

			info := &relaycommon.RelayInfo{
				OriginModelName: "tiered-fallback-model",
				UserGroup:       tc.group,
				UsingGroup:      tc.group,
				RequestHeaders:  map[string]string{"Content-Type": "application/json"},
				BillingRequestInput: &billingexpr.RequestInput{
					Headers: map[string]string{"Content-Type": "application/json"},
					Body:    []byte(`{}`),
				},
			}

			priceData, err := ModelPriceHelper(ctx, info, promptTokens, &types.TokenCountMeta{MaxTokens: tc.maxTokens})
			require.NoError(t, err)
			require.Equal(t, tc.expected, priceData.QuotaToPreConsume)
		})
	}
}

func TestModelPriceHelperZeroModelRatioStaysFreeAcrossRoutedChannels(t *testing.T) {
	gin.SetMode(gin.TestMode)
	savedModelRatios := ratio_setting.ModelRatio2JSONString()
	quotaSetting := operation_setting.GetQuotaSetting()
	originalFreeModelPreConsume := quotaSetting.EnableFreeModelPreConsume
	t.Cleanup(func() {
		require.NoError(t, ratio_setting.UpdateModelRatioByJSONString(savedModelRatios))
		quotaSetting.EnableFreeModelPreConsume = originalFreeModelPreConsume
	})

	modelRatios, err := common.Marshal(map[string]float64{"free-routed-model": 0})
	require.NoError(t, err)
	require.NoError(t, ratio_setting.UpdateModelRatioByJSONString(string(modelRatios)))
	quotaSetting.EnableFreeModelPreConsume = false

	for _, channelID := range []int{910001, 910002} {
		t.Run(fmt.Sprintf("channel %d", channelID), func(t *testing.T) {
			ctx, _ := gin.CreateTestContext(httptest.NewRecorder())
			ctx.Set("group", "default")
			common.SetContextKey(ctx, constant.ContextKeyChannelId, channelID)
			info := &relaycommon.RelayInfo{
				OriginModelName: "free-routed-model",
				UserGroup:       "default",
				UsingGroup:      "default",
			}

			priceData, err := ModelPriceHelper(ctx, info, 1000, &types.TokenCountMeta{})

			require.NoError(t, err)
			assert.True(t, priceData.FreeModel)
			assert.Zero(t, priceData.QuotaToPreConsume)
			assert.Zero(t, priceData.ModelRatio)
		})
	}
}

func TestModelPriceHelperTieredRejectsPreConsumeOverflow(t *testing.T) {
	gin.SetMode(gin.TestMode)

	saved := map[string]string{}
	require.NoError(t, config.GlobalConfig.SaveToDB(func(key, value string) error {
		saved[key] = value
		return nil
	}))
	t.Cleanup(func() {
		require.NoError(t, config.GlobalConfig.LoadFromDB(saved))
	})

	require.NoError(t, config.GlobalConfig.LoadFromDB(map[string]string{
		"billing_setting.billing_mode":    `{"tiered-overflow-model":"tiered_expr"}`,
		"billing_setting.billing_expr":    `{"tiered-overflow-model":"tier(\"overflow\", p * 1000000000000000)"}`,
		"group_ratio_setting.group_ratio": `{"default":1}`,
	}))

	recorder := httptest.NewRecorder()
	ctx, _ := gin.CreateTestContext(recorder)
	ctx.Request = httptest.NewRequest(http.MethodPost, "/v1/chat/completions", nil)
	ctx.Set("group", "default")
	info := &relaycommon.RelayInfo{
		OriginModelName: "tiered-overflow-model",
		UserGroup:       "default",
		UsingGroup:      "default",
		BillingRequestInput: &billingexpr.RequestInput{
			Body: []byte(`{}`),
		},
	}

	_, err := ModelPriceHelper(ctx, info, 1000, &types.TokenCountMeta{})

	var clamp *common.QuotaClamp
	require.ErrorAs(t, err, &clamp)
	require.Equal(t, "QuotaRound", clamp.Op)
	require.Equal(t, common.QuotaClampOverflow, clamp.Kind)
}

func TestModelPriceHelperGroupTieredMatchesGlobalPreConsumeSafety(t *testing.T) {
	gin.SetMode(gin.TestMode)

	savedConfig := map[string]string{}
	require.NoError(t, config.GlobalConfig.SaveToDB(func(key, value string) error {
		savedConfig[key] = value
		return nil
	}))
	savedModes := ratio_setting.GroupBillingMode2JSONString()
	savedExpressions := ratio_setting.GroupBillingExpr2JSONString()
	t.Cleanup(func() {
		require.NoError(t, config.GlobalConfig.LoadFromDB(savedConfig))
		require.NoError(t, ratio_setting.UpdateGroupBillingModeByJSONString(savedModes))
		require.NoError(t, ratio_setting.UpdateGroupBillingExprByJSONString(savedExpressions))
	})

	require.NoError(t, config.GlobalConfig.LoadFromDB(map[string]string{
		"group_ratio_setting.group_ratio": `{"default":1}`,
	}))
	require.NoError(t, ratio_setting.UpdateGroupBillingModeByJSONString(
		`{"default":{"group-tiered-fallback":"tiered_expr","group-tiered-overflow":"tiered_expr"}}`,
	))
	require.NoError(t, ratio_setting.UpdateGroupBillingExprByJSONString(
		`{"default":{"group-tiered-fallback":"tier(\"base\", p * 3 + c * 15)","group-tiered-overflow":"tier(\"overflow\", p * 1000000000000000)"}}`,
	))

	newContext := func(modelName string) (*gin.Context, *relaycommon.RelayInfo) {
		recorder := httptest.NewRecorder()
		ctx, _ := gin.CreateTestContext(recorder)
		ctx.Request = httptest.NewRequest(http.MethodPost, "/v1/chat/completions", nil)
		ctx.Set("group", "default")
		return ctx, &relaycommon.RelayInfo{
			OriginModelName: modelName,
			UserGroup:       "default",
			UsingGroup:      "default",
			BillingRequestInput: &billingexpr.RequestInput{
				Body: []byte(`{}`),
			},
		}
	}

	t.Run("omitted max tokens uses the same fallback", func(t *testing.T) {
		ctx, info := newContext("group-tiered-fallback")
		priceData, err := ModelPriceHelper(ctx, info, 1000, &types.TokenCountMeta{})
		require.NoError(t, err)
		assert.Equal(t, 62940, priceData.QuotaToPreConsume)
		assert.Equal(t, defaultTieredPreConsumeMaxTokens, info.TieredBillingSnapshot.EstimatedCompletionTokens)
	})

	t.Run("overflow is rejected before pre-consume", func(t *testing.T) {
		ctx, info := newContext("group-tiered-overflow")
		_, err := ModelPriceHelper(ctx, info, 1000, &types.TokenCountMeta{})

		var clamp *common.QuotaClamp
		require.ErrorAs(t, err, &clamp)
		assert.Equal(t, common.QuotaClampOverflow, clamp.Kind)
	})
}

func TestModelPriceHelperRequestBillingRatiosOnlyApplyToFixedPrice(t *testing.T) {
	gin.SetMode(gin.TestMode)
	savedModelPrices := ratio_setting.ModelPrice2JSONString()
	savedModelRatios := ratio_setting.ModelRatio2JSONString()
	t.Cleanup(func() {
		require.NoError(t, ratio_setting.UpdateModelPriceByJSONString(savedModelPrices))
		require.NoError(t, ratio_setting.UpdateModelRatioByJSONString(savedModelRatios))
	})

	modelPrices, err := common.Marshal(map[string]float64{
		"fixed-image-price":      0.04,
		"fractional-image-price": 0.0000012,
		"overflow-image-price":   float64(common.MaxQuota) / common.QuotaPerUnit / 2,
	})
	require.NoError(t, err)
	require.NoError(t, ratio_setting.UpdateModelPriceByJSONString(string(modelPrices)))
	modelRatios, err := common.Marshal(map[string]float64{"ratio-image-price": 15})
	require.NoError(t, err)
	require.NoError(t, ratio_setting.UpdateModelRatioByJSONString(string(modelRatios)))

	tests := []struct {
		name           string
		model          string
		wantQuota      int
		wantUsePrice   bool
		wantImageCount bool
	}{
		{
			name:           "fixed price applies image count",
			model:          "fixed-image-price",
			wantQuota:      180000,
			wantUsePrice:   true,
			wantImageCount: true,
		},
		{
			name:         "ratio price ignores request billing ratios",
			model:        "ratio-image-price",
			wantQuota:    15000,
			wantUsePrice: false,
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			ctx, _ := gin.CreateTestContext(httptest.NewRecorder())
			ctx.Set("group", "default")
			info := &relaycommon.RelayInfo{
				OriginModelName: tt.model,
				UserGroup:       "default",
				UsingGroup:      "default",
			}
			meta := &types.TokenCountMeta{
				ImagePriceRatio: 3,
				BillingRatios:   map[string]float64{"n": 3},
			}

			priceData, err := ModelPriceHelper(ctx, info, 1000, meta)

			require.NoError(t, err)
			require.Equal(t, tt.wantQuota, priceData.QuotaToPreConsume)
			require.Equal(t, tt.wantUsePrice, priceData.UsePrice)
			require.Equal(t, tt.wantImageCount, priceData.HasOtherRatio("n"))
			require.Equal(t, priceData.OtherRatios(), info.PriceData.OtherRatios())
		})
	}

	newInfo := func(model string) (*gin.Context, *relaycommon.RelayInfo) {
		ctx, _ := gin.CreateTestContext(httptest.NewRecorder())
		ctx.Set("group", "default")
		return ctx, &relaycommon.RelayInfo{
			OriginModelName: model,
			UserGroup:       "default",
			UsingGroup:      "default",
		}
	}
	meta := &types.TokenCountMeta{BillingRatios: map[string]float64{"n": 3}}

	ctx, info := newInfo("fractional-image-price")
	priceData, err := ModelPriceHelper(ctx, info, 0, meta)
	require.NoError(t, err)
	// 0.0000012 * 500000 * 3 = 1.8, then truncate once to 1.
	require.Equal(t, 1, priceData.QuotaToPreConsume)

	ctx, info = newInfo("overflow-image-price")
	_, err = ModelPriceHelper(ctx, info, 0, meta)
	var clamp *common.QuotaClamp
	require.ErrorAs(t, err, &clamp)
	require.Equal(t, "QuotaFromFloat", clamp.Op)
	require.Equal(t, common.QuotaClampOverflow, clamp.Kind)
	require.Nil(t, info.Billing)
}

// 消费日志与错误日志的分组字段都来自 relayInfo.UsingGroup，HandleGroupRatio 是它
// 在计费前的唯一收敛点：auto 与多分组令牌都必须落到本次实际命中的那一个分组，
// 日志里不能再出现 "auto" 或整串候选分组。
func TestHandleGroupRatioRecordsSelectedGroup(t *testing.T) {
	gin.SetMode(gin.TestMode)
	savedGroupRatio := ratio_setting.GroupRatio2JSONString()
	t.Cleanup(func() {
		require.NoError(t, ratio_setting.UpdateGroupRatioByJSONString(savedGroupRatio))
	})
	require.NoError(t, ratio_setting.UpdateGroupRatioByJSONString(`{"default":1,"vip":0.5}`))

	tests := []struct {
		name       string
		tokenGroup string
		selected   string
		wantGroup  string
		wantRatio  float64
	}{
		{"auto 令牌记录降级后的分组", "auto", "default", "default", 1},
		{"auto 令牌记录高优先级分组", "auto", "vip", "vip", 0.5},
		{"多分组令牌只记录命中的分组", "vip,default", "vip", "vip", 0.5},
		{"多分组令牌降级后记录第二个分组", "vip,default", "default", "default", 1},
		{"单分组令牌保持原分组", "vip", "", "vip", 0.5},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			ctx, _ := gin.CreateTestContext(httptest.NewRecorder())
			common.SetContextKey(ctx, constant.ContextKeyUserGroup, "default")
			if tc.selected != "" {
				// 渠道选定时 distributor / channel_select 写入实际命中的分组
				common.SetContextKey(ctx, constant.ContextKeyAutoGroup, tc.selected)
			}
			info := &relaycommon.RelayInfo{UserGroup: "default", UsingGroup: tc.tokenGroup}

			groupRatioInfo := HandleGroupRatio(ctx, info)

			assert.Equal(t, tc.wantGroup, info.UsingGroup)
			assert.Equal(t, tc.wantRatio, groupRatioInfo.GroupRatio)
		})
	}
}

// 任务与 Midjourney 的按次计费：令牌指定的分组（或 auto 命中的分组）与用户自身分组不同时，
// 倍率取自实际分组，分组专属价格也必须取自同一个分组，不能混用用户分组的价格。
func TestModelPriceHelperPerCallUsesSelectedGroupPrice(t *testing.T) {
	gin.SetMode(gin.TestMode)
	savedGroupRatio := ratio_setting.GroupRatio2JSONString()
	savedPrices := ratio_setting.GroupModelPrice2JSONString()
	savedModes := ratio_setting.GroupBillingMode2JSONString()
	t.Cleanup(func() {
		require.NoError(t, ratio_setting.UpdateGroupRatioByJSONString(savedGroupRatio))
		require.NoError(t, ratio_setting.UpdateGroupModelPriceByJSONString(savedPrices))
		require.NoError(t, ratio_setting.UpdateGroupBillingModeByJSONString(savedModes))
	})
	require.NoError(t, ratio_setting.UpdateGroupRatioByJSONString(`{"default":1,"vip":0.5}`))
	require.NoError(t, ratio_setting.UpdateGroupModelPriceByJSONString(`{"default":{"per-call-task":10},"vip":{"per-call-task":2}}`))
	require.NoError(t, ratio_setting.UpdateGroupBillingModeByJSONString(`{"default":{"per-call-task":"per-request"},"vip":{"per-call-task":"per-request"}}`))

	tests := []struct {
		name       string
		tokenGroup string
		autoGroup  string
	}{
		{"单分组令牌", "vip", ""},
		{"auto 令牌命中 vip", "auto", "vip"},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			ctx, _ := gin.CreateTestContext(httptest.NewRecorder())
			if tc.autoGroup != "" {
				common.SetContextKey(ctx, constant.ContextKeyAutoGroup, tc.autoGroup)
			}
			info := &relaycommon.RelayInfo{OriginModelName: "per-call-task", UserGroup: "default", UsingGroup: tc.tokenGroup}

			priceData, err := ModelPriceHelperPerCall(ctx, info)

			require.NoError(t, err)
			assert.Equal(t, "vip", info.UsingGroup)
			assert.Equal(t, 2.0, priceData.ModelPrice)
			assert.Equal(t, 500000, priceData.Quota)
		})
	}
}

// ModelPriceHelperPerCall 必须处理"仅设置了 GroupModelPrice 但未显式写入 GroupBillingMode"的分组价格，
// 同时在显式设置为 per-token / ratio 模式时继续尊重按量倍率、不误用残留的 GroupModelPrice。
func TestModelPriceHelperPerCallGroupPriceModeFallback(t *testing.T) {
	gin.SetMode(gin.TestMode)
	savedSelfUse := operation_setting.SelfUseModeEnabled
	savedGroupRatio := ratio_setting.GroupRatio2JSONString()
	savedGlobalPrices := ratio_setting.ModelPrice2JSONString()
	savedGlobalRatios := ratio_setting.ModelRatio2JSONString()
	savedGroupPrices := ratio_setting.GroupModelPrice2JSONString()
	savedGroupRatios := ratio_setting.GroupModelRatio2JSONString()
	savedGroupModes := ratio_setting.GroupBillingMode2JSONString()
	operation_setting.SelfUseModeEnabled = false
	t.Cleanup(func() {
		operation_setting.SelfUseModeEnabled = savedSelfUse
		require.NoError(t, ratio_setting.UpdateGroupRatioByJSONString(savedGroupRatio))
		require.NoError(t, ratio_setting.UpdateModelPriceByJSONString(savedGlobalPrices))
		require.NoError(t, ratio_setting.UpdateModelRatioByJSONString(savedGlobalRatios))
		require.NoError(t, ratio_setting.UpdateGroupModelPriceByJSONString(savedGroupPrices))
		require.NoError(t, ratio_setting.UpdateGroupModelRatioByJSONString(savedGroupRatios))
		require.NoError(t, ratio_setting.UpdateGroupBillingModeByJSONString(savedGroupModes))
	})

	require.NoError(t, ratio_setting.UpdateGroupRatioByJSONString(`{"default":1,"vip":0.5}`))
	require.NoError(t, ratio_setting.UpdateModelPriceByJSONString(`{"global-and-group-task":10}`))
	require.NoError(t, ratio_setting.UpdateModelRatioByJSONString(`{}`))

	tests := []struct {
		name           string
		modelName      string
		groupPrices    string
		groupRatios    string
		groupModes     string
		wantUsePrice   bool
		wantModelPrice float64
		wantModelRatio float64
		wantQuota      int
	}{
		{
			name:           "group fixed price without billing mode does not fail as unconfigured",
			modelName:      "group-only-video",
			groupPrices:    `{"vip":{"group-only-video":2}}`,
			groupRatios:    `{}`,
			groupModes:     `{}`,
			wantUsePrice:   true,
			wantModelPrice: 2,
			wantQuota:      500000,
		},
		{
			name:           "group fixed price without billing mode overrides global price",
			modelName:      "global-and-group-task",
			groupPrices:    `{"vip":{"global-and-group-task":4}}`,
			groupRatios:    `{}`,
			groupModes:     `{}`,
			wantUsePrice:   true,
			wantModelPrice: 4,
			wantQuota:      1000000,
		},
		{
			name:           "explicit ratio billing mode ignores stale group fixed price",
			modelName:      "group-ratio-video",
			groupPrices:    `{"vip":{"group-ratio-video":9}}`,
			groupRatios:    `{"vip":{"group-ratio-video":4}}`,
			groupModes:     `{"vip":{"group-ratio-video":"ratio"}}`,
			wantUsePrice:   false,
			wantModelPrice: -1,
			wantModelRatio: 4,
			wantQuota:      500000,
		},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			require.NoError(t, ratio_setting.UpdateGroupModelPriceByJSONString(tc.groupPrices))
			require.NoError(t, ratio_setting.UpdateGroupModelRatioByJSONString(tc.groupRatios))
			require.NoError(t, ratio_setting.UpdateGroupBillingModeByJSONString(tc.groupModes))

			ctx, _ := gin.CreateTestContext(httptest.NewRecorder())
			info := &relaycommon.RelayInfo{
				OriginModelName: tc.modelName,
				UserGroup:       "default",
				UsingGroup:      "vip",
			}

			priceData, err := ModelPriceHelperPerCall(ctx, info)
			require.NoError(t, err)
			assert.Equal(t, tc.wantUsePrice, priceData.UsePrice)
			assert.Equal(t, tc.wantModelPrice, priceData.ModelPrice)
			assert.Equal(t, tc.wantModelRatio, priceData.ModelRatio)
			assert.Equal(t, tc.wantQuota, priceData.Quota)
		})
	}
}
