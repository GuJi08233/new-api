package openai

import (
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/constant"
	"github.com/QuantumNous/new-api/dto"
	relaycommon "github.com/QuantumNous/new-api/relay/common"
	relayconstant "github.com/QuantumNous/new-api/relay/constant"
	"github.com/QuantumNous/new-api/service"
	"github.com/QuantumNous/new-api/types"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"github.com/tidwall/gjson"
)

func TestConvertOpenAIResponsesRequestPreservesPersistentAndServiceTier(t *testing.T) {
	t.Run("persistent without effort never injects effort from model suffix", func(t *testing.T) {
		var req dto.OpenAIResponsesRequest
		require.NoError(t, common.UnmarshalJsonStr(`{
			"model": "gpt-5.4-high",
			"input": "hello",
			"service_tier": "priority",
			"reasoning": {
				"mode": "pro",
				"summary": "detailed",
				"generate_summary": "concise",
				"experimental": {
					"persistent": {"deadline": "24h"},
					"future_flag": true
				},
				"extra_field": "keep"
			}
		}`, &req))

		info := &relaycommon.RelayInfo{
			OriginModelName: "gpt-5.4-high",
			ChannelMeta:     &relaycommon.ChannelMeta{UpstreamModelName: "gpt-5.4-high"},
		}
		converted, err := (&Adaptor{}).ConvertOpenAIResponsesRequest(nil, info, req)
		require.NoError(t, err)

		out, err := common.Marshal(converted)
		require.NoError(t, err)
		assert.Equal(t, "gpt-5.4", gjson.GetBytes(out, "model").String())
		assert.False(t, gjson.GetBytes(out, "reasoning.effort").Exists(), "persistent request must not inject effort from suffix")
		assert.Empty(t, info.ReasoningEffort)
		assert.Equal(t, "priority", gjson.GetBytes(out, "service_tier").String())
		assert.Equal(t, "pro", gjson.GetBytes(out, "reasoning.mode").String())
		assert.Equal(t, "detailed", gjson.GetBytes(out, "reasoning.summary").String())
		assert.Equal(t, "concise", gjson.GetBytes(out, "reasoning.generate_summary").String())
		assert.Equal(t, "24h", gjson.GetBytes(out, "reasoning.experimental.persistent.deadline").String())
		assert.True(t, gjson.GetBytes(out, "reasoning.experimental.future_flag").Bool())
		assert.Equal(t, "keep", gjson.GetBytes(out, "reasoning.extra_field").String())
	})

	t.Run("persistent with explicit effort does not overwrite from suffix", func(t *testing.T) {
		var req dto.OpenAIResponsesRequest
		require.NoError(t, common.UnmarshalJsonStr(`{
			"model": "gpt-5.4-high",
			"input": "hello",
			"reasoning": {
				"effort": "low",
				"experimental": {"persistent": true}
			}
		}`, &req))

		info := &relaycommon.RelayInfo{OriginModelName: "gpt-5.4-high"}
		converted, err := (&Adaptor{}).ConvertOpenAIResponsesRequest(nil, info, req)
		require.NoError(t, err)

		out, err := common.Marshal(converted)
		require.NoError(t, err)
		assert.Equal(t, "gpt-5.4", gjson.GetBytes(out, "model").String())
		assert.Equal(t, "low", gjson.GetBytes(out, "reasoning.effort").String())
		assert.Equal(t, "low", info.ReasoningEffort)
	})

	t.Run("non-persistent suffix injects effort and keeps summary and service_tier", func(t *testing.T) {
		req := dto.OpenAIResponsesRequest{
			Model:       "gpt-5.4-high",
			Input:       json.RawMessage(`"hello"`),
			ServiceTier: "flex",
			Reasoning:   &dto.Reasoning{Summary: "detailed"},
		}
		info := &relaycommon.RelayInfo{OriginModelName: "gpt-5.4-high"}
		converted, err := (&Adaptor{}).ConvertOpenAIResponsesRequest(nil, info, req)
		require.NoError(t, err)

		out, err := common.Marshal(converted)
		require.NoError(t, err)
		assert.Equal(t, "gpt-5.4", gjson.GetBytes(out, "model").String())
		assert.Equal(t, "high", gjson.GetBytes(out, "reasoning.effort").String())
		assert.Equal(t, "detailed", gjson.GetBytes(out, "reasoning.summary").String())
		assert.Equal(t, "flex", gjson.GetBytes(out, "service_tier").String())
		assert.Equal(t, "high", info.ReasoningEffort)
	})
}

func TestOaiResponsesHandlerExtractsServiceTier(t *testing.T) {
	gin.SetMode(gin.TestMode)
	recorder := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(recorder)
	c.Request = httptest.NewRequest(http.MethodPost, "/v1/responses", nil)

	body := `{"id":"resp_1","object":"response","created_at":1710000000,"status":"completed","model":"gpt-5.4","service_tier":"priority","output":[],"usage":{"input_tokens":3,"output_tokens":4,"total_tokens":7}}`
	resp := &http.Response{
		StatusCode: http.StatusOK,
		Body:       io.NopCloser(strings.NewReader(body)),
		Header:     http.Header{"Content-Type": []string{"application/json"}},
	}
	info := &relaycommon.RelayInfo{
		RelayFormat: types.RelayFormatOpenAIResponses,
		ChannelMeta: &relaycommon.ChannelMeta{UpstreamModelName: "gpt-5.4"},
	}

	usage, apiErr := OaiResponsesHandler(c, info, resp)
	require.Nil(t, apiErr)
	require.NotNil(t, usage)
	assert.Equal(t, "priority", info.ActualServiceTier)
	assert.Equal(t, "priority", gjson.GetBytes(recorder.Body.Bytes(), "service_tier").String())
}

func TestOaiResponsesStreamHandlerExtractsLatestServiceTier(t *testing.T) {
	gin.SetMode(gin.TestMode)
	oldTimeout := constant.StreamingTimeout
	constant.StreamingTimeout = 30
	t.Cleanup(func() { constant.StreamingTimeout = oldTimeout })

	tests := []struct {
		name   string
		events []string
		want   string
	}{
		{
			name: "latest non-empty service_tier wins across lifecycle events",
			events: []string{
				`data: {"type":"response.created","response":{"id":"resp_1","status":"in_progress","service_tier":"auto"}}`,
				`data: {"type":"response.in_progress","response":{"id":"resp_1","status":"in_progress"}}`,
				`data: {"type":"response.output_text.delta","delta":"ok"}`,
				`data: {"type":"response.completed","response":{"id":"resp_1","status":"completed","service_tier":"priority","usage":{"input_tokens":2,"output_tokens":3,"total_tokens":5}}}`,
				`data: [DONE]`,
			},
			want: "priority",
		},
		{
			name: "retains earlier tier when completed omits service_tier",
			events: []string{
				`data: {"type":"response.created","response":{"id":"resp_2","status":"in_progress","service_tier":"flex"}}`,
				`data: {"type":"response.completed","response":{"id":"resp_2","status":"completed","usage":{"input_tokens":2,"output_tokens":3,"total_tokens":5}}}`,
				`data: [DONE]`,
			},
			want: "flex",
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			recorder := httptest.NewRecorder()
			c, _ := gin.CreateTestContext(recorder)
			c.Request = httptest.NewRequest(http.MethodPost, "/v1/responses", nil)
			resp := &http.Response{
				StatusCode: http.StatusOK,
				Body:       io.NopCloser(strings.NewReader(strings.Join(tt.events, "\n") + "\n")),
				Header:     http.Header{"Content-Type": []string{"text/event-stream"}},
			}
			info := &relaycommon.RelayInfo{
				IsStream:    true,
				DisablePing: true,
				RelayFormat: types.RelayFormatOpenAIResponses,
				ChannelMeta: &relaycommon.ChannelMeta{UpstreamModelName: "gpt-5.4"},
			}
			_, apiErr := OaiResponsesStreamHandler(c, info, resp)
			require.Nil(t, apiErr)
			assert.Equal(t, tt.want, info.ActualServiceTier)
		})
	}
}

func TestOpenaiHandlerExtractsAndPreservesServiceTier(t *testing.T) {
	gin.SetMode(gin.TestMode)
	service.InitTokenEncoders()

	for _, forceFormat := range []bool{false, true} {
		name := "native"
		if forceFormat {
			name = "force_format"
		}
		t.Run(name, func(t *testing.T) {
			recorder := httptest.NewRecorder()
			c, _ := gin.CreateTestContext(recorder)
			c.Request = httptest.NewRequest(http.MethodPost, "/v1/chat/completions", nil)

			body := `{"id":"chatcmpl-1","object":"chat.completion","created":1710000000,"model":"gpt-5.4","service_tier":"priority","choices":[{"index":0,"message":{"role":"assistant","content":"hi"},"finish_reason":"stop"}],"usage":{"prompt_tokens":5,"completion_tokens":2,"total_tokens":7}}`
			resp := &http.Response{
				StatusCode: http.StatusOK,
				Body:       io.NopCloser(strings.NewReader(body)),
				Header:     http.Header{"Content-Type": []string{"application/json"}},
			}
			info := &relaycommon.RelayInfo{
				RelayFormat: types.RelayFormatOpenAI,
				ChannelMeta: &relaycommon.ChannelMeta{
					UpstreamModelName: "gpt-5.4",
					ChannelSetting:    dto.ChannelSettings{ForceFormat: forceFormat},
				},
			}

			usage, apiErr := OpenaiHandler(c, info, resp)
			require.Nil(t, apiErr)
			require.NotNil(t, usage)
			assert.Equal(t, "priority", info.ActualServiceTier)
			assert.Equal(t, "priority", gjson.GetBytes(recorder.Body.Bytes(), "service_tier").String())
		})
	}
}

func TestOaiStreamHandlerExtractsAndPreservesServiceTier(t *testing.T) {
	gin.SetMode(gin.TestMode)
	service.InitTokenEncoders()
	oldTimeout := constant.StreamingTimeout
	constant.StreamingTimeout = 30
	t.Cleanup(func() { constant.StreamingTimeout = oldTimeout })

	tests := []struct {
		name              string
		forceFormat       bool
		thinkingToContent bool
	}{
		{name: "native"},
		{name: "force_format", forceFormat: true},
		{name: "thinking_to_content", thinkingToContent: true},
	}

	streamBody := strings.Join([]string{
		`data: {"id":"chatcmpl-1","object":"chat.completion.chunk","created":1710000000,"model":"gpt-5.4","service_tier":"auto","choices":[{"index":0,"delta":{"role":"assistant","reasoning_content":"plan"},"finish_reason":null}]}`,
		`data: {"id":"chatcmpl-1","object":"chat.completion.chunk","created":1710000000,"model":"gpt-5.4","choices":[{"index":0,"delta":{"content":"answer"},"finish_reason":null}]}`,
		`data: {"id":"chatcmpl-1","object":"chat.completion.chunk","created":1710000000,"model":"gpt-5.4","service_tier":"priority","choices":[{"index":0,"delta":{},"finish_reason":"stop"}],"usage":{"prompt_tokens":4,"completion_tokens":3,"total_tokens":7}}`,
		`data: [DONE]`,
		``,
	}, "\n")

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			recorder := httptest.NewRecorder()
			c, _ := gin.CreateTestContext(recorder)
			c.Request = httptest.NewRequest(http.MethodPost, "/v1/chat/completions", nil)
			resp := &http.Response{
				StatusCode: http.StatusOK,
				Body:       io.NopCloser(strings.NewReader(streamBody)),
				Header:     http.Header{"Content-Type": []string{"text/event-stream"}},
			}
			info := &relaycommon.RelayInfo{
				IsStream:           true,
				DisablePing:        true,
				RelayMode:          relayconstant.RelayModeChatCompletions,
				RelayFormat:        types.RelayFormatOpenAI,
				ShouldIncludeUsage: true,
				ThinkingContentInfo: relaycommon.ThinkingContentInfo{
					IsFirstThinkingContent: tt.thinkingToContent,
				},
				ChannelMeta: &relaycommon.ChannelMeta{
					UpstreamModelName: "gpt-5.4",
					ChannelSetting: dto.ChannelSettings{
						ForceFormat:       tt.forceFormat,
						ThinkingToContent: tt.thinkingToContent,
					},
				},
			}

			_, apiErr := OaiStreamHandler(c, info, resp)
			require.Nil(t, apiErr)
			assert.Equal(t, "priority", info.ActualServiceTier)
			got := recorder.Body.String()
			assert.Contains(t, got, `"service_tier":"auto"`)
			assert.Contains(t, got, `"service_tier":"priority"`)
			if tt.thinkingToContent {
				assert.Contains(t, got, `\u003cthink\u003e`)
				assert.Contains(t, got, `\u003c/think\u003e`)
			}
		})
	}
}

func TestConvertedResponsesAndChatHandlersExtractAndPreserveServiceTier(t *testing.T) {
	gin.SetMode(gin.TestMode)
	service.InitTokenEncoders()
	oldTimeout := constant.StreamingTimeout
	constant.StreamingTimeout = 30
	t.Cleanup(func() { constant.StreamingTimeout = oldTimeout })

	t.Run("responses to chat non-stream", func(t *testing.T) {
		body := `{"id":"resp_1","object":"response","created_at":1710000000,"status":"completed","model":"gpt-5.4","service_tier":"priority","output":[{"type":"message","id":"m1","role":"assistant","content":[{"type":"output_text","text":"hello"}]}],"usage":{"input_tokens":2,"output_tokens":3,"total_tokens":5}}`
		c, recorder, resp, info := newResponsesChatTestContext(t, body, false)
		resp.Header.Set("Content-Type", "application/json")

		_, apiErr := OaiResponsesToChatHandler(c, info, resp)
		require.Nil(t, apiErr)
		assert.Equal(t, "priority", info.ActualServiceTier)
		assert.Equal(t, "priority", gjson.GetBytes(recorder.Body.Bytes(), "service_tier").String())
	})

	t.Run("responses to chat buffered stream", func(t *testing.T) {
		body := strings.Join([]string{
			`data: {"type":"response.created","response":{"id":"resp_1","model":"gpt-5.4","service_tier":"auto"}}`,
			`data: {"type":"response.output_text.delta","delta":"hi"}`,
			`data: {"type":"response.completed","response":{"id":"resp_1","model":"gpt-5.4","status":"completed","service_tier":"priority","usage":{"input_tokens":2,"output_tokens":3,"total_tokens":5}}}`,
			`data: [DONE]`,
			``,
		}, "\n")
		c, recorder, resp, info := newResponsesChatTestContext(t, body, false)

		_, apiErr := OaiResponsesToChatBufferedStreamHandler(c, info, resp)
		require.Nil(t, apiErr)
		assert.Equal(t, "priority", info.ActualServiceTier)
		assert.Equal(t, "priority", gjson.GetBytes(recorder.Body.Bytes(), "service_tier").String())
	})

	t.Run("responses to chat stream", func(t *testing.T) {
		body := strings.Join([]string{
			`data: {"type":"response.created","response":{"id":"resp_1","model":"gpt-5.4","created_at":1710000000,"service_tier":"auto"}}`,
			`data: {"type":"response.output_text.delta","delta":"hello"}`,
			`data: {"type":"response.completed","response":{"status":"completed","service_tier":"priority","usage":{"input_tokens":2,"output_tokens":3,"total_tokens":5}}}`,
			`data: [DONE]`,
			``,
		}, "\n")
		c, recorder, resp, info := newResponsesChatTestContext(t, body, true)

		_, apiErr := OaiResponsesToChatStreamHandler(c, info, resp)
		require.Nil(t, apiErr)
		assert.Equal(t, "priority", info.ActualServiceTier)
		got := recorder.Body.String()
		assert.Contains(t, got, `"service_tier":"auto"`)
		assert.Contains(t, got, `"service_tier":"priority"`)
	})

	t.Run("chat to responses non-stream", func(t *testing.T) {
		body := `{"id":"chatcmpl-1","object":"chat.completion","created":1710000000,"model":"gpt-5.4","service_tier":"flex","choices":[{"index":0,"message":{"role":"assistant","content":"hello"},"finish_reason":"stop"}],"usage":{"prompt_tokens":2,"completion_tokens":3,"total_tokens":5}}`
		c, recorder, resp, info := newResponsesChatTestContext(t, body, false)
		c.Request = httptest.NewRequest(http.MethodPost, "/v1/responses", nil)
		resp.Header.Set("Content-Type", "application/json")

		_, apiErr := OaiChatToResponsesHandler(c, info, resp)
		require.Nil(t, apiErr)
		assert.Equal(t, "flex", info.ActualServiceTier)
		assert.Equal(t, "flex", gjson.GetBytes(recorder.Body.Bytes(), "service_tier").String())
	})

	t.Run("chat to responses stream", func(t *testing.T) {
		body := strings.Join([]string{
			`data: {"id":"chatcmpl_1","object":"chat.completion.chunk","created":1710000000,"model":"gpt-5.4","service_tier":"auto","choices":[{"index":0,"delta":{"role":"assistant"},"finish_reason":null}]}`,
			`data: {"id":"chatcmpl_1","object":"chat.completion.chunk","created":1710000000,"model":"gpt-5.4","choices":[{"index":0,"delta":{"content":"hello"},"finish_reason":null}]}`,
			`data: {"id":"chatcmpl_1","object":"chat.completion.chunk","created":1710000000,"model":"gpt-5.4","service_tier":"priority","choices":[{"index":0,"delta":{},"finish_reason":"stop"}],"usage":{"prompt_tokens":2,"completion_tokens":3,"total_tokens":5}}`,
			`data: [DONE]`,
			``,
		}, "\n")
		c, recorder, resp, info := newResponsesChatTestContext(t, body, true)
		c.Request = httptest.NewRequest(http.MethodPost, "/v1/responses", nil)

		_, apiErr := OaiChatToResponsesStreamHandler(c, info, resp)
		require.Nil(t, apiErr)
		assert.Equal(t, "priority", info.ActualServiceTier)
		got := recorder.Body.String()
		assert.Contains(t, got, `"service_tier":"auto"`)
		assert.Contains(t, got, `"service_tier":"priority"`)
	})
}
