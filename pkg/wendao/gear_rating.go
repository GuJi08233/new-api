package wendao

import (
	"math"
	"slices"

	"github.com/QuantumNous/new-api/pkg/doufa"
)

// GearRating 是法器页面上的体检结果。它完全由当前穿戴的法器即时推导，
// 不写回 Hero，因此不会改变存档格式、资源或任何战斗结算。
type GearRating struct {
	Score          int               `json:"score"`
	Grade          string            `json:"grade"`
	EquippedSlots  int               `json:"equipped_slots"`
	BestSetPieces  int               `json:"best_set_pieces"`
	AffixCoverage  int               `json:"affix_coverage"`
	Recommendation string            `json:"recommendation"`
	Builds         []GearBuildRating `json:"builds"`
}

// GearBuildRating 是一张主流法器构筑对照卡。FitPct 始终在 0..100 之间。
type GearBuildRating struct {
	Key    string `json:"key"`
	FitPct int    `json:"fit_pct"`
}

const (
	GearBuildBurst = "burst"
	GearBuildWard  = "ward"
	GearBuildFlow  = "flow"
)

// GearRatingView 返回当前穿戴法器的派生体检结果。
func (h *Hero) GearRatingView() GearRating {
	return gearRatingOf(h)
}

// GearRating 返回当前穿戴法器的派生体检结果，保留与其他 Hero 派生视图一致的
// 短方法名，便于控制器和测试直接调用。
func (h *Hero) GearRating() GearRating {
	return h.GearRatingView()
}

func gearRatingOf(h *Hero) GearRating {
	view := GearRating{
		Grade:          "C",
		Recommendation: "equip_empty_slot",
		Builds: []GearBuildRating{
			{Key: GearBuildBurst},
			{Key: GearBuildWard},
			{Key: GearBuildFlow},
		},
	}
	if h == nil {
		return view
	}

	// 评分的三项基础分分别来自品质、注灵和词条覆盖。四个槽位以完整
	// 构筑为分母，套装共鸣再提供最多 10 分。
	var qualitySum, enhanceSum int
	var affixHave, affixWant int
	var elementCounts [Elements]int
	var equipped []*Gear
	for _, slot := range EquipSlots {
		id := h.Equipped[slot]
		if id <= 0 {
			continue
		}
		_, gear := h.gearByID(id)
		if gear == nil || gear.Slot != slot {
			continue
		}
		equipped = append(equipped, gear)
		view.EquippedSlots++
		q := min(max(gear.Quality, 0), EquipQualities-1)
		e := min(max(gear.Enhance, 0), MaxGearEnhance)
		qualitySum += q
		enhanceSum += e
		if gear.Element >= 0 && gear.Element < Elements {
			elementCounts[gear.Element]++
		}
	}
	view.BestSetPieces = 0
	for _, count := range elementCounts {
		view.BestSetPieces = max(view.BestSetPieces, count)
	}

	// Invalid or legacy affix entries are excluded from both sides of the ratio.
	for _, gear := range equipped {
		q := min(max(gear.Quality, 0), EquipQualities-1)
		affixWant += affixCountByQual[q]
		affixHave += min(gearValidAffixCount(gear), affixCountByQual[q])
	}
	if affixWant > 0 {
		view.AffixCoverage = min(100, (affixHave*100+affixWant/2)/affixWant)
	}

	qualityPct := qualitySum * 100 / (len(EquipSlots) * (EquipQualities - 1))
	enhancePct := enhanceSum * 100 / (len(EquipSlots) * MaxGearEnhance)
	setPoints := 0
	switch {
	case view.BestSetPieces >= 4:
		setPoints = 10
	case view.BestSetPieces == 3:
		setPoints = 7
	case view.BestSetPieces == 2:
		setPoints = 5
	}
	view.Score = min(100, (qualityPct*45+enhancePct*25+view.AffixCoverage*20)/100+setPoints)
	view.Grade = gearRatingGrade(view.Score)
	view.Recommendation = gearRatingRecommendation(view)
	view.Builds = gearBuildRatings(h)
	return view
}

func gearValidAffixCount(g *Gear) int {
	if g == nil {
		return 0
	}
	count := 0
	for _, spec := range gearAffixPool {
		if g.hasRolledAffix(spec) {
			count++
		}
	}
	return count
}

func gearRatingGrade(score int) string {
	switch {
	case score >= 90:
		return "S"
	case score >= 75:
		return "A"
	case score >= 50:
		return "B"
	default:
		return "C"
	}
}

func gearRatingRecommendation(view GearRating) string {
	if view.EquippedSlots == 0 {
		return "equip_empty_slot"
	}
	if view.BestSetPieces < 2 {
		return "complete_2pc_set"
	}
	if view.BestSetPieces < 4 {
		return "complete_4pc_set"
	}
	if view.Score >= 100 && view.AffixCoverage >= 100 {
		return "all_optimal"
	}
	return "upgrade_lowest_slot"
}

type gearBuildWeights struct {
	key    string
	weight map[string]int
	target map[string]int
}

var gearBuildWeightRules = []gearBuildWeights{
	{key: GearBuildBurst,
		weight: map[string]int{"damage": 5, "speed": 2, "haste": 2, "pierce": 3, "reach": 1},
		target: map[string]int{"damage": 80, "speed": 24, "haste": 20, "pierce": 2, "reach": 40}},
	{key: GearBuildWard,
		weight: map[string]int{"vigor": 5, "ward": 4, "regen": 2, "dodge": 2},
		target: map[string]int{"vigor": 300, "ward": 2, "regen": 100, "dodge": 20}},
	{key: GearBuildFlow,
		weight: map[string]int{"regen": 4, "focus": 4, "haste": 2, "speed": 2},
		target: map[string]int{"regen": 100, "focus": 32, "haste": 20, "speed": 24}},
}

func gearBuildRatings(h *Hero) []GearBuildRating {
	if len(gearBuildWeightRules) == 0 {
		return nil
	}
	summary, _ := h.previewEquipment()
	mods := summary.TotalMods
	// EquipSummary already includes the active two/four-piece effects.
	result := make([]GearBuildRating, 0, len(gearBuildWeightRules))
	for _, rule := range gearBuildWeightRules {
		got, possible := 0, 0
		for stat, weight := range rule.weight {
			target := rule.target[stat]
			got += min(max(gearModValue(mods, stat), 0), target) * weight
			possible += target * weight
		}
		fit := 0
		if possible > 0 {
			fit = min(100, (got*100+possible/2)/possible)
		}
		result = append(result, GearBuildRating{Key: rule.key, FitPct: fit})
	}
	return result
}

func gearModValue(mods doufa.Mods, stat string) int {
	switch stat {
	case "damage":
		return mods.Damage
	case "vigor":
		return mods.Vigor
	case "speed":
		return mods.Speed
	case "haste":
		return mods.Haste
	case "regen":
		return mods.Regen
	case "dodge":
		return mods.Dodge
	case "focus":
		return mods.Focus
	case "reach":
		return mods.Reach
	case "pierce":
		return mods.Pierce
	case "ward":
		return mods.Ward
	default:
		return 0
	}
}

// previewEquipment 只把已装备部位交给评分器，并隔离返回的词条切片。
// 每个部位为强化乘法、最高 30 倍评分和套装固定分预留空间，正常词条不变。
func (h *Hero) previewEquipment() (EquipSummary, [Elements]int) {
	if h == nil {
		return h.equipSummary()
	}
	preview := Hero{Equipped: h.Equipped}
	for _, slot := range EquipSlots {
		id := h.Equipped[slot]
		if id <= 0 {
			continue
		}
		_, g := h.gearByID(id)
		if g == nil || g.Slot != slot {
			continue
		}
		gear := *g
		gear.Affixes = slices.Clone(g.Affixes)
		limit := math.MaxInt / len(EquipSlots) / (len(gear.Affixes) + 1) / (100 + MaxGearEnhance*EnhancePctPerLevel) / 2
		gear.Base.Val = min(gear.Base.Val, limit)
		for i := range gear.Affixes {
			gear.Affixes[i].Val = min(gear.Affixes[i].Val, limit)
		}
		preview.GearBag = append(preview.GearBag, &gear)
	}
	return preview.equipSummary()
}
