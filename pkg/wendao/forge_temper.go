package wendao

import (
	"fmt"
	"math"
	"slices"
	"strconv"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/QuantumNous/new-api/common"
)

const forgeTemperLimit = 3

// ForgeTemperAction 只用于器室专属路由，与历练的 forge_temper 温炉共鸣互相独立。
type ForgeTemperAction struct {
	Action      string `json:"action"`
	ExpectedDay string `json:"expected_day"`
	RequestID   string `json:"request_id,omitempty"`
}

type ForgeHeat struct {
	Temperature int `json:"temperature"`
	Impurity    int `json:"impurity"`
	Purity      int `json:"purity"`
}

var initialForgeHeat = ForgeHeat{Temperature: 50, Impurity: 30, Purity: 40}

var forgeTechniques = map[string]ForgeHeat{
	"gentle": {6, -2, 16},
	"fierce": {18, -8, 6},
	"quench": {-14, -7, 8},
	"steady": {1, -14, 4},
}

func validTemperID(id string) bool {
	if id == "" || len(id) > RequestIdMaxLen {
		return false
	}
	for _, r := range id {
		if r == utf8.RuneError || !unicode.IsGraphic(r) || unicode.IsSpace(r) {
			return false
		}
	}
	return true
}

func (a ForgeTemperAction) Valid() bool {
	_, ok := forgeTechniques[a.Action]
	_, err := time.Parse(time.DateOnly, a.ExpectedDay)
	return ok && err == nil && validTemperID(a.RequestID)
}

type ForgeTemperReward struct {
	Gain    Cost `json:"gain"`
	Essence int  `json:"essence"`
	Capped  bool `json:"capped,omitempty"`
}

// 部分入库时，空的 gain 和为零的 essence 也必须由结算明确写入。
func (r *ForgeTemperReward) UnmarshalJSON(data []byte) error {
	var fields struct {
		Gain    *Cost `json:"gain"`
		Essence *int  `json:"essence"`
		Capped  bool  `json:"capped"`
	}
	if err := common.Unmarshal(data, &fields); err != nil {
		return ErrStaleState
	}
	if fields.Gain == nil || fields.Essence == nil {
		*r = ForgeTemperReward{Essence: -1}
		return nil
	}
	*r = ForgeTemperReward{Gain: *fields.Gain, Essence: *fields.Essence, Capped: fields.Capped}
	return nil
}

// 公开视图和每步的收据共用这个快照。靶温、品阶和实收只能同时出现在第三步。
type ForgeTemperResult struct {
	Day   string   `json:"day"`
	Steps []string `json:"steps"`
	ForgeHeat
	Hint   string             `json:"hint"`
	Done   bool               `json:"done"`
	Solves int                `json:"solves"`
	Target int                `json:"target,omitempty"`
	Grade  string             `json:"grade,omitempty"`
	Reward *ForgeTemperReward `json:"reward,omitempty"`
}

type ForgeTemperState struct {
	ForgeTemperResult
	Seed       uint64   `json:"seed"`
	RequestIDs []string `json:"request_ids"`
}

// 零杂质、零印记、尚未结算都是合法值。缺失或 null 不能被当作已确认的进度。
func (s *ForgeTemperState) UnmarshalJSON(data []byte) error {
	type stored ForgeTemperState
	var state struct {
		stored
		Done *bool `json:"done"`
	}
	state.Impurity, state.Solves = -1, -1
	if err := common.Unmarshal(data, &state); err != nil {
		return ErrStaleState
	}
	*s = ForgeTemperState(state.stored)
	if state.Done == nil {
		s.Seed = 0
	} else {
		s.Done = *state.Done
	}
	return nil
}

type ForgeTemperView struct {
	ForgeTemperResult
	Full       bool              `json:"full,omitempty"`
	Milestones [4]ArrayMilestone `json:"milestones"`
}

func forgeTemperSeed(userID int, day string) uint64 {
	digest := common.GenerateHMAC(fmt.Sprintf("wendao:forge-temper:%d:%s", userID, day))
	seed, _ := strconv.ParseUint(digest[:16], 16, 64)
	return max(seed, 1)
}

func forgeTemperTarget(seed uint64) int {
	return 35 + int(seed%51)
}

func (f ForgeHeat) apply(delta ForgeHeat) ForgeHeat {
	return ForgeHeat{
		Temperature: min(100, f.Temperature+delta.Temperature),
		Impurity:    max(0, f.Impurity+delta.Impurity),
		Purity:      f.Purity + delta.Purity,
	}
}

// 35..85 每三度共用一组卦象。即使交叉比对初温和两次反馈，也区分不了同组的三个靶温。
func (f ForgeHeat) hint(target int) string {
	diff := f.Temperature - (target+1)/3*3
	switch {
	case diff < -12:
		return "cold"
	case diff < -4:
		return "warm"
	case diff <= 4:
		return "sweet"
	case diff <= 12:
		return "hot"
	default:
		return "scorch"
	}
}

func (f ForgeHeat) finish(target int) (string, ForgeTemperReward) {
	diff := max(f.Temperature-target, target-f.Temperature)
	score := f.Purity - f.Impurity - 2*diff
	switch {
	case diff <= 5 && score >= 49:
		return "masterwork", ForgeTemperReward{Gain: Cost{Stone: 68, Ore: 24}, Essence: 9}
	case score >= 34:
		return "spirit", ForgeTemperReward{Gain: Cost{Stone: 48, Ore: 16}, Essence: 6}
	case score >= 14:
		return "steel", ForgeTemperReward{Gain: Cost{Stone: 32, Ore: 10}, Essence: 4}
	default:
		return "iron", ForgeTemperReward{Gain: Cost{Stone: 20, Ore: 6}, Essence: 2}
	}
}

func (r *ForgeTemperResult) earnsSeal() bool {
	return r.Grade == "spirit" || r.Grade == "masterwork"
}

// 从手法重新推演，拒绝损坏的温度、进度、虚假终局和超额实收。昨日收据可能已无对应私有种子。
func (r *ForgeTemperResult) valid(day string, target int) bool {
	if r == nil || r.Day != day || r.Solves < 0 || len(r.Steps) < 1 || len(r.Steps) > forgeTemperLimit ||
		r.Done != (len(r.Steps) == forgeTemperLimit) {
		return false
	}
	heat := initialForgeHeat
	for _, step := range r.Steps {
		delta, ok := forgeTechniques[step]
		if !ok {
			return false
		}
		heat = heat.apply(delta)
	}
	if heat != r.ForgeHeat || (target != 0 && r.Hint != heat.hint(target)) {
		return false
	}
	if !r.Done {
		return r.Target == 0 && r.Grade == "" && r.Reward == nil &&
			slices.Contains([]string{"cold", "warm", "sweet", "hot", "scorch"}, r.Hint)
	}
	if r.Reward == nil || r.Target < 35 || r.Target > 85 || (target != 0 && r.Target != target) || r.Hint != heat.hint(r.Target) {
		return false
	}
	grade, want := heat.finish(r.Target)
	if r.earnsSeal() && r.Solves == 0 {
		return false
	}
	got := *r.Reward
	return grade == r.Grade && got.Gain.Herb == 0 && got.Gain.Rep == 0 &&
		got.Gain.Stone >= 0 && got.Gain.Stone <= want.Gain.Stone &&
		got.Gain.Ore >= 0 && got.Gain.Ore <= want.Gain.Ore &&
		got.Essence >= 0 && got.Essence <= want.Essence &&
		(got.Gain != (Cost{}) || got.Essence > 0) &&
		got.Capped == (got.Gain != want.Gain || got.Essence != want.Essence)
}

func (s *ForgeTemperState) valid() bool {
	if s.Seed == 0 || s.Day == "" || len(s.RequestIDs) != len(s.Steps) ||
		!s.ForgeTemperResult.valid(s.Day, forgeTemperTarget(s.Seed)) {
		return false
	}
	for i, id := range s.RequestIDs {
		if !validTemperID(id) || slices.Contains(s.RequestIDs[:i], id) {
			return false
		}
	}
	return true
}

func (r *ForgeTemperResult) validEvents(events []Ev, lastBeastID int) bool {
	if len(events) == 0 || events[len(events)-1] != (Ev{K: "hero_forge_trial", N: len(r.Steps), S: r.Hint}) {
		return false
	}
	events = events[:len(events)-1]
	// 从末尾按入库逆序核对，无需在每次心跳中再构造一份奖励事件。
	if reward := r.Reward; reward != nil {
		for _, gain := range [...]Ev{
			{K: "hero_essence", N: reward.Essence},
			{K: "res", S: "ore", N: reward.Gain.Ore},
			{K: "res", S: "stone", N: reward.Gain.Stone},
		} {
			if gain.N == 0 {
				continue
			}
			if len(events) == 0 || events[len(events)-1] != gain {
				return false
			}
			events = events[:len(events)-1]
		}
	}
	for _, ev := range events {
		if ev.K == "hero_beast_hatch" && ev.N > lastBeastID {
			return false
		}
	}
	return validHeroSettlement(events)
}

func (r ForgeTemperResult) snapshot() ForgeTemperResult {
	r.Steps = slices.Clone(r.Steps)
	if r.Reward != nil {
		reward := *r.Reward
		r.Reward = &reward
	}
	return r
}

// View 按这一步的累计次数还原印记，重发旧请求时不能使用新一炉的次数。
func (r ForgeTemperResult) View() *ForgeTemperView {
	v := &ForgeTemperView{ForgeTemperResult: r.snapshot()}
	for i, at := range [...]int{1, 3, 10, 25} {
		v.Milestones[i] = ArrayMilestone{At: at, Lit: r.Solves >= at}
	}
	return v
}

// 收据至少保留到次日结束，当前炉的每一步都必须有对应的落盘记录。
// 双向核对可同时阻止删掉进度后重领，以及只在主角存档里补出第三步提前揭晓。
func (sv *Save) validForgeTemperProgress(day string, now int64) bool {
	s := sv.Hero.ForgeTemper
	current := s != nil && s.Day == day
	if current && !s.valid() {
		return false
	}
	var seen [forgeTemperLimit]bool
	for _, receipts := range [][]Receipt{sv.Receipts, sv.ForgeTemperArchive} {
		for i := range receipts {
			r := &receipts[i]
			result := r.ForgeTemper
			if result == nil && len(r.ForgeTemperEvents) == 0 {
				continue
			}
			sameDay := time.Unix(r.At, 0).UTC().Format(time.DateOnly) == day
			if !sameDay && (result == nil || result.Day != day) {
				continue
			}
			if !current || !sameDay || r.At > now || r.Sum == "" || !result.valid(day, forgeTemperTarget(s.Seed)) {
				return false
			}
			n := len(result.Steps)
			if n > len(s.Steps) || seen[n-1] || r.Id != s.RequestIDs[n-1] || !slices.Equal(result.Steps, s.Steps[:n]) {
				return false
			}
			solves := result.Solves
			if result.Done {
				if *result.Reward != *s.Reward || !result.validEvents(r.ForgeTemperEvents, sv.Hero.NextBeast) {
					return false
				}
			} else if s.earnsSeal() {
				solves += stockGain(solves, 1)
			}
			if solves != s.Solves {
				return false
			}
			seen[n-1] = true
		}
	}
	return !current || !slices.Contains(seen[:len(s.Steps)], false)
}

func (sv *Save) ForgeTemperView(userID int, now int64) *ForgeTemperView {
	if sv == nil || sv.Hero == nil {
		return nil
	}
	s := sv.Hero.ForgeTemper
	var lastDay string
	if s != nil {
		lastDay = s.Day
		if lastDay == "" {
			return nil
		}
	}
	day := sv.elementBoardDay(userID, now, lastDay)
	if day == "" || !sv.validForgeTemperProgress(day, now) {
		return nil
	}
	res := sv.Sect.Res
	if res.Stone < 0 || res.Ore < 0 || res.Herb < 0 || res.Rep < 0 || sv.Hero.Essence < 0 {
		return nil
	}
	var result ForgeTemperResult
	if lastDay == day {
		result = s.ForgeTemperResult
	} else {
		result = ForgeTemperResult{Day: day, Steps: []string{}, ForgeHeat: initialForgeHeat}
		result.Hint = initialForgeHeat.hint(forgeTemperTarget(forgeTemperSeed(userID, day)))
		if s != nil {
			result.Solves = max(0, s.Solves)
		}
	}
	v := result.View()
	v.Full = !v.Done && res.Stone == math.MaxInt && res.Ore == math.MaxInt && sv.Hero.Essence == math.MaxInt
	return v
}

// ApplyForgeTemper 在存档锁内、Admit 成功后调用。所有手法都在控火和日常结算前检查同一组库存。
func (sv *Save) ApplyForgeTemper(a ForgeTemperAction, userID int, now int64, day string) error {
	if userID <= 0 || !a.Valid() {
		return ErrAction
	}
	h := sv.Hero
	if h == nil || sv.Sect == nil {
		return ErrUnavailable
	}
	v := sv.ForgeTemperView(userID, now)
	if v == nil || v.Day != a.ExpectedDay || h.Day > day || sv.dailyAheadOf(day) {
		return ErrStaleState
	}
	s := h.ForgeTemper
	if s != nil && s.Day == v.Day && slices.Contains(s.RequestIDs, a.RequestID) {
		return ErrRequestReused
	}
	if v.Done {
		return ErrStaleState
	}
	if v.Full {
		return ErrItemLimit
	}
	if h.Battle != nil {
		return ErrUnavailable
	}
	receipt := sv.Receipt(a.RequestID)
	if receipt == nil || receipt.At != now || receipt.Sum == "" || receipt.ForgeTemper != nil {
		return ErrAction
	}
	events, err := sv.HeroApply(HeroAction{Type: "sync"}, now, day, 0)
	if err != nil {
		return err
	}
	if s == nil || s.Day != v.Day {
		s = &ForgeTemperState{ForgeTemperResult: v.ForgeTemperResult, Seed: forgeTemperSeed(userID, v.Day)}
		h.ForgeTemper = s
	}
	target := forgeTemperTarget(s.Seed)
	s.RequestIDs = append(s.RequestIDs, a.RequestID)
	s.Steps = append(s.Steps, a.Action)
	s.ForgeHeat = s.ForgeHeat.apply(forgeTechniques[a.Action])
	s.Hint = s.ForgeHeat.hint(target)
	if len(s.Steps) == forgeTemperLimit {
		grade, want := s.ForgeHeat.finish(target)
		actual := want
		actual.Gain = want.Gain.cappedByStock(sv.Sect.Res)
		actual.Essence = stockGain(h.Essence, want.Essence)
		actual.Capped = actual != want
		s.Done, s.Target, s.Grade, s.Reward = true, target, grade, &actual
		if s.earnsSeal() {
			s.Solves += stockGain(s.Solves, 1)
		}
		events = append(events, sv.Sect.gain(actual.Gain)...)
		if actual.Essence > 0 {
			h.Essence += actual.Essence
			events = append(events, Ev{K: "hero_essence", N: actual.Essence})
		}
	}
	result := s.snapshot()
	receipt.ForgeTemper = &result
	receipt.ForgeTemperEvents = append(events, Ev{K: "hero_forge_trial", N: len(s.Steps), S: s.Hint})
	return nil
}

// ForgeTemperReceipt 在 Admit 匹配摘要后读取。历史步骤只回放当时的反馈和实收。
func (sv *Save) ForgeTemperReceipt(a ForgeTemperAction, now int64) *Receipt {
	if sv == nil || !a.Valid() {
		return nil
	}
	r := sv.Receipt(a.RequestID)
	if r == nil {
		r = sv.archivedReceipt(a.RequestID)
	}
	if r == nil || r.At > now || time.Unix(r.At, 0).UTC().Format(time.DateOnly) != a.ExpectedDay ||
		sv.Hero == nil || sv.Hero.ForgeTemper == nil || sv.Sect == nil || sv.Sect.Created > now || sv.ActivityClockAhead(now) {
		return nil
	}
	s, result := sv.Hero.ForgeTemper, r.ForgeTemper
	if s.Day < a.ExpectedDay || s.Day > time.Unix(now, 0).UTC().Format(time.DateOnly) ||
		!sv.validForgeTemperProgress(s.Day, now) {
		return nil
	}
	target := 0
	if s.Day == a.ExpectedDay {
		target = forgeTemperTarget(s.Seed)
	}
	if !result.valid(a.ExpectedDay, target) {
		return nil
	}
	n := len(result.Steps)
	if result.Steps[n-1] != a.Action {
		return nil
	}
	if s.Day == a.ExpectedDay && (n > len(s.Steps) || s.RequestIDs[n-1] != a.RequestID ||
		!slices.Equal(s.Steps[:n], result.Steps) || (result.Done && *s.Reward != *result.Reward)) {
		return nil
	}
	if !result.validEvents(r.ForgeTemperEvents, sv.Hero.NextBeast) {
		return nil
	}
	return r
}
