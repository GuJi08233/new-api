package controller

import (
	"encoding/json"
	"net/http"
	"strings"
	"testing"
	"testing/synctest"

	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/pyramid"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const pyramidPath = "/api/game/pyramid"

func pyramidSetting(s *operation_setting.GameSetting) {
	s.Pyramid.Enabled = true
}

func TestPyramidDisabled(t *testing.T) {
	env := newGameTestEnv(t, gameSetting(nil))
	player := env.player(0, gameTestIpA)
	player.fails(http.MethodGet, pyramidPath, nil)
	player.fails(http.MethodPost, pyramidPath+"/start", map[string]int{"difficulty": pyramid.Easy})
	session, err := model.CreateGameSession(player.user.Id, gamePyramid, 42, "2")
	require.NoError(t, err)
	g, err := pyramid.New(42, pyramid.Standard)
	require.NoError(t, err)
	ageSession(t, env, float64(session.Id), 200)
	player.fails(http.MethodPost, pyramidPath+"/finish", map[string]any{"session_id": session.Id, "actions": g.Solution()})
	assert.Zero(t, player.balance())
}

func TestPyramidStartAndFinishReplay(t *testing.T) {
	env := newGameTestEnv(t, gameSetting(pyramidSetting))
	player := env.player(0, gameTestIpA)
	other := env.player(0, gameTestIpB)
	info := player.ok(http.MethodGet, pyramidPath, nil)
	assert.Equal(t, "pyramid", info["key"])
	assert.Equal(t, "skill", info["kind"])
	rule := info["rule"].(map[string]any)
	assert.EqualValues(t, 180, rule["min_seconds_per_coin"])
	assert.EqualValues(t, 1, rule["daily_rewards"])
	for _, difficulty := range []any{nil, -1, 0, 4, 1.5, "1", true} {
		player.fails(http.MethodPost, pyramidPath+"/start", map[string]any{"difficulty": difficulty})
	}
	player.fails(http.MethodPost, pyramidPath+"/start", json.RawMessage(`{"difficulty":1,"difficulty":2}`))
	player.fails(http.MethodPost, pyramidPath+"/start", map[string]int{"difficulty": 1, "seed": 42})

	for _, difficulty := range []int{pyramid.Easy, pyramid.Standard, pyramid.Hard} {
		start := player.ok(http.MethodPost, pyramidPath+"/start", map[string]int{"difficulty": difficulty})
		id := start["session_id"]
		assert.EqualValues(t, difficulty, start["difficulty"])
		assert.EqualValues(t, 7, start["layers"])
		assert.EqualValues(t, 28, start["pyramid_cards"])
		assert.EqualValues(t, 3-difficulty, start["max_recycles"])
		assert.NotContains(t, start, "solution")
		game, err := pyramid.New(uint32(start["seed"].(float64)), difficulty)
		require.NoError(t, err)
		actions := game.Solution()
		ageSession(t, env, id, 600)
		body := map[string]any{"session_id": id, "actions": actions}
		other.fails(http.MethodPost, pyramidPath+"/finish", body)
		result := player.ok(http.MethodPost, pyramidPath+"/finish", body)
		assert.EqualValues(t, difficulty, result["score"])
		assert.Equal(t, []float64{0, 1, 0}[difficulty-1], result["reward"])
		progress := result["progress"].(map[string]any)
		assert.EqualValues(t, difficulty, progress["plays_today"])
		assert.EqualValues(t, 280*difficulty, progress["seconds_today"])
		detail := result["detail"].(map[string]any)
		assert.EqualValues(t, 28, detail["removed"])
		assert.EqualValues(t, len(actions), detail["moves"])
		assert.Equal(t, true, detail["won"])
		assert.Equal(t, result, player.ok(http.MethodPost, pyramidPath+"/finish", body))
	}
	assert.Equal(t, 1.0, player.balance())
	assert.Zero(t, other.balance())
}

func TestPyramidRejectsTooFastAndExpiredReplays(t *testing.T) {
	env := newGameTestEnv(t, gameSetting(pyramidSetting))
	// Both endpoints and all timestamp adjustments use the same virtual clock.
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		for _, expired := range []bool{false, true} {
			start := player.ok(http.MethodPost, pyramidPath+"/start", map[string]int{"difficulty": pyramid.Hard})
			id := start["session_id"]
			game, err := pyramid.New(uint32(start["seed"].(float64)), pyramid.Hard)
			require.NoError(t, err)
			actions := game.Solution()
			body := map[string]any{"session_id": id, "actions": actions}
			if expired {
				ageSession(t, env, id, skillSessionTTL+1)
				player.fails(http.MethodPost, pyramidPath+"/finish", body)
				continue
			}

			// One second of slack accounts for whole-second timestamps.
			earliest := int64((len(actions) - 1) / pyramid.MaxActionsPerSecond)
			ageSession(t, env, id, earliest-1)
			player.fails(http.MethodPost, pyramidPath+"/finish", body)
			current, err := model.GetUserGameSession(player.user.Id, gamePyramid, int(id.(float64)))
			require.NoError(t, err)
			assert.Equal(t, model.GameSessionStatusPlaying, current.Status)
			ageSession(t, env, id, 1)
			result := player.ok(http.MethodPost, pyramidPath+"/finish", body)
			assert.EqualValues(t, earliest, result["progress"].(map[string]any)["seconds_today"])
			assert.Zero(t, result["reward"])
			assert.Equal(t, model.GameRewardLimitedByTime, result["limited_by"])
		}
		assert.Zero(t, player.balance())
	})
}

func TestPyramidRejectsForgedFinishes(t *testing.T) {
	env := newGameTestEnv(t, gameSetting(pyramidSetting))
	player := env.player(0, gameTestIpA)
	start := player.ok(http.MethodPost, pyramidPath+"/start", map[string]int{"difficulty": pyramid.Hard})
	id := start["session_id"]
	game, err := pyramid.New(uint32(start["seed"].(float64)), pyramid.Hard)
	require.NoError(t, err)
	actions := game.Solution()
	ageSession(t, env, id, 600)
	for _, forged := range []any{
		nil, []any{}, "draw", []any{nil},
		actions[:len(actions)-1],
		append(game.Solution(), pyramid.DrawAction()),
		append([]pyramid.Action{pyramid.RemoveKingAction(0)}, actions...),
		json.RawMessage(`[{}` + strings.Repeat(",{}", pyramid.MaxActions) + "]"),
	} {
		player.fails(http.MethodPost, pyramidPath+"/finish", map[string]any{"session_id": id, "actions": forged})
	}
	for _, key := range []string{"difficulty", "seed", "score", "elapsed", "reward"} {
		player.fails(http.MethodPost, pyramidPath+"/finish", map[string]any{"session_id": id, "actions": actions, key: 100})
	}
	player.fails(http.MethodPost, pyramidPath+"/finish", map[string]any{"session_id": id, "actions": strings.Repeat(" ", gameRequestMaxBytes)})
	assert.Zero(t, player.balance())
	result := player.ok(http.MethodPost, pyramidPath+"/finish", map[string]any{"session_id": id, "actions": actions})
	assert.EqualValues(t, pyramid.Hard, result["score"])
	assert.Equal(t, 1.0, player.balance())
}

func TestPyramidActionWireFormat(t *testing.T) {
	for _, raw := range []string{
		`[{"type":"draw","a":0}]`, `[{"type":"recycle","b":null}]`,
		`[{"type":"remove_king"}]`, `[{"type":"remove_king","a":null}]`,
		`[{"type":"pair","a":0}]`, `[{"type":"pair","a":"0","b":1}]`,
		`[{"type":"pair","a":1,"b":1.5}]`, `[{"type":"pair","a":0,"b":null}]`,
		`[{"type":"pair","a":1,"a":0,"b":2}]`, `[{"type":"undo"}]`,
		`[{"type":"remove_king","a":0,"extra":0}]`, `[{"type":"draw"}] []`,
		`[{"type":"draw"}` + strings.Repeat(`,{"type":"draw"}`, pyramid.MaxActions) + "]",
	} {
		_, err := parsePyramidActions([]byte(raw))
		assert.ErrorIs(t, err, pyramid.ErrInvalidReplay)
	}
	actions, err := parsePyramidActions([]byte(`[{"type":"remove_king","a":0},{"b":-2,"a":-1,"type":"pair"},{"type":"draw"},{"type":"recycle"}]`))
	require.NoError(t, err)
	assert.Equal(t, []pyramid.Action{
		pyramid.RemoveKingAction(0), pyramid.PairAction(pyramid.StockSource, pyramid.WasteSource),
		pyramid.DrawAction(), pyramid.RecycleAction(),
	}, actions)
}
