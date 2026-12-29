package wendao

import (
	"math"
	"strconv"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestPatrolBountyGenerationIsDeterministicAndUTCDaily(t *testing.T) {
	now := time.Date(2026, 12, 25, 0, 0, 0, 0, time.UTC).Unix()
	s := NewSect(99, now)
	rng := s.Rng
	first := s.View(now).PatrolBounty
	require.NotNil(t, first)
	require.Len(t, first.Bounties, 3)
	assert.Equal(t, "2026-12-25", first.Day)
	assert.Equal(t, first, s.View(now+86399).PatrolBounty)
	assert.Equal(t, rng, s.Rng)
	for i, route := range first.Bounties {
		assert.Equal(t, i, route.Sector)
		assert.GreaterOrEqual(t, route.Element, 0)
		assert.Less(t, route.Element, Elements)
		assert.Positive(t, route.Reward.Stone+route.Reward.Herb+route.Reward.Ore)
	}
	next := s.PatrolBountyView(now + 86400)
	require.NotNil(t, next)
	assert.Equal(t, "2026-12-26", next.Day)
	assert.NotEqual(t, first.Bounties, next.Bounties)
	for omen, want := range []int{3, 0, 4, 2, 1} {
		got, ok := PatrolCounterElement(omen)
		require.True(t, ok)
		assert.Equal(t, want, got)
	}
}

func TestPatrolBountyEligibility(t *testing.T) {
	now := time.Date(2026, 12, 25, 8, 0, 0, 0, time.UTC).Unix()
	s := NewSect(7, now)
	d := s.Disciples[0]
	sector := 0
	a := Action{Type: "patrol_bounty", Sector: &sector, Disciple: d.Id, ExpectedDay: "2026-12-25", RequestId: "retry"}
	store := NewStorehouse(1, now)
	assert.Nil(t, store.PatrolBountyView(now))
	_, err := store.Apply(a, now)
	require.ErrorIs(t, err, ErrUnavailable)
	s.Disciples = nil
	assert.Nil(t, s.PatrolBountyView(now))
	_, err = s.Apply(a, now)
	require.ErrorIs(t, err, ErrUnavailable)

	for _, away := range []*Disciple{
		{Id: d.Id, Mission: 1}, {Id: d.Id, Outpost: 2}, {Id: d.Id, Injured: now + 1},
	} {
		s.Disciples = []*Disciple{away}
		assert.Nil(t, s.PatrolBountyView(now))
		_, err = s.Apply(a, now)
		require.ErrorIs(t, err, ErrUnavailable)
	}
	s.Disciples = []*Disciple{d}
	s.Expedition = &Expedition{Team: []int{d.Id}}
	assert.Nil(t, s.PatrolBountyView(now))
	_, err = s.Apply(a, now)
	require.ErrorIs(t, err, ErrUnavailable)
	s.Expedition = nil
	a.Disciple = 999
	_, err = s.Apply(a, now)
	require.ErrorIs(t, err, ErrUnavailable)
	a.Disciple, d.Injured = d.Id, now
	assert.NotNil(t, s.PatrolBountyView(now))
	_, err = s.Apply(a, now)
	require.NoError(t, err)
	assert.Equal(t, 1, s.PatrolCount)
}

func TestPatrolBountyCounterAndDailyClaim(t *testing.T) {
	now := time.Date(2026, 12, 25, 23, 59, 59, 0, time.UTC).Unix()
	s := NewSect(7, now)
	route := s.PatrolBounties(now)[0]
	counter, ok := PatrolCounterElement(route.Element)
	require.True(t, ok)
	s.Disciples[0].Element = counter
	s.Res = Cost{}
	sector := 0
	a := Action{Type: "patrol_bounty", Sector: &sector, Disciple: s.Disciples[0].Id, ExpectedDay: "2026-12-25", RequestId: "first"}
	events, err := s.Apply(a, now)
	require.NoError(t, err)
	want := Cost{Stone: 55, Herb: 21, Ore: 10}
	assert.Equal(t, want, s.Res)
	require.NotEmpty(t, events)
	order := events[len(events)-1]
	assert.Equal(t, "patrol_bounty", order.K)
	assert.Equal(t, &PatrolBountyReward{
		Sector: 0, Element: route.Element, Disciple: a.Disciple, BonusPct: 30,
		Base: Cost{Stone: 42, Herb: 16, Ore: 8}, Gain: want, PatrolCount: 1,
	}, order.Patrol)
	_, err = s.Apply(a, now)
	require.ErrorIs(t, err, ErrReplayed)
	a.RequestId = "second"
	_, err = s.Apply(a, now)
	require.ErrorIs(t, err, ErrUnavailable)
	assert.Equal(t, want, s.Res)

	next := now + 1
	_, err = s.Apply(a, next)
	require.ErrorIs(t, err, ErrStaleState)
	assert.Equal(t, now, s.Last)
	v := s.PatrolBountyView(next)
	require.NotNil(t, v)
	assert.False(t, v.Claimed)
	assert.Nil(t, v.ClaimedSector)
	assert.Nil(t, v.Gain)
	assert.Equal(t, 1, v.PatrolCount)
	sector, a.ExpectedDay = 2, v.Day
	s.Disciples[0].Element = v.Bounties[sector].Element
	_, err = s.Apply(a, next)
	require.NoError(t, err)
	assert.Equal(t, 2, s.PatrolCount)
	assert.Equal(t, &Cost{Stone: 24, Herb: 14, Ore: 34}, s.PatrolGain)
	assert.Zero(t, s.PatrolBonusPct)

	// An older save without Last must still respect the latest claimed day.
	s.Last = 0
	a.ExpectedDay, a.RequestId = "2026-12-25", "rollback"
	_, err = s.Apply(a, now)
	require.ErrorIs(t, err, ErrStaleState)
	assert.True(t, s.PatrolBountyView(now).ClockStale)
	assert.Equal(t, 2, s.PatrolCount)
}

func TestPatrolBountySchema23Milestones(t *testing.T) {
	now := time.Date(2026, 12, 25, 8, 0, 0, 0, time.UTC).Unix()
	save, err := ParseSave(`{"schema":23,"sect":{"version":1,"buildings":{"hall":1},"disciples":[{"id":1,"talent":1,"layer":1}]}}`)
	require.NoError(t, err)
	require.NotNil(t, save.Sect)
	save.Sect.Last = now
	assert.Zero(t, save.Sect.PatrolBountyView(now).PatrolCount)
	for i, target := range []int{5, 15, 30} {
		save.Sect.PatrolCount = target - 1
		before := save.Sect.PatrolBountyView(now)
		require.Len(t, before.Milestones, 3)
		assert.False(t, before.Milestones[i].Claimed)
		sector := 0
		_, err = save.Sect.Apply(Action{Type: "patrol_bounty", Sector: &sector, Disciple: 1,
			ExpectedDay: before.Day, RequestId: strconv.Itoa(target)}, now)
		require.NoError(t, err)
		data, err := save.Encode()
		require.NoError(t, err)
		save, err = ParseSave(data)
		require.NoError(t, err)
		assert.Equal(t, 23, save.Schema)
		after := save.Sect.PatrolBountyView(now)
		require.NotNil(t, after)
		assert.Equal(t, target, after.PatrolCount)
		assert.True(t, after.Claimed)
		assert.Equal(t, &sector, after.ClaimedSector)
		assert.Equal(t, 1, after.ClaimedDisciple)
		assert.Equal(t, []PatrolBountyMilestone{
			{Target: 5, Claimed: true}, {Target: 15, Claimed: target >= 15}, {Target: 30, Claimed: target >= 30},
		}, after.Milestones)
		now += 86400
		save.Sect.Last = now
		assert.Equal(t, after.Milestones, save.Sect.PatrolBountyView(now).Milestones)
	}
}

func TestPatrolBountyValidationClockAndFullStore(t *testing.T) {
	now := time.Date(2026, 12, 25, 8, 0, 0, 0, time.UTC).Unix()
	s := NewSect(8, now-3600)
	a := Action{Type: "patrol_bounty", Disciple: s.Disciples[0].Id, ExpectedDay: "2026-12-25", RequestId: "retry"}
	_, err := s.Apply(a, now)
	require.ErrorIs(t, err, ErrAction)
	for _, sector := range []int{-1, 3} {
		a.Sector = &sector
		_, err = s.Apply(a, now)
		require.ErrorIs(t, err, ErrAction)
	}
	a.Sector = new(int)
	unreceipted := a
	unreceipted.RequestId = ""
	_, err = s.Apply(unreceipted, now)
	require.ErrorIs(t, err, ErrAction)
	_, err = s.Apply(a, s.Last-1)
	require.ErrorIs(t, err, ErrStaleState)
	s.Res = Cost{Stone: math.MaxInt, Herb: math.MaxInt, Ore: math.MaxInt}
	assert.True(t, s.PatrolBountyView(now).Full)
	_, err = s.Apply(a, now)
	require.ErrorIs(t, err, ErrUnavailable)
	assert.Equal(t, now-3600, s.Last)
	assert.Zero(t, s.PatrolCount)
	assert.Empty(t, s.PatrolRequestID)
	assert.False(t, s.PatrolClaimed)

	// The last stone slot goes to offline production. Only two ore fit.
	s.Res.Stone--
	s.Res.Ore -= 2
	s.Buildings[BuildingMine] = 0
	events, err := s.Apply(a, now)
	require.NoError(t, err)
	assert.Equal(t, Cost{Stone: math.MaxInt, Herb: math.MaxInt, Ore: math.MaxInt}, s.Res)
	assert.Equal(t, &Cost{Ore: 2}, s.PatrolBountyView(now).Gain)
	assert.Contains(t, events, Ev{K: "res", S: "ore", N: 2})
	assert.NotContains(t, events, Ev{K: "res", S: "stone", N: 1})
}

func TestWorldPatrolDamagedRosterDoesNotTick(t *testing.T) {
	s := NewSect(7, 0)
	s.Disciples[1].Talent = math.MaxInt
	sector := 1
	_, err := s.Apply(Action{Type: "patrol_bounty", ExpectedDay: "1970-01-01", RequestId: "p", Sector: &sector, Disciple: 1}, 1)
	assert.Error(t, err)
	assert.Zero(t, s.Last)
	assert.Zero(t, s.PatrolCount)
}
