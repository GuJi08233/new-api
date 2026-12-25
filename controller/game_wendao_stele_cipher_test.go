package controller

import (
	"database/sql"
	"maps"
	"math"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"sync"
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

const steleActionPath = "/api/game/wendao/hero/action"

func steleBoard(t *testing.T, data map[string]any) map[string]any {
	t.Helper()
	hero, ok := data["hero"].(map[string]any)
	require.True(t, ok)
	view, ok := hero["stele_cipher"].(map[string]any)
	require.True(t, ok)
	if view["done"] == false {
		raw, err := common.Marshal(data)
		require.NoError(t, err)
		for _, field := range []string{`"answer":`, `"stele_cipher_seed":`, `"stele_cipher_attempts":`, `"stele_cipher_archive":`, `"receipts":`} {
			assert.NotContains(t, string(raw), field)
		}
		assert.NotContains(t, view, "seed")
		assert.NotContains(t, view, "reward")
	}
	return view
}

// 在独立副本上试译至终局，测试无需从未结案的 HTTP 视图或存档里读取真文。
func newStelePlayer(t *testing.T, at time.Time) (*gamePlayer, [4]int) {
	t.Helper()
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	p := env.player(0, gameTestIpA)
	prev := wendaoNow
	wendaoNow = func() time.Time { return at }
	t.Cleanup(func() { wendaoNow = prev })
	created := p.ok(http.MethodPost, steleActionPath, map[string]any{"action": "create", "class": dungeon.ClassWarrior})
	v := steleBoard(t, created)
	day := at.UTC().Format(time.DateOnly)
	require.Equal(t, day, v["day"])
	require.Equal(t, []any{}, v["attempts"])
	return p, steleAnswerOn(t, p, at)
}

func steleAnswerOn(t *testing.T, p *gamePlayer, at time.Time) [4]int {
	t.Helper()
	day := at.UTC().Format(time.DateOnly)
	s, err := loadWendaoSave(p.user.Id)
	require.NoError(t, err)
	for i := range 4 {
		_, err = s.HeroApply(wendao.HeroAction{Type: "stele_cipher", UserID: p.user.Id, ExpectedDay: day, RequestId: strconv.Itoa(i), Guess: []int{0, 1, 2, 3}}, at.Unix(), model.GameCenterDay(at), 0)
		require.NoError(t, err)
		if s.Hero.SteleCipherDone {
			break
		}
	}
	result := s.SteleCipherView(p.user.Id, at.Unix())
	require.NotNil(t, result.Answer)
	return *result.Answer
}

func TestWendaoSteleCipherViewsAliasesAndReplay(t *testing.T) {
	at := time.Date(2024, 1, 2, 7, 59, 59, 0, time.FixedZone("UTC+8", 8*3600))
	p, answer := newStelePlayer(t, at)
	const day = "2024-01-01"
	polls := []string{"/api/game/wendao/hero", travelBase, travelBase + "?summary=1", travelBase + "?view=summary"}
	p.ok(http.MethodPost, steleActionPath, map[string]any{"action": "sync"})
	editWendao(t, p, func(s *wendao.Save) {
		s.Rift.Crystals, s.Rift.Earned, s.Rift.Runs = 19, 25, 1
		s.RiftHistory = []wendao.RiftRecord{{At: at.Unix() - 60, Class: dungeon.ClassWarrior, Floor: 2, Cleared: 4, Crystals: 25}}
		s.AbyssLoot = wendao.LootDay{Day: day, Runs: 1}
	})
	before, err := loadWendaoSave(p.user.Id)
	require.NoError(t, err)
	miss := [4]int{answer[1], answer[0], answer[2], answer[3]}
	body := map[string]any{"type": "stele_cipher", "expected_day": day, "request_id": "first", "guess": miss}
	first := p.ok(http.MethodPost, steleActionPath, body)
	open := steleBoard(t, first)
	require.Equal(t, false, open["done"])
	assert.Equal(t, day, open["day"])
	assert.Equal(t, []any{map[string]any{"guess": []any{float64(answer[1]), float64(answer[0]), float64(answer[2]), float64(answer[3])}, "bulls": 2.0, "cows": 2.0}}, open["attempts"])
	for _, path := range polls {
		assert.Equal(t, open, steleBoard(t, p.ok(http.MethodGet, path, nil)), path)
	}
	body["action"] = body["type"]
	delete(body, "type")
	replay := p.ok(http.MethodPost, steleActionPath, body)
	assert.Equal(t, true, replay["replayed"])
	assert.Equal(t, first["stele_cipher_result"], replay["stele_cipher_result"])
	assert.Equal(t, open, steleBoard(t, replay))
	for key, value := range map[string]any{"expected_day": "2024-01-02", "guess": answer, "action": "sync"} {
		bad := maps.Clone(body)
		bad[key] = value
		assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoRequestReused), p.fails(http.MethodPost, steleActionPath, bad))
	}
	final := maps.Clone(body)
	final["request_id"], final["guess"] = "solve", answer
	win := p.ok(http.MethodPost, steleActionPath, final)
	done := steleBoard(t, win)
	require.Equal(t, true, done["done"])
	assert.Equal(t, true, done["solved"])
	assert.EqualValues(t, 1, done["solves"])
	require.Len(t, done["attempts"], 2)
	assert.Equal(t, []any{float64(answer[0]), float64(answer[1]), float64(answer[2]), float64(answer[3])}, done["answer"])
	report := win["stele_cipher_result"].(map[string]any)
	assert.Equal(t, done["answer"], report["answer"])
	assert.Equal(t, done["reward"], report["reward"])
	assert.EqualValues(t, 70, report["reward"].(map[string]any)["bonus_pct"])
	for _, path := range polls {
		assert.Equal(t, done, steleBoard(t, p.ok(http.MethodGet, path, nil)), path)
	}
	after, err := loadWendaoSave(p.user.Id)
	require.NoError(t, err)
	assert.Equal(t, before.Sect.Res.Stone+68, after.Sect.Res.Stone)
	assert.Equal(t, before.Sect.Res.Herb+34, after.Sect.Res.Herb)
	assert.Equal(t, before.Sect.Res.Ore+20, after.Sect.Res.Ore)
	assert.Equal(t, before.Hero.Essence+9, after.Hero.Essence)
	assert.Equal(t, before.Sect.Rng, after.Sect.Rng)
	assert.Equal(t, before.Rift, after.Rift)
	assert.Equal(t, before.AbyssLoot, after.AbyssLoot)
	assert.Equal(t, before.RiftHistory, after.RiftHistory)
	snapshot, err := model.GetGameSave(p.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	replay = p.ok(http.MethodPost, steleActionPath, body)
	assert.Equal(t, done, steleBoard(t, replay))
	assert.Equal(t, first["stele_cipher_result"], replay["stele_cipher_result"])
	assert.NotContains(t, replay["stele_cipher_result"], "answer")

	crossMidnightOnSaveLock(t, p.env, at)
	next := maps.Clone(body)
	next["request_id"] = "tomorrow"
	stale := i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState)
	assert.Equal(t, stale, p.fails(http.MethodPost, steleActionPath, next))
	replay = p.ok(http.MethodPost, steleActionPath, final)
	assert.Equal(t, true, replay["replayed"])
	assert.Equal(t, report, replay["stele_cipher_result"])
	assert.Equal(t, win["events"], replay["events"])
	today := replay["hero"].(map[string]any)["stele_cipher"].(map[string]any)
	assert.Equal(t, "2024-01-02", today["day"])
	assert.Equal(t, []any{}, today["attempts"])
	assert.Equal(t, false, today["done"])
	assert.NotContains(t, today, "answer")
	assert.NotContains(t, today, "reward")
	unchanged, err := model.GetGameSave(p.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	assert.Equal(t, snapshot, unchanged)
	assert.Zero(t, p.balance())
	var logs int64
	require.NoError(t, p.env.db.Model(&model.GameCoinLog{}).Where("user_id = ?", p.user.Id).Count(&logs).Error)
	assert.Zero(t, logs)

	next["expected_day"] = today["day"]
	newDay := steleBoard(t, p.ok(http.MethodPost, steleActionPath, next))
	require.Len(t, newDay["attempts"], 1)
	wendaoNow = func() time.Time { return at }
	future := p.ok(http.MethodPost, steleActionPath, next)
	assert.Equal(t, true, future["replayed"])
	assert.NotContains(t, future, "stele_cipher_result")
	assert.Empty(t, future["events"])
	assert.NotContains(t, future["hero"], "stele_cipher")
	summary := p.ok(http.MethodGet, travelBase+"?summary=1", nil)["hero"].(map[string]any)
	require.Contains(t, summary, "stele_cipher")
	assert.Nil(t, summary["stele_cipher"])
	body["request_id"] = "rollback"
	assert.Equal(t, stale, p.fails(http.MethodPost, steleActionPath, body))
}

func TestWendaoSteleCipherStrictGuessBeforeReplay(t *testing.T) {
	p, _ := newStelePlayer(t, time.Date(2024, 1, 1, 12, 0, 0, 0, time.UTC))
	body := map[string]any{"action": "stele_cipher", "type": "stele_cipher", "expected_day": "2024-01-01", "request_id": "strict", "guess": []int{0, 1, 2, 3}}
	p.ok(http.MethodPost, steleActionPath, body)
	before, err := model.GetGameSave(p.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	invalid := i18n.Translate(i18n.LangEn, i18n.MsgInvalidParams)
	for _, guess := range []any{nil, 0, []int{}, []int{0, 1, 2}, []int{0, 1, 2, 3, 4}, []int{-1, 1, 2, 3}, []int{0, 1, 2, 5}, []int{0, 1, 2, 0},
		[]any{nil, 1, 2, 3}, []any{0, nil, 2, 3}, []any{0, 1, nil, 3}, []any{0, 1, 2, nil}, []any{false, 1, 2, 3}, []any{"0", 1, 2, 3}, []any{0, 1, 2, 3.5}} {
		bad := maps.Clone(body)
		bad["guess"] = guess
		assert.Equal(t, invalid, p.fails(http.MethodPost, steleActionPath, bad), "%v", guess)
	}
	for _, key := range []string{"guess", "request_id", "expected_day"} {
		bad := maps.Clone(body)
		delete(bad, key)
		assert.Equal(t, invalid, p.fails(http.MethodPost, steleActionPath, bad))
	}
	for _, key := range []string{"action", "type"} {
		for _, name := range []any{nil, "", "sync", "beast_formation", "leyline_gather", true} {
			bad := maps.Clone(body)
			bad[key] = name
			assert.Equal(t, invalid, p.fails(http.MethodPost, steleActionPath, bad))
		}
	}
	for _, id := range []string{"strict", "new"} {
		for _, field := range []string{"bulls", "answer", "done", "bonus_pct", "user_id", "seed", "moves", "picks", "steps", "count", "index", "unused", "GUESS"} {
			bad := maps.Clone(body)
			bad["request_id"], bad[field] = id, nil
			assert.Equal(t, invalid, p.fails(http.MethodPost, steleActionPath, bad), field)
		}
	}
	const base = `{"action":"stele_cipher","expected_day":"2024-01-01","request_id":"new","guess":[0,1,2,3]`
	for _, suffix := range []string{
		`,"gu\u0065ss":[0,1,2,3]}`, `,"request_id":"other"}`, `,"action":"sync"}`, `} {}`, `}x`, "}" + strings.Repeat(" ", gameRequestMaxBytes),
	} {
		req := httptest.NewRequest(http.MethodPost, steleActionPath, strings.NewReader(base+suffix))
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
	}
	for _, id := range []string{" ", strings.Repeat("x", wendao.RequestIdMaxLen+1)} {
		body["request_id"] = id
		p.fails(http.MethodPost, steleActionPath, body)
	}
	after, err := model.GetGameSave(p.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	assert.Equal(t, before, after)
}

func TestWendaoSteleCipherUnfinishedReceiptCannotRevealAnswer(t *testing.T) {
	p, answer := newStelePlayer(t, time.Date(2024, 1, 1, 12, 0, 0, 0, time.UTC))
	body := map[string]any{"action": "stele_cipher", "request_id": "open", "expected_day": "2024-01-01",
		"guess": []int{answer[1], answer[0], answer[2], answer[3]}}
	p.ok(http.MethodPost, steleActionPath, body)
	editWendao(t, p, func(s *wendao.Save) {
		s.Receipt("open").SteleCipher.Answer = &answer
	})
	replay := p.ok(http.MethodPost, steleActionPath, body)
	assert.Equal(t, true, replay["replayed"])
	assert.NotContains(t, replay, "stele_cipher_result")
	assert.Empty(t, replay["events"])
	assert.Len(t, steleBoard(t, replay)["attempts"], 1)

	// 即使收据自身的答案、评分和终局标记相符，也不能覆盖尚未结案的实际盘面。
	editWendao(t, p, func(s *wendao.Save) {
		r := s.Receipt("open").SteleCipher
		r.Done, r.Solved = true, true
		r.Reward = &wendao.SteleCipherReward{BonusPct: 70, Essence: 9}
		r.Attempts = []wendao.SteleCipherAttempt{{Guess: answer, Bulls: 4}}
	})
	replay = p.ok(http.MethodPost, steleActionPath, body)
	assert.NotContains(t, replay, "stele_cipher_result")
	assert.Empty(t, replay["events"])
	assert.Len(t, steleBoard(t, replay)["attempts"], 1)
}

func TestWendaoSteleCipherFullStockRetryAndEviction(t *testing.T) {
	at := time.Date(2024, 1, 1, 12, 0, 0, 0, time.UTC)
	p, answer := newStelePlayer(t, at)
	miss := [4]int{answer[1], answer[0], answer[2], answer[3]}
	body := map[string]any{"action": "stele_cipher", "expected_day": "2024-01-01", "guess": miss}
	var first map[string]any
	for i := 1; i <= 3; i++ {
		body["request_id"] = strconv.Itoa(i)
		data := p.ok(http.MethodPost, steleActionPath, body)
		if i == 1 {
			first = data
		}
		v := steleBoard(t, data)
		assert.Len(t, v["attempts"], i)
	}
	editWendao(t, p, func(s *wendao.Save) {
		s.Sect.Res = wendao.Cost{Stone: math.MaxInt, Herb: math.MaxInt, Ore: math.MaxInt}
		s.Hero.Essence = math.MaxInt
		for i := range wendao.ReceiptKeep {
			require.NoError(t, s.Admit("kept-"+strconv.Itoa(i), "other", at.Unix()))
		}
		require.Nil(t, s.Receipt("1"))
	})
	before, err := model.GetGameSave(p.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	body["request_id"] = "1"
	replay := p.ok(http.MethodPost, steleActionPath, body)
	assert.Equal(t, true, replay["replayed"])
	assert.Equal(t, first["stele_cipher_result"], replay["stele_cipher_result"])
	assert.Equal(t, first["events"], replay["events"])
	open := steleBoard(t, replay)
	assert.Len(t, open["attempts"], 3)
	assert.Equal(t, true, open["full"])
	body["request_id"] = "4"
	for _, guess := range [][4]int{miss, answer} {
		body["guess"] = guess
		failure := p.call(http.MethodPost, steleActionPath, body)
		assert.Equal(t, false, failure["success"])
		assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameShopItemLimit), failure["message"])
		assert.Empty(t, failure["data"])
		assert.Equal(t, open, steleBoard(t, p.ok(http.MethodGet, travelBase+"?summary=1", nil)))
	}
	body["guess"] = miss
	after, err := model.GetGameSave(p.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	require.Equal(t, before, after)
	editWendao(t, p, func(s *wendao.Save) {
		require.Nil(t, s.Receipt("4"))
		require.False(t, s.Hero.SteleCipherDone)
		require.Len(t, s.Hero.SteleCipherAttempts, 3)
		s.Hero.Essence--
	})
	replies := concurrentSteleRequests(t, p, body, body)
	for _, reply := range replies {
		require.Equal(t, true, reply["success"])
	}
	a, b := replies[0]["data"].(map[string]any), replies[1]["data"].(map[string]any)
	assert.NotEqual(t, a["replayed"] == true, b["replayed"] == true)
	assert.Equal(t, a["stele_cipher_result"], b["stele_cipher_result"])
	assert.Equal(t, a["events"], b["events"])
	assert.Contains(t, a["events"], map[string]any{"k": "hero_essence", "n": 1.0})
	v := steleBoard(t, a)
	assert.Len(t, v["attempts"], 4)
	assert.Equal(t, true, v["done"])
	assert.Equal(t, false, v["solved"])
	assert.Len(t, v["answer"], 4)
	assert.Equal(t, map[string]any{"bonus_pct": 0.0, "gain": map[string]any{}, "essence": 1.0, "capped": true}, v["reward"])
	editWendao(t, p, func(s *wendao.Save) {
		assert.Equal(t, math.MaxInt, s.Hero.Essence)
		assert.Zero(t, s.Hero.SteleCipherSolves)
		for i := range wendao.ReceiptKeep {
			require.NoError(t, s.Admit("other-"+strconv.Itoa(i), "other", at.Unix()))
		}
		require.Nil(t, s.Receipt("4"))
		s.Sect.Res, s.Hero.Essence = wendao.Cost{}, 0
	})
	replay = p.ok(http.MethodPost, steleActionPath, body)
	assert.Equal(t, true, replay["replayed"])
	assert.Equal(t, a["stele_cipher_result"], replay["stele_cipher_result"])
	assert.Equal(t, a["events"], replay["events"])
	body["request_id"] = "fifth"
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState), p.fails(http.MethodPost, steleActionPath, body))
	saved, err := loadWendaoSave(p.user.Id)
	require.NoError(t, err)
	assert.Equal(t, wendao.Cost{}, saved.Sect.Res)
	assert.Zero(t, saved.Hero.Essence)
	assert.Equal(t, v, steleBoard(t, p.ok(http.MethodGet, travelBase, nil)))
	assert.Zero(t, p.balance())
}

// 使用两个独立的数据库连接竞争存档锁，等请求协程退出后再核对响应。
func concurrentSteleRequests(t *testing.T, p *gamePlayer, bodies ...map[string]any) []map[string]any {
	t.Helper()
	return concurrentWendaoRequests(t, p, steleActionPath, 2, bodies...)
}

func concurrentWendaoRequests(t *testing.T, p *gamePlayer, path string, connections int, bodies ...map[string]any) []map[string]any {
	t.Helper()
	pool, err := p.env.db.DB()
	require.NoError(t, err)
	pool.SetMaxOpenConns(connections)
	if p.env.db.Dialector.Name() == "sqlite" {
		// 保留每一条已经设置好 busy_timeout 的连接。
		pool.SetMaxIdleConns(connections)
		var conns []*sql.Conn
		for range connections {
			conn, err := pool.Conn(t.Context())
			require.NoError(t, err)
			_, err = conn.ExecContext(t.Context(), "PRAGMA busy_timeout = 5000")
			require.NoError(t, err)
			conns = append(conns, conn)
		}
		for _, conn := range conns {
			require.NoError(t, conn.Close())
		}
	}
	recorders := make([]*httptest.ResponseRecorder, len(bodies))
	start := make(chan struct{})
	var wg sync.WaitGroup
	for i, body := range bodies {
		wg.Go(func() {
			<-start
			recorders[i] = p.send(http.MethodPost, path, body)
		})
	}
	close(start)
	wg.Wait()
	replies := make([]map[string]any, len(bodies))
	for i, rec := range recorders {
		require.NoError(t, common.Unmarshal(rec.Body.Bytes(), &replies[i]), rec.Body.String())
	}
	return replies
}

func TestWendaoSteleCipherFullStockConcealsEarlyHitAndAllowsNewID(t *testing.T) {
	p, answer := newStelePlayer(t, time.Date(2024, 1, 1, 12, 0, 0, 0, time.UTC))
	editWendao(t, p, func(s *wendao.Save) {
		s.Sect.Res = wendao.Cost{Stone: math.MaxInt, Herb: math.MaxInt, Ore: math.MaxInt}
		s.Hero.Essence = math.MaxInt
	})
	before, err := model.GetGameSave(p.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	body := map[string]any{"type": "stele_cipher", "request_id": "blocked", "expected_day": "2024-01-01", "guess": answer}
	hit := p.call(http.MethodPost, steleActionPath, body)
	assert.Equal(t, false, hit["success"])
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameShopItemLimit), hit["message"])
	assert.Empty(t, hit["data"])
	body["guess"] = [4]int{answer[1], answer[0], answer[2], answer[3]}
	assert.Equal(t, hit, p.call(http.MethodPost, steleActionPath, body))
	after, err := model.GetGameSave(p.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	assert.Equal(t, before, after)
	for _, path := range []string{"/api/game/wendao/hero", travelBase, travelBase + "?summary=1"} {
		v := steleBoard(t, p.ok(http.MethodGet, path, nil))
		assert.Empty(t, v["attempts"])
		assert.Equal(t, true, v["full"])
	}
	editWendao(t, p, func(s *wendao.Save) {
		require.Nil(t, s.Receipt("blocked"))
		s.Sect.Res, s.Hero.Essence = wendao.Cost{}, 0
	})
	body["request_id"], body["guess"] = "new", answer
	win := p.ok(http.MethodPost, steleActionPath, body)
	v := steleBoard(t, win)
	require.Len(t, v["attempts"], 1)
	assert.Equal(t, true, v["solved"])
	body["request_id"] = "blocked"
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState), p.fails(http.MethodPost, steleActionPath, body))
	s, err := loadWendaoSave(p.user.Id)
	require.NoError(t, err)
	assert.Equal(t, wendao.Cost{Stone: 68, Herb: 34, Ore: 20}, s.Sect.Res)
	assert.Equal(t, 9, s.Hero.Essence)
	assert.Equal(t, 1, s.Hero.SteleCipherSolves)
}

func TestWendaoSteleCipherConcurrentDistinctRequests(t *testing.T) {
	p, answer := newStelePlayer(t, time.Date(2024, 1, 1, 12, 0, 0, 0, time.UTC))
	miss := [4]int{answer[1], answer[0], answer[2], answer[3]}
	before, err := loadWendaoSave(p.user.Id)
	require.NoError(t, err)
	var requests []map[string]any
	for _, id := range []string{"one", "two", "three", "four", "five", "six"} {
		requests = append(requests, map[string]any{"action": "stele_cipher", "expected_day": "2024-01-01", "request_id": id, "guess": miss})
	}
	success, finals := 0, 0
	for _, reply := range concurrentSteleRequests(t, p, requests...) {
		if reply["success"] != true {
			assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState), reply["message"])
			continue
		}
		success++
		v := steleBoard(t, reply["data"].(map[string]any))
		if v["done"] == true {
			finals++
			assert.Len(t, v["attempts"], 4)
		}
	}
	assert.Equal(t, 4, success)
	assert.Equal(t, 1, finals)
	s, err := loadWendaoSave(p.user.Id)
	require.NoError(t, err)
	assert.Len(t, s.Hero.SteleCipherAttempts, 4)
	assert.Len(t, s.Receipts, 4)
	assert.Equal(t, before.Sect.Res.Stone+20, s.Sect.Res.Stone)
	assert.Equal(t, before.Sect.Res.Herb+10, s.Sect.Res.Herb)
	assert.Equal(t, before.Sect.Res.Ore+6, s.Sect.Res.Ore)
	assert.Equal(t, before.Hero.Essence+3, s.Hero.Essence)
}

func TestWendaoSteleCipherYesterdayAfterEvictionAndTTL(t *testing.T) {
	at := time.Date(2024, 1, 1, 1, 0, 0, 0, time.UTC)
	p, answer := newStelePlayer(t, at)
	yesterday := map[string]any{"action": "stele_cipher", "expected_day": "2024-01-01", "request_id": "yesterday", "guess": answer}
	original := p.ok(http.MethodPost, steleActionPath, yesterday)
	today := at.Add(36 * time.Hour)
	wendaoNow = func() time.Time { return today }
	current := steleAnswerOn(t, p, today)
	miss := [4]int{current[1], current[0], current[2], current[3]}
	body := map[string]any{"action": "stele_cipher", "expected_day": "2024-01-02", "request_id": "today", "guess": miss}
	open := steleBoard(t, p.ok(http.MethodPost, steleActionPath, body))
	require.Len(t, open["attempts"], 1)
	for _, evict := range []bool{false, true} {
		if evict {
			editWendao(t, p, func(s *wendao.Save) {
				for i := range wendao.ReceiptKeep {
					require.NoError(t, s.Admit("evict-"+strconv.Itoa(i), "other", today.Unix()))
				}
				require.Nil(t, s.Receipt("yesterday"))
			})
		}
		before, err := model.GetGameSave(p.user.Id, wendao.SaveKey)
		require.NoError(t, err)
		replayed := p.ok(http.MethodPost, steleActionPath, yesterday)
		assert.Equal(t, true, replayed["replayed"])
		assert.Equal(t, original["stele_cipher_result"], replayed["stele_cipher_result"])
		assert.Equal(t, original["events"], replayed["events"])
		assert.Equal(t, open, replayed["hero"].(map[string]any)["stele_cipher"])
		conflict := i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoRequestReused)
		changed := maps.Clone(yesterday)
		changed["guess"] = [4]int{answer[1], answer[0], answer[2], answer[3]}
		assert.Equal(t, conflict, p.fails(http.MethodPost, steleActionPath, changed))
		assert.Equal(t, conflict, p.fails(http.MethodPost, steleActionPath, map[string]any{"action": "sync", "request_id": "yesterday"}))
		assert.Equal(t, conflict, p.fails(http.MethodPost, steleActionPath, map[string]any{"action": "sync", "request_id": "today"}))
		after, err := model.GetGameSave(p.user.Id, wendao.SaveKey)
		require.NoError(t, err)
		assert.Equal(t, before, after)
	}
}
