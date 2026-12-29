package wendao

import (
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/pkg/dungeon"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestDaoTitleThresholdsFromSave(t *testing.T) {
	save := newHeroSave(t, dungeon.ClassMage)
	h := save.Hero
	h.Mastery = map[string]int{ElixirTemper: 5, ElixirGuard: 4, "unknown": 10}
	h.BeastDex = map[string]int{"unknown": 1}
	for _, kind := range BeastKinds[:5] {
		h.BeastDex[kind] = 1
	}
	h.Tower = &StarTower{BestFloor: 4}
	h.TideCount = 8
	specs := AchieveRulesOf().Specs
	for _, spec := range specs[:29] {
		h.Achieves[spec.Id] = 1
	}
	h.Achieves[specs[29].Id], h.Achieves["unknown"] = 0, 1

	before, err := save.Encode()
	require.NoError(t, err)
	want := DaoTitles{
		{Id: "dao_initiate", Progress: 1, Target: 1, Unlocked: true},
		{Id: "dao_smith", Target: 1},
		{Id: "dao_alchemist", Progress: 9, Target: 10},
		{Id: "dao_tamer", Progress: 5, Target: 6},
		{Id: "dao_starwalker", Progress: 4, Target: 5},
		{Id: "dao_pillar", Target: 1},
		{Id: "dao_roamer", Progress: 8, Target: 9},
		{Id: "dao_evergreen", Progress: 29, Target: 30},
	}
	assert.Equal(t, want, h.DaoTitleViews(save.Sect))
	after, err := save.Encode()
	require.NoError(t, err)
	assert.Equal(t, before, after, "reading progress must not persist unlocks")

	heroAct(t, save, HeroAction{Type: "equip_title", Title: "dao_initiate"})
	for _, title := range want[1:] {
		_, err := save.HeroApply(HeroAction{Type: "equip_title", Title: title.Id}, 0, "d1", 0)
		assert.ErrorIs(t, err, ErrUnavailable, title.Id)
		assert.Equal(t, "dao_initiate", h.Title)
	}

	h.AscendedGears = 1
	h.Mastery[ElixirGuard]++
	h.BeastDex[BeastKinds[5]] = 1
	h.Tower.BestFloor = 5
	save.Sect.ExpeditionClears = 1
	h.TideCount++
	h.Achieves[specs[29].Id] = 1
	for i := range want {
		want[i].Progress, want[i].Unlocked = want[i].Target, true
		evs := heroAct(t, save, HeroAction{Type: "equip_title", Title: want[i].Id})
		assert.Empty(t, evs)
		assert.Equal(t, want[i].Id, h.Title)
	}
	h.Tower.BestFloor, h.TideCount = 42, 90
	assert.Equal(t, want, h.View(save.Sect, 0, "d1").DaoTitles)
}

func TestDaoTitleSchema23SingleSlotAndNoRewards(t *testing.T) {
	save := newHeroSave(t, dungeon.ClassWarrior)
	save.Hero.Achieves["s_found_sect"] = 1
	heroAct(t, save, HeroAction{Type: "set_title", Item: "sect_founder"})
	legacy, err := save.Encode()
	require.NoError(t, err)
	require.Contains(t, legacy, `"schema":23`)
	save, err = ParseSave(legacy)
	require.NoError(t, err)
	assert.Equal(t, "sect_founder", save.Hero.View(save.Sect, 0, "d1").Title)
	_, err = save.HeroApply(HeroAction{Type: "set_title", Item: "dao_initiate"}, 0, "d1", 0)
	assert.ErrorIs(t, err, ErrAction)
	for _, id := range []string{"sect_founder", "unknown", " dao_initiate"} {
		_, err = save.HeroApply(HeroAction{Type: "equip_title", Title: id}, 0, "d1", 0)
		assert.ErrorIs(t, err, ErrAction)
		assert.Equal(t, "sect_founder", save.Hero.Title)
	}

	// 同一时刻，除了唯一的佩戴位，存档（含资源与九幽进度）应完全相同。
	heroAct(t, save, HeroAction{Type: "sync"})
	save.Hero.Title = "dao_initiate"
	want, err := save.Encode()
	require.NoError(t, err)
	save.Hero.Title = "sect_founder"
	assert.Empty(t, heroAct(t, save, HeroAction{Type: "equip_title", Title: "dao_initiate"}))
	data, err := save.Encode()
	require.NoError(t, err)
	assert.Equal(t, want, data)
	assert.NotContains(t, data, "dao_titles")
	save, err = ParseSave(data)
	require.NoError(t, err)
	assert.Equal(t, "dao_initiate", save.Hero.View(save.Sect, 0, "d1").Title)
	card := DaoCardViewFromSave(save, "", "", 0)
	assert.Equal(t, "dao_initiate", card.Title)
	body, err := common.Marshal(card)
	require.NoError(t, err)
	assert.Less(t, len(body), 2048)
	assert.NotContains(t, string(body), "dao_titles")
	assert.Equal(t, "dao_initiate", WeeklyDigestFromSave(save, "", "", 0, WeeklyDigestAlliance{}).Title)

	heroAct(t, save, HeroAction{Type: "equip_title", Title: ""})
	data, err = save.Encode()
	require.NoError(t, err)
	assert.NotContains(t, data, `"title":`)
	assert.Empty(t, DaoCardViewFromSave(save, "", "", 0).Title)
	heroAct(t, save, HeroAction{Type: "set_title", Item: "sect_founder"})
	assert.Equal(t, "sect_founder", DaoCardViewFromSave(save, "", "", 0).Title)
}

func TestDaoTitleHidesInvalidSavedTitle(t *testing.T) {
	save := newHeroSave(t, dungeon.ClassMage)
	for _, id := range []string{"dao_evergreen", "unknown"} {
		save.Hero.Title = id
		assert.Empty(t, save.Hero.View(save.Sect, 0, "d1").Title)
		assert.Empty(t, DaoCardRankFromSave(save, "").HeroTitle)
		assert.Equal(t, id, save.Hero.Title, "projection must not edit the save")
	}
}

func TestWorldExplicitlyUnclaimedLegacyTitleStaysPrivate(t *testing.T) {
	sv := &Save{Hero: &Hero{Title: "sect_founder", Achieves: map[string]int64{"s_found_sect": 0}}, Sect: NewSect(1, 0)}
	assert.Empty(t, DaoCardRankFromSave(sv, "").HeroTitle)
	assert.Empty(t, WeeklyDigestFromSave(sv, "", "", 0, WeeklyDigestAlliance{}).Title)
	assert.Empty(t, JourneyMemoirFromSave(sv, 0, 0).Title)
	assert.Equal(t, "sect_founder", sv.Hero.Title)
}
