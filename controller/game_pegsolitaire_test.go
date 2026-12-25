package controller

import (
	"net/http"
	"os"
	"strings"
	"testing"
	"testing/synctest"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/pegsolitaire"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const pegSolitairePath = "/api/game/pegsolitaire"

type pegSolitaireFixture struct {
	pegsolitaire.Board
	Jumps []pegsolitaire.Jump `json:"jumps"`
}

func pegSolitaireFixtures(t *testing.T) (*gameTestEnv, []pegSolitaireFixture) {
	t.Helper()
	data, err := os.ReadFile("../pkg/pegsolitaire/testdata/golden.json")
	require.NoError(t, err)
	var rounds []pegSolitaireFixture
	require.NoError(t, common.Unmarshal(data, &rounds))
	require.Len(t, rounds, 3)
	env := newGameTestEnv(t, gameSetting(func(s *operation_setting.GameSetting) { s.PegSolitaire.Enabled = true }))
	return env, rounds
}

func TestPegSolitaireDisabled(t *testing.T) {
	env := newGameTestEnv(t, gameSetting(nil))
	player := env.player(0, gameTestIpA)
	player.fails(http.MethodGet, pegSolitairePath, nil)
	player.fails(http.MethodPost, pegSolitairePath+"/start", map[string]int{"difficulty": 1})
	player.fails(http.MethodPost, pegSolitairePath+"/finish", map[string]int{"session_id": 1})
}

func TestPegSolitaireStartAndSettleOnce(t *testing.T) {
	env, rounds := pegSolitaireFixtures(t)
	player := env.player(0, gameTestIpA)
	info := player.ok(http.MethodGet, pegSolitairePath, nil)
	assert.Equal(t, "skill", info["kind"])
	assert.Equal(t, "pegsolitaire", info["key"])
	for _, d := range []any{0, 4, 1.5, "1", nil} {
		player.fails(http.MethodPost, pegSolitairePath+"/start", map[string]any{"difficulty": d})
	}
	for i, round := range rounds {
		start := player.ok(http.MethodPost, pegSolitairePath+"/start", map[string]int{"difficulty": i + 1})
		id := start["session_id"]
		require.Positive(t, id)
		assert.Len(t, start, 4)
		data, err := common.Marshal(start)
		require.NoError(t, err)
		var board pegsolitaire.Board
		require.NoError(t, common.Unmarshal(data, &board))
		assert.Equal(t, round.Board, board)
		ageSession(t, env, id, 600)
		body := map[string]any{
			"session_id": id, "jumps": round.Jumps, "difficulty": i + 1,
			"score": 99, "reward": 9, "elapsed": 6000, "center_finish": i != 0,
		}
		result := player.ok(http.MethodPost, pegSolitairePath+"/finish", body)
		assert.EqualValues(t, i+1, result["score"])
		assert.Equal(t, map[string]any{
			"difficulty": float64(i + 1), "won": true, "jumps": float64(len(round.Jumps)), "center_finish": i == 0,
		}, result["detail"])
		assert.EqualValues(t, []int{186, 396, 630}[i], result["progress"].(map[string]any)["seconds_today"])
		assert.EqualValues(t, []int{0, 1, 0}[i], result["reward"])
		assert.Equal(t, result, player.ok(http.MethodPost, pegSolitairePath+"/finish", body))
	}
	// The English opening also permits a finish on the rightmost hole.
	// The same difficulty still wins, but the client cannot claim the badge.
	english := rounds[0]
	english.Jumps[len(english.Jumps)-1] = pegsolitaire.Jump{25, 27}
	start := player.ok(http.MethodPost, pegSolitairePath+"/start", map[string]int{"difficulty": 1})
	ageSession(t, env, start["session_id"], 180)
	result := player.ok(http.MethodPost, pegSolitairePath+"/finish", map[string]any{
		"session_id": start["session_id"], "jumps": english.Jumps, "center_finish": true,
	})
	assert.EqualValues(t, 1, result["score"])
	assert.Equal(t, false, result["detail"].(map[string]any)["center_finish"])
	assert.Equal(t, 1.0, player.balance())
}

func TestGamePegSolitaireRejectsIllegalReplay(t *testing.T) {
	env, rounds := pegSolitaireFixtures(t)
	player := env.player(0, gameTestIpA)
	start := player.ok(http.MethodPost, pegSolitairePath+"/start", map[string]int{"difficulty": 2})
	id := start["session_id"]
	ageSession(t, env, id, 180)
	jumps := rounds[1].Jumps
	path := pegSolitairePath + "/finish"
	body := map[string]any{"session_id": id, "jumps": jumps}
	env.player(0, gameTestIpB).fails(http.MethodPost, path, body)
	for _, d := range []any{3, nil, "2"} {
		body["difficulty"] = d
		player.fails(http.MethodPost, path, body)
	}
	delete(body, "difficulty")
	for _, invalid := range []any{nil, jumps[:len(jumps)-1], append(jumps, jumps[0])} {
		player.fails(http.MethodPost, path, map[string]any{"session_id": id, "jumps": invalid})
	}
	wire := make([]any, len(jumps))
	for i, move := range jumps {
		wire[i] = move
	}
	body["jumps"] = wire
	for _, invalid := range []any{
		[]int{-1, 10}, []int{8, 49}, []int{2, 10},
		[]int{8}, []int{8, 10, 20}, []any{nil, 10}, []any{8, nil}, []float64{8.5, 10}, nil,
	} {
		wire[0] = invalid
		player.fails(http.MethodPost, path, body)
	}
	wire[0] = jumps[0]
	wire[1] = jumps[0]
	player.fails(http.MethodPost, path, body)
	wire[1] = jumps[1]
	body["padding"] = strings.Repeat("x", 4096)
	player.fails(http.MethodPost, path, body)
	delete(body, "padding")
	session, err := model.GetUserGameSession(player.user.Id, gamePegSolitaire, int(id.(float64)))
	require.NoError(t, err)
	assert.Equal(t, model.GameSessionStatusPlaying, session.Status)
	assert.Zero(t, player.balance())
	assert.EqualValues(t, 1, player.ok(http.MethodPost, path, body)["reward"])
}

func TestGamePegSolitaireRejectsFastClear(t *testing.T) {
	env, rounds := pegSolitaireFixtures(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		for i, round := range rounds {
			start := player.ok(http.MethodPost, pegSolitairePath+"/start", map[string]int{"difficulty": i + 1})
			body := map[string]any{"session_id": start["session_id"], "jumps": round.Jumps, "elapsed": 180}
			// Advance the synthetic clock to either side of the 4 jumps/s limit.
			time.Sleep(time.Duration(7+i) * time.Second)
			player.fails(http.MethodPost, pegSolitairePath+"/finish", body)
			time.Sleep(time.Second)
			result := player.ok(http.MethodPost, pegSolitairePath+"/finish", body)
			assert.EqualValues(t, []int{8, 17, 27}[i], result["progress"].(map[string]any)["seconds_today"])
			assert.Zero(t, result["reward"])
		}
		assert.Zero(t, player.balance())
	})
}
