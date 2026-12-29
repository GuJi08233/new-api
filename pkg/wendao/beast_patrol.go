package wendao

import (
	"fmt"
	"math"
	"slices"
)

// 灵兽寻宝巡游：只使用洞府与兽苑资源，绝不产生游戏币，也不读取九幽秘境的进度。
const (
	MaxBeastPatrols        = 2
	BeastPatrolMistValley  = "mist_valley"
	BeastPatrolStarMine    = "star_mine"
	BeastPatrolAncientRuin = "ancient_ruin"
)

// BeastPatrol 是一支已经出发的寻宝队伍。BonusPct 在出发时冻结，收取时不会因灵兽成长而改变。
type BeastPatrol struct {
	Id       int    `json:"id"`
	BeastId  int    `json:"beast_id"`
	Site     string `json:"site"`
	StartAt  int64  `json:"start_at"`
	EndAt    int64  `json:"end_at"`
	BonusPct int    `json:"bonus_pct"`
}

// BeastPatrolSiteRule 是三处灵脉的公开规则与基础收益。收益只包含灵石、灵草、玄铁、器魂和灵药。
type BeastPatrolSiteRule struct {
	Site     string `json:"site"`
	Duration int64  `json:"duration"`
	Stone    int    `json:"stone"`
	Herb     int    `json:"herb"`
	Ore      int    `json:"ore"`
	Essence  int    `json:"essence"`
	RarePct  int    `json:"rare_pct"`
}

// BeastPatrolView 带上页面计算倒计时所需的状态，不改变存档记录本身。
type BeastPatrolView struct {
	BeastPatrol
	Ready     bool  `json:"ready"`
	Remaining int64 `json:"remaining"`
}

var beastPatrolSiteRules = []BeastPatrolSiteRule{
	{Site: BeastPatrolMistValley, Duration: 2 * 60 * 60, Stone: 90, Herb: 120, Essence: 8, RarePct: 4},
	{Site: BeastPatrolStarMine, Duration: 4 * 60 * 60, Stone: 150, Ore: 150, Essence: 16, RarePct: 7},
	{Site: BeastPatrolAncientRuin, Duration: 8 * 60 * 60, Stone: 260, Herb: 130, Ore: 90, Essence: 38, RarePct: 16},
}

// BeastPatrolRulesOf 返回可安全下发给页面的静态规则副本。
func BeastPatrolRulesOf() []BeastPatrolSiteRule {
	return slices.Clone(beastPatrolSiteRules)
}

func (h *Hero) validateBeastPatrols() error {
	if h.NextBeastPatrol < 0 {
		return fmt.Errorf("hero: invalid next_beast_patrol %d", h.NextBeastPatrol)
	}
	if len(h.BeastPatrols) == 0 {
		return nil
	}
	if len(h.BeastPatrols) > MaxBeastPatrols {
		return fmt.Errorf("hero: too many beast patrols")
	}
	maxBonus := BeastPatrolBonusPct(&Beast{Stage: len(beastStages) - 1, Awaken: MaxBeastAwaken, Bond: MaxBond})
	seen := make(map[int]bool, len(h.BeastPatrols))
	seenBeasts := make(map[int]bool, len(h.BeastPatrols))
	for i, patrol := range h.BeastPatrols {
		if patrol.Id <= 0 || seen[patrol.Id] {
			return fmt.Errorf("hero: invalid beast_patrols[%d].id %d", i, patrol.Id)
		}
		if patrol.BeastId <= 0 || seenBeasts[patrol.BeastId] {
			return fmt.Errorf("hero: invalid beast_patrols[%d].beast_id %d", i, patrol.BeastId)
		}
		if _, ok := beastPatrolRule(patrol.Site); !ok || patrol.EndAt <= patrol.StartAt || patrol.BonusPct < 0 || patrol.BonusPct > maxBonus {
			return fmt.Errorf("hero: invalid beast_patrols[%d]", i)
		}
		beast := h.beast(patrol.BeastId)
		if beast == nil || beast.Hatch != 0 || h.BeastOut == patrol.BeastId {
			return fmt.Errorf("hero: invalid beast_patrols[%d].beast_id %d", i, patrol.BeastId)
		}
		seen[patrol.Id] = true
		seenBeasts[patrol.BeastId] = true
	}
	return nil
}

func beastPatrolRule(site string) (BeastPatrolSiteRule, bool) {
	for _, rule := range beastPatrolSiteRules {
		if rule.Site == site {
			return rule, true
		}
	}
	return BeastPatrolSiteRule{}, false
}

// 领奖和召回会原地删除并移动切片元素，事件需要保留删除前的巡游记录。
func (h *Hero) beastPatrol(id int) (BeastPatrol, bool) {
	for _, patrol := range h.BeastPatrols {
		if patrol.Id == id {
			return patrol, true
		}
	}
	return BeastPatrol{}, false
}

func (h *Hero) isBeastPatrolling(id int) bool {
	for _, patrol := range h.BeastPatrols {
		if patrol.BeastId == id {
			return true
		}
	}
	return false
}

func (h *Hero) BeastPatrolViews(now int64) []BeastPatrolView {
	views := make([]BeastPatrolView, 0, len(h.BeastPatrols))
	for _, patrol := range h.BeastPatrols {
		views = append(views, BeastPatrolView{BeastPatrol: patrol, Ready: now >= patrol.EndAt, Remaining: max(patrol.EndAt-now, 0)})
	}
	return views
}

func (h *Hero) nextBeastPatrolID() int {
	next := h.NextBeastPatrol
	for _, patrol := range h.BeastPatrols {
		next = max(next, patrol.Id)
	}
	if next == int(^uint(0)>>1) {
		return 0
	}
	return next + 1
}

// BeastPatrolBonusPct 是出发时冻结的灵兽阶数、觉醒和亲密总加成。
func BeastPatrolBonusPct(b *Beast) int {
	if b == nil || b.Hatch != 0 || b.Stage < 0 || b.Stage >= len(beastStages) {
		return 0
	}
	awaken := min(max(b.Awaken, 0), MaxBeastAwaken)
	return int((beastStages[b.Stage]-1)*100+0.5) + beastAwakenPowerPct[awaken] + min(max(b.Bond, 0), MaxBond)/5
}

func (h *Hero) startBeastPatrol(id int, site string, now int64) ([]Ev, error) {
	if len(h.BeastPatrols) >= MaxBeastPatrols {
		return nil, ErrUnavailable
	}
	rule, ok := beastPatrolRule(site)
	if !ok {
		return nil, ErrAction
	}
	b, err := h.availableBeast(id)
	if err != nil {
		return nil, err
	}
	if h.BeastOut == id {
		return nil, ErrUnavailable
	}
	patrolID := h.nextBeastPatrolID()
	if patrolID == 0 {
		return nil, ErrUnavailable
	}
	patrol := BeastPatrol{Id: patrolID, BeastId: id, Site: site, StartAt: now, EndAt: now + rule.Duration, BonusPct: BeastPatrolBonusPct(b)}
	h.BeastPatrols = append(h.BeastPatrols, patrol)
	h.NextBeastPatrol = patrolID
	return []Ev{{K: "hero_beast_patrol_start", S: site, N: id, V: patrolID}}, nil
}

type beastPatrolReward struct {
	Cost    Cost
	Essence int
	Rare    string
}

func beastPatrolRewardOf(p BeastPatrol, rule BeastPatrolSiteRule, rare string) beastPatrolReward {
	scale := 100 + max(p.BonusPct, 0)
	scaled := func(n int) int { return n * scale / 100 }
	return beastPatrolReward{
		Cost:    Cost{Stone: scaled(rule.Stone), Herb: scaled(rule.Herb), Ore: scaled(rule.Ore)},
		Essence: scaled(rule.Essence),
		Rare:    rare,
	}
}

func (h *Hero) claimBeastPatrol(s *Sect, id int, now int64) ([]Ev, error) {
	patrol, ok := h.beastPatrol(id)
	if !ok {
		return nil, ErrAction
	}
	if now < patrol.EndAt {
		return nil, ErrUnavailable
	}
	rule, ok := beastPatrolRule(patrol.Site)
	if !ok {
		return nil, ErrAction
	}
	b := h.beast(patrol.BeastId)
	if b == nil {
		return nil, ErrUnavailable
	}
	rare := ""
	// BonusPct 已冻结阶数、觉醒和亲密，珍稀概率也从冻结快照派生，领奖前成长不会改变结果规则。
	if s.Rng.Chance(min(rule.RarePct+max(patrol.BonusPct, 0)/8, 80)) {
		rare = RareKeys[s.Rng.Intn(len(RareKeys))]
	}
	reward := beastPatrolRewardOf(patrol, rule, rare)
	h.BeastPatrols = slices.DeleteFunc(h.BeastPatrols, func(other BeastPatrol) bool { return other.Id == id })
	evs := s.gain(reward.Cost.cappedByStock(s.Res))
	reward.Essence = stockGain(h.Essence, reward.Essence)
	if reward.Essence > 0 {
		h.Essence += reward.Essence
		evs = append(evs, Ev{K: "hero_essence", N: reward.Essence})
	}
	if reward.Rare != "" && s.Rare[reward.Rare] < math.MaxInt {
		s.Rare[reward.Rare]++
		evs = append(evs, Ev{K: "rare", S: reward.Rare, N: 1})
	}
	claimEvent := Ev{K: "hero_beast_patrol_claim", S: patrol.Site, N: patrol.BeastId, V: patrol.Id}
	evs = append(evs, claimEvent)
	s.record(now, []Ev{claimEvent})
	return evs, nil
}

func (h *Hero) cancelBeastPatrol(id int, now int64) ([]Ev, error) {
	patrol, ok := h.beastPatrol(id)
	if !ok {
		return nil, ErrAction
	}
	if now >= patrol.EndAt {
		return nil, ErrUnavailable
	}
	h.BeastPatrols = slices.DeleteFunc(h.BeastPatrols, func(other BeastPatrol) bool { return other.Id == id })
	return []Ev{{K: "hero_beast_patrol_cancel", S: patrol.Site, N: patrol.BeastId, V: patrol.Id}}, nil
}
