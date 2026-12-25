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
	"github.com/QuantumNous/new-api/pkg/kakuro"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const kakuroPath = "/api/game/kakuro"

func kakuroEnv(t *testing.T) *gameTestEnv {
	t.Helper()
	require.NoError(t, i18n.Init())
	return newGameTestEnv(t, gameSetting(func(setting *operation_setting.GameSetting) {
		setting.Kakuro.Enabled = true
	}))
}

func kakuroRound(t *testing.T, player *gamePlayer, difficulty int) (*model.GameSession, *kakuro.Puzzle) {
	t.Helper()
	puzzle, err := kakuro.Generate(difficulty, 42)
	require.NoError(t, err)
	state, err := common.Marshal(puzzle.Public())
	require.NoError(t, err)
	session, err := model.CreateGameSession(player.user.Id, gameKakuro, 42, string(state))
	require.NoError(t, err)
	return session, puzzle
}

func TestKakuroDisabled(t *testing.T) {
	require.NoError(t, i18n.Init())
	player := newGameTestEnv(t, gameSetting(nil)).player(0, gameTestIpA)
	player.fails(http.MethodGet, kakuroPath, nil)
	player.fails(http.MethodGet, kakuroPath+"/state", nil)
	player.fails(http.MethodPost, kakuroPath+"/start", map[string]any{"difficulty": 1})
	message := player.fails(http.MethodPost, kakuroPath+"/finish", nil)
	assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGamePlayDisabled), message)
}

func TestKakuroStartAndRestoreExposeNoAnswer(t *testing.T) {
	env := kakuroEnv(t)
	player := env.player(0, gameTestIpA)
	info := player.ok(http.MethodGet, kakuroPath, nil)
	assert.Equal(t, "skill", info["kind"])
	assert.Len(t, info["levels"], 3)
	assert.EqualValues(t, 180, info["rule"].(map[string]any)["min_seconds_per_coin"])
	for _, invalid := range []any{nil, 0, 4, "1", 1.5} {
		player.fails(http.MethodPost, kakuroPath+"/start", map[string]any{"difficulty": invalid})
	}
	for difficulty := 1; difficulty <= 3; difficulty++ {
		view := player.ok(http.MethodPost, kakuroPath+"/start", map[string]any{"difficulty": difficulty})
		id := int(view["session_id"].(float64))
		session, err := model.GetUserGameSession(player.user.Id, gameKakuro, id)
		require.NoError(t, err)
		puzzle, err := kakuro.Generate(difficulty, uint32(session.Seed))
		require.NoError(t, err)
		expected := make([]any, len(puzzle.Cells))
		for i, cell := range puzzle.Cells {
			square := map[string]any{"kind": cell.Kind}
			if cell.Kind == "clue" {
				if cell.Across != 0 {
					square["across"] = float64(cell.Across)
				}
				if cell.Down != 0 {
					square["down"] = float64(cell.Down)
				}
			}
			expected[i] = square
		}
		var stored map[string]any
		require.NoError(t, common.UnmarshalJsonStr(session.State, &stored))
		assert.Equal(t, map[string]any{"difficulty": float64(difficulty), "size": float64(puzzle.Size), "cells": expected}, stored)
		state := player.ok(http.MethodGet, kakuroPath+"/state", nil)
		require.Len(t, state, 1)
		for _, data := range []map[string]any{view, state["session"].(map[string]any)} {
			assert.Len(t, data, 6, "no seed, answers or extra fields")
			assert.EqualValues(t, session.Id, data["session_id"])
			assert.EqualValues(t, difficulty, data["difficulty"])
			assert.EqualValues(t, puzzle.Size, data["size"])
			assert.EqualValues(t, session.CreatedAt, data["started_at"])
			assert.Contains(t, data, "elapsed")
			assert.Equal(t, expected, data["cells"])
		}
	}
}

func TestKakuroFinishAcceptsAlternateSolutionAndRejectsInvalidGrids(t *testing.T) {
	env := kakuroEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		session, puzzle := kakuroRound(t, player, 1)
		time.Sleep(300 * time.Second)
		solution := puzzle.Solution
		duplicateAcross, duplicateDown := slices.Clone(solution), slices.Clone(solution)
		duplicateAcross[21], duplicateAcross[22], duplicateAcross[27], duplicateAcross[28] = 6, 9, 9, 4
		duplicateDown[28], duplicateDown[29], duplicateDown[34], duplicateDown[35] = 9, 7, 6, 8
		edited := func(index int, value any) []any {
			grid := make([]any, len(solution))
			for i, digit := range solution {
				grid[i] = digit
			}
			grid[index] = value
			return grid
		}
		for name, grid := range map[string]any{
			"missing": nil, "short": solution[1:], "long": append(slices.Clone(solution), 0),
			"empty": edited(7, 0), "negative": edited(7, -1), "too high": edited(7, 10),
			"fraction": edited(7, 8.5), "string": edited(7, "9"), "null black": edited(0, nil),
			"black": edited(0, 1), "clue": edited(1, 1), "wrong sum": edited(7, 8),
			"duplicate across": duplicateAcross, "duplicate down": duplicateDown,
		} {
			message := player.fails(http.MethodPost, kakuroPath+"/finish", map[string]any{
				"session_id": session.Id, "difficulty": 1, "grid": grid,
			})
			assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameReplayInvalid), message, name)
		}
		for key, value := range map[string]any{"difficulty": 2, "size": 7, "cells": []int{}} {
			body := map[string]any{"session_id": session.Id, "difficulty": 1, "grid": solution}
			body[key] = value
			player.fails(http.MethodPost, kakuroPath+"/finish", body)
		}
		alternate := slices.Clone(solution)
		alternate[7], alternate[8], alternate[13], alternate[14] = 5, 9, 9, 2
		require.NotEqual(t, solution, alternate)
		result := player.ok(http.MethodPost, kakuroPath+"/finish", map[string]any{
			"session_id": session.Id, "difficulty": 1, "size": 6, "grid": alternate,
		})
		assert.EqualValues(t, 1, result["score"])
		assert.EqualValues(t, 1, result["progress"].(map[string]any)["plays_today"])
		assert.Zero(t, player.balance())
		assert.Equal(t, result, player.ok(http.MethodPost, kakuroPath+"/finish", map[string]any{
			"session_id": session.Id, "difficulty": 1, "grid": solution,
		}))
	})
}

func TestKakuroFinishValidatesBoardAndIsIdempotent(t *testing.T) {
	env := kakuroEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		other := env.player(0, gameTestIpB)
		session, puzzle := kakuroRound(t, player, 3)
		time.Sleep(180 * time.Second)
		answer := map[string]any{"session_id": session.Id, "difficulty": 3, "grid": puzzle.Solution, "score": 99}
		message := other.fails(http.MethodPost, kakuroPath+"/finish", answer)
		assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameSessionNotFound), message)
		assert.Zero(t, player.balance())
		result := player.ok(http.MethodPost, kakuroPath+"/finish", answer)
		assert.EqualValues(t, 3, result["score"])
		assert.EqualValues(t, 1, result["reward"])
		assert.Equal(t, map[string]any{"cells": float64(len(puzzle.WhiteCells())), "difficulty": float64(3), "won": true}, result["detail"])
		assert.EqualValues(t, 180, result["progress"].(map[string]any)["seconds_today"])
		player.fails(http.MethodPost, kakuroPath+"/finish", map[string]any{
			"session_id": session.Id, "difficulty": 3, "grid": make([]int, 64),
		})
		assert.Equal(t, result, player.ok(http.MethodPost, kakuroPath+"/finish", answer))
		assert.Nil(t, player.ok(http.MethodGet, kakuroPath+"/state", nil)["session"])
		second, next := kakuroRound(t, player, 2)
		time.Sleep(600 * time.Second)
		again := player.ok(http.MethodPost, kakuroPath+"/finish", map[string]any{
			"session_id": second.Id, "difficulty": 2, "grid": next.Solution,
		})
		assert.EqualValues(t, 0, again["reward"])
		assert.EqualValues(t, 2, again["progress"].(map[string]any)["plays_today"])
		assert.EqualValues(t, 180+20*15, again["progress"].(map[string]any)["seconds_today"], "idle time capped at 15 seconds per white cell")
		assert.Equal(t, 1.0, player.balance())
	})
}

func TestKakuroRejectsTooFastAndExpiredRounds(t *testing.T) {
	env := kakuroEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		seconds := 0
		for difficulty := 1; difficulty <= 3; difficulty++ {
			session, puzzle := kakuroRound(t, player, difficulty)
			body := map[string]any{"session_id": session.Id, "difficulty": difficulty, "grid": puzzle.Solution, "elapsed": 999}
			minSeconds := (len(puzzle.WhiteCells()) + 1) / 2
			time.Sleep(time.Duration(minSeconds-1) * time.Second)
			message := player.fails(http.MethodPost, kakuroPath+"/finish", body)
			assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameReplayInvalid), message)
			state := player.ok(http.MethodGet, kakuroPath+"/state", nil)["session"].(map[string]any)
			assert.EqualValues(t, minSeconds-1, state["elapsed"])
			time.Sleep(time.Second)
			result := player.ok(http.MethodPost, kakuroPath+"/finish", body)
			seconds += minSeconds
			assert.EqualValues(t, difficulty, result["score"])
			assert.EqualValues(t, seconds, result["progress"].(map[string]any)["seconds_today"])
			assert.EqualValues(t, 0, result["reward"])
		}

		expired, puzzle := kakuroRound(t, player, 1)
		time.Sleep(skillSessionTTL * time.Second)
		assert.NotNil(t, player.ok(http.MethodGet, kakuroPath+"/state", nil)["session"])
		time.Sleep(time.Second)
		assert.Nil(t, player.ok(http.MethodGet, kakuroPath+"/state", nil)["session"])
		message := player.fails(http.MethodPost, kakuroPath+"/finish", map[string]any{
			"session_id": expired.Id, "difficulty": 1, "grid": puzzle.Solution,
		})
		assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameSessionExpired), message)
		assert.Zero(t, player.balance())
	})
}
