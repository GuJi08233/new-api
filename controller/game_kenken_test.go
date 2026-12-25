package controller

import (
	"net/http"
	"slices"
	"testing"
	"testing/synctest"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/kenken"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const kenKenURL = "/api/game/kenken"

func kenKenEnv(t *testing.T) *gameTestEnv {
	t.Helper()
	require.NoError(t, i18n.Init())
	return newGameTestEnv(t, gameSetting(func(s *operation_setting.GameSetting) {
		s.KenKen.Enabled = true
	}))
}

func kenKenRound(t *testing.T, env *gameTestEnv, player *gamePlayer, difficulty int, age int64) (*model.GameSession, []int) {
	t.Helper()
	p, err := kenken.Generate(difficulty, 42)
	require.NoError(t, err)
	data, err := common.Marshal(p)
	require.NoError(t, err)
	session, err := model.CreateGameSession(player.user.Id, gameKenKen, 42, string(data))
	require.NoError(t, err)
	require.NoError(t, env.db.Model(session).Update("created_at", session.CreatedAt-age).Error)
	return session, p.Solution
}

func TestKenKenDisabled(t *testing.T) {
	require.NoError(t, i18n.Init())
	player := newGameTestEnv(t, gameSetting(nil)).player(0, gameTestIpA)
	for _, path := range []string{"/start", "/finish", "/abandon"} {
		message := player.fails(http.MethodPost, kenKenURL+path, map[string]any{"difficulty": 1, "session_id": 1})
		assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGamePlayDisabled), message)
	}
	player.fails(http.MethodGet, kenKenURL+"/state", nil)
}

func TestKenKenStartAndRestoreOnlyExposeClues(t *testing.T) {
	env := kenKenEnv(t)
	player := env.player(0, gameTestIpA)
	info := player.ok(http.MethodGet, kenKenURL, nil)
	assert.Equal(t, "skill", info["kind"])
	require.Len(t, info["levels"], 3)
	assert.Equal(t, 180.0, info["rule"].(map[string]any)["min_seconds_per_coin"])
	for _, d := range []int{0, 4} {
		player.fails(http.MethodPost, kenKenURL+"/start", map[string]int{"difficulty": d})
	}
	for d := 1; d <= 3; d++ {
		start := player.ok(http.MethodPost, kenKenURL+"/start", map[string]int{"difficulty": d})
		id := int(start["session_id"].(float64))
		session, err := model.GetUserGameSession(player.user.Id, gameKenKen, id)
		require.NoError(t, err)
		puzzle, err := kenken.Generate(d, uint32(session.Seed))
		require.NoError(t, err)
		expected := make([]any, len(puzzle.Cages))
		for i, cage := range puzzle.Cages {
			cells := make([]any, len(cage.Cells))
			for j, cell := range cage.Cells {
				cells[j] = float64(cell)
			}
			expected[i] = map[string]any{"cells": cells, "target": float64(cage.Target), "op": cage.Op}
		}
		assert.NotContains(t, session.State, "solution")
		state := player.ok(http.MethodGet, kenKenURL+"/state", nil)
		require.Len(t, state, 1)
		restored := state["session"].(map[string]any)
		for _, view := range []map[string]any{start, restored} {
			assert.Len(t, view, 6, "no solution, seed or hidden state")
			assert.EqualValues(t, id, view["session_id"])
			assert.EqualValues(t, d, view["difficulty"])
			assert.EqualValues(t, d+3, view["size"])
			assert.EqualValues(t, session.CreatedAt, view["started_at"])
			assert.Contains(t, view, "elapsed")
			assert.Equal(t, expected, view["cages"])
		}
		require.NoError(t, env.db.Model(session).Update("created_at", session.CreatedAt-200).Error)
		result := player.ok(http.MethodPost, kenKenURL+"/finish", map[string]any{"session_id": id, "grid": puzzle.Solution})
		assert.EqualValues(t, d, result["score"])
		if d == 1 {
			assert.Equal(t, 1.0, result["reward"])
		} else {
			assert.Equal(t, 0.0, result["reward"], "daily reward exhausted")
		}
	}
	assert.Equal(t, 1.0, player.balance())
}

func TestKenKenFinishRejectsInvalidSubmissionsAndPaysOnce(t *testing.T) {
	env := kenKenEnv(t)
	player := env.player(0, gameTestIpA)
	other := env.player(0, gameTestIpB)
	session, solution := kenKenRound(t, env, player, 3, 200)
	answer := map[string]any{"session_id": session.Id, "grid": solution, "difficulty": 1, "score": 99}
	message := other.fails(http.MethodPost, kenKenURL+"/finish", answer)
	assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameSessionNotFound), message)
	rows, cols, wrong := slices.Clone(solution), slices.Clone(solution), slices.Clone(solution)
	rows[0], rows[6] = rows[6], rows[0]
	cols[0], cols[1] = cols[1], cols[0]
	for i, digit := range wrong {
		wrong[i] = digit%6 + 1
	}
	for name, grid := range map[string]any{
		"blank":        append([]int{0}, solution[1:]...),
		"out of range": append([]int{7}, solution[1:]...),
		"fraction":     []float64{1.5}, "missing": nil, "short": solution[:35], "long": append(solution, 1),
		"duplicate row": rows, "duplicate column": cols, "wrong cages": wrong,
		"oversize": make([]int, 3000),
	} {
		message := player.fails(http.MethodPost, kenKenURL+"/finish", map[string]any{
			"session_id": session.Id, "grid": grid, "cages": []int{}, "elapsed": 999,
		})
		assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameReplayInvalid), message, name)
	}
	assert.Equal(t, 0.0, player.balance())
	assert.NotNil(t, player.ok(http.MethodGet, kenKenURL+"/state", nil)["session"])
	result := player.ok(http.MethodPost, kenKenURL+"/finish", answer)
	assert.Equal(t, 3.0, result["score"])
	assert.Equal(t, 1.0, result["reward"])
	assert.Equal(t, map[string]any{"solved": true, "difficulty": 3.0}, result["detail"])
	assert.Equal(t, 1.0, result["progress"].(map[string]any)["plays_today"])
	assert.Equal(t, result, player.ok(http.MethodPost, kenKenURL+"/finish", answer))
	assert.Nil(t, player.ok(http.MethodGet, kenKenURL+"/state", nil)["session"])
	assert.Equal(t, 1.0, player.balance())
}

func TestKenKenRejectsTooFastAtEachBoundary(t *testing.T) {
	env := kenKenEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		for i, minSeconds := range []int64{8, 13, 18} {
			session, grid := kenKenRound(t, env, player, i+1, minSeconds-1)
			answer := map[string]any{"session_id": session.Id, "grid": grid, "elapsed": 300}
			message := player.fails(http.MethodPost, kenKenURL+"/finish", answer)
			assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameReplayInvalid), message)
			current := player.ok(http.MethodGet, kenKenURL+"/state", nil)["session"].(map[string]any)
			assert.EqualValues(t, minSeconds-1, current["elapsed"])
			// Only the virtual clock advances. The same solution is now valid.
			time.Sleep(time.Second)
			result := player.ok(http.MethodPost, kenKenURL+"/finish", answer)
			assert.EqualValues(t, i+1, result["score"])
			assert.EqualValues(t, i+1, result["progress"].(map[string]any)["plays_today"])
			assert.Equal(t, 0.0, result["reward"])
		}
		assert.Equal(t, 0.0, player.balance())
	})
}

func TestKenKenExpiredRound(t *testing.T) {
	env := kenKenEnv(t)
	player := env.player(0, gameTestIpA)
	session, grid := kenKenRound(t, env, player, 1, skillSessionTTL+1)
	assert.Nil(t, player.ok(http.MethodGet, kenKenURL+"/state", nil)["session"])
	message := player.fails(http.MethodPost, kenKenURL+"/finish", map[string]any{"session_id": session.Id, "grid": grid})
	assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameSessionExpired), message)
	assert.Equal(t, 0.0, player.balance())
}

func TestKenKenRejectsDamagedStoredCages(t *testing.T) {
	env := kenKenEnv(t)
	player := env.player(0, gameTestIpA)
	session, grid := kenKenRound(t, env, player, 1, 240)
	require.NoError(t, env.db.Model(session).Update("state", `{"difficulty":1,"size":4,"cages":[{"cells":[0],"op":"","target":1}]}`).Error)
	player.fails(http.MethodGet, kenKenURL+"/state", nil)
	player.fails(http.MethodPost, kenKenURL+"/finish", map[string]any{"session_id": session.Id, "grid": grid})
	assert.Equal(t, 0.0, player.balance())
}

func TestKenKenNormalSolveAccumulatesTimeBeforePaying(t *testing.T) {
	env := kenKenEnv(t)
	player := env.player(0, gameTestIpA)
	for i := 0; i < 2; i++ {
		session, grid := kenKenRound(t, env, player, 2, 100)
		result := player.ok(http.MethodPost, kenKenURL+"/finish", map[string]any{"session_id": session.Id, "grid": grid})
		assert.Equal(t, 2.0, result["score"])
		if i == 0 {
			assert.Equal(t, model.GameRewardLimitedByTime, result["limited_by"])
			assert.Equal(t, 0.0, result["reward"])
		} else {
			assert.Equal(t, 1.0, result["reward"])
		}
	}
	assert.Equal(t, 1.0, player.balance())
}

func TestKenKenTimeCapAndAbandon(t *testing.T) {
	env := kenKenEnv(t)
	player := env.player(0, gameTestIpA)
	session, grid := kenKenRound(t, env, player, 2, 600)
	result := player.ok(http.MethodPost, kenKenURL+"/abandon", map[string]int{"session_id": session.Id})
	assert.Equal(t, 0.0, result["score"])
	assert.Equal(t, 0.0, result["reward"])
	assert.Equal(t, 0.0, result["progress"].(map[string]any)["seconds_today"])
	assert.Equal(t, result, player.ok(http.MethodPost, kenKenURL+"/finish", map[string]any{"session_id": session.Id, "grid": grid}))

	session, grid = kenKenRound(t, env, player, 1, 1800)
	result = player.ok(http.MethodPost, kenKenURL+"/finish", map[string]any{"session_id": session.Id, "grid": grid})
	assert.Equal(t, 320.0, result["progress"].(map[string]any)["seconds_today"])
	assert.Equal(t, 1.0, result["reward"])
}
