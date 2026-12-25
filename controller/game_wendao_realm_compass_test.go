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

const compassPath = "/api/game/wendao/hero/action"

type compassFixture struct {
	*gamePlayer
	day      string
	treasure wendao.RealmCompassCell
	veins    [2]wendao.RealmCompassCell
	empty    []wendao.RealmCompassCell
}

func (f compassFixture) probe(id string, cell wendao.RealmCompassCell) map[string]any {
	return map[string]any{"action": "realm_compass", "expected_day": f.day, "request_id": id, "row": cell.Row, "col": cell.Col}
}

// 在独立副本上走到终局，从公开结算取得测试所需的格子。
func newCompassPlayer(t *testing.T, at time.Time) compassFixture {
	t.Helper()
	require.NoError(t, i18n.Init())
	p := newGameTestEnv(t, sectSettings()).player(0, gameTestIpA)
	prev := wendaoNow
	wendaoNow = func() time.Time { return at }
	t.Cleanup(func() { wendaoNow = prev })
	day := at.UTC().Format(time.DateOnly)
	created := p.ok(http.MethodPost, compassPath, map[string]any{"action": "create", "class": dungeon.ClassWarrior})
	view := compassBoard(t, created)
	assert.Equal(t, day, view["day"])
	assert.Equal(t, []any{}, view["attempts"])
	s := saveOf(t, p)
	for col := range 4 {
		row := 0
		_, err := s.HeroApply(wendao.HeroAction{Type: "realm_compass", UserID: p.user.Id, ExpectedDay: day, RequestId: strconv.Itoa(col), Row: &row, Col: &col}, at.Unix(), model.GameCenterDay(at), 0)
		require.NoError(t, err)
		if s.Hero.RealmCompassDone {
			break
		}
	}
	end := s.RealmCompassView(p.user.Id, at.Unix())
	require.NotNil(t, end.Treasure)
	require.NotNil(t, end.Veins)
	f := compassFixture{gamePlayer: p, day: day, treasure: *end.Treasure, veins: *end.Veins}
	for i := range 16 {
		cell := wendao.RealmCompassCell{Row: i / 4, Col: i % 4}
		if cell != f.treasure && !slices.Contains(f.veins[:], cell) {
			f.empty = append(f.empty, cell)
		}
	}
	return f
}

func compassBoard(t *testing.T, data map[string]any) map[string]any {
	t.Helper()
	hero, ok := data["hero"].(map[string]any)
	require.True(t, ok)
	view, ok := hero["realm_compass"].(map[string]any)
	require.True(t, ok)
	raw, err := common.Marshal(data)
	require.NoError(t, err)
	for _, key := range []string{"realm_compass_seed", "realm_compass_attempts", "realm_compass_archive", "realm_compass_events", "realm_compass_reward", "receipts"} {
		assert.NotContains(t, string(raw), key)
	}
	for _, value := range []any{view, data["realm_compass_result"]} {
		if board, ok := value.(map[string]any); ok {
			assert.NotContains(t, board, "seed")
			if board["done"] == false {
				for key := range board {
					assert.Contains(t, []string{"day", "attempts", "done", "solved", "solves", "milestones", "full"}, key)
				}
				for _, attempt := range board["attempts"].([]any) {
					clue := attempt.(map[string]any)
					assert.ElementsMatch(t, []string{"row", "col", "dist", "dir", "vein_hit"}, slices.Collect(maps.Keys(clue)))
					assert.Positive(t, clue["dist"])
					assert.NotEqual(t, "HIT", clue["dir"])
				}
			}
		}
	}
	return view
}

func TestWendaoRealmCompassViewsAliasesAndReplay(t *testing.T) {
	at := time.Date(2024, 1, 2, 7, 59, 59, 0, time.FixedZone("UTC+8", 8*3600))
	p := newCompassPlayer(t, at)
	p.ok(http.MethodPost, compassPath, map[string]any{"action": "sync"})
	editWendao(t, p.gamePlayer, func(s *wendao.Save) {
		s.Rift.Crystals, s.Rift.Earned, s.Rift.Runs = 19, 25, 1
		s.RiftHistory = []wendao.RiftRecord{{At: at.Unix() - 60, Class: dungeon.ClassWarrior, Floor: 2, Cleared: 4, Crystals: 25}}
		s.AbyssLoot = wendao.LootDay{Day: p.day, Runs: 1}
	})
	before := saveOf(t, p.gamePlayer)
	body := p.probe("first", p.veins[0])
	body["type"] = body["action"]
	delete(body, "action")
	first := p.ok(http.MethodPost, compassPath, body)
	open := compassBoard(t, first)
	require.Equal(t, false, open["done"])
	require.Len(t, open["attempts"], 1)
	hint := open["attempts"].([]any)[0].(map[string]any)
	assert.Len(t, hint, 5)
	assert.EqualValues(t, p.veins[0].Row, hint["row"])
	assert.EqualValues(t, p.veins[0].Col, hint["col"])
	assert.Equal(t, true, hint["vein_hit"])
	assert.NotEmpty(t, hint["dir"])
	assert.Positive(t, hint["dist"])
	assert.Equal(t, open["attempts"], first["realm_compass_result"].(map[string]any)["attempts"])
	polls := []string{"/api/game/wendao/hero", travelBase, travelBase + "?summary=1", travelBase + "?view=summary"}
	for _, path := range polls {
		assert.Equal(t, open, compassBoard(t, p.ok(http.MethodGet, path, nil)))
	}
	body = p.probe("first", p.veins[0])
	replay := p.ok(http.MethodPost, compassPath, body)
	assert.Equal(t, true, replay["replayed"])
	assert.Equal(t, first["realm_compass_result"], replay["realm_compass_result"])
	assert.Equal(t, first["events"], replay["events"])
	conflict := i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoRequestReused)
	for field, value := range map[string]any{"row": (p.veins[0].Row + 1) % 4, "col": (p.veins[0].Col + 1) % 4, "action": "sync", "expected_day": "2024-01-02"} {
		bad := maps.Clone(body)
		bad[field] = value
		assert.Equal(t, conflict, p.fails(http.MethodPost, compassPath, bad))
	}
	stale := i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState)
	assert.Equal(t, stale, p.fails(http.MethodPost, compassPath, p.probe("duplicate", p.veins[0])))
	final := p.probe("win", p.treasure)
	win := p.ok(http.MethodPost, compassPath, final)
	done := compassBoard(t, win)
	require.Len(t, done["attempts"], 2)
	assert.Equal(t, true, done["solved"])
	assert.EqualValues(t, 1, done["solves"])
	assert.Equal(t, map[string]any{"row": float64(p.treasure.Row), "col": float64(p.treasure.Col)}, done["treasure"])
	require.Len(t, done["veins"], 2)
	report := win["realm_compass_result"].(map[string]any)
	assert.Equal(t, done["veins"], report["veins"])
	assert.Equal(t, done["treasure"], report["treasure"])
	assert.Equal(t, done["reward"], report["reward"])
	assert.EqualValues(t, 85, report["reward"].(map[string]any)["bonus_pct"])
	for _, path := range polls {
		assert.Equal(t, done, compassBoard(t, p.ok(http.MethodGet, path, nil)))
	}
	after := saveOf(t, p.gamePlayer)
	assert.Nil(t, after.Receipt("duplicate"))
	assert.Equal(t, before.Sect.Res.Stone+74, after.Sect.Res.Stone)
	assert.Equal(t, before.Sect.Res.Herb+37, after.Sect.Res.Herb)
	assert.Equal(t, before.Sect.Res.Ore+22, after.Sect.Res.Ore)
	assert.Equal(t, before.Hero.Essence+9, after.Hero.Essence)
	assert.Equal(t, before.Sect.Rng, after.Sect.Rng)
	assert.Equal(t, before.Rift, after.Rift)
	assert.Equal(t, before.RiftHistory, after.RiftHistory)
	assert.Equal(t, before.AbyssLoot, after.AbyssLoot)
	replay = p.ok(http.MethodPost, compassPath, body)
	assert.Equal(t, done, compassBoard(t, replay))
	assert.Equal(t, first["realm_compass_result"], replay["realm_compass_result"])
	assert.NotContains(t, replay["realm_compass_result"], "treasure")

	crossMidnightOnSaveLock(t, p.env, at)
	next := p.probe("tomorrow", p.empty[0])
	assert.Equal(t, stale, p.fails(http.MethodPost, compassPath, next))
	replay = p.ok(http.MethodPost, compassPath, final)
	assert.Equal(t, true, replay["replayed"])
	assert.Equal(t, report, replay["realm_compass_result"])
	assert.Equal(t, win["events"], replay["events"])
	today := compassBoard(t, replay)
	assert.Equal(t, "2024-01-02", today["day"])
	assert.Equal(t, []any{}, today["attempts"])
	assert.Equal(t, false, today["done"])
	assert.Equal(t, after, saveOf(t, p.gamePlayer))
	next["expected_day"] = today["day"]
	require.Len(t, compassBoard(t, p.ok(http.MethodPost, compassPath, next))["attempts"], 1)
	wendaoNow = func() time.Time { return at }
	future := p.ok(http.MethodPost, compassPath, next)
	assert.Equal(t, true, future["replayed"])
	assert.Empty(t, future["events"])
	assert.NotContains(t, future, "realm_compass_result")
	assert.NotContains(t, future["hero"], "realm_compass")
	summary := p.ok(http.MethodGet, travelBase+"?summary=1", nil)["hero"].(map[string]any)
	require.Contains(t, summary, "realm_compass")
	assert.Nil(t, summary["realm_compass"])
	assert.Equal(t, stale, p.fails(http.MethodPost, compassPath, p.probe("rollback", p.empty[1])))
	assert.Zero(t, p.balance())
	var logs int64
	require.NoError(t, p.env.db.Model(&model.GameCoinLog{}).Where("user_id = ?", p.user.Id).Count(&logs).Error)
	assert.Zero(t, logs)
}

func TestWendaoRealmCompassStrictInputBeforeReplay(t *testing.T) {
	p := newCompassPlayer(t, time.Date(2024, 1, 1, 12, 0, 0, 0, time.UTC))
	// 罗盘上线前其他动作忽略这两个扩展字段，旧收据的摘要也不能改变。
	p.ok(http.MethodPost, compassPath, map[string]any{"action": "sync", "request_id": "legacy"})
	legacy := p.ok(http.MethodPost, compassPath, map[string]any{"action": "sync", "request_id": "legacy", "row": "extra", "col": 1})
	assert.Equal(t, true, legacy["replayed"])
	body := p.probe("strict", wendao.RealmCompassCell{})
	body["type"] = "realm_compass"
	p.ok(http.MethodPost, compassPath, body)
	before, err := model.GetGameSave(p.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	invalid := i18n.Translate(i18n.LangEn, i18n.MsgInvalidParams)
	for field, values := range map[string][]any{
		"row":          {nil, -1, 4, "0", false, 0.5, []int{0}},
		"col":          {nil, -1, 4, "0", false, 0.5, map[string]int{}},
		"action":       {nil, "", "sync", "stele_cipher", true},
		"type":         {nil, "", "sync", "stele_cipher", true},
		"request_id":   {nil, "", "  ", strings.Repeat("x", wendao.RequestIdMaxLen+1)},
		"expected_day": {nil, "", "2024-02-31"},
	} {
		for _, v := range values {
			bad := maps.Clone(body)
			bad[field] = v
			assert.Equal(t, invalid, p.fails(http.MethodPost, compassPath, bad), "%s %v", field, v)
		}
	}
	for _, field := range []string{"row", "col", "request_id", "expected_day"} {
		bad := maps.Clone(body)
		delete(bad, field)
		assert.Equal(t, invalid, p.fails(http.MethodPost, compassPath, bad))
	}
	for _, field := range []string{"ROW", "Col", "seed", "user_id", "dist", "dir", "vein_hit", "treasure", "veins", "steps", "picks", "moves", "guess", "unused"} {
		bad := maps.Clone(body)
		bad[field] = nil
		assert.Equal(t, invalid, p.fails(http.MethodPost, compassPath, bad), field)
	}
	const base = `{"action":"realm_compass","request_id":"strict","expected_day":"2024-01-01","row":0,"col":0`
	for _, suffix := range []string{
		`,"r\u006fw":0}`, `,"col":1}`, `,"request_id":"new"}`, `,"expected_day":"2024-01-01"}`,
		`,"type":"realm_compass","type":"realm_compass"}`, `,"action":"sync"}`, `,"ACTION":"sync"}`,
		`,"\u0061ction":"sync"}`, `,"type":"realm_compass","t\u0079pe":"sync"}`,
		`} {}`, `}x`, `}null`, "}" + strings.Repeat(" ", gameRequestMaxBytes),
	} {
		req := httptest.NewRequest(http.MethodPost, compassPath, strings.NewReader(base+suffix))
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

func TestWendaoRealmCompassFullStockRetryAndEviction(t *testing.T) {
	at := time.Date(2024, 1, 1, 12, 0, 0, 0, time.UTC)
	p := newCompassPlayer(t, at)
	for _, step := range []int{0, 3} {
		editWendao(t, p.gamePlayer, func(s *wendao.Save) {
			s.Sect.Res = wendao.Cost{Stone: math.MaxInt, Herb: math.MaxInt, Ore: math.MaxInt}
			s.Hero.Essence = math.MaxInt
		})
		before, err := model.GetGameSave(p.user.Id, wendao.SaveKey)
		require.NoError(t, err)
		if step == 3 {
			replay := p.ok(http.MethodPost, compassPath, p.probe("new-0", p.empty[0]))
			assert.Equal(t, true, replay["replayed"])
			assert.Len(t, replay["realm_compass_result"].(map[string]any)["attempts"], 1)
			assert.Len(t, compassBoard(t, replay)["attempts"], step)
		}
		id := "blocked-" + strconv.Itoa(step)
		var denied map[string]any
		for _, cell := range []wendao.RealmCompassCell{p.treasure, p.veins[0], p.empty[step]} {
			reply := p.call(http.MethodPost, compassPath, p.probe(id, cell))
			if denied == nil {
				denied = reply
			}
			assert.Equal(t, denied, reply)
			assert.Equal(t, false, reply["success"])
			assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameShopItemLimit), reply["message"])
			assert.Empty(t, reply["data"])
		}
		view := compassBoard(t, p.ok(http.MethodGet, travelBase+"?summary=1", nil))
		assert.Equal(t, true, view["full"])
		assert.Equal(t, false, view["done"])
		assert.Len(t, view["attempts"], step)
		after, err := model.GetGameSave(p.user.Id, wendao.SaveKey)
		require.NoError(t, err)
		require.Equal(t, before, after)
		editWendao(t, p.gamePlayer, func(s *wendao.Save) {
			require.Nil(t, s.Receipt(id))
			s.Hero.Essence--
		})
		if step == 0 {
			for i := range 3 {
				p.ok(http.MethodPost, compassPath, p.probe("new-"+strconv.Itoa(i), p.empty[i]))
			}
		}
	}
	body := p.probe("blocked-3", p.treasure)
	replies := concurrentSteleRequests(t, p.gamePlayer, body, body)
	for _, reply := range replies {
		require.Equal(t, true, reply["success"])
	}
	a, b := replies[0]["data"].(map[string]any), replies[1]["data"].(map[string]any)
	assert.NotEqual(t, a["replayed"] == true, b["replayed"] == true)
	assert.Equal(t, a["realm_compass_result"], b["realm_compass_result"])
	assert.Equal(t, a["events"], b["events"])
	view := compassBoard(t, a)
	assert.Len(t, view["attempts"], 4)
	assert.Equal(t, true, view["solved"])
	assert.Equal(t, map[string]any{"bonus_pct": 0.0, "gain": map[string]any{}, "essence": 1.0, "capped": true}, view["reward"])
	editWendao(t, p.gamePlayer, func(s *wendao.Save) {
		assert.Equal(t, math.MaxInt, s.Hero.Essence)
		assert.Equal(t, 1, s.Hero.RealmCompassSolves)
		for i := range wendao.ReceiptKeep {
			require.NoError(t, s.Admit("evict-"+strconv.Itoa(i), "other", at.Unix()))
		}
		require.Nil(t, s.Receipt("blocked-3"))
		s.Sect.Res, s.Hero.Essence = wendao.Cost{}, 0
	})
	replay := p.ok(http.MethodPost, compassPath, body)
	assert.Equal(t, true, replay["replayed"])
	assert.Equal(t, a["events"], replay["events"])
	assert.Equal(t, a["realm_compass_result"], replay["realm_compass_result"])
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState), p.fails(http.MethodPost, compassPath, p.probe("fifth", p.empty[4])))
	s := saveOf(t, p.gamePlayer)
	assert.Equal(t, wendao.Cost{}, s.Sect.Res)
	assert.Zero(t, s.Hero.Essence)
	assert.Equal(t, 1, s.Hero.RealmCompassSolves)
}

func TestWendaoRealmCompassConcurrentDistinctRequests(t *testing.T) {
	p := newCompassPlayer(t, time.Date(2024, 1, 1, 12, 0, 0, 0, time.UTC))
	before := saveOf(t, p.gamePlayer)
	var bodies []map[string]any
	for i := range 6 {
		bodies = append(bodies, p.probe(strconv.Itoa(i), p.empty[i]))
	}
	success, finals := 0, 0
	for _, reply := range concurrentSteleRequests(t, p.gamePlayer, bodies...) {
		if reply["success"] != true {
			assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState), reply["message"])
			continue
		}
		success++
		v := compassBoard(t, reply["data"].(map[string]any))
		if v["done"] == true {
			finals++
			assert.Len(t, v["attempts"], 4)
			assert.Equal(t, false, v["solved"])
			assert.NotNil(t, v["treasure"])
			assert.Len(t, v["veins"], 2)
		}
	}
	assert.Equal(t, 4, success)
	assert.Equal(t, 1, finals)
	s := saveOf(t, p.gamePlayer)
	assert.Len(t, s.Hero.RealmCompassAttempts, 4)
	assert.Len(t, s.Receipts, 4)
	assert.Zero(t, s.Hero.RealmCompassSolves)
	assert.Equal(t, before.Sect.Res.Stone+20, s.Sect.Res.Stone)
	assert.Equal(t, before.Sect.Res.Herb+10, s.Sect.Res.Herb)
	assert.Equal(t, before.Sect.Res.Ore+6, s.Sect.Res.Ore)
	assert.Equal(t, before.Hero.Essence+3, s.Hero.Essence)
	assert.Zero(t, p.balance())
}

func TestWendaoRealmCompassConcurrentTreasure(t *testing.T) {
	p := newCompassPlayer(t, time.Date(2024, 1, 1, 12, 0, 0, 0, time.UTC))
	before := saveOf(t, p.gamePlayer)
	var bodies []map[string]any
	for i := range 6 {
		bodies = append(bodies, p.probe(strconv.Itoa(i), p.treasure))
	}
	wins := 0
	for _, reply := range concurrentSteleRequests(t, p.gamePlayer, bodies...) {
		if reply["success"] == true {
			wins++
			board := compassBoard(t, reply["data"].(map[string]any))
			assert.Equal(t, true, board["solved"])
			assert.Len(t, board["attempts"], 1)
			continue
		}
		assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState), reply["message"])
		assert.Empty(t, reply["data"])
	}
	assert.Equal(t, 1, wins)
	after := saveOf(t, p.gamePlayer)
	assert.Len(t, after.Receipts, 1)
	assert.Len(t, after.Hero.RealmCompassAttempts, 1)
	assert.Equal(t, 1, after.Hero.RealmCompassSolves)
	assert.Equal(t, before.Sect.Res.Stone+68, after.Sect.Res.Stone)
	assert.Equal(t, before.Sect.Res.Herb+34, after.Sect.Res.Herb)
	assert.Equal(t, before.Sect.Res.Ore+20, after.Sect.Res.Ore)
	assert.Equal(t, before.Hero.Essence+9, after.Hero.Essence)
}

func TestWendaoRealmCompassYesterdayAfterEvictionAndTTL(t *testing.T) {
	at := time.Date(2024, 1, 1, 1, 0, 0, 0, time.UTC)
	p := newCompassPlayer(t, at)
	open := p.probe("first", p.empty[1])
	hint := p.ok(http.MethodPost, compassPath, open)
	first := p.probe("yesterday", p.treasure)
	win := p.ok(http.MethodPost, compassPath, first)
	today := at.Add(36 * time.Hour)
	wendaoNow = func() time.Time { return today }
	newDay := p.probe("today", p.empty[0])
	newDay["expected_day"] = "2024-01-02"
	current := compassBoard(t, p.ok(http.MethodPost, compassPath, newDay))
	editWendao(t, p.gamePlayer, func(s *wendao.Save) {
		for i := range wendao.ReceiptKeep {
			require.NoError(t, s.Admit("evict-"+strconv.Itoa(i), "other", today.Unix()))
		}
		require.Nil(t, s.Receipt("yesterday"))
		require.Nil(t, s.Receipt("today"))
	})
	before, err := model.GetGameSave(p.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	replay := p.ok(http.MethodPost, compassPath, first)
	assert.Equal(t, true, replay["replayed"])
	assert.Equal(t, win["realm_compass_result"], replay["realm_compass_result"])
	assert.Equal(t, win["events"], replay["events"])
	assert.Equal(t, current, compassBoard(t, replay))
	conflict := i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoRequestReused)
	assert.Equal(t, conflict, p.fails(http.MethodPost, compassPath, p.probe("yesterday", p.empty[1])))
	for _, id := range []string{"today", "yesterday"} {
		assert.Equal(t, conflict, p.fails(http.MethodPost, compassPath, map[string]any{"action": "sync", "request_id": id}))
	}
	after, err := model.GetGameSave(p.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	assert.Equal(t, before, after)
	previous := p.ok(http.MethodPost, compassPath, open)
	assert.Equal(t, hint["realm_compass_result"], previous["realm_compass_result"])
	assert.Equal(t, current, compassBoard(t, previous))
	// 跨日归档错配：摘要仍对应第一格，结果和事件却被替换成昨日的终局。
	editWendao(t, p.gamePlayer, func(s *wendao.Save) {
		first := s.RealmCompassReceipt("first", p.day, today.Unix())
		last := s.RealmCompassReceipt("yesterday", p.day, today.Unix())
		require.NotNil(t, first)
		require.NotNil(t, last)
		first.RealmCompass, first.RealmCompassEvents = last.RealmCompass, last.RealmCompassEvents
	})
	mismatch := p.ok(http.MethodPost, compassPath, open)
	assert.Equal(t, true, mismatch["replayed"])
	assert.Empty(t, mismatch["events"])
	assert.NotContains(t, mismatch, "realm_compass_result")
	assert.Equal(t, current, compassBoard(t, mismatch))
}

func TestWendaoRealmCompassCorruptReceiptCannotRevealBoard(t *testing.T) {
	p := newCompassPlayer(t, time.Date(2024, 1, 1, 12, 0, 0, 0, time.UTC))
	body := p.probe("open", p.empty[0])
	first := p.ok(http.MethodPost, compassPath, body)
	for _, fakeEnd := range []bool{false, true} {
		editWendao(t, p.gamePlayer, func(s *wendao.Save) {
			r := s.Receipt("open").RealmCompass
			r.Treasure, r.Veins = &p.treasure, &p.veins
			if fakeEnd {
				r.Done, r.Solved = true, true
				r.Attempts = []wendao.RealmCompassAttempt{{RealmCompassCell: p.treasure, Dir: "HIT"}}
				r.Reward = &wendao.RealmCompassReward{BonusPct: 70, Gain: wendao.Cost{Stone: 68, Herb: 34, Ore: 20}, Essence: 9}
			}
		})
		replay := p.ok(http.MethodPost, compassPath, body)
		assert.Equal(t, true, replay["replayed"])
		assert.NotContains(t, replay, "realm_compass_result")
		assert.Empty(t, replay["events"])
		assert.Equal(t, compassBoard(t, first), compassBoard(t, replay))
	}
}

func TestWendaoRealmCompassOrderedCellRace(t *testing.T) {
	at := time.Date(2024, 1, 1, 12, 0, 0, 0, time.UTC)
	p := newCompassPlayer(t, at)
	// 两种顺序共用一个编号。只有先拿锁的坐标能落盘，另外两个同格请求重放。
	a := p.probe("order", wendao.RealmCompassCell{Row: 0, Col: 3})
	b := p.probe("order", wendao.RealmCompassCell{Row: 3, Col: 0})
	bodies := []map[string]any{a, b, a, b, a, b}
	replies := concurrentSteleRequests(t, p.gamePlayer, bodies...)
	s := saveOf(t, p.gamePlayer)
	require.Len(t, s.Hero.RealmCompassAttempts, 1)
	require.Len(t, s.Receipts, 1)
	accepted := s.Hero.RealmCompassAttempts[0]
	commits, replays, conflicts := 0, 0, 0
	for i, reply := range replies {
		if bodies[i]["row"] != accepted.Row {
			assert.Equal(t, false, reply["success"])
			assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoRequestReused), reply["message"])
			assert.Empty(t, reply["data"])
			conflicts++
			continue
		}
		require.Equal(t, true, reply["success"])
		data := reply["data"].(map[string]any)
		attempts := compassBoard(t, data)["attempts"].([]any)
		require.Len(t, attempts, 1)
		assert.EqualValues(t, bodies[i]["row"], attempts[0].(map[string]any)["row"])
		assert.EqualValues(t, bodies[i]["col"], attempts[0].(map[string]any)["col"])
		assert.Equal(t, attempts, data["realm_compass_result"].(map[string]any)["attempts"])
		if data["replayed"] == true {
			replays++
		} else {
			commits++
		}
	}
	assert.Equal(t, 1, commits)
	assert.Equal(t, 2, replays)
	assert.Equal(t, 3, conflicts)
}

func TestWendaoRealmCompassSameDayRollbackAndInvalidEvents(t *testing.T) {
	at := time.Date(2024, 1, 1, 12, 0, 0, 0, time.UTC)
	p := newCompassPlayer(t, at)
	body := p.probe("first", p.empty[0])
	first := p.ok(http.MethodPost, compassPath, body)
	later := at.Add(time.Minute)
	wendaoNow = func() time.Time { return later }
	p.ok(http.MethodPost, compassPath, p.probe("last", p.treasure))
	before := saveOf(t, p.gamePlayer)
	wendaoNow = func() time.Time { return at }
	for _, req := range []map[string]any{body, p.probe("last", p.treasure)} {
		replay := p.ok(http.MethodPost, compassPath, req)
		assert.Equal(t, true, replay["replayed"])
		assert.NotContains(t, replay["hero"], "realm_compass")
		assert.NotContains(t, replay, "realm_compass_result")
		assert.Empty(t, replay["events"])
	}
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState),
		p.fails(http.MethodPost, compassPath, p.probe("rollback", p.empty[1])))
	assert.Equal(t, before, saveOf(t, p.gamePlayer))

	wendaoNow = func() time.Time { return later }
	// 非终局收据被错误拼上终局事件时，不能透传与本次线索无关的内容。
	editWendao(t, p.gamePlayer, func(s *wendao.Save) {
		s.Receipt("first").RealmCompassEvents = s.Receipt("last").RealmCompassEvents
	})
	replay := p.ok(http.MethodPost, compassPath, body)
	assert.Equal(t, true, replay["replayed"])
	assert.Empty(t, replay["events"])
	assert.NotContains(t, replay, "realm_compass_result")
	assert.NotContains(t, first["realm_compass_result"], "treasure")
}

func TestWendaoRealmCompassInvalidSaveRedactsSecret(t *testing.T) {
	p := newCompassPlayer(t, time.Date(2024, 1, 1, 12, 0, 0, 0, time.UTC))
	// 溢出的种子会出现在原始解码错误中。所有读写路径都只能返回通用提示。
	const secret = "18446744073709551616"
	data, err := model.GetGameSave(p.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	corrupt := strings.Replace(data, `"hero":{`, `"hero":{"realm_compass_seed":`+secret+",", 1)
	require.NotEqual(t, data, corrupt)
	require.NoError(t, p.env.db.Model(&model.GameSave{}).
		Where("user_id = ? AND game = ?", p.user.Id, wendao.SaveKey).Update("data", corrupt).Error)
	for _, path := range []string{"/api/game/wendao/hero", travelBase, travelBase + "?summary=1", compassPath} {
		method := http.MethodGet
		var payload any
		if path == compassPath {
			method, payload = http.MethodPost, p.probe("broken", p.empty[0])
		}
		reply := p.call(method, path, payload)
		require.Equal(t, false, reply["success"])
		assert.Empty(t, reply["data"])
		assert.NotContains(t, reply["message"], secret)
		assert.NotContains(t, reply["message"], "realm_compass")
	}
}
