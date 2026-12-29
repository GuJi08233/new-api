package wendao

import (
	"math"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// 守擂弟子按阵容顺序满血上场(在外历练、受伤也照常守擂)，离开宗门的弟子跳过；全部打败才赢，输一场就结束。
func TestArenaBattleFacesTheLineupInOrder(t *testing.T) {
	home := NewSect(11, 0)
	away := NewSect(12, 0)
	away.Disciples[0].Injured = 5 * hour
	away.Disciples[1].Mission = 7
	lineup, err := away.ArenaLineup([]int{away.Disciples[1].Id, away.Disciples[0].Id})
	require.NoError(t, err)
	_, err = away.ArenaLineup([]int{away.Disciples[0].Id, away.Disciples[0].Id})
	assert.ErrorIs(t, err, ErrAction)
	_, err = away.ArenaLineup([]int{99})
	assert.ErrorIs(t, err, ErrAction)

	defenders := away.ArenaDefenders(append(lineup, 99))
	require.Len(t, defenders, 2, "a disciple who left the sect is skipped")
	assert.Equal(t, away.Disciples[1].Name, defenders[0].Name)
	assert.Equal(t, ArenaPower(defenders), defenders[0].Power+defenders[1].Power)

	tour, err := NewArenaBattle(5, home, []int{home.Disciples[0].Id}, defenders, 0)
	require.NoError(t, err)
	assert.Equal(t, 2, tour.Rounds())
	assert.Equal(t, defenders[0].Name, tour.Opponent.Name)
	for round := 0; round < 2; round++ {
		require.NoError(t, tour.Play("pick", 0))
		assert.Equal(t, defenders[round].Name, tour.Opponent.Name)
		assert.Equal(t, defenders[round].MaxHp, tour.Opponent.Hp, "each defender starts at full health")
		tour.Opponent.Hp, tour.Intent = 1, MoveGuard
		require.NoError(t, tour.Play(MoveStrike, 0))
	}
	assert.True(t, tour.Over())
	assert.True(t, tour.Champion())
	assert.Equal(t, defenders[0].MaxHp, defenders[0].Hp, "the battle never changes the defender's lineup")

	reward := home.RecordArena(tour, "2026-10-31", 0)
	assert.Equal(t, Cost{Stone: 20 * home.Buildings[BuildingHall] * 2, Rep: 4*2 + 8}, reward)
	assert.Equal(t, ArenaStats{
		Battles: 1, Wins: 1, Day: "2026-10-31", DayRuns: 1,
		Season: "2026-10", SeasonBattles: 1, SeasonWins: 1,
	}, home.Arena)
}

// 每天前 ArenaDailyRuns 次论剑才有资源，换一天重新计算。
func TestArenaDailyRewards(t *testing.T) {
	s := NewSect(13, 0)
	tour := &Tournament{Wins: 1, Arena: []*Fighter{{}, {}}}
	for range ArenaDailyRuns {
		assert.NotZero(t, s.RecordArena(tour, "2026-10-31", 0).Rep)
	}
	assert.Equal(t, Cost{}, s.RecordArena(tour, "2026-10-31", 0))
	assert.NotZero(t, s.RecordArena(tour, "2026-11-01", 0).Rep)
}

// 六档段位阈值、跨月赛季自动重置与四档月度里程碑领取（只发宗门资源/丹药/灵药，不发游戏币）。
func TestArenaRanksAndMonthlySeasonMilestones(t *testing.T) {
	cases := []struct {
		rating int
		key    string
		tier   int
	}{
		{0, "bronze", 1},
		{1049, "bronze", 1},
		{1050, "silver", 2},
		{1149, "silver", 2},
		{1150, "gold", 3},
		{1299, "gold", 3},
		{1300, "jade", 4},
		{1499, "jade", 4},
		{1500, "purple", 5},
		{1749, "purple", 5},
		{1750, "apex", 6},
		{2400, "apex", 6},
	}
	for _, tc := range cases {
		rank := ArenaRankOf(tc.rating)
		assert.Equal(t, tc.key, rank.Key, "rating %d", tc.rating)
		assert.Equal(t, tc.tier, rank.Tier, "rating %d", tc.rating)
	}

	s := NewSect(14, 0)
	winTour := &Tournament{Wins: 2, Arena: []*Fighter{{}, {}}}
	lossTour := &Tournament{Wins: 0, Arena: []*Fighter{{}, {}}}
	for range 5 {
		s.RecordArena(winTour, "2026-10-15", 0)
	}
	for range 7 {
		s.RecordArena(lossTour, "2026-10-16", 0)
	}
	s.RollArenaSeason("2026-10", 1180)
	assert.Equal(t, "2026-10", s.Arena.Season)
	assert.Equal(t, 12, s.Arena.SeasonBattles)
	assert.Equal(t, 5, s.Arena.SeasonWins)
	assert.Equal(t, 1180, s.Arena.SeasonPeak)

	summary := s.ArenaSeasonSummary("2026-10", 1120)
	assert.Equal(t, "silver", summary.Rank.Key)
	assert.Equal(t, 1180, summary.Peak, "peak never drops within the same season")
	require.Len(t, summary.Goals, 4)
	for _, g := range summary.Goals {
		assert.True(t, g.Reached)
		assert.False(t, g.Claimed)
	}

	_, err := s.ClaimArenaSeasonGoal(99, "2026-10", 1120)
	assert.ErrorIs(t, err, ErrAction)

	beforeStone := s.Res.Stone
	beforeHerb := s.Res.Herb
	beforeOre := s.Res.Ore
	beforeRep := s.Res.Rep
	evs1, err := s.ClaimArenaSeasonGoal(1, "2026-10", 1120)
	require.NoError(t, err)
	assert.NotEmpty(t, evs1)
	_, err = s.ClaimArenaSeasonGoal(1, "2026-10", 1120)
	assert.ErrorIs(t, err, ErrUnavailable, "cannot claim the same milestone twice")

	_, err = s.ClaimArenaSeasonGoal(2, "2026-10", 1120)
	require.NoError(t, err)
	assert.Equal(t, 1, s.Pills[PillQi])

	_, err = s.ClaimArenaSeasonGoal(3, "2026-10", 1120)
	require.NoError(t, err)
	assert.Equal(t, 1, s.Pills[PillBreak])

	_, err = s.ClaimArenaSeasonGoal(4, "2026-10", 1120)
	require.NoError(t, err)
	assert.Equal(t, 1, s.Rare[RareFruit])

	assert.Equal(t, beforeStone+300+500+800+1200, s.Res.Stone)
	assert.Equal(t, beforeHerb+250, s.Res.Herb)
	assert.Equal(t, beforeOre+300, s.Res.Ore)
	assert.Equal(t, beforeRep+30+50+80+120, s.Res.Rep)

	// 跨月自动开启新赛季，场次、胜场、峰值与领奖位图全部重置。
	nextSummary := s.ArenaSeasonSummary("2026-11", 1020)
	assert.Equal(t, "2026-11", nextSummary.Season)
	assert.Zero(t, nextSummary.Battles)
	assert.Zero(t, nextSummary.Wins)
	assert.Equal(t, 1020, nextSummary.Peak)
	assert.Zero(t, nextSummary.Claimed)
	_, err = s.ClaimArenaSeasonGoal(1, "2026-11", 1020)
	assert.ErrorIs(t, err, ErrUnavailable)
}

func TestArenaRollbackAndRejectedClaims(t *testing.T) {
	s := NewSect(1, 0)
	s.Arena = ArenaStats{Season: "2027-01", Day: "2027-01-04", DayRuns: ArenaDailyRuns}
	_, err := s.ClaimArenaSeasonGoal(4, "2027-01", 1200)
	require.NoError(t, err)
	before := auditSnapshot(t, s)
	assert.False(t, s.ArenaSeasonSummary("2026-12", 1200).Goals[3].Reached)
	for _, season := range []string{"", "2026-12", "2027-13"} {
		_, err = s.ClaimArenaSeasonGoal(4, season, 1200)
		assert.Error(t, err)
	}
	_, err = s.ClaimArenaSeasonGoal(1, "2027-02", 1200)
	assert.Error(t, err)
	assert.Equal(t, Cost{}, s.RecordArena(&Tournament{Wins: 1, Arena: []*Fighter{{}}}, "2027-01-03", 0))
	assert.Equal(t, before, auditSnapshot(t, s))
}

func TestArenaInventoryCountersAndInvalidBattles(t *testing.T) {
	s := NewSect(1, 0)
	s.Arena = ArenaStats{Season: "2027-01", SeasonWins: 5}
	s.Pills[PillQi] = math.MaxInt
	s.Rare[RareFruit] = math.MaxInt
	for _, id := range []int{2, 4} {
		before := auditSnapshot(t, s)
		_, err := s.ClaimArenaSeasonGoal(id, "2027-01", 1200)
		assert.Error(t, err)
		assert.Equal(t, before, auditSnapshot(t, s))
	}
	s.Pills[PillHeal] = -1
	_, err := NewArenaBattle(1, s, []int{1}, NewSect(2, 0).ArenaDefenders([]int{1}), 0)
	assert.Error(t, err)
	s.Pills[PillHeal] = math.MaxInt
	require.NotPanics(t, func() { _, err := NewArenaBattle(1, s, []int{1}, []*Fighter{nil}, 0); assert.Error(t, err) })
	assert.Equal(t, math.MaxInt, ArenaPower([]*Fighter{{Power: math.MaxInt}, {Power: 1}}))
	s.Arena.Battles = math.MaxInt
	s.Res.Stone = math.MaxInt - 1
	tour := &Tournament{Wins: 1, Arena: []*Fighter{{}}, Pills: 1, Taken: 1}
	assert.Equal(t, Cost{Stone: 1, Rep: 12}, s.RecordArena(tour, "2027-01-04", 0))
	assert.Equal(t, math.MaxInt, s.Arena.Battles)
	assert.Equal(t, math.MaxInt, s.Pills[PillHeal])
	before := auditSnapshot(t, s)
	for _, bad := range []*Tournament{{Wins: 1}, {Wins: -1, Arena: []*Fighter{{}}}, {Wins: 2, Arena: []*Fighter{{}}}} {
		assert.Equal(t, Cost{}, s.RecordArena(bad, "2027-01-04", 0))
	}
	assert.Equal(t, before, auditSnapshot(t, s))
}
