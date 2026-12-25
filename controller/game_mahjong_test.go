package controller

import (
	"net/http"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/mahjong"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const mahjongPath = "/api/game/mahjong"

func TestMahjongStartAndSettings(t *testing.T) {
	env := newGameTestEnv(t, gameSetting(func(s *operation_setting.GameSetting) { s.Mahjong.Enabled = true }))
	player := env.player(0, gameTestIpA)
	info := player.ok(http.MethodGet, mahjongPath, nil)
	assert.Equal(t, "skill", info["kind"])
	assert.Equal(t, 3, operation_setting.GameMaxTierScores()["mahjong"])
	for _, difficulty := range []int{0, 4} {
		player.fails(http.MethodPost, mahjongPath+"/start", map[string]int{"difficulty": difficulty})
	}
	start := player.ok(http.MethodPost, mahjongPath+"/start", map[string]int{"difficulty": 2})
	assert.NotContains(t, start, "seed")
	assert.NotContains(t, start, "witness")
	assert.NotContains(t, start, "solution")
	assert.EqualValues(t, mahjong.MaxActionsPerSecond, start["max_actions_per_second"])
	assert.EqualValues(t, mahjong.MaxShuffles, start["max_shuffles"])
	session, err := model.GetUserGameSession(player.user.Id, gameMahjong, int(start["session_id"].(float64)))
	require.NoError(t, err)
	assert.JSONEq(t, `{"difficulty":2}`, session.State)
	game, err := mahjong.New(2, uint32(session.Seed))
	require.NoError(t, err)
	assert.EqualValues(t, game.ShuffleSeed(), start["shuffle_seed"])
	data, err := common.Marshal(start["tiles"])
	require.NoError(t, err)
	var tiles []mahjong.Tile
	require.NoError(t, common.Unmarshal(data, &tiles))
	assert.Equal(t, game.Tiles, tiles)
}

func TestMahjongReplaySettlementAndIdempotency(t *testing.T) {
	env := newGameTestEnv(t, gameSetting(func(s *operation_setting.GameSetting) {
		s.Mahjong = operation_setting.SkillRule{Enabled: true, DailyRewards: 1, MinSecondsPerCoin: 120, Tiers: []operation_setting.RewardTier{{Score: 1, Coins: 1}, {Score: 3, Coins: 1}}}
	}))
	player := env.player(0, gameTestIpA)
	const seed = uint32(42)
	game, err := mahjong.New(1, seed)
	require.NoError(t, err)
	actions := mahjong.Solution(game)
	session, err := model.CreateGameSession(player.user.Id, gameMahjong, seed, `{"difficulty":1}`)
	require.NoError(t, err)
	require.NoError(t, env.db.Model(session).Update("created_at", common.GetTimestamp()-600).Error)
	body := map[string]any{"session_id": session.Id, "actions": actions, "score": 9999, "difficulty": 3}
	result := player.ok(http.MethodPost, mahjongPath+"/finish", body)
	assert.EqualValues(t, 1, result["score"])
	assert.EqualValues(t, 1, result["reward"])
	detail := result["detail"].(map[string]any)
	assert.Equal(t, true, detail["won"])
	assert.EqualValues(t, 24, detail["matches"])
	assert.EqualValues(t, 30000, detail["points"])
	assert.EqualValues(t, 1, detail["difficulty"])
	assert.Equal(t, result, player.ok(http.MethodPost, mahjongPath+"/finish", body))
	assert.Equal(t, 1.0, player.balance())
}

func TestMahjongRejectsIllegalReplay(t *testing.T) {
	env := newGameTestEnv(t, gameSetting(func(s *operation_setting.GameSetting) { s.Mahjong.Enabled = true }))
	player := env.player(0, gameTestIpA)
	session, err := model.CreateGameSession(player.user.Id, gameMahjong, 42, `{"difficulty":1}`)
	require.NoError(t, err)
	require.NoError(t, env.db.Model(session).Update("created_at", common.GetTimestamp()-600).Error)
	game, err := mahjong.New(1, 42)
	require.NoError(t, err)
	solution := mahjong.Solution(game)
	blocked := append([]mahjong.Action(nil), solution...)
	for i, pair := range blocked {
		if !game.Free(pair.First) || !game.Free(pair.Second) {
			blocked[0], blocked[i] = pair, blocked[0]
			break
		}
	}
	require.NotEqual(t, solution[0], blocked[0])
	first := solution[0]
	conflict := []any{map[string]any{
		"type": "match", "tiles": []int{first.First, first.Second}, "first": 0, "second": 0,
	}}
	for _, pair := range solution[1:] {
		conflict = append(conflict, pair)
	}
	for _, actions := range []any{
		solution[:1], // unfinished
		blocked,      // matching faces, but not both free
		conflict,     // one valid solution plus conflicting IDs
		[]mahjong.Action{{Type: "match", First: 1, Second: 1}},
		[]map[string]any{{"type": "shuffle", "first": 0}},
		[]mahjong.Action{{Type: "shuffle"}, {Type: "shuffle"}, {Type: "shuffle"}},
		append([]mahjong.Action{first}, solution...),   // reused pair
		append(solution, mahjong.Action{Type: "undo"}), // action after victory
	} {
		player.fails(http.MethodPost, mahjongPath+"/finish", map[string]any{"session_id": session.Id, "actions": actions})
	}
	other := env.player(0, gameTestIpB)
	body := map[string]any{"session_id": session.Id, "actions": solution}
	other.fails(http.MethodPost, mahjongPath+"/finish", body)
	current, err := model.GetUserGameSession(player.user.Id, gameMahjong, session.Id)
	require.NoError(t, err)
	assert.Equal(t, model.GameSessionStatusPlaying, current.Status)
	assert.Zero(t, player.balance())
	result := player.ok(http.MethodPost, mahjongPath+"/finish", body)
	assert.EqualValues(t, 1, result["score"])
}

func TestGameMahjongRejectsFastSolutionAndCapsPlayTime(t *testing.T) {
	env := newGameTestEnv(t, gameSetting(func(s *operation_setting.GameSetting) { s.Mahjong.Enabled = true }))
	player := env.player(0, gameTestIpA)
	game, err := mahjong.New(3, 42)
	require.NoError(t, err)
	session, err := model.CreateGameSession(player.user.Id, gameMahjong, 42, `{"difficulty":3}`)
	require.NoError(t, err)
	body := map[string]any{"session_id": session.Id, "actions": mahjong.Solution(game), "elapsed": 9999}
	player.fails(http.MethodPost, mahjongPath+"/finish", body)
	current, err := model.GetUserGameSession(player.user.Id, gameMahjong, session.Id)
	require.NoError(t, err)
	assert.Equal(t, model.GameSessionStatusPlaying, current.Status)
	assert.Zero(t, player.balance())

	require.NoError(t, env.db.Model(session).Update("created_at", common.GetTimestamp()-600).Error)
	result := player.ok(http.MethodPost, mahjongPath+"/finish", body)
	assert.EqualValues(t, 3, result["score"])
	detail := result["detail"].(map[string]any)
	assert.EqualValues(t, 54, detail["matches"])
	assert.EqualValues(t, 148500, detail["points"])
	assert.EqualValues(t, 270, result["progress"].(map[string]any)["seconds_today"])
}
