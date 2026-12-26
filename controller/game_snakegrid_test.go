// Copyright (C) 2025 QuantumNous
//
// This program is free software: you can redistribute it and/or modify
// it under the terms of the GNU Affero General Public License as published by
// the Free Software Foundation, either version 3 of the License, or
// (at your option) any later version.

package controller

import (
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
	"github.com/QuantumNous/new-api/pkg/snakegrid"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

const (
	snakegridPath      = "/api/game/snakegrid"
	snakegridStart     = snakegridPath + "/start"
	snakegridStatePath = snakegridPath + "/state"
	snakegridFinish    = snakegridPath + "/finish"
	snakegridSubmit    = snakegridPath + "/submit"
)

func snakegridEnv(t *testing.T) *gameTestEnv {
	t.Helper()
	require.NoError(t, i18n.Init())
	return newGameTestEnv(t, gameSetting(func(s *operation_setting.GameSetting) {
		s.Snakegrid.Enabled = true
	}))
}

func snakegridRound(t *testing.T, p *gamePlayer, level int) (*model.GameSession, map[string]any) {
	t.Helper()
	board := p.ok(http.MethodPost, snakegridStart, map[string]int{"level": level})
	session, err := model.GetUserGameSession(p.user.Id, gameSnakegrid, int(board["session_id"].(float64)))
	require.NoError(t, err)
	_, grid, err := snakegrid.Generate(level, uint32(session.Seed))
	require.NoError(t, err)
	return session, map[string]any{"session_id": session.Id, "grid": grid}
}

func TestGameSnakegridDisabled(t *testing.T) {
	require.NoError(t, i18n.Init())
	p := newGameTestEnv(t, gameSetting(nil)).player(0, gameTestIpA)
	p.fails(http.MethodGet, snakegridPath, nil)
	p.fails(http.MethodGet, snakegridStatePath, nil)
	for _, path := range []string{snakegridStart, snakegridSubmit, snakegridFinish} {
		assert.Equal(t, gameMessage(i18n.MsgGamePlayDisabled), p.fails(http.MethodPost, path, map[string]int{"level": 1}))
	}
}

func TestGameSnakegridPublicView(t *testing.T) {
	p := snakegridEnv(t).player(0, gameTestIpA)
	info := p.ok(http.MethodGet, snakegridPath, nil)
	assert.Equal(t, "snakegrid", info["key"])
	assert.Equal(t, "skill", info["kind"])
	assert.ElementsMatch(t, []string{"key", "kind", "enabled", "balance", "symbol", "play_turnstile", "game_day", "server_time", "day_ends_at", "best_score", "progress", "rule", "free_daily_limit", "levels"}, slices.Collect(maps.Keys(info)))
	assert.Equal(t, []any{map[string]any{"level": 1.0, "size": 6.0}, map[string]any{"level": 2.0, "size": 8.0}, map[string]any{"level": 3.0, "size": 10.0}}, info["levels"])

	for level := 1; level <= 3; level++ {
		board := p.ok(http.MethodPost, snakegridStart, map[string]int{"level": level})
		session, err := model.GetPlayingGameSession(p.user.Id, gameSnakegrid)
		require.NoError(t, err)
		require.NotNil(t, session)
		puzzle, _, err := snakegrid.Generate(level, uint32(session.Seed))
		require.NoError(t, err)
		raw, err := common.Marshal(puzzle)
		require.NoError(t, err)
		var expected map[string]any
		require.NoError(t, common.Unmarshal(raw, &expected))
		expected["session_id"] = float64(session.Id)
		assert.ElementsMatch(t, []string{"level", "size", "session_id", "row_clues", "col_clues", "head", "tail", "obstacles"}, slices.Collect(maps.Keys(board)))
		assert.Equal(t, expected, board)
		state := map[string]any{"session": board}
		assert.Equal(t, state, p.ok(http.MethodGet, snakegridStatePath, nil))
		assert.NotContains(t, session.State, `"solution"`)
		assert.NotContains(t, session.State, `"seed"`)
		private := strings.TrimSuffix(session.State, "}") + `,"seed":42,"solution":[[1]],"detail":{"secret":true},"HEAD":null}`
		require.NoError(t, p.env.db.Model(session).Update("state", private).Error)
		assert.Equal(t, state, p.ok(http.MethodGet, snakegridStatePath, nil))
	}
}

func rejectSnakegridJSON(t *testing.T, p *gamePlayer, path, raw, message string) {
	t.Helper()
	req := httptest.NewRequest(http.MethodPost, path, strings.NewReader(raw))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("New-Api-User", strconv.Itoa(p.user.Id))
	req.Header.Set("X-Forwarded-For", p.ip)
	for _, cookie := range p.cookies {
		req.AddCookie(cookie)
	}
	rec := httptest.NewRecorder()
	p.env.router.ServeHTTP(rec, req)
	require.Equal(t, http.StatusOK, rec.Code, "%.150s", raw)
	assert.Equal(t, "no-store", rec.Header().Get("Cache-Control"))
	var response map[string]any
	require.NoError(t, common.Unmarshal(rec.Body.Bytes(), &response))
	assert.Equal(t, false, response["success"], "%.150s", raw)
	assert.Equal(t, message, response["message"], "%.150s", raw)
	assert.Nil(t, response["data"])
}

func TestGameSnakegridStrictJSON(t *testing.T) {
	env := snakegridEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		for _, raw := range []string{
			"null", "[]", "{}", `{"level":null}`, `{"level":-0}`, `{"level":0}`, `{"level":4}`,
			`{"level":1.0}`, `{"level":1e0}`, `{"level":"1"}`, `{"Level":1}`, `{"level":1,"level":2}`,
			`{"le\u0076el":1,"level":2}`, `{"level":1,"seed":0}`, `{"level":1}{}`,
			`{"level":1}` + "\x00", `{"level":1}` + strings.Repeat(" ", gameRequestMaxBytes),
		} {
			rejectSnakegridJSON(t, p, snakegridStart, raw, gameMessage(i18n.MsgInvalidParams))
		}
		assert.Nil(t, p.ok(http.MethodGet, snakegridStatePath, nil)["session"])

		session, answer := snakegridRound(t, p, 1)
		time.Sleep(9 * time.Second)
		encoded, err := common.Marshal(answer["grid"])
		require.NoError(t, err)
		grid := string(encoded)
		prefix := fmt.Sprintf(`{"session_id":%d,`, session.Id)
		wire := prefix + `"grid":` + grid + "}"
		invalid := gameMessage(i18n.MsgGameReplayInvalid)
		for _, raw := range []string{
			wire + "{}", wire + "\x00", wire + strings.Repeat(" ", gameRequestMaxBytes),
			prefix + `"seed":0,"grid":` + grid + "}",
			prefix + `"Grid":` + grid + "}",
			prefix + `"grid":null,"grid":` + grid + "}",
			prefix + `"gri\u0064":[],"grid":` + grid + "}",
			prefix + strings.TrimPrefix(wire, "{"),
			prefix + `"grid":null}`, prefix + `"grid":[]}`, prefix + `"grid":[null]}`,
			prefix + `"grid":[[1]]}`, strings.Replace(wire, "[[", "[[0,", 1),
			strings.Replace(wire, "[[", "["+strings.Repeat("[],", 11)+"[", 1),
		} {
			rejectSnakegridJSON(t, p, snakegridFinish, raw, invalid)
		}
		// Both routes share a per-minute request limit.
		time.Sleep(time.Minute + time.Nanosecond)
		for _, id := range []string{"null", "0", "-0", "-1", "1e0", "1.0", `"1"`, "18446744073709551616"} {
			rejectSnakegridJSON(t, p, snakegridSubmit, `{"session_id":`+id+`,"grid":`+grid+"}", invalid)
		}
		for _, cell := range []string{"null", "false", "true", "2", "-1", "0.0", "0e0", "-0", `"0"`, "{}"} {
			raw := prefix + `"grid":` + strings.Replace(grid, "0", cell, 1) + "}"
			rejectSnakegridJSON(t, p, snakegridSubmit, raw, invalid)
		}
		assert.EqualValues(t, 1, p.ok(http.MethodPost, snakegridFinish, answer)["score"])
	})
}

func TestGameSnakegridTimeAndReceipt(t *testing.T) {
	for _, tc := range []struct {
		level, seconds, reward int
	}{
		{1, 9, 0}, {2, 16, 0}, {3, 25, 0},
		{2, 179, 0}, {3, 179, 0}, {2, 180, 1}, {3, 180, 1},
	} {
		t.Run(fmt.Sprintf("%d/%ds", tc.level, tc.seconds), func(t *testing.T) {
			env := snakegridEnv(t)
			synctest.Test(t, func(t *testing.T) {
				p := env.player(0, gameTestIpA)
				time.Sleep(875 * time.Millisecond)
				session, answer := snakegridRound(t, p, tc.level)
				if tc.level == 3 {
					// Exercise the persisted nanosecond clock after a cache miss.
					snakegridStarts.Delete(snakegridClockFor(session))
				}
				duration := time.Duration(tc.seconds) * time.Second
				if tc.seconds < 179 {
					time.Sleep(duration - time.Nanosecond)
					assert.Equal(t, gameMessage(i18n.MsgGameReplayInvalid), p.fails(http.MethodPost, snakegridFinish, answer))
					time.Sleep(time.Nanosecond)
				} else if tc.seconds == 179 && tc.level == 3 {
					time.Sleep(180*time.Second - time.Nanosecond)
				} else {
					time.Sleep(duration)
				}
				first := p.ok(http.MethodPost, snakegridSubmit, answer)
				assert.ElementsMatch(t, []string{"session_id", "score", "reward", "balance", "best_score", "limited_by", "progress", "rule", "free_daily_limit"}, slices.Collect(maps.Keys(first)))
				assert.ElementsMatch(t, []string{"daily_rewards", "min_seconds_per_coin", "tiers"}, slices.Collect(maps.Keys(first["rule"].(map[string]any))))
				progress := first["progress"].(map[string]any)
				assert.ElementsMatch(t, []string{"plays_today", "rewards_today", "ip_rewards_today", "earned_today", "free_earned_today", "ip_free_earned_today", "seconds_today", "pending_reward"}, slices.Collect(maps.Keys(progress)))
				assert.EqualValues(t, session.Id, first["session_id"])
				assert.EqualValues(t, tc.level, first["score"])
				assert.EqualValues(t, tc.seconds, progress["seconds_today"])
				assert.EqualValues(t, tc.reward, first["reward"])
				assert.EqualValues(t, 1, progress["plays_today"])
				assert.Nil(t, p.ok(http.MethodGet, snakegridStatePath, nil)["session"])

				time.Sleep(skillSessionTTL*time.Second + time.Nanosecond)
				next, _ := snakegridRound(t, p, 1)
				assert.Equal(t, first, p.ok(http.MethodPost, snakegridFinish, answer))
				assert.EqualValues(t, next.Id, p.ok(http.MethodGet, snakegridStatePath, nil)["session"].(map[string]any)["session_id"])
				assert.EqualValues(t, tc.reward, p.balance())
			})
		})
	}
}

func TestSnakegridTimedStartAndSubmitWait(t *testing.T) {
	env := snakegridEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		// CreateTimedGameSession stamps the round after the insert succeeds.
		require.NoError(t, env.db.Callback().Create().Before("gorm:create").Register("snakegrid:insert", func(tx *gorm.DB) {
			if tx.Statement.Table == "game_sessions" {
				time.Sleep(20*time.Second + 875*time.Millisecond)
			}
		}))
		session, answer := snakegridRound(t, p, 2)
		start := time.Now()
		var state snakegridState
		require.NoError(t, common.UnmarshalJsonStr(session.State, &state))
		assert.Equal(t, start.UnixNano(), state.StartedAtNS)
		assert.Equal(t, start.Unix(), session.CreatedAt)
		assert.Equal(t, session.CreatedAt, session.PlayedAt)
		assert.Equal(t, gameMessage(i18n.MsgGameReplayInvalid), p.fails(http.MethodPost, snakegridSubmit, answer))

		// The read crosses both boundaries after the request arrived.
		require.NoError(t, env.db.Callback().Query().Before("gorm:query").Register("snakegrid:read", func(tx *gorm.DB) {
			if tx.Statement.Table == "game_sessions" {
				time.Sleep(time.Nanosecond)
			}
		}))
		time.Sleep(16*time.Second - time.Nanosecond)
		assert.Equal(t, gameMessage(i18n.MsgGameReplayInvalid), p.fails(http.MethodPost, snakegridSubmit, answer))
		require.GreaterOrEqual(t, time.Since(start), 16*time.Second)
		snakegridStarts.Delete(snakegridClockFor(session))
		time.Sleep(time.Until(start.Add(180*time.Second - time.Nanosecond)))
		result := p.ok(http.MethodPost, snakegridFinish, answer)
		assert.EqualValues(t, 179, result["progress"].(map[string]any)["seconds_today"])
		assert.Equal(t, model.GameRewardLimitedByTime, result["limited_by"])
		assert.Zero(t, result["reward"])
		assert.Zero(t, p.balance())
	})
}

func TestSnakegridFailedStartRollsBack(t *testing.T) {
	env := snakegridEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		original, answer := snakegridRound(t, p, 2)
		before := p.ok(http.MethodGet, snakegridStatePath, nil)
		time.Sleep(90 * time.Second)
		// Fail the timestamp write after the old row was deleted and its replacement inserted.
		require.NoError(t, env.db.Callback().Update().Before("gorm:update").Register("snakegrid:stamp", func(tx *gorm.DB) {
			if tx.Statement.Table == "game_sessions" {
				tx.AddError(errors.New("failed to persist start time"))
			}
		}))
		assert.Equal(t, gameMessage(i18n.MsgGameStartFailed), p.fails(http.MethodPost, snakegridStart, map[string]int{"level": 3}))
		require.NoError(t, env.db.Callback().Update().Remove("snakegrid:stamp"))
		current, err := model.GetLatestGameSession(p.user.Id, gameSnakegrid)
		require.NoError(t, err)
		assert.Equal(t, original, current)
		assert.Equal(t, before, p.ok(http.MethodGet, snakegridStatePath, nil))
		time.Sleep(90 * time.Second)
		result := p.ok(http.MethodPost, snakegridFinish, answer)
		assert.EqualValues(t, 180, result["progress"].(map[string]any)["seconds_today"])
		assert.EqualValues(t, 1, result["reward"])
	})
}

func TestGameSnakegridExpiryRollsBackSettlement(t *testing.T) {
	env := snakegridEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		other := env.player(0, gameTestIpB)
		before, answer := snakegridRound(t, p, 2)
		_, atLimit := snakegridRound(t, other, 2)
		assert.Equal(t, gameMessage(i18n.MsgGameSessionNotFound), other.fails(http.MethodPost, snakegridFinish, answer))
		time.Sleep(skillSessionTTL * time.Second)
		assert.NotNil(t, p.ok(http.MethodGet, snakegridStatePath, nil)["session"])
		assert.EqualValues(t, 1, other.ok(http.MethodPost, snakegridFinish, atLimit)["reward"])
		require.NoError(t, env.db.Callback().Create().Before("gorm:create").Register("snakegrid:log", func(tx *gorm.DB) {
			if _, ok := tx.Statement.Dest.(*model.GameCoinLog); ok {
				time.Sleep(time.Nanosecond)
			}
		}))
		expired := gameMessage(i18n.MsgGameSessionExpired)
		assert.Equal(t, expired, p.fails(http.MethodPost, snakegridSubmit, answer))
		assert.Nil(t, p.ok(http.MethodGet, snakegridStatePath, nil)["session"])
		assert.Equal(t, expired, p.fails(http.MethodPost, snakegridFinish, answer))
		after, err := model.GetLatestGameSession(p.user.Id, gameSnakegrid)
		require.NoError(t, err)
		assert.Equal(t, before, after)
		assert.Zero(t, p.balance())
		var count int64
		for _, row := range []any{&model.GameRewardDay{}, &model.GameCoinLog{}} {
			require.NoError(t, env.db.Model(row).Where("user_id = ?", p.user.Id).Count(&count).Error)
			assert.Zero(t, count)
		}
		require.NoError(t, env.db.Model(&model.GameRewardIpDay{}).Where("ip = ?", gameRewardIpKey(p.ip)).Count(&count).Error)
		assert.Zero(t, count)
	})
}

func TestGameSnakegridConcurrentStarts(t *testing.T) {
	env := snakegridEnv(t)
	gameTestWAL(t, env)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		var responses [8]map[string]any
		var wg sync.WaitGroup
		start := make(chan struct{})
		for i := range responses {
			wg.Go(func() {
				<-start
				responses[i] = p.call(http.MethodPost, snakegridStart, map[string]int{"level": 2})
			})
		}
		close(start)
		wg.Wait()
		boards := map[int]map[string]any{}
		for _, res := range responses {
			require.Equal(t, true, res["success"], res["message"])
			board := res["data"].(map[string]any)
			boards[int(board["session_id"].(float64))] = board
		}
		require.Len(t, boards, 8)
		session, err := model.GetLatestGameSession(p.user.Id, gameSnakegrid)
		require.NoError(t, err)
		require.NotNil(t, session)
		assert.Equal(t, slices.Max(slices.Collect(maps.Keys(boards))), session.Id)
		assert.Equal(t, boards[session.Id], p.ok(http.MethodGet, snakegridStatePath, nil)["session"])
		_, grid, err := snakegrid.Generate(2, uint32(session.Seed))
		require.NoError(t, err)
		old := map[string]any{"session_id": session.Id, "grid": grid}
		// Leave a valid playing row behind a newer round, even after the latter settles.
		session.Id = 0
		require.NoError(t, env.db.Create(session).Error)
		time.Sleep(180 * time.Second)
		missing := gameMessage(i18n.MsgGameSessionNotFound)
		assert.Equal(t, missing, p.fails(http.MethodPost, snakegridSubmit, old))
		assert.EqualValues(t, 1, p.ok(http.MethodPost, snakegridFinish, map[string]any{"session_id": session.Id, "grid": grid})["reward"])
		assert.Nil(t, p.ok(http.MethodGet, snakegridStatePath, nil)["session"])
		assert.Equal(t, missing, p.fails(http.MethodPost, snakegridFinish, old))
		assert.Equal(t, 1.0, p.balance())
	})
}

func TestGameSnakegridConcurrentFinishCreditsOnce(t *testing.T) {
	env := snakegridEnv(t)
	gameTestWAL(t, env)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		session, answer := snakegridRound(t, p, 2)
		time.Sleep(180 * time.Second)
		var responses [8]map[string]any
		var wg sync.WaitGroup
		start := make(chan struct{})
		for i := range responses {
			wg.Go(func() {
				<-start
				path := []string{snakegridFinish, snakegridSubmit}[i%2]
				responses[i] = p.call(http.MethodPost, path, answer)
			})
		}
		close(start)
		wg.Wait()
		for _, r := range responses {
			require.Equal(t, true, r["success"], r["message"])
			assert.Equal(t, responses[0]["data"], r["data"])
		}
		receipt := responses[0]["data"].(map[string]any)
		progress := receipt["progress"].(map[string]any)
		assert.EqualValues(t, 1, progress["plays_today"])
		assert.EqualValues(t, 1, progress["rewards_today"])
		assert.EqualValues(t, 180, progress["seconds_today"])
		assert.EqualValues(t, 1, receipt["reward"])
		assert.NotContains(t, receipt, "detail")
		assert.Equal(t, 1.0, p.balance())
		var count int64
		require.NoError(t, env.db.Model(&model.GameCoinLog{}).Where("user_id = ? AND type = ?", p.user.Id, model.GameCoinLogTypeGameReward).Count(&count).Error)
		assert.EqualValues(t, 1, count)

		// A settled receipt still requires a valid solution.
		grid := answer["grid"].([][]int)
		grid[0][0] ^= 1
		assert.Equal(t, gameMessage(i18n.MsgGameReplayInvalid), p.fails(http.MethodPost, snakegridFinish, answer))
		grid[0][0] ^= 1
		assert.Equal(t, receipt, p.ok(http.MethodPost, snakegridSubmit, answer))
		assert.EqualValues(t, session.Id, receipt["session_id"])
	})
}

func TestGameSnakegridAlternativeSettlement(t *testing.T) {
	env := snakegridEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		session, answer := snakegridRound(t, p, 1)
		var state snakegridState
		require.True(t, state.load(session))
		puzzle, original, err := snakegrid.Generate(1, 2366)
		require.NoError(t, err)
		_, alternative, err := snakegrid.Generate(1, 2807)
		require.NoError(t, err)
		state.Puzzle = puzzle
		state.Blocked = []snakegrid.Point{{Row: 2, Col: 0}}
		raw, err := common.Marshal(state)
		require.NoError(t, err)
		require.NoError(t, env.db.Model(session).Updates(map[string]any{"state": string(raw), "seed": 2366}).Error)
		board := p.ok(http.MethodGet, snakegridStatePath, nil)["session"].(map[string]any)
		assert.Equal(t, []any{map[string]any{"row": 2.0, "col": 0.0}}, board["obstacles"])
		assert.NotContains(t, board, "blocked")
		time.Sleep(10 * time.Minute)
		answer["grid"] = alternative
		assert.Equal(t, gameMessage(i18n.MsgGameReplayInvalid), p.fails(http.MethodPost, snakegridSubmit, answer))
		state.Blocked = nil
		raw, err = common.Marshal(state)
		require.NoError(t, err)
		require.NoError(t, env.db.Model(session).Update("state", string(raw)).Error)
		receipt := p.ok(http.MethodPost, snakegridSubmit, answer)
		assert.EqualValues(t, 180, receipt["progress"].(map[string]any)["seconds_today"])
		answer["grid"] = original
		assert.Equal(t, receipt, p.ok(http.MethodPost, snakegridFinish, answer))
	})
}

func TestSnakegridClockIsolation(t *testing.T) {
	env := snakegridEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		session, answer := snakegridRound(t, p, 2)
		foreign, previous, reused := *session, *session, *session
		foreign.UserId++
		previous.Id++
		reused.Seed ^= 1
		for _, other := range []*model.GameSession{&foreign, &previous, &reused} {
			key := snakegridClockFor(other)
			snakegridStarts.Set(key, time.Now().Add(time.Hour))
			defer snakegridStarts.Delete(key)
		}
		time.Sleep(180 * time.Second)
		require.NotNil(t, p.ok(http.MethodGet, snakegridStatePath, nil)["session"])
		result := p.ok(http.MethodPost, snakegridFinish, answer)
		assert.EqualValues(t, 1, result["reward"])
		assert.EqualValues(t, 180, result["progress"].(map[string]any)["seconds_today"])
	})
}

func TestSnakegridMonotonicDeadlineSurvivesEviction(t *testing.T) {
	env := snakegridEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		session, answer := snakegridRound(t, p, 2)
		key := snakegridClockFor(session)
		snakegridStarts.Set(key, time.Now().Add(-time.Second))
		defer snakegridStarts.Delete(key)
		require.NoError(t, env.db.Callback().Create().After("gorm:create").Register("snakegrid:evict", func(tx *gorm.DB) {
			if _, ok := tx.Statement.Dest.(*model.GameCoinLog); ok {
				snakegridStarts.Delete(key)
				time.Sleep(time.Nanosecond)
			}
		}))
		time.Sleep((skillSessionTTL - 1) * time.Second)
		require.NotNil(t, p.ok(http.MethodGet, snakegridStatePath, nil)["session"])
		assert.Equal(t, gameMessage(i18n.MsgGameSessionExpired), p.fails(http.MethodPost, snakegridFinish, answer))
		stored, err := model.GetLatestGameSession(p.user.Id, gameSnakegrid)
		require.NoError(t, err)
		assert.Equal(t, session, stored)
		assert.Zero(t, p.balance())
		assert.Zero(t, p.ok(http.MethodGet, snakegridPath, nil)["progress"].(map[string]any)["plays_today"])
	})
}

func TestGameSnakegridCorruptCoordinatesFailClosed(t *testing.T) {
	env := snakegridEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		session, answer := snakegridRound(t, p, 1)
		time.Sleep(9 * time.Second)
		original := session.State
		for _, prefix := range []string{`"row":0,`, `"Row":0,`, `"seed":123,`, `"col":null,`} {
			data := strings.Replace(original, `"head":{`, `"head":{`+prefix, 1)
			require.NotEqual(t, original, data)
			require.NoError(t, env.db.Model(session).Update("state", data).Error)
			assert.Nil(t, p.ok(http.MethodGet, snakegridStatePath, nil)["session"])
			assert.Equal(t, gameMessage(i18n.MsgGameReplayInvalid), p.fails(http.MethodPost, snakegridFinish, answer))
		}
		require.NoError(t, env.db.Model(session).Update("state", original).Error)
		assert.EqualValues(t, 1, p.ok(http.MethodPost, snakegridFinish, answer)["score"])
	})
}
