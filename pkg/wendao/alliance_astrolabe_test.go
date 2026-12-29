package wendao

import (
	"math"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestAllianceAstrolabeMilestonesAndDailyLimit(t *testing.T) {
	sect := NewSect(42, 0)
	sect.Res = Cost{}
	const week = "2027-W01"

	events, err := sect.InfuseAllianceAstrolabe(week, "2027-01-04")
	require.NoError(t, err)
	assert.Equal(t, []Ev{{K: "res", S: "stone", N: AllianceAstrolabeDailyStone}, {K: "res", S: "rep", N: AllianceAstrolabeDailyRep}}, events)
	assert.Equal(t, Cost{Stone: AllianceAstrolabeDailyStone, Rep: AllianceAstrolabeDailyRep}, sect.Res)
	_, err = sect.InfuseAllianceAstrolabe(week, "2027-01-04")
	assert.ErrorIs(t, err, ErrUnavailable)

	for _, day := range []string{"2027-01-05", "2027-01-06"} {
		_, err = sect.InfuseAllianceAstrolabe(week, day)
		require.NoError(t, err)
	}
	view := sect.AllianceAstrolabeView(AllianceAstrolabeState{Week: week, Points: 3}, week, "2027-01-06")
	assert.True(t, view.Participated)
	assert.True(t, view.Infused)
	assert.True(t, view.Claimable)
	assert.True(t, view.Tiers[0].Reached)

	events, err = sect.ClaimAllianceAstrolabe(week, 3, 0)
	require.NoError(t, err)
	assert.Equal(t, []Ev{{K: "res", S: "stone", N: 50}, {K: "res", S: "herb", N: 10}}, events)
	assert.True(t, sect.AstrolabeTierMask&AllianceAstrolabeTierFirst != 0)
	_, err = sect.ClaimAllianceAstrolabe(week, 3, 0)
	assert.ErrorIs(t, err, ErrUnavailable)

	_, err = sect.InfuseAllianceAstrolabe("2027-W02", "2027-01-11")
	require.NoError(t, err)
	assert.Zero(t, sect.AstrolabeTierMask, "a new UTC week starts a fresh claim mask")
}

func TestAllianceAstrolabeUTCWeekAndCrossAllianceMask(t *testing.T) {
	lateSunday := time.Date(2027, 1, 3, 23, 30, 0, 0, time.FixedZone("UTC-8", -8*60*60))
	assert.Equal(t, "2027-01-04", AllianceAstrolabeDay(lateSunday))
	assert.Equal(t, "2027-W01", AllianceAstrolabeWeek(lateSunday))

	sect := NewSect(7, 0)
	sect.AstrolabeWeek = "2027-W01"
	sect.AstrolabeDay = "2027-01-04"
	sect.AstrolabeTierMask = AllianceAstrolabeTierFirst
	view := sect.AllianceAstrolabeView(AllianceAstrolabeState{Week: "2027-W01", Points: 15}, "2027-W01", "2027-01-05")
	assert.True(t, view.Participated)
	assert.True(t, view.Tiers[0].Claimed)
	assert.False(t, view.Tiers[0].Claimable)
	assert.True(t, view.Tiers[1].Claimable, "the compact mask carries the same-week no-double-claim rule across alliances")
	_, err := sect.InfuseAllianceAstrolabe("2027-W01", "2027-01-04")
	assert.ErrorIs(t, err, ErrUnavailable)
}

func TestAllianceAstrolabeSave23AndTierBoundaries(t *testing.T) {
	save, err := ParseSave(`{"schema":23,"sect":{"buildings":{"hall":1}}}`)
	require.NoError(t, err)
	data, err := save.Encode()
	require.NoError(t, err)
	assert.NotContains(t, data, "astrolabe_")
	const week, day = "2026-W53", "2027-01-03"
	assert.Equal(t, week, AllianceAstrolabeWeek(time.Date(2027, 1, 3, 23, 59, 59, 0, time.UTC)))
	_, err = save.Sect.InfuseAllianceAstrolabe(week, day)
	require.NoError(t, err)
	for i, tier := range []struct {
		points int
		stone  int
		herb   int
	}{{3, 50, 10}, {8, 90, 20}, {15, 140, 35}} {
		before := save.Sect.Res
		_, err = save.Sect.ClaimAllianceAstrolabe(week, tier.points-1, i)
		assert.ErrorIs(t, err, ErrUnavailable)
		assert.Equal(t, before, save.Sect.Res)
		_, err = save.Sect.ClaimAllianceAstrolabe(week, tier.points, i)
		require.NoError(t, err)
		before.Stone += tier.stone
		before.Herb += tier.herb
		assert.Equal(t, before, save.Sect.Res)
	}
	data, err = save.Encode()
	require.NoError(t, err)
	assert.Contains(t, data, `"schema":23`)
	save, err = ParseSave(data)
	require.NoError(t, err)
	assert.Equal(t, week, save.Sect.AstrolabeWeek)
	assert.Equal(t, day, save.Sect.AstrolabeDay)
	assert.Equal(t, 7, save.Sect.AstrolabeTierMask)
	_, err = save.Sect.ClaimAllianceAstrolabe(week, 15, -1)
	assert.ErrorIs(t, err, ErrUnavailable)
	_, err = save.Sect.InfuseAllianceAstrolabe(week, "2027-01-02")
	assert.ErrorIs(t, err, ErrStaleState)
	_, err = save.Sect.InfuseAllianceAstrolabe("2027-W01", "2027-01-04")
	require.NoError(t, err)
	_, err = save.Sect.ClaimAllianceAstrolabe("2027-W01", 3, 0)
	require.NoError(t, err)
}

func TestAllianceAstrolabeStockLimit(t *testing.T) {
	sect := NewSect(3, 0)
	sect.Res = Cost{Stone: math.MaxInt - 1, Rep: math.MaxInt, Herb: math.MaxInt - 2}
	events, err := sect.InfuseAllianceAstrolabe("2027-W01", "2027-01-04")
	require.NoError(t, err)
	assert.Equal(t, []Ev{{K: "res", S: "stone", N: 1}}, events)
	events, err = sect.ClaimAllianceAstrolabe("2027-W01", 15, -1)
	require.NoError(t, err)
	assert.Equal(t, []Ev{{K: "res", S: "herb", N: 2}}, events)
	assert.Equal(t, Cost{Stone: math.MaxInt, Rep: math.MaxInt, Herb: math.MaxInt}, sect.Res)
}

func TestAstrolabeRejectsMismatchedDayAndEmptyPayout(t *testing.T) {
	s := NewSect(1, 0)
	for _, pair := range [][2]string{{"2026-W52", "2026-12-27"}, {"2026-W53", "2027-01-03"}, {"2027-W01", "2027-01-04"}} {
		_, err := s.InfuseAllianceAstrolabe(pair[0], pair[1])
		require.NoError(t, err)
	}
	before := auditSnapshot(t, s)
	_, err := s.InfuseAllianceAstrolabe("2027-W02", "2027-01-04")
	assert.Error(t, err)
	assert.Equal(t, before, auditSnapshot(t, s))
	state := AllianceAstrolabeState{Week: "2027-W01", Points: 15}
	s.AstrolabeWeek, s.AstrolabeDay = state.Week, "2027-01-06"
	assert.False(t, s.AllianceAstrolabeView(state, state.Week, "2027-01-05").Claimable)
	s.Res = Cost{Stone: math.MaxInt, Herb: math.MaxInt, Rep: math.MaxInt}
	assert.False(t, s.AllianceAstrolabeView(state, state.Week, s.AstrolabeDay).Claimable)
	_, err = s.ClaimAllianceAstrolabe(state.Week, 15, -1)
	assert.Error(t, err)
	assert.Zero(t, s.AstrolabeTierMask)
	_, err = s.InfuseAllianceAstrolabe(state.Week, "2027-01-07")
	assert.Error(t, err)
	assert.Equal(t, "2027-01-06", s.AstrolabeDay)
}
