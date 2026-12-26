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
	"github.com/QuantumNous/new-api/pkg/wendao"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const flowPath = "/api/game/wendao/meridian-flow"
const settleFlowPath = flowPath + "/settle"

// 顺时针、逆时针各沿外环走一遍，任一指定起点都能给出两条合法而不同的提交。
func flowSubmission(v map[string]any, id string, reverse bool) map[string]any {
	ring := []int{4, 1, 5, 3, 7, 0, 6, 2}
	if reverse {
		slices.Reverse(ring)
	}
	i := slices.Index(ring, int(v["start"].(float64)))
	return map[string]any{"request_id": id, "expected_day": v["day"], "path": append(ring[i:], ring[:i]...)}
}

func TestWendaoMeridianFlowReadSettleAndReplay(t *testing.T) {
	p, at := sealPlayer(t)
	editWendao(t, p, func(s *wendao.Save) {
		s.Rift.Crystals, s.Rift.Earned, s.Rift.Runs = 13, 20, 1
		s.AbyssLoot = wendao.LootDay{Day: "2024-01-01", Runs: 2}
		s.RiftHistory = []wendao.RiftRecord{{At: at.Unix() - 20, Class: "warrior", Floor: 1, Cleared: 4, Crystals: 20}}
	})
	before := saveOf(t, p)
	rec := p.send(http.MethodGet, flowPath, nil)
	require.Equal(t, "no-store", rec.Header().Get("Cache-Control"))
	var opening struct {
		Success bool           `json:"success"`
		Data    map[string]any `json:"data"`
	}
	require.NoError(t, common.Unmarshal(rec.Body.Bytes(), &opening))
	require.True(t, opening.Success)
	open := opening.Data
	assert.ElementsMatch(t, []string{"day", "start", "weights", "resonance", "bonus", "best_score", "good_score", "done", "solves", "milestones"}, slices.Collect(maps.Keys(open)))
	assert.Equal(t, "2024-01-01", open["day"])
	assert.Len(t, open["weights"], 14)
	assert.Len(t, open["resonance"], 2)
	assert.Equal(t, false, open["done"])
	assert.Equal(t, before, saveOf(t, p))
	body := flowSubmission(open, "flow", false)
	out := p.ok(http.MethodPost, settleFlowPath, body)
	done := out["meridian_flow_result"].(map[string]any)
	assert.Equal(t, true, done["done"])
	assert.Len(t, done["reference_path"], 8)
	require.Contains(t, done, "min_score")
	assert.Less(t, done["min_score"], done["good_score"])
	assert.LessOrEqual(t, done["min_score"], done["score"])
	assert.LessOrEqual(t, done["score"], done["best_score"])
	assert.Equal(t, done, p.ok(http.MethodGet, flowPath, nil))
	raw, err := common.Marshal(out)
	require.NoError(t, err)
	for _, key := range []string{`"proof"`, `"request_id"`, `"meridian_flow_archive"`, `"receipts"`, `"seed"`} {
		assert.NotContains(t, string(raw), key)
	}
	after := saveOf(t, p)
	require.NotNil(t, after.MeridianFlow)
	reward := after.MeridianFlow.Reward
	assert.Equal(t, before.Sect.Res.Stone+reward.Stone, after.Sect.Res.Stone)
	assert.Equal(t, before.Sect.Res.Ore+reward.Ore, after.Sect.Res.Ore)
	assert.Equal(t, before.Rift, after.Rift)
	assert.Equal(t, before.RiftHistory, after.RiftHistory)
	assert.Equal(t, before.AbyssLoot, after.AbyssLoot)
	retry := p.ok(http.MethodPost, settleFlowPath, body)
	assert.Equal(t, true, retry["replayed"])
	assert.Equal(t, done, retry["meridian_flow_result"])
	assert.Equal(t, out["events"], retry["events"])
	reused := i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoRequestReused)
	assert.Equal(t, reused, p.fails(http.MethodPost, settleFlowPath, flowSubmission(open, "flow", true)))
	assert.Equal(t, reused, p.fails(http.MethodPost, heroActionPath, map[string]any{"request_id": "flow", "action": "sync"}))
	crossMidnightOnSaveLock(t, p.env, at)
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState), p.fails(http.MethodPost, settleFlowPath, flowSubmission(open, "late", false)))
	fresh := p.ok(http.MethodGet, flowPath, nil)
	assert.Equal(t, "2024-01-02", fresh["day"])
	assert.NotContains(t, fresh, "reference_path")
	assert.NotContains(t, fresh, "min_score")
	retry = p.ok(http.MethodPost, settleFlowPath, body)
	assert.Equal(t, done, retry["meridian_flow_result"])
	assert.Equal(t, fresh, retry["meridian_flow"])
	assert.Equal(t, after, saveOf(t, p))
	assert.Zero(t, p.balance())
	var logs int64
	require.NoError(t, p.env.db.Model(&model.GameCoinLog{}).Where("user_id = ?", p.user.Id).Count(&logs).Error)
	assert.Zero(t, logs)
}

func TestWendaoMeridianFlowDayAtSaveLock(t *testing.T) {
	p, at := sealPlayer(t)
	open := p.ok(http.MethodGet, flowPath, nil)
	before := saveOf(t, p)
	crossMidnightOnSaveLock(t, p.env, at)
	late := flowSubmission(open, "midnight", false)
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState), p.fails(http.MethodPost, settleFlowPath, late))
	assert.Equal(t, before, saveOf(t, p))
	fresh := p.ok(http.MethodGet, flowPath, nil)
	require.Equal(t, "2024-01-02", fresh["day"])
	assert.Equal(t, false, fresh["done"])
	assert.NotContains(t, fresh, "reference_path")
	assert.NotContains(t, fresh, "min_score")
	p.ok(http.MethodPost, settleFlowPath, flowSubmission(fresh, "midnight", false))
}

func TestWendaoMeridianFlowStrictJSON(t *testing.T) {
	p, _ := sealPlayer(t)
	open := p.ok(http.MethodGet, flowPath, nil)
	body := flowSubmission(open, "same", false)
	invalid := i18n.Translate(i18n.LangEn, i18n.MsgInvalidParams)
	wrong := maps.Clone(body)
	wrong["path"] = []int{0, 6, 2, 4, 1, 5, 3, 7}
	assert.Equal(t, invalid, p.fails(http.MethodPost, settleFlowPath, wrong))
	assert.Nil(t, saveOf(t, p).Receipt("same"))
	p.ok(http.MethodPost, settleFlowPath, body)
	before, err := model.GetGameSave(p.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	for field, values := range map[string][]any{
		"path":           {nil, false, "01234567", []int{}, []int{1, 2, 3, 4, 5, 6, 7}, []int{0, 1, 2, 3, 4, 5, 6, 7, 0}, []int{4, 1, 5, 3, 7, 0, 6, 6}, []int{4, 1, 5, 3, 7, 0, 2, 8}, []int{4, 5, 1, 3, 2, 6, 0, 7}},
		"expected_day":   {nil, "", "2024-1-1", "2024-02-31", false},
		"request_id":     {nil, "", " a", "a b", "a\x00", strings.Repeat("x", 65)},
		"reference_path": {nil}, "grade": {"supreme"}, "score": {42}, "Path": {body["path"]}, "reward": {true},
	} {
		for _, value := range values {
			bad := maps.Clone(body)
			bad[field] = value
			assert.Equal(t, invalid, p.fails(http.MethodPost, settleFlowPath, bad), "%s=%v", field, value)
		}
	}
	for key := range body {
		bad := maps.Clone(body)
		delete(bad, key)
		assert.Equal(t, invalid, p.fails(http.MethodPost, settleFlowPath, bad))
	}
	rawPath, err := common.Marshal(body["path"])
	require.NoError(t, err)
	prefix := `{"request_id":"same","expected_day":"2024-01-01","path":`
	valid := prefix + string(rawPath) + "}"
	badBodies := []string{"", "null", "[]", valid + "null", valid + " {}", valid + "x", valid + "\x00", valid + strings.Repeat(" ", gameRequestMaxBytes),
		strings.Replace(valid, "same", "\xff", 1),
		strings.TrimSuffix(valid, "}") + `,"request_\u0069d":"same"}`,
		strings.TrimSuffix(valid, "}") + `,"expected_day":"2024-01-01"}`,
		strings.TrimSuffix(valid, "}") + `,"p\u0061th":` + string(rawPath) + "}",
		strings.TrimSuffix(valid, "}") + `,"path":` + string(rawPath) + "}",
	}
	for _, token := range []string{"-0", "0.0", "0e0", "null", `"0"`, "false", "[0]", "-1", "18446744073709551616"} {
		badBodies = append(badBodies, prefix+strings.Replace(string(rawPath), "0", token, 1)+"}")
	}
	for _, raw := range badBodies {
		req := httptest.NewRequest(http.MethodPost, settleFlowPath, strings.NewReader(raw))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("New-Api-User", strconv.Itoa(p.user.Id))
		for _, cookie := range p.cookies {
			req.AddCookie(cookie)
		}
		rec := httptest.NewRecorder()
		p.env.router.ServeHTTP(rec, req)
		var reply map[string]any
		require.NoError(t, common.Unmarshal(rec.Body.Bytes(), &reply))
		assert.Equal(t, false, reply["success"])
		assert.Equal(t, invalid, reply["message"])
		assert.Empty(t, reply["data"])
	}
	after, err := model.GetGameSave(p.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	assert.Equal(t, before, after)
}

func TestWendaoMeridianFlowCapacityAndTampering(t *testing.T) {
	p, _ := sealPlayer(t)
	body := flowSubmission(p.ok(http.MethodGet, flowPath, nil), "retry", false)
	editWendao(t, p, func(s *wendao.Save) { s.Sect.Res.Ore = math.MaxInt - 17 })
	before := saveOf(t, p)
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameShopItemLimit), p.fails(http.MethodPost, settleFlowPath, body))
	after := saveOf(t, p)
	assert.Equal(t, before, after)
	assert.Nil(t, after.Receipt("retry"))
	editWendao(t, p, func(s *wendao.Save) { s.Sect.Res.Ore-- })
	p.ok(http.MethodPost, settleFlowPath, body)
	editWendao(t, p, func(s *wendao.Save) {
		s.Receipt("retry").MeridianFlowEvents[0].N++
	})
	stale := i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState)
	assert.Equal(t, stale, p.fails(http.MethodGet, flowPath, nil))
	assert.Equal(t, stale, p.fails(http.MethodPost, settleFlowPath, body))
}

func TestWendaoMeridianFlowConcurrentWAL(t *testing.T) {
	for _, mode := range []string{"same", "conflict", "distinct", "midnight"} {
		t.Run(mode, func(t *testing.T) {
			p, at := sealPlayer(t)
			db, err := p.env.db.DB()
			require.NoError(t, err)
			var journal string
			require.NoError(t, db.QueryRow("PRAGMA journal_mode = WAL").Scan(&journal))
			require.Equal(t, "wal", journal)
			open := p.ok(http.MethodGet, flowPath, nil)
			old := flowSubmission(open, "yesterday", false)
			var previous map[string]any
			if mode == "midnight" {
				previous = p.ok(http.MethodPost, settleFlowPath, old)
				wendaoNow = func() time.Time { return at.Add(time.Second) }
				open = p.ok(http.MethodGet, flowPath, nil)
				require.Equal(t, "2024-01-02", open["day"])
			}
			before := saveOf(t, p)
			var row model.GameSave
			require.NoError(t, p.env.db.Where("user_id = ? AND game = ?", p.user.Id, wendao.SaveKey).Take(&row).Error)
			version := row.Version
			bodies := make([]map[string]any, 8)
			for i := range bodies {
				id := "same"
				if mode == "distinct" {
					id = strconv.Itoa(i)
				}
				bodies[i] = flowSubmission(open, id, mode == "conflict" && i%2 == 1)
				if mode == "midnight" && i%2 == 0 {
					bodies[i] = old
				}
			}
			replies := concurrentWendaoRequests(t, p, settleFlowPath, 8, bodies...)
			done := p.ok(http.MethodGet, flowPath, nil)
			require.Equal(t, true, done["done"])
			writes, replays, failed := 0, 0, 0
			var events any
			for i, reply := range replies {
				if reply["success"] != true {
					failed++
					code := i18n.MsgGameWendaoStaleState
					if mode == "conflict" {
						code = i18n.MsgGameWendaoRequestReused
					}
					assert.Equal(t, i18n.Translate(i18n.LangEn, code), reply["message"])
					continue
				}
				data := reply["data"].(map[string]any)
				if data["replayed"] == true {
					replays++
				} else {
					writes++
				}
				if mode == "midnight" && i%2 == 0 {
					assert.Equal(t, true, data["replayed"])
					assert.Equal(t, previous["meridian_flow_result"], data["meridian_flow_result"])
					assert.Equal(t, previous["events"], data["events"])
					live := data["meridian_flow"].(map[string]any)
					assert.Equal(t, done["day"], live["day"])
					if live["done"] == true {
						assert.Equal(t, done, live)
					} else {
						assert.NotContains(t, live, "reference_path")
					}
					continue
				}
				assert.Equal(t, done, data["meridian_flow_result"])
				if events == nil {
					events = data["events"]
				}
				assert.Equal(t, events, data["events"])
			}
			expectFailures := map[string]int{"conflict": 4, "distinct": 7}[mode]
			assert.Equal(t, 1, writes)
			assert.Equal(t, expectFailures, failed)
			assert.Equal(t, 7-expectFailures, replays)
			after := saveOf(t, p)
			require.NoError(t, p.env.db.Take(&row).Error)
			assert.Equal(t, version+1, row.Version)
			assert.Len(t, after.Receipts, len(before.Receipts)+1)
			if mode == "midnight" {
				assert.Equal(t, before.Receipt("yesterday"), after.Receipt("yesterday"))
			}
			reward := after.MeridianFlow.Reward
			assert.Equal(t, before.Sect.Res.Stone+reward.Stone, after.Sect.Res.Stone)
			assert.Equal(t, before.Sect.Res.Ore+reward.Ore, after.Sect.Res.Ore)
			assert.Zero(t, p.balance())
		})
	}
}

func TestWendaoMeridianFlowFreshRequestAfterCapacityRejection(t *testing.T) {
	p, _ := sealPlayer(t)
	open := p.ok(http.MethodGet, flowPath, nil)
	editWendao(t, p, func(s *wendao.Save) { s.Sect.Res.Stone = math.MaxInt - 59 })
	before, err := model.GetGameSave(p.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	for _, reverse := range []bool{true, false} {
		msg := p.fails(http.MethodPost, settleFlowPath, flowSubmission(open, "rejected", reverse))
		assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameShopItemLimit), msg)
	}
	after, err := model.GetGameSave(p.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	assert.Equal(t, before, after)
	editWendao(t, p, func(s *wendao.Save) { s.Sect.Res.Stone-- })
	p.ok(http.MethodPost, settleFlowPath, flowSubmission(open, "fresh", false))
	s := saveOf(t, p)
	assert.Nil(t, s.Receipt("rejected"))
	require.NotNil(t, s.Receipt("fresh"))
	assert.Equal(t, math.MaxInt-60+s.MeridianFlow.Reward.Stone, s.Sect.Res.Stone)
}

func TestWendaoMeridianFlowMidnightAfterSettlement(t *testing.T) {
	p, at := sealPlayer(t)
	open := p.ok(http.MethodGet, flowPath, nil)
	// 锁内取时仍属昨日，返回响应前刚好切日。
	calls := 0
	wendaoNow = func() time.Time {
		calls++
		if calls == 1 {
			return at
		}
		return at.Add(time.Second)
	}
	out := p.ok(http.MethodPost, settleFlowPath, flowSubmission(open, "last-second", false))
	assert.NotContains(t, out, "replayed")
	done := out["meridian_flow_result"].(map[string]any)
	assert.Equal(t, open["day"], done["day"])
	assert.Len(t, done["reference_path"], 8)
	today := p.ok(http.MethodGet, flowPath, nil)
	assert.Equal(t, "2024-01-02", today["day"])
	assert.Equal(t, today, out["meridian_flow"])
	for _, key := range []string{"path", "score", "min_score", "grade", "reference_path", "seed", "reward"} {
		assert.NotContains(t, today, key)
	}
}
