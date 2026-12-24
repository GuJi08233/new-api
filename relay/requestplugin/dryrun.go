package requestplugin

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"slices"
	"strings"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/pkg/jsplugin"
	relaycommon "github.com/QuantumNous/new-api/relay/common"
	"github.com/QuantumNous/new-api/setting/request_plugin_setting"
	"github.com/QuantumNous/new-api/types"
	"github.com/gin-gonic/gin"
	"github.com/tidwall/gjson"
)

// DryRunRequest describes an administrator dry-run request evaluated across
// ingress, request, late ingress, outbound, egress, and optional reply without
// forwarding upstream or charging quota.
type DryRunRequest struct {
	Format         string                     `json:"format"`
	Path           string                     `json:"path"`
	Model          string                     `json:"model"`
	Group          string                     `json:"group"`
	Channel        *jsplugin.TransformChannel `json:"channel,omitempty"`
	Bound          []string                   `json:"bound,omitempty"`
	Body           []byte                     `json:"body"`
	ModifierEffort string                     `json:"modifier_effort,omitempty"`
	User           jsplugin.TransformUser     `json:"user,omitzero"`
	Reply          *string                    `json:"reply,omitempty"`
	// Instance, when non-nil, evaluates only this unsaved draft instance
	// (forced enabled and global) instead of saved instances.
	Instance *request_plugin_setting.Instance `json:"instance,omitempty"`
}

// DryRunReply is the answer text after the reply checks of a dry run, and
// the plugin's stop if one stopped it.
type DryRunReply struct {
	Text    string     `json:"text"`
	Stopped *Rejection `json:"stopped"`
}

// DryRunHeaders summarizes header.patch mutations produced during a dry run.
type DryRunHeaders struct {
	Set    map[string]string `json:"set"`
	Remove []string          `json:"remove"`
}

// DryRunResult returns the dry-run execution trace, public record, final body,
// header mutations, reasoning effort changes, optional reply result, and any
// rejection or failure (including admin-visible error details).
type DryRunResult struct {
	Rejected              *Rejection                        `json:"rejected"`
	Failed                *Failure                          `json:"failed"`
	Steps                 []Step                            `json:"steps"`
	Record                []relaycommon.RequestPluginRecord `json:"record"`
	Body                  json.RawMessage                   `json:"body"`
	Headers               DryRunHeaders                     `json:"headers"`
	ReasoningEffort       string                            `json:"reasoning_effort,omitempty"`
	ReasoningEffortBefore string                            `json:"reasoning_effort_before"`
	Reply                 json.RawMessage                   `json:"reply,omitempty"`
}

// DryRun runs ingress -> request -> late ingress -> outbound -> egress ->
// (optional reply) on req without sending upstream or billing quota.
func DryRun(ctx context.Context, req DryRunRequest) (DryRunResult, error) {
	if len(bytes.TrimSpace(req.Body)) == 0 || !gjson.ValidBytes(req.Body) {
		return DryRunResult{}, fmt.Errorf("dry run body must be valid JSON")
	}
	if OverBodyLimit(req.Body) {
		return DryRunResult{}, common.ErrRequestBodyTooLarge
	}

	result := DryRunResult{
		Steps:   []Step{},
		Record:  []relaycommon.RequestPluginRecord{},
		Body:    bytes.Clone(req.Body),
		Headers: DryRunHeaders{Set: map[string]string{}, Remove: []string{}},
	}
	result.ReasoningEffortBefore = strings.TrimSpace(req.ModifierEffort)
	if result.ReasoningEffortBefore == "" {
		result.ReasoningEffortBefore, _ = relaycommon.ReasoningEffortFromJSON(types.RelayFormat(req.Format), req.Body)
	}
	if req.Reply != nil {
		result.Reply, _ = common.Marshal(DryRunReply{Text: *req.Reply})
	}

	var plan *Plan
	if req.Instance != nil {
		instance := req.Instance.Clone()
		instance.Enabled = true
		instance.Global = true
		instance.Models = nil
		instance.PluginScope = nil
		plan = newPlanOf([]request_plugin_setting.Instance{instance})
	} else {
		plan = NewPlan()
	}
	if plan == nil {
		return result, nil
	}

	call := Call{
		Format:        req.Format,
		Path:          req.Path,
		Model:         req.Model,
		UpstreamModel: req.Model,
		Group:         req.Group,
		User:          req.User,
		Body:          bytes.Clone(req.Body),
	}

	stages := append([]struct {
		stage string
		late  bool
	}{{StageIngress, false}, {StageRequest, false}}, attemptStages...)

	for _, run := range stages {
		call.Stage, call.Late, call.Summary, call.Effort = run.stage, run.late, nil, ""
		if run.stage != StageIngress || run.late {
			call.Channel, call.Bound = req.Channel, req.Bound
		} else {
			call.Channel, call.Bound = nil, nil
		}
		if run.stage == StageRequest {
			call.Effort = strings.TrimSpace(req.ModifierEffort)
			if call.Effort == "" {
				call.Effort, _ = relaycommon.ReasoningEffortFromJSON(types.RelayFormat(req.Format), call.Body)
			}
			summary := summarize(call.Body)
			summary.ReasoningEffort = call.Effort
			call.Summary = &summary
		}
		outcome := plan.Run(ctx, call)
		result.Steps = append(result.Steps, outcome.Steps...)
		result.Record = append(result.Record, outcome.Record...)
		if outcome.Rejected != nil || outcome.Failed != nil {
			result.Rejected = outcome.Rejected
			result.Failed = outcome.Failed
			break
		}
		if (run.stage == StageIngress || run.stage == StageOutbound) && len(outcome.Body) > len(call.Body) && OverBodyLimit(outcome.Body) {
			result.Failed = &Failure{
				Class:    errorInvalidEffect,
				Detail:   common.ErrRequestBodyTooLarge.Error(),
				tooLarge: true,
			}
			break
		}
		if outcome.Reasoning != nil {
			result.ReasoningEffort = outcome.Reasoning.Effort
		}
		call.Body = outcome.Body
		call.Headers = outcome.Headers
	}

	result.Body = call.Body
	if req.Reply != nil {
		result.Reply = []byte("null")
		if result.Rejected == nil && result.Failed == nil {
			call.Channel, call.Bound = req.Channel, req.Bound
			result.Reply, _ = common.Marshal(dryRunReply(ctx, plan, call, *req.Reply, &result))
		}
	}
	if capped := relaycommon.CapRequestPluginRecord(result.Record); capped != nil {
		result.Record = capped
	}
	for _, effect := range call.Headers {
		for _, name := range effect.Remove {
			name = http.CanonicalHeaderKey(strings.TrimSpace(name))
			delete(result.Headers.Set, name)
			if !slices.Contains(result.Headers.Remove, name) {
				result.Headers.Remove = append(result.Headers.Remove, name)
			}
		}
		for name, value := range effect.Set {
			name = http.CanonicalHeaderKey(strings.TrimSpace(name))
			result.Headers.Set[name] = value
			result.Headers.Remove = slices.DeleteFunc(result.Headers.Remove, func(removed string) bool {
				return removed == name
			})
		}
	}
	slices.Sort(result.Headers.Remove)
	return result, nil
}

func dryRunReply(ctx context.Context, plan *Plan, call Call, text string, result *DryRunResult) DryRunReply {
	reply := DryRunReply{Text: text}
	format := types.RelayFormat(call.Format)
	instances := plan.scope(StageReply, call.Group, call.Model, call.channelType(), call.Bound)
	answer := replyAnswer(format, call.UpstreamModel, text)
	if len(instances) == 0 || answer == nil {
		return reply
	}
	check := newReplyCheck(ctx, plan, instances)
	check.call = call
	check.whole(format, answer)
	result.Steps = append(result.Steps, check.steps()...)
	result.Record = append(result.Record, check.record()...)
	switch stop := check.stop; {
	case stop == nil:
		if output := check.outputs[0]; output != nil {
			reply.Text = output.released.String()
		}
	case stop.failed:
		reply.Text = stop.text[0]
		result.Failed = &Failure{Instance: stop.instance, Class: stop.class, Detail: stop.detail}
	default:
		reply.Text = stop.text[0]
		reply.Stopped = &Rejection{Instance: stop.instance, Code: stop.code, Message: stop.message}
	}
	return reply
}

func replyAnswer(format types.RelayFormat, model, text string) []byte {
	var answer gin.H
	switch format {
	case types.RelayFormatOpenAI:
		answer = gin.H{
			"id": "chatcmpl-dry-run", "object": "chat.completion", "created": 0, "model": model,
			"choices": []gin.H{{"index": 0, "message": gin.H{"role": "assistant", "content": text}, "finish_reason": "stop"}},
		}
	case types.RelayFormatOpenAIResponses:
		answer = gin.H{
			"id": "resp_dry_run", "object": "response", "status": "completed", "model": model,
			"output": []gin.H{{
				"type": "message", "id": "msg_dry_run", "status": "completed", "role": "assistant",
				"content": []gin.H{{"type": "output_text", "text": text, "annotations": []any{}}},
			}},
		}
	case types.RelayFormatClaude:
		answer = gin.H{
			"id": "msg_dry_run", "type": "message", "role": "assistant", "model": model,
			"content": []gin.H{{"type": "text", "text": text}}, "stop_reason": "end_turn",
		}
	case types.RelayFormatGemini:
		answer = gin.H{
			"candidates":   []gin.H{{"index": 0, "content": gin.H{"role": "model", "parts": []gin.H{{"text": text}}}, "finishReason": "STOP"}},
			"modelVersion": model,
		}
	default:
		return nil
	}
	encoded, err := common.Marshal(answer)
	if err != nil {
		return nil
	}
	return encoded
}
