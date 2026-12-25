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
	"github.com/QuantumNous/new-api/pkg/doufa"
	"github.com/QuantumNous/new-api/pkg/dungeon"
	"github.com/QuantumNous/new-api/pkg/wendao"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const talismanPath = "/api/game/wendao/talisman-seal"
const settleSealPath = talismanPath + "/settle"

func sealPlayer(t *testing.T) (*gamePlayer, time.Time) {
	t.Helper()
	require.NoError(t, i18n.Init())
	p := newGameTestEnv(t, sectSettings()).player(0, gameTestIpA)
	at := time.Date(2024, 1, 2, 7, 59, 59, 0, time.FixedZone("UTC+8", 8*3600))
	old := wendaoNow
	wendaoNow = func() time.Time { return at }
	t.Cleanup(func() { wendaoNow = old })
	p.ok(http.MethodPost, heroActionPath, map[string]any{"action": "create", "class": dungeon.ClassWarrior})
	return p, at
}

func sealSubmission(id string) map[string]any {
	return map[string]any{"request_id": id, "expected_day": "2024-01-01", "moves": []int{0}}
}

func TestWendaoTalismanSealReadSettleAndReplay(t *testing.T) {
	p, at := sealPlayer(t)
	editWendao(t, p, func(s *wendao.Save) {
		s.Rift.Crystals, s.Rift.Earned, s.Rift.Runs = 13, 20, 1
		s.AbyssLoot = wendao.LootDay{Day: "2024-01-01", Runs: 2}
		s.RiftHistory = []wendao.RiftRecord{{At: at.Unix() - 20, Class: dungeon.ClassWarrior, Floor: 1, Cleared: 4, Crystals: 20}}
	})
	before := saveOf(t, p)
	rec := p.send(http.MethodGet, talismanPath, nil)
	require.Equal(t, "no-store", rec.Header().Get("Cache-Control"))
	var opening struct {
		Success bool           `json:"success"`
		Data    map[string]any `json:"data"`
	}
	require.NoError(t, common.Unmarshal(rec.Body.Bytes(), &opening))
	require.True(t, opening.Success)
	open := opening.Data
	for _, key := range []string{"solution", "reference_moves", "proof", "receipt", "request_id"} {
		assert.NotContains(t, rec.Body.String(), key)
	}
	assert.ElementsMatch(t, []string{"day", "initial_mask", "par", "done", "solves", "milestones"}, slices.Collect(maps.Keys(open)))
	assert.Equal(t, "2024-01-01", open["day"])
	assert.Equal(t, false, open["done"])
	assert.Contains(t, []float64{3, 4}, open["par"])
	assert.Equal(t, before, saveOf(t, p))
	body := sealSubmission("seal")
	out := p.ok(http.MethodPost, settleSealPath, body)
	done := out["talisman_seal_result"].(map[string]any)
	assert.Equal(t, true, done["done"])
	assert.Equal(t, "plain", done["grade"])
	assert.Equal(t, open["initial_mask"], done["initial_mask"])
	assert.Len(t, done["reference_moves"], int(open["par"].(float64)))
	assert.Equal(t, map[string]any{"stone": float64(20), "herb": float64(10), "essence": float64(2)}, done["reward"])
	assert.Equal(t, done, p.ok(http.MethodGet, talismanPath, nil))
	raw, err := common.Marshal(out)
	require.NoError(t, err)
	for _, key := range []string{`"request_id"`, `"proof"`, `"seed"`, `"solution"`, `"talisman_seal_archive"`, `"receipts"`} {
		assert.NotContains(t, string(raw), key)
	}
	after := saveOf(t, p)
	assert.Equal(t, before.Sect.Res.Stone+20, after.Sect.Res.Stone)
	assert.Equal(t, before.Sect.Res.Herb+10, after.Sect.Res.Herb)
	assert.Equal(t, before.Hero.Essence+2, after.Hero.Essence)
	assert.Equal(t, before.Rift, after.Rift)
	assert.Equal(t, before.RiftHistory, after.RiftHistory)
	assert.Equal(t, before.AbyssLoot, after.AbyssLoot)
	retry := p.ok(http.MethodPost, settleSealPath, body)
	assert.Equal(t, true, retry["replayed"])
	assert.Equal(t, done, retry["talisman_seal_result"])
	assert.Equal(t, out["events"], retry["events"])
	conflict := sealSubmission("seal")
	conflict["moves"] = []int{1}
	reused := i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoRequestReused)
	assert.Equal(t, reused, p.fails(http.MethodPost, settleSealPath, conflict))
	assert.Equal(t, reused, p.fails(http.MethodPost, heroActionPath, map[string]any{"request_id": "seal", "action": "sync"}))
	stale := i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState)
	assert.Equal(t, stale, p.fails(http.MethodPost, settleSealPath, sealSubmission("other")))
	crossMidnightOnSaveLock(t, p.env, at)
	assert.Equal(t, stale, p.fails(http.MethodPost, settleSealPath, sealSubmission("late")))
	fresh := p.ok(http.MethodGet, talismanPath, nil)
	assert.Equal(t, "2024-01-02", fresh["day"])
	assert.NotContains(t, fresh, "reference_moves")
	assert.NotContains(t, fresh, "solution")
	previous := p.ok(http.MethodPost, settleSealPath, body)
	assert.Equal(t, done, previous["talisman_seal_result"])
	assert.Equal(t, fresh, previous["talisman_seal"])
	assert.Equal(t, after, saveOf(t, p))
	next := sealSubmission("next")
	next["expected_day"] = fresh["day"]
	newResult := p.ok(http.MethodPost, settleSealPath, next)
	retry = p.ok(http.MethodPost, settleSealPath, body)
	assert.Equal(t, newResult["talisman_seal_result"], retry["talisman_seal"])
	assert.Equal(t, done, retry["talisman_seal_result"])
	assert.Equal(t, out["events"], retry["events"])
	assert.Zero(t, p.balance())
	var logs int64
	require.NoError(t, p.env.db.Model(&model.GameCoinLog{}).Where("user_id = ?", p.user.Id).Count(&logs).Error)
	assert.Zero(t, logs)
}

func TestWendaoTalismanSealStrictBeforeReplay(t *testing.T) {
	p, _ := sealPlayer(t)
	body := sealSubmission("same")
	p.ok(http.MethodPost, settleSealPath, body)
	before, err := model.GetGameSave(p.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	invalid := i18n.Translate(i18n.LangEn, i18n.MsgInvalidParams)
	for field, values := range map[string][]any{
		"moves":        {nil, 0, "0", []int{}, []int{-1}, []int{9}, make([]int, 10), []any{nil}, []any{"0"}, []any{false}, []any{[]int{0}}},
		"expected_day": {nil, "", "2024-1-1", "2024-02-31", false},
		"request_id":   {nil, "", " same", "a b", "a\n", "a\x00", strings.Repeat("x", 65)},
		"done":         {true}, "grade": {"supreme"}, "solution": {[]int{0}}, "reference_moves": {nil}, "initial_mask": {511}, "par": {3}, "Moves": {[]int{0}},
	} {
		for _, value := range values {
			bad := maps.Clone(body)
			bad[field] = value
			assert.Equal(t, invalid, p.fails(http.MethodPost, settleSealPath, bad), "%s=%v", field, value)
		}
	}
	for key := range body {
		bad := maps.Clone(body)
		delete(bad, key)
		assert.Equal(t, invalid, p.fails(http.MethodPost, settleSealPath, bad))
	}
	const base = `{"request_id":"same","expected_day":"2024-01-01",`
	const valid = base + `"moves":[0]}`
	for _, raw := range []string{
		"", "null", "[]", valid + "null", valid + " {}", valid + "x", valid + "\x00", valid + strings.Repeat(" ", gameRequestMaxBytes),
		base + `"moves":[0.0]}`, base + `"moves":[0e0]}`, base + `"moves":[-0]}`, base + `"moves":[18446744073709551616]}`,
		base + `"moves":[0,1.2]}`, base + `"moves":[0,null]}`, base + `"moves":[0,-0]}`, base + `"moves":[0,9]}`,
		base + `"moves":[0],"expected_\u0064ay":"2024-01-01"}`, base + `"moves":[0],"request_\u0069d":"same"}`,
		base + `"moves":[0],"moves":[0]}`, base + `"mo\u0076es":[0],"moves":[0]}`,
		base + `"request_id":"same","moves":[0]}`, base + `"expected_day":null,"moves":[0]}`,
		base + `"moves":[0],"\u004doves":[0]}`, strings.Replace(valid, "same", "\xff", 1),
	} {
		req := httptest.NewRequest(http.MethodPost, settleSealPath, strings.NewReader(raw))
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

func TestWendaoTalismanSealFullAndCorruption(t *testing.T) {
	p, _ := sealPlayer(t)
	editWendao(t, p, func(s *wendao.Save) {
		s.Sect.Res.Stone, s.Sect.Res.Herb, s.Hero.Essence = math.MaxInt, math.MaxInt, math.MaxInt
	})
	body := sealSubmission("retry")
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameShopItemLimit), p.fails(http.MethodPost, settleSealPath, body))
	s := saveOf(t, p)
	assert.Nil(t, s.Receipt("retry"))
	assert.Nil(t, s.TalismanSeal)
	editWendao(t, p, func(s *wendao.Save) { s.Sect.Res.Stone-- })
	data := p.ok(http.MethodPost, settleSealPath, body)
	done := data["talisman_seal_result"].(map[string]any)
	assert.Equal(t, map[string]any{"stone": float64(1), "herb": float64(0), "essence": float64(0), "capped": true}, done["reward"])
	assert.Equal(t, done, p.ok(http.MethodPost, settleSealPath, body)["talisman_seal_result"])
	editWendao(t, p, func(s *wendao.Save) { s.Receipt("retry").TalismanSealEvents[0].S = "hidden" })
	stale := i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState)
	assert.Equal(t, stale, p.fails(http.MethodGet, talismanPath, nil))
	assert.Equal(t, stale, p.fails(http.MethodPost, settleSealPath, body))
}

func TestWendaoTalismanSealConcurrentWAL(t *testing.T) {
	for _, mode := range []string{"same", "distinct"} {
		t.Run(mode, func(t *testing.T) {
			p, _ := sealPlayer(t)
			db, err := p.env.db.DB()
			require.NoError(t, err)
			var journal string
			require.NoError(t, db.QueryRow("PRAGMA journal_mode = WAL").Scan(&journal))
			require.Equal(t, "wal", journal)
			before := saveOf(t, p)
			bodies := make([]map[string]any, 8)
			for i := range bodies {
				id := "same"
				if mode == "distinct" {
					id = strconv.Itoa(i)
				}
				bodies[i] = sealSubmission(id)
			}
			replies := concurrentWendaoRequests(t, p, settleSealPath, 8, bodies...)
			accepted, replays := 0, 0
			var first map[string]any
			for _, reply := range replies {
				if reply["success"] != true {
					require.Equal(t, "distinct", mode)
					assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState), reply["message"])
					continue
				}
				data := reply["data"].(map[string]any)
				require.NotEmpty(t, data["talisman_seal_result"])
				if first == nil {
					first = data
				}
				assert.Equal(t, first["talisman_seal_result"], data["talisman_seal_result"])
				assert.Equal(t, first["events"], data["events"])
				if data["replayed"] == true {
					replays++
				} else {
					accepted++
				}
			}
			assert.Equal(t, 1, accepted)
			if mode == "same" {
				assert.Equal(t, 7, replays)
			} else {
				assert.Zero(t, replays)
			}
			after := saveOf(t, p)
			assert.Len(t, after.Receipts, 1)
			assert.Equal(t, before.Sect.Res.Stone+20, after.Sect.Res.Stone)
			assert.Equal(t, before.Sect.Res.Herb+10, after.Sect.Res.Herb)
			assert.Equal(t, before.Hero.Essence+2, after.Hero.Essence)
			assert.Zero(t, p.balance())
		})
	}
}

func TestWendaoTalismanSealConcurrentDayChange(t *testing.T) {
	p, at := sealPlayer(t)
	db, err := p.env.db.DB()
	require.NoError(t, err)
	var journal string
	require.NoError(t, db.QueryRow("PRAGMA journal_mode = WAL").Scan(&journal))
	require.Equal(t, "wal", journal)
	old := sealSubmission("previous")
	previous := p.ok(http.MethodPost, settleSealPath, old)
	before := saveOf(t, p)
	wendaoNow = func() time.Time { return at.Add(time.Second) }
	today := sealSubmission("today")
	today["expected_day"], today["moves"] = "2024-01-02", []int{8}
	bodies := []map[string]any{old, today, old, today, old, today, old, today}
	replies := concurrentWendaoRequests(t, p, settleSealPath, 8, bodies...)
	done := p.ok(http.MethodGet, talismanPath, nil)
	require.Equal(t, "2024-01-02", done["day"])
	require.Equal(t, true, done["done"])
	writes := 0
	for i, reply := range replies {
		require.Equal(t, true, reply["success"], reply)
		data := reply["data"].(map[string]any)
		if i%2 == 0 {
			assert.Equal(t, true, data["replayed"])
			assert.Equal(t, previous["talisman_seal_result"], data["talisman_seal_result"])
			assert.Equal(t, previous["events"], data["events"])
			current := data["talisman_seal"].(map[string]any)
			assert.Equal(t, done["day"], current["day"])
			if current["done"] == true {
				assert.Equal(t, done, current)
			} else {
				assert.NotContains(t, current, "reference_moves")
				assert.NotContains(t, current, "solution")
			}
			continue
		}
		if data["replayed"] != true {
			writes++
		}
		assert.Equal(t, done, data["talisman_seal_result"])
	}
	assert.Equal(t, 1, writes)
	after := saveOf(t, p)
	assert.Equal(t, before.Receipt("previous"), after.Receipt("previous"))
	assert.Equal(t, before.Sect.Res.Stone+20, after.Sect.Res.Stone)
	assert.Equal(t, before.Sect.Res.Herb+10, after.Sect.Res.Herb)
	assert.Equal(t, before.Hero.Essence+2, after.Hero.Essence)
	assert.Zero(t, p.balance())
}

func TestWendaoTalismanSealRiftIsolation(t *testing.T) {
	p, _ := sealPlayer(t)
	started := p.ok(http.MethodPost, riftBase+"/start", map[string]any{"class": "warrior", "tribulation": 1})["session"].(map[string]any)
	entered := riftAct(p, started, map[string]any{"action": "enter", "choice": 0})
	before := riftRun(t, p.user.Id)
	require.NotNil(t, before.Room)
	p.ok(http.MethodPost, settleSealPath, sealSubmission("during-rift"))
	after := riftRun(t, p.user.Id)
	assert.Equal(t, before, after)
	assert.Equal(t, doufa.Mods{}, after.Room.Setup.Mods)
	assert.Nil(t, after.Room.Setup.Beast)
	entered["version"] = editRift(t, p.user.Id, func(run *doufa.Run) {
		run.Step, run.Cleared = 2, 2
	})
	saved := saveOf(t, p)
	finished := riftAct(p, entered, map[string]any{"action": "abandon"})
	assert.EqualValues(t, 4, finished["crystals"])
	assert.EqualValues(t, 0, finished["result"].(map[string]any)["reward"])
	final := saveOf(t, p)
	assert.Equal(t, saved.Rift.Crystals+4, final.Rift.Crystals)
	assert.Equal(t, saved.Sect.Res.Stone+28, final.Sect.Res.Stone)
	assert.Equal(t, saved.Sect.Res.Herb+12, final.Sect.Res.Herb)
	assert.Equal(t, saved.Sect.Res.Ore+7, final.Sect.Res.Ore)
	assert.Equal(t, saved.TalismanSeal, final.TalismanSeal)
	assert.Zero(t, p.balance())
}
