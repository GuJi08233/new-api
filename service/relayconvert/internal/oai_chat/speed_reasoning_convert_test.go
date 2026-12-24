package oaichat

import (
	"encoding/json"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/dto"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"github.com/tidwall/gjson"
)

func TestChatToResponsesPreservesServiceTierReasoningAndClockTool(t *testing.T) {
	t.Run("preserves persistent reasoning without injecting effort or summary", func(t *testing.T) {
		var req dto.GeneralOpenAIRequest
		require.NoError(t, common.UnmarshalJsonStr(`{
			"model":"gpt-5.4",
			"service_tier":"priority",
			"reasoning_effort":"high",
			"reasoning":{"experimental":{"persistent":{"deadline":"24h"}}},
			"tools":[{"type":"clock","timezone":"UTC"}],
			"messages":[{"role":"user","content":"hi"}]
		}`, &req))

		out, err := ChatCompletionsRequestToResponsesRequest(&req)
		require.NoError(t, err)
		assert.Equal(t, "priority", out.ServiceTier)
		require.NotNil(t, out.Reasoning)
		assert.True(t, out.Reasoning.HasPersistent())
		assert.Equal(t, "24h", out.Reasoning.PersistentDeadline())
		assert.Empty(t, out.Reasoning.Effort)
		assert.Empty(t, out.Reasoning.Summary)
		assert.Equal(t, "clock", gjson.GetBytes(out.Tools, "0.type").String())
		assert.Equal(t, "UTC", gjson.GetBytes(out.Tools, "0.timezone").String())
		assert.False(t, gjson.GetBytes(out.Tools, "0.function").Exists())
	})

	t.Run("preserves full reasoning object including mode summary and extra", func(t *testing.T) {
		var req dto.GeneralOpenAIRequest
		require.NoError(t, common.UnmarshalJsonStr(`{
			"model":"gpt-5.4",
			"reasoning":{"effort":"xhigh","mode":"pro","summary":"concise","custom_flag":true},
			"messages":[{"role":"user","content":"hi"}]
		}`, &req))

		out, err := ChatCompletionsRequestToResponsesRequest(&req)
		require.NoError(t, err)
		require.NotNil(t, out.Reasoning)
		assert.Equal(t, "xhigh", out.Reasoning.Effort)
		assert.Equal(t, "pro", out.Reasoning.ModeString())
		assert.Equal(t, "concise", out.Reasoning.Summary)
		assert.Equal(t, "true", string(out.Reasoning.Extra["custom_flag"]))
	})

	t.Run("reasoning_effort none does not inject summary detailed", func(t *testing.T) {
		out, err := ChatCompletionsRequestToResponsesRequest(&dto.GeneralOpenAIRequest{
			Model:           "gpt-5.4",
			ReasoningEffort: "none",
			Messages:        []dto.Message{{Role: "user", Content: "hi"}},
		})
		require.NoError(t, err)
		require.NotNil(t, out.Reasoning)
		assert.Equal(t, "none", out.Reasoning.Effort)
		assert.Empty(t, out.Reasoning.Summary)
	})

	t.Run("reasoning_effort non-none keeps summary detailed", func(t *testing.T) {
		out, err := ChatCompletionsRequestToResponsesRequest(&dto.GeneralOpenAIRequest{
			Model:           "gpt-5.4",
			ReasoningEffort: "high",
			Messages:        []dto.Message{{Role: "user", Content: "hi"}},
		})
		require.NoError(t, err)
		require.NotNil(t, out.Reasoning)
		assert.Equal(t, "high", out.Reasoning.Effort)
		assert.Equal(t, "detailed", out.Reasoning.Summary)
	})
}

func TestChatToClaudeReasoningServiceTierAndHostedTools(t *testing.T) {
	t.Run("adaptive model maps all 7 effort levels", func(t *testing.T) {
		tests := []struct {
			effort       string
			wantType     string
			wantOutEff   string
		}{
			{effort: "none", wantType: "disabled"},
			{effort: "minimal", wantType: "adaptive", wantOutEff: "low"},
			{effort: "low", wantType: "adaptive", wantOutEff: "low"},
			{effort: "medium", wantType: "adaptive", wantOutEff: "medium"},
			{effort: "high", wantType: "adaptive", wantOutEff: "high"},
			{effort: "xhigh", wantType: "adaptive", wantOutEff: "xhigh"},
			{effort: "max", wantType: "adaptive", wantOutEff: "max"},
		}
		for _, tt := range tests {
			t.Run(tt.effort, func(t *testing.T) {
				out, err := OpenAIChatRequestToClaudeMessages(nil, dto.GeneralOpenAIRequest{
					Model:           "claude-sonnet-4-6",
					ReasoningEffort: tt.effort,
					Messages:        []dto.Message{{Role: "user", Content: "hi"}},
				})
				require.NoError(t, err)
				require.NotNil(t, out.Thinking)
				assert.Equal(t, tt.wantType, out.Thinking.Type)
				if tt.wantOutEff != "" {
					assert.Equal(t, tt.wantOutEff, gjson.GetBytes(out.OutputConfig, "effort").String())
				} else {
					assert.Empty(t, out.OutputConfig)
				}
			})
		}
	})

	t.Run("older model maps effort budgets and clamps below max_tokens", func(t *testing.T) {
		out, err := OpenAIChatRequestToClaudeMessages(nil, dto.GeneralOpenAIRequest{
			Model:           "claude-3-7-sonnet",
			MaxTokens:       common.GetPointer(uint(4096)),
			ReasoningEffort: "max",
			Messages:        []dto.Message{{Role: "user", Content: "hi"}},
		})
		require.NoError(t, err)
		require.NotNil(t, out.Thinking)
		assert.Equal(t, "enabled", out.Thinking.Type)
		assert.Equal(t, 4095, out.Thinking.GetBudgetTokens())
	})

	t.Run("maps reasoning summary to thinking display and rejects experimental/mode", func(t *testing.T) {
		out, err := OpenAIChatRequestToClaudeMessages(nil, dto.GeneralOpenAIRequest{
			Model:     "claude-opus-4-7",
			Reasoning: json.RawMessage(`{"effort":"high","summary":"none"}`),
			Messages:  []dto.Message{{Role: "user", Content: "hi"}},
		})
		require.NoError(t, err)
		require.NotNil(t, out.Thinking)
		assert.Equal(t, "omitted", out.Thinking.Display)

		_, err = OpenAIChatRequestToClaudeMessages(nil, dto.GeneralOpenAIRequest{
			Model:     "claude-opus-4-7",
			Reasoning: json.RawMessage(`{"experimental":{"persistent":{"deadline":"24h"}}}`),
			Messages:  []dto.Message{{Role: "user", Content: "hi"}},
		})
		require.Error(t, err)
		assert.Contains(t, err.Error(), "persistent")

		_, err = OpenAIChatRequestToClaudeMessages(nil, dto.GeneralOpenAIRequest{
			Model:     "claude-opus-4-7",
			Reasoning: json.RawMessage(`{"mode":"pro"}`),
			Messages:  []dto.Message{{Role: "user", Content: "hi"}},
		})
		require.Error(t, err)
		assert.Contains(t, err.Error(), "mode")
	})

	t.Run("maps OpenAI service_tier to Claude speed/service_tier and rejects unsupported tiers", func(t *testing.T) {
		valid := []struct {
			tier            string
			wantSpeed       string
			wantServiceTier string
		}{
			{tier: "priority", wantSpeed: `"fast"`},
			{tier: "fast", wantSpeed: `"fast"`},
			{tier: "default", wantSpeed: `"standard"`},
			{tier: "auto", wantServiceTier: "auto"},
		}
		for _, tt := range valid {
			t.Run(tt.tier, func(t *testing.T) {
				out, err := OpenAIChatRequestToClaudeMessages(nil, dto.GeneralOpenAIRequest{
					Model:       "claude-opus-4-6",
					ServiceTier: json.RawMessage(`"` + tt.tier + `"`),
					Messages:    []dto.Message{{Role: "user", Content: "hi"}},
				})
				require.NoError(t, err)
				assert.Equal(t, tt.wantSpeed, string(out.Speed))
				assert.Equal(t, tt.wantServiceTier, out.ServiceTier)
			})
		}

		for _, unsupported := range []string{"ultrafast", "flex", "scale"} {
			t.Run("reject_"+unsupported, func(t *testing.T) {
				_, err := OpenAIChatRequestToClaudeMessages(nil, dto.GeneralOpenAIRequest{
					Model:       "claude-opus-4-6",
					ServiceTier: json.RawMessage(`"` + unsupported + `"`),
					Messages:    []dto.Message{{Role: "user", Content: "hi"}},
				})
				require.Error(t, err)
				assert.Contains(t, err.Error(), unsupported)
			})
		}
	})

	t.Run("rejects hosted clock tool", func(t *testing.T) {
		_, err := OpenAIChatRequestToClaudeMessages(nil, dto.GeneralOpenAIRequest{
			Model:    "claude-opus-4-6",
			Tools:    []dto.ToolCallRequest{{Type: "clock"}},
			Messages: []dto.Message{{Role: "user", Content: "hi"}},
		})
		require.Error(t, err)
		assert.Contains(t, err.Error(), "clock")
	})
}

func TestChatToGeminiRejectsHostedClockToolAndPersistentReasoning(t *testing.T) {
	_, err := OpenAIChatRequestToGeminiGenerateContent(nil, dto.GeneralOpenAIRequest{
		Model:    "gemini-2.5-pro",
		Tools:    []dto.ToolCallRequest{{Type: "clock"}},
		Messages: []dto.Message{{Role: "user", Content: "hi"}},
	}, nil)
	require.Error(t, err)
	assert.Contains(t, err.Error(), "clock")

	_, err = OpenAIChatRequestToGeminiGenerateContent(nil, dto.GeneralOpenAIRequest{
		Model:     "gemini-2.5-pro",
		Reasoning: json.RawMessage(`{"experimental":{"persistent":{"deadline":"24h"}}}`),
		Messages:  []dto.Message{{Role: "user", Content: "hi"}},
	}, nil)
	require.Error(t, err)
	assert.Contains(t, err.Error(), "persistent")
}
