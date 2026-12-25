package wendao

import (
	"math"
	"slices"
	"strconv"
	"strings"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/pkg/dungeon"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const (
	compassStart = int64(1704067200)
	compassDay   = "2024-01-01"
)

func compassAction(id string, cell RealmCompassCell) HeroAction {
	return HeroAction{Type: "realm_compass", UserID: 7, ExpectedDay: compassDay, RequestId: id, Row: &cell.Row, Col: &cell.Col}
}

func TestRealmCompassFeedback(t *testing.T) {
	board := realmCompassBoard{RealmCompassCell{1, 1}, [2]RealmCompassCell{{0, 2}, {3, 0}}}
	for _, tc := range []struct {
		cell RealmCompassCell
		dist int
		dir  string
		vein bool
	}{
		{RealmCompassCell{1, 1}, 0, "HIT", false},
		{RealmCompassCell{3, 1}, 2, "N", false},
		{RealmCompassCell{3, 0}, 3, "NE", true},
		{RealmCompassCell{1, 0}, 1, "E", false},
		{RealmCompassCell{0, 0}, 2, "SE", false},
		{RealmCompassCell{0, 1}, 1, "S", false},
		{RealmCompassCell{0, 2}, 2, "SW", true},
		{RealmCompassCell{1, 3}, 2, "W", false},
		{RealmCompassCell{3, 3}, 4, "NW", false},
	} {
		assert.Equal(t, RealmCompassAttempt{tc.cell, tc.dist, tc.dir, tc.vein}, board.probe(tc.cell))
	}
	board.treasure = RealmCompassCell{0, 0}
	assert.Equal(t, 6, board.probe(RealmCompassCell{3, 3}).Dist)
}

func TestRealmCompassDailyBoardAndSchema23(t *testing.T) {
	secret := common.CryptoSecret
	common.CryptoSecret = "compass-test"
	t.Cleanup(func() { common.CryptoSecret = secret })
	sv, err := ParseSave(`{"schema":23,"sect":{"version":1},"hero":{"class":"warrior","layer":1}}`)
	require.NoError(t, err)
	before, err := sv.Encode()
	require.NoError(t, err)
	assert.NotContains(t, before, "realm_compass")
	v := sv.RealmCompassView(7, compassStart)
	require.NotNil(t, v)
	assert.Equal(t, compassDay, v.Day)
	assert.Equal(t, []RealmCompassAttempt{}, v.Attempts)
	assert.Equal(t, v, sv.RealmCompassView(7, compassStart+86399))
	assert.Nil(t, sv.RealmCompassView(0, compassStart))
	after, err := sv.Encode()
	require.NoError(t, err)
	assert.Equal(t, before, after)

	board := realmCompassLayout(realmCompassSeed(7, compassDay))
	assert.NotEqual(t, board, realmCompassLayout(realmCompassSeed(8, compassDay)))
	assert.NotEqual(t, board, realmCompassLayout(realmCompassSeed(7, "2024-01-02")))
	for _, c := range []RealmCompassCell{board.treasure, board.veins[0], board.veins[1]} {
		assert.True(t, c.valid())
	}
	assert.NotEqual(t, board.veins[0], board.veins[1])
	assert.NotContains(t, board.veins, board.treasure)
	for _, at := range []int64{compassStart, compassStart + 86399} {
		s, err := ParseSave(before)
		require.NoError(t, err)
		_, err = s.HeroApply(compassAction(strconv.FormatInt(at, 10), board.treasure), at, "2023-12-31", 0)
		require.NoError(t, err)
		end := s.RealmCompassView(7, at)
		require.True(t, end.Solved)
		assert.Equal(t, &board.treasure, end.Treasure)
		assert.Equal(t, &board.veins, end.Veins)
		assert.Equal(t, sv.Sect.Rng, s.Sect.Rng)
	}
	_, err = sv.HeroApply(compassAction("first", board.veins[0]), compassStart, compassDay, 0)
	require.NoError(t, err)
	raw, err := sv.Encode()
	require.NoError(t, err)
	common.CryptoSecret = "rotated"
	sv, err = ParseSave(raw)
	require.NoError(t, err)
	assert.Equal(t, 23, sv.Schema)
	_, err = sv.HeroApply(compassAction("second", board.treasure), compassStart+1, compassDay, 0)
	require.NoError(t, err)
	assert.True(t, sv.RealmCompassView(7, compassStart+1).Solved)
}

func TestRealmCompassSettlement(t *testing.T) {
	board := realmCompassLayout(realmCompassSeed(7, compassDay))
	var empty []RealmCompassCell
	for i := range 16 {
		c := RealmCompassCell{i / 4, i % 4}
		if c != board.treasure && !slices.Contains(board.veins[:], c) {
			empty = append(empty, c)
		}
	}
	hit, a, b := board.treasure, board.veins[0], board.veins[1]
	for _, tc := range []struct {
		name    string
		probes  []RealmCompassCell
		win     bool
		bonus   int
		gain    Cost
		essence int
	}{
		{"first", []RealmCompassCell{hit}, true, 70, Cost{Stone: 68, Herb: 34, Ore: 20}, 9},
		{"second", []RealmCompassCell{empty[0], hit}, true, 70, Cost{Stone: 68, Herb: 34, Ore: 20}, 9},
		{"one spring", []RealmCompassCell{a, hit}, true, 85, Cost{Stone: 74, Herb: 37, Ore: 22}, 9},
		{"third", []RealmCompassCell{empty[0], empty[1], hit}, true, 35, Cost{Stone: 54, Herb: 27, Ore: 16}, 7},
		{"both springs", []RealmCompassCell{b, a, hit}, true, 65, Cost{Stone: 66, Herb: 33, Ore: 20}, 8},
		{"fourth", []RealmCompassCell{empty[0], empty[1], empty[2], hit}, true, 0, Cost{Stone: 40, Herb: 20, Ore: 12}, 5},
		{"consolation", empty[:4], false, 0, Cost{Stone: 20, Herb: 10, Ore: 6}, 3},
		{"last spring", []RealmCompassCell{empty[0], a, empty[1], b}, false, 30, Cost{Stone: 32, Herb: 16, Ore: 10}, 4},
	} {
		t.Run(tc.name, func(t *testing.T) {
			sv := newHeroSave(t, dungeon.ClassWarrior)
			sv.Hero.Last, sv.Hero.RealmCompassSolves = compassStart, 9
			sv.Sect.Res = Cost{}
			var v *RealmCompassView
			for i, cell := range tc.probes {
				action := compassAction(strconv.Itoa(i), cell)
				require.NoError(t, sv.Admit(action.RequestId, "test", compassStart))
				evs, err := sv.HeroApply(action, compassStart, compassDay, 0)
				require.NoError(t, err)
				raw, err := sv.Encode()
				require.NoError(t, err)
				sv, err = ParseSave(raw)
				require.NoError(t, err)
				v = sv.RealmCompassView(7, compassStart)
				require.NotNil(t, v)
				require.Len(t, v.Attempts, i+1)
				receipt := sv.RealmCompassReceipt(action.RequestId, compassDay, compassStart)
				require.NotNil(t, receipt)
				assert.Equal(t, v.RealmCompassResult, *receipt.RealmCompass)
				assert.Equal(t, evs, receipt.RealmCompassEvents)
				if i+1 < len(tc.probes) {
					assert.False(t, v.Done)
					assert.Equal(t, Cost{}, sv.Sect.Res)
					assert.Zero(t, sv.Hero.Essence)
					assert.Equal(t, 9, v.Solves)
					public, err := common.Marshal([]any{v, receipt})
					require.NoError(t, err)
					for _, key := range []string{"seed", "treasure", "veins", "reward", "request_id"} {
						assert.NotContains(t, string(public), key)
					}
				}
			}
			assert.True(t, v.Done)
			assert.Equal(t, tc.win, v.Solved)
			assert.Equal(t, &board.treasure, v.Treasure)
			assert.Equal(t, &board.veins, v.Veins)
			assert.Equal(t, &RealmCompassReward{BonusPct: tc.bonus, Gain: tc.gain, Essence: tc.essence}, v.Reward)
			assert.Equal(t, tc.gain, sv.Sect.Res)
			assert.Equal(t, tc.essence, sv.Hero.Essence)
			assert.Equal(t, 9+boolInt(tc.win), v.Solves)
			assert.Equal(t, [3]ArrayMilestone{{3, true}, {10, tc.win}, {25, false}}, v.Milestones)
			sv.Receipts, sv.RealmCompassArchive = nil, nil
			_, err := sv.HeroApply(compassAction("again", empty[5]), compassStart+1, compassDay, 0)
			require.ErrorIs(t, err, ErrStaleState)
			assert.Equal(t, tc.gain, sv.Sect.Res)
			next := sv.RealmCompassView(7, compassStart+86400)
			require.NotNil(t, next)
			assert.Equal(t, "2024-01-02", next.Day)
			assert.Empty(t, next.Attempts)
			assert.Nil(t, next.Treasure)
			assert.Nil(t, next.Veins)
			assert.Nil(t, next.Reward)
			assert.Equal(t, v.Solves, next.Solves)
		})
	}
}

func TestRealmCompassStockAndSeals(t *testing.T) {
	board := realmCompassLayout(realmCompassSeed(7, compassDay))
	for _, n := range []int{2, 9, 24, math.MaxInt} {
		sv := newHeroSave(t, dungeon.ClassWarrior)
		sv.Hero.RealmCompassSolves = n
		sv.Sect.Res = Cost{Stone: math.MaxInt, Herb: math.MaxInt, Ore: math.MaxInt}
		sv.Hero.Essence = math.MaxInt
		before, err := sv.Encode()
		require.NoError(t, err)
		for i := range 16 {
			_, err = sv.HeroApply(compassAction("blocked", RealmCompassCell{i / 4, i % 4}), compassStart, compassDay, 0)
			require.ErrorIs(t, err, ErrItemLimit)
		}
		after, err := sv.Encode()
		require.NoError(t, err)
		assert.Equal(t, before, after)
		sv.Sect.Res.Ore -= 2
		_, err = sv.HeroApply(compassAction("blocked", board.treasure), compassStart, compassDay, 0)
		require.NoError(t, err)
		v := sv.RealmCompassView(7, compassStart)
		require.NotNil(t, v)
		assert.Equal(t, &RealmCompassReward{BonusPct: 70, Gain: Cost{Ore: 2}, Capped: true}, v.Reward)
		assert.Equal(t, math.MaxInt, sv.Sect.Res.Ore)
		assert.Equal(t, math.MaxInt, sv.Hero.Essence)
		assert.Equal(t, n+boolInt(n < math.MaxInt), v.Solves)
		for i, at := range []int{3, 10, 25} {
			assert.Equal(t, ArrayMilestone{at, v.Solves >= at}, v.Milestones[i])
		}
	}
}

func TestRealmCompassRejectBeforeTick(t *testing.T) {
	for _, tc := range []struct {
		name string
		edit func(*Save, *HeroAction)
		want error
	}{
		{"no user", func(_ *Save, a *HeroAction) { a.UserID = 0 }, ErrAction},
		{"no date", func(_ *Save, a *HeroAction) { a.ExpectedDay = "" }, ErrAction},
		{"blank id", func(_ *Save, a *HeroAction) { a.RequestId = "  " }, ErrAction},
		{"long id", func(_ *Save, a *HeroAction) { a.RequestId = strings.Repeat("x", RequestIdMaxLen+1) }, ErrAction},
		{"nil row", func(_ *Save, a *HeroAction) { a.Row = nil }, ErrAction},
		{"nil col", func(_ *Save, a *HeroAction) { a.Col = nil }, ErrAction},
		{"negative", func(_ *Save, a *HeroAction) { *a.Row = -1 }, ErrAction},
		{"large", func(_ *Save, a *HeroAction) { *a.Col = 4 }, ErrAction},
		{"battle", func(s *Save, _ *HeroAction) { s.Hero.Battle = &HeroBattle{} }, ErrUnavailable},
		{"yesterday", func(_ *Save, a *HeroAction) { a.ExpectedDay = "2023-12-31" }, ErrStaleState},
		{"hero", func(s *Save, _ *HeroAction) { s.Hero.Last = compassStart + 1 }, ErrStaleState},
		{"sect", func(s *Save, _ *HeroAction) { s.Sect.Last = compassStart + 1 }, ErrStaleState},
		{"seen", func(s *Save, _ *HeroAction) { s.Seen = compassStart + 1 }, ErrStaleState},
		{"created", func(s *Save, _ *HeroAction) { s.Sect.Created = compassStart + 1 }, ErrStaleState},
		{"daily", func(s *Save, _ *HeroAction) { s.Sect.Daily.Day = "2024-01-02" }, ErrStaleState},
		{"local", func(s *Save, _ *HeroAction) { s.Hero.Day = "2024-01-02" }, ErrStaleState},
		{"future", func(s *Save, _ *HeroAction) { s.Hero.RealmCompassDay = "2024-01-02" }, ErrStaleState},
		{"broken", func(s *Save, _ *HeroAction) { s.Hero.RealmCompassDay = "2023-12" }, ErrStaleState},
		{"missing record", func(s *Save, _ *HeroAction) { s.Hero.RealmCompassDay, s.Hero.RealmCompassDone = compassDay, true }, ErrStaleState},
	} {
		t.Run(tc.name, func(t *testing.T) {
			sv := newHeroSave(t, dungeon.ClassWarrior)
			a := compassAction("first", RealmCompassCell{})
			tc.edit(sv, &a)
			before, err := sv.Encode()
			require.NoError(t, err)
			_, err = sv.HeroApply(a, compassStart, compassDay, 0)
			require.ErrorIs(t, err, tc.want)
			after, err := sv.Encode()
			require.NoError(t, err)
			assert.Equal(t, before, after)
		})
	}
}

func TestRealmCompassDamagedBoardCannotRevealOrReopen(t *testing.T) {
	board := realmCompassLayout(realmCompassSeed(7, compassDay))
	for _, tc := range []struct {
		name string
		edit func(*Hero)
	}{
		{"missing day", func(h *Hero) { h.RealmCompassDay = "" }},
		{"negative grant", func(h *Hero) { h.RealmCompassReward.Gain.Ore = -1 }},
		{"extra resource", func(h *Hero) { h.RealmCompassReward.Gain.Rep = 1 }},
		{"inflated grant", func(h *Hero) { h.RealmCompassReward.Essence++ }},
		{"false cap", func(h *Hero) { h.RealmCompassReward.Capped = true }},
		{"missing grant", func(h *Hero) { h.RealmCompassReward.Gain = Cost{} }},
		{"empty payout", func(h *Hero) {
			h.RealmCompassReward = &RealmCompassReward{BonusPct: 70, Capped: true}
		}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			sv := newHeroSave(t, dungeon.ClassWarrior)
			_, err := sv.HeroApply(compassAction("first", board.treasure), compassStart, compassDay, 0)
			require.NoError(t, err)
			tc.edit(sv.Hero)
			assert.Nil(t, sv.RealmCompassView(7, compassStart))
			before, err := sv.Encode()
			require.NoError(t, err)
			_, err = sv.HeroApply(compassAction("again", board.treasure), compassStart, compassDay, 0)
			require.ErrorIs(t, err, ErrStaleState)
			after, err := sv.Encode()
			require.NoError(t, err)
			assert.Equal(t, before, after)
		})
	}
}

func TestRealmCompassReceiptKeepsSettlementBeforeClue(t *testing.T) {
	sv := newHeroSave(t, dungeon.ClassWarrior)
	sv.Hero.Last = compassStart - 3600
	sv.Hero.Exp = ExpNeed(sv.Hero.Realm, sv.Hero.Layer) - 0.01
	sv.Hero.Beasts = []*Beast{{Id: 1, Kind: BeastKinds[0], Hatch: compassStart, Aptitude: 1}}
	board := realmCompassLayout(realmCompassSeed(7, compassDay))
	a := compassAction("settle", board.veins[1])
	require.NoError(t, sv.Admit(a.RequestId, "probe", compassStart))
	events, err := sv.HeroApply(a, compassStart, compassDay, 0)
	require.NoError(t, err)
	require.Len(t, events, 3)
	assert.Equal(t, "hero_layer", events[0].K)
	assert.Equal(t, Ev{K: "hero_beast_hatch", S: BeastKinds[0], N: 1}, events[1])
	assert.Equal(t, "hero_realm_compass", events[2].K)
	raw, err := sv.Encode()
	require.NoError(t, err)
	sv, err = ParseSave(raw)
	require.NoError(t, err)
	require.ErrorIs(t, sv.Admit(a.RequestId, "probe", compassStart+86400), ErrReplayed)
	r := sv.RealmCompassReceipt(a.RequestId, compassDay, compassStart+86400)
	require.NotNil(t, r)
	assert.Equal(t, events, r.RealmCompassEvents)
	assert.Nil(t, r.RealmCompass.Treasure)
	assert.Nil(t, r.RealmCompass.Veins)
	r.RealmCompassEvents[0].S = "unexpected private field"
	assert.Nil(t, sv.RealmCompassReceipt(a.RequestId, compassDay, compassStart+86400))
}
