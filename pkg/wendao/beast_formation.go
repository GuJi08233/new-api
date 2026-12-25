package wendao

import (
	"crypto/sha256"
	"fmt"
)

// 三路始终按前、中、后排列。收据保存双方阵眼、逐路胜负和实收，重放时不取新阵或重算库存。
type BeastFormationResult struct {
	Day      string  `json:"day"`
	Enemies  [3]int  `json:"enemies"`
	Picks    [3]int  `json:"picks"`
	Broken   [3]bool `json:"broken"`
	Wins     int     `json:"wins"`
	BonusPct int     `json:"bonus_pct"`
	Perfect  bool    `json:"perfect"`
	Gain     Cost    `json:"gain"`
	Essence  int     `json:"essence"`
	Capped   bool    `json:"capped,omitempty"`
}

type BeastFormationView struct {
	Day        string                `json:"day"`
	Enemies    [3]int                `json:"enemies"`
	Claimed    bool                  `json:"claimed"`
	Full       bool                  `json:"full,omitempty"`
	Count      int                   `json:"count"`
	Perfect    int                   `json:"perfect"`
	Milestones [3]ArrayMilestone     `json:"milestones"`
	Result     *BeastFormationResult `json:"result,omitempty"`
}

func (sv *Save) BeastFormationView(userID int, now int64) *BeastFormationView {
	if sv == nil || sv.Hero == nil {
		return nil
	}
	h := sv.Hero
	day := sv.elementBoardDay(userID, now, h.BeastFormationDay)
	if day == "" || (h.BeastFormationResult != nil && h.BeastFormationResult.Day != h.BeastFormationDay) {
		return nil
	}
	v := &BeastFormationView{
		Day: day, Claimed: h.BeastFormationDay == day,
		Count: max(0, h.BeastFormationCount), Perfect: max(0, h.BeastFormationPerfect),
	}
	for i, at := range [...]int{3, 10, 25} {
		v.Milestones[i] = ArrayMilestone{At: at, Lit: v.Count >= at}
	}
	if v.Claimed && h.BeastFormationResult != nil {
		result := *h.BeastFormationResult
		v.Enemies, v.Result = result.Enemies, &result
		return v
	}
	v.Full = !v.Claimed && sv.elementRewardsFull()

	// 从五行排列中取前三位，保证每天都能以三个不同阵眼全破，不推进宗门随机数。
	seed := sha256.Sum256([]byte(fmt.Sprintf("wendao:beast-formation:%d:%s", userID, day)))
	var elements [Elements]int
	for i := range elements {
		j := int(seed[i]) % (i + 1)
		elements[i], elements[j] = elements[j], i
	}
	copy(v.Enemies[:], elements[:])
	return v
}

func (sv *Save) checkBeastFormation(a HeroAction, now int64, day string) (*BeastFormationView, error) {
	if !a.validElementRequest() {
		return nil, ErrAction
	}
	v := sv.BeastFormationView(a.UserID, now)
	if v == nil || v.Day != a.ExpectedDay || v.Claimed || sv.Hero.Day > day || sv.dailyAheadOf(day) {
		return nil, ErrStaleState
	}
	if sv.Hero.Battle != nil {
		return nil, ErrUnavailable
	}
	if v.Full {
		return nil, ErrItemLimit
	}
	return v, nil
}

func (h *Hero) applyBeastFormation(s *Sect, v *BeastFormationView, picks ElementPicks) []Ev {
	r := &BeastFormationResult{Day: v.Day, Enemies: v.Enemies, Picks: [3]int(picks)}
	for i, pick := range picks {
		if ElementEdge(pick, v.Enemies[i]) == 1 {
			r.Broken[i] = true
			r.Wins++
		}
	}
	r.Perfect = r.Wins == len(r.Picks)
	r.BonusPct = [...]int{0, 20, 45, 80}[r.Wins]

	// 基础 40 灵石、20 灵草、12 玄铁、5 器魂。加成逐项四舍五入后按余量入账。
	pct := 100 + r.BonusPct
	reward := Cost{Stone: (40*pct + 50) / 100, Herb: (20*pct + 50) / 100, Ore: (12*pct + 50) / 100}
	essence := (5*pct + 50) / 100
	r.Gain = reward.cappedByStock(s.Res)
	r.Essence = stockGain(h.Essence, essence)
	r.Capped = r.Gain != reward || r.Essence != essence
	h.BeastFormationDay, h.BeastFormationResult = v.Day, r
	h.BeastFormationCount = v.Count + stockGain(v.Count, 1)
	if r.Perfect {
		h.BeastFormationPerfect = v.Perfect + stockGain(v.Perfect, 1)
	}
	evs := s.gain(r.Gain)
	if r.Essence > 0 {
		h.Essence += r.Essence
		evs = append(evs, Ev{K: "hero_essence", N: r.Essence})
	}
	return append(evs, Ev{K: "hero_beast_formation", N: r.Wins, V: r.BonusPct})
}
