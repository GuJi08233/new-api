package relay

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"image"
	"image/color"
	"image/jpeg"
	"image/png"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/constant"
	"github.com/QuantumNous/new-api/dto"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/jsplugin"
	relaycommon "github.com/QuantumNous/new-api/relay/common"
	relayconstant "github.com/QuantumNous/new-api/relay/constant"
	"github.com/QuantumNous/new-api/relay/requestplugin"
	"github.com/QuantumNous/new-api/service"
	"github.com/QuantumNous/new-api/setting/model_setting"
	"github.com/QuantumNous/new-api/setting/request_plugin_setting"
	"github.com/QuantumNous/new-api/types"

	"github.com/gin-gonic/gin"
	"github.com/glebarez/sqlite"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"github.com/tidwall/gjson"
	xwebp "golang.org/x/image/webp"
	"gorm.io/gorm"
)

func setupOfficialPluginEnv(t *testing.T) {
	t.Helper()
	gin.SetMode(gin.TestMode)
	service.InitHttpClient()

	db, err := gorm.Open(sqlite.Open(":memory:"), &gorm.Config{})
	require.NoError(t, err)
	require.NoError(t, db.AutoMigrate(&model.User{}, &model.Channel{}, &model.Log{}))

	prevDB, prevLogDB := model.DB, model.LOG_DB
	prevRedis := common.RedisEnabled
	prevLogConsume := common.LogConsumeEnabled
	model.DB, model.LOG_DB = db, db
	common.RedisEnabled = false
	common.LogConsumeEnabled = false

	settings := model_setting.GetGlobalSettings()
	prevPassThrough := settings.PassThroughRequestEnabled
	prevResponsesPolicy := settings.ChatCompletionsToResponsesPolicy
	settings.PassThroughRequestEnabled = false
	settings.ChatCompletionsToResponsesPolicy.Enabled = false

	prevInstances := request_plugin_setting.GetInstances()
	request_plugin_setting.SetInstances(nil)
	requestplugin.SetUnloadedPlugins(nil)

	t.Cleanup(func() {
		request_plugin_setting.SetInstances(prevInstances)
		requestplugin.SetUnloadedPlugins(nil)
		model.DB, model.LOG_DB = prevDB, prevLogDB
		common.RedisEnabled = prevRedis
		common.LogConsumeEnabled = prevLogConsume
		settings.PassThroughRequestEnabled = prevPassThrough
		settings.ChatCompletionsToResponsesPolicy = prevResponsesPolicy
	})
}

func loadOfficialPlugin(t *testing.T, key string) *jsplugin.LoadedPlugin {
	t.Helper()
	pluginPath := filepath.Join("testdata", "official_plugins", key, "plugin.js")
	source, err := os.ReadFile(pluginPath)
	require.NoError(t, err)

	compiled, err := jsplugin.CompilePlugin(string(source), jsplugin.Options{})
	require.NoError(t, err, "official plugin %s must compile cleanly", key)
	require.Equal(t, key, compiled.Meta.Key)
	require.True(t, compiled.Meta.HasTransformPart())

	loaded, err := jsplugin.DefaultRegistry.Register(string(source), jsplugin.Options{})
	require.NoError(t, err, "official plugin %s must register cleanly", key)
	t.Cleanup(func() {
		_ = jsplugin.DefaultRegistry.Unregister(key)
	})
	return loaded
}

func installOfficialInstances(t *testing.T, instances ...request_plugin_setting.Instance) {
	t.Helper()
	validated, err := request_plugin_setting.ValidateInstances(instances)
	require.NoError(t, err)
	request_plugin_setting.SetInstances(validated)
}

func validatePluginConfig(t *testing.T, plugin *jsplugin.LoadedPlugin, cfg map[string]any) json.RawMessage {
	t.Helper()
	raw, err := common.Marshal(cfg)
	require.NoError(t, err)
	validated, err := plugin.ValidateConfig(raw)
	require.NoError(t, err)
	return validated
}

func makeMinimalPDF(text string) []byte {
	content := ""
	if text != "" {
		content = "BT /F1 12 Tf 72 712 Td (" + text + ") Tj ET"
	}
	objects := []string{
		"<< /Type /Catalog /Pages 2 0 R >>",
		"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
		"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
		fmt.Sprintf("<< /Length %d >>\nstream\n%s\nendstream", len(content), content),
		"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
	}
	var buf bytes.Buffer
	buf.WriteString("%PDF-1.4\n")
	offsets := make([]int, len(objects))
	for i, obj := range objects {
		offsets[i] = buf.Len()
		fmt.Fprintf(&buf, "%d 0 obj\n%s\nendobj\n", i+1, obj)
	}
	xref := buf.Len()
	fmt.Fprintf(&buf, "xref\n0 %d\n0000000000 65535 f \n", len(objects)+1)
	for _, off := range offsets {
		fmt.Fprintf(&buf, "%010d 00000 n \n", off)
	}
	fmt.Fprintf(&buf, "trailer\n<< /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n", len(objects)+1, xref)
	return buf.Bytes()
}

// makeLargeSyntheticPNG produces a valid 512x512 textured RGBA PNG whose encoded
// byte size exceeds the default image-compress minBytes (512000 bytes) while
// remaining highly compressible by lossless WebP and lossy JPEG.
func makeLargeSyntheticPNG(t *testing.T, width, height int) []byte {
	t.Helper()
	img := image.NewRGBA(image.Rect(0, 0, width, height))
	for y := 0; y < height; y++ {
		for x := 0; x < width; x++ {
			r := uint8((x*255)/max(1, width-1) ^ ((y / 16) * 19))
			g := uint8((y*255)/max(1, height-1) ^ ((x / 16) * 23))
			b := uint8(((x + y) * 127) / max(1, width+height-2))
			img.SetRGBA(x, y, color.RGBA{R: r, G: g, B: b, A: 255})
		}
	}
	var buf bytes.Buffer
	enc := png.Encoder{CompressionLevel: png.NoCompression}
	require.NoError(t, enc.Encode(&buf, img))
	return buf.Bytes()
}

func dataURI(mime string, raw []byte) string {
	return "data:" + mime + ";base64," + base64.StdEncoding.EncodeToString(raw)
}

func newOfficialRelayContext(
	t *testing.T,
	path string,
	rawBody []byte,
	modelName string,
	channelType int,
	baseURL string,
	channelKey string,
	setting dto.ChannelSettings,
) (*gin.Context, *httptest.ResponseRecorder) {
	t.Helper()
	w := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(w)
	req := httptest.NewRequest(http.MethodPost, path, bytes.NewReader(rawBody))
	req.Header.Set("Content-Type", "application/json")
	c.Request = req
	storage, err := common.CreateBodyStorage(rawBody)
	require.NoError(t, err)
	c.Set(common.KeyBodyStorage, storage)
	c.Set(common.RequestIdKey, "req-official-e2e")
	c.Set("id", 42)
	c.Set("username", "e2e-user")
	c.Set("token_id", 9)
	c.Set("token_name", "e2e-token")
	common.SetContextKey(c, constant.ContextKeyRequestStartTime, time.Now())
	common.SetContextKey(c, constant.ContextKeyOriginalModel, modelName)
	common.SetContextKey(c, constant.ContextKeyUsingGroup, "default")
	common.SetContextKey(c, constant.ContextKeyChannelId, 301)
	common.SetContextKey(c, constant.ContextKeyChannelType, channelType)
	common.SetContextKey(c, constant.ContextKeyChannelBaseUrl, baseURL)
	common.SetContextKey(c, constant.ContextKeyChannelKey, channelKey)
	common.SetContextKey(c, constant.ContextKeyChannelSetting, setting)
	common.SetContextKey(c, constant.ContextKeyChannelOtherSetting, dto.ChannelOtherSettings{})
	return c, w
}

type officialPipelineResult struct {
	c             *gin.Context
	w             *httptest.ResponseRecorder
	info          *relaycommon.RelayInfo
	ingressSteps  []relaycommon.RequestPluginStep
	ingressRecord []relaycommon.RequestPluginRecord
	apiErr        *types.NewAPIError
}

func runOfficialRelayPipeline(
	t *testing.T,
	format types.RelayFormat,
	relayMode int,
	path string,
	rawBody []byte,
	modelName string,
	channelType int,
	baseURL string,
	channelKey string,
	setting dto.ChannelSettings,
	invokeReport bool,
) officialPipelineResult {
	t.Helper()
	c, w := newOfficialRelayContext(t, path, rawBody, modelName, channelType, baseURL, channelKey, setting)
	res := officialPipelineResult{c: c, w: w}

	ingressSteps, ingressRecord, ingressErr := requestplugin.Ingress(c, format)
	res.ingressSteps = ingressSteps
	res.ingressRecord = ingressRecord
	if ingressErr != nil {
		res.apiErr = ingressErr
		if invokeReport {
			requestplugin.Report(c, format, nil, ingressRecord, ingressErr)
		}
		return res
	}

	// Read the potentially ingress-patched body from storage, mirroring controller.Relay.
	storage, err := common.GetBodyStorage(c)
	require.NoError(t, err)
	patchedBody, err := storage.Bytes()
	require.NoError(t, err)

	var reqObj dto.Request
	switch format {
	case types.RelayFormatOpenAI:
		var r dto.GeneralOpenAIRequest
		require.NoError(t, common.Unmarshal(patchedBody, &r))
		reqObj = &r
	case types.RelayFormatOpenAIResponses:
		var r dto.OpenAIResponsesRequest
		require.NoError(t, common.Unmarshal(patchedBody, &r))
		reqObj = &r
	case types.RelayFormatClaude:
		var r dto.ClaudeRequest
		require.NoError(t, common.Unmarshal(patchedBody, &r))
		reqObj = &r
	case types.RelayFormatGemini:
		var r dto.GeminiChatRequest
		require.NoError(t, common.Unmarshal(patchedBody, &r))
		reqObj = &r
	default:
		require.Failf(t, "unsupported format", "%s", format)
	}

	info, err := relaycommon.GenRelayInfo(c, format, reqObj, nil)
	require.NoError(t, err)
	info.RelayMode = relayMode
	info.SetRequestPluginIngress(ingressSteps, ingressRecord)
	res.info = info

	finishReply := requestplugin.Reply(c, format, info)
	switch format {
	case types.RelayFormatOpenAI:
		res.apiErr = TextHelper(c, info)
	case types.RelayFormatOpenAIResponses:
		res.apiErr = ResponsesHelper(c, info)
	case types.RelayFormatClaude:
		res.apiErr = ClaudeHelper(c, info)
	case types.RelayFormatGemini:
		res.apiErr = GeminiHelper(c, info)
	}
	finishReply()

	if invokeReport {
		requestplugin.Report(c, format, info, ingressRecord, res.apiErr)
	}
	return res
}

func geminiOKJSON() string {
	return `{"candidates":[{"content":{"role":"model","parts":[{"text":"gemini ok"}]},"finishReason":"STOP"}],"usageMetadata":{"promptTokenCount":12,"candidatesTokenCount":6,"totalTokenCount":18}}`
}

func extractSSEPayloads(t *testing.T, raw string) []string {
	t.Helper()
	normalized := strings.ReplaceAll(raw, "\r\n", "\n")
	blocks := strings.Split(normalized, "\n\n")
	var payloads []string
	for _, block := range blocks {
		block = strings.TrimSpace(block)
		if block == "" {
			continue
		}
		var dataLines []string
		for _, line := range strings.Split(block, "\n") {
			if strings.HasPrefix(line, ":") {
				continue
			}
			field, value, found := strings.Cut(line, ":")
			require.True(t, found, "malformed SSE line: %q", line)
			if field == "data" {
				dataLines = append(dataLines, strings.TrimPrefix(value, " "))
			}
		}
		if len(dataLines) > 0 {
			payloads = append(payloads, strings.Join(dataLines, "\n"))
		}
	}
	return payloads
}

// -----------------------------------------------------------------------------
// 1. param-override (unmodified official rc.52)
// -----------------------------------------------------------------------------

func TestOfficialParamOverrideE2E(t *testing.T) {
	setupOfficialPluginEnv(t)
	plugin := loadOfficialPlugin(t, "param-override")

	var lastBody []byte
	var lastHeaders http.Header
	var upstreamHits atomic.Int32
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		upstreamHits.Add(1)
		body, err := io.ReadAll(r.Body)
		require.NoError(t, err)
		lastBody = body
		lastHeaders = r.Header.Clone()
		w.Header().Set("Content-Type", "application/json")
		_, _ = io.WriteString(w, chatOKJSON("gpt-4o-mini"))
	}))
	t.Cleanup(upstream.Close)

	const upstreamSecret = "sk-upstream-param-override-secret"

	t.Run("conditional override modifies body and sets business header without touching Authorization", func(t *testing.T) {
		upstreamHits.Store(0)
		cfg := validatePluginConfig(t, plugin, map[string]any{
			"override": map[string]any{
				"operations": []map[string]any{
					{
						"path":  "temperature",
						"mode":  "set",
						"value": 0.35,
						"conditions": []map[string]any{
							{"path": "model", "mode": "prefix", "value": "gpt-"},
						},
					},
					{
						"path": "metadata",
						"mode": "delete",
					},
					{
						"path":  "X-Request-Source",
						"mode":  "set_header",
						"value": "official-param-override",
					},
				},
			},
		})
		installOfficialInstances(t, request_plugin_setting.Instance{
			ID:      "rp_param_override_1",
			Name:    "Param Override",
			Plugin:  "param-override",
			Enabled: true,
			Global:  true,
			Config:  cfg,
		})

		rawBody := []byte(`{"model":"gpt-4o-mini","temperature":0.9,"metadata":{"trace":"drop-me"},"messages":[{"role":"user","content":"hello"}]}`)
		res := runOfficialRelayPipeline(
			t,
			types.RelayFormatOpenAI,
			relayconstant.RelayModeChatCompletions,
			"/v1/chat/completions",
			rawBody,
			"gpt-4o-mini",
			constant.ChannelTypeOpenAI,
			upstream.URL,
			upstreamSecret,
			dto.ChannelSettings{},
			false,
		)
		require.Nil(t, res.apiErr)
		assert.Equal(t, int32(1), upstreamHits.Load())
		assert.Equal(t, 0.35, gjson.GetBytes(lastBody, "temperature").Float())
		assert.False(t, gjson.GetBytes(lastBody, "metadata").Exists())
		assert.Equal(t, "official-param-override", lastHeaders.Get("X-Request-Source"))
		assert.Equal(t, "Bearer "+upstreamSecret, lastHeaders.Get("Authorization"))
	})

	t.Run("attempting to set protected Authorization header fails closed without reaching upstream", func(t *testing.T) {
		upstreamHits.Store(0)
		cfg := validatePluginConfig(t, plugin, map[string]any{
			"override": map[string]any{
				"operations": []map[string]any{
					{
						"path":  "Authorization",
						"mode":  "set_header",
						"value": "Bearer hijacked-key",
					},
				},
			},
		})
		installOfficialInstances(t, request_plugin_setting.Instance{
			ID:      "rp_param_override_auth",
			Name:    "Param Override Auth Block",
			Plugin:  "param-override",
			Enabled: true,
			Global:  true,
			Config:  cfg,
		})

		rawBody := []byte(`{"model":"gpt-4o-mini","messages":[{"role":"user","content":"hello"}]}`)
		res := runOfficialRelayPipeline(
			t,
			types.RelayFormatOpenAI,
			relayconstant.RelayModeChatCompletions,
			"/v1/chat/completions",
			rawBody,
			"gpt-4o-mini",
			constant.ChannelTypeOpenAI,
			upstream.URL,
			upstreamSecret,
			dto.ChannelSettings{},
			false,
		)
		require.NotNil(t, res.apiErr)
		assert.Equal(t, int32(0), upstreamHits.Load(), "protected header override must never reach upstream")
		assert.True(t, types.IsSkipRetryError(res.apiErr))
	})

	t.Run("array prepend next to inline base64 image preserves real base64 bytes verbatim", func(t *testing.T) {
		upstreamHits.Store(0)
		pngDataURL := makeIntegrationPNGDataURL(t)
		cfg := validatePluginConfig(t, plugin, map[string]any{
			"override": map[string]any{
				"operations": []map[string]any{
					{
						"path":  "messages",
						"mode":  "prepend",
						"value": map[string]any{"role": "system", "content": "Always answer briefly."},
					},
				},
			},
		})
		installOfficialInstances(t, request_plugin_setting.Instance{
			ID:      "rp_param_override_prepend",
			Name:    "Param Override Prepend",
			Plugin:  "param-override",
			Enabled: true,
			Global:  true,
			Config:  cfg,
		})

		rawBody, err := common.Marshal(map[string]any{
			"model": "gpt-4o-mini",
			"messages": []map[string]any{
				{
					"role": "user",
					"content": []map[string]any{
						{"type": "text", "text": "What is in this image?"},
						{"type": "image_url", "image_url": map[string]any{"url": pngDataURL}},
					},
				},
			},
		})
		require.NoError(t, err)

		res := runOfficialRelayPipeline(
			t,
			types.RelayFormatOpenAI,
			relayconstant.RelayModeChatCompletions,
			"/v1/chat/completions",
			rawBody,
			"gpt-4o-mini",
			constant.ChannelTypeOpenAI,
			upstream.URL,
			upstreamSecret,
			dto.ChannelSettings{},
			false,
		)
		require.Nil(t, res.apiErr)
		assert.Equal(t, int32(1), upstreamHits.Load())
		assert.Equal(t, "system", gjson.GetBytes(lastBody, "messages.0.role").String())
		assert.Equal(t, "Always answer briefly.", gjson.GetBytes(lastBody, "messages.0.content").String())
		assert.Equal(t, "user", gjson.GetBytes(lastBody, "messages.1.role").String())
		assert.Equal(t, pngDataURL, gjson.GetBytes(lastBody, "messages.1.content.1.image_url.url").String())
		assert.NotContains(t, string(lastBody), "[media:0]")
	})

	t.Run("return_error rejects with HTTP 400 request_rejected normalized code and SkipRetry", func(t *testing.T) {
		upstreamHits.Store(0)
		cfg := validatePluginConfig(t, plugin, map[string]any{
			"override": map[string]any{
				"operations": []map[string]any{
					{
						"mode": "return_error",
						"value": map[string]any{
							"code":    "Policy.Blocked_Model",
							"message": "This model is disallowed by global policy",
						},
						"conditions": []map[string]any{
							{"path": "model", "mode": "full", "value": "gpt-4o-mini"},
						},
					},
				},
			},
		})
		installOfficialInstances(t, request_plugin_setting.Instance{
			ID:      "rp_param_override_reject",
			Name:    "Param Override Reject",
			Plugin:  "param-override",
			Enabled: true,
			Global:  true,
			Config:  cfg,
		})

		rawBody := []byte(`{"model":"gpt-4o-mini","messages":[{"role":"user","content":"blocked"}]}`)
		res := runOfficialRelayPipeline(
			t,
			types.RelayFormatOpenAI,
			relayconstant.RelayModeChatCompletions,
			"/v1/chat/completions",
			rawBody,
			"gpt-4o-mini",
			constant.ChannelTypeOpenAI,
			upstream.URL,
			upstreamSecret,
			dto.ChannelSettings{},
			false,
		)
		require.NotNil(t, res.apiErr)
		assert.Equal(t, int32(0), upstreamHits.Load())
		assert.Equal(t, http.StatusBadRequest, res.apiErr.StatusCode)
		assert.Equal(t, types.ErrorCodeRequestRejected, res.apiErr.GetErrorCode())
		assert.True(t, types.IsSkipRetryError(res.apiErr))
		assert.Contains(t, res.apiErr.Error(), "policy.blocked_model")
		assert.Contains(t, res.apiErr.ToOpenAIError().Message, "policy.blocked_model")
		assert.Contains(t, res.apiErr.Error(), "This model is disallowed by global policy")
	})
}

// -----------------------------------------------------------------------------
// 2. request-filter (unmodified official rc.52)
// -----------------------------------------------------------------------------

func TestOfficialRequestFilterE2E(t *testing.T) {
	setupOfficialPluginEnv(t)
	plugin := loadOfficialPlugin(t, "request-filter")

	t.Run("validateConfig rejects invalid regex rule", func(t *testing.T) {
		badCfg, err := common.Marshal(map[string]any{
			"rules": []map[string]any{
				{"pattern": "[unterminated-group", "type": "regex", "id": "bad-regex"},
			},
		})
		require.NoError(t, err)
		_, err = plugin.ValidateConfig(badCfg)
		require.Error(t, err)
		assert.Contains(t, err.Error(), "bad-regex")
	})

	var upstreamHits atomic.Int32
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		upstreamHits.Add(1)
		body, err := io.ReadAll(r.Body)
		require.NoError(t, err)
		if gjson.GetBytes(body, "stream").Bool() {
			w.Header().Set("Content-Type", "text/event-stream")
			flusher, _ := w.(http.Flusher)
			chunks := []string{
				`data: {"id":"chatcmpl_rf","object":"chat.completion.chunk","created":1,"model":"gpt-4o-mini","choices":[{"index":0,"delta":{"role":"assistant","content":"Welcome, here is a "},"finish_reason":null}]}`,
				`data: {"id":"chatcmpl_rf","object":"chat.completion.chunk","created":1,"model":"gpt-4o-mini","choices":[{"index":0,"delta":{"content":"forbid"},"finish_reason":null}]}`,
				`data: {"id":"chatcmpl_rf","object":"chat.completion.chunk","created":1,"model":"gpt-4o-mini","choices":[{"index":0,"delta":{"content":"den secret tail."},"finish_reason":null}]}`,
				`data: {"id":"chatcmpl_rf","object":"chat.completion.chunk","created":1,"model":"gpt-4o-mini","choices":[{"index":0,"delta":{},"finish_reason":"stop"}],"usage":{"prompt_tokens":11,"completion_tokens":9,"total_tokens":20}}`,
				`data: [DONE]`,
			}
			for _, chunk := range chunks {
				_, _ = io.WriteString(w, chunk+"\n\n")
				if flusher != nil {
					flusher.Flush()
				}
			}
			return
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = io.WriteString(w, chatOKJSON("gpt-4o-mini"))
	}))
	t.Cleanup(upstream.Close)

	t.Run("keywords reject matching request at ingress and pass clean request to upstream", func(t *testing.T) {
		cfg := validatePluginConfig(t, plugin, map[string]any{
			"keywords":              "Project Apollo\ninternal use only",
			"keywordsCaseSensitive": false,
			"message":               "Blocked by keyword policy",
		})
		installOfficialInstances(t, request_plugin_setting.Instance{
			ID:      "rp_filter_kw",
			Name:    "Keyword Filter",
			Plugin:  "request-filter",
			Enabled: true,
			Global:  true,
			Config:  cfg,
		})

		upstreamHits.Store(0)
		blocked := runOfficialRelayPipeline(
			t,
			types.RelayFormatOpenAI,
			relayconstant.RelayModeChatCompletions,
			"/v1/chat/completions",
			[]byte(`{"model":"gpt-4o-mini","messages":[{"role":"user","content":"Tell me about project apollo roadmap"}]}`),
			"gpt-4o-mini",
			constant.ChannelTypeOpenAI,
			upstream.URL,
			"sk-upstream",
			dto.ChannelSettings{},
			false,
		)
		require.NotNil(t, blocked.apiErr)
		assert.Equal(t, int32(0), upstreamHits.Load())
		assert.Equal(t, http.StatusBadRequest, blocked.apiErr.StatusCode)
		assert.Equal(t, types.ErrorCodeRequestRejected, blocked.apiErr.GetErrorCode())
		assert.True(t, types.IsSkipRetryError(blocked.apiErr))
		assert.Contains(t, blocked.apiErr.Error(), "request_filtered")
		assert.Contains(t, blocked.apiErr.Error(), "Blocked by keyword policy")
		require.NotEmpty(t, blocked.ingressSteps)
		assert.Equal(t, "keywords", blocked.ingressSteps[0].RuleID)

		clean := runOfficialRelayPipeline(
			t,
			types.RelayFormatOpenAI,
			relayconstant.RelayModeChatCompletions,
			"/v1/chat/completions",
			[]byte(`{"model":"gpt-4o-mini","messages":[{"role":"user","content":"Summarize the public weather forecast."}]}`),
			"gpt-4o-mini",
			constant.ChannelTypeOpenAI,
			upstream.URL,
			"sk-upstream",
			dto.ChannelSettings{},
			false,
		)
		require.Nil(t, clean.apiErr)
		assert.Equal(t, int32(1), upstreamHits.Load())
	})

	t.Run("case-insensitive regex detects inline text attachment and real PDF attachment at ingress", func(t *testing.T) {
		cfg := validatePluginConfig(t, plugin, map[string]any{
			"rules": []map[string]any{
				{"pattern": `(?i)top[\s_-]+secret`, "type": "regex", "id": "classified-doc"},
			},
		})
		installOfficialInstances(t, request_plugin_setting.Instance{
			ID:      "rp_filter_att",
			Name:    "Attachment Filter",
			Plugin:  "request-filter",
			Enabled: true,
			Global:  true,
			Config:  cfg,
		})

		// Inline text attachment via OpenAI Responses input_file data URL.
		textURI := dataURI("text/plain", []byte("Memo header: TOP-SECRET Q4 forecast"))
		txtBody, err := common.Marshal(map[string]any{
			"model": "gpt-4o-mini",
			"input": []map[string]any{
				{
					"type": "message",
					"role": "user",
					"content": []map[string]any{
						{"type": "input_text", "text": "Please summarize the attached note."},
						{"type": "input_file", "filename": "note.txt", "file_data": textURI},
					},
				},
			},
		})
		require.NoError(t, err)
		upstreamHits.Store(0)
		txtRes := runOfficialRelayPipeline(
			t,
			types.RelayFormatOpenAIResponses,
			relayconstant.RelayModeResponses,
			"/v1/responses",
			txtBody,
			"gpt-4o-mini",
			constant.ChannelTypeOpenAI,
			upstream.URL,
			"sk-upstream",
			dto.ChannelSettings{},
			false,
		)
		require.NotNil(t, txtRes.apiErr)
		assert.Equal(t, int32(0), upstreamHits.Load())
		assert.Equal(t, http.StatusBadRequest, txtRes.apiErr.StatusCode)
		assert.Contains(t, txtRes.apiErr.Error(), "request_filtered")
		require.NotEmpty(t, txtRes.ingressSteps)
		assert.Equal(t, "classified-doc", txtRes.ingressSteps[0].RuleID)

		// Real minimal valid PDF attachment via Claude base64 document block.
		pdfBytes := makeMinimalPDF("Confidential TOP SECRET Budget 2026")
		pdfBody, err := common.Marshal(map[string]any{
			"model":      "claude-sonnet-4-5",
			"max_tokens": 128,
			"messages": []map[string]any{
				{
					"role": "user",
					"content": []map[string]any{
						{"type": "text", "text": "Review this PDF."},
						{
							"type": "document",
							"source": map[string]any{
								"type":       "base64",
								"media_type": "application/pdf",
								"data":       base64.StdEncoding.EncodeToString(pdfBytes),
							},
						},
					},
				},
			},
		})
		require.NoError(t, err)
		pdfRes := runOfficialRelayPipeline(
			t,
			types.RelayFormatClaude,
			relayconstant.Path2RelayMode("/v1/messages"),
			"/v1/messages",
			pdfBody,
			"claude-sonnet-4-5",
			constant.ChannelTypeAnthropic,
			upstream.URL,
			"sk-upstream",
			dto.ChannelSettings{},
			false,
		)
		require.NotNil(t, pdfRes.apiErr)
		assert.Equal(t, int32(0), upstreamHits.Load())
		assert.Equal(t, http.StatusBadRequest, pdfRes.apiErr.StatusCode)
		assert.Contains(t, pdfRes.apiErr.Error(), "request_filtered")
		require.NotEmpty(t, pdfRes.ingressRecord)
		require.NotEmpty(t, pdfRes.ingressRecord[0].Attachments)
		assert.Equal(t, "checked", pdfRes.ingressRecord[0].Attachments[0].Status)
	})

	t.Run("streaming SSE reply holds split chunks and emits clean SSE stop frame while preserving usage", func(t *testing.T) {
		cfg := validatePluginConfig(t, plugin, map[string]any{
			"rules": []map[string]any{
				{"pattern": "forbidden", "type": "keyword", "id": "ban-forbidden"},
			},
			"message": "Reply blocked by filter",
			"replies": true,
		})
		installOfficialInstances(t, request_plugin_setting.Instance{
			ID:      "rp_filter_reply",
			Name:    "Reply Filter",
			Plugin:  "request-filter",
			Enabled: true,
			Global:  true,
			Config:  cfg,
		})

		upstreamHits.Store(0)
		res := runOfficialRelayPipeline(
			t,
			types.RelayFormatOpenAI,
			relayconstant.RelayModeChatCompletions,
			"/v1/chat/completions",
			[]byte(`{"model":"gpt-4o-mini","stream":true,"messages":[{"role":"user","content":"say something"}]}`),
			"gpt-4o-mini",
			constant.ChannelTypeOpenAI,
			upstream.URL,
			"sk-upstream",
			dto.ChannelSettings{},
			false,
		)
		require.Nil(t, res.apiErr)
		assert.Equal(t, int32(1), upstreamHits.Load())

		bodyText := res.w.Body.String()
		assert.NotContains(t, bodyText, "forbidden", "split banned word must not leak to client")
		payloads := extractSSEPayloads(t, bodyText)
		require.NotEmpty(t, payloads)
		assert.Equal(t, "[DONE]", payloads[len(payloads)-1])

		// Every non-[DONE] SSE payload must be valid JSON, and one must be the clean error frame.
		foundErrorFrame := false
		for _, payload := range payloads {
			if payload == "[DONE]" {
				continue
			}
			require.True(t, gjson.Valid(payload), "SSE payload must be valid JSON: %s", payload)
			if gjson.Get(payload, "error").Exists() {
				foundErrorFrame = true
				assert.Contains(t, gjson.Get(payload, "error.message").String(), "request_filtered")
				assert.Contains(t, gjson.Get(payload, "error.message").String(), "Reply blocked by filter")
			}
		}
		assert.True(t, foundErrorFrame, "stopped stream must emit clean SSE error frame")

		// Verify consume log / usage was recorded despite mid-stream stop.
		consumeLog, ok := common.GetContextKeyType[*model.RecordConsumeLogParams](res.c, constant.ContextKeyConsumeLog)
		require.True(t, ok)
		require.NotNil(t, consumeLog)
		assert.Greater(t, consumeLog.PromptTokens+consumeLog.CompletionTokens, 0, "billing usage must be preserved on stopped stream")
	})
}

// -----------------------------------------------------------------------------
// 3. request-redact (unmodified official rc.52)
// -----------------------------------------------------------------------------

func TestOfficialRequestRedactE2E(t *testing.T) {
	setupOfficialPluginEnv(t)
	plugin := loadOfficialPlugin(t, "request-redact")

	var lastBody []byte
	var upstreamHits atomic.Int32
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		upstreamHits.Add(1)
		body, err := io.ReadAll(r.Body)
		require.NoError(t, err)
		lastBody = body
		if gjson.GetBytes(body, "stream").Bool() {
			w.Header().Set("Content-Type", "text/event-stream")
			flusher, _ := w.(http.Flusher)
			chunks := []string{
				`data: {"id":"chatcmpl_rr","object":"chat.completion.chunk","created":1,"model":"gpt-4o-mini","choices":[{"index":0,"delta":{"role":"assistant","content":"Email me at alice."},"finish_reason":null}]}`,
				`data: {"id":"chatcmpl_rr","object":"chat.completion.chunk","created":1,"model":"gpt-4o-mini","choices":[{"index":0,"delta":{"content":"smith@example.com or call 138"},"finish_reason":null}]}`,
				`data: {"id":"chatcmpl_rr","object":"chat.completion.chunk","created":1,"model":"gpt-4o-mini","choices":[{"index":0,"delta":{"content":"12345678 soon."},"finish_reason":null}]}`,
				`data: {"id":"chatcmpl_rr","object":"chat.completion.chunk","created":1,"model":"gpt-4o-mini","choices":[{"index":0,"delta":{},"finish_reason":"stop"}],"usage":{"prompt_tokens":14,"completion_tokens":18,"total_tokens":32}}`,
				`data: [DONE]`,
			}
			for _, chunk := range chunks {
				_, _ = io.WriteString(w, chunk+"\n\n")
				if flusher != nil {
					flusher.Flush()
				}
			}
			return
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = io.WriteString(w, chatOKJSON("gpt-4o-mini"))
	}))
	t.Cleanup(upstream.Close)

	const (
		rawEmail  = "alice.smith@example.com"
		rawPhone  = "13812345678"
		rawAPIKey = "sk-AbCdEf1234567890GhIjKlMn"
		rawBearer = "Bearer TokEn1234567890AbCdEfGhIj"
	)

	t.Run("redacts email phone and api key at ingress keeping Bearer prefix and zero PII in logs", func(t *testing.T) {
		cfg := validatePluginConfig(t, plugin, map[string]any{})
		installOfficialInstances(t, request_plugin_setting.Instance{
			ID:      "rp_redact_1",
			Name:    "PII Redact",
			Plugin:  "request-redact",
			Enabled: true,
			Global:  true,
			Config:  cfg,
		})

		upstreamHits.Store(0)
		prompt := fmt.Sprintf("Contact %s or %s using %s and %s now.", rawEmail, rawPhone, rawAPIKey, rawBearer)
		rawBody, err := common.Marshal(map[string]any{
			"model":    "gpt-4o-mini",
			"messages": []map[string]any{{"role": "user", "content": prompt}},
		})
		require.NoError(t, err)

		res := runOfficialRelayPipeline(
			t,
			types.RelayFormatOpenAI,
			relayconstant.RelayModeChatCompletions,
			"/v1/chat/completions",
			rawBody,
			"gpt-4o-mini",
			constant.ChannelTypeOpenAI,
			upstream.URL,
			"sk-upstream",
			dto.ChannelSettings{},
			false,
		)
		require.Nil(t, res.apiErr)
		assert.Equal(t, int32(1), upstreamHits.Load())

		sentContent := gjson.GetBytes(lastBody, "messages.0.content").String()
		assert.Equal(t, "Contact [REDACTED] or [REDACTED] using [REDACTED] and Bearer [REDACTED] now.", sentContent)
		for _, secret := range []string{rawEmail, rawPhone, rawAPIKey, "TokEn1234567890AbCdEfGhIj"} {
			assert.NotContains(t, string(lastBody), secret)
		}

		// Verify findings recorded rule/category/count cleanly.
		require.NotEmpty(t, res.ingressRecord)
		byRule := map[string]relaycommon.RequestPluginFinding{}
		for _, f := range res.ingressRecord[0].Findings {
			byRule[f.Rule] = f
		}
		assert.Equal(t, relaycommon.RequestPluginFinding{Rule: "email", Category: "email", Count: 1}, byRule["email"])
		assert.Equal(t, relaycommon.RequestPluginFinding{Rule: "phone", Category: "phone", Count: 1}, byRule["phone"])
		assert.Equal(t, relaycommon.RequestPluginFinding{Rule: "api_key", Category: "api_key", Count: 2}, byRule["api_key"])

		// Verify zero original PII in audit steps, records, or consume log other info.
		consumeLog, ok := common.GetContextKeyType[*model.RecordConsumeLogParams](res.c, constant.ContextKeyConsumeLog)
		require.True(t, ok)
		serializedLog, err := common.Marshal(map[string]any{
			"steps":  res.info.RequestPluginSteps,
			"record": res.info.RequestPluginRecord,
			"other":  consumeLog.Other,
		})
		require.NoError(t, err)
		for _, secret := range []string{rawEmail, rawPhone, rawAPIKey, "TokEn1234567890AbCdEfGhIj"} {
			assert.NotContains(t, string(serializedLog), secret, "logs must never contain original PII")
		}
	})

	t.Run("inline text attachment rewritten via media.text and PDF handled per finalCheck", func(t *testing.T) {
		// 1) Inline text attachment rewritten cleanly.
		cfgReject := validatePluginConfig(t, plugin, map[string]any{"finalCheck": "reject"})
		installOfficialInstances(t, request_plugin_setting.Instance{
			ID:      "rp_redact_att_reject",
			Name:    "Redact Attach Reject",
			Plugin:  "request-redact",
			Enabled: true,
			Global:  true,
			Config:  cfgReject,
		})

		textURI := dataURI("text/plain", []byte("Owner email is "+rawEmail+" end."))
		txtBody, err := common.Marshal(map[string]any{
			"model": "gpt-4o-mini",
			"input": []map[string]any{
				{
					"type": "message",
					"role": "user",
					"content": []map[string]any{
						{"type": "input_text", "text": "Read attachment."},
						{"type": "input_file", "filename": "contact.txt", "file_data": textURI},
					},
				},
			},
		})
		require.NoError(t, err)

		responsesUpstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			upstreamHits.Add(1)
			lastBody, _ = io.ReadAll(r.Body)
			w.Header().Set("Content-Type", "application/json")
			_, _ = io.WriteString(w, responsesOKJSON("gpt-4o-mini"))
		}))
		t.Cleanup(responsesUpstream.Close)

		upstreamHits.Store(0)
		txtRes := runOfficialRelayPipeline(
			t,
			types.RelayFormatOpenAIResponses,
			relayconstant.RelayModeResponses,
			"/v1/responses",
			txtBody,
			"gpt-4o-mini",
			constant.ChannelTypeOpenAI,
			responsesUpstream.URL,
			"sk-upstream",
			dto.ChannelSettings{},
			false,
		)
		require.Nil(t, txtRes.apiErr)
		assert.Equal(t, int32(1), upstreamHits.Load())
		gotFileData := gjson.GetBytes(lastBody, "input.0.content.1.file_data").String()
		require.True(t, strings.HasPrefix(gotFileData, "data:text/plain;base64,"))
		decoded, err := base64.StdEncoding.DecodeString(strings.TrimPrefix(gotFileData, "data:text/plain;base64,"))
		require.NoError(t, err)
		assert.Equal(t, "Owner email is [REDACTED] end.", string(decoded))
		require.NotEmpty(t, txtRes.ingressRecord)
		require.NotEmpty(t, txtRes.ingressRecord[0].Attachments)
		assert.True(t, txtRes.ingressRecord[0].Attachments[0].Rewritten)

		// 2) PDF attachment rejected when finalCheck="reject".
		pdfBytes := makeMinimalPDF("Contact " + rawEmail)
		pdfURI := dataURI("application/pdf", pdfBytes)
		pdfBody, err := common.Marshal(map[string]any{
			"model": "gpt-4o-mini",
			"input": []map[string]any{
				{
					"type": "message",
					"role": "user",
					"content": []map[string]any{
						{"type": "input_text", "text": "Read PDF."},
						{"type": "input_file", "filename": "contact.pdf", "file_data": pdfURI},
					},
				},
			},
		})
		require.NoError(t, err)

		upstreamHits.Store(0)
		pdfRejected := runOfficialRelayPipeline(
			t,
			types.RelayFormatOpenAIResponses,
			relayconstant.RelayModeResponses,
			"/v1/responses",
			pdfBody,
			"gpt-4o-mini",
			constant.ChannelTypeOpenAI,
			responsesUpstream.URL,
			"sk-upstream",
			dto.ChannelSettings{},
			false,
		)
		require.NotNil(t, pdfRejected.apiErr)
		assert.Equal(t, int32(0), upstreamHits.Load())
		assert.Equal(t, http.StatusBadRequest, pdfRejected.apiErr.StatusCode)
		assert.Contains(t, pdfRejected.apiErr.Error(), "sensitive_content")

		// 3) PDF attachment forwarded unchanged and marked not_rewritable when finalCheck="off".
		cfgOff := validatePluginConfig(t, plugin, map[string]any{"finalCheck": "off"})
		installOfficialInstances(t, request_plugin_setting.Instance{
			ID:      "rp_redact_att_off",
			Name:    "Redact Attach Off",
			Plugin:  "request-redact",
			Enabled: true,
			Global:  true,
			Config:  cfgOff,
		})

		upstreamHits.Store(0)
		pdfAllowed := runOfficialRelayPipeline(
			t,
			types.RelayFormatOpenAIResponses,
			relayconstant.RelayModeResponses,
			"/v1/responses",
			pdfBody,
			"gpt-4o-mini",
			constant.ChannelTypeOpenAI,
			responsesUpstream.URL,
			"sk-upstream",
			dto.ChannelSettings{},
			false,
		)
		require.Nil(t, pdfAllowed.apiErr)
		assert.Equal(t, int32(1), upstreamHits.Load())
		assert.Equal(t, pdfURI, gjson.GetBytes(lastBody, "input.0.content.1.file_data").String(), "PDF must be forwarded unchanged when finalCheck=off")
		require.NotEmpty(t, pdfAllowed.ingressRecord)
		require.NotEmpty(t, pdfAllowed.ingressRecord[0].Attachments)
		assert.Equal(t, "unchecked", pdfAllowed.ingressRecord[0].Attachments[0].Status)
		assert.Equal(t, "not_rewritable", pdfAllowed.ingressRecord[0].Attachments[0].Reason)
	})

	t.Run("streaming SSE reply masks split PII with *** preserving framing DONE and billing usage", func(t *testing.T) {
		cfg := validatePluginConfig(t, plugin, map[string]any{
			"replies": true,
		})
		installOfficialInstances(t, request_plugin_setting.Instance{
			ID:      "rp_redact_reply",
			Name:    "Redact Reply",
			Plugin:  "request-redact",
			Enabled: true,
			Global:  true,
			Config:  cfg,
		})

		upstreamHits.Store(0)
		res := runOfficialRelayPipeline(
			t,
			types.RelayFormatOpenAI,
			relayconstant.RelayModeChatCompletions,
			"/v1/chat/completions",
			[]byte(`{"model":"gpt-4o-mini","stream":true,"messages":[{"role":"user","content":"how can I contact you?"}]}`),
			"gpt-4o-mini",
			constant.ChannelTypeOpenAI,
			upstream.URL,
			"sk-upstream",
			dto.ChannelSettings{},
			false,
		)
		require.Nil(t, res.apiErr)
		assert.Equal(t, int32(1), upstreamHits.Load())

		bodyText := res.w.Body.String()
		assert.NotContains(t, bodyText, rawEmail)
		assert.NotContains(t, bodyText, rawPhone)

		payloads := extractSSEPayloads(t, bodyText)
		require.NotEmpty(t, payloads)
		assert.Equal(t, "[DONE]", payloads[len(payloads)-1])

		var combined strings.Builder
		for _, payload := range payloads {
			if payload == "[DONE]" {
				continue
			}
			require.True(t, gjson.Valid(payload), "SSE payload must be valid JSON: %s", payload)
			combined.WriteString(gjson.Get(payload, "choices.0.delta.content").String())
		}
		assert.Equal(t, "Email me at *** or call *** soon.", combined.String())

		// Billing usage must be preserved from upstream SSE usage chunk.
		consumeLog, ok := common.GetContextKeyType[*model.RecordConsumeLogParams](res.c, constant.ContextKeyConsumeLog)
		require.True(t, ok)
		require.NotNil(t, consumeLog)
		assert.Equal(t, 14, consumeLog.PromptTokens)
		assert.Equal(t, 18, consumeLog.CompletionTokens)

		// Reply masking stats recorded.
		foundReplyRecord := false
		for _, rec := range res.info.RequestPluginRecord {
			if rec.Stage == requestplugin.StageReply {
				foundReplyRecord = true
				assert.Equal(t, 2, rec.Masked)
			}
		}
		assert.True(t, foundReplyRecord)
	})
}

// -----------------------------------------------------------------------------
// 4. image-compress (unmodified official rc.52)
// -----------------------------------------------------------------------------

func TestOfficialImageCompressE2E(t *testing.T) {
	setupOfficialPluginEnv(t)
	plugin := loadOfficialPlugin(t, "image-compress")

	largePNG := makeLargeSyntheticPNG(t, 512, 512)
	require.GreaterOrEqual(t, len(largePNG), 512000, "synthetic PNG must trigger default minBytes=512000")
	largePNGURL := dataURI("image/png", largePNG)

	var lastBody []byte
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var err error
		lastBody, err = io.ReadAll(r.Body)
		require.NoError(t, err)
		w.Header().Set("Content-Type", "application/json")
		_, _ = io.WriteString(w, chatOKJSON("gpt-4o-mini"))
	}))
	t.Cleanup(upstream.Close)

	makeImageReqBody := func(t *testing.T) []byte {
		t.Helper()
		b, err := common.Marshal(map[string]any{
			"model": "gpt-4o-mini",
			"messages": []map[string]any{
				{
					"role": "user",
					"content": []map[string]any{
						{"type": "text", "text": "Describe this picture."},
						{"type": "image_url", "image_url": map[string]any{"url": largePNGURL}},
					},
				},
			},
		})
		require.NoError(t, err)
		return b
	}

	t.Run("default lossless mode re-encodes PNG to strictly smaller valid WebP", func(t *testing.T) {
		cfg := validatePluginConfig(t, plugin, map[string]any{})
		installOfficialInstances(t, request_plugin_setting.Instance{
			ID:      "rp_img_lossless",
			Name:    "Image Lossless",
			Plugin:  "image-compress",
			Enabled: true,
			Global:  true,
			Config:  cfg,
		})

		res := runOfficialRelayPipeline(
			t,
			types.RelayFormatOpenAI,
			relayconstant.RelayModeChatCompletions,
			"/v1/chat/completions",
			makeImageReqBody(t),
			"gpt-4o-mini",
			constant.ChannelTypeOpenAI,
			upstream.URL,
			"sk-upstream",
			dto.ChannelSettings{},
			false,
		)
		require.Nil(t, res.apiErr)

		gotURL := gjson.GetBytes(lastBody, "messages.0.content.1.image_url.url").String()
		require.True(t, strings.HasPrefix(gotURL, "data:image/webp;base64,"), "expected lossless WebP data URL, got prefix %q", gotURL[:min(32, len(gotURL))])
		webpBytes, err := base64.StdEncoding.DecodeString(strings.TrimPrefix(gotURL, "data:image/webp;base64,"))
		require.NoError(t, err)
		assert.Less(t, len(webpBytes), len(largePNG), "lossless WebP must be strictly smaller than original PNG")

		decoded, err := xwebp.Decode(bytes.NewReader(webpBytes))
		require.NoError(t, err, "upstream WebP must decode cleanly")
		assert.Equal(t, 512, decoded.Bounds().Dx())
		assert.Equal(t, 512, decoded.Bounds().Dy())
	})

	t.Run("lossy mode with maxSide 128 quality 70 format jpeg resizes and shrinks image", func(t *testing.T) {
		cfg := validatePluginConfig(t, plugin, map[string]any{
			"mode":    "lossy",
			"maxSide": 128,
			"quality": 70,
			"format":  "jpeg",
		})
		installOfficialInstances(t, request_plugin_setting.Instance{
			ID:      "rp_img_lossy",
			Name:    "Image Lossy",
			Plugin:  "image-compress",
			Enabled: true,
			Global:  true,
			Config:  cfg,
		})

		res := runOfficialRelayPipeline(
			t,
			types.RelayFormatOpenAI,
			relayconstant.RelayModeChatCompletions,
			"/v1/chat/completions",
			makeImageReqBody(t),
			"gpt-4o-mini",
			constant.ChannelTypeOpenAI,
			upstream.URL,
			"sk-upstream",
			dto.ChannelSettings{},
			false,
		)
		require.Nil(t, res.apiErr)

		gotURL := gjson.GetBytes(lastBody, "messages.0.content.1.image_url.url").String()
		require.True(t, strings.HasPrefix(gotURL, "data:image/jpeg;base64,"), "expected JPEG data URL, got prefix %q", gotURL[:min(32, len(gotURL))])
		jpgBytes, err := base64.StdEncoding.DecodeString(strings.TrimPrefix(gotURL, "data:image/jpeg;base64,"))
		require.NoError(t, err)
		assert.Less(t, len(jpgBytes), len(largePNG), "lossy JPEG must be strictly smaller than original PNG")

		decoded, err := jpeg.Decode(bytes.NewReader(jpgBytes))
		require.NoError(t, err, "upstream JPEG must decode cleanly")
		assert.LessOrEqual(t, decoded.Bounds().Dx(), 128)
		assert.LessOrEqual(t, decoded.Bounds().Dy(), 128)
	})
}

// -----------------------------------------------------------------------------
// 5. auto-reasoning (unmodified official rc.52)
// -----------------------------------------------------------------------------

func TestOfficialAutoReasoningE2E(t *testing.T) {
	setupOfficialPluginEnv(t)
	plugin := loadOfficialPlugin(t, "auto-reasoning")

	var lastBody []byte
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var err error
		lastBody, err = io.ReadAll(r.Body)
		require.NoError(t, err)
		w.Header().Set("Content-Type", "application/json")
		switch {
		case strings.Contains(r.URL.Path, "/responses"):
			_, _ = io.WriteString(w, responsesOKJSON("gpt-5"))
		case strings.Contains(r.URL.Path, "/messages"):
			_, _ = io.WriteString(w, claudeOKJSON("claude-sonnet-4-5"))
		case strings.Contains(r.URL.Path, ":generateContent"):
			_, _ = io.WriteString(w, geminiOKJSON())
		default:
			_, _ = io.WriteString(w, chatOKJSON("gpt-5"))
		}
	}))
	t.Cleanup(upstream.Close)

	installDefaultAutoReasoning := func(t *testing.T, extra map[string]any) {
		t.Helper()
		cfgMap := map[string]any{
			"rules": []map[string]any{
				{"minTools": 1, "effort": "high"},
				{"hasImages": true, "effort": "medium"},
				{"minTotalChars": 200, "effort": "high"},
			},
		}
		for k, v := range extra {
			cfgMap[k] = v
		}
		cfg := validatePluginConfig(t, plugin, cfgMap)
		installOfficialInstances(t, request_plugin_setting.Instance{
			ID:      "rp_auto_reasoning",
			Name:    "Auto Reasoning",
			Plugin:  "auto-reasoning",
			Enabled: true,
			Global:  true,
			Config:  cfg,
		})
	}

	t.Run("injects reasoning_effort on OpenAI Chat when minTools triggers", func(t *testing.T) {
		installDefaultAutoReasoning(t, nil)
		body, err := common.Marshal(map[string]any{
			"model":    "gpt-5",
			"messages": []map[string]any{{"role": "user", "content": "Check weather."}},
			"tools": []map[string]any{
				{"type": "function", "function": map[string]any{"name": "get_weather", "parameters": map[string]any{"type": "object"}}},
			},
		})
		require.NoError(t, err)

		res := runOfficialRelayPipeline(
			t,
			types.RelayFormatOpenAI,
			relayconstant.RelayModeChatCompletions,
			"/v1/chat/completions",
			body,
			"gpt-5",
			constant.ChannelTypeOpenAI,
			upstream.URL,
			"sk-upstream",
			dto.ChannelSettings{},
			false,
		)
		require.Nil(t, res.apiErr)
		assert.Equal(t, "high", gjson.GetBytes(lastBody, "reasoning_effort").String())
	})

	t.Run("injects reasoning.effort on OpenAI Responses when minTotalChars triggers", func(t *testing.T) {
		installDefaultAutoReasoning(t, nil)
		longPrompt := strings.Repeat("Analyze this complex system design problem carefully. ", 6)
		body, err := common.Marshal(map[string]any{
			"model": "gpt-5",
			"input": longPrompt,
		})
		require.NoError(t, err)

		res := runOfficialRelayPipeline(
			t,
			types.RelayFormatOpenAIResponses,
			relayconstant.RelayModeResponses,
			"/v1/responses",
			body,
			"gpt-5",
			constant.ChannelTypeOpenAI,
			upstream.URL,
			"sk-upstream",
			dto.ChannelSettings{},
			false,
		)
		require.Nil(t, res.apiErr)
		assert.Equal(t, "high", gjson.GetBytes(lastBody, "reasoning.effort").String())
	})

	t.Run("injects thinking and output_config on Claude when hasImages triggers", func(t *testing.T) {
		installDefaultAutoReasoning(t, nil)
		tinyPNG := makeIntegrationPNGDataURL(t)
		rawB64 := strings.TrimPrefix(tinyPNG, "data:image/png;base64,")
		body, err := common.Marshal(map[string]any{
			"model":      "claude-sonnet-4-5",
			"max_tokens": 1024,
			"messages": []map[string]any{
				{
					"role": "user",
					"content": []map[string]any{
						{"type": "text", "text": "Inspect this image."},
						{"type": "image", "source": map[string]any{"type": "base64", "media_type": "image/png", "data": rawB64}},
					},
				},
			},
		})
		require.NoError(t, err)

		res := runOfficialRelayPipeline(
			t,
			types.RelayFormatClaude,
			relayconstant.Path2RelayMode("/v1/messages"),
			"/v1/messages",
			body,
			"claude-sonnet-4-5",
			constant.ChannelTypeAnthropic,
			upstream.URL,
			"sk-upstream",
			dto.ChannelSettings{},
			false,
		)
		require.Nil(t, res.apiErr)
		assert.Equal(t, "adaptive", gjson.GetBytes(lastBody, "thinking.type").String())
		assert.Equal(t, "medium", gjson.GetBytes(lastBody, "output_config.effort").String())
	})

	t.Run("injects generationConfig.thinkingConfig on Gemini when minTools triggers", func(t *testing.T) {
		installDefaultAutoReasoning(t, nil)
		body, err := common.Marshal(map[string]any{
			"contents": []map[string]any{
				{"role": "user", "parts": []map[string]any{{"text": "Call the search tool."}}},
			},
			"tools": []map[string]any{
				{
					"functionDeclarations": []map[string]any{
						{"name": "search_docs", "description": "Search documentation"},
					},
				},
			},
		})
		require.NoError(t, err)

		res := runOfficialRelayPipeline(
			t,
			types.RelayFormatGemini,
			relayconstant.RelayModeGemini,
			"/v1beta/models/gemini-2.5-pro:generateContent",
			body,
			"gemini-2.5-pro",
			constant.ChannelTypeGemini,
			upstream.URL,
			"sk-upstream",
			dto.ChannelSettings{},
			false,
		)
		require.Nil(t, res.apiErr)
		assert.Equal(t, "high", gjson.GetBytes(lastBody, "generationConfig.thinkingConfig.thinkingLevel").String())
		assert.True(t, gjson.GetBytes(lastBody, "generationConfig.thinkingConfig.includeThoughts").Bool())
	})

	t.Run("overrideClient false preserves client effort and overrideClient true replaces it", func(t *testing.T) {
		body, err := common.Marshal(map[string]any{
			"model":            "gpt-5",
			"reasoning_effort": "low",
			"messages":         []map[string]any{{"role": "user", "content": "Use tool."}},
			"tools": []map[string]any{
				{"type": "function", "function": map[string]any{"name": "calc"}},
			},
		})
		require.NoError(t, err)

		// overrideClient: false -> preserves "low".
		installDefaultAutoReasoning(t, map[string]any{"overrideClient": false})
		resPreserve := runOfficialRelayPipeline(
			t,
			types.RelayFormatOpenAI,
			relayconstant.RelayModeChatCompletions,
			"/v1/chat/completions",
			body,
			"gpt-5",
			constant.ChannelTypeOpenAI,
			upstream.URL,
			"sk-upstream",
			dto.ChannelSettings{},
			false,
		)
		require.Nil(t, resPreserve.apiErr)
		assert.Equal(t, "low", gjson.GetBytes(lastBody, "reasoning_effort").String())

		// overrideClient: true -> overrides to "high".
		installDefaultAutoReasoning(t, map[string]any{"overrideClient": true})
		resOverride := runOfficialRelayPipeline(
			t,
			types.RelayFormatOpenAI,
			relayconstant.RelayModeChatCompletions,
			"/v1/chat/completions",
			body,
			"gpt-5",
			constant.ChannelTypeOpenAI,
			upstream.URL,
			"sk-upstream",
			dto.ChannelSettings{},
			false,
		)
		require.Nil(t, resOverride.apiErr)
		assert.Equal(t, "high", gjson.GetBytes(lastBody, "reasoning_effort").String())
	})

	t.Run("minEffort and maxEffort clamping works", func(t *testing.T) {
		reqBody := []byte(`{"model":"gpt-5","messages":[{"role":"user","content":"hello"}]}`)

		// defaultEffort="minimal" clamped up by minEffort="medium".
		cfgMin := validatePluginConfig(t, plugin, map[string]any{
			"rules":         []map[string]any{},
			"defaultEffort": "minimal",
			"minEffort":     "medium",
		})
		installOfficialInstances(t, request_plugin_setting.Instance{
			ID:      "rp_ar_min",
			Name:    "Auto Reasoning Min",
			Plugin:  "auto-reasoning",
			Enabled: true,
			Global:  true,
			Config:  cfgMin,
		})
		resMin := runOfficialRelayPipeline(
			t,
			types.RelayFormatOpenAI,
			relayconstant.RelayModeChatCompletions,
			"/v1/chat/completions",
			reqBody,
			"gpt-5",
			constant.ChannelTypeOpenAI,
			upstream.URL,
			"sk-upstream",
			dto.ChannelSettings{},
			false,
		)
		require.Nil(t, resMin.apiErr)
		assert.Equal(t, "medium", gjson.GetBytes(lastBody, "reasoning_effort").String())

		// defaultEffort="max" clamped down by maxEffort="high".
		cfgMax := validatePluginConfig(t, plugin, map[string]any{
			"rules":         []map[string]any{},
			"defaultEffort": "max",
			"maxEffort":     "high",
		})
		installOfficialInstances(t, request_plugin_setting.Instance{
			ID:      "rp_ar_max",
			Name:    "Auto Reasoning Max",
			Plugin:  "auto-reasoning",
			Enabled: true,
			Global:  true,
			Config:  cfgMax,
		})
		resMax := runOfficialRelayPipeline(
			t,
			types.RelayFormatOpenAI,
			relayconstant.RelayModeChatCompletions,
			"/v1/chat/completions",
			reqBody,
			"gpt-5",
			constant.ChannelTypeOpenAI,
			upstream.URL,
			"sk-upstream",
			dto.ChannelSettings{},
			false,
		)
		require.Nil(t, resMax.apiErr)
		assert.Equal(t, "high", gjson.GetBytes(lastBody, "reasoning_effort").String())
	})
}

// -----------------------------------------------------------------------------
// 6. content-moderation (unmodified official rc.52) + production SSRF security
// -----------------------------------------------------------------------------

func TestOfficialContentModerationE2E(t *testing.T) {
	setupOfficialPluginEnv(t)
	plugin := loadOfficialPlugin(t, "content-moderation")

	const upstreamChannelSecret = "sk-upstream-channel-api-key-never-leak"
	const moderationAPIKey = "sk-moderation-service-token"

	var modMu sync.Mutex
	var modRequests []struct {
		Headers http.Header
		Body    string
	}
	modServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		raw, err := io.ReadAll(r.Body)
		require.NoError(t, err)
		modMu.Lock()
		modRequests = append(modRequests, struct {
			Headers http.Header
			Body    string
		}{Headers: r.Header.Clone(), Body: string(raw)})
		modMu.Unlock()

		w.Header().Set("Content-Type", "application/json")
		if strings.Contains(string(raw), "VIOLENT_TRIGGER") || strings.Contains(string(raw), "FLAGGED_REPLY_CONTENT") {
			_, _ = io.WriteString(w, `{"id":"modr_1","results":[{"flagged":true,"categories":{"violence":true,"hate":false}}]}`)
			return
		}
		_, _ = io.WriteString(w, `{"id":"modr_2","results":[{"flagged":false,"categories":{"violence":false,"hate":false}}]}`)
	}))
	t.Cleanup(modServer.Close)

	var upstreamHits atomic.Int32
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		upstreamHits.Add(1)
		body, err := io.ReadAll(r.Body)
		require.NoError(t, err)
		if gjson.GetBytes(body, "stream").Bool() {
			w.Header().Set("Content-Type", "text/event-stream")
			flusher, _ := w.(http.Flusher)
			chunks := []string{
				`data: {"id":"chatcmpl_cm","object":"chat.completion.chunk","created":1,"model":"gpt-4o-mini","choices":[{"index":0,"delta":{"role":"assistant","content":"Part one safe text. "},"finish_reason":null}]}`,
				`data: {"id":"chatcmpl_cm","object":"chat.completion.chunk","created":1,"model":"gpt-4o-mini","choices":[{"index":0,"delta":{"content":"FLAGGED_REPLY_CONTENT appears here."},"finish_reason":null}]}`,
				`data: {"id":"chatcmpl_cm","object":"chat.completion.chunk","created":1,"model":"gpt-4o-mini","choices":[{"index":0,"delta":{},"finish_reason":"stop"}],"usage":{"prompt_tokens":10,"completion_tokens":12,"total_tokens":22}}`,
				`data: [DONE]`,
			}
			for _, chunk := range chunks {
				_, _ = io.WriteString(w, chunk+"\n\n")
				if flusher != nil {
					flusher.Flush()
				}
			}
			return
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = io.WriteString(w, chatOKJSON("gpt-4o-mini"))
	}))
	t.Cleanup(upstream.Close)

	t.Run("mock moderation server ingress image streaming reply and ApiKey isolation", func(t *testing.T) {
		restore := requestplugin.SetFetcherFactoryForTesting(func(allowedHosts []string) jsplugin.Fetcher {
			return service.RequestPluginFetcher(
				allowedHosts,
				service.WithRequestPluginFetchAllowHTTPForTesting(),
				service.WithRequestPluginFetchClientForTesting(modServer.Client()),
			)
		})
		t.Cleanup(restore)

		cfg := validatePluginConfig(t, plugin, map[string]any{
			"url":     modServer.URL + "/v1/moderations",
			"apiKey":  moderationAPIKey,
			"images":  true,
			"replies": true,
		})
		installOfficialInstances(t, request_plugin_setting.Instance{
			ID:      "rp_mod_1",
			Name:    "Content Moderation",
			Plugin:  "content-moderation",
			Enabled: true,
			Global:  true,
			Config:  cfg,
		})

		// 1. Clean prompt passes and reaches upstream; ApiKey never leaked to moderation server.
		modMu.Lock()
		modRequests = nil
		modMu.Unlock()
		upstreamHits.Store(0)

		clean := runOfficialRelayPipeline(
			t,
			types.RelayFormatOpenAI,
			relayconstant.RelayModeChatCompletions,
			"/v1/chat/completions",
			[]byte(`{"model":"gpt-4o-mini","messages":[{"role":"user","content":"Give me tips for growing basil."}]}`),
			"gpt-4o-mini",
			constant.ChannelTypeOpenAI,
			upstream.URL,
			upstreamChannelSecret,
			dto.ChannelSettings{},
			false,
		)
		require.Nil(t, clean.apiErr)
		assert.Equal(t, int32(1), upstreamHits.Load())

		modMu.Lock()
		require.GreaterOrEqual(t, len(modRequests), 1)
		for _, mr := range modRequests {
			assert.Equal(t, "Bearer "+moderationAPIKey, mr.Headers.Get("Authorization"))
			for _, values := range mr.Headers {
				for _, val := range values {
					assert.NotContains(t, val, upstreamChannelSecret, "upstream channel ApiKey must NEVER reach moderation server")
				}
			}
		}
		modMu.Unlock()

		// 2. Flagged prompt rejected at ingress with HTTP 400 moderation.flagged + findings.
		upstreamHits.Store(0)
		flagged := runOfficialRelayPipeline(
			t,
			types.RelayFormatOpenAI,
			relayconstant.RelayModeChatCompletions,
			"/v1/chat/completions",
			[]byte(`{"model":"gpt-4o-mini","messages":[{"role":"user","content":"This contains VIOLENT_TRIGGER phrase."}]}`),
			"gpt-4o-mini",
			constant.ChannelTypeOpenAI,
			upstream.URL,
			upstreamChannelSecret,
			dto.ChannelSettings{},
			false,
		)
		require.NotNil(t, flagged.apiErr)
		assert.Equal(t, int32(0), upstreamHits.Load())
		assert.Equal(t, http.StatusBadRequest, flagged.apiErr.StatusCode)
		assert.Equal(t, types.ErrorCodeRequestRejected, flagged.apiErr.GetErrorCode())
		assert.True(t, types.IsSkipRetryError(flagged.apiErr))
		assert.Contains(t, flagged.apiErr.Error(), "moderation.flagged")
		assert.Contains(t, flagged.apiErr.ToOpenAIError().Message, "moderation.flagged")
		assert.Contains(t, flagged.apiErr.ToClaudeError().Message, "moderation.flagged")
		require.NotEmpty(t, flagged.ingressRecord)
		require.NotEmpty(t, flagged.ingressRecord[0].Findings)
		assert.Equal(t, "violence", flagged.ingressRecord[0].Findings[0].Rule)
		assert.Equal(t, "violence", flagged.ingressRecord[0].Findings[0].Category)
		assert.Equal(t, 1, flagged.ingressRecord[0].Findings[0].Count)

		// 3. Inline image [media:N] streamed as data:image/png;base64,... to moderation server.
		modMu.Lock()
		modRequests = nil
		modMu.Unlock()
		upstreamHits.Store(0)
		pngDataURL := makeIntegrationPNGDataURL(t)
		imgReqBody, err := common.Marshal(map[string]any{
			"model": "gpt-4o-mini",
			"messages": []map[string]any{
				{
					"role": "user",
					"content": []map[string]any{
						{"type": "text", "text": "Check this clean image."},
						{"type": "image_url", "image_url": map[string]any{"url": pngDataURL}},
					},
				},
			},
		})
		require.NoError(t, err)
		imgRes := runOfficialRelayPipeline(
			t,
			types.RelayFormatOpenAI,
			relayconstant.RelayModeChatCompletions,
			"/v1/chat/completions",
			imgReqBody,
			"gpt-4o-mini",
			constant.ChannelTypeOpenAI,
			upstream.URL,
			upstreamChannelSecret,
			dto.ChannelSettings{},
			false,
		)
		require.Nil(t, imgRes.apiErr)
		assert.Equal(t, int32(1), upstreamHits.Load())

		modMu.Lock()
		sawImageDataURL := false
		for _, mr := range modRequests {
			if gjson.Get(mr.Body, "input.0.type").String() == "image_url" &&
				gjson.Get(mr.Body, "input.0.image_url.url").String() == pngDataURL {
				sawImageDataURL = true
			}
		}
		modMu.Unlock()
		assert.True(t, sawImageDataURL, "moderation server must receive streamed data:image/png;base64,... for [media:0]")

		// 4. Streaming reply buffers and stops flagged reply cleanly.
		upstreamHits.Store(0)
		streamRes := runOfficialRelayPipeline(
			t,
			types.RelayFormatOpenAI,
			relayconstant.RelayModeChatCompletions,
			"/v1/chat/completions",
			[]byte(`{"model":"gpt-4o-mini","stream":true,"messages":[{"role":"user","content":"Write a short story."}]}`),
			"gpt-4o-mini",
			constant.ChannelTypeOpenAI,
			upstream.URL,
			upstreamChannelSecret,
			dto.ChannelSettings{},
			false,
		)
		require.Nil(t, streamRes.apiErr)
		assert.Equal(t, int32(1), upstreamHits.Load())
		streamText := streamRes.w.Body.String()
		assert.NotContains(t, streamText, "FLAGGED_REPLY_CONTENT")
		payloads := extractSSEPayloads(t, streamText)
		require.NotEmpty(t, payloads)
		assert.Equal(t, "[DONE]", payloads[len(payloads)-1])
		foundStopErr := false
		for _, payload := range payloads {
			if payload == "[DONE]" {
				continue
			}
			require.True(t, gjson.Valid(payload))
			if strings.Contains(gjson.Get(payload, "error.message").String(), "moderation.flagged") {
				foundStopErr = true
			}
		}
		assert.True(t, foundStopErr, "streaming flagged reply must stop cleanly with moderation.flagged; body=%q steps=%+v", streamText, streamRes.info.RequestPluginSteps)

		// 5. Instance DisableFetch: true blocks utils.fetch completely even for an allowlisted URL.
		modMu.Lock()
		modRequests = nil
		modMu.Unlock()
		upstreamHits.Store(0)
		installOfficialInstances(t, request_plugin_setting.Instance{
			ID:           "rp_mod_disabled_fetch",
			Name:         "Moderation Fetch Disabled",
			Plugin:       "content-moderation",
			Enabled:      true,
			Global:       true,
			DisableFetch: true,
			Config:       cfg,
		})
		disabledRes := runOfficialRelayPipeline(
			t,
			types.RelayFormatOpenAI,
			relayconstant.RelayModeChatCompletions,
			"/v1/chat/completions",
			[]byte(`{"model":"gpt-4o-mini","messages":[{"role":"user","content":"hello"}]}`),
			"gpt-4o-mini",
			constant.ChannelTypeOpenAI,
			upstream.URL,
			upstreamChannelSecret,
			dto.ChannelSettings{},
			false,
		)
		require.NotNil(t, disabledRes.apiErr)
		assert.Equal(t, http.StatusInternalServerError, disabledRes.apiErr.StatusCode)
		assert.Equal(t, types.ErrorCodeRequestPluginFailed, disabledRes.apiErr.GetErrorCode())
		assert.Equal(t, int32(0), upstreamHits.Load())
		modMu.Lock()
		assert.Empty(t, modRequests, "DisableFetch=true must never send any HTTP request")
		modMu.Unlock()
	})

	t.Run("production default RequestPluginFetcher enforces allowlist HTTPS and SSRF protection", func(t *testing.T) {
		// Ensure default production fetcher is active (no test overrides).
		restore := requestplugin.SetFetcherFactoryForTesting(nil)
		t.Cleanup(restore)

		// 1. Direct production fetcher rejects non-allowlisted host.
		prodFetcher := service.RequestPluginFetcher([]string{"api.openai.com"})
		_, err := prodFetcher(context.Background(), jsplugin.FetchRequest{
			Hook:   "ingress",
			URL:    "https://evil.example.com/v1/moderations",
			Method: http.MethodPost,
			Body:   `{"input":"hi"}`,
		})
		require.Error(t, err)
		assert.Contains(t, strings.ToLower(err.Error()), "host")

		// 2. Plain http:// (non-HTTPS) rejected through unmodified content-moderation plugin.
		httpCfg := validatePluginConfig(t, plugin, map[string]any{
			"url": modServer.URL + "/v1/moderations",
		})
		installOfficialInstances(t, request_plugin_setting.Instance{
			ID:      "rp_mod_prod_http",
			Name:    "Prod HTTP Rejected",
			Plugin:  "content-moderation",
			Enabled: true,
			Global:  true,
			Config:  httpCfg,
		})
		httpRes := runOfficialRelayPipeline(
			t,
			types.RelayFormatOpenAI,
			relayconstant.RelayModeChatCompletions,
			"/v1/chat/completions",
			[]byte(`{"model":"gpt-4o-mini","messages":[{"role":"user","content":"test http block"}]}`),
			"gpt-4o-mini",
			constant.ChannelTypeOpenAI,
			upstream.URL,
			upstreamChannelSecret,
			dto.ChannelSettings{},
			false,
		)
		require.NotNil(t, httpRes.apiErr)
		assert.Equal(t, types.ErrorCodeRequestPluginFailed, httpRes.apiErr.GetErrorCode())

		// 3. Private / loopback / cloud metadata IPs rejected by SSRF protection even over https:// and allowlisted.
		for _, blockedURL := range []string{
			"https://127.0.0.1/v1/moderations",
			"https://169.254.169.254/latest/meta-data/",
			"https://10.0.0.1/v1/moderations",
		} {
			t.Run("ssrf_"+blockedURL, func(t *testing.T) {
				ssrfCfg := validatePluginConfig(t, plugin, map[string]any{
					"url": blockedURL,
				})
				installOfficialInstances(t, request_plugin_setting.Instance{
					ID:      "rp_mod_prod_ssrf",
					Name:    "Prod SSRF Rejected",
					Plugin:  "content-moderation",
					Enabled: true,
					Global:  true,
					Config:  ssrfCfg,
				})
				ssrfRes := runOfficialRelayPipeline(
					t,
					types.RelayFormatOpenAI,
					relayconstant.RelayModeChatCompletions,
					"/v1/chat/completions",
					[]byte(`{"model":"gpt-4o-mini","messages":[{"role":"user","content":"test ssrf"}]}`),
					"gpt-4o-mini",
					constant.ChannelTypeOpenAI,
					upstream.URL,
					upstreamChannelSecret,
					dto.ChannelSettings{},
					false,
				)
				require.NotNil(t, ssrfRes.apiErr, "SSRF target %s must be rejected", blockedURL)
				assert.Equal(t, types.ErrorCodeRequestPluginFailed, ssrfRes.apiErr.GetErrorCode())
			})
		}
	})
}

// -----------------------------------------------------------------------------
// 7. report hook asynchronous delivery
// -----------------------------------------------------------------------------

func TestOfficialReportHookE2E(t *testing.T) {
	setupOfficialPluginEnv(t)

	// Gate channel proves Report returns immediately without waiting for collector HTTP completion.
	releaseCollector := make(chan struct{})
	delivered := make(chan []byte, 1)
	collector := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		<-releaseCollector
		body, err := io.ReadAll(r.Body)
		require.NoError(t, err)
		w.Header().Set("Content-Type", "application/json")
		_, _ = io.WriteString(w, `{"ok":true}`)
		select {
		case delivered <- body:
		default:
		}
	}))
	t.Cleanup(collector.Close)

	restore := requestplugin.SetFetcherFactoryForTesting(func(allowedHosts []string) jsplugin.Fetcher {
		return service.RequestPluginFetcher(
			allowedHosts,
			service.WithRequestPluginFetchAllowHTTPForTesting(),
			service.WithRequestPluginFetchClientForTesting(collector.Client()),
		)
	})
	t.Cleanup(restore)

	const reportPluginSrc = `
export const meta = {
	apiVersion: 1,
	key: "e2e_report_sink",
	name: { en: "E2E Report Sink" },
	version: "1.0.0",
	author: { name: "test" },
	configSchema: {
		type: "object",
		required: ["url"],
		properties: {
			url: { type: "string", format: "url", title: "Collector URL" }
		}
	}
};
export function report(ctx, record) {
	utils.fetch({
		url: ctx.config.url,
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify({ ctx: { stage: ctx.stage, format: ctx.format, model: ctx.model }, record: record })
	});
}
`
	reportPlugin, err := jsplugin.DefaultRegistry.Register(reportPluginSrc, jsplugin.Options{})
	require.NoError(t, err)
	t.Cleanup(func() {
		_ = jsplugin.DefaultRegistry.Unregister("e2e_report_sink")
	})

	// Also enable request-redact so reportRecord.requestPlugins is populated.
	redactPlugin := loadOfficialPlugin(t, "request-redact")
	redactCfg := validatePluginConfig(t, redactPlugin, map[string]any{})
	reportCfg := validatePluginConfig(t, reportPlugin, map[string]any{
		"url": collector.URL + "/collect",
	})
	installOfficialInstances(t,
		request_plugin_setting.Instance{
			ID:      "rp_redact_for_report",
			Name:    "Redact",
			Plugin:  "request-redact",
			Enabled: true,
			Global:  true,
			Config:  redactCfg,
		},
		request_plugin_setting.Instance{
			ID:      "rp_report_sink",
			Name:    "Report Sink",
			Plugin:  "e2e_report_sink",
			Enabled: true,
			Global:  true,
			Config:  reportCfg,
		},
	)

	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = io.WriteString(w, chatOKJSON("gpt-4o-mini"))
	}))
	t.Cleanup(upstream.Close)

	start := time.Now()
	res := runOfficialRelayPipeline(
		t,
		types.RelayFormatOpenAI,
		relayconstant.RelayModeChatCompletions,
		"/v1/chat/completions",
		[]byte(`{"model":"gpt-4o-mini","messages":[{"role":"user","content":"Notify bob@example.com please."}]}`),
		"gpt-4o-mini",
		constant.ChannelTypeOpenAI,
		upstream.URL,
		"sk-upstream",
		dto.ChannelSettings{},
		true,
	)
	elapsed := time.Since(start)
	require.Nil(t, res.apiErr)
	assert.Less(t, elapsed, 2*time.Second, "Report must enqueue asynchronously without blocking the request")

	// Unblock collector and verify complete reportRecord.
	close(releaseCollector)
	select {
	case payload := <-delivered:
		assert.Equal(t, "report", gjson.GetBytes(payload, "ctx.stage").String())
		assert.Equal(t, "openai", gjson.GetBytes(payload, "ctx.format").String())
		assert.Equal(t, "gpt-4o-mini", gjson.GetBytes(payload, "ctx.model").String())

		rec := gjson.GetBytes(payload, "record")
		assert.Equal(t, "req-official-e2e", rec.Get("requestId").String())
		assert.Equal(t, int64(42), rec.Get("user.id").Int())
		assert.Equal(t, "e2e-user", rec.Get("user.username").String())
		assert.Equal(t, int64(9), rec.Get("token.id").Int())
		assert.Equal(t, "e2e-token", rec.Get("token.name").String())
		assert.Greater(t, rec.Get("startedAt").Int(), int64(0))
		assert.Equal(t, int64(http.StatusOK), rec.Get("response.status").Int())
		assert.False(t, rec.Get("response.stream").Bool())
		assert.Equal(t, "chatcmpl_ok", rec.Get("response.body.id").String())
		assert.Equal(t, int64(10), rec.Get("usage.promptTokens").Int())
		assert.Equal(t, int64(5), rec.Get("usage.completionTokens").Int())
		assert.True(t, rec.Get("cost").Exists())
		assert.Equal(t, "Notify [REDACTED] please.", rec.Get("request.body.messages.0.content").String())
		assert.NotContains(t, string(payload), "bob@example.com")
		require.GreaterOrEqual(t, len(rec.Get("requestPlugins").Array()), 1)
		assert.Equal(t, "request-redact", rec.Get("requestPlugins.0.plugin").String())
	case <-time.After(5 * time.Second):
		require.Fail(t, "timed out waiting for async report hook delivery")
	}
}
