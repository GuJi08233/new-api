package controller

import (
	"maps"
	"net/http"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/survivor"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const survivorFinish = "/api/game/survivor/finish"

func TestSurvivorRoutesAndOwnership(t *testing.T) {
	require.NoError(t, i18n.Init())
	setting := gameSetting(nil)
	env := newGameTestEnv(t, setting)
	player := env.player(0, gameTestIpA)
	player.fails(http.MethodPost, "/api/game/survivor/start", nil)
	player.fails(http.MethodPost, survivorFinish, nil)
	setting.Survivor.Enabled = true
	info := player.ok(http.MethodGet, "/api/game/survivor", nil)
	assert.Equal(t, true, info["enabled"])
	assert.EqualValues(t, 180, info["rule"].(map[string]any)["min_seconds_per_coin"])
	start := player.ok(http.MethodPost, "/api/game/survivor/start", nil)
	id := int(start["session_id"].(float64))
	session, err := model.GetUserGameSession(player.user.Id, gameSurvivor, id)
	require.NoError(t, err)
	assert.EqualValues(t, session.Seed, start["seed"])

	// Only four enemies can have spawned. No seed can require a choice yet.
	require.NoError(t, env.db.Model(session).Update("created_at", session.CreatedAt-10).Error)
	local, err := survivor.Replay(uint32(session.Seed), []survivor.Move{{Dir: 2, Ticks: 100}}, nil, 100)
	require.NoError(t, err)
	payload := map[string]any{
		"session_id": id, "ticks": 100, "score": local.Score,
		"moves": [][]int{{2, 100}}, "picks": []int{},
	}
	env.player(0, gameTestIpB).fails(http.MethodPost, survivorFinish, payload)
	result := player.ok(http.MethodPost, survivorFinish, payload)
	assert.EqualValues(t, local.Score, result["score"])
	assert.Equal(t, false, result["detail"].(map[string]any)["over"])
}

func TestGameSurvivorDailyRewardAndIdempotentSettlement(t *testing.T) {
	env := newGameTestEnv(t, gameSetting(func(s *operation_setting.GameSetting) {
		s.Survivor.Enabled = true
	}))
	player := env.player(0, gameTestIpA)
	// Golden seed 17 acquires all four weapons and four passives.
	var moves [][]int
	for range 3 {
		for _, dir := range []int{3, 6, 1, 4, 7, 2, 5, 8} {
			moves = append(moves, []int{dir, 100})
		}
	}
	for i, want := range []struct {
		coins   int
		limited string
	}{
		{0, model.GameRewardLimitedByTime},
		{1, ""},
		{0, model.GameRewardLimitedByDaily},
	} {
		session, err := model.CreateGameSession(player.user.Id, gameSurvivor, 17, "")
		require.NoError(t, err)
		require.NoError(t, env.db.Model(session).Update("created_at", session.CreatedAt-600).Error)
		payload := map[string]any{
			"session_id": session.Id, "ticks": 2400, "score": 3420,
			"moves": moves, "picks": []int{2, 2, 1, 1, 0, 2, 1},
			"seed": 999, "reward": 999,
		}
		result := player.ok(http.MethodPost, survivorFinish, payload)
		assert.EqualValues(t, 3420, result["score"])
		assert.Equal(t, true, result["detail"].(map[string]any)["won"])
		assert.EqualValues(t, (i+1)*120, result["progress"].(map[string]any)["seconds_today"])
		assert.EqualValues(t, want.coins, result["reward"])
		assert.Equal(t, want.limited, result["limited_by"])
		assert.Equal(t, result, player.ok(http.MethodPost, survivorFinish, payload))
	}
	assert.Equal(t, 1.0, player.balance())
}

func TestSurvivorRejectsTamperingAndImpossibleReplaySpeed(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, gameSetting(func(s *operation_setting.GameSetting) {
		s.Survivor.Enabled = true
	}))
	player := env.player(0, gameTestIpA)
	session, err := model.CreateGameSession(player.user.Id, gameSurvivor, 42, "")
	require.NoError(t, err)
	invalid := i18n.Translate(i18n.DefaultLang, i18n.MsgGameReplayInvalid)
	base := map[string]any{
		"session_id": session.Id, "ticks": 900, "score": 392,
		"moves": [][]int{{2, 300}, {8, 300}, {4, 300}}, "picks": []int{0},
	}
	// 900 ticks need 45 seconds, even if a replay would pass a 2x speed check.
	require.NoError(t, env.db.Model(session).Update("created_at", common.GetTimestamp()-30).Error)
	assert.Equal(t, invalid, player.fails(http.MethodPost, survivorFinish, base))
	require.NoError(t, env.db.Model(session).Update("created_at", common.GetTimestamp()-600).Error)
	for _, bad := range []map[string]any{
		{"score": 391}, {"score": nil},
		{"moves": [][]int{{9, 900}}},
		{"moves": [][]int{{2, 300, 0}, {8, 300}, {4, 300}}},
		{"moves": [][]int{{2, 300}, {8, 300}, {4, 299}}},
		{"moves": [][]any{{nil, 1}}, "ticks": 1, "picks": []int{}, "score": 0},
		{"picks": []any{nil}}, {"picks": []int{}}, {"picks": []int{-1}},
		{"picks": []int{3}}, {"picks": []int{0, 1}},
		{"ticks": 0}, {"ticks": 2401, "moves": [][]int{{0, 2401}}},
	} {
		body := maps.Clone(base)
		maps.Copy(body, bad)
		assert.Equal(t, invalid, player.fails(http.MethodPost, survivorFinish, body), bad)
	}
	delete(base, "score")
	assert.Equal(t, invalid, player.fails(http.MethodPost, survivorFinish, base))
	base["score"] = 392
	result := player.ok(http.MethodPost, survivorFinish, base)
	assert.EqualValues(t, 45, result["progress"].(map[string]any)["seconds_today"])
}

// The worst-case RLE payload still fits the bounded finish request.
func TestSurvivorEveryTickChangesDirection(t *testing.T) {
	env := newGameTestEnv(t, gameSetting(func(s *operation_setting.GameSetting) {
		s.Survivor.Enabled = true
	}))
	player := env.player(0, gameTestIpA)
	session, err := model.CreateGameSession(player.user.Id, gameSurvivor, 1, "")
	require.NoError(t, err)
	require.NoError(t, env.db.Model(session).Update("created_at", session.CreatedAt-120).Error)
	moves := make([][2]int, survivor.MaxTicks)
	for i := range moves {
		moves[i] = [2]int{3 + 4*(i%2), 1}
	}
	result := player.ok(http.MethodPost, survivorFinish, map[string]any{
		"session_id": session.Id, "ticks": survivor.MaxTicks, "score": 3094,
		"moves": moves, "picks": []int{0},
	})
	assert.Equal(t, true, result["detail"].(map[string]any)["won"])
	assert.EqualValues(t, 120, result["progress"].(map[string]any)["seconds_today"])
}
