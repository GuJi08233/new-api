package controller

import (
	"fmt"
	"maps"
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

const treasureHeroPath = "/api/game/wendao/hero"

func newTreasurePlayer(t *testing.T) (*gamePlayer, time.Time) {
	t.Helper()
	require.NoError(t, i18n.Init())
	player := newGameTestEnv(t, sectSettings()).player(0, gameTestIpA)
	before := time.Date(2026, 12, 25, 23, 59, 59, 0, time.Local)
	previous := wendaoNow
	wendaoNow = func() time.Time { return before }
	t.Cleanup(func() { wendaoNow = previous })
	player.ok(http.MethodPost, treasureHeroPath+"/action", map[string]any{"action": "create", "class": dungeon.ClassWarrior})
	editWendao(t, player, func(save *wendao.Save) {
		save.Sect.Res.Stone = 2000
		save.Rift.Crystals = 73
		save.AbyssLoot = wendao.LootDay{Day: model.GameCenterDay(before), Runs: 2}
	})
	return player, before
}

func TestWendaoTreasureShopReceiptsAndIsolation(t *testing.T) {
	player, _ := newTreasurePlayer(t)
	const action = treasureHeroPath + "/action"
	player.ok(http.MethodPost, riftBase+"/start", map[string]any{"class": "mage"})
	run := riftRun(t, player.user.Id)
	before := saveOf(t, player)
	view := player.ok(http.MethodGet, treasureHeroPath, nil)
	shop := view["hero"].(map[string]any)["treasure_shop"].(map[string]any)
	offers := shop["offers"].([]any)
	require.Len(t, offers, 4)
	first := offers[0].(map[string]any)
	buy := map[string]any{"action": "treasure_buy", "index": 0, "request_id": "buy",
		"expected_day": shop["day"], "expected_version": shop["version"]}
	result := player.ok(http.MethodPost, action, buy)
	assert.Equal(t, 2000-first["price_stone"].(float64), result["res"].(map[string]any)["stone"])
	bought := saveOf(t, player)
	require.NotNil(t, bought.Hero.TreasureShop)
	offer := bought.Hero.TreasureShop.Offers[0]
	assert.True(t, offer.Bought)
	assert.Equal(t, first["item"], offer.Item)
	assert.EqualValues(t, first["count"], offer.Count)
	if offer.Item == "break_chest" {
		assert.Equal(t, offer.Count, bought.Sect.Pills[wendao.PillBreak])
		assert.Equal(t, offer.Count, bought.Sect.Pills[wendao.PillQi])
	} else {
		require.NoError(t, before.PutMarketGoods(offer.Item, offer.Count))
		assert.Equal(t, before.Hero.Essence, bought.Hero.Essence)
		assert.Equal(t, before.Sect.Res.Herb, bought.Sect.Res.Herb)
		assert.Equal(t, before.Sect.Res.Ore, bought.Sect.Res.Ore)
		assert.Equal(t, before.Sect.Rare, bought.Sect.Rare)
		assert.Equal(t, before.Sect.Pills, bought.Sect.Pills)
	}
	row := wendaoSaveRow(t, player)
	assert.Equal(t, true, player.ok(http.MethodPost, action, buy)["replayed"])
	delete(buy, "index")
	player.fails(http.MethodPost, action, buy) // missing index must not hit the index=0 receipt
	buy["index"] = 1
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoRequestReused), player.fails(http.MethodPost, action, buy))
	buy["index"], buy["request_id"] = 0, "sold"
	player.fails(http.MethodPost, action, buy)
	assert.Equal(t, row, wendaoSaveRow(t, player))

	refresh := map[string]any{"action": "treasure_refresh", "request_id": "refresh",
		"expected_day": shop["day"], "expected_version": shop["version"]}
	player.ok(http.MethodPost, action, refresh)
	row = wendaoSaveRow(t, player)
	assert.Equal(t, true, player.ok(http.MethodPost, action, refresh)["replayed"])
	refresh["request_id"] = "late"
	for _, body := range []map[string]any{buy, refresh} {
		assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState), player.fails(http.MethodPost, action, body))
	}
	assert.Equal(t, row, wendaoSaveRow(t, player))
	after := saveOf(t, player)
	assert.EqualValues(t, shop["refresh_stone"], bought.Sect.Res.Stone-after.Sect.Res.Stone)
	assert.Equal(t, bought.Hero.TreasureShop.Version+1, after.Hero.TreasureShop.Version)
	assert.Equal(t, before.Rift, after.Rift)
	assert.Equal(t, before.AbyssLoot, after.AbyssLoot)
	assert.Equal(t, run, riftRun(t, player.user.Id))
	assert.Zero(t, player.balance())
	var logs int64
	require.NoError(t, player.env.db.Model(&model.GameCoinLog{}).Where("user_id = ?", player.user.Id).Count(&logs).Error)
	assert.Zero(t, logs)
}

func TestWendaoTreasureShopRequiresQuoteAndReceipt(t *testing.T) {
	player, now := newTreasurePlayer(t)
	row := wendaoSaveRow(t, player)
	for _, kind := range []string{"treasure_buy", "treasure_refresh"} {
		req := map[string]any{"action": kind, "expected_day": model.GameCenterDay(now), "expected_version": 1, "request_id": "missing"}
		fields := []string{"expected_day", "expected_version", "request_id"}
		if kind == "treasure_buy" {
			req["index"] = 0
			fields = append(fields, "index")
		}
		for _, key := range fields {
			body := maps.Clone(req)
			body[key] = nil
			player.fails(http.MethodPost, treasureHeroPath+"/action", body)
		}
	}
	assert.Equal(t, row, wendaoSaveRow(t, player), "invalid requests cannot write receipts or charge stones")
}

func TestWendaoTreasureShopRejectsOlderAccountingDay(t *testing.T) {
	player, now := newTreasurePlayer(t)
	// 宗门已经切到明天，主角仍停在旧日，另一台服务器的时钟落后。
	editWendao(t, player, func(save *wendao.Save) {
		save.Sect.Daily.Day = model.GameCenterDay(now.AddDate(0, 0, 1))
	})
	before := wendaoSaveRow(t, player)
	for _, kind := range []string{"treasure_buy", "treasure_refresh"} {
		body := map[string]any{"action": kind, "index": 0, "expected_day": model.GameCenterDay(now),
			"expected_version": 1, "request_id": kind}
		message := player.fails(http.MethodPost, treasureHeroPath+"/action", body)
		assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState), message)
	}
	assert.Equal(t, before, wendaoSaveRow(t, player))
}

func TestWendaoTreasureShopMidnightAtSaveLock(t *testing.T) {
	player, before := newTreasurePlayer(t)
	const action = treasureHeroPath + "/action"
	day := model.GameCenterDay(before)
	req := map[string]any{"action": "treasure_refresh", "expected_day": day}
	for i := 1; i <= 3; i++ {
		req["expected_version"], req["request_id"] = i, fmt.Sprintf("refresh-%d", i)
		player.ok(http.MethodPost, action, req)
	}
	saved := wendaoSaveRow(t, player)
	req["expected_version"], req["request_id"] = 4, "fourth"
	player.fails(http.MethodPost, action, req)
	assert.Equal(t, saved, wendaoSaveRow(t, player))
	crossMidnightOnSaveLock(t, player.env, before)
	req["action"], req["index"] = "treasure_buy", 1
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState), player.fails(http.MethodPost, action, req))
	replay := player.ok(http.MethodPost, action, map[string]any{"action": "treasure_refresh",
		"expected_day": day, "expected_version": 3, "request_id": "refresh-3"})
	assert.Equal(t, true, replay["replayed"])
	shop := replay["hero"].(map[string]any)["treasure_shop"].(map[string]any)
	assert.Equal(t, "2026-12-26", shop["day"])
	assert.EqualValues(t, 5, shop["version"])
	assert.Zero(t, shop["refreshes"])
	assert.Equal(t, saved, wendaoSaveRow(t, player))
	req["expected_day"], req["expected_version"] = shop["day"], shop["version"]
	player.ok(http.MethodPost, action, req)
	sv := saveOf(t, player)
	assert.True(t, sv.Hero.TreasureShop.Offers[1].Bought)
	assert.Equal(t, 2000-80-160-280-sv.Hero.TreasureShop.Offers[1].PriceStone, sv.Sect.Res.Stone)
}
