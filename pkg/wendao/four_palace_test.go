/*
Copyright (C) 2025 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.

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
	"slices"
	"strconv"
	"strings"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// 只看公开题面。每一步都必须能找到唯一候选数，直至填满。
func fourPalaceWin(t *testing.T, v *FourPalaceView, id string) FourPalaceAction {
	t.Helper()
	require.NotNil(t, v)
	grid := v.Clues
	filled := 0
	for _, row := range grid {
		for _, n := range row {
			if n != 0 {
				filled++
			}
		}
	}
	require.GreaterOrEqual(t, filled, 6)
	require.LessOrEqual(t, filled, 8)
	for filled < 16 {
		before := filled
		for r := range grid {
			for c := range grid[r] {
				if grid[r][c] != 0 {
					continue
				}
				var candidates []int
				for n := 1; n <= 4; n++ {
					ok := true
					for i := 0; i < 4; i++ {
						if grid[r][i] == n || grid[i][c] == n || grid[r/2*2+i/2][c/2*2+i%2] == n {
							ok = false
						}
					}
					if ok {
						candidates = append(candidates, n)
					}
				}
				if len(candidates) == 1 {
					grid[r][c] = candidates[0]
					filled++
				}
			}
		}
		require.Greater(t, filled, before, "clues %v", v.Clues)
	}
	return FourPalaceAction{id, v.Day, grid}
}

func TestFourPalaceBoardAndIndependentJudge(t *testing.T) {
	s := relicFixture(t)
	start := s.FourPalaceViewForDay(42, relicNow, relicDay)
	require.NotNil(t, start)
	assert.Equal(t, start, s.FourPalaceViewForDay(42, relicNow+86399, relicDay))
	assert.NotEqual(t, start.Clues, s.FourPalaceViewForDay(43, relicNow, relicDay).Clues)
	assert.NotEqual(t, start.Clues, s.FourPalaceViewForDay(42, relicNow+86400, "2024-01-02").Clues)
	for _, id := range []int{1, 7, 42, 43, 100, 2024} {
		v := s.FourPalaceViewForDay(id, relicNow, relicDay)
		a := fourPalaceWin(t, v, "daily")
		conflicts, err := a.judge(v.Clues)
		require.NoError(t, err)
		assert.Empty(t, conflicts)
	}

	// 相同的八个固定格，下两行可以互换。
	clues := FourPalaceGrid{{1, 2, 3, 4}, {3, 4, 1, 2}}
	for _, grid := range []FourPalaceGrid{
		{{1, 2, 3, 4}, {3, 4, 1, 2}, {2, 1, 4, 3}, {4, 3, 2, 1}},
		{{1, 2, 3, 4}, {3, 4, 1, 2}, {4, 3, 2, 1}, {2, 1, 4, 3}},
	} {
		conflicts, err := (FourPalaceAction{Grid: grid}).judge(clues)
		require.NoError(t, err)
		assert.Empty(t, conflicts)
	}
	latin := FourPalaceGrid{{1, 2, 3, 4}, {2, 3, 4, 1}, {3, 4, 1, 2}, {4, 1, 2, 3}}
	conflicts, err := (FourPalaceAction{Grid: latin}).judge(FourPalaceGrid{})
	require.NoError(t, err)
	assert.Equal(t, FourPalaceConflicts{Boxes: [4]bool{true, true, true, true}}, conflicts)
	_, err = (FourPalaceAction{Grid: latin}).judge(clues)
	assert.ErrorIs(t, err, ErrAction)
}

func TestFourPalaceRetryAndSchema23(t *testing.T) {
	s := relicFixture(t)
	legacy, err := s.Encode()
	require.NoError(t, err)
	require.Contains(t, legacy, `"schema":23`)
	require.NotContains(t, legacy, "four_palace")
	s, err = ParseSave(legacy)
	require.NoError(t, err)
	v := s.FourPalaceViewForDay(42, relicNow, relicDay)
	require.NotNil(t, v)
	a := fourPalaceWin(t, v, "retry")
	bad := a
	var want FourPalaceConflicts
	for r, row := range v.Clues {
		if found := slices.Index(row[:], 0); found >= 0 {
			bad.Grid[r][found] = a.Grid[r][found]%4 + 1
			want.Rows[r], want.Columns[found], want.Boxes[r/2*2+found/2] = true, true, true
			break
		}
	}
	miss, events, err := s.ApplyFourPalace(bad, 42, relicNow, relicDay)
	require.ErrorIs(t, err, ErrFourPalaceRetry)
	require.NotNil(t, miss)
	assert.False(t, miss.Done)
	assert.True(t, miss.Retryable)
	assert.Equal(t, &want, miss.Conflicts)
	assert.Nil(t, miss.Reward)
	assert.Empty(t, events)
	after, err := s.Encode()
	require.NoError(t, err)
	assert.Equal(t, legacy, after)
	exp, stock := s.Hero.Exp, s.Sect.Res
	got, events, err := s.ApplyFourPalace(a, 42, relicNow, relicDay)
	require.NoError(t, err)
	require.True(t, got.Done)
	assert.Equal(t, 1, got.Solves)
	assert.False(t, got.Retryable)
	assert.Equal(t, []Ev{{K: "hero_exp", N: 10, Exp: 10}}, events)
	assert.Equal(t, stock, s.Sect.Res)
	assert.Equal(t, exp+10, s.Hero.Exp)
	a = bad
	events[0].Exp = 90
	raw, err := s.Encode()
	require.NoError(t, err)
	s, err = ParseSave(raw)
	require.NoError(t, err)
	assert.Equal(t, 23, s.Schema)
	assert.Equal(t, got, s.FourPalaceViewForDay(42, relicNow, relicDay))
	assert.Nil(t, s.FourPalaceViewForDay(43, relicNow, relicDay))
	_, _, err = s.ApplyFourPalace(a, 42, relicNow, relicDay)
	assert.ErrorIs(t, err, ErrRequestReused)
	_, _, err = s.ApplyFourPalace(fourPalaceWin(t, v, "other"), 42, relicNow, relicDay)
	assert.ErrorIs(t, err, ErrStaleState)
}

func TestFourPalaceMidnightReplayArchiveExpiryAndRollback(t *testing.T) {
	const now = relicNow + 86399
	const tomorrow = "2024-01-02"
	s := relicFixture(t)
	s.Hero.Last = now
	first := fourPalaceWin(t, s.FourPalaceViewForDay(42, now, relicDay), "first")
	done, events, err := s.ApplyFourPalace(first, 42, now, relicDay)
	require.NoError(t, err)
	for i := range ReceiptKeep {
		require.NoError(t, s.Admit("other-"+strconv.Itoa(i), "other", now))
	}
	require.Len(t, s.FourPalaceArchive, 1)
	assert.ErrorIs(t, s.Admit("first", "different", now), ErrRequestReused)
	next := s.FourPalaceViewForDay(42, now+1, tomorrow)
	require.NotNil(t, next)
	assert.False(t, next.Done)
	assert.Equal(t, tomorrow, next.Day)
	assert.Equal(t, done, next.History)
	second := fourPalaceWin(t, next, "second")
	_, _, err = s.ApplyFourPalace(second, 42, now, relicDay)
	require.ErrorIs(t, err, ErrStaleState)
	dayTwo, _, err := s.ApplyFourPalace(second, 42, now+1, tomorrow)
	require.NoError(t, err)
	assert.Equal(t, 2, dayTwo.Solves)
	raw, err := s.Encode()
	require.NoError(t, err)
	s, err = ParseSave(raw)
	require.NoError(t, err)
	assert.Nil(t, s.FourPalaceViewForDay(42, now, relicDay))
	_, _, err = s.ApplyFourPalace(first, 42, now, relicDay)
	require.ErrorIs(t, err, ErrStaleState)
	replay, again, err := s.ApplyFourPalace(first, 42, now+86400, tomorrow)
	require.ErrorIs(t, err, ErrReplayed)
	assert.Equal(t, done, replay)
	assert.Equal(t, events, again)
	_, _, err = s.ApplyFourPalace(first, 42, now+86401, "2024-01-03")
	require.ErrorIs(t, err, ErrStaleState)
	after, err := s.Encode()
	require.NoError(t, err)
	assert.Equal(t, raw, after)
	require.NoError(t, s.Admit("future", "other", now+2))
	_, _, err = s.ApplyFourPalace(second, 42, now+1, tomorrow)
	require.ErrorIs(t, err, ErrStaleState, "only a receipt advanced the clock")
	require.NoError(t, s.Admit("pruned", "other", now+2*86400+1))
	require.Empty(t, s.FourPalaceArchive)
	later := s.FourPalaceViewForDay(42, now+2*86400+1, "2024-01-04")
	require.NotNil(t, later)
	assert.Nil(t, later.History)
	assert.Equal(t, 2, later.Solves)
}

func TestFourPalaceClockIsolation(t *testing.T) {
	for _, tc := range []struct {
		name    string
		advance func(*Save)
	}{
		{"activity", func(s *Save) { s.Seen = relicNow + 1 }},
		{"hero", func(s *Save) { s.Hero.Last = relicNow + 1 }},
		{"sect", func(s *Save) { s.Sect.Last = relicNow + 1 }},
		{"daily", func(s *Save) { s.Sect.Daily.Day = "2024-01-02" }},
		{"other archive", func(s *Save) { s.SwordStanceArchive = []Receipt{{Id: "later", At: relicNow + 1}} }},
	} {
		t.Run(tc.name, func(t *testing.T) {
			s := relicFixture(t)
			a := fourPalaceWin(t, s.FourPalaceViewForDay(42, relicNow, relicDay), "early")
			tc.advance(s)
			before, err := s.Encode()
			require.NoError(t, err)
			assert.Nil(t, s.FourPalaceViewForDay(42, relicNow, relicDay))
			_, _, err = s.ApplyFourPalace(a, 42, relicNow, relicDay)
			require.ErrorIs(t, err, ErrStaleState)
			after, err := s.Encode()
			require.NoError(t, err)
			assert.Equal(t, before, after)
		})
	}
}

func TestFourPalaceCapacityAndCrossPuzzleID(t *testing.T) {
	s := relicFixture(t)
	a := fourPalaceWin(t, s.FourPalaceViewForDay(42, relicNow, relicDay), "shared")
	s.Hero.Layer = MaxLayer
	s.Hero.Exp = ExpNeed(s.Hero.Realm, MaxLayer) - 10
	s.Hero.Last -= 60
	require.True(t, s.FourPalaceViewForDay(42, relicNow, relicDay).Full)
	_, _, err := s.ApplyFourPalace(a, 42, relicNow, relicDay)
	require.ErrorIs(t, err, ErrItemLimit)
	assert.Empty(t, s.Receipts)
	assert.Equal(t, relicNow-60, s.Hero.Last)
	s.Hero.Last = relicNow
	require.NoError(t, s.Admit("shared", "different", relicNow))
	_, _, err = s.ApplyFourPalace(a, 42, relicNow, relicDay)
	require.ErrorIs(t, err, ErrRequestReused)
	a.RequestID = "boundary"
	_, _, err = s.ApplyFourPalace(a, 42, relicNow, relicDay)
	require.NoError(t, err)
	assert.True(t, s.Hero.Bottleneck())
}

func TestFourPalaceArchiveRejectsCorruption(t *testing.T) {
	s := relicFixture(t)
	a := fourPalaceWin(t, s.FourPalaceViewForDay(42, relicNow, relicDay), "signed")
	done, _, err := s.ApplyFourPalace(a, 42, relicNow, relicDay)
	require.NoError(t, err)
	require.NoError(t, s.Admit("other", "other", relicNow+86400))
	raw, err := s.Encode()
	require.NoError(t, err)
	_, err = ParseSave(raw)
	require.NoError(t, err)
	board, err := common.Marshal(done.Clues)
	require.NoError(t, err)
	for _, pair := range [][2]string{
		{`"four_palace":`, `"FOUR_PALACE":`},
		{`"four_palace":`, `"four_palace":null,"four_palace":`},
		{`"four_palace_archive":`, `"bell_chime_archive":`},
		{`"four_palace_archive":`, `"four_palace_archive":[],"four_palace_archive":`},
		{`"initial":` + string(board), `"initial":` + strings.TrimSuffix(string(board), "]") + ",0]"},
		{`"initial":[[`, `"initial":[[null,`},
		{`"exp":10}`, `"exp":10.0000000000000000001}`},
		{`"grid":`, `"grid":null,"grid":`},
		{`"solves":1`, `"solves":2`},
		{`"hero_exp"`, `"res"`},
	} {
		bad := strings.Replace(raw, pair[0], pair[1], 1)
		require.NotEqual(t, raw, bad, pair[0])
		_, err := ParseSave(bad)
		assert.ErrorIs(t, err, ErrStaleState, pair[0])
	}
	s.FourPalaceArchive = nil
	assert.Nil(t, s.FourPalaceViewForDay(42, relicNow+86400, "2024-01-02"))
}
