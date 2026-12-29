package wendao

import (
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestDaoCardViewFromSaveIncludesLongTermProgress(t *testing.T) {
	var trials [6]TribulationTrial
	for i := range trials {
		trials[i].Seal = &TribulationReward{}
	}
	hero := &Hero{
		Class: "warrior", Realm: 6, Layer: 8, Title: "star_walker", Stats: HeroStats{Wins: 37},
		Path: &Path{Sect: "tianjian"}, SpiritTree: &SpiritTreeState{TotalShakes: 570},
		Tribulation: &TribulationState{Trials: trials},
		GearBag: []*Gear{
			{Id: 1, Slot: EquipWeaponCharm, Quality: 3, Element: 0, Realm: 6, Base: GearAffix{Stat: "damage", Val: 14}},
			{Id: 2, Slot: EquipRobe, Quality: 3, Element: 0, Realm: 6, Base: GearAffix{Stat: "damage", Val: 14}},
			{Id: 3, Slot: EquipPendant, Quality: 3, Element: 0, Realm: 6, Base: GearAffix{Stat: "vigor", Val: 14}},
			{Id: 4, Slot: EquipBoots, Quality: 3, Element: 0, Realm: 6, Base: GearAffix{Stat: "ward", Val: 14}},
		},
		Equipped: map[string]int{EquipWeaponCharm: 1, EquipRobe: 2, EquipPendant: 3, EquipBoots: 4},
		BeastOut: 9, Beasts: []*Beast{{Id: 9, Kind: BeastTiger, Stage: 2, Awaken: 3, Level: 30}},
	}
	save := &Save{Hero: hero}
	hero.Achieves = make(map[string]int64)
	for _, spec := range AchieveRulesOf().Specs {
		hero.Achieves[spec.Id] = 1
	}

	card := DaoCardViewFromSave(save, "2026-W52", "星河同盟", 1234)
	assert.Equal(t, 6, card.Seals)
	assert.Equal(t, 10, card.SpiritTreeLevel)
	assert.Equal(t, DaoCardCodexTotal, card.CodexDone)
	assert.Equal(t, DaoCardCodexTotal, card.CodexTotal)
	assert.Equal(t, 3, card.BeastAwaken)
	assert.Equal(t, BeastTiger, card.BeastKind)
	assert.True(t, card.BeastResonance)
	assert.Equal(t, 2, card.BeastStage)
	assert.Equal(t, 37, card.Wins)
	assert.Equal(t, "tianjian", card.SectName)
	assert.Equal(t, "星河同盟", card.AllianceName)
	assert.Equal(t, int64(1234), card.AllianceContribution)
	assert.Greater(t, card.GearScore, 0)
	assert.Equal(t, 0, card.ActiveSet)

	encoded, err := common.Marshal(card)
	require.NoError(t, err)
	assert.NotContains(t, string(encoded), "game_coin")
	assert.NotContains(t, string(encoded), "seed")
	assert.Less(t, len(encoded), 1536)
}

func TestDaoCardCompletedSealsSurviveOlderRealmSnapshot(t *testing.T) {
	h := &Hero{Realm: 5, Layer: 7, Tribulation: &TribulationState{}}
	for i := range h.Tribulation.Trials {
		h.Tribulation.Trials[i].Seal = &TribulationReward{}
	}
	sv := &Save{Hero: h}
	const week = "2026-W53"
	self := DaoCardViewFromSave(sv, week, "", 0)
	public := DaoCardViewFromRank(DaoCardRankFromSave(sv, week), week)
	assert.Equal(t, 6, self.Seals)
	assert.Equal(t, self, public)

	// 道牒保留六境圆满的展示，未解锁境界的道印仍不能用于斗法。
	mods := h.tribulationMods()
	h.Tribulation.Trials[5].Seal = nil
	assert.Equal(t, 5, DaoCardViewFromSave(sv, week, "", 0).Seals)
	assert.Equal(t, mods, h.tribulationMods())
}

func TestDaoCardRankCountsClaimedAndUnclaimedAchievementsOnce(t *testing.T) {
	save := &Save{Hero: &Hero{
		Realm: 2,
		Achieves: map[string]int64{
			"j_first_win": 1, // 已领取，旧存档缺少对应节点记录。
			"j_steps_10":  0, // 未领取且当前进度不足。
		},
	}}
	// 金丹里程碑已经达成，领取前后都应只计一次。
	for _, claimedAt := range []int64{0, 2} {
		save.Hero.Achieves["j_golden_core"] = claimedAt
		overview := AchieveView(save)
		require.Equal(t, 2, overview.Done)
		assert.Equal(t, overview.Done, DaoCardRankFromSave(save, "2026-W01").CodexDone)
	}
}

func TestDaoCardViewFromRankIsProjectionOnly(t *testing.T) {
	card := DaoCardViewFromRank(DaoCardRankProjection{
		HeroClass: "mage", HeroTitle: "star_walker", Realm: 4, Layer: 9, DaoSeals: 99,
		GearScore: 88, GearSetElement: 3, GearSetPieces: 4, BeastKind: BeastFox, BeastStage: 2,
		BeastAwaken: 99, BeastResonance: true, TowerBestFloor: 20, TowerWeekFloor: 4, TowerWeek: "2026-W51",
		CodexDone: 99, SpiritTreeLevel: 8, HeroWins: 11, SectName: "taixu",
	}, "2026-W52")
	assert.Equal(t, 6, card.Seals)
	assert.Equal(t, 3, card.ActiveSet)
	assert.Equal(t, 3, card.BeastAwaken)
	assert.Equal(t, DaoCardCodexTotal, card.CodexDone)
	assert.Empty(t, card.AllianceName)
	assert.Zero(t, card.TowerWeek)
	assert.Equal(t, 20, card.TowerBest)

	encoded, err := common.Marshal(card)
	require.NoError(t, err)
	assert.NotContains(t, string(encoded), "balance")
	assert.NotContains(t, string(encoded), "Data")
}

func TestWorldCardUsesPublicCatalogAndValidRanges(t *testing.T) {
	rank := DaoCardRankProjection{HeroClass: "secret", HeroTitle: "seed", SectName: "private",
		BeastKind: "id", BeastStage: 99, BeastResonance: true,
		GearSetElement: 99, GearSetPieces: 4,
		Realm: -1, Layer: 999, SpiritTreeLevel: 99}
	card := DaoCardViewFromRank(rank, "2026-W53")
	assert.Empty(t, card.Class)
	assert.Empty(t, card.Title)
	assert.Empty(t, card.SectName)
	assert.Empty(t, card.BeastKind)
	assert.Zero(t, card.BeastStage)
	assert.False(t, card.BeastResonance)
	assert.Equal(t, -1, card.ActiveSet)
	assert.Equal(t, 0, card.Realm)
	assert.Equal(t, MaxLayer, card.Layer)
	assert.Equal(t, 10, card.SpiritTreeLevel)
	sv := &Save{Hero: &Hero{Path: &Path{Sect: "secret"}, Class: "seed", Title: "dao_smith", BeastOut: 1, Beasts: []*Beast{nil, {Id: 1, Kind: BeastTiger, Stage: 2}}}}
	v := DaoCardViewFromSave(sv, "2026-W53", "云", -99)
	assert.Empty(t, v.Title)
	assert.Empty(t, v.SectName)
	assert.Equal(t, BeastTiger, v.BeastKind)
	assert.Zero(t, v.AllianceContribution)
	assert.Equal(t, "dao_smith", sv.Hero.Title)
}
