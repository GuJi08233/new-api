package wendao

import (
	"math"
	"slices"
)

// 页面上看到的宗门：随机数状态、产出零头不下发，数值(花费、产出、成功率)都由服务端算好。

type BuildingEffect struct {
	StonePerHour int      `json:"stone_h,omitempty"`
	HerbPerHour  int      `json:"herb_h,omitempty"`
	OrePerHour   int      `json:"ore_h,omitempty"`
	Cap          int      `json:"cap,omitempty"`
	Missions     int      `json:"missions,omitempty"`
	Plots        int      `json:"plots,omitempty"`
	CultivatePct int      `json:"cultivate_pct,omitempty"`
	DoublePct    int      `json:"double_pct,omitempty"`
	PowerPct     int      `json:"power_pct,omitempty"`
	MissionPct   int      `json:"mission_pct,omitempty"`
	Unlocks      []string `json:"unlocks,omitempty"`
}

type BuildingView struct {
	Key   string `json:"key"`
	Level int    `json:"level"`
	// Cost 是升到下一级的花费，已满级为空；Blocked 表示要先升主殿。
	Cost    *Cost           `json:"cost"`
	Blocked bool            `json:"blocked"`
	Current *BuildingEffect `json:"current,omitempty"`
	Next    *BuildingEffect `json:"next,omitempty"`
}

// buildingEffect 按服务端数值表给出建筑在 level 级的基准效果(不含帮工与仙盟倍率)，供页面展示当前与下一级收益对比。
func buildingEffect(key string, level int) *BuildingEffect {
	if level <= 0 {
		return nil
	}
	switch key {
	case BuildingHall:
		return &BuildingEffect{StonePerHour: hallStonePerLevel * level, Cap: 2 + level, Missions: 1 + level/3}
	case BuildingField:
		return &BuildingEffect{HerbPerHour: fieldHerbPerLevel * level, Plots: PlotCount(level)}
	case BuildingMine:
		return &BuildingEffect{OrePerHour: mineOrePerLevel * level}
	case BuildingArray:
		return &BuildingEffect{StonePerHour: arrayStonePerLevel * level, CultivatePct: int(math.Round(arrayCultivate * 100 * float64(level)))}
	case BuildingAlchemy:
		var unlocks []string
		seen := map[string]bool{}
		for _, spec := range Pills {
			if spec.Alchemy == level && !seen[spec.Key] {
				seen[spec.Key] = true
				unlocks = append(unlocks, spec.Key)
			}
		}
		return &BuildingEffect{DoublePct: alchemyDouble * level, Unlocks: unlocks}
	case BuildingLibrary:
		return &BuildingEffect{PowerPct: int(math.Round(libraryPower * 100 * float64(level))), MissionPct: libraryMission * level}
	default:
		return nil
	}
}

type DiscipleView struct {
	Id           int     `json:"id"`
	Name         [3]int  `json:"name"`
	Element      int     `json:"element"`
	Talent       int     `json:"talent"`
	Trait        string  `json:"trait"`
	Realm        int     `json:"realm"`
	Layer        int     `json:"layer"`
	Exp          int     `json:"exp"`
	Need         int     `json:"need"`
	Rate         float64 `json:"rate"`
	Power        int     `json:"power"`
	CombatPower  int     `json:"combat_power,omitempty"`
	Job          string  `json:"job"`
	Mission      int     `json:"mission"`
	Outpost      int     `json:"outpost,omitempty"`
	OutpostToken string  `json:"outpost_token,omitempty"`
	Injured      int64   `json:"injured"`
	QiReady      int64   `json:"qi_ready"`
	TeacherId    int     `json:"teacher_id,omitempty"`
	TeacherName  *[3]int `json:"teacher_name,omitempty"`
	Generation   int     `json:"generation"`
	TeachingPct  int     `json:"teaching_pct"`
	Insight      int     `json:"insight,omitempty"`
	MoraleUntil  int64   `json:"morale_until,omitempty"`
	OfficerPost  string  `json:"officer_post,omitempty"`
	Charm        int     `json:"charm,omitempty"`
	// 护法在任且生效时，另给出护法随队出征后的战力。
	PowerWithoutGuardian int `json:"power_without_guardian,omitempty"`
	// BreakChance 是现在突破(不服丹)的成功率，没到瓶颈或已是最高境界为 0。
	BreakChance int `json:"break_chance"`
}

type CandidateView struct {
	*Candidate
	Power int    `json:"power"`
	Cost  Cost   `json:"cost"`
	Sum   string `json:"sum"`
}

type EventView struct {
	*Event
	Choices [2]bool `json:"choices"`
	Costs   [2]Cost `json:"costs"`
	Gains   [2]Cost `json:"gains"`
	// Threat 是需要比斗的奇遇里对手的战力，Fighter 是会出战的弟子。
	Threat  int `json:"threat,omitempty"`
	Fighter int `json:"fighter,omitempty"`
}

type MissionView struct {
	MissionSpec
	Unlocked bool `json:"unlocked"`
}

type View struct {
	// Founded 为假时这只是散修或宗门弟子的储物处，宗门经营的页面换成身份页(拜入宗门、开宗立派)。
	Founded        bool              `json:"founded"`
	Now            int64             `json:"now"`
	Created        int64             `json:"created"`
	Buildings      []BuildingView    `json:"buildings"`
	Res            Cost              `json:"res"`
	Rates          Rates             `json:"rates"`
	Pills          map[string]int    `json:"pills"`
	Items          map[string]int    `json:"items"`
	Arena          ArenaStats        `json:"arena"`
	Recipes        []PillSpec        `json:"recipes"`
	Disciples      []DiscipleView    `json:"disciples"`
	Cap            int               `json:"cap"`
	Missions       []*Mission        `json:"missions"`
	MissionSlots   int               `json:"mission_slots"`
	Catalog        []MissionView     `json:"catalog"`
	Recruits       []*CandidateView  `json:"recruits"`
	RecruitAt      int64             `json:"recruit_at"`
	Event          *EventView        `json:"event"`
	NextEventAt    int64             `json:"next_event_at"`
	Log            []Ev              `json:"log"`
	Stats          Stats             `json:"stats"`
	Power          int               `json:"power"`
	HallPower      int               `json:"hall_power"`
	Garden         GardenView        `json:"garden"`
	GardenAlmanac  GardenAlmanacView `json:"garden_almanac"`
	GardenWard     *GardenWardView   `json:"garden_ward,omitempty"`
	GardenBrew     *GardenBrewView   `json:"garden_brew,omitempty"`
	Rare           map[string]int    `json:"rare"`
	Daily          DailyView         `json:"daily"`
	Officers       []OfficerSlotView `json:"officers"`
	OfficerBonus   OfficerBonuses    `json:"officer_bonus"`
	PendingStory   *DiscipleStory    `json:"pending_story,omitempty"`
	Chronicles     []ChronicleEntry  `json:"chronicles"`
	ChronicleBonus ChronicleBonuses  `json:"chronicle_bonus"`
	GrandArray     GrandArrayView    `json:"grand_array"`
	Manuals        []ManualView      `json:"manuals"`
	ManualBonuses  ManualBonuses     `json:"manual_bonuses"`
	TomeStudy      *TomeStudyView    `json:"tome_study,omitempty"`
	Charms         []CharmSpec       `json:"charms,omitempty"`
	Expedition     ExpeditionView    `json:"expedition"`
	HasOutpost     bool              `json:"has_outpost,omitempty"`
	SpiritSpring   SpiritSpringView  `json:"spirit_spring"`
	// 师徒传功每日限次与最近三条师门箴言。
	MentorTeaching MentorTeachingView  `json:"mentor_teaching"`
	HaggleBooth    *HaggleBoothView    `json:"haggle_booth,omitempty"`
	MarketAppraise *MarketAppraiseView `json:"market_appraise,omitempty"`
	DaoRiddle      *DaoRiddleView      `json:"dao_riddle,omitempty"`
	MeritStele     *MeritSteleView     `json:"merit_stele,omitempty"`
	DiscipleStudy  DiscipleStudyView   `json:"disciple_study"`
	// CourtyardThemes 是山门景致图录及当前选择，仅供宗门页面展示。
	CourtyardThemes SectThemeView      `json:"courtyard_themes"`
	AlchemyHearth   *AlchemyHearthView `json:"alchemy_hearth,omitempty"`
	WeeklyExam      *WeeklyExamView    `json:"weekly_exam,omitempty"`
	PatrolBounty    *PatrolBountyView  `json:"patrol_bounty,omitempty"`
}

// ViewForUser 供各个会刷新宗门整页的接口使用。用户编号只参与当天灵候的计算，不写入宗门。
func (s *Sect) ViewForUser(userId int, now int64) View {
	v := s.View(now)
	if v.Founded {
		v.AlchemyHearth = s.AlchemyHearthView(userId, now)
		v.GardenBrew = s.GardenBrewView(userId, now)
		if userId > 0 {
			v.MarketAppraise = s.MarketAppraiseView(now)
		}
	}
	return v
}

// View 返回 now 时刻(已经 Tick 过)的宗门。
func (s *Sect) View(now int64) View {
	officerBonuses := s.OfficerBonuses(now)
	chronicles := s.Chronicles
	if chronicles == nil {
		chronicles = []ChronicleEntry{}
	}
	v := View{
		Founded: s.IsFounded(), Now: now, Created: s.Created, Res: s.Res, Pills: s.Pills, Items: s.Items, Recipes: Pills,
		Cap: s.Cap(), Missions: s.Missions, MissionSlots: s.MissionSlots(), RecruitAt: s.RecruitAt,
		NextEventAt: s.NextEventAt, Log: s.Log, Stats: s.Stats, Arena: s.Arena, HallPower: int(math.Round(HallPower(s.Buildings[BuildingHall]))),
		Rare: s.Rare, Daily: s.dailyView(),
		Officers: s.officersView(now), OfficerBonus: officerBonuses, PendingStory: s.PendingStory,
		Chronicles: chronicles, ChronicleBonus: s.ChronicleBonuses(), GrandArray: s.grandArrayView(),
		Manuals: s.manualsView(), ManualBonuses: s.ManualBonuses(),
		TomeStudy: s.TomeStudyView(now),
		Charms:    CharmRulesOf(), Expedition: s.expeditionView(now), HasOutpost: len(s.Outposts) > 0,
		SpiritSpring:    s.SpiritSpringView(now),
		MentorTeaching:  s.MentorTeachingView(now),
		HaggleBooth:     s.haggleBoothView(now),
		DaoRiddle:       s.DaoRiddleView(now),
		MeritStele:      s.MeritSteleView(now),
		GardenWard:      s.GardenWardView(now),
		DiscipleStudy:   s.DiscipleStudyView(now),
		CourtyardThemes: s.SectThemeView(),
		WeeklyExam:      s.WeeklyExamView(now),
		PatrolBounty:    s.PatrolBountyView(now),
	}
	v.Rates = s.rates(now, v.GrandArray.Bonus, v.ManualBonuses)
	v.Garden = s.gardenView(now, officerBonuses, v.ChronicleBonus.GardenYield, v.GrandArray.Bonus.GardenYield)
	v.GardenAlmanac = v.Garden.Almanac
	// 没有弟子或招募位时保留原来的 nil，JSON 仍为 null。
	v.Buildings = slices.Grow(v.Buildings, len(BuildingOrder))
	v.Disciples = slices.Grow(v.Disciples, len(s.Disciples))
	v.Catalog = slices.Grow(v.Catalog, len(Missions))
	v.Recruits = slices.Grow(v.Recruits, len(s.Recruits))
	hall := s.Buildings[BuildingHall]
	for _, key := range BuildingOrder {
		level := s.Buildings[key]
		b := BuildingView{Key: key, Level: level, Current: buildingEffect(key, level)}
		if level < MaxBuildingLevel {
			cost := BuildingCost(key, level+1)
			b.Cost = &cost
			b.Blocked = key != BuildingHall && level+1 > hall
			b.Next = buildingEffect(key, level+1)
		}
		v.Buildings = append(v.Buildings, b)
	}
	baseCombatBonus := v.ChronicleBonus.CombatPct + v.GrandArray.Bonus.CombatPct + v.ManualBonuses.CombatPct
	combatBonus := officerBonuses.CombatPct + baseCombatBonus
	for _, d := range s.Disciples {
		baseRate := s.naturalCultivationRate(d, v.ManualBonuses.CultivatePct, v.GrandArray.Bonus.CultivatePct)
		rate := baseRate
		if officerBonuses.TeachingPct > 0 {
			rate *= 1 + float64(officerBonuses.TeachingPct)/100
		}
		if d.Injured > now {
			rate *= injuredExp
		}
		teaching := s.teachingPct(d, now)
		if teaching > 0 {
			rate += baseRate * float64(teaching) / 100
		}
		bottleneck := d.Bottleneck()
		if d.Mission != 0 || bottleneck {
			rate = 0
		}
		power := s.Power(d)
		view := DiscipleView{Id: d.Id, Name: d.Name, Element: d.Element, Talent: d.Talent, Trait: d.Trait, Realm: d.Realm,
			Layer: d.Layer, Exp: int(d.Exp), Need: int(ExpNeed(d.Realm, d.Layer)), Rate: math.Round(rate*10) / 10,
			Power: power, CombatPower: d.combatPower(power, combatBonus), Job: d.Job, Mission: d.Mission, Outpost: d.Outpost, OutpostToken: d.OutpostToken, Injured: d.Injured, QiReady: d.QiReady,
			TeacherId: d.TeacherId, TeacherName: d.TeacherName, Generation: max(d.Generation, 1), TeachingPct: teaching,
			Insight: d.Insight, MoraleUntil: d.MoraleUntil,
			OfficerPost: s.OfficerPostOf(d.Id), Charm: d.Charm}
		if officerBonuses.CombatPct > 0 {
			view.PowerWithoutGuardian = d.combatPower(power, baseCombatBonus)
		}
		if bottleneck {
			view.BreakChance = BreakChance(d, false)
		}
		v.Power += view.Power
		v.Disciples = append(v.Disciples, view)
	}
	for _, spec := range Missions {
		v.Catalog = append(v.Catalog, MissionView{MissionSpec: spec, Unlocked: hall >= spec.Hall})
	}
	for _, c := range s.Recruits {
		if c == nil {
			v.Recruits = append(v.Recruits, nil)
			continue
		}
		d := &Disciple{Talent: c.Talent, Trait: c.Trait, Layer: c.Layer}
		// 候选只有固定长度数组、整数和字符串，JSON 编码不会失败。
		sum, _ := RequestSum(c)
		v.Recruits = append(v.Recruits, &CandidateView{Candidate: c, Power: s.Power(d), Cost: RecruitCost(c), Sum: sum})
	}
	if s.Event != nil {
		e := &EventView{Event: s.Event, Choices: s.EventChoices(now)}
		for choice := range e.Costs {
			e.Costs[choice] = s.eventCost(s.Event.Key, choice)
			e.Gains[choice] = s.eventGain(s.Event.Key, choice)
		}
		if fightEvent(s.Event.Key, 0) {
			e.Threat = s.EventThreat(s.Event.Key)
			if best := s.bestHome(now); best != nil {
				e.Fighter = best.Id
			}
		}
		v.Event = e
	}
	return v
}

// TournamentView 是大比在页面上的样子：对手只露出下一招，随机数状态不下发。Edges 是每名弟子打当前对手的五行关系。
type TournamentView struct {
	Round    int        `json:"round"`
	Rounds   int        `json:"rounds"`
	Wins     int        `json:"wins"`
	Phase    string     `json:"phase"`
	Fighters []*Fighter `json:"fighters"`
	Edges    []int      `json:"edges"`
	Current  int        `json:"current"`
	Opponent *Fighter   `json:"opponent"`
	Intent   string     `json:"intent"`
	Pills    int        `json:"pills"`
	Turn     int        `json:"turn"`
	Turns    int        `json:"turns"`
	Last     *Turn      `json:"last"`
	// Arena 是论剑时守擂宗门的全部出场弟子(按出场顺序)，大比时为空。
	Arena []*Fighter `json:"arena,omitempty"`
}

func (t *Tournament) View() TournamentView {
	v := TournamentView{Round: t.Round, Rounds: t.Rounds(), Arena: t.Arena, Wins: t.Wins, Phase: t.Phase, Fighters: t.Fighters,
		Current: t.Current, Opponent: t.Opponent, Pills: t.Pills, Turn: t.Turn, Turns: DuelTurns, Last: t.Last}
	if t.Phase != PhaseOver {
		v.Intent = t.Intent
	}
	v.Edges = slices.Grow(v.Edges, len(t.Fighters))
	for _, f := range t.Fighters {
		v.Edges = append(v.Edges, ElementEdge(f.Element, t.Opponent.Element))
	}
	return v
}
