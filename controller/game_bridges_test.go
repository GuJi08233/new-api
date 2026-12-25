package controller

import (
	"net/http"
	"os"
	"slices"
	"strconv"
	"strings"
	"testing"
	"testing/synctest"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/bridges"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const bridgesPath = "/api/game/bridges"

func bridgesSetting(s *operation_setting.GameSetting) {
	s.Bridges.Enabled = true
}

func TestBridgesStartAndSessionGuards(t *testing.T) {
	require.NoError(t, i18n.Init())
	settings := gameSetting(bridgesSetting)
	env := newGameTestEnv(t, settings)
	player := env.player(0, gameTestIpA)
	other := env.player(0, gameTestIpB)
	info := player.ok(http.MethodGet, bridgesPath, nil)
	assert.Equal(t, "skill", info["kind"])
	assert.EqualValues(t, 180, info["rule"].(map[string]any)["min_seconds_per_coin"])
	for _, level := range []any{nil, 0, 4, 1.5, "2"} {
		player.fails(http.MethodPost, bridgesPath+"/start", map[string]any{"difficulty": level})
	}
	player.fails(http.MethodPost, bridgesPath+"/start", map[string]any{"difficulty": 1, "seed": 1})
	var previous map[string]any
	for level := 1; level <= 3; level++ {
		view := player.ok(http.MethodPost, bridgesPath+"/start", map[string]any{"difficulty": level})
		require.Len(t, view, 3)
		assert.EqualValues(t, level, view["difficulty"])
		id := int(view["session_id"].(float64))
		session, err := model.GetUserGameSession(player.user.Id, gameBridges, id)
		require.NoError(t, err)
		assert.Equal(t, strconv.Itoa(level), session.State)
		p, solution, err := bridges.Generate(level, uint32(session.Seed))
		require.NoError(t, err)
		clues, err := common.Marshal(p)
		require.NoError(t, err)
		got, err := common.Marshal(view["puzzle"])
		require.NoError(t, err)
		assert.JSONEq(t, string(clues), string(got))
		body := map[string]any{"session_id": id, "bridges": solution}
		if previous != nil {
			assert.Equal(t, gameMessage(i18n.MsgGameSessionNotFound), player.fails(http.MethodPost, bridgesPath+"/finish", previous))
		}
		previous = body
		assert.Equal(t, gameMessage(i18n.MsgGameSessionNotFound), other.fails(http.MethodPost, bridgesPath+"/finish", body))
		if level == 3 {
			require.NoError(t, env.db.Model(session).Update("created_at", common.GetTimestamp()-skillSessionTTL-1).Error)
			assert.Equal(t, gameMessage(i18n.MsgGameSessionExpired), player.fails(http.MethodPost, bridgesPath+"/finish", body))
		}
	}
	settings.Bridges.Enabled = false
	player.fails(http.MethodGet, bridgesPath, nil)
	player.fails(http.MethodPost, bridgesPath+"/start", map[string]any{"difficulty": 1})
	player.fails(http.MethodPost, bridgesPath+"/finish", previous)
}

func TestBridgesSpeedLimit(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, gameSetting(bridgesSetting))
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		session, err := model.CreateGameSession(player.user.Id, gameBridges, 1, "3")
		require.NoError(t, err)
		_, solution, err := bridges.Generate(3, 1)
		require.NoError(t, err)
		body := map[string]any{"session_id": session.Id, "bridges": solution}

		// This puzzle requires 39 placements. Even the last instant of
		// second nine only permits 36. Advance the virtual clock to ten.
		time.Sleep(10*time.Second - time.Nanosecond)
		assert.Equal(t, gameMessage(i18n.MsgGameReplayInvalid), player.fails(http.MethodPost, bridgesPath+"/finish", body))
		current, err := model.GetUserGameSession(player.user.Id, gameBridges, session.Id)
		require.NoError(t, err)
		require.Equal(t, model.GameSessionStatusPlaying, current.Status)
		assert.Zero(t, player.balance())

		time.Sleep(time.Nanosecond)
		result := player.ok(http.MethodPost, bridgesPath+"/finish", body)
		assert.EqualValues(t, 39, result["detail"].(map[string]any)["bridges"])
		assert.EqualValues(t, 10, result["progress"].(map[string]any)["seconds_today"])
		assert.Equal(t, model.GameRewardLimitedByTime, result["limited_by"])
		assert.EqualValues(t, 0, result["reward"])
	})
}

func TestBridgesRejectsInvalidSubmissions(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, gameSetting(bridgesSetting))
	player := env.player(0, gameTestIpA)
	session, err := model.CreateGameSession(player.user.Id, gameBridges, 1, "3")
	require.NoError(t, err)
	_, solution, err := bridges.Generate(3, 1)
	require.NoError(t, err)
	_, easier, err := bridges.Generate(1, 1)
	require.NoError(t, err)
	invalid := gameMessage(i18n.MsgGameReplayInvalid)
	body := map[string]any{"session_id": session.Id, "bridges": solution}
	require.NoError(t, env.db.Model(session).Update("created_at", common.GetTimestamp()-600).Error)
	for _, field := range []string{"difficulty", "seed", "score", "seconds", "won"} {
		assert.Equal(t, invalid, player.fails(http.MethodPost, bridgesPath+"/finish", map[string]any{
			"session_id": session.Id, "bridges": solution, field: 1,
		}))
	}
	for _, bad := range []any{nil, []bridges.Bridge{}, easier, solution[1:], strings.Repeat("x", gameRequestMaxBytes)} {
		assert.Equal(t, invalid, player.fails(http.MethodPost, bridgesPath+"/finish", map[string]any{
			"session_id": session.Id, "bridges": bad,
		}))
	}
	data, err := common.Marshal(solution)
	require.NoError(t, err)
	var rows []map[string]any
	require.NoError(t, common.Unmarshal(data, &rows))
	var first map[string]any
	for _, row := range rows {
		if row["from"] == float64(0) {
			first = row
			break
		}
	}
	require.NotNil(t, first)
	raw := map[string]any{"session_id": session.Id, "bridges": rows}
	for _, bad := range []any{nil, -1, 0.1} {
		first["from"] = bad
		assert.Equal(t, invalid, player.fails(http.MethodPost, bridgesPath+"/finish", raw))
	}
	delete(first, "from")
	assert.Equal(t, invalid, player.fails(http.MethodPost, bridgesPath+"/finish", raw))
	first["from"] = 0
	first["difficulty"] = 3
	assert.Equal(t, invalid, player.fails(http.MethodPost, bridgesPath+"/finish", raw))

	// Splitting a double into two reversed singles preserves all degrees.
	split := slices.Clone(solution)
	for i, edge := range solution {
		if edge.Count == 2 {
			split[i].Count = 1
			split = append(split, bridges.Bridge{From: edge.To, To: edge.From, Count: 1})
			break
		}
	}
	require.Len(t, split, len(solution)+1)
	assert.Equal(t, invalid, player.fails(http.MethodPost, bridgesPath+"/finish", map[string]any{"session_id": session.Id, "bridges": split}))
	solution[0].Count = 3 - solution[0].Count
	assert.Equal(t, invalid, player.fails(http.MethodPost, bridgesPath+"/finish", body))
	current, err := model.GetUserGameSession(player.user.Id, gameBridges, session.Id)
	require.NoError(t, err)
	assert.Equal(t, model.GameSessionStatusPlaying, current.Status)
	assert.Zero(t, player.balance())
}

func TestGameBridgesConnectivityAndAlternateSolution(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, gameSetting(bridgesSetting))
	data, err := os.ReadFile("../pkg/bridges/testdata/golden.json")
	require.NoError(t, err)
	var golden struct {
		Deals []struct {
			Seed       uint32
			Difficulty int
			Puzzle     bridges.Puzzle
		}
		Checks []struct {
			Name    string
			Deal    *int
			Bridges []bridges.Bridge
			Valid   bool
		}
	}
	require.NoError(t, common.Unmarshal(data, &golden))
	var checked []string
	for _, check := range golden.Checks {
		if check.Deal == nil {
			continue
		}
		checked = append(checked, check.Name)
		deal := golden.Deals[*check.Deal]
		// All three variants have exactly the requested degrees.
		degrees := make([]int, len(deal.Puzzle.Islands))
		for _, edge := range check.Bridges {
			degrees[edge.From] += edge.Count
			degrees[edge.To] += edge.Count
		}
		for i, island := range deal.Puzzle.Islands {
			require.Equal(t, island.Degree, degrees[i])
		}
		player := env.player(0, gameTestIpA)
		session, err := model.CreateGameSession(player.user.Id, gameBridges, deal.Seed, strconv.Itoa(deal.Difficulty))
		require.NoError(t, err)
		require.NoError(t, env.db.Model(session).Update("created_at", common.GetTimestamp()-300).Error)
		body := map[string]any{"session_id": session.Id, "bridges": check.Bridges}
		if !check.Valid {
			assert.Equal(t, gameMessage(i18n.MsgGameReplayInvalid), player.fails(http.MethodPost, bridgesPath+"/finish", body), check.Name)
			assert.Zero(t, player.balance())
			continue
		}
		result := player.ok(http.MethodPost, bridgesPath+"/finish", body)
		assert.EqualValues(t, deal.Difficulty, result["score"])
		assert.Equal(t, model.GameRewardLimitedByTime, result["limited_by"])
		assert.EqualValues(t, 0, result["reward"])
	}
	assert.ElementsMatch(t, []string{"crossing", "disconnected", "alternate cycle"}, checked)
}

func TestGameBridgesVerifiedTimeAndIdempotentReward(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, gameSetting(bridgesSetting))
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		for i, tc := range []struct {
			level, spans, seconds, reward int
		}{
			{1, 16, 80, 0},
			{2, 21, 185, 1},
			{3, 40, 385, 0},
		} {
			session, err := model.CreateGameSession(player.user.Id, gameBridges, 0, strconv.Itoa(tc.level))
			require.NoError(t, err)
			require.NoError(t, env.db.Model(session).Update("created_at", common.GetTimestamp()-600).Error)
			_, solution, err := bridges.Generate(tc.level, 0)
			require.NoError(t, err)
			body := map[string]any{"session_id": session.Id, "bridges": solution}
			result := player.ok(http.MethodPost, bridgesPath+"/finish", body)
			assert.EqualValues(t, tc.level, result["score"])
			assert.EqualValues(t, tc.reward, result["reward"])
			detail := result["detail"].(map[string]any)
			assert.EqualValues(t, tc.spans, detail["bridges"])
			assert.Equal(t, true, detail["won"])
			assert.Equal(t, result, player.ok(http.MethodPost, bridgesPath+"/finish", body))
			var day model.GameRewardDay
			require.NoError(t, env.db.Where("user_id = ? AND game = ?", player.user.Id, gameBridges).First(&day).Error)
			assert.Equal(t, tc.seconds, day.Seconds)
			assert.Equal(t, i+1, day.Plays)
		}
		assert.Equal(t, 1.0, player.balance())
	})
}
