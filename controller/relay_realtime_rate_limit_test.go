package controller

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/constant"
	"github.com/QuantumNous/new-api/dto"
	"github.com/QuantumNous/new-api/middleware"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/relay/channel/openai"
	relaycommon "github.com/QuantumNous/new-api/relay/common"
	"github.com/QuantumNous/new-api/service"
	"github.com/QuantumNous/new-api/setting"
	"github.com/alicebob/miniredis/v2"
	"github.com/gin-gonic/gin"
	"github.com/go-redis/redis/v8"
	"github.com/gorilla/websocket"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func realtimeSocketPair(t *testing.T) (*websocket.Conn, *websocket.Conn) {
	t.Helper()
	accepted := make(chan *websocket.Conn, 1)
	upgrader := websocket.Upgrader{}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		conn, err := upgrader.Upgrade(w, r, nil)
		if err == nil {
			accepted <- conn
		}
	}))
	defer server.Close()
	peer, _, err := websocket.DefaultDialer.Dial("ws"+strings.TrimPrefix(server.URL, "http"), nil)
	require.NoError(t, err)
	conn := <-accepted
	t.Cleanup(func() { _ = peer.Close(); _ = conn.Close() })
	require.NoError(t, peer.SetReadDeadline(time.Now().Add(5*time.Second)))
	return conn, peer
}

func TestRealtimeCancellationAndTurnLimits(t *testing.T) {
	prevEnabled, prevGroups := setting.ModelRequestRateLimitEnabled, setting.ModelRequestRateLimitGroup2JSONString()
	prevRedis, prevClient := common.RedisEnabled, common.RDB
	t.Cleanup(func() {
		setting.ModelRequestRateLimitEnabled = prevEnabled
		require.NoError(t, setting.UpdateModelRequestRateLimitGroupByJSONString(prevGroups))
		common.RedisEnabled, common.RDB = prevRedis, prevClient
	})
	setting.ModelRequestRateLimitEnabled = true
	require.NoError(t, setting.UpdateModelRequestRateLimitGroupByJSONString(`{"realtime":[0,10,50,1]}`))
	server := miniredis.RunT(t)
	client := redis.NewClient(&redis.Options{Addr: server.Addr()})
	t.Cleanup(func() { require.NoError(t, client.Close()) })
	common.RDB = client
	for idx, backend := range []string{"memory", "redis"} {
		common.RedisEnabled = backend == "redis"
		for i, reason := range []string{"cancel", "tpm"} {
			t.Run(backend+"/"+reason, func(t *testing.T) {
				id := 7630000 + idx*10 + i
				in, downstream := realtimeSocketPair(t)
				out, upstream := realtimeSocketPair(t)
				ctx, cancel := context.WithCancel(t.Context())
				defer cancel()
				c, _ := gin.CreateTestContext(httptest.NewRecorder())
				c.Request = httptest.NewRequestWithContext(ctx, http.MethodGet, "/v1/realtime", nil)
				c.Set("id", id)
				common.SetContextKey(c, constant.ContextKeyTokenGroup, "realtime")
				settings := dto.ChannelSettings{ConcurrencyLimit: 1, RateLimitMaxTokens: 100}
				info := &relaycommon.RelayInfo{ClientWs: in, TargetWs: out, ChannelMeta: &relaycommon.ChannelMeta{ChannelId: id, ChannelSetting: settings}}
				finish, rateErr := middleware.CheckModelRequestRateLimit(c)
				require.Nil(t, rateErr)
				require.Nil(t, middleware.BindModelRequestRateLimit(c, 0))
				finishAttempt, channelErr := service.BeginChannelAttempt(c, id, settings)
				require.Nil(t, channelErr)
				done := make(chan struct{})
				go func() {
					defer close(done)
					defer finish(false)
					defer finishAttempt(false)
					openai.OpenaiRealtimeHandler(c, info)
				}()
				require.NoError(t, upstream.WriteMessage(websocket.TextMessage, []byte(`{"type":"response.done","response":{"usage":{"total_tokens":50}}}`)))
				_, _, err := downstream.ReadMessage()
				require.NoError(t, err)
				config := model.NewChannelRequestLimitConfig(settings)
				assert.EqualValues(t, 50, model.GetChannelPeriodTokenCount(id, config))
				if reason == "cancel" {
					cancel()
				} else {
					require.NoError(t, downstream.WriteMessage(websocket.TextMessage, []byte(`{"type":"response.create"}`)))
					_, _, err = downstream.ReadMessage()
					assert.True(t, websocket.IsCloseError(err, websocket.ClosePolicyViolation))
				}
				select {
				case <-done:
				case <-time.After(5 * time.Second):
					t.Fatal("blocked WebSocket readers kept admission open")
				}
				_, _, err = upstream.ReadMessage()
				assert.Error(t, err, "no rejected turn should reach upstream")
				release, ok, err := common.AcquireModelConcurrency(t.Context(), strconv.Itoa(id)+":realtime", 1)
				require.NoError(t, err)
				require.True(t, ok)
				defer release()
				next, err := model.BeginChannelAttempt(t.Context(), id, config)
				require.NoError(t, err)
				next(false)
			})
		}
	}
}
