package wendao

import (
	"math"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/pkg/doufa"
	"github.com/QuantumNous/new-api/pkg/dungeon"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestSparkLegacyDailyLimitAndSequence(t *testing.T) {
	sv := newHeroSave(t, dungeon.ClassWarrior)
	raw, err := sv.Encode()
	require.NoError(t, err)
	require.Contains(t, raw, `"schema":23`)
	require.NotContains(t, raw, `"spark"`)
	sv, err = ParseSave(raw)
	require.NoError(t, err)
	assert.Nil(t, sv.Hero.View(sv.Sect, 0, "d1").Spark)
	assert.Nil(t, sv.Hero.Spark)

	shake := HeroAction{Type: "shake_spirit_tree"}
	heroAct(t, sv, shake)
	require.NotNil(t, sv.Hero.Spark)
	first := sv.Hero.View(sv.Sect, 0, "d1").Spark
	require.NotNil(t, first)
	assert.EqualValues(t, 1800, first.ExpiresAt)
	assert.Equal(t, 5, first.Remaining)
	assert.Equal(t, 6, first.Limit)
	heroAct(t, sv, shake)
	assert.Equal(t, first, sv.Hero.View(sv.Sect, 0, "d1").Spark, "有卡时不替换或延长")
	raw, err = sv.Encode()
	require.NoError(t, err)
	sv, err = ParseSave(raw)
	require.NoError(t, err)
	assert.Equal(t, first, sv.Hero.View(sv.Sect, 0, "d1").Spark)
	h := sv.Hero
	seen := map[string]bool{}
	kinds := map[string]bool{}
	for i := 1; i <= 6; i++ {
		if i > 1 {
			heroAct(t, sv, shake)
			assert.Nil(t, h.Spark.Pending)
			heroAct(t, sv, shake)
		}
		p := h.Spark.Pending
		require.NotNil(t, p)
		require.NotEmpty(t, p.Id)
		assert.False(t, seen[p.Id])
		seen[p.Id], kinds[p.Kind] = true, true
		assert.Equal(t, i, h.Spark.UsedToday)
		heroAct(t, sv, HeroAction{Type: "claim_spark", SparkId: p.Id, Choice: new(int)})
		assert.Nil(t, h.Spark.Pending)
	}
	assert.Equal(t, map[string]bool{"array": true, "immortal": true, "spring": true, "coffer": true}, kinds)
	// 旧日结算后回到当前日也不能重新领六次。
	h.RollDaily("d0")
	h.RollDaily("d1")
	// 满额后即便继续成功修行也不能出第七张。
	for _, room := range []string{RoomQuiet, RoomSpring} {
		heroAct(t, sv, HeroAction{Type: "build_room", Item: room})
	}
	assert.Nil(t, h.Spark.Pending)
	assert.Equal(t, 6, h.Spark.UsedToday)
	_, err = sv.HeroApply(shake, 86400, "d2", 0)
	require.NoError(t, err)
	require.NotNil(t, h.Spark.Pending)
	assert.False(t, seen[h.Spark.Pending.Id])
	assert.Equal(t, 1, h.Spark.UsedToday)
	assert.EqualValues(t, 7, h.Spark.Seq)
}

func TestSparkOnlySuccessfulCultivationAndVictories(t *testing.T) {
	sv := newHeroSave(t, dungeon.ClassRanger)
	heroAct(t, sv, HeroAction{Type: "sync"})
	_, err := sv.HeroApply(HeroAction{Type: "collect"}, 0, "d1", 0)
	require.ErrorIs(t, err, ErrAction)
	heroAct(t, sv, HeroAction{Type: "visit", Node: "c1_oath"})
	fight := HeroAction{Type: "fight", Node: "c1_backhill"}
	heroAct(t, sv, fight)
	_, err = sv.FinishHeroFight(&doufa.Fight{Over: true}, 0)
	require.NoError(t, err)
	heroAct(t, sv, fight)
	assert.Nil(t, sv.Hero.Spark)
	winHeroBattle(t, sv, 0)
	require.NotNil(t, sv.Hero.Spark)
	assert.NotNil(t, sv.Hero.Spark.Pending)

	for _, a := range []HeroAction{
		{Type: "forge_gear", Item: EquipWeaponCharm}, {Type: "enhance_gear", Index: 1},
		{Type: "room", Item: RoomQuiet}, {Type: "build_room", Item: RoomQuiet}, {Type: "open_meridian", Item: MeridianRen},
		{Type: "collect"}, {Type: "collect_all"}, {Type: "claim_all_elixirs"},
	} {
		t.Run(a.Type, func(t *testing.T) {
			save := newBrewSave(t, 1)
			h := save.Hero
			h.Cave[RoomForge], h.Essence = 1, 500
			h.NextGear, h.GearBag = 1, []*Gear{{Id: 1, Slot: EquipWeaponCharm}}
			h.Furnaces = []*Brew{{Recipe: ElixirTemper, Fire: FireSteady, End: 100}}
			brewAct(t, save, a, 100)
			require.NotNil(t, h.Spark)
			require.NotNil(t, h.Spark.Pending)
			assert.Equal(t, h.Realm, h.Spark.Pending.Realm)
		})
	}
}

func TestSparkClaimRewardsAndRiftIsolation(t *testing.T) {
	for _, tc := range []struct {
		name    string
		choice  int
		seed    uint64
		res     Cost
		essence int
		exp     float64
	}{
		{"resources", 0, 0, Cost{Stone: 120, Herb: 60, Ore: 40}, 0, 0},
		{"growth", 1, 0, Cost{}, 9, 100},
		{"critical at roll 69", 2, 182, Cost{Stone: 240}, 18, 0},
		{"guarantee at roll 70", 2, 18, Cost{Stone: 60}, 0, 0},
	} {
		t.Run(tc.name, func(t *testing.T) {
			sv := newHeroSave(t, dungeon.ClassMage)
			sv.Rift.Crystals, sv.Rift.Runs = 88, 6
			sv.Rift.Items["saved"] = 2
			sv.AbyssLoot = LootDay{Day: "d1", Runs: 2}
			rift, err := common.Marshal(sv.Rift)
			require.NoError(t, err)
			h, s := sv.Hero, sv.Sect
			h.Realm = 2
			heroAct(t, sv, HeroAction{Type: "shake_spirit_tree"})
			p := h.Spark.Pending
			h.Realm = 3 // 突破后按点亮时的境界计。
			s.Rng.S = tc.seed
			s.Res, h.Essence = Cost{}, 0
			a := HeroAction{Type: "claim_spark", SparkId: p.Id, Choice: &tc.choice}
			evs := heroAct(t, sv, a)
			assert.Equal(t, []Ev{{K: "hero_spark", S: p.Kind, N: tc.choice, Stone: tc.res.Stone, Herb: tc.res.Herb, Ore: tc.res.Ore, Essence: tc.essence, Exp: tc.exp}}, evs)
			assert.Equal(t, tc.res, s.Res)
			assert.Equal(t, tc.essence, h.Essence)
			assert.Equal(t, tc.exp, h.Exp)
			assert.Nil(t, h.Spark.Pending)
			_, err = sv.HeroApply(a, 0, "d1", 0)
			require.ErrorIs(t, err, ErrStaleState)
			after, err := common.Marshal(sv.Rift)
			require.NoError(t, err)
			assert.Equal(t, rift, after)
			assert.Equal(t, LootDay{Day: "d1", Runs: 2}, sv.AbyssLoot)
		})
	}
}

func TestSparkStaleAndInvalidClaimsHaveNoSideEffects(t *testing.T) {
	sv := newHeroSave(t, dungeon.ClassMage)
	heroAct(t, sv, HeroAction{Type: "shake_spirit_tree"})
	h := sv.Hero
	p := h.Spark.Pending
	before, err := sv.Encode()
	require.NoError(t, err)
	assert.Nil(t, h.View(sv.Sect, p.ExpiresAt, "d2").Spark)
	low, high, gamble := -1, 3, 2
	for _, tc := range []struct {
		id     string
		choice *int
		now    int64
		want   error
	}{
		{"", &gamble, 10, ErrStaleState}, {"other", &gamble, 10, ErrStaleState},
		{p.Id, &gamble, p.ExpiresAt, ErrStaleState}, {p.Id, nil, 10, ErrAction},
		{p.Id, &low, 10, ErrAction}, {p.Id, &high, 10, ErrAction},
	} {
		evs, err := sv.HeroApply(HeroAction{Type: "claim_spark", SparkId: tc.id, Choice: tc.choice}, tc.now, "d2", 0)
		require.ErrorIs(t, err, tc.want)
		assert.Empty(t, evs)
		after, err := sv.Encode()
		require.NoError(t, err)
		assert.Equal(t, before, after)
	}
	_, err = sv.HeroApply(HeroAction{Type: "shake_spirit_tree"}, p.ExpiresAt, "d2", 0)
	require.NoError(t, err)
	require.NotNil(t, h.Spark.Pending)
	assert.NotEqual(t, p.Id, h.Spark.Pending.Id)
}

func TestSparkAcrossMidnightAndExpCap(t *testing.T) {
	sv := newHeroSave(t, dungeon.ClassMage)
	h := sv.Hero
	heroAct(t, sv, HeroAction{Type: "shake_spirit_tree"})
	h.Spark.UsedToday = 6 // 昨天最后一张跨日待领。
	h.Layer, h.Last = MaxLayer, 100
	h.Exp = ExpNeed(h.Realm, h.Layer) - 1.5
	p := h.Spark.Pending
	require.NotNil(t, p)
	view := h.View(sv.Sect, 100, "d2").Spark
	require.NotNil(t, view)
	assert.Equal(t, 5, view.Remaining)
	assert.Equal(t, 6, h.Spark.UsedToday, "跨日预览不改存档")
	_, err := sv.HeroApply(HeroAction{Type: "sync"}, 100, "d2", 0)
	require.NoError(t, err)
	assert.Equal(t, view, h.View(sv.Sect, 100, "d2").Spark)
	choice := 1
	evs, err := sv.HeroApply(HeroAction{Type: "claim_spark", SparkId: p.Id, Choice: &choice}, 100, "d2", 0)
	require.NoError(t, err)
	assert.True(t, h.Bottleneck())
	assert.Equal(t, 1.5, evs[len(evs)-1].Exp)
	assert.Equal(t, 1, h.Spark.UsedToday)
	assert.Equal(t, "d2", h.Spark.Day)
}

func TestWorldSparkActualRewardsAndExhaustedSequence(t *testing.T) {
	s := NewSect(1, 0)
	s.Res.Stone = math.MaxInt
	h := &Hero{Layer: 1, Essence: math.MaxInt, Spark: &SparkState{Pending: &PendingSpark{Id: "1"}}}
	evs := h.claimSpark(s, 0)
	assert.Zero(t, evs[len(evs)-1].Stone)
	assert.Equal(t, math.MaxInt, s.Res.Stone)
	h.Spark.Pending = &PendingSpark{Id: "2"}
	evs = h.claimSpark(s, 1)
	assert.Zero(t, evs[len(evs)-1].Essence)
	assert.Equal(t, math.MaxInt, h.Essence)
	h.Spark = &SparkState{Seq: math.MaxUint64}
	h.advanceSpark(100)
	assert.Nil(t, h.Spark.Pending)
}
