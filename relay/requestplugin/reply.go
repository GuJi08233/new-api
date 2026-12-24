package requestplugin

import (
	"bytes"
	"cmp"
	"context"
	"errors"
	"fmt"
	"maps"
	"net/http"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/constant"
	"github.com/QuantumNous/new-api/dto"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/logger"
	"github.com/QuantumNous/new-api/pkg/jsplugin"
	relaycommon "github.com/QuantumNous/new-api/relay/common"
	relayconstant "github.com/QuantumNous/new-api/relay/constant"
	"github.com/QuantumNous/new-api/setting/request_plugin_setting"
	"github.com/QuantumNous/new-api/types"

	"github.com/gin-gonic/gin"
	"github.com/tidwall/gjson"
	"github.com/tidwall/sjson"
)

// StageReply is the stage name of reply checks in steps and records.
const StageReply = jsplugin.ReplyHook

// Parts of the reply check contract.
const (
	// replyMask replaces every masked span; plugins cannot choose it.
	replyMask = "***"
	// replyCallUnits is the new text, in UTF-16 code units, an output of a
	// stream gathers between two calls of the reply hooks; the first call
	// comes with its first text.
	replyCallUnits = 32
)

// replyEndpoint reports the endpoints reply checks cover: Chat Completions,
// Responses, Claude Messages, and Gemini generateContent/streamGenerateContent.
func replyEndpoint(format types.RelayFormat, mode int, path string) bool {
	switch format {
	case types.RelayFormatOpenAI:
		return mode == relayconstant.RelayModeChatCompletions
	case types.RelayFormatOpenAIResponses:
		return mode == relayconstant.RelayModeResponses
	case types.RelayFormatClaude:
		return true
	case types.RelayFormatGemini:
		return strings.HasSuffix(path, ":generateContent") || strings.HasSuffix(path, ":streamGenerateContent")
	}
	return false
}

// Reply installs responseCapture (if report instances are in scope) and
// replyWriter (if reply instances are in scope on Chat/Responses/Claude/Gemini)
// for one channel attempt. The returned finish function finalizes any buffered
// whole response or held stream tail and restores the writer/context unless
// stopped.
func Reply(c *gin.Context, format types.RelayFormat, info *relaycommon.RelayInfo) func() {
	plan := planOf(c)
	if plan == nil || info == nil {
		return func() {}
	}
	setting, _ := common.GetContextKeyType[dto.ChannelSettings](c, constant.ContextKeyChannelSetting)
	group := requestGroup(c)
	channelType := 0
	if info.ChannelMeta != nil {
		channelType = info.ChannelType
	} else {
		channelType = common.GetContextKeyInt(c, constant.ContextKeyChannelType)
	}
	// Install report capture below replyWriter so report observes the final
	// response sent to the client (after masking or stop).
	if format != types.RelayFormatOpenAIRealtime {
		plan.capture(c, group, info.OriginModelName, channelType, setting.RequestPlugins)
	}
	path := ""
	if c.Request != nil && c.Request.URL != nil {
		path = c.Request.URL.Path
	}
	if !plan.replies || !replyEndpoint(format, info.RelayMode, path) {
		return func() {}
	}
	instances := plan.scope(StageReply, group, info.OriginModelName, channelType, setting.RequestPlugins)
	if len(instances) == 0 {
		return func() {}
	}
	parent := c.Request.Context()
	ctx, cancel := context.WithCancel(parent)
	writer := &replyWriter{
		ResponseWriter: c.Writer,
		c:              c,
		info:           info,
		format:         format,
		check:          newReplyCheck(ctx, plan, instances),
		parent:         parent,
		cancel:         cancel,
		recordAt:       -1,
	}
	// A mid-stream stop cancels this child context so the handler aborts the
	// upstream read and settles consumed usage cleanly.
	c.Request = c.Request.WithContext(ctx)
	c.Writer = writer
	return writer.finish
}

type replyTarget struct {
	instance  *request_plugin_setting.Instance
	plugin    *jsplugin.LoadedPlugin
	skipped   bool
	action    string
	masked    int
	findings  []relaycommon.RequestPluginFinding
	notice    jsplugin.LocalizedText
	duration  time.Duration
	errClass  string
	detail    string
	rejected  string
	unchecked bool
}

type replyOutput struct {
	index        int
	received     int
	fed          int
	pending      string
	ended        bool
	closed       bool
	held         []string
	offset       []int
	out          string
	released     strings.Builder
	deltas       bool
	itemID       string
	outputIndex  int
	contentIndex int
	marks        []int
}

type replyStop struct {
	instance string
	code     string
	message  string
	failed   bool
	class    string
	detail   string
	text     map[int]string
}

type replyCheck struct {
	ctx     context.Context
	call    Call
	stream  bool
	targets []*replyTarget
	outputs map[int]*replyOutput
	order   []int
	parts   map[[2]int]int
	stop    *replyStop
}

func newReplyCheck(ctx context.Context, plan *Plan, instances []*request_plugin_setting.Instance) *replyCheck {
	check := &replyCheck{ctx: ctx, outputs: map[int]*replyOutput{}, parts: map[[2]int]int{}}
	for _, instance := range instances {
		check.targets = append(check.targets, &replyTarget{instance: instance, plugin: plan.plugins[instance.Plugin]})
	}
	return check
}

func (r *replyCheck) output(index int) *replyOutput {
	output := r.outputs[index]
	if output == nil {
		output = &replyOutput{index: index, held: make([]string, len(r.targets)), offset: make([]int, len(r.targets))}
		r.outputs[index] = output
		r.order = append(r.order, index)
	}
	return output
}

func (r *replyCheck) part(outputIndex, contentIndex int) *replyOutput {
	key := [2]int{outputIndex, contentIndex}
	index, known := r.parts[key]
	if !known {
		index = len(r.parts)
		r.parts[key] = index
	}
	output := r.output(index)
	output.outputIndex, output.contentIndex = outputIndex, contentIndex
	return output
}

func (r *replyCheck) add(output *replyOutput, text string) {
	output.pending += text
	output.received += jsplugin.UTF16Len(text)
	if output.closed && text != "" {
		output.closed = false
	}
}

func (r *replyCheck) markUnchecked() {
	for _, target := range r.targets {
		if target.action == "" {
			target.action, target.unchecked = "unchecked", true
		}
	}
}

func (r *replyCheck) run(batch []*replyOutput) bool {
	inputs := make([]string, len(batch))
	for i, output := range batch {
		inputs[i], output.pending, output.fed = output.pending, "", output.received
	}
	for position, target := range r.targets {
		var outputs []jsplugin.ReplyOutput
		var members []int
		for i, output := range batch {
			text := output.held[position] + inputs[i]
			if target.skipped {
				inputs[i], output.held[position] = text, ""
				continue
			}
			if inputs[i] == "" && !output.ended {
				continue
			}
			outputs = append(outputs, jsplugin.ReplyOutput{
				Index:  output.index,
				Text:   text,
				Offset: output.offset[position],
				Final:  output.ended,
			})
			members = append(members, i)
		}
		if len(outputs) == 0 {
			continue
		}
		result, err := r.callTarget(target, outputs)
		if (err == nil && result.Action == "pass") || (err != nil && target.plugin.Meta.Optional) {
			target.skipped = true
			for k, i := range members {
				inputs[i], batch[i].held[position] = outputs[k].Text, ""
			}
			continue
		}
		if err != nil || result.Action == "stop" {
			stop := &replyStop{
				instance: target.instance.ID,
				code:     result.Code,
				message:  result.Message,
				text:     map[int]string{},
			}
			if err != nil {
				stop.code = string(types.ErrorCodeRequestPluginFailed)
				stop.failed = true
				stop.class = target.errClass
				stop.detail = target.detail
			}
			for k, output := range outputs {
				stop.text[output.Index] = outputs[k].Text
			}
			r.stop = stop
			return false
		}
		for k, i := range members {
			released, held, units, applied := releaseReply(outputs[k], result)
			if batch[i].marks != nil {
				batch[i].marks = shiftMarks(batch[i].marks, outputs[k].Text, applied)
			}
			batch[i].held[position], inputs[i] = held, released
			batch[i].offset[position] += units
			target.masked += len(applied)
			for _, mask := range applied {
				if mask.Category != "" {
					target.addFinding(jsplugin.TransformFinding{Rule: mask.Category, Category: mask.Category, Count: 1})
				}
			}
		}
	}
	for i, output := range batch {
		output.out += inputs[i]
		output.closed = output.closed || output.ended
	}
	return true
}

func (r *replyCheck) passed() bool {
	for _, target := range r.targets {
		if !target.skipped {
			return false
		}
	}
	return true
}

func (r *replyCheck) masked() bool {
	return slices.ContainsFunc(r.targets, func(target *replyTarget) bool { return target.masked > 0 })
}

func (r *replyCheck) releaseAll() {
	var batch []*replyOutput
	for _, index := range r.order {
		output := r.outputs[index]
		if output.pending != "" || slices.ContainsFunc(output.held, func(held string) bool { return held != "" }) {
			batch = append(batch, output)
		}
	}
	r.run(batch)
}

func (r *replyCheck) callTarget(target *replyTarget, outputs []jsplugin.ReplyOutput) (jsplugin.ReplyResult, error) {
	call := r.call
	tctx := jsplugin.TransformContext{
		Stage:         StageReply,
		Format:        call.Format,
		Path:          call.Path,
		Model:         call.Model,
		UpstreamModel: call.UpstreamModel,
		Group:         call.Group,
		Channel:       call.Channel,
		Attempt:       call.Attempt,
		User:          call.User,
		Token:         call.Token,
		Instance:      jsplugin.TransformInstance{ID: target.instance.ID, Name: target.instance.Name},
		Config:        target.instance.Config,
	}
	ctx := hookFetcherContext(r.ctx, target.plugin, target.instance)
	started := time.Now()
	result, err := target.plugin.CallReply(ctx, tctx, jsplugin.ReplyRequest{
		Stream:  r.stream,
		Outputs: outputs,
	})
	target.duration += time.Since(started)
	if err != nil {
		target.action, target.errClass = "fail", jsplugin.TransformErrorFailed
		var transformErr *jsplugin.TransformError
		if errors.As(err, &transformErr) {
			target.errClass = transformErr.Class
		}
		target.detail = target.errClass + ": " + err.Error()
		if transformErr != nil && transformErr.Thrown != "" {
			target.detail += ": " + transformErr.Thrown
		}
		if !target.plugin.Meta.Optional {
			target.rejected = string(types.ErrorCodeRequestPluginFailed)
		}
		return result, err
	}
	for _, finding := range result.Findings {
		target.addFinding(finding)
	}
	if len(result.Notice) > 0 {
		target.notice = maps.Clone(result.Notice)
	}
	if result.Action == "stop" {
		target.action, target.rejected = "stop", result.Code
	} else if target.action == "" {
		target.action = "continue"
	}
	return result, nil
}

func (t *replyTarget) addFinding(finding jsplugin.TransformFinding) {
	for i := range t.findings {
		if t.findings[i].Rule == finding.Rule && t.findings[i].Category == finding.Category {
			t.findings[i].Count += finding.Count
			return
		}
	}
	if len(t.findings) < 64 {
		t.findings = append(t.findings, relaycommon.RequestPluginFinding{
			Rule:     finding.Rule,
			Category: finding.Category,
			Count:    finding.Count,
		})
	}
}

func (r *replyCheck) steps() []Step {
	var steps []Step
	for _, target := range r.targets {
		if target.action == "" {
			continue
		}
		steps = append(steps, Step{
			RequestPluginStep: relaycommon.RequestPluginStep{
				Instance:   target.instance.ID,
				Name:       target.instance.Name,
				Plugin:     target.instance.Plugin,
				Version:    target.plugin.Meta.Version,
				Stage:      StageReply,
				Action:     target.action,
				Effects:    target.masked,
				Findings:   slices.Clone(target.findings),
				DurationMS: target.duration.Milliseconds(),
				Error:      target.errClass,
			},
			Detail: target.detail,
		})
	}
	return steps
}

func (r *replyCheck) record() []relaycommon.RequestPluginRecord {
	var record []relaycommon.RequestPluginRecord
	for _, target := range r.targets {
		entry := relaycommon.RequestPluginRecord{
			Plugin:    target.instance.Plugin,
			Name:      pluginName(target.plugin.Meta),
			Stage:     StageReply,
			Masked:    target.masked,
			Unchecked: target.unchecked,
		}
		for _, finding := range target.findings {
			index := slices.IndexFunc(entry.Findings, func(existing relaycommon.RequestPluginFinding) bool {
				return existing.Rule == finding.Rule && existing.Category == finding.Category
			})
			if index < 0 {
				entry.Findings = append(entry.Findings, finding)
			} else {
				entry.Findings[index].Count += finding.Count
			}
		}
		if len(target.notice) > 0 {
			entry.Notice = maps.Clone(target.notice)
		}
		if target.rejected != "" {
			entry.Rejected = &relaycommon.RequestPluginRejected{Code: target.rejected}
		}
		if recorded(entry) {
			record = append(record, entry)
		}
	}
	return record
}

func releaseReply(output jsplugin.ReplyOutput, result jsplugin.ReplyResult) (string, string, int, []jsplugin.ReplyMask) {
	var masks []jsplugin.ReplyMask
	for _, mask := range result.Masks {
		if mask.Index == output.Index {
			masks = append(masks, mask)
		}
	}
	slices.SortFunc(masks, func(a, b jsplugin.ReplyMask) int { return cmp.Compare(a.Start, b.Start) })
	var merged []jsplugin.ReplyMask
	for _, mask := range masks {
		if last := len(merged) - 1; last >= 0 && mask.Start < merged[last].End {
			merged[last].End = max(merged[last].End, mask.End)
			continue
		}
		merged = append(merged, mask)
	}
	text := output.Text
	cut := jsplugin.UTF16Len(text)
	if !output.Final {
		cut = max(0, cut-result.Hold)
	}
	for _, mask := range merged {
		if mask.Start < cut && cut < mask.End {
			cut = mask.End
		}
	}
	end := utf16Byte(text, cut, false)
	var released strings.Builder
	var applied []jsplugin.ReplyMask
	from := 0
	for _, mask := range merged {
		start, stop := utf16Byte(text, mask.Start, false), utf16Byte(text, mask.End, true)
		if stop > end {
			break
		}
		released.WriteString(text[from:start])
		released.WriteString(replyMask)
		from = stop
		applied = append(applied, mask)
	}
	released.WriteString(text[from:end])
	return released.String(), text[end:], jsplugin.UTF16Len(text[:end]), applied
}

func shiftMarks(marks []int, text string, masks []jsplugin.ReplyMask) []int {
	shifted := slices.Clone(marks)
	for m := len(masks) - 1; m >= 0; m-- {
		start, stop := utf16Byte(text, masks[m].Start, false), utf16Byte(text, masks[m].End, true)
		for i, mark := range marks {
			switch {
			case mark >= stop:
				shifted[i] += len(replyMask) - (stop - start)
			case mark > start:
				shifted[i] = start + len(replyMask)
			}
		}
	}
	return shifted
}

func utf16Byte(text string, units int, up bool) int {
	count := 0
	for index := 0; index < len(text); {
		if count >= units {
			return index
		}
		r, size := utf8.DecodeRuneInString(text[index:])
		width := 1
		if r >= 0x10000 {
			width = 2
		}
		if count+width > units {
			if up {
				return index + size
			}
			return index
		}
		count += width
		index += size
	}
	return len(text)
}

type replyField struct {
	output  *replyOutput
	path    string
	text    string
	present bool
	upTo    int
}

func (r *replyCheck) answerFields(format types.RelayFormat, body []byte) ([]replyField, bool) {
	answer := gjson.ParseBytes(body)
	if !answer.IsObject() {
		return nil, false
	}
	var fields []replyField
	readable := true
	switch format {
	case types.RelayFormatOpenAI:
		choices := answer.Get("choices")
		if !choices.IsArray() {
			return nil, false
		}
		for j, choice := range choices.Array() {
			content := choice.Get("message.content")
			switch content.Type {
			case gjson.String:
				fields = append(fields, replyField{
					output:  r.output(choiceIndex(choice, j)),
					path:    fmt.Sprintf("choices.%d.message.content", j),
					text:    content.Str,
					present: true,
				})
			case gjson.Null:
			default:
				readable = readable && !content.Exists()
			}
		}
	case types.RelayFormatOpenAIResponses:
		items := answer.Get("output")
		if !items.IsArray() {
			return nil, false
		}
		for i, item := range items.Array() {
			if item.Get("type").Str != "message" {
				continue
			}
			for k, part := range item.Get("content").Array() {
				if text := part.Get("text"); part.Get("type").Str == "output_text" && text.Type == gjson.String {
					fields = append(fields, replyField{
						output:  r.part(i, k),
						path:    fmt.Sprintf("output.%d.content.%d.text", i, k),
						text:    text.Str,
						present: true,
					})
				}
			}
		}
	case types.RelayFormatClaude:
		blocks := answer.Get("content")
		if !blocks.IsArray() {
			return nil, false
		}
		for k, block := range blocks.Array() {
			if text := block.Get("text"); block.Get("type").Str == "text" && text.Type == gjson.String {
				fields = append(fields, replyField{
					output:  r.output(k),
					path:    fmt.Sprintf("content.%d.text", k),
					text:    text.Str,
					present: true,
				})
			}
		}
	case types.RelayFormatGemini:
		for j, candidate := range answer.Get("candidates").Array() {
			fields = append(fields, geminiFields(r, candidate, j)...)
		}
	default:
		return nil, false
	}
	return fields, readable
}

func choiceIndex(choice gjson.Result, position int) int {
	if index := choice.Get("index"); index.Type == gjson.Number {
		return int(index.Int())
	}
	return position
}

func geminiFields(r *replyCheck, candidate gjson.Result, position int) []replyField {
	var fields []replyField
	output := r.output(choiceIndex(candidate, position))
	for p, part := range candidate.Get("content.parts").Array() {
		if text := part.Get("text"); text.Type == gjson.String && !part.Get("thought").Bool() {
			fields = append(fields, replyField{
				output:  output,
				path:    fmt.Sprintf("candidates.%d.content.parts.%d.text", position, p),
				text:    text.Str,
				present: true,
			})
		}
	}
	return fields
}

func (r *replyCheck) whole(format types.RelayFormat, body []byte) []byte {
	fields, readable := r.answerFields(format, body)
	if !readable {
		r.markUnchecked()
		return body
	}
	if len(fields) == 0 {
		return body
	}
	var batch []*replyOutput
	for _, field := range fields {
		if field.output.ended {
			field.output.marks = append(field.output.marks, len(field.output.pending))
		}
		r.add(field.output, field.text)
		if !field.output.ended {
			field.output.ended = true
			batch = append(batch, field.output)
		}
	}
	if !r.run(batch) {
		return nil
	}
	return fillFields(body, fields)
}

func fillFields(body []byte, fields []replyField) []byte {
	for index, first := range fields {
		output := first.output
		if slices.ContainsFunc(fields[:index], func(field replyField) bool { return field.output == output }) {
			continue
		}
		var own []replyField
		var original strings.Builder
		for _, field := range fields[index:] {
			if field.output == output {
				own = append(own, field)
				original.WriteString(field.text)
			}
		}
		value := output.out
		output.out = ""
		output.released.WriteString(value)
		texts := make([]string, len(own))
		switch {
		case value == original.String():
			for i, field := range own {
				texts[i] = field.text
			}
		case len(own) > 1 && len(output.marks) == len(own)-1:
			from := 0
			for i, mark := range output.marks {
				mark = min(max(mark, from), len(value))
				texts[i], from = value[from:mark], mark
			}
			texts[len(own)-1] = value[from:]
		default:
			texts[0] = value
		}
		for i, field := range own {
			if (texts[i] == field.text && field.present) || (texts[i] == "" && !field.present) {
				continue
			}
			if next, err := sjson.SetBytes(body, field.path, texts[i]); err == nil {
				body = next
			}
		}
	}
	return body
}

// Modes of a replyWriter.
const (
	replyUndecided = iota
	replyPassing
	replyStream
	replyWhole
)

// replyWriter runs reply hooks on the response written by the relay handler.
//
// IMPORTANT: replyWriter intentionally does NOT implement Unwrap() http.ResponseWriter
// so that relay/helper.flushWriter cannot bypass replyWriter's buffer and flush
// headers/bytes prematurely. Instead, replyWriter implements Flush(),
// FlushError(), SetWriteDeadline(time.Time), and InnerWriter() gin.ResponseWriter
// directly.
type replyWriter struct {
	gin.ResponseWriter
	c        *gin.Context
	info     *relaycommon.RelayInfo
	format   types.RelayFormat
	check    *replyCheck
	parent   context.Context
	cancel   context.CancelFunc
	mu       sync.Mutex
	mode     int
	status   int
	buffer   []byte
	queue    []*replyEvent
	stopped  bool
	recordAt int
	stepAt   int
	chunk    gjson.Result
}

type replyEvent struct {
	raw    []byte
	lines  []string
	data   []byte
	fields []replyField
	full   []replyField
	after  map[*replyOutput]int
}

// InnerWriter allows relay/helper (such as StopStreamKeepAlive and
// ExtendWriteDeadline) to traverse through replyWriter without exposing
// Unwrap() http.ResponseWriter to flushWriter.
func (w *replyWriter) InnerWriter() gin.ResponseWriter {
	return w.ResponseWriter
}

func (w *replyWriter) WriteHeader(code int) {
	w.mu.Lock()
	defer w.mu.Unlock()
	if code <= 0 || w.stopped {
		return
	}
	if w.mode == replyUndecided || w.mode == replyWhole {
		w.status = code
		return
	}
	w.ResponseWriter.WriteHeader(code)
}

func (w *replyWriter) WriteHeaderNow() {
	w.mu.Lock()
	defer w.mu.Unlock()
	if w.stopped {
		return
	}
	if w.mode == replyUndecided {
		w.decide()
	}
	if w.mode != replyWhole {
		w.ResponseWriter.WriteHeaderNow()
	}
}

func (w *replyWriter) Write(data []byte) (int, error) {
	w.mu.Lock()
	defer w.mu.Unlock()
	if w.stopped {
		return len(data), nil
	}
	if w.mode == replyUndecided {
		w.decide()
	}
	switch w.mode {
	case replyStream:
		w.buffer = append(w.buffer, data...)
		w.events()
		return len(data), nil
	case replyWhole:
		w.buffer = append(w.buffer, data...)
		if w.wholeComplete() {
			w.finishWhole()
		}
		return len(data), nil
	}
	return w.ResponseWriter.Write(data)
}

func (w *replyWriter) WriteString(text string) (int, error) {
	return w.Write([]byte(text))
}

func (w *replyWriter) Flush() {
	w.mu.Lock()
	defer w.mu.Unlock()
	if w.mode == replyUndecided || w.mode == replyWhole || w.stopped {
		return
	}
	w.ResponseWriter.Flush()
}

// FlushError implements the FlushError() error interface checked by
// relay/helper.flushWriter without bypassing replyWriter's buffer.
func (w *replyWriter) FlushError() error {
	w.mu.Lock()
	defer w.mu.Unlock()
	if w.mode == replyUndecided || w.mode == replyWhole || w.stopped {
		return nil
	}
	if err := http.NewResponseController(w.ResponseWriter).Flush(); err != nil && !errors.Is(err, http.ErrNotSupported) {
		return err
	}
	return nil
}

// SetWriteDeadline delegates write deadline extension through to the
// underlying http.ResponseWriter so ExtendWriteDeadline continues to work.
func (w *replyWriter) SetWriteDeadline(deadline time.Time) error {
	return http.NewResponseController(w.ResponseWriter).SetWriteDeadline(deadline)
}

func (w *replyWriter) Status() int {
	w.mu.Lock()
	defer w.mu.Unlock()
	if w.status != 0 {
		return w.status
	}
	return w.ResponseWriter.Status()
}

func (w *replyWriter) Size() int {
	w.mu.Lock()
	defer w.mu.Unlock()
	if !w.ResponseWriter.Written() && len(w.buffer) > 0 {
		return len(w.buffer)
	}
	return w.ResponseWriter.Size()
}

func (w *replyWriter) Written() bool {
	w.mu.Lock()
	defer w.mu.Unlock()
	return w.ResponseWriter.Written() || len(w.buffer) > 0 || len(w.queue) > 0 || w.stopped
}

func (w *replyWriter) decide() {
	w.check.call = attemptCall(w.c, w.info)
	w.check.call.Format = string(w.format)
	header := w.ResponseWriter.Header()
	mediaType := strings.ToLower(strings.TrimSpace(strings.Split(header.Get("Content-Type"), ";")[0]))
	status := cmp.Or(w.status, http.StatusOK)
	encoding := strings.ToLower(header.Get("Content-Encoding"))
	switch {
	case status < 200 || status > 299:
		w.mode = replyPassing
	case encoding != "" && encoding != "identity":
		w.mode = replyPassing
		w.check.markUnchecked()
		w.sync()
	case mediaType == "text/event-stream":
		w.mode = replyStream
		w.check.stream = true
	case mediaType == "application/json" || strings.HasSuffix(mediaType, "+json"):
		w.mode = replyWhole
		return
	default:
		w.mode = replyPassing
		w.check.markUnchecked()
		w.sync()
	}
	if w.status != 0 {
		w.ResponseWriter.WriteHeader(w.status)
		w.status = 0
	}
}

func (w *replyWriter) wholeComplete() bool {
	if length, err := strconv.Atoi(w.ResponseWriter.Header().Get("Content-Length")); err == nil && length >= 0 {
		return len(w.buffer) >= length
	}
	return gjson.ValidBytes(w.buffer)
}

func (w *replyWriter) finishWhole() {
	body := w.buffer
	w.buffer, w.mode = nil, replyPassing
	status := cmp.Or(w.status, http.StatusOK)
	w.status = 0
	answer := w.check.whole(w.format, body)
	w.sync()
	if w.check.stop != nil {
		w.stopped = true
		apiErr := w.stopError()
		encoded, _ := common.Marshal(replyErrorBody(w.format, apiErr))
		header := w.ResponseWriter.Header()
		header.Set("Content-Type", "application/json; charset=utf-8")
		header.Set("Content-Length", strconv.Itoa(len(encoded)))
		w.ResponseWriter.WriteHeader(apiErr.StatusCode)
		_, _ = w.ResponseWriter.Write(encoded)
		return
	}
	if w.ResponseWriter.Header().Get("Content-Length") != "" {
		w.ResponseWriter.Header().Set("Content-Length", strconv.Itoa(len(answer)))
	}
	w.ResponseWriter.WriteHeader(status)
	_, _ = w.ResponseWriter.Write(answer)
}

func (w *replyWriter) stopError() *types.NewAPIError {
	stop := w.check.stop
	var apiErr *types.NewAPIError
	if stop.failed {
		logger.LogWarn(w.c, fmt.Sprintf("request plugin instance %s (%s) failed at %s: %s", stop.instance, w.targetPlugin(stop.instance), StageReply, stop.class))
		_ = i18n.Init()
		apiErr = types.NewErrorWithStatusCode(
			errors.New(i18n.T(w.c, i18n.MsgRelayRequestPluginFailed)),
			types.ErrorCodeRequestPluginFailed,
			http.StatusInternalServerError,
			types.ErrOptionWithSkipRetry(),
		)
	} else {
		message := strings.TrimSpace(stop.message)
		if message == "" {
			_ = i18n.Init()
			message = i18n.T(w.c, i18n.MsgRelayResponseRejected)
		}
		apiErr = types.NewErrorWithStatusCode(
			fmt.Errorf("%s (code: %s)", message, stop.code),
			types.ErrorCodeResponseRejected,
			http.StatusBadRequest,
			types.ErrOptionWithSkipRetry(),
		)
	}
	apiErr.SetMessage(common.MessageWithRequestId(apiErr.Error(), w.c.GetString(common.RequestIdKey)))
	return apiErr
}

func (w *replyWriter) targetPlugin(instance string) string {
	for _, target := range w.check.targets {
		if target.instance.ID == instance {
			return target.instance.Plugin
		}
	}
	return ""
}

func replyErrorBody(format types.RelayFormat, apiErr *types.NewAPIError) gin.H {
	if format == types.RelayFormatClaude {
		return gin.H{"type": "error", "error": apiErr.ToClaudeError()}
	}
	return gin.H{"error": apiErr.ToOpenAIError()}
}

func (w *replyWriter) events() {
	for !w.stopped {
		end, size := bytes.Index(w.buffer, []byte("\n\n")), 2
		if crlf := bytes.Index(w.buffer, []byte("\r\n\r\n")); crlf >= 0 && (end < 0 || crlf < end) {
			end, size = crlf, 4
		}
		if end < 0 {
			return
		}
		block := bytes.Clone(w.buffer[:end+size])
		w.buffer = w.buffer[end+size:]
		w.event(block)
	}
}

func (w *replyWriter) event(block []byte) {
	event := &replyEvent{raw: block}
	var data []string
	for line := range strings.SplitSeq(strings.TrimRight(string(block), "\r\n"), "\n") {
		line = strings.TrimSuffix(line, "\r")
		if line == "" {
			continue
		}
		field, value, _ := strings.Cut(line, ":")
		if field == "data" {
			data = append(data, strings.TrimPrefix(value, " "))
			if len(data) == 1 {
				event.lines = append(event.lines, "")
			}
			continue
		}
		event.lines = append(event.lines, line)
	}
	// Pass SSE comments through immediately without buffering or reordering.
	if data == nil && !slices.ContainsFunc(event.lines, func(line string) bool { return !strings.HasPrefix(line, ":") }) {
		w.out(block)
		return
	}
	payload := strings.Join(data, "\n")
	endAll := payload == "[DONE]"
	var ends []*replyOutput
	if !endAll && gjson.Valid(payload) {
		parsed := gjson.Parse(payload)
		if w.format == types.RelayFormatClaude && parsed.Get("type").Str == "ping" {
			w.out(block)
			return
		}
		event.data = []byte(payload)
		event.fields, event.full, ends, endAll = w.eventFields(parsed)
	}
	w.take(event, ends, endAll)
}

func (w *replyWriter) take(event *replyEvent, ends []*replyOutput, endAll bool) {
	for i := range event.fields {
		w.check.add(event.fields[i].output, event.fields[i].text)
		event.fields[i].upTo = event.fields[i].output.received
	}
	for _, field := range event.full {
		if field.output.received == 0 && !field.output.closed {
			w.check.add(field.output, field.text)
		}
		field.output.ended = true
	}
	for _, output := range ends {
		output.ended = true
	}
	passed := w.check.passed()
	var batch []*replyOutput
	for _, index := range w.check.order {
		output := w.check.outputs[index]
		if endAll {
			output.ended = true
		}
		switch {
		case output.ended && (!output.closed || output.pending != ""),
			output.pending != "" && (passed || output.fed == 0 || output.received-output.fed >= replyCallUnits),
			len(event.fields) == 0 && output.pending != "":
			batch = append(batch, output)
		}
	}
	if len(batch) > 0 && !w.check.run(batch) {
		w.stopStream()
		return
	}
	if !passed && w.check.passed() {
		w.check.releaseAll()
	}
	if len(event.fields) == 0 {
		event.after = map[*replyOutput]int{}
		for _, output := range w.check.outputs {
			event.after[output] = output.received
		}
	}
	w.queue = append(w.queue, event)
	w.drain(false)
	if w.check.passed() && !w.check.masked() {
		w.passThrough()
	}
	w.sync()
}

func (w *replyWriter) passThrough() {
	w.drain(true)
	w.releaseOut()
	if len(w.buffer) > 0 {
		w.out(w.buffer)
		w.buffer = nil
	}
	w.mode = replyPassing
}

func (w *replyWriter) out(data []byte) {
	_, _ = w.ResponseWriter.Write(data)
}

func (w *replyWriter) eventFields(data gjson.Result) (fields, full []replyField, ends []*replyOutput, endAll bool) {
	r := w.check
	switch w.format {
	case types.RelayFormatOpenAI:
		if data.Get("choices").Exists() {
			w.chunk = data
		}
		for j, choice := range data.Get("choices").Array() {
			output := r.output(choiceIndex(choice, j))
			path := fmt.Sprintf("choices.%d.delta.content", j)
			content := choice.Get("delta.content")
			finished := choice.Get("finish_reason").String() != ""
			switch {
			case content.Type == gjson.String:
				output.deltas = true
				fields = append(fields, replyField{output: output, path: path, text: content.Str, present: true})
			case finished && choice.Get("delta").IsObject():
				fields = append(fields, replyField{output: output, path: path})
			}
			if finished {
				ends = append(ends, output)
			}
		}
	case types.RelayFormatOpenAIResponses:
		switch data.Get("type").Str {
		case "response.output_text.delta":
			output := r.part(int(data.Get("output_index").Int()), int(data.Get("content_index").Int()))
			output.deltas, output.itemID = true, data.Get("item_id").Str
			fields = append(fields, replyField{output: output, path: "delta", text: data.Get("delta").Str, present: true})
		case "response.content_part.added":
			if part := data.Get("part"); part.Get("type").Str == "output_text" && part.Get("text").Str != "" {
				output := r.part(int(data.Get("output_index").Int()), int(data.Get("content_index").Int()))
				output.deltas, output.itemID = true, data.Get("item_id").Str
				fields = append(fields, replyField{output: output, path: "part.text", text: part.Get("text").Str, present: true})
			}
		case "response.output_text.done":
			output := r.part(int(data.Get("output_index").Int()), int(data.Get("content_index").Int()))
			full = append(full, replyField{output: output, path: "text", text: data.Get("text").Str, present: true})
		case "response.content_part.done":
			if part := data.Get("part"); part.Get("type").Str == "output_text" {
				output := r.part(int(data.Get("output_index").Int()), int(data.Get("content_index").Int()))
				full = append(full, replyField{output: output, path: "part.text", text: part.Get("text").Str, present: true})
			}
		case "response.output_item.done":
			full = append(full, responsesItemFields(r, data.Get("item"), int(data.Get("output_index").Int()), "item")...)
		case "response.completed", "response.incomplete", "response.failed", "response.done":
			for i, item := range data.Get("response.output").Array() {
				full = append(full, responsesItemFields(r, item, i, fmt.Sprintf("response.output.%d", i))...)
			}
			endAll = true
		}
	case types.RelayFormatClaude:
		index := int(data.Get("index").Int())
		switch data.Get("type").Str {
		case "content_block_start":
			if block := data.Get("content_block"); block.Get("type").Str == "text" {
				output := r.output(index)
				output.deltas = true
				if text := block.Get("text"); text.Str != "" {
					fields = append(fields, replyField{output: output, path: "content_block.text", text: text.Str, present: true})
				}
			}
		case "content_block_delta":
			if delta := data.Get("delta"); delta.Get("type").Str == "text_delta" {
				output := r.output(index)
				output.deltas = true
				fields = append(fields, replyField{output: output, path: "delta.text", text: delta.Get("text").Str, present: true})
			}
		case "content_block_stop":
			if output := r.outputs[index]; output != nil {
				ends = append(ends, output)
			}
		case "message_delta", "message_stop":
			endAll = true
		}
	case types.RelayFormatGemini:
		for j, candidate := range data.Get("candidates").Array() {
			candidateFields := geminiFields(r, candidate, j)
			for _, field := range candidateFields {
				field.output.deltas = true
			}
			fields = append(fields, candidateFields...)
			if candidate.Get("finishReason").String() != "" {
				ends = append(ends, r.output(choiceIndex(candidate, j)))
			}
		}
	}
	return fields, full, ends, endAll
}

func responsesItemFields(r *replyCheck, item gjson.Result, outputIndex int, prefix string) []replyField {
	if item.Get("type").Str != "message" {
		return nil
	}
	var fields []replyField
	for k, part := range item.Get("content").Array() {
		if text := part.Get("text"); part.Get("type").Str == "output_text" && text.Type == gjson.String {
			fields = append(fields, replyField{
				output:  r.part(outputIndex, k),
				path:    fmt.Sprintf("%s.content.%d.text", prefix, k),
				text:    text.Str,
				present: true,
			})
		}
	}
	return fields
}

func (w *replyWriter) ready(event *replyEvent) bool {
	for _, field := range event.fields {
		if field.output.fed < field.upTo {
			return false
		}
	}
	for output, received := range event.after {
		if received == 0 {
			continue
		}
		if output.fed < received || slices.ContainsFunc(output.held, func(held string) bool { return held != "" }) {
			return false
		}
	}
	return true
}

func (w *replyWriter) drain(all bool) {
	for len(w.queue) > 0 && !w.stopped {
		event := w.queue[0]
		if !all && !w.ready(event) {
			return
		}
		w.queue = w.queue[1:]
		w.emit(event)
	}
}

func (w *replyWriter) emit(event *replyEvent) {
	if len(event.fields) == 0 {
		w.releaseOut()
	}
	data := event.data
	if len(event.fields) > 0 {
		data = fillFields(slices.Clone(data), event.fields)
	}
	for _, field := range event.full {
		if released := field.output.released.String(); released != field.text {
			if next, err := sjson.SetBytes(data, field.path, released); err == nil {
				data = next
			}
		}
	}
	if bytes.Equal(data, event.data) {
		w.out(event.raw)
		return
	}
	var block strings.Builder
	for _, line := range event.lines {
		if line == "" {
			block.WriteString("data: ")
			block.Write(data)
		} else {
			block.WriteString(line)
		}
		block.WriteByte('\n')
	}
	block.WriteByte('\n')
	w.out([]byte(block.String()))
}

func (w *replyWriter) releaseOut() {
	for _, index := range w.check.order {
		output := w.check.outputs[index]
		if output.out == "" {
			continue
		}
		if output.deltas {
			w.out(w.deltaEvent(output, output.out))
		}
		output.released.WriteString(output.out)
		output.out = ""
	}
}

func (w *replyWriter) deltaEvent(output *replyOutput, text string) []byte {
	var name string
	var data any
	switch w.format {
	case types.RelayFormatOpenAI:
		data = gin.H{
			"id":      w.chunk.Get("id").Value(),
			"object":  "chat.completion.chunk",
			"created": w.chunk.Get("created").Value(),
			"model":   w.chunk.Get("model").Value(),
			"choices": []gin.H{{"index": output.index, "delta": gin.H{"content": text}, "finish_reason": nil}},
		}
	case types.RelayFormatOpenAIResponses:
		name = "response.output_text.delta"
		data = gin.H{
			"type":          name,
			"item_id":       output.itemID,
			"output_index":  output.outputIndex,
			"content_index": output.contentIndex,
			"delta":         text,
		}
	case types.RelayFormatClaude:
		name = "content_block_delta"
		data = gin.H{
			"type":  name,
			"index": output.index,
			"delta": gin.H{"type": "text_delta", "text": text},
		}
	default:
		data = gin.H{
			"candidates": []gin.H{{
				"index":   output.index,
				"content": gin.H{"role": "model", "parts": []gin.H{{"text": text}}},
			}},
		}
	}
	encoded, _ := common.Marshal(data)
	if name != "" {
		return []byte("event: " + name + "\ndata: " + string(encoded) + "\n\n")
	}
	return []byte("data: " + string(encoded) + "\n\n")
}

func (w *replyWriter) stopStream() {
	w.stopped, w.queue, w.buffer = true, nil, nil
	apiErr := w.stopError()
	encoded, _ := common.Marshal(replyErrorBody(w.format, apiErr))
	if w.format == types.RelayFormatClaude {
		_, _ = w.ResponseWriter.Write([]byte("event: error\ndata: " + string(encoded) + "\n\n"))
	} else {
		_, _ = w.ResponseWriter.Write([]byte("data: " + string(encoded) + "\n\ndata: [DONE]\n\n"))
	}
	w.ResponseWriter.Flush()
	w.sync()
	w.cancel()
}

func (w *replyWriter) sync() {
	if w.info == nil {
		return
	}
	if w.recordAt < 0 {
		w.recordAt, w.stepAt = len(w.info.RequestPluginRecord), len(w.info.RequestPluginSteps)
	}
	w.info.RequestPluginRecord = append(w.info.RequestPluginRecord[:min(w.recordAt, len(w.info.RequestPluginRecord))], w.check.record()...)
	w.info.RequestPluginSteps = append(w.info.RequestPluginSteps[:min(w.stepAt, len(w.info.RequestPluginSteps))], auditSteps(Outcome{Steps: w.check.steps()})...)
}

func (w *replyWriter) endStream() {
	var batch []*replyOutput
	for _, index := range w.check.order {
		output := w.check.outputs[index]
		output.ended = true
		if !output.closed || output.pending != "" {
			batch = append(batch, output)
		}
	}
	if len(batch) > 0 && !w.check.run(batch) {
		w.stopStream()
		return
	}
	w.drain(true)
	w.releaseOut()
	if len(w.buffer) > 0 {
		w.out(w.buffer)
		w.buffer = nil
	}
	w.sync()
}

func (w *replyWriter) finish() {
	w.mu.Lock()
	switch w.mode {
	case replyWhole:
		if len(w.buffer) > 0 {
			w.finishWhole()
		} else if w.status != 0 {
			w.ResponseWriter.WriteHeader(w.status)
			w.status = 0
		}
	case replyStream:
		if !w.stopped {
			w.endStream()
		}
	case replyUndecided:
		if w.status != 0 {
			w.ResponseWriter.WriteHeader(w.status)
			w.status = 0
		}
	}
	stopped := w.stopped
	w.mode = replyPassing
	w.mu.Unlock()
	if stopped {
		return
	}
	if w.c.Writer == gin.ResponseWriter(w) {
		w.c.Writer = w.ResponseWriter
	}
	w.c.Request = w.c.Request.WithContext(w.parent)
	w.cancel()
}
