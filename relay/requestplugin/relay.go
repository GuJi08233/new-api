package requestplugin

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"slices"
	"strings"
	"unicode/utf8"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/constant"
	"github.com/QuantumNous/new-api/dto"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/logger"
	"github.com/QuantumNous/new-api/pkg/jsplugin"
	"github.com/QuantumNous/new-api/pkg/requestpatch"
	relaycommon "github.com/QuantumNous/new-api/relay/common"
	"github.com/QuantumNous/new-api/setting/model_setting"
	"github.com/QuantumNous/new-api/types"

	"github.com/gin-gonic/gin"
	"github.com/tidwall/gjson"
	"github.com/tidwall/sjson"
)

const planContextKey = "request_plugin_plan"

// Prepare snapshots the request processing plugin execution plan once at the
// start of a relay request and stores it on c so all stages and retries share
// the exact same snapshot.
func Prepare(c *gin.Context) *Plan {
	plan := NewPlan()
	if c != nil {
		c.Set(planContextKey, plan)
	}
	return plan
}

func planOf(c *gin.Context) *Plan {
	if c == nil {
		return nil
	}
	if raw, exists := c.Get(planContextKey); exists {
		plan, _ := raw.(*Plan)
		return plan
	}
	// Fallback when a relay handler is invoked directly (e.g. unit tests)
	// without going through controller.Relay / Ingress.
	return Prepare(c)
}

// HasActivePlan reports whether the current request has any enabled request
// processing plugin instances in its snapshot.
func HasActivePlan(c *gin.Context) bool {
	return planOf(c) != nil
}

// OverBodyLimit reports whether body exceeds MAX_REQUEST_BODY_MB.
func OverBodyLimit(body []byte) bool {
	return int64(len(body)) > requestpatch.MaxBodyBytes()
}

// MarkParamOverrides marks body changes made by outbound plugins during the
// current attempt that channel param overrides subsequently replaced.
func MarkParamOverrides(info *relaycommon.RelayInfo, before, after []byte) {
	relaycommon.MarkRequestPluginOverrides(info, before, after)
}

// Ingress snapshots the execution plan of a relay request and runs the ingress
// stage on the stored client body before request parsing and billing. Patched
// bytes replace the stored body so parsing, token estimation, billing, retries,
// and downstream stages all observe the updated body.
func Ingress(c *gin.Context, format types.RelayFormat) ([]relaycommon.RequestPluginStep, []relaycommon.RequestPluginRecord, *types.NewAPIError) {
	plan := Prepare(c)
	if plan == nil {
		return nil, nil, nil
	}
	modelName := common.GetContextKeyString(c, constant.ContextKeyOriginalModel)
	group := requestGroup(c)
	plan.capture(c, group, modelName, 0, nil)
	if len(plan.scope(StageIngress, group, modelName, 0, nil)) == 0 {
		return nil, nil, nil
	}
	read := readStageBody(c)
	user, token := requester(c)
	path := ""
	if c != nil && c.Request != nil && c.Request.URL != nil {
		path = c.Request.URL.Path
	}
	outcome := plan.Run(c.Request.Context(), Call{
		Stage:  StageIngress,
		Format: string(format),
		Path:   path,
		Model:  modelName,
		Group:  group,
		User:   user,
		Token:  token,
		Body:   read.body,
		form:   read.form,
	})
	steps := auditSteps(outcome)
	if apiErr := settle(c, outcome); apiErr != nil {
		return steps, outcome.Record, apiErr
	}
	if read.body == nil || bytes.Equal(outcome.Body, read.body) {
		return steps, outcome.Record, nil
	}
	if err := read.replace(c, outcome.Body); err != nil {
		return steps, outcome.Record, storeBodyError(err)
	}
	return steps, outcome.Record, nil
}

type stageBody struct {
	storage common.BodyStorage
	raw     []byte
	body    []byte
	form    *formBody
}

func readStageBody(c *gin.Context) stageBody {
	var read stageBody
	if c == nil || c.Request == nil {
		return read
	}
	boundary := formBoundary(c.Request.Header.Get("Content-Type"))
	if boundary == "" && !jsonOrEmptyContentType(c) {
		return read
	}
	storage, err := common.GetBodyStorage(c)
	if err != nil || storage == nil {
		return read
	}
	raw, err := storage.Bytes()
	if err != nil {
		return read
	}
	read.storage, read.raw = storage, raw
	if boundary == "" {
		if gjson.ValidBytes(raw) {
			read.body = raw
		}
		return read
	}
	if form, view, err := readForm(boundary, raw); err == nil {
		read.body, read.form = view, form
	}
	return read
}

func (b stageBody) replace(c *gin.Context, patched []byte) error {
	if b.form != nil {
		var err error
		if patched, err = b.form.rebuild(patched); err != nil {
			return err
		}
	}
	return replaceStoredBody(c, patched)
}

func storeBodyError(err error) *types.NewAPIError {
	if errors.Is(err, common.ErrRequestBodyTooLarge) {
		return types.NewErrorWithStatusCode(err, types.ErrorCodeReadRequestBodyFailed, http.StatusRequestEntityTooLarge, types.ErrOptionWithSkipRetry())
	}
	return types.NewError(err, types.ErrorCodeReadRequestBodyFailed, types.ErrOptionWithSkipRetry())
}

func replaceStoredBody(c *gin.Context, body []byte) error {
	if OverBodyLimit(body) {
		return common.ErrRequestBodyTooLarge
	}
	stored, err := common.CreateBodyStorage(body)
	if err != nil {
		return err
	}
	if previous, ok := c.Get(common.KeyBodyStorage); ok {
		if storage, ok := previous.(common.BodyStorage); ok && storage != nil {
			_ = storage.Close()
		}
	}
	// Clear any cached compressed body so passthrough cannot emit stale
	// pre-ingress bytes.
	if encoded, ok := c.Get(common.KeyEncodedBodyStorage); ok {
		if storage, ok := encoded.(common.BodyStorage); ok && storage != nil {
			_ = storage.Close()
		}
		c.Set(common.KeyEncodedBodyStorage, nil)
		c.Set(common.KeyOriginalContentEncoding, "")
	}
	c.Set(common.KeyBodyStorage, stored)
	c.Set(common.KeyRequestBody, nil)
	c.Request.Body = io.NopCloser(stored)
	c.Request.ContentLength = int64(len(body))
	c.Request.MultipartForm = nil
	return nil
}

// Request runs the request stage on reqObj after model mapping, computing
// req.summary and applying any reasoning.set effect onto reqObj (OpenAI Chat,
// OpenAI Responses, Claude, or Gemini) and info.ReasoningEffort.
func Request(c *gin.Context, info *relaycommon.RelayInfo, reqObj dto.Request) *types.NewAPIError {
	plan := planOf(c)
	if plan == nil || info == nil {
		return nil
	}
	if model_setting.GetGlobalSettings().PassThroughRequestEnabled ||
		(info.ChannelMeta != nil && info.ChannelSetting.PassThroughBodyEnabled) {
		return nil
	}
	call := attemptCall(c, info)
	if len(plan.scope(StageRequest, call.Group, call.Model, call.channelType(), call.Bound)) == 0 {
		return nil
	}
	target := reqObj
	if target == nil {
		target = info.Request
	}
	body, err := common.Marshal(target)
	if err != nil {
		return types.NewError(err, types.ErrorCodeJsonMarshalFailed, types.ErrOptionWithSkipRetry())
	}
	current, _ := relaycommon.ReasoningEffortFromJSON(info.RelayFormat, body)
	if current == "" {
		current = strings.TrimSpace(info.ReasoningEffort)
	}
	summary := summarize(body)
	summary.ReasoningEffort = current
	call.Stage = StageRequest
	call.Format = string(info.RelayFormat)
	call.Body = body
	call.Summary = &summary
	call.Effort = current
	outcome := plan.Run(c.Request.Context(), call)
	appendOutcome(info, outcome)
	if apiErr := settle(c, outcome); apiErr != nil {
		return apiErr
	}
	if outcome.Reasoning != nil {
		applyReasoningEffort(target, info, outcome.Reasoning.Effort)
	}
	return nil
}

// applyReasoningEffort applies a validated reasoning.set effort onto the
// provider request DTO and synchronizes info.ReasoningEffort.
func applyReasoningEffort(reqObj dto.Request, info *relaycommon.RelayInfo, effort string) {
	effort, ok := normalizeReasoningEffort(effort)
	if !ok {
		return
	}
	switch req := reqObj.(type) {
	case *dto.GeneralOpenAIRequest:
		if req != nil {
			req.ReasoningEffort = effort
			if len(req.Reasoning) > 0 && gjson.GetBytes(req.Reasoning, "effort").Exists() {
				if updated, err := sjson.SetBytes(req.Reasoning, "effort", effort); err == nil {
					req.Reasoning = updated
				}
			}
		}
	case *dto.OpenAIResponsesRequest:
		if req != nil {
			if req.Reasoning != nil && req.Reasoning.HasPersistent() {
				return
			}
			if req.Reasoning == nil {
				req.Reasoning = &dto.Reasoning{}
			}
			req.Reasoning.Effort = effort
		}
	case *dto.ClaudeRequest:
		if req != nil {
			if effort == "none" {
				req.Thinking = &dto.Thinking{Type: "disabled"}
				if len(req.OutputConfig) > 0 && gjson.GetBytes(req.OutputConfig, "effort").Exists() {
					if updated, err := sjson.DeleteBytes(req.OutputConfig, "effort"); err == nil {
						if bytes.Equal(bytes.TrimSpace(updated), []byte("{}")) {
							req.OutputConfig = nil
						} else {
							req.OutputConfig = updated
						}
					}
				}
			} else {
				if req.Thinking == nil || req.Thinking.Type != "adaptive" {
					req.Thinking = &dto.Thinking{Type: "adaptive"}
				}
				var base []byte
				if len(req.OutputConfig) > 0 && gjson.ParseBytes(req.OutputConfig).IsObject() {
					base = req.OutputConfig
				} else {
					base = []byte("{}")
				}
				if updated, err := sjson.SetBytes(base, "effort", effort); err == nil {
					req.OutputConfig = json.RawMessage(updated)
				}
			}
		}
	case *dto.GeminiChatRequest:
		if req != nil {
			if req.GenerationConfig.ThinkingConfig == nil {
				req.GenerationConfig.ThinkingConfig = &dto.GeminiThinkingConfig{}
			}
			if effort == "none" {
				req.GenerationConfig.ThinkingConfig.ThinkingLevel = ""
				req.GenerationConfig.ThinkingConfig.SetThinkingBudget(0)
				req.GenerationConfig.ThinkingConfig.IncludeThoughts = common.GetPointer(false)
			} else {
				req.GenerationConfig.ThinkingConfig.ThinkingBudget = nil
				req.GenerationConfig.ThinkingConfig.ThinkingLevel = effort
				if req.GenerationConfig.ThinkingConfig.IncludeThoughts == nil {
					req.GenerationConfig.ThinkingConfig.IncludeThoughts = common.GetPointer(true)
				}
			}
		}
	}
	if info != nil {
		info.ReasoningEffort = effort
	}
}

// attemptStages run on the upstream body of each channel attempt: late ingress
// (for channel-bound / auto-group / channelTypes-scoped instances that did not
// run at request ingress), then outbound, then egress.
var attemptStages = []struct {
	stage string
	late  bool
}{
	{StageIngress, true},
	{StageOutbound, false},
	{StageEgress, false},
}

// Outbound runs late ingress hooks (guarded by SameBillingFields) and the
// outbound stage on the marshaled upstream JSON body before channel param
// overrides are applied. Any queued header.patch effects are stored on
// info.RequestPluginHeaders for application before channel header overrides.
func Outbound(c *gin.Context, info *relaycommon.RelayInfo, body []byte) ([]byte, *types.NewAPIError) {
	plan := planOf(c)
	if plan == nil {
		return body, nil
	}
	call := attemptCall(c, info)
	call.Body = body
	if info != nil && len(info.RequestPluginHeaders) > 0 {
		call.Headers = slices.Clone(info.RequestPluginHeaders)
	}
	for _, attempt := range attemptStages[:2] {
		call.Stage, call.Late = attempt.stage, attempt.late
		outcome := plan.Run(c.Request.Context(), call)
		appendOutcome(info, outcome)
		if apiErr := settle(c, outcome); apiErr != nil {
			return nil, apiErr
		}
		call.Body = outcome.Body
		call.Headers = outcome.Headers
	}
	if len(call.Body) > len(body) && OverBodyLimit(call.Body) {
		return nil, tooLargeError(c)
	}
	if info != nil {
		info.RequestPluginHeaders = call.Headers
	}
	return call.Body, nil
}

// Egress runs the read-only egress stage on the final upstream JSON body after
// channel param overrides. Plugins may only continue (without effects) or reject.
func Egress(c *gin.Context, info *relaycommon.RelayInfo, body []byte) *types.NewAPIError {
	plan := planOf(c)
	if plan == nil {
		return nil
	}
	call := attemptCall(c, info)
	call.Stage = StageEgress
	call.Body = body
	if info != nil {
		call.Headers = info.RequestPluginHeaders
	}
	outcome := plan.Run(c.Request.Context(), call)
	appendOutcome(info, outcome)
	return settle(c, outcome)
}

// PassThrough handles request plugins on passthrough or non-JSON bodies:
//   - late ingress & outbound: record in-scope loaded plugins as unchecked: true
//     without executing them (unavailable plugins still fail closed).
//   - egress: runs against the actual decoded JSON body (decodedBody if
//     supplied, otherwise decompressed bytes from common.GetBodyStorage(c) with
//     any passthrough model rewrite applied). Non-JSON bodies are recorded as
//     unchecked.
func PassThrough(c *gin.Context, info *relaycommon.RelayInfo, decodedBody []byte) *types.NewAPIError {
	plan := planOf(c)
	if plan == nil {
		return nil
	}
	call := attemptCall(c, info)
	for _, attempt := range attemptStages {
		call.Stage, call.Late, call.Body = attempt.stage, attempt.late, nil
		if attempt.stage == StageEgress && len(plan.scope(StageEgress, call.Group, call.Model, call.channelType(), call.Bound)) > 0 {
			call.Body = resolvePassThroughJSONBody(c, info, decodedBody)
		}
		outcome := plan.Run(c.Request.Context(), call)
		appendOutcome(info, outcome)
		if apiErr := settle(c, outcome); apiErr != nil {
			return apiErr
		}
	}
	return nil
}

func resolvePassThroughJSONBody(c *gin.Context, info *relaycommon.RelayInfo, decodedBody []byte) []byte {
	if len(decodedBody) > 0 {
		if gjson.ValidBytes(decodedBody) {
			return decodedBody
		}
		return nil
	}
	if c == nil || !jsonOrEmptyContentType(c) {
		return nil
	}
	storage, err := common.GetBodyStorage(c)
	if err != nil || storage == nil {
		return nil
	}
	raw, err := storage.Bytes()
	if err != nil || len(raw) == 0 || !gjson.ValidBytes(raw) {
		return nil
	}
	if info != nil && info.ChannelMeta != nil &&
		info.ChannelSetting.PassThroughRewriteModelEnabled &&
		info.IsModelMapped && info.UpstreamModelName != "" &&
		gjson.GetBytes(raw, "model").Exists() {
		if rewritten, setErr := sjson.SetBytes(raw, "model", info.UpstreamModelName); setErr == nil {
			raw = rewritten
		}
	}
	return raw
}

func jsonOrEmptyContentType(c *gin.Context) bool {
	if c == nil || c.Request == nil {
		return false
	}
	contentType := strings.ToLower(strings.TrimSpace(c.ContentType()))
	return contentType == "" || strings.HasPrefix(contentType, "application/json") || strings.HasSuffix(contentType, "+json")
}

func jsonRequest(c *gin.Context) bool {
	if c == nil || c.Request == nil {
		return false
	}
	contentType := strings.ToLower(strings.TrimSpace(c.ContentType()))
	return strings.HasPrefix(contentType, "application/json") || strings.HasSuffix(contentType, "+json")
}

func appendOutcome(info *relaycommon.RelayInfo, outcome Outcome) {
	if info == nil {
		return
	}
	info.RequestPluginSteps = append(info.RequestPluginSteps, auditSteps(outcome)...)
	info.RequestPluginRecord = append(info.RequestPluginRecord, outcome.Record...)
}

func attemptCall(c *gin.Context, info *relaycommon.RelayInfo) Call {
	call := Call{
		Group: requestGroup(c),
	}
	if c != nil && c.Request != nil && c.Request.URL != nil {
		call.Path = c.Request.URL.Path
	}
	if info != nil {
		call.Format = string(info.GetFinalRequestRelayFormat())
		call.Model = info.OriginModelName
		call.Attempt = info.RetryIndex
		if info.ChannelMeta != nil {
			call.UpstreamModel = info.UpstreamModelName
			call.Channel = &jsplugin.TransformChannel{ID: info.ChannelId, Type: info.ChannelType}
			call.Bound = info.ChannelSetting.RequestPlugins
		}
	}
	call.User, call.Token = requester(c)
	var betaValues []string
	if c != nil && c.Request != nil {
		betaValues = append(betaValues, c.Request.Header.Values("Anthropic-Beta")...)
	}
	if len(betaValues) == 0 && info != nil {
		for k, v := range info.RequestHeaders {
			if strings.EqualFold(k, "anthropic-beta") && strings.TrimSpace(v) != "" {
				betaValues = append(betaValues, v)
			}
		}
	}
	if len(betaValues) > 0 {
		call.BaseHeaders = http.Header{"Anthropic-Beta": betaValues}
	}
	return call
}

func requestGroup(c *gin.Context) string {
	if c == nil {
		return ""
	}
	if group := common.GetContextKeyString(c, constant.ContextKeyAutoGroup); group != "" {
		return group
	}
	return common.GetContextKeyString(c, constant.ContextKeyUsingGroup)
}

func requester(c *gin.Context) (jsplugin.TransformUser, *jsplugin.TransformToken) {
	if c == nil {
		return jsplugin.TransformUser{}, nil
	}
	user := jsplugin.TransformUser{ID: c.GetInt("id"), Username: c.GetString("username")}
	if id := c.GetInt("token_id"); id > 0 {
		return user, &jsplugin.TransformToken{ID: id, Name: c.GetString("token_name")}
	}
	return user, nil
}

func auditSteps(outcome Outcome) []relaycommon.RequestPluginStep {
	if len(outcome.Steps) == 0 {
		return nil
	}
	steps := make([]relaycommon.RequestPluginStep, 0, len(outcome.Steps))
	for _, step := range outcome.Steps {
		steps = append(steps, step.RequestPluginStep)
	}
	return steps
}

// settle logs failed plugin steps (strictly without request content, secrets,
// or thrown JS text) and converts rejections/non-optional failures into
// non-retryable *types.NewAPIError responses.
func settle(c *gin.Context, outcome Outcome) *types.NewAPIError {
	for _, step := range outcome.Steps {
		if step.Error != "" {
			logger.LogWarn(c, fmt.Sprintf("request plugin instance %s (%s) failed at %s: %s", step.Instance, step.Plugin, step.Stage, step.Error))
		}
	}
	if rejected := outcome.Rejected; rejected != nil {
		message := strings.TrimSpace(rejected.Message)
		if message == "" {
			_ = i18n.Init()
			message = i18n.T(c, i18n.MsgRelayRequestRejected)
		}
		return types.NewErrorWithStatusCode(
			fmt.Errorf("%s (code: %s)", message, rejected.Code),
			types.ErrorCodeRequestRejected,
			http.StatusBadRequest,
			types.ErrOptionWithSkipRetry(),
		)
	}
	if outcome.Failed != nil {
		if outcome.Failed.tooLarge {
			return tooLargeError(c)
		}
		_ = i18n.Init()
		return types.NewErrorWithStatusCode(
			errors.New(i18n.T(c, i18n.MsgRelayRequestPluginFailed)),
			types.ErrorCodeRequestPluginFailed,
			http.StatusInternalServerError,
			types.ErrOptionWithSkipRetry(),
		)
	}
	return nil
}

func tooLargeError(c *gin.Context) *types.NewAPIError {
	_ = i18n.Init()
	return types.NewErrorWithStatusCode(
		errors.New(i18n.T(c, i18n.MsgRelayRequestPluginFailed)),
		types.ErrorCodeRequestPluginFailed,
		http.StatusRequestEntityTooLarge,
		types.ErrOptionWithSkipRetry(),
	)
}

// summarize computes req.summary for the request stage across OpenAI Chat,
// OpenAI Responses, Claude Messages, and Gemini request formats.
func summarize(body []byte) jsplugin.TransformSummary {
	var summary jsplugin.TransformSummary
	request := gjson.ParseBytes(body)
	messages, content := request.Get("messages"), "content"
	if !messages.Exists() {
		if contents := request.Get("contents"); contents.Exists() {
			messages, content = contents, "parts"
		} else {
			messages = request.Get("input")
		}
	}
	if messages.Type == gjson.String {
		length, _ := contentText(messages)
		summary.MessageCount, summary.LastUserTextLength, summary.TotalTextLength = 1, length, length
	}
	if messages.IsArray() {
		messages.ForEach(func(_, message gjson.Result) bool {
			summary.MessageCount++
			length, hasImage := contentText(message.Get(content))
			summary.TotalTextLength += length
			summary.HasImages = summary.HasImages || hasImage
			if message.Get("role").Str == "user" {
				summary.LastUserTextLength = length
			}
			return true
		})
	}
	for _, path := range []string{"system", "instructions", "systemInstruction.parts", "system_instruction.parts"} {
		length, _ := contentText(request.Get(path))
		summary.TotalTextLength += length
	}
	request.Get("tools").ForEach(func(_, tool gjson.Result) bool {
		declarations := tool.Get("functionDeclarations")
		if !declarations.Exists() {
			declarations = tool.Get("function_declarations")
		}
		if declarations.IsArray() {
			summary.ToolCount += len(declarations.Array())
		} else {
			summary.ToolCount++
		}
		return true
	})
	return summary
}

func contentText(content gjson.Result) (int, bool) {
	if content.Type == gjson.String {
		return utf8.RuneCountInString(content.Str), false
	}
	length, hasImage := 0, false
	content.ForEach(func(_, part gjson.Result) bool {
		switch part.Get("type").Str {
		case "image_url", "input_image", "image":
			hasImage = true
		}
		if text := part.Get("text"); text.Type == gjson.String {
			length += utf8.RuneCountInString(text.Str)
		}
		for _, mimePath := range []string{"inlineData.mimeType", "inline_data.mime_type", "fileData.mimeType", "file_data.mime_type"} {
			if strings.HasPrefix(part.Get(mimePath).Str, "image/") {
				hasImage = true
			}
		}
		return true
	})
	return length, hasImage
}
