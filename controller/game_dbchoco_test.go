// Copyright (C) 2025 QuantumNous
//
// This program is free software: you can redistribute it and/or modify
// it under the terms of the GNU Affero General Public License as published
// by the Free Software Foundation, either version 3 of the License, or
// (at your option) any later version.

package controller

import (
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
	"github.com/QuantumNous/new-api/pkg/dbchoco"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

func TestDbchocoMatrixRejectsAmbiguousJSONNumbers(t *testing.T) {
	for _, raw := range []string{`[[null]]`, `[[1.0]]`, `[[-0]]`, `[["1"]]`, `[[2]]`} {
		var matrix dbchocoMatrix
		require.Error(t, matrix.UnmarshalJSON([]byte(raw)), raw)
	}
}

const dbchocoPath = "/api/game/dbchoco"

func dbchocoEnv(t *testing.T) *gameTestEnv {
	t.Helper()
	require.NoError(t, i18n.Init())
	return newGameTestEnv(t, gameSetting(func(s *operation_setting.GameSetting) { s.Dbchoco.Enabled = true }))
}

func dbchocoRound(t *testing.T, p *gamePlayer, level int) (*model.GameSession, map[string]any) {
	t.Helper()
	view := p.ok(http.MethodPost, dbchocoPath+"/start", map[string]int{"level": level})
	session, err := model.GetLatestGameSession(p.user.Id, gameDbchoco)
	require.NoError(t, err)
	require.NotNil(t, session)
	board, w, err := dbchoco.Generate(level, uint32(session.Seed))
	require.NoError(t, err)
	expected, err := common.Marshal(dbchocoState{Puzzle: board}.view(session.Id))
	require.NoError(t, err)
	actual, err := common.Marshal(view)
	require.NoError(t, err)
	assert.JSONEq(t, string(expected), string(actual))
	assert.Equal(t, view, p.ok(http.MethodGet, dbchocoPath+"/state", nil)["session"])
	return session, map[string]any{"session_id": session.Id, "hWalls": w.HWalls, "vWalls": w.VWalls}
}

func TestDbchocoStrictRequests(t *testing.T) {
	env := dbchocoEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		other := env.player(0, gameTestIpB)
		info := p.ok(http.MethodGet, dbchocoPath, nil)
		assert.Len(t, info["levels"], 3)
		for _, key := range []string{"solution", "seed", "detail", "answer", "started_at_ns"} {
			assert.NotContains(t, info, key)
		}
		reject := func(path, raw string) {
			t.Helper()
			request := httptest.NewRequest(http.MethodPost, dbchocoPath+path, strings.NewReader(raw))
			request.Header.Set("Content-Type", "application/json")
			request.Header.Set("New-Api-User", strconv.Itoa(p.user.Id))
			request.Header.Set("X-Forwarded-For", p.ip)
			for _, cookie := range p.cookies {
				request.AddCookie(cookie)
			}
			rec := httptest.NewRecorder()
			env.router.ServeHTTP(rec, request)
			require.Equal(t, 200, rec.Code)
			assert.Equal(t, "no-store", rec.Header().Get("Cache-Control"))
			var response map[string]any
			require.NoError(t, common.Unmarshal(rec.Body.Bytes(), &response))
			message := i18n.MsgGameReplayInvalid
			if path == "/start" {
				message = i18n.MsgInvalidParams
			}
			assert.Equal(t, false, response["success"], raw)
			assert.Equal(t, gameMessage(message), response["message"], raw)
			assert.Nil(t, response["data"])
		}
		for _, raw := range []string{`{"level":1,"rows":4}`, `{"level":1,"session_id":2}`, `{"level":1,"hWalls":[]}`,
			`{"level":2,"\u006cevel":1}`, `{"level":1,"Level":1}`, `{"level":1}[]`, `{"level":4}`, `{"level":null}`,
			`{"level":1.0}`, `{"level":1e0}`, `{"level":-0}`, `{"level":"1"}`, `null`, `[]`, `{"level":1}` + strings.Repeat(" ", gameRequestMaxBytes)} {
			reject("/start", raw)
		}
		session, body := dbchocoRound(t, p, 1)
		time.Sleep(10 * time.Second)
		assert.Equal(t, gameMessage(i18n.MsgGameSessionNotFound), other.fails(http.MethodPost, dbchocoPath+"/finish", body))
		encoded, err := common.Marshal(body)
		require.NoError(t, err)
		raw := string(encoded)
		for _, extra := range []string{`"unknown":1`, `"level":null`, `"level":2`, `"rows":-0`, `"cols":5`, `"session_id":1`, `"\u0068Walls":[]`, `"vWaLLs":[]`} {
			reject("/submit", "{"+extra+","+raw[1:])
		}
		reject("/submit", raw+"x")
		reject("/submit", strings.Replace(raw, `"session_id":`+strconv.Itoa(session.Id), `"session_id":-0`, 1))
		for _, cell := range []string{"null", "-0", "-1", "0.0", "1e0", "2", `"1"`, "false", "[]", "99999999999999999999"} {
			i := strings.Index(raw, "[[") + 2
			reject("/finish", raw[:i]+cell+raw[i+1:])
		}
		// Advance the virtual clock past the shared submit/finish rate window.
		time.Sleep(61 * time.Second)
		for _, bad := range []any{nil, [][]int{{0}}, [][]int{{0, 1}, nil}, make([][]int, 7)} {
			body["vWalls"] = bad
			assert.Equal(t, gameMessage(i18n.MsgGameReplayInvalid), p.fails(http.MethodPost, dbchocoPath+"/submit", body))
		}
		assert.Zero(t, p.balance())
		assert.NotNil(t, p.ok(http.MethodGet, dbchocoPath+"/state", nil)["session"])
	})
}

func TestGameDbchocoSettlementAndSupersession(t *testing.T) {
	env := dbchocoEnv(t)
	gameTestWAL(t, env)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		old, stale := dbchocoRound(t, p, 1)
		session, body := dbchocoRound(t, p, 3)
		// Simulate a concurrent start that left a second playing row.
		require.NoError(t, env.db.Create(old).Error)
		time.Sleep(180 * time.Second)
		assert.Equal(t, gameMessage(i18n.MsgGameSessionNotFound), p.fails(http.MethodPost, dbchocoPath+"/submit", stale))
		var results [8]map[string]any
		var wg sync.WaitGroup
		start := make(chan struct{})
		for i := range results {
			wg.Go(func() {
				<-start
				path := []string{"/submit", "/finish"}[i%2]
				results[i] = p.call(http.MethodPost, dbchocoPath+path, body)
			})
		}
		close(start)
		wg.Wait()
		for _, result := range results {
			require.Equal(t, true, result["success"], result)
			assert.Equal(t, results[0]["data"], result["data"])
		}
		view := results[0]["data"].(map[string]any)
		assert.Len(t, view, 9)
		for _, key := range []string{"session_id", "score", "balance", "reward", "limited_by", "best_score", "progress", "rule", "free_daily_limit"} {
			assert.Contains(t, view, key)
		}
		assert.EqualValues(t, session.Id, view["session_id"])
		assert.EqualValues(t, 3, view["score"])
		assert.EqualValues(t, 1, view["reward"])
		progress := view["progress"].(map[string]any)
		assert.EqualValues(t, 1, progress["plays_today"])
		assert.EqualValues(t, 1, progress["rewards_today"])
		assert.EqualValues(t, 180, progress["seconds_today"])
		assert.Nil(t, p.ok(http.MethodGet, dbchocoPath+"/state", nil)["session"])
		assert.Equal(t, gameMessage(i18n.MsgGameSessionNotFound), p.fails(http.MethodPost, dbchocoPath+"/finish", stale))
		dbchocoRound(t, p, 2)
		assert.Equal(t, view, p.ok(http.MethodPost, dbchocoPath+"/finish", body))
		assert.Equal(t, 1.0, p.balance())
		var entries int64
		require.NoError(t, env.db.Model(&model.GameCoinLog{}).Where("user_id = ? AND type = ?", p.user.Id, model.GameCoinLogTypeGameReward).Count(&entries).Error)
		assert.EqualValues(t, 1, entries)
	})
}

func TestDbchocoClocksAndAlternateSolutions(t *testing.T) {
	env := dbchocoEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		puzzle := dbchoco.Puzzle{Level: 1, Rows: 4, Cols: 4, Colors: [][]int{{0, 1, 0, 1}, {1, 0, 1, 0}, {0, 1, 0, 1}, {1, 0, 1, 0}},
			Clues: [][]int{{1, 0, 0, 0}, {0, 0, 0, 0}, {0, 0, 0, 0}, {0, 0, 0, 0}}}
		session, err := model.CreateTimedGameSession(p.user.Id, gameDbchoco, 7, func(at time.Time) (string, error) {
			data, err := common.Marshal(dbchocoState{Puzzle: puzzle, StartedAtNS: at.UnixNano()})
			return string(data), err
		})
		require.NoError(t, err)
		body := map[string]any{"session_id": session.Id, "hWalls": [][]int{{1, 1, 1, 1}, {1, 1, 1, 1}, {1, 1, 1, 1}}, "vWalls": [][]int{{0, 1, 0}, {0, 1, 0}, {0, 1, 0}, {0, 1, 0}}}
		key := dbchocoKey(session)
		dbchocoStarts.Set(key, time.Now().Add(-time.Hour))
		defer dbchocoStarts.Delete(key)
		time.Sleep(1600*time.Millisecond - time.Nanosecond)
		assert.Equal(t, gameMessage(i18n.MsgGameReplayInvalid), p.fails(http.MethodPost, dbchocoPath+"/finish", body))
		dbchocoStarts.Set(key, time.Now())
		time.Sleep(time.Nanosecond)
		assert.Equal(t, gameMessage(i18n.MsgGameReplayInvalid), p.fails(http.MethodPost, dbchocoPath+"/finish", body))
		dbchocoStarts.Delete(key)
		foreign := key
		foreign.userID++
		dbchocoStarts.Set(foreign, time.Now())
		defer dbchocoStarts.Delete(foreign)
		view := p.ok(http.MethodPost, dbchocoPath+"/submit", body)
		body["hWalls"] = [][]int{{0, 0, 0, 0}, {1, 1, 1, 1}, {0, 0, 0, 0}}
		body["vWalls"] = [][]int{{1, 1, 1}, {1, 1, 1}, {1, 1, 1}, {1, 1, 1}}
		assert.Equal(t, view, p.ok(http.MethodPost, dbchocoPath+"/finish", body))
		body["vWalls"].([][]int)[0][0] = 0
		assert.Equal(t, gameMessage(i18n.MsgGameReplayInvalid), p.fails(http.MethodPost, dbchocoPath+"/submit", body))
	})
}

func TestDbchocoDeadlineRollback(t *testing.T) {
	for _, local := range []bool{false, true} {
		t.Run(strconv.FormatBool(local), func(t *testing.T) {
			env := dbchocoEnv(t)
			synctest.Test(t, func(t *testing.T) {
				p := env.player(0, gameTestIpA)
				session, body := dbchocoRound(t, p, 3)
				key := dbchocoKey(session)
				wait := dbchocoSessionTTL
				if local {
					wait -= time.Second
					dbchocoStarts.Set(key, time.Now().Add(-time.Second))
				} else {
					dbchocoStarts.Delete(key)
				}
				delayed := false
				require.NoError(t, env.db.Callback().Create().After("gorm:create").Register("dbchoco:delay", func(tx *gorm.DB) {
					if tx.Statement.Table == "game_coin_logs" {
						delayed = true
						dbchocoStarts.Delete(key)
						time.Sleep(time.Nanosecond)
					}
				}))
				time.Sleep(wait)
				assert.Equal(t, gameMessage(i18n.MsgGameSessionExpired), p.fails(http.MethodPost, dbchocoPath+"/submit", body))
				assert.True(t, delayed)
				stored, err := model.GetUserGameSession(p.user.Id, gameDbchoco, session.Id)
				require.NoError(t, err)
				assert.Equal(t, model.GameSessionStatusPlaying, stored.Status)
				assert.Zero(t, p.balance())
				assert.Zero(t, p.ok(http.MethodGet, dbchocoPath, nil)["progress"].(map[string]any)["plays_today"])
				time.Sleep(time.Second)
				assert.Nil(t, p.ok(http.MethodGet, dbchocoPath+"/state", nil)["session"])
			})
		})
	}
}

func TestDbchocoNewerSessionDuringFinish(t *testing.T) {
	env := dbchocoEnv(t)
	gameTestWAL(t, env)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		old, answer := dbchocoRound(t, p, 3)
		time.Sleep(180 * time.Second)
		newer := model.GameSession{UserId: p.user.Id, Game: gameDbchoco, Status: model.GameSessionStatusPlaying, Seed: old.Seed, State: old.State, CreatedAt: old.CreatedAt}
		// A competing start commits after the controller's latest-session read.
		require.NoError(t, env.db.Callback().Query().After("gorm:query").Register("dbchoco:newer", func(tx *gorm.DB) {
			if tx.Statement.Table == "game_sessions" && newer.Id == 0 {
				require.NoError(t, env.db.Create(&newer).Error)
			}
		}))
		assert.Equal(t, gameMessage(i18n.MsgGameSessionNotFound), p.fails(http.MethodPost, dbchocoPath+"/finish", answer))
		require.Greater(t, newer.Id, old.Id)
		assert.Zero(t, p.balance())
		assert.EqualValues(t, newer.Id, p.ok(http.MethodGet, dbchocoPath+"/state", nil)["session"].(map[string]any)["session_id"])
	})
}
