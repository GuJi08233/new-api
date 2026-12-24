package oairesponses

import (
	"encoding/json"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/dto"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"github.com/tidwall/gjson"
)

func TestResponsesToChatReasoningHostedToolsAndServiceTier(t *testing.T) {
	t.Run("rejects persistent, experimental, and mode reasoning", func(t *testing.T) {
		cases := []struct {
			name      string
			reasoning *dto.Reasoning
			wantErr   string
		}{
			{
				name:      "persistent",
				reasoning: &dto.Reasoning{Experimental: json.RawMessage(`{"persistent":{"deadline":"24h"}}`)},
				wantErr:   "persistent",
			},
			{
				name:      "experimental",
				reasoning: &dto.Reasoning{Experimental: json.RawMessage(`{"foo":true}`)},
				wantErr:   "experimental",
			},
			{
				name:      "mode",
				reasoning: &dto.Reasoning{Mode: json.RawMessage(`"pro"`)},
				wantErr:   "mode",
			},
		}
		for _, tt := range cases {
			t.Run(tt.name, func(t *testing.T) {
				_, err := ResponsesRequestToChatCompletionsRequest(&dto.OpenAIResponsesRequest{
					Model:     "gpt-5.4",
					Input:     mustRawMessage(t, "hi"),
					Reasoning: tt.reasoning,
				})
				require.Error(t, err)
				assert.Contains(t, err.Error(), tt.wantErr)
			})
		}
	})

	t.Run("preserves all 7 effort levels and all OpenAI service tiers", func(t *testing.T) {
		for _, effort := range []string{"none", "minimal", "low", "medium", "high", "xhigh", "max"} {
			got, err := ResponsesRequestToChatCompletionsRequest(&dto.OpenAIResponsesRequest{
				Model:     "gpt-5.4",
				Input:     mustRawMessage(t, "hi"),
				Reasoning: &dto.Reasoning{Effort: effort},
			})
			require.NoError(t, err)
			assert.Equal(t, effort, got.ReasoningEffort)
		}
		for _, tier := range []string{"priority", "fast", "ultrafast", "auto", "default", "flex", "scale"} {
			got, err := ResponsesRequestToChatCompletionsRequest(&dto.OpenAIResponsesRequest{
				Model:       "gpt-5.4",
				Input:       mustRawMessage(t, "hi"),
				ServiceTier: tier,
			})
			require.NoError(t, err)
			assert.Equal(t, `"`+tier+`"`, string(got.ServiceTier))
		}
	})

	t.Run("rejects hosted clock tool", func(t *testing.T) {
		_, err := ResponsesRequestToChatCompletionsRequest(&dto.OpenAIResponsesRequest{
			Model: "gpt-5.4",
			Input: mustRawMessage(t, "hi"),
			Tools: mustRawMessage(t, []map[string]any{{"type": "clock"}}),
		})
		require.Error(t, err)
		assert.Contains(t, err.Error(), "clock")
	})
}

func TestResponsesToClaudeReasoningServiceTierAndHostedTools(t *testing.T) {
	t.Run("adaptive Claude models map 7 effort levels and display", func(t *testing.T) {
		tests := []struct {
			effort     string
			summary    string
			wantType   string
			wantEffort string
			wantDisp   string
		}{
			{effort: "none", summary: "detailed", wantType: "disabled"},
			{effort: "minimal", summary: "auto", wantType: "adaptive", wantEffort: "low", wantDisp: "summarized"},
			{effort: "low", summary: "none", wantType: "adaptive", wantEffort: "low", wantDisp: "omitted"},
			{effort: "medium", wantType: "adaptive", wantEffort: "medium"},
			{effort: "high", summary: "detailed", wantType: "adaptive", wantEffort: "high", wantDisp: "summarized"},
			{effort: "xhigh", wantType: "adaptive", wantEffort: "xhigh"},
			{effort: "max", wantType: "adaptive", wantEffort: "max"},
		}
		for _, tt := range tests {
			t.Run(tt.effort, func(t *testing.T) {
				out, err := OpenAIResponsesRequestToClaudeMessages(nil, &dto.OpenAIResponsesRequest{
					Model: "claude-opus-4-7",
					Input: mustRawMessage(t, "hi"),
					Reasoning: &dto.Reasoning{
						Effort:  tt.effort,
						Summary: tt.summary,
					},
				})
				require.NoError(t, err)
				require.NotNil(t, out.Thinking)
				assert.Equal(t, tt.wantType, out.Thinking.Type)
				assert.Equal(t, tt.wantDisp, out.Thinking.Display)
				if tt.wantEffort != "" {
					assert.Equal(t, tt.wantEffort, gjson.GetBytes(out.OutputConfig, "effort").String())
				}
			})
		}
	})

	t.Run("older Claude models map effort budgets and clamp below max_tokens", func(t *testing.T) {
		tests := []struct {
			effort     string
			maxTokens  uint
			wantBudget int
		}{
			{effort: "minimal", maxTokens: 32000, wantBudget: 1024},
			{effort: "low", maxTokens: 32000, wantBudget: 1280},
			{effort: "medium", maxTokens: 32000, wantBudget: 2048},
			{effort: "high", maxTokens: 32000, wantBudget: 4096},
			{effort: "xhigh", maxTokens: 32000, wantBudget: 8192},
			{effort: "max", maxTokens: 32000, wantBudget: 16384},
			{effort: "max", maxTokens: 4096, wantBudget: 4095},
		}
		for _, tt := range tests {
			t.Run(tt.effort, func(t *testing.T) {
				out, err := OpenAIResponsesRequestToClaudeMessages(nil, &dto.OpenAIResponsesRequest{
					Model:           "claude-3-7-sonnet",
					MaxOutputTokens: common.GetPointer(tt.maxTokens),
					Input:           mustRawMessage(t, "hi"),
					Reasoning:       &dto.Reasoning{Effort: tt.effort},
				})
				require.NoError(t, err)
				require.NotNil(t, out.Thinking)
				assert.Equal(t, "enabled", out.Thinking.Type)
				assert.Equal(t, tt.wantBudget, out.Thinking.GetBudgetTokens())
			})
		}
	})

	t.Run("rejects persistent/experimental/mode reasoning and hosted clock tool", func(t *testing.T) {
		_, err := OpenAIResponsesRequestToClaudeMessages(nil, &dto.OpenAIResponsesRequest{
			Model:     "claude-opus-4-7",
			Input:     mustRawMessage(t, "hi"),
			Reasoning: &dto.Reasoning{Experimental: json.RawMessage(`{"persistent":{"deadline":"24h"}}`)},
		})
		require.Error(t, err)

		_, err = OpenAIResponsesRequestToClaudeMessages(nil, &dto.OpenAIResponsesRequest{
			Model:     "claude-opus-4-7",
			Input:     mustRawMessage(t, "hi"),
			Reasoning: &dto.Reasoning{Mode: json.RawMessage(`"pro"`)},
		})
		require.Error(t, err)

		_, err = OpenAIResponsesRequestToClaudeMessages(nil, &dto.OpenAIResponsesRequest{
			Model: "claude-opus-4-7",
			Input: mustRawMessage(t, "hi"),
			Tools: mustRawMessage(t, []map[string]any{{"type": "clock"}}),
		})
		require.Error(t, err)
		assert.Contains(t, err.Error(), "clock")
	})

	t.Run("maps service_tier without confusing OpenAI and Anthropic semantics", func(t *testing.T) {
		out, err := OpenAIResponsesRequestToClaudeMessages(nil, &dto.OpenAIResponsesRequest{
			Model:       "claude-opus-4-6",
			Input:       mustRawMessage(t, "hi"),
			ServiceTier: "priority",
		})
		require.NoError(t, err)
		assert.Equal(t, `"fast"`, string(out.Speed))
		assert.Empty(t, out.ServiceTier)

		out, err = OpenAIResponsesRequestToClaudeMessages(nil, &dto.OpenAIResponsesRequest{
			Model:       "claude-opus-4-6",
			Input:       mustRawMessage(t, "hi"),
			ServiceTier: "default",
		})
		require.NoError(t, err)
		assert.Equal(t, `"standard"`, string(out.Speed))
		assert.Empty(t, out.ServiceTier)

		out, err = OpenAIResponsesRequestToClaudeMessages(nil, &dto.OpenAIResponsesRequest{
			Model:       "claude-opus-4-6",
			Input:       mustRawMessage(t, "hi"),
			ServiceTier: "auto",
		})
		require.NoError(t, err)
		assert.Empty(t, out.Speed)
		assert.Equal(t, "auto", out.ServiceTier)

		for _, bad := range []string{"ultrafast", "flex", "scale"} {
			_, err = OpenAIResponsesRequestToClaudeMessages(nil, &dto.OpenAIResponsesRequest{
				Model:       "claude-opus-4-6",
				Input:       mustRawMessage(t, "hi"),
				ServiceTier: bad,
			})
			require.Error(t, err)
			assert.Contains(t, err.Error(), bad)
		}
	})
}

func TestResponsesToGeminiPreprocessRejectsClockAndPersistent(t *testing.T) {
	_, err := PrepareOpenAIResponsesRequest(dto.OpenAIResponsesRequest{
		Model: "gemini-2.5-pro",
		Tools: mustRawMessage(t, []map[string]any{{"type": "clock"}}),
	})
	require.Error(t, err)
	assert.Contains(t, err.Error(), "clock")

	_, err = PrepareOpenAIResponsesRequest(dto.OpenAIResponsesRequest{
		Model:     "gemini-2.5-pro",
		Reasoning: &dto.Reasoning{Experimental: json.RawMessage(`{"persistent":{"deadline":"24h"}}`)},
	})
	require.Error(t, err)
	assert.Contains(t, err.Error(), "persistent")
}

func TestResponsesToChatResponsesPreserveServiceTier(t *testing.T) {
	t.Run("non-streaming", func(t *testing.T) {
		chat, _, err := ResponsesResponseToChatCompletionsResponse(&dto.OpenAIResponsesResponse{
			ID:          "resp_1",
			Model:       "gpt-5.4",
			ServiceTier: "priority",
			Status:      []byte(`"completed"`),
			Output: []dto.ResponsesOutput{{
				Type:    responsesOutputTypeMessage,
				Role:    "assistant",
				Content: []dto.ResponsesOutputContent{{Type: "output_text", Text: "ok"}},
			}},
		}, "chatcmpl_1")
		require.NoError(t, err)
		assert.Equal(t, "priority", chat.ServiceTier)
	})

	t.Run("streaming", func(t *testing.T) {
		state := NewResponsesToChatStreamState("gpt-5.4", true)
		chunks, err := ResponsesStreamEventToChatChunks(&dto.ResponsesStreamResponse{
			Type: responsesEventCreated,
			Response: &dto.OpenAIResponsesResponse{
				ID:          "resp_1",
				Model:       "gpt-5.4",
				ServiceTier: "priority",
			},
		}, state)
		require.NoError(t, err)
		require.Len(t, chunks, 1)
		assert.Equal(t, "priority", chunks[0].ServiceTier)

		endChunks, err := ResponsesStreamEventToChatChunks(&dto.ResponsesStreamResponse{
			Type: responsesEventCompleted,
			Response: &dto.OpenAIResponsesResponse{
				ID:          "resp_1",
				Model:       "gpt-5.4",
				ServiceTier: "default",
				Status:      []byte(`"completed"`),
				Usage:       &dto.Usage{InputTokens: 1, OutputTokens: 2, TotalTokens: 3},
			},
		}, state)
		require.NoError(t, err)
		require.GreaterOrEqual(t, len(endChunks), 2)
		assert.Equal(t, "default", endChunks[len(endChunks)-1].ServiceTier)
	})
}
