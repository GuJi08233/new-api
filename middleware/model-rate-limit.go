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
	"github.com/QuantumNous/new-api/service"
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
		rdb.Expire(ctx, key, time.Duration(duration)*time.Second)
		return false, nil
	}

	return true, nil
}

// 记录Redis请求
func recordRedisRequest(ctx context.Context, rdb *redis.Client, key string, maxCount int, duration int64) {
	// 如果maxCount为0，不记录请求
	if maxCount == 0 {
		return
	}

	now := time.Now().Format(timeFormat)
	rdb.LPush(ctx, key, now)
	rdb.LTrim(ctx, key, 0, int64(maxCount-1))
	rdb.Expire(ctx, key, time.Duration(duration)*time.Second)
}

func checkRedisModelRateLimit(subject string, duration int64, totalMaxCount, successMaxCount int) (func(), *types.NewAPIError) {
	ctx := context.Background()
	rdb := common.RDB

	// 1. 检查成功请求数限制
	successKey := fmt.Sprintf("rateLimit:%s:%s", ModelRequestRateLimitSuccessCountMark, subject)
	allowed, err := checkRedisRateLimit(ctx, rdb, successKey, successMaxCount, duration)
	if err != nil {
		fmt.Println("检查成功请求数限制失败:", err.Error())
		return nil, modelRateLimitCheckError()
	}
	if !allowed {
		return nil, types.NewErrorWithStatusCode(
			fmt.Errorf("您已达到请求数限制：%d分钟内最多请求%d次", duration/60, successMaxCount),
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
			return nil, modelRateLimitCheckError()
		}
		if !allowed {
			return nil, types.NewErrorWithStatusCode(
				fmt.Errorf("您已达到总请求数限制：%d分钟内最多请求%d次，包括失败次数，请检查您的请求是否正确", duration/60, totalMaxCount),
				types.ErrorCodeInvalidRequest, http.StatusTooManyRequests, types.ErrOptionWithSkipRetry(), types.ErrOptionWithNoRecordErrorLog(),
			)
		}
	}

	return func() { recordRedisRequest(ctx, rdb, successKey, successMaxCount, duration) }, nil
}

func checkMemoryModelRateLimit(subject string, duration int64, totalMaxCount, successMaxCount int) (func(), *types.NewAPIError) {
	inMemoryRateLimiter.Init(time.Duration(duration) * time.Second)

	totalKey := ModelRequestRateLimitCountMark + subject
	successKey := ModelRequestRateLimitSuccessCountMark + subject

	// 1. 检查成功请求数限制（只读校验，不计入失败请求；0 表示不限制）
	if successMaxCount > 0 && !inMemoryRateLimiter.Allow(successKey, successMaxCount, duration) {
		return nil, types.NewErrorWithStatusCode(
			fmt.Errorf("您已达到请求数限制：%d分钟内最多请求%d次", duration/60, successMaxCount),
			types.ErrorCodeInvalidRequest, http.StatusTooManyRequests, types.ErrOptionWithSkipRetry(), types.ErrOptionWithNoRecordErrorLog(),
		)
	}

	// 2. 检查总请求数限制（当totalMaxCount为0时跳过）
	if totalMaxCount > 0 && !inMemoryRateLimiter.Request(totalKey, totalMaxCount, duration) {
		return nil, types.NewErrorWithStatusCode(
			fmt.Errorf("您已达到总请求数限制：%d分钟内最多请求%d次，包括失败次数，请检查您的请求是否正确", duration/60, totalMaxCount),
			types.ErrorCodeInvalidRequest, http.StatusTooManyRequests, types.ErrOptionWithSkipRetry(), types.ErrOptionWithNoRecordErrorLog(),
		)
	}

	return func() {
		if successMaxCount > 0 {
			inMemoryRateLimiter.Request(successKey, successMaxCount, duration)
		}
	}, nil
}

// One admission follows the selected counter through retries. Only the final
// counter can record success, while failed attempts still count towards total.
type modelRateLimitAdmission struct {
	config        setting.ModelRateLimitSnapshot
	group         string
	subject       string
	finish        func(bool)
	releaseTokens func()
}

func (a *modelRateLimitAdmission) close(c *gin.Context, success bool) {
	if a.finish == nil {
		return
	}
	if a.releaseTokens != nil {
		a.releaseTokens()
		a.releaseTokens = nil
	}
	common.SetContextKey(c, constant.ContextKeyModelRateLimitTokenTarget, nil)
	a.finish(success)
	a.finish = nil
	a.subject = ""
}

func (a *modelRateLimitAdmission) admit(c *gin.Context, group string) *types.NewAPIError {
	limits, separate := a.config.LimitsForGroup(group)
	subject := strconv.Itoa(c.GetInt("id"))
	if separate {
		subject += ":" + group
	}
	if subject == a.subject {
		return nil
	}
	a.close(c, false)

	duration := a.config.DurationSeconds
	check := checkMemoryModelRateLimit
	if common.RedisEnabled {
		check = checkRedisModelRateLimit
	}
	recordSuccess, apiErr := check(subject, duration, limits.Total, limits.Success)
	if apiErr != nil {
		return apiErr
	}
	if limits.Tokens > 0 && duration > 0 {
		allowed, err := common.CheckModelTokenRateLimit(subject, limits.Tokens, duration)
		if err != nil {
			return modelRateLimitCheckError()
		}
		if !allowed {
			return modelTokenLimitError(duration, limits.Tokens)
		}
	}

	ctx := context.Background()
	if c.Request != nil {
		ctx = c.Request.Context()
	}
	release, ok, err := common.AcquireModelConcurrency(ctx, subject, limits.Concurrency)
	if err != nil {
		return modelRateLimitCheckError()
	}
	if !ok {
		return types.NewErrorWithStatusCode(
			fmt.Errorf("您已达到并发请求数限制：最多同时处理%d个请求", limits.Concurrency),
			types.ErrorCodeInvalidRequest, http.StatusTooManyRequests, types.ErrOptionWithSkipRetry(), types.ErrOptionWithNoRecordErrorLog(),
		)
	}

	a.subject = subject
	a.finish = func(success bool) {
		defer release()
		if success {
			recordSuccess()
		}
	}
	if limits.Tokens > 0 && duration > 0 {
		common.SetContextKey(c, constant.ContextKeyModelRateLimitTokenTarget, common.ModelRateLimitTokenTarget{
			Subject: subject, Duration: duration, MaxTokens: limits.Tokens, StartUnix: time.Now().Unix(),
		})
	}
	return nil
}

func modelRateLimitCheckError() *types.NewAPIError {
	return types.NewErrorWithStatusCode(errors.New("rate_limit_check_failed"), types.ErrorCodeInvalidRequest, http.StatusInternalServerError, types.ErrOptionWithSkipRetry(), types.ErrOptionWithNoRecordErrorLog())
}

func modelTokenLimitError(duration, limit int64) *types.NewAPIError {
	return types.NewErrorWithStatusCode(
		fmt.Errorf("您已达到 Token 速率限制：%d分钟内最多消耗%d个 Token", duration/60, limit),
		types.ErrorCodeInvalidRequest, http.StatusTooManyRequests, types.ErrOptionWithSkipRetry(), types.ErrOptionWithNoRecordErrorLog(),
	)
}

// CheckModelRequestRateLimit starts a request or WS turn. Multi-candidate groups
// cannot be admitted until routing has selected the effective group.
func CheckModelRequestRateLimit(c *gin.Context) (func(success bool), *types.NewAPIError) {
	config := setting.GetModelRateLimitSnapshot()
	if !config.Enabled {
		return func(bool) {}, nil
	}
	group := common.GetContextKeyString(c, constant.ContextKeyTokenGroup)
	if group == "" {
		group = common.GetContextKeyString(c, constant.ContextKeyUserGroup)
	}
	a := &modelRateLimitAdmission{config: config, group: group}
	if !service.IsMultiCandidateGroup(group) {
		if err := a.admit(c, group); err != nil {
			return nil, err
		}
	}
	common.SetContextKey(c, constant.ContextKeyModelRateLimitAdmission, a)
	var once sync.Once
	return func(success bool) {
		once.Do(func() {
			a.close(c, success)
			common.SetContextKey(c, constant.ContextKeyModelRateLimitAdmission, nil)
		})
	}, nil
}

// BindModelRequestRateLimit runs after channel selection, before upstream work.
// Retries in the same counter keep both their slot and their original reservation.
func BindModelRequestRateLimit(c *gin.Context, estimatedTokens int) *types.NewAPIError {
	a, ok := common.GetContextKeyType[*modelRateLimitAdmission](c, constant.ContextKeyModelRateLimitAdmission)
	if !ok {
		return nil
	}
	if err := a.admit(c, service.ResolveEffectiveGroup(c, a.group)); err != nil {
		return err
	}
	target, ok := common.GetContextKeyType[common.ModelRateLimitTokenTarget](c, constant.ContextKeyModelRateLimitTokenTarget)
	if !ok || a.releaseTokens != nil {
		return nil
	}
	settle, release, allowed, err := common.ReserveModelTokenRateLimit(
		c.Request.Context(), target.Subject, target.MaxTokens, target.Duration, int64(estimatedTokens),
	)
	if err != nil || !allowed {
		a.close(c, false)
		if err != nil {
			return modelRateLimitCheckError()
		}
		return modelTokenLimitError(target.Duration, target.MaxTokens)
	}
	a.releaseTokens = release
	target.Settle = settle
	common.SetContextKey(c, constant.ContextKeyModelRateLimitTokenTarget, target)
	return nil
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
