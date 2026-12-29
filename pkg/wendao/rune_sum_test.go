/*
Copyright (C) 2025 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as published by
the Free Software Foundation, either version 3 of the License, or
(at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

For commercial licensing, please contact support@quantumnous.com
*/

package wendao

import (
	"os"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func runeSumFixture(t testing.TB) {
	t.Helper()
	old := common.CryptoSecret
	t.Cleanup(func() { common.CryptoSecret = old })
	common.CryptoSecret = "rune-sum-test"
	t.Setenv("WENDAO_RUNE_SUM_PREVIOUS_KEYS", "")
}

func runeSumTestGrid(digits string) FourPalaceGrid {
	var grid FourPalaceGrid
	for i := range 16 {
		grid[i/4][i%4] = int(digits[i] - '0')
	}
	return grid
}

func TestRuneSumPublicBoardsAndAllSolutions(t *testing.T) {
	runeSumFixture(t)
	raw, err := os.ReadFile("testdata/rune_sum.json")
	require.NoError(t, err)
	var vectors []struct {
		UserID    int           `json:"userId"`
		Day       string        `json:"day"`
		Cages     []RuneSumCage `json:"cages"`
		Solutions []string      `json:"solutions"`
	}
	require.NoError(t, common.Unmarshal(raw, &vectors))
	require.NotEmpty(t, vectors)
	// 逐行穷举 24^4 个行排列组合，包含列冲突。另用保持笼结果的列内交换覆盖行冲突。
	var rows [][4]int
	for n := 1234; n <= 4321; n++ {
		row := [4]int{n / 1000, n / 100 % 10, n / 10 % 10, n % 10}
		if 1<<row[0]|1<<row[1]|1<<row[2]|1<<row[3] == 0b11110 {
			rows = append(rows, row)
		}
	}
	require.Len(t, rows, 24)
	for _, v := range vectors {
		date, err := time.Parse(time.DateOnly, v.Day)
		require.NoError(t, err)
		now := date.Unix()
		view := relicFixture(t).RuneSumViewForDay(v.UserID, now, v.Day)
		require.NotNil(t, view)
		require.Equal(t, v.Cages, view.Cages)
		require.NotEmpty(t, v.Solutions)
		var accepted []string
		for n := range 24 * 24 * 24 * 24 {
			var a RuneSumAction
			for i := 3; i >= 0; i-- {
				a.Grid[i] = rows[n%24]
				n /= 24
			}
			if !a.solves(view.Cages) {
				continue
			}
			var digits [16]byte
			for i := range digits {
				digits[i] = byte(a.Grid[i/4][i%4]) + '0'
			}
			accepted = append(accepted, string(digits[:]))
		}
		assert.Equal(t, v.Solutions, accepted, "user %d day %s", v.UserID, v.Day)
		// 所有合法解都能独立签收。改解沿用编号会冲突，换编号也不能重复发奖。
		for i, digits := range v.Solutions {
			s := relicFixture(t)
			s.Hero.Last = now
			a := RuneSumAction{"solve", v.Day, runeSumTestGrid(digits)}
			done, events, err := s.ApplyRuneSum(a, v.UserID, now, v.Day)
			require.NoError(t, err)
			assert.Equal(t, []Ev{{K: "hero_exp", N: 10, Exp: 10}}, events)
			assert.Equal(t, view.Cages, done.Cages)
			assert.Equal(t, &RuneSumReward{Exp: 10}, done.Reward)
			if len(v.Solutions) > 1 {
				a.Grid = runeSumTestGrid(v.Solutions[(i+1)%len(v.Solutions)])
				_, _, err = s.ApplyRuneSum(a, v.UserID, now, v.Day)
				require.ErrorIs(t, err, ErrRequestReused)
			}
			a.RequestID = "other"
			_, _, err = s.ApplyRuneSum(a, v.UserID, now, v.Day)
			require.ErrorIs(t, err, ErrStaleState)
			assert.Len(t, s.Receipts, 1)
			assert.Equal(t, 10., s.Hero.Exp)
		}
	}
}

func TestRuneSumRejectionsDoNotConsumeRequest(t *testing.T) {
	runeSumFixture(t)
	s := relicFixture(t)
	raw, err := s.Encode()
	require.NoError(t, err)
	require.Contains(t, raw, `"schema":23`)
	require.NotContains(t, raw, "rune_sum")
	s, err = ParseSave(raw)
	require.NoError(t, err)
	a := RuneSumAction{"retry", relicDay, runeSumTestGrid("1243231434214132")}
	for _, tc := range []struct {
		day  string
		grid FourPalaceGrid
		want error
	}{
		{"2024-02-30", a.Grid, ErrAction},
		{"2024-1-1", a.Grid, ErrAction},
		{"2023-12-31", a.Grid, ErrStaleState},
		{"2024-01-02", a.Grid, ErrStaleState},
		{relicDay, runeSumTestGrid("0243231434214132"), ErrAction},
		{relicDay, runeSumTestGrid("5243231434214132"), ErrAction},
		// 同笼纵向/横向交换仍满足所有笼，但违反行/列唯一性。最后一盘是另一张合法拉丁方。
		{relicDay, runeSumTestGrid("1243231444213132"), ErrStaleState},
		{relicDay, runeSumTestGrid("2143231434214132"), ErrStaleState},
		{relicDay, runeSumTestGrid("3214143241232341"), ErrStaleState},
	} {
		view, events, err := s.ApplyRuneSum(RuneSumAction{a.RequestID, tc.day, tc.grid}, 42, relicNow, relicDay)
		require.ErrorIs(t, err, tc.want)
		assert.Nil(t, view)
		assert.Empty(t, events)
	}
	after, err := s.Encode()
	require.NoError(t, err)
	assert.Equal(t, raw, after)
	s.Hero.Battle = &HeroBattle{}
	_, _, err = s.ApplyRuneSum(a, 42, relicNow, relicDay)
	require.ErrorIs(t, err, ErrUnavailable)
	s.Hero.Battle = nil
	s.Duels = &DuelBook{Active: &Duel{}}
	_, _, err = s.ApplyRuneSum(a, 42, relicNow, relicDay)
	require.ErrorIs(t, err, ErrUnavailable)
	s.Duels = nil
	s.Hero.Layer = MaxLayer
	s.Hero.Exp = ExpNeed(s.Hero.Realm, MaxLayer)
	_, events, err := s.ApplyRuneSum(a, 42, relicNow, relicDay)
	require.ErrorIs(t, err, ErrItemLimit)
	assert.Empty(t, events)
	assert.Nil(t, s.RuneSum)
	s.Hero.Exp = ExpNeed(s.Hero.Realm, MaxLayer) - 10
	s.Hero.Last -= 60
	require.True(t, s.RuneSumViewForDay(42, relicNow, relicDay).Full)
	_, _, err = s.ApplyRuneSum(a, 42, relicNow, relicDay)
	require.ErrorIs(t, err, ErrItemLimit)
	assert.Empty(t, s.Receipts)
	assert.Equal(t, relicNow-60, s.Hero.Last)
	s.Hero.Last = relicNow
	_, _, err = s.ApplyRuneSum(a, 42, relicNow, relicDay)
	require.NoError(t, err)
	assert.True(t, s.Hero.Bottleneck())
}

func TestRuneSumRejectsActivityClockRollback(t *testing.T) {
	runeSumFixture(t)
	s := relicFixture(t)
	a := RuneSumAction{"solve", relicDay, runeSumTestGrid("1243231434214132")}
	for _, clock := range []*int64{&s.Seen, &s.Sect.Last, &s.Hero.Last} {
		original := *clock
		*clock = relicNow + 1
		assert.Nil(t, s.RuneSumViewForDay(42, relicNow, relicDay))
		_, events, err := s.ApplyRuneSum(a, 42, relicNow, relicDay)
		require.ErrorIs(t, err, ErrStaleState)
		assert.Empty(t, events)
		assert.Empty(t, s.Receipts)
		assert.Equal(t, relicNow+1, *clock)
		*clock = original
	}
	_, _, err := s.ApplyRuneSum(a, 42, relicNow, relicDay)
	require.NoError(t, err)
}

func TestRuneSumOrdinaryReceiptTTL(t *testing.T) {
	runeSumFixture(t)
	s := relicFixture(t)
	first := RuneSumAction{"daily", relicDay, runeSumTestGrid("1243231434214132")}
	done, _, err := s.ApplyRuneSum(first, 42, relicNow, relicDay)
	require.NoError(t, err)
	require.NoError(t, s.Admit("expired", "ordinary", relicNow))
	require.NoError(t, s.Admit("live", "ordinary", relicNow+1))

	const now = relicNow + ReceiptTTL
	const day = "2024-01-02"
	s.Hero.Last = now
	next := RuneSumAction{"daily", day, runeSumTestGrid("3214143241232341")}
	for _, id := range []string{"daily", "live"} {
		next.RequestID = id
		_, _, err = s.ApplyRuneSum(next, 42, now, day)
		require.ErrorIs(t, err, ErrRequestReused)
	}
	next.RequestID = "expired"
	second, _, err := s.ApplyRuneSum(next, 42, now, day)
	require.NoError(t, err)
	assert.Equal(t, 2, second.Solves)
	replay, _, err := s.ApplyRuneSum(first, 42, now, day)
	require.ErrorIs(t, err, ErrReplayed)
	assert.Equal(t, done, replay)
	assert.Equal(t, 20., s.Hero.Exp)
}

func TestRuneSumMidnightArchiveAndReplay(t *testing.T) {
	runeSumFixture(t)

	const before = relicNow + 86399
	const tomorrow = "2024-01-02"

	s := relicFixture(t)
	s.Hero.Last = before
	a := RuneSumAction{"first", relicDay, runeSumTestGrid("1243231434214132")}
	done, events, err := s.ApplyRuneSum(a, 42, before, relicDay)
	require.NoError(t, err)
	events[0].Exp = 99
	for i := range ReceiptKeep {
		require.NoError(t, s.Admit(strconv.Itoa(i), "other", before))
	}
	require.Len(t, s.RuneSumArchive, 1)
	require.ErrorIs(t, s.Admit("first", "other", before), ErrRequestReused)
	const midnight = before + 1
	next := s.RuneSumViewForDay(42, midnight, tomorrow)
	require.NotNil(t, next)
	assert.Equal(t, tomorrow, next.Day)
	assert.Equal(t, done, next.History)
	assert.NotEqual(t, done.Cages, next.Cages)
	b := RuneSumAction{"first", tomorrow, runeSumTestGrid("3214143241232341")}
	_, _, err = s.ApplyRuneSum(b, 42, midnight, tomorrow)
	require.ErrorIs(t, err, ErrRequestReused)
	b.RequestID = "second"
	second, _, err := s.ApplyRuneSum(b, 42, midnight, tomorrow)
	require.NoError(t, err)
	assert.Equal(t, 2, second.Solves)
	raw, err := s.Encode()
	require.NoError(t, err)
	s, err = ParseSave(raw)
	require.NoError(t, err)
	assert.Equal(t, 23, s.Schema)
	assert.Nil(t, s.RuneSumViewForDay(43, midnight, tomorrow))
	assert.Nil(t, s.RuneSumViewForDay(42, before, relicDay))
	replay, again, err := s.ApplyRuneSum(a, 42, midnight+86399, tomorrow)
	require.ErrorIs(t, err, ErrReplayed)
	assert.Equal(t, done, replay)
	assert.Equal(t, []Ev{{K: "hero_exp", N: 10, Exp: 10}}, again)
	_, _, err = s.ApplyRuneSum(a, 42, midnight+86400, "2024-01-03")
	require.ErrorIs(t, err, ErrStaleState)
	after, err := s.Encode()
	require.NoError(t, err)
	assert.Equal(t, raw, after)
	require.NoError(t, s.Admit("future", "other", midnight+1))
	_, _, err = s.ApplyRuneSum(b, 42, midnight, tomorrow)
	require.ErrorIs(t, err, ErrStaleState)
	require.NoError(t, s.Admit("prune", "other", midnight+2*86400))
	assert.Empty(t, s.RuneSumArchive)
	later := s.RuneSumViewForDay(42, midnight+2*86400, "2024-01-04")
	require.NotNil(t, later)
	assert.Equal(t, 2, later.Solves)
	assert.Nil(t, later.History)
}

func TestRuneSumRotationAndCorruption(t *testing.T) {
	runeSumFixture(t)
	s := relicFixture(t)
	v := s.RuneSumViewForDay(42, relicNow, relicDay)
	require.NotNil(t, v)
	assert.Equal(t, v, s.RuneSumViewForDay(42, relicNow+86399, relicDay))
	assert.NotEqual(t, v, s.RuneSumViewForDay(43, relicNow, relicDay))
	a := RuneSumAction{"signed", relicDay, runeSumTestGrid("1243231434214132")}
	done, _, err := s.ApplyRuneSum(a, 42, relicNow, relicDay)
	require.NoError(t, err)
	common.CryptoSecret = "rune-sum-replacement"
	assert.Nil(t, s.RuneSumViewForDay(42, relicNow, relicDay))
	t.Setenv("WENDAO_RUNE_SUM_PREVIOUS_KEYS", `["rune-sum-test"]`)
	assert.Equal(t, v, relicFixture(t).RuneSumViewForDay(42, relicNow, relicDay))
	assert.Equal(t, done, s.RuneSumViewForDay(42, relicNow, relicDay))
	require.NoError(t, s.Admit("other", "other", relicNow+86400))
	raw, err := s.Encode()
	require.NoError(t, err)
	_, err = ParseSave(raw)
	require.NoError(t, err)
	for _, change := range [][2]string{
		{`"rune_sum":`, `"rune_sum":null,"rune_sum":`},
		{`"rune_sum_archive":`, `"jade_sort_archive":`},
		{`"initial":[`, `"initial":[0,`},
		{`"initial":[3,`, `"initial":[1e999,`},
		{`"initial":[3,`, `"initial":[-0,`},
		{`"initial":[3,16,`, `"initial":[3,17,`},
		{`"solves":1`, `"solves":9223372036854775808`},
		{`"grid":[[`, `"grid":[[null,`},
		{`"grid":`, `"grid":[],"grid":`},
		{`"hero_exp"`, `"res"`},
		{`"rep":0,"exp":10`, `"rep":0,"exp":10.0000000000000001`},
	} {
		bad := strings.Replace(raw, change[0], change[1], 1)
		require.NotEqual(t, raw, bad)
		_, err = ParseSave(bad)
		assert.ErrorIs(t, err, ErrStaleState, change[0])
	}
	s.RuneSum.MAC = strings.Repeat("0", 64)
	assert.Nil(t, s.RuneSumViewForDay(42, relicNow+86400, "2024-01-02"))
	t.Setenv("WENDAO_RUNE_SUM_PREVIOUS_KEYS", `["rune-sum-test", ""]`)
	assert.Nil(t, relicFixture(t).RuneSumViewForDay(42, relicNow, relicDay))
}
