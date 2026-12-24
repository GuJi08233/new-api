package jsplugin

import (
	"fmt"
	"net"
	"net/url"
	"strings"

	"golang.org/x/net/http/httpguts"
)

// ValidateRequestURL prevents plugins from directing a channel credential to
// hosts other than the configured base URL or an administrator-approved host.
func ValidateRequestURL(requestURL, baseURL string, allowedHosts []string) error {
	request, err := url.Parse(requestURL)
	if err != nil || request.Scheme == "" || request.Host == "" {
		return fmt.Errorf("plugin request URL must be absolute")
	}
	base, err := url.Parse(baseURL)
	if err != nil || base.Host == "" {
		return fmt.Errorf("channel base URL is invalid")
	}
	if canonicalHost(request) == canonicalHost(base) || hostAllowed(request, allowedHosts) {
		return nil
	}
	return fmt.Errorf("plugin request host %q is not allowed", request.Host)
}

// ValidateServiceURL checks a utils.fetch URL of a hook that runs without a
// channel: its host must be one of hosts, each `host` or `host:port`.
func ValidateServiceURL(requestURL string, hosts []string) error {
	request, err := url.Parse(requestURL)
	if err != nil || request.Scheme == "" || request.Host == "" {
		return fmt.Errorf("plugin request URL must be absolute")
	}
	if hostAllowed(request, hosts) {
		return nil
	}
	return fmt.Errorf("plugin request host %q is not allowed", request.Host)
}

// ValidateRequestPluginFetchURL validates a request-processing plugin's
// utils.fetch URL against the strict production security policy:
//   - total length <= 64 KiB
//   - absolute HTTPS URL (or HTTP/HTTPS only when allowHTTP is explicitly set for tests)
//   - no userinfo credentials and no fragment
//   - host matches one of allowedHosts (empty allowlist denies all calls)
func ValidateRequestPluginFetchURL(rawURL string, allowedHosts []string, allowHTTP bool) (string, error) {
	if len(rawURL) > maxFetchURLBytes {
		return "", fmt.Errorf("plugin request URL exceeds %d bytes", maxFetchURLBytes)
	}
	parsed, err := url.Parse(rawURL)
	if err != nil || parsed.Scheme == "" {
		return "", fmt.Errorf("plugin request URL must be absolute")
	}
	scheme := strings.ToLower(parsed.Scheme)
	if scheme != "https" && (!allowHTTP || scheme != "http") {
		if allowHTTP {
			return "", fmt.Errorf("plugin request URL scheme %q is not allowed (only http/https)", parsed.Scheme)
		}
		return "", fmt.Errorf("plugin request URL scheme %q is not allowed (only https)", parsed.Scheme)
	}
	if parsed.Host == "" || parsed.Hostname() == "" {
		return "", fmt.Errorf("plugin request URL must be absolute")
	}
	if parsed.User != nil {
		return "", fmt.Errorf("plugin request URL must not contain credentials")
	}
	if parsed.Fragment != "" || strings.HasSuffix(rawURL, "#") {
		return "", fmt.Errorf("plugin request URL must not contain a fragment")
	}
	if !hostAllowed(parsed, allowedHosts) {
		return "", fmt.Errorf("plugin request host %q is not allowed", parsed.Host)
	}
	return parsed.String(), nil
}

func hostAllowed(request *url.URL, allowedHosts []string) bool {
	requestHost := canonicalHost(request)
	scheme := strings.ToLower(request.Scheme)
	for _, allowed := range allowedHosts {
		allowed = strings.TrimSpace(allowed)
		if allowed == "" {
			continue
		}
		// Parse with the request scheme so "host:443" matches an https request
		// the same way an explicit default port on the request URL does.
		allowedURL, parseErr := url.Parse(scheme + "://" + allowed)
		if parseErr != nil || allowedURL.Host == "" || allowedURL.User != nil || allowedURL.Path != "" || allowedURL.RawQuery != "" || allowedURL.Fragment != "" {
			continue
		}
		if requestHost == canonicalHost(allowedURL) {
			return true
		}
	}
	return false
}

// ValidateRequestHeaders rejects plugin-chosen headers that the host
// transport owns or that change how a request is framed or proxied, and
// bounds their number and size.
func ValidateRequestHeaders(headers map[string]string) error {
	if len(headers) > 64 {
		return fmt.Errorf("at most 64 request headers are allowed")
	}
	for name, value := range headers {
		name = strings.TrimSpace(name)
		if !httpguts.ValidHeaderFieldName(name) {
			return fmt.Errorf("request header name %q is invalid", name)
		}
		if !httpguts.ValidHeaderFieldValue(value) || len(value) > 8192 {
			return fmt.Errorf("request header %q has an invalid or oversized value", name)
		}
		switch strings.ToLower(name) {
		case "host", "content-length", "accept-encoding", "connection", "proxy-connection", "keep-alive",
			"proxy-authorization", "te", "trailer", "transfer-encoding", "upgrade":
			return fmt.Errorf("request header %q is not allowed", name)
		}
	}
	return nil
}

func canonicalHost(value *url.URL) string {
	host := strings.ToLower(value.Hostname())
	port := value.Port()
	scheme := strings.ToLower(value.Scheme)
	if port == "" || port == "80" && scheme == "http" || port == "443" && scheme == "https" {
		return host
	}
	return net.JoinHostPort(host, port)
}
