package controller

import (
	"net/http"
	"strings"
	"testing"

	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/suika"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const suikaFinishPath = "/api/game/suika/finish"

func TestSuikaStartSeedAndOwnership(t *testing.T) {
	setting := gameSetting(nil)
	env := newGameTestEnv(t, setting)
	player := env.player(0, gameTestIpA)
	player.fails(http.MethodPost, "/api/game/suika/start", nil)
	setting.Suika.Enabled = true
	info := player.ok(http.MethodGet, "/api/game/suika", nil)
	assert.EqualValues(t, 1, info["rule"].(map[string]any)["daily_rewards"])
	start := player.ok(http.MethodPost, "/api/game/suika/start", nil)
	id := int(start["session_id"].(float64))
	session, err := model.GetUserGameSession(player.user.Id, gameSuika, id)
	require.NoError(t, err)
	require.NoError(t, env.db.Model(session).Update("created_at", session.CreatedAt-60).Error)
	drops := []int{0, 360, 1, 359, 52, 301, 74}
	game, err := suika.Replay(uint32(start["seed"].(float64)), drops)
	require.NoError(t, err)
	body := map[string]any{"session_id": id, "drops": drops, "seed": 0, "score": 999999}
	env.player(0, gameTestIpB).fails(http.MethodPost, suikaFinishPath, body)
	result := player.ok(http.MethodPost, suikaFinishPath, body)
	assert.EqualValues(t, game.Score, result["score"])
	assert.EqualValues(t, game.MaxTier, result["detail"].(map[string]any)["max_tier"])
	assert.EqualValues(t, 0, result["reward"])
}

func TestSuikaReplayAndDailyRewards(t *testing.T) {
	env := newGameTestEnv(t, gameSetting(func(s *operation_setting.GameSetting) {
		s.Suika = operation_setting.SkillRule{
			Enabled: true, DailyRewards: 1, MinSecondsPerCoin: 30,
			Tiers: []operation_setting.RewardTier{{Score: 50, Coins: 0.25}, {Score: 136, Coins: 1}, {Score: 137, Coins: 2}},
		}
	}))
	player := env.player(0, gameTestIpA)
	tower := []int{180, 180, 180, 180, 180, 180, 180, 180, 180, 180, 180, 180, 180, 180, 180, 180}
	session, err := model.CreateGameSession(player.user.Id, gameSuika, 0xffffffff, "")
	require.NoError(t, err)
	// 伪造的种子、分数、结局和奖励不能覆盖服务器保存的种子与重放结果。
	body := map[string]any{
		"session_id": session.Id, "drops": tower, "seed": 0,
		"score": 999999, "over": false, "reward": 99,
	}
	player.fails(http.MethodPost, suikaFinishPath, body) // 16 次至少 12.8 秒
	require.NoError(t, env.db.Model(session).Update("created_at", session.CreatedAt-600).Error)
	for _, bad := range []any{nil, []int{}, []any{nil}, []float64{1.5}, []int{-1}, []int{361}, make([]int, 2001), append(tower, 90)} {
		player.fails(http.MethodPost, suikaFinishPath, map[string]any{"session_id": session.Id, "drops": bad})
	}
	player.fails(http.MethodPost, suikaFinishPath, map[string]any{"session_id": session.Id, "drops": tower, "extra": strings.Repeat("x", 12<<10)})
	result := player.ok(http.MethodPost, suikaFinishPath, body)
	assert.EqualValues(t, 136, result["score"])
	assert.EqualValues(t, 136, result["best_score"])
	assert.Equal(t, map[string]any{"drops": 16.0, "max_tier": 5.0, "over": true}, result["detail"])
	assert.EqualValues(t, 48, result["progress"].(map[string]any)["seconds_today"])
	assert.EqualValues(t, 1, result["reward"])
	again := player.ok(http.MethodPost, suikaFinishPath, map[string]any{"session_id": session.Id, "drops": []int{99}})
	assert.Equal(t, result, again)

	next, err := model.CreateGameSession(player.user.Id, gameSuika, 0xffffffff, "")
	require.NoError(t, err)
	require.NoError(t, env.db.Model(next).Update("created_at", next.CreatedAt-60).Error)
	limited := player.ok(http.MethodPost, suikaFinishPath, map[string]any{"session_id": next.Id, "drops": tower})
	assert.Equal(t, model.GameRewardLimitedByDaily, limited["limited_by"])
	assert.EqualValues(t, 0, limited["reward"])
	assert.Equal(t, 1.0, player.balance())
}

func TestSuikaIdleTimeCannotUnlockReward(t *testing.T) {
	env := newGameTestEnv(t, gameSetting(func(s *operation_setting.GameSetting) {
		s.Suika = operation_setting.SkillRule{
			Enabled: true, DailyRewards: 1, MinSecondsPerCoin: 120,
			Tiers: []operation_setting.RewardTier{{Score: 10, Coins: 1}},
		}
	}))
	player := env.player(0, gameTestIpA)
	session, err := model.CreateGameSession(player.user.Id, gameSuika, 0, "")
	require.NoError(t, err)
	require.NoError(t, env.db.Model(session).Update("created_at", session.CreatedAt-600).Error)
	result := player.ok(http.MethodPost, suikaFinishPath, map[string]any{
		"session_id": session.Id,
		"drops":      []int{0, 360, 1, 359, 52, 301, 74, 88, 0, 360, 5, 121, 120, 175, 250},
	})
	assert.EqualValues(t, 20, result["score"])
	assert.EqualValues(t, 0, result["reward"])
	assert.Equal(t, model.GameRewardLimitedByTime, result["limited_by"])
	progress := result["progress"].(map[string]any)
	assert.EqualValues(t, 45, progress["seconds_today"])
	assert.EqualValues(t, 1, progress["pending_reward"])
}
