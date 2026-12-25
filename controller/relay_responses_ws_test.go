package controller

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"runtime"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/constant"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/middleware"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/jsplugin"
	"github.com/QuantumNous/new-api/relay"
	"github.com/QuantumNous/new-api/relay/requestplugin"
	"github.com/QuantumNous/new-api/service"
	"github.com/QuantumNous/new-api/setting"
	"github.com/QuantumNous/new-api/setting/model_setting"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/QuantumNous/new-api/setting/ratio_setting"
	"github.com/QuantumNous/new-api/setting/request_plugin_setting"

	"github.com/gin-gonic/gin"
	"github.com/glebarez/sqlite"
	"github.com/gorilla/websocket"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"github.com/tidwall/gjson"
	"gorm.io/gorm"
)

type responsesWSTestEnv struct {
	db     *gorm.DB
	user   *model.User
	token  *model.Token
	router *gin.Engine
	server *httptest.Server
}

func setupResponsesWSTestEnv(t *testing.T, channels ...*model.Channel) *responsesWSTestEnv {
	t.Helper()
	gin.SetMode(gin.TestMode)
	_ = i18n.Init()
	service.InitHttpClient()
	service.InitTokenEncoders()
	relay.ResetChannelWSAutoDegradedForTest()

	db, err := gorm.Open(sqlite.Open(":memory:"), &gorm.Config{})
	require.NoError(t, err)
	sqlDB, err := db.DB()
	require.NoError(t, err)
	sqlDB.SetMaxOpenConns(1)
	require.NoError(t, db.AutoMigrate(&model.User{}, &model.Token{}, &model.Channel{}, &model.Ability{}, &model.Log{}, &model.Model{}, &model.UserSubscription{}, &model.SubscriptionPlan{}))

	user := &model.User{
		Username: "ws_user",
		Password: "secret",
		Role:     common.RoleAdminUser,
		Status:   common.UserStatusEnabled,
		Quota:    100_000_000,
		Group:    "default",
	}
	require.NoError(t, db.Create(user).Error)

	token := &model.Token{
		UserId:         user.Id,
		Name:           "ws-token",
		Key:            "ws_test_token_key_123456",
		Status:         common.TokenStatusEnabled,
		RemainQuota:    100_000_000,
		UnlimitedQuota: true,
		Group:          "default",
	}
	require.NoError(t, db.Create(token).Error)

	for _, ch := range channels {
		require.NoError(t, db.Create(ch).Error)
		for _, m := range strings.Split(ch.Models, ",") {
			m = strings.TrimSpace(m)
			if m == "" {
				continue
			}
			weight := uint(1)
			if ch.Weight != nil && *ch.Weight > 0 {
				weight = *ch.Weight
			}
			require.NoError(t, db.Create(&model.Ability{
				Group:     "default",
				Model:     m,
				ChannelId: ch.Id,
				Enabled:   ch.Status == common.ChannelStatusEnabled,
				Priority:  ch.Priority,
				Weight:    weight,
			}).Error)
		}
	}

	prevDB, prevLogDB := model.DB, model.LOG_DB
	// Background performance samples can outlive the WS handler. Avoid
	// writing the global Redis flag when the fixture already runs in memory.
	prevRedis := common.RedisEnabled
	prevMemCache := common.MemoryCacheEnabled
	prevLogConsume := common.LogConsumeEnabled
	prevErrorLog := constant.ErrorLogEnabled
	prevRetry := common.RetryTimes
	model.DB, model.LOG_DB = db, db
	if prevRedis {
		common.RedisEnabled = false
	}
	common.MemoryCacheEnabled = false
	common.LogConsumeEnabled = true
	constant.ErrorLogEnabled = true
	common.RetryTimes = 1

	prevModelRatios := ratio_setting.ModelRatio2JSONString()
	prevGroupRatios := ratio_setting.GroupRatio2JSONString()
	require.NoError(t, ratio_setting.UpdateModelRatioByJSONString(`{"gpt-5":1,"gpt-6.3-astra":1}`))
	require.NoError(t, ratio_setting.UpdateGroupRatioByJSONString(`{"default":1}`))

	settings := model_setting.GetGlobalSettings()
	prevPassThrough := settings.PassThroughRequestEnabled
	prevEndpointProtect := settings.ModelEndpointProtectEnabled
	settings.PassThroughRequestEnabled = false
	settings.ModelEndpointProtectEnabled = false

	restoreWSSetting := operation_setting.SetResponsesWSSettingForTest(operation_setting.ResponsesWSSetting{
		Enabled:                    true,
		MaxConcurrentTurnsPerConn:  1,
		MaxFrameBytes:              4 * 1024 * 1024,
		ReadTimeoutSeconds:         10,
		IdleTimeoutSeconds:         60,
		MaxConnDurationSeconds:     300,
		PingIntervalSeconds:        30,
		PongTimeoutSeconds:         15,
		MaxConnsPerUser:            10,
		UpstreamDialTimeoutSeconds: 5,
	})

	inMemoryResponsesWSConnMu.Lock()
	inMemoryResponsesWSConnCounts = make(map[int]int)
	inMemoryResponsesWSConnMu.Unlock()

	r := gin.New()
	v1 := r.Group("/v1")
	v1.Use(middleware.RouteTag("relay"))
	v1.Use(middleware.TokenAuth())
	v1.Use(middleware.IpBanGuard())
	v1.GET("/responses", RelayResponsesWebSocket)

	srv := httptest.NewServer(r)

	t.Cleanup(func() {
		srv.Close()
		restoreWSSetting()
		_ = ratio_setting.UpdateModelRatioByJSONString(prevModelRatios)
		_ = ratio_setting.UpdateGroupRatioByJSONString(prevGroupRatios)
		model.DB, model.LOG_DB = prevDB, prevLogDB
		if prevRedis {
			common.RedisEnabled = true
		}
		common.MemoryCacheEnabled = prevMemCache
		common.LogConsumeEnabled = prevLogConsume
		constant.ErrorLogEnabled = prevErrorLog
		common.RetryTimes = prevRetry
		settings.PassThroughRequestEnabled = prevPassThrough
		settings.ModelEndpointProtectEnabled = prevEndpointProtect
		relay.ResetChannelWSAutoDegradedForTest()
		inMemoryResponsesWSConnMu.Lock()
		inMemoryResponsesWSConnCounts = make(map[int]int)
		inMemoryResponsesWSConnMu.Unlock()
	})

	return &responsesWSTestEnv{
		db:     db,
		user:   user,
		token:  token,
		router: r,
		server: srv,
	}
}

func (e *responsesWSTestEnv) wsURL(query string) string {
	base := "ws" + strings.TrimPrefix(e.server.URL, "http") + "/v1/responses"
	if query != "" {
		return base + "?" + query
	}
	return base
}

func (e *responsesWSTestEnv) authHeader() http.Header {
	h := http.Header{}
	h.Set("Authorization", "Bearer sk-"+e.token.Key)
	return h
}

func TestResponsesWSPreUpgradeAuthAndGuards(t *testing.T) {
	env := setupResponsesWSTestEnv(t)

	t.Run("missing or invalid token returns 401 without upgrade", func(t *testing.T) {
		_, resp, err := websocket.DefaultDialer.Dial(env.wsURL(""), nil)
		require.Error(t, err)
		require.NotNil(t, resp)
		assert.Equal(t, http.StatusUnauthorized, resp.StatusCode)
		_ = resp.Body.Close()
	})

	t.Run("plain HTTP GET without Upgrade returns 405 without upgrade", func(t *testing.T) {
		req, err := http.NewRequest(http.MethodGet, env.server.URL+"/v1/responses", nil)
		require.NoError(t, err)
		req.Header.Set("Authorization", "Bearer sk-"+env.token.Key)
		resp, err := http.DefaultClient.Do(req)
		require.NoError(t, err)
		defer resp.Body.Close()
		assert.Equal(t, http.StatusMethodNotAllowed, resp.StatusCode)
		body, _ := io.ReadAll(resp.Body)
		assert.Equal(t, "method_not_allowed", gjson.GetBytes(body, "error.code").String())
	})

	t.Run("disabled setting returns 503 without upgrade", func(t *testing.T) {
		restore := operation_setting.SetResponsesWSSettingForTest(operation_setting.ResponsesWSSetting{Enabled: false})
		defer restore()

		_, resp, err := websocket.DefaultDialer.Dial(env.wsURL(""), env.authHeader())
		require.Error(t, err)
		require.NotNil(t, resp)
		assert.Equal(t, http.StatusServiceUnavailable, resp.StatusCode)
		body, _ := io.ReadAll(resp.Body)
		assert.Equal(t, "responses_websocket_disabled", gjson.GetBytes(body, "error.code").String())
		_ = resp.Body.Close()
	})

	t.Run("handshake model query forbidden by token model limit returns 403", func(t *testing.T) {
		limitedToken := &model.Token{
			UserId:             env.user.Id,
			Name:               "limited-token",
			Key:                "ws_limited_token_key_999",
			Status:             common.TokenStatusEnabled,
			UnlimitedQuota:     true,
			Group:              "default",
			ModelLimitsEnabled: true,
			ModelLimits:        "gpt-5",
		}
		require.NoError(t, env.db.Create(limitedToken).Error)

		h := http.Header{}
		h.Set("Authorization", "Bearer sk-"+limitedToken.Key)
		_, resp, err := websocket.DefaultDialer.Dial(env.wsURL("model=forbidden-model"), h)
		require.Error(t, err)
		require.NotNil(t, resp)
		assert.Equal(t, http.StatusForbidden, resp.StatusCode)
		_ = resp.Body.Close()
	})

	t.Run("per-user max connections returns 429 before upgrade and releases on close", func(t *testing.T) {
		restore := operation_setting.SetResponsesWSSettingForTest(operation_setting.ResponsesWSSetting{
			Enabled:         true,
			MaxConnsPerUser: 1,
		})
		defer restore()

		conn1, resp1, err := websocket.DefaultDialer.Dial(env.wsURL(""), env.authHeader())
		require.NoError(t, err)
		require.Equal(t, http.StatusSwitchingProtocols, resp1.StatusCode)
		_ = resp1.Body.Close()

		// 2nd concurrent connection must be rejected with 429 BEFORE upgrade.
		_, resp2, err2 := websocket.DefaultDialer.Dial(env.wsURL(""), env.authHeader())
		require.Error(t, err2)
		require.NotNil(t, resp2)
		assert.Equal(t, http.StatusTooManyRequests, resp2.StatusCode)
		body2, _ := io.ReadAll(resp2.Body)
		assert.Equal(t, "too_many_websocket_connections", gjson.GetBytes(body2, "error.code").String())
		_ = resp2.Body.Close()

		// Close conn1 and wait briefly for server defer releaseConn().
		_ = conn1.Close()
		require.Eventually(t, func() bool {
			c3, r3, e3 := websocket.DefaultDialer.Dial(env.wsURL(""), env.authHeader())
			if e3 != nil {
				if r3 != nil && r3.Body != nil {
					_ = r3.Body.Close()
				}
				return false
			}
			_ = r3.Body.Close()
			_ = c3.Close()
			return true
		}, 2*time.Second, 25*time.Millisecond, "slot must be released when connection closes")
	})
}

func TestResponsesWSSessionMultiTurnAffinityAndDisabledChannelSkip(t *testing.T) {
	var upgrader = websocket.Upgrader{CheckOrigin: func(*http.Request) bool { return true }}
	var chADials atomic.Int32
	var chATurns atomic.Int32

	upstreamA := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		conn, err := upgrader.Upgrade(w, r, nil)
		if err != nil {
			return
		}
		defer conn.Close()
		chADials.Add(1)
		for {
			_, frame, err := conn.ReadMessage()
			if err != nil {
				return
			}
			n := chATurns.Add(1)
			respID := fmt.Sprintf("resp_chA_%d", n)
			prev := gjson.GetBytes(frame, "previous_response_id").String()
			events := []string{
				fmt.Sprintf(`{"type":"response.created","response":{"id":%q,"status":"in_progress","model":"gpt-5"}}`, respID),
				fmt.Sprintf(`{"type":"response.output_text.delta","output_index":0,"content_index":0,"item_id":"m_%d","delta":"turn_%d_prev_%s"}`, n, n, prev),
				fmt.Sprintf(`{"type":"response.completed","response":{"id":%q,"status":"completed","model":"gpt-5","output":[{"type":"message","id":"m_%d","role":"assistant","content":[{"type":"output_text","text":"turn_%d_prev_%s"}]}],"usage":{"input_tokens":100,"output_tokens":50,"total_tokens":150}}}`, respID, n, n, prev),
			}
			for _, ev := range events {
				if err := conn.WriteMessage(websocket.TextMessage, []byte(ev)); err != nil {
					return
				}
			}
		}
	}))
	t.Cleanup(upstreamA.Close)

	// Disabled WS channel (higher priority so selection would pick it first if not skipped).
	disabledOther := `{"responses_ws_mode":"disabled"}`
	prioHigh := int64(100)
	prioLow := int64(10)
	baseURLA := upstreamA.URL
	disabledURL := "http://127.0.0.1:1"
	chDisabled := &model.Channel{
		Id:       501,
		Name:     "ws-disabled-ch",
		Type:     constant.ChannelTypeOpenAI,
		Key:      "sk-disabled",
		Status:   common.ChannelStatusEnabled,
		Models:   "gpt-5",
		Group:    "default",
		BaseURL:  &disabledURL,
		Priority:      &prioHigh,
		Weight:        common.GetPointer(uint(10)),
		OtherSettings: disabledOther,
	}
	chA := &model.Channel{
		Id:       502,
		Name:     "ws-active-chA",
		Type:     constant.ChannelTypeOpenAI,
		Key:      "sk-active-a",
		Status:   common.ChannelStatusEnabled,
		Models:   "gpt-5",
		Group:    "default",
		BaseURL:  &baseURLA,
		Priority: &prioLow,
		Weight:   common.GetPointer(uint(10)),
	}

	previousEnabled, previousDuration := setting.ModelRequestRateLimitEnabled, setting.ModelRequestRateLimitDurationMinutes
	previousGroups := setting.ModelRequestRateLimitGroup2JSONString()
	t.Cleanup(func() {
		setting.ModelRequestRateLimitEnabled, setting.ModelRequestRateLimitDurationMinutes = previousEnabled, previousDuration
		require.NoError(t, setting.UpdateModelRequestRateLimitGroupByJSONString(previousGroups))
	})
	setting.ModelRequestRateLimitEnabled, setting.ModelRequestRateLimitDurationMinutes = true, 1
	require.NoError(t, setting.UpdateModelRequestRateLimitGroupByJSONString(`{"default":[0,10,10000,1]}`))
	env := setupResponsesWSTestEnv(t, chDisabled, chA)
	require.NoError(t, env.db.Model(&model.Token{}).Where("user_id = ?", env.user.Id).Update("group", "auto").Error)

	conn, _, err := websocket.DefaultDialer.Dial(env.wsURL(""), env.authHeader())
	require.NoError(t, err)
	defer conn.Close()

	// Turn 1: skips chDisabled, selects chA.
	require.NoError(t, conn.WriteMessage(websocket.TextMessage, []byte(`{"type":"response.create","model":"gpt-5","input":"first turn"}`)))
	var resp1ID string
	for {
		require.NoError(t, conn.SetReadDeadline(time.Now().Add(5*time.Second)))
		_, msg, readErr := conn.ReadMessage()
		require.NoError(t, readErr)
		evType := gjson.GetBytes(msg, "type").String()
		require.NotEqual(t, "error", evType, "unexpected error frame: %s", string(msg))
		if evType == "response.completed" {
			resp1ID = gjson.GetBytes(msg, "response.id").String()
			break
		}
	}
	require.Equal(t, "resp_chA_1", resp1ID)
	assert.Equal(t, int32(1), chADials.Load())

	// Turn 2: passes previous_response_id -> routes back to chA with affinity & reuses same WS conn.
	require.NoError(t, conn.WriteMessage(websocket.TextMessage, []byte(`{"type":"response.create","model":"gpt-5","previous_response_id":"resp_chA_1","input":"second turn"}`)))
	var turn2Text string
	for {
		require.NoError(t, conn.SetReadDeadline(time.Now().Add(5*time.Second)))
		_, msg, readErr := conn.ReadMessage()
		require.NoError(t, readErr)
		evType := gjson.GetBytes(msg, "type").String()
		require.NotEqual(t, "error", evType, "unexpected error frame: %s", string(msg))
		if evType == "response.output_text.delta" {
			turn2Text = gjson.GetBytes(msg, "delta").String()
		}
		if evType == "response.completed" {
			break
		}
	}
	assert.Equal(t, "turn_2_prev_resp_chA_1", turn2Text)
	assert.Equal(t, int32(1), chADials.Load(), "previous_response_id turn must reuse existing upstream WS")

	// Verify 2 consume log rows with ws_turn_index 1 & 2.
	var logs []model.Log
	require.Eventually(t, func() bool {
		logs = nil
		_ = env.db.Order("id asc").Find(&logs).Error
		return len(logs) == 2
	}, 2*time.Second, 20*time.Millisecond)
	var other1, other2 map[string]any
	require.NoError(t, common.Unmarshal([]byte(logs[0].Other), &other1))
	require.NoError(t, common.Unmarshal([]byte(logs[1].Other), &other2))
	assert.Equal(t, "ws", other1["transport"])
	assert.Equal(t, float64(1), other1["ws_turn_index"])
	assert.Equal(t, "ws", other2["transport"])
	assert.Equal(t, float64(2), other2["ws_turn_index"])
	assert.Equal(t, other1["ws_conn_id"], other2["ws_conn_id"])

	// The selected group owns both turns, including the preferred-channel retry.
	subject := fmt.Sprintf("%d:default", env.user.Id)
	for limit, want := range map[int64]bool{300: false, 301: true} {
		allowed, err := common.CheckModelTokenRateLimit(subject, limit, 60)
		require.NoError(t, err)
		assert.Equal(t, want, allowed, "two turns should settle exactly 300 tokens")
	}

	// Pinned to disabled channel must return explicit error event.
	pinnedHeader := http.Header{}
	pinnedHeader.Set("Authorization", fmt.Sprintf("Bearer sk-%s-%d", env.token.Key, chDisabled.Id))
	pinnedConn, _, err := websocket.DefaultDialer.Dial(env.wsURL(""), pinnedHeader)
	require.NoError(t, err)
	defer pinnedConn.Close()
	require.NoError(t, pinnedConn.WriteMessage(websocket.TextMessage, []byte(`{"type":"response.create","model":"gpt-5","input":"blocked"}`)))
	require.NoError(t, pinnedConn.SetReadDeadline(time.Now().Add(5*time.Second)))
	_, errFrame, err := pinnedConn.ReadMessage()
	require.NoError(t, err)
	assert.Equal(t, "error", gjson.GetBytes(errFrame, "type").String())
	assert.Equal(t, "responses_websocket_disabled_for_channel", gjson.GetBytes(errFrame, "error.code").String())
}

func TestResponsesWSIngressRejectKeepsConnectionOpen(t *testing.T) {
	var upgrader = websocket.Upgrader{CheckOrigin: func(*http.Request) bool { return true }}
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		conn, err := upgrader.Upgrade(w, r, nil)
		if err != nil {
			return
		}
		defer conn.Close()
		for {
			_, _, err := conn.ReadMessage()
			if err != nil {
				return
			}
			_ = conn.WriteMessage(websocket.TextMessage, []byte(`{"type":"response.completed","response":{"id":"resp_ok","status":"completed","model":"gpt-5","output":[{"type":"message","id":"m1","role":"assistant","content":[{"type":"output_text","text":"allowed"}]}],"usage":{"input_tokens":10,"output_tokens":5,"total_tokens":15}}}`))
		}
	}))
	t.Cleanup(upstream.Close)

	pluginSrc := `
export const meta = {
	apiVersion: 1,
	key: "ws_ingress_reject_test",
	name: "WS Ingress Reject",
	version: "1.0.0",
	author: { name: "test" }
};
export function ingress(ctx, req) {
	if (req.body && req.body.input === "FORBIDDEN_INPUT") {
		return { action: "reject", code: "ingress.forbidden", message: "forbidden input blocked" };
	}
	return { action: "continue" };
}
`
	_, err := jsplugin.DefaultRegistry.Register(pluginSrc, jsplugin.Options{})
	require.NoError(t, err)
	t.Cleanup(func() { _ = jsplugin.DefaultRegistry.Unregister("ws_ingress_reject_test") })

	prevInstances := request_plugin_setting.GetInstances()
	request_plugin_setting.SetInstances([]request_plugin_setting.Instance{{
		ID: "rp_ws_ing", Name: "IngressReject", Plugin: "ws_ingress_reject_test", Enabled: true, Global: true,
		Config: json.RawMessage(`{}`),
	}})
	t.Cleanup(func() {
		request_plugin_setting.SetInstances(prevInstances)
		requestplugin.SetUnloadedPlugins(nil)
	})

	baseURL := upstream.URL
	ch := &model.Channel{
		Id: 601, Name: "ws-ch", Type: constant.ChannelTypeOpenAI, Key: "sk-k",
		Status: common.ChannelStatusEnabled, Models: "gpt-5", Group: "default", BaseURL: &baseURL, Weight: common.GetPointer(uint(10)),
	}
	env := setupResponsesWSTestEnv(t, ch)

	conn, _, err := websocket.DefaultDialer.Dial(env.wsURL(""), env.authHeader())
	require.NoError(t, err)
	defer conn.Close()

	// Turn 1: rejected by ingress -> emits error frame, keeps WS open.
	require.NoError(t, conn.WriteMessage(websocket.TextMessage, []byte(`{"type":"response.create","model":"gpt-5","input":"FORBIDDEN_INPUT"}`)))
	require.NoError(t, conn.SetReadDeadline(time.Now().Add(5*time.Second)))
	_, errFrame, err := conn.ReadMessage()
	require.NoError(t, err)
	assert.Equal(t, "error", gjson.GetBytes(errFrame, "type").String())
	assert.Equal(t, int64(400), gjson.GetBytes(errFrame, "status").Int())
	assert.Contains(t, gjson.GetBytes(errFrame, "error.message").String(), "forbidden input blocked")

	// Turn 2 on SAME connection: valid input succeeds!
	require.NoError(t, conn.WriteMessage(websocket.TextMessage, []byte(`{"type":"response.create","model":"gpt-5","input":"valid input"}`)))
	require.NoError(t, conn.SetReadDeadline(time.Now().Add(5*time.Second)))
	_, okFrame, err := conn.ReadMessage()
	require.NoError(t, err)
	assert.Equal(t, "response.completed", gjson.GetBytes(okFrame, "type").String())
	assert.Equal(t, "resp_ok", gjson.GetBytes(okFrame, "response.id").String())
}

func TestResponsesWSProtectionsAndNoGoroutineLeak(t *testing.T) {
	var upgrader = websocket.Upgrader{CheckOrigin: func(*http.Request) bool { return true }}
	releaseSlowTurn := make(chan struct{})
	slowTurnStarted := make(chan struct{}, 2)
	var dropNextUpstream atomic.Bool

	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		conn, err := upgrader.Upgrade(w, r, nil)
		if err != nil {
			return
		}
		defer conn.Close()
		for {
			_, frame, err := conn.ReadMessage()
			if err != nil {
				return
			}
			input := gjson.GetBytes(frame, "input").String()
			if dropNextUpstream.Swap(false) {
				// Abruptly drop upstream mid-turn.
				return
			}
			if input == "slow" {
				slowTurnStarted <- struct{}{}
				<-releaseSlowTurn
			}
			_ = conn.WriteMessage(websocket.TextMessage, []byte(`{"type":"response.completed","response":{"id":"resp_prot","status":"completed","model":"gpt-5","output":[{"type":"message","id":"m1","role":"assistant","content":[{"type":"output_text","text":"ok"}]}],"usage":{"input_tokens":10,"output_tokens":5,"total_tokens":15}}}`))
		}
	}))
	t.Cleanup(upstream.Close)

	baseURL := upstream.URL
	ch := &model.Channel{
		Id: 701, Name: "ws-prot-ch", Type: constant.ChannelTypeOpenAI, Key: "sk-k",
		Status: common.ChannelStatusEnabled, Models: "gpt-5", Group: "default", BaseURL: &baseURL, Weight: common.GetPointer(uint(10)),
	}
	env := setupResponsesWSTestEnv(t, ch)

	// Settle baseline goroutines before running connection tests.
	runtime.GC()
	time.Sleep(50 * time.Millisecond)
	baselineGoroutines := runtime.NumGoroutine()

	t.Run("malformed, unknown type, background true, concurrent 409, and upstream drop recovery", func(t *testing.T) {
		conn, _, err := websocket.DefaultDialer.Dial(env.wsURL(""), env.authHeader())
		require.NoError(t, err)
		defer conn.Close()

		// 1. Malformed JSON -> 400 invalid_event_type, stays open.
		require.NoError(t, conn.WriteMessage(websocket.TextMessage, []byte(`{not-json`)))
		require.NoError(t, conn.SetReadDeadline(time.Now().Add(3*time.Second)))
		_, f1, err := conn.ReadMessage()
		require.NoError(t, err)
		assert.Equal(t, "invalid_event_type", gjson.GetBytes(f1, "error.code").String())

		// 2. Unknown type -> 400 invalid_event_type, stays open.
		require.NoError(t, conn.WriteMessage(websocket.TextMessage, []byte(`{"type":"unknown.event"}`)))
		require.NoError(t, conn.SetReadDeadline(time.Now().Add(3*time.Second)))
		_, f2, err := conn.ReadMessage()
		require.NoError(t, err)
		assert.Equal(t, "invalid_event_type", gjson.GetBytes(f2, "error.code").String())

		// 3. background: true -> 400 rejected via GetAndValidateResponsesRequest, stays open.
		require.NoError(t, conn.WriteMessage(websocket.TextMessage, []byte(`{"type":"response.create","model":"gpt-5","input":"bg","background":true}`)))
		require.NoError(t, conn.SetReadDeadline(time.Now().Add(3*time.Second)))
		_, f3, err := conn.ReadMessage()
		require.NoError(t, err)
		assert.Equal(t, "error", gjson.GetBytes(f3, "type").String())
		assert.Equal(t, int64(400), gjson.GetBytes(f3, "status").Int())
		assert.Contains(t, gjson.GetBytes(f3, "error.message").String(), "background")

		// 4. Concurrent response.create while turn 1 is in-flight -> immediate 409 active_response_in_progress.
		require.NoError(t, conn.WriteMessage(websocket.TextMessage, []byte(`{"type":"response.create","model":"gpt-5","input":"slow"}`)))
		select {
		case <-slowTurnStarted:
		case <-time.After(3 * time.Second):
			t.Fatal("slow turn did not reach upstream")
		}
		require.NoError(t, conn.WriteMessage(websocket.TextMessage, []byte(`{"type":"response.create","model":"gpt-5","input":"second_concurrent"}`)))
		require.NoError(t, conn.SetReadDeadline(time.Now().Add(3*time.Second)))
		_, f4, err := conn.ReadMessage()
		require.NoError(t, err)
		assert.Equal(t, "error", gjson.GetBytes(f4, "type").String())
		assert.Equal(t, int64(409), gjson.GetBytes(f4, "status").Int())
		assert.Equal(t, "active_response_in_progress", gjson.GetBytes(f4, "error.code").String())

		// Unblock slow turn -> completes cleanly without crosstalk!
		close(releaseSlowTurn)
		require.NoError(t, conn.SetReadDeadline(time.Now().Add(3*time.Second)))
		_, f5, err := conn.ReadMessage()
		require.NoError(t, err)
		assert.Equal(t, "response.completed", gjson.GetBytes(f5, "type").String())

		// 5. Abrupt upstream disconnect -> emits error (or recovers via retry) and next turn succeeds cleanly.
		dropNextUpstream.Store(true)
		require.NoError(t, conn.WriteMessage(websocket.TextMessage, []byte(`{"type":"response.create","model":"gpt-5","input":"after_drop"}`)))
		require.NoError(t, conn.SetReadDeadline(time.Now().Add(3*time.Second)))
		_, f6, err := conn.ReadMessage()
		require.NoError(t, err)
		// With RetryTimes=1 on same channel / pool, it either retries and succeeds or returns an error event cleanly.
		evType := gjson.GetBytes(f6, "type").String()
		assert.True(t, evType == "response.completed" || evType == "error", "unexpected event type: %s", evType)
	})

	t.Run("oversized frame closes with 1009", func(t *testing.T) {
		restore := operation_setting.SetResponsesWSSettingForTest(operation_setting.ResponsesWSSetting{
			Enabled:                    true,
			MaxConcurrentTurnsPerConn:  1,
			MaxFrameBytes:              1024,
			ReadTimeoutSeconds:         5,
			IdleTimeoutSeconds:         30,
			MaxConnDurationSeconds:     60,
			PingIntervalSeconds:        30,
			PongTimeoutSeconds:         15,
			MaxConnsPerUser:            10,
			UpstreamDialTimeoutSeconds: 5,
		})
		defer restore()

		conn, _, err := websocket.DefaultDialer.Dial(env.wsURL(""), env.authHeader())
		require.NoError(t, err)
		defer conn.Close()

		huge := `{"type":"response.create","model":"gpt-5","input":"` + strings.Repeat("A", 4096) + `"}`
		_ = conn.WriteMessage(websocket.TextMessage, []byte(huge))

		require.NoError(t, conn.SetReadDeadline(time.Now().Add(3*time.Second)))
		_, _, readErr := conn.ReadMessage()
		require.Error(t, readErr)
		var closeErr *websocket.CloseError
		require.ErrorAs(t, readErr, &closeErr)
		assert.Equal(t, websocket.CloseMessageTooBig, closeErr.Code)
	})

	t.Run("max connection duration sends websocket_connection_limit_reached and closes 1000", func(t *testing.T) {
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			c, _ := gin.CreateTestContext(w)
			c.Request = r
			ws, err := responsesWSUpgrader.Upgrade(w, r, nil)
			if err != nil {
				return
			}
			defer ws.Close()
			serveResponsesWSSession(c, ws, ResponsesWSSessionConfig{
				MaxConcurrentTurnsPerConn: 1,
				MaxFrameBytes:             4096,
				ReadTimeout:               time.Second,
				IdleTimeout:               5 * time.Second,
				MaxConnDuration:           120 * time.Millisecond,
				PingInterval:              time.Second,
				PongTimeout:               time.Second,
				UpstreamDialTimeout:       time.Second,
			})
		}))
		defer srv.Close()

		wsURL := "ws" + strings.TrimPrefix(srv.URL, "http")
		conn, _, err := websocket.DefaultDialer.Dial(wsURL, nil)
		require.NoError(t, err)
		defer conn.Close()

		require.NoError(t, conn.SetReadDeadline(time.Now().Add(3*time.Second)))
		_, frame, err := conn.ReadMessage()
		require.NoError(t, err)
		assert.Equal(t, "error", gjson.GetBytes(frame, "type").String())
		assert.Equal(t, "websocket_connection_limit_reached", gjson.GetBytes(frame, "error.code").String())

		require.NoError(t, conn.SetReadDeadline(time.Now().Add(3*time.Second)))
		_, _, closeReadErr := conn.ReadMessage()
		require.Error(t, closeReadErr)
		var closeErr *websocket.CloseError
		require.ErrorAs(t, closeReadErr, &closeErr)
		assert.Equal(t, websocket.CloseNormalClosure, closeErr.Code)
	})

	t.Run("idle timeout and ping-pong liveness", func(t *testing.T) {
		var pingReceived atomic.Int32
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			c, _ := gin.CreateTestContext(w)
			c.Request = r
			ws, err := responsesWSUpgrader.Upgrade(w, r, nil)
			if err != nil {
				return
			}
			defer ws.Close()
			serveResponsesWSSession(c, ws, ResponsesWSSessionConfig{
				MaxConcurrentTurnsPerConn: 1,
				MaxFrameBytes:             4096,
				ReadTimeout:               500 * time.Millisecond,
				IdleTimeout:               250 * time.Millisecond,
				MaxConnDuration:           5 * time.Second,
				PingInterval:              60 * time.Millisecond,
				PongTimeout:               500 * time.Millisecond,
				UpstreamDialTimeout:       time.Second,
			})
		}))
		defer srv.Close()

		wsURL := "ws" + strings.TrimPrefix(srv.URL, "http")
		conn, _, err := websocket.DefaultDialer.Dial(wsURL, nil)
		require.NoError(t, err)
		defer conn.Close()
		conn.SetPingHandler(func(appData string) error {
			pingReceived.Add(1)
			return conn.WriteControl(websocket.PongMessage, []byte(appData), time.Now().Add(time.Second))
		})

		require.NoError(t, conn.SetReadDeadline(time.Now().Add(3*time.Second)))
		_, _, readErr := conn.ReadMessage()
		require.Error(t, readErr, "idle connection must be closed after IdleTimeout")
		assert.GreaterOrEqual(t, pingReceived.Load(), int32(1), "server must send ping frames on PingInterval")
	})

	// Verify no goroutine leaks after all WS sessions close.
	require.Eventually(t, func() bool {
		runtime.GC()
		// Allow a tiny slack (+6) for background HTTP/SQLite/report pool workers.
		return runtime.NumGoroutine() <= baselineGoroutines+6
	}, 3*time.Second, 50*time.Millisecond, "goroutines should return to baseline after WS sessions close (baseline=%d, current=%d)", baselineGoroutines, runtime.NumGoroutine())
}

// Verify HTTP/SSE degraded path end-to-end through controller with previous_response_id affinity.
func TestResponsesWSControllerAutoDegradeAndAffinity(t *testing.T) {
	var wsAttempts atomic.Int32
	var httpRequests atomic.Int32
	var seenPrevIDs []string
	var mu sync.Mutex

	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if strings.EqualFold(r.Header.Get("Upgrade"), "websocket") {
			wsAttempts.Add(1)
			w.WriteHeader(http.StatusNotFound)
			return
		}
		body, _ := io.ReadAll(r.Body)
		n := httpRequests.Add(1)
		mu.Lock()
		seenPrevIDs = append(seenPrevIDs, gjson.GetBytes(body, "previous_response_id").String())
		mu.Unlock()

		respID := fmt.Sprintf("resp_http_%d", n)
		w.Header().Set("Content-Type", "text/event-stream")
		w.WriteHeader(http.StatusOK)
		_, _ = io.WriteString(w, strings.Join([]string{
			`event: response.created`,
			fmt.Sprintf(`data: {"type":"response.created","response":{"id":%q,"status":"in_progress","model":"gpt-5"}}`, respID),
			``,
			`event: response.output_text.delta`,
			fmt.Sprintf(`data: {"type":"response.output_text.delta","output_index":0,"content_index":0,"item_id":"m%d","delta":"http_turn_%d"}`, n, n),
			``,
			`event: response.completed`,
			fmt.Sprintf(`data: {"type":"response.completed","response":{"id":%q,"status":"completed","model":"gpt-5","output":[{"type":"message","id":"m%d","role":"assistant","content":[{"type":"output_text","text":"http_turn_%d"}]}],"usage":{"input_tokens":30,"output_tokens":10,"total_tokens":40}}}`, respID, n, n),
			``,
			`data: [DONE]`,
			``,
		}, "\n"))
	}))
	t.Cleanup(upstream.Close)

	baseURL := upstream.URL
	ch := &model.Channel{
		Id: 801, Name: "ws-autodegrade-ch", Type: constant.ChannelTypeOpenAI, Key: "sk-k",
		Status: common.ChannelStatusEnabled, Models: "gpt-5", Group: "default", BaseURL: &baseURL, Weight: common.GetPointer(uint(10)),
	}
	env := setupResponsesWSTestEnv(t, ch)

	conn, _, err := websocket.DefaultDialer.Dial(env.wsURL(""), env.authHeader())
	require.NoError(t, err)
	defer conn.Close()

	// Turn 1: auto -> 404 -> degrades to HTTP/SSE.
	require.NoError(t, conn.WriteMessage(websocket.TextMessage, []byte(`{"type":"response.create","model":"gpt-5","input":"turn1"}`)))
	var resp1ID string
	for {
		require.NoError(t, conn.SetReadDeadline(time.Now().Add(5*time.Second)))
		_, msg, readErr := conn.ReadMessage()
		require.NoError(t, readErr)
		evType := gjson.GetBytes(msg, "type").String()
		require.NotEqual(t, "error", evType, "unexpected error frame: %s", string(msg))
		if evType == "response.completed" {
			resp1ID = gjson.GetBytes(msg, "response.id").String()
			break
		}
	}
	assert.Equal(t, "resp_http_1", resp1ID)
	assert.Equal(t, int32(1), wsAttempts.Load())
	assert.Equal(t, int32(1), httpRequests.Load())

	// Turn 2: previous_response_id preserved, skips WS dial via negative cache.
	require.NoError(t, conn.WriteMessage(websocket.TextMessage, []byte(`{"type":"response.create","model":"gpt-5","previous_response_id":"resp_http_1","input":"turn2"}`)))
	for {
		require.NoError(t, conn.SetReadDeadline(time.Now().Add(5*time.Second)))
		_, msg, readErr := conn.ReadMessage()
		require.NoError(t, readErr)
		evType := gjson.GetBytes(msg, "type").String()
		require.NotEqual(t, "error", evType, "unexpected error frame: %s", string(msg))
		if evType == "response.completed" {
			break
		}
	}
	assert.Equal(t, int32(1), wsAttempts.Load())
	assert.Equal(t, int32(2), httpRequests.Load())

	mu.Lock()
	assert.Equal(t, []string{"", "resp_http_1"}, seenPrevIDs)
	mu.Unlock()

	var logs []model.Log
	require.Eventually(t, func() bool {
		logs = nil
		_ = env.db.Order("id asc").Find(&logs).Error
		return len(logs) == 2
	}, 2*time.Second, 20*time.Millisecond)
	var other map[string]any
	require.NoError(t, common.Unmarshal([]byte(logs[0].Other), &other))
	assert.Equal(t, "ws_http_fallback", other["transport"])
	assert.Equal(t, float64(1), other["ws_turn_index"])
}
