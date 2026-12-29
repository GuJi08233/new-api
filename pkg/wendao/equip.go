package wendao

import (
	"math"
	"slices"
	"strconv"

	"github.com/QuantumNous/new-api/pkg/doufa"
)

// 本命法器：在洞府器室锻造或历练强敌/首领/问心阶/周天试炼掉落的四槽位装备，分五等品质与五行套装(2 件/4 件)。
// 穿戴后的主属性、副词条与五行套装加成折算进历练斗法(含问心阶、周天试炼)，绝不影响九幽秘境。

const (
	EquipWeaponCharm = "weapon_charm"
	EquipRobe        = "robe"
	EquipPendant     = "pendant"
	EquipBoots       = "boots"

	// EquipQualities 是本命法器的品质阶数：0 凡品、1 良品、2 上品、3 灵宝、4 仙器。
	EquipQualities = 5
	// MaxGearBag 是主角法器行囊的上限，超出时战斗掉落自动熔炼为器魂。
	MaxGearBag = 40
	// MaxGearEnhance 是本命法器注灵强化的最高等级(+0..+5)，每级使主属性与副词条提升 12%。
	MaxGearEnhance     = 5
	EnhancePctPerLevel = 12
	// ReforgeLockEssencePct、ReforgeLockStonePct 是洗练锁定 1 条副词条时额外增加的器魂与灵石消耗比例(%)。
	ReforgeLockEssencePct = 60
	ReforgeLockStonePct   = 50
	// MaxBatchDismantleGrade 是一键批量熔炼允许的最高品质阈值(0 凡品、1 良品及以下、2 上品及以下)。
	MaxBatchDismantleGrade = 2
	// EnchantMinForge 是刻录灵纹附魔所需的最低器室等级。
	EnchantMinForge = 2
	// EnchantEssenceCost、EnchantStoneCost、EnchantRareKey 是刻录一次灵纹附魔的固定花费(器魂 35、灵石 200、朱果 1)。
	EnchantEssenceCost = 35
	EnchantStoneCost   = 200
	EnchantRareKey     = RareFruit
	// EnchantScoreBonus 是已附魔法器额外增加的评分。
	EnchantScoreBonus = 18
	// InheritStonePerLevel 是灵韵继承按供体强化等级收取的灵石单价(50 × 供体强化等级)。
	InheritStonePerLevel = 50
	// AscendEssenceCost、AscendStoneCost、AscendRareKey、AscendRareCount 是灵宝蜕仙(+5 灵宝升为仙器)的固定花费(零游戏币)。
	AscendEssenceCost = 180
	AscendStoneCost   = 1200
	AscendRareKey     = RareLotus
	AscendRareCount   = 2
)

// EquipSlots 是四处法器槽位，按页面展示顺序。
var EquipSlots = []string{EquipWeaponCharm, EquipRobe, EquipPendant, EquipBoots}

// GearEnchantRule 是一种可刻录的灵纹附魔规则。
type GearEnchantRule struct {
	Key  string     `json:"key"`
	Stat string     `json:"stat"`
	Val  int        `json:"val"`
	Mods doufa.Mods `json:"mods"`
}

// GearEnchants 是 6 种可刻录的灵纹附魔，按页面展示顺序。
var GearEnchants = []GearEnchantRule{
	{Key: "edge", Stat: "damage", Val: 6, Mods: doufa.Mods{Damage: 6}},
	{Key: "swift", Stat: "speed", Val: 6, Mods: doufa.Mods{Speed: 6}},
	{Key: "spirit", Stat: "regen", Val: 10, Mods: doufa.Mods{Regen: 10}},
	{Key: "guard", Stat: "vigor", Val: 18, Mods: doufa.Mods{Vigor: 18}},
	{Key: "haste", Stat: "haste", Val: 5, Mods: doufa.Mods{Haste: 5}},
	{Key: "focus", Stat: "focus", Val: 5, Mods: doufa.Mods{Focus: 5}},
}

// GearEnchantOf 按标识查询灵纹附魔规则，不认识时 ok 为 false。
func GearEnchantOf(key string) (GearEnchantRule, bool) {
	if key == "" {
		return GearEnchantRule{}, false
	}
	idx := slices.IndexFunc(GearEnchants, func(r GearEnchantRule) bool { return r.Key == key })
	if idx < 0 {
		return GearEnchantRule{}, false
	}
	return GearEnchants[idx], true
}

// GearAffix 是一条法器词条：Stat 对应 doufa.Mods 字段名，Val 是加成数值。
type GearAffix struct {
	Stat string `json:"stat"`
	Val  int    `json:"val"`
}

// Gear 是一件本命法器：Slot 槽位、Quality 品质(0-4)、Element 五行套装(0-4)、Realm 锻造或掉落时的境界阶(0-6)、Enhance 注灵强化等级(0-5)、Enchant 灵纹附魔标识。
type Gear struct {
	Id      int         `json:"id"`
	Slot    string      `json:"slot"`
	Quality int         `json:"quality"`
	Element int         `json:"element"`
	Realm   int         `json:"realm"`
	Enhance int         `json:"enhance,omitempty"`
	Enchant string      `json:"enchant,omitempty"`
	Base    GearAffix   `json:"base"`
	Affixes []GearAffix `json:"affixes"`
}

// GearView 是页面展示的本命法器视图，在 Gear 基础上附带服务端计算的评分。
type GearView struct {
	Gear
	Score int `json:"score"`
}

// EquipSetBonus 是一条激活的五行套装效果(2 件或 4 件)。
type EquipSetBonus struct {
	Element int        `json:"element"`
	Count   int        `json:"count"`
	Pieces  int        `json:"pieces"`
	Mods    doufa.Mods `json:"mods"`
}

// EquipSummary 是主角当前穿戴的本命法器、激活的五行套装、总评分及合计斗法加成。
type EquipSummary struct {
	Equipped      map[string]*GearView `json:"equipped"`
	Sets          []EquipSetBonus      `json:"sets"`
	GearMods      doufa.Mods           `json:"gear_mods"`
	SetMods       doufa.Mods           `json:"set_mods"`
	TotalMods     doufa.Mods           `json:"total_mods"`
	Score         int                  `json:"score"`
	ActiveElement int                  `json:"active_element"`
}

// EquipEnhanceCost 是将某品质法器从当前强化等级提升 1 级所需的器魂与资源。
type EquipEnhanceCost struct {
	Essence int  `json:"essence"`
	Cost    Cost `json:"cost"`
}

// EquipCatalystRule 是一种锻造灵药催化剂的规则。
type EquipCatalystRule struct {
	Key  string `json:"key"`
	Rare string `json:"rare,omitempty"`
}

// EquipSetRule 是一种五行套装的 2 件与 4 件效果。
type EquipSetRule struct {
	Element int        `json:"element"`
	Two     doufa.Mods `json:"two"`
	Four    doufa.Mods `json:"four"`
}

// EquipRules 是本命法器系统的规则，供页面显示花费、品质概率、套装、灵纹附魔、灵韵继承与洗练分解数值。
type EquipRules struct {
	Slots                []string                         `json:"slots"`
	Qualities            int                              `json:"qualities"`
	MaxBag               int                              `json:"max_bag"`
	MaxEnhance           int                              `json:"max_enhance"`
	EnhancePct           int                              `json:"enhance_pct"`
	EnhanceCosts         [][]EquipEnhanceCost             `json:"enhance_costs"`
	ForgeCosts           []Cost                           `json:"forge_costs"`
	ReforgeEssence       []int                            `json:"reforge_essence"`
	ReforgeStone         []int                            `json:"reforge_stone"`
	ReforgeLockEssPct    int                              `json:"reforge_lock_ess_pct"`
	ReforgeLockStnPct    int                              `json:"reforge_lock_stone_pct"`
	DismantleEssence     []int                            `json:"dismantle_essence"`
	Catalysts            []EquipCatalystRule              `json:"catalysts"`
	Odds                 map[string][][EquipQualities]int `json:"odds"`
	Sets                 []EquipSetRule                   `json:"sets"`
	EnchantMinForge      int                              `json:"enchant_min_forge"`
	EnchantEssence       int                              `json:"enchant_essence"`
	EnchantStone         int                              `json:"enchant_stone"`
	EnchantRare          string                           `json:"enchant_rare"`
	EnchantScore         int                              `json:"enchant_score"`
	Enchants             []GearEnchantRule                `json:"enchants"`
	InheritStonePerLevel int                              `json:"inherit_stone_per_level"`
	AscendEssence        int                              `json:"ascend_essence"`
	AscendStone          int                              `json:"ascend_stone"`
	AscendRare           string                           `json:"ascend_rare"`
	AscendRareCount      int                              `json:"ascend_rare_count"`
}

// equipSetRules 是五行套装(0 金、1 木、2 水、3 火、4 土)的 2 件与 4 件加成。
var equipSetRules = [Elements]EquipSetRule{
	{Element: 0, Two: doufa.Mods{Damage: 8, Pierce: 1}, Four: doufa.Mods{Damage: 16, Pierce: 1, Reach: 15}},
	{Element: 1, Two: doufa.Mods{Vigor: 25, Regen: 20}, Four: doufa.Mods{Vigor: 50, Regen: 40, Ward: 1}},
	{Element: 2, Two: doufa.Mods{Focus: 8, Regen: 25}, Four: doufa.Mods{Focus: 14, Regen: 45, Dodge: 8}},
	{Element: 3, Two: doufa.Mods{Damage: 10, Haste: 8}, Four: doufa.Mods{Damage: 18, Haste: 14, Speed: 8}},
	{Element: 4, Two: doufa.Mods{Vigor: 30, Ward: 1}, Four: doufa.Mods{Vigor: 60, Ward: 1, Dodge: 10}},
}

var equipCatalysts = []EquipCatalystRule{
	{Key: ""},
	{Key: RareFruit, Rare: RareFruit},
	{Key: RareLingzhi, Rare: RareLingzhi},
	{Key: RareLotus, Rare: RareLotus},
}

var (
	forgeGearCosts     = []Cost{{Stone: 120, Ore: 60}, {Stone: 220, Ore: 110}, {Stone: 380, Ore: 190}, {Stone: 620, Ore: 310}, {Stone: 960, Ore: 480}, {Stone: 1500, Ore: 750}, {Stone: 2400, Ore: 1200}}
	reforgeEssence     = [EquipQualities]int{10, 20, 35, 60, 100}
	reforgeStone       = [EquipQualities]int{60, 120, 220, 380, 600}
	dismantleEssence   = [EquipQualities]int{8, 18, 35, 70, 140}
	affixCountByQual   = [EquipQualities]int{1, 2, 2, 3, 3}
	enhanceBaseEssence = [EquipQualities]int{12, 22, 36, 55, 85}
	enhanceBaseStone   = [EquipQualities]int{80, 140, 240, 380, 560}
	enhanceBaseOre     = [EquipQualities]int{40, 70, 120, 190, 280}
	enhanceStepPct     = [MaxGearEnhance]int{100, 140, 190, 250, 320}
)

type affixSpec struct {
	stat    string
	weight  int
	minQual int
	roll    func(realm, quality int) (lo, hi int)
}

var gearAffixPool = []affixSpec{
	{stat: "damage", weight: 12, roll: func(r, q int) (int, int) { return 2 + r + q*2, 4 + r*2 + q*3 }},
	{stat: "vigor", weight: 12, roll: func(r, q int) (int, int) { return 6 + r*4 + q*5, 12 + r*6 + q*8 }},
	{stat: "speed", weight: 10, roll: func(r, q int) (int, int) { return 2 + r + q, 4 + r*2 + q*2 }},
	{stat: "haste", weight: 10, roll: func(r, q int) (int, int) { return 2 + r/2 + q, 3 + r + q*2 }},
	{stat: "regen", weight: 12, roll: func(r, q int) (int, int) { return 5 + r*3 + q*4, 10 + r*5 + q*6 }},
	{stat: "dodge", weight: 10, roll: func(r, q int) (int, int) { return 2 + r/2 + q, 3 + r + q*2 }},
	{stat: "focus", weight: 10, roll: func(r, q int) (int, int) { return 2 + r/2 + q, 3 + r + q*2 }},
	{stat: "reach", weight: 10, roll: func(r, q int) (int, int) { return 4 + r*2 + q*3, 8 + r*4 + q*5 }},
	{stat: "pierce", weight: 4, minQual: 2, roll: func(_, _ int) (int, int) { return 1, 1 }},
	{stat: "ward", weight: 4, minQual: 2, roll: func(_, _ int) (int, int) { return 1, 1 }},
}

// hasRolledAffix 只认在该品质可洗出的副词条，主属性与附魔不计入。
func (g *Gear) hasRolledAffix(spec affixSpec) bool {
	if g.Quality < spec.minQual {
		return false
	}
	for _, affix := range g.Affixes {
		if affix.Stat == spec.stat && affix.Val > 0 {
			return true
		}
	}
	return false
}

func isValidEquipSlot(slot string) bool {
	return slices.Contains(EquipSlots, slot)
}

// normalizeEquipCatalyst 校验并规范化锻造催化剂标识；兼容 zhuguo 与 zhu_guo。
func normalizeEquipCatalyst(opt string) (string, bool) {
	switch opt {
	case "":
		return "", true
	case RareFruit, "zhu_guo":
		return RareFruit, true
	case RareLingzhi:
		return RareLingzhi, true
	case RareLotus:
		return RareLotus, true
	default:
		return "", false
	}
}

// ForgeGearCost 返回主角在境界 realm 锻造一件法器所需的灵石与玄铁。
func ForgeGearCost(realm int) Cost {
	maxIdx := min(MaxRealm, len(forgeGearCosts)-1)
	return forgeGearCosts[min(max(realm, 0), maxIdx)]
}

// ForgeGearCostAt 按指定日期的天地灵潮(玄铁脉涌 -15%)计算锻造法器所需的灵石与玄铁。
func ForgeGearCostAt(realm int, day string) Cost {
	cost := ForgeGearCost(realm)
	if discount := TideForgeDiscountPct(day); discount > 0 {
		cost = Cost{
			Stone: max(1, (cost.Stone*(100-discount)+50)/100),
			Ore:   max(1, (cost.Ore*(100-discount)+50)/100),
		}
	}
	return cost
}

// EnhanceGearCost 返回将品质 quality、当前强化等级 currentEnhance(0..4) 的法器注灵强化 +1 所需的器魂、灵石与玄铁。
func EnhanceGearCost(quality, currentEnhance int) (essence int, cost Cost) {
	q := min(max(quality, 0), EquipQualities-1)
	step := min(max(currentEnhance, 0), MaxGearEnhance-1)
	pct := enhanceStepPct[step]
	essence = (enhanceBaseEssence[q]*pct + 50) / 100
	cost = Cost{
		Stone: (enhanceBaseStone[q]*pct + 50) / 100,
		Ore:   (enhanceBaseOre[q]*pct + 50) / 100,
	}
	return essence, cost
}

// ReforgeGearCost 返回洗练一件品质 quality 法器所需的器魂与灵石。
func ReforgeGearCost(quality int) (essence, stone int) {
	q := min(max(quality, 0), EquipQualities-1)
	return reforgeEssence[q], reforgeStone[q]
}

// ReforgeGearCostWithLock 返回洗练一件品质 quality 法器所需的器魂与灵石；锁定 1 条词条时器魂 +60%、灵石 +50%。
func ReforgeGearCostWithLock(quality int, locked bool) (essence, stone int) {
	essence, stone = ReforgeGearCost(quality)
	if !locked {
		return essence, stone
	}
	return (essence*(100+ReforgeLockEssencePct) + 50) / 100, (stone*(100+ReforgeLockStonePct) + 50) / 100
}

// DismantleYield 返回熔炼一件法器可得的器魂与部分资源返还；已强化法器按强化等级返还部分器魂。
func DismantleYield(g *Gear) (essence int, refund Cost) {
	if g == nil {
		return 0, Cost{}
	}
	q := min(max(g.Quality, 0), EquipQualities-1)
	r := min(max(g.Realm, 0), MaxRealm)
	e := min(max(g.Enhance, 0), MaxGearEnhance)
	essence = dismantleEssence[q] + r*2 + e*(dismantleEssence[q]/2)
	refund = Cost{
		Stone: 30 + r*25 + q*15,
		Ore:   15 + r*12 + q*8,
	}
	return essence, refund
}

// InheritGearCost 返回将供体法器的强化等级 donorEnhance 继承至目标法器所需的灵石数量。
func InheritGearCost(donorEnhance int) int {
	e := min(max(donorEnhance, 0), MaxGearEnhance)
	return InheritStonePerLevel * e
}

// InheritRefundEssence 返回灵韵继承消耗供体法器时返还的 50% 基础熔炼器魂(不含强化等级返还部分)。
func InheritRefundEssence(donor *Gear) int {
	if donor == nil {
		return 0
	}
	q := min(max(donor.Quality, 0), EquipQualities-1)
	r := min(max(donor.Realm, 0), MaxRealm)
	return (dismantleEssence[q] + r*2) / 2
}

// DismantleYieldAt 按指定日期的天地灵潮(玄铁脉涌器魂 +20%)计算熔炼一件法器可得的器魂与资源返还。
func DismantleYieldAt(g *Gear, day string) (essence int, refund Cost) {
	return dismantleYieldWithBonus(g, TideDismantleBonusPct(day))
}

func (h *Hero) dismantleBonusPct(s *Sect) int {
	day := activeTideDay(h, s)
	return TideDismantleBonusPct(day) + h.divinationBonus(day, "forge")
}

// 灵潮和卦象按百分点叠加，每件只舍入一次。灵韵继承与满包自动转化仍只取基础值。
func dismantleYieldWithBonus(g *Gear, bonus int) (essence int, refund Cost) {
	essence, refund = DismantleYield(g)
	if bonus > 0 && essence > 0 {
		essence = (essence*(100+bonus) + 50) / 100
	}
	return essence, refund
}

func shiftQualityOdds(odds *[EquipQualities]int, from, to, amount int) {
	move := min(odds[from], amount)
	odds[from] -= move
	odds[to] += move
}

// ForgeQualityOdds 返回在器室 forgeLevel 级、配合灵药 catalyst 时各品质(0-4)的出货百分比，总和恒为 100。
func ForgeQualityOdds(forgeLevel int, catalyst string) [EquipQualities]int {
	var odds [EquipQualities]int
	switch {
	case forgeLevel >= 9:
		odds = [EquipQualities]int{4, 16, 32, 32, 16}
	case forgeLevel >= 7:
		odds = [EquipQualities]int{10, 24, 34, 23, 9}
	case forgeLevel >= 5:
		odds = [EquipQualities]int{20, 34, 28, 14, 4}
	case forgeLevel >= 3:
		odds = [EquipQualities]int{35, 38, 20, 6, 1}
	default:
		odds = [EquipQualities]int{55, 33, 10, 2, 0}
	}
	cat, _ := normalizeEquipCatalyst(catalyst)
	switch cat {
	case RareFruit:
		shiftQualityOdds(&odds, 0, 1, 15)
		shiftQualityOdds(&odds, 1, 2, 10)
		shiftQualityOdds(&odds, 2, 3, 4)
	case RareLingzhi:
		shiftQualityOdds(&odds, 0, 2, 20)
		shiftQualityOdds(&odds, 1, 3, 14)
		shiftQualityOdds(&odds, 2, 4, 6)
	case RareLotus:
		shiftQualityOdds(&odds, 0, 3, 25)
		shiftQualityOdds(&odds, 1, 3, 20)
		shiftQualityOdds(&odds, 2, 4, 14)
		shiftQualityOdds(&odds, 3, 4, 6)
	}
	return odds
}

func gearBaseAffix(slot string, realm, quality int) GearAffix {
	r := min(max(realm, 0), MaxRealm)
	q := min(max(quality, 0), EquipQualities-1)
	switch slot {
	case EquipWeaponCharm:
		return GearAffix{Stat: "damage", Val: 4 + r*3 + q*4}
	case EquipRobe:
		return GearAffix{Stat: "vigor", Val: 10 + r*8 + q*10}
	case EquipPendant:
		return GearAffix{Stat: "regen", Val: 8 + r*5 + q*7}
	case EquipBoots:
		return GearAffix{Stat: "speed", Val: 4 + r*2 + q*3}
	default:
		return GearAffix{Stat: "damage", Val: 4 + r*3 + q*4}
	}
}

func rollGearAffixesExcludingStats(rng *Rng, realm, quality, count int, excludeStats []string) []GearAffix {
	r := min(max(realm, 0), MaxRealm)
	q := min(max(quality, 0), EquipQualities-1)
	if count <= 0 {
		return nil
	}

	candidates := make([]affixSpec, 0, len(gearAffixPool))
	weights := make([]int, 0, len(gearAffixPool))
	for _, spec := range gearAffixPool {
		if q < spec.minQual || slices.Contains(excludeStats, spec.stat) {
			continue
		}
		candidates = append(candidates, spec)
		weights = append(weights, spec.weight)
	}

	affixes := make([]GearAffix, 0, count)
	for len(affixes) < count && len(candidates) > 0 {
		idx := pickWeighted(rng, weights)
		spec := candidates[idx]
		lo, hi := spec.roll(r, q)
		affixes = append(affixes, GearAffix{Stat: spec.stat, Val: rng.Range(lo, hi)})
		candidates = slices.Delete(candidates, idx, idx+1)
		weights = slices.Delete(weights, idx, idx+1)
	}
	return affixes
}

func rollGearAffixesExcluding(rng *Rng, realm, quality, count int, excludeStat string) []GearAffix {
	if excludeStat == "" {
		return rollGearAffixesExcludingStats(rng, realm, quality, count, nil)
	}
	return rollGearAffixesExcludingStats(rng, realm, quality, count, []string{excludeStat})
}

func rollGearAffixes(rng *Rng, realm, quality int) []GearAffix {
	q := min(max(quality, 0), EquipQualities-1)
	return rollGearAffixesExcluding(rng, realm, q, affixCountByQual[q], "")
}

func scaleEnhanceVal(val, enhance int) int {
	if val <= 0 {
		return 0
	}
	e := min(max(enhance, 0), MaxGearEnhance)
	if e == 0 {
		return val
	}
	return (val*(100+EnhancePctPerLevel*e) + 50) / 100
}

func affixScore(a GearAffix, enhance int) int {
	v := scaleEnhanceVal(a.Val, enhance)
	if v <= 0 {
		return 0
	}
	switch a.Stat {
	case "damage":
		return v * 4
	case "vigor":
		return v
	case "speed":
		return v * 3
	case "haste":
		return v * 4
	case "regen":
		return v * 2
	case "dodge":
		return v * 3
	case "focus":
		return v * 4
	case "reach":
		return v * 2
	case "pierce":
		return v * 25
	case "ward":
		return v * 30
	default:
		return v * 2
	}
}

func modsScore(m doufa.Mods) int {
	return m.Damage*4 + m.Vigor + m.Speed*3 + m.Haste*4 + m.Regen*2 +
		m.Dodge*3 + m.Focus*4 + m.Reach*2 + m.Pierce*25 + m.Ward*30
}

func applyGearAffix(dst *doufa.Mods, a GearAffix, enhance int) {
	val := scaleEnhanceVal(a.Val, enhance)
	if val <= 0 {
		return
	}
	switch a.Stat {
	case "damage":
		dst.Damage += val
	case "vigor":
		dst.Vigor += val
	case "speed":
		dst.Speed += val
	case "haste":
		dst.Haste += val
	case "regen":
		dst.Regen += val
	case "dodge":
		dst.Dodge += val
	case "focus":
		dst.Focus += val
	case "reach":
		dst.Reach += val
	case "pierce":
		dst.Pierce += val
	case "ward":
		dst.Ward += val
	}
}

// Mods 返回单件法器(主属性 + 全部副词条，计入注灵强化 +12%/级，再叠加灵纹附魔)折算出的斗法加成，并钳位到合法范围。
func (g *Gear) Mods() doufa.Mods {
	var m doufa.Mods
	if g == nil {
		return m
	}
	applyGearAffix(&m, g.Base, g.Enhance)
	for _, a := range g.Affixes {
		applyGearAffix(&m, a, g.Enhance)
	}
	if ench, ok := GearEnchantOf(g.Enchant); ok {
		addMods(&m, ench.Mods)
	}
	clampMods(&m)
	return m
}

// Score 按品质、注灵强化等级、主属性、副词条与灵纹附魔(+18)确定性计算法器评分。
func (g *Gear) Score() int {
	if g == nil {
		return 0
	}
	q := min(max(g.Quality, 0), EquipQualities-1)
	e := min(max(g.Enhance, 0), MaxGearEnhance)
	score := (q+1)*20 + e*(15+q*5) + affixScore(g.Base, e)
	for _, a := range g.Affixes {
		score += affixScore(a, e)
	}
	if _, ok := GearEnchantOf(g.Enchant); ok {
		score += EnchantScoreBonus
	}
	return score
}

// View 返回带评分的法器视图。
func (g *Gear) View() GearView {
	if g == nil {
		return GearView{}
	}
	return GearView{Gear: *g, Score: g.Score()}
}

func rollGear(rng *Rng, slot string, realm, quality int) *Gear {
	r := min(max(realm, 0), MaxRealm)
	q := min(max(quality, 0), EquipQualities-1)
	return &Gear{
		Slot:    slot,
		Quality: q,
		Element: rng.Intn(Elements),
		Realm:   r,
		Base:    gearBaseAffix(slot, r, q),
		Affixes: rollGearAffixes(rng, r, q),
	}
}

func (h *Hero) gearByID(id int) (int, *Gear) {
	for i, g := range h.GearBag {
		if g != nil && g.Id == id {
			return i, g
		}
	}
	return -1, nil
}

func (h *Hero) isGearEquipped(id int) bool {
	if id <= 0 {
		return false
	}
	for _, eqID := range h.Equipped {
		if eqID == id {
			return true
		}
	}
	return false
}

func (h *Hero) equipElementCounts() [Elements]int {
	var elemCounts [Elements]int
	if h == nil {
		return elemCounts
	}
	for _, slot := range EquipSlots {
		id := h.Equipped[slot]
		if id <= 0 {
			continue
		}
		_, g := h.gearByID(id)
		if g == nil || g.Slot != slot {
			continue
		}
		if g.Element >= 0 && g.Element < Elements {
			elemCounts[g.Element]++
		}
	}
	return elemCounts
}

func activeSetElementFromCounts(elemCounts [Elements]int) int {
	bestEl, bestCount := -1, 1
	for el := range Elements {
		if elemCounts[el] > bestCount {
			bestCount = elemCounts[el]
			bestEl = el
		}
	}
	return bestEl
}

// ActiveSetElement 返回主角当前激活的主五行套装属性(0..4)；未激活任何 2 件或 4 件套装时返回 -1。
func (h *Hero) ActiveSetElement() int {
	return activeSetElementFromCounts(h.equipElementCounts())
}

// EquipSummary 汇总主角当前穿戴的本命法器、激活的 2 件/4 件五行套装、总评分与合计斗法加成(严格钳位在 doufa.Mods 上限内)。
func (h *Hero) EquipSummary() EquipSummary {
	sum, _ := h.equipSummary()
	return sum
}

func (h *Hero) equipSummary() (EquipSummary, [Elements]int) {
	var elemCounts [Elements]int
	sum := EquipSummary{
		Equipped:      map[string]*GearView{},
		Sets:          []EquipSetBonus{},
		ActiveElement: -1,
	}
	if h == nil {
		return sum, elemCounts
	}
	for _, slot := range EquipSlots {
		id := h.Equipped[slot]
		if id <= 0 {
			continue
		}
		_, g := h.gearByID(id)
		if g == nil || g.Slot != slot {
			continue
		}
		gv := g.View()
		sum.Equipped[slot] = &gv
		sum.Score += gv.Score
		addMods(&sum.GearMods, g.Mods())
		if g.Element >= 0 && g.Element < Elements {
			elemCounts[g.Element]++
		}
	}
	sum.ActiveElement = activeSetElementFromCounts(elemCounts)
	for el := range Elements {
		count := elemCounts[el]
		if count >= 2 {
			rule := equipSetRules[el]
			sum.Sets = append(sum.Sets, EquipSetBonus{Element: el, Count: count, Pieces: 2, Mods: rule.Two})
			addMods(&sum.SetMods, rule.Two)
		}
		if count >= 4 {
			rule := equipSetRules[el]
			sum.Sets = append(sum.Sets, EquipSetBonus{Element: el, Count: count, Pieces: 4, Mods: rule.Four})
			addMods(&sum.SetMods, rule.Four)
		}
	}
	clampMods(&sum.GearMods)
	clampMods(&sum.SetMods)
	addMods(&sum.TotalMods, sum.GearMods)
	addMods(&sum.TotalMods, sum.SetMods)
	clampMods(&sum.TotalMods)
	sum.Score += modsScore(sum.SetMods)
	return sum, elemCounts
}

func (h *Hero) gearIDsExhausted() bool {
	return h.NextGear < 0 || h.NextGear == math.MaxInt
}

// 分配法器编号和占用行囊槽位必须同时可行，路引终赏也据此判断是否需要确认熔炼。
func (h *Hero) canStoreGear() bool {
	return len(h.GearBag) < MaxGearBag && !h.gearIDsExhausted()
}

// forgeGear 在器室锻造一件指定槽位的本命法器，可选放入灵药提升高品出货概率。
func (h *Hero) forgeGear(s *Sect, slot, option string) ([]Ev, error) {
	if !isValidEquipSlot(slot) {
		return nil, ErrAction
	}
	catalyst, ok := normalizeEquipCatalyst(option)
	if !ok {
		return nil, ErrAction
	}
	if h.Cave[RoomForge] < 1 || !h.canStoreGear() {
		return nil, ErrUnavailable
	}
	cost := ForgeGearCostAt(h.Realm, activeTideDay(h, s))
	if catalyst != "" && s.Rare[catalyst] < 1 {
		return nil, ErrCost
	}
	if err := s.pay(cost); err != nil {
		return nil, err
	}
	evs := spentEvs(cost)
	if catalyst != "" {
		s.Rare[catalyst]--
		evs = append(evs, Ev{K: "rare", S: catalyst, N: -1})
	}
	odds := h.forgeOdds(catalyst)
	quality := pickWeighted(&s.Rng, odds[:])
	g := rollGear(&s.Rng, slot, h.Realm, quality)
	h.NextGear++
	g.Id = h.NextGear
	h.GearBag = append(h.GearBag, g)
	if h.settleForgePity(g.Quality) {
		evs = append(evs, Ev{K: "hero_forge_resonance", N: g.Id, V: g.Quality})
	}
	return append(evs, Ev{K: "hero_gear_forge", S: g.Slot, N: g.Id, V: g.Quality}), nil
}

// equipGear 穿戴行囊中编号为 id 的法器，自动替换同槽位旧法器。
func (h *Hero) equipGear(id int) ([]Ev, error) {
	_, g := h.gearByID(id)
	if g == nil || !isValidEquipSlot(g.Slot) {
		return nil, ErrAction
	}
	h.Equipped[g.Slot] = g.Id
	return []Ev{{K: "hero_gear_equip", S: g.Slot, N: g.Id, V: g.Quality}}, nil
}

// unequipGear 卸下指定槽位的法器。
func (h *Hero) unequipGear(slot string) ([]Ev, error) {
	if !isValidEquipSlot(slot) {
		return nil, ErrAction
	}
	oldID := h.Equipped[slot]
	if oldID <= 0 {
		return nil, ErrUnavailable
	}
	delete(h.Equipped, slot)
	return []Ev{{K: "hero_gear_unequip", S: slot, N: oldID}}, nil
}

// enhanceGear 在器室消耗器魂、玄铁与灵石对行囊或已穿戴法器注灵强化 +1(最高 +5)，100% 成功。
func (h *Hero) enhanceGear(s *Sect, id int) ([]Ev, error) {
	if h.Cave[RoomForge] < 1 {
		return nil, ErrUnavailable
	}
	_, g := h.gearByID(id)
	if g == nil {
		return nil, ErrAction
	}
	if g.Enhance >= MaxGearEnhance {
		return nil, ErrUnavailable
	}
	essenceCost, cost := EnhanceGearCost(g.Quality, g.Enhance)
	if h.Essence < essenceCost || s.Res.Stone < cost.Stone || s.Res.Ore < cost.Ore {
		return nil, ErrCost
	}
	if err := s.pay(cost); err != nil {
		return nil, err
	}
	h.Essence -= essenceCost
	g.Enhance++
	evs := append(spentEvs(cost),
		Ev{K: "hero_essence", N: -essenceCost},
		Ev{K: "hero_gear_enhance", S: g.Slot, N: g.Id, V: g.Enhance},
	)
	return evs, nil
}

// reforgeGear 消耗器魂与灵石重洗一件法器的副词条，槽位、品质、五行、强化与主属性保持不变；
// option 为空时重洗全部副词条，为 "0"/"1"/"2" 时在 2 条及以上副词条法器上锁定该下标词条(消耗器魂 +60%、灵石 +50%)。
func (h *Hero) reforgeGear(s *Sect, id int, option string) ([]Ev, error) {
	if h.Cave[RoomForge] < 1 {
		return nil, ErrUnavailable
	}
	_, g := h.gearByID(id)
	if g == nil {
		return nil, ErrAction
	}
	lockIdx := -1
	if option != "" {
		parsed, err := strconv.Atoi(option)
		if err != nil || strconv.Itoa(parsed) != option || parsed < 0 || parsed >= len(g.Affixes) {
			return nil, ErrAction
		}
		if len(g.Affixes) < 2 {
			return nil, ErrUnavailable
		}
		lockIdx = parsed
	}
	essenceCost, stoneCost := ReforgeGearCostWithLock(g.Quality, lockIdx >= 0)
	if h.Essence < essenceCost || s.Res.Stone < stoneCost {
		return nil, ErrCost
	}
	if err := s.pay(Cost{Stone: stoneCost}); err != nil {
		return nil, err
	}
	h.Essence -= essenceCost
	if lockIdx < 0 {
		g.Affixes = rollGearAffixes(&s.Rng, g.Realm, g.Quality)
	} else {
		locked := g.Affixes[lockIdx]
		q := min(max(g.Quality, 0), EquipQualities-1)
		total := max(affixCountByQual[q], len(g.Affixes))
		rolled := rollGearAffixesExcluding(&s.Rng, g.Realm, q, total-1, locked.Stat)
		next := make([]GearAffix, 0, 1+len(rolled))
		ri := 0
		for i := 0; i < total; i++ {
			if i == lockIdx {
				next = append(next, locked)
			} else if ri < len(rolled) {
				next = append(next, rolled[ri])
				ri++
			}
		}
		g.Affixes = next
	}
	return []Ev{
		{K: "res", S: "stone", N: -stoneCost},
		{K: "hero_essence", N: -essenceCost},
		{K: "hero_gear_reforge", S: g.Slot, N: g.Id, V: g.Quality},
	}, nil
}

// HasEnchantedGear 返回主角行囊中(含已穿戴)是否存在至少一件已刻录灵纹附魔的本命法器。
func (h *Hero) HasEnchantedGear() bool {
	if h == nil {
		return false
	}
	for _, g := range h.GearBag {
		if g == nil {
			continue
		}
		if _, ok := GearEnchantOf(g.Enchant); ok {
			return true
		}
	}
	return false
}

// enchantGear 在器室 >= 2 级时消耗器魂、灵石与朱果，为行囊或已穿戴法器刻录或替换灵纹附魔。
func (h *Hero) enchantGear(s *Sect, id int, enchantKey string) ([]Ev, error) {
	if h.Cave[RoomForge] < EnchantMinForge {
		return nil, ErrUnavailable
	}
	if _, ok := GearEnchantOf(enchantKey); !ok {
		return nil, ErrAction
	}
	_, g := h.gearByID(id)
	if g == nil {
		return nil, ErrAction
	}
	if g.Enchant == enchantKey {
		return nil, ErrUnavailable
	}
	if h.Essence < EnchantEssenceCost || s.Res.Stone < EnchantStoneCost || s.Rare[EnchantRareKey] < 1 {
		return nil, ErrCost
	}
	if err := s.pay(Cost{Stone: EnchantStoneCost}); err != nil {
		return nil, err
	}
	h.Essence -= EnchantEssenceCost
	s.Rare[EnchantRareKey]--
	if s.Rare[EnchantRareKey] == 0 {
		delete(s.Rare, EnchantRareKey)
	}
	g.Enchant = enchantKey
	return []Ev{
		{K: "res", S: "stone", N: -EnchantStoneCost},
		{K: "hero_essence", N: -EnchantEssenceCost},
		{K: "rare", S: EnchantRareKey, N: -1},
		{K: "gear_enchant", S: enchantKey, N: g.Id},
	}, nil
}

// GearInheritPreview 是玩家确认时看到的强化、灵纹与灵石费用。零级和空灵纹也必须显式提交。
type GearInheritPreview struct {
	TargetEnhance *int    `json:"target_enhance"`
	TargetEnchant *string `json:"target_enchant"`
	DonorEnhance  *int    `json:"donor_enhance"`
	DonorEnchant  *string `json:"donor_enchant"`
	StoneCost     *int    `json:"stone_cost"`
}

// inheritGear 将同槽位、强化等级更高、未穿戴且未受配装方案保护的供体法器的强化等级转移给目标法器；
// 消耗 50 × 供体强化等级 灵石与供体法器，并返还供体 50% 基础熔炼器魂。
func (h *Hero) inheritGear(s *Sect, targetID, donorID int, preview *GearInheritPreview) ([]Ev, error) {
	if targetID <= 0 || donorID <= 0 || targetID == donorID {
		return nil, ErrAction
	}
	_, target := h.gearByID(targetID)
	donorIdx, donor := h.gearByID(donorID)
	if target == nil || donor == nil || donor.Slot != target.Slot {
		return nil, ErrAction
	}
	if donor.Enhance <= 0 || donor.Enhance <= target.Enhance {
		return nil, ErrUnavailable
	}
	if h.isGearEquipped(donor.Id) || h.IsGearInPreset(donor.Id) {
		return nil, ErrUnavailable
	}
	donorEnh := min(donor.Enhance, MaxGearEnhance)
	stoneCost := InheritGearCost(donorEnh)
	if preview == nil ||
		preview.TargetEnhance == nil || *preview.TargetEnhance != target.Enhance ||
		preview.TargetEnchant == nil || *preview.TargetEnchant != target.Enchant ||
		preview.DonorEnhance == nil || *preview.DonorEnhance != donor.Enhance ||
		preview.DonorEnchant == nil || *preview.DonorEnchant != donor.Enchant ||
		preview.StoneCost == nil || *preview.StoneCost != stoneCost {
		return nil, ErrStaleState
	}
	if err := s.pay(Cost{Stone: stoneCost}); err != nil {
		return nil, err
	}
	refundEss := InheritRefundEssence(donor)
	target.Enhance = donorEnh
	h.GearBag = slices.Delete(h.GearBag, donorIdx, donorIdx+1)
	if refundEss > 0 {
		h.Essence += refundEss
	}
	evs := []Ev{
		{K: "res", S: "stone", N: -stoneCost},
		{K: "gear_inherit", N: target.Enhance, V: target.Id},
	}
	if refundEss > 0 {
		evs = append(evs, Ev{K: "hero_essence", N: refundEss})
	}
	return evs, nil
}

// dismantleGear 熔炼一件未穿戴的法器，返还器魂与部分玄铁、灵石。
func (h *Hero) dismantleGear(s *Sect, id int) ([]Ev, error) {
	idx, g := h.gearByID(id)
	if g == nil {
		return nil, ErrAction
	}
	if h.isGearEquipped(id) {
		return nil, ErrUnavailable
	}
	essence, refund := dismantleYieldWithBonus(g, h.dismantleBonusPct(s))
	essence = stockGain(h.Essence, essence)
	refund = refund.cappedByStock(s.Res)
	h.GearBag = slices.Delete(h.GearBag, idx, idx+1)
	h.Essence += essence
	evs := []Ev{
		{K: "hero_gear_dismantle", S: g.Slot, N: g.Id, V: g.Quality},
		{K: "hero_essence", N: essence},
	}
	return append(evs, s.gain(refund)...), nil
}

// BatchDismantlePreview 是确认时按编号升序排列的法器清单与预计总返还。
type BatchDismantlePreview struct {
	IDs     []int `json:"ids"`
	Stone   int   `json:"stone"`
	Iron    int   `json:"iron"`
	Essence int   `json:"essence"`
}

// batchDismantleGear 一键批量熔炼行囊中品质 <= maxGrade(0..2) 且未穿戴、未受配装方案保护的全部法器。
func (h *Hero) batchDismantleGear(s *Sect, maxGrade int, preview *BatchDismantlePreview) ([]Ev, error) {
	if maxGrade < 0 || maxGrade > MaxBatchDismantleGrade {
		return nil, ErrAction
	}
	bonus := h.dismantleBonusPct(s)
	remaining := make([]*Gear, 0, len(h.GearBag))
	ids := make([]int, 0, len(h.GearBag))
	totalEssence := 0
	var totalRefund Cost
	for _, g := range h.GearBag {
		if g == nil {
			continue
		}
		if g.Quality <= maxGrade && !h.isGearEquipped(g.Id) && !h.IsGearInPreset(g.Id) {
			ess, refund := dismantleYieldWithBonus(g, bonus)
			ids = append(ids, g.Id)
			totalEssence += ess
			totalRefund.Stone += refund.Stone
			totalRefund.Ore += refund.Ore
			continue
		}
		remaining = append(remaining, g)
	}
	// 在改动行囊前核对整批，最后一件也被保护时仍应提示重新确认。
	if preview != nil {
		if len(ids) == 0 || len(ids) > MaxGearBag || len(ids) != len(preview.IDs) ||
			totalRefund.Stone != preview.Stone || totalRefund.Ore != preview.Iron || totalEssence != preview.Essence {
			return nil, ErrStaleState
		}
		slices.Sort(ids)
		previous := 0
		for i, id := range ids {
			if id <= previous || id != preview.IDs[i] {
				return nil, ErrStaleState
			}
			previous = id
		}
	}
	if len(ids) == 0 {
		return nil, ErrUnavailable
	}
	// 预览按每件应得数确认，入账及事件按当前库存剩余容量计算。
	totalEssence = stockGain(h.Essence, totalEssence)
	totalRefund = totalRefund.cappedByStock(s.Res)
	h.GearBag = remaining
	h.Essence += totalEssence
	evs := []Ev{
		{K: "batch_dismantle", N: len(ids), V: totalEssence},
		{K: "hero_essence", N: totalEssence},
	}
	return append(evs, s.gain(totalRefund)...), nil
}

// ascendGear 在器室将一件 +5 灵宝(Quality == 3 && Enhance == 5)蜕变为真正的仙器(Quality = 4)；
// 消耗 180 器魂、1200 灵石与 2 份七彩莲(零游戏币)，保留槽位、五行、+5 强化、灵纹附魔与既有词条，主属性升至仙器阶，
// 副词条不足 3 条时额外掷出 1 条不重复仙器副词条，已有 3 条时将评分最低的一条词条进阶 +1 档。
func (h *Hero) ascendGear(s *Sect, id int) ([]Ev, error) {
	if h.Cave[RoomForge] < 1 {
		return nil, ErrUnavailable
	}
	_, g := h.gearByID(id)
	if g == nil {
		return nil, ErrAction
	}
	if g.Quality != 3 || g.Enhance != MaxGearEnhance {
		return nil, ErrUnavailable
	}
	if h.Essence < AscendEssenceCost || s.Res.Stone < AscendStoneCost || s.Rare[AscendRareKey] < AscendRareCount {
		return nil, ErrCost
	}
	if err := s.pay(Cost{Stone: AscendStoneCost}); err != nil {
		return nil, err
	}
	h.Essence -= AscendEssenceCost
	s.Rare[AscendRareKey] -= AscendRareCount
	if s.Rare[AscendRareKey] == 0 {
		delete(s.Rare, AscendRareKey)
	}

	g.Quality = 4
	immortalBase := gearBaseAffix(g.Slot, g.Realm, 4)
	if g.Base.Stat == "" || g.Base.Stat == immortalBase.Stat {
		g.Base = GearAffix{Stat: immortalBase.Stat, Val: max(g.Base.Val, immortalBase.Val)}
	} else {
		g.Base.Val = max(g.Base.Val, immortalBase.Val)
	}

	if len(g.Affixes) < 3 {
		existing := make([]string, 0, len(g.Affixes))
		for _, af := range g.Affixes {
			existing = append(existing, af.Stat)
		}
		bonus := rollGearAffixesExcludingStats(&s.Rng, g.Realm, 4, 1, existing)
		if len(bonus) > 0 {
			g.Affixes = append(g.Affixes, bonus[0])
		}
	} else {
		minIdx := 0
		minScore := affixScore(g.Affixes[0], g.Enhance)
		for i := 1; i < len(g.Affixes); i++ {
			if sc := affixScore(g.Affixes[i], g.Enhance); sc < minScore {
				minScore = sc
				minIdx = i
			}
		}
		target := &g.Affixes[minIdx]
		r := min(max(g.Realm, 0), MaxRealm)
		upgraded := false
		for _, spec := range gearAffixPool {
			if spec.stat == target.Stat {
				_, hi3 := spec.roll(r, 3)
				lo4, hi4 := spec.roll(r, 4)
				step := max(hi4-hi3, 1)
				target.Val = max(target.Val+step, lo4)
				upgraded = true
				break
			}
		}
		if !upgraded {
			target.Val++
		}
	}

	h.AscendedGears = min(max(h.AscendedGears, 0), math.MaxInt-1) + 1
	return []Ev{
		{K: "res", S: "stone", N: -AscendStoneCost},
		{K: "hero_essence", N: -AscendEssenceCost},
		{K: "rare", S: AscendRareKey, N: -AscendRareCount},
		{K: "gear_ascend", S: g.Slot, N: g.Id, V: g.Quality},
	}, nil
}

// RollGuaranteedGearDrop 必定掉落一件不低于 minQuality 品质的本命法器(如太初星君首通必掉灵宝/仙器)；行囊满时自动熔炼为器魂。
func (h *Hero) RollGuaranteedGearDrop(s *Sect, realm, minQuality int) []Ev {
	if h == nil || s == nil {
		return nil
	}
	r := min(max(realm, 0), MaxRealm)
	minQ := min(max(minQuality, 0), EquipQualities-1)
	level := min(max(r*2+2, 1), MaxRoomLevel)
	odds := ForgeQualityOdds(level, RareLotus)
	quality := max(pickWeighted(&s.Rng, odds[:]), minQ)
	slot := EquipSlots[s.Rng.Intn(len(EquipSlots))]
	g := rollGear(&s.Rng, slot, r, quality)

	if len(h.GearBag) >= MaxGearBag {
		essence, _ := DismantleYield(g)
		h.Essence += essence
		return []Ev{
			{K: "hero_gear_overflow", S: g.Slot, N: essence, V: g.Quality},
			{K: "hero_essence", N: essence},
		}
	}
	h.NextGear++
	g.Id = h.NextGear
	h.GearBag = append(h.GearBag, g)
	return []Ev{{K: "hero_gear_drop", S: g.Slot, N: g.Id, V: g.Quality}}
}

// RollGearDrop 在战胜强敌、首领、周天试炼或问心阶后按档位抽取法器掉落；行囊满时自动熔炼为器魂，绝不报错。
func (h *Hero) RollGearDrop(s *Sect, realm int, tier string) []Ev {
	return h.rollGearDrop(s, realm, tier, 0)
}

// 路引终赏沿用首领的灵芝权重，生成法器前才对抽中的品质保底。
func (h *Hero) rollGearDrop(s *Sect, realm int, tier string, minQuality int) []Ev {
	if h == nil || s == nil {
		return nil
	}
	chance := 0
	catalyst := ""
	switch tier {
	case NodeBoss:
		chance = 100
		catalyst = RareLingzhi
	case NodeElite:
		chance = 60
		catalyst = RareFruit
	case NodeCombat:
		chance = 35
	default:
		return nil
	}
	if !s.Rng.Chance(chance) {
		return nil
	}
	r := min(max(realm, 0), MaxRealm)
	level := min(max(r*2+2, 1), MaxRoomLevel)
	odds := ForgeQualityOdds(level, catalyst)
	quality := max(pickWeighted(&s.Rng, odds[:]), minQuality)
	slot := EquipSlots[s.Rng.Intn(len(EquipSlots))]
	g := rollGear(&s.Rng, slot, r, quality)

	if !h.canStoreGear() {
		essence, _ := DismantleYield(g)
		essence = stockGain(h.Essence, essence)
		if essence == 0 {
			return nil
		}
		h.Essence += essence
		return []Ev{
			{K: "hero_gear_overflow", S: g.Slot, N: essence, V: g.Quality},
			{K: "hero_essence", N: essence},
		}
	}
	h.NextGear++
	g.Id = h.NextGear
	h.GearBag = append(h.GearBag, g)
	return []Ev{{K: "hero_gear_drop", S: g.Slot, N: g.Id, V: g.Quality}}
}

// EquipRulesOf 返回本命法器系统的完整规则。
func EquipRulesOf() EquipRules {
	odds := make(map[string][][EquipQualities]int, len(equipCatalysts))
	for _, cat := range equipCatalysts {
		levels := make([][EquipQualities]int, 0, MaxRoomLevel)
		for lv := 1; lv <= MaxRoomLevel; lv++ {
			levels = append(levels, ForgeQualityOdds(lv, cat.Key))
		}
		odds[cat.Key] = levels
	}
	sets := make([]EquipSetRule, Elements)
	copy(sets, equipSetRules[:])
	enhanceCosts := make([][]EquipEnhanceCost, EquipQualities)
	for q := range EquipQualities {
		steps := make([]EquipEnhanceCost, MaxGearEnhance)
		for lv := range MaxGearEnhance {
			ess, cost := EnhanceGearCost(q, lv)
			steps[lv] = EquipEnhanceCost{Essence: ess, Cost: cost}
		}
		enhanceCosts[q] = steps
	}
	forgeCount := min(MaxRealm+1, len(forgeGearCosts))
	return EquipRules{
		Slots:                slices.Clone(EquipSlots),
		Qualities:            EquipQualities,
		MaxBag:               MaxGearBag,
		MaxEnhance:           MaxGearEnhance,
		EnhancePct:           EnhancePctPerLevel,
		EnhanceCosts:         enhanceCosts,
		ForgeCosts:           slices.Clone(forgeGearCosts[:forgeCount]),
		ReforgeEssence:       slices.Clone(reforgeEssence[:]),
		ReforgeStone:         slices.Clone(reforgeStone[:]),
		ReforgeLockEssPct:    ReforgeLockEssencePct,
		ReforgeLockStnPct:    ReforgeLockStonePct,
		DismantleEssence:     slices.Clone(dismantleEssence[:]),
		Catalysts:            slices.Clone(equipCatalysts),
		Odds:                 odds,
		Sets:                 sets,
		EnchantMinForge:      EnchantMinForge,
		EnchantEssence:       EnchantEssenceCost,
		EnchantStone:         EnchantStoneCost,
		EnchantRare:          EnchantRareKey,
		EnchantScore:         EnchantScoreBonus,
		Enchants:             slices.Clone(GearEnchants),
		InheritStonePerLevel: InheritStonePerLevel,
		AscendEssence:        AscendEssenceCost,
		AscendStone:          AscendStoneCost,
		AscendRare:           AscendRareKey,
		AscendRareCount:      AscendRareCount,
	}
}
