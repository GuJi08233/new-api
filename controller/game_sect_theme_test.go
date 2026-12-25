package controller

import (
	"net/http"
	"testing"
	"testing/synctest"

	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/pkg/wendao"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestSectThemeActionReceiptsAndIsolation(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	// 固定操作期间的时钟，灵石增减只来自解锁费用。
	synctest.Test(t, func(t *testing.T) {
		player := env.player(7, gameTestIpA)
		const path = "/api/game/wendao/sect/action"
		foundTestSect(t, player)
		editWendao(t, player, func(save *wendao.Save) {
			save.Sect.Buildings[wendao.BuildingHall] = 6
			save.Sect.Res = wendao.Cost{Stone: 5000, Rep: 119}
			save.Rift.Crystals, save.Rift.Runs, save.Rift.BestTribulation = 125, 9, 2
			save.AbyssLoot = wendao.LootDay{Day: "2026-12-24", Runs: 2}
		})
		before := saveOf(t, player)
		coins := player.balance()
		unlock := map[string]any{"action": "unlock_sect_theme", "key": "crimson", "request_id": "theme-1"}
		unavailable := i18n.Translate(i18n.LangEn, i18n.MsgGameSectUnavailable)
		assert.Equal(t, unavailable, player.fails(http.MethodPost, path, map[string]any{
			"action": "set_sect_theme", "key": "crimson",
		}))
		assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameSectResources), player.fails(http.MethodPost, path, unlock))
		assert.Equal(t, before, saveOf(t, player), "failed purchase must also roll back the receipt")

		editSect(t, player, func(s *wendao.Sect) { s.Res.Rep = 600 })
		for _, id := range []string{"", "  "} {
			body := map[string]any{"action": "unlock_sect_theme", "key": "crimson"}
			if id != "" {
				body["request_id"] = id
			}
			assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgInvalidParams), player.fails(http.MethodPost, path, body))
		}
		bought := player.ok(http.MethodPost, path, unlock)
		sect := bought["sect"].(map[string]any)
		themes := sect["courtyard_themes"].(map[string]any)
		assert.Equal(t, "bamboo", themes["active"])
		assert.Equal(t, []any{"bamboo", "crimson"}, themes["unlocked"])
		require.Len(t, themes["catalog"], 4)
		assert.Equal(t, map[string]any{
			"key": "crimson", "min_hall": 2.0, "cost": map[string]any{"stone": 1200.0, "rep": 120.0},
		}, themes["catalog"].([]any)[1])
		assert.Equal(t, map[string]any{"stone": 3800.0, "rep": 480.0}, sect["res"])
		assert.NotNil(t, saveOf(t, player).Receipt("theme-1"))

		switched := player.ok(http.MethodPost, path, map[string]any{"action": "set_sect_theme", "key": "crimson"})
		assert.Equal(t, "crimson", switched["sect"].(map[string]any)["courtyard_themes"].(map[string]any)["active"])
		snapshot := wendaoSaveRow(t, player)
		replayed := player.ok(http.MethodPost, path, unlock)
		assert.Equal(t, true, replayed["replayed"])
		assert.Empty(t, replayed["events"])
		assert.Equal(t, switched["sect"].(map[string]any)["courtyard_themes"], replayed["sect"].(map[string]any)["courtyard_themes"])
		assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoRequestReused), player.fails(http.MethodPost, path, map[string]any{
			"action": "unlock_sect_theme", "key": "frost", "request_id": "theme-1",
		}))
		assert.Equal(t, unavailable, player.fails(http.MethodPost, path, map[string]any{
			"action": "unlock_sect_theme", "key": "crimson", "request_id": "theme-2",
		}))
		assert.Equal(t, snapshot, wendaoSaveRow(t, player))

		for _, data := range []map[string]any{bought, switched, replayed} {
			assert.NotContains(t, data, "rift")
			assert.NotContains(t, data, "balance")
		}
		after := saveOf(t, player)
		assert.Equal(t, "crimson", after.Sect.Theme)
		assert.Equal(t, []string{"crimson"}, after.Sect.Themes)
		assert.Equal(t, wendao.Cost{Stone: 3800, Rep: 480}, after.Sect.Res)
		assert.Equal(t, before.Rift, after.Rift)
		assert.Equal(t, before.AbyssLoot, after.AbyssLoot)
		assert.Equal(t, coins, player.balance())
	})
}
