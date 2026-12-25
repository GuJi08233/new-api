package controller

import (
	"maps"
	"math"
	"net/http"
	"net/http/httptest"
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

const temperPath = "/api/game/wendao/cave/forge/temper"

func newTemperPlayer(t *testing.T, at time.Time) *gamePlayer {
	t.Helper()
	require.NoError(t, i18n.Init())
	p := newGameTestEnv(t, sectSettings()).player(0, gameTestIpA)
	prev := wendaoNow
	wendaoNow = func() time.Time { return at }
	t.Cleanup(func() { wendaoNow = prev })
	p.ok(http.MethodPost, "/api/game/wendao/hero/action", map[string]any{"action": "create", "class": "warrior"})
	return p
}

func temperBody(action, id string) map[string]any {
	return map[string]any{"action": action, "request_id": id, "expected_day": "2024-01-01"}
}

func temperBoard(t *testing.T, data map[string]any) map[string]any {
	t.Helper()
	hero, ok := data["hero"].(map[string]any)
	require.True(t, ok)
	v, ok := hero["forge_temper"].(map[string]any)
	require.True(t, ok)
	for _, anyView := range []any{v, data["forge_temper_result"]} {
		if view, ok := anyView.(map[string]any); ok {
			for key := range view {
				switch key {
				case "day", "steps", "temperature", "impurity", "purity", "done", "hint", "solves", "milestones", "full":
				case "target", "grade", "reward":
					assert.Equal(t, true, view["done"])
					assert.Len(t, view["steps"], 3)
				default:
					t.Errorf("unexpected public furnace field %s", key)
				}
			}
		}
	}
	raw, err := common.Marshal(data)
	require.NoError(t, err)
	for _, key := range []string{"forge_temper_archive", "forge_temper_events", "request_ids", "receipts", `"seed":`} {
		assert.NotContains(t, string(raw), key)
	}
	return v
}

func TestWendaoForgeTemperStrictBeforeAdmit(t *testing.T) {
	p := newTemperPlayer(t, time.Date(2024, 1, 1, 12, 0, 0, 0, time.UTC))
	body := temperBody("gentle", "strict")
	p.ok(http.MethodPost, temperPath, body)
	before, err := model.GetGameSave(p.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	invalid := i18n.Translate(i18n.LangEn, i18n.MsgInvalidParams)
	for _, bad := range []any{nil, []any{body}, "gentle"} {
		assert.Equal(t, invalid, p.fails(http.MethodPost, temperPath, bad))
	}
	for field, values := range map[string][]any{
		"action":       {nil, "", " Gentle", "gentle ", "GENTLE", "forge_temper", 0, false, []string{"gentle"}},
		"expected_day": {nil, "", "2024-02-31", "2024-1-1", 20240101},
		"request_id":   {nil, 0, "", "\t", "a b", "x\x00", strings.Repeat("x", 65)},
	} {
		bad := maps.Clone(body)
		delete(bad, field)
		assert.Equal(t, invalid, p.fails(http.MethodPost, temperPath, bad))
		for _, value := range values {
			bad[field] = value
			assert.Equal(t, invalid, p.fails(http.MethodPost, temperPath, bad), "%s = %v", field, value)
		}
	}
	const base = `{"action":"gentle","request_id":"strict","expected_day":"2024-01-01"`
	for _, suffix := range []string{
		`,"action":"gentle"}`, `,"\u0061ction":"gentle"}`, `,"ACTION":"gentle"}`, `,"r\u0065quest_id":"strict"}`,
		`,"expected_day":null}`, `,"expected_\u0064ay":"2024-01-01"}`, `,"request_id":null}`, `,"action":null}`,
		`,"type":"gentle"}`, `,"target":60}`, `,"extra":null}`, `,"seed":1}`, `,"temperature":50}`,
		`} {}`, `}x`, `}null`, "}\xff", "}" + strings.Repeat(" ", gameRequestMaxBytes),
	} {
		req := httptest.NewRequest(http.MethodPost, temperPath, strings.NewReader(base+suffix))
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
	conflict := i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoRequestReused)
	assert.Equal(t, conflict, p.fails(http.MethodPost, temperPath, temperBody("quench", "strict")))
	body["expected_day"] = "2024-01-02"
	assert.Equal(t, conflict, p.fails(http.MethodPost, temperPath, body))
	assert.Equal(t, conflict, p.fails(http.MethodPost, "/api/game/wendao/hero/action", map[string]any{"action": "sync", "request_id": "strict"}))
	after, err := model.GetGameSave(p.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	assert.Equal(t, before, after)
}

func TestWendaoForgeTemperDamagedSaveNeverRevealsTarget(t *testing.T) {
	p := newTemperPlayer(t, time.Date(2024, 1, 1, 12, 0, 0, 0, time.UTC))
	body := temperBody("gentle", "first")
	p.ok(http.MethodPost, temperPath, body)
	raw, err := model.GetGameSave(p.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	const secret = "18446744073709551616"
	for _, tc := range []struct {
		field, replacement string
		overflow           bool
	}{
		{`"steps":["gentle"]`, `"steps":["gentle","gentle","gentle","gentle"]`, false},
		{`"steps":["gentle"]`, `"steps":["invalid"]`, false},
		{`"temperature":56`, `"temperature":-1`, false},
		{`"temperature":56,`, "", false},
		{`"done":false,`, "", false},
		{`"done":false`, `"done":null`, false},
		{`"done":false`, `"done":true,"target":68,"grade":"masterwork"`, false},
		{`"forge_temper":{`, `"forge_temper":{"seed":` + secret + ",", true},
		{`"forge_temper_events":[`, `"forge_temper_events":[{"k":"hero_forge_trial","n":` + secret + "},", true},
	} {
		corrupt := strings.Replace(raw, tc.field, tc.replacement, 1)
		require.NotEqual(t, raw, corrupt)
		require.NoError(t, p.env.db.Model(&model.GameSave{}).
			Where("user_id = ? AND game = ?", p.user.Id, wendao.SaveKey).Update("data", corrupt).Error)
		for _, path := range []string{"/api/game/wendao/hero", travelBase, travelBase + "?summary=1", temperPath} {
			method := http.MethodGet
			var payload any
			if path == temperPath {
				method, payload = http.MethodPost, body
			}
			reply := p.call(method, path, payload)
			if tc.overflow {
				assert.Equal(t, false, reply["success"])
				assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState), reply["message"])
				assert.Empty(t, reply["data"])
				continue
			}
			require.Equal(t, true, reply["success"])
			data := reply["data"].(map[string]any)
			assert.Nil(t, data["hero"].(map[string]any)["forge_temper"])
			assert.NotContains(t, data, "forge_temper_result")
			assert.Empty(t, data["events"])
		}
		assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState),
			p.fails(http.MethodPost, temperPath, temperBody("gentle", "second")))
		after, err := model.GetGameSave(p.user.Id, wendao.SaveKey)
		require.NoError(t, err)
		assert.Equal(t, corrupt, after)
	}
}

func TestWendaoForgeTemperViewsAndCrossDayReceipts(t *testing.T) {
	at := time.Date(2024, 1, 2, 7, 59, 59, 0, time.FixedZone("UTC+8", 8*3600))
	p := newTemperPlayer(t, at)
	first := temperBody("quench", "first")
	initial := temperBoard(t, p.ok(http.MethodGet, "/api/game/wendao/hero", nil))
	assert.Equal(t, []any{}, initial["steps"])
	assert.EqualValues(t, 50, initial["temperature"])
	step := p.ok(http.MethodPost, temperPath, first)
	assert.EqualValues(t, 36, temperBoard(t, step)["temperature"])
	assert.Equal(t, temperBoard(t, step), step["forge_temper_result"])
	p.ok(http.MethodPost, temperPath, temperBody("gentle", "second"))
	final := temperBody("fierce", "final")
	win := p.ok(http.MethodPost, temperPath, final)
	board := temperBoard(t, win)
	assert.Equal(t, true, board["done"])
	assert.Contains(t, board, "reward")
	assert.Contains(t, board, "target")
	assert.Contains(t, board, "grade")
	assert.Equal(t, board, win["forge_temper_result"])
	for _, path := range []string{"/api/game/wendao/hero", travelBase, travelBase + "?summary=1", travelBase + "?view=summary"} {
		assert.Equal(t, board, temperBoard(t, p.ok(http.MethodGet, path, nil)))
	}
	replay := p.ok(http.MethodPost, temperPath, first)
	assert.Equal(t, true, replay["replayed"])
	assert.Equal(t, step["forge_temper_result"], replay["forge_temper_result"])
	assert.Equal(t, step["events"], replay["events"])
	assert.Equal(t, board, temperBoard(t, replay))

	before, err := model.GetGameSave(p.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	crossMidnightOnSaveLock(t, p.env, at)
	stale := i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState)
	assert.Equal(t, stale, p.fails(http.MethodPost, temperPath, temperBody("gentle", "late")))
	replay = p.ok(http.MethodPost, temperPath, final)
	assert.Equal(t, true, replay["replayed"])
	assert.Equal(t, win["forge_temper_result"], replay["forge_temper_result"])
	assert.Equal(t, win["events"], replay["events"])
	today := temperBoard(t, replay)
	assert.Equal(t, "2024-01-02", today["day"])
	assert.Empty(t, today["steps"])
	after, err := model.GetGameSave(p.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	assert.Equal(t, before, after)

	next := temperBody("steady", "new")
	next["expected_day"] = today["day"]
	fresh := temperBoard(t, p.ok(http.MethodPost, temperPath, next))
	editWendao(t, p, func(s *wendao.Save) {
		for i := range wendao.ReceiptKeep {
			require.NoError(t, s.Admit("other-"+strconv.Itoa(i), "other", at.Unix()+1))
		}
		require.Nil(t, s.Receipt("final"))
	})
	replay = p.ok(http.MethodPost, temperPath, final)
	assert.Equal(t, win["forge_temper_result"], replay["forge_temper_result"])
	assert.Equal(t, fresh, temperBoard(t, replay))
	wendaoNow = func() time.Time { return at }
	replay = p.ok(http.MethodPost, temperPath, next)
	assert.NotContains(t, replay, "forge_temper_result")
	assert.NotContains(t, replay["hero"], "forge_temper")
	assert.Empty(t, replay["events"])
}

func TestWendaoForgeTemperFullAtEveryStep(t *testing.T) {
	p := newTemperPlayer(t, time.Date(2024, 1, 1, 12, 0, 0, 0, time.UTC))
	for step := range 3 {
		editWendao(t, p, func(s *wendao.Save) {
			s.Sect.Res = wendao.Cost{Stone: math.MaxInt, Ore: math.MaxInt}
			s.Hero.Essence = math.MaxInt
		})
		before, err := model.GetGameSave(p.user.Id, wendao.SaveKey)
		require.NoError(t, err)
		view := temperBoard(t, p.ok(http.MethodGet, travelBase+"?summary=1", nil))
		assert.Equal(t, true, view["full"])
		assert.Len(t, view["steps"], step)
		id := strconv.Itoa(step)
		for _, action := range []string{"gentle", "fierce", "quench", "steady"} {
			denied := p.call(http.MethodPost, temperPath, temperBody(action, id))
			assert.Equal(t, false, denied["success"])
			assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameShopItemLimit), denied["message"])
			assert.Empty(t, denied["data"])
		}
		after, err := model.GetGameSave(p.user.Id, wendao.SaveKey)
		require.NoError(t, err)
		assert.Equal(t, before, after)
		editWendao(t, p, func(s *wendao.Save) { s.Hero.Essence-- })
		body := temperBody("gentle", id)
		if step < 2 {
			p.ok(http.MethodPost, temperPath, body)
			continue
		}
		bodies := make([]map[string]any, 8)
		for i := range bodies {
			bodies[i] = body
		}
		replies := concurrentWendaoRequests(t, p, temperPath, len(bodies), bodies...)
		var committed int
		var result, events any
		for _, reply := range replies {
			require.Equal(t, true, reply["success"])
			data := reply["data"].(map[string]any)
			if data["replayed"] != true {
				committed++
			}
			board := temperBoard(t, data)
			assert.Equal(t, map[string]any{"gain": map[string]any{}, "essence": 1.0, "capped": true}, board["reward"])
			assert.Equal(t, board, data["forge_temper_result"])
			require.NotEmpty(t, data["events"])
			if result == nil {
				result, events = data["forge_temper_result"], data["events"]
			}
			assert.Equal(t, result, data["forge_temper_result"])
			assert.Equal(t, events, data["events"])
		}
		assert.Equal(t, 1, committed)
		saved := saveOf(t, p)
		assert.Len(t, saved.Receipts, 3)
		assert.Equal(t, math.MaxInt, saved.Hero.Essence)
	}
}

func TestWendaoForgeTemperConcurrentDistinctRequests(t *testing.T) {
	p := newTemperPlayer(t, time.Date(2024, 1, 1, 12, 0, 0, 0, time.UTC))
	editWendao(t, p, func(s *wendao.Save) {
		s.Rift.Crystals, s.Rift.Earned, s.Rift.Runs = 19, 25, 1
		s.AbyssLoot = wendao.LootDay{Day: "2024-01-01", Runs: 1}
	})
	before := saveOf(t, p)
	var bodies []map[string]any
	for i := range 8 {
		bodies = append(bodies, temperBody("gentle", strconv.Itoa(i)))
	}
	success, finals := 0, 0
	for _, reply := range concurrentWendaoRequests(t, p, temperPath, len(bodies), bodies...) {
		if reply["success"] != true {
			assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState), reply["message"])
			continue
		}
		success++
		data := reply["data"].(map[string]any)
		require.Contains(t, data, "forge_temper_result")
		if temperBoard(t, data)["done"] == true {
			finals++
		}
	}
	assert.Equal(t, 3, success)
	assert.Equal(t, 1, finals)
	s := saveOf(t, p)
	require.NotNil(t, s.Hero.ForgeTemper)
	require.Len(t, s.Hero.ForgeTemper.Steps, 3)
	require.Len(t, s.Receipts, 3)
	r := s.Hero.ForgeTemper.Reward
	require.NotNil(t, r)
	assert.Equal(t, before.Sect.Res.Stone+r.Gain.Stone, s.Sect.Res.Stone)
	assert.Equal(t, before.Sect.Res.Ore+r.Gain.Ore, s.Sect.Res.Ore)
	assert.Equal(t, before.Hero.Essence+r.Essence, s.Hero.Essence)
	assert.Equal(t, before.Hero.ForgePity, s.Hero.ForgePity)
	assert.Equal(t, before.Hero.ForgeTemperDay, s.Hero.ForgeTemperDay)
	assert.Equal(t, before.Rift, s.Rift)
	assert.Equal(t, before.RiftHistory, s.RiftHistory)
	assert.Equal(t, before.AbyssLoot, s.AbyssLoot)
	assert.Zero(t, p.balance())
	var logs int64
	require.NoError(t, p.env.db.Model(&model.GameCoinLog{}).Where("user_id = ?", p.user.Id).Count(&logs).Error)
	assert.Zero(t, logs)
}

func TestWendaoForgeTemperConcurrentFinalTechniqueConflict(t *testing.T) {
	p := newTemperPlayer(t, time.Date(2024, 1, 1, 12, 0, 0, 0, time.UTC))
	p.ok(http.MethodPost, temperPath, temperBody("gentle", "one"))
	p.ok(http.MethodPost, temperPath, temperBody("gentle", "two"))
	before := saveOf(t, p)
	// 两个页面都看到第三步，选了不同手法，网络重试仍使用相同的步骤编号。
	bodies := make([]map[string]any, 8)
	for i := range bodies {
		bodies[i] = temperBody([]string{"gentle", "quench"}[i%2], "three")
	}
	replies := concurrentWendaoRequests(t, p, temperPath, len(bodies), bodies...)
	saved := saveOf(t, p)
	s := saved.Hero.ForgeTemper
	require.True(t, s.Done)
	require.Len(t, s.Steps, 3)
	require.NotNil(t, s.Reward)
	assert.Equal(t, before.Sect.Res.Stone+s.Reward.Gain.Stone, saved.Sect.Res.Stone)
	assert.Equal(t, before.Sect.Res.Ore+s.Reward.Gain.Ore, saved.Sect.Res.Ore)
	assert.Equal(t, before.Hero.Essence+s.Reward.Essence, saved.Hero.Essence)
	assert.Len(t, saved.Receipts, 3)
	var committed, replayed, rejected int
	var result, events any
	for i, reply := range replies {
		if bodies[i]["action"] != s.Steps[2] {
			assert.Equal(t, false, reply["success"])
			assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoRequestReused), reply["message"])
			assert.Empty(t, reply["data"])
			rejected++
			continue
		}
		require.Equal(t, true, reply["success"])
		data := reply["data"].(map[string]any)
		if data["replayed"] == true {
			replayed++
		} else {
			committed++
		}
		if result == nil {
			result, events = data["forge_temper_result"], data["events"]
		}
		assert.Equal(t, temperBoard(t, data), data["forge_temper_result"])
		assert.Equal(t, result, data["forge_temper_result"])
		assert.Equal(t, events, data["events"])
	}
	assert.Equal(t, 1, committed)
	assert.Equal(t, 3, replayed)
	assert.Equal(t, 4, rejected)
}

func TestWendaoForgeTemperMidnightWhileWaitingForThirdStep(t *testing.T) {
	at := time.Date(2024, 1, 1, 23, 59, 59, 0, time.UTC)
	p := newTemperPlayer(t, at)
	p.ok(http.MethodPost, temperPath, temperBody("gentle", "one"))
	p.ok(http.MethodPost, temperPath, temperBody("steady", "two"))
	before, err := model.GetGameSave(p.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	crossMidnightOnSaveLock(t, p.env, at)
	third := temperBody("fierce", "three")
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState), p.fails(http.MethodPost, temperPath, third))
	after, err := model.GetGameSave(p.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	assert.Equal(t, before, after)
	third["expected_day"] = "2024-01-02"
	view := temperBoard(t, p.ok(http.MethodPost, temperPath, third))
	assert.Equal(t, []any{"fierce"}, view["steps"])
	assert.EqualValues(t, 68, view["temperature"])
	assert.Equal(t, false, view["done"])
	assert.NotContains(t, view, "reward")
}
