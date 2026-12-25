package controller

import (
	"net/http"
	"os"
	"strings"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/towerdefense"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const towerDefensePath = "/api/game/towerdefense"

func TestTowerDefenseDisabledByDefault(t *testing.T) {
	env := newGameTestEnv(t, gameSetting(nil))
	player := env.player(0, gameTestIpA)
	player.fails(http.MethodGet, towerDefensePath, nil)
	player.fails(http.MethodPost, towerDefensePath+"/start", nil)
	player.fails(http.MethodPost, towerDefensePath+"/finish", nil)
}

func TestTowerDefenseStartAndPartialReplay(t *testing.T) {
	env := newGameTestEnv(t, gameSetting(func(s *operation_setting.GameSetting) { s.TowerDefense.Enabled = true }))
	player := env.player(0, gameTestIpA)
	info := player.ok(http.MethodGet, towerDefensePath, nil)
	assert.Equal(t, "skill", info["kind"])
	start := player.ok(http.MethodPost, towerDefensePath+"/start", nil)
	seed := uint32(start["seed"].(float64))
	id := start["session_id"]
	require.EqualValues(t, seed, sessionSeed(t, env, id))
	ageSession(t, env, id, 600)
	// Each cell is a road only on the issued map. It would be legal on
	// the forged map, and two ticks cannot yield a kill on either map.
	road := [3][2]int{{9, 1}, {10, 0}, {8, 2}}[seed%3]
	body := map[string]any{"session_id": id, "ticks": 2, "score": 0, "seed": (seed%3 + 1) % 3, "actions": []any{
		map[string]any{"tick": 0, "op": "build", "x": road[0], "y": road[1], "kind": "sword"},
		map[string]any{"tick": 0, "op": "call_wave"},
	}}
	player.fails(http.MethodPost, towerDefensePath+"/finish", body)
	body["ticks"] = 100
	body["actions"] = []any{map[string]any{"tick": 0, "op": "call_wave"}}
	env.player(0, gameTestIpB).fails(http.MethodPost, towerDefensePath+"/finish", body)
	got := player.ok(http.MethodPost, towerDefensePath+"/finish", body)
	assert.EqualValues(t, seed%3+1, got["detail"].(map[string]any)["map"])
	assert.EqualValues(t, 0, got["progress"].(map[string]any)["seconds_today"])
	assert.EqualValues(t, 0, got["reward"])
}

func TestGameTowerDefenseSettlement(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, gameSetting(func(s *operation_setting.GameSetting) { s.TowerDefense.Enabled = true }))
	player := env.player(0, gameTestIpA)
	data, err := os.ReadFile("../pkg/towerdefense/testdata/golden.json")
	require.NoError(t, err)
	var vectors []struct {
		Seed     uint32
		Actions  []map[string]any
		Ticks    int
		Expected towerdefense.Game
	}
	require.NoError(t, common.Unmarshal(data, &vectors))
	require.NotEmpty(t, vectors)
	v := vectors[0]
	require.True(t, v.Expected.Won)
	session, err := model.CreateGameSession(player.user.Id, gameTowerDefense, v.Seed, "")
	require.NoError(t, err)
	const finish = towerDefensePath + "/finish"
	invalid := i18n.Translate(i18n.DefaultLang, i18n.MsgGameReplayInvalid)
	body := map[string]any{"session_id": session.Id, "actions": v.Actions, "ticks": v.Ticks, "score": v.Expected.Score}
	assert.Equal(t, invalid, player.fails(http.MethodPost, finish, body))
	require.NoError(t, env.db.Model(session).Update("created_at", common.GetTimestamp()-500).Error)
	body["score"] = v.Expected.Score + 1
	assert.Equal(t, invalid, player.fails(http.MethodPost, finish, body))
	assert.Zero(t, player.balance())
	body["score"] = v.Expected.Score
	result := player.ok(http.MethodPost, finish, body)
	assert.EqualValues(t, v.Expected.Score, result["score"])
	assert.EqualValues(t, 1, result["reward"])
	assert.EqualValues(t, v.Ticks/towerdefense.Hz, result["progress"].(map[string]any)["seconds_today"])
	assert.Equal(t, map[string]any{"map": 1.0, "wave": 15.0, "lives": 20.0, "kills": 225.0, "won": true, "over": true}, result["detail"])
	assert.Equal(t, result, player.ok(http.MethodPost, finish, body))

	// At 2x the game clock is faster than wall time. The second run must
	// neither double the credited duration nor pay another daily reward.
	next, err := model.CreateGameSession(player.user.Id, gameTowerDefense, v.Seed, "")
	require.NoError(t, err)
	const fastHz = 2 * towerdefense.Hz
	fastSeconds := int64((v.Ticks + fastHz - 1) / fastHz)
	started := common.GetTimestamp() - fastSeconds
	require.NoError(t, env.db.Model(next).Update("created_at", started).Error)
	body["session_id"] = next.Id
	again := player.ok(http.MethodPost, finish, body)
	assert.EqualValues(t, 0, again["reward"])
	total := int64(again["progress"].(map[string]any)["seconds_today"].(float64))
	credited := total - int64(v.Ticks/towerdefense.Hz)
	assert.GreaterOrEqual(t, credited, fastSeconds)
	assert.LessOrEqual(t, credited, common.GetTimestamp()-started)
	assert.Equal(t, 1.0, player.balance())
}

func TestTowerDefenseRejectsMalformedReplays(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, gameSetting(func(s *operation_setting.GameSetting) { s.TowerDefense.Enabled = true }))
	player := env.player(0, gameTestIpA)
	session, err := model.CreateGameSession(player.user.Id, gameTowerDefense, 0, "")
	require.NoError(t, err)
	require.NoError(t, env.db.Model(session).Update("created_at", common.GetTimestamp()-300).Error)
	invalid := i18n.Translate(i18n.DefaultLang, i18n.MsgGameReplayInvalid)
	call := map[string]any{"tick": 0, "op": "call_wave"}
	build := map[string]any{"tick": 0, "op": "build", "kind": "cannon", "x": 0, "y": 0}
	for _, actions := range []any{
		nil, []any{}, []any{nil, call}, []any{map[string]any{"op": "call_wave"}},
		[]any{map[string]any{"tick": 0, "op": "call_wave", "x": nil}},
		[]any{build, map[string]any{"tick": 0, "op": "sell", "x": 0, "y": 0, "kind": nil}, call},
		[]any{map[string]any{"tick": 0, "op": "build", "kind": "cannon", "x": nil, "y": 0}, call},
		[]any{map[string]any{"tick": 0, "op": "build", "kind": "cannon", "x": -1, "y": 0}, call},
		[]any{map[string]any{"tick": 0, "op": "build", "kind": "cannon", "x": 0.5, "y": 0}, call},
		[]any{build, map[string]any{"tick": 0, "op": "upgrade", "x": 0, "y": 0}, call},
		[]any{call, map[string]any{"tick": 1, "op": "build", "kind": "sword", "x": 1, "y": 0}, build},
		make([]any, towerdefense.MaxActions+1),
	} {
		assert.Equal(t, invalid, player.fails(http.MethodPost, towerDefensePath+"/finish", map[string]any{
			"session_id": session.Id, "actions": actions, "ticks": 2, "score": 0,
		}))
	}
	body := map[string]any{"session_id": session.Id, "actions": []any{build, call}, "ticks": 2, "score": 0, "padding": strings.Repeat("x", 50000)}
	assert.Equal(t, invalid, player.fails(http.MethodPost, towerDefensePath+"/finish", body))
	delete(body, "padding")
	result := player.ok(http.MethodPost, towerDefensePath+"/finish", body)
	assert.EqualValues(t, 0, result["score"])
}
