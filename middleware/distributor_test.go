package middleware

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/constant"
	"github.com/QuantumNous/new-api/dto"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/jsplugin"
	relayconstant "github.com/QuantumNous/new-api/relay/constant"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestRouteWillEstimateTokens(t *testing.T) {
	gin.SetMode(gin.TestMode)
	tests := []struct {
		name      string
		path      string
		relayMode int
		want      bool
	}{
		{name: "chat relay", path: "/v1/chat/completions", want: true},
		{name: "claude messages relay", path: "/v1/messages", want: true},
		{name: "openai embeddings relay", path: "/v1/embeddings", want: true},
		{name: "rerank relay", path: "/v1/rerank", want: true},
		{name: "gemini generation relay", path: "/v1beta/models/gemini-2.5-pro:generateContent", want: true},
		{name: "gemini embedding relay", path: "/v1beta/models/embed-model:embedContent", want: true},
		{name: "gemini batch embedding relay", path: "/v1beta/models/embed-model:batchEmbedContents", want: true},
		{name: "midjourney task", path: "/mj/submit/imagine", want: false},
		{name: "suno task", path: "/suno/submit/music", relayMode: relayconstant.RelayModeSunoSubmit, want: false},
		{name: "video task", path: "/v1/videos", relayMode: relayconstant.RelayModeVideoSubmit, want: false},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			ctx, _ := gin.CreateTestContext(httptest.NewRecorder())
			ctx.Request = httptest.NewRequest("POST", tt.path, nil)
			if tt.relayMode != relayconstant.RelayModeUnknown {
				ctx.Set("relay_mode", tt.relayMode)
			}
			assert.Equal(t, tt.want, routeWillEstimateTokens(ctx))
		})
	}
}

// 路由、令牌模型限制和分组鉴权读的是 gjson 的取值（重复键取第一个），而请求体随后
// 又会被 encoding/json 解析：它按大小写折叠匹配字段名并取最后一个。两个解析器看到不同
// 的值就等于让鉴权与实际执行分离，所以重复或大小写变体的 model/group 必须被拒绝。
func TestGetModelFromJSONBodyRejectsConflictingRoutingKeys(t *testing.T) {
	gin.SetMode(gin.TestMode)
	tests := []struct {
		name      string
		body      string
		wantErr   string
		wantModel string
		wantGroup string
	}{
		{
			name:    "duplicate model",
			body:    `{"model":"gpt-3.5-turbo","messages":[],"model":"gpt-4o"}`,
			wantErr: "conflicting model field in JSON request body",
		},
		{
			name:    "duplicate group",
			body:    `{"group":"vip","model":"gpt-4o","group":"default"}`,
			wantErr: "conflicting group field in JSON request body",
		},
		{
			// encoding/json 会把 Model 折叠到同一个字段并取后者，透传时上游收到的也是它
			name:    "case variant model shadows routed model",
			body:    `{"model":"allowed","Model":"restricted","messages":[]}`,
			wantErr: "conflicting model field in JSON request body",
		},
		{
			name:    "case variant group shadows routed group",
			body:    `{"model":"gpt-4o","GROUP":"vip"}`,
			wantErr: "conflicting group field in JSON request body",
		},
		{
			name:    "case variant alone is still rejected",
			body:    `{"Model":"restricted","messages":[]}`,
			wantErr: "conflicting model field in JSON request body",
		},
		{
			name:      "unique keys accepted",
			body:      `{"model":"gpt-4o","group":"default"}`,
			wantModel: "gpt-4o",
			wantGroup: "default",
		},
		{
			name:      "nested model key is not a duplicate",
			body:      `{"model":"gpt-4o","metadata":{"model":"gpt-4o-mini"}}`,
			wantModel: "gpt-4o",
		},
		{
			name: "absent keys stay empty",
			body: `{"messages":[]}`,
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			ctx, _ := gin.CreateTestContext(httptest.NewRecorder())
			ctx.Request = httptest.NewRequest(http.MethodPost, "/v1/chat/completions", strings.NewReader(tt.body))
			ctx.Request.Header.Set("Content-Type", "application/json")

			got, err := getModelFromJSONBody(ctx)
			if tt.wantErr != "" {
				require.Error(t, err)
				assert.EqualError(t, err, tt.wantErr)
				return
			}
			require.NoError(t, err)
			assert.Equal(t, tt.wantModel, got.Model)
			assert.Equal(t, tt.wantGroup, got.Group)
		})
	}
}

// playground 的分组由 Distribute 鉴权后才写入上下文。TokenGroup 是重试与重路由
// 选渠道的依据（controller/relay.go 的 RetryParam），在这里写入请求里的原始值会让
// 换渠道时绕开分组权限。
func TestGetModelRequestKeepsPlaygroundGroupOutOfContext(t *testing.T) {
	gin.SetMode(gin.TestMode)
	ctx, _ := gin.CreateTestContext(httptest.NewRecorder())
	ctx.Request = httptest.NewRequest(http.MethodPost, "/pg/chat/completions",
		strings.NewReader(`{"model":"gpt-4o","group":"vip"}`))
	ctx.Request.Header.Set("Content-Type", "application/json")

	modelRequest, shouldSelectChannel, err := getModelRequest(ctx)
	require.NoError(t, err)
	assert.True(t, shouldSelectChannel)
	assert.Equal(t, "vip", modelRequest.Group)

	_, written := common.GetContextKey(ctx, constant.ContextKeyTokenGroup)
	assert.False(t, written, "unauthorized playground group must not reach ContextKeyTokenGroup")
}

// 厂商原生视频路由（如 Kling 的 model_name、即梦的 req_key、Google/Vertex URL 路径）
// 在 PrepareTaskPluginRoute 已解析出真实模型名写入 resolved_task_model。
// Distribute 的 getModelRequest 必须优先使用它，否则普通令牌会报缺模型名，
// 指定渠道令牌则会把 original_model 置空并在 RelayTaskSubmit 退化成 平台_动作 查价。
func TestGetModelRequestUsesResolvedTaskModel(t *testing.T) {
	gin.SetMode(gin.TestMode)
	tests := []struct {
		name          string
		path          string
		body          string
		resolvedModel string
	}{
		{
			name:          "kling native text2video uses model_name instead of model",
			path:          "/kling/v1/videos/text2video",
			body:          `{"model_name":"kling-v1","prompt":"a lighthouse"}`,
			resolvedModel: "kling-v1",
		},
		{
			name:          "jimeng native submit uses req_key instead of model",
			path:          "/jimeng/?Action=CVSync2AsyncSubmitTask&Version=2022-08-31",
			body:          `{"req_key":"jimeng_vgfm_t2v_l20","prompt":"a lighthouse"}`,
			resolvedModel: "jimeng_vgfm_t2v_l20",
		},
		{
			name:          "google veo native submit carries model in path",
			path:          "/google/v1beta/models/veo-3.0-generate-001:predictLongRunning",
			body:          `{"instances":[{"prompt":"a lighthouse"}]}`,
			resolvedModel: "veo-3.0-generate-001",
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			ctx, _ := gin.CreateTestContext(httptest.NewRecorder())
			ctx.Request = httptest.NewRequest(http.MethodPost, tt.path, strings.NewReader(tt.body))
			ctx.Request.Header.Set("Content-Type", "application/json")
			ctx.Set("resolved_task_model", tt.resolvedModel)

			got, shouldSelectChannel, err := getModelRequest(ctx)
			require.NoError(t, err)
			assert.True(t, shouldSelectChannel)
			assert.Equal(t, tt.resolvedModel, got.Model)
		})
	}
}

// 共享模型（如 veo-3.0-generate-001 同时归属 google 与 vertex-ai）在选中另一个候选插件
// 对应的渠道时，SetupContextForSelectedChannel 必须同步切换 pinned 插件与 task_plugin_key，
// 避免拿错插件的 usageSchema/表达式去校验并误报价格未配置。
func TestSetupContextForSelectedChannelSwitchesSharedPluginCandidate(t *testing.T) {
	gin.SetMode(gin.TestMode)
	generation := jsplugin.DefaultRegistry.Generation()
	require.NotNil(t, generation)
	googlePlugin, ok := generation.Get("google")
	require.True(t, ok)
	vertexPlugin, ok := generation.Get("vertex-ai")
	require.True(t, ok)

	newCtx := func() *gin.Context {
		ctx, _ := gin.CreateTestContext(httptest.NewRecorder())
		candidates := []jsplugin.ProtocolBinding{
			{Plugin: googlePlugin, Protocol: "openai_video", Model: "veo-3.0-generate-001"},
			{Plugin: vertexPlugin, Protocol: "openai_video", Model: "veo-3.0-generate-001"},
		}
		ctx.Set(jsplugin.ContextKeyPinnedEndpoint, jsplugin.PinnedEndpoint{
			Generation: generation,
			Plugin:     googlePlugin,
			Protocol:   "openai_video",
			Model:      "veo-3.0-generate-001",
			Candidates: candidates,
		})
		ctx.Set(jsplugin.ContextKeyPinnedPlugin, jsplugin.PinnedPlugin{
			Generation: generation,
			Plugin:     googlePlugin,
		})
		ctx.Set("expected_task_plugin_key", "google")
		ctx.Set("task_plugin_key", "google")
		ctx.Set("platform", "google")
		return ctx
	}

	t.Run("switches to vertex-ai on Vertex AI channel", func(t *testing.T) {
		ctx := newCtx()
		ch := &model.Channel{Id: 41, Type: constant.ChannelTypeVertexAi, Key: "sa-json"}

		err := SetupContextForSelectedChannel(ctx, ch, "veo-3.0-generate-001")
		require.Nil(t, err)
		assert.Equal(t, "vertex-ai", ctx.GetString("expected_task_plugin_key"))
		assert.Equal(t, "vertex-ai", ctx.GetString("task_plugin_key"))
		assert.Equal(t, "vertex-ai", ctx.GetString("platform"))
		pinnedVal, exists := ctx.Get(jsplugin.ContextKeyPinnedPlugin)
		require.True(t, exists)
		assert.Equal(t, "vertex-ai", pinnedVal.(jsplugin.PinnedPlugin).Plugin.Meta.Key)
	})

	t.Run("switches to vertex-ai on type-61 task plugin channel", func(t *testing.T) {
		ctx := newCtx()
		ch := &model.Channel{Id: 61, Type: constant.ChannelTypeTaskPlugin, Key: "plugin-key"}
		ch.SetSetting(dto.ChannelSettings{TaskPluginKey: "vertex-ai"})

		err := SetupContextForSelectedChannel(ctx, ch, "veo-3.0-generate-001")
		require.Nil(t, err)
		assert.Equal(t, "vertex-ai", ctx.GetString("task_plugin_key"))
		assert.Equal(t, "vertex-ai", ctx.GetString("platform"))
	})

	t.Run("rejects channel not matching any pinned candidate", func(t *testing.T) {
		ctx := newCtx()
		ch := &model.Channel{Id: 50, Type: constant.ChannelTypeKling, Key: "kling-key"}

		err := SetupContextForSelectedChannel(ctx, ch, "veo-3.0-generate-001")
		require.NotNil(t, err)
		assert.Equal(t, "google", ctx.GetString("task_plugin_key"))
	})
}
