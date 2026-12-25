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

func TestWendaoBeastCareActions(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	player := env.player(0, gameTestIpA)
	const path = "/api/game/wendao/hero/action"
	const day = "2026-01-04"
	// 服务器已到 5 日，UTC 再过一秒才换日。
	now := time.Date(2026, 1, 5, 7, 59, 59, 0, time.FixedZone("UTC+8", 8*3600))
	previous := wendaoNow
	wendaoNow = func() time.Time { return now }
	t.Cleanup(func() { wendaoNow = previous })

	rules, ok := journeyInfo()["beast_care"].(wendao.BeastCareRules)
	require.True(t, ok)
	require.Len(t, rules.Palates, len(wendao.BeastKinds))
	player.ok(http.MethodPost, path, map[string]any{"action": "create", "class": dungeon.ClassWarrior})
	editWendao(t, player, func(save *wendao.Save) {
		save.Hero.Cave[wendao.RoomDen] = wendao.MaxRoomLevel
		save.Hero.Beasts = []*wendao.Beast{
			{Id: 1, Kind: wendao.BeastFox, Aptitude: 3, Level: 1},
			{Id: 2, Kind: wendao.BeastDeer, Aptitude: 2, Level: 1},
			{Id: 3, Kind: wendao.BeastBird, Aptitude: 1, Level: 1},
		}
		save.Hero.NextBeast = 3
		save.Rift.Crystals, save.Rift.Runs = 37, 4
		save.AbyssLoot = wendao.LootDay{Day: day, Runs: 2}
	})
	start, err := loadWendaoSave(player.user.Id)
	require.NoError(t, err)
	beforeCoins := player.balance()
	first := map[string]any{"action": "beast_pet", "beast_id": 1, "expected_day": day}
	player.fails(http.MethodPost, path, first)
	first["request_id"] = "  "
	player.fails(http.MethodPost, path, first)
	first["request_id"] = "pet-1"
	player.fails(http.MethodPost, path, map[string]any{"action": "beast_pet", "beast": 1, "expected_day": day, "request_id": "pet-1"})
	player.fails(http.MethodPost, path, map[string]any{"action": "beast_pet", "beast_id": 1, "request_id": "pet-1"})
	got := player.ok(http.MethodPost, path, first)
	care := got["hero"].(map[string]any)["beast_care"]
	assert.Equal(t, map[string]any{"day": day, "limit": 2.0, "remaining": 1.0, "petted_ids": []any{1.0}}, care)
	assert.Contains(t, got["events"], map[string]any{"k": "hero_beast_pet", "s": wendao.BeastFox, "v": 1.0, "n": 2.0, "exp": 20.0})
	assert.EqualValues(t, start.Sect.Res.Herb+rules.Herb, got["res"].(map[string]any)["herb"])
	snapshot, err := model.GetGameSave(player.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	replay := player.ok(http.MethodPost, path, first)
	assert.Equal(t, true, replay["replayed"])
	assert.Empty(t, replay["events"])
	assert.Equal(t, care, replay["hero"].(map[string]any)["beast_care"])
	reused := i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoRequestReused)
	second := map[string]any{"action": "beast_pet", "beast_id": 2, "expected_day": day, "request_id": "pet-1"}
	assert.Equal(t, reused, player.fails(http.MethodPost, path, second))
	assert.Equal(t, reused, player.fails(http.MethodPost, path, map[string]any{
		"action": "beast_pet", "beast_id": 1, "expected_day": "2026-01-05", "request_id": "pet-1",
	}))
	first["request_id"] = "new-id"
	player.fails(http.MethodPost, path, first)
	after, err := model.GetGameSave(player.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	assert.Equal(t, snapshot, after, "replay, conflicts and duplicate pets cannot change the save")
	second["request_id"] = "pet-2"
	full := player.ok(http.MethodPost, path, second)
	assert.EqualValues(t, 0, full["hero"].(map[string]any)["beast_care"].(map[string]any)["remaining"])
	player.fails(http.MethodPost, path, map[string]any{"action": "beast_pet", "beast_id": 3, "expected_day": day, "request_id": "pet-3"})

	now = now.Add(time.Second)
	next := player.ok(http.MethodGet, "/api/game/wendao/hero", nil)
	assert.Equal(t, map[string]any{"day": "2026-01-05", "limit": 2.0, "remaining": 2.0, "petted_ids": []any{}},
		next["hero"].(map[string]any)["beast_care"])
	// 重发昨日的成功请求只回放当前视图，不能扣掉新一天的额度。
	replay = player.ok(http.MethodPost, path, second)
	assert.Equal(t, true, replay["replayed"])
	assert.Empty(t, replay["events"])
	assert.Equal(t, next["hero"].(map[string]any)["beast_care"], replay["hero"].(map[string]any)["beast_care"])
	player.ok(http.MethodPost, path, map[string]any{"action": "release", "beast": 2})
	snapshot, err = model.GetGameSave(player.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState), player.fails(http.MethodPost, path, first))
	first["expected_day"] = "2026-01-05"
	// 编号 2 昨天抚灵后已放生，99 从未拥有。拒绝时不入账，也不能占用收据。
	for _, id := range []any{2, 99, 0, -1, nil} {
		player.fails(http.MethodPost, path, map[string]any{
			"action": "beast_pet", "beast_id": id, "expected_day": "2026-01-05", "request_id": "new-id",
		})
	}
	after, err = model.GetGameSave(player.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	assert.Equal(t, snapshot, after)
	player.ok(http.MethodPost, path, first)
	end, err := loadWendaoSave(player.user.Id)
	require.NoError(t, err)
	assert.Equal(t, []int{1}, end.Hero.BeastPetIDs)
	assert.Equal(t, start.Sect.Res.Herb+3*rules.Herb, end.Sect.Res.Herb)
	assert.Equal(t, 2*rules.Bond, end.Hero.Beasts[0].Bond)
	assert.Equal(t, start.Rift, end.Rift)
	assert.Equal(t, start.AbyssLoot, end.AbyssLoot)
	assert.Equal(t, beforeCoins, player.balance())
	var logs int64
	require.NoError(t, env.db.Model(&model.GameCoinLog{}).Where("user_id = ?", player.user.Id).Count(&logs).Error)
	assert.Zero(t, logs)
}
