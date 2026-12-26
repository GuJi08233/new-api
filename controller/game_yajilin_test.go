package controller

import (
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
	"github.com/QuantumNous/new-api/pkg/yajilin"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

const yajilinPath = "/api/game/yajilin"

func yajilinEnv(t *testing.T) *gameTestEnv {
	t.Helper()
	require.NoError(t, i18n.Init())
	return newGameTestEnv(t, gameSetting(func(setting *operation_setting.GameSetting) {
		setting.Yajilin.Enabled = true
	}))
}

func yajilinAnswer(id int, e yajilin.Answer) map[string]any {
	return map[string]any{"session_id": id, "black": e.Black, "h": e.H, "v": e.V}
}

func customYajilinRound(t *testing.T, player *gamePlayer) (*model.GameSession, yajilin.Answer, yajilin.Answer) {
	t.Helper()
	// The same 4x4 window can be traversed horizontally or vertically.
	p := yajilin.Puzzle{Level: 2, Size: 8}
	for i := range 63 {
		r, c := i/8, i%8
		if r >= 4 || c >= 4 {
			p.Clues = append(p.Clues, yajilin.Clue{Row: r, Col: c, Dir: "N"})
		}
	}
	p.Clues[len(p.Clues)-7] = yajilin.Clue{Row: 7, Col: 0, Dir: "E", Count: 1}
	var loops [2]yajilin.Answer
	for i := range loops {
		a := yajilin.Answer{Black: make([][]int, 8), H: make([][]int, 8), V: make([][]int, 7)}
		for r := range a.Black {
			a.Black[r] = make([]int, 8)
			a.H[r] = make([]int, 7)
		}
		for r := range a.V {
			a.V[r] = make([]int, 8)
		}
		a.Black[7][7] = 1
		path := []int{0, 1, 2, 3, 11, 10, 9, 17, 18, 19, 27, 26, 25, 24, 16, 8}
		if i == 1 {
			for j, v := range path {
				path[j] = v%8*8 + v/8
			}
		}
		for j, v := range path {
			w := path[(j+1)%len(path)]
			k := min(v, w)
			if v/8 == w/8 {
				a.H[k/8][k%8] = 1
			} else {
				a.V[k/8][k%8] = 1
			}
		}
		require.True(t, yajilin.Verify(p, a))
		loops[i] = a
	}
	state, err := common.Marshal(yajilinState{Puzzle: p, StartedAtNS: time.Now().UnixNano()})
	require.NoError(t, err)
	session, err := model.CreateGameSession(player.user.Id, gameYajilin, 42, string(state))
	require.NoError(t, err)
	return session, loops[0], loops[1]
}

func TestYajilinDisabled(t *testing.T) {
	require.NoError(t, i18n.Init())
	player := newGameTestEnv(t, gameSetting(nil)).player(0, gameTestIpA)
	disabled := gameMessage(i18n.MsgGamePlayDisabled)
	assert.Equal(t, disabled, player.fails(http.MethodGet, yajilinPath, nil))
	assert.Equal(t, disabled, player.fails(http.MethodGet, yajilinPath+"/state", nil))
	assert.Equal(t, disabled, player.fails(http.MethodPost, yajilinPath+"/start", map[string]int{"level": 1}))
	assert.Equal(t, disabled, player.fails(http.MethodPost, yajilinPath+"/finish", nil))
	assert.Equal(t, disabled, player.fails(http.MethodPost, yajilinPath+"/submit", nil))
}

func TestYajilinPublicViewAndStrictFinishEnvelope(t *testing.T) {
	env := yajilinEnv(t)
	for _, route := range []struct{ method, path string }{
		{http.MethodGet, ""}, {http.MethodGet, "/state"},
		{http.MethodPost, "/start"}, {http.MethodPost, "/submit"}, {http.MethodPost, "/finish"},
	} {
		rec := httptest.NewRecorder()
		env.router.ServeHTTP(rec, httptest.NewRequest(route.method, yajilinPath+route.path, nil))
		require.Equal(t, http.StatusUnauthorized, rec.Code, route.path)
	}
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		reject := func(path, raw, message string) {
			t.Helper()
			req := httptest.NewRequest(http.MethodPost, yajilinPath+path, strings.NewReader(raw))
			req.Header.Set("Content-Type", "application/json")
			req.Header.Set("New-Api-User", strconv.Itoa(player.user.Id))
			req.Header.Set("X-Forwarded-For", player.ip)
			for _, cookie := range player.cookies {
				req.AddCookie(cookie)
			}
			response := httptest.NewRecorder()
			env.router.ServeHTTP(response, req)
			var envelope map[string]any
			require.NoError(t, common.Unmarshal(response.Body.Bytes(), &envelope))
			require.Equal(t, false, envelope["success"])
			require.Nil(t, envelope["data"])
			require.Equal(t, "no-store", response.Header().Get("Cache-Control"))
			require.Equal(t, gameMessage(message), envelope["message"])
		}
		for _, raw := range []string{
			`{"level":2,"le\u0076el":2}`, `{"Level":2}`, `{"level":2,"seed":11}`,
			`{"level":2} {}`, `{"level":null}`, `{"level":-0}`, `{"level":2.0}`, `{"level":4}`, `{"level":-1}`, `{"level":2e0}`, `[]`,
		} {
			reject("/start", raw, i18n.MsgInvalidParams)
		}
		info := player.ok(http.MethodGet, yajilinPath, nil)
		assert.Equal(t, []any{
			map[string]any{"level": 1.0, "size": 6.0},
			map[string]any{"level": 2.0, "size": 8.0},
			map[string]any{"level": 3.0, "size": 10.0},
		}, info["levels"])
		expectedInfo := []string{"key", "kind", "enabled", "balance", "symbol", "game_day", "server_time", "day_ends_at", "play_turnstile", "rule", "levels", "progress", "best_score", "free_daily_limit"}
		require.Len(t, info, len(expectedInfo))
		for _, k := range expectedInfo {
			assert.Contains(t, info, k)
		}
		assert.EqualValues(t, 180, info["rule"].(map[string]any)["min_seconds_per_coin"])
		view := player.ok(http.MethodPost, yajilinPath+"/start", map[string]int{"level": 2})
		id := int(view["session_id"].(float64))
		session, err := model.GetUserGameSession(player.user.Id, gameYajilin, id)
		require.NoError(t, err)
		_, solution, err := yajilin.Generate(2, uint32(session.Seed))
		require.NoError(t, err)
		var state map[string]any
		require.NoError(t, common.UnmarshalJsonStr(session.State, &state))
		assert.NotContains(t, state, "solution")
		assert.NotContains(t, state, "seed")
		expected := map[string]any{
			"session_id": float64(id), "level": float64(2), "size": float64(8), "clues": state["clues"],
		}
		require.Equal(t, expected, view)
		private := strings.TrimSuffix(session.State, "}") + `,"solution":[],"detail":{"seed":42},"seed":42,"CLUES":[]}`
		require.NoError(t, env.db.Model(session).Update("state", private).Error)
		assert.Equal(t, map[string]any{"session": view}, player.ok(http.MethodGet, yajilinPath+"/state", nil))
		time.Sleep(180 * time.Second)
		h, err := common.Marshal(solution.H)
		require.NoError(t, err)
		v, err := common.Marshal(solution.V)
		require.NoError(t, err)
		black, err := common.Marshal(solution.Black)
		require.NoError(t, err)
		prefix := `{"session_id":` + strconv.Itoa(id) + `,"black":` + string(black) + `,"h":`
		body := prefix + string(h) + `,"v":` + string(v)
		for _, extra := range []string{
			`"level":1`, `"size":10`, `"level":null`, `"size":8,"size":8`, `"seed":42`, `"elapsed":300`,
			`"session_id":` + strconv.Itoa(id), `"\u0068":` + string(h), `"v":` + string(v), `"H":[]`,
		} {
			reject("/submit", body+","+extra+"}", i18n.MsgGameReplayInvalid)
		}
		for _, suffix := range []string{" garbage", "{}", " null", strings.Repeat(" ", gameRequestMaxBytes)} {
			reject("/finish", body+"}"+suffix, i18n.MsgGameReplayInvalid)
		}
		time.Sleep(61 * time.Second)
		for _, bad := range []string{"null", "[]", "[[0]]", strings.Replace(string(black), "0", "-0", 1), strings.Replace(string(black), "0", "null", 1)} {
			reject("/submit", strings.Replace(body, string(black), bad, 1)+"}", i18n.MsgGameReplayInvalid)
		}
		reject("/submit", body+`,"bl\u0061ck":`+string(black)+"}", i18n.MsgGameReplayInvalid)
		time.Sleep(61 * time.Second)
		for _, token := range []string{"null", "-0", "0.0", "0e0", `"0"`, "2", "-1", "false", "18446744073709551616"} {
			reject("/submit", prefix+strings.Replace(string(h), "0", token, 1)+`,"v":`+string(v)+"}", i18n.MsgGameReplayInvalid)
		}
		for _, raw := range []string{
			prefix + "[]}", prefix + string(h) + "}", prefix + `null,"v":` + string(v) + "}",
			strings.Replace(body, "[[", "[[0,", 1) + "}", strings.Replace(body, "[[", "[[],[", 1) + "}",
			strings.Replace(body, string(v), "[[1]]", 1) + "}", strings.Replace(body, string(h), "[1,0]", 1) + "}",
			strings.Replace(body, strconv.Itoa(id), "-0", 1) + "}",
		} {
			reject("/finish", raw, i18n.MsgGameReplayInvalid)
		}
		assert.Zero(t, player.balance())
		valid := yajilinAnswer(id, solution)
		valid["size"], valid["level"] = 8, 2
		receipt := player.ok(http.MethodPost, yajilinPath+"/submit", valid)
		require.Len(t, receipt, 9)
		for _, key := range []string{"session_id", "score", "reward", "limited_by", "progress", "balance", "best_score", "rule", "free_daily_limit"} {
			assert.Contains(t, receipt, key)
		}
		assert.EqualValues(t, 1, receipt["reward"])
		require.NoError(t, env.db.Model(session).Update("detail", `{"solution":[1],"seed":42}`).Error)
		assert.Equal(t, receipt, player.ok(http.MethodPost, yajilinPath+"/finish", valid))
		reject("/finish", body+`,"solution":[]}`, i18n.MsgGameReplayInvalid)
		time.Sleep(61 * time.Second)
		for _, extra := range []string{`"size":6`, `"level":3`, `"detail":{}`, `"reward":99`, `"\u0076":` + string(v)} {
			reject("/finish", body+","+extra+"}", i18n.MsgGameReplayInvalid)
		}
		solution.H[0][0] ^= 1
		assert.Equal(t, gameMessage(i18n.MsgGameReplayInvalid), player.fails(http.MethodPost, yajilinPath+"/submit", yajilinAnswer(id, solution)))
		assert.Equal(t, 1.0, player.balance())
	})
}

func TestYajilinConcurrentSettlement(t *testing.T) {
	for _, scenario := range []string{"same", "alternate", "mixed"} {
		t.Run(scenario, func(t *testing.T) {
			env := yajilinEnv(t)
			gameTestWAL(t, env)
			synctest.Test(t, func(t *testing.T) {
				player := env.player(0, gameTestIpA)
				session, grid, alternate := customYajilinRound(t, player)
				// A geometrically complete loop with a missing black cell is
				// invalid before and after the first transaction commits.
				wrong := grid
				wrong.Black = append([][]int(nil), grid.Black...)
				wrong.Black[7] = make([]int, 8)
				time.Sleep(180 * time.Second)
				var receipt map[string]any
				for range 2 {
					var responses [8]map[string]any
					var wg sync.WaitGroup
					start := make(chan struct{})
					for i := range responses {
						wg.Go(func() {
							<-start
							path := []string{yajilinPath + "/submit", yajilinPath + "/finish"}[i%2]
							answer := grid
							if scenario != "same" && i%2 == 1 {
								answer = alternate
							}
							if scenario == "mixed" && i%4 >= 2 {
								answer = wrong
							}
							responses[i] = player.call(http.MethodPost, path, yajilinAnswer(session.Id, answer))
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
				next := player.ok(http.MethodPost, yajilinPath+"/start", map[string]int{"level": 1})
				assert.Equal(t, receipt, player.ok(http.MethodPost, yajilinPath+"/submit", yajilinAnswer(session.Id, alternate)))
				active := player.ok(http.MethodGet, yajilinPath+"/state", nil)["session"]
				assert.Equal(t, next, active)
				var entries int64
				require.NoError(t, env.db.Model(&model.GameCoinLog{}).Where("user_id = ? AND type = ?", player.user.Id, model.GameCoinLogTypeGameReward).Count(&entries).Error)
				assert.EqualValues(t, 1, entries)
			})
		})
	}
}

func TestYajilinServerTimeBoundaries(t *testing.T) {
	env := yajilinEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		time.Sleep(900 * time.Millisecond)
		session, first, _ := customYajilinRound(t, player)
		// An unrelated start with a reused row ID must not block this
		// persisted round after a database switch or process restart.
		other := *session
		other.Seed++
		foreign := *session
		foreign.UserId++
		previous := *session
		previous.Id++
		yajilinStarts.Set(yajilinClockFor(&previous), time.Now().Add(time.Hour))
		defer yajilinStarts.Delete(yajilinClockFor(&previous))
		yajilinStarts.Set(yajilinClockFor(&foreign), time.Now().Add(time.Hour))
		defer yajilinStarts.Delete(yajilinClockFor(&foreign))
		yajilinStarts.Set(yajilinClockFor(&other), time.Now().Add(time.Hour))
		defer yajilinStarts.Delete(yajilinClockFor(&other))
		body := yajilinAnswer(session.Id, first)
		time.Sleep(4*time.Second - time.Nanosecond)
		assert.Equal(t, gameMessage(i18n.MsgGameReplayInvalid), player.fails(http.MethodPost, yajilinPath+"/finish", body))
		time.Sleep(time.Nanosecond)
		result := player.ok(http.MethodPost, yajilinPath+"/finish", body)
		assert.Zero(t, result["reward"])
		assert.EqualValues(t, 4, result["progress"].(map[string]any)["seconds_today"])

		player = env.player(0, gameTestIpB)
		session, first, _ = customYajilinRound(t, player)
		body = yajilinAnswer(session.Id, first)
		time.Sleep(180*time.Second - time.Nanosecond)
		limited := player.ok(http.MethodPost, yajilinPath+"/finish", body)
		assert.Zero(t, limited["reward"])
		assert.EqualValues(t, 179, limited["progress"].(map[string]any)["seconds_today"])
		assert.Equal(t, model.GameRewardLimitedByTime, limited["limited_by"])

		player = env.player(0, "192.0.2.10")
		session, first, _ = customYajilinRound(t, player)
		body = yajilinAnswer(session.Id, first)
		time.Sleep(180 * time.Second)
		exact := player.ok(http.MethodPost, yajilinPath+"/finish", body)
		assert.EqualValues(t, 1, exact["reward"])
		assert.EqualValues(t, 180, exact["progress"].(map[string]any)["seconds_today"])
	})
}

func TestGameYajilinStoredBoardAndOwnership(t *testing.T) {
	env := yajilinEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		other := env.player(0, gameTestIpB)
		session, _, second := customYajilinRound(t, player)
		time.Sleep(180 * time.Second)
		body := yajilinAnswer(session.Id, second)
		assert.Nil(t, other.ok(http.MethodGet, yajilinPath+"/state", nil)["session"])
		assert.Equal(t, gameMessage(i18n.MsgGameSessionNotFound), other.fails(http.MethodPost, yajilinPath+"/finish", body))

		for _, corrupt := range []string{
			strings.Replace(session.State, `"row":0`, `"row":null`, 1),
			strings.Replace(session.State, `"row":0`, `"row":-0`, 1),
			strings.Replace(session.State, `"row":0`, `"row":0,"r\u006fw":0`, 1),
			strings.Replace(session.State, `"count":0`, `"count":1.0`, 1),
			strings.TrimSuffix(session.State, "}") + `,"si\u007ae":8}`,
		} {
			require.NoError(t, env.db.Model(&model.GameSession{}).Where("id = ?", session.Id).Update("state", corrupt).Error)
			assert.Equal(t, gameMessage(i18n.MsgGamePlayFailed), player.fails(http.MethodGet, yajilinPath+"/state", nil))
			assert.Equal(t, gameMessage(i18n.MsgGamePlayFailed), player.fails(http.MethodPost, yajilinPath+"/finish", body))
		}
	})
}

func TestGameYajilinLocalClockAndRestart(t *testing.T) {
	env := yajilinEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		for _, level := range []int{1, 2, 3} {
			time.Sleep(950 * time.Millisecond)
			start := player.ok(http.MethodPost, yajilinPath+"/start", map[string]int{"level": level})
			session, err := model.GetUserGameSession(player.user.Id, gameYajilin, int(start["session_id"].(float64)))
			require.NoError(t, err)
			_, e, err := yajilin.Generate(level, uint32(session.Seed))
			require.NoError(t, err)
			body := yajilinAnswer(session.Id, e)
			if level == 2 {
				// A wall clock jump cannot add time while the local clock exists.
				var state yajilinState
				require.NoError(t, common.UnmarshalJsonStr(session.State, &state))
				state.StartedAtNS -= int64(180 * time.Second)
				data, err := common.Marshal(state)
				require.NoError(t, err)
				require.NoError(t, env.db.Model(session).Updates(map[string]any{"state": string(data), "created_at": session.CreatedAt - 180}).Error)
			} else {
				yajilinStarts.Delete(yajilinClockFor(session))
			}
			time.Sleep(time.Duration(e.Length())*250*time.Millisecond - time.Nanosecond)
			assert.Equal(t, gameMessage(i18n.MsgGameReplayInvalid), player.fails(http.MethodPost, yajilinPath+"/finish", body))
			time.Sleep(time.Nanosecond)
			result := player.ok(http.MethodPost, yajilinPath+"/submit", body)
			assert.EqualValues(t, level, result["score"])
			assert.Zero(t, result["reward"])
		}
	})
}

func TestGameYajilinExpiry(t *testing.T) {
	env := yajilinEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		exact, grid, _ := customYajilinRound(t, player)
		body := yajilinAnswer(exact.Id, grid)
		time.Sleep(skillSessionTTL * time.Second)
		assert.NotNil(t, player.ok(http.MethodGet, yajilinPath+"/state", nil)["session"])
		result := player.ok(http.MethodPost, yajilinPath+"/finish", body)
		assert.EqualValues(t, 16*15, result["progress"].(map[string]any)["seconds_today"])
		old, grid, _ := customYajilinRound(t, player)
		body = yajilinAnswer(old.Id, grid)
		// The coarse timestamp alone can expire a round even if the
		// nanosecond timestamp has not yet reached the TTL.
		require.NoError(t, env.db.Model(&model.GameSession{}).Where("id = ?", old.Id).
			Update("created_at", old.CreatedAt-skillSessionTTL-1).Error)
		assert.Nil(t, player.ok(http.MethodGet, yajilinPath+"/state", nil)["session"])
		assert.Equal(t, gameMessage(i18n.MsgGameSessionExpired), player.fails(http.MethodPost, yajilinPath+"/finish", body))
		require.NoError(t, env.db.Model(old).Update("created_at", old.CreatedAt).Error)
		time.Sleep(skillSessionTTL*time.Second + time.Nanosecond)
		assert.Nil(t, player.ok(http.MethodGet, yajilinPath+"/state", nil)["session"])
		assert.Equal(t, gameMessage(i18n.MsgGameSessionExpired), player.fails(http.MethodPost, yajilinPath+"/finish", body))
	})
}

func TestGameYajilinSupersededRoundCannotResume(t *testing.T) {
	env := yajilinEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		old, grid, _ := customYajilinRound(t, player)
		// Model the two rows left by concurrent starts on different nodes.
		newest := *old
		newest.Id = 0
		require.NoError(t, env.db.Create(&newest).Error)
		time.Sleep(180 * time.Second)
		view := player.ok(http.MethodGet, yajilinPath+"/state", nil)["session"].(map[string]any)
		assert.EqualValues(t, newest.Id, view["session_id"])
		body := yajilinAnswer(old.Id, grid)
		assert.Equal(t, gameMessage(i18n.MsgGameSessionNotFound), player.fails(http.MethodPost, yajilinPath+"/finish", body))
		body["session_id"] = newest.Id
		assert.EqualValues(t, 1, player.ok(http.MethodPost, yajilinPath+"/finish", body)["reward"])
		assert.Nil(t, player.ok(http.MethodGet, yajilinPath+"/state", nil)["session"])
		body["session_id"] = old.Id
		assert.Equal(t, gameMessage(i18n.MsgGameSessionNotFound), player.fails(http.MethodPost, yajilinPath+"/finish", body))
		assert.Equal(t, 1.0, player.balance())
	})
}

func TestYajilinLevelAndDailyReward(t *testing.T) {
	env := yajilinEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		for _, tc := range []struct{ level, reward, balance int }{{1, 0, 0}, {2, 1, 1}, {3, 0, 1}} {
			start := player.ok(http.MethodPost, yajilinPath+"/start", map[string]int{"level": tc.level})
			session, err := model.GetUserGameSession(player.user.Id, gameYajilin, int(start["session_id"].(float64)))
			require.NoError(t, err)
			_, edges, err := yajilin.Generate(tc.level, uint32(session.Seed))
			require.NoError(t, err)
			time.Sleep(180 * time.Second)
			receipt := player.ok(http.MethodPost, yajilinPath+"/finish", yajilinAnswer(session.Id, edges))
			assert.EqualValues(t, tc.reward, receipt["reward"])
			assert.EqualValues(t, tc.balance, player.balance())
		}
	})
}

func TestYajilinConcurrentStarts(t *testing.T) {
	env := yajilinEnv(t)
	gameTestWAL(t, env)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		var starts [8]map[string]any
		var wg sync.WaitGroup
		gate := make(chan struct{})
		for i := range starts {
			wg.Go(func() {
				<-gate
				starts[i] = player.call(http.MethodPost, yajilinPath+"/start", map[string]int{"level": 2})
			})
		}
		close(gate)
		wg.Wait()
		latest, err := model.GetLatestGameSession(player.user.Id, gameYajilin)
		require.NoError(t, err)
		require.NotNil(t, latest)
		var ids []int
		for _, result := range starts {
			require.Equal(t, true, result["success"])
			view := result["data"].(map[string]any)
			id := int(view["session_id"].(float64))
			require.NotContains(t, ids, id)
			ids = append(ids, id)
			if id == latest.Id {
				assert.Equal(t, view, player.ok(http.MethodGet, yajilinPath+"/state", nil)["session"])
			}
		}
		require.Contains(t, ids, latest.Id)
		_, edges, err := yajilin.Generate(2, uint32(latest.Seed))
		require.NoError(t, err)
		time.Sleep(180 * time.Second)
		for _, id := range ids {
			if id == latest.Id {
				continue
			}
			assert.Equal(t, gameMessage(i18n.MsgGameSessionNotFound), player.fails(http.MethodPost, yajilinPath+"/submit", yajilinAnswer(id, edges)))
		}
		answer := yajilinAnswer(latest.Id, edges)
		receipt := player.ok(http.MethodPost, yajilinPath+"/finish", answer)
		assert.EqualValues(t, 1, receipt["reward"])
		time.Sleep(skillSessionTTL*time.Second + time.Nanosecond)
		assert.Nil(t, player.ok(http.MethodGet, yajilinPath+"/state", nil)["session"])
		assert.Equal(t, receipt, player.ok(http.MethodPost, yajilinPath+"/submit", answer))
		assert.Equal(t, 1.0, player.balance())
	})
}

func TestGameYajilinExpiresDuringSettlement(t *testing.T) {
	env := yajilinEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		session, edges, _ := customYajilinRound(t, player)
		// Simulate a wait for the row lock that crosses the inclusive deadline.
		require.NoError(t, env.db.Callback().Update().Before("gorm:update").Register("test:yajilin_delay", func(tx *gorm.DB) {
			if tx.Statement.Table == "game_sessions" {
				time.Sleep(time.Nanosecond)
			}
		}))
		time.Sleep(skillSessionTTL * time.Second)
		assert.Equal(t, gameMessage(i18n.MsgGameSessionExpired), player.fails(http.MethodPost, yajilinPath+"/finish", yajilinAnswer(session.Id, edges)))
		stored, err := model.GetUserGameSession(player.user.Id, gameYajilin, session.Id)
		require.NoError(t, err)
		assert.Equal(t, model.GameSessionStatusPlaying, stored.Status)
		assert.Zero(t, player.balance())
		info := player.ok(http.MethodGet, yajilinPath, nil)
		assert.Zero(t, info["progress"].(map[string]any)["plays_today"])
		assert.Nil(t, player.ok(http.MethodGet, yajilinPath+"/state", nil)["session"])
	})
}

func TestGameYajilinLocalExpiryRollsBackReward(t *testing.T) {
	env := yajilinEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		session, answer, _ := customYajilinRound(t, player)
		// The local clock reaches the limit a second before the stored one.
		key := yajilinClockFor(session)
		yajilinStarts.Set(key, time.Now().Add(-time.Second))
		defer yajilinStarts.Delete(key)
		require.NoError(t, env.db.Callback().Create().After("gorm:create").Register("test:yajilin_reward_delay", func(tx *gorm.DB) {
			if tx.Statement.Table == "game_coin_logs" {
				// Eviction must not relax the deadline of an in-flight request.
				yajilinStarts.Delete(key)
				time.Sleep(time.Nanosecond)
			}
		}))
		time.Sleep((skillSessionTTL - 1) * time.Second)
		require.NotNil(t, player.ok(http.MethodGet, yajilinPath+"/state", nil)["session"])
		assert.Equal(t, gameMessage(i18n.MsgGameSessionExpired), player.fails(http.MethodPost, yajilinPath+"/submit", yajilinAnswer(session.Id, answer)))
		stored, err := model.GetUserGameSession(player.user.Id, gameYajilin, session.Id)
		require.NoError(t, err)
		assert.Equal(t, model.GameSessionStatusPlaying, stored.Status)
		assert.Zero(t, player.balance())
		var entries int64
		require.NoError(t, env.db.Model(&model.GameCoinLog{}).Where("user_id = ?", player.user.Id).Count(&entries).Error)
		assert.Zero(t, entries)
		info := player.ok(http.MethodGet, yajilinPath, nil)
		assert.Zero(t, info["progress"].(map[string]any)["plays_today"])
	})
}
