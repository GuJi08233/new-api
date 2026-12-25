package controller

import (
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/dungeon"
	"github.com/QuantumNous/new-api/pkg/wendao"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestWendaoTowerIntelClaim(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	player := env.player(19, gameTestIpA)
	const path = "/api/game/wendao/hero"
	const action = path + "/action"
	sunday := time.Date(2026, 11, 8, 23, 59, 59, 0, time.Local)
	previous := wendaoNow
	wendaoNow = func() time.Time { return sunday }
	t.Cleanup(func() { wendaoNow = previous })

	player.ok(http.MethodPost, action, map[string]any{"action": "create", "class": dungeon.ClassWarrior})
	editWendao(t, player, func(save *wendao.Save) {
		save.Hero.Steps = wendao.TowerUnlockSteps
		save.Hero.Tower = &wendao.StarTower{Week: "2026-W45", Floor: 4, BestFloor: 12}
		save.Sect.Res = wendao.Cost{Stone: 10, Herb: 5}
	})
	before, err := model.GetGameSave(player.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	tower := player.ok(http.MethodGet, path, nil)["hero"].(map[string]any)["tower"].(map[string]any)
	assert.Equal(t, map[string]any{
		"floor": 5.0, "tags": []any{"boss", "charge"}, "tip": "burst",
	}, tower["intel"])
	boxes := tower["milestones"].([]any)
	require.Len(t, boxes, 3)
	assert.Equal(t, map[string]any{
		"tier": 2.0, "floor": 3.0, "claimed": false, "claimable": true,
		"reward": map[string]any{"stone": 80.0, "herb": 20.0}, "exp": 50.0,
	}, boxes[1])
	assert.Equal(t, false, boxes[2].(map[string]any)["claimable"])

	req := map[string]any{"action": "tower_milestone_claim", "tier": 2, "expected_week": tower["week"], "request_id": "box-2"}
	invalid := i18n.Translate(i18n.LangEn, i18n.MsgInvalidParams)
	unavailable := i18n.Translate(i18n.LangEn, i18n.MsgGameSectUnavailable)
	reused := i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoRequestReused)
	for _, field := range []string{"request_id", "tier", "expected_week"} {
		value := req[field]
		delete(req, field)
		assert.Equal(t, invalid, player.fails(http.MethodPost, action, req))
		req[field] = nil
		assert.Equal(t, invalid, player.fails(http.MethodPost, action, req))
		req[field] = value
	}
	req["request_id"] = "   "
	assert.Equal(t, invalid, player.fails(http.MethodPost, action, req))
	req["request_id"] = strings.Repeat("x", wendao.RequestIdMaxLen+1)
	assert.Equal(t, reused, player.fails(http.MethodPost, action, req))
	req["request_id"] = "box-2"
	for _, tier := range []any{0, 4, 1.5, "2"} {
		req["tier"] = tier
		assert.Equal(t, invalid, player.fails(http.MethodPost, action, req))
	}
	req["tier"], req["expected_week"] = 2, ""
	assert.Equal(t, invalid, player.fails(http.MethodPost, action, req))
	req["expected_week"], req["tier"] = tower["week"], 3
	assert.Equal(t, unavailable, player.fails(http.MethodPost, action, req))
	after, err := model.GetGameSave(player.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	assert.Equal(t, before, after, "预览和被拒的请求都不能写档或消耗收据")

	req["tier"] = 2
	result := player.ok(http.MethodPost, action, req)
	assert.NotContains(t, result, "fight")
	assert.Equal(t, []any{map[string]any{
		"k": "hero_tower_milestone", "n": 3.0, "stone": 80.0, "herb": 20.0, "exp": 50.0,
	}}, result["events"])
	assert.Equal(t, map[string]any{"stone": 90.0, "herb": 25.0}, result["res"])
	hero := result["hero"].(map[string]any)
	assert.Equal(t, 50.0, hero["exp"])
	claimed := hero["tower"].(map[string]any)["milestones"].([]any)[1].(map[string]any)
	assert.Equal(t, true, claimed["claimed"])
	assert.Equal(t, false, claimed["claimable"])

	saved, err := model.GetGameSave(player.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	retry := player.ok(http.MethodPost, action, req)
	assert.Equal(t, true, retry["replayed"])
	assert.Empty(t, retry["events"])
	assert.Equal(t, result["res"], retry["res"])
	req["tier"] = 1
	assert.Equal(t, reused, player.fails(http.MethodPost, action, req))
	req["tier"], req["expected_week"] = 2, "2026-W46"
	assert.Equal(t, reused, player.fails(http.MethodPost, action, req))
	req["expected_week"], req["request_id"] = tower["week"], "second-id"
	assert.Equal(t, unavailable, player.fails(http.MethodPost, action, req))

	// 排队时尚可领第一档，拿到锁已经跨周。旧周收据重试也只读回新周状态。
	req["tier"] = 1
	crossMidnightOnSaveLock(t, env, sunday)
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState), player.fails(http.MethodPost, action, req))
	req["tier"], req["request_id"] = 2, "box-2"
	retry = player.ok(http.MethodPost, action, req)
	assert.Equal(t, true, retry["replayed"])
	assert.Empty(t, retry["events"])
	reset := retry["hero"].(map[string]any)["tower"].(map[string]any)
	assert.Equal(t, "2026-W46", reset["week"])
	assert.Equal(t, 0.0, reset["floor"])
	for _, box := range reset["milestones"].([]any) {
		assert.Equal(t, false, box.(map[string]any)["claimed"])
		assert.Equal(t, false, box.(map[string]any)["claimable"])
	}
	after, err = model.GetGameSave(player.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	assert.Equal(t, saved, after)
	assert.Equal(t, 19.0, player.balance())
	var rewards int64
	require.NoError(t, env.db.Model(&model.GameCoinLog{}).Where("user_id = ? AND type = ?", player.user.Id, model.GameCoinLogTypeGameReward).Count(&rewards).Error)
	assert.Zero(t, rewards)
}

func TestWendaoTowerIntelReceiptExpiryAndISOYear(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	player := env.player(7, gameTestIpA)
	const path = "/api/game/wendao/hero"
	const action = path + "/action"
	at := time.Date(2026, 12, 28, 12, 0, 0, 0, time.Local)
	previous := wendaoNow
	wendaoNow = func() time.Time { return at }
	t.Cleanup(func() { wendaoNow = previous })
	player.ok(http.MethodPost, action, map[string]any{"action": "create", "class": dungeon.ClassWarrior})
	editWendao(t, player, func(save *wendao.Save) {
		save.Hero.Steps = wendao.TowerUnlockSteps
		save.Hero.Tower = &wendao.StarTower{Week: "2026-W53", Floor: 1, BestFloor: 6}
	})
	req := map[string]any{"action": "tower_milestone_claim", "expected_week": "2026-W53", "tier": 1, "request_id": "first"}
	player.ok(http.MethodPost, action, req)
	before, err := model.GetGameSave(player.user.Id, wendao.SaveKey)
	require.NoError(t, err)

	// 元旦仍在同一 ISO 周，收据过期后依靠领取位拦截重发。
	at = time.Date(2027, 1, 1, 12, 0, 0, 0, time.Local)
	unavailable := i18n.Translate(i18n.LangEn, i18n.MsgGameSectUnavailable)
	assert.Equal(t, unavailable, player.fails(http.MethodPost, action, req))
	at = at.AddDate(0, 0, 3)
	preview := player.ok(http.MethodGet, path, nil)["hero"].(map[string]any)["tower"].(map[string]any)
	require.Equal(t, "2027-W01", preview["week"])
	assert.Equal(t, 0.0, preview["floor"])
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState), player.fails(http.MethodPost, action, req))
	req["expected_week"], req["request_id"] = preview["week"], "new-week"
	assert.Equal(t, unavailable, player.fails(http.MethodPost, action, req))
	after, err := model.GetGameSave(player.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	assert.Equal(t, before, after)

	jump := player.ok(http.MethodPost, action, map[string]any{"action": "tower_jump", "expected_week": preview["week"], "request_id": "jump"})
	stone := jump["res"].(map[string]any)["stone"].(float64)
	claimed := player.ok(http.MethodPost, action, req)
	assert.Equal(t, stone+40, claimed["res"].(map[string]any)["stone"])
	assert.Equal(t, true, player.ok(http.MethodPost, action, req)["replayed"])
	assert.Equal(t, 7.0, player.balance())
}
