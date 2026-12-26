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
	"github.com/QuantumNous/new-api/pkg/compass"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

const compassGamePath = "/api/game/compass"

func compassEnv(t *testing.T) *gameTestEnv {
	t.Helper()
	require.NoError(t, i18n.Init())
	return newGameTestEnv(t, gameSetting(func(setting *operation_setting.GameSetting) {
		setting.Compass.Enabled = true
	}))
}

func compassAnswer(id int, grid [][]int) map[string]any {
	return map[string]any{"session_id": id, "grid": grid}
}

func customCompassRound(t *testing.T, player *gamePlayer) (*model.GameSession, [][]int, [][]int) {
	t.Helper()
	// Only north and west are given. A southward extension of the
	// first region along the right edge leaves both clues unchanged.
	p := compass.Puzzle{Level: 2, Size: 8, Compasses: make([]compass.Compass, 8)}
	grid, alternate := make([][]int, 8), make([][]int, 8)
	for r := range 8 {
		p.Compasses[r] = compass.Compass{Row: r, Col: 0, North: 0, South: -1, East: -1, West: 0}
		grid[r] = make([]int, 8)
		for c := range 8 {
			grid[r][c] = r
		}
		alternate[r] = append([]int(nil), grid[r]...)
	}
	alternate[1][7] = 0
	require.True(t, compass.Verify(p, grid))
	require.True(t, compass.Verify(p, alternate))
	state, err := common.Marshal(compassState{Puzzle: p, StartedAtNS: time.Now().UnixNano()})
	require.NoError(t, err)
	session, err := model.CreateGameSession(player.user.Id, gameCompass, 42, string(state))
	require.NoError(t, err)
	return session, grid, alternate
}

func TestCompassDisabled(t *testing.T) {
	require.NoError(t, i18n.Init())
	player := newGameTestEnv(t, gameSetting(nil)).player(0, gameTestIpA)
	disabled := gameMessage(i18n.MsgGamePlayDisabled)
	assert.Equal(t, disabled, player.fails(http.MethodGet, compassGamePath, nil))
	assert.Equal(t, disabled, player.fails(http.MethodGet, compassGamePath+"/state", nil))
	assert.Equal(t, disabled, player.fails(http.MethodPost, compassGamePath+"/start", map[string]int{"level": 1}))
	assert.Equal(t, disabled, player.fails(http.MethodPost, compassGamePath+"/finish", nil))
	assert.Equal(t, disabled, player.fails(http.MethodPost, compassGamePath+"/submit", nil))
}

func TestCompassRejectedStartPreservesCurrentBoard(t *testing.T) {
	env := compassEnv(t)
	player := env.player(0, gameTestIpA)
	body := map[string]int{"level": 1}
	first := player.ok(http.MethodPost, compassGamePath+"/start", body)

	previous := common.TurnstileCheckEnabled
	common.TurnstileCheckEnabled = true
	t.Cleanup(func() { common.TurnstileCheckEnabled = previous })
	setting := operation_setting.GetGameSetting().Clone()
	setting.PlayTurnstileEnabled = true
	operation_setting.SetGameSettingForTest(setting)
	assert.Equal(t, gameMessage(i18n.MsgGameTurnstileRequired), player.fails(http.MethodPost, compassGamePath+"/start", body))
	assert.Equal(t, first, player.ok(http.MethodGet, compassGamePath+"/state", nil)["session"])

	// A storage failure after the new ID was allocated must roll back
	// both that row and the deletion of the previous game.
	common.TurnstileCheckEnabled = false
	require.NoError(t, env.db.Callback().Update().Before("gorm:update").Register("test:compass_start_failure", func(tx *gorm.DB) {
		if tx.Statement.Table == "game_sessions" {
			tx.AddError(errors.New("failed to persist private game state"))
		}
	}))
	assert.Equal(t, gameMessage(i18n.MsgGameStartFailed), player.fails(http.MethodPost, compassGamePath+"/start", body))
	assert.Equal(t, first, player.ok(http.MethodGet, compassGamePath+"/state", nil)["session"])
}

func TestCompassPublicViewAndStrictFinishEnvelope(t *testing.T) {
	env := compassEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		reject := func(path, raw, message string) {
			t.Helper()
			req := httptest.NewRequest(http.MethodPost, compassGamePath+path, strings.NewReader(raw))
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
		info := player.ok(http.MethodGet, compassGamePath, nil)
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
		view := player.ok(http.MethodPost, compassGamePath+"/start", map[string]int{"level": 2})
		id := int(view["session_id"].(float64))
		session, err := model.GetUserGameSession(player.user.Id, gameCompass, id)
		require.NoError(t, err)
		_, solution, err := compass.Generate(2, uint32(session.Seed))
		require.NoError(t, err)
		var state map[string]any
		require.NoError(t, common.UnmarshalJsonStr(session.State, &state))
		assert.NotContains(t, state, "solution")
		assert.NotContains(t, state, "seed")
		expected := map[string]any{
			"session_id": float64(id), "level": float64(2), "size": float64(8), "compasses": state["compasses"],
		}
		require.Equal(t, expected, view)
		private := strings.TrimSuffix(session.State, "}") + `,"solution":[],"detail":{"seed":42},"seed":42,"COMPASSES":[]}`
		require.NoError(t, env.db.Model(session).Update("state", private).Error)
		assert.Equal(t, map[string]any{"session": view}, player.ok(http.MethodGet, compassGamePath+"/state", nil))
		time.Sleep(180 * time.Second)
		encoded, err := common.Marshal(solution)
		require.NoError(t, err)
		prefix := `{"session_id":` + strconv.Itoa(id) + `,"grid":`
		body := prefix + string(encoded)
		for _, extra := range []string{
			`"level":2`, `"size":8`, `"solution":[]`, `"detail":null`, `"seed":42`, `"elapsed":300`,
			`"session_id":` + strconv.Itoa(id), `"gr\u0069d":` + string(encoded), `"Grid":[]`,
		} {
			reject("/submit", body+","+extra+"}", i18n.MsgGameReplayInvalid)
		}
		for _, suffix := range []string{" garbage", "{}", " null", strings.Repeat(" ", gameRequestMaxBytes)} {
			reject("/finish", body+"}"+suffix, i18n.MsgGameReplayInvalid)
		}
		time.Sleep(61 * time.Second)
		for _, token := range []string{"null", "-0", "0.0", "0e0", `"0"`, "11", "-1", "false", "18446744073709551616"} {
			reject("/submit", prefix+strings.Replace(string(encoded), "0", token, 1)+"}", i18n.MsgGameReplayInvalid)
		}
		for _, raw := range []string{
			prefix + "[]}", prefix + "null}", prefix + "[[0]]}", prefix + "[[],null]}", prefix + "[1,0]}",
			strings.Replace(body, "[[", "[[0,", 1) + "}", strings.Replace(body, "[[", "[[],[", 1) + "}",
			strings.Replace(body, strconv.Itoa(id), "-0", 1) + "}",
		} {
			reject("/finish", raw, i18n.MsgGameReplayInvalid)
		}
		assert.Zero(t, player.balance())
		valid := compassAnswer(id, solution)

		receipt := player.ok(http.MethodPost, compassGamePath+"/submit", valid)
		require.Len(t, receipt, 9)
		for _, key := range []string{"session_id", "score", "reward", "limited_by", "progress", "balance", "best_score", "rule", "free_daily_limit"} {
			assert.Contains(t, receipt, key)
		}
		assert.EqualValues(t, 1, receipt["reward"])
		require.NoError(t, env.db.Model(session).Update("detail", `{"solution":[1],"seed":42}`).Error)
		assert.Equal(t, receipt, player.ok(http.MethodPost, compassGamePath+"/finish", valid))
		reject("/finish", body+`,"solution":[]}`, i18n.MsgGameReplayInvalid)
		time.Sleep(61 * time.Second)
		for _, extra := range []string{`"size":5`, `"level":3`, `"detail":{}`, `"reward":99`, `"gr\u0069d":` + string(encoded)} {
			reject("/finish", body+","+extra+"}", i18n.MsgGameReplayInvalid)
		}
		solution[0][0] = len(state["compasses"].([]any))
		assert.Equal(t, gameMessage(i18n.MsgGameReplayInvalid), player.fails(http.MethodPost, compassGamePath+"/submit", compassAnswer(id, solution)))
		assert.Equal(t, 1.0, player.balance())
	})
}

func TestCompassConcurrentSettlement(t *testing.T) {
	for _, scenario := range []string{"same", "alternate", "mixed"} {
		t.Run(scenario, func(t *testing.T) {
			env := compassEnv(t)
			gameTestWAL(t, env)
			synctest.Test(t, func(t *testing.T) {
				player := env.player(0, gameTestIpA)
				session, grid, alternate := customCompassRound(t, player)
				wrong := make([][]int, 8)
				for r := range grid {
					wrong[r] = append([]int(nil), grid[r]...)
				}
				wrong[2][7] = 0 // Isolated cell with otherwise valid counts.
				time.Sleep(180 * time.Second)
				var receipt map[string]any
				for range 2 {
					var responses [8]map[string]any
					var wg sync.WaitGroup
					start := make(chan struct{})
					for i := range responses {
						wg.Go(func() {
							<-start
							path := []string{compassGamePath + "/submit", compassGamePath + "/finish"}[i%2]
							answer := grid
							if scenario != "same" && i%2 == 1 {
								answer = alternate
							}
							if scenario == "mixed" && i%4 >= 2 {
								answer = wrong
							}
							responses[i] = player.call(http.MethodPost, path, compassAnswer(session.Id, answer))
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
				next := player.ok(http.MethodPost, compassGamePath+"/start", map[string]int{"level": 1})
				assert.Equal(t, receipt, player.ok(http.MethodPost, compassGamePath+"/submit", compassAnswer(session.Id, alternate)))
				active := player.ok(http.MethodGet, compassGamePath+"/state", nil)["session"]
				assert.Equal(t, next, active)
				var entries int64
				require.NoError(t, env.db.Model(&model.GameCoinLog{}).Where("user_id = ? AND type = ?", player.user.Id, model.GameCoinLogTypeGameReward).Count(&entries).Error)
				assert.EqualValues(t, 1, entries)
			})
		})
	}
}

func TestCompassServerTimeBoundaries(t *testing.T) {
	env := compassEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		time.Sleep(900 * time.Millisecond)
		session, first, _ := customCompassRound(t, player)
		// An unrelated start with a reused row ID must not block this
		// persisted round after a database switch or process restart.
		other := *session
		other.Seed++
		foreign := *session
		foreign.UserId++
		previous := *session
		previous.Id++
		compassStarts.Set(compassClockFor(&previous), time.Now().Add(time.Hour))
		defer compassStarts.Delete(compassClockFor(&previous))
		compassStarts.Set(compassClockFor(&foreign), time.Now().Add(time.Hour))
		defer compassStarts.Delete(compassClockFor(&foreign))
		compassStarts.Set(compassClockFor(&other), time.Now().Add(time.Hour))
		defer compassStarts.Delete(compassClockFor(&other))
		body := compassAnswer(session.Id, first)
		time.Sleep(16*time.Second - time.Nanosecond)
		assert.Equal(t, gameMessage(i18n.MsgGameReplayInvalid), player.fails(http.MethodPost, compassGamePath+"/finish", body))
		time.Sleep(time.Nanosecond)
		result := player.ok(http.MethodPost, compassGamePath+"/finish", body)
		assert.Zero(t, result["reward"])
		assert.EqualValues(t, 16, result["progress"].(map[string]any)["seconds_today"])

		player = env.player(0, gameTestIpB)
		session, first, _ = customCompassRound(t, player)
		body = compassAnswer(session.Id, first)
		time.Sleep(180*time.Second - time.Nanosecond)
		limited := player.ok(http.MethodPost, compassGamePath+"/finish", body)
		assert.Zero(t, limited["reward"])
		assert.EqualValues(t, 179, limited["progress"].(map[string]any)["seconds_today"])
		assert.Equal(t, model.GameRewardLimitedByTime, limited["limited_by"])

		player = env.player(0, "192.0.2.10")
		session, first, _ = customCompassRound(t, player)
		body = compassAnswer(session.Id, first)
		time.Sleep(180 * time.Second)
		exact := player.ok(http.MethodPost, compassGamePath+"/finish", body)
		assert.EqualValues(t, 1, exact["reward"])
		assert.EqualValues(t, 180, exact["progress"].(map[string]any)["seconds_today"])
	})
}

func TestGameCompassStoredBoardAndOwnership(t *testing.T) {
	env := compassEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		other := env.player(0, gameTestIpB)
		session, _, second := customCompassRound(t, player)
		time.Sleep(180 * time.Second)
		body := compassAnswer(session.Id, second)
		assert.Nil(t, other.ok(http.MethodGet, compassGamePath+"/state", nil)["session"])
		assert.Equal(t, gameMessage(i18n.MsgGameSessionNotFound), other.fails(http.MethodPost, compassGamePath+"/finish", body))

		for _, corrupt := range []string{
			strings.Replace(session.State, `"north":0`, `"north":null`, 1),
			strings.Replace(session.State, `"north":0`, `"north":-0`, 1),
			strings.Replace(session.State, `"north":0`, `"north":-2`, 1),
			strings.Replace(session.State, `"north":0`, `"north":0,"nor\u0074h":0`, 1),
			strings.Replace(session.State, `"row":0`, `"row":1`, 1),
			strings.Replace(session.State, `"east":-1,`, "", 1),
			strings.Replace(session.State, `"compasses":`, `"missing":`, 1),
			strings.TrimSuffix(session.State, "}") + `,"si\u007ae":6}`,
		} {
			require.NoError(t, env.db.Model(&model.GameSession{}).Where("id = ?", session.Id).Update("state", corrupt).Error)
			assert.Equal(t, gameMessage(i18n.MsgGamePlayFailed), player.fails(http.MethodGet, compassGamePath+"/state", nil))
			assert.Equal(t, gameMessage(i18n.MsgGamePlayFailed), player.fails(http.MethodPost, compassGamePath+"/finish", body))
		}
	})
}

func TestGameCompassLocalClockAndRestart(t *testing.T) {
	env := compassEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		for _, level := range []int{1, 2, 3} {
			time.Sleep(950 * time.Millisecond)
			start := player.ok(http.MethodPost, compassGamePath+"/start", map[string]int{"level": level})
			session, err := model.GetUserGameSession(player.user.Id, gameCompass, int(start["session_id"].(float64)))
			require.NoError(t, err)
			_, e, err := compass.Generate(level, uint32(session.Seed))
			require.NoError(t, err)
			body := compassAnswer(session.Id, e)
			if level == 2 {
				// A wall clock jump cannot add time while the local clock exists.
				var state compassState
				require.NoError(t, common.UnmarshalJsonStr(session.State, &state))
				state.StartedAtNS -= int64(180 * time.Second)
				data, err := common.Marshal(state)
				require.NoError(t, err)
				require.NoError(t, env.db.Model(session).Updates(map[string]any{"state": string(data), "created_at": session.CreatedAt - 180}).Error)
			} else {
				compassStarts.Delete(compassClockFor(session))
			}
			time.Sleep(time.Duration(len(e)*len(e))*250*time.Millisecond - time.Nanosecond)
			assert.Equal(t, gameMessage(i18n.MsgGameReplayInvalid), player.fails(http.MethodPost, compassGamePath+"/finish", body))
			time.Sleep(time.Nanosecond)
			result := player.ok(http.MethodPost, compassGamePath+"/submit", body)
			assert.EqualValues(t, level, result["score"])
			assert.Zero(t, result["reward"])
		}
	})
}

func TestCompassStartWaitIsNotPlayTime(t *testing.T) {
	env := compassEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		// A delayed write must not let a player submit immediately or
		// reach the reward threshold a second before the board is old enough.
		require.NoError(t, env.db.Callback().Create().Before("gorm:create").Register("test:compass_start_wait", func(tx *gorm.DB) {
			if tx.Statement.Table == "game_sessions" {
				time.Sleep(20 * time.Second)
			}
		}))
		start := player.ok(http.MethodPost, compassGamePath+"/start", map[string]int{"level": 2})
		session, err := model.GetUserGameSession(player.user.Id, gameCompass, int(start["session_id"].(float64)))
		require.NoError(t, err)
		_, grid, err := compass.Generate(2, uint32(session.Seed))
		require.NoError(t, err)
		answer := compassAnswer(session.Id, grid)
		assert.Equal(t, gameMessage(i18n.MsgGameReplayInvalid), player.fails(http.MethodPost, compassGamePath+"/submit", answer))

		compassStarts.Delete(compassClockFor(session))
		time.Sleep(180*time.Second - time.Nanosecond)
		result := player.ok(http.MethodPost, compassGamePath+"/finish", answer)
		assert.Zero(t, result["reward"])
		assert.EqualValues(t, 179, result["progress"].(map[string]any)["seconds_today"])
		assert.Zero(t, player.balance())
	})
}

func TestCompassSubmitWaitIsNotPlayTime(t *testing.T) {
	env := compassEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		session, grid, _ := customCompassRound(t, player)
		body := compassAnswer(session.Id, grid)
		// Cross each boundary while the request waits to read its session.
		require.NoError(t, env.db.Callback().Query().Before("gorm:query").Register("test:compass_read_wait", func(tx *gorm.DB) {
			if tx.Statement.Table == "game_sessions" {
				time.Sleep(time.Nanosecond)
			}
		}))
		start := time.Now()
		time.Sleep(16*time.Second - time.Nanosecond)
		assert.Equal(t, gameMessage(i18n.MsgGameReplayInvalid), player.fails(http.MethodPost, compassGamePath+"/submit", body))
		require.GreaterOrEqual(t, time.Since(start), 16*time.Second)
		time.Sleep(time.Until(start.Add(180*time.Second - time.Nanosecond)))
		result := player.ok(http.MethodPost, compassGamePath+"/finish", body)
		assert.EqualValues(t, 179, result["progress"].(map[string]any)["seconds_today"])
		assert.Equal(t, model.GameRewardLimitedByTime, result["limited_by"])
		assert.Zero(t, result["reward"])
		assert.Zero(t, player.balance())
	})
}

func TestGameCompassExpiry(t *testing.T) {
	env := compassEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		exact, grid, _ := customCompassRound(t, player)
		body := compassAnswer(exact.Id, grid)
		time.Sleep(skillSessionTTL * time.Second)
		assert.NotNil(t, player.ok(http.MethodGet, compassGamePath+"/state", nil)["session"])
		result := player.ok(http.MethodPost, compassGamePath+"/finish", body)
		assert.EqualValues(t, 64*15, result["progress"].(map[string]any)["seconds_today"])
		old, grid, _ := customCompassRound(t, player)
		body = compassAnswer(old.Id, grid)
		// The coarse timestamp alone can expire a round even if the
		// nanosecond timestamp has not yet reached the TTL.
		require.NoError(t, env.db.Model(&model.GameSession{}).Where("id = ?", old.Id).
			Update("created_at", old.CreatedAt-skillSessionTTL-1).Error)
		assert.Nil(t, player.ok(http.MethodGet, compassGamePath+"/state", nil)["session"])
		assert.Equal(t, gameMessage(i18n.MsgGameSessionExpired), player.fails(http.MethodPost, compassGamePath+"/finish", body))
		require.NoError(t, env.db.Model(old).Update("created_at", old.CreatedAt).Error)
		time.Sleep(skillSessionTTL*time.Second + time.Nanosecond)
		assert.Nil(t, player.ok(http.MethodGet, compassGamePath+"/state", nil)["session"])
		assert.Equal(t, gameMessage(i18n.MsgGameSessionExpired), player.fails(http.MethodPost, compassGamePath+"/finish", body))
	})
}

func TestGameCompassSupersededRoundCannotResume(t *testing.T) {
	env := compassEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		old, grid, _ := customCompassRound(t, player)
		// Model the two rows left by concurrent starts on different nodes.
		newest := *old
		newest.Id = 0
		require.NoError(t, env.db.Create(&newest).Error)
		time.Sleep(180 * time.Second)
		view := player.ok(http.MethodGet, compassGamePath+"/state", nil)["session"].(map[string]any)
		assert.EqualValues(t, newest.Id, view["session_id"])
		body := compassAnswer(old.Id, grid)
		assert.Equal(t, gameMessage(i18n.MsgGameSessionNotFound), player.fails(http.MethodPost, compassGamePath+"/finish", body))
		body["session_id"] = newest.Id
		assert.EqualValues(t, 1, player.ok(http.MethodPost, compassGamePath+"/finish", body)["reward"])
		assert.Nil(t, player.ok(http.MethodGet, compassGamePath+"/state", nil)["session"])
		body["session_id"] = old.Id
		assert.Equal(t, gameMessage(i18n.MsgGameSessionNotFound), player.fails(http.MethodPost, compassGamePath+"/finish", body))
		assert.Equal(t, 1.0, player.balance())
	})
}

func TestCompassLevelAndDailyReward(t *testing.T) {
	env := compassEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		for _, tc := range []struct{ level, reward, balance int }{{1, 0, 0}, {2, 1, 1}, {3, 0, 1}} {
			start := player.ok(http.MethodPost, compassGamePath+"/start", map[string]int{"level": tc.level})
			session, err := model.GetUserGameSession(player.user.Id, gameCompass, int(start["session_id"].(float64)))
			require.NoError(t, err)
			_, grid, err := compass.Generate(tc.level, uint32(session.Seed))
			require.NoError(t, err)
			time.Sleep(180 * time.Second)
			receipt := player.ok(http.MethodPost, compassGamePath+"/finish", compassAnswer(session.Id, grid))
			assert.EqualValues(t, tc.reward, receipt["reward"])
			assert.EqualValues(t, tc.balance, player.balance())
		}
	})
}

func TestCompassConcurrentStarts(t *testing.T) {
	env := compassEnv(t)
	gameTestWAL(t, env)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		var starts [8]map[string]any
		var wg sync.WaitGroup
		gate := make(chan struct{})
		for i := range starts {
			wg.Go(func() {
				<-gate
				starts[i] = player.call(http.MethodPost, compassGamePath+"/start", map[string]int{"level": 2})
			})
		}
		close(gate)
		wg.Wait()
		latest, err := model.GetLatestGameSession(player.user.Id, gameCompass)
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
				assert.Equal(t, view, player.ok(http.MethodGet, compassGamePath+"/state", nil)["session"])
			}
		}
		require.Contains(t, ids, latest.Id)
		_, grid, err := compass.Generate(2, uint32(latest.Seed))
		require.NoError(t, err)
		time.Sleep(180 * time.Second)
		for _, id := range ids {
			if id == latest.Id {
				continue
			}
			assert.Equal(t, gameMessage(i18n.MsgGameSessionNotFound), player.fails(http.MethodPost, compassGamePath+"/submit", compassAnswer(id, grid)))
		}
		answer := compassAnswer(latest.Id, grid)
		receipt := player.ok(http.MethodPost, compassGamePath+"/finish", answer)
		assert.EqualValues(t, 1, receipt["reward"])
		time.Sleep(skillSessionTTL*time.Second + time.Nanosecond)
		assert.Nil(t, player.ok(http.MethodGet, compassGamePath+"/state", nil)["session"])
		assert.Equal(t, receipt, player.ok(http.MethodPost, compassGamePath+"/submit", answer))
		assert.Equal(t, 1.0, player.balance())
	})
}

func TestGameCompassExpiresDuringSettlement(t *testing.T) {
	env := compassEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		session, grid, _ := customCompassRound(t, player)
		// Simulate a wait for the row lock that crosses the inclusive deadline.
		require.NoError(t, env.db.Callback().Update().Before("gorm:update").Register("test:compass_delay", func(tx *gorm.DB) {
			if tx.Statement.Table == "game_sessions" {
				time.Sleep(time.Nanosecond)
			}
		}))
		time.Sleep(skillSessionTTL * time.Second)
		assert.Equal(t, gameMessage(i18n.MsgGameSessionExpired), player.fails(http.MethodPost, compassGamePath+"/finish", compassAnswer(session.Id, grid)))
		stored, err := model.GetUserGameSession(player.user.Id, gameCompass, session.Id)
		require.NoError(t, err)
		assert.Equal(t, model.GameSessionStatusPlaying, stored.Status)
		assert.Zero(t, player.balance())
		info := player.ok(http.MethodGet, compassGamePath, nil)
		assert.Zero(t, info["progress"].(map[string]any)["plays_today"])
		assert.Nil(t, player.ok(http.MethodGet, compassGamePath+"/state", nil)["session"])
	})
}

func TestGameCompassLocalExpiryRollsBackReward(t *testing.T) {
	env := compassEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		session, answer, _ := customCompassRound(t, player)
		// The local clock reaches the limit a second before the stored one.
		key := compassClockFor(session)
		compassStarts.Set(key, time.Now().Add(-time.Second))
		defer compassStarts.Delete(key)
		require.NoError(t, env.db.Callback().Create().After("gorm:create").Register("test:compass_reward_delay", func(tx *gorm.DB) {
			if tx.Statement.Table == "game_coin_logs" {
				// Eviction must not relax the deadline of an in-flight request.
				compassStarts.Delete(key)
				time.Sleep(time.Nanosecond)
			}
		}))
		time.Sleep((skillSessionTTL - 1) * time.Second)
		require.NotNil(t, player.ok(http.MethodGet, compassGamePath+"/state", nil)["session"])
		assert.Equal(t, gameMessage(i18n.MsgGameSessionExpired), player.fails(http.MethodPost, compassGamePath+"/submit", compassAnswer(session.Id, answer)))
		stored, err := model.GetUserGameSession(player.user.Id, gameCompass, session.Id)
		require.NoError(t, err)
		assert.Equal(t, model.GameSessionStatusPlaying, stored.Status)
		assert.Zero(t, player.balance())
		var entries int64
		require.NoError(t, env.db.Model(&model.GameCoinLog{}).Where("user_id = ?", player.user.Id).Count(&entries).Error)
		assert.Zero(t, entries)
		info := player.ok(http.MethodGet, compassGamePath, nil)
		assert.Zero(t, info["progress"].(map[string]any)["plays_today"])
	})
}
