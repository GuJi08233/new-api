package wendao

import "slices"

// TowerFloorIntel 只描述下一层已有的守关特征，不参与斗法配置。
type TowerFloorIntel struct {
	Floor int      `json:"floor"`
	Tags  []string `json:"tags"`
	Tip   string   `json:"tip"`
}

func (f *TowerFloor) intel() *TowerFloorIntel {
	intel := &TowerFloorIntel{Floor: f.Floor}
	switch {
	case slices.Contains(f.Enemies, "array_warden"):
		intel.Tags, intel.Tip = []string{"boss", "shield"}, "breakShield"
	case f.Boss:
		intel.Tags, intel.Tip = []string{"boss", "charge"}, "burst"
	case slices.Contains(f.Enemies, "abyss_guard") || slices.Contains(f.Enemies, "fox_guard"):
		intel.Tags, intel.Tip = []string{"waves", "charge"}, "dodge"
	case slices.Contains(f.Enemies, "crystal_golem"):
		intel.Tags, intel.Tip = []string{"waves", "barrage"}, "weave"
	default:
		intel.Tags, intel.Tip = []string{"waves", "ranged"}, "focus"
	}
	return intel
}

// TowerMilestone 的档位从 1 开始。进度直接取本周层数，包含星枢跃层。
type TowerMilestone struct {
	Tier      int     `json:"tier"`
	Floor     int     `json:"floor"`
	Claimed   bool    `json:"claimed"`
	Claimable bool    `json:"claimable"`
	Reward    Cost    `json:"reward"`
	Exp       float64 `json:"exp"`
}

func (h *Hero) towerMilestones(week string) []TowerMilestone {
	boxes := []TowerMilestone{
		{Floor: 1, Reward: Cost{Stone: 40, Herb: 10}, Exp: 25},
		{Floor: 3, Reward: Cost{Stone: 80, Herb: 20}, Exp: 50},
		{Floor: 5, Reward: Cost{Stone: 120, Herb: 30}, Exp: 75},
	}
	floor := h.TowerWeekFloor(week)
	// 与关卡规格的有效范围一致。最后一层没有下一层，仍可领取本周奖励。
	available := week != "" && h.TowerUnlocked() && h.Battle == nil &&
		h.TowerMilestoneWeek <= week && floor <= maxTowerFloor
	for i := range boxes {
		box := &boxes[i]
		box.Tier = i + 1
		box.Claimed = h.TowerMilestoneWeek == week && h.TowerMilestoneMask&(1<<i) != 0
		box.Claimable = available && !box.Claimed && floor >= box.Floor
	}
	return boxes
}

// 预览与领取都按剩余容量计奖，领取时已先结清自然闭关。
func (box *TowerMilestone) capReward(h *Hero, s *Sect) {
	box.Reward = box.Reward.cappedByStock(s.Res)
	box.Exp = min(box.Exp, h.expCapacity())
}

func (h *Hero) claimTowerMilestone(s *Sect, week string, box TowerMilestone) []Ev {
	if h.TowerMilestoneWeek != week {
		h.TowerMilestoneWeek, h.TowerMilestoneMask = week, 0
	}
	h.TowerMilestoneMask |= 1 << (box.Tier - 1)
	box.capReward(h, s)
	s.gain(box.Reward)
	evs := h.addExp(box.Exp)
	return append(evs, Ev{K: "hero_tower_milestone", N: box.Floor, Stone: box.Reward.Stone, Herb: box.Reward.Herb, Exp: box.Exp})
}
