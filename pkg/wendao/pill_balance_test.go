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
	"math"
	"strconv"
	"strings"
	"testing"
	"testing/synctest"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func pillBalanceFixture(t *testing.T) *Save {
	t.Helper()
	old := common.CryptoSecret
	t.Cleanup(func() { common.CryptoSecret = old })
	common.CryptoSecret = "scales-first"
	t.Setenv(pillBalancePreviousKeys, "")
	return relicFixture(t)
}

func TestPillBalanceDistributionAndTernaryStrategy(t *testing.T) {
	s := pillBalanceFixture(t)
	raw, err := s.Encode()
	require.NoError(t, err)
	require.Contains(t, raw, `"schema":23`)
	require.NotContains(t, raw, "pill_balance")
	var counts, players [9]int
	const samples = 9000
	for id := 1; id <= samples; id++ {
		target := pillBalanceTarget(common.CryptoSecret, id, relicDay)
		counts[target]++
		players[target] = id
	}
	// 固定账号集合和密钥，每个位置期望 1000 次。
	for _, n := range counts {
		assert.InDelta(t, 1000, n, 120, counts)
	}
	offset := map[string]int{"left": 0, "right": 1, "balanced": 2}
	for want, id := range players {
		s, err := ParseSave(raw)
		require.NoError(t, err)
		probe := PillBalanceAction{RequestID: "first", ExpectedDay: relicDay, Left: []int{0, 1, 2}, Right: []int{3, 4, 5}}
		first, events, err := s.ApplyPillBalance(probe, id, relicNow, relicDay)
		require.NoError(t, err)
		assert.Empty(t, events)
		require.Len(t, first.Probes, 1)
		// 只用两次公开读数选丹，不读取私有状态。
		start := 3 * offset[first.Probes[0].Result]
		probe.RequestID, probe.Left, probe.Right = "second", []int{start}, []int{start + 1}
		second, _, err := s.ApplyPillBalance(probe, id, relicNow, relicDay)
		require.NoError(t, err)
		require.Len(t, second.Probes, 2)
		assert.Nil(t, second.Target)
		assert.Nil(t, second.Reward)
		probe.RequestID, probe.Left, probe.Right = "third", []int{0}, []int{8}
		_, _, err = s.ApplyPillBalance(probe, id, relicNow, relicDay)
		require.ErrorIs(t, err, ErrStaleState)
		pick := start + offset[second.Probes[1].Result]
		require.Equal(t, want, pick)
		done, events, err := s.ApplyPillBalance(PillBalanceAction{RequestID: "settle", ExpectedDay: relicDay, Pick: &pick}, id, relicNow, relicDay)
		require.NoError(t, err)
		assert.Equal(t, &want, done.Target)
		assert.Equal(t, &PillBalanceReward{Herb: 6, Exp: 10}, done.Reward)
		assert.Equal(t, []Ev{{K: "res", S: "herb", N: 6}, {K: "hero_exp", N: 10, Exp: 10}}, events)
		assert.Equal(t, done, s.PillBalanceViewForDay(id, relicNow, relicDay))
		assert.Len(t, s.Receipts, 3)
	}
}

func TestPillBalanceRefusesInvalidActionsWithoutSpending(t *testing.T) {
	s := pillBalanceFixture(t)
	for _, a := range []PillBalanceAction{
		{}, {Left: []int{}, Right: []int{}}, {Left: []int{1}}, {Left: []int{0, 1}, Right: []int{2}},
		{Left: []int{1, 1}, Right: []int{2, 3}}, {Left: []int{1, 2}, Right: []int{3, 1}},
		{Left: []int{0}, Right: []int{-1}}, {Left: []int{9}, Right: []int{0}},
		{Left: []int{0, 1, 2, 3, 4}, Right: []int{5, 6, 7, 8, 9}},
		{Pick: new(-1)}, {Pick: new(9)}, {Pick: new(0), Left: []int{}, Right: []int{}},
	} {
		a.ExpectedDay, a.RequestID = relicDay, "probe"
		_, _, err := s.ApplyPillBalance(a, 42, relicNow, relicDay)
		require.ErrorIs(t, err, ErrAction)
	}
	assert.Empty(t, s.Receipts)
	assert.Nil(t, s.PillBalance)
	probe := PillBalanceAction{RequestID: "probe", ExpectedDay: relicDay, Left: []int{0, 1, 2, 3}, Right: []int{4, 5, 6, 7}}
	first, _, err := s.ApplyPillBalance(probe, 42, relicNow, relicDay)
	require.NoError(t, err)
	probe.Left[0] = 8
	first.Probes[0].Right[0] = 8
	_, _, err = s.ApplyPillBalance(probe, 42, relicNow, relicDay)
	require.ErrorIs(t, err, ErrRequestReused)
	probe.RequestID, probe.Left, probe.Right = "swapped", []int{7, 6, 5, 4}, []int{3, 2, 1, 0}
	_, _, err = s.ApplyPillBalance(probe, 42, relicNow, relicDay)
	require.ErrorIs(t, err, ErrStaleState)
	require.Len(t, s.Receipts, 1)
	view := s.PillBalanceViewForDay(42, relicNow, relicDay)
	require.NotNil(t, view)
	assert.Equal(t, []int{0, 1, 2, 3}, view.Probes[0].Left)
	assert.Equal(t, []int{4, 5, 6, 7}, view.Probes[0].Right)
}

func TestPillBalanceRotationArchiveAndReplay(t *testing.T) {
	s := pillBalanceFixture(t)
	target := pillBalanceTarget(common.CryptoSecret, 42, relicDay)
	first := PillBalanceAction{RequestID: "first", ExpectedDay: relicDay, Left: []int{1}, Right: []int{7}}
	firstView, _, err := s.ApplyPillBalance(first, 42, relicNow, relicDay)
	require.NoError(t, err)
	common.CryptoSecret = "scales-next"
	for _, bad := range []string{"", `[""]`, "broken,", `["unknown"]`} {
		t.Setenv(pillBalancePreviousKeys, bad)
		assert.Nil(t, s.PillBalanceViewForDay(42, relicNow, relicDay))
	}
	t.Setenv(pillBalancePreviousKeys, `["scales-first"]`)
	assert.Nil(t, s.PillBalanceViewForDay(43, relicNow, relicDay))
	assert.Equal(t, firstView, s.PillBalanceViewForDay(42, relicNow, relicDay))
	for i := range ReceiptKeep {
		require.NoError(t, s.Admit(strconv.Itoa(i), "other", relicNow))
	}
	require.Len(t, s.PillBalanceArchive, 1)
	second := PillBalanceAction{RequestID: "second", ExpectedDay: relicDay, Left: []int{0}, Right: []int{8}}
	_, _, err = s.ApplyPillBalance(second, 42, relicNow, relicDay)
	require.NoError(t, err)
	miss := PillBalanceAction{RequestID: "reveal", ExpectedDay: relicDay, Pick: new((target + 1) % 9)}
	done, events, err := s.ApplyPillBalance(miss, 42, relicNow, relicDay)
	require.NoError(t, err)
	assert.Equal(t, &target, done.Target)
	assert.Equal(t, &PillBalanceReward{Herb: 1, Exp: 2}, done.Reward)
	require.NoError(t, s.Admit("tomorrow", "other", relicNow+86400))
	require.Len(t, s.PillBalanceArchive, 3)
	raw, err := s.Encode()
	require.NoError(t, err)
	s, err = ParseSave(raw)
	require.NoError(t, err)
	assert.Equal(t, float64(2), s.Hero.Exp)
	assert.Equal(t, Cost{Herb: 1}, s.Sect.Res)
	const tomorrow = "2024-01-02"
	replay, again, err := s.ApplyPillBalance(first, 42, relicNow+2*86400-1, tomorrow)
	require.ErrorIs(t, err, ErrReplayed)
	assert.Equal(t, firstView, replay)
	assert.Empty(t, again)
	replay, again, err = s.ApplyPillBalance(miss, 42, relicNow+2*86400-1, tomorrow)
	require.ErrorIs(t, err, ErrReplayed)
	assert.Equal(t, done, replay)
	assert.Equal(t, events, again)
	miss.Pick = &target
	_, _, err = s.ApplyPillBalance(miss, 42, relicNow+86400, tomorrow)
	require.ErrorIs(t, err, ErrRequestReused)
	assert.ErrorIs(t, s.Admit(first.RequestID, "other", relicNow+86400), ErrRequestReused)
	require.NoError(t, s.Admit("expired", "other", relicNow+2*86400))
	assert.Empty(t, s.PillBalanceArchive)
	_, _, err = s.ApplyPillBalance(first, 42, relicNow+2*86400, "2024-01-03")
	require.ErrorIs(t, err, ErrStaleState)
}

func TestPillBalanceMidnightAndMonotonicClock(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		s := pillBalanceFixture(t)
		const tomorrow = "2024-01-02"
		start := time.Now()
		at := relicNow + 86399
		s.Hero.Last = at
		a := PillBalanceAction{RequestID: "probe", ExpectedDay: relicDay, Left: []int{1}, Right: []int{0}}
		_, _, err := s.ApplyPillBalance(a, 42, at, relicDay)
		require.NoError(t, err)
		<-time.After(time.Second)
		midnight := at + int64(time.Since(start)/time.Second)
		v := s.PillBalanceViewForDay(42, midnight, tomorrow)
		require.NotNil(t, v)
		assert.Equal(t, tomorrow, v.Day)
		assert.Empty(t, v.Probes)
		b := PillBalanceAction{RequestID: "reveal", ExpectedDay: relicDay, Pick: new(0)}
		_, _, err = s.ApplyPillBalance(b, 42, midnight, tomorrow)
		require.ErrorIs(t, err, ErrStaleState)
		b.ExpectedDay = tomorrow
		done, _, err := s.ApplyPillBalance(b, 42, midnight, tomorrow)
		require.NoError(t, err)
		assert.True(t, done.Done)
		assert.Empty(t, done.Probes)
		_, _, err = s.ApplyPillBalance(a, 42, at, relicDay)
		require.ErrorIs(t, err, ErrStaleState)
		require.NoError(t, s.Admit("future", "other", midnight+1))
		assert.Nil(t, s.PillBalanceViewForDay(42, midnight, tomorrow))
	})
}

func TestPillBalanceCapacityDoesNotRevealAnswer(t *testing.T) {
	s := pillBalanceFixture(t)
	for _, fullHerbs := range []bool{true, false} {
		s.Sect.Res.Herb = math.MaxInt - 5
		if !fullHerbs {
			s.Sect.Res.Herb = 0
			s.Hero.Layer = MaxLayer
			s.Hero.Exp = ExpNeed(s.Hero.Realm, MaxLayer) - 10
			s.Hero.Last -= 60
		}
		require.True(t, s.PillBalanceViewForDay(42, relicNow, relicDay).Full)
		for pick := range 9 {
			_, _, err := s.ApplyPillBalance(PillBalanceAction{RequestID: "pick", ExpectedDay: relicDay, Pick: &pick}, 42, relicNow, relicDay)
			require.ErrorIs(t, err, ErrItemLimit)
		}
		assert.Empty(t, s.Receipts)
		assert.Nil(t, s.PillBalance)
	}
}

func TestPillBalanceFailsClosedOnCorruption(t *testing.T) {
	s := pillBalanceFixture(t)
	a := PillBalanceAction{RequestID: "probe", ExpectedDay: relicDay, Left: []int{0}, Right: []int{1}}
	_, _, err := s.ApplyPillBalance(a, 42, relicNow, relicDay)
	require.NoError(t, err)
	raw, err := s.Encode()
	require.NoError(t, err)
	for _, bad := range []string{
		strings.Replace(raw, `"left":[0]`, `"left":[null]`, 1),
		strings.Replace(raw, `"solves":0`, `"solves":0,"solves":0`, 1),
		strings.Replace(raw, `"pill_balance":{`, `"pill_balance":{"target":0,`, 1),
		strings.Replace(raw, `"pill_balance":`, `"PILL_BALANCE":`, 1),
	} {
		require.NotEqual(t, raw, bad)
		_, err := ParseSave(bad)
		require.ErrorIs(t, err, ErrStaleState)
	}
	s.Receipts[0].PillBalance.Action.Left[0] = 2
	assert.Nil(t, s.PillBalanceViewForDay(42, relicNow, relicDay))
	s.Receipts = nil
	assert.Nil(t, s.PillBalanceViewForDay(42, relicNow, relicDay))
}

func TestPillBalanceChainSurvivesUTCWindowRotation(t *testing.T) {
	s := pillBalanceFixture(t)
	for i, day := range []string{"2024-01-01", "2024-01-02", "2024-01-03"} {
		now := relicNow + int64(i)*86400
		s.Hero.Last = now
		probe := PillBalanceAction{RequestID: day + "-probe", ExpectedDay: day, Left: []int{0}, Right: []int{8}}
		_, _, err := s.ApplyPillBalance(probe, 42, now, day)
		require.NoError(t, err)
		settle := PillBalanceAction{RequestID: day + "-settle", ExpectedDay: day, Pick: new(0)}
		done, _, err := s.ApplyPillBalance(settle, 42, now, day)
		require.NoError(t, err)
		raw, err := s.Encode()
		require.NoError(t, err)
		s, err = ParseSave(raw)
		require.NoError(t, err)
		assert.Equal(t, done, s.PillBalanceViewForDay(42, now, day))
		assert.Equal(t, i+1, done.Solves)
	}
	require.Len(t, s.PillBalanceArchive, 2)
	for _, r := range s.PillBalanceArchive {
		assert.Equal(t, "2024-01-02", r.PillBalance.Action.ExpectedDay)
	}
	s.PillBalanceArchive = s.PillBalanceArchive[1:]
	assert.Nil(t, s.PillBalanceViewForDay(42, relicNow+2*86400, "2024-01-03"))
	s.PillBalanceArchive = nil
	assert.Nil(t, s.PillBalanceViewForDay(42, relicNow+2*86400, "2024-01-03"))
}
