package controller

import (
	"maps"
	"math"
	"net/http"
	"strconv"
	"testing"
	"testing/synctest"
	"time"

	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/wendao"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const patrolActionPath = "/api/game/wendao/sect/action"

func TestSectPatrolBountyActionAndReceiptNormalization(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		foundTestSect(t, player)
		editWendao(t, player, func(save *wendao.Save) {
			save.Rift.Crystals, save.Rift.Runs, save.Rift.BestTribulation = 185, 4, 2
			save.AbyssLoot = wendao.LootDay{Day: "1999-12-31", Runs: 1}
			s := save.Sect
			s.Disciples[0].Element = s.PatrolBounties(time.Now().Unix())[0].Element
		})
		view := sectView(t, player, map[string]any{"action": "sync"})
		bounty := view["patrol_bounty"].(map[string]any)
		require.Len(t, bounty["bounties"], 3)
		before := saveOf(t, player)
		id := before.Sect.Disciples[0].Id
		body := map[string]any{
			"type": "patrol_bounty", "sector": 0, "disciple": id,
			"expected_day": bounty["day"], "request_id": "patrol-1",
		}
		first := player.ok(http.MethodPost, patrolActionPath, body)
		got := first["sect"].(map[string]any)["patrol_bounty"].(map[string]any)
		assert.Equal(t, true, got["claimed"])
		assert.Equal(t, 0.0, got["claimed_sector"])
		assert.EqualValues(t, id, got["claimed_disciple"])
		assert.Equal(t, 1.0, got["patrol_count"])
		assert.Equal(t, map[string]any{"stone": 42.0, "herb": 16.0, "ore": 8.0}, got["gain"])
		assert.NotContains(t, first, "balance")
		assert.NotContains(t, first, "rift")
		assert.NotContains(t, got, "patrol_request_sum")
		assert.NotContains(t, got, "patrol_request_id")

		// Transport aliases and unrelated fields must not change the receipt.
		delete(body, "type")
		body["action"] = "patrol_bounty"
		body["building"], body["choice"], body["team"], body["tier"] = "hall", 7, []int{999}, 3
		replay := player.ok(http.MethodPost, patrolActionPath, body)
		assert.Equal(t, true, replay["replayed"])
		assert.Empty(t, replay["events"])
		assert.Equal(t, got, replay["sect"].(map[string]any)["patrol_bounty"])

		editWendao(t, player, func(save *wendao.Save) {
			for i := range wendao.ReceiptKeep {
				require.NoError(t, save.Admit("other-"+strconv.Itoa(i), "sync", time.Now().Unix()))
			}
		})
		require.Nil(t, saveOf(t, player).Receipt("patrol-1"))
		evicted := wendaoSaveRow(t, player)
		replay = player.ok(http.MethodPost, patrolActionPath, body)
		assert.Equal(t, true, replay["replayed"])
		assert.Empty(t, replay["events"])
		assert.Equal(t, got, replay["sect"].(map[string]any)["patrol_bounty"])
		for key, change := range map[string]any{"sector": 1, "disciple": before.Sect.Disciples[1].Id, "expected_day": "2000-01-02"} {
			conflict := maps.Clone(body)
			conflict[key] = change
			assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoRequestReused),
				player.fails(http.MethodPost, patrolActionPath, conflict))
		}
		body["request_id"] = "patrol-2"
		assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameSectUnavailable),
			player.fails(http.MethodPost, patrolActionPath, body))
		assert.Equal(t, evicted, wendaoSaveRow(t, player))

		after := saveOf(t, player)
		want := before.Sect.Res
		want.Stone, want.Herb, want.Ore = want.Stone+42, want.Herb+16, want.Ore+8
		assert.Equal(t, want, after.Sect.Res)
		assert.Equal(t, before.Rift, after.Rift)
		assert.Equal(t, before.RiftHistory, after.RiftHistory)
		assert.Equal(t, before.AbyssLoot, after.AbyssLoot)
		assert.Equal(t, 0.0, player.balance())
		var logs int64
		require.NoError(t, env.db.Model(&model.GameCoinLog{}).Where("user_id = ?", player.user.Id).Count(&logs).Error)
		assert.Zero(t, logs)
	})
}

func TestSectPatrolBountySectorAndUTCBoundary(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	player := env.player(0, gameTestIpA)
	now := time.Date(2026, 12, 25, 23, 59, 59, 0, time.UTC)
	previous := wendaoNow
	wendaoNow = func() time.Time { return now }
	t.Cleanup(func() { wendaoNow = previous })
	store := player.ok(http.MethodPost, patrolActionPath, map[string]any{"action": "sync"})
	assert.NotContains(t, store["sect"], "patrol_bounty")
	body := map[string]any{"action": "patrol_bounty", "disciple": 1, "sector": 0, "expected_day": "2026-12-25", "request_id": "today"}
	player.fails(http.MethodPost, patrolActionPath, body)
	editWendao(t, player, func(save *wendao.Save) { save.Sect = wendao.NewSect(7, now.Unix()) })
	before := wendaoSaveRow(t, player)
	for _, change := range []map[string]any{
		{"sector": nil}, {"sector": -1}, {"sector": 3}, {"type": "sync"},
		{"request_id": " "}, {"disciple": 0}, {"expected_day": nil},
	} {
		invalid := maps.Clone(body)
		maps.Copy(invalid, change)
		player.fails(http.MethodPost, patrolActionPath, invalid)
	}
	delete(body, "sector")
	player.fails(http.MethodPost, patrolActionPath, body)
	assert.Equal(t, before, wendaoSaveRow(t, player))
	body["sector"] = 0
	player.ok(http.MethodPost, patrolActionPath, body)
	snapshot := wendaoSaveRow(t, player)

	now = now.Add(time.Second)
	replay := player.ok(http.MethodPost, patrolActionPath, body)
	assert.Equal(t, true, replay["replayed"])
	tomorrow := replay["sect"].(map[string]any)["patrol_bounty"].(map[string]any)
	assert.Equal(t, "2026-12-26", tomorrow["day"])
	assert.Equal(t, false, tomorrow["claimed"])
	assert.NotContains(t, tomorrow, "gain")
	body["request_id"] = "tomorrow"
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState),
		player.fails(http.MethodPost, patrolActionPath, body))
	assert.Equal(t, snapshot, wendaoSaveRow(t, player))
	body["expected_day"] = tomorrow["day"]
	player.ok(http.MethodPost, patrolActionPath, body)
	assert.Equal(t, 2, sectOf(t, player).PatrolCount)
}

func TestPatrolBountyRollbackAndFullStoreDoNotConsumeReceipt(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		id := prepareOutpostSect(t, player)
		now := time.Now().Unix()
		body := map[string]any{"action": "patrol_bounty", "sector": 0, "disciple": id, "expected_day": "2000-01-01", "request_id": "retry"}
		for _, future := range []string{"seen", "hero", "sect"} {
			editWendao(t, player, func(save *wendao.Save) {
				save.Seen, save.Hero.Last, save.Sect.Last = now, now, now
				switch future {
				case "seen":
					save.Seen++
				case "hero":
					save.Hero.Last++
				case "sect":
					save.Sect.Last++
				}
			})
			before := wendaoSaveRow(t, player)
			assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState),
				player.fails(http.MethodPost, patrolActionPath, body), future)
			assert.Equal(t, before, wendaoSaveRow(t, player))
		}
		editSect(t, player, func(s *wendao.Sect) {
			s.Last = now - 3600
			s.Res = wendao.Cost{Stone: math.MaxInt - 1, Herb: math.MaxInt, Ore: math.MaxInt}
		})
		before := wendaoSaveRow(t, player)
		assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameSectUnavailable),
			player.fails(http.MethodPost, patrolActionPath, body))
		assert.Equal(t, before, wendaoSaveRow(t, player))
		assert.Nil(t, saveOf(t, player).Receipt("retry"))

		editSect(t, player, func(s *wendao.Sect) { s.Res.Ore -= 2; s.Buildings[wendao.BuildingMine] = 0 })
		claimed := sectView(t, player, body)["patrol_bounty"].(map[string]any)
		assert.Equal(t, 1.0, claimed["patrol_count"])
		assert.Equal(t, map[string]any{"ore": 2.0}, claimed["gain"])
		after := saveOf(t, player)
		assert.NotNil(t, after.Receipt("retry"))
		assert.Equal(t, math.MaxInt, after.Sect.Res.Stone)
		assert.Equal(t, math.MaxInt, after.Sect.Res.Ore)
	})
}

func TestSectPatrolBountyOnlyCountsActiveFighters(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		first := prepareOutpostSect(t, player)
		second := sectOf(t, player).Disciples[1].Id
		round := player.ok(http.MethodPost, "/api/game/wendao/sect/tournament/start", map[string]any{"team": []int{first}})
		editWendao(t, player, func(save *wendao.Save) {
			save.Hero.Battle = &wendao.HeroBattle{Team: []int{second}, Fight: &wendao.Duel{Issued: time.Now().Unix()}}
		})
		sync := map[string]any{"action": "sync"}
		assert.NotContains(t, sectView(t, player, sync), "patrol_bounty")
		body := map[string]any{"action": "patrol_bounty", "sector": 1, "expected_day": "2000-01-01", "request_id": "waiting"}
		before := wendaoSaveRow(t, player)
		for _, id := range []int{first, second} {
			body["disciple"] = id
			assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameSectUnavailable),
				player.fails(http.MethodPost, patrolActionPath, body))
		}
		assert.Equal(t, before, wendaoSaveRow(t, player))

		// An expired tournament no longer occupies its fighter. An unrelated team
		// in the shared action cannot make the other fighter part of this patrol.
		require.NoError(t, env.db.Model(&model.GameSession{}).Where("id = ?", round["session_id"]).
			Update("created_at", time.Now().Unix()-skillSessionTTL-1).Error)
		assert.Contains(t, sectView(t, player, sync), "patrol_bounty")
		body["disciple"], body["team"] = first, []int{second}
		claimed := sectView(t, player, body)["patrol_bounty"].(map[string]any)
		assert.EqualValues(t, first, claimed["claimed_disciple"])
	})
}
