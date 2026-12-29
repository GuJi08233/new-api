package wendao

import (
	"fmt"
	"math"
	"slices"
	"time"
)

// 弟子佩印赐予与宗门「苍穹远征」三阶段交互远征：
// 全部消耗与产出仅限宗门资源、灵药与器魂，绝不消耗也不发放游戏币。

const (
	// 弟子佩印编号：0 无，1 青锋剑印(+15% 战力)，2 玄铁甲印(+25% 战力)，3 灵玉符印(+20% 修炼速度)。
	CharmNone  = 0
	CharmSword = 1
	CharmArmor = 2
	CharmJade  = 3

	CharmKeySword = "sword"
	CharmKeyArmor = "armor"
	CharmKeyJade  = "jade"

	CharmSwordCombatPct = 15
	CharmArmorCombatPct = 25
	CharmJadeCultPct    = 20

	// 苍穹远征核心参数。
	ExpeditionMinTeam       = 2
	ExpeditionMaxTeam       = 3
	ExpeditionMaxStage      = 3
	ExpeditionDailyLimit    = 2
	ExpeditionFailInjury    = 2 * 60 * 60
	ExpeditionMissionMarker = -1

	ExpeditionSiteEmber = "ember_ruin"
	ExpeditionSiteFrost = "frost_palace"
	ExpeditionSiteStar  = "star_isle"

	ExpeditionOptBold    = "bold"
	ExpeditionOptSteady  = "steady"
	ExpeditionOptExtract = "extract"
)

// CharmSpec 描述一种可赐予弟子的佩印及其资源花费与加成(零游戏币)。
type CharmSpec struct {
	Id           int    `json:"id"`
	Key          string `json:"key"`
	Cost         Cost   `json:"cost"`
	CombatPct    int    `json:"combat_pct,omitempty"`
	CultivatePct int    `json:"cultivate_pct,omitempty"`
}

// CharmSpecs 是三种可赐予弟子的专属佩印。
var CharmSpecs = []CharmSpec{
	{Id: CharmSword, Key: CharmKeySword, Cost: Cost{Stone: 300, Ore: 120}, CombatPct: CharmSwordCombatPct},
	{Id: CharmArmor, Key: CharmKeyArmor, Cost: Cost{Stone: 600, Ore: 280, Herb: 100}, CombatPct: CharmArmorCombatPct},
	{Id: CharmJade, Key: CharmKeyJade, Cost: Cost{Stone: 400, Herb: 240, Ore: 60}, CultivatePct: CharmJadeCultPct},
}

// CharmSpecOf 按佩印标识查找配置。
func CharmSpecOf(key string) (CharmSpec, bool) {
	for _, spec := range CharmSpecs {
		if spec.Key == key {
			return spec, true
		}
	}
	return CharmSpec{}, false
}

// CharmRulesOf 返回佩印配置副本，供接口规则下发。
func CharmRulesOf() []CharmSpec {
	return slices.Clone(CharmSpecs)
}

func charmCombatPct(charm int) int {
	switch charm {
	case CharmSword:
		return CharmSwordCombatPct
	case CharmArmor:
		return CharmArmorCombatPct
	default:
		return 0
	}
}

func charmCultivatePct(charm int) int {
	if charm == CharmJade {
		return CharmJadeCultPct
	}
	return 0
}

// Expedition 是一支正在进行中的三阶段苍穹远征队状态。
type Expedition struct {
	RunId   string   `json:"run_id,omitempty"`
	Site    string   `json:"site"`              // "ember_ruin" | "frost_palace" | "star_isle"
	Team    []int    `json:"team"`              // 2..3 disciples
	Stage   int      `json:"stage"`             // 1..3
	Loot    Cost     `json:"loot"`              // accumulated spoils
	Essence int      `json:"essence,omitempty"` // accumulated essence
	Rare    string   `json:"rare,omitempty"`    // bonus rare herb if lucky
	Log     []string `json:"log,omitempty"`     // stage outcome keys
	Started int64    `json:"started"`
}

// ExpeditionSiteSpec 描述一处苍穹远征秘境的门槛、难度与战利品表。
type ExpeditionSiteSpec struct {
	Key          string `json:"key"`
	MinHall      int    `json:"min_hall"`
	MinRealm     int    `json:"min_realm"`
	Power        int    `json:"power"`
	StageLoot    Cost   `json:"stage_loot"`
	StageEssence int    `json:"stage_essence"`
	ClearBonus   Cost   `json:"clear_bonus"`
	ClearEssence int    `json:"clear_essence"`
	RarePool     string `json:"rare_pool"`
	RarePct      int    `json:"rare_pct"`
}

// ExpeditionSites 是三大苍穹远征秘境：焚天古墟、北冥冰宫、归墟星岛。
var ExpeditionSites = []ExpeditionSiteSpec{
	{
		Key:          ExpeditionSiteEmber,
		MinHall:      3,
		MinRealm:     1,
		Power:        85,
		StageLoot:    Cost{Stone: 180, Herb: 90, Ore: 60, Rep: 15},
		StageEssence: 12,
		ClearBonus:   Cost{Stone: 260, Herb: 130, Ore: 90, Rep: 25},
		ClearEssence: 18,
		RarePool:     RareFruit,
		RarePct:      25,
	},
	{
		Key:          ExpeditionSiteFrost,
		MinHall:      4,
		MinRealm:     2,
		Power:        240,
		StageLoot:    Cost{Stone: 360, Herb: 180, Ore: 120, Rep: 30},
		StageEssence: 24,
		ClearBonus:   Cost{Stone: 520, Herb: 260, Ore: 180, Rep: 45},
		ClearEssence: 32,
		RarePool:     RareLingzhi,
		RarePct:      30,
	},
	{
		Key:          ExpeditionSiteStar,
		MinHall:      5,
		MinRealm:     3,
		Power:        680,
		StageLoot:    Cost{Stone: 640, Herb: 320, Ore: 240, Rep: 50},
		StageEssence: 40,
		ClearBonus:   Cost{Stone: 920, Herb: 460, Ore: 360, Rep: 75},
		ClearEssence: 55,
		RarePool:     RareLotus,
		RarePct:      35,
	},
}

var expeditionStageDifficulty = [ExpeditionMaxStage + 1]float64{0, 1.0, 1.25, 1.55}
var expeditionStageRewardMult = [ExpeditionMaxStage + 1]float64{0, 1.0, 1.25, 1.5}

// ExpeditionSiteOf 按秘境标识返回配置。
func ExpeditionSiteOf(key string) (ExpeditionSiteSpec, bool) {
	for _, spec := range ExpeditionSites {
		if spec.Key == key {
			return spec, true
		}
	}
	return ExpeditionSiteSpec{}, false
}

// ExpeditionRules 是苍穹远征规则配置，供 sectInfo 下发给前端。
type ExpeditionRules struct {
	MinTeam    int                  `json:"min_team"`
	MaxTeam    int                  `json:"max_team"`
	MaxStage   int                  `json:"max_stage"`
	DailyLimit int                  `json:"daily_limit"`
	FailInjury int64                `json:"fail_injury"`
	Sites      []ExpeditionSiteSpec `json:"sites"`
}

// ExpeditionRulesOf 返回苍穹远征规则总表。
func ExpeditionRulesOf() ExpeditionRules {
	return ExpeditionRules{
		MinTeam:    ExpeditionMinTeam,
		MaxTeam:    ExpeditionMaxTeam,
		MaxStage:   ExpeditionMaxStage,
		DailyLimit: ExpeditionDailyLimit,
		FailInjury: ExpeditionFailInjury,
		Sites:      slices.Clone(ExpeditionSites),
	}
}

// ExpeditionSiteView 是页面上展示的单个远征秘境。
type ExpeditionSiteView struct {
	ExpeditionSiteSpec
	Unlocked bool `json:"unlocked"`
}

// ExpeditionActiveView 是进行中的远征快照(附带实时战力与两项战术的成功率)。
type ExpeditionActiveView struct {
	*Expedition
	TeamPower    int `json:"team_power"`
	StagePower   int `json:"stage_power"`
	BoldChance   int `json:"bold_chance"`
	SteadyChance int `json:"steady_chance"`
}

// ExpeditionView 是页面展示用的远征总览。
type ExpeditionView struct {
	Busy       []int                 `json:"busy,omitempty"`
	Active     *ExpeditionActiveView `json:"active,omitempty"`
	Clears     int                   `json:"clears"`
	RunsToday  int                   `json:"runs_today"`
	DailyLimit int                   `json:"daily_limit"`
	MinTeam    int                   `json:"min_team"`
	MaxTeam    int                   `json:"max_team"`
	MaxStage   int                   `json:"max_stage"`
	Sites      []ExpeditionSiteView  `json:"sites"`
}

// inExpedition 判断弟子是否正在参加当前苍穹远征。
func (s *Sect) inExpedition(discipleId int) bool {
	if s == nil || s.Expedition == nil || discipleId <= 0 {
		return false
	}
	return slices.Contains(s.Expedition.Team, discipleId)
}

func (s *Sect) expeditionToday(now int64) string {
	if s.Daily.Day != "" {
		return s.Daily.Day
	}
	return time.Unix(now, 0).UTC().Format("2006-01-02")
}

func (s *Sect) expeditionRunsToday(now int64) int {
	if s.ExpeditionDay != s.expeditionToday(now) {
		return 0
	}
	return max(s.ExpeditionRuns, 0)
}

func expeditionStagePower(spec ExpeditionSiteSpec, stage int) int {
	st := min(max(stage, 1), ExpeditionMaxStage)
	return max(1, int(math.Round(float64(spec.Power)*expeditionStageDifficulty[st])))
}

// ExpeditionChances 根据队伍战力、福缘弟子数与当前阶段难度算出强攻与稳健探查的成功率(%)。
func ExpeditionChances(teamPower, stagePower, luckyCount int) (bold int, steady int) {
	if stagePower <= 0 {
		stagePower = 1
	}
	ratio := float64(max(teamPower, 0)) / float64(stagePower)
	luckyCount = min(max(luckyCount, 0), ExpeditionMaxTeam)
	bold = min(max(int(min(90, math.Round(62*ratio)))+luckyCount*4, 20), 90)
	steady = min(max(int(min(98, math.Round(72+20*ratio)))+luckyCount*3, 75), 98)
	return bold, steady
}

func (s *Sect) expeditionTeamStats(team []int, now int64) (power int, lucky int, members []*Disciple) {
	for _, id := range team {
		d := s.disciple(id)
		if !d.validCombatStats() {
			continue
		}
		members = append(members, d)
		power += s.combatPower(d, now)
		if d.Trait == TraitLucky {
			lucky++
		}
	}
	return power, lucky, members
}

func addCost(a, b Cost) Cost {
	return Cost{
		Stone: a.Stone + b.Stone,
		Herb:  a.Herb + b.Herb,
		Ore:   a.Ore + b.Ore,
		Rep:   a.Rep + b.Rep,
	}
}

func (s *Sect) releaseExpeditionTeam() {
	for _, d := range s.Disciples {
		if d != nil && d.Mission == ExpeditionMissionMarker {
			d.Mission = 0
		}
	}
}

func expeditionRunID(exp *Expedition) string {
	if exp == nil {
		return ""
	}
	if exp.RunId != "" {
		return exp.RunId
	}
	return fmt.Sprintf("legacy:%d", exp.Started)
}

// bestowCharm 给在宗未受伤未外出的弟子赐予专属佩印，消耗宗门资源(零游戏币)。调用前已由 Apply 结算 Tick。
func (s *Sect) bestowCharm(discipleId int, item string, now int64) ([]Ev, error) {
	spec, ok := CharmSpecOf(item)
	if !ok || discipleId <= 0 {
		return nil, ErrAction
	}
	d := s.disciple(discipleId)
	if d == nil {
		return nil, ErrAction
	}
	if !d.home(now) || s.inExpedition(d.Id) || d.Charm == spec.Id {
		return nil, ErrUnavailable
	}
	if err := s.pay(spec.Cost); err != nil {
		return nil, err
	}
	d.Charm = spec.Id
	return append(s.spent(spec.Cost), Ev{K: "charm", Who: &d.Name, N: spec.Id}), nil
}

// startExpedition 开启一轮三阶段苍穹远征：校验主殿等级、每日次数、2..3 名达到境界门槛的空闲健康弟子，锁定队伍。
func (s *Sect) startExpedition(siteKey string, team []int, now int64) ([]Ev, error) {
	spec, ok := ExpeditionSiteOf(siteKey)
	if !ok || len(team) < ExpeditionMinTeam || len(team) > ExpeditionMaxTeam {
		return nil, ErrAction
	}
	members := make([]*Disciple, 0, len(team))
	for i, id := range team {
		d := s.disciple(id)
		if id <= 0 || d == nil || slices.Contains(team[:i], id) {
			return nil, ErrAction
		}
		members = append(members, d)
	}
	if now < s.Last || s.ExpeditionDay > s.expeditionToday(now) {
		return nil, ErrStaleState
	}
	if s.Expedition != nil || s.Buildings[BuildingHall] < spec.MinHall || s.Buildings[BuildingHall] > MaxBuildingLevel ||
		s.Buildings[BuildingLibrary] < 0 || s.Buildings[BuildingLibrary] > MaxBuildingLevel {
		return nil, ErrUnavailable
	}
	runs := s.expeditionRunsToday(now)
	if runs >= ExpeditionDailyLimit {
		return nil, ErrUnavailable
	}
	for _, d := range members {
		if !d.validCombatStats() || !d.home(now) || d.Realm < spec.MinRealm {
			return nil, ErrUnavailable
		}
	}
	for _, d := range members {
		d.Mission = ExpeditionMissionMarker
	}
	s.ExpeditionDay, s.ExpeditionRuns = s.expeditionToday(now), runs+1
	s.Expedition = &Expedition{
		// 当日序号区分同秒出发的两队，不消耗或暴露战斗随机数。
		RunId:   fmt.Sprintf("run:%s:%d", s.ExpeditionDay, s.ExpeditionRuns),
		Site:    spec.Key,
		Team:    slices.Clone(team),
		Stage:   1,
		Started: now,
	}
	return []Ev{{K: "expedition_start", S: spec.Key, N: len(team)}}, nil
}

// expeditionStep 推进当前苍穹远征一步：bold(强攻夺宝)、steady(稳健探查)或 extract(见好就收)。
func (s *Sect) expeditionStep(option string, now int64) ([]Ev, error) {
	if option != ExpeditionOptBold && option != ExpeditionOptSteady && option != ExpeditionOptExtract {
		return nil, ErrAction
	}
	exp := s.Expedition
	if exp == nil {
		return nil, ErrUnavailable
	}
	spec, ok := ExpeditionSiteOf(exp.Site)
	if !ok {
		return nil, ErrUnavailable
	}
	if now < max(s.Last, exp.Started) || now > math.MaxInt64-ExpeditionFailInjury {
		return nil, ErrStaleState
	}
	if !exp.validFor(s, spec) {
		return nil, ErrUnavailable
	}
	stage := exp.Stage
	teamPower, luckyCount, members := s.expeditionTeamStats(exp.Team, now)
	stagePower := expeditionStagePower(spec, stage)
	boldChance, steadyChance := ExpeditionChances(teamPower, stagePower, luckyCount)

	// 见好就收：立刻安全撤离并带回全部已累积战利品、器魂与灵药。
	if option == ExpeditionOptExtract {
		loot, essence, rare, site := exp.Loot, exp.Essence, exp.Rare, exp.Site
		s.releaseExpeditionTeam()
		s.Expedition = nil
		return s.deliverExpeditionSpoils(site, 2, loot, essence, rare), nil
	}

	stageLoot := spec.StageLoot.scale(expeditionStageRewardMult[stage])
	stageEssence := max(1, int(math.Round(float64(spec.StageEssence)*expeditionStageRewardMult[stage])))

	var evs []Ev
	switch option {
	case ExpeditionOptBold:
		if s.Rng.Chance(boldChance) {
			exp.Loot = addCost(exp.Loot, stageLoot.scale(1.6))
			exp.Essence += int(math.Round(float64(stageEssence) * 1.6))
			if exp.Rare == "" && spec.RarePool != "" && s.Rng.Chance(min(spec.RarePct+15, 95)) {
				exp.Rare = spec.RarePool
			}
			exp.Log = append(exp.Log, fmt.Sprintf("s%d_bold_win", stage))
			evs = append(evs, Ev{K: "expedition_step", S: "bold_win", N: stage})
		} else {
			// 强攻失利：一名队员轻伤 2 小时，仅带回一半累积战利品并强制撤离。
			exp.Log = append(exp.Log, fmt.Sprintf("s%d_bold_fail", stage))
			evs = append(evs, Ev{K: "expedition_step", S: "bold_fail", N: stage})
			if len(members) > 0 {
				hurt := members[s.Rng.Intn(len(members))]
				hurt.Injured = max(hurt.Injured, now) + ExpeditionFailInjury
				evs = append(evs, Ev{K: "injured", Who: &hurt.Name, N: ExpeditionFailInjury / 3600})
			}
			halfLoot := exp.Loot.scale(0.5)
			halfEssence := exp.Essence / 2
			site := exp.Site
			s.releaseExpeditionTeam()
			s.Expedition = nil
			evs = append(evs, s.deliverExpeditionSpoils(site, 0, halfLoot, halfEssence, "")...)
			return evs, nil
		}
	case ExpeditionOptSteady:
		if s.Rng.Chance(steadyChance) {
			exp.Loot = addCost(exp.Loot, stageLoot)
			exp.Essence += stageEssence
			if exp.Rare == "" && spec.RarePool != "" && s.Rng.Chance(spec.RarePct) {
				exp.Rare = spec.RarePool
			}
			exp.Log = append(exp.Log, fmt.Sprintf("s%d_steady_win", stage))
			evs = append(evs, Ev{K: "expedition_step", S: "steady_win", N: stage})
		} else {
			// 稳健遇险：无伤退避，仍收获半数本重战利品并稳步推进。
			exp.Loot = addCost(exp.Loot, stageLoot.scale(0.5))
			exp.Essence += max(1, stageEssence/2)
			exp.Log = append(exp.Log, fmt.Sprintf("s%d_steady_rough", stage))
			evs = append(evs, Ev{K: "expedition_step", S: "steady_rough", N: stage})
		}
	}

	// 完成第三重后自动发放通关宝箱并结束远征。
	if stage >= ExpeditionMaxStage {
		exp.Loot = addCost(exp.Loot, spec.ClearBonus)
		exp.Essence += spec.ClearEssence
		if exp.Rare == "" && spec.RarePool != "" && s.Rng.Chance(spec.RarePct) {
			exp.Rare = spec.RarePool
		}
		loot, essence, rare, site := exp.Loot, exp.Essence, exp.Rare, exp.Site
		s.ExpeditionClears += stockGain(s.ExpeditionClears, 1)
		s.releaseExpeditionTeam()
		s.Expedition = nil
		evs = append(evs, s.deliverExpeditionSpoils(site, 1, loot, essence, rare)...)
		return evs, nil
	}

	exp.Stage = stage + 1
	return evs, nil
}

func (s *Sect) deliverExpeditionSpoils(site string, outcome int, loot Cost, essence int, rare string) []Ev {
	var evs []Ev
	evs = append(evs, s.gain(loot.cappedByStock(s.Res))...)
	if rare != "" && stockGain(s.Rare[rare], 1) > 0 {
		if s.Rare == nil {
			s.Rare = map[string]int{}
		}
		s.Rare[rare]++
		evs = append(evs, Ev{K: "rare", S: rare, N: 1})
	}
	if essence > 0 {
		evs = append(evs, Ev{K: "expedition_essence", N: essence})
	}
	evs = append(evs, Ev{K: "expedition", S: site, N: outcome})
	return evs
}

// CreditExpeditionEssence 把远征结算事件里的器魂记入主角(有主角时)，返回入账数量。
func (sv *Save) CreditExpeditionEssence(evs []Ev) int {
	if sv == nil || sv.Hero == nil {
		return 0
	}
	total := 0
	for _, ev := range evs {
		if ev.K == "expedition_essence" && ev.N > 0 {
			total += stockGain(total, ev.N)
		}
	}
	total = stockGain(sv.Hero.Essence, total)
	if total > 0 {
		sv.Hero.Essence += total
	}
	return total
}

func (s *Sect) expeditionView(now int64) ExpeditionView {
	hall := s.Buildings[BuildingHall]
	sites := make([]ExpeditionSiteView, 0, len(ExpeditionSites))
	for _, spec := range ExpeditionSites {
		sites = append(sites, ExpeditionSiteView{
			ExpeditionSiteSpec: spec,
			Unlocked:           s.IsFounded() && hall >= spec.MinHall,
		})
	}
	v := ExpeditionView{
		Clears:     s.ExpeditionClears,
		RunsToday:  s.expeditionRunsToday(now),
		DailyLimit: ExpeditionDailyLimit,
		MinTeam:    ExpeditionMinTeam,
		MaxTeam:    ExpeditionMaxTeam,
		MaxStage:   ExpeditionMaxStage,
		Sites:      sites,
	}
	if exp := s.Expedition; exp != nil {
		if spec, ok := ExpeditionSiteOf(exp.Site); ok && exp.validFor(s, spec) {
			teamPower, luckyCount, _ := s.expeditionTeamStats(exp.Team, now)
			stagePower := expeditionStagePower(spec, exp.Stage)
			boldChance, steadyChance := ExpeditionChances(teamPower, stagePower, luckyCount)
			copyExp := *exp
			copyExp.RunId = expeditionRunID(exp)
			copyExp.Team = slices.Clone(exp.Team)
			copyExp.Log = slices.Clone(exp.Log)
			v.Active = &ExpeditionActiveView{
				Expedition:   &copyExp,
				TeamPower:    teamPower,
				StagePower:   stagePower,
				BoldChance:   boldChance,
				SteadyChance: steadyChance,
			}
		}
	}
	return v
}

// 未结算的远征最多累积两重战利品。以三重均按最高倍率强攻为宽松上限，
// 兼容旧版进度，同时保证后续叠加、折半和通关奖励均不会回绕。
func (exp *Expedition) validFor(s *Sect, spec ExpeditionSiteSpec) bool {
	if exp.Stage < 1 || exp.Stage > ExpeditionMaxStage || len(exp.Team) < ExpeditionMinTeam || len(exp.Team) > ExpeditionMaxTeam ||
		(exp.Rare != "" && exp.Rare != spec.RarePool) || exp.Essence < 0 || !exp.Loot.nonNegative() {
		return false
	}
	for i, id := range exp.Team {
		d := s.disciple(id)
		if id <= 0 || slices.Contains(exp.Team[:i], id) || !d.validCombatStats() || (d.Mission != 0 && d.Mission != ExpeditionMissionMarker) || d.Outpost != 0 || d.Injured > exp.Started {
			return false
		}
	}
	factor := float64(ExpeditionMaxStage) * expeditionStageRewardMult[ExpeditionMaxStage] * 1.6
	limit := spec.StageLoot.scale(factor)
	return exp.Essence <= int(math.Ceil(float64(spec.StageEssence)*factor)) && exp.Loot.Stone <= limit.Stone &&
		exp.Loot.Herb <= limit.Herb && exp.Loot.Ore <= limit.Ore && exp.Loot.Rep <= limit.Rep
}
