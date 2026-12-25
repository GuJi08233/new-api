package controller

import (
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
	"github.com/QuantumNous/new-api/pkg/magnets"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const magnetsPath = "/api/game/magnets"
const magnetsFinish = magnetsPath + "/finish"
const magnetsSubmit = magnetsPath + "/submit"

func magnetsEnv(t *testing.T) *gameTestEnv {
	t.Helper()
	require.NoError(t, i18n.Init())
	return newGameTestEnv(t, gameSetting(func(s *operation_setting.GameSetting) {
		s.Magnets.Enabled = true
	}))
}

func magnetsAnswer(t *testing.T, player *gamePlayer, level int) map[string]any {
	t.Helper()
	view := player.ok(http.MethodPost, magnetsPath+"/start", map[string]int{"level": level})
	id := int(view["session_id"].(float64))
	session, err := model.GetUserGameSession(player.user.Id, gameMagnets, id)
	require.NoError(t, err)
	_, grid, err := magnets.Generate(level, uint32(session.Seed))
	require.NoError(t, err)
	return map[string]any{"session_id": id, "grid": grid}
}

func TestGameMagnetsDisabled(t *testing.T) {
	require.NoError(t, i18n.Init())
	player := newGameTestEnv(t, gameSetting(nil)).player(0, gameTestIpA)
	player.fails(http.MethodGet, magnetsPath, nil)
	player.fails(http.MethodGet, magnetsPath+"/state", nil)
	player.fails(http.MethodPost, magnetsSubmit, nil)
	player.fails(http.MethodPost, magnetsPath+"/start", map[string]int{"level": 1})
	assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGamePlayDisabled), player.fails(http.MethodPost, magnetsFinish, nil))
}

func TestMagnetsPublicCluesOnly(t *testing.T) {
	p := magnetsEnv(t).player(0, gameTestIpA)
	info := p.ok(http.MethodGet, magnetsPath, nil)
	assert.Equal(t, "skill", info["kind"])
	assert.Len(t, info["levels"], 3)
	assert.EqualValues(t, 180, info["rule"].(map[string]any)["min_seconds_per_coin"])
	assert.Nil(t, p.ok(http.MethodGet, magnetsPath+"/state", nil)["session"])
	for d := 1; d <= 3; d++ {
		start := p.send(http.MethodPost, magnetsPath+"/start", map[string]int{"level": d})
		session, err := model.GetPlayingGameSession(p.user.Id, gameMagnets)
		require.NoError(t, err)
		require.NotNil(t, session)
		board, grid, err := magnets.Generate(d, uint32(session.Seed))
		require.NoError(t, err)
		visible := map[string]any{
			"session_id": session.Id, "level": d, "rows": board.Rows, "cols": board.Cols,
			"dominoes": board.Dominoes, "row_pos": board.RowPos, "row_neg": board.RowNeg,
			"col_pos": board.ColPos, "col_neg": board.ColNeg,
		}
		// Future private fields must not turn into response fields on resume.
		var stored map[string]json.RawMessage
		require.NoError(t, common.UnmarshalJsonStr(session.State, &stored))
		assert.NotContains(t, stored, "solution")
		assert.NotContains(t, stored, "seed")
		stored["solution"], err = common.Marshal(grid)
		require.NoError(t, err)
		stored["seed"], err = common.Marshal(session.Seed)
		require.NoError(t, err)
		private, err := common.Marshal(stored)
		require.NoError(t, err)
		require.NoError(t, model.DB.Model(session).Update("state", string(private)).Error)
		state := p.send(http.MethodGet, magnetsPath+"/state", nil)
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
func rejectMagnetsJSON(t *testing.T, p *gamePlayer, path, raw, message string) {
	t.Helper()
	req := httptest.NewRequest(http.MethodPost, magnetsPath+path, strings.NewReader(raw))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("New-Api-User", strconv.Itoa(p.user.Id))
	req.Header.Set("X-Forwarded-For", p.ip)
	for _, cookie := range p.cookies {
		req.AddCookie(cookie)
	}
	rec := httptest.NewRecorder()
	p.env.router.ServeHTTP(rec, req)
	require.Equal(t, http.StatusOK, rec.Code)
	var result map[string]any
	require.NoError(t, common.Unmarshal(rec.Body.Bytes(), &result))
	require.Equal(t, false, result["success"], raw)
	assert.Equal(t, message, result["message"], raw)
	assert.Nil(t, result["data"])
}

func TestMagnetsStrictRequests(t *testing.T) {
	env := magnetsEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		for _, raw := range []string{
			"null", "{}", `{"level":null}`, `{"level":-0}`, `{"level":0}`, `{"level":4}`, `{"level":1.5}`,
			`{"level":"2"}`, `{"Level":2}`, `{"level":1,"level":2}`,
			`{"level":2,"seed":42}`, `{"level":2}{}`, `{"level":2}` + strings.Repeat(" ", gameRequestMaxBytes),
		} {
			rejectMagnetsJSON(t, p, "/start", raw, i18n.Translate(i18n.DefaultLang, i18n.MsgInvalidParams))
		}
		body := magnetsAnswer(t, p, 2)
		time.Sleep(180 * time.Second)
		grid := body["grid"].([][]int)
		data, err := common.Marshal(grid)
		require.NoError(t, err)
		prefix := fmt.Sprintf(`{"session_id":%d,`, body["session_id"])
		wire := prefix + `"grid":` + string(data) + "}"
		invalid := i18n.Translate(i18n.DefaultLang, i18n.MsgGameReplayInvalid)
		for _, raw := range []string{
			wire + "{}", wire + "x", wire + strings.Repeat(" ", gameRequestMaxBytes), wire[:len(wire)-2],
			prefix + `"grid":null}`, prefix + `"grid":[null]}`, prefix + `"grid":[]}`,
			strings.Replace(wire, `"grid":`, `"gri\u0064":[],"grid":`, 1),
			strings.Replace(wire, `"grid":`, `"grid":[],"Grid":`, 1),
			wire[:len(wire)-1] + `,"grid":` + string(data) + "}",
			strings.Replace(wire, `"session_id":`, `"session_id":1,"session_id":`, 1),
			strings.Replace(wire, `"grid":`, `"level":2,"level":2,"grid":`, 1),
			strings.Replace(wire, `"grid":`, `"lev\u0065l":2,"level":2,"grid":`, 1),
			strings.Replace(wire, `"grid":`, `"level":1,"grid":`, 1),
			strings.Replace(wire, `"grid":`, `"size":5,"grid":`, 1),
			strings.Replace(wire, `"grid":`, `"dominoes":[],"grid":`, 1),
			strings.Replace(wire, `"grid":`, `"elapsed":999,"grid":`, 1),
		} {
			rejectMagnetsJSON(t, p, "/finish", raw, invalid)
		}
		time.Sleep(61 * time.Second)
		for _, extra := range []string{
			`"level":null`, `"size":null`, `"size":6.0`, `"level":2e0`,
			`"session_\u0069d":1`, `"Grid":null`, `"solution":[]`, `"seed":0`,
		} {
			rejectMagnetsJSON(t, p, "/submit", wire[:len(wire)-1]+","+extra+"}", invalid)
		}
		for _, id := range []string{"null", "0", "-1", "1.5", "18446744073709551616"} {
			rejectMagnetsJSON(t, p, "/submit", `{"session_id":`+id+`,"grid":`+string(data)+"}", invalid)
		}
		time.Sleep(61 * time.Second)
		for _, cell := range []string{"null", "false", "2", "-2", "-0", "0.0", "0e0", "0.5", `"0"`, "{}", "[0]"} {
			// Replacing a zero with null must not decode back to a winning zero.
			raw := prefix + `"grid":` + strings.Replace(string(data), "0", cell, 1) + "}"
			rejectMagnetsJSON(t, p, "/finish", raw, invalid)
		}
		// /submit and /finish share the same per-minute request budget.
		time.Sleep(61 * time.Second)
		for _, bad := range []any{nil, grid[:5], append(grid, grid[0]), grid[0],
			[][]int{grid[0], grid[1], nil, grid[3], grid[4], grid[5]},
			[][]int{grid[0][:5], grid[1], grid[2], grid[3], grid[4], grid[5]},
			[][]int{append(grid[0], 0), grid[1], grid[2], grid[3], grid[4], grid[5]},
		} {
			assert.Equal(t, invalid, p.fails(http.MethodPost, magnetsFinish, map[string]any{"session_id": body["session_id"], "grid": bad}))
		}
		if grid[0][0] == 0 {
			grid[0][0] = 1
		} else {
			grid[0][0] = 0
		}
		assert.Equal(t, invalid, p.fails(http.MethodPost, magnetsSubmit, body))
		require.NoError(t, common.Unmarshal(data, &grid))
		body["grid"] = grid
		assert.Zero(t, p.balance())
		assert.NotNil(t, p.ok(http.MethodGet, magnetsPath+"/state", nil)["session"])
		assert.EqualValues(t, 1, p.ok(http.MethodPost, magnetsFinish, body)["reward"])
		assert.Nil(t, p.ok(http.MethodGet, magnetsPath+"/state", nil)["session"])
		rejectMagnetsJSON(t, p, "/finish", prefix+`"grid":`+strings.Replace(string(data), "0", "null", 1)+"}", invalid)
	})
}

func TestMagnetsServerClock(t *testing.T) {
	env := magnetsEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		time.Sleep(900 * time.Millisecond)
		for i, minTime := range []time.Duration{6 * time.Second, 9 * time.Second, 12 * time.Second} {
			body := magnetsAnswer(t, p, i+1)
			time.Sleep(minTime - time.Nanosecond)
			assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameReplayInvalid), p.fails(http.MethodPost, magnetsFinish, body))
			time.Sleep(time.Nanosecond)
			got := p.ok(http.MethodPost, magnetsFinish, body)
			assert.EqualValues(t, i+1, got["score"])
			assert.Zero(t, got["reward"])
		}
		other := env.player(0, gameTestIpB)
		body := magnetsAnswer(t, other, 2)
		time.Sleep(180*time.Second - time.Nanosecond)
		got := other.ok(http.MethodPost, magnetsFinish, body)
		assert.Zero(t, got["reward"])
		assert.EqualValues(t, 179, got["progress"].(map[string]any)["seconds_today"])
		assert.Equal(t, model.GameRewardLimitedByTime, got["limited_by"])
		time.Sleep(time.Second)
		assert.Equal(t, got, other.ok(http.MethodPost, magnetsFinish, body))
		assert.Zero(t, other.balance())
	})
}

func TestMagnetsSubmitReceiptIsPublicEvenAfterExpiry(t *testing.T) {
	env := magnetsEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		time.Sleep(987 * time.Millisecond)
		body := magnetsAnswer(t, p, 2)
		time.Sleep(180 * time.Second)
		first := p.send(http.MethodPost, magnetsSubmit, body)
		assert.Equal(t, "no-store", first.Header().Get("Cache-Control"))
		var response struct {
			Success bool           `json:"success"`
			Data    map[string]any `json:"data"`
		}
		require.NoError(t, common.Unmarshal(first.Body.Bytes(), &response))
		require.True(t, response.Success)
		data := response.Data
		assert.Len(t, data, 9)
		assert.EqualValues(t, body["session_id"], data["session_id"])
		assert.EqualValues(t, 2, data["score"])
		assert.EqualValues(t, 2, data["best_score"])
		assert.EqualValues(t, 1, data["reward"])
		assert.EqualValues(t, 1, data["balance"])
		assert.Equal(t, "", data["limited_by"])
		assert.Contains(t, data, "free_daily_limit")
		assert.NotContains(t, data, "detail")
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
			Update("detail", `{"seed":99,"solution":[1],"dominoes":[2],"started_at_ns":42}`).Error)
		time.Sleep(skillSessionTTL * time.Second)
		assert.Equal(t, data, p.ok(http.MethodPost, magnetsFinish, body))
		grid := body["grid"].([][]int)
		if grid[0][0] == 0 {
			grid[0][0] = 1
		} else {
			grid[0][0] = 0
		}
		assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameReplayInvalid), p.fails(http.MethodPost, magnetsSubmit, body))
		assert.Equal(t, 1.0, p.balance())
	})
}

func TestMagnetsUnstartedSupersededAndExpired(t *testing.T) {
	env := magnetsEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p, other := env.player(0, gameTestIpA), env.player(0, gameTestIpB)
		missing := i18n.Translate(i18n.DefaultLang, i18n.MsgGameSessionNotFound)
		_, grid, err := magnets.Generate(1, 42)
		require.NoError(t, err)
		assert.Equal(t, missing, p.fails(http.MethodPost, magnetsFinish, map[string]any{"session_id": 1, "grid": grid}))
		old := magnetsAnswer(t, p, 1)
		current := magnetsAnswer(t, p, 2)
		atLimit := magnetsAnswer(t, other, 1)
		time.Sleep(skillSessionTTL * time.Second)
		assert.Equal(t, missing, p.fails(http.MethodPost, magnetsFinish, old))
		assert.Equal(t, missing, other.fails(http.MethodPost, magnetsFinish, current))
		got := other.ok(http.MethodPost, magnetsFinish, atLimit)
		assert.EqualValues(t, 360, got["progress"].(map[string]any)["seconds_today"])
		assert.NotNil(t, p.ok(http.MethodGet, magnetsPath+"/state", nil)["session"])
		time.Sleep(time.Nanosecond)
		assert.Nil(t, p.ok(http.MethodGet, magnetsPath+"/state", nil)["session"])
		assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameSessionExpired), p.fails(http.MethodPost, magnetsFinish, current))
		assert.Zero(t, p.balance())
	})
}

func TestMagnetsConcurrentFinishCreditsOnlyOnce(t *testing.T) {
	env := magnetsEnv(t)
	// SQLite serializes writes. Queue the transactions on one connection
	// while racing authenticated requests through the real router.
	db, err := env.db.DB()
	require.NoError(t, err)
	db.SetMaxOpenConns(1)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		body := magnetsAnswer(t, player, 3)
		time.Sleep(180 * time.Second)

		var responses [8]map[string]any
		var wg sync.WaitGroup
		start := make(chan struct{})
		for i := range responses {
			wg.Go(func() {
				<-start
				responses[i] = player.call(http.MethodPost, magnetsFinish, body)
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
		progress := result["progress"].(map[string]any)
		assert.EqualValues(t, 1, progress["plays_today"])
		assert.EqualValues(t, 1, progress["rewards_today"])
		assert.EqualValues(t, 180, progress["seconds_today"])
		assert.Equal(t, 1.0, player.balance())
		next := magnetsAnswer(t, player, 2)
		time.Sleep(180 * time.Second)
		second := player.ok(http.MethodPost, magnetsFinish, next)
		assert.Zero(t, second["reward"])
		assert.EqualValues(t, 2, second["progress"].(map[string]any)["plays_today"])
		assert.Equal(t, 1.0, player.balance())
		// A subsequent start cannot invalidate an earlier receipt.
		replayed := player.ok(http.MethodPost, magnetsSubmit, body)
		assert.EqualValues(t, 1, replayed["reward"])
		assert.EqualValues(t, 2, replayed["progress"].(map[string]any)["plays_today"])
		var entries int64
		require.NoError(t, env.db.Model(&model.GameCoinLog{}).Where("user_id = ? AND type = ?", player.user.Id, model.GameCoinLogTypeGameReward).Count(&entries).Error)
		assert.EqualValues(t, 1, entries)
	})
}

func TestMagnetsConcurrentAlternativeSolutionsAndWrongBoards(t *testing.T) {
	env := magnetsEnv(t)
	db, err := env.db.DB()
	require.NoError(t, err)
	db.SetMaxOpenConns(1)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		// Both checkerboard phases satisfy every clue. Swapping adjacent
		// rows preserves all counts but violates vertical repulsion.
		board := magnets.Puzzle{
			Level: 2, Rows: 6, Cols: 6,
			RowPos: []int{3, 3, 3, 3, 3, 3}, RowNeg: []int{3, 3, 3, 3, 3, 3},
			ColPos: []int{3, 3, 3, 3, 3, 3}, ColNeg: []int{3, 3, 3, 3, 3, 3},
		}
		for i := 0; i < 36; i += 2 {
			board.Dominoes = append(board.Dominoes, []int{i, i + 1})
		}
		a, b := []int{1, -1, 1, -1, 1, -1}, []int{-1, 1, -1, 1, -1, 1}
		grid, alternate, wrong := [][]int{a, b, a, b, a, b}, [][]int{b, a, b, a, b, a}, [][]int{a, a, b, b, a, b}
		require.True(t, magnets.Verify(board, grid))
		require.True(t, magnets.Verify(board, alternate))
		require.False(t, magnets.Verify(board, wrong))
		// Simulate an older session or a different server process.
		state, err := common.Marshal(magnetsState{Puzzle: board, StartedAtNS: time.Now().UnixNano()})
		require.NoError(t, err)
		session, err := model.CreateGameSession(player.user.Id, gameMagnets, 467, string(state))
		require.NoError(t, err)
		time.Sleep(180 * time.Second)
		var receipt map[string]any
		var accepted string
		for range 2 {
			var responses [8]map[string]any
			var wg sync.WaitGroup
			start := make(chan struct{})
			for i := range responses {
				wg.Go(func() {
					<-start
					path := []string{magnetsSubmit, magnetsFinish}[i%2]
					answer := [][][]int{grid, alternate, wrong, wrong}[i%4]
					responses[i] = player.call(http.MethodPost, path, map[string]any{"session_id": session.Id, "grid": answer})
				})
			}
			close(start)
			wg.Wait()
			for i, response := range responses {
				answer := [][][]int{grid, alternate, wrong, wrong}[i%4]
				encoded, marshalErr := common.Marshal(answer)
				require.NoError(t, marshalErr)
				if response["success"] == true {
					if accepted == "" {
						accepted = string(encoded)
					}
					require.Equal(t, accepted, string(encoded))
					if receipt == nil {
						receipt = response["data"].(map[string]any)
						assert.EqualValues(t, 1, receipt["reward"])
						assert.EqualValues(t, 1, receipt["progress"].(map[string]any)["plays_today"])
					}
					assert.Equal(t, receipt, response["data"])
					continue
				}
				assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameReplayInvalid), response["message"])
				assert.Nil(t, response["data"])
			}
			assert.Equal(t, 1.0, player.balance())
		}
	})
}

func TestMagnetsOlderConcurrentStartCannotResumeAfterNewerFinish(t *testing.T) {
	env := magnetsEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		old := magnetsAnswer(t, p, 2)
		// Two concurrent inserts can both survive the delete of the previous
		// playing session. Reproduce the committed rows without timing the DB.
		newer, err := model.GetPlayingGameSession(p.user.Id, gameMagnets)
		require.NoError(t, err)
		require.NotNil(t, newer)
		newer.Id = 0
		require.NoError(t, env.db.Create(newer).Error)
		require.Greater(t, newer.Id, old["session_id"].(int))
		active := p.ok(http.MethodGet, magnetsPath+"/state", nil)["session"].(map[string]any)
		assert.EqualValues(t, newer.Id, active["session_id"])
		assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameSessionNotFound), p.fails(http.MethodPost, magnetsSubmit, old))
		time.Sleep(179 * time.Second)
		receipt := p.ok(http.MethodPost, magnetsSubmit, map[string]any{"session_id": newer.Id, "grid": old["grid"]})
		assert.EqualValues(t, 179, receipt["progress"].(map[string]any)["seconds_today"])
		assert.Zero(t, receipt["reward"])
		time.Sleep(time.Second)
		assert.Nil(t, p.ok(http.MethodGet, magnetsPath+"/state", nil)["session"])
		assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameSessionNotFound), p.fails(http.MethodPost, magnetsSubmit, old))
		assert.Zero(t, p.balance())
	})
}

func TestMagnetsClockSourceAndPrecision(t *testing.T) {
	for _, crossProcess := range []bool{false, true} {
		t.Run(fmt.Sprintf("cross-process=%t", crossProcess), func(t *testing.T) {
			env := magnetsEnv(t)
			synctest.Test(t, func(t *testing.T) {
				time.Sleep(938 * time.Millisecond)
				for _, tc := range []struct {
					delay           time.Duration
					seconds, reward int
					ip              string
				}{
					{9 * time.Second, 9, 0, gameTestIpA},
					{180*time.Second - time.Nanosecond, 179, 0, gameTestIpA},
					// The 179-second claim reserves the first IP's daily reward.
					{180 * time.Second, 180, 1, gameTestIpB},
				} {
					p := env.player(0, tc.ip)
					body := magnetsAnswer(t, p, 2)
					sess, err := model.GetUserGameSession(p.user.Id, gameMagnets, body["session_id"].(int))
					require.NoError(t, err)
					var state magnetsState
					require.NoError(t, common.UnmarshalJsonStr(sess.State, &state))
					if crossProcess {
						state.ClockOriginNS = 0
						state.ClockOffset = 0
					} else {
						// A wall-clock jump must not affect monotonic elapsed time.
						state.StartedAtNS += int64(time.Minute)
					}
					raw, err := common.Marshal(state)
					require.NoError(t, err)
					require.NoError(t, env.db.Model(sess).Update("state", string(raw)).Error)
					if tc.delay == 9*time.Second {
						time.Sleep(tc.delay - time.Nanosecond)
						assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameReplayInvalid), p.fails(http.MethodPost, magnetsFinish, body))
						time.Sleep(time.Nanosecond)
					} else {
						time.Sleep(tc.delay)
					}
					got := p.ok(http.MethodPost, magnetsFinish, body)
					assert.EqualValues(t, tc.seconds, got["progress"].(map[string]any)["seconds_today"])
					assert.EqualValues(t, tc.reward, got["reward"])
				}
			})
		})
	}
}
