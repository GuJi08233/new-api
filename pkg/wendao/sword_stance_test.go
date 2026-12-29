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

func swordStanceWin(v *SwordStanceView, id string) SwordStanceAction {
	picks := make([]int, 5)
	for i, enemy := range v.EnemyStances {
		picks[i] = [5]int{3, 0, 4, 2, 1}[enemy]
	}
	return SwordStanceAction{id, v.Day, picks}
}

func TestSwordStanceFiveElementsAndDailyBoard(t *testing.T) {
	// 对照公开的金木水火土编号验证所有 25 种交锋。
	for pick, defeated := range [5]int{1, 4, 3, 0, 2} {
		a := SwordStanceAction{"test", relicDay, []int{pick, pick, pick, pick, pick}}
		require.True(t, a.Valid())
		var want [5]bool
		want[defeated] = true
		assert.Equal(t, want, a.judge([5]int{0, 1, 2, 3, 4}))
	}
	s := relicFixture(t)
	start := s.SwordStanceViewForDay(42, relicNow, relicDay)
	require.NotNil(t, start)
	assert.ElementsMatch(t, []int{0, 1, 2, 3, 4}, start.EnemyStances[:])
	assert.Equal(t, start, s.SwordStanceViewForDay(42, relicNow+86399, relicDay))
	assert.NotEqual(t, start.EnemyStances, s.SwordStanceViewForDay(43, relicNow, relicDay).EnemyStances)
	assert.NotEqual(t, start.EnemyStances, s.SwordStanceViewForDay(42, relicNow+86400, "2024-01-02").EnemyStances)
}

func TestSwordStanceRetryAndSchema23(t *testing.T) {
	s := relicFixture(t)
	legacy, err := s.Encode()
	require.NoError(t, err)
	require.Contains(t, legacy, `"schema":23`)
	require.NotContains(t, legacy, "sword_stance")
	s, err = ParseSave(legacy)
	require.NoError(t, err)
	v := s.SwordStanceViewForDay(42, relicNow, relicDay)
	require.NotNil(t, v)
	a := swordStanceWin(v, "retry")
	bad := a
	bad.Picks = slices.Clone(a.Picks)
	bad.Picks[0], bad.Picks[3] = bad.Picks[3], bad.Picks[0]
	miss, events, err := s.ApplySwordStance(bad, 42, relicNow, relicDay)
	require.ErrorIs(t, err, ErrSwordStanceRetry)
	require.NotNil(t, miss)
	assert.False(t, miss.Done)
	assert.True(t, miss.Retryable)
	assert.Equal(t, &[5]bool{false, true, true, false, true}, miss.Matches)
	assert.Nil(t, miss.Reward)
	assert.Empty(t, events)
	after, err := s.Encode()
	require.NoError(t, err)
	assert.Equal(t, legacy, after)
	exp, stock := s.Hero.Exp, s.Sect.Res
	got, events, err := s.ApplySwordStance(a, 42, relicNow, relicDay)
	require.NoError(t, err)
	require.True(t, got.Done)
	assert.Equal(t, 1, got.Solves)
	assert.False(t, got.Retryable)
	assert.Equal(t, []Ev{{K: "hero_exp", N: 10, Exp: 10}}, events)
	assert.Equal(t, stock, s.Sect.Res)
	assert.Equal(t, exp+10, s.Hero.Exp)
	a.Picks[0] = bad.Picks[0]
	events[0].Exp = 90
	raw, err := s.Encode()
	require.NoError(t, err)
	s, err = ParseSave(raw)
	require.NoError(t, err)
	assert.Equal(t, 23, s.Schema)
	assert.Equal(t, got, s.SwordStanceViewForDay(42, relicNow, relicDay))
	assert.Nil(t, s.SwordStanceViewForDay(43, relicNow, relicDay))
	_, _, err = s.ApplySwordStance(a, 42, relicNow, relicDay)
	assert.ErrorIs(t, err, ErrRequestReused)
	_, _, err = s.ApplySwordStance(swordStanceWin(v, "other"), 42, relicNow, relicDay)
	assert.ErrorIs(t, err, ErrStaleState)
}

func TestSwordStanceMidnightReplayArchiveExpiryAndRollback(t *testing.T) {
	const now = relicNow + 86399
	const tomorrow = "2024-01-02"
	s := relicFixture(t)
	s.Hero.Last = now
	first := swordStanceWin(s.SwordStanceViewForDay(42, now, relicDay), "first")
	done, events, err := s.ApplySwordStance(first, 42, now, relicDay)
	require.NoError(t, err)
	for i := range ReceiptKeep {
		require.NoError(t, s.Admit("other-"+strconv.Itoa(i), "other", now))
	}
	require.Len(t, s.SwordStanceArchive, 1)
	assert.ErrorIs(t, s.Admit("first", "different", now), ErrRequestReused)
	next := s.SwordStanceViewForDay(42, now+1, tomorrow)
	require.NotNil(t, next)
	assert.False(t, next.Done)
	assert.Equal(t, tomorrow, next.Day)
	assert.Equal(t, done, next.History)
	second := swordStanceWin(next, "second")
	_, _, err = s.ApplySwordStance(second, 42, now, relicDay)
	require.ErrorIs(t, err, ErrStaleState)
	dayTwo, _, err := s.ApplySwordStance(second, 42, now+1, tomorrow)
	require.NoError(t, err)
	assert.Equal(t, 2, dayTwo.Solves)
	raw, err := s.Encode()
	require.NoError(t, err)
	s, err = ParseSave(raw)
	require.NoError(t, err)
	assert.Nil(t, s.SwordStanceViewForDay(42, now, relicDay))
	_, _, err = s.ApplySwordStance(first, 42, now, relicDay)
	require.ErrorIs(t, err, ErrStaleState)
	replay, again, err := s.ApplySwordStance(first, 42, now+86400, tomorrow)
	require.ErrorIs(t, err, ErrReplayed)
	assert.Equal(t, done, replay)
	assert.Equal(t, events, again)
	_, _, err = s.ApplySwordStance(first, 42, now+86401, "2024-01-03")
	require.ErrorIs(t, err, ErrStaleState)
	after, err := s.Encode()
	require.NoError(t, err)
	assert.Equal(t, raw, after)
	require.NoError(t, s.Admit("future", "other", now+2))
	_, _, err = s.ApplySwordStance(second, 42, now+1, tomorrow)
	require.ErrorIs(t, err, ErrStaleState, "only a receipt advanced the clock")
	require.NoError(t, s.Admit("pruned", "other", now+2*86400+1))
	require.Empty(t, s.SwordStanceArchive)
	later := s.SwordStanceViewForDay(42, now+2*86400+1, "2024-01-04")
	require.NotNil(t, later)
	assert.Nil(t, later.History)
	assert.Equal(t, 2, later.Solves)
}

func TestSwordStanceCapacityAndCrossPuzzleID(t *testing.T) {
	s := relicFixture(t)
	a := swordStanceWin(s.SwordStanceViewForDay(42, relicNow, relicDay), "shared")
	s.Hero.Layer = MaxLayer
	s.Hero.Exp = ExpNeed(s.Hero.Realm, MaxLayer) - 10
	s.Hero.Last -= 60
	require.True(t, s.SwordStanceViewForDay(42, relicNow, relicDay).Full)
	_, _, err := s.ApplySwordStance(a, 42, relicNow, relicDay)
	require.ErrorIs(t, err, ErrItemLimit)
	assert.Empty(t, s.Receipts)
	assert.Equal(t, relicNow-60, s.Hero.Last)
	s.Hero.Last = relicNow
	require.NoError(t, s.Admit("shared", "different", relicNow))
	_, _, err = s.ApplySwordStance(a, 42, relicNow, relicDay)
	require.ErrorIs(t, err, ErrRequestReused)
	a.RequestID = "boundary"
	_, _, err = s.ApplySwordStance(a, 42, relicNow, relicDay)
	require.NoError(t, err)
	assert.True(t, s.Hero.Bottleneck())
}

func TestSwordStanceArchiveRejectsCorruption(t *testing.T) {
	s := relicFixture(t)
	a := swordStanceWin(s.SwordStanceViewForDay(42, relicNow, relicDay), "signed")
	done, _, err := s.ApplySwordStance(a, 42, relicNow, relicDay)
	require.NoError(t, err)
	require.NoError(t, s.Admit("other", "other", relicNow+86400))
	raw, err := s.Encode()
	require.NoError(t, err)
	_, err = ParseSave(raw)
	require.NoError(t, err)
	board, err := common.Marshal(done.EnemyStances)
	require.NoError(t, err)
	for _, pair := range [][2]string{
		{`"sword_stance":`, `"SWORD_STANCE":`},
		{`"sword_stance":`, `"sword_stance":null,"sword_stance":`},
		{`"sword_stance_archive":`, `"bell_chime_archive":`},
		{`"sword_stance_archive":`, `"sword_stance_archive":[],"sword_stance_archive":`},
		{`"initial":` + string(board), `"initial":` + strings.TrimSuffix(string(board), "]") + ",0]"},
		{`"exp":10}`, `"exp":10.0000000000000000001}`},
		{`"picks":`, `"picks":null,"picks":`},
		{`"solves":1`, `"solves":2`},
		{`"hero_exp"`, `"res"`},
	} {
		bad := strings.Replace(raw, pair[0], pair[1], 1)
		require.NotEqual(t, raw, bad, pair[0])
		_, err := ParseSave(bad)
		assert.ErrorIs(t, err, ErrStaleState, pair[0])
	}
	s.SwordStanceArchive = nil
	assert.Nil(t, s.SwordStanceViewForDay(42, relicNow+86400, "2024-01-02"))
}
