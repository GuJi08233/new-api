package service

import (
	"context"
	"fmt"
	"sync"
	"sync/atomic"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/logger"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/setting/operation_setting"

	"github.com/bytedance/gopkg/util/gopool"
)

const (
	checkinExpiryTickInterval = 5 * time.Minute
	checkinExpiryBatchSize    = 300
)

var (
	checkinExpiryOnce    sync.Once
	checkinExpiryRunning atomic.Bool
)

// StartCheckinExpiryTask 启动签到额度当日有效的后台清算任务（仅主节点执行）。
func StartCheckinExpiryTask() {
	checkinExpiryOnce.Do(func() {
		if !common.IsMasterNode {
			return
		}
		gopool.Go(func() {
			logger.LogInfo(context.Background(), fmt.Sprintf(
				"checkin quota expiry task started: tick=%s", checkinExpiryTickInterval))
			ticker := time.NewTicker(checkinExpiryTickInterval)
			defer ticker.Stop()

			runCheckinExpiryOnce()
			for range ticker.C {
				runCheckinExpiryOnce()
			}
		})
	})
}

func runCheckinExpiryOnce() {
	setting := operation_setting.GetCheckinSetting()
	if setting == nil || !setting.IsExpireEnabled() {
		return
	}
	if !checkinExpiryRunning.CompareAndSwap(false, true) {
		return
	}
	defer checkinExpiryRunning.Store(false)

	ctx := context.Background()
	today := time.Now().Format("2006-01-02")

	totalSettled := 0
	var totalReclaimed int64

	for {
		date, err := model.OldestUnsettledCheckinDate(today)
		if err != nil {
			logger.LogWarn(ctx, fmt.Sprintf("checkin expiry: query pending date failed: %v", err))
			return
		}
		if date == "" {
			break
		}

		settled, reclaimed, err := model.SettleCheckinDate(date, checkinExpiryBatchSize)
		if err != nil {
			logger.LogWarn(ctx, fmt.Sprintf("checkin expiry: settle %s failed: %v", date, err))
			return
		}
		if settled == 0 {
			break
		}
		totalSettled += settled
		totalReclaimed += reclaimed
	}

	if totalSettled > 0 {
		logger.LogInfo(ctx, fmt.Sprintf(
			"checkin expiry done: settled=%d reclaimed=%s",
			totalSettled, logger.LogQuota(int(totalReclaimed))))
	}
}
