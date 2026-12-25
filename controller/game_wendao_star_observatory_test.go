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

const heroActionPath = "/api/game/wendao/hero/action"
const starPath = "/api/game/wendao/world/star-observatory"

type starPlayer struct {
	*gamePlayer
	at    time.Time
	day   string
	stars [3]int
	empty []int
}

func (p starPlayer) probe(id string, cell int) map[string]any {
	return map[string]any{"request_id": id, "expected_day": p.day, "cell": cell}
}

func newStarPlayer(t *testing.T) starPlayer {
	t.Helper()
	require.NoError(t, i18n.Init())
	p := newGameTestEnv(t, sectSettings()).player(0, gameTestIpA)
	at := time.Date(2024, 1, 2, 7, 59, 59, 0, time.FixedZone("UTC+8", 8*3600))
	old := wendaoNow
	wendaoNow = func() time.Time { return at }
	t.Cleanup(func() { wendaoNow = old })
	day := at.UTC().Format(time.DateOnly)
	data := p.ok(http.MethodPost, heroActionPath, map[string]any{"action": "create", "class": dungeon.ClassWarrior})
	v := starBoard(t, data)
	assert.Equal(t, day, v["day"])
	assert.Equal(t, []any{}, v["attempts"])
	assert.Len(t, v["row_counts"], 3)
	assert.Len(t, v["col_counts"], 3)
	assert.Len(t, v["milestones"], 4)
	// 独立副本走完一轮，测试通过公开结算选择主星和空格。
	s := saveOf(t, p)
	f := starPlayer{gamePlayer: p, at: at, day: day}
	for i := range 4 {
		_, err := s.HeroApply(wendao.HeroAction{Type: "star_observatory", UserID: p.user.Id, Cell: &i,
			ExpectedDay: day, RequestId: strconv.Itoa(i)}, at.Unix(), model.GameCenterDay(at), 0)
		require.NoError(t, err)
		board := s.StarObservatoryView(p.user.Id, at.Unix())
		if board.Done {
			require.NotNil(t, board.Stars)
			f.stars = *board.Stars
			break
		}
	}
	for cell := range 9 {
		if !slices.Contains(f.stars[:], cell) {
			f.empty = append(f.empty, cell)
		}
	}
	require.Len(t, f.empty, 6)
	return f
}

func starBoard(t *testing.T, data map[string]any) map[string]any {
	t.Helper()
	hero, ok := data["hero"].(map[string]any)
	require.True(t, ok)
	view, ok := hero["star_observatory"].(map[string]any)
	require.True(t, ok)
	raw, err := common.Marshal(data)
	require.NoError(t, err)
	for _, private := range []string{`"seed"`, `"request_id"`, "star_observatory_archive", "star_observatory_events", `"receipts"`} {
		assert.NotContains(t, string(raw), private)
	}
	for _, value := range []any{view, data["star_observatory_result"]} {
		board, ok := value.(map[string]any)
		if !ok || board["done"] == true {
			continue
		}
		for k := range board {
			assert.Contains(t, []string{"day", "row_counts", "col_counts", "attempts", "hits", "done", "full", "solves", "milestones"}, k)
		}
		for _, a := range board["attempts"].([]any) {
			clue := a.(map[string]any)
			keys := []string{"cell", "hit", "line_hint"}
			if clue["hit"] == false {
				keys = append(keys, "nearest_dist")
				assert.Positive(t, clue["nearest_dist"])
			}
			assert.ElementsMatch(t, keys, slices.Collect(maps.Keys(clue)))
		}
	}
	return view
}

func TestWendaoStarObservatoryViewsAndReceipts(t *testing.T) {
	p := newStarPlayer(t)
	p.ok(http.MethodPost, heroActionPath, map[string]any{"action": "sync"})
	editWendao(t, p.gamePlayer, func(s *wendao.Save) {
		s.Rift.Crystals, s.Rift.Earned, s.Rift.Runs = 13, 20, 1
		s.AbyssLoot = wendao.LootDay{Day: p.day, Runs: 1}
		s.RiftHistory = []wendao.RiftRecord{{At: p.at.Unix() - 20, Class: dungeon.ClassWarrior, Floor: 1, Cleared: 4, Crystals: 20}}
	})
	before := saveOf(t, p.gamePlayer)
	first := p.probe("first", p.empty[0])
	start := p.ok(http.MethodPost, starPath, first)
	open := starBoard(t, start)
	require.Len(t, open["attempts"], 1)
	assert.EqualValues(t, 0, open["hits"])
	assert.Equal(t, open["attempts"], start["star_observatory_result"].(map[string]any)["attempts"])
	paths := []string{"/api/game/wendao/hero", travelBase, travelBase + "?summary=1", travelBase + "?view=summary"}
	for _, path := range paths {
		assert.Equal(t, open, starBoard(t, p.ok(http.MethodGet, path, nil)))
	}
	retry := map[string]any{"request_id": "first", "expected_day": p.day, "row": p.empty[0] / 3, "col": p.empty[0] % 3}
	replayed := p.ok(http.MethodPost, starPath, retry)
	assert.Equal(t, true, replayed["replayed"])
	assert.Equal(t, start["star_observatory_result"], replayed["star_observatory_result"])
	assert.Equal(t, start["events"], replayed["events"])
	conflict := i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoRequestReused)
	assert.Equal(t, conflict, p.fails(http.MethodPost, starPath, p.probe("first", p.stars[0])))
	assert.Equal(t, conflict, p.fails(http.MethodPost, heroActionPath, map[string]any{"request_id": "first", "action": "sync"}))
	stale := i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState)
	assert.Equal(t, stale, p.fails(http.MethodPost, starPath, p.probe("dupe", p.empty[0])))
	var final map[string]any
	for i, star := range p.stars {
		final = p.ok(http.MethodPost, starPath, p.probe(strconv.Itoa(i), star))
		v := starBoard(t, final)
		assert.EqualValues(t, i+1, v["hits"])
		assert.Equal(t, i == 2, v["done"])
	}
	done := starBoard(t, final)
	assert.Len(t, done["stars"], 3)
	assert.EqualValues(t, 1, done["solves"])
	assert.Equal(t, map[string]any{"stone": float64(68), "exp": float64(50)}, done["reward"])
	for _, path := range paths {
		assert.Equal(t, done, starBoard(t, p.ok(http.MethodGet, path, nil)))
	}
	after := saveOf(t, p.gamePlayer)
	assert.Equal(t, before.Sect.Res.Stone+68, after.Sect.Res.Stone)
	assert.Equal(t, before.Hero.Exp+50, after.Hero.Exp)
	assert.Equal(t, before.Sect.Rng, after.Sect.Rng)
	assert.Equal(t, before.Rift, after.Rift)
	assert.Equal(t, before.AbyssLoot, after.AbyssLoot)
	assert.Equal(t, before.RiftHistory, after.RiftHistory)
	assert.Nil(t, after.Receipt("dupe"))
	replayed = p.ok(http.MethodPost, starPath, first)
	assert.Equal(t, done, starBoard(t, replayed))
	assert.Equal(t, start["star_observatory_result"], replayed["star_observatory_result"])
	assert.Equal(t, start["events"], replayed["events"])
	crossMidnightOnSaveLock(t, p.env, p.at)
	assert.Equal(t, stale, p.fails(http.MethodPost, starPath, p.probe("late", p.empty[1])))
	replayed = p.ok(http.MethodPost, starPath, p.probe("2", p.stars[2]))
	next := starBoard(t, replayed)
	assert.Equal(t, "2024-01-02", next["day"])
	assert.Empty(t, next["attempts"])
	assert.Equal(t, final["star_observatory_result"], replayed["star_observatory_result"])
	assert.Equal(t, after, saveOf(t, p.gamePlayer))
	assert.Zero(t, p.balance())
	var logs int64
	require.NoError(t, p.env.db.Model(&model.GameCoinLog{}).Where("user_id = ?", p.user.Id).Count(&logs).Error)
	assert.Zero(t, logs)
}

func TestWendaoStarObservatoryStrictBeforeReplay(t *testing.T) {
	p := newStarPlayer(t)
	body := p.probe("same", 0)
	p.ok(http.MethodPost, starPath, body)
	before, err := model.GetGameSave(p.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	invalid := i18n.Translate(i18n.LangEn, i18n.MsgInvalidParams)
	for field, values := range map[string][]any{
		"cell":         {nil, false, "0", -1, 9, 0.2, []int{0}},
		"request_id":   {nil, "", "  ", " same", "a\u0000", strings.Repeat("字", 22)},
		"expected_day": {nil, "", "2024-02-31", "2024-1-1"},
		"seed":         {0}, "action": {"star_observatory"}, "Cell": {0}, "row": {0, nil}, "col": {0},
	} {
		for _, v := range values {
			bad := maps.Clone(body)
			bad[field] = v
			assert.Equal(t, invalid, p.fails(http.MethodPost, starPath, bad), "%s=%v", field, v)
		}
	}
	for field := range body {
		bad := maps.Clone(body)
		delete(bad, field)
		assert.Equal(t, invalid, p.fails(http.MethodPost, starPath, bad))
	}
	for _, name := range []string{"action", "type"} {
		bad := maps.Clone(body)
		bad[name] = "star_observatory"
		assert.Equal(t, invalid, p.fails(http.MethodPost, heroActionPath, bad))
	}
	const base = `{"request_id":"same","expected_day":"2024-01-01",`
	rawBodies := []string{"", "null", "[]", "false", "0", `[{"cell":0}]`}
	for _, suffix := range []string{
		`"cell":0,"cell":null}`, `"cell":null,"cell":0}`, `"cell":0,"request_id":null}`,
		`"cell":0,"expected_day":null}`, `"col":0,"row":0,"c\u006fl":0}`, `"cell":0,"\u0043ell":0}`,
		`"cell":0.0}`, `"cell":1e0}`, `"cell":18446744073709551616}`, `"cell":0}` + "\x00",
		`"cell":0,"ce\u006cl":0}`, `"cell":0,"request_id":"same"}`, `"cell":0,"expected_day":"2024-01-01"}`,
		`"row":0,"row":0,"col":0}`, `"row":0,"col":null}`, `"row":0,"col":3}`, `"row":-1,"col":0}`,
		`"row":0}`, `"row":0,"col":0,"cell":0}`, `"cell":0} {}`, `"cell":0}null`, `"cell":0}x`,
		`"cell":0}` + strings.Repeat(" ", gameRequestMaxBytes),
	} {
		rawBodies = append(rawBodies, base+suffix)
	}
	for _, raw := range rawBodies {
		req := httptest.NewRequest(http.MethodPost, starPath, strings.NewReader(raw))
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

func TestWendaoStarObservatoryConcurrentProbesAndPayout(t *testing.T) {
	p := newStarPlayer(t)
	before := saveOf(t, p.gamePlayer)
	for i, star := range p.stars {
		body := p.probe(strconv.Itoa(i), star)
		responses := concurrentWendaoRequests(t, p.gamePlayer, starPath, 8, body, body, body, body, body, body, body, body)
		var original map[string]any
		accepted := 0
		for _, reply := range responses {
			require.Equal(t, true, reply["success"], "%v", reply["message"])
			data := reply["data"].(map[string]any)
			require.Contains(t, data, "star_observatory_result")
			require.NotEmpty(t, data["events"])
			if original == nil {
				original = data
			}
			assert.Equal(t, original["star_observatory_result"], data["star_observatory_result"])
			assert.Equal(t, original["events"], data["events"])
			if data["replayed"] != true {
				accepted++
			}
			v := starBoard(t, data)
			assert.EqualValues(t, i+1, v["hits"])
			assert.Equal(t, i == 2, v["done"])
		}
		assert.Equal(t, 1, accepted)
	}
	after := saveOf(t, p.gamePlayer)
	assert.Len(t, after.Hero.StarObservatory.Attempts, 3)
	assert.Len(t, after.Receipts, 3)
	assert.Equal(t, 1, after.Hero.StarObservatory.Solves)
	assert.Equal(t, before.Sect.Res.Stone+68, after.Sect.Res.Stone)
	assert.Equal(t, before.Hero.Exp+50, after.Hero.Exp)
}

func TestWendaoStarObservatoryConcurrentDistinctProbes(t *testing.T) {
	p := newStarPlayer(t)
	before := saveOf(t, p.gamePlayer)
	// 六处空格加两颗星，任意先后次序都要恰好四次结案。
	var bodies []map[string]any
	for _, cell := range append(p.empty, p.stars[:2]...) {
		bodies = append(bodies, p.probe("distinct-"+strconv.Itoa(cell), cell))
	}
	var lengths []int
	for _, reply := range concurrentWendaoRequests(t, p.gamePlayer, starPath, 8, bodies...) {
		if reply["success"] != true {
			assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState), reply["message"])
			continue
		}
		data := reply["data"].(map[string]any)
		v := starBoard(t, data)
		n := len(v["attempts"].([]any))
		lengths = append(lengths, n)
		assert.Equal(t, n == 4, v["done"])
		assert.Equal(t, v["attempts"], data["star_observatory_result"].(map[string]any)["attempts"])
	}
	require.ElementsMatch(t, []int{1, 2, 3, 4}, lengths)
	after := saveOf(t, p.gamePlayer)
	require.Len(t, after.Hero.StarObservatory.Attempts, 4)
	require.Len(t, after.Receipts, 4)
	require.NotNil(t, after.Hero.StarObservatory.Reward)
	assert.Equal(t, before.Sect.Res.Stone+after.Hero.StarObservatory.Reward.Stone, after.Sect.Res.Stone)
	assert.Equal(t, before.Hero.Exp+after.Hero.StarObservatory.Reward.Exp, after.Hero.Exp)
	assert.Equal(t, before.Rift, after.Rift)
	assert.Equal(t, before.AbyssLoot, after.AbyssLoot)
	assert.Zero(t, p.balance())
}

func TestWendaoStarObservatoryLastAttemptAndFullStock(t *testing.T) {
	p := newStarPlayer(t)
	for i, cell := range p.empty[:3] {
		p.ok(http.MethodPost, starPath, p.probe(strconv.Itoa(i), cell))
	}
	editWendao(t, p.gamePlayer, func(s *wendao.Save) { s.Sect.Res.Stone = math.MaxInt })
	before := saveOf(t, p.gamePlayer)
	hit, miss := p.probe("hit", p.stars[0]), p.probe("miss", p.empty[3])
	for _, body := range []map[string]any{hit, miss} {
		assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameShopItemLimit), p.fails(http.MethodPost, starPath, body))
	}
	assert.Equal(t, before, saveOf(t, p.gamePlayer))
	editWendao(t, p.gamePlayer, func(s *wendao.Save) { s.Sect.Res.Stone = 0 })
	winners := 0
	bodies := []map[string]any{hit, miss}
	for i := range 6 {
		bodies = append(bodies, p.probe("rival"+strconv.Itoa(i), i))
	}
	for _, reply := range concurrentWendaoRequests(t, p.gamePlayer, starPath, 8, bodies...) {
		if reply["success"] == true {
			winners++
			v := starBoard(t, reply["data"].(map[string]any))
			assert.Equal(t, true, v["done"])
			assert.Len(t, v["attempts"], 4)
			assert.Len(t, v["stars"], 3)
		} else {
			assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState), reply["message"])
		}
	}
	require.Equal(t, 1, winners)
	after := saveOf(t, p.gamePlayer)
	require.Len(t, after.Receipts, 4)
	assert.Equal(t, after.Hero.StarObservatory.Reward.Stone, after.Sect.Res.Stone)
	assert.Equal(t, before.Hero.Exp+after.Hero.StarObservatory.Reward.Exp, after.Hero.Exp)
}

func TestWendaoStarObservatoryArchiveAndCorruption(t *testing.T) {
	p := newStarPlayer(t)
	first := p.probe("first", p.empty[0])
	open := p.ok(http.MethodPost, starPath, first)
	editWendao(t, p.gamePlayer, func(s *wendao.Save) {
		for i := range wendao.ReceiptKeep {
			require.NoError(t, s.Admit(strconv.Itoa(i), "other", p.at.Unix()))
		}
	})
	retry := p.ok(http.MethodPost, starPath, first)
	assert.Equal(t, true, retry["replayed"])
	assert.Equal(t, open["star_observatory_result"], retry["star_observatory_result"])
	next := p.at.Add(24 * time.Hour)
	wendaoNow = func() time.Time { return next }
	today := p.probe("today", 0)
	today["expected_day"] = "2024-01-02"
	fresh := starBoard(t, p.ok(http.MethodPost, starPath, today))
	retry = p.ok(http.MethodPost, starPath, first)
	assert.Equal(t, fresh, starBoard(t, retry))
	assert.Equal(t, open["star_observatory_result"], retry["star_observatory_result"])
	assert.Equal(t, open["events"], retry["events"])
	wendaoNow = func() time.Time { return p.at }
	retry = p.ok(http.MethodPost, starPath, today)
	assert.NotContains(t, retry["hero"], "star_observatory")
	assert.NotContains(t, retry, "star_observatory_result")
	assert.Empty(t, retry["events"])
	wendaoNow = func() time.Time { return next }
	editWendao(t, p.gamePlayer, func(s *wendao.Save) {
		s.Receipt("today").StarObservatoryEvents = []wendao.Ev{{K: "secret", S: "hidden"}}
	})
	retry = p.ok(http.MethodPost, starPath, today)
	assert.NotContains(t, retry, "star_observatory_result")
	assert.Empty(t, retry["events"])
	editWendao(t, p.gamePlayer, func(s *wendao.Save) {
		s.Hero.StarObservatory.Reward = &wendao.StarObservatoryReward{Stone: 68, Exp: 50}
	})
	retry = p.ok(http.MethodPost, starPath, today)
	assert.NotContains(t, retry["hero"], "star_observatory")
	assert.NotContains(t, retry, "star_observatory_result")
	assert.Nil(t, p.ok(http.MethodGet, travelBase+"?summary=1", nil)["hero"].(map[string]any)["star_observatory"])
}

func TestWendaoStarObservatoryFullStockConcealsThirdStar(t *testing.T) {
	p := newStarPlayer(t)
	for i, cell := range p.stars[:2] {
		p.ok(http.MethodPost, starPath, p.probe(strconv.Itoa(i), cell))
	}
	editWendao(t, p.gamePlayer, func(s *wendao.Save) { s.Sect.Res.Stone = math.MaxInt })
	before := saveOf(t, p.gamePlayer)
	hit := p.probe("retry", p.stars[2])
	denied := p.call(http.MethodPost, starPath, hit)
	require.Equal(t, false, denied["success"])
	assert.Empty(t, denied["data"])
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameShopItemLimit), denied["message"])
	for _, cell := range p.empty {
		assert.Equal(t, denied, p.call(http.MethodPost, starPath, p.probe("retry", cell)))
	}
	assert.Equal(t, before, saveOf(t, p.gamePlayer))
	editWendao(t, p.gamePlayer, func(s *wendao.Save) { s.Sect.Res.Stone-- })
	win := p.ok(http.MethodPost, starPath, hit)
	v := starBoard(t, win)
	require.Equal(t, true, v["done"])
	assert.Equal(t, map[string]any{"stone": float64(1), "exp": float64(50), "capped": true}, v["reward"])
	retry := p.ok(http.MethodPost, starPath, hit)
	assert.Equal(t, true, retry["replayed"])
	assert.Equal(t, win["star_observatory_result"], retry["star_observatory_result"])
	assert.Equal(t, win["events"], retry["events"])
	after := saveOf(t, p.gamePlayer)
	assert.Equal(t, math.MaxInt, after.Sect.Res.Stone)
	assert.Equal(t, before.Hero.Exp+50, after.Hero.Exp)
}

func TestWendaoStarObservatoryBrokenSaveHidesAllViews(t *testing.T) {
	p := newStarPlayer(t)
	var last map[string]any
	for i, cell := range []int{0, p.stars[1], p.empty[1], p.empty[2]} {
		last = p.probe(strconv.Itoa(i), cell)
		p.ok(http.MethodPost, starPath, last)
	}
	_, err := model.UpdateGameSave(p.user.Id, wendao.SaveKey, func(raw string) (string, error) {
		start := strings.Index(raw, `"star_observatory":{`)
		if start < 0 {
			return "", wendao.ErrStaleState
		}
		return raw[:start] + strings.Replace(raw[start:], `"cell":0,`, "", 1), nil
	})
	require.NoError(t, err)
	for _, path := range []string{"/api/game/wendao/hero", travelBase, travelBase + "?summary=1", travelBase + "?view=summary", starPath} {
		var response map[string]any
		if path == starPath {
			response = p.ok(http.MethodPost, path, last)
			assert.Equal(t, true, response["replayed"])
			assert.Empty(t, response["events"])
			assert.NotContains(t, response, "star_observatory_result")
		} else {
			response = p.ok(http.MethodGet, path, nil)
		}
		assert.Nil(t, response["hero"].(map[string]any)["star_observatory"])
		raw, err := common.Marshal(response)
		require.NoError(t, err)
		for _, key := range []string{`"seed"`, `"stars"`, `"star_observatory_archive"`, `"receipts"`} {
			assert.NotContains(t, string(raw), key, path)
		}
	}
}
