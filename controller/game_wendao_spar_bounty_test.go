package controller

import (
	"fmt"
	"math"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/dungeon"
	"github.com/QuantumNous/new-api/pkg/wendao"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const sparActionPath = "/api/game/wendao/hero/action"

func sparBountyFromResponse(t *testing.T, data map[string]any) map[string]any {
	t.Helper()
	hero, ok := data["hero"].(map[string]any)
	require.True(t, ok)
	view, ok := hero["spar_bounty"].(map[string]any)
	require.True(t, ok)
	return view
}

func assertSealedSparBounty(t *testing.T, data map[string]any, day string) {
	t.Helper()
	// 检查整个响应，防止存档、收据或事件在卡片之外带出答案。
	raw, err := common.Marshal(data)
	require.NoError(t, err)
	assert.NotRegexp(t, `(?i)"(moves|player_move|friend_move|friend_moves|spar_bounty_result|spar_bounty_events|receipts)":`, string(raw))
	card := sparBountyFromResponse(t, data)
	assert.Equal(t, day, card["day"])
	assert.Equal(t, false, card["claimed"])
	assert.NotContains(t, card, "result")
	assert.NotContains(t, card, "rounds")
	omens, ok := card["omens"].([]any)
	require.True(t, ok)
	require.Len(t, omens, 3)
	for _, omen := range omens {
		assert.Contains(t, []string{"ember", "jade", "star"}, omen)
	}
}

func TestWendaoSparBountyReceiptsSealedMovesAndUTC(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	player := env.player(0, gameTestIpA)
	now := time.Date(2024, 1, 2, 7, 59, 59, 0, time.FixedZone("UTC+8", 8*3600))
	previous := wendaoNow
	wendaoNow = func() time.Time { return now }
	t.Cleanup(func() { wendaoNow = previous })

	created := player.ok(http.MethodPost, sparActionPath, map[string]any{"action": "create", "class": dungeon.ClassWarrior})
	const day = "2024-01-01"
	assertSealedSparBounty(t, created, day)
	sealed := sparBountyFromResponse(t, created)
	polls := []string{"/api/game/wendao/hero", "/api/game/wendao/travel", "/api/game/wendao/travel?summary=1", "/api/game/wendao/travel?view=summary"}
	for _, url := range polls {
		data := player.ok(http.MethodGet, url, nil)
		assertSealedSparBounty(t, data, day)
		assert.Equal(t, sealed, sparBountyFromResponse(t, data), url)
	}
	assertSealedSparBounty(t, player.ok(http.MethodPost, sparActionPath, map[string]any{"action": "sync"}), day)
	before, err := loadWendaoSave(player.user.Id)
	require.NoError(t, err)
	request := map[string]any{"type": "spar_bounty", "moves": []int{0, 1, 2}, "expected_day": day, "request_id": "spar-first"}
	settled := player.ok(http.MethodPost, sparActionPath, request)
	resultView := sparBountyFromResponse(t, settled)
	assert.Equal(t, true, resultView["claimed"])
	result, ok := resultView["result"].(map[string]any)
	require.True(t, ok)
	assert.Equal(t, result, settled["spar_bounty_result"])
	assert.Equal(t, []any{0.0, 1.0, 2.0}, result["moves"])
	assert.Len(t, result["friend_moves"], 3)
	assert.Len(t, result["rounds"], 3)
	require.NotEmpty(t, settled["events"])
	after, err := loadWendaoSave(player.user.Id)
	require.NoError(t, err)
	assert.Equal(t, before.Hero.Stats, after.Hero.Stats)
	assert.Equal(t, before.Duels, after.Duels)
	assert.Equal(t, before.Rift, after.Rift)
	assert.Equal(t, before.RiftHistory, after.RiftHistory)
	assert.Equal(t, before.AbyssLoot, after.AbyssLoot)
	assert.Equal(t, before.Sect.Rng, after.Sect.Rng)
	require.NotNil(t, after.Hero.SparBountyResult)
	reward := after.Hero.SparBountyResult.Reward
	assert.Equal(t, before.Sect.Res.Stone+reward.Stone, after.Sect.Res.Stone)
	assert.Equal(t, before.Sect.Res.Herb+reward.Herb, after.Sect.Res.Herb)
	for _, url := range polls {
		assert.Equal(t, resultView, sparBountyFromResponse(t, player.ok(http.MethodGet, url, nil)), url)
	}
	raw, err := model.GetGameSave(player.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	delete(request, "type")
	request["action"] = "spar_bounty"
	replayed := player.ok(http.MethodPost, sparActionPath, request)
	assert.Equal(t, true, replayed["replayed"])
	assert.Equal(t, resultView, sparBountyFromResponse(t, replayed))
	assert.Equal(t, settled["events"], replayed["events"])
	assert.Equal(t, result, replayed["spar_bounty_result"])

	// 缺参和 null 不能命中含有显式 0 的收据，同编号换招也应拒绝。
	delete(request, "moves")
	player.fails(http.MethodPost, sparActionPath, request)
	request["moves"] = []any{nil, 1, 2}
	player.fails(http.MethodPost, sparActionPath, request)
	request["moves"] = []int{1, 1, 2}
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoRequestReused), player.fails(http.MethodPost, sparActionPath, request))
	request["moves"] = []int{0, 1, 2}
	next := map[string]any{"action": "spar_bounty", "moves": []int{2, 0, 1}, "expected_day": day, "request_id": "spar-second"}
	stale := i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState)
	assert.Equal(t, stale, player.fails(http.MethodPost, sparActionPath, next))

	now = now.Add(time.Second)
	assert.Equal(t, stale, player.fails(http.MethodPost, sparActionPath, next))
	for _, url := range polls {
		assertSealedSparBounty(t, player.ok(http.MethodGet, url, nil), "2024-01-02")
	}
	replayed = player.ok(http.MethodPost, sparActionPath, request)
	assert.Equal(t, true, replayed["replayed"])
	assert.Equal(t, result, replayed["spar_bounty_result"])
	assert.Equal(t, settled["events"], replayed["events"])
	today := sparBountyFromResponse(t, replayed)
	assert.Equal(t, "2024-01-02", today["day"])
	assert.Equal(t, false, today["claimed"])
	assert.NotContains(t, today, "result")
	unchanged, err := model.GetGameSave(player.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	assert.Equal(t, raw, unchanged)

	next["expected_day"] = "2024-01-02"
	second := player.ok(http.MethodPost, sparActionPath, next)
	replayed = player.ok(http.MethodPost, sparActionPath, request)
	assert.Equal(t, result, replayed["spar_bounty_result"])
	assert.Equal(t, settled["events"], replayed["events"])
	assert.Equal(t, sparBountyFromResponse(t, second), sparBountyFromResponse(t, replayed))

	now = now.Add(-time.Second)
	raw, err = model.GetGameSave(player.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	future := player.ok(http.MethodPost, sparActionPath, next)
	assert.Equal(t, true, future["replayed"])
	assert.Empty(t, future["events"])
	assert.NotContains(t, future, "spar_bounty_result")
	assert.NotContains(t, future["hero"], "spar_bounty")
	summary := player.ok(http.MethodGet, "/api/game/wendao/travel?summary=1", nil)["hero"].(map[string]any)
	require.Contains(t, summary, "spar_bounty")
	assert.Nil(t, summary["spar_bounty"])
	request["request_id"] = "rollback"
	assert.Equal(t, stale, player.fails(http.MethodPost, sparActionPath, request))
	unchanged, err = model.GetGameSave(player.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	assert.Equal(t, raw, unchanged)
	assert.Zero(t, player.balance())
	var logs int64
	require.NoError(t, env.db.Model(&model.GameCoinLog{}).Where("user_id = ?", player.user.Id).Count(&logs).Error)
	assert.Zero(t, logs)
}

func TestWendaoSparBountyRejectsMalformedInputWithoutReceipt(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	player := env.player(0, gameTestIpA)
	previous := wendaoNow
	wendaoNow = func() time.Time { return time.Date(2024, 1, 1, 12, 0, 0, 0, time.UTC) }
	t.Cleanup(func() { wendaoNow = previous })
	created := player.ok(http.MethodPost, sparActionPath, map[string]any{"action": "create", "class": dungeon.ClassWarrior})
	day := sparBountyFromResponse(t, created)["day"]
	before, err := model.GetGameSave(player.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	for _, moves := range []any{
		nil, 0, []int{}, []int{0, 1}, []int{0, 1, 2, 0}, []int{-1, 0, 1}, []int{0, 1, 3},
		[]any{nil, 1, 2}, []any{1, nil, 2}, []any{1, 2, nil}, []any{0, 1, "2"}, []any{0.5, 1, 2}, []any{false, 1, 2},
	} {
		player.fails(http.MethodPost, sparActionPath, map[string]any{
			"action": "spar_bounty", "moves": moves, "expected_day": day, "request_id": "bad",
		})
	}
	valid := []int{0, 1, 2}
	for _, body := range []map[string]any{
		{"request_id": "bad", "expected_day": day},
		{"request_id": "bad", "moves": valid},
		{"expected_day": day, "moves": valid},
		{"request_id": "   ", "expected_day": day, "moves": valid},
		{"request_id": strings.Repeat("x", wendao.RequestIdMaxLen+1), "expected_day": day, "moves": valid},
		{"action": "sync", "request_id": "bad", "expected_day": day, "moves": valid},
	} {
		body["type"] = "spar_bounty"
		player.fails(http.MethodPost, sparActionPath, body)
	}
	after, err := model.GetGameSave(player.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	assert.Equal(t, before, after)
}

func TestWendaoSparBountyMidnightLockFullStockAndReceiptEviction(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	player := env.player(0, gameTestIpA)
	before := time.Date(2024, 1, 1, 23, 59, 59, 0, time.UTC)
	previous := wendaoNow
	wendaoNow = func() time.Time { return before }
	t.Cleanup(func() { wendaoNow = previous })
	player.ok(http.MethodPost, sparActionPath, map[string]any{"action": "create", "class": dungeon.ClassWarrior})
	editWendao(t, player, func(save *wendao.Save) {
		save.Sect.Res.Stone, save.Sect.Res.Herb = math.MaxInt, math.MaxInt
		save.Hero.Layer = wendao.MaxLayer
		save.Hero.Exp = wendao.ExpNeed(save.Hero.Realm, wendao.MaxLayer)
	})
	crossMidnightOnSaveLock(t, env, before)
	body := map[string]any{"action": "spar_bounty", "moves": []int{2, 2, 2}, "expected_day": "2024-01-01", "request_id": "queued"}
	stale := i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState)
	assert.Equal(t, stale, player.fails(http.MethodPost, sparActionPath, body))
	body["expected_day"] = "2024-01-02"
	settled := player.ok(http.MethodPost, sparActionPath, body)
	result := settled["spar_bounty_result"].(map[string]any)
	assert.Empty(t, result["reward"])
	assert.Zero(t, result["exp"])
	assert.Len(t, result["rounds"], 3)
	replay := player.ok(http.MethodPost, sparActionPath, body)
	assert.Equal(t, true, replay["replayed"])
	assert.Equal(t, result, replay["spar_bounty_result"])
	assert.NotEmpty(t, settled["events"])
	assert.Equal(t, settled["events"], replay["events"])
	editWendao(t, player, func(save *wendao.Save) {
		assert.Equal(t, math.MaxInt, save.Sect.Res.Stone)
		assert.Equal(t, math.MaxInt, save.Sect.Res.Herb)
		for i := range wendao.ReceiptKeep {
			require.NoError(t, save.Admit(fmt.Sprintf("other-%d", i), "other", before.Unix()+1))
		}
		require.Nil(t, save.Receipt("queued"))
		save.Sect.Res = wendao.Cost{}
	})
	raw, err := model.GetGameSave(player.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	assert.Equal(t, stale, player.fails(http.MethodPost, sparActionPath, body))
	body["request_id"] = "different"
	assert.Equal(t, stale, player.fails(http.MethodPost, sparActionPath, body))
	unchanged, err := model.GetGameSave(player.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	assert.Equal(t, raw, unchanged)
	assert.Equal(t, result, sparBountyFromResponse(t, player.ok(http.MethodGet, "/api/game/wendao/hero", nil))["result"])
}
