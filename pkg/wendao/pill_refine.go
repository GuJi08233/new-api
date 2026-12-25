package wendao

import (
	"crypto/subtle"
	"fmt"
	"math"
	"slices"
	"strconv"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/QuantumNous/new-api/common"
)

const pillRefineProbeLimit = 2

var pillRefineYinYang = [...]int{2, -2, 1, -1, 0}

var pillRefineHerbCombos = [...][3]int{
	{0, 1, 2}, {0, 1, 3}, {0, 1, 4}, {0, 2, 3}, {0, 2, 4},
	{0, 3, 4}, {1, 2, 3}, {1, 2, 4}, {1, 3, 4}, {2, 3, 4},
}

const (
	PillRefineGradeNineTurn = "nine_turn"
	PillRefineGradeUpper    = "upper"
	PillRefineGradeDregs    = "dregs"
)

// PillRefineAction is shared by the probe and settlement endpoints. Herbs are
// an unordered three-item combination, but their input order is retained in
// the receipt so a retried request has an exact byte-independent identity.
type PillRefineAction struct {
	Action      string `json:"action,omitempty"`
	Herbs       []int  `json:"herbs"`
	Fire        int    `json:"fire"`
	ExpectedDay string `json:"expected_day"`
	RequestID   string `json:"request_id"`
}

type PillRefineRequest = PillRefineAction

type PillRefineProbe struct {
	Herbs       []int  `json:"herbs"`
	Fire        int    `json:"fire"`
	HerbMatches int    `json:"herb_matches"`
	FireMatch   bool   `json:"fire_match"`
	BalanceHint string `json:"balance_hint"`
}

type PillRefineReward struct {
	Gain    Cost    `json:"gain"`
	Exp     float64 `json:"exp"`
	Essence int     `json:"essence"`
	Capped  bool    `json:"capped,omitempty"`
}

type PillRefineResult struct {
	Day         string            `json:"day"`
	Probes      []PillRefineProbe `json:"probes"`
	Done        bool              `json:"done"`
	Solves      int               `json:"solves"`
	TargetHerbs []int             `json:"target_herbs,omitempty"`
	TargetFire  *int              `json:"target_fire,omitempty"`
	HerbMatches int               `json:"herb_matches,omitempty"`
	FireMatch   bool              `json:"fire_match,omitempty"`
	Grade       string            `json:"grade,omitempty"`
	Reward      *PillRefineReward `json:"reward,omitempty"`
}

type pillRefineRecord struct {
	PillRefineProbe
	RequestID string `json:"request_id"`
}

// PillRefineState stores the private seed and request IDs. The seed is never
// copied into a public view or a receipt.
type PillRefineState struct {
	PillRefineResult
	Seed       uint64             `json:"seed"`
	Attempts   []pillRefineRecord `json:"attempts"`
	RequestIDs []string           `json:"request_ids"`
	MAC        string             `json:"mac,omitempty"`
}

type PillRefineView struct {
	PillRefineResult
	Full bool `json:"full,omitempty"`
}

type pillRefineRecipe struct {
	Herbs [3]int
	Fire  int
}

func PillRefineDay(now int64) string {
	if now < 0 {
		return ""
	}
	return time.Unix(now, 0).UTC().Format(time.DateOnly)
}

func pillRefineSeed(userID int, day string) uint64 {
	digest := common.GenerateHMAC(fmt.Sprintf("wendao:pill-refine:%d:%s", userID, day))
	seed, _ := strconv.ParseUint(digest[:16], 16, 64)
	return max(seed, 1)
}

// pillRefineStateMAC protects the private board as well as the public result.
// A save editor must not be able to replace the seed and then manufacture a
// matching answer or solve count.
func pillRefineStateMAC(s *PillRefineState) string {
	if s == nil {
		return ""
	}
	payload := struct {
		Result     PillRefineResult   `json:"result"`
		Seed       uint64             `json:"seed"`
		Attempts   []pillRefineRecord `json:"attempts"`
		RequestIDs []string           `json:"request_ids"`
	}{s.PillRefineResult, s.Seed, s.Attempts, s.RequestIDs}
	data, err := common.Marshal(payload)
	if err != nil {
		return ""
	}
	return common.GenerateHMAC("wendao:pill-refine:state:" + string(data))
}

func pillRefineReceiptMAC(r *Receipt) string {
	if r == nil || r.PillRefine == nil {
		return ""
	}
	payload := struct {
		ID     string            `json:"id"`
		Sum    string            `json:"sum"`
		At     int64             `json:"at"`
		Result *PillRefineResult `json:"result"`
		Events []Ev              `json:"events"`
	}{r.Id, r.Sum, r.At, r.PillRefine, r.PillRefineEvents}
	data, err := common.Marshal(payload)
	if err != nil {
		return ""
	}
	return common.GenerateHMAC("wendao:pill-refine:receipt:" + string(data))
}

func validPillRefineReceiptMAC(r *Receipt) bool {
	if r == nil || r.PillRefine == nil || r.PillRefineMAC == "" {
		return false
	}
	want := pillRefineReceiptMAC(r)
	return want != "" && subtle.ConstantTimeCompare([]byte(want), []byte(r.PillRefineMAC)) == 1
}

func (s *PillRefineState) seal() {
	if s != nil {
		s.MAC = pillRefineStateMAC(s)
	}
}

func validPillRefineStateMAC(s *PillRefineState) bool {
	if s == nil || s.MAC == "" {
		return false
	}
	want := pillRefineStateMAC(s)
	return want != "" && subtle.ConstantTimeCompare([]byte(want), []byte(s.MAC)) == 1
}

func pillRefineFormula(seed uint64) pillRefineRecipe {
	return pillRefineRecipe{
		Herbs: pillRefineHerbCombos[seed%uint64(len(pillRefineHerbCombos))],
		Fire:  int((seed / uint64(len(pillRefineHerbCombos))) % 2),
	}
}

func validPillRefineHerbs(herbs []int) bool {
	if len(herbs) != 3 {
		return false
	}
	var seen [len(pillRefineYinYang)]bool
	for _, herb := range herbs {
		if herb < 0 || herb >= len(seen) || seen[herb] {
			return false
		}
		seen[herb] = true
	}
	return true
}

func ValidPillRefineRequestID(id string) bool {
	return id != "" && len(id) <= RequestIdMaxLen && utf8.ValidString(id) &&
		strings.TrimSpace(id) == id && !strings.ContainsRune(id, utf8.RuneError) &&
		utf8.RuneCountInString(id) > 0 && strings.IndexFunc(id, func(r rune) bool {
		return unicode.IsControl(r) || !unicode.IsGraphic(r)
	}) < 0
}

func (a PillRefineAction) Valid() bool {
	if a.Action != "probe" && a.Action != "settle" || !validPillRefineHerbs(a.Herbs) ||
		a.Fire < 0 || a.Fire > 1 || !ValidPillRefineRequestID(a.RequestID) {
		return false
	}
	_, err := time.Parse(time.DateOnly, a.ExpectedDay)
	return err == nil
}

func (a PillRefineAction) ValidWithoutKind() bool {
	a.Action = "probe"
	return a.Valid()
}

func pillRefineHerbSum(herbs []int) int {
	sum := 0
	for _, herb := range herbs {
		sum += pillRefineYinYang[herb]
	}
	return sum
}

func pillRefineProbeFor(formula pillRefineRecipe, herbs []int, fire int) PillRefineProbe {
	set := [len(pillRefineYinYang)]bool{}
	for _, herb := range formula.Herbs {
		set[herb] = true
	}
	matches := 0
	for _, herb := range herbs {
		if set[herb] {
			matches++
		}
	}
	diff := pillRefineHerbSum(herbs) - pillRefineHerbSum(formula.Herbs[:])
	hint := "balanced"
	if diff < 0 {
		hint = "cold"
	} else if diff > 0 {
		hint = "hot"
	}
	return PillRefineProbe{
		Herbs:       slices.Clone(herbs),
		Fire:        fire,
		HerbMatches: matches,
		FireMatch:   fire == formula.Fire,
		BalanceHint: hint,
	}
}

func (r PillRefineResult) snapshot() PillRefineResult {
	r.Probes = slices.Clone(r.Probes)
	r.TargetHerbs = slices.Clone(r.TargetHerbs)
	if r.Reward != nil {
		reward := *r.Reward
		r.Reward = &reward
	}
	return r
}

func pillRefineProbesEqual(a, b []PillRefineProbe) bool {
	if len(a) != len(b) {
		return false
	}
	for i := range a {
		if a[i].Fire != b[i].Fire || a[i].HerbMatches != b[i].HerbMatches ||
			a[i].FireMatch != b[i].FireMatch || a[i].BalanceHint != b[i].BalanceHint ||
			!slices.Equal(a[i].Herbs, b[i].Herbs) {
			return false
		}
	}
	return true
}

func pillRefineProbeEqual(a, b PillRefineProbe) bool {
	return a.Fire == b.Fire && a.HerbMatches == b.HerbMatches &&
		a.FireMatch == b.FireMatch && a.BalanceHint == b.BalanceHint &&
		slices.Equal(a.Herbs, b.Herbs)
}

func pillRefineResultEqual(a, b *PillRefineResult) bool {
	if a == nil || b == nil || a.Day != b.Day || a.Done != b.Done ||
		a.Solves != b.Solves || !pillRefineProbesEqual(a.Probes, b.Probes) ||
		a.HerbMatches != b.HerbMatches || a.FireMatch != b.FireMatch ||
		a.Grade != b.Grade || !slices.Equal(a.TargetHerbs, b.TargetHerbs) {
		return false
	}
	if (a.TargetFire == nil) != (b.TargetFire == nil) ||
		a.TargetFire != nil && *a.TargetFire != *b.TargetFire {
		return false
	}
	if (a.Reward == nil) != (b.Reward == nil) {
		return false
	}
	return a.Reward == nil || *a.Reward == *b.Reward
}

func pillRefinePayout(grade string) PillRefineReward {
	switch grade {
	case PillRefineGradeNineTurn:
		return PillRefineReward{Gain: Cost{Stone: 68, Herb: 34}, Exp: 18, Essence: 9}
	case PillRefineGradeUpper:
		return PillRefineReward{Gain: Cost{Stone: 44, Herb: 22}, Exp: 11, Essence: 6}
	default:
		return PillRefineReward{Gain: Cost{Stone: 20, Herb: 10}, Exp: 5, Essence: 2}
	}
}

func pillRefineGrade(herbMatches int, fireMatch bool) string {
	if herbMatches == 3 && fireMatch {
		return PillRefineGradeNineTurn
	}
	if herbMatches == 3 || herbMatches == 2 && fireMatch {
		return PillRefineGradeUpper
	}
	return PillRefineGradeDregs
}

func (r PillRefineResult) valid(day string, formula pillRefineRecipe) bool {
	if r.Day != day || r.Solves < 0 || len(r.Probes) > pillRefineProbeLimit || r.Probes == nil && !r.Done {
		return false
	}
	for _, probe := range r.Probes {
		if !validPillRefineHerbs(probe.Herbs) || probe.Fire < 0 || probe.Fire > 1 ||
			probe.HerbMatches < 1 || probe.HerbMatches > 3 ||
			(probe.BalanceHint != "cold" && probe.BalanceHint != "balanced" && probe.BalanceHint != "hot") ||
			!pillRefineProbeEqual(probe, pillRefineProbeFor(formula, probe.Herbs, probe.Fire)) {
			return false
		}
	}
	if !r.Done {
		return r.TargetHerbs == nil && r.TargetFire == nil && r.Grade == "" && r.Reward == nil &&
			r.HerbMatches == 0 && !r.FireMatch
	}
	if !validPillRefineHerbs(r.TargetHerbs) || r.TargetFire == nil || *r.TargetFire < 0 || *r.TargetFire > 1 ||
		r.TargetHerbs[0] != formula.Herbs[0] || r.TargetHerbs[1] != formula.Herbs[1] || r.TargetHerbs[2] != formula.Herbs[2] ||
		*r.TargetFire != formula.Fire || r.Reward == nil ||
		r.HerbMatches < 1 || r.HerbMatches > 3 {
		return false
	}
	want := pillRefinePayout(r.Grade)
	got := *r.Reward
	return r.Grade == pillRefineGrade(r.HerbMatches, r.FireMatch) && math.IsNaN(got.Exp) == false && math.IsInf(got.Exp, 0) == false &&
		got.Gain.Rep == 0 && got.Gain.Stone >= 0 && got.Gain.Stone <= want.Gain.Stone &&
		got.Gain.Herb >= 0 && got.Gain.Herb <= want.Gain.Herb && got.Gain.Ore == 0 &&
		got.Exp >= 0 && got.Exp <= want.Exp && got.Essence >= 0 && got.Essence <= want.Essence &&
		(got.Gain != (Cost{}) || got.Exp > 0 || got.Essence > 0) &&
		got.Capped == (got.Gain != want.Gain || got.Exp != want.Exp || got.Essence != want.Essence)
}

func (s *PillRefineState) valid() bool {
	if s == nil || s.Seed == 0 || len(s.Attempts) > pillRefineProbeLimit+1 || len(s.RequestIDs) == 0 ||
		len(s.RequestIDs) != len(s.Attempts) || !s.PillRefineResult.valid(s.Day, pillRefineFormula(s.Seed)) {
		return false
	}
	if (!s.Done && len(s.Attempts) != len(s.Probes)) ||
		(s.Done && len(s.Attempts) != len(s.Probes)+1) {
		return false
	}
	for i := range s.Probes {
		if !pillRefineProbeEqual(s.Attempts[i].PillRefineProbe, s.Probes[i]) {
			return false
		}
	}
	if s.Done {
		last := s.Attempts[len(s.Attempts)-1].PillRefineProbe
		if last.HerbMatches != s.HerbMatches || last.FireMatch != s.FireMatch {
			return false
		}
	}
	for i, attempt := range s.Attempts {
		if !ValidPillRefineRequestID(attempt.RequestID) || slices.Contains(s.RequestIDs[:i], attempt.RequestID) ||
			s.RequestIDs[i] != attempt.RequestID {
			return false
		}
	}
	return true
}

func validPillRefineEvents(events []Ev, result *PillRefineResult) bool {
	if result == nil || len(events) == 0 {
		return false
	}
	last := Ev{K: "hero_pill_refine", N: result.HerbMatches}
	if result.Done {
		last.S = result.Grade
	} else if len(result.Probes) > 0 {
		last.S = result.Probes[len(result.Probes)-1].BalanceHint
		last.N = result.Probes[len(result.Probes)-1].HerbMatches
	}
	if events[len(events)-1] != last {
		return false
	}
	base := slices.Clone(events[:len(events)-1])
	if !result.Done {
		return validHeroSettlement(base)
	}
	actual := *result.Reward
	left := map[string]int{"stone": actual.Gain.Stone, "herb": actual.Gain.Herb}
	expLeft, essenceLeft := actual.Exp, actual.Essence
	settlement := make([]Ev, 0, len(base))
	for _, ev := range base {
		switch {
		case ev.K == "res" && ev.N > 0 && (ev.S == "stone" || ev.S == "herb") && left[ev.S] == ev.N:
			left[ev.S] = 0
		case ev.K == "hero_exp" && ev.N == int(actual.Exp) && ev.Exp == actual.Exp:
			expLeft = 0
		case ev.K == "hero_essence" && ev.N == actual.Essence:
			essenceLeft = 0
		default:
			settlement = append(settlement, ev)
		}
	}
	return left["stone"] == 0 && left["herb"] == 0 && expLeft == 0 && essenceLeft == 0 && validHeroSettlement(settlement)
}

func pillRefineCapacityFull(sv *Save) bool {
	if sv == nil || sv.Sect == nil || sv.Hero == nil {
		return false
	}
	res := sv.Sect.Res
	return res.Stone < 0 || res.Herb < 0 || sv.Hero.Essence < 0 ||
		res.Stone == math.MaxInt && res.Herb == math.MaxInt && sv.Hero.Essence == math.MaxInt
}

func (sv *Save) discardPillRefineReservation(id string) {
	if sv == nil || id == "" {
		return
	}
	sv.Receipts = slices.DeleteFunc(sv.Receipts, func(r Receipt) bool { return r.Id == id })
}

func (sv *Save) pillRefineCurrent(userID int, now int64) (*PillRefineState, string, bool) {
	if sv == nil || sv.Hero == nil || sv.Sect == nil || userID <= 0 || now < 0 || sv.Sect.Created > now {
		return nil, "", false
	}
	day := PillRefineDay(now)
	s := sv.Hero.PillRefine
	if s != nil {
		if s.Day == "" || s.Day > day || func() bool { _, err := time.Parse(time.DateOnly, s.Day); return err != nil }() ||
			!s.valid() || !validPillRefineStateMAC(s) || s.Seed != pillRefineSeed(userID, s.Day) {
			return nil, "", false
		}
	}
	return s, day, true
}

func (sv *Save) validPillRefineProgress(day string, now int64) bool {
	if sv == nil || sv.Hero == nil || sv.Sect == nil {
		return false
	}
	s := sv.Hero.PillRefine
	if s == nil || s.Day != day {
		return true
	}
	if !s.valid() || !validPillRefineStateMAC(s) {
		return false
	}
	seen := make([]bool, len(s.RequestIDs))
	priorSolves := s.Solves
	if s.Done && s.Grade == PillRefineGradeNineTurn && priorSolves > 0 {
		priorSolves--
	}
	for _, receipts := range [][]Receipt{sv.Receipts, sv.PillRefineArchive} {
		for i := range receipts {
			r := &receipts[i]
			if r.PillRefine == nil {
				if len(r.PillRefineEvents) > 0 && r.At <= now && PillRefineDay(r.At) == day {
					return false
				}
				continue
			}
			if PillRefineDay(r.At) != day {
				if r.At > now {
					return false
				}
				continue
			}
			if r.At > now || r.Sum == "" || !validPillRefineReceiptMAC(r) || len(r.PillRefine.Probes) > len(s.Probes) ||
				!r.PillRefine.valid(day, pillRefineFormula(s.Seed)) || !validPillRefineEvents(r.PillRefineEvents, r.PillRefine) {
				return false
			}
			n := len(r.PillRefine.Probes)
			if r.PillRefine.Done {
				n++
			}
			if n == 0 || n > len(s.RequestIDs) || r.Id != s.RequestIDs[n-1] || seen[n-1] ||
				!pillRefineProbesEqual(r.PillRefine.Probes, s.Probes[:len(r.PillRefine.Probes)]) {
				return false
			}
			if r.PillRefine.Done && (n != len(s.RequestIDs) || !s.Done || !pillRefineResultEqual(r.PillRefine, &s.PillRefineResult)) {
				return false
			}
			expected := s.PillRefineResult.snapshot()
			if !r.PillRefine.Done {
				expected.Done = false
				expected.TargetHerbs = nil
				expected.TargetFire = nil
				expected.HerbMatches = 0
				expected.FireMatch = false
				expected.Grade = ""
				expected.Reward = nil
				expected.Probes = slices.Clone(s.Probes[:len(r.PillRefine.Probes)])
				expected.Solves = priorSolves
				if !pillRefineResultEqual(r.PillRefine, &expected) &&
					!(s.Done && s.Grade == PillRefineGradeNineTurn && func() bool {
						expected.Solves = s.Solves
						return pillRefineResultEqual(r.PillRefine, &expected)
					}()) {
					return false
				}
			}
			seen[n-1] = true
		}
	}
	return !slices.Contains(seen, false)
}

func (sv *Save) PillRefineView(userID int, now int64) *PillRefineView {
	s, day, ok := sv.pillRefineCurrent(userID, now)
	if !ok || !sv.validPillRefineProgress(day, now) {
		return nil
	}
	result := PillRefineResult{Day: day, Probes: []PillRefineProbe{}}
	if s != nil && s.Day == day {
		result = s.PillRefineResult.snapshot()
	} else if s != nil {
		result.Solves = max(0, s.Solves)
	}
	return &PillRefineView{PillRefineResult: result, Full: pillRefineCapacityFull(sv)}
}

func PillRefineRequestSum(action PillRefineAction) (string, error) {
	action.RequestID = ""
	return RequestSum(struct {
		Kind string           `json:"kind"`
		Body PillRefineAction `json:"body"`
	}{"pill_refine_" + action.Action, action})
}

func (sv *Save) applyPillRefine(a PillRefineAction, userID int, now int64, day string) error {
	if userID <= 0 || !a.Valid() || day != PillRefineDay(now) {
		return ErrAction
	}
	h, sect := sv.Hero, sv.Sect
	if h == nil || sect == nil {
		return ErrUnavailable
	}
	v := sv.PillRefineView(userID, now)
	if v == nil || v.Day != a.ExpectedDay || h.Day > day || sv.dailyAheadOf(day) {
		return ErrStaleState
	}
	if pillRefineCapacityFull(sv) {
		sv.discardPillRefineReservation(a.RequestID)
		return ErrItemLimit
	}
	if h.Battle != nil {
		return ErrUnavailable
	}
	if h.PillRefine != nil && h.PillRefine.Day == day && slices.Contains(h.PillRefine.RequestIDs, a.RequestID) {
		return ErrRequestReused
	}
	if v.Done || a.Action == "probe" && len(v.Probes) >= pillRefineProbeLimit {
		return ErrStaleState
	}
	receipt := sv.Receipt(a.RequestID)
	if receipt == nil || receipt.At != now || receipt.Sum == "" || receipt.PillRefine != nil {
		return ErrAction
	}
	localDay := time.Unix(now, 0).UTC().Format(time.DateOnly)
	if _, err := sv.HeroApply(HeroAction{Type: "sync"}, now, localDay, 0); err != nil {
		return err
	}
	s := h.PillRefine
	if s == nil || s.Day != day {
		solves := 0
		if h.PillRefine != nil {
			solves = max(0, h.PillRefine.Solves)
		}
		s = &PillRefineState{PillRefineResult: PillRefineResult{Day: day, Probes: []PillRefineProbe{}, Solves: solves}, Seed: pillRefineSeed(userID, day), Attempts: []pillRefineRecord{}, RequestIDs: []string{}}
		h.PillRefine = s
	}
	formula := pillRefineFormula(s.Seed)
	s.RequestIDs = append(s.RequestIDs, a.RequestID)
	probe := pillRefineProbeFor(formula, a.Herbs, a.Fire)
	var events []Ev
	if a.Action == "probe" {
		s.Probes = append(s.Probes, probe)
		s.Attempts = append(s.Attempts, pillRefineRecord{PillRefineProbe: probe, RequestID: a.RequestID})
		receipt.PillRefine = func() *PillRefineResult {
			r := s.PillRefineResult.snapshot()
			r.Done = false
			r.TargetHerbs = nil
			r.TargetFire = nil
			r.Grade = ""
			r.Reward = nil
			return &r
		}()
		receipt.PillRefineEvents = append(events, Ev{K: "hero_pill_refine", N: probe.HerbMatches, S: probe.BalanceHint})
		receipt.PillRefineMAC = pillRefineReceiptMAC(receipt)
		s.seal()
		return nil
	}
	s.HerbMatches, s.FireMatch = probe.HerbMatches, probe.FireMatch
	s.TargetHerbs = slices.Clone(formula.Herbs[:])
	s.TargetFire = new(int)
	*s.TargetFire = formula.Fire
	s.Grade = pillRefineGrade(probe.HerbMatches, probe.FireMatch)
	want := pillRefinePayout(s.Grade)
	actual := want
	actual.Gain = want.Gain.cappedByStock(sect.Res)
	actual.Exp = min(want.Exp, h.expCapacity())
	actual.Essence = stockGain(h.Essence, want.Essence)
	actual.Capped = actual.Gain != want.Gain || actual.Exp != want.Exp || actual.Essence != want.Essence
	s.Reward = &actual
	s.Done = true
	s.Attempts = append(s.Attempts, pillRefineRecord{PillRefineProbe: probe, RequestID: a.RequestID})
	if s.Grade == PillRefineGradeNineTurn {
		s.Solves += stockGain(s.Solves, 1)
	}
	events = append(events, sect.gain(actual.Gain)...)
	if actual.Exp > 0 {
		events = append(events, Ev{K: "hero_exp", N: int(actual.Exp), Exp: actual.Exp})
		events = append(events, h.addExp(actual.Exp)...)
	}
	if actual.Essence > 0 {
		h.Essence += actual.Essence
		events = append(events, Ev{K: "hero_essence", N: actual.Essence})
	}
	events = append(events, Ev{K: "hero_pill_refine", N: probe.HerbMatches, S: s.Grade})
	result := s.PillRefineResult.snapshot()
	receipt.PillRefine = &result
	receipt.PillRefineEvents = events
	receipt.PillRefineMAC = pillRefineReceiptMAC(receipt)
	s.seal()
	return nil
}

func (sv *Save) ApplyPillRefine(a PillRefineAction, userID int, now int64, day string) error {
	return sv.applyPillRefine(a, userID, now, day)
}

func (sv *Save) ApplyPillRefineProbe(a PillRefineAction, userID int, now int64, day string) error {
	a.Action = "probe"
	return sv.applyPillRefine(a, userID, now, day)
}

func (sv *Save) ApplyPillRefineSettle(a PillRefineAction, userID int, now int64, day string) error {
	a.Action = "settle"
	return sv.applyPillRefine(a, userID, now, day)
}

func (sv *Save) pillRefineReceipt(a PillRefineAction, userID int, now int64) *Receipt {
	if sv == nil || !a.Valid() {
		return nil
	}
	r := sv.Receipt(a.RequestID)
	if r == nil {
		r = sv.archivedReceipt(a.RequestID)
	}
	if r == nil || r.PillRefine == nil || r.At > now || PillRefineDay(r.At) != a.ExpectedDay ||
		!validPillRefineReceiptMAC(r) ||
		sv.Hero == nil || sv.Sect == nil || sv.Sect.Created > now {
		return nil
	}
	if state := sv.Hero.PillRefine; state != nil && state.Day == a.ExpectedDay {
		if userID > 0 && state.Seed != pillRefineSeed(userID, state.Day) || !validPillRefineStateMAC(state) ||
			!r.PillRefine.valid(a.ExpectedDay, pillRefineFormula(state.Seed)) || !validPillRefineEvents(r.PillRefineEvents, r.PillRefine) ||
			!sv.validPillRefineProgress(a.ExpectedDay, now) {
			return nil
		}
	}
	return r
}

// PillRefineReceipt is kept for package callers that already validated the
// user-specific board through PillRefineView.
func (sv *Save) PillRefineReceipt(a PillRefineAction, now int64) *Receipt {
	return sv.pillRefineReceipt(a, 0, now)
}

func (sv *Save) PillRefineReceiptFor(a PillRefineAction, userID int, now int64) *Receipt {
	return sv.pillRefineReceipt(a, userID, now)
}
