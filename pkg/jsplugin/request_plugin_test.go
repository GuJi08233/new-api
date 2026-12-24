package jsplugin

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
	"unicode/utf8"

	"github.com/Calcium-Ion/moejs"
	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func loadHistoryGuardSource(t *testing.T) string {
	t.Helper()
	data, err := os.ReadFile(filepath.Join("testdata", "history_guard_v0_2_0.js"))
	require.NoError(t, err)
	return string(data)
}

func buildResponsesInput(turns int, withMedia bool) []map[string]any {
	items := make([]map[string]any, 0, turns*2+1)
	items = append(items, map[string]any{
		"type":    "message",
		"role":    "developer",
		"content": "Stay concise.",
	})
	for i := 0; i < turns; i++ {
		callID := fmt.Sprintf("call_%d", i)
		items = append(items, map[string]any{
			"type":      "function_call",
			"call_id":   callID,
			"name":      "lookup",
			"arguments": fmt.Sprintf(`{"step":%d}`, i),
		})
		if withMedia && i == 0 {
			items = append(items, map[string]any{
				"type":    "function_call_output",
				"call_id": callID,
				"output": []map[string]any{
					{"type": "input_text", "text": "screenshot"},
					{"type": "input_image", "image_url": "[media:0]"},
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

func TestHistoryGuardV020CompileValidateAndExecute(t *testing.T) {
	source := loadHistoryGuardSource(t)

	plugin, err := CompilePlugin(source, Options{})
	require.NoError(t, err)
	assert.Equal(t, "liyw0205_history_guard", plugin.Meta.Key)
	assert.Equal(t, "History Guard", plugin.Meta.Name)
	assert.Equal(t, "0.2.0", plugin.Meta.Version)
	assert.Equal(t, "liyw0205", plugin.Meta.Author.Name)
	assert.Equal(t, LocalizedText{
		"en": "Freeze completed old Responses turns on selected channels",
		"zh": "按渠道冻结 Responses 已完成的旧轮次，保留近期原生工具状态",
	}, plugin.Meta.Description)
	assert.False(t, plugin.Meta.HasTaskPart())
	assert.True(t, plugin.Meta.HasTransformPart())
	assert.Equal(t, []string{"outbound", "egress"}, plugin.Meta.TransformHooks())
	assert.Equal(t, []string{"outbound", "egress"}, plugin.TransformHooks())
	require.NoError(t, ValidateV1Meta(plugin.Meta))
	require.NotNil(t, plugin.Meta.ConfigSchema)
	assert.Contains(t, string(plugin.Meta.ConfigSchemaJSON()), `"window_actions"`)

	// Default config fills all schema defaults and passes validateConfig.
	validated, err := plugin.ValidateConfig(nil)
	require.NoError(t, err)
	var cfg map[string]any
	require.NoError(t, common.Unmarshal(validated, &cfg))
	assert.Equal(t, true, cfg["enabled"])
	assert.Equal(t, true, cfg["guard_turns"])
	assert.EqualValues(t, 100, cfg["max_turns"])
	assert.EqualValues(t, 84, cfg["window_actions"])
	assert.EqualValues(t, 6, cfg["keep_actions"])

	// validateConfig rejects window_actions + keep_actions >= max_turns.
	_, err = plugin.ValidateConfig(json.RawMessage(`{"max_turns":100,"window_actions":94,"keep_actions":6}`))
	require.ErrorContains(t, err, "window_actions + keep_actions must be below max_turns")

	_, err = plugin.ValidateConfig(json.RawMessage(`{"max_turns":50,"window_actions":45,"keep_actions":10}`))
	require.ErrorContains(t, err, "window_actions + keep_actions must be below max_turns")

	// Schema rejects out-of-range integer before validateConfig runs.
	_, err = plugin.ValidateConfig(json.RawMessage(`{"max_turns":5}`))
	require.ErrorContains(t, err, "config.max_turns must be at least 16")

	// Schema rejects unknown property.
	_, err = plugin.ValidateConfig(json.RawMessage(`{"unknown_option":true}`))
	require.ErrorContains(t, err, `config has unknown property "unknown_option"`)

	baseCtx := TransformContext{
		Stage:    "outbound",
		Format:   "openai_responses",
		Path:     "/v1/responses",
		Model:    "gpt-4o",
		Channel:  &TransformChannel{ID: 1, Type: 1},
		Instance: TransformInstance{ID: "rp_12345678", Name: "History Guard"},
		Config:   validated,
	}

	t.Run("outbound under turn budget passes through unchanged", func(t *testing.T) {
		body, marshalErr := common.Marshal(map[string]any{
			"model": "gpt-4o",
			"input": buildResponsesInput(50, false),
		})
		require.NoError(t, marshalErr)

		res, callErr := plugin.CallTransform(context.Background(), baseCtx, TransformRequest{Body: body})
		require.NoError(t, callErr)
		assert.Equal(t, "continue", res.Action)
		assert.Equal(t, "[]", string(res.Effects))
		assert.Empty(t, res.Findings)
	})

	t.Run("outbound over turn budget compacts history and emits json.patch", func(t *testing.T) {
		body, marshalErr := common.Marshal(map[string]any{
			"model":  "gpt-4o",
			"stream": true,
			"input":  buildResponsesInput(100, false),
		})
		require.NoError(t, marshalErr)

		res, callErr := plugin.CallTransform(context.Background(), baseCtx, TransformRequest{Body: body})
		require.NoError(t, callErr)
		assert.Equal(t, "continue", res.Action)
		require.Len(t, res.Findings, 1)
		assert.Equal(t, "history.turns_removed", res.Findings[0].Rule)
		assert.Greater(t, res.Findings[0].Count, 0)

		var effects []struct {
			Type string `json:"type"`
			Ops  []struct {
				Op    string          `json:"op"`
				Path  string          `json:"path"`
				Value json.RawMessage `json:"value"`
			} `json:"ops"`
		}
		require.NoError(t, common.Unmarshal(res.Effects, &effects))
		require.Len(t, effects, 1)
		assert.Equal(t, "json.patch", effects[0].Type)
		require.Len(t, effects[0].Ops, 1)
		assert.Equal(t, "replace", effects[0].Ops[0].Op)
		assert.Equal(t, "/input", effects[0].Ops[0].Path)
		assert.Contains(t, string(effects[0].Ops[0].Value), "[HISTORY_FREEZE_V1]")
	})

	t.Run("outbound with opaque media emits atomic add copy move patch", func(t *testing.T) {
		body, marshalErr := common.Marshal(map[string]any{
			"model": "gpt-4o",
			"input": buildResponsesInput(100, true),
		})
		require.NoError(t, marshalErr)

		res, callErr := plugin.CallTransform(context.Background(), baseCtx, TransformRequest{
			Body: body,
			Media: []TransformMedia{
				{Index: 0, Path: "/input/2/output/1/image_url", MimeType: "image/png", Bytes: 128},
			},
		})
		require.NoError(t, callErr)
		assert.Equal(t, "continue", res.Action)

		var effects []struct {
			Type string `json:"type"`
			Ops  []struct {
				Op   string `json:"op"`
				Path string `json:"path"`
				From string `json:"from"`
			} `json:"ops"`
		}
		require.NoError(t, common.Unmarshal(res.Effects, &effects))
		require.Len(t, effects, 1)
		require.Len(t, effects[0].Ops, 3)
		assert.Equal(t, "add", effects[0].Ops[0].Op)
		assert.Equal(t, "/__history_guard_v1", effects[0].Ops[0].Path)
		assert.Equal(t, "copy", effects[0].Ops[1].Op)
		assert.Equal(t, "/input/2/output/1/image_url", effects[0].Ops[1].From)
		assert.Equal(t, "move", effects[0].Ops[2].Op)
		assert.Equal(t, "/__history_guard_v1", effects[0].Ops[2].From)
		assert.Equal(t, "/input", effects[0].Ops[2].Path)
	})

	t.Run("outbound skips non-responses format or previous_response_id", func(t *testing.T) {
		chatCtx := baseCtx
		chatCtx.Format = "openai"
		chatCtx.Path = "/v1/chat/completions"
		body := json.RawMessage(`{"model":"gpt-4o","messages":[{"role":"user","content":"hi"}]}`)
		res, callErr := plugin.CallTransform(context.Background(), chatCtx, TransformRequest{Body: body})
		require.NoError(t, callErr)
		assert.Equal(t, "continue", res.Action)
		assert.Equal(t, "[]", string(res.Effects))

		prevBody, marshalErr := common.Marshal(map[string]any{
			"model":                "gpt-4o",
			"previous_response_id": "resp_123",
			"input":                buildResponsesInput(100, false),
		})
		require.NoError(t, marshalErr)
		res, callErr = plugin.CallTransform(context.Background(), baseCtx, TransformRequest{Body: prevBody})
		require.NoError(t, callErr)
		assert.Equal(t, "continue", res.Action)
		assert.Equal(t, "[]", string(res.Effects))
	})

	t.Run("egress rejects when final body still exceeds max_turns", func(t *testing.T) {
		egressCtx := baseCtx
		egressCtx.Stage = "egress"

		underBody, marshalErr := common.Marshal(map[string]any{
			"model": "gpt-4o",
			"input": buildResponsesInput(50, false),
		})
		require.NoError(t, marshalErr)
		res, callErr := plugin.CallTransform(context.Background(), egressCtx, TransformRequest{Body: underBody})
		require.NoError(t, callErr)
		assert.Equal(t, "continue", res.Action)

		overBody, marshalErr := common.Marshal(map[string]any{
			"model": "gpt-4o",
			"input": buildResponsesInput(100, false),
		})
		require.NoError(t, marshalErr)
		res, callErr = plugin.CallTransform(context.Background(), egressCtx, TransformRequest{Body: overBody})
		require.NoError(t, callErr)
		assert.Equal(t, "reject", res.Action)
		assert.Equal(t, "history.final_turns_exceeded", res.Code)
		require.Len(t, res.Findings, 1)
		assert.Equal(t, "history.model_turns", res.Findings[0].Rule)
		assert.Equal(t, 100, res.Findings[0].Count)
	})
}

func TestRequestPluginPartsAndMetaValidation(t *testing.T) {
	t.Run("localized name and metadata fields", func(t *testing.T) {
		source := `export const meta = {
			apiVersion: 1,
			key: "localized-rp",
			name: {en: "Localized Guard", "zh-cn": "本地化守卫"},
			version: "1.2.3",
			author: {name: "Test"},
			description: {en: "English description", zh: "中文描述"},
			optional: true,
			scope: {models: ["gpt-4o", "claude-3"], channelTypes: [1, 14]},
			samples: [{
				name: {en: "Basic", zh: "基础"},
				lang: "en",
				format: "openai",
				body: {model: "gpt-4o", messages: [{role: "user", content: "hello"}]}
			}],
			website: "https://example.com/plugin",
			sortPriority: 10,
			icon: "OpenAI",
		};
		export function outbound() { return {action: "continue"}; }
		export function egress() { return {action: "continue"}; }`

		plugin, err := CompilePlugin(source, Options{})
		require.NoError(t, err)
		assert.False(t, plugin.Meta.HasTaskPart())
		assert.True(t, plugin.Meta.HasTransformPart())
		assert.Equal(t, "Localized Guard", plugin.Meta.Name)
		assert.Equal(t, LocalizedText{"en": "Localized Guard", "zh-CN": "本地化守卫"}, plugin.Meta.NameI18n)
		assert.True(t, plugin.Meta.Optional)
		assert.Equal(t, &TransformScope{Models: []string{"gpt-4o", "claude-3"}, ChannelTypes: []int{1, 14}}, plugin.Meta.Scope)
		require.Len(t, plugin.Meta.Samples, 1)
		assert.Equal(t, "openai", plugin.Meta.Samples[0].Format)
		assert.Equal(t, []string{"outbound", "egress"}, plugin.Meta.TransformHooks())

		cloned := plugin.Meta.Clone()
		cloned.Scope.Models[0] = "mutated"
		assert.Equal(t, "gpt-4o", plugin.Meta.Scope.Models[0])
	})

	t.Run("pure request plugin forbids task-only meta fields", func(t *testing.T) {
		cases := []struct {
			field   string
			snippet string
		}{
			{"routes", `routes: [{method: "POST", path: "/x", type: "submit", decode: "d", render: "r"}]`},
			{"protocols", `protocols: ["openai_video"]`},
			{"fetchMode", `fetchMode: "per_task"`},
			{"submitResponseTypes", `submitResponseTypes: ["json"]`},
			{"usageSchema", `usageSchema: {seconds: {type: "number", unit: "second"}}`},
			{"usageExamples", `usageExamples: [{label: "1s", facts: {seconds: 1}}]`},
			{"usageProfiles", `usageProfiles: [{models: ["m"], schema: {seconds: {type: "number", unit: "second"}}}]`},
			{"auth", `auth: {type: "api_key"}`},
			{"channelTypes", `channelTypes: [1]`},
			{"upstreams", `upstreams: ["vendor"]`},
		}
		for _, tc := range cases {
			t.Run(tc.field, func(t *testing.T) {
				source := fmt.Sprintf(`export const meta = {
					apiVersion: 1, key: "bad-rp", name: "Bad", version: "1.0.0", author: {name: "Test"}, %s
				};
				export function outbound() { return {action: "continue"}; }`, tc.snippet)
				_, err := CompilePlugin(source, Options{})
				require.ErrorContains(t, err, "belongs to the task part")
			})
		}
	})

	t.Run("task-only plugin forbids request-processing fields and exports", func(t *testing.T) {
		for _, tc := range []struct {
			name    string
			metaExt string
			exports string
			wantErr string
		}{
			{"configSchema", `configSchema: {type: "object", properties: {}},`, "", "configSchema belongs to the request processing part"},
			{"optional", `optional: true,`, "", "optional belongs to the request processing part"},
			{"scope", `scope: {models: ["m"]},`, "", "scope belongs to the request processing part"},
			{"samples", `samples: [{name: "S", format: "openai", body: {}}],`, "", "samples belongs to the request processing part"},
			{"validateConfig", "", `export function validateConfig() {}`, "validateConfig belongs to the request processing part"},
		} {
			t.Run(tc.name, func(t *testing.T) {
				source := routingTestPluginSource("task-only", 0, `["m"]`, tc.metaExt, tc.exports)
				_, err := CompilePlugin(source, Options{})
				require.ErrorContains(t, err, tc.wantErr)
			})
		}
	})

	t.Run("plugin with neither task part nor request-processing part is rejected", func(t *testing.T) {
		source := `export const meta = {apiVersion: 1, key: "empty-plugin", name: "Empty", version: "1.0.0", author: {name: "Test"}};`
		_, err := CompilePlugin(source, Options{})
		require.ErrorContains(t, err, "has no task part")
	})

	t.Run("non-function transform hook is rejected", func(t *testing.T) {
		source := `export const meta = {apiVersion: 1, key: "bad-hook", name: "Bad", version: "1.0.0", author: {name: "Test"}};
		export const outbound = 42;`
		_, err := CompilePlugin(source, Options{})
		require.ErrorContains(t, err, `export "outbound" is not a function`)
	})
}

func TestConfigSchemaAndValidateConfigContract(t *testing.T) {
	compile := func(schema, extra string) (*LoadedPlugin, error) {
		return CompilePlugin(`export const meta = {
			apiVersion: 1, key: "cfg-test", name: "Config Test", version: "1.0.0", author: {name: "Test"},
			configSchema: `+schema+`
		};
		export function outbound() { return {action: "continue"}; }
		`+extra, Options{Timeout: 200 * time.Millisecond})
	}

	// Normalized schema preserves declaration order and normalizes LocalizedText & visibleWhen.
	plugin, err := compile(`{type: "object", required: ["rules"], properties: {
		mode: {type: "string", title: "Mode", enum: ["a", "b"], enumTitles: ["A", {en: "B", "zh-cn": "乙"}], default: "a"},
		limit: {type: "integer", title: "Limit", minimum: 1, maximum: 10, default: 5, unit: "second", visibleWhen: {mode: "b"}},
		rules: {type: "array", title: "Rules", maxItems: 2, uniqueItems: true, items: {type: "string", title: "Rule", pattern: "^[a-z]+$"}},
		endpoint: {type: "string", title: "Endpoint", format: "url"},
		extra: {type: "object", title: "Extra", format: "json"}
	}}`, `export function validateConfig(config) {
		if (config.mode === "b" && config.limit === 9) throw new Error("x".repeat(300));
		if (config.mode === "b" && config.limit === 8) utils.fetch({url: "https://example.com"});
		if (config.mode === "b" && config.limit === 7) while (true) {}
	}`)
	require.NoError(t, err)

	assert.Contains(t, string(plugin.Meta.ConfigSchemaJSON()), `"properties":{"mode":`)
	assert.Contains(t, string(plugin.Meta.ConfigSchemaJSON()), `"visibleWhen":{"mode":["b"]}`)
	assert.Contains(t, string(plugin.Meta.ConfigSchemaJSON()), `"zh-CN":"乙"`)

	validated, err := plugin.ValidateConfig(json.RawMessage(`{"rules":["abc"]}`))
	require.NoError(t, err)
	assert.Equal(t, `{"limit":5,"mode":"a","rules":["abc"]}`, string(validated))

	// Invalid configs rejected by schema.
	for name, tc := range map[string]struct{ raw, want string }{
		"missing required":   {`{}`, "config.rules is required"},
		"pattern mismatch":   {`{"rules":["ABC"]}`, "config.rules[0] does not match the required pattern"},
		"uniqueItems":        {`{"rules":["a","a"]}`, "config.rules[1] repeats an earlier item"},
		"maxItems":           {`{"rules":["a","b","c"]}`, "config.rules must not have more than 2 items"},
		"integer non-int":    {`{"rules":[],"limit":1.5}`, "config.limit must be an integer"},
		"minimum":            {`{"rules":[],"limit":0}`, "config.limit must be at least 1"},
		"maximum":            {`{"rules":[],"limit":11}`, "config.limit must not exceed 10"},
		"enum":               {`{"rules":[],"mode":"c"}`, "config.mode must be one of the listed values"},
		"invalid url":        {`{"rules":[],"endpoint":"ftp://example.com"}`, "must be an absolute http or https URL"},
		"unknown property":   {`{"rules":[],"bad":1}`, `unknown property "bad"`},
		"not a json object":  {`[]`, "config must be a JSON object"},
		"invalid json":       {`{`, "config must be a JSON object"},
	} {
		t.Run(name, func(t *testing.T) {
			_, validateErr := plugin.ValidateConfig(json.RawMessage(tc.raw))
			require.ErrorContains(t, validateErr, tc.want)
		})
	}

	// validateConfig throw is truncated to 256 runes.
	_, err = plugin.ValidateConfig(json.RawMessage(`{"rules":[],"mode":"b","limit":9}`))
	require.Error(t, err)
	assert.Equal(t, 256, utf8.RuneCountInString(err.Error()))

	// validateConfig blocks utils.fetch.
	_, err = plugin.ValidateConfig(json.RawMessage(`{"rules":[],"mode":"b","limit":8}`))
	require.ErrorContains(t, err, "utils.fetch is not available in validateConfig")

	// validateConfig enforces timeout.
	_, err = plugin.ValidateConfig(json.RawMessage(`{"rules":[],"mode":"b","limit":7}`))
	require.ErrorContains(t, err, "validateConfig timed out")

	// Schema rejects depth > 4.
	_, err = compile(`{type: "object", properties: {
		a: {type: "array", title: "A", items: {type: "object", title: "B", properties: {
			c: {type: "array", title: "C", items: {type: "array", title: "D", items: {type: "string", title: "E"}}}
		}}}
	}}`, "")
	require.ErrorContains(t, err, "nests deeper than 4 levels")

	// Plugin without configSchema only accepts empty object.
	plain, err := CompilePlugin(`export const meta = {
		apiVersion: 1, key: "plain-rp", name: "Plain", version: "1.0.0", author: {name: "Test"}
	};
	export function egress() { return {action: "continue"}; }`, Options{})
	require.NoError(t, err)
	out, err := plain.ValidateConfig(nil)
	require.NoError(t, err)
	assert.Equal(t, "{}", string(out))
	_, err = plain.ValidateConfig(json.RawMessage(`{"a":1}`))
	require.ErrorContains(t, err, "takes no config")
}

func TestCallTransformPreservesOrderAndValidatesResults(t *testing.T) {
	source := `export const meta = {
		apiVersion: 1, key: "order-test", name: "Order Test", version: "1.0.0", author: {name: "Test"}
	};
	export function outbound(ctx, req) {
		if (req.body.mode === "order") {
			const keys = Object.keys(req.body).join(",");
			return {
				action: "continue",
				effects: [{type: "json.patch", ops: [{op: "replace", path: "/out", value: {z: 1, a: 2, keys}}]}],
				notice: {en: "Reordered", zh: "已处理"},
			};
		}
		if (req.body.mode === "bad_action") return {action: "allow"};
		if (req.body.mode === "extra_field") return {action: "continue", unexpected: true};
		if (req.body.mode === "bad_code") return {action: "reject", code: "BAD CODE!"};
		if (req.body.mode === "long_msg") return {action: "reject", code: "ok", message: "m".repeat(257)};
		if (req.body.mode === "too_many_findings") {
			const findings = [];
			for (let i = 0; i < 65; i++) findings.push({rule: "r", count: 1});
			return {action: "continue", findings};
		}
		if (req.body.mode === "fetch") {
			utils.fetch({url: "https://example.com"});
			return {action: "continue"};
		}
		if (req.body.mode === "ctx_check") {
			const present = ["group", "user", "token", "channel", "upstreamModel"].filter((k) => k in ctx).join(",");
			return {action: "reject", code: "ctx.ok", message: present};
		}
		return {action: "continue"};
	}
	export function egress(ctx, req) {
		utils.fetch({url: "https://example.com"});
		return {action: "continue"};
	}`

	plugin, err := CompilePlugin(source, Options{})
	require.NoError(t, err)

	// Preserves JSON key order on req.body and result.Effects.
	res, err := plugin.CallTransform(context.Background(), TransformContext{
		Stage: "outbound", Format: "openai", Path: "/v1/chat/completions", Model: "gpt-4o",
	}, TransformRequest{
		Body: json.RawMessage(`{"zebra":1,"mode":"order","alpha":2}`),
	})
	require.NoError(t, err)
	assert.Equal(t, "continue", res.Action)
	assert.Equal(t, LocalizedText{"en": "Reordered", "zh": "已处理"}, res.Notice)
	assert.Equal(t, `[{"type":"json.patch","ops":[{"op":"replace","path":"/out","value":{"z":1,"a":2,"keys":"zebra,mode,alpha"}}]}]`, string(res.Effects))

	// Strict TransformResult validation.
	for name, tc := range map[string]struct{ mode, want string }{
		"bad action":        {"bad_action", `action must be "continue" or "reject"`},
		"extra member":      {"extra_field", `unknown member "unexpected"`},
		"bad reject code":   {"bad_code", "code must match"},
		"message too long":  {"long_msg", "message must be a string of at most 256 characters"},
		"too many findings": {"too_many_findings", "findings must not exceed 64 entries"},
	} {
		t.Run(name, func(t *testing.T) {
			_, callErr := plugin.CallTransform(context.Background(), TransformContext{Stage: "outbound"}, TransformRequest{
				Body: json.RawMessage(fmt.Sprintf(`{"mode":%q}`, tc.mode)),
			})
			var tErr *TransformError
			require.ErrorAs(t, callErr, &tErr)
			assert.Equal(t, TransformErrorResult, tErr.Class)
			assert.Contains(t, tErr.Error(), tc.want)
		})
	}

	// utils.fetch is blocked in outbound (and request) EVEN when caller ctx carries a Fetcher,
	// while egress (and ingress) are allowed to invoke the injected Fetcher.
	egressFetches := 0
	fetcherCtx := WithFetcher(context.Background(), func(_ context.Context, req FetchRequest) (FetchResponse, error) {
		if req.Hook == "outbound" {
			t.Fatal("fetcher must never be invoked by outbound hook")
		}
		egressFetches++
		return FetchResponse{Status: http.StatusOK, Body: []byte(`{"ok":true}`)}, nil
	})
	t.Run("fetch blocked in outbound", func(t *testing.T) {
		_, callErr := plugin.CallTransform(fetcherCtx, TransformContext{Stage: "outbound"}, TransformRequest{
			Body: json.RawMessage(`{"mode":"fetch"}`),
		})
		var tErr *TransformError
		require.ErrorAs(t, callErr, &tErr)
		assert.Equal(t, TransformErrorThrow, tErr.Class)
		assert.Contains(t, tErr.Thrown, "utils.fetch is not available in outbound")
	})
	t.Run("fetch allowed in egress when fetcher is injected", func(t *testing.T) {
		res, callErr := plugin.CallTransform(fetcherCtx, TransformContext{Stage: "egress"}, TransformRequest{
			Body: json.RawMessage(`{}`),
		})
		require.NoError(t, callErr)
		assert.Equal(t, "continue", res.Action)
		assert.Equal(t, 1, egressFetches)
	})
	t.Run("fetch blocked in egress when no fetcher is injected", func(t *testing.T) {
		_, callErr := plugin.CallTransform(context.Background(), TransformContext{Stage: "egress"}, TransformRequest{
			Body: json.RawMessage(`{}`),
		})
		var tErr *TransformError
		require.ErrorAs(t, callErr, &tErr)
		assert.Equal(t, TransformErrorThrow, tErr.Class)
		assert.Contains(t, tErr.Thrown, "utils.fetch is not available in egress")
	})

	// Context optional fields only present when populated.
	res, err = plugin.CallTransform(context.Background(), TransformContext{
		Stage:         "outbound",
		Group:         "vip",
		UpstreamModel: "gpt-4o-2024",
		Channel:       &TransformChannel{ID: 3, Type: 1},
		User:          TransformUser{ID: 7, Username: "alice"},
		Token:         &TransformToken{ID: 9, Name: "tok"},
	}, TransformRequest{Body: json.RawMessage(`{"mode":"ctx_check"}`)})
	require.NoError(t, err)
	assert.Equal(t, "group,user,token,channel,upstreamModel", res.Message)
}

func TestCallTransformMemoryLimitAndTimeout(t *testing.T) {
	source := `export const meta = {
		apiVersion: 1, key: "limits-rp", name: "Limits", version: "1.0.0", author: {name: "Test"}
	};
	export function outbound(ctx, req) {
		if (req.body.action === "oom") {
			const chunks = [];
			const block = "a".repeat(65536);
			for (let i = 0; i < 1000; i++) {
				chunks.push(block + i);
			}
			return {action: "continue"};
		}
		if (req.body.action === "small") {
			const chunks = [];
			const block = "b".repeat(16384);
			for (let i = 0; i < 8; i++) {
				chunks.push(block + i);
			}
			return {action: "continue"};
		}
		if (req.body.action === "spin") {
			while (true) {}
		}
		return {action: "continue"};
	}`

	plugin, err := CompilePlugin(source, Options{
		Timeout:     80 * time.Millisecond,
		MemoryLimit: 2 << 20, // 2 MiB
	})
	require.NoError(t, err)

	// Repeated small allocations succeed because ResetAllocation resets budget between calls.
	for range 30 {
		res, callErr := plugin.CallTransform(context.Background(), TransformContext{Stage: "outbound"}, TransformRequest{
			Body: json.RawMessage(`{"action":"small"}`),
		})
		require.NoError(t, callErr)
		assert.Equal(t, "continue", res.Action)
	}

	// Oversized allocation triggers MemoryLimit and classifies as "memory".
	_, err = plugin.CallTransform(context.Background(), TransformContext{Stage: "outbound"}, TransformRequest{
		Body: json.RawMessage(`{"action":"oom"}`),
	})
	var memErr *TransformError
	require.ErrorAs(t, err, &memErr)
	assert.Equal(t, TransformErrorMemory, memErr.Class)
	assert.True(t, errors.Is(err, moejs.ErrMemoryLimit))
	assert.True(t, errors.Is(err, ErrMemoryLimit))

	// Infinite loop triggers timeout and classifies as "timeout".
	_, err = plugin.CallTransform(context.Background(), TransformContext{Stage: "outbound"}, TransformRequest{
		Body: json.RawMessage(`{"action":"spin"}`),
	})
	var timeoutErr *TransformError
	require.ErrorAs(t, err, &timeoutErr)
	assert.Equal(t, TransformErrorTimeout, timeoutErr.Class)
	assert.True(t, errors.Is(err, ErrCallTimeout))

	// Canceled context classifies as "canceled".
	canceledCtx, cancel := context.WithCancel(context.Background())
	cancel()
	_, err = plugin.CallTransform(canceledCtx, TransformContext{Stage: "outbound"}, TransformRequest{
		Body: json.RawMessage(`{}`),
	})
	var cancelErr *TransformError
	require.ErrorAs(t, err, &cancelErr)
	assert.Equal(t, TransformErrorCanceled, cancelErr.Class)

	// PLUGIN_MEMORY_LIMIT_MB env var configures default memory limit when Options.MemoryLimit is 0.
	t.Setenv("PLUGIN_MEMORY_LIMIT_MB", "2")
	envPlugin, err := CompilePlugin(source, Options{})
	require.NoError(t, err)
	_, err = envPlugin.CallTransform(context.Background(), TransformContext{Stage: "outbound"}, TransformRequest{
		Body: json.RawMessage(`{"action":"oom"}`),
	})
	var envMemErr *TransformError
	require.ErrorAs(t, err, &envMemErr)
	assert.Equal(t, TransformErrorMemory, envMemErr.Class)
}

func TestRegistryGetIgnoringMasterSwitchAndTaskRoutingIsolation(t *testing.T) {
	registry := NewRegistry()

	// Register a task plugin and a pure request-processing plugin.
	_, err := registry.RegisterFactory(routingTestPluginSource(
		"task-driver",
		55,
		`["task-model"]`,
		`routes: [{method: "POST", path: "/vendor/task", type: "submit", action: "gen", decode: "dec", render: "ren"}],`,
		`export const native = { dec(ctx){return {};}, ren(ctx, task){return task;} };`,
	), Options{})
	require.NoError(t, err)

	rpSource := loadHistoryGuardSource(t)
	rpPlugin, err := registry.Register(rpSource, Options{})
	require.NoError(t, err)
	assert.False(t, rpPlugin.Meta.HasTaskPart())
	assert.True(t, rpPlugin.Meta.HasTransformPart())

	// Also register a factory pure request-processing plugin with models declared to confirm
	// it is NEVER indexed in task model routing.
	factoryRP := `export const meta = {
		apiVersion: 1,
		key: "factory-rp",
		name: "Factory RP",
		version: "1.0.0",
		author: {name: "Test"},
		models: ["rp-only-model"],
	};
	export function outbound() { return {action: "continue"}; }`
	_, err = registry.RegisterFactory(factoryRP, Options{})
	require.NoError(t, err)

	// Task routing indexes ONLY task plugins.
	gen := registry.Generation()
	_, ok := gen.GetByModel("task-model")
	assert.True(t, ok)
	_, ok = gen.GetByModel("rp-only-model")
	assert.False(t, ok, "pure request-processing plugin must not be indexed in task model routing")
	assert.Empty(t, gen.PluginsByModel("rp-only-model"))
	_, ok = gen.CanonicalModel("rp-only-model")
	assert.False(t, ok)

	// Master switch OFF: Get hides all plugins, GetIgnoringMasterSwitch still finds enabled ones.
	registry.SetEnabled(false)
	_, ok = registry.Get("task-driver")
	assert.False(t, ok)
	_, ok = registry.Get("liyw0205_history_guard")
	assert.False(t, ok)
	_, ok = registry.Get("factory-rp")
	assert.False(t, ok)

	gotRP, ok := registry.GetIgnoringMasterSwitch("liyw0205_history_guard")
	require.True(t, ok)
	assert.Equal(t, "0.2.0", gotRP.Meta.Version)
	assert.False(t, gotRP.Meta.HasTaskPart())

	gotFactoryRP, ok := registry.GetIgnoringMasterSwitch("factory-rp")
	require.True(t, ok)
	assert.Equal(t, "factory-rp", gotFactoryRP.Meta.Key)

	// Individually disabling a factory plugin still hides it from GetIgnoringMasterSwitch.
	registry.SetDisabledFactoryKeys([]string{"factory-rp"})
	_, ok = registry.GetIgnoringMasterSwitch("factory-rp")
	assert.False(t, ok)
	_, ok = registry.GetIgnoringMasterSwitch("liyw0205_history_guard")
	assert.True(t, ok)

	// Unregistering an override removes it from GetIgnoringMasterSwitch too.
	require.NoError(t, registry.Unregister("liyw0205_history_guard"))
	_, ok = registry.GetIgnoringMasterSwitch("liyw0205_history_guard")
	assert.False(t, ok)

	// Re-enabling master switch clears switchedOff and restores enabled plugins.
	registry.SetDisabledFactoryKeys(nil)
	registry.SetEnabled(true)
	_, ok = registry.Get("factory-rp")
	assert.True(t, ok)
	_, ok = registry.GetIgnoringMasterSwitch("factory-rp")
	assert.True(t, ok)
}

type stubMediaSource struct {
	attachments []Attachment
	media       map[string]MediaInfo
	texts       map[string]MediaText
	onMediaText func(ctx context.Context, ref string, maxChars int) (MediaText, bool)
	fetchBody   func(body string) (io.Reader, int64, error)
}

func (s *stubMediaSource) Attachments() []Attachment {
	return s.attachments
}

func (s *stubMediaSource) Media(ref string) (MediaInfo, bool) {
	info, ok := s.media[ref]
	return info, ok
}

func (s *stubMediaSource) MediaText(ctx context.Context, ref string, maxChars int) (MediaText, bool) {
	if s.onMediaText != nil {
		return s.onMediaText(ctx, ref, maxChars)
	}
	text, ok := s.texts[ref]
	return text, ok
}

func (s *stubMediaSource) FetchBody(body string) (io.Reader, int64, error) {
	if s.fetchBody != nil {
		return s.fetchBody(body)
	}
	return nil, 0, nil
}

func TestMediaUtilitiesAndOffSlotExecution(t *testing.T) {
	source := `export const meta = {
		apiVersion: 1, key: "media-test", name: "Media Test", version: "1.0.0", author: {name: "Test"}
	};
	export function ingress(ctx, req) {
		if (req.body.mode === "bad_opts") {
			utils.mediaText("[media:0]", "not-an-object");
		}
		if (req.body.mode === "bad_max") {
			utils.mediaText("[media:0]", {maxChars: req.body.maxChars});
		}
		if (req.body.mode === "fetch_media") {
			const resp = utils.fetch({url: "https://mod.example/check", method: "POST", body: JSON.stringify({image: "[media:0]"})});
			return {action: "continue", effects: [resp.body]};
		}
		return {
			action: "continue",
			effects: [{
				attachments: utils.attachments(),
				img: utils.media("[media:0]"),
				missing: utils.media("[media:99]"),
				doc: utils.mediaText("[media:1]", {maxChars: 100}),
				unchecked: utils.mediaText("[media:2]"),
				missingText: utils.mediaText("[media:99]")
			}]
		};
	}
	export function reply(ctx, req) {
		if (utils.attachments().length !== 0) throw new Error("reply saw attachments");
		if (utils.media("[media:0]") !== null) throw new Error("reply saw media");
		if (utils.mediaText("[media:0]") !== null) throw new Error("reply saw mediaText");
		return {action: "pass"};
	}
	export function report(ctx, record) {
		if (utils.attachments().length !== 0) throw new Error("report saw attachments");
		if (utils.media("[media:0]") !== null) throw new Error("report saw media");
	}`

	plugin, err := CompilePlugin(source, Options{Timeout: 30 * time.Millisecond, Concurrency: 1})
	require.NoError(t, err)

	var seenMaxChars int
	mediaSource := &stubMediaSource{
		attachments: []Attachment{
			{Ref: "[media:0]", Kind: "image", Mime: "image/png", Size: 2048, Filename: "shot.png", Path: "/messages/0/content/1/image_url/url"},
			{Ref: "[media:1]", Kind: "document", Mime: "text/plain", Size: 64, Filename: "notes.txt", Path: "/messages/0/content/2/file/file_data", Rewritable: true},
			{Kind: "image", Mime: "", URL: "https://cdn.example/a.png", Path: "/messages/0/content/3/image_url/url"},
		},
		media: map[string]MediaInfo{
			"[media:0]": {Kind: "image", Mime: "image/png", Size: 2048, Filename: "shot.png", Width: 640, Height: 480},
		},
		onMediaText: func(_ context.Context, ref string, maxChars int) (MediaText, bool) {
			if ref == "[media:1]" {
				seenMaxChars = maxChars
				// Sleep longer than JS timeout (30ms) to prove offSlot pauses the watchdog.
				time.Sleep(80 * time.Millisecond)
				return MediaText{Text: "hello document", Truncated: true}, true
			}
			if ref == "[media:2]" {
				return MediaText{Unchecked: "encrypted_pdf"}, true
			}
			return MediaText{}, false
		},
		fetchBody: func(body string) (io.Reader, int64, error) {
			expanded := strings.ReplaceAll(body, "[media:0]", "data:image/png;base64,AAAA")
			return strings.NewReader(expanded), int64(len(expanded)), nil
		},
	}

	res, err := plugin.CallTransform(context.Background(), TransformContext{
		Stage: "ingress",
		Media: mediaSource,
	}, TransformRequest{Body: json.RawMessage(`{}`)})
	require.NoError(t, err)
	assert.Equal(t, 100, seenMaxChars)
	assert.JSONEq(t, `[{
		"attachments": [
			{"ref":"[media:0]","kind":"image","mime":"image/png","size":2048,"filename":"shot.png","path":"/messages/0/content/1/image_url/url"},
			{"ref":"[media:1]","kind":"document","mime":"text/plain","size":64,"filename":"notes.txt","path":"/messages/0/content/2/file/file_data","rewritable":true},
			{"kind":"image","mime":"","url":"https://cdn.example/a.png","path":"/messages/0/content/3/image_url/url"}
		],
		"img": {"kind":"image","mime":"image/png","size":2048,"filename":"shot.png","width":640,"height":480},
		"missing": null,
		"doc": {"text":"hello document","truncated":true},
		"unchecked": {"unchecked":"encrypted_pdf"},
		"missingText": null
	}]`, string(res.Effects))

	// Invalid mediaText options throw TypeError / RangeError.
	for name, body := range map[string]string{
		"non-object options": `{"mode":"bad_opts"}`,
		"zero maxChars":      `{"mode":"bad_max","maxChars":0}`,
		"oversized maxChars": fmt.Sprintf(`{"mode":"bad_max","maxChars":%d}`, MaxMediaTextChars+1),
		"float maxChars":     `{"mode":"bad_max","maxChars":1.5}`,
	} {
		t.Run(name, func(t *testing.T) {
			_, callErr := plugin.CallTransform(context.Background(), TransformContext{Stage: "ingress", Media: mediaSource}, TransformRequest{Body: json.RawMessage(body)})
			var tErr *TransformError
			require.ErrorAs(t, callErr, &tErr)
			assert.Equal(t, TransformErrorThrow, tErr.Class)
		})
	}

	// utils.fetch POST expands [media:N] via MediaSource.FetchBody.
	var streamed string
	var streamedSize int64
	fetchCtx := WithFetcher(context.Background(), func(_ context.Context, req FetchRequest) (FetchResponse, error) {
		require.NotNil(t, req.BodyStream)
		data, readErr := io.ReadAll(req.BodyStream)
		require.NoError(t, readErr)
		streamed = string(data)
		streamedSize = req.BodySize
		return FetchResponse{Status: http.StatusOK, Body: []byte(`{"checked":true}`)}, nil
	})
	res, err = plugin.CallTransform(fetchCtx, TransformContext{Stage: "ingress", Media: mediaSource}, TransformRequest{
		Body: json.RawMessage(`{"mode":"fetch_media"}`),
	})
	require.NoError(t, err)
	assert.Equal(t, `{"image":"data:image/png;base64,AAAA"}`, streamed)
	assert.Equal(t, int64(len(streamed)), streamedSize)
	assert.JSONEq(t, `[{"checked":true}]`, string(res.Effects))

	// Reply and report always strip MediaSource (even if caller accidentally populates it).
	replyRes, err := plugin.CallReply(context.Background(), TransformContext{Media: mediaSource}, ReplyRequest{
		Outputs: []ReplyOutput{{Index: 0, Text: "hi", Final: true}},
	})
	require.NoError(t, err)
	assert.Equal(t, "pass", replyRes.Action)

	require.NoError(t, plugin.CallReport(context.Background(), TransformContext{Media: mediaSource}, json.RawMessage(`{}`)))

	// MediaRefPattern matches [media:N] only.
	assert.True(t, MediaRefPattern.MatchString("[media:0]"))
	assert.Equal(t, []string{"[media:12]", "12"}, MediaRefPattern.FindStringSubmatch("[media:12]"))
	assert.False(t, MediaRefPattern.MatchString("prefix [media:0]"))
	assert.False(t, MediaRefPattern.MatchString("[media:abc]"))
}

func TestParamOverrideUtility(t *testing.T) {
	source := `export const meta = {
		apiVersion: 1, key: "param-override-test", name: "Param Override", version: "1.0.0", author: {name: "Test"}
	};
	export function ingress(ctx, req) {
		utils.paramOverride(req.body, {});
		return {action: "continue"};
	}
	export function outbound(ctx, req) {
		if (req.body.mode === "array_body") {
			utils.paramOverride([], {});
		}
		if (req.body.mode === "non_obj_override") {
			utils.paramOverride(req.body, "bad");
		}
		const out = utils.paramOverride(req.body, req.body.override || {});
		if (out.reject) {
			return {action: "reject", code: out.reject.code, message: out.reject.message};
		}
		return {action: "continue", effects: [out]};
	}
	export function egress(ctx, req) {
		utils.paramOverride(req.body, {});
		return {action: "continue"};
	}`

	plugin, err := CompilePlugin(source, Options{})
	require.NoError(t, err)

	// Unavailable when host has not registered a callback.
	SetParamOverrideFunc(nil)
	t.Cleanup(func() { SetParamOverrideFunc(nil) })

	_, err = plugin.CallTransform(context.Background(), TransformContext{Stage: "outbound"}, TransformRequest{Body: json.RawMessage(`{}`)})
	var tErr *TransformError
	require.ErrorAs(t, err, &tErr)
	assert.Equal(t, TransformErrorThrow, tErr.Class)
	assert.Contains(t, tErr.Thrown, "utils.paramOverride is not available on this host")

	// Register host callback.
	SetParamOverrideFunc(func(tctx TransformContext, body, override json.RawMessage) (json.RawMessage, error) {
		var ov map[string]any
		if unmarshalErr := common.Unmarshal(override, &ov); unmarshalErr != nil {
			return nil, unmarshalErr
		}
		if ov["fail"] == true {
			return json.RawMessage(`{"reject":{"code":"param.blocked","message":"denied by rule"}}`), nil
		}
		return json.RawMessage(`{"body":{"model":"` + tctx.Model + `","patched":true},"headers":{"X-Override":"1"}}`), nil
	})

	// Succeeds in outbound with {body, headers}.
	res, err := plugin.CallTransform(context.Background(), TransformContext{Stage: "outbound", Model: "gpt-4o"}, TransformRequest{
		Body: json.RawMessage(`{"temperature":0.5,"override":{"temperature":0}}`),
	})
	require.NoError(t, err)
	assert.Equal(t, "continue", res.Action)
	assert.JSONEq(t, `[{"body":{"model":"gpt-4o","patched":true},"headers":{"X-Override":"1"}}]`, string(res.Effects))

	// Supports {reject: {code, message}} response.
	res, err = plugin.CallTransform(context.Background(), TransformContext{Stage: "outbound", Model: "gpt-4o"}, TransformRequest{
		Body: json.RawMessage(`{"override":{"fail":true}}`),
	})
	require.NoError(t, err)
	assert.Equal(t, "reject", res.Action)
	assert.Equal(t, "param.blocked", res.Code)
	assert.Equal(t, "denied by rule", res.Message)

	// Rejects non-object / array arguments.
	for _, mode := range []string{"array_body", "non_obj_override"} {
		_, err = plugin.CallTransform(context.Background(), TransformContext{Stage: "outbound"}, TransformRequest{
			Body: json.RawMessage(fmt.Sprintf(`{"mode":%q}`, mode)),
		})
		require.ErrorAs(t, err, &tErr)
		assert.Equal(t, TransformErrorThrow, tErr.Class)
		assert.Contains(t, tErr.Thrown, "must be an object")
	}

	// Throws in non-outbound hooks.
	for _, stage := range []string{"ingress", "egress"} {
		_, err = plugin.CallTransform(context.Background(), TransformContext{Stage: stage}, TransformRequest{Body: json.RawMessage(`{}`)})
		require.ErrorAs(t, err, &tErr)
		assert.Equal(t, TransformErrorThrow, tErr.Class)
		assert.Contains(t, tErr.Thrown, "utils.paramOverride is not available in "+stage)
	}
}

func TestCallReplyAndCallReportContracts(t *testing.T) {
	source := `export const meta = {
		apiVersion: 1, key: "reply-report-test", name: "Reply Report", version: "1.0.0", author: {name: "Test"}
	};
	export function request(ctx, req) {
		utils.fetch({url: "https://mod.example/check"});
		return {action: "continue"};
	}
	export function reply(ctx, req) {
		const out = req.outputs[0];
		if (out.text === "fetch_post") {
			const r = utils.fetch({url: "https://mod.example/reply", method: "POST", body: JSON.stringify({text: out.text})});
			return {action: "continue", hold: r.body.hold, findings: [{rule: "fetched", count: 1}]};
		}
		if (out.text === "pass") return {action: "pass"};
		if (out.text === "stop") return {action: "stop", code: "policy.block", message: "blocked", notice: {en: "Stopped", zh: "已拦截"}};
		if (out.text === "bad_hold") return {action: "continue", hold: 8193};
		if (out.text === "bad_mask_range") return {action: "continue", mask: [{index: 0, start: 0, end: 99}]};
		if (out.text === "bad_mask_index") return {action: "continue", mask: [{index: 7, start: 0, end: 1}]};
		if (out.text === "bad_pass_extra") return {action: "pass", hold: 1};
		if (out.text === "emoji 😀 secret") {
			// "emoji " is 6 UTF-16 code units, "😀" is 2 UTF-16 code units (surrogate pair), " " is 1 -> "secret" is [9, 15).
			return {
				action: "continue",
				hold: 128,
				mask: [{index: 0, start: 9, end: 15, category: "pii"}],
				findings: [{rule: "redact", category: "pii", count: 1}]
			};
		}
		return {action: "continue"};
	}
	export function report(ctx, record) {
		if (record.send) {
			utils.fetch({url: "https://audit.example/events", method: "POST", body: JSON.stringify(record)});
		}
		return {ignored: true, circular_free: 123};
	}`

	plugin, err := CompilePlugin(source, Options{})
	require.NoError(t, err)

	// request stage always strips Fetcher.
	fetcherCalls := 0
	var lastFetch FetchRequest
	fetchCtx := WithFetcher(context.Background(), func(_ context.Context, req FetchRequest) (FetchResponse, error) {
		fetcherCalls++
		lastFetch = req
		return FetchResponse{Status: http.StatusOK, Body: []byte(`{"hold":42}`)}, nil
	})
	_, err = plugin.CallTransform(fetchCtx, TransformContext{Stage: "request"}, TransformRequest{Body: json.RawMessage(`{}`)})
	var tErr *TransformError
	require.ErrorAs(t, err, &tErr)
	assert.Equal(t, TransformErrorThrow, tErr.Class)
	assert.Contains(t, tErr.Thrown, "utils.fetch is not available in request")
	assert.Equal(t, 0, fetcherCalls)

	// CallReply supports UTF-16 surrogate pair mask coordinates and hold.
	res, err := plugin.CallReply(context.Background(), TransformContext{}, ReplyRequest{
		Stream:  true,
		Outputs: []ReplyOutput{{Index: 0, Text: "emoji 😀 secret", Offset: 0, Final: false}},
	})
	require.NoError(t, err)
	assert.Equal(t, "continue", res.Action)
	assert.Equal(t, 128, res.Hold)
	assert.Equal(t, []ReplyMask{{Index: 0, Start: 9, End: 15, Category: "pii"}}, res.Masks)
	assert.Equal(t, []TransformFinding{{Rule: "redact", Category: "pii", Count: 1}}, res.Findings)

	// CallReply supports pass and stop.
	res, err = plugin.CallReply(context.Background(), TransformContext{}, ReplyRequest{
		Outputs: []ReplyOutput{{Index: 0, Text: "pass", Final: true}},
	})
	require.NoError(t, err)
	assert.Equal(t, "pass", res.Action)

	res, err = plugin.CallReply(context.Background(), TransformContext{}, ReplyRequest{
		Outputs: []ReplyOutput{{Index: 0, Text: "stop", Final: true}},
	})
	require.NoError(t, err)
	assert.Equal(t, "stop", res.Action)
	assert.Equal(t, "policy.block", res.Code)
	assert.Equal(t, "blocked", res.Message)
	assert.Equal(t, LocalizedText{"en": "Stopped", "zh": "已拦截"}, res.Notice)

	// CallReply allows POST via injected Fetcher.
	res, err = plugin.CallReply(fetchCtx, TransformContext{}, ReplyRequest{
		Outputs: []ReplyOutput{{Index: 0, Text: "fetch_post", Final: true}},
	})
	require.NoError(t, err)
	assert.Equal(t, 42, res.Hold)
	assert.Equal(t, 1, fetcherCalls)
	assert.Equal(t, http.MethodPost, lastFetch.Method)
	assert.Equal(t, ReplyHook, lastFetch.Hook)

	// CallReply validates bounds strictly.
	for name, text := range map[string]string{
		"hold > 8192":     "bad_hold",
		"mask out of bounds": "bad_mask_range",
		"unknown output index": "bad_mask_index",
		"pass extra member": "bad_pass_extra",
	} {
		t.Run(name, func(t *testing.T) {
			_, callErr := plugin.CallReply(context.Background(), TransformContext{}, ReplyRequest{
				Outputs: []ReplyOutput{{Index: 0, Text: text, Final: true}},
			})
			require.ErrorAs(t, callErr, &tErr)
			assert.Equal(t, TransformErrorResult, tErr.Class)
		})
	}

	// CallReport allows POST via injected Fetcher and discards return value.
	err = plugin.CallReport(fetchCtx, TransformContext{}, json.RawMessage(`{"send":true,"id":"req_1"}`))
	require.NoError(t, err)
	assert.Equal(t, 2, fetcherCalls)
	assert.Equal(t, ReportHook, lastFetch.Hook)
	assert.Equal(t, http.MethodPost, lastFetch.Method)
}

func TestValidateServiceURLAndRequestPluginFetchURL(t *testing.T) {
	require.NoError(t, ValidateServiceURL("https://api.openai.com/v1/moderations", []string{"api.openai.com"}))
	require.NoError(t, ValidateServiceURL("https://api.openai.com:443/v1/moderations", []string{"api.openai.com"}))
	require.ErrorContains(t, ValidateServiceURL("https://other.example/v1", []string{"api.openai.com"}), "not allowed")
	require.ErrorContains(t, ValidateServiceURL("https://api.openai.com/v1", nil), "not allowed")

	// Production default (allowHTTP=false): strict HTTPS + allowlist + no userinfo/fragment.
	got, err := ValidateRequestPluginFetchURL("https://api.openai.com/v1/moderations", []string{"api.openai.com"}, false)
	require.NoError(t, err)
	assert.Equal(t, "https://api.openai.com/v1/moderations", got)

	_, err = ValidateRequestPluginFetchURL("http://api.openai.com/v1/moderations", []string{"api.openai.com"}, false)
	require.ErrorContains(t, err, "only https")

	_, err = ValidateRequestPluginFetchURL("file:///etc/passwd", []string{"localhost"}, false)
	require.ErrorContains(t, err, "only https")

	_, err = ValidateRequestPluginFetchURL("https://user:pass@api.openai.com/v1", []string{"api.openai.com"}, false)
	require.ErrorContains(t, err, "credentials")

	_, err = ValidateRequestPluginFetchURL("https://api.openai.com/v1#frag", []string{"api.openai.com"}, false)
	require.ErrorContains(t, err, "fragment")

	_, err = ValidateRequestPluginFetchURL("https://api.openai.com/v1", nil, false)
	require.ErrorContains(t, err, "not allowed")

	// Testing mode (allowHTTP=true) permits http:// on allowlisted host.
	got, err = ValidateRequestPluginFetchURL("http://127.0.0.1:8080/v1/check", []string{"127.0.0.1:8080"}, true)
	require.NoError(t, err)
	assert.Equal(t, "http://127.0.0.1:8080/v1/check", got)
}
