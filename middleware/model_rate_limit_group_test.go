package middleware

import (
	"net/http"
	"net/http/httptest"
	"strconv"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/constant"
	"github.com/QuantumNous/new-api/setting"
	"github.com/alicebob/miniredis/v2"
	"github.com/gin-gonic/gin"
	"github.com/go-redis/redis/v8"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func setupModelRateLimitTest(t *testing.T) *miniredis.Miniredis {
	t.Helper()
	previousEnabled, previousMinutes := setting.ModelRequestRateLimitEnabled, setting.ModelRequestRateLimitDurationMinutes
	previousTotal, previousSuccess := setting.ModelRequestRateLimitCount, setting.ModelRequestRateLimitSuccessCount
	previousTokens, previousConc := setting.ModelRequestRateLimitTokenCount, setting.ModelRequestRateLimitConcurrency
	previousGroups, previousGroupTokens, previousGroupConc := setting.ModelRequestRateLimitGroup, setting.ModelRequestRateLimitGroupTokens, setting.ModelRequestRateLimitGroupConcurrency
	previousRedisEnabled, previousRedis := common.RedisEnabled, common.RDB
	t.Cleanup(func() {
		setting.ModelRequestRateLimitEnabled, setting.ModelRequestRateLimitDurationMinutes = previousEnabled, previousMinutes
		setting.ModelRequestRateLimitCount, setting.ModelRequestRateLimitSuccessCount = previousTotal, previousSuccess
		setting.ModelRequestRateLimitTokenCount, setting.ModelRequestRateLimitConcurrency = previousTokens, previousConc
		setting.ModelRequestRateLimitGroup, setting.ModelRequestRateLimitGroupTokens, setting.ModelRequestRateLimitGroupConcurrency = previousGroups, previousGroupTokens, previousGroupConc
		common.RedisEnabled, common.RDB = previousRedisEnabled, previousRedis
	})
	server := miniredis.RunT(t)
	client := redis.NewClient(&redis.Options{Addr: server.Addr()})
	t.Cleanup(func() { require.NoError(t, client.Close()) })
	common.RDB = client
	setting.ModelRequestRateLimitEnabled, setting.ModelRequestRateLimitDurationMinutes = true, 1
	setting.ModelRequestRateLimitCount, setting.ModelRequestRateLimitSuccessCount = 0, 0
	setting.ModelRequestRateLimitTokenCount, setting.ModelRequestRateLimitConcurrency = 0, 0
	return server
}

func TestModelRateLimitIsolatesConfiguredGroupsAndSharesGlobalLimit(t *testing.T) {
	setupModelRateLimitTest(t)
	setting.ModelRequestRateLimitGroupTokens, setting.ModelRequestRateLimitGroupConcurrency = map[string]int64{}, map[string]int{}

	for index, tc := range []struct {
		name   string
		redis  bool
		global [2]int
		large  [2]int
		small  [2]int
	}{
		{name: "memory success", global: [2]int{0, 1}, large: [2]int{0, 3}, small: [2]int{0, 1}},
		{name: "redis success", redis: true, global: [2]int{0, 1}, large: [2]int{0, 3}, small: [2]int{0, 1}},
		{name: "memory total", global: [2]int{1, 1000}, large: [2]int{3, 1000}, small: [2]int{1, 1000}},
		{name: "redis total", redis: true, global: [2]int{1, 1000}, large: [2]int{3, 1000}, small: [2]int{1, 1000}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			common.RedisEnabled = tc.redis
			setting.ModelRequestRateLimitCount, setting.ModelRequestRateLimitSuccessCount = tc.global[0], tc.global[1]
			setting.ModelRequestRateLimitGroup = map[string][2]int{"large": tc.large, "small": tc.small}
			router := gin.New()
			router.GET("/:group", func(c *gin.Context) {
				c.Set("id", 7300000+index)
				common.SetContextKey(c, constant.ContextKeyTokenGroup, c.Param("group"))
			}, ModelRequestRateLimit(), func(c *gin.Context) {
				// A same-group retry must not increment either request counter twice.
				for range 2 {
					if err := BindModelRequestRateLimit(c, 0); err != nil {
						c.Status(err.StatusCode)
						return
					}
				}
				c.Status(http.StatusOK)
			})
			for _, step := range []struct {
				group  string
				status int
			}{
				{"large", http.StatusOK}, {"large", http.StatusOK},
				{"small", http.StatusOK}, {"small", http.StatusTooManyRequests},
				{"large", http.StatusOK}, {"large", http.StatusTooManyRequests},
				{"global-a", http.StatusOK}, {"global-b", http.StatusTooManyRequests},
			} {
				response := httptest.NewRecorder()
				router.ServeHTTP(response, httptest.NewRequest(http.MethodGet, "/"+step.group, nil))
				assert.Equal(t, step.status, response.Code, "group %s", step.group)
			}
		})
	}
}

func TestModelRateLimitTokenAndConcurrencyLimits(t *testing.T) {
	setupModelRateLimitTest(t)
	setting.ModelRequestRateLimitSuccessCount = 1000
	setting.ModelRequestRateLimitTokenCount = 500
	setting.ModelRequestRateLimitConcurrency = 1
	// "legacy" uses 2-element format (defaults TPM=0, conc=0); "limited" sets TPM=100, conc=1.
	require.NoError(t, setting.UpdateModelRequestRateLimitGroupByJSONString(`{"legacy":[0,1000],"limited":[0,1000,100,1],"concGroup":[0,2,0,1]}`))

	for index, useRedis := range []bool{false, true} {
		name := "memory"
		if useRedis {
			name = "redis"
		}
		t.Run(name, func(t *testing.T) {
			common.RedisEnabled = useRedis
			userID := 7400000 + index

			// 1. TPM enforcement & group isolation
			router := gin.New()
			router.GET("/:group", func(c *gin.Context) {
				c.Set("id", userID)
				common.SetContextKey(c, constant.ContextKeyTokenGroup, c.Param("group"))
			}, ModelRequestRateLimit(), func(c *gin.Context) {
				if target, ok := common.GetContextKeyType[common.ModelRateLimitTokenTarget](c, constant.ContextKeyModelRateLimitTokenTarget); ok {
					common.RecordModelTokenRateLimit(target.Subject, 120, target.Duration)
				}
				c.Status(http.StatusOK)
			})

			rec := httptest.NewRecorder()
			router.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/limited", nil))
			require.Equal(t, http.StatusOK, rec.Code)

			rec = httptest.NewRecorder()
			router.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/limited", nil))
			assert.Equal(t, http.StatusTooManyRequests, rec.Code, "limited group must block once TPM=100 is exceeded")

			// legacy group has TPM=0 and conc=0, overriding global TPM=500.
			for range 3 {
				rec = httptest.NewRecorder()
				router.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/legacy", nil))
				assert.Equal(t, http.StatusOK, rec.Code)
			}

			// Unconfigured group falls back to global TPM=500 (5*120=600 >= 500 blocks 6th).
			for range 5 {
				rec = httptest.NewRecorder()
				router.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/global", nil))
				require.Equal(t, http.StatusOK, rec.Code)
			}
			rec = httptest.NewRecorder()
			router.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/global", nil))
			assert.Equal(t, http.StatusTooManyRequests, rec.Code, "global group must block at >= 500 tokens")

			// 2. Per-group concurrency enforcement (conc=1 for "concGroup")
			entered := make(chan struct{})
			release := make(chan struct{})
			concRouter := gin.New()
			concRouter.GET("/:group/:selected", func(c *gin.Context) {
				c.Set("id", userID+100)
				common.SetContextKey(c, constant.ContextKeyTokenGroup, c.Param("group"))
			}, ModelRequestRateLimit(), func(c *gin.Context) {
				common.SetContextKey(c, constant.ContextKeyAutoGroup, c.Param("selected"))
				if err := BindModelRequestRateLimit(c, 0); err != nil {
					c.Status(err.StatusCode)
					return
				}
				if c.Param("group") == "concGroup" {
					close(entered)
					<-release
				}
				c.Status(http.StatusOK)
			})

			var firstCode atomic.Int32
			var wg sync.WaitGroup
			wg.Add(1)
			go func() {
				defer wg.Done()
				w := httptest.NewRecorder()
				concRouter.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/concGroup/concGroup", nil))
				firstCode.Store(int32(w.Code))
			}()
			<-entered

			request := func(path string) int {
				w := httptest.NewRecorder()
				concRouter.ServeHTTP(w, httptest.NewRequest(http.MethodGet, path, nil))
				return w.Code
			}
			assert.Equal(t, http.StatusTooManyRequests, request("/auto/concGroup"))
			assert.Equal(t, http.StatusTooManyRequests, request("/legacy,concGroup/concGroup"))
			assert.Equal(t, http.StatusOK, request("/concGroup,legacy/legacy"))

			close(release)
			wg.Wait()
			assert.EqualValues(t, http.StatusOK, firstCode.Load())
			assert.Equal(t, http.StatusOK, request("/auto/concGroup"), "rejections must not consume success quota")
			assert.Equal(t, http.StatusTooManyRequests, request("/auto/concGroup"))
		})
	}
}

func TestMemoryModelRateLimitZeroSuccessCountAndFailedRequests(t *testing.T) {
	previousEnabled, previousMinutes := setting.ModelRequestRateLimitEnabled, setting.ModelRequestRateLimitDurationMinutes
	previousTotal, previousSuccess := setting.ModelRequestRateLimitCount, setting.ModelRequestRateLimitSuccessCount
	previousTokens, previousConc := setting.ModelRequestRateLimitTokenCount, setting.ModelRequestRateLimitConcurrency
	previousGroups, previousGroupTokens, previousGroupConc := setting.ModelRequestRateLimitGroup, setting.ModelRequestRateLimitGroupTokens, setting.ModelRequestRateLimitGroupConcurrency
	previousRedisEnabled := common.RedisEnabled
	t.Cleanup(func() {
		setting.ModelRequestRateLimitEnabled, setting.ModelRequestRateLimitDurationMinutes = previousEnabled, previousMinutes
		setting.ModelRequestRateLimitCount, setting.ModelRequestRateLimitSuccessCount = previousTotal, previousSuccess
		setting.ModelRequestRateLimitTokenCount, setting.ModelRequestRateLimitConcurrency = previousTokens, previousConc
		setting.ModelRequestRateLimitGroup, setting.ModelRequestRateLimitGroupTokens, setting.ModelRequestRateLimitGroupConcurrency = previousGroups, previousGroupTokens, previousGroupConc
		common.RedisEnabled = previousRedisEnabled
	})

	common.RedisEnabled = false
	setting.ModelRequestRateLimitEnabled = true
	setting.ModelRequestRateLimitDurationMinutes = 1
	setting.ModelRequestRateLimitCount = 0
	setting.ModelRequestRateLimitSuccessCount = 0
	setting.ModelRequestRateLimitTokenCount = 500
	setting.ModelRequestRateLimitConcurrency = 0
	setting.ModelRequestRateLimitGroup = map[string][2]int{}
	setting.ModelRequestRateLimitGroupTokens = map[string]int64{}
	setting.ModelRequestRateLimitGroupConcurrency = map[string]int{}

	t.Run("zero success limit does not block TPM-only config", func(t *testing.T) {
		router := gin.New()
		router.GET("/ok", func(c *gin.Context) {
			c.Set("id", 7500001)
		}, ModelRequestRateLimit(), func(c *gin.Context) {
			c.Status(http.StatusOK)
		})
		for range 3 {
			rec := httptest.NewRecorder()
			router.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/ok", nil))
			assert.Equal(t, http.StatusOK, rec.Code)
		}
	})

	t.Run("failed requests do not consume memory success quota and 429 returns OpenAI JSON", func(t *testing.T) {
		setting.ModelRequestRateLimitSuccessCount = 1
		setting.ModelRequestRateLimitTokenCount = 0

		router := gin.New()
		router.GET("/fail", func(c *gin.Context) {
			c.Set("id", 7500002)
		}, ModelRequestRateLimit(), func(c *gin.Context) {
			c.Status(http.StatusBadRequest)
		})
		router.GET("/ok", func(c *gin.Context) {
			c.Set("id", 7500002)
		}, ModelRequestRateLimit(), func(c *gin.Context) {
			c.Status(http.StatusOK)
		})

		// Two 400 responses must not burn the single success slot.
		for range 2 {
			rec := httptest.NewRecorder()
			router.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/fail", nil))
			assert.Equal(t, http.StatusBadRequest, rec.Code)
		}
		rec := httptest.NewRecorder()
		router.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/ok", nil))
		require.Equal(t, http.StatusOK, rec.Code)

		// Next request exceeds success limit=1 and returns structured OpenAI error body.
		blocked := httptest.NewRecorder()
		router.ServeHTTP(blocked, httptest.NewRequest(http.MethodGet, "/ok", nil))
		assert.Equal(t, http.StatusTooManyRequests, blocked.Code)
		assert.Contains(t, blocked.Body.String(), `"error"`)
	})
}

func TestModelRateLimitRebindsReservationAndConcurrency(t *testing.T) {
	setupModelRateLimitTest(t)
	for i, backend := range []string{"memory", "redis"} {
		t.Run(backend, func(t *testing.T) {
			common.RedisEnabled = backend == "redis"
			require.NoError(t, setting.UpdateModelRequestRateLimitGroupByJSONString(`{"A":[0,2,100,1],"B":[0,2,100,1]}`))
			userID := 7600000 + i
			c, _ := gin.CreateTestContext(httptest.NewRecorder())
			c.Request = httptest.NewRequest(http.MethodPost, "/", nil)
			c.Set("id", userID)
			common.SetContextKey(c, constant.ContextKeyTokenGroup, "A,B,free")
			finish, err := CheckModelRequestRateLimit(c)
			require.Nil(t, err)
			defer finish(false)
			// A request already in flight must continue using the original group table.
			require.NoError(t, setting.UpdateModelRequestRateLimitGroupByJSONString(`{}`))
			common.SetContextKey(c, constant.ContextKeyAutoGroup, "A")
			require.Nil(t, BindModelRequestRateLimit(c, 80))
			require.Nil(t, BindModelRequestRateLimit(c, 80), "same group retry must reuse slot and reservation")
			a := strconv.Itoa(userID) + ":A"
			allowed, checkErr := common.CheckModelTokenRateLimit(a, 80, 60)
			require.NoError(t, checkErr)
			assert.False(t, allowed)

			common.SetContextKey(c, constant.ContextKeyAutoGroup, "B")
			require.Nil(t, BindModelRequestRateLimit(c, 80))
			allowed, checkErr = common.CheckModelTokenRateLimit(a, 1, 60)
			require.NoError(t, checkErr)
			assert.True(t, allowed, "old reservation leaked")
			release, ok, acquireErr := common.AcquireModelConcurrency(c.Request.Context(), a, 1)
			require.NoError(t, acquireErr)
			require.True(t, ok, "old concurrency slot leaked")
			defer release()
			target, found := common.GetContextKeyType[common.ModelRateLimitTokenTarget](c, constant.ContextKeyModelRateLimitTokenTarget)
			require.True(t, found)
			require.NotNil(t, target.Settle)
			target.Settle(35)
			finish(true)
			b := strconv.Itoa(userID) + ":B"
			for limit, want := range map[int64]bool{35: false, 36: true} {
				allowed, checkErr = common.CheckModelTokenRateLimit(b, limit, 60)
				require.NoError(t, checkErr)
				assert.Equal(t, want, allowed, "only actual usage should settle")
			}

			c.Set("id", userID+10)
			require.NoError(t, setting.UpdateModelRequestRateLimitGroupByJSONString(`{"A":[0,2,100,1]}`))
			finish, err = CheckModelRequestRateLimit(c)
			require.Nil(t, err)
			defer finish(false)
			common.SetContextKey(c, constant.ContextKeyAutoGroup, "A")
			require.Nil(t, BindModelRequestRateLimit(c, 80))
			common.SetContextKey(c, constant.ContextKeyAutoGroup, "free")
			require.Nil(t, BindModelRequestRateLimit(c, 80))
			_, found = common.GetContextKeyType[common.ModelRateLimitTokenTarget](c, constant.ContextKeyModelRateLimitTokenTarget)
			assert.False(t, found, "an unlimited group must not settle the previous reservation")
			allowed, checkErr = common.CheckModelTokenRateLimit(strconv.Itoa(userID+10)+":A", 1, 60)
			require.NoError(t, checkErr)
			assert.True(t, allowed)
		})
	}
}

func TestModelRateLimitFailedRequestsKeepSuccessQuota(t *testing.T) {
	setupModelRateLimitTest(t)
	common.RedisEnabled = false
	setting.ModelRequestRateLimitSuccessCount = 1
	setting.ModelRequestRateLimitConcurrency = 1
	setting.ModelRequestRateLimitTokenCount = 10
	for i, reason := range []string{"tpm", "channel", "panic"} {
		t.Run(reason, func(t *testing.T) {
			id := 7610000 + i
			router := gin.New()
			router.GET("/:result", func(c *gin.Context) {
				defer func() {
					if recover() != nil {
						c.AbortWithStatus(http.StatusInternalServerError)
					}
				}()
				c.Set("id", id)
				c.Next()
			}, ModelRequestRateLimit(), func(c *gin.Context) {
				switch c.Param("result") {
				case "channel":
					c.Status(http.StatusTooManyRequests)
				case "panic":
					panic("upstream failed")
				default:
					c.Status(http.StatusOK)
				}
			})
			request := func(path string) int {
				w := httptest.NewRecorder()
				router.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/"+path, nil))
				return w.Code
			}
			switch reason {
			case "tpm":
				_, release, ok, err := common.ReserveModelTokenRateLimit(t.Context(), strconv.Itoa(id), 10, 60, 10)
				require.NoError(t, err)
				require.True(t, ok)
				assert.Equal(t, http.StatusTooManyRequests, request(reason))
				release()
			case "channel":
				assert.Equal(t, http.StatusTooManyRequests, request(reason))
			case "panic":
				assert.Equal(t, http.StatusInternalServerError, request(reason))
			}
			assert.Equal(t, http.StatusOK, request("ok"))
			assert.Equal(t, http.StatusTooManyRequests, request("ok"))
		})
	}
}

func TestModelRateLimitRedisSuccessUsesAdmissionDuration(t *testing.T) {
	server := setupModelRateLimitTest(t)
	common.RedisEnabled = true
	setting.ModelRequestRateLimitSuccessCount = 1
	c, _ := gin.CreateTestContext(httptest.NewRecorder())
	c.Request = httptest.NewRequest(http.MethodGet, "/", nil)
	c.Set("id", 7620000)
	first, err := CheckModelRequestRateLimit(c)
	require.Nil(t, err)
	common.OptionMapRWMutex.Lock()
	setting.ModelRequestRateLimitDurationMinutes = 5
	common.OptionMapRWMutex.Unlock()
	first(true)
	assert.Equal(t, time.Minute, server.TTL("rateLimit:MRRLS:7620000"))
	c.Set("id", 7620001)
	second, err := CheckModelRequestRateLimit(c)
	require.Nil(t, err)
	second(true)
	assert.Equal(t, 5*time.Minute, server.TTL("rateLimit:MRRLS:7620001"))
}
