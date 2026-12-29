package wendao

import (
	"math"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestWorldTournamentStatsAndDayRollback(t *testing.T) {
	s, tour := newTestTournament(t)
	s.Stats.Wins = math.MaxInt
	s.Res.Stone = math.MaxInt - 1
	s.Pills[PillHeal] = math.MaxInt
	tour.Wins, tour.Pills = 2, 1
	gain := s.RecordTournament(tour, "2027-01-01", 1)
	assert.Equal(t, 1, gain.Stone)
	assert.Equal(t, math.MaxInt, s.Res.Stone)
	assert.Equal(t, math.MaxInt, s.Pills[PillHeal])
	assert.Equal(t, math.MaxInt, s.Stats.Wins)
	s.Stats.DayRuns = DailyRewardRuns
	assert.Empty(t, s.RecordTournament(tour, "2026-12-31", 2))
	assert.Empty(t, s.RecordTournament(tour, "2027-01-01", 3))
	assert.Equal(t, "2027-01-01", s.Stats.Day)
}
func TestWorldTournamentCorruptFightersRejected(t *testing.T) {
	_, tour := newTestTournament(t)
	tour.Fighters[0] = nil
	rng := tour.Rng
	assert.ErrorIs(t, tour.Play("pick", 0), ErrAction)
	assert.Equal(t, rng, tour.Rng)
	_, tour = newTestTournament(t)
	tour.Base = math.NaN()
	assert.Error(t, tour.Play("pick", 0))
	tour.Base = math.Inf(1)
	assert.Error(t, tour.Play("pick", 0))
	_, tour = newTestTournament(t)
	tour.Phase = PhaseDuel
	tour.Current = math.MaxInt
	assert.Error(t, tour.Play(MoveGuard, 0))
}
func TestWorldTournamentLegacyPower(t *testing.T) {
	s := NewSect(1, 0)
	d := s.Disciples[0]
	d.Realm = math.MaxInt
	_, err := NewTournament(1, s, []int{d.Id}, 0)
	assert.Error(t, err)
	d.Realm = 1
	d.Element = -1
	_, err = NewTournament(1, s, []int{d.Id}, 0)
	assert.Error(t, err)
	assert.Zero(t, ElementEdge(-1, 0))
}
func TestWorldTournamentLargeHPComparison(t *testing.T) {
	_, tour := newTestTournament(t)
	require.NoError(t, tour.Play("pick", 0))
	me, o := tour.Fighters[0], tour.Opponent
	me.Hp, me.MaxHp = math.MaxInt-1, math.MaxInt
	o.Hp, o.MaxHp = 500, 1000
	tour.Turn, tour.Intent = DuelTurns-1, MoveGuard
	require.NoError(t, tour.Play(MoveMeditate, 0))
	assert.Equal(t, 1, tour.Wins)
	assert.Equal(t, math.MaxInt, me.Hp)
}
