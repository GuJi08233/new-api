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
	"github.com/QuantumNous/new-api/pkg/galaxies"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

const galaxiesPath = "/api/game/galaxies"
const galaxiesFinish = galaxiesPath + "/finish"
const galaxiesSubmit = galaxiesPath + "/submit"

func galaxiesEnv(t *testing.T) *gameTestEnv {
	t.Helper()
	require.NoError(t, i18n.Init())
	return newGameTestEnv(t, gameSetting(func(s *operation_setting.GameSetting) {
		s.Galaxies.Enabled = true
	}))
}

func galaxiesAnswer(t *testing.T, player *gamePlayer, level int) map[string]any {
	t.Helper()
	view := player.ok(http.MethodPost, galaxiesPath+"/start", map[string]int{"level": level})
	id := int(view["session_id"].(float64))
	session, err := model.GetUserGameSession(player.user.Id, gameGalaxies, id)
	require.NoError(t, err)
	_, regions, err := galaxies.Generate(level, uint32(session.Seed))
	require.NoError(t, err)
	return map[string]any{"session_id": id, "regions": regions}
}

func TestGameGalaxiesDisabled(t *testing.T) {
	require.NoError(t, i18n.Init())
	player := newGameTestEnv(t, gameSetting(nil)).player(0, gameTestIpA)
	player.fails(http.MethodGet, galaxiesPath, nil)
	player.fails(http.MethodGet, galaxiesPath+"/state", nil)
	player.fails(http.MethodPost, galaxiesSubmit, nil)
	player.fails(http.MethodPost, galaxiesPath+"/start", map[string]int{"level": 1})
	assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGamePlayDisabled), player.fails(http.MethodPost, galaxiesFinish, nil))
}

func TestGalaxiesPublicCluesOnly(t *testing.T) {
	env := galaxiesEnv(t)
	for _, path := range []string{galaxiesPath + "/start", galaxiesPath + "/state", galaxiesSubmit, galaxiesFinish} {
		method := http.MethodPost
		if path == galaxiesPath+"/state" {
			method = http.MethodGet
		}
		rec := httptest.NewRecorder()
		env.router.ServeHTTP(rec, httptest.NewRequest(method, path, nil))
		require.Equal(t, http.StatusUnauthorized, rec.Code, path)
	}
	p := env.player(0, gameTestIpA)
	info := p.ok(http.MethodGet, galaxiesPath, nil)
	assert.Equal(t, "skill", info["kind"])
	keys := make([]string, 0, len(info))
	for key := range info {
		keys = append(keys, key)
	}
	assert.ElementsMatch(t, []string{"key", "kind", "levels", "rule", "free_daily_limit", "progress", "best_score", "game_day", "server_time", "day_ends_at", "enabled", "balance", "symbol", "play_turnstile"}, keys)
	assert.Equal(t, []any{
		map[string]any{"level": 1.0, "size": 5.0},
		map[string]any{"level": 2.0, "size": 6.0},
		map[string]any{"level": 3.0, "size": 7.0},
	}, info["levels"])
	assert.EqualValues(t, 180, info["rule"].(map[string]any)["min_seconds_per_coin"])
	assert.Nil(t, p.ok(http.MethodGet, galaxiesPath+"/state", nil)["session"])
	for d := 1; d <= 3; d++ {
		start := p.send(http.MethodPost, galaxiesPath+"/start", map[string]int{"level": d})
		session, err := model.GetPlayingGameSession(p.user.Id, gameGalaxies)
		require.NoError(t, err)
		require.NotNil(t, session)
		board, regions, err := galaxies.Generate(d, uint32(session.Seed))
		require.NoError(t, err)
		visible := map[string]any{
			"session_id": session.Id, "level": d, "size": board.Size, "centers": board.Centers,
		}
		// Future private fields must not turn into response fields on resume.
		var stored map[string]json.RawMessage
		require.NoError(t, common.UnmarshalJsonStr(session.State, &stored))
		assert.NotContains(t, stored, "solution")
		assert.NotContains(t, stored, "seed")
		stored["solution"], err = common.Marshal(regions)
		require.NoError(t, err)
		stored["seed"], err = common.Marshal(session.Seed)
		require.NoError(t, err)
		private, err := common.Marshal(stored)
		require.NoError(t, err)
		require.NoError(t, model.DB.Model(session).Update("state", string(private)).Error)
		state := p.send(http.MethodGet, galaxiesPath+"/state", nil)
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
func rejectGalaxiesJSON(t *testing.T, p *gamePlayer, path, raw, message string) {
	t.Helper()
	req := httptest.NewRequest(http.MethodPost, galaxiesPath+path, strings.NewReader(raw))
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

func TestGalaxiesStrictRequests(t *testing.T) {
	env := galaxiesEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		for _, raw := range []string{
			"null", "{}", `{"level":null}`, `{"level":0}`, `{"level":4}`, `{"level":1.5}`,
			`{"level":"2"}`, `{"Level":2}`, `{"level":1,"level":2}`, `{"le\u0076el":1,"level":2}`,
			`{"level":2,"seed":42}`, `{"level":2}{}`, `{"level":2}` + strings.Repeat(" ", gameRequestMaxBytes),
		} {
			rejectGalaxiesJSON(t, p, "/start", raw, i18n.Translate(i18n.DefaultLang, i18n.MsgInvalidParams))
		}
		body := galaxiesAnswer(t, p, 3)
		time.Sleep(180 * time.Second)
		regions := body["regions"].([][]int)
		data, err := common.Marshal(regions)
		require.NoError(t, err)
		prefix := fmt.Sprintf(`{"session_id":%d,`, body["session_id"])
		wire := prefix + `"regions":` + string(data) + "}"
		invalid := i18n.Translate(i18n.DefaultLang, i18n.MsgGameReplayInvalid)
		for _, raw := range []string{
			wire + "{}", wire + "x", wire + "\x00", wire + strings.Repeat(" ", gameRequestMaxBytes), wire[:len(wire)-2],
			prefix + `"regions":[` + strings.Repeat("[],", 3000) + `[]]}`,
			prefix + `"regions":[[` + strings.Repeat("0,", 4000) + `0]]}`,
			prefix + `"regions":null}`, prefix + `"regions":[null]}`, prefix + `"regions":[]}`,
			strings.Replace(wire, `"regions":`, `"reg\u0069ons":[],"regions":`, 1),
			strings.Replace(wire, `"regions":`, `"Regions":`, 1),
			strings.Replace(wire, `"regions":`, `"regions":[],"regions":`, 1),
			strings.Replace(wire, `"session_id":`, `"session_id":1,"session_id":`, 1),
		} {
			rejectGalaxiesJSON(t, p, "/finish", raw, invalid)
		}
		// Both submission aliases share the same 20 requests/minute window.
		time.Sleep(61 * time.Second)
		for _, extra := range []string{
			`"level":3`, `"size":7`, `"centers":[]`, `"won":true`, `"elapsed":999`,
			`"session_\u0069d":1`, `"grid":null`, `"solution":[]`, `"seed":0`, `"detail":{}`,
		} {
			rejectGalaxiesJSON(t, p, "/submit", wire[:len(wire)-1]+","+extra+"}", invalid)
		}
		time.Sleep(61 * time.Second)
		for _, id := range []string{"null", "0", "-0", "-1", "1.5", "1e0", "18446744073709551616"} {
			rejectGalaxiesJSON(t, p, "/submit", `{"session_id":`+id+`,"regions":`+string(data)+"}", invalid)
		}
		for _, cell := range []string{"null", "false", "-1", "-0", "0.0", "0e0", "0.5", `"0"`, "{}", "[0]", "0,0"} {
			rejectGalaxiesJSON(t, p, "/finish", prefix+`"regions":`+strings.Replace(string(data), "0", cell, 1)+"}", invalid)
		}
		time.Sleep(61 * time.Second)
		for _, bad := range []any{
			regions[:6], append(regions, regions[0]), regions[0],
			append([][]int{nil}, regions[1:]...), append([][]int{regions[0][:6]}, regions[1:]...),
			append([][]int{append(regions[0], 0)}, regions[1:]...),
			append([][]int{{49, 0, 0, 0, 0, 0, 0}}, regions[1:]...),
		} {
			assert.Equal(t, invalid, p.fails(http.MethodPost, galaxiesSubmit, map[string]any{"session_id": body["session_id"], "regions": bad}))
		}
		assert.Zero(t, p.balance())
		assert.NotNil(t, p.ok(http.MethodGet, galaxiesPath+"/state", nil)["session"])
		receipt := p.ok(http.MethodPost, galaxiesSubmit, body)
		assert.EqualValues(t, 1, receipt["reward"])
		assert.Equal(t, receipt, p.ok(http.MethodPost, galaxiesFinish, body))
		assert.Nil(t, p.ok(http.MethodGet, galaxiesPath+"/state", nil)["session"])
		rejectGalaxiesJSON(t, p, "/finish", prefix+`"regions":`+strings.Replace(string(data), "0", "null", 1)+"}", invalid)
	})
}

func TestGalaxiesServerClock(t *testing.T) {
	env := galaxiesEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		time.Sleep(900 * time.Millisecond)
		for i := range 3 {
			body := galaxiesAnswer(t, p, i+1)
			view := p.ok(http.MethodGet, galaxiesPath+"/state", nil)["session"].(map[string]any)
			minTime := time.Duration(len(view["centers"].([]any))) * time.Second
			time.Sleep(minTime - time.Nanosecond)
			assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameReplayInvalid), p.fails(http.MethodPost, galaxiesFinish, body))
			time.Sleep(time.Nanosecond)
			got := p.ok(http.MethodPost, galaxiesFinish, body)
			assert.EqualValues(t, i+1, got["score"])
			assert.Zero(t, got["reward"])
		}
		other := env.player(0, gameTestIpB)
		body := galaxiesAnswer(t, other, 2)
		time.Sleep(180*time.Second - time.Nanosecond)
		got := other.ok(http.MethodPost, galaxiesFinish, body)
		assert.Zero(t, got["reward"])
		assert.EqualValues(t, 179, got["progress"].(map[string]any)["seconds_today"])
		assert.Equal(t, model.GameRewardLimitedByTime, got["limited_by"])
		time.Sleep(time.Second)
		assert.Equal(t, got, other.ok(http.MethodPost, galaxiesFinish, body))
		assert.Zero(t, other.balance())
	})
}

func TestGalaxiesSubmitReceiptIsPublicEvenAfterExpiry(t *testing.T) {
	env := galaxiesEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		time.Sleep(987 * time.Millisecond)
		body := galaxiesAnswer(t, p, 2)
		time.Sleep(180 * time.Second)
		first := p.send(http.MethodPost, galaxiesSubmit, body)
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
		assert.Equal(t, data, p.ok(http.MethodPost, galaxiesFinish, body))
		body["regions"].([][]int)[0][0] = 1
		assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameReplayInvalid), p.fails(http.MethodPost, galaxiesSubmit, body))
		assert.Equal(t, 1.0, p.balance())
	})
}

func TestGalaxiesUnstartedSupersededAndExpired(t *testing.T) {
	env := galaxiesEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p, other := env.player(0, gameTestIpA), env.player(0, gameTestIpB)
		missing := i18n.Translate(i18n.DefaultLang, i18n.MsgGameSessionNotFound)
		_, regions, err := galaxies.Generate(1, 42)
		require.NoError(t, err)
		assert.Equal(t, missing, p.fails(http.MethodPost, galaxiesFinish, map[string]any{"session_id": 1, "regions": regions}))
		old := galaxiesAnswer(t, p, 1)
		current := galaxiesAnswer(t, p, 2)
		atLimit := galaxiesAnswer(t, other, 1)
		view := other.ok(http.MethodGet, galaxiesPath+"/state", nil)["session"].(map[string]any)
		time.Sleep(skillSessionTTL * time.Second)
		assert.Equal(t, missing, p.fails(http.MethodPost, galaxiesFinish, old))
		assert.Equal(t, missing, other.fails(http.MethodPost, galaxiesFinish, current))
		got := other.ok(http.MethodPost, galaxiesFinish, atLimit)
		assert.EqualValues(t, 30*len(view["centers"].([]any)), got["progress"].(map[string]any)["seconds_today"])
		assert.NotNil(t, p.ok(http.MethodGet, galaxiesPath+"/state", nil)["session"])
		time.Sleep(time.Nanosecond)
		assert.Nil(t, p.ok(http.MethodGet, galaxiesPath+"/state", nil)["session"])
		assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameSessionExpired), p.fails(http.MethodPost, galaxiesFinish, current))
		assert.Zero(t, p.balance())
	})
}

func galaxiesWAL(t *testing.T, env *gameTestEnv) {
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

func TestGalaxiesConcurrentStarts(t *testing.T) {
	env := galaxiesEnv(t)
	galaxiesWAL(t, env)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		var results [8]map[string]any
		var wg sync.WaitGroup
		start := make(chan struct{})
		for i := range results {
			wg.Go(func() {
				<-start
				results[i] = p.call(http.MethodPost, galaxiesPath+"/start", map[string]int{"level": 2})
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
		assert.Equal(t, rows[latest], p.ok(http.MethodGet, galaxiesPath+"/state", nil)["session"])
		session, err := model.GetLatestGameSession(p.user.Id, gameGalaxies)
		require.NoError(t, err)
		require.NotNil(t, session)
		_, regions, err := galaxies.Generate(2, uint32(session.Seed))
		require.NoError(t, err)
		time.Sleep(180 * time.Second)
		for id := range rows {
			if id == latest {
				continue
			}
			msg := p.fails(http.MethodPost, galaxiesSubmit, map[string]any{"session_id": id, "regions": regions})
			assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameSessionNotFound), msg)
		}
		assert.Zero(t, p.balance())
		got := p.ok(http.MethodPost, galaxiesFinish, map[string]any{"session_id": latest, "regions": regions})
		assert.EqualValues(t, 1, got["reward"])
		assert.Nil(t, p.ok(http.MethodGet, galaxiesPath+"/state", nil)["session"])
		assert.Equal(t, 1.0, p.balance())
	})
}

func TestGalaxiesConcurrentSettlement(t *testing.T) {
	for _, scenario := range []string{"same", "alternate", "mixed"} {
		t.Run(scenario, func(t *testing.T) {
			env := galaxiesEnv(t)
			galaxiesWAL(t, env)
			synctest.Test(t, func(t *testing.T) {
				player := env.player(0, gameTestIpA)
				board, regions, err := galaxies.Generate(3, 21)
				require.NoError(t, err)
				// Three vertical strips at top right can also form a plus
				// around center 3 with singleton neighbors on either side.
				alternate := append([][]int(nil), regions...)
				for _, r := range []int{0, 2} {
					alternate[r] = append([]int(nil), regions[r]...)
					alternate[r][4], alternate[r][6] = 3, 3
				}
				require.NotEqual(t, regions, alternate)
				require.True(t, galaxies.Verify(board, alternate))
				wrong := append([][]int(nil), regions...)
				wrong[0] = alternate[0]
				require.False(t, galaxies.Verify(board, wrong))
				state, err := common.Marshal(galaxiesState{Puzzle: board, StartedAtNS: time.Now().UnixNano()})
				require.NoError(t, err)
				session, err := model.CreateGameSession(player.user.Id, gameGalaxies, 21, string(state))
				require.NoError(t, err)
				time.Sleep(180 * time.Second)
				// A wrong but complete tiling must leave the live game unclaimed.
				if scenario == "mixed" {
					invalid := map[string]any{"session_id": session.Id, "regions": wrong}
					assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameReplayInvalid), player.fails(http.MethodPost, galaxiesSubmit, invalid))
					assert.Zero(t, player.balance())
					assert.NotNil(t, player.ok(http.MethodGet, galaxiesPath+"/state", nil)["session"])
				}
				var receipt map[string]any
				for range 2 {
					var responses [8]map[string]any
					var wg sync.WaitGroup
					start := make(chan struct{})
					for i := range responses {
						wg.Go(func() {
							<-start
							path := []string{galaxiesSubmit, galaxiesFinish}[i%2]
							answer := regions
							if scenario != "same" && i%2 == 1 {
								answer = alternate
							}
							if scenario == "mixed" && i%4 >= 2 {
								answer = wrong
							}
							responses[i] = player.call(http.MethodPost, path, map[string]any{"session_id": session.Id, "regions": answer})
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
				next := galaxiesAnswer(t, player, 2)
				// An older finished game still has a receipt, but no authority to
				// change the new round or award additional play time.
				assert.Equal(t, receipt, player.ok(http.MethodPost, galaxiesSubmit, map[string]any{"session_id": session.Id, "regions": alternate}))
				active := player.ok(http.MethodGet, galaxiesPath+"/state", nil)["session"].(map[string]any)
				assert.EqualValues(t, next["session_id"], active["session_id"])
				time.Sleep(180 * time.Second)
				second := player.ok(http.MethodPost, galaxiesFinish, next)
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

func TestGalaxiesOlderConcurrentStartCannotResumeAfterNewerFinish(t *testing.T) {
	env := galaxiesEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		old := galaxiesAnswer(t, p, 2)
		// Two concurrent inserts can both survive the delete of the previous
		// playing session. Reproduce the committed rows without timing the DB.
		newer, err := model.GetPlayingGameSession(p.user.Id, gameGalaxies)
		require.NoError(t, err)
		require.NotNil(t, newer)
		// Same user and seed, distinct session. The new clock must not
		// inherit even one second of the old session's 180-second budget.
		time.Sleep(time.Second)
		var state galaxiesState
		require.True(t, state.load(newer))
		state.StartedAtNS = time.Now().UnixNano()
		data, err := common.Marshal(state)
		require.NoError(t, err)
		newer.Id, newer.CreatedAt, newer.State = 0, time.Now().Unix(), string(data)
		require.NoError(t, env.db.Create(newer).Error)
		require.Greater(t, newer.Id, old["session_id"].(int))
		active := p.ok(http.MethodGet, galaxiesPath+"/state", nil)["session"].(map[string]any)
		assert.EqualValues(t, newer.Id, active["session_id"])
		time.Sleep(179 * time.Second)
		assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameSessionNotFound), p.fails(http.MethodPost, galaxiesFinish, old))
		receipt := p.ok(http.MethodPost, galaxiesSubmit, map[string]any{"session_id": newer.Id, "regions": old["regions"]})
		assert.EqualValues(t, 179, receipt["progress"].(map[string]any)["seconds_today"])
		assert.Zero(t, receipt["reward"])
		time.Sleep(time.Second)
		assert.Nil(t, p.ok(http.MethodGet, galaxiesPath+"/state", nil)["session"])
		assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameSessionNotFound), p.fails(http.MethodPost, galaxiesSubmit, old))
		assert.Zero(t, p.balance())
	})
}

func TestGalaxiesClockIsolationAndRestart(t *testing.T) {
	env := galaxiesEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		for _, restart := range []bool{false, true} {
			time.Sleep(875 * time.Millisecond)
			body := galaxiesAnswer(t, p, 2)
			session, err := model.GetLatestGameSession(p.user.Id, gameGalaxies)
			require.NoError(t, err)
			require.NotNil(t, session)
			var state galaxiesState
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
			time.Sleep(time.Duration(len(state.Centers))*time.Second - time.Nanosecond)
			assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameReplayInvalid), p.fails(http.MethodPost, galaxiesSubmit, body))
			time.Sleep(time.Nanosecond)
			assert.EqualValues(t, 2, p.ok(http.MethodPost, galaxiesFinish, body)["score"])
		}
	})
}

func TestGalaxiesLostCluesCannotAwardAnEntireBoard(t *testing.T) {
	env := galaxiesEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		body := galaxiesAnswer(t, p, 2)
		session, err := model.GetLatestGameSession(p.user.Id, gameGalaxies)
		require.NoError(t, err)
		var state galaxiesState
		require.True(t, state.load(session))
		// A truncated clue list could otherwise admit the entire 6x6
		// square as a symmetric region around its central intersection.
		state.Centers = [][]int{{5, 5}}
		stored, err := common.Marshal(state)
		require.NoError(t, err)
		require.NoError(t, env.db.Model(session).Update("state", string(stored)).Error)
		time.Sleep(180 * time.Second)
		for _, row := range body["regions"].([][]int) {
			clear(row)
		}
		assert.Nil(t, p.ok(http.MethodGet, galaxiesPath+"/state", nil)["session"])
		assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameReplayInvalid), p.fails(http.MethodPost, galaxiesSubmit, body))
		assert.Zero(t, p.balance())
	})
}

func TestGalaxiesExpiryDuringSettlementRollsBack(t *testing.T) {
	for _, phase := range []string{"session", "ledger"} {
		t.Run(phase, func(t *testing.T) {
			env := galaxiesEnv(t)
			synctest.Test(t, func(t *testing.T) {
				p := env.player(0, gameTestIpA)
				body := galaxiesAnswer(t, p, 2)
				time.Sleep(skillSessionTTL * time.Second)
				// Cross the inclusive deadline while the transaction is waiting
				// for a write. The second case has already credited the wallet.
				if phase == "session" {
					require.NoError(t, env.db.Callback().Update().Before("gorm:update").Register("test:galaxies_session", func(tx *gorm.DB) {
						if _, ok := tx.Statement.Model.(*model.GameSession); ok {
							time.Sleep(time.Nanosecond)
						}
					}))
				} else {
					require.NoError(t, env.db.Callback().Create().Before("gorm:create").Register("test:galaxies_ledger", func(tx *gorm.DB) {
						if _, ok := tx.Statement.Model.(*model.GameCoinLog); ok {
							time.Sleep(time.Nanosecond)
						}
					}))
				}
				response := p.call(http.MethodPost, galaxiesSubmit, body)
				require.Equal(t, false, response["success"])
				assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameSessionExpired), response["message"])
				session, err := model.GetLatestGameSession(p.user.Id, gameGalaxies)
				require.NoError(t, err)
				require.NotNil(t, session)
				assert.Equal(t, model.GameSessionStatusPlaying, session.Status)
				assert.Zero(t, session.Reward)
				assert.Zero(t, p.balance())
				assert.Nil(t, p.ok(http.MethodGet, galaxiesPath+"/state", nil)["session"])
				for _, table := range []any{&model.GameRewardDay{}, &model.GameRewardIpDay{}, &model.GameCoinLog{}} {
					var entries int64
					require.NoError(t, env.db.Model(table).Count(&entries).Error)
					assert.Zero(t, entries, "%T", table)
				}
			})
		})
	}
}

func TestGalaxiesRestoredClockCannotExtendExpiry(t *testing.T) {
	env := galaxiesEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		for _, expiredClock := range []string{"created_at", "started_at_ns"} {
			body := galaxiesAnswer(t, player, 2)
			session, err := model.GetLatestGameSession(player.user.Id, gameGalaxies)
			require.NoError(t, err)
			require.NotNil(t, session)
			var state galaxiesState
			require.True(t, state.load(session))
			if expiredClock == "created_at" {
				session.CreatedAt -= skillSessionTTL + 1
			} else {
				state.StartedAtNS -= int64(skillSessionTTL*time.Second + time.Nanosecond)
			}
			data, err := common.Marshal(state)
			require.NoError(t, err)
			// Simulate a different process with only the persisted timestamps.
			galaxiesStarts.Delete(galaxiesKey(session))
			require.NoError(t, env.db.Model(session).Updates(map[string]any{"created_at": session.CreatedAt, "state": string(data)}).Error)
			assert.Nil(t, player.ok(http.MethodGet, galaxiesPath+"/state", nil)["session"], expiredClock)
			time.Sleep(180 * time.Second)
			assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameSessionExpired), player.fails(http.MethodPost, galaxiesFinish, body))
			assert.Zero(t, player.balance())
		}
	})
}
