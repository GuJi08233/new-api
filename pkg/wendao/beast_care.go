package wendao

import (
	"fmt"
	"slices"
	"time"
)

const (
	BeastPetsPerDay = 2
	beastPetBond    = 2
	beastPetExp     = 20
	beastPetHerb    = 12
	beastPetQi      = 5
)

// BeastPalate 按种类派生。偏好只作图鉴说明，不改变喂养配方和消耗。
type BeastPalate struct {
	Kind        string `json:"kind"`
	FruitKey    string `json:"fruit_key"`
	HabitKey    string `json:"habit_key"`
	ReactionKey string `json:"reaction_key"`
}

type BeastCareRules struct {
	Palates  []BeastPalate `json:"palates"`
	Bond     int           `json:"bond"`
	BeastExp int           `json:"beast_exp"`
	Herb     int           `json:"herb"`
	Qi       int           `json:"qi"`
}

func BeastCareRulesOf() BeastCareRules {
	rules := BeastCareRules{
		Palates:  make([]BeastPalate, 0, len(BeastKinds)),
		Bond:     beastPetBond,
		BeastExp: beastPetExp,
		Herb:     beastPetHerb,
		Qi:       beastPetQi,
	}
	for _, kind := range BeastKinds {
		key := "wendao.beastCare." + kind
		rules.Palates = append(rules.Palates, BeastPalate{
			Kind: kind, FruitKey: key + ".fruit", HabitKey: key + ".habit", ReactionKey: key + ".reaction",
		})
	}
	return rules
}

type BeastCareView struct {
	Day       string `json:"day"`
	Limit     int    `json:"limit"`
	Remaining int    `json:"remaining"`
	PettedIDs []int  `json:"petted_ids"`
}

// 抚灵按 UTC 零点刷新，与原有嬉戏的本地记账日分开。
func beastCareDay(now int64) string {
	return time.Unix(now, 0).UTC().Format(time.DateOnly)
}

// 跨日同步会清空抚灵记录。闭关结算时间仍能防止时钟回拨后再次领取昨日奖励。
func (h *Hero) beastCareAheadOf(now int64, day string) bool {
	return h.BeastPetDay > day || (h.Last > now && beastCareDay(h.Last) > day)
}

func (h *Hero) BeastCareView(now int64) BeastCareView {
	day := beastCareDay(now)
	ids := []int{}
	if h.BeastPetDay == day {
		ids = slices.Clone(h.BeastPetIDs)
	}
	remaining := BeastPetsPerDay - len(ids)
	if h.beastCareAheadOf(now, day) {
		remaining = 0
	}
	return BeastCareView{Day: day, Limit: BeastPetsPerDay, Remaining: remaining, PettedIDs: ids}
}

func (h *Hero) validateBeastCare() error {
	if h.BeastPetDay == "" && len(h.BeastPetIDs) == 0 {
		return nil
	}
	if _, err := time.Parse(time.DateOnly, h.BeastPetDay); err != nil {
		return fmt.Errorf("hero: invalid beast_pet_day %q", h.BeastPetDay)
	}
	if len(h.BeastPetIDs) == 0 || len(h.BeastPetIDs) > BeastPetsPerDay {
		return fmt.Errorf("hero: invalid beast_pet_ids count")
	}
	// 放生不会退还次数，因此已抚灵的编号不必仍在兽苑。
	for i, id := range h.BeastPetIDs {
		if id <= 0 || slices.Contains(h.BeastPetIDs[:i], id) {
			return fmt.Errorf("hero: invalid beast_pet_ids[%d] %d", i, id)
		}
	}
	return nil
}

// petBeast 在结清闭关、孵化后结算。亲密和成长各自封顶，满级仍可抚灵拾遗。
func (h *Hero) petBeast(s *Sect, id int, day string) ([]Ev, error) {
	b, err := h.availableBeast(id)
	if err != nil {
		return nil, err
	}
	if len(h.BeastPetIDs) >= BeastPetsPerDay || slices.Contains(h.BeastPetIDs, id) {
		return nil, ErrUnavailable
	}
	h.BeastPetDay = day
	h.BeastPetIDs = append(h.BeastPetIDs, id)
	bond := min(beastPetBond, max(0, MaxBond-b.Bond))
	b.Bond += bond
	growth, levels := h.beastGainExp(b, beastPetExp)
	// 种类对应专属反应，V 区分同种灵兽。N 和 Exp 只报实际增加的亲密与成长。
	evs := []Ev{{K: "hero_beast_pet", S: b.Kind, V: id, N: bond, Exp: float64(growth)}}
	evs = append(evs, levels...)
	evs = append(evs, s.gain(Cost{Herb: stockGain(s.Res.Herb, beastPetHerb)})...)
	if qi := min(beastPetQi, h.expCapacity()); qi > 0 {
		evs = append(evs, Ev{K: "hero_exp", N: int(qi), Exp: qi})
		evs = append(evs, h.addExp(qi)...)
	}
	return evs, nil
}
