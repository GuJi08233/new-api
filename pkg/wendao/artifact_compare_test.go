package wendao

import (
	"maps"
	"math"
	"os"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/pkg/doufa"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// The DOM-free panel tests read these same Hero inputs and expected snapshots.
func TestArtifactCompareGoldenVectors(t *testing.T) {
	type snapshot struct {
		Score  int             `json:"score"`
		Mods   doufa.Mods      `json:"total_mods"`
		Sets   []EquipSetBonus `json:"sets"`
		Rating GearRating      `json:"rating"`
	}
	var cases []struct {
		Name        string              `json:"name"`
		Hero        Hero                `json:"hero"`
		CandidateID int                 `json:"candidate_id"`
		Current     snapshot            `json:"current"`
		Preview     snapshot            `json:"preview"`
		SetChanges  []ArtifactSetChange `json:"set_changes"`
	}
	data, err := os.ReadFile("testdata/artifact_compare.json")
	require.NoError(t, err)
	require.NoError(t, common.Unmarshal(data, &cases))
	require.NotEmpty(t, cases)
	for _, tc := range cases {
		t.Run(tc.Name, func(t *testing.T) {
			h := &tc.Hero
			before, err := common.Marshal(h)
			require.NoError(t, err)
			got := CompareArtifact(h, tc.CandidateID)
			after, err := common.Marshal(h)
			require.NoError(t, err)
			assert.Equal(t, before, after, "preview must leave the entire hero unchanged")
			require.NotNil(t, got.Candidate)
			assert.Equal(t, tc.CandidateID, got.CandidateID)
			assert.Equal(t, tc.Current, snapshot{got.CurrentScore, got.CurrentMods, got.CurrentSets, got.CurrentRating})
			assert.Equal(t, tc.Preview, snapshot{got.PreviewScore, got.PreviewMods, got.PreviewSets, got.PreviewRating})
			assert.Equal(t, tc.SetChanges, got.SetChanges)
			assert.Equal(t, tc.Preview.Score-tc.Current.Score, got.ScoreDelta)
			assert.Equal(t, tc.Preview.Rating.Score-tc.Current.Rating.Score, got.RatingScoreDelta)

			// Verify against the actual equip action on a separate equipment map.
			assert.Equal(t, h.EquipSummary().Equipped[got.Slot], got.Current)
			trial := *h
			trial.Equipped = maps.Clone(h.Equipped)
			_, err = trial.equipGear(tc.CandidateID)
			require.NoError(t, err)
			equipped := trial.EquipSummary()
			assert.Equal(t, equipped.Equipped[got.Slot], got.Candidate)
			assert.Equal(t, got.PreviewMods, equipped.TotalMods)
			assert.Equal(t, got.PreviewSets, equipped.Sets)
			assert.Equal(t, got.PreviewScore, equipped.Score)
			assert.Equal(t, got.PreviewRating, trial.GearRating())
		})
	}

	first := cases[0]
	got := CompareArtifact(&first.Hero, first.CandidateID)
	require.Equal(t, EquipRobe, got.Slot)
	assert.Equal(t, ArtifactCompareStats{Attack: 25, Defense: 75, HP: 75, Speed: 8, Crit: 4, Block: 1}, got.CurrentStats)
	assert.Equal(t, ArtifactCompareStats{Attack: 32, Defense: 135, HP: 135, Speed: 8, Crit: 4, Block: 0}, got.PreviewStats)
	assert.Equal(t, ArtifactCompareStats{Attack: 7, Defense: 60, HP: 60, Block: -1}, got.Delta)
	assert.True(t, got.RecommendedUpgrade)
}

func TestArtifactCompareRejectsUnknownOrMismatchedCandidate(t *testing.T) {
	h := &Hero{
		Equipped: map[string]int{EquipWeaponCharm: 1},
		GearBag: []*Gear{
			{Id: 1, Slot: EquipWeaponCharm, Quality: 4, Base: GearAffix{Stat: "damage", Val: 10}},
			{Id: 2, Slot: "unknown"},
			{Id: 0, Slot: EquipRobe},
		},
	}
	for _, got := range []ArtifactCompare{
		CompareArtifact(h, 0),
		CompareArtifact(h, 99),
		CompareArtifact(h, 2),
		CompareArtifactGear(h, nil),
		CompareArtifactGear(h, &Gear{Id: 1, Slot: EquipRobe}),
		CompareArtifactGear(h, &Gear{Id: 99, Slot: EquipWeaponCharm}),
	} {
		assert.Zero(t, got.CandidateID)
		assert.Nil(t, got.Candidate)
		assert.Equal(t, h.GearRating(), got.PreviewRating)
		assert.Equal(t, h.EquipSummary().TotalMods, got.PreviewMods)
		assert.Zero(t, got.RatingScoreDelta)
		assert.Zero(t, got.ScoreDelta)
		assert.Empty(t, got.SetChanges)
		assert.False(t, got.RecommendedUpgrade)
	}
	assert.Equal(t, CompareArtifact(&Hero{}, 0), CompareArtifact(nil, 1))
}

func TestArtifactCompareEmptySlotUsesOwnedGear(t *testing.T) {
	h := &Hero{GearBag: []*Gear{{Id: 1, Slot: EquipRobe, Base: GearAffix{Stat: "vigor", Val: 10}}}}
	got := CompareArtifactGear(h, &Gear{Id: 1, Slot: EquipRobe, Quality: 4, Enhance: 5})
	require.NotNil(t, got.Candidate)
	assert.Nil(t, got.Current)
	assert.Equal(t, 10, got.PreviewMods.Vigor)
	assert.Equal(t, 30, got.ScoreDelta)
	assert.Nil(t, h.Equipped)
}

func TestWorldArtifactOverflowAndCopy(t *testing.T) {
	g := &Gear{Id: 1, Slot: EquipRobe, Base: GearAffix{Stat: "damage", Val: math.MaxInt/8 + 1}, Affixes: []GearAffix{{Stat: "damage", Val: math.MaxInt/8 + 1}}}
	h := &Hero{GearBag: []*Gear{g}}
	v := CompareArtifact(h, 1)
	require.NotNil(t, v.Candidate)
	assert.Greater(t, v.PreviewScore, 0)
	assert.Positive(t, v.ScoreDelta)
	v.Candidate.Affixes[0].Val = 0
	assert.Equal(t, math.MaxInt/8+1, g.Affixes[0].Val)
}
