package wendao

import (
	"math"
	"slices"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/pkg/dungeon"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const (
	relicDay = "2024-01-01"
	relicNow = int64(1704067200)
)

func relicFixture(t *testing.T) *Save {
	t.Helper()
	s := newHeroSave(t, dungeon.ClassWarrior)
	s.Hero.Last = relicNow
	s.Sect.Res = Cost{}
	return s
}

func TestRelicDigDistanceAndAdjacentTraps(t *testing.T) {
	b := relicBoard{"core", "trap", "vein", "trap", "stone", "stone", "stone", "vein", "stone"}
	for cell, want := range [9][2]int{{0, 2}, {1, 0}, {2, 1}, {1, 0}, {2, 2}, {3, 0}, {2, 1}, {3, 0}, {4, 0}} {
		assert.Equal(t, RelicDigProbe{Cell: cell, Type: b[cell], DistToCore: want[0], AdjTraps: want[1]}, b.probe(cell))
	}
}

func TestRelicDigStrategy(t *testing.T) {
	// 固定抽样，决策只使用已探开的读数。先测左上，邻雷为零可安全向右走一步，
	// 否则跳到右上。仍有两个候选时用左下角区分，不必试踩候选格。
	var possible [9]map[string]bool
	for i := range possible {
		possible[i] = map[string]bool{}
	}
	const samples = 1000
	supreme, third := 0, 0
	for i := range samples {
		board := relicDigLayout(uint64(i+1) * 0x9e3779b97f4a7c15)
		counts := map[string]int{}
		for j, kind := range board {
			counts[kind]++
			possible[j][kind] = true
		}
		require.Equal(t, map[string]int{"core": 1, "vein": 2, "trap": 2, "stone": 4}, counts)
		candidates := []int{0, 1, 2, 3, 4, 5, 6, 7, 8}
		traps := 0
		route := [3]int{0, 2, 6}
		for step := range route {
			if len(candidates) == 1 {
				break
			}
			if step == 2 {
				third++
			}
			p := board.probe(route[step])
			if p.Type == "trap" {
				traps++
			}
			if step == 0 && p.AdjTraps == 0 {
				route[1] = 1
			}
			candidates = slices.DeleteFunc(candidates, func(c int) bool {
				d := math.Abs(float64(c/3-p.Cell/3)) + math.Abs(float64(c%3-p.Cell%3))
				return int(d) != p.DistToCore
			})
		}
		require.Len(t, candidates, 1, "sample %d", i)
		require.Equal(t, "core", board[candidates[0]])
		if traps == 0 {
			supreme++
		}
	}
	for cell, kinds := range possible {
		assert.Len(t, kinds, 4, "cell %d", cell)
	}
	assert.Positive(t, third)
	assert.GreaterOrEqual(t, supreme, 9*samples/10)
	t.Logf("unique solutions %d/%d, supreme %d/%d, third probe used %d times", samples, samples, supreme, samples, third)
}

func TestRelicDigSchema23AndTiers(t *testing.T) {
	s, err := ParseSave(`{"schema":23,"sect":{"version":1},"hero":{"class":"warrior","layer":1}}`)
	require.NoError(t, err)
	before, err := s.Encode()
	require.NoError(t, err)
	assert.NotContains(t, before, "relic_dig")
	empty := &RelicDigView{Day: relicDay, Probes: []RelicDigProbe{}}
	assert.Equal(t, empty, s.RelicDigView(7, relicNow+86399))
	after, err := s.Encode()
	require.NoError(t, err)
	assert.Equal(t, before, after)
	layout := relicDigLayout(relicDigSeed(7, relicDay))
	core, trap := slices.Index(layout[:], "core"), slices.Index(layout[:], "trap")
	for _, tc := range []struct {
		name       string
		probes     []int
		kind, tier string
		cost       Cost
		essence    int
	}{
		{"blind", nil, "core", "supreme", Cost{Stone: 68, Herb: 34, Ore: 20}, 8},
		{"lock core", []int{core}, "core", "supreme", Cost{Stone: 68, Herb: 34, Ore: 20}, 8},
		{"trap before core", []int{trap, core}, "core", "fine", Cost{Stone: 40, Herb: 20, Ore: 12}, 5},
		{"ore", []int{trap}, "vein", "fine", Cost{Stone: 40, Herb: 20, Ore: 12}, 5},
		{"trap target", nil, "trap", "plain", Cost{Stone: 20, Herb: 10, Ore: 6}, 3},
		{"stone", []int{0, 1, 2}, "stone", "plain", Cost{Stone: 20, Herb: 10, Ore: 6}, 3},
	} {
		t.Run(tc.name, func(t *testing.T) {
			s := relicFixture(t)
			var probes []RelicDigAction
			hits := 0
			for i, cell := range tc.probes {
				a := RelicDigAction{RequestID: strconv.Itoa(i), ExpectedDay: relicDay, Cell: &cell}
				require.NoError(t, s.ApplyRelicDig(a, 7, relicNow, relicDay))
				probes = append(probes, a)
				if layout[cell] == "trap" {
					hits++
				}
				v := s.RelicDigView(7, relicNow)
				require.NotNil(t, v)
				assert.Nil(t, v.Board)
				assert.Nil(t, v.Reward)
				assert.Equal(t, hits, v.TrapsHit)
				assert.Equal(t, layout.probe(cell), v.Probes[i])
				assert.Zero(t, s.Sect.Res)
				assert.Zero(t, s.Hero.Essence)
			}
			target := slices.Index(layout[:], tc.kind)
			a := RelicDigAction{RequestID: "open", ExpectedDay: relicDay, Target: &target}
			require.NoError(t, s.ApplyRelicDig(a, 7, relicNow, relicDay))
			data, err := s.Encode()
			require.NoError(t, err)
			s, err = ParseSave(data)
			require.NoError(t, err)
			assert.Equal(t, 23, s.Schema)
			v := s.RelicDigView(7, relicNow)
			require.NotNil(t, v)
			require.True(t, v.Done)
			assert.Equal(t, (*[9]string)(&layout), v.Board)
			assert.Equal(t, &target, v.Target)
			assert.Equal(t, tc.tier, v.Tier)
			assert.Equal(t, hits, v.TrapsHit)
			assert.Equal(t, &RelicDigReward{Gain: tc.cost, Essence: tc.essence}, v.Reward)
			assert.Equal(t, tc.cost, s.Sect.Res)
			assert.Equal(t, tc.essence, s.Hero.Essence)
			assert.ErrorIs(t, s.ApplyRelicDig(a, 7, relicNow, relicDay), ErrReplayed)
			for i, probe := range probes {
				r, evs := s.RelicDigReceipt(probe, 7, relicNow)
				require.NotNil(t, r)
				assert.False(t, r.Done)
				assert.Nil(t, r.Board)
				assert.Equal(t, v.Probes[:i+1], r.Probes)
				assert.Empty(t, evs)
			}
		})
	}
}

func TestRelicDigCapacityAndCorruption(t *testing.T) {
	s := relicFixture(t)
	s.Sect.Res = Cost{Stone: math.MaxInt, Herb: math.MaxInt, Ore: math.MaxInt}
	s.Hero.Essence = math.MaxInt
	assert.True(t, s.RelicDigView(7, relicNow).Full)
	for cell := range 9 {
		for _, a := range []RelicDigAction{
			{RequestID: "probe", ExpectedDay: relicDay, Cell: &cell},
			{RequestID: "settle", ExpectedDay: relicDay, Target: &cell},
		} {
			require.ErrorIs(t, s.ApplyRelicDig(a, 7, relicNow, relicDay), ErrItemLimit)
			assert.Empty(t, s.Receipts)
			assert.Nil(t, s.RelicDig)
		}
	}
	s.Hero.Essence--
	probe := RelicDigAction{RequestID: "probe", ExpectedDay: relicDay, Cell: new(0)}
	settle := RelicDigAction{RequestID: "settle", ExpectedDay: relicDay, Target: new(0)}
	require.NoError(t, s.ApplyRelicDig(probe, 7, relicNow, relicDay))
	require.NoError(t, s.ApplyRelicDig(settle, 7, relicNow, relicDay))
	v := s.RelicDigView(7, relicNow)
	require.NotNil(t, v)
	assert.Equal(t, &RelicDigReward{Essence: 1, Capped: true}, v.Reward)
	assert.Equal(t, math.MaxInt, s.Hero.Essence)
	data, err := s.Encode()
	require.NoError(t, err)
	for name, damage := range map[string]func(*Save){
		"truncated settlement and receipt": func(s *Save) {
			s.RelicDig.Steps = s.RelicDig.Steps[:1]
			s.RelicDig.Reward = nil
			s.Receipts = s.Receipts[:1]
		},
		"copied probe over progress": func(s *Save) {
			s.RelicDig = s.Receipt("probe").RelicDig
			s.Receipts = s.Receipts[:1]
		},
		"forgotten progress": func(s *Save) { s.RelicDig = nil },
		"missing settlement": func(s *Save) { s.RelicDig.Steps = s.RelicDig.Steps[:1]; s.RelicDig.Reward = nil },
		"missing receipt":    func(s *Save) { s.Receipts = s.Receipts[1:] },
		"swapped receipt":    func(s *Save) { s.Receipt("probe").RelicDig = s.RelicDig },
		"missing zero":       func(s *Save) { s.RelicDig.Steps[0].Cell = nil },
		"changed seed":       func(s *Save) { s.RelicDig.Seed++ },
		"out of range probe": func(s *Save) { *s.RelicDig.Steps[0].Cell = 9 },
		"duplicate probe": func(s *Save) {
			s.RelicDig.Steps[1] = RelicDigAction{RequestID: "settle", ExpectedDay: relicDay, Cell: new(0)}
			s.RelicDig.Reward = nil
		},
		"forged completed probe": func(s *Save) {
			s.RelicDig.Steps[0].Target, s.RelicDig.Steps[0].Cell = new(0), nil
			s.RelicDig.Steps = s.RelicDig.Steps[:1]
		},
		"changed gain":   func(s *Save) { s.RelicDig.Reward.Essence++ },
		"injected event": func(s *Save) { s.Receipt("probe").RelicDigEvents = []Ev{{K: "res", S: "hidden", N: 1}} },
		"future":         func(s *Save) { s.Seen = relicNow + 1 },
		"negative":       func(s *Save) { s.Sect.Res.Herb = -1 },
	} {
		t.Run(name, func(t *testing.T) {
			copy, err := ParseSave(data)
			require.NoError(t, err)
			damage(copy)
			assert.Nil(t, copy.RelicDigView(7, relicNow))
			try := RelicDigAction{RequestID: "retry", ExpectedDay: relicDay, Target: new(8)}
			assert.ErrorIs(t, copy.ApplyRelicDig(try, 7, relicNow, relicDay), ErrStaleState)
			assert.Nil(t, copy.Receipt(try.RequestID))
			r, events := copy.RelicDigReceipt(probe, 7, relicNow)
			assert.Nil(t, r)
			assert.Empty(t, events)
		})
	}
}

func TestRelicDigArchiveAcrossUTCReset(t *testing.T) {
	s := relicFixture(t)
	probe := RelicDigAction{RequestID: "probe", ExpectedDay: relicDay, Cell: new(0)}
	settle := RelicDigAction{RequestID: "settle", ExpectedDay: relicDay, Target: new(8)}
	require.NoError(t, s.ApplyRelicDig(probe, 7, relicNow, relicDay))
	require.NoError(t, s.ApplyRelicDig(settle, 7, relicNow, relicDay))
	old := s.RelicDigView(7, relicNow)
	for i := range ReceiptKeep {
		require.NoError(t, s.Admit(strconv.Itoa(i), "other", relicNow))
	}
	require.Len(t, s.RelicDigArchive, 2)
	assert.Equal(t, old, s.RelicDigView(7, relicNow))
	now := relicNow + 86400 + 60
	next := time.Unix(now, 0).UTC().Format(time.DateOnly)
	require.NoError(t, s.ApplyRelicDig(RelicDigAction{RequestID: "today", ExpectedDay: next, Cell: new(1)}, 7, now, next))
	current := s.RelicDigView(7, now)
	require.NotNil(t, current)
	for _, a := range []RelicDigAction{probe, settle} {
		assert.ErrorIs(t, s.ApplyRelicDig(a, 7, now, next), ErrReplayed)
		r, _ := s.RelicDigReceipt(a, 7, now)
		require.NotNil(t, r)
		if a.Target != nil {
			assert.Equal(t, old, r)
		} else {
			assert.False(t, r.Done)
			assert.Nil(t, r.Board)
		}
	}
	assert.ErrorIs(t, s.Admit("probe", "other", now), ErrRequestReused)
	assert.Equal(t, current, s.RelicDigView(7, now))
	// 保留末步的编号、坐标和摘要，只调换旧快照中的第一格。
	s.archivedReceipt("settle").RelicDig.Steps[0].Cell = new(1)
	broken, events := s.RelicDigReceipt(settle, 7, now)
	assert.Nil(t, broken)
	assert.Empty(t, events)
	assert.Nil(t, s.RelicDigView(7, relicNow))
	require.NoError(t, s.Admit("probe", "other", relicNow+2*86400))
	assert.Empty(t, s.RelicDigArchive)
}

func TestRelicDigFutureArchiveCannotReopen(t *testing.T) {
	for _, at := range []int64{relicNow + 86400, relicNow - 1, relicNow - 2*86400} {
		s := relicFixture(t)
		tomorrow := relicFixture(t)
		a := RelicDigAction{RequestID: "future", ExpectedDay: "2024-01-02", Target: new(0)}
		require.NoError(t, tomorrow.ApplyRelicDig(a, 7, relicNow+86400, a.ExpectedDay))
		s.RelicDigArchive = tomorrow.Receipts
		s.RelicDigArchive[0].At = at
		assert.Nil(t, s.RelicDigView(7, relicNow))
		for _, move := range []RelicDigAction{
			{RequestID: "probe", ExpectedDay: relicDay, Cell: new(0)},
			{RequestID: "open", ExpectedDay: relicDay, Target: new(8)},
		} {
			assert.ErrorIs(t, s.ApplyRelicDig(move, 7, relicNow, relicDay), ErrStaleState)
			assert.Empty(t, s.Receipts)
			assert.Len(t, s.RelicDigArchive, 1)
			assert.Zero(t, s.Sect.Res)
		}
	}
}

func TestRelicDigReceiptIntegrity(t *testing.T) {
	s := relicFixture(t)
	a := RelicDigAction{RequestID: "open", ExpectedDay: relicDay, Target: new(0)}
	require.NoError(t, s.ApplyRelicDig(a, 7, relicNow, relicDay))
	assert.Nil(t, s.RelicDigView(8, relicNow))
	for i := range ReceiptKeep {
		require.NoError(t, s.Admit(strconv.Itoa(i), "other", relicNow))
	}
	require.Len(t, s.RelicDigArchive, 1)
	r := &s.RelicDigArchive[0]
	// 同步改小主进度、收据和入账事件，仍在档位上限内，不能伪装成部分入库。
	for _, state := range []*RelicDigState{s.RelicDig, r.RelicDig} {
		state.Reward.Gain.Stone--
		state.Reward.Capped = true
	}
	r.RelicDigEvents[0].N--
	assert.Nil(t, s.RelicDigView(7, relicNow))
	for _, now := range []int64{relicNow, relicNow + 86400} {
		view, events := s.RelicDigReceipt(a, 7, now)
		assert.Nil(t, view)
		assert.Empty(t, events)
	}
}

func TestRelicDigStoredTruthIsDerived(t *testing.T) {
	s := relicFixture(t)
	s.Hero.Essence = math.MaxInt
	a := RelicDigAction{RequestID: "open", ExpectedDay: relicDay, Target: new(0)}
	require.NoError(t, s.ApplyRelicDig(a, 7, relicNow, relicDay))
	data, err := s.Encode()
	require.NoError(t, err)
	for _, change := range [][2]string{
		{`"target":0`, `"target":-0`},
		{`"target":0`, `"target":8,"target":0`},
		{`"essence":0,`, `"essence":null,`},
		{`"essence":0,`, ""},
		{`"steps":[{`, `"done":true,"steps":[{`},
		{`"steps":[{`, `"probes":[0,0,9],"steps":[{`},
	} {
		raw := strings.ReplaceAll(data, change[0], change[1])
		require.NotEqual(t, data, raw)
		copy, err := ParseSave(raw)
		if err != nil {
			require.ErrorIs(t, err, ErrStaleState)
			continue
		}
		assert.Nil(t, copy.RelicDigView(7, relicNow), change[1])
		report, events := copy.RelicDigReceipt(a, 7, relicNow)
		assert.Nil(t, report)
		assert.Empty(t, events)
	}
}

func TestRelicDigOneFreeSlotAllTargets(t *testing.T) {
	// 仅玄铁可入账。无论目标种类和品阶，一格容量就足以探查、启宝，且只入账一个单位。
	for cell := range 9 {
		s := relicFixture(t)
		s.Sect.Res = Cost{Stone: math.MaxInt, Herb: math.MaxInt, Ore: math.MaxInt - 1}
		s.Hero.Essence = math.MaxInt
		probe := RelicDigAction{RequestID: "scan", ExpectedDay: relicDay, Cell: &cell}
		open := RelicDigAction{RequestID: "lock", ExpectedDay: relicDay, Target: &cell}
		require.NoError(t, s.ApplyRelicDig(probe, 7, relicNow, relicDay))
		s.Sect.Res.Ore++
		require.ErrorIs(t, s.ApplyRelicDig(open, 7, relicNow, relicDay), ErrItemLimit)
		require.Nil(t, s.Receipt("lock"))
		require.Len(t, s.RelicDig.Steps, 1)
		s.Sect.Res.Ore--
		require.NoError(t, s.ApplyRelicDig(open, 7, relicNow, relicDay))
		result, events := s.RelicDigReceipt(open, 7, relicNow)
		require.NotNil(t, result)
		assert.Equal(t, &RelicDigReward{Gain: Cost{Ore: 1}, Capped: true}, result.Reward)
		assert.Equal(t, []Ev{{K: "res", S: "ore", N: 1}}, events)
		assert.Equal(t, math.MaxInt, s.Sect.Res.Ore)
		assert.Equal(t, math.MaxInt, s.Hero.Essence)
	}
}
