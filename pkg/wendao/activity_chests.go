package wendao

// 每个来源独立按记账日计分，超过 100 分仍能查看各项实际进度。
type ActivitySource struct {
	Key       string `json:"key"`
	Each      int    `json:"each"`
	Points    int    `json:"points"`
	MaxPoints int    `json:"max_points"`
}

func activitySource(key string, count, each, limit int) ActivitySource {
	return ActivitySource{Key: key, Each: each, Points: min(max(count, 0), limit) * each, MaxPoints: limit * each}
}

type ActivityChestReward struct {
	Cost
	Essence int `json:"essence,omitempty"`
	Qi      int `json:"qi,omitempty"`
}

type ActivityChestTier struct {
	Tier      int                 `json:"tier"`
	Threshold int                 `json:"threshold"`
	Claimed   bool                `json:"claimed"`
	Claimable bool                `json:"claimable"`
	PillFull  bool                `json:"pill_full,omitempty"`
	Reward    ActivityChestReward `json:"reward"`
}

type ActivityChestsView struct {
	Day       string               `json:"day"`
	Points    int                  `json:"points"`
	MaxPoints int                  `json:"max_points"`
	Tiers     [3]ActivityChestTier `json:"tiers"`
	Sources   []ActivitySource     `json:"sources"`
}

// activityChestsView 供只读预览和锁内领取共用。首次跨日读取时，存档里的各项日期可能尚未切换。
func (h *Hero) activityChestsView(s *Sect, day string) ActivityChestsView {
	var tasks, eligible, shakes, repeats, feeds, arena int
	if s.Daily.Day == day {
		for _, task := range s.Daily.Tasks {
			// 只按当天可计分的功课计算上限，完成即计分，领奖不再加分。
			if task.Key == TaskAbyss || task.Need <= 0 {
				continue
			}
			eligible++
			if task.Have >= task.Need {
				tasks++
			}
		}
	}
	if h.Day == day {
		repeats = h.DayRepeats
		if h.SpiritTree != nil {
			shakes = h.SpiritTree.Today
		}
	}
	for _, b := range h.Beasts {
		if b.FedDay == day {
			feeds += min(max(b.Fed, 0), BeastFeeds)
		}
	}
	if s.Arena.Day == day {
		arena = s.Arena.DayRuns
	}
	realm := min(max(h.Realm, 0), MaxRealm)
	view := ActivityChestsView{
		Day: day, MaxPoints: 100,
		Sources: []ActivitySource{
			activitySource("daily", tasks, 15, min(eligible, DailyTaskCount)),
			activitySource("tide", boolInt(h.TideDay == day && h.TideDone), 20, 1),
			activitySource("tree", shakes, 5, 6),
			activitySource("journey", repeats, 10, 5),
			activitySource("feed", feeds, 5, 3),
			activitySource("arena", arena, 15, 1),
		},
		Tiers: [3]ActivityChestTier{
			{Threshold: 30, Reward: ActivityChestReward{Cost: Cost{Stone: 80 + 20*realm, Herb: 40 + 10*realm}}},
			{Threshold: 60, Reward: ActivityChestReward{Cost: Cost{Stone: 120 + 30*realm, Ore: 40 + 10*realm}, Essence: 10}},
			{Threshold: 100, Reward: ActivityChestReward{Cost: Cost{Stone: 200 + 40*realm}, Essence: 20, Qi: 1}},
		},
	}
	for _, src := range view.Sources {
		view.Points += src.Points
	}
	view.Points = min(view.Points, view.MaxPoints)
	for i := range view.Tiers {
		tier := &view.Tiers[i]
		tier.Tier = i
		tier.Claimed = h.ActivityDay == day && h.ActivityClaimMask&(1<<i) != 0
		if !tier.Claimed && view.Points >= tier.Threshold {
			tier.Reward.Cost = tier.Reward.Cost.cappedByStock(s.Res)
			tier.Reward.Essence = stockGain(h.Essence, tier.Reward.Essence)
			tier.PillFull = tier.Reward.Qi > 0 && s.Pills[PillQi] > MaxItemStack-tier.Reward.Qi
			tier.Claimable = !tier.PillFull && tier.Reward != (ActivityChestReward{})
		}
	}
	return view
}

func (h *Hero) claimActivityChest(s *Sect, tierID int, day string) ([]Ev, error) {
	view := h.activityChestsView(s, day)
	for i := range view.Tiers {
		tier := &view.Tiers[i]
		if tierID != tier.Tier && tierID != tier.Threshold {
			continue
		}
		if tier.PillFull {
			return nil, ErrItemLimit
		}
		if !tier.Claimable {
			return nil, ErrUnavailable
		}
		h.ActivityDay = day
		h.ActivityClaimMask |= 1 << tier.Tier
		reward := tier.Reward
		evs := []Ev{{K: "hero_activity_chest", N: tier.Threshold}}
		evs = append(evs, s.gain(reward.Cost)...)
		if reward.Essence > 0 {
			h.Essence += reward.Essence
			evs = append(evs, Ev{K: "hero_essence", N: reward.Essence})
		}
		if reward.Qi > 0 {
			s.Pills[PillQi] += reward.Qi
			evs = append(evs, Ev{K: "pill", S: PillQi, N: reward.Qi})
		}
		return evs, nil
	}
	return nil, ErrAction
}
