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
	"slices"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// 按坐标计算十字，独立枚举全部 2^9 个点击子集。每个起局恰出现一次即满秩。
func lampSolutions(t *testing.T) [512][]int {
	t.Helper()
	var table [512][]int
	for subset := range table {
		taps := []int{}
		initial := 511
		for i := range 9 {
			if subset&(1<<i) == 0 {
				continue
			}
			taps = append(taps, i)
			for j := range 9 {
				if math.Abs(float64(i/3-j/3))+math.Abs(float64(i%3-j%3)) <= 1 {
					initial ^= 1 << j
				}
			}
		}
		require.Nil(t, table[initial], "duplicate initial mask %d", initial)
		table[initial] = taps
		require.Equal(t, 511, tapLamps(initial, taps))
	}
	return table
}

func TestHeartLampThousandDaysAllTiers(t *testing.T) {
	old := common.CryptoSecret
	t.Cleanup(func() { common.CryptoSecret = old })
	common.CryptoSecret = "heart-lamp-1000"
	solutions := lampSolutions(t)
	legacy, err := relicFixture(t).Encode()
	require.NoError(t, err)
	require.Contains(t, legacy, `"schema":23`)
	require.NotContains(t, legacy, "heart_lamp")
	pars := map[int]bool{}
	for _, tc := range []struct {
		tier   string
		extra  []int
		reward HeartLampReward
	}{
		{"supreme", nil, HeartLampReward{36, 18, 36}},
		{"refined", []int{8, 8}, HeartLampReward{24, 12, 24}},
		{"steady", []int{0, 0, 4, 4}, HeartLampReward{12, 6, 12}},
	} {
		s, err := ParseSave(legacy)
		require.NoError(t, err)
		for offset := range 1000 {
			now := relicNow + int64(offset)*86400
			day := time.Unix(now, 0).UTC().Format(time.DateOnly)
			board := s.HeartLampView(42, now)
			require.NotNil(t, board, day)
			require.False(t, board.Done)
			require.Equal(t, day, board.Day)
			require.Equal(t, offset, board.Solves)
			require.Zero(t, board.ProbesUsed)
			require.Equal(t, board, s.HeartLampView(42, now+86399))
			solution := solutions[board.InitialMask]
			require.Len(t, solution, board.Par)
			require.Contains(t, []int{3, 4, 5}, board.Par)
			pars[board.Par] = true
			taps := append(slices.Clone(tc.extra), solution...)
			slices.Reverse(taps)
			a := HeartLampAction{RequestID: "lamp-" + day, ExpectedDay: day, Taps: taps}
			before := s.Sect.Res
			result, _, err := s.ApplyHeartLamp(a, 42, now, day)
			require.NoError(t, err, day)
			require.True(t, result.Done)
			require.Equal(t, tc.tier, result.Tier)
			require.Equal(t, offset+1, result.Solves)
			require.Equal(t, before.Stone+tc.reward.Stone, s.Sect.Res.Stone)
			require.Equal(t, before.Herb+tc.reward.Herb, s.Sect.Res.Herb)
			require.Equal(t, tc.reward.Stone, result.Reward.Stone)
			require.Equal(t, tc.reward.Herb, result.Reward.Herb)
			require.True(t, result.Reward.Exp >= 0 && result.Reward.Exp <= tc.reward.Exp)
			if offset == 0 {
				require.Equal(t, tc.reward, *result.Reward)
			}
			for i, at := range []int{1, 5, 15} {
				require.Equal(t, ArrayMilestone{At: at, Lit: offset+1 >= at}, result.Milestones[i])
			}
			require.Equal(t, result, s.HeartLampView(42, now))
		}
		raw, err := s.Encode()
		require.NoError(t, err)
		s, err = ParseSave(raw)
		require.NoError(t, err)
		require.NoError(t, s.Admit("expire", "other", relicNow+1002*86400))
		assert.Empty(t, s.HeartLampArchive)
		assert.Equal(t, 1000, s.HeartLampView(42, relicNow+1002*86400).Solves)
	}
	assert.Len(t, pars, 3)
}

func TestHeartLampProbeGradesArchiveRedaction(t *testing.T) {
	solutions := lampSolutions(t)
	for _, tc := range []struct {
		n     int
		extra int
		tier  string
	}{
		{1, 0, "refined"}, {1, 2, "refined"}, {1, 4, "steady"}, {2, 0, "steady"}, {3, 0, "steady"},
	} {
		s := relicFixture(t)
		v := s.HeartLampView(5, relicNow)
		solution := solutions[v.InitialMask]
		hints := []int{}
		first := HeartLampAction{"p0", relicDay, nil}
		for i := range tc.n {
			a := HeartLampAction{"p" + strconv.Itoa(i), relicDay, nil}
			probe, events, err := s.ApplyHeartLamp(a, 5, relicNow, relicDay)
			require.NoError(t, err)
			assert.Empty(t, events)
			assert.Empty(t, s.Sect.Res)
			require.Len(t, probe.Hints, 1)
			assert.Contains(t, solution, probe.Hints[0])
			assert.NotContains(t, hints, probe.Hints[0])
			hints = append(hints, probe.Hints[0])
			probe.Hints[0] = -1
			assert.Equal(t, hints, s.HeartLampView(5, relicNow).Hints)
			replay, _, err := s.ApplyHeartLamp(first, 5, relicNow, relicDay)
			require.ErrorIs(t, err, ErrReplayed)
			assert.Equal(t, hints[:1], replay.Hints)
			assert.Equal(t, 1, replay.ProbesUsed)
		}
		if tc.n == 3 {
			_, _, err := s.ApplyHeartLamp(HeartLampAction{"p3", relicDay, nil}, 5, relicNow, relicDay)
			assert.ErrorIs(t, err, ErrStaleState)
			assert.Nil(t, s.Receipt("p3"))
		}
		// 第一张照影先进入归档，最后一张仍在通用窗口。
		for i := range ReceiptKeep - 1 {
			require.NoError(t, s.Admit("other"+strconv.Itoa(i), "other", relicNow))
		}
		a := HeartLampAction{"won", relicDay, append(make([]int, tc.extra), solution...)}
		got, events, err := s.ApplyHeartLamp(a, 5, relicNow, relicDay)
		require.NoError(t, err)
		assert.Equal(t, tc.tier, got.Tier)
		assert.Equal(t, tc.n, got.ProbesUsed)
		assert.Empty(t, got.Hints)
		assert.Equal(t, got, s.HeartLampView(5, relicNow))
		assert.ErrorIs(t, s.Admit(first.RequestID, "other", relicNow), ErrRequestReused)
		reused := first
		reused.Taps = solution
		_, _, err = s.ApplyHeartLamp(reused, 5, relicNow, relicDay)
		assert.ErrorIs(t, err, ErrRequestReused)
		for i := range ReceiptKeep {
			require.NoError(t, s.Admit("more"+strconv.Itoa(i), "other", relicNow))
		}
		require.Len(t, s.HeartLampArchive, tc.n+1)
		raw, err := s.Encode()
		require.NoError(t, err)
		s, err = ParseSave(raw)
		require.NoError(t, err)
		for _, now := range []int64{relicNow, relicNow + 2*86400 - 1} {
			day := time.Unix(now, 0).UTC().Format(time.DateOnly)
			replay, ev, err := s.ApplyHeartLamp(first, 5, now, day)
			require.ErrorIs(t, err, ErrReplayed)
			assert.Empty(t, ev)
			assert.Empty(t, replay.Hints)
			assert.Empty(t, replay.Tier)
			assert.Nil(t, replay.Reward)
			assert.False(t, replay.Done)
			assert.Zero(t, replay.Solves)
			settled, ev, err := s.ApplyHeartLamp(a, 5, now, day)
			require.ErrorIs(t, err, ErrReplayed)
			assert.Equal(t, got, settled)
			assert.Equal(t, events, ev)
		}
		_, _, err = s.ApplyHeartLamp(a, 5, relicNow+2*86400, "2024-01-03")
		assert.ErrorIs(t, err, ErrStaleState)
		assert.Equal(t, 1, s.HeartLamp.Solves)
	}
}

func TestHeartLampFullBeforeSimulationAndAdmit(t *testing.T) {
	s := relicFixture(t)
	solution := lampSolutions(t)[s.HeartLampView(1, relicNow).InitialMask]
	require.NoError(t, s.Admit("old", "other", relicNow-3*86400))
	for _, stock := range []Cost{{Stone: math.MaxInt - 35}, {Herb: math.MaxInt - 17}} {
		s.Sect.Res = stock
		before, err := s.Encode()
		require.NoError(t, err)
		require.True(t, s.HeartLampView(1, relicNow).Full)
		for _, taps := range [][]int{nil, {1}, solution, append([]int{0, 0}, solution...), append([]int{2, 2, 1, 1}, solution...)} {
			_, _, err := s.ApplyHeartLamp(HeartLampAction{"retry", relicDay, taps}, 1, relicNow, relicDay)
			require.ErrorIs(t, err, ErrItemLimit)
			assert.Nil(t, s.Receipt("retry"))
		}
		after, err := s.Encode()
		require.NoError(t, err)
		assert.Equal(t, before, after)
	}
	s.Sect.Res = Cost{Stone: math.MaxInt - 36, Herb: math.MaxInt - 18}
	s.Hero.Layer = MaxLayer
	s.Hero.Exp = ExpNeed(s.Hero.Realm, MaxLayer) - 0.5
	_, _, err := s.ApplyHeartLamp(HeartLampAction{"retry", relicDay, []int{1}}, 1, relicNow, relicDay)
	require.ErrorIs(t, err, ErrAction)
	assert.Nil(t, s.Receipt("retry"))
	v, _, err := s.ApplyHeartLamp(HeartLampAction{"retry", relicDay, solution}, 1, relicNow, relicDay)
	require.NoError(t, err)
	assert.Equal(t, 0.5, v.Reward.Exp)
	assert.True(t, s.Hero.Bottleneck())
	assert.Equal(t, Cost{Stone: math.MaxInt, Herb: math.MaxInt}, s.Sect.Res)
}

func TestHeartLampTamperAndClock(t *testing.T) {
	s := relicFixture(t)
	probe := HeartLampAction{"look", relicDay, nil}
	v, _, err := s.ApplyHeartLamp(probe, 1, relicNow, relicDay)
	require.NoError(t, err)
	win := HeartLampAction{"win", relicDay, lampSolutions(t)[v.InitialMask]}
	_, _, err = s.ApplyHeartLamp(win, 1, relicNow, relicDay)
	require.NoError(t, err)
	assert.Nil(t, s.HeartLampView(2, relicNow))
	assert.Nil(t, s.HeartLampView(1, relicNow-1))
	assert.Nil(t, s.HeartLampViewForDay(1, relicNow, "2023-12-31"))
	for i := range ReceiptKeep {
		require.NoError(t, s.Admit("other"+strconv.Itoa(i), "other", relicNow))
	}
	raw, err := s.Encode()
	require.NoError(t, err)
	for name, mutate := range map[string]func(*Save){
		"orphan":        func(s *Save) { s.HeartLamp = nil },
		"progress":      func(s *Save) { s.HeartLamp.Solves++ },
		"head":          func(s *Save) { s.HeartLamp.Head = s.HeartLampArchive[0].HeartLampMAC },
		"probe removed": func(s *Save) { s.HeartLampArchive = s.HeartLampArchive[1:] },
		"duplicate":     func(s *Save) { s.Receipts = append(s.Receipts, s.HeartLampArchive[0]) },
		"shared id in window": func(s *Save) {
			s.Receipts[0].Id = probe.RequestID
		},
		"shared id in another archive": func(s *Save) {
			s.RelicDigArchive = []Receipt{{Id: probe.RequestID, At: relicNow, Sum: "other"}}
		},
		"wrong archive": func(s *Save) { s.SpiritGraftArchive = s.HeartLampArchive; s.HeartLampArchive = nil },
		"event":         func(s *Save) { s.HeartLampArchive[1].HeartLampEvents[0].N++ },
		"reward":        func(s *Save) { s.HeartLampArchive[1].HeartLamp.Reward.Exp-- },
		"action":        func(s *Save) { s.HeartLampArchive[1].HeartLamp.Action.Taps[0] = 9 },
		"probe count":   func(s *Save) { s.HeartLampArchive[0].HeartLamp.ProbesUsed = 4 },
		"future":        func(s *Save) { s.HeartLampArchive[0].At++ },
		"disguised future": func(s *Save) {
			r := &s.HeartLampArchive[0]
			r.At -= 86400 * 3
			r.HeartLamp.Action.ExpectedDay = "2024-01-03"
		},
		"receipt MAC":  func(s *Save) { s.HeartLampArchive[1].HeartLampMAC = s.HeartLamp.MAC },
		"future seen":  func(s *Save) { s.Seen = relicNow + 1 },
		"future lamp":  func(s *Save) { s.HeartLamp.Day = "2024-01-02" },
		"future hero":  func(s *Save) { s.Hero.Day = "2024-01-02" },
		"future daily": func(s *Save) { s.Sect.Daily.Day = "2024-01-02" },
	} {
		t.Run(name, func(t *testing.T) {
			save, err := ParseSave(raw)
			require.NoError(t, err)
			mutate(save)
			assert.Nil(t, save.HeartLampViewForDay(1, relicNow, relicDay))
			_, _, err = save.ApplyHeartLamp(probe, 1, relicNow, relicDay)
			assert.ErrorIs(t, err, ErrStaleState)
		})
	}
	for _, pair := range [][2]string{
		{`"heart_lamp_archive":`, `"heart_lamp_archive":[],"heart_lamp_archive":`},
		{`"probes_used":1`, `"probes_used":1,"probes_used":1`},
		{`"heart_lamp_mac":`, `"HEART_LAMP_MAC":`},
		{`"heart_lamp":{`, `"heart_lamp":{"alien":0,`},
		{`"k":"res"`, `"k":"res","exp":0`},
		{`,"solves":0`, ``},
		{`"request_id":"look"`, `"request_id":"look","taps":null`},
	} {
		damaged := strings.Replace(raw, pair[0], pair[1], 1)
		require.NotEqual(t, raw, damaged)
		_, err := ParseSave(damaged)
		assert.ErrorIs(t, err, ErrStaleState, pair[0])
	}
}

func TestHeartLampYesterdayChainAndExpiry(t *testing.T) {
	s := relicFixture(t)
	solution := lampSolutions(t)[s.HeartLampView(1, relicNow).InitialMask]
	_, _, err := s.ApplyHeartLamp(HeartLampAction{"yesterday", relicDay, solution}, 1, relicNow, relicDay)
	require.NoError(t, err)
	today := HeartLampAction{"today", "2024-01-02", nil}
	probe, _, err := s.ApplyHeartLamp(today, 1, relicNow+86400, today.ExpectedDay)
	require.NoError(t, err)
	require.Len(t, s.HeartLampArchive, 1)
	require.Equal(t, 1, probe.Solves)
	archive := s.HeartLampArchive
	s.HeartLampArchive = nil
	assert.Nil(t, s.HeartLampView(1, relicNow+86400), "yesterday's settlement is still required")
	s.HeartLampArchive = archive
	require.NoError(t, s.Admit("other", "other", relicNow+2*86400))
	require.Len(t, s.HeartLampArchive, 1)
	assert.Equal(t, today.RequestID, s.HeartLampArchive[0].Id)
	next := s.HeartLampView(1, relicNow+2*86400)
	require.NotNil(t, next)
	assert.Empty(t, next.Hints)
	assert.Equal(t, 1, next.Solves)
	afterGap := HeartLampAction{"gap", "2024-01-07", nil}
	_, _, err = s.ApplyHeartLamp(afterGap, 1, relicNow+6*86400, afterGap.ExpectedDay)
	require.NoError(t, err)
	require.NotNil(t, s.HeartLampView(1, relicNow+6*86400))
}

func TestHeartLampKeysAndLegacy(t *testing.T) {
	legacy, err := ParseSave(`{"schema":23,"receipts":null,"duels":{"active":{"token":"heart_lamp"}}}`)
	require.NoError(t, err)
	assert.Nil(t, legacy.HeartLamp)
	assert.Equal(t, "heart_lamp", legacy.Duels.Active.Token)
	oldKey, oldSession := common.CryptoSecret, common.SessionSecret
	t.Cleanup(func() { common.CryptoSecret, common.SessionSecret = oldKey, oldSession })
	s := relicFixture(t)
	common.CryptoSecret, common.SessionSecret = "", ""
	assert.Nil(t, s.HeartLampView(7, relicNow))
	common.SessionSecret = "lamp-test-session"
	v := s.HeartLampView(7, relicNow)
	require.NotNil(t, v)
	assert.NotEqual(t, v.InitialMask, s.HeartLampView(8, relicNow).InitialMask)
	common.CryptoSecret = "lamp-test-key"
	assert.NotEqual(t, v.InitialMask, s.HeartLampView(7, relicNow).InitialMask)
	a := HeartLampAction{"mirror", relicDay, nil}
	_, _, err = s.ApplyHeartLamp(a, 7, relicNow, relicDay)
	require.NoError(t, err)
	common.CryptoSecret = ""
	_, _, err = s.ApplyHeartLamp(a, 7, relicNow, relicDay)
	assert.ErrorIs(t, err, ErrStaleState)
}

func TestHeartLampCannotRewindWeeklyTrials(t *testing.T) {
	s := relicFixture(t)
	clearChapters(s.Hero, 1)
	s.Hero.Weekly = s.Hero.weeklyAt("2024-01-08")
	require.NotNil(t, s.Hero.Weekly)
	s.Hero.Weekly.Cleared[0] = true
	before, err := s.Encode()
	require.NoError(t, err)
	assert.Nil(t, s.HeartLampViewForDay(1, relicNow, relicDay))
	_, _, err = s.ApplyHeartLamp(HeartLampAction{"probe", relicDay, nil}, 1, relicNow, relicDay)
	assert.ErrorIs(t, err, ErrStaleState)
	assert.Equal(t, "2024-W02", s.Hero.Weekly.Week)
	assert.True(t, s.Hero.Weekly.Cleared[0])
	after, err := s.Encode()
	require.NoError(t, err)
	assert.Equal(t, before, after)
}
