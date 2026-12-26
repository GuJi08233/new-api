package wendao

import (
	"math"
	"slices"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// 独立按四门的联动关系枚举逆像，不读取引擎的镇印矩阵或出题种子。
func wardSolutions(t *testing.T) map[[4]int][]int {
	t.Helper()
	answers := make(map[[4]int][]int)
	for code := range 256 {
		a, b, c, d := code%4, code/4%4, code/16%4, code/64
		initial := [4]int{(8 - a - d) % 4, (12 - a - b - d) % 4, (8 - b - c) % 4, (8 - c - d) % 4}
		moves := []int{}
		for seal, n := range []int{a, b, c, d} {
			for range n {
				moves = append(moves, seal)
			}
		}
		require.NotContains(t, answers, initial)
		answers[initial] = moves
	}
	return answers
}

func TestTribulationWardAllBoards(t *testing.T) {
	answers := wardSolutions(t)
	require.Len(t, answers, 256)
	counts := map[int]int{}
	for initial, moves := range answers {
		par := len(moves)
		require.Equal(t, par, wardPar(initial), initial)
		require.Equal(t, [4]int{}, replayWard(initial, moves))
		if par < 3 || par > 6 {
			continue
		}
		counts[par]++
		for extra := 0; extra+par <= 16; extra++ {
			attempt := append(slices.Clone(moves), make([]int, extra)...)
			result := wardResult(initial, par, attempt)
			require.Equal(t, extra%4 == 0, result.Final == [4]int{})
			tier := "steady"
			if extra == 0 {
				tier = "supreme"
			} else if extra == 4 {
				tier = "refined"
			}
			require.Equal(t, tier, result.Tier)
		}
	}
	assert.Equal(t, map[int]int{3: 20, 4: 31, 5: 40, 6: 44}, counts)
}

func TestTribulationWardThousandDays(t *testing.T) {
	old := common.CryptoSecret
	t.Cleanup(func() { common.CryptoSecret = old })
	common.CryptoSecret = "four-gates"
	t.Setenv("WENDAO_TRIBULATION_WARD_PREVIOUS_KEYS", "")
	answers := wardSolutions(t)
	seen := map[[4]int]bool{}
	saves := []*Save{relicFixture(t), relicFixture(t), relicFixture(t)}
	for i := range 1000 {
		now := relicNow + int64(i)*86400
		day := time.Unix(now, 0).UTC().Format(time.DateOnly)
		initial, par := activeWardKey().board(42, day)
		moves := answers[initial]
		require.Equal(t, len(moves), par)
		require.GreaterOrEqual(t, par, 3)
		require.LessOrEqual(t, par, 6)
		seen[initial] = true
		for j, tc := range []struct {
			moves  []int
			tier   string
			reward TribulationWardReward
		}{
			{moves, "supreme", TribulationWardReward{36, 18, 30}},
			{append(slices.Clone(moves), 2, 2, 2, 2), "refined", TribulationWardReward{24, 12, 20}},
			{[]int{}, "steady", TribulationWardReward{12, 6, 10}},
		} {
			s := saves[j]
			s.Hero.Last = now
			start := s.TribulationWardViewForDay(42, now, day)
			require.NotNil(t, start, day)
			require.False(t, start.Done)
			require.Equal(t, initial, start.Initial)
			require.Equal(t, par, start.Par)
			require.Equal(t, i, start.Solves)
			tc.reward.Exp = min(tc.reward.Exp, s.Hero.expCapacity())
			a := TribulationWardAction{RequestID: day, ExpectedDay: day, Moves: tc.moves}
			got, events, err := s.ApplyTribulationWard(a, 42, now, day)
			require.NoError(t, err, day)
			require.True(t, got.Done)
			require.Equal(t, tc.tier, got.Tier)
			require.Equal(t, tc.reward, got.Reward)
			require.Equal(t, len(tc.moves), got.Steps)
			require.Equal(t, i+1, got.Solves)
			require.Equal(t, [3]ArrayMilestone{{1, true}, {5, i >= 4}, {15, i >= 14}}, got.Milestones)
			require.Equal(t, Cost{Stone: (i + 1) * tc.reward.Stone, Ore: (i + 1) * tc.reward.Ore}, s.Sect.Res)
			require.Contains(t, events, Ev{K: "res", S: "ore", N: tc.reward.Ore})
			require.Equal(t, got, s.TribulationWardViewForDay(42, now+86399, day))
			require.LessOrEqual(t, len(s.TribulationWardArchive), 1)
		}
	}
	assert.Len(t, seen, 135)
}

func TestTribulationWardKeyRotationAndArchive(t *testing.T) {
	old, session := common.CryptoSecret, common.SessionSecret
	t.Cleanup(func() { common.CryptoSecret, common.SessionSecret = old, session })
	common.CryptoSecret, common.SessionSecret = "", "ward-first"
	t.Setenv("WENDAO_TRIBULATION_WARD_PREVIOUS_KEYS", "")
	s := relicFixture(t)
	raw, err := s.Encode()
	require.NoError(t, err)
	require.Contains(t, raw, `"schema":23`)
	require.NotContains(t, raw, "tribulation_ward")
	s, err = ParseSave(raw)
	require.NoError(t, err)
	roundTrip, err := s.Encode()
	require.NoError(t, err)
	require.Equal(t, raw, roundTrip)
	a := TribulationWardAction{"ward-old", relicDay, []int{3}}
	oldView, ev, err := s.ApplyTribulationWard(a, 42, relicNow, relicDay)
	require.NoError(t, err)
	for i := range ReceiptKeep {
		require.NoError(t, s.Admit(strconv.Itoa(i), "other", relicNow))
	}
	require.Len(t, s.TribulationWardArchive, 1)
	common.CryptoSecret = "ward-second"
	for _, bad := range []string{"", `["wrong"]`, `["ward-first",17]`, `not-json`} {
		t.Setenv("WENDAO_TRIBULATION_WARD_PREVIOUS_KEYS", bad)
		assert.Nil(t, s.TribulationWardViewForDay(42, relicNow, relicDay))
	}
	t.Setenv("WENDAO_TRIBULATION_WARD_PREVIOUS_KEYS", `["other","ward-first"]`)
	assert.Equal(t, oldView, s.TribulationWardViewForDay(42, relicNow, relicDay))
	assert.Nil(t, s.TribulationWardViewForDay(43, relicNow, relicDay))
	const day2 = "2024-01-02"
	now := relicNow + 86400 + 1
	require.ErrorIs(t, s.Admit(a.RequestID, "different", now), ErrRequestReused)
	start := s.TribulationWardViewForDay(42, now, day2)
	require.NotNil(t, start)
	assert.Equal(t, oldView, start.History)
	b := TribulationWardAction{"ward-new", day2, []int{}}
	second, _, err := s.ApplyTribulationWard(b, 42, now, day2)
	require.NoError(t, err)
	replay, events, err := s.ApplyTribulationWard(a, 42, now, day2)
	require.ErrorIs(t, err, ErrReplayed)
	assert.Equal(t, oldView, replay)
	assert.Equal(t, ev, events)
	b.RequestID = a.RequestID
	_, _, err = s.ApplyTribulationWard(b, 42, now, day2)
	require.ErrorIs(t, err, ErrRequestReused)
	saved := s.TribulationWardArchive
	s.TribulationWardArchive = nil
	assert.Nil(t, s.TribulationWardViewForDay(42, now, day2))
	s.TribulationWardArchive = saved
	t.Setenv("WENDAO_TRIBULATION_WARD_PREVIOUS_KEYS", "")
	assert.Nil(t, s.TribulationWardViewForDay(42, now, day2))
	require.NoError(t, s.Admit("refresh", "other", relicNow+2*86400))
	next := s.TribulationWardViewForDay(42, relicNow+2*86400, "2024-01-03")
	require.NotNil(t, next)
	assert.Equal(t, second, next.History)
	require.NoError(t, s.Admit("expire", "other", relicNow+3*86400))
	require.Empty(t, s.TribulationWardArchive)
	common.CryptoSecret = "ward-third"
	assert.Nil(t, s.TribulationWardViewForDay(42, relicNow+3*86400, "2024-01-04"))
	t.Setenv("WENDAO_TRIBULATION_WARD_PREVIOUS_KEYS", `["ward-second"]`)
	next = s.TribulationWardViewForDay(42, relicNow+3*86400, "2024-01-04")
	require.NotNil(t, next)
	assert.Equal(t, 2, next.Solves)
	assert.Nil(t, next.History)
}

func TestTribulationWardFullAndFractionalExp(t *testing.T) {
	s := relicFixture(t)
	s.Hero.Layer = MaxLayer
	s.Hero.Exp = ExpNeed(s.Hero.Realm, MaxLayer) - 0.25
	s.Receipts = []Receipt{{Id: "expired", At: 1}}
	a := TribulationWardAction{"preserved", relicDay, []int{}}
	start := s.TribulationWardViewForDay(42, relicNow, relicDay)
	require.NotNil(t, start)
	best := wardSolutions(t)[start.Initial]
	for _, cost := range []Cost{{Stone: math.MaxInt - 35}, {Ore: math.MaxInt - 17}} {
		s.Sect.Res = cost
		before, err := s.Encode()
		require.NoError(t, err)
		for _, moves := range [][]int{best, append(slices.Clone(best), 1, 1, 1, 1), {}} {
			a.Moves = moves
			view, events, err := s.ApplyTribulationWard(a, 42, relicNow, relicDay)
			require.ErrorIs(t, err, ErrItemLimit)
			assert.Nil(t, view)
			assert.Empty(t, events)
			after, err := s.Encode()
			require.NoError(t, err)
			assert.Equal(t, before, after)
		}
	}
	s.Sect.Res = Cost{Stone: math.MaxInt - 36, Ore: math.MaxInt - 18}
	a.Moves = best
	v, events, err := s.ApplyTribulationWard(a, 42, relicNow, relicDay)
	require.NoError(t, err)
	assert.Equal(t, Cost{Stone: math.MaxInt, Ore: math.MaxInt}, s.Sect.Res)
	assert.Equal(t, 0.25, v.Reward.Exp)
	assert.Contains(t, events, Ev{K: "hero_exp", Exp: 0.25})
	a.Moves[0] = (a.Moves[0] + 1) % 4
	events[0].N = -1
	v.Reward.Stone = 1
	_, _, err = s.ApplyTribulationWard(a, 42, relicNow, relicDay)
	require.ErrorIs(t, err, ErrRequestReused)
	assert.Equal(t, 36, s.TribulationWardViewForDay(42, relicNow, relicDay).Reward.Stone)
}

func TestTribulationWardSaveIntegrity(t *testing.T) {
	s := relicFixture(t)
	a := TribulationWardAction{"ward", relicDay, []int{0}}
	_, _, err := s.ApplyTribulationWard(a, 42, relicNow, relicDay)
	require.NoError(t, err)
	raw, err := s.Encode()
	require.NoError(t, err)
	_, err = ParseSave(raw)
	require.NoError(t, err)
	for _, pair := range [][2]string{
		{`"moves":[0]`, `"moves":[-0]`}, {`"moves":[0]`, `"moves":[null]`},
		{`"solves":1`, `"solves":1,"solves":1`}, {`"solves":1`, `"solves":99999999999999999999999`},
		{`"solves":1`, `"solves":1,"admin":true`}, {`"tribulation_ward":`, `"Tribulation_Ward":`},
		{`"reward":{`, `"reward":{"foreign":1,`}, {`"events":[{`, `"events":[{"unknown":false,`},
		{`"receipts":[`, `"receipts":[],"receipts":[`}, {`"head":`, `"head":null,"head":`},
	} {
		bad := strings.Replace(raw, pair[0], pair[1], 1)
		require.NotEqual(t, raw, bad)
		_, err := ParseSave(bad)
		assert.ErrorIs(t, err, ErrStaleState, pair)
	}
	for name, edit := range map[string]func(*Save){
		"progress":            func(s *Save) { s.TribulationWard.Solves++ },
		"moves":               func(s *Save) { s.Receipts[0].TribulationWard.Action.Moves[0] = 2 },
		"reward":              func(s *Save) { s.Receipts[0].TribulationWard.Reward.Exp = 1 },
		"events":              func(s *Save) { s.Receipts[0].TribulationWard.Events[0].N++ },
		"timestamp":           func(s *Save) { s.Receipts[0].At++ },
		"foreign archive":     func(s *Save) { s.BeastLureArchive = []Receipt{{Id: a.RequestID}} },
		"empty archive entry": func(s *Save) { s.TribulationWardArchive = []Receipt{{Id: "orphan"}} },
		"missing receipt":     func(s *Save) { s.Receipts = nil },
		"future":              func(s *Save) { s.Hero.Day = "2024-01-02" },
		"clock":               func(s *Save) { s.Sect.Last = relicNow + 1 },
	} {
		t.Run(name, func(t *testing.T) {
			bad, err := ParseSave(raw)
			require.NoError(t, err)
			edit(bad)
			assert.Nil(t, bad.TribulationWardViewForDay(42, relicNow, relicDay))
			_, _, err = bad.ApplyTribulationWard(a, 42, relicNow, relicDay)
			assert.ErrorIs(t, err, ErrStaleState)
		})
	}
}

func TestTribulationWardRotationBeforeSettlement(t *testing.T) {
	const env = "WENDAO_TRIBULATION_WARD_PREVIOUS_KEYS"
	old := common.CryptoSecret
	t.Cleanup(func() { common.CryptoSecret = old })
	common.CryptoSecret = "ward-original"
	t.Setenv(env, "")
	s := relicFixture(t)
	initial := s.TribulationWardViewForDay(42, relicNow, relicDay)
	require.NotNil(t, initial)
	a := TribulationWardAction{"after-rotation", relicDay, wardSolutions(t)[initial.Initial]}
	common.CryptoSecret = "ward-replacement"
	t.Setenv(env, `["ward-original"]`)
	require.Equal(t, initial, s.TribulationWardViewForDay(42, relicNow, relicDay))
	common.CryptoSecret = "ward-latest"
	t.Setenv(env, `["ward-replacement","ward-original"]`)
	require.Equal(t, initial, s.TribulationWardViewForDay(42, relicNow, relicDay))
	settled, events, err := s.ApplyTribulationWard(a, 42, relicNow, relicDay)
	require.NoError(t, err)
	require.Equal(t, "supreme", settled.Tier)
	require.Equal(t, initial.Initial, settled.Initial)
	raw, err := s.Encode()
	require.NoError(t, err)
	s, err = ParseSave(raw)
	require.NoError(t, err)
	// 新收据只依赖结算时的签名密钥。
	t.Setenv(env, "")
	require.Equal(t, settled, s.TribulationWardViewForDay(42, relicNow, relicDay))
	replay, got, err := s.ApplyTribulationWard(a, 42, relicNow+86400, "2024-01-02")
	require.ErrorIs(t, err, ErrReplayed)
	assert.Equal(t, settled, replay)
	assert.Equal(t, events, got)
}

func TestTribulationWardPreservesWeeklyAndTribulation(t *testing.T) {
	s := relicFixture(t)
	week, index := WeekOf(relicDay)
	s.Hero.Realm = 2
	s.Hero.Weekly = newWeekly(week, index, 0)
	s.Hero.Weekly.Cleared[0], s.Hero.Weekly.Weeks = true, 3
	s.Hero.Tribulation = &TribulationState{}
	s.Hero.Tribulation.Trials[0] = TribulationTrial{Step: 4, Seal: &TribulationReward{Stone: 50}}
	s.Hero.Tribulation.Trials[1] = TribulationTrial{Step: 8, Strike: 2, Warded: true, Temper: 2}
	a := TribulationWardAction{"sync", relicDay, []int{}}
	s.Hero.Weekly.Week = "2024-W02"
	before, err := s.Encode()
	require.NoError(t, err)
	_, _, err = s.ApplyTribulationWard(a, 42, relicNow, relicDay)
	require.ErrorIs(t, err, ErrStaleState)
	after, err := s.Encode()
	require.NoError(t, err)
	assert.Equal(t, before, after)
	s.Hero.Weekly.Week = week
	before, err = s.Encode()
	require.NoError(t, err)
	original, err := ParseSave(before)
	require.NoError(t, err)
	_, _, err = s.ApplyTribulationWard(a, 42, relicNow, relicDay)
	require.NoError(t, err)
	assert.Equal(t, original.Hero.Weekly, s.Hero.Weekly)
	assert.Equal(t, original.Hero.Tribulation, s.Hero.Tribulation)
}

func TestTribulationWardRejectsMalformedProgressAndOrphanReports(t *testing.T) {
	s := relicFixture(t)
	a := TribulationWardAction{"ward", relicDay, []int{0}}
	_, _, err := s.ApplyTribulationWard(a, 42, relicNow, relicDay)
	require.NoError(t, err)
	raw, err := s.Encode()
	require.NoError(t, err)
	for _, pair := range [][2]string{
		{`"moves":[0]`, `"moves":[1]`},
		{`"board":`, `"board":0,"board":`},
		{`"day":"2024-01-01","solves":1`, `"day":"2024-02-30","solves":1`},
		{`"head":"`, `"head":"broken`},
		{`"solves":1`, `"solves":2`},
		{`"mac":"`, `"mac":"invalid`},
		{`"stone":12,"ore":6,"exp":10`, `"stone":12,"ore":6,"exp":11`},
		{`"n":12`, `"n":1`},
	} {
		bad := strings.Replace(raw, pair[0], pair[1], 1)
		require.NotEqual(t, raw, bad)
		_, err = ParseSave(bad)
		assert.ErrorIs(t, err, ErrStaleState, pair)
	}
	s.TalismanSealArchive, s.Receipts = s.Receipts, nil
	raw, err = s.Encode()
	require.NoError(t, err)
	_, err = ParseSave(raw)
	assert.ErrorIs(t, err, ErrStaleState)
}

func TestTribulationWardLegacySignedReceipt(t *testing.T) {
	old := common.CryptoSecret
	t.Cleanup(func() { common.CryptoSecret = old })
	common.CryptoSecret = "ward-replacement"
	t.Setenv("WENDAO_TRIBULATION_WARD_PREVIOUS_KEYS", `["ward-original"]`)
	// 固定旧格式样本，不通过现有签名代码生成，避免两端同时改动掩盖兼容性问题。
	s := relicFixture(t)
	raw, err := s.Encode()
	require.NoError(t, err)
	raw = strings.TrimSuffix(raw, "}") + `,"tribulation_ward":{"day":"2024-01-01","solves":1,"head":"62bb18ceb1e4185cffd784c76c0ac86799ccd70d423ff4653a46b00ede74df1d","mac":"5de3a4cceb780acb9b69b0348f019ed08fd1af2abee0438c845978ac26b7c32e"},
		"receipts":[{"id":"legacy","sum":"8b9c8cda0d6ef64327654e2348ca1095","at":1704067200,
		"tribulation_ward":{"action":{"request_id":"legacy","expected_day":"2024-01-01","moves":[0,1,2]},"solves":1,
		"reward":{"stone":36,"ore":18,"exp":30},
		"events":[{"k":"res","s":"stone","n":36},{"k":"res","s":"ore","n":18},{"k":"hero_exp","n":30,"exp":30}],
		"mac":"62bb18ceb1e4185cffd784c76c0ac86799ccd70d423ff4653a46b00ede74df1d"}}]}`
	s, err = ParseSave(raw)
	require.NoError(t, err)
	a := TribulationWardAction{"legacy", relicDay, []int{0, 1, 2}}
	result, _, err := s.ApplyTribulationWard(a, 42, relicNow, relicDay)
	require.ErrorIs(t, err, ErrReplayed)
	require.NotNil(t, result)
	assert.Equal(t, [4]int{3, 2, 2, 3}, result.Initial)
	assert.Equal(t, "supreme", result.Tier)
	assert.Equal(t, TribulationWardReward{36, 18, 30}, result.Reward)
	assert.Equal(t, Cost{}, s.Sect.Res)
}

func TestTribulationWardIdleCultivationFillsCapacityFirst(t *testing.T) {
	s := relicFixture(t)
	s.Hero.Layer = MaxLayer
	s.Hero.Exp = ExpNeed(s.Hero.Realm, MaxLayer) - 0.25
	s.Hero.Last = relicNow - 3600
	a := TribulationWardAction{"after-idle", relicDay, []int{}}
	result, events, err := s.ApplyTribulationWard(a, 42, relicNow, relicDay)
	require.NoError(t, err)
	assert.True(t, s.Hero.Bottleneck())
	assert.Zero(t, result.Reward.Exp)
	assert.Equal(t, []Ev{{K: "hero_bottleneck"}, {K: "res", S: "stone", N: 12}, {K: "res", S: "ore", N: 6}}, events)
	raw, err := s.Encode()
	require.NoError(t, err)
	s, err = ParseSave(raw)
	require.NoError(t, err)
	assert.Equal(t, result, s.TribulationWardViewForDay(42, relicNow, relicDay))
}
