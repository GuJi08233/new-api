package wendao

import (
	"maps"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestBeastPatrolMutualExclusionAndSlots(t *testing.T) {
	save := newDenSave(t, MaxRoomLevel)
	h := save.Hero
	h.Beasts = []*Beast{
		{Id: 1, Kind: BeastTiger, Aptitude: 3, Level: 10},
		{Id: 2, Kind: BeastDeer, Aptitude: 3, Level: 10},
		{Id: 3, Kind: BeastFox, Aptitude: 3, Hatch: 100},
	}
	h.NextBeast = 3
	start := HeroAction{Type: "start_beast_patrol", Beast: 1, Site: BeastPatrolMistValley}
	_, err := save.HeroApply(HeroAction{Type: start.Type, Beast: 3, Site: start.Site}, 0, "d1", 0)
	assert.ErrorIs(t, err, ErrUnavailable)
	beastAct(t, save, HeroAction{Type: "summon", Beast: 1}, 0, "d1")
	beastAct(t, save, HeroAction{Type: "save_build_preset", Index: 0}, 0, "d1")
	_, err = save.HeroApply(start, 0, "d1", 0)
	assert.ErrorIs(t, err, ErrUnavailable)
	beastAct(t, save, HeroAction{Type: "summon", Beast: 2}, 0, "d1")
	beastAct(t, save, start, 10, "d1")
	require.Len(t, h.BeastPatrols, 1)
	const end = 10 + 2*60*60
	assert.Equal(t, int64(end), h.BeastPatrols[0].EndAt)
	for _, action := range []HeroAction{
		start, {Type: "summon", Beast: 1}, {Type: "release", Beast: 1},
		{Type: "play", Beast: 1}, {Type: "apply_build_preset", Index: 0},
	} {
		_, err = save.HeroApply(action, 10, "d1", 0)
		assert.ErrorIs(t, err, ErrUnavailable, action.Type)
	}
	assert.Equal(t, 2, h.BeastOut)
	beastAct(t, save, HeroAction{Type: "summon"}, 10, "d1")
	beastAct(t, save, HeroAction{Type: start.Type, Beast: 2, Site: BeastPatrolStarMine}, 10, "d1")
	require.Len(t, h.BeastPatrols, 2)
	// 第三只已孵化，单独验证槽位限制。
	beastAct(t, save, HeroAction{Type: "sync"}, 100, "d1")
	require.Zero(t, h.Beasts[2].Hatch)
	_, err = save.HeroApply(HeroAction{Type: start.Type, Beast: 3, Site: start.Site}, 100, "d1", 0)
	assert.ErrorIs(t, err, ErrUnavailable)

	res, essence, rare, rng := save.Sect.Res, h.Essence, maps.Clone(save.Sect.Rare), save.Sect.Rng
	_, err = save.HeroApply(HeroAction{Type: "claim_beast_patrol", PatrolId: 1}, end-1, "d1", 0)
	assert.ErrorIs(t, err, ErrUnavailable)
	evs := beastAct(t, save, HeroAction{Type: "cancel_beast_patrol", PatrolId: 1}, end-1, "d1")
	assert.Contains(t, evs, Ev{K: "hero_beast_patrol_cancel", S: start.Site, N: 1, V: 1})
	require.Len(t, h.BeastPatrols, 1)
	assert.Equal(t, 2, h.BeastPatrols[0].Id)
	assert.Equal(t, res, save.Sect.Res)
	assert.Equal(t, essence, h.Essence)
	assert.Equal(t, rare, save.Sect.Rare)
	assert.Equal(t, rng, save.Sect.Rng)
	beastAct(t, save, HeroAction{Type: "apply_build_preset", Index: 0}, end, "d1")
	assert.Equal(t, 1, h.BeastOut)
	beastAct(t, save, HeroAction{Type: start.Type, Beast: 3, Site: start.Site}, end, "d1")
	_, err = save.HeroApply(HeroAction{Type: "cancel_beast_patrol", PatrolId: 2}, 14410, "d1", 0)
	assert.ErrorIs(t, err, ErrUnavailable)
	evs = beastAct(t, save, HeroAction{Type: "claim_beast_patrol", PatrolId: 2}, 14410, "d1")
	assert.Contains(t, evs, Ev{K: "hero_beast_patrol_claim", S: BeastPatrolStarMine, N: 2, V: 2})
	require.Len(t, h.BeastPatrols, 1)
	assert.Equal(t, 3, h.BeastPatrols[0].BeastId)
}

func TestBeastPatrolClaimFreezesBonusAndRareChance(t *testing.T) {
	// 太古灵墟中同一只圣兽的四档概率为 23%、25%、26%、28%。
	// 固定随机状态分别掷出 23、25、26，逐阶覆盖恰好跨过阈值的结果。
	for _, tc := range []struct {
		awaken         int
		seed           uint64
		rare           bool
		stone, essence int
	}{
		{0, 12, false, 416, 60}, {1, 12, true, 447, 65},
		{1, 136, false, 447, 65}, {2, 136, true, 481, 70},
		{2, 45, false, 481, 70}, {3, 45, true, 520, 76},
	} {
		save := newDenSave(t, MaxRoomLevel)
		save.Rift.Crystals, save.Rift.BestTribulation = 27, 2
		save.AbyssLoot = LootDay{Day: "d1", Runs: 2}
		rift, err := common.Marshal(save.Rift)
		require.NoError(t, err)
		save.Hero.Beasts = []*Beast{{Id: 7, Kind: BeastTiger, Aptitude: 3, Level: 10, Stage: 2, Awaken: tc.awaken}}
		before := save.Sect.Res
		beastAct(t, save, HeroAction{Type: "start_beast_patrol", Beast: 7, Site: BeastPatrolAncientRuin}, 0, "d1")
		// 模拟出发后属性变化和离线重载，不能在领取时重新计算。
		save.Hero.Beasts[0].Awaken, save.Hero.Beasts[0].Bond = 0, MaxBond
		data, err := save.Encode()
		require.NoError(t, err)
		save, err = ParseSave(data)
		require.NoError(t, err)
		save.Sect.Rng = Rng{S: tc.seed}
		evs := beastAct(t, save, HeroAction{Type: "claim_beast_patrol", PatrolId: 1}, 8*60*60, "d1")
		assert.Contains(t, evs, Ev{K: "hero_beast_patrol_claim", S: BeastPatrolAncientRuin, N: 7, V: 1})
		assert.Equal(t, tc.rare, hasEv(evs, "rare"), "awaken %d, seed %d", tc.awaken, tc.seed)
		assert.Equal(t, tc.stone, save.Sect.Res.Stone-before.Stone)
		assert.Equal(t, tc.essence, save.Hero.Essence)
		assert.Empty(t, save.Hero.BeastPatrols)
		after, err := common.Marshal(save.Rift)
		require.NoError(t, err)
		assert.Equal(t, rift, after)
		assert.Equal(t, LootDay{Day: "d1", Runs: 2}, save.AbyssLoot)
	}
}

func TestBeastPatrolOldSaveAndView(t *testing.T) {
	save, err := ParseSave(`{"hero":{"class":"mage","realm":0,"layer":1}}`)
	require.NoError(t, err)
	assert.Empty(t, save.Hero.BeastPatrols)
	legacy := newDenSave(t, MaxRoomLevel)
	legacy.Hero.Beasts = []*Beast{{Id: 1, Kind: BeastTiger, Aptitude: 3, Level: 10, Stage: 2, Awaken: 2}}
	legacy.Hero.BeastOut = 1
	legacy.Hero.Essence = 75
	data, err := legacy.Encode()
	require.NoError(t, err)
	require.Contains(t, data, `"schema":23`)
	require.NotContains(t, data, "beast_patrol")
	save, err = ParseSave(data)
	require.NoError(t, err)
	view := save.Hero.View(save.Sect, 0, "d1")
	assert.Empty(t, view.BeastPatrols)
	assert.Len(t, view.BeastPatrolRules, 3)
	assert.Equal(t, legacy.Hero.Beasts, save.Hero.Beasts)
	assert.Equal(t, 1, view.BeastOut)
	assert.Equal(t, 75, view.Essence)
	assert.Equal(t, legacy.Sect.Res, save.Sect.Res)
}

func TestBeastPatrolRejectsDuplicateBeastInSave(t *testing.T) {
	save := newDenSave(t, MaxRoomLevel)
	save.Hero.Beasts = []*Beast{{Id: 1, Kind: BeastTiger, Aptitude: 3, Level: 1}}
	save.Hero.BeastPatrols = []BeastPatrol{
		{Id: 1, BeastId: 1, Site: BeastPatrolMistValley, EndAt: 7200},
		{Id: 2, BeastId: 1, Site: BeastPatrolStarMine, EndAt: 14400},
	}
	data, err := save.Encode()
	require.NoError(t, err)
	_, err = ParseSave(data)
	assert.Error(t, err)
}
