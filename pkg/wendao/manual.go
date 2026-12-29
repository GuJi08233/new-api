package wendao

import (
	"math"
	"slices"
	"strings"
	"unicode"
	"unicode/utf8"
)

// 宗门藏经楼自创秘卷：主殿 4 级解锁，最多编纂 3 部镇派秘卷（每部须属不同流派），
// 每部可研习精进至 5 级，全宗共享永久增益。编纂与研习前均先结算到当前时刻(Sect.Tick)，
// 确保增益绝不倒推生效。秘卷仅消耗宗门资源与灵药，绝不消耗也不发放游戏币。

const (
	ManualMinHall      = 4
	MaxSectManuals     = 3
	MaxManualLevel     = 5
	MaxManualNameRunes = 10

	ManualSchoolSword   = "sword"   // 剑道秘卷：大比/论剑/远征弟子战力 +4% * Level
	ManualSchoolAlchemy = "alchemy" // 丹道秘卷：宗门丹房双倍出丹 +3% * Level，洞府丹室品质 +2 * Level
	ManualSchoolBody    = "body"    // 体道秘卷：历练成功率 +3% * Level，受伤时长 -8% * Level
	ManualSchoolSpirit  = "spirit"  // 灵道秘卷：全宗弟子修炼速度 +5% * Level
	ManualSchoolArray   = "array"   // 阵道秘卷：全建筑灵石/灵草/玄铁产出 +4% * Level

	manualSwordCombatPer      = 4
	manualAlchemyDoublePer    = 3
	manualAlchemyQualityPer   = 2
	manualBodyMissionPer      = 3
	manualBodyInjuryReducePer = 8
	manualSpiritCultPer       = 5
	manualArrayProdPer        = 4
)

// ManualSchools 是五种秘卷流派的固定顺序。
var ManualSchools = []string{
	ManualSchoolSword,
	ManualSchoolAlchemy,
	ManualSchoolBody,
	ManualSchoolSpirit,
	ManualSchoolArray,
}

// SectManual 是一部藏经楼自创镇派秘卷。
type SectManual struct {
	Id     int    `json:"id"`
	Name   string `json:"name"`   // <= 10 runes
	School string `json:"school"` // "sword" | "alchemy" | "body" | "spirit" | "array"
	Level  int    `json:"level"`  // 1..5
	Author string `json:"author,omitempty"`
}

// ManualCost 是编纂或研习精进一部秘卷的花费(资源 + 4~5 级灵药，零游戏币)。
type ManualCost struct {
	Cost
	Rare  string `json:"rare,omitempty"`
	RareN int    `json:"rare_n,omitempty"`
}

var manualCosts = [MaxManualLevel + 1]ManualCost{
	{},
	{Cost: Cost{Stone: 600, Ore: 200, Rep: 80}},
	{Cost: Cost{Stone: 1200, Ore: 400, Rep: 140}},
	{Cost: Cost{Stone: 2400, Ore: 800, Rep: 240}},
	{Cost: Cost{Stone: 4500, Ore: 1400, Rep: 380}, Rare: RareFruit, RareN: 2},
	{Cost: Cost{Stone: 8000, Ore: 2400, Rep: 600}, Rare: RareLingzhi, RareN: 2},
}

// ManualAuthorCost 返回编纂一部新秘卷(1 级)的花费。
func ManualAuthorCost() ManualCost {
	return manualCosts[1]
}

// ManualUpgradeCost 返回把秘卷研习精进到 nextLevel(2..5)的花费，越界返回空值。
func ManualUpgradeCost(nextLevel int) ManualCost {
	if nextLevel < 2 || nextLevel > MaxManualLevel {
		return ManualCost{}
	}
	return manualCosts[nextLevel]
}

// ManualBonuses 是宗门全部已创秘卷汇总后的实时增益快照。
type ManualBonuses struct {
	CombatPct       int `json:"combat_pct,omitempty"`
	DoublePillPct   int `json:"double_pill_pct,omitempty"`
	AlchemyScore    int `json:"alchemy_score,omitempty"`
	MissionPct      int `json:"mission_pct,omitempty"`
	InjuryReducePct int `json:"injury_reduce_pct,omitempty"`
	CultivatePct    int `json:"cultivate_pct,omitempty"`
	ProdPct         int `json:"prod_pct,omitempty"`
}

// ManualView 是页面展示用的单部镇派秘卷状态。
type ManualView struct {
	Id       int           `json:"id"`
	Name     string        `json:"name"`
	School   string        `json:"school"`
	Level    int           `json:"level"`
	Author   string        `json:"author,omitempty"`
	Bonus    ManualBonuses `json:"bonus"`
	NextCost *ManualCost   `json:"next_cost,omitempty"`
}

// ManualSchoolRule 描述一个秘卷流派每级的增益规则，供 sectInfo 下发前端。
type ManualSchoolRule struct {
	School       string `json:"school"`
	PrimaryPer   int    `json:"primary_per"`
	SecondaryPer int    `json:"secondary_per,omitempty"`
}

// ManualRules 是藏经楼自创秘卷的规则总表。
type ManualRules struct {
	MinHall      int                `json:"min_hall"`
	MaxManuals   int                `json:"max_manuals"`
	MaxLevel     int                `json:"max_level"`
	MaxNameRunes int                `json:"max_name_runes"`
	AuthorCost   ManualCost         `json:"author_cost"`
	UpgradeCosts []ManualCost       `json:"upgrade_costs"`
	Schools      []ManualSchoolRule `json:"schools"`
}

// ManualRulesOf 返回藏经楼自创秘卷的规则配置。
func ManualRulesOf() ManualRules {
	upgrades := make([]ManualCost, 0, MaxManualLevel-1)
	for lv := 2; lv <= MaxManualLevel; lv++ {
		upgrades = append(upgrades, ManualUpgradeCost(lv))
	}
	return ManualRules{
		MinHall:      ManualMinHall,
		MaxManuals:   MaxSectManuals,
		MaxLevel:     MaxManualLevel,
		MaxNameRunes: MaxManualNameRunes,
		AuthorCost:   ManualAuthorCost(),
		UpgradeCosts: upgrades,
		Schools: []ManualSchoolRule{
			{School: ManualSchoolSword, PrimaryPer: manualSwordCombatPer},
			{School: ManualSchoolAlchemy, PrimaryPer: manualAlchemyDoublePer, SecondaryPer: manualAlchemyQualityPer},
			{School: ManualSchoolBody, PrimaryPer: manualBodyMissionPer, SecondaryPer: manualBodyInjuryReducePer},
			{School: ManualSchoolSpirit, PrimaryPer: manualSpiritCultPer},
			{School: ManualSchoolArray, PrimaryPer: manualArrayProdPer},
		},
	}
}

func isValidManualSchool(school string) bool {
	return slices.Contains(ManualSchools, school)
}

func manualBonusesFor(school string, level int) ManualBonuses {
	lv := min(max(level, 0), MaxManualLevel)
	if lv < 1 {
		return ManualBonuses{}
	}
	switch school {
	case ManualSchoolSword:
		return ManualBonuses{CombatPct: manualSwordCombatPer * lv}
	case ManualSchoolAlchemy:
		return ManualBonuses{
			DoublePillPct: manualAlchemyDoublePer * lv,
			AlchemyScore:  manualAlchemyQualityPer * lv,
		}
	case ManualSchoolBody:
		return ManualBonuses{
			MissionPct:      manualBodyMissionPer * lv,
			InjuryReducePct: manualBodyInjuryReducePer * lv,
		}
	case ManualSchoolSpirit:
		return ManualBonuses{CultivatePct: manualSpiritCultPer * lv}
	case ManualSchoolArray:
		return ManualBonuses{ProdPct: manualArrayProdPer * lv}
	default:
		return ManualBonuses{}
	}
}

func cleanManualName(raw string) (string, bool) {
	if !utf8.ValidString(raw) {
		return "", false
	}
	name := strings.TrimSpace(raw)
	if name == "" || utf8.RuneCountInString(name) > MaxManualNameRunes {
		return "", false
	}
	visible := false
	for _, r := range raw {
		if r == utf8.RuneError || unicode.IsControl(r) || unicode.Is(unicode.Bidi_Control, r) {
			return "", false
		}
		// 允许组合标记和连接符，但它们单独不能构成可见的名号。
		if !visible && !unicode.Is(unicode.Other_Default_Ignorable_Code_Point, r) {
			visible = unicode.In(r, unicode.L, unicode.N, unicode.P, unicode.S)
		}
	}
	if !visible {
		return "", false
	}
	return name, true
}

// normalizeManuals 返回保留秘卷的最大编号，缺失或重复的编号由宗门统一补发。
func (s *Sect) normalizeManuals() int {
	if len(s.Manuals) == 0 {
		return 0
	}
	maxId := 0
	seenSchools := map[string]bool{}
	seenIds := map[int]bool{}
	cleaned := make([]*SectManual, 0, min(len(s.Manuals), MaxSectManuals))
	for _, m := range s.Manuals {
		if m == nil || !isValidManualSchool(m.School) || seenSchools[m.School] {
			continue
		}
		m.Level = min(max(m.Level, 1), MaxManualLevel)
		if m.Id <= 0 || seenIds[m.Id] {
			m.Id = 0
		}
		maxId = max(maxId, m.Id)
		seenSchools[m.School] = true
		seenIds[m.Id] = true
		cleaned = append(cleaned, m)
		if len(cleaned) >= MaxSectManuals {
			break
		}
	}
	s.Manuals = cleaned
	return maxId
}

func (s *Sect) manualsUnlocked() bool {
	return s != nil && s.Buildings[BuildingHall] >= ManualMinHall
}

// ManualCount 返回宗门已编纂的镇派秘卷数量(0..3)。
func (s *Sect) ManualCount() int { return len(s.activeManuals()) }

// 只读快照与旧档整理使用相同的流派去重与数量限制，不给缺失等级补进度。
func (s *Sect) activeManuals() []*SectManual {
	if !s.manualsUnlocked() {
		return nil
	}
	var active []*SectManual
	for _, m := range s.Manuals {
		if m == nil || m.Level < 1 || !isValidManualSchool(m.School) || slices.ContainsFunc(active, func(prev *SectManual) bool { return prev.School == m.School }) {
			continue
		}
		active = append(active, m)
		if len(active) == MaxSectManuals {
			break
		}
	}
	return active
}

// ManualTotalLevel 藏经总重随编纂、精进即时变化，不单独存档。
func (s *Sect) ManualTotalLevel() int {
	total := 0
	for _, m := range s.activeManuals() {
		total += min(m.Level, MaxManualLevel)
	}
	return min(total, MaxSectManuals*MaxManualLevel)
}

// ManualBonuses 返回宗门全部镇派秘卷合并后的实时增益快照。
func (s *Sect) ManualBonuses() ManualBonuses {
	var total ManualBonuses
	for _, m := range s.activeManuals() {
		b := manualBonusesFor(m.School, m.Level)
		total.CombatPct += b.CombatPct
		total.DoublePillPct += b.DoublePillPct
		total.AlchemyScore += b.AlchemyScore
		total.MissionPct += b.MissionPct
		total.InjuryReducePct += b.InjuryReducePct
		total.CultivatePct += b.CultivatePct
		total.ProdPct += b.ProdPct
	}
	return total
}

// ManualAlchemyQuality 返回丹道秘卷给洞府丹室提供的品质分加成(+2*Level)，未编纂丹道秘卷时为 0。
func (s *Sect) ManualAlchemyQuality() int {
	return s.ManualBonuses().AlchemyScore
}

// injuryDuration 按体道秘卷的伤势恢复加成(-8%*Level)折算弟子受伤时长(秒)。
func (s *Sect) injuryDuration(base int64) int64 {
	return reducedInjuryDuration(base, s.ManualBonuses().InjuryReducePct)
}

func reducedInjuryDuration(base int64, reducePct int) int64 {
	if base <= 0 {
		return 0
	}
	reduce := min(max(reducePct, 0), 80)
	if reduce <= 0 {
		return base
	}
	return max(int64(60), int64(math.Round(float64(base)*float64(100-reduce)/100)))
}

func (s *Sect) authorManual(rawName, school string) ([]Ev, error) {
	if !isValidManualSchool(school) {
		return nil, ErrAction
	}
	name, ok := cleanManualName(rawName)
	if !ok {
		return nil, ErrAction
	}
	if !s.manualsUnlocked() || len(s.Manuals) >= MaxSectManuals || !s.canAllocateIds(1) {
		return nil, ErrUnavailable
	}
	for _, m := range s.Manuals {
		if m != nil && m.School == school {
			return nil, ErrUnavailable
		}
	}
	cost := ManualAuthorCost()
	if err := s.pay(cost.Cost); err != nil {
		return nil, err
	}
	evs := s.spent(cost.Cost)
	m := &SectManual{
		Id:     s.NextId,
		Name:   name,
		School: school,
		Level:  1,
	}
	s.NextId++
	s.Manuals = append(s.Manuals, m)
	return append(evs, Ev{K: "manual_author", S: school, N: 1}), nil
}

func (s *Sect) upgradeManual(id, expectedLevel int) ([]Ev, error) {
	if id <= 0 {
		return nil, ErrAction
	}
	if !s.manualsUnlocked() {
		return nil, ErrUnavailable
	}
	if expectedLevel < 1 || expectedLevel >= MaxManualLevel {
		return nil, ErrStaleState
	}
	var target *SectManual
	for _, m := range s.Manuals {
		if m != nil && m.Id == id {
			target = m
			break
		}
	}
	if target == nil {
		return nil, ErrAction
	}
	if target.Level != expectedLevel {
		return nil, ErrStaleState
	}
	next := target.Level + 1
	cost := ManualUpgradeCost(next)
	if cost.Rare != "" && s.Rare[cost.Rare] < cost.RareN {
		return nil, ErrCost
	}
	if err := s.pay(cost.Cost); err != nil {
		return nil, err
	}
	evs := s.spent(cost.Cost)
	if cost.Rare != "" {
		s.Rare[cost.Rare] -= cost.RareN
		evs = append(evs, Ev{K: "rare", S: cost.Rare, N: -cost.RareN})
	}
	target.Level = next
	return append(evs, Ev{K: "manual_upgrade", S: target.School, N: next}), nil
}

func (s *Sect) manualsView() []ManualView {
	if !s.manualsUnlocked() {
		return []ManualView{}
	}
	active := s.activeManuals()
	views := make([]ManualView, 0, len(active))
	for _, m := range active {
		lv := min(max(m.Level, 1), MaxManualLevel)
		mv := ManualView{
			Id:     m.Id,
			Name:   m.Name,
			School: m.School,
			Level:  lv,
			Author: m.Author,
			Bonus:  manualBonusesFor(m.School, lv),
		}
		if lv < MaxManualLevel {
			cost := ManualUpgradeCost(lv + 1)
			mv.NextCost = &cost
		}
		views = append(views, mv)
	}
	return views
}
