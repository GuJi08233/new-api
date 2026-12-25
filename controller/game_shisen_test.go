package controller

import (
	"net/http"
	"slices"
	"testing"
	"testing/synctest"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/shisen"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const shisenPath = "/api/game/shisen"

func TestShisenDisabled(t *testing.T) {
	env := newGameTestEnv(t, gameSetting(nil))
	player := env.player(0, gameTestIpA)
	player.fails(http.MethodPost, shisenPath+"/start", map[string]int{"difficulty": 1})
	player.fails(http.MethodPost, shisenPath+"/finish", map[string]int{"session_id": 1})
}

func TestShisenStartAndSettleOnce(t *testing.T) {
	env := newGameTestEnv(t, gameSetting(func(s *operation_setting.GameSetting) { s.Shisen.Enabled = true }))
	player := env.player(0, gameTestIpA)
	info := player.ok(http.MethodGet, shisenPath, nil)
	assert.Equal(t, "skill", info["kind"])
	assert.Len(t, info["levels"], 3)
	assert.EqualValues(t, 4, info["max_pairs_per_second"])
	for _, difficulty := range []int{0, 4} {
		player.fails(http.MethodPost, shisenPath+"/start", map[string]int{"difficulty": difficulty})
	}
	for _, round := range []struct {
		difficulty, secondsToday, reward int
	}{
		{3, 280, 1},
		{2, 460, 0},
		{3, 740, 0},
	} {
		difficulty := round.difficulty
		start := player.ok(http.MethodPost, shisenPath+"/start", map[string]int{"difficulty": difficulty})
		for _, key := range []string{"seed", "solution", "pairs", "witness"} {
			assert.NotContains(t, start, key)
		}
		session, err := model.GetUserGameSession(player.user.Id, gameShisen, int(start["session_id"].(float64)))
		require.NoError(t, err)
		var state shisenStartRequest
		require.NoError(t, common.UnmarshalJsonStr(session.State, &state))
		require.Equal(t, difficulty, state.Difficulty)
		board, err := shisen.New(uint32(session.Seed), difficulty)
		require.NoError(t, err)
		data, err := common.Marshal(start)
		require.NoError(t, err)
		var public shisen.Board
		require.NoError(t, common.Unmarshal(data, &public))
		assert.Equal(t, board.Level, public.Level)
		assert.Equal(t, board.Tiles, public.Tiles)
		ageSession(t, env, start["session_id"], 600)
		body := map[string]any{"session_id": session.Id, "pairs": board.Solution(), "score": 99, "elapsed": 10000}
		result := player.ok(http.MethodPost, shisenPath+"/finish", body)
		assert.EqualValues(t, difficulty, result["score"])
		assert.Equal(t, map[string]any{"difficulty": float64(difficulty), "pairs": float64(len(board.Tiles) / 2), "won": true}, result["detail"])
		assert.EqualValues(t, round.secondsToday, result["progress"].(map[string]any)["seconds_today"])
		assert.EqualValues(t, round.reward, result["reward"])
		assert.Equal(t, result, player.ok(http.MethodPost, shisenPath+"/finish", body))
		assert.Equal(t, 1.0, player.balance())
	}
}

func TestShisenRejectsIllegalPairs(t *testing.T) {
	env := newGameTestEnv(t, gameSetting(func(s *operation_setting.GameSetting) { s.Shisen.Enabled = true }))
	player := env.player(0, gameTestIpA)
	session, err := model.CreateGameSession(player.user.Id, gameShisen, 42, `{"difficulty":1}`)
	require.NoError(t, err)
	require.NoError(t, env.db.Model(session).Update("created_at", common.GetTimestamp()-600).Error)
	board, err := shisen.New(42, 1)
	require.NoError(t, err)
	solution := board.Solution()
	// Use a complete, legal clear so difficulty is the only reason to reject.
	for _, declared := range []any{3, 0, 4, nil, "1"} {
		player.fails(http.MethodPost, shisenPath+"/finish", map[string]any{
			"session_id": session.Id, "difficulty": declared, "pairs": solution,
		})
	}
	// Swap a later pair to the front, leaving both the length and every
	// other match intact. 34→4 is walled off. 2→10 needs three bends around
	// the top-left corner because neither tile can exit towards the other.
	for _, pair := range []shisen.Pair{{34, 4}, {2, 10}} {
		i := slices.Index(solution, pair)
		require.Positive(t, i)
		require.Equal(t, board.Tiles[pair[0]], board.Tiles[pair[1]])
		blocked := slices.Clone(solution)
		blocked[0], blocked[i] = blocked[i], blocked[0]
		player.fails(http.MethodPost, shisenPath+"/finish", map[string]any{"session_id": session.Id, "pairs": blocked})
	}
	for _, pairs := range []any{nil, solution[:len(solution)-1], append(solution, solution[0])} {
		player.fails(http.MethodPost, shisenPath+"/finish", map[string]any{"session_id": session.Id, "pairs": pairs})
	}
	// Both lines are clear and all positions are used exactly once, but
	// exchanging the partners of the first two pairs mismatches their faces.
	mismatched := slices.Clone(solution)
	mismatched[0][1], mismatched[1][1] = mismatched[1][1], mismatched[0][1]
	require.NotEqual(t, board.Tiles[mismatched[0][0]], board.Tiles[mismatched[0][1]])
	player.fails(http.MethodPost, shisenPath+"/finish", map[string]any{"session_id": session.Id, "pairs": mismatched})

	wire := make([]any, len(solution))
	for i, pair := range solution {
		wire[i] = pair
	}
	body := map[string]any{"session_id": session.Id, "pairs": wire}
	for _, invalid := range []any{[]int{15, 15}, []int{-1, 5}, []int{15, 60}, solution[1], []int{15, 5, 0}, []float64{15.1, 5}} {
		wire[0] = invalid
		player.fails(http.MethodPost, shisenPath+"/finish", body)
	}
	wire[0] = solution[0]
	i := slices.Index(solution, shisen.Pair{0, 18})
	require.Positive(t, i)
	for _, invalid := range []any{[]int{18}, []any{nil, 18}} {
		wire[i] = invalid
		player.fails(http.MethodPost, shisenPath+"/finish", body)
	}
	wire[i] = solution[i]
	other := env.player(0, gameTestIpB)
	other.fails(http.MethodPost, shisenPath+"/finish", body)
	current, err := model.GetUserGameSession(player.user.Id, gameShisen, session.Id)
	require.NoError(t, err)
	assert.Equal(t, model.GameSessionStatusPlaying, current.Status)
	assert.Zero(t, player.balance())
	body["difficulty"] = 1
	result := player.ok(http.MethodPost, shisenPath+"/finish", body)
	assert.EqualValues(t, 1, result["score"])
	assert.EqualValues(t, 0, result["reward"])
}

func TestGameShisenRejectsFastClear(t *testing.T) {
	env := newGameTestEnv(t, gameSetting(func(s *operation_setting.GameSetting) { s.Shisen.Enabled = true }))
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		secondsToday := 0
		for _, tc := range []struct {
			difficulty, firstAllowedSecond int
		}{
			{1, 6},  // 30 pairs, rounded up to 8 seconds, less 2 seconds of slack.
			{2, 7},  // 36 pairs
			{3, 12}, // 56 pairs
		} {
			state, err := common.Marshal(shisenStartRequest{Difficulty: tc.difficulty})
			require.NoError(t, err)
			session, err := model.CreateGameSession(player.user.Id, gameShisen, 42, string(state))
			require.NoError(t, err)
			board, err := shisen.New(42, tc.difficulty)
			require.NoError(t, err)
			body := map[string]any{"session_id": session.Id, "pairs": board.Solution(), "elapsed": 180}
			created := common.GetTimestamp() - int64(tc.firstAllowedSecond)
			require.NoError(t, env.db.Model(session).Update("created_at", created+1).Error)
			player.fails(http.MethodPost, shisenPath+"/finish", body)
			current, err := model.GetUserGameSession(player.user.Id, gameShisen, session.Id)
			require.NoError(t, err)
			assert.Equal(t, model.GameSessionStatusPlaying, current.Status)

			require.NoError(t, env.db.Model(session).Update("created_at", created).Error)
			result := player.ok(http.MethodPost, shisenPath+"/finish", body)
			secondsToday += tc.firstAllowedSecond
			assert.EqualValues(t, tc.difficulty, result["score"])
			assert.EqualValues(t, secondsToday, result["progress"].(map[string]any)["seconds_today"])
			assert.EqualValues(t, 0, result["reward"])
		}
		assert.Zero(t, player.balance())
	})
}
