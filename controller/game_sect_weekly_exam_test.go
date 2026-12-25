package controller

import (
	"maps"
	"math"
	"net/http"
	"strconv"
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

const weeklyExamPath = "/api/game/wendao/sect/action"

func TestSectWeeklyExamLegacyTierReceipt(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		foundTestSect(t, player)
		// 模拟上线前以 Action.Tier (int) 记下的温书收据。
		sum, err := wendaoRequestSum("sect", wendao.Action{Type: "tome_milestone_claim", Tier: 2})
		require.NoError(t, err)
		editWendao(t, player, func(save *wendao.Save) {
			require.NoError(t, save.Admit("legacy", sum, time.Now().Unix()))
		})
		before := wendaoSaveRow(t, player)
		req := map[string]any{
			"action": "tome_milestone_claim", "tier": 2, "request_id": "legacy",
			"expected_week": false,
		}
		replay := player.ok(http.MethodPost, weeklyExamPath, req)
		assert.Equal(t, true, replay["replayed"])
		assert.NotContains(t, replay, "weekly_exam_receipt")
		req["action"], req["expected_week"] = "weekly_exam_claim", "1999-W52"
		assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoRequestReused), player.fails(http.MethodPost, weeklyExamPath, req))
		assert.Equal(t, before, wendaoSaveRow(t, player))
	})
}

func TestSectWeeklyExamUTCWeekKeys(t *testing.T) {
	for _, tc := range []struct{ instant, week, reset string }{
		{"2018-12-31T08:59:59+09:00", "2018-W52", "2018-12-31"},
		{"2018-12-30T19:00:00-05:00", "2019-W01", "2019-01-07"},
		{"2019-01-01T00:00:00Z", "2019-W01", "2019-01-07"},
		{"2026-12-31T23:59:59Z", "2026-W53", "2027-01-04"},
		{"2027-01-01T00:00:00Z", "2026-W53", "2027-01-04"},
		{"2027-01-04T08:59:59+09:00", "2026-W53", "2027-01-04"},
		{"2027-01-03T19:00:00-05:00", "2027-W01", "2027-01-11"},
	} {
		at, err := time.Parse(time.RFC3339, tc.instant)
		require.NoError(t, err)
		reset, err := time.Parse(time.DateOnly, tc.reset)
		require.NoError(t, err)
		s := wendao.NewSect(42, at.Unix())
		day := at.UTC().Format(time.DateOnly)
		_, err = s.Apply(wendao.Action{Type: "merit_stipend", ExpectedDay: day}, at.Unix())
		require.NoError(t, err, tc.instant)
		v := s.WeeklyExamView(at.Unix())
		week, _ := wendao.WeekOf(day)
		assert.Equal(t, tc.week, s.WeeklyExamWeek, tc.instant)
		assert.Equal(t, tc.week, v.Week, tc.instant)
		assert.Equal(t, week, v.Week, tc.instant)
		assert.Equal(t, sectAllianceWeekAt(at.UTC()), v.Week, tc.instant)
		assert.Equal(t, reset.Unix(), v.ResetAt, tc.instant)
	}
}

func TestSectWeeklyExamEarnClaimReplayAndEviction(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		foundTestSect(t, player)
		const day, week = "2000-01-01", "1999-W52"
		preview := player.ok(http.MethodGet, "/api/game/wendao/sect/outpost", nil)
		view := preview["sect"].(map[string]any)["weekly_exam"].(map[string]any)
		assert.Equal(t, week, view["week"])
		assert.Equal(t, 0.0, view["score"])
		assert.Len(t, view["sources"], 5)
		assert.Len(t, view["tiers"], 3)
		assert.Equal(t, []any{3.0, 8.0, 16.0}, view["milestones"])
		req := map[string]any{
			"type": "weekly_exam_claim", "tier": 0, "expected_week": week, "request_id": "exam",
			"score": 100, "count": 100, "gain": map[string]int{"stone": 99999},
		}
		player.fails(http.MethodPost, weeklyExamPath, req)
		for i, body := range []map[string]any{
			{"action": "garden_ward", "bed": 0, "ward": 1},
			{"action": "disciple_study", "route": 0, "disciples": []int{1, 2}},
			{"action": "patrol_bounty", "sector": 0, "disciple": 1},
			{"action": "merit_stipend"},
			{"action": "hearth_tune", "flame": wendao.FireSteady},
			{"action": "dao_riddle", "choice": 0},
		} {
			body["expected_day"], body["request_id"] = day, body["action"]
			result := sectView(t, player, body)
			assert.Equal(t, float64(5*(i+1)), result["weekly_exam"].(map[string]any)["score"])
		}
		tune := map[string]any{"action": "hearth_tune", "flame": wendao.FireSteady, "request_id": "hearth_tune", "expected_day": day}
		assert.Equal(t, 30.0, sectView(t, player, tune)["weekly_exam"].(map[string]any)["score"])
		first := player.ok(http.MethodPost, weeklyExamPath, req)
		assert.Equal(t, map[string]any{
			"week": week, "tier": 0.0, "threshold": 30.0,
			"gain": map[string]any{"stone": 120.0, "herb": 60.0, "rep": 5.0},
		}, first["weekly_exam_receipt"])
		req = map[string]any{"action": "weekly_exam_claim", "tier": 0, "expected_week": week, "request_id": "exam"}
		snapshot := wendaoSaveRow(t, player)
		replay := player.ok(http.MethodPost, weeklyExamPath, req)
		assert.Equal(t, true, replay["replayed"])
		assert.Equal(t, first["weekly_exam_receipt"], replay["weekly_exam_receipt"])
		assert.Empty(t, replay["events"])
		// 共用字段不属于周考核协议，尤其不能把远征的进度令牌当成周考核的前置条件。
		extra := maps.Clone(req)
		maps.Copy(extra, map[string]any{
			"type": "weekly_exam_claim", "expected_day": "yesterday", "choice": 2,
			"team": []int{1, 2}, "building": "hall", "sector": 1, "route": 1, "count": "unused",
			"run_id": 42, "expected_stage": "unknown", "bed": false, "ward": false,
		})
		replay = player.ok(http.MethodPost, weeklyExamPath, extra)
		assert.Equal(t, true, replay["replayed"])
		assert.Equal(t, first["weekly_exam_receipt"], replay["weekly_exam_receipt"])
		for field, value := range map[string]any{"tier": 1, "expected_week": "2000-W01"} {
			changed := maps.Clone(req)
			changed[field] = value
			assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoRequestReused), player.fails(http.MethodPost, weeklyExamPath, changed))
		}
		delete(req, "tier")
		player.fails(http.MethodPost, weeklyExamPath, req)
		req["tier"] = nil
		player.fails(http.MethodPost, weeklyExamPath, req)
		assert.Equal(t, snapshot, wendaoSaveRow(t, player))

		editWendao(t, player, func(save *wendao.Save) {
			for i := range wendao.ReceiptKeep {
				require.NoError(t, save.Admit("other-"+strconv.Itoa(i), "sync", time.Now().Unix()))
			}
		})
		require.Nil(t, saveOf(t, player).Receipt("exam"))
		snapshot = wendaoSaveRow(t, player)
		req["tier"] = 0
		player.fails(http.MethodPost, weeklyExamPath, req)
		req["request_id"] = "another"
		player.fails(http.MethodPost, weeklyExamPath, req)
		assert.Equal(t, snapshot, wendaoSaveRow(t, player))
	})
}

func TestSectWeeklyExamCrossWeekReceiptAndIsolation(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		now := time.Date(2027, 1, 3, 23, 59, 59, 0, time.UTC).In(time.FixedZone("UTC-5", -5*3600))
		previous := wendaoNow
		wendaoNow = func() time.Time { return now }
		t.Cleanup(func() { wendaoNow = previous })
		editWendao(t, player, func(save *wendao.Save) {
			save.Sect = wendao.NewSect(42, now.Unix())
			save.Sect.WeeklyExamWeek = "2026-W53"
			save.Sect.WeeklyExamProgress = [5]int{4, 4, 4, 4, 4}
			save.Sect.WeeklyExamPerfectWeeks = 8
			var err error
			save.Hero, err = wendao.NewHero(dungeon.ClassWarrior, now.Unix())
			require.NoError(t, err)
			save.Rift.Crystals, save.Rift.Runs, save.Rift.BestTribulation = 185, 4, 2
			save.AbyssLoot = wendao.LootDay{Day: "2027-01-03", Runs: 2}
		})
		before := saveOf(t, player)
		req := map[string]any{"action": "weekly_exam_claim", "tier": 2, "expected_week": "2026-W53", "request_id": "old"}
		first := player.ok(http.MethodPost, weeklyExamPath, req)
		assert.Equal(t, map[string]any{
			"week": "2026-W53", "tier": 2.0, "threshold": 100.0,
			"gain": map[string]any{"stone": 320.0, "herb": 120.0, "ore": 80.0, "rep": 20.0, "essence": 10.0},
		}, first["weekly_exam_receipt"])
		assert.Contains(t, first["events"], map[string]any{"k": "hero_essence", "n": 10.0})
		after := saveOf(t, player)
		assert.Equal(t, wendao.Cost{Stone: 520, Herb: 220, Ore: 80, Rep: 20}, after.Sect.Res)
		assert.Equal(t, before.Hero.Essence+10, after.Hero.Essence)
		assert.Equal(t, uint8(4), after.Sect.WeeklyExamMask)
		// 成功的收据优先于时钟校验。时钟回拨时允许读原收据，不能开放新的领取。
		snapshot := wendaoSaveRow(t, player)
		now = now.Add(-time.Second)
		rolledBack := player.ok(http.MethodPost, weeklyExamPath, req)
		assert.Equal(t, first["weekly_exam_receipt"], rolledBack["weekly_exam_receipt"])
		assert.Equal(t, true, rolledBack["sect"].(map[string]any)["weekly_exam"].(map[string]any)["clock_stale"])
		assert.Equal(t, snapshot, wendaoSaveRow(t, player))
		now = now.Add(2 * time.Second)
		preview := player.ok(http.MethodGet, "/api/game/wendao/sect/outpost", nil)
		replay := player.ok(http.MethodPost, weeklyExamPath, req)
		assert.Equal(t, true, replay["replayed"])
		assert.Empty(t, replay["events"])
		assert.Equal(t, first["weekly_exam_receipt"], replay["weekly_exam_receipt"])
		next := replay["sect"].(map[string]any)["weekly_exam"].(map[string]any)
		assert.Equal(t, "2027-W01", next["week"])
		assert.Equal(t, next, preview["sect"].(map[string]any)["weekly_exam"])
		assert.Equal(t, 0.0, next["score"])
		assert.Equal(t, 8.0, next["perfect_weeks"])
		for _, tier := range next["tiers"].([]any) {
			assert.Equal(t, false, tier.(map[string]any)["claimed"])
		}
		assert.Equal(t, snapshot, wendaoSaveRow(t, player))
		// 新周已经记分并领取另一档后，再重发旧周请求也不能合并两个位图。
		sectView(t, player, map[string]any{"action": "merit_stipend", "request_id": "new-day", "expected_day": "2027-01-04"})
		editWendao(t, player, func(save *wendao.Save) {
			require.Equal(t, "2027-W01", save.Sect.WeeklyExamWeek)
			require.Zero(t, save.Sect.WeeklyExamMask)
			save.Sect.WeeklyExamProgress = [5]int{4, 2, 0, 0, 1}
		})
		newClaim := map[string]any{
			"type": "weekly_exam_claim", "tier": 0, "expected_week": "2027-W01", "request_id": "new",
		}
		player.ok(http.MethodPost, weeklyExamPath, newClaim)
		snapshot = wendaoSaveRow(t, player)
		again := player.ok(http.MethodPost, weeklyExamPath, req)
		assert.Equal(t, first["weekly_exam_receipt"], again["weekly_exam_receipt"])
		assert.Equal(t, uint8(1), saveOf(t, player).Sect.WeeklyExamMask)
		now = now.Add(24 * time.Hour)
		assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState), player.fails(http.MethodPost, weeklyExamPath, req))
		assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameSectUnavailable), player.fails(http.MethodPost, weeklyExamPath, newClaim))
		assert.Equal(t, snapshot, wendaoSaveRow(t, player))
		for _, response := range []map[string]any{first, replay, again} {
			assert.NotContains(t, response, "balance")
			assert.NotContains(t, response, "rift")
		}
		after = saveOf(t, player)
		assert.Equal(t, before.Rift, after.Rift)
		assert.Equal(t, before.RiftHistory, after.RiftHistory)
		assert.Equal(t, before.AbyssLoot, after.AbyssLoot)
		assert.Zero(t, player.balance())
		var logs int64
		require.NoError(t, env.db.Model(&model.GameCoinLog{}).Where("user_id = ?", player.user.Id).Count(&logs).Error)
		assert.Zero(t, logs)
	})
}

func TestSectWeeklyExamRequiresFoundedSectAndExplicitInputs(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		req := map[string]any{"action": "weekly_exam_claim", "tier": 0, "expected_week": "1999-W52", "request_id": "retry"}
		player.fails(http.MethodPost, weeklyExamPath, req)
		store := player.ok(http.MethodPost, weeklyExamPath, map[string]any{"action": "sync"})
		assert.NotContains(t, store["sect"], "weekly_exam")
		player.fails(http.MethodPost, weeklyExamPath, req)
		editSect(t, player, func(s *wendao.Sect) {
			s.WeeklyExamWeek, s.WeeklyExamProgress = "1999-W52", [5]int{4, 4, 4, 4, 4}
		})
		before := wendaoSaveRow(t, player)
		for _, field := range []string{"tier", "request_id", "expected_week"} {
			body := maps.Clone(req)
			delete(body, field)
			player.fails(http.MethodPost, weeklyExamPath, body)
			body[field] = nil
			player.fails(http.MethodPost, weeklyExamPath, body)
		}
		for _, change := range []map[string]any{
			{"tier": -1}, {"tier": 3}, {"tier": uint64(1) << 63}, {"tier": "0"}, {"tier": 0.5}, {"tier": false},
			{"request_id": "  "}, {"request_id": strings.Repeat("x", wendao.RequestIdMaxLen+1)},
			{"expected_week": ""}, {"expected_week": "  "}, {"expected_week": 1}, {"expected_week": "2000-W01"}, {"expected_week": "1999-W51"},
			{"type": "sync"}, {"type": "weekly_exam_claim", "action": "sync"},
		} {
			body := maps.Clone(req)
			maps.Copy(body, change)
			player.fails(http.MethodPost, weeklyExamPath, body)
		}
		assert.Equal(t, before, wendaoSaveRow(t, player))
		player.ok(http.MethodPost, weeklyExamPath, req)
	})
}

func TestSectWeeklyExamRollbackAndCapacityPreserveClaim(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		now := time.Now().Unix()
		req := map[string]any{"action": "weekly_exam_claim", "tier": 1, "expected_week": "1999-W52", "request_id": "retry"}
		for _, reason := range []string{"seen", "hero", "sect", "created", "week", "daily", "essence", "rep", "offline"} {
			editWendao(t, player, func(save *wendao.Save) {
				save.Seen = now
				s := wendao.NewSect(23, now)
				save.Sect = s
				s.WeeklyExamWeek, s.WeeklyExamProgress = "1999-W52", [5]int{4, 4, 4}
				var err error
				save.Hero, err = wendao.NewHero(dungeon.ClassWarrior, now)
				require.NoError(t, err)
				switch reason {
				case "seen":
					save.Seen++
				case "hero":
					save.Hero.Last++
				case "sect":
					s.Last++
				case "created":
					s.Created++
				case "week":
					s.WeeklyExamWeek = "2000-W01"
				case "daily":
					s.Daily.Day = "2000-01-02"
				case "essence":
					save.Hero.Essence = math.MaxInt - 4
				case "rep":
					s.Res.Rep = math.MaxInt
				case "offline":
					s.Last = now - 3600
					s.Res.Stone = math.MaxInt - 200
				}
			})
			before := wendaoSaveRow(t, player)
			preview := player.ok(http.MethodGet, "/api/game/wendao/sect/outpost", nil)
			view := preview["sect"].(map[string]any)["weekly_exam"].(map[string]any)
			tier := view["tiers"].([]any)[1].(map[string]any)
			assert.Equal(t, false, tier["claimable"], reason)
			if reason == "essence" || reason == "rep" || reason == "offline" {
				assert.Equal(t, true, tier["full"], reason)
			} else {
				assert.Equal(t, true, view["clock_stale"], reason)
			}
			// 商店、仙盟等接口只持有宗门快照，同样不能展示无法入账的奖励。
			if reason != "offline" {
				sect, err := wendao.ParseSect(before.Data)
				require.NoError(t, err)
				projected := sect.ViewForUser(player.user.Id, now).WeeklyExam
				assert.False(t, projected.Tiers[1].Claimable, reason)
				assert.Equal(t, reason == "essence" || reason == "rep", projected.Tiers[1].Full, reason)
			}
			player.fails(http.MethodPost, weeklyExamPath, req)
			assert.Equal(t, before, wendaoSaveRow(t, player), reason)
			assert.Nil(t, saveOf(t, player).Receipt("retry"))
		}
		editWendao(t, player, func(save *wendao.Save) {
			save.Sect.Last = now
			save.Hero.Essence = math.MaxInt - 5
		})
		player.ok(http.MethodPost, weeklyExamPath, req)
		save := saveOf(t, player)
		assert.Equal(t, math.MaxInt, save.Sect.Res.Stone)
		assert.Equal(t, math.MaxInt, save.Hero.Essence)
		assert.Equal(t, uint8(2), save.Sect.WeeklyExamMask)
		assert.NotNil(t, save.Receipt("retry"))
	})
}
