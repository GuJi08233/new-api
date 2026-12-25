package controller

import (
	"net/http"
	"strconv"
	"testing"

	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/dungeon"
	"github.com/QuantumNous/new-api/pkg/wendao"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestWendaoTransmogReceiptsAndDaoCard(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	player := env.player(0, gameTestIpA)
	viewer := env.player(0, gameTestIpB)
	const path = "/api/game/wendao/hero/action"
	const cardPath = "/api/game/wendao/dao-card"
	created := player.ok(http.MethodPost, path, map[string]any{"action": "create", "class": dungeon.ClassMage})
	wardrobe := created["hero"].(map[string]any)["transmog"].(map[string]any)
	assert.Equal(t, "azure_frost", wardrobe["equipped"])
	require.Len(t, wardrobe["skins"], 6)
	editWendao(t, player, func(s *wendao.Save) {
		s.Sect.Res.Stone = 300
		s.Rift.Crystals, s.Rift.Runs, s.Rift.BestTribulation = 150, 3, 2
		s.AbyssLoot = wendao.LootDay{Day: gameCenterDay(), Runs: 1}
	})
	start, err := loadWendaoSave(player.user.Id)
	require.NoError(t, err)
	unlock := map[string]any{"action": "transmog_unlock", "item": "crimson_flame", "option": "stone", "request_id": "buy"}
	equip := map[string]any{"action": "transmog_equip", "item": "crimson_flame", "request_id": "wear"}
	player.fails(http.MethodPost, path, equip)
	player.fails(http.MethodPost, path, map[string]any{"action": "transmog_unlock", "item": "crimson_flame", "option": "stone"})
	player.fails(http.MethodPost, path, map[string]any{"action": "transmog_equip", "item": "azure_frost"})
	result := player.ok(http.MethodPost, path, unlock)
	assert.EqualValues(t, 240, result["res"].(map[string]any)["stone"])
	assert.Contains(t, result["events"], map[string]any{"k": "res", "s": "stone", "n": -60.0})
	assert.Equal(t, "azure_frost", player.ok(http.MethodGet, cardPath, nil)["transmog"])
	equipped := player.ok(http.MethodPost, path, equip)
	assert.Equal(t, "crimson_flame", equipped["hero"].(map[string]any)["transmog"].(map[string]any)["equipped"])
	snapshot, err := model.GetGameSave(player.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	for _, req := range []map[string]any{unlock, equip} {
		replay := player.ok(http.MethodPost, path, req)
		assert.Equal(t, true, replay["replayed"])
		assert.Empty(t, replay["events"])
		assert.EqualValues(t, 240, replay["res"].(map[string]any)["stone"])
	}
	msg := player.fails(http.MethodPost, path, map[string]any{"action": "transmog_unlock", "item": "jade_bamboo", "option": "stone", "request_id": "buy"})
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoRequestReused), msg)
	player.fails(http.MethodPost, path, map[string]any{"action": "transmog_unlock", "item": "crimson_flame", "option": "stone", "request_id": "buy-again"})
	after, err := model.GetGameSave(player.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	assert.Equal(t, snapshot, after)

	self := player.ok(http.MethodGet, cardPath, nil)
	publicPath := cardPath + "?user_id=" + strconv.Itoa(player.user.Id)
	public := readDaoCard(t, viewer, publicPath, false)
	assert.Equal(t, "crimson_flame", self["transmog"])
	assert.Equal(t, self, public)

	// 切回默认外观后才收到早先的穿戴重试，收据应返回最新状态，不能把道牒切回旧外观。
	player.ok(http.MethodPost, path, map[string]any{"action": "transmog_equip", "item": "azure_frost", "request_id": "reset"})
	late := player.ok(http.MethodPost, path, equip)
	assert.Equal(t, true, late["replayed"])
	assert.Equal(t, "azure_frost", late["hero"].(map[string]any)["transmog"].(map[string]any)["equipped"])
	assert.Equal(t, "azure_frost", readDaoCard(t, viewer, publicPath, false)["transmog"])
	end, err := loadWendaoSave(player.user.Id)
	require.NoError(t, err)
	assert.Equal(t, 240, end.Sect.Res.Stone)
	assert.Equal(t, start.Rift, end.Rift)
	assert.Equal(t, start.AbyssLoot, end.AbyssLoot)
	assert.Equal(t, 0.0, player.balance())
	var logs int64
	require.NoError(t, env.db.Model(&model.GameCoinLog{}).Where("user_id = ?", player.user.Id).Count(&logs).Error)
	assert.Zero(t, logs)
}

func TestWendaoTransmogFreeMilestone(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	player := env.player(0, gameTestIpA)
	const path = "/api/game/wendao/hero/action"
	player.ok(http.MethodPost, path, map[string]any{"action": "create", "class": dungeon.ClassWarrior})
	editWendao(t, player, func(s *wendao.Save) {
		s.Sect.Res.Stone = 0
		s.Hero.GearBag = []*wendao.Gear{
			{Id: 1, Slot: wendao.EquipRobe, Quality: 2, Affixes: []wendao.GearAffix{{Stat: "ward", Val: 1}}},
			{Id: 2, Slot: wendao.EquipBoots, Quality: 3, Affixes: []wendao.GearAffix{{Stat: "pierce", Val: 1}}},
		}
		s.Hero.Equipped[wendao.EquipRobe] = 1
	})
	hero := player.ok(http.MethodGet, "/api/game/wendao/hero", nil)["hero"].(map[string]any)
	assert.EqualValues(t, 2, hero["affix_codex"].(map[string]any)["rare_count"])
	player.fails(http.MethodPost, path, map[string]any{"action": "transmog_unlock", "item": "star_river", "option": "stone", "request_id": "poor"})
	player.ok(http.MethodPost, path, map[string]any{"action": "transmog_unlock", "item": "abyss_mist", "request_id": "claim"})
	editWendao(t, player, func(s *wendao.Save) {
		s.Hero.GearBag = nil
		s.Hero.Equipped = nil
	})
	data := player.ok(http.MethodPost, path, map[string]any{"action": "transmog_equip", "item": "abyss_mist", "request_id": "wear"})
	assert.Equal(t, "abyss_mist", data["hero"].(map[string]any)["transmog"].(map[string]any)["equipped"])
	saved, err := loadWendaoSave(player.user.Id)
	require.NoError(t, err)
	assert.Zero(t, saved.Sect.Res.Stone)
}
