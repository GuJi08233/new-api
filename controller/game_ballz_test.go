package controller

import (
	"net/http"
	"strings"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/ballz"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestBallzRoutesAndReplaySettlement(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, gameSetting(func(s *operation_setting.GameSetting) {
		s.Ballz = operation_setting.SkillRule{Enabled: true, DailyRewards: 1, Tiers: []operation_setting.RewardTier{{Score: 1, Coins: 1}}}
	}))
	player := env.player(0, gameTestIpA)
	info := player.ok(http.MethodGet, "/api/game/ballz", nil)
	assert.Equal(t, true, info["enabled"])
	start := player.ok(http.MethodPost, "/api/game/ballz/start", nil)
	id := int(start["session_id"].(float64))
	session, err := model.GetUserGameSession(player.user.Id, gameBallz, id)
	require.NoError(t, err)
	assert.EqualValues(t, session.Seed, start["seed"])
	angles := []int{-78, 0, 78}
	local, err := ballz.Replay(uint32(session.Seed), angles)
	require.NoError(t, err)
	payload := map[string]any{"session_id": id, "angles": angles, "seed": 99, "score": 99999, "balls": 999}
	env.player(0, gameTestIpB).fails(http.MethodPost, "/api/game/ballz/finish", payload)
	result := player.ok(http.MethodPost, "/api/game/ballz/finish", payload)
	assert.EqualValues(t, local.Score, result["score"])
	assert.Equal(t, map[string]any{"turns": 3.0, "balls": float64(local.Balls), "broken": float64(local.Broken), "over": false}, result["detail"])
	assert.Equal(t, 1.0, result["reward"])
	again := player.ok(http.MethodPost, "/api/game/ballz/finish", map[string]any{"session_id": id, "angles": []int{0}})
	assert.Equal(t, result, again)
	assert.Equal(t, 1.0, player.balance())
}

func TestGameBallzRejectsInvalidInputsAndLimitsIdleCredit(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, gameSetting(func(s *operation_setting.GameSetting) {
		s.Ballz.Enabled = true
		s.Ballz.Tiers = []operation_setting.RewardTier{{Score: 1, Coins: 1}}
	}))
	player := env.player(0, gameTestIpA)
	session, err := model.CreateGameSession(player.user.Id, gameBallz, 1, "")
	require.NoError(t, err)
	const finish = "/api/game/ballz/finish"
	invalid := i18n.Translate(i18n.DefaultLang, i18n.MsgGameReplayInvalid)
	for _, angles := range []any{nil, []int{}, []any{nil}, []string{"0"}, []int{-79}, []int{79}, []float64{0.5}, make([]int, ballz.MaxTurns+1)} {
		assert.Equal(t, invalid, player.fails(http.MethodPost, finish, map[string]any{"session_id": session.Id, "angles": angles}))
	}
	assert.Equal(t, invalid, player.fails(http.MethodPost, finish, map[string]any{"session_id": session.Id, "angles": []int{0}, "pad": strings.Repeat("x", 4096)}))
	// Valid for this seed, but impossible at four launches per second.
	rushed := []int{-78, 78, 0, -13, 22, 48, -28, 60, -45, 54, 40, -23, -78, 78, 0, -13, 22, 48, -28, 60}
	_, err = ballz.Replay(1, rushed)
	require.NoError(t, err)
	require.NoError(t, env.db.Model(session).Update("created_at", common.GetTimestamp()).Error)
	assert.Equal(t, invalid, player.fails(http.MethodPost, finish, map[string]any{"session_id": session.Id, "angles": rushed}))
	require.NoError(t, env.db.Model(session).Update("created_at", common.GetTimestamp()-300).Error)
	assert.Equal(t, invalid, player.fails(http.MethodPost, finish, map[string]any{"session_id": session.Id, "angles": make([]int, 9)}))
	result := player.ok(http.MethodPost, finish, map[string]any{"session_id": session.Id, "angles": make([]int, 8)})
	assert.EqualValues(t, 16, result["score"])
	assert.Equal(t, true, result["detail"].(map[string]any)["over"])
	assert.EqualValues(t, 25, result["progress"].(map[string]any)["seconds_today"])
	assert.Equal(t, 0.0, result["reward"])
	assert.Equal(t, model.GameRewardLimitedByTime, result["limited_by"])
}

func TestBallzDisabledByDefault(t *testing.T) {
	env := newGameTestEnv(t, gameSetting(nil))
	player := env.player(0, gameTestIpA)
	player.fails(http.MethodPost, "/api/game/ballz/start", nil)
	player.fails(http.MethodPost, "/api/game/ballz/finish", nil)
}
