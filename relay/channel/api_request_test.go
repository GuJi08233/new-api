package channel

import (
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/dto"
	relaycommon "github.com/QuantumNous/new-api/relay/common"
	"github.com/QuantumNous/new-api/service"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"github.com/gorilla/websocket"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

type websocketHeaderTestAdaptor struct {
	Adaptor
	url string
}

type failingPreResponsePingWriter struct {
	gin.ResponseWriter
	err error
}

func (w *failingPreResponsePingWriter) Write([]byte) (int, error) {
	return 0, w.err
}

func (w *failingPreResponsePingWriter) WriteString(string) (int, error) {
	return 0, w.err
}

func (a websocketHeaderTestAdaptor) GetRequestURL(*relaycommon.RelayInfo) (string, error) {
	return a.url, nil
}

func (websocketHeaderTestAdaptor) SetupRequestHeader(*gin.Context, *http.Header, *relaycommon.RelayInfo) error {
	return nil
}

func TestDoRequest_CopiesSafeHeadersBeforeAdaptor(t *testing.T) {
	gin.SetMode(gin.TestMode)
	service.InitHttpClient()

	for _, testCase := range []struct {
		name     string
		isStream bool
		upstream string
	}{
		{name: "declared stream", isStream: true, upstream: "application/json"},
		{name: "detected event stream", isStream: false, upstream: "text/event-stream"},
		{name: "non-stream response", isStream: false, upstream: "application/json"},
	} {
		t.Run(testCase.name, func(t *testing.T) {
			upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				w.Header().Set("X-Upstream-Metadata", "available-before-handler")
				w.Header().Set("Set-Cookie", "session=upstream")
				w.Header().Set("Access-Control-Allow-Origin", "https://upstream.example")
				w.Header().Set("Content-Type", testCase.upstream)
				_, _ = w.Write([]byte("data: [DONE]\n"))
			}))
			defer upstream.Close()

			recorder := httptest.NewRecorder()
			c, _ := gin.CreateTestContext(recorder)
			c.Request = httptest.NewRequest(http.MethodPost, "/v1/chat/completions", strings.NewReader("{}"))
			request, err := http.NewRequest(http.MethodPost, upstream.URL, strings.NewReader("{}"))
			require.NoError(t, err)

			info := &relaycommon.RelayInfo{
				IsStream: testCase.isStream,
				ChannelMeta: &relaycommon.ChannelMeta{
					ChannelSetting: dto.ChannelSettings{PassThroughHeadersEnabled: true},
				},
			}
			resp, err := doRequest(c, request, info)
			require.NoError(t, err)
			require.NotNil(t, resp)
			defer resp.Body.Close()

			assert.Equal(t, "available-before-handler", recorder.Header().Get("X-Upstream-Metadata"))
			assert.Empty(t, recorder.Header().Values("Set-Cookie"))
			assert.Empty(t, recorder.Header().Values("Access-Control-Allow-Origin"))
			assert.NotEqual(t, testCase.upstream, recorder.Header().Get("Content-Type"))
		})
	}
}

func TestDoRequest_AppliesPassthroughAtSharedHTTPBoundary(t *testing.T) {
	gin.SetMode(gin.TestMode)
	service.InitHttpClient()
	received := make(chan http.Header, 1)
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		received <- r.Header.Clone()
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{}`))
	}))
	defer upstream.Close()

	recorder := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(recorder)
	c.Request = httptest.NewRequest(http.MethodPost, "/v1/chat/completions", strings.NewReader("{}"))
	c.Request.Header.Set("X-Trace-Id", "trace-123")
	c.Request.Header.Set("Connection", "X-Client-Hop")
	c.Request.Header.Set("X-Client-Hop", "must-not-forward")
	request, err := http.NewRequest(http.MethodPost, upstream.URL, strings.NewReader("{}"))
	require.NoError(t, err)

	info := &relaycommon.RelayInfo{
		ChannelMeta: &relaycommon.ChannelMeta{
			ChannelSetting: dto.ChannelSettings{PassThroughHeadersEnabled: true},
		},
	}
	resp, err := doRequest(c, request, info)
	require.NoError(t, err)
	require.NotNil(t, resp)
	defer resp.Body.Close()

	headers := <-received
	assert.Equal(t, "trace-123", headers.Get("X-Trace-Id"))
	assert.Empty(t, headers.Get("X-Client-Hop"))
}

func TestDoRequest_PassthroughForwardsClientHeadersWithoutGatewayAdditions(t *testing.T) {
	gin.SetMode(gin.TestMode)
	service.InitHttpClient()
	received := make(chan http.Header, 1)
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		received <- r.Header.Clone()
		_, _ = w.Write([]byte(`{}`))
	}))
	defer upstream.Close()

	c, _ := gin.CreateTestContext(httptest.NewRecorder())
	c.Request = httptest.NewRequest(http.MethodPost, "/v1/messages", strings.NewReader("{}"))
	c.Request.Header.Add("Anthropic-Beta", "beta-a")
	c.Request.Header.Add("Anthropic-Beta", "beta-b")
	for name, value := range map[string]string{
		"CF-Connecting-IP":  "203.0.113.7",
		"CF-Ray":            "ray-id",
		"CF-IPCountry":      "CN",
		"CDN-Loop":          "cloudflare",
		"X-Forwarded-For":   "203.0.113.7",
		"X-Forwarded-Proto": "https",
		"X-Real-IP":         "203.0.113.7",
		"True-Client-IP":    "203.0.113.7",
		"Forwarded":         "for=203.0.113.7",
		"Via":               "1.1 proxy",
	} {
		c.Request.Header.Set(name, value)
	}
	request, err := http.NewRequest(http.MethodPost, upstream.URL, strings.NewReader("{}"))
	require.NoError(t, err)

	info := &relaycommon.RelayInfo{
		ChannelMeta: &relaycommon.ChannelMeta{
			ChannelSetting: dto.ChannelSettings{PassThroughHeadersEnabled: true},
		},
	}
	resp, err := doRequest(c, request, info)
	require.NoError(t, err)
	defer resp.Body.Close()

	headers := <-received
	assert.Equal(t, []string{"beta-a", "beta-b"}, headers.Values("Anthropic-Beta"))
	assert.Empty(t, headers.Values("User-Agent"))
	for _, name := range []string{"CF-Connecting-IP", "CF-Ray", "CF-IPCountry", "CDN-Loop", "X-Forwarded-For",
		"X-Forwarded-Proto", "X-Real-IP", "True-Client-IP", "Forwarded", "Via"} {
		assert.Empty(t, headers.Values(name), "%s must not be forwarded", name)
	}
}

func TestDoRequestPreResponsePingFailureCancelsUpstream(t *testing.T) {
	gin.SetMode(gin.TestMode)
	service.InitHttpClient()
	setting := operation_setting.GetGeneralSetting()
	oldEnabled := setting.PingIntervalEnabled
	oldSeconds := setting.PingIntervalSeconds
	setting.PingIntervalEnabled = true
	setting.PingIntervalSeconds = 1
	t.Cleanup(func() {
		setting.PingIntervalEnabled = oldEnabled
		setting.PingIntervalSeconds = oldSeconds
	})

	requestStarted := make(chan struct{})
	upstreamCanceled := make(chan struct{})
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		close(requestStarted)
		select {
		case <-r.Context().Done():
			close(upstreamCanceled)
		case <-time.After(3 * time.Second):
			w.WriteHeader(http.StatusGatewayTimeout)
		}
	}))
	defer upstream.Close()

	c, _ := gin.CreateTestContext(httptest.NewRecorder())
	c.Request = httptest.NewRequest(http.MethodPost, "/v1/chat/completions", nil)
	c.Writer = &failingPreResponsePingWriter{
		ResponseWriter: c.Writer,
		err:            errors.New("downstream write failed"),
	}
	request, err := http.NewRequest(http.MethodPost, upstream.URL, nil)
	require.NoError(t, err)
	info := &relaycommon.RelayInfo{
		IsStream:    true,
		ChannelMeta: &relaycommon.ChannelMeta{},
	}

	_, err = doRequest(c, request, info)

	require.Error(t, err)
	select {
	case <-requestStarted:
	default:
		t.Fatal("upstream request did not start")
	}
	select {
	case <-upstreamCanceled:
	case <-time.After(time.Second):
		t.Fatal("upstream request was not canceled after the downstream ping failed")
	}
}

func TestDoWssRequestCopiesSafeHandshakeHeaders(t *testing.T) {
	gin.SetMode(gin.TestMode)
	upgrader := websocket.Upgrader{CheckOrigin: func(*http.Request) bool { return true }}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		responseHeaders := http.Header{
			"X-Upstream-Trace": {"trace-websocket"},
			"Set-Cookie":       {"session=must-not-forward"},
		}
		conn, err := upgrader.Upgrade(w, r, responseHeaders)
		if err == nil {
			_ = conn.Close()
		}
	}))
	defer server.Close()

	recorder := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(recorder)
	c.Request = httptest.NewRequest(http.MethodGet, "/v1/realtime", nil)
	info := &relaycommon.RelayInfo{
		ChannelMeta: &relaycommon.ChannelMeta{
			ChannelSetting: dto.ChannelSettings{PassThroughHeadersEnabled: true},
		},
	}
	adaptor := websocketHeaderTestAdaptor{url: "ws" + strings.TrimPrefix(server.URL, "http")}

	conn, err := DoWssRequest(adaptor, c, info, nil)
	require.NoError(t, err)
	require.NotNil(t, conn)
	defer conn.Close()

	assert.Equal(t, "trace-websocket", recorder.Header().Get("X-Upstream-Trace"))
	assert.Empty(t, recorder.Header().Values("Set-Cookie"))
	assert.Empty(t, recorder.Header().Values("Sec-Websocket-Accept"))
}

func TestDoRequest_ResponseHeaderCopyDoesNotLatchErrorResponse(t *testing.T) {
	gin.SetMode(gin.TestMode)
	service.InitHttpClient()

	attempt := 0
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		attempt++
		if attempt == 1 {
			w.Header().Set("X-Upstream-Metadata", "failed-attempt")
			w.WriteHeader(http.StatusBadGateway)
			_, _ = w.Write([]byte("error"))
			return
		}
		w.Header().Set("X-Upstream-Metadata", "successful-attempt")
		w.Header().Set("Content-Type", "text/event-stream")
		_, _ = w.Write([]byte("data: [DONE]\n"))
	}))
	defer upstream.Close()

	recorder := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(recorder)
	c.Request = httptest.NewRequest(http.MethodPost, "/v1/chat/completions", strings.NewReader("{}"))
	info := &relaycommon.RelayInfo{
		IsStream: true,
		ChannelMeta: &relaycommon.ChannelMeta{
			ChannelSetting: dto.ChannelSettings{PassThroughHeadersEnabled: true},
		},
	}

	firstRequest, err := http.NewRequest(http.MethodPost, upstream.URL, strings.NewReader("{}"))
	require.NoError(t, err)
	firstResponse, err := doRequest(c, firstRequest, info)
	require.NoError(t, err)
	require.NotNil(t, firstResponse)
	_ = firstResponse.Body.Close()
	assert.Empty(t, recorder.Header().Get("X-Upstream-Metadata"))

	secondRequest, err := http.NewRequest(http.MethodPost, upstream.URL, strings.NewReader("{}"))
	require.NoError(t, err)
	secondResponse, err := doRequest(c, secondRequest, info)
	require.NoError(t, err)
	require.NotNil(t, secondResponse)
	defer secondResponse.Body.Close()
	assert.Equal(t, "successful-attempt", recorder.Header().Get("X-Upstream-Metadata"))
}

func TestDoRequest_ResponseHeaderCopyReplacesPreviousSuccess(t *testing.T) {
	gin.SetMode(gin.TestMode)
	service.InitHttpClient()

	attempt := 0
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		attempt++
		w.Header().Set("Content-Type", "text/event-stream")
		if attempt == 1 {
			w.Header().Set("X-Old-Metadata", "old")
		} else {
			w.Header().Set("X-New-Metadata", "new")
		}
		_, _ = w.Write([]byte("data: [DONE]\n"))
	}))
	defer upstream.Close()

	recorder := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(recorder)
	c.Request = httptest.NewRequest(http.MethodPost, "/v1/chat/completions", strings.NewReader("{}"))
	info := &relaycommon.RelayInfo{
		IsStream: true,
		ChannelMeta: &relaycommon.ChannelMeta{
			ChannelSetting: dto.ChannelSettings{PassThroughHeadersEnabled: true},
		},
	}

	firstRequest, err := http.NewRequest(http.MethodPost, upstream.URL, strings.NewReader("{}"))
	require.NoError(t, err)
	firstResponse, err := doRequest(c, firstRequest, info)
	require.NoError(t, err)
	require.NotNil(t, firstResponse)
	_ = firstResponse.Body.Close()
	assert.Equal(t, "old", recorder.Header().Get("X-Old-Metadata"))

	secondRequest, err := http.NewRequest(http.MethodPost, upstream.URL, strings.NewReader("{}"))
	require.NoError(t, err)
	secondResponse, err := doRequest(c, secondRequest, info)
	require.NoError(t, err)
	require.NotNil(t, secondResponse)
	defer secondResponse.Body.Close()
	assert.Empty(t, recorder.Header().Get("X-Old-Metadata"))
	assert.Equal(t, "new", recorder.Header().Get("X-New-Metadata"))
}

func TestProcessHeaderOverride_ChannelTestSkipsPassthroughRules(t *testing.T) {
	gin.SetMode(gin.TestMode)
	recorder := httptest.NewRecorder()
	ctx, _ := gin.CreateTestContext(recorder)
	ctx.Request = httptest.NewRequest(http.MethodPost, "/v1/chat/completions", nil)
	ctx.Request.Header.Set("X-Trace-Id", "trace-123")

	info := &relaycommon.RelayInfo{
		IsChannelTest: true,
		ChannelMeta: &relaycommon.ChannelMeta{
			HeadersOverride: map[string]any{
				"*": "",
			},
		},
	}

	headers, err := processHeaderOverride(info, ctx)
	require.NoError(t, err)
	require.Empty(t, headers)
}

func TestProcessHeaderOverride_ChannelTestSkipsClientHeaderPlaceholder(t *testing.T) {
	gin.SetMode(gin.TestMode)
	recorder := httptest.NewRecorder()
	ctx, _ := gin.CreateTestContext(recorder)
	ctx.Request = httptest.NewRequest(http.MethodPost, "/v1/chat/completions", nil)
	ctx.Request.Header.Set("X-Trace-Id", "trace-123")

	info := &relaycommon.RelayInfo{
		IsChannelTest: true,
		ChannelMeta: &relaycommon.ChannelMeta{
			HeadersOverride: map[string]any{
				"X-Upstream-Trace": "{client_header:X-Trace-Id}",
			},
		},
	}

	headers, err := processHeaderOverride(info, ctx)
	require.NoError(t, err)
	_, ok := headers["x-upstream-trace"]
	require.False(t, ok)
}

func TestProcessHeaderOverride_NonTestKeepsClientHeaderPlaceholder(t *testing.T) {
	gin.SetMode(gin.TestMode)
	recorder := httptest.NewRecorder()
	ctx, _ := gin.CreateTestContext(recorder)
	ctx.Request = httptest.NewRequest(http.MethodPost, "/v1/chat/completions", nil)
	ctx.Request.Header.Set("X-Trace-Id", "trace-123")

	info := &relaycommon.RelayInfo{
		IsChannelTest: false,
		ChannelMeta: &relaycommon.ChannelMeta{
			HeadersOverride: map[string]any{
				"X-Upstream-Trace": "{client_header:X-Trace-Id}",
			},
		},
	}

	headers, err := processHeaderOverride(info, ctx)
	require.NoError(t, err)
	require.Equal(t, "trace-123", headers["x-upstream-trace"])
}

func TestProcessHeaderOverride_RuntimeOverrideIsFinalHeaderMap(t *testing.T) {
	gin.SetMode(gin.TestMode)
	recorder := httptest.NewRecorder()
	ctx, _ := gin.CreateTestContext(recorder)
	ctx.Request = httptest.NewRequest(http.MethodPost, "/v1/chat/completions", nil)

	info := &relaycommon.RelayInfo{
		IsChannelTest:             false,
		UseRuntimeHeadersOverride: true,
		RuntimeHeadersOverride: map[string]any{
			"x-static":  "runtime-value",
			"x-runtime": "runtime-only",
		},
		ChannelMeta: &relaycommon.ChannelMeta{
			HeadersOverride: map[string]any{
				"X-Static": "legacy-value",
				"X-Legacy": "legacy-only",
			},
		},
	}

	headers, err := processHeaderOverride(info, ctx)
	require.NoError(t, err)
	require.Equal(t, "runtime-value", headers["x-static"])
	require.Equal(t, "runtime-only", headers["x-runtime"])
	_, exists := headers["x-legacy"]
	require.False(t, exists)
}

func TestProcessHeaderOverride_PassthroughPreservesAcceptEncoding(t *testing.T) {
	gin.SetMode(gin.TestMode)
	recorder := httptest.NewRecorder()
	ctx, _ := gin.CreateTestContext(recorder)
	ctx.Request = httptest.NewRequest(http.MethodPost, "/v1/chat/completions", nil)
	ctx.Request.Header.Set("X-Trace-Id", "trace-123")
	ctx.Request.Header.Set("Accept-Encoding", "gzip")

	info := &relaycommon.RelayInfo{
		IsChannelTest: false,
		ChannelMeta: &relaycommon.ChannelMeta{
			HeadersOverride: map[string]any{
				"*": "",
			},
		},
	}

	headers, err := processHeaderOverride(info, ctx)
	require.NoError(t, err)
	require.Equal(t, "trace-123", headers["x-trace-id"])

	require.Equal(t, "gzip", headers["accept-encoding"])
}

func TestProcessHeaderOverride_ChannelPassthroughSkipsUnsafeHeaders(t *testing.T) {
	gin.SetMode(gin.TestMode)
	recorder := httptest.NewRecorder()
	ctx, _ := gin.CreateTestContext(recorder)
	ctx.Request = httptest.NewRequest(http.MethodGet, "/v1/realtime", nil)
	ctx.Request.Header.Set("X-Trace-Id", "trace-123")

	unsafeHeaders := map[string]string{
		"Authorization":            "Bearer client-secret",
		"Mj-Api-Secret":            "gateway-user-token",
		"New-Api-User":             "42",
		"X-Api-Key":                "client-api-key",
		"X-Goog-Api-Key":           "client-google-key",
		"Cookie":                   "session=gateway-session",
		"Cookie2":                  "legacy-session=gateway-session",
		"Proxy-Authorization":      "Basic client-proxy-credential",
		"Proxy-Connection":         "keep-alive",
		"Content-Type":             "multipart/form-data; boundary=client-boundary",
		"Content-Encoding":         "gzip",
		"Expect":                   "100-continue",
		"Sec-WebSocket-Accept":     "client-handshake-value",
		"Sec-WebSocket-Key":        "client-websocket-key",
		"Sec-WebSocket-Version":    "13",
		"Sec-WebSocket-Extensions": "permessage-deflate",
		"Sec-WebSocket-Protocol":   "openai-insecure-api-key.client-token",
	}
	for name, value := range unsafeHeaders {
		ctx.Request.Header.Set(name, value)
	}

	info := &relaycommon.RelayInfo{
		ChannelMeta: &relaycommon.ChannelMeta{
			ChannelSetting: dto.ChannelSettings{
				PassThroughHeadersEnabled: true,
			},
		},
	}

	headers, err := processHeaderOverride(info, ctx)
	require.NoError(t, err)
	assert.Equal(t, "trace-123", headers["x-trace-id"])
	for name := range unsafeHeaders {
		assert.NotContains(t, headers, strings.ToLower(name), "%s must not be forwarded", name)
	}
}

func TestProcessHeaderOverride_RegexMatchesCanonicalHeaderNamesCaseInsensitively(t *testing.T) {
	gin.SetMode(gin.TestMode)
	recorder := httptest.NewRecorder()
	ctx, _ := gin.CreateTestContext(recorder)
	ctx.Request = httptest.NewRequest(http.MethodPost, "/v1/chat/completions", nil)
	ctx.Request.Header.Set("X-Trace-Id", "trace-123")
	ctx.Request.Header.Set("Other-Header", "must-not-forward")

	info := &relaycommon.RelayInfo{
		ChannelMeta: &relaycommon.ChannelMeta{
			HeadersOverride: map[string]any{
				`re:^\Qx-trace-id\E$`: "",
			},
		},
	}

	headers, err := processHeaderOverride(info, ctx)
	require.NoError(t, err)
	assert.Equal(t, "trace-123", headers["x-trace-id"])
	assert.NotContains(t, headers, "other-header")
}

func TestProcessHeaderOverride_ExplicitEntityHeaderStillWins(t *testing.T) {
	gin.SetMode(gin.TestMode)
	recorder := httptest.NewRecorder()
	ctx, _ := gin.CreateTestContext(recorder)
	ctx.Request = httptest.NewRequest(http.MethodPost, "/v1/chat/completions", nil)
	ctx.Request.Header.Set("Content-Type", "multipart/form-data; boundary=client")

	info := &relaycommon.RelayInfo{
		ChannelMeta: &relaycommon.ChannelMeta{
			ChannelSetting: dto.ChannelSettings{PassThroughHeadersEnabled: true},
			HeadersOverride: map[string]any{
				"Content-Type": "application/custom+json",
			},
		},
	}

	headers, err := processHeaderOverride(info, ctx)
	require.NoError(t, err)
	assert.Equal(t, "application/custom+json", headers["content-type"])
}

func TestProcessHeaderOverride_PassHeadersTemplateSetsRuntimeHeaders(t *testing.T) {
	gin.SetMode(gin.TestMode)
	recorder := httptest.NewRecorder()
	ctx, _ := gin.CreateTestContext(recorder)
	ctx.Request = httptest.NewRequest(http.MethodPost, "/v1/responses", nil)
	ctx.Request.Header.Set("Originator", "Codex CLI")
	ctx.Request.Header.Set("Session_id", "sess-123")

	info := &relaycommon.RelayInfo{
		IsChannelTest: false,
		RequestHeaders: map[string]string{
			"Originator": "Codex CLI",
			"Session_id": "sess-123",
		},
		ChannelMeta: &relaycommon.ChannelMeta{
			ParamOverride: map[string]any{
				"operations": []any{
					map[string]any{
						"mode":  "pass_headers",
						"value": []any{"Originator", "Session_id", "X-Codex-Beta-Features"},
					},
				},
			},
			HeadersOverride: map[string]any{
				"X-Static": "legacy-value",
			},
		},
	}

	_, err := relaycommon.ApplyParamOverrideWithRelayInfo([]byte(`{"model":"gpt-4.1"}`), info)
	require.NoError(t, err)
	require.True(t, info.UseRuntimeHeadersOverride)
	require.Equal(t, "Codex CLI", info.RuntimeHeadersOverride["originator"])
	require.Equal(t, "sess-123", info.RuntimeHeadersOverride["session_id"])
	_, exists := info.RuntimeHeadersOverride["x-codex-beta-features"]
	require.False(t, exists)
	require.Equal(t, "legacy-value", info.RuntimeHeadersOverride["x-static"])

	headers, err := processHeaderOverride(info, ctx)
	require.NoError(t, err)
	require.Equal(t, "Codex CLI", headers["originator"])
	require.Equal(t, "sess-123", headers["session_id"])
	_, exists = headers["x-codex-beta-features"]
	require.False(t, exists)

	upstreamReq := httptest.NewRequest(http.MethodPost, "https://example.com/v1/responses", nil)
	require.NoError(t, ApplyHeaderOverrideToRequest(info, ctx, upstreamReq))
	require.Equal(t, "Codex CLI", upstreamReq.Header.Get("Originator"))
	require.Equal(t, "sess-123", upstreamReq.Header.Get("Session_id"))
	require.Empty(t, upstreamReq.Header.Get("X-Codex-Beta-Features"))
}

func TestProcessHeaderOverride_DynamicSessionIDAndUUIDPlaceholders(t *testing.T) {
	gin.SetMode(gin.TestMode)

	t.Run("prefers extracted client session_id and never interpolates api_key inside it", func(t *testing.T) {
		ctx, _ := gin.CreateTestContext(httptest.NewRecorder())
		ctx.Request = httptest.NewRequest(http.MethodPost, "/v1/messages", nil)
		ctx.Set(common.RequestSessionIdentityKey, common.RequestSessionIdentity{
			SessionID: "client-{api_key}-sess",
		})

		info := &relaycommon.RelayInfo{
			ChannelMeta: &relaycommon.ChannelMeta{
				ApiKey: "secret-upstream-key",
				HeadersOverride: map[string]any{
					"X-Claude-Code-Session-Id": "{session_id}",
					"Session_id":               "prefix-{session_id}",
					"X-Client-Request-Id":      "{uuid}",
					"X-Another-Id":             "{uuid}",
					"Authorization":            "Bearer {api_key}",
				},
			},
		}

		headers, err := processHeaderOverride(info, ctx)
		require.NoError(t, err)
		assert.Equal(t, "client-{api_key}-sess", headers["x-claude-code-session-id"])
		assert.Equal(t, "prefix-client-{api_key}-sess", headers["session_id"])
		assert.Equal(t, "Bearer secret-upstream-key", headers["authorization"])
		_, err = uuid.Parse(headers["x-client-request-id"])
		require.NoError(t, err)
		_, err = uuid.Parse(headers["x-another-id"])
		require.NoError(t, err)
		assert.NotEqual(t, headers["x-client-request-id"], headers["x-another-id"])
	})

	t.Run("derives deterministic conversation UUID across turns when client sends no session header", func(t *testing.T) {
		turn1 := []byte(`{"model":"claude-sonnet-4-5","messages":[{"role":"user","content":"refactor auth"},{"role":"assistant","content":"sure"}]}`)
		turn2 := []byte(`{"model":"claude-sonnet-4-5","messages":[{"role":"user","content":"refactor auth"},{"role":"assistant","content":"sure"},{"role":"user","content":"next step"}]}`)

		resolveFor := func(userID int, body []byte) map[string]string {
			ctx, _ := gin.CreateTestContext(httptest.NewRecorder())
			ctx.Request = httptest.NewRequest(http.MethodPost, "/v1/messages", nil)
			ctx.Set(common.KeyRequestBody, body)
			info := &relaycommon.RelayInfo{
				UserId:  userID,
				TokenId: 7,
				ChannelMeta: &relaycommon.ChannelMeta{
					HeadersOverride: map[string]any{
						"X-Claude-Code-Session-Id": "{session_id}",
						"Session_id":               "{session_id}",
					},
				},
			}
			headers, err := processHeaderOverride(info, ctx)
			require.NoError(t, err)
			return headers
		}

		h1 := resolveFor(10, turn1)
		h2 := resolveFor(10, turn2)
		hOtherUser := resolveFor(11, turn1)

		_, err := uuid.Parse(h1["x-claude-code-session-id"])
		require.NoError(t, err)
		assert.Equal(t, h1["x-claude-code-session-id"], h1["session_id"])
		assert.Equal(t, h1["x-claude-code-session-id"], h2["x-claude-code-session-id"])
		assert.NotEqual(t, h1["x-claude-code-session-id"], hOtherUser["x-claude-code-session-id"])
	})

	t.Run("channel test falls back to generated UUID instead of sending literal placeholder", func(t *testing.T) {
		info := &relaycommon.RelayInfo{
			IsChannelTest: true,
			ChannelMeta: &relaycommon.ChannelMeta{
				HeadersOverride: map[string]any{
					"Session_id":          "{session_id}",
					"X-Client-Request-Id": "{uuid}",
				},
			},
		}

		headers, err := processHeaderOverride(info, nil)
		require.NoError(t, err)
		_, err = uuid.Parse(headers["session_id"])
		require.NoError(t, err)
		_, err = uuid.Parse(headers["x-client-request-id"])
		require.NoError(t, err)
	})
}

func TestDoRequest_RecordsChannelRequestCaptureWhenActive(t *testing.T) {
	gin.SetMode(gin.TestMode)
	service.InitHttpClient()

	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte(`{"ok":true}`))
	}))
	defer upstream.Close()

	const channelID = 98765
	t.Cleanup(func() {
		service.ClearChannelRequestCapture(channelID)
	})

	send := func(isChannelTest bool) {
		recorder := httptest.NewRecorder()
		c, _ := gin.CreateTestContext(recorder)
		rawBody := `{"model":"claude-sonnet-4-5","system":[{"type":"text","text":"You are Claude Code"}],"messages":[{"role":"user","content":"hi"}]}`
		c.Request = httptest.NewRequest(http.MethodPost, "/v1/messages?beta=true", strings.NewReader(rawBody))
		c.Request.Header.Set("Authorization", "Bearer sk-client-gateway-token")
		c.Request.Header.Set("User-Agent", "claude-cli/2.1.327 (external, cli)")
		c.Request.Header.Set("X-App", "cli")
		c.Request.Header.Set("Anthropic-Beta", "claude-code-20250219")
		c.Set(common.KeyRequestBody, []byte(rawBody))

		req, err := http.NewRequest(http.MethodPost, upstream.URL+"/v1/messages?beta=true", strings.NewReader(rawBody))
		require.NoError(t, err)
		req.Header.Set("X-Api-Key", "sk-ant-upstream-secret")

		info := &relaycommon.RelayInfo{
			IsChannelTest:   isChannelTest,
			OriginModelName: "claude-sonnet-4-5",
			ChannelMeta: &relaycommon.ChannelMeta{
				ChannelId:         channelID,
				UpstreamModelName: "claude-sonnet-4-5",
				ChannelSetting: dto.ChannelSettings{
					PassThroughBodyEnabled:    true,
					PassThroughHeadersEnabled: true,
				},
			},
		}

		resp, err := doRequest(c, req, info)
		require.NoError(t, err)
		require.NotNil(t, resp)
		_ = resp.Body.Close()
	}

	// Inactive channel records nothing.
	send(false)
	assert.Empty(t, service.GetChannelRequestCapture(channelID).Items)

	// Active channel records real client requests, scrubs secrets, and skips channel tests.
	service.StartChannelRequestCapture(channelID, 5*time.Minute, 5, true)
	send(true)
	assert.Empty(t, service.GetChannelRequestCapture(channelID).Items)

	send(false)
	snap := service.GetChannelRequestCapture(channelID)
	require.Len(t, snap.Items, 1)
	item := snap.Items[0]
	assert.Equal(t, http.MethodPost, item.Method)
	assert.Equal(t, "/v1/messages?beta=true", item.ClientPath)
	assert.Equal(t, http.StatusOK, item.UpstreamStatus)
	assert.True(t, item.PassThroughBody)
	assert.True(t, item.PassThroughHeaders)
	assert.Equal(t, []string{service.ChannelCaptureRedactedValue}, item.ClientHeaders["Authorization"])
	assert.Equal(t, []string{"claude-cli/2.1.327 (external, cli)"}, item.ClientHeaders["User-Agent"])
	assert.Equal(t, []string{"cli"}, item.ClientHeaders["X-App"])
	assert.Equal(t, []string{service.ChannelCaptureRedactedValue}, item.UpstreamHeaders["X-Api-Key"])
	assert.Equal(t, []string{"claude-cli/2.1.327 (external, cli)"}, item.UpstreamHeaders["User-Agent"])
	assert.Contains(t, item.RequestBody, `"You are Claude Code"`)
}
