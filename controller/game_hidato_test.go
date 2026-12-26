package controller

import (
	"encoding/json"
	"fmt"
	"maps"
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
	"github.com/QuantumNous/new-api/pkg/hidato"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

const hidatoPath = "/api/game/hidato"
const hidatoFinish = hidatoPath + "/finish"
const hidatoSubmit = hidatoPath + "/submit"

func hidatoEnv(t *testing.T) *gameTestEnv {
	t.Helper()
	require.NoError(t, i18n.Init())
	return newGameTestEnv(t, gameSetting(func(s *operation_setting.GameSetting) {
		s.Hidato.Enabled = true
	}))
}

func hidatoAnswer(t *testing.T, player *gamePlayer, level int) map[string]any {
	t.Helper()
	view := player.ok(http.MethodPost, hidatoPath+"/start", map[string]int{"level": level})
	id := int(view["session_id"].(float64))
	session, err := model.GetUserGameSession(player.user.Id, gameHidato, id)
	require.NoError(t, err)
	_, grid, err := hidato.Generate(level, uint32(session.Seed))
	require.NoError(t, err)
	return map[string]any{"session_id": id, "grid": grid}
}

func TestGameHidatoDisabled(t *testing.T) {
	require.NoError(t, i18n.Init())
	player := newGameTestEnv(t, gameSetting(nil)).player(0, gameTestIpA)
	player.fails(http.MethodGet, hidatoPath, nil)
	player.fails(http.MethodGet, hidatoPath+"/state", nil)
	player.fails(http.MethodPost, hidatoSubmit, nil)
	player.fails(http.MethodPost, hidatoFinish, nil)
	assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGamePlayDisabled), player.fails(http.MethodPost, hidatoPath+"/start", map[string]int{"level": 1}))
}

func TestGameHidatoPublicCluesOnly(t *testing.T) {
	p := hidatoEnv(t).player(0, gameTestIpA)
	info := p.ok(http.MethodGet, hidatoPath, nil)
	assert.Equal(t, "skill", info["kind"])
	assert.ElementsMatch(t, []string{"key", "kind", "enabled", "balance", "symbol", "play_turnstile", "game_day", "server_time", "day_ends_at", "best_score", "progress", "rule", "free_daily_limit", "levels"}, slices.Collect(maps.Keys(info)))
	assert.Equal(t, []any{map[string]any{"level": 1.0, "size": 5.0}, map[string]any{"level": 2.0, "size": 6.0}, map[string]any{"level": 3.0, "size": 7.0}}, info["levels"])
	for level := 1; level <= 3; level++ {
		board := p.ok(http.MethodPost, hidatoPath+"/start", map[string]int{"level": level})
		assert.Equal(t, level, int(board["level"].(float64)))
		assert.ElementsMatch(t, []string{"level", "size", "session_id", "clues"}, slices.Collect(maps.Keys(board)))
		res := p.send(http.MethodGet, hidatoPath+"/state", nil)
		require.Equal(t, http.StatusOK, res.Code)
		assert.Equal(t, "no-store", res.Header().Get("Cache-Control"))
		var response map[string]any
		require.NoError(t, common.Unmarshal(res.Body.Bytes(), &response))
		require.Equal(t, true, response["success"])
		assert.Equal(t, map[string]any{"session": board}, response["data"])
		session, err := model.GetPlayingGameSession(p.user.Id, gameHidato)
		require.NoError(t, err)
		var stored map[string]json.RawMessage
		require.NoError(t, common.UnmarshalJsonStr(session.State, &stored))
		assert.ElementsMatch(t, []string{"level", "size", "clues", "started_at_ns", "clock_origin_ns", "clock_offset_ns"}, slices.Collect(maps.Keys(stored)))
		puzzle, _, err := hidato.Generate(level, uint32(session.Seed))
		require.NoError(t, err)
		expected, err := common.Marshal(puzzle.Clues)
		require.NoError(t, err)
		assert.JSONEq(t, string(expected), string(stored["clues"]))
		actual, err := common.Marshal(board["clues"])
		require.NoError(t, err)
		assert.JSONEq(t, string(expected), string(actual))
	}
}

func rejectHidatoJSON(t *testing.T, p *gamePlayer, path, raw, message string) {
	t.Helper()
	req := httptest.NewRequest(http.MethodPost, hidatoPath+path, strings.NewReader(raw))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("New-Api-User", strconv.Itoa(p.user.Id))
	req.Header.Set("X-Forwarded-For", p.ip)
	for _, cookie := range p.cookies {
		req.AddCookie(cookie)
	}
	rec := httptest.NewRecorder()
	p.env.router.ServeHTTP(rec, req)
	require.Equal(t, http.StatusOK, rec.Code)
	assert.Equal(t, "no-store", rec.Header().Get("Cache-Control"))
	var response map[string]any
	require.NoError(t, common.Unmarshal(rec.Body.Bytes(), &response))
	assert.Equal(t, false, response["success"], raw)
	assert.Equal(t, message, response["message"], raw)
	assert.Nil(t, response["data"], raw)
}

func TestGameHidatoStrictJSON(t *testing.T) {
	env := hidatoEnv(t)
	p := env.player(0, gameTestIpA)
	invalidStart := i18n.Translate(i18n.DefaultLang, i18n.MsgInvalidParams)
	for _, raw := range []string{
		"null", "{}", `{"level":null}`, `{"level":-0}`, `{"level":0}`, `{"level":4}`,
		`{"level":1.0}`, `{"level":1e0}`, `{"le\u0076el":1,"level":2}`, `{"level":1.5}`, `{"level":"1"}`, `{"Level":1}`, `{"level":1,"level":2}`,
		`{"level":1,"seed":0}`, `{"level":1}{}`, `{"level":1}` + strings.Repeat(" ", gameRequestMaxBytes),
	} {
		rejectHidatoJSON(t, p, "/start", raw, invalidStart)
	}

	synctest.Test(t, func(t *testing.T) {
		answer := hidatoAnswer(t, p, 1)
		time.Sleep(25 * time.Second)
		grid, err := common.Marshal(answer["grid"])
		require.NoError(t, err)
		prefix := fmt.Sprintf(`{"session_id":%d,`, answer["session_id"])
		wire := prefix + `"grid":` + string(grid) + "}"
		invalid := i18n.Translate(i18n.DefaultLang, i18n.MsgGameReplayInvalid)
		for _, raw := range []string{
			wire + "{}", wire + "x", wire[:len(wire)-1] + `,"seed":0}`,
			strings.Replace(wire, `"grid":`, `"gri\u0064":[],"grid":`, 1),
			strings.Replace(wire, `"grid":`, `"grid":null,"grid":`, 1),
			strings.Replace(wire, `"grid":`, `"size":5,"grid":`, 1),
			strings.Replace(wire, `"session_id":`, `"session_id":1,"session_id":`, 1),
		} {
			rejectHidatoJSON(t, p, "/finish", raw, invalid)
		}
		_, wrongSize, err := hidato.Generate(2, 0)
		require.NoError(t, err)
		wrong, err := common.Marshal(wrongSize)
		require.NoError(t, err)
		for _, invalidGrid := range []string{string(wrong), "null", "[]", "[null]", "[[1]]", strings.Replace(string(grid), "[[", "[[1,", 1)} {
			rejectHidatoJSON(t, p, "/submit", prefix+`"grid":`+invalidGrid+"}", invalid)
		}
		time.Sleep(time.Minute + time.Nanosecond)
		for _, id := range []string{"null", "-0", "1e0", "1.0", `"1"`, "18446744073709551616"} {
			rejectHidatoJSON(t, p, "/submit", `{"session_id":`+id+`,"grid":`+string(grid)+"}", invalid)
		}
		first := strconv.Itoa(answer["grid"].([][]int)[0][0])
		for _, cell := range []string{"null", "false", "0", "26", "-1", first + ".0", first + "e0", "-0", strconv.Quote(first), "{}"} {
			raw := prefix + `"grid":` + strings.Replace(string(grid), first, cell, 1) + "}"
			rejectHidatoJSON(t, p, "/submit", raw, invalid)
		}
		assert.EqualValues(t, 1, p.ok(http.MethodPost, hidatoFinish, answer)["score"])
	})
}

func TestGameHidatoTimeAndReceipt(t *testing.T) {
	for _, tc := range []struct {
		level, seconds, reward int
		restart                bool
	}{
		{1, 25, 0, false}, {2, 36, 0, true}, {3, 49, 0, false},
		{2, 179, 0, false}, {3, 179, 0, true}, {2, 180, 1, true},
	} {
		t.Run(fmt.Sprintf("%d/%d", tc.level, tc.seconds), func(t *testing.T) {
			env := hidatoEnv(t)
			synctest.Test(t, func(t *testing.T) {
				p := env.player(0, gameTestIpA)
				time.Sleep(875 * time.Millisecond)
				body := hidatoAnswer(t, p, tc.level)
				session, err := model.GetLatestGameSession(p.user.Id, gameHidato)
				require.NoError(t, err)
				require.NotNil(t, session)
				var state hidatoState
				require.True(t, state.load(session))
				if tc.restart {
					// Simulate a process restart and a wall clock in the next second.
					hidatoStarts.Delete(hidatoSessionKey(session))
					state.ClockOriginNS, state.ClockOffset = 0, 0
					state.StartedAtNS += int64(250 * time.Millisecond)
					time.Sleep(250 * time.Millisecond)
				} else {
					if tc.level == 3 {
						hidatoStarts.Delete(hidatoSessionKey(session))
					}
					state.StartedAtNS -= int64(time.Hour)
				}
				raw, err := common.Marshal(state)
				require.NoError(t, err)
				require.NoError(t, env.db.Model(session).Update("state", string(raw)).Error)
				if tc.seconds == state.Size*state.Size {
					time.Sleep(time.Duration(tc.seconds)*time.Second - time.Nanosecond)
					assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameReplayInvalid), p.fails(http.MethodPost, hidatoFinish, body))
					time.Sleep(time.Nanosecond)
				} else if tc.seconds == 179 && tc.restart {
					time.Sleep(180*time.Second - time.Nanosecond)
				} else {
					time.Sleep(time.Duration(tc.seconds) * time.Second)
				}
				first := p.ok(http.MethodPost, hidatoSubmit, body)
				assert.ElementsMatch(t, []string{"session_id", "score", "reward", "balance", "best_score", "limited_by", "progress", "rule", "free_daily_limit"}, slices.Collect(maps.Keys(first)))
				assert.ElementsMatch(t, []string{"daily_rewards", "min_seconds_per_coin", "tiers"}, slices.Collect(maps.Keys(first["rule"].(map[string]any))))
				progress := first["progress"].(map[string]any)
				assert.ElementsMatch(t, []string{"plays_today", "rewards_today", "ip_rewards_today", "earned_today", "free_earned_today", "ip_free_earned_today", "seconds_today", "pending_reward"}, slices.Collect(maps.Keys(progress)))
				assert.EqualValues(t, tc.seconds, progress["seconds_today"])
				assert.EqualValues(t, tc.reward, first["reward"])
				assert.EqualValues(t, tc.level, first["score"])
				assert.Nil(t, p.ok(http.MethodGet, hidatoPath+"/state", nil)["session"])
				time.Sleep(skillSessionTTL*time.Second + time.Nanosecond)
				next := hidatoAnswer(t, p, 1)
				assert.Equal(t, first, p.ok(http.MethodPost, hidatoFinish, body))
				assert.EqualValues(t, next["session_id"], p.ok(http.MethodGet, hidatoPath+"/state", nil)["session"].(map[string]any)["session_id"])
				assert.EqualValues(t, tc.reward, p.balance())
			})
		})
	}
}

func TestGameHidatoExpiryDuringSettlement(t *testing.T) {
	env := hidatoEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		other := env.player(0, gameTestIpB)
		time.Sleep(375 * time.Millisecond)
		body := hidatoAnswer(t, p, 2)
		atLimit := hidatoAnswer(t, other, 2)
		assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameSessionNotFound), other.fails(http.MethodPost, hidatoFinish, body))
		time.Sleep(skillSessionTTL * time.Second)
		assert.NotNil(t, p.ok(http.MethodGet, hidatoPath+"/state", nil)["session"])
		receipt := other.ok(http.MethodPost, hidatoFinish, atLimit)
		assert.EqualValues(t, 1, receipt["reward"])
		assert.EqualValues(t, 36*30, receipt["progress"].(map[string]any)["seconds_today"])
		// Simulate a wallet/log lock becoming available just after the TTL.
		require.NoError(t, env.db.Callback().Create().Before("gorm:create").Register("hidato:delay-log", func(tx *gorm.DB) {
			if _, ok := tx.Statement.Dest.(*model.GameCoinLog); ok {
				time.Sleep(time.Nanosecond)
			}
		}))
		expired := i18n.Translate(i18n.DefaultLang, i18n.MsgGameSessionExpired)
		assert.Equal(t, expired, p.fails(http.MethodPost, hidatoSubmit, body))
		assert.Nil(t, p.ok(http.MethodGet, hidatoPath+"/state", nil)["session"])
		assert.Equal(t, expired, p.fails(http.MethodPost, hidatoFinish, body))
		assert.Zero(t, p.balance())
		unchanged, err := model.GetLatestGameSession(p.user.Id, gameHidato)
		require.NoError(t, err)
		require.NotNil(t, unchanged)
		assert.Equal(t, model.GameSessionStatusPlaying, unchanged.Status)
		assert.Empty(t, unchanged.Detail)
		assert.NotContains(t, unchanged.State, `"grid"`)
		assert.Zero(t, p.ok(http.MethodGet, hidatoPath, nil)["progress"].(map[string]any)["plays_today"])
		var count int64
		require.NoError(t, env.db.Model(&model.GameCoinLog{}).Where("user_id = ?", p.user.Id).Count(&count).Error)
		assert.Zero(t, count)
	})
}

func TestGameHidatoConcurrentStarts(t *testing.T) {
	env := hidatoEnv(t)
	gameTestWAL(t, env)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		var responses [8]map[string]any
		var wg sync.WaitGroup
		start := make(chan struct{})
		for i := range responses {
			wg.Go(func() {
				<-start
				responses[i] = p.call(http.MethodPost, hidatoPath+"/start", map[string]int{"level": 2})
			})
		}
		close(start)
		wg.Wait()
		boards := map[int]map[string]any{}
		for _, res := range responses {
			require.Equal(t, true, res["success"], res["message"])
			data := res["data"].(map[string]any)
			boards[int(data["session_id"].(float64))] = data
		}
		require.Len(t, boards, 8)
		session, err := model.GetLatestGameSession(p.user.Id, gameHidato)
		require.NoError(t, err)
		require.NotNil(t, session)
		assert.Equal(t, boards[session.Id], p.ok(http.MethodGet, hidatoPath+"/state", nil)["session"])
		_, grid, err := hidato.Generate(2, uint32(session.Seed))
		require.NoError(t, err)
		old := map[string]any{"session_id": session.Id, "grid": grid}
		// Reproduce a second committed playing row surviving a concurrent start.
		session.Id = 0
		require.NoError(t, env.db.Create(session).Error)
		time.Sleep(180 * time.Second)
		missing := i18n.Translate(i18n.DefaultLang, i18n.MsgGameSessionNotFound)
		assert.Equal(t, missing, p.fails(http.MethodPost, hidatoSubmit, old))
		assert.EqualValues(t, 1, p.ok(http.MethodPost, hidatoFinish, map[string]any{"session_id": session.Id, "grid": grid})["reward"])
		assert.Nil(t, p.ok(http.MethodGet, hidatoPath+"/state", nil)["session"])
		assert.Equal(t, missing, p.fails(http.MethodPost, hidatoFinish, old))
		assert.Equal(t, 1.0, p.balance())
	})
}

func TestGameHidatoConcurrentFinishCreditsOnce(t *testing.T) {
	for _, mixed := range []bool{false, true} {
		t.Run(fmt.Sprintf("mixed=%t", mixed), func(t *testing.T) {
			env := hidatoEnv(t)
			gameTestWAL(t, env)
			synctest.Test(t, func(t *testing.T) {
				p := env.player(0, gameTestIpA)
				board, grid, err := hidato.Generate(2, 0)
				require.NoError(t, err)
				alternate := slices.Clone(grid)
				alternate[0] = slices.Clone(grid[0])
				alternate[0][3], alternate[0][4] = grid[0][4], grid[0][3]
				require.True(t, hidato.Verify(board, alternate))
				raw, err := common.Marshal(hidatoState{Puzzle: board, StartedAtNS: time.Now().UnixNano()})
				require.NoError(t, err)
				session, err := model.CreateGameSession(p.user.Id, gameHidato, 0, string(raw))
				require.NoError(t, err)
				time.Sleep(180 * time.Second)
				var responses [8]map[string]any
				var wg sync.WaitGroup
				start := make(chan struct{})
				for i := range responses {
					answer := alternate
					if mixed && i%2 == 1 {
						answer = grid
					}
					wg.Go(func() {
						<-start
						responses[i] = p.call(http.MethodPost, []string{hidatoFinish, hidatoSubmit}[i%2], map[string]any{"session_id": session.Id, "grid": answer})
					})
				}
				close(start)
				wg.Wait()
				stored, err := model.GetLatestGameSession(p.user.Id, gameHidato)
				require.NoError(t, err)
				var state hidatoState
				require.True(t, state.load(stored))
				require.Equal(t, model.GameSessionStatusFinished, stored.Status)
				wonAlternate := slices.Equal(state.Grid[0], alternate[0])
				if !mixed {
					require.True(t, wonAlternate)
				}
				receipt := p.ok(http.MethodPost, hidatoFinish, map[string]any{"session_id": session.Id, "grid": state.Grid})
				loser := alternate
				if wonAlternate {
					loser = grid
				}
				invalid := i18n.Translate(i18n.DefaultLang, i18n.MsgGameReplayInvalid)
				assert.Equal(t, invalid, p.fails(http.MethodPost, hidatoSubmit, map[string]any{"session_id": session.Id, "grid": loser}))
				for i, res := range responses {
					if !mixed || (i%2 == 0) == wonAlternate {
						assert.Equal(t, receipt, res["data"], res["message"])
					} else {
						assert.Equal(t, false, res["success"])
						assert.Equal(t, invalid, res["message"])
					}
				}
				assert.EqualValues(t, 1, receipt["progress"].(map[string]any)["plays_today"])
				assert.Equal(t, 1.0, p.balance())
				var count int64
				require.NoError(t, env.db.Model(&model.GameCoinLog{}).Where("user_id = ? AND type = ?", p.user.Id, model.GameCoinLogTypeGameReward).Count(&count).Error)
				assert.EqualValues(t, 1, count)
			})
		})
	}
}
