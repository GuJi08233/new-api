package wendao

import (
	"math"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/pkg/dungeon"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func newHearthSave(t *testing.T, now int64) *Save {
	t.Helper()
	save, err := ParseSave("")
	require.NoError(t, err)
	save.Sect = NewSect(91, now)
	save.Hero, err = NewHero(dungeon.ClassWarrior, now)
	require.NoError(t, err)
	return save
}

func TestAlchemyHearthForecastAndGrades(t *testing.T) {
	now := time.Date(2026, 12, 25, 0, 0, 0, 0, time.UTC).Unix()
	for _, tc := range []struct {
		userId               int
		clue, flame, grade   string
		offset, points, herb int
		exp                  float64
	}{
		{1, "sun", FireGentle, "mild", -2, 1, 0, 0},
		{1, "sun", FireSteady, "good", -1, 1, 4, 0},
		{1, "sun", FireFierce, "perfect", 0, 2, 8, 4},
		{2, "jade", FireGentle, "good", -1, 1, 4, 0},
		{2, "jade", FireSteady, "perfect", 0, 2, 8, 4},
		{2, "jade", FireFierce, "good", 1, 1, 4, 0},
		{5, "dew", FireGentle, "perfect", 0, 2, 8, 4},
		{5, "dew", FireSteady, "good", 1, 1, 4, 0},
		{5, "dew", FireFierce, "mild", 2, 1, 0, 0},
	} {
		t.Run(tc.clue+"/"+tc.flame, func(t *testing.T) {
			save := newHearthSave(t, now)
			s := save.Sect
			s.Res = Cost{}
			rng := s.Rng
			v := s.ViewForUser(tc.userId, now).AlchemyHearth
			require.NotNil(t, v)
			assert.Equal(t, tc.clue, v.Clue)
			assert.Equal(t, v, s.AlchemyHearthView(tc.userId, now+86399))
			assert.Nil(t, s.AlchemyHearth)
			wire, err := common.Marshal(v)
			require.NoError(t, err)
			for _, key := range []string{"target", "gentle", "steady", "fierce"} {
				assert.NotContains(t, string(wire), key)
			}

			a := Action{Type: "hearth_tune", ExpectedDay: v.Day, RequestId: "first", Flame: tc.flame}
			evs, err := save.TuneAlchemyHearth(tc.userId, a, now)
			require.NoError(t, err)
			assert.Contains(t, evs, Ev{K: "hearth_tune", S: tc.grade, V: tc.offset, N: tc.points, Exp: tc.exp})
			got := s.AlchemyHearthView(tc.userId, now)
			assert.Equal(t, 2, got.Remaining)
			assert.Equal(t, tc.points, got.Resonance)
			assert.Equal(t, &HearthFeedback{Flame: tc.flame, Grade: tc.grade, Offset: tc.offset, Points: tc.points, Herb: tc.herb, Exp: tc.exp}, got.Last)
			assert.Equal(t, Cost{Herb: tc.herb}, s.Res)
			assert.Equal(t, tc.exp, save.Hero.Exp)
			assert.Equal(t, rng, s.Rng)
		})
	}
}

func TestAlchemyHearthGiftAndDailyLimit(t *testing.T) {
	now := time.Date(2026, 12, 25, 23, 59, 59, 0, time.UTC).Unix()
	for _, tc := range []struct {
		name                        string
		flames                      []string
		giftAt, points, herb, stone int
		exp                         float64
	}{
		{"early", []string{FireFierce, FireFierce, FireFierce}, 2, 6, 44, 30, 24},
		{"exact", []string{FireGentle, FireSteady, FireFierce}, 3, 4, 32, 30, 16},
		{"cross", []string{FireFierce, FireSteady, FireFierce}, 3, 5, 40, 30, 20},
		{"miss", []string{FireGentle, FireGentle, FireGentle}, 0, 3, 0, 0, 0},
	} {
		t.Run(tc.name, func(t *testing.T) {
			save := newHearthSave(t, now)
			save.Sect.Res = Cost{}
			a := Action{Type: "hearth_tune", ExpectedDay: "2026-12-25"}
			for i, flame := range tc.flames {
				a.Flame, a.RequestId = flame, []string{"one", "two", "three"}[i]
				evs, err := save.TuneAlchemyHearth(1, a, now)
				require.NoError(t, err)
				assert.Equal(t, tc.giftAt == i+1, hasEv(evs, "hearth_gift"))
				data, err := save.Encode()
				require.NoError(t, err)
				save, err = ParseSave(data)
				require.NoError(t, err)
				v := save.Sect.AlchemyHearthView(1, now)
				assert.Equal(t, tc.giftAt > 0 && tc.giftAt <= i+1, v.Claimed)
				assert.Equal(t, 2-i, v.Remaining)
			}
			v := save.Sect.AlchemyHearthView(1, now)
			assert.Equal(t, tc.points, v.Resonance)
			if v.Claimed {
				assert.Equal(t, 12.0, v.GiftExp)
			}
			assert.Equal(t, tc.exp, save.Hero.Exp)
			assert.Equal(t, Cost{Herb: tc.herb, Stone: tc.stone}, save.Sect.Res)

			before, err := save.Encode()
			require.NoError(t, err)
			a.RequestId = "four"
			_, err = save.TuneAlchemyHearth(1, a, now)
			assert.ErrorIs(t, err, ErrUnavailable)
			_, err = save.TuneAlchemyHearth(1, a, now+1)
			assert.ErrorIs(t, err, ErrStaleState)
			tomorrow := save.Sect.AlchemyHearthView(1, now+1)
			assert.Equal(t, "2026-12-26", tomorrow.Day)
			assert.Equal(t, "jade", tomorrow.Clue)
			assert.Equal(t, 3, tomorrow.Remaining)
			assert.Zero(t, tomorrow.Resonance)
			assert.False(t, tomorrow.Claimed)
			assert.Nil(t, tomorrow.Last)
			after, err := save.Encode()
			require.NoError(t, err)
			assert.Equal(t, before, after)

			a.ExpectedDay, a.Flame = tomorrow.Day, FireSteady
			_, err = save.TuneAlchemyHearth(1, a, now+1)
			require.NoError(t, err)
			assert.Equal(t, 2, save.Sect.AlchemyHearthView(1, now+1).Resonance)
			a.ExpectedDay = v.Day
			_, err = save.TuneAlchemyHearth(1, a, now)
			assert.ErrorIs(t, err, ErrStaleState, "clock rollback cannot reopen yesterday")
			assert.Nil(t, save.Sect.ViewForUser(1, now).AlchemyHearth, "do not advertise attempts while the clock is behind the save")
		})
	}
}

func TestAlchemyHearthLegacySaveAndReplay(t *testing.T) {
	now := time.Date(2026, 12, 25, 12, 0, 0, 0, time.UTC).Unix()
	save := &Save{Sect: NewSect(5, now)}
	data, err := save.Encode()
	require.NoError(t, err)
	require.Contains(t, data, `"schema":23`)
	require.NotContains(t, data, "alchemy_hearth")
	save, err = ParseSave(data)
	require.NoError(t, err)
	a := Action{Type: "hearth_tune", ExpectedDay: "2026-12-25", RequestId: "a", Flame: FireFierce}
	_, err = save.TuneAlchemyHearth(1, a, now)
	require.NoError(t, err)
	assert.Zero(t, save.Sect.AlchemyHearthView(1, now).Last.Exp)
	_, err = save.TuneAlchemyHearth(1, a, now)
	assert.ErrorIs(t, err, ErrReplayed)
	a.Flame = FireGentle
	_, err = save.TuneAlchemyHearth(1, a, now)
	assert.ErrorIs(t, err, ErrRequestReused)
	assert.Equal(t, 2, save.Sect.AlchemyHearthView(1, now).Remaining)
	assert.Nil(t, save.Hero)
}

func TestAlchemyHearthRewardCapacity(t *testing.T) {
	now := time.Date(2026, 12, 25, 12, 0, 0, 0, time.UTC).Unix()
	save := newHearthSave(t, now)
	h := save.Hero
	h.Layer = MaxLayer
	h.Exp = ExpNeed(h.Realm, h.Layer) - 9
	a := Action{Type: "hearth_tune", ExpectedDay: "2026-12-25", RequestId: "a", Flame: FireFierce}
	_, err := save.TuneAlchemyHearth(1, a, now)
	require.NoError(t, err)
	a.RequestId = "b"
	save.Sect.Res.Stone = math.MaxInt
	_, err = save.TuneAlchemyHearth(1, a, now)
	assert.ErrorIs(t, err, ErrItemLimit)
	assert.Equal(t, 2, save.Sect.AlchemyHearthView(1, now).Remaining)
	save.Sect.Res.Stone = 0
	_, err = save.TuneAlchemyHearth(1, a, now)
	require.NoError(t, err)
	v := save.Sect.AlchemyHearthView(1, now)
	assert.Equal(t, 4.0, v.Last.Exp)
	assert.Equal(t, 1.0, v.GiftExp)
	assert.True(t, h.Bottleneck())
}

func TestWorldFullAfterProductionIsAtomic(t *testing.T) {
	const now = int64(1798156800)
	day, target := hearthForecast(1, now)
	sector := 0
	for _, a := range []Action{
		{Type: "hearth_tune", Flame: Fires[target].Key, RequestId: "heat", ExpectedDay: day},
		{Type: "tome_milestone_claim", Tier: 1, RequestId: "read"},
		{Type: "merit_stipend", ExpectedDay: day},
		{Type: "patrol_bounty", Sector: &sector, Disciple: 1, RequestId: "patrol", ExpectedDay: day},
	} {
		t.Run(a.Type, func(t *testing.T) {
			s := tomeSect(now-3600, 3)
			s.Res = Cost{Stone: math.MaxInt - 1, Herb: math.MaxInt - 1, Ore: math.MaxInt}
			s.RecruitAt, s.NextEventAt = now, now
			before, err := common.Marshal(s)
			require.NoError(t, err)
			var events []Ev
			if a.Type == "hearth_tune" {
				events, err = (&Save{Sect: s}).TuneAlchemyHearth(1, a, now)
			} else {
				events, err = s.Apply(a, now)
			}
			require.Error(t, err)
			assert.Empty(t, events)
			after, err := common.Marshal(s)
			require.NoError(t, err)
			assert.JSONEq(t, string(before), string(after))
			s.Res = Cost{}
			if a.Type == "hearth_tune" {
				_, err = (&Save{Sect: s}).TuneAlchemyHearth(1, a, now)
			} else {
				_, err = s.Apply(a, now)
			}
			require.NoError(t, err)
			assert.Equal(t, now, s.Last)
		})
	}
}
func TestWorldHearthRejectsForgedResonance(t *testing.T) {
	sv := newHearthSave(t, 100)
	day, target := hearthForecast(1, 100)
	s := sv.Sect
	s.AlchemyHearth = &AlchemyHearth{Day: day, Resonance: 3}
	_, err := sv.TuneAlchemyHearth(1, Action{Flame: Fires[target].Key, RequestId: "a", ExpectedDay: day}, 100)
	require.Error(t, err)
	assert.Empty(t, s.AlchemyHearth.Turns)
	assert.Nil(t, s.AlchemyHearthView(1, 100))
}

func TestWorldInvalidExpCannotConsumeDailyRewards(t *testing.T) {
	sv := newHearthSave(t, 100)
	s, h := sv.Sect, sv.Hero
	h.Exp = math.NaN()
	day, target := hearthForecast(1, 100)
	_, err := sv.TuneAlchemyHearth(1, Action{Flame: Fires[target].Key, RequestId: "a", ExpectedDay: day}, 101)
	assert.Error(t, err)
	assert.Nil(t, s.AlchemyHearth)
	s.Buildings[BuildingHall] = ManualMinHall
	s.Manuals = []*SectManual{{School: ManualSchoolArray, Level: 3}}
	_, err = s.ApplyWithHero(Action{Type: "tome_study", RequestId: "b", ExpectedDay: day}, 101, h)
	assert.Error(t, err)
	assert.Nil(t, s.TomeStudy)
	assert.Nil(t, sv.SparBountyView(1, 101))
	assert.Equal(t, int64(100), s.Last)
}

func TestDamagedDailyReceiptsCannotExposeNonFiniteExperience(t *testing.T) {
	s := tomeSect(100, 3)
	day, target := hearthForecast(1, 100)
	s.AlchemyHearth = &AlchemyHearth{Day: day, Turns: []HearthTurn{{RequestId: "first", Flame: Fires[target].Key}}, Resonance: 2, LastExp: math.Inf(1)}
	assert.Nil(t, s.AlchemyHearthView(1, 100))
	s.TomeStudy = &TomeStudyRecord{Day: day, Days: 1, Exp: math.NaN()}
	assert.Nil(t, s.TomeStudyView(100))
}

func TestDailyRewardsCannotPredateSectCreation(t *testing.T) {
	const day = "1970-01-01"
	t.Run("hearth_tune", func(t *testing.T) {
		// 旧宗门可以没有主角，温养仍须等到开宗时刻。
		sv := &Save{Sect: NewSect(91, 101)}
		tune := Action{Type: "hearth_tune", ExpectedDay: day, RequestId: "heat", Flame: FireSteady}
		before, err := sv.Encode()
		require.NoError(t, err)
		_, err = sv.TuneAlchemyHearth(1, tune, 100)
		require.ErrorIs(t, err, ErrStaleState)
		after, err := sv.Encode()
		require.NoError(t, err)
		assert.Equal(t, before, after)
		_, err = sv.TuneAlchemyHearth(1, tune, 101)
		require.NoError(t, err)
	})

	// 主角时钟正常且资源充足，请求早于开宗时也不能扣费、领礼或消耗次数。
	for _, action := range []HeroAction{
		incenseAction(2, day),
		{Type: "open_curio_box", ExpectedDay: day, RequestId: "box"},
	} {
		t.Run(action.Type, func(t *testing.T) {
			save := newHearthSave(t, 101)
			save.Hero.Last = 100
			before, err := save.Encode()
			require.NoError(t, err)
			_, err = save.HeroApply(action, 100, day, 0)
			require.ErrorIs(t, err, ErrStaleState)
			after, err := save.Encode()
			require.NoError(t, err)
			assert.Equal(t, before, after)
			_, err = save.HeroApply(action, 101, day, 0)
			require.NoError(t, err)
		})
	}
}
