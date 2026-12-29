package wendao

import (
	"math"

	"github.com/QuantumNous/new-api/pkg/doufa"
)

const (
	tribulationRealms     = 6
	tribulationStrikes    = 3
	tribulationWardStone  = 40
	tribulationWardBonus  = 8
	tribulationSealHP     = 15
	tribulationSealDamage = 2
)

// TribulationState 按筑基至合体的顺序保存六境天劫。突破不清除旧境进度，旧档也可补渡。
type TribulationState struct {
	Trials [tribulationRealms]TribulationTrial `json:"trials"`
}

// Step 是本境单调递增的操作序号，受挫重开也不归零，防止上一轮的迟到请求命中新一轮。
// Strike 是下一道雷 (1..3)，空闲时为 0。Seal 永久保留道印和实际入账的贺礼。
type TribulationTrial struct {
	Step    int                `json:"step"`
	Strike  int                `json:"strike"`
	Temper  int                `json:"temper"`
	Warded  bool               `json:"warded,omitempty"`
	ReadyAt int64              `json:"ready_at,omitempty"`
	Seal    *TribulationReward `json:"seal,omitempty"`
}

type TribulationReward struct {
	Stone   int  `json:"stone"`
	Essence int  `json:"essence"`
	Lingzhi int  `json:"lingzhi"`
	Perfect bool `json:"perfect"`
}

type TribulationTrialView struct {
	TribulationTrial
	BodyChance int `json:"body_chance"`
}

type TribulationView struct {
	Trials     [tribulationRealms]TribulationTrialView `json:"trials"`
	WardStone  int                                     `json:"ward_stone"`
	WardBonus  int                                     `json:"ward_bonus"`
	SealHP     int                                     `json:"seal_hp"`
	SealDamage int                                     `json:"seal_damage"`
}

// 三雷依次考验肉身、心志与心魔。引阵卸力必过，只有硬抗掷骰。
func (trial TribulationTrial) bodyChance() int {
	// 与应雷时的范围校验一致，异常旧档不能参与乘法或获得虚假的成功率。
	if trial.Strike < 0 || trial.Strike > tribulationStrikes {
		return 0
	}
	chance := 90 - 5*(max(1, trial.Strike)-1)
	if trial.Strike > 0 && trial.Warded {
		chance += tribulationWardBonus
	}
	return chance
}

func (h *Hero) tribulationView() TribulationView {
	v := TribulationView{
		WardStone: tribulationWardStone, WardBonus: tribulationWardBonus,
		SealHP: tribulationSealHP, SealDamage: tribulationSealDamage,
	}
	for i := range v.Trials {
		if h.Tribulation != nil {
			v.Trials[i].TribulationTrial = h.Tribulation.Trials[i]
			if seal := v.Trials[i].Seal; seal != nil {
				copySeal := *seal
				v.Trials[i].Seal = &copySeal
			}
		}
		v.Trials[i].BodyChance = v.Trials[i].bodyChance()
	}
	return v
}

func (h *Hero) unlockedSealCount() int {
	count := 0
	if h.Tribulation != nil {
		for i, trial := range h.Tribulation.Trials {
			if i < h.Realm && trial.Seal != nil {
				count++
			}
		}
	}
	return count
}

func (h *Hero) tribulationMods() doufa.Mods {
	seals := h.unlockedSealCount()
	return doufa.Mods{Vigor: seals * tribulationSealHP, Damage: seals * tribulationSealDamage}
}

func (h *Hero) applyTribulation(s *Sect, a HeroAction, now int64) ([]Ev, error) {
	// 默认挑战当前境界，Index 可指定已解锁的旧境。报价始终校验角色当前境界。
	realm := a.Index
	if realm == 0 {
		realm = h.Realm
	}
	if realm < 1 || realm > h.Realm || realm > tribulationRealms {
		return nil, ErrUnavailable
	}
	state := h.Tribulation
	if state == nil {
		state = &TribulationState{}
	}
	trial := &state.Trials[realm-1]
	if a.ExpectedRealm == nil || *a.ExpectedRealm != h.Realm || a.ExpectedStep == nil || *a.ExpectedStep != trial.Step {
		return nil, ErrStaleState
	}
	if trial.Seal != nil || now < trial.ReadyAt || trial.Step < 0 || trial.Step == math.MaxInt {
		return nil, ErrUnavailable
	}
	if a.Type == "tribulation_start" {
		if trial.Strike != 0 {
			return nil, ErrUnavailable
		}
		var evs []Ev
		switch a.Item {
		case "":
		case PillHeal:
			if s.Pills[PillHeal] < 1 {
				return nil, ErrCost
			}
			s.Pills[PillHeal]--
			evs = append(evs, Ev{K: "pill", S: PillHeal, N: -1})
		case "stone":
			if s.Res.Stone < tribulationWardStone {
				return nil, ErrCost
			}
			evs = s.gain(Cost{Stone: -tribulationWardStone})
		default:
			return nil, ErrAction
		}
		*trial = TribulationTrial{Step: trial.Step + 1, Strike: 1, Warded: a.Item != ""}
		h.Tribulation = state
		return evs, nil
	}

	if trial.Strike < 1 || trial.Strike > tribulationStrikes || trial.Temper < trial.Strike-1 || trial.Temper > 2*(trial.Strike-1) {
		return nil, ErrUnavailable
	}
	if a.Option != "steady" && a.Option != "body" {
		return nil, ErrAction
	}
	if a.Option == "body" && now > math.MaxInt64-60 {
		return nil, ErrUnavailable
	}
	temper := trial.Temper + 1 + boolInt(a.Option == "body")
	var reward *TribulationReward
	if trial.Strike == tribulationStrikes {
		reward = tribulationReward(realm, temper)
		if stockGain(s.Res.Stone, reward.Stone) != reward.Stone || stockGain(h.Essence, reward.Essence) != reward.Essence ||
			s.Rare == nil || stockGain(s.Rare[RareLingzhi], reward.Lingzhi) != reward.Lingzhi {
			return nil, ErrItemLimit
		}
	}
	if a.Option == "body" && !s.Rng.Chance(trial.bodyChance()) {
		failed := Ev{K: "tribulation_fail", N: realm, V: trial.Strike}
		*trial = TribulationTrial{Step: trial.Step + 1, ReadyAt: now + 60}
		return []Ev{failed}, nil
	}
	trial.Temper = temper
	trial.Step++
	if trial.Strike < tribulationStrikes {
		trial.Strike++
		return nil, nil
	}

	trial.Strike, trial.Seal = 0, reward
	evs := s.gain(Cost{Stone: reward.Stone})
	h.Essence += reward.Essence
	s.Rare[RareLingzhi] += reward.Lingzhi
	return append(evs, Ev{K: "hero_essence", N: reward.Essence}, Ev{K: "rare", S: RareLingzhi, N: reward.Lingzhi}), nil
}

// 稳渡三雷保底 3 点，每次硬抗多 1 点，三次硬抗满 6 点另加一份本境基础贺礼。
func tribulationReward(realm, temper int) *TribulationReward {
	hard := temper - tribulationStrikes
	gifts := 1
	if hard == tribulationStrikes {
		gifts++
	}
	return &TribulationReward{
		Stone: 100*realm*gifts + 40*hard, Essence: 4*realm*gifts + 2*hard,
		Lingzhi: gifts, Perfect: gifts == 2,
	}
}
