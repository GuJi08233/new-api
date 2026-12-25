package wendao

import (
	"testing"

	"github.com/QuantumNous/new-api/pkg/dungeon"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestRoadRulesAndPointsProgression(t *testing.T) {
	rules := RoadRulesOf()
	assert.Equal(t, RoadTiers, rules.MaxTiers)
	assert.Equal(t, RoadPointsStep, rules.PointsStep)
	assert.Equal(t, RoadMaxPoints, rules.MaxPoints)
	require.Len(t, rules.Tiers, 10)
	for i, tier := range rules.Tiers {
		assert.Equal(t, i, tier.Tier)
		assert.Equal(t, (i+1)*100, tier.Points)
	}
	assert.True(t, rules.Tiers[9].GearDrop)

	sv := newHeroSave(t, dungeon.ClassRanger)
	h := sv.Hero
	month := "2026-12"

	assert.Equal(t, 0, h.RoadTier(month))
	assert.Equal(t, 0, h.RoadBestTier())
	view := h.RoadView(month)
	assert.Equal(t, month, view.Month)
	assert.Equal(t, 0, view.Points)
	assert.Equal(t, 0, view.Claimable)
	require.Len(t, view.Tiers, 10)

	// Invalid/non-positive points are ignored.
	h.AddRoadPoints(month, 0)
	h.AddRoadPoints(month, -50)
	assert.Equal(t, 0, h.RoadTier(month))

	// Add points via full date string YYYY-MM-DD (normalizes to YYYY-MM).
	h.AddRoadPoints("2026-12-25", 250)
	assert.Equal(t, 2, h.RoadTier(month))
	assert.Equal(t, 2, h.RoadBestTier())
	view = h.RoadView("2026-12-25")
	assert.Equal(t, 250, view.Points)
	assert.Equal(t, 2, view.Tier)
	assert.Equal(t, 2, view.Claimable)
}

func TestSectRoadActivity(t *testing.T) {
	for _, tc := range []struct {
		name   string
		action string
		events []Ev
		want   bool
	}{
		{"claim", "daily_claim", []Ev{{K: "daily"}}, true},
		{"batch", "daily_claim_all", []Ev{{K: "daily"}, {K: "daily"}}, true},
		{"empty batch", "daily_claim_all", nil, false},
		{"chest", "daily_chest", []Ev{{K: "daily_chest"}, {K: "pill"}}, true},
		{"reroll", "daily_reroll", []Ev{{K: "daily"}}, false},
		{"start", "start_expedition", []Ev{{K: "expedition_start"}}, false},
		{"steady", "expedition_step", []Ev{{K: "expedition_step", S: "steady_rough"}}, true},
		{"extract", "expedition_step", []Ev{{K: "expedition", N: 2}}, true},
		{"bold fail", "expedition_step", []Ev{{K: "expedition_step", S: "bold_fail"}, {K: "expedition", N: 0}}, true},
		{"no progress", "expedition_step", []Ev{{K: "rare"}}, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			assert.Equal(t, tc.want, IsSectRoadActivity(tc.action, tc.events))
		})
	}
}

func TestRoadClaimSingleBatchMonthRolloverAndTier10Gear(t *testing.T) {
	sv := newHeroSave(t, dungeon.ClassWarrior)
	h, s := sv.Hero, sv.Sect
	now := int64(1700000100)
	day := "2026-12-25"

	// Invalid index rejected.
	_, err := sv.HeroApply(HeroAction{Type: "claim_road", Index: -2}, now, day, 0)
	assert.ErrorIs(t, err, ErrAction)
	_, err = sv.HeroApply(HeroAction{Type: "claim_road", Index: 10}, now, day, 0)
	assert.ErrorIs(t, err, ErrAction)

	// Nothing reached yet -> ErrUnavailable.
	_, err = sv.HeroApply(HeroAction{Type: "claim_road", Index: 0}, now, day, 0)
	assert.ErrorIs(t, err, ErrUnavailable)
	_, err = sv.HeroApply(HeroAction{Type: "claim_road", Index: -1}, now, day, 0)
	assert.ErrorIs(t, err, ErrUnavailable)

	// Earn 320 pts (tiers 0, 1, 2 unlocked).
	h.AddRoadPoints(day, 320)
	stoneBefore := s.Res.Stone
	herbBefore := s.Res.Herb

	// Claim tier 0 individually.
	evs, err := sv.HeroApply(HeroAction{Type: "claim_road", Index: 0}, now, day, 0)
	require.NoError(t, err)
	assert.True(t, hasEv(evs, "road_claim"))
	assert.Equal(t, stoneBefore+300, s.Res.Stone)
	assert.Equal(t, herbBefore+150, s.Res.Herb)

	// Idempotent: re-claiming tier 0 fails without double reward.
	_, err = sv.HeroApply(HeroAction{Type: "claim_road", Index: 0}, now+1, day, 0)
	assert.ErrorIs(t, err, ErrUnavailable)
	assert.Equal(t, stoneBefore+300, s.Res.Stone)

	// Batch claim remaining unlocked tiers (1 and 2) via Index: -1.
	qiBefore := s.Pills[PillQi]
	essBefore := h.Essence
	evs, err = sv.HeroApply(HeroAction{Type: "claim_road", Index: -1}, now+2, day, 0)
	require.NoError(t, err)
	var claimCount int
	for _, ev := range evs {
		if ev.K == "road_claim" {
			claimCount = ev.N
		}
	}
	assert.Equal(t, 2, claimCount)
	assert.Equal(t, essBefore+30, h.Essence)
	assert.Equal(t, qiBefore+2, s.Pills[PillQi])

	// Re-running batch claim with nothing left fails.
	_, err = sv.HeroApply(HeroAction{Type: "claim_road", Index: -1}, now+3, day, 0)
	assert.ErrorIs(t, err, ErrUnavailable)

	// Reach 1000 pts and claim all remaining tiers (3..9) including Tier 10 guaranteed 灵宝/仙器 gear drop!
	h.AddRoadPoints(day, 700)
	assert.Equal(t, 10, h.RoadTier("2026-12"))
	bagBefore := len(h.GearBag)
	marrowBefore := s.Pills[PillMarrow]
	lingzhiBefore := s.Rare[RareLingzhi]

	evs, err = sv.HeroApply(HeroAction{Type: "claim_road", Index: -1}, now+4, day, 0)
	require.NoError(t, err)
	assert.Equal(t, bagBefore+1, len(h.GearBag), "Tier 10 must drop a gear item")
	dropped := h.GearBag[len(h.GearBag)-1]
	assert.GreaterOrEqual(t, dropped.Quality, 3, "Tier 10 gear must be at least 灵宝 (3) or 仙器 (4)")
	assert.Equal(t, marrowBefore+2, s.Pills[PillMarrow])
	assert.Equal(t, lingzhiBefore+2, s.Rare[RareLingzhi])
	assert.True(t, hasEv(evs, "hero_gear_drop"))
	assert.Equal(t, 0, h.RoadView(day).Claimable)

	// Month rollover to 2027-01 cleanly resets monthly points & claimed bitmask while preserving BestTier = 10.
	nextDay := "2027-01-01"
	assert.Equal(t, 0, h.RoadTier(nextDay))
	assert.Equal(t, 10, h.RoadBestTier())
	nextView := h.RoadView(nextDay)
	assert.Equal(t, "2027-01", nextView.Month)
	assert.Equal(t, 0, nextView.Points)
	assert.Equal(t, 0, nextView.Claimed)
	assert.Equal(t, 10, nextView.BestTier)

	h.AddRoadPoints(nextDay, 120)
	assert.Equal(t, 1, h.RoadTier(nextDay))
	assert.Equal(t, 10, h.RoadBestTier())
	evs, err = sv.HeroApply(HeroAction{Type: "claim_road", Index: 0}, now+100, nextDay, 0)
	require.NoError(t, err)
	assert.True(t, hasEv(evs, "road_claim"))
}

func TestRoadAutomaticPointsFromGameplayHooks(t *testing.T) {
	sv := newHeroSave(t, dungeon.ClassMage)
	h, s := sv.Hero, sv.Sect
	now := int64(1700000100)
	day := "2026-12-25"
	s.Res = Cost{Stone: 50000, Herb: 20000, Ore: 20000, Rep: 5000}
	s.Rare[RareFruit] = 10
	h.Essence = 1000
	h.Realm = 2
	h.Cave[RoomForge] = 2
	h.Cave[RoomQuiet] = 2
	h.BasinAt = now - 3600

	// 1. Collect Spirit Basin (+15)
	_, err := sv.HeroApply(HeroAction{Type: "collect_basin"}, now, day, 0)
	require.NoError(t, err)
	assert.Equal(t, RoadPtsBasin, h.RoadView(day).Points)

	// 2. Forge gear (+20)
	_, err = sv.HeroApply(HeroAction{Type: "forge_gear", Item: EquipWeaponCharm}, now+1, day, 0)
	require.NoError(t, err)
	assert.Equal(t, RoadPtsBasin+RoadPtsCraft, h.RoadView(day).Points)
	gearID := h.GearBag[len(h.GearBag)-1].Id

	// 3. Enhance gear (+20)
	_, err = sv.HeroApply(HeroAction{Type: "enhance_gear", Index: gearID}, now+2, day, 0)
	require.NoError(t, err)
	assert.Equal(t, RoadPtsBasin+2*RoadPtsCraft, h.RoadView(day).Points)

	// 4. Enchant gear (+20)
	_, err = sv.HeroApply(HeroAction{Type: "enchant_gear", Index: gearID, Option: GearEnchants[0].Key}, now+3, day, 0)
	require.NoError(t, err)
	assert.Equal(t, RoadPtsBasin+3*RoadPtsCraft, h.RoadView(day).Points)

	// 5. Open Meridian (+20)
	_, err = sv.HeroApply(HeroAction{Type: "open_meridian", Item: MeridianRen}, now+4, day, 0)
	require.NoError(t, err)
	assert.Equal(t, RoadPtsBasin+4*RoadPtsCraft, h.RoadView(day).Points)

	// 6. Resolve daily Celestial Tide Encounter (+40)
	enc := WorldEncounterOfDay(day, h)
	require.NotNil(t, enc)
	_, err = sv.HeroApply(HeroAction{Type: "resolve_tide_encounter", Option: "a", Day: day, EncounterKey: enc.Key}, now+5, day, 0)
	require.NoError(t, err)
	assert.Equal(t, RoadPtsBasin+4*RoadPtsCraft+RoadPtsTide, h.RoadView(day).Points)

	// 7. Win a Journey battle (+30)
	_, err = sv.HeroApply(HeroAction{Type: "visit", Node: "c1_oath"}, now+6, day, 0)
	require.NoError(t, err)
	_, err = sv.HeroApply(HeroAction{Type: "fight", Node: "c1_backhill"}, now+7, day, 42)
	require.NoError(t, err)
	winHeroBattle(t, sv, 0)
	assert.Equal(t, RoadPtsBasin+4*RoadPtsCraft+RoadPtsTide+RoadPtsBattle, h.RoadView(day).Points)

	// HeroView exposes RoadView.
	hv := h.View(s, now+10, day)
	require.NotNil(t, hv.Road)
	assert.Equal(t, h.RoadView(day).Points, hv.Road.Points)
	assert.Equal(t, "2026-12", hv.Road.Month)
}
