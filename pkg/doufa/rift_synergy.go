package doufa

// RiftSynergyEffects 是当前档的总效果。回血由过房结算，战斗回放只用开局快照里的 Mods。
type RiftSynergyEffects struct {
	Mods
	RoomHealPct int `json:"room_heal_pct,omitempty"`
}

type riftSynergyRule struct {
	Tag   string             `json:"tag"`
	Two   RiftSynergyEffects `json:"two"`
	Three RiftSynergyEffects `json:"three"`
}

// RiftSynergy 是本轮某一系的进度。NextNeed 是距离下一档还差几件，大成后为 0。
type RiftSynergy struct {
	Tag           string             `json:"tag"`
	Count         int                `json:"count"`
	Tier          int                `json:"tier"`
	NextNeed      int                `json:"next_need"`
	ActiveEffects RiftSynergyEffects `json:"active_effects"`
}

// ComputeRiftSynergies 按图鉴顺序计算，每种祝福只计一次，忽略未知 ID。三件档替换两件档。
func ComputeRiftSynergies(boons []string) []RiftSynergy {
	counts := make(map[string]int, len(content.Synergies))
	for _, b := range content.Blessings {
		if containsString(boons, b.Id) {
			counts[b.Tag]++
		}
	}
	out := make([]RiftSynergy, 0, len(content.Synergies))
	for _, rule := range content.Synergies {
		s := RiftSynergy{Tag: rule.Tag, Count: counts[rule.Tag]}
		switch {
		case s.Count >= 3:
			s.Tier, s.ActiveEffects = 2, rule.Three
		case s.Count == 2:
			s.Tier, s.NextNeed, s.ActiveEffects = 1, 1, rule.Two
		default:
			s.NextNeed = 2 - s.Count
		}
		out = append(out, s)
	}
	return out
}

// Synergies 只给新开的局启用羁绊。没有开关的存档和历史战报沿用原规则。
func (r *Run) Synergies() []RiftSynergy {
	if !r.UseSynergy {
		return []RiftSynergy{}
	}
	return ComputeRiftSynergies(r.Blessings)
}
