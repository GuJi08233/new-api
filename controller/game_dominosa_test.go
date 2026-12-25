package controller

import (
	"database/sql"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"sync"
	"testing"
	"testing/synctest"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/dominosa"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const dominosaPath = "/api/game/dominosa"
const dominosaFinish = dominosaPath + "/finish"
const dominosaSubmit = dominosaPath + "/submit"

func dominosaEnv(t *testing.T) *gameTestEnv {
	t.Helper()
	require.NoError(t, i18n.Init())
	return newGameTestEnv(t, gameSetting(func(s *operation_setting.GameSetting) {
		s.Dominosa.Enabled = true
	}))
}

func dominosaAnswer(t *testing.T, player *gamePlayer, level int) map[string]any {
	t.Helper()
	view := player.ok(http.MethodPost, dominosaPath+"/start", map[string]int{"level": level})
	id := int(view["session_id"].(float64))
	session, err := model.GetUserGameSession(player.user.Id, gameDominosa, id)
	require.NoError(t, err)
	_, pairs, err := dominosa.Generate(level, uint32(session.Seed))
	require.NoError(t, err)
	return map[string]any{"session_id": id, "pairs": pairs}
}

func TestGameDominosaDisabled(t *testing.T) {
	require.NoError(t, i18n.Init())
	player := newGameTestEnv(t, gameSetting(nil)).player(0, gameTestIpA)
	player.fails(http.MethodGet, dominosaPath, nil)
	player.fails(http.MethodGet, dominosaPath+"/state", nil)
	player.fails(http.MethodPost, dominosaSubmit, nil)
	player.fails(http.MethodPost, dominosaPath+"/start", map[string]int{"level": 1})
	assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGamePlayDisabled), player.fails(http.MethodPost, dominosaFinish, nil))
}

func TestDominosaPublicCluesOnly(t *testing.T) {
	env := dominosaEnv(t)
	for _, path := range []string{dominosaPath + "/start", dominosaPath + "/state", dominosaSubmit, dominosaFinish} {
		method := http.MethodPost
		if path == dominosaPath+"/state" {
			method = http.MethodGet
		}
		rec := httptest.NewRecorder()
		env.router.ServeHTTP(rec, httptest.NewRequest(method, path, nil))
		require.Equal(t, http.StatusUnauthorized, rec.Code, path)
	}
	p := env.player(0, gameTestIpA)
	info := p.ok(http.MethodGet, dominosaPath, nil)
	assert.Equal(t, "skill", info["kind"])
	keys := make([]string, 0, len(info))
	for key := range info {
		keys = append(keys, key)
	}
	assert.ElementsMatch(t, []string{"key", "kind", "levels", "rule", "free_daily_limit", "progress", "best_score", "game_day", "server_time", "day_ends_at", "enabled", "balance", "symbol", "play_turnstile"}, keys)
	assert.Equal(t, []any{
		map[string]any{"level": 1.0, "n": 3.0, "rows": 4.0, "cols": 5.0},
		map[string]any{"level": 2.0, "n": 4.0, "rows": 5.0, "cols": 6.0},
		map[string]any{"level": 3.0, "n": 5.0, "rows": 6.0, "cols": 7.0},
	}, info["levels"])
	assert.EqualValues(t, 180, info["rule"].(map[string]any)["min_seconds_per_coin"])
	assert.Nil(t, p.ok(http.MethodGet, dominosaPath+"/state", nil)["session"])
	for d := 1; d <= 3; d++ {
		start := p.send(http.MethodPost, dominosaPath+"/start", map[string]int{"level": d})
		session, err := model.GetPlayingGameSession(p.user.Id, gameDominosa)
		require.NoError(t, err)
		require.NotNil(t, session)
		board, pairs, err := dominosa.Generate(d, uint32(session.Seed))
		require.NoError(t, err)
		visible := map[string]any{
			"session_id": session.Id, "rows": board.Rows, "cols": board.Cols, "grid": board.Grid,
			"level": d, "n": board.N,
		}
		// Future private fields must not turn into response fields on resume.
		var stored map[string]json.RawMessage
		require.NoError(t, common.UnmarshalJsonStr(session.State, &stored))
		assert.NotContains(t, stored, "solution")
		assert.NotContains(t, stored, "seed")
		stored["solution"], err = common.Marshal(pairs)
		require.NoError(t, err)
		stored["seed"], err = common.Marshal(session.Seed)
		require.NoError(t, err)
		private, err := common.Marshal(stored)
		require.NoError(t, err)
		require.NoError(t, model.DB.Model(session).Update("state", string(private)).Error)
		state := p.send(http.MethodGet, dominosaPath+"/state", nil)
		for response, want := range map[*httptest.ResponseRecorder]any{start: visible, state: map[string]any{"session": visible}} {
			expected, err := common.Marshal(map[string]any{"success": true, "message": "", "data": want})
			require.NoError(t, err)
			assert.JSONEq(t, string(expected), response.Body.String())
			assert.Equal(t, "no-store", response.Header().Get("Cache-Control"))
		}
	}
}

// The standard fixture marshals request bodies, which cannot represent
// duplicate keys, broken arrays or trailing documents.
func rejectDominosaJSON(t *testing.T, p *gamePlayer, path, raw, message string) {
	t.Helper()
	req := httptest.NewRequest(http.MethodPost, dominosaPath+path, strings.NewReader(raw))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("New-Api-User", strconv.Itoa(p.user.Id))
	req.Header.Set("X-Forwarded-For", p.ip)
	for _, cookie := range p.cookies {
		req.AddCookie(cookie)
	}
	rec := httptest.NewRecorder()
	p.env.router.ServeHTTP(rec, req)
	var result map[string]any
	require.Equal(t, http.StatusOK, rec.Code, raw)
	require.NoError(t, common.Unmarshal(rec.Body.Bytes(), &result))
	assert.Nil(t, result["data"], raw)
	require.Equal(t, false, result["success"], raw)
	assert.Equal(t, message, result["message"], raw)
}

func TestDominosaStrictRequests(t *testing.T) {
	env := dominosaEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		for _, raw := range []string{
			"null", "{}", `{"level":null}`, `{"level":0}`, `{"level":4}`, `{"level":1.5}`,
			`{"level":"2"}`, `{"Level":2}`, `{"level":1,"level":2}`, `{"le\u0076el":1,"level":2}`,
			`{"level":2,"seed":42}`, `{"level":2}{}`, `{"level":2}` + strings.Repeat(" ", gameRequestMaxBytes),
		} {
			rejectDominosaJSON(t, p, "/start", raw, i18n.Translate(i18n.DefaultLang, i18n.MsgInvalidParams))
		}
		body := dominosaAnswer(t, p, 3)
		time.Sleep(180 * time.Second)
		pairs := body["pairs"].([][]int)
		data, err := common.Marshal(pairs)
		require.NoError(t, err)
		prefix := fmt.Sprintf(`{"session_id":%d,`, body["session_id"])
		wire := prefix + `"pairs":` + string(data) + "}"
		invalid := i18n.Translate(i18n.DefaultLang, i18n.MsgGameReplayInvalid)
		for _, raw := range []string{
			wire + "{}", wire + "x", wire + "\x00", wire + strings.Repeat(" ", gameRequestMaxBytes), wire[:len(wire)-2],
			prefix + `"pairs":[` + strings.Repeat("[],", 3000) + `[]]}`,
			prefix + `"pairs":[[` + strings.Repeat("0,", 4000) + `0]]}`,
			prefix + `"pairs":null}`, prefix + `"pairs":[null]}`, prefix + `"pairs":[]}`,
			strings.Replace(wire, `"pairs":`, `"pa\u0069rs":[],"pairs":`, 1),
			strings.Replace(wire, `"pairs":`, `"Pairs":`, 1),
			strings.Replace(wire, `"pairs":`, `"pairs":[],"pairs":`, 1),
			strings.Replace(wire, `"session_id":`, `"session_id":1,"session_id":`, 1),
		} {
			rejectDominosaJSON(t, p, "/finish", raw, invalid)
		}
		// Both submission aliases share the same 20 requests/minute window.
		time.Sleep(61 * time.Second)
		for _, extra := range []string{
			`"level":3`, `"n":5`, `"rows":6`, `"cols":7`, `"elapsed":999`,
			`"session_\u0069d":1`, `"grid":null`, `"solution":[]`, `"seed":0`, `"detail":{}`,
		} {
			rejectDominosaJSON(t, p, "/submit", wire[:len(wire)-1]+","+extra+"}", invalid)
		}
		time.Sleep(61 * time.Second)
		for _, id := range []string{"null", "0", "-0", "-1", "1.5", "1e0", "18446744073709551616"} {
			rejectDominosaJSON(t, p, "/submit", `{"session_id":`+id+`,"pairs":`+string(data)+"}", invalid)
		}
		for _, cell := range []string{"null", "false", "-1", "-0", "0.0", "0e0", "0.5", `"0"`, "{}", "[0]", "0,0"} {
			rejectDominosaJSON(t, p, "/finish", prefix+`"pairs":`+strings.Replace(string(data), "0", cell, 1)+"}", invalid)
		}
		time.Sleep(61 * time.Second)
		for _, bad := range []any{
			pairs[:20], append(pairs, pairs[0]), append(pairs[:20:20], pairs[0]), pairs[0],
			append([][]int{nil}, pairs[1:]...), append([][]int{pairs[0][:3]}, pairs[1:]...),
			append([][]int{{0, 0, 1, 1}}, pairs[1:]...), append([][]int{{0, 0, 0, 2}}, pairs[1:]...),
			append([][]int{{5, 0, 6, 0}}, pairs[1:]...), append([][]int{{0, 6, 0, 7}}, pairs[1:]...),
		} {
			assert.Equal(t, invalid, p.fails(http.MethodPost, dominosaSubmit, map[string]any{"session_id": body["session_id"], "pairs": bad}))
		}
		assert.Zero(t, p.balance())
		assert.NotNil(t, p.ok(http.MethodGet, dominosaPath+"/state", nil)["session"])
		receipt := p.ok(http.MethodPost, dominosaSubmit, body)
		assert.EqualValues(t, 1, receipt["reward"])
		assert.Equal(t, receipt, p.ok(http.MethodPost, dominosaFinish, body))
		assert.Nil(t, p.ok(http.MethodGet, dominosaPath+"/state", nil)["session"])
		rejectDominosaJSON(t, p, "/finish", prefix+`"pairs":`+strings.Replace(string(data), "0", "null", 1)+"}", invalid)
	})
}

func TestDominosaServerClock(t *testing.T) {
	env := dominosaEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		time.Sleep(900 * time.Millisecond)
		for i, minTime := range []time.Duration{10 * time.Second, 15 * time.Second, 21 * time.Second} {
			body := dominosaAnswer(t, p, i+1)
			time.Sleep(minTime - time.Nanosecond)
			assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameReplayInvalid), p.fails(http.MethodPost, dominosaFinish, body))
			time.Sleep(time.Nanosecond)
			got := p.ok(http.MethodPost, dominosaFinish, body)
			assert.EqualValues(t, i+1, got["score"])
			assert.Zero(t, got["reward"])
		}
		other := env.player(0, gameTestIpB)
		body := dominosaAnswer(t, other, 2)
		time.Sleep(180*time.Second - time.Nanosecond)
		got := other.ok(http.MethodPost, dominosaFinish, body)
		assert.Zero(t, got["reward"])
		assert.EqualValues(t, 179, got["progress"].(map[string]any)["seconds_today"])
		assert.Equal(t, model.GameRewardLimitedByTime, got["limited_by"])
		time.Sleep(time.Second)
		assert.Equal(t, got, other.ok(http.MethodPost, dominosaFinish, body))
		assert.Zero(t, other.balance())
	})
}

func TestDominosaSubmitReceiptIsPublicEvenAfterExpiry(t *testing.T) {
	env := dominosaEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		time.Sleep(987 * time.Millisecond)
		body := dominosaAnswer(t, p, 2)
		time.Sleep(180 * time.Second)
		first := p.send(http.MethodPost, dominosaSubmit, body)
		assert.Equal(t, "no-store", first.Header().Get("Cache-Control"))
		var response struct {
			Success bool           `json:"success"`
			Data    map[string]any `json:"data"`
		}
		require.NoError(t, common.Unmarshal(first.Body.Bytes(), &response))
		require.True(t, response.Success)
		data := response.Data
		assert.Len(t, data, 9)
		assert.NotContains(t, data, "detail")
		assert.EqualValues(t, body["session_id"], data["session_id"])
		assert.EqualValues(t, 2, data["score"])
		assert.EqualValues(t, 2, data["best_score"])
		assert.EqualValues(t, 1, data["reward"])
		assert.EqualValues(t, 1, data["balance"])
		assert.Equal(t, "", data["limited_by"])
		assert.Contains(t, data, "free_daily_limit")

		assert.Equal(t, map[string]any{
			"daily_rewards": 1.0, "min_seconds_per_coin": 180.0,
			"tiers": []any{map[string]any{"score": 2.0, "coins": 1.0}},
		}, data["rule"])
		assert.Equal(t, map[string]any{
			"plays_today": 1.0, "rewards_today": 1.0, "ip_rewards_today": 1.0,
			"earned_today": 1.0, "free_earned_today": 1.0, "ip_free_earned_today": 1.0,
			"seconds_today": 180.0, "pending_reward": 0.0,
		}, data["progress"])

		require.NoError(t, env.db.Model(&model.GameSession{}).Where("id = ?", body["session_id"]).
			Update("detail", `{"seed":99,"solution":[1],"started_at_ns":42}`).Error)
		time.Sleep(skillSessionTTL * time.Second)
		assert.Equal(t, data, p.ok(http.MethodPost, dominosaFinish, body))
		for _, pair := range body["pairs"].([][]int) {
			pair[0], pair[1], pair[2], pair[3] = pair[2], pair[3], pair[0], pair[1]
		}
		assert.Equal(t, data, p.ok(http.MethodPost, dominosaSubmit, body))
		body["pairs"].([][]int)[0][0] = -1
		assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameReplayInvalid), p.fails(http.MethodPost, dominosaSubmit, body))
		assert.Equal(t, 1.0, p.balance())
	})
}

func TestDominosaUnstartedSupersededAndExpired(t *testing.T) {
	env := dominosaEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p, other := env.player(0, gameTestIpA), env.player(0, gameTestIpB)
		missing := i18n.Translate(i18n.DefaultLang, i18n.MsgGameSessionNotFound)
		_, pairs, err := dominosa.Generate(1, 42)
		require.NoError(t, err)
		assert.Equal(t, missing, p.fails(http.MethodPost, dominosaFinish, map[string]any{"session_id": 1, "pairs": pairs}))
		old := dominosaAnswer(t, p, 1)
		current := dominosaAnswer(t, p, 2)
		atLimit := dominosaAnswer(t, other, 1)
		time.Sleep(skillSessionTTL * time.Second)
		assert.Equal(t, missing, p.fails(http.MethodPost, dominosaFinish, old))
		assert.Equal(t, missing, other.fails(http.MethodPost, dominosaFinish, current))
		got := other.ok(http.MethodPost, dominosaFinish, atLimit)
		assert.EqualValues(t, 300, got["progress"].(map[string]any)["seconds_today"])
		assert.NotNil(t, p.ok(http.MethodGet, dominosaPath+"/state", nil)["session"])
		time.Sleep(time.Nanosecond)
		assert.Nil(t, p.ok(http.MethodGet, dominosaPath+"/state", nil)["session"])
		assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameSessionExpired), p.fails(http.MethodPost, dominosaFinish, current))
		assert.Zero(t, p.balance())
	})
}

func dominosaWAL(t *testing.T, env *gameTestEnv) {
	t.Helper()
	// Give every request an independent WAL connection. Configure the
	// busy timeout on each connection before releasing it to the pool.
	db, err := env.db.DB()
	require.NoError(t, err)
	db.SetMaxOpenConns(8)
	db.SetMaxIdleConns(8)
	var mode string
	require.NoError(t, db.QueryRow("PRAGMA journal_mode = WAL").Scan(&mode))
	require.Equal(t, "wal", mode)
	var conns []*sql.Conn
	for range 8 {
		conn, err := db.Conn(t.Context())
		require.NoError(t, err)
		_, err = conn.ExecContext(t.Context(), "PRAGMA busy_timeout = 5000")
		require.NoError(t, err)
		conns = append(conns, conn)
	}
	for _, conn := range conns {
		require.NoError(t, conn.Close())
	}
}

func TestDominosaConcurrentStarts(t *testing.T) {
	env := dominosaEnv(t)
	dominosaWAL(t, env)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		var results [8]map[string]any
		var wg sync.WaitGroup
		start := make(chan struct{})
		for i := range results {
			wg.Go(func() {
				<-start
				results[i] = p.call(http.MethodPost, dominosaPath+"/start", map[string]int{"level": 2})
			})
		}
		close(start)
		wg.Wait()
		rows := make(map[int]map[string]any)
		latest := 0
		for _, result := range results {
			require.Equal(t, true, result["success"], result["message"])
			board := result["data"].(map[string]any)
			id := int(board["session_id"].(float64))
			rows[id] = board
			latest = max(latest, id)
		}
		require.Len(t, rows, len(results))
		assert.Equal(t, rows[latest], p.ok(http.MethodGet, dominosaPath+"/state", nil)["session"])
		session, err := model.GetLatestGameSession(p.user.Id, gameDominosa)
		require.NoError(t, err)
		require.NotNil(t, session)
		_, pairs, err := dominosa.Generate(2, uint32(session.Seed))
		require.NoError(t, err)
		time.Sleep(180 * time.Second)
		for id := range rows {
			if id == latest {
				continue
			}
			msg := p.fails(http.MethodPost, dominosaSubmit, map[string]any{"session_id": id, "pairs": pairs})
			assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameSessionNotFound), msg)
		}
		assert.Zero(t, p.balance())
		got := p.ok(http.MethodPost, dominosaFinish, map[string]any{"session_id": latest, "pairs": pairs})
		assert.EqualValues(t, 1, got["reward"])
		assert.Nil(t, p.ok(http.MethodGet, dominosaPath+"/state", nil)["session"])
		assert.Equal(t, 1.0, p.balance())
	})
}

func TestDominosaConcurrentSettlement(t *testing.T) {
	for _, scenario := range []string{"same", "alternate", "mixed"} {
		t.Run(scenario, func(t *testing.T) {
			env := dominosaEnv(t)
			dominosaWAL(t, env)
			synctest.Test(t, func(t *testing.T) {
				player := env.player(0, gameTestIpA)
				board, pairs, err := dominosa.Generate(2, 0)
				require.NoError(t, err)
				alternate := append([][]int(nil), pairs...)
				alternate[4], alternate[5] = []int{1, 0, 1, 1}, []int{2, 0, 2, 1}
				require.True(t, dominosa.Verify(board, alternate))
				wrong := append([][]int(nil), pairs...)
				wrong[7], wrong[8] = []int{2, 2, 2, 3}, []int{3, 2, 3, 3}
				require.False(t, dominosa.Verify(board, wrong))
				state, err := common.Marshal(dominosaState{Puzzle: board, StartedAtNS: time.Now().UnixNano()})
				require.NoError(t, err)
				session, err := model.CreateGameSession(player.user.Id, gameDominosa, 0, string(state))
				require.NoError(t, err)
				time.Sleep(180 * time.Second)
				// A wrong but complete tiling must leave the live game unclaimed.
				if scenario == "mixed" {
					invalid := map[string]any{"session_id": session.Id, "pairs": wrong}
					assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameReplayInvalid), player.fails(http.MethodPost, dominosaSubmit, invalid))
					assert.Zero(t, player.balance())
					assert.NotNil(t, player.ok(http.MethodGet, dominosaPath+"/state", nil)["session"])
				}
				var receipt map[string]any
				for range 2 {
					var responses [8]map[string]any
					var wg sync.WaitGroup
					start := make(chan struct{})
					for i := range responses {
						wg.Go(func() {
							<-start
							path := []string{dominosaSubmit, dominosaFinish}[i%2]
							answer := pairs
							if scenario != "same" && i%2 == 1 {
								answer = alternate
							}
							if scenario == "mixed" && i%4 >= 2 {
								answer = wrong
							}
							responses[i] = player.call(http.MethodPost, path, map[string]any{"session_id": session.Id, "pairs": answer})
						})
					}
					close(start)
					wg.Wait()
					for i, response := range responses {
						if scenario == "mixed" && i%4 >= 2 {
							assert.Equal(t, false, response["success"])
							assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameReplayInvalid), response["message"])
							assert.Nil(t, response["data"])
							continue
						}
						require.Equal(t, true, response["success"])
						if receipt == nil {
							receipt = response["data"].(map[string]any)
							assert.EqualValues(t, 1, receipt["reward"])
							assert.NotContains(t, receipt, "detail")
							progress := receipt["progress"].(map[string]any)
							assert.EqualValues(t, 1, progress["plays_today"])
							assert.EqualValues(t, 1, progress["rewards_today"])
							assert.EqualValues(t, 180, progress["seconds_today"])
						}
						assert.Equal(t, receipt, response["data"])
					}
					assert.Equal(t, 1.0, player.balance())
				}
				next := dominosaAnswer(t, player, 2)
				// An older finished game still has a receipt, but no authority to
				// change the new round or award additional play time.
				assert.Equal(t, receipt, player.ok(http.MethodPost, dominosaSubmit, map[string]any{"session_id": session.Id, "pairs": alternate}))
				active := player.ok(http.MethodGet, dominosaPath+"/state", nil)["session"].(map[string]any)
				assert.EqualValues(t, next["session_id"], active["session_id"])
				time.Sleep(180 * time.Second)
				second := player.ok(http.MethodPost, dominosaFinish, next)
				assert.Zero(t, second["reward"])
				assert.EqualValues(t, 2, second["progress"].(map[string]any)["plays_today"])
				assert.Equal(t, 1.0, player.balance())
				var entries int64
				require.NoError(t, env.db.Model(&model.GameCoinLog{}).Where("user_id = ? AND type = ?", player.user.Id, model.GameCoinLogTypeGameReward).Count(&entries).Error)
				assert.EqualValues(t, 1, entries)
			})
		})
	}
}

func TestDominosaOlderConcurrentStartCannotResumeAfterNewerFinish(t *testing.T) {
	env := dominosaEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		old := dominosaAnswer(t, p, 2)
		// Two concurrent inserts can both survive the delete of the previous
		// playing session. Reproduce the committed rows without timing the DB.
		newer, err := model.GetPlayingGameSession(p.user.Id, gameDominosa)
		require.NoError(t, err)
		require.NotNil(t, newer)
		// Same user and seed, distinct session. The new clock must not
		// inherit even one second of the old session's 180-second budget.
		time.Sleep(time.Second)
		var state dominosaState
		require.True(t, state.load(newer))
		state.StartedAtNS = time.Now().UnixNano()
		data, err := common.Marshal(state)
		require.NoError(t, err)
		newer.Id, newer.CreatedAt, newer.State = 0, time.Now().Unix(), string(data)
		require.NoError(t, env.db.Create(newer).Error)
		require.Greater(t, newer.Id, old["session_id"].(int))
		active := p.ok(http.MethodGet, dominosaPath+"/state", nil)["session"].(map[string]any)
		assert.EqualValues(t, newer.Id, active["session_id"])
		time.Sleep(179 * time.Second)
		assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameSessionNotFound), p.fails(http.MethodPost, dominosaFinish, old))
		receipt := p.ok(http.MethodPost, dominosaSubmit, map[string]any{"session_id": newer.Id, "pairs": old["pairs"]})
		assert.EqualValues(t, 179, receipt["progress"].(map[string]any)["seconds_today"])
		assert.Zero(t, receipt["reward"])
		time.Sleep(time.Second)
		assert.Nil(t, p.ok(http.MethodGet, dominosaPath+"/state", nil)["session"])
		assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameSessionNotFound), p.fails(http.MethodPost, dominosaSubmit, old))
		assert.Zero(t, p.balance())
	})
}

func TestDominosaClockIsolationAndRestart(t *testing.T) {
	env := dominosaEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		for _, restart := range []bool{false, true} {
			time.Sleep(875 * time.Millisecond)
			body := dominosaAnswer(t, p, 2)
			session, err := model.GetLatestGameSession(p.user.Id, gameDominosa)
			require.NoError(t, err)
			require.NotNil(t, session)
			var state dominosaState
			require.NoError(t, common.UnmarshalJsonStr(session.State, &state))
			if restart {
				// Reusing an ID with a different seed must miss the old
				// process entry and start from the persisted nanoseconds.
				session.Seed ^= 1
				state.StartedAtNS += int64(250 * time.Millisecond)
				time.Sleep(250 * time.Millisecond)
			} else {
				// A wall-clock jump cannot add an hour to a live game.
				state.StartedAtNS -= int64(time.Hour)
				session.CreatedAt -= 3600
			}
			updated, err := common.Marshal(state)
			require.NoError(t, err)
			require.NoError(t, env.db.Model(session).Updates(map[string]any{"state": string(updated), "seed": session.Seed, "created_at": session.CreatedAt}).Error)
			time.Sleep(15*time.Second - time.Nanosecond)
			assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameReplayInvalid), p.fails(http.MethodPost, dominosaSubmit, body))
			time.Sleep(time.Nanosecond)
			assert.EqualValues(t, 2, p.ok(http.MethodPost, dominosaFinish, body)["score"])
		}
	})
}
