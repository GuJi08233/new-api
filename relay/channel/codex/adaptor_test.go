package codex

import (
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/dto"
	relaycommon "github.com/QuantumNous/new-api/relay/common"
	relayconstant "github.com/QuantumNous/new-api/relay/constant"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"github.com/tidwall/gjson"
)

func TestConvertOpenAIResponsesRequestPreservesReasoningClockAndServiceTier(t *testing.T) {
	t.Run("preserves reasoning experimental persistent, unknown keys, mode, summaries, hosted clock tool, and service_tier", func(t *testing.T) {
		raw := `{
			"model": "gpt-6.3-astra",
			"input": "hello",
			"service_tier": "ultrafast",
			"reasoning": {
				"mode": "pro",
				"summary": "detailed",
				"generate_summary": "concise",
				"experimental": {
					"persistent": {"deadline": "24h", "custom_opt": true},
					"unknown_exp_key": {"level": 3}
				},
				"unknown_top_key": "keep"
			},
			"tools": [
				{"type": "clock", "timezone": "UTC", "precision": "ms"},
				{"type": "function", "name": "lookup", "parameters": {"type": "object"}}
			]
		}`
		var req dto.OpenAIResponsesRequest
		require.NoError(t, common.UnmarshalJsonStr(raw, &req))

		converted, err := (&Adaptor{}).ConvertOpenAIResponsesRequest(nil, &relaycommon.RelayInfo{
			RelayMode: relayconstant.RelayModeResponses,
		}, req)
		require.NoError(t, err)

		out, err := common.Marshal(converted)
		require.NoError(t, err)
		assert.Equal(t, "gpt-6.3-astra", gjson.GetBytes(out, "model").String())
		assert.Equal(t, "ultrafast", gjson.GetBytes(out, "service_tier").String())
		assert.Equal(t, "pro", gjson.GetBytes(out, "reasoning.mode").String())
		assert.Equal(t, "detailed", gjson.GetBytes(out, "reasoning.summary").String())
		assert.Equal(t, "concise", gjson.GetBytes(out, "reasoning.generate_summary").String())
		assert.False(t, gjson.GetBytes(out, "reasoning.effort").Exists())
		assert.Equal(t, "24h", gjson.GetBytes(out, "reasoning.experimental.persistent.deadline").String())
		assert.True(t, gjson.GetBytes(out, "reasoning.experimental.persistent.custom_opt").Bool())
		assert.Equal(t, int64(3), gjson.GetBytes(out, "reasoning.experimental.unknown_exp_key.level").Int())
		assert.Equal(t, "keep", gjson.GetBytes(out, "reasoning.unknown_top_key").String())
		assert.Equal(t, "clock", gjson.GetBytes(out, "tools.0.type").String())
		assert.Equal(t, "UTC", gjson.GetBytes(out, "tools.0.timezone").String())
		assert.Equal(t, "ms", gjson.GetBytes(out, "tools.0.precision").String())
		assert.Equal(t, "false", gjson.GetBytes(out, "store").Raw)
	})

	t.Run("compact preserves service_tier", func(t *testing.T) {
		var req dto.OpenAIResponsesRequest
		require.NoError(t, common.UnmarshalJsonStr(`{"model":"gpt-6.3-astra","input":"hello","service_tier":"ultrafast"}`, &req))

		converted, err := (&Adaptor{}).ConvertOpenAIResponsesRequest(nil, &relaycommon.RelayInfo{
			RelayMode: relayconstant.RelayModeResponsesCompact,
		}, req)
		require.NoError(t, err)

		out, err := common.Marshal(converted)
		require.NoError(t, err)
		assert.Equal(t, "ultrafast", gjson.GetBytes(out, "service_tier").String())
	})
}
