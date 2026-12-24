package claudemessages

import (
	"encoding/json"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/constant"
	"github.com/QuantumNous/new-api/dto"
	relaycommon "github.com/QuantumNous/new-api/relay/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestClaudeMessagesToOpenAIChat_ReasoningEffortAllChannels(t *testing.T) {
	tests := []struct {
		name         string
		thinking     *dto.Thinking
		outputConfig json.RawMessage
		wantEffort   string
	}{
		{
			name:         "output_config effort wins over thinking",
			thinking:     &dto.Thinking{Type: "adaptive"},
			outputConfig: json.RawMessage(`{"effort":"xhigh"}`),
			wantEffort:   "xhigh",
		},
		{
			name:       "disabled maps to none",
			thinking:   &dto.Thinking{Type: "disabled"},
			wantEffort: "none",
		},
		{
			name:       "adaptive without effort maps to high",
			thinking:   &dto.Thinking{Type: "adaptive"},
			wantEffort: "high",
		},
		{
			name:       "enabled low budget",
			thinking:   &dto.Thinking{Type: "enabled", BudgetTokens: common.GetPointer(1280)},
			wantEffort: "low",
		},
		{
			name:       "enabled medium budget",
			thinking:   &dto.Thinking{Type: "enabled", BudgetTokens: common.GetPointer(2048)},
			wantEffort: "medium",
		},
		{
			name:       "enabled high budget",
			thinking:   &dto.Thinking{Type: "enabled", BudgetTokens: common.GetPointer(4096)},
			wantEffort: "high",
		},
		{
			name:       "enabled xhigh budget",
			thinking:   &dto.Thinking{Type: "enabled", BudgetTokens: common.GetPointer(8192)},
			wantEffort: "xhigh",
		},
		{
			name:       "enabled max budget",
			thinking:   &dto.Thinking{Type: "enabled", BudgetTokens: common.GetPointer(16384)},
			wantEffort: "max",
		},
	}

	info := &relaycommon.RelayInfo{
		ChannelMeta: &relaycommon.ChannelMeta{
			ChannelType: constant.ChannelTypeOpenAI,
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			out, err := ClaudeMessagesRequestToOpenAIChat(dto.ClaudeRequest{
				Model:        "gpt-5.4",
				Thinking:     tt.thinking,
				OutputConfig: tt.outputConfig,
				Messages:     []dto.ClaudeMessage{{Role: "user", Content: "hi"}},
			}, info)
			require.NoError(t, err)
			assert.Equal(t, tt.wantEffort, out.ReasoningEffort)
		})
	}
}

func TestClaudeMessagesToOpenAIChat_SpeedAndServiceTierMapping(t *testing.T) {
	tests := []struct {
		name        string
		speed       json.RawMessage
		serviceTier string
		wantTier    string
		wantErr     bool
	}{
		{name: "speed fast -> priority", speed: json.RawMessage(`"fast"`), wantTier: `"priority"`},
		{name: "speed standard -> default", speed: json.RawMessage(`"standard"`), wantTier: `"default"`},
		{name: "service_tier auto -> auto", serviceTier: "auto", wantTier: `"auto"`},
		{name: "service_tier standard_only -> default", serviceTier: "standard_only", wantTier: `"default"`},
		{name: "speed fast + auto -> priority", speed: json.RawMessage(`"fast"`), serviceTier: "auto", wantTier: `"priority"`},
		{name: "contradictory speed fast + standard_only -> error", speed: json.RawMessage(`"fast"`), serviceTier: "standard_only", wantErr: true},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			out, err := ClaudeMessagesRequestToOpenAIChat(dto.ClaudeRequest{
				Model:       "gpt-5.4",
				Speed:       tt.speed,
				ServiceTier: tt.serviceTier,
				Messages:    []dto.ClaudeMessage{{Role: "user", Content: "hi"}},
			}, nil)
			if tt.wantErr {
				require.Error(t, err)
				return
			}
			require.NoError(t, err)
			assert.Equal(t, tt.wantTier, string(out.ServiceTier))
		})
	}
}

func TestClaudeMessagesToOpenAIChat_RejectsServerTools(t *testing.T) {
	_, err := ClaudeMessagesRequestToOpenAIChat(dto.ClaudeRequest{
		Model: "gpt-5.4",
		Tools: []any{
			map[string]any{"type": "web_search_20250305", "name": "web_search"},
		},
		Messages: []dto.ClaudeMessage{{Role: "user", Content: "hi"}},
	}, nil)
	require.Error(t, err)
	assert.Contains(t, err.Error(), "web_search_20250305")

	// Custom tool type is still allowed.
	out, err := ClaudeMessagesRequestToOpenAIChat(dto.ClaudeRequest{
		Model: "gpt-5.4",
		Tools: []any{
			map[string]any{
				"type":         "custom",
				"name":         "lookup",
				"description":  "Lookup",
				"input_schema": map[string]any{"type": "object"},
			},
		},
		Messages: []dto.ClaudeMessage{{Role: "user", Content: "hi"}},
	}, nil)
	require.NoError(t, err)
	require.Len(t, out.Tools, 1)
	assert.Equal(t, "lookup", out.Tools[0].Function.Name)
}

func TestFormatClaudeResponseInfo_PreservesSpeedAndServiceTier(t *testing.T) {
	info := &ClaudeResponseInfo{Usage: &dto.Usage{}}
	ok := FormatClaudeResponseInfo(&dto.ClaudeResponse{
		Type: "message_start",
		Message: &dto.ClaudeMediaMessage{
			Id:    "msg_1",
			Model: "claude-opus-4-6",
			Usage: &dto.ClaudeUsage{
				InputTokens: 10,
				Speed:       "fast",
				ServiceTier: "priority",
			},
		},
	}, nil, info)
	require.True(t, ok)
	assert.Equal(t, "fast", info.Speed)
	assert.Equal(t, "priority", info.ServiceTier)

	ok = FormatClaudeResponseInfo(&dto.ClaudeResponse{
		Type: "message_delta",
		Usage: &dto.ClaudeUsage{
			OutputTokens: 25,
			Speed:        "standard",
		},
	}, nil, info)
	require.True(t, ok)
	assert.Equal(t, "standard", info.Speed)
	assert.Equal(t, "priority", info.ServiceTier)

	patched := BuildMessageDeltaPatchUsage(nil, info)
	require.NotNil(t, patched)
	assert.Equal(t, "standard", patched.Speed)
	assert.Equal(t, "priority", patched.ServiceTier)
}
