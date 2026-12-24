package billing_setting

import (
	"fmt"
	"math"
	"strings"
	"sync/atomic"

	"github.com/QuantumNous/new-api/common"
)

const (
	MaxSpeedTierRatio = 1000.0
)

type speedTierRatioIndex struct {
	entries map[string]float64
}

var currentSpeedTierRatioIndex atomic.Pointer[speedTierRatioIndex]

func normalizeSpeedTierKey(key string) string {
	return strings.ToLower(strings.TrimSpace(key))
}

func isValidSpeedTierRatioValue(ratio float64) bool {
	return !math.IsNaN(ratio) && !math.IsInf(ratio, 0) && ratio > 0 && ratio <= MaxSpeedTierRatio
}

// RebuildSpeedTierRatioIndex refreshes the lock-free lookup table from billingSetting.SpeedTierRatio.
func RebuildSpeedTierRatioIndex() {
	entries := make(map[string]float64, len(billingSetting.SpeedTierRatio))
	for rawKey, ratio := range billingSetting.SpeedTierRatio {
		key := normalizeSpeedTierKey(rawKey)
		if key == "" || !isValidSpeedTierRatioValue(ratio) {
			continue
		}
		entries[key] = ratio
	}
	currentSpeedTierRatioIndex.Store(&speedTierRatioIndex{entries: entries})
}

// ValidateSpeedTierRatioMapJSONString validates a JSON map of speed-tier multipliers.
func ValidateSpeedTierRatioMapJSONString(raw string) error {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" || trimmed == "{}" {
		return nil
	}
	var parsed map[string]float64
	if err := common.UnmarshalJsonStr(trimmed, &parsed); err != nil {
		return fmt.Errorf("invalid speed_tier_ratio JSON: %w", err)
	}
	for rawKey, ratio := range parsed {
		key := normalizeSpeedTierKey(rawKey)
		if key == "" {
			return fmt.Errorf("speed_tier_ratio key must not be empty")
		}
		if !isValidSpeedTierRatioValue(ratio) {
			return fmt.Errorf("speed_tier_ratio[%q] must be a finite number in (0, %.0f]", rawKey, MaxSpeedTierRatio)
		}
	}
	return nil
}

// ResolveSpeedTierRatio looks up a configured speed-tier multiplier in order of specificity:
//  1. "<provider>:<model>:<tier>"
//  2. "<provider>:<tier>"
//  3. "<tier>"
//
// Returns (1.0, "", false) when no multiplier is configured or effective tier is empty.
func ResolveSpeedTierRatio(provider, model, tier string) (ratio float64, matchedKey string, ok bool) {
	tier = normalizeSpeedTierKey(tier)
	if tier == "" {
		return 1.0, "", false
	}
	idx := currentSpeedTierRatioIndex.Load()
	if idx == nil || len(idx.entries) == 0 {
		return 1.0, "", false
	}
	provider = normalizeSpeedTierKey(provider)
	model = normalizeSpeedTierKey(model)
	candidates := make([]string, 0, 3)
	if provider != "" && model != "" {
		candidates = append(candidates, provider+":"+model+":"+tier)
	}
	if provider != "" {
		candidates = append(candidates, provider+":"+tier)
	}
	candidates = append(candidates, tier)
	for _, key := range candidates {
		if r, found := idx.entries[key]; found && isValidSpeedTierRatioValue(r) {
			return r, key, true
		}
	}
	return 1.0, "", false
}

// GetSpeedTierRatioCopy returns a copy of the configured speed-tier multipliers.
func GetSpeedTierRatioCopy() map[string]float64 {
	idx := currentSpeedTierRatioIndex.Load()
	if idx == nil || len(idx.entries) == 0 {
		return map[string]float64{}
	}
	out := make(map[string]float64, len(idx.entries))
	for k, v := range idx.entries {
		out[k] = v
	}
	return out
}

// SetSpeedTierRatioForTest replaces the in-memory speed-tier multipliers for tests
// and returns a cleanup function that restores the previous configuration.
func SetSpeedTierRatioForTest(ratios map[string]float64) func() {
	prev := billingSetting.SpeedTierRatio
	next := make(map[string]float64, len(ratios))
	for k, v := range ratios {
		next[k] = v
	}
	billingSetting.SpeedTierRatio = next
	RebuildSpeedTierRatioIndex()
	return func() {
		billingSetting.SpeedTierRatio = prev
		RebuildSpeedTierRatioIndex()
	}
}
