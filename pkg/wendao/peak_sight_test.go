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
	"crypto/sha256"
	"encoding/hex"
	"os"
	"strconv"
	"strings"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func peakSightFixture(t testing.TB) {
	t.Helper()
	old := common.CryptoSecret
	t.Cleanup(func() { common.CryptoSecret = old })
	common.CryptoSecret = "peak-sight-test"
	t.Setenv("WENDAO_PEAK_SIGHT_PREVIOUS_KEYS", "")
}

// 用同一份测试向量比对所有位置组合的有序题库，以及各日题面的完整解集。
// 按行排列组合独立枚举 24⁴ 种候选，包含所有列冲突和 576 个拉丁方。
func TestPeakSightCatalogAndSolutions(t *testing.T) {
	raw, err := os.ReadFile("testdata/peak_sight.json")
	require.NoError(t, err)
	var vectors struct {
		CatalogSHA256 string `json:"catalogSHA256"`
		Cases         []struct {
			UserID int `json:"userId"`
			PeakSightView
			Solutions []PeakSightGrid `json:"solutions"`
		} `json:"cases"`
	}
	require.NoError(t, common.Unmarshal(raw, &vectors))
	require.NotEmpty(t, vectors.Cases)
	digest := sha256.New()
	for i := range 6 * 6 * 6 * 6 {
		mask := [4]byte{byte(i / 216), byte(i / 36 % 6), byte(i / 6 % 6), byte(i % 6)}
		boards := peakSightBoards(mask)
		require.NotEmpty(t, boards)
		for _, b := range boards {
			digest.Write(b[:])
		}
	}
	assert.Equal(t, vectors.CatalogSHA256, hex.EncodeToString(digest.Sum(nil)))
	var rows [][4]int
	for a := 1; a <= 4; a++ {
		for b := 1; b <= 4; b++ {
			for c := 1; c <= 4; c++ {
				if a != b && a != c && b != c {
					rows = append(rows, [4]int{a, b, c, 10 - a - b - c})
				}
			}
		}
	}
	require.Len(t, rows, 24)
	for _, v := range vectors.Cases {
		board := peakSightBoard(v.UserID, v.Day, "peak-sight-test")
		require.Equal(t, v.clues(), board)
		require.NotEmpty(t, v.Solutions)
		require.LessOrEqual(t, len(v.Solutions), 2)
		var accepted []PeakSightGrid
		for i := range 24 * 24 * 24 * 24 {
			grid := PeakSightGrid{rows[i/(24*24*24)], rows[i/(24*24)%24], rows[i/24%24], rows[i%24]}
			if peakSightSolved(grid, board) {
				accepted = append(accepted, grid)
			}
		}
		assert.Equal(t, v.Solutions, accepted, "user %d day %s", v.UserID, v.Day)
	}
}

var peakSightToday = PeakSightGrid{{4, 3, 1, 2}, {3, 4, 2, 1}, {2, 1, 4, 3}, {1, 2, 3, 4}}
var peakSightTomorrow = PeakSightGrid{{4, 3, 1, 2}, {1, 2, 4, 3}, {2, 4, 3, 1}, {3, 1, 2, 4}}

func TestPeakSightAcceptsEverySolution(t *testing.T) {
	peakSightFixture(t)
	solutions := []PeakSightGrid{
		{{3, 4, 2, 1}, {4, 1, 3, 2}, {2, 3, 1, 4}, {1, 2, 4, 3}},
		{{3, 4, 2, 1}, {4, 3, 1, 2}, {2, 1, 3, 4}, {1, 2, 4, 3}},
	}
	for i, grid := range solutions {
		s := relicFixture(t)
		view := s.PeakSightViewForDay(43, relicNow, relicDay)
		require.NotNil(t, view)
		a := PeakSightAction{"solve", relicDay, grid}
		done, events, err := s.ApplyPeakSight(a, 43, relicNow, relicDay)
		require.NoError(t, err)
		assert.Equal(t, []Ev{{K: "hero_exp", N: 10, Exp: 10}}, events)
		assert.Equal(t, view.clues(), done.clues())
		assert.Equal(t, &PeakSightReward{Exp: 10}, done.Reward)
		a.Grid = solutions[1-i]
		_, _, err = s.ApplyPeakSight(a, 43, relicNow, relicDay)
		require.ErrorIs(t, err, ErrRequestReused)
		a.RequestID = "other"
		_, _, err = s.ApplyPeakSight(a, 43, relicNow, relicDay)
		require.ErrorIs(t, err, ErrStaleState)
		assert.Len(t, s.Receipts, 1)
		assert.Equal(t, 10., s.Hero.Exp)
	}
}

func TestPeakSightRejectionsDoNotConsumeRequest(t *testing.T) {
	peakSightFixture(t)
	s := relicFixture(t)
	raw, err := s.Encode()
	require.NoError(t, err)
	require.Contains(t, raw, `"schema":23`)
	require.NotContains(t, raw, "peak_sight")
	s, err = ParseSave(raw)
	require.NoError(t, err)
	a := PeakSightAction{"retry", relicDay, peakSightToday}
	duplicateRow, duplicateCol := a.Grid, a.Grid
	duplicateRow[0][0], duplicateRow[1][0] = duplicateRow[1][0], duplicateRow[0][0]
	duplicateCol[0][0], duplicateCol[0][1] = duplicateCol[0][1], duplicateCol[0][0]
	for _, tc := range []struct {
		day  string
		grid PeakSightGrid
		want error
	}{
		{"2024-02-30", a.Grid, ErrAction},
		{"2024-1-1", a.Grid, ErrAction},
		{"2023-12-31", a.Grid, ErrStaleState},
		{"2024-01-02", a.Grid, ErrStaleState},
		{relicDay, PeakSightGrid{{-1}}, ErrAction},
		{relicDay, PeakSightGrid{{5}}, ErrAction},
		{relicDay, PeakSightGrid{}, ErrAction},
		{relicDay, duplicateRow, ErrStaleState},
		{relicDay, duplicateCol, ErrStaleState},
		{relicDay, peakSightTomorrow, ErrStaleState},
	} {
		view, events, err := s.ApplyPeakSight(PeakSightAction{a.RequestID, tc.day, tc.grid}, 42, relicNow, relicDay)
		require.ErrorIs(t, err, tc.want)
		assert.Nil(t, view)
		assert.Empty(t, events)
	}
	after, err := s.Encode()
	require.NoError(t, err)
	assert.Equal(t, raw, after)
	s.Hero.Battle = &HeroBattle{}
	_, _, err = s.ApplyPeakSight(a, 42, relicNow, relicDay)
	require.ErrorIs(t, err, ErrUnavailable)
	s.Hero.Battle = nil
	s.Duels = &DuelBook{Active: &Duel{}}
	_, _, err = s.ApplyPeakSight(a, 42, relicNow, relicDay)
	require.ErrorIs(t, err, ErrUnavailable)
	s.Duels = nil
	s.Hero.Layer = MaxLayer
	s.Hero.Exp = ExpNeed(s.Hero.Realm, MaxLayer)
	_, events, err := s.ApplyPeakSight(a, 42, relicNow, relicDay)
	require.ErrorIs(t, err, ErrItemLimit)
	assert.Empty(t, events)
	assert.Nil(t, s.PeakSight)
	s.Hero.Exp = ExpNeed(s.Hero.Realm, MaxLayer) - 10
	s.Hero.Last -= 60
	require.True(t, s.PeakSightViewForDay(42, relicNow, relicDay).Full)
	_, _, err = s.ApplyPeakSight(a, 42, relicNow, relicDay)
	require.ErrorIs(t, err, ErrItemLimit)
	assert.Empty(t, s.Receipts)
	assert.Equal(t, relicNow-60, s.Hero.Last)
	s.Hero.Last = relicNow
	_, _, err = s.ApplyPeakSight(a, 42, relicNow, relicDay)
	require.NoError(t, err)
	assert.True(t, s.Hero.Bottleneck())
}

func TestPeakSightRejectsActivityClockRollback(t *testing.T) {
	peakSightFixture(t)
	s := relicFixture(t)
	a := PeakSightAction{"solve", relicDay, peakSightToday}
	for _, clock := range []*int64{&s.Seen, &s.Sect.Last, &s.Hero.Last} {
		original := *clock
		*clock = relicNow + 1
		assert.Nil(t, s.PeakSightViewForDay(42, relicNow, relicDay))
		_, events, err := s.ApplyPeakSight(a, 42, relicNow, relicDay)
		require.ErrorIs(t, err, ErrStaleState)
		assert.Empty(t, events)
		assert.Empty(t, s.Receipts)
		assert.Equal(t, relicNow+1, *clock)
		*clock = original
	}
	_, _, err := s.ApplyPeakSight(a, 42, relicNow, relicDay)
	require.NoError(t, err)
}

func TestPeakSightOrdinaryReceiptTTL(t *testing.T) {
	peakSightFixture(t)
	s := relicFixture(t)
	first := PeakSightAction{"daily", relicDay, peakSightToday}
	done, _, err := s.ApplyPeakSight(first, 42, relicNow, relicDay)
	require.NoError(t, err)
	require.NoError(t, s.Admit("expired", "ordinary", relicNow))
	require.NoError(t, s.Admit("live", "ordinary", relicNow+1))

	const now = relicNow + ReceiptTTL
	const day = "2024-01-02"
	s.Hero.Last = now
	next := PeakSightAction{"daily", day, peakSightTomorrow}
	for _, id := range []string{"daily", "live"} {
		next.RequestID = id
		_, _, err = s.ApplyPeakSight(next, 42, now, day)
		require.ErrorIs(t, err, ErrRequestReused)
	}
	next.RequestID = "expired"
	second, _, err := s.ApplyPeakSight(next, 42, now, day)
	require.NoError(t, err)
	assert.Equal(t, 2, second.Solves)
	replay, _, err := s.ApplyPeakSight(first, 42, now, day)
	require.ErrorIs(t, err, ErrReplayed)
	assert.Equal(t, done, replay)
	assert.Equal(t, 20., s.Hero.Exp)
}

func TestPeakSightMidnightArchiveAndReplay(t *testing.T) {
	peakSightFixture(t)

	const before = relicNow + 86399
	const tomorrow = "2024-01-02"

	s := relicFixture(t)
	s.Hero.Last = before
	a := PeakSightAction{"first", relicDay, peakSightToday}
	done, events, err := s.ApplyPeakSight(a, 42, before, relicDay)
	require.NoError(t, err)
	events[0].Exp = 99
	for i := range ReceiptKeep {
		require.NoError(t, s.Admit(strconv.Itoa(i), "other", before))
	}
	require.Len(t, s.PeakSightArchive, 1)
	require.ErrorIs(t, s.Admit("first", "other", before), ErrRequestReused)
	const midnight = before + 1
	next := s.PeakSightViewForDay(42, midnight, tomorrow)
	require.NotNil(t, next)
	assert.Equal(t, tomorrow, next.Day)
	assert.Equal(t, done, next.History)
	assert.NotEqual(t, done.clues(), next.clues())
	b := PeakSightAction{"first", tomorrow, peakSightTomorrow}
	_, _, err = s.ApplyPeakSight(b, 42, midnight, tomorrow)
	require.ErrorIs(t, err, ErrRequestReused)
	b.RequestID = "second"
	second, _, err := s.ApplyPeakSight(b, 42, midnight, tomorrow)
	require.NoError(t, err)
	assert.Equal(t, 2, second.Solves)
	raw, err := s.Encode()
	require.NoError(t, err)
	s, err = ParseSave(raw)
	require.NoError(t, err)
	assert.Equal(t, 23, s.Schema)
	assert.Nil(t, s.PeakSightViewForDay(43, midnight, tomorrow))
	assert.Nil(t, s.PeakSightViewForDay(42, before, relicDay))
	replay, again, err := s.ApplyPeakSight(a, 42, midnight+86399, tomorrow)
	require.ErrorIs(t, err, ErrReplayed)
	assert.Equal(t, done, replay)
	assert.Equal(t, []Ev{{K: "hero_exp", N: 10, Exp: 10}}, again)
	_, _, err = s.ApplyPeakSight(a, 42, midnight+86400, "2024-01-03")
	require.ErrorIs(t, err, ErrStaleState)
	after, err := s.Encode()
	require.NoError(t, err)
	assert.Equal(t, raw, after)
	require.NoError(t, s.Admit("future", "other", midnight+1))
	_, _, err = s.ApplyPeakSight(b, 42, midnight, tomorrow)
	require.ErrorIs(t, err, ErrStaleState)
	require.NoError(t, s.Admit("prune", "other", midnight+2*86400))
	assert.Empty(t, s.PeakSightArchive)
	later := s.PeakSightViewForDay(42, midnight+2*86400, "2024-01-04")
	require.NotNil(t, later)
	assert.Equal(t, 2, later.Solves)
	assert.Nil(t, later.History)
}

func TestPeakSightRotationAndCorruption(t *testing.T) {
	peakSightFixture(t)
	s := relicFixture(t)
	v := s.PeakSightViewForDay(42, relicNow, relicDay)
	require.NotNil(t, v)
	assert.Equal(t, v, s.PeakSightViewForDay(42, relicNow+86399, relicDay))
	assert.NotEqual(t, v, s.PeakSightViewForDay(43, relicNow, relicDay))
	a := PeakSightAction{"signed", relicDay, peakSightToday}
	done, _, err := s.ApplyPeakSight(a, 42, relicNow, relicDay)
	require.NoError(t, err)
	common.CryptoSecret = "peak-replacement"
	assert.Nil(t, s.PeakSightViewForDay(42, relicNow, relicDay))
	t.Setenv("WENDAO_PEAK_SIGHT_PREVIOUS_KEYS", `["peak-sight-test"]`)
	assert.Equal(t, v, relicFixture(t).PeakSightViewForDay(42, relicNow, relicDay))
	assert.Equal(t, done, s.PeakSightViewForDay(42, relicNow, relicDay))
	require.NoError(t, s.Admit("other", "other", relicNow+86400))
	raw, err := s.Encode()
	require.NoError(t, err)
	_, err = ParseSave(raw)
	require.NoError(t, err)
	for _, change := range [][2]string{
		{`"peak_sight":`, `"peak_sight":null,"peak_sight":`},
		{`"peak_sight_archive":`, `"jade_sort_archive":`},
		{`"initial":[`, `"initial":[0,`},
		{`"initial":[0,`, `"initial":[-0,`},
		{`"initial":[0,`, `"initial":[null,`},
		{`"initial":[0,`, `"initial":[1e999,`},
		{`"solves":1`, `"solves":18446744073709551616`},
		{`"grid":[[4,`, `"grid":[[4.0,`},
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
	s.PeakSight.MAC = strings.Repeat("0", 64)
	assert.Nil(t, s.PeakSightViewForDay(42, relicNow+86400, "2024-01-02"))
	t.Setenv("WENDAO_PEAK_SIGHT_PREVIOUS_KEYS", `["peak-sight-test", ""]`)
	assert.Nil(t, relicFixture(t).PeakSightViewForDay(42, relicNow, relicDay))
}

func TestPeakSightRejectsNoncanonicalSaveKeys(t *testing.T) {
	// Go 的 JSON 解码把 Kelvin 符号与 ASCII k 视为同一字段。
	for _, raw := range []string{
		`{"schema":23,"peaK_sight":null}`,
		`{"schema":23,"PEAK_SIGHT_ARCHIVE":null}`,
		`{"schema":23,"receipts":[{"peaK_sight":null}]}`,
		`{"schema":23,"peaK_sight":{"solves":18446744073709551616}}`,
		`{"schema":23,"receipts":[{"peaK_sight":{"initial":[1e999]}}]}`,
	} {
		save, err := ParseSave(raw)
		assert.ErrorIs(t, err, ErrStaleState, raw)
		assert.Nil(t, save, raw)
	}
}
