package relay

import (
	"bytes"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"sync"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/constant"
	"github.com/QuantumNous/new-api/dto"
	"github.com/QuantumNous/new-api/model"
	relaycommon "github.com/QuantumNous/new-api/relay/common"
	relayconstant "github.com/QuantumNous/new-api/relay/constant"
	"github.com/QuantumNous/new-api/relay/requestplugin"
	"github.com/QuantumNous/new-api/service"
	"github.com/QuantumNous/new-api/setting/billing_setting"
	"github.com/QuantumNous/new-api/setting/model_setting"
	"github.com/QuantumNous/new-api/types"

	"github.com/gin-gonic/gin"
	"github.com/glebarez/sqlite"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"github.com/tidwall/gjson"
	"gorm.io/gorm"
)

type reasoningSpeedFixture struct {
	db     *gorm.DB
	userID int
}

func setupReasoningSpeedFixture(t *testing.T) *reasoningSpeedFixture {
	t.Helper()
	gin.SetMode(gin.TestMode)
	service.InitHttpClient()

	db, err := gorm.Open(sqlite.Open(":memory:"), &gorm.Config{})
	require.NoError(t, err)
	require.NoError(t, db.AutoMigrate(&model.User{}, &model.Token{}, &model.Channel{}, &model.Log{}))

	user := &model.User{
		Username: "e2e_user",
		Password: "secret",
		Quota:    100_000_000,
		Status:   common.UserStatusEnabled,
		Group:    "default",
	}
	require.NoError(t, db.Create(user).Error)
	token := &model.Token{
		UserId:         user.Id,
		Name:           "e2e-token",
		Key:            "e2e-token-key",
		Status:         common.TokenStatusEnabled,
		RemainQuota:    100_000_000,
		UnlimitedQuota: true,
	}
	require.NoError(t, db.Create(token).Error)

	prevDB, prevLogDB := model.DB, model.LOG_DB
	prevRedis := common.RedisEnabled
	prevLogConsume := common.LogConsumeEnabled
	model.DB, model.LOG_DB = db, db
	common.RedisEnabled = false
	common.LogConsumeEnabled = true

	settings := model_setting.GetGlobalSettings()
	prevPassThrough := settings.PassThroughRequestEnabled
	prevResponsesPolicy := settings.ChatCompletionsToResponsesPolicy
	settings.PassThroughRequestEnabled = false
	settings.ChatCompletionsToResponsesPolicy.Enabled = false

	t.Cleanup(func() {
		model.DB, model.LOG_DB = prevDB, prevLogDB
		common.RedisEnabled = prevRedis
		common.LogConsumeEnabled = prevLogConsume
		settings.PassThroughRequestEnabled = prevPassThrough
		settings.ChatCompletionsToResponsesPolicy = prevResponsesPolicy
	})

	return &reasoningSpeedFixture{db: db, userID: user.Id}
}

func (f *reasoningSpeedFixture) lastLog(t *testing.T) model.Log {
	t.Helper()
	var logEntry model.Log
	require.NoError(t, f.db.Order("id desc").First(&logEntry).Error)
	return logEntry
}

func (f *reasoningSpeedFixture) userQuota(t *testing.T) int {
	t.Helper()
	var user model.User
	require.NoError(t, f.db.First(&user, f.userID).Error)
	return user.Quota
}

func newE2ERelayContext(
	t *testing.T,
	f *reasoningSpeedFixture,
	path string,
	rawBody []byte,
	headers map[string][]string,
	channelType int,
	baseURL string,
	apiKey string,
	setting dto.ChannelSettings,
	other dto.ChannelOtherSettings,
	modelName string,
	paramOverride map[string]any,
	modelMapping map[string]string,
) (*gin.Context, *httptest.ResponseRecorder) {
	t.Helper()
	w := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(w)
	req := httptest.NewRequest(http.MethodPost, path, bytes.NewReader(rawBody))
	req.Header.Set("Content-Type", "application/json")
	for k, vals := range headers {
		for _, v := range vals {
			req.Header.Add(k, v)
		}
	}
	c.Request = req
	storage, err := common.CreateBodyStorage(rawBody)
	require.NoError(t, err)
	c.Set(common.KeyBodyStorage, storage)

	common.SetContextKey(c, constant.ContextKeyUserId, f.userID)
	common.SetContextKey(c, constant.ContextKeyTokenId, 1)
	common.SetContextKey(c, constant.ContextKeyTokenGroup, "default")
	common.SetContextKey(c, constant.ContextKeyUsingGroup, "default")
	common.SetContextKey(c, constant.ContextKeyUserGroup, "default")
	common.SetContextKey(c, constant.ContextKeyUserQuota, f.userQuota(t))
	common.SetContextKey(c, constant.ContextKeyOriginalModel, modelName)
	common.SetContextKey(c, constant.ContextKeyChannelId, 201)
	common.SetContextKey(c, constant.ContextKeyChannelType, channelType)
	common.SetContextKey(c, constant.ContextKeyChannelBaseUrl, baseURL)
	common.SetContextKey(c, constant.ContextKeyChannelKey, apiKey)
	common.SetContextKey(c, constant.ContextKeyChannelSetting, setting)
	common.SetContextKey(c, constant.ContextKeyChannelOtherSetting, other)
	if len(paramOverride) > 0 {
		common.SetContextKey(c, constant.ContextKeyChannelParamOverride, paramOverride)
	}
	if len(modelMapping) > 0 {
		mappingBytes, err := common.Marshal(modelMapping)
		require.NoError(t, err)
		c.Set("model_mapping", string(mappingBytes))
	}
	c.Set("token_name", "e2e-token")
	c.Set("use_channel", []string{"201"})
	requestplugin.Prepare(c)
	return c, w
}

func basePriceData() types.PriceData {
	return types.PriceData{
		ModelRatio:      1.0,
		CompletionRatio: 1.0,
		GroupRatioInfo:  types.GroupRatioInfo{GroupRatio: 1.0},
	}
}

func TestE2EResponsesPersistentClockAndEffortMatrix(t *testing.T) {
	f := setupReasoningSpeedFixture(t)

	var mu sync.Mutex
	var capturedBody []byte
	var capturedPath string
	var responseStatus int
	var responseBody string

	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, err := io.ReadAll(r.Body)
		require.NoError(t, err)
		mu.Lock()
		capturedBody = body
		capturedPath = r.URL.Path
		status := responseStatus
		resp := responseBody
		mu.Unlock()
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(status)
		_, _ = io.WriteString(w, resp)
	}))
	t.Cleanup(upstream.Close)

	codexKey := `{"access_token":"tok_e2e","account_id":"acc_e2e"}`

	t.Run("Codex Persistent 6.3 Astra preserves deadline, unknown experimental, clock tool, no effort injection, log other accurate", func(t *testing.T) {
		mu.Lock()
		responseStatus = http.StatusOK
		responseBody = `{"id":"resp_p1","object":"response","status":"completed","model":"gpt-6.3-astra","service_tier":"priority","output":[{"type":"message","id":"msg_1","status":"completed","role":"assistant","content":[{"type":"output_text","text":"persistent ok"}]}],"usage":{"input_tokens":1000,"output_tokens":500,"total_tokens":1500}}`
		mu.Unlock()

		rawBody := []byte(`{
			"model":"gpt-6.3-astra",
			"input":"run long task",
			"service_tier":"priority",
			"reasoning":{
				"summary":"detailed",
				"generate_summary":"concise",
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
		var req dto.OpenAIResponsesRequest
		require.NoError(t, common.Unmarshal(rawBody, &req))

		c, rec := newE2ERelayContext(
			t, f, "/v1/responses", rawBody, nil,
			constant.ChannelTypeCodex, upstream.URL, codexKey,
			dto.ChannelSettings{},
			dto.ChannelOtherSettings{AllowServiceTier: true},
			"gpt-6.3-astra", nil, nil,
		)
		info, err := relaycommon.GenRelayInfo(c, types.RelayFormatOpenAIResponses, &req, nil)
		require.NoError(t, err)
		info.RelayMode = relayconstant.RelayModeResponses
		info.PriceData = basePriceData()

		apiErr := ResponsesHelper(c, info)
		require.Nil(t, apiErr)
		assert.Equal(t, http.StatusOK, rec.Code)

		mu.Lock()
		sent := append([]byte(nil), capturedBody...)
		path := capturedPath
		mu.Unlock()

		assert.Equal(t, "/backend-api/codex/responses", path)
		assert.Equal(t, "24h", gjson.GetBytes(sent, "reasoning.experimental.persistent.deadline").String())
		assert.True(t, gjson.GetBytes(sent, "reasoning.experimental.future_flag.enabled").Bool())
		assert.False(t, gjson.GetBytes(sent, "reasoning.effort").Exists(), "must not inject effort when Persistent is active")
		assert.Equal(t, "detailed", gjson.GetBytes(sent, "reasoning.summary").String())
		assert.Equal(t, "concise", gjson.GetBytes(sent, "reasoning.generate_summary").String())
		assert.Equal(t, "clock", gjson.GetBytes(sent, "tools.0.type").String())
		assert.Equal(t, "UTC", gjson.GetBytes(sent, "tools.0.timezone").String())
		assert.Equal(t, "priority", gjson.GetBytes(sent, "service_tier").String())

		logEntry := f.lastLog(t)
		assert.True(t, gjson.Get(logEntry.Other, "reasoning_persistent").Bool())
		assert.Equal(t, "24h", gjson.Get(logEntry.Other, "reasoning_persistent_deadline").String())
		assert.False(t, gjson.Get(logEntry.Other, "reasoning_effort").Exists(), "log must not display disabled or injected effort")
		assert.Equal(t, "detailed", gjson.Get(logEntry.Other, "reasoning_summary").String())
		assert.Equal(t, "priority", gjson.Get(logEntry.Other, "requested_service_tier").String())
		assert.Equal(t, "priority", gjson.Get(logEntry.Other, "actual_service_tier").String())
		assert.NotContains(t, logEntry.Other, "run long task", "request body must never be stored in log other")
	})

	t.Run("GPT-6.3 Astra ultrafast and reasoning.mode pro pass through and relay upstream 400 verbatim", func(t *testing.T) {
		mu.Lock()
		responseStatus = http.StatusBadRequest
		responseBody = `{"error":{"message":"gpt-6.3-astra does not support service_tier=ultrafast or reasoning.mode=pro","type":"invalid_request_error","code":"unsupported_value"}}`
		mu.Unlock()

		rawBody := []byte(`{
			"model":"gpt-6.3-astra",
			"input":"test unsupported",
			"service_tier":"ultrafast",
			"reasoning":{"mode":"pro","effort":"xhigh"}
		}`)
		var req dto.OpenAIResponsesRequest
		require.NoError(t, common.Unmarshal(rawBody, &req))

		c, _ := newE2ERelayContext(
			t, f, "/v1/responses", rawBody, nil,
			constant.ChannelTypeOpenAI, upstream.URL, "sk-openai-test",
			dto.ChannelSettings{},
			dto.ChannelOtherSettings{AllowServiceTier: true},
			"gpt-6.3-astra", nil, nil,
		)
		info, err := relaycommon.GenRelayInfo(c, types.RelayFormatOpenAIResponses, &req, nil)
		require.NoError(t, err)
		info.RelayMode = relayconstant.RelayModeResponses
		info.PriceData = basePriceData()

		apiErr := ResponsesHelper(c, info)
		require.NotNil(t, apiErr)
		assert.Equal(t, http.StatusBadRequest, apiErr.StatusCode)
		assert.Contains(t, apiErr.Error(), "gpt-6.3-astra does not support")

		mu.Lock()
		sent := append([]byte(nil), capturedBody...)
		mu.Unlock()
		assert.Equal(t, "ultrafast", gjson.GetBytes(sent, "service_tier").String())
		assert.Equal(t, "pro", gjson.GetBytes(sent, "reasoning.mode").String())
		assert.Equal(t, "xhigh", gjson.GetBytes(sent, "reasoning.effort").String())
	})

	t.Run("All 7 effort levels and service_tier survive model mapping, param override, and passthrough", func(t *testing.T) {
		efforts := []string{"none", "minimal", "low", "medium", "high", "xhigh", "max"}
		tiers := []string{"priority", "fast", "ultrafast", "auto", "default", "flex"}

		for i, effort := range efforts {
			tier := tiers[i%len(tiers)]
			mu.Lock()
			responseStatus = http.StatusOK
			responseBody = fmt.Sprintf(`{"id":"resp_e_%d","object":"response","status":"completed","model":"upstream-gpt-6","service_tier":%q,"output":[{"type":"message","id":"m1","status":"completed","role":"assistant","content":[{"type":"output_text","text":"ok"}]}],"usage":{"input_tokens":100,"output_tokens":50,"total_tokens":150}}`, i, tier)
			mu.Unlock()

			rawBody := []byte(fmt.Sprintf(`{"model":"alias-gpt","input":"hi","service_tier":%q,"reasoning":{"effort":%q}}`, tier, effort))
			var req dto.OpenAIResponsesRequest
			require.NoError(t, common.Unmarshal(rawBody, &req))

			c, _ := newE2ERelayContext(
				t, f, "/v1/responses", rawBody, nil,
				constant.ChannelTypeOpenAI, upstream.URL, "sk-openai-test",
				dto.ChannelSettings{},
				dto.ChannelOtherSettings{AllowServiceTier: true},
				"alias-gpt",
				map[string]any{"metadata": map[string]any{"env": "test"}},
				map[string]string{"alias-gpt": "upstream-gpt-6"},
			)
			info, err := relaycommon.GenRelayInfo(c, types.RelayFormatOpenAIResponses, &req, nil)
			require.NoError(t, err)
			info.RelayMode = relayconstant.RelayModeResponses
			info.PriceData = basePriceData()

			apiErr := ResponsesHelper(c, info)
			require.Nil(t, apiErr, "effort=%s tier=%s", effort, tier)

			mu.Lock()
			sent := append([]byte(nil), capturedBody...)
			mu.Unlock()
			assert.Equal(t, "upstream-gpt-6", gjson.GetBytes(sent, "model").String())
			assert.Equal(t, tier, gjson.GetBytes(sent, "service_tier").String())
			assert.Equal(t, effort, gjson.GetBytes(sent, "reasoning.effort").String())
			assert.Equal(t, "test", gjson.GetBytes(sent, "metadata.env").String())

			logEntry := f.lastLog(t)
			assert.Equal(t, effort, gjson.Get(logEntry.Other, "reasoning_effort").String())
			assert.Equal(t, tier, gjson.Get(logEntry.Other, "requested_service_tier").String())
			assert.Equal(t, tier, gjson.Get(logEntry.Other, "actual_service_tier").String())
		}

		// Passthrough mode preserves Persistent, clock tool, and service_tier even when allow_service_tier=false.
		mu.Lock()
		responseStatus = http.StatusOK
		responseBody = `{"id":"resp_pt","object":"response","status":"completed","model":"gpt-6.3-astra","service_tier":"fast","output":[{"type":"message","id":"m1","status":"completed","role":"assistant","content":[{"type":"output_text","text":"pt ok"}]}],"usage":{"input_tokens":100,"output_tokens":50,"total_tokens":150}}`
		mu.Unlock()

		ptBody := []byte(`{"model":"gpt-6.3-astra","input":"passthrough","service_tier":"fast","reasoning":{"experimental":{"persistent":{"deadline":"12h"},"extra_k":1}},"tools":[{"type":"clock"}]}`)
		var ptReq dto.OpenAIResponsesRequest
		require.NoError(t, common.Unmarshal(ptBody, &ptReq))

		c, _ := newE2ERelayContext(
			t, f, "/v1/responses", ptBody, nil,
			constant.ChannelTypeOpenAI, upstream.URL, "sk-openai-test",
			dto.ChannelSettings{PassThroughBodyEnabled: true},
			dto.ChannelOtherSettings{AllowServiceTier: false},
			"gpt-6.3-astra", nil, nil,
		)
		info, err := relaycommon.GenRelayInfo(c, types.RelayFormatOpenAIResponses, &ptReq, nil)
		require.NoError(t, err)
		info.RelayMode = relayconstant.RelayModeResponses
		info.PriceData = basePriceData()

		require.Nil(t, ResponsesHelper(c, info))
		mu.Lock()
		sent := append([]byte(nil), capturedBody...)
		mu.Unlock()
		assert.Equal(t, "fast", gjson.GetBytes(sent, "service_tier").String())
		assert.Equal(t, "12h", gjson.GetBytes(sent, "reasoning.experimental.persistent.deadline").String())
		assert.Equal(t, int64(1), gjson.GetBytes(sent, "reasoning.experimental.extra_k").Int())
		assert.Equal(t, "clock", gjson.GetBytes(sent, "tools.0.type").String())

		logEntry := f.lastLog(t)
		assert.True(t, gjson.Get(logEntry.Other, "reasoning_persistent").Bool())
		assert.Equal(t, "12h", gjson.Get(logEntry.Other, "reasoning_persistent_deadline").String())
		assert.Equal(t, "fast", gjson.Get(logEntry.Other, "requested_service_tier").String())
		assert.Equal(t, "fast", gjson.Get(logEntry.Other, "actual_service_tier").String())
	})

	t.Run("Channel allow_persistent=false strips persistent without injecting effort disabled", func(t *testing.T) {
		mu.Lock()
		responseStatus = http.StatusOK
		responseBody = `{"id":"resp_np","object":"response","status":"completed","model":"gpt-6.3-astra","output":[{"type":"message","id":"m1","status":"completed","role":"assistant","content":[{"type":"output_text","text":"ok"}]}],"usage":{"input_tokens":100,"output_tokens":50,"total_tokens":150}}`
		mu.Unlock()

		allowFalse := false
		rawBody := []byte(`{"model":"gpt-6.3-astra","input":"no persistent","reasoning":{"experimental":{"persistent":{"deadline":"24h"},"other_flag":1}}}`)
		var req dto.OpenAIResponsesRequest
		require.NoError(t, common.Unmarshal(rawBody, &req))

		c, _ := newE2ERelayContext(
			t, f, "/v1/responses", rawBody, nil,
			constant.ChannelTypeOpenAI, upstream.URL, "sk-openai-test",
			dto.ChannelSettings{},
			dto.ChannelOtherSettings{AllowPersistent: &allowFalse},
			"gpt-6.3-astra", nil, nil,
		)
		info, err := relaycommon.GenRelayInfo(c, types.RelayFormatOpenAIResponses, &req, nil)
		require.NoError(t, err)
		info.RelayMode = relayconstant.RelayModeResponses
		info.PriceData = basePriceData()

		require.Nil(t, ResponsesHelper(c, info))
		mu.Lock()
		sent := append([]byte(nil), capturedBody...)
		mu.Unlock()
		assert.False(t, gjson.GetBytes(sent, "reasoning.experimental.persistent").Exists())
		assert.Equal(t, int64(1), gjson.GetBytes(sent, "reasoning.experimental.other_flag").Int())
		assert.False(t, gjson.GetBytes(sent, "reasoning.effort").Exists(), "must not rewrite to effort disabled")

		logEntry := f.lastLog(t)
		assert.False(t, gjson.Get(logEntry.Other, "reasoning_persistent").Exists())
		assert.False(t, gjson.Get(logEntry.Other, "reasoning_effort").Exists())
	})
}

func TestE2EChannelDefaultsClientOverrideAndUnboundZeroImpact(t *testing.T) {
	f := setupReasoningSpeedFixture(t)

	var mu sync.Mutex
	var capturedBody []byte
	var capturedHeaders http.Header

	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, err := io.ReadAll(r.Body)
		require.NoError(t, err)
		mu.Lock()
		capturedBody = body
		capturedHeaders = r.Header.Clone()
		mu.Unlock()
		w.Header().Set("Content-Type", "application/json")
		if r.URL.Path == "/v1/messages" {
			_, _ = io.WriteString(w, `{"id":"msg_1","type":"message","role":"assistant","model":"claude-opus-4-6","content":[{"type":"text","text":"ok"}],"stop_reason":"end_turn","usage":{"input_tokens":100,"output_tokens":50,"speed":"fast","service_tier":"standard_only"}}`)
			return
		}
		_, _ = io.WriteString(w, `{"id":"chatcmpl_1","object":"chat.completion","created":1,"model":"gpt-5.4","service_tier":"priority","choices":[{"index":0,"message":{"role":"assistant","content":"ok"},"finish_reason":"stop"}],"usage":{"prompt_tokens":100,"completion_tokens":50,"total_tokens":150}}`)
	}))
	t.Cleanup(upstream.Close)

	t.Run("Unbound existing channel strips service_tier and speed+fast-mode beta (zero impact)", func(t *testing.T) {
		rawBody := []byte(`{"model":"claude-opus-4-6","max_tokens":1024,"speed":"fast","service_tier":"auto","messages":[{"role":"user","content":"hi"}]}`)
		var req dto.ClaudeRequest
		require.NoError(t, common.Unmarshal(rawBody, &req))

		c, _ := newE2ERelayContext(
			t, f, "/v1/messages", rawBody,
			map[string][]string{"anthropic-beta": {"fast-mode-2026-02-01,interleaved-thinking-2025-05-14"}},
			constant.ChannelTypeAnthropic, upstream.URL, "sk-ant-test",
			dto.ChannelSettings{},
			dto.ChannelOtherSettings{}, // untouched existing channel defaults
			"claude-opus-4-6", nil, nil,
		)
		info, err := relaycommon.GenRelayInfo(c, types.RelayFormatClaude, &req, nil)
		require.NoError(t, err)
		info.RelayMode = relayconstant.RelayModeChatCompletions
		info.PriceData = basePriceData()

		require.Nil(t, ClaudeHelper(c, info))

		mu.Lock()
		sent := append([]byte(nil), capturedBody...)
		beta := capturedHeaders.Get("anthropic-beta")
		mu.Unlock()
		assert.False(t, gjson.GetBytes(sent, "speed").Exists())
		assert.False(t, gjson.GetBytes(sent, "service_tier").Exists())
		assert.NotContains(t, beta, "fast-mode-")
		assert.Contains(t, beta, "interleaved-thinking-2025-05-14")
	})

	t.Run("Channel default_speed injects fast + beta header when omitted, client explicit standard wins", func(t *testing.T) {
		// Client omits speed -> channel default "fast" + fast-mode-2026-02-01 beta applied.
		rawOmit := []byte(`{"model":"claude-opus-4-6","max_tokens":1024,"inference_geo":"us","context_management":{"edits":[]},"output_config":{"format":{"type":"json_schema"}},"messages":[{"role":"user","content":"hi"}]}`)
		var reqOmit dto.ClaudeRequest
		require.NoError(t, common.Unmarshal(rawOmit, &reqOmit))

		c1, _ := newE2ERelayContext(
			t, f, "/v1/messages", rawOmit, nil,
			constant.ChannelTypeAnthropic, upstream.URL, "sk-ant-test",
			dto.ChannelSettings{},
			dto.ChannelOtherSettings{
				AllowInferenceGeo:  true,
				DefaultSpeed:       "fast",
				DefaultServiceTier: "standard_only",
			},
			"claude-opus-4-6", nil, nil,
		)
		info1, err := relaycommon.GenRelayInfo(c1, types.RelayFormatClaude, &reqOmit, nil)
		require.NoError(t, err)
		info1.RelayMode = relayconstant.RelayModeChatCompletions
		info1.PriceData = basePriceData()

		require.Nil(t, ClaudeHelper(c1, info1))
		mu.Lock()
		sent1 := append([]byte(nil), capturedBody...)
		beta1 := capturedHeaders.Get("anthropic-beta")
		mu.Unlock()
		assert.Equal(t, "fast", gjson.GetBytes(sent1, "speed").String())
		assert.Equal(t, "standard_only", gjson.GetBytes(sent1, "service_tier").String())
		assert.Equal(t, "us", gjson.GetBytes(sent1, "inference_geo").String())
		assert.True(t, gjson.GetBytes(sent1, "context_management.edits").Exists())
		assert.Equal(t, "json_schema", gjson.GetBytes(sent1, "output_config.format.type").String())
		assert.Contains(t, beta1, relaycommon.ClaudeFastModeBetaToken)

		log1 := f.lastLog(t)
		assert.Equal(t, "fast", gjson.Get(log1.Other, "requested_speed").String())
		assert.Equal(t, "fast", gjson.Get(log1.Other, "actual_speed").String())
		assert.Equal(t, "standard_only", gjson.Get(log1.Other, "requested_service_tier").String())
		assert.Equal(t, "standard_only", gjson.Get(log1.Other, "actual_service_tier").String())

		// Client explicitly sends speed:"standard" & service_tier:"auto" -> client wins over channel defaults.
		rawExplicit := []byte(`{"model":"claude-opus-4-6","max_tokens":1024,"speed":"standard","service_tier":"auto","messages":[{"role":"user","content":"hi"}]}`)
		var reqExplicit dto.ClaudeRequest
		require.NoError(t, common.Unmarshal(rawExplicit, &reqExplicit))

		c2, _ := newE2ERelayContext(
			t, f, "/v1/messages", rawExplicit, nil,
			constant.ChannelTypeAnthropic, upstream.URL, "sk-ant-test",
			dto.ChannelSettings{},
			dto.ChannelOtherSettings{
				DefaultSpeed:       "fast",
				DefaultServiceTier: "standard_only",
			},
			"claude-opus-4-6", nil, nil,
		)
		info2, err := relaycommon.GenRelayInfo(c2, types.RelayFormatClaude, &reqExplicit, nil)
		require.NoError(t, err)
		info2.RelayMode = relayconstant.RelayModeChatCompletions
		info2.PriceData = basePriceData()

		require.Nil(t, ClaudeHelper(c2, info2))
		mu.Lock()
		sent2 := append([]byte(nil), capturedBody...)
		beta2 := capturedHeaders.Get("anthropic-beta")
		mu.Unlock()
		assert.Equal(t, "standard", gjson.GetBytes(sent2, "speed").String())
		assert.Equal(t, "auto", gjson.GetBytes(sent2, "service_tier").String())
		assert.NotContains(t, beta2, "fast-mode-")
	})

	t.Run("OpenAI Chat default_service_tier applied when omitted, client explicit default wins", func(t *testing.T) {
		rawOmit := []byte(`{"model":"gpt-5.4","messages":[{"role":"user","content":"hi"}]}`)
		var reqOmit dto.GeneralOpenAIRequest
		require.NoError(t, common.Unmarshal(rawOmit, &reqOmit))

		c1, _ := newE2ERelayContext(
			t, f, "/v1/chat/completions", rawOmit, nil,
			constant.ChannelTypeOpenAI, upstream.URL, "sk-oai-test",
			dto.ChannelSettings{},
			dto.ChannelOtherSettings{DefaultServiceTier: "priority"},
			"gpt-5.4", nil, nil,
		)
		info1, err := relaycommon.GenRelayInfo(c1, types.RelayFormatOpenAI, &reqOmit, nil)
		require.NoError(t, err)
		info1.RelayMode = relayconstant.RelayModeChatCompletions
		info1.PriceData = basePriceData()

		require.Nil(t, TextHelper(c1, info1))
		mu.Lock()
		sent1 := append([]byte(nil), capturedBody...)
		mu.Unlock()
		assert.Equal(t, "priority", gjson.GetBytes(sent1, "service_tier").String())

		rawExplicit := []byte(`{"model":"gpt-5.4","service_tier":"default","messages":[{"role":"user","content":"hi"}]}`)
		var reqExplicit dto.GeneralOpenAIRequest
		require.NoError(t, common.Unmarshal(rawExplicit, &reqExplicit))

		c2, _ := newE2ERelayContext(
			t, f, "/v1/chat/completions", rawExplicit, nil,
			constant.ChannelTypeOpenAI, upstream.URL, "sk-oai-test",
			dto.ChannelSettings{},
			dto.ChannelOtherSettings{DefaultServiceTier: "priority"},
			"gpt-5.4", nil, nil,
		)
		info2, err := relaycommon.GenRelayInfo(c2, types.RelayFormatOpenAI, &reqExplicit, nil)
		require.NoError(t, err)
		info2.RelayMode = relayconstant.RelayModeChatCompletions
		info2.PriceData = basePriceData()

		require.Nil(t, TextHelper(c2, info2))
		mu.Lock()
		sent2 := append([]byte(nil), capturedBody...)
		mu.Unlock()
		assert.Equal(t, "default", gjson.GetBytes(sent2, "service_tier").String())
	})
}

func TestE2EEffectiveTierBillingMultiplierAndDowngradeRefund(t *testing.T) {
	f := setupReasoningSpeedFixture(t)

	var mu sync.Mutex
	var responseTier string
	var responseSpeed string

	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		mu.Lock()
		tier := responseTier
		speed := responseSpeed
		mu.Unlock()
		w.Header().Set("Content-Type", "application/json")
		if r.URL.Path == "/v1/messages" {
			_, _ = io.WriteString(w, fmt.Sprintf(`{"id":"msg_b","type":"message","role":"assistant","model":"claude-opus-4-6","content":[{"type":"text","text":"ok"}],"stop_reason":"end_turn","usage":{"input_tokens":1000,"output_tokens":500,"speed":%q,"service_tier":"standard_only"}}`, speed))
			return
		}
		_, _ = io.WriteString(w, fmt.Sprintf(`{"id":"chatcmpl_b","object":"chat.completion","created":1,"model":"gpt-5.4","service_tier":%q,"choices":[{"index":0,"message":{"role":"assistant","content":"ok"},"finish_reason":"stop"}],"usage":{"prompt_tokens":1000,"completion_tokens":500,"total_tokens":1500}}`, tier))
	}))
	t.Cleanup(upstream.Close)

	cleanup := billing_setting.SetSpeedTierRatioForTest(map[string]float64{
		"openai:priority": 2.0,
		"claude:fast":     6.0,
	})
	defer cleanup()

	// 1. OpenAI requested priority, upstream confirms priority -> 2x (1500 * 2 = 3000)
	mu.Lock()
	responseTier = "priority"
	mu.Unlock()
	rawOAI := []byte(`{"model":"gpt-5.4","service_tier":"priority","messages":[{"role":"user","content":"hi"}]}`)
	var oaiReq1 dto.GeneralOpenAIRequest
	require.NoError(t, common.Unmarshal(rawOAI, &oaiReq1))
	c1, _ := newE2ERelayContext(
		t, f, "/v1/chat/completions", rawOAI, nil,
		constant.ChannelTypeOpenAI, upstream.URL, "sk-oai-test",
		dto.ChannelSettings{},
		dto.ChannelOtherSettings{AllowServiceTier: true},
		"gpt-5.4", nil, nil,
	)
	info1, err := relaycommon.GenRelayInfo(c1, types.RelayFormatOpenAI, &oaiReq1, nil)
	require.NoError(t, err)
	info1.RelayMode = relayconstant.RelayModeChatCompletions
	info1.PriceData = basePriceData()
	require.Nil(t, TextHelper(c1, info1))
	log1 := f.lastLog(t)
	assert.Equal(t, 3000, log1.Quota)
	assert.Equal(t, "priority", gjson.Get(log1.Other, "requested_service_tier").String())
	assert.Equal(t, "priority", gjson.Get(log1.Other, "actual_service_tier").String())
	assert.Equal(t, 2.0, gjson.Get(log1.Other, "speed_tier_ratio").Float())

	// 2. OpenAI requested priority, upstream downgrades to default -> 1x (1500)
	mu.Lock()
	responseTier = "default"
	mu.Unlock()
	var oaiReq2 dto.GeneralOpenAIRequest
	require.NoError(t, common.Unmarshal(rawOAI, &oaiReq2))
	c2, _ := newE2ERelayContext(
		t, f, "/v1/chat/completions", rawOAI, nil,
		constant.ChannelTypeOpenAI, upstream.URL, "sk-oai-test",
		dto.ChannelSettings{},
		dto.ChannelOtherSettings{AllowServiceTier: true},
		"gpt-5.4", nil, nil,
	)
	info2, err := relaycommon.GenRelayInfo(c2, types.RelayFormatOpenAI, &oaiReq2, nil)
	require.NoError(t, err)
	info2.RelayMode = relayconstant.RelayModeChatCompletions
	info2.PriceData = basePriceData()
	require.Nil(t, TextHelper(c2, info2))
	log2 := f.lastLog(t)
	assert.Equal(t, 1500, log2.Quota)
	assert.Equal(t, "priority", gjson.Get(log2.Other, "requested_service_tier").String())
	assert.Equal(t, "default", gjson.Get(log2.Other, "actual_service_tier").String())
	assert.False(t, gjson.Get(log2.Other, "speed_tier_ratio").Exists())

	// 3. Claude requested fast, upstream confirms usage.speed="fast" -> 6x (1500 * 6 = 9000)
	mu.Lock()
	responseSpeed = "fast"
	mu.Unlock()
	rawClaude := []byte(`{"model":"claude-opus-4-6","max_tokens":1024,"speed":"fast","messages":[{"role":"user","content":"hi"}]}`)
	var claudeReq dto.ClaudeRequest
	require.NoError(t, common.Unmarshal(rawClaude, &claudeReq))
	c3, _ := newE2ERelayContext(
		t, f, "/v1/messages", rawClaude, nil,
		constant.ChannelTypeAnthropic, upstream.URL, "sk-ant-test",
		dto.ChannelSettings{},
		dto.ChannelOtherSettings{AllowSpeed: true},
		"claude-opus-4-6", nil, nil,
	)
	info3, err := relaycommon.GenRelayInfo(c3, types.RelayFormatClaude, &claudeReq, nil)
	require.NoError(t, err)
	info3.RelayMode = relayconstant.RelayModeChatCompletions
	info3.PriceData = basePriceData()
	require.Nil(t, ClaudeHelper(c3, info3))
	log3 := f.lastLog(t)
	assert.Equal(t, 9000, log3.Quota)
	assert.Equal(t, "fast", gjson.Get(log3.Other, "actual_speed").String())
	assert.Equal(t, "standard_only", gjson.Get(log3.Other, "actual_service_tier").String())
	assert.Equal(t, 6.0, gjson.Get(log3.Other, "speed_tier_ratio").Float())
}

func TestE2ECrossFormatChatToClaudeAndClaudeToOpenAI(t *testing.T) {
	f := setupReasoningSpeedFixture(t)

	var mu sync.Mutex
	var capturedBody []byte
	var capturedHeaders http.Header

	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, err := io.ReadAll(r.Body)
		require.NoError(t, err)
		mu.Lock()
		capturedBody = body
		capturedHeaders = r.Header.Clone()
		mu.Unlock()
		w.Header().Set("Content-Type", "application/json")
		if r.URL.Path == "/v1/messages" {
			_, _ = io.WriteString(w, `{"id":"msg_cf","type":"message","role":"assistant","model":"claude-opus-4-6","content":[{"type":"text","text":"converted ok"}],"stop_reason":"end_turn","usage":{"input_tokens":100,"output_tokens":50,"speed":"fast","service_tier":"auto"}}`)
			return
		}
		_, _ = io.WriteString(w, `{"id":"chatcmpl_cf","object":"chat.completion","created":1,"model":"gpt-5.4","service_tier":"priority","choices":[{"index":0,"message":{"role":"assistant","content":"converted ok"},"finish_reason":"stop"}],"usage":{"prompt_tokens":100,"completion_tokens":50,"total_tokens":150}}`)
	}))
	t.Cleanup(upstream.Close)

	t.Run("OpenAI Chat service_tier priority + effort xhigh -> Claude Messages speed fast + fast-mode beta + output_config.effort", func(t *testing.T) {
		rawBody := []byte(`{"model":"claude-opus-4-6","service_tier":"priority","reasoning_effort":"xhigh","messages":[{"role":"user","content":"solve"}]}`)
		var req dto.GeneralOpenAIRequest
		require.NoError(t, common.Unmarshal(rawBody, &req))

		c, _ := newE2ERelayContext(
			t, f, "/v1/chat/completions", rawBody, nil,
			constant.ChannelTypeAnthropic, upstream.URL, "sk-ant-test",
			dto.ChannelSettings{},
			dto.ChannelOtherSettings{AllowSpeed: true, AllowServiceTier: true},
			"claude-opus-4-6", nil, nil,
		)
		info, err := relaycommon.GenRelayInfo(c, types.RelayFormatOpenAI, &req, nil)
		require.NoError(t, err)
		info.RelayMode = relayconstant.RelayModeChatCompletions
		info.PriceData = basePriceData()

		require.Nil(t, TextHelper(c, info))

		mu.Lock()
		sent := append([]byte(nil), capturedBody...)
		beta := capturedHeaders.Get("anthropic-beta")
		mu.Unlock()
		assert.Equal(t, "fast", gjson.GetBytes(sent, "speed").String())
		assert.False(t, gjson.GetBytes(sent, "service_tier").Exists(), "OpenAI priority must NOT be written to Anthropic service_tier")
		assert.Equal(t, "xhigh", gjson.GetBytes(sent, "output_config.effort").String())
		assert.Equal(t, "adaptive", gjson.GetBytes(sent, "thinking.type").String())
		assert.Contains(t, beta, relaycommon.ClaudeFastModeBetaToken)
	})

	t.Run("OpenAI Chat ultrafast -> Claude Messages returns explicit 400 error (no silent drop)", func(t *testing.T) {
		rawBody := []byte(`{"model":"claude-opus-4-6","service_tier":"ultrafast","messages":[{"role":"user","content":"solve"}]}`)
		var req dto.GeneralOpenAIRequest
		require.NoError(t, common.Unmarshal(rawBody, &req))

		c, _ := newE2ERelayContext(
			t, f, "/v1/chat/completions", rawBody, nil,
			constant.ChannelTypeAnthropic, upstream.URL, "sk-ant-test",
			dto.ChannelSettings{},
			dto.ChannelOtherSettings{AllowSpeed: true, AllowServiceTier: true},
			"claude-opus-4-6", nil, nil,
		)
		info, err := relaycommon.GenRelayInfo(c, types.RelayFormatOpenAI, &req, nil)
		require.NoError(t, err)
		info.RelayMode = relayconstant.RelayModeChatCompletions
		info.PriceData = basePriceData()

		apiErr := TextHelper(c, info)
		require.NotNil(t, apiErr)
		assert.Contains(t, apiErr.Error(), "ultrafast")
	})

	t.Run("Claude Messages speed fast + output_config effort max -> OpenAI Chat service_tier priority + reasoning_effort max", func(t *testing.T) {
		rawBody := []byte(`{"model":"gpt-5.4","max_tokens":1024,"speed":"fast","output_config":{"effort":"max"},"messages":[{"role":"user","content":"solve"}]}`)
		var req dto.ClaudeRequest
		require.NoError(t, common.Unmarshal(rawBody, &req))

		c, _ := newE2ERelayContext(
			t, f, "/v1/messages", rawBody, nil,
			constant.ChannelTypeOpenAI, upstream.URL, "sk-oai-test",
			dto.ChannelSettings{},
			dto.ChannelOtherSettings{AllowServiceTier: true, AllowSpeed: true},
			"gpt-5.4", nil, nil,
		)
		info, err := relaycommon.GenRelayInfo(c, types.RelayFormatClaude, &req, nil)
		require.NoError(t, err)
		info.RelayMode = relayconstant.RelayModeChatCompletions
		info.PriceData = basePriceData()

		require.Nil(t, ClaudeHelper(c, info))

		mu.Lock()
		sent := append([]byte(nil), capturedBody...)
		mu.Unlock()
		assert.Equal(t, "priority", gjson.GetBytes(sent, "service_tier").String())
		assert.Equal(t, "max", gjson.GetBytes(sent, "reasoning_effort").String())
	})
}
