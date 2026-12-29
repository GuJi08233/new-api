/*
Copyright (C) 2025 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

For commercial licensing, please contact support@quantumnous.com
*/

package controller

import (
	"errors"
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
	"github.com/QuantumNous/new-api/pkg/reflectlink"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

const reflectlinkPath = "/api/game/reflectlink"

func reflectlinkEnv(t *testing.T) *gameTestEnv {
	t.Helper()
	require.NoError(t, i18n.Init())
	return newGameTestEnv(t, gameSetting(func(setting *operation_setting.GameSetting) {
		setting.Reflectlink.Enabled = true
	}))
}

func reflectlinkAnswer(id int, e reflectlink.Edges) map[string]any {
	return map[string]any{"session_id": id, "hEdges": e.HEdges, "vEdges": e.VEdges}
}

func customReflectlinkRound(t *testing.T, player *gamePlayer) (*model.GameSession, reflectlink.Edges, reflectlink.Edges) {
	t.Helper()
	// The top side can turn inward between the two unnumbered mirrors.
	p := reflectlink.Puzzle{Level: 2, Size: 6, Mirrors: make([][]int, 6), Clues: make([][]int, 6)}
	for i := range 6 {
		p.Mirrors[i] = make([]int, 6)
		p.Clues[i] = []int{-1, -1, -1, -1, -1, -1}
	}
	p.Mirrors[0][0], p.Mirrors[0][3], p.Mirrors[3][0], p.Mirrors[3][3] = 3, 4, 1, 2
	p.Clues[3][0] = 7
	rectangle := func() reflectlink.Edges {
		e := reflectlink.Edges{HEdges: make([][]int, 6), VEdges: make([][]int, 5)}
		for i := range 6 {
			e.HEdges[i] = make([]int, 5)
		}
		for i := range 5 {
			e.VEdges[i] = make([]int, 6)
		}
		for i := range 3 {
			e.HEdges[0][i], e.HEdges[3][i] = 1, 1
			e.VEdges[i][0], e.VEdges[i][3] = 1, 1
		}
		return e
	}
	first, second := rectangle(), rectangle()
	second.HEdges[0][1], second.HEdges[1][1] = 0, 1
	second.VEdges[0][1], second.VEdges[0][2] = 1, 1
	require.True(t, reflectlink.Verify(p, first))
	require.True(t, reflectlink.Verify(p, second))
	state, err := common.Marshal(reflectlinkState{Puzzle: p, StartedAtNS: time.Now().UnixNano()})
	require.NoError(t, err)
	session, err := model.CreateGameSession(player.user.Id, gameReflectlink, 42, string(state))
	require.NoError(t, err)
	return session, first, second
}

func TestReflectlinkDisabled(t *testing.T) {
	require.NoError(t, i18n.Init())
	player := newGameTestEnv(t, gameSetting(nil)).player(0, gameTestIpA)
	disabled := gameMessage(i18n.MsgGamePlayDisabled)
	assert.Equal(t, disabled, player.fails(http.MethodGet, reflectlinkPath, nil))
	assert.Equal(t, disabled, player.fails(http.MethodGet, reflectlinkPath+"/state", nil))
	assert.Equal(t, disabled, player.fails(http.MethodPost, reflectlinkPath+"/start", map[string]int{"level": 1}))
	assert.Equal(t, disabled, player.fails(http.MethodPost, reflectlinkPath+"/finish", nil))
	assert.Equal(t, disabled, player.fails(http.MethodPost, reflectlinkPath+"/submit", nil))
}

func TestReflectlinkInfoHidesStorageErrors(t *testing.T) {
	env := reflectlinkEnv(t)
	player := env.player(0, gameTestIpA)
	require.NoError(t, env.db.Callback().Row().Before("gorm:row").Register("reflectlink:progress-error", func(tx *gorm.DB) {
		if _, ok := tx.Statement.Model.(*model.GameRewardDay); ok {
			tx.AddError(errors.New("private reward counter detail"))
		}
	}))
	assert.Equal(t, map[string]any{
		"success": false, "message": gameMessage(i18n.MsgGamePlayFailed),
	}, player.call(http.MethodGet, reflectlinkPath, nil))
}

func TestReflectlinkRejectedStartPreservesCurrentBoard(t *testing.T) {
	env := reflectlinkEnv(t)
	player := env.player(0, gameTestIpA)
	body := map[string]int{"level": 1}
	first := player.ok(http.MethodPost, reflectlinkPath+"/start", body)

	previous := common.TurnstileCheckEnabled
	common.TurnstileCheckEnabled = true
	t.Cleanup(func() { common.TurnstileCheckEnabled = previous })
	setting := operation_setting.GetGameSetting().Clone()
	setting.PlayTurnstileEnabled = true
	operation_setting.SetGameSettingForTest(setting)
	assert.Equal(t, gameMessage(i18n.MsgGameTurnstileRequired), player.fails(http.MethodPost, reflectlinkPath+"/start", body))
	assert.Equal(t, first, player.ok(http.MethodGet, reflectlinkPath+"/state", nil)["session"])

	// A storage failure after the new ID was allocated must roll back
	// both that row and the deletion of the previous game.
	common.TurnstileCheckEnabled = false
	require.NoError(t, env.db.Callback().Update().Before("gorm:update").Register("test:reflectlink_start_failure", func(tx *gorm.DB) {
		if tx.Statement.Table == "game_sessions" {
			tx.AddError(errors.New("failed to persist private game state"))
		}
	}))
	assert.Equal(t, gameMessage(i18n.MsgGameStartFailed), player.fails(http.MethodPost, reflectlinkPath+"/start", body))
	assert.Equal(t, first, player.ok(http.MethodGet, reflectlinkPath+"/state", nil)["session"])
}

func TestReflectlinkPublicViewAndStrictFinishEnvelope(t *testing.T) {
	env := reflectlinkEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		reject := func(path, raw, message string) {
			t.Helper()
			req := httptest.NewRequest(http.MethodPost, reflectlinkPath+path, strings.NewReader(raw))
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
		info := player.ok(http.MethodGet, reflectlinkPath, nil)
		assert.Equal(t, []any{
			map[string]any{"level": 1.0, "size": 5.0},
			map[string]any{"level": 2.0, "size": 6.0},
			map[string]any{"level": 3.0, "size": 7.0},
		}, info["levels"])
		expectedInfo := []string{"key", "kind", "enabled", "balance", "symbol", "game_day", "server_time", "day_ends_at", "play_turnstile", "rule", "levels", "progress", "best_score", "free_daily_limit"}
		require.Len(t, info, len(expectedInfo))
		for _, k := range expectedInfo {
			assert.Contains(t, info, k)
		}
		assert.EqualValues(t, 180, info["rule"].(map[string]any)["min_seconds_per_coin"])
		view := player.ok(http.MethodPost, reflectlinkPath+"/start", map[string]int{"level": 2})
		id := int(view["session_id"].(float64))
		session, err := model.GetUserGameSession(player.user.Id, gameReflectlink, id)
		require.NoError(t, err)
		_, solution, err := reflectlink.Generate(2, uint32(session.Seed))
		require.NoError(t, err)
		var state map[string]any
		require.NoError(t, common.UnmarshalJsonStr(session.State, &state))
		assert.NotContains(t, state, "solution")
		assert.NotContains(t, state, "seed")
		expected := map[string]any{
			"session_id": float64(id), "level": float64(2), "size": float64(6), "mirrors": state["mirrors"], "clues": state["clues"],
		}
		require.Equal(t, expected, view)
		private := strings.TrimSuffix(session.State, "}") + `,"solution":[],"detail":{"seed":42},"seed":42,"CLUES":[]}`
		require.NoError(t, env.db.Model(session).Update("state", private).Error)
		assert.Equal(t, map[string]any{"session": view}, player.ok(http.MethodGet, reflectlinkPath+"/state", nil))
		time.Sleep(180 * time.Second)
		h, err := common.Marshal(solution.HEdges)
		require.NoError(t, err)
		v, err := common.Marshal(solution.VEdges)
		require.NoError(t, err)
		prefix := `{"session_id":` + strconv.Itoa(id) + `,"hEdges":`
		body := prefix + string(h) + `,"vEdges":` + string(v)
		for _, extra := range []string{
			`"level":1`, `"size":10`, `"level":null`, `"size":6,"size":6`, `"seed":42`, `"elapsed":300`,
			`"session_id":` + strconv.Itoa(id), `"h\u0045dges":` + string(h), `"vEdges":` + string(v), `"HEdges":[]`,
		} {
			reject("/submit", body+","+extra+"}", i18n.MsgGameReplayInvalid)
		}
		for _, suffix := range []string{" garbage", "{}", " null", strings.Repeat(" ", gameRequestMaxBytes)} {
			reject("/finish", body+"}"+suffix, i18n.MsgGameReplayInvalid)
		}
		time.Sleep(61 * time.Second)
		for _, token := range []string{"null", "-0", "0.0", "0e0", `"0"`, "2", "-1", "false", "18446744073709551616"} {
			reject("/submit", prefix+strings.Replace(string(h), "0", token, 1)+`,"vEdges":`+string(v)+"}", i18n.MsgGameReplayInvalid)
		}
		for _, raw := range []string{
			prefix + "[]}", prefix + string(h) + "}", prefix + `null,"vEdges":` + string(v) + "}",
			strings.Replace(body, "[[", "[[0,", 1) + "}", strings.Replace(body, "[[", "[[],[", 1) + "}",
			strings.Replace(body, string(v), "[[1]]", 1) + "}", strings.Replace(body, string(h), "[1,0]", 1) + "}",
			strings.Replace(body, strconv.Itoa(id), "-0", 1) + "}",
		} {
			reject("/finish", raw, i18n.MsgGameReplayInvalid)
		}
		assert.Zero(t, player.balance())
		valid := reflectlinkAnswer(id, solution)
		valid["size"], valid["level"] = 6, 2
		receipt := player.ok(http.MethodPost, reflectlinkPath+"/submit", valid)
		require.Len(t, receipt, 9)
		for _, key := range []string{"session_id", "score", "reward", "limited_by", "progress", "balance", "best_score", "rule", "free_daily_limit"} {
			assert.Contains(t, receipt, key)
		}
		assert.EqualValues(t, 1, receipt["reward"])
		require.NoError(t, env.db.Model(session).Update("detail", `{"solution":[1],"seed":42}`).Error)
		assert.Equal(t, receipt, player.ok(http.MethodPost, reflectlinkPath+"/finish", valid))
		reject("/finish", body+`,"solution":[]}`, i18n.MsgGameReplayInvalid)
		time.Sleep(61 * time.Second)
		for _, extra := range []string{`"size":5`, `"level":3`, `"detail":{}`, `"reward":99`, `"v\u0045dges":` + string(v)} {
			reject("/finish", body+","+extra+"}", i18n.MsgGameReplayInvalid)
		}
		solution.HEdges[0][0] ^= 1
		assert.Equal(t, gameMessage(i18n.MsgGameReplayInvalid), player.fails(http.MethodPost, reflectlinkPath+"/submit", reflectlinkAnswer(id, solution)))
		assert.Equal(t, 1.0, player.balance())
	})
}

func TestReflectlinkConcurrentSettlement(t *testing.T) {
	for _, scenario := range []string{"same", "alternate", "mixed"} {
		t.Run(scenario, func(t *testing.T) {
			env := reflectlinkEnv(t)
			gameTestWAL(t, env)
			synctest.Test(t, func(t *testing.T) {
				player := env.player(0, gameTestIpA)
				session, grid, alternate := customReflectlinkRound(t, player)
				// An answer from another puzzle must fail even after settlement.
				_, wrong, err := reflectlink.Generate(2, 42)
				require.NoError(t, err)
				var state reflectlinkState
				require.NoError(t, common.UnmarshalJsonStr(session.State, &state))
				require.False(t, reflectlink.Verify(state.Puzzle, wrong))
				time.Sleep(180 * time.Second)
				var receipt map[string]any
				for range 2 {
					var responses [8]map[string]any
					var wg sync.WaitGroup
					start := make(chan struct{})
					for i := range responses {
						wg.Go(func() {
							<-start
							path := []string{reflectlinkPath + "/submit", reflectlinkPath + "/finish"}[i%2]
							answer := grid
							if scenario != "same" && i%2 == 1 {
								answer = alternate
							}
							if scenario == "mixed" && i%4 >= 2 {
								answer = wrong
							}
							responses[i] = player.call(http.MethodPost, path, reflectlinkAnswer(session.Id, answer))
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
				next := player.ok(http.MethodPost, reflectlinkPath+"/start", map[string]int{"level": 1})
				assert.Equal(t, receipt, player.ok(http.MethodPost, reflectlinkPath+"/submit", reflectlinkAnswer(session.Id, alternate)))
				active := player.ok(http.MethodGet, reflectlinkPath+"/state", nil)["session"]
				assert.Equal(t, next, active)
				var entries int64
				require.NoError(t, env.db.Model(&model.GameCoinLog{}).Where("user_id = ? AND type = ?", player.user.Id, model.GameCoinLogTypeGameReward).Count(&entries).Error)
				assert.EqualValues(t, 1, entries)
			})
		})
	}
}

func TestReflectlinkServerTimeBoundaries(t *testing.T) {
	env := reflectlinkEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		time.Sleep(900 * time.Millisecond)
		session, first, _ := customReflectlinkRound(t, player)
		// An unrelated start with a reused row ID must not block this
		// persisted round after a database switch or process restart.
		other := *session
		other.Seed++
		foreign := *session
		foreign.UserId++
		previous := *session
		previous.Id++
		reflectlinkStarts.Set(reflectlinkClockFor(&previous), time.Now().Add(time.Hour))
		defer reflectlinkStarts.Delete(reflectlinkClockFor(&previous))
		reflectlinkStarts.Set(reflectlinkClockFor(&foreign), time.Now().Add(time.Hour))
		defer reflectlinkStarts.Delete(reflectlinkClockFor(&foreign))
		reflectlinkStarts.Set(reflectlinkClockFor(&other), time.Now().Add(time.Hour))
		defer reflectlinkStarts.Delete(reflectlinkClockFor(&other))
		body := reflectlinkAnswer(session.Id, first)
		// Even a one-nanosecond negative elapsed time invalidates the round.
		key := reflectlinkClockFor(session)
		reflectlinkStarts.Set(key, time.Now().Add(time.Nanosecond))
		assert.Nil(t, player.ok(http.MethodGet, reflectlinkPath+"/state", nil)["session"])
		assert.Equal(t, gameMessage(i18n.MsgGameSessionExpired), player.fails(http.MethodPost, reflectlinkPath+"/finish", body))
		reflectlinkStarts.Delete(key)
		time.Sleep(3*time.Second - time.Nanosecond)
		assert.Equal(t, gameMessage(i18n.MsgGameReplayInvalid), player.fails(http.MethodPost, reflectlinkPath+"/finish", body))
		time.Sleep(time.Nanosecond)
		result := player.ok(http.MethodPost, reflectlinkPath+"/finish", body)
		assert.Zero(t, result["reward"])
		assert.EqualValues(t, 3, result["progress"].(map[string]any)["seconds_today"])

		player = env.player(0, gameTestIpB)
		session, first, _ = customReflectlinkRound(t, player)
		body = reflectlinkAnswer(session.Id, first)
		time.Sleep(180*time.Second - time.Nanosecond)
		limited := player.ok(http.MethodPost, reflectlinkPath+"/finish", body)
		assert.Zero(t, limited["reward"])
		assert.EqualValues(t, 179, limited["progress"].(map[string]any)["seconds_today"])
		assert.Equal(t, model.GameRewardLimitedByTime, limited["limited_by"])

		player = env.player(0, "192.0.2.10")
		session, first, _ = customReflectlinkRound(t, player)
		body = reflectlinkAnswer(session.Id, first)
		time.Sleep(180 * time.Second)
		exact := player.ok(http.MethodPost, reflectlinkPath+"/finish", body)
		assert.EqualValues(t, 1, exact["reward"])
		assert.EqualValues(t, 180, exact["progress"].(map[string]any)["seconds_today"])
	})
}

func TestGameReflectlinkStoredBoardAndOwnership(t *testing.T) {
	env := reflectlinkEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		other := env.player(0, gameTestIpB)
		session, _, second := customReflectlinkRound(t, player)
		time.Sleep(180 * time.Second)
		body := reflectlinkAnswer(session.Id, second)
		assert.Nil(t, other.ok(http.MethodGet, reflectlinkPath+"/state", nil)["session"])
		assert.Equal(t, gameMessage(i18n.MsgGameSessionNotFound), other.fails(http.MethodPost, reflectlinkPath+"/finish", body))

		for _, corrupt := range []string{
			strings.Replace(session.State, "[[3", "[[null", 1),
			strings.Replace(session.State, "[[3", "[[-0", 1),
			strings.Replace(session.State, "[[3", "[[1", 1),
			strings.Replace(session.State, "[[3", "[[5", 1),
			strings.Replace(session.State, "[[-1", "[[2", 1),
			strings.Replace(session.State, "[[-1", "[[-0", 1),
			strings.Replace(session.State, `"mirrors"`, `"MIRRORS"`, 1),
			strings.TrimSuffix(session.State, "}") + `,"mirrors":[]}`,
			strings.TrimSuffix(session.State, "}") + `,"clues":[]}`,
			strings.TrimSuffix(session.State, "}") + `,"si\u007ae":8}`,
		} {
			require.NoError(t, env.db.Model(&model.GameSession{}).Where("id = ?", session.Id).Update("state", corrupt).Error)
			assert.Equal(t, gameMessage(i18n.MsgGamePlayFailed), player.fails(http.MethodGet, reflectlinkPath+"/state", nil))
			assert.Equal(t, gameMessage(i18n.MsgGamePlayFailed), player.fails(http.MethodPost, reflectlinkPath+"/finish", body))
		}
	})
}

func TestGameReflectlinkLocalClockAndRestart(t *testing.T) {
	env := reflectlinkEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		for _, level := range []int{1, 2, 3} {
			time.Sleep(950 * time.Millisecond)
			start := player.ok(http.MethodPost, reflectlinkPath+"/start", map[string]int{"level": level})
			session, err := model.GetUserGameSession(player.user.Id, gameReflectlink, int(start["session_id"].(float64)))
			require.NoError(t, err)
			_, e, err := reflectlink.Generate(level, uint32(session.Seed))
			require.NoError(t, err)
			body := reflectlinkAnswer(session.Id, e)
			if level == 2 {
				// A wall clock jump cannot add time while the local clock exists.
				var state reflectlinkState
				require.NoError(t, common.UnmarshalJsonStr(session.State, &state))
				state.StartedAtNS -= int64(180 * time.Second)
				data, err := common.Marshal(state)
				require.NoError(t, err)
				require.NoError(t, env.db.Model(session).Updates(map[string]any{"state": string(data), "created_at": session.CreatedAt - 180}).Error)
			} else {
				reflectlinkStarts.Delete(reflectlinkClockFor(session))
			}
			time.Sleep(time.Duration(e.Length())*250*time.Millisecond - time.Nanosecond)
			assert.Equal(t, gameMessage(i18n.MsgGameReplayInvalid), player.fails(http.MethodPost, reflectlinkPath+"/finish", body))
			time.Sleep(time.Nanosecond)
			result := player.ok(http.MethodPost, reflectlinkPath+"/submit", body)
			assert.EqualValues(t, level, result["score"])
			assert.Zero(t, result["reward"])
		}
	})
}

func TestReflectlinkStartWaitIsNotPlayTime(t *testing.T) {
	env := reflectlinkEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		// A delayed write must not let a player submit immediately or
		// reach the reward threshold a second before the board is old enough.
		require.NoError(t, env.db.Callback().Create().Before("gorm:create").Register("test:reflectlink_start_wait", func(tx *gorm.DB) {
			if tx.Statement.Table == "game_sessions" {
				time.Sleep(20 * time.Second)
			}
		}))
		start := player.ok(http.MethodPost, reflectlinkPath+"/start", map[string]int{"level": 2})
		session, err := model.GetUserGameSession(player.user.Id, gameReflectlink, int(start["session_id"].(float64)))
		require.NoError(t, err)
		_, edges, err := reflectlink.Generate(2, uint32(session.Seed))
		require.NoError(t, err)
		answer := reflectlinkAnswer(session.Id, edges)
		assert.Equal(t, gameMessage(i18n.MsgGameReplayInvalid), player.fails(http.MethodPost, reflectlinkPath+"/submit", answer))

		reflectlinkStarts.Delete(reflectlinkClockFor(session))
		time.Sleep(180*time.Second - time.Nanosecond)
		result := player.ok(http.MethodPost, reflectlinkPath+"/finish", answer)
		assert.Zero(t, result["reward"])
		assert.EqualValues(t, 179, result["progress"].(map[string]any)["seconds_today"])
		assert.Zero(t, player.balance())
	})
}

func TestReflectlinkSubmitWaitIsNotPlayTime(t *testing.T) {
	env := reflectlinkEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		session, grid, _ := customReflectlinkRound(t, player)
		body := reflectlinkAnswer(session.Id, grid)
		// Each lookup crosses a threshold after the request was received.
		// Neither the minimum solve time nor the payout uses that extra time.
		require.NoError(t, env.db.Callback().Query().Before("gorm:query").Register("test:reflectlink_read_wait", func(tx *gorm.DB) {
			if tx.Statement.Table == "game_sessions" {
				time.Sleep(time.Second)
			}
		}))
		start := time.Now()
		time.Sleep(3*time.Second - time.Nanosecond)
		assert.Equal(t, gameMessage(i18n.MsgGameReplayInvalid), player.fails(http.MethodPost, reflectlinkPath+"/submit", body))
		require.Greater(t, time.Since(start), 3*time.Second)

		time.Sleep(179*time.Second - time.Since(start))
		receipt := player.ok(http.MethodPost, reflectlinkPath+"/finish", body)
		require.GreaterOrEqual(t, time.Since(start), 180*time.Second)
		assert.EqualValues(t, 179, receipt["progress"].(map[string]any)["seconds_today"])
		assert.Equal(t, model.GameRewardLimitedByTime, receipt["limited_by"])
		assert.Zero(t, receipt["reward"])
		assert.Zero(t, player.balance())
	})
}

func TestGameReflectlinkExpiry(t *testing.T) {
	env := reflectlinkEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		exact, grid, _ := customReflectlinkRound(t, player)
		body := reflectlinkAnswer(exact.Id, grid)
		time.Sleep(skillSessionTTL * time.Second)
		assert.NotNil(t, player.ok(http.MethodGet, reflectlinkPath+"/state", nil)["session"])
		result := player.ok(http.MethodPost, reflectlinkPath+"/finish", body)
		assert.EqualValues(t, 12*15, result["progress"].(map[string]any)["seconds_today"])
		old, grid, _ := customReflectlinkRound(t, player)
		body = reflectlinkAnswer(old.Id, grid)
		// The coarse timestamp alone can expire a round even if the
		// nanosecond timestamp has not yet reached the TTL.
		require.NoError(t, env.db.Model(&model.GameSession{}).Where("id = ?", old.Id).
			Update("created_at", old.CreatedAt-skillSessionTTL-1).Error)
		assert.Nil(t, player.ok(http.MethodGet, reflectlinkPath+"/state", nil)["session"])
		assert.Equal(t, gameMessage(i18n.MsgGameSessionExpired), player.fails(http.MethodPost, reflectlinkPath+"/finish", body))
		require.NoError(t, env.db.Model(old).Update("created_at", old.CreatedAt).Error)
		time.Sleep(skillSessionTTL*time.Second + time.Nanosecond)
		assert.Nil(t, player.ok(http.MethodGet, reflectlinkPath+"/state", nil)["session"])
		assert.Equal(t, gameMessage(i18n.MsgGameSessionExpired), player.fails(http.MethodPost, reflectlinkPath+"/finish", body))
	})
}

func TestGameReflectlinkSupersededRoundCannotResume(t *testing.T) {
	env := reflectlinkEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		old, grid, _ := customReflectlinkRound(t, player)
		// Model the two rows left by concurrent starts on different nodes.
		newest := *old
		newest.Id = 0
		require.NoError(t, env.db.Create(&newest).Error)
		time.Sleep(180 * time.Second)
		view := player.ok(http.MethodGet, reflectlinkPath+"/state", nil)["session"].(map[string]any)
		assert.EqualValues(t, newest.Id, view["session_id"])
		body := reflectlinkAnswer(old.Id, grid)
		assert.Equal(t, gameMessage(i18n.MsgGameSessionNotFound), player.fails(http.MethodPost, reflectlinkPath+"/finish", body))
		body["session_id"] = newest.Id
		assert.EqualValues(t, 1, player.ok(http.MethodPost, reflectlinkPath+"/finish", body)["reward"])
		assert.Nil(t, player.ok(http.MethodGet, reflectlinkPath+"/state", nil)["session"])
		body["session_id"] = old.Id
		assert.Equal(t, gameMessage(i18n.MsgGameSessionNotFound), player.fails(http.MethodPost, reflectlinkPath+"/finish", body))
		assert.Equal(t, 1.0, player.balance())
	})
}

func TestReflectlinkLevelAndDailyReward(t *testing.T) {
	env := reflectlinkEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		for _, tc := range []struct{ level, reward, balance int }{{1, 0, 0}, {2, 1, 1}, {3, 0, 1}} {
			start := player.ok(http.MethodPost, reflectlinkPath+"/start", map[string]int{"level": tc.level})
			session, err := model.GetUserGameSession(player.user.Id, gameReflectlink, int(start["session_id"].(float64)))
			require.NoError(t, err)
			_, edges, err := reflectlink.Generate(tc.level, uint32(session.Seed))
			require.NoError(t, err)
			time.Sleep(180 * time.Second)
			receipt := player.ok(http.MethodPost, reflectlinkPath+"/finish", reflectlinkAnswer(session.Id, edges))
			assert.EqualValues(t, tc.reward, receipt["reward"])
			assert.EqualValues(t, tc.balance, player.balance())
		}
	})
}

func TestReflectlinkConcurrentStarts(t *testing.T) {
	env := reflectlinkEnv(t)
	gameTestWAL(t, env)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		var starts [8]map[string]any
		var wg sync.WaitGroup
		gate := make(chan struct{})
		for i := range starts {
			wg.Go(func() {
				<-gate
				starts[i] = player.call(http.MethodPost, reflectlinkPath+"/start", map[string]int{"level": 2})
			})
		}
		close(gate)
		wg.Wait()
		latest, err := model.GetLatestGameSession(player.user.Id, gameReflectlink)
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
				assert.Equal(t, view, player.ok(http.MethodGet, reflectlinkPath+"/state", nil)["session"])
			}
		}
		require.Contains(t, ids, latest.Id)
		_, edges, err := reflectlink.Generate(2, uint32(latest.Seed))
		require.NoError(t, err)
		time.Sleep(180 * time.Second)
		for _, id := range ids {
			if id == latest.Id {
				continue
			}
			assert.Equal(t, gameMessage(i18n.MsgGameSessionNotFound), player.fails(http.MethodPost, reflectlinkPath+"/submit", reflectlinkAnswer(id, edges)))
		}
		answer := reflectlinkAnswer(latest.Id, edges)
		receipt := player.ok(http.MethodPost, reflectlinkPath+"/finish", answer)
		assert.EqualValues(t, 1, receipt["reward"])
		time.Sleep(skillSessionTTL*time.Second + time.Nanosecond)
		assert.Nil(t, player.ok(http.MethodGet, reflectlinkPath+"/state", nil)["session"])
		assert.Equal(t, receipt, player.ok(http.MethodPost, reflectlinkPath+"/submit", answer))
		assert.Equal(t, 1.0, player.balance())
	})
}

func TestGameReflectlinkExpiresDuringSettlement(t *testing.T) {
	env := reflectlinkEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		session, edges, _ := customReflectlinkRound(t, player)
		// Simulate a wait for the row lock that crosses the inclusive deadline.
		require.NoError(t, env.db.Callback().Update().Before("gorm:update").Register("test:reflectlink_delay", func(tx *gorm.DB) {
			if tx.Statement.Table == "game_sessions" {
				time.Sleep(time.Nanosecond)
			}
		}))
		time.Sleep(skillSessionTTL * time.Second)
		assert.Equal(t, gameMessage(i18n.MsgGameSessionExpired), player.fails(http.MethodPost, reflectlinkPath+"/finish", reflectlinkAnswer(session.Id, edges)))
		stored, err := model.GetUserGameSession(player.user.Id, gameReflectlink, session.Id)
		require.NoError(t, err)
		assert.Equal(t, model.GameSessionStatusPlaying, stored.Status)
		assert.Zero(t, player.balance())
		info := player.ok(http.MethodGet, reflectlinkPath, nil)
		assert.Zero(t, info["progress"].(map[string]any)["plays_today"])
		assert.Nil(t, player.ok(http.MethodGet, reflectlinkPath+"/state", nil)["session"])
	})
}

func TestGameReflectlinkLocalExpiryRollsBackReward(t *testing.T) {
	env := reflectlinkEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		session, answer, _ := customReflectlinkRound(t, player)
		// The local clock reaches the limit a second before the stored one.
		key := reflectlinkClockFor(session)
		reflectlinkStarts.Set(key, time.Now().Add(-time.Second))
		defer reflectlinkStarts.Delete(key)
		require.NoError(t, env.db.Callback().Create().After("gorm:create").Register("test:reflectlink_reward_delay", func(tx *gorm.DB) {
			if tx.Statement.Table == "game_coin_logs" {
				// Eviction must not relax the deadline of an in-flight request.
				reflectlinkStarts.Delete(key)
				time.Sleep(time.Nanosecond)
			}
		}))
		time.Sleep((skillSessionTTL - 1) * time.Second)
		require.NotNil(t, player.ok(http.MethodGet, reflectlinkPath+"/state", nil)["session"])
		assert.Equal(t, gameMessage(i18n.MsgGameSessionExpired), player.fails(http.MethodPost, reflectlinkPath+"/submit", reflectlinkAnswer(session.Id, answer)))
		stored, err := model.GetUserGameSession(player.user.Id, gameReflectlink, session.Id)
		require.NoError(t, err)
		assert.Equal(t, model.GameSessionStatusPlaying, stored.Status)
		assert.Zero(t, player.balance())
		var entries int64
		require.NoError(t, env.db.Model(&model.GameCoinLog{}).Where("user_id = ?", player.user.Id).Count(&entries).Error)
		assert.Zero(t, entries)
		info := player.ok(http.MethodGet, reflectlinkPath, nil)
		assert.Zero(t, info["progress"].(map[string]any)["plays_today"])
	})
}

func TestGameReflectlinkFailedRewardIsRetryable(t *testing.T) {
	env := reflectlinkEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		session, grid, _ := customReflectlinkRound(t, player)
		body := reflectlinkAnswer(session.Id, grid)
		time.Sleep(180 * time.Second)
		fail := true
		require.NoError(t, env.db.Callback().Create().Before("gorm:create").Register("test:reflectlink_log_failure", func(tx *gorm.DB) {
			if fail && tx.Statement.Table == "game_coin_logs" {
				tx.AddError(errors.New("private settlement detail"))
			}
		}))
		response := player.send(http.MethodPost, reflectlinkPath+"/submit", body)
		require.Equal(t, http.StatusServiceUnavailable, response.Code)
		assert.Equal(t, "no-store", response.Header().Get("Cache-Control"))
		var envelope map[string]any
		require.NoError(t, common.Unmarshal(response.Body.Bytes(), &envelope))
		assert.Equal(t, map[string]any{
			"success": false,
			"message": gameMessage(i18n.MsgGameFinishFailed),
		}, envelope)
		assert.Zero(t, player.balance())
		assert.NotNil(t, player.ok(http.MethodGet, reflectlinkPath+"/state", nil)["session"])

		fail = false
		receipt := player.ok(http.MethodPost, reflectlinkPath+"/finish", body)
		assert.EqualValues(t, 1, receipt["reward"])
		progress := receipt["progress"].(map[string]any)
		assert.EqualValues(t, 1, progress["plays_today"])
		assert.EqualValues(t, 180, progress["seconds_today"])
		assert.Equal(t, 1.0, player.balance())
	})
}

func TestGameReflectlinkSupersededAfterRead(t *testing.T) {
	env := reflectlinkEnv(t)
	gameTestWAL(t, env)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		old, grid, _ := customReflectlinkRound(t, player)
		time.Sleep(180 * time.Second)
		// Leave both rows in place, as with overlapping starts. The read
		// already returned the old board when the other writer commits.
		newest := *old
		newest.Id = 0
		require.NoError(t, env.db.Callback().Query().After("gorm:query").Register("test:reflectlink_newer_round", func(tx *gorm.DB) {
			if tx.Statement.Table == "game_sessions" && newest.Id == 0 {
				tx.AddError(env.db.Create(&newest).Error)
			}
		}))
		body := reflectlinkAnswer(old.Id, grid)
		assert.Equal(t, gameMessage(i18n.MsgGameSessionNotFound), player.fails(http.MethodPost, reflectlinkPath+"/finish", body))
		require.Greater(t, newest.Id, old.Id)
		stored, err := model.GetUserGameSession(player.user.Id, gameReflectlink, old.Id)
		require.NoError(t, err)
		assert.Equal(t, model.GameSessionStatusPlaying, stored.Status)
		assert.Zero(t, player.balance())
		info := player.ok(http.MethodGet, reflectlinkPath, nil)
		assert.Zero(t, info["progress"].(map[string]any)["plays_today"])
		body["session_id"] = newest.Id
		assert.EqualValues(t, 1, player.ok(http.MethodPost, reflectlinkPath+"/submit", body)["reward"])
		assert.Nil(t, player.ok(http.MethodGet, reflectlinkPath+"/state", nil)["session"])
		assert.Equal(t, 1.0, player.balance())
	})
}
