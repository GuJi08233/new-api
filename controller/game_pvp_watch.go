package controller

import (
	"context"
	"fmt"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
)

const pvpRedisChannel = "game:room:notify"

// gameRoomWatchers 让长轮询在房间有变化时立即返回。本进程里的变化由 notifyLocal 立即唤醒；启用 Redis 时通过 Pub/Sub
// 广播给其他节点，同时保留后台 DB poll 作为订阅异常时的兜底轮询。等多少人，每个进程每秒也只查一次库，没有等待者时退出。
type gameRoomWatchers struct {
	mu sync.Mutex
	// waiters 按房间记着每个等待者看到的房间版本。
	waiters   map[int]map[chan struct{}]int
	polling   bool
	subCancel context.CancelFunc
}

var gameRoomWatch = &gameRoomWatchers{waiters: map[int]map[chan struct{}]int{}}

// watch 登记一个看到了 version 版房间的等待者，房间有变化时往返回的通道里发一个信号。
func (w *gameRoomWatchers) watch(roomId int, version int) (<-chan struct{}, func()) {
	ch := make(chan struct{}, 1)
	w.mu.Lock()
	set := w.waiters[roomId]
	if set == nil {
		set = map[chan struct{}]int{}
		w.waiters[roomId] = set
	}
	set[ch] = version
	if !w.polling {
		w.polling = true
		go w.poll()
	}
	if common.RedisEnabled && w.subCancel == nil {
		subCtx, stop := context.WithCancel(context.Background())
		w.subCancel = stop
		go w.listenRedis(subCtx)
	}
	w.mu.Unlock()
	return ch, func() {
		var stop context.CancelFunc
		w.mu.Lock()
		delete(set, ch)
		if len(set) == 0 {
			delete(w.waiters, roomId)
		}
		if len(w.waiters) == 0 && w.subCancel != nil {
			stop = w.subCancel
			w.subCancel = nil
		}
		w.mu.Unlock()
		if stop != nil {
			stop()
		}
	}
}

func (w *gameRoomWatchers) notifyLocal(roomId int) {
	w.mu.Lock()
	for ch := range w.waiters[roomId] {
		select {
		case ch <- struct{}{}:
		default:
		}
	}
	w.mu.Unlock()
}

func (w *gameRoomWatchers) notify(roomId int) {
	w.notifyLocal(roomId)
	if common.RedisEnabled {
		if err := common.RedisPublish(pvpRedisChannel, strconv.Itoa(roomId)); err != nil {
			common.SysError(fmt.Sprintf("failed to publish game room notification %d: %v", roomId, err))
		}
	}
}

func (w *gameRoomWatchers) handleNotifyMessage(payload string) {
	roomId, err := strconv.Atoi(strings.TrimSpace(payload))
	if err != nil || roomId <= 0 {
		return
	}
	w.notifyLocal(roomId)
}

func (w *gameRoomWatchers) listenRedis(ctx context.Context) {
	for ctx.Err() == nil {
		pubsub := common.RedisSubscribe(ctx, pvpRedisChannel)
		if pubsub == nil {
			return
		}
		ch := pubsub.Channel()
	readLoop:
		for {
			select {
			case <-ctx.Done():
				_ = pubsub.Close()
				return
			case msg, ok := <-ch:
				if !ok {
					_ = pubsub.Close()
					break readLoop
				}
				w.handleNotifyMessage(msg.Payload)
			}
		}
		if ctx.Err() != nil {
			return
		}
		select {
		case <-ctx.Done():
			return
		case <-time.After(pvpPollInterval):
		}
	}
}

// poll 是在后台读库、发现别的节点上变化的循环，见 gameRoomWatchers。
func (w *gameRoomWatchers) poll() {
	ticker := time.NewTicker(pvpPollInterval)
	defer ticker.Stop()
	for range ticker.C {
		w.mu.Lock()
		if len(w.waiters) == 0 {
			w.polling = false
			stop := w.subCancel
			w.subCancel = nil
			w.mu.Unlock()
			if stop != nil {
				stop()
			}
			return
		}
		ids := make([]int, 0, len(w.waiters))
		for id := range w.waiters {
			ids = append(ids, id)
		}
		w.mu.Unlock()
		versions, err := model.GetGameRoomVersions(ids)
		if err != nil {
			common.SysError(fmt.Sprintf("failed to poll game room versions: %v", err))
			continue
		}
		w.mu.Lock()
		for _, id := range ids {
			// 读不到的房间也唤醒，让等待者自己读出错误返回。
			latest, found := versions[id]
			for ch, seen := range w.waiters[id] {
				if found && latest <= seen {
					continue
				}
				select {
				case ch <- struct{}{}:
				default:
				}
			}
		}
		w.mu.Unlock()
	}
}
