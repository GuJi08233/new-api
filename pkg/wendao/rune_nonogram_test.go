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
	"math/bits"
	"strconv"
	"strings"
	"testing"
	"testing/synctest"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/pkg/dungeon"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func runeNonogramFixture(t testing.TB) {
	t.Helper()
	old := common.CryptoSecret
	t.Cleanup(func() { common.CryptoSecret = old })
	common.CryptoSecret = "rune-test"
	t.Setenv("WENDAO_RUNE_NONOGRAM_PREVIOUS_KEYS", "")
}

func TestRuneNonogramCluesAndEligibility(t *testing.T) {
	// 穷举全部 4×4 盘面，独立用行、列掩码验证出题边界。
	for mask := range 1 << 16 {
		lit := bits.OnesCount16(uint16(mask))
		want := lit >= 6 && lit <= 10
		var grid RuneNonogramGrid
		for i := range 4 {
			row, col := (mask>>(4*i))&15, (mask>>i)&0x1111
			want = want && row != 0 && row != 15 && col != 0 && col != 0x1111
			for j := range 4 {
				grid[i][j] = row >> j & 1
			}
		}
		if nontrivialRuneNonogram(grid.clues()) != want {
			require.FailNowf(t, "unexpected board eligibility", "%04x, want %t", mask, want)
		}
	}
	grid := RuneNonogramGrid{{1, 0, 1, 1}, {1, 1, 0, 1}, {}, {1, 1, 1, 1}}
	view := runeNonogramView(relicDay, grid.clues())
	assert.Equal(t, [4][]int{{1, 2}, {2, 1}, {0}, {4}}, view.RowClues)
	assert.Equal(t, [4][]int{{2, 1}, {1, 1}, {1, 1}, {2, 1}}, view.ColClues)
}

func TestRuneNonogramAcceptsEverySolution(t *testing.T) {
	runeNonogramFixture(t)
	// 同一公开题面恰有三解。每次从空白旧档开始，三解均可独立签收。
	solutions := []RuneNonogramGrid{
		{{0, 0, 1, 0}, {0, 0, 0, 1}, {0, 0, 0, 1}, {1, 1, 1, 0}},
		{{0, 0, 1, 0}, {1, 0, 0, 0}, {0, 0, 0, 1}, {0, 1, 1, 1}},
		{{1, 0, 0, 0}, {0, 0, 1, 0}, {0, 0, 0, 1}, {0, 1, 1, 1}},
	}
	for i, grid := range solutions {
		s := relicFixture(t)
		view := s.RuneNonogramViewForDay(43, relicNow, relicDay)
		require.NotNil(t, view)
		assert.Equal(t, [4][]int{{1}, {1}, {1}, {3}}, view.RowClues)
		assert.Equal(t, [4][]int{{1}, {1}, {1, 1}, {2}}, view.ColClues)
		a := RuneNonogramAction{"solve", relicDay, grid}
		done, events, err := s.ApplyRuneNonogram(a, 43, relicNow, relicDay)
		require.NoError(t, err)
		assert.Equal(t, []Ev{{K: "hero_exp", N: 10, Exp: 10}}, events)
		assert.Equal(t, view.RowClues, done.RowClues)
		assert.Equal(t, view.ColClues, done.ColClues)
		assert.Equal(t, &RuneNonogramReward{Exp: 10}, done.Reward)
		a.Grid = solutions[(i+1)%len(solutions)]
		_, _, err = s.ApplyRuneNonogram(a, 43, relicNow, relicDay)
		require.ErrorIs(t, err, ErrRequestReused)
		a.RequestID = "other"
		_, _, err = s.ApplyRuneNonogram(a, 43, relicNow, relicDay)
		require.ErrorIs(t, err, ErrStaleState)
		assert.Len(t, s.Receipts, 1)
		assert.Equal(t, 10., s.Hero.Exp)
	}
}

func TestRuneNonogramRejectionsDoNotConsumeRequest(t *testing.T) {
	runeNonogramFixture(t)
	s := relicFixture(t)
	raw, err := s.Encode()
	require.NoError(t, err)
	require.Contains(t, raw, `"schema":23`)
	require.NotContains(t, raw, "rune_nonogram")
	s, err = ParseSave(raw)
	require.NoError(t, err)
	a := RuneNonogramAction{"retry", relicDay, runeNonogramBoard(43, relicDay, "rune-test")}
	for _, tc := range []struct {
		day  string
		grid RuneNonogramGrid
		want error
	}{
		{"2024-02-30", a.Grid, ErrAction},
		{"2024-1-1", a.Grid, ErrAction},
		{"2023-12-31", a.Grid, ErrStaleState},
		{"2024-01-02", a.Grid, ErrStaleState},
		{relicDay, RuneNonogramGrid{{-1}}, ErrAction},
		{relicDay, RuneNonogramGrid{{2}}, ErrAction},
		{relicDay, RuneNonogramGrid{}, ErrStaleState},
		// 行线索全对，第三列却把分开的两段连成了一段。
		{relicDay, RuneNonogramGrid{{1, 0, 0, 0}, {0, 0, 0, 1}, {0, 0, 1, 0}, {0, 1, 1, 1}}, ErrStaleState},
		// 列线索全对，第四行未连成一段。
		{relicDay, RuneNonogramGrid{{1, 0, 0, 0}, {0, 1, 1, 0}, {0, 0, 0, 1}, {0, 0, 1, 1}}, ErrStaleState},
	} {
		view, events, err := s.ApplyRuneNonogram(RuneNonogramAction{a.RequestID, tc.day, tc.grid}, 43, relicNow, relicDay)
		require.ErrorIs(t, err, tc.want)
		assert.Nil(t, view)
		assert.Empty(t, events)
	}
	after, err := s.Encode()
	require.NoError(t, err)
	assert.Equal(t, raw, after)
	s.Hero.Layer = MaxLayer
	s.Hero.Exp = ExpNeed(s.Hero.Realm, MaxLayer) - 10
	s.Hero.Last -= 60
	require.True(t, s.RuneNonogramViewForDay(43, relicNow, relicDay).Full)
	_, _, err = s.ApplyRuneNonogram(a, 43, relicNow, relicDay)
	require.ErrorIs(t, err, ErrItemLimit)
	assert.Empty(t, s.Receipts)
	assert.Equal(t, relicNow-60, s.Hero.Last)
	s.Hero.Last = relicNow
	_, _, err = s.ApplyRuneNonogram(a, 43, relicNow, relicDay)
	require.NoError(t, err)
	assert.True(t, s.Hero.Bottleneck())
}

func TestRuneNonogramRejectsActivityClockRollback(t *testing.T) {
	runeNonogramFixture(t)
	s := relicFixture(t)
	a := RuneNonogramAction{"solve", relicDay, runeNonogramBoard(42, relicDay, "rune-test")}
	for _, clock := range []*int64{&s.Seen, &s.Sect.Last, &s.Hero.Last} {
		original := *clock
		*clock = relicNow + 1
		assert.Nil(t, s.RuneNonogramViewForDay(42, relicNow, relicDay))
		_, events, err := s.ApplyRuneNonogram(a, 42, relicNow, relicDay)
		require.ErrorIs(t, err, ErrStaleState)
		assert.Empty(t, events)
		assert.Empty(t, s.Receipts)
		assert.Equal(t, relicNow+1, *clock)
		*clock = original
	}
	_, _, err := s.ApplyRuneNonogram(a, 42, relicNow, relicDay)
	require.NoError(t, err)
}

func TestRuneNonogramMidnightArchiveAndReplay(t *testing.T) {
	runeNonogramFixture(t)
	synctest.Test(t, func(t *testing.T) {
		const before = relicNow + 86399
		const tomorrow = "2024-01-02"
		start := time.Now()
		s := relicFixture(t)
		s.Hero.Last = before
		a := RuneNonogramAction{"first", relicDay, runeNonogramBoard(42, relicDay, "rune-test")}
		done, events, err := s.ApplyRuneNonogram(a, 42, before, relicDay)
		require.NoError(t, err)
		events[0].Exp = 99
		for i := range ReceiptKeep {
			require.NoError(t, s.Admit(strconv.Itoa(i), "other", before))
		}
		require.Len(t, s.RuneNonogramArchive, 1)
		require.ErrorIs(t, s.Admit("first", "other", before), ErrRequestReused)
		<-time.After(time.Second)
		midnight := before + int64(time.Since(start)/time.Second)
		next := s.RuneNonogramViewForDay(42, midnight, tomorrow)
		require.NotNil(t, next)
		assert.Equal(t, tomorrow, next.Day)
		assert.Equal(t, done, next.History)
		assert.NotEqual(t, done.RowClues, next.RowClues)
		b := RuneNonogramAction{"first", tomorrow, runeNonogramBoard(42, tomorrow, "rune-test")}
		_, _, err = s.ApplyRuneNonogram(b, 42, midnight, tomorrow)
		require.ErrorIs(t, err, ErrRequestReused)
		b.RequestID = "second"
		second, _, err := s.ApplyRuneNonogram(b, 42, midnight, tomorrow)
		require.NoError(t, err)
		assert.Equal(t, 2, second.Solves)
		raw, err := s.Encode()
		require.NoError(t, err)
		s, err = ParseSave(raw)
		require.NoError(t, err)
		assert.Equal(t, 23, s.Schema)
		assert.Nil(t, s.RuneNonogramViewForDay(43, midnight, tomorrow))
		assert.Nil(t, s.RuneNonogramViewForDay(42, before, relicDay))
		replay, again, err := s.ApplyRuneNonogram(a, 42, midnight+86399, tomorrow)
		require.ErrorIs(t, err, ErrReplayed)
		assert.Equal(t, done, replay)
		assert.Equal(t, []Ev{{K: "hero_exp", N: 10, Exp: 10}}, again)
		_, _, err = s.ApplyRuneNonogram(a, 42, midnight+86400, "2024-01-03")
		require.ErrorIs(t, err, ErrStaleState)
		after, err := s.Encode()
		require.NoError(t, err)
		assert.Equal(t, raw, after)
		require.NoError(t, s.Admit("future", "other", midnight+1))
		_, _, err = s.ApplyRuneNonogram(b, 42, midnight, tomorrow)
		require.ErrorIs(t, err, ErrStaleState)
		require.NoError(t, s.Admit("prune", "other", midnight+2*86400))
		assert.Empty(t, s.RuneNonogramArchive)
		later := s.RuneNonogramViewForDay(42, midnight+2*86400, "2024-01-04")
		require.NotNil(t, later)
		assert.Equal(t, 2, later.Solves)
		assert.Nil(t, later.History)
	})
}

func TestRuneNonogramRotationAndCorruption(t *testing.T) {
	runeNonogramFixture(t)
	s := relicFixture(t)
	v := s.RuneNonogramViewForDay(42, relicNow, relicDay)
	require.NotNil(t, v)
	assert.Equal(t, v, s.RuneNonogramViewForDay(42, relicNow+86399, relicDay))
	assert.NotEqual(t, v, s.RuneNonogramViewForDay(43, relicNow, relicDay))
	a := RuneNonogramAction{"signed", relicDay, runeNonogramBoard(42, relicDay, "rune-test")}
	done, _, err := s.ApplyRuneNonogram(a, 42, relicNow, relicDay)
	require.NoError(t, err)
	common.CryptoSecret = "rune-replacement"
	assert.Nil(t, s.RuneNonogramViewForDay(42, relicNow, relicDay))
	t.Setenv("WENDAO_RUNE_NONOGRAM_PREVIOUS_KEYS", `["rune-test"]`)
	assert.Equal(t, v, relicFixture(t).RuneNonogramViewForDay(42, relicNow, relicDay))
	assert.Equal(t, done, s.RuneNonogramViewForDay(42, relicNow, relicDay))
	require.NoError(t, s.Admit("other", "other", relicNow+86400))
	raw, err := s.Encode()
	require.NoError(t, err)
	_, err = ParseSave(raw)
	require.NoError(t, err)
	for _, change := range [][2]string{
		{`"rune_nonogram":`, `"rune_nonogram":null,"rune_nonogram":`},
		{`"rune_nonogram_archive":`, `"jade_sort_archive":`},
		{`"initial":[`, `"initial":[0,`},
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
	t.Setenv("WENDAO_RUNE_NONOGRAM_PREVIOUS_KEYS", `["rune-test", ""]`)
	assert.Nil(t, relicFixture(t).RuneNonogramViewForDay(42, relicNow, relicDay))
}

func BenchmarkRuneNonogramSettlement(b *testing.B) {
	runeNonogramFixture(b)
	s := &Save{Sect: NewSect(5, relicNow)}
	_, err := s.HeroApply(HeroAction{Type: "create", Class: dungeon.ClassWarrior}, relicNow, relicDay, 0)
	require.NoError(b, err)
	a := RuneNonogramAction{"solve", relicDay, runeNonogramBoard(42, relicDay, "rune-test")}
	raw, err := s.Encode()
	require.NoError(b, err)
	for b.Loop() {
		_, err := UpdateSave(raw, func(save *Save) error {
			_, _, err := save.ApplyRuneNonogram(a, 42, relicNow, relicDay)
			return err
		})
		if err != nil {
			b.Fatal(err)
		}
	}
}
