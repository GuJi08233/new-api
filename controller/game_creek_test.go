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
	"github.com/QuantumNous/new-api/pkg/creek"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

const creekPath = "/api/game/creek"
const creekFinish = creekPath + "/finish"
const creekSubmit = creekPath + "/submit"

func creekEnv(t *testing.T) *gameTestEnv {
	t.Helper()
	require.NoError(t, i18n.Init())
	return newGameTestEnv(t, gameSetting(func(s *operation_setting.GameSetting) {
		s.Creek.Enabled = true
	}))
}

func creekAnswer(t *testing.T, player *gamePlayer, level int) map[string]any {
	t.Helper()
	view := player.ok(http.MethodPost, creekPath+"/start", map[string]int{"level": level})
	id := int(view["session_id"].(float64))
	session, err := model.GetUserGameSession(player.user.Id, gameCreek, id)
	require.NoError(t, err)
	_, grid, err := creek.Generate(level, uint32(session.Seed))
	require.NoError(t, err)
	return map[string]any{"session_id": id, "grid": grid}
}

func TestGameCreekDisabled(t *testing.T) {
	require.NoError(t, i18n.Init())
	player := newGameTestEnv(t, gameSetting(nil)).player(0, gameTestIpA)
	player.fails(http.MethodGet, creekPath, nil)
	player.fails(http.MethodGet, creekPath+"/state", nil)
	player.fails(http.MethodPost, creekSubmit, nil)
	player.fails(http.MethodPost, creekFinish, nil)
	assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGamePlayDisabled), player.fails(http.MethodPost, creekPath+"/start", map[string]int{"level": 1}))
}

func TestGameCreekPublicCluesOnly(t *testing.T) {
	p := creekEnv(t).player(0, gameTestIpA)
	info := p.ok(http.MethodGet, creekPath, nil)
	assert.Equal(t, "skill", info["kind"])
	assert.ElementsMatch(t, []string{"key", "kind", "enabled", "balance", "symbol", "play_turnstile", "game_day", "server_time", "day_ends_at", "best_score", "progress", "rule", "free_daily_limit", "levels"}, slices.Collect(maps.Keys(info)))
	assert.Equal(t, []any{map[string]any{"level": 1.0, "size": 5.0}, map[string]any{"level": 2.0, "size": 6.0}, map[string]any{"level": 3.0, "size": 7.0}}, info["levels"])
	for level := 1; level <= 3; level++ {
		board := p.ok(http.MethodPost, creekPath+"/start", map[string]int{"level": level})
		assert.EqualValues(t, level, board["level"])
		assert.EqualValues(t, level+4, board["size"])
		require.Len(t, board["clues"], level+5)
		for _, row := range board["clues"].([]any) {
			assert.Len(t, row, level+5)
		}
		assert.ElementsMatch(t, []string{"level", "size", "session_id", "clues"}, slices.Collect(maps.Keys(board)))
		state := p.ok(http.MethodGet, creekPath+"/state", nil)
		assert.Equal(t, map[string]any{"session": board}, state)
		session, err := model.GetPlayingGameSession(p.user.Id, gameCreek)
		require.NoError(t, err)
		var stored map[string]json.RawMessage
		require.NoError(t, common.UnmarshalJsonStr(session.State, &stored))
		assert.NotContains(t, stored, "solution")
		assert.NotContains(t, stored, "seed")
		assert.NotContains(t, stored, "grid")
	}
}

func rejectCreekJSON(t *testing.T, p *gamePlayer, path, raw, message string) {
	t.Helper()
	req := httptest.NewRequest(http.MethodPost, creekPath+path, strings.NewReader(raw))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("New-Api-User", strconv.Itoa(p.user.Id))
	req.Header.Set("X-Forwarded-For", p.ip)
	for _, cookie := range p.cookies {
		req.AddCookie(cookie)
	}
	rec := httptest.NewRecorder()
	p.env.router.ServeHTTP(rec, req)
	require.Equal(t, http.StatusOK, rec.Code, raw)
	var response map[string]any
	require.NoError(t, common.Unmarshal(rec.Body.Bytes(), &response))
	assert.Equal(t, false, response["success"], raw)
	assert.Equal(t, message, response["message"], raw)
	assert.Nil(t, response["data"], raw)
}

func TestGameCreekStrictJSON(t *testing.T) {
	env := creekEnv(t)
	p := env.player(0, gameTestIpA)
	invalidStart := i18n.Translate(i18n.DefaultLang, i18n.MsgInvalidParams)
	for _, raw := range []string{
		"null", "{}", `{"level":null}`, `{"level":-0}`, `{"level":0}`, `{"level":4}`,
		`{"level":1.0}`, `{"level":1e0}`, `{"le\u0076el":1,"level":2}`, `{"level":1.5}`, `{"level":"1"}`, `{"Level":1}`, `{"level":1,"level":2}`,
		`{"level":1,"seed":0}`, `{"level":1}{}`, `{"level":1}` + strings.Repeat(" ", gameRequestMaxBytes),
	} {
		rejectCreekJSON(t, p, "/start", raw, invalidStart)
	}

	synctest.Test(t, func(t *testing.T) {
		answer := creekAnswer(t, p, 1)
		time.Sleep(25 * time.Second)
		grid, err := common.Marshal(answer["grid"])
		require.NoError(t, err)
		prefix := fmt.Sprintf(`{"session_id":%d,`, answer["session_id"])
		wire := prefix + `"grid":` + string(grid) + "}"
		invalid := i18n.Translate(i18n.DefaultLang, i18n.MsgGameReplayInvalid)
		for _, raw := range []string{
			wire + "{}", wire + "x", wire + "\x00", wire + strings.Repeat(" ", gameRequestMaxBytes), wire[:len(wire)-1] + `,"seed":0}`,
			strings.Replace(wire, `"grid":`, `"gri\u0064":[],"grid":`, 1),
			strings.Replace(wire, `"grid":`, `"grid":null,"grid":`, 1),
			strings.Replace(wire, `"grid":`, `"size":5,"grid":`, 1),
			strings.Replace(wire, `"session_id":`, `"session_id":1,"session_id":`, 1),
		} {
			rejectCreekJSON(t, p, "/finish", raw, invalid)
		}
		_, wrongSize, err := creek.Generate(2, 0)
		require.NoError(t, err)
		wrong, err := common.Marshal(wrongSize)
		require.NoError(t, err)
		for _, invalidGrid := range []string{string(wrong), "null", "[]", "[null]", "[[1]]", strings.Replace(string(grid), "[[", "[[1,", 1)} {
			rejectCreekJSON(t, p, "/submit", prefix+`"grid":`+invalidGrid+"}", invalid)
		}

		// Both finish aliases share one play-rate window. Advance the virtual clock.
		time.Sleep(time.Minute + time.Nanosecond)
		for _, id := range []string{"null", "-0", "1e0", "1.0", `"1"`, "18446744073709551616"} {
			rejectCreekJSON(t, p, "/submit", `{"session_id":`+id+`,"grid":`+string(grid)+"}", invalid)
		}
		for _, cell := range []string{"null", "false", "2", "-1", "0.0", "0e0", "-0", `"1"`, "{}"} {
			raw := prefix + `"grid":` + strings.Replace(string(grid), "0", cell, 1) + "}"
			rejectCreekJSON(t, p, "/submit", raw, invalid)
		}
		assert.EqualValues(t, 1, p.ok(http.MethodPost, creekFinish, answer)["score"])
	})
}

func TestGameCreekCorruptSessionReturnsOneError(t *testing.T) {
	env := creekEnv(t)
	p := env.player(0, gameTestIpA)
	answer := creekAnswer(t, p, 1)
	require.NoError(t, env.db.Model(&model.GameSession{}).Where("id = ?", answer["session_id"]).Update("state", "{").Error)
	for _, res := range []*httptest.ResponseRecorder{
		p.send(http.MethodGet, creekPath+"/state", nil),
		p.send(http.MethodPost, creekFinish, answer),
	} {
		assert.Equal(t, "no-store", res.Header().Get("Cache-Control"))
		var body map[string]any
		require.NoError(t, common.Unmarshal(res.Body.Bytes(), &body))
		assert.Equal(t, false, body["success"])
		assert.Nil(t, body["data"])
	}
}

func TestGameCreekSettlementBoundaryAndReceiptWhitelist(t *testing.T) {
	for _, tc := range []struct {
		level, seconds, reward int
		restart                bool
	}{
		{1, 25, 0, false}, {2, 36, 0, true}, {3, 49, 0, false},
		{2, 179, 0, false}, {3, 179, 0, true}, {2, 180, 1, true},
	} {
		t.Run(fmt.Sprintf("%d/%d", tc.level, tc.seconds), func(t *testing.T) {
			env := creekEnv(t)
			synctest.Test(t, func(t *testing.T) {
				p := env.player(0, gameTestIpA)
				time.Sleep(875 * time.Millisecond)
				body := creekAnswer(t, p, tc.level)
				session, err := model.GetLatestGameSession(p.user.Id, gameCreek)
				require.NoError(t, err)
				require.NotNil(t, session)
				var state creekState
				require.True(t, state.load(session))
				if tc.restart {
					// Same user and synthetic SQLite ID, but a different session.
					session.Seed ^= 1
					state.StartedAtNS += int64(250 * time.Millisecond)
					time.Sleep(250 * time.Millisecond)
				} else {
					state.StartedAtNS -= int64(time.Hour)
					session.CreatedAt -= 3600
				}
				raw, err := common.Marshal(state)
				require.NoError(t, err)
				require.NoError(t, env.db.Model(session).Updates(map[string]any{"state": string(raw), "seed": session.Seed, "created_at": session.CreatedAt}).Error)
				if tc.seconds == state.Size*state.Size {
					time.Sleep(time.Duration(tc.seconds)*time.Second - time.Nanosecond)
					assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameReplayInvalid), p.fails(http.MethodPost, creekFinish, body))
					time.Sleep(time.Nanosecond)
				} else if tc.seconds == 179 && tc.restart {
					time.Sleep(180*time.Second - time.Nanosecond)
				} else {
					time.Sleep(time.Duration(tc.seconds) * time.Second)
				}
				first := p.ok(http.MethodPost, creekSubmit, body)
				assert.ElementsMatch(t, []string{"session_id", "score", "reward", "balance", "best_score", "limited_by", "progress", "rule", "free_daily_limit"}, slices.Collect(maps.Keys(first)))
				assert.ElementsMatch(t, []string{"daily_rewards", "min_seconds_per_coin", "tiers"}, slices.Collect(maps.Keys(first["rule"].(map[string]any))))
				progress := first["progress"].(map[string]any)
				assert.ElementsMatch(t, []string{"plays_today", "rewards_today", "ip_rewards_today", "earned_today", "free_earned_today", "ip_free_earned_today", "seconds_today", "pending_reward"}, slices.Collect(maps.Keys(progress)))
				assert.EqualValues(t, tc.seconds, progress["seconds_today"])
				assert.EqualValues(t, tc.reward, first["reward"])
				assert.EqualValues(t, tc.level, first["score"])
				assert.Nil(t, p.ok(http.MethodGet, creekPath+"/state", nil)["session"])
				time.Sleep(skillSessionTTL*time.Second + time.Nanosecond)
				next := creekAnswer(t, p, 1)
				assert.Equal(t, first, p.ok(http.MethodPost, creekFinish, body))
				assert.EqualValues(t, next["session_id"], p.ok(http.MethodGet, creekPath+"/state", nil)["session"].(map[string]any)["session_id"])
				assert.EqualValues(t, tc.reward, p.balance())
			})
		})
	}
}

func TestGameCreekCutStreamAndWrongCountsDoNotConsumeRound(t *testing.T) {
	env := creekEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		puzzle, grid, err := creek.Generate(2, 0)
		require.NoError(t, err)
		state, err := common.Marshal(creekState{Puzzle: puzzle, StartedAtNS: time.Now().UnixNano()})
		require.NoError(t, err)
		session, err := model.CreateGameSession(p.user.Id, gameCreek, 0, string(state))
		require.NoError(t, err)
		time.Sleep(180 * time.Second)
		body := map[string]any{"session_id": session.Id, "grid": grid}
		invalid := i18n.Translate(i18n.DefaultLang, i18n.MsgGameReplayInvalid)
		// (2,5) touches no numbered vertex. A stone there strands four white cells.
		grid[2][5] = 1
		assert.Equal(t, invalid, p.fails(http.MethodPost, creekSubmit, body))
		grid[2][5] = 0
		// Removing a top-edge stone preserves connectivity but violates its clue.
		grid[0][2] = 0
		assert.Equal(t, invalid, p.fails(http.MethodPost, creekFinish, body))
		assert.Zero(t, p.balance())
		assert.EqualValues(t, session.Id, p.ok(http.MethodGet, creekPath+"/state", nil)["session"].(map[string]any)["session_id"])
		grid[0][2] = 1
		first := p.ok(http.MethodPost, creekFinish, body)
		assert.EqualValues(t, 1, first["reward"])
		assert.EqualValues(t, 1, first["progress"].(map[string]any)["plays_today"])
	})
}

func TestGameCreekExpiryDuringSettlement(t *testing.T) {
	env := creekEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		other := env.player(0, gameTestIpB)
		body := creekAnswer(t, p, 2)
		atLimit := creekAnswer(t, other, 2)
		assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameSessionNotFound), other.fails(http.MethodPost, creekFinish, body))
		time.Sleep(skillSessionTTL * time.Second)
		assert.NotNil(t, p.ok(http.MethodGet, creekPath+"/state", nil)["session"])
		assert.EqualValues(t, 1, other.ok(http.MethodPost, creekFinish, atLimit)["reward"])
		// Simulate a wallet/log lock becoming available just after the TTL.
		require.NoError(t, env.db.Callback().Create().Before("gorm:create").Register("creek:delay-log", func(tx *gorm.DB) {
			if _, ok := tx.Statement.Dest.(*model.GameCoinLog); ok {
				time.Sleep(time.Nanosecond)
			}
		}))
		expired := i18n.Translate(i18n.DefaultLang, i18n.MsgGameSessionExpired)
		assert.Equal(t, expired, p.fails(http.MethodPost, creekSubmit, body))
		assert.Nil(t, p.ok(http.MethodGet, creekPath+"/state", nil)["session"])
		assert.Equal(t, expired, p.fails(http.MethodPost, creekFinish, body))
		assert.Zero(t, p.balance())
		assert.Zero(t, p.ok(http.MethodGet, creekPath, nil)["progress"].(map[string]any)["plays_today"])
		var count int64
		require.NoError(t, env.db.Model(&model.GameCoinLog{}).Where("user_id = ?", p.user.Id).Count(&count).Error)
		assert.Zero(t, count)
	})
}

func TestGameCreekConcurrentStarts(t *testing.T) {
	env := creekEnv(t)
	gameTestWAL(t, env)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		var responses [8]map[string]any
		var wg sync.WaitGroup
		start := make(chan struct{})
		for i := range responses {
			wg.Go(func() {
				<-start
				responses[i] = p.call(http.MethodPost, creekPath+"/start", map[string]int{"level": 2})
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
		session, err := model.GetLatestGameSession(p.user.Id, gameCreek)
		require.NoError(t, err)
		require.NotNil(t, session)
		assert.Equal(t, boards[session.Id], p.ok(http.MethodGet, creekPath+"/state", nil)["session"])
		_, grid, err := creek.Generate(2, uint32(session.Seed))
		require.NoError(t, err)
		old := map[string]any{"session_id": session.Id, "grid": grid}
		// Reproduce a second committed playing row surviving a concurrent start.
		session.Id = 0
		require.NoError(t, env.db.Create(session).Error)
		time.Sleep(180 * time.Second)
		missing := i18n.Translate(i18n.DefaultLang, i18n.MsgGameSessionNotFound)
		assert.Equal(t, missing, p.fails(http.MethodPost, creekSubmit, old))
		assert.EqualValues(t, 1, p.ok(http.MethodPost, creekFinish, map[string]any{"session_id": session.Id, "grid": grid})["reward"])
		assert.Nil(t, p.ok(http.MethodGet, creekPath+"/state", nil)["session"])
		assert.Equal(t, missing, p.fails(http.MethodPost, creekFinish, old))
		assert.Equal(t, 1.0, p.balance())
	})
}

func TestGameCreekConcurrentFinishCreditsOnce(t *testing.T) {
	for _, mixed := range []bool{false, true} {
		t.Run(fmt.Sprintf("mixed=%t", mixed), func(t *testing.T) {
			env := creekEnv(t)
			gameTestWAL(t, env)
			synctest.Test(t, func(t *testing.T) {
				p := env.player(0, gameTestIpA)
				board, grid, err := creek.Generate(2, 0)
				require.NoError(t, err)
				alternate := slices.Clone(grid)
				alternate[3] = slices.Clone(grid[3])
				alternate[3][4] ^= 1
				require.True(t, creek.Verify(board, alternate))
				raw, err := common.Marshal(creekState{Puzzle: board, StartedAtNS: time.Now().UnixNano()})
				require.NoError(t, err)
				session, err := model.CreateGameSession(p.user.Id, gameCreek, 0, string(raw))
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
						responses[i] = p.call(http.MethodPost, []string{creekFinish, creekSubmit}[i%2], map[string]any{"session_id": session.Id, "grid": answer})
					})
				}
				close(start)
				wg.Wait()
				stored, err := model.GetLatestGameSession(p.user.Id, gameCreek)
				require.NoError(t, err)
				var state creekState
				require.True(t, state.load(stored))
				require.Equal(t, model.GameSessionStatusFinished, stored.Status)
				wonAlternate := slices.Equal(state.Grid[3], alternate[3])
				if !mixed {
					require.True(t, wonAlternate)
				}
				receipt := p.ok(http.MethodPost, creekFinish, map[string]any{"session_id": session.Id, "grid": state.Grid})
				loser := alternate
				if wonAlternate {
					loser = grid
				}
				invalid := i18n.Translate(i18n.DefaultLang, i18n.MsgGameReplayInvalid)
				assert.Equal(t, invalid, p.fails(http.MethodPost, creekSubmit, map[string]any{"session_id": session.Id, "grid": loser}))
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
