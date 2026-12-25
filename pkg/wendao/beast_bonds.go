package wendao

import "github.com/QuantumNous/new-api/pkg/doufa"

// Round 13 灵兽羁绊谱只从当前已孵化灵兽计算。它没有任何存档字段，放生或孵化
// 会在下一次视图与结算时立即反映。这里的加成只服务洞府修行，不进入九幽秘境。

// BeastBondCultivationBonus 是羁绊谱汇总的洞府与修行加成，数值均为百分比。
type BeastBondCultivationBonus struct {
	CultivatePct int `json:"cultivate_pct"`
	TravelPct    int `json:"travel_pct"`
	FeedExpPct   int `json:"feed_exp_pct"`
}

// BeastCultivationBond 是一项实时派生的羁绊。RequiredKinds 只包含 beast.go
// 中真实存在的种类标识，阶段、觉醒和亲密条件则由 Progress 表示。
type BeastCultivationBond struct {
	Id            string                    `json:"id"`
	Unlocked      bool                      `json:"unlocked"`
	Progress      int                       `json:"progress"`
	Target        int                       `json:"target"`
	RequiredKinds []string                  `json:"required_kinds"`
	Bonus         BeastBondCultivationBonus `json:"bonus"`
	Summary       string                    `json:"summary,omitempty"`
}

// BeastBondsView 是 HeroView 中的紧凑羁绊视图。Bonds、CurrentActiveIds、
// CurrentOwnedCount 与 Summary 只从当前灵兽派生。旧的 Mods、PowerPct、ActiveIds
// 与 OwnedCount 字段保留给历练构筑页面和旧客户端，Round 13 面板使用当前字段。
type BeastBondsView struct {
	OwnedCount        int                       `json:"owned_count"`
	CurrentOwnedCount int                       `json:"current_owned_count"`
	TotalCount        int                       `json:"total_count"`
	ActiveIds         []string                  `json:"active_ids"`
	CurrentActiveIds  []string                  `json:"current_active_ids"`
	Bonds             []BeastCultivationBond    `json:"bonds"`
	Summary           BeastBondCultivationBonus `json:"summary"`
	Mods              doufa.Mods                `json:"mods,omitempty"`
	PowerPct          int                       `json:"power_pct,omitempty"`
}

type beastCultivationBondRule struct {
	id            string
	requiredKinds []string
	target        int
	bonus         BeastBondCultivationBonus
	summary       string
	progress      func([]*Beast) int
}

var beastCultivationBondRules = []beastCultivationBondRule{
	{
		id:            "element_trio",
		requiredKinds: []string{BeastTiger, BeastDeer, BeastTurtle},
		target:        3,
		bonus:         BeastBondCultivationBonus{CultivatePct: 2},
		summary:       "三种五行灵兽共鸣，闭关修为速率 +2%",
		progress: func(beasts []*Beast) int {
			return countKinds(beasts, BeastTiger, BeastDeer, BeastTurtle)
		},
	},
	{
		id:            "element_full",
		requiredKinds: []string{BeastTiger, BeastDeer, BeastTurtle, BeastBird, BeastApe},
		target:        5,
		bonus:         BeastBondCultivationBonus{CultivatePct: 5},
		summary:       "五行灵兽集齐，闭关修为速率 +5%",
		progress: func(beasts []*Beast) int {
			return countKinds(beasts, BeastTiger, BeastDeer, BeastTurtle, BeastBird, BeastApe)
		},
	},
	{
		id:            "fox_aura",
		requiredKinds: []string{BeastFox},
		target:        1,
		bonus:         BeastBondCultivationBonus{TravelPct: 2},
		summary:       "九尾灵狐引路，游历收益 +2%",
		progress: func(beasts []*Beast) int {
			return countKinds(beasts, BeastFox)
		},
	},
	{
		id:            "sacred_chorus",
		requiredKinds: slicesCloneStrings(BeastKinds),
		target:        2,
		bonus:         BeastBondCultivationBonus{TravelPct: 4},
		summary:       "拥有两只二阶灵兽，游历收益 +4%",
		progress: func(beasts []*Beast) int {
			return countBeasts(beasts, func(b *Beast) bool { return b.Stage >= 1 })
		},
	},
	{
		id:            "awakened_echo",
		requiredKinds: slicesCloneStrings(BeastKinds),
		target:        1,
		bonus:         BeastBondCultivationBonus{CultivatePct: 3},
		summary:       "拥有一只觉醒灵兽，闭关修为速率 +3%",
		progress: func(beasts []*Beast) int {
			return countBeasts(beasts, func(b *Beast) bool { return b.Awaken >= 1 })
		},
	},
	{
		id:            "heart_companions",
		requiredKinds: slicesCloneStrings(BeastKinds),
		target:        3,
		bonus:         BeastBondCultivationBonus{FeedExpPct: 10},
		summary:       "三只高亲密灵兽相伴，喂养经验 +10%",
		progress: func(beasts []*Beast) int {
			return countBeasts(beasts, func(b *Beast) bool { return b.Bond >= 80 })
		},
	},
}

func slicesCloneStrings(values []string) []string {
	return append([]string(nil), values...)
}

func hatchedBeasts(beasts []*Beast) []*Beast {
	out := make([]*Beast, 0, len(beasts))
	for _, b := range beasts {
		if b != nil && b.Hatch == 0 && containsBeastKind(b.Kind) {
			out = append(out, b)
		}
	}
	return out
}

func containsBeastKind(kind string) bool {
	for _, candidate := range BeastKinds {
		if candidate == kind {
			return true
		}
	}
	return false
}

func countKinds(beasts []*Beast, kinds ...string) int {
	seen := make(map[string]bool, len(kinds))
	for _, b := range beasts {
		for _, kind := range kinds {
			if b.Kind == kind {
				seen[kind] = true
				break
			}
		}
	}
	return len(seen)
}

func countBeasts(beasts []*Beast, matches func(*Beast) bool) int {
	count := 0
	for _, b := range beasts {
		if matches(b) {
			count++
		}
	}
	return count
}

// BeastBondsView 返回当前已孵化灵兽的六项羁绊。六项 Bonds 与 Summary 不读取
// BeastDex，因此历史图鉴或手工构造的旧字段不会让当前羁绊虚假解锁。
func (h *Hero) BeastBondsView() BeastBondsView {
	return h.beastBondsView(h.BeastBondSummary())
}

func (h *Hero) beastBondsView(battle BeastBondSummary) BeastBondsView {
	beasts := hatchedBeasts(h.Beasts)
	view := BeastBondsView{
		OwnedCount:        battle.OwnedCount,
		CurrentOwnedCount: len(uniqueBeastKinds(beasts)),
		TotalCount:        battle.TotalCount,
		ActiveIds:         battle.ActiveIds,
		Mods:              battle.Mods,
		PowerPct:          battle.PowerPct,
		CurrentActiveIds:  []string{},
		Bonds:             make([]BeastCultivationBond, 0, len(beastCultivationBondRules)),
	}
	for _, rule := range beastCultivationBondRules {
		progress := min(rule.progress(beasts), rule.target)
		unlocked := progress >= rule.target
		bond := BeastCultivationBond{
			Id: rule.id, Unlocked: unlocked, Progress: progress, Target: rule.target,
			RequiredKinds: slicesCloneStrings(rule.requiredKinds), Bonus: rule.bonus,
		}
		view.Bonds = append(view.Bonds, bond)
		if unlocked {
			view.CurrentActiveIds = append(view.CurrentActiveIds, rule.id)
			view.Summary.add(rule.bonus)
		}
	}
	return view
}

func uniqueBeastKinds(beasts []*Beast) map[string]bool {
	seen := make(map[string]bool, len(beasts))
	for _, b := range beasts {
		seen[b.Kind] = true
	}
	return seen
}

func (bonus *BeastBondCultivationBonus) add(other BeastBondCultivationBonus) {
	bonus.CultivatePct += other.CultivatePct
	bonus.TravelPct += other.TravelPct
	bonus.FeedExpPct += other.FeedExpPct
}

// BeastBondCultivationBonus 只汇总修行加成，避免为结算构造历史图鉴和展示明细。
func (h *Hero) BeastBondCultivationBonus() BeastBondCultivationBonus {
	beasts := hatchedBeasts(h.Beasts)
	var bonus BeastBondCultivationBonus
	for _, rule := range beastCultivationBondRules {
		if rule.progress(beasts) >= rule.target {
			bonus.add(rule.bonus)
		}
	}
	return bonus
}

func (h *Hero) beastFeedExpAt(baseExp int, day string) int {
	exp := BeastFeedExpAt(baseExp, day)
	pct := h.BeastBondCultivationBonus().FeedExpPct + h.MeridianResonanceBonus().FeedExpPct
	if pct <= 0 || exp <= 0 {
		return exp
	}
	return (exp*(100+pct) + 50) / 100
}

// BeastBondRulesOfCultivation exposes the six pure rules without introducing save data.
func BeastBondRulesOfCultivation() []BeastCultivationBond {
	out := make([]BeastCultivationBond, 0, len(beastCultivationBondRules))
	for _, rule := range beastCultivationBondRules {
		out = append(out, BeastCultivationBond{Id: rule.id, Target: rule.target,
			RequiredKinds: slicesCloneStrings(rule.requiredKinds), Bonus: rule.bonus})
	}
	return out
}
