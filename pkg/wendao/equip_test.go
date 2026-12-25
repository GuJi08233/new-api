package wendao

import (
	"math"
	"slices"
	"testing"

	"github.com/QuantumNous/new-api/pkg/doufa"
	"github.com/QuantumNous/new-api/pkg/dungeon"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestEquipForgeViewMatchesDiscountAndMeridianRoll(t *testing.T) {
	save := newHeroSave(t, dungeon.ClassWarrior)
	s, h := save.Sect, save.Hero
	h.Realm, h.Cave[RoomForge] = MaxRealm, 14
	h.Meridians[MeridianYinwei] = 3
	const day = "2024-01-04"
	view := h.View(s, 0, day)
	assert.Equal(t, Cost{Stone: 2040, Ore: 1020}, view.ForgeCost)
	assert.Equal(t, map[string][EquipQualities]int{
		"":          {0, 7, 30, 41, 22},
		RareFruit:   {0, 1, 32, 45, 22},
		RareLingzhi: {0, 0, 24, 48, 28},
		RareLotus:   {0, 0, 12, 46, 42},
	}, view.ForgeOdds)

	s.Res = view.ForgeCost
	s.Rng = Rng{S: 2} // 掷出 10，基础概率为良品，阴维三重后为上品。
	_, err := save.HeroApply(HeroAction{Type: "forge_gear", Item: EquipWeaponCharm}, 0, day, 0)
	require.NoError(t, err)
	assert.Equal(t, Cost{}, s.Res)
	require.Len(t, h.GearBag, 1)
	assert.Equal(t, 2, h.GearBag[0].Quality)

	delete(h.Meridians, MeridianYinwei)
	ordinary := h.View(s, 0, "2024-01-05")
	assert.Equal(t, Cost{Stone: 2400, Ore: 1200}, ordinary.ForgeCost)
	assert.Equal(t, [EquipQualities]int{4, 16, 32, 32, 16}, ordinary.ForgeOdds[""])
}

func TestEquipForgeCatalystsAndDeterminism(t *testing.T) {
	// Validate odds table across all forge levels and catalysts.
	for _, cat := range []string{"", RareFruit, "zhu_guo", RareLingzhi, RareLotus} {
		for lv := 1; lv <= MaxRoomLevel; lv++ {
			odds := ForgeQualityOdds(lv, cat)
			sum := 0
			for _, v := range odds {
				assert.GreaterOrEqual(t, v, 0)
				sum += v
			}
			assert.Equal(t, 100, sum, "level=%d catalyst=%q", lv, cat)
		}
	}
	// Higher catalysts shift expected quality upward at the same forge level.
	expectedTier := func(odds [EquipQualities]int) int {
		score := 0
		for q, pct := range odds {
			score += q * pct
		}
		return score
	}
	oNone := expectedTier(ForgeQualityOdds(5, ""))
	oFruit := expectedTier(ForgeQualityOdds(5, RareFruit))
	oLingzhi := expectedTier(ForgeQualityOdds(5, RareLingzhi))
	oLotus := expectedTier(ForgeQualityOdds(5, RareLotus))
	assert.Less(t, oNone, oFruit)
	assert.Less(t, oFruit, oLingzhi)
	assert.Less(t, oLingzhi, oLotus)
	assert.Equal(t, ForgeQualityOdds(5, RareFruit), ForgeQualityOdds(5, "zhu_guo"))

	save := newHeroSave(t, dungeon.ClassWarrior)
	s, h := save.Sect, save.Hero
	s.Res = Cost{Stone: 5000, Herb: 5000, Ore: 5000}
	s.Rare[RareFruit] = 2
	s.Rare[RareLingzhi] = 1
	s.Rare[RareLotus] = 1

	// Forge room level 0 cannot forge.
	_, err := save.HeroApply(HeroAction{Type: "forge_gear", Item: EquipWeaponCharm}, 0, "d1", 0)
	assert.ErrorIs(t, err, ErrUnavailable)

	h.Cave[RoomForge] = 4
	_, err = save.HeroApply(HeroAction{Type: "forge_gear", Item: "invalid_slot"}, 0, "d1", 0)
	assert.ErrorIs(t, err, ErrAction)
	_, err = save.HeroApply(HeroAction{Type: "forge_gear", Item: EquipWeaponCharm, Option: "unknown_herb"}, 0, "d1", 0)
	assert.ErrorIs(t, err, ErrAction)

	// Deterministic forging from the same RNG state produces identical gear.
	save2 := newHeroSave(t, dungeon.ClassWarrior)
	save2.Sect.Res = s.Res
	save2.Sect.Rare[RareFruit] = 2
	save2.Hero.Cave[RoomForge] = 4
	save2.Sect.Rng = s.Rng

	stoneBefore, oreBefore := s.Res.Stone, s.Res.Ore
	evs := heroAct(t, save, HeroAction{Type: "forge_gear", Item: EquipWeaponCharm, Option: "zhu_guo"})
	evs2 := heroAct(t, save2, HeroAction{Type: "forge_gear", Item: EquipWeaponCharm, Option: RareFruit})
	assert.True(t, hasEv(evs, "hero_gear_forge"))
	assert.True(t, hasEv(evs, "rare"))
	assert.Equal(t, evs, evs2)
	require.Len(t, h.GearBag, 1)
	require.Len(t, save2.Hero.GearBag, 1)
	assert.Equal(t, h.GearBag[0], save2.Hero.GearBag[0])
	assert.Equal(t, 1, h.GearBag[0].Id)
	assert.Equal(t, EquipWeaponCharm, h.GearBag[0].Slot)
	assert.Equal(t, 1, s.Rare[RareFruit])
	cost := ForgeGearCost(h.Realm)
	assert.Equal(t, stoneBefore-cost.Stone, s.Res.Stone)
	assert.Equal(t, oreBefore-cost.Ore, s.Res.Ore)
	assert.NotEmpty(t, h.GearBag[0].Affixes)

	// Missing catalyst fails with ErrCost without mutating resources or bag.
	s.Rare[RareLotus] = 0
	stoneBefore = s.Res.Stone
	_, err = save.HeroApply(HeroAction{Type: "forge_gear", Item: EquipRobe, Option: RareLotus}, 0, "d1", 0)
	assert.ErrorIs(t, err, ErrCost)
	assert.Equal(t, stoneBefore, s.Res.Stone)
	assert.Len(t, h.GearBag, 1)

	// Full bag rejects forging.
	for len(h.GearBag) < MaxGearBag {
		h.NextGear++
		h.GearBag = append(h.GearBag, &Gear{Id: h.NextGear, Slot: EquipBoots, Base: GearAffix{Stat: "speed", Val: 4}})
	}
	_, err = save.HeroApply(HeroAction{Type: "forge_gear", Item: EquipBoots}, 0, "d1", 0)
	assert.ErrorIs(t, err, ErrUnavailable)
}

func TestEquipWearSwapUnequipAndFiveElementSets(t *testing.T) {
	save := newHeroSave(t, dungeon.ClassMage)
	h := save.Hero

	// Invalid equip / unequip calls.
	_, err := save.HeroApply(HeroAction{Type: "equip_gear", Index: 999}, 0, "d1", 0)
	assert.ErrorIs(t, err, ErrAction)
	_, err = save.HeroApply(HeroAction{Type: "unequip_gear", Item: "nope"}, 0, "d1", 0)
	assert.ErrorIs(t, err, ErrAction)
	_, err = save.HeroApply(HeroAction{Type: "unequip_gear", Item: EquipRobe}, 0, "d1", 0)
	assert.ErrorIs(t, err, ErrUnavailable)

	// Verify 2pc + 4pc bonuses for every element 0..4.
	for el := range Elements {
		h.GearBag = []*Gear{
			{Id: 1, Slot: EquipWeaponCharm, Quality: 2, Element: el, Base: GearAffix{Stat: "damage", Val: 10}},
			{Id: 2, Slot: EquipRobe, Quality: 2, Element: el, Base: GearAffix{Stat: "vigor", Val: 20}},
			{Id: 3, Slot: EquipPendant, Quality: 2, Element: el, Base: GearAffix{Stat: "regen", Val: 15}},
			{Id: 4, Slot: EquipBoots, Quality: 2, Element: el, Base: GearAffix{Stat: "speed", Val: 8}},
			{Id: 5, Slot: EquipWeaponCharm, Quality: 3, Element: (el + 1) % Elements, Base: GearAffix{Stat: "damage", Val: 16}},
		}
		h.Equipped = map[string]int{}

		// 1 piece -> no set bonus.
		evs := heroAct(t, save, HeroAction{Type: "equip_gear", Index: 1})
		assert.True(t, hasEv(evs, "hero_gear_equip"))
		assert.Empty(t, h.EquipSummary().Sets)

		// 2 pieces -> 2pc bonus active.
		heroAct(t, save, HeroAction{Type: "equip_gear", Index: 2})
		sum2 := h.EquipSummary()
		require.Len(t, sum2.Sets, 1)
		assert.Equal(t, el, sum2.Sets[0].Element)
		assert.Equal(t, 2, sum2.Sets[0].Pieces)
		assert.Equal(t, equipSetRules[el].Two, sum2.SetMods)

		// 4 pieces -> 2pc + 4pc bonuses both active.
		heroAct(t, save, HeroAction{Type: "equip_gear", Index: 3})
		heroAct(t, save, HeroAction{Type: "equip_gear", Index: 4})
		sum4 := h.EquipSummary()
		require.Len(t, sum4.Sets, 2)
		assert.Equal(t, 2, sum4.Sets[0].Pieces)
		assert.Equal(t, 4, sum4.Sets[1].Pieces)
		var wantSet doufa.Mods
		addMods(&wantSet, equipSetRules[el].Two)
		addMods(&wantSet, equipSetRules[el].Four)
		clampMods(&wantSet)
		assert.Equal(t, wantSet, sum4.SetMods)

		// Swapping weapon_charm to a different element drops 4pc while keeping 2pc (3 pieces of el).
		heroAct(t, save, HeroAction{Type: "equip_gear", Index: 5})
		assert.Equal(t, 5, h.Equipped[EquipWeaponCharm])
		sumSwap := h.EquipSummary()
		require.Len(t, sumSwap.Sets, 1)
		assert.Equal(t, 2, sumSwap.Sets[0].Pieces)
		assert.Equal(t, 3, sumSwap.Sets[0].Count)

		// Unequipping clears slot.
		evs = heroAct(t, save, HeroAction{Type: "unequip_gear", Item: EquipWeaponCharm})
		assert.True(t, hasEv(evs, "hero_gear_unequip"))
		assert.Zero(t, h.Equipped[EquipWeaponCharm])
	}
}

func TestEquipReforgeAndDismantle(t *testing.T) {
	save := newHeroSave(t, dungeon.ClassRanger)
	s, h := save.Sect, save.Hero
	s.Res = Cost{Stone: 5000, Ore: 5000}
	h.Cave[RoomForge] = 5

	// Forge two items.
	heroAct(t, save, HeroAction{Type: "forge_gear", Item: EquipPendant})
	heroAct(t, save, HeroAction{Type: "forge_gear", Item: EquipBoots})
	require.Len(t, h.GearBag, 2)
	g1 := h.GearBag[0]
	g2 := h.GearBag[1]

	// Equip g1, cannot dismantle equipped item.
	heroAct(t, save, HeroAction{Type: "equip_gear", Index: g1.Id})
	_, err := save.HeroApply(HeroAction{Type: "dismantle_gear", Index: g1.Id}, 0, "d1", 0)
	assert.ErrorIs(t, err, ErrUnavailable)

	// Dismantle unequipped g2 grants essence + partial stone/ore refund.
	wantEss, wantRefund := DismantleYield(g2)
	stoneBefore, oreBefore := s.Res.Stone, s.Res.Ore
	evs := heroAct(t, save, HeroAction{Type: "dismantle_gear", Index: g2.Id})
	assert.True(t, hasEv(evs, "hero_gear_dismantle"))
	assert.True(t, hasEv(evs, "hero_essence"))
	assert.Equal(t, wantEss, h.Essence)
	assert.Equal(t, stoneBefore+wantRefund.Stone, s.Res.Stone)
	assert.Equal(t, oreBefore+wantRefund.Ore, s.Res.Ore)
	assert.Len(t, h.GearBag, 1)

	// Reforge g1 fails when essence is insufficient.
	needEss, needStone := ReforgeGearCost(g1.Quality)
	h.Essence = needEss - 1
	_, err = save.HeroApply(HeroAction{Type: "reforge_gear", Index: g1.Id}, 0, "d1", 0)
	assert.ErrorIs(t, err, ErrCost)

	// Reforge g1 succeeds and preserves identity/slot/quality/element/realm/base.
	h.Essence = needEss + 5
	stoneBefore = s.Res.Stone
	slotBefore, qualBefore, elemBefore, realmBefore, baseBefore := g1.Slot, g1.Quality, g1.Element, g1.Realm, g1.Base
	evs = heroAct(t, save, HeroAction{Type: "reforge_gear", Index: g1.Id})
	assert.True(t, hasEv(evs, "hero_gear_reforge"))
	assert.Equal(t, 5, h.Essence)
	assert.Equal(t, stoneBefore-needStone, s.Res.Stone)
	assert.Equal(t, slotBefore, g1.Slot)
	assert.Equal(t, qualBefore, g1.Quality)
	assert.Equal(t, elemBefore, g1.Element)
	assert.Equal(t, realmBefore, g1.Realm)
	assert.Equal(t, baseBefore, g1.Base)
	assert.Len(t, g1.Affixes, affixCountByQual[qualBefore])
}

func TestEquipCombatDropAndBagOverflow(t *testing.T) {
	save := newHeroSave(t, dungeon.ClassWarrior)
	s, h := save.Sect, save.Hero

	// Boss drop is guaranteed and adds to bag.
	evs := h.RollGearDrop(s, 2, NodeBoss)
	assert.True(t, hasEv(evs, "hero_gear_drop"))
	require.Len(t, h.GearBag, 1)
	assert.Equal(t, 1, h.GearBag[0].Id)

	// Fill bag to MaxGearBag; next boss drop overflows safely into Essence.
	for len(h.GearBag) < MaxGearBag {
		h.NextGear++
		h.GearBag = append(h.GearBag, &Gear{Id: h.NextGear, Slot: EquipRobe, Base: GearAffix{Stat: "vigor", Val: 10}})
	}
	essBefore := h.Essence
	evs = h.RollGearDrop(s, 3, NodeBoss)
	assert.Len(t, h.GearBag, MaxGearBag, "bag must never exceed MaxGearBag")
	assert.True(t, hasEv(evs, "hero_gear_overflow"))
	assert.True(t, hasEv(evs, "hero_essence"))
	assert.Greater(t, h.Essence, essBefore)

	// Winning a chapter boss node triggers a guaranteed gear drop/overflow via FinishHeroFight.
	h.GearBag = h.GearBag[:0]
	boss := JourneyNodeOf("c1_boss")
	require.NotNil(t, boss)
	for _, req := range boss.Requires {
		h.Nodes[req] = &NodeRecord{Clears: 1}
	}
	heroAct(t, save, HeroAction{Type: "fight", Node: "c1_boss"})
	evs = winHeroBattle(t, save, 0)
	assert.True(t, hasEv(evs, "hero_gear_drop"))
	assert.Len(t, h.GearBag, 1)
}

func TestEquipJourneySetupClampAndRiftIsolation(t *testing.T) {
	save := newHeroSave(t, dungeon.ClassWarrior)
	s, h := save.Sect, save.Hero

	baseSetup := h.JourneySetup(NodeCombat, []string{"slime"}, 100, 100, 0)

	// Equip 4 extreme-stat items of the same element to verify clamping inside doufa.Mods.valid().
	h.GearBag = []*Gear{
		{Id: 1, Slot: EquipWeaponCharm, Quality: 4, Element: 0, Base: GearAffix{Stat: "damage", Val: 250}, Affixes: []GearAffix{{Stat: "pierce", Val: 4}, {Stat: "haste", Val: 60}}},
		{Id: 2, Slot: EquipRobe, Quality: 4, Element: 0, Base: GearAffix{Stat: "vigor", Val: 400}, Affixes: []GearAffix{{Stat: "ward", Val: 4}, {Stat: "dodge", Val: 60}}},
		{Id: 3, Slot: EquipPendant, Quality: 4, Element: 0, Base: GearAffix{Stat: "regen", Val: 250}, Affixes: []GearAffix{{Stat: "focus", Val: 60}, {Stat: "vigor", Val: 200}, {Stat: "ward", Val: 3}}},
		{Id: 4, Slot: EquipBoots, Quality: 4, Element: 0, Base: GearAffix{Stat: "speed", Val: 250}, Affixes: []GearAffix{{Stat: "damage", Val: 200}, {Stat: "haste", Val: 40}}},
	}
	for _, g := range h.GearBag {
		h.Equipped[g.Slot] = g.Id
	}

	boosted := h.JourneySetup(NodeCombat, []string{"slime"}, 100, 100, 0)
	assert.Greater(t, boosted.Mods.Damage, baseSetup.Mods.Damage)
	assert.Greater(t, boosted.Mods.Vigor, baseSetup.Mods.Vigor)
	assert.Equal(t, 300, boosted.Mods.Damage)
	assert.Equal(t, 500, boosted.Mods.Vigor)
	assert.Equal(t, 5, boosted.Mods.Pierce)
	assert.Equal(t, 5, boosted.Mods.Ward)
	assert.Equal(t, 80, boosted.Mods.Haste)

	// Setup must remain strictly valid for doufa.New.
	_, err := doufa.New(1, boosted)
	require.NoError(t, err)

	// View & StatSheet expose EquipSummary accurately.
	view := h.View(s, 0, "d1")
	require.NotNil(t, view.Sheet.Equip)
	assert.Equal(t, view.EquipSummary, *view.Sheet.Equip)
	assert.Len(t, view.EquipSummary.Sets, 2)

	// Nine-Abyss Rift runs remain completely isolated from Hero equipment.
	run, err := doufa.NewRun(1, dungeon.ClassWarrior, nil)
	require.NoError(t, err)
	assert.Equal(t, doufa.Mods{}, run.Mods())
}

func TestEquipOldSaveCompatibility(t *testing.T) {
	save, err := ParseSave(`{"sect":null,"hero":{"class":"warrior","realm":1,"layer":3}}`)
	require.NoError(t, err)
	require.NotNil(t, save.Hero)
	assert.NotNil(t, save.Hero.GearBag)
	assert.NotNil(t, save.Hero.Equipped)
	assert.Empty(t, save.Hero.GearBag)
	assert.Empty(t, save.Hero.Equipped)
	assert.Zero(t, save.Hero.Essence)
	assert.Empty(t, save.Hero.EquipSummary().Sets)

	// NextGear syncs if a save has items with higher ID than stored NextGear.
	save2, err := ParseSave(`{"sect":null,"hero":{"class":"mage","gear_bag":[{"id":7,"slot":"robe","quality":1,"element":2,"base":{"stat":"vigor","val":18}}]}}`)
	require.NoError(t, err)
	assert.Equal(t, 7, save2.Hero.NextGear)
}

func TestEquipEnhanceScoreAndActiveSetElement(t *testing.T) {
	save := newHeroSave(t, dungeon.ClassWarrior)
	s, h := save.Sect, save.Hero
	s.Res = Cost{Stone: 50000, Herb: 50000, Ore: 50000}
	h.Essence = 5000

	g := &Gear{
		Id: 1, Slot: EquipWeaponCharm, Quality: 3, Element: 3, Realm: 2,
		Base:    GearAffix{Stat: "damage", Val: 22},
		Affixes: []GearAffix{{Stat: "haste", Val: 8}, {Stat: "vigor", Val: 25}, {Stat: "pierce", Val: 1}},
	}
	h.GearBag = []*Gear{g}
	h.NextGear = 1
	h.Equipped[EquipWeaponCharm] = 1

	// Forge room level 0 cannot enhance.
	_, err := save.HeroApply(HeroAction{Type: "enhance_gear", Index: 1}, 0, "d1", 0)
	assert.ErrorIs(t, err, ErrUnavailable)

	h.Cave[RoomForge] = 1
	_, err = save.HeroApply(HeroAction{Type: "enhance_gear", Index: 999}, 0, "d1", 0)
	assert.ErrorIs(t, err, ErrAction)

	// Insufficient essence fails without mutating state.
	essNeed, costNeed := EnhanceGearCost(g.Quality, 0)
	h.Essence = essNeed - 1
	stoneBefore := s.Res.Stone
	_, err = save.HeroApply(HeroAction{Type: "enhance_gear", Index: 1}, 0, "d1", 0)
	assert.ErrorIs(t, err, ErrCost)
	assert.Equal(t, 0, g.Enhance)
	assert.Equal(t, stoneBefore, s.Res.Stone)

	// Enhance deterministically +0 -> +5; each step increases score & mods (+12%/lv).
	h.Essence = 5000
	prevScore := g.Score()
	prevDamage := g.Mods().Damage
	for want := 1; want <= MaxGearEnhance; want++ {
		essNeed, costNeed = EnhanceGearCost(g.Quality, want-1)
		essBefore, stBefore, oreBefore := h.Essence, s.Res.Stone, s.Res.Ore
		evs := heroAct(t, save, HeroAction{Type: "enhance_gear", Index: 1})
		assert.True(t, hasEv(evs, "hero_gear_enhance"))
		assert.Equal(t, want, g.Enhance)
		assert.Equal(t, essBefore-essNeed, h.Essence)
		assert.Equal(t, stBefore-costNeed.Stone, s.Res.Stone)
		assert.Equal(t, oreBefore-costNeed.Ore, s.Res.Ore)
		assert.Greater(t, g.Score(), prevScore)
		assert.Greater(t, g.Mods().Damage, prevDamage)
		prevScore = g.Score()
		prevDamage = g.Mods().Damage
	}
	// At +5 (+60%): base 22 * 1.6 = 35, haste 8 * 1.6 = 13, vigor 25 * 1.6 = 40, pierce 1 * 1.6 = 2.
	assert.Equal(t, 35, g.Mods().Damage)
	assert.Equal(t, 13, g.Mods().Haste)
	assert.Equal(t, 40, g.Mods().Vigor)
	assert.Equal(t, 2, g.Mods().Pierce)

	// Cannot enhance past +5.
	_, err = save.HeroApply(HeroAction{Type: "enhance_gear", Index: 1}, 0, "d1", 0)
	assert.ErrorIs(t, err, ErrUnavailable)

	// HeroView and EquipSummary expose gear scores and ActiveSetElement.
	assert.Equal(t, -1, h.ActiveSetElement())
	g2 := &Gear{Id: 2, Slot: EquipRobe, Quality: 2, Element: 3, Realm: 2, Base: GearAffix{Stat: "vigor", Val: 30}}
	h.GearBag = append(h.GearBag, g2)
	h.Equipped[EquipRobe] = 2
	assert.Equal(t, 3, h.ActiveSetElement())

	view := h.View(s, 0, "d1")
	require.Len(t, view.GearBag, 2)
	assert.Equal(t, g.Score(), view.GearBag[0].Score)
	assert.Equal(t, 3, view.ActiveSetElement)
	assert.Equal(t, 3, view.EquipSummary.ActiveElement)
	assert.Greater(t, view.EquipSummary.Score, g.Score()+g2.Score())

	// Even extreme +5 stats clamp safely inside doufa.Mods.valid().
	extreme := &Gear{
		Id: 3, Slot: EquipBoots, Quality: 4, Element: 3, Enhance: 5,
		Base:    GearAffix{Stat: "speed", Val: 250},
		Affixes: []GearAffix{{Stat: "pierce", Val: 5}, {Stat: "ward", Val: 5}, {Stat: "haste", Val: 70}},
	}
	h.GearBag = append(h.GearBag, extreme)
	h.Equipped[EquipBoots] = 3
	setup := h.JourneySetup(NodeCombat, []string{"slime"}, 100, 100, 0)
	_, err = doufa.New(1, setup)
	require.NoError(t, err)
}

func TestEquipLockedAffixReforge(t *testing.T) {
	save := newHeroSave(t, dungeon.ClassRanger)
	s, h := save.Sect, save.Hero
	s.Res = Cost{Stone: 50000, Ore: 50000}
	h.Cave[RoomForge] = 5
	h.Essence = 5000

	// 1-affix quality-0 gear cannot lock an affix.
	g0 := &Gear{
		Id: 1, Slot: EquipBoots, Quality: 0, Element: 0, Realm: 0,
		Base:    GearAffix{Stat: "speed", Val: 4},
		Affixes: []GearAffix{{Stat: "vigor", Val: 8}},
	}
	// 3-affix quality-3 gear supports locking index 0, 1, or 2.
	g3 := &Gear{
		Id: 2, Slot: EquipWeaponCharm, Quality: 3, Element: 1, Realm: 2, Enhance: 3,
		Base: GearAffix{Stat: "damage", Val: 22},
		Affixes: []GearAffix{
			{Stat: "pierce", Val: 1},
			{Stat: "haste", Val: 7},
			{Stat: "damage", Val: 12},
		},
	}
	h.GearBag = []*Gear{g0, g3}
	h.NextGear = 2

	_, err := save.HeroApply(HeroAction{Type: "reforge_gear", Index: 1, Option: "0"}, 0, "d1", 0)
	assert.ErrorIs(t, err, ErrUnavailable, "1-affix gear cannot lock")
	_, err = save.HeroApply(HeroAction{Type: "reforge_gear", Index: 2, Option: "3"}, 0, "d1", 0)
	assert.ErrorIs(t, err, ErrAction, "out-of-range lock index")
	_, err = save.HeroApply(HeroAction{Type: "reforge_gear", Index: 2, Option: "bad"}, 0, "d1", 0)
	assert.ErrorIs(t, err, ErrAction, "non-numeric lock index")
	_, err = save.HeroApply(HeroAction{Type: "reforge_gear", Index: 2, Option: "+0"}, 0, "d1", 0)
	assert.ErrorIs(t, err, ErrAction, "non-canonical lock index")

	// Check +60% essence and +50% stone surcharge.
	baseEss, baseStone := ReforgeGearCost(g3.Quality)
	lockEss, lockStone := ReforgeGearCostWithLock(g3.Quality, true)
	assert.Equal(t, baseEss*160/100, lockEss)
	assert.Equal(t, baseStone*150/100, lockStone)

	// Insufficient locked essence fails without mutation.
	h.Essence = lockEss - 1
	_, err = save.HeroApply(HeroAction{Type: "reforge_gear", Index: 2, Option: "0"}, 0, "d1", 0)
	assert.ErrorIs(t, err, ErrCost)

	// Repeat locked reforges preserve index 0 (pierce +1), never duplicate its stat, and keep Enhance.
	h.Essence = 5000
	locked := g3.Affixes[0]
	for range 12 {
		essBefore, stBefore := h.Essence, s.Res.Stone
		evs := heroAct(t, save, HeroAction{Type: "reforge_gear", Index: 2, Option: "0"})
		assert.True(t, hasEv(evs, "hero_gear_reforge"))
		assert.Equal(t, essBefore-lockEss, h.Essence)
		assert.Equal(t, stBefore-lockStone, s.Res.Stone)
		assert.Equal(t, 3, g3.Enhance, "enhance level preserved")
		require.Len(t, g3.Affixes, 3)
		assert.Equal(t, locked, g3.Affixes[0], "locked affix preserved at exact index")
		seen := map[string]bool{}
		for _, af := range g3.Affixes {
			assert.False(t, seen[af.Stat], "affix stats must stay unique: %+v", g3.Affixes)
			seen[af.Stat] = true
		}
	}
}

func TestEquipBatchDismantleAndProtection(t *testing.T) {
	save := newHeroSave(t, dungeon.ClassWarrior)
	s, h := save.Sect, save.Hero

	// Invalid grade bounds.
	_, err := save.HeroApply(HeroAction{Type: "batch_dismantle_gear", Grade: -1}, 0, "d1", 0)
	assert.ErrorIs(t, err, ErrAction)
	_, err = save.HeroApply(HeroAction{Type: "batch_dismantle_gear", Grade: MaxBatchDismantleGrade + 1}, 0, "d1", 0)
	assert.ErrorIs(t, err, ErrAction)

	// Empty bag -> ErrUnavailable.
	_, err = save.HeroApply(HeroAction{Type: "batch_dismantle_gear", Grade: 2}, 0, "d1", 0)
	assert.ErrorIs(t, err, ErrUnavailable)

	// Populate bag with equipped, preset-protected, and eligible pieces across qualities 0..4.
	gEquipped := &Gear{Id: 1, Slot: EquipWeaponCharm, Quality: 0, Element: 0, Realm: 0, Base: GearAffix{Stat: "damage", Val: 4}}
	gPreset := &Gear{Id: 2, Slot: EquipRobe, Quality: 0, Element: 0, Realm: 1, Base: GearAffix{Stat: "vigor", Val: 18}}
	gQ0 := &Gear{Id: 3, Slot: EquipPendant, Quality: 0, Element: 1, Realm: 0, Base: GearAffix{Stat: "regen", Val: 8}}
	gQ1 := &Gear{Id: 4, Slot: EquipBoots, Quality: 1, Element: 2, Realm: 1, Enhance: 1, Base: GearAffix{Stat: "speed", Val: 9}}
	gQ2 := &Gear{Id: 5, Slot: EquipBoots, Quality: 2, Element: 3, Realm: 2, Base: GearAffix{Stat: "speed", Val: 14}}
	gQ3 := &Gear{Id: 6, Slot: EquipRobe, Quality: 3, Element: 4, Realm: 2, Base: GearAffix{Stat: "vigor", Val: 56}}
	h.GearBag = []*Gear{gEquipped, gPreset, gQ0, gQ1, gQ2, gQ3}
	h.NextGear = 6
	h.Equipped = map[string]int{EquipWeaponCharm: 1}
	h.BuildPresets = []*BuildPreset{{Name: "保留套", Equip: map[string]int{EquipRobe: 2}}}

	// Grade 0 dismantles only gQ0, protecting gEquipped (id 1) and gPreset (id 2).
	wantEss0, wantRef0 := DismantleYield(gQ0)
	stoneBefore, oreBefore := s.Res.Stone, s.Res.Ore
	evs := heroAct(t, save, HeroAction{Type: "batch_dismantle_gear", Grade: 0})
	assert.Contains(t, evs, Ev{K: "batch_dismantle", N: 1, V: wantEss0})
	assert.Contains(t, evs, Ev{K: "hero_essence", N: wantEss0})
	assert.Equal(t, wantEss0, h.Essence)
	assert.Equal(t, stoneBefore+wantRef0.Stone, s.Res.Stone)
	assert.Equal(t, oreBefore+wantRef0.Ore, s.Res.Ore)
	assert.Len(t, h.GearBag, 5)
	_, foundEq := h.gearByID(1)
	_, foundPr := h.gearByID(2)
	_, foundQ0 := h.gearByID(3)
	assert.NotNil(t, foundEq)
	assert.NotNil(t, foundPr)
	assert.Nil(t, foundQ0)

	// Repeating grade 0 now has 0 eligible pieces -> ErrUnavailable.
	_, err = save.HeroApply(HeroAction{Type: "batch_dismantle_gear", Grade: 0}, 0, "d1", 0)
	assert.ErrorIs(t, err, ErrUnavailable)

	// Grade 2 on an Iron Vein tide day applies the +20% dismantle essence bonus to gQ1 and gQ2,
	// while keeping gEquipped (1), gPreset (2), and gQ3 (6) untouched.
	ironDay := "2026-01-01"
	for d := 0; d < 10; d++ {
		cand := "2026-01-0" + string(rune('1'+d))
		if TideOfDay(cand).Key == TideIronVein {
			ironDay = cand
			break
		}
	}
	require.Equal(t, TideIronVein, TideOfDay(ironDay).Key)

	ess1, ref1 := DismantleYieldAt(gQ1, ironDay)
	ess2, ref2 := DismantleYieldAt(gQ2, ironDay)
	wantEssTotal := ess1 + ess2
	wantStoneTotal := ref1.Stone + ref2.Stone
	wantOreTotal := ref1.Ore + ref2.Ore
	essBefore := h.Essence
	stoneBefore, oreBefore = s.Res.Stone, s.Res.Ore

	evs, err = save.HeroApply(HeroAction{Type: "batch_dismantle_gear", Grade: 2}, 0, ironDay, 0)
	require.NoError(t, err)
	assert.Contains(t, evs, Ev{K: "batch_dismantle", N: 2, V: wantEssTotal})
	assert.Contains(t, evs, Ev{K: "hero_essence", N: wantEssTotal})
	assert.Equal(t, essBefore+wantEssTotal, h.Essence)
	assert.Equal(t, stoneBefore+wantStoneTotal, s.Res.Stone)
	assert.Equal(t, oreBefore+wantOreTotal, s.Res.Ore)
	require.Len(t, h.GearBag, 3)
	assert.Equal(t, []int{1, 2, 6}, []int{h.GearBag[0].Id, h.GearBag[1].Id, h.GearBag[2].Id})
}

func TestBatchDismantleRejectsStalePreview(t *testing.T) {
	for _, tc := range []struct {
		name   string
		change func(*Hero)
	}{
		{"release preset", func(h *Hero) { h.BuildPresets = nil }},
		{"forge another", func(h *Hero) { h.GearBag = append(h.GearBag, &Gear{Id: 4, Slot: EquipBoots}) }},
		{"replace for same yield", func(h *Hero) { h.GearBag[2] = &Gear{Id: 5, Slot: EquipPendant} }},
		{"equip last target", func(h *Hero) { h.Equipped[EquipPendant] = 3 }},
		{"protect last target", func(h *Hero) { h.BuildPresets[2].Equip[EquipPendant] = 3 }},
		{"enhance target", func(h *Hero) { h.GearBag[2].Enhance++ }},
	} {
		t.Run(tc.name, func(t *testing.T) {
			save := newHeroSave(t, dungeon.ClassWarrior)
			h := save.Hero
			h.GearBag = []*Gear{{Id: 1, Slot: EquipWeaponCharm}, {Id: 2, Slot: EquipRobe}, {Id: 3, Slot: EquipPendant}}
			h.Equipped = map[string]int{EquipWeaponCharm: 1}
			h.BuildPresets = []*BuildPreset{nil, nil, {Equip: map[string]int{EquipRobe: 2}}}
			action := HeroAction{Type: "batch_dismantle_gear", Grade: 0, DismantlePreview: &BatchDismantlePreview{
				IDs: []int{3}, Stone: 30, Iron: 15, Essence: 8,
			}}
			tc.change(h)
			bag, res, essence := slices.Clone(h.GearBag), save.Sect.Res, h.Essence
			evs, err := save.HeroApply(action, 0, "2026-01-04", 0)
			require.ErrorIs(t, err, ErrStaleState)
			assert.Empty(t, evs)
			assert.Equal(t, bag, h.GearBag)
			assert.Equal(t, res, save.Sect.Res)
			assert.Equal(t, essence, h.Essence)
		})
	}
}

func TestBatchDismantleOrderedPreviewAndTide(t *testing.T) {
	const ironDay = "2026-01-05"
	require.Equal(t, TideIronVein, TideOfDay(ironDay).Key)
	save := newHeroSave(t, dungeon.ClassWarrior)
	h := save.Hero
	h.GearBag = []*Gear{
		{Id: 4, Slot: EquipBoots, Quality: 1, Realm: 1, Enhance: 1},
		{Id: 3, Slot: EquipPendant},
	}
	save.Sect.Res = Cost{Stone: 1, Ore: 2}
	h.Day = ironDay
	// 玄铁脉涌逐件取整，8 和 29 分别返还 10 和 35 魂。
	for _, preview := range []BatchDismantlePreview{
		{},
		{IDs: []int{4, 3}, Stone: 100, Iron: 50, Essence: 45},
		{IDs: []int{3, 3}, Stone: 100, Iron: 50, Essence: 45},
		{IDs: []int{3, 4}, Stone: 99, Iron: 50, Essence: 45},
		{IDs: []int{3, 4}, Stone: 100, Iron: 49, Essence: 45},
		{IDs: []int{3, 4}, Stone: 100, Iron: 50, Essence: 37}, // 前一日的报价
	} {
		_, err := h.batchDismantleGear(save.Sect, 1, &preview)
		require.ErrorIs(t, err, ErrStaleState, "%+v", preview)
	}
	evs, err := save.HeroApply(HeroAction{Type: "batch_dismantle_gear", Grade: 1, DismantlePreview: &BatchDismantlePreview{
		IDs: []int{3, 4}, Stone: 100, Iron: 50, Essence: 45,
	}}, 0, ironDay, 0)
	require.NoError(t, err)
	assert.Empty(t, h.GearBag)
	assert.Equal(t, 45, h.Essence)
	assert.Equal(t, Cost{Stone: 101, Ore: 52}, save.Sect.Res)
	assert.Contains(t, evs, Ev{K: "batch_dismantle", N: 2, V: 45})
}

func TestEquipEnchantRulesModsScoreAndHasEnchantedGear(t *testing.T) {
	rules := EquipRulesOf()
	assert.Equal(t, EnchantMinForge, rules.EnchantMinForge)
	assert.Equal(t, EnchantEssenceCost, rules.EnchantEssence)
	assert.Equal(t, EnchantStoneCost, rules.EnchantStone)
	assert.Equal(t, RareFruit, rules.EnchantRare)
	assert.Equal(t, EnchantScoreBonus, rules.EnchantScore)
	assert.Equal(t, InheritStonePerLevel, rules.InheritStonePerLevel)
	require.Len(t, rules.Enchants, 6)

	wantMods := map[string]doufa.Mods{
		"edge":   {Damage: 6},
		"swift":  {Speed: 6},
		"spirit": {Regen: 10},
		"guard":  {Vigor: 18},
		"haste":  {Haste: 5},
		"focus":  {Focus: 5},
	}
	for _, r := range GearEnchants {
		want, ok := wantMods[r.Key]
		require.True(t, ok, "unexpected enchant %q", r.Key)
		assert.Equal(t, want, r.Mods)
	}

	save := newHeroSave(t, dungeon.ClassWarrior)
	s, h := save.Sect, save.Hero
	s.Res = Cost{Stone: 5000, Herb: 500, Ore: 500}
	s.Rare[RareFruit] = 5
	h.Essence = 500

	g := &Gear{
		Id: 1, Slot: EquipWeaponCharm, Quality: 3, Element: 0, Realm: 2, Enhance: 2,
		Base:    GearAffix{Stat: "damage", Val: 20},
		Affixes: []GearAffix{{Stat: "speed", Val: 5}},
	}
	h.GearBag = []*Gear{g}
	h.NextGear = 1
	h.Equipped[EquipWeaponCharm] = 1
	assert.False(t, h.HasEnchantedGear())

	// Forge < 2 cannot enchant.
	h.Cave[RoomForge] = 1
	_, err := save.HeroApply(HeroAction{Type: "enchant_gear", Index: 1, Option: "edge"}, 0, "d1", 0)
	assert.ErrorIs(t, err, ErrUnavailable)

	// Invalid enchant key or gear ID fails with ErrAction.
	h.Cave[RoomForge] = EnchantMinForge
	_, err = save.HeroApply(HeroAction{Type: "enchant_gear", Index: 1, Option: "bogus"}, 0, "d1", 0)
	assert.ErrorIs(t, err, ErrAction)
	_, err = save.HeroApply(HeroAction{Type: "enchant_gear", Index: 999, Option: "edge"}, 0, "d1", 0)
	assert.ErrorIs(t, err, ErrAction)

	// Missing essence, stone, or zhuguo fails with ErrCost without mutating state.
	h.Essence = EnchantEssenceCost - 1
	_, err = save.HeroApply(HeroAction{Type: "enchant_gear", Index: 1, Option: "edge"}, 0, "d1", 0)
	assert.ErrorIs(t, err, ErrCost)
	h.Essence = 500
	s.Res.Stone = EnchantStoneCost - 1
	_, err = save.HeroApply(HeroAction{Type: "enchant_gear", Index: 1, Option: "edge"}, 0, "d1", 0)
	assert.ErrorIs(t, err, ErrCost)
	s.Res.Stone = 5000
	s.Rare[RareFruit] = 0
	_, err = save.HeroApply(HeroAction{Type: "enchant_gear", Index: 1, Option: "edge"}, 0, "d1", 0)
	assert.ErrorIs(t, err, ErrCost)
	assert.Equal(t, "", g.Enchant)
	assert.False(t, h.HasEnchantedGear())

	// Enchant with "edge" (+6% Damage, +18 score) succeeds and updates Mods, Score, EquipSummary, and HasEnchantedGear.
	s.Rare[RareFruit] = 4
	baseScore := g.Score()
	baseMods := g.Mods()
	evs := heroAct(t, save, HeroAction{Type: "enchant_gear", Index: 1, Option: "edge"})
	assert.Contains(t, evs, Ev{K: "gear_enchant", S: "edge", N: 1})
	assert.Contains(t, evs, Ev{K: "hero_essence", N: -EnchantEssenceCost})
	assert.Contains(t, evs, Ev{K: "res", S: "stone", N: -EnchantStoneCost})
	assert.Contains(t, evs, Ev{K: "rare", S: RareFruit, N: -1})
	assert.Equal(t, "edge", g.Enchant)
	assert.Equal(t, 500-EnchantEssenceCost, h.Essence)
	assert.Equal(t, 5000-EnchantStoneCost, s.Res.Stone)
	assert.Equal(t, 3, s.Rare[RareFruit])
	assert.True(t, h.HasEnchantedGear())
	assert.Equal(t, baseScore+EnchantScoreBonus, g.Score())
	assert.Equal(t, baseMods.Damage+6, g.Mods().Damage)
	sum := h.EquipSummary()
	assert.Equal(t, g.Score(), sum.Score)
	assert.Equal(t, g.Mods(), sum.TotalMods)

	// Re-applying identical enchant fails with ErrUnavailable; replacing with "guard" swaps bonus cleanly.
	_, err = save.HeroApply(HeroAction{Type: "enchant_gear", Index: 1, Option: "edge"}, 0, "d1", 0)
	assert.ErrorIs(t, err, ErrUnavailable)

	evs = heroAct(t, save, HeroAction{Type: "enchant_gear", Index: 1, Option: "guard"})
	assert.Contains(t, evs, Ev{K: "gear_enchant", S: "guard", N: 1})
	assert.Equal(t, "guard", g.Enchant)
	assert.Equal(t, baseMods.Damage, g.Mods().Damage)
	assert.Equal(t, baseMods.Vigor+18, g.Mods().Vigor)
	assert.Equal(t, baseScore+EnchantScoreBonus, g.Score())

	// Enchanted gear stays strictly valid inside doufa.New and never leaks into Nine-Abyss Rift.
	setup := h.JourneySetup(NodeCombat, []string{"slime"}, 100, 100, 0)
	_, err = doufa.New(1, setup)
	require.NoError(t, err)
	run, err := doufa.NewRun(1, dungeon.ClassWarrior, nil)
	require.NoError(t, err)
	assert.Equal(t, doufa.Mods{}, run.Mods())
}

func TestEquipInheritGearAndProtection(t *testing.T) {
	save := newHeroSave(t, dungeon.ClassMage)
	s, h := save.Sect, save.Hero
	s.Res = Cost{Stone: 1000, Herb: 200, Ore: 200}

	target := &Gear{
		Id: 1, Slot: EquipWeaponCharm, Quality: 4, Element: 0, Realm: 2, Enhance: 1, Enchant: "focus",
		Base:    GearAffix{Stat: "damage", Val: 24},
		Affixes: []GearAffix{{Stat: "haste", Val: 8}},
	}
	donorOK := &Gear{
		Id: 2, Slot: EquipWeaponCharm, Quality: 2, Element: 1, Realm: 1, Enhance: 4,
		Base:    GearAffix{Stat: "damage", Val: 15},
		Affixes: []GearAffix{{Stat: "speed", Val: 6}},
	}
	donorPreset := &Gear{
		Id: 3, Slot: EquipWeaponCharm, Quality: 3, Element: 2, Realm: 1, Enhance: 5,
		Base: GearAffix{Stat: "damage", Val: 19},
	}
	donorOtherSlot := &Gear{
		Id: 4, Slot: EquipRobe, Quality: 2, Element: 0, Realm: 1, Enhance: 5,
		Base: GearAffix{Stat: "vigor", Val: 38},
	}
	donorLower := &Gear{
		Id: 5, Slot: EquipWeaponCharm, Quality: 1, Element: 3, Realm: 0, Enhance: 1,
		Base: GearAffix{Stat: "damage", Val: 8},
	}
	h.GearBag = []*Gear{target, donorOK, donorPreset, donorOtherSlot, donorLower}
	h.NextGear = 5
	h.Equipped = map[string]int{EquipWeaponCharm: 1, EquipRobe: 4}
	h.BuildPresets = []*BuildPreset{{Name: "保留套", Equip: map[string]int{EquipWeaponCharm: 3}}}

	// Invalid IDs / self / mismatched slot -> ErrAction.
	_, err := save.HeroApply(HeroAction{Type: "inherit_gear", Index: 1, Target: 1}, 0, "d1", 0)
	assert.ErrorIs(t, err, ErrAction)
	_, err = save.HeroApply(HeroAction{Type: "inherit_gear", Index: 1, Target: 999}, 0, "d1", 0)
	assert.ErrorIs(t, err, ErrAction)
	_, err = save.HeroApply(HeroAction{Type: "inherit_gear", Index: 1, Target: 4}, 0, "d1", 0)
	assert.ErrorIs(t, err, ErrAction)

	// Donor enhance <= target enhance -> ErrUnavailable.
	_, err = save.HeroApply(HeroAction{Type: "inherit_gear", Index: 1, Target: 5}, 0, "d1", 0)
	assert.ErrorIs(t, err, ErrUnavailable)

	// Equipped donor -> ErrUnavailable.
	_, err = save.HeroApply(HeroAction{Type: "inherit_gear", Index: 5, Target: 1}, 0, "d1", 0)
	assert.ErrorIs(t, err, ErrUnavailable)

	// Preset-protected donor -> ErrUnavailable.
	_, err = save.HeroApply(HeroAction{Type: "inherit_gear", Index: 1, Target: 3}, 0, "d1", 0)
	assert.ErrorIs(t, err, ErrUnavailable)

	// Insufficient stone fails with ErrCost without mutating bag or target.
	needStone := InheritGearCost(donorOK.Enhance)
	assert.Equal(t, 200, needStone)
	action := HeroAction{Type: "inherit_gear", Index: 1, Target: 2, InheritPreview: &GearInheritPreview{
		TargetEnhance: new(1), TargetEnchant: new("focus"),
		DonorEnhance: new(4), DonorEnchant: new(""), StoneCost: new(200),
	}}
	s.Res.Stone = needStone - 1
	_, err = save.HeroApply(action, 0, "d1", 0)
	assert.ErrorIs(t, err, ErrCost)
	assert.Equal(t, 1, target.Enhance)
	assert.Len(t, h.GearBag, 5)

	// Valid inheritance: transfers +4 to equipped target, consumes donor, deducts 200 stone, refunds 50% base essence.
	s.Res.Stone = 1000
	wantRefund := InheritRefundEssence(donorOK)
	assert.Equal(t, (dismantleEssence[2]+1*2)/2, wantRefund)
	essBefore := h.Essence
	evs := heroAct(t, save, action)
	assert.Contains(t, evs, Ev{K: "res", S: "stone", N: -needStone})
	assert.Contains(t, evs, Ev{K: "gear_inherit", N: 4, V: 1})
	assert.Contains(t, evs, Ev{K: "hero_essence", N: wantRefund})
	assert.Equal(t, 4, target.Enhance)
	assert.Equal(t, "focus", target.Enchant, "target enchant preserved")
	assert.Equal(t, 1000-needStone, s.Res.Stone)
	assert.Equal(t, essBefore+wantRefund, h.Essence)
	assert.Len(t, h.GearBag, 4)
	_, stillThere := h.gearByID(2)
	assert.Nil(t, stillThere)

	// Idempotent replay via Save.Admit prevents re-executing inherit_gear or enchant_gear.
	sum, err := RequestSum(action)
	require.NoError(t, err)
	require.NoError(t, save.Admit("req-inherit-1", sum, 100))
	assert.ErrorIs(t, save.Admit("req-inherit-1", sum, 101), ErrReplayed)
}

func TestInheritGearRejectsStalePreview(t *testing.T) {
	for _, tc := range []struct {
		name       string
		donorLevel int
		changes    []HeroAction
		wantErr    error
	}{
		{"donor enhanced", 1, []HeroAction{{Type: "enhance_gear", Index: 2}}, ErrStaleState},
		{"donor rune replaced", 1, []HeroAction{{Type: "enchant_gear", Index: 2, Option: "guard"}}, ErrStaleState},
		{"target enhanced", 2, []HeroAction{{Type: "enhance_gear", Index: 1}}, ErrStaleState},
		{"target enchanted", 1, []HeroAction{{Type: "enchant_gear", Index: 1, Option: "focus"}}, ErrStaleState},
		{"donor in preset", 1, []HeroAction{
			{Type: "equip_gear", Index: 2},
			{Type: "save_build_preset", Index: 0, Name: "保留"},
			{Type: "unequip_gear", Item: EquipWeaponCharm},
		}, ErrUnavailable},
	} {
		t.Run(tc.name, func(t *testing.T) {
			save := newHeroSave(t, dungeon.ClassMage)
			save.Sect.Res = Cost{Stone: 1000, Ore: 500}
			save.Sect.Rare[EnchantRareKey] = 2
			h := save.Hero
			h.Cave[RoomForge], h.Essence, h.NextGear = EnchantMinForge, 500, 2
			h.GearBag = []*Gear{
				{Id: 1, Slot: EquipWeaponCharm, Quality: 3, Base: GearAffix{Stat: "damage", Val: 19}},
				{Id: 2, Slot: EquipWeaponCharm, Quality: 2, Base: GearAffix{Stat: "damage", Val: 15}, Enhance: tc.donorLevel, Enchant: "edge"},
			}
			data, err := save.Encode()
			require.NoError(t, err)
			preview := &GearInheritPreview{
				TargetEnhance: new(0), TargetEnchant: new(""),
				DonorEnhance: new(tc.donorLevel), DonorEnchant: new("edge"), StoneCost: new(50 * tc.donorLevel),
			}
			inherit := HeroAction{Type: "inherit_gear", Index: 1, Target: 2, InheritPreview: preview}
			// 另一页面先提交变更，原页面仍携带旧预览。
			for _, change := range tc.changes {
				data, err = UpdateSave(data, func(sv *Save) error {
					_, err := sv.HeroApply(change, 100, weekMonday, 0)
					return err
				})
				require.NoError(t, err)
			}
			before, err := ParseSave(data)
			require.NoError(t, err)
			rejected, err := UpdateSave(data, func(sv *Save) error {
				_, err := sv.HeroApply(inherit, 101, weekMonday, 0)
				assert.Equal(t, before.Hero.GearBag, sv.Hero.GearBag)
				assert.Equal(t, before.Hero.Essence, sv.Hero.Essence)
				assert.Equal(t, before.Sect.Res, sv.Sect.Res)
				assert.Equal(t, before.Sect.Rare, sv.Sect.Rare)
				return err
			})
			require.ErrorIs(t, err, tc.wantErr)
			assert.Empty(t, rejected)
			if before.Hero.GearBag[1].Enhance == tc.donorLevel {
				return
			}

			// 供体升到 +2 后，旧报价或缺失的 +0 均须拒绝，完整刷新后才可继承。
			stone := before.Sect.Res.Stone
			preview.DonorEnhance = new(2)
			_, err = before.HeroApply(inherit, 102, weekMonday, 0)
			require.ErrorIs(t, err, ErrStaleState)
			preview.StoneCost = new(100)
			preview.TargetEnhance = nil
			_, err = before.HeroApply(inherit, 103, weekMonday, 0)
			require.ErrorIs(t, err, ErrStaleState)
			preview.TargetEnhance = new(0)
			_, err = before.HeroApply(inherit, 104, weekMonday, 0)
			require.NoError(t, err)
			require.Len(t, before.Hero.GearBag, 1)
			assert.Equal(t, 1, before.Hero.GearBag[0].Id)
			assert.Equal(t, 2, before.Hero.GearBag[0].Enhance)
			assert.Equal(t, stone-100, before.Sect.Res.Stone)
		})
	}
}

func TestEquipAscendGearSpiritToImmortal(t *testing.T) {
	rules := EquipRulesOf()
	assert.Equal(t, AscendEssenceCost, rules.AscendEssence)
	assert.Equal(t, AscendStoneCost, rules.AscendStone)
	assert.Equal(t, AscendRareKey, rules.AscendRare)
	assert.Equal(t, AscendRareCount, rules.AscendRareCount)
	assert.Equal(t, Cost{Stone: 2400, Ore: 1200}, ForgeGearCost(MaxRealm))
	require.Len(t, rules.ForgeCosts, MaxRealm+1)

	save := newHeroSave(t, dungeon.ClassWarrior)
	s, h := save.Sect, save.Hero
	s.Res = Cost{Stone: 10000, Herb: 1000, Ore: 5000}
	s.Rare[RareLotus] = 6
	h.Essence = 1000

	// Eligible +5 Spirit gear with 2 affixes -> adds 1 bonus unique affix on ascension.
	g2Affix := &Gear{
		Id: 1, Slot: EquipWeaponCharm, Quality: 3, Element: 2, Realm: 5, Enhance: MaxGearEnhance, Enchant: "edge",
		Base:    gearBaseAffix(EquipWeaponCharm, 5, 3),
		Affixes: []GearAffix{{Stat: "haste", Val: 10}, {Stat: "pierce", Val: 1}},
	}
	// Eligible +5 Spirit gear with 3 affixes -> upgrades lowest affix by +1 tier.
	g3Affix := &Gear{
		Id: 2, Slot: EquipRobe, Quality: 3, Element: 4, Realm: 6, Enhance: MaxGearEnhance, Enchant: "guard",
		Base: gearBaseAffix(EquipRobe, 6, 3),
		Affixes: []GearAffix{
			{Stat: "vigor", Val: 30},
			{Stat: "speed", Val: 8},
			{Stat: "pierce", Val: 1},
		},
	}
	// Ineligible: Spirit +4, Immortal +5, Rare +5.
	gNotMax := &Gear{Id: 3, Slot: EquipBoots, Quality: 3, Element: 0, Realm: 5, Enhance: 4, Base: gearBaseAffix(EquipBoots, 5, 3)}
	gImmortal := &Gear{Id: 4, Slot: EquipBoots, Quality: 4, Element: 0, Realm: 5, Enhance: 5, Base: gearBaseAffix(EquipBoots, 5, 4)}
	gRare := &Gear{Id: 5, Slot: EquipPendant, Quality: 2, Element: 1, Realm: 5, Enhance: 5, Base: gearBaseAffix(EquipPendant, 5, 2)}
	h.GearBag = []*Gear{g2Affix, g3Affix, gNotMax, gImmortal, gRare}
	h.NextGear = 5
	h.Equipped[EquipWeaponCharm] = 1

	// Forge level 0 -> ErrUnavailable.
	_, err := save.HeroApply(HeroAction{Type: "ascend_gear", Index: 1}, 0, "d1", 0)
	assert.ErrorIs(t, err, ErrUnavailable)

	h.Cave[RoomForge] = 1
	// Unknown ID -> ErrAction.
	_, err = save.HeroApply(HeroAction{Type: "ascend_gear", Index: 999}, 0, "d1", 0)
	assert.ErrorIs(t, err, ErrAction)
	// Ineligible pieces -> ErrUnavailable.
	for _, badID := range []int{3, 4, 5} {
		_, err = save.HeroApply(HeroAction{Type: "ascend_gear", Index: badID}, 0, "d1", 0)
		assert.ErrorIs(t, err, ErrUnavailable, "gear id=%d should not be ascendable", badID)
	}

	// Missing Essence / Stone / Lotus -> ErrCost without mutating state.
	h.Essence = AscendEssenceCost - 1
	_, err = save.HeroApply(HeroAction{Type: "ascend_gear", Index: 1}, 0, "d1", 0)
	assert.ErrorIs(t, err, ErrCost)
	h.Essence = 1000
	s.Res.Stone = AscendStoneCost - 1
	_, err = save.HeroApply(HeroAction{Type: "ascend_gear", Index: 1}, 0, "d1", 0)
	assert.ErrorIs(t, err, ErrCost)
	s.Res.Stone = 10000
	s.Rare[RareLotus] = AscendRareCount - 1
	_, err = save.HeroApply(HeroAction{Type: "ascend_gear", Index: 1}, 0, "d1", 0)
	assert.ErrorIs(t, err, ErrCost)
	assert.Equal(t, 3, g2Affix.Quality)
	assert.Zero(t, h.AscendedGears)

	// Ascend g2Affix (2 affixes -> 3 affixes, Quality 3 -> 4, base scaled, slot/element/enhance/enchant preserved).
	s.Rare[RareLotus] = 5
	scoreBefore1 := g2Affix.Score()
	baseBefore1 := g2Affix.Base.Val
	evs := heroAct(t, save, HeroAction{Type: "ascend_gear", Index: 1})
	assert.Contains(t, evs, Ev{K: "res", S: "stone", N: -AscendStoneCost})
	assert.Contains(t, evs, Ev{K: "hero_essence", N: -AscendEssenceCost})
	assert.Contains(t, evs, Ev{K: "rare", S: AscendRareKey, N: -AscendRareCount})
	assert.Contains(t, evs, Ev{K: "gear_ascend", S: EquipWeaponCharm, N: 1, V: 4})
	assert.Equal(t, 4, g2Affix.Quality)
	assert.Equal(t, EquipWeaponCharm, g2Affix.Slot)
	assert.Equal(t, 2, g2Affix.Element)
	assert.Equal(t, MaxGearEnhance, g2Affix.Enhance)
	assert.Equal(t, "edge", g2Affix.Enchant)
	assert.Equal(t, gearBaseAffix(EquipWeaponCharm, 5, 4), g2Affix.Base)
	assert.Greater(t, g2Affix.Base.Val, baseBefore1)
	require.Len(t, g2Affix.Affixes, 3)
	assert.Equal(t, GearAffix{Stat: "haste", Val: 10}, g2Affix.Affixes[0])
	assert.Equal(t, GearAffix{Stat: "pierce", Val: 1}, g2Affix.Affixes[1])
	assert.NotEqual(t, "haste", g2Affix.Affixes[2].Stat)
	assert.NotEqual(t, "pierce", g2Affix.Affixes[2].Stat)
	assert.Greater(t, g2Affix.Score(), scoreBefore1)
	assert.Equal(t, 1, h.AscendedGears)
	assert.Equal(t, 1000-AscendEssenceCost, h.Essence)
	assert.Equal(t, 10000-AscendStoneCost, s.Res.Stone)
	assert.Equal(t, 3, s.Rare[RareLotus])

	// Cannot ascend the same piece twice (it is now Quality 4).
	_, err = save.HeroApply(HeroAction{Type: "ascend_gear", Index: 1}, 0, "d1", 0)
	assert.ErrorIs(t, err, ErrUnavailable)

	// At +5, speed scores 39, below vigor (48) and pierce (50).
	scoreBefore2 := g3Affix.Score()
	speedBefore := g3Affix.Affixes[1].Val
	evs = heroAct(t, save, HeroAction{Type: "ascend_gear", Index: 2})
	assert.Contains(t, evs, Ev{K: "gear_ascend", S: EquipRobe, N: 2, V: 4})
	assert.Equal(t, 4, g3Affix.Quality)
	assert.Equal(t, gearBaseAffix(EquipRobe, 6, 4), g3Affix.Base)
	assert.Equal(t, "guard", g3Affix.Enchant)
	require.Len(t, g3Affix.Affixes, 3)
	assert.Greater(t, g3Affix.Affixes[1].Val, speedBefore, "lowest affix upgraded by +1 tier")
	assert.Greater(t, g3Affix.Score(), scoreBefore2)
	assert.Equal(t, 2, h.AscendedGears)
	assert.Equal(t, 2, h.View(s, 0, "d1").AscendedGears)

	// Ascended gear stays valid inside doufa.New and never leaks into Nine-Abyss Rift.
	setup := h.JourneySetup(NodeCombat, []string{"slime"}, 100, 100, MaxRealm)
	_, err = doufa.New(1, setup)
	require.NoError(t, err)
	run, err := doufa.NewRun(1, dungeon.ClassWarrior, nil)
	require.NoError(t, err)
	assert.Equal(t, doufa.Mods{}, run.Mods())
}

func newAscendGearSave(t *testing.T, affixes []GearAffix) *Save {
	t.Helper()
	save := newHeroSave(t, dungeon.ClassWarrior)
	s, h := save.Sect, save.Hero
	h.Cave[RoomForge] = 1
	h.Essence = AscendEssenceCost
	s.Res.Stone = AscendStoneCost
	s.Rare[AscendRareKey] = AscendRareCount
	h.NextGear = 1
	h.GearBag = []*Gear{{
		Id: 1, Slot: EquipWeaponCharm, Quality: 3, Realm: 6, Enhance: MaxGearEnhance,
		Base: gearBaseAffix(EquipWeaponCharm, 6, 3), Affixes: affixes,
	}}
	return save
}

func TestEquipAscendAffixUsesEnhancedScore(t *testing.T) {
	for _, tc := range []struct {
		name    string
		affixes []GearAffix
		want    []GearAffix
	}{
		{
			// At +5 the scores are 50, 42, 88 instead of 25, 27, 55.
			name:    "dodge scores below pierce at +5",
			affixes: []GearAffix{{"pierce", 1}, {"dodge", 9}, {"vigor", 55}},
			want:    []GearAffix{{"pierce", 1}, {"dodge", 11}, {"vigor", 55}},
		},
		{
			name:    "first affix wins a tie",
			affixes: []GearAffix{{"haste", 9}, {"focus", 9}, {"vigor", 55}},
			want:    []GearAffix{{"haste", 11}, {"focus", 9}, {"vigor", 55}},
		},
	} {
		t.Run(tc.name, func(t *testing.T) {
			save := newAscendGearSave(t, tc.affixes)
			heroAct(t, save, HeroAction{Type: "ascend_gear", Index: 1})
			assert.Equal(t, tc.want, save.Hero.GearBag[0].Affixes)
		})
	}
}

func TestEquipAscendCounterSaturation(t *testing.T) {
	for _, tc := range []struct {
		name   string
		before int
		want   int
	}{
		{"first ascension", 0, 1},
		{"reach maximum", math.MaxInt - 1, math.MaxInt},
		{"stay at maximum", math.MaxInt, math.MaxInt},
		{"recover negative count", math.MinInt, 1},
	} {
		t.Run(tc.name, func(t *testing.T) {
			save := newAscendGearSave(t, []GearAffix{{"haste", 9}, {"focus", 9}, {"vigor", 55}})
			s, h := save.Sect, save.Hero
			h.AscendedGears = tc.before
			ascend := HeroAction{Type: "ascend_gear", Index: 1}

			s.Rare[AscendRareKey] = AscendRareCount - 1
			_, err := save.HeroApply(ascend, 0, "d1", 0)
			require.ErrorIs(t, err, ErrCost)
			assert.Equal(t, tc.before, h.AscendedGears)
			assert.Equal(t, AscendEssenceCost, h.Essence)
			assert.Equal(t, AscendStoneCost, s.Res.Stone)
			assert.Equal(t, AscendRareCount-1, s.Rare[AscendRareKey])

			s.Rare[AscendRareKey] = AscendRareCount
			heroAct(t, save, ascend)
			assert.Equal(t, tc.want, h.AscendedGears)

			encoded, err := save.Encode()
			require.NoError(t, err)
			reloaded, err := ParseSave(encoded)
			require.NoError(t, err)
			assert.Equal(t, tc.want, reloaded.Hero.AscendedGears)

			claim := HeroAction{Type: "claim_achieve", Item: "gear_ascend"}
			assert.True(t, slices.ContainsFunc(AchieveView(reloaded).Items, func(item AchieveItemView) bool {
				return item.Id == claim.Item && item.Done && !item.Claimed
			}), "gear_ascend should be claimable after reload")
			evs := heroAct(t, reloaded, claim)
			assert.Contains(t, evs, Ev{K: "hero_achieve", S: "gear_ascend"})
			res, essence, lotus := reloaded.Sect.Res, reloaded.Hero.Essence, reloaded.Sect.Rare[RareLotus]
			_, err = reloaded.HeroApply(claim, 1, "d1", 0)
			assert.ErrorIs(t, err, ErrUnavailable)
			assert.Equal(t, res, reloaded.Sect.Res)
			assert.Equal(t, essence, reloaded.Hero.Essence)
			assert.Equal(t, lotus, reloaded.Sect.Rare[RareLotus])
		})
	}
}
