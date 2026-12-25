package wendao

import (
	"slices"
	"strings"
	"time"
)

// 「问道路引」：10 档 100% 免费月度修仙通行证，绝不收取或发放游戏币。
// 参与历练/问心阶/试炼/星渊塔胜场、每日天象奇遇、炼器/强化/附魔/开脉、聚宝盆收取与宗门日常/远征自动累积道行点，
// 按自然月(YYYY-MM)重置当月进度与领取位图，并永久保留历史最高到达档位供仙途图鉴核验。

const (
	RoadTiers      = 10
	RoadPointsStep = 100
	RoadMaxPoints  = RoadTiers * RoadPointsStep

	RoadPtsBattle   = 30
	RoadPtsTide     = 40
	RoadPtsCraft    = 20
	RoadPtsBasin    = 15
	RoadPtsActivity = 25
)

// DaoRoad 是主角「问道路引」月度通行证的存档状态。
type DaoRoad struct {
	Month    string `json:"month"`               // "YYYY-MM"
	Points   int    `json:"points"`              // accumulated this month
	Claimed  int    `json:"claimed,omitempty"`   // bitmask for tiers 0..9
	BestTier int    `json:"best_tier,omitempty"` // lifetime highest tier (0..10), preserved across months
}

// RoadTierSpec 描述单档问道路引的积分门槛与游戏内修行奖励。
type RoadTierSpec struct {
	Tier     int            `json:"tier"`
	Points   int            `json:"points"`
	Reward   Cost           `json:"reward,omitempty"`
	Essence  int            `json:"essence,omitempty"`
	Pills    map[string]int `json:"pills,omitempty"`
	Rare     map[string]int `json:"rare,omitempty"`
	GearDrop bool           `json:"gear_drop,omitempty"`
}

// RoadTierView 是页面展示的单档路引状态。
type RoadTierView struct {
	RoadTierSpec
	Unlocked bool `json:"unlocked"`
	Claimed  bool `json:"claimed"`
}

// DaoRoadView 是页面展示的「问道路引」月度视图。
type DaoRoadView struct {
	Month     string         `json:"month"`
	Points    int            `json:"points"`
	MaxPoints int            `json:"max_points"`
	Tier      int            `json:"tier"`
	BestTier  int            `json:"best_tier"`
	Claimed   int            `json:"claimed"`
	Claimable int            `json:"claimable"`
	Tiers     []RoadTierView `json:"tiers"`
}

// RoadRules 是问道路引规则清单，供页面静态展示。
type RoadRules struct {
	MaxTiers   int            `json:"max_tiers"`
	PointsStep int            `json:"points_step"`
	MaxPoints  int            `json:"max_points"`
	Sources    map[string]int `json:"sources"`
	Tiers      []RoadTierSpec `json:"tiers"`
}

var roadTierSpecs = [RoadTiers]RoadTierSpec{
	{Tier: 0, Points: 100, Reward: Cost{Stone: 300, Herb: 150}},
	{Tier: 1, Points: 200, Reward: Cost{Stone: 400, Ore: 200}, Essence: 30},
	{Tier: 2, Points: 300, Reward: Cost{Stone: 500, Herb: 250}, Pills: map[string]int{PillQi: 2}},
	{Tier: 3, Points: 400, Reward: Cost{Stone: 600, Ore: 300}, Essence: 50, Rare: map[string]int{RareFruit: 1}},
	{Tier: 4, Points: 500, Reward: Cost{Stone: 800, Herb: 350, Ore: 350}, Essence: 60, Pills: map[string]int{PillBreak: 1}},
	{Tier: 5, Points: 600, Reward: Cost{Stone: 1000, Herb: 450}, Essence: 80, Rare: map[string]int{RareFruit: 2}},
	{Tier: 6, Points: 700, Reward: Cost{Stone: 1200, Ore: 550}, Essence: 100, Pills: map[string]int{PillQi: 3, PillBreak: 1}},
	{Tier: 7, Points: 800, Reward: Cost{Stone: 1500, Herb: 600, Ore: 600}, Essence: 120, Rare: map[string]int{RareLingzhi: 1}},
	{Tier: 8, Points: 900, Reward: Cost{Stone: 1800, Herb: 700, Ore: 700}, Essence: 150, Pills: map[string]int{PillMarrow: 1}},
	{Tier: 9, Points: 1000, Reward: Cost{Stone: 2500, Herb: 900, Ore: 900}, Essence: 200, Pills: map[string]int{PillMarrow: 1}, Rare: map[string]int{RareLingzhi: 1}, GearDrop: true},
}

// RoadMonth 把日历日期(YYYY-MM-DD)或月份(YYYY-MM)规范化为月份标识。
func RoadMonth(day string) string {
	s := strings.TrimSpace(day)
	if len(s) >= 7 && s[4] == '-' {
		return s[:7]
	}
	return s
}

func roadMonthFor(h *Hero, s *Sect, now int64) string {
	if day := activeTideDay(h, s); day != "" {
		return RoadMonth(day)
	}
	if h != nil && h.Day != "" {
		return RoadMonth(h.Day)
	}
	if s != nil && s.Daily.Day != "" {
		return RoadMonth(s.Daily.Day)
	}
	if now > 0 {
		return time.Unix(now, 0).Local().Format("2006-01")
	}
	return ""
}

// RoadRulesOf 返回问道路引的 10 档奖励与道行点来源规则。
func RoadRulesOf() RoadRules {
	return RoadRules{
		MaxTiers:   RoadTiers,
		PointsStep: RoadPointsStep,
		MaxPoints:  RoadMaxPoints,
		Sources: map[string]int{
			"battle":   RoadPtsBattle,
			"tide":     RoadPtsTide,
			"craft":    RoadPtsCraft,
			"basin":    RoadPtsBasin,
			"activity": RoadPtsActivity,
		},
		Tiers: slices.Clone(roadTierSpecs[:]),
	}
}

func roadTierForPoints(pts int) int {
	if pts <= 0 {
		return 0
	}
	return min(pts/RoadPointsStep, RoadTiers)
}

func (h *Hero) rollRoadMonth(month string) *DaoRoad {
	m := RoadMonth(month)
	if h.Road == nil {
		h.Road = &DaoRoad{Month: m}
		return h.Road
	}
	if cur := roadTierForPoints(h.Road.Points); cur > h.Road.BestTier {
		h.Road.BestTier = cur
	}
	if m != "" && h.Road.Month != m {
		h.Road.Month = m
		h.Road.Points = 0
		h.Road.Claimed = 0
	}
	return h.Road
}

// IsSectRoadActivity 判断本次宗门操作是否计入问道路引。批量领奖、同一步推进并结算都只计一次。
func IsSectRoadActivity(action string, evs []Ev) bool {
	switch action {
	case "daily_claim", "daily_claim_all":
		return countEvs(evs, "daily") > 0
	case "daily_chest":
		return countEvs(evs, "daily_chest") > 0
	case "expedition_step":
		return countEvs(evs, "expedition_step") > 0 || countEvs(evs, "expedition") > 0
	default:
		return false
	}
}

// AddRoadPoints 为主角本月问道路引累计道行点；跨月时自动清零当月点数与领奖位图并保留历史最高档位。
func (h *Hero) AddRoadPoints(month string, pts int) {
	if h == nil || pts <= 0 {
		return
	}
	m := RoadMonth(month)
	if m == "" {
		return
	}
	r := h.rollRoadMonth(m)
	r.Points += pts
	if tier := roadTierForPoints(r.Points); tier > r.BestTier {
		r.BestTier = tier
	}
}

// RoadTier 返回主角在指定月份(YYYY-MM 或 YYYY-MM-DD)已达到的问道路引档位数(0..10)。
func (h *Hero) RoadTier(month string) int {
	if h == nil || h.Road == nil {
		return 0
	}
	m := RoadMonth(month)
	if m != "" && h.Road.Month != m {
		return 0
	}
	return roadTierForPoints(h.Road.Points)
}

// RoadBestTier 返回主角历史最高到达的问道路引档位数(0..10)，跨月不丢失。
func (h *Hero) RoadBestTier() int {
	if h == nil || h.Road == nil {
		return 0
	}
	return min(max(h.Road.BestTier, roadTierForPoints(h.Road.Points)), RoadTiers)
}

// RoadView 返回指定月份的问道路引只读视图(不修改存档)。
func (h *Hero) RoadView(month string) *DaoRoadView {
	m := RoadMonth(month)
	points, claimed := 0, 0
	bestTier := h.RoadBestTier()
	if h != nil && h.Road != nil {
		if m == "" {
			m = h.Road.Month
		}
		if h.Road.Month == m {
			points = max(h.Road.Points, 0)
			claimed = h.Road.Claimed
		}
	}
	tierReached := roadTierForPoints(points)
	tiers := make([]RoadTierView, RoadTiers)
	claimable := 0
	for i := range roadTierSpecs {
		spec := roadTierSpecs[i]
		unlocked := i < tierReached
		isClaimed := claimed&(1<<i) != 0
		if unlocked && !isClaimed {
			claimable++
		}
		tiers[i] = RoadTierView{
			RoadTierSpec: spec,
			Unlocked:     unlocked,
			Claimed:      isClaimed,
		}
	}
	return &DaoRoadView{
		Month:     m,
		Points:    points,
		MaxPoints: RoadMaxPoints,
		Tier:      tierReached,
		BestTier:  bestTier,
		Claimed:   claimed,
		Claimable: claimable,
		Tiers:     tiers,
	}
}

// claimRoad 领取问道路引奖励：index 为 0..9 领取单档，index 为 -1 一键领取全部已达且未领档位。
func (h *Hero) claimRoad(s *Sect, index int, month string) ([]Ev, error) {
	if h == nil || s == nil {
		return nil, ErrUnavailable
	}
	m := RoadMonth(month)
	if m == "" {
		return nil, ErrUnavailable
	}
	r := h.rollRoadMonth(m)
	reached := roadTierForPoints(r.Points)

	var targets []int
	switch {
	case index == -1:
		for t := range reached {
			if r.Claimed&(1<<t) == 0 {
				targets = append(targets, t)
			}
		}
		if len(targets) == 0 {
			return nil, ErrUnavailable
		}
	case index >= 0 && index < RoadTiers:
		if index >= reached || r.Claimed&(1<<index) != 0 {
			return nil, ErrUnavailable
		}
		targets = []int{index}
	default:
		return nil, ErrAction
	}

	evs := []Ev{{K: "road_claim", N: len(targets)}}
	for _, t := range targets {
		r.Claimed |= 1 << t
		spec := roadTierSpecs[t]
		evs = append(evs, s.gain(spec.Reward)...)
		if spec.Essence > 0 {
			h.Essence += spec.Essence
			evs = append(evs, Ev{K: "hero_essence", N: spec.Essence})
		}
		for _, pill := range PillKeys {
			if count := spec.Pills[pill]; count > 0 {
				s.Pills[pill] += count
				evs = append(evs, Ev{K: "pill", S: pill, N: count})
			}
		}
		for _, rare := range RareKeys {
			if count := spec.Rare[rare]; count > 0 {
				s.Rare[rare] += count
				evs = append(evs, Ev{K: "rare", S: rare, N: count})
			}
		}
		if spec.GearDrop {
			dropEvs := h.RollGearDrop(s, max(h.Realm, 4), NodeBoss)
			for i := range dropEvs {
				if dropEvs[i].K == "hero_gear_drop" && dropEvs[i].V < 3 {
					if _, g := h.gearByID(dropEvs[i].N); g != nil {
						upgraded := rollGear(&s.Rng, g.Slot, min(max(h.Realm, 0), MaxRealm), 3)
						upgraded.Id = g.Id
						*g = *upgraded
						dropEvs[i].V = g.Quality
					}
				} else if dropEvs[i].K == "hero_gear_overflow" && dropEvs[i].V < 3 {
					// 保证行囊溢出熔炼也按至少灵宝(3)品质折算器魂。
					minEss, _ := DismantleYield(&Gear{Quality: 3, Realm: min(max(h.Realm, 0), MaxRealm)})
					if delta := minEss - dropEvs[i].N; delta > 0 {
						h.Essence += delta
						dropEvs[i].N = minEss
						for j := i + 1; j < len(dropEvs); j++ {
							if dropEvs[j].K == "hero_essence" {
								dropEvs[j].N += delta
								break
							}
						}
					}
					dropEvs[i].V = 3
				}
			}
			evs = append(evs, dropEvs...)
		}
	}
	return evs, nil
}
