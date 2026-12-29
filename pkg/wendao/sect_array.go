package wendao

// 宗门护山大阵：主殿 3 级解锁，最高 5 级，分五行阵势(金、木、水、火、土)。
// 同一时刻仅激活一种五行阵势，切换阵势有 1 小时冷却；开启、升级与切换前均先结算到当前时刻(Sect.Tick)，
// 确保阵法增益绝不倒推生效。护山大阵只消耗宗门资源与灵药，绝不消耗也不发放游戏币。

const (
	GrandArrayMinHall        = 3
	GrandArrayMaxLevel       = 5
	GrandArraySwitchCooldown = 3600 // 1 小时切换冷却

	GrandArrayMetal = 0 // 庚金剑阵
	GrandArrayWood  = 1 // 乙木生息阵
	GrandArrayWater = 2 // 癸水聚灵阵
	GrandArrayFire  = 3 // 离火炼丹阵
	GrandArrayEarth = 4 // 戊土厚德阵

	grandArrayMetalCombatPer  = 5 // 庚金剑阵：大比/论剑战力 +5%*Level
	grandArrayMetalMissionPer = 2 // 庚金剑阵：历练成功率 +2%*Level
	grandArrayWoodHerbPer     = 6 // 乙木生息阵：灵田建筑产灵草 +6%*Level
	grandArrayWoodGardenPer   = 6 // 乙木生息阵：手种灵田收成 +6%*Level
	grandArrayWaterCultPer    = 6 // 癸水聚灵阵：全宗弟子修炼速度 +6%*Level
	grandArrayFireDoublePer   = 3 // 离火炼丹阵：宗门丹房双倍出丹 +3%*Level
	grandArrayFireQualityPer  = 3 // 离火炼丹阵：洞府丹室品质分 +3*Level
	grandArrayEarthProdPer    = 6 // 戊土厚德阵：灵石与玄铁建筑产出 +6%*Level
	grandArrayEarthOutpostPer = 4 // 戊土厚德阵：下院产出 +4%*Level
)

// GrandArray 记录宗门护山大阵的等级、当前五行阵势与下次可切换时间。
type GrandArray struct {
	Level    int   `json:"level"`               // 0..5
	Element  int   `json:"element"`             // 0 金, 1 木, 2 水, 3 火, 4 土
	SwitchAt int64 `json:"switch_at,omitempty"` // 切换冷却截止时间戳
}

// GrandArrayCost 是开启或升级护山大阵一阶的花费(资源 + 4~5 级灵药，零游戏币)。
type GrandArrayCost struct {
	Cost
	Rare  string `json:"rare,omitempty"`
	RareN int    `json:"rare_n,omitempty"`
}

var grandArrayCosts = [GrandArrayMaxLevel + 1]GrandArrayCost{
	{},
	{Cost: Cost{Stone: 800, Ore: 200, Rep: 60}},
	{Cost: Cost{Stone: 1800, Ore: 450, Rep: 120}},
	{Cost: Cost{Stone: 3600, Ore: 900, Rep: 240}},
	{Cost: Cost{Stone: 6800, Ore: 1600, Rep: 420}, Rare: RareFruit, RareN: 2},
	{Cost: Cost{Stone: 12000, Ore: 2800, Rep: 700}, Rare: RareLingzhi, RareN: 2},
}

// GrandArrayUpgradeCost 返回护山大阵升到 nextLevel(1..5)的花费，越界返回空值。
func GrandArrayUpgradeCost(nextLevel int) GrandArrayCost {
	if nextLevel < 1 || nextLevel > GrandArrayMaxLevel {
		return GrandArrayCost{}
	}
	return grandArrayCosts[nextLevel]
}

// GrandArrayBonuses 是护山大阵当前生效五行阵势的实时增益快照。
type GrandArrayBonuses struct {
	CombatPct     int `json:"combat_pct,omitempty"`
	MissionPct    int `json:"mission_pct,omitempty"`
	HerbProdPct   int `json:"herb_prod_pct,omitempty"`
	GardenYield   int `json:"garden_yield,omitempty"`
	CultivatePct  int `json:"cultivate_pct,omitempty"`
	DoublePillPct int `json:"double_pill_pct,omitempty"`
	AlchemyScore  int `json:"alchemy_score,omitempty"`
	StoneOrePct   int `json:"stone_ore_pct,omitempty"`
	OutpostPct    int `json:"outpost_pct,omitempty"`
}

// GrandArrayView 是页面展示用的护山大阵状态。
type GrandArrayView struct {
	Level          int                `json:"level"`
	MaxLevel       int                `json:"max_level"`
	MinHall        int                `json:"min_hall"`
	Unlocked       bool               `json:"unlocked"`
	Element        int                `json:"element"`
	SwitchAt       int64              `json:"switch_at,omitempty"`
	SwitchCooldown int64              `json:"switch_cooldown"`
	Bonus          GrandArrayBonuses  `json:"bonus"`
	NextCost       *GrandArrayCost    `json:"next_cost,omitempty"`
	NextBonus      *GrandArrayBonuses `json:"next_bonus,omitempty"`
}

// GrandArrayStanceRule 描述单个五行阵势每级的加成规则，供 sectInfo 下发前端。
type GrandArrayStanceRule struct {
	Element      int    `json:"element"`
	Key          string `json:"key"`
	PrimaryPer   int    `json:"primary_per"`
	SecondaryPer int    `json:"secondary_per,omitempty"`
}

// GrandArrayRules 是护山大阵规则总表。
type GrandArrayRules struct {
	MinHall        int                    `json:"min_hall"`
	MaxLevel       int                    `json:"max_level"`
	SwitchCooldown int64                  `json:"switch_cooldown"`
	Costs          []GrandArrayCost       `json:"costs"`
	Stances        []GrandArrayStanceRule `json:"stances"`
}

// GrandArrayRulesOf 返回护山大阵规则配置。
func GrandArrayRulesOf() GrandArrayRules {
	costs := make([]GrandArrayCost, 0, GrandArrayMaxLevel)
	for lv := 1; lv <= GrandArrayMaxLevel; lv++ {
		costs = append(costs, GrandArrayUpgradeCost(lv))
	}
	return GrandArrayRules{
		MinHall:        GrandArrayMinHall,
		MaxLevel:       GrandArrayMaxLevel,
		SwitchCooldown: GrandArraySwitchCooldown,
		Costs:          costs,
		Stances: []GrandArrayStanceRule{
			{Element: GrandArrayMetal, Key: "metal", PrimaryPer: grandArrayMetalCombatPer, SecondaryPer: grandArrayMetalMissionPer},
			{Element: GrandArrayWood, Key: "wood", PrimaryPer: grandArrayWoodHerbPer, SecondaryPer: grandArrayWoodGardenPer},
			{Element: GrandArrayWater, Key: "water", PrimaryPer: grandArrayWaterCultPer},
			{Element: GrandArrayFire, Key: "fire", PrimaryPer: grandArrayFireDoublePer, SecondaryPer: grandArrayFireQualityPer},
			{Element: GrandArrayEarth, Key: "earth", PrimaryPer: grandArrayEarthProdPer, SecondaryPer: grandArrayEarthOutpostPer},
		},
	}
}

func grandArrayBonusesFor(level, element int) GrandArrayBonuses {
	level = min(max(level, 0), GrandArrayMaxLevel)
	if level < 1 {
		return GrandArrayBonuses{}
	}
	switch element {
	case GrandArrayMetal:
		return GrandArrayBonuses{
			CombatPct:  grandArrayMetalCombatPer * level,
			MissionPct: grandArrayMetalMissionPer * level,
		}
	case GrandArrayWood:
		return GrandArrayBonuses{
			HerbProdPct: grandArrayWoodHerbPer * level,
			GardenYield: grandArrayWoodGardenPer * level,
		}
	case GrandArrayWater:
		return GrandArrayBonuses{
			CultivatePct: grandArrayWaterCultPer * level,
		}
	case GrandArrayFire:
		return GrandArrayBonuses{
			DoublePillPct: grandArrayFireDoublePer * level,
			AlchemyScore:  grandArrayFireQualityPer * level,
		}
	case GrandArrayEarth:
		return GrandArrayBonuses{
			StoneOrePct: grandArrayEarthProdPer * level,
			OutpostPct:  grandArrayEarthOutpostPer * level,
		}
	default:
		return GrandArrayBonuses{}
	}
}

// GrandArrayLevel 返回宗门护山大阵当前等级(0..5)，未开宗或未开启为 0。
func (s *Sect) GrandArrayLevel() int {
	if s == nil || !s.IsFounded() || s.GrandArray == nil {
		return 0
	}
	return min(max(s.GrandArray.Level, 0), GrandArrayMaxLevel)
}

// GrandArrayElement 返回护山大阵当前选中的五行阵势(0..4)。
func (s *Sect) GrandArrayElement() int {
	if s == nil || s.GrandArray == nil || s.GrandArray.Element < 0 || s.GrandArray.Element >= Elements {
		return GrandArrayMetal
	}
	return s.GrandArray.Element
}

// GrandArrayBonuses 返回当前生效护山大阵的实时增益(等级 0 时全为 0)。
func (s *Sect) GrandArrayBonuses() GrandArrayBonuses {
	level := s.GrandArrayLevel()
	if level < 1 {
		return GrandArrayBonuses{}
	}
	return grandArrayBonusesFor(level, s.GrandArrayElement())
}

// ArrayAlchemyQuality 返回离火炼丹阵给洞府丹室提供的品质分加成(+3*Level)，未激活离火阵时为 0。
func (s *Sect) ArrayAlchemyQuality() int {
	return s.GrandArrayBonuses().AlchemyScore
}

func (s *Sect) upgradeArray() ([]Ev, error) {
	if !s.IsFounded() || s.Buildings[BuildingHall] < GrandArrayMinHall {
		return nil, ErrUnavailable
	}
	cur := s.GrandArrayLevel()
	if cur >= GrandArrayMaxLevel {
		return nil, ErrUnavailable
	}
	next := cur + 1
	cost := GrandArrayUpgradeCost(next)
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
	if s.GrandArray == nil {
		s.GrandArray = &GrandArray{}
	}
	s.GrandArray.Level = next
	return append(evs, Ev{K: "grand_array", N: next}), nil
}

func (s *Sect) switchArray(element int, now int64) ([]Ev, error) {
	if element < 0 || element >= Elements {
		return nil, ErrAction
	}
	if !s.IsFounded() || s.GrandArrayLevel() < 1 {
		return nil, ErrUnavailable
	}
	if s.clockAhead(now) || element == s.GrandArrayElement() || now < s.GrandArray.SwitchAt {
		return nil, ErrUnavailable
	}
	s.GrandArray.Element = element
	s.GrandArray.SwitchAt = now + GrandArraySwitchCooldown
	return []Ev{{K: "grand_array_stance", N: element}}, nil
}

func (s *Sect) grandArrayView() GrandArrayView {
	level := s.GrandArrayLevel()
	element := s.GrandArrayElement()
	var switchAt int64
	if s.GrandArray != nil {
		switchAt = s.GrandArray.SwitchAt
	}
	v := GrandArrayView{
		Level:          level,
		MaxLevel:       GrandArrayMaxLevel,
		MinHall:        GrandArrayMinHall,
		Unlocked:       s.IsFounded() && s.Buildings[BuildingHall] >= GrandArrayMinHall,
		Element:        element,
		SwitchAt:       switchAt,
		SwitchCooldown: GrandArraySwitchCooldown,
		Bonus:          grandArrayBonusesFor(level, element),
	}
	if level < GrandArrayMaxLevel {
		cost := GrandArrayUpgradeCost(level + 1)
		nextBonus := grandArrayBonusesFor(level+1, element)
		v.NextCost = &cost
		v.NextBonus = &nextBonus
	}
	return v
}
