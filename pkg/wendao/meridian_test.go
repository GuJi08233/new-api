package wendao

import (
	"math"
	"testing"

	"github.com/QuantumNous/new-api/pkg/doufa"
	"github.com/QuantumNous/new-api/pkg/dungeon"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestMeridianOpenExpectedLevel(t *testing.T) {
	save := newHeroSave(t, dungeon.ClassWarrior)
	h, s := save.Hero, save.Sect
	h.Essence, s.Res.Stone = 100, 1000
	zero := 0
	quote := HeroAction{Type: "open_meridian", Item: MeridianRen, ExpectedLevel: &zero}

	heroAct(t, save, quote)
	require.Equal(t, 1, h.MeridianLevel(MeridianRen))
	_, err := save.HeroApply(quote, 0, "d1", 0)
	require.ErrorIs(t, err, ErrStaleState)
	assert.Equal(t, 1, h.MeridianLevel(MeridianRen))
	assert.Equal(t, 880, s.Res.Stone)
	assert.Equal(t, 85, h.Essence)

	heroAct(t, save, HeroAction{Type: "open_meridian", Item: MeridianRen})
	assert.Equal(t, 2, h.MeridianLevel(MeridianRen))
	assert.Equal(t, 620, s.Res.Stone)
	assert.Equal(t, 50, h.Essence)
}

func TestMeridianOpenGatesCostsAndMods(t *testing.T) {
	save := newHeroSave(t, dungeon.ClassWarrior)
	h, s := save.Hero, save.Sect

	rules := MeridianRulesOf()
	require.Len(t, rules.Specs, 8)
	assert.Equal(t, MaxMeridianLevel, rules.MaxLevel)
	assert.Equal(t, MeridianResetStone, rules.ResetStone)
	assert.Equal(t, PillMarrow, rules.ResetPill)

	// Invalid meridian id -> ErrAction.
	_, err := save.HeroApply(HeroAction{Type: "open_meridian", Item: "unknown"}, 0, "d1", 0)
	assert.ErrorIs(t, err, ErrAction)

	// Realm gate: chong requires Realm 1, yangqiao requires Realm 2, yangwei/yinwei require Realm 3.
	h.Essence = 10000
	s.Res.Stone = 100000
	for _, id := range []string{MeridianChong, MeridianDai, MeridianYangqiao, MeridianYinqiao, MeridianYangwei, MeridianYinwei} {
		_, err = save.HeroApply(HeroAction{Type: "open_meridian", Item: id}, 0, "d1", 0)
		assert.ErrorIs(t, err, ErrUnavailable, "realm 0 should block %s", id)
	}

	// Insufficient essence or stone -> ErrCost without mutating state.
	h.Essence = 10
	s.Res.Stone = 1000
	_, err = save.HeroApply(HeroAction{Type: "open_meridian", Item: MeridianRen}, 0, "d1", 0)
	assert.ErrorIs(t, err, ErrCost)
	assert.Equal(t, 0, h.MeridianLevel(MeridianRen))
	assert.Equal(t, 10, h.Essence)
	assert.Equal(t, 1000, s.Res.Stone)

	h.Essence = 100
	s.Res.Stone = 50
	_, err = save.HeroApply(HeroAction{Type: "open_meridian", Item: MeridianRen}, 0, "d1", 0)
	assert.ErrorIs(t, err, ErrCost)
	assert.Equal(t, 0, h.MeridianLevel(MeridianRen))
	assert.Equal(t, 100, h.Essence)
	assert.Equal(t, 50, s.Res.Stone)

	// Open ren lv 1..3 at Realm 0 and verify exact events, costs, and cumulative mods.
	renSpec := MeridianSpecOf(MeridianRen)
	require.NotNil(t, renSpec)
	h.Essence = 500
	s.Res.Stone = 5000
	for lv := 1; lv <= MaxMeridianLevel; lv++ {
		beforeStone, beforeEss := s.Res.Stone, h.Essence
		evs, err := save.HeroApply(HeroAction{Type: "open_meridian", Item: MeridianRen}, 0, "d1", 0)
		require.NoError(t, err)
		assert.Equal(t, beforeStone-renSpec.Costs[lv-1].Stone, s.Res.Stone)
		assert.Equal(t, beforeEss-renSpec.Costs[lv-1].Essence, h.Essence)
		assert.Equal(t, lv, h.MeridianLevel(MeridianRen))
		assert.Contains(t, evs, Ev{K: "meridian", S: MeridianRen, N: lv})
		assert.Equal(t, doufa.Mods{Vigor: 12 * lv, Regen: 8 * lv}, h.MeridianMods())
	}

	// Level 4 blocked.
	_, err = save.HeroApply(HeroAction{Type: "open_meridian", Item: MeridianRen}, 0, "d1", 0)
	assert.ErrorIs(t, err, ErrUnavailable)
}

func TestMeridianAllEightSpecsAndBonuses(t *testing.T) {
	cases := []struct {
		id           string
		minRealm     int
		lv1Mods      doufa.Mods
		lv2Mods      doufa.Mods
		lv3Mods      doufa.Mods
		cultivatePct [3]int
		beastPct     [3]int
		forgeLuck    [3]int
	}{
		{
			id: MeridianRen, minRealm: 0,
			lv1Mods: doufa.Mods{Vigor: 12, Regen: 8},
			lv2Mods: doufa.Mods{Vigor: 24, Regen: 16},
			lv3Mods: doufa.Mods{Vigor: 36, Regen: 24},
		},
		{
			id: MeridianDu, minRealm: 0,
			lv1Mods: doufa.Mods{Damage: 6, Reach: 6},
			lv2Mods: doufa.Mods{Damage: 12, Reach: 12},
			lv3Mods: doufa.Mods{Damage: 18, Reach: 18},
		},
		{
			id: MeridianChong, minRealm: 1,
			lv1Mods: doufa.Mods{Speed: 5, Dodge: 6},
			lv2Mods: doufa.Mods{Speed: 10, Dodge: 12},
			lv3Mods: doufa.Mods{Speed: 15, Dodge: 18},
		},
		{
			id: MeridianDai, minRealm: 1,
			lv1Mods: doufa.Mods{Haste: 5},
			lv2Mods: doufa.Mods{Haste: 10, Ward: 1},
			lv3Mods: doufa.Mods{Haste: 15, Ward: 2},
		},
		{
			id: MeridianYangqiao, minRealm: 2,
			lv1Mods: doufa.Mods{Damage: 5, Haste: 6},
			lv2Mods: doufa.Mods{Damage: 10, Haste: 12, Pierce: 1},
			lv3Mods: doufa.Mods{Damage: 15, Haste: 18, Pierce: 1},
		},
		{
			id: MeridianYinqiao, minRealm: 2,
			lv1Mods: doufa.Mods{Focus: 7, Regen: 12},
			lv2Mods: doufa.Mods{Focus: 14, Regen: 24},
			lv3Mods: doufa.Mods{Focus: 21, Regen: 36},
		},
		{
			id: MeridianYangwei, minRealm: 3,
			lv1Mods:  doufa.Mods{Vigor: 20, Damage: 4},
			lv2Mods:  doufa.Mods{Vigor: 40, Damage: 8},
			lv3Mods:  doufa.Mods{Vigor: 60, Damage: 12},
			beastPct: [3]int{15, 30, 45},
		},
		{
			id: MeridianYinwei, minRealm: 3,
			cultivatePct: [3]int{10, 20, 30},
			forgeLuck:    [3]int{4, 8, 12},
		},
	}

	for _, tc := range cases {
		t.Run(tc.id, func(t *testing.T) {
			save := newHeroSave(t, dungeon.ClassMage)
			h, s := save.Hero, save.Sect
			h.Realm = tc.minRealm
			h.Essence = 10000
			s.Res.Stone = 100000

			spec := MeridianSpecOf(tc.id)
			require.NotNil(t, spec)
			assert.Equal(t, tc.minRealm, spec.MinRealm)

			wantMods := [3]doufa.Mods{tc.lv1Mods, tc.lv2Mods, tc.lv3Mods}
			for lv := 1; lv <= MaxMeridianLevel; lv++ {
				_, err := save.HeroApply(HeroAction{Type: "open_meridian", Item: tc.id}, 0, "d1", 0)
				require.NoError(t, err)
				assert.Equal(t, lv, h.MeridianTotalLevels())
				assert.Equal(t, wantMods[lv-1], h.MeridianMods())
				assert.Equal(t, tc.cultivatePct[lv-1], h.MeridianCultivatePct())
				assert.Equal(t, tc.cultivatePct[lv-1], h.MeridianCultivateBonus())
				assert.Equal(t, tc.beastPct[lv-1], h.MeridianBeastPct())
				assert.Equal(t, tc.beastPct[lv-1], h.MeridianBeastBonus())
				assert.Equal(t, tc.forgeLuck[lv-1], h.MeridianForgeLuckPct())
			}
		})
	}
}

func TestMeridianResetExpectedMeridians(t *testing.T) {
	for _, tc := range []struct {
		name     string
		expected map[string]int
		current  map[string]int
		usePill  bool
	}{
		{"empty snapshot", map[string]int{}, map[string]int{MeridianRen: 1}, false},
		{"new channel", map[string]int{MeridianRen: 1}, map[string]int{MeridianRen: 1, MeridianDu: 1}, false},
		{"explicit zero changed", map[string]int{MeridianRen: 1, MeridianDu: 0}, map[string]int{MeridianRen: 1, MeridianDu: 1}, true},
		{"equal cost swap", map[string]int{MeridianRen: 1}, map[string]int{MeridianDu: 1}, true},
		{"new level", map[string]int{MeridianRen: 1}, map[string]int{MeridianRen: 2}, true},
		{"already reset", map[string]int{MeridianRen: 1}, map[string]int{}, false},
		{"unknown channel", map[string]int{MeridianRen: 1, "unknown": 1}, map[string]int{MeridianRen: 1}, false},
		{"unknown zero", map[string]int{MeridianRen: 1, "unknown": 0}, map[string]int{MeridianRen: 1}, true},
		{"negative level", map[string]int{MeridianRen: 1, MeridianDu: -1}, map[string]int{MeridianRen: 1}, false},
		{"above maximum", map[string]int{MeridianRen: 4}, map[string]int{MeridianRen: 3}, true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			save := newHeroSave(t, dungeon.ClassWarrior)
			h, s := save.Hero, save.Sect
			h.Meridians = tc.current
			h.Essence, s.Res.Stone, s.Pills[PillMarrow] = 50, 500, 1
			before := h.MeridianSummary().Levels
			_, err := save.HeroApply(HeroAction{
				Type: "reset_meridians", UsePill: tc.usePill, ExpectedMeridians: tc.expected,
			}, 0, "d1", 0)
			require.ErrorIs(t, err, ErrStaleState)
			assert.Equal(t, before, h.Meridians)
			assert.Equal(t, 50, h.Essence)
			assert.Equal(t, 500, s.Res.Stone)
			assert.Equal(t, 1, s.Pills[PillMarrow])
		})
	}
}

func TestMeridianResetWithStoneAndPill(t *testing.T) {
	save := newHeroSave(t, dungeon.ClassRanger)
	h, s := save.Hero, save.Sect
	h.Realm = 3
	h.Essence = 1000
	s.Res.Stone = 20000

	// Cannot reset when no meridians opened.
	_, err := save.HeroApply(HeroAction{Type: "reset_meridians"}, 0, "d1", 0)
	assert.ErrorIs(t, err, ErrUnavailable)

	// Open several meridians.
	for _, id := range []string{MeridianRen, MeridianRen, MeridianDai, MeridianYangqiao, MeridianYangwei} {
		_, err = save.HeroApply(HeroAction{Type: "open_meridian", Item: id}, 0, "d1", 0)
		require.NoError(t, err)
	}
	expectedEssenceSpent := 15 + 35 + 20 + 40 + 60
	assert.Equal(t, 5, h.MeridianTotalLevels())
	assert.Equal(t, expectedEssenceSpent, h.MeridianSpentEssence())
	assert.Equal(t, 1000-expectedEssenceSpent, h.Essence)

	// Reset with 100 Stone -> refunds 100% Essence.
	stoneBefore := s.Res.Stone
	snapshot := h.MeridianSummary().Levels
	snapshot[MeridianDu] = 0 // 未开的脉可显式为 0，也可省略。
	evs, err := save.HeroApply(HeroAction{Type: "reset_meridians", ExpectedMeridians: snapshot}, 0, "d1", 0)
	require.NoError(t, err)
	assert.Equal(t, stoneBefore-MeridianResetStone, s.Res.Stone)
	assert.Equal(t, 1000, h.Essence, "100%% of spent essence must be refunded")
	assert.Equal(t, 0, h.MeridianTotalLevels())
	assert.Empty(t, h.Meridians)
	assert.Contains(t, evs, Ev{K: "meridian_reset", N: expectedEssenceSpent})

	// Open again and reset with PillMarrow (0 Stone).
	_, err = save.HeroApply(HeroAction{Type: "open_meridian", Item: MeridianYinwei}, 0, "d1", 0)
	require.NoError(t, err)
	assert.Equal(t, 60, h.MeridianSpentEssence())

	// Missing pill -> ErrCost.
	s.Pills[PillMarrow] = 0
	_, err = save.HeroApply(HeroAction{Type: "reset_meridians", UsePill: true}, 0, "d1", 0)
	assert.ErrorIs(t, err, ErrCost)
	assert.Equal(t, 1, h.MeridianTotalLevels())

	// With 1 PillMarrow -> 0 Stone spent, full Essence refunded.
	s.Pills[PillMarrow] = 1
	s.Res.Stone = 0
	evs, err = save.HeroApply(HeroAction{Type: "reset_meridians", UsePill: true}, 0, "d1", 0)
	require.NoError(t, err)
	assert.Equal(t, 0, s.Pills[PillMarrow])
	assert.Equal(t, 0, s.Res.Stone)
	assert.Equal(t, 1000, h.Essence)
	assert.Equal(t, 0, h.MeridianTotalLevels())
	assert.Contains(t, evs, Ev{K: "pill", S: PillMarrow, N: -1})
	assert.Contains(t, evs, Ev{K: "meridian_reset", N: 60})
}

func TestMeridianCultivateRateNonRetroactiveAndJourneySetup(t *testing.T) {
	save := newHeroSave(t, dungeon.ClassWarrior)
	h, s := save.Hero, save.Sect
	h.Realm = 3
	h.Layer = 1
	h.Exp = 0
	h.Last = 0
	h.Essence = 5000
	s.Res.Stone = 50000

	baseRate := h.CultivateRate(s)

	// Open yinwei at t=3600: [0, 3600] must settle at baseRate, not retroactively boosted.
	_, err := save.HeroApply(HeroAction{Type: "open_meridian", Item: MeridianYinwei}, 3600, "d1", 0)
	require.NoError(t, err)
	assert.InDelta(t, baseRate, h.Exp, 1e-6, "prior hour must settle before yinwei bonus applies")

	boostedRate := h.CultivateRate(s)
	assert.Greater(t, boostedRate, baseRate)
	// Base array=1 (6%), quiet=0 -> 1.06; adding yinwei lv1 (+10%) -> 1.16.
	assert.InDelta(t, float64(heroExpPerHour*(1<<3))*1.16, boostedRate, 1e-6)

	// Reset yinwei at t=7200: [3600, 7200] settles at boostedRate, and rate reverts to baseRate afterwards.
	expAt3600 := h.Exp
	_, err = save.HeroApply(HeroAction{Type: "reset_meridians"}, 7200, "d1", 0)
	require.NoError(t, err)
	assert.InDelta(t, expAt3600+boostedRate, h.Exp, 1e-6, "second hour settles at boosted rate before reset")
	assert.InDelta(t, baseRate, h.CultivateRate(s), 1e-6)

	// Max all 8 meridians and confirm JourneySetup mods stay valid and include MeridianMods.
	for i := range MeridianSpecs {
		for range MaxMeridianLevel {
			_, err = save.HeroApply(HeroAction{Type: "open_meridian", Item: MeridianSpecs[i].Id}, 7200, "d1", 0)
			require.NoError(t, err)
		}
	}
	assert.Equal(t, 24, h.MeridianTotalLevels())

	setup := h.JourneySetup(NodeCombat, []string{"slime"}, 100, 100, 0)
	_, err = doufa.New(1, setup)
	require.NoError(t, err, "JourneySetup with maxed meridians must pass doufa.Setup.valid()")
	assert.GreaterOrEqual(t, setup.Mods.Vigor, 96)
	assert.GreaterOrEqual(t, setup.Mods.Damage, 45)
	assert.GreaterOrEqual(t, setup.Mods.Ward, 2)
	assert.GreaterOrEqual(t, setup.Mods.Pierce, 1)

	// HeroView and StatSheet expose MeridianSummary accurately.
	view := h.View(s, 7200, "d1")
	assert.Equal(t, 24, view.MeridianSummary.TotalLevels)
	assert.Equal(t, 24, view.MeridianSummary.MaxLevels)
	assert.Equal(t, 30, view.MeridianSummary.CultivatePct)
	assert.Equal(t, 45, view.MeridianSummary.BeastPct)
	assert.Equal(t, 12, view.MeridianSummary.ForgeLuckPct)
	require.NotNil(t, view.Sheet.Meridian)
	assert.Equal(t, view.MeridianSummary, *view.Sheet.Meridian)
	assert.Contains(t, view.Sheet.Rate, StatPart{Key: "meridian", N: 30})
}

func TestMeridianBeastPowerAndForgeLuckAndSaveRoundTrip(t *testing.T) {
	save := newHeroSave(t, dungeon.ClassWarrior)
	h, s := save.Hero, save.Sect
	h.Realm = 3
	h.Essence = 5000
	s.Res.Stone = 50000

	// Beast power bonus: base=20 -> 20 / 23 / 26 / 29, clamped at 200; verify ActiveBeastSetup picks it up.
	h.Beasts = []*Beast{{Id: 1, Kind: BeastTiger, Aptitude: 3, Level: 10, Stage: 1, Bond: 20}}
	h.BeastOut = 1
	baseBeastPower := h.Beasts[0].Power()
	require.NotNil(t, h.ActiveBeastSetup())
	assert.Equal(t, baseBeastPower, h.ActiveBeastSetup().Power)

	assert.Equal(t, 20, h.MeridianBeastPower(20))
	for lv, want := range []int{23, 26, 29} {
		_, err := save.HeroApply(HeroAction{Type: "open_meridian", Item: MeridianYangwei}, 0, "d1", 0)
		require.NoError(t, err)
		assert.Equal(t, want, h.MeridianBeastPower(20), "yangwei lv %d", lv+1)
		assert.Equal(t, 200, h.MeridianBeastPower(math.MaxInt))
	}
	assert.Equal(t, h.MeridianBeastPower(baseBeastPower), h.ActiveBeastSetup().Power, "ActiveBeastSetup applies yangwei bonus")
	assert.Equal(t, 200, h.MeridianBeastPower(180), "clamped to doufa BeastSetup max 200")

	// Forge luck bonus shifts quality odds upward while preserving total == 100.
	baseOdds := ForgeQualityOdds(5, "")
	assert.Equal(t, baseOdds, h.ApplyMeridianForgeLuck(baseOdds))
	for range MaxMeridianLevel {
		_, err := save.HeroApply(HeroAction{Type: "open_meridian", Item: MeridianYinwei}, 0, "d1", 0)
		require.NoError(t, err)
	}
	boosted := h.ApplyMeridianForgeLuck(baseOdds)
	sum := 0
	baseScore, boostedScore := 0, 0
	for q, pct := range boosted {
		assert.GreaterOrEqual(t, pct, 0)
		sum += pct
		baseScore += q * baseOdds[q]
		boostedScore += q * pct
	}
	assert.Equal(t, 100, sum)
	assert.Greater(t, boostedScore, baseScore, "yinwei must strictly improve expected forge quality")

	// Save encode/decode round-trip preserves Meridians cleanly.
	raw, err := save.Encode()
	require.NoError(t, err)
	reloaded, err := ParseSave(raw)
	require.NoError(t, err)
	assert.Equal(t, 3, reloaded.Hero.MeridianLevel(MeridianYangwei))
	assert.Equal(t, 3, reloaded.Hero.MeridianLevel(MeridianYinwei))
	assert.Equal(t, 6, reloaded.Hero.MeridianTotalLevels())

	// 实际开战叠加经脉和灵兽自身加成，不能在钳位前回绕。
	reloaded.Hero.Beasts[0].Level = math.MaxInt / 8
	setup := reloaded.Hero.JourneySetup(NodeCombat, []string{"slime"}, 100, 100, 0)
	require.NotNil(t, setup.Beast)
	assert.Equal(t, 200, setup.Beast.Power)
	assert.True(t, setup.Valid())
}

func TestMeridianResetRequiresFullRefundCapacity(t *testing.T) {
	for _, pill := range []bool{false, true} {
		save := newHeroSave(t, dungeon.ClassWarrior)
		h, s := save.Hero, save.Sect
		h.Meridians[MeridianRen] = 2
		h.Essence = math.MaxInt - 49
		s.Res.Stone, s.Pills[PillMarrow] = 100, 1
		action := HeroAction{Type: "reset_meridians", UsePill: pill}
		_, err := save.HeroApply(action, 0, "d1", 0)
		require.ErrorIs(t, err, ErrItemLimit)
		assert.Equal(t, 100, s.Res.Stone)
		assert.Equal(t, 1, s.Pills[PillMarrow])
		assert.Equal(t, 2, h.MeridianLevel(MeridianRen))
		assert.Equal(t, math.MaxInt-49, h.Essence)
		h.Essence--
		evs := heroAct(t, save, action)
		assert.Equal(t, math.MaxInt, h.Essence)
		assert.Contains(t, evs, Ev{K: "meridian_reset", N: 50})
	}
}
