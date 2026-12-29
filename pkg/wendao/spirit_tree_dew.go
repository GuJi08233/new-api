package wendao

import "time"

// SpiritTreeDewState is the compact persisted state for the free daily root
// watering ritual. The day is UTC so a player's daily window is independent of
// the server's local timezone. The counters are deliberately kept separate so
// a broken streak never erases the lifetime total.
type SpiritTreeDewState struct {
	LastDay     string               `json:"last_day,omitempty"`
	Streak      int                  `json:"streak,omitempty"`
	TotalDays   int                  `json:"total_days,omitempty"`
	CycleCount  int                  `json:"cycle_count,omitempty"`
	Nourishment int                  `json:"nourishment,omitempty"`
	LastReward  *SpiritTreeDewReward `json:"last_reward,omitempty"`
}

// SpiritTreeDewReward is the deterministic receipt shown after watering. The
// fortune is a stable key, translated by the client, rather than a random
// sentence stored in the save.
type SpiritTreeDewReward struct {
	Resources   Cost   `json:"resources"`
	Nourishment int    `json:"nourishment,omitempty"`
	Exp         int    `json:"exp,omitempty"`
	Fortune     string `json:"fortune"`
	Grand       bool   `json:"grand,omitempty"`
	Cycle       int    `json:"cycle,omitempty"`
}

// SpiritTreeDewView is the small read-only snapshot used by the tree page.
type SpiritTreeDewView struct {
	Day          string               `json:"day"`
	ClaimedToday bool                 `json:"claimed_today"`
	Streak       int                  `json:"streak"`
	TotalDays    int                  `json:"total_days"`
	CycleCount   int                  `json:"cycle_count"`
	Progress     int                  `json:"progress"`
	ProgressMax  int                  `json:"progress_max"`
	Nourishment  int                  `json:"nourishment"`
	Fortune      string               `json:"fortune,omitempty"`
	LastReward   *SpiritTreeDewReward `json:"last_reward,omitempty"`
}

const spiritTreeDewCycleDays = 5

var spiritTreeDewFortunes = [...]string{
	"root_awakes",
	"jade_leaves",
	"clear_sky",
	"green_cloud",
	"quiet_spring",
}

func spiritTreeDewDay(now int64) string {
	return time.Unix(now, 0).UTC().Format(time.DateOnly)
}

func spiritTreeDewPreviousDay(day string) string {
	parsed, err := time.ParseInLocation(time.DateOnly, day, time.UTC)
	if err != nil {
		return ""
	}
	return parsed.AddDate(0, 0, -1).Format(time.DateOnly)
}

// spiritTreeDewFortuneFor is intentionally free of the sect RNG. Reading the
// page and retrying a request therefore cannot consume or reorder game rolls.
func spiritTreeDewFortuneFor(day string) string {
	if day == "" {
		return ""
	}
	var sum uint64
	for i := range day {
		sum = sum*131 + uint64(day[i])
	}
	return spiritTreeDewFortunes[sum%uint64(len(spiritTreeDewFortunes))]
}

func spiritTreeDewBaseReward() SpiritTreeDewReward {
	return SpiritTreeDewReward{
		Resources:   Cost{Stone: 12, Herb: 6},
		Nourishment: 1,
	}
}

func spiritTreeDewGrandReward(cycle int) SpiritTreeDewReward {
	return SpiritTreeDewReward{
		Resources:   Cost{Stone: 24, Herb: 12},
		Nourishment: 2,
		Exp:         120,
		Grand:       true,
		Cycle:       cycle,
	}
}

func (h *Hero) SpiritTreeDewView(now int64) SpiritTreeDewView {
	day := spiritTreeDewDay(now)
	v := SpiritTreeDewView{
		Day:         day,
		ProgressMax: spiritTreeDewCycleDays,
	}
	if h == nil || h.SpiritTreeDew == nil {
		return v
	}
	s := h.SpiritTreeDew
	v.ClaimedToday = s.LastDay == day
	v.Streak = max(s.Streak, 0)
	v.TotalDays = max(s.TotalDays, 0)
	v.CycleCount = max(s.CycleCount, 0)
	v.Nourishment = max(s.Nourishment, 0)
	v.Progress = v.Streak % spiritTreeDewCycleDays
	if v.Progress == 0 && v.Streak > 0 {
		v.Progress = spiritTreeDewCycleDays
	}
	if s.LastDay != "" {
		v.Fortune = spiritTreeDewFortuneFor(s.LastDay)
		var reward SpiritTreeDewReward
		if s.LastReward != nil {
			reward = *s.LastReward
		} else {
			reward = spiritTreeDewBaseReward()
			if s.Streak > 0 && s.Streak%spiritTreeDewCycleDays == 0 {
				reward = spiritTreeDewGrandReward(s.CycleCount)
			}
		}
		reward.Fortune = v.Fortune
		if reward.Cycle == 0 {
			reward.Cycle = s.CycleCount
		}
		v.LastReward = &reward
	}
	return v
}

func (h *Hero) waterSpiritTree(s *Sect, a HeroAction, now int64) ([]Ev, error) {
	day := spiritTreeDewDay(now)
	if a.ExpectedDay == "" || a.ExpectedDay != day {
		return nil, ErrStaleState
	}
	if s == nil {
		return nil, ErrUnavailable
	}
	if !h.validCultivation() {
		return nil, ErrUnavailable
	}
	state := h.SpiritTreeDew
	if now < h.Last || now < s.Last || (state != nil && state.LastDay >= day) {
		return nil, ErrStaleState
	}
	if state == nil {
		state = &SpiritTreeDewState{}
		h.SpiritTreeDew = state
	}
	previous := state.LastDay
	if previous != "" && previous == spiritTreeDewPreviousDay(day) {
		state.Streak = max(state.Streak, 0) + stockGain(state.Streak, 1)
	} else {
		state.Streak = 1
	}
	state.TotalDays = max(state.TotalDays, 0) + stockGain(state.TotalDays, 1)
	grand := state.Streak%spiritTreeDewCycleDays == 0
	if grand {
		state.CycleCount = max(state.CycleCount, 0) + stockGain(state.CycleCount, 1)
	}
	state.LastDay = day
	reward := spiritTreeDewBaseReward()
	if grand {
		reward = spiritTreeDewGrandReward(state.CycleCount)
	}
	reward.Fortune = spiritTreeDewFortuneFor(day)
	reward.Resources = reward.Resources.cappedByStock(s.Res)
	reward.Nourishment = stockGain(state.Nourishment, reward.Nourishment)
	state.Nourishment = max(state.Nourishment, 0) + reward.Nourishment
	evs := s.gain(reward.Resources)
	if reward.Exp > 0 {
		// Match the actual cultivation gain at the ninth-layer bottleneck. The
		// reward receipt and event must never claim more experience than the
		// hero can store, otherwise a full hero would see an unearned +120.
		if h.Layer == MaxLayer {
			remaining := ExpNeed(h.Realm, h.Layer) - h.Exp
			if !(remaining > 0) {
				reward.Exp = 0
			} else if remaining < float64(reward.Exp) {
				reward.Exp = int(remaining)
			}
		}
		if reward.Exp > 0 {
			evs = append(evs, Ev{K: "hero_exp", N: reward.Exp})
			evs = append(evs, h.addExp(float64(reward.Exp))...)
		}
	}
	stored := reward
	state.LastReward = &stored
	return append(evs, Ev{K: "tree_dew", Dew: &reward}), nil
}
