package service

import (
	"context"
	"net/http"
	"net/url"
	"slices"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"
	"unicode/utf8"

	"github.com/QuantumNous/new-api/common"
	"github.com/google/uuid"
)

const (
	ChannelCaptureDefaultDuration    = 10 * time.Minute
	ChannelCaptureMinDuration        = 1 * time.Minute
	ChannelCaptureMaxDuration        = 30 * time.Minute
	ChannelCaptureRetentionAfterStop = 30 * time.Minute
	ChannelCaptureDefaultMaxItems    = 10
	ChannelCaptureMaxItemsLimit      = 20
	ChannelCaptureMaxBodyBytes       = 256 << 10
	ChannelCaptureRedactedValue      = "[REDACTED]"
	VirtualCaptureDefaultModel       = "request-capture"

	channelCaptureRedisActiveKey      = "channel_request_capture:active"
	channelCaptureRedisMetaKeyPrefix  = "channel_request_capture:meta:"
	channelCaptureRedisItemsKeyPrefix = "channel_request_capture:items:"
	virtualCaptureRedisMetaKey        = "virtual_request_capture:meta"
	virtualCaptureRedisItemsKey       = "virtual_request_capture:items"
	channelCaptureRedisSyncInterval   = time.Second
	channelCaptureRedisOpTimeout      = 300 * time.Millisecond
)

type CapturedChannelRequest struct {
	ID                 string              `json:"id"`
	ChannelID          int                 `json:"channel_id"`
	CapturedAt         int64               `json:"captured_at"`
	RequestID          string              `json:"request_id,omitempty"`
	Method             string              `json:"method"`
	ClientPath         string              `json:"client_path"`
	UpstreamURL        string              `json:"upstream_url"`
	OriginModel        string              `json:"origin_model,omitempty"`
	UpstreamModel      string              `json:"upstream_model,omitempty"`
	PassThroughBody    bool                `json:"pass_through_body"`
	PassThroughHeaders bool                `json:"pass_through_headers"`
	ClientHeaders      map[string][]string `json:"client_headers"`
	UpstreamHeaders    map[string][]string `json:"upstream_headers"`
	RequestBody        string              `json:"request_body"`
	RequestBodySize    int64               `json:"request_body_size"`
	RequestBodyTrunc   bool                `json:"request_body_truncated"`
	RequestBodyBinary  bool                `json:"request_body_binary,omitempty"`
	UpstreamStatus     int                 `json:"upstream_status,omitempty"`
	DurationMs         int64               `json:"duration_ms,omitempty"`
	Error              string              `json:"error,omitempty"`
}

type ChannelRequestCaptureSnapshot struct {
	ChannelID int                      `json:"channel_id"`
	Recording bool                     `json:"recording"`
	StartedAt int64                    `json:"started_at,omitempty"`
	ExpiresAt int64                    `json:"expires_at,omitempty"`
	MaxItems  int                      `json:"max_items"`
	Items     []CapturedChannelRequest `json:"items"`
}

type VirtualRequestCaptureSnapshot struct {
	Recording   bool                     `json:"recording"`
	ModelName   string                   `json:"model_name"`
	OwnerUserID int                      `json:"owner_user_id,omitempty"`
	OnlySelf    bool                     `json:"only_self"`
	StartedAt   int64                    `json:"started_at,omitempty"`
	ExpiresAt   int64                    `json:"expires_at,omitempty"`
	MaxItems    int                      `json:"max_items"`
	Items       []CapturedChannelRequest `json:"items"`
}

type virtualCaptureMeta struct {
	Recording   bool   `json:"recording"`
	ModelName   string `json:"model_name"`
	OwnerUserID int    `json:"owner_user_id,omitempty"`
	OnlySelf    bool   `json:"only_self"`
	StartedAt   int64  `json:"started_at,omitempty"`
	ExpiresAt   int64  `json:"expires_at,omitempty"`
	MaxItems    int    `json:"max_items"`
}

type virtualCaptureStore struct {
	mu        sync.RWMutex
	meta      virtualCaptureMeta
	retainTil int64
	items     []CapturedChannelRequest
	active    atomic.Int32

	redisSyncMu   sync.Mutex
	redisLastSync int64
	redisMetaMu   sync.RWMutex
	redisMeta     virtualCaptureMeta
}

var defaultVirtualCaptureStore = &virtualCaptureStore{}

type channelCaptureMeta struct {
	Recording bool  `json:"recording"`
	StartedAt int64 `json:"started_at,omitempty"`
	ExpiresAt int64 `json:"expires_at,omitempty"`
	MaxItems  int   `json:"max_items"`
}

type channelCaptureBucket struct {
	meta      channelCaptureMeta
	retainTil int64
	items     []CapturedChannelRequest
}

type channelCaptureStore struct {
	mu          sync.RWMutex
	buckets     map[int]*channelCaptureBucket
	activeCount atomic.Int32

	redisSyncMu    sync.Mutex
	redisLastSync  int64
	redisActiveSet map[int]struct{}
	redisActiveMu  sync.RWMutex
}

var defaultChannelCaptureStore = &channelCaptureStore{
	buckets:        make(map[int]*channelCaptureBucket),
	redisActiveSet: make(map[int]struct{}),
}

func useChannelCaptureRedis() bool {
	return common.RedisEnabled && common.RDB != nil
}

func normalizeChannelCaptureOptions(duration time.Duration, maxItems int) (time.Duration, int) {
	if duration <= 0 {
		duration = ChannelCaptureDefaultDuration
	} else if duration < ChannelCaptureMinDuration {
		duration = ChannelCaptureMinDuration
	} else if duration > ChannelCaptureMaxDuration {
		duration = ChannelCaptureMaxDuration
	}
	if maxItems <= 0 {
		maxItems = ChannelCaptureDefaultMaxItems
	} else if maxItems > ChannelCaptureMaxItemsLimit {
		maxItems = ChannelCaptureMaxItemsLimit
	}
	return duration, maxItems
}

func IsChannelRequestCaptureActive(channelID int) bool {
	return defaultChannelCaptureStore.isActive(channelID, time.Now())
}

func StartChannelRequestCapture(channelID int, duration time.Duration, maxItems int, clearExisting bool) ChannelRequestCaptureSnapshot {
	return defaultChannelCaptureStore.start(channelID, duration, maxItems, clearExisting, time.Now())
}

func StopChannelRequestCapture(channelID int) ChannelRequestCaptureSnapshot {
	return defaultChannelCaptureStore.stop(channelID, time.Now())
}

func ClearChannelRequestCapture(channelID int) ChannelRequestCaptureSnapshot {
	return defaultChannelCaptureStore.clear(channelID)
}

func GetChannelRequestCapture(channelID int) ChannelRequestCaptureSnapshot {
	return defaultChannelCaptureStore.get(channelID, time.Now())
}

func RecordChannelRequestCapture(channelID int, item CapturedChannelRequest) bool {
	return defaultChannelCaptureStore.record(channelID, item, time.Now())
}

func (s *channelCaptureStore) isActive(channelID int, now time.Time) bool {
	if channelID <= 0 {
		return false
	}
	if useChannelCaptureRedis() {
		return s.isActiveRedis(channelID, now)
	}
	if s.activeCount.Load() == 0 {
		return false
	}
	nowMs := now.UnixMilli()
	s.mu.RLock()
	bucket := s.buckets[channelID]
	active := bucket != nil && bucket.meta.Recording && bucket.meta.ExpiresAt > nowMs
	s.mu.RUnlock()
	if !active {
		s.pruneExpiredMemory(nowMs)
	}
	return active
}

func (s *channelCaptureStore) isActiveRedis(channelID int, now time.Time) bool {
	nowNs := now.UnixNano()
	lastSync := atomic.LoadInt64(&s.redisLastSync)
	if nowNs-lastSync >= int64(channelCaptureRedisSyncInterval) {
		s.syncRedisActiveSet(nowNs)
	}
	s.redisActiveMu.RLock()
	_, exists := s.redisActiveSet[channelID]
	s.redisActiveMu.RUnlock()
	if !exists {
		return false
	}
	meta, ok := s.loadRedisMeta(channelID)
	if !ok || !meta.Recording || meta.ExpiresAt <= now.UnixMilli() {
		s.removeFromRedisActiveSet(channelID)
		return false
	}
	return true
}

func (s *channelCaptureStore) syncRedisActiveSet(nowNs int64) {
	s.redisSyncMu.Lock()
	defer s.redisSyncMu.Unlock()
	if nowNs-atomic.LoadInt64(&s.redisLastSync) < int64(channelCaptureRedisSyncInterval) {
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), channelCaptureRedisOpTimeout)
	defer cancel()
	members, err := common.RDB.SMembers(ctx, channelCaptureRedisActiveKey).Result()
	if err != nil {
		atomic.StoreInt64(&s.redisLastSync, nowNs)
		return
	}
	next := make(map[int]struct{}, len(members))
	for _, member := range members {
		if id, err := strconv.Atoi(strings.TrimSpace(member)); err == nil && id > 0 {
			next[id] = struct{}{}
		}
	}
	s.redisActiveMu.Lock()
	s.redisActiveSet = next
	s.redisActiveMu.Unlock()
	atomic.StoreInt64(&s.redisLastSync, nowNs)
}

func (s *channelCaptureStore) addToRedisActiveSet(channelID int) {
	s.redisActiveMu.Lock()
	s.redisActiveSet[channelID] = struct{}{}
	s.redisActiveMu.Unlock()
	ctx, cancel := context.WithTimeout(context.Background(), channelCaptureRedisOpTimeout)
	defer cancel()
	_ = common.RDB.SAdd(ctx, channelCaptureRedisActiveKey, strconv.Itoa(channelID)).Err()
}

func (s *channelCaptureStore) removeFromRedisActiveSet(channelID int) {
	s.redisActiveMu.Lock()
	delete(s.redisActiveSet, channelID)
	s.redisActiveMu.Unlock()
	ctx, cancel := context.WithTimeout(context.Background(), channelCaptureRedisOpTimeout)
	defer cancel()
	_ = common.RDB.SRem(ctx, channelCaptureRedisActiveKey, strconv.Itoa(channelID)).Err()
}

func (s *channelCaptureStore) loadRedisMeta(channelID int) (channelCaptureMeta, bool) {
	ctx, cancel := context.WithTimeout(context.Background(), channelCaptureRedisOpTimeout)
	defer cancel()
	raw, err := common.RDB.Get(ctx, channelCaptureRedisMetaKeyPrefix+strconv.Itoa(channelID)).Result()
	if err != nil || raw == "" {
		return channelCaptureMeta{}, false
	}
	var meta channelCaptureMeta
	if err := common.UnmarshalJsonStr(raw, &meta); err != nil {
		return channelCaptureMeta{}, false
	}
	return meta, true
}

func (s *channelCaptureStore) saveRedisMeta(channelID int, meta channelCaptureMeta, ttl time.Duration) {
	raw, err := common.Marshal(meta)
	if err != nil {
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), channelCaptureRedisOpTimeout)
	defer cancel()
	_ = common.RDB.Set(ctx, channelCaptureRedisMetaKeyPrefix+strconv.Itoa(channelID), string(raw), ttl).Err()
}

func (s *channelCaptureStore) loadRedisItems(channelID int, maxItems int) []CapturedChannelRequest {
	if maxItems <= 0 {
		maxItems = ChannelCaptureDefaultMaxItems
	}
	ctx, cancel := context.WithTimeout(context.Background(), channelCaptureRedisOpTimeout)
	defer cancel()
	rawItems, err := common.RDB.LRange(ctx, channelCaptureRedisItemsKeyPrefix+strconv.Itoa(channelID), 0, int64(maxItems-1)).Result()
	if err != nil || len(rawItems) == 0 {
		return []CapturedChannelRequest{}
	}
	items := make([]CapturedChannelRequest, 0, len(rawItems))
	for _, raw := range rawItems {
		var item CapturedChannelRequest
		if err := common.UnmarshalJsonStr(raw, &item); err == nil {
			items = append(items, item)
		}
	}
	return items
}

func (s *channelCaptureStore) start(channelID int, duration time.Duration, maxItems int, clearExisting bool, now time.Time) ChannelRequestCaptureSnapshot {
	if channelID <= 0 {
		return ChannelRequestCaptureSnapshot{Items: []CapturedChannelRequest{}}
	}
	duration, maxItems = normalizeChannelCaptureOptions(duration, maxItems)
	nowMs := now.UnixMilli()
	expiresAt := now.Add(duration).UnixMilli()
	meta := channelCaptureMeta{
		Recording: true,
		StartedAt: nowMs,
		ExpiresAt: expiresAt,
		MaxItems:  maxItems,
	}
	retainTTL := duration + ChannelCaptureRetentionAfterStop

	if useChannelCaptureRedis() {
		itemsKey := channelCaptureRedisItemsKeyPrefix + strconv.Itoa(channelID)
		ctx, cancel := context.WithTimeout(context.Background(), channelCaptureRedisOpTimeout)
		if clearExisting {
			_ = common.RDB.Del(ctx, itemsKey).Err()
		} else {
			_ = common.RDB.LTrim(ctx, itemsKey, 0, int64(maxItems-1)).Err()
			_ = common.RDB.Expire(ctx, itemsKey, retainTTL).Err()
		}
		cancel()
		s.saveRedisMeta(channelID, meta, retainTTL)
		s.addToRedisActiveSet(channelID)
		return ChannelRequestCaptureSnapshot{
			ChannelID: channelID,
			Recording: true,
			StartedAt: meta.StartedAt,
			ExpiresAt: meta.ExpiresAt,
			MaxItems:  meta.MaxItems,
			Items:     s.loadRedisItems(channelID, maxItems),
		}
	}

	s.mu.Lock()
	defer s.mu.Unlock()
	s.pruneExpiredMemoryLocked(nowMs)
	bucket := s.buckets[channelID]
	if bucket == nil {
		bucket = &channelCaptureBucket{}
		s.buckets[channelID] = bucket
	}
	bucket.meta = meta
	bucket.retainTil = now.Add(retainTTL).UnixMilli()
	if clearExisting {
		bucket.items = nil
	} else if len(bucket.items) > maxItems {
		bucket.items = bucket.items[:maxItems]
	}
	s.recomputeActiveCountLocked(nowMs)
	return snapshotFromBucket(channelID, bucket, nowMs)
}

func (s *channelCaptureStore) stop(channelID int, now time.Time) ChannelRequestCaptureSnapshot {
	if channelID <= 0 {
		return ChannelRequestCaptureSnapshot{Items: []CapturedChannelRequest{}}
	}
	nowMs := now.UnixMilli()

	if useChannelCaptureRedis() {
		s.removeFromRedisActiveSet(channelID)
		meta, ok := s.loadRedisMeta(channelID)
		if !ok {
			return ChannelRequestCaptureSnapshot{
				ChannelID: channelID,
				Recording: false,
				MaxItems:  ChannelCaptureDefaultMaxItems,
				Items:     []CapturedChannelRequest{},
			}
		}
		meta.Recording = false
		meta.ExpiresAt = 0
		if meta.MaxItems <= 0 {
			meta.MaxItems = ChannelCaptureDefaultMaxItems
		}
		s.saveRedisMeta(channelID, meta, ChannelCaptureRetentionAfterStop)
		ctx, cancel := context.WithTimeout(context.Background(), channelCaptureRedisOpTimeout)
		_ = common.RDB.Expire(ctx, channelCaptureRedisItemsKeyPrefix+strconv.Itoa(channelID), ChannelCaptureRetentionAfterStop).Err()
		cancel()
		return ChannelRequestCaptureSnapshot{
			ChannelID: channelID,
			Recording: false,
			StartedAt: meta.StartedAt,
			MaxItems:  meta.MaxItems,
			Items:     s.loadRedisItems(channelID, meta.MaxItems),
		}
	}

	s.mu.Lock()
	defer s.mu.Unlock()
	s.pruneExpiredMemoryLocked(nowMs)
	bucket := s.buckets[channelID]
	if bucket == nil {
		return ChannelRequestCaptureSnapshot{
			ChannelID: channelID,
			Recording: false,
			MaxItems:  ChannelCaptureDefaultMaxItems,
			Items:     []CapturedChannelRequest{},
		}
	}
	bucket.meta.Recording = false
	bucket.meta.ExpiresAt = 0
	bucket.retainTil = now.Add(ChannelCaptureRetentionAfterStop).UnixMilli()
	s.recomputeActiveCountLocked(nowMs)
	return snapshotFromBucket(channelID, bucket, nowMs)
}

func (s *channelCaptureStore) clear(channelID int) ChannelRequestCaptureSnapshot {
	if channelID <= 0 {
		return ChannelRequestCaptureSnapshot{Items: []CapturedChannelRequest{}}
	}
	if useChannelCaptureRedis() {
		s.removeFromRedisActiveSet(channelID)
		ctx, cancel := context.WithTimeout(context.Background(), channelCaptureRedisOpTimeout)
		_ = common.RDB.Del(
			ctx,
			channelCaptureRedisMetaKeyPrefix+strconv.Itoa(channelID),
			channelCaptureRedisItemsKeyPrefix+strconv.Itoa(channelID),
		).Err()
		cancel()
		return ChannelRequestCaptureSnapshot{
			ChannelID: channelID,
			Recording: false,
			MaxItems:  ChannelCaptureDefaultMaxItems,
			Items:     []CapturedChannelRequest{},
		}
	}

	s.mu.Lock()
	defer s.mu.Unlock()
	delete(s.buckets, channelID)
	s.recomputeActiveCountLocked(time.Now().UnixMilli())
	return ChannelRequestCaptureSnapshot{
		ChannelID: channelID,
		Recording: false,
		MaxItems:  ChannelCaptureDefaultMaxItems,
		Items:     []CapturedChannelRequest{},
	}
}

func (s *channelCaptureStore) get(channelID int, now time.Time) ChannelRequestCaptureSnapshot {
	if channelID <= 0 {
		return ChannelRequestCaptureSnapshot{Items: []CapturedChannelRequest{}}
	}
	nowMs := now.UnixMilli()

	if useChannelCaptureRedis() {
		meta, ok := s.loadRedisMeta(channelID)
		if !ok {
			return ChannelRequestCaptureSnapshot{
				ChannelID: channelID,
				Recording: false,
				MaxItems:  ChannelCaptureDefaultMaxItems,
				Items:     []CapturedChannelRequest{},
			}
		}
		if meta.MaxItems <= 0 {
			meta.MaxItems = ChannelCaptureDefaultMaxItems
		}
		recording := meta.Recording && meta.ExpiresAt > nowMs
		if meta.Recording && !recording {
			s.removeFromRedisActiveSet(channelID)
		}
		expiresAt := meta.ExpiresAt
		if !recording {
			expiresAt = 0
		}
		return ChannelRequestCaptureSnapshot{
			ChannelID: channelID,
			Recording: recording,
			StartedAt: meta.StartedAt,
			ExpiresAt: expiresAt,
			MaxItems:  meta.MaxItems,
			Items:     s.loadRedisItems(channelID, meta.MaxItems),
		}
	}

	s.mu.Lock()
	defer s.mu.Unlock()
	s.pruneExpiredMemoryLocked(nowMs)
	bucket := s.buckets[channelID]
	if bucket == nil {
		return ChannelRequestCaptureSnapshot{
			ChannelID: channelID,
			Recording: false,
			MaxItems:  ChannelCaptureDefaultMaxItems,
			Items:     []CapturedChannelRequest{},
		}
	}
	return snapshotFromBucket(channelID, bucket, nowMs)
}

func (s *channelCaptureStore) record(channelID int, item CapturedChannelRequest, now time.Time) bool {
	if channelID <= 0 {
		return false
	}
	nowMs := now.UnixMilli()
	sanitized := sanitizeCapturedRequest(channelID, item, nowMs)

	if useChannelCaptureRedis() {
		meta, ok := s.loadRedisMeta(channelID)
		if !ok || !meta.Recording || meta.ExpiresAt <= nowMs {
			s.removeFromRedisActiveSet(channelID)
			return false
		}
		maxItems := meta.MaxItems
		if maxItems <= 0 {
			maxItems = ChannelCaptureDefaultMaxItems
		}
		raw, err := common.Marshal(sanitized)
		if err != nil {
			return false
		}
		itemsKey := channelCaptureRedisItemsKeyPrefix + strconv.Itoa(channelID)
		retainTTL := time.Until(time.UnixMilli(meta.ExpiresAt)) + ChannelCaptureRetentionAfterStop
		if retainTTL < ChannelCaptureRetentionAfterStop {
			retainTTL = ChannelCaptureRetentionAfterStop
		}
		ctx, cancel := context.WithTimeout(context.Background(), channelCaptureRedisOpTimeout)
		defer cancel()
		pipe := common.RDB.Pipeline()
		pipe.LPush(ctx, itemsKey, string(raw))
		pipe.LTrim(ctx, itemsKey, 0, int64(maxItems-1))
		pipe.Expire(ctx, itemsKey, retainTTL)
		_, err = pipe.Exec(ctx)
		return err == nil
	}

	s.mu.Lock()
	defer s.mu.Unlock()
	s.pruneExpiredMemoryLocked(nowMs)
	bucket := s.buckets[channelID]
	if bucket == nil || !bucket.meta.Recording || bucket.meta.ExpiresAt <= nowMs {
		return false
	}
	maxItems := bucket.meta.MaxItems
	if maxItems <= 0 {
		maxItems = ChannelCaptureDefaultMaxItems
	}
	bucket.items = append([]CapturedChannelRequest{sanitized}, bucket.items...)
	if len(bucket.items) > maxItems {
		bucket.items = bucket.items[:maxItems]
	}
	return true
}

func (s *channelCaptureStore) pruneExpiredMemory(nowMs int64) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.pruneExpiredMemoryLocked(nowMs)
}

func (s *channelCaptureStore) pruneExpiredMemoryLocked(nowMs int64) {
	for id, bucket := range s.buckets {
		if bucket.meta.Recording && bucket.meta.ExpiresAt <= nowMs {
			bucket.meta.Recording = false
			bucket.meta.ExpiresAt = 0
		}
		if !bucket.meta.Recording && bucket.retainTil > 0 && bucket.retainTil <= nowMs {
			delete(s.buckets, id)
		}
	}
	s.recomputeActiveCountLocked(nowMs)
}

func (s *channelCaptureStore) recomputeActiveCountLocked(nowMs int64) {
	var count int32
	for _, bucket := range s.buckets {
		if bucket.meta.Recording && bucket.meta.ExpiresAt > nowMs {
			count++
		}
	}
	s.activeCount.Store(count)
}

func snapshotFromBucket(channelID int, bucket *channelCaptureBucket, nowMs int64) ChannelRequestCaptureSnapshot {
	recording := bucket.meta.Recording && bucket.meta.ExpiresAt > nowMs
	expiresAt := bucket.meta.ExpiresAt
	if !recording {
		expiresAt = 0
	}
	maxItems := bucket.meta.MaxItems
	if maxItems <= 0 {
		maxItems = ChannelCaptureDefaultMaxItems
	}
	items := make([]CapturedChannelRequest, len(bucket.items))
	copy(items, bucket.items)
	return ChannelRequestCaptureSnapshot{
		ChannelID: channelID,
		Recording: recording,
		StartedAt: bucket.meta.StartedAt,
		ExpiresAt: expiresAt,
		MaxItems:  maxItems,
		Items:     items,
	}
}

func sanitizeCapturedRequest(channelID int, item CapturedChannelRequest, nowMs int64) CapturedChannelRequest {
	item.ChannelID = channelID
	if item.ID == "" {
		item.ID = uuid.NewString()
	}
	if item.CapturedAt == 0 {
		item.CapturedAt = nowMs
	}
	item.ClientPath = SanitizeCapturedURL(item.ClientPath)
	item.UpstreamURL = SanitizeCapturedURL(item.UpstreamURL)
	item.ClientHeaders = ScrubCapturedHeadersMap(item.ClientHeaders)
	item.UpstreamHeaders = ScrubCapturedHeadersMap(item.UpstreamHeaders)
	if len(item.RequestBody) > ChannelCaptureMaxBodyBytes {
		item.RequestBody = item.RequestBody[:ChannelCaptureMaxBodyBytes]
		item.RequestBodyTrunc = true
	}
	if item.RequestBody != "" && !utf8.ValidString(item.RequestBody) {
		item.RequestBody = ""
		item.RequestBodyBinary = true
	}
	return item
}

func ScrubCapturedHeaders(headers http.Header) map[string][]string {
	if len(headers) == 0 {
		return map[string][]string{}
	}
	return ScrubCapturedHeadersMap(map[string][]string(headers))
}

func ScrubCapturedHeadersMap(headers map[string][]string) map[string][]string {
	if len(headers) == 0 {
		return map[string][]string{}
	}
	scrubbed := make(map[string][]string, len(headers))
	for name, values := range headers {
		trimmedName := strings.TrimSpace(name)
		if trimmedName == "" || len(values) == 0 {
			continue
		}
		if isSensitiveCapturedHeaderName(trimmedName) {
			scrubbed[trimmedName] = []string{ChannelCaptureRedactedValue}
			continue
		}
		cloned := make([]string, len(values))
		for i, value := range values {
			if isSensitiveCapturedHeaderValue(value) {
				cloned[i] = ChannelCaptureRedactedValue
			} else {
				cloned[i] = value
			}
		}
		scrubbed[trimmedName] = cloned
	}
	return scrubbed
}

func isSensitiveCapturedHeaderName(name string) bool {
	lower := strings.ToLower(strings.TrimSpace(name))
	switch lower {
	case "authorization",
		"proxy-authorization",
		"x-api-key",
		"api-key",
		"x-goog-api-key",
		"mj-api-secret",
		"cookie",
		"cookie2",
		"set-cookie",
		"set-cookie2",
		"new-api-user",
		"www-authenticate",
		"authentication-info":
		return true
	}
	for _, suffix := range []string{
		"-api-key",
		"-apikey",
		"-token",
		"-secret",
		"-authorization",
		"-credential",
		"-cookie",
	} {
		if strings.HasSuffix(lower, suffix) {
			return true
		}
	}
	return false
}

func isSensitiveCapturedHeaderValue(value string) bool {
	trimmed := strings.TrimSpace(value)
	lower := strings.ToLower(trimmed)
	for _, prefix := range []string{
		"bearer ",
		"basic ",
		"sk-",
		"aiza",
		"ghp_",
		"gho_",
		"github_pat_",
		"xoxb-",
		"xoxp-",
		"aws4-hmac-sha256 ",
	} {
		if strings.HasPrefix(lower, prefix) {
			return true
		}
	}
	return false
}

func SanitizeCapturedURL(rawURL string) string {
	trimmed := strings.TrimSpace(rawURL)
	if trimmed == "" {
		return ""
	}
	parsed, err := url.Parse(trimmed)
	if err != nil {
		return trimmed
	}
	parsed.User = nil
	parsed.Fragment = ""
	parsed.RawFragment = ""
	if parsed.RawQuery != "" {
		query := parsed.Query()
		changed := false
		for key := range query {
			if isSensitiveCapturedQueryKey(key) {
				query.Set(key, ChannelCaptureRedactedValue)
				changed = true
			}
		}
		if changed {
			parsed.RawQuery = query.Encode()
		}
	}
	return parsed.String()
}

func isSensitiveCapturedQueryKey(key string) bool {
	switch strings.ToLower(strings.TrimSpace(key)) {
	case "key",
		"api_key",
		"api-key",
		"apikey",
		"x-api-key",
		"access_token",
		"refresh_token",
		"id_token",
		"token",
		"authorization",
		"auth",
		"client_secret",
		"secret",
		"password",
		"passwd",
		"signature",
		"sig":
		return true
	default:
		return false
	}
}

func CloneHTTPHeaderMap(headers http.Header) map[string][]string {
	if len(headers) == 0 {
		return map[string][]string{}
	}
	out := make(map[string][]string, len(headers))
	for key, values := range headers {
		out[key] = slices.Clone(values)
	}
	return out
}

func normalizeVirtualCaptureModelName(modelName string) string {
	trimmed := strings.TrimSpace(modelName)
	if trimmed == "" || len(trimmed) > 128 {
		return VirtualCaptureDefaultModel
	}
	return trimmed
}

func StartVirtualRequestCapture(ownerUserID int, modelName string, duration time.Duration, maxItems int, clearExisting bool, onlySelf bool) VirtualRequestCaptureSnapshot {
	return defaultVirtualCaptureStore.start(ownerUserID, modelName, duration, maxItems, clearExisting, onlySelf, time.Now())
}

func StopVirtualRequestCapture() VirtualRequestCaptureSnapshot {
	return defaultVirtualCaptureStore.stop(time.Now())
}

func ClearVirtualRequestCapture() VirtualRequestCaptureSnapshot {
	return defaultVirtualCaptureStore.clear()
}

func GetVirtualRequestCapture() VirtualRequestCaptureSnapshot {
	return defaultVirtualCaptureStore.get(time.Now())
}

func MatchVirtualRequestCapture(userID int, modelName string) bool {
	return defaultVirtualCaptureStore.matches(userID, modelName, time.Now())
}

func ActiveVirtualCaptureModelForUser(userID int) string {
	return defaultVirtualCaptureStore.activeModelForUser(userID, time.Now())
}

func RecordVirtualRequestCapture(item CapturedChannelRequest) (CapturedChannelRequest, bool) {
	return defaultVirtualCaptureStore.record(item, time.Now())
}

func (s *virtualCaptureStore) loadRedisMeta() (virtualCaptureMeta, bool) {
	ctx, cancel := context.WithTimeout(context.Background(), channelCaptureRedisOpTimeout)
	defer cancel()
	raw, err := common.RDB.Get(ctx, virtualCaptureRedisMetaKey).Result()
	if err != nil || raw == "" {
		return virtualCaptureMeta{}, false
	}
	var meta virtualCaptureMeta
	if err := common.UnmarshalJsonStr(raw, &meta); err != nil {
		return virtualCaptureMeta{}, false
	}
	return meta, true
}

func (s *virtualCaptureStore) saveRedisMeta(meta virtualCaptureMeta, ttl time.Duration) {
	raw, err := common.Marshal(meta)
	if err != nil {
		return
	}
	s.redisMetaMu.Lock()
	s.redisMeta = meta
	s.redisMetaMu.Unlock()
	atomic.StoreInt64(&s.redisLastSync, time.Now().UnixNano())
	ctx, cancel := context.WithTimeout(context.Background(), channelCaptureRedisOpTimeout)
	defer cancel()
	_ = common.RDB.Set(ctx, virtualCaptureRedisMetaKey, string(raw), ttl).Err()
}

func (s *virtualCaptureStore) loadRedisItems(maxItems int) []CapturedChannelRequest {
	if maxItems <= 0 {
		maxItems = ChannelCaptureDefaultMaxItems
	}
	ctx, cancel := context.WithTimeout(context.Background(), channelCaptureRedisOpTimeout)
	defer cancel()
	rawItems, err := common.RDB.LRange(ctx, virtualCaptureRedisItemsKey, 0, int64(maxItems-1)).Result()
	if err != nil || len(rawItems) == 0 {
		return []CapturedChannelRequest{}
	}
	items := make([]CapturedChannelRequest, 0, len(rawItems))
	for _, raw := range rawItems {
		var item CapturedChannelRequest
		if err := common.UnmarshalJsonStr(raw, &item); err == nil {
			items = append(items, item)
		}
	}
	return items
}

func (s *virtualCaptureStore) syncedRedisMeta(now time.Time) virtualCaptureMeta {
	nowNs := now.UnixNano()
	if nowNs-atomic.LoadInt64(&s.redisLastSync) >= int64(channelCaptureRedisSyncInterval) {
		s.redisSyncMu.Lock()
		if nowNs-atomic.LoadInt64(&s.redisLastSync) >= int64(channelCaptureRedisSyncInterval) {
			meta, ok := s.loadRedisMeta()
			s.redisMetaMu.Lock()
			if ok {
				s.redisMeta = meta
			} else {
				s.redisMeta = virtualCaptureMeta{}
			}
			s.redisMetaMu.Unlock()
			atomic.StoreInt64(&s.redisLastSync, nowNs)
		}
		s.redisSyncMu.Unlock()
	}
	s.redisMetaMu.RLock()
	meta := s.redisMeta
	s.redisMetaMu.RUnlock()
	return meta
}

func (s *virtualCaptureStore) currentActiveMeta(now time.Time) (virtualCaptureMeta, bool) {
	nowMs := now.UnixMilli()
	if useChannelCaptureRedis() {
		meta := s.syncedRedisMeta(now)
		if !meta.Recording || meta.ExpiresAt <= nowMs || meta.ModelName == "" {
			return virtualCaptureMeta{}, false
		}
		return meta, true
	}
	if s.active.Load() == 0 {
		return virtualCaptureMeta{}, false
	}
	s.mu.RLock()
	meta := s.meta
	s.mu.RUnlock()
	if !meta.Recording || meta.ExpiresAt <= nowMs || meta.ModelName == "" {
		s.mu.Lock()
		if s.meta.Recording && s.meta.ExpiresAt <= nowMs {
			s.meta.Recording = false
			s.meta.ExpiresAt = 0
			s.active.Store(0)
		}
		s.mu.Unlock()
		return virtualCaptureMeta{}, false
	}
	return meta, true
}

func virtualCaptureUserAllowed(meta virtualCaptureMeta, userID int) bool {
	if !meta.OnlySelf {
		return true
	}
	return meta.OwnerUserID > 0 && userID == meta.OwnerUserID
}

func (s *virtualCaptureStore) matches(userID int, modelName string, now time.Time) bool {
	trimmed := strings.TrimSpace(modelName)
	if trimmed == "" {
		return false
	}
	meta, ok := s.currentActiveMeta(now)
	if !ok {
		return false
	}
	if !strings.EqualFold(trimmed, strings.TrimSpace(meta.ModelName)) {
		return false
	}
	return virtualCaptureUserAllowed(meta, userID)
}

func (s *virtualCaptureStore) activeModelForUser(userID int, now time.Time) string {
	meta, ok := s.currentActiveMeta(now)
	if !ok || !virtualCaptureUserAllowed(meta, userID) {
		return ""
	}
	return meta.ModelName
}

func (s *virtualCaptureStore) start(ownerUserID int, modelName string, duration time.Duration, maxItems int, clearExisting bool, onlySelf bool, now time.Time) VirtualRequestCaptureSnapshot {
	duration, maxItems = normalizeChannelCaptureOptions(duration, maxItems)
	modelName = normalizeVirtualCaptureModelName(modelName)
	nowMs := now.UnixMilli()
	expiresAt := now.Add(duration).UnixMilli()
	meta := virtualCaptureMeta{
		Recording:   true,
		ModelName:   modelName,
		OwnerUserID: ownerUserID,
		OnlySelf:    onlySelf,
		StartedAt:   nowMs,
		ExpiresAt:   expiresAt,
		MaxItems:    maxItems,
	}
	retainTTL := duration + ChannelCaptureRetentionAfterStop

	if useChannelCaptureRedis() {
		ctx, cancel := context.WithTimeout(context.Background(), channelCaptureRedisOpTimeout)
		if clearExisting {
			_ = common.RDB.Del(ctx, virtualCaptureRedisItemsKey).Err()
		} else {
			_ = common.RDB.LTrim(ctx, virtualCaptureRedisItemsKey, 0, int64(maxItems-1)).Err()
			_ = common.RDB.Expire(ctx, virtualCaptureRedisItemsKey, retainTTL).Err()
		}
		cancel()
		s.saveRedisMeta(meta, retainTTL)
		return VirtualRequestCaptureSnapshot{
			Recording:   true,
			ModelName:   meta.ModelName,
			OwnerUserID: meta.OwnerUserID,
			OnlySelf:    meta.OnlySelf,
			StartedAt:   meta.StartedAt,
			ExpiresAt:   meta.ExpiresAt,
			MaxItems:    meta.MaxItems,
			Items:       s.loadRedisItems(maxItems),
		}
	}

	s.mu.Lock()
	defer s.mu.Unlock()
	s.meta = meta
	s.retainTil = now.Add(retainTTL).UnixMilli()
	if clearExisting {
		s.items = nil
	} else if len(s.items) > maxItems {
		s.items = s.items[:maxItems]
	}
	s.active.Store(1)
	return s.snapshotLocked(nowMs)
}

func (s *virtualCaptureStore) stop(now time.Time) VirtualRequestCaptureSnapshot {
	nowMs := now.UnixMilli()
	if useChannelCaptureRedis() {
		meta, ok := s.loadRedisMeta()
		if !ok {
			s.redisMetaMu.Lock()
			s.redisMeta = virtualCaptureMeta{}
			s.redisMetaMu.Unlock()
			return VirtualRequestCaptureSnapshot{
				ModelName: VirtualCaptureDefaultModel,
				OnlySelf:  true,
				MaxItems:  ChannelCaptureDefaultMaxItems,
				Items:     []CapturedChannelRequest{},
			}
		}
		meta.Recording = false
		meta.ExpiresAt = 0
		if meta.MaxItems <= 0 {
			meta.MaxItems = ChannelCaptureDefaultMaxItems
		}
		s.saveRedisMeta(meta, ChannelCaptureRetentionAfterStop)
		ctx, cancel := context.WithTimeout(context.Background(), channelCaptureRedisOpTimeout)
		_ = common.RDB.Expire(ctx, virtualCaptureRedisItemsKey, ChannelCaptureRetentionAfterStop).Err()
		cancel()
		return VirtualRequestCaptureSnapshot{
			Recording:   false,
			ModelName:   normalizeVirtualCaptureModelName(meta.ModelName),
			OwnerUserID: meta.OwnerUserID,
			OnlySelf:    meta.OnlySelf,
			StartedAt:   meta.StartedAt,
			MaxItems:    meta.MaxItems,
			Items:       s.loadRedisItems(meta.MaxItems),
		}
	}

	s.mu.Lock()
	defer s.mu.Unlock()
	s.meta.Recording = false
	s.meta.ExpiresAt = 0
	s.retainTil = now.Add(ChannelCaptureRetentionAfterStop).UnixMilli()
	s.active.Store(0)
	return s.snapshotLocked(nowMs)
}

func (s *virtualCaptureStore) clear() VirtualRequestCaptureSnapshot {
	if useChannelCaptureRedis() {
		s.redisMetaMu.Lock()
		s.redisMeta = virtualCaptureMeta{}
		s.redisMetaMu.Unlock()
		atomic.StoreInt64(&s.redisLastSync, time.Now().UnixNano())
		ctx, cancel := context.WithTimeout(context.Background(), channelCaptureRedisOpTimeout)
		_ = common.RDB.Del(ctx, virtualCaptureRedisMetaKey, virtualCaptureRedisItemsKey).Err()
		cancel()
		return VirtualRequestCaptureSnapshot{
			Recording: false,
			ModelName: VirtualCaptureDefaultModel,
			OnlySelf:  true,
			MaxItems:  ChannelCaptureDefaultMaxItems,
			Items:     []CapturedChannelRequest{},
		}
	}

	s.mu.Lock()
	defer s.mu.Unlock()
	s.meta = virtualCaptureMeta{ModelName: VirtualCaptureDefaultModel, OnlySelf: true, MaxItems: ChannelCaptureDefaultMaxItems}
	s.retainTil = 0
	s.items = nil
	s.active.Store(0)
	return VirtualRequestCaptureSnapshot{
		Recording: false,
		ModelName: VirtualCaptureDefaultModel,
		OnlySelf:  true,
		MaxItems:  ChannelCaptureDefaultMaxItems,
		Items:     []CapturedChannelRequest{},
	}
}

func (s *virtualCaptureStore) get(now time.Time) VirtualRequestCaptureSnapshot {
	nowMs := now.UnixMilli()
	if useChannelCaptureRedis() {
		meta, ok := s.loadRedisMeta()
		if !ok {
			return VirtualRequestCaptureSnapshot{
				Recording: false,
				ModelName: VirtualCaptureDefaultModel,
				OnlySelf:  true,
				MaxItems:  ChannelCaptureDefaultMaxItems,
				Items:     []CapturedChannelRequest{},
			}
		}
		if meta.MaxItems <= 0 {
			meta.MaxItems = ChannelCaptureDefaultMaxItems
		}
		recording := meta.Recording && meta.ExpiresAt > nowMs
		expiresAt := meta.ExpiresAt
		if !recording {
			expiresAt = 0
		}
		return VirtualRequestCaptureSnapshot{
			Recording:   recording,
			ModelName:   normalizeVirtualCaptureModelName(meta.ModelName),
			OwnerUserID: meta.OwnerUserID,
			OnlySelf:    meta.OnlySelf,
			StartedAt:   meta.StartedAt,
			ExpiresAt:   expiresAt,
			MaxItems:    meta.MaxItems,
			Items:       s.loadRedisItems(meta.MaxItems),
		}
	}

	s.mu.Lock()
	defer s.mu.Unlock()
	if s.meta.Recording && s.meta.ExpiresAt <= nowMs {
		s.meta.Recording = false
		s.meta.ExpiresAt = 0
		s.active.Store(0)
	}
	if !s.meta.Recording && s.retainTil > 0 && s.retainTil <= nowMs {
		s.items = nil
		s.retainTil = 0
	}
	return s.snapshotLocked(nowMs)
}

func (s *virtualCaptureStore) record(item CapturedChannelRequest, now time.Time) (CapturedChannelRequest, bool) {
	nowMs := now.UnixMilli()
	sanitized := sanitizeCapturedRequest(0, item, nowMs)

	if useChannelCaptureRedis() {
		meta, ok := s.loadRedisMeta()
		if !ok || !meta.Recording || meta.ExpiresAt <= nowMs {
			return CapturedChannelRequest{}, false
		}
		maxItems := meta.MaxItems
		if maxItems <= 0 {
			maxItems = ChannelCaptureDefaultMaxItems
		}
		raw, err := common.Marshal(sanitized)
		if err != nil {
			return CapturedChannelRequest{}, false
		}
		retainTTL := time.Until(time.UnixMilli(meta.ExpiresAt)) + ChannelCaptureRetentionAfterStop
		if retainTTL < ChannelCaptureRetentionAfterStop {
			retainTTL = ChannelCaptureRetentionAfterStop
		}
		ctx, cancel := context.WithTimeout(context.Background(), channelCaptureRedisOpTimeout)
		defer cancel()
		pipe := common.RDB.Pipeline()
		pipe.LPush(ctx, virtualCaptureRedisItemsKey, string(raw))
		pipe.LTrim(ctx, virtualCaptureRedisItemsKey, 0, int64(maxItems-1))
		pipe.Expire(ctx, virtualCaptureRedisItemsKey, retainTTL)
		if _, err := pipe.Exec(ctx); err != nil {
			return CapturedChannelRequest{}, false
		}
		return sanitized, true
	}

	s.mu.Lock()
	defer s.mu.Unlock()
	if !s.meta.Recording || s.meta.ExpiresAt <= nowMs {
		s.meta.Recording = false
		s.meta.ExpiresAt = 0
		s.active.Store(0)
		return CapturedChannelRequest{}, false
	}
	maxItems := s.meta.MaxItems
	if maxItems <= 0 {
		maxItems = ChannelCaptureDefaultMaxItems
	}
	s.items = append([]CapturedChannelRequest{sanitized}, s.items...)
	if len(s.items) > maxItems {
		s.items = s.items[:maxItems]
	}
	return sanitized, true
}

func (s *virtualCaptureStore) snapshotLocked(nowMs int64) VirtualRequestCaptureSnapshot {
	recording := s.meta.Recording && s.meta.ExpiresAt > nowMs
	expiresAt := s.meta.ExpiresAt
	if !recording {
		expiresAt = 0
	}
	maxItems := s.meta.MaxItems
	if maxItems <= 0 {
		maxItems = ChannelCaptureDefaultMaxItems
	}
	modelName := s.meta.ModelName
	onlySelf := s.meta.OnlySelf
	if modelName == "" {
		modelName = VirtualCaptureDefaultModel
		if s.meta.StartedAt == 0 {
			onlySelf = true
		}
	}
	items := make([]CapturedChannelRequest, len(s.items))
	copy(items, s.items)
	return VirtualRequestCaptureSnapshot{
		Recording:   recording,
		ModelName:   modelName,
		OwnerUserID: s.meta.OwnerUserID,
		OnlySelf:    onlySelf,
		StartedAt:   s.meta.StartedAt,
		ExpiresAt:   expiresAt,
		MaxItems:    maxItems,
		Items:       items,
	}
}
