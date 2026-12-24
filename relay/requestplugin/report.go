package requestplugin

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"mime"
	"net/http"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
	"time"
	"unicode/utf8"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/constant"
	"github.com/QuantumNous/new-api/logger"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/jsplugin"
	relaycommon "github.com/QuantumNous/new-api/relay/common"
	"github.com/QuantumNous/new-api/setting/request_plugin_setting"
	"github.com/QuantumNous/new-api/types"

	"github.com/gin-gonic/gin"
	"github.com/tidwall/gjson"
)

// Limits of the report hooks.
const (
	// maxReportResponseBytes is how much of the response a record keeps.
	maxReportResponseBytes = 1 << 20
	// The queue holds at most maxQueuedReports finished requests and
	// maxQueuedReportBytes of their request and response data; a request past
	// either is dropped.
	maxQueuedReports     = 256
	maxQueuedReportBytes = 64 << 20
	reportWorkers        = 8
	reportDropWarning    = time.Minute
)

// responseCapture passes what the gateway writes to the client through as it
// is and keeps a copy of the first maxReportResponseBytes for the report hooks.
type responseCapture struct {
	gin.ResponseWriter
	mu      sync.Mutex
	kept    []byte
	written int64
}

func (w *responseCapture) Write(data []byte) (int, error) {
	n, err := w.ResponseWriter.Write(data)
	w.mu.Lock()
	w.written += int64(n)
	if rem := maxReportResponseBytes - len(w.kept); rem > 0 && n > 0 {
		w.kept = append(w.kept, data[:min(n, rem)]...)
	}
	w.mu.Unlock()
	return n, err
}

func (w *responseCapture) WriteString(text string) (int, error) {
	n, err := w.ResponseWriter.WriteString(text)
	w.mu.Lock()
	w.written += int64(n)
	if rem := maxReportResponseBytes - len(w.kept); rem > 0 && n > 0 {
		w.kept = append(w.kept, text[:min(n, rem)]...)
	}
	w.mu.Unlock()
	return n, err
}

// Unwrap lets http.ResponseController reach the underlying connection.
func (w *responseCapture) Unwrap() http.ResponseWriter {
	return w.ResponseWriter
}

// InnerWriter lets helper wrappers (such as StopStreamKeepAlive) traverse
// through responseCapture without breaking gin.ResponseWriter chains.
func (w *responseCapture) InnerWriter() gin.ResponseWriter {
	return w.ResponseWriter
}

// capture installs responseCapture once an instance that may report the
// request comes into scope (at ingress or at a channel attempt).
func (p *Plan) capture(c *gin.Context, group, modelName string, channelType int, bound []string) {
	if c == nil || !p.reports || p.response != nil || len(p.scope(jsplugin.ReportHook, group, modelName, channelType, bound)) == 0 {
		return
	}
	p.response = &responseCapture{ResponseWriter: c.Writer}
	c.Writer = p.response
}

type reportRecord struct {
	RequestID       string                            `json:"requestId"`
	User            reportUser                        `json:"user"`
	Token           reportToken                       `json:"token"`
	StartedAt       int64                             `json:"startedAt"`
	DurationMs      int64                             `json:"durationMs"`
	FirstResponseMs *int64                            `json:"firstResponseMs,omitempty"`
	Request         reportRequest                     `json:"request"`
	Response        *reportResponse                   `json:"response,omitempty"`
	Usage           map[string]any                    `json:"usage,omitempty"`
	Cost            reportCost                        `json:"cost"`
	Error           *reportError                      `json:"error,omitempty"`
	RequestPlugins  []relaycommon.RequestPluginRecord `json:"requestPlugins"`
}

type reportUser struct {
	ID       int    `json:"id"`
	Username string `json:"username"`
}

type reportToken struct {
	ID   int    `json:"id"`
	Name string `json:"name"`
}

type reportRequest struct {
	Body  json.RawMessage           `json:"body"`
	Media []jsplugin.TransformMedia `json:"media,omitempty"`
}

type reportResponse struct {
	Status      int             `json:"status"`
	ContentType string          `json:"contentType"`
	Stream      bool            `json:"stream"`
	Body        json.RawMessage `json:"body,omitempty"`
	Events      []reportEvent   `json:"events,omitempty"`
	Bytes       int64           `json:"bytes"`
	Truncated   bool            `json:"truncated"`
}

type reportEvent struct {
	Event string          `json:"event,omitempty"`
	Data  json.RawMessage `json:"data"`
}

type reportCost struct {
	Quota int     `json:"quota"`
	USD   float64 `json:"usd"`
}

type reportError struct {
	Status  int    `json:"status"`
	Code    any    `json:"code"`
	Type    string `json:"type"`
	Message string `json:"message"`
}

var consumeLogUsage = [][2]string{
	{"cache_tokens", "cacheTokens"},
	{"cache_write_tokens", "cacheWriteTokens"},
	{"cache_creation_tokens", "cacheCreationTokens"},
	{"cache_creation_tokens_5m", "cacheCreationTokens5m"},
	{"cache_creation_tokens_1h", "cacheCreationTokens1h"},
	{"cache_creation_tokens_12h", "cacheCreationTokens12h"},
	{"input_tokens_total", "inputTokensTotal"},
	{"text_input", "textInput"},
	{"text_output", "textOutput"},
	{"audio_input", "audioInput"},
	{"audio_output", "audioOutput"},
	{"audio_input_token_count", "audioInputTokenCount"},
	{"image_output", "imageOutput"},
	{"image_cache_tokens", "imageCacheTokens"},
	{"image_count", "imageCount"},
}

type reportTarget struct {
	plugin   *jsplugin.LoadedPlugin
	instance *request_plugin_setting.Instance
}

type reportJob struct {
	targets  []reportTarget
	tctx     jsplugin.TransformContext
	record   reportRecord
	body     []byte
	response []byte
	size     int64
}

// Report hands a finished relay request to the report hooks of its plan once,
// after the client has the response, billing settled, and logs recorded. It
// copies what the record needs and enqueues the job on the async worker pool;
// it never blocks the request goroutine.
func Report(c *gin.Context, format types.RelayFormat, info *relaycommon.RelayInfo, ingressRecord []relaycommon.RequestPluginRecord, apiErr *types.NewAPIError) {
	plan := planOf(c)
	if plan == nil || plan.response == nil {
		return
	}
	call := Call{
		Format: string(format),
		Model:  common.GetContextKeyString(c, constant.ContextKeyOriginalModel),
		Group:  requestGroup(c),
	}
	if c != nil && c.Request != nil && c.Request.URL != nil {
		call.Path = c.Request.URL.Path
	}
	call.User, call.Token = requester(c)
	pluginRecord := ingressRecord
	if info != nil {
		call, pluginRecord = attemptCall(c, info), info.RequestPluginRecord
	}
	var targets []reportTarget
	for _, instance := range plan.scope(jsplugin.ReportHook, call.Group, call.Model, call.channelType(), call.Bound) {
		if plugin := plan.plugins[instance.Plugin]; plugin != nil && slices.Contains(plugin.TransformHooks(), jsplugin.ReportHook) {
			targets = append(targets, reportTarget{plugin: plugin, instance: instance})
		}
	}
	if len(targets) == 0 {
		return
	}

	plan.response.mu.Lock()
	kept := slices.Clone(plan.response.kept)
	written := plan.response.written
	plan.response.mu.Unlock()

	var storage common.BodyStorage
	if jsonRequest(c) {
		storage, _ = common.GetBodyStorage(c)
	}
	size := int64(len(kept))
	if storage != nil {
		size += storage.Size()
	}
	if !reports.admit(size) {
		return
	}

	started := common.GetContextKeyTime(c, constant.ContextKeyRequestStartTime)
	if started.IsZero() {
		started = time.Now()
	}
	contentType := plan.response.Header().Get("Content-Type")
	response := &reportResponse{
		Status:      plan.response.Status(),
		ContentType: contentType,
		Stream:      strings.HasPrefix(strings.ToLower(contentType), "text/event-stream"),
		Bytes:       written,
		Truncated:   written > int64(len(kept)),
	}
	job := &reportJob{
		targets: targets,
		tctx: jsplugin.TransformContext{
			Format:        call.Format,
			Path:          call.Path,
			Model:         call.Model,
			UpstreamModel: call.UpstreamModel,
			Group:         call.Group,
			Channel:       call.Channel,
			Attempt:       call.Attempt,
			User:          call.User,
			Token:         call.Token,
		},
		response: kept,
		size:     size,
		record: reportRecord{
			RequestID:      c.GetString(common.RequestIdKey),
			User:           reportUser{ID: c.GetInt("id"), Username: c.GetString("username")},
			Token:          reportToken{ID: c.GetInt("token_id"), Name: c.GetString("token_name")},
			StartedAt:      started.UnixMilli(),
			DurationMs:     time.Since(started).Milliseconds(),
			RequestPlugins: slices.Clone(pluginRecord),
			Response:       response,
		},
	}
	if info != nil && info.HasSendResponse() {
		firstResponse := info.FirstResponseTime.Sub(info.StartTime).Milliseconds()
		job.record.FirstResponseMs = &firstResponse
	}
	if storage != nil {
		if body, err := storage.Bytes(); err == nil {
			job.body = slices.Clone(body)
		}
	}
	if params, ok := common.GetContextKeyType[*model.RecordConsumeLogParams](c, constant.ContextKeyConsumeLog); ok && params != nil {
		usage := map[string]any{"promptTokens": params.PromptTokens, "completionTokens": params.CompletionTokens}
		for _, names := range consumeLogUsage {
			switch value := params.Other[names[0]].(type) {
			case int, int32, int64, float64:
				usage[names[1]] = value
			}
		}
		job.record.Usage = usage
		job.record.Cost.Quota = params.Quota
	}
	if common.QuotaPerUnit > 0 {
		job.record.Cost.USD = float64(job.record.Cost.Quota) / common.QuotaPerUnit
	}
	if apiErr != nil {
		job.record.Error = newReportError(format, apiErr)
	}
	reports.push(job)
}

func newReportError(format types.RelayFormat, apiErr *types.NewAPIError) *reportError {
	reported := &reportError{Status: apiErr.StatusCode, Code: apiErr.GetErrorCode()}
	if format == types.RelayFormatClaude {
		claudeErr := apiErr.ToClaudeError()
		reported.Type, reported.Message = claudeErr.Type, claudeErr.Message
	} else {
		openAIErr := apiErr.ToOpenAIError()
		reported.Code, reported.Type, reported.Message = openAIErr.Code, openAIErr.Type, openAIErr.Message
	}
	return reported
}

func (job *reportJob) run() {
	defer func() {
		if recovered := recover(); recovered != nil {
			common.SysError(fmt.Sprintf("request plugin report panicked: %v", recovered))
		}
	}()
	record := job.record
	if record.RequestPlugins == nil {
		record.RequestPlugins = []relaycommon.RequestPluginRecord{}
	} else if capped := relaycommon.CapRequestPluginRecord(record.RequestPlugins); capped != nil {
		record.RequestPlugins = capped
	}
	if job.body != nil && gjson.ValidBytes(job.body) {
		view, media := scanMedia(job.body)
		record.Request.Body = view
		for index, item := range media {
			record.Request.Media = append(record.Request.Media, jsplugin.TransformMedia{
				Index:    index,
				Path:     item.path,
				MimeType: item.mime,
				Bytes:    item.size(),
			})
		}
	}
	if response := record.Response; response != nil && response.Stream {
		response.Events = reportEvents(job.response, response.Truncated)
	} else if response != nil && !response.Truncated {
		response.Body = reportBody(response.ContentType, job.response)
	}
	encoded, err := common.Marshal(record)
	if err != nil {
		common.SysError(fmt.Sprintf("request plugin report record failed: %v", err))
		return
	}
	for _, target := range job.targets {
		tctx := job.tctx
		tctx.Instance = jsplugin.TransformInstance{ID: target.instance.ID, Name: target.instance.Name}
		tctx.Config = target.instance.Config
		ctx := hookFetcherContext(context.Background(), target.plugin, target.instance)
		if err := target.plugin.CallReport(ctx, tctx, encoded); err != nil {
			class := jsplugin.TransformErrorFailed
			var transformErr *jsplugin.TransformError
			if errors.As(err, &transformErr) {
				class = transformErr.Class
			}
			logger.LogWarn(context.Background(), fmt.Sprintf("request plugin instance %s (%s) report failed: %s", target.instance.ID, target.plugin.Meta.Key, class))
		}
	}
}

func reportBody(contentType string, body []byte) json.RawMessage {
	if len(body) == 0 {
		return nil
	}
	mediaType, _, _ := mime.ParseMediaType(contentType)
	isJSON := mediaType == "application/json" || strings.HasSuffix(mediaType, "+json")
	if isJSON && gjson.ValidBytes(body) {
		return body
	}
	textual := isJSON || strings.HasPrefix(mediaType, "text/") || mediaType == "application/xml" || strings.HasSuffix(mediaType, "+xml")
	if !textual || !utf8.Valid(body) {
		return nil
	}
	text, err := common.Marshal(string(body))
	if err != nil {
		return nil
	}
	return text
}

func reportEvents(stream []byte, truncated bool) []reportEvent {
	blocks := strings.Split(strings.ReplaceAll(string(stream), "\r\n", "\n"), "\n\n")
	if truncated && len(blocks) > 0 {
		blocks = blocks[:len(blocks)-1]
	}
	var events []reportEvent
	for _, block := range blocks {
		var event reportEvent
		var data []string
		for line := range strings.SplitSeq(block, "\n") {
			field, value, _ := strings.Cut(line, ":")
			value = strings.TrimPrefix(value, " ")
			switch field {
			case "event":
				event.Event = value
			case "data":
				data = append(data, value)
			}
		}
		payload := strings.Join(data, "\n")
		if data == nil || payload == "[DONE]" {
			continue
		}
		if gjson.Valid(payload) {
			event.Data = json.RawMessage(payload)
		} else {
			event.Data, _ = common.Marshal(payload)
		}
		events = append(events, event)
	}
	return events
}

type reportQueue struct {
	jobs     chan *reportJob
	maxBytes int64
	workers  int
	start    sync.Once
	bytes    atomic.Int64
	dropped  atomic.Int64
	warned   atomic.Int64
}

var reports = newReportQueue(maxQueuedReports, maxQueuedReportBytes, reportWorkers)

func newReportQueue(records int, maxBytes int64, workers int) *reportQueue {
	return &reportQueue{jobs: make(chan *reportJob, records), maxBytes: maxBytes, workers: workers}
}

func (q *reportQueue) admit(size int64) bool {
	if len(q.jobs) < cap(q.jobs) {
		if q.bytes.Add(size) <= q.maxBytes {
			return true
		}
		q.bytes.Add(-size)
	}
	q.drop()
	return false
}

func (q *reportQueue) push(job *reportJob) {
	q.start.Do(func() {
		for range q.workers {
			go q.work()
		}
	})
	select {
	case q.jobs <- job:
	default:
		q.bytes.Add(-job.size)
		q.drop()
	}
}

func (q *reportQueue) work() {
	for job := range q.jobs {
		job.run()
		q.bytes.Add(-job.size)
	}
}

func (q *reportQueue) drop() {
	q.dropped.Add(1)
	now, last := time.Now().UnixNano(), q.warned.Load()
	if now-last < int64(reportDropWarning) || !q.warned.CompareAndSwap(last, now) {
		return
	}
	logger.LogWarn(context.Background(), fmt.Sprintf("request plugin report queue is full; %d requests were dropped", q.dropped.Swap(0)))
}
