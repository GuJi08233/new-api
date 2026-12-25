package controller

import (
	"net/http"
	"strings"
	"testing"
	"testing/synctest"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/pegball"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const pegballFinish = "/api/game/pegball/finish"

func TestPegballDisabledByDefault(t *testing.T) {
	env := newGameTestEnv(t, gameSetting(nil))
	player := env.player(0, gameTestIpA)
	player.fails(http.MethodPost, "/api/game/pegball/start", nil)
	player.fails(http.MethodPost, pegballFinish, nil)
}

func TestGamePegballServerReplayAndIdempotentReward(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, gameSetting(func(s *operation_setting.GameSetting) {
		s.Pegball = operation_setting.SkillRule{Enabled: true, DailyRewards: 1, Tiers: []operation_setting.RewardTier{{Score: 1, Coins: 1}}}
	}))
	player := env.player(0, gameTestIpA)
	info := player.ok(http.MethodGet, "/api/game/pegball", nil)
	assert.Equal(t, true, info["enabled"])
	start := player.ok(http.MethodPost, "/api/game/pegball/start", nil)
	id := int(start["session_id"].(float64))
	session, err := model.GetUserGameSession(player.user.Id, gamePegball, id)
	require.NoError(t, err)
	assert.EqualValues(t, session.Seed, start["seed"])
	require.NoError(t, env.db.Model(session).Update("created_at", common.GetTimestamp()-60).Error)
	angles := []int{-75, 75, 0}
	local, err := pegball.Replay(uint32(session.Seed), angles)
	require.NoError(t, err)
	payload := map[string]any{"session_id": id, "angles": angles, "seed": 99, "score": local.Score, "balls": 99, "cleared": 3}
	env.player(0, gameTestIpB).fails(http.MethodPost, pegballFinish, payload)
	invalid := i18n.Translate(i18n.DefaultLang, i18n.MsgGameReplayInvalid)
	for _, score := range []any{local.Score + 1, 0, -1, nil, "999999", 1.5} {
		payload["score"] = score
		assert.Equal(t, invalid, player.fails(http.MethodPost, pegballFinish, payload))
	}
	assert.Equal(t, 0.0, player.balance())
	payload["score"] = local.Score
	result := player.ok(http.MethodPost, pegballFinish, payload)
	assert.EqualValues(t, local.Score, result["score"])
	assert.Equal(t, map[string]any{
		"shots": 3.0, "balls": float64(local.Balls), "caught": float64(local.Caught),
		"cleared": float64(local.Cleared), "oranges": float64(local.Oranges), "over": local.Over,
	}, result["detail"])
	assert.Equal(t, 1.0, result["reward"])
	again := player.ok(http.MethodPost, pegballFinish, map[string]any{"session_id": id, "angles": []int{0}})
	assert.Equal(t, result, again)
	assert.Equal(t, 1.0, player.balance())
}

func TestPegballRejectsInvalidAnglesAndExtraShots(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, gameSetting(func(s *operation_setting.GameSetting) { s.Pegball.Enabled = true }))
	player := env.player(0, gameTestIpA)
	session, err := model.CreateGameSession(player.user.Id, gamePegball, 0, "")
	require.NoError(t, err)
	require.NoError(t, env.db.Model(session).Update("created_at", common.GetTimestamp()-300).Error)
	invalid := i18n.Translate(i18n.DefaultLang, i18n.MsgGameReplayInvalid)
	for _, angles := range []any{nil, []int{}, []any{nil}, []string{"0"}, []int{-76}, []int{76}, []float64{0.5}, make([]int, pegball.MaxShots+1), make([]int, 16)} {
		assert.Equal(t, invalid, player.fails(http.MethodPost, pegballFinish, map[string]any{"session_id": session.Id, "angles": angles}))
	}
	assert.Equal(t, invalid, player.fails(http.MethodPost, pegballFinish, map[string]any{"session_id": session.Id, "angles": []int{0}, "pad": strings.Repeat("x", 4096)}))
	result := player.ok(http.MethodPost, pegballFinish, map[string]any{"session_id": session.Id, "angles": make([]int, 15)})
	assert.EqualValues(t, 4480, result["score"])
	assert.Equal(t, true, result["detail"].(map[string]any)["over"])
	assert.EqualValues(t, 0, result["detail"].(map[string]any)["balls"])
	assert.EqualValues(t, 48, result["progress"].(map[string]any)["seconds_today"])
}

func TestPegballRejectsRushedClear(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, gameSetting(func(s *operation_setting.GameSetting) { s.Pegball.Enabled = true }))
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		session, err := model.CreateGameSession(player.user.Id, gamePegball, 42, "")
		require.NoError(t, err)
		invalid := i18n.Translate(i18n.DefaultLang, i18n.MsgGameReplayInvalid)
		// Four capped flights take exactly 32 seconds. The same request
		// must fail one second early and succeed at the boundary.
		payload := map[string]any{"session_id": session.Id, "angles": []int{-34, 18, 53, 55}}
		assert.Equal(t, invalid, player.fails(http.MethodPost, pegballFinish, payload))
		now := common.GetTimestamp()
		require.NoError(t, env.db.Model(session).Update("created_at", now-31).Error)
		assert.Equal(t, invalid, player.fails(http.MethodPost, pegballFinish, payload))
		require.NoError(t, env.db.Model(session).Update("created_at", now-32).Error)
		extra := map[string]any{"session_id": session.Id, "angles": []int{-34, 18, 53, 55, 0}}
		assert.Equal(t, invalid, player.fails(http.MethodPost, pegballFinish, extra))
		result := player.ok(http.MethodPost, pegballFinish, payload)
		assert.EqualValues(t, 113290, result["score"])
		assert.EqualValues(t, 3, result["detail"].(map[string]any)["cleared"])
		assert.EqualValues(t, 32, result["progress"].(map[string]any)["seconds_today"])
		assert.Equal(t, 0.0, result["reward"])
		assert.Equal(t, model.GameRewardLimitedByTime, result["limited_by"])
	})
}

// A high score can be banked while time accrues across later rounds. Even
// another complete victory cannot pay a second coin on the same day.
func TestPegballDefaultDailyRewardAcrossSessions(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, gameSetting(func(s *operation_setting.GameSetting) { s.Pegball.Enabled = true }))
	player := env.player(0, gameTestIpA)
	win := []int{-34, 18, 53, 55}
	loss := make([]int, 15)
	for _, tc := range []struct {
		seed    uint32
		angles  []int
		seconds int
		reward  float64
	}{
		{42, win, 40, 0},
		{0, loss, 88, 0},
		{0, loss, 136, 0},
		{0, loss, 184, 1},
		{42, win, 224, 0},
	} {
		session, err := model.CreateGameSession(player.user.Id, gamePegball, tc.seed, "")
		require.NoError(t, err)
		require.NoError(t, env.db.Model(session).Update("created_at", common.GetTimestamp()-60).Error)
		result := player.ok(http.MethodPost, pegballFinish, map[string]any{"session_id": session.Id, "angles": tc.angles})
		assert.EqualValues(t, tc.seconds, result["progress"].(map[string]any)["seconds_today"])
		assert.Equal(t, tc.reward, result["reward"])
	}
	assert.Equal(t, 1.0, player.balance())
}
