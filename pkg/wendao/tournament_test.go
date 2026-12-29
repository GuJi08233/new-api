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

func TestTournamentRejectsInvalidCountersBeforeCombat(t *testing.T) {
	for _, field := range []string{"wins", "fought", "pills"} {
		t.Run(field, func(t *testing.T) {
			_, tour := newTestTournament(t)
			require.NoError(t, tour.Play("pick", 0))
			tour.Opponent.Hp, tour.Intent = 1, MoveGuard
			switch field {
			case "wins":
				tour.Wins = math.MaxInt
			case "fought":
				tour.Fighters[0].Fought = math.MaxInt
			case "pills":
				tour.Pills = math.MaxInt
			}
			rng := tour.Rng
			require.ErrorIs(t, tour.Play(MoveStrike, 0), ErrAction)
			assert.Equal(t, rng, tour.Rng)
			assert.Equal(t, 1, tour.Opponent.Hp)
			assert.Zero(t, tour.Turn)
		})
	}
}

func TestTournamentCannotStartWithZeroPowerOrBackdatedTeam(t *testing.T) {
	s := NewSect(1, 100)
	_, err := NewTournament(1, s, []int{1}, 99)
	assert.Error(t, err)
	s.Buildings[BuildingLibrary] = math.MaxInt
	_, err = NewTournament(1, s, []int{1}, 100)
	assert.Error(t, err)
}
