package controller

import (
	"maps"
	"net/http"
	"strconv"
	"strings"
	"testing"
	"testing/synctest"
	"time"

	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/pkg/wendao"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const discipleStudyPath = "/api/game/wendao/sect/action"

func TestSectDiscipleStudyActionAndReplay(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	synctest.Test(t, func(t *testing.T) {
		player := env.player(7, gameTestIpA)
		foundTestSect(t, player)
		editWendao(t, player, func(save *wendao.Save) {
			save.Sect.Disciples[0].Trait, save.Sect.Disciples[1].Trait = wendao.TraitSteady, wendao.TraitBrave
			save.Rift.Crystals, save.Rift.Runs, save.Rift.BestTribulation = 185, 4, 2
			save.AbyssLoot = wendao.LootDay{Day: "2000-01-01", Runs: 1}
		})
		view := sectView(t, player, map[string]any{"action": "sync"})
		study := view["disciple_study"].(map[string]any)
		assert.Equal(t, "2000-01-01", study["day"])
		assert.Equal(t, false, study["drawn_today"])
		assert.Len(t, study["preview"], 3)
		before := saveOf(t, player)
		pair := []int{before.Sect.Disciples[0].Id, before.Sect.Disciples[1].Id}
		req := map[string]any{
			"type": "disciple_study", "route": 2, "team": pair,
			"expected_day": study["day"], "request_id": "study-1",
		}
		first := player.ok(http.MethodPost, discipleStudyPath, req)
		study = first["sect"].(map[string]any)["disciple_study"].(map[string]any)
		assert.Equal(t, true, study["drawn_today"])
		report := study["last_report"].(map[string]any)
		assert.Equal(t, 2.0, report["route"])
		assert.Equal(t, 64.0, report["fit"])
		assert.Equal(t, map[string]any{"stone": 11.0, "herb": 11.0, "ore": 11.0, "rep": 5.0}, report["gain"])
		after := saveOf(t, player)
		require.NotNil(t, after.Receipt("study-1"))
		assert.Equal(t, wendao.Cost{Stone: 211, Herb: 111, Ore: 11, Rep: 5}, after.Sect.Res)
		assert.Equal(t, before.Rift, after.Rift)
		assert.Equal(t, before.AbyssLoot, after.AbyssLoot)
		assert.Equal(t, before.RiftHistory, after.RiftHistory)

		snapshot := wendaoSaveRow(t, player)
		delete(req, "type")
		req["action"] = "disciple_study"
		replay := player.ok(http.MethodPost, discipleStudyPath, req)
		assert.Equal(t, true, replay["replayed"])
		assert.Empty(t, replay["events"])
		assert.Equal(t, study, replay["sect"].(map[string]any)["disciple_study"])
		for _, response := range []map[string]any{first, replay} {
			assert.NotContains(t, response, "balance")
			assert.NotContains(t, response, "rift")
		}
		req["route"] = 0
		assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoRequestReused), player.fails(http.MethodPost, discipleStudyPath, req))
		req["request_id"] = "study-2"
		stale := i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState)
		assert.Equal(t, stale, player.fails(http.MethodPost, discipleStudyPath, req))
		assert.Equal(t, snapshot, wendaoSaveRow(t, player))

		// 其他操作将收据挤出共享窗口后，原请求也不能再次入账。
		editWendao(t, player, func(save *wendao.Save) {
			for i := range wendao.ReceiptKeep {
				require.NoError(t, save.Admit("other-"+strconv.Itoa(i), "other", time.Now().Unix()))
			}
		})
		require.Nil(t, saveOf(t, player).Receipt("study-1"))
		snapshot = wendaoSaveRow(t, player)
		req["request_id"], req["route"] = "study-1", 2
		assert.Equal(t, stale, player.fails(http.MethodPost, discipleStudyPath, req))
		assert.Equal(t, snapshot, wendaoSaveRow(t, player))
		assert.Equal(t, 7.0, player.balance())
	})
}

func TestSectDiscipleStudyRequiresExplicitRouteDayPairAndReceipt(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		foundTestSect(t, player)
		req := map[string]any{
			"action": "disciple_study", "team": []int{1, 2}, "route": 0,
			"expected_day": "2000-01-01", "request_id": "retry",
		}
		snapshot := wendaoSaveRow(t, player)
		for _, key := range []string{"route", "expected_day", "request_id", "team"} {
			body := maps.Clone(req)
			delete(body, key)
			player.fails(http.MethodPost, discipleStudyPath, body)
		}
		for _, changes := range []map[string]any{
			{"route": nil}, {"route": -1}, {"route": 3}, {"route": 0.5}, {"route": "0"},
			{"expected_day": "1999-12-31"}, {"expected_day": "2000-01-02"},
			{"request_id": "  "}, {"request_id": strings.Repeat("x", wendao.RequestIdMaxLen+1)},
			{"team": []int{1, 1}}, {"team": []int{1, 999}}, {"team": []int{0, 1}}, {"team": []any{nil, 1}},
			{"team": []int{1, 2, 3}}, {"disciples": []int{1, 2}}, {"type": "sync"},
		} {
			body := maps.Clone(req)
			maps.Copy(body, changes)
			player.fails(http.MethodPost, discipleStudyPath, body)
		}
		assert.Equal(t, snapshot, wendaoSaveRow(t, player))
		player.ok(http.MethodPost, discipleStudyPath, req)
		assert.Equal(t, 0, sectOf(t, player).DiscipleStudyLast.Route)
	})
}

func TestSectDiscipleStudyWaitsForActiveFighters(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		foundTestSect(t, player)
		req := map[string]any{
			"action": "disciple_study", "disciples": []int{1, 2}, "route": 1,
			"expected_day": "2000-01-01", "request_id": "wait",
		}
		round := player.ok(http.MethodPost, "/api/game/wendao/sect/tournament/start", map[string]any{"team": []int{2}})
		snapshot := wendaoSaveRow(t, player)
		assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameSectUnavailable), player.fails(http.MethodPost, discipleStudyPath, req))
		assert.Equal(t, snapshot, wendaoSaveRow(t, player))
		player.ok(http.MethodPost, "/api/game/wendao/sect/tournament/action", puzzleAction(round, map[string]any{"action": "abandon"}))
		player.ok(http.MethodPost, discipleStudyPath, req)
		assert.Equal(t, [2]int{1, 2}, sectOf(t, player).DiscipleStudyLast.DiscipleIds)
	})
}
