package middleware

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/alicebob/miniredis/v2"
	"github.com/gin-gonic/gin"
	"github.com/go-redis/redis/v8"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestGameWagerRateLimits(t *testing.T) {
	server := miniredis.RunT(t)
	client := redis.NewClient(&redis.Options{Addr: server.Addr()})
	previousEnabled, previousClient := common.RedisEnabled, common.RDB
	common.RedisEnabled, common.RDB = true, client
	t.Cleanup(func() {
		common.RedisEnabled, common.RDB = previousEnabled, previousClient
		require.NoError(t, client.Close())
	})

	// 同一用户依次用满各操作的额度，验证不同操作互不占用次数。
	for _, tc := range []struct {
		scope   string
		limiter func(string) gin.HandlerFunc
		limit   int
	}{
		{"mines-start", GameWagerStartRateLimit, 60},
		{"crash-start", GameWagerStartRateLimit, 60},
		{"hilo-start", GameWagerStartRateLimit, 60},
		{"blackjack-deal", GameWagerStartRateLimit, 60},
		{"plinko-drop", GameSpinRateLimit, 120},
	} {
		t.Run(tc.scope, func(t *testing.T) {
			userID, calls := 101, 0
			router := gin.New()
			router.POST("/", func(c *gin.Context) {
				c.Set("id", userID)
			}, tc.limiter(tc.scope), func(c *gin.Context) {
				calls++
				c.Status(http.StatusNoContent)
			})
			post := func(addr string) int {
				req := httptest.NewRequest(http.MethodPost, "/", nil)
				req.RemoteAddr = addr
				rec := httptest.NewRecorder()
				router.ServeHTTP(rec, req)
				return rec.Code
			}

			const addr = "203.0.113.7:1234"
			for i := 1; i <= tc.limit; i++ {
				require.Equal(t, http.StatusNoContent, post(addr), "request %d", i)
			}
			require.Equal(t, http.StatusTooManyRequests, post(addr))
			require.Equal(t, http.StatusTooManyRequests, post("198.51.100.9:1234"))
			assert.Equal(t, tc.limit, calls)

			userID = 102
			require.Equal(t, http.StatusNoContent, post(addr))
			assert.Equal(t, tc.limit+1, calls)
		})
	}
}
