package wendao

import (
	"errors"
	"slices"

	"github.com/QuantumNous/new-api/common"
)

const (
	OutpostHallNeed      = 3
	OutpostGuixuHallNeed = 5
	OutpostMinRealm      = 1
	OutpostSlots         = 2
	OutpostMaxLevel      = 3
)

func outpostBuildHall(region int) int {
	if region == 5 {
		return OutpostGuixuHallNeed
	}
	return OutpostHallNeed
}

var (
	ErrOutpostLevelChanged = errors.New("wendao: refresh the outpost upgrade target")
	outpostUpgradeHall     = [...]int{0, OutpostHallNeed, 5, 7}
	outpostYieldPct        = [...]int{0, 100, 135, 175}
)

// Outpost 是在其他地域建起的一处下院；驻守名单只从 Disciple.Outpost 读取，避免两份名单不同步。
// Level 为 0 的旧存档按 1 级算，兼容升级前的下院。
type Outpost struct {
	Region  int   `json:"region"`
	Level   int   `json:"level,omitempty"`
	Created int64 `json:"created"`
}

func outpostLevel(o *Outpost) int {
	if o == nil {
		return 0
	}
	return min(max(o.Level, 1), OutpostMaxLevel)
}

func outpostSlots(level int) int {
	if level <= 0 {
		return OutpostSlots
	}
	return 1 + level
}

// OutpostUpgradeCost 返回将地域 region 下院升到 level 级(2 或 3)的资源花费。
func OutpostUpgradeCost(region, level int) Cost {
	base := OutpostCost(region)
	switch level {
	case 2:
		return base.scale(1.5)
	case 3:
		return base.scale(2.5)
	default:
		return Cost{}
	}
}

type OutpostAction struct {
	Type        string `json:"action"`
	Region      int    `json:"region"`
	TargetLevel int    `json:"target_level,omitempty"`
	Disciple    int    `json:"disciple"`
	Token       string `json:"token,omitempty"`
}

type OutpostRegionView struct {
	Region       int   `json:"region"`
	Reached      bool  `json:"reached"`
	Built        bool  `json:"built"`
	BuildHall    int   `json:"build_hall,omitempty"`
	Level        int   `json:"level"`
	MaxLevel     int   `json:"max_level"`
	Slots        int   `json:"slots"`
	YieldPct     int   `json:"yield_pct"`
	UpgradeCost  *Cost `json:"upgrade_cost,omitempty"`
	UpgradeHall  int   `json:"upgrade_hall,omitempty"`
	NextSlots    int   `json:"next_slots,omitempty"`
	NextYieldPct int   `json:"next_yield_pct,omitempty"`
	Created      int64 `json:"created"`
	Cost         Cost  `json:"cost"`
	Members      []int `json:"members"`
	Rate         Rates `json:"rate"`
}

// OutpostView 的 Busy 由控制器根据主动大比与论剑会话补充；历练随行在同一份存档内核对。
type OutpostView struct {
	HallNeed int                 `json:"hall_need"`
	MinRealm int                 `json:"min_realm"`
	Slots    int                 `json:"slots"`
	MaxLevel int                 `json:"max_level"`
	Regions  []OutpostRegionView `json:"regions"`
	Total    Rates               `json:"total"`
	Busy     []int               `json:"busy"`
}

// OutpostCost 是在地域 region 建院的花费；青岚山是本宗，不建下院。
func OutpostCost(region int) Cost {
	if region < 1 || region >= len(Regions) {
		return Cost{}
	}
	size := region + 1
	return Cost{Stone: 1000 * size, Herb: 300 * size, Ore: 200 * size, Rep: 50 * region}
}

func (s *Sect) outpost(region int) *Outpost {
	for i := range s.Outposts {
		if s.Outposts[i].Region == region {
			return &s.Outposts[i]
		}
	}
	return nil
}

// outpostRate 是下院每小时的实际资源产出，已计仙盟倍率与下院等级倍率。层数不参与，自动升层不会改变整段离线结算的速率。
func (s *Sect) outpostRate(region int, at int64) Rates {
	outpost := s.outpost(region)
	if !s.IsFounded() || region < 1 || region >= len(Regions) || outpost == nil {
		return Rates{}
	}
	base := [...]Rates{{}, {Stone: 16, Herb: 6, Ore: 12}, {Stone: 20, Herb: 8, Ore: 16},
		{Stone: 24, Herb: 20, Ore: 8}, {Stone: 30, Herb: 10, Ore: 20}, {Stone: 38, Herb: 16, Ore: 26}}
	levelMult := float64(outpostYieldPct[min(outpostLevel(outpost), OutpostMaxLevel)]) / 100
	var rate Rates
	for _, d := range s.Disciples {
		if d.Outpost != region || d.Mission != 0 || d.Injured > at {
			continue
		}
		bonus := (1 + 0.25*float64(d.Realm)) * levelMult
		if d.Trait == TraitClever {
			bonus *= 1.3
		}
		bonus *= 1 + AllianceBonusPerLevel*float64(min(max(s.AllianceLevel, 0), AllianceMaxLevel))
		if pct := s.GrandArrayBonuses().OutpostPct; pct > 0 {
			bonus *= 1 + float64(pct)/100
		}
		rate.Stone += base[region].Stone * bonus
		rate.Herb += base[region].Herb * bonus
		rate.Ore += base[region].Ore * bonus
	}
	return rate
}

func (sv *Save) OutpostView(now int64) *OutpostView {
	if sv.Hero == nil || sv.Sect == nil || !sv.Sect.IsFounded() {
		return nil
	}
	s := sv.Sect
	v := &OutpostView{HallNeed: OutpostHallNeed, MinRealm: OutpostMinRealm, Slots: OutpostSlots, MaxLevel: OutpostMaxLevel,
		Regions: []OutpostRegionView{}, Busy: []int{}}
	for region := 1; region < len(Regions); region++ {
		reached := sv.Hero.TravelReached(region)
		if region == 5 {
			reached = reached && sv.Hero.cleared("gx_tide") > 0
		}
		view := OutpostRegionView{Region: region, Reached: reached, BuildHall: outpostBuildHall(region), MaxLevel: OutpostMaxLevel,
			Slots: OutpostSlots, YieldPct: outpostYieldPct[1], Cost: OutpostCost(region),
			Members: []int{}, Rate: s.outpostRate(region, now)}
		if outpost := s.outpost(region); outpost != nil {
			lv := min(outpostLevel(outpost), OutpostMaxLevel)
			view.Built, view.Created, view.Level = true, outpost.Created, lv
			view.Slots, view.YieldPct = outpostSlots(lv), outpostYieldPct[lv]
			if lv < OutpostMaxLevel {
				next := lv + 1
				uc := OutpostUpgradeCost(region, next)
				view.UpgradeCost = &uc
				view.UpgradeHall = outpostUpgradeHall[next]
				view.NextSlots = outpostSlots(next)
				view.NextYieldPct = outpostYieldPct[next]
			}
		}
		for _, d := range s.Disciples {
			if d.Outpost == region {
				view.Members = append(view.Members, d.Id)
			}
		}
		v.Total.Stone += view.Rate.Stone
		v.Total.Herb += view.Rate.Herb
		v.Total.Ore += view.Rate.Ore
		v.Regions = append(v.Regions, view)
	}
	return v
}

// OutpostApply 在改变驻守与产出来源前结清旧状态。主动大比、论剑的占用由调用方在同一存档锁内检查。
func (sv *Save) OutpostApply(a OutpostAction, now int64) (events []Ev, err error) {
	if a.Region < 1 || a.Region >= len(Regions) || (a.Type != "build" && a.Type != "upgrade" && a.Type != "station" && a.Type != "recall") {
		return nil, ErrAction
	}
	s, h := sv.Sect, sv.Hero
	if h == nil || s == nil || !s.IsFounded() || s.clockAhead(now) || sv.ActivityClockAhead(now) {
		return nil, ErrUnavailable
	}
	defer s.guardSettlement(&err)()
	evs := s.Tick(now)
	var more []Ev
	switch a.Type {
	case "build":
		if s.Buildings[BuildingHall] < outpostBuildHall(a.Region) || !h.TravelReached(a.Region) || (a.Region == 5 && h.cleared("gx_tide") == 0) || s.outpost(a.Region) != nil {
			return nil, ErrUnavailable
		}
		cost := OutpostCost(a.Region)
		if err := s.pay(cost); err != nil {
			return nil, err
		}
		s.Outposts = append(s.Outposts, Outpost{Region: a.Region, Level: 1, Created: now})
		more = append(s.spent(cost), Ev{K: "outpost_build", N: a.Region})
	case "upgrade":
		outpost := s.outpost(a.Region)
		next := outpostLevel(outpost) + 1
		if outpost == nil || a.TargetLevel != next {
			return nil, ErrOutpostLevelChanged
		}
		if next > OutpostMaxLevel || s.Buildings[BuildingHall] < outpostUpgradeHall[next] {
			return nil, ErrUnavailable
		}
		cost := OutpostUpgradeCost(a.Region, next)
		if err := s.pay(cost); err != nil {
			return nil, err
		}
		outpost.Level = next
		more = append(s.spent(cost), Ev{K: "outpost_upgrade", N: a.Region, V: next})
	case "station":
		d := s.disciple(a.Disciple)
		if d == nil {
			return nil, ErrAction
		}
		outpost := s.outpost(a.Region)
		if outpost == nil || d.Realm < OutpostMinRealm || !d.home(now) || s.assignedElsewhere(d.Id, nil) ||
			(h.Battle != nil && slices.Contains(h.Battle.Team, d.Id)) {
			return nil, ErrUnavailable
		}
		members := 0
		for _, other := range s.Disciples {
			if other.Outpost == a.Region {
				members++
			}
		}
		if members >= outpostSlots(outpostLevel(outpost)) {
			return nil, ErrUnavailable
		}
		d.Outpost, d.OutpostToken, d.Job = a.Region, common.GetUUID(), JobCultivate
		s.vacateDiscipleOfficer(d.Id)
		more = []Ev{{K: "outpost_station", N: a.Region, Who: &d.Name}}
	case "recall":
		d := s.disciple(a.Disciple)
		if d == nil {
			return nil, ErrAction
		}
		if d.Outpost != a.Region || a.Token == "" || a.Token != d.OutpostToken {
			return nil, ErrUnavailable
		}
		d.Outpost, d.OutpostToken, d.Job = 0, "", JobCultivate
		more = []Ev{{K: "outpost_recall", N: a.Region, Who: &d.Name}}
	}
	s.record(now, more)
	return append(evs, more...), nil
}
