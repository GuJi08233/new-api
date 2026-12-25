package controller

import (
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
	"github.com/QuantumNous/new-api/pkg/hitori"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const hitoriPath = "/api/game/hitori"

func hitoriEnv(t *testing.T) *gameTestEnv {
	t.Helper()
	require.NoError(t, i18n.Init())
	return newGameTestEnv(t, gameSetting(func(s *operation_setting.GameSetting) {
		s.Hitori.Enabled = true
	}))
}

func hitoriRound(t *testing.T, player *gamePlayer, difficulty int) map[string]any {
	t.Helper()
	view := player.ok(http.MethodPost, hitoriPath+"/start", map[string]int{"difficulty": difficulty})
	id := int(view["session_id"].(float64))
	session, err := model.GetUserGameSession(player.user.Id, gameHitori, id)
	require.NoError(t, err)
	_, solution, err := hitori.Generate(difficulty, uint32(session.Seed))
	require.NoError(t, err)
	return map[string]any{"session_id": id, "difficulty": difficulty, "cells": solution}
}

func TestHitoriDisabled(t *testing.T) {
	require.NoError(t, i18n.Init())
	player := newGameTestEnv(t, gameSetting(nil)).player(0, gameTestIpA)
	player.fails(http.MethodGet, hitoriPath, nil)
	for method, paths := range map[string][]string{http.MethodGet: {"/state"}, http.MethodPost: {"/start", "/finish"}} {
		for _, path := range paths {
			assert.Equal(t, gameMessage(i18n.MsgGamePlayDisabled), player.fails(method, hitoriPath+path, nil))
		}
	}
}

func TestHitoriPublicGridOnly(t *testing.T) {
	player := hitoriEnv(t).player(0, gameTestIpA)
	info := player.ok(http.MethodGet, hitoriPath, nil)
	assert.Equal(t, "skill", info["kind"])
	assert.Len(t, info["levels"], 3)
	assert.EqualValues(t, 180, info["rule"].(map[string]any)["min_seconds_per_coin"])
	assert.Nil(t, player.ok(http.MethodGet, hitoriPath+"/state", nil)["session"])
	for _, v := range []any{nil, 0, -1, 4, 1.5, "1", true} {
		player.fails(http.MethodPost, hitoriPath+"/start", map[string]any{"difficulty": v})
	}

	readPublic := func(method, path string, body any) map[string]any {
		t.Helper()
		w := player.send(method, hitoriPath+path, body)
		require.Equal(t, "no-store", w.Header().Get("Cache-Control"))
		var response map[string]any
		require.NoError(t, common.Unmarshal(w.Body.Bytes(), &response))
		require.Equal(t, map[string]any{"success": true, "message": "", "data": response["data"]}, response)
		return response["data"].(map[string]any)
	}
	for d := 1; d <= 3; d++ {
		start := readPublic(http.MethodPost, "/start", map[string]int{"difficulty": d})
		id := int(start["session_id"].(float64))
		session, err := model.GetUserGameSession(player.user.Id, gameHitori, id)
		require.NoError(t, err)
		p, solution, err := hitori.Generate(d, uint32(session.Seed))
		require.NoError(t, err)
		grid := make([]any, len(p.Grid))
		for i, v := range p.Grid {
			grid[i] = float64(v)
		}
		want := map[string]any{"session_id": float64(id), "size": float64(d + 4), "grid": grid}
		assert.Equal(t, want, start)
		var stored map[string]any
		require.NoError(t, common.UnmarshalJsonStr(session.State, &stored))
		require.Positive(t, stored["started_at_ns"])
		assert.Equal(t, map[string]any{
			"difficulty": float64(d), "size": float64(p.Size), "grid": grid,
			"started_at_ns": stored["started_at_ns"],
		}, stored)
		// Even if stored metadata grows, /state must keep its exact allowlist.
		stored["seed"], stored["solution"] = session.Seed, solution
		edited, err := common.Marshal(stored)
		require.NoError(t, err)
		require.NoError(t, model.DB.Model(session).Update("state", string(edited)).Error)
		assert.Equal(t, map[string]any{"session": want}, readPublic(http.MethodGet, "/state", nil))
	}
}

func TestHitoriFinishIndependentAxiomsAndAlternateAnswers(t *testing.T) {
	env := hitoriEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		// A puzzle unrelated to the seed, with a repeated 2 on both axes.
		state, err := common.Marshal(hitoriState{StartedAtNS: time.Now().UnixNano(), Puzzle: hitori.Puzzle{
			Difficulty: 1, Size: 5, Grid: []int{
				2, 2, 3, 4, 5,
				2, 3, 4, 5, 1,
				3, 4, 5, 1, 2,
				4, 5, 1, 2, 3,
				5, 1, 2, 3, 4,
			},
		}})
		require.NoError(t, err)
		s, err := model.CreateGameSession(player.user.Id, gameHitori, 42, string(state))
		require.NoError(t, err)
		time.Sleep(180 * time.Second)
		answer := map[string]any{"session_id": s.Id, "difficulty": 1}
		for name, black := range map[string][]int{
			"row": {5}, "column": {1}, "horizontal": {0, 1}, "vertical": {0, 5}, "disconnected": {1, 5},
		} {
			cells := make([]int, 25)
			for _, i := range black {
				cells[i] = 1
			}
			answer["cells"] = cells
			assert.Equal(t, gameMessage(i18n.MsgGameReplayInvalid), player.fails(http.MethodPost, hitoriPath+"/finish", answer), name)
		}
		mask := make([]int, 25)
		mask[0], mask[6] = 1, 1
		answer["cells"] = mask
		result := player.ok(http.MethodPost, hitoriPath+"/finish", answer)
		assert.EqualValues(t, 1, result["score"])
		assert.Zero(t, result["reward"])
		mask[6] = 0
		assert.Equal(t, result, player.ok(http.MethodPost, hitoriPath+"/finish", answer))
		mask[0] = 0
		player.fails(http.MethodPost, hitoriPath+"/finish", answer)
		mask[1], mask[5] = 1, 1
		player.fails(http.MethodPost, hitoriPath+"/finish", answer)
		answer["cells"] = append([]bool{true}, make([]bool, 24)...)
		player.fails(http.MethodPost, hitoriPath+"/finish", answer)
	})
}

func TestHitoriRejectsMalformedRequests(t *testing.T) {
	env := hitoriEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		body := hitoriRound(t, player, 2)
		time.Sleep(180 * time.Second)
		solution := body["cells"].([]int)
		wire, err := common.Marshal(body)
		require.NoError(t, err)
		allBlack := make([]int, len(solution))
		bools := make([]bool, len(solution))
		for i, v := range solution {
			allBlack[i], bools[i] = 1, v == 1
		}
		bad := []any{nil, solution[1:], append(slices.Clone(solution), 0), [][]int{solution}, "0",
			make([]int, len(solution)), allBlack, bools}
		for _, v := range []any{nil, false, -1, 2, 0.5, "0", []int{0}, map[string]any{}} {
			edited := make([]any, len(solution))
			for i, x := range solution {
				edited[i] = x
			}
			edited[slices.Index(solution, 0)] = v
			bad = append(bad, edited)
		}
		for _, cells := range bad {
			body["cells"] = cells
			assert.Equal(t, gameMessage(i18n.MsgGameReplayInvalid), player.fails(http.MethodPost, hitoriPath+"/finish", body))
		}
		time.Sleep(61 * time.Second)
		// Send the raw bytes through the real middleware. gamePlayer.send
		// re-encodes JSON, which would reject trailing data before the test.
		for path, invalid := range map[string][]string{
			"/start": {`{"difficulty":1,"difficulty":2}`, `{"difficulty":2} {}`, `{"difficulty":1,"seed":0}`},
			"/finish": {
				string(wire) + `{}`, string(wire) + "x", string(wire) + strings.Repeat(" ", gameRequestMaxBytes),
				string(wire[:len(wire)-1]), "null",
				strings.Replace(string(wire), "0,", "-0,", 1),
				strings.Replace(string(wire), "0,", "0.0,", 1),
				strings.Replace(string(wire), "1,", "1e0,", 1),
				strings.Replace(string(wire), "1,", "true,", 1),
				strings.Replace(string(wire), `"difficulty":2`, `"difficulty":null`, 1),
				strings.Replace(string(wire), `"session_id":`+strconv.Itoa(body["session_id"].(int)), `"session_id":null`, 1),
				strings.Replace(string(wire), `"cells":`, `"c\u0065lls":null,"cells":`, 1),
				strings.Replace(string(wire), `"cells":`, `"Cells":[],"cells":`, 1),
				strings.Replace(string(wire), `"difficulty":2`, `"difficulty":1,"difficulty":2`, 1),
				strings.Replace(string(wire), `"session_id":`, `"session_id":0,"session_id":`, 1),
				strings.Replace(string(wire), `"session_id":`, `"grid":null,"session_id":`, 1),
				strings.Replace(string(wire), `"difficulty":2`, `"difficulty":3`, 1),
			},
		} {
			for _, raw := range invalid {
				req := httptest.NewRequest(http.MethodPost, hitoriPath+path, strings.NewReader(raw))
				req.Header.Set("Content-Type", "application/json")
				req.Header.Set("New-Api-User", strconv.Itoa(player.user.Id))
				req.Header.Set("X-Forwarded-For", player.ip)
				for _, cookie := range player.cookies {
					req.AddCookie(cookie)
				}
				w := httptest.NewRecorder()
				env.router.ServeHTTP(w, req)
				var response map[string]any
				require.NoError(t, common.Unmarshal(w.Body.Bytes(), &response))
				assert.Equal(t, false, response["success"])
				if path == "/finish" {
					assert.Equal(t, gameMessage(i18n.MsgGameReplayInvalid), response["message"])
				} else {
					assert.Equal(t, gameMessage(i18n.MsgInvalidParams), response["message"])
				}
			}
		}
		assert.Zero(t, player.balance())
		assert.NotNil(t, player.ok(http.MethodGet, hitoriPath+"/state", nil)["session"])
		body["cells"] = solution
		assert.EqualValues(t, 1, player.ok(http.MethodPost, hitoriPath+"/finish", body)["reward"])
	})
}

func TestHitoriServerTimeBoundaries(t *testing.T) {
	env := hitoriEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		time.Sleep(900 * time.Millisecond)
		for i, seconds := range []time.Duration{7, 9, 13} {
			body := hitoriRound(t, player, i+1)
			time.Sleep(seconds*time.Second - time.Nanosecond)
			assert.Equal(t, gameMessage(i18n.MsgGameReplayInvalid), player.fails(http.MethodPost, hitoriPath+"/finish", body))
			time.Sleep(time.Nanosecond)
			result := player.ok(http.MethodPost, hitoriPath+"/finish", body)
			assert.EqualValues(t, i+1, result["score"])
			assert.Zero(t, result["reward"])
		}
		player = env.player(0, gameTestIpB)
		body := hitoriRound(t, player, 2)
		time.Sleep(180*time.Second - time.Nanosecond)
		result := player.ok(http.MethodPost, hitoriPath+"/finish", body)
		assert.Zero(t, result["reward"])
		assert.Equal(t, model.GameRewardLimitedByTime, result["limited_by"])
		assert.EqualValues(t, 179, result["progress"].(map[string]any)["seconds_today"])
		assert.EqualValues(t, 1, result["progress"].(map[string]any)["pending_reward"])
		time.Sleep(time.Second)
		assert.Equal(t, result, player.ok(http.MethodPost, hitoriPath+"/finish", body))
		assert.Zero(t, player.balance())
		// A later win can release the pending coin, without claiming twice.
		easy := hitoriRound(t, player, 1)
		time.Sleep(7 * time.Second)
		paid := player.ok(http.MethodPost, hitoriPath+"/finish", easy)
		assert.EqualValues(t, 1, paid["reward"])
		assert.Zero(t, paid["progress"].(map[string]any)["pending_reward"])
		assert.EqualValues(t, 1, paid["progress"].(map[string]any)["rewards_today"])

		// The same level pays immediately at exactly 180 seconds.
		other := env.player(0, "192.0.2.10")
		medium := hitoriRound(t, other, 2)
		peer := env.player(0, other.ip)
		sharedIP := hitoriRound(t, peer, 2)
		time.Sleep(180 * time.Second)
		exact := other.ok(http.MethodPost, hitoriPath+"/finish", medium)
		assert.EqualValues(t, 1, exact["reward"])
		assert.EqualValues(t, 180, exact["progress"].(map[string]any)["seconds_today"])
		limited := peer.ok(http.MethodPost, hitoriPath+"/finish", sharedIP)
		assert.Equal(t, model.GameRewardLimitedByIp, limited["limited_by"])
		assert.Zero(t, limited["reward"])
	})
}

func TestHitoriUnstartedExpiredAndSuperseded(t *testing.T) {
	env := hitoriEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		peer := env.player(0, gameTestIpB)
		body := map[string]any{"session_id": 1, "difficulty": 1, "cells": make([]int, 25)}
		assert.Equal(t, gameMessage(i18n.MsgGameSessionNotFound), player.fails(http.MethodPost, hitoriPath+"/finish", body))
		old := hitoriRound(t, player, 1)
		current := hitoriRound(t, player, 2)
		atLimit := hitoriRound(t, peer, 1)
		time.Sleep(skillSessionTTL * time.Second)
		for _, invalid := range []map[string]any{old, atLimit} {
			assert.Equal(t, gameMessage(i18n.MsgGameSessionNotFound), player.fails(http.MethodPost, hitoriPath+"/finish", invalid))
		}
		receipt := peer.ok(http.MethodPost, hitoriPath+"/finish", atLimit)
		assert.NotNil(t, player.ok(http.MethodGet, hitoriPath+"/state", nil)["session"])
		time.Sleep(time.Nanosecond)
		assert.Equal(t, receipt, peer.ok(http.MethodPost, hitoriPath+"/finish", atLimit))
		atLimit["cells"] = make([]int, 25)
		assert.Equal(t, gameMessage(i18n.MsgGameReplayInvalid), peer.fails(http.MethodPost, hitoriPath+"/finish", atLimit))
		assert.Nil(t, player.ok(http.MethodGet, hitoriPath+"/state", nil)["session"])
		assert.Equal(t, gameMessage(i18n.MsgGameSessionExpired), player.fails(http.MethodPost, hitoriPath+"/finish", current))
		// A newer embedded timestamp must not revive a stale database row.
		stale := hitoriRound(t, player, 2)
		ageSession(t, env, float64(stale["session_id"].(int)), skillSessionTTL+1)
		time.Sleep(180 * time.Second)
		assert.Nil(t, player.ok(http.MethodGet, hitoriPath+"/state", nil)["session"])
		assert.Equal(t, gameMessage(i18n.MsgGameSessionExpired), player.fails(http.MethodPost, hitoriPath+"/finish", stale))
		assert.Zero(t, player.balance())
	})
}

func TestHitoriConcurrentFinishPaysOnce(t *testing.T) {
	env := hitoriEnv(t)
	db, err := env.db.DB()
	require.NoError(t, err)
	db.SetMaxOpenConns(1) // Queue SQLite writes while racing the HTTP requests.
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		body := hitoriRound(t, player, 3)
		time.Sleep(180 * time.Second)
		var responses [6]map[string]any
		var wg sync.WaitGroup
		start := make(chan struct{})
		for i := range responses {
			wg.Go(func() {
				<-start
				responses[i] = player.call(http.MethodPost, hitoriPath+"/finish", body)
			})
		}
		close(start)
		wg.Wait()
		require.Equal(t, true, responses[0]["success"])
		for _, response := range responses[1:] {
			require.Equal(t, responses[0], response)
		}
		result := responses[0]["data"].(map[string]any)
		assert.Equal(t, map[string]any{"difficulty": 3.0, "size": 7.0, "won": true}, result["detail"])
		assert.EqualValues(t, 1, result["reward"])
		progress := result["progress"].(map[string]any)
		assert.EqualValues(t, 1, progress["plays_today"])
		assert.EqualValues(t, 1, progress["rewards_today"])
		assert.EqualValues(t, 180, progress["seconds_today"])
		assert.Nil(t, player.ok(http.MethodGet, hitoriPath+"/state", nil)["session"])
		second := hitoriRound(t, player, 2)
		time.Sleep(600 * time.Second)
		receipt := player.ok(http.MethodPost, hitoriPath+"/finish", second)
		assert.Zero(t, receipt["reward"])
		assert.Equal(t, model.GameRewardLimitedByDaily, receipt["limited_by"])
		assert.EqualValues(t, 360, receipt["progress"].(map[string]any)["seconds_today"])
		assert.Equal(t, 1.0, player.balance())
		var entries int64
		require.NoError(t, env.db.Model(&model.GameCoinLog{}).Where("user_id = ? AND type = ?", player.user.Id, model.GameCoinLogTypeGameReward).Count(&entries).Error)
		assert.EqualValues(t, 1, entries)
	})
}
