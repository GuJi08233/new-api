package relay

import (
	"bufio"
	"bytes"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/constant"
	"github.com/QuantumNous/new-api/dto"
	"github.com/QuantumNous/new-api/logger"
	"github.com/QuantumNous/new-api/relay/channel"
	"github.com/QuantumNous/new-api/relay/channel/openai"
	relaycommon "github.com/QuantumNous/new-api/relay/common"
	"github.com/QuantumNous/new-api/relay/helper"
	"github.com/QuantumNous/new-api/service"
	"github.com/QuantumNous/new-api/types"

	"github.com/gin-gonic/gin"
	"github.com/gorilla/websocket"
	"github.com/tidwall/gjson"
	"github.com/tidwall/sjson"
)

const (
	ResponsesWSTransportNative       = "ws"
	ResponsesWSTransportHTTPFallback = "ws_http_fallback"

	responsesWSDefaultWriteTimeout    = 30 * time.Second
	responsesWSAutoDegradeCacheTTL    = 5 * time.Minute
	responsesWSMinUpstreamReadLimit   = 64 * 1024 * 1024 // 64 MiB
	responsesWSMinUpstreamReadTimeout = helper.DefaultStreamingTimeout
)

// ResponsesWSErrorPayload is the spec-compliant OpenAI Responses WebSocket
// server error event sent over a TextMessage frame.
type ResponsesWSErrorPayload struct {
	Type   string                  `json:"type"`
	Status int                     `json:"status,omitempty"`
	Error  ResponsesWSErrorDetails `json:"error"`
}

type ResponsesWSErrorDetails struct {
	Type    string `json:"type"`
	Code    any    `json:"code,omitempty"`
	Message string `json:"message"`
	Param   string `json:"param,omitempty"`
}

// ResponsesWSWriter serializes all writes (text frames, error frames, ping,
// close) on a WebSocket connection through a single mutex with write deadlines.
type ResponsesWSWriter struct {
	conn         *websocket.Conn
	mu           sync.Mutex
	writeTimeout time.Duration
	closed       atomic.Bool
}

func NewResponsesWSWriter(conn *websocket.Conn, writeTimeout time.Duration) *ResponsesWSWriter {
	if writeTimeout <= 0 {
		writeTimeout = responsesWSDefaultWriteTimeout
	}
	return &ResponsesWSWriter{
		conn:         conn,
		writeTimeout: writeTimeout,
	}
}

func (w *ResponsesWSWriter) WriteText(payload []byte) error {
	if w == nil || w.conn == nil {
		return errors.New("websocket connection is nil")
	}
	w.mu.Lock()
	defer w.mu.Unlock()
	if w.closed.Load() {
		return net.ErrClosed
	}
	_ = w.conn.SetWriteDeadline(time.Now().Add(w.writeTimeout))
	return w.conn.WriteMessage(websocket.TextMessage, payload)
}

func (w *ResponsesWSWriter) WritePing() error {
	if w == nil || w.conn == nil {
		return errors.New("websocket connection is nil")
	}
	w.mu.Lock()
	defer w.mu.Unlock()
	if w.closed.Load() {
		return net.ErrClosed
	}
	deadline := time.Now().Add(w.writeTimeout)
	return w.conn.WriteControl(websocket.PingMessage, nil, deadline)
}

func (w *ResponsesWSWriter) WriteClose(code int, reason string) error {
	if w == nil || w.conn == nil {
		return nil
	}
	w.mu.Lock()
	defer w.mu.Unlock()
	if !w.closed.CompareAndSwap(false, true) {
		return nil
	}
	deadline := time.Now().Add(5 * time.Second)
	msg := websocket.FormatCloseMessage(code, reason)
	return w.conn.WriteControl(websocket.CloseMessage, msg, deadline)
}

func (w *ResponsesWSWriter) WriteError(status int, errType string, code any, message string) error {
	if errType == "" {
		errType = "invalid_request_error"
	}
	event := ResponsesWSErrorPayload{
		Type:   "error",
		Status: status,
		Error: ResponsesWSErrorDetails{
			Type:    errType,
			Code:    code,
			Message: message,
		},
	}
	data, err := common.Marshal(event)
	if err != nil {
		return err
	}
	return w.WriteText(data)
}

func (w *ResponsesWSWriter) WriteAPIError(c *gin.Context, apiErr *types.NewAPIError, requestID string) error {
	if apiErr == nil {
		return nil
	}
	oaiErr := apiErr.ToOpenAIError()
	msg := service.MaskUpstreamModelInText(c, oaiErr.Message)
	if requestID != "" {
		msg = common.MessageWithRequestId(msg, requestID)
	}
	status := apiErr.StatusCode
	if status == 0 {
		status = http.StatusInternalServerError
	}
	errType := oaiErr.Type
	if errType == "" {
		errType = "api_error"
	}
	code := oaiErr.Code
	if code == nil || code == "" {
		code = string(apiErr.GetErrorCode())
	}
	return w.WriteError(status, errType, code, msg)
}

// ResponsesWSSSEBridgeWriter implements gin.ResponseWriter so that both native
// Responses WebSocket frames and HTTP/SSE fallback streams pass through the
// exact same requestplugin.Reply (replyWriter) and requestplugin.Report
// (responseCapture) middleware chain before being emitted as WebSocket frames.
type ResponsesWSSSEBridgeWriter struct {
	ws             *ResponsesWSWriter
	header         http.Header
	mu             sync.Mutex
	status         int
	written        bool
	size           int
	buf            []byte
	writeErr       error
	responseID     string
	emittedCount   int
	replyStopped   bool
	beforeTerminal func()
}

func (w *ResponsesWSSSEBridgeWriter) SetBeforeTerminalHook(fn func()) {
	w.mu.Lock()
	defer w.mu.Unlock()
	w.beforeTerminal = fn
}

func (w *ResponsesWSSSEBridgeWriter) NotifyBeforeTerminal() {
	w.mu.Lock()
	fn := w.beforeTerminal
	w.mu.Unlock()
	if fn != nil {
		fn()
	}
}

func isTerminalResponsesWSFrame(frame []byte) bool {
	switch gjson.GetBytes(frame, "type").String() {
	case "response.completed", "response.done", "response.failed", "response.incomplete", "response.cancelled", "response.canceled", "error":
		return true
	default:
		return false
	}
}

func NewResponsesWSSSEBridgeWriter(ws *ResponsesWSWriter) *ResponsesWSSSEBridgeWriter {
	h := make(http.Header)
	h.Set("Content-Type", "text/event-stream")
	return &ResponsesWSSSEBridgeWriter{
		ws:     ws,
		header: h,
		status: http.StatusOK,
	}
}

// ResetAttempt resets per-attempt tracking before a channel retry while keeping
// the bridge writer instance intact underneath requestplugin.Report's capture.
func (w *ResponsesWSSSEBridgeWriter) ResetAttempt() {
	w.mu.Lock()
	defer w.mu.Unlock()
	w.status = http.StatusOK
	w.written = false
	w.size = 0
	w.buf = nil
	w.writeErr = nil
	w.responseID = ""
	w.emittedCount = 0
	w.replyStopped = false
	w.header.Set("Content-Type", "text/event-stream")
}

func (w *ResponsesWSSSEBridgeWriter) Header() http.Header {
	return w.header
}

func (w *ResponsesWSSSEBridgeWriter) WriteHeader(code int) {
	w.mu.Lock()
	defer w.mu.Unlock()
	if code > 0 {
		w.status = code
	}
}

func (w *ResponsesWSSSEBridgeWriter) WriteHeaderNow() {
	w.mu.Lock()
	defer w.mu.Unlock()
	w.written = true
}

func (w *ResponsesWSSSEBridgeWriter) Write(p []byte) (int, error) {
	w.mu.Lock()
	w.written = true
	w.size += len(p)
	if w.writeErr != nil {
		err := w.writeErr
		w.mu.Unlock()
		return 0, err
	}
	w.buf = append(w.buf, p...)
	frames, err := w.drainSSEBlocksLocked()
	w.mu.Unlock()

	for _, frame := range frames {
		if isTerminalResponsesWSFrame(frame) {
			w.NotifyBeforeTerminal()
		}
		if sendErr := w.ws.WriteText(frame); sendErr != nil {
			w.mu.Lock()
			if w.writeErr == nil {
				w.writeErr = sendErr
			}
			w.mu.Unlock()
			return 0, sendErr
		}
	}
	if err != nil {
		return 0, err
	}
	return len(p), nil
}

func (w *ResponsesWSSSEBridgeWriter) WriteString(s string) (int, error) {
	return w.Write([]byte(s))
}

func (w *ResponsesWSSSEBridgeWriter) drainSSEBlocksLocked() ([][]byte, error) {
	var out [][]byte
	for {
		end, sepLen := bytes.Index(w.buf, []byte("\n\n")), 2
		if crlf := bytes.Index(w.buf, []byte("\r\n\r\n")); crlf >= 0 && (end < 0 || crlf < end) {
			end, sepLen = crlf, 4
		}
		if end < 0 {
			break
		}
		block := w.buf[:end]
		w.buf = w.buf[end+sepLen:]

		var dataLines []string
		for line := range strings.SplitSeq(string(block), "\n") {
			line = strings.TrimSuffix(line, "\r")
			if line == "" || strings.HasPrefix(line, ":") {
				continue
			}
			field, value, found := strings.Cut(line, ":")
			if !found || field != "data" {
				continue
			}
			dataLines = append(dataLines, strings.TrimPrefix(value, " "))
		}
		if len(dataLines) == 0 {
			continue
		}
		payload := strings.TrimSpace(strings.Join(dataLines, "\n"))
		if payload == "" || payload == "[DONE]" {
			continue
		}
		payloadBytes := []byte(payload)
		if gjson.ValidBytes(payloadBytes) {
			parsed := gjson.ParseBytes(payloadBytes)
			eventType := strings.TrimSpace(parsed.Get("type").String())
			if eventType == "" && parsed.Get("error").IsObject() {
				// replyWriter.stopStream() emits {"error": {...}} without a "type" field.
				// Convert it into a spec-compliant Responses WS error event.
				w.replyStopped = true
				errObj := parsed.Get("error")
				codeVal := errObj.Get("code").Value()
				errType := errObj.Get("type").String()
				if errType == "" {
					errType = "invalid_request_error"
				}
				status := http.StatusBadRequest
				if strings.EqualFold(errObj.Get("code").String(), string(types.ErrorCodeRequestPluginFailed)) {
					status = http.StatusInternalServerError
				}
				wsErr := ResponsesWSErrorPayload{
					Type:   "error",
					Status: status,
					Error: ResponsesWSErrorDetails{
						Type:    errType,
						Code:    codeVal,
						Message: errObj.Get("message").String(),
						Param:   errObj.Get("param").String(),
					},
				}
				if encoded, err := common.Marshal(wsErr); err == nil {
					out = append(out, encoded)
				}
				continue
			}
			if respID := strings.TrimSpace(parsed.Get("response.id").String()); respID != "" {
				w.responseID = respID
			}
			if eventType != "error" {
				w.emittedCount++
			}
		} else {
			w.emittedCount++
		}
		out = append(out, payloadBytes)
	}
	return out, nil
}

func (w *ResponsesWSSSEBridgeWriter) Status() int {
	w.mu.Lock()
	defer w.mu.Unlock()
	return w.status
}

func (w *ResponsesWSSSEBridgeWriter) Size() int {
	w.mu.Lock()
	defer w.mu.Unlock()
	return w.size
}

func (w *ResponsesWSSSEBridgeWriter) Written() bool {
	w.mu.Lock()
	defer w.mu.Unlock()
	return w.written
}

func (w *ResponsesWSSSEBridgeWriter) Flush() {
	// Writes are already dispatched frame-by-frame inside Write.
}

func (w *ResponsesWSSSEBridgeWriter) FlushError() error {
	w.mu.Lock()
	defer w.mu.Unlock()
	return w.writeErr
}

func (w *ResponsesWSSSEBridgeWriter) SetWriteDeadline(_ time.Time) error {
	return nil
}

func (w *ResponsesWSSSEBridgeWriter) Hijack() (net.Conn, *bufio.ReadWriter, error) {
	return nil, nil, errors.New("hijack not supported on ws sse bridge writer")
}

func (w *ResponsesWSSSEBridgeWriter) CloseNotify() <-chan bool {
	return make(chan bool)
}

func (w *ResponsesWSSSEBridgeWriter) Pusher() http.Pusher {
	return nil
}

func (w *ResponsesWSSSEBridgeWriter) ResponseID() string {
	w.mu.Lock()
	defer w.mu.Unlock()
	return w.responseID
}

func (w *ResponsesWSSSEBridgeWriter) EmittedCount() int {
	w.mu.Lock()
	defer w.mu.Unlock()
	return w.emittedCount
}

func (w *ResponsesWSSSEBridgeWriter) ReplyStopped() bool {
	w.mu.Lock()
	defer w.mu.Unlock()
	return w.replyStopped
}

func (w *ResponsesWSSSEBridgeWriter) WriteErr() error {
	w.mu.Lock()
	defer w.mu.Unlock()
	return w.writeErr
}

// ResponsesWSUpstreamPool manages a single reusable upstream WebSocket
// connection and per-connection channel degradation state for one client WS
// session.
type ResponsesWSUpstreamPool struct {
	mu               sync.Mutex
	writeMu          sync.Mutex
	conn             *websocket.Conn
	channelID        int
	baseURL          string
	apiKey           string
	degradedChannels map[int]bool
}

func NewResponsesWSUpstreamPool() *ResponsesWSUpstreamPool {
	return &ResponsesWSUpstreamPool{
		degradedChannels: make(map[int]bool),
	}
}

func (p *ResponsesWSUpstreamPool) GetReusable(channelID int, baseURL, apiKey string) *websocket.Conn {
	if p == nil {
		return nil
	}
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.conn != nil && p.channelID == channelID && p.baseURL == baseURL && p.apiKey == apiKey {
		return p.conn
	}
	return nil
}

func (p *ResponsesWSUpstreamPool) Set(channelID int, baseURL, apiKey string, conn *websocket.Conn) {
	if p == nil {
		return
	}
	p.mu.Lock()
	old := p.conn
	p.conn = conn
	p.channelID = channelID
	p.baseURL = baseURL
	p.apiKey = apiKey
	p.mu.Unlock()
	if old != nil && old != conn {
		_ = old.Close()
	}
}

// Invalidate closes and clears the current upstream WS connection if it matches
// target (or unconditionally when target == nil).
func (p *ResponsesWSUpstreamPool) Invalidate(target *websocket.Conn) {
	if p == nil {
		return
	}
	p.mu.Lock()
	if p.conn == nil || (target != nil && p.conn != target) {
		p.mu.Unlock()
		return
	}
	old := p.conn
	p.conn = nil
	p.channelID = 0
	p.baseURL = ""
	p.apiKey = ""
	p.mu.Unlock()
	_ = old.Close()
}

func (p *ResponsesWSUpstreamPool) WriteText(conn *websocket.Conn, payload []byte, timeout time.Duration) error {
	if conn == nil {
		return errors.New("upstream websocket connection is nil")
	}
	if timeout <= 0 {
		timeout = responsesWSDefaultWriteTimeout
	}
	p.writeMu.Lock()
	defer p.writeMu.Unlock()
	_ = conn.SetWriteDeadline(time.Now().Add(timeout))
	return conn.WriteMessage(websocket.TextMessage, payload)
}

func (p *ResponsesWSUpstreamPool) Close() {
	p.Invalidate(nil)
}

func (p *ResponsesWSUpstreamPool) IsDegraded(channelID int) bool {
	if p == nil || channelID <= 0 {
		return false
	}
	p.mu.Lock()
	defer p.mu.Unlock()
	return p.degradedChannels[channelID]
}

func (p *ResponsesWSUpstreamPool) MarkDegraded(channelID int) {
	if p == nil || channelID <= 0 {
		return
	}
	p.mu.Lock()
	defer p.mu.Unlock()
	p.degradedChannels[channelID] = true
}

func (p *ResponsesWSUpstreamPool) ActiveChannelID() int {
	if p == nil {
		return 0
	}
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.conn == nil {
		return 0
	}
	return p.channelID
}

// Short negative cache for channels whose upstream rejected WebSocket upgrade
// with an unsupported status (400/404/405/426/501) in "auto" mode.
var responsesWSChannelDegradeCache sync.Map // map[int]time.Time

func IsChannelWSAutoDegraded(channelID int) bool {
	if channelID <= 0 {
		return false
	}
	raw, ok := responsesWSChannelDegradeCache.Load(channelID)
	if !ok {
		return false
	}
	expiresAt, ok := raw.(time.Time)
	if !ok || time.Now().After(expiresAt) {
		responsesWSChannelDegradeCache.Delete(channelID)
		return false
	}
	return true
}

func MarkChannelWSAutoDegraded(channelID int) {
	if channelID <= 0 {
		return
	}
	responsesWSChannelDegradeCache.Store(channelID, time.Now().Add(responsesWSAutoDegradeCacheTTL))
}

func ResetChannelWSAutoDegradedForTest() {
	responsesWSChannelDegradeCache.Range(func(key, _ any) bool {
		responsesWSChannelDegradeCache.Delete(key)
		return true
	})
}

// ChannelSupportsNativeResponsesWS reports whether the channel's upstream API
// speaks native OpenAI/Codex Responses over WebSocket.
func ChannelSupportsNativeResponsesWS(info *relaycommon.RelayInfo) bool {
	if info == nil || info.ChannelMeta == nil {
		return false
	}
	switch info.ChannelType {
	case constant.ChannelTypeOpenAI, constant.ChannelTypeCodex, constant.ChannelTypeAzure:
		return true
	case constant.ChannelTypeOA2:
		return info.ChannelOtherSettings.OA2CodexEnabled || info.ChannelOtherSettings.OA2OpenAIEnabled
	case constant.ChannelTypeAdvancedCustom:
		if info.ChannelOtherSettings.AdvancedCustom == nil {
			return false
		}
		path := "/v1/responses"
		if info.RequestURLPath != "" {
			if idx := strings.Index(info.RequestURLPath, "?"); idx >= 0 {
				path = info.RequestURLPath[:idx]
			} else {
				path = info.RequestURLPath
			}
		}
		route, ok := info.ChannelOtherSettings.AdvancedCustom.MatchPathForModel(path, info.OriginModelName)
		if !ok {
			return false
		}
		conv := strings.TrimSpace(route.Converter)
		return conv == "" || conv == "none"
	default:
		return false
	}
}

// ShouldAutoDegradeWSDialError returns true when an upstream WebSocket dial
// failure indicates the upstream does not support Responses WebSocket upgrades
// (as opposed to auth/rate-limit/5xx/network failures that must surface or retry).
func ShouldAutoDegradeWSDialError(resp *http.Response, err error) bool {
	if resp == nil {
		return false
	}
	switch resp.StatusCode {
	case http.StatusBadRequest,
		http.StatusNotFound,
		http.StatusMethodNotAllowed,
		http.StatusUpgradeRequired,
		http.StatusNotImplemented:
		return true
	case http.StatusUnauthorized,
		http.StatusForbidden,
		http.StatusTooManyRequests:
		return false
	default:
		if resp.StatusCode >= 500 {
			return false
		}
		return errors.Is(err, websocket.ErrBadHandshake)
	}
}

type ResponsesWSTurnAttemptInput struct {
	ClientWriter    *ResponsesWSWriter
	BridgeWriter    *ResponsesWSSSEBridgeWriter
	UpstreamPool    *ResponsesWSUpstreamPool
	DialTimeout     time.Duration
	MaxFrameBytes   int64
	ReadTimeout     time.Duration
	IsGenerateFalse bool
	OmitInputField  bool
	IsAppendEvent   bool
	RawAppendFrame  []byte
}

type ResponsesWSTurnAttemptResult struct {
	Usage             *dto.Usage
	ResponseID        string
	HasOutputOrUsage  bool
	ErrorSentToClient bool
	ReplyStopped      bool
	APIError          *types.NewAPIError
}

// RelayResponsesWSTurnAttempt executes one channel attempt for a Responses
// WebSocket turn, choosing between native upstream WebSocket and HTTP/SSE
// degraded fallback while reusing PrepareResponsesOutbound and the requestplugin
// pipeline identically to HTTP POST /v1/responses.
func RelayResponsesWSTurnAttempt(c *gin.Context, info *relaycommon.RelayInfo, in ResponsesWSTurnAttemptInput) ResponsesWSTurnAttemptResult {
	info.IsStream = true
	info.DisablePing = true
	common.SetContextKey(c, constant.ContextKeyIsStream, true)

	if in.IsAppendEvent {
		return relayResponsesWSAppendAttempt(c, info, in)
	}

	prepared, apiErr := PrepareResponsesOutbound(c, info)
	if apiErr != nil {
		return ResponsesWSTurnAttemptResult{APIError: apiErr}
	}

	var jsonData []byte
	if prepared.PassThrough {
		var err error
		jsonData, err = readBoundedOutboundBody(prepared.PassBody, in.MaxFrameBytes)
		if err != nil {
			return ResponsesWSTurnAttemptResult{
				APIError: types.NewError(err, types.ErrorCodeReadRequestBodyFailed, types.ErrOptionWithSkipRetry()),
			}
		}
	} else {
		jsonData = prepared.JSONData
	}

	if in.IsGenerateFalse {
		var err error
		jsonData, err = sjson.SetBytes(jsonData, "generate", false)
		if err != nil {
			return ResponsesWSTurnAttemptResult{
				APIError: types.NewError(err, types.ErrorCodeConvertRequestFailed, types.ErrOptionWithSkipRetry()),
			}
		}
		if in.OmitInputField {
			if deleted, delErr := sjson.DeleteBytes(jsonData, "input"); delErr == nil {
				jsonData = deleted
			}
		}
	}

	wsMode := info.ChannelOtherSettings.NormalizedResponsesWebSocketMode()
	if wsMode == dto.ResponsesWSModeDisabled {
		return ResponsesWSTurnAttemptResult{
			APIError: types.NewErrorWithStatusCode(
				errors.New("responses WebSocket is disabled for this channel"),
				types.ErrorCode("responses_websocket_disabled_for_channel"),
				http.StatusForbidden,
				types.ErrOptionWithSkipRetry(),
			),
		}
	}

	canNative := ChannelSupportsNativeResponsesWS(info)
	tryNative := false
	switch wsMode {
	case dto.ResponsesWSModeNative:
		tryNative = true
	case dto.ResponsesWSModeHTTPFallback:
		tryNative = false
	default: // auto
		tryNative = canNative && !in.UpstreamPool.IsDegraded(info.ChannelId) && !IsChannelWSAutoDegraded(info.ChannelId)
	}

	if tryNative {
		upstreamConn, degraded, dialAPIErr := acquireUpstreamResponsesWS(c, prepared.Adaptor, info, wsMode, in)
		if dialAPIErr != nil {
			return ResponsesWSTurnAttemptResult{APIError: dialAPIErr}
		}
		if !degraded && upstreamConn != nil {
			wsPayload := jsonData
			if stripped, err := sjson.DeleteBytes(wsPayload, "stream"); err == nil {
				wsPayload = stripped
			}
			var err error
			wsPayload, err = sjson.SetBytes(wsPayload, "type", "response.create")
			if err != nil {
				return ResponsesWSTurnAttemptResult{
					APIError: types.NewError(err, types.ErrorCodeConvertRequestFailed, types.ErrOptionWithSkipRetry()),
				}
			}
			return executeNativeResponsesWSTurn(c, prepared.Adaptor, info, upstreamConn, wsPayload, in)
		}
	}

	// HTTP/SSE degraded fallback.
	if in.IsGenerateFalse {
		return ResponsesWSTurnAttemptResult{
			APIError: types.NewErrorWithStatusCode(
				errors.New("generate=false is only supported over native Responses WebSocket upstreams"),
				types.ErrorCode("unsupported_websocket_event"),
				http.StatusBadRequest,
				types.ErrOptionWithSkipRetry(),
			),
		}
	}

	return executeHTTPFallbackResponsesWSTurn(c, prepared.Adaptor, info, jsonData, in)
}

func relayResponsesWSAppendAttempt(c *gin.Context, info *relaycommon.RelayInfo, in ResponsesWSTurnAttemptInput) ResponsesWSTurnAttemptResult {
	info.InitChannelMeta(c)
	wsMode := info.ChannelOtherSettings.NormalizedResponsesWebSocketMode()
	if wsMode == dto.ResponsesWSModeDisabled {
		return ResponsesWSTurnAttemptResult{
			APIError: types.NewErrorWithStatusCode(
				errors.New("responses WebSocket is disabled for this channel"),
				types.ErrorCode("responses_websocket_disabled_for_channel"),
				http.StatusForbidden,
				types.ErrOptionWithSkipRetry(),
			),
		}
	}

	canNative := ChannelSupportsNativeResponsesWS(info)
	allowNative := wsMode == dto.ResponsesWSModeNative ||
		(wsMode == dto.ResponsesWSModeAuto && canNative && !in.UpstreamPool.IsDegraded(info.ChannelId) && !IsChannelWSAutoDegraded(info.ChannelId))
	if !allowNative {
		return ResponsesWSTurnAttemptResult{
			APIError: types.NewErrorWithStatusCode(
				errors.New("response.append is only supported over native Responses WebSocket upstreams"),
				types.ErrorCode("unsupported_websocket_event"),
				http.StatusBadRequest,
				types.ErrOptionWithSkipRetry(),
			),
		}
	}

	adaptor := GetAdaptor(info.ApiType)
	if adaptor == nil {
		return ResponsesWSTurnAttemptResult{
			APIError: types.NewError(fmt.Errorf("invalid api type: %d", info.ApiType), types.ErrorCodeInvalidApiType, types.ErrOptionWithSkipRetry()),
		}
	}
	adaptor.Init(info)

	upstreamConn, degraded, dialAPIErr := acquireUpstreamResponsesWS(c, adaptor, info, wsMode, in)
	if dialAPIErr != nil {
		return ResponsesWSTurnAttemptResult{APIError: dialAPIErr}
	}
	if degraded || upstreamConn == nil {
		return ResponsesWSTurnAttemptResult{
			APIError: types.NewErrorWithStatusCode(
				errors.New("response.append is only supported over native Responses WebSocket upstreams"),
				types.ErrorCode("unsupported_websocket_event"),
				http.StatusBadRequest,
				types.ErrOptionWithSkipRetry(),
			),
		}
	}
	return executeNativeResponsesWSTurn(c, adaptor, info, upstreamConn, in.RawAppendFrame, in)
}

func acquireUpstreamResponsesWS(
	c *gin.Context,
	adaptor channel.Adaptor,
	info *relaycommon.RelayInfo,
	wsMode string,
	in ResponsesWSTurnAttemptInput,
) (conn *websocket.Conn, degraded bool, apiErr *types.NewAPIError) {
	if existing := in.UpstreamPool.GetReusable(info.ChannelId, info.ChannelBaseUrl, info.ApiKey); existing != nil {
		return existing, false, nil
	}
	dialed, handshakeResp, err := channel.DialResponsesWebSocket(c.Request.Context(), adaptor, c, info, in.DialTimeout)
	if err != nil {
		if wsMode == dto.ResponsesWSModeAuto && ShouldAutoDegradeWSDialError(handshakeResp, err) {
			if handshakeResp != nil && handshakeResp.Body != nil {
				_ = handshakeResp.Body.Close()
			}
			in.UpstreamPool.MarkDegraded(info.ChannelId)
			MarkChannelWSAutoDegraded(info.ChannelId)
			return nil, true, nil
		}
		if handshakeResp != nil {
			apiErr = service.RelayErrorHandler(c, handshakeResp, false)
			service.ResetStatusCode(apiErr, c.GetString("status_code_mapping"))
			return nil, false, apiErr
		}
		return nil, false, types.NewOpenAIError(err, types.ErrorCodeDoRequestFailed, http.StatusBadGateway)
	}
	if handshakeResp != nil && handshakeResp.Body != nil {
		_ = handshakeResp.Body.Close()
	}
	in.UpstreamPool.Set(info.ChannelId, info.ChannelBaseUrl, info.ApiKey, dialed)
	return dialed, false, nil
}

func executeNativeResponsesWSTurn(
	c *gin.Context,
	adaptor channel.Adaptor,
	info *relaycommon.RelayInfo,
	upstreamConn *websocket.Conn,
	wsPayload []byte,
	in ResponsesWSTurnAttemptInput,
) ResponsesWSTurnAttemptResult {
	info.Transport = ResponsesWSTransportNative
	info.StreamStatus = relaycommon.NewStreamStatus()

	reused := in.UpstreamPool.GetReusable(info.ChannelId, info.ChannelBaseUrl, info.ApiKey) == upstreamConn
	if err := in.UpstreamPool.WriteText(upstreamConn, wsPayload, responsesWSDefaultWriteTimeout); err != nil {
		in.UpstreamPool.Invalidate(upstreamConn)
		if !reused {
			return ResponsesWSTurnAttemptResult{
				APIError: types.NewOpenAIError(err, types.ErrorCodeDoRequestFailed, http.StatusBadGateway),
			}
		}
		// Stale pooled connection: dial a fresh connection once before failing the attempt.
		freshConn, handshakeResp, dialErr := channel.DialResponsesWebSocket(c.Request.Context(), adaptor, c, info, in.DialTimeout)
		if dialErr != nil {
			if handshakeResp != nil {
				apiErr := service.RelayErrorHandler(c, handshakeResp, false)
				service.ResetStatusCode(apiErr, c.GetString("status_code_mapping"))
				return ResponsesWSTurnAttemptResult{APIError: apiErr}
			}
			return ResponsesWSTurnAttemptResult{
				APIError: types.NewOpenAIError(dialErr, types.ErrorCodeDoRequestFailed, http.StatusBadGateway),
			}
		}
		if handshakeResp != nil && handshakeResp.Body != nil {
			_ = handshakeResp.Body.Close()
		}
		in.UpstreamPool.Set(info.ChannelId, info.ChannelBaseUrl, info.ApiKey, freshConn)
		upstreamConn = freshConn
		if writeErr := in.UpstreamPool.WriteText(upstreamConn, wsPayload, responsesWSDefaultWriteTimeout); writeErr != nil {
			in.UpstreamPool.Invalidate(upstreamConn)
			return ResponsesWSTurnAttemptResult{
				APIError: types.NewOpenAIError(writeErr, types.ErrorCodeDoRequestFailed, http.StatusBadGateway),
			}
		}
	}

	readLimit := max(in.MaxFrameBytes*4, int64(responsesWSMinUpstreamReadLimit))
	upstreamConn.SetReadLimit(readLimit)

	readTimeout := in.ReadTimeout
	if readTimeout < responsesWSMinUpstreamReadTimeout {
		readTimeout = responsesWSMinUpstreamReadTimeout
	}

	// Watcher unblocks ReadMessage immediately when the turn context is cancelled
	// (client disconnect, max connection duration, or reply plugin stop).
	readDone := make(chan struct{})
	var watchWG sync.WaitGroup
	watchWG.Add(1)
	go func() {
		defer watchWG.Done()
		select {
		case <-c.Request.Context().Done():
			in.UpstreamPool.Invalidate(upstreamConn)
		case <-readDone:
		}
	}()
	defer func() {
		close(readDone)
		watchWG.Wait()
	}()

	tracker := openai.NewResponsesStreamEventTracker(info)

	for {
		_ = upstreamConn.SetReadDeadline(time.Now().Add(readTimeout))
		msgType, payload, readErr := upstreamConn.ReadMessage()
		if readErr != nil {
			in.UpstreamPool.Invalidate(upstreamConn)
			if in.BridgeWriter.ReplyStopped() {
				info.StreamStatus.SetEndReason(relaycommon.StreamEndReasonHandlerStop, nil)
				return ResponsesWSTurnAttemptResult{
					Usage:            tracker.FinalizeUsage(),
					ResponseID:       firstNonEmpty(tracker.ResponseID(), in.BridgeWriter.ResponseID()),
					HasOutputOrUsage: tracker.HasOutputOrUsage(),
					ReplyStopped:     true,
				}
			}
			if ctxErr := c.Request.Context().Err(); ctxErr != nil {
				info.StreamStatus.SetEndReason(relaycommon.StreamEndReasonClientGone, ctxErr)
				return ResponsesWSTurnAttemptResult{
					Usage:             tracker.FinalizeUsage(),
					ResponseID:        firstNonEmpty(tracker.ResponseID(), in.BridgeWriter.ResponseID()),
					HasOutputOrUsage:  tracker.HasOutputOrUsage(),
					ErrorSentToClient: true,
					APIError:          types.NewOpenAIError(ctxErr, types.ErrorCodeDoRequestFailed, http.StatusRequestTimeout, types.ErrOptionWithSkipRetry()),
				}
			}
			info.StreamStatus.RecordError(readErr.Error())
			info.StreamStatus.SetEndReason(relaycommon.StreamEndReasonScannerErr, readErr)
			if tracker.HasOutputOrUsage() || in.BridgeWriter.EmittedCount() > 0 {
				apiErr := types.NewOpenAIError(
					fmt.Errorf("upstream websocket closed unexpectedly: %w", readErr),
					types.ErrorCode("upstream_connection_closed"),
					http.StatusBadGateway,
					types.ErrOptionWithSkipRetry(),
				)
				return ResponsesWSTurnAttemptResult{
					Usage:            tracker.FinalizeUsage(),
					ResponseID:       firstNonEmpty(tracker.ResponseID(), in.BridgeWriter.ResponseID()),
					HasOutputOrUsage: tracker.HasOutputOrUsage(),
					APIError:         apiErr,
				}
			}
			return ResponsesWSTurnAttemptResult{
				APIError: types.NewOpenAIError(readErr, types.ErrorCodeDoRequestFailed, http.StatusBadGateway),
			}
		}

		if msgType != websocket.TextMessage && msgType != websocket.BinaryMessage {
			continue
		}

		info.ReceivedResponseCount++
		rawStr := string(payload)
		tracked, trackErr := tracker.ProcessEvent(c, rawStr)
		if trackErr != nil {
			logger.LogWarn(c, "responses ws: failed to inspect upstream frame: "+trackErr.Error())
		}

		if tracked.IsError {
			upstreamErr := parseUpstreamWSError(payload)
			service.ResetStatusCode(upstreamErr, c.GetString("status_code_mapping"))
			// If nothing has been emitted to the client yet and the status is retryable,
			// let the channel retry loop handle another channel without leaking the error frame.
			if in.BridgeWriter.EmittedCount() == 0 && !tracker.HasOutputOrUsage() && isRetryableWSErrorStatus(upstreamErr.StatusCode) {
				in.UpstreamPool.Invalidate(upstreamConn)
				return ResponsesWSTurnAttemptResult{
					APIError: upstreamErr,
				}
			}
			// Forward upstream error frame verbatim (with response model rewrite) so
			// exact OpenAI/Codex error fields reach the client once.
			outStr := service.RewriteResponseModelNameString(c, rawStr)
			in.BridgeWriter.NotifyBeforeTerminal()
			_ = in.ClientWriter.WriteText([]byte(outStr))
			info.StreamStatus.RecordError(upstreamErr.Error())
			info.StreamStatus.SetEndReason(relaycommon.StreamEndReasonHandlerStop, upstreamErr)
			upstreamErr = types.NewOpenAIError(
				upstreamErr.Err,
				upstreamErr.GetErrorCode(),
				upstreamErr.StatusCode,
				types.ErrOptionWithSkipRetry(),
			)
			return ResponsesWSTurnAttemptResult{
				Usage:             tracker.FinalizeUsage(),
				ResponseID:        firstNonEmpty(tracker.ResponseID(), in.BridgeWriter.ResponseID()),
				HasOutputOrUsage:  tracker.HasOutputOrUsage(),
				ErrorSentToClient: true,
				APIError:          upstreamErr,
			}
		}

		outStr := service.RewriteResponseModelNameString(c, rawStr)
		var sseBuf bytes.Buffer
		if tracked.Event.Type != "" {
			sseBuf.WriteString("event: ")
			sseBuf.WriteString(tracked.Event.Type)
			sseBuf.WriteByte('\n')
		}
		sseBuf.WriteString("data: ")
		sseBuf.WriteString(outStr)
		sseBuf.WriteString("\n\n")
		_, writeErr := c.Writer.Write(sseBuf.Bytes())
		c.Writer.Flush()

		if in.BridgeWriter.ReplyStopped() {
			in.UpstreamPool.Invalidate(upstreamConn)
			info.StreamStatus.SetEndReason(relaycommon.StreamEndReasonHandlerStop, nil)
			return ResponsesWSTurnAttemptResult{
				Usage:            tracker.FinalizeUsage(),
				ResponseID:       firstNonEmpty(tracker.ResponseID(), in.BridgeWriter.ResponseID()),
				HasOutputOrUsage: tracker.HasOutputOrUsage(),
				ReplyStopped:     true,
			}
		}
		if writeErr != nil || in.BridgeWriter.WriteErr() != nil {
			in.UpstreamPool.Invalidate(upstreamConn)
			err := writeErr
			if err == nil {
				err = in.BridgeWriter.WriteErr()
			}
			info.StreamStatus.SetEndReason(relaycommon.StreamEndReasonClientGone, err)
			return ResponsesWSTurnAttemptResult{
				Usage:             tracker.FinalizeUsage(),
				ResponseID:        firstNonEmpty(tracker.ResponseID(), in.BridgeWriter.ResponseID()),
				HasOutputOrUsage:  tracker.HasOutputOrUsage(),
				ErrorSentToClient: true,
				APIError:          types.NewOpenAIError(err, types.ErrorCodeDoRequestFailed, http.StatusRequestTimeout, types.ErrOptionWithSkipRetry()),
			}
		}

		if tracked.IsTerminal {
			info.StreamStatus.SetEndReason(relaycommon.StreamEndReasonDone, nil)
			// Reset deadline so idle pooled upstream connection is not prematurely timed out
			// before the next turn sets a fresh deadline.
			_ = upstreamConn.SetReadDeadline(time.Time{})
			return ResponsesWSTurnAttemptResult{
				Usage:            tracker.FinalizeUsage(),
				ResponseID:       firstNonEmpty(tracker.ResponseID(), in.BridgeWriter.ResponseID()),
				HasOutputOrUsage: tracker.HasOutputOrUsage(),
			}
		}
	}
}

func executeHTTPFallbackResponsesWSTurn(
	c *gin.Context,
	adaptor channel.Adaptor,
	info *relaycommon.RelayInfo,
	jsonData []byte,
	in ResponsesWSTurnAttemptInput,
) ResponsesWSTurnAttemptResult {
	info.Transport = ResponsesWSTransportHTTPFallback
	info.IsStream = true
	info.DisablePing = true
	common.SetContextKey(c, constant.ContextKeyIsStream, true)

	if info.ApiType != constant.APITypeGemini && info.ApiType != constant.APITypeVertexAi && info.GetFinalRequestRelayFormat() != types.RelayFormatGemini {
		var err error
		jsonData, err = sjson.SetBytes(jsonData, "stream", true)
		if err != nil {
			return ResponsesWSTurnAttemptResult{
				APIError: types.NewError(err, types.ErrorCodeConvertRequestFailed, types.ErrOptionWithSkipRetry()),
			}
		}
	}

	body, size, closer, err := relaycommon.NewOutboundJSONBody(jsonData)
	if err != nil {
		return ResponsesWSTurnAttemptResult{
			APIError: types.NewError(err, types.ErrorCodeConvertRequestFailed, types.ErrOptionWithSkipRetry()),
		}
	}
	defer closer.Close()
	info.UpstreamRequestBodySize = size

	resp, err := adaptor.DoRequest(c, info, body)
	if err != nil {
		return ResponsesWSTurnAttemptResult{
			APIError: types.NewOpenAIError(err, types.ErrorCodeDoRequestFailed, http.StatusInternalServerError),
		}
	}
	statusCodeMappingStr := c.GetString("status_code_mapping")
	httpResp, _ := resp.(*http.Response)
	if httpResp != nil && httpResp.StatusCode != http.StatusOK {
		apiErr := service.RelayErrorHandler(c, httpResp, false)
		service.ResetStatusCode(apiErr, statusCodeMappingStr)
		return ResponsesWSTurnAttemptResult{APIError: apiErr}
	}

	usageAny, apiErr := adaptor.DoResponse(c, httpResp, info)
	usageDto, _ := usageAny.(*dto.Usage)
	hasOutputOrUsage := in.BridgeWriter.EmittedCount() > 0 ||
		(usageDto != nil && (usageDto.PromptTokens > 0 || usageDto.CompletionTokens > 0 || usageDto.TotalTokens > 0))

	if apiErr != nil {
		service.ResetStatusCode(apiErr, statusCodeMappingStr)
		if in.BridgeWriter.EmittedCount() > 0 {
			apiErr = types.NewOpenAIError(apiErr.Err, apiErr.GetErrorCode(), apiErr.StatusCode, types.ErrOptionWithSkipRetry())
		}
		return ResponsesWSTurnAttemptResult{
			Usage:            usageDto,
			ResponseID:       in.BridgeWriter.ResponseID(),
			HasOutputOrUsage: hasOutputOrUsage,
			ReplyStopped:     in.BridgeWriter.ReplyStopped(),
			APIError:         apiErr,
		}
	}

	return ResponsesWSTurnAttemptResult{
		Usage:            usageDto,
		ResponseID:       in.BridgeWriter.ResponseID(),
		HasOutputOrUsage: hasOutputOrUsage,
		ReplyStopped:     in.BridgeWriter.ReplyStopped(),
	}
}

func readBoundedOutboundBody(r io.Reader, maxBytes int64) ([]byte, error) {
	if r == nil {
		return nil, errors.New("empty request body")
	}
	if maxBytes <= 0 {
		maxBytes = 4 * 1024 * 1024
	}
	data, err := io.ReadAll(io.LimitReader(r, maxBytes+1))
	if err != nil {
		return nil, err
	}
	if int64(len(data)) > maxBytes {
		return nil, common.ErrRequestBodyTooLarge
	}
	return data, nil
}

func parseUpstreamWSError(payload []byte) *types.NewAPIError {
	status := int(gjson.GetBytes(payload, "status").Int())
	if status < 400 || status > 599 {
		status = http.StatusBadRequest
	}
	errObj := gjson.GetBytes(payload, "error")
	if !errObj.IsObject() {
		return types.NewOpenAIError(errors.New(string(payload)), types.ErrorCodeBadResponseStatusCode, status)
	}
	oaiErr := types.OpenAIError{
		Message: errObj.Get("message").String(),
		Type:    errObj.Get("type").String(),
		Param:   errObj.Get("param").String(),
		Code:    errObj.Get("code").Value(),
	}
	if oaiErr.Message == "" {
		oaiErr.Message = "upstream websocket error"
	}
	if oaiErr.Type == "" {
		oaiErr.Type = "upstream_error"
	}
	return types.WithOpenAIError(oaiErr, status)
}

func isRetryableWSErrorStatus(status int) bool {
	return status == http.StatusTooManyRequests || status >= 500
}

func firstNonEmpty(a, b string) string {
	if strings.TrimSpace(a) != "" {
		return a
	}
	return b
}
