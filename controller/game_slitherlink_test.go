package controller

import (
	"net/http"
	"strings"
	"testing"
	"testing/synctest"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/slitherlink"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const slitherlinkPath = "/api/game/slitherlink"

func slitherlinkSetting() *operation_setting.GameSetting {
	return gameSetting(func(s *operation_setting.GameSetting) {
		s.Slitherlink.Enabled = true
	})
}

func TestSlitherlinkDisabled(t *testing.T) {
	env := newGameTestEnv(t, gameSetting(nil))
	player := env.player(0, gameTestIpA)
	player.fails(http.MethodGet, slitherlinkPath, nil)
	player.fails(http.MethodGet, slitherlinkPath+"/state", nil)
	player.fails(http.MethodPost, slitherlinkPath+"/start", map[string]any{"difficulty": 1})
	player.fails(http.MethodPost, slitherlinkPath+"/finish", nil)
}

func TestSlitherlinkStartAndRestoreExposeOnlyClues(t *testing.T) {
	env := newGameTestEnv(t, slitherlinkSetting())
	player := env.player(0, gameTestIpA)
	info := player.ok(http.MethodGet, slitherlinkPath, nil)
	assert.Equal(t, "skill", info["kind"])
	assert.Equal(t, "slitherlink", info["key"])
	for _, invalid := range []any{nil, 0, 4, "1", 1.5} {
		player.fails(http.MethodPost, slitherlinkPath+"/start", map[string]any{"difficulty": invalid})
	}
	other := env.player(0, gameTestIpB)
	empty := map[string]any{"session": nil}
	assert.Equal(t, empty, player.ok(http.MethodGet, slitherlinkPath+"/state", nil))
	for index, size := range []int{5, 7, 9} {
		level := index + 1
		view := player.ok(http.MethodPost, slitherlinkPath+"/start", map[string]any{"difficulty": level})
		id := view["session_id"]
		puzzle, _, err := slitherlink.Generate(level, uint32(sessionSeed(t, env, id)))
		require.NoError(t, err)
		clues := make([]any, size*size)
		for i, clue := range puzzle.Clues {
			clues[i] = float64(clue)
		}
		assert.Equal(t, map[string]any{
			"session_id": id, "difficulty": float64(level), "size": float64(size), "clues": clues,
		}, view)
		// Even if a future version adds private fields to storage, only public clues may be restored.
		stored, err := common.Marshal(map[string]any{
			"difficulty": level, "size": size, "clues": clues, "seed": 42,
			"solution": []int{1, 2}, "h_edges": []bool{true}, "v_edges": []bool{true},
		})
		require.NoError(t, err)
		require.NoError(t, env.db.Model(&model.GameSession{}).Where("id = ?", int(id.(float64))).Update("state", string(stored)).Error)
		assert.Equal(t, map[string]any{"session": view}, player.ok(http.MethodGet, slitherlinkPath+"/state", nil))
		assert.Equal(t, empty, other.ok(http.MethodGet, slitherlinkPath+"/state", nil))
		player.fails(http.MethodPost, slitherlinkPath+"/start", map[string]any{"difficulty": level, "padding": strings.Repeat("x", 4096)})
		assert.Equal(t, map[string]any{"session": view}, player.ok(http.MethodGet, slitherlinkPath+"/state", nil))
	}
}

func TestSlitherlinkServerScoreRewardAndIdempotence(t *testing.T) {
	env := newGameTestEnv(t, slitherlinkSetting())
	player := env.player(0, gameTestIpA)
	other := env.player(0, gameTestIpB)
	for _, level := range []int{1, 2, 3} {
		start := player.ok(http.MethodPost, slitherlinkPath+"/start", map[string]any{"difficulty": level})
		id := start["session_id"]
		_, solution, err := slitherlink.Generate(level, uint32(sessionSeed(t, env, id)))
		require.NoError(t, err)
		ageSession(t, env, id, 200)
		body := map[string]any{
			"session_id": id, "difficulty": level%3 + 1, "score": 100, "reward": 999,
			"h_edges": solution.HEdges, "v_edges": solution.VEdges,
		}
		player.fails(http.MethodPost, slitherlinkPath+"/finish", body)
		body["difficulty"] = level
		other.fails(http.MethodPost, slitherlinkPath+"/finish", body)
		result := player.ok(http.MethodPost, slitherlinkPath+"/finish", body)
		assert.EqualValues(t, level, result["score"])
		assert.EqualValues(t, level, result["detail"].(map[string]any)["difficulty"])
		assert.EqualValues(t, level, result["progress"].(map[string]any)["plays_today"])
		assert.Equal(t, []float64{0, 1, 0}[level-1], result["reward"])
		assert.Equal(t, result, player.ok(http.MethodPost, slitherlinkPath+"/finish", body))
		assert.Equal(t, map[string]any{"session": nil}, player.ok(http.MethodGet, slitherlinkPath+"/state", nil))
	}
	assert.Equal(t, 1.0, player.balance())
	assert.Zero(t, other.balance())
}

func TestSlitherlinkRejectsInvalidLoopsAndMalformedEdges(t *testing.T) {
	env := newGameTestEnv(t, slitherlinkSetting())
	player := env.player(0, gameTestIpA)
	// Only the central zero constrains this board, isolating topology errors.
	clues := make([]int, 25)
	for i := range clues {
		clues[i] = -1
	}
	clues[12] = 0
	state, err := common.Marshal(slitherlink.Puzzle{Size: 5, Difficulty: 1, Clues: clues})
	require.NoError(t, err)
	session, err := model.CreateGameSession(player.user.Id, gameSlitherlink, 1, string(state))
	require.NoError(t, err)
	ageSession(t, env, float64(session.Id), 300)
	for _, tc := range []struct {
		name string
		h, v []int
	}{
		{"empty", nil, nil},
		{"open", []int{0, 5}, []int{0}},
		{"branch", []int{0, 1, 5}, []int{0, 1}},
		{"crossing", []int{0, 5, 6, 11}, []int{0, 1, 7, 8}},
		{"two loops", []int{0, 5, 24, 29}, []int{0, 1, 28, 29}},
		{"three loops", []int{0, 5, 4, 9, 24, 29}, []int{0, 1, 4, 5, 28, 29}},
		{"wrong clue", []int{12, 17}, []int{14, 15}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			h, v := make([]bool, 30), make([]bool, 30)
			for _, i := range tc.h {
				h[i] = true
			}
			for _, i := range tc.v {
				v[i] = true
			}
			player.fails(http.MethodPost, slitherlinkPath+"/finish", map[string]any{
				"session_id": session.Id, "difficulty": 1, "h_edges": h, "v_edges": v,
				"clues": make([]int, 25),
			})
		})
	}

	h, v := make([]any, 30), make([]bool, 30)
	for i := range h {
		h[i] = i == 0 || i == 5
	}
	v[0], v[1] = true, true
	body := map[string]any{"session_id": session.Id, "difficulty": 1, "h_edges": h, "v_edges": v}
	for _, bad := range []any{nil, 0, "false"} {
		h[2] = bad
		player.fails(http.MethodPost, slitherlinkPath+"/finish", body)
	}
	h[2] = false
	for _, bad := range []any{nil, v[1:], append(v, false)} {
		body["v_edges"] = bad
		player.fails(http.MethodPost, slitherlinkPath+"/finish", body)
	}
	body["v_edges"] = v
	body["padding"] = strings.Repeat(" ", 4096)
	player.fails(http.MethodPost, slitherlinkPath+"/finish", body)
	delete(body, "padding")
	result := player.ok(http.MethodPost, slitherlinkPath+"/finish", body)
	assert.EqualValues(t, 1, result["score"])
	progress := result["progress"].(map[string]any)
	assert.EqualValues(t, 1, progress["plays_today"])
	assert.EqualValues(t, 40, progress["seconds_today"])
}

func TestSlitherlinkRejectsTooFastAndExpiredSolutions(t *testing.T) {
	env := newGameTestEnv(t, slitherlinkSetting())
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		for _, expired := range []bool{false, true} {
			start := player.ok(http.MethodPost, slitherlinkPath+"/start", map[string]any{"difficulty": 2})
			id := start["session_id"]
			_, solution, err := slitherlink.Generate(2, uint32(sessionSeed(t, env, id)))
			require.NoError(t, err)
			body := map[string]any{
				"session_id": id, "difficulty": 2, "h_edges": solution.HEdges, "v_edges": solution.VEdges, "elapsed": 999,
			}
			var edges int64
			for _, on := range append(solution.HEdges, solution.VEdges...) {
				if on {
					edges++
				}
			}
			if expired {
				ageSession(t, env, id, skillSessionTTL)
				assert.Equal(t, start, player.ok(http.MethodGet, slitherlinkPath+"/state", nil)["session"])
				ageSession(t, env, id, 1)
				assert.Equal(t, map[string]any{"session": nil}, player.ok(http.MethodGet, slitherlinkPath+"/state", nil))
				player.fails(http.MethodPost, slitherlinkPath+"/finish", body)
				continue
			}
			ageSession(t, env, id, (edges-1)/6)
			player.fails(http.MethodPost, slitherlinkPath+"/finish", body)
			ageSession(t, env, id, 1)
			result := player.ok(http.MethodPost, slitherlinkPath+"/finish", body)
			assert.EqualValues(t, 2, result["score"])
			assert.Zero(t, result["reward"])
			assert.Equal(t, model.GameRewardLimitedByTime, result["limited_by"])
			assert.EqualValues(t, (edges+5)/6, result["progress"].(map[string]any)["seconds_today"])
		}
	})
}
