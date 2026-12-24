package requestplugin

import (
	"archive/zip"
	"bytes"
	"context"
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"fmt"
	"image"
	"image/color"
	"image/gif"
	"image/png"
	"io"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/MoeForge/moego/webp"
	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/constant"
	"github.com/QuantumNous/new-api/dto"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/jsplugin"
	"github.com/QuantumNous/new-api/pkg/requestpatch"
	relaycommon "github.com/QuantumNous/new-api/relay/common"
	relayconstant "github.com/QuantumNous/new-api/relay/constant"
	"github.com/QuantumNous/new-api/relay/helper"
	"github.com/QuantumNous/new-api/service"
	"github.com/QuantumNous/new-api/setting/request_plugin_setting"
	"github.com/QuantumNous/new-api/types"

	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"github.com/tidwall/gjson"
)

func installTestHTTPFetcher(t *testing.T, server *httptest.Server) {
	t.Helper()
	restore := SetFetcherFactoryForTesting(func(allowedHosts []string) jsplugin.Fetcher {
		return service.RequestPluginFetcher(
			allowedHosts,
			service.WithRequestPluginFetchAllowHTTPForTesting(),
			service.WithRequestPluginFetchClientForTesting(server.Client()),
		)
	})
	t.Cleanup(restore)
}

func makeTestPDF(text, trailer string) []byte {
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
	fmt.Fprintf(&buf, "trailer\n<< /Size %d /Root 1 0 R %s>>\nstartxref\n%d\n%%%%EOF\n", len(objects)+1, trailer, xref)
	return buf.Bytes()
}

func makeTestDOCX(t *testing.T, paragraphs ...string) []byte {
	t.Helper()
	var doc strings.Builder
	doc.WriteString(`<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>`)
	for _, p := range paragraphs {
		first, rest, _ := strings.Cut(p, "\t")
		doc.WriteString(`<w:p><w:r><w:t>` + first + `</w:t></w:r>`)
		if rest != "" {
			doc.WriteString(`<w:r><w:tab/><w:t>` + rest + `</w:t></w:r>`)
		}
		doc.WriteString(`</w:p>`)
	}
	doc.WriteString(`</w:body></w:document>`)
	var archive bytes.Buffer
	zw := zip.NewWriter(&archive)
	part, err := zw.Create("word/document.xml")
	require.NoError(t, err)
	_, err = part.Write([]byte(doc.String()))
	require.NoError(t, err)
	require.NoError(t, zw.Close())
	return archive.Bytes()
}

func makeDataURI(mime string, data []byte) string {
	return "data:" + mime + ";base64," + base64.StdEncoding.EncodeToString(data)
}

func TestDisableFetchAndControlledFetcherWiring(t *testing.T) {
	var hits atomic.Int32
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		hits.Add(1)
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"ok":true}`))
	}))
	defer server.Close()
	installTestHTTPFetcher(t, server)

	const fetchPluginSrc = `
export const meta = {
	apiVersion: 1,
	key: "rp_fetch_test",
	name: "Fetch Test",
	version: "1.0.0",
	author: { name: "test" },
	configSchema: {
		type: "object",
		properties: {
			url: { type: "string", format: "url", title: "URL" }
		}
	}
};
export function ingress(ctx) {
	const resp = utils.fetch({ url: ctx.config.url, method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ stage: "ingress" }) });
	return { action: "continue", effects: [{ type: "json.patch", ops: [{ op: "add", path: "/fetch_status", value: resp.status }] }] };
}
export function egress(ctx) {
	utils.fetch({ url: ctx.config.url, method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ stage: "egress" }) });
	return { action: "continue" };
}
export function reply(ctx) {
	utils.fetch({ url: ctx.config.url, method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ stage: "reply" }) });
	return { action: "continue" };
}
`
	registerTestPlugin(t, "rp_fetch_test", fetchPluginSrc)
	cfg, err := common.Marshal(map[string]any{"url": server.URL + "/check"})
	require.NoError(t, err)

	// Allowed host via configSchema format:"url" succeeds when DisableFetch=false.
	setTestInstances(t, []request_plugin_setting.Instance{
		{ID: "rp_f1", Name: "F1", Plugin: "rp_fetch_test", Enabled: true, Global: true, DisableFetch: false, Config: cfg},
	})
	out := NewPlan().Run(context.Background(), Call{Stage: StageIngress, Format: "openai", Model: "gpt-4o", Body: []byte(`{"model":"gpt-4o"}`)})
	require.Nil(t, out.Failed)
	assert.Equal(t, int64(200), gjson.GetBytes(out.Body, "fetch_status").Int())
	assert.Equal(t, int32(1), hits.Load())

	// DisableFetch=true completely disables utils.fetch across ingress, egress, and reply.
	setTestInstances(t, []request_plugin_setting.Instance{
		{ID: "rp_f2", Name: "F2", Plugin: "rp_fetch_test", Enabled: true, Global: true, DisableFetch: true, Config: cfg},
	})
	for _, stage := range []string{StageIngress, StageEgress} {
		outDisabled := NewPlan().Run(context.Background(), Call{Stage: stage, Format: "openai", Model: "gpt-4o", Body: []byte(`{"model":"gpt-4o"}`)})
		require.NotNil(t, outDisabled.Failed, "stage=%s must fail when disable_fetch=true", stage)
	}
	replyPlan := NewPlan()
	check := newReplyCheck(context.Background(), replyPlan, replyPlan.scope(StageReply, "", "gpt-4o", 0, nil))
	check.whole(types.RelayFormatOpenAI, replyAnswer(types.RelayFormatOpenAI, "gpt-4o", "hello"))
	require.NotNil(t, check.stop)
	assert.True(t, check.stop.failed)
	assert.Equal(t, int32(1), hits.Load(), "disable_fetch=true must never make outbound HTTP requests")
}

func TestParamOverrideBridgeAndSafeContext(t *testing.T) {
	const src = `
export const meta = {
	apiVersion: 1,
	key: "rp_param_override_test",
	name: "Param Override Test",
	version: "1.0.0",
	author: { name: "test" }
};
export function outbound(ctx, req) {
	const override = ctx.config.override;
	const res = utils.paramOverride(req.body, override);
	if (res.reject) {
		return { action: "reject", code: res.reject.code, message: res.reject.message };
	}
	const effects = [];
	if (res.body && res.body.temperature !== undefined) {
		effects.push({ type: "json.patch", ops: [{ op: "add", path: "/temperature", value: res.body.temperature }] });
	}
	if (res.headers) {
		effects.push({ type: "header.patch", set: res.headers.set || {}, remove: res.headers.remove || [] });
	}
	return { action: "continue", effects };
}
`
	registerTestPlugin(t, "rp_param_override_test", src)

	// 1. Set param + set header conditioned on model and channel_type.
	cfg1, err := common.Marshal(map[string]any{
		"override": map[string]any{
			"operations": []map[string]any{
				{
					"path":  "temperature",
					"mode":  "set",
					"value": 0.25,
					"conditions": []map[string]any{
						{"path": "original_model", "mode": "full", "value": "gpt-4o"},
						{"path": "channel_type", "mode": "full", "value": 1},
					},
					"logic": "AND",
				},
				{
					"path":  "X-Routed-By",
					"mode":  "set_header",
					"value": "plugin-dsl",
				},
			},
		},
	})
	require.NoError(t, err)
	setTestInstances(t, []request_plugin_setting.Instance{
		{ID: "rp_po1", Name: "PO1", Plugin: "rp_param_override_test", Enabled: true, Global: true, Config: cfg1},
	})
	out := NewPlan().Run(context.Background(), Call{
		Stage:         StageOutbound,
		Format:        "openai",
		Path:          "/v1/chat/completions",
		Model:         "gpt-4o",
		UpstreamModel: "gpt-4o-upstream",
		Group:         "vip",
		Channel:       &jsplugin.TransformChannel{ID: 7, Type: 1},
		Body:          []byte(`{"model":"gpt-4o-upstream","messages":[]}`),
	})
	require.Nil(t, out.Failed)
	require.Nil(t, out.Rejected)
	assert.Equal(t, 0.25, gjson.GetBytes(out.Body, "temperature").Float())
	require.Len(t, out.Headers, 1)
	assert.Equal(t, "plugin-dsl", out.Headers[0].Set["x-routed-by"])

	// 2. return_error converts to {reject: {code, message}}.
	cfg2, err := common.Marshal(map[string]any{
		"override": map[string]any{
			"operations": []map[string]any{
				{
					"mode":  "return_error",
					"value": map[string]any{"code": "blocked.by.dsl", "message": "not allowed here"},
				},
			},
		},
	})
	require.NoError(t, err)
	setTestInstances(t, []request_plugin_setting.Instance{
		{ID: "rp_po2", Name: "PO2", Plugin: "rp_param_override_test", Enabled: true, Global: true, Config: cfg2},
	})
	outRej := NewPlan().Run(context.Background(), Call{
		Stage: StageOutbound, Format: "openai", Model: "gpt-4o", Body: []byte(`{"model":"gpt-4o"}`),
	})
	require.NotNil(t, outRej.Rejected)
	assert.Equal(t, "blocked.by.dsl", outRej.Rejected.Code)
	assert.Equal(t, "not allowed here", outRej.Rejected.Message)
}

func TestAttachmentsExtractMediaTextAndStreamingFetch(t *testing.T) {
	var receivedBody string
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		raw, _ := io.ReadAll(r.Body)
		receivedBody = string(raw)
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"results":[{"flagged":false}]}`))
	}))
	defer server.Close()
	installTestHTTPFetcher(t, server)

	const src = `
export const meta = {
	apiVersion: 1,
	key: "rp_att_test",
	name: "Attachments Test",
	version: "1.0.0",
	author: { name: "test" },
	configSchema: {
		type: "object",
		properties: {
			url: { type: "string", format: "url", title: "URL" }
		}
	}
};
export function ingress(ctx) {
	const c = ctx.config || {};
	const seen = {};
	if (c.list) seen.attachments = utils.attachments();
	if (c.media) seen.media = c.media.map((ref) => utils.media(ref));
	if (c.read) seen.texts = c.read.map((ref) => utils.mediaText(ref, c.maxChars ? { maxChars: c.maxChars } : undefined));
	if (c.send) {
		const resp = utils.fetch({ url: c.url, method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ input: c.send }) });
		seen.status = resp.status;
	}
	const effects = (c.rewrite || []).map((item) => ({ type: "media.text", media: item.media, text: item.text }));
	if (!c.quiet) {
		effects.push({ type: "json.patch", ops: [{ op: "add", path: "/seen", value: JSON.stringify(seen).split("[media:").join("<media:") }] });
	}
	return { action: "continue", effects };
}
`
	registerTestPlugin(t, "rp_att_test", src)

	pngURL, _ := makePNGDataURL(t, 4, 3)
	pdfBytes := makeTestPDF("Hello PDF", "")
	docxBytes := makeTestDOCX(t, "Hello\tDOCX", "Second")
	body := `{"model":"gpt-4o","messages":[{"role":"user","content":[
		{"type":"text","text":"hi"},
		{"type":"file","file":{"filename":"notes.txt","file_data":"` + makeDataURI("text/plain", []byte("call 555-1234")) + `"}},
		{"type":"document","source":{"type":"base64","media_type":"application/pdf","data":"` + base64.StdEncoding.EncodeToString(pdfBytes) + `"}},
		{"type":"file","file":{"filename":"report.docx","file_data":"` + makeDataURI(docxMime, docxBytes) + `"}},
		{"type":"image_url","image_url":{"url":"` + pngURL + `"}},
		{"type":"file","file":{"file_id":"file-abc","filename":"remote.pdf"}}
	]}]}`

	cfg, err := common.Marshal(map[string]any{
		"url":     server.URL + "/mod",
		"list":    true,
		"media":   []string{"[media:3]"},
		"read":    []string{"[media:0]", "[media:1]", "[media:2]", "[media:3]"},
		"send":    []string{"[media:3]"},
		"rewrite": []map[string]any{{"media": 0, "text": "call [redacted]"}, {"media": 1, "text": "cannot-rewrite-pdf"}},
	})
	require.NoError(t, err)
	setTestInstances(t, []request_plugin_setting.Instance{
		{ID: "rp_att", Name: "Att", Plugin: "rp_att_test", Enabled: true, Global: true, Config: cfg},
	})

	outcome := NewPlan().Run(context.Background(), Call{Stage: StageIngress, Format: "openai", Model: "gpt-4o", Body: []byte(body)})
	require.Nil(t, outcome.Failed)
	seen := gjson.Parse(gjson.GetBytes(outcome.Body, "seen").Str)
	assert.Equal(t, int64(4), seen.Get("media.0.width").Int())
	assert.Equal(t, int64(3), seen.Get("media.0.height").Int())
	assert.Equal(t, "call 555-1234", seen.Get("texts.0.text").Str)
	assert.Equal(t, "Hello PDF", seen.Get("texts.1.text").Str)
	assert.Equal(t, "Hello\tDOCX\nSecond", seen.Get("texts.2.text").Str)
	assert.Equal(t, "unsupported", seen.Get("texts.3.unchecked").Str)
	assert.Equal(t, int64(200), seen.Get("status").Int())
	// Streaming fetch expanded [media:3] to the real PNG data URL.
	assert.JSONEq(t, `{"input":["`+pngURL+`"]}`, receivedBody)
	// media.text rewrote notes.txt while leaving PDF intact.
	assert.Equal(t, makeDataURI("text/plain", []byte("call [redacted]")), gjson.GetBytes(outcome.Body, "messages.0.content.1.file.file_data").Str)
	assert.Equal(t, base64.StdEncoding.EncodeToString(pdfBytes), gjson.GetBytes(outcome.Body, "messages.0.content.2.source.data").Str)
	// Audit record never leaks filenames or file content, and marks PDF not_rewritable.
	require.Len(t, outcome.Record, 1)
	recJSON, err := common.Marshal(outcome.Record)
	require.NoError(t, err)
	for _, secret := range []string{"notes.txt", "remote.pdf", "555-1234", "Hello PDF"} {
		assert.NotContains(t, string(recJSON), secret)
	}
	assert.True(t, outcome.Record[0].Attachments[0].Rewritten)
	assert.Equal(t, uncheckedNotRewritable, outcome.Record[0].Attachments[1].Reason)
}

func TestMediaReencodeAutoJPEGWebPAnimatedGIFAndVP8X(t *testing.T) {
	// 1. Build a high-entropy opaque 200x200 PNG (~120 KiB) so both JPEG and
	//    64x64 lossless WebP are strictly smaller than the original PNG.
	opaqueImg := image.NewRGBA(image.Rect(0, 0, 200, 200))
	var state uint32 = 0x12345678
	for y := 0; y < 200; y++ {
		for x := 0; x < 200; x++ {
			state = state*1664525 + 1013904223
			r := uint8(state >> 24)
			state = state*1664525 + 1013904223
			g := uint8(state >> 24)
			state = state*1664525 + 1013904223
			b := uint8(state >> 24)
			opaqueImg.Set(x, y, color.RGBA{R: r, G: g, B: b, A: 255})
		}
	}
	var pngBuf bytes.Buffer
	require.NoError(t, png.Encode(&pngBuf, opaqueImg))
	pngDataURL := makeDataURI("image/png", pngBuf.Bytes())

	const reencodeSrc = `
export const meta = { apiVersion: 1, key: "rp_img_reencode", name: "Img Reencode", version: "1.0.0", author: { name: "test" } };
export function outbound(ctx, req) {
	if (!req.media || req.media.length === 0) return { action: "continue" };
	if (req.media[0].width !== 200 || req.media[0].height !== 200) {
		throw new Error("missing dimensions on req.media");
	}
	return {
		action: "continue",
		effects: [{ type: "media.reencode", media: 0, format: ctx.config.format || "auto", quality: ctx.config.quality, maxSide: ctx.config.maxSide }]
	};
}
`
	registerTestPlugin(t, "rp_img_reencode", reencodeSrc)

	body := `{"model":"gpt-4o","messages":[{"role":"user","content":[{"type":"image_url","image_url":{"url":"` + pngDataURL + `"}}]}]}`
	setTestInstances(t, []request_plugin_setting.Instance{
		{ID: "rp_re1", Name: "Re1", Plugin: "rp_img_reencode", Enabled: true, Global: true, Config: json.RawMessage(`{"format":"auto","quality":75,"maxSide":100}`)},
	})
	out := NewPlan().Run(context.Background(), Call{Stage: StageOutbound, Format: "openai", Model: "gpt-4o", Body: []byte(body)})
	require.Nil(t, out.Failed)
	newURL := gjson.GetBytes(out.Body, "messages.0.content.0.image_url.url").Str
	assert.True(t, strings.HasPrefix(newURL, "data:image/jpeg;base64,"))
	require.Len(t, out.Record, 1)
	require.Len(t, out.Record[0].Media, 1)
	assert.Equal(t, "image/png", out.Record[0].Media[0].From.Mime)
	assert.Equal(t, "image/jpeg", out.Record[0].Media[0].To.Mime)
	assert.Less(t, out.Record[0].Media[0].To.Bytes, out.Record[0].Media[0].From.Bytes)
	assert.False(t, out.Record[0].Media[0].Lossless)

	// 2. Pure-Go lossless WebP via moego/webp with maxSide scaling.
	setTestInstances(t, []request_plugin_setting.Instance{
		{ID: "rp_re2", Name: "Re2", Plugin: "rp_img_reencode", Enabled: true, Global: true, Config: json.RawMessage(`{"format":"webp","maxSide":64}`)},
	})
	outWebP := NewPlan().Run(context.Background(), Call{Stage: StageOutbound, Format: "openai", Model: "gpt-4o", Body: []byte(body)})
	require.Nil(t, outWebP.Failed)
	webpURL := gjson.GetBytes(outWebP.Body, "messages.0.content.0.image_url.url").Str
	assert.True(t, strings.HasPrefix(webpURL, "data:image/webp;base64,"))
	require.Len(t, outWebP.Record, 1)
	require.Len(t, outWebP.Record[0].Media, 1)
	assert.True(t, outWebP.Record[0].Media[0].Lossless)

	// 3. Animated GIF is skipped cleanly without error.
	var animBuf bytes.Buffer
	pal := color.Palette{color.Black, color.White}
	require.NoError(t, gif.EncodeAll(&animBuf, &gif.GIF{
		Image: []*image.Paletted{image.NewPaletted(image.Rect(0, 0, 8, 8), pal), image.NewPaletted(image.Rect(0, 0, 8, 8), pal)},
		Delay: []int{10, 10},
	}))
	ops, ch, err := reencodeMedia(context.Background(), inlineMedia{path: "/img", mime: "image/gif", data: base64.StdEncoding.EncodeToString(animBuf.Bytes())}, requestpatch.Effect{Type: requestpatch.EffectMediaReencode, Format: "png"})
	require.NoError(t, err)
	assert.Nil(t, ops)
	assert.Nil(t, ch)

	// 4. Forged WebP VP8X canvas/frame size mismatch is rejected.
	var webpEncoded bytes.Buffer
	require.NoError(t, webp.Encode(&webpEncoded, image.NewGray(image.Rect(0, 0, 64, 64))))
	vp8x := []byte("VP8X\x0a\x00\x00\x00\x00\x00\x00\x00")
	vp8x = append(vp8x, 0, 0, 0, 0, 0, 0) // forged 1x1 canvas
	chunks := append(append([]byte("WEBP"), vp8x...), webpEncoded.Bytes()[12:]...)
	forged := append(binary.LittleEndian.AppendUint32([]byte("RIFF"), uint32(len(chunks))), chunks...)
	_, _, err = reencodeMedia(context.Background(), inlineMedia{path: "/image", mime: "image/webp", data: base64.StdEncoding.EncodeToString(forged)}, requestpatch.Effect{Type: requestpatch.EffectMediaReencode, Format: "png"})
	assert.EqualError(t, err, "media /image cannot be decoded")
}

func TestIngressFormMultipartLateIngressAndRetryPreservation(t *testing.T) {
	const ingressSrc = `
export const meta = { apiVersion: 1, key: "rp_ingress_mod", name: "Ingress Mod", version: "1.0.0", author: { name: "test" } };
export function ingress(ctx, req) {
	if (req.form) {
		return {
			action: "continue",
			effects: [{ type: "json.patch", ops: [{ op: "replace", path: "/prompt", value: "redacted prompt" }] }]
		};
	}
	if (ctx.config.mutateModel) {
		return {
			action: "continue",
			effects: [{ type: "json.patch", ops: [{ op: "replace", path: "/model", value: "other-model" }] }]
		};
	}
	const tag = ctx.config.tag || "global";
	const list = Array.isArray(req.body.tags) ? [...req.body.tags, tag] : [tag];
	return {
		action: "continue",
		effects: [{ type: "json.patch", ops: [{ op: "add", path: "/tags", value: list }] }]
	};
}
`
	registerTestPlugin(t, "rp_ingress_mod", ingressSrc)

	// 1. Multipart form body: text field patched, binary file preserved byte-for-byte.
	var rawForm bytes.Buffer
	mw := multipart.NewWriter(&rawForm)
	require.NoError(t, mw.WriteField("model", "gpt-image-1"))
	require.NoError(t, mw.WriteField("prompt", "secret prompt"))
	part, err := mw.CreateFormFile("image", "pic.bin")
	require.NoError(t, err)
	binContent := []byte{0x89, 0x50, 0x4E, 0x47, 0x00, 0x01, 0x02}
	_, err = part.Write(binContent)
	require.NoError(t, err)
	require.NoError(t, mw.Close())

	setTestInstances(t, []request_plugin_setting.Instance{
		{ID: "rp_form", Name: "Form", Plugin: "rp_ingress_mod", Enabled: true, Global: true, Config: json.RawMessage(`{}`)},
	})
	cForm := newTestGinContext(http.MethodPost, "/v1/images/edits", rawForm.Bytes(), mw.FormDataContentType())
	common.SetContextKey(cForm, constant.ContextKeyOriginalModel, "gpt-image-1")
	_, _, apiErr := Ingress(cForm, types.RelayFormatOpenAIImage)
	require.Nil(t, apiErr)
	storage, err := common.GetBodyStorage(cForm)
	require.NoError(t, err)
	rebuilt, err := storage.Bytes()
	require.NoError(t, err)
	assert.Contains(t, string(rebuilt), "redacted prompt")
	assert.NotContains(t, string(rebuilt), "secret prompt")
	assert.True(t, bytes.Contains(rebuilt, binContent), "binary file part must be preserved byte-for-byte")

	// 2. Ingress guards model field against mutation.
	setTestInstances(t, []request_plugin_setting.Instance{
		{ID: "rp_guard", Name: "Guard", Plugin: "rp_ingress_mod", Enabled: true, Global: true, Config: json.RawMessage(`{"mutateModel":true}`)},
	})
	cGuard := newTestGinContext(http.MethodPost, "/v1/chat/completions", []byte(`{"model":"gpt-4o","stream":false}`), "application/json")
	common.SetContextKey(cGuard, constant.ContextKeyOriginalModel, "gpt-4o")
	_, _, apiErr = Ingress(cGuard, types.RelayFormatOpenAI)
	require.NotNil(t, apiErr)
	assert.Equal(t, http.StatusInternalServerError, apiErr.StatusCode)

	// 3. Global ingress runs at request ingress (once), channel-bound late ingress runs at Outbound,
	//    and RelayInfo.SetRequestPluginIngress preserves ingress records across InitChannelMeta retries.
	setTestInstances(t, []request_plugin_setting.Instance{
		{ID: "rp_glob", Name: "Glob", Plugin: "rp_ingress_mod", Enabled: true, Global: true, Config: json.RawMessage(`{"tag":"global"}`)},
		{ID: "rp_chan", Name: "Chan", Plugin: "rp_ingress_mod", Enabled: true, Global: false, Config: json.RawMessage(`{"tag":"channel_late"}`)},
	})
	c := newTestGinContext(http.MethodPost, "/v1/chat/completions", []byte(`{"model":"gpt-4o","messages":[]}`), "application/json")
	common.SetContextKey(c, constant.ContextKeyOriginalModel, "gpt-4o")
	steps, rec, apiErr := Ingress(c, types.RelayFormatOpenAI)
	require.Nil(t, apiErr)
	require.Len(t, steps, 1)
	require.Len(t, rec, 1)

	info := &relaycommon.RelayInfo{RelayFormat: types.RelayFormatOpenAI, OriginModelName: "gpt-4o"}
	info.SetRequestPluginIngress(steps, rec)
	common.SetContextKey(c, constant.ContextKeyChannelSetting, dto.ChannelSettings{RequestPlugins: []string{"rp_chan"}})
	info.InitChannelMeta(c)
	require.Len(t, info.RequestPluginRecord, 1, "InitChannelMeta must preserve ingress record")

	st, err := common.GetBodyStorage(c)
	require.NoError(t, err)
	afterIngress, err := st.Bytes()
	require.NoError(t, err)
	outBody, apiErr := Outbound(c, info, afterIngress)
	require.Nil(t, apiErr)
	var tags []string
	require.NoError(t, common.Unmarshal([]byte(gjson.GetBytes(outBody, "tags").Raw), &tags))
	assert.Equal(t, []string{"global", "channel_late"}, tags, "global ingress must not re-run; channel-bound late ingress must run once")
	require.Len(t, info.RequestPluginRecord, 2)

	// Retry resets attempt record while keeping ingress record intact.
	info.InitChannelMeta(c)
	require.Len(t, info.RequestPluginRecord, 1)
	assert.Equal(t, StageIngress, info.RequestPluginRecord[0].Stage)
}

func TestRequestStageAndReasoningSetAcrossAllFourFormats(t *testing.T) {
	const autoReasonSrc = `
export const meta = { apiVersion: 1, key: "rp_auto_reason_test", name: "Auto Reason", version: "1.0.0", author: { name: "test" } };
export function request(ctx, req) {
	const s = req.summary;
	if (!s || s.messageCount < 1) return { action: "continue" };
	const effort = s.toolCount > 0 ? "high" : (ctx.config.effort || "medium");
	return {
		action: "continue",
		effects: [{ type: "reasoning.set", effort, override: ctx.config.override === true }]
	};
}
`
	registerTestPlugin(t, "rp_auto_reason_test", autoReasonSrc)
	setTestInstances(t, []request_plugin_setting.Instance{
		{ID: "rp_ar", Name: "AR", Plugin: "rp_auto_reason_test", Enabled: true, Global: true, Config: json.RawMessage(`{"effort":"medium","override":false}`)},
	})

	// 1. OpenAI Chat (with tool -> "high").
	c1 := newTestGinContext(http.MethodPost, "/v1/chat/completions", nil, "application/json")
	Prepare(c1)
	oaiReq := &dto.GeneralOpenAIRequest{
		Model:    "gpt-5",
		Messages: []dto.Message{{Role: "user", Content: "solve this"}},
		Tools:    []dto.ToolCallRequest{{Type: "function"}},
	}
	info1 := &relaycommon.RelayInfo{RelayFormat: types.RelayFormatOpenAI, OriginModelName: "gpt-5", Request: oaiReq, ChannelMeta: &relaycommon.ChannelMeta{ChannelId: 1, ChannelType: 1}}
	require.Nil(t, Request(c1, info1, oaiReq))
	assert.Equal(t, "high", oaiReq.ReasoningEffort)
	assert.Equal(t, "high", info1.ReasoningEffort)
	require.Len(t, info1.RequestPluginRecord, 1)
	assert.Equal(t, "high", info1.RequestPluginRecord[0].ReasoningEffort)

	// 2. OpenAI Responses (client already set "low", override=false -> preserved).
	c2 := newTestGinContext(http.MethodPost, "/v1/responses", nil, "application/json")
	Prepare(c2)
	respReq := &dto.OpenAIResponsesRequest{
		Model:     "gpt-5",
		Input:     json.RawMessage(`"hello"`),
		Reasoning: &dto.Reasoning{Effort: "low"},
	}
	info2 := &relaycommon.RelayInfo{RelayFormat: types.RelayFormatOpenAIResponses, OriginModelName: "gpt-5", Request: respReq, ChannelMeta: &relaycommon.ChannelMeta{ChannelId: 1, ChannelType: 1}}
	require.Nil(t, Request(c2, info2, respReq))
	assert.Equal(t, "low", respReq.Reasoning.Effort)

	// 3. Claude (no effort -> adaptive + output_config.effort="medium").
	c3 := newTestGinContext(http.MethodPost, "/v1/messages", nil, "application/json")
	Prepare(c3)
	claudeReq := &dto.ClaudeRequest{
		Model:    "claude-opus-4-6",
		Messages: []dto.ClaudeMessage{{Role: "user", Content: "hi"}},
	}
	info3 := &relaycommon.RelayInfo{RelayFormat: types.RelayFormatClaude, OriginModelName: "claude-opus-4-6", Request: claudeReq, ChannelMeta: &relaycommon.ChannelMeta{ChannelId: 1, ChannelType: constant.ChannelTypeAnthropic}}
	require.Nil(t, Request(c3, info3, claudeReq))
	require.NotNil(t, claudeReq.Thinking)
	assert.Equal(t, "adaptive", claudeReq.Thinking.Type)
	assert.Equal(t, "medium", gjson.GetBytes(claudeReq.OutputConfig, "effort").Str)
	assert.Equal(t, "medium", info3.ReasoningEffort)

	// 4. Gemini (override=true + effort="none" -> thinkingBudget=0, includeThoughts=false).
	setTestInstances(t, []request_plugin_setting.Instance{
		{ID: "rp_ar_none", Name: "AR None", Plugin: "rp_auto_reason_test", Enabled: true, Global: true, Config: json.RawMessage(`{"effort":"none","override":true}`)},
	})
	c4 := newTestGinContext(http.MethodPost, "/v1beta/models/gemini-2.5-pro:generateContent", nil, "application/json")
	Prepare(c4)
	gemReq := &dto.GeminiChatRequest{
		Contents: []dto.GeminiChatContent{{Role: "user", Parts: []dto.GeminiPart{{Text: "hi"}}}},
		GenerationConfig: dto.GeminiChatGenerationConfig{
			ThinkingConfig: &dto.GeminiThinkingConfig{ThinkingLevel: "high"},
		},
	}
	info4 := &relaycommon.RelayInfo{RelayFormat: types.RelayFormatGemini, OriginModelName: "gemini-2.5-pro", Request: gemReq, ChannelMeta: &relaycommon.ChannelMeta{ChannelId: 1, ChannelType: constant.ChannelTypeGemini}}
	require.Nil(t, Request(c4, info4, gemReq))
	require.NotNil(t, gemReq.GenerationConfig.ThinkingConfig)
	assert.Empty(t, gemReq.GenerationConfig.ThinkingConfig.ThinkingLevel)
	require.NotNil(t, gemReq.GenerationConfig.ThinkingConfig.ThinkingBudget)
	assert.Equal(t, 0, *gemReq.GenerationConfig.ThinkingConfig.ThinkingBudget)
	assert.Equal(t, "none", info4.ReasoningEffort)
}

func TestReplyWholeStreamingMaskStopAndKeepAliveFlushCompat(t *testing.T) {
	const replyPluginSrc = `
export const meta = { apiVersion: 1, key: "rp_reply_test", name: "Reply Test", version: "1.0.0", author: { name: "test" } };
export function reply(ctx, res) {
	const mode = ctx.config.mode || "mask";
	if (mode === "pass") return { action: "pass" };
	const masks = [];
	for (const out of res.outputs) {
		if (mode === "stop" && out.text.includes("FORBIDDEN")) {
			return { action: "stop", code: "policy.blocked", message: "Blocked reply", findings: [{ rule: "blocked", category: "policy", count: 1 }] };
		}
		let pos = 0;
		while (true) {
			const idx = out.text.indexOf("SECRET", pos);
			if (idx < 0) break;
			masks.push({ index: out.index, start: idx, end: idx + 6, category: "pii" });
			pos = idx + 6;
		}
	}
	return { action: "continue", mask: masks, hold: res.stream ? 6 : 0 };
}
`
	registerTestPlugin(t, "rp_reply_test", replyPluginSrc)

	// 1. Non-streaming JSON buffering + UTF-16 masking (including emoji surrogate pair) + FlushWriter does NOT bypass buffer!
	setTestInstances(t, []request_plugin_setting.Instance{
		{ID: "rp_rep1", Name: "Rep1", Plugin: "rp_reply_test", Enabled: true, Global: true, Config: json.RawMessage(`{"mode":"mask"}`)},
	})
	rec := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(rec)
	c.Request = httptest.NewRequest(http.MethodPost, "/v1/chat/completions", nil)
	Prepare(c)
	info := &relaycommon.RelayInfo{RelayFormat: types.RelayFormatOpenAI, RelayMode: relayconstant.RelayModeChatCompletions, OriginModelName: "gpt-4o", ChannelMeta: &relaycommon.ChannelMeta{ChannelId: 1, ChannelType: 1}}
	finish := Reply(c, types.RelayFormatOpenAI, info)
	c.Writer.Header().Set("Content-Type", "application/json")
	// Partial write + FlushWriter must NOT flush prematurely to underlying recorder!
	_, err := c.Writer.Write([]byte(`{"id":"1","choices":[{"index":0,"message":{"role":"assistant","content":"hi 😀 SECRET `))
	require.NoError(t, err)
	require.NoError(t, helper.FlushWriter(c))
	assert.Empty(t, rec.Body.String(), "FlushWriter must NOT bypass replyWriter whole-response buffer")
	_, err = c.Writer.Write([]byte(`end"}}]}`))
	require.NoError(t, err)
	finish()
	assert.Equal(t, http.StatusOK, rec.Code)
	assert.Equal(t, "hi 😀 *** end", gjson.GetBytes(rec.Body.Bytes(), "choices.0.message.content").Str)
	require.Len(t, info.RequestPluginRecord, 1)
	assert.Equal(t, 1, info.RequestPluginRecord[0].Masked)

	// 2. Non-streaming stop -> HTTP 400 response_rejected.
	setTestInstances(t, []request_plugin_setting.Instance{
		{ID: "rp_rep2", Name: "Rep2", Plugin: "rp_reply_test", Enabled: true, Global: true, Config: json.RawMessage(`{"mode":"stop"}`)},
	})
	recStop := httptest.NewRecorder()
	cStop, _ := gin.CreateTestContext(recStop)
	cStop.Request = httptest.NewRequest(http.MethodPost, "/v1/chat/completions", nil)
	Prepare(cStop)
	infoStop := &relaycommon.RelayInfo{RelayFormat: types.RelayFormatOpenAI, RelayMode: relayconstant.RelayModeChatCompletions, OriginModelName: "gpt-4o", ChannelMeta: &relaycommon.ChannelMeta{ChannelId: 1, ChannelType: 1}}
	finishStop := Reply(cStop, types.RelayFormatOpenAI, infoStop)
	cStop.Writer.Header().Set("Content-Type", "application/json")
	_, _ = cStop.Writer.Write(replyAnswer(types.RelayFormatOpenAI, "gpt-4o", "contains FORBIDDEN text"))
	finishStop()
	assert.Equal(t, http.StatusBadRequest, recStop.Code)
	assert.Equal(t, string(types.ErrorCodeResponseRejected), gjson.GetBytes(recStop.Body.Bytes(), "error.code").Str)

	// 3. Streaming SSE: hold window catches split "SEC" + "RET" across chunks, rewrites Responses output_text.done,
	//    passes SSE comments through immediately, and StopStreamKeepAlive works through replyWriter!
	setTestInstances(t, []request_plugin_setting.Instance{
		{ID: "rp_rep3", Name: "Rep3", Plugin: "rp_reply_test", Enabled: true, Global: true, Config: json.RawMessage(`{"mode":"mask"}`)},
	})
	recSSE := httptest.NewRecorder()
	cSSE, _ := gin.CreateTestContext(recSSE)
	cSSE.Request = httptest.NewRequest(http.MethodPost, "/v1/responses", nil)
	stopKA := helper.StartStreamKeepAlive(cSSE, time.Hour)
	defer stopKA()
	Prepare(cSSE)
	infoSSE := &relaycommon.RelayInfo{RelayFormat: types.RelayFormatOpenAIResponses, RelayMode: relayconstant.RelayModeResponses, OriginModelName: "gpt-5", ChannelMeta: &relaycommon.ChannelMeta{ChannelId: 1, ChannelType: 1}}
	finishSSE := Reply(cSSE, types.RelayFormatOpenAIResponses, infoSSE)
	// Simulate handler calling SetEventStreamHeaders + StopStreamKeepAlive through replyWriter!
	helper.SetEventStreamHeaders(cSSE)
	helper.StopStreamKeepAlive(cSSE)

	// Comment passes through immediately.
	_, _ = cSSE.Writer.Write([]byte(": keepalive\n\n"))
	assert.Contains(t, recSSE.Body.String(), ": keepalive\n\n")
	// Split "hello SEC" + "RET world" across two deltas, followed by done event.
	_, _ = cSSE.Writer.Write([]byte("event: response.output_text.delta\ndata: {\"type\":\"response.output_text.delta\",\"item_id\":\"i1\",\"output_index\":0,\"content_index\":0,\"delta\":\"hello SEC\"}\n\n"))
	_, _ = cSSE.Writer.Write([]byte("event: response.output_text.delta\ndata: {\"type\":\"response.output_text.delta\",\"item_id\":\"i1\",\"output_index\":0,\"content_index\":0,\"delta\":\"RET world\"}\n\n"))
	_, _ = cSSE.Writer.Write([]byte("event: response.output_text.done\ndata: {\"type\":\"response.output_text.done\",\"item_id\":\"i1\",\"output_index\":0,\"content_index\":0,\"text\":\"hello SECRET world\"}\n\n"))
	finishSSE()
	sseOut := recSSE.Body.String()
	assert.NotContains(t, sseOut, "SECRET")
	assert.Contains(t, sseOut, `"text":"hello *** world"`)

	// 4. Mid-stream stop: writes SSE error + [DONE], cancels child context, swallows trailing writes.
	setTestInstances(t, []request_plugin_setting.Instance{
		{ID: "rp_rep4", Name: "Rep4", Plugin: "rp_reply_test", Enabled: true, Global: true, Config: json.RawMessage(`{"mode":"stop"}`)},
	})
	recMid := httptest.NewRecorder()
	cMid, _ := gin.CreateTestContext(recMid)
	cMid.Request = httptest.NewRequest(http.MethodPost, "/v1/chat/completions", nil)
	Prepare(cMid)
	infoMid := &relaycommon.RelayInfo{RelayFormat: types.RelayFormatOpenAI, RelayMode: relayconstant.RelayModeChatCompletions, OriginModelName: "gpt-4o", ChannelMeta: &relaycommon.ChannelMeta{ChannelId: 1, ChannelType: 1}}
	finishMid := Reply(cMid, types.RelayFormatOpenAI, infoMid)
	helper.SetEventStreamHeaders(cMid)
	_, _ = cMid.Writer.Write([]byte("data: {\"id\":\"1\",\"choices\":[{\"index\":0,\"delta\":{\"content\":\"FORBIDDEN\"}}]}\n\n"))
	assert.ErrorIs(t, cMid.Request.Context().Err(), context.Canceled, "mid-stream stop must cancel request context")
	_, _ = cMid.Writer.Write([]byte("data: {\"id\":\"1\",\"choices\":[{\"index\":0,\"delta\":{\"content\":\"TRAILING_IGNORED\"}}]}\n\n"))
	finishMid()
	assert.Contains(t, recMid.Body.String(), "response_rejected")
	assert.Contains(t, recMid.Body.String(), "data: [DONE]")
	assert.NotContains(t, recMid.Body.String(), "TRAILING_IGNORED")
}

func TestReportAsyncWorkerCaptureAndDryRunFullPipeline(t *testing.T) {
	var mu sync.Mutex
	var gotRecord []byte
	doneCh := make(chan struct{}, 1)
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		raw, _ := io.ReadAll(r.Body)
		mu.Lock()
		gotRecord = raw
		mu.Unlock()
		select {
		case doneCh <- struct{}{}:
		default:
		}
		w.WriteHeader(http.StatusNoContent)
	}))
	defer server.Close()
	installTestHTTPFetcher(t, server)

	const reportSrc = `
export const meta = {
	apiVersion: 1,
	key: "rp_report_test",
	name: "Report Test",
	version: "1.0.0",
	author: { name: "test" },
	configSchema: {
		type: "object",
		properties: {
			url: { type: "string", format: "url", title: "URL" }
		}
	}
};
export function report(ctx, record) {
	utils.fetch({ url: ctx.config.url, method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(record) });
}
`
	registerTestPlugin(t, "rp_report_test", reportSrc)
	cfg, err := common.Marshal(map[string]any{"url": server.URL + "/sink"})
	require.NoError(t, err)
	setTestInstances(t, []request_plugin_setting.Instance{
		{ID: "rp_rpt", Name: "Rpt", Plugin: "rp_report_test", Enabled: true, Global: true, Config: cfg},
	})

	reqBody := []byte(`{"model":"gpt-4o","messages":[{"role":"user","content":"hi"}]}`)
	c := newTestGinContext(http.MethodPost, "/v1/chat/completions", reqBody, "application/json")
	common.SetContextKey(c, constant.ContextKeyOriginalModel, "gpt-4o")
	common.SetContextKey(c, constant.ContextKeyRequestStartTime, time.Now().Add(-50*time.Millisecond))
	c.Set(common.RequestIdKey, "req-report-1")
	c.Set("id", 42)
	c.Set("username", "alice")

	_, ingressRec, apiErr := Ingress(c, types.RelayFormatOpenAI)
	require.Nil(t, apiErr)
	c.Writer.Header().Set("Content-Type", "application/json")
	c.Writer.WriteHeader(http.StatusOK)
	_, _ = c.Writer.Write([]byte(`{"id":"chatcmpl-1","choices":[{"message":{"content":"hello"}}]}`))
	common.SetContextKey(c, constant.ContextKeyConsumeLog, &model.RecordConsumeLogParams{
		PromptTokens:     12,
		CompletionTokens: 5,
		Quota:            500,
		Other:            map[string]any{"cache_tokens": 3},
	})

	info := &relaycommon.RelayInfo{RelayFormat: types.RelayFormatOpenAI, OriginModelName: "gpt-4o", ChannelMeta: &relaycommon.ChannelMeta{ChannelId: 9, ChannelType: 1}}
	Report(c, types.RelayFormatOpenAI, info, ingressRec, nil)

	select {
	case <-doneCh:
	case <-time.After(5 * time.Second):
		t.Fatal("timed out waiting for async report worker")
	}
	mu.Lock()
	snapshot := append([]byte(nil), gotRecord...)
	mu.Unlock()
	assert.Equal(t, "req-report-1", gjson.GetBytes(snapshot, "requestId").Str)
	assert.Equal(t, int64(12), gjson.GetBytes(snapshot, "usage.promptTokens").Int())
	assert.Equal(t, int64(5), gjson.GetBytes(snapshot, "usage.completionTokens").Int())
	assert.Equal(t, int64(3), gjson.GetBytes(snapshot, "usage.cacheTokens").Int())
	assert.Equal(t, int64(500), gjson.GetBytes(snapshot, "cost.quota").Int())
	assert.Equal(t, "hello", gjson.GetBytes(snapshot, "response.body.choices.0.message.content").Str)

	// DryRun across ingress -> request -> outbound -> egress -> reply.
	const fullPipelineSrc = `
export const meta = { apiVersion: 1, key: "rp_full_dry", name: "Full Dry", version: "1.0.0", author: { name: "test" } };
export function ingress(ctx, req) {
	return { action: "continue", effects: [{ type: "json.patch", ops: [{ op: "add", path: "/ingressed", value: true }] }] };
}
export function request(ctx, req) {
	return { action: "continue", effects: [{ type: "reasoning.set", effort: "high" }] };
}
export function outbound(ctx, req) {
	return { action: "continue", effects: [{ type: "json.patch", ops: [{ op: "add", path: "/outbounded", value: true }] }] };
}
export function egress(ctx, req) {
	return { action: "continue" };
}
export function reply(ctx, res) {
	const idx = res.outputs[0].text.indexOf("SECRET");
	if (idx >= 0) {
		return { action: "continue", mask: [{ index: 0, start: idx, end: idx + 6, category: "pii" }] };
	}
	return { action: "continue" };
}
`
	registerTestPlugin(t, "rp_full_dry", fullPipelineSrc)
	replyText := "my SECRET answer"
	dryRes, err := DryRun(context.Background(), DryRunRequest{
		Format:  string(types.RelayFormatOpenAI),
		Path:    "/v1/chat/completions",
		Model:   "gpt-5",
		Channel: &jsplugin.TransformChannel{ID: 1, Type: constant.ChannelTypeOpenAI},
		Body:    []byte(`{"model":"gpt-5","messages":[{"role":"user","content":"hi"}]}`),
		Reply:   &replyText,
		Instance: &request_plugin_setting.Instance{
			ID:     "rp_full",
			Name:   "Full",
			Plugin: "rp_full_dry",
			Config: json.RawMessage(`{}`),
		},
	})
	require.NoError(t, err)
	require.Nil(t, dryRes.Failed)
	require.Nil(t, dryRes.Rejected)
	assert.True(t, gjson.GetBytes(dryRes.Body, "ingressed").Bool())
	assert.True(t, gjson.GetBytes(dryRes.Body, "outbounded").Bool())
	assert.Equal(t, "high", dryRes.ReasoningEffort)
	assert.Empty(t, dryRes.ReasoningEffortBefore)
	assert.Equal(t, "my *** answer", gjson.GetBytes(dryRes.Reply, "text").Str)
	assert.Len(t, dryRes.Steps, 5) // ingress, request, outbound, egress, reply
}
