package wendao

import "math"

const (
	treeMaxCharges = 12
	treeRecharge   = 30 * 60
	treePityLimit  = 10
)

// 到达各级所需的累计摇树次数。炼气即开，首次五连升级，满级后仍累计次数。
var treeThresholds = [...]int{0, 5, 15, 35, 70, 120, 190, 285, 410, 570}

// SpiritTreeState 只存上次结算结果。满露不积攒回复时间，Today 随 Hero.Day 切日。
type SpiritTreeState struct {
	Charges      int   `json:"charges"`
	NextChargeAt int64 `json:"next_charge_at"`
	TotalShakes  int   `json:"total_shakes"`
	Today        int   `json:"today"`
	Pity         int   `json:"pity"`
}

// SpiritTreePool 为当前等级非保底时的概率。金枝先判法器，否则在已解锁灵药中等概率抽取。
type SpiritTreePool struct {
	CommonPct  int      `json:"common_pct"`
	SpiritPct  int      `json:"spirit_pct"`
	GoldPct    int      `json:"gold_pct"`
	YieldPct   int      `json:"yield_pct"`
	Rare       []string `json:"rare"`
	GearPct    int      `json:"gear_pct"`
	MinQuality int      `json:"min_quality"`
}

type SpiritTreeView struct {
	SpiritTreeState
	Dew             SpiritTreeDewView `json:"dew"`
	MaxCharges      int               `json:"max_charges"`
	RechargeSeconds int               `json:"recharge_seconds"`
	Level           int               `json:"level"`
	MaxLevel        int               `json:"max_level"`
	Exp             int               `json:"exp"`
	ExpNeed         int               `json:"exp_need"`
	PityLimit       int               `json:"pity_limit"`
	Pool            SpiritTreePool    `json:"pool"`
}

// SpiritTreeReward 是一次摇树的实际入账。Overflow 是法器折算的额外器魂，和基础 Essence 分列。
type SpiritTreeReward struct {
	Resources  Cost   `json:"resources"`
	Essence    int    `json:"essence,omitempty"`
	Rare       string `json:"rare,omitempty"`
	GearSlot   string `json:"gear_slot,omitempty"`
	Quality    int    `json:"quality,omitempty"`
	GearID     int    `json:"gear_id,omitempty"`
	Overflow   int    `json:"overflow,omitempty"`
	Guaranteed bool   `json:"guaranteed,omitempty"`
	LevelUp    int    `json:"level_up,omitempty"`
	RoadPoints int    `json:"road_points,omitempty"`
}

func spiritTreePool(level, realm int) SpiritTreePool {
	p := SpiritTreePool{
		SpiritPct: 24, GoldPct: 3 + level,
		YieldPct: 100 + 10*(level-1) + 10*min(max(realm, 0), MaxRealm),
		Rare:     []string{RareFruit},
	}
	p.CommonPct = 100 - p.SpiritPct - p.GoldPct
	if level >= 3 {
		p.Rare = append(p.Rare, RareLingzhi)
	}
	if level >= 6 {
		p.Rare = append(p.Rare, RareLotus) // 七彩莲也是洗髓丹的丹材。
	}
	if level >= 4 {
		p.GearPct = 10 + 2*(level-4)
		p.MinQuality = 2
		if level >= 8 {
			p.MinQuality = 3
		}
	}
	return p
}

// normalize 旧档空状态从满露开始。已有进度但缺回复时间时，以存档的上次闭关结算时间为准，
// 不能用每次查看的当前时间，否则零露时会一直等不到第一滴。
func (state *SpiritTreeState) normalize(last int64) {
	if *state == (SpiritTreeState{}) {
		state.Charges = treeMaxCharges
	}
	state.TotalShakes = max(0, state.TotalShakes)
	state.Today = max(0, state.Today)
	state.Pity = min(max(state.Pity, 0), treePityLimit-1)
	state.Charges = min(max(state.Charges, 0), treeMaxCharges)
	if state.Charges == treeMaxCharges {
		state.NextChargeAt = 0
	} else if state.NextChargeAt <= 0 {
		state.NextChargeAt = min(max(last, 0), math.MaxInt64-treeRecharge) + treeRecharge
	}
}

// SpiritTreeView 在副本上一次算完离线回复，读档与查看都不改存档、不掷骰。
func (h *Hero) SpiritTreeView(now int64, day string) SpiritTreeView {
	var state SpiritTreeState
	if h.SpiritTree != nil {
		state = *h.SpiritTree
	}
	state.normalize(h.Last)
	if h.Day != day {
		state.Today = 0
	}
	if state.NextChargeAt > 0 && now >= state.NextChargeAt {
		gained := min(int64(treeMaxCharges-state.Charges), 1+(now-state.NextChargeAt)/treeRecharge)
		state.Charges += int(gained)
		if state.Charges == treeMaxCharges {
			state.NextChargeAt = 0
		} else {
			delta := gained * treeRecharge
			state.NextChargeAt = min(state.NextChargeAt, math.MaxInt64-delta) + delta
		}
	}
	level := 1
	for level < len(treeThresholds) && state.TotalShakes >= treeThresholds[level] {
		level++
	}
	v := SpiritTreeView{
		SpiritTreeState: state, MaxCharges: treeMaxCharges, RechargeSeconds: treeRecharge,
		Level: level, MaxLevel: len(treeThresholds), PityLimit: treePityLimit,
		Pool: spiritTreePool(level, h.Realm), Dew: h.SpiritTreeDewView(now),
	}
	if level < v.MaxLevel {
		v.Exp = state.TotalShakes - treeThresholds[level-1]
		v.ExpNeed = treeThresholds[level] - treeThresholds[level-1]
	}
	return v
}

func (h *Hero) shakeSpiritTree(s *Sect, a HeroAction, now int64, day string) ([]Ev, error) {
	count := a.Count
	if count == 0 {
		count = 1
	}
	if count != 1 && count != 5 {
		return nil, ErrAction
	}
	if now < max(h.Last, s.Last) || now > math.MaxInt64-treeRecharge {
		return nil, ErrStaleState
	}
	v := h.SpiritTreeView(now, day)
	if a.ExpectedLevel != nil && *a.ExpectedLevel != v.Level {
		return nil, ErrStaleState
	}
	if v.Charges == 0 {
		return nil, ErrUnavailable
	}
	count = min(count, v.Charges)
	if v.Charges == treeMaxCharges {
		v.NextChargeAt = now + treeRecharge
	}
	v.Charges -= count
	evs := make([]Ev, 0, count)
	for i := range count {
		grade := "common"
		reward := &SpiritTreeReward{Guaranteed: v.Pity == treePityLimit-1}
		roll := s.Rng.Intn(100)
		switch {
		case reward.Guaranteed || roll < v.Pool.GoldPct:
			grade = "gold"
			v.Pity = 0
			reward.Resources = Cost{Stone: 65, Herb: 30, Ore: 20}
			reward.Essence = 5
			if v.Pool.GearPct > 0 && s.Rng.Chance(v.Pool.GearPct) {
				// 行囊或编号已满时沿用原掉落掷点和熔炼规则，在空库存副本中计算折算量。
				recipient := h
				if !h.canStoreGear() {
					recipient = &Hero{GearBag: make([]*Gear, MaxGearBag)}
				}
				drop := recipient.RollGuaranteedGearDrop(s, h.Realm, v.Pool.MinQuality)[0]
				reward.GearSlot, reward.Quality = drop.S, drop.V
				if drop.K == "hero_gear_overflow" {
					reward.Overflow = stockGain(h.Essence, drop.N)
					h.Essence += reward.Overflow
				} else {
					reward.GearID = drop.N
				}
			} else {
				reward.Rare = v.Pool.Rare[s.Rng.Intn(len(v.Pool.Rare))]
				if s.Rare == nil {
					s.Rare = map[string]int{}
				}
				if stockGain(s.Rare[reward.Rare], 1) > 0 {
					s.Rare[reward.Rare]++
				} else {
					reward.Rare = ""
				}
			}
		case roll < v.Pool.GoldPct+v.Pool.SpiritPct:
			grade = "spirit"
			v.Pity++
			reward.Resources = Cost{Stone: 16, Herb: 8, Ore: 6}
			reward.Essence = 1
		default:
			v.Pity++
			switch s.Rng.Intn(3) {
			case 0:
				reward.Resources.Stone = s.Rng.Range(10, 16)
			case 1:
				reward.Resources.Herb = s.Rng.Range(6, 9)
			case 2:
				reward.Resources.Ore = s.Rng.Range(4, 7)
			}
		}
		reward.Resources = reward.Resources.scale(float64(v.Pool.YieldPct) / 100).cappedByStock(s.Res)
		s.gain(reward.Resources)
		reward.Essence = stockGain(h.Essence, reward.Essence*v.Pool.YieldPct/100)
		h.Essence += reward.Essence
		v.TotalShakes += stockGain(v.TotalShakes, 1)
		v.Today += stockGain(v.Today, 1)
		if v.Today == 5 {
			month := RoadMonth(day)
			if month != "" && (h.Road == nil || h.Road.Month <= month) {
				reward.RoadPoints = 10
				if h.Road != nil && h.Road.Month == month {
					reward.RoadPoints = stockGain(h.Road.Points, 10)
				}
				h.AddRoadPoints(day, reward.RoadPoints)
			}
		}
		// 升级后的概率与倍率从下一摇生效，五连与逐次单摇完全一致。
		if v.Level < v.MaxLevel && v.TotalShakes == treeThresholds[v.Level] {
			v.Level++
			reward.LevelUp = v.Level
			v.Pool = spiritTreePool(v.Level, h.Realm)
		}
		evs = append(evs, Ev{K: "spirit_tree", S: grade, N: i + 1, Tree: reward})
	}
	state := v.SpiritTreeState
	h.SpiritTree = &state
	return evs, nil
}
