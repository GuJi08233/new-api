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
	"github.com/QuantumNous/new-api/pkg/renban"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

const renbanPath = "/api/game/renban"

func renbanEnv(t *testing.T) *gameTestEnv {
	t.Helper()
	require.NoError(t, i18n.Init())
	return newGameTestEnv(t, gameSetting(func(setting *operation_setting.GameSetting) {
		setting.Renban.Enabled = true
	}))
}

func renbanAnswer(id int, grid []int) map[string]any {
	return map[string]any{"session_id": id, "difficulty": 3, "grid": grid}
}

func customRenbanRound(t *testing.T, player *gamePlayer) (*model.GameSession, []int, []int) {
	t.Helper()
	// Group pairs are consecutive in both orders. Reversing all digits gives
	// a second solution to the same public puzzle, independent of the seed.
	p := renban.Puzzle{Difficulty: 3, Size: 6, Givens: make([]int, 36)}
	first, second := make([]int, 36), make([]int, 36)
	for i := range first {
		r := i / 6
		first[i] = 1 + (r%2*3+r/2+i%6)%6
		second[i] = 7 - first[i]
		if i < 6 && i%2 == 0 {
			p.Cages = append(p.Cages, renban.Cage{Cells: []int{i, i + 1}})
		}
		if i >= 6 {
			p.Cages = append(p.Cages, renban.Cage{Cells: []int{i}})
		}
	}
	require.True(t, renban.Verify(p, first))
	require.True(t, renban.Verify(p, second))
	session, err := model.CreateTimedGameSession(player.user.Id, gameRenban, 42, func(start time.Time) (string, error) {
		data, err := common.Marshal(renbanState{Puzzle: p, StartedAtNS: start.UnixNano()})
		return string(data), err
	})
	require.NoError(t, err)
	return session, first, second
}

func TestRenbanDisabled(t *testing.T) {
	require.NoError(t, i18n.Init())
	player := newGameTestEnv(t, gameSetting(nil)).player(0, gameTestIpA)
	disabled := gameMessage(i18n.MsgGamePlayDisabled)
	assert.Equal(t, disabled, player.fails(http.MethodGet, renbanPath, nil))
	assert.Equal(t, disabled, player.fails(http.MethodGet, renbanPath+"/state", nil))
	assert.Equal(t, disabled, player.fails(http.MethodPost, renbanPath+"/start", map[string]int{"difficulty": 1}))
	assert.Equal(t, disabled, player.fails(http.MethodPost, renbanPath+"/finish", nil))
	assert.Equal(t, disabled, player.fails(http.MethodPost, renbanPath+"/submit", nil))
}

func TestRenbanRejectedStartPreservesCurrentBoard(t *testing.T) {
	env := renbanEnv(t)
	player := env.player(0, gameTestIpA)
	body := map[string]int{"difficulty": 1}
	first := player.ok(http.MethodPost, renbanPath+"/start", body)

	previous := common.TurnstileCheckEnabled
	common.TurnstileCheckEnabled = true
	t.Cleanup(func() { common.TurnstileCheckEnabled = previous })
	setting := operation_setting.GetGameSetting().Clone()
	setting.PlayTurnstileEnabled = true
	operation_setting.SetGameSettingForTest(setting)
	assert.Equal(t, gameMessage(i18n.MsgGameTurnstileRequired), player.fails(http.MethodPost, renbanPath+"/start", body))
	assert.Equal(t, first, player.ok(http.MethodGet, renbanPath+"/state", nil)["session"])

	// A storage failure after the new ID was allocated must roll back
	// both that row and the deletion of the previous game.
	common.TurnstileCheckEnabled = false
	require.NoError(t, env.db.Callback().Update().Before("gorm:update").Register("test:renban_start_failure", func(tx *gorm.DB) {
		if tx.Statement.Table == "game_sessions" {
			tx.AddError(errors.New("failed to persist private game state"))
		}
	}))
	assert.Equal(t, gameMessage(i18n.MsgGameStartFailed), player.fails(http.MethodPost, renbanPath+"/start", body))
	assert.Equal(t, first, player.ok(http.MethodGet, renbanPath+"/state", nil)["session"])
}

func TestRenbanPublicViewAndStrictFinishEnvelope(t *testing.T) {
	env := renbanEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		reject := func(path, raw, message string) {
			t.Helper()
			req := httptest.NewRequest(http.MethodPost, renbanPath+path, strings.NewReader(raw))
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
			`{}`, `null`, `{"difficulty":0}`, `{"difficulty":1,}`,
			`{"difficulty":2,"diffic\u0075lty":2}`, `{"Difficulty":2}`, `{"difficulty":2,"seed":11}`,
			`{"difficulty":2} {}`, `{"difficulty":null}`, `{"difficulty":-0}`, `{"difficulty":2.0}`, `{"difficulty":4}`, `{"difficulty":-1}`, `{"difficulty":2e0}`, `[]`,
		} {
			reject("/start", raw, i18n.MsgInvalidParams)
		}
		info := player.ok(http.MethodGet, renbanPath, nil)
		assert.Equal(t, []any{
			map[string]any{"difficulty": 1.0, "size": 4.0},
			map[string]any{"difficulty": 2.0, "size": 5.0},
			map[string]any{"difficulty": 3.0, "size": 6.0},
		}, info["levels"])
		expectedInfo := []string{"key", "kind", "enabled", "balance", "symbol", "game_day", "server_time", "day_ends_at", "play_turnstile", "rule", "levels", "progress", "best_score", "free_daily_limit"}
		require.Len(t, info, len(expectedInfo))
		for _, k := range expectedInfo {
			assert.Contains(t, info, k)
		}
		assert.EqualValues(t, 180, info["rule"].(map[string]any)["min_seconds_per_coin"])
		view := player.ok(http.MethodPost, renbanPath+"/start", map[string]int{"difficulty": 3})
		id := int(view["session_id"].(float64))
		session, err := model.GetUserGameSession(player.user.Id, gameRenban, id)
		require.NoError(t, err)
		_, solution, err := renban.Generate(3, uint32(session.Seed))
		require.NoError(t, err)
		var state map[string]any
		require.NoError(t, common.UnmarshalJsonStr(session.State, &state))
		assert.NotContains(t, state, "solution")
		assert.NotContains(t, state, "seed")
		expected := map[string]any{
			"session_id": float64(id), "difficulty": float64(3), "size": float64(6), "givens": state["givens"], "cages": state["cages"],
		}
		require.Equal(t, expected, view)
		private := strings.TrimSuffix(session.State, "}") + `,"solution":[],"detail":{"seed":42},"seed":42,"GIVENS":[]}`
		require.NoError(t, env.db.Model(session).Update("state", private).Error)
		assert.Equal(t, map[string]any{"session": view}, player.ok(http.MethodGet, renbanPath+"/state", nil))
		time.Sleep(180 * time.Second)
		cells, err := common.Marshal(solution)
		require.NoError(t, err)
		prefix := `{"session_id":` + strconv.Itoa(id) + `,"difficulty":3,"grid":`
		body := prefix + string(cells)
		for _, extra := range []string{
			`"difficulty":1`, `"size":8`, `"difficulty":null`, `"size":6,"size":6`, `"seed":42`, `"elapsed":300`,
			`"session_id":` + strconv.Itoa(id), `"gr\u0069d":` + string(cells), `"Grid":[]`, `"givens":[]`, `"detail":{}`,
		} {
			reject("/submit", body+","+extra+"}", i18n.MsgGameReplayInvalid)
		}
		for _, suffix := range []string{" garbage", "{}", " null", "\x00", strings.Repeat(" ", gameRequestMaxBytes)} {
			reject("/finish", body+"}"+suffix, i18n.MsgGameReplayInvalid)
		}
		for _, raw := range []string{
			`{"difficulty":3,"grid":` + string(cells) + "}",
			`{"session_id":` + strconv.Itoa(id) + `,"grid":` + string(cells) + "}",
			`{"session_id":` + strconv.Itoa(id) + `,"difficulty":3}`,
			`{"session_id":9007199254740992,"difficulty":3,"grid":` + string(cells) + "}",
		} {
			reject("/finish", raw, i18n.MsgGameReplayInvalid)
		}
		time.Sleep(61 * time.Second)
		for _, value := range []string{"null", "-0", "1.0", "1e0", `"1"`, "7", "-1", "false", "18446744073709551616"} {
			reject("/submit", prefix+strings.Replace(string(cells), "1", value, 1)+"}", i18n.MsgGameReplayInvalid)
		}
		for _, raw := range []string{
			prefix + "[]}", prefix + "null}", `{"session_id":1}`, `{"grid":[]}`,
			strings.Replace(body, "[", "[0,", 1) + "}", strings.Replace(body, "[", "[[],", 1) + "}",
			prefix + "[[1]]}", prefix + "[1,0]}", strings.Replace(body, strconv.Itoa(id), "-0", 1) + "}",
		} {
			reject("/finish", raw, i18n.MsgGameReplayInvalid)
		}
		assert.Zero(t, player.balance())
		// Enter a fresh rate-limit window for settlement and receipt checks.
		time.Sleep(61 * time.Second)
		valid := renbanAnswer(id, solution)
		receipt := player.ok(http.MethodPost, renbanPath+"/submit", valid)
		require.Len(t, receipt, 9)
		for _, key := range []string{"session_id", "score", "reward", "limited_by", "progress", "balance", "best_score", "rule", "free_daily_limit"} {
			assert.Contains(t, receipt, key)
		}
		assert.EqualValues(t, 1, receipt["reward"])
		require.NoError(t, env.db.Model(session).Update("detail", `{"solution":[1],"seed":42}`).Error)
		assert.Equal(t, receipt, player.ok(http.MethodPost, renbanPath+"/finish", valid))
		reject("/finish", body+`,"solution":[]}`, i18n.MsgGameReplayInvalid)
		for _, extra := range []string{`"size":5`, `"difficulty":3`, `"detail":{}`, `"reward":99`, `"gri\u0064":` + string(cells)} {
			reject("/finish", body+","+extra+"}", i18n.MsgGameReplayInvalid)
		}
		solution[0] = solution[1]
		assert.Equal(t, gameMessage(i18n.MsgGameReplayInvalid), player.fails(http.MethodPost, renbanPath+"/submit", renbanAnswer(id, solution)))
		assert.Equal(t, 1.0, player.balance())
	})
}

func TestRenbanInfoHidesStorageErrors(t *testing.T) {
	env := renbanEnv(t)
	p := env.player(0, gameTestIpA)
	var failedTable string
	require.NoError(t, env.db.Callback().Row().Before("gorm:row").Register("test:renban_info", func(tx *gorm.DB) {
		if tx.Statement.Table == failedTable {
			tx.AddError(errors.New("private database detail: seed, solution"))
		}
	}))
	for _, failedTable = range []string{"game_reward_days", "game_sessions"} {
		assert.Equal(t, map[string]any{
			"success": false,
			"message": gameMessage(i18n.MsgGamePlayFailed),
		}, p.call(http.MethodGet, renbanPath, nil), failedTable)
	}
}

func TestGameRenbanFailedRewardIsRetryable(t *testing.T) {
	env := renbanEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		session, grid, _ := customRenbanRound(t, player)
		body := renbanAnswer(session.Id, grid)
		time.Sleep(180 * time.Second)
		fail := true
		require.NoError(t, env.db.Callback().Create().Before("gorm:create").Register("test:renban_log_failure", func(tx *gorm.DB) {
			if fail && tx.Statement.Table == "game_coin_logs" {
				tx.AddError(errors.New("private settlement detail"))
			}
		}))
		response := player.send(http.MethodPost, renbanPath+"/submit", body)
		require.Equal(t, http.StatusServiceUnavailable, response.Code)
		assert.Equal(t, "no-store", response.Header().Get("Cache-Control"))
		var envelope map[string]any
		require.NoError(t, common.Unmarshal(response.Body.Bytes(), &envelope))
		assert.Equal(t, map[string]any{
			"success": false,
			"message": gameMessage(i18n.MsgGameFinishFailed),
		}, envelope)
		assert.Zero(t, player.balance())
		assert.NotNil(t, player.ok(http.MethodGet, renbanPath+"/state", nil)["session"])

		fail = false
		receipt := player.ok(http.MethodPost, renbanPath+"/finish", body)
		assert.EqualValues(t, 1, receipt["reward"])
		progress := receipt["progress"].(map[string]any)
		assert.EqualValues(t, 1, progress["plays_today"])
		assert.EqualValues(t, 180, progress["seconds_today"])
		assert.Equal(t, 1.0, player.balance())
	})
}

func TestRenbanConcurrentSettlement(t *testing.T) {
	for _, scenario := range []string{"same", "alternate", "mixed"} {
		t.Run(scenario, func(t *testing.T) {
			env := renbanEnv(t)
			gameTestWAL(t, env)
			synctest.Test(t, func(t *testing.T) {
				player := env.player(0, gameTestIpA)
				session, grid, alternate := customRenbanRound(t, player)
				wrong := append([]int(nil), grid...)
				wrong[0], wrong[1] = wrong[1], wrong[0]
				var state renbanState
				require.NoError(t, common.UnmarshalJsonStr(session.State, &state))
				require.False(t, renban.Verify(state.Puzzle, wrong))
				time.Sleep(180 * time.Second)
				var receipt map[string]any
				for range 2 {
					var responses [8]map[string]any
					var wg sync.WaitGroup
					start := make(chan struct{})
					for i := range responses {
						wg.Go(func() {
							<-start
							path := []string{renbanPath + "/submit", renbanPath + "/finish"}[i%2]
							answer := grid
							if scenario != "same" && i%2 == 1 {
								answer = alternate
							}
							if scenario == "mixed" && i%4 >= 2 {
								answer = wrong
							}
							responses[i] = player.call(http.MethodPost, path, renbanAnswer(session.Id, answer))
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
				next := player.ok(http.MethodPost, renbanPath+"/start", map[string]int{"difficulty": 1})
				assert.Equal(t, receipt, player.ok(http.MethodPost, renbanPath+"/submit", renbanAnswer(session.Id, alternate)))
				active := player.ok(http.MethodGet, renbanPath+"/state", nil)["session"]
				assert.Equal(t, next, active)
				var entries int64
				require.NoError(t, env.db.Model(&model.GameCoinLog{}).Where("user_id = ? AND type = ?", player.user.Id, model.GameCoinLogTypeGameReward).Count(&entries).Error)
				assert.EqualValues(t, 1, entries)
				var audits []model.Log
				require.NoError(t, env.db.Where("user_id = ? AND type = ? AND content LIKE ?", player.user.Id, model.LogTypeSystem, "游戏奖励%").Find(&audits).Error)
				require.Len(t, audits, 1)
				assert.Contains(t, audits[0].Content, "连号组数独")
				var metadata map[string]any
				require.NoError(t, common.UnmarshalJsonStr(audits[0].Other, &metadata))
				assert.Equal(t, gameRenban, metadata["game"])
				assert.EqualValues(t, session.Id, metadata["session_id"])
			})
		})
	}
}

func TestRenbanServerTimeBoundaries(t *testing.T) {
	env := renbanEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		time.Sleep(900 * time.Millisecond)
		session, first, _ := customRenbanRound(t, player)
		// An unrelated start with a reused row ID must not block this
		// persisted round after a database switch or process restart.
		other := *session
		other.Seed++
		foreign := *session
		foreign.UserId++
		previous := *session
		previous.Id++
		renbanStarts.Set(renbanClockFor(&previous), time.Now().Add(time.Hour))
		defer renbanStarts.Delete(renbanClockFor(&previous))
		renbanStarts.Set(renbanClockFor(&foreign), time.Now().Add(time.Hour))
		defer renbanStarts.Delete(renbanClockFor(&foreign))
		renbanStarts.Set(renbanClockFor(&other), time.Now().Add(time.Hour))
		defer renbanStarts.Delete(renbanClockFor(&other))
		body := renbanAnswer(session.Id, first)
		time.Sleep(9*time.Second - time.Nanosecond)
		assert.Equal(t, gameMessage(i18n.MsgGameReplayInvalid), player.fails(http.MethodPost, renbanPath+"/finish", body))
		time.Sleep(time.Nanosecond)
		result := player.ok(http.MethodPost, renbanPath+"/finish", body)
		assert.Zero(t, result["reward"])
		assert.EqualValues(t, 9, result["progress"].(map[string]any)["seconds_today"])

		player = env.player(0, gameTestIpB)
		session, first, _ = customRenbanRound(t, player)
		body = renbanAnswer(session.Id, first)
		time.Sleep(180*time.Second - time.Nanosecond)
		limited := player.ok(http.MethodPost, renbanPath+"/finish", body)
		assert.Zero(t, limited["reward"])
		assert.EqualValues(t, 179, limited["progress"].(map[string]any)["seconds_today"])
		assert.Equal(t, model.GameRewardLimitedByTime, limited["limited_by"])

		player = env.player(0, "192.0.2.10")
		session, first, _ = customRenbanRound(t, player)
		body = renbanAnswer(session.Id, first)
		time.Sleep(180 * time.Second)
		exact := player.ok(http.MethodPost, renbanPath+"/finish", body)
		assert.EqualValues(t, 1, exact["reward"])
		assert.EqualValues(t, 180, exact["progress"].(map[string]any)["seconds_today"])
	})
}

func TestGameRenbanStoredBoardAndOwnership(t *testing.T) {
	env := renbanEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		other := env.player(0, gameTestIpB)
		session, _, second := customRenbanRound(t, player)
		time.Sleep(180 * time.Second)
		body := renbanAnswer(session.Id, second)
		assert.Equal(t, gameMessage(i18n.MsgGameSessionNotFound), player.fails(http.MethodPost, renbanPath+"/submit", renbanAnswer(session.Id+1, second)))
		assert.Nil(t, other.ok(http.MethodGet, renbanPath+"/state", nil)["session"])
		assert.Equal(t, gameMessage(i18n.MsgGameSessionNotFound), other.fails(http.MethodPost, renbanPath+"/finish", body))

		for _, corrupt := range []string{
			strings.Replace(session.State, `"givens":[0`, `"givens":[null`, 1),
			strings.Replace(session.State, `"givens":[0`, `"givens":[-0`, 1),
			strings.Replace(session.State, `"cells":[0,1]`, `"cells":[0,2]`, 1),
			strings.Replace(session.State, `"cells":[0,1]`, `"cells":[null,1]`, 1),
			strings.Replace(session.State, `"cells":[0,1]`, `"cells":[],"cells":[0,1]`, 1),
			strings.TrimSuffix(session.State, "}") + `,"si\u007ae":6}`,
			strings.Replace(session.State, `"size":6`, `"size":5`, 1),
		} {
			require.NoError(t, env.db.Model(&model.GameSession{}).Where("id = ?", session.Id).Update("state", corrupt).Error)
			assert.Equal(t, gameMessage(i18n.MsgGamePlayFailed), player.fails(http.MethodGet, renbanPath+"/state", nil))
			assert.Equal(t, gameMessage(i18n.MsgGamePlayFailed), player.fails(http.MethodPost, renbanPath+"/finish", body))
		}
	})
}

func TestGameRenbanExpiry(t *testing.T) {
	env := renbanEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		exact, grid, _ := customRenbanRound(t, player)
		body := renbanAnswer(exact.Id, grid)
		time.Sleep(skillSessionTTL * time.Second)
		assert.NotNil(t, player.ok(http.MethodGet, renbanPath+"/state", nil)["session"])
		result := player.ok(http.MethodPost, renbanPath+"/finish", body)
		assert.EqualValues(t, 36*5, result["progress"].(map[string]any)["seconds_today"])
		old, grid, _ := customRenbanRound(t, player)
		body = renbanAnswer(old.Id, grid)
		// The coarse timestamp alone can expire a round even if the
		// nanosecond timestamp has not yet reached the TTL.
		require.NoError(t, env.db.Model(&model.GameSession{}).Where("id = ?", old.Id).
			Update("created_at", old.CreatedAt-skillSessionTTL-1).Error)
		assert.Nil(t, player.ok(http.MethodGet, renbanPath+"/state", nil)["session"])
		assert.Equal(t, gameMessage(i18n.MsgGameSessionExpired), player.fails(http.MethodPost, renbanPath+"/finish", body))
		require.NoError(t, env.db.Model(old).Update("created_at", old.CreatedAt).Error)
		time.Sleep(skillSessionTTL*time.Second + time.Nanosecond)
		assert.Nil(t, player.ok(http.MethodGet, renbanPath+"/state", nil)["session"])
		assert.Equal(t, gameMessage(i18n.MsgGameSessionExpired), player.fails(http.MethodPost, renbanPath+"/finish", body))
	})
}

func TestGameRenbanSupersededRoundCannotResume(t *testing.T) {
	env := renbanEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		old, grid, _ := customRenbanRound(t, player)
		// Model the two rows left by concurrent starts on different nodes.
		newest := *old
		newest.Id = 0
		require.NoError(t, env.db.Create(&newest).Error)
		time.Sleep(180 * time.Second)
		view := player.ok(http.MethodGet, renbanPath+"/state", nil)["session"].(map[string]any)
		assert.EqualValues(t, newest.Id, view["session_id"])
		body := renbanAnswer(old.Id, grid)
		assert.Equal(t, gameMessage(i18n.MsgGameSessionNotFound), player.fails(http.MethodPost, renbanPath+"/finish", body))
		body["session_id"] = newest.Id
		assert.EqualValues(t, 1, player.ok(http.MethodPost, renbanPath+"/finish", body)["reward"])
		assert.Nil(t, player.ok(http.MethodGet, renbanPath+"/state", nil)["session"])
		body["session_id"] = old.Id
		assert.Equal(t, gameMessage(i18n.MsgGameSessionNotFound), player.fails(http.MethodPost, renbanPath+"/finish", body))
		assert.Equal(t, 1.0, player.balance())
	})
}

func TestRenbanDifficultyAndDailyReward(t *testing.T) {
	env := renbanEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		for _, tc := range []struct{ difficulty, reward, balance int }{{1, 0, 0}, {2, 1, 1}, {3, 0, 1}} {
			start := player.ok(http.MethodPost, renbanPath+"/start", map[string]int{"difficulty": tc.difficulty})
			session, err := model.GetUserGameSession(player.user.Id, gameRenban, int(start["session_id"].(float64)))
			require.NoError(t, err)
			_, grid, err := renban.Generate(tc.difficulty, uint32(session.Seed))
			require.NoError(t, err)
			time.Sleep(180 * time.Second)
			body := renbanAnswer(session.Id, grid)
			body["difficulty"] = tc.difficulty
			receipt := player.ok(http.MethodPost, renbanPath+"/finish", body)
			assert.EqualValues(t, tc.reward, receipt["reward"])
			assert.EqualValues(t, tc.balance, player.balance())
		}
	})
}
