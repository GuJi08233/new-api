package controller

import (
	"net/http"
	"testing"

	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/dungeon"
	"github.com/QuantumNous/new-api/pkg/wendao"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestWendaoMasteryTrialReceiptsAndIsolation(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	player := env.player(0, gameTestIpA)
	const path = "/api/game/wendao/hero/action"
	const action = "claim_mastery_trial"
	created := player.ok(http.MethodPost, path, map[string]any{"action": "create", "class": dungeon.ClassWarrior})
	initial := created["hero"].(map[string]any)["mastery_trials"].(map[string]any)
	assert.EqualValues(t, 0, initial["mask"])
	assert.Equal(t, false, initial["graduated"])
	assert.Len(t, initial["rewards"], 5)
	editWendao(t, player, func(s *wendao.Save) {
		s.Rift.Crystals, s.Rift.Runs, s.Rift.BestTribulation = 118, 7, 2
		s.AbyssLoot = wendao.LootDay{Day: "2026-12-24", Runs: 2}
	})
	start, err := loadWendaoSave(player.user.Id)
	require.NoError(t, err)
	first := map[string]any{"action": action, "index": 0, "request_id": "first"}
	gift := map[string]any{"action": action, "index": 4, "request_id": "gift"}
	got := player.ok(http.MethodPost, path, first)
	assert.Contains(t, got["events"], map[string]any{"k": "hero_mastery_trial", "s": "footwork"})
	snapshot, err := model.GetGameSave(player.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	replay := player.ok(http.MethodPost, path, first)
	assert.Equal(t, true, replay["replayed"])
	assert.Empty(t, replay["events"])
	invalid := i18n.Translate(i18n.LangEn, i18n.MsgInvalidParams)
	unavailable := i18n.Translate(i18n.LangEn, i18n.MsgGameSectUnavailable)
	reused := i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoRequestReused)
	for _, tc := range []struct {
		body map[string]any
		want string
	}{
		{map[string]any{"action": action, "request_id": "first"}, invalid},
		{map[string]any{"action": action, "request_id": "first", "index": nil}, invalid},
		{map[string]any{"action": action, "index": 1}, invalid},
		{map[string]any{"action": action, "request_id": "other", "index": -1}, invalid},
		{map[string]any{"action": action, "request_id": "other", "index": 5}, invalid},
		{map[string]any{"action": action, "request_id": "first", "index": 1}, reused},
		{map[string]any{"action": action, "request_id": "other", "index": 0}, unavailable},
		{gift, unavailable},
	} {
		assert.Equal(t, tc.want, player.fails(http.MethodPost, path, tc.body))
	}
	unchanged, err := model.GetGameSave(player.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	assert.Equal(t, snapshot, unchanged)

	for i, id := range []string{"combo", "burst", "cleave"} {
		got = player.ok(http.MethodPost, path, map[string]any{"action": action, "index": i + 1, "request_id": id})
	}
	view := got["hero"].(map[string]any)["mastery_trials"].(map[string]any)
	assert.Equal(t, true, view["graduated"])
	assert.Equal(t, false, view["graduation_claimed"])
	got = player.ok(http.MethodPost, path, gift)
	assert.Contains(t, got["events"], map[string]any{"k": "hero_mastery_trial", "s": "graduation", "n": 4.0})
	assert.Equal(t, true, player.ok(http.MethodPost, path, gift)["replayed"])
	gift["request_id"] = "another-gift"
	assert.Equal(t, unavailable, player.fails(http.MethodPost, path, gift))
	read := player.ok(http.MethodGet, "/api/game/wendao/hero", nil)
	view = read["hero"].(map[string]any)["mastery_trials"].(map[string]any)
	assert.EqualValues(t, 15, view["mask"])
	assert.Equal(t, true, view["graduation_claimed"])
	saved, err := loadWendaoSave(player.user.Id)
	require.NoError(t, err)
	assert.Equal(t, 31, saved.Hero.MasteryMask)
	assert.Equal(t, start.Sect.Res.Stone+1400, saved.Sect.Res.Stone)
	assert.Equal(t, start.Sect.Res.Herb+120, saved.Sect.Res.Herb)
	assert.Equal(t, start.Hero.Essence+85, saved.Hero.Essence)
	assert.Equal(t, start.Rift, saved.Rift)
	assert.Equal(t, start.AbyssLoot, saved.AbyssLoot)
	assert.Equal(t, 0.0, player.balance())
	var logs int64
	require.NoError(t, env.db.Model(&model.GameCoinLog{}).Where("user_id = ?", player.user.Id).Count(&logs).Error)
	assert.Zero(t, logs)
}
