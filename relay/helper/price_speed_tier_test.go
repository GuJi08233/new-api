package helper

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/dto"
	"github.com/QuantumNous/new-api/pkg/billingexpr"
	relaycommon "github.com/QuantumNous/new-api/relay/common"
	"github.com/QuantumNous/new-api/setting/billing_setting"
	"github.com/QuantumNous/new-api/setting/config"
	"github.com/QuantumNous/new-api/setting/ratio_setting"
	"github.com/QuantumNous/new-api/types"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestModelPriceHelperSpeedTierPreConsume(t *testing.T) {
	gin.SetMode(gin.TestMode)

	savedModelRatios := ratio_setting.ModelRatio2JSONString()
	savedModelPrices := ratio_setting.ModelPrice2JSONString()
	savedGroupRatios := ratio_setting.GroupRatio2JSONString()
	t.Cleanup(func() {
		require.NoError(t, ratio_setting.UpdateModelRatioByJSONString(savedModelRatios))
		require.NoError(t, ratio_setting.UpdateModelPriceByJSONString(savedModelPrices))
		require.NoError(t, ratio_setting.UpdateGroupRatioByJSONString(savedGroupRatios))
	})

	ratiosJSON, err := common.Marshal(map[string]float64{
		"gpt-5-speed":      1,
		"claude-4-speed":   1,
		"overflow-speed":   float64(common.MaxQuota) / 1000 / 2,
	})
	require.NoError(t, err)
	require.NoError(t, ratio_setting.UpdateModelRatioByJSONString(string(ratiosJSON)))
	pricesJSON, err := common.Marshal(map[string]float64{
		"fixed-speed-model": 0.1,
	})
	require.NoError(t, err)
	require.NoError(t, ratio_setting.UpdateModelPriceByJSONString(string(pricesJSON)))
	require.NoError(t, ratio_setting.UpdateGroupRatioByJSONString(`{"default":1}`))

	newCtx := func() *gin.Context {
		ctx, _ := gin.CreateTestContext(httptest.NewRecorder())
		ctx.Set("group", "default")
		return ctx
	}

	t.Run("default empty speed_tier_ratio causes zero billing change", func(t *testing.T) {
		restore := billing_setting.SetSpeedTierRatioForTest(nil)
		t.Cleanup(restore)

		info := &relaycommon.RelayInfo{
			OriginModelName: "gpt-5-speed",
			UserGroup:       "default",
			UsingGroup:      "default",
			RelayFormat:     types.RelayFormatOpenAI,
			Request: &dto.GeneralOpenAIRequest{
				Model:       "gpt-5-speed",
				ServiceTier: json.RawMessage(`"priority"`),
			},
		}
		priceData, err := ModelPriceHelper(newCtx(), info, 1000, &types.TokenCountMeta{})
		require.NoError(t, err)
		assert.Equal(t, 1000, priceData.QuotaToPreConsume)
		assert.Empty(t, priceData.OtherRatios())
		assert.Nil(t, info.QuotaClamp)
	})

	t.Run("configured ratios scale pre-consume only when > 1.0 and do not mutate OtherRatios", func(t *testing.T) {
		restore := billing_setting.SetSpeedTierRatioForTest(map[string]float64{
			"openai:priority": 2.0,
			"openai:flex":     0.5,
			"claude:fast":     6.0,
		})
		t.Cleanup(restore)

		cases := []struct {
			name        string
			model       string
			format      types.RelayFormat
			req         dto.Request
			wantQuota   int
		}{
			{
				name:   "openai chat priority 2x",
				model:  "gpt-5-speed",
				format: types.RelayFormatOpenAI,
				req: &dto.GeneralOpenAIRequest{
					Model:       "gpt-5-speed",
					ServiceTier: json.RawMessage(`"priority"`),
				},
				wantQuota: 2000,
			},
			{
				name:   "openai responses priority 2x",
				model:  "gpt-5-speed",
				format: types.RelayFormatOpenAIResponses,
				req: &dto.OpenAIResponsesRequest{
					Model:       "gpt-5-speed",
					ServiceTier: "priority",
				},
				wantQuota: 2000,
			},
			{
				name:   "openai responses compaction priority 2x",
				model:  "gpt-5-speed",
				format: types.RelayFormatOpenAIResponsesCompaction,
				req: &dto.OpenAIResponsesCompactionRequest{
					Model:       "gpt-5-speed",
					ServiceTier: "priority",
				},
				wantQuota: 2000,
			},
			{
				name:   "claude fast 6x",
				model:  "claude-4-speed",
				format: types.RelayFormatClaude,
				req: &dto.ClaudeRequest{
					Model: "claude-4-speed",
					Speed: json.RawMessage(`"fast"`),
				},
				wantQuota: 6000,
			},
			{
				name:   "openai flex 0.5x does not reduce pre-consume",
				model:  "gpt-5-speed",
				format: types.RelayFormatOpenAI,
				req: &dto.GeneralOpenAIRequest{
					Model:       "gpt-5-speed",
					ServiceTier: json.RawMessage(`"flex"`),
				},
				wantQuota: 1000,
			},
			{
				name:   "per-call fixed price openai priority 2x",
				model:  "fixed-speed-model",
				format: types.RelayFormatOpenAI,
				req: &dto.GeneralOpenAIRequest{
					Model:       "fixed-speed-model",
					ServiceTier: json.RawMessage(`"priority"`),
				},
				// 0.1 * 500000 * 2 = 100000
				wantQuota: 100000,
			},
		}

		for _, tc := range cases {
			t.Run(tc.name, func(t *testing.T) {
				info := &relaycommon.RelayInfo{
					OriginModelName: tc.model,
					UserGroup:       "default",
					UsingGroup:      "default",
					RelayFormat:     tc.format,
					Request:         tc.req,
				}
				priceData, err := ModelPriceHelper(newCtx(), info, 1000, &types.TokenCountMeta{})
				require.NoError(t, err)
				assert.Equal(t, tc.wantQuota, priceData.QuotaToPreConsume)
				assert.Empty(t, priceData.OtherRatios(), "speed tier pre-consume must not mutate PriceData.OtherRatios")
				assert.Nil(t, info.QuotaClamp)
			})
		}
	})

	t.Run("tiered_expr model is unaffected by speed_tier_ratio", func(t *testing.T) {
		savedCfg := map[string]string{}
		require.NoError(t, config.GlobalConfig.SaveToDB(func(key, value string) error {
			savedCfg[key] = value
			return nil
		}))
		t.Cleanup(func() {
			require.NoError(t, config.GlobalConfig.LoadFromDB(savedCfg))
		})
		require.NoError(t, config.GlobalConfig.LoadFromDB(map[string]string{
			"billing_setting.billing_mode": `{"tiered-speed-model":"tiered_expr"}`,
			"billing_setting.billing_expr": `{"tiered-speed-model":"tier(\"base\", p * 2)"}`,
		}))
		restore := billing_setting.SetSpeedTierRatioForTest(map[string]float64{
			"openai:priority": 2.0,
		})
		t.Cleanup(restore)

		ctx := newCtx()
		ctx.Request = httptest.NewRequest(http.MethodPost, "/v1/chat/completions", nil)
		info := &relaycommon.RelayInfo{
			OriginModelName: "tiered-speed-model",
			UserGroup:       "default",
			UsingGroup:      "default",
			RelayFormat:     types.RelayFormatOpenAI,
			Request: &dto.GeneralOpenAIRequest{
				Model:       "tiered-speed-model",
				ServiceTier: json.RawMessage(`"priority"`),
			},
			BillingRequestInput: &billingexpr.RequestInput{
				Body: []byte(`{"service_tier":"priority"}`),
			},
		}
		priceData, err := ModelPriceHelper(ctx, info, 1000, &types.TokenCountMeta{MaxTokens: 100})
		require.NoError(t, err)
		// p * 2 / 1e6 * 500000 = 1000 (not doubled to 2000).
		assert.Equal(t, 1000, priceData.QuotaToPreConsume)
	})

	t.Run("saturation clamp safety on overflow", func(t *testing.T) {
		restore := billing_setting.SetSpeedTierRatioForTest(map[string]float64{
			"claude:fast": 6.0,
		})
		t.Cleanup(restore)

		info := &relaycommon.RelayInfo{
			OriginModelName: "overflow-speed",
			UserGroup:       "default",
			UsingGroup:      "default",
			RelayFormat:     types.RelayFormatClaude,
			Request: &dto.ClaudeRequest{
				Model: "overflow-speed",
				Speed: json.RawMessage(`"fast"`),
			},
		}
		priceData, err := ModelPriceHelper(newCtx(), info, 1000, &types.TokenCountMeta{})
		require.NoError(t, err)
		assert.Equal(t, common.MaxQuota, priceData.QuotaToPreConsume)
		require.NotNil(t, info.QuotaClamp)
		assert.Equal(t, "QuotaFromFloat", info.QuotaClamp.Op)
		assert.Equal(t, common.QuotaClampOverflow, info.QuotaClamp.Kind)
	})
}
