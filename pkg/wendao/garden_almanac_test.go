package wendao

import (
	"math"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestGardenSolarTermsRotateByUTCDate(t *testing.T) {
	for i, want := range []string{SolarTermSpringRain, SolarTermSummerSun, SolarTermAutumnDew, SolarTermWinterFrost} {
		day := time.Unix(int64(i)*86400, 0).UTC().Format(time.DateOnly)
		assert.Equal(t, want, SolarTermOf(day).Key)
	}
	assert.Equal(t, SolarTerm{}, SolarTermOf(""))
	assert.Equal(t, SolarTerm{}, SolarTermOf("not-a-day"))
	assert.Equal(t, SolarTermOf("1970-01-02"), SolarTermAt(86400))
}

func TestGardenAlmanacCountsHarvestsAndClaimsMilestones(t *testing.T) {
	s := NewSect(7, 0)
	s.Res = Cost{Stone: 1000, Herb: 1000}
	s.Daily.Day = "1970-01-01"
	_, err := s.plant(0, "qingcao", 0)
	require.NoError(t, err)
	s.Rng = Rng{S: 7}
	_, err = s.harvest(0, 3600)
	require.NoError(t, err)
	assert.Equal(t, 1, s.Garden.Almanac["qingcao"])

	before := s.Res
	s.Last = 3600
	evs, err := s.Apply(Action{Type: "almanac_claim", Crop: "qingcao", Index: 0}, 3600)
	require.NoError(t, err)
	reward := GardenAlmanacMilestones[0].Reward
	assert.Equal(t, before.Stone+reward.Stone, s.Res.Stone)
	assert.Equal(t, before.Herb+reward.Herb, s.Res.Herb)
	assert.Equal(t, before.Ore+reward.Ore, s.Res.Ore)
	assert.Equal(t, before.Rep+reward.Rep, s.Res.Rep)
	assert.Contains(t, evs, Ev{K: "almanac_claim", S: "qingcao", N: 1})
	_, err = s.Apply(Action{Type: "almanac_claim", Crop: "qingcao", Index: 0}, 3600)
	assert.ErrorIs(t, err, ErrUnavailable)

	view := s.GardenAlmanacView(3600)
	entry := view.Entries[0]
	assert.Equal(t, "qingcao", entry.Key)
	assert.Equal(t, 1, entry.Count)
	assert.True(t, entry.Milestones[0].Claimed)
	assert.False(t, entry.Milestones[1].Claimable)
}

func TestGardenAlmanacUsesOnlyGardenHarvestsAndKeepsOldBaseline(t *testing.T) {
	base := NewSect(9, 0)
	base.Res = Cost{Stone: 1000, Herb: 1000}
	_, err := base.plant(0, "qingcao", 0)
	require.NoError(t, err)
	base.Rng = Rng{S: 7}
	_, err = base.harvest(0, 3600)
	require.NoError(t, err)
	assert.Equal(t, 60, base.Res.Herb-1000, "unrolled old fixtures retain the garden baseline")

	seasonal := NewSect(10, 0)
	seasonal.Res = Cost{Stone: 1000, Herb: 1000}
	seasonal.Daily.Day = "1970-01-01"
	_, err = seasonal.plant(0, "qingcao", 0)
	require.NoError(t, err)
	seasonal.Rng = Rng{S: 7}
	_, err = seasonal.harvest(0, 3600)
	require.NoError(t, err)
	assert.Equal(t, 69, seasonal.Res.Herb-1000, "spring rain adds its garden-only 15 percent")
}

func TestGardenAlmanacOldSaveRemainsCompact(t *testing.T) {
	loaded, err := ParseSave(`{"schema":23,"sect":{"version":1,"rng":{"s":1},"created":1,"last":1,"buildings":{"hall":1},"res":{},"pills":{},"disciples":[],"next_id":1,"missions":[],"recruits":[],"log":[]}}`)
	require.NoError(t, err)
	require.NotNil(t, loaded.Sect)
	assert.Nil(t, loaded.Sect.Garden.Almanac)
	assert.Nil(t, loaded.Sect.Garden.AlmanacClaims)
	loaded.Sect.Garden.Harvests = map[string]int{"qingcao": 10}
	entry := loaded.Sect.GardenAlmanacView(1).Entries[0]
	assert.Equal(t, 10, entry.Count, "legacy harvest counters feed the derived almanac")
	assert.True(t, entry.Milestones[0].Claimable)
	assert.True(t, entry.Milestones[1].Claimable)
}

func TestGardenAlmanacFullStockPreservesClaim(t *testing.T) {
	s := NewSect(1, 0)
	s.Res.Herb = math.MaxInt
	s.Garden.Harvests["qingcao"] = 1
	assert.False(t, s.GardenAlmanacView(0).Entries[0].Milestones[0].Claimable)
	_, err := s.Apply(Action{Type: "almanac_claim", Crop: "qingcao"}, 0)
	assert.Error(t, err)
	assert.Empty(t, s.Garden.AlmanacClaims)
}
