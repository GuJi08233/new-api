package middleware

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/service"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestHandleVirtualRequestCapture_ProtocolsAndIsolation(t *testing.T) {
	gin.SetMode(gin.TestMode)
	t.Cleanup(func() {
		service.ClearVirtualRequestCapture()
	})

	service.StartVirtualRequestCapture(7, "claude-capture", 5*time.Minute, 10, true, true)

	// Other users requesting the same model are NOT intercepted when onlySelf=true.
	t.Run("does not intercept other users when only_self is true", func(t *testing.T) {
		rec := httptest.NewRecorder()
		c, _ := gin.CreateTestContext(rec)
		c.Set("id", 99)
		c.Request = httptest.NewRequest(http.MethodPost, "/v1/messages", strings.NewReader(`{"model":"claude-capture"}`))
		assert.False(t, handleVirtualRequestCapture(c, "claude-capture"))
		assert.Empty(t, service.GetVirtualRequestCapture().Items)
	})

	tests := []struct {
		name           string
		path           string
		body           string
		wantCTContains string
		wantContains   []string
	}{
		{
			name:           "Anthropic Messages non-stream",
			path:           "/v1/messages?beta=true",
			body:           `{"model":"claude-capture","stream":false,"messages":[{"role":"user","content":"hi"}]}`,
			wantCTContains: "application/json",
			wantContains:   []string{`"type":"message"`, `[new-api request captured]`},
		},
		{
			name:           "Anthropic Messages stream",
			path:           "/v1/messages?beta=true",
			body:           `{"model":"claude-capture","stream":true,"messages":[{"role":"user","content":"hi"}]}`,
			wantCTContains: "text/event-stream",
			wantContains:   []string{"event: message_start", "event: content_block_delta", "event: message_stop", "[new-api request captured]"},
		},
		{
			name:           "OpenAI Responses stream",
			path:           "/v1/responses",
			body:           `{"model":"claude-capture","stream":true,"input":"hi"}`,
			wantCTContains: "text/event-stream",
			wantContains:   []string{"event: response.created", "event: response.output_text.delta", "event: response.completed"},
		},
		{
			name:           "OpenAI Chat stream",
			path:           "/v1/chat/completions",
			body:           `{"model":"claude-capture","stream":true,"messages":[{"role":"user","content":"hi"}]}`,
			wantCTContains: "text/event-stream",
			wantContains:   []string{`"chat.completion.chunk"`, "data: [DONE]"},
		},
		{
			name:           "Gemini streamGenerateContent",
			path:           "/v1beta/models/claude-capture:streamGenerateContent?alt=sse",
			body:           `{"contents":[{"role":"user","parts":[{"text":"hi"}]}]}`,
			wantCTContains: "text/event-stream",
			wantContains:   []string{`"candidates"`, `"finishReason":"STOP"`},
		},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			rec := httptest.NewRecorder()
			c, _ := gin.CreateTestContext(rec)
			c.Set("id", 7)
			c.Request = httptest.NewRequest(http.MethodPost, tc.path, strings.NewReader(tc.body))
			c.Request.Header.Set("Authorization", "Bearer sk-admin-secret")
			c.Request.Header.Set("User-Agent", "claude-cli/2.1.327 (external, cli)")
			c.Request.Header.Set("X-App", "cli")
			c.Set(common.KeyRequestBody, []byte(tc.body))

			require.True(t, handleVirtualRequestCapture(c, "claude-capture"))
			assert.True(t, c.IsAborted())
			assert.Equal(t, http.StatusOK, rec.Code)
			assert.Contains(t, rec.Header().Get("Content-Type"), tc.wantCTContains)
			for _, sub := range tc.wantContains {
				assert.Contains(t, rec.Body.String(), sub)
			}
		})
	}

	snap := service.GetVirtualRequestCapture()
	require.Len(t, snap.Items, len(tests))
	latest := snap.Items[0]
	assert.Equal(t, []string{service.ChannelCaptureRedactedValue}, latest.ClientHeaders["Authorization"])
	assert.Equal(t, []string{"claude-cli/2.1.327 (external, cli)"}, latest.ClientHeaders["User-Agent"])
	assert.Equal(t, []string{"cli"}, latest.ClientHeaders["X-App"])
}
