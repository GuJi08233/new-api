package wendao

import (
	"math"
	"strconv"
	"strings"
	"time"
)

// Garden Solar Terms are derived from the UTC calendar. They do not consume
// the sect random source and therefore do not change the outcome of any other
// sect activity.
const (
	SolarTermSpringRain  = "spring_rain"
	SolarTermSummerSun   = "summer_sun"
	SolarTermAutumnDew   = "autumn_dew"
	SolarTermWinterFrost = "winter_frost"
)

// SolarTerm describes the small garden-only effect shown in the almanac.
// Good and Avoid are translation keys, rather than user-facing text.
type SolarTerm struct {
	Key           string `json:"key"`
	Good          string `json:"good"`
	Avoid         string `json:"avoid"`
	HarvestPct    int    `json:"harvest_pct,omitempty"`
	HerbFlatBonus int    `json:"herb_flat_bonus,omitempty"`
}

// SolarTerms is the four-day cycle, anchored at the Unix epoch so that the
// mapping remains stable across deployments and time zones.
var SolarTerms = []SolarTerm{
	{Key: SolarTermSpringRain, Good: "plant", Avoid: "uproot", HarvestPct: 15},
	{Key: SolarTermSummerSun, Good: "harvest", Avoid: "water", HerbFlatBonus: 1},
	{Key: SolarTermAutumnDew, Good: "rare_herbs", Avoid: "overwater", HarvestPct: 10},
	{Key: SolarTermWinterFrost, Good: "almanac", Avoid: "late_harvest", HerbFlatBonus: 1},
}

var solarTermEpoch = time.Unix(0, 0).UTC()

// SolarTermOf returns the term for a YYYY-MM-DD UTC date. Invalid or empty
// dates return the zero term, which keeps old saves on the original baseline.
func SolarTermOf(day string) SolarTerm {
	if day == "" {
		return SolarTerm{}
	}
	date, err := time.ParseInLocation(time.DateOnly, day, time.UTC)
	if err != nil {
		return SolarTerm{}
	}
	days := int(date.Sub(solarTermEpoch).Hours() / 24)
	return SolarTerms[mod(days, len(SolarTerms))]
}

// SolarTermAt returns the UTC term at now.
func SolarTermAt(now int64) SolarTerm {
	return SolarTermOf(time.Unix(now, 0).UTC().Format(time.DateOnly))
}

// GardenAlmanacMilestone is one one-time reward tier for one crop species.
type GardenAlmanacMilestone struct {
	Key    string `json:"key"`
	Target int    `json:"target"`
	Reward Cost   `json:"reward"`
}

// GardenAlmanacMilestones is intentionally small so the almanac remains a
// compact addition to SaveSchema 23 saves.
var GardenAlmanacMilestones = []GardenAlmanacMilestone{
	{Key: "first", Target: 1, Reward: Cost{Herb: 20}},
	{Key: "familiar", Target: 10, Reward: Cost{Stone: 40, Herb: 40}},
	{Key: "master", Target: 30, Reward: Cost{Stone: 100, Herb: 100}},
}

// GardenAlmanacMilestoneView is the claim state for one species and tier.
type GardenAlmanacMilestoneView struct {
	Key       string `json:"key"`
	Target    int    `json:"target"`
	Reward    Cost   `json:"reward"`
	Claimed   bool   `json:"claimed"`
	Claimable bool   `json:"claimable"`
}

// GardenHerbAlmanacEntry is the progress for one crop species.
type GardenHerbAlmanacEntry struct {
	Key        string                       `json:"key"`
	Count      int                          `json:"count"`
	Milestones []GardenAlmanacMilestoneView `json:"milestones"`
}

// GardenAlmanacView is the compact garden page payload. Entries are ordered
// like Crops so the client can render a stable grid without another rules call.
type GardenAlmanacView struct {
	Day     string                   `json:"day"`
	Term    SolarTerm                `json:"term"`
	Entries []GardenHerbAlmanacEntry `json:"entries"`
}

func gardenAlmanacClaimKey(crop, milestone string) string {
	return crop + ":" + milestone
}

func (s *Sect) gardenAlmanacCount(crop string) int {
	// Harvests is the pre-almanac counter already present in schema 23 saves.
	// Prefer the larger value if a partially migrated save contains both maps,
	// so historical progress cannot disappear or be counted twice.
	count := s.Garden.Harvests[crop]
	if s.Garden.Almanac != nil {
		count = max(count, s.Garden.Almanac[crop])
	}
	return max(0, count)
}

func (s *Sect) gardenAlmanacClaimed(crop, milestone string) bool {
	return s.Garden.AlmanacClaims != nil && s.Garden.AlmanacClaims[gardenAlmanacClaimKey(crop, milestone)]
}

// GardenAlmanacView returns a derived view and never changes the save.
func (s *Sect) GardenAlmanacView(now int64) GardenAlmanacView {
	day := time.Unix(now, 0).UTC().Format(time.DateOnly)
	view := GardenAlmanacView{Day: day, Term: SolarTermAt(now), Entries: make([]GardenHerbAlmanacEntry, 0, len(Crops))}
	stock := s.projectedStock(now)
	eligible := s.IsFounded() && !s.clockAhead(now) && stock.nonNegative()
	for _, spec := range Crops {
		entry := GardenHerbAlmanacEntry{Key: spec.Key, Count: s.gardenAlmanacCount(spec.Key), Milestones: make([]GardenAlmanacMilestoneView, 0, len(GardenAlmanacMilestones))}
		for _, milestone := range GardenAlmanacMilestones {
			claimed := s.gardenAlmanacClaimed(spec.Key, milestone.Key)
			entry.Milestones = append(entry.Milestones, GardenAlmanacMilestoneView{
				Key: milestone.Key, Target: milestone.Target, Reward: milestone.Reward,
				Claimed: claimed, Claimable: eligible && !claimed && entry.Count >= milestone.Target && milestone.Reward.cappedByStock(stock) == milestone.Reward,
			})
		}
		view.Entries = append(view.Entries, entry)
	}
	return view
}

func gardenAlmanacMilestoneIndex(a Action) int {
	if a.Index < 0 || a.Index >= len(GardenAlmanacMilestones) {
		return -1
	}
	if a.Index > 0 {
		return a.Index
	}
	if a.Milestone != nil {
		var key string
		switch value := a.Milestone.(type) {
		case int:
			if value >= 0 && value < len(GardenAlmanacMilestones) {
				return value
			}
		case float64:
			if math.IsNaN(value) || math.IsInf(value, 0) || value < 0 || value >= float64(len(GardenAlmanacMilestones)) || value != math.Trunc(value) {
				return -1
			}
			return int(value)
		case string:
			key = strings.TrimSpace(value)
		}
		if key != "" {
			if index, err := strconv.Atoi(key); err == nil && index >= 0 && index < len(GardenAlmanacMilestones) {
				return index
			}
			for index, milestone := range GardenAlmanacMilestones {
				if milestone.Key == key {
					return index
				}
			}
		}
		return -1
	}
	if a.Option != "" {
		for index, milestone := range GardenAlmanacMilestones {
			if milestone.Key == a.Option {
				return index
			}
		}
		return -1
	}
	if a.Count >= 1 && a.Count <= len(GardenAlmanacMilestones) {
		return a.Count - 1
	}
	if a.Count < 0 || a.Count > len(GardenAlmanacMilestones) {
		return -1
	}
	// Zero is the first tier and is also the natural default for clients that
	// omit the optional selector. Returning it here lets a repeated explicit
	// first-tier claim reach the normal unavailable check instead of becoming
	// an invalid action.
	return 0
}

// claimGardenAlmanac awards one reached, unclaimed tier for a crop. The
// caller records request_id through Save.Admit, so retries are idempotent even
// when the response is lost.
func (s *Sect) claimGardenAlmanac(a Action) ([]Ev, error) {
	crop := a.Crop
	if crop == "" {
		crop = a.Key
	}
	if crop == "" {
		crop = a.Item
	}
	if strings.Contains(crop, ":") {
		parts := strings.SplitN(crop, ":", 2)
		crop = parts[0]
		if a.Milestone == nil {
			a.Milestone = parts[1]
		}
	}
	spec, ok := CropOf(crop)
	if !ok {
		return nil, ErrAction
	}
	index := gardenAlmanacMilestoneIndex(a)
	if index < 0 {
		return nil, ErrAction
	}
	milestone := GardenAlmanacMilestones[index]
	if s.gardenAlmanacCount(spec.Key) < milestone.Target || s.gardenAlmanacClaimed(spec.Key, milestone.Key) {
		return nil, ErrUnavailable
	}
	if !s.Res.nonNegative() || milestone.Reward.cappedByStock(s.Res) != milestone.Reward {
		return nil, ErrItemLimit
	}
	if s.Garden.AlmanacClaims == nil {
		s.Garden.AlmanacClaims = map[string]bool{}
	}
	s.Garden.AlmanacClaims[gardenAlmanacClaimKey(spec.Key, milestone.Key)] = true
	evs := s.gain(milestone.Reward)
	return append(evs, Ev{K: "almanac_claim", S: spec.Key, N: milestone.Target}), nil
}

func (s *Sect) gardenSolarTerm(now int64) SolarTerm {
	// New and old unit fixtures may not have performed their first daily roll.
	// Keeping those saves neutral preserves the original garden baseline while
	// live sect requests always have Daily.Day populated by the controller.
	if s.Daily.Day == "" {
		return SolarTerm{}
	}
	return SolarTermAt(now)
}

func (s *Sect) applyGardenSolarTerm(spec CropSpec, yield Cost, now int64) Cost {
	term := s.gardenSolarTerm(now)
	if term.Key == "" {
		return yield
	}
	if term.HarvestPct > 0 {
		yield = yield.scale(1 + float64(term.HarvestPct)/100)
	}
	if term.HerbFlatBonus > 0 && spec.Yield.Herb > 0 {
		yield.Herb += term.HerbFlatBonus
	}
	return yield
}
