package controller

import (
	"errors"
	"net/http"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/dungeon"
	"github.com/QuantumNous/new-api/pkg/wendao"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

func TestWendaoForgePityTemperReceiptsAndUTC(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	player := env.player(0, gameTestIpA)
	const hero = "/api/game/wendao/hero"
	const path = hero + "/action"
	const day = "2026-12-25"
	// 服务器本地已是 26 日，UTC 还有一秒才切日。
	now := time.Date(2026, 12, 26, 7, 59, 59, 0, time.FixedZone("UTC+8", 8*3600))
	previous := wendaoNow
	wendaoNow = func() time.Time { return now }
	t.Cleanup(func() { wendaoNow = previous })
	player.ok(http.MethodPost, path, map[string]any{"action": "create", "class": dungeon.ClassWarrior})
	editWendao(t, player, func(save *wendao.Save) {
		save.Hero.Cave[wendao.RoomForge] = 1
		save.Hero.ForgePity = 4
		save.Sect.Res = wendao.Cost{Stone: 120, Ore: 60}
		save.Rift.Crystals = 17
		save.AbyssLoot = wendao.LootDay{Day: day, Runs: 2}
	})
	before := saveOf(t, player)
	row := wendaoSaveRow(t, player)
	get := player.ok(http.MethodGet, hero, nil)
	view := get["hero"].(map[string]any)["forge_pity"].(map[string]any)
	assert.Equal(t, day, view["day"])
	assert.EqualValues(t, 4, view["points"])
	assert.EqualValues(t, 5, view["max"])
	assert.Equal(t, false, view["tempered"])
	for _, body := range []map[string]any{
		{"action": "forge_temper", "expected_day": day},
		{"action": "forge_temper", "expected_day": day, "request_id": "   "},
		{"action": "forge_temper", "request_id": "warm"},
		{"action": "forge_temper", "expected_day": nil, "request_id": "warm"},
		{"action": "forge_temper", "expected_day": 20261225, "request_id": "warm"},
		{"action": "forge_temper", "expected_day": "2026-02-29", "request_id": "warm"},
		{"action": "forge_temper", "expected_day": day + "T00:00:00Z", "request_id": "warm"},
	} {
		assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgInvalidParams), player.fails(http.MethodPost, path, body))
	}
	future := map[string]any{"action": "forge_temper", "expected_day": "2026-12-26", "request_id": "warm"}
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState), player.fails(http.MethodPost, path, future))
	assert.Equal(t, row, wendaoSaveRow(t, player))

	temper := map[string]any{"action": "forge_temper", "expected_day": day, "request_id": "warm"}
	result := player.ok(http.MethodPost, path, temper)
	h := result["hero"].(map[string]any)
	pity := h["forge_pity"].(map[string]any)
	assert.Equal(t, true, pity["tempered"])
	assert.EqualValues(t, 5, pity["points"])
	assert.Equal(t, []any{0.0, 0.0, 0.0, 100.0, 0.0}, h["forge_odds"].(map[string]any)[""])
	assert.Equal(t, wendao.Cost{Stone: 150, Ore: 75}, saveOf(t, player).Sect.Res)
	row = wendaoSaveRow(t, player)
	replayed := player.ok(http.MethodPost, path, temper)
	assert.Equal(t, true, replayed["replayed"])
	assert.Empty(t, replayed["events"])
	assert.Equal(t, pity, replayed["hero"].(map[string]any)["forge_pity"])
	retry := map[string]any{"action": "forge_temper", "expected_day": day, "request_id": "retry"}
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameSectUnavailable), player.fails(http.MethodPost, path, retry))
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoRequestReused), player.fails(http.MethodPost, path, future))
	assert.Equal(t, row, wendaoSaveRow(t, player))

	forge := map[string]any{"action": "forge_gear", "item": wendao.EquipRobe, "request_id": "forge"}
	player.ok(http.MethodPost, path, forge)
	forged := saveOf(t, player)
	require.Len(t, forged.Hero.GearBag, 1)
	assert.Equal(t, 3, forged.Hero.GearBag[0].Quality)
	assert.Zero(t, forged.Hero.ForgePity)
	row = wendaoSaveRow(t, player)
	assert.Equal(t, true, player.ok(http.MethodPost, path, forge)["replayed"])
	player.fails(http.MethodPost, path, retry)
	assert.Equal(t, row, wendaoSaveRow(t, player))

	crossMidnightOnSaveLock(t, env, now)
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState), player.fails(http.MethodPost, path, retry))
	replayed = player.ok(http.MethodPost, path, temper)
	assert.Equal(t, true, replayed["replayed"])
	next := replayed["hero"].(map[string]any)["forge_pity"].(map[string]any)
	assert.Equal(t, "2026-12-26", next["day"])
	assert.Equal(t, false, next["tempered"])
	assert.Equal(t, row, wendaoSaveRow(t, player))
	retry["expected_day"] = next["day"]
	player.ok(http.MethodPost, path, retry)
	after := saveOf(t, player)
	assert.Equal(t, 1, after.Hero.ForgePity)
	assert.Equal(t, forged.Sect.Res.Stone+30, after.Sect.Res.Stone)
	assert.Equal(t, forged.Sect.Res.Ore+15, after.Sect.Res.Ore)
	assert.Equal(t, before.Rift, after.Rift)
	assert.Equal(t, before.AbyssLoot, after.AbyssLoot)
	assert.Zero(t, player.balance())
	var logs int64
	require.NoError(t, env.db.Model(&model.GameCoinLog{}).Where("user_id = ?", player.user.Id).Count(&logs).Error)
	assert.Zero(t, logs)
}

func TestWendaoForgePityFullBagAndRollback(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	player := env.player(0, gameTestIpA)
	const path = "/api/game/wendao/hero/action"
	now := time.Date(2026, 12, 25, 12, 0, 0, 0, time.UTC)
	previous := wendaoNow
	wendaoNow = func() time.Time { return now }
	t.Cleanup(func() { wendaoNow = previous })
	player.ok(http.MethodPost, path, map[string]any{"action": "create", "class": dungeon.ClassWarrior})
	player.ok(http.MethodPost, riftBase+"/start", map[string]any{"class": dungeon.ClassMage})
	run := riftRun(t, player.user.Id)
	editWendao(t, player, func(save *wendao.Save) {
		h := save.Hero
		h.Cave[wendao.RoomForge], h.ForgePity = 1, 5
		for id := 1; id <= wendao.MaxGearBag; id++ {
			h.GearBag = append(h.GearBag, &wendao.Gear{Id: id, Slot: wendao.EquipRobe})
		}
		h.NextGear = wendao.MaxGearBag
		save.Sect.Res = wendao.Cost{Stone: 120, Ore: 60}
		save.Sect.Rare[wendao.RareFruit] = 1
	})
	temper := map[string]any{"action": "forge_temper", "expected_day": "2026-12-25", "request_id": "gift"}
	forge := map[string]any{"action": "forge_gear", "item": wendao.EquipBoots, "option": wendao.RareFruit, "request_id": "boots"}
	row := wendaoSaveRow(t, player)
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameSectUnavailable), player.fails(http.MethodPost, path, forge))
	assert.Equal(t, row, wendaoSaveRow(t, player), "满包不能扣料、推进随机数、消耗共鸣或记收据")

	// 在 SQL 已写入但事务尚未提交时模拟失败，重试必须仍能用原请求编号。
	const fault = "forge-pity-write-failure"
	failWrite := false
	require.NoError(t, env.db.Callback().Update().After("gorm:update").Register(fault, func(tx *gorm.DB) {
		if _, ok := tx.Statement.Model.(*model.GameSave); ok && failWrite {
			failWrite = false
			tx.AddError(errors.New("save unavailable"))
		}
	}))
	t.Cleanup(func() { require.NoError(t, env.db.Callback().Update().Remove(fault)) })
	failWrite = true
	player.fails(http.MethodPost, path, temper)
	require.False(t, failWrite)
	assert.Equal(t, row, wendaoSaveRow(t, player))
	player.ok(http.MethodPost, path, temper)
	warmed := saveOf(t, player)
	assert.Equal(t, 5, warmed.Hero.ForgePity)
	assert.Equal(t, wendao.Cost{Stone: 150, Ore: 75}, warmed.Sect.Res)
	assert.Equal(t, true, player.ok(http.MethodPost, path, temper)["replayed"])

	editWendao(t, player, func(save *wendao.Save) {
		save.Hero.GearBag = save.Hero.GearBag[:wendao.MaxGearBag-1]
		save.Receipts = nil // 模拟温炉收据已被后续操作挤出。
	})
	row = wendaoSaveRow(t, player)
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameSectUnavailable), player.fails(http.MethodPost, path, temper))
	failWrite = true
	player.fails(http.MethodPost, path, forge)
	require.False(t, failWrite)
	assert.Equal(t, row, wendaoSaveRow(t, player))
	result := player.ok(http.MethodPost, path, forge)
	after := saveOf(t, player)
	require.Len(t, after.Hero.GearBag, wendao.MaxGearBag)
	g := after.Hero.GearBag[wendao.MaxGearBag-1]
	assert.Equal(t, wendao.EquipBoots, g.Slot)
	assert.GreaterOrEqual(t, g.Quality, 3)
	assert.Contains(t, result["events"], map[string]any{"k": "hero_forge_resonance", "n": float64(g.Id), "v": float64(g.Quality)})
	assert.Zero(t, after.Hero.ForgePity)
	assert.Zero(t, after.Sect.Rare[wendao.RareFruit])
	assert.Equal(t, warmed.Rift, after.Rift)
	assert.Equal(t, run, riftRun(t, player.user.Id))
	assert.Zero(t, player.balance())
}
