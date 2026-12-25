package controller

import (
	"encoding/json"
	"net/http"
	"strings"
	"testing"
	"testing/synctest"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/tripeaks"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const triPeaksPath = "/api/game/tripeaks"

func TestTriPeaksDisabled(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, gameSetting(nil))
	player := env.player(0, gameTestIpA)
	for _, centerEnabled := range []bool{true, false} {
		operation_setting.SetGameSettingForTest(gameSetting(func(s *operation_setting.GameSetting) {
			s.Enabled = centerEnabled
			s.TriPeaks.Enabled = !centerEnabled
		}))
		player.fails(http.MethodGet, triPeaksPath, nil)
		disabled := gameMessage(i18n.MsgGamePlayDisabled)
		assert.Equal(t, disabled, player.fails(http.MethodPost, triPeaksPath+"/start", map[string]int{"difficulty": 1}))
		assert.Equal(t, disabled, player.fails(http.MethodPost, triPeaksPath+"/finish", map[string]int{"session_id": 1}))
	}
}

func TestTriPeaksStartAndSettleOnce(t *testing.T) {
	env := newGameTestEnv(t, gameSetting(func(s *operation_setting.GameSetting) { s.TriPeaks.Enabled = true }))
	player := env.player(0, gameTestIpA)
	info := player.ok(http.MethodGet, triPeaksPath, nil)
	assert.Equal(t, "skill", info["kind"])
	assert.Len(t, info["levels"], 3)
	assert.EqualValues(t, 4, info["max_actions_per_second"])
	for _, bad := range []any{nil, 0, 4, 1.5, "2"} {
		player.fails(http.MethodPost, triPeaksPath+"/start", map[string]any{"difficulty": bad})
	}
	player.fails(http.MethodPost, triPeaksPath+"/start", json.RawMessage(`{"difficulty":null,"difficulty":1}`))
	player.fails(http.MethodPost, triPeaksPath+"/start", map[string]int{"difficulty": 2, "seed": 3})
	secondsToday := 0
	for _, tc := range []struct{ difficulty, reward int }{{1, 0}, {2, 1}, {3, 0}} {
		start := player.ok(http.MethodPost, triPeaksPath+"/start", map[string]int{"difficulty": tc.difficulty})
		require.Len(t, start, 5) // No seed or solution.
		session, err := model.GetUserGameSession(player.user.Id, gameTriPeaks, int(start["session_id"].(float64)))
		require.NoError(t, err)
		g, err := tripeaks.New(uint32(session.Seed), tc.difficulty)
		require.NoError(t, err)
		data, err := common.Marshal(start)
		require.NoError(t, err)
		var public tripeaks.Game
		require.NoError(t, common.Unmarshal(data, &public))
		assert.Equal(t, tc.difficulty, public.Difficulty)
		assert.Equal(t, g.Board, public.Board)
		assert.Equal(t, g.Stock, public.Stock)
		assert.Equal(t, g.Waste, public.Waste)
		ageSession(t, env, start["session_id"], 600)
		actions := g.Solution()
		body := map[string]any{"session_id": session.Id, "actions": actions, "score": 99, "points": 999, "elapsed": 10000}
		result := player.ok(http.MethodPost, triPeaksPath+"/finish", body)
		for _, a := range actions {
			require.True(t, g.Apply(a))
		}
		assert.EqualValues(t, tc.difficulty, result["score"])
		assert.Equal(t, map[string]any{
			"difficulty": float64(tc.difficulty), "won": true, "peaks": 3.0, "draws": float64(len(actions) - 28),
			"points": float64(g.Points), "best_streak": float64(g.BestStreak),
		}, result["detail"])
		secondsToday += len(actions) * 5
		assert.EqualValues(t, secondsToday, result["progress"].(map[string]any)["seconds_today"])
		assert.EqualValues(t, tc.reward, result["reward"])
		assert.Equal(t, result, player.ok(http.MethodPost, triPeaksPath+"/finish", body))
		body["actions"] = nil
		player.fails(http.MethodPost, triPeaksPath+"/finish", body)
	}
	assert.Equal(t, 1.0, player.balance())
}

func TestGameTriPeaksRejectsIllegalActions(t *testing.T) {
	env := newGameTestEnv(t, gameSetting(func(s *operation_setting.GameSetting) { s.TriPeaks.Enabled = true }))
	player := env.player(0, gameTestIpA)
	session, err := model.CreateGameSession(player.user.Id, gameTriPeaks, 3, `{"difficulty":1}`)
	require.NoError(t, err)
	require.NoError(t, env.db.Model(session).Update("created_at", common.GetTimestamp()-600).Error)
	g, err := tripeaks.New(3, 1)
	require.NoError(t, err)
	actions := g.Solution()
	wire := make([]any, len(actions))
	zero, draw := -1, -1
	for i, a := range actions {
		wire[i] = a
		if a.Type == "draw" {
			draw = i
		} else if *a.Pos == 0 {
			zero = i
		}
	}
	require.Positive(t, zero)
	require.Positive(t, draw)
	body := map[string]any{"session_id": session.Id, "actions": wire}
	for _, bad := range []any{nil, 0, 2, "1"} {
		body["difficulty"] = bad
		player.fails(http.MethodPost, triPeaksPath+"/finish", body)
	}
	body["difficulty"] = 1
	for _, bad := range []any{nil, wire[:len(wire)-1], append(wire, actions[0]), make([]any, 52)} {
		body["actions"] = bad
		player.fails(http.MethodPost, triPeaksPath+"/finish", body)
	}
	body["actions"] = wire
	// The left summit is a K matching the initial A but still covered.
	for _, bad := range []any{actions[zero], actions[draw], actions[2],
		map[string]any{"type": "play", "pos": -1}, map[string]any{"type": "play", "pos": 28},
		actions[1]} {
		wire[0] = bad
		player.fails(http.MethodPost, triPeaksPath+"/finish", body)
	}
	wire[0] = actions[0]
	wire[zero] = map[string]any{"type": "play", "pos": nil}
	player.fails(http.MethodPost, triPeaksPath+"/finish", body)
	wire[zero] = actions[zero]
	env.player(0, gameTestIpB).fails(http.MethodPost, triPeaksPath+"/finish", body)
	current, err := model.GetUserGameSession(player.user.Id, gameTriPeaks, session.Id)
	require.NoError(t, err)
	assert.Equal(t, model.GameSessionStatusPlaying, current.Status)
	assert.Zero(t, player.balance())
	assert.EqualValues(t, 1, player.ok(http.MethodPost, triPeaksPath+"/finish", body)["score"])
}

func TestTriPeaksActionFormat(t *testing.T) {
	for _, invalid := range []string{
		`[null]`, `[{"type":"undo"}]`, `[{"type":"play"}]`, `[{"type":"play","pos":20.1}]`,
		`[{"type":"play","pos":0,"extra":true}]`, `[{"type":"draw","pos":null}]`,
		`[{"type":"draw","type":"play","pos":0}]`, `[{"type":"play","pos":null,"p\u006fs":0}]`,
		`[{"type":"play","pos":true}]`, `[{"type":"play","pos":"0"}]`, `[[]]`, `[1]`,
	} {
		var raw []json.RawMessage
		require.NoError(t, common.UnmarshalJsonStr(invalid, &raw))
		_, err := triPeaksActions(raw)
		assert.ErrorIs(t, err, tripeaks.ErrReplay, invalid)
	}
}

func TestGameTriPeaksSessionBoundaries(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, gameSetting(func(s *operation_setting.GameSetting) { s.TriPeaks.Enabled = true }))
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		g, err := tripeaks.New(2, 2)
		require.NoError(t, err)
		actions := g.Solution()
		other, err := model.CreateGameSession(player.user.Id, gameSpider, 2, `{"difficulty":2}`)
		require.NoError(t, err)
		old, err := model.CreateGameSession(player.user.Id, gameTriPeaks, 2, `{"difficulty":2}`)
		require.NoError(t, err)
		current, err := model.CreateGameSession(player.user.Id, gameTriPeaks, 2, `{"difficulty":2}`)
		require.NoError(t, err)
		time.Sleep(180 * time.Second)
		body := map[string]any{"actions": actions}
		for _, id := range []int{other.Id, old.Id} {
			body["session_id"] = id
			assert.Equal(t, gameMessage(i18n.MsgGameSessionNotFound), player.fails(http.MethodPost, triPeaksPath+"/finish", body))
		}
		body["session_id"] = current.Id
		wire, err := common.Marshal(body)
		require.NoError(t, err)
		duplicate := strings.Replace(string(wire), `"actions":`, `"actions":null,"actions":`, 1)
		player.fails(http.MethodPost, triPeaksPath+"/finish", json.RawMessage(duplicate))
		body["padding"] = strings.Repeat("x", gameRequestMaxBytes)
		player.fails(http.MethodPost, triPeaksPath+"/finish", body)
		delete(body, "padding")
		time.Sleep((skillSessionTTL - 180 + 1) * time.Second)
		assert.Equal(t, gameMessage(i18n.MsgGameSessionExpired), player.fails(http.MethodPost, triPeaksPath+"/finish", body))
		stored, err := model.GetUserGameSession(player.user.Id, gameTriPeaks, current.Id)
		require.NoError(t, err)
		assert.Equal(t, model.GameSessionStatusPlaying, stored.Status)
		assert.Zero(t, player.balance())
	})
}

func TestGameTriPeaksRejectsFastClear(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, gameSetting(func(s *operation_setting.GameSetting) { s.TriPeaks.Enabled = true }))
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		secondsToday := 0
		for _, tc := range []struct {
			seed                     uint32
			difficulty, firstAllowed int
		}{
			{3, 1, 8},  // 38 actions at four per second, with two seconds of clock slack.
			{2, 2, 9},  // 43 actions
			{0, 3, 10}, // 46 actions
		} {
			state, err := common.Marshal(triPeaksSession{Difficulty: tc.difficulty})
			require.NoError(t, err)
			session, err := model.CreateGameSession(player.user.Id, gameTriPeaks, tc.seed, string(state))
			require.NoError(t, err)
			g, err := tripeaks.New(tc.seed, tc.difficulty)
			require.NoError(t, err)
			body := map[string]any{"session_id": session.Id, "actions": g.Solution(), "elapsed": 600}
			time.Sleep(time.Duration(tc.firstAllowed-1) * time.Second)
			assert.Equal(t, gameMessage(i18n.MsgGameReplayInvalid), player.fails(http.MethodPost, triPeaksPath+"/finish", body))
			time.Sleep(time.Second)
			result := player.ok(http.MethodPost, triPeaksPath+"/finish", body)
			secondsToday += tc.firstAllowed
			assert.EqualValues(t, secondsToday, result["progress"].(map[string]any)["seconds_today"])
			assert.EqualValues(t, 0, result["reward"])
		}
		assert.Zero(t, player.balance())
	})
}
