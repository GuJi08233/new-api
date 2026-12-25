package wendao

import (
	"testing"

	"github.com/QuantumNous/new-api/pkg/dungeon"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestSanctumCaveThemeRulesAndLegacyDefault(t *testing.T) {
	rules := CaveThemeRulesOf()
	assert.Equal(t, CaveThemeQinglan, rules.Default)
	assert.Equal(t, 3, rules.BonusPerTheme)
	assert.Equal(t, 12, rules.MaxBonusPct)
	require.Len(t, rules.Themes, 5)
	assert.Equal(t, []string{
		CaveThemeQinglan,
		CaveThemeChixia,
		CaveThemeBeiming,
		CaveThemeWanyao,
		CaveThemeGuixu,
	}, []string{
		rules.Themes[0].Key,
		rules.Themes[1].Key,
		rules.Themes[2].Key,
		rules.Themes[3].Key,
		rules.Themes[4].Key,
	})

	// Legacy save without cave_theme / cave_themes defaults cleanly to qinglan (1 unlocked, 0% bonus).
	save, err := ParseSave(`{"hero":{"class":"warrior","realm":0,"layer":1}}`)
	require.NoError(t, err)
	save.Sect = NewSect(1, 0)
	h := save.Hero
	assert.Equal(t, CaveThemeQinglan, h.ActiveCaveTheme())
	assert.True(t, h.HasCaveTheme(CaveThemeQinglan))
	assert.False(t, h.HasCaveTheme(CaveThemeChixia))
	assert.Equal(t, 1, h.UnlockedCaveThemeCount())
	assert.Equal(t, 0, h.CaveThemeBonusPct())

	tv := h.CaveThemeView()
	assert.Equal(t, CaveThemeQinglan, tv.Active)
	assert.Equal(t, []string{CaveThemeQinglan}, tv.Unlocked)
	assert.Equal(t, 1, tv.UnlockedCount)
	assert.Equal(t, 5, tv.TotalCount)
	assert.Equal(t, 0, tv.BasinBonusPct)

	hv := h.View(save.Sect, 0, "2026-12-25")
	assert.Equal(t, CaveThemeQinglan, hv.CaveTheme)
	assert.Equal(t, []string{CaveThemeQinglan}, hv.CaveThemes)
	assert.Equal(t, tv, hv.CaveSanctum)

	var nilHero *Hero
	assert.Equal(t, 0, nilHero.UnlockedCaveThemeCount())
	assert.Equal(t, 0, nilHero.CaveThemeBonusPct())
}

func TestSanctumUnlockSwitchAndBasinPassiveBonus(t *testing.T) {
	save := newHeroSave(t, dungeon.ClassMage)
	s, h := save.Sect, save.Hero
	now := int64(1700000000)

	// Open 4 cave room levels so Spirit Basin is active.
	h.Realm = 2
	h.Cave[RoomQuiet] = 2
	h.Cave[RoomSpring] = 2
	h.BasinAt = now
	baseRates := BasinRates(4, h.Realm)
	assert.Equal(t, baseRates, h.BasinView(now+3600).Rates)
	assert.Equal(t, 0, h.BasinView(now+3600).ThemeBonusPct)

	// Unknown theme key -> ErrAction.
	_, err := save.HeroApply(HeroAction{Type: "unlock_cave_theme", Item: "unknown"}, now, "2026-12-25", 0)
	assert.ErrorIs(t, err, ErrAction)
	_, err = save.HeroApply(HeroAction{Type: "set_cave_theme", Item: "unknown"}, now, "2026-12-25", 0)
	assert.ErrorIs(t, err, ErrAction)

	// Default theme cannot be unlocked again.
	_, err = save.HeroApply(HeroAction{Type: "unlock_cave_theme", Item: CaveThemeQinglan}, now, "2026-12-25", 0)
	assert.ErrorIs(t, err, ErrUnavailable)

	// Locked theme cannot be equipped.
	_, err = save.HeroApply(HeroAction{Type: "set_cave_theme", Item: CaveThemeChixia}, now, "2026-12-25", 0)
	assert.ErrorIs(t, err, ErrUnavailable)

	// Realm gate: chixia needs Realm >= 1.
	h.Realm = 0
	s.Res = Cost{Stone: 5000, Herb: 5000, Ore: 5000}
	_, err = save.HeroApply(HeroAction{Type: "unlock_cave_theme", Item: CaveThemeChixia}, now, "2026-12-25", 0)
	assert.ErrorIs(t, err, ErrUnavailable)

	// Resource gate: short herb rejects without deducting stone.
	h.Realm = 1
	s.Res = Cost{Stone: 300, Herb: 149}
	_, err = save.HeroApply(HeroAction{Type: "unlock_cave_theme", Item: CaveThemeChixia}, now, "2026-12-25", 0)
	assert.ErrorIs(t, err, ErrCost)
	assert.Equal(t, 300, s.Res.Stone)
	assert.Equal(t, 1, h.UnlockedCaveThemeCount())

	// Unlock chixia (筑基: 300 Stone, 150 Herb) -> +3% Basin bonus.
	s.Res = Cost{Stone: 5000, Herb: 5000, Ore: 5000}
	evs, err := save.HeroApply(HeroAction{Type: "unlock_cave_theme", Item: CaveThemeChixia}, now, "2026-12-25", 0)
	require.NoError(t, err)
	assert.Equal(t, 4700, s.Res.Stone)
	assert.Equal(t, 4850, s.Res.Herb)
	assert.Equal(t, 2, h.UnlockedCaveThemeCount())
	assert.Equal(t, 3, h.CaveThemeBonusPct())
	assert.Equal(t, CaveThemeQinglan, h.ActiveCaveTheme(), "unlock does not implicitly switch active theme")
	assert.Contains(t, evs, Ev{K: "cave_theme_unlock", S: CaveThemeChixia, N: 3})

	// Duplicate unlock rejected.
	_, err = save.HeroApply(HeroAction{Type: "unlock_cave_theme", Item: CaveThemeChixia}, now, "2026-12-25", 0)
	assert.ErrorIs(t, err, ErrUnavailable)

	// Switch active theme to chixia and back to qinglan.
	evs, err = save.HeroApply(HeroAction{Type: "set_cave_theme", Item: CaveThemeChixia}, now, "2026-12-25", 0)
	require.NoError(t, err)
	assert.Equal(t, CaveThemeChixia, h.ActiveCaveTheme())
	assert.Contains(t, evs, Ev{K: "cave_theme_set", S: CaveThemeChixia})

	// Unlock beiming (金丹: 500 Stone, 250 Ore), wanyao (元婴: 700 Stone, 350 Herb), and guixu (化神: 1000 Stone, 50 Essence).
	h.Realm = 4
	h.Essence = 49
	_, err = save.HeroApply(HeroAction{Type: "unlock_cave_theme", Item: CaveThemeGuixu}, now, "2026-12-25", 0)
	assert.ErrorIs(t, err, ErrCost, "guixu requires 50 Essence")
	assert.Equal(t, 4700, s.Res.Stone, "stone untouched when essence is short")

	h.Essence = 80
	for _, key := range []string{CaveThemeBeiming, CaveThemeWanyao, CaveThemeGuixu} {
		_, err = save.HeroApply(HeroAction{Type: "unlock_cave_theme", Item: key}, now, "2026-12-25", 0)
		require.NoError(t, err, key)
	}
	assert.Equal(t, 30, h.Essence)
	assert.Equal(t, 4700-500-700-1000, s.Res.Stone)
	assert.Equal(t, 4850-350, s.Res.Herb)
	assert.Equal(t, 5000-250, s.Res.Ore)
	assert.Equal(t, 5, h.UnlockedCaveThemeCount())
	assert.Equal(t, 12, h.CaveThemeBonusPct())

	// BasinRates & BasinView reflect the +12% passive bonus accurately.
	h.Cave[RoomForge] = 6 // totalLevels = 10
	baseAt10 := BasinRates(10, h.Realm)
	boostedAt10 := BasinRates(10, h.Realm, 12)
	assert.Greater(t, boostedAt10.Stone, baseAt10.Stone)
	assert.Equal(t, (baseAt10.Stone*112+50)/100, boostedAt10.Stone)
	assert.Equal(t, (baseAt10.Herb*112+50)/100, boostedAt10.Herb)
	assert.Equal(t, (baseAt10.Ore*112+50)/100, boostedAt10.Ore)
	assert.Equal(t, (baseAt10.Essence*112+50)/100, boostedAt10.Essence)

	bv := h.BasinView(now + 10*3600)
	assert.Equal(t, 12, bv.ThemeBonusPct)
	assert.Equal(t, boostedAt10, bv.Rates)
	assert.Equal(t, boostedAt10.Stone*10, bv.Pending.Stone)

	// Collecting basin pays out boosted yields.
	stoneBefore := s.Res.Stone
	essenceBefore := h.Essence
	_, err = save.HeroApply(HeroAction{Type: "collect_basin"}, now+10*3600, "2026-12-25", 0)
	require.NoError(t, err)
	assert.Equal(t, stoneBefore+boostedAt10.Stone*10, s.Res.Stone)
	assert.Equal(t, essenceBefore+boostedAt10.Essence*10, h.Essence)
}

func TestSanctumClaimAllElixirsAction(t *testing.T) {
	save := newBrewSave(t, 9)
	h := save.Hero
	h.Furnaces = []*Brew{
		{Recipe: ElixirTemper, Fire: FireSteady, Start: 0, End: 100, Stoked: true},
		{Recipe: ElixirGuard, Fire: FireGentle, Start: 0, End: 300},
		{Recipe: ElixirGolden, Fire: FireSteady, Start: 0, End: 150},
	}

	// 0 ready furnaces -> ErrUnavailable without mutating furnaces.
	_, err := save.HeroApply(HeroAction{Type: "claim_all_elixirs"}, 99, "2026-12-25", 0)
	assert.ErrorIs(t, err, ErrUnavailable)
	assert.Len(t, h.Furnaces, 3)

	// Claim 2 finished furnaces atomically; unfinished furnace remains.
	evs, err := save.HeroApply(HeroAction{Type: "claim_all_elixirs"}, 200, "2026-12-25", 0)
	require.NoError(t, err)
	require.Len(t, h.Furnaces, 1)
	assert.Equal(t, ElixirGuard, h.Furnaces[0].Recipe)
	assert.Equal(t, 2, countEvs(evs, "hero_elixir"))
	assert.Equal(t, 2, sumGrades(h.Elixirs[ElixirTemper]))
	assert.Equal(t, [3]int{0, 0, 1}, h.Elixirs[ElixirGolden])
	assert.Equal(t, 1, h.Mastery[ElixirTemper])
	assert.Equal(t, 1, h.Mastery[ElixirGolden])

	// Calling again when only unfinished furnace remains -> ErrUnavailable.
	_, err = save.HeroApply(HeroAction{Type: "claim_all_elixirs"}, 250, "2026-12-25", 0)
	assert.ErrorIs(t, err, ErrUnavailable)

	t.Run("skip full and unfinished furnaces in place", func(t *testing.T) {
		save := newBrewSave(t, 9)
		h, s := save.Hero, save.Sect
		h.Last = 200
		h.Furnaces = []*Brew{
			{Recipe: ElixirGolden, Fire: FireFierce, End: 100, Stoked: true},
			{Recipe: ElixirGuard, Fire: FireGentle, End: 300},
			{Recipe: ElixirTemper, Fire: FireSteady, End: 150},
		}
		blocked, pending := *h.Furnaces[0], *h.Furnaces[1]
		h.Elixirs[ElixirGolden] = [3]int{0, 0, 99}
		claim := HeroAction{Type: "claim_all_elixirs"}
		rng := s.Rng
		rng.Intn(100) // 只有淬体丹需要判定品质。

		evs, err := save.HeroApply(claim, 200, "2026-12-25", 0)
		require.NoError(t, err)
		require.Len(t, evs, 1)
		assert.Equal(t, "hero_elixir", evs[0].K)
		assert.Equal(t, ElixirTemper, evs[0].S)
		assert.Equal(t, 2, evs[0].N)
		assert.Equal(t, []*Brew{&blocked, &pending}, h.Furnaces)
		assert.Equal(t, rng, s.Rng)
		assert.Equal(t, 1, h.Mastery[ElixirTemper])
		assert.Zero(t, h.Mastery[ElixirGolden])

		evs, err = save.HeroApply(claim, 200, "2026-12-25", 0)
		require.ErrorIs(t, err, ErrFull)
		assert.Empty(t, evs)
		assert.Equal(t, []*Brew{&blocked, &pending}, h.Furnaces)
		assert.Equal(t, rng, s.Rng)
		assert.Zero(t, h.Mastery[ElixirGolden])
	})
}

func TestElixirViewUsesCollectionTideAndBrewBonuses(t *testing.T) {
	save := newBrewSave(t, 10)
	s, h := save.Sect, save.Hero
	h.Furnaces = []*Brew{
		{Recipe: ElixirTemper, Fire: FireSteady, End: hour, ArrayScore: 6, ManualQuality: 6},
		{Recipe: ElixirTemper, Fire: FireSteady, End: hour},
	}
	ordinary := h.View(s, hour, "2024-01-01")
	require.Len(t, ordinary.Furnaces, 2)
	assert.Equal(t, 52, ordinary.Furnaces[0].Score)
	assert.Equal(t, 40, ordinary.Furnaces[1].Score)
	const day = "2024-01-02"
	view := h.View(s, hour, day)
	require.Len(t, view.Furnaces, 2)
	assert.Equal(t, 52, view.FurnaceBaseScore)
	assert.Equal(t, 64, view.Furnaces[0].Score)
	assert.Equal(t, 52, view.Furnaces[1].Score)

	s.Rng = Rng{S: 3} // 随机分 53，计入地火丹旺和开炉加成才到上品。
	_, err := save.HeroApply(HeroAction{Type: "collect", Index: 0}, hour, day, 0)
	require.NoError(t, err)
	assert.Equal(t, 2, h.Elixirs[ElixirTemper][GradeHigh])
}

func TestBeastFeedReportsOnlyAbsorbedExperience(t *testing.T) {
	for _, tc := range []struct {
		action, item, day        string
		initial, feeds, absorbed int
	}{
		{"feed", PillPeiyuan, "2024-01-05", 40, 1, 100},
		// 百兽朝宗日一颗培元丹投喂 875，或两份灵草投喂 75 + 75，升到 3 级都只吸收 140。
		{"feed_beast_batch", PillPeiyuan, "2024-01-06", 0, 1, 140},
		{"feed_beast_batch", "herb", "2024-01-06", 0, 2, 140},
	} {
		t.Run(tc.action+"/"+tc.item, func(t *testing.T) {
			save := newDenSave(t, 1)
			tiger := &Beast{Id: 1, Kind: BeastTiger, Aptitude: 3, Level: 1, Exp: float64(tc.initial)}
			save.Hero.Beasts = []*Beast{tiger}
			save.Sect.Pills[PillPeiyuan] = 6
			action := HeroAction{Type: tc.action, Beast: 1, Item: tc.item}
			if tc.action == "feed_beast_batch" {
				action.Count = 6
			}
			evs := beastAct(t, save, action, 0, tc.day)
			assert.Equal(t, 3, tiger.Level)
			assert.Zero(t, tiger.Exp)
			assert.Equal(t, tc.feeds, tiger.Fed)
			if tc.item == "herb" {
				assert.Contains(t, evs, Ev{K: "res", S: "herb", N: -200})
			} else {
				assert.Equal(t, 5, save.Sect.Pills[PillPeiyuan])
			}
			assert.Contains(t, evs, Ev{K: "hero_beast_fed", S: BeastTiger, N: tc.absorbed, V: 1})
			if tc.action == "feed_beast_batch" {
				assert.Contains(t, evs, Ev{K: "hero_beast_feed_batch", S: BeastTiger, N: tc.feeds, V: 1})
			}
		})
	}
}

func TestSanctumFeedBeastBatch(t *testing.T) {
	save := newDenSave(t, MaxRoomLevel)
	s, h := save.Sect, save.Hero
	tiger := &Beast{Id: 1, Kind: BeastTiger, Aptitude: 3, Level: 1}
	egg := &Beast{Id: 2, Kind: BeastFox, Aptitude: 4, Hatch: 9999}
	h.Beasts = []*Beast{tiger, egg}

	// Invalid count or feed key or beast id -> ErrAction.
	_, err := save.HeroApply(HeroAction{Type: "feed_beast_batch", Beast: 1, Item: "herb", Count: 0}, 0, "d1", 0)
	assert.ErrorIs(t, err, ErrAction)
	_, err = save.HeroApply(HeroAction{Type: "feed_beast_batch", Beast: 1, Item: "herb", Count: BeastFeeds + 1}, 0, "d1", 0)
	assert.ErrorIs(t, err, ErrAction)
	_, err = save.HeroApply(HeroAction{Type: "feed_beast_batch", Beast: 1, Item: "unknown", Count: 2}, 0, "d1", 0)
	assert.ErrorIs(t, err, ErrAction)
	_, err = save.HeroApply(HeroAction{Type: "feed_beast_batch", Beast: 99, Item: "herb", Count: 2}, 0, "d1", 0)
	assert.ErrorIs(t, err, ErrAction)

	// Egg -> ErrUnavailable.
	_, err = save.HeroApply(HeroAction{Type: "feed_beast_batch", Beast: 2, Item: "herb", Count: 3}, 0, "d1", 0)
	assert.ErrorIs(t, err, ErrUnavailable)

	// Zero affordable pills -> ErrCost without mutation.
	s.Pills[PillQi] = 0
	_, err = save.HeroApply(HeroAction{Type: "feed_beast_batch", Beast: 1, Item: PillQi, Count: 3}, 0, "d1", 0)
	assert.ErrorIs(t, err, ErrCost)
	assert.Equal(t, 0, tiger.Fed)

	// Partial resource cap: request 6 herb feeds, but only enough herb for 2 (250 herb -> 2 feeds = 200 herb).
	s.Res.Herb = 250
	evs, err := save.HeroApply(HeroAction{Type: "feed_beast_batch", Beast: 1, Item: "herb", Count: 6}, 0, "d1", 0)
	require.NoError(t, err)
	assert.Equal(t, 50, s.Res.Herb)
	assert.Equal(t, 2, tiger.Fed)
	assert.Equal(t, 2*bondFeed, tiger.Bond)
	assert.Contains(t, evs, Ev{K: "res", S: "herb", N: -200})
	assert.Contains(t, evs, Ev{K: "hero_beast_feed_batch", S: BeastTiger, N: 2, V: 1})
	assert.Contains(t, evs, Ev{K: "hero_beast_fed", S: BeastTiger, N: 120, V: 1})
	assert.True(t, hasEv(evs, "hero_beast_level"))

	// Request 6 pill feeds when 4 daily feeds remain and 5 pills owned -> capped to 4 remaining daily feeds!
	s.Pills[PillQi] = 5
	evs, err = save.HeroApply(HeroAction{Type: "feed_beast_batch", Beast: 1, Item: PillQi, Count: 6}, 0, "d1", 0)
	require.NoError(t, err)
	assert.Equal(t, 1, s.Pills[PillQi])
	assert.Equal(t, BeastFeeds, tiger.Fed)
	assert.Contains(t, evs, Ev{K: "pill", S: PillQi, N: -4})
	assert.Contains(t, evs, Ev{K: "hero_beast_feed_batch", S: BeastTiger, N: 4, V: 1})

	// Daily cap reached -> ErrUnavailable.
	_, err = save.HeroApply(HeroAction{Type: "feed_beast_batch", Beast: 1, Item: PillQi, Count: 1}, 0, "d1", 0)
	assert.ErrorIs(t, err, ErrUnavailable)

	// Next day: level cap stops mid-batch without wasting extra pills.
	tiger.Level = 9
	tiger.Exp = 0
	s.Pills[PillPeiyuan] = 6
	evs, err = save.HeroApply(HeroAction{Type: "feed_beast_batch", Beast: 1, Item: PillPeiyuan, Count: 6}, 0, "d2", 0)
	require.NoError(t, err)
	assert.Equal(t, 10, tiger.Level, "stops at stage 0 cap 10")
	assert.Zero(t, tiger.Exp)
	assert.Equal(t, 1, tiger.Fed, "only 1 peiyuan pill needed to reach level 10")
	assert.Equal(t, 5, s.Pills[PillPeiyuan], "remaining 5 pills preserved")
	assert.Contains(t, evs, Ev{K: "hero_beast_fed", S: BeastTiger, N: 684, V: 1})
	assert.Contains(t, evs, Ev{K: "hero_beast_feed_batch", S: BeastTiger, N: 1, V: 1})
	assert.Contains(t, evs, Ev{K: "hero_beast_level", S: BeastTiger, N: 10, V: 1})
}
