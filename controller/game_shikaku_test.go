package controller

import (
	"database/sql"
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
	"github.com/QuantumNous/new-api/pkg/shikaku"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

const shikakuPath = "/api/game/shikaku"

func shikakuEnv(t *testing.T) *gameTestEnv {
	t.Helper()
	require.NoError(t, i18n.Init())
	return newGameTestEnv(t, gameSetting(func(setting *operation_setting.GameSetting) {
		setting.Shikaku.Enabled = true
	}))
}

func shikakuAnswer(id int, rects []shikaku.Rect) map[string]any {
	return map[string]any{"session_id": id, "rects": rects}
}

func customShikakuRound(t *testing.T, player *gamePlayer) (*model.GameSession, []shikaku.Rect, []shikaku.Rect) {
	t.Helper()
	// Each 4×4 quadrant admits four rows or four columns.
	p := shikaku.Puzzle{Level: 2, Size: 8, Clues: make([][]int, 8)}
	var rows, cols []shikaku.Rect
	for i := range 8 {
		p.Clues[i] = make([]int, 8)
		for _, offset := range []int{0, 4} {
			p.Clues[i][offset+i%4] = 4
			rows = append(rows, shikaku.Rect{R: i, C: offset, H: 1, W: 4})
			cols = append(cols, shikaku.Rect{R: offset, C: i, H: 4, W: 1})
		}
	}
	require.True(t, shikaku.Verify(p, rows))
	require.True(t, shikaku.Verify(p, cols))
	state, err := common.Marshal(shikakuState{Puzzle: p, StartedAtNS: time.Now().UnixNano()})
	require.NoError(t, err)
	session, err := model.CreateGameSession(player.user.Id, gameShikaku, 42, string(state))
	require.NoError(t, err)
	return session, rows, cols
}

func TestShikakuDisabled(t *testing.T) {
	require.NoError(t, i18n.Init())
	player := newGameTestEnv(t, gameSetting(nil)).player(0, gameTestIpA)
	disabled := gameMessage(i18n.MsgGamePlayDisabled)
	assert.Equal(t, disabled, player.fails(http.MethodGet, shikakuPath, nil))
	assert.Equal(t, disabled, player.fails(http.MethodGet, shikakuPath+"/state", nil))
	assert.Equal(t, disabled, player.fails(http.MethodPost, shikakuPath+"/start", map[string]int{"level": 1}))
	assert.Equal(t, disabled, player.fails(http.MethodPost, shikakuPath+"/finish", nil))
	assert.Equal(t, disabled, player.fails(http.MethodPost, shikakuPath+"/submit", nil))
}

func TestShikakuPublicViewAndStrictFinishEnvelope(t *testing.T) {
	env := shikakuEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		reject := func(path, raw, message string) {
			t.Helper()
			req := httptest.NewRequest(http.MethodPost, shikakuPath+path, strings.NewReader(raw))
			req.Header.Set("Content-Type", "application/json")
			req.Header.Set("New-Api-User", strconv.Itoa(player.user.Id))
			req.Header.Set("X-Forwarded-For", player.ip)
			for _, cookie := range player.cookies {
				req.AddCookie(cookie)
			}
			response := httptest.NewRecorder()
			env.router.ServeHTTP(response, req)
			require.Equal(t, http.StatusOK, response.Code, raw)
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
		info := player.ok(http.MethodGet, shikakuPath, nil)
		assert.Len(t, info["levels"], 3)
		expectedInfo := []string{"key", "kind", "enabled", "balance", "symbol", "game_day", "server_time", "day_ends_at", "play_turnstile", "rule", "levels", "progress", "best_score", "free_daily_limit"}
		require.Len(t, info, len(expectedInfo))
		for _, k := range expectedInfo {
			assert.Contains(t, info, k)
		}
		assert.EqualValues(t, 180, info["rule"].(map[string]any)["min_seconds_per_coin"])
		view := player.ok(http.MethodPost, shikakuPath+"/start", map[string]int{"level": 2})
		id := int(view["session_id"].(float64))
		session, err := model.GetUserGameSession(player.user.Id, gameShikaku, id)
		require.NoError(t, err)
		_, solution, err := shikaku.Generate(2, uint32(session.Seed))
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
		assert.Equal(t, map[string]any{"session": view}, player.ok(http.MethodGet, shikakuPath+"/state", nil))
		time.Sleep(180 * time.Second)
		encoded, err := common.Marshal(solution)
		require.NoError(t, err)
		prefix := `{"session_id":` + strconv.Itoa(id) + `,"rects":`
		body := prefix + string(encoded)
		for _, extra := range []string{
			`"level":1`, `"size":10`, `"level":null`, `"size":8,"size":8`, `"seed":42`, `"elapsed":300`,
			`"session_id":` + strconv.Itoa(id), `"re\u0063ts":` + string(encoded), `"Rects":[]`,
		} {
			reject("/submit", body+","+extra+"}", i18n.MsgGameReplayInvalid)
		}
		for _, suffix := range []string{" garbage", "{}", " null", strings.Repeat(" ", gameRequestMaxBytes)} {
			reject("/finish", body+"}"+suffix, i18n.MsgGameReplayInvalid)
		}
		time.Sleep(61 * time.Second)
		for _, token := range []string{"null", "-0", "0.0", "0e0", `"0"`, "-1", "false", "18446744073709551616"} {
			reject("/submit", strings.Replace(body, `"r":0`, `"r":`+token, 1)+"}", i18n.MsgGameReplayInvalid)
		}
		for _, repl := range []string{`"r":0,"r":0,`, `"r":0,"\u0072":0,`, `"r":0,"seed":0,`, `"R":0,`, ""} {
			reject("/submit", strings.Replace(body, `"r":0,`, repl, 1)+"}", i18n.MsgGameReplayInvalid)
		}
		// Advance past the shared finish/submit rate-limit window.
		time.Sleep(61 * time.Second)
		first, err := common.Marshal(solution[0])
		require.NoError(t, err)
		for _, raw := range []string{
			prefix + "[]}", prefix + "[null]}", prefix + "null}", prefix + "{}}", prefix + "[1]}",
			strings.Replace(body, `"c":0,`, "", 1) + "}",
			strings.Replace(body, "[", "["+string(first)+",", 1) + "}",
			prefix + "[" + strings.Repeat(string(first)+",", 50) + string(first) + "]}",
			strings.Replace(body, strconv.Itoa(id), "-0", 1) + "}",
		} {
			reject("/finish", raw, i18n.MsgGameReplayInvalid)
		}
		assert.Zero(t, player.balance())
		valid := shikakuAnswer(id, solution)
		valid["size"], valid["level"] = 8, 2
		receipt := player.ok(http.MethodPost, shikakuPath+"/submit", valid)
		require.Len(t, receipt, 9)
		for _, key := range []string{"session_id", "score", "reward", "limited_by", "progress", "balance", "best_score", "rule", "free_daily_limit"} {
			assert.Contains(t, receipt, key)
		}
		assert.EqualValues(t, 1, receipt["reward"])
		require.NoError(t, env.db.Model(session).Update("detail", `{"solution":[1],"seed":42}`).Error)
		assert.Equal(t, receipt, player.ok(http.MethodPost, shikakuPath+"/finish", valid))
		reject("/finish", body+`,"solution":[]}`, i18n.MsgGameReplayInvalid)
		time.Sleep(61 * time.Second)
		for _, extra := range []string{`"size":6`, `"level":3`, `"detail":{}`, `"reward":99`, `"\u0072ects":` + string(encoded)} {
			reject("/finish", body+","+extra+"}", i18n.MsgGameReplayInvalid)
		}
		solution[0].W++
		assert.Equal(t, gameMessage(i18n.MsgGameReplayInvalid), player.fails(http.MethodPost, shikakuPath+"/submit", shikakuAnswer(id, solution)))
		assert.Equal(t, 1.0, player.balance())
	})
}

func shikakuWALEnv(t *testing.T) *gameTestEnv {
	t.Helper()
	env := shikakuEnv(t)
	// Give every request an independent WAL connection. Configure the
	// busy timeout on each connection before releasing it to the pool.
	db, err := env.db.DB()
	require.NoError(t, err)
	db.SetMaxOpenConns(8)
	db.SetMaxIdleConns(8)
	var mode string
	require.NoError(t, env.db.Raw("PRAGMA journal_mode = WAL").Scan(&mode).Error)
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
	return env
}

func TestShikakuConcurrentSettlement(t *testing.T) {
	for _, scenario := range []string{"same", "alternate", "mixed"} {
		t.Run(scenario, func(t *testing.T) {
			env := shikakuWALEnv(t)
			synctest.Test(t, func(t *testing.T) {
				player := env.player(0, gameTestIpA)
				session, grid, alternate := customShikakuRound(t, player)
				wrong := append([]shikaku.Rect(nil), grid...)
				wrong[1] = wrong[0]
				time.Sleep(180 * time.Second)
				var receipt map[string]any
				for range 2 {
					var responses [8]map[string]any
					var wg sync.WaitGroup
					start := make(chan struct{})
					for i := range responses {
						wg.Go(func() {
							<-start
							path := []string{shikakuPath + "/submit", shikakuPath + "/finish"}[i%2]
							answer := grid
							if scenario != "same" && i%2 == 1 {
								answer = alternate
							}
							if scenario == "mixed" && i%4 >= 2 {
								answer = wrong
							}
							responses[i] = player.call(http.MethodPost, path, shikakuAnswer(session.Id, answer))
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
				next := player.ok(http.MethodPost, shikakuPath+"/start", map[string]int{"level": 1})
				assert.Equal(t, receipt, player.ok(http.MethodPost, shikakuPath+"/submit", shikakuAnswer(session.Id, alternate)))
				active := player.ok(http.MethodGet, shikakuPath+"/state", nil)["session"]
				assert.Equal(t, next, active)
				var entries int64
				require.NoError(t, env.db.Model(&model.GameCoinLog{}).Where("user_id = ? AND type = ?", player.user.Id, model.GameCoinLogTypeGameReward).Count(&entries).Error)
				assert.EqualValues(t, 1, entries)
			})
		})
	}
}

func TestShikakuServerTimeBoundaries(t *testing.T) {
	env := shikakuEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		time.Sleep(900 * time.Millisecond)
		session, first, _ := customShikakuRound(t, player)
		// An unrelated start with a reused row ID must not block this
		// persisted round after a database switch or process restart.
		other := *session
		other.Seed++
		foreign := *session
		foreign.UserId++
		previous := *session
		previous.Id++
		rememberShikakuStart(&previous, time.Now().Add(time.Hour))
		defer forgetShikakuStart(&previous)
		rememberShikakuStart(&foreign, time.Now().Add(time.Hour))
		defer forgetShikakuStart(&foreign)
		rememberShikakuStart(&other, time.Now().Add(time.Hour))
		defer forgetShikakuStart(&other)
		body := shikakuAnswer(session.Id, first)
		time.Sleep(8*time.Second - time.Nanosecond)
		assert.Equal(t, gameMessage(i18n.MsgGameReplayInvalid), player.fails(http.MethodPost, shikakuPath+"/finish", body))
		time.Sleep(time.Nanosecond)
		result := player.ok(http.MethodPost, shikakuPath+"/finish", body)
		assert.Zero(t, result["reward"])
		assert.EqualValues(t, 8, result["progress"].(map[string]any)["seconds_today"])

		player = env.player(0, gameTestIpB)
		session, first, _ = customShikakuRound(t, player)
		body = shikakuAnswer(session.Id, first)
		time.Sleep(180*time.Second - time.Nanosecond)
		limited := player.ok(http.MethodPost, shikakuPath+"/finish", body)
		assert.Zero(t, limited["reward"])
		assert.EqualValues(t, 179, limited["progress"].(map[string]any)["seconds_today"])
		assert.Equal(t, model.GameRewardLimitedByTime, limited["limited_by"])

		player = env.player(0, "192.0.2.10")
		session, first, _ = customShikakuRound(t, player)
		body = shikakuAnswer(session.Id, first)
		time.Sleep(180 * time.Second)
		exact := player.ok(http.MethodPost, shikakuPath+"/finish", body)
		assert.EqualValues(t, 1, exact["reward"])
		assert.EqualValues(t, 180, exact["progress"].(map[string]any)["seconds_today"])
	})
}

func TestGameShikakuStoredBoardAndOwnership(t *testing.T) {
	env := shikakuEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		other := env.player(0, gameTestIpB)
		session, _, second := customShikakuRound(t, player)
		time.Sleep(180 * time.Second)
		body := shikakuAnswer(session.Id, second)
		assert.Nil(t, other.ok(http.MethodGet, shikakuPath+"/state", nil)["session"])
		assert.Equal(t, gameMessage(i18n.MsgGameSessionNotFound), other.fails(http.MethodPost, shikakuPath+"/finish", body))

		for _, corrupt := range []string{
			strings.Replace(session.State, `"clues":[[4`, `"clues":[[null`, 1),
			strings.Replace(session.State, `"clues":[[4`, `"clues":[[-0`, 1),
			strings.TrimSuffix(session.State, "}") + `,"si\u007ae":8}`,
		} {
			require.NoError(t, env.db.Model(&model.GameSession{}).Where("id = ?", session.Id).Update("state", corrupt).Error)
			assert.Equal(t, gameMessage(i18n.MsgGamePlayFailed), player.fails(http.MethodGet, shikakuPath+"/state", nil))
			assert.Equal(t, gameMessage(i18n.MsgGamePlayFailed), player.fails(http.MethodPost, shikakuPath+"/finish", body))
		}
	})
}

func TestGameShikakuLocalClockAndRestart(t *testing.T) {
	env := shikakuEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		for _, level := range []int{1, 2, 3} {
			time.Sleep(950 * time.Millisecond)
			start := player.ok(http.MethodPost, shikakuPath+"/start", map[string]int{"level": level})
			session, err := model.GetUserGameSession(player.user.Id, gameShikaku, int(start["session_id"].(float64)))
			require.NoError(t, err)
			_, e, err := shikaku.Generate(level, uint32(session.Seed))
			require.NoError(t, err)
			body := shikakuAnswer(session.Id, e)
			if level == 2 {
				// A wall clock jump cannot add time while the local clock exists.
				var state shikakuState
				require.NoError(t, common.UnmarshalJsonStr(session.State, &state))
				state.StartedAtNS -= int64(180 * time.Second)
				data, err := common.Marshal(state)
				require.NoError(t, err)
				require.NoError(t, env.db.Model(session).Updates(map[string]any{"state": string(data), "created_at": session.CreatedAt - 180}).Error)
			} else {
				forgetShikakuStart(session)
			}
			time.Sleep(time.Duration(len(e))*500*time.Millisecond - time.Nanosecond)
			assert.Equal(t, gameMessage(i18n.MsgGameReplayInvalid), player.fails(http.MethodPost, shikakuPath+"/finish", body))
			time.Sleep(time.Nanosecond)
			result := player.ok(http.MethodPost, shikakuPath+"/submit", body)
			assert.EqualValues(t, level, result["score"])
			assert.Zero(t, result["reward"])
		}
	})
}

func TestGameShikakuExpiry(t *testing.T) {
	env := shikakuEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		exact, grid, _ := customShikakuRound(t, player)
		body := shikakuAnswer(exact.Id, grid)
		time.Sleep(skillSessionTTL * time.Second)
		assert.NotNil(t, player.ok(http.MethodGet, shikakuPath+"/state", nil)["session"])
		result := player.ok(http.MethodPost, shikakuPath+"/finish", body)
		assert.EqualValues(t, 16*30, result["progress"].(map[string]any)["seconds_today"])
		old, grid, _ := customShikakuRound(t, player)
		body = shikakuAnswer(old.Id, grid)
		// The coarse timestamp alone can expire a round even if the
		// nanosecond timestamp has not yet reached the TTL.
		require.NoError(t, env.db.Model(&model.GameSession{}).Where("id = ?", old.Id).
			Update("created_at", old.CreatedAt-skillSessionTTL-1).Error)
		assert.Nil(t, player.ok(http.MethodGet, shikakuPath+"/state", nil)["session"])
		assert.Equal(t, gameMessage(i18n.MsgGameSessionExpired), player.fails(http.MethodPost, shikakuPath+"/finish", body))
		require.NoError(t, env.db.Model(old).Update("created_at", old.CreatedAt).Error)
		time.Sleep(skillSessionTTL*time.Second + time.Nanosecond)
		assert.Nil(t, player.ok(http.MethodGet, shikakuPath+"/state", nil)["session"])
		assert.Equal(t, gameMessage(i18n.MsgGameSessionExpired), player.fails(http.MethodPost, shikakuPath+"/finish", body))
	})
}

func TestGameShikakuSupersededRoundCannotResume(t *testing.T) {
	env := shikakuEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		old, grid, _ := customShikakuRound(t, player)
		// Model the two rows left by concurrent starts on different nodes.
		newest := *old
		newest.Id = 0
		require.NoError(t, env.db.Create(&newest).Error)
		time.Sleep(180 * time.Second)
		view := player.ok(http.MethodGet, shikakuPath+"/state", nil)["session"].(map[string]any)
		assert.EqualValues(t, newest.Id, view["session_id"])
		body := shikakuAnswer(old.Id, grid)
		assert.Equal(t, gameMessage(i18n.MsgGameSessionNotFound), player.fails(http.MethodPost, shikakuPath+"/finish", body))
		body["session_id"] = newest.Id
		assert.EqualValues(t, 1, player.ok(http.MethodPost, shikakuPath+"/finish", body)["reward"])
		assert.Nil(t, player.ok(http.MethodGet, shikakuPath+"/state", nil)["session"])
		body["session_id"] = old.Id
		assert.Equal(t, gameMessage(i18n.MsgGameSessionNotFound), player.fails(http.MethodPost, shikakuPath+"/finish", body))
		assert.Equal(t, 1.0, player.balance())
	})
}

func TestShikakuLevelAndDailyReward(t *testing.T) {
	env := shikakuEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		for _, tc := range []struct{ level, reward, balance int }{{1, 0, 0}, {2, 1, 1}, {3, 0, 1}} {
			start := player.ok(http.MethodPost, shikakuPath+"/start", map[string]int{"level": tc.level})
			session, err := model.GetUserGameSession(player.user.Id, gameShikaku, int(start["session_id"].(float64)))
			require.NoError(t, err)
			_, rects, err := shikaku.Generate(tc.level, uint32(session.Seed))
			require.NoError(t, err)
			time.Sleep(180 * time.Second)
			receipt := player.ok(http.MethodPost, shikakuPath+"/finish", shikakuAnswer(session.Id, rects))
			assert.EqualValues(t, tc.reward, receipt["reward"])
			assert.EqualValues(t, tc.balance, player.balance())
		}
	})
}

func TestShikakuConcurrentStarts(t *testing.T) {
	env := shikakuWALEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		var starts [8]map[string]any
		var wg sync.WaitGroup
		gate := make(chan struct{})
		for i := range starts {
			wg.Go(func() {
				<-gate
				starts[i] = player.call(http.MethodPost, shikakuPath+"/start", map[string]int{"level": 2})
			})
		}
		close(gate)
		wg.Wait()
		latest, err := model.GetLatestGameSession(player.user.Id, gameShikaku)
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
				assert.Equal(t, view, player.ok(http.MethodGet, shikakuPath+"/state", nil)["session"])
			}
		}
		require.Contains(t, ids, latest.Id)
		_, rects, err := shikaku.Generate(2, uint32(latest.Seed))
		require.NoError(t, err)
		time.Sleep(180 * time.Second)
		for _, id := range ids {
			if id == latest.Id {
				continue
			}
			assert.Equal(t, gameMessage(i18n.MsgGameSessionNotFound), player.fails(http.MethodPost, shikakuPath+"/submit", shikakuAnswer(id, rects)))
		}
		answer := shikakuAnswer(latest.Id, rects)
		receipt := player.ok(http.MethodPost, shikakuPath+"/finish", answer)
		assert.EqualValues(t, 1, receipt["reward"])
		time.Sleep(skillSessionTTL*time.Second + time.Nanosecond)
		assert.Nil(t, player.ok(http.MethodGet, shikakuPath+"/state", nil)["session"])
		assert.Equal(t, receipt, player.ok(http.MethodPost, shikakuPath+"/submit", answer))
		assert.Equal(t, 1.0, player.balance())
	})
}

func TestGameShikakuExpiresDuringSettlement(t *testing.T) {
	env := shikakuEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		session, rects, _ := customShikakuRound(t, player)
		// Simulate a wait for the row lock that crosses the inclusive deadline.
		require.NoError(t, env.db.Callback().Update().Before("gorm:update").Register("test:shikaku_delay", func(tx *gorm.DB) {
			if tx.Statement.Table == "game_sessions" {
				time.Sleep(time.Nanosecond)
			}
		}))
		time.Sleep(skillSessionTTL * time.Second)
		assert.Equal(t, gameMessage(i18n.MsgGameSessionExpired), player.fails(http.MethodPost, shikakuPath+"/finish", shikakuAnswer(session.Id, rects)))
		stored, err := model.GetUserGameSession(player.user.Id, gameShikaku, session.Id)
		require.NoError(t, err)
		assert.Equal(t, model.GameSessionStatusPlaying, stored.Status)
		assert.Zero(t, player.balance())
		info := player.ok(http.MethodGet, shikakuPath, nil)
		assert.Zero(t, info["progress"].(map[string]any)["plays_today"])
		assert.Nil(t, player.ok(http.MethodGet, shikakuPath+"/state", nil)["session"])
	})
}
