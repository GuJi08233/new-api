package wendao

import (
	"math"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestAllianceBountyWeeklyRotation(t *testing.T) {
	s := NewSect(1, 0)
	state := AllianceBountyState{}
	first := s.AllianceBounties("2026-W53", state, 1)
	assert.Equal(t, first, s.AllianceBounties("2026-W53", state, 2))
	next := s.AllianceBounties("2027-W01", state, 1)
	for i, kind := range []string{"donate", "assist", "attack"} {
		assert.Equal(t, i, first[i].Index)
		assert.Equal(t, kind, first[i].Kind)
		assert.Equal(t, kind, next[i].Kind)
		assert.Equal(t, 6, first[i].Target)
		assert.Equal(t, first[(i+1)%3].Reward, next[i].Reward)
		assert.NotEqual(t, first[i].Reward, next[i].Reward)
		assert.False(t, first[i].Completed)
		assert.False(t, first[i].Claimable)
	}
}

func TestAllianceBountyParticipationAndClaims(t *testing.T) {
	const week = "2026-W01"
	s := NewSect(1, 0)
	s.Res = Cost{}
	state := AllianceBountyState{}
	for i := 0; i < 6; i++ {
		state.Record(AllianceBountyDonate, 1)
		state.Record(AllianceBountyAssist, 1)
		if i < 5 {
			state.Record(AllianceBountyAttack, 1)
		}
	}
	// 其他人达标不能让未出力的掌门领奖。只讨伐一次后即可领取捐献和互助两档。
	inactive := s.AllianceBounties(week, state, 2)
	assert.True(t, inactive[0].Completed)
	assert.False(t, inactive[0].Claimable)
	_, _, err := s.ClaimAllianceBounty(week, state, 2, -1, "inactive")
	assert.ErrorIs(t, err, ErrUnavailable)
	_, _, err = s.ClaimAllianceBounty(week, state, 1, AllianceBountyAttack, "incomplete")
	assert.ErrorIs(t, err, ErrUnavailable)
	for _, index := range []int{-2, 3} {
		_, _, err = s.ClaimAllianceBounty(week, state, 1, index, "invalid")
		assert.ErrorIs(t, err, ErrAction)
	}
	assert.Zero(t, s.Res)
	state.Record(AllianceBountyAttack, 2)
	contribution, events, err := s.ClaimAllianceBounty(week, state, 2, AllianceBountyDonate, "single")
	require.NoError(t, err)
	assert.Equal(t, int64(20), contribution)
	assert.Equal(t, Cost{Stone: 120, Herb: 30, Rep: 12}, s.Res)
	assert.Equal(t, []Ev{{K: "res", S: "stone", N: 120}, {K: "res", S: "herb", N: 30}, {K: "res", S: "rep", N: 12}}, events)
	s.SyncAllianceBoss(week, "2025-12-29", 1, 1, 1)
	contribution, _, err = s.ClaimAllianceBounty(week, state, 2, -1, "all")
	require.NoError(t, err)
	assert.Equal(t, int64(40), contribution)
	assert.Equal(t, Cost{Stone: 480, Herb: 120, Rep: 48}, s.Res)
	for _, bounty := range s.AllianceBounties(week, state, 2) {
		assert.True(t, bounty.Claimed)
		assert.False(t, bounty.Claimable)
	}
	_, _, err = s.ClaimAllianceBounty(week, state, 2, -1, "nothing-left")
	assert.ErrorIs(t, err, ErrUnavailable)
	assert.Equal(t, Cost{Stone: 480, Herb: 120, Rep: 48}, s.Res)
}

func TestAllianceBountyPartialClaimAndWeekRollback(t *testing.T) {
	s := NewSect(1, 0)
	state := AllianceBountyState{Progress: [3]int{6, 3, 0}, Contributors: []int{1}}
	contribution, _, err := s.ClaimAllianceBounty("2026-W53", state, 1, -1, "weekly")
	require.NoError(t, err)
	assert.Equal(t, int64(20), contribution)
	state.Progress[1] = 6
	assert.True(t, s.AllianceBounties("2026-W53", state, 1)[1].Claimable)
	_, _, err = s.ClaimAllianceBounty("2027-W01", state, 1, 0, "weekly")
	require.NoError(t, err)
	before := s.Res
	_, _, err = s.ClaimAllianceBounty("2026-W53", state, 1, 1, "rollback")
	assert.ErrorIs(t, err, ErrStaleState)
	assert.Equal(t, before, s.Res)
	assert.True(t, s.AllianceBounties("2027-W01", state, 1)[0].Claimed)
}

func TestAllianceBountyInvalidContributorsAndCapacity(t *testing.T) {
	state := AllianceBountyState{Progress: [3]int{math.MaxInt, 6, 0}, Contributors: []int{0, 1}}
	s := NewSect(1, 0)
	const week = "2026-W53"
	assert.False(t, s.AllianceBounties(week, state, 0)[0].Claimable)
	_, _, err := s.ClaimAllianceBounty(week, state, 0, 0, "claim")
	assert.Error(t, err)
	s.Res = Cost{Stone: math.MaxInt, Herb: math.MaxInt, Rep: math.MaxInt}
	before := auditSnapshot(t, s)
	assert.False(t, s.AllianceBounties(week, state, 1)[1].Claimable)
	_, _, err = s.ClaimAllianceBounty(week, state, 1, -1, "full")
	assert.Error(t, err)
	assert.Equal(t, before, auditSnapshot(t, s))
	state.Record(0, 1)
	assert.Equal(t, math.MaxInt, state.Progress[0])
	require.NotPanics(t, func() { state.Record(-1, 1) })
}
