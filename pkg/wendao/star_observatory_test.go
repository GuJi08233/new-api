package wendao

import (
	"math"
	"slices"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/pkg/dungeon"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const starStart = int64(1704067200)

func starAction(id string, cell int, now int64) HeroAction {
	return HeroAction{Type: "star_observatory", UserID: 7, RequestId: id, Cell: &cell,
		ExpectedDay: time.Unix(now, 0).UTC().Format(time.DateOnly)}
}

func starFixture(t *testing.T) (*Save, [3]int, []int) {
	t.Helper()
	s := newHeroSave(t, dungeon.ClassWarrior)
	s.Hero.Last = starStart
	s.Sect.Res = Cost{}
	stars := starLayout(starObservatorySeed(7, "2024-01-01"))
	var empty []int
	for cell := range 9 {
		if !slices.Contains(stars[:], cell) {
			empty = append(empty, cell)
		}
	}
	return s, stars, empty
}

func TestStarObservatoryOpeningClues(t *testing.T) {
	// 同一组行列数下，每颗主星至少有一种替代布局使该格为空。
	type clues [2][3]int
	boards := map[clues][][3]int{}
	for seed := 1; seed <= 42; seed++ {
		layout := starLayout(uint64(seed))
		var key clues
		for i, cell := range layout {
			require.True(t, cell >= 0 && cell < 9)
			require.NotContains(t, layout[:i], cell)
			key[0][cell/3]++
			key[1][cell%3]++
		}
		require.NotContains(t, boards[key], layout)
		boards[key] = append(boards[key], layout)
	}
	for key, layouts := range boards {
		for _, cell := range layouts[0] {
			assert.True(t, slices.ContainsFunc(layouts, func(other [3]int) bool {
				return !slices.Contains(other[:], cell)
			}), "clues %v reveal %d", key, cell)
		}
	}
}

func TestStarObservatoryCluesAndSchema23(t *testing.T) {
	s, err := ParseSave(`{"schema":23,"sect":{"version":1},"hero":{"class":"warrior","layer":1}}`)
	require.NoError(t, err)
	before, err := s.Encode()
	require.NoError(t, err)
	assert.NotContains(t, before, "star_observatory")
	v := s.StarObservatoryView(7, starStart)
	require.NotNil(t, v)
	assert.Equal(t, v, s.StarObservatoryView(7, starStart+86399))
	assert.Empty(t, v.Attempts)
	assert.Nil(t, v.Stars)
	assert.Nil(t, v.Reward)
	assert.Nil(t, s.StarObservatoryView(0, starStart))
	after, err := s.Encode()
	require.NoError(t, err)
	assert.Equal(t, before, after)
	// 选择一个已知的对角盘，命中两颗后距最后一颗为 3，不能把已点亮星计入提示。
	s.Hero.Last = starStart
	s.Hero.StarObservatory = &StarObservatoryState{Day: v.Day, Seed: 41, Attempts: []starRecord{
		{StarObservatoryAttempt{Cell: 0, Hit: true}, "one"},
	}}
	require.NoError(t, s.AdmitStarObservation(starAction("one", 0, starStart), starStart))
	first := *s.Hero.StarObservatory
	s.Receipt("one").StarObservatory = &first
	s.Receipt("one").StarObservatoryEvents = []Ev{{K: "hero_star_observatory", N: 1}}
	require.Equal(t, [3]int{0, 4, 8}, starLayout(41))
	for i, cell := range []int{4, 1} {
		a := starAction(strconv.Itoa(i), cell, starStart)
		_, err := s.HeroApply(a, starStart, "2023-12-31", 0)
		require.NoError(t, err)
		raw, err := s.Encode()
		require.NoError(t, err)
		s, err = ParseSave(raw)
		require.NoError(t, err)
		require.Equal(t, 23, s.Schema)
	}
	v = s.StarObservatoryView(7, starStart)
	require.NotNil(t, v)
	assert.Equal(t, [3]int{1, 1, 1}, v.RowCounts)
	assert.Equal(t, [3]int{1, 1, 1}, v.ColCounts)
	assert.Equal(t, StarObservatoryAttempt{Cell: 1, NearestDist: 3, LineHint: 0}, v.Attempts[2])
	assert.Equal(t, 2, v.Hits)
	assert.False(t, v.Done)
	assert.Nil(t, v.Stars)
	_, err = s.HeroApply(starAction("last", 2, starStart), starStart, "2023-12-31", 0)
	require.NoError(t, err)
	v = s.StarObservatoryView(7, starStart)
	require.True(t, v.Done)
	assert.Equal(t, StarObservatoryAttempt{Cell: 2, NearestDist: 2, LineHint: 1}, v.Attempts[3])
	assert.Equal(t, [3]int{0, 4, 8}, *v.Stars)
}

func TestStarObservatorySettlement(t *testing.T) {
	for _, tc := range []struct {
		cells       []int
		hits, stone int
		exp         float64
	}{
		{[]int{3, 4, 5, 6}, 0, 20, 10},
		{[]int{3, 4, 5, 0}, 1, 32, 20},
		{[]int{0, 1, 3, 4}, 2, 48, 30},
		{[]int{0, 3, 1, 2}, 3, 68, 50},
		{[]int{0, 1, 2}, 3, 68, 50},
	} {
		s, stars, empty := starFixture(t)
		cells := append(stars[:], empty...)
		rng := s.Sect.Rng
		for i, idx := range tc.cells {
			a := starAction(strconv.Itoa(i), cells[idx], starStart)
			require.NoError(t, s.AdmitStarObservation(a, starStart))
			events, err := s.HeroApply(a, starStart, a.ExpectedDay, 0)
			require.NoError(t, err)
			result, replay := s.StarObservatoryReceipt(a, starStart)
			require.NotNil(t, result)
			assert.Equal(t, events, replay)
			v := s.StarObservatoryView(7, starStart)
			require.NotNil(t, v)
			assert.Equal(t, *result, v.StarObservatoryResult)
			if i+1 < len(tc.cells) {
				assert.False(t, v.Done)
				assert.Nil(t, v.Stars)
				assert.Nil(t, v.Reward)
				assert.Zero(t, s.Sect.Res)
				assert.Zero(t, s.Hero.Exp)
				continue
			}
			require.True(t, v.Done)
			assert.Equal(t, tc.hits, v.Hits)
			assert.Equal(t, &stars, v.Stars)
			assert.Equal(t, &StarObservatoryReward{Stone: tc.stone, Exp: tc.exp}, v.Reward)
			assert.Equal(t, Cost{Stone: tc.stone}, s.Sect.Res)
			assert.Equal(t, tc.exp, s.Hero.Exp)
			assert.Equal(t, tc.hits == 3, v.Milestones[0].Lit)
			assert.Equal(t, rng, s.Sect.Rng)
			next := s.StarObservatoryView(7, starStart+86400)
			require.NotNil(t, next)
			assert.Empty(t, next.Attempts)
			assert.Nil(t, next.Stars)
			assert.Equal(t, v.Milestones, next.Milestones)
		}
	}
}

func TestStarObservatoryFullAndStaleBeforeTick(t *testing.T) {
	s, stars, empty := starFixture(t)
	for i, cell := range []int{stars[0], stars[1], empty[0], stars[2]} {
		s.Sect.Res.Stone = math.MaxInt
		for _, candidate := range []int{stars[2], empty[1]} {
			a := starAction("full", candidate, starStart)
			_, err := s.HeroApply(a, starStart+1, a.ExpectedDay, 0)
			require.ErrorIs(t, err, ErrItemLimit)
			assert.Equal(t, starStart, s.Hero.Last)
			assert.Len(t, s.StarObservatoryView(7, starStart).Attempts, i)
		}
		s.Sect.Res.Stone = math.MaxInt - 1
		if i == 3 {
			s.Hero.Layer = MaxLayer
			s.Hero.Exp = ExpNeed(s.Hero.Realm, MaxLayer) - 0.5
		}
		a := starAction(strconv.Itoa(i), cell, starStart)
		_, err := s.HeroApply(a, starStart, a.ExpectedDay, 0)
		require.NoError(t, err)
		_, err = s.HeroApply(a, starStart+1, a.ExpectedDay, 0)
		require.ErrorIs(t, err, ErrReplayed)
		a.RequestId = "duplicate"
		_, err = s.HeroApply(a, starStart+1, a.ExpectedDay, 0)
		require.ErrorIs(t, err, ErrStaleState)
		assert.Equal(t, starStart, s.Hero.Last)
	}
	v := s.StarObservatoryView(7, starStart)
	require.NotNil(t, v)
	assert.Equal(t, &StarObservatoryReward{Stone: 1, Exp: 0.5, Capped: true}, v.Reward)
	assert.Equal(t, math.MaxInt, s.Sect.Res.Stone)
	assert.True(t, s.Hero.Bottleneck())
}

func TestStarObservatoryCorruptionAndRotation(t *testing.T) {
	s, stars, empty := starFixture(t)
	a := starAction("first", empty[0], starStart)
	require.NoError(t, s.AdmitStarObservation(a, starStart))
	_, err := s.HeroApply(a, starStart, a.ExpectedDay, 0)
	require.NoError(t, err)
	raw, err := s.Encode()
	require.NoError(t, err)
	for name, damage := range map[string]func(*StarObservatoryState){
		"day":          func(s *StarObservatoryState) { s.Day = "" },
		"future":       func(s *StarObservatoryState) { s.Day = "2024-01-02" },
		"seed":         func(s *StarObservatoryState) { s.Seed = 0 },
		"duplicate":    func(s *StarObservatoryState) { s.Attempts = append(s.Attempts, s.Attempts[0]) },
		"false reward": func(s *StarObservatoryState) { s.Reward = &StarObservatoryReward{Stone: 20, Exp: 10} },
		"hint":         func(s *StarObservatoryState) { s.Attempts[0].NearestDist++ },
		"cell":         func(s *StarObservatoryState) { s.Attempts[0].Cell = 9 },
		"id":           func(s *StarObservatoryState) { s.Attempts[0].RequestID = " " },
	} {
		t.Run(name, func(t *testing.T) {
			broken, err := ParseSave(raw)
			require.NoError(t, err)
			damage(broken.Hero.StarObservatory)
			assert.Nil(t, broken.StarObservatoryView(7, starStart))
			r, evs := broken.StarObservatoryReceipt(a, starStart)
			assert.Nil(t, r)
			assert.Empty(t, evs)
			_, err = broken.HeroApply(starAction("bad", stars[0], starStart), starStart, a.ExpectedDay, 0)
			assert.ErrorIs(t, err, ErrStaleState)
		})
	}
	_, err = ParseSave(strings.Replace(raw, `"star_observatory":{`, `"star_observatory":{"seed":18446744073709551616,`, 1))
	require.ErrorIs(t, err, ErrStaleState)
	secret := common.CryptoSecret
	common.CryptoSecret = "rotated"
	t.Cleanup(func() { common.CryptoSecret = secret })
	for i, star := range stars {
		_, err = s.HeroApply(starAction(strconv.Itoa(i), star, starStart), starStart, a.ExpectedDay, 0)
		require.NoError(t, err)
	}
	v := s.StarObservatoryView(7, starStart)
	require.NotNil(t, v)
	assert.Equal(t, &stars, v.Stars)
	assert.Equal(t, 3, v.Hits)
	s.Hero.StarObservatory = nil
	assert.Nil(t, s.StarObservatoryView(7, starStart))
}

func TestStarObservatoryPermanentSeals(t *testing.T) {
	s, _, _ := starFixture(t)
	for i := range 15 {
		now := starStart + int64(i)*86400
		s.Hero.Last = now
		v := s.StarObservatoryView(7, now)
		require.NotNil(t, v)
		for j, cell := range starLayout(starObservatorySeed(7, v.Day)) {
			_, err := s.HeroApply(starAction(v.Day+strconv.Itoa(j), cell, now), now, v.Day, 0)
			require.NoError(t, err)
		}
		v = s.StarObservatoryView(7, now)
		require.Equal(t, i+1, v.Solves)
		for j, at := range []int{1, 3, 7, 15} {
			assert.Equal(t, ArrayMilestone{At: at, Lit: i+1 >= at}, v.Milestones[j])
		}
	}
}

func TestStarObservatoryReplayBeforeAndAfterSettlement(t *testing.T) {
	s, stars, empty := starFixture(t)
	s.Hero.Last = starStart - 3600
	s.Hero.Exp = ExpNeed(s.Hero.Realm, s.Hero.Layer) - 0.1
	s.Hero.Beasts = []*Beast{{Id: 1, Kind: BeastKinds[0], Hatch: starStart, Aptitude: 1}}
	first := starAction("start", empty[0], starStart)
	require.NoError(t, s.AdmitStarObservation(first, starStart))
	events, err := s.HeroApply(first, starStart, first.ExpectedDay, 0)
	require.NoError(t, err)
	require.Len(t, events, 3)
	assert.Equal(t, "hero_layer", events[0].K)
	assert.Equal(t, Ev{K: "hero_beast_hatch", S: BeastKinds[0], N: 1}, events[1])
	open, original := s.StarObservatoryReceipt(first, starStart)
	require.NotNil(t, open)
	assert.Equal(t, events, original)
	for i, cell := range stars {
		a := starAction(strconv.Itoa(i), cell, starStart+1)
		require.NoError(t, s.AdmitStarObservation(a, starStart+1))
		_, err = s.HeroApply(a, starStart+1, a.ExpectedDay, 0)
		require.NoError(t, err)
	}
	raw, err := s.Encode()
	require.NoError(t, err)
	s, err = ParseSave(raw)
	require.NoError(t, err)
	require.ErrorIs(t, s.AdmitStarObservation(first, starStart+1), ErrReplayed)
	replayed, again := s.StarObservatoryReceipt(first, starStart+1)
	assert.Equal(t, open, replayed)
	assert.Equal(t, original, again)
	assert.Nil(t, s.StarObservatoryView(first.UserID, starStart))
	replayed, again = s.StarObservatoryReceipt(first, starStart)
	assert.Nil(t, replayed)
	assert.Empty(t, again)
	// 将最后一步收据误装到第一步，即使整个结算本身有效也不能重放。
	s.Receipt("start").StarObservatory = s.Receipt("2").StarObservatory
	s.Receipt("start").StarObservatoryEvents = s.Receipt("2").StarObservatoryEvents
	replayed, again = s.StarObservatoryReceipt(first, starStart+1)
	assert.Nil(t, replayed)
	assert.Empty(t, again)
}

func TestStarObservatoryMissingFieldsNeverReveal(t *testing.T) {
	s, stars, empty := starFixture(t)
	// 固定包含第零格、命中、落空以及修为已满时的零实收。
	s.Hero.Layer = MaxLayer
	s.Hero.Exp = ExpNeed(s.Hero.Realm, MaxLayer)
	var last HeroAction
	for i, cell := range []int{0, stars[1], empty[1], empty[2]} {
		last = starAction(strconv.Itoa(i), cell, starStart)
		require.NoError(t, s.AdmitStarObservation(last, starStart))
		_, err := s.HeroApply(last, starStart, last.ExpectedDay, 0)
		require.NoError(t, err)
	}
	require.True(t, s.StarObservatoryView(7, starStart).Done)
	raw, err := s.Encode()
	require.NoError(t, err)
	for _, tc := range []struct{ from, to string }{
		{`"cell":0,`, ""}, {`"cell":0`, `"cell":null`},
		{`"hit":false,`, ""}, {`"hit":false`, `"hit":null`},
		{`"line_hint":0,`, ""}, {`"line_hint":0`, `"line_hint":null`},
		{`"exp":0,"capped":true`, `"capped":true`},
		{`"solves":0`, `"solves":null`},
	} {
		t.Run(tc.from+"→"+tc.to, func(t *testing.T) {
			modified := strings.ReplaceAll(raw, tc.from, tc.to)
			require.NotEqual(t, raw, modified)
			broken, err := ParseSave(modified)
			require.NoError(t, err)
			assert.Nil(t, broken.StarObservatoryView(7, starStart))
			result, events := broken.StarObservatoryReceipt(last, starStart)
			assert.Nil(t, result)
			assert.Empty(t, events)
		})
	}
}

func TestStarObservatoryConflictingHistory(t *testing.T) {
	s, stars, empty := starFixture(t)
	for i, cell := range append(empty[:3:3], stars[0]) {
		a := starAction(strconv.Itoa(i), cell, starStart)
		require.NoError(t, s.AdmitStarObservation(a, starStart))
		_, err := s.HeroApply(a, starStart, a.ExpectedDay, 0)
		require.NoError(t, err)
	}
	raw, err := s.Encode()
	require.NoError(t, err)
	for name, damage := range map[string]func(*Save){
		"changed gain":                 func(s *Save) { s.Receipts[3].StarObservatoryEvents[0].N++ },
		"no events":                    func(s *Save) { s.Receipts[3].StarObservatoryEvents = nil },
		"changed progress":             func(s *Save) { s.Receipts[0].StarObservatory.Solves++ },
		"missing intermediate receipt": func(s *Save) { s.Receipts = slices.Delete(s.Receipts, 1, 2) },
		"no final receipt":             func(s *Save) { s.Receipts = s.Receipts[:3] },
		"changed request":              func(s *Save) { s.Hero.StarObservatory.Attempts[0].RequestID = "other" },
		"changed reward": func(s *Save) {
			r := s.Hero.StarObservatory.Reward
			r.Stone--
			r.Capped = true
		},
		"swapped snapshot": func(s *Save) { s.Receipts[1].StarObservatory = s.Receipts[0].StarObservatory },
		"too many attempts": func(s *Save) {
			b := s.Hero.StarObservatory
			b.Attempts = append(b.Attempts, b.Attempts[0])
		},
	} {
		t.Run(name, func(t *testing.T) {
			broken, err := ParseSave(raw)
			require.NoError(t, err)
			damage(broken)
			assert.Nil(t, broken.StarObservatoryView(7, starStart))
			result, events := broken.StarObservatoryReceipt(starAction("3", stars[0], starStart), starStart)
			assert.Nil(t, result)
			assert.Empty(t, events)
		})
	}
}

func TestStarObservatoryCluesAreProbeTimeSnapshots(t *testing.T) {
	// 枚举全部布局。用独立的行列余量和逐颗最短路径核对每个可达的落空提示。
	for seed := 1; seed <= 42; seed++ {
		stars := starLayout(uint64(seed))
		for mask := range 7 {
			var seen [9]bool
			var rows, cols [3]int
			for i, star := range stars {
				if mask&(1<<i) != 0 {
					seen[star] = true
					continue
				}
				rows[star/3]++
				cols[star%3]++
			}
			for cell := range 9 {
				if slices.Contains(stars[:], cell) {
					continue
				}
				nearest := 9
				for _, star := range stars {
					if !seen[star] {
						dx := math.Abs(float64(cell%3 - star%3))
						dy := math.Abs(float64(cell/3 - star/3))
						nearest = min(nearest, int(dx+dy))
					}
				}
				want := StarObservatoryAttempt{Cell: cell, NearestDist: nearest, LineHint: rows[cell/3] + cols[cell%3]}
				require.Equal(t, want, senseStar(stars, seen, cell), "stars=%v mask=%d", stars, mask)
			}
		}
	}
	s, stars, empty := starFixture(t)
	first := starAction("miss", empty[0], starStart)
	_, err := s.HeroApply(first, starStart, first.ExpectedDay, 0)
	require.NoError(t, err)
	open, events := s.StarObservatoryReceipt(first, starStart)
	require.NotNil(t, open)
	for i, cell := range stars {
		_, err := s.HeroApply(starAction(strconv.Itoa(i), cell, starStart), starStart, first.ExpectedDay, 0)
		require.NoError(t, err)
	}
	done := s.StarObservatoryView(7, starStart)
	require.NotNil(t, done)
	require.True(t, done.Done)
	assert.Equal(t, open.Attempts[0], done.Attempts[0])
	replay, again := s.StarObservatoryReceipt(first, starStart)
	assert.Equal(t, open, replay)
	assert.Equal(t, events, again)
}

func TestStarObservatoryReceiptExpiryAndConflicts(t *testing.T) {
	s, stars, _ := starFixture(t)
	a := starAction("same", stars[0], starStart)
	require.NoError(t, s.Admit(a.RequestId, "another-action", starStart))
	_, err := s.HeroApply(a, starStart, a.ExpectedDay, 0)
	require.ErrorIs(t, err, ErrRequestReused)
	require.Nil(t, s.Hero.StarObservatory)
	require.Nil(t, s.Receipt(a.RequestId).StarObservatory)

	first := starAction("first", stars[0], starStart)
	_, err = s.HeroApply(first, starStart, first.ExpectedDay, 0)
	require.NoError(t, err)
	// 昨日同号操作仍可重放，完整过完次日才允许复用编号。
	require.ErrorIs(t, s.AdmitStarObservation(first, starStart+2*86400-1), ErrReplayed)
	next := starAction("first", stars[0], starStart+2*86400)
	require.NoError(t, s.AdmitStarObservation(next, starStart+2*86400))
	_, err = s.HeroApply(next, starStart+2*86400, next.ExpectedDay, 0)
	require.NoError(t, err)
	v := s.StarObservatoryView(next.UserID, starStart+2*86400)
	require.NotNil(t, v)
	assert.Equal(t, next.ExpectedDay, v.Day)
	assert.Len(t, v.Attempts, 1)
}
