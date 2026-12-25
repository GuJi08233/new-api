package wendao

import (
	"fmt"
	"math"
	"slices"
	"strconv"
	"time"

	"github.com/QuantumNous/new-api/pkg/doufa"
)

// 星渊无尽塔：每周轮换双词缀的终局无限爬塔挑战。通关第五章尾声(c5_epilogue)或问心阶达到 10 级后开放。
// 每周按服务器本地日期的 ISO 周重置本周层数并轮换 2 条不重复词缀，保留历史最高层数与累计通关层数。
// 普通层为 2 波高阶敌人，每 5 层为首领层轮换 6 位终局首领。每层每周首通奖励灵石、器魂与修为，
// 首领层额外必掉灵药、破境丹与本命法器。不发游戏币，且全部加成严格隔离在历练斗法中、不影响九幽秘境。

const (
	// TowerUnlockSteps 是通过问心阶级数解锁星渊无尽塔的门槛。
	TowerUnlockSteps = 10
	// TowerBossEvery 是每隔几层出现一次首领层。
	TowerBossEvery = 5
	// 每周最多扫荡至第 45 层。
	towerJumpCap = 45
	// towerLadderSize 是界面预览阶梯展示的层数窗口。
	towerLadderSize = 10
	// 灵石和器魂奖励都必须能用 int 表示，此上限也覆盖敌人强度的线性缩放。
	maxTowerFloor = min((math.MaxInt-80)/25, (math.MaxInt-12)/4)

	TowerAffixSwiftTide   = "swift_tide"   // 疾风魔潮：敌伤 +15%，主角移速 +12%、身法冷却 -10%
	TowerAffixIronBastion = "iron_bastion" // 铁壁镇渊：敌血 +25%，主角护心 +1、生命上限 +25
	TowerAffixEmberStorm  = "ember_storm"  // 炽焰狂澜：敌伤 +20%，主角伤害 +15%
	TowerAffixMirrorEcho  = "mirror_echo"  // 镜影叠生：敌血 +15% 敌伤 +10%，主角回灵 +15%、法术冷却 -10%
	TowerAffixStarGrace   = "star_grace"   // 星辰庇佑：敌血 +10%，主角伤害 +10%、攻速 +10%
)

// StarTower 记录主角在星渊无尽塔的每周进度与历史纪录。
type StarTower struct {
	Week       string   `json:"week"`                 // ISO 周，如 "2026-W52"
	Floor      int      `json:"floor"`                // 本周最高通关层数（0 表示尚未通关）
	BestFloor  int      `json:"best_floor,omitempty"` // 历史最高通关层数
	BestWeek   string   `json:"best_week,omitempty"`
	Affixes    []string `json:"affixes,omitempty"` // 本周轮换的 2 条词缀快照
	TotalClear int      `json:"total_clear,omitempty"`
}

// TowerAffixSpec 描述一条星渊周常词缀：对敌人的生命/伤害增幅百分比，以及对主角的斗法加成。
type TowerAffixSpec struct {
	Key      string     `json:"key"`
	HPBonus  int        `json:"hp_bonus,omitempty"`
	DmgBonus int        `json:"dmg_bonus,omitempty"`
	HeroMods doufa.Mods `json:"hero_mods"`
}

// TowerAffixSpecs 是全部 5 条周常词缀，每周按 ISO 周确定性抽取 2 条且绝不重复。
var TowerAffixSpecs = []TowerAffixSpec{
	{Key: TowerAffixSwiftTide, DmgBonus: 15, HeroMods: doufa.Mods{Speed: 12, Dodge: 10}},
	{Key: TowerAffixIronBastion, HPBonus: 25, HeroMods: doufa.Mods{Ward: 1, Vigor: 25}},
	{Key: TowerAffixEmberStorm, DmgBonus: 20, HeroMods: doufa.Mods{Damage: 15}},
	{Key: TowerAffixMirrorEcho, HPBonus: 15, DmgBonus: 10, HeroMods: doufa.Mods{Regen: 15, Focus: 10}},
	{Key: TowerAffixStarGrace, HPBonus: 10, HeroMods: doufa.Mods{Damage: 10, Haste: 10}},
}

// towerFoes 是普通层第二波的高阶敌人组合，与第一波地域守卫共同构成 2 波战斗。
var towerFoes = [][]string{
	{"abyss_guard", "void_walker"},
	{"nether_hound", "hungry_ghost"},
	{"soul_eater", "crystal_golem"},
	{"treant", "fox_guard"},
	{"abyss_guard", "soul_eater"},
	{"void_walker", "viper"},
	{"nether_hound", "soul_eater"},
	{"hungry_ghost", "crystal_golem"},
}

// towerBosses 是每 5 层依次轮换的 6 位星渊首领。
var towerBosses = []string{
	"flame_lord",
	"abyss_drake",
	"fox_emperor",
	"patriarch",
	"array_warden",
	"mirror_cultivator",
}

// TowerFloor 描述星渊无尽塔某一层的敌人、强度缩放、激活词缀与每周首通奖励。
type TowerFloor struct {
	Floor    int      `json:"floor"`
	Kind     string   `json:"kind"`
	Boss     bool     `json:"boss,omitempty"`
	Enemies  []string `json:"enemies"`
	HP       int      `json:"hp"`
	Dmg      int      `json:"dmg"`
	Affixes  []string `json:"affixes,omitempty"`
	Exp      int      `json:"exp"`
	Reward   Cost     `json:"reward"`
	Essence  int      `json:"essence"`
	Pill     string   `json:"pill,omitempty"`
	Rare     string   `json:"rare,omitempty"`
	GearDrop bool     `json:"gear_drop,omitempty"`
}

// StarTowerView 是返回给前端的星渊无尽塔视图。
type StarTowerView struct {
	Unlocked    bool         `json:"unlocked"`
	Week        string       `json:"week,omitempty"`
	Ends        int64        `json:"ends,omitempty"`
	Floor       int          `json:"floor"`
	BestFloor   int          `json:"best_floor"`
	BestWeek    string       `json:"best_week,omitempty"`
	TotalClear  int          `json:"total_clear"`
	CanJump     bool         `json:"can_jump"`
	JumpTo      int          `json:"jump_to"`
	JumpStone   int          `json:"jump_stone"`
	JumpEssence int          `json:"jump_essence"`
	Affixes     []string     `json:"affixes,omitempty"`
	NextFloor   *TowerFloor  `json:"next_floor,omitempty"`
	Ladder      []TowerFloor `json:"ladder,omitempty"`
	// 层数上限可能超出前端安全整数范围。缺少下一层也可能是进度异常，不能据此判断登顶。
	Completed bool `json:"completed,omitempty"`

	Intel      *TowerFloorIntel `json:"intel,omitempty"`
	Milestones []TowerMilestone `json:"milestones,omitempty"`
}

// TowerRules 是页面所需的星渊无尽塔静态规则。
type TowerRules struct {
	UnlockSteps int              `json:"unlock_steps"`
	UnlockNode  string           `json:"unlock_node"`
	BossEvery   int              `json:"boss_every"`
	Bosses      []string         `json:"bosses"`
	Affixes     []TowerAffixSpec `json:"affixes"`
}

// TowerRulesOf 返回星渊无尽塔的规则表。
func TowerRulesOf() TowerRules {
	return TowerRules{
		UnlockSteps: TowerUnlockSteps,
		UnlockNode:  StepsUnlock,
		BossEvery:   TowerBossEvery,
		Bosses:      slices.Clone(towerBosses),
		Affixes:     slices.Clone(TowerAffixSpecs),
	}
}

// TowerAffixByKey 按标识查找一条星渊词缀。
func TowerAffixByKey(key string) (TowerAffixSpec, bool) {
	idx := slices.IndexFunc(TowerAffixSpecs, func(s TowerAffixSpec) bool { return s.Key == key })
	if idx < 0 {
		return TowerAffixSpec{}, false
	}
	return TowerAffixSpecs[idx], true
}

func towerWeekSeed(week string) int {
	// ISOWeekKey 的常规输出可直接解析，避免为词缀和楼层预览反复创建扫描器。
	// 其他格式仍沿用原解析和回退规则，保持旧周次的轮换结果。
	standard := len(week) == 8 && week[4:6] == "-W"
	for index := 0; standard && index < 4; index++ {
		if week[index] < '0' || week[index] > '9' {
			standard = false
		}
	}
	for index := 6; standard && index < 8; index++ {
		if week[index] < '0' || week[index] > '9' {
			standard = false
		}
	}
	if standard {
		year, yearErr := strconv.Atoi(week[:4])
		wk, weekErr := strconv.Atoi(week[6:])
		if yearErr == nil && weekErr == nil {
			return year*53 + wk
		}
	}
	var year, wk int
	if n, err := fmt.Sscanf(week, "%d-W%d", &year, &wk); err == nil && n == 2 {
		return year*53 + wk
	}
	hash := 0
	for i := 0; i < len(week); i++ {
		hash = hash*31 + int(week[i])
	}
	return hash
}

// TowerAffixesForWeek 按 ISO 周确定性选出 2 条不重复的星渊周常词缀。
func TowerAffixesForWeek(week string) []string {
	n := len(TowerAffixSpecs)
	seed := towerWeekSeed(week)
	first := mod(seed, n)
	step := 1 + mod(seed/n, n-1)
	second := mod(first+step, n)
	return []string{TowerAffixSpecs[first].Key, TowerAffixSpecs[second].Key}
}

func towerAffixBonuses(affixes []string) (hpBonus, dmgBonus int, heroMods doufa.Mods) {
	seen := make([]string, 0, len(affixes))
	for _, key := range affixes {
		if slices.Contains(seen, key) {
			continue
		}
		seen = append(seen, key)
		if spec, ok := TowerAffixByKey(key); ok {
			hpBonus += spec.HPBonus
			dmgBonus += spec.DmgBonus
			addMods(&heroMods, spec.HeroMods)
		}
	}
	clampMods(&heroMods)
	return hpBonus, dmgBonus, heroMods
}

// 手打与扫荡共用每层的基础材料，不含修为和首领掉落。
func towerMaterials(floor int) (stone, essence int) {
	return 80 + floor*25, 12 + floor*4
}

func towerFloorWithAffixes(week string, floor int, affixes []string) TowerFloor {
	if floor < 1 || floor > maxTowerFloor {
		return TowerFloor{}
	}
	if len(affixes) != 2 {
		affixes = TowerAffixesForWeek(week)
	}
	hpBonus, dmgBonus, _ := towerAffixBonuses(affixes)
	return towerFloor(towerWeekSeed(week), floor, affixes, hpBonus, dmgBonus)
}

func towerFloor(seed, floor int, affixes []string, hpBonus, dmgBonus int) TowerFloor {
	baseHP := min(140+floor*18, 900)
	baseDmg := min(120+floor*12, 700)
	hp := min(max(baseHP*(100+hpBonus)/100, 50), 1000)
	dmg := min(max(baseDmg*(100+dmgBonus)/100, 50), 1000)

	boss := floor%TowerBossEvery == 0
	kind := NodeCombat
	var enemies []string
	var pill, rare string
	var gearDrop bool
	exp := 600 + min(floor, 200)*120

	if boss {
		kind = NodeBoss
		bossCycle := floor/TowerBossEvery - 1
		enemies = []string{towerBosses[mod(bossCycle, len(towerBosses))]}
		pill = PillBreak
		if bossCycle%2 == 0 {
			rare = RareFruit
		} else {
			rare = RareLingzhi
		}
		gearDrop = true
		exp = 1200 + min(floor, 200)*240
	} else {
		foeIdx := mod(floor-1+seed, len(towerFoes))
		enemies = slices.Clone(towerFoes[foeIdx])
	}

	stone, essence := towerMaterials(floor)
	return TowerFloor{
		Floor:    floor,
		Kind:     kind,
		Boss:     boss,
		Enemies:  enemies,
		HP:       hp,
		Dmg:      dmg,
		Affixes:  slices.Clone(affixes),
		Exp:      exp,
		Reward:   Cost{Stone: stone},
		Essence:  essence,
		Pill:     pill,
		Rare:     rare,
		GearDrop: gearDrop,
	}
}

// TowerFloorSpec 返回指定 ISO 周与层数的星渊关卡规格，非法层数返回零值。
func TowerFloorSpec(week string, floor int) TowerFloor {
	return towerFloorWithAffixes(week, floor, nil)
}

// nextFloor 供预览、开战和结算共用。进度 0 对应第一层，越界进度没有下一层。
func (t *StarTower) nextFloor() *TowerFloor {
	if t == nil || t.Week == "" || t.Floor < 0 || t.Floor >= maxTowerFloor {
		return nil
	}
	next := towerFloorWithAffixes(t.Week, t.Floor+1, t.Affixes)
	return &next
}

// TowerUnlocked 表示星渊无尽塔是否已对主角开放：通关第五章尾声或问心阶达到 10 级。
func (h *Hero) TowerUnlocked() bool {
	if h == nil {
		return false
	}
	return h.cleared(StepsUnlock) > 0 || h.Steps >= TowerUnlockSteps
}

// TowerBestFloor 返回主角在星渊无尽塔的历史最高通关层数。
func (h *Hero) TowerBestFloor() int {
	if h == nil || h.Tower == nil {
		return 0
	}
	return max(h.Tower.BestFloor, h.Tower.Floor)
}

// TowerWeekFloor 返回主角在指定 ISO 周的星渊无尽塔最高通关层数。
func (h *Hero) TowerWeekFloor(week string) int {
	if h == nil || h.Tower == nil {
		return 0
	}
	if week != "" && h.Tower.Week != week {
		return 0
	}
	return h.Tower.Floor
}

// aheadOf 只比较规范的 ISO 周，避免损坏的旧存档阻止后续切周。
func (t *StarTower) aheadOf(week string) bool {
	if t == nil || week == "" || t.Week <= week {
		return false
	}
	var year, n int
	if _, err := fmt.Sscanf(t.Week, "%d-W%d", &year, &n); err != nil || year < 1000 || year > 9999 {
		return false
	}
	// 12 月 28 日必在当年最后一个 ISO 周。
	_, last := time.Date(year, time.December, 28, 0, 0, 0, 0, time.UTC).ISOWeek()
	return n >= 1 && n <= last && t.Week == fmt.Sprintf("%d-W%02d", year, n)
}

// towerSnapshot 返回星渊状态快照，不回退已记录的周次，进行中的战斗保留开战当周状态。
func (h *Hero) towerSnapshot(week string) *StarTower {
	if h == nil || !h.TowerUnlocked() || (week == "" && h.Tower == nil) {
		return nil
	}
	inBattle := h.Battle != nil && h.Battle.TowerFloor > 0
	if h.Tower != nil && (inBattle || week == "" || h.Tower.Week == week || h.Tower.aheadOf(week)) {
		cp := *h.Tower
		cp.Affixes = slices.Clone(h.Tower.Affixes)
		if len(cp.Affixes) != 2 {
			cp.Affixes = TowerAffixesForWeek(cp.Week)
		}
		return &cp
	}
	next := &StarTower{
		Week:    week,
		Floor:   0,
		Affixes: TowerAffixesForWeek(week),
	}
	if h.Tower != nil {
		next.BestFloor = max(h.Tower.BestFloor, h.Tower.Floor)
		next.BestWeek = h.Tower.BestWeek
		next.TotalClear = h.Tower.TotalClear
	}
	return next
}

// rollTower 将存档里的星渊无尽塔状态切换到指定 ISO 周；有进行中的星渊战斗时不切换。
func (h *Hero) rollTower(week string) {
	if h == nil || !h.TowerUnlocked() {
		return
	}
	if h.Battle != nil && h.Battle.TowerFloor > 0 {
		return
	}
	if week == "" {
		return
	}
	if snap := h.towerSnapshot(week); snap != nil {
		h.Tower = snap
	}
}

// jumpReward 仅在本周尚未通层时开放，取严格低于历史最高层的最近星枢。
func (t *StarTower) jumpReward() (to, stone, essence int) {
	if t == nil || t.Week == "" || t.Floor != 0 || t.BestFloor <= TowerBossEvery {
		return 0, 0, 0
	}
	to = min((t.BestFloor-1)/TowerBossEvery*TowerBossEvery, towerJumpCap)
	for floor := 1; floor <= to; floor++ {
		s, e := towerMaterials(floor)
		stone += s
		essence += e
	}
	return to, stone, essence
}

// TowerView 返回指定 ISO 周的星渊无尽塔只读视图，不修改存档。
func (h *Hero) TowerView(week string) *StarTowerView {
	if h == nil {
		return nil
	}
	if !h.TowerUnlocked() {
		return &StarTowerView{Unlocked: false}
	}
	snap := h.towerSnapshot(week)
	if snap == nil {
		return &StarTowerView{Unlocked: true}
	}
	view := &StarTowerView{
		Unlocked:   true,
		Week:       snap.Week,
		Floor:      snap.Floor,
		BestFloor:  max(snap.BestFloor, snap.Floor),
		BestWeek:   snap.BestWeek,
		TotalClear: snap.TotalClear,
		Affixes:    snap.Affixes,
		NextFloor:  snap.nextFloor(),
	}
	// 跨周未结束的战斗仍展示开战快照，不能拿旧周进度预览新周奖励。
	if week != "" && snap.Week == week {
		view.Completed = snap.Floor == maxTowerFloor
		view.Milestones = h.towerMilestones(week)
		if view.NextFloor != nil {
			view.Intel = view.NextFloor.intel()
		}
	}
	if h.Battle == nil && snap.Week == week {
		view.JumpTo, view.JumpStone, view.JumpEssence = snap.jumpReward()
		view.JumpEssence = stockGain(h.Essence, view.JumpEssence)
		view.CanJump = view.JumpTo > 0
	}
	if view.NextFloor == nil {
		return view
	}
	// 同一阶梯共用周种子和词缀加成，每层仍返回独立的词缀与敌人列表。
	seed := towerWeekSeed(snap.Week)
	hpBonus, dmgBonus, _ := towerAffixBonuses(snap.Affixes)
	view.Ladder = make([]TowerFloor, 0, towerLadderSize)
	for f := max(1, snap.Floor-2); f <= maxTowerFloor && len(view.Ladder) < towerLadderSize; f++ {
		view.Ladder = append(view.Ladder, towerFloor(seed, f, snap.Affixes, hpBonus, dmgBonus))
	}
	return view
}

// jumpTower 只推进本周排名进度，保留历史纪录和实战通关次数。
func (h *Hero) jumpTower(s *Sect) ([]Ev, error) {
	if !h.TowerUnlocked() {
		return nil, ErrUnavailable
	}
	to, stone, essence := h.Tower.jumpReward()
	if to == 0 {
		return nil, ErrUnavailable
	}
	stone = stockGain(s.Res.Stone, stone)
	essence = stockGain(h.Essence, essence)
	h.Tower.Floor = to
	s.Res.Stone += stone
	h.Essence += essence
	return []Ev{{K: "hero_tower_jump", N: to, Stone: stone, Essence: essence}}, nil
}

// challengeTower 发起星渊无尽塔下一层的斗法挑战。
func (h *Hero) challengeTower(s *Sect, a HeroAction, seed uint64, now int64) error {
	week, floor := a.ExpectedTowerWeek, a.ExpectedTowerFloor
	if (week == nil) != (floor == nil) || (floor != nil && *floor <= 0) {
		return ErrAction
	}
	if !h.TowerUnlocked() {
		return ErrUnavailable
	}
	spec := h.Tower.nextFloor()
	if spec == nil {
		return ErrUnavailable
	}
	if week != nil && (*week != h.Tower.Week || *floor != spec.Floor) {
		return ErrStaleState
	}
	_, _, heroMods := towerAffixBonuses(spec.Affixes)
	rules := battleRules{ExtraMods: heroMods}
	return h.startBattle(
		s,
		&HeroBattle{TowerFloor: spec.Floor, Week: h.Tower.Week},
		spec.Kind,
		spec.Enemies,
		spec.HP,
		spec.Dmg,
		a.Team,
		rules,
		seed,
		now,
	)
}

// clearTowerFloor 按 FinishHeroFight 已核对的开战周下一层发奖并记录进度。
func (h *Hero) clearTowerFloor(s *Sect, spec *TowerFloor) []Ev {
	t := h.Tower
	t.Floor = spec.Floor
	if t.TotalClear < math.MaxInt {
		t.TotalClear++
	}
	if t.Floor > t.BestFloor {
		t.BestFloor = t.Floor
		t.BestWeek = t.Week
	}
	evs := []Ev{
		{K: "hero_tower", S: spec.Kind, N: spec.Floor, V: boolInt(spec.Boss)},
		{K: "hero_exp", N: spec.Exp},
	}
	evs = append(evs, h.addExp(float64(spec.Exp))...)
	reward := spec.Reward
	reward.Stone = stockGain(s.Res.Stone, reward.Stone)
	evs = append(evs, s.gain(reward)...)
	if essence := stockGain(h.Essence, spec.Essence); essence > 0 {
		h.Essence += essence
		evs = append(evs, Ev{K: "hero_essence", N: essence})
	}
	if spec.Boss {
		if spec.Pill != "" {
			s.Pills[spec.Pill]++
			evs = append(evs, Ev{K: "pill", S: spec.Pill, N: 1})
		}
		if spec.Rare != "" {
			s.Rare[spec.Rare]++
			evs = append(evs, Ev{K: "rare", S: spec.Rare, N: 1})
		}
		if spec.GearDrop {
			evs = append(evs, h.RollGearDrop(s, MaxRealm, NodeBoss)...)
		}
	}
	return evs
}
