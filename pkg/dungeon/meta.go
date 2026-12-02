package dungeon

// 兼容旧版深渊远征存档迁移的局外元数据与常量。

// ClassCosts 是解锁各流派要花的魂晶，剑士一开始就有。
var ClassCosts = map[string]int{ClassWarrior: 0, ClassMage: 40, ClassRanger: 80}

// TalentDef 是一种天赋：Costs[i] 是升到第 i+1 级要花的魂晶。
type TalentDef struct {
	Id    string `json:"id"`
	Costs []int  `json:"costs"`
}

// Talents 是所有天赋，按排列顺序供存档迁回道韵计算使用。
var Talents = []TalentDef{
	{Id: TalentVitality, Costs: []int{20, 40, 60}},
	{Id: TalentPurse, Costs: []int{15, 30}},
	{Id: TalentDrill, Costs: []int{30, 60}},
	{Id: TalentPotion, Costs: []int{40}},
	{Id: TalentMedic, Costs: []int{40}},
	{Id: TalentHaggle, Costs: []int{50}},
	{Id: TalentRelic, Costs: []int{80}},
}

// ClassRecord 是一个流派在旧版无尽远征里的战绩。
type ClassRecord struct {
	Runs      int `json:"runs"`
	Wins      int `json:"wins"`
	Cleared   int `json:"cleared"`
	BestFloor int `json:"best_floor"`
	BestActs  int `json:"best_acts"`
}

// Meta 是旧版深渊远征里的局外存档，保留用于问道存档升级兼容。
type Meta struct {
	Crystals int                     `json:"crystals"`
	Earned   int                     `json:"earned"`
	Runs     int                     `json:"runs"`
	Wins     int                     `json:"wins"`
	Classes  []string                `json:"classes"`
	Talents  map[string]int          `json:"talents"`
	Records  map[string]*ClassRecord `json:"records"`
	Trials   map[string]int          `json:"trials"`
	Items    map[string]int          `json:"items"`
}
