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

// 独立按五进制枚举，逐对比较位置和交集，不借用出题器或反馈算法。
func TestBeastLureAllRecipes(t *testing.T) {
	var recipes [][4]int
	for n := range 625 {
		p := [4]int{n / 125, n / 25 % 5, n / 5 % 5, n % 5}
		sorted := p
		slices.Sort(sorted[:])
		if len(slices.Compact(sorted[:])) == 4 {
			recipes = append(recipes, p)
		}
	}
	require.Len(t, recipes, 120)
	for _, secret := range recipes {
		count := map[string]int{}
		for _, recipe := range recipes {
			exact, misplaced := 0, 0
			for i, v := range recipe {
				for j, s := range secret {
					if s == v {
						if i == j {
							exact++
						} else {
							misplaced++
						}
					}
				}
			}
			p := BeastLureRecipe(recipe[:]).feedback(secret)
			require.Equal(t, BeastLureProbe{recipe[:], exact, misplaced, exact == 4}, p)
			tier, _ := p.payout()
			// 任意两组至少共享三味，所以一味全契时必有至少两味位偏。
			want := [...]string{"steady", "refined", "refined", "refined", "supreme"}
			require.Equal(t, want[exact], tier)
			count[tier]++
		}
		assert.Equal(t, map[string]int{"steady": 53, "refined": 66, "supreme": 1}, count)
	}
}

func TestBeastLureThousandDays(t *testing.T) {
	old := common.CryptoSecret
	t.Cleanup(func() { common.CryptoSecret = old })
	t.Setenv("WENDAO_BEAST_LURE_PREVIOUS_KEYS", "")
	common.CryptoSecret = "lure-thousand-days"
	saves := []*Save{relicFixture(t), relicFixture(t), relicFixture(t)}
	oldData, err := saves[0].Encode()
	require.NoError(t, err)
	require.Contains(t, oldData, `"schema":23`)
	require.NotContains(t, oldData, "beast_lure")
	saves[0], err = ParseSave(oldData)
	require.NoError(t, err)
	roundTrip, err := saves[0].Encode()
	require.NoError(t, err)
	require.Equal(t, oldData, roundTrip)
	seen := map[[4]int]bool{}
	for i := range 1000 {
		now := relicNow + int64(i)*86400
		day := time.Unix(now, 0).UTC().Format(time.DateOnly)
		secret := dailyBeastLure(42, day)
		require.Equal(t, secret, dailyBeastLure(42, day))
		seen[secret] = true
		for j, tc := range []struct {
			recipe BeastLureRecipe
			tier   string
			reward BeastLureReward
		}{
			{secret[:], "supreme", BeastLureReward{36, 18, 30}},
			{BeastLureRecipe{secret[1], secret[0], secret[2], secret[3]}, "refined", BeastLureReward{24, 12, 20}},
			{BeastLureRecipe{secret[1], secret[2], secret[3], secret[0]}, "steady", BeastLureReward{12, 6, 10}},
		} {
			s := saves[j]
			s.Hero.Last = now
			tc.reward.Exp = min(tc.reward.Exp, s.Hero.expCapacity())
			v := s.BeastLureViewForDay(42, now, day)
			require.NotNil(t, v, day)
			require.False(t, v.Done)
			require.Empty(t, v.Probes)
			require.Equal(t, day, v.Day)
			require.Equal(t, i, v.Solves)
			a := BeastLureAction{RequestID: day, ExpectedDay: day, Recipe: tc.recipe}
			got, events, err := s.ApplyBeastLure(a, true, 42, now, day)
			require.NoError(t, err, day)
			require.True(t, got.Done)
			require.Equal(t, tc.tier, got.Tier)
			require.Equal(t, tc.reward, *got.Reward)
			require.Equal(t, i+1, got.Solves)
			require.Equal(t, [3]ArrayMilestone{{1, true}, {5, i >= 4}, {15, i >= 14}}, got.Milestones)
			require.Equal(t, Cost{Stone: (i + 1) * tc.reward.Stone, Herb: (i + 1) * tc.reward.Herb}, s.Sect.Res)
			require.Contains(t, events, Ev{K: "res", S: "stone", N: tc.reward.Stone})
			require.Equal(t, got, s.BeastLureViewForDay(42, now+86399, day))
			require.LessOrEqual(t, len(s.BeastLureArchive), 1)
		}
	}
	assert.Len(t, seen, 120)
	require.NotEqual(t, dailyBeastLure(42, relicDay), dailyBeastLure(43, relicDay))
	now := relicNow + 1000*86400
	day := time.Unix(now, 0).UTC().Format(time.DateOnly)
	require.NotNil(t, saves[0].BeastLureViewForDay(42, now, day))
	common.CryptoSecret = "second-test-key"
	assert.Nil(t, saves[0].BeastLureViewForDay(42, now, day))
}

func TestBeastLureKeyRotation(t *testing.T) {
	old := common.CryptoSecret
	t.Cleanup(func() { common.CryptoSecret = old })
	common.CryptoSecret = "lure-v1"
	t.Setenv("WENDAO_BEAST_LURE_PREVIOUS_KEYS", "")
	s := relicFixture(t)
	first := dailyBeastLure(7, relicDay)
	probe := BeastLureAction{"probe", relicDay, first[:]}
	clue, _, err := s.ApplyBeastLure(probe, false, 7, relicNow, relicDay)
	require.NoError(t, err)
	require.True(t, clue.Probes[0].Matched)
	raw, err := s.Encode()
	require.NoError(t, err)
	require.NotContains(t, raw, "lure-v1")

	// 重启后从持久化配置找旧签名，已有试投的当天不能改题。
	common.CryptoSecret = "lure-v2"
	require.NotEqual(t, first, dailyBeastLure(7, relicDay))
	s, err = ParseSave(raw)
	require.NoError(t, err)
	for _, keys := range []string{"", `["wrong"]`, `["lure-v1",`} {
		t.Setenv("WENDAO_BEAST_LURE_PREVIOUS_KEYS", keys)
		assert.Nil(t, s.BeastLureViewForDay(7, relicNow, relicDay))
	}
	t.Setenv("WENDAO_BEAST_LURE_PREVIOUS_KEYS", `["lure-v1"]`)
	require.Equal(t, clue, s.BeastLureViewForDay(7, relicNow, relicDay))
	require.Equal(t, &clue.BeastLureMarks, s.BeastLureMarks(7, relicNow))
	final := BeastLureAction{"seal", relicDay, first[:]}
	done, gains, err := s.ApplyBeastLure(final, true, 7, relicNow, relicDay)
	require.NoError(t, err)
	require.Equal(t, "supreme", done.Tier)
	require.Equal(t, done, s.BeastLureViewForDay(7, relicNow, relicDay))
	for i := range ReceiptKeep {
		require.NoError(t, s.Admit("other"+strconv.Itoa(i), "other", relicNow))
	}
	require.Len(t, s.BeastLureArchive, 2)
	raw, err = s.Encode()
	require.NoError(t, err)
	common.CryptoSecret = "lure-v3"
	t.Setenv("WENDAO_BEAST_LURE_PREVIOUS_KEYS", `["lure-v2","lure-v1"]`)
	s, err = ParseSave(raw)
	require.NoError(t, err)
	today, now := "2024-01-02", relicNow+86400
	second := dailyBeastLure(7, today)
	current := BeastLureAction{"today", today, second[:]}
	view, _, err := s.ApplyBeastLure(current, true, 7, now, today)
	require.NoError(t, err)
	require.Equal(t, "supreme", view.Tier)
	require.Equal(t, 2, view.Solves)
	before, err := s.Encode()
	require.NoError(t, err)
	for _, tc := range []struct {
		action BeastLureAction
		view   *BeastLureView
		events []Ev
	}{{probe, clue, nil}, {final, done, gains}} {
		v, ev, err := s.ApplyBeastLure(tc.action, tc.view.Done, 7, now, today)
		require.ErrorIs(t, err, ErrReplayed)
		assert.Equal(t, tc.view, v)
		assert.Equal(t, tc.events, ev)
	}
	after, err := s.Encode()
	require.NoError(t, err)
	assert.Equal(t, before, after)
	// 即使今天的签名有效，昨日的任一环缺少验签密钥也不能放行。
	t.Setenv("WENDAO_BEAST_LURE_PREVIOUS_KEYS", `["lure-v2"]`)
	assert.Nil(t, s.BeastLureViewForDay(7, now, today))
	t.Setenv("WENDAO_BEAST_LURE_PREVIOUS_KEYS", `["lure-v1"]`)
	assert.Nil(t, s.BeastLureViewForDay(7, now, today))

	// 清理全部收据后，数月未登录的旧档仍能单独验证永久进度。
	later := now + 100*86400
	require.NoError(t, s.Admit("prune", "other", later))
	require.Empty(t, s.BeastLureArchive)
	common.CryptoSecret = "lure-v4"
	t.Setenv("WENDAO_BEAST_LURE_PREVIOUS_KEYS", `["lure-v3"]`)
	require.Equal(t, &view.BeastLureMarks, s.BeastLureMarks(7, later))
	day := time.Unix(later, 0).UTC().Format(time.DateOnly)
	resumed := s.BeastLureViewForDay(7, later, day)
	require.NotNil(t, resumed)
	require.Equal(t, 2, resumed.Solves)
	s.BeastLure.Solves++
	assert.Nil(t, s.BeastLureMarks(7, later))
}

func TestBeastLureCannotRewindWeeklyTrials(t *testing.T) {
	a := BeastLureAction{"rollback", relicDay, BeastLureRecipe{0, 1, 2, 3}}
	for _, settle := range []bool{true, false} {
		s := relicFixture(t)
		clearChapters(s.Hero, 1)
		s.Hero.Weekly = s.Hero.weeklyAt("2024-01-08")
		require.NotNil(t, s.Hero.Weekly)
		s.Hero.Weekly.Cleared[0] = true
		before, err := s.Encode()
		require.NoError(t, err)
		_, _, err = s.ApplyBeastLure(a, settle, 7, relicNow, relicDay)
		assert.ErrorIs(t, err, ErrStaleState, "settle=%t", settle)
		require.Equal(t, "2024-W02", s.Hero.Weekly.Week)
		assert.True(t, s.Hero.Weekly.Cleared[0])
		after, err := s.Encode()
		require.NoError(t, err)
		assert.Equal(t, before, after)
	}
}

func TestBeastLureIdleExpFillsCapacityBeforePayout(t *testing.T) {
	s := relicFixture(t)
	s.Hero.Layer = MaxLayer
	s.Hero.Exp = ExpNeed(s.Hero.Realm, MaxLayer) - 0.25
	now := relicNow + 3600
	secret := dailyBeastLure(7, relicDay)
	final := BeastLureAction{"idle", relicDay, secret[:]}
	v, gains, err := s.ApplyBeastLure(final, true, 7, now, relicDay)
	require.NoError(t, err)
	require.True(t, s.Hero.Bottleneck())
	require.Equal(t, &BeastLureReward{Stone: 36, Herb: 18}, v.Reward)
	assert.Equal(t, []Ev{{K: "hero_bottleneck"}, {K: "res", S: "stone", N: 36}, {K: "res", S: "herb", N: 18}}, gains)
	data, err := s.Encode()
	require.NoError(t, err)
	s, err = ParseSave(data)
	require.NoError(t, err)
	replay, events, err := s.ApplyBeastLure(final, true, 7, now, relicDay)
	require.ErrorIs(t, err, ErrReplayed)
	assert.Equal(t, v, replay)
	assert.Equal(t, gains, events)
}

func TestBeastLureProbeReplayArchive(t *testing.T) {
	s := relicFixture(t)
	first := BeastLureAction{"first", relicDay, BeastLureRecipe{0, 1, 2, 3}}
	before := s.Sect.Res
	probe, events, err := s.ApplyBeastLure(first, false, 7, relicNow, relicDay)
	require.NoError(t, err)
	require.Empty(t, events)
	require.Len(t, probe.Probes, 1)
	require.Equal(t, first.Recipe, probe.Probes[0].Recipe)
	_, _, err = s.ApplyBeastLure(first, true, 7, relicNow, relicDay)
	require.ErrorIs(t, err, ErrRequestReused)
	other := BeastLureAction{"first", relicDay, BeastLureRecipe{4, 1, 2, 3}}
	_, _, err = s.ApplyBeastLure(other, false, 7, relicNow, relicDay)
	require.ErrorIs(t, err, ErrRequestReused)
	other.RequestID = "second"
	_, _, err = s.ApplyBeastLure(other, false, 7, relicNow, relicDay)
	require.NoError(t, err)
	secret := dailyBeastLure(7, relicDay)
	third := BeastLureAction{"third", relicDay, secret[:]}
	result, _, err := s.ApplyBeastLure(third, false, 7, relicNow, relicDay)
	require.NoError(t, err)
	require.Len(t, result.Probes, 3)
	assert.True(t, result.Probes[2].Matched)
	assert.Equal(t, before, s.Sect.Res)
	assert.Zero(t, s.Hero.Exp)
	final := BeastLureAction{"final", relicDay, secret[:]}
	_, _, err = s.ApplyBeastLure(final, false, 7, relicNow, relicDay)
	require.ErrorIs(t, err, ErrStaleState)
	require.Nil(t, s.Receipt(final.RequestID))
	s.Hero.Layer = MaxLayer
	s.Hero.Exp = ExpNeed(s.Hero.Realm, MaxLayer) - 0.25
	report, gains, err := s.ApplyBeastLure(final, true, 7, relicNow, relicDay)
	require.NoError(t, err)
	assert.Equal(t, "supreme", report.Tier)
	assert.Empty(t, report.Probes)
	assert.Equal(t, 0.25, report.Reward.Exp)
	assert.True(t, s.Hero.Bottleneck())
	assert.Contains(t, gains, Ev{K: "hero_exp", Exp: 0.25})
	require.Equal(t, report, s.BeastLureViewForDay(7, relicNow, relicDay))
	for i := range ReceiptKeep {
		require.NoError(t, s.Admit("other"+strconv.Itoa(i), "other", relicNow))
	}
	require.Len(t, s.BeastLureArchive, 4)
	raw, err := s.Encode()
	require.NoError(t, err)
	s, err = ParseSave(raw)
	require.NoError(t, err)
	now, day := relicNow+86400+60, "2024-01-02"
	require.ErrorIs(t, s.Admit("first", "other", now), ErrRequestReused)
	current := BeastLureAction{"current", day, first.Recipe}
	_, _, err = s.ApplyBeastLure(current, false, 7, now, day)
	require.NoError(t, err)
	for _, test := range []struct {
		a      BeastLureAction
		view   *BeastLureView
		events []Ev
	}{{first, probe, nil}, {third, result, nil}, {final, report, gains}} {
		replay, ev, err := s.ApplyBeastLure(test.a, test.view.Done, 7, now, day)
		require.ErrorIs(t, err, ErrReplayed)
		require.Equal(t, test.view, replay)
		assert.Equal(t, test.events, ev)
	}
	require.Len(t, s.BeastLureViewForDay(7, now, day).Probes, 1)
	_, _, err = s.ApplyBeastLure(final, true, 7, now+86400, "2024-01-03")
	require.ErrorIs(t, err, ErrStaleState)
	require.NoError(t, s.Admit("first", "other", now+2*86400))
	assert.Empty(t, s.BeastLureArchive)
	assert.Equal(t, report.BeastLureMarks, *s.BeastLureMarks(7, now+2*86400))
}

func TestBeastLureStockNoOracle(t *testing.T) {
	for _, res := range []Cost{{Stone: math.MaxInt - 35}, {Herb: math.MaxInt - 17}} {
		s := relicFixture(t)
		s.Sect.Res = res
		// 即使窗口中有待清理的旧号，验仓失败也完全不改写内存。
		require.NoError(t, s.Admit("expired", "other", relicNow-3*86400))
		before, err := s.Encode()
		require.NoError(t, err)
		require.True(t, s.BeastLureViewForDay(7, relicNow, relicDay).Full)
		secret := dailyBeastLure(7, relicDay)
		a := BeastLureAction{"retry", relicDay, secret[:]}
		for _, recipe := range []BeastLureRecipe{secret[:], {secret[1], secret[0], secret[2], secret[3]}, {secret[1], secret[2], secret[3], secret[0]}} {
			a.Recipe = recipe
			for _, settle := range []bool{false, true} {
				v, ev, err := s.ApplyBeastLure(a, settle, 7, relicNow, relicDay)
				assert.ErrorIs(t, err, ErrItemLimit)
				assert.Nil(t, v)
				assert.Nil(t, ev)
			}
		}
		after, err := s.Encode()
		require.NoError(t, err)
		assert.Equal(t, before, after)
		require.Nil(t, s.Receipt(a.RequestID))
		s.Sect.Res = Cost{Stone: math.MaxInt - 36, Herb: math.MaxInt - 18}
		a.Recipe = secret[:]
		_, _, err = s.ApplyBeastLure(a, true, 7, relicNow, relicDay)
		require.NoError(t, err)
		assert.Equal(t, Cost{Stone: math.MaxInt, Herb: math.MaxInt}, s.Sect.Res)
		_, _, err = s.ApplyBeastLure(a, true, 7, relicNow, relicDay)
		assert.ErrorIs(t, err, ErrReplayed)
	}
}

func TestBeastLureRejectsTamperingAndFuture(t *testing.T) {
	s := relicFixture(t)
	probe := BeastLureAction{"probe", relicDay, BeastLureRecipe{0, 1, 2, 3}}
	settle := BeastLureAction{"settle", relicDay, BeastLureRecipe{4, 1, 2, 3}}
	_, _, err := s.ApplyBeastLure(probe, false, 7, relicNow, relicDay)
	require.NoError(t, err)
	_, _, err = s.ApplyBeastLure(settle, true, 7, relicNow, relicDay)
	require.NoError(t, err)
	assert.Nil(t, s.BeastLureViewForDay(8, relicNow, relicDay))
	data, err := s.Encode()
	require.NoError(t, err)
	for _, change := range [][2]string{
		{`"beast_lure":`, `"beast_lure":null,"beast_lure":`},
		{`"beast_lure":`, `"BEAST_LURE":`},
		{`"solves":0,`, `"solves":0,"solves":0,`},
		{`"solves":0,`, ""},
		{`"recipe":[0`, `"recipe":[null`},
		{`"beast_lure_mac":`, `"beast_lure_events":[],"beast_lure_mac":`},
		{`"beast_lure_events":[{`, `"beast_lure_events":[{"extra":0,`},
		{`"beast_lure_events":[{`, `"beast_lure_events":[{"exp":0,`},
	} {
		bad := strings.Replace(data, change[0], change[1], 1)
		require.NotEqual(t, data, bad)
		_, err := ParseSave(bad)
		assert.ErrorIs(t, err, ErrStaleState, change)
	}
	for name, damage := range map[string]func(*Save){
		"collision in common window": func(s *Save) { s.Receipts = append(s.Receipts, Receipt{Id: "probe", Sum: "other", At: relicNow}) },
		"collision in other archive": func(s *Save) { s.SpiritGraftArchive = []Receipt{{Id: "probe", Sum: "other", At: relicNow}} },
		"missing probe":              func(s *Save) { s.Receipts = s.Receipts[1:] },
		"missing report":             func(s *Save) { s.Receipts = s.Receipts[:1] },
		"missing state":              func(s *Save) { s.BeastLure = nil },
		"marks":                      func(s *Save) { s.BeastLure.Solves = 15 },
		"day":                        func(s *Save) { s.BeastLure.Day = "2024-01-02" },
		"recipe":                     func(s *Save) { s.Receipts[0].BeastLure.Action.Recipe[0] = 4 },
		"events":                     func(s *Save) { s.Receipts[1].BeastLureEvents[0].N++ },
		"reward":                     func(s *Save) { s.Receipts[1].BeastLure.Reward.Exp = 0 },
		"future receipt":             func(s *Save) { s.Receipts[0].At++ },
		"archive hidden":             func(s *Save) { s.SteleCipherArchive = s.Receipts[:1]; s.Receipts = s.Receipts[1:] },
		"archive copied":             func(s *Save) { s.BeastLureArchive = s.Receipts[:1] },
		"archive expired": func(s *Save) {
			s.BeastLureArchive = s.Receipts[:1]
			s.Receipts = s.Receipts[1:]
			s.BeastLureArchive[0].At -= 3 * 86400
		},
		"hero clock": func(s *Save) { s.Hero.Last++ },
		"daily":      func(s *Save) { s.Sect.Daily.Day = "2024-01-02" },
		"hero day":   func(s *Save) { s.Hero.Day = "2024-01-02" },
	} {
		t.Run(name, func(t *testing.T) {
			copy, err := ParseSave(data)
			require.NoError(t, err)
			damage(copy)
			assert.Nil(t, copy.BeastLureViewForDay(7, relicNow, relicDay))
			v, ev, err := copy.ApplyBeastLure(probe, false, 7, relicNow, relicDay)
			assert.ErrorIs(t, err, ErrStaleState)
			assert.Nil(t, v)
			assert.Nil(t, ev)
		})
	}
}

func TestBeastLureSplitWindowsAndForeignRequests(t *testing.T) {
	s := relicFixture(t)
	day, now := relicDay, relicNow
	require.NoError(t, s.Admit("foreign", "other", now))
	a := BeastLureAction{"foreign", day, BeastLureRecipe{0, 1, 2, 3}}
	_, _, err := s.ApplyBeastLure(a, false, 7, now, day)
	require.ErrorIs(t, err, ErrRequestReused)
	require.Nil(t, s.BeastLure)

	a.RequestID = "first"
	_, _, err = s.ApplyBeastLure(a, false, 7, now, day)
	require.NoError(t, err)
	for i := range ReceiptKeep - 1 {
		require.NoError(t, s.Admit("ordinary"+strconv.Itoa(i), "x", now))
	}
	a.RequestID = "second"
	a.Recipe[0] = 4
	v, _, err := s.ApplyBeastLure(a, false, 7, now, day)
	require.NoError(t, err)
	require.Len(t, s.BeastLureArchive, 1)
	require.Len(t, v.Probes, 2)
	assert.Equal(t, 0, v.Probes[0].Recipe[0])
	v.Probes[1].Recipe[0] = 0
	require.Equal(t, 4, s.BeastLureViewForDay(7, now, day).Probes[1].Recipe[0])
	a.RequestID = "final"
	v, _, err = s.ApplyBeastLure(a, true, 7, now, day)
	require.NoError(t, err)
	require.Equal(t, 1, v.Solves)
	// 次日晚些时候，通用窗口也过了 24 小时。更早的试投仍只返回当时的反馈。
	next := now + 2*86400 - 1
	require.NoError(t, s.Admit("new", "other", next))
	require.Len(t, s.BeastLureArchive, 3)
	p := BeastLureAction{"first", day, BeastLureRecipe{0, 1, 2, 3}}
	replay, events, err := s.ApplyBeastLure(p, false, 7, next, "2024-01-02")
	require.ErrorIs(t, err, ErrReplayed)
	assert.Len(t, replay.Probes, 1)
	assert.Zero(t, replay.Solves)
	assert.Empty(t, replay.Tier)
	assert.Nil(t, replay.Reward)
	assert.Empty(t, events)
	_, _, err = s.ApplyBeastLure(p, false, 7, next+1, "2024-01-03")
	assert.ErrorIs(t, err, ErrStaleState)
}
