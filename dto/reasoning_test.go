package dto

import (
	"encoding/json"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"github.com/tidwall/gjson"
)

func TestReasoningPreservesExperimentalPersistentAndUnknownKeys(t *testing.T) {
	input := `{
		"model": "gpt-6.3-astra",
		"input": "hello",
		"reasoning": {
			"mode": "pro",
			"summary": "detailed",
			"generate_summary": "concise",
			"experimental": {
				"persistent": {"deadline": "24h", "custom_flag": true},
				"unknown_exp_key": {"nested": [1, 2, 3]}
			},
			"future_reasoning_field": "keep-me"
		},
		"tools": [
			{"type": "clock", "timezone": "UTC"},
			{"type": "function", "name": "lookup", "parameters": {"type": "object"}}
		]
	}`

	var req OpenAIResponsesRequest
	require.NoError(t, common.Unmarshal([]byte(input), &req))
	require.NotNil(t, req.Reasoning)

	assert.Empty(t, req.Reasoning.Effort)
	assert.Equal(t, "detailed", req.Reasoning.Summary)
	assert.Equal(t, "concise", req.Reasoning.GenerateSummary)
	assert.Equal(t, "pro", req.Reasoning.ModeString())
	assert.True(t, req.Reasoning.HasPersistent())
	assert.Equal(t, "24h", req.Reasoning.PersistentDeadline())

	out, err := common.Marshal(req)
	require.NoError(t, err)
	assert.False(t, gjson.GetBytes(out, "reasoning.effort").Exists(), "persistent request without effort must not inject effort")
	assert.Equal(t, "24h", gjson.GetBytes(out, "reasoning.experimental.persistent.deadline").String())
	assert.True(t, gjson.GetBytes(out, "reasoning.experimental.persistent.custom_flag").Bool())
	assert.Equal(t, int64(2), gjson.GetBytes(out, "reasoning.experimental.unknown_exp_key.nested.1").Int())
	assert.Equal(t, "keep-me", gjson.GetBytes(out, "reasoning.future_reasoning_field").String())
	assert.Equal(t, "detailed", gjson.GetBytes(out, "reasoning.summary").String())
	assert.Equal(t, "concise", gjson.GetBytes(out, "reasoning.generate_summary").String())
	assert.Equal(t, "pro", gjson.GetBytes(out, "reasoning.mode").String())
	assert.Equal(t, "clock", gjson.GetBytes(out, "tools.0.type").String())
	assert.Equal(t, "UTC", gjson.GetBytes(out, "tools.0.timezone").String())

	cloned := req.Reasoning.Clone()
	require.NotNil(t, cloned)
	assert.Equal(t, "24h", cloned.PersistentDeadline())
	assert.Equal(t, `"keep-me"`, string(cloned.Extra["future_reasoning_field"]))
}

func TestToolCallRequestPreservesHostedClockToolFields(t *testing.T) {
	input := `{"type":"clock","timezone":"Asia/Shanghai","precision":"ms"}`
	var tool ToolCallRequest
	require.NoError(t, common.Unmarshal([]byte(input), &tool))
	assert.Equal(t, "clock", tool.Type)
	assert.Equal(t, json.RawMessage(`"Asia/Shanghai"`), tool.Extra["timezone"])

	out, err := common.Marshal(tool)
	require.NoError(t, err)
	assert.Equal(t, "clock", gjson.GetBytes(out, "type").String())
	assert.Equal(t, "Asia/Shanghai", gjson.GetBytes(out, "timezone").String())
	assert.Equal(t, "ms", gjson.GetBytes(out, "precision").String())
	assert.False(t, gjson.GetBytes(out, "function").Exists())
}
