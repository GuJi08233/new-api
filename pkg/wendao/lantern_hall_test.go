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

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func lanternHallFixture(t testing.TB) {
	t.Helper()
	old := common.CryptoSecret
	t.Cleanup(func() { common.CryptoSecret = old })
	common.CryptoSecret = "lantern-hall-test"
	t.Setenv("WENDAO_LANTERN_HALL_PREVIOUS_KEYS", "")
}

func lanternHallTestGrid(mask int) LanternHallGrid {
	var grid LanternHallGrid
	for i := range 16 {
		grid[i/4][i%4] = mask >> i & 1
	}
	return grid
}

func TestLanternHallPublicBoardsAndAllPlacements(t *testing.T) {
	raw, err := os.ReadFile("testdata/lantern_hall.json")
	require.NoError(t, err)
	var vectors []struct {
		UserID    int     `json:"userId"`
		Day       string  `json:"day"`
		Initial   [16]int `json:"initial"`
		Solutions []int   `json:"solutions"`
	}
	require.NoError(t, common.Unmarshal(raw, &vectors))
	require.NotEmpty(t, vectors)
	// 两端使用同一份完整解集，最低位对应左上角。包含墙上点灯、隔墙、交叉光束及 0..4 提示。
	for _, v := range vectors {
		board := lanternHallBoard(v.UserID, v.Day, "lantern-hall-test")
		require.Equal(t, v.Initial, board)
		require.NotEmpty(t, v.Solutions)
		var accepted []int
		for mask := range 1 << 16 {
			if lanternHallTestGrid(mask).solves(board) {
				accepted = append(accepted, mask)
			}
		}
		assert.Equal(t, v.Solutions, accepted, "user %d day %s", v.UserID, v.Day)
	}
}

func TestLanternHallAcceptsEverySolution(t *testing.T) {
	lanternHallFixture(t)
	solutions := []LanternHallGrid{lanternHallTestGrid(37464), lanternHallTestGrid(37522)}
	for i, grid := range solutions {
		s := relicFixture(t)
		view := s.LanternHallViewForDay(8, relicNow, relicDay)
		require.NotNil(t, view)
		a := LanternHallAction{"solve", relicDay, grid}
		done, events, err := s.ApplyLanternHall(a, 8, relicNow, relicDay)
		require.NoError(t, err)
		assert.Equal(t, []Ev{{K: "hero_exp", N: 10, Exp: 10}}, events)
		assert.Equal(t, view.Initial, done.Initial)
		assert.Equal(t, &LanternHallReward{Exp: 10}, done.Reward)
		a.Grid = solutions[1-i]
		_, _, err = s.ApplyLanternHall(a, 8, relicNow, relicDay)
		require.ErrorIs(t, err, ErrRequestReused)
		a.RequestID = "other"
		_, _, err = s.ApplyLanternHall(a, 8, relicNow, relicDay)
		require.ErrorIs(t, err, ErrStaleState)
		assert.Len(t, s.Receipts, 1)
		assert.Equal(t, 10., s.Hero.Exp)
	}
}

func TestLanternHallRejectionsDoNotConsumeRequest(t *testing.T) {
	lanternHallFixture(t)
	s := relicFixture(t)
	raw, err := s.Encode()
	require.NoError(t, err)
	require.Contains(t, raw, `"schema":23`)
	require.NotContains(t, raw, "lantern_hall")
	s, err = ParseSave(raw)
	require.NoError(t, err)
	a := LanternHallAction{"retry", relicDay, lanternHallTestGrid(41993)}
	for _, tc := range []struct {
		day  string
		grid LanternHallGrid
		want error
	}{
		{"2024-02-30", a.Grid, ErrAction},
		{"2024-1-1", a.Grid, ErrAction},
		{"2023-12-31", a.Grid, ErrStaleState},
		{"2024-01-02", a.Grid, ErrStaleState},
		{relicDay, LanternHallGrid{{-1}}, ErrAction},
		{relicDay, LanternHallGrid{{2}}, ErrAction},
		{relicDay, LanternHallGrid{}, ErrStaleState},
		// 在黑墙点灯、移去唯一光源、增加互照灯。
		{relicDay, lanternHallTestGrid(41993 | 1<<2), ErrStaleState},
		{relicDay, lanternHallTestGrid(41993 ^ 1), ErrStaleState},
		{relicDay, lanternHallTestGrid(41993 | 1<<1), ErrStaleState},
	} {
		view, events, err := s.ApplyLanternHall(LanternHallAction{a.RequestID, tc.day, tc.grid}, 43, relicNow, relicDay)
		require.ErrorIs(t, err, tc.want)
		assert.Nil(t, view)
		assert.Empty(t, events)
	}
	after, err := s.Encode()
	require.NoError(t, err)
	assert.Equal(t, raw, after)
	s.Hero.Battle = &HeroBattle{}
	_, _, err = s.ApplyLanternHall(a, 43, relicNow, relicDay)
	require.ErrorIs(t, err, ErrUnavailable)
	s.Hero.Battle = nil
	s.Duels = &DuelBook{Active: &Duel{}}
	_, _, err = s.ApplyLanternHall(a, 43, relicNow, relicDay)
	require.ErrorIs(t, err, ErrUnavailable)
	s.Duels = nil
	s.Hero.Layer = MaxLayer
	s.Hero.Exp = ExpNeed(s.Hero.Realm, MaxLayer)
	_, events, err := s.ApplyLanternHall(a, 43, relicNow, relicDay)
	require.ErrorIs(t, err, ErrItemLimit)
	assert.Empty(t, events)
	assert.Nil(t, s.LanternHall)
	s.Hero.Exp = ExpNeed(s.Hero.Realm, MaxLayer) - 10
	s.Hero.Last -= 60
	require.True(t, s.LanternHallViewForDay(43, relicNow, relicDay).Full)
	_, _, err = s.ApplyLanternHall(a, 43, relicNow, relicDay)
	require.ErrorIs(t, err, ErrItemLimit)
	assert.Empty(t, s.Receipts)
	assert.Equal(t, relicNow-60, s.Hero.Last)
	s.Hero.Last = relicNow
	_, _, err = s.ApplyLanternHall(a, 43, relicNow, relicDay)
	require.NoError(t, err)
	assert.True(t, s.Hero.Bottleneck())
}

func TestLanternHallRejectsActivityClockRollback(t *testing.T) {
	lanternHallFixture(t)
	s := relicFixture(t)
	a := LanternHallAction{"solve", relicDay, lanternHallTestGrid(8340)}
	for _, clock := range []*int64{&s.Seen, &s.Sect.Last, &s.Hero.Last} {
		original := *clock
		*clock = relicNow + 1
		assert.Nil(t, s.LanternHallViewForDay(42, relicNow, relicDay))
		_, events, err := s.ApplyLanternHall(a, 42, relicNow, relicDay)
		require.ErrorIs(t, err, ErrStaleState)
		assert.Empty(t, events)
		assert.Empty(t, s.Receipts)
		assert.Equal(t, relicNow+1, *clock)
		*clock = original
	}
	_, _, err := s.ApplyLanternHall(a, 42, relicNow, relicDay)
	require.NoError(t, err)
}

func TestLanternHallOrdinaryReceiptTTL(t *testing.T) {
	lanternHallFixture(t)
	s := relicFixture(t)
	first := LanternHallAction{"daily", relicDay, lanternHallTestGrid(8340)}
	done, _, err := s.ApplyLanternHall(first, 42, relicNow, relicDay)
	require.NoError(t, err)
	require.NoError(t, s.Admit("expired", "ordinary", relicNow))
	require.NoError(t, s.Admit("live", "ordinary", relicNow+1))

	const now = relicNow + ReceiptTTL
	const day = "2024-01-02"
	s.Hero.Last = now
	next := LanternHallAction{"daily", day, lanternHallTestGrid(536)}
	for _, id := range []string{"daily", "live"} {
		next.RequestID = id
		_, _, err = s.ApplyLanternHall(next, 42, now, day)
		require.ErrorIs(t, err, ErrRequestReused)
	}
	next.RequestID = "expired"
	second, _, err := s.ApplyLanternHall(next, 42, now, day)
	require.NoError(t, err)
	assert.Equal(t, 2, second.Solves)
	replay, _, err := s.ApplyLanternHall(first, 42, now, day)
	require.ErrorIs(t, err, ErrReplayed)
	assert.Equal(t, done, replay)
	assert.Equal(t, 20., s.Hero.Exp)
}

func TestLanternHallMidnightArchiveAndReplay(t *testing.T) {
	lanternHallFixture(t)

	const before = relicNow + 86399
	const tomorrow = "2024-01-02"

	s := relicFixture(t)
	s.Hero.Last = before
	a := LanternHallAction{"first", relicDay, lanternHallTestGrid(8340)}
	done, events, err := s.ApplyLanternHall(a, 42, before, relicDay)
	require.NoError(t, err)
	events[0].Exp = 99
	for i := range ReceiptKeep {
		require.NoError(t, s.Admit(strconv.Itoa(i), "other", before))
	}
	require.Len(t, s.LanternHallArchive, 1)
	require.ErrorIs(t, s.Admit("first", "other", before), ErrRequestReused)
	const midnight = before + 1
	next := s.LanternHallViewForDay(42, midnight, tomorrow)
	require.NotNil(t, next)
	assert.Equal(t, tomorrow, next.Day)
	assert.Equal(t, done, next.History)
	assert.NotEqual(t, done.Initial, next.Initial)
	b := LanternHallAction{"first", tomorrow, lanternHallTestGrid(536)}
	_, _, err = s.ApplyLanternHall(b, 42, midnight, tomorrow)
	require.ErrorIs(t, err, ErrRequestReused)
	b.RequestID = "second"
	second, _, err := s.ApplyLanternHall(b, 42, midnight, tomorrow)
	require.NoError(t, err)
	assert.Equal(t, 2, second.Solves)
	raw, err := s.Encode()
	require.NoError(t, err)
	s, err = ParseSave(raw)
	require.NoError(t, err)
	assert.Equal(t, 23, s.Schema)
	assert.Nil(t, s.LanternHallViewForDay(43, midnight, tomorrow))
	assert.Nil(t, s.LanternHallViewForDay(42, before, relicDay))
	replay, again, err := s.ApplyLanternHall(a, 42, midnight+86399, tomorrow)
	require.ErrorIs(t, err, ErrReplayed)
	assert.Equal(t, done, replay)
	assert.Equal(t, []Ev{{K: "hero_exp", N: 10, Exp: 10}}, again)
	_, _, err = s.ApplyLanternHall(a, 42, midnight+86400, "2024-01-03")
	require.ErrorIs(t, err, ErrStaleState)
	after, err := s.Encode()
	require.NoError(t, err)
	assert.Equal(t, raw, after)
	require.NoError(t, s.Admit("future", "other", midnight+1))
	_, _, err = s.ApplyLanternHall(b, 42, midnight, tomorrow)
	require.ErrorIs(t, err, ErrStaleState)
	require.NoError(t, s.Admit("prune", "other", midnight+2*86400))
	assert.Empty(t, s.LanternHallArchive)
	later := s.LanternHallViewForDay(42, midnight+2*86400, "2024-01-04")
	require.NotNil(t, later)
	assert.Equal(t, 2, later.Solves)
	assert.Nil(t, later.History)
}

func TestLanternHallRotationAndCorruption(t *testing.T) {
	lanternHallFixture(t)
	s := relicFixture(t)
	v := s.LanternHallViewForDay(42, relicNow, relicDay)
	require.NotNil(t, v)
	assert.Equal(t, v, s.LanternHallViewForDay(42, relicNow+86399, relicDay))
	assert.NotEqual(t, v, s.LanternHallViewForDay(43, relicNow, relicDay))
	a := LanternHallAction{"signed", relicDay, lanternHallTestGrid(8340)}
	done, _, err := s.ApplyLanternHall(a, 42, relicNow, relicDay)
	require.NoError(t, err)
	common.CryptoSecret = "lantern-replacement"
	assert.Nil(t, s.LanternHallViewForDay(42, relicNow, relicDay))
	t.Setenv("WENDAO_LANTERN_HALL_PREVIOUS_KEYS", `["lantern-hall-test"]`)
	assert.Equal(t, v, relicFixture(t).LanternHallViewForDay(42, relicNow, relicDay))
	assert.Equal(t, done, s.LanternHallViewForDay(42, relicNow, relicDay))
	require.NoError(t, s.Admit("other", "other", relicNow+86400))
	raw, err := s.Encode()
	require.NoError(t, err)
	_, err = ParseSave(raw)
	require.NoError(t, err)
	for _, change := range [][2]string{
		{`"lantern_hall":`, `"lantern_hall":null,"lantern_hall":`},
		{`"lantern_hall_archive":`, `"jade_sort_archive":`},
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
	s.LanternHall.MAC = strings.Repeat("0", 64)
	assert.Nil(t, s.LanternHallViewForDay(42, relicNow+86400, "2024-01-02"))
	t.Setenv("WENDAO_LANTERN_HALL_PREVIOUS_KEYS", `["lantern-hall-test", ""]`)
	assert.Nil(t, relicFixture(t).LanternHallViewForDay(42, relicNow, relicDay))
}
