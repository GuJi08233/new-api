// Copyright (C) 2025 QuantumNous
//
// This program is free software: you can redistribute it and/or modify
// it under the terms of the GNU Affero General Public License as published by
// the Free Software Foundation, either version 3 of the License, or
// (at your option) any later version.
//
// This program is distributed in the hope that it will be useful,
// but WITHOUT ANY WARRANTY; without even the implied warranty of
// MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
// GNU Affero General Public License for more details.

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
	"github.com/QuantumNous/new-api/pkg/pentominous"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

const (
	pentominousPath   = "/api/game/pentominous"
	pentominousFinish = pentominousPath + "/finish"
	pentominousSubmit = pentominousPath + "/submit"
)

func pentominousEnv(t *testing.T) *gameTestEnv {
	t.Helper()
	require.NoError(t, i18n.Init())
	return newGameTestEnv(t, gameSetting(func(s *operation_setting.GameSetting) {
		s.Pentominous.Enabled = true
	}))
}

func pentominousAnswer(t *testing.T, player *gamePlayer, level int) map[string]any {
	t.Helper()
	view := player.ok(http.MethodPost, pentominousPath+"/start", map[string]int{"level": level})
	id := int(view["session_id"].(float64))
	session, err := model.GetUserGameSession(player.user.Id, gamePentominous, id)
	require.NoError(t, err)
	_, walls, err := pentominous.Generate(level, uint32(session.Seed))
	require.NoError(t, err)
	return map[string]any{"session_id": id, "hWalls": walls.HWalls, "vWalls": walls.VWalls}
}

func TestGamePentominousDisabled(t *testing.T) {
	require.NoError(t, i18n.Init())
	player := newGameTestEnv(t, gameSetting(nil)).player(0, gameTestIpA)
	player.fails(http.MethodGet, pentominousPath, nil)
	player.fails(http.MethodGet, pentominousPath+"/state", nil)
	player.fails(http.MethodPost, pentominousSubmit, nil)
	player.fails(http.MethodPost, pentominousFinish, nil)
	assert.Equal(t, gameMessage(i18n.MsgGamePlayDisabled), player.fails(http.MethodPost, pentominousPath+"/start", map[string]int{"level": 1}))
}

func TestGamePentominousPublicCluesOnly(t *testing.T) {
	p := pentominousEnv(t).player(0, gameTestIpA)
	info := p.ok(http.MethodGet, pentominousPath, nil)
	assert.Equal(t, gamePentominous, info["key"])
	assert.Equal(t, "skill", info["kind"])
	assert.Equal(t, map[string]any{"session": nil}, p.ok(http.MethodGet, pentominousPath+"/state", nil))
	assert.ElementsMatch(t, []string{"key", "kind", "enabled", "balance", "symbol", "play_turnstile", "game_day", "server_time", "day_ends_at", "best_score", "progress", "rule", "free_daily_limit", "levels"}, slices.Collect(maps.Keys(info)))
	assert.Equal(t, []any{map[string]any{"level": 1.0, "rows": 5.0, "cols": 5.0}, map[string]any{"level": 2.0, "rows": 5.0, "cols": 6.0}, map[string]any{"level": 3.0, "rows": 5.0, "cols": 7.0}}, info["levels"])
	for level := 1; level <= 3; level++ {
		board := p.ok(http.MethodPost, pentominousPath+"/start", map[string]int{"level": level})
		assert.Equal(t, level, int(board["level"].(float64)))
		assert.ElementsMatch(t, []string{"level", "rows", "cols", "session_id", "clues"}, slices.Collect(maps.Keys(board)))
		state := p.ok(http.MethodGet, pentominousPath+"/state", nil)
		assert.Equal(t, map[string]any{"session": board}, state)
		session, err := model.GetPlayingGameSession(p.user.Id, gamePentominous)
		require.NoError(t, err)
		require.NotNil(t, session)
		puzzle, _, err := pentominous.Generate(level, uint32(session.Seed))
		require.NoError(t, err)
		wire, err := common.Marshal(board)
		require.NoError(t, err)
		var public pentominous.Puzzle
		require.NoError(t, common.Unmarshal(wire, &public))
		assert.Equal(t, puzzle, public)
		var stored map[string]json.RawMessage
		require.NoError(t, common.UnmarshalJsonStr(session.State, &stored))
		assert.ElementsMatch(t, []string{"level", "rows", "cols", "clues", "started_at_ns"}, slices.Collect(maps.Keys(stored)))
		private := strings.TrimSuffix(session.State, "}") + `,"seed":12,"solution":[[1]],"detail":{"key":"secret"},"CLUES":null}`
		require.NoError(t, p.env.db.Model(session).Update("state", private).Error)
		assert.Equal(t, state, p.ok(http.MethodGet, pentominousPath+"/state", nil))
	}
}

func TestGamePentominousReadErrorsArePrivate(t *testing.T) {
	env := pentominousEnv(t)
	p := env.player(0, gameTestIpA)
	answer := pentominousAnswer(t, p, 2)
	failRead := func(tx *gorm.DB) {
		if tx.Statement.Table == "game_sessions" {
			tx.AddError(errors.New("private database detail"))
		}
	}
	// The best score uses Scan, whereas state and finish use Find.
	require.NoError(t, env.db.Callback().Row().Before("gorm:row").Register("pentominous:fail-score", failRead))
	require.NoError(t, env.db.Callback().Query().Before("gorm:query").Register("pentominous:fail-session", failRead))
	for _, path := range []string{pentominousPath, pentominousPath + "/state"} {
		assert.Equal(t, map[string]any{"success": false, "message": gameMessage(i18n.MsgGamePlayFailed)}, p.call(http.MethodGet, path, nil))
	}
	rec := p.send(http.MethodPost, pentominousSubmit, answer)
	require.Equal(t, http.StatusServiceUnavailable, rec.Code)
	var response map[string]any
	require.NoError(t, common.Unmarshal(rec.Body.Bytes(), &response))
	assert.Equal(t, map[string]any{"success": false, "message": gameMessage(i18n.MsgGameFinishFailed)}, response)
}

func rejectPentominousJSON(t *testing.T, p *gamePlayer, path, raw, message string) {
	t.Helper()
	req := httptest.NewRequest(http.MethodPost, pentominousPath+path, strings.NewReader(raw))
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

func TestGamePentominousStrictJSON(t *testing.T) {
	env := pentominousEnv(t)
	p := env.player(0, gameTestIpA)
	invalidStart := gameMessage(i18n.MsgInvalidParams)
	for _, raw := range []string{
		"null", "{}", `{"level":null}`, `{"level":-0}`, `{"level":0}`, `{"level":4}`,
		`{"level":1.0}`, `{"level":1e0}`, `{"le\u0076el":1,"level":2}`, `{"level":1.5}`, `{"level":"1"}`, `{"Level":1}`, `{"level":1,"level":2}`,
		`{"level":1,"seed":0}`, `{"level":1}{}`, "{\"level\":1}\x00", `{"level":1}` + strings.Repeat(" ", gameRequestMaxBytes),
	} {
		rejectPentominousJSON(t, p, "/start", raw, invalidStart)
	}

	synctest.Test(t, func(t *testing.T) {
		answer := pentominousAnswer(t, p, 1)
		time.Sleep(10 * time.Second)
		rawAnswer, err := common.Marshal(answer)
		require.NoError(t, err)
		wire := string(rawAnswer)
		invalid := gameMessage(i18n.MsgGameReplayInvalid)
		for _, raw := range []string{
			"null", "[]", "{}", wire + "{}", wire + "x", wire + "\x00", wire + strings.Repeat(" ", gameRequestMaxBytes),
			wire[:len(wire)-1] + `,"seed":0}`,
			strings.Replace(wire, `"hWalls"`, `"HWalls"`, 1),
			strings.Replace(wire, `"vWalls"`, `"v_walls"`, 1),
			strings.Replace(wire, `"session_id"`, `"Session_ID"`, 1),
			strings.Replace(wire, `"hWalls":`, `"hWall\u0073":[],"hWalls":`, 1),
			strings.Replace(wire, `"vWalls":`, `"vWalls":null,"vWalls":`, 1),
			strings.Replace(wire, `"session_id":`, `"session_id":1,"session_id":`, 1),
		} {
			rejectPentominousJSON(t, p, "/finish", raw, invalid)
		}
		// Keep each batch below the real play limiter.
		time.Sleep(time.Minute + time.Nanosecond)
		for _, id := range []string{"null", "-0", "0", "1e0", "1.0", `"1"`, "9007199254740992", "18446744073709551616"} {
			bad := strings.Replace(wire, fmt.Sprintf(`"session_id":%d`, answer["session_id"]), `"session_id":`+id, 1)
			rejectPentominousJSON(t, p, "/submit", bad, invalid)
		}
		for _, axis := range []string{"hWalls", "vWalls"} {
			time.Sleep(time.Minute + time.Nanosecond)
			raw, err := common.Marshal(answer[axis])
			require.NoError(t, err)
			matrix := string(raw)
			for _, bad := range []string{"null", "[]", "[null]", "[[1]]", strings.Replace(matrix, "[[", "[[1,", 1)} {
				rejectPentominousJSON(t, p, "/finish", strings.Replace(wire, matrix, bad, 1), invalid)
			}
			for _, cell := range []string{"null", "false", "true", "2", "-1", "0.0", "0e0", "-0", "1.5", `"0"`, "{}"} {
				bad := matrix[:2] + cell + matrix[3:]
				rejectPentominousJSON(t, p, "/submit", strings.Replace(wire, matrix, bad, 1), invalid)
			}
		}
		assert.EqualValues(t, 1, p.ok(http.MethodPost, pentominousFinish, answer)["score"])
	})
}

func TestGamePentominousSessionOwnership(t *testing.T) {
	env := pentominousEnv(t)
	synctest.Test(t, func(t *testing.T) {
		owner := env.player(0, gameTestIpA)
		other := env.player(0, gameTestIpB)
		answer := pentominousAnswer(t, owner, 2)
		later := pentominousAnswer(t, other, 3)
		time.Sleep(180 * time.Second)

		// An unrelated older ID must behave like an unknown ID both
		// while the round is live and after it has a receipt.
		missing := gameMessage(i18n.MsgGameSessionNotFound)
		for _, body := range []map[string]any{
			answer,
			{"session_id": later["session_id"].(int) + 1, "hWalls": answer["hWalls"], "vWalls": answer["vWalls"]},
		} {
			assert.Equal(t, missing, other.fails(http.MethodPost, pentominousSubmit, body))
		}
		assert.Zero(t, owner.balance())
		receipt := owner.ok(http.MethodPost, pentominousSubmit, answer)
		assert.EqualValues(t, 1, receipt["reward"])
		response := other.call(http.MethodPost, pentominousFinish, answer)
		assert.Equal(t, false, response["success"])
		assert.Equal(t, missing, response["message"])
		assert.Nil(t, response["data"])
		assert.Zero(t, other.balance())
		assert.Equal(t, 1.0, owner.balance())
		state := other.ok(http.MethodGet, pentominousPath+"/state", nil)
		require.IsType(t, map[string]any{}, state["session"])
		assert.EqualValues(t, later["session_id"], state["session"].(map[string]any)["session_id"])
	})
}

func TestGamePentominousTimeAndReceipt(t *testing.T) {
	for _, tc := range []struct {
		level, seconds, reward int
		restart                bool
	}{
		{1, 6, 0, false}, {2, 7, 0, true}, {3, 8, 0, false},
		{2, 179, 0, false}, {3, 179, 0, true}, {2, 180, 1, true}, {3, 180, 1, false},
	} {
		t.Run(fmt.Sprintf("%d/%d", tc.level, tc.seconds), func(t *testing.T) {
			env := pentominousEnv(t)
			synctest.Test(t, func(t *testing.T) {
				p := env.player(0, gameTestIpA)
				time.Sleep(875 * time.Millisecond)
				body := pentominousAnswer(t, p, tc.level)
				session, err := model.GetLatestGameSession(p.user.Id, gamePentominous)
				require.NoError(t, err)
				require.NotNil(t, session)
				var state pentominousState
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
				minimum := time.Duration(state.Rows*state.Cols) * 250 * time.Millisecond
				if tc.seconds == int(minimum/time.Second) {
					time.Sleep(minimum - time.Nanosecond)
					assert.Equal(t, gameMessage(i18n.MsgGameReplayInvalid), p.fails(http.MethodPost, pentominousFinish, body))
					time.Sleep(time.Nanosecond)
				} else if tc.seconds == 179 && tc.restart {
					time.Sleep(180*time.Second - time.Nanosecond)
				} else {
					time.Sleep(time.Duration(tc.seconds) * time.Second)
				}
				first := p.ok(http.MethodPost, pentominousSubmit, body)
				assert.ElementsMatch(t, []string{"session_id", "score", "reward", "balance", "best_score", "limited_by", "progress", "rule", "free_daily_limit"}, slices.Collect(maps.Keys(first)))
				assert.ElementsMatch(t, []string{"daily_rewards", "min_seconds_per_coin", "tiers"}, slices.Collect(maps.Keys(first["rule"].(map[string]any))))
				progress := first["progress"].(map[string]any)
				assert.ElementsMatch(t, []string{"plays_today", "rewards_today", "ip_rewards_today", "earned_today", "free_earned_today", "ip_free_earned_today", "seconds_today", "pending_reward"}, slices.Collect(maps.Keys(progress)))
				assert.EqualValues(t, tc.seconds, progress["seconds_today"])
				assert.EqualValues(t, tc.reward, first["reward"])
				assert.EqualValues(t, tc.level, first["score"])
				assert.Nil(t, p.ok(http.MethodGet, pentominousPath+"/state", nil)["session"])
				time.Sleep(skillSessionTTL*time.Second + time.Nanosecond)
				next := pentominousAnswer(t, p, 1)
				assert.Equal(t, first, p.ok(http.MethodPost, pentominousFinish, body))
				assert.EqualValues(t, next["session_id"], p.ok(http.MethodGet, pentominousPath+"/state", nil)["session"].(map[string]any)["session_id"])
				assert.EqualValues(t, tc.reward, p.balance())
			})
		})
	}
}

func TestGamePentominousExpiryDuringSettlement(t *testing.T) {
	env := pentominousEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		other := env.player(0, gameTestIpB)
		body := pentominousAnswer(t, p, 2)
		atLimit := pentominousAnswer(t, other, 2)
		before, err := model.GetLatestGameSession(p.user.Id, gamePentominous)
		require.NoError(t, err)
		require.NotNil(t, before)
		account, err := model.GetGameCoinAccount(p.user.Id)
		require.NoError(t, err)
		assert.Equal(t, gameMessage(i18n.MsgGameSessionNotFound), other.fails(http.MethodPost, pentominousFinish, body))
		time.Sleep(skillSessionTTL * time.Second)
		assert.NotNil(t, p.ok(http.MethodGet, pentominousPath+"/state", nil)["session"])
		assert.EqualValues(t, 1, other.ok(http.MethodPost, pentominousFinish, atLimit)["reward"])
		// Simulate a wallet/log lock becoming available just after the TTL.
		require.NoError(t, env.db.Callback().Create().Before("gorm:create").Register("pentominous:delay-log", func(tx *gorm.DB) {
			if _, ok := tx.Statement.Dest.(*model.GameCoinLog); ok {
				time.Sleep(time.Nanosecond)
			}
		}))
		expired := gameMessage(i18n.MsgGameSessionExpired)
		assert.Equal(t, expired, p.fails(http.MethodPost, pentominousSubmit, body))
		assert.Nil(t, p.ok(http.MethodGet, pentominousPath+"/state", nil)["session"])
		assert.Equal(t, expired, p.fails(http.MethodPost, pentominousFinish, body))
		after, err := model.GetLatestGameSession(p.user.Id, gamePentominous)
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

func TestPentominousDeadlineAfterSessionLock(t *testing.T) {
	env := pentominousEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		answer := pentominousAnswer(t, p, 2)
		session, err := model.GetUserGameSession(p.user.Id, gamePentominous, answer["session_id"].(int))
		require.NoError(t, err)
		// Exercise the persisted deadline alone, without an Expired callback
		// that could hide a dropped Deadline between controller and model.
		deadline := time.Now().Add(skillSessionTTL * time.Second)
		time.Sleep(time.Until(deadline))
		require.NoError(t, env.db.Callback().Update().After("gorm:update").Register("pentominous:session-lock", func(tx *gorm.DB) {
			if tx.Statement.Table == "game_sessions" {
				time.Sleep(time.Nanosecond)
			}
		}))
		rec := httptest.NewRecorder()
		ctx, _ := gin.CreateTestContext(rec)
		ctx.Request = httptest.NewRequest(http.MethodPost, pentominousFinish, nil)
		ctx.Request.RemoteAddr = p.ip + ":1234"
		result := settleSkillSession(ctx, "五格骨牌", operation_setting.GetGameSetting().Pentominous, session, skillOutcome{
			Score: 2, Seconds: 180, Deadline: deadline,
		})
		require.Nil(t, result)
		var response map[string]any
		require.NoError(t, common.Unmarshal(rec.Body.Bytes(), &response))
		assert.Equal(t, gameMessage(i18n.MsgGameSessionExpired), response["message"])
		after, err := model.GetLatestGameSession(p.user.Id, gamePentominous)
		require.NoError(t, err)
		assert.Equal(t, session, after)
		assert.Zero(t, p.balance())
	})
}

func TestGamePentominousConcurrentStarts(t *testing.T) {
	env := pentominousEnv(t)
	gameTestWAL(t, env)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		var responses [8]map[string]any
		var wg sync.WaitGroup
		start := make(chan struct{})
		for i := range responses {
			wg.Go(func() {
				<-start
				responses[i] = p.call(http.MethodPost, pentominousPath+"/start", map[string]int{"level": 2})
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
		session, err := model.GetLatestGameSession(p.user.Id, gamePentominous)
		require.NoError(t, err)
		require.NotNil(t, session)
		assert.Equal(t, boards[session.Id], p.ok(http.MethodGet, pentominousPath+"/state", nil)["session"])
		_, walls, err := pentominous.Generate(2, uint32(session.Seed))
		require.NoError(t, err)
		old := map[string]any{"session_id": session.Id, "hWalls": walls.HWalls, "vWalls": walls.VWalls}
		// Reproduce a second committed playing row surviving a concurrent start.
		session.Id = 0
		require.NoError(t, env.db.Create(session).Error)
		time.Sleep(180 * time.Second)
		missing := gameMessage(i18n.MsgGameSessionNotFound)
		assert.Equal(t, missing, p.fails(http.MethodPost, pentominousSubmit, old))
		assert.EqualValues(t, 1, p.ok(http.MethodPost, pentominousFinish, map[string]any{"session_id": session.Id, "hWalls": walls.HWalls, "vWalls": walls.VWalls})["reward"])
		assert.Nil(t, p.ok(http.MethodGet, pentominousPath+"/state", nil)["session"])
		assert.Equal(t, missing, p.fails(http.MethodPost, pentominousFinish, old))
		assert.Equal(t, 1.0, p.balance())
	})
}

func TestPentominousCorruptState(t *testing.T) {
	env := pentominousEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		body := pentominousAnswer(t, p, 2)
		session, err := model.GetLatestGameSession(p.user.Id, gamePentominous)
		require.NoError(t, err)
		require.NotNil(t, session)
		time.Sleep(180 * time.Second)
		var damaged pentominousState
		require.NoError(t, common.UnmarshalJsonStr(session.State, &damaged))
		for _, row := range damaged.Clues {
			for c := range row {
				row[c] = pentominous.NoClue
			}
		}
		missingClues, err := common.Marshal(damaged)
		require.NoError(t, err)
		for _, raw := range []string{
			string(missingClues),
			strings.TrimSuffix(session.State, "}") + `,"c\u006fls":6}`,
			strings.Replace(session.State, `""`, "null", 1),
			strings.Replace(session.State, `""`, `"Q"`, 1),
			strings.Replace(session.State, `"clues":`, `"missing":`, 1),
			strings.Replace(session.State, `"rows":`, `"unknown":`, 1),
			strings.Replace(session.State, `"clues":[[`, `"clues":[[0,`, 1),
		} {
			require.NoError(t, env.db.Model(&model.GameSession{}).Where("id = ?", session.Id).Update("state", raw).Error)
			assert.Nil(t, p.ok(http.MethodGet, pentominousPath+"/state", nil)["session"])
			assert.Equal(t, gameMessage(i18n.MsgGameReplayInvalid), p.fails(http.MethodPost, pentominousSubmit, body))
		}
		assert.Zero(t, p.balance())
	})
}

func TestPentominousDailyLimit(t *testing.T) {
	env := pentominousEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		for i, level := range []int{1, 2, 3} {
			body := pentominousAnswer(t, p, level)
			time.Sleep(180 * time.Second)
			data := p.ok(http.MethodPost, pentominousSubmit, body)
			assert.EqualValues(t, []int{0, 1, 0}[i], data["reward"])
			assert.EqualValues(t, []int{180, 360, 540}[i], data["progress"].(map[string]any)["seconds_today"])
		}
		assert.Equal(t, 1.0, p.balance())
	})
}

func TestPentominousRestoredDeadline(t *testing.T) {
	env := pentominousEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		for _, clock := range []string{"created_at", "started_at_ns", "cached"} {
			body := pentominousAnswer(t, player, 2)
			session, err := model.GetLatestGameSession(player.user.Id, gamePentominous)
			require.NoError(t, err)
			require.NotNil(t, session)
			var state pentominousState
			require.True(t, state.load(session))
			// An evicted clock must never let the newer timestamp extend the
			// earlier one's deadline, even by a fraction of a second.
			if clock != "cached" {
				pentominousStarts.Delete(pentominousClockFor(session))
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
			assert.Nil(t, player.ok(http.MethodGet, pentominousPath+"/state", nil)["session"], clock)
			assert.Equal(t, gameMessage(i18n.MsgGameSessionExpired), player.fails(http.MethodPost, pentominousFinish, body), clock)
		}
		assert.Zero(t, player.balance())
	})
}

func TestPentominousStartWaitIsNotPlayTime(t *testing.T) {
	env := pentominousEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		// A delayed write must not let a player submit immediately or
		// reach the reward threshold a second before the board is old enough.
		require.NoError(t, env.db.Callback().Create().Before("gorm:create").Register("test:pentominous_start_wait", func(tx *gorm.DB) {
			if tx.Statement.Table == "game_sessions" {
				time.Sleep(20 * time.Second)
			}
		}))
		start := player.ok(http.MethodPost, pentominousPath+"/start", map[string]int{"level": 2})
		session, err := model.GetUserGameSession(player.user.Id, gamePentominous, int(start["session_id"].(float64)))
		require.NoError(t, err)
		var state pentominousState
		require.True(t, state.load(session))
		assert.Equal(t, time.Now().UnixNano(), state.StartedAtNS)
		assert.Equal(t, time.Now().Unix(), session.CreatedAt)
		assert.Equal(t, session.CreatedAt, session.PlayedAt)
		_, walls, err := pentominous.Generate(2, uint32(session.Seed))
		require.NoError(t, err)
		answer := map[string]any{"session_id": session.Id, "hWalls": walls.HWalls, "vWalls": walls.VWalls}
		assert.Equal(t, gameMessage(i18n.MsgGameReplayInvalid), player.fails(http.MethodPost, pentominousPath+"/submit", answer))

		pentominousStarts.Delete(pentominousClockFor(session))
		time.Sleep(180*time.Second - time.Nanosecond)
		result := player.ok(http.MethodPost, pentominousPath+"/finish", answer)
		assert.Zero(t, result["reward"])
		assert.EqualValues(t, 179, result["progress"].(map[string]any)["seconds_today"])
		assert.Zero(t, player.balance())
	})
}

func TestPentominousFailedStartKeepsPreviousRound(t *testing.T) {
	env := pentominousEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		answer := pentominousAnswer(t, p, 2)
		before := p.ok(http.MethodGet, pentominousPath+"/state", nil)
		// Fail the timestamp write after the old row was removed and the
		// replacement was inserted. Both changes must roll back together.
		require.NoError(t, env.db.Callback().Update().Before("gorm:update").Register("test:pentominous_start_failure", func(tx *gorm.DB) {
			if tx.Statement.Table == "game_sessions" {
				tx.AddError(errors.New("failed to persist start time"))
			}
		}))
		time.Sleep(90 * time.Second)
		assert.Equal(t, gameMessage(i18n.MsgGameStartFailed), p.fails(http.MethodPost, pentominousPath+"/start", map[string]int{"level": 3}))
		require.NoError(t, env.db.Callback().Update().Remove("test:pentominous_start_failure"))
		assert.Equal(t, before, p.ok(http.MethodGet, pentominousPath+"/state", nil))
		time.Sleep(90 * time.Second)
		result := p.ok(http.MethodPost, pentominousFinish, answer)
		assert.EqualValues(t, 180, result["progress"].(map[string]any)["seconds_today"])
		assert.EqualValues(t, 1, result["reward"])
	})
}

func TestPentominousRoundClockIsolation(t *testing.T) {
	env := pentominousEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		// Simulate a delay between the transaction's timestamp write and
		// commit. The reward boundary must match that of a restored round.
		require.NoError(t, env.db.Callback().Update().After("gorm:update").Register("test:pentominous_commit_delay", func(tx *gorm.DB) {
			if tx.Statement.Table == "game_sessions" {
				time.Sleep(time.Nanosecond)
			}
		}))
		answer := pentominousAnswer(t, p, 2)
		session, err := model.GetLatestGameSession(p.user.Id, gamePentominous)
		require.NoError(t, err)
		require.NotNil(t, session)
		var state pentominousState
		require.True(t, state.load(session))
		// Each unrelated clock differs by a single part of the identity.
		foreign, previous, reused := *session, *session, *session
		foreign.UserId++
		previous.Id++
		reused.Seed ^= 1
		for _, other := range []*model.GameSession{&foreign, &previous, &reused} {
			key := pentominousClockFor(other)
			pentominousStarts.Set(key, time.Now().Add(time.Hour))
			defer pentominousStarts.Delete(key)
		}
		time.Sleep(time.Until(time.Unix(0, state.StartedAtNS).Add(180 * time.Second)))
		require.NotNil(t, p.ok(http.MethodGet, pentominousPath+"/state", nil)["session"])
		result := p.ok(http.MethodPost, pentominousFinish, answer)
		assert.EqualValues(t, 180, result["progress"].(map[string]any)["seconds_today"])
		assert.EqualValues(t, 1, result["reward"])
	})
}

func TestPentominousMonotonicExpiryDuringSettlement(t *testing.T) {
	env := pentominousEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		answer := pentominousAnswer(t, p, 2)
		session, err := model.GetLatestGameSession(p.user.Id, gamePentominous)
		require.NoError(t, err)
		require.NotNil(t, session)
		// Only the monotonic deadline expires during the log write. The
		// transaction must retain its reading even if the cache evicts it.
		key := pentominousClockFor(session)
		pentominousStarts.Set(key, time.Now().Add(-time.Second))
		defer pentominousStarts.Delete(key)
		require.NoError(t, env.db.Callback().Create().After("gorm:create").Register("test:pentominous_evict", func(tx *gorm.DB) {
			if _, ok := tx.Statement.Dest.(*model.GameCoinLog); ok {
				pentominousStarts.Delete(key)
				time.Sleep(time.Nanosecond)
			}
		}))
		time.Sleep((skillSessionTTL - 1) * time.Second)
		require.NotNil(t, p.ok(http.MethodGet, pentominousPath+"/state", nil)["session"])
		assert.Equal(t, gameMessage(i18n.MsgGameSessionExpired), p.fails(http.MethodPost, pentominousFinish, answer))
		stored, err := model.GetUserGameSession(p.user.Id, gamePentominous, session.Id)
		require.NoError(t, err)
		assert.Equal(t, session, stored)
		assert.Zero(t, p.balance())
		info := p.ok(http.MethodGet, pentominousPath, nil)
		assert.Zero(t, info["progress"].(map[string]any)["plays_today"])
	})
}

func TestPentominousSubmitWaitIsNotPlayTime(t *testing.T) {
	env := pentominousEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		body := pentominousAnswer(t, player, 2)
		// Cross each boundary while the request waits to read its session.
		require.NoError(t, env.db.Callback().Query().Before("gorm:query").Register("test:pentominous_read_wait", func(tx *gorm.DB) {
			if tx.Statement.Table == "game_sessions" {
				time.Sleep(time.Nanosecond)
			}
		}))
		start := time.Now()
		time.Sleep(7500*time.Millisecond - time.Nanosecond)
		assert.Equal(t, gameMessage(i18n.MsgGameReplayInvalid), player.fails(http.MethodPost, pentominousPath+"/submit", body))
		require.GreaterOrEqual(t, time.Since(start), 7500*time.Millisecond)
		time.Sleep(time.Until(start.Add(180*time.Second - time.Nanosecond)))
		result := player.ok(http.MethodPost, pentominousPath+"/finish", body)
		assert.EqualValues(t, 179, result["progress"].(map[string]any)["seconds_today"])
		assert.Equal(t, model.GameRewardLimitedByTime, result["limited_by"])
		assert.Zero(t, result["reward"])
		assert.Zero(t, player.balance())
	})
}

func TestGamePentominousConcurrentFinishCreditsOnce(t *testing.T) {
	env := pentominousEnv(t)
	gameTestWAL(t, env)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		// Two different partitions share a horizontal I along the bottom.
		puzzle, first, err := pentominous.Generate(2, 0)
		require.NoError(t, err)
		_, second, err := pentominous.Generate(2, 1)
		require.NoError(t, err)
		for _, row := range puzzle.Clues {
			for c := range row {
				row[c] = pentominous.NoClue
			}
		}
		puzzle.Clues[4][1] = "I"
		require.NotEqual(t, first, second)
		require.True(t, pentominous.Verify(puzzle, first))
		require.True(t, pentominous.Verify(puzzle, second))
		session, err := model.CreateTimedGameSession(p.user.Id, gamePentominous, 0, func(start time.Time) (string, error) {
			wire, err := common.Marshal(pentominousState{Puzzle: puzzle, StartedAtNS: start.UnixNano()})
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
				walls := []pentominous.Walls{first, second}[i%2]
				body := map[string]any{"session_id": session.Id, "hWalls": walls.HWalls, "vWalls": walls.VWalls}
				responses[i] = p.call(http.MethodPost, []string{pentominousSubmit, pentominousFinish}[i%2], body)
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
		walls := first
		walls.HWalls[0][0] ^= 1
		invalid := map[string]any{"session_id": session.Id, "hWalls": walls.HWalls, "vWalls": walls.VWalls}
		assert.Equal(t, gameMessage(i18n.MsgGameReplayInvalid), p.fails(http.MethodPost, pentominousFinish, invalid))
		assert.Equal(t, receipt, p.ok(http.MethodPost, pentominousSubmit, map[string]any{"session_id": session.Id, "hWalls": second.HWalls, "vWalls": second.VWalls}))
	})
}

func TestGamePentominousSupersededAfterRead(t *testing.T) {
	env := pentominousEnv(t)
	gameTestWAL(t, env)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		body := pentominousAnswer(t, player, 2)
		old, err := model.GetLatestGameSession(player.user.Id, gamePentominous)
		require.NoError(t, err)
		require.NotNil(t, old)
		time.Sleep(180 * time.Second)
		// Leave both rows in place, as with overlapping starts. The read
		// already returned the old board when the other writer commits.
		newest := *old
		newest.Id = 0
		require.NoError(t, env.db.Callback().Query().After("gorm:query").Register("test:pentominous_newer_round", func(tx *gorm.DB) {
			if tx.Statement.Table == "game_sessions" && newest.Id == 0 {
				tx.AddError(env.db.Create(&newest).Error)
			}
		}))

		assert.Equal(t, gameMessage(i18n.MsgGameSessionNotFound), player.fails(http.MethodPost, pentominousPath+"/finish", body))
		require.Greater(t, newest.Id, old.Id)
		stored, err := model.GetUserGameSession(player.user.Id, gamePentominous, old.Id)
		require.NoError(t, err)
		assert.Equal(t, model.GameSessionStatusPlaying, stored.Status)
		assert.Zero(t, player.balance())
		info := player.ok(http.MethodGet, pentominousPath, nil)
		assert.Zero(t, info["progress"].(map[string]any)["plays_today"])
		body["session_id"] = newest.Id
		assert.EqualValues(t, 1, player.ok(http.MethodPost, pentominousPath+"/submit", body)["reward"])
		assert.Nil(t, player.ok(http.MethodGet, pentominousPath+"/state", nil)["session"])
		assert.Equal(t, 1.0, player.balance())
	})
}
