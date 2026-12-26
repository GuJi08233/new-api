package controller

import (
	"encoding/json"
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
	"github.com/QuantumNous/new-api/pkg/stitches"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

const stitchesPath = "/api/game/stitches"

func stitchesEnv(t *testing.T) *gameTestEnv {
	t.Helper()
	require.NoError(t, i18n.Init())
	return newGameTestEnv(t, gameSetting(func(setting *operation_setting.GameSetting) {
		setting.Stitches.Enabled = true
	}))
}

func stitchesAnswer(id int, e stitches.Answer) map[string]any {
	return map[string]any{"session_id": id, "stitches": e}
}

func customStitchesRound(t *testing.T, player *gamePlayer) (*model.GameSession, stitches.Answer, stitches.Answer) {
	t.Helper()
	// Seven vertical strips. Permuting the six occupied rows preserves
	// all row and column clues while changing every stitch.
	p := stitches.Puzzle{Level: 2, Size: 7, RowCounts: []int{2, 2, 2, 2, 2, 2, 0}, ColCounts: []int{1, 2, 2, 2, 2, 2, 1}}
	for range 7 {
		p.Regions = append(p.Regions, []int{0, 1, 2, 3, 4, 5, 6})
	}
	var forward, reverse stitches.Answer
	for i := range 6 {
		forward = append(forward, [4]int{i, i, i, i + 1})
		reverse = append(reverse, [4]int{5 - i, i + 1, 5 - i, i})
	}
	require.True(t, stitches.Verify(p, forward))
	require.True(t, stitches.Verify(p, reverse))
	state, err := common.Marshal(stitchesState{Puzzle: p, StartedAtNS: time.Now().UnixNano()})
	require.NoError(t, err)
	session, err := model.CreateGameSession(player.user.Id, gameStitches, 42, string(state))
	require.NoError(t, err)
	return session, forward, reverse
}

func TestStitchesDisabled(t *testing.T) {
	require.NoError(t, i18n.Init())
	player := newGameTestEnv(t, gameSetting(nil)).player(0, gameTestIpA)
	disabled := gameMessage(i18n.MsgGamePlayDisabled)
	assert.Equal(t, disabled, player.fails(http.MethodGet, stitchesPath, nil))
	assert.Equal(t, disabled, player.fails(http.MethodGet, stitchesPath+"/state", nil))
	assert.Equal(t, disabled, player.fails(http.MethodPost, stitchesPath+"/start", map[string]int{"level": 1}))
	assert.Equal(t, disabled, player.fails(http.MethodPost, stitchesPath+"/finish", nil))
	assert.Equal(t, disabled, player.fails(http.MethodPost, stitchesPath+"/submit", nil))
}

func TestStitchesPublicViewAndStrictFinishEnvelope(t *testing.T) {
	env := stitchesEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		reject := func(path, raw, message string) {
			t.Helper()
			req := httptest.NewRequest(http.MethodPost, stitchesPath+path, strings.NewReader(raw))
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
		info := player.ok(http.MethodGet, stitchesPath, nil)
		assert.Equal(t, []any{
			map[string]any{"level": 1.0, "size": 5.0},
			map[string]any{"level": 2.0, "size": 7.0},
			map[string]any{"level": 3.0, "size": 9.0},
		}, info["levels"])
		expectedInfo := []string{"key", "kind", "enabled", "balance", "symbol", "game_day", "server_time", "day_ends_at", "play_turnstile", "rule", "levels", "progress", "best_score", "free_daily_limit"}
		require.Len(t, info, len(expectedInfo))
		for _, k := range expectedInfo {
			assert.Contains(t, info, k)
		}
		assert.EqualValues(t, 180, info["rule"].(map[string]any)["min_seconds_per_coin"])
		view := player.ok(http.MethodPost, stitchesPath+"/start", map[string]int{"level": 2})
		id := int(view["session_id"].(float64))
		session, err := model.GetUserGameSession(player.user.Id, gameStitches, id)
		require.NoError(t, err)
		_, solution, err := stitches.Generate(2, uint32(session.Seed))
		require.NoError(t, err)
		var state map[string]any
		require.NoError(t, common.UnmarshalJsonStr(session.State, &state))
		assert.NotContains(t, state, "solution")
		assert.NotContains(t, state, "seed")
		expected := map[string]any{
			"session_id": float64(id), "level": float64(2), "size": float64(7), "regions": state["regions"], "rowCounts": state["rowCounts"], "colCounts": state["colCounts"],
		}
		require.Equal(t, expected, view)
		private := strings.TrimSuffix(session.State, "}") + `,"solution":[],"detail":{"seed":42},"seed":42,"REGIONS":[]}`
		require.NoError(t, env.db.Model(session).Update("state", private).Error)
		assert.Equal(t, map[string]any{"session": view}, player.ok(http.MethodGet, stitchesPath+"/state", nil))
		time.Sleep(180 * time.Second)
		edges, err := common.Marshal(solution)
		require.NoError(t, err)
		prefix := `{"session_id":` + strconv.Itoa(id) + `,"stitches":`
		body := prefix + string(edges)
		for _, extra := range []string{
			`"level":1`, `"size":9`, `"level":null`, `"size":7,"size":7`, `"seed":42`, `"elapsed":300`,
			`"session_id":` + strconv.Itoa(id), `"stit\u0063hes":` + string(edges), `"Stitches":[]`,
		} {
			reject("/submit", body+","+extra+"}", i18n.MsgGameReplayInvalid)
		}
		for _, suffix := range []string{" garbage", "{}", " null", strings.Repeat(" ", gameRequestMaxBytes)} {
			reject("/finish", body+"}"+suffix, i18n.MsgGameReplayInvalid)
		}
		time.Sleep(61 * time.Second)
		for _, bad := range []string{"null", "[]", "[[]]", "[[0,0,0]]", "[[0,0,0,1,0]]", "[[0,0,0,1],[0,1,0,0]]", "[[0,0,1,1]]", "[[7,1,7,2]]", "[[0,0,0,2]]", "[[0,2,0,2]]"} {
			reject("/submit", prefix+bad+"}", i18n.MsgGameReplayInvalid)
		}
		time.Sleep(61 * time.Second) // Submit and finish share a 20 requests/minute limit.
		// Keep the rest of the answer intact to catch silent truncation.
		first := strconv.Itoa(solution[0][0])
		for _, token := range []string{"null", "-0", first + ".0", first + "e0", `"0"`, "-1", "false", "18446744073709551616"} {
			reject("/finish", prefix+"[["+token+string(edges[3:])+"}", i18n.MsgGameReplayInvalid)
		}
		reject("/submit", prefix+strings.Replace(string(edges), "]", ",0]", 1)+"}", i18n.MsgGameReplayInvalid)
		reject("/submit", strings.Replace(body, strconv.Itoa(id), "-0", 1)+"}", i18n.MsgGameReplayInvalid)
		assert.Zero(t, player.balance())
		valid := stitchesAnswer(id, solution)
		valid["size"], valid["level"] = 7, 2
		receipt := player.ok(http.MethodPost, stitchesPath+"/submit", valid)
		require.Len(t, receipt, 9)
		for _, key := range []string{"session_id", "score", "reward", "limited_by", "progress", "balance", "best_score", "rule", "free_daily_limit"} {
			assert.Contains(t, receipt, key)
		}
		assert.EqualValues(t, 1, receipt["reward"])
		require.NoError(t, env.db.Model(session).Update("detail", `{"solution":[1],"seed":42}`).Error)
		assert.Equal(t, receipt, player.ok(http.MethodPost, stitchesPath+"/finish", valid))
		reject("/finish", body+`,"solution":[]}`, i18n.MsgGameReplayInvalid)
		time.Sleep(61 * time.Second)
		for _, extra := range []string{`"size":6`, `"level":3`, `"detail":{}`, `"reward":99`, `"stitches":` + string(edges)} {
			reject("/finish", body+","+extra+"}", i18n.MsgGameReplayInvalid)
		}
		solution[0] = solution[1]
		assert.Equal(t, gameMessage(i18n.MsgGameReplayInvalid), player.fails(http.MethodPost, stitchesPath+"/submit", stitchesAnswer(id, solution)))
		assert.Equal(t, 1.0, player.balance())
	})
}

func TestStitchesConcurrentSettlement(t *testing.T) {
	for _, scenario := range []string{"same", "alternate", "mixed"} {
		t.Run(scenario, func(t *testing.T) {
			env := stitchesEnv(t)
			gameTestWAL(t, env)
			synctest.Test(t, func(t *testing.T) {
				player := env.player(0, gameTestIpA)
				session, grid, alternate := customStitchesRound(t, player)
				wrong := append(stitches.Answer(nil), grid...)
				wrong[1] = [4]int{0, 1, 0, 2}
				time.Sleep(180 * time.Second)
				var receipt map[string]any
				for range 2 {
					var responses [8]map[string]any
					var wg sync.WaitGroup
					start := make(chan struct{})
					for i := range responses {
						wg.Go(func() {
							<-start
							path := []string{stitchesPath + "/submit", stitchesPath + "/finish"}[i%2]
							answer := grid
							if scenario != "same" && i%2 == 1 {
								answer = alternate
							}
							if scenario == "mixed" && i%4 >= 2 {
								answer = wrong
							}
							responses[i] = player.call(http.MethodPost, path, stitchesAnswer(session.Id, answer))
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
				next := player.ok(http.MethodPost, stitchesPath+"/start", map[string]int{"level": 1})
				assert.Equal(t, receipt, player.ok(http.MethodPost, stitchesPath+"/submit", stitchesAnswer(session.Id, alternate)))
				active := player.ok(http.MethodGet, stitchesPath+"/state", nil)["session"]
				assert.Equal(t, next, active)
				var entries int64
				require.NoError(t, env.db.Model(&model.GameCoinLog{}).Where("user_id = ? AND type = ?", player.user.Id, model.GameCoinLogTypeGameReward).Count(&entries).Error)
				assert.EqualValues(t, 1, entries)
			})
		})
	}
}

func TestStitchesServerTimeBoundaries(t *testing.T) {
	env := stitchesEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		time.Sleep(900 * time.Millisecond)
		session, first, _ := customStitchesRound(t, player)
		// An unrelated start with a reused row ID must not block this
		// persisted round after a database switch or process restart.
		other := *session
		other.Seed++
		foreign := *session
		foreign.UserId++
		previous := *session
		previous.Id++
		stitchesStarts.Set(stitchesClockFor(&previous), time.Now().Add(time.Hour))
		defer stitchesStarts.Delete(stitchesClockFor(&previous))
		stitchesStarts.Set(stitchesClockFor(&foreign), time.Now().Add(time.Hour))
		defer stitchesStarts.Delete(stitchesClockFor(&foreign))
		stitchesStarts.Set(stitchesClockFor(&other), time.Now().Add(time.Hour))
		defer stitchesStarts.Delete(stitchesClockFor(&other))
		body := stitchesAnswer(session.Id, first)
		time.Sleep(3*time.Second - time.Nanosecond)
		assert.Equal(t, gameMessage(i18n.MsgGameReplayInvalid), player.fails(http.MethodPost, stitchesPath+"/finish", body))
		time.Sleep(time.Nanosecond)
		result := player.ok(http.MethodPost, stitchesPath+"/finish", body)
		assert.Zero(t, result["reward"])
		assert.EqualValues(t, 3, result["progress"].(map[string]any)["seconds_today"])

		player = env.player(0, gameTestIpB)
		session, first, _ = customStitchesRound(t, player)
		body = stitchesAnswer(session.Id, first)
		time.Sleep(180*time.Second - time.Nanosecond)
		limited := player.ok(http.MethodPost, stitchesPath+"/finish", body)
		assert.Zero(t, limited["reward"])
		assert.EqualValues(t, 179, limited["progress"].(map[string]any)["seconds_today"])
		assert.Equal(t, model.GameRewardLimitedByTime, limited["limited_by"])

		player = env.player(0, "192.0.2.10")
		session, first, _ = customStitchesRound(t, player)
		body = stitchesAnswer(session.Id, first)
		time.Sleep(180 * time.Second)
		exact := player.ok(http.MethodPost, stitchesPath+"/finish", body)
		assert.EqualValues(t, 1, exact["reward"])
		assert.EqualValues(t, 180, exact["progress"].(map[string]any)["seconds_today"])
	})
}

func TestGameStitchesStoredBoardAndOwnership(t *testing.T) {
	env := stitchesEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		other := env.player(0, gameTestIpB)
		session, _, second := customStitchesRound(t, player)
		time.Sleep(180 * time.Second)
		body := stitchesAnswer(session.Id, second)
		assert.Nil(t, other.ok(http.MethodGet, stitchesPath+"/state", nil)["session"])
		assert.Equal(t, gameMessage(i18n.MsgGameSessionNotFound), other.fails(http.MethodPost, stitchesPath+"/finish", body))

		// This exact answer would be payable if decoding silently padded the
		// last endpoint or accepted a noncanonical representation of zero.
		raw, err := common.Marshal(second)
		require.NoError(t, err)
		for _, bad := range []string{"[5,1,5]", "[5,1,5,null]", "[5,1,5,-0]", "[5,1,5,0.0]", "[5,1,5,0,1]"} {
			malformed := strings.Replace(string(raw), "[5,1,5,0]", bad, 1)
			assert.Equal(t, gameMessage(i18n.MsgGameReplayInvalid), player.fails(http.MethodPost, stitchesPath+"/submit", map[string]any{
				"session_id": session.Id, "stitches": json.RawMessage(malformed),
			}))
		}
		assert.Zero(t, player.balance())

		for _, corrupt := range []string{
			strings.Replace(session.State, `[[0,`, `[[null,`, 1),
			strings.Replace(session.State, `[[0,`, `[[-0,`, 1),
			strings.Replace(session.State, `[[0,`, `[[0.0,`, 1),
			strings.Replace(session.State, `"colCounts":[1`, `"colCounts":[6`, 1),
			strings.Replace(session.State, `"regions":[`, `"regions":[[],`, 1),
			strings.TrimSuffix(session.State, "}") + `,"si\u007ae":7}`,
		} {
			require.NoError(t, env.db.Model(&model.GameSession{}).Where("id = ?", session.Id).Update("state", corrupt).Error)
			assert.Equal(t, gameMessage(i18n.MsgGamePlayFailed), player.fails(http.MethodGet, stitchesPath+"/state", nil))
			assert.Equal(t, gameMessage(i18n.MsgGamePlayFailed), player.fails(http.MethodPost, stitchesPath+"/finish", body))
		}
	})
}

func TestGameStitchesLocalClockAndRestart(t *testing.T) {
	env := stitchesEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		for _, level := range []int{1, 2, 3} {
			time.Sleep(950 * time.Millisecond)
			start := player.ok(http.MethodPost, stitchesPath+"/start", map[string]int{"level": level})
			session, err := model.GetUserGameSession(player.user.Id, gameStitches, int(start["session_id"].(float64)))
			require.NoError(t, err)
			_, e, err := stitches.Generate(level, uint32(session.Seed))
			require.NoError(t, err)
			body := stitchesAnswer(session.Id, e)
			if level == 2 {
				// A wall clock jump cannot add time while the local clock exists.
				var state stitchesState
				require.NoError(t, common.UnmarshalJsonStr(session.State, &state))
				state.StartedAtNS -= int64(180 * time.Second)
				data, err := common.Marshal(state)
				require.NoError(t, err)
				require.NoError(t, env.db.Model(session).Updates(map[string]any{"state": string(data), "created_at": session.CreatedAt - 180}).Error)
			} else {
				stitchesStarts.Delete(stitchesClockFor(session))
			}
			time.Sleep(time.Duration(len(e))*500*time.Millisecond - time.Nanosecond)
			assert.Equal(t, gameMessage(i18n.MsgGameReplayInvalid), player.fails(http.MethodPost, stitchesPath+"/finish", body))
			time.Sleep(time.Nanosecond)
			result := player.ok(http.MethodPost, stitchesPath+"/submit", body)
			assert.EqualValues(t, level, result["score"])
			assert.Zero(t, result["reward"])
		}
	})
}

func TestGameStitchesExpiry(t *testing.T) {
	env := stitchesEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		exact, grid, _ := customStitchesRound(t, player)
		body := stitchesAnswer(exact.Id, grid)
		time.Sleep(skillSessionTTL * time.Second)
		assert.NotNil(t, player.ok(http.MethodGet, stitchesPath+"/state", nil)["session"])
		result := player.ok(http.MethodPost, stitchesPath+"/finish", body)
		assert.EqualValues(t, 6*30, result["progress"].(map[string]any)["seconds_today"])
		old, grid, _ := customStitchesRound(t, player)
		body = stitchesAnswer(old.Id, grid)
		// The coarse timestamp alone can expire a round even if the
		// nanosecond timestamp has not yet reached the TTL.
		require.NoError(t, env.db.Model(&model.GameSession{}).Where("id = ?", old.Id).
			Update("created_at", old.CreatedAt-skillSessionTTL-1).Error)
		assert.Nil(t, player.ok(http.MethodGet, stitchesPath+"/state", nil)["session"])
		assert.Equal(t, gameMessage(i18n.MsgGameSessionExpired), player.fails(http.MethodPost, stitchesPath+"/finish", body))
		require.NoError(t, env.db.Model(old).Update("created_at", old.CreatedAt).Error)
		time.Sleep(skillSessionTTL*time.Second + time.Nanosecond)
		assert.Nil(t, player.ok(http.MethodGet, stitchesPath+"/state", nil)["session"])
		assert.Equal(t, gameMessage(i18n.MsgGameSessionExpired), player.fails(http.MethodPost, stitchesPath+"/finish", body))
	})
}

func TestGameStitchesSupersededRoundCannotResume(t *testing.T) {
	env := stitchesEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		old, grid, _ := customStitchesRound(t, player)
		// Model the two rows left by concurrent starts on different nodes.
		newest := *old
		newest.Id = 0
		require.NoError(t, env.db.Create(&newest).Error)
		time.Sleep(180 * time.Second)
		view := player.ok(http.MethodGet, stitchesPath+"/state", nil)["session"].(map[string]any)
		assert.EqualValues(t, newest.Id, view["session_id"])
		body := stitchesAnswer(old.Id, grid)
		assert.Equal(t, gameMessage(i18n.MsgGameSessionNotFound), player.fails(http.MethodPost, stitchesPath+"/finish", body))
		body["session_id"] = newest.Id
		assert.EqualValues(t, 1, player.ok(http.MethodPost, stitchesPath+"/finish", body)["reward"])
		assert.Nil(t, player.ok(http.MethodGet, stitchesPath+"/state", nil)["session"])
		body["session_id"] = old.Id
		assert.Equal(t, gameMessage(i18n.MsgGameSessionNotFound), player.fails(http.MethodPost, stitchesPath+"/finish", body))
		assert.Equal(t, 1.0, player.balance())
	})
}

func TestStitchesLevelAndDailyReward(t *testing.T) {
	env := stitchesEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		for _, tc := range []struct{ level, reward, balance int }{{1, 0, 0}, {2, 1, 1}, {3, 0, 1}} {
			start := player.ok(http.MethodPost, stitchesPath+"/start", map[string]int{"level": tc.level})
			session, err := model.GetUserGameSession(player.user.Id, gameStitches, int(start["session_id"].(float64)))
			require.NoError(t, err)
			_, edges, err := stitches.Generate(tc.level, uint32(session.Seed))
			require.NoError(t, err)
			time.Sleep(180 * time.Second)
			receipt := player.ok(http.MethodPost, stitchesPath+"/finish", stitchesAnswer(session.Id, edges))
			assert.EqualValues(t, tc.reward, receipt["reward"])
			assert.EqualValues(t, tc.balance, player.balance())
		}
	})
}

func TestStitchesConcurrentStarts(t *testing.T) {
	env := stitchesEnv(t)
	gameTestWAL(t, env)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		var starts [8]map[string]any
		var wg sync.WaitGroup
		gate := make(chan struct{})
		for i := range starts {
			wg.Go(func() {
				<-gate
				starts[i] = player.call(http.MethodPost, stitchesPath+"/start", map[string]int{"level": 2})
			})
		}
		close(gate)
		wg.Wait()
		latest, err := model.GetLatestGameSession(player.user.Id, gameStitches)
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
				assert.Equal(t, view, player.ok(http.MethodGet, stitchesPath+"/state", nil)["session"])
			}
		}
		require.Contains(t, ids, latest.Id)
		_, edges, err := stitches.Generate(2, uint32(latest.Seed))
		require.NoError(t, err)
		time.Sleep(180 * time.Second)
		for _, id := range ids {
			if id == latest.Id {
				continue
			}
			assert.Equal(t, gameMessage(i18n.MsgGameSessionNotFound), player.fails(http.MethodPost, stitchesPath+"/submit", stitchesAnswer(id, edges)))
		}
		answer := stitchesAnswer(latest.Id, edges)
		receipt := player.ok(http.MethodPost, stitchesPath+"/finish", answer)
		assert.EqualValues(t, 1, receipt["reward"])
		time.Sleep(skillSessionTTL*time.Second + time.Nanosecond)
		assert.Nil(t, player.ok(http.MethodGet, stitchesPath+"/state", nil)["session"])
		assert.Equal(t, receipt, player.ok(http.MethodPost, stitchesPath+"/submit", answer))
		assert.Equal(t, 1.0, player.balance())
	})
}

func TestGameStitchesExpiresDuringSettlement(t *testing.T) {
	env := stitchesEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		session, edges, _ := customStitchesRound(t, player)
		// Simulate a wait for the row lock that crosses the inclusive deadline.
		require.NoError(t, env.db.Callback().Update().Before("gorm:update").Register("test:stitches_delay", func(tx *gorm.DB) {
			if tx.Statement.Table == "game_sessions" {
				time.Sleep(time.Nanosecond)
			}
		}))
		time.Sleep(skillSessionTTL * time.Second)
		assert.Equal(t, gameMessage(i18n.MsgGameSessionExpired), player.fails(http.MethodPost, stitchesPath+"/finish", stitchesAnswer(session.Id, edges)))
		stored, err := model.GetUserGameSession(player.user.Id, gameStitches, session.Id)
		require.NoError(t, err)
		assert.Equal(t, model.GameSessionStatusPlaying, stored.Status)
		assert.Zero(t, player.balance())
		info := player.ok(http.MethodGet, stitchesPath, nil)
		assert.Zero(t, info["progress"].(map[string]any)["plays_today"])
		assert.Nil(t, player.ok(http.MethodGet, stitchesPath+"/state", nil)["session"])
	})
}

func TestGameStitchesLocalExpiryRollsBackReward(t *testing.T) {
	env := stitchesEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		session, answer, _ := customStitchesRound(t, player)
		// The local clock reaches the limit a second before the stored one.
		key := stitchesClockFor(session)
		stitchesStarts.Set(key, time.Now().Add(-time.Second))
		defer stitchesStarts.Delete(key)
		require.NoError(t, env.db.Callback().Create().After("gorm:create").Register("test:stitches_reward_delay", func(tx *gorm.DB) {
			if tx.Statement.Table == "game_coin_logs" {
				// Eviction must not relax the deadline of an in-flight request.
				stitchesStarts.Delete(key)
				time.Sleep(time.Nanosecond)
			}
		}))
		time.Sleep((skillSessionTTL - 1) * time.Second)
		require.NotNil(t, player.ok(http.MethodGet, stitchesPath+"/state", nil)["session"])
		assert.Equal(t, gameMessage(i18n.MsgGameSessionExpired), player.fails(http.MethodPost, stitchesPath+"/submit", stitchesAnswer(session.Id, answer)))
		stored, err := model.GetUserGameSession(player.user.Id, gameStitches, session.Id)
		require.NoError(t, err)
		assert.Equal(t, model.GameSessionStatusPlaying, stored.Status)
		assert.Zero(t, player.balance())
		var entries int64
		require.NoError(t, env.db.Model(&model.GameCoinLog{}).Where("user_id = ?", player.user.Id).Count(&entries).Error)
		assert.Zero(t, entries)
		info := player.ok(http.MethodGet, stitchesPath, nil)
		assert.Zero(t, info["progress"].(map[string]any)["plays_today"])
	})
}
