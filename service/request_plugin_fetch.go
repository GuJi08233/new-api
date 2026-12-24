package service

import (
	"context"
	"fmt"
	"io"
	"net"
	"net/http"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/logger"
	"github.com/QuantumNous/new-api/pkg/jsplugin"
)

// RequestPluginFetchOption customizes RequestPluginFetcher behavior.
// Production callers pass no options so all security invariants apply.
type RequestPluginFetchOption func(*requestPluginFetchConfig)

type requestPluginFetchConfig struct {
	allowHTTP bool
	client    *http.Client
}

// WithRequestPluginFetchAllowHTTPForTesting permits plain http:// URLs in
// tests (for example against httptest.NewServer). Never pass this in
// production code.
func WithRequestPluginFetchAllowHTTPForTesting() RequestPluginFetchOption {
	return func(cfg *requestPluginFetchConfig) {
		cfg.allowHTTP = true
	}
}

// WithRequestPluginFetchClientForTesting overrides the underlying HTTP client
// in tests (for example httptest.Server.Client()). Redirect blocking is still
// enforced on a shallow copy of the client.
func WithRequestPluginFetchClientForTesting(client *http.Client) RequestPluginFetchOption {
	return func(cfg *requestPluginFetchConfig) {
		cfg.client = client
	}
}

var (
	defaultRequestPluginFetchClientOnce sync.Once
	defaultRequestPluginFetchClient     *http.Client
)

func getDefaultRequestPluginFetchClient() *http.Client {
	defaultRequestPluginFetchClientOnce.Do(func() {
		defaultRequestPluginFetchClient = newRequestPluginFetchHTTPClient(nil, nil)
	})
	return defaultRequestPluginFetchClient
}

// newRequestPluginFetchHTTPClient builds an isolated HTTP client for request
// processing plugins with unconditional SSRF and DNS rebinding protection,
// strict TLS verification, no proxy, and no redirects.
func newRequestPluginFetchHTTPClient(
	resolver ssrfResolver,
	dialContext func(ctx context.Context, network, address string) (net.Conn, error),
) *http.Client {
	if resolver == nil {
		resolver = net.DefaultResolver
	}
	if dialContext == nil {
		netDialer := &net.Dialer{
			Timeout:   jsplugin.FetchTimeout,
			KeepAlive: 30 * time.Second,
		}
		dialContext = netDialer.DialContext
	}
	protection := &common.SSRFProtection{
		AllowPrivateIp:         false,
		DomainFilterMode:       false,
		IpFilterMode:           false,
		ApplyIPFilterForDomain: true,
	}
	protectedDialer := &protectedFetchDialer{
		resolver:    resolver,
		dialContext: dialContext,
		getProtection: func() (*common.SSRFProtection, bool, error) {
			return protection, true, nil
		},
	}
	transport := &http.Transport{
		MaxIdleConns:        common.RelayMaxIdleConns,
		MaxIdleConnsPerHost: common.RelayMaxIdleConnsPerHost,
		IdleConnTimeout:     time.Duration(common.RelayIdleConnTimeout) * time.Second,
		TLSHandshakeTimeout: 10 * time.Second,
		ForceAttemptHTTP2:   true,
		Proxy:               nil,
		DialContext:         protectedDialer.DialContext,
	}
	return &http.Client{
		Transport: transport,
		Timeout:   jsplugin.FetchTimeout,
		CheckRedirect: func(*http.Request, []*http.Request) error {
			return http.ErrUseLastResponse
		},
	}
}

// RequestPluginFetcher returns a controlled utils.fetch implementation for
// request-processing plugin hooks (ingress, egress, reply, report).
//
// Production security invariants:
//   - Only hosts in allowedHosts may be contacted; an empty list denies all calls.
//   - Only HTTPS is allowed by default (HTTP requires the testing option).
//   - Unconditional SSRF and DNS rebinding protection via protectedFetchDialer
//     (never bypassed even if global EnableSSRFProtection is false).
//   - Redirects are never followed (3xx returned directly as http.ErrUseLastResponse).
//   - No channel proxy, no channel ApiKey, and no gateway auth headers are sent.
//   - Per-response (4 MiB), per-call (8 MiB), and per-fetch timeout (15s) caps apply.
//   - Request bodies, Authorization/apiKey headers, and response payloads are never logged.
func RequestPluginFetcher(allowedHosts []string, opts ...RequestPluginFetchOption) jsplugin.Fetcher {
	hosts := slices.Clone(allowedHosts)
	var cfg requestPluginFetchConfig
	for _, opt := range opts {
		if opt != nil {
			opt(&cfg)
		}
	}

	return func(ctx context.Context, request jsplugin.FetchRequest) (jsplugin.FetchResponse, error) {
		validatedURL, err := jsplugin.ValidateRequestPluginFetchURL(request.URL, hosts, cfg.allowHTTP)
		if err != nil {
			return jsplugin.FetchResponse{}, err
		}
		if err := jsplugin.ValidateRequestHeaders(request.Headers); err != nil {
			return jsplugin.FetchResponse{}, err
		}

		method := strings.ToUpper(strings.TrimSpace(request.Method))
		if method == "" {
			method = http.MethodGet
		}
		if method != http.MethodGet && method != http.MethodHead && method != http.MethodPost {
			return jsplugin.FetchResponse{}, fmt.Errorf("unsupported fetch method %q", method)
		}

		limit := request.ResponseBodyLimit()
		if limit <= 0 {
			return jsplugin.FetchResponse{}, fmt.Errorf("utils.fetch response byte budget exhausted")
		}

		var body io.Reader
		if method == http.MethodPost {
			if request.BodyStream != nil {
				body = request.BodyStream
			} else {
				if len(request.Body) > jsplugin.MaxFetchBodyBytes {
					return jsplugin.FetchResponse{}, fmt.Errorf("utils.fetch body exceeds %d bytes", jsplugin.MaxFetchBodyBytes)
				}
				body = strings.NewReader(request.Body)
			}
		}

		reqCtx := ctx
		var cancel context.CancelFunc
		if deadline, ok := ctx.Deadline(); !ok || time.Until(deadline) > jsplugin.FetchTimeout {
			reqCtx, cancel = context.WithTimeout(ctx, jsplugin.FetchTimeout)
			defer cancel()
		}

		req, err := http.NewRequestWithContext(reqCtx, method, validatedURL, body)
		if err != nil {
			return jsplugin.FetchResponse{}, err
		}
		if method == http.MethodPost && request.BodyStream != nil {
			req.ContentLength = request.BodySize
		}
		for name, value := range request.Headers {
			req.Header.Set(name, value)
		}

		client := cfg.client
		if client == nil {
			client = getDefaultRequestPluginFetchClient()
		}
		noRedirects := *client
		noRedirects.CheckRedirect = func(*http.Request, []*http.Request) error {
			return http.ErrUseLastResponse
		}

		started := time.Now()
		resp, err := noRedirects.Do(req)
		if err != nil {
			logger.LogDebug(ctx, "request_plugin subsystem=fetch event=failed hook=%q method=%q host=%q reason=transport_error elapsed_ms=%d",
				request.Hook, method, req.URL.Host, time.Since(started).Milliseconds())
			return jsplugin.FetchResponse{}, err
		}
		defer resp.Body.Close()

		responseBody, err := io.ReadAll(io.LimitReader(resp.Body, limit+1))
		if err != nil {
			return jsplugin.FetchResponse{Body: responseBody}, err
		}

		headers := make(map[string]string, len(resp.Header))
		for name, values := range resp.Header {
			if len(values) > 0 {
				headers[name] = values[0]
			}
		}
		logger.LogDebug(ctx, "request_plugin subsystem=fetch event=done hook=%q method=%q host=%q status=%d bytes=%d elapsed_ms=%d",
			request.Hook, method, req.URL.Host, resp.StatusCode, len(responseBody), time.Since(started).Milliseconds())
		return jsplugin.FetchResponse{
			Status:  resp.StatusCode,
			Headers: headers,
			Body:    responseBody,
		}, nil
	}
}
