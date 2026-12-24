package dto

import (
	"fmt"
	"net/url"
	"regexp"
	"strings"
	"sync"
	"time"

	"github.com/QuantumNous/new-api/constant"
)

type ChannelSettings struct {
	// TaskPluginKey 绑定的任务插件（仅任务插件渠道类型 61 使用）
	TaskPluginKey string `json:"task_plugin_key,omitempty"`
	// RequestPlugins 绑定的请求处理插件实例 ID 列表（按渠道执行顺序排列）
	RequestPlugins         []string `json:"request_plugins,omitempty"`
	ForceFormat            bool     `json:"force_format,omitempty"`
	ThinkingToContent      bool   `json:"thinking_to_content,omitempty"`
	Proxy                  string `json:"proxy"`
	PassThroughBodyEnabled bool   `json:"pass_through_body_enabled,omitempty"`
	// PassThroughHeadersEnabled 仅转发客户端头、渠道凭据和显式头覆盖，不补充适配器默认头。
	// 过滤网关凭据、Cookie、代理/CDN 及逐跳头；保留重复头和 Accept-Encoding。
	// 与请求体透传同时开启且关闭模型重定向时，保留原始请求体及其 Content-Type。
	PassThroughHeadersEnabled bool `json:"pass_through_headers_enabled,omitempty"`
	// PassThroughRewriteModelEnabled 透传请求体时按模型重定向仅改写 body 中的 model 字段
	PassThroughRewriteModelEnabled bool   `json:"pass_through_rewrite_model_enabled,omitempty"`
	SystemPrompt                   string `json:"system_prompt,omitempty"`
	SystemPromptOverride           bool   `json:"system_prompt_override,omitempty"`
	// RetryTimes 渠道级重试次数，0 表示使用全局 RetryTimes
	RetryTimes int `json:"retry_times,omitempty"`
	// RetryOnSameChannel 开启后失败时在同一渠道上重试，不切换到其他渠道
	RetryOnSameChannel bool `json:"retry_on_same_channel,omitempty"`
	// RetryStatusCodes 渠道级重试错误码（如 "429,500-503"），非空时覆盖全局 AutomaticRetryStatusCodes
	RetryStatusCodes string `json:"retry_status_codes,omitempty"`
	// RetryExhaustedTransfer 仅 RetryOnSameChannel 时有效：重试耗尽后是否转移到其他渠道（nil/true = 转移，false = 直接失败）
	RetryExhaustedTransfer *bool `json:"retry_exhausted_transfer,omitempty"`
	// DailyRequestLimit 渠道每日请求次数上限（所有模型合计，含重试与渠道测试），0 表示不限制。
	// 达到上限后当天该渠道不再参与选路，次日自动恢复。
	DailyRequestLimit int64 `json:"daily_request_limit,omitempty"`
	// DailyRequestLimitUTCOffset 每日计数的日切时区，为相对 UTC 的分钟偏移
	// （如 480 = UTC+8，0 = UTC）；nil 表示跟随服务器本地时区。
	// 用于对齐上游免费额度的重置时间。
	DailyRequestLimitUTCOffset *int `json:"daily_request_limit_utc_offset,omitempty"`
	// DailyRequestLimitTimezone 每日计数日切的 IANA 时区名（如 "America/Los_Angeles"），
	// 由时区数据库自动处理夏令时；非空且可加载时优先于 DailyRequestLimitUTCOffset。
	// 用于对齐按当地午夜重置的上游免费额度（如 Google AI Studio 的 RPD 按太平洋时间午夜重置）。
	DailyRequestLimitTimezone string `json:"daily_request_limit_timezone,omitempty"`
	// DailySuccessLimit 每日成功次数上限，与 DailyRequestLimit 共用日切时区。
	DailySuccessLimit int64 `json:"daily_success_limit,omitempty"`
	// ConcurrencyLimit 同时处理的上游请求数上限，0 表示不限制。
	ConcurrencyLimit int64 `json:"concurrency_limit,omitempty"`
	// RateLimitPeriodMinutes 渠道级请求频率限制的周期（分钟），0 表示 1 分钟。与用户/分组级的
	// 模型请求限速同构，但作用于渠道：达到上限后该渠道在本周期内不再参与选路，下一周期自动恢复。
	RateLimitPeriodMinutes int `json:"rate_limit_period_minutes,omitempty"`
	// RateLimitMaxRequests 每周期最多承接的请求次数（含失败、重试与渠道测试）。
	// 周期为 1 分钟时即为 RPM 上限，不另设 rpm_limit；0 表示不限制。
	RateLimitMaxRequests int64 `json:"rate_limit_max_requests,omitempty"`
	// RateLimitMaxSuccess 每周期最多在该渠道上成功完成的请求次数，0 表示不限制。
	RateLimitMaxSuccess int64 `json:"rate_limit_max_success,omitempty"`
	// RateLimitMaxTokens 每周期最多消耗的 Token 总数（输入 + 输出），0 表示不限制。
	// 周期为 1 分钟时即为 TPM 上限。
	RateLimitMaxTokens int64 `json:"rate_limit_max_tokens,omitempty"`
	// AutoDisableStatusCodes 渠道级自动禁用状态码（如 "401,429"）。非空时替换全局
	// AutomaticDisableStatusCodes 用于本渠道的状态码判定，并视为该渠道显式开启了自动禁用
	// （不再要求全局"失败时自动禁用"开关）；关键词与 channel: 类错误仍按全局规则处理。
	// 渠道自身的 auto_ban 关闭时依然不会禁用。多密钥渠道命中时只禁用当前密钥。
	AutoDisableStatusCodes string `json:"auto_disable_status_codes,omitempty"`
	// AutoRecoveryEnabled 渠道级自动恢复：由系统任务按渠道自己的间隔定时测试被自动禁用的密钥
	// （多密钥渠道逐把测试）或被自动禁用的渠道本身，测试通过即恢复。
	// 与全局定时测试、全局"成功时自动启用"开关相互独立。
	AutoRecoveryEnabled bool `json:"auto_recovery_enabled,omitempty"`
	// AutoRecoveryIntervalMinutes 自动恢复的测试间隔（分钟），0 表示使用 DefaultAutoRecoveryIntervalMinutes。
	AutoRecoveryIntervalMinutes int `json:"auto_recovery_interval_minutes,omitempty"`
	// TestCacheBustEnabled 渠道测试时在提示词里注入当前时间，使每次测试的请求体都不同。
	// 上游网关/中转对相同请求体返回缓存响应时，测试会把已失效的密钥误判为可用；
	// 注入时间后每次都是真实的上游请求。对手动测试、全局定时测试和自动恢复一并生效。
	TestCacheBustEnabled bool `json:"test_cache_bust_enabled,omitempty"`
	// DisableKeepAlive 让本渠道的每个出站请求独占一条新建连接，请求结束后立即关闭，
	// 不复用连接池中的空闲连接（同时禁用 HTTP/2，避免并发请求多路复用同一条连接）。
	// 用于代理池入口按连接分配不同出口 IP 的场景：不开启时同一出口会被连续复用。
	DisableKeepAlive bool `json:"disable_keep_alive,omitempty"`
}

// BindsTaskPlugin reports whether the channel is bound to the task plugin.
func (s ChannelSettings) BindsTaskPlugin(key string) bool {
	return key != "" && s.TaskPluginKey == key
}

// TaskPluginBindings returns the task plugins the channel binds.
func (s ChannelSettings) TaskPluginBindings() []string {
	if s.TaskPluginKey == "" {
		return []string{}
	}
	return []string{s.TaskPluginKey}
}

const (
	// DefaultAutoRecoveryIntervalMinutes 渠道级自动恢复测试的默认间隔。
	DefaultAutoRecoveryIntervalMinutes = 10
	// MaxAutoRecoveryIntervalMinutes 自动恢复测试间隔的上限（一天）。
	MaxAutoRecoveryIntervalMinutes = 24 * 60
	// MaxRateLimitPeriodMinutes 渠道级请求频率限制周期的上限（一天），更长的周期请改用每日请求上限。
	MaxRateLimitPeriodMinutes = 24 * 60
)

// AutoRecoveryInterval 返回渠道级自动恢复的测试间隔，未配置（0）时回退到默认值。
func (s ChannelSettings) AutoRecoveryInterval() time.Duration {
	minutes := s.AutoRecoveryIntervalMinutes
	if minutes <= 0 {
		minutes = DefaultAutoRecoveryIntervalMinutes
	}
	return time.Duration(minutes) * time.Minute
}

type VertexKeyType string

const (
	VertexKeyTypeJSON   VertexKeyType = "json"
	VertexKeyTypeAPIKey VertexKeyType = "api_key"
)

type AwsKeyType string

const (
	AwsKeyTypeAKSK   AwsKeyType = "ak_sk" // 默认
	AwsKeyTypeApiKey AwsKeyType = "api_key"
)

type ChannelOtherSettings struct {
	AzureResponsesVersion                 string                `json:"azure_responses_version,omitempty"`
	VertexKeyType                         VertexKeyType         `json:"vertex_key_type,omitempty"` // "json" or "api_key"
	OpenRouterEnterprise                  *bool                 `json:"openrouter_enterprise,omitempty"`
	AdvancedCustom                        *AdvancedCustomConfig `json:"advanced_custom,omitempty"`
	ClaudeBetaQuery                       bool                  `json:"claude_beta_query,omitempty"`          // Claude 渠道是否强制追加 ?beta=true
	AllowServiceTier                      bool                  `json:"allow_service_tier,omitempty"`         // 是否允许 service_tier 透传（默认过滤以避免额外计费）
	AllowInferenceGeo                     bool                  `json:"allow_inference_geo,omitempty"`        // 是否允许 inference_geo 透传（仅 Claude，默认过滤以满足数据驻留合规
	AllowSpeed                            bool                  `json:"allow_speed,omitempty"`                // 是否允许 speed 透传（仅 Claude，默认过滤以避免意外切换推理速度模式）
	DefaultServiceTier                    string                `json:"default_service_tier,omitempty"`       // 渠道默认 service_tier（客户端显式值优先）
	DefaultSpeed                          string                `json:"default_speed,omitempty"`              // 渠道默认 speed（仅 Claude，客户端显式值优先）
	AllowPersistent                       *bool                 `json:"allow_persistent,omitempty"`           // 是否允许 OpenAI Responses reasoning.experimental.persistent（未配置时默认允许）
	ResponsesWebSocketMode                string                `json:"responses_ws_mode,omitempty"`          // OpenAI/Codex Responses over WebSocket 模式: auto(默认) / native / http_fallback / disabled
	AllowSafetyIdentifier                 bool                  `json:"allow_safety_identifier,omitempty"`    // 是否允许 safety_identifier 透传（默认过滤以保护用户隐私）
	DisableStore                          bool                  `json:"disable_store,omitempty"`              // 是否禁用 store 透传（默认允许透传，禁用后可能导致 Codex 无法使用）
	AllowIncludeObfuscation               bool                  `json:"allow_include_obfuscation,omitempty"`  // 是否允许 stream_options.include_obfuscation 透传（默认过滤以避免关闭流混淆保护）
	DisableTaskPollingSleep               bool                  `json:"disable_task_polling_sleep,omitempty"` // 是否跳过异步任务轮询间隔
	AwsKeyType                            AwsKeyType            `json:"aws_key_type,omitempty"`
	UpstreamModelUpdateCheckEnabled       bool                  `json:"upstream_model_update_check_enabled,omitempty"`        // 是否检测上游模型更新
	UpstreamModelUpdateAutoSyncEnabled    bool                  `json:"upstream_model_update_auto_sync_enabled,omitempty"`    // 是否自动同步上游模型更新
	UpstreamModelUpdateLastCheckTime      int64                 `json:"upstream_model_update_last_check_time,omitempty"`      // 上次检测时间
	UpstreamModelUpdateLastDetectedModels []string              `json:"upstream_model_update_last_detected_models,omitempty"` // 上次检测到的可加入模型
	UpstreamModelUpdateLastRemovedModels  []string              `json:"upstream_model_update_last_removed_models,omitempty"`  // 上次检测到的可删除模型
	UpstreamModelUpdateIgnoredModels      []string              `json:"upstream_model_update_ignored_models,omitempty"`       // 手动忽略的模型

	// OA2 多合一渠道专用配置(OpenAI / Codex / Claude / Gemini 四种原生格式)
	OA2OpenAIEnabled bool   `json:"oa2_openai_enabled,omitempty"`  // OpenAI 格式是否启用(/v1/chat/completions)
	OA2ClaudeEnabled bool   `json:"oa2_claude_enabled,omitempty"`  // Claude 格式是否启用(/v1/messages)
	OA2CodexEnabled  bool   `json:"oa2_codex_enabled,omitempty"`   // Codex 格式是否启用(/v1/responses)
	OA2GeminiEnabled bool   `json:"oa2_gemini_enabled,omitempty"`  // Gemini 格式是否启用(/v1beta/models)
	OA2BaseURLOpenAI string `json:"oa2_base_url_openai,omitempty"` // OpenAI 格式 BaseURL
	OA2BaseURLClaude string `json:"oa2_base_url_claude,omitempty"` // Claude 格式 BaseURL
	OA2BaseURLCodex  string `json:"oa2_base_url_codex,omitempty"`  // Codex 格式 BaseURL
	OA2BaseURLGemini string `json:"oa2_base_url_gemini,omitempty"` // Gemini 格式 BaseURL
}

func (s *ChannelOtherSettings) IsOpenRouterEnterprise() bool {
	if s == nil || s.OpenRouterEnterprise == nil {
		return false
	}
	return *s.OpenRouterEnterprise
}

// IsPersistentAllowed returns true unless the channel explicitly disables
// OpenAI Responses reasoning.experimental.persistent passthrough.
func (s ChannelOtherSettings) IsPersistentAllowed() bool {
	if s.AllowPersistent == nil {
		return true
	}
	return *s.AllowPersistent
}

const (
	ResponsesWSModeAuto         = "auto"
	ResponsesWSModeNative       = "native"
	ResponsesWSModeHTTPFallback = "http_fallback"
	ResponsesWSModeDisabled     = "disabled"
)

// NormalizedResponsesWebSocketMode returns the normalized channel Responses WS mode,
// defaulting to "auto" when unset so existing channels have zero behavior change.
func (s ChannelOtherSettings) NormalizedResponsesWebSocketMode() string {
	switch strings.ToLower(strings.TrimSpace(s.ResponsesWebSocketMode)) {
	case "", ResponsesWSModeAuto:
		return ResponsesWSModeAuto
	case ResponsesWSModeNative:
		return ResponsesWSModeNative
	case ResponsesWSModeHTTPFallback:
		return ResponsesWSModeHTTPFallback
	case ResponsesWSModeDisabled:
		return ResponsesWSModeDisabled
	default:
		return ResponsesWSModeAuto
	}
}

const (
	advancedCustomConverterNone                        = "none"
	advancedCustomConverterClaudeMessagesToOpenAIChat  = "anthropic_messages_to_openai_chat_completions"
	advancedCustomConverterOpenAIChatToClaudeMessages  = "openai_chat_completions_to_anthropic_messages"
	advancedCustomConverterOpenAIChatToOpenAIResponses = "openai_chat_completions_to_openai_responses"
	advancedCustomConverterOpenAIResponsesToOpenAIChat = "openai_responses_to_openai_chat_completions"
	advancedCustomConverterOpenAIResponsesToGemini     = "openai_responses_to_gemini_generate_content"
	advancedCustomConverterGeminiContentToOpenAIChat   = "gemini_generate_content_to_openai_chat_completions"
	advancedCustomConverterOpenAIChatToGeminiContent   = "openai_chat_completions_to_gemini_generate_content"
)

const (
	AdvancedCustomAuthTypeNone   = "none"
	AdvancedCustomAuthTypeHeader = "header"
	AdvancedCustomAuthTypeQuery  = "query"
)

type AdvancedCustomConfig struct {
	Routes []AdvancedCustomRoute `json:"advanced_routes,omitempty"`
}

type AdvancedCustomRoute struct {
	IncomingPath string                   `json:"incoming_path,omitempty"`
	UpstreamPath string                   `json:"upstream_path,omitempty"`
	Converter    string                   `json:"converter,omitempty"`
	Models       []string                 `json:"models,omitempty"`
	Auth         *AdvancedCustomRouteAuth `json:"auth,omitempty"`
}

type AdvancedCustomRouteAuth struct {
	Type  string `json:"type,omitempty"`
	Name  string `json:"name,omitempty"`
	Value string `json:"value,omitempty"`
}

const (
	advancedCustomModelPlaceholder = "{model}"
	advancedCustomModelRegexPrefix = "re:"
)

const (
	advancedCustomEndpointPathOpenAIChat             = "/v1/chat/completions"
	advancedCustomEndpointPathOpenAIResponses        = "/v1/responses"
	advancedCustomEndpointPathOpenAIResponsesCompact = "/v1/responses/compact"
	advancedCustomEndpointPathClaudeMessages         = "/v1/messages"
	advancedCustomEndpointPathJinaRerank             = "/v1/rerank"
	advancedCustomEndpointPathImageGeneration        = "/v1/images/generations"
	advancedCustomEndpointPathEmbeddings             = "/v1/embeddings"
)

// MatchPath returns the first route whose IncomingPath matches requestPath.
// Matching mirrors the relay adaptor: exact match, {model} placeholder, and
// :generateContent <-> :streamGenerateContent equivalence.
func (c *AdvancedCustomConfig) MatchPath(requestPath string) (AdvancedCustomRoute, bool) {
	if c == nil {
		return AdvancedCustomRoute{}, false
	}
	for _, route := range c.Routes {
		if matchAdvancedCustomIncomingPath(strings.TrimSpace(route.IncomingPath), requestPath) {
			return route, true
		}
	}
	return AdvancedCustomRoute{}, false
}

// MatchPathForModel returns the first route whose IncomingPath and Models match.
// An empty Models list is a catch-all fallback for that incoming path.
func (c *AdvancedCustomConfig) MatchPathForModel(requestPath string, model string) (AdvancedCustomRoute, bool) {
	if c == nil {
		return AdvancedCustomRoute{}, false
	}
	model = strings.TrimSpace(model)
	for _, route := range c.Routes {
		if matchAdvancedCustomIncomingPath(strings.TrimSpace(route.IncomingPath), requestPath) &&
			matchAdvancedCustomRouteModel(route.Models, model) {
			return route, true
		}
	}
	return AdvancedCustomRoute{}, false
}

// SupportsPath reports whether any route matches requestPath.
func (c *AdvancedCustomConfig) SupportsPath(requestPath string) bool {
	_, ok := c.MatchPath(requestPath)
	return ok
}

// SupportsPathForModel reports whether any route matches requestPath and model.
func (c *AdvancedCustomConfig) SupportsPathForModel(requestPath string, model string) bool {
	_, ok := c.MatchPathForModel(requestPath, model)
	return ok
}

func (c *AdvancedCustomConfig) SupportedEndpointTypesForModel(model string) []constant.EndpointType {
	if c == nil {
		return nil
	}
	model = strings.TrimSpace(model)
	endpoints := make([]constant.EndpointType, 0, len(c.Routes))
	seen := make(map[constant.EndpointType]struct{}, len(c.Routes))
	for _, route := range c.Routes {
		if !matchAdvancedCustomRouteModel(route.Models, model) {
			continue
		}
		endpointType, ok := advancedCustomEndpointTypeFromIncomingPath(strings.TrimSpace(route.IncomingPath))
		if !ok {
			continue
		}
		if _, exists := seen[endpointType]; exists {
			continue
		}
		seen[endpointType] = struct{}{}
		endpoints = append(endpoints, endpointType)
	}
	return endpoints
}

func advancedCustomEndpointTypeFromIncomingPath(incomingPath string) (constant.EndpointType, bool) {
	switch incomingPath {
	case advancedCustomEndpointPathOpenAIChat:
		return constant.EndpointTypeOpenAI, true
	case advancedCustomEndpointPathOpenAIResponses:
		return constant.EndpointTypeOpenAIResponse, true
	case advancedCustomEndpointPathOpenAIResponsesCompact:
		return constant.EndpointTypeOpenAIResponseCompact, true
	case advancedCustomEndpointPathClaudeMessages:
		return constant.EndpointTypeAnthropic, true
	case advancedCustomEndpointPathJinaRerank:
		return constant.EndpointTypeJinaRerank, true
	case advancedCustomEndpointPathImageGeneration:
		return constant.EndpointTypeImageGeneration, true
	case advancedCustomEndpointPathEmbeddings:
		return constant.EndpointTypeEmbeddings, true
	default:
		if isAdvancedCustomGeminiIncomingPath(incomingPath) {
			return constant.EndpointTypeGemini, true
		}
		return "", false
	}
}

func isAdvancedCustomGeminiIncomingPath(incomingPath string) bool {
	if !strings.HasPrefix(incomingPath, "/v1beta/models/") {
		return false
	}
	return strings.Contains(incomingPath, ":generateContent") || strings.Contains(incomingPath, ":streamGenerateContent")
}

func matchAdvancedCustomRouteModel(models []string, model string) bool {
	normalizedModels := normalizeAdvancedCustomRouteModels(models)
	if len(normalizedModels) == 0 {
		return true
	}
	for _, allowedModel := range normalizedModels {
		if matchAdvancedCustomRouteModelRule(allowedModel, model) {
			return true
		}
	}
	return false
}

// advancedCustomModelRegexCache caches compiled route model patterns. Route model
// matching runs on the request hot path (distributor affinity, ability filtering,
// channel cache filtering, adaptor resolve), so patterns must not be recompiled per
// request. Invalid patterns are cached as nil to avoid recompiling them as well.
var advancedCustomModelRegexCache sync.Map // pattern string -> *regexp.Regexp (nil when invalid)

func compileAdvancedCustomModelRegex(pattern string) *regexp.Regexp {
	if cached, ok := advancedCustomModelRegexCache.Load(pattern); ok {
		re, _ := cached.(*regexp.Regexp)
		return re
	}
	re, err := regexp.Compile(pattern)
	if err != nil {
		re = nil
	}
	advancedCustomModelRegexCache.Store(pattern, re)
	return re
}

func matchAdvancedCustomRouteModelRule(rule string, model string) bool {
	if !strings.HasPrefix(rule, advancedCustomModelRegexPrefix) {
		return rule == model
	}
	pattern := strings.TrimPrefix(rule, advancedCustomModelRegexPrefix)
	if pattern == "" {
		return false
	}
	re := compileAdvancedCustomModelRegex(pattern)
	return re != nil && re.MatchString(model)
}

func matchAdvancedCustomIncomingPath(configuredPath string, requestPath string) bool {
	if matchAdvancedCustomIncomingPathTemplate(configuredPath, requestPath) {
		return true
	}
	if strings.Contains(configuredPath, ":generateContent") {
		streamPath := strings.Replace(configuredPath, ":generateContent", ":streamGenerateContent", 1)
		return matchAdvancedCustomIncomingPathTemplate(streamPath, requestPath)
	}
	return false
}

func matchAdvancedCustomIncomingPathTemplate(configuredPath string, requestPath string) bool {
	if !strings.Contains(configuredPath, advancedCustomModelPlaceholder) {
		return configuredPath == requestPath
	}

	parts := strings.Split(configuredPath, advancedCustomModelPlaceholder)
	if len(parts) != 2 {
		return false
	}
	if !strings.HasPrefix(requestPath, parts[0]) || !strings.HasSuffix(requestPath, parts[1]) {
		return false
	}

	model := strings.TrimSuffix(strings.TrimPrefix(requestPath, parts[0]), parts[1])
	return model != "" && !strings.Contains(model, "/")
}

func IsAdvancedCustomConverterAllowed(converter string) bool {
	switch converter {
	case advancedCustomConverterNone,
		advancedCustomConverterClaudeMessagesToOpenAIChat,
		advancedCustomConverterOpenAIChatToClaudeMessages,
		advancedCustomConverterOpenAIChatToOpenAIResponses,
		advancedCustomConverterOpenAIResponsesToOpenAIChat,
		advancedCustomConverterOpenAIResponsesToGemini,
		advancedCustomConverterGeminiContentToOpenAIChat,
		advancedCustomConverterOpenAIChatToGeminiContent:
		return true
	default:
		return false
	}
}

func (c *AdvancedCustomConfig) Validate() error {
	if c == nil {
		return fmt.Errorf("advanced_custom is required")
	}
	if len(c.Routes) == 0 {
		return fmt.Errorf("advanced_custom requires at least one route")
	}

	paths := make(map[string]*advancedCustomPathModelState, len(c.Routes))
	for i := range c.Routes {
		route := c.Routes[i]
		route.IncomingPath = strings.TrimSpace(route.IncomingPath)
		upstreamPath := strings.TrimSpace(route.UpstreamPath)
		route.Converter = strings.TrimSpace(route.Converter)
		if route.Converter == "" {
			route.Converter = advancedCustomConverterNone
		}

		if route.IncomingPath == "" {
			return fmt.Errorf("advanced_custom.advanced_routes[%d].incoming_path is required", i)
		}
		if !strings.HasPrefix(route.IncomingPath, "/") {
			return fmt.Errorf("advanced_custom.advanced_routes[%d].incoming_path must start with /", i)
		}
		if strings.Contains(route.IncomingPath, "?") {
			return fmt.Errorf("advanced_custom.advanced_routes[%d].incoming_path must not include query", i)
		}
		if err := validateAdvancedCustomRouteModels(i, route.IncomingPath, route.Models, paths); err != nil {
			return err
		}

		if upstreamPath == "" {
			return fmt.Errorf("advanced_custom.advanced_routes[%d].upstream_path is required", i)
		}
		if err := validateAdvancedCustomUpstreamTarget(i, upstreamPath); err != nil {
			return err
		}

		if !IsAdvancedCustomConverterAllowed(route.Converter) {
			return fmt.Errorf("advanced_custom.advanced_routes[%d].converter is not registered: %s", i, route.Converter)
		}
		if err := validateAdvancedCustomConverterPath(i, route.IncomingPath, route.Converter); err != nil {
			return err
		}
		if err := validateAdvancedCustomRouteAuth(i, route.Auth); err != nil {
			return err
		}
	}

	return nil
}

type advancedCustomPathModelState struct {
	catchAllIndex int
	modelIndexes  map[string]int
}

func validateAdvancedCustomRouteModels(index int, incomingPath string, models []string, paths map[string]*advancedCustomPathModelState) error {
	state := paths[incomingPath]
	if state == nil {
		state = &advancedCustomPathModelState{
			catchAllIndex: -1,
			modelIndexes:  make(map[string]int),
		}
		paths[incomingPath] = state
	}

	normalizedModels := normalizeAdvancedCustomRouteModels(models)
	if len(normalizedModels) == 0 {
		if state.catchAllIndex >= 0 {
			return fmt.Errorf("advanced_custom.advanced_routes[%d].models catch-all already exists for incoming_path: %s", index, incomingPath)
		}
		state.catchAllIndex = index
		return nil
	}

	if state.catchAllIndex >= 0 {
		return fmt.Errorf("advanced_custom.advanced_routes[%d].models catch-all route must be last for incoming_path: %s", index, incomingPath)
	}

	seenInRoute := make(map[string]struct{}, len(normalizedModels))
	for _, model := range normalizedModels {
		if err := validateAdvancedCustomRouteModelRule(index, incomingPath, model); err != nil {
			return err
		}
		if _, exists := seenInRoute[model]; exists {
			return fmt.Errorf("advanced_custom.advanced_routes[%d].models contains duplicate model for incoming_path %s: %s", index, incomingPath, model)
		}
		seenInRoute[model] = struct{}{}
		if existingIndex, exists := state.modelIndexes[model]; exists {
			return fmt.Errorf("advanced_custom.advanced_routes[%d].models overlaps with advanced_routes[%d] for incoming_path %s: %s", index, existingIndex, incomingPath, model)
		}
		state.modelIndexes[model] = index
	}
	return nil
}

func validateAdvancedCustomRouteModelRule(index int, incomingPath string, model string) error {
	if !strings.HasPrefix(model, advancedCustomModelRegexPrefix) {
		return nil
	}
	pattern := strings.TrimPrefix(model, advancedCustomModelRegexPrefix)
	if pattern == "" {
		return fmt.Errorf("advanced_custom.advanced_routes[%d].models regex is empty for incoming_path %s: %s", index, incomingPath, model)
	}
	if _, err := regexp.Compile(pattern); err != nil {
		return fmt.Errorf("advanced_custom.advanced_routes[%d].models regex is invalid for incoming_path %s: %s", index, incomingPath, model)
	}
	return nil
}

func normalizeAdvancedCustomRouteModels(models []string) []string {
	if len(models) == 0 {
		return nil
	}
	normalized := make([]string, 0, len(models))
	for _, model := range models {
		model = strings.TrimSpace(model)
		if model != "" {
			normalized = append(normalized, model)
		}
	}
	return normalized
}

func validateAdvancedCustomUpstreamTarget(index int, upstreamPath string) error {
	if strings.HasPrefix(upstreamPath, "/") {
		if strings.HasPrefix(upstreamPath, "//") {
			return fmt.Errorf("advanced_custom.advanced_routes[%d].upstream_path must be a full URL or a path starting with /", index)
		}
		return nil
	}

	parsedURL, err := url.Parse(upstreamPath)
	if err != nil || parsedURL.Scheme == "" || parsedURL.Host == "" {
		return fmt.Errorf("advanced_custom.advanced_routes[%d].upstream_path must be a full URL or a path starting with /", index)
	}
	if !strings.EqualFold(parsedURL.Scheme, "http") && !strings.EqualFold(parsedURL.Scheme, "https") {
		return fmt.Errorf("advanced_custom.advanced_routes[%d].upstream_path must use http or https", index)
	}
	return nil
}

func validateAdvancedCustomConverterPath(index int, incomingPath string, converter string) error {
	switch converter {
	case advancedCustomConverterNone:
		return nil
	case advancedCustomConverterClaudeMessagesToOpenAIChat:
		if incomingPath == "/v1/messages" {
			return nil
		}
	case advancedCustomConverterOpenAIChatToClaudeMessages,
		advancedCustomConverterOpenAIChatToOpenAIResponses,
		advancedCustomConverterOpenAIChatToGeminiContent:
		if incomingPath == "/v1/chat/completions" {
			return nil
		}
	case advancedCustomConverterOpenAIResponsesToOpenAIChat:
		if incomingPath == "/v1/responses" {
			return nil
		}
	case advancedCustomConverterOpenAIResponsesToGemini:
		if incomingPath == "/v1/responses" {
			return nil
		}
	case advancedCustomConverterGeminiContentToOpenAIChat:
		if strings.Contains(incomingPath, ":generateContent") || strings.Contains(incomingPath, ":streamGenerateContent") {
			return nil
		}
	}
	return fmt.Errorf("advanced_custom.advanced_routes[%d].converter does not match incoming_path: %s", index, converter)
}

func validateAdvancedCustomRouteAuth(index int, auth *AdvancedCustomRouteAuth) error {
	if auth == nil {
		return nil
	}
	authType := strings.TrimSpace(auth.Type)
	switch authType {
	case AdvancedCustomAuthTypeNone:
		return nil
	case AdvancedCustomAuthTypeHeader, AdvancedCustomAuthTypeQuery:
		if strings.TrimSpace(auth.Name) == "" {
			return fmt.Errorf("advanced_custom.advanced_routes[%d].auth.name is required", index)
		}
		if strings.TrimSpace(auth.Value) == "" {
			return fmt.Errorf("advanced_custom.advanced_routes[%d].auth.value is required", index)
		}
		return nil
	default:
		return fmt.Errorf("advanced_custom.advanced_routes[%d].auth.type is invalid: %s", index, auth.Type)
	}
}
