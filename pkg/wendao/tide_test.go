package wendao

import (
	"math"
	"testing"

	"github.com/QuantumNous/new-api/pkg/dungeon"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// 六重天地灵潮按日历日期严格确定性轮转；空字符串或非日期字符串不触发灵潮加成。
func TestTideOfDayCyclesSixPhenomena(t *testing.T) {
	days := []struct {
		day  string
		want string
	}{
		{"2024-01-01", TideStarSurge},
		{"2024-01-02", TideAlchemyFlame},
		{"2024-01-03", TideJadeRain},
		{"2024-01-04", TideIronVein},
		{"2024-01-05", TideSwordWind},
		{"2024-01-06", TideBeastHarmony},
		{"2024-01-07", TideStarSurge},
	}
	for _, tc := range days {
		spec := TideOfDay(tc.day)
		assert.Equal(t, tc.want, spec.Key, "day=%s", tc.day)
	}
	assert.Empty(t, TideOfDay("").Key)
	assert.Empty(t, TideOfDay("d1").Key)
	assert.Empty(t, TideOfDay("not-a-date").Key)
	assert.Len(t, TideRulesOf().Cycle, 6)
}

func TestWorldEncounterOfDayCoversAllSixTides(t *testing.T) {
	h, err := NewHero(dungeon.ClassWarrior, 0)
	require.NoError(t, err)
	h.Realm = 2

	cases := []struct {
		day        string
		wantTide   string
		wantEncKey string
		wantA      string
		wantB      string
	}{
		{"2024-01-01", TideStarSurge, "stargaze_terrace", "absorb", "inscribe"},
		{"2024-01-02", TideAlchemyFlame, "wandering_alchemist", "trade_herb", "learn_fire"},
		{"2024-01-03", TideJadeRain, "spirit_rain_sprout", "gather_dew", "bless_soil"},
		{"2024-01-04", TideIronVein, "ancient_sword_tomb", "salvage_ore", "offer_respect"},
		{"2024-01-05", TideSwordWind, "plank_road_escort", "escort", "spar_bandit"},
		{"2024-01-06", TideBeastHarmony, "spirit_cub_feeding", "feed_beast", "share_stone"},
	}
	for _, tc := range cases {
		enc := WorldEncounterOfDay(tc.day, h)
		require.NotNil(t, enc, "day=%s", tc.day)
		assert.Equal(t, tc.wantTide, enc.Tide)
		assert.Equal(t, tc.wantEncKey, enc.Key)
		require.Len(t, enc.Choices, 2)
		assert.Equal(t, "a", enc.Choices[0].Option)
		assert.Equal(t, tc.wantA, enc.Choices[0].Key)
		assert.Equal(t, "b", enc.Choices[1].Option)
		assert.Equal(t, tc.wantB, enc.Choices[1].Key)
	}
	assert.Nil(t, WorldEncounterOfDay("", h))
	assert.Nil(t, WorldEncounterOfDay("d1", h))
}

// 验证六重天地灵潮分别对自然闭关/打坐、洞府炼丹、宗门灵田、法器锻造熔炼、外出游历与灵兽喂养的准确加成。
func TestTideSystemHooksApplyOnlyOnMatchingDay(t *testing.T) {
	const (
		dayStar    = "2024-01-01"
		dayAlchemy = "2024-01-02"
		dayRain    = "2024-01-03"
		dayIron    = "2024-01-04"
		daySword   = "2024-01-05"
		dayBeast   = "2024-01-06"
	)

	s := NewSect(11, 0)
	h, err := NewHero(dungeon.ClassWarrior, 0)
	require.NoError(t, err)
	save := &Save{Sect: s, Hero: h}

	// 1. star_surge: 自然闭关与灵脉打坐 +15%
	baseIdle := h.IdleRateAt(s, "")
	assert.InDelta(t, baseIdle*1.15, h.IdleRateAt(s, dayStar), 1e-9)
	assert.InDelta(t, baseIdle, h.IdleRateAt(s, dayAlchemy), 1e-9)
	require.NoError(t, save.StartMeditation(0, 0))
	medBase := h.IdleRateAt(s, "")
	assert.InDelta(t, medBase*1.15, h.IdleRateAt(s, dayStar), 1e-9)
	require.NoError(t, save.LeaveMeditation(h.Meditation.Token, 0))

	// 2. alchemy_flame: 洞府炼丹品质 +12
	h.Cave[RoomFurnace] = 3
	brew := &Brew{Recipe: ElixirTemper, Fire: FireSteady, Start: 0, End: 3600}
	baseQuality := h.QualityScoreWithSect(s, brew, 0)
	assert.Equal(t, baseQuality+TideAlchemyFlameBonus, h.QualityScoreWithTide(s, brew, 0, dayAlchemy))
	assert.Equal(t, baseQuality, h.QualityScoreWithTide(s, brew, 0, dayStar))

	// 3. jade_rain: 宗门灵田收成 +15%
	spec, ok := CropOf("qingcao")
	require.True(t, ok)
	baseYield := s.cropYieldAtDay(spec, 0, "", 0)
	rainYield := s.cropYieldAtDay(spec, 0, dayRain, 0)
	assert.Equal(t, 60, baseYield.Herb)
	assert.Equal(t, 69, rainYield.Herb)
	assert.Equal(t, baseYield, s.cropYieldAtDay(spec, 0, dayStar, 0))

	// 4. iron_vein: 锻器花费 -15%，熔炼器魂 +20%
	baseForge := ForgeGearCost(0)
	ironForge := ForgeGearCostAt(0, dayIron)
	assert.Equal(t, Cost{Stone: 102, Ore: 51}, ironForge)
	assert.Equal(t, baseForge, ForgeGearCostAt(0, dayStar))

	gear := &Gear{Id: 1, Slot: EquipWeaponCharm, Quality: 2, Realm: 0}
	baseEss, baseRefund := DismantleYield(gear)
	ironEss, ironRefund := DismantleYieldAt(gear, dayIron)
	assert.Equal(t, 35, baseEss)
	assert.Equal(t, 42, ironEss)
	assert.Equal(t, baseRefund, ironRefund)

	// 5. sword_wind: 游历收益 +15%
	baseTravel := h.TravelRateAt(s, 0, "")
	swordTravel := h.TravelRateAt(s, 0, daySword)
	assert.InDelta(t, baseTravel.Exp*1.15, swordTravel.Exp, 1e-9)
	assert.Equal(t, baseTravel.Res.scale(1.15), swordTravel.Res)
	assert.Equal(t, baseTravel, h.TravelRateAt(s, 0, dayStar))

	// 6. beast_harmony: 灵兽喂养经验 +25%
	assert.Equal(t, 75, BeastFeedExpAt(60, dayBeast))
	assert.Equal(t, 500, BeastFeedExpAt(400, dayBeast))
	assert.Equal(t, 60, BeastFeedExpAt(60, dayStar))
	assert.Equal(t, 60, BeastFeedExpAt(60, ""))
}

func TestResolveTideEncounterViaHeroApply(t *testing.T) {
	const (
		dayStar    = "2024-01-01"
		dayAlchemy = "2024-01-02"
		dayRain    = "2024-01-03"
		dayIron    = "2024-01-04"
		daySword   = "2024-01-05"
		dayBeast   = "2024-01-06"
	)

	s := NewSect(17, 0)
	h, err := NewHero(dungeon.ClassWarrior, 0)
	require.NoError(t, err)
	save := &Save{Sect: s, Hero: h}

	// 非法选项与非法日期均拒绝
	_, err = save.HeroApply(HeroAction{Type: "resolve_tide_encounter", Option: "c"}, 10, dayStar, 0)
	assert.ErrorIs(t, err, ErrAction)
	_, err = save.HeroApply(HeroAction{Type: "resolve_tide_encounter", Option: "a"}, 10, "d1", 0)
	assert.ErrorIs(t, err, ErrUnavailable)

	// 视图在未结缘前 Done=false
	viewBefore := h.View(s, 10, dayStar)
	require.NotNil(t, viewBefore.Tide)
	assert.Equal(t, TideStarSurge, viewBefore.Tide.Tide.Key)
	assert.False(t, viewBefore.Tide.Done)
	assert.Equal(t, 0, viewBefore.Tide.Count)

	// Day 1 (star_surge) 选 a：修为 +80，器魂 +12
	evs, err := save.HeroApply(HeroAction{Type: "resolve_tide_encounter", Option: "a", Day: dayStar, EncounterKey: "stargaze_terrace"}, 10, dayStar, 0)
	require.NoError(t, err)
	require.NotEmpty(t, evs)
	assert.Equal(t, Ev{K: "tide_encounter", S: TideStarSurge}, evs[0])
	assert.Equal(t, dayStar, h.TideDay)
	assert.True(t, h.TideDone)
	assert.Equal(t, 1, h.TideCount)
	assert.Equal(t, 12, h.Essence)
	assert.True(t, h.View(s, 10, dayStar).Tide.Done)

	// 同一天重复结缘拒绝
	_, err = save.HeroApply(HeroAction{Type: "resolve_tide_encounter", Option: "b", Day: dayStar, EncounterKey: "stargaze_terrace"}, 20, dayStar, 0)
	assert.ErrorIs(t, err, ErrUnavailable)

	// Day 2 (alchemy_flame) 选 a 灵草不足时不标记完成
	s.Res.Herb = 10
	_, err = save.HeroApply(HeroAction{Type: "resolve_tide_encounter", Option: "a", Day: dayAlchemy, EncounterKey: "wandering_alchemist"}, 30, dayAlchemy, 0)
	assert.ErrorIs(t, err, ErrCost)
	assert.Equal(t, dayStar, h.TideDay)
	assert.Equal(t, 1, h.TideCount)

	// 补足灵草后选 a：扣 40 灵草，得 1 聚气丹 + 80 灵石
	s.Res.Herb = 100
	stoneBefore := s.Res.Stone
	qiBefore := s.Pills[PillQi]
	evs, err = save.HeroApply(HeroAction{Type: "resolve_tide_encounter", Option: "a", Day: dayAlchemy, EncounterKey: "wandering_alchemist"}, 40, dayAlchemy, 0)
	require.NoError(t, err)
	assert.Equal(t, Ev{K: "tide_encounter", S: TideAlchemyFlame}, evs[0])
	assert.Equal(t, 60, s.Res.Herb)
	assert.Equal(t, stoneBefore+80, s.Res.Stone)
	assert.Equal(t, qiBefore+1, s.Pills[PillQi])
	assert.Equal(t, 2, h.TideCount)

	// Day 3 (jade_rain) 选 b：灵石 +85，灵草 +35，朱果 +1
	stoneBefore, herbBefore, fruitBefore := s.Res.Stone, s.Res.Herb, s.Rare[RareFruit]
	_, err = save.HeroApply(HeroAction{Type: "resolve_tide_encounter", Option: "b", Day: dayRain, EncounterKey: "spirit_rain_sprout"}, 50, dayRain, 0)
	require.NoError(t, err)
	assert.Equal(t, stoneBefore+85, s.Res.Stone)
	assert.Equal(t, herbBefore+35, s.Res.Herb)
	assert.Equal(t, fruitBefore+1, s.Rare[RareFruit])
	assert.Equal(t, 3, h.TideCount)

	// Day 4 (iron_vein) 选 a：玄铁 +55，器魂 +12
	oreBefore, essBefore := s.Res.Ore, h.Essence
	_, err = save.HeroApply(HeroAction{Type: "resolve_tide_encounter", Option: "a", Day: dayIron, EncounterKey: "ancient_sword_tomb"}, 60, dayIron, 0)
	require.NoError(t, err)
	assert.Equal(t, oreBefore+55, s.Res.Ore)
	assert.Equal(t, essBefore+12, h.Essence)
	assert.Equal(t, 4, h.TideCount)

	// Day 5 (sword_wind) 选 b：器魂 +14，玄铁 +50
	oreBefore, essBefore = s.Res.Ore, h.Essence
	_, err = save.HeroApply(HeroAction{Type: "resolve_tide_encounter", Option: "b", Day: daySword, EncounterKey: "plank_road_escort"}, 70, daySword, 0)
	require.NoError(t, err)
	assert.Equal(t, oreBefore+50, s.Res.Ore)
	assert.Equal(t, essBefore+14, h.Essence)
	assert.Equal(t, 5, h.TideCount)

	// Day 6 (beast_harmony) 选 a：灵草 +65，声望 +3，出战灵兽亲密 +3
	h.Beasts = []*Beast{{Id: 1, Kind: BeastTiger, Aptitude: 3, Level: 1, Bond: 10}}
	h.BeastOut = 1
	herbBefore, repBefore := s.Res.Herb, s.Res.Rep
	_, err = save.HeroApply(HeroAction{Type: "resolve_tide_encounter", Option: "a", Day: dayBeast, EncounterKey: "spirit_cub_feeding"}, 80, dayBeast, 0)
	require.NoError(t, err)
	assert.Equal(t, herbBefore+65, s.Res.Herb)
	assert.Equal(t, repBefore+3, s.Res.Rep)
	assert.Equal(t, 13, h.Beasts[0].Bond)
	assert.Equal(t, 6, h.TideCount)
}

func TestTideHooksEndToEndThroughHeroApply(t *testing.T) {
	const (
		dayIron  = "2024-01-04"
		dayBeast = "2024-01-06"
	)

	s := NewSect(23, 0)
	s.Res = Cost{Stone: 5000, Herb: 5000, Ore: 5000}
	h, err := NewHero(dungeon.ClassWarrior, 0)
	require.NoError(t, err)
	h.Cave[RoomForge] = 3
	h.Cave[RoomDen] = 3
	h.Beasts = []*Beast{{Id: 1, Kind: BeastDeer, Aptitude: 3, Level: 1}}
	save := &Save{Sect: s, Hero: h}

	// iron_vein 日锻造法器享受 -15% 灵石/玄铁折扣，熔炼享 +20% 器魂
	stoneBefore, oreBefore := s.Res.Stone, s.Res.Ore
	_, err = save.HeroApply(HeroAction{Type: "forge_gear", Item: EquipWeaponCharm}, 0, dayIron, 0)
	require.NoError(t, err)
	wantCost := ForgeGearCostAt(0, dayIron)
	assert.Equal(t, stoneBefore-wantCost.Stone, s.Res.Stone)
	assert.Equal(t, oreBefore-wantCost.Ore, s.Res.Ore)
	require.Len(t, h.GearBag, 1)

	g := h.GearBag[0]
	wantEss, _ := DismantleYieldAt(g, dayIron)
	_, err = save.HeroApply(HeroAction{Type: "dismantle_gear", Index: g.Id}, 0, dayIron, 0)
	require.NoError(t, err)
	assert.Equal(t, wantEss, h.Essence)

	// beast_harmony 日喂养灵兽获得 +25% 经验(60 -> 75)
	evs, err := save.HeroApply(HeroAction{Type: "feed", Beast: 1, Item: "herb"}, 0, dayBeast, 0)
	require.NoError(t, err)
	var fedExp int
	for _, ev := range evs {
		if ev.K == "hero_beast_fed" {
			fedExp = ev.N
		}
	}
	assert.Equal(t, 75, fedExp)
}

func TestTideChoiceRequiresDisplayedEncounter(t *testing.T) {
	const today = "2024-01-02"
	for _, tc := range []struct{ name, day, key string }{
		{"old page without target", "", ""},
		{"yesterday", "2024-01-01", "stargaze_terrace"},
		{"same encounter last cycle", "2023-12-27", "wandering_alchemist"},
		{"wrong encounter", today, "stargaze_terrace"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			sv := newHeroSave(t, dungeon.ClassWarrior)
			sv.Sect.Res.Herb = 40
			action := HeroAction{Type: "resolve_tide_encounter", Option: "a", Day: tc.day, EncounterKey: tc.key}
			events, err := sv.HeroApply(action, 0, today, 0)
			require.ErrorIs(t, err, ErrTideChanged)
			assert.Empty(t, events)
			assert.Equal(t, 40, sv.Sect.Res.Herb)
			assert.Zero(t, sv.Sect.Pills[PillQi])
			assert.Empty(t, sv.Hero.TideDay)
			assert.False(t, sv.Hero.TideDone)
			assert.Zero(t, sv.Hero.TideCount)
		})
	}
}

func TestTideCannotRollBackDay(t *testing.T) {
	sv := newHeroSave(t, dungeon.ClassWarrior)
	const today = "2024-01-02"
	current := HeroAction{Type: "resolve_tide_encounter", Option: "b", Day: today, EncounterKey: "wandering_alchemist"}
	_, err := sv.HeroApply(current, 0, today, 0)
	require.NoError(t, err)
	sv.Hero.DayRepeats, sv.Hero.Salvaged = 2, 3
	old := HeroAction{Type: current.Type, Option: "a", Day: "2024-01-01", EncounterKey: "stargaze_terrace"}
	_, err = sv.HeroApply(old, 0, old.Day, 0)
	require.Error(t, err)
	_, err = sv.HeroApply(current, 0, today, 0)
	require.ErrorIs(t, err, ErrUnavailable)
	assert.Equal(t, today, sv.Hero.TideDay)
	assert.Equal(t, 1, sv.Hero.TideCount)
	assert.Equal(t, 14, sv.Hero.Essence)
	assert.Equal(t, 2, sv.Hero.DayRepeats)
	assert.Equal(t, 3, sv.Hero.Salvaged)
}

func TestWorldTideFullRewardDoesNotTakeCost(t *testing.T) {
	h := &Hero{Layer: 1}
	s := NewSect(1, 0)
	s.Pills[PillQi] = math.MaxInt
	day := "2024-01-02"
	enc := WorldEncounterOfDay(day, h)
	a := HeroAction{Option: "a", EncounterKey: enc.Key, Day: day}
	before := s.Res
	_, err := h.resolveTideEncounter(s, a, day)
	assert.Error(t, err)
	assert.Equal(t, before, s.Res)
	assert.False(t, h.TideDone)
	assert.Equal(t, math.MaxInt, s.Pills[PillQi])
	h.TideCount = math.MaxInt
	s.Pills[PillQi] = 0
	_, err = h.resolveTideEncounter(s, a, "2024-01-02")
	require.NoError(t, err)
	assert.Equal(t, math.MaxInt, h.TideCount)
}

func TestTideReportsActualCultivationAndRejectsInvalidExperience(t *testing.T) {
	const day = "2024-01-01"
	s := NewSect(1, 100)
	h := &Hero{Layer: MaxLayer, Exp: math.NaN()}
	a := HeroAction{Option: "a", Day: day, EncounterKey: "stargaze_terrace"}
	_, err := h.resolveTideEncounter(s, a, day)
	require.Error(t, err)
	assert.False(t, h.TideDone)
	assert.Zero(t, h.Essence)
	h.Exp = ExpNeed(h.Realm, h.Layer) - 2.5
	evs, err := h.resolveTideEncounter(s, a, day)
	require.NoError(t, err)
	assert.Equal(t, ExpNeed(h.Realm, h.Layer), h.Exp)
	assert.Contains(t, evs, Ev{K: "hero_exp", N: 2, Exp: 2.5})
	assert.Equal(t, 12, h.Essence)
}
