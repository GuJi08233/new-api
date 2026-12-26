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
	"github.com/QuantumNous/new-api/pkg/kakurasu"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

const kakurasuPath = "/api/game/kakurasu"
const kakurasuFinish = kakurasuPath + "/finish"
const kakurasuSubmit = kakurasuPath + "/submit"

func kakurasuEnv(t *testing.T) *gameTestEnv {
	t.Helper()
	require.NoError(t, i18n.Init())
	return newGameTestEnv(t, gameSetting(func(s *operation_setting.GameSetting) {
		s.Kakurasu.Enabled = true
	}))
}

func kakurasuAnswer(t *testing.T, player *gamePlayer, level int) map[string]any {
	t.Helper()
	view := player.ok(http.MethodPost, kakurasuPath+"/start", map[string]int{"level": level})
	id := int(view["session_id"].(float64))
	session, err := model.GetUserGameSession(player.user.Id, gameKakurasu, id)
	require.NoError(t, err)
	_, grid, err := kakurasu.Generate(level, uint32(session.Seed))
	require.NoError(t, err)
	return map[string]any{"session_id": id, "grid": grid}
}

func TestGameKakurasuDisabled(t *testing.T) {
	require.NoError(t, i18n.Init())
	player := newGameTestEnv(t, gameSetting(nil)).player(0, gameTestIpA)
	player.fails(http.MethodGet, kakurasuPath, nil)
	player.fails(http.MethodGet, kakurasuPath+"/state", nil)
	player.fails(http.MethodPost, kakurasuSubmit, nil)
	player.fails(http.MethodPost, kakurasuPath+"/start", map[string]int{"level": 1})
	assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGamePlayDisabled), player.fails(http.MethodPost, kakurasuFinish, nil))
}

func TestKakurasuPublicCluesOnly(t *testing.T) {
	env := kakurasuEnv(t)
	for _, path := range []string{kakurasuPath + "/start", kakurasuPath + "/state", kakurasuSubmit, kakurasuFinish} {
		method := http.MethodPost
		if path == kakurasuPath+"/state" {
			method = http.MethodGet
		}
		rec := httptest.NewRecorder()
		env.router.ServeHTTP(rec, httptest.NewRequest(method, path, nil))
		require.Equal(t, http.StatusUnauthorized, rec.Code, path)
	}
	p := env.player(0, gameTestIpA)
	info := p.ok(http.MethodGet, kakurasuPath, nil)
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
	assert.Nil(t, p.ok(http.MethodGet, kakurasuPath+"/state", nil)["session"])
	for d := 1; d <= 3; d++ {
		start := p.send(http.MethodPost, kakurasuPath+"/start", map[string]int{"level": d})
		session, err := model.GetPlayingGameSession(p.user.Id, gameKakurasu)
		require.NoError(t, err)
		require.NotNil(t, session)
		board, grid, err := kakurasu.Generate(d, uint32(session.Seed))
		require.NoError(t, err)
		visible := map[string]any{
			"session_id": session.Id, "level": d, "size": board.Size,
			"rowTargets": board.RowTargets, "colTargets": board.ColTargets,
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
		state := p.send(http.MethodGet, kakurasuPath+"/state", nil)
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
func rejectKakurasuJSON(t *testing.T, p *gamePlayer, path, raw, message string) {
	t.Helper()
	req := httptest.NewRequest(http.MethodPost, kakurasuPath+path, strings.NewReader(raw))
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

func TestKakurasuDecodeRejectsDuplicatePersistedKeys(t *testing.T) {
	targets := func() map[string]any {
		var level, size, startedAt int
		var rows, cols []int
		return map[string]any{
			"level": &level, "size": &size, "started_at_ns": &startedAt,
			"rowTargets": &rows, "colTargets": &cols,
		}
	}
	valid := `{"level":1,"size":5,"started_at_ns":1,"rowTargets":[1,1,1,1,1],"colTargets":[1,1,1,1,1],"private":{"v":1}}`
	require.True(t, decodeKakurasu(valid, targets(), true))
	assert.False(t, decodeKakurasu(strings.Replace(valid, `"private":{"v":1}`, `"private":{"v":1},"private":{"v":2}`, 1), targets(), true))
	assert.False(t, decodeKakurasu(strings.Replace(valid, `"private":{"v":1}`, `"private":{"v":1},"pr\u0069vate":{"v":2}`, 1), targets(), true))
}

func TestKakurasuStrictRequests(t *testing.T) {
	env := kakurasuEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		for _, raw := range []string{
			"null", "{}", `{"level":null}`, `{"level":0}`, `{"level":4}`, `{"level":1.5}`, `{"level":1e0}`, `{"level":-0}`,
			`{"level":"2"}`, `{"Level":2}`, `{"level":1,"level":2}`, `{"le\u0076el":1,"level":2}`,
			`{"level":2,"seed":42}`, `{"level":2}{}`, `{"level":2}` + strings.Repeat(" ", gameRequestMaxBytes),
		} {
			rejectKakurasuJSON(t, p, "/start", raw, i18n.Translate(i18n.DefaultLang, i18n.MsgInvalidParams))
		}
		body := kakurasuAnswer(t, p, 3)
		time.Sleep(180 * time.Second)
		grid := body["grid"].([][]int)
		data, err := common.Marshal(grid)
		require.NoError(t, err)
		prefix := fmt.Sprintf(`{"session_id":%d,`, body["session_id"])
		wire := prefix + `"grid":` + string(data) + "}"
		invalid := i18n.Translate(i18n.DefaultLang, i18n.MsgGameReplayInvalid)
		for _, raw := range []string{
			wire + "{}", wire + "x", wire + "\x00", wire + strings.Repeat(" ", gameRequestMaxBytes), wire[:len(wire)-2],
			prefix + `"grid":[` + strings.Repeat("[],", 3000) + `[]]}`,
			prefix + `"grid":[[` + strings.Repeat("0,", 4000) + `0]]}`,
			prefix + `"grid":null}`, prefix + `"grid":[null]}`, prefix + `"grid":[]}`,
			strings.Replace(wire, `"grid":`, `"gr\u0069d":[],"grid":`, 1),
			strings.Replace(wire, `"grid":`, `"Grid":`, 1),
			strings.Replace(wire, `"grid":`, `"grid":[],"grid":`, 1),
			strings.Replace(wire, `"session_id":`, `"session_id":1,"session_id":`, 1),
		} {
			rejectKakurasuJSON(t, p, "/finish", raw, invalid)
		}
		// Both submission aliases share the same 20 requests/minute window.
		time.Sleep(61 * time.Second)
		for _, extra := range []string{
			`"level":3`, `"size":7`, `"rowTargets":[]`, `"colTargets":[]`, `"won":true`, `"elapsed":999`,
			`"session_\u0069d":1`, `"marks":[]`, `"solution":[]`, `"seed":0`, `"detail":{}`,
		} {
			rejectKakurasuJSON(t, p, "/submit", wire[:len(wire)-1]+","+extra+"}", invalid)
		}
		time.Sleep(61 * time.Second)
		for _, id := range []string{"null", "0", "-0", "-1", "1.5", "1e0", "18446744073709551616"} {
			rejectKakurasuJSON(t, p, "/submit", `{"session_id":`+id+`,"grid":`+string(data)+"}", invalid)
		}
		for _, cell := range []string{"null", "false", "-1", "-0", "0.0", "0e0", "0.5", `"0"`, "{}", "[0]", "0,0"} {
			rejectKakurasuJSON(t, p, "/finish", prefix+`"grid":`+strings.Replace(string(data), "0", cell, 1)+"}", invalid)
		}
		time.Sleep(61 * time.Second)
		for _, bad := range []any{
			grid[:6], append(grid, grid[0]), grid[0],
			append([][]int{nil}, grid[1:]...), append([][]int{grid[0][:6]}, grid[1:]...),
			append([][]int{append(grid[0], 0)}, grid[1:]...),
			append([][]int{{2, 0, 0, 0, 0, 0, 0}}, grid[1:]...),
		} {
			assert.Equal(t, invalid, p.fails(http.MethodPost, kakurasuSubmit, map[string]any{"session_id": body["session_id"], "grid": bad}))
		}
		assert.Zero(t, p.balance())
		assert.NotNil(t, p.ok(http.MethodGet, kakurasuPath+"/state", nil)["session"])
		receipt := p.ok(http.MethodPost, kakurasuSubmit, body)
		assert.EqualValues(t, 1, receipt["reward"])
		assert.Equal(t, receipt, p.ok(http.MethodPost, kakurasuFinish, body))
		assert.Nil(t, p.ok(http.MethodGet, kakurasuPath+"/state", nil)["session"])
		rejectKakurasuJSON(t, p, "/finish", prefix+`"grid":`+strings.Replace(string(data), "0", "null", 1)+"}", invalid)
	})
}

func TestKakurasuServerClock(t *testing.T) {
	env := kakurasuEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		time.Sleep(900 * time.Millisecond)
		for i := range 3 {
			body := kakurasuAnswer(t, p, i+1)
			view := p.ok(http.MethodGet, kakurasuPath+"/state", nil)["session"].(map[string]any)
			n := int(view["size"].(float64))
			minTime := time.Duration(n*n) * 250 * time.Millisecond
			time.Sleep(minTime - time.Nanosecond)
			assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameReplayInvalid), p.fails(http.MethodPost, kakurasuFinish, body))
			time.Sleep(time.Nanosecond)
			got := p.ok(http.MethodPost, kakurasuFinish, body)
			assert.EqualValues(t, i+1, got["score"])
			assert.Zero(t, got["reward"])
		}
		other := env.player(0, gameTestIpB)
		body := kakurasuAnswer(t, other, 2)
		time.Sleep(180*time.Second - time.Nanosecond)
		got := other.ok(http.MethodPost, kakurasuFinish, body)
		assert.Zero(t, got["reward"])
		assert.EqualValues(t, 179, got["progress"].(map[string]any)["seconds_today"])
		assert.Equal(t, model.GameRewardLimitedByTime, got["limited_by"])
		time.Sleep(time.Second)
		assert.Equal(t, got, other.ok(http.MethodPost, kakurasuFinish, body))
		assert.Zero(t, other.balance())
	})
}

func TestKakurasuSubmitReceiptIsPublicEvenAfterExpiry(t *testing.T) {
	env := kakurasuEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		time.Sleep(987 * time.Millisecond)
		body := kakurasuAnswer(t, p, 2)
		time.Sleep(180 * time.Second)
		first := p.send(http.MethodPost, kakurasuSubmit, body)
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
		assert.Equal(t, data, p.ok(http.MethodPost, kakurasuFinish, body))
		body["grid"].([][]int)[0][0] = 2
		assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameReplayInvalid), p.fails(http.MethodPost, kakurasuSubmit, body))
		assert.Equal(t, 1.0, p.balance())
	})
}

func TestKakurasuUnstartedSupersededAndExpired(t *testing.T) {
	env := kakurasuEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p, other := env.player(0, gameTestIpA), env.player(0, gameTestIpB)
		missing := i18n.Translate(i18n.DefaultLang, i18n.MsgGameSessionNotFound)
		_, grid, err := kakurasu.Generate(1, 42)
		require.NoError(t, err)
		assert.Equal(t, missing, p.fails(http.MethodPost, kakurasuFinish, map[string]any{"session_id": 1, "grid": grid}))
		old := kakurasuAnswer(t, p, 1)
		current := kakurasuAnswer(t, p, 2)
		atLimit := kakurasuAnswer(t, other, 1)
		view := other.ok(http.MethodGet, kakurasuPath+"/state", nil)["session"].(map[string]any)
		time.Sleep(skillSessionTTL * time.Second)
		assert.Equal(t, missing, p.fails(http.MethodPost, kakurasuFinish, old))
		assert.Equal(t, missing, other.fails(http.MethodPost, kakurasuFinish, current))
		got := other.ok(http.MethodPost, kakurasuFinish, atLimit)
		assert.EqualValues(t, 5*int(view["size"].(float64))*int(view["size"].(float64)), got["progress"].(map[string]any)["seconds_today"])
		assert.NotNil(t, p.ok(http.MethodGet, kakurasuPath+"/state", nil)["session"])
		time.Sleep(time.Nanosecond)
		assert.Nil(t, p.ok(http.MethodGet, kakurasuPath+"/state", nil)["session"])
		assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameSessionExpired), p.fails(http.MethodPost, kakurasuFinish, current))
		assert.Zero(t, p.balance())
	})
}

func TestKakurasuConcurrentStarts(t *testing.T) {
	env := kakurasuEnv(t)
	gameTestWAL(t, env)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		var results [8]map[string]any
		var wg sync.WaitGroup
		start := make(chan struct{})
		for i := range results {
			wg.Go(func() {
				<-start
				results[i] = p.call(http.MethodPost, kakurasuPath+"/start", map[string]int{"level": 2})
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
		assert.Equal(t, rows[latest], p.ok(http.MethodGet, kakurasuPath+"/state", nil)["session"])
		session, err := model.GetLatestGameSession(p.user.Id, gameKakurasu)
		require.NoError(t, err)
		require.NotNil(t, session)
		_, grid, err := kakurasu.Generate(2, uint32(session.Seed))
		require.NoError(t, err)
		time.Sleep(180 * time.Second)
		for id := range rows {
			if id == latest {
				continue
			}
			msg := p.fails(http.MethodPost, kakurasuSubmit, map[string]any{"session_id": id, "grid": grid})
			assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameSessionNotFound), msg)
		}
		assert.Zero(t, p.balance())
		got := p.ok(http.MethodPost, kakurasuFinish, map[string]any{"session_id": latest, "grid": grid})
		assert.EqualValues(t, 1, got["reward"])
		assert.Nil(t, p.ok(http.MethodGet, kakurasuPath+"/state", nil)["session"])
		assert.Equal(t, 1.0, p.balance())
	})
}

func TestKakurasuConcurrentSettlement(t *testing.T) {
	for _, scenario := range []string{"same", "alternate", "mixed"} {
		t.Run(scenario, func(t *testing.T) {
			env := kakurasuEnv(t)
			gameTestWAL(t, env)
			synctest.Test(t, func(t *testing.T) {
				player := env.player(0, gameTestIpA)
				board, grid, err := kakurasu.Generate(3, 3)
				require.NoError(t, err)
				// Black and white exchange on a 3×3 submatrix. Both weighted
				// sums are preserved because 2+5=7 and 1+2=3.
				alternate := append([][]int(nil), grid...)
				for _, r := range []int{1, 4, 6} {
					alternate[r] = append([]int(nil), grid[r]...)
					for _, c := range []int{0, 1, 2} {
						alternate[r][c] ^= 1
					}
				}
				require.NotEqual(t, grid, alternate)
				require.True(t, kakurasu.Verify(board, alternate))
				wrong := append([][]int(nil), grid...)
				wrong[0] = append([]int(nil), grid[0]...)
				wrong[0][2] ^= 1
				require.False(t, kakurasu.Verify(board, wrong))
				state, err := common.Marshal(kakurasuState{Puzzle: board, StartedAtNS: time.Now().UnixNano()})
				require.NoError(t, err)
				session, err := model.CreateGameSession(player.user.Id, gameKakurasu, 3, string(state))
				require.NoError(t, err)
				time.Sleep(180 * time.Second)
				// An incorrect grid must leave the live game unclaimed.
				if scenario == "mixed" {
					invalid := map[string]any{"session_id": session.Id, "grid": wrong}
					assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameReplayInvalid), player.fails(http.MethodPost, kakurasuSubmit, invalid))
					assert.Zero(t, player.balance())
					assert.NotNil(t, player.ok(http.MethodGet, kakurasuPath+"/state", nil)["session"])
				}
				var receipt map[string]any
				for range 2 {
					var responses [8]map[string]any
					var wg sync.WaitGroup
					start := make(chan struct{})
					for i := range responses {
						wg.Go(func() {
							<-start
							path := []string{kakurasuSubmit, kakurasuFinish}[i%2]
							answer := grid
							if scenario != "same" && i%2 == 1 {
								answer = alternate
							}
							if scenario == "mixed" && i%4 >= 2 {
								answer = wrong
							}
							responses[i] = player.call(http.MethodPost, path, map[string]any{"session_id": session.Id, "grid": answer})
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
				next := kakurasuAnswer(t, player, 2)
				// An older finished game still has a receipt, but no authority to
				// change the new round or award additional play time.
				assert.Equal(t, receipt, player.ok(http.MethodPost, kakurasuSubmit, map[string]any{"session_id": session.Id, "grid": alternate}))
				active := player.ok(http.MethodGet, kakurasuPath+"/state", nil)["session"].(map[string]any)
				assert.EqualValues(t, next["session_id"], active["session_id"])
				time.Sleep(180 * time.Second)
				second := player.ok(http.MethodPost, kakurasuFinish, next)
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

func TestKakurasuOlderConcurrentStartCannotResumeAfterNewerFinish(t *testing.T) {
	env := kakurasuEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		old := kakurasuAnswer(t, p, 2)
		// Two concurrent inserts can both survive the delete of the previous
		// playing session. Reproduce the committed rows without timing the DB.
		newer, err := model.GetPlayingGameSession(p.user.Id, gameKakurasu)
		require.NoError(t, err)
		require.NotNil(t, newer)
		// Same user and seed, distinct session. The new clock must not
		// inherit even one second of the old session's 180-second budget.
		time.Sleep(time.Second)
		var state kakurasuState
		require.True(t, state.load(newer))
		state.StartedAtNS = time.Now().UnixNano()
		data, err := common.Marshal(state)
		require.NoError(t, err)
		newer.Id, newer.CreatedAt, newer.State = 0, time.Now().Unix(), string(data)
		require.NoError(t, env.db.Create(newer).Error)
		require.Greater(t, newer.Id, old["session_id"].(int))
		active := p.ok(http.MethodGet, kakurasuPath+"/state", nil)["session"].(map[string]any)
		assert.EqualValues(t, newer.Id, active["session_id"])
		time.Sleep(179 * time.Second)
		assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameSessionNotFound), p.fails(http.MethodPost, kakurasuFinish, old))
		receipt := p.ok(http.MethodPost, kakurasuSubmit, map[string]any{"session_id": newer.Id, "grid": old["grid"]})
		assert.EqualValues(t, 179, receipt["progress"].(map[string]any)["seconds_today"])
		assert.Zero(t, receipt["reward"])
		time.Sleep(time.Second)
		assert.Nil(t, p.ok(http.MethodGet, kakurasuPath+"/state", nil)["session"])
		assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameSessionNotFound), p.fails(http.MethodPost, kakurasuSubmit, old))
		assert.Zero(t, p.balance())
	})
}

func TestKakurasuClockIsolationAndRestart(t *testing.T) {
	env := kakurasuEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		other := env.player(0, gameTestIpB)
		for _, scenario := range []string{"wall clock jump", "new seed", "new owner"} {
			owner := p
			time.Sleep(875 * time.Millisecond)
			body := kakurasuAnswer(t, p, 2)
			session, err := model.GetLatestGameSession(p.user.Id, gameKakurasu)
			require.NoError(t, err)
			require.NotNil(t, session)
			var state kakurasuState
			require.NoError(t, common.UnmarshalJsonStr(session.State, &state))
			if scenario != "wall clock jump" {
				// Reusing an ID with either a different seed or owner must
				// miss the cache and use the persisted nanoseconds.
				if scenario == "new seed" {
					session.Seed ^= 1
				} else {
					owner = other
				}
				state.StartedAtNS += int64(250 * time.Millisecond)
				time.Sleep(250 * time.Millisecond)
			} else {
				// A wall-clock jump cannot add an hour to a live game.
				state.StartedAtNS -= int64(time.Hour)
				session.CreatedAt -= 3600
			}
			updated, err := common.Marshal(state)
			require.NoError(t, err)
			require.NoError(t, env.db.Model(session).Updates(map[string]any{
				"state": string(updated), "seed": session.Seed, "created_at": session.CreatedAt, "user_id": owner.user.Id,
			}).Error)
			time.Sleep(time.Duration(state.Size*state.Size)*250*time.Millisecond - time.Nanosecond)
			assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameReplayInvalid), owner.fails(http.MethodPost, kakurasuSubmit, body), scenario)
			time.Sleep(time.Nanosecond)
			assert.EqualValues(t, 2, owner.ok(http.MethodPost, kakurasuFinish, body)["score"], scenario)
		}
	})
}

func TestKakurasuLostCluesCannotAwardAnEntireBoard(t *testing.T) {
	env := kakurasuEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		body := kakurasuAnswer(t, p, 2)
		session, err := model.GetLatestGameSession(p.user.Id, gameKakurasu)
		require.NoError(t, err)
		var state kakurasuState
		require.True(t, state.load(session))
		clear(state.RowTargets)
		clear(state.ColTargets)
		stored, err := common.Marshal(state)
		require.NoError(t, err)
		require.NoError(t, env.db.Model(session).Update("state", string(stored)).Error)
		time.Sleep(180 * time.Second)
		for _, row := range body["grid"].([][]int) {
			clear(row)
		}
		assert.Nil(t, p.ok(http.MethodGet, kakurasuPath+"/state", nil)["session"])
		assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameReplayInvalid), p.fails(http.MethodPost, kakurasuSubmit, body))
		assert.Zero(t, p.balance())
	})
}

func TestKakurasuExpiryDuringSettlementRollsBack(t *testing.T) {
	for _, phase := range []string{"session", "ledger"} {
		t.Run(phase, func(t *testing.T) {
			env := kakurasuEnv(t)
			synctest.Test(t, func(t *testing.T) {
				p := env.player(0, gameTestIpA)
				body := kakurasuAnswer(t, p, 2)
				time.Sleep(skillSessionTTL * time.Second)
				// Cross the inclusive deadline while the transaction is waiting
				// for a write. The second case has already credited the wallet.
				if phase == "session" {
					require.NoError(t, env.db.Callback().Update().Before("gorm:update").Register("test:kakurasu_session", func(tx *gorm.DB) {
						if _, ok := tx.Statement.Model.(*model.GameSession); ok {
							time.Sleep(time.Nanosecond)
						}
					}))
				} else {
					require.NoError(t, env.db.Callback().Create().Before("gorm:create").Register("test:kakurasu_ledger", func(tx *gorm.DB) {
						if _, ok := tx.Statement.Model.(*model.GameCoinLog); ok {
							time.Sleep(time.Nanosecond)
						}
					}))
				}
				response := p.call(http.MethodPost, kakurasuSubmit, body)
				require.Equal(t, false, response["success"])
				assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameSessionExpired), response["message"])
				session, err := model.GetLatestGameSession(p.user.Id, gameKakurasu)
				require.NoError(t, err)
				require.NotNil(t, session)
				assert.Equal(t, model.GameSessionStatusPlaying, session.Status)
				assert.Zero(t, session.Reward)
				assert.Zero(t, p.balance())
				assert.Nil(t, p.ok(http.MethodGet, kakurasuPath+"/state", nil)["session"])
				for _, table := range []any{&model.GameRewardDay{}, &model.GameRewardIpDay{}, &model.GameCoinLog{}} {
					var entries int64
					require.NoError(t, env.db.Model(table).Count(&entries).Error)
					assert.Zero(t, entries, "%T", table)
				}
			})
		})
	}
}

func TestKakurasuRestoredClockCannotExtendExpiry(t *testing.T) {
	env := kakurasuEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		for _, expiredClock := range []string{"created_at", "started_at_ns"} {
			body := kakurasuAnswer(t, player, 2)
			session, err := model.GetLatestGameSession(player.user.Id, gameKakurasu)
			require.NoError(t, err)
			require.NotNil(t, session)
			var state kakurasuState
			require.True(t, state.load(session))
			if expiredClock == "created_at" {
				session.CreatedAt -= skillSessionTTL + 1
			} else {
				state.StartedAtNS -= int64(skillSessionTTL*time.Second + time.Nanosecond)
			}
			data, err := common.Marshal(state)
			require.NoError(t, err)
			// Simulate a different process with only the persisted timestamps.
			kakurasuStarts.Delete(kakurasuKey(session))
			require.NoError(t, env.db.Model(session).Updates(map[string]any{"created_at": session.CreatedAt, "state": string(data)}).Error)
			assert.Nil(t, player.ok(http.MethodGet, kakurasuPath+"/state", nil)["session"], expiredClock)
			time.Sleep(180 * time.Second)
			assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameSessionExpired), player.fails(http.MethodPost, kakurasuFinish, body))
			assert.Zero(t, player.balance())
		}
	})
}
