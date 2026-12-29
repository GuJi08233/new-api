package wendao

// TribulationPrepView 只随 HeroView 下发。天雷不消耗气血或护心次数，
// 两项余量即历练开局值（已含道印、药力等），不参与硬抗判定。
type TribulationPrepView struct {
	Realm         int                  `json:"realm"`
	Strike        int                  `json:"strike"`
	Locked        bool                 `json:"locked"`
	Complete      bool                 `json:"complete"`
	Grade         string               `json:"grade"`
	Readiness     int                  `json:"readiness"`
	Resistance    int                  `json:"resistance"` // 已生效的避雷阵加成，单位为百分点
	HPMargin      int                  `json:"hp_margin"`
	HPCap         int                  `json:"hp_cap"`
	DefenseMargin int                  `json:"defense_margin"`
	DefenseCap    int                  `json:"defense_cap"`
	Tips          []TribulationPrepTip `json:"tips"`
}

type TribulationPrepTip struct {
	Key    string `json:"key"`
	Target string `json:"target"`
	N      int    `json:"n,omitempty"`
}

func (v *HeroView) tribulationPrepView(s *Sect) TribulationPrepView {
	base := max(0, v.FightMaxHP) - min(max(0, v.FightMods.Vigor), max(0, v.FightMaxHP))
	prep := TribulationPrepView{
		HPMargin: v.FightMaxHP, HPCap: base + stockGain(base, journeyVigorCap),
		DefenseMargin: v.FightMods.Ward, DefenseCap: journeyWardCap,
		Tips: make([]TribulationPrepTip, 0, 3),
	}
	// 按境界补齐最早缺的道印。受挫重开从第一雷算，等待解锁不等于六境圆满。
	var trial TribulationTrialView
	for i, entry := range v.Tribulation.Trials {
		if entry.Seal == nil {
			prep.Realm, trial = i+1, entry
			break
		}
	}
	if prep.Realm == 0 {
		prep.Complete, prep.Grade, prep.Readiness = true, "S", 100
		return prep
	}
	prep.Locked = prep.Realm > v.Realm
	if trial.Strike < 0 || trial.Strike > tribulationStrikes {
		prep.Grade = "C"
		return prep
	}
	prep.Strike = max(1, trial.Strike)
	if trial.Strike > 0 && trial.Warded {
		prep.Resistance = v.Tribulation.WardBonus
	}
	// 复用本雷硬抗报价。背包有丹药或灵石不等于已经布阵。
	prep.Readiness = min(100, max(0, trial.BodyChance))
	switch {
	case prep.Readiness >= 95:
		prep.Grade = "S"
	case prep.Readiness >= 90:
		prep.Grade = "A"
	case prep.Readiness >= 85:
		prep.Grade = "B"
	default:
		prep.Grade = "C"
	}
	if prep.Locked || s == nil {
		return prep
	}

	// 按本雷安全收益排序：稳渡必过，首雷前可布阵（同效优先用丹），最后才考虑历练属性。
	prep.Tips = append(prep.Tips, TribulationPrepTip{Key: "steady", Target: "tribulation"})
	if trial.Strike == 0 {
		var ward TribulationPrepTip
		heal, ok := pillSpec(PillHeal)
		switch {
		case s.Pills[PillHeal] > 0:
			ward = TribulationPrepTip{Key: "heal", Target: "tribulation"}
		case s.Res.Stone >= v.Tribulation.WardStone:
			ward = TribulationPrepTip{Key: "stone", Target: "tribulation", N: v.Tribulation.WardStone}
		case ok && s.IsFounded() && s.Buildings[BuildingAlchemy] >= heal.Alchemy && s.afford(s.officerCraftCost(heal, 1, v.Now)):
			ward = TribulationPrepTip{Key: "brew", Target: "alchemy"}
		default:
			ward = TribulationPrepTip{Key: "gather", Target: "map", N: v.Tribulation.WardStone - max(0, s.Res.Stone)}
		}
		prep.Tips = append(prep.Tips, ward)
	}
	level := v.Cave[RoomSpring]
	gain := min(springHP, prep.HPCap-prep.HPMargin, v.Sheet.HPCap-max(0, v.MaxHP))
	if gain > 0 && level >= 0 && level < v.RoomCap && s.afford(RoomCost(RoomSpring, level+1)) {
		prep.Tips = append(prep.Tips, TribulationPrepTip{Key: "spring", Target: "rooms", N: gain})
	}
	return prep
}
