package controller

import (
	"database/sql"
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
	"github.com/QuantumNous/new-api/pkg/starbattle"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const starBattlePath = "/api/game/starbattle"
const starBattleFinish = starBattlePath + "/finish"
const starBattleSubmit = starBattlePath + "/submit"

func starBattleEnv(t *testing.T) *gameTestEnv {
	t.Helper()
	require.NoError(t, i18n.Init())
	return newGameTestEnv(t, gameSetting(func(s *operation_setting.GameSetting) {
		s.StarBattle.Enabled = true
	}))
}

func starBattleAnswer(t *testing.T, player *gamePlayer, level int) map[string]any {
	t.Helper()
	view := player.ok(http.MethodPost, starBattlePath+"/start", map[string]int{"level": level})
	id := int(view["session_id"].(float64))
	session, err := model.GetUserGameSession(player.user.Id, gameStarBattle, id)
	require.NoError(t, err)
	_, grid, err := starbattle.Generate(level, uint32(session.Seed))
	require.NoError(t, err)
	return map[string]any{"session_id": id, "grid": grid}
}

func TestGameStarBattleDisabled(t *testing.T) {
	require.NoError(t, i18n.Init())
	player := newGameTestEnv(t, gameSetting(nil)).player(0, gameTestIpA)
	player.fails(http.MethodGet, starBattlePath, nil)
	player.fails(http.MethodGet, starBattlePath+"/state", nil)
	player.fails(http.MethodPost, starBattleSubmit, nil)
	player.fails(http.MethodPost, starBattlePath+"/start", map[string]int{"level": 1})
	assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGamePlayDisabled), player.fails(http.MethodPost, starBattleFinish, nil))
}

func TestStarBattlePublicCluesOnly(t *testing.T) {
	p := starBattleEnv(t).player(0, gameTestIpA)
	info := p.ok(http.MethodGet, starBattlePath, nil)
	assert.Equal(t, "skill", info["kind"])
	assert.Equal(t, []any{
		map[string]any{"level": 1.0, "size": 6.0, "stars_per_unit": 1.0},
		map[string]any{"level": 2.0, "size": 7.0, "stars_per_unit": 1.0},
		map[string]any{"level": 3.0, "size": 9.0, "stars_per_unit": 2.0},
	}, info["levels"])
	assert.EqualValues(t, 180, info["rule"].(map[string]any)["min_seconds_per_coin"])
	assert.Nil(t, p.ok(http.MethodGet, starBattlePath+"/state", nil)["session"])
	for d := 1; d <= 3; d++ {
		start := p.send(http.MethodPost, starBattlePath+"/start", map[string]int{"level": d})
		session, err := model.GetPlayingGameSession(p.user.Id, gameStarBattle)
		require.NoError(t, err)
		require.NotNil(t, session)
		board, grid, err := starbattle.Generate(d, uint32(session.Seed))
		require.NoError(t, err)
		visible := map[string]any{
			"session_id": session.Id, "size": board.Size, "regions": board.Regions,
			"level": d, "stars_per_unit": board.StarsPerUnit,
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
		state := p.send(http.MethodGet, starBattlePath+"/state", nil)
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
func rejectStarBattleJSON(t *testing.T, p *gamePlayer, path, raw, message string) {
	t.Helper()
	req := httptest.NewRequest(http.MethodPost, starBattlePath+path, strings.NewReader(raw))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("New-Api-User", strconv.Itoa(p.user.Id))
	req.Header.Set("X-Forwarded-For", p.ip)
	for _, cookie := range p.cookies {
		req.AddCookie(cookie)
	}
	rec := httptest.NewRecorder()
	p.env.router.ServeHTTP(rec, req)
	var result map[string]any
	require.NoError(t, common.Unmarshal(rec.Body.Bytes(), &result))
	assert.Nil(t, result["data"], raw)
	require.Equal(t, false, result["success"], raw)
	assert.Equal(t, message, result["message"], raw)
}

func TestStarBattleStrictRequests(t *testing.T) {
	env := starBattleEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		for _, raw := range []string{
			"null", "{}", `{"level":null}`, `{"level":0}`, `{"level":4}`, `{"level":1.5}`,
			`{"level":"2"}`, `{"Level":2}`, `{"level":1,"level":2}`, `{"le\u0076el":1,"level":2}`,
			`{"level":2,"seed":42}`, `{"level":2}{}`, `{"level":2}` + strings.Repeat(" ", gameRequestMaxBytes),
		} {
			rejectStarBattleJSON(t, p, "/start", raw, i18n.Translate(i18n.DefaultLang, i18n.MsgInvalidParams))
		}
		body := starBattleAnswer(t, p, 3)
		time.Sleep(180 * time.Second)
		grid := body["grid"].([][]int)
		data, err := common.Marshal(grid)
		require.NoError(t, err)
		prefix := fmt.Sprintf(`{"session_id":%d,`, body["session_id"])
		wire := prefix + `"grid":` + string(data) + "}"
		invalid := i18n.Translate(i18n.DefaultLang, i18n.MsgGameReplayInvalid)
		for _, raw := range []string{
			wire + "{}", wire + "x", wire + "\x00", wire + strings.Repeat(" ", gameRequestMaxBytes), wire[:len(wire)-2],
			prefix + `"grid":null}`, prefix + `"grid":[null]}`, prefix + `"grid":[]}`,
			strings.Replace(wire, `"grid":`, `"gri\u0064":[],"grid":`, 1),
			strings.Replace(wire, `"grid":`, `"grid":[],"Grid":`, 1),
			strings.Replace(wire, `"grid":`, `"grid":[],"grid":`, 1),
			strings.Replace(wire, `"session_id":`, `"session_id":1,"session_id":`, 1),
			strings.Replace(wire, `"grid":`, `"level":2,"level":2,"grid":`, 1),
			strings.Replace(wire, `"grid":`, `"size":6,"size":6,"grid":`, 1),
			strings.Replace(wire, `"grid":`, `"level":1,"grid":`, 1),
			strings.Replace(wire, `"grid":`, `"size":5,"grid":`, 1),
			strings.Replace(wire, `"grid":`, `"regions":[],"grid":`, 1),
			strings.Replace(wire, `"grid":`, `"elapsed":999,"grid":`, 1),
		} {
			rejectStarBattleJSON(t, p, "/finish", raw, invalid)
		}
		time.Sleep(61 * time.Second)
		for _, extra := range []string{
			`"level":null`, `"size":null`, `"size":6.0`, `"level":2e0`,
			`"session_\u0069d":1`, `"Grid":null`, `"solution":[]`, `"seed":0`,
		} {
			rejectStarBattleJSON(t, p, "/submit", wire[:len(wire)-1]+","+extra+"}", invalid)
		}
		for _, id := range []string{"null", "0", "-0", "-1", "1.5", "18446744073709551616"} {
			rejectStarBattleJSON(t, p, "/submit", `{"session_id":`+id+`,"grid":`+string(data)+"}", invalid)
		}
		time.Sleep(61 * time.Second)
		for _, cell := range []string{"null", "false", "2", "-1", "-0", "0.0", "0e0", "0.5", `"0"`, "{}", "[0]"} {
			// Replacing a zero with null must not decode back to a winning zero.
			raw := prefix + `"grid":` + strings.Replace(string(data), "0", cell, 1) + "}"
			rejectStarBattleJSON(t, p, "/finish", raw, invalid)
		}
		var stars [][2]int
		for r, row := range grid {
			for c, v := range row {
				if v == 1 {
					stars = append(stars, [2]int{r, c})
				}
			}
		}
		pairs, err := common.Marshal(stars)
		require.NoError(t, err)
		starWire := prefix + `"stars":` + string(pairs) + "}"
		for _, bad := range []string{"-0", "null", "0.0", "0e0", "-1", "9", "false", `"0"`, "0,0"} {
			rejectStarBattleJSON(t, p, "/submit", prefix+`"stars":`+strings.Replace(string(pairs), "0", bad, 1)+"}", invalid)
		}
		time.Sleep(61 * time.Second)
		for _, raw := range []string{
			starWire + "null",
			prefix + `"stars":` + string(pairs) + `,"grid":` + string(data) + "}",
			prefix + `"stars":null}`, prefix + `"stars":[]}`,
			prefix + `"stars":null,"sta\u0072s":` + string(pairs) + "}",
			prefix + `"stars":` + strings.Replace(string(pairs), ",0]", ",9]", 1) + "}",
		} {
			rejectStarBattleJSON(t, p, "/finish", raw, invalid)
		}
		for _, bad := range []any{stars[:17], append(stars, stars[0]), append(stars[:17:17], stars[0]), grid} {
			assert.Equal(t, invalid, p.fails(http.MethodPost, starBattleSubmit, map[string]any{"session_id": body["session_id"], "stars": bad}))
		}
		for _, bad := range []any{nil, grid[:8], append(grid, grid[0]), grid[0], append([][]int{grid[0][:8]}, grid[1:]...)} {
			assert.Equal(t, invalid, p.fails(http.MethodPost, starBattleFinish, map[string]any{"session_id": body["session_id"], "grid": bad}))
		}
		assert.Zero(t, p.balance())
		assert.NotNil(t, p.ok(http.MethodGet, starBattlePath+"/state", nil)["session"])
		receipt := p.ok(http.MethodPost, starBattleSubmit, map[string]any{"session_id": body["session_id"], "stars": stars})
		assert.EqualValues(t, 1, receipt["reward"])
		assert.Equal(t, receipt, p.ok(http.MethodPost, starBattleFinish, body))
		assert.Nil(t, p.ok(http.MethodGet, starBattlePath+"/state", nil)["session"])
		rejectStarBattleJSON(t, p, "/finish", prefix+`"grid":`+strings.Replace(string(data), "0", "null", 1)+"}", invalid)
	})
}

func TestStarBattleServerClock(t *testing.T) {
	env := starBattleEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		time.Sleep(900 * time.Millisecond)
		for i, minTime := range []time.Duration{6 * time.Second, 7 * time.Second, 18 * time.Second} {
			body := starBattleAnswer(t, p, i+1)
			time.Sleep(minTime - time.Nanosecond)
			assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameReplayInvalid), p.fails(http.MethodPost, starBattleFinish, body))
			time.Sleep(time.Nanosecond)
			got := p.ok(http.MethodPost, starBattleFinish, body)
			assert.EqualValues(t, i+1, got["score"])
			assert.Zero(t, got["reward"])
		}
		other := env.player(0, gameTestIpB)
		body := starBattleAnswer(t, other, 2)
		time.Sleep(180*time.Second - time.Nanosecond)
		got := other.ok(http.MethodPost, starBattleFinish, body)
		assert.Zero(t, got["reward"])
		assert.EqualValues(t, 179, got["progress"].(map[string]any)["seconds_today"])
		assert.Equal(t, model.GameRewardLimitedByTime, got["limited_by"])
		time.Sleep(time.Second)
		assert.Equal(t, got, other.ok(http.MethodPost, starBattleFinish, body))
		assert.Zero(t, other.balance())
	})
}

func TestStarBattleSubmitReceiptIsPublicEvenAfterExpiry(t *testing.T) {
	env := starBattleEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		time.Sleep(987 * time.Millisecond)
		body := starBattleAnswer(t, p, 2)
		time.Sleep(180 * time.Second)
		first := p.send(http.MethodPost, starBattleSubmit, body)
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
		assert.Equal(t, data, p.ok(http.MethodPost, starBattleFinish, body))
		body["grid"].([][]int)[0][0] ^= 1
		assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameReplayInvalid), p.fails(http.MethodPost, starBattleSubmit, body))
		assert.Equal(t, 1.0, p.balance())
	})
}

func TestStarBattleUnstartedSupersededAndExpired(t *testing.T) {
	env := starBattleEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p, other := env.player(0, gameTestIpA), env.player(0, gameTestIpB)
		missing := i18n.Translate(i18n.DefaultLang, i18n.MsgGameSessionNotFound)
		_, grid, err := starbattle.Generate(1, 42)
		require.NoError(t, err)
		assert.Equal(t, missing, p.fails(http.MethodPost, starBattleFinish, map[string]any{"session_id": 1, "grid": grid}))
		old := starBattleAnswer(t, p, 1)
		current := starBattleAnswer(t, p, 2)
		atLimit := starBattleAnswer(t, other, 1)
		time.Sleep(skillSessionTTL * time.Second)
		assert.Equal(t, missing, p.fails(http.MethodPost, starBattleFinish, old))
		assert.Equal(t, missing, other.fails(http.MethodPost, starBattleFinish, current))
		got := other.ok(http.MethodPost, starBattleFinish, atLimit)
		assert.EqualValues(t, 180, got["progress"].(map[string]any)["seconds_today"])
		assert.NotNil(t, p.ok(http.MethodGet, starBattlePath+"/state", nil)["session"])
		time.Sleep(time.Nanosecond)
		assert.Nil(t, p.ok(http.MethodGet, starBattlePath+"/state", nil)["session"])
		assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameSessionExpired), p.fails(http.MethodPost, starBattleFinish, current))
		assert.Zero(t, p.balance())
	})
}

func TestStarBattleConcurrentSettlement(t *testing.T) {
	for _, scenario := range []string{"same", "alternate", "mixed"} {
		t.Run(scenario, func(t *testing.T) {
			env := starBattleEnv(t)
			// Give every request an independent WAL connection. Configure the
			// busy timeout on each connection before releasing it to the pool.
			db, err := env.db.DB()
			require.NoError(t, err)
			db.SetMaxOpenConns(8)
			db.SetMaxIdleConns(8)
			require.NoError(t, env.db.Exec("PRAGMA journal_mode = WAL").Error)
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
			synctest.Test(t, func(t *testing.T) {
				player := env.player(0, gameTestIpA)
				board, grid, err := starbattle.Generate(3, 6)
				require.NoError(t, err)
				_, alternate, err := starbattle.Generate(3, 0)
				require.NoError(t, err)
				require.NotEqual(t, grid, alternate)
				require.True(t, starbattle.Verify(board, alternate))
				_, wrong, err := starbattle.Generate(3, 42)
				require.NoError(t, err)
				require.False(t, starbattle.Verify(board, wrong))
				state, err := common.Marshal(starBattleState{Puzzle: board, StartedAtNS: time.Now().UnixNano()})
				require.NoError(t, err)
				session, err := model.CreateGameSession(player.user.Id, gameStarBattle, 6, string(state))
				require.NoError(t, err)
				time.Sleep(180 * time.Second)
				var receipt map[string]any
				for range 2 {
					var responses [8]map[string]any
					var wg sync.WaitGroup
					start := make(chan struct{})
					for i := range responses {
						wg.Go(func() {
							<-start
							path := []string{starBattleSubmit, starBattleFinish}[i%2]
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
				next := starBattleAnswer(t, player, 2)
				// An older finished game still has a receipt, but no authority to
				// change the new round or award additional play time.
				assert.Equal(t, receipt, player.ok(http.MethodPost, starBattleSubmit, map[string]any{"session_id": session.Id, "grid": alternate}))
				active := player.ok(http.MethodGet, starBattlePath+"/state", nil)["session"].(map[string]any)
				assert.EqualValues(t, next["session_id"], active["session_id"])
				time.Sleep(180 * time.Second)
				second := player.ok(http.MethodPost, starBattleFinish, next)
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

func TestStarBattleOlderConcurrentStartCannotResumeAfterNewerFinish(t *testing.T) {
	env := starBattleEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		old := starBattleAnswer(t, p, 2)
		// Two concurrent inserts can both survive the delete of the previous
		// playing session. Reproduce the committed rows without timing the DB.
		newer, err := model.GetPlayingGameSession(p.user.Id, gameStarBattle)
		require.NoError(t, err)
		require.NotNil(t, newer)
		newer.Id = 0
		require.NoError(t, env.db.Create(newer).Error)
		require.Greater(t, newer.Id, old["session_id"].(int))
		active := p.ok(http.MethodGet, starBattlePath+"/state", nil)["session"].(map[string]any)
		assert.EqualValues(t, newer.Id, active["session_id"])
		time.Sleep(179 * time.Second)
		assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameSessionNotFound), p.fails(http.MethodPost, starBattleFinish, old))
		receipt := p.ok(http.MethodPost, starBattleSubmit, map[string]any{"session_id": newer.Id, "grid": old["grid"]})
		assert.EqualValues(t, 179, receipt["progress"].(map[string]any)["seconds_today"])
		assert.Zero(t, receipt["reward"])
		time.Sleep(time.Second)
		assert.Nil(t, p.ok(http.MethodGet, starBattlePath+"/state", nil)["session"])
		assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameSessionNotFound), p.fails(http.MethodPost, starBattleSubmit, old))
		assert.Zero(t, p.balance())
	})
}

func TestStarBattleClockOriginAndRestart(t *testing.T) {
	env := starBattleEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		for _, restart := range []bool{false, true} {
			time.Sleep(875 * time.Millisecond)
			body := starBattleAnswer(t, p, 2)
			session, err := model.GetLatestGameSession(p.user.Id, gameStarBattle)
			require.NoError(t, err)
			require.NotNil(t, session)
			var state starBattleState
			require.NoError(t, common.UnmarshalJsonStr(session.State, &state))
			if restart {
				// An old process offset must not contribute any play time.
				state.ClockOriginNS++
				state.ClockOffset -= time.Hour
			} else {
				// A wall clock jump in this process must not add time.
				state.StartedAtNS -= int64(time.Hour)
				session.CreatedAt -= 3600
			}
			updated, err := common.Marshal(state)
			require.NoError(t, err)
			require.NoError(t, env.db.Model(session).Updates(map[string]any{"state": string(updated), "created_at": session.CreatedAt}).Error)
			time.Sleep(7*time.Second - time.Nanosecond)
			assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameReplayInvalid), p.fails(http.MethodPost, starBattleSubmit, body))
			time.Sleep(time.Nanosecond)
			assert.EqualValues(t, 2, p.ok(http.MethodPost, starBattleFinish, body)["score"])
		}
	})
}
