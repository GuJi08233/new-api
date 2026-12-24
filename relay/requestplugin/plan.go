// Package requestplugin runs request processing plugins across relay stages:
// scope resolution, opaque media isolation, attachment extraction, effect
// validation/guards, failure policies, reply moderation/masking, async
// reporting, and privacy-safe audit logging.
package requestplugin

import (
	"context"
	"errors"
	"fmt"
	"maps"
	"net/http"
	"regexp"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/pkg/jsplugin"
	"github.com/QuantumNous/new-api/pkg/requestpatch"
	relaycommon "github.com/QuantumNous/new-api/relay/common"
	"github.com/QuantumNous/new-api/service"
	"github.com/QuantumNous/new-api/setting/request_plugin_setting"
	"github.com/QuantumNous/new-api/types"
	"github.com/tidwall/gjson"
)

const (
	StageIngress  = "ingress"
	StageRequest  = "request"
	StageOutbound = "outbound"
	StageEgress   = "egress"
)

// stageEffects defines the effect types permitted at each stage.
// egress is strictly read-only (no effects permitted).
var stageEffects = map[string][]string{
	StageIngress:  {requestpatch.EffectJSONPatch, requestpatch.EffectMediaText},
	StageRequest:  {requestpatch.EffectReasoningSet},
	StageOutbound: {requestpatch.EffectJSONPatch, requestpatch.EffectHeaderPatch, requestpatch.EffectMediaReencode, requestpatch.EffectMediaText},
	StageEgress:   nil,
}

// Audit error classes beyond jsplugin.TransformError classes.
const (
	errorInvalidEffect = "invalid_effect"
	errorGuard         = "guard"
	errorMedia         = "media"
	errorUnavailable   = "unavailable"
)

// FetcherFactory builds a controlled jsplugin.Fetcher for a hook execution
// given its allowed hosts. Production always uses service.RequestPluginFetcher.
type FetcherFactory func(allowedHosts []string) jsplugin.Fetcher

var fetcherFactory atomic.Pointer[FetcherFactory]

func defaultFetcherFactory(allowedHosts []string) jsplugin.Fetcher {
	return service.RequestPluginFetcher(allowedHosts)
}

func init() {
	fn := FetcherFactory(defaultFetcherFactory)
	fetcherFactory.Store(&fn)
}

// SetFetcherFactoryForTesting overrides the fetcher factory used for ingress,
// egress, reply, and report hooks and returns a function that restores the
// previous factory. Production code must never call this.
func SetFetcherFactoryForTesting(factory FetcherFactory) func() {
	prev := fetcherFactory.Load()
	if factory == nil {
		fn := FetcherFactory(defaultFetcherFactory)
		fetcherFactory.Store(&fn)
	} else {
		fetcherFactory.Store(&factory)
	}
	return func() {
		fetcherFactory.Store(prev)
	}
}

// hookFetcherContext injects the controlled utils.fetch implementation for an
// instance execution in ingress, egress, reply, or report. When DisableFetch
// is true, utils.fetch is disabled completely (nil fetcher). Otherwise, only
// plugin.Meta.AllowedHosts + plugin.ConfigURLHosts(instance.Config) are
// permitted (an empty list denies every fetch call).
func hookFetcherContext(ctx context.Context, plugin *jsplugin.LoadedPlugin, instance *request_plugin_setting.Instance) context.Context {
	if instance == nil || instance.DisableFetch {
		return jsplugin.WithFetcher(ctx, nil)
	}
	var hosts []string
	if plugin != nil {
		hosts = append(slices.Clone(plugin.Meta.AllowedHosts), plugin.ConfigURLHosts(instance.Config)...)
	}
	if factory := fetcherFactory.Load(); factory != nil && *factory != nil {
		return jsplugin.WithFetcher(ctx, (*factory)(hosts))
	}
	return jsplugin.WithFetcher(ctx, defaultFetcherFactory(hosts))
}

// unavailableLogged tracks when an unavailable instance was last logged so
// repeated requests do not flood system logs.
var unavailableLogged sync.Map

func logUnavailable(instance *request_plugin_setting.Instance, loadErr string) {
	now := time.Now()
	if last, ok := unavailableLogged.Load(instance.ID); ok && now.Sub(last.(time.Time)) < time.Minute {
		return
	}
	unavailableLogged.Store(instance.ID, now)
	common.SysError(fmt.Sprintf("request plugin instance %s (%s) is unavailable, its requests fail: plugin not loaded: %s", instance.ID, instance.Plugin, loadErr))
}

var mediaPlaceholder = regexp.MustCompile(`\[media:\d+\]`)

// validReasoningEfforts enumerates the canonical reasoning.set effort levels.
var validReasoningEfforts = map[string]bool{
	"none":    true,
	"minimal": true,
	"low":     true,
	"medium":  true,
	"high":    true,
	"xhigh":   true,
	"max":     true,
}

func normalizeReasoningEffort(raw string) (string, bool) {
	effort := strings.ToLower(strings.TrimSpace(raw))
	return effort, validReasoningEfforts[effort]
}

// Plan is the execution plan snapshotted once when a request begins: enabled
// instances in option order and the loaded plugins they refer to. Every stage
// and retry of the request reuses this snapshot so settings changes only affect
// new requests. A Plan is used sequentially within one request.
type Plan struct {
	instances []request_plugin_setting.Instance
	// plugins maps plugin key to its loaded plugin, or nil when unavailable.
	plugins map[string]*jsplugin.LoadedPlugin
	// ingressRan holds the instance IDs that ran at request ingress.
	ingressRan map[string]bool
	// reports is set when any planned instance's plugin exports report.
	reports  bool
	response *responseCapture
	// replies is set when any planned instance's plugin exports reply.
	replies bool
	// unavailable maps enabled active plugin keys that failed to load to their
	// load errors; their instances fail closed.
	unavailable map[string]string
	// media caches extracted attachment text and enforces the per-request text budget.
	media requestMedia
	// scopes holds, by instance id, both the confirmed PluginScope and the
	// plugin's current declared Meta.Scope; all must cover a request for the
	// instance to execute.
	scopes map[string][]*request_plugin_setting.Scope
}

// NewPlan builds the execution plan for a new request, or returns nil when no
// enabled instance targets a loaded or unavailable request-processing plugin.
func NewPlan() *Plan {
	return newPlanOf(request_plugin_setting.GetInstances())
}

// unloadedPlugins stores enabled active plugins that failed to compile/load
// during the most recent plugin sync.
var unloadedPlugins atomic.Pointer[map[string]string]

// SetUnloadedPlugins publishes the enabled, active plugins that could not be
// loaded along with their load errors so requests fail closed.
func SetUnloadedPlugins(plugins map[string]string) {
	cloned := maps.Clone(plugins)
	unloadedPlugins.Store(&cloned)
}

func unavailablePlugin(key string) (string, bool) {
	unloaded := unloadedPlugins.Load()
	if unloaded == nil {
		return "", false
	}
	loadErr, ok := (*unloaded)[key]
	if !ok {
		return "", false
	}
	if loaded, _ := jsplugin.DefaultRegistry.GetIgnoringMasterSwitch(key); loaded != nil {
		return "", false
	}
	return loadErr, true
}

func newPlanOf(instances []request_plugin_setting.Instance) *Plan {
	var plan *Plan
	var plugins map[string]*jsplugin.LoadedPlugin
	for _, instance := range instances {
		if !instance.Enabled {
			continue
		}
		if plugins == nil {
			plugins = map[string]*jsplugin.LoadedPlugin{}
		}
		plugin, seen := plugins[instance.Plugin]
		if !seen {
			if plugin, _ = jsplugin.DefaultRegistry.GetIgnoringMasterSwitch(instance.Plugin); plugin != nil && !plugin.Meta.HasTransformPart() {
				plugin = nil
			}
			plugins[instance.Plugin] = plugin
		}
		loadErr, unavailable := "", false
		if plugin == nil {
			if loadErr, unavailable = unavailablePlugin(instance.Plugin); !unavailable {
				continue
			}
		}
		var scopes []*request_plugin_setting.Scope
		if instance.PluginScope != nil {
			scopes = []*request_plugin_setting.Scope{instance.PluginScope}
			if plugin != nil {
				declared := plugin.Meta.Scope
				if declared == nil {
					continue
				}
				scopes = append(scopes, &request_plugin_setting.Scope{
					Models:       declared.Models,
					ChannelTypes: declared.ChannelTypes,
				})
			}
		}
		if plan == nil {
			plan = &Plan{
				plugins:     plugins,
				ingressRan:  map[string]bool{},
				unavailable: map[string]string{},
				scopes:      map[string][]*request_plugin_setting.Scope{},
			}
		}
		plan.instances = append(plan.instances, instance)
		if scopes != nil {
			plan.scopes[instance.ID] = scopes
		}
		if unavailable {
			plan.unavailable[instance.Plugin] = loadErr
			continue
		}
		plan.reports = plan.reports || slices.Contains(plugin.TransformHooks(), jsplugin.ReportHook)
		plan.replies = plan.replies || slices.Contains(plugin.TransformHooks(), jsplugin.ReplyHook)
	}
	return plan
}

// baseModelName strips trailing @... model modifiers (e.g. "gpt-4o@effort:high" -> "gpt-4o").
// Model names starting with "@" are returned unchanged.
func baseModelName(model string) string {
	if idx := strings.IndexByte(model, '@'); idx > 0 {
		return model[:idx]
	}
	return model
}

// scope resolves the ordered, deduplicated list of instances that run at stage:
//  1. Enabled Global == true or matching PluginScope (both confirmed and current
//     plugin.Meta.Scope cover model/baseModel and channelType), in option order.
//  2. Enabled Groups matching group, in option order.
//  3. Enabled channel-bound instances in bound order.
//
// Unavailable plugins remain in scope at ingress/outbound/egress so they fail
// closed before reaching an upstream provider.
func (p *Plan) scope(stage, group, model string, channelType int, bound []string) []*request_plugin_setting.Instance {
	if p == nil {
		return nil
	}
	base := baseModelName(model)
	var scoped []*request_plugin_setting.Instance
	seenIDs := make(map[string]bool)
	add := func(instance *request_plugin_setting.Instance) {
		if seenIDs[instance.ID] {
			return
		}
		if plugin := p.plugins[instance.Plugin]; plugin == nil {
			if stage != StageIngress && stage != StageOutbound && stage != StageEgress {
				return
			}
		} else if !slices.Contains(plugin.TransformHooks(), stage) {
			return
		}
		if instance.PluginScope == nil && len(instance.Models) > 0 && !slices.Contains(instance.Models, base) && !slices.Contains(instance.Models, model) {
			return
		}
		seenIDs[instance.ID] = true
		scoped = append(scoped, instance)
	}

	// 1. Global and PluginScope instances in option order.
	for i := range p.instances {
		instance := &p.instances[i]
		if instance.PluginScope != nil {
			held := true
			for _, sc := range p.scopes[instance.ID] {
				if !sc.Covers(model, base, channelType) {
					held = false
					break
				}
			}
			if held {
				add(instance)
			}
			continue
		}
		if instance.Global {
			add(instance)
		}
	}

	// 2. Group instances in option order.
	if group != "" {
		for i := range p.instances {
			if p.instances[i].PluginScope == nil && slices.Contains(p.instances[i].Groups, group) {
				add(&p.instances[i])
			}
		}
	}

	// 3. Channel-bound instances in channel setting order.
	for _, id := range bound {
		for i := range p.instances {
			if p.instances[i].ID == id && p.instances[i].PluginScope == nil {
				add(&p.instances[i])
				break
			}
		}
	}
	return scoped
}

func (call Call) channelType() int {
	if call.Channel == nil {
		return 0
	}
	return call.Channel.Type
}

// Call carries inputs for one stage execution.
type Call struct {
	Stage string
	// Late runs the ingress hooks of an attempt's instances that did not run at
	// request ingress (channel-bound, auto-group, or channelTypes-scoped) on the
	// attempt's upstream body.
	Late          bool
	Format        string
	Path          string
	Model         string
	UpstreamModel string
	Group         string
	Channel       *jsplugin.TransformChannel
	Bound         []string
	Attempt       int
	User          jsplugin.TransformUser
	Token         *jsplugin.TransformToken
	// Effort is the current reasoning effort at the request stage; a
	// reasoning.set without override leaves a non-empty Effort unchanged.
	Effort string
	// Body is the JSON body for this stage; nil means the host cannot provide a
	// modifiable/readable JSON body (e.g. passthrough outbound or non-JSON), so
	// loaded instances are recorded as unchecked and skipped.
	Body []byte
	// Headers are header.patch effects queued by earlier outbound instances in
	// the current channel attempt.
	Headers []requestpatch.Effect
	// BaseHeaders carries non-secret request headers (e.g. anthropic-beta)
	// already present before plugin header.patch effects run, used by the
	// billing guard to detect modifications to billing-sensitive header tokens.
	BaseHeaders http.Header
	// Summary is the request stage summary.
	Summary *jsplugin.TransformSummary
	// form is non-nil when Body is the JSON view of a multipart/form-data body.
	form *formBody
}

// Step is the audit record of one instance run plus an admin-only dry-run error
// detail that is never written to logs or returned to relay clients.
type Step struct {
	relaycommon.RequestPluginStep
	Detail string `json:"error,omitempty"`
}

// Rejection records an explicit plugin reject decision.
type Rejection struct {
	Instance string `json:"instance"`
	Code     string `json:"code"`
	Message  string `json:"message"`
}

// Failure records a non-optional plugin execution failure.
type Failure struct {
	Instance string `json:"instance"`
	Class    string `json:"-"`
	Detail   string `json:"error"`
	tooLarge bool
}

// Outcome holds the committed result of running all scoped instances at one stage.
type Outcome struct {
	Body      []byte
	Headers   []requestpatch.Effect
	Reasoning *requestpatch.Effect
	Steps     []Step
	Record    []relaycommon.RequestPluginRecord
	Rejected  *Rejection
	Failed    *Failure
}

// Run executes call.Stage across all instances in scope, stopping at the first
// rejection or non-optional failure.
func (p *Plan) Run(ctx context.Context, call Call) Outcome {
	outcome := Outcome{Body: call.Body, Headers: call.Headers}
	for _, instance := range p.scope(call.Stage, call.Group, call.Model, call.channelType(), call.Bound) {
		if call.Stage == StageIngress {
			if call.Late && p.ingressRan[instance.ID] {
				continue
			}
			if !call.Late {
				p.ingressRan[instance.ID] = true
			}
		}
		plugin := p.plugins[instance.Plugin]
		if plugin == nil {
			// Fail closed when an enabled active plugin failed to load.
			loadErr := p.unavailable[instance.Plugin]
			logUnavailable(instance, loadErr)
			outcome.Steps = append(outcome.Steps, Step{
				RequestPluginStep: relaycommon.RequestPluginStep{
					Instance: instance.ID,
					Name:     instance.Name,
					Plugin:   instance.Plugin,
					Stage:    call.Stage,
					Action:   "fail",
					Error:    errorUnavailable,
				},
				Detail: errorUnavailable + ": " + loadErr,
			})
			outcome.Record = append(outcome.Record, relaycommon.RequestPluginRecord{
				Plugin:   instance.Plugin,
				Name:     map[string]string{"en": instance.Plugin},
				Stage:    call.Stage,
				Rejected: &relaycommon.RequestPluginRejected{Code: string(types.ErrorCodeRequestPluginFailed)},
			})
			outcome.Failed = &Failure{
				Instance: instance.ID,
				Class:    errorUnavailable,
				Detail:   errorUnavailable + ": " + loadErr,
			}
			return outcome
		}

		step := Step{
			RequestPluginStep: relaycommon.RequestPluginStep{
				Instance: instance.ID,
				Name:     instance.Name,
				Plugin:   instance.Plugin,
				Version:  plugin.Meta.Version,
				Stage:    call.Stage,
			},
		}
		entry := relaycommon.RequestPluginRecord{
			Plugin: instance.Plugin,
			Name:   pluginName(plugin.Meta),
			Stage:  call.Stage,
		}

		if outcome.Body == nil {
			step.Action = "unchecked"
			entry.Unchecked = true
			outcome.Steps = append(outcome.Steps, step)
			outcome.Record = append(outcome.Record, entry)
			continue
		}

		started := time.Now()
		next, class, err := p.runInstance(ctx, call, instance, plugin, outcome.Body, outcome.Headers)
		step.DurationMS = time.Since(started).Milliseconds()
		for _, finding := range next.findings {
			step.Findings = append(step.Findings, relaycommon.RequestPluginFinding{
				Rule:     finding.Rule,
				Category: finding.Category,
				Count:    finding.Count,
			})
		}
		if err != nil {
			step.Action = "fail"
			step.Error = class
			step.Detail = class + ": " + err.Error()
			var transformErr *jsplugin.TransformError
			if errors.As(err, &transformErr) && transformErr.Thrown != "" {
				step.Detail += ": " + transformErr.Thrown
			}
			outcome.Steps = append(outcome.Steps, step)
			if !plugin.Meta.Optional {
				entry.Rejected = &relaycommon.RequestPluginRejected{Code: string(types.ErrorCodeRequestPluginFailed)}
				outcome.Record = append(outcome.Record, entry)
				outcome.Failed = &Failure{
					Instance: instance.ID,
					Class:    class,
					Detail:   step.Detail,
					tooLarge: errors.Is(err, common.ErrRequestBodyTooLarge),
				}
				return outcome
			}
			continue
		}

		next.record.Plugin = entry.Plugin
		next.record.Name = entry.Name
		next.record.Stage = entry.Stage
		if next.reject != nil {
			step.Action = "reject"
			step.RuleID = next.reject.RuleID
			outcome.Steps = append(outcome.Steps, step)
			next.record.Rejected = &relaycommon.RequestPluginRejected{Code: next.reject.Code}
			outcome.Record = append(outcome.Record, next.record)
			outcome.Rejected = &Rejection{
				Instance: instance.ID,
				Code:     next.reject.Code,
				Message:  next.reject.Message,
			}
			return outcome
		}

		step.Action = "continue"
		step.Effects = next.effects
		step.Changes = cloneChanges(next.record.Changes)
		step.MoreChanges = next.record.MoreChanges
		step.Headers = cloneHeaderChange(next.record.Headers)
		outcome.Steps = append(outcome.Steps, step)
		if recorded(next.record) {
			outcome.Record = append(outcome.Record, next.record)
		}
		outcome.Body = next.body
		outcome.Headers = append(outcome.Headers, next.headers...)
		if next.reasoning != nil {
			outcome.Reasoning = next.reasoning
		}
	}
	return outcome
}

type instanceChange struct {
	body      []byte
	headers   []requestpatch.Effect
	reasoning *requestpatch.Effect
	effects   int
	findings  []jsplugin.TransformFinding
	reject    *jsplugin.TransformResult
	record    relaycommon.RequestPluginRecord
}

func (p *Plan) runInstance(
	ctx context.Context,
	call Call,
	instance *request_plugin_setting.Instance,
	plugin *jsplugin.LoadedPlugin,
	body []byte,
	headers []requestpatch.Effect,
) (instanceChange, string, error) {
	view, media := body, []inlineMedia(nil)
	if call.form == nil {
		view, media = scanMedia(body)
	}
	request := jsplugin.TransformRequest{
		Body:    view,
		Summary: call.Summary,
		Form:    call.form != nil,
	}
	if call.Stage == StageOutbound || call.Stage == StageEgress {
		request.Headers = queuedHeaders(headers)
	}
	for index, item := range media {
		entry := jsplugin.TransformMedia{
			Index:    index,
			Path:     item.path,
			MimeType: item.mime,
			Bytes:    item.size(),
		}
		if call.Stage == StageOutbound {
			entry.Width, entry.Height = item.dimensions()
		}
		request.Media = append(request.Media, entry)
	}

	hookCtx := ctx
	if call.Stage == StageIngress || call.Stage == StageEgress {
		hookCtx = hookFetcherContext(ctx, plugin, instance)
	}
	attachments := newCallMedia(&p.media, view, media, call.form)

	result, err := plugin.CallTransform(hookCtx, jsplugin.TransformContext{
		Stage:         call.Stage,
		Format:        call.Format,
		Path:          call.Path,
		Model:         call.Model,
		UpstreamModel: call.UpstreamModel,
		Group:         call.Group,
		Channel:       call.Channel,
		Attempt:       call.Attempt,
		User:          call.User,
		Token:         call.Token,
		Instance:      jsplugin.TransformInstance{ID: instance.ID, Name: instance.Name},
		Config:        instance.Config,
		Media:         attachments,
	}, request)
	if err != nil {
		class := jsplugin.TransformErrorFailed
		var transformErr *jsplugin.TransformError
		if errors.As(err, &transformErr) {
			class = transformErr.Class
		}
		return instanceChange{}, class, err
	}

	next := instanceChange{body: body, findings: result.Findings}
	for _, finding := range result.Findings {
		next.record.Findings = append(next.record.Findings, relaycommon.RequestPluginFinding{
			Rule:     finding.Rule,
			Category: finding.Category,
			Count:    finding.Count,
		})
	}
	next.record.Attachments, next.record.MoreAttachments = attachments.record()
	if len(result.Notice) > 0 {
		next.record.Notice = maps.Clone(result.Notice)
	}
	if result.Action == "reject" {
		next.reject = &result
		return next, "", nil
	}
	if len(result.Effects) == 0 {
		return next, "", nil
	}

	effects, err := requestpatch.DecodeTransformEffects(result.Effects, stageEffects[call.Stage]...)
	if err == nil && call.form != nil {
		err = checkFormEffects(effects)
	}
	if err != nil {
		return instanceChange{}, errorInvalidEffect, err
	}
	if len(effects) == 0 {
		return next, "", nil
	}
	next.effects = len(effects)

	var mediaOps []requestpatch.Operation
	var rewritten []int
	patches := make([]requestpatch.Effect, 0, len(effects))
	refused := false
	for index := 0; index < len(effects); index++ {
		effect := effects[index]
		switch effect.Type {
		case requestpatch.EffectReasoningSet:
			effort, valid := normalizeReasoningEffort(effect.Effort)
			if !valid {
				return instanceChange{}, errorInvalidEffect, fmt.Errorf("effects[%d].effort is not a reasoning effort", index)
			}
			if call.Effort == "" || effect.Override {
				eff := effects[index]
				eff.Effort = effort
				next.reasoning = &eff
				next.record.ReasoningEffort = effort
			}
		case requestpatch.EffectMediaReencode:
			end := index
			for end < len(effects) {
				candidate := effects[end]
				if candidate.Type != requestpatch.EffectMediaReencode || candidate.Media < 0 || candidate.Media >= len(media) {
					break
				}
				end++
			}
			if end == index {
				return instanceChange{}, errorInvalidEffect, fmt.Errorf("effects[%d].media %d does not exist", index, effect.Media)
			}
			for offset, res := range processImageEncoders().reencode(ctx, media, effects[index:end]) {
				if res.err != nil {
					return instanceChange{}, errorMedia, fmt.Errorf("effects[%d]: %w", index+offset, res.err)
				}
				mediaOps = append(mediaOps, res.ops...)
				if res.change != nil {
					res.change.Index = effects[index+offset].Media
					next.record.Media = append(next.record.Media, *res.change)
				}
			}
			index = end - 1
		case requestpatch.EffectMediaText:
			if !attachments.exists(effect.Media) {
				return instanceChange{}, errorInvalidEffect, fmt.Errorf("effects[%d].media %d does not exist", index, effect.Media)
			}
			if effect.Media >= len(media) || !rewritable(media[effect.Media]) || attachments.readInPart(mediaRef(effect.Media)) {
				attachments.markNotRewritable(mediaRef(effect.Media))
				refused = true
				continue
			}
			ops, err := mediaTextOps(media[effect.Media], effect.Text)
			if err != nil {
				return instanceChange{}, errorInvalidEffect, fmt.Errorf("effects[%d]: %w", index, err)
			}
			mediaOps = append(mediaOps, ops...)
			rewritten = append(rewritten, effect.Media)
		case requestpatch.EffectJSONPatch:
			for _, op := range effect.Ops {
				if (op.Op == "add" || op.Op == "replace" || op.Op == "test") && mediaPlaceholder.Match(op.Value) {
					return instanceChange{}, errorInvalidEffect, fmt.Errorf("effects[%d]: a json.patch value must not contain a media placeholder", index)
				}
			}
			patches = append(patches, effect)
		case requestpatch.EffectHeaderPatch:
			patches = append(patches, effect)
			next.headers = append(next.headers, effect)
		}
	}
	if refused {
		next.record.Attachments, next.record.MoreAttachments = attachments.record()
	}
	// Media effects apply first because they address inline media at the
	// pointers the plugin observed before user json.patch ops shift paths.
	if len(mediaOps) > 0 {
		patches = append([]requestpatch.Effect{{Type: requestpatch.EffectJSONPatch, Ops: mediaOps}}, patches...)
	}
	if len(patches) == 0 {
		return next, "", nil
	}

	baseHeader := http.Header{}
	if call.BaseHeaders != nil {
		baseHeader = call.BaseHeaders.Clone()
	}
	if len(headers) > 0 {
		if _, materialized, hdrErr := requestpatch.Apply(nil, baseHeader, headers, nil); hdrErr == nil {
			baseHeader = materialized
		}
	}
	if speed := gjson.GetBytes(body, "speed"); speed.Type == gjson.String && strings.EqualFold(strings.TrimSpace(speed.String()), "fast") {
		baseHeader.Set("Anthropic-Beta", relaycommon.EnsureFastModeBetaHeader(baseHeader.Values("Anthropic-Beta")...))
	}
	beforeBeta := strings.Join(baseHeader.Values("Anthropic-Beta"), ",")

	// Always apply patches against the ORIGINAL body (real base64 media bytes),
	// never the placeholder view passed into JS.
	var nextHeader http.Header
	if next.body, nextHeader, err = requestpatch.Apply(body, baseHeader, patches, relaycommon.IsRequestPluginProtectedHeader); err != nil {
		return instanceChange{}, errorInvalidEffect, err
	}
	if call.form != nil {
		if err = call.form.check(body, next.body); err != nil {
			return instanceChange{}, errorInvalidEffect, err
		}
	}
	if call.Stage == StageIngress {
		guarded := []string{"model", "stream"}
		if call.Format == string(types.RelayFormatMjProxy) {
			guarded = append(guarded, "action", "customId", "content")
		}
		for _, field := range guarded {
			if gjson.GetBytes(body, field).Raw != gjson.GetBytes(next.body, field).Raw {
				return instanceChange{}, errorGuard, fmt.Errorf("ingress effects must not change %s", field)
			}
		}
	}
	if call.Stage == StageOutbound || call.Late {
		if err = relaycommon.SameBillingFields(body, next.body); err != nil {
			return instanceChange{}, errorGuard, err
		}
		if len(next.headers) > 0 {
			afterBeta := strings.Join(nextHeader.Values("Anthropic-Beta"), ",")
			if err = relaycommon.SameFastModeBetaTokens(beforeBeta, afterBeta); err != nil {
				return instanceChange{}, errorGuard, err
			}
		}
	}
	next.record.Changes, next.record.MoreChanges = describeChanges(effects, body, next.body)
	next.record.Headers = describeHeaders(next.headers)
	if len(rewritten) > 0 {
		for _, index := range rewritten {
			attachments.markRewritten(mediaRef(index))
		}
		next.record.Attachments, next.record.MoreAttachments = attachments.record()
	}
	return next, "", nil
}

// queuedHeaders materializes header.patch effects queued by earlier outbound
// plugins in the current attempt.
func queuedHeaders(effects []requestpatch.Effect) map[string]string {
	headers := map[string]string{}
	if len(effects) == 0 {
		return headers
	}
	_, header, err := requestpatch.Apply(nil, nil, effects, nil)
	if err != nil {
		return headers
	}
	for name := range header {
		headers[name] = header.Get(name)
	}
	return headers
}
