package wendao

import (
	"testing"

	"github.com/QuantumNous/new-api/pkg/dungeon"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestBuildPresetSaveApplyDeleteAndHelpers(t *testing.T) {
	save := newHeroSave(t, dungeon.ClassWarrior)
	s, h := save.Sect, save.Hero

	// Prepare gear bag, unlocked weapons/skills, and 2 hatched beasts + 1 egg.
	h.GearBag = []*Gear{
		{Id: 1, Slot: EquipWeaponCharm, Quality: 3, Element: 0, Base: GearAffix{Stat: "damage", Val: 18}},
		{Id: 2, Slot: EquipRobe, Quality: 3, Element: 0, Base: GearAffix{Stat: "vigor", Val: 40}},
		{Id: 3, Slot: EquipPendant, Quality: 2, Element: 1, Base: GearAffix{Stat: "regen", Val: 16}},
		{Id: 4, Slot: EquipWeaponCharm, Quality: 4, Element: 3, Base: GearAffix{Stat: "damage", Val: 24}},
		{Id: 5, Slot: EquipBoots, Quality: 2, Element: 3, Base: GearAffix{Stat: "speed", Val: 12}},
	}
	h.NextGear = 5
	h.Equipped = map[string]int{EquipWeaponCharm: 1, EquipRobe: 2}
	h.Arms = &Arms{
		Weapons: []string{"whip", "halberd"},
		Skills:  []string{"meteor_fall", "shadow_step"},
	}
	require.NoError(t, h.Equip([]string{"sword", "whip"}, "meteor_fall"))
	h.Beasts = []*Beast{
		{Id: 11, Kind: BeastTiger, Level: 5, Aptitude: 4},
		{Id: 12, Kind: BeastBird, Level: 6, Aptitude: 3},
		{Id: 13, Kind: BeastFox, Hatch: 999999},
	}
	h.BeastOut = 11

	// Validation errors.
	_, err := save.HeroApply(HeroAction{Type: "save_build_preset", Index: -1}, 0, "d1", 0)
	assert.ErrorIs(t, err, ErrAction)
	_, err = save.HeroApply(HeroAction{Type: "save_build_preset", Index: MaxBuildPresets}, 0, "d1", 0)
	assert.ErrorIs(t, err, ErrAction)
	_, err = save.HeroApply(HeroAction{Type: "save_build_preset", Index: 0, Name: "一二三四五六七八九十甲乙丙"}, 0, "d1", 0)
	assert.ErrorIs(t, err, ErrAction)
	_, err = save.HeroApply(HeroAction{Type: "save_build_preset", Index: 0, Name: "非法\n名"}, 0, "d1", 0)
	assert.ErrorIs(t, err, ErrAction)
	_, err = save.HeroApply(HeroAction{Type: "apply_build_preset", Index: 0}, 0, "d1", 0)
	assert.ErrorIs(t, err, ErrUnavailable)
	_, err = save.HeroApply(HeroAction{Type: "delete_build_preset", Index: 0}, 0, "d1", 0)
	assert.ErrorIs(t, err, ErrUnavailable)
	assert.Equal(t, 0, h.SavedBuildPresetCount())

	// Save slot 0 with 12-rune name.
	heroAct(t, save, HeroAction{Type: "save_build_preset", Index: 0, Name: "  庚金攻伐流派方案一二三四  "})
	assert.Equal(t, 1, h.SavedBuildPresetCount())
	require.Len(t, h.BuildPresets, 1)
	require.NotNil(t, h.BuildPresets[0])
	assert.Equal(t, "庚金攻伐流派方案一二三四", h.BuildPresets[0].Name)
	assert.Equal(t, map[string]int{EquipWeaponCharm: 1, EquipRobe: 2}, h.BuildPresets[0].Equip)
	assert.Equal(t, []string{"sword", "whip"}, h.BuildPresets[0].Weapons)
	assert.Equal(t, "meteor_fall", h.BuildPresets[0].Skill)
	assert.Equal(t, 11, h.BuildPresets[0].Beast)
	assert.True(t, h.IsGearInPreset(1))
	assert.True(t, h.IsGearInPreset(2))
	assert.False(t, h.IsGearInPreset(3))

	// Change current setup completely (different gear, 0 beast, different loadout) and save slot 2.
	h.Equipped = map[string]int{EquipWeaponCharm: 4, EquipPendant: 3, EquipBoots: 5}
	require.NoError(t, h.Equip([]string{"halberd"}, "shadow_step"))
	h.BeastOut = 0
	heroAct(t, save, HeroAction{Type: "save_build_preset", Index: 2, Name: "无兽速刷"})
	assert.Equal(t, 2, h.SavedBuildPresetCount())
	assert.True(t, h.IsGearInPreset(4))
	assert.True(t, h.IsGearInPreset(5))

	// Apply slot 0: restores gear (clearing pendant/boots not in slot 0!), loadout, and beast 11.
	evs := heroAct(t, save, HeroAction{Type: "apply_build_preset", Index: 0})
	assert.Contains(t, evs, Ev{K: "build_preset", N: 0})
	assert.Equal(t, map[string]int{EquipWeaponCharm: 1, EquipRobe: 2}, h.Equipped)
	assert.Equal(t, []string{"sword", "whip"}, h.Loadout().Weapons)
	assert.Equal(t, "meteor_fall", h.Loadout().Skill)
	assert.Equal(t, 11, h.BeastOut)

	// Apply slot 2: clears BeastOut because preset has Beast == 0.
	evs = heroAct(t, save, HeroAction{Type: "apply_build_preset", Index: 2})
	assert.Contains(t, evs, Ev{K: "build_preset", N: 2})
	assert.Equal(t, map[string]int{EquipWeaponCharm: 4, EquipPendant: 3, EquipBoots: 5}, h.Equipped)
	assert.Equal(t, []string{"halberd"}, h.Loadout().Weapons)
	assert.Equal(t, "shadow_step", h.Loadout().Skill)
	assert.Equal(t, 0, h.BeastOut)

	// Dismantle gear #2 and release beast #11; applying slot 0 still succeeds safely skipping missing pieces.
	heroAct(t, save, HeroAction{Type: "dismantle_gear", Index: 2})
	heroAct(t, save, HeroAction{Type: "release", Beast: 11})
	h.BeastOut = 12
	evs = heroAct(t, save, HeroAction{Type: "apply_build_preset", Index: 0})
	assert.Contains(t, evs, Ev{K: "build_preset", N: 0})
	assert.Equal(t, map[string]int{EquipWeaponCharm: 1}, h.Equipped)
	assert.Equal(t, 12, h.BeastOut, "missing beast in preset is safely skipped")

	// View exposes BuildPresets cleanly.
	view := h.View(s, 0, "d1")
	require.Len(t, view.BuildPresets, 3)
	assert.NotNil(t, view.BuildPresets[0])
	assert.Nil(t, view.BuildPresets[1])
	assert.NotNil(t, view.BuildPresets[2])

	// Deleting slot 2 trims trailing nil slots cleanly.
	heroAct(t, save, HeroAction{Type: "delete_build_preset", Index: 2})
	assert.Equal(t, 1, h.SavedBuildPresetCount())
	assert.Len(t, h.BuildPresets, 1)
	assert.False(t, h.IsGearInPreset(4))

	// Deleting last remaining slot empties BuildPresets slice.
	heroAct(t, save, HeroAction{Type: "delete_build_preset", Index: 0})
	assert.Equal(t, 0, h.SavedBuildPresetCount())
	assert.Empty(t, h.BuildPresets)
	assert.False(t, h.IsGearInPreset(1))
}

func TestApplyBuildPresetInvalidLoadoutIsAtomic(t *testing.T) {
	for _, tc := range []struct {
		name, class, weapon, skill string
	}{
		{"invalid_weapon", dungeon.ClassWarrior, "missing", "shadow_step"},
		{"invalid_skill", dungeon.ClassWarrior, "whip", "missing"},
		{"invalid_class", "missing", "whip", "shadow_step"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			h := newHeroSave(t, dungeon.ClassWarrior).Hero
			h.GearBag = []*Gear{{Id: 1, Slot: EquipRobe}, {Id: 2, Slot: EquipRobe}}
			h.Equipped = map[string]int{EquipRobe: 1}
			h.Arms = &Arms{Weapons: []string{"whip", "halberd"}, Skills: []string{"meteor_fall", "shadow_step"}}
			require.NoError(t, h.Equip([]string{"halberd"}, "meteor_fall"))
			h.Beasts = []*Beast{{Id: 11, Kind: BeastTiger}}
			h.BeastOut = 11
			h.Class = tc.class
			h.BuildPresets = []*BuildPreset{{
				Equip:   map[string]int{EquipRobe: 2},
				Weapons: []string{tc.weapon},
				Skill:   tc.skill,
			}}

			evs, err := h.applyBuildPreset(0)
			require.ErrorIs(t, err, ErrAction)
			assert.Empty(t, evs)
			assert.Equal(t, map[string]int{EquipRobe: 1}, h.Equipped)
			assert.Equal(t, &Loadout{Weapons: []string{"halberd"}, Skill: "meteor_fall"}, h.Arms.Loadout)
			assert.Equal(t, 11, h.BeastOut)
		})
	}
}

func TestBuildPresetOldSaveCompatibility(t *testing.T) {
	save, err := ParseSave(`{"sect":{"name":"青云"},"hero":{"class":"mage","realm":1,"layer":2}}`)
	require.NoError(t, err)
	require.NotNil(t, save.Hero)
	assert.Equal(t, 0, save.Hero.SavedBuildPresetCount())
	assert.False(t, save.Hero.IsGearInPreset(1))
	view := save.Hero.View(save.Sect, 0, "d1")
	assert.NotNil(t, view.BuildPresets)
	assert.Empty(t, view.BuildPresets)
}

func TestWorldPresetMissingBeastsAndOutOfRangeSlots(t *testing.T) {
	h, err := NewHero(dungeon.ClassMage, 0)
	require.NoError(t, err)
	h.Presets = make([]*DeckPreset, MaxPresets+1)
	h.Presets[MaxPresets] = &DeckPreset{Deck: h.Deck}
	assert.Error(t, h.loadPreset(MaxPresets))
	assert.Error(t, h.deletePreset(MaxPresets))
	h.BeastOut = 3
	h.Beasts = []*Beast{nil, {Id: 3, Kind: BeastFox, Level: 1}}
	require.NoError(t, h.saveBuildPreset(0, "plan"))
	h.BeastOut = 0
	_, err = h.applyBuildPreset(0)
	require.NoError(t, err)
	assert.Equal(t, 3, h.BeastOut)
}
