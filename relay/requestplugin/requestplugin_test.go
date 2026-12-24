package requestplugin

import (
	"bytes"
	"compress/gzip"
	"context"
	"encoding/base64"
	"encoding/json"
	"image"
	"image/color"
	"image/png"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/constant"
	"github.com/QuantumNous/new-api/dto"
	"github.com/QuantumNous/new-api/pkg/jsplugin"
	relaycommon "github.com/QuantumNous/new-api/relay/common"
	"github.com/QuantumNous/new-api/setting/request_plugin_setting"
	"github.com/QuantumNous/new-api/types"

	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"github.com/tidwall/gjson"
)

func registerTestPlugin(t *testing.T, key, source string) *jsplugin.LoadedPlugin {
	t.Helper()
	loaded, err := jsplugin.DefaultRegistry.Register(source, jsplugin.Options{})
	require.NoError(t, err)
	require.Equal(t, key, loaded.Meta.Key)
	t.Cleanup(func() {
		_ = jsplugin.DefaultRegistry.Unregister(key)
	})
	return loaded
}

func setTestInstances(t *testing.T, instances []request_plugin_setting.Instance) {
	t.Helper()
	prev := request_plugin_setting.GetInstances()
	request_plugin_setting.SetInstances(instances)
	t.Cleanup(func() {
		request_plugin_setting.SetInstances(prev)
		SetUnloadedPlugins(nil)
	})
}

func makePNGDataURL(t *testing.T, width, height int) (string, string) {
	t.Helper()
	img := image.NewRGBA(image.Rect(0, 0, width, height))
	for y := 0; y < height; y++ {
		for x := 0; x < width; x++ {
			img.Set(x, y, color.RGBA{R: uint8(x * 17), G: uint8(y * 31), B: 200, A: 255})
		}
	}
	var buf bytes.Buffer
	require.NoError(t, png.Encode(&buf, img))
	b64 := base64.StdEncoding.EncodeToString(buf.Bytes())
	return "data:image/png;base64," + b64, b64
}

func newTestGinContext(method, path string, body []byte, contentType string) *gin.Context {
	gin.SetMode(gin.TestMode)
	w := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(w)
	req := httptest.NewRequest(method, path, bytes.NewReader(body))
	if contentType != "" {
		req.Header.Set("Content-Type", contentType)
	}
	c.Request = req
	if len(body) > 0 {
		storage, err := common.CreateBodyStorage(body)
		if err == nil {
			c.Set(common.KeyBodyStorage, storage)
		}
	}
	return c
}

func TestScopeBindingOrderDedupModelAndPluginScope(t *testing.T) {
	const tracePluginSrc = `
export const meta = {
	apiVersion: 1,
	key: "rp_order_trace",
	name: "Order Trace",
	version: "1.0.0",
	author: { name: "test" },
	configSchema: {
		type: "object",
		properties: {
			tag: { type: "string", title: "Tag", default: "x" }
		}
	}
};
export function outbound(ctx, req) {
	const list = Array.isArray(req.body.trace) ? [...req.body.trace, ctx.config.tag] : [ctx.config.tag];
	return {
		action: "continue",
		effects: [{ type: "json.patch", ops: [{ op: "add", path: "/trace", value: list }] }]
	};
}
`
	const scopedPluginSrc = `
export const meta = {
	apiVersion: 1,
	key: "rp_scoped_trace",
	name: "Scoped Trace",
	version: "1.0.0",
	author: { name: "test" },
	scope: { models: ["gpt-4o"], channelTypes: [1] }
};
export function outbound(ctx, req) {
	const list = Array.isArray(req.body.trace) ? [...req.body.trace, "plugin_scope"] : ["plugin_scope"];
	return {
		action: "continue",
		effects: [{ type: "json.patch", ops: [{ op: "add", path: "/trace", value: list }] }]
	};
}
`
	registerTestPlugin(t, "rp_order_trace", tracePluginSrc)
	registerTestPlugin(t, "rp_scoped_trace", scopedPluginSrc)

	setTestInstances(t, []request_plugin_setting.Instance{
		{ID: "rp_chan_b", Name: "Chan B", Plugin: "rp_order_trace", Enabled: true, Config: json.RawMessage(`{"tag":"chan_b"}`)},
		{ID: "rp_group_1", Name: "Group 1", Plugin: "rp_order_trace", Enabled: true, Groups: []string{"vip"}, Models: []string{"gpt-4o"}, Config: json.RawMessage(`{"tag":"group_1"}`)},
		{ID: "rp_global_1", Name: "Global 1", Plugin: "rp_order_trace", Enabled: true, Global: true, Groups: []string{"vip"}, Config: json.RawMessage(`{"tag":"global_1"}`)},
		{ID: "rp_pscope", Name: "Plugin Scope", Plugin: "rp_scoped_trace", Enabled: true, PluginScope: &request_plugin_setting.Scope{Models: []string{"gpt-4o"}, ChannelTypes: []int{1}}, Config: json.RawMessage(`{}`)},
		{ID: "rp_chan_a", Name: "Chan A", Plugin: "rp_order_trace", Enabled: true, Models: []string{"gpt-4o@effort:high"}, Config: json.RawMessage(`{"tag":"chan_a"}`)},
		{ID: "rp_other_model", Name: "Other Model", Plugin: "rp_order_trace", Enabled: true, Global: true, Models: []string{"claude-3-5-sonnet"}, Config: json.RawMessage(`{"tag":"other_model"}`)},
		{ID: "rp_disabled", Name: "Disabled", Plugin: "rp_order_trace", Enabled: false, Global: true, Config: json.RawMessage(`{"tag":"disabled"}`)},
	})

	plan := NewPlan()
	require.NotNil(t, plan)

	// Channel binds [rp_chan_a, rp_global_1 (dup!), rp_chan_b, rp_pscope (ignored for channel binding)].
	// Model is "gpt-4o@effort:high" -> base is "gpt-4o", matching both Models:["gpt-4o"] and Models:["gpt-4o@effort:high"].
	outcome := plan.Run(context.Background(), Call{
		Stage:   StageOutbound,
		Format:  string(types.RelayFormatOpenAI),
		Path:    "/v1/chat/completions",
		Model:   "gpt-4o@effort:high",
		Group:   "vip",
		Channel: &jsplugin.TransformChannel{ID: 10, Type: 1},
		Bound:   []string{"rp_chan_a", "rp_global_1", "rp_chan_b", "rp_pscope"},
		Body:    []byte(`{"model":"gpt-4o"}`),
	})
	require.Nil(t, outcome.Rejected)
	require.Nil(t, outcome.Failed)

	var trace []string
	require.NoError(t, common.Unmarshal([]byte(gjson.GetBytes(outcome.Body, "trace").Raw), &trace))
	// Order: global_1, plugin_scope (both in section 1 in option order) -> group_1 -> chan_a, chan_b (in channel bound order).
	// global_1 is deduplicated; other_model and disabled are skipped.
	assert.Equal(t, []string{"global_1", "plugin_scope", "group_1", "chan_a", "chan_b"}, trace)

	// ChannelType 2 does NOT match plugin_scope.channelTypes=[1], so plugin_scope must not run.
	outcome2 := plan.Run(context.Background(), Call{
		Stage:   StageOutbound,
		Format:  string(types.RelayFormatOpenAI),
		Path:    "/v1/chat/completions",
		Model:   "gpt-4o@effort:high",
		Group:   "vip",
		Channel: &jsplugin.TransformChannel{ID: 11, Type: 2},
		Bound:   []string{"rp_chan_b"},
		Body:    []byte(`{"model":"gpt-4o"}`),
	})
	require.Nil(t, outcome2.Failed)
	var trace2 []string
	require.NoError(t, common.Unmarshal([]byte(gjson.GetBytes(outcome2.Body, "trace").Raw), &trace2))
	assert.Equal(t, []string{"global_1", "group_1", "chan_b"}, trace2)
}

func TestRequestGroupPrefersAutoGroup(t *testing.T) {
	c := newTestGinContext(http.MethodPost, "/v1/responses", nil, "application/json")
	common.SetContextKey(c, constant.ContextKeyUsingGroup, "auto")
	assert.Equal(t, "auto", requestGroup(c))

	common.SetContextKey(c, constant.ContextKeyAutoGroup, "premium")
	assert.Equal(t, "premium", requestGroup(c))
}

func TestPlanSnapshotIsolationAcrossSettingsUpdates(t *testing.T) {
	const src = `
export const meta = { apiVersion: 1, key: "rp_snap_test", name: "Snap", version: "1.0.0", author: { name: "test" } };
export function outbound(ctx, req) {
	return { action: "continue", effects: [{ type: "json.patch", ops: [{ op: "add", path: "/snap", value: true }] }] };
}
`
	registerTestPlugin(t, "rp_snap_test", src)
	setTestInstances(t, []request_plugin_setting.Instance{
		{ID: "rp_snap", Name: "Snap", Plugin: "rp_snap_test", Enabled: true, Global: true, Config: json.RawMessage(`{}`)},
	})

	c := newTestGinContext(http.MethodPost, "/v1/chat/completions", []byte(`{"model":"gpt-4o"}`), "application/json")
	Prepare(c)

	// Mutate global settings AFTER Prepare(c); the active request must still use its frozen snapshot.
	request_plugin_setting.SetInstances(nil)

	info := &relaycommon.RelayInfo{
		RelayFormat:     types.RelayFormatOpenAI,
		OriginModelName: "gpt-4o",
		ChannelMeta:     &relaycommon.ChannelMeta{ChannelId: 1, ChannelType: 1},
	}
	out, apiErr := Outbound(c, info, []byte(`{"model":"gpt-4o"}`))
	require.Nil(t, apiErr)
	assert.True(t, gjson.GetBytes(out, "snap").Bool())
}

func TestUnavailablePluginFailsClosed(t *testing.T) {
	setTestInstances(t, []request_plugin_setting.Instance{
		{ID: "rp_broken", Name: "Broken", Plugin: "broken_plugin_key", Enabled: true, Global: true, Config: json.RawMessage(`{}`)},
	})
	SetUnloadedPlugins(map[string]string{"broken_plugin_key": "syntax error: secret details"})

	c := newTestGinContext(http.MethodPost, "/v1/responses", []byte(`{"model":"gpt-4o"}`), "application/json")
	Prepare(c)
	info := &relaycommon.RelayInfo{
		RelayFormat:     types.RelayFormatOpenAIResponses,
		OriginModelName: "gpt-4o",
		ChannelMeta:     &relaycommon.ChannelMeta{ChannelId: 1, ChannelType: 1},
	}

	_, apiErr := Outbound(c, info, []byte(`{"model":"gpt-4o"}`))
	require.NotNil(t, apiErr)
	assert.Equal(t, http.StatusInternalServerError, apiErr.StatusCode)
	assert.Equal(t, types.ErrorCodeRequestPluginFailed, apiErr.GetErrorCode())
	assert.True(t, types.IsSkipRetryError(apiErr))
	assert.False(t, types.IsChannelError(apiErr))
	// Must never leak load error details to client.
	assert.NotContains(t, apiErr.Error(), "secret details")
	require.Len(t, info.RequestPluginSteps, 1)
	assert.Equal(t, errorUnavailable, info.RequestPluginSteps[0].Error)
	assert.Equal(t, "fail", info.RequestPluginSteps[0].Action)
}

func TestOpaqueMediaScanCopyReconstructionAndSpoofRejection(t *testing.T) {
	dataURL, rawB64 := makePNGDataURL(t, 4, 3)

	// Verify scanMedia masks all 4 inline media forms.
	multiMediaBody := []byte(`{
		"model":"gpt-4o",
		"data_url":"` + dataURL + `",
		"claude_img":{"type":"base64","media_type":"image/png","data":"` + rawB64 + `"},
		"inlineData":{"mimeType":"image/png","data":"` + rawB64 + `"},
		"input_audio":{"format":"wav","data":"UklGRg=="}
	}`)
	view, media := scanMedia(multiMediaBody)
	require.Len(t, media, 4)
	assert.Equal(t, "[media:0]", gjson.GetBytes(view, "data_url").String())
	assert.Equal(t, "[media:1]", gjson.GetBytes(view, "claude_img.data").String())
	assert.Equal(t, "[media:2]", gjson.GetBytes(view, "inlineData.data").String())
	assert.Equal(t, "[media:3]", gjson.GetBytes(view, "input_audio.data").String())
	assert.Equal(t, "image/png", media[0].mime)
	w, h := media[0].dimensions()
	assert.Equal(t, 4, w)
	assert.Equal(t, 3, h)
	assert.Equal(t, "audio/wav", media[3].mime)

	// Copy-reconstruction plugin: sees placeholder, copies real media from original path into new location.
	const copyPluginSrc = `
export const meta = { apiVersion: 1, key: "rp_media_copy", name: "Media Copy", version: "1.0.0", author: { name: "test" } };
export function outbound(ctx, req) {
	if (req.body.input[0].image_url !== "[media:0]") {
		throw new Error("expected placeholder, got " + req.body.input[0].image_url);
	}
	if (!Array.isArray(req.media) || req.media.length !== 1 || req.media[0].width !== 4 || req.media[0].height !== 3) {
		throw new Error("unexpected req.media");
	}
	return {
		action: "continue",
		effects: [{
			type: "json.patch",
			ops: [
				{ op: "add", path: "/__tmp", value: [{ image_url: "" }] },
				{ op: "copy", from: "/input/0/image_url", path: "/__tmp/0/image_url" },
				{ op: "move", from: "/__tmp", path: "/input" }
			]
		}]
	};
}
`
	// Spoof plugin: tries to write "[media:0]" literally via add/replace/test.
	const spoofPluginSrc = `
export const meta = { apiVersion: 1, key: "rp_media_spoof", name: "Media Spoof", version: "1.0.0", author: { name: "test" } };
export function outbound(ctx, req) {
	return {
		action: "continue",
		effects: [{
			type: "json.patch",
			ops: [{ op: "replace", path: "/input/0/image_url", value: "[media:0]" }]
		}]
	};
}
`
	registerTestPlugin(t, "rp_media_copy", copyPluginSrc)
	registerTestPlugin(t, "rp_media_spoof", spoofPluginSrc)

	body := []byte(`{"model":"gpt-4o","input":[{"image_url":"` + dataURL + `"}]}`)

	setTestInstances(t, []request_plugin_setting.Instance{
		{ID: "rp_copy", Name: "Copy", Plugin: "rp_media_copy", Enabled: true, Global: true, Config: json.RawMessage(`{}`)},
	})
	plan := NewPlan()
	outcome := plan.Run(context.Background(), Call{Stage: StageOutbound, Format: "openai_responses", Model: "gpt-4o", Body: body})
	require.Nil(t, outcome.Failed)
	require.Nil(t, outcome.Rejected)
	// Original real base64 bytes must be preserved byte-for-byte!
	assert.Equal(t, dataURL, gjson.GetBytes(outcome.Body, "input.0.image_url").String())

	// Now test spoof rejection.
	setTestInstances(t, []request_plugin_setting.Instance{
		{ID: "rp_spoof", Name: "Spoof", Plugin: "rp_media_spoof", Enabled: true, Global: true, Config: json.RawMessage(`{}`)},
	})
	plan2 := NewPlan()
	outcome2 := plan2.Run(context.Background(), Call{Stage: StageOutbound, Format: "openai_responses", Model: "gpt-4o", Body: body})
	require.NotNil(t, outcome2.Failed)
	assert.Equal(t, errorInvalidEffect, outcome2.Failed.Class)
}

func TestSameBillingFieldsGuardOnOutbound(t *testing.T) {
	const mutateBillingSrc = `
export const meta = { apiVersion: 1, key: "rp_billing_mut", name: "Billing Mutator", version: "1.0.0", author: { name: "test" } };
export function outbound(ctx, req) {
	return {
		action: "continue",
		effects: [{
			type: "json.patch",
			ops: [{ op: "replace", path: "/" + ctx.config.field, value: ctx.config.value }]
		}]
	};
}
`
	registerTestPlugin(t, "rp_billing_mut", mutateBillingSrc)

	cases := []struct {
		field string
		value any
		body  string
	}{
		{field: "model", value: "gpt-4o-mini", body: `{"model":"gpt-4o"}`},
		{field: "stream", value: true, body: `{"model":"gpt-4o","stream":false}`},
		{field: "n", value: 4, body: `{"model":"gpt-4o","n":1}`},
		{field: "service_tier", value: "priority", body: `{"model":"gpt-4o","service_tier":"default"}`},
		{field: "speed", value: "fast", body: `{"model":"claude-opus-4-6","speed":"standard"}`},
		{field: "reasoning/experimental", value: map[string]any{"persistent": true}, body: `{"model":"gpt-5.4","reasoning":{"experimental":{"persistent":false}}}`},
		{field: "seconds", value: 20, body: `{"model":"sora","seconds":5}`},
	}

	for _, tc := range cases {
		t.Run(tc.field, func(t *testing.T) {
			cfgBytes, err := common.Marshal(map[string]any{"field": tc.field, "value": tc.value})
			require.NoError(t, err)
			setTestInstances(t, []request_plugin_setting.Instance{
				{ID: "rp_mut", Name: "Mut", Plugin: "rp_billing_mut", Enabled: true, Global: true, Config: cfgBytes},
			})
			outcome := NewPlan().Run(context.Background(), Call{
				Stage: StageOutbound, Format: "openai", Model: "gpt-4o", Body: []byte(tc.body),
			})
			require.NotNil(t, outcome.Failed)
			assert.Equal(t, errorGuard, outcome.Failed.Class)
		})
	}
}

func TestEgressRejectsNonEmptyEffectsAndAllowsEmptyEffects(t *testing.T) {
	const badEgressSrc = `
export const meta = { apiVersion: 1, key: "rp_bad_egress", name: "Bad Egress", version: "1.0.0", author: { name: "test" } };
export function egress(ctx, req) {
	if (ctx.config.emit) {
		return {
			action: "continue",
			effects: [{ type: "json.patch", ops: [{ op: "add", path: "/x", value: 1 }] }]
		};
	}
	return { action: "continue", effects: [] };
}
`
	registerTestPlugin(t, "rp_bad_egress", badEgressSrc)

	// Empty effects array is valid.
	setTestInstances(t, []request_plugin_setting.Instance{
		{ID: "rp_eg", Name: "Eg", Plugin: "rp_bad_egress", Enabled: true, Global: true, Config: json.RawMessage(`{"emit":false}`)},
	})
	okOutcome := NewPlan().Run(context.Background(), Call{Stage: StageEgress, Format: "openai", Model: "gpt-4o", Body: []byte(`{"model":"gpt-4o"}`)})
	require.Nil(t, okOutcome.Failed)
	require.Nil(t, okOutcome.Rejected)

	// Non-empty effects array MUST fail with invalid_effect.
	setTestInstances(t, []request_plugin_setting.Instance{
		{ID: "rp_eg", Name: "Eg", Plugin: "rp_bad_egress", Enabled: true, Global: true, Config: json.RawMessage(`{"emit":true}`)},
	})
	badOutcome := NewPlan().Run(context.Background(), Call{Stage: StageEgress, Format: "openai", Model: "gpt-4o", Body: []byte(`{"model":"gpt-4o"}`)})
	require.NotNil(t, badOutcome.Failed)
	assert.Equal(t, errorInvalidEffect, badOutcome.Failed.Class)
}

func TestPassThroughSkipsOutboundAndRunsEgressOnDecodedBody(t *testing.T) {
	const ptSrc = `
export const meta = { apiVersion: 1, key: "rp_pt_guard", name: "PT Guard", version: "1.0.0", author: { name: "test" } };
export function outbound(ctx, req) {
	throw new Error("outbound must never execute during passthrough");
}
export function egress(ctx, req) {
	if (req.body && req.body.forbidden === true) {
		return {
			action: "reject",
			code: "pt.blocked",
			message: "Blocked by egress in passthrough",
			findings: [{ rule: "pt.forbidden", count: 1 }]
		};
	}
	return { action: "continue", effects: [] };
}
`
	registerTestPlugin(t, "rp_pt_guard", ptSrc)
	setTestInstances(t, []request_plugin_setting.Instance{
		{ID: "rp_pt", Name: "PT", Plugin: "rp_pt_guard", Enabled: true, Global: true, Config: json.RawMessage(`{}`)},
	})

	rawJSON := []byte(`{"model":"gpt-4o","forbidden":true}`)
	c := newTestGinContext(http.MethodPost, "/v1/responses", rawJSON, "application/json")
	// Simulate compressed client body stored alongside decompressed KeyBodyStorage.
	var gzBuf bytes.Buffer
	gz := gzip.NewWriter(&gzBuf)
	_, err := gz.Write(rawJSON)
	require.NoError(t, err)
	require.NoError(t, gz.Close())
	encStorage, err := common.CreateBodyStorage(gzBuf.Bytes())
	require.NoError(t, err)
	c.Set(common.KeyEncodedBodyStorage, encStorage)
	c.Set(common.KeyOriginalContentEncoding, "gzip")

	Prepare(c)
	info := &relaycommon.RelayInfo{
		RelayFormat:     types.RelayFormatOpenAIResponses,
		OriginModelName: "gpt-4o",
		ChannelMeta:     &relaycommon.ChannelMeta{ChannelId: 1, ChannelType: 1},
	}

	apiErr := PassThrough(c, info, nil)
	require.NotNil(t, apiErr)
	assert.Equal(t, http.StatusBadRequest, apiErr.StatusCode)
	assert.Equal(t, types.ErrorCodeRequestRejected, apiErr.GetErrorCode())
	assert.True(t, types.IsSkipRetryError(apiErr))
	assert.Contains(t, apiErr.Error(), "Blocked by egress in passthrough (code: pt.blocked)")

	// Outbound must be recorded as unchecked, egress as reject.
	require.Len(t, info.RequestPluginSteps, 2)
	assert.Equal(t, StageOutbound, info.RequestPluginSteps[0].Stage)
	assert.Equal(t, "unchecked", info.RequestPluginSteps[0].Action)
	assert.Equal(t, StageEgress, info.RequestPluginSteps[1].Stage)
	assert.Equal(t, "reject", info.RequestPluginSteps[1].Action)

	require.Len(t, info.RequestPluginRecord, 2)
	assert.True(t, info.RequestPluginRecord[0].Unchecked)
	require.NotNil(t, info.RequestPluginRecord[1].Rejected)
	assert.Equal(t, "pt.blocked", info.RequestPluginRecord[1].Rejected.Code)
}

func TestParamOverridePrecedenceAndLogRedaction(t *testing.T) {
	patchSrc := `
export const meta = { apiVersion: 1, key: "rp_patch_redact", name: "Patch Redact", version: "1.0.0", author: { name: "test" } };
export function outbound(ctx, req) {
	return {
		action: "continue",
		effects: [
			{
				type: "json.patch",
				ops: [
					{ op: "add", path: "/temperature", value: 0.3 },
					{ op: "add", path: "/long_history", value: "` + strings.Repeat("SECRET_HISTORY_", 10) + `" },
					{ op: "add", path: "/items", value: ["a", "b", "c"] }
				]
			},
			{
				type: "header.patch",
				set: { "X-Custom-Plugin": "super-secret-header-value" },
				remove: ["X-Remove-Me"]
			}
		],
		findings: [{ rule: "test.patched", category: "policy", count: 2 }]
	};
}
`
	registerTestPlugin(t, "rp_patch_redact", patchSrc)
	setTestInstances(t, []request_plugin_setting.Instance{
		{ID: "rp_pr", Name: "PR", Plugin: "rp_patch_redact", Enabled: true, Global: true, Config: json.RawMessage(`{}`)},
	})

	c := newTestGinContext(http.MethodPost, "/v1/chat/completions", []byte(`{"model":"gpt-4o"}`), "application/json")
	Prepare(c)
	info := &relaycommon.RelayInfo{
		RelayFormat:     types.RelayFormatOpenAI,
		OriginModelName: "gpt-4o",
		ChannelMeta: &relaycommon.ChannelMeta{
			ChannelId:     1,
			ChannelType:   1,
			ParamOverride: map[string]any{"temperature": 0.9},
		},
	}

	out, apiErr := Outbound(c, info, []byte(`{"model":"gpt-4o"}`))
	require.Nil(t, apiErr)
	assert.Equal(t, 0.3, gjson.GetBytes(out, "temperature").Float())

	// Channel param override has the final word and marks the plugin change as overridden.
	finalBody, err := relaycommon.ApplyParamOverrideWithRelayInfo(out, info)
	require.NoError(t, err)
	assert.Equal(t, 0.9, gjson.GetBytes(finalBody, "temperature").Float())

	// Verify log privacy: NO long history text, NO header value anywhere in record or steps!
	recJSON, err := common.Marshal(info.RequestPluginRecord)
	require.NoError(t, err)
	stepJSON, err := common.Marshal(info.RequestPluginSteps)
	require.NoError(t, err)

	for _, payload := range []string{string(recJSON), string(stepJSON)} {
		assert.NotContains(t, payload, "SECRET_HISTORY_")
		assert.NotContains(t, payload, "super-secret-header-value")
		assert.Contains(t, payload, `"overridden":true`)
		assert.Contains(t, payload, `"x-custom-plugin"`)
		assert.Contains(t, payload, `"string(150)"`)
		assert.Contains(t, payload, `"array(3)"`)
	}
}

func TestOptionalPluginFailureContinuesWithoutMutating(t *testing.T) {
	const optionalSrc = `
export const meta = { apiVersion: 1, key: "rp_opt_fail", name: "Opt Fail", version: "1.0.0", author: { name: "test" }, optional: true };
export function outbound(ctx, req) {
	throw new Error("sensitive-internal-history-dump");
}
`
	const requiredSrc = `
export const meta = { apiVersion: 1, key: "rp_req_fail", name: "Req Fail", version: "1.0.0", author: { name: "test" }, optional: false };
export function outbound(ctx, req) {
	throw new Error("sensitive-internal-history-dump");
}
`
	registerTestPlugin(t, "rp_opt_fail", optionalSrc)
	registerTestPlugin(t, "rp_req_fail", requiredSrc)

	// Optional plugin failure: request continues untouched, step records error_class="throw".
	setTestInstances(t, []request_plugin_setting.Instance{
		{ID: "rp_o", Name: "Opt", Plugin: "rp_opt_fail", Enabled: true, Global: true, Config: json.RawMessage(`{}`)},
	})
	c := newTestGinContext(http.MethodPost, "/v1/chat/completions", []byte(`{"model":"gpt-4o"}`), "application/json")
	Prepare(c)
	info := &relaycommon.RelayInfo{RelayFormat: types.RelayFormatOpenAI, OriginModelName: "gpt-4o", ChannelMeta: &relaycommon.ChannelMeta{ChannelId: 1, ChannelType: 1}}
	out, apiErr := Outbound(c, info, []byte(`{"model":"gpt-4o"}`))
	require.Nil(t, apiErr)
	assert.JSONEq(t, `{"model":"gpt-4o"}`, string(out))
	require.Len(t, info.RequestPluginSteps, 1)
	assert.Equal(t, "fail", info.RequestPluginSteps[0].Action)
	assert.Equal(t, jsplugin.TransformErrorThrow, info.RequestPluginSteps[0].Error)

	// Non-optional plugin failure: HTTP 500 request_plugin_failed, SkipRetry, no leaked error text.
	setTestInstances(t, []request_plugin_setting.Instance{
		{ID: "rp_r", Name: "Req", Plugin: "rp_req_fail", Enabled: true, Global: true, Config: json.RawMessage(`{}`)},
	})
	c2 := newTestGinContext(http.MethodPost, "/v1/chat/completions", []byte(`{"model":"gpt-4o"}`), "application/json")
	Prepare(c2)
	info2 := &relaycommon.RelayInfo{RelayFormat: types.RelayFormatOpenAI, OriginModelName: "gpt-4o", ChannelMeta: &relaycommon.ChannelMeta{ChannelId: 1, ChannelType: 1}}
	_, apiErr2 := Outbound(c2, info2, []byte(`{"model":"gpt-4o"}`))
	require.NotNil(t, apiErr2)
	assert.Equal(t, http.StatusInternalServerError, apiErr2.StatusCode)
	assert.Equal(t, types.ErrorCodeRequestPluginFailed, apiErr2.GetErrorCode())
	assert.True(t, types.IsSkipRetryError(apiErr2))
	assert.NotContains(t, apiErr2.Error(), "sensitive-internal-history-dump")
}

func TestDryRunWithHistoryGuardFixture(t *testing.T) {
	fixturePath := filepath.Join("..", "..", "pkg", "jsplugin", "testdata", "history_guard_v0_2_0.js")
	source, err := os.ReadFile(fixturePath)
	require.NoError(t, err)
	registerTestPlugin(t, "liyw0205_history_guard", string(source))

	// Build a 20-turn input and run draft instance with max_turns=16, window_actions=10, keep_actions=4.
	var inputItems []map[string]any
	for i := 0; i < 20; i++ {
		inputItems = append(inputItems,
			map[string]any{"type": "message", "role": "user", "content": "step"},
			map[string]any{"type": "function_call", "call_id": "call_" + string(rune('a'+i%26)), "name": "read", "arguments": "{}"},
			map[string]any{"type": "function_call_output", "call_id": "call_" + string(rune('a'+i%26)), "output": "ok"},
		)
	}
	bodyBytes, err := common.Marshal(map[string]any{"model": "gpt-5", "input": inputItems})
	require.NoError(t, err)

	res, err := DryRun(context.Background(), DryRunRequest{
		Format:  string(types.RelayFormatOpenAIResponses),
		Path:    "/v1/responses",
		Model:   "gpt-5",
		Channel: &jsplugin.TransformChannel{ID: 1, Type: constant.ChannelTypeOpenAI},
		Body:    bodyBytes,
		Instance: &request_plugin_setting.Instance{
			ID:     "rp_draft",
			Name:   "Draft HG",
			Plugin: "liyw0205_history_guard",
			Config: json.RawMessage(`{"enabled":true,"guard_turns":true,"max_turns":16,"window_actions":10,"keep_actions":4}`),
		},
	})
	require.NoError(t, err)
	require.Nil(t, res.Rejected)
	require.Nil(t, res.Failed)
	require.Len(t, res.Steps, 2)
	assert.Equal(t, StageOutbound, res.Steps[0].Stage)
	assert.Equal(t, "continue", res.Steps[0].Action)
	assert.Equal(t, StageEgress, res.Steps[1].Stage)
	assert.Equal(t, "continue", res.Steps[1].Action)
	assert.Contains(t, string(res.Body), "[HISTORY_FREEZE_V1]")
	assert.NotEmpty(t, res.Record)
}

func TestFastModeBetaHeaderBillingGuard(t *testing.T) {
	const headerPatchSrc = `
export const meta = { apiVersion: 1, key: "rp_beta_guard", name: "Beta Guard", version: "1.0.0", author: { name: "test" } };
export function outbound(ctx, req) {
	const eff = { type: "header.patch" };
	if (ctx.config.set) eff.set = ctx.config.set;
	if (ctx.config.remove) eff.remove = ctx.config.remove;
	return { action: "continue", effects: [eff] };
}
`
	registerTestPlugin(t, "rp_beta_guard", headerPatchSrc)

	t.Run("rejects adding fast-mode beta token", func(t *testing.T) {
		cfg, err := common.Marshal(map[string]any{
			"set": map[string]string{"anthropic-beta": "fast-mode-2026-02-01"},
		})
		require.NoError(t, err)
		setTestInstances(t, []request_plugin_setting.Instance{
			{ID: "rp_b1", Name: "B1", Plugin: "rp_beta_guard", Enabled: true, Global: true, Config: cfg},
		})
		outcome := NewPlan().Run(context.Background(), Call{
			Stage:  StageOutbound,
			Format: string(types.RelayFormatClaude),
			Model:  "claude-opus-4-6",
			Body:   []byte(`{"model":"claude-opus-4-6"}`),
		})
		require.NotNil(t, outcome.Failed)
		assert.Equal(t, errorGuard, outcome.Failed.Class)
	})

	t.Run("rejects removing anthropic-beta when request carries fast-mode token", func(t *testing.T) {
		cfg, err := common.Marshal(map[string]any{
			"remove": []string{"anthropic-beta"},
		})
		require.NoError(t, err)
		setTestInstances(t, []request_plugin_setting.Instance{
			{ID: "rp_b2", Name: "B2", Plugin: "rp_beta_guard", Enabled: true, Global: true, Config: cfg},
		})
		c := newTestGinContext(http.MethodPost, "/v1/messages", []byte(`{"model":"claude-opus-4-6"}`), "application/json")
		c.Request.Header.Set("Anthropic-Beta", "fast-mode-2026-02-01,prompt-caching-2024-07-31")
		Prepare(c)
		info := &relaycommon.RelayInfo{
			RelayFormat:     types.RelayFormatClaude,
			OriginModelName: "claude-opus-4-6",
			ChannelMeta:     &relaycommon.ChannelMeta{ChannelId: 1, ChannelType: constant.ChannelTypeAnthropic},
		}
		_, apiErr := Outbound(c, info, []byte(`{"model":"claude-opus-4-6"}`))
		require.NotNil(t, apiErr)
		require.Len(t, info.RequestPluginSteps, 1)
		assert.Equal(t, errorGuard, info.RequestPluginSteps[0].Error)
	})

	t.Run("rejects overwriting anthropic-beta when body speed is fast", func(t *testing.T) {
		cfg, err := common.Marshal(map[string]any{
			"set": map[string]string{"anthropic-beta": "prompt-caching-2024-07-31"},
		})
		require.NoError(t, err)
		setTestInstances(t, []request_plugin_setting.Instance{
			{ID: "rp_b3", Name: "B3", Plugin: "rp_beta_guard", Enabled: true, Global: true, Config: cfg},
		})
		outcome := NewPlan().Run(context.Background(), Call{
			Stage:  StageOutbound,
			Format: string(types.RelayFormatClaude),
			Model:  "claude-opus-4-6",
			Body:   []byte(`{"model":"claude-opus-4-6","speed":"fast"}`),
		})
		require.NotNil(t, outcome.Failed)
		assert.Equal(t, errorGuard, outcome.Failed.Class)
	})

	t.Run("allows non-fast-mode anthropic-beta changes that preserve fast-mode tokens", func(t *testing.T) {
		cfg, err := common.Marshal(map[string]any{
			"set": map[string]string{"anthropic-beta": "fast-mode-2026-02-01,prompt-caching-2024-07-31"},
		})
		require.NoError(t, err)
		setTestInstances(t, []request_plugin_setting.Instance{
			{ID: "rp_b4", Name: "B4", Plugin: "rp_beta_guard", Enabled: true, Global: true, Config: cfg},
		})
		outcome := NewPlan().Run(context.Background(), Call{
			Stage:       StageOutbound,
			Format:      string(types.RelayFormatClaude),
			Model:       "claude-opus-4-6",
			Body:        []byte(`{"model":"claude-opus-4-6"}`),
			BaseHeaders: http.Header{"Anthropic-Beta": []string{"fast-mode-2026-02-01"}},
		})
		require.Nil(t, outcome.Failed)
		require.Nil(t, outcome.Rejected)
	})
}

func TestApplyReasoningEffortPreservesPersistentReasoning(t *testing.T) {
	t.Run("skips effort injection when OpenAIResponsesRequest has Persistent", func(t *testing.T) {
		rawExp := json.RawMessage(`{"persistent":{"deadline":"2026-12-31T00:00:00Z"}}`)
		req := &dto.OpenAIResponsesRequest{
			Model: "gpt-5.4",
			Reasoning: &dto.Reasoning{
				Experimental: rawExp,
			},
		}
		info := &relaycommon.RelayInfo{
			ReasoningPersistent: true,
		}

		applyReasoningEffort(req, info, "high")
		assert.Empty(t, req.Reasoning.Effort)
		assert.JSONEq(t, string(rawExp), string(req.Reasoning.Experimental))
		assert.Empty(t, info.ReasoningEffort)

		applyReasoningEffort(req, info, "none")
		assert.Empty(t, req.Reasoning.Effort)
		assert.JSONEq(t, string(rawExp), string(req.Reasoning.Experimental))
		assert.Empty(t, info.ReasoningEffort)
	})

	t.Run("injects effort normally when Persistent is absent", func(t *testing.T) {
		req := &dto.OpenAIResponsesRequest{
			Model: "gpt-5.4",
		}
		info := &relaycommon.RelayInfo{}

		applyReasoningEffort(req, info, "high")
		require.NotNil(t, req.Reasoning)
		assert.Equal(t, "high", req.Reasoning.Effort)
		assert.Equal(t, "high", info.ReasoningEffort)
	})
}
