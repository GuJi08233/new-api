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

func TestWendaoBeastBondViewAndIsolation(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	player := env.player(0, gameTestIpA)
	at := time.Date(2026, 1, 4, 12, 0, 0, 0, time.Local)
	previous := wendaoNow
	wendaoNow = func() time.Time { return at }
	t.Cleanup(func() { wendaoNow = previous })

	player.ok(http.MethodPost, "/api/game/wendao/hero/action", map[string]any{
		"action": "create", "class": dungeon.ClassWarrior,
	})
	editWendao(t, player, func(save *wendao.Save) {
		save.Hero.Cave[wendao.RoomDen] = wendao.MaxRoomLevel
		save.Hero.Beasts = []*wendao.Beast{
			{Id: 1, Kind: wendao.BeastTiger, Aptitude: 3, Level: 1, Bond: 80},
			{Id: 2, Kind: wendao.BeastDeer, Aptitude: 3, Level: 1, Stage: 1, Bond: 80},
			{Id: 3, Kind: wendao.BeastTurtle, Aptitude: 3, Level: 1, Stage: 1, Bond: 80},
			{Id: 4, Kind: wendao.BeastBird, Aptitude: 3, Level: 1},
			{Id: 5, Kind: wendao.BeastApe, Aptitude: 3, Level: 1},
			{Id: 6, Kind: wendao.BeastFox, Aptitude: 5, Level: 1, Stage: 2, Awaken: 1},
		}
		save.Hero.NextBeast = 6
	})

	answer := player.ok(http.MethodGet, "/api/game/wendao/hero", nil)
	hero := answer["hero"].(map[string]any)
	bonds := hero["beast_bonds"].(map[string]any)
	require.Len(t, bonds["bonds"].([]any), 6)
	summary := bonds["summary"].(map[string]any)
	assert.Equal(t, float64(10), summary["cultivate_pct"])
	assert.Equal(t, float64(6), summary["travel_pct"])
	assert.Equal(t, float64(10), summary["feed_exp_pct"])
	assert.Equal(t, float64(6), bonds["current_owned_count"])

	saved, err := model.GetGameSave(player.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	assert.False(t, strings.Contains(saved, `"beast_bonds"`), "HeroView is derived and never saved")
	beforeCoins := player.balance()
	var coinLogs int64
	require.NoError(t, env.db.Model(&model.GameCoinLog{}).Where("user_id = ?", player.user.Id).Count(&coinLogs).Error)
	assert.Equal(t, int64(0), coinLogs)
	assert.Equal(t, beforeCoins, player.balance())

	// The public rules endpoint contains six cultivation bonds. The separate Rift
	// setup is covered by the package-level isolation test and is never in this view.
	journey := player.ok(http.MethodGet, "/api/game/wendao", nil)["journey"].(map[string]any)
	bondRules := journey["beast_bonds"].(map[string]any)
	require.Len(t, bondRules["bonds"].([]any), 6)
}
