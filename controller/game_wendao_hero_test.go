/*
Copyright (C) 2025 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

For commercial licensing, please contact support@quantumnous.com
*/

package controller

import (
	"fmt"
	"net/http"
	"testing"
	"testing/synctest"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/doufa"
	"github.com/QuantumNous/new-api/pkg/dungeon"
	"github.com/QuantumNous/new-api/pkg/wendao"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

func TestJourneyInfoEmperorFirstReward(t *testing.T) {
	nodes, ok := journeyInfo()["nodes"].([]gin.H)
	require.True(t, ok)

	byID := make(map[string]gin.H, len(nodes))
	for _, node := range nodes {
		byID[node["id"].(string)] = node
	}
	emperor, ok := byID[wendao.StarEmperorID]
	require.True(t, ok)
	assert.Equal(t, wendao.StarEmperorFirstEssence, emperor["first_essence"])
	assert.Equal(t, wendao.StarEmperorFirstMinQuality, emperor["first_gear_min_quality"])
	assert.NotContains(t, byID["gx_void_gate"], "first_essence")
	assert.NotContains(t, byID["gx_void_gate"], "first_gear_min_quality")
}

// 创建主角时得到一个储物处(散修，还没开宗)；历练的奖励进储物处；开战后存档里有这一场，退走后结束；通关之前不能登问心阶；
// 问道关闭时不能操作。
func TestHeroJourneyThroughTheApi(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	player := env.player(0, gameTestIpA)
	path := "/api/game/wendao/hero"

	empty := player.ok(http.MethodGet, path, nil)
	assert.Nil(t, empty["hero"])
	assert.Nil(t, empty["res"], "no sect before the hero is created")
	player.fails(http.MethodPost, path+"/action", map[string]any{"action": "visit", "node": "c1_oath"})

	created := player.ok(http.MethodPost, path+"/action", map[string]any{"action": "create", "class": dungeon.ClassRanger})
	hero := created["hero"].(map[string]any)
	assert.Equal(t, dungeon.ClassRanger, hero["class"])
	assert.Equal(t, []any{"c1_oath"}, hero["open"])
	stone := created["res"].(map[string]any)["stone"].(float64)
	player.fails(http.MethodPost, path+"/action", map[string]any{"action": "create", "class": dungeon.ClassMage})

	assert.Equal(t, []any{}, hero["presets"])
	saved := player.ok(http.MethodPost, path+"/action", map[string]any{"action": "preset_save", "index": 0, "name": "首领"})
	preset := saved["hero"].(map[string]any)["presets"].([]any)[0].(map[string]any)
	assert.Equal(t, "首领", preset["name"])
	assert.Len(t, preset["deck"], len(hero["deck"].([]any)))

	visited := player.ok(http.MethodPost, path+"/action", map[string]any{"action": "visit", "node": "c1_oath"})
	assert.Equal(t, stone+50, visited["res"].(map[string]any)["stone"])
	assert.NotEmpty(t, visited["events"])

	fight := player.ok(http.MethodPost, path+"/action", map[string]any{"action": "fight", "duel_version": heroDuelVersion, "node": "c1_backhill"})
	battle := fight["hero"].(map[string]any)["battle"].(map[string]any)
	assert.Equal(t, "c1_backhill", battle["node"])
	assert.NotContains(t, battle, "run")
	assert.NotContains(t, battle, "seed")
	assert.NotContains(t, battle, "setup")
	issued := fight["fight"].(map[string]any)
	assert.NotNil(t, issued["setup"])
	assert.NotNil(t, issued["seed"])
	read := player.ok(http.MethodGet, path, nil)
	assert.NotContains(t, read, "fight", "reading after a refresh cannot reissue the opening")
	player.fails(http.MethodPost, path+"/action", map[string]any{"action": "visit", "node": "c1_town"})

	fled := player.ok(http.MethodPost, path+"/action", map[string]any{"action": "flee", "battle_token": battle["token"]})
	assert.Nil(t, fled["hero"].(map[string]any)["battle"])
	assert.Equal(t, true, fled["ended"].(map[string]any)["fled"])
	assert.Equal(t, false, fled["hero"].(map[string]any)["steps_open"])
	player.fails(http.MethodPost, path+"/action", map[string]any{"action": "climb", "duel_version": heroDuelVersion})

	setting := sectSettings()
	setting.Wendao.Enabled = false
	operation_setting.SetGameSettingForTest(setting)
	player.fails(http.MethodPost, path+"/action", map[string]any{"action": "sync"})
}

func TestWendaoHeroCaveQuotes(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	player := env.player(0, gameTestIpA)
	journey := player.ok(http.MethodGet, "/api/game/wendao", nil)["journey"].(map[string]any)
	require.Equal(t, true, journey["cave_quotes"])
	const path = "/api/game/wendao/hero/action"
	player.ok(http.MethodPost, path, map[string]any{"action": "create", "class": dungeon.ClassWarrior})
	editWendao(t, player, func(save *wendao.Save) {
		save.Sect.Res = wendao.Cost{Stone: 5000, Herb: 1000}
		save.Sect.Pills[wendao.PillMarrow] = 1
		save.Hero.Essence = 500
	})
	stale := i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState)
	reused := i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoRequestReused)
	for _, tc := range []struct{ action, item string }{
		{"build_room", wendao.RoomQuiet},
		{"open_meridian", wendao.MeridianRen},
	} {
		req := map[string]any{
			"action": tc.action, "item": tc.item, "expected_level": 0, "request_id": tc.action + "-a",
		}
		player.ok(http.MethodPost, path, req)
		before, err := model.GetGameSave(player.user.Id, wendao.SaveKey)
		require.NoError(t, err)
		assert.Equal(t, true, player.ok(http.MethodPost, path, req)["replayed"])
		delete(req, "expected_level")
		assert.Equal(t, reused, player.fails(http.MethodPost, path, req))
		req["expected_level"], req["request_id"] = 0, tc.action+"-b"
		assert.Equal(t, stale, player.fails(http.MethodPost, path, req))
		if tc.action == "build_room" {
			req["action"] = "room"
			assert.Equal(t, stale, player.fails(http.MethodPost, path, req))
		}
		after, err := model.GetGameSave(player.user.Id, wendao.SaveKey)
		require.NoError(t, err)
		assert.Equal(t, before, after, "旧报价不能写存档或收据")
	}

	reset := map[string]any{
		"action": "reset_meridians", "request_id": "reset", "use_pill": true,
		"expected_meridians": map[string]int{wendao.MeridianRen: 1},
	}
	player.ok(http.MethodPost, path, map[string]any{"action": "open_meridian", "item": wendao.MeridianDu})
	before, err := model.GetGameSave(player.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	assert.Equal(t, stale, player.fails(http.MethodPost, path, reset))
	reset["expected_meridians"] = map[string]int{}
	assert.Equal(t, stale, player.fails(http.MethodPost, path, reset))
	after, err := model.GetGameSave(player.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	assert.Equal(t, before, after)

	reset["expected_meridians"] = map[string]int{wendao.MeridianRen: 1, wendao.MeridianDu: 1}
	player.ok(http.MethodPost, path, reset)
	assert.Equal(t, true, player.ok(http.MethodPost, path, reset)["replayed"])
	reset["expected_meridians"] = map[string]int{wendao.MeridianDu: 1}
	assert.Equal(t, reused, player.fails(http.MethodPost, path, reset))
	save, err := loadWendaoSave(player.user.Id)
	require.NoError(t, err)
	assert.Empty(t, save.Hero.Meridians)
	assert.Equal(t, 500, save.Hero.Essence)
	assert.Zero(t, save.Sect.Pills[wendao.PillMarrow])
	assert.Equal(t, wendao.Cost{Stone: 4560, Herb: 940}, save.Sect.Res)

	// 旧客户端省略快照可以散功，同号改传空快照不能误报为成功重放。
	player.ok(http.MethodPost, path, map[string]any{"action": "open_meridian", "item": wendao.MeridianRen})
	legacy := map[string]any{"action": "reset_meridians", "request_id": "legacy-reset"}
	player.ok(http.MethodPost, path, legacy)
	assert.Equal(t, true, player.ok(http.MethodPost, path, legacy)["replayed"])
	legacy["expected_meridians"] = map[string]int{}
	assert.Equal(t, stale, player.fails(http.MethodPost, path, legacy))
}

func TestWendaoHeroLegacyCaveReceipts(t *testing.T) {
	// 升级前已落盘的三种请求摘要，旧客户端重发必须仍能命中原收据。
	for _, tc := range []struct {
		action wendao.HeroAction
		sum    string
	}{
		{wendao.HeroAction{Type: "room", Item: wendao.RoomQuiet}, "72b194fe45787c684027d8b93173e7a8"},
		{wendao.HeroAction{Type: "open_meridian", Item: wendao.MeridianRen}, "1d9d59b0d45139ae557851c825972777"},
		{wendao.HeroAction{Type: "reset_meridians"}, "a2066decc9a17d1aae9ad44b44122bc8"},
	} {
		sum, err := wendaoRequestSum("hero", tc.action)
		require.NoError(t, err)
		assert.Equal(t, tc.sum, sum, tc.action.Type)
	}
}

func TestWendaoHeroBatchDismantlePreview(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	player := env.player(0, gameTestIpA)
	const path = "/api/game/wendao/hero/action"
	previous := wendaoNow
	wendaoNow = func() time.Time { return time.Date(2026, 1, 4, 12, 0, 0, 0, time.Local) }
	t.Cleanup(func() { wendaoNow = previous })
	player.ok(http.MethodPost, path, map[string]any{"action": "create", "class": dungeon.ClassWarrior})
	editWendao(t, player, func(save *wendao.Save) {
		save.Sect.Res = wendao.Cost{}
		save.Hero.GearBag = []*wendao.Gear{
			{Id: 1, Slot: wendao.EquipWeaponCharm}, {Id: 2, Slot: wendao.EquipRobe}, {Id: 3, Slot: wendao.EquipPendant},
		}
		save.Hero.Equipped = map[string]int{wendao.EquipWeaponCharm: 1}
		save.Hero.BuildPresets = []*wendao.BuildPreset{nil, nil, {Equip: map[string]int{wendao.EquipRobe: 2}}}
	})
	preview := map[string]any{"ids": []int{3}, "stone": 30, "iron": 15, "essence": 8}
	req := map[string]any{
		"action": "batch_dismantle_gear", "grade": 0, "request_id": "batch-preview", "dismantle_preview": preview,
	}
	rejectUnchanged := func() {
		t.Helper()
		before, err := model.GetGameSave(player.user.Id, wendao.SaveKey)
		require.NoError(t, err)
		assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState), player.fails(http.MethodPost, path, req))
		after, err := model.GetGameSave(player.user.Id, wendao.SaveKey)
		require.NoError(t, err)
		assert.Equal(t, before, after, "过期确认不能写入存档或收据")
	}

	// 只有省略预览才兼容按档位执行。即使返还完全匹配，空清单也不能放行。
	for _, empty := range []map[string]any{
		{},
		{"ids": nil, "stone": 30, "iron": 15, "essence": 8},
		{"ids": []int{}, "stone": 30, "iron": 15, "essence": 8},
	} {
		req["dismantle_preview"] = empty
		rejectUnchanged()
	}
	req["dismantle_preview"] = preview

	// 另一页面删除第三套方案，或在仍有保护时锻出 #4。
	player.ok(http.MethodPost, path, map[string]any{"action": "delete_build_preset", "index": 2})
	rejectUnchanged()
	req["dismantle_preview"] = map[string]any{"ids": []int{3, 2}, "stone": 60, "iron": 30, "essence": 16}
	rejectUnchanged()
	req["dismantle_preview"] = preview
	editWendao(t, player, func(save *wendao.Save) {
		save.Hero.BuildPresets = []*wendao.BuildPreset{nil, nil, {Equip: map[string]int{wendao.EquipRobe: 2}}}
		save.Hero.GearBag = append(save.Hero.GearBag, &wendao.Gear{Id: 4, Slot: wendao.EquipBoots})
	})
	rejectUnchanged()
	// 仅剩同价的 #5 可熔炼，件数和返还均未变化。
	editWendao(t, player, func(save *wendao.Save) {
		save.Hero.GearBag = append(save.Hero.GearBag[:2], &wendao.Gear{Id: 5, Slot: wendao.EquipPendant})
	})
	rejectUnchanged()
	preview["ids"] = []int{5}
	preview["iron"] = 14
	rejectUnchanged()
	preview["iron"] = 15
	player.ok(http.MethodPost, path, req)
	assert.Equal(t, true, player.ok(http.MethodPost, path, req)["replayed"])
	preview["ids"] = []int{3}
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoRequestReused), player.fails(http.MethodPost, path, req))
	save, err := loadWendaoSave(player.user.Id)
	require.NoError(t, err)
	require.Len(t, save.Hero.GearBag, 2)
	assert.Equal(t, []int{1, 2}, []int{save.Hero.GearBag[0].Id, save.Hero.GearBag[1].Id})
	assert.Equal(t, 8, save.Hero.Essence)
	assert.Equal(t, wendao.Cost{Stone: 30, Ore: 15}, save.Sect.Res)

	// 旧页面仍可按档位熔炼，收据与引入预览前的同一请求完全一致。
	player.ok(http.MethodPost, path, map[string]any{"action": "delete_build_preset", "index": 2})
	legacy := map[string]any{"action": "batch_dismantle_gear", "grade": 0, "request_id": "batch-legacy"}
	player.ok(http.MethodPost, path, legacy)
	assert.Equal(t, true, player.ok(http.MethodPost, path, legacy)["replayed"])
	save, err = loadWendaoSave(player.user.Id)
	require.NoError(t, err)
	require.NotNil(t, save.Receipt("batch-legacy"))
	assert.Equal(t, "cd29621483bee371f87d805d224d9709", save.Receipt("batch-legacy").Sum)
	require.Len(t, save.Hero.GearBag, 1)
	assert.Equal(t, 1, save.Hero.GearBag[0].Id)
	assert.Equal(t, 16, save.Hero.Essence)
	assert.Equal(t, wendao.Cost{Stone: 60, Ore: 30}, save.Sect.Res)
}

func TestWendaoHeroBatchDismantleAcrossMidnight(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	player := env.player(0, gameTestIpA)
	const path = "/api/game/wendao/hero/action"
	before := time.Date(2026, 1, 4, 23, 59, 59, 0, time.Local)
	previous := wendaoNow
	wendaoNow = func() time.Time { return before }
	t.Cleanup(func() { wendaoNow = previous })
	player.ok(http.MethodPost, path, map[string]any{"action": "create", "class": dungeon.ClassWarrior})
	editWendao(t, player, func(save *wendao.Save) {
		save.Hero.GearBag = []*wendao.Gear{{Id: 3, Slot: wendao.EquipPendant}}
	})
	snapshot, err := model.GetGameSave(player.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	// 拿到锁时已进入玄铁脉涌，目标仍为 #3，只有器魂从 8 变成了 10。
	crossMidnightOnSaveLock(t, env, before)
	req := map[string]any{
		"action": "batch_dismantle_gear", "grade": 0, "request_id": "batch-midnight",
		"dismantle_preview": map[string]any{"ids": []int{3}, "stone": 30, "iron": 15, "essence": 8},
	}
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState), player.fails(http.MethodPost, path, req))
	after, err := model.GetGameSave(player.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	assert.Equal(t, snapshot, after, "跨日冲突不能写入切日结果、资源、行囊或收据")
}

func TestHeroElixirOverwriteConflict(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	player := env.player(0, gameTestIpA)
	const path = "/api/game/wendao/hero"
	const action = path + "/action"
	const item = wendao.ElixirGuard
	player.ok(http.MethodPost, action, map[string]any{"action": "create", "class": dungeon.ClassRanger})
	editWendao(t, player, func(save *wendao.Save) {
		save.Hero.Elixirs[item] = [3]int{2, 0, 1}
	})

	// 两页都没看到药力，A 先服上品，B 旧页面上的下品不能直接覆盖。
	for range 2 {
		hero := player.ok(http.MethodGet, path, nil)["hero"].(map[string]any)
		require.Empty(t, hero["buffs"])
	}
	player.ok(http.MethodPost, action, map[string]any{
		"action": "elixir", "item": item, "grade": wendao.GradeHigh, "request_id": "page-a",
	})
	low := map[string]any{"action": "elixir", "item": item, "grade": wendao.GradeLow, "request_id": "page-b"}
	message := player.fails(http.MethodPost, action, low)
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameSectUnavailable), message)

	refreshed := player.ok(http.MethodGet, path, nil)["hero"].(map[string]any)
	buff := refreshed["buffs"].(map[string]any)[item]
	require.Equal(t, map[string]any{"power": 16.0, "left": 3.0}, buff)
	assert.Equal(t, []any{2.0, 0.0, 0.0}, refreshed["elixirs"].(map[string]any)[item])
	low["request_id"], low["expected_buff"] = "page-b-confirm", buff
	confirmed := player.ok(http.MethodPost, action, low)
	assert.Nil(t, confirmed["replayed"])
	retried := player.ok(http.MethodPost, action, low)
	assert.Equal(t, true, retried["replayed"])

	low["expected_buff"] = wendao.Buff{Power: 8, Left: 3}
	message = player.fails(http.MethodPost, action, low)
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoRequestReused), message)
	save, err := loadWendaoSave(player.user.Id)
	require.NoError(t, err)
	assert.Equal(t, &wendao.Buff{Power: 8, Left: 3}, save.Hero.Buffs[item])
	assert.Equal(t, [3]int{1, 0, 0}, save.Hero.Elixirs[item])
}

// journeyReplay 为接口核对固定一场可验证的胜负：敌人安排与发出时间存在临时测试存档里，操作记录由同一规则走到结束。
func journeyReplay(t *testing.T, player *gamePlayer, win bool) (map[string]any, *doufa.Fight) {
	t.Helper()
	scale := doufa.FoeScale{HP: 100, Dmg: 500}
	if win {
		scale = doufa.FoeScale{HP: 100, Dmg: 10}
	}
	editWendao(t, player, func(save *wendao.Save) {
		active := save.Hero.Battle.Fight
		require.NotNil(t, active)
		// 固定在旧夹具把坐标差误作方向时会超时的出生点。
		active.Seed = 20
		active.Setup.Room, active.Setup.Waves = "glade", [][]doufa.Group{{{Foe: "slime", N: 1}}}
		active.Setup.Scale = scale
		active.Issued = wendaoNow().Unix() - 3600
	})
	save, err := loadWendaoSave(player.user.Id)
	require.NoError(t, err)
	active := save.Hero.Battle.Fight
	fight, err := doufa.New(active.Seed, active.Setup)
	require.NoError(t, err)
	var inputs []int
	for !fight.Over {
		// 原地等敌人靠近，胜局留足提前提交校验所需的帧数后再自动瞄准普攻。
		buttons := 0
		if win && fight.Tick >= 5*doufa.FPS {
			buttons = doufa.BtnAttack
		}
		input := doufa.Pack(-1, -1, buttons)
		inputs = append(inputs, input)
		fight.Step(input)
	}
	require.Less(t, fight.Tick, doufa.MaxTicks, "胜负都应由战斗决定")
	require.Equal(t, win, fight.Won)
	return map[string]any{"inputs": doufa.EncodeInputs(inputs), "seed": active.Seed, "issued": active.Issued, "battle_token": save.Hero.Battle.Token}, fight
}

func TestHeroTowerRejectedClearKeepsSave(t *testing.T) {
	require.NoError(t, i18n.Init())
	player := newGameTestEnv(t, sectSettings()).player(0, gameTestIpA)
	const path = "/api/game/wendao/hero"
	player.ok(http.MethodPost, path+"/action", map[string]any{"action": "create", "class": dungeon.ClassWarrior})
	editWendao(t, player, func(save *wendao.Save) {
		save.Hero.Steps = wendao.TowerUnlockSteps
	})
	// 旧客户端省略预览字段，仍能正常开战。
	start := player.ok(http.MethodPost, path+"/action", map[string]any{"action": "tower"})
	require.NotEmpty(t, start["fight"])
	week := start["hero"].(map[string]any)["battle"].(map[string]any)["week"].(string)
	req, _ := journeyReplay(t, player, true)
	req["request_id"] = "tower-clear"
	for _, tc := range []struct {
		week  string
		floor int
	}{
		{"2000-W01", 1},
		{week, 5},
		{week, 0},
	} {
		editWendao(t, player, func(save *wendao.Save) {
			battle := save.Hero.Battle
			battle.Week, battle.TowerFloor = tc.week, tc.floor
		})
		before, err := model.GetGameSave(player.user.Id, wendao.SaveKey)
		require.NoError(t, err)
		message := player.fails(http.MethodPost, path+"/clear", req)
		assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoBattleMoved), message)
		after, err := model.GetGameSave(player.user.Id, wendao.SaveKey)
		require.NoError(t, err)
		assert.Equal(t, before, after, "rejected clear must preserve the battle, rewards and receipts")
	}

	// 恢复原目标后同一收据号能正常结算，重交只重放一次结果。
	editWendao(t, player, func(save *wendao.Save) {
		save.Hero.Battle.Week, save.Hero.Battle.TowerFloor = week, 1
	})
	won := player.ok(http.MethodPost, path+"/clear", req)
	assert.Nil(t, won["replayed"])
	assert.Equal(t, true, won["ended"].(map[string]any)["won"])
	assert.Equal(t, true, player.ok(http.MethodPost, path+"/clear", req)["replayed"])
	save, err := loadWendaoSave(player.user.Id)
	require.NoError(t, err)
	assert.Nil(t, save.Hero.Battle)
	assert.Equal(t, 1, save.Hero.Stats.Wins)
	assert.Equal(t, 1, save.Hero.Tower.TotalClear)
	assert.Equal(t, 1, save.Hero.Tower.Floor)
}

func TestHeroTowerExpectedTarget(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	player := env.player(0, gameTestIpA)
	const path = "/api/game/wendao/hero"
	const action = path + "/action"
	sunday := time.Date(2026, 11, 8, 23, 59, 59, 0, time.Local)
	previous := wendaoNow
	wendaoNow = func() time.Time { return sunday }
	t.Cleanup(func() { wendaoNow = previous })
	player.ok(http.MethodPost, action, map[string]any{"action": "create", "class": dungeon.ClassWarrior})
	editWendao(t, player, func(save *wendao.Save) {
		h := save.Hero
		h.Steps = wendao.TowerUnlockSteps
		h.Potions[dungeon.PotionHeal] = 1
		h.Buffs[wendao.ElixirGuard] = &wendao.Buff{Power: 8, Left: 3}
	})
	hero := player.ok(http.MethodGet, path, nil)["hero"].(map[string]any)
	preview := hero["tower"].(map[string]any)
	req := map[string]any{
		"action": "tower", "request_id": "tower-preview",
		"expected_tower_week":  preview["week"],
		"expected_tower_floor": preview["next_floor"].(map[string]any)["floor"],
	}
	before, err := model.GetGameSave(player.user.Id, wendao.SaveKey)
	require.NoError(t, err)

	// 预览的层数仍是 1，但请求拿到锁时已经是下一周。
	crossMidnightOnSaveLock(t, env, sunday)
	stale := i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState)
	invalid := i18n.Translate(i18n.LangEn, i18n.MsgInvalidParams)
	assert.Equal(t, stale, player.fails(http.MethodPost, action, req))
	req["expected_tower_week"], req["expected_tower_floor"] = "2026-W46", 2
	assert.Equal(t, stale, player.fails(http.MethodPost, action, req))
	req["expected_tower_floor"] = 0
	assert.Equal(t, invalid, player.fails(http.MethodPost, action, req))
	delete(req, "expected_tower_floor")
	assert.Equal(t, invalid, player.fails(http.MethodPost, action, req))
	after, err := model.GetGameSave(player.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	assert.Equal(t, before, after, "rejecting a preview must not spend potions, buffs or the request ID")

	req["expected_tower_floor"] = 1
	start := player.ok(http.MethodPost, action, req)
	require.NotEmpty(t, start["fight"])
	retry := player.ok(http.MethodPost, action, req)
	assert.Equal(t, true, retry["replayed"])
	assert.Equal(t, start["fight"], retry["fight"])
	req["expected_tower_floor"] = 2
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoRequestReused), player.fails(http.MethodPost, action, req))
	save, err := loadWendaoSave(player.user.Id)
	require.NoError(t, err)
	require.NotNil(t, save.Hero.Battle)
	assert.Equal(t, "2026-W46", save.Hero.Battle.Week)
	assert.Equal(t, 1, save.Hero.Battle.TowerFloor)
	assert.Zero(t, save.Hero.Potions[dungeon.PotionHeal])
	assert.Equal(t, 2, save.Hero.Buffs[wendao.ElixirGuard].Left)
}

func TestHeroClearAcrossDay(t *testing.T) {
	require.NoError(t, i18n.Init())
	const path = "/api/game/wendao/hero"
	for _, repeats := range []int{9, 10} {
		t.Run(fmt.Sprintf("yesterday_%d", repeats), func(t *testing.T) {
			player := newGameTestEnv(t, sectSettings()).player(0, gameTestIpA)
			player.ok(http.MethodPost, path+"/action", map[string]any{"action": "create", "class": dungeon.ClassWarrior})
			player.ok(http.MethodPost, path+"/action", map[string]any{"action": "visit", "node": "c1_oath"})
			player.ok(http.MethodPost, path+"/action", map[string]any{"action": "fight", "duel_version": heroDuelVersion, "node": "c1_backhill"})
			now := time.Now()
			editWendao(t, player, func(save *wendao.Save) {
				h := save.Hero
				h.Nodes["c1_backhill"] = &wendao.NodeRecord{Clears: 1}
				h.Day = model.GameCenterDay(now.AddDate(0, 0, -1))
				h.DayRepeats, h.Salvaged = repeats, 2
				save.Sect.Res.Stone = 100
			})
			req, _ := journeyReplay(t, player, true)
			req["request_id"] = "overnight-clear"
			checkReward := func(view map[string]any) {
				t.Helper()
				assert.EqualValues(t, 9, view["hero"].(map[string]any)["repeats_left"])
				save, err := loadWendaoSave(player.user.Id)
				require.NoError(t, err)
				assert.EqualValues(t, 110, save.Sect.Res.Stone)
				assert.Equal(t, model.GameCenterDay(now), save.Hero.Day)
				assert.Equal(t, 1, save.Hero.DayRepeats)
				assert.Zero(t, save.Hero.Salvaged)
			}
			won := player.ok(http.MethodPost, path+"/clear", req)
			require.Equal(t, true, won["ended"].(map[string]any)["won"])
			checkReward(won)
			retry := player.ok(http.MethodPost, path+"/clear", req)
			assert.Equal(t, true, retry["replayed"])
			checkReward(retry)
			checkReward(player.ok(http.MethodPost, path+"/action", map[string]any{"action": "sync"}))
		})
	}
}

func TestHeroStartRequiresDuelVersion(t *testing.T) {
	require.NoError(t, i18n.Init())
	const path = "/api/game/wendao/hero/action"
	for _, action := range []string{"fight", "climb", "trial"} {
		t.Run(action, func(t *testing.T) {
			player := newGameTestEnv(t, sectSettings()).player(0, gameTestIpA)
			player.ok(http.MethodPost, path, map[string]any{"action": "create", "class": dungeon.ClassWarrior})
			stats := wendao.HeroStats{Wins: 3, Losses: 1}
			editWendao(t, player, func(save *wendao.Save) {
				h := save.Hero
				for _, id := range []string{"c1_oath", "c1_boss", wendao.StepsUnlock} {
					h.Nodes[id] = &wendao.NodeRecord{Clears: 1}
				}
				h.Potions[dungeon.PotionHeal] = 4
				h.Buffs[wendao.ElixirGuard] = &wendao.Buff{Power: 8, Left: 3}
				h.Stats = stats
			})
			req := map[string]any{"action": action, "request_id": "versioned-start"}
			switch action {
			case "fight":
				req["node"] = "c1_backhill"
			case "trial":
				player.ok(http.MethodPost, path, map[string]any{"action": "sync"})
				editWendao(t, player, func(save *wendao.Save) {
					// 固定非空明天象，确保本关会消耗丹符。
					save.Hero.Weekly.Trials[0].Sign = wendao.SignIron
				})
				req["index"] = 1
			}
			refresh := i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoDuelVersion)
			assert.Equal(t, refresh, player.fails(http.MethodPost, path, req))
			req["duel_version"] = 2
			assert.Equal(t, refresh, player.fails(http.MethodPost, path, req))
			save, err := loadWendaoSave(player.user.Id)
			require.NoError(t, err)
			assert.Nil(t, save.Hero.Battle)
			assert.Equal(t, 4, save.Hero.Potions[dungeon.PotionHeal])
			assert.Equal(t, 3, save.Hero.Buffs[wendao.ElixirGuard].Left)
			assert.Equal(t, stats, save.Hero.Stats)

			req["duel_version"] = 1
			start := player.ok(http.MethodPost, path, req)
			require.NotEmpty(t, start["fight"])
			retry := player.ok(http.MethodPost, path, req)
			assert.Equal(t, true, retry["replayed"])
			assert.Equal(t, start["fight"], retry["fight"])
			save, err = loadWendaoSave(player.user.Id)
			require.NoError(t, err)
			require.NotNil(t, save.Hero.Battle)
			assert.Equal(t, 1, save.Hero.Potions[dungeon.PotionHeal])
			assert.Equal(t, 2, save.Hero.Buffs[wendao.ElixirGuard].Left)
			assert.Equal(t, stats, save.Hero.Stats)
		})
	}
}

// 历练必须交服务端能重放到结束的操作，且不能提前交；结算只认重放的输赢，断网重交不再发奖励，也不改变后来新开的战斗。
func TestWendaoJourneyReplaySettlesOnce(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	// 提前提交按收包时刻判断。固定服务端时钟，避免写入测试存档的耗时被算进战斗。
	previous := wendaoNow
	wendaoNow = func() time.Time { return time.Date(2026, 1, 4, 12, 0, 0, 0, time.Local) }
	t.Cleanup(func() { wendaoNow = previous })
	player := env.player(19, gameTestIpA)
	path := "/api/game/wendao/hero"
	player.ok(http.MethodPost, path+"/action", map[string]any{"action": "create", "class": dungeon.ClassWarrior})
	player.ok(http.MethodPost, path+"/action", map[string]any{"action": "visit", "node": "c1_oath"})
	start := map[string]any{"action": "fight", "duel_version": heroDuelVersion, "node": "c1_backhill", "request_id": "journey-start-1"}
	issued := player.ok(http.MethodPost, path+"/action", start)
	again := player.ok(http.MethodPost, path+"/action", start)
	assert.Equal(t, true, again["replayed"])
	assert.Equal(t, issued["fight"], again["fight"], "lost start answers recover the same opening")
	player.fails(http.MethodPost, path+"/action", map[string]any{"action": "battle", "move": "end"})
	player.fails(http.MethodPost, path+"/clear", map[string]any{"inputs": "AA"})
	request, result := journeyReplay(t, player, true)
	bad := map[string]any{"inputs": "%%%", "seed": request["seed"], "issued": request["issued"], "battle_token": request["battle_token"]}
	player.fails(http.MethodPost, path+"/clear", bad)
	bad["inputs"] = doufa.EncodeInputs([]int{doufa.Pack(-1, -1, doufa.BtnAttack)})
	player.fails(http.MethodPost, path+"/clear", bad)
	// 把服务端发出时间改回现在，即使操作记录确实能赢，也不能在相应时间之前交。
	now := wendaoNow().Unix()
	editWendao(t, player, func(save *wendao.Save) { save.Hero.Battle.Fight.Issued = now })
	tooFast := map[string]any{"inputs": request["inputs"], "seed": request["seed"], "issued": now, "battle_token": request["battle_token"]}
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameReplayInvalid), player.fails(http.MethodPost, path+"/clear", tooFast))
	editWendao(t, player, func(save *wendao.Save) { save.Hero.Battle.Fight.Issued = request["issued"].(int64) })

	before := player.ok(http.MethodGet, path, nil)
	request["request_id"] = "journey-clear-1"
	won := player.ok(http.MethodPost, path+"/clear", request)
	ended := won["ended"].(map[string]any)
	assert.Equal(t, true, ended["won"])
	assert.EqualValues(t, result.Tick, ended["ticks"])
	assert.EqualValues(t, result.Kills, ended["kills"])
	assert.Nil(t, won["hero"].(map[string]any)["battle"])
	assert.Greater(t, won["res"].(map[string]any)["stone"], before["res"].(map[string]any)["stone"])
	assert.Equal(t, 19.0, player.balance(), "journey fights never issue game coins")
	retried := player.ok(http.MethodPost, path+"/clear", request)
	assert.Equal(t, true, retried["replayed"])
	assert.Equal(t, won["res"], retried["res"])

	newFight := player.ok(http.MethodPost, path+"/action", map[string]any{"action": "fight", "duel_version": heroDuelVersion, "node": "c1_backhill", "request_id": "journey-start-2"})
	oldStart := player.ok(http.MethodPost, path+"/action", start)
	assert.NotContains(t, oldStart, "fight", "an old start receipt cannot disclose a later opening")
	oldClear := player.ok(http.MethodPost, path+"/clear", request)
	assert.Equal(t, true, oldClear["replayed"])
	assert.Equal(t, newFight["hero"].(map[string]any)["battle"], oldClear["hero"].(map[string]any)["battle"])
	delete(request, "request_id")
	player.fails(http.MethodPost, path+"/clear", request)
	player.fails(http.MethodPost, path+"/action", map[string]any{"action": "flee", "battle_token": request["battle_token"]})
	player.ok(http.MethodPost, path+"/action", map[string]any{"action": "flee", "battle_token": newFight["hero"].(map[string]any)["battle"].(map[string]any)["token"]})
	player.ok(http.MethodPost, path+"/action", map[string]any{"action": "fight", "duel_version": heroDuelVersion, "node": "c1_backhill"})
	lostReplay, _ := journeyReplay(t, player, false)
	lost := player.ok(http.MethodPost, path+"/clear", lostReplay)
	assert.Equal(t, false, lost["ended"].(map[string]any)["won"])
	assert.Equal(t, won["hero"].(map[string]any)["nodes"], lost["hero"].(map[string]any)["nodes"], "a defeat cannot clear a node")
	assert.Equal(t, 19.0, player.balance())
}

func TestHeroInjurySettlesWithCurrentAlliance(t *testing.T) {
	require.NoError(t, i18n.Init())
	for _, tc := range []struct {
		ending       string
		level, stone int
	}{
		{"flee", 0, 500}, {"flee", 5, 575},
		{"lost", 0, 500}, {"lost", 5, 575},
	} {
		t.Run(fmt.Sprintf("%s/level%d", tc.ending, tc.level), func(t *testing.T) {
			env := newGameTestEnv(t, sectSettings())
			synctest.Test(t, func(t *testing.T) {
				player := env.player(0, gameTestIpA)
				const path = "/api/game/wendao/hero"
				player.ok(http.MethodPost, path+"/action", map[string]any{"action": "create", "class": dungeon.ClassWarrior})
				player.ok(http.MethodPost, path+"/action", map[string]any{"action": "visit", "node": "c1_oath"})
				start := player.ok(http.MethodPost, path+"/action", map[string]any{"action": "fight", "duel_version": heroDuelVersion, "node": "c1_backhill"})
				if tc.level > 0 {
					alliance := &model.SectAlliance{Name: "青云", Level: tc.level}
					require.NoError(t, env.db.Create(alliance).Error)
					require.NoError(t, env.db.Create(&model.SectAllianceMember{UserId: player.user.Id, AllianceId: alliance.Id}).Error)
				}
				now := common.GetTimestamp()
				editWendao(t, player, func(save *wendao.Save) {
					s := wendao.NewSect(1, now-3600)
					s.Buildings[wendao.BuildingHall], s.Buildings[wendao.BuildingArray] = 10, 10
					s.Res, s.AllianceLevel = wendao.Cost{}, 5-tc.level
					teacher, student := s.Disciples[0], s.Disciples[1]
					teacher.Realm = wendao.LineageMinRealm
					student.TeacherId, student.Talent, student.Trait = teacher.Id, 3, wendao.TraitSteady
					save.Sect, save.Hero.Battle.Team = s, []int{teacher.Id}
				})
				if tc.ending == "flee" {
					player.ok(http.MethodPost, path+"/action", map[string]any{"action": "flee", "battle_token": start["fight"].(map[string]any)["token"]})
				} else {
					request, _ := journeyReplay(t, player, false)
					player.ok(http.MethodPost, path+"/clear", request)
				}
				save, err := loadWendaoSave(player.user.Id)
				require.NoError(t, err)
				s := save.Sect
				assert.Equal(t, tc.level, s.AllianceLevel)
				assert.Equal(t, tc.stone, s.Res.Stone)
				assert.Greater(t, s.Disciples[0].Injured, now)
				assert.InDelta(t, 92, s.Disciples[1].Exp, 1e-9)
				assert.Empty(t, s.Tick(now))
				assert.Equal(t, tc.stone, s.Res.Stone)
			})
		})
	}
}

// 退回旧版本时遇到更新版本写的存档：读的接口给出明确提示，改写的接口拒绝，存档原样不动。
func TestNewerWendaoSaveIsNotOverwritten(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	player := env.player(0, gameTestIpA)
	newer := fmt.Sprintf(`{"schema":%d,"sect":{"res":{"stone":5}},"hero":{"class":"mage"},"future":{"x":1}}`, wendao.SaveSchema+1)
	_, err := model.UpdateGameSave(player.user.Id, wendao.SaveKey, func(string) (string, error) { return newer, nil })
	require.NoError(t, err)

	refused := i18n.Translate(i18n.DefaultLang, i18n.MsgGameWendaoNewerSave)
	assert.Equal(t, refused, player.fails(http.MethodGet, "/api/game/wendao", nil))
	assert.Equal(t, refused, player.fails(http.MethodGet, "/api/game/wendao/hero", nil))
	assert.Equal(t, refused, player.fails(http.MethodPost, "/api/game/wendao/hero/action", map[string]any{"action": "sync"}))
	assert.Equal(t, refused, player.fails(http.MethodPost, "/api/game/wendao/sect/action", map[string]any{"action": "sync"}))

	stored, err := model.GetGameSave(player.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	assert.Equal(t, newer, stored)
}

// 问道页顶上的目标与待办：按存档算，只读不写；大比今天的奖励没领满时提醒，大比不发奖励时不提。
func TestWendaoAgendaThroughTheApi(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	player := env.player(0, gameTestIpA)
	path := "/api/game/wendao/agenda"
	todoKeys := func(agenda map[string]any) []string {
		keys := []string{}
		for _, todo := range agenda["todos"].([]any) {
			keys = append(keys, todo.(map[string]any)["key"].(string))
		}
		return keys
	}

	empty := player.ok(http.MethodGet, path, nil)
	assert.Equal(t, "create", empty["goal"].(map[string]any)["key"])
	assert.Empty(t, empty["todos"], "nothing to do before the sect exists")

	player.ok(http.MethodPost, "/api/game/wendao/hero/action", map[string]any{"action": "create", "class": dungeon.ClassWarrior})
	editSect(t, player, func(s *wendao.Sect) {
		s.Missions = []*wendao.Mission{{Id: 1, Key: "patrol", Start: 1, End: 2}}
	})
	before, err := model.GetGameSave(player.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	agenda := player.ok(http.MethodGet, path, nil)
	goal := agenda["goal"].(map[string]any)
	assert.Equal(t, "node", goal["key"])
	assert.Equal(t, "c1_oath", goal["s"])
	assert.Equal(t, []string{"missions", "garden_empty", "bounties", "tournament_reward"}, todoKeys(agenda))
	after, err := model.GetGameSave(player.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	assert.Equal(t, before, after, "reading the agenda does not write the save")

	setting := sectSettings()
	setting.WendaoTournament.DailyRewards = 0
	operation_setting.SetGameSettingForTest(setting)
	assert.Equal(t, []string{"missions", "garden_empty", "bounties"}, todoKeys(player.ok(http.MethodGet, path, nil)))

	setting.Wendao.Enabled = false
	operation_setting.SetGameSettingForTest(setting)
	player.fails(http.MethodGet, path, nil)
}

// 周天试炼通过接口：打败第一章首领之前没有；之后读主角能看到这一周的三关，开战记着是第几关，规则里有天象表。
func TestWendaoTrialThroughTheApi(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	player := env.player(0, gameTestIpA)
	path := "/api/game/wendao/hero"

	created := player.ok(http.MethodPost, path+"/action", map[string]any{"action": "create", "class": dungeon.ClassWarrior})
	assert.Nil(t, created["hero"].(map[string]any)["weekly"])
	player.fails(http.MethodPost, path+"/action", map[string]any{"action": "trial", "duel_version": heroDuelVersion, "index": 1})

	_, err := model.UpdateGameSave(player.user.Id, wendao.SaveKey, func(data string) (string, error) {
		return wendao.UpdateSave(data, func(save *wendao.Save) error {
			for i := range wendao.JourneyNodes {
				if n := &wendao.JourneyNodes[i]; n.Chapter == 0 {
					save.Hero.Nodes[n.Id] = &wendao.NodeRecord{Clears: 1}
				}
			}
			return nil
		})
	})
	require.NoError(t, err)
	weekly := player.ok(http.MethodGet, path, nil)["hero"].(map[string]any)["weekly"].(map[string]any)
	assert.Len(t, weekly["trials"], wendao.WeeklyTrials)
	assert.Equal(t, float64(0), weekly["chapter"])
	assert.Greater(t, weekly["ends"], float64(0))

	fight := player.ok(http.MethodPost, path+"/action", map[string]any{"action": "trial", "duel_version": heroDuelVersion, "index": 2})
	battle := fight["hero"].(map[string]any)["battle"].(map[string]any)
	assert.Equal(t, float64(2), battle["trial"])
	player.ok(http.MethodPost, path+"/action", map[string]any{"action": "flee", "battle_token": battle["token"]})

	journey := player.ok(http.MethodGet, "/api/game/wendao", nil)["journey"].(map[string]any)
	assert.Len(t, journey["weekly"].(map[string]any)["signs"], len(wendao.WeeklySigns))
}

// 模拟请求在存档锁前等待，锁内读出存档时刚好跨过午夜。
func crossMidnightOnSaveLock(t *testing.T, env *gameTestEnv, before time.Time) {
	t.Helper()
	previous := wendaoNow
	now := before
	wendaoNow = func() time.Time { return now }
	t.Cleanup(func() { wendaoNow = previous })
	const callback = "wendao-midnight"
	require.NoError(t, env.db.Callback().Query().After("gorm:query").Register(callback, func(tx *gorm.DB) {
		if _, locked := tx.Statement.Dest.(*model.GameSave); locked {
			now = before.Add(time.Second)
		}
	}))
	t.Cleanup(func() { require.NoError(t, env.db.Callback().Query().Remove(callback)) })
}

func TestTideDelayedDeliveryAndReplayAcrossMidnight(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	player := env.player(0, gameTestIpA)
	const path = "/api/game/wendao/hero/action"
	before := time.Date(2024, 1, 1, 23, 59, 59, 0, time.Local)
	previous := wendaoNow
	wendaoNow = func() time.Time { return before }
	t.Cleanup(func() { wendaoNow = previous })
	player.ok(http.MethodPost, path, map[string]any{"action": "create", "class": "warrior"})
	editSect(t, player, func(s *wendao.Sect) { s.Res.Herb = 40 })
	body := map[string]any{"action": "resolve_tide_encounter", "day": "2024-01-01", "encounter_key": "stargaze_terrace", "option": "a", "request_id": "original"}
	player.ok(http.MethodPost, path, body)
	saved, err := model.GetGameSave(player.user.Id, wendao.SaveKey)
	require.NoError(t, err)

	crossMidnightOnSaveLock(t, env, before)
	body["request_id"] = "late"
	message := player.fails(http.MethodPost, path, body)
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoTideChanged), message)
	body["request_id"] = "original"
	replay := player.ok(http.MethodPost, path, body)
	assert.Equal(t, true, replay["replayed"])
	assert.Empty(t, replay["events"])
	assert.Equal(t, "2024-01-02", replay["hero"].(map[string]any)["tide"].(map[string]any)["day"])
	for field, changed := range map[string]string{"day": "2024-01-02", "encounter_key": "wandering_alchemist"} {
		original := body[field]
		body[field] = changed
		assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoRequestReused), player.fails(http.MethodPost, path, body))
		body[field] = original
	}
	after, err := model.GetGameSave(player.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	assert.Equal(t, saved, after, "late delivery and receipt replay must both be read-only")

	body["request_id"], body["day"], body["encounter_key"] = "late", "2024-01-02", "wandering_alchemist"
	player.ok(http.MethodPost, path, body)
	save, err := loadWendaoSave(player.user.Id)
	require.NoError(t, err)
	assert.Zero(t, save.Sect.Res.Herb)
	assert.Equal(t, 1, save.Sect.Pills[wendao.PillQi])
	assert.Equal(t, 12, save.Hero.Essence)
	assert.Equal(t, 2, save.Hero.TideCount)
}

func TestWendaoHeroTowerJump(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	player := env.player(19, gameTestIpA)
	const path = "/api/game/wendao/hero"
	const action = path + "/action"
	player.ok(http.MethodPost, action, map[string]any{"action": "create", "class": dungeon.ClassWarrior})
	editWendao(t, player, func(save *wendao.Save) {
		save.Hero.Steps = wendao.TowerUnlockSteps
		save.Hero.Tower = &wendao.StarTower{Week: "2000-W01", Floor: 18}
	})
	preview := player.ok(http.MethodGet, path, nil)["hero"].(map[string]any)["tower"].(map[string]any)
	require.Equal(t, true, preview["can_jump"])
	week := preview["week"].(string)
	req := map[string]any{"action": "tower_jump", "expected_week": "2000-W01", "request_id": "jump-a"}
	before, err := model.GetGameSave(player.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState), player.fails(http.MethodPost, action, req))
	after, err := model.GetGameSave(player.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	assert.Equal(t, before, after, "跨周拒绝不能写入切周结果、奖励或收据")

	// 失败不消耗收据。成功后的同号重试只读回进度，换号也不能重复领取。
	req["expected_week"] = week
	result := player.ok(http.MethodPost, action, req)
	assert.NotContains(t, result, "fight")
	tower := result["hero"].(map[string]any)["tower"].(map[string]any)
	assert.Equal(t, false, tower["can_jump"])
	assert.Equal(t, 15.0, tower["floor"])
	assert.Contains(t, result["events"], map[string]any{
		"k": "hero_tower_jump", "n": preview["jump_to"], "stone": preview["jump_stone"], "essence": preview["jump_essence"],
	})
	before, err = model.GetGameSave(player.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	retry := player.ok(http.MethodPost, action, req)
	assert.Equal(t, true, retry["replayed"])
	assert.Empty(t, retry["events"])
	req["expected_week"] = "2000-W01"
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoRequestReused), player.fails(http.MethodPost, action, req))
	req["request_id"], req["expected_week"] = "jump-b", week
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameSectUnavailable), player.fails(http.MethodPost, action, req))
	after, err = model.GetGameSave(player.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	assert.Equal(t, before, after)
	assert.Equal(t, 19.0, player.balance())
	var rewards int64
	require.NoError(t, env.db.Model(&model.GameCoinLog{}).Where("user_id = ? AND type = ?", player.user.Id, model.GameCoinLogTypeGameReward).Count(&rewards).Error)
	assert.Zero(t, rewards)

	top, err := model.ListWendaoTowerTop(1, week)
	require.NoError(t, err)
	require.Len(t, top, 1)
	assert.Equal(t, player.user.Id, top[0].UserId)
	assert.Equal(t, 18, top[0].TowerBestFloor)
	assert.Equal(t, 15, top[0].TowerWeekFloor)
}

func TestWendaoHeroTribulationReceipts(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	player := env.player(19, gameTestIpA)
	const path = "/api/game/wendao/hero/action"
	player.ok(http.MethodPost, path, map[string]any{"action": "create", "class": dungeon.ClassWarrior})
	editWendao(t, player, func(save *wendao.Save) {
		save.Hero.Realm = 1
		save.Sect.Res.Stone = 40
	})
	start := map[string]any{"action": "tribulation_start", "item": "stone", "expected_realm": 1, "expected_step": 0}
	player.fails(http.MethodPost, path, start)
	start["request_id"] = "ward"
	player.ok(http.MethodPost, path, start)
	assert.Equal(t, true, player.ok(http.MethodPost, path, start)["replayed"])
	start["expected_step"] = 1
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoRequestReused), player.fails(http.MethodPost, path, start))
	for step := 1; step <= 3; step++ {
		req := map[string]any{"action": "tribulation_strike", "option": "steady", "expected_realm": 1,
			"expected_step": step, "request_id": fmt.Sprintf("strike-%d", step)}
		data := player.ok(http.MethodPost, path, req)
		replay := player.ok(http.MethodPost, path, req)
		assert.Equal(t, true, replay["replayed"])
		assert.Equal(t, data["hero"].(map[string]any)["tribulation"], replay["hero"].(map[string]any)["tribulation"])
		req["request_id"] = fmt.Sprintf("other-%d", step)
		assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState), player.fails(http.MethodPost, path, req))
	}
	saved, err := loadWendaoSave(player.user.Id)
	require.NoError(t, err)
	assert.Equal(t, 100, saved.Sect.Res.Stone)
	assert.Equal(t, 4, saved.Hero.Essence)
	assert.Equal(t, 1, saved.Sect.Rare[wendao.RareLingzhi])
	assert.Equal(t, 19.0, player.balance())
}

func TestWendaoHeroSpiritTreeReceiptAndZeroCoins(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	player := env.player(0, gameTestIpA)
	const path = "/api/game/wendao/hero/action"
	created := player.ok(http.MethodPost, path, map[string]any{"action": "create", "class": dungeon.ClassWarrior})
	tree := created["hero"].(map[string]any)["spirit_tree"].(map[string]any)
	assert.EqualValues(t, 12, tree["charges"])
	req := map[string]any{"action": "shake_spirit_tree", "count": 5, "expected_level": 1, "request_id": "five"}
	result := player.ok(http.MethodPost, path, req)
	events := result["events"].([]any)
	require.Len(t, events, 5)
	for i, event := range events {
		ev := event.(map[string]any)
		assert.Equal(t, "spirit_tree", ev["k"])
		assert.EqualValues(t, i+1, ev["n"])
		assert.NotEmpty(t, ev["tree"].(map[string]any)["resources"])
	}
	assert.EqualValues(t, 2, events[4].(map[string]any)["tree"].(map[string]any)["level_up"])
	before, err := model.GetGameSave(player.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	replay := player.ok(http.MethodPost, path, req)
	assert.Equal(t, true, replay["replayed"])
	assert.Equal(t, events, replay["events"])
	req["count"] = 1
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoRequestReused), player.fails(http.MethodPost, path, req))
	req["request_id"] = "stale"
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState), player.fails(http.MethodPost, path, req))
	for _, count := range []int{-1, 0, 2, 6} {
		player.fails(http.MethodPost, path, map[string]any{"action": "shake_spirit_tree", "count": count})
	}
	after, err := model.GetGameSave(player.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	assert.Equal(t, before, after)
	single := player.ok(http.MethodPost, path, map[string]any{"action": "shake_spirit_tree"})
	assert.EqualValues(t, 6, single["hero"].(map[string]any)["spirit_tree"].(map[string]any)["charges"])
	assert.Equal(t, 0.0, player.balance())
	var logs int64
	require.NoError(t, env.db.Model(&model.GameCoinLog{}).Where("user_id = ?", player.user.Id).Count(&logs).Error)
	assert.Zero(t, logs)
}

func TestWendaoHeroRoadGuards(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	player := env.player(0, gameTestIpA)
	const path = "/api/game/wendao/hero/action"
	december := time.Date(2026, 12, 31, 23, 59, 59, 0, time.Local)
	previous := wendaoNow
	wendaoNow = func() time.Time { return december }
	t.Cleanup(func() { wendaoNow = previous })
	player.ok(http.MethodPost, path, map[string]any{"action": "create", "class": dungeon.ClassWarrior})
	// 请求排队期间，另一页已在新月解锁全部档位并填满最后一格。
	editWendao(t, player, func(save *wendao.Save) {
		h := save.Hero
		h.AddRoadPoints("2027-01", wendao.RoadMaxPoints)
		for id := 1; id <= wendao.MaxGearBag; id++ {
			h.GearBag = append(h.GearBag, &wendao.Gear{Id: id, Slot: wendao.EquipPendant})
		}
		h.NextGear = wendao.MaxGearBag
	})
	before, err := model.GetGameSave(player.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	crossMidnightOnSaveLock(t, env, december)
	stale := i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState)
	invalid := i18n.Translate(i18n.LangEn, i18n.MsgInvalidParams)
	for _, tc := range []struct {
		name    string
		fields  map[string]any
		message string
	}{
		{"missing index", map[string]any{}, invalid},
		{"null index", map[string]any{"index": nil}, invalid},
		{"previous month", map[string]any{"index": -1, "expected_month": "2026-12", "confirm_overflow": true}, stale},
		{"empty month", map[string]any{"index": 0, "expected_month": ""}, stale},
		{"single without confirmation", map[string]any{"index": 9}, stale},
		{"all without confirmation", map[string]any{"index": -1, "expected_month": "2027-01"}, stale},
		{"explicit refusal", map[string]any{"index": -1, "confirm_overflow": false}, stale},
	} {
		t.Run(tc.name, func(t *testing.T) {
			tc.fields["action"], tc.fields["request_id"] = "claim_road", "road-claim"
			assert.Equal(t, tc.message, player.fails(http.MethodPost, path, tc.fields))
			after, err := model.GetGameSave(player.user.Id, wendao.SaveKey)
			require.NoError(t, err)
			assert.Equal(t, before, after, "rejection must roll back daily resets, RNG, resources, claim bits and receipt")
		})
	}

	// 老页面仍可以显式领取第 1 档；满包不应挡住其他档。
	first := map[string]any{"action": "claim_road", "index": 0, "request_id": "road-first"}
	player.ok(http.MethodPost, path, first)
	assert.Equal(t, true, player.ok(http.MethodPost, path, first)["replayed"])
	delete(first, "index")
	assert.Equal(t, invalid, player.fails(http.MethodPost, path, first))
	first["index"] = nil
	assert.Equal(t, invalid, player.fails(http.MethodPost, path, first))

	req := map[string]any{
		"action": "claim_road", "index": -1, "request_id": "road-claim",
		"expected_month": "2027-01", "confirm_overflow": true,
	}
	result := player.ok(http.MethodPost, path, req)
	hero := result["hero"].(map[string]any)
	assert.EqualValues(t, 1023, hero["road"].(map[string]any)["claimed"])
	assert.Len(t, hero["gear_bag"], wendao.MaxGearBag)
	var converted int
	for _, raw := range result["events"].([]any) {
		event := raw.(map[string]any)
		if event["k"] == "hero_gear_overflow" {
			converted++
			assert.EqualValues(t, 790+event["n"].(float64), hero["essence"])
		}
	}
	assert.Equal(t, 1, converted)
	replay := player.ok(http.MethodPost, path, req)
	assert.Equal(t, true, replay["replayed"])
	assert.Empty(t, replay["events"])
	assert.Equal(t, hero["essence"], replay["hero"].(map[string]any)["essence"])
	req["confirm_overflow"] = false
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoRequestReused), player.fails(http.MethodPost, path, req))
}

func TestWendaoHeroTrialExpectedWeek(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	player := env.player(0, gameTestIpA)
	const path = "/api/game/wendao/hero"
	sunday := time.Date(2026, 11, 8, 23, 59, 59, 0, time.Local)
	previous := wendaoNow
	wendaoNow = func() time.Time { return sunday }
	t.Cleanup(func() { wendaoNow = previous })
	player.ok(http.MethodPost, path+"/action", map[string]any{"action": "create", "class": dungeon.ClassWarrior})
	editWendao(t, player, func(save *wendao.Save) {
		save.Hero.Nodes["c1_boss"] = &wendao.NodeRecord{Clears: 1}
		save.Hero.Potions[dungeon.PotionFire] = 1
	})
	hero := player.ok(http.MethodGet, path, nil)["hero"].(map[string]any)
	req := map[string]any{
		"action": "trial", "index": 1, "duel_version": heroDuelVersion,
		"request_id": "trial-1", "expected_week": hero["weekly"].(map[string]any)["week"],
	}
	before, err := model.GetGameSave(player.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	crossMidnightOnSaveLock(t, env, sunday)
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState), player.fails(http.MethodPost, path+"/action", req))
	after, err := model.GetGameSave(player.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	assert.Equal(t, before, after, "no potion, battle or receipt should change")
	req["expected_week"] = "2026-W46"
	start := player.ok(http.MethodPost, path+"/action", req)
	battle := start["hero"].(map[string]any)["battle"].(map[string]any)
	assert.Equal(t, "2026-W46", battle["week"])
	assert.Equal(t, []any{dungeon.PotionFire}, battle["carried"])
}

func TestHeroClearAcrossDayMonthAndWeek(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	player := env.player(0, gameTestIpA)
	const path = "/api/game/wendao/hero"
	sunday := time.Date(2023, 12, 31, 23, 59, 59, 0, time.Local)
	monday := sunday.Add(time.Second)
	previous := wendaoNow
	wendaoNow = func() time.Time { return sunday }
	t.Cleanup(func() { wendaoNow = previous })
	player.ok(http.MethodPost, path+"/action", map[string]any{"action": "create", "class": dungeon.ClassWarrior})
	editWendao(t, player, func(save *wendao.Save) {
		save.Hero.Nodes["c1_boss"] = &wendao.NodeRecord{Clears: 1}
		save.Hero.AddRoadPoints("2023-12", 900)
	})
	player.ok(http.MethodPost, path+"/action", map[string]any{"action": "trial", "index": 1, "duel_version": heroDuelVersion})
	req, _ := journeyReplay(t, player, true)
	req["request_id"] = "year-end-clear"
	// 收包时开战还不到一秒，即使整份操作能重放获胜，也不应进入结算或消费收据。
	issued := time.Unix(req["issued"].(int64), 0)
	wendaoNow = func() time.Time { return issued }
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameReplayInvalid), player.fails(http.MethodPost, path+"/clear", req))

	crossMidnightOnSaveLock(t, env, sunday)
	result := player.ok(http.MethodPost, path+"/clear", req)
	require.Equal(t, true, result["ended"].(map[string]any)["won"])
	hero := result["hero"].(map[string]any)
	assert.EqualValues(t, monday.Unix(), hero["now"])
	assert.Equal(t, "2024-01-01", hero["tide"].(map[string]any)["day"])
	assert.Equal(t, "2024-01", hero["road"].(map[string]any)["month"])
	assert.EqualValues(t, wendao.RoadPtsBattle, hero["road"].(map[string]any)["points"])
	assert.Equal(t, "2024-W01", hero["weekly"].(map[string]any)["week"])
	assert.Equal(t, []any{false, false, false}, hero["weekly"].(map[string]any)["cleared"])
	save, err := loadWendaoSave(player.user.Id)
	require.NoError(t, err)
	assert.Equal(t, "2024-01-01", save.Sect.Daily.Day)
	assert.Equal(t, save.Sect.Daily.Day, save.Hero.Day)
	assert.Equal(t, save.Hero.Day, save.Duels.Day)
	assert.Equal(t, "2024-01", save.Hero.Road.Month)
	assert.Equal(t, wendao.RoadPtsBattle, save.Hero.Road.Points)
	assert.Equal(t, "2023-W52", save.Hero.Weekly.Week)
	assert.Equal(t, []bool{true, false, false}, save.Hero.Weekly.Cleared)
	receipt := save.Receipt("year-end-clear")
	require.NotNil(t, receipt)
	assert.Equal(t, monday.Unix(), receipt.At)
}

func TestWendaoHeroSparkReceiptsAndIsolation(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	player := env.player(19, gameTestIpA)
	// 初始余额由测试夹具入账，核对整个流程没有新增流水。
	var initialLogs int64
	require.NoError(t, env.db.Model(&model.GameCoinLog{}).Where("user_id = ?", player.user.Id).Count(&initialLogs).Error)
	const path = "/api/game/wendao/hero/action"
	previous := wendaoNow
	now := time.Date(2026, 12, 25, 23, 30, 0, 0, time.Local)
	wendaoNow = func() time.Time { return now }
	t.Cleanup(func() { wendaoNow = previous })
	player.ok(http.MethodPost, path, map[string]any{"action": "create", "class": dungeon.ClassMage})
	editWendao(t, player, func(sv *wendao.Save) {
		sv.Rift.Crystals, sv.Rift.Runs = 123, 5
		sv.AbyssLoot = wendao.LootDay{Day: "2026-12-25", Runs: 2}
	})
	original, err := loadWendaoSave(player.user.Id)
	require.NoError(t, err)
	stale := i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState)
	reused := i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoRequestReused)
	shake := map[string]any{"action": "shake_spirit_tree"}
	data := player.ok(http.MethodPost, path, shake)
	spark := data["hero"].(map[string]any)["spark"].(map[string]any)
	id := spark["id"].(string)
	require.NotEmpty(t, id)
	assert.EqualValues(t, now.Unix()+1800, spark["expires_at"])
	before, err := model.GetGameSave(player.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	req := map[string]any{"action": "claim_spark", "spark_id": id, "choice": 0}
	player.fails(http.MethodPost, path, req)
	req["request_id"] = "spark-0"
	for _, choice := range []any{nil, -1, 3} {
		req["choice"] = choice
		player.fails(http.MethodPost, path, req)
	}
	delete(req, "choice")
	player.fails(http.MethodPost, path, req)
	req["choice"], req["spark_id"] = 0, "stale"
	assert.Equal(t, stale, player.fails(http.MethodPost, path, req))
	after, err := model.GetGameSave(player.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	require.Equal(t, before, after, "无效请求不写入收据或存档")

	req["spark_id"] = id
	claimed := player.ok(http.MethodPost, path, req)
	assert.NotContains(t, claimed["hero"], "spark")
	assert.Equal(t, []any{map[string]any{
		"k": "hero_spark", "s": spark["kind"], "n": 0.0, "stone": 60.0, "herb": 30.0, "ore": 20.0,
	}}, claimed["events"])
	assert.Equal(t, data["res"].(map[string]any)["stone"].(float64)+60, claimed["res"].(map[string]any)["stone"])
	before, err = model.GetGameSave(player.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	replayed := player.ok(http.MethodPost, path, req)
	assert.Equal(t, true, replayed["replayed"])
	assert.Equal(t, claimed["events"], replayed["events"])
	assert.Equal(t, claimed["res"], replayed["res"])
	req["choice"] = 1
	assert.Equal(t, reused, player.fails(http.MethodPost, path, req))
	delete(req, "choice")
	assert.Equal(t, reused, player.fails(http.MethodPost, path, req))
	req["choice"], req["spark_id"] = 0, "changed"
	assert.Equal(t, reused, player.fails(http.MethodPost, path, req))
	req["request_id"], req["spark_id"] = "other", id
	assert.Equal(t, stale, player.fails(http.MethodPost, path, req))
	after, err = model.GetGameSave(player.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	assert.Equal(t, before, after)

	for _, choice := range []int{1, 2} {
		player.ok(http.MethodPost, path, shake)
		drop := player.ok(http.MethodPost, path, shake)
		next := drop["hero"].(map[string]any)["spark"].(map[string]any)
		req["spark_id"], req["choice"], req["request_id"] = next["id"], choice, fmt.Sprintf("spark-%d", choice)
		result := player.ok(http.MethodPost, path, req)
		events := result["events"].([]any)
		require.NotEmpty(t, events)
		reward := events[len(events)-1].(map[string]any)
		assert.Equal(t, "hero_spark", reward["k"])
		assert.EqualValues(t, choice, reward["n"])
		if choice == 1 {
			assert.EqualValues(t, 5, reward["essence"])
			assert.EqualValues(t, 25, reward["exp"])
		} else {
			assert.Contains(t, []float64{30, 120}, reward["stone"])
		}
		assert.Equal(t, events, player.ok(http.MethodPost, path, req)["events"])
	}
	player.ok(http.MethodPost, path, shake)
	drop := player.ok(http.MethodPost, path, shake)
	next := drop["hero"].(map[string]any)["spark"].(map[string]any)
	req["spark_id"], req["request_id"] = next["id"], "expired"
	before, err = model.GetGameSave(player.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	// 发起时卡片还剩 1 秒，排队拿到锁时恰好到期并跨日。
	crossMidnightOnSaveLock(t, env, now.Add(30*time.Minute-time.Second))
	assert.Equal(t, stale, player.fails(http.MethodPost, path, req))
	// 已结算的旧卡重试仍返回原收获，不重领，也不把已过期的新卡展示给玩家。
	replayed = player.ok(http.MethodPost, path, map[string]any{
		"action": "claim_spark", "spark_id": id, "choice": 0, "request_id": "spark-0",
	})
	assert.Equal(t, true, replayed["replayed"])
	assert.Equal(t, claimed["events"], replayed["events"])
	assert.NotContains(t, replayed["hero"], "spark")
	after, err = model.GetGameSave(player.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	assert.Equal(t, before, after)
	saved, err := loadWendaoSave(player.user.Id)
	require.NoError(t, err)
	assert.Equal(t, original.Rift, saved.Rift)
	assert.Equal(t, original.AbyssLoot, saved.AbyssLoot)
	assert.Equal(t, 19.0, player.balance())
	var logs int64
	require.NoError(t, env.db.Model(&model.GameCoinLog{}).Where("user_id = ?", player.user.Id).Count(&logs).Error)
	assert.Equal(t, initialLogs, logs)
}
