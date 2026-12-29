package controller

import (
	"encoding/json"
	"errors"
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
	"github.com/QuantumNous/new-api/pkg/nurimaze"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

const (
	nurimazePath   = "/api/game/nurimaze"
	nurimazeFinish = nurimazePath + "/finish"
	nurimazeSubmit = nurimazePath + "/submit"
)

func nurimazeEnv(t *testing.T) *gameTestEnv {
	t.Helper()
	require.NoError(t, i18n.Init())
	return newGameTestEnv(t, gameSetting(func(s *operation_setting.GameSetting) {
		s.Nurimaze.Enabled = true
	}))
}

func nurimazeAnswer(t *testing.T, player *gamePlayer, level int) map[string]any {
	t.Helper()
	view := player.ok(http.MethodPost, nurimazePath+"/start", map[string]int{"level": level})
	id := int(view["session_id"].(float64))
	session, err := model.GetUserGameSession(player.user.Id, gameNurimaze, id)
	require.NoError(t, err)
	_, grid, err := nurimaze.Generate(level, uint32(session.Seed))
	require.NoError(t, err)
	return map[string]any{"session_id": id, "grid": grid}
}

func TestGameNurimazeDisabled(t *testing.T) {
	require.NoError(t, i18n.Init())
	player := newGameTestEnv(t, gameSetting(nil)).player(0, gameTestIpA)
	player.fails(http.MethodGet, nurimazePath, nil)
	player.fails(http.MethodGet, nurimazePath+"/state", nil)
	player.fails(http.MethodPost, nurimazeSubmit, nil)
	player.fails(http.MethodPost, nurimazeFinish, nil)
	assert.Equal(t, gameMessage(i18n.MsgGamePlayDisabled), player.fails(http.MethodPost, nurimazePath+"/start", map[string]int{"level": 1}))
}

func TestGameNurimazePublicCluesOnly(t *testing.T) {
	p := nurimazeEnv(t).player(0, gameTestIpA)
	info := p.ok(http.MethodGet, nurimazePath, nil)
	assert.Equal(t, gameNurimaze, info["key"])
	assert.Equal(t, "skill", info["kind"])
	assert.Equal(t, map[string]any{"session": nil}, p.ok(http.MethodGet, nurimazePath+"/state", nil))
	assert.ElementsMatch(t, []string{"key", "kind", "enabled", "balance", "symbol", "play_turnstile", "game_day", "server_time", "day_ends_at", "best_score", "progress", "rule", "free_daily_limit", "levels"}, slices.Collect(maps.Keys(info)))
	assert.Equal(t, []any{map[string]any{"level": 1.0, "size": 6.0}, map[string]any{"level": 2.0, "size": 8.0}, map[string]any{"level": 3.0, "size": 10.0}}, info["levels"])
	for level := 1; level <= 3; level++ {
		board := p.ok(http.MethodPost, nurimazePath+"/start", map[string]int{"level": level})
		assert.Equal(t, level, int(board["level"].(float64)))
		assert.ElementsMatch(t, []string{"level", "size", "session_id", "regions", "symbols"}, slices.Collect(maps.Keys(board)))
		state := p.ok(http.MethodGet, nurimazePath+"/state", nil)
		assert.Equal(t, map[string]any{"session": board}, state)
		session, err := model.GetPlayingGameSession(p.user.Id, gameNurimaze)
		require.NoError(t, err)
		require.NotNil(t, session)
		puzzle, _, err := nurimaze.Generate(level, uint32(session.Seed))
		require.NoError(t, err)
		wire, err := common.Marshal(board)
		require.NoError(t, err)
		var public nurimaze.Puzzle
		require.NoError(t, common.Unmarshal(wire, &public))
		assert.Equal(t, puzzle, public)
		var stored map[string]json.RawMessage
		require.NoError(t, common.UnmarshalJsonStr(session.State, &stored))
		assert.ElementsMatch(t, []string{"level", "size", "regions", "symbols", "started_at_ns"}, slices.Collect(maps.Keys(stored)))
		private := strings.TrimSuffix(session.State, "}") + `,"seed":12,"solution":[[1]],"detail":{"key":"secret"},"SYMBOLS":null}`
		require.NoError(t, p.env.db.Model(session).Update("state", private).Error)
		assert.Equal(t, state, p.ok(http.MethodGet, nurimazePath+"/state", nil))
	}
}

func TestGameNurimazeInfoHidesDatabaseErrors(t *testing.T) {
	env := nurimazeEnv(t)
	p := env.player(0, gameTestIpA)
	require.NoError(t, env.db.Callback().Row().Before("gorm:row").Register("nurimaze:progress-error", func(tx *gorm.DB) {
		if _, ok := tx.Statement.Model.(*model.GameRewardDay); ok {
			tx.AddError(errors.New("private reward counter detail"))
		}
	}))
	assert.Equal(t, map[string]any{
		"success": false, "message": gameMessage(i18n.MsgGamePlayFailed),
	}, p.call(http.MethodGet, nurimazePath, nil))
}

func rejectNurimazeJSON(t *testing.T, p *gamePlayer, path, raw, message string) {
	t.Helper()
	req := httptest.NewRequest(http.MethodPost, nurimazePath+path, strings.NewReader(raw))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("New-Api-User", strconv.Itoa(p.user.Id))
	req.Header.Set("X-Forwarded-For", p.ip)
	for _, cookie := range p.cookies {
		req.AddCookie(cookie)
	}
	rec := httptest.NewRecorder()
	p.env.router.ServeHTTP(rec, req)
	require.Equal(t, http.StatusOK, rec.Code, raw)
	assert.Equal(t, "no-store", rec.Header().Get("Cache-Control"))
	var response map[string]any
	require.NoError(t, common.Unmarshal(rec.Body.Bytes(), &response))
	assert.Equal(t, false, response["success"], raw)
	assert.Equal(t, message, response["message"], raw)
	assert.Nil(t, response["data"], raw)
}

func TestGameNurimazeStrictJSON(t *testing.T) {
	env := nurimazeEnv(t)
	p := env.player(0, gameTestIpA)
	invalidStart := gameMessage(i18n.MsgInvalidParams)
	for _, raw := range []string{
		"null", "{}", `{"level":null}`, `{"level":-0}`, `{"level":0}`, `{"level":4}`,
		`{"level":1.0}`, `{"level":1e0}`, `{"le\u0076el":1,"level":2}`, `{"level":1.5}`, `{"level":"1"}`, `{"Level":1}`, `{"level":1,"level":2}`,
		`{"level":1,"seed":0}`, `{"level":1}{}`, "{\"level\":1}\x00", `{"level":1}` + strings.Repeat(" ", gameRequestMaxBytes),
	} {
		rejectNurimazeJSON(t, p, "/start", raw, invalidStart)
	}

	synctest.Test(t, func(t *testing.T) {
		answer := nurimazeAnswer(t, p, 1)
		time.Sleep(10 * time.Second)
		grid, err := common.Marshal(answer["grid"])
		require.NoError(t, err)
		prefix := fmt.Sprintf(`{"session_id":%d,`, answer["session_id"])
		wire := prefix + `"grid":` + string(grid) + "}"
		invalid := gameMessage(i18n.MsgGameReplayInvalid)
		for _, raw := range []string{
			wire + "{}", wire + "x", wire + "\x00", wire + strings.Repeat(" ", gameRequestMaxBytes),
			wire[:len(wire)-1] + `,"seed":0}`,
			strings.Replace(wire, `"grid"`, `"Grid"`, 1),
			strings.Replace(wire, `"session_id"`, `"Session_ID"`, 1),
			strings.Replace(wire, `"grid":`, `"gri\u0064":[],"grid":`, 1),
			strings.Replace(wire, `"grid":`, `"grid":null,"grid":`, 1),
			strings.Replace(wire, `"grid":`, `"size":6,"grid":`, 1),
			strings.Replace(wire, `"session_id":`, `"session_id":1,"session_id":`, 1),
		} {
			rejectNurimazeJSON(t, p, "/finish", raw, invalid)
		}
		_, wrongSize, err := nurimaze.Generate(2, 0)
		require.NoError(t, err)
		wrong, err := common.Marshal(wrongSize)
		require.NoError(t, err)
		for _, invalidGrid := range []string{string(wrong), "null", "[]", "[null]", "[[1]]", strings.Replace(string(grid), "[[", "[[1,", 1)} {
			rejectNurimazeJSON(t, p, "/submit", prefix+`"grid":`+invalidGrid+"}", invalid)
		}
		time.Sleep(time.Minute + time.Nanosecond)
		for _, id := range []string{"null", "-0", "1e0", "1.0", `"1"`, "18446744073709551616"} {
			rejectNurimazeJSON(t, p, "/submit", `{"session_id":`+id+`,"grid":`+string(grid)+"}", invalid)
		}
		for _, cell := range []string{"null", "false", "true", "2", "-1", "3", "0.0", "0e0", "-0", "1.5", `"0"`, "{}"} {
			raw := prefix + `"grid":` + strings.Replace(string(grid), "0", cell, 1) + "}"
			rejectNurimazeJSON(t, p, "/submit", raw, invalid)
		}
		assert.EqualValues(t, 1, p.ok(http.MethodPost, nurimazeFinish, answer)["score"])
	})
}

func TestGameNurimazeTimeAndReceipt(t *testing.T) {
	for _, tc := range []struct {
		level, seconds, reward int
		restart                bool
	}{
		{1, 9, 0, false}, {2, 16, 0, true}, {3, 25, 0, false},
		{2, 179, 0, false}, {3, 179, 0, true}, {2, 180, 1, true}, {3, 180, 1, false},
	} {
		t.Run(fmt.Sprintf("%d/%d", tc.level, tc.seconds), func(t *testing.T) {
			env := nurimazeEnv(t)
			synctest.Test(t, func(t *testing.T) {
				p := env.player(0, gameTestIpA)
				time.Sleep(875 * time.Millisecond)
				body := nurimazeAnswer(t, p, tc.level)
				session, err := model.GetLatestGameSession(p.user.Id, gameNurimaze)
				require.NoError(t, err)
				require.NotNil(t, session)
				var state nurimazeState
				require.True(t, state.load(session))
				if tc.restart {
					// Same user and synthetic SQLite ID, but a different session.
					session.Seed ^= 1
					state.StartedAtNS += int64(250 * time.Millisecond)
					time.Sleep(250 * time.Millisecond)
				} else {
					state.StartedAtNS -= int64(time.Hour)
				}
				raw, err := common.Marshal(state)
				require.NoError(t, err)
				require.NoError(t, env.db.Model(session).Updates(map[string]any{"state": string(raw), "seed": session.Seed}).Error)
				minimum := time.Duration(state.Size*state.Size) * 250 * time.Millisecond
				if tc.seconds == int(minimum/time.Second) {
					time.Sleep(minimum - time.Nanosecond)
					assert.Equal(t, gameMessage(i18n.MsgGameReplayInvalid), p.fails(http.MethodPost, nurimazeFinish, body))
					time.Sleep(time.Nanosecond)
				} else if tc.seconds == 179 && tc.restart {
					time.Sleep(180*time.Second - time.Nanosecond)
				} else {
					time.Sleep(time.Duration(tc.seconds) * time.Second)
				}
				first := p.ok(http.MethodPost, nurimazeSubmit, body)
				assert.ElementsMatch(t, []string{"session_id", "score", "reward", "balance", "best_score", "limited_by", "progress", "rule", "free_daily_limit"}, slices.Collect(maps.Keys(first)))
				assert.ElementsMatch(t, []string{"daily_rewards", "min_seconds_per_coin", "tiers"}, slices.Collect(maps.Keys(first["rule"].(map[string]any))))
				progress := first["progress"].(map[string]any)
				assert.ElementsMatch(t, []string{"plays_today", "rewards_today", "ip_rewards_today", "earned_today", "free_earned_today", "ip_free_earned_today", "seconds_today", "pending_reward"}, slices.Collect(maps.Keys(progress)))
				assert.EqualValues(t, tc.seconds, progress["seconds_today"])
				assert.EqualValues(t, tc.reward, first["reward"])
				assert.EqualValues(t, tc.level, first["score"])
				assert.Nil(t, p.ok(http.MethodGet, nurimazePath+"/state", nil)["session"])
				time.Sleep(skillSessionTTL*time.Second + time.Nanosecond)
				next := nurimazeAnswer(t, p, 1)
				assert.Equal(t, first, p.ok(http.MethodPost, nurimazeFinish, body))
				assert.EqualValues(t, next["session_id"], p.ok(http.MethodGet, nurimazePath+"/state", nil)["session"].(map[string]any)["session_id"])
				assert.EqualValues(t, tc.reward, p.balance())
			})
		})
	}
}

func TestGameNurimazeExpiryDuringSettlement(t *testing.T) {
	env := nurimazeEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		other := env.player(0, gameTestIpB)
		body := nurimazeAnswer(t, p, 2)
		atLimit := nurimazeAnswer(t, other, 2)
		before, err := model.GetLatestGameSession(p.user.Id, gameNurimaze)
		require.NoError(t, err)
		require.NotNil(t, before)
		account, err := model.GetGameCoinAccount(p.user.Id)
		require.NoError(t, err)
		assert.Equal(t, gameMessage(i18n.MsgGameSessionNotFound), other.fails(http.MethodPost, nurimazeFinish, body))
		time.Sleep(skillSessionTTL * time.Second)
		assert.NotNil(t, p.ok(http.MethodGet, nurimazePath+"/state", nil)["session"])
		assert.EqualValues(t, 1, other.ok(http.MethodPost, nurimazeFinish, atLimit)["reward"])
		// Simulate a wallet/log lock becoming available just after the TTL.
		require.NoError(t, env.db.Callback().Create().Before("gorm:create").Register("nurimaze:delay-log", func(tx *gorm.DB) {
			if _, ok := tx.Statement.Dest.(*model.GameCoinLog); ok {
				time.Sleep(time.Nanosecond)
			}
		}))
		expired := gameMessage(i18n.MsgGameSessionExpired)
		assert.Equal(t, expired, p.fails(http.MethodPost, nurimazeSubmit, body))
		assert.Nil(t, p.ok(http.MethodGet, nurimazePath+"/state", nil)["session"])
		assert.Equal(t, expired, p.fails(http.MethodPost, nurimazeFinish, body))
		after, err := model.GetLatestGameSession(p.user.Id, gameNurimaze)
		require.NoError(t, err)
		assert.Equal(t, before, after)
		current, err := model.GetGameCoinAccount(p.user.Id)
		require.NoError(t, err)
		assert.Equal(t, account, current)
		var count int64
		require.NoError(t, env.db.Model(&model.GameRewardDay{}).Where("user_id = ?", p.user.Id).Count(&count).Error)
		assert.Zero(t, count)
		require.NoError(t, env.db.Model(&model.GameRewardIpDay{}).Where("ip = ?", gameRewardIpKey(p.ip)).Count(&count).Error)
		assert.Zero(t, count)
		require.NoError(t, env.db.Model(&model.GameCoinLog{}).Where("user_id = ?", p.user.Id).Count(&count).Error)
		assert.Zero(t, count)
	})
}

func TestNurimazeDeadlineAfterSessionLock(t *testing.T) {
	env := nurimazeEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		answer := nurimazeAnswer(t, p, 2)
		session, err := model.GetUserGameSession(p.user.Id, gameNurimaze, answer["session_id"].(int))
		require.NoError(t, err)
		// Exercise the persisted deadline alone, without an Expired callback
		// that could hide a dropped Deadline between controller and model.
		deadline := time.Now().Add(skillSessionTTL * time.Second)
		time.Sleep(time.Until(deadline))
		require.NoError(t, env.db.Callback().Update().After("gorm:update").Register("nurimaze:session-lock", func(tx *gorm.DB) {
			if tx.Statement.Table == "game_sessions" {
				time.Sleep(time.Nanosecond)
			}
		}))
		rec := httptest.NewRecorder()
		ctx, _ := gin.CreateTestContext(rec)
		ctx.Request = httptest.NewRequest(http.MethodPost, nurimazeFinish, nil)
		ctx.Request.RemoteAddr = p.ip + ":1234"
		result := settleSkillSession(ctx, "涂黑迷宫", operation_setting.GetGameSetting().Nurimaze, session, skillOutcome{
			Score: 2, Seconds: 180, Deadline: deadline,
		})
		require.Nil(t, result)
		var response map[string]any
		require.NoError(t, common.Unmarshal(rec.Body.Bytes(), &response))
		assert.Equal(t, gameMessage(i18n.MsgGameSessionExpired), response["message"])
		after, err := model.GetLatestGameSession(p.user.Id, gameNurimaze)
		require.NoError(t, err)
		assert.Equal(t, session, after)
		assert.Zero(t, p.balance())
	})
}

func TestGameNurimazeConcurrentStarts(t *testing.T) {
	env := nurimazeEnv(t)
	gameTestWAL(t, env)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		var responses [8]map[string]any
		var wg sync.WaitGroup
		start := make(chan struct{})
		for i := range responses {
			wg.Go(func() {
				<-start
				responses[i] = p.call(http.MethodPost, nurimazePath+"/start", map[string]int{"level": 2})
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
		session, err := model.GetLatestGameSession(p.user.Id, gameNurimaze)
		require.NoError(t, err)
		require.NotNil(t, session)
		assert.Equal(t, boards[session.Id], p.ok(http.MethodGet, nurimazePath+"/state", nil)["session"])
		_, grid, err := nurimaze.Generate(2, uint32(session.Seed))
		require.NoError(t, err)
		old := map[string]any{"session_id": session.Id, "grid": grid}
		// Reproduce a second committed playing row surviving a concurrent start.
		session.Id = 0
		require.NoError(t, env.db.Create(session).Error)
		time.Sleep(180 * time.Second)
		missing := gameMessage(i18n.MsgGameSessionNotFound)
		assert.Equal(t, missing, p.fails(http.MethodPost, nurimazeSubmit, old))
		assert.EqualValues(t, 1, p.ok(http.MethodPost, nurimazeFinish, map[string]any{"session_id": session.Id, "grid": grid})["reward"])
		assert.Nil(t, p.ok(http.MethodGet, nurimazePath+"/state", nil)["session"])
		assert.Equal(t, missing, p.fails(http.MethodPost, nurimazeFinish, old))
		assert.Equal(t, 1.0, p.balance())
	})
}

func TestNurimazeCorruptState(t *testing.T) {
	env := nurimazeEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		body := nurimazeAnswer(t, p, 2)
		session, err := model.GetLatestGameSession(p.user.Id, gameNurimaze)
		require.NoError(t, err)
		require.NotNil(t, session)
		time.Sleep(180 * time.Second)
		for _, raw := range []string{
			strings.ReplaceAll(session.State, `"O"`, `"."`),
			strings.Replace(session.State, `"O"`, `"."`, 1),
			strings.Replace(session.State, `"T"`, `"."`, 1),
			strings.TrimSuffix(session.State, "}") + `,"si\u007ae":8}`,
			strings.Replace(session.State, `"T"`, "null", 1),
			strings.Replace(session.State, `"size":8`, `"size":-0`, 1),
			strings.Replace(session.State, `"symbols":`, `"missing":`, 1),
			strings.Replace(session.State, `"regions":`, `"unknown":`, 1),
			strings.Replace(session.State, `"regions":[[`, `"regions":[[0,`, 1),
		} {
			require.NoError(t, env.db.Model(&model.GameSession{}).Where("id = ?", session.Id).Update("state", raw).Error)
			assert.Nil(t, p.ok(http.MethodGet, nurimazePath+"/state", nil)["session"])
			assert.Equal(t, gameMessage(i18n.MsgGameReplayInvalid), p.fails(http.MethodPost, nurimazeSubmit, body))
		}
		assert.Zero(t, p.balance())
	})
}

func TestNurimazeDailyLimit(t *testing.T) {
	env := nurimazeEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		for i, level := range []int{1, 2, 3} {
			body := nurimazeAnswer(t, p, level)
			time.Sleep(180 * time.Second)
			data := p.ok(http.MethodPost, nurimazeSubmit, body)
			assert.EqualValues(t, []int{0, 1, 0}[i], data["reward"])
			assert.EqualValues(t, []int{180, 360, 540}[i], data["progress"].(map[string]any)["seconds_today"])
		}
		assert.Equal(t, 1.0, p.balance())
	})
}

func TestNurimazeRestoredDeadline(t *testing.T) {
	env := nurimazeEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		for _, clock := range []string{"created_at", "started_at_ns", "cached"} {
			body := nurimazeAnswer(t, player, 2)
			session, err := model.GetLatestGameSession(player.user.Id, gameNurimaze)
			require.NoError(t, err)
			require.NotNil(t, session)
			var state nurimazeState
			require.True(t, state.load(session))
			// An evicted clock must never let the newer timestamp extend the
			// earlier one's deadline, even by a fraction of a second.
			if clock != "cached" {
				nurimazeStarts.Delete(nurimazeClockFor(session))
			}
			if clock == "created_at" {
				session.CreatedAt -= skillSessionTTL + 1
			} else {
				state.StartedAtNS -= int64(skillSessionTTL*time.Second + time.Nanosecond)
			}
			if clock == "cached" {
				// Still eligible on the local clock but expired on the stored clock.
				time.Sleep(180 * time.Second)
			}
			raw, err := common.Marshal(state)
			require.NoError(t, err)
			require.NoError(t, env.db.Model(session).Updates(map[string]any{"created_at": session.CreatedAt, "state": string(raw)}).Error)
			assert.Nil(t, player.ok(http.MethodGet, nurimazePath+"/state", nil)["session"], clock)
			assert.Equal(t, gameMessage(i18n.MsgGameSessionExpired), player.fails(http.MethodPost, nurimazeFinish, body), clock)
		}
		assert.Zero(t, player.balance())
	})
}

func TestNurimazeStartWaitIsNotPlayTime(t *testing.T) {
	env := nurimazeEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		// A delayed write must not let a player submit immediately or
		// reach the reward threshold a second before the board is old enough.
		require.NoError(t, env.db.Callback().Create().Before("gorm:create").Register("test:nurimaze_start_wait", func(tx *gorm.DB) {
			if tx.Statement.Table == "game_sessions" {
				time.Sleep(20 * time.Second)
			}
		}))
		start := player.ok(http.MethodPost, nurimazePath+"/start", map[string]int{"level": 2})
		session, err := model.GetUserGameSession(player.user.Id, gameNurimaze, int(start["session_id"].(float64)))
		require.NoError(t, err)
		var state nurimazeState
		require.True(t, state.load(session))
		assert.Equal(t, time.Now().UnixNano(), state.StartedAtNS)
		assert.Equal(t, time.Now().Unix(), session.CreatedAt)
		assert.Equal(t, session.CreatedAt, session.PlayedAt)
		_, grid, err := nurimaze.Generate(2, uint32(session.Seed))
		require.NoError(t, err)
		answer := map[string]any{"session_id": session.Id, "grid": grid}
		assert.Equal(t, gameMessage(i18n.MsgGameReplayInvalid), player.fails(http.MethodPost, nurimazePath+"/submit", answer))

		nurimazeStarts.Delete(nurimazeClockFor(session))
		time.Sleep(180*time.Second - time.Nanosecond)
		result := player.ok(http.MethodPost, nurimazePath+"/finish", answer)
		assert.Zero(t, result["reward"])
		assert.EqualValues(t, 179, result["progress"].(map[string]any)["seconds_today"])
		assert.Zero(t, player.balance())
	})
}

func TestNurimazeFailedStartKeepsPreviousRound(t *testing.T) {
	env := nurimazeEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		answer := nurimazeAnswer(t, p, 2)
		before := p.ok(http.MethodGet, nurimazePath+"/state", nil)
		// Fail the timestamp write after the old row was removed and the
		// replacement was inserted. Both changes must roll back together.
		require.NoError(t, env.db.Callback().Update().Before("gorm:update").Register("test:nurimaze_start_failure", func(tx *gorm.DB) {
			if tx.Statement.Table == "game_sessions" {
				tx.AddError(errors.New("failed to persist start time"))
			}
		}))
		time.Sleep(90 * time.Second)
		assert.Equal(t, gameMessage(i18n.MsgGameStartFailed), p.fails(http.MethodPost, nurimazePath+"/start", map[string]int{"level": 3}))
		require.NoError(t, env.db.Callback().Update().Remove("test:nurimaze_start_failure"))
		assert.Equal(t, before, p.ok(http.MethodGet, nurimazePath+"/state", nil))
		time.Sleep(90 * time.Second)
		result := p.ok(http.MethodPost, nurimazeFinish, answer)
		assert.EqualValues(t, 180, result["progress"].(map[string]any)["seconds_today"])
		assert.EqualValues(t, 1, result["reward"])
	})
}

func TestNurimazeRoundClockIsolation(t *testing.T) {
	env := nurimazeEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		// Simulate a delay between the transaction's timestamp write and
		// commit. The reward boundary must match that of a restored round.
		require.NoError(t, env.db.Callback().Update().After("gorm:update").Register("test:nurimaze_commit_delay", func(tx *gorm.DB) {
			if tx.Statement.Table == "game_sessions" {
				time.Sleep(time.Nanosecond)
			}
		}))
		answer := nurimazeAnswer(t, p, 2)
		session, err := model.GetLatestGameSession(p.user.Id, gameNurimaze)
		require.NoError(t, err)
		require.NotNil(t, session)
		var state nurimazeState
		require.True(t, state.load(session))
		// Each unrelated clock differs by a single part of the identity.
		foreign, previous, reused := *session, *session, *session
		foreign.UserId++
		previous.Id++
		reused.Seed ^= 1
		for _, other := range []*model.GameSession{&foreign, &previous, &reused} {
			key := nurimazeClockFor(other)
			nurimazeStarts.Set(key, time.Now().Add(time.Hour))
			defer nurimazeStarts.Delete(key)
		}
		time.Sleep(time.Until(time.Unix(0, state.StartedAtNS).Add(180 * time.Second)))
		require.NotNil(t, p.ok(http.MethodGet, nurimazePath+"/state", nil)["session"])
		result := p.ok(http.MethodPost, nurimazeFinish, answer)
		assert.EqualValues(t, 180, result["progress"].(map[string]any)["seconds_today"])
		assert.EqualValues(t, 1, result["reward"])
	})
}

func TestNurimazeMonotonicExpiryDuringSettlement(t *testing.T) {
	env := nurimazeEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		answer := nurimazeAnswer(t, p, 2)
		session, err := model.GetLatestGameSession(p.user.Id, gameNurimaze)
		require.NoError(t, err)
		require.NotNil(t, session)
		// Only the monotonic deadline expires during the log write. The
		// transaction must retain its reading even if the cache evicts it.
		key := nurimazeClockFor(session)
		nurimazeStarts.Set(key, time.Now().Add(-time.Second))
		defer nurimazeStarts.Delete(key)
		require.NoError(t, env.db.Callback().Create().After("gorm:create").Register("test:nurimaze_evict", func(tx *gorm.DB) {
			if _, ok := tx.Statement.Dest.(*model.GameCoinLog); ok {
				nurimazeStarts.Delete(key)
				time.Sleep(time.Nanosecond)
			}
		}))
		time.Sleep((skillSessionTTL - 1) * time.Second)
		require.NotNil(t, p.ok(http.MethodGet, nurimazePath+"/state", nil)["session"])
		assert.Equal(t, gameMessage(i18n.MsgGameSessionExpired), p.fails(http.MethodPost, nurimazeFinish, answer))
		stored, err := model.GetUserGameSession(p.user.Id, gameNurimaze, session.Id)
		require.NoError(t, err)
		assert.Equal(t, session, stored)
		assert.Zero(t, p.balance())
		info := p.ok(http.MethodGet, nurimazePath, nil)
		assert.Zero(t, info["progress"].(map[string]any)["plays_today"])
	})
}

func TestNurimazeSubmitWaitIsNotPlayTime(t *testing.T) {
	env := nurimazeEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		body := nurimazeAnswer(t, player, 2)
		// Cross each boundary while the request waits to read its session.
		require.NoError(t, env.db.Callback().Query().Before("gorm:query").Register("test:nurimaze_read_wait", func(tx *gorm.DB) {
			if tx.Statement.Table == "game_sessions" {
				time.Sleep(time.Nanosecond)
			}
		}))
		start := time.Now()
		time.Sleep(16*time.Second - time.Nanosecond)
		assert.Equal(t, gameMessage(i18n.MsgGameReplayInvalid), player.fails(http.MethodPost, nurimazePath+"/submit", body))
		require.GreaterOrEqual(t, time.Since(start), 16*time.Second)
		time.Sleep(time.Until(start.Add(180*time.Second - time.Nanosecond)))
		result := player.ok(http.MethodPost, nurimazePath+"/finish", body)
		assert.EqualValues(t, 179, result["progress"].(map[string]any)["seconds_today"])
		assert.Equal(t, model.GameRewardLimitedByTime, result["limited_by"])
		assert.Zero(t, result["reward"])
		assert.Zero(t, player.balance())
	})
}

func TestGameNurimazeConcurrentFinishCreditsOnce(t *testing.T) {
	env := nurimazeEnv(t)
	gameTestWAL(t, env)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		// Seed zero has a removable leaf in a one-cell region.
		puzzle, grid, err := nurimaze.Generate(2, 0)
		require.NoError(t, err)
		alternate := slices.Clone(grid)
		alternate[2] = slices.Clone(grid[2])
		alternate[2][6] = nurimaze.Black
		require.NotEqual(t, grid, alternate)
		require.True(t, nurimaze.Verify(puzzle, grid))
		require.True(t, nurimaze.Verify(puzzle, alternate))
		session, err := model.CreateTimedGameSession(p.user.Id, gameNurimaze, 0, func(start time.Time) (string, error) {
			wire, err := common.Marshal(nurimazeState{Puzzle: puzzle, StartedAtNS: start.UnixNano()})
			return string(wire), err
		})
		require.NoError(t, err)
		time.Sleep(180 * time.Second)
		var responses [8]map[string]any
		var wg sync.WaitGroup
		start := make(chan struct{})
		for i := range responses {
			wg.Go(func() {
				<-start
				body := map[string]any{"session_id": session.Id, "grid": [][][]int{grid, alternate}[i%2]}
				responses[i] = p.call(http.MethodPost, []string{nurimazeSubmit, nurimazeFinish}[i%2], body)
			})
		}
		close(start)
		wg.Wait()
		for _, r := range responses {
			require.Equal(t, true, r["success"], r["message"])
			assert.Equal(t, responses[0]["data"], r["data"])
		}
		receipt := responses[0]["data"].(map[string]any)
		assert.EqualValues(t, 1, receipt["progress"].(map[string]any)["plays_today"])
		assert.EqualValues(t, 1, receipt["reward"])
		assert.Equal(t, 1.0, p.balance())
		var count int64
		require.NoError(t, env.db.Model(&model.GameCoinLog{}).Where("user_id = ? AND type = ?", p.user.Id, model.GameCoinLogTypeGameReward).Count(&count).Error)
		assert.EqualValues(t, 1, count)
		// Receipt lookup must verify even a retry against the original clues.
		grid[1] = slices.Clone(grid[1])
		grid[1][7] = nurimaze.Black // Cover the goal with a wall.
		invalid := map[string]any{"session_id": session.Id, "grid": grid}
		assert.Equal(t, gameMessage(i18n.MsgGameReplayInvalid), p.fails(http.MethodPost, nurimazeFinish, invalid))
		assert.Equal(t, receipt, p.ok(http.MethodPost, nurimazeSubmit, map[string]any{"session_id": session.Id, "grid": alternate}))
	})
}
