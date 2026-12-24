package service

import (
	"net/http/httptest"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/dto"
	"github.com/QuantumNous/new-api/pkg/billingexpr"
	relaycommon "github.com/QuantumNous/new-api/relay/common"
	"github.com/QuantumNous/new-api/setting/billing_setting"
	"github.com/QuantumNous/new-api/types"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestCalculateTextQuotaSummarySpeedTierBilling(t *testing.T) {
	gin.SetMode(gin.TestMode)

	basePriceData := types.PriceData{
		ModelRatio:      1,
		CompletionRatio: 2,
		GroupRatioInfo:  types.GroupRatioInfo{GroupRatio: 1},
	}
	baseUsage := &dto.Usage{
		PromptTokens:     1000,
		CompletionTokens: 500,
		TotalTokens:      1500,
	}
	// Base token quota = 1000*1 + 500*2 = 2000.

	t.Run("default empty speed_tier_ratio produces zero billing change", func(t *testing.T) {
		restore := billing_setting.SetSpeedTierRatioForTest(nil)
		t.Cleanup(restore)

		ctx, _ := gin.CreateTestContext(httptest.NewRecorder())
		info := &relaycommon.RelayInfo{
			OriginModelName:      "gpt-5.4",
			RelayFormat:          types.RelayFormatOpenAI,
			RequestedServiceTier: "priority",
			ActualServiceTier:    "priority",
			PriceData:            basePriceData,
			StartTime:            time.Now(),
		}

		summary := calculateTextQuotaSummary(ctx, info, baseUsage)
		assert.Equal(t, 2000, summary.Quota)
		assert.Zero(t, info.SpeedTierRatio)
		assert.Empty(t, info.SpeedTierRatioKey)
	})

	t.Run("configured openai:priority and claude:fast bill strictly by actual upstream tier", func(t *testing.T) {
		restore := billing_setting.SetSpeedTierRatioForTest(map[string]float64{
			"openai:priority":       2.0,
			"openai:gpt-5.4-vip:priority": 3.0,
			"claude:fast":           6.0,
		})
		t.Cleanup(restore)

		cases := []struct {
			name          string
			model         string
			format        types.RelayFormat
			usageSemantic string
			reqTier       string
			actualTier    string
			reqSpeed      string
			actualSpeed   string
			wantQuota     int
			wantRatio     float64
			wantKey       string
		}{
			{
				name:        "openai priority actual bills 2x",
				model:       "gpt-5.4",
				format:      types.RelayFormatOpenAI,
				reqTier:     "priority",
				actualTier:  "priority",
				wantQuota:   4000,
				wantRatio:   2.0,
				wantKey:     "openai:priority",
			},
			{
				name:       "openai model-specific key wins over provider key",
				model:      "gpt-5.4-vip",
				format:     types.RelayFormatOpenAI,
				reqTier:    "priority",
				actualTier: "priority",
				wantQuota:  6000,
				wantRatio:  3.0,
				wantKey:    "openai:gpt-5.4-vip:priority",
			},
			{
				name:       "openai requested priority downgraded to default bills 1x",
				model:      "gpt-5.4",
				format:     types.RelayFormatOpenAI,
				reqTier:    "priority",
				actualTier: "default",
				wantQuota:  2000,
				wantRatio:  0,
				wantKey:    "",
			},
			{
				name:       "openai upstream omitted service_tier bills 1x",
				model:      "gpt-5.4",
				format:     types.RelayFormatOpenAI,
				reqTier:    "priority",
				actualTier: "",
				wantQuota:  2000,
				wantRatio:  0,
				wantKey:    "",
			},
			{
				name:          "claude fast actual bills 6x",
				model:         "claude-opus-4-6",
				format:        types.RelayFormatClaude,
				usageSemantic: "anthropic",
				reqSpeed:      "fast",
				actualSpeed:   "fast",
				wantQuota:     12000,
				wantRatio:     6.0,
				wantKey:       "claude:fast",
			},
			{
				name:          "claude requested fast omitted by upstream bills 1x",
				model:         "claude-opus-4-6",
				format:        types.RelayFormatClaude,
				usageSemantic: "anthropic",
				reqSpeed:      "fast",
				actualSpeed:   "",
				wantQuota:     2000,
				wantRatio:     0,
				wantKey:       "",
			},
			{
				name:          "claude ignores ActualServiceTier and uses ActualSpeed only",
				model:         "claude-opus-4-6",
				format:        types.RelayFormatClaude,
				usageSemantic: "anthropic",
				actualTier:    "priority",
				actualSpeed:   "standard",
				wantQuota:     2000,
				wantRatio:     0,
				wantKey:       "",
			},
		}

		for _, tc := range cases {
			t.Run(tc.name, func(t *testing.T) {
				ctx, _ := gin.CreateTestContext(httptest.NewRecorder())
				info := &relaycommon.RelayInfo{
					OriginModelName:      tc.model,
					RelayFormat:          tc.format,
					RequestedServiceTier: tc.reqTier,
					ActualServiceTier:    tc.actualTier,
					RequestedSpeed:       tc.reqSpeed,
					ActualSpeed:          tc.actualSpeed,
					PriceData:            basePriceData,
					StartTime:            time.Now(),
				}
				usage := *baseUsage
				usage.UsageSemantic = tc.usageSemantic

				summary := calculateTextQuotaSummary(ctx, info, &usage)
				assert.Equal(t, tc.wantQuota, summary.Quota)
				assert.Equal(t, tc.wantRatio, info.SpeedTierRatio)
				assert.Equal(t, tc.wantKey, info.SpeedTierRatioKey)
			})
		}
	})

	t.Run("tool call surcharges are NOT multiplied by speed_tier_ratio", func(t *testing.T) {
		restore := billing_setting.SetSpeedTierRatioForTest(map[string]float64{
			"openai:priority": 2.0,
			"claude:fast":     6.0,
		})
		t.Cleanup(restore)

		// Per-token OpenAI Responses with web_search + file_search.
		ctx, _ := gin.CreateTestContext(httptest.NewRecorder())
		infoOpenAI := &relaycommon.RelayInfo{
			OriginModelName:   "o1",
			RelayFormat:       types.RelayFormatOpenAIResponses,
			ActualServiceTier: "priority",
			PriceData:         basePriceData,
			ResponsesUsageInfo: &relaycommon.ResponsesUsageInfo{
				BuiltInTools: map[string]*relaycommon.BuildInToolInfo{
					dto.BuildInToolWebSearchPreview: {CallCount: 1},
					dto.BuildInToolFileSearch:       {CallCount: 2},
				},
			},
			StartTime: time.Now(),
		}
		summaryOpenAI := calculateTextQuotaSummary(ctx, infoOpenAI, baseUsage)
		surchargeQuota := int(summaryOpenAI.ToolCallSurchargeQuota.Round(0).IntPart())
		require.Greater(t, surchargeQuota, 0)
		// Token quota (2000 * 2 = 4000) + unmultiplied tool surcharge.
		assert.Equal(t, 4000+surchargeQuota, summaryOpenAI.Quota)
		assert.Equal(t, 2.0, infoOpenAI.SpeedTierRatio)
		assert.Equal(t, "openai:priority", infoOpenAI.SpeedTierRatioKey)

		// Per-token Claude with claude_web_search_requests.
		ctxClaude, _ := gin.CreateTestContext(httptest.NewRecorder())
		ctxClaude.Set("claude_web_search_requests", 2)
		infoClaude := &relaycommon.RelayInfo{
			OriginModelName: "claude-opus-4-6",
			RelayFormat:     types.RelayFormatClaude,
			ActualSpeed:     "fast",
			PriceData:       basePriceData,
			StartTime:       time.Now(),
		}
		summaryClaude := calculateTextQuotaSummary(ctxClaude, infoClaude, baseUsage)
		claudeSurcharge := int(summaryClaude.ToolCallSurchargeQuota.Round(0).IntPart())
		require.Greater(t, claudeSurcharge, 0)
		// Token quota (2000 * 6 = 12000) + unmultiplied tool surcharge.
		assert.Equal(t, 12000+claudeSurcharge, summaryClaude.Quota)
		assert.Equal(t, 6.0, infoClaude.SpeedTierRatio)
		assert.Equal(t, "claude:fast", infoClaude.SpeedTierRatioKey)

		// Per-call (UsePrice) with tool surcharge.
		ctxPerCall, _ := gin.CreateTestContext(httptest.NewRecorder())
		infoPerCall := &relaycommon.RelayInfo{
			OriginModelName:   "o1",
			RelayFormat:       types.RelayFormatOpenAIResponses,
			ActualServiceTier: "priority",
			PriceData: types.PriceData{
				UsePrice:       true,
				ModelPrice:     0.1, // 0.1 * 500000 = 50000; * 2 = 100000
				GroupRatioInfo: types.GroupRatioInfo{GroupRatio: 1},
			},
			ResponsesUsageInfo: &relaycommon.ResponsesUsageInfo{
				BuiltInTools: map[string]*relaycommon.BuildInToolInfo{
					dto.BuildInToolWebSearchPreview: {CallCount: 1},
				},
			},
			StartTime: time.Now(),
		}
		summaryPerCall := calculateTextQuotaSummary(ctxPerCall, infoPerCall, baseUsage)
		perCallSurcharge := int(summaryPerCall.ToolCallSurchargeQuota.Round(0).IntPart())
		require.Greater(t, perCallSurcharge, 0)
		assert.Equal(t, 100000+perCallSurcharge, summaryPerCall.Quota)
		assert.Equal(t, 2.0, infoPerCall.SpeedTierRatio)
		assert.Equal(t, "openai:priority", infoPerCall.SpeedTierRatioKey)
	})

	t.Run("tiered_expr models are NOT double-charged by speed_tier_ratio", func(t *testing.T) {
		restore := billing_setting.SetSpeedTierRatioForTest(map[string]float64{
			"openai:priority": 2.0,
		})
		t.Cleanup(restore)

		exprStr := `tier("base", p * 2 + c * 4)`
		ctx, _ := gin.CreateTestContext(httptest.NewRecorder())
		info := &relaycommon.RelayInfo{
			OriginModelName:   "gpt-5.4-tiered",
			RelayFormat:       types.RelayFormatOpenAI,
			ActualServiceTier: "priority",
			PriceData:         basePriceData,
			TieredBillingSnapshot: &billingexpr.BillingSnapshot{
				BillingMode:  billing_setting.BillingModeTieredExpr,
				ExprString:   exprStr,
				ExprHash:     billingexpr.ExprHashString(exprStr),
				GroupRatio:   1,
				QuotaPerUnit: common.QuotaPerUnit,
			},
			StartTime: time.Now(),
		}

		summary := calculateTextQuotaSummary(ctx, info, baseUsage)
		assert.Equal(t, 2000, summary.Quota)
		assert.Zero(t, info.SpeedTierRatio)
		assert.Empty(t, info.SpeedTierRatioKey)

		tieredOk, tieredQuota, tieredRes := TryTieredSettle(info, BuildTieredTokenParams(baseUsage, false, billingexpr.UsedVars(exprStr)))
		require.True(t, tieredOk)
		finalQuota := composeTieredTextQuota(info, summary, tieredQuota, tieredRes)
		// (1000*2 + 500*4) / 1e6 * 500000 = 2000 (never doubled to 4000).
		assert.Equal(t, 2000, finalQuota)
		assert.Zero(t, info.SpeedTierRatio)
		assert.Empty(t, info.SpeedTierRatioKey)
	})

	t.Run("saturation clamp safety when speed_tier_ratio overflows MaxQuota", func(t *testing.T) {
		restore := billing_setting.SetSpeedTierRatioForTest(map[string]float64{
			"claude:fast": 6.0,
		})
		t.Cleanup(restore)

		ctx, _ := gin.CreateTestContext(httptest.NewRecorder())
		info := &relaycommon.RelayInfo{
			OriginModelName: "claude-opus-4-6",
			RelayFormat:     types.RelayFormatClaude,
			ActualSpeed:     "fast",
			PriceData: types.PriceData{
				ModelRatio:      10_000_000,
				CompletionRatio: 1,
				GroupRatioInfo:  types.GroupRatioInfo{GroupRatio: 1},
			},
			StartTime: time.Now(),
		}
		hugeUsage := &dto.Usage{
			PromptTokens: 1_000_000_000,
			TotalTokens:  1_000_000_000,
		}

		summary := calculateTextQuotaSummary(ctx, info, hugeUsage)
		assert.Equal(t, common.MaxQuota, summary.Quota)
		require.NotNil(t, info.QuotaClamp)
		assert.Equal(t, "QuotaFromDecimal", info.QuotaClamp.Op)
		assert.Equal(t, common.QuotaClampOverflow, info.QuotaClamp.Kind)
	})
}
