package wendao

import (
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/pkg/dungeon"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestAffixCodexCurrentGearAndRarity(t *testing.T) {
	save := newHeroSave(t, dungeon.ClassMage)
	h := save.Hero
	h.GearBag = []*Gear{
		{Id: 1, Slot: EquipRobe, Quality: 2, Base: GearAffix{"vigor", 20}, Enchant: "swift",
			Affixes: []GearAffix{{"pierce", 1}, {"damage", 10}}},
		{Id: 2, Slot: EquipBoots, Quality: 3, Affixes: []GearAffix{{"ward", 1}, {"damage", 11}, {"regen", 10}}},
		{Id: 3, Slot: EquipPendant, Quality: 1, Affixes: []GearAffix{{"ward", 1}, {"unknown", 5}}},
		nil, {Quality: 5, Affixes: []GearAffix{{"speed", 6}}},
	}
	h.Equipped[EquipRobe] = 1
	before, err := save.Encode()
	require.NoError(t, err)
	c := h.AffixCodexView()
	require.Len(t, c.Families, 10)
	assert.Equal(t, 4, c.FamilyCount)
	assert.Equal(t, 2, c.RareCount)
	assert.Equal(t, 3, c.QualityCount)
	assert.Equal(t, [5]int{0, 1, 1, 1, 0}, c.Qualities)
	assert.Contains(t, c.Families, AffixFamilyView{Stat: "damage", Count: 2})
	assert.Contains(t, c.Families, AffixFamilyView{Stat: "ward", Count: 1, Rare: true})
	assert.Contains(t, c.Families, AffixFamilyView{Stat: "pierce", Count: 1, Rare: true})
	assert.Contains(t, c.Families, AffixFamilyView{Stat: "vigor"})
	assert.Contains(t, c.Families, AffixFamilyView{Stat: "speed"})
	after, err := save.Encode()
	require.NoError(t, err)
	assert.Equal(t, before, after)
	delete(h.Equipped, EquipRobe)
	assert.Equal(t, c, h.AffixCodexView(), "wearing a bag item must not count it twice")
	h.GearBag = h.GearBag[:1]
	assert.Equal(t, 1, h.AffixCodexView().RareCount)
}

func TestTransmogSchema23AndPaidUnlock(t *testing.T) {
	legacy, err := newHeroSave(t, dungeon.ClassWarrior).Encode()
	require.NoError(t, err)
	assert.Contains(t, legacy, `"schema":23`)
	assert.NotContains(t, legacy, `"transmog"`)
	save, err := ParseSave(legacy)
	require.NoError(t, err)
	h, s := save.Hero, save.Sect
	v := h.View(s, 0, "d1")
	require.Nil(t, h.Transmog)
	roundTrip, err := save.Encode()
	require.NoError(t, err)
	assert.Equal(t, legacy, roundTrip, "previewing the wardrobe must not change schema 23 saves")
	assert.Equal(t, "azure_frost", v.Transmog.Equipped)
	assert.Equal(t, []TransmogSkinView{
		{ID: "azure_frost", Unlocked: true},
		{ID: "crimson_flame", Target: 5, Stone: 60},
		{ID: "violet_thunder", Target: 6, Stone: 90},
		{ID: "abyss_mist", Target: 2, Stone: 120},
		{ID: "jade_bamboo", Target: 4, Stone: 100},
		{ID: "star_river", Target: 1, Stone: 180},
	}, v.Transmog.Skins)
	heroAct(t, save, HeroAction{Type: "transmog_equip", Item: "azure_frost"})
	assert.Nil(t, h.Transmog)
	s.Res = Cost{Stone: 179, Herb: 27, Ore: 13}
	unlock := HeroAction{Type: "transmog_unlock", Item: "star_river", Option: "stone"}
	equip := HeroAction{Type: "transmog_equip", Item: "star_river"}
	for _, tc := range []struct {
		action HeroAction
		want   error
	}{
		{equip, ErrUnavailable},
		{unlock, ErrCost},
		{HeroAction{Type: "transmog_unlock", Item: "unknown", Option: "stone"}, ErrAction},
		{HeroAction{Type: "transmog_equip"}, ErrAction},
		{HeroAction{Type: "transmog_unlock", Item: "azure_frost", Option: "stone"}, ErrUnavailable},
	} {
		_, err = save.HeroApply(tc.action, 0, "d1", 0)
		assert.ErrorIs(t, err, tc.want)
		assert.Nil(t, h.Transmog)
		assert.Equal(t, 179, s.Res.Stone)
	}
	s.Res.Stone = 400
	setup := h.JourneySetup(NodeCombat, []string{"slime"}, 100, 100, 0)
	assert.Equal(t, []Ev{{K: "res", S: "stone", N: -180}}, heroAct(t, save, unlock))
	assert.Equal(t, "azure_frost", h.View(s, 0, "d1").Transmog.Equipped)
	_, err = save.HeroApply(unlock, 0, "d1", 0)
	assert.ErrorIs(t, err, ErrUnavailable)
	heroAct(t, save, equip)
	assert.Equal(t, setup, h.JourneySetup(NodeCombat, []string{"slime"}, 100, 100, 0))
	encoded, err := save.Encode()
	require.NoError(t, err)
	assert.NotContains(t, encoded, "affix_codex")
	assert.NotContains(t, encoded, `"skins"`)
	require.NotNil(t, h.Transmog)
	state, err := common.Marshal(h.Transmog)
	require.NoError(t, err)
	assert.JSONEq(t, `{"mask":16,"equipped":"star_river"}`, string(state))
	reloaded, err := ParseSave(encoded)
	require.NoError(t, err)
	assert.Equal(t, "star_river", reloaded.Hero.View(reloaded.Sect, 0, "d1").Transmog.Equipped)
	heroAct(t, reloaded, HeroAction{Type: "transmog_equip", Item: "azure_frost"})
	assert.Equal(t, "azure_frost", DaoCardViewFromSave(reloaded, "", "", 0).Transmog)
	heroAct(t, reloaded, equip)
	assert.Equal(t, "star_river", DaoCardViewFromSave(reloaded, "", "", 0).Transmog)
	assert.Equal(t, Cost{Stone: 220, Herb: 27, Ore: 13}, reloaded.Sect.Res)
}

func TestTransmogMilestonesAndPermanentUnlocks(t *testing.T) {
	save := newHeroSave(t, dungeon.ClassRanger)
	h, s := save.Hero, save.Sect
	s.Res = Cost{Stone: 500}
	h.NextGear = 5
	h.GearBag = []*Gear{
		{Id: 1, Slot: EquipRobe, Quality: 0, Affixes: []GearAffix{{"damage", 4}}},
		{Id: 2, Slot: EquipBoots, Quality: 1, Affixes: []GearAffix{{"speed", 4}, {"focus", 5}}},
		{Id: 3, Slot: EquipPendant, Quality: 2, Affixes: []GearAffix{{"pierce", 1}, {"regen", 12}}},
		{Id: 4, Slot: EquipWeaponCharm, Quality: 3, Affixes: []GearAffix{{"ward", 1}}},
	}
	h.Achieves["c_forge_immortal"] = 1
	v := h.View(s, 0, "d1")
	assert.Equal(t, 6, v.AffixCodex.FamilyCount)
	assert.Equal(t, 4, v.AffixCodex.QualityCount)
	require.Len(t, v.Transmog.Skins, 6)
	for _, skin := range v.Transmog.Skins[1:] {
		assert.False(t, skin.Unlocked)
		assert.Zero(t, skin.Stone)
		assert.Equal(t, skin.Target, skin.Progress)
		heroAct(t, save, HeroAction{Type: "transmog_unlock", Item: skin.ID})
	}
	h.GearBag = nil
	for _, skin := range h.View(s, 0, "d1").Transmog.Skins {
		assert.True(t, skin.Unlocked)
		heroAct(t, save, HeroAction{Type: "transmog_equip", Item: skin.ID})
		assert.Equal(t, skin.ID, DaoCardViewFromSave(save, "", "", 0).Transmog)
	}
	assert.Equal(t, 500, s.Res.Stone)
}

func TestTransmogStaleMilestoneNeverSpendsStones(t *testing.T) {
	save := newHeroSave(t, dungeon.ClassMage)
	h, s := save.Hero, save.Sect
	s.Res = Cost{Stone: 300}
	h.GearBag = []*Gear{{Id: 1, Quality: 4, Slot: EquipPendant}}
	assert.Contains(t, h.View(s, 0, "d1").Transmog.Skins, TransmogSkinView{ID: "star_river", Target: 1, Progress: 1})
	h.GearBag = nil
	a := HeroAction{Type: "transmog_unlock", Item: "star_river"}
	_, err := save.HeroApply(a, 0, "d1", 0)
	assert.ErrorIs(t, err, ErrStaleState)
	assert.Nil(t, h.Transmog)
	h.AscendedGears = 1
	a.Option = "stone"
	heroAct(t, save, a)
	assert.Equal(t, 300, s.Res.Stone, "a newly met milestone also takes priority over payment")
}

func TestDaoCardTransmogFallback(t *testing.T) {
	save := newHeroSave(t, dungeon.ClassMage)
	save.Hero.Transmog = &TransmogState{Mask: 1, Equipped: "star_river"}
	assert.Equal(t, "azure_frost", DaoCardViewFromSave(save, "", "", 0).Transmog)
	for _, id := range []string{"", "unknown", "STAR_RIVER"} {
		assert.Equal(t, "azure_frost", DaoCardViewFromRank(DaoCardRankProjection{Transmog: id}, "").Transmog)
	}
}
