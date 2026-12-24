package common

import (
	"strings"

	"github.com/QuantumNous/new-api/constant"
	"github.com/tidwall/gjson"
)

// SetReasoningEffortFromRequest records explicit reasoning and speed/service-tier
// metadata from the final outbound upstream JSON, after conversion, defaults,
// and overrides (and in passthrough mode). It never modifies the body or infers
// an effort level from a token budget, model name, persistent flag, or provider default.
func SetReasoningEffortFromRequest(info *RelayInfo, body []byte) {
	if info == nil {
		return
	}
	info.ReasoningEffort = ""
	info.ReasoningPersistent = false
	info.ReasoningPersistentDeadline = ""
	info.ReasoningMode = ""
	info.ReasoningSummary = ""
	info.RequestedServiceTier = ""
	info.RequestedSpeed = ""
	if !gjson.ValidBytes(body) {
		return
	}

	// Extract Persistent metadata (never rewrites ReasoningEffort to "disabled")
	persistent := gjson.GetBytes(body, "reasoning.experimental.persistent")
	if persistent.Exists() && persistent.Type != gjson.Null && persistent.Type != gjson.False {
		info.ReasoningPersistent = true
		if deadline := gjson.GetBytes(body, "reasoning.experimental.persistent.deadline"); deadline.Type == gjson.String {
			info.ReasoningPersistentDeadline = strings.TrimSpace(deadline.String())
		}
	}

	if mode := gjson.GetBytes(body, "reasoning.mode"); mode.Type == gjson.String {
		info.ReasoningMode = strings.TrimSpace(mode.String())
	}
	if summary := gjson.GetBytes(body, "reasoning.summary"); summary.Type == gjson.String && strings.TrimSpace(summary.String()) != "" {
		info.ReasoningSummary = strings.TrimSpace(summary.String())
	} else if genSummary := gjson.GetBytes(body, "reasoning.generate_summary"); genSummary.Type == gjson.String && strings.TrimSpace(genSummary.String()) != "" {
		info.ReasoningSummary = strings.TrimSpace(genSummary.String())
	}

	if tier := gjson.GetBytes(body, "service_tier"); tier.Type == gjson.String {
		info.RequestedServiceTier = strings.TrimSpace(tier.String())
	}
	if speed := gjson.GetBytes(body, "speed"); speed.Type == gjson.String {
		info.RequestedSpeed = strings.TrimSpace(speed.String())
	}

	paths := []string{"reasoning_effort", "reasoning.effort", "output_config.effort"}
	if info.ChannelMeta != nil && info.ChannelType == constant.ChannelTypeOpenRouter {
		paths[0], paths[1] = paths[1], paths[0]
	}
	for _, config := range []string{"generationConfig", "generation_config"} {
		for _, thinking := range []string{"thinkingConfig", "thinking_config"} {
			for _, level := range []string{"thinking_level", "thinkingLevel"} {
				paths = append(paths, config+"."+thinking+"."+level)
			}
		}
	}
	for _, path := range paths {
		value := gjson.GetBytes(body, path)
		if value.Type == gjson.String && strings.TrimSpace(value.String()) != "" {
			info.ReasoningEffort = value.String()
			return
		}
	}
}
