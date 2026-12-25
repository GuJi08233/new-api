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

func TestWendaoTravelAtlasClaimAndReplay(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	player := env.player(9, gameTestIpA)
	const path = "/api/game/wendao/hero/action"
	now := time.Date(2026, 12, 25, 12, 0, 0, 0, time.Local)
	previous := wendaoNow
	wendaoNow = func() time.Time { return now }
	t.Cleanup(func() { wendaoNow = previous })

	player.ok(http.MethodPost, path, map[string]any{"action": "create", "class": dungeon.ClassRanger})
	claim := map[string]any{"action": "atlas_claim", "region": 0, "request_id": "seal"}
	unavailable := i18n.Translate(i18n.LangEn, i18n.MsgGameSectUnavailable)
	assert.Equal(t, unavailable, player.fails(http.MethodPost, path, claim))
	emptySummary := player.ok(http.MethodGet, travelBase+"?summary=1", nil)
	for i, id := range []string{"first", "second", "third"} {
		start := player.ok(http.MethodPost, travelBase+"/action", map[string]any{"action": "start", "region": 0})
		active := start["travel"].(map[string]any)["active"].(map[string]any)
		finish := map[string]any{"action": "finish", "token": active["token"], "request_id": id}
		result := player.ok(http.MethodPost, travelBase+"/action", finish)
		atlas := result["atlas"].(map[string]any)
		assert.EqualValues(t, i+1, atlas["found"])
		replay := player.ok(http.MethodPost, travelBase+"/action", finish)
		assert.Equal(t, true, replay["replayed"])
		assert.Equal(t, atlas, replay["atlas"])
	}
	// 固定时钟，三次即时归来只改变图鉴。集齐后，心跳连收录数和领奖标记也不增加。
	assert.Equal(t, emptySummary, player.ok(http.MethodGet, travelBase+"?summary=1", nil))
	full := player.ok(http.MethodGet, travelBase, nil)
	atlas := full["atlas"].(map[string]any)
	assert.EqualValues(t, 18, atlas["total"])
	assert.EqualValues(t, 1, atlas["claimable"])
	region := atlas["regions"].([]any)[0].(map[string]any)
	assert.Equal(t, "qinglan", region["id"])
	assert.Equal(t, true, region["claimable"])
	for _, item := range region["curios"].([]any) {
		curio := item.(map[string]any)
		assert.Equal(t, true, curio["found"])
		assert.NotEmpty(t, curio["story_key"])
	}
	invalid := i18n.Translate(i18n.LangEn, i18n.MsgInvalidParams)
	for _, body := range []map[string]any{
		{"action": "atlas_claim", "region": 0},
		{"action": "atlas_claim", "region": 0, "request_id": " "},
		{"action": "atlas_claim", "request_id": "seal"},
		{"action": "atlas_claim", "region": nil, "request_id": "seal"},
		{"action": "atlas_claim", "region": -1, "request_id": "seal"},
		{"action": "atlas_claim", "region": len(wendao.Regions), "request_id": "seal"},
	} {
		assert.Equal(t, invalid, player.fails(http.MethodPost, path, body))
	}
	before, err := loadWendaoSave(player.user.Id)
	require.NoError(t, err)
	got := player.ok(http.MethodPost, path, claim)
	assert.Contains(t, got["events"], map[string]any{"k": "atlas_claim", "s": "qinglan", "exp": 25.0, "stone": 60.0})
	claimed := got["atlas"].(map[string]any)
	assert.EqualValues(t, 0, claimed["claimable"])
	assert.Equal(t, true, claimed["regions"].([]any)[0].(map[string]any)["claimed"])
	snapshot, err := model.GetGameSave(player.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	again := player.ok(http.MethodPost, path, claim)
	assert.Equal(t, true, again["replayed"])
	assert.Equal(t, claimed, again["atlas"])
	assert.Empty(t, again["events"])
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoRequestReused),
		player.fails(http.MethodPost, path, map[string]any{"action": "atlas_claim", "region": 1, "request_id": "seal"}))
	assert.Equal(t, unavailable, player.fails(http.MethodPost, path, map[string]any{"action": "atlas_claim", "region": 0, "request_id": "another"}))
	now = now.Add(wendao.ReceiptTTL * time.Second)
	assert.Equal(t, unavailable, player.fails(http.MethodPost, path, claim))
	unchanged, err := model.GetGameSave(player.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	assert.Equal(t, snapshot, unchanged)
	after, err := loadWendaoSave(player.user.Id)
	require.NoError(t, err)
	assert.Equal(t, before.Hero.Exp+25, after.Hero.Exp)
	assert.Equal(t, before.Sect.Res.Stone+60, after.Sect.Res.Stone)
	assert.Equal(t, before.Rift, after.Rift)
	assert.Equal(t, before.AbyssLoot, after.AbyssLoot)
	assert.Equal(t, 9.0, player.balance())
}

func TestWendaoTravelAtlasReadOnlyLegacyAndCompactSummary(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	player := env.player(0, gameTestIpA)
	assert.Nil(t, player.ok(http.MethodGet, travelBase, nil)["atlas"])
	player.ok(http.MethodPost, "/api/game/wendao/hero/action", map[string]any{"action": "create", "class": dungeon.ClassWarrior})
	editWendao(t, player, func(s *wendao.Save) {
		s.Hero.Nodes["c1_boss"] = &wendao.NodeRecord{Clears: 1}
	})
	before, err := model.GetGameSave(player.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	full := player.ok(http.MethodGet, travelBase, nil)
	atlas := full["atlas"].(map[string]any)
	assert.EqualValues(t, 1, atlas["found"])
	assert.EqualValues(t, 0, atlas["claimable"])
	for _, query := range []string{"?summary=1", "?view=summary"} {
		small := player.ok(http.MethodGet, travelBase+query, nil)
		assert.NotContains(t, small, "atlas")
		assert.NotContains(t, small["travel"], "atlas")
		assert.NotContains(t, small["hero"], "atlas")
	}
	after, err := model.GetGameSave(player.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	assert.Equal(t, before, after)
}
