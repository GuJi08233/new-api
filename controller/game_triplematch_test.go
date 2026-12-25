package controller

import (
	"net/http"
	"os"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/triplematch"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const tripleMatchPath = "/api/game/triplematch"

func TestTripleMatchStartAndSettings(t *testing.T) {
	env := newGameTestEnv(t, gameSetting(func(s *operation_setting.GameSetting) { s.TripleMatch.Enabled = true }))
	player := env.player(0, gameTestIpA)
	info := player.ok(http.MethodGet, tripleMatchPath, nil)
	assert.Equal(t, "skill", info["kind"])
	assert.Equal(t, 3, operation_setting.GameMaxTierScores()["triplematch"])
	for _, difficulty := range []int{0, 4} {
		player.fails(http.MethodPost, tripleMatchPath+"/start", map[string]int{"difficulty": difficulty})
	}
	start := player.ok(http.MethodPost, tripleMatchPath+"/start", map[string]int{"difficulty": 3})
	id := int(start["session_id"].(float64))
	session, err := model.GetUserGameSession(player.user.Id, gameTripleMatch, id)
	require.NoError(t, err)
	assert.JSONEq(t, `{"difficulty":3}`, session.State)
	game, err := triplematch.New(3, uint32(session.Seed))
	require.NoError(t, err)
	assert.EqualValues(t, game.ShuffleSeed, start["shuffle_seed"])
	assert.NotContains(t, start, "seed")
	assert.NotContains(t, start, "solution")
	tiles, err := common.Marshal(start["tiles"])
	require.NoError(t, err)
	var received []triplematch.Tile
	require.NoError(t, common.Unmarshal(tiles, &received))
	assert.Equal(t, game.Tiles, received)
	operation_setting.SetGameSettingForTest(gameSetting(nil))
	player.fails(http.MethodPost, tripleMatchPath+"/start", map[string]int{"difficulty": 1})
}

func TestTripleMatchReplaySettlement(t *testing.T) {
	env := newGameTestEnv(t, gameSetting(func(s *operation_setting.GameSetting) {
		s.TripleMatch = operation_setting.SkillRule{
			Enabled: true, DailyRewards: 2, Tiers: []operation_setting.RewardTier{{Score: 1, Coins: 1}, {Score: 3, Coins: 3}},
		}
	}))
	player := env.player(0, gameTestIpA)
	data, err := os.ReadFile("../pkg/triplematch/testdata/round.json")
	require.NoError(t, err)
	var round struct {
		Seed        uint32             `json:"seed"`
		Difficulty  int                `json:"difficulty"`
		Tiles       []triplematch.Tile `json:"tiles"`
		ShuffleSeed uint32             `json:"shuffle_seed"`
		Solution    []int              `json:"solution"`
		Shuffled    []int              `json:"shuffled"`
	}
	require.NoError(t, common.Unmarshal(data, &round))
	g, err := triplematch.New(round.Difficulty, round.Seed)
	require.NoError(t, err)
	require.Equal(t, round.Tiles, g.Tiles, "the browser fixture must match the server deal")
	require.Equal(t, round.ShuffleSeed, g.ShuffleSeed)
	for _, id := range []int{4, 8, 35, 9} {
		require.NoError(t, g.Apply(triplematch.Action{Type: "pick", TileID: id}))
	}
	require.NoError(t, g.Apply(triplematch.Action{Type: "stash"}))
	require.NoError(t, g.Apply(triplematch.Action{Type: "shuffle"}))
	require.Len(t, round.Shuffled, len(g.Tiles))
	for i, tile := range g.Tiles {
		assert.Equal(t, round.Shuffled[i], tile.Kind)
	}

	session, err := model.CreateGameSession(player.user.Id, gameTripleMatch, round.Seed, `{"difficulty":1}`)
	require.NoError(t, err)
	actions := make([]triplematch.Action, len(round.Solution))
	for i, id := range round.Solution {
		actions[i] = triplematch.Action{Type: "pick", TileID: id}
	}
	body := map[string]any{"session_id": session.Id, "actions": actions, "score": 12345, "difficulty": 3, "seed": 0}
	const finish = tripleMatchPath + "/finish"
	require.NoError(t, env.db.Model(session).Update("created_at", common.GetTimestamp()+2).Error)
	player.fails(http.MethodPost, finish, body)
	require.NoError(t, env.db.Model(session).Update("created_at", common.GetTimestamp()-600).Error)
	other := env.player(0, gameTestIpB)
	other.fails(http.MethodPost, finish, body)
	for _, invalid := range [][]triplematch.Action{
		actions[:1], {{Type: "pick", TileID: 1}}, {{Type: "shuffle"}, {Type: "shuffle"}},
		append(actions, triplematch.Action{Type: "undo"}),
	} {
		player.fails(http.MethodPost, finish, map[string]any{"session_id": session.Id, "actions": invalid})
	}
	assert.Zero(t, player.balance())
	result := player.ok(http.MethodPost, finish, body)
	assert.EqualValues(t, 1, result["score"])
	assert.EqualValues(t, 1, result["reward"])
	assert.EqualValues(t, 210, result["progress"].(map[string]any)["seconds_today"])
	detail := result["detail"].(map[string]any)
	assert.Equal(t, true, detail["won"])
	assert.EqualValues(t, 10500, detail["points"])
	assert.EqualValues(t, 14, detail["matches"])
	assert.Equal(t, result, player.ok(http.MethodPost, finish, body))
	assert.Equal(t, 1.0, player.balance())
}

// Same wire log as the browser. The final score includes broken and rebuilt combos.
func TestTripleMatchToolReplay(t *testing.T) {
	env := newGameTestEnv(t, gameSetting(func(s *operation_setting.GameSetting) { s.TripleMatch.Enabled = true }))
	player := env.player(0, gameTestIpA)
	data, err := os.ReadFile("../pkg/triplematch/testdata/round.json")
	require.NoError(t, err)
	var round struct {
		Seed    uint32           `json:"seed"`
		Actions []map[string]any `json:"tool_actions"`
	}
	require.NoError(t, common.Unmarshal(data, &round))
	session, err := model.CreateGameSession(player.user.Id, gameTripleMatch, round.Seed, `{"difficulty":1}`)
	require.NoError(t, err)
	require.NoError(t, env.db.Model(session).Update("created_at", common.GetTimestamp()-600).Error)
	body := map[string]any{"session_id": session.Id, "actions": round.Actions}
	const finish = tripleMatchPath + "/finish"
	// The rest of the log is a legal win, so a malformed tool must itself prevent settlement.
	for _, action := range round.Actions {
		if action["type"] == "pick" {
			continue
		}
		action["tile_id"] = 0
		player.fails(http.MethodPost, finish, body)
		delete(action, "tile_id")
	}
	result := player.ok(http.MethodPost, finish, body)
	assert.EqualValues(t, 1, result["score"])
	assert.EqualValues(t, 230, result["progress"].(map[string]any)["seconds_today"])
	detail := result["detail"].(map[string]any)
	assert.Equal(t, true, detail["won"])
	assert.EqualValues(t, 49, detail["moves"])
	assert.EqualValues(t, 14, detail["matches"])
	assert.EqualValues(t, 3000, detail["points"])
	assert.EqualValues(t, 4, detail["combo"])
}

func TestGameTripleMatchFullTrayLoss(t *testing.T) {
	env := newGameTestEnv(t, gameSetting(func(s *operation_setting.GameSetting) { s.TripleMatch.Enabled = true }))
	player := env.player(0, gameTestIpA)
	session, err := model.CreateGameSession(player.user.Id, gameTripleMatch, 42, `{"difficulty":3}`)
	require.NoError(t, err)
	actions := []triplematch.Action{}
	for id := 101; id <= 107; id++ {
		actions = append(actions, triplematch.Action{Type: "pick", TileID: id})
	}
	result := player.ok(http.MethodPost, tripleMatchPath+"/finish", map[string]any{
		"session_id": session.Id, "actions": actions, "won": true, "score": 3,
	})
	assert.EqualValues(t, 0, result["score"])
	assert.EqualValues(t, 0, result["reward"])
	assert.Equal(t, false, result["detail"].(map[string]any)["won"])
}
