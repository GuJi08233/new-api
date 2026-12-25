package wendao

import (
	"crypto/sha256"
	"math"
	"slices"
	"strconv"
	"strings"
	"time"
)

// Daily patrol bounties are deliberately independent from Sect.Rng.  Reading a
// page must never change a future recruit, event, or battle roll.
const (
	PatrolBountySectorCount = 3
	PatrolBountyBonusPct    = 30
)

var PatrolBountyMilestones = [...]int{5, 15, 30}

// PatrolBounty is one of the three daily mountain routes. Reward is the gentle
// base resource package. A counter-element disciple receives 130% of it.
type PatrolBounty struct {
	Sector  int  `json:"sector"`
	Element int  `json:"element"`
	Reward  Cost `json:"reward"`
}

type PatrolBountyMilestone struct {
	Target  int  `json:"target"`
	Claimed bool `json:"claimed"`
}

type PatrolBountyView struct {
	Day             string                  `json:"day"`
	Bounties        []PatrolBounty          `json:"bounties"`
	Claimed         bool                    `json:"claimed"`
	ClaimedSector   *int                    `json:"claimed_sector,omitempty"`
	ClaimedDisciple int                     `json:"claimed_disciple,omitempty"`
	ClaimedBonusPct int                     `json:"claimed_bonus_pct,omitempty"`
	BonusPct        int                     `json:"bonus_pct"`
	Gain            *Cost                   `json:"gain,omitempty"`
	PatrolCount     int                     `json:"patrol_count"`
	Milestones      []PatrolBountyMilestone `json:"milestones"`
	ClockStale      bool                    `json:"clock_stale,omitempty"`
	Full            bool                    `json:"full,omitempty"`
}

// PatrolBountyReward is included in the event so clients can explain the
// counter-element result without reconstructing it from the current roster.
type PatrolBountyReward struct {
	Sector      int  `json:"sector"`
	Element     int  `json:"element"`
	Disciple    int  `json:"disciple"`
	BonusPct    int  `json:"bonus_pct"`
	Base        Cost `json:"base"`
	Gain        Cost `json:"gain"`
	PatrolCount int  `json:"patrol_count"`
}

// PatrolBountyRules is exposed by sectInfo for clients that want to render the
// route and milestone rules without duplicating numeric constants.
type PatrolBountyRules struct {
	SectorCount int   `json:"sector_count"`
	BonusPct    int   `json:"bonus_pct"`
	Milestones  []int `json:"milestones"`
}

func PatrolBountyRulesOf() PatrolBountyRules {
	return PatrolBountyRules{
		SectorCount: PatrolBountySectorCount,
		BonusPct:    PatrolBountyBonusPct,
		Milestones:  append([]int(nil), PatrolBountyMilestones[:]...),
	}
}

func patrolBountyDay(now int64) string {
	return time.Unix(now, 0).UTC().Format(time.DateOnly)
}

// HasPatrolDisciple combines the roster with the active fighters known to the controller.
func (s *Sect) HasPatrolDisciple(now int64, busy []int) bool {
	if s == nil || !s.IsFounded() {
		return false
	}
	for _, d := range s.Disciples {
		if d != nil && d.Id > 0 && d.home(now) && !s.inExpedition(d.Id) && !slices.Contains(busy, d.Id) {
			return true
		}
	}
	return false
}

// PatrolBounties returns the same three routes for every read in a UTC day.
func (s *Sect) PatrolBounties(now int64) []PatrolBounty {
	if s == nil || !s.IsFounded() || len(s.Disciples) == 0 || now < 0 {
		return nil
	}
	day := patrolBountyDay(now)
	// Keep today's receipt visible even if the disciple has since left on a mission.
	if !(s.PatrolClaimed && s.PatrolDay == day) && !s.HasPatrolDisciple(now, nil) {
		return nil
	}
	seed := sha256.Sum256([]byte("wendao:patrol-bounty:" + strconv.FormatInt(s.Created, 10) + ":" + day))
	base := [...]Cost{
		{Stone: 42, Herb: 16, Ore: 8},
		{Stone: 18, Herb: 48, Ore: 10},
		{Stone: 24, Herb: 14, Ore: 34},
	}
	routes := make([]PatrolBounty, PatrolBountySectorCount)
	for sector := range routes {
		// Separate bytes keep the three omens independent while retaining a
		// stable result for a given sect and UTC day.
		element := int(seed[sector]) % Elements
		routes[sector] = PatrolBounty{Sector: sector, Element: element, Reward: base[sector]}
	}
	return routes
}

func PatrolCounterElement(element int) (int, bool) {
	// Reuse the tournament's five-element cycle in the opposite direction.
	counter := slices.Index(counters[:], element)
	if counter < 0 {
		return 0, false
	}
	return counter, true
}

func patrolBountyMilestoneView(count int, mask uint8) []PatrolBountyMilestone {
	result := make([]PatrolBountyMilestone, len(PatrolBountyMilestones))
	for i, target := range PatrolBountyMilestones {
		result[i] = PatrolBountyMilestone{Target: target, Claimed: count >= target || mask&(1<<i) != 0}
	}
	return result
}

// PatrolBountyView returns a read-only UTC-day snapshot.
func (s *Sect) PatrolBountyView(now int64) *PatrolBountyView {
	routes := s.PatrolBounties(now)
	if len(routes) == 0 {
		return nil
	}
	day := patrolBountyDay(now)
	v := &PatrolBountyView{
		Day: day, Bounties: routes, BonusPct: PatrolBountyBonusPct,
		PatrolCount: max(0, s.PatrolCount),
		Milestones:  patrolBountyMilestoneView(max(0, s.PatrolCount), s.PatrolMilestoneMask),
	}
	if now < max(s.Created, s.Last) || s.PatrolDay > day {
		v.ClockStale = true
		return v
	}
	if s.PatrolDay == day && s.PatrolClaimed {
		v.Claimed = true
		sector := s.PatrolClaimSector
		v.ClaimedSector = &sector
		v.ClaimedDisciple = s.PatrolClaimDisciple
		v.ClaimedBonusPct = s.PatrolBonusPct
		if s.PatrolGain != nil {
			gain := *s.PatrolGain
			v.Gain = &gain
		}
	} else {
		v.Full = s.Res.Stone == math.MaxInt && s.Res.Herb == math.MaxInt && s.Res.Ore == math.MaxInt
	}
	return v
}

func (s *Sect) claimPatrolBounty(a Action, now int64, hero *Hero) ([]Ev, error) {
	if s == nil || !s.IsFounded() || len(s.Disciples) == 0 {
		return nil, ErrUnavailable
	}
	if a.Sector == nil || *a.Sector < 0 || *a.Sector >= PatrolBountySectorCount || a.Disciple <= 0 {
		return nil, ErrAction
	}
	day := patrolBountyDay(now)
	if now < max(0, s.Created, s.Last) || (hero != nil && now < hero.Last) || s.PatrolDay > day || a.ExpectedDay != day {
		return nil, ErrStaleState
	}
	if s.PatrolDay == day && s.PatrolClaimed {
		if a.RequestId != "" && a.RequestId == s.PatrolRequestID {
			if *a.Sector != s.PatrolClaimSector || a.Disciple != s.PatrolClaimDisciple {
				return nil, ErrRequestReused
			}
			return nil, ErrReplayed
		}
		return nil, ErrUnavailable
	}
	d := s.disciple(a.Disciple)
	if d == nil || !d.home(now) || s.inExpedition(d.Id) || s.PatrolCount == math.MaxInt {
		return nil, ErrUnavailable
	}
	if hero != nil && hero.Battle != nil && slices.Contains(hero.Battle.Team, d.Id) {
		return nil, ErrUnavailable
	}
	if strings.TrimSpace(a.RequestId) == "" || len(a.RequestId) > RequestIdMaxLen {
		return nil, ErrAction
	}
	route := s.PatrolBounties(now)[*a.Sector]
	bonusPct := 0
	if counter, ok := PatrolCounterElement(route.Element); ok && d.Element == counter {
		bonusPct = PatrolBountyBonusPct
	}
	gain := route.Reward
	if bonusPct > 0 {
		gain = route.Reward.scale(1 + float64(bonusPct)/100)
	}
	if gain.cappedByStock(s.Res) == (Cost{}) {
		return nil, ErrUnavailable
	}
	// Validate before ticking. Offline production may then fill the last free slots.
	events := s.Tick(now)
	gain = gain.cappedByStock(s.Res)
	if gain == (Cost{}) {
		return nil, ErrUnavailable
	}
	events = append(events, s.gain(gain)...)
	s.PatrolDay = day
	s.PatrolClaimed = true
	s.PatrolClaimSector = *a.Sector
	s.PatrolClaimDisciple = a.Disciple
	s.PatrolRequestID = a.RequestId
	s.PatrolGain = &gain
	s.PatrolBonusPct = bonusPct
	s.PatrolCount = max(0, s.PatrolCount) + 1
	for i, target := range PatrolBountyMilestones {
		if s.PatrolCount >= target {
			s.PatrolMilestoneMask |= 1 << i
		}
	}
	reward := PatrolBountyReward{
		Sector: *a.Sector, Element: route.Element, Disciple: a.Disciple,
		BonusPct: bonusPct, Base: route.Reward, Gain: gain, PatrolCount: s.PatrolCount,
	}
	order := Ev{K: "patrol_bounty", S: strconv.Itoa(*a.Sector), N: s.PatrolCount, Who: &d.Name, Patrol: &reward}
	s.record(now, []Ev{order})
	return append(events, order), nil
}

// PatrolReceiptStatus is used by the controller after the shared receipt ring
// has evicted a daily request. The daily claim itself remains replay-safe.
func (s *Sect) PatrolReceiptStatus(id, sum string, now int64) error {
	if s == nil || id == "" || s.PatrolDay != patrolBountyDay(now) || !s.PatrolClaimed || id != s.PatrolRequestID {
		return nil
	}
	if s.PatrolRequestSum != sum {
		return ErrRequestReused
	}
	return ErrReplayed
}
