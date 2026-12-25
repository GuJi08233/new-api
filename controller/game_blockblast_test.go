package controller

import (
	"net/http"
	"os"
	"strings"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/blockblast"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const blockBlastPath = "/api/game/blockblast"

func blockBlastSetting() *operation_setting.GameSetting {
	return gameSetting(func(s *operation_setting.GameSetting) {
		s.BlockBlast.Enabled = true
	})
}

func TestBlockBlastDisabled(t *testing.T) {
	env := newGameTestEnv(t, gameSetting(nil))
	player := env.player(0, gameTestIpA)
	player.fails(http.MethodGet, blockBlastPath, nil)
	player.fails(http.MethodPost, blockBlastPath+"/start", nil)
	player.fails(http.MethodPost, blockBlastPath+"/finish", nil)
}

func TestBlockBlastStartAndEarlyFinish(t *testing.T) {
	env := newGameTestEnv(t, blockBlastSetting())
	player := env.player(0, gameTestIpA)
	info := player.ok(http.MethodGet, blockBlastPath, nil)
	assert.Equal(t, "skill", info["kind"])
	assert.Equal(t, "blockblast", info["key"])
	start := player.ok(http.MethodPost, blockBlastPath+"/start", nil)
	id := start["session_id"]
	seed := uint32(start["seed"].(float64))
	require.EqualValues(t, seed, sessionSeed(t, env, id))
	ageSession(t, env, id, 600)
	local := blockblast.New(seed)
	require.True(t, local.Place(0, 0, 0))
	// With the same first move, seed 0 yields 30 and seed 1 yields 20.
	// Keep the forged result distinguishable for every server-issued seed.
	forgedSeed := 0
	if local.Score == 30 {
		forgedSeed = 1
	}
	body := map[string]any{"session_id": id, "moves": []blockblast.Move{{}}, "score": 999999, "seed": forgedSeed}
	env.player(0, gameTestIpB).fails(http.MethodPost, blockBlastPath+"/finish", body)
	result := player.ok(http.MethodPost, blockBlastPath+"/finish", body)
	assert.EqualValues(t, local.Score, result["score"])
	assert.Equal(t, false, result["detail"].(map[string]any)["over"])
	assert.EqualValues(t, 5, result["progress"].(map[string]any)["seconds_today"])
	assert.EqualValues(t, 0, result["reward"])
}

func TestBlockBlastReplaySpeedAndIdempotence(t *testing.T) {
	env := newGameTestEnv(t, blockBlastSetting())
	player := env.player(0, gameTestIpA)
	data, err := os.ReadFile("../pkg/blockblast/testdata/golden.json")
	require.NoError(t, err)
	var games []struct {
		Name  string
		Seed  uint32
		Moves []blockblast.Move
	}
	require.NoError(t, common.Unmarshal(data, &games))
	var moves []blockblast.Move
	var seed uint32
	for _, game := range games {
		if game.Name == "streak" {
			moves, seed = game.Moves, game.Seed
		}
	}
	require.Len(t, moves, 35)
	session, err := model.CreateGameSession(player.user.Id, gameBlockBlast, seed, "")
	require.NoError(t, err)
	body := map[string]any{"session_id": session.Id, "moves": moves}
	player.fails(http.MethodPost, blockBlastPath+"/finish", body)
	require.NoError(t, env.db.Model(session).Update("created_at", session.CreatedAt-300).Error)
	body["moves"] = append(moves, blockblast.Move{})
	player.fails(http.MethodPost, blockBlastPath+"/finish", body)
	assert.Zero(t, player.balance())
	// 35 placements count for 175 seconds. The next game supplies the last 5.
	body["moves"] = moves
	result := player.ok(http.MethodPost, blockBlastPath+"/finish", body)
	assert.EqualValues(t, 3460, result["score"])
	assert.EqualValues(t, 3460, result["best_score"])
	assert.Equal(t, map[string]any{"moves": 35.0, "lines": 13.0, "best_combo": 4.0, "all_clears": 0.0, "over": true}, result["detail"])
	assert.Equal(t, model.GameRewardLimitedByTime, result["limited_by"])
	assert.EqualValues(t, 1, result["progress"].(map[string]any)["pending_reward"])
	start := player.ok(http.MethodPost, blockBlastPath+"/start", nil)
	ageSession(t, env, start["session_id"], 10)
	body = map[string]any{"session_id": start["session_id"], "moves": []blockblast.Move{{}}}
	paid := player.ok(http.MethodPost, blockBlastPath+"/finish", body)
	assert.EqualValues(t, 1, paid["reward"])
	body["moves"] = []blockblast.Move{}
	assert.Equal(t, paid, player.ok(http.MethodPost, blockBlastPath+"/finish", body))
	assert.Equal(t, 1.0, player.balance())
}

func TestBlockBlastRejectsMalformedMoves(t *testing.T) {
	env := newGameTestEnv(t, blockBlastSetting())
	player := env.player(0, gameTestIpA)
	start := player.ok(http.MethodPost, blockBlastPath+"/start", nil)
	id := start["session_id"]
	ageSession(t, env, id, 3000)
	for _, moves := range []any{
		nil, "000", []any{nil}, []any{map[string]int{"slot": 0, "row": 0}},
		[]any{map[string]any{"slot": nil, "row": 0, "col": 0}},
		[]any{map[string]any{"slot": 0, "row": 0.5, "col": 0}},
		[]blockblast.Move{{Slot: 3}}, []blockblast.Move{{Row: 8}}, []blockblast.Move{{Col: -1}},
		[]blockblast.Move{{}, {Row: 1}}, make([]blockblast.Move, blockblast.MaxMoves+1),
	} {
		player.fails(http.MethodPost, blockBlastPath+"/finish", map[string]any{"session_id": id, "moves": moves})
	}
	player.fails(http.MethodPost, blockBlastPath+"/finish", map[string]any{"session_id": id, "moves": []blockblast.Move{}, "padding": strings.Repeat("x", blockBlastFinishMaxBytes)})
	empty := player.ok(http.MethodPost, blockBlastPath+"/finish", map[string]any{"session_id": id, "moves": []blockblast.Move{}})
	assert.EqualValues(t, 0, empty["score"])
	assert.EqualValues(t, 0, empty["progress"].(map[string]any)["seconds_today"])
}
