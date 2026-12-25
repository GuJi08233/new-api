package controller

import (
	"maps"
	"math"
	"net/http"
	"net/http/httptest"
	"slices"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/dungeon"
	"github.com/QuantumNous/new-api/pkg/wendao"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const (
	drillPath   = "/api/game/wendao/arena-drill"
	drillProbe  = drillPath + "/probe"
	drillSettle = drillPath + "/settle"
)

func newDrillPlayer(t *testing.T) *gamePlayer {
	t.Helper()
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	var mode string
	require.NoError(t, env.db.Raw("PRAGMA journal_mode = WAL").Scan(&mode).Error)
	require.Equal(t, "wal", mode)
	p := env.player(0, gameTestIpA)
	at := time.Date(2024, 1, 2, 7, 59, 59, 0, time.FixedZone("UTC+8", 8*3600))
	old := wendaoNow
	wendaoNow = func() time.Time { return at }
	t.Cleanup(func() { wendaoNow = old })
	p.ok(http.MethodPost, heroActionPath, map[string]any{"action": "create", "class": dungeon.ClassWarrior})
	editWendao(t, p, func(s *wendao.Save) {
		s.Rift.Crystals, s.Rift.Earned, s.Rift.Runs = 13, 20, 1
		s.AbyssLoot = wendao.LootDay{Day: "2024-01-01", Runs: 2}
		s.RiftHistory = []wendao.RiftRecord{{At: at.Unix() - 30, Class: dungeon.ClassWarrior, Floor: 1, Cleared: 4, Crystals: 20}}
	})
	return p
}

func drillBody(id string) map[string]any {
	return map[string]any{"request_id": id, "expected_day": "2024-01-01", "combo": []int{0, 1, 2}}
}

func assertDrillClue(t *testing.T, clue map[string]any) {
	t.Helper()
	require.ElementsMatch(t, []string{"combo", "exact", "misplaced"}, slices.Collect(maps.Keys(clue)))
	assert.Len(t, clue["combo"], 3)
	assert.Contains(t, []float64{2, 3}, clue["exact"].(float64)+clue["misplaced"].(float64))
}

func TestWendaoArenaDrillViewsAndRollover(t *testing.T) {
	p := newDrillPlayer(t)
	before := saveOf(t, p)
	initial := p.ok(http.MethodGet, drillPath, nil)
	assert.Equal(t, map[string]any{"day": "2024-01-01", "done": false, "probes": []any{}}, initial)
	assert.Equal(t, before, saveOf(t, p))
	first := drillBody("probe")
	clue := p.ok(http.MethodPost, drillProbe, first)
	assertDrillClue(t, clue)
	assert.Equal(t, []any{0.0, 1.0, 2.0}, clue["combo"])
	open := p.ok(http.MethodGet, drillPath, nil)
	initial["probes"] = []any{clue}
	assert.Equal(t, initial, open)
	conflict := i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoRequestReused)
	assert.Equal(t, conflict, p.fails(http.MethodPost, drillSettle, first))
	other := drillBody("probe")
	other["combo"] = []int{3, 2, 1}
	assert.Equal(t, conflict, p.fails(http.MethodPost, drillProbe, other))
	assert.Equal(t, conflict, p.fails(http.MethodPost, heroActionPath, map[string]any{"action": "sync", "request_id": "probe"}))
	second := drillBody("next")
	second["combo"] = []int{2, 1, 3}
	clue2 := p.ok(http.MethodPost, drillProbe, second)
	assertDrillClue(t, clue2)
	initial["probes"] = []any{clue, clue2}
	assert.Equal(t, initial, p.ok(http.MethodGet, drillPath, nil))
	third := drillBody("third")
	third["combo"] = []int{1, 2, 3}
	stale := i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState)
	assert.Equal(t, stale, p.fails(http.MethodPost, drillProbe, third))
	finish := drillBody("finish")
	done := p.ok(http.MethodPost, drillSettle, finish)
	require.Equal(t, true, done["done"])
	assert.Equal(t, initial["probes"], done["probes"])
	assert.Equal(t, clue, done["final"])
	require.Len(t, done["enemy"], 3)
	require.Len(t, done["counters"], 3)
	assert.Equal(t, done, p.ok(http.MethodGet, drillPath, nil))
	assert.Equal(t, clue, p.ok(http.MethodPost, drillProbe, first))
	assert.Equal(t, stale, p.fails(http.MethodPost, drillProbe, third))
	after := saveOf(t, p)
	crossMidnightOnSaveLock(t, p.env, wendaoNow())
	assert.Equal(t, stale, p.fails(http.MethodPost, drillSettle, drillBody("late")))
	assert.Equal(t, after, saveOf(t, p))
	next := drillBody("new-day")
	next["expected_day"] = "2024-01-02"
	p.ok(http.MethodPost, drillProbe, next)
	today := saveOf(t, p)
	replay := p.ok(http.MethodPost, drillSettle, finish)
	done["replayed"] = true
	assert.Equal(t, done, replay)
	assert.Equal(t, clue, p.ok(http.MethodPost, drillProbe, first))
	assert.Equal(t, today, saveOf(t, p))
	assert.False(t, p.ok(http.MethodGet, drillPath, nil)["done"].(bool))
}

func TestWendaoArenaDrillStrictJSONBeforeReplay(t *testing.T) {
	p := newDrillPlayer(t)
	p.ok(http.MethodPost, drillProbe, drillBody("same"))
	before, err := model.GetGameSave(p.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	invalid := i18n.Translate(i18n.LangEn, i18n.MsgInvalidParams)
	const prefix = `{"request_id":"same","expected_day":"2024-01-01","combo":`
	bodies := []string{"", "null", "[]", "false", `{}`, prefix + `[0,1,2]}{}`, prefix + `[0,1,2]}x`, prefix + `[0,1,2]}` + "\x00", prefix + `[0,1,2]}` + strings.Repeat(" ", gameRequestMaxBytes)}
	for _, combo := range []string{`null`, `[0,1]`, `[0,1,2,3]`, `[1,1,2]`, `{"a":1}`, `[true,1,2]`, `[null,1,2]`, `["0",1,2]`, `[-0,1,2]`, `[-1,1,2]`, `[1,2,4]`, `[0.0,1,2]`, `[0e0,1,2]`, `[18446744073709551616,1,2]`} {
		bodies = append(bodies, prefix+combo+"}")
	}
	for _, extra := range []string{`"action":"probe"`, `"seed":0`, `"Settle":true`, `"Combo":[0,1,2]`, `"combo":[0,1,2]`, `"c\u006fmbo":[0,1,2]`, `"expected_day":"2024-01-01"`, `"request_id":"same"`, `"request_id":null`} {
		bodies = append(bodies, prefix+"[0,1,2],"+extra+"}")
	}
	bodies = append(bodies,
		`{"request_id":null,"request_id":"same","expected_day":"2024-01-01","combo":[0,1,2]}`,
		`{"request_id":"same","expected_day":"2024-01-01","expected_\u0064ay":"2024-01-01","combo":[0,1,2]}`,
		`{"request_id":"same","expected_day":"2024-01-01","COMBO":[0,1,2]}`,
		prefix+`[1,2,-0]}`, prefix+`[2,0,2]}`, prefix+`[1,3,null]}`,
		prefix+`[0,1,2],"\u0072equest_id":"same"}`, prefix+`[0,1,2],"x":"`+"\xff"+`"}`,
	)
	for _, path := range []string{drillProbe, drillSettle} {
		for name, values := range map[string][]any{"request_id": {nil, "", " a", "a b", "a\x00", strings.Repeat("字", 22)}, "expected_day": {nil, "", "2024-02-31", "2024-1-1"}} {
			for _, value := range values {
				body := drillBody("same")
				body[name] = value
				assert.Equal(t, invalid, p.fails(http.MethodPost, path, body))
			}
		}
		for name := range drillBody("same") {
			body := drillBody("same")
			delete(body, name)
			assert.Equal(t, invalid, p.fails(http.MethodPost, path, body))
		}
		for _, body := range bodies {
			req := httptest.NewRequest(http.MethodPost, path, strings.NewReader(body))
			req.Header.Set("Content-Type", "application/json")
			req.Header.Set("New-Api-User", strconv.Itoa(p.user.Id))
			for _, cookie := range p.cookies {
				req.AddCookie(cookie)
			}
			rec := httptest.NewRecorder()
			p.env.router.ServeHTTP(rec, req)
			var reply map[string]any
			require.NoError(t, common.Unmarshal(rec.Body.Bytes(), &reply))
			require.Equal(t, false, reply["success"], "%.120s", body)
			assert.Equal(t, invalid, reply["message"])
			assert.Empty(t, reply["data"])
		}
	}
	after, err := model.GetGameSave(p.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	assert.Equal(t, before, after)
}

func TestWendaoArenaDrillConcurrentWAL(t *testing.T) {
	for _, distinct := range []bool{false, true} {
		t.Run(map[bool]string{false: "same", true: "distinct"}[distinct], func(t *testing.T) {
			p := newDrillPlayer(t)
			before := saveOf(t, p)
			combos := [][3]int{{0, 1, 2}, {0, 2, 1}, {1, 0, 2}, {1, 2, 0}, {2, 0, 1}, {2, 1, 0}, {3, 1, 2}, {1, 3, 2}}
			for _, path := range []string{drillProbe, drillSettle} {
				var bodies []map[string]any
				for i, combo := range combos {
					body := drillBody(path)
					if distinct {
						body["request_id"] = path + strconv.Itoa(i)
						body["combo"] = combo
					}
					bodies = append(bodies, body)
				}
				var original map[string]any
				successes, payouts := 0, 0
				for _, reply := range concurrentWendaoRequests(t, p, path, 8, bodies...) {
					if reply["success"] != true {
						require.True(t, distinct)
						assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState), reply["message"])
						continue
					}
					successes++
					data := reply["data"].(map[string]any)
					if path == drillProbe {
						assertDrillClue(t, data)
					} else {
						assert.Equal(t, true, data["done"])
						if data["replayed"] != true {
							payouts++
						}
						delete(data, "replayed")
					}
					if !distinct {
						if original == nil {
							original = data
						}
						assert.Equal(t, original, data)
					}
				}
				want := 8
				if distinct {
					want = 1
					if path == drillProbe {
						want = 2
					}
				}
				assert.Equal(t, want, successes)
				if path == drillProbe {
					current := saveOf(t, p)
					assert.Equal(t, before.Sect.Res, current.Sect.Res)
					assert.Equal(t, before.Hero.Essence, current.Hero.Essence)
					assert.Equal(t, before.Hero.Exp, current.Hero.Exp)
					open := p.ok(http.MethodGet, drillPath, nil)
					assert.ElementsMatch(t, []string{"day", "done", "probes"}, slices.Collect(maps.Keys(open)))
					assert.False(t, open["done"].(bool))
					n := 1
					if distinct {
						n = 2
					}
					assert.Len(t, open["probes"], n)
					for _, clue := range open["probes"].([]any) {
						assertDrillClue(t, clue.(map[string]any))
					}
				} else {
					assert.Equal(t, 1, payouts)
				}
			}
			after := saveOf(t, p)
			reward := after.ArenaDrill.Reward
			require.NotNil(t, reward)
			assert.Equal(t, before.Sect.Res.Stone+reward.Stone, after.Sect.Res.Stone)
			assert.Equal(t, before.Hero.Essence+reward.Essence, after.Hero.Essence)
			assert.Equal(t, before.Hero.Exp+reward.Exp, after.Hero.Exp)
			assert.Equal(t, before.Rift, after.Rift)
			assert.Equal(t, before.RiftHistory, after.RiftHistory)
			assert.Equal(t, before.AbyssLoot, after.AbyssLoot)
			assert.Zero(t, p.balance())
			var logs int64
			require.NoError(t, p.env.db.Model(&model.GameCoinLog{}).Where("user_id = ?", p.user.Id).Count(&logs).Error)
			assert.Zero(t, logs)
		})
	}
}

func TestWendaoArenaDrillFullStock(t *testing.T) {
	p := newDrillPlayer(t)
	editWendao(t, p, func(s *wendao.Save) { s.Hero.Essence = math.MaxInt - 5 })
	before := saveOf(t, p)
	require.Equal(t, true, p.ok(http.MethodGet, drillPath, nil)["full"])
	for _, path := range []string{drillProbe, drillSettle} {
		for _, combo := range [][]int{{0, 1, 2}, {2, 1, 0}, {1, 3, 2}} {
			body := drillBody("blocked")
			body["combo"] = combo
			assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameShopItemLimit), p.fails(http.MethodPost, path, body))
		}
	}
	assert.Equal(t, before, saveOf(t, p))
}

func TestWendaoArenaDrillArchivedProbeAfterSettle(t *testing.T) {
	p := newDrillPlayer(t)
	req1, req2 := drillBody("req1"), drillBody("req2")
	clue := p.ok(http.MethodPost, drillProbe, req1)
	assertDrillClue(t, clue)
	done := p.ok(http.MethodPost, drillSettle, req2)
	require.True(t, done["done"].(bool))
	require.Contains(t, done, "enemy")
	require.Contains(t, done, "counters")
	editWendao(t, p, func(s *wendao.Save) {
		for i := range wendao.ReceiptKeep {
			require.NoError(t, s.Admit(strconv.Itoa(i), "other", wendaoNow().Unix()))
		}
		require.Nil(t, s.Receipt("req1"))
		require.Len(t, s.ArenaDrillArchive, 2)
	})
	before, err := model.GetGameSave(p.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	for _, reply := range concurrentWendaoRequests(t, p, drillProbe, 8, req1, req1, req1, req1, req1, req1, req1, req1) {
		require.Equal(t, true, reply["success"])
		assert.Equal(t, clue, reply["data"])
	}
	assert.Equal(t, done, p.ok(http.MethodGet, drillPath, nil))
	after, err := model.GetGameSave(p.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	assert.Equal(t, before, after)

	// 即使今日主档仍完整，归档损坏时 GET、试招重放、结算重放都不能给出答案。
	editWendao(t, p, func(s *wendao.Save) { s.ArenaDrillArchive[1].ArenaDrill.Reward = nil })
	broken, err := model.GetGameSave(p.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	for _, raw := range []string{broken, strings.Replace(before, `"arena_drill":{`, `"arena_drill":{"seed":18446744073709551616,`, 1)} {
		require.NotEqual(t, before, raw)
		require.NoError(t, p.env.db.Model(&model.GameSave{}).Where("user_id = ? AND game = ?", p.user.Id, wendao.SaveKey).Update("data", raw).Error)
		for _, reply := range []map[string]any{
			p.call(http.MethodGet, drillPath, nil),
			p.call(http.MethodPost, drillProbe, req1),
			p.call(http.MethodPost, drillSettle, req2),
		} {
			assert.Equal(t, false, reply["success"])
			assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState), reply["message"])
			assert.Empty(t, reply["data"])
		}
		after, err := model.GetGameSave(p.user.Id, wendao.SaveKey)
		require.NoError(t, err)
		assert.Equal(t, raw, after)
	}
}

func TestWendaoArenaDrillConflictingProbesWAL(t *testing.T) {
	for _, sameID := range []bool{false, true} {
		t.Run(map[bool]string{false: "same combo", true: "same id different combos"}[sameID], func(t *testing.T) {
			p := newDrillPlayer(t)
			message := i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState)
			bodies := make([]map[string]any, 8)
			for i := range bodies {
				bodies[i] = drillBody(strconv.Itoa(i))
				if sameID {
					bodies[i]["request_id"] = "same"
					bodies[i]["combo"] = []int{i % 4, (i + 1) % 4, (i + 2 + i/4) % 4}
					message = i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoRequestReused)
				}
			}
			var successes []any
			for _, reply := range concurrentWendaoRequests(t, p, drillProbe, 8, bodies...) {
				if reply["success"] == true {
					assertDrillClue(t, reply["data"].(map[string]any))
					successes = append(successes, reply["data"])
				} else {
					assert.Equal(t, message, reply["message"])
					assert.Empty(t, reply["data"])
				}
			}
			require.Len(t, successes, 1)
			assert.Equal(t, successes, p.ok(http.MethodGet, drillPath, nil)["probes"])
		})
	}
}

func TestWendaoArenaDrillFutureDays(t *testing.T) {
	p := newDrillPlayer(t)
	stale := i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState)
	for _, futureSave := range []bool{false, true} {
		body := drillBody("future")
		if futureSave {
			editWendao(t, p, func(s *wendao.Save) { s.Hero.Day = "2024-01-03" })
			assert.Equal(t, stale, p.fails(http.MethodGet, drillPath, nil))
		} else {
			body["expected_day"] = "2024-01-02" // 服务器本地已是次日，但 UTC 尚未换阵。
		}
		before := saveOf(t, p)
		for _, path := range []string{drillProbe, drillSettle} {
			assert.Equal(t, stale, p.fails(http.MethodPost, path, body))
		}
		assert.Equal(t, before, saveOf(t, p))
	}
}
