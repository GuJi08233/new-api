package wendao

import (
	"math"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func gearRatingHero(qualities, enhances []int, elements []int) *Hero {
	h := &Hero{Equipped: map[string]int{}}
	for i, slot := range EquipSlots {
		if i >= len(qualities) || qualities[i] < 0 {
			continue
		}
		id := i + 1
		affixes := []GearAffix{{Stat: "damage", Val: 4}}
		if qualities[i] >= 2 {
			affixes = append(affixes, GearAffix{Stat: "haste", Val: 3})
		}
		if qualities[i] >= 4 {
			affixes = append(affixes, GearAffix{Stat: "pierce", Val: 1})
		}
		enhance := 0
		if i < len(enhances) {
			enhance = enhances[i]
		}
		element := 0
		if i < len(elements) {
			element = elements[i]
		}
		h.GearBag = append(h.GearBag, &Gear{
			Id: id, Slot: slot, Quality: qualities[i], Element: element, Enhance: enhance,
			Base: GearAffix{Stat: "damage", Val: 8}, Affixes: affixes,
		})
		h.Equipped[slot] = id
	}
	return h
}

func TestGearRatingEmptyAndProgression(t *testing.T) {
	empty := (&Hero{}).GearRatingView()
	assert.Equal(t, GearRating{Grade: "C", Recommendation: "equip_empty_slot", Builds: []GearBuildRating{
		{Key: GearBuildBurst}, {Key: GearBuildWard}, {Key: GearBuildFlow},
	}}, empty)

	partial := gearRatingHero([]int{2, -1, -1, -1}, []int{1}, []int{1})
	got := partial.GearRating()
	assert.Equal(t, 1, got.EquippedSlots)
	assert.Equal(t, 1, got.BestSetPieces)
	assert.Equal(t, "complete_2pc_set", got.Recommendation)
	assert.Equal(t, 26, got.Score)

	pair := gearRatingHero([]int{4, 4, -1, -1}, []int{5, 5}, []int{2, 2})
	assert.Equal(t, "complete_4pc_set", pair.GearRating().Recommendation)

	four := gearRatingHero([]int{4, 4, 4, 4}, []int{5, 5, 5, 5}, []int{2, 2, 2, 2})
	optimal := four.GearRatingView()
	assert.Equal(t, 4, optimal.EquippedSlots)
	assert.Equal(t, 4, optimal.BestSetPieces)
	assert.Equal(t, 100, optimal.AffixCoverage)
	assert.Equal(t, "all_optimal", optimal.Recommendation)
	assert.Equal(t, "S", optimal.Grade)
	assert.Equal(t, 100, optimal.Score)
}

func TestGearRatingBuildsUseExistingEquipSummary(t *testing.T) {
	burst := gearRatingHero([]int{4, 4, 4, 4}, []int{5, 5, 5, 5}, []int{0, 0, 0, 0})
	for _, gear := range burst.GearBag {
		require.NotNil(t, gear)
		gear.Base = GearAffix{Stat: "damage", Val: 40}
		gear.Affixes = []GearAffix{{Stat: "damage", Val: 20}, {Stat: "haste", Val: 10}, {Stat: "pierce", Val: 1}}
	}
	builds := burst.GearRating().Builds
	require.Len(t, builds, 3)
	assert.Greater(t, builds[0].FitPct, builds[1].FitPct)
	assert.Contains(t, []string{GearBuildBurst, GearBuildWard, GearBuildFlow}, builds[2].Key)
}

func TestGearRatingMalformedGearStaysBounded(t *testing.T) {
	h := &Hero{
		Equipped: map[string]int{
			EquipWeaponCharm: 1,
			EquipRobe:        2,
			EquipPendant:     3,
			EquipBoots:       4,
		},
		GearBag: []*Gear{
			{
				Id: 1, Slot: EquipWeaponCharm, Quality: math.MaxInt, Element: math.MaxInt, Enhance: math.MaxInt,
				Base:    GearAffix{Stat: "damage", Val: math.MaxInt},
				Affixes: []GearAffix{{Stat: "damage", Val: math.MaxInt}, {Stat: "unknown", Val: math.MaxInt}},
			},
			{
				Id: 2, Slot: EquipRobe, Quality: math.MinInt, Element: -1, Enhance: math.MinInt,
				Base:    GearAffix{Stat: "vigor", Val: math.MinInt},
				Affixes: []GearAffix{{Stat: "vigor", Val: math.MinInt}},
			},
			{Id: 3, Slot: "invalid", Quality: 4, Element: 0, Enhance: 5},
		},
	}

	got := h.GearRating()
	require.Len(t, got.Builds, 3)
	assert.GreaterOrEqual(t, got.Score, 0)
	assert.LessOrEqual(t, got.Score, 100)
	assert.GreaterOrEqual(t, got.AffixCoverage, 0)
	assert.LessOrEqual(t, got.AffixCoverage, 100)
	assert.GreaterOrEqual(t, got.EquippedSlots, 0)
	assert.LessOrEqual(t, got.EquippedSlots, len(EquipSlots))
	assert.GreaterOrEqual(t, got.BestSetPieces, 0)
	assert.LessOrEqual(t, got.BestSetPieces, len(EquipSlots))
	for _, build := range got.Builds {
		assert.GreaterOrEqual(t, build.FitPct, 0)
		assert.LessOrEqual(t, build.FitPct, 100)
	}
}

func TestWorldGearRatingDuplicateAffixesAreOneFamily(t *testing.T) {
	h := &Hero{GearBag: []*Gear{{Id: 1, Slot: EquipRobe, Quality: 4, Affixes: []GearAffix{{Stat: "damage", Val: 2}, {Stat: "damage", Val: 3}, {Stat: "damage", Val: 4}}}},
		Equipped: map[string]int{EquipRobe: 1}}
	assert.Equal(t, 33, h.GearRating().AffixCoverage)
}
