package wendao

import (
	"math"
	"strings"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestWeeklyDigestFromSaveDerivesProgressWithoutMutation(t *testing.T) {
	const day, week = "2026-12-25", "2026-W52"
	save := &Save{
		Hero: &Hero{
			Realm: 5, Layer: 7, Title: "star_walker", Day: day,
			Stats: HeroStats{Breakthroughs: 2},
			Tribulation: &TribulationState{Trials: [tribulationRealms]TribulationTrial{
				{Seal: &TribulationReward{}}, {Seal: &TribulationReward{}}, {Seal: &TribulationReward{}},
			}},
			Tower: &StarTower{Week: week, Floor: 12, BestFloor: 20},
			Road:  &DaoRoad{Month: "2026-12", Points: 650, BestTier: 6},
		},
		Sect: NewSect(7, 0),
	}
	save.Hero.SpiritTree = &SpiritTreeState{TotalShakes: 40}
	save.Sect.Buildings[BuildingHall] = 4
	save.Sect.ExpeditionClears = 3
	save.Sect.Manuals = []*SectManual{{Id: 1}, {Id: 2}}
	beforeHero := *save.Hero
	beforeSect := *save.Sect

	digest := WeeklyDigestFromSave(save, day, week, 0, WeeklyDigestAlliance{
		Name: "青岚", Level: 3, Contribution: 99, Week: week, WeekDamage: 1200, WeekAttacks: 4,
	})

	require.Equal(t, week, digest.Week)
	assert.Equal(t, 5, digest.Realm)
	assert.Equal(t, 7, digest.Layer)
	assert.Equal(t, "star_walker", digest.Title)
	assert.Equal(t, 3, digest.Seals)
	assert.Equal(t, 12, digest.TowerWeek)
	assert.Equal(t, 20, digest.TowerBest)
	assert.Equal(t, 6, digest.RoadTier)
	assert.Equal(t, 650, digest.RoadPoints)
	assert.Equal(t, 4, digest.SectHall)
	assert.Equal(t, 2, digest.SectDisciples)
	assert.Equal(t, 3, digest.ExpeditionClears)
	assert.Equal(t, 2, digest.Manuals)
	assert.Equal(t, "青岚", digest.AllianceName)
	assert.Equal(t, int64(1200), digest.AllianceWeekDamage)
	assert.Equal(t, 4, digest.AllianceWeekAttacks)
	assert.Equal(t, "breakthrough", digest.Verdict)
	assert.Equal(t, beforeHero, *save.Hero)
	assert.Equal(t, beforeSect, *save.Sect)
}

func TestWeeklyDigestClampsAndOmitsPrivateProgress(t *testing.T) {
	digest := WeeklyDigestFromSave(&Save{Hero: &Hero{Realm: 999, Layer: -3}}, "", "", 0, WeeklyDigestAlliance{Contribution: -5})
	assert.Equal(t, MaxRealm, digest.Realm)
	assert.Zero(t, digest.Layer)
	assert.Zero(t, digest.AllianceContribution)
	assert.Equal(t, "breakthrough", digest.Verdict)
	body, err := common.Marshal(digest)
	require.NoError(t, err)
	assert.Less(t, len(body), 2048)
	assert.NotContains(t, string(body), "game_coin")
	assert.NotContains(t, string(body), "rift")
}

func TestWorldDigestWeekRolloverAndBoundedVerdict(t *testing.T) {
	h := &Hero{Layer: math.MaxInt, Stats: HeroStats{Breakthroughs: math.MaxInt}, Path: &Path{Sect: "secret"}, Tower: &StarTower{Week: "2026-W53", Floor: 4, BestFloor: 8}}
	s := NewSect(1, 0)
	s.Manuals = []*SectManual{nil}
	sv := &Save{Hero: h, Sect: s}
	name := strings.Repeat("云", AllianceNameMaxRunes)
	a := WeeklyDigestAlliance{Name: name, Week: "2026-W53", WeekDamage: 7}
	for _, tc := range []struct {
		day, week string
		floor     int
		damage    int64
	}{
		{"2026-12-27", "2026-W52", 0, 0}, {"2026-12-28", "2026-W53", 4, 7}, {"2027-01-03", "2026-W53", 4, 7}, {"2027-01-04", "2027-W01", 0, 0},
	} {
		week, _ := WeekOf(tc.day)
		require.Equal(t, tc.week, week)
		d := WeeklyDigestFromSave(sv, tc.day, week, 0, a)
		assert.Equal(t, tc.floor, d.TowerWeek)
		assert.Equal(t, tc.damage, d.AllianceWeekDamage)
		assert.Equal(t, name, d.AllianceName)
		assert.Equal(t, MaxLayer, d.Layer)
		assert.Empty(t, d.SectName)
		assert.Zero(t, d.Manuals)
		assert.Equal(t, "breakthrough", d.Verdict)
	}
	h.Layer = 1
	assert.Equal(t, "breakthrough", WeeklyDigestFromSave(sv, "2027-01-04", "2027-W01", 0, a).Verdict)
	h.BeastOut = 1
	h.Beasts = []*Beast{nil}
	assert.Equal(t, "breakthrough", WeeklyDigestFromSave(sv, "2027-01-04", "2027-W01", 0, a).Verdict)
}

func TestWorldNoWeekOrLockedManualsOnOldSave(t *testing.T) {
	sv := &Save{Hero: &Hero{Tower: &StarTower{Week: "2026-W53", Floor: 12}}, Sect: NewSect(1, 0)}
	sv.Sect.Manuals = []*SectManual{{Id: 1, School: ManualSchoolSpirit, Level: 2}}
	assert.Zero(t, DaoCardRankFromSave(sv, "").TowerWeekFloor)
	digest := WeeklyDigestFromSave(sv, "", "", 0, WeeklyDigestAlliance{})
	assert.Zero(t, digest.Manuals)
	assert.Zero(t, digest.TowerWeek)
}
