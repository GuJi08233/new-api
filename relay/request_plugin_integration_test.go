package relay

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"image"
	"image/color"
	"image/png"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"sync/atomic"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/constant"
	"github.com/QuantumNous/new-api/dto"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/jsplugin"
	"github.com/QuantumNous/new-api/pkg/requestpatch"
	"github.com/QuantumNous/new-api/relay/channel"
	relaycommon "github.com/QuantumNous/new-api/relay/common"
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
	"gorm.io/gorm"
)

func setupHistoryGuardFixture(t *testing.T) {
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

	fixturePath := filepath.Join("..", "pkg", "jsplugin", "testdata", "history_guard_v0_2_0.js")
	source, err := os.ReadFile(fixturePath)
	require.NoError(t, err)
	_, err = jsplugin.DefaultRegistry.Register(string(source), jsplugin.Options{})
	require.NoError(t, err)

	prevInstances := request_plugin_setting.GetInstances()
	request_plugin_setting.SetInstances([]request_plugin_setting.Instance{
		{
			ID:      "rp_history_guard",
			Name:    "History Guard Default",
			Plugin:  "liyw0205_history_guard",
			Enabled: true,
			Global:  false,
			Config:  json.RawMessage(`{"enabled":true,"guard_turns":true,"max_turns":100,"window_actions":84,"keep_actions":6}`),
		},
	})

	t.Cleanup(func() {
		jsplugin.DefaultRegistry.Unregister("liyw0205_history_guard")
		request_plugin_setting.SetInstances(prevInstances)
		requestplugin.SetUnloadedPlugins(nil)
		model.DB, model.LOG_DB = prevDB, prevLogDB
		common.RedisEnabled = prevRedis
		common.LogConsumeEnabled = prevLogConsume
		settings.PassThroughRequestEnabled = prevPassThrough
		settings.ChatCompletionsToResponsesPolicy = prevResponsesPolicy
	})
}

func makeIntegrationPNGDataURL(t *testing.T) string {
	t.Helper()
	img := image.NewRGBA(image.Rect(0, 0, 6, 5))
	for y := 0; y < 5; y++ {
		for x := 0; x < 6; x++ {
			img.Set(x, y, color.RGBA{R: uint8(x * 40), G: uint8(y * 50), B: 180, A: 255})
		}
	}
	var buf bytes.Buffer
	require.NoError(t, png.Encode(&buf, img))
	return "data:image/png;base64," + base64.StdEncoding.EncodeToString(buf.Bytes())
}

// buildToolTurnInput creates n tool-call turns (each turn has a function_call +
// function_call_output, optionally embedding pngDataURL inside turn 3's output).
func buildToolTurnInput(n int, pngDataURL string) []any {
	items := make([]any, 0, 1+n*2)
	items = append(items, map[string]any{
		"type":    "message",
		"role":    "user",
		"content": "Start working through the tool turns.",
	})
	for i := 0; i < n; i++ {
		callID := fmt.Sprintf("call_%03d", i)
		items = append(items, map[string]any{
			"type":      "function_call",
			"call_id":   callID,
			"name":      "inspect",
			"arguments": fmt.Sprintf(`{"step":%d}`, i),
		})
		if i == 3 && pngDataURL != "" {
			items = append(items, map[string]any{
				"type":    "function_call_output",
				"call_id": callID,
				"output": []any{
					map[string]any{"type": "input_text", "text": "screenshot"},
					map[string]any{"type": "input_image", "image_url": pngDataURL},
				},
			})
		} else {
			items = append(items, map[string]any{
				"type":    "function_call_output",
				"call_id": callID,
				"output":  fmt.Sprintf("result_%d", i),
			})
		}
	}
	return items
}

func countResponsesModelActions(input gjson.Result) int {
	var prevSide string
	actions := 0
	input.ForEach(func(_, item gjson.Result) bool {
		itemType := item.Get("type").String()
		role := item.Get("role").String()
		side := ""
		switch {
		case itemType == "function_call" || itemType == "custom_tool_call" || itemType == "reasoning":
			side = "model"
		case itemType == "function_call_output" || itemType == "custom_tool_call_output":
			side = "user"
		case (itemType == "" || itemType == "message") && (role == "user" || role == "assistant"):
			if role == "assistant" {
				side = "model"
			} else {
				side = "user"
			}
		}
		if side == "model" && prevSide != "model" {
			actions++
		}
		if side != "" {
			prevSide = side
		}
		return true
	})
	return actions
}

func responsesOKJSON(model string) string {
	return fmt.Sprintf(`{"id":"resp_ok","object":"response","status":"completed","model":%q,"output":[{"type":"message","id":"msg_1","status":"completed","role":"assistant","content":[{"type":"output_text","text":"done"}]}],"usage":{"input_tokens":10,"output_tokens":5,"total_tokens":15}}`, model)
}

func chatOKJSON(model string) string {
	return fmt.Sprintf(`{"id":"chatcmpl_ok","object":"chat.completion","created":1,"model":%q,"choices":[{"index":0,"message":{"role":"assistant","content":"ok"},"finish_reason":"stop"}],"usage":{"prompt_tokens":10,"completion_tokens":5,"total_tokens":15}}`, model)
}

func claudeOKJSON(model string) string {
	return fmt.Sprintf(`{"id":"msg_ok","type":"message","role":"assistant","model":%q,"content":[{"type":"text","text":"ok"}],"stop_reason":"end_turn","usage":{"input_tokens":10,"output_tokens":5}}`, model)
}

func newRelayContextWithBody(t *testing.T, method, path string, body []byte, channelType int, baseURL string, setting dto.ChannelSettings, other dto.ChannelOtherSettings) (*gin.Context, *httptest.ResponseRecorder) {
	t.Helper()
	w := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(w)
	req := httptest.NewRequest(method, path, bytes.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	c.Request = req
	storage, err := common.CreateBodyStorage(body)
	require.NoError(t, err)
	c.Set(common.KeyBodyStorage, storage)
	common.SetContextKey(c, constant.ContextKeyChannelId, 101)
	common.SetContextKey(c, constant.ContextKeyChannelType, channelType)
	common.SetContextKey(c, constant.ContextKeyChannelBaseUrl, baseURL)
	common.SetContextKey(c, constant.ContextKeyChannelKey, "sk-upstream-test-secret")
	common.SetContextKey(c, constant.ContextKeyChannelSetting, setting)
	common.SetContextKey(c, constant.ContextKeyChannelOtherSetting, other)
	requestplugin.Prepare(c)
	return c, w
}

// Scenario 1: OpenAI-compatible channel, passthrough off & on with real history_guard_v0_2_0.js.
func TestIntegrationOpenAIHistoryGuardCompactionAndPassThroughEgress(t *testing.T) {
	setupHistoryGuardFixture(t)
	pngDataURL := makeIntegrationPNGDataURL(t)

	var lastUpstreamBody []byte
	var upstreamHits atomic.Int32
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		upstreamHits.Add(1)
		body, err := io.ReadAll(r.Body)
		require.NoError(t, err)
		lastUpstreamBody = body
		w.Header().Set("Content-Type", "application/json")
		_, _ = io.WriteString(w, responsesOKJSON("gpt-5"))
	}))
	t.Cleanup(upstream.Close)

	boundSetting := dto.ChannelSettings{RequestPlugins: []string{"rp_history_guard"}}

	t.Run("89 turns pass unchanged", func(t *testing.T) {
		upstreamHits.Store(0)
		rawBody, err := common.Marshal(map[string]any{"model": "gpt-5", "input": buildToolTurnInput(89, "")})
		require.NoError(t, err)
		var req dto.OpenAIResponsesRequest
		require.NoError(t, common.Unmarshal(rawBody, &req))

		c, _ := newRelayContextWithBody(t, http.MethodPost, "/v1/responses", rawBody, constant.ChannelTypeOpenAI, upstream.URL, boundSetting, dto.ChannelOtherSettings{})
		common.SetContextKey(c, constant.ContextKeyOriginalModel, "gpt-5")
		info, err := relaycommon.GenRelayInfo(c, types.RelayFormatOpenAIResponses, &req, nil)
		require.NoError(t, err)

		require.Nil(t, ResponsesHelper(c, info))
		assert.Equal(t, int32(1), upstreamHits.Load())
		assert.Equal(t, 89, countResponsesModelActions(gjson.GetBytes(lastUpstreamBody, "input")))
		assert.NotContains(t, string(lastUpstreamBody), "[HISTORY_FREEZE_V1]")
	})

	t.Run("100 turns compacted to 16 native actions preserving PNG base64 verbatim", func(t *testing.T) {
		upstreamHits.Store(0)
		rawBody, err := common.Marshal(map[string]any{"model": "gpt-5", "input": buildToolTurnInput(100, pngDataURL)})
		require.NoError(t, err)
		var req dto.OpenAIResponsesRequest
		require.NoError(t, common.Unmarshal(rawBody, &req))

		c, _ := newRelayContextWithBody(t, http.MethodPost, "/v1/responses", rawBody, constant.ChannelTypeOpenAI, upstream.URL, boundSetting, dto.ChannelOtherSettings{})
		common.SetContextKey(c, constant.ContextKeyOriginalModel, "gpt-5")
		info, err := relaycommon.GenRelayInfo(c, types.RelayFormatOpenAIResponses, &req, nil)
		require.NoError(t, err)

		require.Nil(t, ResponsesHelper(c, info))
		assert.Equal(t, int32(1), upstreamHits.Load())
		assert.Equal(t, 16, countResponsesModelActions(gjson.GetBytes(lastUpstreamBody, "input")))
		assert.Contains(t, string(lastUpstreamBody), "[HISTORY_FREEZE_V1]")
		// Opaque media copy-reconstruction must preserve exact PNG data URL bytes!
		assert.Contains(t, string(lastUpstreamBody), pngDataURL)
		assert.NotContains(t, string(lastUpstreamBody), "[media:0]")
		// Verify findings logged cleanly without raw history.
		require.NotEmpty(t, info.RequestPluginRecord)
		require.NotEmpty(t, info.RequestPluginRecord[0].Findings)
		assert.Equal(t, "history.turns_removed", info.RequestPluginRecord[0].Findings[0].Rule)
		assert.Equal(t, 84, info.RequestPluginRecord[0].Findings[0].Count)
	})

	t.Run("previous_response_id and non-array input skipped", func(t *testing.T) {
		for _, tc := range []struct {
			name    string
			payload map[string]any
		}{
			{
				name:    "previous_response_id",
				payload: map[string]any{"model": "gpt-5", "previous_response_id": "resp_prev", "input": buildToolTurnInput(100, "")},
			},
			{
				name:    "string_input",
				payload: map[string]any{"model": "gpt-5", "input": "just a plain string"},
			},
		} {
			t.Run(tc.name, func(t *testing.T) {
				upstreamHits.Store(0)
				rawBody, err := common.Marshal(tc.payload)
				require.NoError(t, err)
				var req dto.OpenAIResponsesRequest
				require.NoError(t, common.Unmarshal(rawBody, &req))

				c, _ := newRelayContextWithBody(t, http.MethodPost, "/v1/responses", rawBody, constant.ChannelTypeOpenAI, upstream.URL, boundSetting, dto.ChannelOtherSettings{})
				common.SetContextKey(c, constant.ContextKeyOriginalModel, "gpt-5")
				info, err := relaycommon.GenRelayInfo(c, types.RelayFormatOpenAIResponses, &req, nil)
				require.NoError(t, err)

				require.Nil(t, ResponsesHelper(c, info))
				assert.Equal(t, int32(1), upstreamHits.Load())
				assert.NotContains(t, string(lastUpstreamBody), "[HISTORY_FREEZE_V1]")
			})
		}
	})

	t.Run("passthrough on aborts at egress with 400 history.final_turns_exceeded and no retry", func(t *testing.T) {
		upstreamHits.Store(0)
		rawBody, err := common.Marshal(map[string]any{"model": "gpt-5", "input": buildToolTurnInput(100, "")})
		require.NoError(t, err)
		var req dto.OpenAIResponsesRequest
		require.NoError(t, common.Unmarshal(rawBody, &req))

		ptSetting := dto.ChannelSettings{
			PassThroughBodyEnabled: true,
			RequestPlugins:         []string{"rp_history_guard"},
		}
		c, _ := newRelayContextWithBody(t, http.MethodPost, "/v1/responses", rawBody, constant.ChannelTypeOpenAI, upstream.URL, ptSetting, dto.ChannelOtherSettings{})
		common.SetContextKey(c, constant.ContextKeyOriginalModel, "gpt-5")
		info, err := relaycommon.GenRelayInfo(c, types.RelayFormatOpenAIResponses, &req, nil)
		require.NoError(t, err)

		apiErr := ResponsesHelper(c, info)
		require.NotNil(t, apiErr)
		assert.Equal(t, int32(0), upstreamHits.Load(), "egress reject must abort before DoRequest")
		assert.Equal(t, http.StatusBadRequest, apiErr.StatusCode)
		assert.Equal(t, types.ErrorCodeRequestRejected, apiErr.GetErrorCode())
		assert.True(t, types.IsSkipRetryError(apiErr))
		assert.Contains(t, apiErr.Error(), "history.final_turns_exceeded")
		require.Len(t, info.RequestPluginSteps, 2)
		assert.Equal(t, "unchecked", info.RequestPluginSteps[0].Action)
		assert.Equal(t, "reject", info.RequestPluginSteps[1].Action)
	})
}

// Scenario 2: Mistral channel (type 42) bound to history-guard across Responses, Chat, and Messages.
func TestIntegrationMistralChannelHistoryGuardMultiFormat(t *testing.T) {
	setupHistoryGuardFixture(t)

	var lastUpstreamBody []byte
	var lastUpstreamPath string
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, err := io.ReadAll(r.Body)
		require.NoError(t, err)
		lastUpstreamBody = body
		lastUpstreamPath = r.URL.Path
		w.Header().Set("Content-Type", "application/json")
		if r.URL.Path == "/v1/responses" {
			_, _ = io.WriteString(w, responsesOKJSON("mistral-large-latest"))
			return
		}
		_, _ = io.WriteString(w, chatOKJSON("mistral-large-latest"))
	}))
	t.Cleanup(upstream.Close)

	boundSetting := dto.ChannelSettings{RequestPlugins: []string{"rp_history_guard"}}

	t.Run("Responses inbound compacts 100 turns", func(t *testing.T) {
		rawBody, err := common.Marshal(map[string]any{"model": "mistral-large-latest", "input": buildToolTurnInput(100, "")})
		require.NoError(t, err)
		var req dto.OpenAIResponsesRequest
		require.NoError(t, common.Unmarshal(rawBody, &req))

		c, _ := newRelayContextWithBody(t, http.MethodPost, "/v1/responses", rawBody, constant.ChannelTypeMistral, upstream.URL, boundSetting, dto.ChannelOtherSettings{})
		common.SetContextKey(c, constant.ContextKeyOriginalModel, "mistral-large-latest")
		info, err := relaycommon.GenRelayInfo(c, types.RelayFormatOpenAIResponses, &req, nil)
		require.NoError(t, err)

		require.Nil(t, ResponsesHelper(c, info))
		assert.Equal(t, "/v1/responses", lastUpstreamPath)
		assert.Equal(t, 16, countResponsesModelActions(gjson.GetBytes(lastUpstreamBody, "input")))
		assert.Contains(t, string(lastUpstreamBody), "[HISTORY_FREEZE_V1]")
	})

	t.Run("Chat inbound returns continue without error", func(t *testing.T) {
		rawBody := []byte(`{"model":"mistral-large-latest","messages":[{"role":"user","content":"hello"}]}`)
		var req dto.GeneralOpenAIRequest
		require.NoError(t, common.Unmarshal(rawBody, &req))

		c, _ := newRelayContextWithBody(t, http.MethodPost, "/v1/chat/completions", rawBody, constant.ChannelTypeMistral, upstream.URL, boundSetting, dto.ChannelOtherSettings{})
		common.SetContextKey(c, constant.ContextKeyOriginalModel, "mistral-large-latest")
		info, err := relaycommon.GenRelayInfo(c, types.RelayFormatOpenAI, &req, nil)
		require.NoError(t, err)

		require.Nil(t, TextHelper(c, info))
		assert.Equal(t, "/openai/v1/chat/completions", lastUpstreamPath)
		require.Len(t, info.RequestPluginSteps, 2)
		assert.Equal(t, "continue", info.RequestPluginSteps[0].Action)
		assert.Equal(t, "continue", info.RequestPluginSteps[1].Action)
	})

	t.Run("Messages inbound passes cleanly without error", func(t *testing.T) {
		rawBody := []byte(`{"model":"mistral-large-latest","max_tokens":128,"messages":[{"role":"user","content":"hello"}]}`)
		var req dto.ClaudeRequest
		require.NoError(t, common.Unmarshal(rawBody, &req))

		c, _ := newRelayContextWithBody(t, http.MethodPost, "/v1/messages", rawBody, constant.ChannelTypeMistral, upstream.URL, boundSetting, dto.ChannelOtherSettings{})
		common.SetContextKey(c, constant.ContextKeyOriginalModel, "mistral-large-latest")
		info, err := relaycommon.GenRelayInfo(c, types.RelayFormatClaude, &req, nil)
		require.NoError(t, err)

		require.Nil(t, ClaudeHelper(c, info))
		require.Len(t, info.RequestPluginSteps, 2)
		assert.Equal(t, "continue", info.RequestPluginSteps[0].Action)
		assert.Equal(t, "continue", info.RequestPluginSteps[1].Action)
	})
}

// Scenario 3: OA2 multi-protocol channel (type 58) bound vs unbound.
func TestIntegrationOA2MultiProtocolHistoryGuard(t *testing.T) {
	setupHistoryGuardFixture(t)

	// Also register an observer plugin to assert exact ctx.format and ctx.path on OA2 Messages.
	const observerSrc = `
export const meta = { apiVersion: 1, key: "rp_oa2_obs", name: "OA2 Observer", version: "1.0.0", author: { name: "test" } };
export function outbound(ctx, req) {
	return {
		action: "continue",
		effects: [{
			type: "header.patch",
			set: { "X-Observed-Format": ctx.format, "X-Observed-Path": ctx.path }
		}]
	};
}
`
	_, err := jsplugin.DefaultRegistry.Register(observerSrc, jsplugin.Options{})
	require.NoError(t, err)
	t.Cleanup(func() { _ = jsplugin.DefaultRegistry.Unregister("rp_oa2_obs") })

	instances := request_plugin_setting.GetInstances()
	instances = append(instances, request_plugin_setting.Instance{
		ID:      "rp_oa2_observer",
		Name:    "OA2 Observer",
		Plugin:  "rp_oa2_obs",
		Enabled: true,
		Config:  json.RawMessage(`{}`),
	})
	request_plugin_setting.SetInstances(instances)

	var lastBody []byte
	var lastHeaders http.Header
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, readErr := io.ReadAll(r.Body)
		require.NoError(t, readErr)
		lastBody = body
		lastHeaders = r.Header.Clone()
		w.Header().Set("Content-Type", "application/json")
		switch r.URL.Path {
		case "/v1/responses":
			_, _ = io.WriteString(w, responsesOKJSON("gpt-5"))
		case "/v1/messages":
			_, _ = io.WriteString(w, claudeOKJSON("claude-sonnet-4-5"))
		default:
			_, _ = io.WriteString(w, chatOKJSON("gpt-5"))
		}
	}))
	t.Cleanup(upstream.Close)

	oa2Other := dto.ChannelOtherSettings{
		OA2OpenAIEnabled: true, OA2BaseURLOpenAI: upstream.URL,
		OA2CodexEnabled: true, OA2BaseURLCodex: upstream.URL,
		OA2ClaudeEnabled: true, OA2BaseURLClaude: upstream.URL,
	}
	boundSetting := dto.ChannelSettings{RequestPlugins: []string{"rp_history_guard", "rp_oa2_observer"}}

	t.Run("bound OA2 Responses compacts with ctx.format=openai_responses", func(t *testing.T) {
		rawBody, err := common.Marshal(map[string]any{"model": "gpt-5", "input": buildToolTurnInput(100, "")})
		require.NoError(t, err)
		var req dto.OpenAIResponsesRequest
		require.NoError(t, common.Unmarshal(rawBody, &req))

		c, _ := newRelayContextWithBody(t, http.MethodPost, "/v1/responses", rawBody, constant.ChannelTypeOA2, upstream.URL, boundSetting, oa2Other)
		common.SetContextKey(c, constant.ContextKeyOriginalModel, "gpt-5")
		info, err := relaycommon.GenRelayInfo(c, types.RelayFormatOpenAIResponses, &req, nil)
		require.NoError(t, err)

		require.Nil(t, ResponsesHelper(c, info))
		assert.Equal(t, "openai_responses", lastHeaders.Get("X-Observed-Format"))
		assert.Equal(t, "/v1/responses", lastHeaders.Get("X-Observed-Path"))
		assert.Equal(t, 16, countResponsesModelActions(gjson.GetBytes(lastBody, "input")))
		assert.Contains(t, string(lastBody), "[HISTORY_FREEZE_V1]")
	})

	t.Run("bound OA2 Chat skips compaction with ctx.format=openai", func(t *testing.T) {
		rawBody := []byte(`{"model":"gpt-5","messages":[{"role":"user","content":"hi"}]}`)
		var req dto.GeneralOpenAIRequest
		require.NoError(t, common.Unmarshal(rawBody, &req))

		c, _ := newRelayContextWithBody(t, http.MethodPost, "/v1/chat/completions", rawBody, constant.ChannelTypeOA2, upstream.URL, boundSetting, oa2Other)
		common.SetContextKey(c, constant.ContextKeyOriginalModel, "gpt-5")
		info, err := relaycommon.GenRelayInfo(c, types.RelayFormatOpenAI, &req, nil)
		require.NoError(t, err)

		require.Nil(t, TextHelper(c, info))
		assert.Equal(t, "openai", lastHeaders.Get("X-Observed-Format"))
		assert.Equal(t, "/v1/chat/completions", lastHeaders.Get("X-Observed-Path"))
	})

	t.Run("bound OA2 Messages passes with ctx.format=claude and ctx.path=/v1/messages", func(t *testing.T) {
		rawBody := []byte(`{"model":"claude-sonnet-4-5","max_tokens":128,"messages":[{"role":"user","content":"hi"}]}`)
		var req dto.ClaudeRequest
		require.NoError(t, common.Unmarshal(rawBody, &req))

		c, _ := newRelayContextWithBody(t, http.MethodPost, "/v1/messages", rawBody, constant.ChannelTypeOA2, upstream.URL, boundSetting, oa2Other)
		common.SetContextKey(c, constant.ContextKeyOriginalModel, "claude-sonnet-4-5")
		info, err := relaycommon.GenRelayInfo(c, types.RelayFormatClaude, &req, nil)
		require.NoError(t, err)

		require.Nil(t, ClaudeHelper(c, info))
		assert.Equal(t, "claude", lastHeaders.Get("X-Observed-Format"))
		assert.Equal(t, "/v1/messages", lastHeaders.Get("X-Observed-Path"))
	})

	t.Run("unbound OA2 channel has zero plugin execution", func(t *testing.T) {
		rawBody, err := common.Marshal(map[string]any{"model": "gpt-5", "input": buildToolTurnInput(100, "")})
		require.NoError(t, err)
		var req dto.OpenAIResponsesRequest
		require.NoError(t, common.Unmarshal(rawBody, &req))

		unboundSetting := dto.ChannelSettings{}
		c, _ := newRelayContextWithBody(t, http.MethodPost, "/v1/responses", rawBody, constant.ChannelTypeOA2, upstream.URL, unboundSetting, oa2Other)
		common.SetContextKey(c, constant.ContextKeyOriginalModel, "gpt-5")
		info, err := relaycommon.GenRelayInfo(c, types.RelayFormatOpenAIResponses, &req, nil)
		require.NoError(t, err)

		require.Nil(t, ResponsesHelper(c, info))
		assert.Empty(t, lastHeaders.Get("X-Observed-Format"))
		assert.Equal(t, 100, countResponsesModelActions(gjson.GetBytes(lastBody, "input")))
		assert.Empty(t, info.RequestPluginSteps)
		assert.Empty(t, info.RequestPluginRecord)
	})
}

// Scenario 4: Streaming Responses + retry channel switch isolation + header/ApiKey protection.
func TestIntegrationStreamingAndRetryChannelSwitchIsolation(t *testing.T) {
	setupHistoryGuardFixture(t)

	// Plugin A marks header X-Plugin-A and also tries to touch custom credential header.
	const pluginASrc = `
export const meta = { apiVersion: 1, key: "rp_chan_a_hdr", name: "Chan A Header", version: "1.0.0", author: { name: "test" } };
export function outbound(ctx, req) {
	return {
		action: "continue",
		effects: [
			{ type: "header.patch", set: { "X-Plugin-A": "from-a", "X-Override-Target": "plugin-val" } }
		]
	};
}
`
	_, err := jsplugin.DefaultRegistry.Register(pluginASrc, jsplugin.Options{})
	require.NoError(t, err)
	t.Cleanup(func() { _ = jsplugin.DefaultRegistry.Unregister("rp_chan_a_hdr") })

	instances := request_plugin_setting.GetInstances()
	instances = append(instances, request_plugin_setting.Instance{
		ID:      "rp_plugin_a",
		Name:    "Plugin A",
		Plugin:  "rp_chan_a_hdr",
		Enabled: true,
		Config:  json.RawMessage(`{}`),
	})
	request_plugin_setting.SetInstances(instances)

	t.Run("streaming Responses compacts 100 turns and streams SSE cleanly", func(t *testing.T) {
		var capturedBody []byte
		upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			var readErr error
			capturedBody, readErr = io.ReadAll(r.Body)
			require.NoError(t, readErr)
			w.Header().Set("Content-Type", "text/event-stream")
			flusher, _ := w.(http.Flusher)
			_, _ = io.WriteString(w, "event: response.completed\ndata: {\"type\":\"response.completed\",\"response\":{\"id\":\"resp_s\",\"object\":\"response\",\"status\":\"completed\",\"model\":\"gpt-5\",\"output\":[{\"type\":\"message\",\"id\":\"m1\",\"status\":\"completed\",\"role\":\"assistant\",\"content\":[{\"type\":\"output_text\",\"text\":\"streamed\"}]}],\"usage\":{\"input_tokens\":12,\"output_tokens\":4,\"total_tokens\":16}}}\n\n")
			if flusher != nil {
				flusher.Flush()
			}
		}))
		t.Cleanup(upstream.Close)

		rawBody, err := common.Marshal(map[string]any{"model": "gpt-5", "stream": true, "input": buildToolTurnInput(100, "")})
		require.NoError(t, err)
		var req dto.OpenAIResponsesRequest
		require.NoError(t, common.Unmarshal(rawBody, &req))

		setting := dto.ChannelSettings{RequestPlugins: []string{"rp_history_guard"}}
		c, w := newRelayContextWithBody(t, http.MethodPost, "/v1/responses", rawBody, constant.ChannelTypeOpenAI, upstream.URL, setting, dto.ChannelOtherSettings{})
		common.SetContextKey(c, constant.ContextKeyOriginalModel, "gpt-5")
		info, err := relaycommon.GenRelayInfo(c, types.RelayFormatOpenAIResponses, &req, nil)
		require.NoError(t, err)

		require.Nil(t, ResponsesHelper(c, info))
		assert.Equal(t, 16, countResponsesModelActions(gjson.GetBytes(capturedBody, "input")))
		assert.Contains(t, w.Body.String(), "response.completed")
	})

	t.Run("retry channel switch isolates body and headers between Channel A and Channel B", func(t *testing.T) {
		var attemptBodies [][]byte
		var attemptHeaders []http.Header
		upstreamA := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			body, _ := io.ReadAll(r.Body)
			attemptBodies = append(attemptBodies, body)
			attemptHeaders = append(attemptHeaders, r.Header.Clone())
			w.Header().Set("Content-Type", "application/json")
			w.WriteHeader(http.StatusInternalServerError)
			_, _ = io.WriteString(w, `{"error":{"message":"channel A exploded","type":"server_error"}}`)
		}))
		t.Cleanup(upstreamA.Close)

		upstreamB := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			body, _ := io.ReadAll(r.Body)
			attemptBodies = append(attemptBodies, body)
			attemptHeaders = append(attemptHeaders, r.Header.Clone())
			w.Header().Set("Content-Type", "application/json")
			_, _ = io.WriteString(w, responsesOKJSON("gpt-5"))
		}))
		t.Cleanup(upstreamB.Close)

		rawBody, err := common.Marshal(map[string]any{"model": "gpt-5", "input": buildToolTurnInput(100, "")})
		require.NoError(t, err)
		var req dto.OpenAIResponsesRequest
		require.NoError(t, common.Unmarshal(rawBody, &req))

		// Attempt 1 on Channel A (bound to rp_history_guard + rp_plugin_a + header override on X-Override-Target).
		settingA := dto.ChannelSettings{RequestPlugins: []string{"rp_history_guard", "rp_plugin_a"}}
		c, _ := newRelayContextWithBody(t, http.MethodPost, "/v1/responses", rawBody, constant.ChannelTypeOpenAI, upstreamA.URL, settingA, dto.ChannelOtherSettings{})
		common.SetContextKey(c, constant.ContextKeyOriginalModel, "gpt-5")
		common.SetContextKey(c, constant.ContextKeyChannelHeaderOverride, map[string]any{"X-Override-Target": "channel-wins"})
		info, err := relaycommon.GenRelayInfo(c, types.RelayFormatOpenAIResponses, &req, nil)
		require.NoError(t, err)

		apiErrA := ResponsesHelper(c, info)
		require.NotNil(t, apiErrA)
		assert.Equal(t, http.StatusInternalServerError, apiErrA.StatusCode)
		require.Len(t, attemptBodies, 1)
		assert.Equal(t, 16, countResponsesModelActions(gjson.GetBytes(attemptBodies[0], "input")))
		assert.Equal(t, "from-a", attemptHeaders[0].Get("X-Plugin-A"))
		// Channel HeadersOverride must take precedence over plugin header.patch!
		assert.Equal(t, "channel-wins", attemptHeaders[0].Get("X-Override-Target"))
		// Verify plugin header override was marked on attempt A's step.
		stepsAfterA := len(info.RequestPluginSteps)
		require.GreaterOrEqual(t, stepsAfterA, 3)

		// Attempt 2 on Channel B (unbound, no header override) reusing the SAME gin.Context & RelayInfo!
		info.RetryIndex = 1
		common.SetContextKey(c, constant.ContextKeyChannelId, 202)
		common.SetContextKey(c, constant.ContextKeyChannelBaseUrl, upstreamB.URL)
		common.SetContextKey(c, constant.ContextKeyChannelSetting, dto.ChannelSettings{})
		common.SetContextKey(c, constant.ContextKeyChannelHeaderOverride, map[string]any(nil))

		require.Nil(t, ResponsesHelper(c, info))
		require.Len(t, attemptBodies, 2)
		// Channel B MUST receive original unpatched 100-turn body and NO Channel A headers!
		assert.Equal(t, 100, countResponsesModelActions(gjson.GetBytes(attemptBodies[1], "input")))
		assert.NotContains(t, string(attemptBodies[1]), "[HISTORY_FREEZE_V1]")
		assert.Empty(t, attemptHeaders[1].Get("X-Plugin-A"))
		// RequestPluginRecord is per-attempt (empty for unbound Channel B), while
		// RequestPluginSteps keeps attempt A's audit trail across attempts!
		assert.Empty(t, info.RequestPluginRecord)
		assert.Len(t, info.RequestPluginSteps, stepsAfterA)
	})

	t.Run("header.patch never modifies header containing info.ApiKey", func(t *testing.T) {
		info := &relaycommon.RelayInfo{
			ChannelMeta: &relaycommon.ChannelMeta{
				ApiKey: "sk-top-secret-key",
			},
			RequestPluginHeaders: []requestpatch.Effect{
				{
					Type:   requestpatch.EffectHeaderPatch,
					Set:    map[string]string{"X-Custom-Auth": "hijacked", "X-Safe-Header": "ok"},
					Remove: []string{"X-Custom-Auth-Remove"},
				},
			},
		}
		c, _ := gin.CreateTestContext(httptest.NewRecorder())
		c.Request = httptest.NewRequest(http.MethodPost, "/v1/responses", nil)
		upstreamReq := httptest.NewRequest(http.MethodPost, "https://example.com/v1/responses", nil)
		upstreamReq.Header.Set("X-Custom-Auth", "Token sk-top-secret-key")
		upstreamReq.Header.Set("X-Custom-Auth-Remove", "Bearer sk-top-secret-key")

		require.NoError(t, channel.ApplyHeaderOverrideToRequest(info, c, upstreamReq))
		assert.Equal(t, "Token sk-top-secret-key", upstreamReq.Header.Get("X-Custom-Auth"))
		assert.Equal(t, "Bearer sk-top-secret-key", upstreamReq.Header.Get("X-Custom-Auth-Remove"))
		assert.Equal(t, "ok", upstreamReq.Header.Get("X-Safe-Header"))
	})
}
