package service

import (
	"net/http/httptest"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/constant"
	"github.com/QuantumNous/new-api/dto"
	relaycommon "github.com/QuantumNous/new-api/relay/common"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestGenerateTextOtherInfoRecordsKnownDocumentCount(t *testing.T) {
	gin.SetMode(gin.TestMode)
	tests := []struct {
		name       string
		known      bool
		count      int
		wantLogged bool
	}{
		{name: "embedding batch", known: true, count: 3, wantLogged: true},
		{name: "known empty batch", known: true, count: 0, wantLogged: true},
		{name: "non document request", known: false, wantLogged: false},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			ctx, _ := gin.CreateTestContext(httptest.NewRecorder())
			if tt.known {
				common.SetContextKey(ctx, constant.ContextKeyEstimatedDocs, tt.count)
			}
			startTime := time.Unix(100, 0)
			relayInfo := &relaycommon.RelayInfo{
				StartTime:         startTime,
				FirstResponseTime: startTime.Add(time.Millisecond),
				ChannelMeta:       &relaycommon.ChannelMeta{},
			}

			other := GenerateTextOtherInfo(ctx, relayInfo, 0, 1, 0, 0, 0, 0, 1)
			require.NotNil(t, other)
			count, found := other["document_count"]

			assert.Equal(t, tt.wantLogged, found)
			if tt.wantLogged {
				assert.Equal(t, tt.count, count)
			}
		})
	}
}

func TestGenerateTextOtherInfoReasoningAndSpeedTierFields(t *testing.T) {
	gin.SetMode(gin.TestMode)
	startTime := time.Unix(100, 0)

	t.Run("writes compact raw fields when populated and never stores request body", func(t *testing.T) {
		ctx, _ := gin.CreateTestContext(httptest.NewRecorder())
		const secretPrompt = "TOP_SECRET_USER_PROMPT_BODY_DO_NOT_LOG"
		relayInfo := &relaycommon.RelayInfo{
			StartTime:                   startTime,
			FirstResponseTime:           startTime.Add(time.Millisecond),
			ChannelMeta:                 &relaycommon.ChannelMeta{},
			ReasoningEffort:             "high",
			ReasoningPersistent:         true,
			ReasoningPersistentDeadline: "2026-12-31T23:59:59Z",
			ReasoningMode:               "adaptive",
			ReasoningSummary:            "detailed",
			RequestedServiceTier:        "priority",
			ActualServiceTier:           "priority",
			RequestedSpeed:              "fast",
			ActualSpeed:                 "fast",
			SpeedTierRatio:              6.0,
			SpeedTierRatioKey:           "claude:fast",
			Request: &dto.OpenAIResponsesRequest{
				Model:        "gpt-5.4",
				Instructions: []byte(`"` + secretPrompt + `"`),
			},
		}

		other := GenerateTextOtherInfo(ctx, relayInfo, 1, 1, 2, 0, 0, 0, 1)
		require.NotNil(t, other)

		assert.Equal(t, "high", other["reasoning_effort"])
		assert.Equal(t, true, other["reasoning_persistent"])
		assert.Equal(t, "2026-12-31T23:59:59Z", other["reasoning_persistent_deadline"])
		assert.Equal(t, "adaptive", other["reasoning_mode"])
		assert.Equal(t, "detailed", other["reasoning_summary"])
		assert.Equal(t, "priority", other["requested_service_tier"])
		assert.Equal(t, "priority", other["actual_service_tier"])
		assert.Equal(t, "fast", other["requested_speed"])
		assert.Equal(t, "fast", other["actual_speed"])
		assert.Equal(t, 6.0, other["speed_tier_ratio"])
		assert.Equal(t, "claude:fast", other["speed_tier_ratio_key"])

		encoded, err := common.Marshal(other)
		require.NoError(t, err)
		assert.NotContains(t, string(encoded), secretPrompt)
	})

	t.Run("omits empty and 1x speed-tier fields", func(t *testing.T) {
		ctx, _ := gin.CreateTestContext(httptest.NewRecorder())
		relayInfo := &relaycommon.RelayInfo{
			StartTime:         startTime,
			FirstResponseTime: startTime.Add(time.Millisecond),
			ChannelMeta:       &relaycommon.ChannelMeta{},
			SpeedTierRatio:    1.0,
			SpeedTierRatioKey: "openai:default",
		}

		other := GenerateTextOtherInfo(ctx, relayInfo, 1, 1, 2, 0, 0, 0, 1)
		require.NotNil(t, other)

		for _, key := range []string{
			"reasoning_effort",
			"reasoning_persistent",
			"reasoning_persistent_deadline",
			"reasoning_mode",
			"reasoning_summary",
			"requested_service_tier",
			"actual_service_tier",
			"requested_speed",
			"actual_speed",
			"speed_tier_ratio",
			"speed_tier_ratio_key",
		} {
			_, exists := other[key]
			assert.False(t, exists, "key %q must be omitted when empty or default", key)
		}
	})
}
