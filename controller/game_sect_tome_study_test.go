package controller

import (
	"net/http"
	"strings"
	"testing"
	"testing/synctest"
	"time"

	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/dungeon"
	"github.com/QuantumNous/new-api/pkg/wendao"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const tomeActionPath = "/api/game/wendao/sect/action"

func TestSectTomeStudyReceiptsAndIsolation(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	synctest.Test(t, func(t *testing.T) {
		player := env.player(7, gameTestIpA)
		player.ok(http.MethodPost, "/api/game/wendao/hero/action", map[string]any{"action": "create", "class": dungeon.ClassWarrior})
		foundTestSect(t, player)
		editWendao(t, player, func(save *wendao.Save) {
			save.Sect.Buildings[wendao.BuildingHall] = wendao.ManualMinHall
			save.Sect.Manuals = []*wendao.SectManual{
				{School: wendao.ManualSchoolBody, Level: 3},
				{School: wendao.ManualSchoolSword, Level: 5},
			}
			save.Rift.Crystals, save.Rift.Runs, save.Rift.BestTribulation = 35, 8, 2
			save.AbyssLoot = wendao.LootDay{Day: "1999-12-31", Runs: 1}
		})
		v := sectView(t, player, map[string]any{"action": "sync"})["tome_study"].(map[string]any)
		assert.Equal(t, "2000-01-01", v["day"])
		assert.Equal(t, 8.0, v["total_level"])
		assert.NotContains(t, v, "note")
		before, coins := saveOf(t, player), player.balance()
		var logsBefore, logsAfter int64
		require.NoError(t, env.db.Model(&model.GameCoinLog{}).Where("user_id = ?", player.user.Id).Count(&logsBefore).Error)
		study := map[string]any{"action": "tome_study", "expected_day": v["day"], "request_id": "daily"}
		claim := map[string]any{"action": "tome_milestone_claim", "tier": 2, "request_id": "seal"}
		for _, body := range []map[string]any{study, claim} {
			first := player.ok(http.MethodPost, tomeActionPath, body)
			got := first["sect"].(map[string]any)["tome_study"].(map[string]any)
			assert.NotContains(t, got, "receipts")
			assert.Equal(t, true, got["studied_today"])
			assert.Equal(t, 1.0, got["days"])
			assert.Equal(t, 7.0, got["note"])
			assert.Equal(t, 28.0, got["stone"])
			assert.Equal(t, 12.0, got["exp"])
			milestones := got["milestones"].([]any)
			require.Len(t, milestones, 3)
			assert.Equal(t, true, milestones[0].(map[string]any)["claimable"])
			assert.Equal(t, body["action"] == "tome_milestone_claim", milestones[1].(map[string]any)["claimed"])
			assert.Equal(t, false, milestones[2].(map[string]any)["claimable"])
			snapshot := wendaoSaveRow(t, player)
			replay := player.ok(http.MethodPost, tomeActionPath, body)
			assert.Equal(t, true, replay["replayed"])
			assert.Empty(t, replay["events"])
			assert.Equal(t, got, replay["sect"].(map[string]any)["tome_study"])
			assert.Equal(t, snapshot, wendaoSaveRow(t, player))
			for _, response := range []map[string]any{first, replay} {
				assert.NotContains(t, response, "balance")
				assert.NotContains(t, response, "rift")
			}
		}
		// 档位参与摘要。另一档仍可领，但不能借用同一张收据。
		snapshot := wendaoSaveRow(t, player)
		conflict := player.fails(http.MethodPost, tomeActionPath, map[string]any{
			"action": "tome_milestone_claim", "tier": 1, "request_id": "seal",
		})
		assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoRequestReused), conflict)
		assert.Equal(t, snapshot, wendaoSaveRow(t, player))

		// 即使通用收据已被挤出，原请求和换号重发均不能再到账。
		editWendao(t, player, func(save *wendao.Save) { save.Receipts = nil })
		snapshot = wendaoSaveRow(t, player)
		for _, body := range []map[string]any{study, claim} {
			replay := player.ok(http.MethodPost, tomeActionPath, body)
			assert.Equal(t, true, replay["replayed"])
			assert.Empty(t, replay["events"])
			body["request_id"] = "another"
			player.fails(http.MethodPost, tomeActionPath, body)
		}
		for _, id := range []string{"seal", "daily"} {
			msg := player.fails(http.MethodPost, tomeActionPath, map[string]any{
				"action": "tome_milestone_claim", "tier": 1, "request_id": id,
			})
			assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoRequestReused), msg)
		}
		assert.Equal(t, snapshot, wendaoSaveRow(t, player))
		after := saveOf(t, player)
		assert.Equal(t, before.Sect.Res.Stone+28+180, after.Sect.Res.Stone)
		assert.Equal(t, before.Sect.Res.Herb+90, after.Sect.Res.Herb)
		assert.Equal(t, before.Hero.Exp+12, after.Hero.Exp)
		assert.Equal(t, before.Rift, after.Rift)
		assert.Equal(t, before.AbyssLoot, after.AbyssLoot)
		assert.Equal(t, before.RiftHistory, after.RiftHistory)
		assert.Equal(t, coins, player.balance())
		require.NoError(t, env.db.Model(&model.GameCoinLog{}).Where("user_id = ?", player.user.Id).Count(&logsAfter).Error)
		assert.Equal(t, logsBefore, logsAfter)
	})
}

func TestSectTomeStudyRejectsInvalidRequests(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		assert.NotContains(t, sectView(t, player, map[string]any{"action": "sync"}), "tome_study")
		editSect(t, player, func(s *wendao.Sect) {
			s.Buildings[wendao.BuildingHall] = wendao.ManualMinHall
			s.Manuals = []*wendao.SectManual{{School: wendao.ManualSchoolSword, Level: 3}}
		})
		snapshot := wendaoSaveRow(t, player)
		player.fails(http.MethodPost, tomeActionPath, map[string]any{"action": "tome_study", "expected_day": "2000-01-01"})
		player.fails(http.MethodPost, tomeActionPath, map[string]any{"action": "tome_milestone_claim", "tier": 1})
		player.fails(http.MethodPost, tomeActionPath, map[string]any{"action": "tome_milestone_claim", "request_id": "retry"})
		for _, id := range []any{nil, "", " ", strings.Repeat("a", wendao.RequestIdMaxLen+1)} {
			player.fails(http.MethodPost, tomeActionPath, map[string]any{"action": "tome_study", "expected_day": "2000-01-01", "request_id": id})
			player.fails(http.MethodPost, tomeActionPath, map[string]any{"action": "tome_milestone_claim", "tier": 1, "request_id": id})
		}
		for _, day := range []any{nil, "", "1999-12-31", "2000-01-02"} {
			player.fails(http.MethodPost, tomeActionPath, map[string]any{"action": "tome_study", "expected_day": day, "request_id": "retry"})
		}
		for _, tier := range []any{nil, false, -1, 0, 1.5, "1", 2, 3, 4, uint64(1) << 63} {
			player.fails(http.MethodPost, tomeActionPath, map[string]any{
				"action": "tome_milestone_claim", "tier": tier, "request_id": "retry", "total_level": 15,
			})
		}
		assert.Equal(t, snapshot, wendaoSaveRow(t, player))
		// 拒绝的请求不占收据。没有主角的旧宗门仍可温书。
		v := sectView(t, player, map[string]any{
			"action": "tome_study", "expected_day": "2000-01-01", "request_id": "retry", "total_level": 15, "stone": 9999,
		})["tome_study"].(map[string]any)
		assert.Equal(t, 18.0, v["stone"])
		assert.Equal(t, 0.0, v["exp"])
	})
}

func TestSectTomeStudyUTCMidnightAfterReceiptEviction(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	player := env.player(0, gameTestIpA)
	editSect(t, player, func(s *wendao.Sect) {
		s.Buildings[wendao.BuildingHall] = wendao.ManualMinHall
		s.Manuals = []*wendao.SectManual{{School: wendao.ManualSchoolSword, Level: 1}}
	})
	midnight := time.Now().UTC().Truncate(24 * time.Hour).Add(24 * time.Hour)
	now := midnight.Add(-time.Second)
	original := wendaoNow
	wendaoNow = func() time.Time { return now }
	t.Cleanup(func() { wendaoNow = original })
	req := map[string]any{"action": "tome_study", "expected_day": now.Format(time.DateOnly), "request_id": "before"}
	first := sectView(t, player, req)["tome_study"].(map[string]any)
	assert.Equal(t, float64(midnight.Unix()), first["reset_at"])
	assert.Equal(t, 1.0, first["days"])
	editWendao(t, player, func(sv *wendao.Save) { sv.Receipts = nil })
	now = midnight
	snapshot := wendaoSaveRow(t, player)
	replay := player.ok(http.MethodPost, tomeActionPath, req)
	assert.Equal(t, true, replay["replayed"])
	assert.Empty(t, replay["events"])
	fresh := replay["sect"].(map[string]any)["tome_study"].(map[string]any)
	assert.Equal(t, now.Format(time.DateOnly), fresh["day"])
	assert.Equal(t, false, fresh["studied_today"])
	assert.NotContains(t, fresh, "note")
	req["request_id"] = "after"
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState), player.fails(http.MethodPost, tomeActionPath, req))
	req["expected_day"], req["request_id"] = fresh["day"], "before"
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoRequestReused), player.fails(http.MethodPost, tomeActionPath, req))
	assert.Equal(t, snapshot, wendaoSaveRow(t, player))
	req["request_id"] = "after"
	next := sectView(t, player, req)["tome_study"].(map[string]any)
	assert.Equal(t, 2.0, next["days"])
	assert.NotEqual(t, first["note"], next["note"])
}
