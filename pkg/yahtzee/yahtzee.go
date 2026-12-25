// Package yahtzee implements the server-side rules of Yacht Dice.
package yahtzee

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/binary"
	"slices"
)

const (
	Rounds   = 13
	MaxRolls = 3
	MaxScore = 1575 // 105 + 35 upper, 235 lower, twelve 100-point bonuses
)

var categories = [Rounds]string{
	"ones", "twos", "threes", "fours", "fives", "sixes",
	"three_kind", "four_kind", "full_house", "small_straight", "large_straight", "yahtzee", "chance",
}

var fixedPoints = map[string]int{
	"full_house": 25, "small_straight": 30, "large_straight": 40, "yahtzee": 50,
}

// State is private to GameSession.State. A missing score and a scored zero
// have different meanings, including for the forced Joker placement.
type State struct {
	Key     [32]byte       `json:"key"`
	Counter uint64         `json:"counter"`
	Dice    [5]int         `json:"dice"`
	Rolls   int            `json:"rolls"`
	Scores  map[string]int `json:"scores"`
	Bonus   int            `json:"bonus"`
	Actions []int64        `json:"actions_ms"` // creation followed by accepted actions only
	// Only the same final choice at the same version is an idempotent retry.
	FinalCategory string `json:"final_category,omitempty"`
}

func New(key [32]byte, now int64) *State {
	s := &State{Key: key, Scores: make(map[string]int), Actions: []int64{now}}
	s.throw([5]bool{})
	return s
}

// Use independent keyed blocks, consuming one block per throw in the normal
// case. Reject 252..255 so every face has exactly 42 possible byte values.
func (s *State) throw(hold [5]bool) {
	var pool []byte
	for i, held := range hold {
		if held {
			continue
		}
		for {
			if len(pool) == 0 {
				mac := hmac.New(sha256.New, s.Key[:])
				mac.Write(binary.BigEndian.AppendUint64(nil, s.Counter))
				s.Counter++
				pool = mac.Sum(nil)
			}
			b := pool[0]
			pool = pool[1:]
			if b < 252 {
				s.Dice[i] = int(b%6) + 1
				break
			}
		}
	}
	s.Rolls++
}

// Valid checks the saved hand and scorecard before using them to score or
// expose a preview. Chance always scores the sum of the five dice.
func (s *State) Valid() bool {
	if s.Key == [32]byte{} || s.Counter == 0 || s.Scores == nil || s.Rolls < 1 || s.Rolls > MaxRolls {
		return false
	}
	if len(s.Scores) == Rounds {
		if _, ok := s.Scores[s.FinalCategory]; !ok {
			return false
		}
	} else if s.FinalCategory != "" {
		return false
	}
	for _, face := range s.Dice {
		if face < 1 || face > 6 {
			return false
		}
	}
	for name, points := range s.Scores {
		i := slices.Index(categories[:], name)
		if i < 0 || points < 0 || points > 50 {
			return false
		}
		if points == 0 && name != "chance" {
			continue
		}
		switch {
		case i < 6:
			if points%(i+1) != 0 || points > 5*(i+1) {
				return false
			}
		case fixedPoints[name] != 0:
			if points != fixedPoints[name] {
				return false
			}
		case points < 5 || points > 30:
			return false
		}
	}
	return s.Bonus == 0 || (s.Bonus > 0 && s.Bonus%100 == 0 && s.Bonus <= (len(s.Scores)-1)*100 && s.Scores["yahtzee"] == 50)
}

func (s *State) Roll(hold [5]bool, now int64) bool {
	if s.Rolls < 1 || s.Rolls >= MaxRolls || len(s.Scores) == Rounds || !slices.Contains(hold[:], false) {
		return false
	}
	s.throw(hold)
	s.Actions = append(s.Actions, now)
	return true
}

// Options contains only legal, unfilled boxes. The bonus is separate from
// the points that will be written in the chosen box.
type Options struct {
	Candidates map[string]int
	Joker      bool
	Bonus      int
}

func (s *State) Options() Options {
	o := Options{Candidates: make(map[string]int)}
	if s.Rolls < 1 || s.Rolls > MaxRolls || s.Scores == nil || len(s.Scores) >= Rounds {
		return o
	}
	var counts [7]int
	sum, most := 0, 0
	for _, face := range s.Dice {
		if face < 1 || face > 6 {
			return o
		}
		counts[face]++
		sum += face
		most = max(most, counts[face])
	}
	yacht, used := s.Scores["yahtzee"]
	o.Joker = used && most == 5
	if o.Joker {
		if yacht == 50 {
			o.Bonus = 100
		}
		// Even if the yacht was scratched, use the matching upper box
		// first, then any lower box, then scratch another upper box.
		match := categories[s.Dice[0]-1]
		if _, filled := s.Scores[match]; !filled {
			o.Candidates[match] = sum
			return o
		}
	}

	run, longest := 0, 0
	for _, n := range counts[1:] {
		if n == 0 {
			run = 0
		} else {
			run++
			longest = max(longest, run)
		}
	}
	for _, name := range categories[6:] {
		if _, filled := s.Scores[name]; filled {
			continue
		}
		points := 0
		switch {
		case name == "chance", name == "three_kind" && most >= 3, name == "four_kind" && most >= 4:
			points = sum
		case name == "full_house" && (o.Joker || most == 3 && slices.Contains(counts[:], 2)),
			name == "small_straight" && (o.Joker || longest >= 4),
			name == "large_straight" && (o.Joker || longest == 5),
			name == "yahtzee" && most == 5:
			points = fixedPoints[name]
		}
		o.Candidates[name] = points
	}
	if !o.Joker || len(o.Candidates) == 0 {
		for i, name := range categories[:6] {
			if _, filled := s.Scores[name]; !filled {
				o.Candidates[name] = (i + 1) * counts[i+1]
			}
		}
	}
	return o
}

// Score uses the same legal moves as the preview. Roll immediately for the
// new turn, except after the last box, when the final hand stays visible.
func (s *State) Score(category string, now int64) bool {
	options := s.Options()
	points, legal := options.Candidates[category]
	if !legal {
		return false
	}
	s.Scores[category] = points
	s.Bonus += options.Bonus
	s.Actions = append(s.Actions, now)
	if len(s.Scores) < Rounds {
		s.Rolls = 0
		s.throw([5]bool{})
	} else {
		s.FinalCategory = category
	}
	return true
}

func (s *State) Totals() (upper, upperBonus, total int) {
	for i, name := range categories {
		if i < 6 {
			upper += s.Scores[name]
		}
		total += s.Scores[name]
	}
	if upper >= 63 {
		upperBonus = 35
	}
	return upper, upperBonus, total + upperBonus + s.Bonus
}
