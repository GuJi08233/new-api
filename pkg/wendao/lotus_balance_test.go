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

func lotusBalanceFixture(t testing.TB) {
	t.Helper()
	old := common.CryptoSecret
	t.Cleanup(func() { common.CryptoSecret = old })
	common.CryptoSecret = "lotus-balance-test"
	t.Setenv("WENDAO_LOTUS_BALANCE_PREVIOUS_KEYS", "")
}

func lotusBalanceTestGrid(mask int) LotusBalanceGrid {
	var grid LotusBalanceGrid
	for i := range 16 {
		grid[i/4][i%4] = mask >> i & 1
	}
	return grid
}

func TestLotusBalancePublicBoardsAndAllPlacements(t *testing.T) {
	raw, err := os.ReadFile("testdata/lotus_balance.json")
	require.NoError(t, err)
	var vectors []struct {
		UserID    int              `json:"userId"`
		Day       string           `json:"day"`
		Initial   LotusBalanceGrid `json:"initial"`
		Solutions []int            `json:"solutions"`
	}
	require.NoError(t, common.Unmarshal(raw, &vectors))
	require.NotEmpty(t, vectors)
	// 两端使用同一份完整解集，最低位对应左上角。包含唯一解、多解和闰日。
	for _, v := range vectors {
		board := lotusBalanceBoard(v.UserID, v.Day, "lotus-balance-test")
		require.Equal(t, v.Initial, board)
		require.NotEmpty(t, v.Solutions)
		var accepted []int
		for mask := range 1 << 16 {
			if lotusBalanceTestGrid(mask).solves(board) {
				accepted = append(accepted, mask)
			}
		}
		assert.Equal(t, v.Solutions, accepted, "user %d day %s", v.UserID, v.Day)
	}
}

func TestLotusBalanceAcceptsEverySolution(t *testing.T) {
	lotusBalanceFixture(t)
	solutions := []int{21450, 22170, 23235, 26010, 27075, 27795}
	for i, mask := range solutions {
		s := relicFixture(t)
		view := s.LotusBalanceViewForDay(8, relicNow, relicDay)
		require.NotNil(t, view)
		a := LotusBalanceAction{"solve", relicDay, lotusBalanceTestGrid(mask)}
		done, events, err := s.ApplyLotusBalance(a, 8, relicNow, relicDay)
		require.NoError(t, err)
		assert.Equal(t, []Ev{{K: "hero_exp", N: 10, Exp: 10}}, events)
		assert.Equal(t, view.Initial, done.Initial)
		assert.Equal(t, &LotusBalanceReward{Exp: 10}, done.Reward)
		a.Grid = lotusBalanceTestGrid(solutions[(i+1)%len(solutions)])
		_, _, err = s.ApplyLotusBalance(a, 8, relicNow, relicDay)
		require.ErrorIs(t, err, ErrRequestReused)
		a.RequestID = "other"
		_, _, err = s.ApplyLotusBalance(a, 8, relicNow, relicDay)
		require.ErrorIs(t, err, ErrStaleState)
		assert.Len(t, s.Receipts, 1)
		assert.Equal(t, 10., s.Hero.Exp)
	}
}

func TestLotusBalanceRejectionsDoNotConsumeRequest(t *testing.T) {
	lotusBalanceFixture(t)
	s := relicFixture(t)
	raw, err := s.Encode()
	require.NoError(t, err)
	require.Contains(t, raw, `"schema":23`)
	require.NotContains(t, raw, "lotus_balance")
	s, err = ParseSave(raw)
	require.NoError(t, err)
	a := LotusBalanceAction{"retry", relicDay, lotusBalanceTestGrid(42300)}
	for _, tc := range []struct {
		day  string
		grid LotusBalanceGrid
		want error
	}{
		{"2024-02-30", a.Grid, ErrAction},
		{"2024-1-1", a.Grid, ErrAction},
		{"2023-12-31", a.Grid, ErrStaleState},
		{"2024-01-02", a.Grid, ErrStaleState},
		{relicDay, LotusBalanceGrid{{-1}}, ErrAction},
		{relicDay, LotusBalanceGrid{{2}}, ErrAction},
		{relicDay, LotusBalanceGrid{}, ErrStaleState},
		// 另一盘合法解不符合提示。交换同列或同行的两个可编辑格，只破坏另一方向的均衡。
		{relicDay, lotusBalanceTestGrid(14700), ErrStaleState},
		{relicDay, lotusBalanceTestGrid(42300 ^ (1<<0 | 1<<8)), ErrStaleState},
		{relicDay, lotusBalanceTestGrid(42300 ^ (1<<8 | 1<<9)), ErrStaleState},
		// 每行每列都恰好两阴两阳且满足固定提示，但有重复行列。
		{relicDay, lotusBalanceTestGrid(49980), ErrStaleState},
	} {
		view, events, err := s.ApplyLotusBalance(LotusBalanceAction{a.RequestID, tc.day, tc.grid}, 42, relicNow, relicDay)
		require.ErrorIs(t, err, tc.want)
		assert.Nil(t, view)
		assert.Empty(t, events)
	}
	after, err := s.Encode()
	require.NoError(t, err)
	assert.Equal(t, raw, after)
	s.Hero.Battle = &HeroBattle{}
	_, _, err = s.ApplyLotusBalance(a, 42, relicNow, relicDay)
	require.ErrorIs(t, err, ErrUnavailable)
	s.Hero.Battle = nil
	s.Duels = &DuelBook{Active: &Duel{}}
	_, _, err = s.ApplyLotusBalance(a, 42, relicNow, relicDay)
	require.ErrorIs(t, err, ErrUnavailable)
	s.Duels = nil
	s.Hero.Layer = MaxLayer
	s.Hero.Exp = ExpNeed(s.Hero.Realm, MaxLayer)
	_, events, err := s.ApplyLotusBalance(a, 42, relicNow, relicDay)
	require.ErrorIs(t, err, ErrItemLimit)
	assert.Empty(t, events)
	assert.Nil(t, s.LotusBalance)
	s.Hero.Exp = ExpNeed(s.Hero.Realm, MaxLayer) - 10
	s.Hero.Last -= 60
	require.True(t, s.LotusBalanceViewForDay(42, relicNow, relicDay).Full)
	_, _, err = s.ApplyLotusBalance(a, 42, relicNow, relicDay)
	require.ErrorIs(t, err, ErrItemLimit)
	assert.Empty(t, s.Receipts)
	assert.Equal(t, relicNow-60, s.Hero.Last)
	s.Hero.Last = relicNow
	_, _, err = s.ApplyLotusBalance(a, 42, relicNow, relicDay)
	require.NoError(t, err)
	assert.True(t, s.Hero.Bottleneck())
}

func TestLotusBalanceRejectsActivityClockRollback(t *testing.T) {
	lotusBalanceFixture(t)
	s := relicFixture(t)
	a := LotusBalanceAction{"solve", relicDay, lotusBalanceTestGrid(42300)}
	for _, clock := range []*int64{&s.Seen, &s.Sect.Last, &s.Hero.Last} {
		original := *clock
		*clock = relicNow + 1
		assert.Nil(t, s.LotusBalanceViewForDay(42, relicNow, relicDay))
		_, events, err := s.ApplyLotusBalance(a, 42, relicNow, relicDay)
		require.ErrorIs(t, err, ErrStaleState)
		assert.Empty(t, events)
		assert.Empty(t, s.Receipts)
		assert.Equal(t, relicNow+1, *clock)
		*clock = original
	}
	_, _, err := s.ApplyLotusBalance(a, 42, relicNow, relicDay)
	require.NoError(t, err)
}

func TestLotusBalanceOrdinaryReceiptTTL(t *testing.T) {
	lotusBalanceFixture(t)
	s := relicFixture(t)
	first := LotusBalanceAction{"daily", relicDay, lotusBalanceTestGrid(42300)}
	done, _, err := s.ApplyLotusBalance(first, 42, relicNow, relicDay)
	require.NoError(t, err)
	require.NoError(t, s.Admit("expired", "ordinary", relicNow))
	require.NoError(t, s.Admit("live", "ordinary", relicNow+1))

	const now = relicNow + ReceiptTTL
	const day = "2024-01-02"
	s.Hero.Last = now
	next := LotusBalanceAction{"daily", day, lotusBalanceTestGrid(14700)}
	for _, id := range []string{"daily", "live"} {
		next.RequestID = id
		_, _, err = s.ApplyLotusBalance(next, 42, now, day)
		require.ErrorIs(t, err, ErrRequestReused)
	}
	next.RequestID = "expired"
	second, _, err := s.ApplyLotusBalance(next, 42, now, day)
	require.NoError(t, err)
	assert.Equal(t, 2, second.Solves)
	replay, _, err := s.ApplyLotusBalance(first, 42, now, day)
	require.ErrorIs(t, err, ErrReplayed)
	assert.Equal(t, done, replay)
	assert.Equal(t, 20., s.Hero.Exp)
}

func TestLotusBalanceMidnightArchiveAndReplay(t *testing.T) {
	lotusBalanceFixture(t)

	const before = relicNow + 86399
	const tomorrow = "2024-01-02"

	s := relicFixture(t)
	s.Hero.Last = before
	a := LotusBalanceAction{"first", relicDay, lotusBalanceTestGrid(42300)}
	done, events, err := s.ApplyLotusBalance(a, 42, before, relicDay)
	require.NoError(t, err)
	events[0].Exp = 99
	for i := range ReceiptKeep {
		require.NoError(t, s.Admit(strconv.Itoa(i), "other", before))
	}
	require.Len(t, s.LotusBalanceArchive, 1)
	require.ErrorIs(t, s.Admit("first", "other", before), ErrRequestReused)
	const midnight = before + 1
	next := s.LotusBalanceViewForDay(42, midnight, tomorrow)
	require.NotNil(t, next)
	assert.Equal(t, tomorrow, next.Day)
	assert.Equal(t, done, next.History)
	assert.NotEqual(t, done.Initial, next.Initial)
	b := LotusBalanceAction{"first", tomorrow, lotusBalanceTestGrid(14700)}
	_, _, err = s.ApplyLotusBalance(b, 42, midnight, tomorrow)
	require.ErrorIs(t, err, ErrRequestReused)
	b.RequestID = "second"
	second, _, err := s.ApplyLotusBalance(b, 42, midnight, tomorrow)
	require.NoError(t, err)
	assert.Equal(t, 2, second.Solves)
	raw, err := s.Encode()
	require.NoError(t, err)
	s, err = ParseSave(raw)
	require.NoError(t, err)
	assert.Equal(t, 23, s.Schema)
	assert.Nil(t, s.LotusBalanceViewForDay(43, midnight, tomorrow))
	assert.Nil(t, s.LotusBalanceViewForDay(42, before, relicDay))
	replay, again, err := s.ApplyLotusBalance(a, 42, midnight+86399, tomorrow)
	require.ErrorIs(t, err, ErrReplayed)
	assert.Equal(t, done, replay)
	assert.Equal(t, []Ev{{K: "hero_exp", N: 10, Exp: 10}}, again)
	_, _, err = s.ApplyLotusBalance(a, 42, midnight+86400, "2024-01-03")
	require.ErrorIs(t, err, ErrStaleState)
	after, err := s.Encode()
	require.NoError(t, err)
	assert.Equal(t, raw, after)
	require.NoError(t, s.Admit("future", "other", midnight+1))
	_, _, err = s.ApplyLotusBalance(b, 42, midnight, tomorrow)
	require.ErrorIs(t, err, ErrStaleState)
	require.NoError(t, s.Admit("prune", "other", midnight+2*86400))
	assert.Empty(t, s.LotusBalanceArchive)
	later := s.LotusBalanceViewForDay(42, midnight+2*86400, "2024-01-04")
	require.NotNil(t, later)
	assert.Equal(t, 2, later.Solves)
	assert.Nil(t, later.History)
}

func TestLotusBalanceRotationAndCorruption(t *testing.T) {
	lotusBalanceFixture(t)
	s := relicFixture(t)
	v := s.LotusBalanceViewForDay(42, relicNow, relicDay)
	require.NotNil(t, v)
	assert.Equal(t, v, s.LotusBalanceViewForDay(42, relicNow+86399, relicDay))
	assert.NotEqual(t, v, s.LotusBalanceViewForDay(43, relicNow, relicDay))
	a := LotusBalanceAction{"signed", relicDay, lotusBalanceTestGrid(42300)}
	done, _, err := s.ApplyLotusBalance(a, 42, relicNow, relicDay)
	require.NoError(t, err)
	common.CryptoSecret = "lotus-replacement"
	assert.Nil(t, s.LotusBalanceViewForDay(42, relicNow, relicDay))
	t.Setenv("WENDAO_LOTUS_BALANCE_PREVIOUS_KEYS", `["lotus-balance-test"]`)
	assert.Equal(t, v, relicFixture(t).LotusBalanceViewForDay(42, relicNow, relicDay))
	assert.Equal(t, done, s.LotusBalanceViewForDay(42, relicNow, relicDay))
	require.NoError(t, s.Admit("other", "other", relicNow+86400))
	raw, err := s.Encode()
	require.NoError(t, err)
	_, err = ParseSave(raw)
	require.NoError(t, err)
	for _, change := range [][2]string{
		{`"lotus_balance":`, `"lotus_balance":null,"lotus_balance":`},
		{`"lotus_balance_archive":`, `"jade_sort_archive":`},
		{`"initial":[`, `"initial":[0,`},
		{`"grid":[[`, `"grid":[[null,`},
		{`"grid":`, `"grid":[],"grid":`},
		{`"hero_exp"`, `"res"`},
		{`"initial":[-1`, `"initial":[1e999`},
		{`"solves":1`, `"solves":9223372036854775808`},
		{`"exp":10`, `"exp":1e999`},
		{`"initial":[-1,-1,1`, `"initial":[-1,-1,-0`},
		{`"rep":0,"exp":10`, `"rep":0,"exp":10.0000000000000001`},
	} {
		bad := strings.Replace(raw, change[0], change[1], 1)
		require.NotEqual(t, raw, bad)
		_, err = ParseSave(bad)
		assert.ErrorIs(t, err, ErrStaleState, change[0])
	}
	s.LotusBalance.MAC = strings.Repeat("0", 64)
	assert.Nil(t, s.LotusBalanceViewForDay(42, relicNow+86400, "2024-01-02"))
	t.Setenv("WENDAO_LOTUS_BALANCE_PREVIOUS_KEYS", `["lotus-balance-test", ""]`)
	assert.Nil(t, relicFixture(t).LotusBalanceViewForDay(42, relicNow, relicDay))
}
