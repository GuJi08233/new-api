package controller

import (
	"net/http"
	"testing"
	"testing/synctest"

	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/colorlines"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const colorLinesPath = "/api/game/colorlines"

func colorLinesSetting() *operation_setting.GameSetting {
	return gameSetting(func(s *operation_setting.GameSetting) {
		s.ColorLines.Enabled = true
	})
}

func firstColorLinesMove(game *colorlines.Game) (int, int, bool) {
	for from, color := range game.Board {
		if color == 0 {
			continue
		}
		for to, value := range game.Board {
			if value == 0 && colorlines.Reachable(game.Board, from, to) {
				return from, to, true
			}
		}
	}
	return 0, 0, false
}

func firstBlockedColorLinesMove(game *colorlines.Game) (int, int, bool) {
	for from, color := range game.Board {
		if color == 0 {
			continue
		}
		for to, value := range game.Board {
			if value == 0 && !colorlines.Reachable(game.Board, from, to) {
				return from, to, true
			}
		}
	}
	return 0, 0, false
}

func colorLinesPrefix(game *colorlines.Game, count int) []colorlines.Move {
	moves := make([]colorlines.Move, 0, count)
	for len(moves) < count {
		found := false
		for from, color := range game.Board {
			if color == 0 {
				continue
			}
			for to, value := range game.Board {
				if value != 0 || !colorlines.Reachable(game.Board, from, to) {
					continue
				}
				moves = append(moves, colorlines.Move{From: from, To: to})
				if !game.Place(from, to) {
					return nil
				}
				found = true
				break
			}
			if found {
				break
			}
		}
		if !found {
			return nil
		}
	}
	return moves
}

func TestColorLinesDisabled(t *testing.T) {
	env := newGameTestEnv(t, gameSetting(nil))
	player := env.player(0, gameTestIpA)
	player.fails(http.MethodGet, colorLinesPath, nil)
	player.fails(http.MethodPost, colorLinesPath+"/start", nil)
	player.fails(http.MethodPost, colorLinesPath+"/finish", nil)
}

func TestColorLinesStartReplayAndIdempotence(t *testing.T) {
	env := newGameTestEnv(t, colorLinesSetting())
	player := env.player(0, gameTestIpA)
	info := player.ok(http.MethodGet, colorLinesPath, nil)
	assert.Equal(t, "skill", info["kind"])
	assert.Equal(t, "colorlines", info["key"])
	start := player.ok(http.MethodPost, colorLinesPath+"/start", nil)
	id := start["session_id"]
	seed := uint32(start["seed"].(float64))
	assert.EqualValues(t, seed, sessionSeed(t, env, id))
	local := colorlines.New(seed)
	from, to, ok := firstColorLinesMove(local)
	require.True(t, ok)
	require.True(t, local.Place(from, to))
	ageSession(t, env, id, 20)
	body := map[string]any{"session_id": id, "moves": [][]int{{from, to}}, "score": 999999}
	result := player.ok(http.MethodPost, colorLinesPath+"/finish", body)
	assert.EqualValues(t, local.Score, result["score"])
	assert.EqualValues(t, 1, result["detail"].(map[string]any)["moves"])
	assert.Equal(t, result, player.ok(http.MethodPost, colorLinesPath+"/finish", body))
}

func TestColorLinesRejectsMalformedAndFastReplays(t *testing.T) {
	env := newGameTestEnv(t, colorLinesSetting())
	player := env.player(0, gameTestIpA)
	start := player.ok(http.MethodPost, colorLinesPath+"/start", nil)
	id := start["session_id"]
	ageSession(t, env, id, 3000)
	for _, moves := range []any{
		nil,
		"bad",
		[]any{[]any{0}},
		[]any{[]any{nil, 1}},
		[]any{[]any{0, 1, 2}},
		[]any{[]any{0, 0}},
	} {
		player.fails(http.MethodPost, colorLinesPath+"/finish", map[string]any{"session_id": id, "moves": moves})
	}
	// This move list exceeds the replay maximum even after the long wait.
	moves := make([][]int, colorlines.MaxMoves+1)
	for i := range moves {
		moves[i] = []int{0, 1}
	}
	player.fails(http.MethodPost, colorLinesPath+"/finish", map[string]any{"session_id": id, "moves": moves})

	// A fresh session accepts an empty legal prefix, while a forged out-of-range
	// pair is rejected by the deterministic server replay.
	fresh := player.ok(http.MethodPost, colorLinesPath+"/start", nil)
	freshID := fresh["session_id"]
	ageSession(t, env, freshID, 10)
	player.fails(http.MethodPost, colorLinesPath+"/finish", map[string]any{"session_id": freshID, "moves": [][]int{{-1, 0}}})
	settled := player.ok(http.MethodPost, colorLinesPath+"/finish", map[string]any{"session_id": freshID, "moves": [][]int{}})
	assert.Equal(t, settled, player.ok(http.MethodPost, colorLinesPath+"/finish", map[string]any{"session_id": freshID, "moves": [][]int{}}))
	_, err := model.GetUserGameSession(player.user.Id, gameColorLines, int(freshID.(float64)))
	require.NoError(t, err)
}

func TestColorLinesRejectsWallMovesAndTooFastLegalPrefixes(t *testing.T) {
	env := newGameTestEnv(t, colorLinesSetting())
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)

		start := player.ok(http.MethodPost, colorLinesPath+"/start", nil)
		seed := uint32(start["seed"].(float64))
		local := colorlines.New(seed)
		moves := colorLinesPrefix(local, colorlines.MaxMovesPerSecond*2+1)
		require.Len(t, moves, colorlines.MaxMovesPerSecond*2+1)
		wireMoves := make([][]int, len(moves))
		for i, move := range moves {
			wireMoves[i] = []int{move.From, move.To}
		}
		ageSession(t, env, start["session_id"], 0)
		player.fails(http.MethodPost, colorLinesPath+"/finish", map[string]any{
			"session_id": start["session_id"], "moves": wireMoves,
		})
		ageSession(t, env, start["session_id"], 3)
		player.ok(http.MethodPost, colorLinesPath+"/finish", map[string]any{
			"session_id": start["session_id"], "moves": wireMoves,
		})

		blockedSession, err := model.CreateGameSession(player.user.Id, gameColorLines, 1, "")
		require.NoError(t, err)
		blockedGame := colorlines.New(1)
		blockedPrefix := make([]colorlines.Move, 0, 32)
		for len(blockedPrefix) < cap(blockedPrefix) {
			if _, _, ok := firstBlockedColorLinesMove(blockedGame); ok {
				break
			}
			next := colorLinesPrefix(blockedGame, 1)
			require.Len(t, next, 1)
			blockedPrefix = append(blockedPrefix, next[0])
		}
		from, to, ok := firstBlockedColorLinesMove(blockedGame)
		require.True(t, ok)
		blockedWireMoves := make([][]int, 0, len(blockedPrefix)+1)
		for _, move := range blockedPrefix {
			blockedWireMoves = append(blockedWireMoves, []int{move.From, move.To})
		}
		blockedWireMoves = append(blockedWireMoves, []int{from, to})
		require.NoError(t, env.db.Model(blockedSession).Update("created_at", blockedSession.CreatedAt-60).Error)
		player.fails(http.MethodPost, colorLinesPath+"/finish", map[string]any{
			"session_id": blockedSession.Id, "moves": blockedWireMoves,
		})
	})
}
