package controller

import (
	"fmt"
	"net/http"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/solitaire"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const solitairePath = "/api/game/solitaire"

func solitaireSetting(s *operation_setting.GameSetting) {
	s.Solitaire = operation_setting.SkillRule{
		Enabled: true, DailyRewards: 1, Tiers: []operation_setting.RewardTier{{Score: 1, Coins: 0.5}, {Score: 2, Coins: 1}},
	}
}

func TestSolitaireStartRestoreAndHiddenCards(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, gameSetting(solitaireSetting))
	player := env.player(0, gameTestIpA)
	other := env.player(0, gameTestIpB)
	info := player.ok(http.MethodGet, solitairePath, nil)
	assert.Len(t, info["rule"].(map[string]any)["tiers"], 2)
	assert.Nil(t, player.ok(http.MethodGet, solitairePath+"/state", nil)["session"])
	for _, invalid := range []int{0, 3} {
		player.fails(http.MethodPost, solitairePath+"/start", map[string]any{"difficulty": invalid})
	}
	for index, draw := range []int{1, 3} {
		level := index + 1
		start := player.ok(http.MethodPost, solitairePath+"/start", map[string]any{"difficulty": level})
		require.EqualValues(t, level, start["difficulty"])
		assert.EqualValues(t, 24, start["stock_count"])
		assert.Empty(t, start["waste"])
		assert.Equal(t, false, start["can_auto_complete"])
		assert.Equal(t, false, start["can_undo"])
		assert.Equal(t, model.GameSessionStatusPlaying, start["status"])
		require.Len(t, start["tableau"], 7)
		for col, raw := range start["tableau"].([]any) {
			cards := raw.([]any)
			require.Len(t, cards, col+1)
			for _, card := range cards[:col] {
				assert.Equal(t, 0.0, card)
			}
			assert.Positive(t, cards[col])
		}
		path := fmt.Sprintf("%s/state?session_id=%.0f", solitairePath, start["session_id"])
		other.fails(http.MethodGet, path, nil)
		drawReq := map[string]any{"session_id": start["session_id"], "version": start["version"], "action": "draw"}
		other.fails(http.MethodPost, solitairePath+"/move", drawReq)
		next := player.ok(http.MethodPost, solitairePath+"/move", drawReq)
		assert.EqualValues(t, 24-draw, next["stock_count"])
		assert.Len(t, next["waste"], draw)
		assert.Equal(t, true, next["can_undo"])
		assert.EqualValues(t, 1, next["moves"])
		player.fails(http.MethodPost, solitairePath+"/move", drawReq)
		restored := player.ok(http.MethodGet, path, nil)["session"].(map[string]any)
		assert.Equal(t, next["tableau"], restored["tableau"])
		assert.Equal(t, next["waste"], restored["waste"])
		assert.EqualValues(t, 1, restored["version"])
		undone := player.ok(http.MethodPost, solitairePath+"/move", map[string]any{
			"session_id": start["session_id"], "version": next["version"], "action": "undo",
		})
		assert.EqualValues(t, 2, undone["version"])
		assert.Equal(t, start["tableau"], undone["tableau"])
		assert.Equal(t, start["waste"], undone["waste"])
		assert.EqualValues(t, 0, undone["moves"])
		for _, view := range []map[string]any{start, next, restored, undone} {
			// 保证任何入口都不会把种子、暗牌、服务器牌堆或撤回记录透传。
			keys := make([]string, 0, len(view))
			for k := range view {
				keys = append(keys, k)
			}
			assert.ElementsMatch(t, []string{"session_id", "version", "status", "difficulty", "elapsed", "moves", "tableau", "foundations", "stock_count", "waste", "can_undo", "can_auto_complete", "won"}, keys)
		}
	}
}

func TestSolitaireRejectsForgedMovesAndExpiredSessions(t *testing.T) {
	require.NoError(t, i18n.Init())
	settings := gameSetting(solitaireSetting)
	env := newGameTestEnv(t, settings)
	player := env.player(0, gameTestIpA)
	start := player.ok(http.MethodPost, solitairePath+"/start", map[string]any{"difficulty": 1})
	id := start["session_id"]
	for _, body := range []map[string]any{
		{"action": "finish", "score": 2}, {"action": "undo"},
		{"action": "auto_complete", "foundations": []int{13, 13, 13, 13}, "won": true},
		{"action": "move", "from": 0}, {"action": "move", "to": 1},
		{"action": "move", "from": 6, "count": 2, "to": 0},
		{"action": "move", "from": 12, "to": 0},
		{"action": "move", "from": 0, "to": 1, "count": 0},
	} {
		body["session_id"], body["version"] = id, 0
		player.fails(http.MethodPost, solitairePath+"/move", body)
	}
	draw := map[string]any{"session_id": id, "action": "draw"}
	player.fails(http.MethodPost, solitairePath+"/move", draw)
	current := player.ok(http.MethodGet, solitairePath+"/state", nil)["session"].(map[string]any)
	assert.EqualValues(t, 0, current["version"])
	assert.Equal(t, start["tableau"], current["tableau"])
	assert.Zero(t, player.balance())
	draw["version"] = 0
	settings.Solitaire.Enabled = false
	player.fails(http.MethodGet, solitairePath+"/state", nil)
	player.fails(http.MethodPost, solitairePath+"/move", draw)
	player.fails(http.MethodPost, solitairePath+"/start", map[string]any{"difficulty": 1})
	settings.Solitaire.Enabled = true
	require.NoError(t, env.db.Model(&model.GameSession{}).Where("id = ?", id).Update("created_at", common.GetTimestamp()-skillSessionTTL-1).Error)
	assert.Nil(t, player.ok(http.MethodGet, solitairePath+"/state", nil)["session"])
	player.fails(http.MethodPost, solitairePath+"/move", draw)
}

func TestGameSolitaireRevealUndoAndSettlement(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, gameSetting(solitaireSetting))
	for _, tc := range []struct {
		level  int
		ip     string
		action string
		reward float64
	}{
		{1, gameTestIpA, "move", 0.5},
		{2, gameTestIpB, "auto_complete", 1},
		{2, gameTestIpA, "auto_complete", 0}, // 第一个玩家已用完这个 IP 的领奖次数。
	} {
		player := env.player(0, tc.ip)
		// 只剩红心 Q 盖着红心 K。
		game := solitaire.Game{Difficulty: tc.level}
		for suit, end := range []int{13, 11, 13, 13} {
			for rank := 1; rank <= end; rank++ {
				game.Piles[solitaire.Foundation+suit] = append(game.Piles[solitaire.Foundation+suit], solitaire.Card(suit*13+rank))
			}
		}
		game.Piles[1] = []solitaire.Card{26, 25}
		game.Hidden[1] = 1
		data, err := common.Marshal(game)
		require.NoError(t, err)
		session, err := model.CreateGameSession(player.user.Id, gameSolitaire, 0, string(data))
		require.NoError(t, err)
		body := map[string]any{"session_id": session.Id, "version": 0, "action": "move", "from": 1, "to": 8, "difficulty": 3, "score": 99}
		shown := player.ok(http.MethodPost, solitairePath+"/move", body)
		assert.Equal(t, []any{26.0}, shown["tableau"].([]any)[1])
		assert.Equal(t, true, shown["can_auto_complete"])
		hidden := player.ok(http.MethodPost, solitairePath+"/move", map[string]any{"session_id": session.Id, "version": 1, "action": "undo"})
		assert.Equal(t, []any{0.0, 25.0}, hidden["tableau"].([]any)[1])
		assert.Equal(t, false, hidden["can_auto_complete"])
		body["version"] = 2
		player.ok(http.MethodPost, solitairePath+"/move", body)
		body["version"], body["action"] = 3, tc.action
		win := player.ok(http.MethodPost, solitairePath+"/move", body)
		assert.Equal(t, model.GameSessionStatusFinished, win["status"])
		assert.Equal(t, true, win["won"])
		assert.EqualValues(t, 4, win["version"])
		assert.Equal(t, []any{13.0, 13.0, 13.0, 13.0}, win["foundations"])
		result := win["result"].(map[string]any)
		assert.EqualValues(t, tc.level, result["score"])
		assert.Equal(t, tc.reward, result["reward"])
		assert.EqualValues(t, 2, result["detail"].(map[string]any)["moves"])
		assert.Equal(t, result, player.ok(http.MethodPost, solitairePath+"/move", body))
		assert.Equal(t, tc.reward, player.balance())
		assert.Nil(t, player.ok(http.MethodGet, solitairePath+"/state", nil)["session"])
		restored := player.ok(http.MethodGet, fmt.Sprintf("%s/state?session_id=%d", solitairePath, session.Id), nil)["session"].(map[string]any)
		assert.Equal(t, true, restored["won"])
		assert.Equal(t, result, restored["result"])
		assert.Equal(t, win["version"], restored["version"])
	}
}

func TestSolitaireSpeedLimitAndSupersededReplay(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, gameSetting(solitaireSetting))
	player := env.player(0, gameTestIpA)
	old := player.ok(http.MethodPost, solitairePath+"/start", map[string]any{"difficulty": 1})
	current := player.ok(http.MethodPost, solitairePath+"/start", map[string]any{"difficulty": 2})
	move := map[string]any{"action": "draw", "session_id": old["session_id"], "version": old["version"]}
	assert.Equal(t, gameMessage(i18n.MsgGameSessionNotFound), player.fails(http.MethodPost, solitairePath+"/move", move))

	// A long sequence of draws and undos can leave zero net moves.
	// The version still counts every action, even if a client submits a short replay.
	id := current["session_id"]
	require.NoError(t, env.db.Model(&model.GameSession{}).Where("id = ?", id).
		Updates(map[string]any{"version": 800, "created_at": common.GetTimestamp()}).Error)
	move["session_id"], move["version"] = id, 800
	move["seed"], move["moves"], move["elapsed"] = 1, 0, 3600
	move["state"] = map[string]any{"won": true, "difficulty": 2}
	assert.Equal(t, gameMessage(i18n.MsgGameReplayInvalid), player.fails(http.MethodPost, solitairePath+"/move", move))
	restored := player.ok(http.MethodGet, solitairePath+"/state", nil)["session"].(map[string]any)
	assert.EqualValues(t, 800, restored["version"])
	assert.EqualValues(t, 0, restored["moves"])
	assert.Equal(t, current["tableau"], restored["tableau"])
	assert.Equal(t, current["stock_count"], restored["stock_count"])
	assert.Zero(t, player.balance())
}
