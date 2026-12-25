package controller

import (
	"net/http"
	"os"
	"strings"
	"testing"
	"testing/synctest"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/hex2048"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const hex2048Path = "/api/game/hex2048"

func hex2048Setting() *operation_setting.GameSetting {
	return gameSetting(func(s *operation_setting.GameSetting) {
		s.Hex2048.Enabled = true
	})
}

func TestHex2048Disabled(t *testing.T) {
	env := newGameTestEnv(t, gameSetting(nil))
	player := env.player(0, gameTestIpA)
	player.fails(http.MethodGet, hex2048Path, nil)
	player.fails(http.MethodPost, hex2048Path+"/start", nil)
	player.fails(http.MethodPost, hex2048Path+"/finish", nil)
}

func TestHex2048TurnstileUsesServerGame(t *testing.T) {
	setting := hex2048Setting()
	setting.PlayTurnstileEnabled = true
	setting.PlayTurnstileExemptGames = []string{"2048"}
	previous := common.TurnstileCheckEnabled
	common.TurnstileCheckEnabled = true
	t.Cleanup(func() { common.TurnstileCheckEnabled = previous })
	env := newGameTestEnv(t, setting)
	player := env.player(0, gameTestIpA)
	info := player.ok(http.MethodGet, hex2048Path, nil)
	assert.Equal(t, true, info["play_turnstile"].(map[string]any)["required"])
	player.fails(http.MethodPost, hex2048Path+"/start?game=2048", nil)
	session, err := model.GetPlayingGameSession(player.user.Id, gameHex2048)
	require.NoError(t, err)
	assert.Nil(t, session)
}

func TestHex2048StartAndEarlyFinish(t *testing.T) {
	env := newGameTestEnv(t, hex2048Setting())
	player := env.player(0, gameTestIpA)
	info := player.ok(http.MethodGet, hex2048Path, nil)
	assert.Equal(t, "skill", info["kind"])
	assert.Equal(t, "hex2048", info["key"])
	assert.EqualValues(t, 180, info["rule"].(map[string]any)["min_seconds_per_coin"])

	start := player.ok(http.MethodPost, hex2048Path+"/start", nil)
	id := start["session_id"]
	seed := uint32(start["seed"].(float64))
	require.EqualValues(t, seed, sessionSeed(t, env, id))
	ageSession(t, env, id, 600)
	local := hex2048.New(seed)
	var moves strings.Builder
	for _, code := range "012345012345" {
		if local.Move(hex2048.Direction(code - '0')) {
			moves.WriteRune(code)
		}
	}
	body := map[string]any{
		"session_id": id, "moves": moves.String(), "seed": seed + 1,
		"score": 999999, "reward": 1, "seconds": 600, "over": true,
	}
	env.player(0, gameTestIpB).fails(http.MethodPost, hex2048Path+"/finish", body)
	result := player.ok(http.MethodPost, hex2048Path+"/finish", body)
	assert.EqualValues(t, local.Score, result["score"])
	assert.Equal(t, map[string]any{
		"max_tile": float64(local.MaxTile()), "moves": float64(local.Moves), "over": false,
	}, result["detail"])
	assert.EqualValues(t, local.Moves*5, result["progress"].(map[string]any)["seconds_today"])
	assert.EqualValues(t, 0, result["reward"])
	assert.Zero(t, player.balance())
}

func TestHex2048RejectsInvalidReplay(t *testing.T) {
	env := newGameTestEnv(t, hex2048Setting())
	player := env.player(0, gameTestIpA)
	// Seed 1 starts against the right edge. Leave enough time that the
	// maximum-length check cannot pass just because the speed cap fired.
	session, err := model.CreateGameSession(player.user.Id, gameHex2048, 1, "")
	require.NoError(t, err)
	id := session.Id
	require.NoError(t, env.db.Model(session).Update("created_at", session.CreatedAt-4500).Error)
	player.fails(http.MethodPost, hex2048Path+"/finish", map[string]any{"session_id": id})
	for _, moves := range []any{nil, "", "3", "30", 0, []int{0}, "1-1", "6", "05x", "３", strings.Repeat("0", hex2048.MaxMoves+1)} {
		player.fails(http.MethodPost, hex2048Path+"/finish", map[string]any{"session_id": id, "moves": moves})
	}
	player.fails(http.MethodPost, hex2048Path+"/finish", map[string]any{
		"session_id": id, "moves": "0", "padding": strings.Repeat("x", hex2048FinishMaxBytes),
	})
	// Invalid submissions must leave both the session and the reward clock untouched.
	active, err := model.GetPlayingGameSession(player.user.Id, gameHex2048)
	require.NoError(t, err)
	require.NotNil(t, active)
	assert.Equal(t, id, active.Id)
	result := player.ok(http.MethodPost, hex2048Path+"/finish", map[string]any{"session_id": id, "moves": "0"})
	assert.EqualValues(t, 0, result["score"])
	assert.EqualValues(t, 5, result["progress"].(map[string]any)["seconds_today"])
}

func TestHex2048ExpiredAndSupersededSessions(t *testing.T) {
	env := newGameTestEnv(t, hex2048Setting())
	player := env.player(0, gameTestIpA)
	first := player.ok(http.MethodPost, hex2048Path+"/start", nil)
	second := player.ok(http.MethodPost, hex2048Path+"/start", nil)
	ageSession(t, env, second["session_id"], skillSessionTTL+1)
	for _, id := range []any{first["session_id"], second["session_id"]} {
		player.fails(http.MethodPost, hex2048Path+"/finish", map[string]any{"session_id": id, "moves": "012"})
	}
}

func TestHex2048ReplaySpeedRewardsAndIdempotence(t *testing.T) {
	env := newGameTestEnv(t, hex2048Setting())
	data, err := os.ReadFile("../pkg/hex2048/testdata/golden.json")
	require.NoError(t, err)
	var games []struct {
		Name  string
		Seed  uint32
		Moves string
	}
	require.NoError(t, common.Unmarshal(data, &games))
	var seed uint32
	var moves string
	for _, game := range games {
		if game.Name == "full-game" {
			seed, moves = game.Seed, game.Moves
		}
	}
	require.Len(t, moves, 321)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		session, err := model.CreateGameSession(player.user.Id, gameHex2048, seed, "")
		require.NoError(t, err)
		body := map[string]any{
			"session_id": session.Id, "moves": moves,
			"seed": 42, "score": 999999, "reward": 9, "max_tile": 65536, "seconds": 3600,
		}
		// At 24 seconds the two-second grace allows exactly 312 moves. The
		// same 321-move game becomes admissible at the next virtual second.
		time.Sleep(24 * time.Second)
		player.fails(http.MethodPost, hex2048Path+"/finish", body)
		time.Sleep(time.Second)
		body["moves"] = moves + "0"
		player.fails(http.MethodPost, hex2048Path+"/finish", body)
		body["moves"] = moves
		short := player.ok(http.MethodPost, hex2048Path+"/finish", body)
		assert.Equal(t, model.GameRewardLimitedByTime, short["limited_by"])
		progress := short["progress"].(map[string]any)
		assert.EqualValues(t, 25, progress["seconds_today"])
		assert.EqualValues(t, 1, progress["pending_reward"])
		assert.Zero(t, player.balance())

		for _, reward := range []int{1, 0} {
			session, err := model.CreateGameSession(player.user.Id, gameHex2048, seed, "")
			require.NoError(t, err)
			// Reach exactly 180 cumulative seconds, then try to claim again.
			time.Sleep(155 * time.Second)
			body["session_id"] = session.Id
			result := player.ok(http.MethodPost, hex2048Path+"/finish", body)
			assert.EqualValues(t, 3872, result["score"])
			assert.EqualValues(t, 3872, result["best_score"])
			assert.Equal(t, map[string]any{"max_tile": 256.0, "moves": 321.0, "over": true}, result["detail"])
			assert.EqualValues(t, reward, result["reward"])
			assert.Equal(t, result, player.ok(http.MethodPost, hex2048Path+"/finish", body))
			assert.Equal(t, result, player.ok(http.MethodPost, hex2048Path+"/finish", map[string]any{
				"session_id": session.Id, "moves": "0",
			}))
			assert.Equal(t, 1.0, player.balance())
		}
	})
}
