package wendao

import (
	"slices"

	"github.com/QuantumNous/new-api/pkg/doufa"
)

// 奇经八脉：主角在洞府经脉星盘上贯通的八条经脉，分通用四脉(任/督/冲/带，炼气至筑基解锁)与高阶专精四脉(阳跷/阴跷/阳维/阴维，
// 金丹至元婴解锁)。每条经脉 0..3 重，消耗宗门灵石与本命器魂(绝不涉及游戏币)；提供历练斗法属性、自然闭关提速、出战灵兽力道增幅
// 与器室锻造高品福缘，严格隔离于九幽秘境之外。随时可散功重修(100 灵石或 1 颗洗髓丹)并全额返还已投入的全部器魂。

const (
	MeridianRen      = "ren"      // 任脉 · 归元
	MeridianDu       = "du"       // 督脉 · 贯阳
	MeridianChong    = "chong"    // 冲脉 · 疾行
	MeridianDai      = "dai"      // 带脉 · 护心
	MeridianYangqiao = "yangqiao" // 阳跷 · 剑锋
	MeridianYinqiao  = "yinqiao"  // 阴跷 · 灵潮
	MeridianYangwei  = "yangwei"  // 阳维 · 镇岳
	MeridianYinwei   = "yinwei"   // 阴维 · 天悟

	// MaxMeridianLevel 是每条经脉的最高重数(0..3)。
	MaxMeridianLevel = 3
	// MeridianResetStone 是不使用洗髓丹时散功重修所需的灵石。
	MeridianResetStone = 100
)

// MeridianCost 是贯通某条经脉到指定重数所需的灵石与器魂。
type MeridianCost struct {
	Stone   int `json:"stone"`
	Essence int `json:"essence"`
}

// MeridianSpec 是一条奇经八脉的静态规则定义。LevelMods[i] 表示达到第 i+1 重时的累计斗法加成。
type MeridianSpec struct {
	Id           string                         `json:"id"`
	Tier         int                            `json:"tier"`
	MinRealm     int                            `json:"min_realm"`
	Costs        [MaxMeridianLevel]MeridianCost `json:"costs"`
	LevelMods    [MaxMeridianLevel]doufa.Mods   `json:"level_mods"`
	CultivatePct [MaxMeridianLevel]int          `json:"cultivate_pct,omitempty"`
	BeastPct     [MaxMeridianLevel]int          `json:"beast_pct,omitempty"`
	ForgeLuckPct [MaxMeridianLevel]int          `json:"forge_luck_pct,omitempty"`
}

// MeridianSpecs 是奇经八脉的完整定义，按星图顺序排列。
var MeridianSpecs = []MeridianSpec{
	{
		Id:       MeridianRen,
		Tier:     0,
		MinRealm: 0,
		Costs: [MaxMeridianLevel]MeridianCost{
			{Stone: 120, Essence: 15},
			{Stone: 260, Essence: 35},
			{Stone: 480, Essence: 65},
		},
		LevelMods: [MaxMeridianLevel]doufa.Mods{
			{Vigor: 12, Regen: 8},
			{Vigor: 24, Regen: 16},
			{Vigor: 36, Regen: 24},
		},
	},
	{
		Id:       MeridianDu,
		Tier:     0,
		MinRealm: 0,
		Costs: [MaxMeridianLevel]MeridianCost{
			{Stone: 120, Essence: 15},
			{Stone: 260, Essence: 35},
			{Stone: 480, Essence: 65},
		},
		LevelMods: [MaxMeridianLevel]doufa.Mods{
			{Damage: 6, Reach: 6},
			{Damage: 12, Reach: 12},
			{Damage: 18, Reach: 18},
		},
	},
	{
		Id:       MeridianChong,
		Tier:     0,
		MinRealm: 1,
		Costs: [MaxMeridianLevel]MeridianCost{
			{Stone: 180, Essence: 20},
			{Stone: 360, Essence: 45},
			{Stone: 640, Essence: 80},
		},
		LevelMods: [MaxMeridianLevel]doufa.Mods{
			{Speed: 5, Dodge: 6},
			{Speed: 10, Dodge: 12},
			{Speed: 15, Dodge: 18},
		},
	},
	{
		Id:       MeridianDai,
		Tier:     0,
		MinRealm: 1,
		Costs: [MaxMeridianLevel]MeridianCost{
			{Stone: 180, Essence: 20},
			{Stone: 360, Essence: 45},
			{Stone: 640, Essence: 80},
		},
		LevelMods: [MaxMeridianLevel]doufa.Mods{
			{Haste: 5},
			{Haste: 10, Ward: 1},
			{Haste: 15, Ward: 2},
		},
	},
	{
		Id:       MeridianYangqiao,
		Tier:     1,
		MinRealm: 2,
		Costs: [MaxMeridianLevel]MeridianCost{
			{Stone: 320, Essence: 40},
			{Stone: 620, Essence: 80},
			{Stone: 1050, Essence: 135},
		},
		LevelMods: [MaxMeridianLevel]doufa.Mods{
			{Damage: 5, Haste: 6},
			{Damage: 10, Haste: 12, Pierce: 1},
			{Damage: 15, Haste: 18, Pierce: 1},
		},
	},
	{
		Id:       MeridianYinqiao,
		Tier:     1,
		MinRealm: 2,
		Costs: [MaxMeridianLevel]MeridianCost{
			{Stone: 320, Essence: 40},
			{Stone: 620, Essence: 80},
			{Stone: 1050, Essence: 135},
		},
		LevelMods: [MaxMeridianLevel]doufa.Mods{
			{Focus: 7, Regen: 12},
			{Focus: 14, Regen: 24},
			{Focus: 21, Regen: 36},
		},
	},
	{
		Id:       MeridianYangwei,
		Tier:     1,
		MinRealm: 3,
		Costs: [MaxMeridianLevel]MeridianCost{
			{Stone: 480, Essence: 60},
			{Stone: 900, Essence: 115},
			{Stone: 1500, Essence: 190},
		},
		LevelMods: [MaxMeridianLevel]doufa.Mods{
			{Vigor: 20, Damage: 4},
			{Vigor: 40, Damage: 8},
			{Vigor: 60, Damage: 12},
		},
		BeastPct: [MaxMeridianLevel]int{15, 30, 45},
	},
	{
		Id:       MeridianYinwei,
		Tier:     1,
		MinRealm: 3,
		Costs: [MaxMeridianLevel]MeridianCost{
			{Stone: 480, Essence: 60},
			{Stone: 900, Essence: 115},
			{Stone: 1500, Essence: 190},
		},
		CultivatePct: [MaxMeridianLevel]int{10, 20, 30},
		ForgeLuckPct: [MaxMeridianLevel]int{4, 8, 12},
	},
}

// MeridianSummary 是主角奇经八脉的汇总状态，供 HeroView、StatSheet 与前端星图展示。
type MeridianSummary struct {
	Levels       map[string]int `json:"levels"`
	TotalLevels  int            `json:"total_levels"`
	MaxLevels    int            `json:"max_levels"`
	SpentEssence int            `json:"spent_essence"`
	Mods         doufa.Mods     `json:"mods"`
	CultivatePct int            `json:"cultivate_pct,omitempty"`
	BeastPct     int            `json:"beast_pct,omitempty"`
	ForgeLuckPct int            `json:"forge_luck_pct,omitempty"`
}

// MeridianRules 是奇经八脉系统的完整规则，供页面展示各脉境界门槛、每重花费与加成以及重修消耗。
type MeridianRules struct {
	MaxLevel   int            `json:"max_level"`
	ResetStone int            `json:"reset_stone"`
	ResetPill  string         `json:"reset_pill"`
	Specs      []MeridianSpec `json:"specs"`
}

// MeridianSpecOf 按标识返回经脉规则，不存在时返回 nil。
func MeridianSpecOf(id string) *MeridianSpec {
	for i := range MeridianSpecs {
		if MeridianSpecs[i].Id == id {
			return &MeridianSpecs[i]
		}
	}
	return nil
}

// MeridianRulesOf 返回奇经八脉系统的完整规则。
func MeridianRulesOf() MeridianRules {
	return MeridianRules{
		MaxLevel:   MaxMeridianLevel,
		ResetStone: MeridianResetStone,
		ResetPill:  PillMarrow,
		Specs:      slices.Clone(MeridianSpecs),
	}
}

// MeridianLevel 返回主角某条经脉的当前重数(钳位在 0..MaxMeridianLevel)。
func (h *Hero) MeridianLevel(id string) int {
	if h == nil || h.Meridians == nil || MeridianSpecOf(id) == nil {
		return 0
	}
	return min(max(h.Meridians[id], 0), MaxMeridianLevel)
}

// MeridianTotalLevels 返回主角已贯通的奇经八脉总重数(0..24)。
func (h *Hero) MeridianTotalLevels() int {
	if h == nil || len(h.Meridians) == 0 {
		return 0
	}
	total := 0
	for i := range MeridianSpecs {
		total += h.MeridianLevel(MeridianSpecs[i].Id)
	}
	return total
}

// MeridianSpentEssence 返回当前已贯通经脉累计消耗的器魂总量，用于散功重修全额返还。
func (h *Hero) MeridianSpentEssence() int {
	if h == nil || len(h.Meridians) == 0 {
		return 0
	}
	spent := 0
	for i := range MeridianSpecs {
		spec := &MeridianSpecs[i]
		lv := h.MeridianLevel(spec.Id)
		for k := 0; k < lv; k++ {
			spent += spec.Costs[k].Essence
		}
	}
	return spent
}

// MeridianMods 汇总主角已贯通经脉提供的历练斗法加成，并钳位到 doufa.Mods 合法范围。
func (h *Hero) MeridianMods() doufa.Mods {
	var m doufa.Mods
	if h == nil || len(h.Meridians) == 0 {
		return m
	}
	for i := range MeridianSpecs {
		spec := &MeridianSpecs[i]
		if lv := h.MeridianLevel(spec.Id); lv > 0 {
			addMods(&m, spec.LevelMods[lv-1])
		}
	}
	clampMods(&m)
	return m
}

// MeridianCultivatePct 返回阴维脉(天悟)提供的自然闭关提速百分点(0/10/20/30)。
func (h *Hero) MeridianCultivatePct() int {
	lv := h.MeridianLevel(MeridianYinwei)
	if lv <= 0 {
		return 0
	}
	spec := MeridianSpecOf(MeridianYinwei)
	return spec.CultivatePct[lv-1]
}

// MeridianCultivateBonus 返回阴维脉(天悟)提供的自然闭关提速百分点，与 MeridianCultivatePct 等价。
func (h *Hero) MeridianCultivateBonus() int {
	return h.MeridianCultivatePct()
}

// MeridianResonanceCultivatePct 返回周天共鸣对闭关路径的额外提速百分点。
func (h *Hero) MeridianResonanceCultivatePct() int {
	return h.MeridianResonanceBonus().CultivatePct
}

// MeridianBeastPct 返回阳维脉(镇岳)提供的出战灵兽力道增幅百分点(0/15/30/45)。
func (h *Hero) MeridianBeastPct() int {
	lv := h.MeridianLevel(MeridianYangwei)
	if lv <= 0 {
		return 0
	}
	spec := MeridianSpecOf(MeridianYangwei)
	return spec.BeastPct[lv-1]
}

// MeridianBeastBonus 返回阳维脉(镇岳)提供的出战灵兽力道增幅百分点，与 MeridianBeastPct 等价。
func (h *Hero) MeridianBeastBonus() int {
	return h.MeridianBeastPct()
}

// MeridianBeastPower 将阳维脉(镇岳)加成折算到出战灵兽力道并钳位在斗法合法范围 [1, 200]。
func (h *Hero) MeridianBeastPower(base int) int {
	p := min(max(base, 1), 200)
	if pct := h.MeridianBeastPct(); pct > 0 {
		p = (p*(100+pct) + 50) / 100
	}
	return min(p, 200)
}

// MeridianForgeLuckPct 返回阴维脉(天悟)提供的器室锻造高品福缘百分点(0/4/8/12)。
func (h *Hero) MeridianForgeLuckPct() int {
	lv := h.MeridianLevel(MeridianYinwei)
	if lv <= 0 {
		return 0
	}
	spec := MeridianSpecOf(MeridianYinwei)
	return spec.ForgeLuckPct[lv-1]
}

// ApplyMeridianForgeLuck 按阴维脉(天悟)福缘提升锻造品质概率权重，各品质之和恒为 100。
func (h *Hero) ApplyMeridianForgeLuck(odds [EquipQualities]int) [EquipQualities]int {
	luck := h.MeridianForgeLuckPct()
	if luck <= 0 {
		return odds
	}
	shiftQualityOdds(&odds, 0, 2, luck)
	shiftQualityOdds(&odds, 1, 3, (luck*3)/4)
	shiftQualityOdds(&odds, 2, 4, luck/2)
	return odds
}

// MeridianSummary 返回主角当前奇经八脉的完整汇总视图。
func (h *Hero) MeridianSummary() MeridianSummary {
	summary := MeridianSummary{
		Levels:    make(map[string]int, len(MeridianSpecs)),
		MaxLevels: len(MeridianSpecs) * MaxMeridianLevel,
	}
	if h == nil {
		return summary
	}
	for i := range MeridianSpecs {
		spec := &MeridianSpecs[i]
		lv := min(max(h.Meridians[spec.Id], 0), MaxMeridianLevel)
		if lv == 0 {
			continue
		}
		summary.Levels[spec.Id] = lv
		summary.TotalLevels += lv
		for k := range lv {
			summary.SpentEssence += spec.Costs[k].Essence
		}
		addMods(&summary.Mods, spec.LevelMods[lv-1])
		switch spec.Id {
		case MeridianYinwei:
			summary.CultivatePct = spec.CultivatePct[lv-1]
			summary.ForgeLuckPct = spec.ForgeLuckPct[lv-1]
		case MeridianYangwei:
			summary.BeastPct = spec.BeastPct[lv-1]
		}
	}
	clampMods(&summary.Mods)
	return summary
}

// openMeridian 贯通指定经脉一重：校验境界门槛与重数上限，扣除灵石与器魂并递增重数。
func (h *Hero) openMeridian(s *Sect, id string, expectedLevel *int) ([]Ev, error) {
	spec := MeridianSpecOf(id)
	if spec == nil {
		return nil, ErrAction
	}
	cur := h.MeridianLevel(id)
	if expectedLevel != nil && *expectedLevel != cur {
		return nil, ErrStaleState
	}
	if h.Realm < spec.MinRealm || cur >= MaxMeridianLevel {
		return nil, ErrUnavailable
	}
	cost := spec.Costs[cur]
	if h.Essence < cost.Essence || s.Res.Stone < cost.Stone {
		return nil, ErrCost
	}
	if err := s.pay(Cost{Stone: cost.Stone}); err != nil {
		return nil, err
	}
	h.Essence -= cost.Essence
	if h.Meridians == nil {
		h.Meridians = map[string]int{}
	}
	next := cur + 1
	h.Meridians[id] = next
	return []Ev{
		{K: "res", S: "stone", N: -cost.Stone},
		{K: "hero_essence", N: -cost.Essence},
		{K: "meridian", S: id, N: next},
	}, nil
}

// resetMeridians 散功重修：需至少贯通 1 重经脉；花 100 灵石(或 1 颗洗髓丹且免灵石)清空经脉并全额返还已投入器魂。
func (h *Hero) resetMeridians(s *Sect, usePill bool, expected map[string]int) ([]Ev, error) {
	if expected != nil {
		// 双向按键比对，缺键视为零。不能接受未知脉名，即使它的重数为零。
		for id, level := range expected {
			if MeridianSpecOf(id) == nil || level < 0 || level > MaxMeridianLevel || level != h.Meridians[id] {
				return nil, ErrStaleState
			}
		}
		for id, level := range h.Meridians {
			if expected[id] != level {
				return nil, ErrStaleState
			}
		}
	}
	if h.MeridianTotalLevels() <= 0 {
		return nil, ErrUnavailable
	}
	// 散功必须全额返还，先核对余量再消耗洗髓丹或灵石。
	refund := h.MeridianSpentEssence()
	if stockGain(h.Essence, refund) != refund {
		return nil, ErrItemLimit
	}
	var evs []Ev
	if usePill {
		if s.Pills[PillMarrow] < 1 {
			return nil, ErrCost
		}
		s.Pills[PillMarrow]--
		evs = append(evs, Ev{K: "pill", S: PillMarrow, N: -1})
	} else {
		if err := s.pay(Cost{Stone: MeridianResetStone}); err != nil {
			return nil, err
		}
		evs = append(evs, Ev{K: "res", S: "stone", N: -MeridianResetStone})
	}
	h.Meridians = map[string]int{}
	h.Essence += refund
	if refund > 0 {
		evs = append(evs, Ev{K: "hero_essence", N: refund})
	}
	evs = append(evs, Ev{K: "meridian_reset", N: refund})
	return evs, nil
}
