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
	"errors"
	"fmt"
	"maps"
	"net/http"
	"net/http/httptest"
	"regexp"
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
	"github.com/QuantumNous/new-api/pkg/sashigane"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

const (
	sashiganePath   = "/api/game/sashigane"
	sashiganeFinish = sashiganePath + "/finish"
	sashiganeSubmit = sashiganePath + "/submit"
)

func sashiganeEnv(t *testing.T) *gameTestEnv {
	t.Helper()
	require.NoError(t, i18n.Init())
	return newGameTestEnv(t, gameSetting(func(s *operation_setting.GameSetting) {
		s.Sashigane.Enabled = true
	}))
}

func sashiganeBody(id int, e sashigane.Edges) map[string]any {
	return map[string]any{"session_id": id, "hEdges": e.HEdges, "vEdges": e.VEdges}
}

func sashiganeAnswer(t *testing.T, player *gamePlayer, level int) map[string]any {
	t.Helper()
	view := player.ok(http.MethodPost, sashiganePath+"/start", map[string]int{"level": level})
	id := int(view["session_id"].(float64))
	session, err := model.GetUserGameSession(player.user.Id, gameSashigane, id)
	require.NoError(t, err)
	_, grid, err := sashigane.Generate(level, uint32(session.Seed))
	require.NoError(t, err)
	return sashiganeBody(id, grid)
}

func TestGameSashiganeDisabled(t *testing.T) {
	require.NoError(t, i18n.Init())
	player := newGameTestEnv(t, gameSetting(nil)).player(0, gameTestIpA)
	player.fails(http.MethodGet, sashiganePath, nil)
	player.fails(http.MethodGet, sashiganePath+"/state", nil)
	player.fails(http.MethodPost, sashiganeSubmit, nil)
	player.fails(http.MethodPost, sashiganeFinish, nil)
	assert.Equal(t, gameMessage(i18n.MsgGamePlayDisabled), player.fails(http.MethodPost, sashiganePath+"/start", map[string]int{"level": 1}))
}

func TestGameSashiganePublicCluesOnly(t *testing.T) {
	p := sashiganeEnv(t).player(0, gameTestIpA)
	info := p.ok(http.MethodGet, sashiganePath, nil)
	assert.Equal(t, gameSashigane, info["key"])
	assert.Equal(t, "skill", info["kind"])
	assert.Equal(t, map[string]any{"session": nil}, p.ok(http.MethodGet, sashiganePath+"/state", nil))
	assert.ElementsMatch(t, []string{"key", "kind", "enabled", "balance", "symbol", "play_turnstile", "game_day", "server_time", "day_ends_at", "best_score", "progress", "rule", "free_daily_limit", "levels"}, slices.Collect(maps.Keys(info)))
	assert.Equal(t, []any{map[string]any{"level": 1.0, "size": 6.0}, map[string]any{"level": 2.0, "size": 7.0}, map[string]any{"level": 3.0, "size": 8.0}}, info["levels"])
	for level := 1; level <= 3; level++ {
		board := p.ok(http.MethodPost, sashiganePath+"/start", map[string]int{"level": level})
		assert.Equal(t, level, int(board["level"].(float64)))
		assert.ElementsMatch(t, []string{"level", "size", "session_id", "clues"}, slices.Collect(maps.Keys(board)))
		state := p.ok(http.MethodGet, sashiganePath+"/state", nil)
		assert.Equal(t, map[string]any{"session": board}, state)
		session, err := model.GetPlayingGameSession(p.user.Id, gameSashigane)
		require.NoError(t, err)
		require.NotNil(t, session)
		puzzle, _, err := sashigane.Generate(level, uint32(session.Seed))
		require.NoError(t, err)
		wire, err := common.Marshal(board)
		require.NoError(t, err)
		var public sashigane.Puzzle
		require.NoError(t, common.Unmarshal(wire, &public))
		assert.Equal(t, puzzle, public)
		var stored map[string]any
		require.NoError(t, common.UnmarshalJsonStr(session.State, &stored))
		assert.ElementsMatch(t, []string{"level", "size", "clues", "started_at_ns"}, slices.Collect(maps.Keys(stored)))
		private := strings.TrimSuffix(session.State, "}") + `,"seed":12,"solution":[[1]],"detail":{"key":"secret"},"CLUES":null}`
		require.NoError(t, p.env.db.Model(session).Update("state", private).Error)
		assert.Equal(t, state, p.ok(http.MethodGet, sashiganePath+"/state", nil))
	}
}

func TestGameSashiganeInfoHidesDatabaseErrors(t *testing.T) {
	for _, query := range []string{"progress", "balance"} {
		t.Run(query, func(t *testing.T) {
			env := sashiganeEnv(t)
			player := env.player(0, gameTestIpA)
			private := errors.New("private database detail: seed, solution")
			if query == "progress" {
				require.NoError(t, env.db.Callback().Row().Before("gorm:row").Register("sashigane:progress", func(tx *gorm.DB) {
					if _, ok := tx.Statement.Model.(*model.GameRewardDay); ok {
						tx.AddError(private)
					}
				}))
			} else {
				require.NoError(t, env.db.Callback().Query().Before("gorm:query").Register("sashigane:balance", func(tx *gorm.DB) {
					if _, ok := tx.Statement.Dest.(*[]model.GameCoinAccount); ok {
						tx.AddError(private)
					}
				}))
			}
			response := player.call(http.MethodGet, sashiganePath, nil)
			assert.Equal(t, map[string]any{
				"success": false, "message": i18n.Translate(i18n.DefaultLang, i18n.MsgGamePlayFailed),
			}, response)
		})
	}
}

func rejectSashiganeJSON(t *testing.T, p *gamePlayer, path, raw, message string) {
	t.Helper()
	req := httptest.NewRequest(http.MethodPost, sashiganePath+path, strings.NewReader(raw))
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

func TestGameSashiganeStrictJSON(t *testing.T) {
	env := sashiganeEnv(t)
	p := env.player(0, gameTestIpA)
	invalidStart := gameMessage(i18n.MsgInvalidParams)
	for _, raw := range []string{
		"null", "{}", `{"level":null}`, `{"level":-0}`, `{"level":0}`, `{"level":4}`,
		`{"level":1.0}`, `{"level":1e0}`, `{"le\u0076el":1,"level":2}`, `{"level":1.5}`, `{"level":"1"}`, `{"Level":1}`, `{"level":1,"level":2}`,
		`{"level":1,"seed":0}`, `{"level":1}{}`, "{\"level\":1}\x00", `{"level":1}` + strings.Repeat(" ", gameRequestMaxBytes),
	} {
		rejectSashiganeJSON(t, p, "/start", raw, invalidStart)
	}

	synctest.Test(t, func(t *testing.T) {
		answer := sashiganeAnswer(t, p, 1)
		time.Sleep(10 * time.Second)
		h, err := common.Marshal(answer["hEdges"])
		require.NoError(t, err)
		v, err := common.Marshal(answer["vEdges"])
		require.NoError(t, err)
		prefix := fmt.Sprintf(`{"session_id":%d,`, answer["session_id"])
		suffix := `"hEdges":` + string(h) + `,"vEdges":` + string(v) + "}"
		wire := prefix + suffix
		invalid := gameMessage(i18n.MsgGameReplayInvalid)
		for _, raw := range []string{
			wire + "{}", wire + "x", wire + "\x00", wire + strings.Repeat(" ", gameRequestMaxBytes),
			prefix + `"seed":0,` + suffix, prefix + `"level":1,` + suffix, prefix + `"size":6,` + suffix,
			prefix + `"h\u0045dges":[],` + suffix, prefix + `"vEdges":null,` + suffix, prefix + `"session_id":1,` + suffix,
			prefix + `"hEdges":` + string(h) + "}", prefix + `"vEdges":` + string(v) + "}",
			strings.Replace(wire, "hEdges", "HEdges", 1), strings.Replace(wire, "session_id", "Session_ID", 1),
		} {
			rejectSashiganeJSON(t, p, "/finish", raw, invalid)
		}
		time.Sleep(time.Minute + time.Nanosecond)
		for _, id := range []string{"null", "-0", "1e0", "1.0", `"1"`, "18446744073709551616"} {
			rejectSashiganeJSON(t, p, "/submit", `{"session_id":`+id+","+suffix, invalid)
		}
		for _, matrix := range []string{string(h), string(v)} {
			time.Sleep(time.Minute + time.Nanosecond)
			for _, bad := range []string{"null", "[]", "[null]", "[[1]]", strings.Replace(matrix, "[[", "[[1,", 1)} {
				rejectSashiganeJSON(t, p, "/submit", strings.Replace(wire, matrix, bad, 1), invalid)
			}
			for _, cell := range []string{"null", "false", "true", "2", "-1", "0.0", "0e0", "-0", "1.5", `"0"`, "{}"} {
				bad := strings.Replace(matrix, "0", cell, 1)
				rejectSashiganeJSON(t, p, "/submit", strings.Replace(wire, matrix, bad, 1), invalid)
			}
		}
		assert.EqualValues(t, 1, p.ok(http.MethodPost, sashiganeFinish, answer)["score"])
	})
}

func TestGameSashiganeTimeAndReceipt(t *testing.T) {
	for _, tc := range []struct {
		level, seconds, reward int
		restart                bool
	}{
		{1, 9, 0, false}, {2, 12, 0, true}, {3, 16, 0, false},
		{2, 179, 0, false}, {3, 179, 0, true}, {2, 180, 1, true}, {3, 180, 1, false},
	} {
		t.Run(fmt.Sprintf("%d/%d", tc.level, tc.seconds), func(t *testing.T) {
			env := sashiganeEnv(t)
			synctest.Test(t, func(t *testing.T) {
				p := env.player(0, gameTestIpA)
				time.Sleep(875 * time.Millisecond)
				body := sashiganeAnswer(t, p, tc.level)
				session, err := model.GetLatestGameSession(p.user.Id, gameSashigane)
				require.NoError(t, err)
				require.NotNil(t, session)
				var state sashiganeState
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
					assert.Equal(t, gameMessage(i18n.MsgGameReplayInvalid), p.fails(http.MethodPost, sashiganeFinish, body))
					time.Sleep(time.Nanosecond)
				} else if tc.seconds == 179 && tc.restart {
					time.Sleep(180*time.Second - time.Nanosecond)
				} else {
					time.Sleep(time.Duration(tc.seconds) * time.Second)
				}
				first := p.ok(http.MethodPost, sashiganeSubmit, body)
				assert.ElementsMatch(t, []string{"session_id", "score", "reward", "balance", "best_score", "limited_by", "progress", "rule", "free_daily_limit"}, slices.Collect(maps.Keys(first)))
				assert.ElementsMatch(t, []string{"daily_rewards", "min_seconds_per_coin", "tiers"}, slices.Collect(maps.Keys(first["rule"].(map[string]any))))
				progress := first["progress"].(map[string]any)
				assert.ElementsMatch(t, []string{"plays_today", "rewards_today", "ip_rewards_today", "earned_today", "free_earned_today", "ip_free_earned_today", "seconds_today", "pending_reward"}, slices.Collect(maps.Keys(progress)))
				assert.EqualValues(t, tc.seconds, progress["seconds_today"])
				assert.EqualValues(t, tc.reward, first["reward"])
				assert.EqualValues(t, tc.level, first["score"])
				assert.Nil(t, p.ok(http.MethodGet, sashiganePath+"/state", nil)["session"])
				time.Sleep(skillSessionTTL*time.Second + time.Nanosecond)
				next := sashiganeAnswer(t, p, 1)
				assert.Equal(t, first, p.ok(http.MethodPost, sashiganeFinish, body))
				assert.EqualValues(t, next["session_id"], p.ok(http.MethodGet, sashiganePath+"/state", nil)["session"].(map[string]any)["session_id"])
				assert.EqualValues(t, tc.reward, p.balance())
			})
		})
	}
}

func TestGameSashiganeExpiryDuringSettlement(t *testing.T) {
	env := sashiganeEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		other := env.player(0, gameTestIpB)
		body := sashiganeAnswer(t, p, 2)
		atLimit := sashiganeAnswer(t, other, 2)
		before, err := model.GetLatestGameSession(p.user.Id, gameSashigane)
		require.NoError(t, err)
		require.NotNil(t, before)
		account, err := model.GetGameCoinAccount(p.user.Id)
		require.NoError(t, err)
		assert.Equal(t, gameMessage(i18n.MsgGameSessionNotFound), other.fails(http.MethodPost, sashiganeFinish, body))
		time.Sleep(skillSessionTTL * time.Second)
		assert.NotNil(t, p.ok(http.MethodGet, sashiganePath+"/state", nil)["session"])
		assert.EqualValues(t, 1, other.ok(http.MethodPost, sashiganeFinish, atLimit)["reward"])
		// Simulate a wallet/log lock becoming available just after the TTL.
		require.NoError(t, env.db.Callback().Create().Before("gorm:create").Register("sashigane:delay-log", func(tx *gorm.DB) {
			if _, ok := tx.Statement.Dest.(*model.GameCoinLog); ok {
				time.Sleep(time.Nanosecond)
			}
		}))
		expired := gameMessage(i18n.MsgGameSessionExpired)
		assert.Equal(t, expired, p.fails(http.MethodPost, sashiganeSubmit, body))
		assert.Nil(t, p.ok(http.MethodGet, sashiganePath+"/state", nil)["session"])
		assert.Equal(t, expired, p.fails(http.MethodPost, sashiganeFinish, body))
		after, err := model.GetLatestGameSession(p.user.Id, gameSashigane)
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

func TestSashiganeDeadlineAfterSessionLock(t *testing.T) {
	env := sashiganeEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		answer := sashiganeAnswer(t, p, 2)
		session, err := model.GetUserGameSession(p.user.Id, gameSashigane, answer["session_id"].(int))
		require.NoError(t, err)
		// Exercise the persisted deadline alone, without an Expired callback
		// that could hide a dropped Deadline between controller and model.
		deadline := time.Now().Add(skillSessionTTL * time.Second)
		time.Sleep(time.Until(deadline))
		require.NoError(t, env.db.Callback().Update().After("gorm:update").Register("sashigane:session-lock", func(tx *gorm.DB) {
			if tx.Statement.Table == "game_sessions" {
				time.Sleep(time.Nanosecond)
			}
		}))
		rec := httptest.NewRecorder()
		ctx, _ := gin.CreateTestContext(rec)
		ctx.Request = httptest.NewRequest(http.MethodPost, sashiganeFinish, nil)
		ctx.Request.RemoteAddr = p.ip + ":1234"
		result := settleSkillSession(ctx, "曲尺折域", operation_setting.GetGameSetting().Sashigane, session, skillOutcome{
			Score: 2, Seconds: 180, Deadline: deadline,
		})
		require.Nil(t, result)
		var response map[string]any
		require.NoError(t, common.Unmarshal(rec.Body.Bytes(), &response))
		assert.Equal(t, gameMessage(i18n.MsgGameSessionExpired), response["message"])
		after, err := model.GetLatestGameSession(p.user.Id, gameSashigane)
		require.NoError(t, err)
		assert.Equal(t, session, after)
		assert.Zero(t, p.balance())
	})
}

func TestGameSashiganeConcurrentStarts(t *testing.T) {
	env := sashiganeEnv(t)
	gameTestWAL(t, env)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		var responses [8]map[string]any
		var wg sync.WaitGroup
		start := make(chan struct{})
		for i := range responses {
			wg.Go(func() {
				<-start
				responses[i] = p.call(http.MethodPost, sashiganePath+"/start", map[string]int{"level": 2})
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
		session, err := model.GetLatestGameSession(p.user.Id, gameSashigane)
		require.NoError(t, err)
		require.NotNil(t, session)
		assert.Equal(t, boards[session.Id], p.ok(http.MethodGet, sashiganePath+"/state", nil)["session"])
		_, grid, err := sashigane.Generate(2, uint32(session.Seed))
		require.NoError(t, err)
		old := sashiganeBody(session.Id, grid)
		// Reproduce a second committed playing row surviving a concurrent start.
		session.Id = 0
		require.NoError(t, env.db.Create(session).Error)
		time.Sleep(180 * time.Second)
		missing := gameMessage(i18n.MsgGameSessionNotFound)
		assert.Equal(t, missing, p.fails(http.MethodPost, sashiganeSubmit, old))
		assert.EqualValues(t, 1, p.ok(http.MethodPost, sashiganeFinish, sashiganeBody(session.Id, grid))["reward"])
		assert.Nil(t, p.ok(http.MethodGet, sashiganePath+"/state", nil)["session"])
		assert.Equal(t, missing, p.fails(http.MethodPost, sashiganeFinish, old))
		assert.Equal(t, 1.0, p.balance())
	})
}

func TestSashiganeCorruptState(t *testing.T) {
	env := sashiganeEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		body := sashiganeAnswer(t, p, 2)
		session, err := model.GetLatestGameSession(p.user.Id, gameSashigane)
		require.NoError(t, err)
		require.NotNil(t, session)
		time.Sleep(180 * time.Second)
		for _, raw := range []string{
			strings.TrimSuffix(session.State, "}") + `,"si\u007ae":7}`,
			strings.Replace(session.State, `"clues":`, `"missing":`, 1),
			strings.Replace(session.State, `"clues":[`, `"clues":[null,`, 1),
			strings.Replace(session.State, `"r":`, `"r":null,"r":`, 1),
			regexp.MustCompile(`"c":[0-9]+`).ReplaceAllString(session.State, `"c":-0`),
			strings.Replace(session.State, `"circle"`, `"square"`, 1),
			strings.Replace(session.State, `"arrow"`, `"circle"`, 1),
			regexp.MustCompile(`"number":[0-9]+`).ReplaceAllString(session.State, `"number":0`),
			strings.Replace(session.State, `"type":`, `"solution":[],"type":`, 1),
		} {
			require.NoError(t, env.db.Model(&model.GameSession{}).Where("id = ?", session.Id).Update("state", raw).Error)
			assert.Nil(t, p.ok(http.MethodGet, sashiganePath+"/state", nil)["session"])
			assert.Equal(t, gameMessage(i18n.MsgGameReplayInvalid), p.fails(http.MethodPost, sashiganeSubmit, body))
		}
		assert.Zero(t, p.balance())
	})
}

func TestSashiganeDailyLimit(t *testing.T) {
	env := sashiganeEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		for i, level := range []int{1, 2, 3} {
			body := sashiganeAnswer(t, p, level)
			time.Sleep(180 * time.Second)
			data := p.ok(http.MethodPost, sashiganeSubmit, body)
			assert.EqualValues(t, []int{0, 1, 0}[i], data["reward"])
			assert.EqualValues(t, []int{180, 360, 540}[i], data["progress"].(map[string]any)["seconds_today"])
		}
		assert.Equal(t, 1.0, p.balance())
	})
}

func TestSashiganeRestoredDeadline(t *testing.T) {
	env := sashiganeEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		for _, clock := range []string{"created_at", "started_at_ns", "cached"} {
			body := sashiganeAnswer(t, player, 2)
			session, err := model.GetLatestGameSession(player.user.Id, gameSashigane)
			require.NoError(t, err)
			require.NotNil(t, session)
			var state sashiganeState
			require.True(t, state.load(session))
			// An evicted clock must never let the newer timestamp extend the
			// earlier one's deadline, even by a fraction of a second.
			if clock != "cached" {
				sashiganeStarts.Delete(sashiganeClockFor(session))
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
			assert.Nil(t, player.ok(http.MethodGet, sashiganePath+"/state", nil)["session"], clock)
			assert.Equal(t, gameMessage(i18n.MsgGameSessionExpired), player.fails(http.MethodPost, sashiganeFinish, body), clock)
		}
		assert.Zero(t, player.balance())
	})
}

func TestSashiganeStartWaitIsNotPlayTime(t *testing.T) {
	env := sashiganeEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		// A delayed write must not let a player submit immediately or
		// reach the reward threshold a second before the board is old enough.
		require.NoError(t, env.db.Callback().Create().Before("gorm:create").Register("test:sashigane_start_wait", func(tx *gorm.DB) {
			if tx.Statement.Table == "game_sessions" {
				time.Sleep(20 * time.Second)
			}
		}))
		start := player.ok(http.MethodPost, sashiganePath+"/start", map[string]int{"level": 2})
		session, err := model.GetUserGameSession(player.user.Id, gameSashigane, int(start["session_id"].(float64)))
		require.NoError(t, err)
		var state sashiganeState
		require.True(t, state.load(session))
		assert.Equal(t, time.Now().UnixNano(), state.StartedAtNS)
		assert.Equal(t, time.Now().Unix(), session.CreatedAt)
		assert.Equal(t, session.CreatedAt, session.PlayedAt)
		_, grid, err := sashigane.Generate(2, uint32(session.Seed))
		require.NoError(t, err)
		answer := sashiganeBody(session.Id, grid)
		assert.Equal(t, gameMessage(i18n.MsgGameReplayInvalid), player.fails(http.MethodPost, sashiganePath+"/submit", answer))

		sashiganeStarts.Delete(sashiganeClockFor(session))
		time.Sleep(180*time.Second - time.Nanosecond)
		result := player.ok(http.MethodPost, sashiganePath+"/finish", answer)
		assert.Zero(t, result["reward"])
		assert.EqualValues(t, 179, result["progress"].(map[string]any)["seconds_today"])
		assert.Zero(t, player.balance())
	})
}

func TestSashiganeFailedStartKeepsPreviousRound(t *testing.T) {
	env := sashiganeEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		answer := sashiganeAnswer(t, p, 2)
		before := p.ok(http.MethodGet, sashiganePath+"/state", nil)
		// Fail the timestamp write after the old row was removed and the
		// replacement was inserted. Both changes must roll back together.
		require.NoError(t, env.db.Callback().Update().Before("gorm:update").Register("test:sashigane_start_failure", func(tx *gorm.DB) {
			if tx.Statement.Table == "game_sessions" {
				tx.AddError(errors.New("failed to persist start time"))
			}
		}))
		time.Sleep(90 * time.Second)
		assert.Equal(t, gameMessage(i18n.MsgGameStartFailed), p.fails(http.MethodPost, sashiganePath+"/start", map[string]int{"level": 3}))
		require.NoError(t, env.db.Callback().Update().Remove("test:sashigane_start_failure"))
		assert.Equal(t, before, p.ok(http.MethodGet, sashiganePath+"/state", nil))
		time.Sleep(90 * time.Second)
		result := p.ok(http.MethodPost, sashiganeFinish, answer)
		assert.EqualValues(t, 180, result["progress"].(map[string]any)["seconds_today"])
		assert.EqualValues(t, 1, result["reward"])
	})
}

func TestSashiganeRoundClockIsolation(t *testing.T) {
	env := sashiganeEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		// Simulate a delay between the transaction's timestamp write and
		// commit. The reward boundary must match that of a restored round.
		require.NoError(t, env.db.Callback().Update().After("gorm:update").Register("test:sashigane_commit_delay", func(tx *gorm.DB) {
			if tx.Statement.Table == "game_sessions" {
				time.Sleep(time.Nanosecond)
			}
		}))
		answer := sashiganeAnswer(t, p, 2)
		session, err := model.GetLatestGameSession(p.user.Id, gameSashigane)
		require.NoError(t, err)
		require.NotNil(t, session)
		var state sashiganeState
		require.True(t, state.load(session))
		// Each unrelated clock differs by a single part of the identity.
		foreign, previous, reused := *session, *session, *session
		foreign.UserId++
		previous.Id++
		reused.Seed ^= 1
		for _, other := range []*model.GameSession{&foreign, &previous, &reused} {
			key := sashiganeClockFor(other)
			sashiganeStarts.Set(key, time.Now().Add(time.Hour))
			defer sashiganeStarts.Delete(key)
		}
		time.Sleep(time.Until(time.Unix(0, state.StartedAtNS).Add(180 * time.Second)))
		require.NotNil(t, p.ok(http.MethodGet, sashiganePath+"/state", nil)["session"])
		result := p.ok(http.MethodPost, sashiganeFinish, answer)
		assert.EqualValues(t, 180, result["progress"].(map[string]any)["seconds_today"])
		assert.EqualValues(t, 1, result["reward"])
	})
}

func TestSashiganeMonotonicExpiryDuringSettlement(t *testing.T) {
	env := sashiganeEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		answer := sashiganeAnswer(t, p, 2)
		session, err := model.GetLatestGameSession(p.user.Id, gameSashigane)
		require.NoError(t, err)
		require.NotNil(t, session)
		// Only the monotonic deadline expires during the log write. The
		// transaction must retain its reading even if the cache evicts it.
		key := sashiganeClockFor(session)
		sashiganeStarts.Set(key, time.Now().Add(-time.Second))
		defer sashiganeStarts.Delete(key)
		require.NoError(t, env.db.Callback().Create().After("gorm:create").Register("test:sashigane_evict", func(tx *gorm.DB) {
			if _, ok := tx.Statement.Dest.(*model.GameCoinLog); ok {
				sashiganeStarts.Delete(key)
				time.Sleep(time.Nanosecond)
			}
		}))
		time.Sleep((skillSessionTTL - 1) * time.Second)
		require.NotNil(t, p.ok(http.MethodGet, sashiganePath+"/state", nil)["session"])
		assert.Equal(t, gameMessage(i18n.MsgGameSessionExpired), p.fails(http.MethodPost, sashiganeFinish, answer))
		stored, err := model.GetUserGameSession(p.user.Id, gameSashigane, session.Id)
		require.NoError(t, err)
		assert.Equal(t, session, stored)
		assert.Zero(t, p.balance())
		info := p.ok(http.MethodGet, sashiganePath, nil)
		assert.Zero(t, info["progress"].(map[string]any)["plays_today"])
	})
}

func TestSashiganeSubmitWaitIsNotPlayTime(t *testing.T) {
	env := sashiganeEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		body := sashiganeAnswer(t, player, 2)
		// Cross each boundary while the request waits to read its session.
		require.NoError(t, env.db.Callback().Query().Before("gorm:query").Register("test:sashigane_read_wait", func(tx *gorm.DB) {
			if tx.Statement.Table == "game_sessions" {
				time.Sleep(time.Nanosecond)
			}
		}))
		start := time.Now()
		time.Sleep(12250*time.Millisecond - time.Nanosecond)
		assert.Equal(t, gameMessage(i18n.MsgGameReplayInvalid), player.fails(http.MethodPost, sashiganePath+"/submit", body))
		require.GreaterOrEqual(t, time.Since(start), 12250*time.Millisecond)
		time.Sleep(time.Until(start.Add(180*time.Second - time.Nanosecond)))
		result := player.ok(http.MethodPost, sashiganePath+"/finish", body)
		assert.EqualValues(t, 179, result["progress"].(map[string]any)["seconds_today"])
		assert.Equal(t, model.GameRewardLimitedByTime, result["limited_by"])
		assert.Zero(t, result["reward"])
		assert.Zero(t, player.balance())
	})
}

func TestGameSashiganeConcurrentFinishCreditsOnce(t *testing.T) {
	env := sashiganeEnv(t)
	gameTestWAL(t, env)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		// Both tilings have a four-cell bend at (4,1).
		_, grid, err := sashigane.Generate(2, 0)
		require.NoError(t, err)
		_, other, err := sashigane.Generate(2, 2)
		require.NoError(t, err)
		puzzle := sashigane.Puzzle{Level: 2, Size: 7, Clues: []sashigane.Clue{{R: 4, C: 1, Type: "circle", Number: 4}}}
		require.NotEqual(t, grid, other)
		require.True(t, sashigane.Verify(puzzle, grid))
		require.True(t, sashigane.Verify(puzzle, other))
		session, err := model.CreateTimedGameSession(p.user.Id, gameSashigane, 0, func(start time.Time) (string, error) {
			wire, err := common.Marshal(sashiganeState{Puzzle: puzzle, StartedAtNS: start.UnixNano()})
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
				body := sashiganeBody(session.Id, []sashigane.Edges{grid, other}[i%2])
				responses[i] = p.call(http.MethodPost, []string{sashiganeSubmit, sashiganeFinish}[i%2], body)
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
		grid.HEdges[0][0] ^= 1
		invalid := sashiganeBody(session.Id, grid)
		assert.Equal(t, gameMessage(i18n.MsgGameReplayInvalid), p.fails(http.MethodPost, sashiganeFinish, invalid))
		assert.Equal(t, receipt, p.ok(http.MethodPost, sashiganeSubmit, sashiganeBody(session.Id, other)))
	})
}

func TestSashiganeConcurrentReceiptReadFailure(t *testing.T) {
	for _, fail := range []string{"session", "balance"} {
		t.Run(fail, func(t *testing.T) {
			env := sashiganeEnv(t)
			synctest.Test(t, func(t *testing.T) {
				p := env.player(0, gameTestIpA)
				body := sashiganeAnswer(t, p, 2)
				time.Sleep(180 * time.Second)
				// Both requests saw a playing session, then the first won the
				// write lock. Reading its receipt can still fail transiently.
				stale, err := model.GetLatestGameSession(p.user.Id, gameSashigane)
				require.NoError(t, err)
				require.NotNil(t, stale)
				first := p.ok(http.MethodPost, sashiganeSubmit, body)
				require.EqualValues(t, 1, first["reward"])
				const callback = "test:sashigane_receipt_failure"
				require.NoError(t, env.db.Callback().Query().Before("gorm:query").Register(callback, func(tx *gorm.DB) {
					_, session := tx.Statement.Dest.(*[]model.GameSession)
					_, balance := tx.Statement.Dest.(*[]model.GameCoinAccount)
					if fail == "session" && session || fail == "balance" && balance {
						tx.AddError(errors.New("private receipt read failure"))
					}
				}))
				rec := httptest.NewRecorder()
				ctx, _ := gin.CreateTestContext(rec)
				ctx.Request = httptest.NewRequest(http.MethodPost, sashiganeFinish, nil)
				ctx.Request.RemoteAddr = p.ip + ":1234"
				result := settleSkillSession(ctx, "曲尺折域", operation_setting.GetGameSetting().Sashigane, stale, skillOutcome{
					Score: 2, Seconds: 180,
				})
				require.Nil(t, result)
				require.NoError(t, env.db.Callback().Query().Remove(callback))
				assert.Equal(t, http.StatusServiceUnavailable, rec.Code)
				var response map[string]any
				require.NoError(t, common.Unmarshal(rec.Body.Bytes(), &response))
				assert.Equal(t, map[string]any{
					"success": false, "message": gameMessage(i18n.MsgGameFinishFailed),
				}, response)
				assert.Equal(t, first, p.ok(http.MethodPost, sashiganeFinish, body))
				assert.Equal(t, 1.0, p.balance())
			})
		})
	}
}
