package controller

import (
	"net/http"
	"os"
	"strings"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/spire"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const spirePath = "/api/game/spire"

func spireSetting(s *operation_setting.GameSetting) { s.Spire.Enabled = true }

func TestSpireDisabled(t *testing.T) {
	env := newGameTestEnv(t, gameSetting(nil))
	p := env.player(0, gameTestIpA)
	p.fails(http.MethodGet, spirePath, nil)
	p.fails(http.MethodPost, spirePath+"/start", nil)
	p.fails(http.MethodPost, spirePath+"/finish", nil)
}

func TestGameSpireStartAndDefeat(t *testing.T) {
	env := newGameTestEnv(t, gameSetting(spireSetting))
	p := env.player(0, gameTestIpA)
	info := p.ok(http.MethodGet, spirePath, nil)
	assert.Equal(t, "skill", info["kind"])
	assert.Equal(t, "spire", info["key"])
	start := p.ok(http.MethodPost, spirePath+"/start", nil)
	id := start["session_id"]
	seed := uint32(start["seed"].(float64))
	require.EqualValues(t, seed, sessionSeed(t, env, id))
	ageSession(t, env, id, 360)
	g := spire.New(seed)
	var moves []spire.Action
	for !g.Over() {
		a := spire.Action{Type: "end_turn"}
		require.True(t, g.Apply(a))
		moves = append(moves, a)
	}
	body := map[string]any{"session_id": id, "actions": moves}
	env.player(0, gameTestIpB).fails(http.MethodPost, spirePath+"/finish", body)
	for field, value := range map[string]any{"won": true, "score": 99999, "seed": 1} {
		body[field] = value
		p.fails(http.MethodPost, spirePath+"/finish", body)
		delete(body, field)
	}
	result := p.ok(http.MethodPost, spirePath+"/finish", body)
	assert.Equal(t, false, result["detail"].(map[string]any)["won"])
	assert.EqualValues(t, 0, result["score"])
	assert.EqualValues(t, 0, result["reward"])
	assert.EqualValues(t, 0, result["progress"].(map[string]any)["seconds_today"])
}

func spireWinningRun(t *testing.T) (uint32, []spire.Action) {
	t.Helper()
	data, err := os.ReadFile("../pkg/spire/testdata/golden.json")
	require.NoError(t, err)
	var runs []struct {
		Name    string
		Seed    uint32
		Actions []spire.Action
	}
	require.NoError(t, common.Unmarshal(data, &runs))
	for _, run := range runs {
		if run.Name == "blade" {
			require.Len(t, run.Actions, 72)
			return run.Seed, run.Actions
		}
	}
	t.Fatal("missing blade replay")
	return 0, nil
}

func TestSpireReplayAndIdempotentReward(t *testing.T) {
	env := newGameTestEnv(t, gameSetting(spireSetting))
	p := env.player(0, gameTestIpA)
	seed, moves := spireWinningRun(t)
	s, err := model.CreateGameSession(p.user.Id, gameSpire, seed, "")
	require.NoError(t, err)
	body := map[string]any{"session_id": s.Id, "actions": moves}
	p.fails(http.MethodPost, spirePath+"/finish", body)
	ageSession(t, env, float64(s.Id), 600)
	body["actions"] = moves[:len(moves)-1]
	p.fails(http.MethodPost, spirePath+"/finish", body)
	body["actions"] = append(moves, spire.Action{Type: "end_turn"})
	p.fails(http.MethodPost, spirePath+"/finish", body)
	// First three cards cost one each, and both remaining cards require energy.
	body["actions"] = append([]spire.Action{moves[0], moves[1], moves[2], moves[0]}, moves[3:]...)
	p.fails(http.MethodPost, spirePath+"/finish", body)
	assert.Zero(t, p.balance())
	body["actions"] = moves
	result := p.ok(http.MethodPost, spirePath+"/finish", body)
	assert.Equal(t, true, result["detail"].(map[string]any)["won"])
	assert.EqualValues(t, 1575, result["score"])
	assert.EqualValues(t, 260, result["progress"].(map[string]any)["seconds_today"])
	assert.EqualValues(t, 1, result["reward"])
	assert.Equal(t, result, p.ok(http.MethodPost, spirePath+"/finish", body))
	assert.Equal(t, 1.0, p.balance())
	second, err := model.CreateGameSession(p.user.Id, gameSpire, seed, "")
	require.NoError(t, err)
	ageSession(t, env, float64(second.Id), 600)
	body["session_id"] = second.Id
	assert.EqualValues(t, 0, p.ok(http.MethodPost, spirePath+"/finish", body)["reward"])
	assert.Equal(t, 1.0, p.balance())
}

func TestSpireRejectsMalformedActions(t *testing.T) {
	env := newGameTestEnv(t, gameSetting(spireSetting))
	p := env.player(0, gameTestIpA)
	seed, moves := spireWinningRun(t)
	session, err := model.CreateGameSession(p.user.Id, gameSpire, seed, "")
	require.NoError(t, err)
	ageSession(t, env, float64(session.Id), 400)
	// Replace the opening play of slot 0 in an otherwise winning replay.
	// A decoder accepting absent/null as zero would pay out this run.
	actions := make([]any, len(moves))
	for i, move := range moves {
		actions[i] = move
	}
	body := map[string]any{"session_id": session.Id, "actions": actions}
	for _, first := range []any{
		nil, map[string]any{"type": "play"}, map[string]any{"type": "play", "index": nil},
		map[string]any{"type": "play", "index": 0.5}, map[string]any{"type": "play", "index": -1},
		map[string]any{"type": "play", "index": 5}, map[string]any{"type": "draft", "index": 0},
		map[string]any{"type": "play", "index": 0, "score": 123},
		map[string]any{"type": strings.Repeat("x", spireFinishMaxBytes)},
	} {
		actions[0] = first
		p.fails(http.MethodPost, spirePath+"/finish", body)
	}
	actions[0] = moves[0]
	actions[3] = map[string]any{"type": "end_turn", "index": 0}
	p.fails(http.MethodPost, spirePath+"/finish", body)
	assert.Zero(t, p.balance())
}

func TestSpireBossDefeatKeepsClearedFloorsAndRequiresPlayTime(t *testing.T) {
	env := newGameTestEnv(t, gameSetting(spireSetting))
	p := env.player(0, gameTestIpA)
	seed, winning := spireWinningRun(t)
	session, err := model.CreateGameSession(p.user.Id, gameSpire, seed, "")
	require.NoError(t, err)
	ageSession(t, env, float64(session.Id), 90)
	g := spire.New(seed)
	var actions []spire.Action
	for _, a := range winning {
		if g.Floor == 10 {
			break
		}
		require.True(t, g.Apply(a))
		actions = append(actions, a)
	}
	require.Equal(t, 10, g.Floor)
	for !g.Over() {
		a := spire.Action{Type: "end_turn"}
		require.True(t, g.Apply(a))
		actions = append(actions, a)
	}
	result := p.ok(http.MethodPost, spirePath+"/finish", map[string]any{"session_id": session.Id, "actions": actions})
	detail := result["detail"].(map[string]any)
	assert.Equal(t, false, detail["won"])
	assert.EqualValues(t, 9, detail["cleared"])
	assert.EqualValues(t, 1175, result["score"])
	assert.Equal(t, model.GameRewardLimitedByTime, result["limited_by"])
	assert.EqualValues(t, 1, result["progress"].(map[string]any)["pending_reward"])
	assert.EqualValues(t, 0, result["reward"])
	assert.Zero(t, p.balance())
}
