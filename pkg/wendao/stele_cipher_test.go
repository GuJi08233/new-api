package wendao

import (
	"math"
	"strconv"
	"strings"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/pkg/dungeon"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const (
	steleStart = int64(1704067200)
	steleDay   = "2024-01-01"
)

func TestSteleCipherFeedback(t *testing.T) {
	answer := [4]int{0, 1, 2, 3}
	for _, tc := range []struct {
		guess       [4]int
		bulls, cows int
	}{
		{[4]int{0, 1, 2, 3}, 4, 0},
		{[4]int{0, 1, 2, 4}, 3, 0},
		{[4]int{0, 1, 3, 2}, 2, 2},
		{[4]int{0, 4, 1, 3}, 2, 1},
		{[4]int{1, 2, 0, 3}, 1, 3},
		{[4]int{3, 1, 4, 2}, 1, 2},
		{[4]int{1, 2, 3, 0}, 0, 4},
		{[4]int{1, 2, 3, 4}, 0, 3},
	} {
		assert.Equal(t, SteleCipherAttempt{Guess: tc.guess, Bulls: tc.bulls, Cows: tc.cows},
			scoreSteleGuess(answer, tc.guess))
	}
}

func TestSteleCipherDailySecretAndReadOnlyView(t *testing.T) {
	previous := common.CryptoSecret
	common.CryptoSecret = "stele-test"
	t.Cleanup(func() { common.CryptoSecret = previous })
	sv := newHeroSave(t, dungeon.ClassWarrior)
	raw, err := sv.Encode()
	require.NoError(t, err)
	assert.NotContains(t, raw, "stele_cipher")
	v := sv.SteleCipherView(7, steleStart)
	require.NotNil(t, v)
	assert.Equal(t, steleDay, v.Day)
	assert.Equal(t, []SteleCipherAttempt{}, v.Attempts)
	assert.False(t, v.Done)
	assert.Equal(t, v, sv.SteleCipherView(7, steleStart+86399))
	assert.Nil(t, sv.SteleCipherView(0, steleStart))
	after, err := sv.Encode()
	require.NoError(t, err)
	assert.Equal(t, raw, after)

	answer := steleCipherAnswer(steleCipherSeed(7, steleDay))
	require.True(t, validElementSequence(answer[:], 4))
	assert.NotEqual(t, answer, steleCipherAnswer(steleCipherSeed(8, steleDay)))
	assert.NotEqual(t, answer, steleCipherAnswer(steleCipherSeed(7, "2024-01-02")))
	// 两份旧档同日提交相同顺序，用户、日期以外的输入不应改变答案。
	for _, at := range []int64{steleStart, steleStart + 86399} {
		save, err := ParseSave(raw)
		require.NoError(t, err)
		a := HeroAction{Type: "stele_cipher", ExpectedDay: steleDay, UserID: 7, RequestId: strconv.FormatInt(at, 10), Guess: answer[:]}
		_, err = save.HeroApply(a, at, "2023-12-31", 0)
		require.NoError(t, err)
		done := save.SteleCipherView(7, at)
		require.True(t, done.Solved)
		assert.Equal(t, &answer, done.Answer)
		assert.Equal(t, sv.Sect.Rng, save.Sect.Rng)
	}

	miss := []int{answer[1], answer[0], answer[2], answer[3]}
	a := HeroAction{Type: "stele_cipher", ExpectedDay: steleDay, UserID: 7, RequestId: "open", Guess: miss}
	_, err = sv.HeroApply(a, steleStart, steleDay, 0)
	require.NoError(t, err)
	saved, err := sv.Encode()
	require.NoError(t, err)
	common.CryptoSecret = "stele-rotated"
	sv, err = ParseSave(saved)
	require.NoError(t, err)
	a.RequestId, a.Guess = "solve", answer[:]
	_, err = sv.HeroApply(a, steleStart+1, steleDay, 0)
	require.NoError(t, err)
	assert.True(t, sv.SteleCipherView(7, steleStart+1).Solved)
}

func TestSteleCipherRewardsAndPersistence(t *testing.T) {
	for _, tc := range []struct {
		name    string
		steps   int
		solved  bool
		bonus   int
		gain    Cost
		essence int
	}{
		{"first", 1, true, 70, Cost{Stone: 68, Herb: 34, Ore: 20}, 9},
		{"second", 2, true, 70, Cost{Stone: 68, Herb: 34, Ore: 20}, 9},
		{"third", 3, true, 35, Cost{Stone: 54, Herb: 27, Ore: 16}, 7},
		{"fourth", 4, true, 0, Cost{Stone: 40, Herb: 20, Ore: 12}, 5},
		{"consolation", 4, false, 0, Cost{Stone: 20, Herb: 10, Ore: 6}, 3},
	} {
		t.Run(tc.name, func(t *testing.T) {
			sv, err := ParseSave(`{"schema":23,"sect":{"version":1},"hero":{"class":"warrior","layer":1}}`)
			require.NoError(t, err)
			sv.Hero.Last, sv.Hero.SteleCipherSolves = steleStart, 9
			answer := steleCipherAnswer(steleCipherSeed(7, steleDay))
			miss := [4]int{answer[1], answer[0], answer[2], answer[3]}
			a := HeroAction{Type: "stele_cipher", ExpectedDay: steleDay, UserID: 7, Guess: miss[:]}
			for i := 1; i <= tc.steps; i++ {
				a.RequestId = strconv.Itoa(i)
				if i == tc.steps && tc.solved {
					a.Guess = answer[:]
				}
				evs, err := sv.HeroApply(a, steleStart, steleDay, 0)
				require.NoError(t, err)
				raw, err := sv.Encode()
				require.NoError(t, err)
				sv, err = ParseSave(raw)
				require.NoError(t, err)
				assert.Equal(t, 23, sv.Schema)
				v := sv.SteleCipherView(7, steleStart)
				require.NotNil(t, v)
				require.Len(t, v.Attempts, i)
				if i < tc.steps {
					assert.Equal(t, SteleCipherAttempt{Guess: miss, Bulls: 2, Cows: 2}, v.Attempts[i-1])
					assert.False(t, v.Done)
					assert.Nil(t, v.Reward)
					public, err := common.Marshal(v)
					require.NoError(t, err)
					for _, field := range []string{"answer", "seed", "request_id", "reward"} {
						assert.NotContains(t, string(public), field)
					}
					assert.Equal(t, Cost{}, sv.Sect.Res)
					assert.Zero(t, sv.Hero.Essence)
					assert.Equal(t, []Ev{{K: "hero_stele_cipher", N: 2, V: 2}}, evs)
					continue
				}
				assert.True(t, v.Done)
				assert.Equal(t, tc.solved, v.Solved)
				assert.Equal(t, &answer, v.Answer)
				assert.Equal(t, &SteleCipherReward{BonusPct: tc.bonus, Gain: tc.gain, Essence: tc.essence}, v.Reward)
				assert.Equal(t, tc.gain, sv.Sect.Res)
				assert.Equal(t, tc.essence, sv.Hero.Essence)
				assert.Contains(t, evs, Ev{K: "hero_essence", N: tc.essence})
				assert.Equal(t, 9+boolInt(tc.solved), v.Solves)
				assert.Equal(t, [3]ArrayMilestone{{3, true}, {10, tc.solved}, {25, false}}, v.Milestones)
			}
			a.RequestId = "fifth"
			_, err = sv.HeroApply(a, steleStart+1, steleDay, 0)
			require.ErrorIs(t, err, ErrStaleState)
			assert.Equal(t, tc.gain, sv.Sect.Res)
			next := sv.SteleCipherView(7, steleStart+86400)
			require.NotNil(t, next)
			assert.Equal(t, "2024-01-02", next.Day)
			assert.Empty(t, next.Attempts)
			assert.Nil(t, next.Answer)
			assert.Nil(t, next.Reward)
			assert.False(t, next.Done)
			assert.Equal(t, 9+boolInt(tc.solved), next.Solves)
		})
	}
}

func TestSteleCipherStockAndSeals(t *testing.T) {
	for _, n := range []int{2, 9, 24, math.MaxInt} {
		sv := newHeroSave(t, dungeon.ClassWarrior)
		sv.Hero.SteleCipherSolves = n
		sv.Sect.Res = Cost{Stone: math.MaxInt, Herb: math.MaxInt, Ore: math.MaxInt}
		sv.Hero.Essence = math.MaxInt
		answer := steleCipherAnswer(steleCipherSeed(7, steleDay))
		a := HeroAction{Type: "stele_cipher", ExpectedDay: steleDay, UserID: 7, RequestId: "try", Guess: answer[:]}
		before, err := sv.Encode()
		require.NoError(t, err)
		_, err = sv.HeroApply(a, steleStart, steleDay, 0)
		require.ErrorIs(t, err, ErrItemLimit)
		after, err := sv.Encode()
		require.NoError(t, err)
		require.Equal(t, before, after)
		sv.Sect.Res.Ore -= 2
		_, err = sv.HeroApply(a, steleStart, steleDay, 0)
		require.NoError(t, err)
		v := sv.SteleCipherView(7, steleStart)
		require.NotNil(t, v.Reward)
		assert.Equal(t, SteleCipherReward{Gain: Cost{Ore: 2}, BonusPct: 70, Capped: true}, *v.Reward)
		assert.Equal(t, math.MaxInt, sv.Sect.Res.Ore)
		assert.Equal(t, math.MaxInt, sv.Hero.Essence)
		if n < math.MaxInt {
			assert.Equal(t, n+1, v.Solves)
		} else {
			assert.Equal(t, n, v.Solves)
		}
		for i, at := range []int{3, 10, 25} {
			assert.Equal(t, ArrayMilestone{At: at, Lit: v.Solves >= at}, v.Milestones[i])
		}
	}
}

func TestSteleCipherInvalidActionsLeaveSaveUntouched(t *testing.T) {
	for _, tc := range []struct {
		name string
		edit func(*Save, *HeroAction)
		want error
	}{
		{"no user", func(_ *Save, a *HeroAction) { a.UserID = 0 }, ErrAction},
		{"no date", func(_ *Save, a *HeroAction) { a.ExpectedDay = "" }, ErrAction},
		{"blank id", func(_ *Save, a *HeroAction) { a.RequestId = " " }, ErrAction},
		{"long id", func(_ *Save, a *HeroAction) { a.RequestId = strings.Repeat("x", RequestIdMaxLen+1) }, ErrAction},
		{"short", func(_ *Save, a *HeroAction) { a.Guess = []int{0, 1, 2} }, ErrAction},
		{"extra", func(_ *Save, a *HeroAction) { a.Guess = []int{0, 1, 2, 3, 4} }, ErrAction},
		{"duplicate", func(_ *Save, a *HeroAction) { a.Guess[3] = 0 }, ErrAction},
		{"negative", func(_ *Save, a *HeroAction) { a.Guess[3] = -1 }, ErrAction},
		{"large", func(_ *Save, a *HeroAction) { a.Guess[3] = 5 }, ErrAction},
		{"battle", func(s *Save, _ *HeroAction) { s.Hero.Battle = &HeroBattle{} }, ErrUnavailable},
		{"yesterday", func(_ *Save, a *HeroAction) { a.ExpectedDay = "2023-12-31" }, ErrStaleState},
		{"hero", func(s *Save, _ *HeroAction) { s.Hero.Last = steleStart + 1 }, ErrStaleState},
		{"sect", func(s *Save, _ *HeroAction) { s.Sect.Last = steleStart + 1 }, ErrStaleState},
		{"created", func(s *Save, _ *HeroAction) { s.Sect.Created = steleStart + 1 }, ErrStaleState},
		{"seen", func(s *Save, _ *HeroAction) { s.Seen = steleStart + 1 }, ErrStaleState},
		{"local day", func(s *Save, _ *HeroAction) { s.Hero.Day = "2024-01-02" }, ErrStaleState},
		{"daily", func(s *Save, _ *HeroAction) { s.Sect.Daily.Day = "2024-01-02" }, ErrStaleState},
		{"future", func(s *Save, _ *HeroAction) { s.Hero.SteleCipherDay = "2024-01-02" }, ErrStaleState},
		{"bad stamp", func(s *Save, _ *HeroAction) { s.Hero.SteleCipherDay = "2023-12" }, ErrStaleState},
		{"lost receipt", func(s *Save, _ *HeroAction) { s.Hero.SteleCipherDay, s.Hero.SteleCipherDone = steleDay, true }, ErrStaleState},
	} {
		t.Run(tc.name, func(t *testing.T) {
			sv := newHeroSave(t, dungeon.ClassWarrior)
			a := HeroAction{Type: "stele_cipher", UserID: 7, RequestId: "try", ExpectedDay: steleDay, Guess: []int{0, 1, 2, 3}}
			tc.edit(sv, &a)
			before, err := sv.Encode()
			require.NoError(t, err)
			_, err = sv.HeroApply(a, steleStart, steleDay, 0)
			require.ErrorIs(t, err, tc.want)
			after, err := sv.Encode()
			require.NoError(t, err)
			assert.Equal(t, before, after)
		})
	}
}

func TestSteleCipherFourthAttemptAfterFreeingStorage(t *testing.T) {
	answer := steleCipherAnswer(steleCipherSeed(7, steleDay))
	miss := []int{answer[1], answer[0], answer[2], answer[3]}
	for _, tc := range []struct {
		name    string
		guess   []int
		retry   string
		solved  bool
		essence int
	}{
		{"hit with original id", answer[:], "fourth", true, 5},
		{"hit with new id", answer[:], "retry", true, 5},
		{"miss with new id", miss, "retry", false, 3},
	} {
		t.Run(tc.name, func(t *testing.T) {
			sv := newHeroSave(t, dungeon.ClassWarrior)
			a := HeroAction{Type: "stele_cipher", UserID: 7, ExpectedDay: steleDay, Guess: miss}
			for _, id := range []string{"first", "second", "third"} {
				a.RequestId = id
				_, err := sv.HeroApply(a, steleStart, steleDay, 0)
				require.NoError(t, err)
			}
			sv.Sect.Res = Cost{Stone: math.MaxInt, Herb: math.MaxInt, Ore: math.MaxInt}
			sv.Hero.Essence = math.MaxInt
			a.RequestId, a.Guess = "fourth", tc.guess
			before, err := sv.Encode()
			require.NoError(t, err)
			_, err = sv.HeroApply(a, steleStart+1, steleDay, 0)
			require.ErrorIs(t, err, ErrItemLimit)
			after, err := sv.Encode()
			require.NoError(t, err)
			require.Equal(t, before, after)
			open := sv.SteleCipherView(7, steleStart+1)
			require.NotNil(t, open)
			assert.Len(t, open.Attempts, 3)
			assert.False(t, open.Done)
			assert.Nil(t, open.Answer)
			assert.Nil(t, open.Reward)
			sv.Hero.Essence = 0
			a.RequestId = tc.retry
			_, err = sv.HeroApply(a, steleStart+2, steleDay, 0)
			require.NoError(t, err)
			v := sv.SteleCipherView(7, steleStart+2)
			require.NotNil(t, v)
			assert.Len(t, v.Attempts, 4)
			assert.True(t, v.Done)
			assert.Equal(t, tc.solved, v.Solved)
			assert.Equal(t, &answer, v.Answer)
			assert.Equal(t, &SteleCipherReward{Essence: tc.essence, Capped: true}, v.Reward)
			a.RequestId = "fifth"
			_, err = sv.HeroApply(a, steleStart+3, steleDay, 0)
			require.ErrorIs(t, err, ErrStaleState)
			assert.Equal(t, tc.essence, sv.Hero.Essence)
			assert.Equal(t, boolInt(tc.solved), sv.Hero.SteleCipherSolves)
		})
	}
}
