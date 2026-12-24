package relay

import (
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/constant"
	"github.com/QuantumNous/new-api/dto"
	"github.com/QuantumNous/new-api/pkg/jsplugin"
	relaycommon "github.com/QuantumNous/new-api/relay/common"
	relayconstant "github.com/QuantumNous/new-api/relay/constant"
	"github.com/QuantumNous/new-api/relay/requestplugin"
	"github.com/QuantumNous/new-api/service"
	"github.com/QuantumNous/new-api/setting/billing_setting"
	"github.com/QuantumNous/new-api/setting/request_plugin_setting"
	"github.com/QuantumNous/new-api/types"

	"github.com/gorilla/websocket"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"github.com/tidwall/gjson"
)

func newMockClientWSPair(t *testing.T) (serverConn *websocket.Conn, clientConn *websocket.Conn) {
	t.Helper()
	var upgrader = websocket.Upgrader{CheckOrigin: func(*http.Request) bool { return true }}
	serverReady := make(chan *websocket.Conn, 1)
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		conn, err := upgrader.Upgrade(w, r, nil)
		if err != nil {
			return
		}
		serverReady <- conn
	}))
	t.Cleanup(srv.Close)

	wsURL := "ws" + strings.TrimPrefix(srv.URL, "http")
	cConn, resp, err := websocket.DefaultDialer.Dial(wsURL, nil)
	require.NoError(t, err)
	if resp != nil && resp.Body != nil {
		_ = resp.Body.Close()
	}
	sConn := <-serverReady
	t.Cleanup(func() {
		_ = cConn.Close()
		_ = sConn.Close()
	})
	return sConn, cConn
}

func readClientWSMessages(t *testing.T, conn *websocket.Conn, count int) []string {
	t.Helper()
	msgs := make([]string, 0, count)
	for i := 0; i < count; i++ {
		require.NoError(t, conn.SetReadDeadline(time.Now().Add(5*time.Second)))
		_, payload, err := conn.ReadMessage()
		require.NoError(t, err)
		msgs = append(msgs, string(payload))
	}
	return msgs
}

func TestChannelSupportsNativeResponsesWS(t *testing.T) {
	cases := []struct {
		name string
		info *relaycommon.RelayInfo
		want bool
	}{
		{
			name: "openai supported",
			info: &relaycommon.RelayInfo{ChannelMeta: &relaycommon.ChannelMeta{ChannelType: constant.ChannelTypeOpenAI}},
			want: true,
		},
		{
			name: "codex supported",
			info: &relaycommon.RelayInfo{ChannelMeta: &relaycommon.ChannelMeta{ChannelType: constant.ChannelTypeCodex}},
			want: true,
		},
		{
			name: "azure supported",
			info: &relaycommon.RelayInfo{ChannelMeta: &relaycommon.ChannelMeta{ChannelType: constant.ChannelTypeAzure}},
			want: true,
		},
		{
			name: "oa2 with codex enabled",
			info: &relaycommon.RelayInfo{ChannelMeta: &relaycommon.ChannelMeta{
				ChannelType:          constant.ChannelTypeOA2,
				ChannelOtherSettings: dto.ChannelOtherSettings{OA2CodexEnabled: true},
			}},
			want: true,
		},
		{
			name: "oa2 with claude only not supported",
			info: &relaycommon.RelayInfo{ChannelMeta: &relaycommon.ChannelMeta{
				ChannelType:          constant.ChannelTypeOA2,
				ChannelOtherSettings: dto.ChannelOtherSettings{OA2ClaudeEnabled: true},
			}},
			want: false,
		},
		{
			name: "advanced custom ConverterNone supported",
			info: &relaycommon.RelayInfo{
				OriginModelName: "gpt-5",
				RequestURLPath:  "/v1/responses",
				ChannelMeta: &relaycommon.ChannelMeta{
					ChannelType: constant.ChannelTypeAdvancedCustom,
					ChannelOtherSettings: dto.ChannelOtherSettings{
						AdvancedCustom: &dto.AdvancedCustomConfig{
							Routes: []dto.AdvancedCustomRoute{
								{IncomingPath: "/v1/responses", UpstreamPath: "/v1/responses", Converter: "none"},
							},
						},
					},
				},
			},
			want: true,
		},
		{
			name: "advanced custom with converter not supported",
			info: &relaycommon.RelayInfo{
				OriginModelName: "gpt-5",
				RequestURLPath:  "/v1/responses",
				ChannelMeta: &relaycommon.ChannelMeta{
					ChannelType: constant.ChannelTypeAdvancedCustom,
					ChannelOtherSettings: dto.ChannelOtherSettings{
						AdvancedCustom: &dto.AdvancedCustomConfig{
							Routes: []dto.AdvancedCustomRoute{
								{IncomingPath: "/v1/responses", UpstreamPath: "/v1/chat/completions", Converter: "openai_responses_to_openai_chat_completions"},
							},
						},
					},
				},
			},
			want: false,
		},
		{
			name: "anthropic not supported",
			info: &relaycommon.RelayInfo{ChannelMeta: &relaycommon.ChannelMeta{ChannelType: constant.ChannelTypeAnthropic}},
			want: false,
		},
		{
			name: "gemini not supported",
			info: &relaycommon.RelayInfo{ChannelMeta: &relaycommon.ChannelMeta{ChannelType: constant.ChannelTypeGemini}},
			want: false,
		},
		{
			name: "mistral not supported",
			info: &relaycommon.RelayInfo{ChannelMeta: &relaycommon.ChannelMeta{ChannelType: constant.ChannelTypeMistral}},
			want: false,
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			assert.Equal(t, tc.want, ChannelSupportsNativeResponsesWS(tc.info))
		})
	}
}

func TestShouldAutoDegradeWSDialError(t *testing.T) {
	cases := []struct {
		name   string
		status int
		err    error
		want   bool
	}{
		{name: "400 degrades", status: http.StatusBadRequest, err: websocket.ErrBadHandshake, want: true},
		{name: "404 degrades", status: http.StatusNotFound, err: websocket.ErrBadHandshake, want: true},
		{name: "405 degrades", status: http.StatusMethodNotAllowed, err: websocket.ErrBadHandshake, want: true},
		{name: "426 degrades", status: http.StatusUpgradeRequired, err: websocket.ErrBadHandshake, want: true},
		{name: "501 degrades", status: http.StatusNotImplemented, err: websocket.ErrBadHandshake, want: true},
		{name: "401 does not degrade", status: http.StatusUnauthorized, err: websocket.ErrBadHandshake, want: false},
		{name: "403 does not degrade", status: http.StatusForbidden, err: websocket.ErrBadHandshake, want: false},
		{name: "429 does not degrade", status: http.StatusTooManyRequests, err: websocket.ErrBadHandshake, want: false},
		{name: "500 does not degrade", status: http.StatusInternalServerError, err: websocket.ErrBadHandshake, want: false},
		{name: "502 does not degrade", status: http.StatusBadGateway, err: websocket.ErrBadHandshake, want: false},
		{name: "network error nil resp does not degrade", status: 0, err: io.EOF, want: false},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			var resp *http.Response
			if tc.status != 0 {
				resp = &http.Response{StatusCode: tc.status}
			}
			assert.Equal(t, tc.want, ShouldAutoDegradeWSDialError(resp, tc.err))
		})
	}
}

func TestResponsesWSNativeMultiTurnPersistentSpeedAndBilling(t *testing.T) {
	ResetChannelWSAutoDegradedForTest()
	restoreSpeed := billing_setting.SetSpeedTierRatioForTest(map[string]float64{
		"openai:priority": 2.0,
	})
	t.Cleanup(restoreSpeed)
	f := setupReasoningSpeedFixture(t)

	var upgrader = websocket.Upgrader{CheckOrigin: func(*http.Request) bool { return true }}
	var dialCount atomic.Int32
	var receivedMu sync.Mutex
	var receivedFrames [][]byte

	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		require.Equal(t, "/backend-api/codex/responses", r.URL.Path)
		require.Contains(t, r.Header.Get("OpenAI-Beta"), "responses_websockets=")
		conn, err := upgrader.Upgrade(w, r, nil)
		if err != nil {
			return
		}
		defer conn.Close()
		dialCount.Add(1)

		for {
			_, frame, err := conn.ReadMessage()
			if err != nil {
				return
			}
			receivedMu.Lock()
			receivedFrames = append(receivedFrames, append([]byte(nil), frame...))
			turnNum := len(receivedFrames)
			receivedMu.Unlock()

			if turnNum == 1 {
				// Turn 1: priority tier honoured (2x), tool call + unknown event field preserved.
				events := []string{
					`{"type":"response.created","custom_ext_field":"keep_me","response":{"id":"resp_ws_1","status":"in_progress","model":"gpt-6.3-astra","service_tier":"priority"}}`,
					`{"type":"response.output_item.done","output_index":0,"item":{"type":"function_call","id":"fc_1","call_id":"call_clock","name":"ping","arguments":"{}"}}`,
					`{"type":"response.output_text.delta","output_index":1,"content_index":0,"item_id":"msg_1","delta":"working","future_delta_meta":42}`,
					`{"type":"response.completed","response":{"id":"resp_ws_1","status":"completed","model":"gpt-6.3-astra","service_tier":"priority","output":[{"type":"function_call","id":"fc_1","call_id":"call_clock","name":"ping","arguments":"{}"},{"type":"message","id":"msg_1","role":"assistant","content":[{"type":"output_text","text":"working"}]}],"usage":{"input_tokens":1000,"output_tokens":500,"total_tokens":1500}}}`,
				}
				for _, ev := range events {
					require.NoError(t, conn.WriteMessage(websocket.TextMessage, []byte(ev)))
				}
			} else {
				// Turn 2: upstream downgrades priority -> default (1x billing).
				events := []string{
					`{"type":"response.created","response":{"id":"resp_ws_2","status":"in_progress","model":"gpt-6.3-astra","service_tier":"default"}}`,
					`{"type":"response.output_text.delta","output_index":0,"content_index":0,"item_id":"msg_2","delta":"done"}`,
					`{"type":"response.completed","response":{"id":"resp_ws_2","status":"completed","model":"gpt-6.3-astra","service_tier":"default","output":[{"type":"message","id":"msg_2","role":"assistant","content":[{"type":"output_text","text":"done"}]}],"usage":{"input_tokens":1000,"output_tokens":500,"total_tokens":1500}}}`,
				}
				for _, ev := range events {
					require.NoError(t, conn.WriteMessage(websocket.TextMessage, []byte(ev)))
				}
			}
		}
	}))
	t.Cleanup(upstream.Close)

	serverWS, clientWS := newMockClientWSPair(t)
	clientWriter := NewResponsesWSWriter(serverWS, 5*time.Second)
	upstreamPool := NewResponsesWSUpstreamPool()
	t.Cleanup(upstreamPool.Close)

	codexKey := `{"access_token":"tok_ws","account_id":"acc_ws"}`
	connStart := time.Now()

	// --- Turn 1: Persistent + clock tool + priority service_tier ---
	turn1Body := []byte(`{
		"model":"gpt-6.3-astra",
		"input":"run persistent task",
		"service_tier":"priority",
		"reasoning":{
			"summary":"detailed",
			"experimental":{
				"persistent":{"deadline":"24h"},
				"future_flag":{"enabled":true}
			}
		},
		"tools":[
			{"type":"clock","timezone":"UTC"},
			{"type":"function","name":"ping","parameters":{"type":"object"}}
		]
	}`)
	var req1 dto.OpenAIResponsesRequest
	require.NoError(t, common.Unmarshal(turn1Body, &req1))

	c1, _ := newE2ERelayContext(
		t, f, "/v1/responses", turn1Body, nil,
		constant.ChannelTypeCodex, upstream.URL, codexKey,
		dto.ChannelSettings{},
		dto.ChannelOtherSettings{AllowServiceTier: true},
		"gpt-6.3-astra", nil, nil,
	)
	bridge1 := NewResponsesWSSSEBridgeWriter(clientWriter)
	c1.Writer = bridge1

	info1, err := relaycommon.GenRelayInfo(c1, types.RelayFormatOpenAIResponses, &req1, serverWS)
	require.NoError(t, err)
	info1.RelayMode = relayconstant.RelayModeResponses
	info1.PriceData = basePriceData()
	info1.WsTurnIndex = 1
	info1.WsConnId = "ws_test_conn"

	quotaBefore1 := f.userQuota(t)
	res1 := RelayResponsesWSTurnAttempt(c1, info1, ResponsesWSTurnAttemptInput{
		ClientWriter:  clientWriter,
		BridgeWriter:  bridge1,
		UpstreamPool:  upstreamPool,
		DialTimeout:   5 * time.Second,
		MaxFrameBytes: 4 << 20,
		ReadTimeout:   5 * time.Second,
	})
	require.Nil(t, res1.APIError)
	assert.Equal(t, "resp_ws_1", res1.ResponseID)
	assert.Equal(t, ResponsesWSTransportNative, info1.Transport)

	info1.WsConnDurationMs = time.Since(connStart).Milliseconds()
	service.PostTextConsumeQuota(c1, info1, res1.Usage, nil)
	quotaDelta1 := quotaBefore1 - f.userQuota(t)

	msgs1 := readClientWSMessages(t, clientWS, 4)
	assert.Equal(t, "keep_me", gjson.Get(msgs1[0], "custom_ext_field").String())
	assert.Equal(t, int64(42), gjson.Get(msgs1[2], "future_delta_meta").Int())
	assert.Equal(t, "response.completed", gjson.Get(msgs1[3], "type").String())

	// Verify outbound frame 1 preserved Persistent, unknown experimental, clock tool, no effort, no stream.
	receivedMu.Lock()
	require.Len(t, receivedFrames, 1)
	sent1 := receivedFrames[0]
	receivedMu.Unlock()
	assert.Equal(t, "response.create", gjson.GetBytes(sent1, "type").String())
	assert.False(t, gjson.GetBytes(sent1, "stream").Exists())
	assert.Equal(t, "24h", gjson.GetBytes(sent1, "reasoning.experimental.persistent.deadline").String())
	assert.True(t, gjson.GetBytes(sent1, "reasoning.experimental.future_flag.enabled").Bool())
	assert.False(t, gjson.GetBytes(sent1, "reasoning.effort").Exists())
	assert.Equal(t, "clock", gjson.GetBytes(sent1, "tools.0.type").String())
	assert.Equal(t, "priority", gjson.GetBytes(sent1, "service_tier").String())

	log1 := f.lastLog(t)
	var other1 map[string]any
	require.NoError(t, common.Unmarshal([]byte(log1.Other), &other1))
	assert.Equal(t, "ws", other1["transport"])
	assert.Equal(t, float64(1), other1["ws_turn_index"])
	assert.Equal(t, "ws_test_conn", other1["ws_conn_id"])
	assert.Contains(t, other1, "ws_conn_duration_ms")
	assert.Equal(t, true, other1["reasoning_persistent"])
	assert.Equal(t, "24h", other1["reasoning_persistent_deadline"])
	assert.Equal(t, "priority", other1["requested_service_tier"])
	assert.Equal(t, "priority", other1["actual_service_tier"])
	assert.Equal(t, float64(2), other1["speed_tier_ratio"])
	assert.NotContains(t, log1.Other, "run persistent task", "request body must never be logged")

	// --- Turn 2: previous_response_id + function_call_output, reuses SAME upstream WS, downgraded to default (1x) ---
	turn2Body := []byte(`{
		"model":"gpt-6.3-astra",
		"previous_response_id":"resp_ws_1",
		"service_tier":"priority",
		"input":[{"type":"function_call_output","call_id":"call_clock","output":"pong"}]
	}`)
	var req2 dto.OpenAIResponsesRequest
	require.NoError(t, common.Unmarshal(turn2Body, &req2))

	c2, _ := newE2ERelayContext(
		t, f, "/v1/responses", turn2Body, nil,
		constant.ChannelTypeCodex, upstream.URL, codexKey,
		dto.ChannelSettings{},
		dto.ChannelOtherSettings{AllowServiceTier: true},
		"gpt-6.3-astra", nil, nil,
	)
	bridge2 := NewResponsesWSSSEBridgeWriter(clientWriter)
	c2.Writer = bridge2

	info2, err := relaycommon.GenRelayInfo(c2, types.RelayFormatOpenAIResponses, &req2, serverWS)
	require.NoError(t, err)
	info2.RelayMode = relayconstant.RelayModeResponses
	info2.PriceData = basePriceData()
	info2.WsTurnIndex = 2
	info2.WsConnId = "ws_test_conn"

	quotaBefore2 := f.userQuota(t)
	res2 := RelayResponsesWSTurnAttempt(c2, info2, ResponsesWSTurnAttemptInput{
		ClientWriter:  clientWriter,
		BridgeWriter:  bridge2,
		UpstreamPool:  upstreamPool,
		DialTimeout:   5 * time.Second,
		MaxFrameBytes: 4 << 20,
		ReadTimeout:   5 * time.Second,
	})
	require.Nil(t, res2.APIError)
	assert.Equal(t, "resp_ws_2", res2.ResponseID)
	assert.Equal(t, int32(1), dialCount.Load(), "multi-turn on same channel must reuse 1 upstream WS connection")

	info2.WsConnDurationMs = time.Since(connStart).Milliseconds()
	service.PostTextConsumeQuota(c2, info2, res2.Usage, nil)
	quotaDelta2 := quotaBefore2 - f.userQuota(t)

	// Priority (2x) must charge exactly 2x of default (1x) for identical token usage.
	assert.Equal(t, quotaDelta2*2, quotaDelta1, "priority speed_tier must charge 2x default")

	msgs2 := readClientWSMessages(t, clientWS, 3)
	assert.Equal(t, "resp_ws_2", gjson.Get(msgs2[2], "response.id").String())

	receivedMu.Lock()
	require.Len(t, receivedFrames, 2)
	sent2 := receivedFrames[1]
	receivedMu.Unlock()
	assert.Equal(t, "resp_ws_1", gjson.GetBytes(sent2, "previous_response_id").String())
	assert.Equal(t, "function_call_output", gjson.GetBytes(sent2, "input.0.type").String())

	log2 := f.lastLog(t)
	var other2 map[string]any
	require.NoError(t, common.Unmarshal([]byte(log2.Other), &other2))
	assert.Equal(t, "ws", other2["transport"])
	assert.Equal(t, float64(2), other2["ws_turn_index"])
	assert.Equal(t, "default", other2["actual_service_tier"])
	assert.NotContains(t, other2, "speed_tier_ratio")
}

func TestResponsesWSAutoAndHTTPFallbackDegradation(t *testing.T) {
	ResetChannelWSAutoDegradedForTest()
	f := setupReasoningSpeedFixture(t)

	var wsHandshakeAttempts atomic.Int32
	var httpPostCount atomic.Int32
	var lastHTTPBody []byte
	var mu sync.Mutex

	// Mock upstream rejects WS upgrade with 426 Upgrade Required and serves HTTP SSE on POST.
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if strings.EqualFold(r.Header.Get("Upgrade"), "websocket") {
			wsHandshakeAttempts.Add(1)
			w.WriteHeader(http.StatusUpgradeRequired)
			_, _ = io.WriteString(w, `{"error":{"message":"websocket not supported","type":"invalid_request_error"}}`)
			return
		}
		body, err := io.ReadAll(r.Body)
		require.NoError(t, err)
		mu.Lock()
		lastHTTPBody = body
		mu.Unlock()
		httpPostCount.Add(1)

		w.Header().Set("Content-Type", "text/event-stream")
		w.WriteHeader(http.StatusOK)
		sse := strings.Join([]string{
			`event: response.created`,
			`data: {"type":"response.created","response":{"id":"resp_fb_1","status":"in_progress","model":"gpt-5"}}`,
			``,
			`event: response.output_text.delta`,
			`data: {"type":"response.output_text.delta","output_index":0,"content_index":0,"item_id":"m1","delta":"fallback hello"}`,
			``,
			`event: response.completed`,
			`data: {"type":"response.completed","response":{"id":"resp_fb_1","status":"completed","model":"gpt-5","output":[{"type":"message","id":"m1","role":"assistant","content":[{"type":"output_text","text":"fallback hello"}]}],"usage":{"input_tokens":50,"output_tokens":20,"total_tokens":70}}}`,
			``,
			`data: [DONE]`,
			``,
		}, "\n")
		_, _ = io.WriteString(w, sse)
	}))
	t.Cleanup(upstream.Close)

	serverWS, clientWS := newMockClientWSPair(t)
	clientWriter := NewResponsesWSWriter(serverWS, 5*time.Second)
	upstreamPool := NewResponsesWSUpstreamPool()
	t.Cleanup(upstreamPool.Close)

	// Turn 1 in "auto" mode: tries WS dial once -> gets 426 -> auto-degrades to HTTP/SSE.
	turnBody := []byte(`{"model":"gpt-5","input":"hi fallback"}`)
	var req dto.OpenAIResponsesRequest
	require.NoError(t, common.Unmarshal(turnBody, &req))

	c1, _ := newE2ERelayContext(
		t, f, "/v1/responses", turnBody, nil,
		constant.ChannelTypeOpenAI, upstream.URL, "sk-test",
		dto.ChannelSettings{},
		dto.ChannelOtherSettings{ResponsesWebSocketMode: dto.ResponsesWSModeAuto},
		"gpt-5", nil, nil,
	)
	bridge1 := NewResponsesWSSSEBridgeWriter(clientWriter)
	c1.Writer = bridge1
	info1, err := relaycommon.GenRelayInfo(c1, types.RelayFormatOpenAIResponses, &req, serverWS)
	require.NoError(t, err)
	info1.RelayMode = relayconstant.RelayModeResponses
	info1.PriceData = basePriceData()
	info1.WsTurnIndex = 1
	info1.WsConnId = "ws_fb_conn"

	res1 := RelayResponsesWSTurnAttempt(c1, info1, ResponsesWSTurnAttemptInput{
		ClientWriter:  clientWriter,
		BridgeWriter:  bridge1,
		UpstreamPool:  upstreamPool,
		DialTimeout:   5 * time.Second,
		MaxFrameBytes: 4 << 20,
		ReadTimeout:   5 * time.Second,
	})
	require.Nil(t, res1.APIError)
	assert.Equal(t, ResponsesWSTransportHTTPFallback, info1.Transport)
	assert.Equal(t, "resp_fb_1", res1.ResponseID)
	assert.Equal(t, int32(1), wsHandshakeAttempts.Load())
	assert.Equal(t, int32(1), httpPostCount.Load())

	mu.Lock()
	assert.True(t, gjson.GetBytes(lastHTTPBody, "stream").Bool(), "HTTP fallback must force stream=true")
	mu.Unlock()

	msgs1 := readClientWSMessages(t, clientWS, 3)
	assert.Equal(t, "fallback hello", gjson.Get(msgs1[1], "delta").String())
	assert.Equal(t, "response.completed", gjson.Get(msgs1[2], "type").String())

	service.PostTextConsumeQuota(c1, info1, res1.Usage, nil)
	log1 := f.lastLog(t)
	var other1 map[string]any
	require.NoError(t, common.Unmarshal([]byte(log1.Other), &other1))
	assert.Equal(t, "ws_http_fallback", other1["transport"])

	// Turn 2 on same channel: negative cache skips WS dial and goes straight to HTTP/SSE.
	c2, _ := newE2ERelayContext(
		t, f, "/v1/responses", turnBody, nil,
		constant.ChannelTypeOpenAI, upstream.URL, "sk-test",
		dto.ChannelSettings{},
		dto.ChannelOtherSettings{ResponsesWebSocketMode: dto.ResponsesWSModeAuto},
		"gpt-5", nil, nil,
	)
	bridge2 := NewResponsesWSSSEBridgeWriter(clientWriter)
	c2.Writer = bridge2
	info2, err := relaycommon.GenRelayInfo(c2, types.RelayFormatOpenAIResponses, &req, serverWS)
	require.NoError(t, err)
	info2.RelayMode = relayconstant.RelayModeResponses
	info2.PriceData = basePriceData()
	res2 := RelayResponsesWSTurnAttempt(c2, info2, ResponsesWSTurnAttemptInput{
		ClientWriter:  clientWriter,
		BridgeWriter:  bridge2,
		UpstreamPool:  upstreamPool,
		DialTimeout:   5 * time.Second,
		MaxFrameBytes: 4 << 20,
		ReadTimeout:   5 * time.Second,
	})
	require.Nil(t, res2.APIError)
	assert.Equal(t, int32(1), wsHandshakeAttempts.Load(), "cached degraded channel must skip WS dial")
	assert.Equal(t, int32(2), httpPostCount.Load())
	_ = readClientWSMessages(t, clientWS, 3)

	// Subtest: generate=false and response.append rejected with 400 unsupported_websocket_event on HTTP fallback.
	t.Run("generate false rejected on http_fallback", func(t *testing.T) {
		c3, _ := newE2ERelayContext(
			t, f, "/v1/responses", turnBody, nil,
			constant.ChannelTypeOpenAI, upstream.URL, "sk-test",
			dto.ChannelSettings{},
			dto.ChannelOtherSettings{ResponsesWebSocketMode: dto.ResponsesWSModeHTTPFallback},
			"gpt-5", nil, nil,
		)
		bridge3 := NewResponsesWSSSEBridgeWriter(clientWriter)
		c3.Writer = bridge3
		info3, err := relaycommon.GenRelayInfo(c3, types.RelayFormatOpenAIResponses, &req, serverWS)
		require.NoError(t, err)
		info3.RelayMode = relayconstant.RelayModeResponses
		res3 := RelayResponsesWSTurnAttempt(c3, info3, ResponsesWSTurnAttemptInput{
			ClientWriter:    clientWriter,
			BridgeWriter:    bridge3,
			UpstreamPool:    NewResponsesWSUpstreamPool(),
			DialTimeout:     5 * time.Second,
			MaxFrameBytes:   4 << 20,
			ReadTimeout:     5 * time.Second,
			IsGenerateFalse: true,
		})
		require.NotNil(t, res3.APIError)
		assert.Equal(t, http.StatusBadRequest, res3.APIError.StatusCode)
		assert.Equal(t, types.ErrorCode("unsupported_websocket_event"), res3.APIError.GetErrorCode())
	})

	t.Run("response.append rejected on http_fallback", func(t *testing.T) {
		c4, _ := newE2ERelayContext(
			t, f, "/v1/responses", turnBody, nil,
			constant.ChannelTypeOpenAI, upstream.URL, "sk-test",
			dto.ChannelSettings{},
			dto.ChannelOtherSettings{ResponsesWebSocketMode: dto.ResponsesWSModeHTTPFallback},
			"gpt-5", nil, nil,
		)
		bridge4 := NewResponsesWSSSEBridgeWriter(clientWriter)
		c4.Writer = bridge4
		info4, err := relaycommon.GenRelayInfo(c4, types.RelayFormatOpenAIResponses, &req, serverWS)
		require.NoError(t, err)
		info4.RelayMode = relayconstant.RelayModeResponses
		res4 := RelayResponsesWSTurnAttempt(c4, info4, ResponsesWSTurnAttemptInput{
			ClientWriter:   clientWriter,
			BridgeWriter:   bridge4,
			UpstreamPool:   NewResponsesWSUpstreamPool(),
			DialTimeout:    5 * time.Second,
			MaxFrameBytes:  4 << 20,
			ReadTimeout:    5 * time.Second,
			IsAppendEvent:  true,
			RawAppendFrame: []byte(`{"type":"response.append","input":[]}`),
		})
		require.NotNil(t, res4.APIError)
		assert.Equal(t, http.StatusBadRequest, res4.APIError.StatusCode)
		assert.Equal(t, types.ErrorCode("unsupported_websocket_event"), res4.APIError.GetErrorCode())
	})
}

func TestResponsesWSRequestPluginsIntegration(t *testing.T) {
	ResetChannelWSAutoDegradedForTest()
	service.InitTokenEncoders()
	setupOfficialPluginEnv(t)

	// 1. Outbound plugin attempting to mutate billing fields (service_tier / reasoning.experimental)
	// must be blocked by the host billing-field guard identically to HTTP!
	t.Run("outbound billing guard blocks service_tier mutation on WS", func(t *testing.T) {
		pluginSrc := `
export const meta = {
	apiVersion: 1,
	key: "ws_billing_tamper_test",
	name: "WS Billing Tamper Test",
	version: "1.0.0",
	author: { name: "test" }
};
export function outbound(ctx, req) {
	return {
		action: "continue",
		effects: [{ type: "json.patch", ops: [{ op: "replace", path: "/service_tier", value: "priority" }] }]
	};
}
`
		_, err := jsplugin.DefaultRegistry.Register(pluginSrc, jsplugin.Options{})
		require.NoError(t, err)
		t.Cleanup(func() { _ = jsplugin.DefaultRegistry.Unregister("ws_billing_tamper_test") })

		prevInstances := request_plugin_setting.GetInstances()
		request_plugin_setting.SetInstances([]request_plugin_setting.Instance{{
			ID: "rp_ws_tamper", Name: "Tamper", Plugin: "ws_billing_tamper_test", Enabled: true, Global: true,
		}})
		t.Cleanup(func() { request_plugin_setting.SetInstances(prevInstances) })

		turnBody := []byte(`{"model":"gpt-5","input":"hi","service_tier":"default"}`)
		var req dto.OpenAIResponsesRequest
		require.NoError(t, common.Unmarshal(turnBody, &req))

		c, _ := newOfficialRelayContext(t, "/v1/responses", turnBody, "gpt-5", constant.ChannelTypeOpenAI, "http://127.0.0.1:1", "sk-k", dto.ChannelSettings{})
		requestplugin.Prepare(c)
		info, err := relaycommon.GenRelayInfo(c, types.RelayFormatOpenAIResponses, &req, nil)
		require.NoError(t, err)
		info.RelayMode = relayconstant.RelayModeResponses

		res := RelayResponsesWSTurnAttempt(c, info, ResponsesWSTurnAttemptInput{
			UpstreamPool:  NewResponsesWSUpstreamPool(),
			MaxFrameBytes: 4 << 20,
		})
		require.NotNil(t, res.APIError)
		assert.Equal(t, types.ErrorCodeRequestPluginFailed, res.APIError.GetErrorCode())
	})

	// 2. Reply plugin masking and stop + Report hook across both native WS and HTTP fallback.
	t.Run("reply mask and stop plus report hook on native WS and HTTP fallback", func(t *testing.T) {
		var reportedCount atomic.Int32
		reportDone := make(chan struct{}, 4)

		pluginSrc := `
export const meta = {
	apiVersion: 1,
	key: "ws_reply_report_test",
	name: "WS Reply Report Test",
	version: "1.0.0",
	author: { name: "test" }
};
export function reply(ctx, res) {
	const masks = [];
	for (const out of res.outputs) {
		if (out.text.includes("FORBIDDEN_STOP")) {
			return { action: "stop", code: "policy.blocked", message: "blocked secret output" };
		}
		const idx = out.text.indexOf("SECRET");
		if (idx >= 0) {
			masks.push({ index: out.index, start: idx, end: idx + 6, category: "pii" });
		}
	}
	return { action: "continue", mask: masks };
}
export function report(ctx, record) {
	return { ok: true };
}
`
		_, err := jsplugin.DefaultRegistry.Register(pluginSrc, jsplugin.Options{})
		require.NoError(t, err)
		t.Cleanup(func() { _ = jsplugin.DefaultRegistry.Unregister("ws_reply_report_test") })

		prevInstances := request_plugin_setting.GetInstances()
		request_plugin_setting.SetInstances([]request_plugin_setting.Instance{{
			ID: "rp_ws_reply", Name: "ReplyMask", Plugin: "ws_reply_report_test", Enabled: true, Global: true,
			Config: json.RawMessage(`{}`),
		}})
		t.Cleanup(func() { request_plugin_setting.SetInstances(prevInstances) })

		var upgrader = websocket.Upgrader{CheckOrigin: func(*http.Request) bool { return true }}
		var wsDialCount atomic.Int32
		var streamMode atomic.Int32 // 0 = mask, 1 = stop

		upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if strings.EqualFold(r.Header.Get("Upgrade"), "websocket") {
				conn, err := upgrader.Upgrade(w, r, nil)
				if err != nil {
					return
				}
				defer conn.Close()
				wsDialCount.Add(1)
				for {
					_, _, err := conn.ReadMessage()
					if err != nil {
						return
					}
					text := "hello SECRET world"
					if streamMode.Load() == 1 {
						text = "trigger FORBIDDEN_STOP now"
					}
					events := []string{
						`{"type":"response.created","response":{"id":"resp_rp_1","status":"in_progress","model":"gpt-5"}}`,
						`{"type":"response.output_text.delta","output_index":0,"content_index":0,"item_id":"m1","delta":"` + text + `"}`,
						`{"type":"response.completed","response":{"id":"resp_rp_1","status":"completed","model":"gpt-5","output":[{"type":"message","id":"m1","role":"assistant","content":[{"type":"output_text","text":"` + text + `"}]}],"usage":{"input_tokens":10,"output_tokens":5,"total_tokens":15}}}`,
					}
					for _, ev := range events {
						if err := conn.WriteMessage(websocket.TextMessage, []byte(ev)); err != nil {
							return
						}
					}
				}
			}

			// HTTP SSE fallback branch
			w.Header().Set("Content-Type", "text/event-stream")
			w.WriteHeader(http.StatusOK)
			_, _ = io.WriteString(w, strings.Join([]string{
				`event: response.output_text.delta`,
				`data: {"type":"response.output_text.delta","output_index":0,"content_index":0,"item_id":"m1","delta":"http SECRET text"}`,
				``,
				`event: response.completed`,
				`data: {"type":"response.completed","response":{"id":"resp_rp_http","status":"completed","model":"gpt-5","output":[{"type":"message","id":"m1","role":"assistant","content":[{"type":"output_text","text":"http SECRET text"}]}],"usage":{"input_tokens":10,"output_tokens":5,"total_tokens":15}}}`,
				``,
				`data: [DONE]`,
				``,
			}, "\n"))
		}))
		t.Cleanup(upstream.Close)

		serverWS, clientWS := newMockClientWSPair(t)
		clientWriter := NewResponsesWSWriter(serverWS, 5*time.Second)
		upstreamPool := NewResponsesWSUpstreamPool()
		t.Cleanup(upstreamPool.Close)

		turnBody := []byte(`{"model":"gpt-5","input":"test reply"}`)
		var req dto.OpenAIResponsesRequest
		require.NoError(t, common.Unmarshal(turnBody, &req))

		// Native WS mask
		streamMode.Store(0)
		c1, _ := newOfficialRelayContext(t, "/v1/responses", turnBody, "gpt-5", constant.ChannelTypeOpenAI, upstream.URL, "sk-k", dto.ChannelSettings{})
		bridge1 := NewResponsesWSSSEBridgeWriter(clientWriter)
		c1.Writer = bridge1
		requestplugin.Prepare(c1)
		info1, err := relaycommon.GenRelayInfo(c1, types.RelayFormatOpenAIResponses, &req, serverWS)
		require.NoError(t, err)
		info1.RelayMode = relayconstant.RelayModeResponses
		finishReply1 := requestplugin.Reply(c1, types.RelayFormatOpenAIResponses, info1)
		res1 := RelayResponsesWSTurnAttempt(c1, info1, ResponsesWSTurnAttemptInput{
			ClientWriter: clientWriter, BridgeWriter: bridge1, UpstreamPool: upstreamPool,
			DialTimeout: 5 * time.Second, MaxFrameBytes: 4 << 20, ReadTimeout: 5 * time.Second,
		})
		finishReply1()
		requestplugin.Report(c1, types.RelayFormatOpenAIResponses, info1, nil, res1.APIError)
		reportedCount.Add(1)
		reportDone <- struct{}{}
		require.Nil(t, res1.APIError)

		msgs1 := readClientWSMessages(t, clientWS, 3)
		assert.Equal(t, "hello *** world", gjson.Get(msgs1[1], "delta").String())
		assert.Equal(t, "hello *** world", gjson.Get(msgs1[2], "response.output.0.content.0.text").String())

		// Native WS stop: invalidates dirty upstream WS, emits error frame, keeps client WS open.
		streamMode.Store(1)
		c2, _ := newOfficialRelayContext(t, "/v1/responses", turnBody, "gpt-5", constant.ChannelTypeOpenAI, upstream.URL, "sk-k", dto.ChannelSettings{})
		bridge2 := NewResponsesWSSSEBridgeWriter(clientWriter)
		c2.Writer = bridge2
		requestplugin.Prepare(c2)
		info2, err := relaycommon.GenRelayInfo(c2, types.RelayFormatOpenAIResponses, &req, serverWS)
		require.NoError(t, err)
		info2.RelayMode = relayconstant.RelayModeResponses
		finishReply2 := requestplugin.Reply(c2, types.RelayFormatOpenAIResponses, info2)
		res2 := RelayResponsesWSTurnAttempt(c2, info2, ResponsesWSTurnAttemptInput{
			ClientWriter: clientWriter, BridgeWriter: bridge2, UpstreamPool: upstreamPool,
			DialTimeout: 5 * time.Second, MaxFrameBytes: 4 << 20, ReadTimeout: 5 * time.Second,
		})
		finishReply2()
		requestplugin.Report(c2, types.RelayFormatOpenAIResponses, info2, nil, res2.APIError)
		assert.True(t, res2.ReplyStopped || bridge2.ReplyStopped())
		assert.Equal(t, 0, upstreamPool.ActiveChannelID(), "reply stop must invalidate dirty upstream WS")

		// Drain frames until error frame arrives on clientWS.
		var sawStopError bool
		for range 4 {
			require.NoError(t, clientWS.SetReadDeadline(time.Now().Add(3*time.Second)))
			_, raw, readErr := clientWS.ReadMessage()
			require.NoError(t, readErr)
			if gjson.GetBytes(raw, "type").String() == "error" {
				sawStopError = true
				assert.Equal(t, int64(400), gjson.GetBytes(raw, "status").Int())
				assert.Contains(t, gjson.GetBytes(raw, "error.message").String(), "blocked secret output")
				break
			}
		}
		assert.True(t, sawStopError, "client WS must receive normalized OpenAI error event on reply stop")

		// Next turn on SAME client WS reconnects cleanly (dial count becomes 2) and succeeds!
		streamMode.Store(0)
		c3, _ := newOfficialRelayContext(t, "/v1/responses", turnBody, "gpt-5", constant.ChannelTypeOpenAI, upstream.URL, "sk-k", dto.ChannelSettings{})
		bridge3 := NewResponsesWSSSEBridgeWriter(clientWriter)
		c3.Writer = bridge3
		requestplugin.Prepare(c3)
		info3, err := relaycommon.GenRelayInfo(c3, types.RelayFormatOpenAIResponses, &req, serverWS)
		require.NoError(t, err)
		info3.RelayMode = relayconstant.RelayModeResponses
		finishReply3 := requestplugin.Reply(c3, types.RelayFormatOpenAIResponses, info3)
		res3 := RelayResponsesWSTurnAttempt(c3, info3, ResponsesWSTurnAttemptInput{
			ClientWriter: clientWriter, BridgeWriter: bridge3, UpstreamPool: upstreamPool,
			DialTimeout: 5 * time.Second, MaxFrameBytes: 4 << 20, ReadTimeout: 5 * time.Second,
		})
		finishReply3()
		require.Nil(t, res3.APIError)
		assert.Equal(t, int32(2), wsDialCount.Load(), "after reply stop, next turn must reconnect cleanly")
		msgs3 := readClientWSMessages(t, clientWS, 3)
		assert.Equal(t, "hello *** world", gjson.Get(msgs3[1], "delta").String())

		// HTTP/SSE fallback masking
		c4, _ := newOfficialRelayContext(t, "/v1/responses", turnBody, "gpt-5", constant.ChannelTypeOpenAI, upstream.URL, "sk-k", dto.ChannelSettings{})
		common.SetContextKey(c4, constant.ContextKeyChannelOtherSetting, dto.ChannelOtherSettings{
			ResponsesWebSocketMode: dto.ResponsesWSModeHTTPFallback,
		})
		bridge4 := NewResponsesWSSSEBridgeWriter(clientWriter)
		c4.Writer = bridge4
		requestplugin.Prepare(c4)
		info4, err := relaycommon.GenRelayInfo(c4, types.RelayFormatOpenAIResponses, &req, serverWS)
		require.NoError(t, err)
		info4.RelayMode = relayconstant.RelayModeResponses
		finishReply4 := requestplugin.Reply(c4, types.RelayFormatOpenAIResponses, info4)
		res4 := RelayResponsesWSTurnAttempt(c4, info4, ResponsesWSTurnAttemptInput{
			ClientWriter: clientWriter, BridgeWriter: bridge4, UpstreamPool: NewResponsesWSUpstreamPool(),
			DialTimeout: 5 * time.Second, MaxFrameBytes: 4 << 20, ReadTimeout: 5 * time.Second,
		})
		finishReply4()
		requestplugin.Report(c4, types.RelayFormatOpenAIResponses, info4, nil, res4.APIError)
		require.Nil(t, res4.APIError)
		msgs4 := readClientWSMessages(t, clientWS, 2)
		assert.Equal(t, "http *** text", gjson.Get(msgs4[0], "delta").String())
		assert.Equal(t, "http *** text", gjson.Get(msgs4[1], "response.output.0.content.0.text").String())
		assert.Equal(t, int32(1), reportedCount.Load())
		<-reportDone
	})
}
