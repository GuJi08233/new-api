package middleware

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"strconv"
	"sync"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/common/limiter"
	"github.com/QuantumNous/new-api/constant"
	"github.com/QuantumNous/new-api/setting"
	"github.com/QuantumNous/new-api/types"

	"github.com/gin-gonic/gin"
	"github.com/go-redis/redis/v8"
)

const (
	ModelRequestRateLimitCountMark        = "MRRL"
	ModelRequestRateLimitSuccessCountMark = "MRRLS"
)

// 检查Redis中的请求限制
func checkRedisRateLimit(ctx context.Context, rdb *redis.Client, key string, maxCount int, duration int64) (bool, error) {
	// 如果maxCount为0，表示不限制
	if maxCount == 0 {
		return true, nil
	}

	// 获取当前计数
	length, err := rdb.LLen(ctx, key).Result()
	if err != nil {
		return false, err
	}

	// 如果未达到限制，允许请求
	if length < int64(maxCount) {
		return true, nil
	}

	// 检查时间窗口
	oldTimeStr, _ := rdb.LIndex(ctx, key, -1).Result()
	oldTime, err := time.Parse(timeFormat, oldTimeStr)
	if err != nil {
		return false, err
	}

	nowTimeStr := time.Now().Format(timeFormat)
	nowTime, err := time.Parse(timeFormat, nowTimeStr)
	if err != nil {
		return false, err
	}
	// 如果在时间窗口内已达到限制，拒绝请求
	subTime := nowTime.Sub(oldTime).Seconds()
	if int64(subTime) < duration {
		rdb.Expire(ctx, key, time.Duration(setting.ModelRequestRateLimitDurationMinutes)*time.Minute)
		return false, nil
	}

	return true, nil
}

// 记录Redis请求
func recordRedisRequest(ctx context.Context, rdb *redis.Client, key string, maxCount int) {
	// 如果maxCount为0，不记录请求
	if maxCount == 0 {
		return
	}

	now := time.Now().Format(timeFormat)
	rdb.LPush(ctx, key, now)
	rdb.LTrim(ctx, key, 0, int64(maxCount-1))
	rdb.Expire(ctx, key, time.Duration(setting.ModelRequestRateLimitDurationMinutes)*time.Minute)
}

// checkRedisModelRateLimit executes the Redis-backed rate-limit checks and returns
// a finalize(success bool) callback when allowed, or a *types.NewAPIError when denied.
func checkRedisModelRateLimit(c *gin.Context, subject string, duration int64, totalMaxCount, successMaxCount int, tokenMaxCount int64, concurrencyLimit int) (func(bool), *types.NewAPIError) {
	ctx := context.Background()
	rdb := common.RDB

	// 1. 检查成功请求数限制
	successKey := fmt.Sprintf("rateLimit:%s:%s", ModelRequestRateLimitSuccessCountMark, subject)
	allowed, err := checkRedisRateLimit(ctx, rdb, successKey, successMaxCount, duration)
	if err != nil {
		fmt.Println("检查成功请求数限制失败:", err.Error())
		return nil, types.NewErrorWithStatusCode(errors.New("rate_limit_check_failed"), types.ErrorCodeInvalidRequest, http.StatusInternalServerError, types.ErrOptionWithSkipRetry(), types.ErrOptionWithNoRecordErrorLog())
	}
	if !allowed {
		return nil, types.NewErrorWithStatusCode(
			fmt.Errorf("您已达到请求数限制：%d分钟内最多请求%d次", setting.ModelRequestRateLimitDurationMinutes, successMaxCount),
			types.ErrorCodeInvalidRequest, http.StatusTooManyRequests, types.ErrOptionWithSkipRetry(), types.ErrOptionWithNoRecordErrorLog(),
		)
	}

	// 2.检查总请求数限制并记录总请求（当totalMaxCount为0时会自动跳过，使用令牌桶限流器
	if totalMaxCount > 0 {
		totalKey := fmt.Sprintf("rateLimit:%s", subject)
		tb := limiter.New(ctx, rdb)
		allowed, err = tb.Allow(
			ctx,
			totalKey,
			limiter.WithCapacity(int64(totalMaxCount)*duration),
			limiter.WithRate(int64(totalMaxCount)),
			limiter.WithRequested(duration),
		)
		if err != nil {
			fmt.Println("检查总请求数限制失败:", err.Error())
			return nil, types.NewErrorWithStatusCode(errors.New("rate_limit_check_failed"), types.ErrorCodeInvalidRequest, http.StatusInternalServerError, types.ErrOptionWithSkipRetry(), types.ErrOptionWithNoRecordErrorLog())
		}
		if !allowed {
			return nil, types.NewErrorWithStatusCode(
				fmt.Errorf("您已达到总请求数限制：%d分钟内最多请求%d次，包括失败次数，请检查您的请求是否正确", setting.ModelRequestRateLimitDurationMinutes, totalMaxCount),
				types.ErrorCodeInvalidRequest, http.StatusTooManyRequests, types.ErrOptionWithSkipRetry(), types.ErrOptionWithNoRecordErrorLog(),
			)
		}
	}

	// 3. 检查 Token 速率限制（TPM / 每周期最多消耗 Token 数）
	if tokenMaxCount > 0 && duration > 0 {
		allowed, err = common.CheckModelTokenRateLimit(subject, tokenMaxCount, duration)
		if err != nil {
			fmt.Println("检查Token速率限制失败:", err.Error())
			return nil, types.NewErrorWithStatusCode(errors.New("rate_limit_check_failed"), types.ErrorCodeInvalidRequest, http.StatusInternalServerError, types.ErrOptionWithSkipRetry(), types.ErrOptionWithNoRecordErrorLog())
		}
		if !allowed {
			return nil, types.NewErrorWithStatusCode(
				fmt.Errorf("您已达到 Token 速率限制：%d分钟内最多消耗%d个 Token", setting.ModelRequestRateLimitDurationMinutes, tokenMaxCount),
				types.ErrorCodeInvalidRequest, http.StatusTooManyRequests, types.ErrOptionWithSkipRetry(), types.ErrOptionWithNoRecordErrorLog(),
			)
		}
		common.SetContextKey(c, constant.ContextKeyModelRateLimitTokenTarget, common.ModelRateLimitTokenTarget{
			Subject:   subject,
			Duration:  duration,
			MaxTokens: tokenMaxCount,
			StartUnix: time.Now().Unix(),
		})
	}

	// 4. 检查并发请求数限制
	release := func() {}
	if concurrencyLimit > 0 {
		var reqCtx context.Context
		if c.Request != nil {
			reqCtx = c.Request.Context()
		}
		rel, ok, concErr := common.AcquireModelConcurrency(reqCtx, subject, concurrencyLimit)
		if concErr != nil {
			return nil, types.NewErrorWithStatusCode(errors.New("rate_limit_check_failed"), types.ErrorCodeInvalidRequest, http.StatusInternalServerError, types.ErrOptionWithSkipRetry(), types.ErrOptionWithNoRecordErrorLog())
		}
		if !ok {
			return nil, types.NewErrorWithStatusCode(
				fmt.Errorf("您已达到并发请求数限制：最多同时处理%d个请求", concurrencyLimit),
				types.ErrorCodeInvalidRequest, http.StatusTooManyRequests, types.ErrOptionWithSkipRetry(), types.ErrOptionWithNoRecordErrorLog(),
			)
		}
		release = rel
	}

	var once sync.Once
	return func(success bool) {
		once.Do(func() {
			defer release()
			if success {
				recordRedisRequest(ctx, rdb, successKey, successMaxCount)
			}
		})
	}, nil
}

// checkMemoryModelRateLimit executes the in-memory rate-limit checks and returns
// a finalize(success bool) callback when allowed, or a *types.NewAPIError when denied.
func checkMemoryModelRateLimit(c *gin.Context, subject string, duration int64, totalMaxCount, successMaxCount int, tokenMaxCount int64, concurrencyLimit int) (func(bool), *types.NewAPIError) {
	inMemoryRateLimiter.Init(time.Duration(setting.ModelRequestRateLimitDurationMinutes) * time.Minute)

	totalKey := ModelRequestRateLimitCountMark + subject
	successKey := ModelRequestRateLimitSuccessCountMark + subject

	// 1. 检查成功请求数限制（只读校验，不计入失败请求；0 表示不限制）
	if successMaxCount > 0 && !inMemoryRateLimiter.Allow(successKey, successMaxCount, duration) {
		return nil, types.NewErrorWithStatusCode(
			fmt.Errorf("您已达到请求数限制：%d分钟内最多请求%d次", setting.ModelRequestRateLimitDurationMinutes, successMaxCount),
			types.ErrorCodeInvalidRequest, http.StatusTooManyRequests, types.ErrOptionWithSkipRetry(), types.ErrOptionWithNoRecordErrorLog(),
		)
	}

	// 2. 检查总请求数限制（当totalMaxCount为0时跳过）
	if totalMaxCount > 0 && !inMemoryRateLimiter.Request(totalKey, totalMaxCount, duration) {
		return nil, types.NewErrorWithStatusCode(
			fmt.Errorf("您已达到总请求数限制：%d分钟内最多请求%d次，包括失败次数，请检查您的请求是否正确", setting.ModelRequestRateLimitDurationMinutes, totalMaxCount),
			types.ErrorCodeInvalidRequest, http.StatusTooManyRequests, types.ErrOptionWithSkipRetry(), types.ErrOptionWithNoRecordErrorLog(),
		)
	}

	// 3. 检查 Token 速率限制（TPM / 每周期最多消耗 Token 数）
	if tokenMaxCount > 0 && duration > 0 {
		allowed, err := common.CheckModelTokenRateLimit(subject, tokenMaxCount, duration)
		if err != nil {
			return nil, types.NewErrorWithStatusCode(errors.New("rate_limit_check_failed"), types.ErrorCodeInvalidRequest, http.StatusInternalServerError, types.ErrOptionWithSkipRetry(), types.ErrOptionWithNoRecordErrorLog())
		}
		if !allowed {
			return nil, types.NewErrorWithStatusCode(
				fmt.Errorf("您已达到 Token 速率限制：%d分钟内最多消耗%d个 Token", setting.ModelRequestRateLimitDurationMinutes, tokenMaxCount),
				types.ErrorCodeInvalidRequest, http.StatusTooManyRequests, types.ErrOptionWithSkipRetry(), types.ErrOptionWithNoRecordErrorLog(),
			)
		}
		common.SetContextKey(c, constant.ContextKeyModelRateLimitTokenTarget, common.ModelRateLimitTokenTarget{
			Subject:   subject,
			Duration:  duration,
			MaxTokens: tokenMaxCount,
			StartUnix: time.Now().Unix(),
		})
	}

	// 4. 检查并发请求数限制
	release := func() {}
	if concurrencyLimit > 0 {
		var reqCtx context.Context
		if c.Request != nil {
			reqCtx = c.Request.Context()
		}
		rel, ok, concErr := common.AcquireModelConcurrency(reqCtx, subject, concurrencyLimit)
		if concErr != nil {
			return nil, types.NewErrorWithStatusCode(errors.New("rate_limit_check_failed"), types.ErrorCodeInvalidRequest, http.StatusInternalServerError, types.ErrOptionWithSkipRetry(), types.ErrOptionWithNoRecordErrorLog())
		}
		if !ok {
			return nil, types.NewErrorWithStatusCode(
				fmt.Errorf("您已达到并发请求数限制：最多同时处理%d个请求", concurrencyLimit),
				types.ErrorCodeInvalidRequest, http.StatusTooManyRequests, types.ErrOptionWithSkipRetry(), types.ErrOptionWithNoRecordErrorLog(),
			)
		}
		release = rel
	}

	var once sync.Once
	return func(success bool) {
		once.Do(func() {
			defer release()
			if successMaxCount > 0 && success {
				inMemoryRateLimiter.Request(successKey, successMaxCount, duration)
			}
		})
	}, nil
}

// CheckModelRequestRateLimit runs the model request rate-limit checks for a single
// request or WebSocket turn. When allowed, callers must invoke the returned
// finalize(success) callback once the request completes so concurrency slots are
// released and successful requests are recorded.
func CheckModelRequestRateLimit(c *gin.Context) (func(success bool), *types.NewAPIError) {
	if !setting.ModelRequestRateLimitEnabled {
		return func(bool) {}, nil
	}

	duration := int64(setting.ModelRequestRateLimitDurationMinutes * 60)
	totalMaxCount := setting.ModelRequestRateLimitCount
	successMaxCount := setting.ModelRequestRateLimitSuccessCount
	tokenMaxCount := setting.ModelRequestRateLimitTokenCount
	concurrencyLimit := setting.ModelRequestRateLimitConcurrency

	group := common.GetContextKeyString(c, constant.ContextKeyTokenGroup)
	if group == "" {
		group = common.GetContextKeyString(c, constant.ContextKeyUserGroup)
	}

	// 独立配置的分组按用户与分组计数；其余分组共享用户全局额度。
	subject := strconv.Itoa(c.GetInt("id"))
	groupTotalCount, groupSuccessCount, groupTokenCount, groupConcurrency, found := setting.GetGroupRateLimitConfig(group)
	if found {
		totalMaxCount = groupTotalCount
		successMaxCount = groupSuccessCount
		tokenMaxCount = groupTokenCount
		concurrencyLimit = groupConcurrency
		subject += ":" + group
	}

	if common.RedisEnabled {
		return checkRedisModelRateLimit(c, subject, duration, totalMaxCount, successMaxCount, tokenMaxCount, concurrencyLimit)
	}
	return checkMemoryModelRateLimit(c, subject, duration, totalMaxCount, successMaxCount, tokenMaxCount, concurrencyLimit)
}

// ModelRequestRateLimit 模型请求限流中间件
func ModelRequestRateLimit() func(c *gin.Context) {
	return func(c *gin.Context) {
		finalize, apiErr := CheckModelRequestRateLimit(c)
		if apiErr != nil {
			abortWithOpenAiMessage(c, apiErr.StatusCode, apiErr.Error())
			return
		}
		completed := false
		defer func() {
			finalize(completed && c.Writer.Status() < 400)
		}()
		c.Next()
		completed = true
	}
}
