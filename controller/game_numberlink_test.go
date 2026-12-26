package controller

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"slices"
	"strconv"
	"strings"
	"sync"
	"testing"
	"testing/synctest"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/numberlink"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

const numberlinkPath = "/api/game/numberlink"
const numberlinkFinish = numberlinkPath + "/finish"
const numberlinkSubmit = numberlinkPath + "/submit"

func numberlinkEnv(t *testing.T) *gameTestEnv {
	t.Helper()
	require.NoError(t, i18n.Init())
	return newGameTestEnv(t, gameSetting(func(s *operation_setting.GameSetting) {
		s.Numberlink.Enabled = true
	}))
}

func numberlinkAnswer(t *testing.T, player *gamePlayer, level int) map[string]any {
	t.Helper()
	view := player.ok(http.MethodPost, numberlinkPath+"/start", map[string]int{"level": level})
	id := int(view["session_id"].(float64))
	session, err := model.GetUserGameSession(player.user.Id, gameNumberlink, id)
	require.NoError(t, err)
	_, paths, err := numberlink.Generate(level, uint32(session.Seed))
	require.NoError(t, err)
	return map[string]any{"session_id": id, "paths": paths}
}

func TestGameNumberlinkDisabled(t *testing.T) {
	require.NoError(t, i18n.Init())
	player := newGameTestEnv(t, gameSetting(nil)).player(0, gameTestIpA)
	player.fails(http.MethodGet, numberlinkPath, nil)
	player.fails(http.MethodGet, numberlinkPath+"/state", nil)
	player.fails(http.MethodPost, numberlinkSubmit, nil)
	player.fails(http.MethodPost, numberlinkPath+"/start", map[string]int{"level": 1})
	assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGamePlayDisabled), player.fails(http.MethodPost, numberlinkFinish, nil))
}

func TestNumberlinkPublicCluesOnly(t *testing.T) {
	env := numberlinkEnv(t)
	for _, path := range []string{numberlinkPath + "/start", numberlinkPath + "/state", numberlinkSubmit, numberlinkFinish} {
		method := http.MethodPost
		if path == numberlinkPath+"/state" {
			method = http.MethodGet
		}
		rec := httptest.NewRecorder()
		env.router.ServeHTTP(rec, httptest.NewRequest(method, path, nil))
		require.Equal(t, http.StatusUnauthorized, rec.Code, path)
	}
	p := env.player(0, gameTestIpA)
	info := p.ok(http.MethodGet, numberlinkPath, nil)
	assert.Equal(t, "skill", info["kind"])
	keys := make([]string, 0, len(info))
	for key := range info {
		keys = append(keys, key)
	}
	assert.ElementsMatch(t, []string{"key", "kind", "levels", "rule", "free_daily_limit", "progress", "best_score", "game_day", "server_time", "day_ends_at", "enabled", "balance", "symbol", "play_turnstile"}, keys)
	assert.Equal(t, []any{
		map[string]any{"level": 1.0, "size": 5.0},
		map[string]any{"level": 2.0, "size": 7.0},
		map[string]any{"level": 3.0, "size": 9.0},
	}, info["levels"])
	assert.EqualValues(t, 180, info["rule"].(map[string]any)["min_seconds_per_coin"])
	assert.Nil(t, p.ok(http.MethodGet, numberlinkPath+"/state", nil)["session"])
	for d := 1; d <= 3; d++ {
		start := p.send(http.MethodPost, numberlinkPath+"/start", map[string]int{"level": d})
		session, err := model.GetPlayingGameSession(p.user.Id, gameNumberlink)
		require.NoError(t, err)
		require.NotNil(t, session)
		board, paths, err := numberlink.Generate(d, uint32(session.Seed))
		require.NoError(t, err)
		visible := map[string]any{
			"session_id": session.Id, "level": d, "size": board.Size, "clues": board.Clues,
		}
		// Future private fields must not turn into response fields on resume.
		var stored map[string]json.RawMessage
		require.NoError(t, common.UnmarshalJsonStr(session.State, &stored))
		assert.NotContains(t, stored, "solution")
		assert.NotContains(t, stored, "seed")
		stored["solution"], err = common.Marshal(paths)
		require.NoError(t, err)
		stored["seed"], err = common.Marshal(session.Seed)
		require.NoError(t, err)
		private, err := common.Marshal(stored)
		require.NoError(t, err)
		require.NoError(t, model.DB.Model(session).Update("state", string(private)).Error)
		state := p.send(http.MethodGet, numberlinkPath+"/state", nil)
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
func rejectNumberlinkJSON(t *testing.T, p *gamePlayer, path, raw, message string) {
	t.Helper()
	req := httptest.NewRequest(http.MethodPost, numberlinkPath+path, strings.NewReader(raw))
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

func TestNumberlinkStrictRequests(t *testing.T) {
	env := numberlinkEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		for _, raw := range []string{
			"null", "{}", `{"level":null}`, `{"level":0}`, `{"level":4}`, `{"level":1.5}`,
			`{"level":-0}`, `{"level":1e0}`, `{"level":1.0}`,
			`{"level":"2"}`, `{"Level":2}`, `{"level":1,"level":2}`, `{"le\u0076el":1,"level":2}`,
			`{"level":2,"seed":42}`, `{"level":2}{}`, `{"level":2}` + strings.Repeat(" ", gameRequestMaxBytes),
		} {
			rejectNumberlinkJSON(t, p, "/start", raw, i18n.Translate(i18n.DefaultLang, i18n.MsgInvalidParams))
		}
		body := numberlinkAnswer(t, p, 3)
		time.Sleep(180 * time.Second)
		paths := body["paths"].([][][2]int)
		data, err := common.Marshal(paths)
		require.NoError(t, err)
		prefix := fmt.Sprintf(`{"session_id":%d,`, body["session_id"])
		wire := prefix + `"paths":` + string(data) + "}"
		invalid := i18n.Translate(i18n.DefaultLang, i18n.MsgGameReplayInvalid)
		for _, raw := range []string{
			wire + "{}", wire + "x", wire + "\x00", wire + strings.Repeat(" ", gameRequestMaxBytes), wire[:len(wire)-2],
			prefix + `"paths":[` + strings.Repeat("[],", 3000) + `[]]}`,
			prefix + `"paths":[[` + strings.Repeat("0,", 4000) + `0]]}`,
			prefix + `"paths":null}`, prefix + `"paths":[null]}`, prefix + `"paths":[]}`,
			strings.Replace(wire, `"paths":`, `"pa\u0074hs":[],"paths":`, 1),
			strings.Replace(wire, `"paths":`, `"Paths":`, 1),
			strings.Replace(wire, `"paths":`, `"paths":[],"paths":`, 1),
			strings.Replace(wire, `"session_id":`, `"session_id":1,"session_id":`, 1),
		} {
			rejectNumberlinkJSON(t, p, "/finish", raw, invalid)
		}
		// Both submission aliases share the same 20 requests/minute window.
		time.Sleep(61 * time.Second)
		for _, extra := range []string{
			`"level":3`, `"size":7`, `"clues":[]`, `"won":true`, `"elapsed":999`,
			`"session_\u0069d":1`, `"marks":[]`, `"solution":[]`, `"seed":0`, `"detail":{}`,
		} {
			rejectNumberlinkJSON(t, p, "/submit", wire[:len(wire)-1]+","+extra+"}", invalid)
		}
		time.Sleep(61 * time.Second)
		for _, id := range []string{"null", "0", "-0", "-1", "1.5", "1e0", "18446744073709551616"} {
			rejectNumberlinkJSON(t, p, "/submit", `{"session_id":`+id+`,"paths":`+string(data)+"}", invalid)
		}
		for _, cell := range []string{"null", "false", "-1", "-0", "0.0", "0e0", "0.5", `"0"`, "{}", "[0]", "0,0", "9", "18446744073709551616"} {
			rejectNumberlinkJSON(t, p, "/finish", prefix+`"paths":`+strings.Replace(string(data), "0", cell, 1)+"}", invalid)
		}
		time.Sleep(61 * time.Second)
		for _, bad := range []any{
			paths[:len(paths)-1], append(paths, paths[0]), paths[0],
			append([][][2]int{nil}, paths[1:]...), append([][][2]int{paths[0][:2]}, paths[1:]...),
			append([][][2]int{append(slices.Clone(paths[0]), [2]int{})}, paths[1:]...),
			append([][][2]int{paths[1]}, paths[1:]...),
		} {
			assert.Equal(t, invalid, p.fails(http.MethodPost, numberlinkSubmit, map[string]any{"session_id": body["session_id"], "paths": bad}))
		}
		// [0] and [0,0,0] both decode as [0,0] into a fixed Go array.
		for _, coord := range []string{"[]", "[0]", "[0,0,0]", "null"} {
			rejectNumberlinkJSON(t, p, "/submit", strings.Replace(wire, "[0,0]", coord, 1), invalid)
		}
		assert.Zero(t, p.balance())
		assert.NotNil(t, p.ok(http.MethodGet, numberlinkPath+"/state", nil)["session"])
		receipt := p.ok(http.MethodPost, numberlinkSubmit, body)
		assert.EqualValues(t, 1, receipt["reward"])
		assert.Equal(t, receipt, p.ok(http.MethodPost, numberlinkFinish, body))
		assert.Nil(t, p.ok(http.MethodGet, numberlinkPath+"/state", nil)["session"])
		rejectNumberlinkJSON(t, p, "/finish", prefix+`"paths":`+strings.Replace(string(data), "0", "null", 1)+"}", invalid)
	})
}

func TestNumberlinkServerClock(t *testing.T) {
	env := numberlinkEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		time.Sleep(900 * time.Millisecond)
		for i := range 3 {
			body := numberlinkAnswer(t, p, i+1)
			minTime := time.Duration(len(body["paths"].([][][2]int))) * time.Second
			time.Sleep(minTime - time.Nanosecond)
			assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameReplayInvalid), p.fails(http.MethodPost, numberlinkFinish, body))
			time.Sleep(time.Nanosecond)
			got := p.ok(http.MethodPost, numberlinkFinish, body)
			assert.EqualValues(t, i+1, got["score"])
			assert.Zero(t, got["reward"])
		}
		other := env.player(0, gameTestIpB)
		body := numberlinkAnswer(t, other, 2)
		time.Sleep(180*time.Second - time.Nanosecond)
		got := other.ok(http.MethodPost, numberlinkFinish, body)
		assert.Zero(t, got["reward"])
		assert.EqualValues(t, 179, got["progress"].(map[string]any)["seconds_today"])
		assert.Equal(t, model.GameRewardLimitedByTime, got["limited_by"])
		time.Sleep(time.Second)
		assert.Equal(t, got, other.ok(http.MethodPost, numberlinkFinish, body))
		assert.Zero(t, other.balance())
	})
}

func TestNumberlinkSubmitReceiptIsPublicEvenAfterExpiry(t *testing.T) {
	env := numberlinkEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		time.Sleep(987 * time.Millisecond)
		body := numberlinkAnswer(t, p, 2)
		time.Sleep(180 * time.Second)
		first := p.send(http.MethodPost, numberlinkSubmit, body)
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
		assert.Equal(t, data, p.ok(http.MethodPost, numberlinkFinish, body))
		body["paths"].([][][2]int)[0][0] = body["paths"].([][][2]int)[0][1]
		assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameReplayInvalid), p.fails(http.MethodPost, numberlinkSubmit, body))
		assert.Equal(t, 1.0, p.balance())
	})
}

func TestNumberlinkUnstartedSupersededAndExpired(t *testing.T) {
	env := numberlinkEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p, other := env.player(0, gameTestIpA), env.player(0, gameTestIpB)
		missing := i18n.Translate(i18n.DefaultLang, i18n.MsgGameSessionNotFound)
		_, paths, err := numberlink.Generate(1, 42)
		require.NoError(t, err)
		assert.Equal(t, missing, p.fails(http.MethodPost, numberlinkFinish, map[string]any{"session_id": 1, "paths": paths}))
		// The area alone rules out these coordinates, even before session lookup.
		for level, bad := range [][2]int{{0, 5}, {7, 0}} {
			_, invalid, err := numberlink.Generate(level+1, 42)
			require.NoError(t, err)
			invalid[0][1] = bad
			assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameReplayInvalid),
				p.fails(http.MethodPost, numberlinkSubmit, map[string]any{"session_id": 1, "paths": invalid}))
		}
		old := numberlinkAnswer(t, p, 1)
		current := numberlinkAnswer(t, p, 2)
		atLimit := numberlinkAnswer(t, other, 1)
		view := other.ok(http.MethodGet, numberlinkPath+"/state", nil)["session"].(map[string]any)
		time.Sleep(skillSessionTTL * time.Second)
		assert.Equal(t, missing, p.fails(http.MethodPost, numberlinkFinish, old))
		assert.Equal(t, missing, other.fails(http.MethodPost, numberlinkFinish, current))
		got := other.ok(http.MethodPost, numberlinkFinish, atLimit)
		assert.EqualValues(t, 5*int(view["size"].(float64))*int(view["size"].(float64)), got["progress"].(map[string]any)["seconds_today"])
		assert.NotNil(t, p.ok(http.MethodGet, numberlinkPath+"/state", nil)["session"])
		time.Sleep(time.Nanosecond)
		assert.Nil(t, p.ok(http.MethodGet, numberlinkPath+"/state", nil)["session"])
		assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameSessionExpired), p.fails(http.MethodPost, numberlinkFinish, current))
		assert.Zero(t, p.balance())
	})
}

func TestNumberlinkConcurrentStarts(t *testing.T) {
	env := numberlinkEnv(t)
	gameTestWAL(t, env)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		var results [8]map[string]any
		var wg sync.WaitGroup
		start := make(chan struct{})
		for i := range results {
			wg.Go(func() {
				<-start
				results[i] = p.call(http.MethodPost, numberlinkPath+"/start", map[string]int{"level": 2})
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
		assert.Equal(t, rows[latest], p.ok(http.MethodGet, numberlinkPath+"/state", nil)["session"])
		session, err := model.GetLatestGameSession(p.user.Id, gameNumberlink)
		require.NoError(t, err)
		require.NotNil(t, session)
		_, paths, err := numberlink.Generate(2, uint32(session.Seed))
		require.NoError(t, err)
		time.Sleep(180 * time.Second)
		for id := range rows {
			if id == latest {
				continue
			}
			msg := p.fails(http.MethodPost, numberlinkSubmit, map[string]any{"session_id": id, "paths": paths})
			assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameSessionNotFound), msg)
		}
		assert.Zero(t, p.balance())
		got := p.ok(http.MethodPost, numberlinkFinish, map[string]any{"session_id": latest, "paths": paths})
		assert.EqualValues(t, 1, got["reward"])
		assert.Nil(t, p.ok(http.MethodGet, numberlinkPath+"/state", nil)["session"])
		assert.Equal(t, 1.0, p.balance())
	})
}

func TestNumberlinkConcurrentSettlement(t *testing.T) {
	for _, scenario := range []string{"same", "alternate", "mixed"} {
		t.Run(scenario, func(t *testing.T) {
			env := numberlinkEnv(t)
			gameTestWAL(t, env)
			synctest.Test(t, func(t *testing.T) {
				player := env.player(0, gameTestIpA)
				board, paths, err := numberlink.Generate(2, 0)
				require.NoError(t, err)
				// Two distinct traversals of the same central cells, with identical ends.
				alternate := slices.Clone(paths)
				alternate[2] = [][2]int{{3, 5}, {3, 4}, {4, 4}, {5, 4}, {5, 3}, {4, 3}, {3, 3}, {3, 2}, {4, 2}, {5, 2}, {5, 1}}
				require.NotEqual(t, paths, alternate)
				require.True(t, numberlink.Verify(board, alternate))
				wrong := slices.Clone(paths)
				wrong[2] = slices.Clone(paths[2])
				wrong[2][0], wrong[2][1] = wrong[2][1], wrong[2][0]
				require.False(t, numberlink.Verify(board, wrong))
				state, err := common.Marshal(numberlinkState{Puzzle: board, StartedAtNS: time.Now().UnixNano()})
				require.NoError(t, err)
				session, err := model.CreateGameSession(player.user.Id, gameNumberlink, 0, string(state))
				require.NoError(t, err)
				time.Sleep(180 * time.Second)
				// A disconnected full cover must leave the live game unclaimed.
				if scenario == "mixed" {
					invalid := map[string]any{"session_id": session.Id, "paths": wrong}
					assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameReplayInvalid), player.fails(http.MethodPost, numberlinkSubmit, invalid))
					assert.Zero(t, player.balance())
					assert.NotNil(t, player.ok(http.MethodGet, numberlinkPath+"/state", nil)["session"])
				}
				var receipt map[string]any
				for range 2 {
					var responses [8]map[string]any
					var wg sync.WaitGroup
					start := make(chan struct{})
					for i := range responses {
						wg.Go(func() {
							<-start
							path := []string{numberlinkSubmit, numberlinkFinish}[i%2]
							answer := paths
							if scenario != "same" && i%2 == 1 {
								answer = alternate
							}
							if scenario == "mixed" && i%4 >= 2 {
								answer = wrong
							}
							responses[i] = player.call(http.MethodPost, path, map[string]any{"session_id": session.Id, "paths": answer})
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
				next := numberlinkAnswer(t, player, 2)
				// An older finished game still has a receipt, but no authority to
				// change the new round or award additional play time.
				assert.Equal(t, receipt, player.ok(http.MethodPost, numberlinkSubmit, map[string]any{"session_id": session.Id, "paths": alternate}))
				active := player.ok(http.MethodGet, numberlinkPath+"/state", nil)["session"].(map[string]any)
				assert.EqualValues(t, next["session_id"], active["session_id"])
				time.Sleep(180 * time.Second)
				second := player.ok(http.MethodPost, numberlinkFinish, next)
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

func TestNumberlinkOlderConcurrentStartCannotResumeAfterNewerFinish(t *testing.T) {
	env := numberlinkEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		old := numberlinkAnswer(t, p, 2)
		// Two concurrent inserts can both survive the delete of the previous
		// playing session. Reproduce the committed rows without timing the DB.
		newer, err := model.GetPlayingGameSession(p.user.Id, gameNumberlink)
		require.NoError(t, err)
		require.NotNil(t, newer)
		// Same user and seed, distinct session. The new clock must not
		// inherit even one second of the old session's 180-second budget.
		time.Sleep(time.Second)
		var state numberlinkState
		require.True(t, state.load(newer))
		state.StartedAtNS = time.Now().UnixNano()
		data, err := common.Marshal(state)
		require.NoError(t, err)
		newer.Id, newer.CreatedAt, newer.State = 0, time.Now().Unix(), string(data)
		require.NoError(t, env.db.Create(newer).Error)
		require.Greater(t, newer.Id, old["session_id"].(int))
		active := p.ok(http.MethodGet, numberlinkPath+"/state", nil)["session"].(map[string]any)
		assert.EqualValues(t, newer.Id, active["session_id"])
		time.Sleep(179 * time.Second)
		assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameSessionNotFound), p.fails(http.MethodPost, numberlinkFinish, old))
		receipt := p.ok(http.MethodPost, numberlinkSubmit, map[string]any{"session_id": newer.Id, "paths": old["paths"]})
		assert.EqualValues(t, 179, receipt["progress"].(map[string]any)["seconds_today"])
		assert.Zero(t, receipt["reward"])
		time.Sleep(time.Second)
		assert.Nil(t, p.ok(http.MethodGet, numberlinkPath+"/state", nil)["session"])
		assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameSessionNotFound), p.fails(http.MethodPost, numberlinkSubmit, old))
		assert.Zero(t, p.balance())
	})
}

func TestNumberlinkClockIsolationAndRestart(t *testing.T) {
	env := numberlinkEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		other := env.player(0, gameTestIpB)
		for _, clock := range []string{"live", "new seed", "new owner"} {
			time.Sleep(875 * time.Millisecond)
			body := numberlinkAnswer(t, p, 2)
			session, err := model.GetLatestGameSession(p.user.Id, gameNumberlink)
			require.NoError(t, err)
			require.NotNil(t, session)
			var state numberlinkState
			require.NoError(t, common.UnmarshalJsonStr(session.State, &state))
			submitter := p
			if clock != "live" {
				// Reusing an ID with a different seed or owner must miss the old
				// process entry and start from the persisted nanoseconds.
				if clock == "new owner" {
					submitter = other
					session.UserId = other.user.Id
				} else {
					session.Seed ^= 1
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
				"state": string(updated), "seed": session.Seed, "created_at": session.CreatedAt, "user_id": session.UserId,
			}).Error)
			time.Sleep(time.Duration(len(body["paths"].([][][2]int)))*time.Second - time.Nanosecond)
			assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameReplayInvalid), submitter.fails(http.MethodPost, numberlinkSubmit, body))
			time.Sleep(time.Nanosecond)
			assert.EqualValues(t, 2, submitter.ok(http.MethodPost, numberlinkFinish, body)["score"])
		}
	})
}

func TestNumberlinkLostCluesCannotAwardAnEntireBoard(t *testing.T) {
	env := numberlinkEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		body := numberlinkAnswer(t, p, 2)
		session, err := model.GetLatestGameSession(p.user.Id, gameNumberlink)
		require.NoError(t, err)
		var state numberlinkState
		require.True(t, state.load(session))
		// Erasing an endpoint must invalidate the board and any receipt.
		first := body["paths"].([][][2]int)[0][0]
		state.Clues[first[0]][first[1]] = 0
		stored, err := common.Marshal(state)
		require.NoError(t, err)
		require.NoError(t, env.db.Model(session).Update("state", string(stored)).Error)
		time.Sleep(180 * time.Second)
		assert.Nil(t, p.ok(http.MethodGet, numberlinkPath+"/state", nil)["session"])
		assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameReplayInvalid), p.fails(http.MethodPost, numberlinkSubmit, body))
		assert.Zero(t, p.balance())
	})
}

func TestNumberlinkExpiryDuringSettlementRollsBack(t *testing.T) {
	for _, phase := range []string{"session", "ledger"} {
		t.Run(phase, func(t *testing.T) {
			env := numberlinkEnv(t)
			synctest.Test(t, func(t *testing.T) {
				p := env.player(0, gameTestIpA)
				body := numberlinkAnswer(t, p, 2)
				time.Sleep(skillSessionTTL * time.Second)
				// Cross the inclusive deadline while the transaction is waiting
				// for a write. The second case has already credited the wallet.
				if phase == "session" {
					require.NoError(t, env.db.Callback().Update().Before("gorm:update").Register("test:numberlink_session", func(tx *gorm.DB) {
						if _, ok := tx.Statement.Model.(*model.GameSession); ok {
							time.Sleep(time.Nanosecond)
						}
					}))
				} else {
					// Simulate the wall clock lagging by a second. Only the
					// monotonic check can reject the late ledger write.
					session, err := model.GetLatestGameSession(p.user.Id, gameNumberlink)
					require.NoError(t, err)
					var state numberlinkState
					require.True(t, state.load(session))
					state.StartedAtNS += int64(time.Second)
					raw, err := common.Marshal(state)
					require.NoError(t, err)
					require.NoError(t, env.db.Model(session).Updates(map[string]any{
						"state": string(raw), "created_at": session.CreatedAt + 1,
					}).Error)
					require.NoError(t, env.db.Callback().Create().Before("gorm:create").Register("test:numberlink_ledger", func(tx *gorm.DB) {
						if _, ok := tx.Statement.Model.(*model.GameCoinLog); ok {
							time.Sleep(time.Nanosecond)
						}
					}))
				}
				response := p.call(http.MethodPost, numberlinkSubmit, body)
				require.Equal(t, false, response["success"])
				assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameSessionExpired), response["message"])
				session, err := model.GetLatestGameSession(p.user.Id, gameNumberlink)
				require.NoError(t, err)
				require.NotNil(t, session)
				assert.Equal(t, model.GameSessionStatusPlaying, session.Status)
				assert.Zero(t, session.Reward)
				assert.Zero(t, p.balance())
				assert.Nil(t, p.ok(http.MethodGet, numberlinkPath+"/state", nil)["session"])
				for _, table := range []any{&model.GameRewardDay{}, &model.GameRewardIpDay{}, &model.GameCoinLog{}} {
					var entries int64
					require.NoError(t, env.db.Model(table).Count(&entries).Error)
					assert.Zero(t, entries, "%T", table)
				}
			})
		})
	}
}

func TestNumberlinkPersistedExpirySurvivesCacheHitAndRestart(t *testing.T) {
	env := numberlinkEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		for _, expiredClock := range []string{"created_at", "started_at_ns", "cached"} {
			body := numberlinkAnswer(t, player, 2)
			session, err := model.GetLatestGameSession(player.user.Id, gameNumberlink)
			require.NoError(t, err)
			require.NotNil(t, session)
			var state numberlinkState
			require.True(t, state.load(session))
			if expiredClock == "created_at" {
				session.CreatedAt -= skillSessionTTL + 1
			} else {
				state.StartedAtNS -= int64(skillSessionTTL*time.Second + time.Nanosecond)
			}
			data, err := common.Marshal(state)
			require.NoError(t, err)
			if expiredClock != "cached" {
				numberlinkStarts.Delete(numberlinkKey(session))
			}
			require.NoError(t, env.db.Model(session).Updates(map[string]any{"created_at": session.CreatedAt, "state": string(data)}).Error)
			assert.Nil(t, player.ok(http.MethodGet, numberlinkPath+"/state", nil)["session"], expiredClock)
			time.Sleep(180 * time.Second)
			assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameSessionExpired), player.fails(http.MethodPost, numberlinkFinish, body))
			assert.Zero(t, player.balance())
		}
	})
}
