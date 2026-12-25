package controller

import (
	"net/http"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/doufa"
	"github.com/QuantumNous/new-api/pkg/dungeon"
	"github.com/QuantumNous/new-api/pkg/wendao"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestWendaoMeridianResonanceHeroViewAndRules(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	player := env.player(0, gameTestIpA)
	at := time.Date(2026, 1, 4, 12, 0, 0, 0, time.Local)
	previous := wendaoNow
	wendaoNow = func() time.Time { return at }
	t.Cleanup(func() { wendaoNow = previous })

	const action = "/api/game/wendao/hero/action"
	player.ok(http.MethodPost, action, map[string]any{
		"action": "create", "class": dungeon.ClassWarrior,
	})

	journey := player.ok(http.MethodGet, "/api/game/wendao", nil)["journey"].(map[string]any)
	rules := journey["meridian_resonance"].(map[string]any)
	assert.Equal(t, float64(wendao.MaxMeridianLevel), rules["target"])
	assert.Len(t, rules["rules"], 4)

	initial := player.ok(http.MethodGet, "/api/game/wendao/hero", nil)["hero"].(map[string]any)
	chart := initial["meridian_resonance"].(map[string]any)
	assert.Len(t, chart["sets"], 4)
	assert.Equal(t, false, chart["master"])

	editWendao(t, player, func(save *wendao.Save) {
		save.Sect.Res.Stone = 1000
		save.Hero.Essence = 100
	})
	partial := player.ok(http.MethodPost, action, map[string]any{"action": "open_meridian", "item": wendao.MeridianRen})
	assert.Equal(t, initial["rate"], partial["hero"].(map[string]any)["rate"])
	open := map[string]any{"action": "open_meridian", "item": wendao.MeridianDu, "request_id": "resonance-du"}
	updated := player.ok(http.MethodPost, action, open)
	hero := updated["hero"].(map[string]any)
	updatedChart := hero["meridian_resonance"].(map[string]any)
	assert.Equal(t, map[string]any{"cultivate_pct": 5.0}, updatedChart["summary"])
	assert.Equal(t, updatedChart, hero["sheet"].(map[string]any)["meridian_resonance"])
	assert.Greater(t, updated["meditation"].(map[string]any)["rates"].([]any)[0].(float64),
		partial["meditation"].(map[string]any)["rates"].([]any)[0].(float64))
	replay := player.ok(http.MethodPost, action, open)
	require.Equal(t, true, replay["replayed"])
	assert.Equal(t, updated["meditation"], replay["meditation"])
	assert.Equal(t, updated["travel"], replay["travel"])

	raw, err := model.GetGameSave(player.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	assert.NotContains(t, raw, "meridian_resonance")
	assert.Equal(t, 23, saveOf(t, player).Schema)
	reset := player.ok(http.MethodPost, action, map[string]any{"action": "reset_meridians"})
	assert.Equal(t, partial["meditation"], reset["meditation"])
	assert.Equal(t, partial["travel"], reset["travel"])
	assert.Equal(t, chart, reset["hero"].(map[string]any)["meridian_resonance"])
	assert.Zero(t, player.balance())
	var coinLogs int64
	require.NoError(t, env.db.Model(&model.GameCoinLog{}).Where("user_id = ?", player.user.Id).Count(&coinLogs).Error)
	assert.Zero(t, coinLogs)
}

func TestWendaoMeridianResonanceDoesNotAffectRift(t *testing.T) {
	require.NoError(t, i18n.Init())
	player := newGameTestEnv(t, riftSettings()).player(0, gameTestIpA)
	player.ok(http.MethodPost, "/api/game/wendao/hero/action", map[string]any{"action": "create", "class": dungeon.ClassWarrior})
	editWendao(t, player, func(save *wendao.Save) {
		save.Hero.Realm = 3
		for _, spec := range wendao.MeridianSpecs {
			save.Hero.Meridians[spec.Id] = wendao.MaxMeridianLevel
		}
	})
	require.True(t, saveOf(t, player).Hero.MeridianResonanceView().Master)

	// 以同一种子和流派独立构造无天赋秘境，核对实际首房的完整开局数值。
	started := player.ok(http.MethodPost, riftBase+"/start", map[string]any{"class": dungeon.ClassWarrior})["session"].(map[string]any)
	baseline, err := doufa.NewRun(riftRun(t, player.user.Id).Rng, dungeon.ClassWarrior, nil)
	require.NoError(t, err)
	require.NoError(t, baseline.Enter(0, 0))
	riftAct(player, started, map[string]any{"action": "enter", "choice": 0})
	room := riftRun(t, player.user.Id).Room
	require.NotNil(t, room)
	assert.Equal(t, baseline.Room.Setup, room.Setup)
}
