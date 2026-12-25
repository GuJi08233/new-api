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

func TestWendaoFolkloreGazetteReceiptsAndRewards(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	player := env.player(0, gameTestIpA)
	const path = "/api/game/wendao/hero/action"
	now := time.Date(2026, 12, 25, 7, 59, 59, 0, time.FixedZone("UTC+8", 8*3600))
	previous := wendaoNow
	wendaoNow = func() time.Time { return now }
	t.Cleanup(func() { wendaoNow = previous })

	created := player.ok(http.MethodPost, path, map[string]any{"action": "create", "class": dungeon.ClassWarrior})
	initial := created["hero"].(map[string]any)["gazette"].(map[string]any)
	assert.Equal(t, "2026-12-24", initial["day"])
	assert.Equal(t, false, initial["read_today"])
	assert.EqualValues(t, 14, initial["total"])
	before, err := loadWendaoSave(player.user.Id)
	require.NoError(t, err)
	read := map[string]any{"action": "read_gazette", "expected_day": initial["day"], "request_id": "first"}
	got := player.ok(http.MethodPost, path, read)
	assert.Contains(t, got["events"], map[string]any{"k": "read_gazette", "s": initial["article_id"], "stone": 12.0, "exp": 10.0})
	assert.Equal(t, true, got["hero"].(map[string]any)["gazette"].(map[string]any)["read_today"])
	first, err := loadWendaoSave(player.user.Id)
	require.NoError(t, err)
	assert.Equal(t, before.Hero.Exp+10, first.Hero.Exp)
	assert.Equal(t, before.Sect.Res.Stone+12, first.Sect.Res.Stone)

	// 记账日没变，UTC 已换笺。重发旧请求只回当前视图，不能代领新笺。
	now = now.Add(time.Second)
	replay := player.ok(http.MethodPost, path, read)
	assert.Equal(t, true, replay["replayed"])
	assert.Empty(t, replay["events"])
	next := replay["hero"].(map[string]any)["gazette"].(map[string]any)
	assert.Equal(t, "2026-12-25", next["day"])
	assert.NotEqual(t, initial["article_id"], next["article_id"])
	assert.Equal(t, false, next["read_today"])
	assert.EqualValues(t, 1, next["collected"])
	reused := i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoRequestReused)
	read["expected_day"] = next["day"]
	assert.Equal(t, reused, player.fails(http.MethodPost, path, read))
	read["request_id"] = "second"
	player.ok(http.MethodPost, path, read)
	claim := map[string]any{"action": "claim_gazette_milestone", "tier": 1, "request_id": "reward"}
	unavailable := i18n.Translate(i18n.LangEn, i18n.MsgGameSectUnavailable)
	assert.Equal(t, unavailable, player.fails(http.MethodPost, path, claim))

	now = now.Add(24 * time.Hour)
	read["request_id"], read["expected_day"] = "third", "2026-12-26"
	player.ok(http.MethodPost, path, read)
	assert.Equal(t, reused, player.fails(http.MethodPost, path, map[string]any{
		"action": "claim_gazette_milestone", "tier": 1, "request_id": "third",
	}))
	// 回拨一秒跨过 UTC 零点，服务器本地记账日没变。拒绝不能消耗领奖收据。
	now = now.Add(-time.Second)
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState), player.fails(http.MethodPost, path, claim))
	now = now.Add(time.Second)
	awarded := player.ok(http.MethodPost, path, claim)
	assert.Contains(t, awarded["events"], map[string]any{"k": "claim_gazette_milestone", "n": 1.0, "stone": 30.0, "herb": 12.0, "ore": 6.0})
	gazette := awarded["hero"].(map[string]any)["gazette"].(map[string]any)
	assert.EqualValues(t, 3, gazette["collected"])
	assert.Equal(t, true, gazette["milestones"].([]any)[0].(map[string]any)["claimed"])
	snapshot, err := model.GetGameSave(player.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	replay = player.ok(http.MethodPost, path, claim)
	assert.Equal(t, true, replay["replayed"])
	assert.Empty(t, replay["events"])
	assert.Equal(t, gazette, replay["hero"].(map[string]any)["gazette"])
	claim["tier"] = 2
	assert.Equal(t, reused, player.fails(http.MethodPost, path, claim))
	claim["tier"], claim["request_id"] = 1, "duplicate"
	assert.Equal(t, unavailable, player.fails(http.MethodPost, path, claim))
	read["request_id"] = "duplicate-read"
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState), player.fails(http.MethodPost, path, read))
	now = now.Add(wendao.ReceiptTTL * time.Second)
	claim["request_id"] = "reward"
	assert.Equal(t, unavailable, player.fails(http.MethodPost, path, claim))
	unchanged, err := model.GetGameSave(player.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	assert.Equal(t, snapshot, unchanged)

	after, err := loadWendaoSave(player.user.Id)
	require.NoError(t, err)
	want := before.Sect.Res
	want.Stone += 3*12 + 30
	want.Herb += 12
	want.Ore += 6
	assert.Equal(t, want, after.Sect.Res)
	assert.Equal(t, before.Rift, after.Rift)
	assert.Equal(t, before.AbyssLoot, after.AbyssLoot)
	assert.Zero(t, player.balance())
	var logs int64
	require.NoError(t, env.db.Model(&model.GameCoinLog{}).Where("user_id = ?", player.user.Id).Count(&logs).Error)
	assert.Zero(t, logs)
}

func TestWendaoFolkloreGazetteValidationAndCompactSummary(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	player := env.player(0, gameTestIpA)
	const path = "/api/game/wendao/hero/action"
	previous := wendaoNow
	wendaoNow = func() time.Time { return time.Date(2026, 12, 25, 12, 0, 0, 0, time.UTC) }
	t.Cleanup(func() { wendaoNow = previous })
	player.ok(http.MethodPost, path, map[string]any{"action": "create", "class": dungeon.ClassMage})
	emptySummary := player.ok(http.MethodGet, travelBase+"?summary=1", nil)
	editWendao(t, player, func(s *wendao.Save) {
		s.Hero.GazetteDay = "2026-12-24"
		s.Hero.GazetteMask = 0x7f
		s.Hero.GazetteClaimMask = 2
	})
	before, err := model.GetGameSave(player.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	full := player.ok(http.MethodGet, travelBase, nil)
	view := full["hero"].(map[string]any)["gazette"].(map[string]any)
	assert.EqualValues(t, 7, view["collected"])
	assert.Equal(t, true, view["milestones"].([]any)[0].(map[string]any)["claimable"])
	for _, query := range []string{"?summary=1", "?view=summary"} {
		small := player.ok(http.MethodGet, travelBase+query, nil)
		assert.Equal(t, true, small["summary"])
		assert.Equal(t, emptySummary, small, "all gazette progress stays out of the heartbeat")
		assert.NotContains(t, small, "gazette")
		assert.NotContains(t, small["hero"], "gazette")
		assert.NotContains(t, small["hero"], "gazette_mask")
		assert.NotContains(t, small["travel"], "gazette")
	}
	invalid := i18n.Translate(i18n.LangEn, i18n.MsgInvalidParams)
	for _, req := range []map[string]any{
		{"action": "read_gazette", "expected_day": view["day"]},
		{"action": "read_gazette", "expected_day": view["day"], "request_id": " "},
		{"action": "claim_gazette_milestone", "tier": 1},
		{"action": "claim_gazette_milestone", "tier": 1, "request_id": " "},
		{"action": "claim_gazette_milestone", "request_id": "bad"},
		{"action": "claim_gazette_milestone", "request_id": "bad", "tier": nil},
		{"action": "claim_gazette_milestone", "request_id": "bad", "tier": 0},
		{"action": "claim_gazette_milestone", "request_id": "bad", "tier": -1},
		{"action": "claim_gazette_milestone", "request_id": "bad", "tier": 4},
		{"action": "claim_gazette_milestone", "request_id": "bad", "tier": 1.5},
		{"action": "claim_gazette_milestone", "request_id": "bad", "tier": "1"},
	} {
		assert.Equal(t, invalid, player.fails(http.MethodPost, path, req))
	}
	for _, req := range []map[string]any{
		{"action": "read_gazette", "expected_day": view["day"]},
		{"action": "claim_gazette_milestone", "tier": 1},
	} {
		req["request_id"] = strings.Repeat("x", wendao.RequestIdMaxLen+1)
		assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoRequestReused), player.fails(http.MethodPost, path, req))
	}
	for _, day := range []string{"", "2000-01-01", "2026-12-26"} {
		req := map[string]any{"action": "read_gazette", "expected_day": day, "request_id": "stale"}
		assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState), player.fails(http.MethodPost, path, req))
	}
	after, err := model.GetGameSave(player.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	assert.Equal(t, before, after)
}
