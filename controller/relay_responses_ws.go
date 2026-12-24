package controller

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/constant"
	"github.com/QuantumNous/new-api/dto"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/logger"
	"github.com/QuantumNous/new-api/middleware"
	"github.com/QuantumNous/new-api/model"
	perfmetrics "github.com/QuantumNous/new-api/pkg/perf_metrics"
	"github.com/QuantumNous/new-api/relay"
	relaycommon "github.com/QuantumNous/new-api/relay/common"
	"github.com/QuantumNous/new-api/relay/helper"
	"github.com/QuantumNous/new-api/relay/requestplugin"
	"github.com/QuantumNous/new-api/service"
	"github.com/QuantumNous/new-api/setting"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/QuantumNous/new-api/setting/ratio_setting"
	"github.com/QuantumNous/new-api/types"

	"github.com/bytedance/gopkg/util/gopool"
	"github.com/gin-gonic/gin"
	"github.com/go-redis/redis/v8"
	"github.com/gorilla/websocket"
	"github.com/tidwall/gjson"
	"github.com/tidwall/sjson"
)

const (
	responsesWSRedisTimeout    = 3 * time.Second
	responsesWSMaxChannelSkips = 32
)

var responsesWSUpgrader = websocket.Upgrader{
	CheckOrigin: func(r *http.Request) bool {
		return true
	},
}

var (
	inMemoryResponsesWSConnMu     sync.Mutex
	inMemoryResponsesWSConnCounts = make(map[int]int)
)

var acquireResponsesWSConnScript = redis.NewScript(`
redis.replicate_commands()
local key = KEYS[1]
local member, lease, limit = ARGV[1], tonumber(ARGV[2]), tonumber(ARGV[3])
local clock = redis.call('TIME')
local now = clock[1] * 1000 + math.floor(clock[2] / 1000)
redis.call('ZREMRANGEBYSCORE', key, '-inf', now)
if redis.call('ZCARD', key) >= limit then
  return 0
end
redis.call('ZADD', key, now + lease, member)
redis.call('PEXPIRE', key, lease * 2)
return 1
`)

// AcquireResponsesWSConn acquires a per-user WebSocket connection slot.
// When Redis is enabled it uses a ZSET lease with a safety TTL so crashed nodes
// never permanently leak slots; otherwise it tracks counts in memory.
// Callers must always invoke the returned release func via defer.
func AcquireResponsesWSConn(ctx context.Context, userID int, maxConns int) (func(), bool, error) {
	if maxConns <= 0 || userID <= 0 {
		return func() {}, true, nil
	}
	if ctx != nil {
		if err := ctx.Err(); err != nil {
			return nil, false, err
		}
	}
	if !common.RedisEnabled || common.RDB == nil {
		inMemoryResponsesWSConnMu.Lock()
		if inMemoryResponsesWSConnCounts[userID] >= maxConns {
			inMemoryResponsesWSConnMu.Unlock()
			return nil, false, nil
		}
		inMemoryResponsesWSConnCounts[userID]++
		inMemoryResponsesWSConnMu.Unlock()

		var once sync.Once
		return func() {
			once.Do(func() {
				inMemoryResponsesWSConnMu.Lock()
				if cur := inMemoryResponsesWSConnCounts[userID]; cur <= 1 {
					delete(inMemoryResponsesWSConnCounts, userID)
				} else {
					inMemoryResponsesWSConnCounts[userID] = cur - 1
				}
				inMemoryResponsesWSConnMu.Unlock()
			})
		}, true, nil
	}

	cfg := operation_setting.GetResponsesWSSetting()
	lease := cfg.MaxConnDuration() + time.Minute
	if lease < 2*time.Minute {
		lease = 2 * time.Minute
	}
	key := fmt.Sprintf("responses_ws:conn:%d", userID)
	member := common.GetUUID()
	baseCtx := ctx
	if baseCtx == nil {
		baseCtx = context.Background()
	}
	acquireCtx, cancel := context.WithTimeout(baseCtx, responsesWSRedisTimeout)
	allowed, err := acquireResponsesWSConnScript.Run(acquireCtx, common.RDB, []string{key}, member, lease.Milliseconds(), maxConns).Int()
	cancel()
	if err != nil {
		return nil, false, err
	}
	if allowed == 0 {
		return nil, false, nil
	}

	var once sync.Once
	return func() {
		once.Do(func() {
			cleanupCtx, done := context.WithTimeout(context.Background(), responsesWSRedisTimeout)
			if remErr := common.RDB.ZRem(cleanupCtx, key, member).Err(); remErr != nil {
				common.SysError(fmt.Sprintf("responses ws conn lease release: user=%d, error=%v", userID, remErr))
			}
			done()
		})
	}, true, nil
}

// ResponsesWSSessionConfig holds duration-typed limits for a single Responses
// WebSocket session so production code reads ResponsesWSSetting and tests can
// exercise sub-second timeouts deterministically.
type ResponsesWSSessionConfig struct {
	MaxConcurrentTurnsPerConn int
	MaxFrameBytes             int64
	ReadTimeout               time.Duration
	IdleTimeout               time.Duration
	MaxConnDuration           time.Duration
	PingInterval              time.Duration
	PongTimeout               time.Duration
	UpstreamDialTimeout       time.Duration
}

func responsesWSSessionConfigFromSetting(cfg operation_setting.ResponsesWSSetting) ResponsesWSSessionConfig {
	return ResponsesWSSessionConfig{
		MaxConcurrentTurnsPerConn: cfg.MaxConcurrentTurnsPerConn,
		MaxFrameBytes:             cfg.MaxFrameBytes,
		ReadTimeout:               cfg.ReadTimeout(),
		IdleTimeout:               cfg.IdleTimeout(),
		MaxConnDuration:           cfg.MaxConnDuration(),
		PingInterval:              cfg.PingInterval(),
		PongTimeout:               cfg.PongTimeout(),
		UpstreamDialTimeout:       cfg.UpstreamDialTimeout(),
	}
}

// RelayResponsesWebSocket handles GET /v1/responses WebSocket upgrades for
// OpenAI/Codex Responses over WebSocket.
func RelayResponsesWebSocket(c *gin.Context) {
	// 1. Require WebSocket upgrade headers; plain HTTP GET returns 405 without upgrading.
	if !isWebSocketUpgradeRequest(c.Request) {
		writeResponsesWSPreUpgradeError(c, http.StatusMethodNotAllowed, "invalid_request_error", "method_not_allowed",
			"GET /v1/responses requires a WebSocket upgrade (Upgrade: websocket)")
		return
	}

	// 2. Check feature toggle.
	cfg := operation_setting.GetResponsesWSSetting()
	if !cfg.Enabled {
		writeResponsesWSPreUpgradeError(c, http.StatusServiceUnavailable, "server_error", "responses_websocket_disabled",
			"Responses WebSocket is currently disabled")
		return
	}

	// 3. Risk control check (IP/UA blacklist).
	if riskErr := service.CheckRequestRisk(c); riskErr != nil {
		writeResponsesWSPreUpgradeError(c, http.StatusForbidden, "access_denied", string(types.ErrorCodeAccessDenied),
			i18n.T(c, i18n.MsgRiskControlBlocked))
		return
	}

	// 4. Optional ?model=... handshake pre-check against token model limits.
	if modelParam := strings.TrimSpace(c.Query("model")); modelParam != "" {
		if limitErr := checkResponsesWSTokenModelLimit(c, modelParam); limitErr != nil {
			writeResponsesWSPreUpgradeError(c, limitErr.StatusCode, "invalid_request_error", string(limitErr.GetErrorCode()), limitErr.Error())
			return
		}
	}

	// 5. Enforce per-user concurrent WS connection limit BEFORE upgrading.
	userID := c.GetInt("id")
	releaseConn, allowed, limitErr := AcquireResponsesWSConn(c.Request.Context(), userID, cfg.MaxConnsPerUser)
	if limitErr != nil {
		writeResponsesWSPreUpgradeError(c, http.StatusInternalServerError, "server_error", "rate_limit_check_failed",
			"failed to acquire WebSocket connection slot")
		return
	}
	if !allowed {
		writeResponsesWSPreUpgradeError(c, http.StatusTooManyRequests, "invalid_request_error", "too_many_websocket_connections",
			fmt.Sprintf("maximum concurrent WebSocket connections (%d) exceeded for this user", cfg.MaxConnsPerUser))
		return
	}
	defer releaseConn()

	// 6. All pre-upgrade checks passed — upgrade to WebSocket.
	clientConn, err := responsesWSUpgrader.Upgrade(c.Writer, c.Request, nil)
	if err != nil {
		logger.LogWarn(c, "responses ws upgrade failed: "+err.Error())
		return
	}
	defer clientConn.Close()

	serveResponsesWSSession(c, clientConn, responsesWSSessionConfigFromSetting(cfg))
}

func isWebSocketUpgradeRequest(r *http.Request) bool {
	if r == nil {
		return false
	}
	if !strings.EqualFold(strings.TrimSpace(r.Header.Get("Upgrade")), "websocket") {
		return false
	}
	for _, val := range r.Header.Values("Connection") {
		for token := range strings.SplitSeq(val, ",") {
			if strings.EqualFold(strings.TrimSpace(token), "upgrade") {
				return true
			}
		}
	}
	return false
}

func writeResponsesWSPreUpgradeError(c *gin.Context, status int, errType, code, message string) {
	reqID := c.GetString(common.RequestIdKey)
	if reqID != "" {
		message = common.MessageWithRequestId(message, reqID)
	}
	c.AbortWithStatusJSON(status, gin.H{
		"error": types.OpenAIError{
			Message: message,
			Type:    errType,
			Code:    code,
		},
	})
}

func checkResponsesWSTokenModelLimit(c *gin.Context, modelName string) *types.NewAPIError {
	if !common.GetContextKeyBool(c, constant.ContextKeyTokenModelLimitEnabled) {
		return nil
	}
	raw, ok := common.GetContextKey(c, constant.ContextKeyTokenModelLimit)
	if !ok {
		return types.NewErrorWithStatusCode(
			errors.New(i18n.T(c, i18n.MsgDistributorTokenNoModelAccess)),
			types.ErrorCodeAccessDenied,
			http.StatusForbidden,
			types.ErrOptionWithSkipRetry(),
		)
	}
	tokenModelLimit, ok := raw.(map[string]bool)
	if !ok {
		tokenModelLimit = map[string]bool{}
	}
	matchName := ratio_setting.FormatMatchingModelName(modelName)
	if _, allowed := tokenModelLimit[matchName]; !allowed {
		return types.NewErrorWithStatusCode(
			errors.New(i18n.T(c, i18n.MsgDistributorTokenModelForbidden, map[string]any{"Model": modelName})),
			types.ErrorCodeAccessDenied,
			http.StatusForbidden,
			types.ErrOptionWithSkipRetry(),
		)
	}
	return nil
}

type responsesWSSession struct {
	handshakeCtx *gin.Context
	clientConn   *websocket.Conn
	clientWriter *relay.ResponsesWSWriter
	upstreamPool *relay.ResponsesWSUpstreamPool
	cfg          ResponsesWSSessionConfig
	connID       string
	connStart    time.Time
	connCtx      context.Context
	cancelConn   context.CancelFunc

	deadlineMu    sync.Mutex
	idleDeadline  time.Time
	pongDeadline  time.Time
	inFlight      int
	activeReading bool
	turnCounter   int

	stateMu            sync.Mutex
	settleMu           sync.Mutex
	responseChannelMap map[string]int
	lastModel          string
}

func serveResponsesWSSession(handshakeCtx *gin.Context, clientConn *websocket.Conn, cfg ResponsesWSSessionConfig) {
	if cfg.MaxConcurrentTurnsPerConn <= 0 {
		cfg.MaxConcurrentTurnsPerConn = operation_setting.DefaultResponsesWSMaxConcurrentTurns
	}
	if cfg.MaxFrameBytes <= 0 {
		cfg.MaxFrameBytes = operation_setting.DefaultResponsesWSMaxFrameBytes
	}
	if cfg.ReadTimeout <= 0 {
		cfg.ReadTimeout = time.Duration(operation_setting.DefaultResponsesWSReadTimeoutSec) * time.Second
	}
	if cfg.IdleTimeout <= 0 {
		cfg.IdleTimeout = time.Duration(operation_setting.DefaultResponsesWSIdleTimeoutSec) * time.Second
	}
	if cfg.MaxConnDuration <= 0 {
		cfg.MaxConnDuration = time.Duration(operation_setting.DefaultResponsesWSMaxConnDurationSec) * time.Second
	}
	if cfg.PingInterval <= 0 {
		cfg.PingInterval = time.Duration(operation_setting.DefaultResponsesWSPingIntervalSec) * time.Second
	}
	if cfg.PongTimeout <= 0 {
		cfg.PongTimeout = time.Duration(operation_setting.DefaultResponsesWSPongTimeoutSec) * time.Second
	}
	if cfg.UpstreamDialTimeout <= 0 {
		cfg.UpstreamDialTimeout = time.Duration(operation_setting.DefaultResponsesWSUpstreamDialSec) * time.Second
	}

	parentCtx := context.Background()
	if handshakeCtx != nil && handshakeCtx.Request != nil {
		parentCtx = handshakeCtx.Request.Context()
	}
	connCtx, cancelConn := context.WithCancel(parentCtx)
	now := time.Now()

	session := &responsesWSSession{
		handshakeCtx:       handshakeCtx,
		clientConn:         clientConn,
		clientWriter:       relay.NewResponsesWSWriter(clientConn, 30*time.Second),
		upstreamPool:       relay.NewResponsesWSUpstreamPool(),
		cfg:                cfg,
		connID:             "ws_" + common.GetUUID(),
		connStart:          now,
		connCtx:            connCtx,
		cancelConn:         cancelConn,
		idleDeadline:       now.Add(cfg.IdleTimeout),
		responseChannelMap: make(map[string]int),
	}

	// Hard frame-size limit enforced before buffering; oversized frames trigger WS Close 1009.
	clientConn.SetReadLimit(cfg.MaxFrameBytes)
	clientConn.SetPongHandler(func(_ string) error {
		session.deadlineMu.Lock()
		session.pongDeadline = time.Time{}
		session.applyReadDeadlineLocked(time.Now())
		session.deadlineMu.Unlock()
		return nil
	})
	session.deadlineMu.Lock()
	session.applyReadDeadlineLocked(now)
	session.deadlineMu.Unlock()

	var heartbeatWG sync.WaitGroup
	var turnWG sync.WaitGroup

	heartbeatWG.Add(1)
	go func() {
		defer heartbeatWG.Done()
		session.runHeartbeatLoop()
	}()

	// Client reader loop runs on the handler goroutine so concurrent frames,
	// pongs, oversized frames, and client disconnects are observed immediately
	// even while a turn is streaming.
	for {
		session.deadlineMu.Lock()
		session.activeReading = false
		session.applyReadDeadlineLocked(time.Now())
		session.deadlineMu.Unlock()

		msgType, reader, err := clientConn.NextReader()
		if err != nil {
			if errors.Is(err, websocket.ErrReadLimit) {
				gracefulCloseAfterReadLimit(clientConn)
			}
			break
		}

		// Tighten deadline while reading frame body to defend against slow-frame stalls.
		session.deadlineMu.Lock()
		session.activeReading = true
		session.applyReadDeadlineLocked(time.Now())
		session.deadlineMu.Unlock()

		payload, readErr := io.ReadAll(reader)

		now = time.Now()
		session.deadlineMu.Lock()
		session.activeReading = false
		session.idleDeadline = now.Add(cfg.IdleTimeout)
		session.pongDeadline = time.Time{}
		session.applyReadDeadlineLocked(now)
		session.deadlineMu.Unlock()

		if readErr != nil {
			if errors.Is(readErr, websocket.ErrReadLimit) {
				gracefulCloseAfterReadLimit(clientConn)
			}
			break
		}
		if msgType != websocket.TextMessage && msgType != websocket.BinaryMessage {
			continue
		}

		if !gjson.ValidBytes(payload) || !gjson.ParseBytes(payload).IsObject() {
			_ = session.clientWriter.WriteError(
				http.StatusBadRequest,
				"invalid_request_error",
				"invalid_event_type",
				"Responses WebSocket messages must have type response.create",
			)
			continue
		}

		eventType := strings.TrimSpace(gjson.GetBytes(payload, "type").String())
		if eventType != "response.create" && eventType != "response.append" {
			_ = session.clientWriter.WriteError(
				http.StatusBadRequest,
				"invalid_request_error",
				"invalid_event_type",
				"Responses WebSocket messages must have type response.create",
			)
			continue
		}

		session.deadlineMu.Lock()
		if session.inFlight >= cfg.MaxConcurrentTurnsPerConn {
			session.deadlineMu.Unlock()
			_ = session.clientWriter.WriteError(
				http.StatusConflict,
				"invalid_request_error",
				"active_response_in_progress",
				"A response is already in progress on this connection",
			)
			continue
		}
		session.inFlight++
		session.turnCounter++
		turnIndex := session.turnCounter
		session.applyReadDeadlineLocked(time.Now())
		session.deadlineMu.Unlock()

		frameCopy := append([]byte(nil), payload...)
		turnWG.Add(1)
		go func(idx int, evType string, raw []byte) {
			var releaseSlotOnce sync.Once
			releaseActiveSlot := func() {
				releaseSlotOnce.Do(func() {
					now := time.Now()
					session.deadlineMu.Lock()
					session.inFlight--
					session.idleDeadline = now.Add(cfg.IdleTimeout)
					session.applyReadDeadlineLocked(now)
					session.deadlineMu.Unlock()
				})
			}
			defer func() {
				if r := recover(); r != nil {
					common.SysError(fmt.Sprintf("responses ws turn panic: %v", r))
					_ = session.clientWriter.WriteError(http.StatusInternalServerError, "server_error", "internal_error", "internal server error")
				}
				releaseActiveSlot()
				turnWG.Done()
			}()
			session.runTurn(idx, evType, raw, releaseActiveSlot)
		}(turnIndex, eventType, frameCopy)
	}

	cancelConn()
	session.upstreamPool.Close()
	_ = clientConn.Close()
	heartbeatWG.Wait()
	turnWG.Wait()
}

func (s *responsesWSSession) applyReadDeadlineLocked(now time.Time) {
	var deadline time.Time
	switch {
	case s.activeReading:
		deadline = now.Add(s.cfg.ReadTimeout)
	case s.inFlight == 0:
		deadline = s.idleDeadline
	default:
		// While a turn is in-flight, keep the client reader alive for up to
		// max(IdleTimeout, ReadTimeout) unless tightened by PongTimeout.
		deadline = now.Add(max(s.cfg.IdleTimeout, s.cfg.ReadTimeout))
	}
	if !s.pongDeadline.IsZero() && (deadline.IsZero() || s.pongDeadline.Before(deadline)) {
		deadline = s.pongDeadline
	}
	_ = s.clientConn.SetReadDeadline(deadline)
}

func (s *responsesWSSession) runHeartbeatLoop() {
	pingTicker := time.NewTicker(s.cfg.PingInterval)
	defer pingTicker.Stop()

	maxConnTimer := time.NewTimer(s.cfg.MaxConnDuration)
	defer maxConnTimer.Stop()

	for {
		select {
		case <-s.connCtx.Done():
			return
		case <-maxConnTimer.C:
			_ = s.clientWriter.WriteError(
				http.StatusBadRequest,
				"invalid_request_error",
				"websocket_connection_limit_reached",
				"WebSocket connection duration limit reached",
			)
			_ = s.clientWriter.WriteClose(websocket.CloseNormalClosure, "websocket_connection_limit_reached")
			s.cancelConn()
			_ = s.clientConn.Close()
			return
		case <-pingTicker.C:
			now := time.Now()
			s.deadlineMu.Lock()
			idleExpired := s.inFlight == 0 && !now.Before(s.idleDeadline)
			s.deadlineMu.Unlock()
			if idleExpired {
				_ = s.clientWriter.WriteClose(websocket.CloseGoingAway, "idle_timeout")
				s.cancelConn()
				_ = s.clientConn.Close()
				return
			}
			if err := s.clientWriter.WritePing(); err != nil {
				s.cancelConn()
				_ = s.clientConn.Close()
				return
			}
			s.deadlineMu.Lock()
			s.pongDeadline = time.Now().Add(s.cfg.PongTimeout)
			s.applyReadDeadlineLocked(time.Now())
			s.deadlineMu.Unlock()
		}
	}
}

func (s *responsesWSSession) recordResponseChannel(responseID string, channelID int) {
	responseID = strings.TrimSpace(responseID)
	if responseID == "" || channelID <= 0 {
		return
	}
	s.stateMu.Lock()
	s.responseChannelMap[responseID] = channelID
	s.stateMu.Unlock()
}

func (s *responsesWSSession) channelForResponse(responseID string) (int, bool) {
	responseID = strings.TrimSpace(responseID)
	if responseID == "" {
		return 0, false
	}
	s.stateMu.Lock()
	chID, ok := s.responseChannelMap[responseID]
	s.stateMu.Unlock()
	return chID, ok
}

func (s *responsesWSSession) setLastModel(modelName string) {
	if strings.TrimSpace(modelName) == "" {
		return
	}
	s.stateMu.Lock()
	s.lastModel = modelName
	s.stateMu.Unlock()
}

func (s *responsesWSSession) getLastModel() string {
	s.stateMu.Lock()
	defer s.stateMu.Unlock()
	return s.lastModel
}

func (s *responsesWSSession) runTurn(turnIndex int, eventType string, rawFrame []byte, releaseActiveSlot func()) {
	// Wait briefly if the immediately preceding turn already delivered its
	// terminal event and is finishing post-stream billing settlement, so a fast
	// sequential client never observes stale quota or a spurious 409.
	s.settleMu.Lock()
	s.settleMu.Unlock()

	isAppendEvent := eventType == "response.append"
	isGenerateFalse := false
	omitInputField := false

	turnBody := rawFrame
	if stripped, err := sjson.DeleteBytes(turnBody, "type"); err == nil {
		turnBody = stripped
	}
	if !isAppendEvent {
		if gen := gjson.GetBytes(turnBody, "generate"); gen.Exists() && gen.Type == gjson.False {
			isGenerateFalse = true
			if !gjson.GetBytes(turnBody, "input").Exists() {
				omitInputField = true
				if withEmptyInput, err := sjson.SetRawBytes(turnBody, "input", []byte("[]")); err == nil {
					turnBody = withEmptyInput
				}
			}
		}
	}

	turnReqID := common.NewRequestId()
	turnCtx, cancelTurn := context.WithCancel(s.connCtx)
	defer cancelTurn()

	var settleLockMu sync.Mutex
	var settleLocked bool
	acquireSettleAndReleaseSlot := func() {
		settleLockMu.Lock()
		if !settleLocked {
			s.settleMu.Lock()
			settleLocked = true
		}
		settleLockMu.Unlock()
		releaseActiveSlot()
	}
	unlockSettleIfHeld := func() {
		settleLockMu.Lock()
		if settleLocked {
			settleLocked = false
			s.settleMu.Unlock()
		}
		settleLockMu.Unlock()
	}
	defer unlockSettleIfHeld()

	bridgeWriter := relay.NewResponsesWSSSEBridgeWriter(s.clientWriter)
	bridgeWriter.SetBeforeTerminalHook(acquireSettleAndReleaseSlot)
	c, storageErr := newResponsesWSTurnContext(s.handshakeCtx, turnCtx, bridgeWriter, turnBody, turnReqID)
	if storageErr != nil {
		acquireSettleAndReleaseSlot()
		_ = s.clientWriter.WriteError(http.StatusBadRequest, "invalid_request_error", string(types.ErrorCodeReadRequestBodyFailed), storageErr.Error())
		return
	}
	defer common.CleanupBodyStorage(c)

	var (
		turnErr           *types.NewAPIError
		relayInfo         *relaycommon.RelayInfo
		ingressRecord     []relaycommon.RequestPluginRecord
		errorSentToClient bool
		billingSettled    bool
		turnSucceeded     bool
	)

	// Registered first so requestplugin.Report runs LAST — after response emission,
	// finishReply, billing settlement, and consume/error log recording.
	defer func() {
		requestplugin.Report(c, types.RelayFormatOpenAIResponses, relayInfo, ingressRecord, turnErr)
	}()

	defer func() {
		if turnErr != nil && !errorSentToClient && s.connCtx.Err() == nil {
			acquireSettleAndReleaseSlot()
			_ = s.clientWriter.WriteAPIError(c, turnErr, turnReqID)
		}
	}()

	rawModel, modelConflictErr := extractModelFromWSTurnJSON(turnBody)
	if modelConflictErr != nil {
		turnErr = types.NewErrorWithStatusCode(modelConflictErr, types.ErrorCodeInvalidRequest, http.StatusBadRequest, types.ErrOptionWithSkipRetry())
		return
	}
	if isAppendEvent && rawModel == "" {
		rawModel = s.getLastModel()
	}
	if rawModel != "" {
		common.SetContextKey(c, constant.ContextKeyOriginalModel, rawModel)
	}

	// 1. Request plugin ingress runs before request parsing, token estimation, and billing.
	ingressSteps, ingRecord, ingressErr := requestplugin.Ingress(c, types.RelayFormatOpenAIResponses)
	ingressRecord = ingRecord
	if ingressErr != nil {
		ingressInfo := &relaycommon.RelayInfo{
			Transport:   relay.ResponsesWSTransportNative,
			WsTurnIndex: turnIndex,
			WsConnId:    s.connID,
		}
		ingressInfo.SetRequestPluginIngress(ingressSteps, ingressRecord)
		recordRequestPluginIngressErrorLog(c, ingressErr, ingressInfo)
		turnErr = ingressErr
		return
	}

	// Preserve c.Writer right after Ingress so requestplugin.Report's responseCapture
	// stays intact underneath per-attempt replyWriter wrappers.
	baseWriter := c.Writer

	// 2. Parse & validate request via unified Responses validator.
	var responsesReq *dto.OpenAIResponsesRequest
	if isAppendEvent {
		prevID := strings.TrimSpace(gjson.GetBytes(rawFrame, "previous_response_id").String())
		if rawModel == "" && s.upstreamPool.ActiveChannelID() == 0 {
			turnErr = types.NewErrorWithStatusCode(
				errors.New("response.append requires an active Responses WebSocket session or model"),
				types.ErrorCode("unsupported_websocket_event"),
				http.StatusBadRequest,
				types.ErrOptionWithSkipRetry(),
			)
			return
		}
		responsesReq = &dto.OpenAIResponsesRequest{
			Model:              rawModel,
			PreviousResponseID: prevID,
		}
	} else {
		reqObj, err := helper.GetAndValidateRequest(c, types.RelayFormatOpenAIResponses)
		if err != nil {
			if common.IsRequestBodyTooLargeError(err) || errors.Is(err, common.ErrRequestBodyTooLarge) {
				turnErr = types.NewErrorWithStatusCode(err, types.ErrorCodeReadRequestBodyFailed, http.StatusRequestEntityTooLarge, types.ErrOptionWithSkipRetry())
			} else {
				turnErr = types.NewErrorWithStatusCode(err, types.ErrorCodeInvalidRequest, http.StatusBadRequest, types.ErrOptionWithSkipRetry())
			}
			return
		}
		var ok bool
		responsesReq, ok = reqObj.(*dto.OpenAIResponsesRequest)
		if !ok || responsesReq == nil {
			turnErr = types.NewErrorWithStatusCode(errors.New("invalid responses request"), types.ErrorCodeInvalidRequest, http.StatusBadRequest, types.ErrOptionWithSkipRetry())
			return
		}
	}
	common.SetContextKey(c, constant.ContextKeyOriginalModel, responsesReq.Model)

	// 3. Token model limit check.
	if limitErr := checkResponsesWSTokenModelLimit(c, responsesReq.Model); limitErr != nil {
		turnErr = limitErr
		return
	}

	// 4. Per-turn model request rate limit (RPM/TPM/concurrency).
	finalizeRateLimit, rlErr := middleware.CheckModelRequestRateLimit(c)
	if rlErr != nil {
		turnErr = rlErr
		return
	}
	defer func() {
		finalizeRateLimit(turnSucceeded)
	}()

	// 5. Probe guard, global UA rules, endpoint protection, probe payload guard.
	if probeErr := service.CheckProbeGuard(c, responsesReq.Model); probeErr != nil {
		turnErr = types.NewErrorWithStatusCode(
			errors.New(i18n.T(c, i18n.MsgRiskProbeGuardBlocked)),
			types.ErrorCodeAccessDenied,
			http.StatusTooManyRequests,
			types.ErrOptionWithSkipRetry(),
			types.ErrOptionWithNoRecordErrorLog(),
		)
		return
	}
	if ruleErr := service.RejectByClientUaRule(c, responsesReq.Model, 0); ruleErr != nil {
		turnErr = ruleErr
		return
	}
	if endpointErr := checkModelEndpointProtection(c, responsesReq.Model, c.Request.URL.Path); endpointErr != nil {
		turnErr = endpointErr
		return
	}
	startTime := common.GetContextKeyTime(c, constant.ContextKeyRequestStartTime)
	if !isAppendEvent {
		if probePayloadErr := service.CheckProbePayloadGuard(c, responsesReq, startTime); probePayloadErr != nil {
			msg := i18n.T(c, i18n.MsgRiskProbeGuardBlocked)
			var detailedErr *service.ProbePayloadBlockedError
			if errors.As(probePayloadErr, &detailedErr) && strings.TrimSpace(detailedErr.Message) != "" {
				msg = detailedErr.Message
			}
			turnErr = types.NewErrorWithStatusCode(
				errors.New(msg),
				types.ErrorCodeAccessDenied,
				http.StatusForbidden,
				types.ErrOptionWithSkipRetry(),
				types.ErrOptionWithNoRecordErrorLog(),
			)
			return
		}
	}

	// 6. Generate RelayInfo with WS metadata.
	var genErr error
	relayInfo, genErr = relaycommon.GenRelayInfo(c, types.RelayFormatOpenAIResponses, responsesReq, s.clientConn)
	if genErr != nil {
		turnErr = types.NewError(genErr, types.ErrorCodeGenRelayInfoFailed, types.ErrOptionWithSkipRetry())
		return
	}
	relayInfo.IsStream = true
	relayInfo.DisablePing = true
	relayInfo.WsTurnIndex = turnIndex
	relayInfo.WsConnId = s.connID
	relayInfo.SetRequestPluginIngress(ingressSteps, ingressRecord)
	common.SetContextKey(c, constant.ContextKeyIsStream, true)

	// 7. Sensitive words check & token estimation.
	needSensitiveCheck := setting.ShouldCheckPromptSensitive()
	needCountToken := constant.CountToken
	var meta *types.TokenCountMeta
	if needSensitiveCheck || needCountToken {
		meta = responsesReq.GetTokenCountMeta()
	} else {
		meta = fastTokenCountMetaForPricing(responsesReq)
	}
	if needSensitiveCheck && meta != nil {
		if contains, words := service.CheckSensitiveText(meta.CombineText); contains {
			logger.LogWarn(c, fmt.Sprintf("user sensitive words detected: %s", strings.Join(words, ", ")))
			turnErr = types.NewError(errors.New("sensitive words detected"), types.ErrorCodeSensitiveWordsDetected, types.ErrOptionWithSkipRetry())
			return
		}
	}

	tokens, estErr := service.EstimateRequestToken(c, meta, relayInfo)
	if estErr != nil {
		turnErr = types.NewError(estErr, types.ErrorCodeCountTokenFailed, types.ErrOptionWithSkipRetry())
		return
	}
	relayInfo.SetEstimatePromptTokens(tokens)
	if constant.CountToken {
		common.SetContextKey(c, constant.ContextKeyEstimatedTokens, tokens)
	}

	// 8. Reserve TPM token rate limit when configured.
	if target, ok := common.GetContextKeyType[common.ModelRateLimitTokenTarget](c, constant.ContextKeyModelRateLimitTokenTarget); ok && target.MaxTokens > 0 {
		settleUserTokens, releaseUserTokens, allowed, reserveErr := common.ReserveModelTokenRateLimit(
			c.Request.Context(), target.Subject, target.MaxTokens, target.Duration, int64(tokens),
		)
		if reserveErr != nil {
			turnErr = types.NewErrorWithStatusCode(errors.New("rate_limit_check_failed"), types.ErrorCodeInvalidRequest, http.StatusInternalServerError, types.ErrOptionWithSkipRetry(), types.ErrOptionWithNoRecordErrorLog())
			return
		}
		if !allowed {
			durationMinutes := max(int(target.Duration/60), 1)
			turnErr = types.NewErrorWithStatusCode(
				fmt.Errorf("您已达到 Token 速率限制：%d分钟内最多消耗%d个 Token", durationMinutes, target.MaxTokens),
				types.ErrorCodeInvalidRequest,
				http.StatusTooManyRequests,
				types.ErrOptionWithSkipRetry(),
				types.ErrOptionWithNoRecordErrorLog(),
			)
			return
		}
		defer releaseUserTokens()
		target.Settle = settleUserTokens
		common.SetContextKey(c, constant.ContextKeyModelRateLimitTokenTarget, target)
	}

	// 9. Select initial channel (honoring specific_channel_id, previous_response_id
	// affinity, active WS channel for append, and skipping WS-disabled channels).
	service.AppendTaskPluginIdentityFilter(c, "")
	retryParam := &service.RetryParam{
		Ctx:         c,
		TokenGroup:  relayInfo.TokenGroup,
		ModelName:   relayInfo.OriginModelName,
		RequestPath: c.Request.URL.Path,
		Retry:       common.GetPointer(0),
	}

	initialChannel, selectErr := s.selectResponsesWSChannel(c, relayInfo, responsesReq, retryParam, isAppendEvent, true)
	if selectErr != nil {
		turnErr = selectErr
		return
	}
	if ruleErr := service.RejectByClientUaRule(c, relayInfo.OriginModelName, initialChannel.Id); ruleErr != nil {
		turnErr = ruleErr
		return
	}
	if setupErr := middleware.SetupContextForSelectedChannel(c, initialChannel, relayInfo.OriginModelName); setupErr != nil {
		turnErr = setupErr
		return
	}

	// 10. Pricing & Pre-consume billing (tiered_expr + speed_tier_ratio).
	priceData, priceErr := helper.ModelPriceHelper(c, relayInfo, tokens, meta)
	if priceErr != nil {
		turnErr = types.NewError(priceErr, types.ErrorCodeModelPriceError, types.ErrOptionWithStatusCode(http.StatusBadRequest), types.ErrOptionWithSkipRetry())
		return
	}
	if !priceData.FreeModel {
		if preErr := service.PreConsumeBilling(c, priceData.QuotaToPreConsume, relayInfo); preErr != nil {
			turnErr = preErr
			return
		}
	}

	defer func() {
		if !billingSettled && relayInfo != nil {
			if turnErr != nil {
				turnErr = service.NormalizeViolationFeeError(turnErr)
			}
			refundCtx := c
			if c.Request != nil && c.Request.Context().Err() != nil {
				c.Request = c.Request.WithContext(context.WithoutCancel(c.Request.Context()))
			}
			if relayInfo.Billing != nil {
				relayInfo.Billing.Refund(refundCtx)
			}
			if turnErr != nil {
				service.ChargeViolationFeeIfNeeded(refundCtx, relayInfo, turnErr)
			}
		}
	}()

	// 11. Channel attempt + retry loop (matching controller.Relay semantics).
	relayInfo.RetryIndex = 0
	relayInfo.LastError = nil
	var limitErr *types.NewAPIError
	firstSelection := initialChannel

channelLoop:
	for retryParam.GetRetry() <= common.RetryTimes {
		if relayInfo.LastError != nil && c.Request.Context().Err() != nil {
			break
		}
		relayInfo.RetryIndex = retryParam.GetRetry()

		var ch *model.Channel
		if firstSelection != nil {
			ch = firstSelection
			firstSelection = nil
		} else {
			var chErr *types.NewAPIError
			ch, chErr = s.selectResponsesWSChannel(c, relayInfo, responsesReq, retryParam, isAppendEvent, false)
			if chErr != nil {
				if limitErr != nil && chErr.GetErrorCode() == types.ErrorCodeModelNotFound {
					turnErr = limitErr
				} else {
					turnErr = chErr
				}
				break
			}
			if ruleErr := clientUaRuleRetryError(c, relayInfo, ch.Id); ruleErr != nil {
				turnErr = ruleErr
				break
			}
			if setupErr := middleware.SetupContextForSelectedChannel(c, ch, relayInfo.OriginModelName); setupErr != nil {
				turnErr = setupErr
				break
			}
			relayInfo.PriceData.GroupRatioInfo = helper.HandleGroupRatio(c, relayInfo)
		}

		channelSetting := getChannelRetrySettings(c, ch)
		effectiveRetryTimes := common.RetryTimes
		if channelSetting.RetryTimes > 0 {
			effectiveRetryTimes = channelSetting.RetryTimes
		}
		independentSameChannelRetry := channelSetting.RetryOnSameChannel && channelSetting.RetryTimes > 0

		sameChannelRetry := 0
		for {
			bodyStorage, bodyErr := common.GetBodyStorage(c)
			if bodyErr != nil {
				turnErr = types.NewErrorWithStatusCode(bodyErr, types.ErrorCodeReadRequestBodyFailed, http.StatusBadRequest, types.ErrOptionWithSkipRetry())
				break
			}
			c.Request.Body = io.NopCloser(bodyStorage)

			if sameChannelRetry == 0 {
				if billingErr := helper.PrepareBillingForSelectedGroup(c, relayInfo, tokens, meta); billingErr != nil {
					turnErr = billingErr
					break channelLoop
				}
			}

			finishAdmission, admissionErr := service.BeginChannelAttempt(c, ch.Id, channelSetting)
			if admissionErr != nil {
				turnErr = admissionErr
				if admissionErr.GetErrorCode() == types.ErrorCodeChannelRequestLimited &&
					canTransferAfterChannelLimit(channelSetting, sameChannelRetry) &&
					service.SkipLimitedChannel(c, ch.Id) {
					limitErr = admissionErr
					continue channelLoop
				}
				break channelLoop
			}
			if sameChannelRetry == 0 {
				addUsedChannel(c, ch.Id)
			}

			var attemptResult relay.ResponsesWSTurnAttemptResult
			func() {
				defer finishAdmission(false)
				relayInfo.StreamStatus = nil
				bridgeWriter.ResetAttempt()
				c.Writer = baseWriter
				c.Set("event_stream_headers_set", false)

				finishReply := requestplugin.Reply(c, types.RelayFormatOpenAIResponses, relayInfo)
				attemptResult = relay.RelayResponsesWSTurnAttempt(c, relayInfo, relay.ResponsesWSTurnAttemptInput{
					ClientWriter:    s.clientWriter,
					BridgeWriter:    bridgeWriter,
					UpstreamPool:    s.upstreamPool,
					DialTimeout:     s.cfg.UpstreamDialTimeout,
					MaxFrameBytes:   s.cfg.MaxFrameBytes,
					ReadTimeout:     s.cfg.ReadTimeout,
					IsGenerateFalse: isGenerateFalse,
					OmitInputField:  omitInputField,
					IsAppendEvent:   isAppendEvent,
					RawAppendFrame:  rawFrame,
				})
				finishReply()
				if bridgeWriter.ReplyStopped() && !attemptResult.ReplyStopped {
					attemptResult.ReplyStopped = true
					s.upstreamPool.Invalidate(nil)
				}
				finishAdmission(attemptResult.APIError == nil && !attemptResult.ReplyStopped && channelAttemptCompleted(c, relayInfo.StreamStatus))
			}()

			if attemptResult.ResponseID != "" {
				s.recordResponseChannel(attemptResult.ResponseID, ch.Id)
			}
			if attemptResult.ErrorSentToClient {
				errorSentToClient = true
			}

			if attemptResult.APIError == nil {
				relayInfo.LastError = nil
				turnErr = nil
				s.setLastModel(responsesReq.Model)
				relayInfo.WsConnDurationMs = time.Since(s.connStart).Milliseconds()
				// Terminal event has already triggered acquireSettleAndReleaseSlot before
				// flushing to client WS (or trigger now if no terminal event was emitted).
				acquireSettleAndReleaseSlot()
				if !attemptResult.ReplyStopped || attemptResult.HasOutputOrUsage {
					if c.Request != nil && c.Request.Context().Err() != nil {
						c.Request = c.Request.WithContext(context.WithoutCancel(c.Request.Context()))
					}
					settleResponsesWSTurnBilling(c, relayInfo, attemptResult.Usage)
					billingSettled = true
				}
				unlockSettleIfHeld()
				if !attemptResult.ReplyStopped {
					turnSucceeded = true
					service.RecordChannelAffinity(c, ch.Id)
				}
				return
			}

			// Partial output/usage delivered before upstream or client disconnect:
			// settle consumed usage and stop retrying (frames already reached client).
			if attemptResult.HasOutputOrUsage {
				relayInfo.WsConnDurationMs = time.Since(s.connStart).Milliseconds()
				if c.Request != nil && c.Request.Context().Err() != nil {
					c.Request = c.Request.WithContext(context.WithoutCancel(c.Request.Context()))
				}
				settleResponsesWSTurnBilling(c, relayInfo, attemptResult.Usage)
				billingSettled = true
			}

			turnErr = service.NormalizeViolationFeeError(attemptResult.APIError)
			relayInfo.LastError = turnErr

			processChannelErrorWithInfo(c,
				*types.NewChannelError(ch.Id, ch.Type, ch.Name, ch.ChannelInfo.IsMultiKey, common.GetContextKeyString(c, constant.ContextKeyChannelKey), ch.GetAutoBan()),
				turnErr, relayInfo)

			if attemptResult.HasOutputOrUsage || attemptResult.ErrorSentToClient {
				break channelLoop
			}

			var remainingForCheck int
			if independentSameChannelRetry {
				remainingForCheck = effectiveRetryTimes - sameChannelRetry
			} else {
				remainingForCheck = common.RetryTimes - retryParam.GetRetry()
			}
			if !shouldRetryWithChannelSetting(c, turnErr, remainingForCheck, channelSetting) {
				break
			}

			if channelSetting.RetryOnSameChannel && sameChannelRetry < effectiveRetryTimes {
				if independentSameChannelRetry {
					sameChannelRetry++
					relayInfo.RetryIndex++
				} else if retryParam.GetRetry() < common.RetryTimes {
					sameChannelRetry++
					retryParam.IncreaseRetry()
					relayInfo.RetryIndex = retryParam.GetRetry()
				} else {
					break
				}
				if setupErr := middleware.SetupContextForSelectedChannel(c, ch, relayInfo.OriginModelName); setupErr != nil {
					turnErr = setupErr
					break
				}
				continue
			}
			break
		}

		if turnErr == nil {
			return
		}
		if channelSetting.RetryOnSameChannel && channelSetting.RetryExhaustedTransfer != nil && !*channelSetting.RetryExhaustedTransfer {
			break
		}
		if independentSameChannelRetry {
			if retryParam.GetRetry() >= common.RetryTimes {
				break
			}
			retryParam.IncreaseRetry()
			continue
		}
		if !shouldRetryWithChannelSetting(c, turnErr, common.RetryTimes-retryParam.GetRetry(), channelSetting) {
			break
		}
		if retryParam.GetRetry() >= common.RetryTimes {
			break
		}
		retryParam.IncreaseRetry()
	}

	if turnErr != nil {
		gopool.Go(func() {
			perfmetrics.RecordRelaySample(relayInfo, false, 0)
		})
	}
}

func gracefulCloseAfterReadLimit(conn *websocket.Conn) {
	if conn == nil {
		return
	}
	// Gorilla has already queued CloseMessageTooBig (1009) when ErrReadLimit is
	// returned. On Windows loopback TCP, closing immediately while unread bytes
	// remain from the oversized frame can trigger a TCP RST that discards the
	// 1009 Close frame before the client reads it; half-closing write and pausing
	// briefly lets the client cleanly read Close 1009.
	if cw, ok := conn.UnderlyingConn().(interface{ CloseWrite() error }); ok {
		_ = cw.CloseWrite()
	}
	time.Sleep(25 * time.Millisecond)
}

func settleResponsesWSTurnBilling(c *gin.Context, info *relaycommon.RelayInfo, usage *dto.Usage) {
	if strings.HasPrefix(info.OriginModelName, "gpt-4o-audio") {
		service.PostAudioConsumeQuota(c, info, usage, "")
	} else {
		service.PostTextConsumeQuota(c, info, usage, nil)
	}
}

func (s *responsesWSSession) selectResponsesWSChannel(
	c *gin.Context,
	info *relaycommon.RelayInfo,
	req *dto.OpenAIResponsesRequest,
	retryParam *service.RetryParam,
	isAppendEvent bool,
	isInitial bool,
) (*model.Channel, *types.NewAPIError) {
	// 1. Token pinned to a specific channel.
	if rawChID, pinned := common.GetContextKey(c, constant.ContextKeyTokenSpecificChannelId); pinned {
		id, err := strconv.Atoi(fmt.Sprint(rawChID))
		if err != nil {
			return nil, types.NewErrorWithStatusCode(errors.New(i18n.T(c, i18n.MsgDistributorInvalidChannelId)), types.ErrorCodeInvalidRequest, http.StatusBadRequest, types.ErrOptionWithSkipRetry())
		}
		ch, err := model.GetChannelById(id, true)
		if err != nil {
			return nil, types.NewErrorWithStatusCode(errors.New(i18n.T(c, i18n.MsgDistributorInvalidChannelId)), types.ErrorCodeInvalidRequest, http.StatusBadRequest, types.ErrOptionWithSkipRetry())
		}
		if ch.Status != common.ChannelStatusEnabled {
			return nil, types.NewErrorWithStatusCode(errors.New(i18n.T(c, i18n.MsgDistributorChannelDisabled)), types.ErrorCodeAccessDenied, http.StatusForbidden, types.ErrOptionWithSkipRetry())
		}
		if ch.GetOtherSettings().NormalizedResponsesWebSocketMode() == dto.ResponsesWSModeDisabled {
			return nil, types.NewErrorWithStatusCode(
				errors.New("responses WebSocket is disabled for this channel"),
				types.ErrorCode("responses_websocket_disabled_for_channel"),
				http.StatusForbidden,
				types.ErrOptionWithSkipRetry(),
			)
		}
		return ch, nil
	}

	// 2. On first attempt, prefer the channel that owns previous_response_id
	// (or the active upstream WS channel for response.append) so multi-turn
	// state and open upstream WebSocket connections are reused seamlessly.
	if isInitial {
		preferredID := 0
		if req != nil && req.PreviousResponseID != "" {
			if id, found := s.channelForResponse(req.PreviousResponseID); found {
				preferredID = id
			}
		}
		if preferredID == 0 && isAppendEvent {
			preferredID = s.upstreamPool.ActiveChannelID()
		}
		if preferredID > 0 {
			if ch := resolvePreferredWSChannel(c, preferredID, retryParam.TokenGroup, info.OriginModelName); ch != nil {
				return ch, nil
			}
		}
	}

	// 3. Standard channel selection (static routes -> affinity -> random satisfied),
	// transparently skipping channels whose responses_ws_mode == "disabled".
	for range responsesWSMaxChannelSkips {
		ch, selectGroup, selectErr := selectSingleWSChannelCandidate(c, info, retryParam)
		if selectErr != nil {
			return nil, selectErr
		}
		if ch == nil {
			return nil, types.NewErrorWithStatusCode(
				errors.New(i18n.T(c, i18n.MsgDistributorNoAvailableChannel, map[string]any{"Group": retryParam.TokenGroup, "Model": info.OriginModelName})),
				types.ErrorCodeModelNotFound,
				http.StatusServiceUnavailable,
				types.ErrOptionWithSkipRetry(),
			)
		}
		if ch.GetOtherSettings().NormalizedResponsesWebSocketMode() == dto.ResponsesWSModeDisabled {
			if service.SkipLimitedChannel(c, ch.Id) {
				continue
			}
			return nil, types.NewErrorWithStatusCode(
				errors.New("responses WebSocket is disabled for this channel"),
				types.ErrorCode("responses_websocket_disabled_for_channel"),
				http.StatusForbidden,
				types.ErrOptionWithSkipRetry(),
			)
		}
		if service.IsMultiCandidateGroup(retryParam.TokenGroup) && selectGroup != "" {
			common.SetContextKey(c, constant.ContextKeyAutoGroup, selectGroup)
		}
		return ch, nil
	}

	return nil, types.NewErrorWithStatusCode(
		errors.New(i18n.T(c, i18n.MsgDistributorNoAvailableChannel, map[string]any{"Group": retryParam.TokenGroup, "Model": info.OriginModelName})),
		types.ErrorCodeModelNotFound,
		http.StatusServiceUnavailable,
		types.ErrOptionWithSkipRetry(),
	)
}

func resolvePreferredWSChannel(c *gin.Context, channelID int, usingGroup, modelName string) *model.Channel {
	preferred, err := model.CacheGetChannel(channelID)
	if err != nil || preferred == nil || preferred.Status != common.ChannelStatusEnabled {
		return nil
	}
	if preferred.GetOtherSettings().NormalizedResponsesWebSocketMode() == dto.ResponsesWSModeDisabled {
		return nil
	}
	if model.IsChannelRequestLimitReached(preferred.Id, preferred.GetRequestLimitConfig()) {
		return nil
	}
	constraints := service.GetChannelConstraints(c)
	if ok, _ := model.ChannelSatisfiesFilters(preferred, modelName, constraints.Filters); !ok {
		return nil
	}
	if modelName == "" {
		return preferred
	}
	groups := []string{usingGroup}
	if service.IsMultiCandidateGroup(usingGroup) {
		groups = service.ResolveCandidateGroups(c, usingGroup)
	}
	for _, g := range groups {
		if model.IsChannelEnabledForGroupModel(g, modelName, preferred.Id) {
			if service.IsMultiCandidateGroup(usingGroup) {
				common.SetContextKey(c, constant.ContextKeyAutoGroup, g)
			}
			return preferred
		}
	}
	return nil
}

func selectSingleWSChannelCandidate(c *gin.Context, info *relaycommon.RelayInfo, retryParam *service.RetryParam) (*model.Channel, string, *types.NewAPIError) {
	restoreAutoRouteContext := snapshotAutoRouteContext(c)
	routeRetryParam := &service.RetryParam{
		Ctx:         retryParam.Ctx,
		TokenGroup:  retryParam.TokenGroup,
		ModelName:   retryParam.ModelName,
		RequestPath: retryParam.RequestPath,
		Retry:       common.GetPointer(retryParam.GetRetry()),
	}
	routeMatch, routeErr := service.GetChannelByRoute(routeRetryParam)
	if routeErr != nil {
		restoreAutoRouteContext()
		return nil, "", types.NewError(fmt.Errorf("获取模型 %s 的静态渠道路由失败: %s", info.OriginModelName, routeErr.Error()), types.ErrorCodeGetChannelFailed, types.ErrOptionWithSkipRetry())
	}
	if routeMatch.Matched {
		if routeMatch.Rejected {
			restoreAutoRouteContext()
			return nil, "", newChannelRouteRejectedError(c, info.OriginModelName, routeMatch)
		}
		if routeMatch.Channel != nil {
			return routeMatch.Channel, routeMatch.SelectGroup, nil
		}
		if routeMatch.Strict && routeMatch.Exhausted && !routeMatch.Deferred {
			restoreAutoRouteContext()
			return nil, "", types.NewError(fmt.Errorf("静态渠道路由规则 %s 命中，但未找到可用渠道", routeMatch.RuleName), types.ErrorCodeGetChannelFailed, types.ErrOptionWithSkipRetry())
		}
		restoreAutoRouteContext()
	}

	ch, selectGroup, selectErr := service.SelectChannelForRequest(c, info.OriginModelName, retryParam)
	if selectErr != nil {
		msg := selectErr.Message
		if selectErr.MessageID != "" {
			msg = i18n.T(c, selectErr.MessageID, selectErr.Params)
		}
		if msg == "" {
			msg = "no available channel"
		}
		code := selectErr.Code
		if code == "" {
			code = types.ErrorCodeGetChannelFailed
		}
		status := selectErr.StatusCode
		if status == 0 {
			status = http.StatusServiceUnavailable
		}
		return nil, selectGroup, types.NewErrorWithStatusCode(errors.New(msg), code, status, types.ErrOptionWithSkipRetry())
	}
	return ch, selectGroup, nil
}

// newResponsesWSTurnContext creates a fresh per-turn *gin.Context inheriting
// authentication, user/token/group metadata, client headers, IP, and UA from
// the WebSocket handshake context, with a fresh RequestId and BodyStorage.
func newResponsesWSTurnContext(
	handshakeCtx *gin.Context,
	turnCtx context.Context,
	writer gin.ResponseWriter,
	turnBody []byte,
	turnReqID string,
) (*gin.Context, error) {
	c, _ := gin.CreateTestContext(writer)
	c.Writer = writer

	reqURL := &url.URL{Path: "/v1/responses"}
	req, err := http.NewRequestWithContext(turnCtx, http.MethodPost, reqURL.String(), bytes.NewReader(turnBody))
	if err != nil {
		return nil, fmt.Errorf("failed to build synthetic turn request: %w", err)
	}
	if handshakeCtx != nil && handshakeCtx.Request != nil {
		src := handshakeCtx.Request
		req.RemoteAddr = src.RemoteAddr
		req.Host = src.Host
		for k, vals := range src.Header {
			lower := strings.ToLower(k)
			if lower == "upgrade" || lower == "connection" || strings.HasPrefix(lower, "sec-websocket-") ||
				lower == "content-length" || lower == "content-encoding" || lower == "transfer-encoding" {
				continue
			}
			copied := make([]string, len(vals))
			copy(copied, vals)
			req.Header[k] = copied
		}
	}
	req.Header.Set("Content-Type", "application/json")
	req.ContentLength = int64(len(turnBody))
	c.Request = req

	storage, err := common.CreateBodyStorage(turnBody)
	if err != nil {
		return nil, err
	}
	c.Set(common.KeyBodyStorage, storage)
	c.Request.Body = io.NopCloser(storage)

	// Inherit authentication, user/token/group, and IP metadata from handshake context.
	if handshakeCtx != nil && handshakeCtx.Keys != nil {
		for _, key := range inheritedResponsesWSContextKeys {
			if val, exists := handshakeCtx.Keys[key]; exists {
				c.Set(key, val)
			}
		}
	}

	c.Set(common.RequestIdKey, turnReqID)
	common.SetContextKey(c, constant.ContextKeyRequestStartTime, time.Now())
	return c, nil
}

var inheritedResponsesWSContextKeys = []string{
	"id",
	"username",
	"role",
	"token_id",
	"token_key",
	"token_name",
	"token_unlimited_quota",
	"token_quota",
	"token_model_limit_enabled",
	"token_model_limit",
	"specific_channel_id",
	"group",
	"user_group",
	"user_quota",
	"user_email",
	"user_setting",
	"token_group",
	"using_group",
	"token_cross_group_retry",
	string(constant.ContextKeyTokenGroup),
	string(constant.ContextKeyUsingGroup),
	string(constant.ContextKeyUserGroup),
	string(constant.ContextKeyUserQuota),
	string(constant.ContextKeyUserEmail),
	string(constant.ContextKeyUserSetting),
	string(constant.ContextKeyTokenId),
	string(constant.ContextKeyTokenKey),
	string(constant.ContextKeyTokenUnlimited),
	string(constant.ContextKeyTokenModelLimitEnabled),
	string(constant.ContextKeyTokenModelLimit),
	string(constant.ContextKeyTokenSpecificChannelId),
	string(constant.ContextKeyTokenCrossGroupRetry),
}

func extractModelFromWSTurnJSON(body []byte) (string, error) {
	if len(body) == 0 || !gjson.ValidBytes(body) {
		return "", nil
	}
	var modelValue gjson.Result
	var groupSeen bool
	var conflictField string
	gjson.ParseBytes(body).ForEach(func(key, value gjson.Result) bool {
		name := key.String()
		switch {
		case name == "model":
			if modelValue.Exists() {
				conflictField = "model"
				return false
			}
			modelValue = value
		case name == "group":
			if groupSeen {
				conflictField = "group"
				return false
			}
			groupSeen = true
		case strings.EqualFold(name, "model"):
			conflictField = "model"
			return false
		case strings.EqualFold(name, "group"):
			conflictField = "group"
			return false
		}
		return true
	})
	if conflictField != "" {
		return "", fmt.Errorf("duplicate or invalid %s field in request", conflictField)
	}
	if modelValue.Type == gjson.String {
		return strings.TrimSpace(modelValue.Str), nil
	}
	return "", nil
}
