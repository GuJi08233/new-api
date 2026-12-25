package controller

import (
	"net/http"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/dungeon"
	"github.com/QuantumNous/new-api/pkg/wendao"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestWendaoActivityChestReceiptsAndRewards(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	player := env.player(0, gameTestIpA)
	const path = "/api/game/wendao/hero/action"
	const day = "2026-12-24"
	before := time.Date(2026, 12, 24, 23, 59, 59, 0, time.Local)
	previous := wendaoNow
	wendaoNow = func() time.Time { return before }
	t.Cleanup(func() { wendaoNow = previous })
	created := player.ok(http.MethodPost, path, map[string]any{"action": "create", "class": dungeon.ClassWarrior})
	initial := created["hero"].(map[string]any)["activity_chests"].(map[string]any)
	assert.Equal(t, day, initial["day"])
	assert.EqualValues(t, 0, initial["points"])
	assert.EqualValues(t, 100, initial["max_points"])
	assert.NotEmpty(t, initial["sources"])
	require.Len(t, initial["tiers"], 3)

	first := map[string]any{"action": "claim_activity_chest", "request_id": "first", "expected_day": day, "tier": 0}
	unavailable := i18n.Translate(i18n.LangEn, i18n.MsgGameSectUnavailable)
	assert.Equal(t, unavailable, player.fails(http.MethodPost, path, first))

	// 用实际摇树操作达到首档，之前被拒的同号请求没有占用收据。
	for _, shake := range []struct{ count, level int }{{5, 1}, {1, 2}} {
		player.ok(http.MethodPost, path, map[string]any{"action": "shake_spirit_tree", "count": shake.count, "expected_level": shake.level})
	}
	editWendao(t, player, func(s *wendao.Save) {
		s.Rift.Crystals, s.Rift.Runs, s.Rift.BestTribulation = 125, 9, 2
		s.AbyssLoot = wendao.LootDay{Day: day, Runs: 2}
	})
	start, err := loadWendaoSave(player.user.Id)
	require.NoError(t, err)
	got := player.ok(http.MethodPost, path, first)
	view := got["hero"].(map[string]any)["activity_chests"].(map[string]any)
	assert.EqualValues(t, 30, view["points"])
	chest := view["tiers"].([]any)[0].(map[string]any)
	assert.EqualValues(t, 0, chest["tier"])
	assert.EqualValues(t, 30, chest["threshold"])
	assert.Equal(t, true, chest["claimed"])
	assert.Equal(t, false, chest["claimable"])
	assert.Equal(t, map[string]any{"stone": 80.0, "herb": 40.0}, chest["reward"])
	assert.Contains(t, got["events"], map[string]any{"k": "hero_activity_chest", "n": 30.0})
	snapshot, err := model.GetGameSave(player.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	replay := player.ok(http.MethodPost, path, first)
	assert.Equal(t, true, replay["replayed"])
	assert.Empty(t, replay["events"])
	reused := i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoRequestReused)
	invalid := i18n.Translate(i18n.LangEn, i18n.MsgInvalidParams)
	for _, tc := range []struct {
		id, day string
		tier    any
		want    string
	}{
		{"other", day, 30, unavailable},
		{"early", day, 60, unavailable},
		{"first", day, 1, reused},
		{"first", "2026-12-25", 0, reused},
		{"", day, 1, invalid},
		{"invalid", day, nil, invalid},
		{"invalid", day, 3, invalid},
		{"invalid", "", 0, invalid},
	} {
		assert.Equal(t, tc.want, player.fails(http.MethodPost, path, map[string]any{
			"action": "claim_activity_chest", "request_id": tc.id, "expected_day": tc.day, "tier": tc.tier,
		}))
	}
	player.fails(http.MethodPost, path, map[string]any{"action": "claim_activity_chest", "request_id": "first", "expected_day": day})
	unchanged, err := model.GetGameSave(player.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	assert.Equal(t, snapshot, unchanged)

	editWendao(t, player, func(s *wendao.Save) {
		s.Hero.DayRepeats = 5
		s.Hero.TideDay, s.Hero.TideDone = day, true
		s.Sect.Pills[wendao.PillQi] = wendao.MaxItemStack
	})
	player.ok(http.MethodPost, path, map[string]any{"action": "claim_activity_chest", "request_id": "second", "expected_day": day, "tier": 60})
	last := map[string]any{"action": "claim_activity_chest", "request_id": "last", "expected_day": day, "tier": 100}
	beforeFull, err := model.GetGameSave(player.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameShopItemLimit), player.fails(http.MethodPost, path, last))
	afterFull, err := model.GetGameSave(player.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	assert.Equal(t, beforeFull, afterFull, "full stack must leave all rewards, claim bits and receipts untouched")
	editSect(t, player, func(s *wendao.Sect) { s.Pills[wendao.PillQi]-- })
	player.ok(http.MethodPost, path, last)
	saved, err := loadWendaoSave(player.user.Id)
	require.NoError(t, err)
	assert.Equal(t, 7, saved.Hero.ActivityClaimMask)
	assert.Equal(t, day, saved.Hero.ActivityDay)
	assert.Equal(t, start.Sect.Res.Stone+400, saved.Sect.Res.Stone)
	assert.Equal(t, start.Sect.Res.Herb+40, saved.Sect.Res.Herb)
	assert.Equal(t, start.Sect.Res.Ore+40, saved.Sect.Res.Ore)
	assert.Equal(t, start.Hero.Essence+30, saved.Hero.Essence)
	assert.Equal(t, wendao.MaxItemStack, saved.Sect.Pills[wendao.PillQi])
	assert.Equal(t, start.Rift, saved.Rift)
	assert.Equal(t, start.AbyssLoot, saved.AbyssLoot)
	assert.Equal(t, 0.0, player.balance())
	var logs int64
	require.NoError(t, env.db.Model(&model.GameCoinLog{}).Where("user_id = ?", player.user.Id).Count(&logs).Error)
	assert.Zero(t, logs)

	crossMidnightOnSaveLock(t, env, before)
	last["request_id"] = "late"
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState), player.fails(http.MethodPost, path, last))
	replay = player.ok(http.MethodPost, path, first)
	assert.Equal(t, true, replay["replayed"])
	tomorrow := replay["hero"].(map[string]any)["activity_chests"].(map[string]any)
	assert.Equal(t, "2026-12-25", tomorrow["day"])
	assert.EqualValues(t, 0, tomorrow["points"])
	for _, tier := range tomorrow["tiers"].([]any) {
		assert.Equal(t, false, tier.(map[string]any)["claimed"])
	}
}

func TestWendaoActivityChestTravelPreviewDay(t *testing.T) {
	const day = "2026-12-24"
	at := time.Date(2026, 12, 24, 12, 0, 0, 0, time.Local)
	save, err := wendao.ParseSave("")
	require.NoError(t, err)
	save.Sect = wendao.NewSect(5, at.Unix())
	save.Hero, err = wendao.NewHero(dungeon.ClassWarrior, at.Unix())
	require.NoError(t, err)
	save.Sect.Daily = wendao.Daily{Day: day, Tasks: []wendao.DailyTask{
		{Key: wendao.TaskBuild, Have: 1, Need: 1},
		{Key: wendao.TaskCraft, Have: 2, Need: 2},
		{Key: wendao.TaskAbyss, Have: 1, Need: 1},
	}}
	save.Hero.Day = day
	save.Hero.SpiritTree = &wendao.SpiritTreeState{Today: 2, TotalShakes: 2}

	// 顶栏通过 /travel 读主角，预览切日不能把旧功课带到新日，也不能重置原存档的摇树进度。
	for _, offset := range []int{1, -1} {
		other := at.AddDate(0, 0, offset)
		answer := worldActivityAnswer(save, other.Unix(), false, 1)
		view := answer["hero"].(wendao.HeroView).ActivityChests
		assert.Equal(t, model.GameCenterDay(other), view.Day)
		assert.Zero(t, view.Points)
		assert.False(t, view.Tiers[0].Claimable)
	}
	today := worldActivityAnswer(save, at.Unix(), false, 1)["hero"].(wendao.HeroView).ActivityChests
	assert.Equal(t, 40, today.Points)
	assert.Contains(t, today.Sources, wendao.ActivitySource{Key: "daily", Each: 15, Points: 30, MaxPoints: 30})
	assert.True(t, today.Tiers[0].Claimable)
}
