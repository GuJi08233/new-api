package wendao

import (
	"math"
	"strconv"
	"strings"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const (
	temperStart = int64(1704067200)
	temperDay   = "2024-01-01"
)

func temperSave(t *testing.T) *Save {
	t.Helper()
	secret := common.CryptoSecret
	common.CryptoSecret = "temper-test"
	t.Cleanup(func() { common.CryptoSecret = secret })
	sv, err := ParseSave(`{"schema":23,"sect":{"version":1},"hero":{"class":"warrior","layer":1,"last":1704067200}}`)
	require.NoError(t, err)
	return sv
}

func temperStep(t *testing.T, sv *Save, id, action string) *Receipt {
	t.Helper()
	a := ForgeTemperAction{Action: action, ExpectedDay: temperDay, RequestID: id}
	require.NoError(t, sv.Admit(id, action, temperStart))
	require.NoError(t, sv.ApplyForgeTemper(a, 1, temperStart, temperDay))
	r := sv.ForgeTemperReceipt(a, temperStart)
	require.NotNil(t, r)
	return r
}

func TestForgeTemperSchema23AndFeedback(t *testing.T) {
	sv := temperSave(t)
	before, err := sv.Encode()
	require.NoError(t, err)
	assert.NotContains(t, before, "forge_temper")
	v := sv.ForgeTemperView(1, temperStart)
	require.NotNil(t, v)
	assert.Equal(t, temperDay, v.Day)
	assert.Equal(t, ForgeHeat{50, 30, 40}, v.ForgeHeat)
	assert.Equal(t, "cold", v.Hint)
	assert.Empty(t, v.Steps)
	assert.Equal(t, v, sv.ForgeTemperView(1, temperStart+86399))
	after, err := sv.Encode()
	require.NoError(t, err)
	assert.Equal(t, before, after)
	assert.Nil(t, sv.ForgeTemperView(0, temperStart))

	first := temperStep(t, sv, "one", "gentle")
	assert.Equal(t, ForgeHeat{56, 28, 56}, first.ForgeTemper.ForgeHeat)
	assert.Equal(t, "cold", first.ForgeTemper.Hint)
	raw, err := sv.Encode()
	require.NoError(t, err)
	common.CryptoSecret = "rotated"
	sv, err = ParseSave(raw)
	require.NoError(t, err)
	assert.Equal(t, 23, sv.Schema)
	second := temperStep(t, sv, "two", "gentle")
	assert.Equal(t, ForgeHeat{62, 26, 72}, second.ForgeTemper.ForgeHeat)
	assert.Equal(t, "warm", second.ForgeTemper.Hint)
	assert.Zero(t, sv.Hero.Essence)
	assert.Equal(t, Cost{}, sv.Sect.Res)
	last := temperStep(t, sv, "three", "gentle")
	assert.Equal(t, 68, last.ForgeTemper.Target)
	assert.Equal(t, "sweet", last.ForgeTemper.Hint)
	assert.Equal(t, []string{"gentle", "gentle", "gentle"}, last.ForgeTemper.Steps)
	for _, result := range []*ForgeTemperResult{&v.ForgeTemperResult, first.ForgeTemper, second.ForgeTemper} {
		b, err := common.Marshal(result)
		require.NoError(t, err)
		for _, field := range []string{"target", "grade", "reward", "seed", "request", "score", "distance"} {
			assert.NotContains(t, string(b), field)
		}
	}
	raw, err = sv.Encode()
	require.NoError(t, err)
	sv, err = ParseSave(raw)
	require.NoError(t, err)
	end := sv.ForgeTemperView(1, temperStart)
	require.NotNil(t, end)
	assert.Equal(t, *last.ForgeTemper, end.ForgeTemperResult)
	assert.Equal(t, 1, end.Solves)
	assert.Equal(t, [4]ArrayMilestone{{1, true}, {3, false}, {10, false}, {25, false}}, end.Milestones)
	tomorrow := sv.ForgeTemperView(1, temperStart+86400)
	require.NotNil(t, tomorrow)
	assert.Equal(t, "2024-01-02", tomorrow.Day)
	assert.Equal(t, end.Milestones, tomorrow.Milestones)
	assert.Empty(t, tomorrow.Steps)
	assert.Zero(t, tomorrow.Target)
	assert.Nil(t, tomorrow.Reward)
}

func TestForgeTemperFourGrades(t *testing.T) {
	for _, tc := range []struct {
		steps                       [3]string
		grade, hint                 string
		heat                        ForgeHeat
		stone, ore, essence, solves int
	}{
		{[3]string{"fierce", "fierce", "fierce"}, "iron", "scorch", ForgeHeat{100, 6, 58}, 20, 6, 2, 0},
		{[3]string{"steady", "steady", "steady"}, "steel", "cold", ForgeHeat{53, 0, 52}, 32, 10, 4, 0},
		{[3]string{"gentle", "fierce", "quench"}, "spirit", "warm", ForgeHeat{60, 13, 70}, 48, 16, 6, 1},
		{[3]string{"gentle", "gentle", "gentle"}, "masterwork", "sweet", ForgeHeat{68, 24, 88}, 68, 24, 9, 1},
	} {
		t.Run(tc.grade, func(t *testing.T) {
			sv := temperSave(t)
			for i, step := range tc.steps {
				temperStep(t, sv, strconv.Itoa(i), step)
			}
			v := sv.ForgeTemperView(1, temperStart)
			require.NotNil(t, v)
			require.True(t, v.Done)
			assert.Equal(t, tc.grade, v.Grade)
			assert.Equal(t, tc.hint, v.Hint)
			assert.Equal(t, tc.heat, v.ForgeHeat)
			assert.Equal(t, tc.solves, v.Solves)
			assert.Equal(t, Cost{Stone: tc.stone, Ore: tc.ore}, sv.Sect.Res)
			assert.Equal(t, tc.essence, sv.Hero.Essence)
			assert.Equal(t, &ForgeTemperReward{Gain: sv.Sect.Res, Essence: tc.essence}, v.Reward)
		})
	}
}

func TestForgeTemperStockAndPermanentSeals(t *testing.T) {
	sv := temperSave(t)
	first := temperStep(t, sv, "a", "gentle")
	sv.Hero.ForgeTemper.Solves = 24
	first.ForgeTemper.Solves = 24
	temperStep(t, sv, "b", "gentle")
	sv.Sect.Res = Cost{Stone: math.MaxInt, Ore: math.MaxInt - 2}
	sv.Hero.Essence = math.MaxInt - 1
	r := temperStep(t, sv, "c", "gentle")
	assert.Equal(t, &ForgeTemperReward{Gain: Cost{Ore: 2}, Essence: 1, Capped: true}, r.ForgeTemper.Reward)
	assert.Equal(t, []Ev{{K: "res", S: "ore", N: 2}, {K: "hero_essence", N: 1}, {K: "hero_forge_trial", N: 3, S: "sweet"}}, r.ForgeTemperEvents)
	assert.Equal(t, math.MaxInt, sv.Hero.Essence)
	assert.Equal(t, math.MaxInt, sv.Sect.Res.Ore)
	v := sv.ForgeTemperView(1, temperStart+86400)
	require.NotNil(t, v)
	assert.True(t, v.Full)
	assert.Equal(t, 25, v.Solves)
	assert.Equal(t, [4]ArrayMilestone{{1, true}, {3, true}, {10, true}, {25, true}}, v.Milestones)
	early := sv.ForgeTemperReceipt(ForgeTemperAction{Action: "gentle", ExpectedDay: temperDay, RequestID: "a"}, temperStart)
	require.NotNil(t, early)
	assert.Equal(t, 24, early.ForgeTemper.Solves)
	assert.False(t, early.ForgeTemper.View().Milestones[3].Lit)
	assert.True(t, r.ForgeTemper.View().Milestones[3].Lit)
}

func TestForgeTemperDamagedSaveDoesNotRevealOrRestart(t *testing.T) {
	sv := temperSave(t)
	temperStep(t, sv, "first", "quench")
	temperStep(t, sv, "second", "steady")
	raw, err := sv.Encode()
	require.NoError(t, err)
	for name, breakSave := range map[string]func(*Hero){
		"missing": func(h *Hero) { h.ForgeTemper = nil },
		"seed":    func(h *Hero) { h.ForgeTemper.Seed = 0 },
		"day":     func(h *Hero) { h.ForgeTemper.Day = "" },
		"future":  func(h *Hero) { h.ForgeTemper.Day = "2024-01-02" },
		"heat":    func(h *Hero) { h.ForgeTemper.Temperature = 999 },
		"move":    func(h *Hero) { h.ForgeTemper.Steps[0] = "flare" },
		"empty":   func(h *Hero) { h.ForgeTemper.Steps = nil; h.ForgeTemper.RequestIDs = nil },
		"steps":   func(h *Hero) { h.ForgeTemper.Steps = []string{"quench", "steady", "steady", "steady"} },
		"id":      func(h *Hero) { h.ForgeTemper.RequestIDs[0] = "second" },
		"hint":    func(h *Hero) { h.ForgeTemper.Hint = "68" },
		"done":    func(h *Hero) { h.ForgeTemper.Done = true; h.ForgeTemper.Target = 68 },
		"reward":  func(h *Hero) { h.ForgeTemper.Reward = &ForgeTemperReward{Essence: 68} },
	} {
		t.Run(name, func(t *testing.T) {
			s, err := ParseSave(raw)
			require.NoError(t, err)
			breakSave(s.Hero)
			broken, err := s.Encode()
			require.NoError(t, err)
			s, err = ParseSave(broken)
			require.NoError(t, err)
			assert.Nil(t, s.ForgeTemperView(1, temperStart))
			assert.Nil(t, s.ForgeTemperReceipt(ForgeTemperAction{Action: "quench", RequestID: "first", ExpectedDay: temperDay}, temperStart))
			a := ForgeTemperAction{Action: "gentle", RequestID: "bad", ExpectedDay: temperDay}
			require.NoError(t, s.Admit("bad", "gentle", temperStart))
			assert.ErrorIs(t, s.ApplyForgeTemper(a, 1, temperStart, temperDay), ErrStaleState)
			assert.Zero(t, s.Hero.Essence)
			assert.Equal(t, Cost{}, s.Sect.Res)
		})
	}
	_, err = ParseSave(`{"schema":23,"hero":{"forge_temper":{"seed":18446744073709551616}}}`)
	require.ErrorIs(t, err, ErrStaleState)
}

func TestForgeTemperSettlementRequiresMatchingReceipt(t *testing.T) {
	sv := temperSave(t)
	for _, id := range []string{"one", "two", "three"} {
		temperStep(t, sv, id, "steady")
	}
	raw, err := sv.Encode()
	require.NoError(t, err)
	// 三次稳炉后杂质恰为零。存档丢失此字段也不能当作合法终局。
	for _, field := range []string{`"impurity":0,`, `"solves":0,`, `"done":true,`} {
		broken := strings.Replace(raw, field, "", 1)
		require.NotEqual(t, raw, broken)
		s, err := ParseSave(broken)
		require.NoError(t, err)
		assert.Nil(t, s.ForgeTemperView(1, temperStart), field)
		assert.Nil(t, s.ForgeTemperReceipt(ForgeTemperAction{Action: "steady", ExpectedDay: temperDay, RequestID: "three"}, temperStart), field)
	}
	// 即使伪造的第三步炉况、靶温和品阶完全自洽，也没有对应的发奖收据。
	sv.Receipts = sv.Receipts[:2]
	assert.Nil(t, sv.ForgeTemperView(1, temperStart))
	a := ForgeTemperAction{Action: "steady", ExpectedDay: temperDay, RequestID: "retry"}
	require.NoError(t, sv.Admit(a.RequestID, "retry", temperStart))
	require.ErrorIs(t, sv.ApplyForgeTemper(a, 1, temperStart, temperDay), ErrStaleState)
}

func TestForgeTemperRejectsCorruptStockBeforeAnyMove(t *testing.T) {
	sv := temperSave(t)
	temperStep(t, sv, "one", "gentle")
	temperStep(t, sv, "two", "gentle")
	a := ForgeTemperAction{Action: "gentle", ExpectedDay: temperDay, RequestID: "three"}
	require.NoError(t, sv.Admit(a.RequestID, "three", temperStart))
	for _, stock := range []*int{&sv.Sect.Res.Stone, &sv.Sect.Res.Ore, &sv.Sect.Res.Herb, &sv.Sect.Res.Rep, &sv.Hero.Essence} {
		*stock = -1
		require.ErrorIs(t, sv.ApplyForgeTemper(a, 1, temperStart, temperDay), ErrStaleState)
		assert.Equal(t, -1, *stock)
		assert.Len(t, sv.Hero.ForgeTemper.Steps, 2)
		*stock = 0
	}
}

func TestForgeTemperRejectTamperedReceipt(t *testing.T) {
	sv := temperSave(t)
	r := temperStep(t, sv, "a", "gentle")
	a := ForgeTemperAction{Action: "gentle", RequestID: "a", ExpectedDay: temperDay}
	r.ForgeTemper.Target = 68
	assert.Nil(t, sv.ForgeTemperReceipt(a, temperStart))
	r.ForgeTemper.Target = 0
	r.ForgeTemperEvents = append([]Ev{{K: "res", S: "stone", N: 68}}, r.ForgeTemperEvents...)
	assert.Nil(t, sv.ForgeTemperReceipt(a, temperStart))
	r.ForgeTemperEvents[0] = Ev{K: "hero_beast_hatch", S: BeastKinds[0], N: 68}
	assert.Nil(t, sv.ForgeTemperReceipt(a, temperStart))
	assert.NotNil(t, sv.ForgeTemperView(1, temperStart))
}

func TestForgeTemperReceiptAfterTTLRetainsOriginalSettlement(t *testing.T) {
	sv := temperSave(t)
	temperStep(t, sv, "a", "gentle")
	temperStep(t, sv, "b", "gentle")
	sv.Hero.Exp = ExpNeed(sv.Hero.Realm, sv.Hero.Layer) - 0.01
	sv.Hero.Last = temperStart - 3600
	sv.Hero.NextBeast = 1
	sv.Hero.Beasts = []*Beast{{Id: 1, Kind: BeastKinds[0], Hatch: temperStart, Aptitude: 1}}
	win := temperStep(t, sv, "c", "gentle")
	require.Len(t, win.ForgeTemperEvents, 6)
	assert.Equal(t, "hero_layer", win.ForgeTemperEvents[0].K)
	assert.Equal(t, Ev{K: "hero_beast_hatch", S: BeastKinds[0], N: 1}, win.ForgeTemperEvents[1])
	raw, err := sv.Encode()
	require.NoError(t, err)
	sv, err = ParseSave(raw)
	require.NoError(t, err)
	later := temperStart + 47*3600
	require.ErrorIs(t, sv.Admit("c", "gentle", later), ErrReplayed)
	require.Nil(t, sv.Receipt("c"))
	a := ForgeTemperAction{Action: "gentle", RequestID: "c", ExpectedDay: temperDay}
	replay := sv.ForgeTemperReceipt(a, later)
	require.NotNil(t, replay)
	assert.Equal(t, win.ForgeTemper.View(), replay.ForgeTemper.View())
	assert.Equal(t, win.ForgeTemperEvents, replay.ForgeTemperEvents)
	today := sv.ForgeTemperView(1, later)
	require.NotNil(t, today)
	assert.Empty(t, today.Steps)
	assert.Zero(t, today.Target)
	assert.True(t, today.Milestones[0].Lit)
	require.NoError(t, sv.Admit("c", "new", temperStart+48*3600))
	assert.Nil(t, sv.ForgeTemperReceipt(a, temperStart+48*3600))
}

func TestForgeTemperPartialRewardRequiresExplicitZeroAmounts(t *testing.T) {
	for _, tc := range []struct {
		field   string
		stock   Cost
		essence int
	}{
		{`"gain":{},`, Cost{Stone: math.MaxInt, Ore: math.MaxInt}, 0},
		{`"essence":0,`, Cost{}, math.MaxInt},
	} {
		sv := temperSave(t)
		sv.Sect.Res, sv.Hero.Essence = tc.stock, tc.essence
		for _, id := range []string{"a", "b", "c"} {
			temperStep(t, sv, id, "gentle")
		}
		raw, err := sv.Encode()
		require.NoError(t, err)
		// 只删掉主角终局里的实收字段，保留回执以检验两条读取路径。
		broken := strings.Replace(raw, tc.field, "", 1)
		require.NotEqual(t, raw, broken)
		sv, err = ParseSave(broken)
		require.NoError(t, err)
		assert.Nil(t, sv.ForgeTemperView(1, temperStart))
		assert.Nil(t, sv.ForgeTemperReceipt(ForgeTemperAction{Action: "gentle", RequestID: "c", ExpectedDay: temperDay}, temperStart))
	}
}

// 枚举三个决策点的所有公开反馈。无论选择哪种手法，终局前都不能定位到唯一靶温。
func TestForgeTemperCluesAndReachableMasterwork(t *testing.T) {
	for heat, hint := range map[int]string{47: "cold", 48: "warm", 56: "sweet", 65: "hot", 73: "scorch"} {
		assert.Equal(t, hint, (ForgeHeat{Temperature: heat}).hint(60))
	}
	moves := []ForgeHeat{{50, 30, 40}}
	var beforeFinish []ForgeHeat
	for range 3 {
		beforeFinish = append(beforeFinish, moves...)
		var next []ForgeHeat
		for _, heat := range moves {
			for _, move := range forgeTechniques {
				next = append(next, heat.apply(move))
			}
		}
		moves = next
	}
	// 即使能看到所有可达的中间炉况，合并所有线索也至少剩下三个候选靶温。
	counts := map[string]int{}
	for target := 35; target <= 85; target++ {
		var clues string
		for _, heat := range beforeFinish {
			clues += heat.hint(target) + "/"
		}
		counts[clues]++
		reachable := false
		for _, heat := range moves {
			if grade, _ := heat.finish(target); grade == "masterwork" {
				reachable = true
				break
			}
		}
		assert.True(t, reachable, "unreachable target %d", target)
	}
	for clues, count := range counts {
		assert.GreaterOrEqual(t, count, 3, "clues: %s", clues)
	}
}
