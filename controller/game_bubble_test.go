package controller

import (
	"net/http"
	"strings"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/bubble"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const bubbleFinish = "/api/game/bubble/finish"

func TestBubbleStartAndOwnership(t *testing.T) {
	setting := gameSetting(nil)
	env := newGameTestEnv(t, setting)
	player := env.player(0, gameTestIpA)
	player.fails(http.MethodPost, "/api/game/bubble/start", nil)
	player.fails(http.MethodPost, bubbleFinish, nil)
	setting.Bubble.Enabled = true
	info := player.ok(http.MethodGet, "/api/game/bubble", nil)
	assert.Equal(t, true, info["enabled"])
	assert.EqualValues(t, 180, info["rule"].(map[string]any)["min_seconds_per_coin"])
	start := player.ok(http.MethodPost, "/api/game/bubble/start", nil)
	id := int(start["session_id"].(float64))
	session, err := model.GetUserGameSession(player.user.Id, gameBubble, id)
	require.NoError(t, err)
	assert.EqualValues(t, session.Seed, start["seed"])
	shots := []int{-90, 105}
	game, err := bubble.Replay(uint32(session.Seed), shots)
	require.NoError(t, err)
	payload := map[string]any{"session_id": id, "shots": shots, "score": game.Score}
	env.player(0, gameTestIpB).fails(http.MethodPost, bubbleFinish, payload)
	result := player.ok(http.MethodPost, bubbleFinish, payload)
	assert.EqualValues(t, game.Score, result["score"])
}

func TestGameBubbleReplayAndDailyReward(t *testing.T) {
	env := newGameTestEnv(t, gameSetting(func(s *operation_setting.GameSetting) {
		s.Bubble.Enabled = true
		s.Bubble.MinSecondsPerCoin = 15
	}))
	player := env.player(0, gameTestIpA)
	session, err := model.CreateGameSession(player.user.Id, gameBubble, 39, "")
	require.NoError(t, err)
	require.NoError(t, env.db.Model(session).Update("created_at", session.CreatedAt-180).Error)
	payload := map[string]any{"session_id": session.Id, "shots": []int{90, -101, 102, -105, 86, 75}, "score": 1650, "reward": 999, "seed": 1}
	result := player.ok(http.MethodPost, bubbleFinish, payload)
	assert.EqualValues(t, 1650, result["score"])
	assert.Equal(t, map[string]any{"round": 2.0, "shots": 6.0, "popped": 24.0, "dropped": 12.0, "over": false}, result["detail"])
	assert.EqualValues(t, 1, result["reward"])
	assert.Equal(t, result, player.ok(http.MethodPost, bubbleFinish, payload))
	next, err := model.CreateGameSession(player.user.Id, gameBubble, 39, "")
	require.NoError(t, err)
	require.NoError(t, env.db.Model(next).Update("created_at", next.CreatedAt-180).Error)
	payload["session_id"] = next.Id
	again := player.ok(http.MethodPost, bubbleFinish, payload)
	assert.EqualValues(t, 0, again["reward"])
	assert.Equal(t, model.GameRewardLimitedByDaily, again["limited_by"])
	assert.Equal(t, 1.0, player.balance())
}

func TestBubbleRejectsInvalidReplayAndCapsIdleTime(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, gameSetting(func(s *operation_setting.GameSetting) { s.Bubble.Enabled = true }))
	player := env.player(0, gameTestIpA)
	session, err := model.CreateGameSession(player.user.Id, gameBubble, 39, "")
	require.NoError(t, err)
	invalid := i18n.Translate(i18n.DefaultLang, i18n.MsgGameReplayInvalid)
	shots := []int{90, -101, 102, -105, 86, 75}
	body := map[string]any{"session_id": session.Id, "shots": shots, "score": 1650}
	// This valid log needs 530 ticks, longer than two whole seconds.
	require.NoError(t, env.db.Model(session).Update("created_at", common.GetTimestamp()).Error)
	assert.Equal(t, invalid, player.fails(http.MethodPost, bubbleFinish, body))
	require.NoError(t, env.db.Model(session).Update("created_at", common.GetTimestamp()-600).Error)
	for _, score := range []any{nil, 0, 1651, 1650.5} {
		body["score"] = score
		assert.Equal(t, invalid, player.fails(http.MethodPost, bubbleFinish, body))
	}
	body["score"] = 0
	for _, bad := range []any{nil, []int{}, []any{nil}, []int{0}, []string{"90"}, []int{14}, []int{-14}, []int{166}, []int{-166}, []float64{90.5}, make([]int, bubble.MaxShots+1)} {
		body["shots"] = bad
		assert.Equal(t, invalid, player.fails(http.MethodPost, bubbleFinish, body))
	}
	assert.Equal(t, invalid, player.fails(http.MethodPost, bubbleFinish, map[string]any{
		"session_id": session.Id, "shots": []int{90}, "score": 0, "pad": strings.Repeat("x", 8<<10),
	}))
	// Decoding a repeated field must not turn a null shot into an earlier
	// angle. Both field spellings bind to the same slice in Go.
	assert.Equal(t, invalid, player.fails(http.MethodPost, bubbleFinish, map[string]any{
		"session_id": session.Id, "Shots": []int{90}, "shots": []any{nil}, "score": 0,
	}))
	body["shots"], body["score"] = shots, 1650
	result := player.ok(http.MethodPost, bubbleFinish, body)
	assert.EqualValues(t, 18, result["progress"].(map[string]any)["seconds_today"])
	assert.EqualValues(t, 0, result["reward"])
	assert.Equal(t, model.GameRewardLimitedByTime, result["limited_by"])
}

func TestBubbleRejectsShotsAfterLoss(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, gameSetting(func(s *operation_setting.GameSetting) { s.Bubble.Enabled = true }))
	player := env.player(0, gameTestIpA)
	invalid := i18n.Translate(i18n.DefaultLang, i18n.MsgGameReplayInvalid)
	loss, err := model.CreateGameSession(player.user.Id, gameBubble, 0, "")
	require.NoError(t, err)
	require.NoError(t, env.db.Model(loss).Update("created_at", loss.CreatedAt-60).Error)
	tower := []int{90, 90, 90, 90, 90, 90, 90}
	body := map[string]any{"session_id": loss.Id, "shots": append(tower, 90), "score": 0}
	assert.Equal(t, invalid, player.fails(http.MethodPost, bubbleFinish, body))
	// An omitted score is invalid even when the actual score is zero.
	assert.Equal(t, invalid, player.fails(http.MethodPost, bubbleFinish, map[string]any{
		"session_id": loss.Id, "shots": tower,
	}))
	body["shots"] = tower
	assert.Equal(t, true, player.ok(http.MethodPost, bubbleFinish, body)["detail"].(map[string]any)["over"])
}
