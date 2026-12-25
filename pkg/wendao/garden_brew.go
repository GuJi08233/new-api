package wendao

import (
	"fmt"
	"strconv"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/common"
)

const gardenBrewLimit = 4

// GardenBrewRecord is the durable, non-secret part of one trial. RequestID is
// kept with the record so a receipt that has left the LRU window cannot be used
// to spend another trial.
type GardenBrewRecord struct {
	RequestID string            `json:"request_id"`
	Attempt   GardenBrewAttempt `json:"attempt"`
}

type GardenBrewAttempt struct {
	Ratios [3]int `json:"ratios"`
	Heat   [3]int `json:"heat"`
	Fit    int    `json:"fit"`
}

type GardenBrewReward struct {
	BonusPct int    `json:"bonus_pct"`
	Gain     Cost   `json:"gain"`
	Outcome  string `json:"outcome"`
}

// GardenBrewResult never contains Target until Done is true. It is reused in
// receipts, including a receipt replayed after the UTC day has rolled over.
type GardenBrewResult struct {
	Day         string              `json:"day"`
	Ingredients [3]int              `json:"ingredients"`
	Attempts    []GardenBrewAttempt `json:"attempts"`
	Done        bool                `json:"done"`
	Solved      bool                `json:"solved"`
	Target      *[3]int             `json:"target,omitempty"`
	Reward      *GardenBrewReward   `json:"reward,omitempty"`
}

type GardenBrewView struct {
	GardenBrewResult
	Full       bool   `json:"full,omitempty"`
	Count      int    `json:"count"`
	Milestones [3]int `json:"milestones"`
	ClockStale bool   `json:"clock_stale,omitempty"`
}

type gardenBrewPuzzle struct {
	ingredients [3]int
	target      [3]int
}

func gardenBrewSeed(userID int, day string) uint64 {
	digest := common.GenerateHMAC(fmt.Sprintf("wendao:garden-brew:%d:%s", userID, day))
	seed, _ := strconv.ParseUint(digest[:16], 16, 64)
	return max(seed, 1)
}

func gardenBrewBoardFor(userID int, day string) gardenBrewPuzzle {
	seed := gardenBrewSeed(userID, day)
	var elements [Elements]int
	for i := range elements {
		elements[i] = i
	}
	for i := range 3 {
		j := i + int(seed%uint64(Elements-i))
		elements[i], elements[j] = elements[j], elements[i]
		seed = seed/uint64(Elements-i) + 0x9e3779b97f4a7c15
	}
	// All legal triples are equally reachable. Keeping the list explicit makes
	// the [1..8] and sum-10 invariants obvious and easy to audit.
	var recipes [][3]int
	for a := 1; a <= 8; a++ {
		for b := 1; b <= 8; b++ {
			c := 10 - a - b
			if c >= 1 && c <= 8 {
				recipes = append(recipes, [3]int{a, b, c})
			}
		}
	}
	target := recipes[int(seed%uint64(len(recipes)))]
	return gardenBrewPuzzle{ingredients: [3]int{elements[0], elements[1], elements[2]}, target: target}
}

func gardenBrewDay(now int64) string {
	return time.Unix(now, 0).UTC().Format(time.DateOnly)
}

func gardenBrewBaseReward() Cost { return Cost{Stone: 40, Herb: 20, Rep: 5} }

func gardenBrewResult(day string, board gardenBrewPuzzle, records []GardenBrewRecord, done bool, reward *GardenBrewReward) GardenBrewResult {
	attempts := make([]GardenBrewAttempt, len(records))
	for i := range records {
		attempts[i] = records[i].Attempt
	}
	r := GardenBrewResult{Day: day, Ingredients: board.ingredients, Attempts: attempts, Done: done}
	if len(attempts) > 0 {
		r.Solved = attempts[len(attempts)-1].Heat == [3]int{0, 0, 0}
	}
	if done {
		target := board.target
		r.Target = &target
		if reward != nil {
			copyReward := *reward
			r.Reward = &copyReward
		}
	}
	return r
}

func gardenBrewFit(target, ratios [3]int) ([3]int, int) {
	var heat [3]int
	difference := 0
	for i := range target {
		if ratios[i] < target[i] {
			heat[i] = -1
		} else if ratios[i] > target[i] {
			heat[i] = 1
		}
		difference += absInt(ratios[i] - target[i])
	}
	return heat, max(0, 100-difference*10)
}

func absInt(n int) int {
	if n < 0 {
		return -n
	}
	return n
}

func gardenBrewRatiosValid(ratios []*int) bool {
	if len(ratios) != 3 {
		return false
	}
	total := 0
	for _, ratio := range ratios {
		if ratio == nil || *ratio < 1 || *ratio > 8 {
			return false
		}
		total += *ratio
	}
	return total == 10
}

func gardenBrewFull(s *Sect) bool {
	return s.Res.Stone < 0 || s.Res.Herb < 0 || s.Res.Ore < 0 || s.Res.Rep < 0 ||
		gardenBrewBaseReward().cappedByStock(s.Res) != gardenBrewBaseReward()
}

func resetGardenBrew(s *Sect) {
	s.GardenBrewDay = ""
	s.GardenBrewDone = false
	s.GardenBrewAttempts = nil
	s.GardenBrewReward = nil
}

func gardenBrewRewardFor(attempts int, solved bool) *GardenBrewReward {
	if attempts <= 0 || attempts > gardenBrewLimit {
		return nil
	}
	base := gardenBrewBaseReward()
	bonus, outcome, pct := 0, "consolation", 50
	if solved {
		switch attempts {
		case 1, 2:
			bonus, pct, outcome = 70, 170, "supreme"
		case 3:
			bonus, pct, outcome = 35, 135, "fine"
		default:
			outcome, pct = "base", 100
		}
	}
	return &GardenBrewReward{
		BonusPct: bonus,
		Gain:     Cost{Stone: base.Stone * pct / 100, Herb: base.Herb * pct / 100, Rep: base.Rep * pct / 100},
		Outcome:  outcome,
	}
}

func gardenBrewAttemptValid(record GardenBrewRecord, seen map[string]struct{}) bool {
	if strings.TrimSpace(record.RequestID) == "" || len(record.RequestID) > RequestIdMaxLen {
		return false
	}
	if _, exists := seen[record.RequestID]; exists || !gardenBrewRatiosValid([]*int{
		&record.Attempt.Ratios[0], &record.Attempt.Ratios[1], &record.Attempt.Ratios[2],
	}) {
		return false
	}
	for _, heat := range record.Attempt.Heat {
		if heat < -1 || heat > 1 {
			return false
		}
	}
	if record.Attempt.Fit < 0 || record.Attempt.Fit > 100 {
		return false
	}
	seen[record.RequestID] = struct{}{}
	return true
}

// normalizeGardenBrew drops only the puzzle state when an old or hand-edited
// save contains an impossible record. A damaged puzzle must never disclose a
// target or leave the player with a permanently unwinnable daily state.
func (s *Sect) normalizeGardenBrew() {
	s.GardenBrewCount = max(0, s.GardenBrewCount)
	if s.GardenBrewDay == "" {
		s.GardenBrewAttempts = nil
		s.GardenBrewDone = false
		s.GardenBrewReward = nil
		return
	}
	if _, err := time.Parse(time.DateOnly, s.GardenBrewDay); err != nil || len(s.GardenBrewAttempts) > gardenBrewLimit {
		resetGardenBrew(s)
		return
	}
	seen := make(map[string]struct{}, len(s.GardenBrewAttempts))
	for _, record := range s.GardenBrewAttempts {
		if !gardenBrewAttemptValid(record, seen) {
			resetGardenBrew(s)
			return
		}
	}
	if !s.GardenBrewDone {
		if s.GardenBrewReward != nil {
			resetGardenBrew(s)
		}
		return
	}
	if len(s.GardenBrewAttempts) == 0 {
		resetGardenBrew(s)
		return
	}
	last := s.GardenBrewAttempts[len(s.GardenBrewAttempts)-1].Attempt
	solved := last.Heat == [3]int{0, 0, 0}
	if !solved && len(s.GardenBrewAttempts) != gardenBrewLimit {
		resetGardenBrew(s)
		return
	}
	want := gardenBrewRewardFor(len(s.GardenBrewAttempts), solved)
	if want == nil || s.GardenBrewReward == nil || *s.GardenBrewReward != *want {
		resetGardenBrew(s)
	}
}

func (s *Sect) GardenBrewView(userID int, now int64) *GardenBrewView {
	if s == nil || !s.IsFounded() || userID <= 0 || now < s.Last || s.Created > now {
		return nil
	}
	day := gardenBrewDay(now)
	if s.GardenBrewDay > day {
		return nil
	}
	board := gardenBrewBoardFor(userID, day)
	v := &GardenBrewView{
		GardenBrewResult: GardenBrewResult{Day: day, Ingredients: board.ingredients, Attempts: []GardenBrewAttempt{}},
		Full:             gardenBrewFull(s),
		Count:            max(0, s.GardenBrewCount),
		Milestones:       [3]int{3, 10, 25},
		ClockStale:       now < s.Last,
	}
	if s.GardenBrewDay == day {
		if len(s.GardenBrewAttempts) > gardenBrewLimit {
			return nil
		}
		v.GardenBrewResult = gardenBrewResult(day, board, s.GardenBrewAttempts, s.GardenBrewDone, s.GardenBrewReward)
		if !s.GardenBrewDone {
			v.Target = nil
			v.Reward = nil
		}
	}
	return v
}

func (s *Sect) gardenBrew(a Action, now int64) ([]Ev, error) {
	if !s.IsFounded() || a.UserID <= 0 || strings.TrimSpace(a.ExpectedDay) == "" ||
		strings.TrimSpace(a.RequestId) == "" || len(a.RequestId) > RequestIdMaxLen ||
		!gardenBrewRatiosValid(a.Ratios) {
		common.SysError(fmt.Sprintf("garden brew invalid: founded=%v user=%d day=%q id=%q ratios=%#v", s.IsFounded(), a.UserID, a.ExpectedDay, a.RequestId, a.Ratios))
		return nil, ErrAction
	}
	day := gardenBrewDay(now)
	if a.ExpectedDay != day || now < s.Last || s.GardenBrewDay > day {
		return nil, ErrStaleState
	}
	if s.GardenBrewDay == day {
		for _, previous := range s.GardenBrewAttempts {
			if previous.RequestID == a.RequestId {
				return nil, ErrReplayed
			}
		}
		if gardenBrewFull(s) {
			return nil, ErrItemLimit
		}
		if s.GardenBrewDone || len(s.GardenBrewAttempts) >= gardenBrewLimit {
			return nil, ErrStaleState
		}
	} else {
		if gardenBrewFull(s) {
			return nil, ErrItemLimit
		}
	}
	events := s.Tick(now)
	if gardenBrewFull(s) {
		return nil, ErrItemLimit
	}
	if s.GardenBrewDay != day {
		s.GardenBrewDay = day
		s.GardenBrewDone = false
		s.GardenBrewAttempts = nil
		s.GardenBrewReward = nil
	}
	board := gardenBrewBoardFor(a.UserID, day)
	ratio := [3]int{*a.Ratios[0], *a.Ratios[1], *a.Ratios[2]}
	heat, fit := gardenBrewFit(board.target, ratio)
	attempt := GardenBrewAttempt{Ratios: ratio, Heat: heat, Fit: fit}
	s.GardenBrewAttempts = append(s.GardenBrewAttempts, GardenBrewRecord{RequestID: a.RequestId, Attempt: attempt})
	done := heat == [3]int{0, 0, 0} || len(s.GardenBrewAttempts) == gardenBrewLimit
	if done {
		solved := heat == [3]int{0, 0, 0}
		reward := gardenBrewRewardFor(len(s.GardenBrewAttempts), solved)
		if reward == nil {
			return nil, ErrStaleState
		}
		if solved {
			s.GardenBrewCount = max(0, s.GardenBrewCount)
			s.GardenBrewCount += stockGain(s.GardenBrewCount, 1)
		}
		if reward.Gain.cappedByStock(s.Res) != reward.Gain {
			// The preflight above uses the base reward. This guard covers a
			// corrupt or hand-edited save without leaking a partial settlement.
			return nil, ErrItemLimit
		}
		s.GardenBrewDone, s.GardenBrewReward = true, reward
		events = append(events, s.gain(reward.Gain)...)
		events = append(events, Ev{K: "garden_brew", N: fit})
	}
	return events, nil
}

// GardenBrewResultForReceipt validates and returns a copy suitable for a
// response. It intentionally does not expose the target for an unfinished run.
func (s *Sect) GardenBrewResultForReceipt(userID int, now int64) *GardenBrewResult {
	if s == nil || userID <= 0 || s.GardenBrewDay == "" || len(s.GardenBrewAttempts) > gardenBrewLimit {
		return nil
	}
	if _, err := time.Parse(time.DateOnly, s.GardenBrewDay); err != nil {
		return nil
	}
	if s.GardenBrewDay > gardenBrewDay(now) {
		return nil
	}
	board := gardenBrewBoardFor(userID, s.GardenBrewDay)
	returnResult := gardenBrewResult(s.GardenBrewDay, board, s.GardenBrewAttempts, s.GardenBrewDone, s.GardenBrewReward)
	return &returnResult
}
