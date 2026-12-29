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
	"github.com/QuantumNous/new-api/pkg/tasquare"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

const tasquarePath = "/api/game/tasquare"

func tasquareEnv(t *testing.T) *gameTestEnv {
	t.Helper()
	require.NoError(t, i18n.Init())
	return newGameTestEnv(t, gameSetting(func(setting *operation_setting.GameSetting) {
		setting.Tasquare.Enabled = true
	}))
}

func tasquareAnswer(id int, grid [][]int) map[string]any {
	return map[string]any{"session_id": id, "grid": grid}
}

func customTasquareRound(t *testing.T, player *gamePlayer) (*model.GameSession, [][]int, [][]int) {
	t.Helper()
	// The clue sees a 2×2 block and a singleton. Either orientation works.
	p := tasquare.Puzzle{Level: 3, Size: 7}
	var first, second [][]int
	for range p.Size {
		p.Clues = append(p.Clues, make([]int, p.Size))
		first = append(first, make([]int, p.Size))
		second = append(second, make([]int, p.Size))
	}
	p.Clues[2][2] = 5
	first[0][1], first[0][2], first[1][1], first[1][2], first[2][3] = 1, 1, 1, 1, 1
	second[3][2], second[3][3], second[4][2], second[4][3], second[2][1] = 1, 1, 1, 1, 1
	require.True(t, tasquare.Verify(p, first))
	require.True(t, tasquare.Verify(p, second))
	session, err := model.CreateTimedGameSession(player.user.Id, gameTasquare, 42, func(start time.Time) (string, error) {
		data, err := common.Marshal(tasquareState{Puzzle: p, StartedAtNS: start.UnixNano()})
		return string(data), err
	})
	require.NoError(t, err)
	return session, first, second
}

func TestTasquareDisabled(t *testing.T) {
	require.NoError(t, i18n.Init())
	player := newGameTestEnv(t, gameSetting(nil)).player(0, gameTestIpA)
	disabled := gameMessage(i18n.MsgGamePlayDisabled)
	assert.Equal(t, disabled, player.fails(http.MethodGet, tasquarePath, nil))
	assert.Equal(t, disabled, player.fails(http.MethodGet, tasquarePath+"/state", nil))
	assert.Equal(t, disabled, player.fails(http.MethodPost, tasquarePath+"/start", map[string]int{"level": 1}))
	assert.Equal(t, disabled, player.fails(http.MethodPost, tasquarePath+"/finish", nil))
	assert.Equal(t, disabled, player.fails(http.MethodPost, tasquarePath+"/submit", nil))
}

func TestTasquareRejectedStartPreservesCurrentBoard(t *testing.T) {
	env := tasquareEnv(t)
	player := env.player(0, gameTestIpA)
	body := map[string]int{"level": 1}
	first := player.ok(http.MethodPost, tasquarePath+"/start", body)

	previous := common.TurnstileCheckEnabled
	common.TurnstileCheckEnabled = true
	t.Cleanup(func() { common.TurnstileCheckEnabled = previous })
	setting := operation_setting.GetGameSetting().Clone()
	setting.PlayTurnstileEnabled = true
	operation_setting.SetGameSettingForTest(setting)
	assert.Equal(t, gameMessage(i18n.MsgGameTurnstileRequired), player.fails(http.MethodPost, tasquarePath+"/start", body))
	assert.Equal(t, first, player.ok(http.MethodGet, tasquarePath+"/state", nil)["session"])

	// A storage failure after the new ID was allocated must roll back
	// both that row and the deletion of the previous game.
	common.TurnstileCheckEnabled = false
	require.NoError(t, env.db.Callback().Update().Before("gorm:update").Register("test:tasquare_start_failure", func(tx *gorm.DB) {
		if tx.Statement.Table == "game_sessions" {
			tx.AddError(errors.New("failed to persist private game state"))
		}
	}))
	assert.Equal(t, gameMessage(i18n.MsgGameStartFailed), player.fails(http.MethodPost, tasquarePath+"/start", body))
	assert.Equal(t, first, player.ok(http.MethodGet, tasquarePath+"/state", nil)["session"])
}

func TestTasquarePublicViewAndStrictFinishEnvelope(t *testing.T) {
	env := tasquareEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		reject := func(path, raw, message string) {
			t.Helper()
			req := httptest.NewRequest(http.MethodPost, tasquarePath+path, strings.NewReader(raw))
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
		info := player.ok(http.MethodGet, tasquarePath, nil)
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
		view := player.ok(http.MethodPost, tasquarePath+"/start", map[string]int{"level": 2})
		id := int(view["session_id"].(float64))
		session, err := model.GetUserGameSession(player.user.Id, gameTasquare, id)
		require.NoError(t, err)
		_, solution, err := tasquare.Generate(2, uint32(session.Seed))
		require.NoError(t, err)
		var state map[string]any
		require.NoError(t, common.UnmarshalJsonStr(session.State, &state))
		assert.NotContains(t, state, "solution")
		assert.NotContains(t, state, "seed")
		expected := map[string]any{
			"session_id": float64(id), "level": float64(2), "size": float64(6), "clues": state["clues"],
		}
		require.Equal(t, expected, view)
		private := strings.TrimSuffix(session.State, "}") + `,"solution":[],"detail":{"seed":42},"seed":42,"CLUES":[]}`
		require.NoError(t, env.db.Model(session).Update("state", private).Error)
		assert.Equal(t, map[string]any{"session": view}, player.ok(http.MethodGet, tasquarePath+"/state", nil))
		time.Sleep(180 * time.Second)
		cells, err := common.Marshal(solution)
		require.NoError(t, err)
		prefix := `{"session_id":` + strconv.Itoa(id) + `,"grid":`
		body := prefix + string(cells)
		for _, extra := range []string{
			`"level":1`, `"size":8`, `"level":null`, `"size":6,"size":6`, `"seed":42`, `"elapsed":300`,
			`"session_id":` + strconv.Itoa(id), `"gr\u0069d":` + string(cells), `"Grid":[]`, `"clues":[]`, `"detail":{}`,
		} {
			reject("/submit", body+","+extra+"}", i18n.MsgGameReplayInvalid)
		}
		for _, suffix := range []string{" garbage", "{}", " null", "\x00", strings.Repeat(" ", gameRequestMaxBytes)} {
			reject("/finish", body+"}"+suffix, i18n.MsgGameReplayInvalid)
		}
		time.Sleep(61 * time.Second)
		for _, value := range []string{"null", "-0", "0.0", "0e0", `"0"`, "2", "-1", "false", "18446744073709551616"} {
			reject("/submit", prefix+strings.Replace(string(cells), "0", value, 1)+"}", i18n.MsgGameReplayInvalid)
		}
		for _, raw := range []string{
			prefix + "[]}", prefix + "null}", `{"session_id":1}`, `{"grid":[]}`,
			strings.Replace(body, "[[", "[[0,", 1) + "}", strings.Replace(body, "[[", "[[],[", 1) + "}",
			prefix + "[[1]]}", prefix + "[1,0]}", strings.Replace(body, strconv.Itoa(id), "-0", 1) + "}",
		} {
			reject("/finish", raw, i18n.MsgGameReplayInvalid)
		}
		assert.Zero(t, player.balance())
		// Enter a fresh rate-limit window for settlement and receipt checks.
		time.Sleep(61 * time.Second)
		valid := tasquareAnswer(id, solution)
		valid["size"], valid["level"] = 6, 2
		receipt := player.ok(http.MethodPost, tasquarePath+"/submit", valid)
		require.Len(t, receipt, 9)
		for _, key := range []string{"session_id", "score", "reward", "limited_by", "progress", "balance", "best_score", "rule", "free_daily_limit"} {
			assert.Contains(t, receipt, key)
		}
		assert.EqualValues(t, 1, receipt["reward"])
		require.NoError(t, env.db.Model(session).Update("detail", `{"solution":[1],"seed":42}`).Error)
		assert.Equal(t, receipt, player.ok(http.MethodPost, tasquarePath+"/finish", valid))
		reject("/finish", body+`,"solution":[]}`, i18n.MsgGameReplayInvalid)
		for _, extra := range []string{`"size":5`, `"level":3`, `"detail":{}`, `"reward":99`, `"gri\u0064":` + string(cells)} {
			reject("/finish", body+","+extra+"}", i18n.MsgGameReplayInvalid)
		}
		solution[0][0] = 3
		assert.Equal(t, gameMessage(i18n.MsgGameReplayInvalid), player.fails(http.MethodPost, tasquarePath+"/submit", tasquareAnswer(id, solution)))
		assert.Equal(t, 1.0, player.balance())
	})
}

func TestTasquareInfoHidesStorageErrors(t *testing.T) {
	env := tasquareEnv(t)
	p := env.player(0, gameTestIpA)
	var failedTable string
	require.NoError(t, env.db.Callback().Row().Before("gorm:row").Register("test:tasquare_info", func(tx *gorm.DB) {
		if tx.Statement.Table == failedTable {
			tx.AddError(errors.New("private database detail: seed, solution"))
		}
	}))
	for _, failedTable = range []string{"game_reward_days", "game_sessions"} {
		assert.Equal(t, map[string]any{
			"success": false,
			"message": gameMessage(i18n.MsgGamePlayFailed),
		}, p.call(http.MethodGet, tasquarePath, nil), failedTable)
	}
}

func TestGameTasquareFailedRewardIsRetryable(t *testing.T) {
	env := tasquareEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		session, grid, _ := customTasquareRound(t, player)
		body := tasquareAnswer(session.Id, grid)
		time.Sleep(180 * time.Second)
		fail := true
		require.NoError(t, env.db.Callback().Create().Before("gorm:create").Register("test:tasquare_log_failure", func(tx *gorm.DB) {
			if fail && tx.Statement.Table == "game_coin_logs" {
				tx.AddError(errors.New("private settlement detail"))
			}
		}))
		response := player.send(http.MethodPost, tasquarePath+"/submit", body)
		require.Equal(t, http.StatusServiceUnavailable, response.Code)
		assert.Equal(t, "no-store", response.Header().Get("Cache-Control"))
		var envelope map[string]any
		require.NoError(t, common.Unmarshal(response.Body.Bytes(), &envelope))
		assert.Equal(t, map[string]any{
			"success": false,
			"message": gameMessage(i18n.MsgGameFinishFailed),
		}, envelope)
		assert.Zero(t, player.balance())
		assert.NotNil(t, player.ok(http.MethodGet, tasquarePath+"/state", nil)["session"])

		fail = false
		receipt := player.ok(http.MethodPost, tasquarePath+"/finish", body)
		assert.EqualValues(t, 1, receipt["reward"])
		progress := receipt["progress"].(map[string]any)
		assert.EqualValues(t, 1, progress["plays_today"])
		assert.EqualValues(t, 180, progress["seconds_today"])
		assert.Equal(t, 1.0, player.balance())
	})
}

func TestTasquareConcurrentSettlement(t *testing.T) {
	for _, scenario := range []string{"same", "alternate", "mixed"} {
		t.Run(scenario, func(t *testing.T) {
			env := tasquareEnv(t)
			gameTestWAL(t, env)
			synctest.Test(t, func(t *testing.T) {
				player := env.player(0, gameTestIpA)
				session, grid, alternate := customTasquareRound(t, player)
				// An L-shaped block is invalid even after settlement.
				wrong := append([][]int(nil), grid...)
				wrong[0] = []int{0, 1, 0, 0, 0, 0, 0}
				var state tasquareState
				require.NoError(t, common.UnmarshalJsonStr(session.State, &state))
				require.False(t, tasquare.Verify(state.Puzzle, wrong))
				time.Sleep(180 * time.Second)
				var receipt map[string]any
				for range 2 {
					var responses [8]map[string]any
					var wg sync.WaitGroup
					start := make(chan struct{})
					for i := range responses {
						wg.Go(func() {
							<-start
							path := []string{tasquarePath + "/submit", tasquarePath + "/finish"}[i%2]
							answer := grid
							if scenario != "same" && i%2 == 1 {
								answer = alternate
							}
							if scenario == "mixed" && i%4 >= 2 {
								answer = wrong
							}
							responses[i] = player.call(http.MethodPost, path, tasquareAnswer(session.Id, answer))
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
				next := player.ok(http.MethodPost, tasquarePath+"/start", map[string]int{"level": 1})
				assert.Equal(t, receipt, player.ok(http.MethodPost, tasquarePath+"/submit", tasquareAnswer(session.Id, alternate)))
				active := player.ok(http.MethodGet, tasquarePath+"/state", nil)["session"]
				assert.Equal(t, next, active)
				var entries int64
				require.NoError(t, env.db.Model(&model.GameCoinLog{}).Where("user_id = ? AND type = ?", player.user.Id, model.GameCoinLogTypeGameReward).Count(&entries).Error)
				assert.EqualValues(t, 1, entries)
			})
		})
	}
}

func TestTasquareServerTimeBoundaries(t *testing.T) {
	env := tasquareEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		time.Sleep(900 * time.Millisecond)
		session, first, _ := customTasquareRound(t, player)
		// An unrelated start with a reused row ID must not block this
		// persisted round after a database switch or process restart.
		other := *session
		other.Seed++
		foreign := *session
		foreign.UserId++
		previous := *session
		previous.Id++
		tasquareStarts.Set(tasquareClockFor(&previous), time.Now().Add(time.Hour))
		defer tasquareStarts.Delete(tasquareClockFor(&previous))
		tasquareStarts.Set(tasquareClockFor(&foreign), time.Now().Add(time.Hour))
		defer tasquareStarts.Delete(tasquareClockFor(&foreign))
		tasquareStarts.Set(tasquareClockFor(&other), time.Now().Add(time.Hour))
		defer tasquareStarts.Delete(tasquareClockFor(&other))
		body := tasquareAnswer(session.Id, first)
		time.Sleep(12250*time.Millisecond - time.Nanosecond)
		assert.Equal(t, gameMessage(i18n.MsgGameReplayInvalid), player.fails(http.MethodPost, tasquarePath+"/finish", body))
		time.Sleep(time.Nanosecond)
		result := player.ok(http.MethodPost, tasquarePath+"/finish", body)
		assert.Zero(t, result["reward"])
		assert.EqualValues(t, 12, result["progress"].(map[string]any)["seconds_today"])

		player = env.player(0, gameTestIpB)
		session, first, _ = customTasquareRound(t, player)
		body = tasquareAnswer(session.Id, first)
		time.Sleep(180*time.Second - time.Nanosecond)
		limited := player.ok(http.MethodPost, tasquarePath+"/finish", body)
		assert.Zero(t, limited["reward"])
		assert.EqualValues(t, 179, limited["progress"].(map[string]any)["seconds_today"])
		assert.Equal(t, model.GameRewardLimitedByTime, limited["limited_by"])

		player = env.player(0, "192.0.2.10")
		session, first, _ = customTasquareRound(t, player)
		body = tasquareAnswer(session.Id, first)
		time.Sleep(180 * time.Second)
		exact := player.ok(http.MethodPost, tasquarePath+"/finish", body)
		assert.EqualValues(t, 1, exact["reward"])
		assert.EqualValues(t, 180, exact["progress"].(map[string]any)["seconds_today"])
	})
}

func TestGameTasquareStoredBoardAndOwnership(t *testing.T) {
	env := tasquareEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		other := env.player(0, gameTestIpB)
		session, _, second := customTasquareRound(t, player)
		time.Sleep(180 * time.Second)
		body := tasquareAnswer(session.Id, second)
		assert.Nil(t, other.ok(http.MethodGet, tasquarePath+"/state", nil)["session"])
		assert.Equal(t, gameMessage(i18n.MsgGameSessionNotFound), other.fails(http.MethodPost, tasquarePath+"/finish", body))

		for _, corrupt := range []string{
			strings.Replace(session.State, `[[0,`, `[[null,`, 1),
			strings.Replace(session.State, `[[0,`, `[[-0,`, 1),
			strings.Replace(session.State, `[[0,`, `[[`, 1),
			strings.Replace(session.State, `[[0,`, `[[49,`, 1),
			strings.Replace(session.State, `[0,0,5,`, `[0,0,0,`, 1),
			strings.TrimSuffix(session.State, "}") + `,"clues":[]}`,
			strings.TrimSuffix(session.State, "}") + `,"si\u007ae":7}`,
			strings.Replace(session.State, `[[0,`, `[[-1,`, 1),
			strings.Replace(session.State, `[[0,`, `[[1e0,`, 1),
			strings.Replace(session.State, `"size":7`, `"size":6`, 1),
		} {
			require.NoError(t, env.db.Model(&model.GameSession{}).Where("id = ?", session.Id).Update("state", corrupt).Error)
			assert.Equal(t, gameMessage(i18n.MsgGamePlayFailed), player.fails(http.MethodGet, tasquarePath+"/state", nil))
			assert.Equal(t, gameMessage(i18n.MsgGamePlayFailed), player.fails(http.MethodPost, tasquarePath+"/finish", body))
		}
	})
}

func TestGameTasquareLocalClockAndRestart(t *testing.T) {
	env := tasquareEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		for _, level := range []int{1, 2, 3} {
			time.Sleep(950 * time.Millisecond)
			start := player.ok(http.MethodPost, tasquarePath+"/start", map[string]int{"level": level})
			session, err := model.GetUserGameSession(player.user.Id, gameTasquare, int(start["session_id"].(float64)))
			require.NoError(t, err)
			_, e, err := tasquare.Generate(level, uint32(session.Seed))
			require.NoError(t, err)
			body := tasquareAnswer(session.Id, e)
			if level == 2 {
				// A wall clock jump cannot add time while the local clock exists.
				var state tasquareState
				require.NoError(t, common.UnmarshalJsonStr(session.State, &state))
				state.StartedAtNS -= int64(180 * time.Second)
				data, err := common.Marshal(state)
				require.NoError(t, err)
				require.NoError(t, env.db.Model(session).Updates(map[string]any{"state": string(data), "created_at": session.CreatedAt - 180}).Error)
			} else {
				tasquareStarts.Delete(tasquareClockFor(session))
			}
			time.Sleep(time.Duration(tasquare.Size(level)*tasquare.Size(level))*250*time.Millisecond - time.Nanosecond)
			assert.Equal(t, gameMessage(i18n.MsgGameReplayInvalid), player.fails(http.MethodPost, tasquarePath+"/finish", body))
			time.Sleep(time.Nanosecond)
			result := player.ok(http.MethodPost, tasquarePath+"/submit", body)
			assert.EqualValues(t, level, result["score"])
			assert.Zero(t, result["reward"])
		}
	})
}

func TestTasquareStartWaitIsNotPlayTime(t *testing.T) {
	env := tasquareEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		// A delayed write must not let a player submit immediately or
		// reach the reward threshold a second before the board is old enough.
		require.NoError(t, env.db.Callback().Create().Before("gorm:create").Register("test:tasquare_start_wait", func(tx *gorm.DB) {
			if tx.Statement.Table == "game_sessions" {
				time.Sleep(20 * time.Second)
			}
		}))
		start := player.ok(http.MethodPost, tasquarePath+"/start", map[string]int{"level": 2})
		session, err := model.GetUserGameSession(player.user.Id, gameTasquare, int(start["session_id"].(float64)))
		require.NoError(t, err)
		_, grid, err := tasquare.Generate(2, uint32(session.Seed))
		require.NoError(t, err)
		answer := tasquareAnswer(session.Id, grid)
		assert.Equal(t, gameMessage(i18n.MsgGameReplayInvalid), player.fails(http.MethodPost, tasquarePath+"/submit", answer))

		tasquareStarts.Delete(tasquareClockFor(session))
		time.Sleep(180*time.Second - time.Nanosecond)
		result := player.ok(http.MethodPost, tasquarePath+"/finish", answer)
		assert.Zero(t, result["reward"])
		assert.EqualValues(t, 179, result["progress"].(map[string]any)["seconds_today"])
		assert.Zero(t, player.balance())
	})
}

func TestTasquareSubmitWaitIsNotPlayTime(t *testing.T) {
	env := tasquareEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		session, grid, _ := customTasquareRound(t, player)
		body := tasquareAnswer(session.Id, grid)
		// Each lookup crosses a threshold after the request was received.
		// Neither the minimum solve time nor the payout uses that extra time.
		require.NoError(t, env.db.Callback().Query().Before("gorm:query").Register("test:tasquare_read_wait", func(tx *gorm.DB) {
			if tx.Statement.Table == "game_sessions" {
				time.Sleep(time.Second)
			}
		}))
		start := time.Now()
		time.Sleep(12250*time.Millisecond - time.Nanosecond)
		assert.Equal(t, gameMessage(i18n.MsgGameReplayInvalid), player.fails(http.MethodPost, tasquarePath+"/submit", body))
		require.Greater(t, time.Since(start), 12250*time.Millisecond)

		time.Sleep(179*time.Second - time.Since(start))
		receipt := player.ok(http.MethodPost, tasquarePath+"/finish", body)
		require.GreaterOrEqual(t, time.Since(start), 180*time.Second)
		assert.EqualValues(t, 179, receipt["progress"].(map[string]any)["seconds_today"])
		assert.Equal(t, model.GameRewardLimitedByTime, receipt["limited_by"])
		assert.Zero(t, receipt["reward"])
		assert.Zero(t, player.balance())
	})
}

func TestGameTasquareExpiry(t *testing.T) {
	env := tasquareEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		exact, grid, _ := customTasquareRound(t, player)
		body := tasquareAnswer(exact.Id, grid)
		time.Sleep(skillSessionTTL * time.Second)
		assert.NotNil(t, player.ok(http.MethodGet, tasquarePath+"/state", nil)["session"])
		result := player.ok(http.MethodPost, tasquarePath+"/finish", body)
		assert.EqualValues(t, 49*5, result["progress"].(map[string]any)["seconds_today"])
		old, grid, _ := customTasquareRound(t, player)
		body = tasquareAnswer(old.Id, grid)
		// The coarse timestamp alone can expire a round even if the
		// nanosecond timestamp has not yet reached the TTL.
		require.NoError(t, env.db.Model(&model.GameSession{}).Where("id = ?", old.Id).
			Update("created_at", old.CreatedAt-skillSessionTTL-1).Error)
		assert.Nil(t, player.ok(http.MethodGet, tasquarePath+"/state", nil)["session"])
		assert.Equal(t, gameMessage(i18n.MsgGameSessionExpired), player.fails(http.MethodPost, tasquarePath+"/finish", body))
		require.NoError(t, env.db.Model(old).Update("created_at", old.CreatedAt).Error)
		time.Sleep(skillSessionTTL*time.Second + time.Nanosecond)
		assert.Nil(t, player.ok(http.MethodGet, tasquarePath+"/state", nil)["session"])
		assert.Equal(t, gameMessage(i18n.MsgGameSessionExpired), player.fails(http.MethodPost, tasquarePath+"/finish", body))
	})
}

func TestGameTasquareSupersededRoundCannotResume(t *testing.T) {
	env := tasquareEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		old, grid, _ := customTasquareRound(t, player)
		// Model the two rows left by concurrent starts on different nodes.
		newest := *old
		newest.Id = 0
		require.NoError(t, env.db.Create(&newest).Error)
		time.Sleep(180 * time.Second)
		view := player.ok(http.MethodGet, tasquarePath+"/state", nil)["session"].(map[string]any)
		assert.EqualValues(t, newest.Id, view["session_id"])
		body := tasquareAnswer(old.Id, grid)
		assert.Equal(t, gameMessage(i18n.MsgGameSessionNotFound), player.fails(http.MethodPost, tasquarePath+"/finish", body))
		body["session_id"] = newest.Id
		assert.EqualValues(t, 1, player.ok(http.MethodPost, tasquarePath+"/finish", body)["reward"])
		assert.Nil(t, player.ok(http.MethodGet, tasquarePath+"/state", nil)["session"])
		body["session_id"] = old.Id
		assert.Equal(t, gameMessage(i18n.MsgGameSessionNotFound), player.fails(http.MethodPost, tasquarePath+"/finish", body))
		assert.Equal(t, 1.0, player.balance())
	})
}

func TestGameTasquareSupersededAfterRead(t *testing.T) {
	env := tasquareEnv(t)
	gameTestWAL(t, env)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		old, grid, _ := customTasquareRound(t, player)
		time.Sleep(180 * time.Second)
		// Leave both rows in place, as with overlapping starts. The read
		// already returned the old board when the other writer commits.
		newest := *old
		newest.Id = 0
		require.NoError(t, env.db.Callback().Query().After("gorm:query").Register("test:tasquare_newer_round", func(tx *gorm.DB) {
			if tx.Statement.Table == "game_sessions" && newest.Id == 0 {
				tx.AddError(env.db.Create(&newest).Error)
			}
		}))
		body := tasquareAnswer(old.Id, grid)
		assert.Equal(t, gameMessage(i18n.MsgGameSessionNotFound), player.fails(http.MethodPost, tasquarePath+"/finish", body))
		require.Greater(t, newest.Id, old.Id)
		stored, err := model.GetUserGameSession(player.user.Id, gameTasquare, old.Id)
		require.NoError(t, err)
		assert.Equal(t, model.GameSessionStatusPlaying, stored.Status)
		assert.Zero(t, player.balance())
		info := player.ok(http.MethodGet, tasquarePath, nil)
		assert.Zero(t, info["progress"].(map[string]any)["plays_today"])
		body["session_id"] = newest.Id
		assert.EqualValues(t, 1, player.ok(http.MethodPost, tasquarePath+"/submit", body)["reward"])
		assert.Nil(t, player.ok(http.MethodGet, tasquarePath+"/state", nil)["session"])
		assert.Equal(t, 1.0, player.balance())
	})
}

func TestTasquareLevelAndDailyReward(t *testing.T) {
	env := tasquareEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		for _, tc := range []struct{ level, reward, balance int }{{1, 0, 0}, {2, 1, 1}, {3, 0, 1}} {
			start := player.ok(http.MethodPost, tasquarePath+"/start", map[string]int{"level": tc.level})
			session, err := model.GetUserGameSession(player.user.Id, gameTasquare, int(start["session_id"].(float64)))
			require.NoError(t, err)
			_, grid, err := tasquare.Generate(tc.level, uint32(session.Seed))
			require.NoError(t, err)
			time.Sleep(180 * time.Second)
			receipt := player.ok(http.MethodPost, tasquarePath+"/finish", tasquareAnswer(session.Id, grid))
			assert.EqualValues(t, tc.reward, receipt["reward"])
			assert.EqualValues(t, tc.balance, player.balance())
		}
	})
}

func TestTasquareConcurrentStarts(t *testing.T) {
	env := tasquareEnv(t)
	gameTestWAL(t, env)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		var starts [8]map[string]any
		var wg sync.WaitGroup
		gate := make(chan struct{})
		for i := range starts {
			wg.Go(func() {
				<-gate
				starts[i] = player.call(http.MethodPost, tasquarePath+"/start", map[string]int{"level": 2})
			})
		}
		close(gate)
		wg.Wait()
		latest, err := model.GetLatestGameSession(player.user.Id, gameTasquare)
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
				assert.Equal(t, view, player.ok(http.MethodGet, tasquarePath+"/state", nil)["session"])
			}
		}
		require.Contains(t, ids, latest.Id)
		_, grid, err := tasquare.Generate(2, uint32(latest.Seed))
		require.NoError(t, err)
		time.Sleep(180 * time.Second)
		for _, id := range ids {
			if id == latest.Id {
				continue
			}
			assert.Equal(t, gameMessage(i18n.MsgGameSessionNotFound), player.fails(http.MethodPost, tasquarePath+"/submit", tasquareAnswer(id, grid)))
		}
		answer := tasquareAnswer(latest.Id, grid)
		receipt := player.ok(http.MethodPost, tasquarePath+"/finish", answer)
		assert.EqualValues(t, 1, receipt["reward"])
		time.Sleep(skillSessionTTL*time.Second + time.Nanosecond)
		assert.Nil(t, player.ok(http.MethodGet, tasquarePath+"/state", nil)["session"])
		assert.Equal(t, receipt, player.ok(http.MethodPost, tasquarePath+"/submit", answer))
		assert.Equal(t, 1.0, player.balance())
	})
}

func TestGameTasquareExpiresDuringSettlement(t *testing.T) {
	env := tasquareEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		session, grid, _ := customTasquareRound(t, player)
		// Simulate a wait for the row lock that crosses the inclusive deadline.
		require.NoError(t, env.db.Callback().Update().Before("gorm:update").Register("test:tasquare_delay", func(tx *gorm.DB) {
			if tx.Statement.Table == "game_sessions" {
				time.Sleep(time.Nanosecond)
			}
		}))
		time.Sleep(skillSessionTTL * time.Second)
		assert.Equal(t, gameMessage(i18n.MsgGameSessionExpired), player.fails(http.MethodPost, tasquarePath+"/finish", tasquareAnswer(session.Id, grid)))
		stored, err := model.GetUserGameSession(player.user.Id, gameTasquare, session.Id)
		require.NoError(t, err)
		assert.Equal(t, model.GameSessionStatusPlaying, stored.Status)
		assert.Zero(t, player.balance())
		info := player.ok(http.MethodGet, tasquarePath, nil)
		assert.Zero(t, info["progress"].(map[string]any)["plays_today"])
		assert.Nil(t, player.ok(http.MethodGet, tasquarePath+"/state", nil)["session"])
	})
}

func TestGameTasquareLocalExpiryRollsBackReward(t *testing.T) {
	env := tasquareEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		session, answer, _ := customTasquareRound(t, player)
		// The local clock reaches the limit a second before the stored one.
		key := tasquareClockFor(session)
		tasquareStarts.Set(key, time.Now().Add(-time.Second))
		defer tasquareStarts.Delete(key)
		require.NoError(t, env.db.Callback().Create().After("gorm:create").Register("test:tasquare_reward_delay", func(tx *gorm.DB) {
			if tx.Statement.Table == "game_coin_logs" {
				// Eviction must not relax the deadline of an in-flight request.
				tasquareStarts.Delete(key)
				time.Sleep(time.Nanosecond)
			}
		}))
		time.Sleep((skillSessionTTL - 1) * time.Second)
		require.NotNil(t, player.ok(http.MethodGet, tasquarePath+"/state", nil)["session"])
		assert.Equal(t, gameMessage(i18n.MsgGameSessionExpired), player.fails(http.MethodPost, tasquarePath+"/submit", tasquareAnswer(session.Id, answer)))
		stored, err := model.GetUserGameSession(player.user.Id, gameTasquare, session.Id)
		require.NoError(t, err)
		assert.Equal(t, model.GameSessionStatusPlaying, stored.Status)
		assert.Zero(t, player.balance())
		var entries int64
		require.NoError(t, env.db.Model(&model.GameCoinLog{}).Where("user_id = ?", player.user.Id).Count(&entries).Error)
		assert.Zero(t, entries)
		info := player.ok(http.MethodGet, tasquarePath, nil)
		assert.Zero(t, info["progress"].(map[string]any)["plays_today"])
	})
}
