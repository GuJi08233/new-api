package wendao

import (
	"fmt"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/common"
)

const (
	steleWidth = 4
	steleLimit = 4
)

type SteleGuess []int

func (g *SteleGuess) UnmarshalJSON(data []byte) error {
	guess, err := decodeElementSequence(data, steleWidth)
	if err != nil {
		return err
	}
	*g = guess
	return nil
}

type SteleCipherAttempt struct {
	Guess [steleWidth]int `json:"guess"`
	Bulls int             `json:"bulls"`
	Cows  int             `json:"cows"`
}

// 请求编号仅供核对收据，不进入公开盘面。
type steleCipherRecord struct {
	SteleCipherAttempt
	RequestID string `json:"request_id"`
}

type SteleCipherReward struct {
	BonusPct int  `json:"bonus_pct"`
	Gain     Cost `json:"gain"`
	Essence  int  `json:"essence"`
	Capped   bool `json:"capped,omitempty"`
}

// 每张收据只包含截至该次试译的公开记录。真文与实收仅在终局出现。
type SteleCipherResult struct {
	Day      string               `json:"day"`
	Attempts []SteleCipherAttempt `json:"attempts"`
	Done     bool                 `json:"done"`
	Solved   bool                 `json:"solved"`
	Answer   *[steleWidth]int     `json:"answer,omitempty"`
	Reward   *SteleCipherReward   `json:"reward,omitempty"`
}

type SteleCipherView struct {
	SteleCipherResult
	Full       bool              `json:"full,omitempty"`
	Solves     int               `json:"solves"`
	Milestones [3]ArrayMilestone `json:"milestones"`
}

// ValidForDay 同时校验视图与落盘收据，缺少终局依据的记录不能揭晓真文。
func (r *SteleCipherResult) ValidForDay(day string) bool {
	if r == nil || r.Day != day || len(r.Attempts) == 0 || len(r.Attempts) > steleLimit {
		return false
	}
	steps := len(r.Attempts)
	solved := r.Attempts[steps-1].Bulls == steleWidth
	if r.Solved != solved || r.Done != (solved || steps == steleLimit) ||
		r.Done != (r.Answer != nil) || r.Done != (r.Reward != nil) {
		return false
	}
	if r.Done && !validElementSequence(r.Answer[:], steleWidth) {
		return false
	}
	for i, attempt := range r.Attempts {
		if !validElementSequence(attempt.Guess[:], steleWidth) ||
			attempt.Bulls < 0 || attempt.Bulls > steleWidth || attempt.Cows < 0 || attempt.Cows > steleWidth ||
			attempt.Bulls+attempt.Cows < 3 || attempt.Bulls+attempt.Cows > steleWidth ||
			(attempt.Bulls == 3 && attempt.Cows == 1) || (i+1 < steps && attempt.Bulls == steleWidth) {
			return false
		}
		if r.Done && attempt != scoreSteleGuess(*r.Answer, attempt.Guess) {
			return false
		}
	}
	return true
}

// SteleCipherReceipt 仅在 Admit 校验过摘要之后使用。昨日的结果独立于今日盘面，
// 当日结果还须与已落盘的试译前缀完全一致，损坏的收据不能单独宣告终局。
func (sv *Save) SteleCipherReceipt(id, day string, now int64) *Receipt {
	r := sv.Receipt(id)
	if r == nil {
		for i := range sv.SteleCipherArchive {
			if sv.SteleCipherArchive[i].Id == id {
				r = &sv.SteleCipherArchive[i]
				break
			}
		}
	}
	if r == nil || r.At > now || time.Unix(r.At, 0).UTC().Format(time.DateOnly) != day ||
		!r.SteleCipher.ValidForDay(day) {
		return nil
	}
	h := sv.Hero
	if h == nil || h.SteleCipherDay < day || h.SteleCipherDay > time.Unix(now, 0).UTC().Format(time.DateOnly) {
		return nil
	}
	if h.SteleCipherDay == day {
		result := r.SteleCipher
		n := len(result.Attempts)
		if n > len(h.SteleCipherAttempts) || h.SteleCipherAttempts[n-1].RequestID != id ||
			result.Done != (h.SteleCipherDone && n == len(h.SteleCipherAttempts)) {
			return nil
		}
		for i, attempt := range result.Attempts {
			if attempt != h.SteleCipherAttempts[i].SteleCipherAttempt {
				return nil
			}
		}
		if result.Done && (h.SteleCipherReward == nil || *result.Reward != *h.SteleCipherReward ||
			*result.Answer != steleCipherAnswer(h.SteleCipherSeed)) {
			return nil
		}
	}
	return r
}

// 以服务端密钥区分每日残卷，首次试译后固定私有种子，重启或换密钥不会改变已得线索。
func steleCipherSeed(userID int, day string) uint64 {
	digest := common.GenerateHMAC(fmt.Sprintf("wendao:stele-cipher:%d:%s", userID, day))
	seed, _ := strconv.ParseUint(digest[:16], 16, 64)
	return seed
}

func steleCipherAnswer(seed uint64) [steleWidth]int {
	var elements [Elements]int
	for i := range elements {
		n := uint64(i + 1)
		j := seed % n
		elements[i], elements[j] = elements[j], i
		seed /= n
	}
	return [steleWidth]int(elements[:steleWidth])
}

func scoreSteleGuess(answer, guess [steleWidth]int) SteleCipherAttempt {
	attempt := SteleCipherAttempt{Guess: guess}
	for i, element := range guess {
		if element == answer[i] {
			attempt.Bulls++
		} else if slices.Contains(answer[:], element) {
			attempt.Cows++
		}
	}
	return attempt
}

func (h *Hero) steleCipherResult() SteleCipherResult {
	steps := len(h.SteleCipherAttempts)
	r := SteleCipherResult{Day: h.SteleCipherDay, Attempts: make([]SteleCipherAttempt, steps)}
	for i := range r.Attempts {
		r.Attempts[i] = h.SteleCipherAttempts[i].SteleCipherAttempt
	}
	if h.SteleCipherDone {
		answer := steleCipherAnswer(h.SteleCipherSeed)
		reward := *h.SteleCipherReward
		r.Done, r.Solved = true, r.Attempts[steps-1].Bulls == steleWidth
		r.Answer, r.Reward = &answer, &reward
	}
	return r
}

func (sv *Save) SteleCipherView(userID int, now int64) *SteleCipherView {
	if sv == nil || sv.Hero == nil {
		return nil
	}
	h := sv.Hero
	day := sv.elementBoardDay(userID, now, h.SteleCipherDay)
	if day == "" {
		return nil
	}
	v := &SteleCipherView{
		SteleCipherResult: SteleCipherResult{Day: day, Attempts: []SteleCipherAttempt{}},
		Solves:            max(0, h.SteleCipherSolves),
	}
	if h.SteleCipherDay == day {
		steps := len(h.SteleCipherAttempts)
		if steps == 0 || steps > steleLimit || h.SteleCipherDone != (h.SteleCipherReward != nil) {
			return nil
		}
		v.SteleCipherResult = h.steleCipherResult()
		if !v.ValidForDay(day) {
			return nil
		}
		if !v.Done {
			answer := steleCipherAnswer(h.SteleCipherSeed)
			for _, prev := range v.Attempts {
				if prev != scoreSteleGuess(answer, prev.Guess) {
					return nil
				}
			}
		}
	}
	v.Full = !v.Done && sv.elementRewardsFull()
	for i, at := range [...]int{3, 10, 25} {
		v.Milestones[i] = ArrayMilestone{At: at, Lit: v.Solves >= at}
	}
	return v
}

type steleCipherTurn struct {
	seed    uint64
	attempt SteleCipherAttempt
	done    bool
}

// 满仓时统一拒绝新试译。若仅在猜中时报错，前三次的错误本身就能确认真文。
func (sv *Save) checkSteleCipher(a HeroAction, now int64, day string) (*steleCipherTurn, error) {
	if a.UserID <= 0 || a.ExpectedDay == "" || strings.TrimSpace(a.RequestId) == "" ||
		len(a.RequestId) > RequestIdMaxLen || !validElementSequence(a.Guess, steleWidth) {
		return nil, ErrAction
	}
	h := sv.Hero
	v := sv.SteleCipherView(a.UserID, now)
	if v == nil || v.Day != a.ExpectedDay || h.Day > day || sv.dailyAheadOf(day) {
		return nil, ErrStaleState
	}
	guess := [steleWidth]int(a.Guess)
	for _, prev := range h.SteleCipherAttempts {
		if prev.RequestID != a.RequestId {
			continue
		}
		if h.SteleCipherDay != v.Day || prev.Guess != guess {
			return nil, ErrRequestReused
		}
		return nil, ErrReplayed
	}
	if v.Done {
		return nil, ErrStaleState
	}
	if h.Battle != nil {
		return nil, ErrUnavailable
	}
	if v.Full {
		return nil, ErrItemLimit
	}
	seed := h.SteleCipherSeed
	if h.SteleCipherDay != v.Day {
		seed = steleCipherSeed(a.UserID, v.Day)
	}
	answer := steleCipherAnswer(seed)
	attempt := scoreSteleGuess(answer, guess)
	done := attempt.Bulls == steleWidth || len(v.Attempts)+1 == steleLimit
	return &steleCipherTurn{seed: seed, attempt: attempt, done: done}, nil
}

func (sv *Save) applySteleCipher(a HeroAction, turn *steleCipherTurn, settlement []Ev) []Ev {
	h, s := sv.Hero, sv.Sect
	if h.SteleCipherDay != a.ExpectedDay {
		h.SteleCipherDay, h.SteleCipherSeed = a.ExpectedDay, turn.seed
		h.SteleCipherAttempts, h.SteleCipherReward = nil, nil
	}
	h.SteleCipherDone = turn.done
	record := steleCipherRecord{RequestID: a.RequestId, SteleCipherAttempt: turn.attempt}
	var evs []Ev
	if turn.done {
		r := &SteleCipherReward{}
		// 铭文通解与灵兽演阵同基础奖。未解按半份参悟奖，所有档位逐项四舍五入。
		pct := 50
		if turn.attempt.Bulls == steleWidth {
			r.BonusPct = [...]int{70, 70, 35, 0}[len(h.SteleCipherAttempts)]
			pct = 100 + r.BonusPct
			solves := max(0, h.SteleCipherSolves)
			h.SteleCipherSolves = solves + stockGain(solves, 1)
		}
		reward := Cost{Stone: (40*pct + 50) / 100, Herb: (20*pct + 50) / 100, Ore: (12*pct + 50) / 100}
		essence := (5*pct + 50) / 100
		r.Gain = reward.cappedByStock(s.Res)
		r.Essence = stockGain(h.Essence, essence)
		r.Capped = r.Gain != reward || r.Essence != essence
		h.SteleCipherReward = r
		evs = s.gain(r.Gain)
		if r.Essence > 0 {
			h.Essence += r.Essence
			evs = append(evs, Ev{K: "hero_essence", N: r.Essence})
		}
	}
	evs = append(evs, Ev{K: "hero_stele_cipher", N: turn.attempt.Bulls, V: turn.attempt.Cows})
	h.SteleCipherAttempts = append(h.SteleCipherAttempts, record)
	if receipt := sv.Receipt(a.RequestId); receipt != nil {
		result := h.steleCipherResult()
		receipt.SteleCipher = &result
		receipt.SteleCipherEvents = append(slices.Clone(settlement), evs...)
	}
	return evs
}
