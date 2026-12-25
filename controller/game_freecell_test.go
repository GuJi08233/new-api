package controller

import (
	"net/http"
	"os"
	"strconv"
	"strings"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const freeCellPath = "/api/game/freecell"

func freeCellSetting(s *operation_setting.GameSetting) {
	s.FreeCell.Enabled = true
	s.FreeCell.MinSecondsPerCoin = 120
	s.FreeCell.Tiers = []operation_setting.RewardTier{{Score: 1, Coins: 0.5}, {Score: 2, Coins: 1}}
}

type freeCellDeal struct {
	Seed       uint32
	Difficulty int
	Actions    string
	Moves      int
	Move       string
}

func freeCellFixtures(t *testing.T) (map[int]freeCellDeal, []freeCellDeal) {
	t.Helper()
	data, err := os.ReadFile("../pkg/freecell/testdata/golden.json")
	require.NoError(t, err)
	var fixtures struct {
		Deals     []freeCellDeal
		OverLimit []freeCellDeal
	}
	require.NoError(t, common.Unmarshal(data, &fixtures))
	wins := map[int]freeCellDeal{}
	casual := map[uint32]string{}
	for _, deal := range fixtures.Deals {
		if deal.Seed == 1 {
			wins[deal.Difficulty] = deal
		}
		if deal.Difficulty == 1 {
			casual[deal.Seed] = deal.Actions
		}
	}
	require.Len(t, wins, 2)
	require.Len(t, fixtures.OverLimit, 2)
	for i := range fixtures.OverLimit {
		// Insert an oversized move and undo into a winning log. Ignoring
		// the capacity check would otherwise let the rest of the win stand.
		deal := &fixtures.OverLimit[i]
		suffix, ok := strings.CutPrefix(casual[deal.Seed], deal.Actions)
		require.True(t, ok)
		deal.Actions += deal.Move + "-" + suffix
	}
	return wins, fixtures.OverLimit
}

func TestFreeCellStartAndOwnership(t *testing.T) {
	require.NoError(t, i18n.Init())
	settings := gameSetting(freeCellSetting)
	env := newGameTestEnv(t, settings)
	player := env.player(0, gameTestIpA)
	other := env.player(0, gameTestIpB)
	info := player.ok(http.MethodGet, freeCellPath, nil)
	require.Len(t, info["rule"].(map[string]any)["tiers"], 2)
	for _, level := range []any{nil, 0, 3, 1.5} {
		player.fails(http.MethodPost, freeCellPath+"/start", map[string]any{"difficulty": level})
	}
	player.fails(http.MethodPost, freeCellPath+"/start", map[string]any{"difficulty": 1, "seed": 0})
	player.fails(http.MethodPost, freeCellPath+"/start", map[string]any{"difficulty": 1, "Difficulty": 2})
	for level := 1; level <= 2; level++ {
		start := player.ok(http.MethodPost, freeCellPath+"/start", map[string]any{"difficulty": level})
		assert.EqualValues(t, level, start["difficulty"])
		id := int(start["session_id"].(float64))
		session, err := model.GetUserGameSession(player.user.Id, gameFreeCell, id)
		require.NoError(t, err)
		assert.EqualValues(t, session.Seed, start["seed"])
		assert.Equal(t, strconv.Itoa(level), session.State)
		body := map[string]any{"session_id": id, "actions": "081"}
		assert.Equal(t, gameMessage(i18n.MsgGameSessionNotFound), other.fails(http.MethodPost, freeCellPath+"/finish", body))
		require.NoError(t, env.db.Model(session).Update("created_at", common.GetTimestamp()-skillSessionTTL-1).Error)
		assert.Equal(t, gameMessage(i18n.MsgGameSessionExpired), player.fails(http.MethodPost, freeCellPath+"/finish", body))
	}
	settings.FreeCell.Enabled = false
	player.fails(http.MethodPost, freeCellPath+"/start", map[string]any{"difficulty": 1})
	player.fails(http.MethodPost, freeCellPath+"/finish", map[string]any{})
}

func TestGameFreeCellReplayAndIdempotentSettlement(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, gameSetting(freeCellSetting))
	wins, _ := freeCellFixtures(t)
	for _, tc := range []struct {
		level  int
		ip     string
		reward float64
	}{
		{1, gameTestIpA, 0.5}, {2, gameTestIpB, 1}, {2, gameTestIpA, 0},
	} {
		player := env.player(0, tc.ip)
		deal := wins[tc.level]
		session, err := model.CreateGameSession(player.user.Id, gameFreeCell, deal.Seed, strconv.Itoa(tc.level))
		require.NoError(t, err)
		body := map[string]any{"session_id": session.Id, "actions": strings.Repeat("081-", 100) + deal.Actions}
		// A real winning transcript with many reversible moves still cannot
		// complete at machine speed, even if its net move count is small.
		require.NoError(t, env.db.Model(session).Update("created_at", common.GetTimestamp()-22).Error)
		assert.Equal(t, gameMessage(i18n.MsgGameReplayInvalid), player.fails(http.MethodPost, freeCellPath+"/finish", body))
		assert.Zero(t, player.balance())
		require.NoError(t, env.db.Model(session).Update("created_at", common.GetTimestamp()-600).Error)
		result := player.ok(http.MethodPost, freeCellPath+"/finish", body)
		assert.EqualValues(t, tc.level, result["score"])
		assert.Equal(t, tc.reward, result["reward"])
		detail := result["detail"].(map[string]any)
		assert.Equal(t, true, detail["won"])
		assert.EqualValues(t, deal.Moves, detail["moves"])
		assert.Equal(t, result, player.ok(http.MethodPost, freeCellPath+"/finish", body))
		assert.Equal(t, tc.reward, player.balance())
		var day model.GameRewardDay
		require.NoError(t, env.db.Where("user_id = ? AND game = ?", player.user.Id, gameFreeCell).First(&day).Error)
		assert.Equal(t, deal.Moves*5, day.Seconds)
		assert.Equal(t, 1, day.Plays)
	}
}

func TestFreeCellRejectsForgeryAndOverLimitSupermoves(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, gameSetting(freeCellSetting))
	player := env.player(0, gameTestIpA)
	wins, blocked := freeCellFixtures(t)
	for _, deal := range append(blocked, wins[1]) {
		session, err := model.CreateGameSession(player.user.Id, gameFreeCell, deal.Seed, "1")
		require.NoError(t, err)
		require.NoError(t, env.db.Model(session).Update("created_at", common.GetTimestamp()-300).Error)
		if deal.Move != "" {
			body := map[string]any{"session_id": session.Id, "actions": deal.Actions}
			assert.Equal(t, gameMessage(i18n.MsgGameReplayInvalid), player.fails(http.MethodPost, freeCellPath+"/finish", body))
			continue
		}
		for _, body := range []map[string]any{
			{"actions": ""}, {"actions": strings.Repeat("+", gameRequestMaxBytes)},
			{"won": true, "score": 2}, {"actions": nil}, {"actions": []int{0, 8, 1}}, {"actions": "081"},
			{"actions": "082" + deal.Actions}, {"actions": deal.Actions + "-"}, {"actions": wins[2].Actions},
			{"actions": deal.Actions, "difficulty": 2}, {"actions": deal.Actions, "seed": 0},
			{"actions": deal.Actions, "score": 2, "won": true},
		} {
			body["session_id"] = session.Id
			assert.Equal(t, gameMessage(i18n.MsgGameReplayInvalid), player.fails(http.MethodPost, freeCellPath+"/finish", body))
		}
		current, err := model.GetUserGameSession(player.user.Id, gameFreeCell, session.Id)
		require.NoError(t, err)
		assert.Equal(t, model.GameSessionStatusPlaying, current.Status)
	}
	assert.Zero(t, player.balance())
}

func TestFreeCellRewardTimeExcludesRepeatedLayouts(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, gameSetting(func(s *operation_setting.GameSetting) {
		s.FreeCell.Enabled = true
	}))
	player := env.player(0, gameTestIpA)
	// Seed 1 has a 27-step win. Shuttle the same card between two free
	// cells after step three to exceed the default time threshold on paper.
	wins, _ := freeCellFixtures(t)
	deal := wins[1]
	actions := strings.Replace(deal.Actions, "481", "481"+strings.Repeat("891981", 5), 1)
	session, err := model.CreateGameSession(player.user.Id, gameFreeCell, deal.Seed, "1")
	require.NoError(t, err)
	require.NoError(t, env.db.Model(session).Update("created_at", common.GetTimestamp()-600).Error)
	body := map[string]any{"session_id": session.Id, "actions": actions}
	result := player.ok(http.MethodPost, freeCellPath+"/finish", body)
	assert.EqualValues(t, 37, result["detail"].(map[string]any)["moves"])
	assert.EqualValues(t, 0, result["reward"])
	assert.Equal(t, model.GameRewardLimitedByTime, result["limited_by"])
	assert.Equal(t, result, player.ok(http.MethodPost, freeCellPath+"/finish", body))
	var day model.GameRewardDay
	require.NoError(t, env.db.Where("user_id = ? AND game = ?", player.user.Id, gameFreeCell).First(&day).Error)
	assert.Equal(t, 135, day.Seconds)
	assert.Equal(t, 1, day.Plays)
	assert.Zero(t, player.balance())
}

func TestGameFreeCellRejectsSupersededAndInstantWins(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, gameSetting(freeCellSetting))
	player := env.player(0, gameTestIpA)
	wins, _ := freeCellFixtures(t)
	session, err := model.CreateGameSession(player.user.Id, gameFreeCell, wins[2].Seed, "2")
	require.NoError(t, err)
	body := map[string]any{"session_id": session.Id, "actions": wins[2].Actions}
	assert.Equal(t, gameMessage(i18n.MsgGameReplayInvalid), player.fails(http.MethodPost, freeCellPath+"/finish", body))
	require.NoError(t, env.db.Model(session).Update("created_at", common.GetTimestamp()-600).Error)
	player.ok(http.MethodPost, freeCellPath+"/start", map[string]any{"difficulty": 1})
	assert.Equal(t, gameMessage(i18n.MsgGameSessionNotFound), player.fails(http.MethodPost, freeCellPath+"/finish", body))
	assert.Zero(t, player.balance())
}
