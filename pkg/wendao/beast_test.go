package wendao

import (
	"math"
	"testing"

	"github.com/QuantumNous/new-api/pkg/doufa"
	"github.com/QuantumNous/new-api/pkg/dungeon"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func newDenSave(t *testing.T, den int) *Save {
	t.Helper()
	save := newHeroSave(t, dungeon.ClassWarrior)
	save.Hero.Realm = MaxRealm
	save.Hero.Cave[RoomDen] = den
	save.Sect.Res = Cost{Stone: 1000000, Herb: 1000000, Ore: 1000000}
	return save
}

func beastAct(t *testing.T, save *Save, a HeroAction, now int64, day string) []Ev {
	t.Helper()
	evs, err := save.HeroApply(a, now, day, 0)
	require.NoError(t, err)
	return evs
}

// 引兽：要开辟兽苑、有空位、过了冷却；引来的是蛋，到时间孵化成 1 级灵兽。好饵料要灵药。
func TestLureAndHatch(t *testing.T) {
	save := newDenSave(t, 0)
	h := save.Hero
	_, err := save.HeroApply(HeroAction{Type: "lure", Item: "plain"}, 0, "d1", 0)
	assert.ErrorIs(t, err, ErrUnavailable, "no den yet")

	h.Cave[RoomDen] = 1
	_, err = save.HeroApply(HeroAction{Type: "lure", Item: "lotus"}, 0, "d1", 0)
	assert.ErrorIs(t, err, ErrCost, "a lotus bait needs a lotus")
	stone := save.Sect.Res.Stone
	evs := beastAct(t, save, HeroAction{Type: "lure", Item: "plain"}, 0, "d1")
	assert.True(t, hasEv(evs, "hero_beast_egg"))
	assert.Equal(t, stone-Baits[0].Cost.Stone, save.Sect.Res.Stone)
	require.Len(t, h.Beasts, 1)
	egg := h.Beasts[0]
	assert.Contains(t, BeastKinds[:Elements], egg.Kind, "a plain bait never brings a fox")
	assert.Equal(t, int64(BeastHatch), egg.Hatch)

	_, err = save.HeroApply(HeroAction{Type: "feed", Beast: egg.Id, Item: "herb"}, 10, "d1", 0)
	assert.ErrorIs(t, err, ErrUnavailable, "an egg cannot eat")
	_, err = save.HeroApply(HeroAction{Type: "summon", Beast: egg.Id}, 10, "d1", 0)
	assert.ErrorIs(t, err, ErrUnavailable)

	h.Cave[RoomDen] = 4
	_, err = save.HeroApply(HeroAction{Type: "lure", Item: "plain"}, 100, "d1", 0)
	assert.ErrorIs(t, err, ErrUnavailable, "the lure is cooling down")

	evs = beastAct(t, save, HeroAction{Type: "sync"}, BeastHatch, "d1")
	assert.True(t, hasEv(evs, "hero_beast_hatch"))
	assert.Equal(t, 1, egg.Level)
	assert.Zero(t, egg.Hatch)

	beastAct(t, save, HeroAction{Type: "lure", Item: "plain"}, LureCooldown, "d1")
	_, err = save.HeroApply(HeroAction{Type: "lure", Item: "plain"}, 2*LureCooldown, "d1", 0)
	assert.ErrorIs(t, err, ErrUnavailable, "den level 4 keeps two beasts")

	save.TickHero(LureCooldown + BeastHatch)
	assert.Equal(t, 1, h.Beasts[1].Level, "reading the save hatches a due egg too")
}

// 七彩莲饵料常引来九尾灵狐，资质也更高。
func TestLotusBaitBringsFoxes(t *testing.T) {
	save := newDenSave(t, 1)
	h := save.Hero
	save.Sect.Rare[RareLotus] = 200
	foxes, aptitude := 0, 0
	for i := range 200 {
		now := int64(i) * LureCooldown
		beastAct(t, save, HeroAction{Type: "lure", Item: "lotus"}, now, "d1")
		b := h.Beasts[0]
		if b.Kind == BeastFox {
			foxes++
		}
		aptitude += b.Aptitude
		assert.GreaterOrEqual(t, b.Aptitude, 2)
		beastAct(t, save, HeroAction{Type: "release", Beast: b.Id}, now, "d1")
	}
	assert.Greater(t, foxes, 20)
	assert.Less(t, foxes, 80)
	assert.Greater(t, aptitude, 200*3)
}

// 喂养：每天每只 BeastFeeds 次，灵草花宗门的灵草、丹药用丹房的；经验够了自动升级，到了本阶上限要进化。
func TestFeedLevelAndEvolve(t *testing.T) {
	save := newDenSave(t, MaxRoomLevel)
	h := save.Hero
	b := &Beast{Id: 1, Kind: BeastTiger, Aptitude: 3, Level: 1}
	h.Beasts = append(h.Beasts, b)
	h.NextBeast = 1

	herb := save.Sect.Res.Herb
	evs := beastAct(t, save, HeroAction{Type: "feed", Beast: 1, Item: "herb"}, 0, "d1")
	assert.True(t, hasEv(evs, "hero_beast_level"), "60 exp passes level 1")
	assert.Equal(t, 2, b.Level)
	assert.Equal(t, herb-100, save.Sect.Res.Herb)
	assert.Equal(t, bondFeed, b.Bond)

	_, err := save.HeroApply(HeroAction{Type: "feed", Beast: 1, Item: PillQi}, 0, "d1", 0)
	assert.ErrorIs(t, err, ErrCost, "no qi pill in the alchemy room")
	save.Sect.Pills[PillQi] = 10
	for range BeastFeeds - 1 {
		beastAct(t, save, HeroAction{Type: "feed", Beast: 1, Item: PillQi}, 0, "d1")
	}
	_, err = save.HeroApply(HeroAction{Type: "feed", Beast: 1, Item: PillQi}, 0, "d1", 0)
	assert.ErrorIs(t, err, ErrUnavailable, "six feeds a day")
	beastAct(t, save, HeroAction{Type: "feed", Beast: 1, Item: PillQi}, 0, "d2")

	b.Level, b.Exp = 10, 0
	_, err = save.HeroApply(HeroAction{Type: "feed", Beast: 1, Item: "herb"}, 0, "d3", 0)
	assert.ErrorIs(t, err, ErrUnavailable, "level 10 needs an evolution")
	_, err = save.HeroApply(HeroAction{Type: "evolve", Beast: 1}, 0, "d3", 0)
	assert.ErrorIs(t, err, ErrCost, "two vermilion fruits")
	save.Sect.Rare[RareFruit] = 2
	power := b.Power()
	evs = beastAct(t, save, HeroAction{Type: "evolve", Beast: 1}, 0, "d3")
	assert.True(t, hasEv(evs, "hero_beast_evolve"))
	assert.Equal(t, 1, b.Stage)
	assert.Greater(t, b.Power(), power)
	assert.Zero(t, save.Sect.Rare[RareFruit])

	b.Level = 15
	_, err = save.HeroApply(HeroAction{Type: "evolve", Beast: 1}, 0, "d3", 0)
	assert.ErrorIs(t, err, ErrUnavailable, "not at the stage cap yet")
}

// 灵兽的等级不能超过兽苑等级的三倍。
func TestBeastLevelCappedByDen(t *testing.T) {
	save := newDenSave(t, 2)
	h := save.Hero
	b := &Beast{Id: 1, Kind: BeastDeer, Aptitude: 3, Level: 5}
	h.Beasts = append(h.Beasts, b)
	save.Sect.Pills[PillPeiyuan] = 5
	for range 3 {
		beastAct(t, save, HeroAction{Type: "feed", Beast: 1, Item: PillPeiyuan}, 0, "d1")
		if b.Level == 6 {
			break
		}
	}
	assert.Equal(t, 6, b.Level)
	assert.Zero(t, b.Exp, "experience past the cap is not kept")
	_, err := save.HeroApply(HeroAction{Type: "feed", Beast: 1, Item: "herb"}, 0, "d1", 0)
	assert.ErrorIs(t, err, ErrUnavailable)
}

// 嬉戏每天一次涨亲密；起名有字数限制；放生腾出位置，出战的灵兽被放生就不再出战。
func TestPlayRenameRelease(t *testing.T) {
	save := newDenSave(t, 1)
	h := save.Hero
	b := &Beast{Id: 3, Kind: BeastFox, Aptitude: 5, Level: 4}
	h.Beasts = append(h.Beasts, b)
	beastAct(t, save, HeroAction{Type: "play", Beast: 3}, 0, "d1")
	assert.Equal(t, bondPlay, b.Bond)
	_, err := save.HeroApply(HeroAction{Type: "play", Beast: 3}, 0, "d1", 0)
	assert.ErrorIs(t, err, ErrUnavailable)
	beastAct(t, save, HeroAction{Type: "play", Beast: 3}, 0, "d2")
	assert.Equal(t, 2*bondPlay, b.Bond)

	beastAct(t, save, HeroAction{Type: "rename", Beast: 3, Name: "  小白  "}, 0, "d2")
	assert.Equal(t, "小白", b.Name)
	_, err = save.HeroApply(HeroAction{Type: "rename", Beast: 3, Name: "一二三四五六七八九"}, 0, "d2", 0)
	assert.ErrorIs(t, err, ErrAction)

	beastAct(t, save, HeroAction{Type: "summon", Beast: 3}, 0, "d2")
	assert.Equal(t, 3, h.BeastOut)
	rep := save.Sect.Res.Rep
	beastAct(t, save, HeroAction{Type: "release", Beast: 3}, 0, "d2")
	assert.Empty(t, h.Beasts)
	assert.Zero(t, h.BeastOut)
	assert.Equal(t, rep+4, save.Sect.Res.Rep)
}

// 出战灵兽为斗法提供被动加成；打赢后继续得到经验与亲密。
func TestBeastJoinsBattle(t *testing.T) {
	save := newDenSave(t, MaxRoomLevel)
	h := save.Hero
	h.Realm = 0
	b := &Beast{Id: 1, Kind: BeastTurtle, Aptitude: 3, Level: 3}
	h.Beasts = append(h.Beasts, b)
	beastAct(t, save, HeroAction{Type: "summon", Beast: 1}, 0, "d1")

	heroAct(t, save, HeroAction{Type: "visit", Node: "c1_oath"})
	heroAct(t, save, HeroAction{Type: "fight", Node: "c1_backhill"})
	require.NotNil(t, h.Battle)
	assert.Equal(t, max(h.MaxHP()-dungeon.ClassHP(h.Class), 0)+b.Power(), h.Battle.Fight.Setup.Mods.Vigor)
	assert.Equal(t, 1, h.Battle.Beast)
	view := h.View(save.Sect, 0, "d1")
	assert.Equal(t, 1, view.Battle.Beast)

	evs := winHeroBattle(t, save, 0)
	assert.True(t, hasEv(evs, "hero_clear"))
	assert.Equal(t, bondBattle, b.Bond)
	assert.Greater(t, b.Level*1000+int(b.Exp), 3*1000, "the beast learned from the fight")
}

// 旧存档没有灵兽：读出来是空的，开战不带灵兽。
func TestBeastsMissingInOldSave(t *testing.T) {
	save, err := ParseSave(`{"hero":{"class":"mage","realm":0,"layer":1}}`)
	require.NoError(t, err)
	assert.NotNil(t, save.Hero.Beasts)
	assert.Nil(t, save.Hero.battleBeast())
}

func TestBeastNextIdMonotonicAndOverflow(t *testing.T) {
	for _, tc := range []struct {
		name                    string
		next, out, preset, want int
	}{
		{"missing counter", 0, 0, 0, 7},
		{"low counter", 1, 2, 2, 7},
		{"missing active beast", 1, 11, 9, 11},
		{"released beast in preset", 1, 2, 12, 12},
		{"higher counter", 15, 2, 12, 15},
	} {
		t.Run(tc.name, func(t *testing.T) {
			save := newDenSave(t, 8)
			h := save.Hero
			h.Beasts = []*Beast{
				{Id: 7, Kind: BeastFox, Aptitude: 5, Hatch: 99},
				{Id: 2, Kind: BeastDeer, Aptitude: 2, Level: 1},
			}
			h.NextBeast, h.BeastOut = tc.next, tc.out
			h.BuildPresets = []*BuildPreset{nil, {Beast: tc.preset}, {Beast: 2}}
			raw, err := save.Encode()
			require.NoError(t, err)
			loaded, err := ParseSave(raw)
			require.NoError(t, err)
			h = loaded.Hero
			assert.Equal(t, tc.want, h.NextBeast)
			require.Len(t, h.BuildPresets, 3)
			require.NotNil(t, h.BuildPresets[1])
			assert.Equal(t, tc.preset, h.BuildPresets[1].Beast)

			beastAct(t, loaded, HeroAction{Type: "lure", Item: "plain"}, 0, "d1")
			require.Len(t, h.Beasts, 3)
			assert.Equal(t, tc.want+1, h.Beasts[2].Id)
			assert.Equal(t, tc.want+1, h.NextBeast)
		})
	}

	t.Run("exhausted after release", func(t *testing.T) {
		save := newDenSave(t, 1)
		save.Hero.NextBeast = math.MaxInt - 1
		beastAct(t, save, HeroAction{Type: "lure", Item: "plain"}, 0, "d1")
		require.Len(t, save.Hero.Beasts, 1)
		require.Equal(t, math.MaxInt, save.Hero.Beasts[0].Id)
		beastAct(t, save, HeroAction{Type: "release", Beast: math.MaxInt}, 0, "d1")
		raw, err := save.Encode()
		require.NoError(t, err)
		save, err = ParseSave(raw)
		require.NoError(t, err)

		save.Sect.Rare[RareLotus] = 1
		res := save.Sect.Res
		_, err = save.HeroApply(HeroAction{Type: "lure", Item: "lotus"}, LureCooldown+1, "d1", 0)
		require.ErrorIs(t, err, ErrUnavailable)
		assert.Equal(t, res, save.Sect.Res)
		assert.Equal(t, 1, save.Sect.Rare[RareLotus])
		assert.Empty(t, save.Hero.Beasts)
		assert.Equal(t, math.MaxInt, save.Hero.NextBeast)
		assert.Equal(t, int64(LureCooldown), save.Hero.LureReady)
	})
}

func TestBeastDifferentiatedModsAndHeroView(t *testing.T) {
	for _, kind := range BeastKinds {
		mods := BeastMods(kind, 20)
		assert.NotZero(t, mods, kind)
	}
	assert.Positive(t, BeastMods(BeastTiger, 20).Haste)
	assert.Positive(t, BeastMods(BeastDeer, 20).Regen)
	assert.Positive(t, BeastMods(BeastTurtle, 20).Ward)
	assert.Positive(t, BeastMods(BeastBird, 20).Speed)
	assert.Positive(t, BeastMods(BeastApe, 20).Reach)
	assert.Positive(t, BeastMods(BeastFox, 20).Focus)

	save := newDenSave(t, MaxRoomLevel)
	h := save.Hero
	fox := &Beast{Id: 1, Kind: BeastFox, Aptitude: 4, Level: 10}
	egg := &Beast{Id: 2, Kind: BeastTiger, Aptitude: 3, Hatch: 9999}
	h.Beasts = []*Beast{fox, egg}
	beastAct(t, save, HeroAction{Type: "summon", Beast: 1}, 0, "d1")
	view := h.View(save.Sect, 0, "d1")
	require.NotNil(t, view.BeastMods)
	assert.Equal(t, fox.Mods(), *view.BeastMods)
	assert.Equal(t, fox.Mods(), view.Beasts[0].Mods)
	assert.Zero(t, view.Beasts[1].Mods, "unhatched eggs grant no combat mods")

	heroAct(t, save, HeroAction{Type: "visit", Node: "c1_oath"})
	heroAct(t, save, HeroAction{Type: "fight", Node: "c1_backhill"})
	assert.GreaterOrEqual(t, h.Battle.Fight.Setup.Mods.Focus, fox.Mods().Focus)
	assert.GreaterOrEqual(t, h.Battle.Fight.Setup.Mods.Regen, fox.Mods().Regen)
}

func TestBeastActiveSetupElementalResonanceAndRiftIsolation(t *testing.T) {
	save := newDenSave(t, MaxRoomLevel)
	s, h := save.Sect, save.Hero

	// No summoned beast -> ActiveBeastSetup is nil.
	assert.Nil(t, h.ActiveBeastSetup())

	// Unhatched egg -> ActiveBeastSetup is nil.
	egg := &Beast{Id: 1, Kind: BeastTiger, Aptitude: 3, Hatch: 9999}
	h.Beasts = []*Beast{egg}
	h.BeastOut = 1
	assert.Nil(t, h.ActiveBeastSetup())

	// Elemental beast resonates only when matching 2pc/4pc elemental set is equipped.
	tiger := &Beast{Id: 2, Kind: BeastTiger, Aptitude: 4, Level: 12, Stage: 1, Bond: 40}
	fox := &Beast{Id: 3, Kind: BeastFox, Aptitude: 5, Level: 20, Stage: 2, Bond: 80}
	h.Beasts = []*Beast{tiger, fox}
	h.BeastOut = 2

	setupNoSet := h.ActiveBeastSetup()
	require.NotNil(t, setupNoSet)
	assert.Equal(t, BeastTiger, setupNoSet.Kind)
	assert.Equal(t, 1, setupNoSet.Stage)
	assert.False(t, setupNoSet.Resonance)
	assert.Equal(t, 270, BeastSkillCooldownTicks(1, false))

	// Equip 2pc Fire (element 3): Tiger (Gold 0) does NOT resonate, Fox (rare) DOES resonate.
	h.GearBag = []*Gear{
		{Id: 1, Slot: EquipWeaponCharm, Quality: 2, Element: 3, Base: GearAffix{Stat: "damage", Val: 12}},
		{Id: 2, Slot: EquipRobe, Quality: 2, Element: 3, Base: GearAffix{Stat: "vigor", Val: 24}},
		{Id: 3, Slot: EquipPendant, Quality: 2, Element: 0, Base: GearAffix{Stat: "regen", Val: 14}},
		{Id: 4, Slot: EquipBoots, Quality: 2, Element: 0, Base: GearAffix{Stat: "speed", Val: 8}},
	}
	h.Equipped = map[string]int{EquipWeaponCharm: 1, EquipRobe: 2}
	assert.False(t, h.ActiveBeastSetup().Resonance, "gold tiger does not match fire set")
	h.BeastOut = 3
	foxSetup := h.ActiveBeastSetup()
	require.NotNil(t, foxSetup)
	assert.True(t, foxSetup.Resonance, "nine-tail fox resonates with any active set")
	assert.Equal(t, 210, BeastSkillCooldownTicks(2, true))

	// Equip 2pc Gold as well: Tiger now resonates!
	h.Equipped[EquipPendant] = 3
	h.Equipped[EquipBoots] = 4
	h.BeastOut = 2
	tigerSetup := h.ActiveBeastSetup()
	require.NotNil(t, tigerSetup)
	assert.True(t, tigerSetup.Resonance)

	// JourneySetup wires Setup.Beast and passes doufa.New validation.
	jSetup := h.JourneySetup(NodeCombat, []string{"slime"}, 100, 100, 0)
	require.NotNil(t, jSetup.Beast)
	assert.Equal(t, *tigerSetup, *jSetup.Beast)
	fight, err := doufa.New(42, jSetup)
	require.NoError(t, err)
	for range 10 {
		fight.Step(doufa.Pack(-1, -1, 0))
	}

	// Bare weekly trial strips Setup.Beast.
	require.NoError(t, h.startBattle(s, &HeroBattle{Node: "c1_backhill"}, NodeCombat, []string{"slime"}, 100, 100, nil, battleRules{Bare: true}, 42, 0))
	assert.Nil(t, h.Battle.Fight.Setup.Beast)
	h.endBattle()

	// HeroView exposes Element, Resonance, SkillCD, and BeastResonance.
	view := h.View(s, 0, "d1")
	assert.True(t, view.BeastResonance)
	require.Len(t, view.Beasts, 2)
	assert.Equal(t, 0, view.Beasts[0].Element)
	assert.True(t, view.Beasts[0].Resonance)
	assert.Equal(t, 240, view.Beasts[0].SkillCD)
	assert.Equal(t, -1, view.Beasts[1].Element)
	assert.True(t, view.Beasts[1].Resonance)
	assert.Equal(t, 210, view.Beasts[1].SkillCD)

	// Nine-Abyss Rift remains completely isolated from spirit beasts.
	run, err := doufa.NewRun(1, dungeon.ClassWarrior, nil)
	require.NoError(t, err)
	require.NoError(t, run.Enter(0, 1000))
	require.NotNil(t, run.Room)
	assert.Nil(t, run.Room.Setup.Beast)
}

func TestBeastDexSyncBackfillHatchEvolveAndRelease(t *testing.T) {
	// Existing save without beast_dex automatically backfills hatched beasts on ParseSave, skipping eggs.
	raw := `{"hero":{"class":"warrior","realm":2,"layer":1,"cave":{"den":10},"beasts":[` +
		`{"id":1,"kind":"baihu","aptitude":3,"level":10,"stage":1},` +
		`{"id":2,"kind":"lu","aptitude":2,"level":1,"stage":0},` +
		`{"id":3,"kind":"hu","aptitude":5,"level":0,"stage":0,"hatch":9999}` +
		`]}}`
	save, err := ParseSave(raw)
	require.NoError(t, err)
	save.Sect = NewSect(5, 0)
	save.Sect.Res = Cost{Stone: 100000, Herb: 100000, Ore: 100000}
	h := save.Hero

	assert.Equal(t, map[string]int{BeastTiger: 2, BeastDeer: 1}, h.BeastDex)
	assert.Equal(t, map[string]int{BeastTiger: 2, BeastDeer: 1}, h.BeastDexView())

	// Hatching the fox egg records hu=1 in BeastDex.
	evs := beastAct(t, save, HeroAction{Type: "sync"}, 9999, "d1")
	assert.True(t, hasEv(evs, "hero_beast_hatch"))
	assert.Equal(t, 1, h.BeastDex[BeastFox])

	// Evolving baihu from stage 1 -> stage 2 updates BeastDex[baihu] to 3.
	h.Beasts[0].Level = 20
	save.Sect.Rare[RareLotus] = 1
	evs = beastAct(t, save, HeroAction{Type: "evolve", Beast: 1}, 9999, "d1")
	assert.True(t, hasEv(evs, "hero_beast_evolve"))
	assert.Equal(t, 3, h.BeastDex[BeastTiger])

	// Releasing a beast keeps its dex progress permanently.
	beastAct(t, save, HeroAction{Type: "release", Beast: 1}, 9999, "d1")
	assert.Equal(t, 3, h.BeastDex[BeastTiger])
	assert.Equal(t, map[string]int{BeastTiger: 3, BeastDeer: 1, BeastFox: 1}, h.BeastDexView())
}

func TestBeastBondsAdditiveModsPowerAndSetup(t *testing.T) {
	rules := BeastBondRulesOf()
	require.Len(t, rules.Bonds, 4)
	assert.Equal(t, MaxBeastAptitude, rules.MaxAptitude)
	assert.Equal(t, PillMarrow, rules.RefinePill)
	assert.Equal(t, BeastRefineEssence, rules.RefineEssence)

	save := newDenSave(t, MaxRoomLevel)
	h, s := save.Hero, save.Sect

	// Empty dex -> zero mods, zero power bonus.
	assert.Zero(t, h.BeastBondMods())
	assert.Zero(t, h.BeastBondPowerPct())
	emptyView := h.View(s, 0, "d1")
	assert.Empty(t, emptyView.BeastDex)
	assert.Empty(t, emptyView.BeastBonds.ActiveIds)

	// 3 elemental species -> element_trio only.
	h.BeastDex = map[string]int{BeastTiger: 1, BeastDeer: 1, BeastTurtle: 1}
	assert.Equal(t, doufa.Mods{Vigor: 15}, h.BeastBondMods())
	assert.Equal(t, 10, h.BeastBondPowerPct())

	// All 5 elemental species -> element_trio + element_full stack additively.
	h.BeastDex[BeastBird] = 1
	h.BeastDex[BeastApe] = 1
	assert.Equal(t, doufa.Mods{Vigor: 15, Damage: 8, Regen: 10}, h.BeastBondMods())
	assert.Equal(t, 30, h.BeastBondPowerPct())

	// Add fox -> fox_aura adds Focus +6 (法术冷却 -6%) and PowerPct +10%.
	h.BeastDex[BeastFox] = 1
	assert.Equal(t, doufa.Mods{Vigor: 15, Damage: 8, Regen: 10, Focus: 6}, h.BeastBondMods())
	assert.Equal(t, 40, h.BeastBondPowerPct())

	// Two species at sage tier (>= 3) -> sage_chorus adds Damage +10, Vigor +30, PowerPct +15%.
	h.BeastDex[BeastTiger] = 3
	h.BeastDex[BeastFox] = 3
	assert.Equal(t, doufa.Mods{Vigor: 45, Damage: 18, Regen: 10, Focus: 6}, h.BeastBondMods())
	assert.Equal(t, 55, h.BeastBondPowerPct())

	// ActiveBeastSetup applies BeastBondPowerPct() cleanly alongside MeridianBeastPct() and stays within [1, 200].
	tiger := &Beast{Id: 1, Kind: BeastTiger, Aptitude: 3, Level: 10, Stage: 0, Bond: 0}
	h.Beasts = []*Beast{tiger}
	h.BeastOut = 1
	basePower := tiger.Power()
	wantPower := min(max((basePower*(100+55)+50)/100, 1), 200)
	setup := h.ActiveBeastSetup()
	require.NotNil(t, setup)
	assert.Equal(t, wantPower, setup.Power)

	// JourneySetup integrates BeastBondMods and passes doufa.New validation; StatSheet and HeroView expose BeastBonds.
	jSetup := h.JourneySetup(NodeCombat, []string{"slime"}, 100, 100, 0)
	assert.GreaterOrEqual(t, jSetup.Mods.Damage, 18)
	assert.GreaterOrEqual(t, jSetup.Mods.Vigor, 45)
	assert.GreaterOrEqual(t, jSetup.Mods.Regen, 10)
	assert.GreaterOrEqual(t, jSetup.Mods.Focus, 6)
	require.NotNil(t, jSetup.Beast)
	assert.Equal(t, wantPower, jSetup.Beast.Power)
	_, err := doufa.New(7, jSetup)
	require.NoError(t, err)

	view := h.View(s, 0, "d1")
	assert.Equal(t, 6, view.BeastBonds.OwnedCount)
	assert.Equal(t, []string{BondElementTrio, BondElementFull, BondFoxAura, BondSageChorus}, view.BeastBonds.ActiveIds)
	require.NotNil(t, view.Sheet.BeastBond)
	assert.Equal(t, view.BeastBonds, *view.Sheet.BeastBond)
}

func TestRefineBeastAptitude(t *testing.T) {
	save := newDenSave(t, MaxRoomLevel)
	h, s := save.Hero, save.Sect
	tiger := &Beast{Id: 1, Kind: BeastTiger, Aptitude: 3, Level: 10}
	egg := &Beast{Id: 2, Kind: BeastFox, Aptitude: 2, Hatch: 5000}
	h.Beasts = []*Beast{tiger, egg}

	// Unknown beast -> ErrAction.
	_, err := save.HeroApply(HeroAction{Type: "refine_beast_aptitude", Beast: 99}, 0, "d1", 0)
	assert.ErrorIs(t, err, ErrAction)

	// Unhatched egg -> ErrUnavailable.
	_, err = save.HeroApply(HeroAction{Type: "refine_beast_aptitude", Beast: 2}, 0, "d1", 0)
	assert.ErrorIs(t, err, ErrUnavailable)

	// Missing marrow pill -> ErrCost, no state mutation.
	h.Essence = 100
	s.Pills[PillMarrow] = 0
	_, err = save.HeroApply(HeroAction{Type: "refine_beast_aptitude", Beast: 1}, 0, "d1", 0)
	assert.ErrorIs(t, err, ErrCost)
	assert.Equal(t, 3, tiger.Aptitude)
	assert.Equal(t, 100, h.Essence)

	// Missing essence -> ErrCost, no state mutation.
	h.Essence = 39
	s.Pills[PillMarrow] = 2
	_, err = save.HeroApply(HeroAction{Type: "refine_beast_aptitude", Beast: 1}, 0, "d1", 0)
	assert.ErrorIs(t, err, ErrCost)
	assert.Equal(t, 3, tiger.Aptitude)
	assert.Equal(t, 2, s.Pills[PillMarrow])

	// Refine aptitude 3 -> 4 -> 5 succeeds and emits exact event.
	h.Essence = 100
	s.Pills[PillMarrow] = 3
	powerBefore := tiger.Power()
	evs := beastAct(t, save, HeroAction{Type: "refine_beast_aptitude", Beast: 1}, 0, "d1")
	assert.Equal(t, 4, tiger.Aptitude)
	assert.Equal(t, 60, h.Essence)
	assert.Equal(t, 2, s.Pills[PillMarrow])
	assert.Greater(t, tiger.Power(), powerBefore)
	assert.Contains(t, evs, Ev{K: "pill", S: PillMarrow, N: -1})
	assert.Contains(t, evs, Ev{K: "hero_essence", N: -BeastRefineEssence})
	assert.Contains(t, evs, Ev{K: "beast_refine", S: BeastTiger, N: 4})

	evs = beastAct(t, save, HeroAction{Type: "refine_beast_aptitude", Beast: 1}, 0, "d1")
	assert.Equal(t, 5, tiger.Aptitude)
	assert.Equal(t, 20, h.Essence)
	assert.Equal(t, 1, s.Pills[PillMarrow])
	assert.Contains(t, evs, Ev{K: "beast_refine", S: BeastTiger, N: 5})

	// Already at max aptitude (5) -> ErrUnavailable.
	h.Essence = 100
	_, err = save.HeroApply(HeroAction{Type: "refine_beast_aptitude", Beast: 1}, 0, "d1", 0)
	assert.ErrorIs(t, err, ErrUnavailable)
}

func TestBeastAwakenCostsPowerAndRoad(t *testing.T) {
	const day = "2026-12-25"
	save := newDenSave(t, MaxRoomLevel)
	h, s := save.Hero, save.Sect
	b := &Beast{Id: 7, Kind: BeastDeer, Aptitude: 3, Stage: 2, Level: 30}
	h.Beasts, h.BeastOut = []*Beast{b}, b.Id
	s.Res.Stone, h.Essence = 8100, 520
	s.Rare = map[string]int{RareFruit: 1, RareLingzhi: 1, RareLotus: 2}

	rules := BeastRulesOf()
	assert.Equal(t, 3, rules.MaxAwaken)
	assert.Equal(t, [4]int{0, 12, 25, 40}, rules.AwakenPowerPct)
	require.Len(t, rules.AwakenCosts, 3)
	assert.Equal(t, 16, b.Power())
	for level, tc := range []struct {
		cost  BeastAwakenCost
		power int
	}{
		{BeastAwakenCost{Stone: 1200, Essence: 80, Rare: RareFruit, RareN: 1}, 18},
		{BeastAwakenCost{Stone: 2400, Essence: 160, Rare: RareLingzhi, RareN: 1}, 20},
		{BeastAwakenCost{Stone: 4500, Essence: 280, Rare: RareLotus, RareN: 2}, 22},
	} {
		view := h.View(s, 0, day).Beasts[0]
		assert.Equal(t, level, view.Awaken)
		assert.Equal(t, 3, view.MaxAwaken)
		assert.Equal(t, &tc.cost, view.NextAwakenCost)
		assert.Equal(t, tc.cost, rules.AwakenCosts[level])

		stone, essence := s.Res.Stone, h.Essence
		evs := beastAct(t, save, HeroAction{Type: "awaken_beast", Beast: b.Id, ExpectedAwaken: &level}, 0, day)
		assert.Contains(t, evs, Ev{K: "hero_beast_awaken", S: BeastDeer, N: level + 1, V: b.Id})
		assert.Equal(t, stone-tc.cost.Stone, s.Res.Stone)
		assert.Equal(t, essence-tc.cost.Essence, h.Essence)
		assert.Zero(t, s.Rare[tc.cost.Rare])
		assert.Equal(t, level+1, b.Awaken)
		assert.Equal(t, (level+1)*20, h.RoadView("2026-12").Points)
		assert.Equal(t, tc.power, b.Power())
		assert.Equal(t, tc.power, b.Mods().Vigor)
		setup := h.JourneySetup(NodeCombat, []string{"slime"}, 100, 100, 0)
		require.NotNil(t, setup.Beast)
		assert.Equal(t, tc.power, setup.Beast.Power)
	}
	view := h.View(s, 0, day)
	assert.Nil(t, view.Beasts[0].NextAwakenCost)
	assert.Equal(t, 22, view.Beasts[0].Power)
	require.NotNil(t, view.BeastMods)
	assert.Equal(t, 22, view.BeastMods.Vigor)

	// 觉醒 40%、阳维脉 15%、五行聚灵 10%，基础力道 16 只加成一次。
	h.Meridians = map[string]int{MeridianYangwei: 1}
	h.BeastDex[BeastTiger], h.BeastDex[BeastBird] = 1, 1
	assert.Equal(t, 26, h.ActiveBeastSetup().Power)
	require.NoError(t, h.startBattle(s, &HeroBattle{Node: "c1_backhill"}, NodeCombat, []string{"slime"}, 100, 100, nil, battleRules{}, 42, 0))
	assert.Equal(t, 26, h.Battle.Fight.Setup.Beast.Power)
}

func TestBeastAwakenRejectionKeepsResourcesAndRoad(t *testing.T) {
	type stock struct{ stone, essence, lotus int }
	full := stock{4500, 280, 2}
	third := Beast{Id: 1, Stage: 2, Awaken: 2}
	zero := 0
	for _, tc := range []struct {
		name     string
		beast    Beast
		expected *int
		stock    stock
		want     error
	}{
		{"missing", Beast{Id: 2, Stage: 2}, nil, full, ErrAction},
		{"egg", Beast{Id: 1, Hatch: 99}, nil, full, ErrUnavailable},
		{"not_sage", Beast{Id: 1, Stage: 1}, nil, full, ErrUnavailable},
		{"max", Beast{Id: 1, Stage: 2, Awaken: 3}, nil, full, ErrUnavailable},
		{"stale_zero", Beast{Id: 1, Stage: 2, Awaken: 1}, &zero, full, ErrStaleState},
		{"stone", third, nil, stock{4499, 280, 2}, ErrCost},
		{"essence", third, nil, stock{4500, 279, 2}, ErrCost},
		{"lotus", third, nil, stock{4500, 280, 1}, ErrCost},
	} {
		t.Run(tc.name, func(t *testing.T) {
			save := newDenSave(t, MaxRoomLevel)
			h, s := save.Hero, save.Sect
			b := tc.beast
			b.Kind, b.Aptitude, b.Level = BeastDeer, 3, 20
			h.Beasts = []*Beast{&b}
			h.syncBeastDex()
			s.Res.Stone, h.Essence = tc.stock.stone, tc.stock.essence
			s.Rare = map[string]int{RareFruit: 1, RareLingzhi: 1, RareLotus: tc.stock.lotus}
			h.Road = &DaoRoad{Month: "2026-12", Points: 10}
			evs, err := save.HeroApply(HeroAction{Type: "awaken_beast", Beast: 1, ExpectedAwaken: tc.expected}, 0, "2026-12-25", 0)
			require.ErrorIs(t, err, tc.want)
			assert.Empty(t, evs)
			assert.Equal(t, tc.beast.Awaken, b.Awaken)
			assert.Equal(t, tc.beast.Awaken, h.BestBeastAwaken)
			assert.Equal(t, tc.stock.stone, s.Res.Stone)
			assert.Equal(t, tc.stock.essence, h.Essence)
			assert.Equal(t, map[string]int{RareFruit: 1, RareLingzhi: 1, RareLotus: tc.stock.lotus}, s.Rare)
			assert.Equal(t, 10, h.Road.Points)
		})
	}
}

func TestBeastPatrolAndReleaseAtCapacity(t *testing.T) {
	save := newDenSave(t, MaxRoomLevel)
	h, s := save.Hero, save.Sect
	h.Beasts = []*Beast{{Id: 7, Kind: BeastTiger, Level: 10, Aptitude: 3, Stage: 2, Awaken: 1}}
	beastAct(t, save, HeroAction{Type: "start_beast_patrol", Beast: 7, Site: BeastPatrolAncientRuin}, 0, "d1")
	h.Essence = math.MaxInt - 4
	s.Res = Cost{Stone: math.MaxInt - 3, Herb: math.MaxInt, Ore: math.MaxInt, Rep: math.MaxInt - 1}
	s.Rng = Rng{S: 12} // 太古灵墟本次抽中灵药。
	for _, id := range RareKeys {
		s.Rare[id] = math.MaxInt
	}
	evs := beastAct(t, save, HeroAction{Type: "claim_beast_patrol", PatrolId: 1}, 8*3600, "d1")
	assert.Contains(t, evs, Ev{K: "hero_essence", N: 4})
	assert.Contains(t, evs, Ev{K: "res", S: "stone", N: 3})
	assert.False(t, hasEv(evs, "rare"))
	assert.Equal(t, math.MaxInt, h.Essence)
	for _, id := range RareKeys {
		assert.Equal(t, math.MaxInt, s.Rare[id])
	}
	evs = beastAct(t, save, HeroAction{Type: "release", Beast: 7}, 8*3600, "d1")
	assert.Contains(t, evs, Ev{K: "res", S: "rep", N: 1})
	assert.Equal(t, Cost{Stone: math.MaxInt, Herb: math.MaxInt, Ore: math.MaxInt, Rep: math.MaxInt}, s.Res)
	assert.Empty(t, h.Beasts)
	assert.Empty(t, h.BeastPatrols)
}

func TestBeastReleaseNeverDebitsReputation(t *testing.T) {
	save := newDenSave(t, 1)
	save.Hero.Beasts = []*Beast{{Id: 1, Kind: BeastDeer, Aptitude: 1, Level: -5}}
	save.Sect.Res.Rep = 20
	evs := heroAct(t, save, HeroAction{Type: "release", Beast: 1})
	assert.Equal(t, 20, save.Sect.Res.Rep)
	assert.False(t, hasEv(evs, "res"))
}

func TestBeastInvalidDenCannotGrantSlots(t *testing.T) {
	save := newDenSave(t, math.MaxInt)
	h, s := save.Hero, save.Sect
	stock, rng := s.Res, s.Rng
	assert.Zero(t, h.View(s, 0, "d1").BeastSlots)
	_, err := save.HeroApply(HeroAction{Type: "lure", Item: "plain"}, 0, "d1", 0)
	require.ErrorIs(t, err, ErrUnavailable)
	assert.Equal(t, stock, s.Res)
	assert.Equal(t, rng, s.Rng)
	assert.Empty(t, h.Beasts)
}
