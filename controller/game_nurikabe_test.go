package controller

import (
	"net/http"
	"strings"
	"testing"
	"testing/synctest"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/nurikabe"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const nurikabePath = "/api/game/nurikabe"

func nurikabeSetting() *operation_setting.GameSetting {
	return gameSetting(func(s *operation_setting.GameSetting) { s.Nurikabe.Enabled = true })
}

func TestNurikabeDisabled(t *testing.T) {
	env := newGameTestEnv(t, gameSetting(nil))
	player := env.player(0, gameTestIpA)
	player.fails(http.MethodGet, nurikabePath, nil)
	player.fails(http.MethodGet, nurikabePath+"/state", nil)
	player.fails(http.MethodPost, nurikabePath+"/start", map[string]any{"difficulty": 1})
	player.fails(http.MethodPost, nurikabePath+"/finish", nil)
}

func TestNurikabeStartRestoreAndZeroAnswerLeak(t *testing.T) {
	env := newGameTestEnv(t, nurikabeSetting())
	player := env.player(0, gameTestIpA)
	for level := 1; level <= 3; level++ {
		view := player.ok(http.MethodPost, nurikabePath+"/start", map[string]any{"difficulty": level})
		id := view["session_id"]
		puzzle, solution, err := nurikabe.Generate(level, uint32(sessionSeed(t, env, id)))
		require.NoError(t, err)
		assert.NotContains(t, view, "solution")
		assert.NotContains(t, view, "cells")
		assert.EqualValues(t, level, view["difficulty"])
		assert.EqualValues(t, puzzle.Size, view["size"])
		assert.Equal(t, puzzle.Clues, toInts(view["clues"]))
		assert.True(t, nurikabe.Verify(puzzle, solution.Cells))
		stored, err := common.Marshal(map[string]any{"difficulty": level, "size": puzzle.Size, "clues": puzzle.Clues, "solution": solution})
		require.NoError(t, err)
		require.NoError(t, env.db.Model(&model.GameSession{}).Where("id = ?", int(id.(float64))).Update("state", string(stored)).Error)
		restored := player.ok(http.MethodGet, nurikabePath+"/state", nil)["session"].(map[string]any)
		assert.NotContains(t, restored, "solution")
		assert.NotContains(t, restored, "cells")
		assert.Equal(t, view, restored)
		player.fails(http.MethodPost, nurikabePath+"/start", map[string]any{"difficulty": level, "padding": strings.Repeat("x", 16<<10)})
	}
}

func TestNurikabeFinishValidatesSolutionAndIsIdempotent(t *testing.T) {
	env := newGameTestEnv(t, nurikabeSetting())
	player := env.player(0, gameTestIpA)
	view := player.ok(http.MethodPost, nurikabePath+"/start", map[string]any{"difficulty": 2})
	id := view["session_id"]
	puzzle, solution, err := nurikabe.Generate(2, uint32(sessionSeed(t, env, id)))
	require.NoError(t, err)
	ageSession(t, env, id, 300)
	body := map[string]any{"session_id": id, "difficulty": 2, "cells": solution.Cells}
	clueCell := -1
	for index, clue := range puzzle.Clues {
		if clue > 0 {
			clueCell = index
			break
		}
	}
	require.GreaterOrEqual(t, clueCell, 0)
	wrongCells := append([]bool(nil), solution.Cells...)
	wrongCells[clueCell] = false
	for _, bad := range []map[string]any{
		{"session_id": id, "difficulty": 1, "cells": solution.Cells},
		{"session_id": id, "difficulty": 2, "cells": solution.Cells[:len(solution.Cells)-1]},
		{"session_id": id, "difficulty": 2, "cells": wrongCells},
		{"session_id": id, "difficulty": 2, "cells": solution.Cells, "score": 99},
	} {
		player.fails(http.MethodPost, nurikabePath+"/finish", bad)
	}
	result := player.ok(http.MethodPost, nurikabePath+"/finish", body)
	assert.EqualValues(t, 2, result["score"])
	assert.Equal(t, result, player.ok(http.MethodPost, nurikabePath+"/finish", body))
	assert.Equal(t, map[string]any{"session": nil}, player.ok(http.MethodGet, nurikabePath+"/state", nil))
	assert.True(t, nurikabe.Verify(puzzle, solution.Cells))
}

func TestNurikabeRejectsTooFastCompletion(t *testing.T) {
	env := newGameTestEnv(t, nurikabeSetting())
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		view := player.ok(http.MethodPost, nurikabePath+"/start", map[string]any{"difficulty": 3})
		id := view["session_id"]
		_, solution, err := nurikabe.Generate(3, uint32(sessionSeed(t, env, id)))
		require.NoError(t, err)
		body := map[string]any{"session_id": id, "difficulty": 3, "cells": solution.Cells}
		minSeconds := int64((81 + nurikabeCellsPerSecond - 1) / nurikabeCellsPerSecond)
		ageSession(t, env, id, minSeconds-1)
		player.fails(http.MethodPost, nurikabePath+"/finish", body)
		ageSession(t, env, id, 1)
		result := player.ok(http.MethodPost, nurikabePath+"/finish", body)
		assert.EqualValues(t, 3, result["score"])
		assert.EqualValues(t, minSeconds, result["progress"].(map[string]any)["seconds_today"])
	})
}

func TestNurikabeRejectsExpiredSession(t *testing.T) {
	env := newGameTestEnv(t, nurikabeSetting())
	player := env.player(0, gameTestIpA)
	view := player.ok(http.MethodPost, nurikabePath+"/start", map[string]any{"difficulty": 1})
	id := view["session_id"]
	_, solution, err := nurikabe.Generate(1, uint32(sessionSeed(t, env, id)))
	require.NoError(t, err)
	ageSession(t, env, id, skillSessionTTL+1)
	player.fails(http.MethodPost, nurikabePath+"/finish", map[string]any{
		"session_id": id,
		"difficulty": 1,
		"cells":      solution.Cells,
	})
	assert.Equal(t, map[string]any{"session": nil}, player.ok(http.MethodGet, nurikabePath+"/state", nil))
}

func toInts(value any) []int {
	items, ok := value.([]any)
	if !ok {
		return nil
	}
	result := make([]int, len(items))
	for i, item := range items {
		result[i] = int(item.(float64))
	}
	return result
}
