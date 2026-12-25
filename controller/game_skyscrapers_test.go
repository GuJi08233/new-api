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
	"github.com/QuantumNous/new-api/pkg/skyscrapers"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const skyscrapersPath = "/api/game/skyscrapers"

func skyscrapersEnv(t *testing.T) *gameTestEnv {
	t.Helper()
	require.NoError(t, i18n.Init())
	return newGameTestEnv(t, gameSetting(func(setting *operation_setting.GameSetting) {
		setting.Skyscrapers.Enabled = true
	}))
}

func customSkyscrapersRound(t *testing.T, player *gamePlayer) (*model.GameSession, []int, []int) {
	t.Helper()
	puzzle := skyscrapers.Puzzle{
		Level: 2, Size: 5,
		Top: []int{0, 0, 0, 0, 0}, Bottom: []int{0, 0, 0, 0, 0},
		Left: []int{5, 0, 0, 0, 0}, Right: []int{0, 0, 0, 0, 0},
		Givens: make([]int, 25),
	}
	first := []int{1, 2, 3, 4, 5, 2, 3, 4, 5, 1, 3, 4, 5, 1, 2, 4, 5, 1, 2, 3, 5, 1, 2, 3, 4}
	second := []int{1, 2, 3, 4, 5, 3, 4, 5, 1, 2, 5, 1, 2, 3, 4, 2, 3, 4, 5, 1, 4, 5, 1, 2, 3}
	require.True(t, skyscrapers.Verify(puzzle, first))
	require.True(t, skyscrapers.Verify(puzzle, second))
	state, err := common.Marshal(skyscrapersState{Puzzle: puzzle, StartedAtNS: time.Now().UnixNano()})
	require.NoError(t, err)
	session, err := model.CreateGameSession(player.user.Id, gameSkyscrapers, 42, string(state))
	require.NoError(t, err)
	return session, first, second
}

func TestSkyscrapersDisabled(t *testing.T) {
	require.NoError(t, i18n.Init())
	player := newGameTestEnv(t, gameSetting(nil)).player(0, gameTestIpA)
	disabled := gameMessage(i18n.MsgGamePlayDisabled)
	assert.Equal(t, disabled, player.fails(http.MethodGet, skyscrapersPath, nil))
	assert.Equal(t, disabled, player.fails(http.MethodGet, skyscrapersPath+"/state", nil))
	assert.Equal(t, disabled, player.fails(http.MethodPost, skyscrapersPath+"/start", map[string]int{"level": 1}))
	assert.Equal(t, disabled, player.fails(http.MethodPost, skyscrapersPath+"/finish", nil))
}

func TestSkyscrapersPublicViewAndStrictFinishEnvelope(t *testing.T) {
	env := skyscrapersEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		reject := func(path, raw, message string) {
			t.Helper()
			req := httptest.NewRequest(http.MethodPost, skyscrapersPath+path, strings.NewReader(raw))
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
			require.Equal(t, gameMessage(message), envelope["message"])
		}
		for _, raw := range []string{
			`{"level":2,"le\u0076el":2}`, `{"Level":2}`, `{"level":2,"seed":11}`,
			`{"level":2} {}`, `{"level":null}`, `{"level":-0}`, `{"level":2.0}`,
		} {
			reject("/start", raw, i18n.MsgInvalidParams)
		}
		info := player.ok(http.MethodGet, skyscrapersPath, nil)
		assert.Len(t, info["levels"], 3)
		assert.EqualValues(t, 180, info["rule"].(map[string]any)["min_seconds_per_coin"])
		view := player.ok(http.MethodPost, skyscrapersPath+"/start", map[string]int{"level": 2})
		id := int(view["session_id"].(float64))
		session, err := model.GetUserGameSession(player.user.Id, gameSkyscrapers, id)
		require.NoError(t, err)
		_, solution, err := skyscrapers.Generate(2, uint32(session.Seed))
		require.NoError(t, err)
		var state map[string]any
		require.NoError(t, common.UnmarshalJsonStr(session.State, &state))
		assert.NotContains(t, state, "solution")
		assert.NotContains(t, state, "seed")
		expected := map[string]any{
			"session_id": float64(id), "started_at": float64(session.CreatedAt), "elapsed": float64(0),
		}
		for _, key := range []string{"level", "size", "top", "bottom", "left", "right", "givens"} {
			expected[key] = state[key]
		}
		require.Equal(t, expected, view)
		// Additional private state may never be copied to the public board.
		private := strings.TrimSuffix(session.State, "}") + `,"solution":[1],"seed":42,"GIVENS":[]}`
		require.NoError(t, env.db.Model(session).Update("state", private).Error)
		require.Equal(t, view, player.ok(http.MethodGet, skyscrapersPath+"/state", nil)["session"])
		time.Sleep(180 * time.Second)
		grid, err := common.Marshal(solution)
		require.NoError(t, err)
		prefix := `{"session_id":` + strconv.Itoa(id) + `,"level":2,"grid":`
		body := prefix + string(grid)
		for _, missing := range []string{
			prefix + "[]}", prefix + "null}", strings.Replace(body, `"level":2,`, "", 1) + "}",
			strings.Replace(body, `"session_id":`+strconv.Itoa(id)+",", "", 1) + "}",
		} {
			reject("/finish", missing, i18n.MsgGameReplayInvalid)
		}
		for _, extra := range []string{
			`"level":2`, `"gr\u0069d":` + string(grid), `"Grid":[]`, `"extra":1`, `"elapsed":999`,
			`"size":null`, `"size":6`, `"size":5,"size":5`,
		} {
			reject("/finish", body+","+extra+"}", i18n.MsgGameReplayInvalid)
		}
		for _, suffix := range []string{" garbage", "{}", " null", strings.Repeat(" ", gameRequestMaxBytes)} {
			reject("/finish", body+"}"+suffix, i18n.MsgGameReplayInvalid)
		}
		time.Sleep(time.Minute + time.Second) // Keep malformed requests below the per-user rate limit.
		for _, token := range []string{"null", "-0", "1e0", "1.0", `"1"`} {
			reject("/finish", prefix+strings.Replace(string(grid), "1", token, 1)+"}", i18n.MsgGameReplayInvalid)
		}
		assert.Zero(t, player.balance())
		valid := map[string]any{"session_id": id, "level": 2, "size": 5, "grid": solution}
		receipt := player.ok(http.MethodPost, skyscrapersPath+"/finish", valid)
		require.Len(t, receipt, 9)
		for _, key := range []string{"session_id", "score", "reward", "limited_by", "progress", "balance", "best_score", "rule", "free_daily_limit"} {
			assert.Contains(t, receipt, key)
		}
		assert.EqualValues(t, 1, receipt["reward"])
		require.NoError(t, env.db.Model(session).Update("detail", `{"solution":[1],"seed":42}`).Error)
		assert.Equal(t, receipt, player.ok(http.MethodPost, skyscrapersPath+"/finish", valid))
		reject("/finish", body+`,"solution":[]}`, i18n.MsgGameReplayInvalid)
	})
}

func TestSkyscrapersFinishAcceptsAlternateSolutionsAndPaysOnce(t *testing.T) {
	env := skyscrapersEnv(t)
	db, err := env.db.DB()
	require.NoError(t, err)
	db.SetMaxOpenConns(1)
	synctest.Test(t, func(t *testing.T) {
		for _, tc := range []struct {
			ip        string
			alternate bool
		}{{gameTestIpA, false}, {gameTestIpB, true}} {
			player := env.player(0, tc.ip)
			session, first, second := customSkyscrapersRound(t, player)
			time.Sleep(180 * time.Second)
			var responses [8]map[string]any
			var wg sync.WaitGroup
			start := make(chan struct{})
			for i := range responses {
				grid := first
				if tc.alternate && i%2 == 1 {
					grid = second
				}
				wg.Go(func() {
					<-start
					responses[i] = player.call(http.MethodPost, skyscrapersPath+"/finish", map[string]any{
						"session_id": session.Id, "level": 2, "grid": grid,
					})
				})
			}
			close(start)
			wg.Wait()
			require.Equal(t, true, responses[0]["success"])
			for _, response := range responses[1:] {
				require.Equal(t, responses[0], response)
			}
			result := responses[0]["data"].(map[string]any)
			assert.EqualValues(t, 1, result["reward"])
			assert.Equal(t, 1.0, player.balance())
			progress := result["progress"].(map[string]any)
			assert.EqualValues(t, 1, progress["plays_today"])
			assert.EqualValues(t, 1, progress["rewards_today"])
			assert.EqualValues(t, 180, progress["seconds_today"])
			assert.NotContains(t, result, "detail")
			assert.NotContains(t, result, "solution")
			assert.NotContains(t, result, "seed")
			var entries int64
			require.NoError(t, env.db.Model(&model.GameCoinLog{}).Where("user_id = ? AND type = ?", player.user.Id, model.GameCoinLogTypeGameReward).Count(&entries).Error)
			assert.EqualValues(t, 1, entries)
			bad := append([]int(nil), first...)
			bad[0] = 2
			assert.Equal(t, gameMessage(i18n.MsgGameReplayInvalid), player.fails(http.MethodPost, skyscrapersPath+"/finish", map[string]any{
				"session_id": session.Id, "level": 2, "grid": bad,
			}))
		}
	})
}

func TestSkyscrapersServerTimeBoundaries(t *testing.T) {
	env := skyscrapersEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		time.Sleep(900 * time.Millisecond)
		session, first, _ := customSkyscrapersRound(t, player)
		// An unrelated start with a reused row ID must not block this
		// persisted round after a database switch or process restart.
		other := *session
		other.UserId++
		rememberSkyscrapersStart(&other, time.Now().Add(time.Hour))
		defer forgetSkyscrapersStart(&other)
		body := map[string]any{"session_id": session.Id, "level": 2, "grid": first}
		time.Sleep(13*time.Second - time.Nanosecond)
		assert.Equal(t, gameMessage(i18n.MsgGameReplayInvalid), player.fails(http.MethodPost, skyscrapersPath+"/finish", body))
		time.Sleep(time.Nanosecond)
		result := player.ok(http.MethodPost, skyscrapersPath+"/finish", body)
		assert.Zero(t, result["reward"])
		assert.EqualValues(t, 13, result["progress"].(map[string]any)["seconds_today"])

		player = env.player(0, gameTestIpB)
		session, first, _ = customSkyscrapersRound(t, player)
		body["session_id"], body["grid"] = session.Id, first
		time.Sleep(180*time.Second - time.Nanosecond)
		limited := player.ok(http.MethodPost, skyscrapersPath+"/finish", body)
		assert.Zero(t, limited["reward"])
		assert.EqualValues(t, 179, limited["progress"].(map[string]any)["seconds_today"])
		assert.Equal(t, model.GameRewardLimitedByTime, limited["limited_by"])

		player = env.player(0, "192.0.2.10")
		session, first, _ = customSkyscrapersRound(t, player)
		body["session_id"], body["grid"] = session.Id, first
		time.Sleep(180 * time.Second)
		exact := player.ok(http.MethodPost, skyscrapersPath+"/finish", body)
		assert.EqualValues(t, 1, exact["reward"])
		assert.EqualValues(t, 180, exact["progress"].(map[string]any)["seconds_today"])
	})
}

func TestGameSkyscrapersStoredBoardAndOwnership(t *testing.T) {
	env := skyscrapersEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		other := env.player(0, gameTestIpB)
		session, first, second := customSkyscrapersRound(t, player)
		time.Sleep(180 * time.Second)
		body := map[string]any{"session_id": session.Id, "level": 2, "grid": second}
		assert.Nil(t, other.ok(http.MethodGet, skyscrapersPath+"/state", nil)["session"])
		assert.Equal(t, gameMessage(i18n.MsgGameSessionNotFound), other.fails(http.MethodPost, skyscrapersPath+"/finish", body))

		for _, corrupt := range []string{
			strings.Replace(session.State, `"givens":[0`, `"givens":[null`, 1),
			strings.Replace(session.State, `"top":[0`, `"top":[-0`, 1),
			strings.TrimSuffix(session.State, "}") + `,"le\u0066t":[5,0,0,0,0]}`,
		} {
			require.NoError(t, env.db.Model(&model.GameSession{}).Where("id = ?", session.Id).Update("state", corrupt).Error)
			assert.Equal(t, gameMessage(i18n.MsgGamePlayFailed), player.fails(http.MethodGet, skyscrapersPath+"/state", nil))
			assert.Equal(t, gameMessage(i18n.MsgGamePlayFailed), player.fails(http.MethodPost, skyscrapersPath+"/finish", body))
		}

		// Both Latin squares fit the skyline. Only one matches this given.
		var state skyscrapersState
		require.NoError(t, common.UnmarshalJsonStr(session.State, &state))
		state.Givens[5] = first[5]
		data, err := common.Marshal(state)
		require.NoError(t, err)
		require.NoError(t, env.db.Model(session).Update("state", string(data)).Error)
		assert.Equal(t, gameMessage(i18n.MsgGameReplayInvalid), player.fails(http.MethodPost, skyscrapersPath+"/finish", body))
		body["grid"] = first
		assert.EqualValues(t, 1, player.ok(http.MethodPost, skyscrapersPath+"/finish", body)["reward"])
	})
}

func TestGameSkyscrapersExpiryAndLocalClock(t *testing.T) {
	env := skyscrapersEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		time.Sleep(750 * time.Millisecond)
		start := player.ok(http.MethodPost, skyscrapersPath+"/start", map[string]int{"level": 3})
		session, err := model.GetUserGameSession(player.user.Id, gameSkyscrapers, int(start["session_id"].(float64)))
		require.NoError(t, err)
		_, grid, err := skyscrapers.Generate(3, uint32(session.Seed))
		require.NoError(t, err)
		body := map[string]any{"session_id": session.Id, "level": 3, "grid": grid}
		// Simulate a wall clock jump: neither persisted timestamp by itself
		// can credit time the local process has not observed.
		var state skyscrapersState
		require.NoError(t, common.UnmarshalJsonStr(session.State, &state))
		state.StartedAtNS -= int64(180 * time.Second)
		backdated, err := common.Marshal(state)
		require.NoError(t, err)
		require.NoError(t, env.db.Model(session).Updates(map[string]any{
			"state": string(backdated), "created_at": session.CreatedAt - 180,
		}).Error)
		time.Sleep(16*time.Second - time.Nanosecond)
		assert.Equal(t, gameMessage(i18n.MsgGameReplayInvalid), player.fails(http.MethodPost, skyscrapersPath+"/finish", body))
		time.Sleep(time.Nanosecond)
		result := player.ok(http.MethodPost, skyscrapersPath+"/finish", body)
		assert.EqualValues(t, 16, result["progress"].(map[string]any)["seconds_today"])
		assert.Zero(t, result["reward"])

		exact, grid, _ := customSkyscrapersRound(t, player)
		body["session_id"], body["level"], body["grid"] = exact.Id, 2, grid
		time.Sleep(skillSessionTTL * time.Second)
		assert.NotNil(t, player.ok(http.MethodGet, skyscrapersPath+"/state", nil)["session"])
		result = player.ok(http.MethodPost, skyscrapersPath+"/finish", body)
		assert.EqualValues(t, 16+25*15, result["progress"].(map[string]any)["seconds_today"])
		old, grid, _ := customSkyscrapersRound(t, player)
		body["session_id"], body["grid"] = old.Id, grid
		// The coarse timestamp alone can expire a round even if the
		// nanosecond timestamp has not yet reached the TTL.
		require.NoError(t, env.db.Model(&model.GameSession{}).Where("id = ?", old.Id).
			Update("created_at", old.CreatedAt-skillSessionTTL-1).Error)
		assert.Nil(t, player.ok(http.MethodGet, skyscrapersPath+"/state", nil)["session"])
		assert.Equal(t, gameMessage(i18n.MsgGameSessionExpired), player.fails(http.MethodPost, skyscrapersPath+"/finish", body))
		require.NoError(t, env.db.Model(old).Update("created_at", old.CreatedAt).Error)
		time.Sleep(skillSessionTTL*time.Second + time.Nanosecond)
		assert.Nil(t, player.ok(http.MethodGet, skyscrapersPath+"/state", nil)["session"])
		assert.Equal(t, gameMessage(i18n.MsgGameSessionExpired), player.fails(http.MethodPost, skyscrapersPath+"/finish", body))
	})
}

func TestGameSkyscrapersSupersededRoundCannotResume(t *testing.T) {
	env := skyscrapersEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		old, grid, _ := customSkyscrapersRound(t, player)
		// Model the two rows left by concurrent starts on different nodes.
		newest := *old
		newest.Id = 0
		require.NoError(t, env.db.Create(&newest).Error)
		time.Sleep(180 * time.Second)
		view := player.ok(http.MethodGet, skyscrapersPath+"/state", nil)["session"].(map[string]any)
		assert.EqualValues(t, newest.Id, view["session_id"])
		body := map[string]any{"session_id": old.Id, "level": 2, "grid": grid}
		assert.Equal(t, gameMessage(i18n.MsgGameSessionNotFound), player.fails(http.MethodPost, skyscrapersPath+"/finish", body))
		body["session_id"] = newest.Id
		assert.EqualValues(t, 1, player.ok(http.MethodPost, skyscrapersPath+"/finish", body)["reward"])
		assert.Nil(t, player.ok(http.MethodGet, skyscrapersPath+"/state", nil)["session"])
		body["session_id"] = old.Id
		assert.Equal(t, gameMessage(i18n.MsgGameSessionNotFound), player.fails(http.MethodPost, skyscrapersPath+"/finish", body))
		assert.Equal(t, 1.0, player.balance())
	})
}

func TestGameSkyscrapersGeneratedRoundAfterRestart(t *testing.T) {
	env := skyscrapersEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		time.Sleep(950 * time.Millisecond)
		for _, tc := range []struct{ level, threshold int }{{1, 7}, {2, 11}, {3, 16}} {
			start := player.ok(http.MethodPost, skyscrapersPath+"/start", map[string]int{"level": tc.level})
			id := int(start["session_id"].(float64))
			session, err := model.GetUserGameSession(player.user.Id, gameSkyscrapers, id)
			require.NoError(t, err)
			_, grid, err := skyscrapers.Generate(tc.level, uint32(session.Seed))
			require.NoError(t, err)
			forgetSkyscrapersStart(session)
			body := map[string]any{"session_id": id, "level": tc.level, "grid": grid}
			time.Sleep(time.Duration(tc.threshold)*time.Second - time.Nanosecond)
			resumed := player.ok(http.MethodGet, skyscrapersPath+"/state", nil)["session"].(map[string]any)
			assert.EqualValues(t, tc.threshold-1, resumed["elapsed"])
			assert.Equal(t, gameMessage(i18n.MsgGameReplayInvalid), player.fails(http.MethodPost, skyscrapersPath+"/finish", body))
			time.Sleep(time.Nanosecond)
			receipt := player.ok(http.MethodPost, skyscrapersPath+"/finish", body)
			assert.EqualValues(t, tc.level, receipt["score"])
			assert.Zero(t, receipt["reward"])
		}
	})
}
