package claude

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/QuantumNous/new-api/dto"
	relaycommon "github.com/QuantumNous/new-api/relay/common"
	"github.com/QuantumNous/new-api/setting/model_setting"
	"github.com/QuantumNous/new-api/types"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestCommonClaudeHeadersOperation_MultiLineMergeAndModelHeaders(t *testing.T) {
	gin.SetMode(gin.TestMode)
	claudeSettings := model_setting.GetClaudeSettings()
	origHeaders := claudeSettings.HeadersSettings
	origPassThrough := model_setting.GetGlobalSettings().PassThroughRequestEnabled
	t.Cleanup(func() {
		claudeSettings.HeadersSettings = origHeaders
		model_setting.GetGlobalSettings().PassThroughRequestEnabled = origPassThrough
	})

	model_setting.GetGlobalSettings().PassThroughRequestEnabled = false
	claudeSettings.HeadersSettings = map[string]map[string][]string{
		"alias-claude": {
			"anthropic-beta": {"origin-beta-1"},
		},
		"claude-opus-4-6": {
			"anthropic-beta": {"upstream-beta-1", "origin-beta-1"},
		},
	}

	c, _ := gin.CreateTestContext(httptest.NewRecorder())
	req := httptest.NewRequest(http.MethodPost, "/v1/messages", nil)
	req.Header.Add("anthropic-beta", "prompt-caching-2024-07-31, interleaved-thinking-2025-05-14")
	req.Header.Add("anthropic-beta", "interleaved-thinking-2025-05-14, extended-cache-ttl-2025-04-11")
	c.Request = req

	outHeaders := make(http.Header)
	info := &relaycommon.RelayInfo{
		OriginModelName: "alias-claude",
		ChannelMeta: &relaycommon.ChannelMeta{
			UpstreamModelName: "claude-opus-4-6",
		},
	}

	CommonClaudeHeadersOperation(c, &outHeaders, info)

	got := outHeaders.Get("anthropic-beta")
	assert.Equal(t, "prompt-caching-2024-07-31,interleaved-thinking-2025-05-14,extended-cache-ttl-2025-04-11,origin-beta-1,upstream-beta-1", got)
}

func TestCommonClaudeHeadersOperation_FastModeBetaLinkage(t *testing.T) {
	gin.SetMode(gin.TestMode)
	origPassThrough := model_setting.GetGlobalSettings().PassThroughRequestEnabled
	t.Cleanup(func() {
		model_setting.GetGlobalSettings().PassThroughRequestEnabled = origPassThrough
	})

	tests := []struct {
		name              string
		globalPassThrough bool
		channelPass       bool
		allowSpeed        bool
		defaultSpeed      string
		requestedSpeed    string
		clientBetas       []string
		wantBeta          string
	}{
		{
			name:           "fast requested injects default fast-mode beta",
			allowSpeed:     true,
			requestedSpeed: "fast",
			clientBetas:    []string{"prompt-caching-2024-07-31"},
			wantBeta:       "prompt-caching-2024-07-31,fast-mode-2026-02-01",
		},
		{
			name:           "fast requested preserves existing custom fast-mode beta without duplicating",
			allowSpeed:     true,
			requestedSpeed: "fast",
			clientBetas:    []string{"prompt-caching-2024-07-31", "fast-mode-2026-03-01"},
			wantBeta:       "prompt-caching-2024-07-31,fast-mode-2026-03-01",
		},
		{
			name:           "disallowed speed strips client fast-mode beta",
			allowSpeed:     false,
			defaultSpeed:   "",
			requestedSpeed: "",
			clientBetas:    []string{"prompt-caching-2024-07-31", "fast-mode-2026-02-01"},
			wantBeta:       "prompt-caching-2024-07-31",
		},
		{
			name:           "disallowed speed removes header completely if only fast-mode token",
			allowSpeed:     false,
			defaultSpeed:   "",
			requestedSpeed: "",
			clientBetas:    []string{"fast-mode-2026-02-01"},
			wantBeta:       "",
		},
		{
			name:           "channel passthrough preserves client fast-mode beta even when allow_speed is false",
			channelPass:    true,
			allowSpeed:     false,
			requestedSpeed: "",
			clientBetas:    []string{"prompt-caching-2024-07-31", "fast-mode-2026-02-01"},
			wantBeta:       "prompt-caching-2024-07-31,fast-mode-2026-02-01",
		},
		{
			name:              "global passthrough preserves client fast-mode beta",
			globalPassThrough: true,
			allowSpeed:        false,
			requestedSpeed:    "",
			clientBetas:       []string{"fast-mode-2026-02-01"},
			wantBeta:          "fast-mode-2026-02-01",
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			model_setting.GetGlobalSettings().PassThroughRequestEnabled = tt.globalPassThrough
			c, _ := gin.CreateTestContext(httptest.NewRecorder())
			req := httptest.NewRequest(http.MethodPost, "/v1/messages", nil)
			for _, b := range tt.clientBetas {
				req.Header.Add("anthropic-beta", b)
			}
			c.Request = req

			outHeaders := make(http.Header)
			info := &relaycommon.RelayInfo{
				OriginModelName: "claude-opus-4-6",
				RequestedSpeed:  tt.requestedSpeed,
				ChannelMeta: &relaycommon.ChannelMeta{
					UpstreamModelName: "claude-opus-4-6",
					ChannelSetting: dto.ChannelSettings{
						PassThroughBodyEnabled: tt.channelPass,
					},
					ChannelOtherSettings: dto.ChannelOtherSettings{
						AllowSpeed:   tt.allowSpeed,
						DefaultSpeed: tt.defaultSpeed,
					},
				},
			}

			CommonClaudeHeadersOperation(c, &outHeaders, info)
			assert.Equal(t, tt.wantBeta, outHeaders.Get("anthropic-beta"))
		})
	}
}

func TestHandleStreamResponseData_ExtractsActualSpeedAndServiceTier(t *testing.T) {
	gin.SetMode(gin.TestMode)
	for _, passThrough := range []bool{false, true} {
		name := "standard"
		if passThrough {
			name = "passthrough"
		}
		t.Run(name, func(t *testing.T) {
			recorder := httptest.NewRecorder()
			c, _ := gin.CreateTestContext(recorder)
			c.Request = httptest.NewRequest(http.MethodPost, "/v1/messages", nil)

			info := &relaycommon.RelayInfo{
				RelayFormat: types.RelayFormatClaude,
				IsStream:    true,
				ChannelMeta: &relaycommon.ChannelMeta{
					UpstreamModelName: "claude-opus-4-6",
					ChannelSetting: dto.ChannelSettings{
						PassThroughBodyEnabled: passThrough,
					},
				},
			}
			claudeInfo := &ClaudeResponseInfo{
				ResponseText: strings.Builder{},
				Usage:        &dto.Usage{},
			}

			msgStart := `{"type":"message_start","message":{"id":"msg_1","model":"claude-opus-4-6","usage":{"input_tokens":10,"output_tokens":1,"speed":"fast","service_tier":"priority"}}}`
			require.Nil(t, HandleStreamResponseData(c, info, claudeInfo, msgStart))
			assert.Equal(t, "fast", info.ActualSpeed)
			assert.Equal(t, "priority", info.ActualServiceTier)
			assert.Equal(t, "fast", claudeInfo.Speed)
			assert.Equal(t, "priority", claudeInfo.ServiceTier)

			// Latest non-empty wins on message_delta; omitted field preserves previous value.
			msgDelta := `{"type":"message_delta","delta":{"stop_reason":"end_turn"},"usage":{"output_tokens":20,"speed":"standard"}}`
			require.Nil(t, HandleStreamResponseData(c, info, claudeInfo, msgDelta))
			assert.Equal(t, "standard", info.ActualSpeed)
			assert.Equal(t, "priority", info.ActualServiceTier)
			assert.Equal(t, "standard", claudeInfo.Speed)
			assert.Equal(t, "priority", claudeInfo.ServiceTier)
		})
	}
}

func TestHandleClaudeResponseData_ExtractsActualSpeedAndServiceTier(t *testing.T) {
	gin.SetMode(gin.TestMode)
	for _, passThrough := range []bool{false, true} {
		name := "standard"
		if passThrough {
			name = "passthrough"
		}
		t.Run(name, func(t *testing.T) {
			recorder := httptest.NewRecorder()
			c, _ := gin.CreateTestContext(recorder)
			c.Request = httptest.NewRequest(http.MethodPost, "/v1/messages", nil)

			info := &relaycommon.RelayInfo{
				RelayFormat: types.RelayFormatClaude,
				ChannelMeta: &relaycommon.ChannelMeta{
					UpstreamModelName: "claude-opus-4-6",
					ChannelSetting: dto.ChannelSettings{
						PassThroughBodyEnabled: passThrough,
					},
				},
			}
			claudeInfo := &ClaudeResponseInfo{
				Usage: &dto.Usage{},
			}
			httpResp := &http.Response{
				StatusCode: http.StatusOK,
				Header:     http.Header{"Content-Type": []string{"application/json"}},
			}
			payload := []byte(`{"id":"msg_1","type":"message","role":"assistant","model":"claude-opus-4-6","content":[{"type":"text","text":"ok"}],"stop_reason":"end_turn","usage":{"input_tokens":12,"output_tokens":8,"speed":"fast","service_tier":"standard"}}`)

			require.Nil(t, HandleClaudeResponseData(c, info, claudeInfo, httpResp, payload))
			assert.Equal(t, "fast", info.ActualSpeed)
			assert.Equal(t, "standard", info.ActualServiceTier)
			assert.Equal(t, "fast", claudeInfo.Speed)
			assert.Equal(t, "standard", claudeInfo.ServiceTier)
		})
	}
}
