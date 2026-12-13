package service

import (
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestChannelRequestCapture_LifecycleAndRingLimit(t *testing.T) {
	store := &channelCaptureStore{
		buckets:        make(map[int]*channelCaptureBucket),
		redisActiveSet: make(map[int]struct{}),
	}
	t0 := time.Unix(1700000000, 0)

	assert.False(t, store.isActive(42, t0))
	assert.False(t, store.record(42, CapturedChannelRequest{Method: http.MethodPost}, t0))

	snap := store.start(42, 5*time.Minute, 2, true, t0)
	assert.True(t, snap.Recording)
	assert.Equal(t, 2, snap.MaxItems)
	assert.Empty(t, snap.Items)
	assert.True(t, store.isActive(42, t0.Add(time.Minute)))

	require.True(t, store.record(42, CapturedChannelRequest{OriginModel: "m1"}, t0.Add(1*time.Second)))
	require.True(t, store.record(42, CapturedChannelRequest{OriginModel: "m2"}, t0.Add(2*time.Second)))
	require.True(t, store.record(42, CapturedChannelRequest{OriginModel: "m3"}, t0.Add(3*time.Second)))

	snap = store.get(42, t0.Add(4*time.Second))
	require.Len(t, snap.Items, 2)
	assert.Equal(t, "m3", snap.Items[0].OriginModel)
	assert.Equal(t, "m2", snap.Items[1].OriginModel)

	// Stopping preserves already captured items while rejecting new ones.
	snap = store.stop(42, t0.Add(5*time.Second))
	assert.False(t, snap.Recording)
	require.Len(t, snap.Items, 2)
	assert.False(t, store.isActive(42, t0.Add(6*time.Second)))
	assert.False(t, store.record(42, CapturedChannelRequest{OriginModel: "m4"}, t0.Add(6*time.Second)))

	// Clearing stops and removes all captured items.
	snap = store.clear(42)
	assert.False(t, snap.Recording)
	assert.Empty(t, snap.Items)

	// Expiry automatically disables recording after TTL while retaining items briefly.
	store.start(42, 2*time.Minute, 5, true, t0)
	require.True(t, store.record(42, CapturedChannelRequest{OriginModel: "before-expiry"}, t0.Add(time.Minute)))
	assert.False(t, store.isActive(42, t0.Add(3*time.Minute)))
	assert.False(t, store.record(42, CapturedChannelRequest{OriginModel: "after-expiry"}, t0.Add(3*time.Minute)))
	snap = store.get(42, t0.Add(3*time.Minute))
	assert.False(t, snap.Recording)
	require.Len(t, snap.Items, 1)
	assert.Equal(t, "before-expiry", snap.Items[0].OriginModel)
}

func TestChannelRequestCapture_ScrubsCredentialsAndTruncatesBody(t *testing.T) {
	store := &channelCaptureStore{
		buckets:        make(map[int]*channelCaptureBucket),
		redisActiveSet: make(map[int]struct{}),
	}
	t0 := time.Unix(1700000000, 0)
	store.start(9, 5*time.Minute, 5, true, t0)

	oversized := strings.Repeat("a", ChannelCaptureMaxBodyBytes+1024)
	require.True(t, store.record(9, CapturedChannelRequest{
		Method:      http.MethodPost,
		ClientPath:  "/v1/messages?beta=true&key=secret-client-key",
		UpstreamURL: "https://user:pass@api.anthropic.com/v1/messages?beta=true&api_key=secret-up-key#frag",
		ClientHeaders: map[string][]string{
			"Authorization":         {"Bearer sk-gateway-123"},
			"X-Api-Key":             {"sk-ant-secret"},
			"Cookie":                {"session=abc"},
			"X-Custom-Token":        {"tok-123"},
			"X-Opaque-Credential":   {"Bearer inline-secret"},
			"User-Agent":            {"claude-cli/2.1.327 (external, cli)"},
			"X-App":                 {"cli"},
			"Anthropic-Beta":        {"claude-code-20250219,interleaved-thinking-2025-05-14"},
			"X-Stainless-Lang":      {"js"},
			"X-Codex-Turn-State":    {"turn-state-1"},
			"Originator":            {"codex_cli_rs"},
		},
		UpstreamHeaders: map[string][]string{
			"Authorization": {"Bearer sk-upstream-key"},
			"User-Agent":    {"claude-cli/2.1.327 (external, cli)"},
		},
		RequestBody: oversized,
	}, t0.Add(time.Second)))

	snap := store.get(9, t0.Add(2*time.Second))
	require.Len(t, snap.Items, 1)
	got := snap.Items[0]

	assert.Equal(t, "/v1/messages?beta=true&key=%5BREDACTED%5D", got.ClientPath)
	assert.Equal(t, "https://api.anthropic.com/v1/messages?api_key=%5BREDACTED%5D&beta=true", got.UpstreamURL)
	assert.Equal(t, []string{ChannelCaptureRedactedValue}, got.ClientHeaders["Authorization"])
	assert.Equal(t, []string{ChannelCaptureRedactedValue}, got.ClientHeaders["X-Api-Key"])
	assert.Equal(t, []string{ChannelCaptureRedactedValue}, got.ClientHeaders["Cookie"])
	assert.Equal(t, []string{ChannelCaptureRedactedValue}, got.ClientHeaders["X-Custom-Token"])
	assert.Equal(t, []string{ChannelCaptureRedactedValue}, got.ClientHeaders["X-Opaque-Credential"])
	assert.Equal(t, []string{"claude-cli/2.1.327 (external, cli)"}, got.ClientHeaders["User-Agent"])
	assert.Equal(t, []string{"cli"}, got.ClientHeaders["X-App"])
	assert.Equal(t, []string{"claude-code-20250219,interleaved-thinking-2025-05-14"}, got.ClientHeaders["Anthropic-Beta"])
	assert.Equal(t, []string{"js"}, got.ClientHeaders["X-Stainless-Lang"])
	assert.Equal(t, []string{"turn-state-1"}, got.ClientHeaders["X-Codex-Turn-State"])
	assert.Equal(t, []string{"codex_cli_rs"}, got.ClientHeaders["Originator"])
	assert.Equal(t, []string{ChannelCaptureRedactedValue}, got.UpstreamHeaders["Authorization"])
	assert.True(t, got.RequestBodyTrunc)
	assert.Len(t, got.RequestBody, ChannelCaptureMaxBodyBytes)

	// Non-UTF-8 binary payload is marked binary and not stored as broken text.
	require.True(t, store.record(9, CapturedChannelRequest{
		Method:      http.MethodPost,
		RequestBody: string([]byte{0xff, 0xfe, 0xfd}),
	}, t0.Add(3*time.Second)))
	snap = store.get(9, t0.Add(4*time.Second))
	require.Len(t, snap.Items, 2)
	assert.True(t, snap.Items[0].RequestBodyBinary)
	assert.Empty(t, snap.Items[0].RequestBody)
}

func TestVirtualRequestCapture_LifecycleAndOwnerScoping(t *testing.T) {
	store := &virtualCaptureStore{}
	t0 := time.Unix(1700000000, 0)

	assert.False(t, store.matches(1, "request-capture", t0))
	assert.Empty(t, store.activeModelForUser(1, t0))

	snap := store.start(1, "claude-sonnet-4-5", 5*time.Minute, 3, true, true, t0)
	assert.True(t, snap.Recording)
	assert.Equal(t, "claude-sonnet-4-5", snap.ModelName)
	assert.True(t, snap.OnlySelf)

	assert.True(t, store.matches(1, "claude-sonnet-4-5", t0.Add(time.Minute)))
	assert.True(t, store.matches(1, "CLAUDE-SONNET-4-5", t0.Add(time.Minute)))
	assert.False(t, store.matches(2, "claude-sonnet-4-5", t0.Add(time.Minute)))
	assert.False(t, store.matches(1, "other-model", t0.Add(time.Minute)))
	assert.Equal(t, "claude-sonnet-4-5", store.activeModelForUser(1, t0.Add(time.Minute)))
	assert.Empty(t, store.activeModelForUser(2, t0.Add(time.Minute)))

	saved, ok := store.record(CapturedChannelRequest{
		Method:      http.MethodPost,
		OriginModel: "claude-sonnet-4-5",
		ClientHeaders: map[string][]string{
			"Authorization": {"Bearer sk-secret"},
			"User-Agent":    {"claude-cli/2.1.327"},
		},
	}, t0.Add(2*time.Minute))
	require.True(t, ok)
	assert.NotEmpty(t, saved.ID)
	assert.Equal(t, []string{ChannelCaptureRedactedValue}, saved.ClientHeaders["Authorization"])
	assert.Equal(t, []string{"claude-cli/2.1.327"}, saved.ClientHeaders["User-Agent"])

	// Stopping retains captured items while disabling interception.
	snap = store.stop(t0.Add(3 * time.Minute))
	assert.False(t, snap.Recording)
	require.Len(t, snap.Items, 1)
	assert.False(t, store.matches(1, "claude-sonnet-4-5", t0.Add(3*time.Minute)))

	// When onlySelf=false, any caller requesting the virtual model matches.
	store.start(1, "request-capture", 5*time.Minute, 3, false, false, t0.Add(4*time.Minute))
	assert.True(t, store.matches(99, "request-capture", t0.Add(5*time.Minute)))
	assert.Equal(t, "request-capture", store.activeModelForUser(99, t0.Add(5*time.Minute)))

	snap = store.clear()
	assert.False(t, snap.Recording)
	assert.Empty(t, snap.Items)
}
