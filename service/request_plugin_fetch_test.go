package service

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"

	"github.com/QuantumNous/new-api/pkg/jsplugin"
	"github.com/QuantumNous/new-api/setting/system_setting"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestRequestPluginFetcherAllowlistAndStrictHTTPS(t *testing.T) {
	t.Run("empty allowlist denies all fetch calls", func(t *testing.T) {
		fetcher := RequestPluginFetcher(nil)
		_, err := fetcher(context.Background(), jsplugin.FetchRequest{
			Hook:   "ingress",
			URL:    "https://api.openai.com/v1/moderations",
			Method: http.MethodPost,
		})
		require.Error(t, err)
		assert.Contains(t, err.Error(), "not allowed")
	})

	t.Run("strict HTTPS rejects http and non-https schemes by default", func(t *testing.T) {
		fetcher := RequestPluginFetcher([]string{"api.openai.com"})
		for _, rawURL := range []string{
			"http://api.openai.com/v1/moderations",
			"file:///etc/passwd",
			"ftp://api.openai.com/file",
			"https://user:pass@api.openai.com/v1/moderations",
			"https://api.openai.com/v1/moderations#frag",
		} {
			_, err := fetcher(context.Background(), jsplugin.FetchRequest{
				Hook:   "ingress",
				URL:    rawURL,
				Method: http.MethodGet,
			})
			require.Error(t, err, rawURL)
		}
	})

	t.Run("disallowed host rejected before dialing", func(t *testing.T) {
		dialed := false
		client := newRequestPluginFetchHTTPClient(
			staticSSRFResolver{"evil.example": {{IP: net.ParseIP("93.184.216.34")}}},
			func(context.Context, string, string) (net.Conn, error) {
				dialed = true
				return nil, nil
			},
		)
		fetcher := RequestPluginFetcher([]string{"api.openai.com"}, WithRequestPluginFetchClientForTesting(client))
		_, err := fetcher(context.Background(), jsplugin.FetchRequest{
			Hook:   "ingress",
			URL:    "https://evil.example/v1/moderations",
			Method: http.MethodPost,
		})
		require.Error(t, err)
		assert.Contains(t, err.Error(), "not allowed")
		assert.False(t, dialed)
	})
}

func TestRequestPluginFetcherUnconditionalSSRFAndDNSRebinding(t *testing.T) {
	// Disable global SSRF protection to prove RequestPluginFetcher NEVER bypasses SSRF checks.
	fetchSetting := system_setting.GetFetchSetting()
	original := *fetchSetting
	t.Cleanup(func() { *fetchSetting = original })
	fetchSetting.EnableSSRFProtection = false
	fetchSetting.AllowPrivateIp = true

	blockedIPs := []struct {
		name string
		ip   string
	}{
		{"IPv4 loopback", "127.0.0.1"},
		{"IPv4 10/8", "10.0.0.1"},
		{"IPv4 172.16/12", "172.16.0.1"},
		{"IPv4 192.168/16", "192.168.1.1"},
		{"AWS metadata", "169.254.169.254"},
		{"IPv6 loopback", "::1"},
		{"IPv6 ULA", "fc00::1"},
		{"IPv6 link-local", "fe80::1"},
	}

	for _, tc := range blockedIPs {
		t.Run("DNS resolves to "+tc.name, func(t *testing.T) {
			dialed := false
			client := newRequestPluginFetchHTTPClient(
				staticSSRFResolver{"mod.example": {{IP: net.ParseIP(tc.ip)}}},
				func(context.Context, string, string) (net.Conn, error) {
					dialed = true
					return nil, nil
				},
			)
			fetcher := RequestPluginFetcher([]string{"mod.example"}, WithRequestPluginFetchClientForTesting(client))
			_, err := fetcher(context.Background(), jsplugin.FetchRequest{
				Hook:   "ingress",
				URL:    "https://mod.example/check",
				Method: http.MethodGet,
			})
			require.Error(t, err)
			assert.Contains(t, err.Error(), "private IP address not allowed")
			assert.False(t, dialed, "must never dial private IP %s", tc.ip)
		})
	}

	t.Run("literal private IP rejected even when allowlisted", func(t *testing.T) {
		dialed := false
		client := newRequestPluginFetchHTTPClient(
			staticSSRFResolver{},
			func(context.Context, string, string) (net.Conn, error) {
				dialed = true
				return nil, nil
			},
		)
		fetcher := RequestPluginFetcher([]string{"169.254.169.254", "127.0.0.1", "[::1]"}, WithRequestPluginFetchClientForTesting(client))
		for _, target := range []string{"https://169.254.169.254/latest/meta-data/", "https://127.0.0.1/admin", "https://[::1]/admin"} {
			_, err := fetcher(context.Background(), jsplugin.FetchRequest{
				Hook:   "ingress",
				URL:    target,
				Method: http.MethodGet,
			})
			require.Error(t, err, target)
			assert.Contains(t, err.Error(), "private IP address not allowed")
		}
		assert.False(t, dialed)
	})

	t.Run("mixed public and private DNS answer rejected before dialing", func(t *testing.T) {
		dialed := false
		client := newRequestPluginFetchHTTPClient(
			staticSSRFResolver{
				"rebind.example": {
					{IP: net.ParseIP("93.184.216.34")},
					{IP: net.ParseIP("127.0.0.1")},
				},
			},
			func(context.Context, string, string) (net.Conn, error) {
				dialed = true
				return nil, nil
			},
		)
		fetcher := RequestPluginFetcher([]string{"rebind.example"}, WithRequestPluginFetchClientForTesting(client))
		_, err := fetcher(context.Background(), jsplugin.FetchRequest{
			Hook:   "ingress",
			URL:    "https://rebind.example/v1/check",
			Method: http.MethodGet,
		})
		require.Error(t, err)
		assert.Contains(t, err.Error(), "private IP address not allowed")
		assert.False(t, dialed)
	})

	t.Run("dials validated public IP literal directly and ignores env proxy", func(t *testing.T) {
		t.Setenv("HTTPS_PROXY", "http://127.0.0.1:3128")
		var dialed []string
		client := newRequestPluginFetchHTTPClient(
			staticSSRFResolver{"public.example": {{IP: net.ParseIP("93.184.216.34")}}},
			func(_ context.Context, _ string, address string) (net.Conn, error) {
				dialed = append(dialed, address)
				return nil, io.EOF
			},
		)
		fetcher := RequestPluginFetcher([]string{"public.example"}, WithRequestPluginFetchClientForTesting(client))
		_, err := fetcher(context.Background(), jsplugin.FetchRequest{
			Hook:   "ingress",
			URL:    "https://public.example/v1/check",
			Method: http.MethodGet,
		})
		require.Error(t, err)
		assert.Equal(t, []string{"93.184.216.34:443"}, dialed, "must dial validated IP literal directly, bypassing env proxy")
	})
}

func TestRequestPluginFetcherHTTPServerEndToEnd(t *testing.T) {
	var seenMethod string
	var seenBody string
	var seenAuth string
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/v1/moderations":
			seenMethod = r.Method
			seenAuth = r.Header.Get("Authorization")
			data, _ := io.ReadAll(r.Body)
			seenBody = string(data)
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`{"results":[{"flagged":false}]}`))
		case "/redirect":
			http.Redirect(w, r, "/v1/moderations", http.StatusFound)
		case "/oversized":
			w.WriteHeader(http.StatusOK)
			_, _ = w.Write(bytes.Repeat([]byte("x"), jsplugin.MaxFetchResponseBytes+100))
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer server.Close()

	parsedServer, err := url.Parse(server.URL)
	require.NoError(t, err)
	allowedHost := parsedServer.Host

	fetcher := RequestPluginFetcher(
		[]string{allowedHost},
		WithRequestPluginFetchAllowHTTPForTesting(),
		WithRequestPluginFetchClientForTesting(server.Client()),
	)

	t.Run("POST JSON succeeds and sends only plugin headers", func(t *testing.T) {
		resp, fetchErr := fetcher(context.Background(), jsplugin.FetchRequest{
			Hook:    "ingress",
			URL:     server.URL + "/v1/moderations",
			Method:  http.MethodPost,
			Headers: map[string]string{"Authorization": "Bearer plugin-key", "Content-Type": "application/json"},
			Body:    `{"input":"hello"}`,
		})
		require.NoError(t, fetchErr)
		assert.Equal(t, http.StatusOK, resp.Status)
		assert.Equal(t, http.MethodPost, seenMethod)
		assert.Equal(t, "Bearer plugin-key", seenAuth)
		assert.Equal(t, `{"input":"hello"}`, seenBody)
		assert.JSONEq(t, `{"results":[{"flagged":false}]}`, string(resp.Body))
	})

	t.Run("POST BodyStream sends streamed expanded payload", func(t *testing.T) {
		payload := `{"image":"data:image/png;base64,AAAA"}`
		resp, fetchErr := fetcher(context.Background(), jsplugin.FetchRequest{
			Hook:       "ingress",
			URL:        server.URL + "/v1/moderations",
			Method:     http.MethodPost,
			Body:       `{"image":"[media:0]"}`,
			BodyStream: strings.NewReader(payload),
			BodySize:   int64(len(payload)),
		})
		require.NoError(t, fetchErr)
		assert.Equal(t, http.StatusOK, resp.Status)
		assert.Equal(t, payload, seenBody)
	})

	t.Run("redirects are never followed", func(t *testing.T) {
		resp, fetchErr := fetcher(context.Background(), jsplugin.FetchRequest{
			Hook:   "ingress",
			URL:    server.URL + "/redirect",
			Method: http.MethodGet,
		})
		require.NoError(t, fetchErr)
		assert.Equal(t, http.StatusFound, resp.Status)
		assert.Equal(t, "/v1/moderations", resp.Headers["Location"])
	})

	t.Run("oversized response capped at MaxFetchResponseBytes+1", func(t *testing.T) {
		resp, fetchErr := fetcher(context.Background(), jsplugin.FetchRequest{
			Hook:   "ingress",
			URL:    server.URL + "/oversized",
			Method: http.MethodGet,
		})
		require.NoError(t, fetchErr)
		assert.Len(t, resp.Body, jsplugin.MaxFetchResponseBytes+1)
	})

	t.Run("works seamlessly with jsplugin ingress CallTransform", func(t *testing.T) {
		plugin, compileErr := jsplugin.CompilePlugin(`export const meta = {
			apiVersion: 1, key: "mod-test", name: "Mod", version: "1.0.0", author: {name: "Test"},
			configSchema: {type: "object", properties: {url: {type: "string", format: "url", title: "URL"}}}
		};
		export function ingress(ctx, req) {
			const res = utils.fetch({url: ctx.config.url, method: "POST", body: JSON.stringify({input: req.body.text})});
			return {action: "continue", findings: [{rule: "status", count: res.status}]};
		}`, jsplugin.Options{})
		require.NoError(t, compileErr)

		cfg, valErr := plugin.ValidateConfig(json.RawMessage(`{"url":"` + server.URL + `/v1/moderations"}`))
		require.NoError(t, valErr)
		hosts := append(append([]string(nil), plugin.Meta.AllowedHosts...), plugin.ConfigURLHosts(cfg)...)
		ctx := jsplugin.WithFetcher(context.Background(), RequestPluginFetcher(
			hosts,
			WithRequestPluginFetchAllowHTTPForTesting(),
			WithRequestPluginFetchClientForTesting(server.Client()),
		))
		result, callErr := plugin.CallTransform(ctx, jsplugin.TransformContext{
			Stage:  "ingress",
			Config: cfg,
		}, jsplugin.TransformRequest{Body: json.RawMessage(`{"text":"hi"}`)})
		require.NoError(t, callErr)
		assert.Equal(t, "continue", result.Action)
		assert.Equal(t, []jsplugin.TransformFinding{{Rule: "status", Count: http.StatusOK}}, result.Findings)
	})
}
