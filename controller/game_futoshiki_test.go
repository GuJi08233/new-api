package controller

import (
	"encoding/json"
	"fmt"
	"net/http"
	"slices"
	"strings"
	"sync"
	"testing"
	"testing/synctest"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/futoshiki"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const futoshikiPath = "/api/game/futoshiki"

func futoshikiEnv(t *testing.T) *gameTestEnv {
	t.Helper()
	require.NoError(t, i18n.Init())
	return newGameTestEnv(t, gameSetting(func(s *operation_setting.GameSetting) {
		s.Futoshiki.Enabled = true
	}))
}

func futoshikiRound(t *testing.T, player *gamePlayer, difficulty int) (*model.GameSession, futoshiki.Puzzle, []int) {
	t.Helper()
	view := player.ok(http.MethodPost, futoshikiPath+"/start", map[string]any{"difficulty": difficulty})
	id := int(view["session_id"].(float64))
	session, err := model.GetUserGameSession(player.user.Id, gameFutoshiki, id)
	require.NoError(t, err)
	p, solution, err := futoshiki.Generate(difficulty, uint32(session.Seed))
	require.NoError(t, err)
	return session, p, solution
}

func TestFutoshikiDisabled(t *testing.T) {
	require.NoError(t, i18n.Init())
	player := newGameTestEnv(t, gameSetting(nil)).player(0, gameTestIpA)
	player.fails(http.MethodGet, futoshikiPath, nil)
	player.fails(http.MethodGet, futoshikiPath+"/state", nil)
	player.fails(http.MethodPost, futoshikiPath+"/start", map[string]int{"difficulty": 1})
	message := player.fails(http.MethodPost, futoshikiPath+"/finish", nil)
	assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGamePlayDisabled), message)
}

func TestFutoshikiStartAndRestoreExposeOnlyPublicClues(t *testing.T) {
	player := futoshikiEnv(t).player(0, gameTestIpA)
	info := player.ok(http.MethodGet, futoshikiPath, nil)
	assert.Equal(t, "skill", info["kind"])
	assert.Len(t, info["levels"], 3)
	assert.EqualValues(t, 180, info["rule"].(map[string]any)["min_seconds_per_coin"])
	assert.Nil(t, player.ok(http.MethodGet, futoshikiPath+"/state", nil)["session"])
	for _, invalid := range []any{nil, 0, 4, 1.5, "1", true} {
		player.fails(http.MethodPost, futoshikiPath+"/start", map[string]any{"difficulty": invalid})
	}
	player.fails(http.MethodPost, futoshikiPath+"/start", map[string]any{"difficulty": 1, "extra": strings.Repeat("x", gameRequestMaxBytes)})
	readPublic := func(method, path string, body any) map[string]any {
		t.Helper()
		recorder := player.send(method, futoshikiPath+path, body)
		require.Equal(t, "no-store", recorder.Header().Get("Cache-Control"))
		var envelope map[string]any
		require.NoError(t, common.Unmarshal(recorder.Body.Bytes(), &envelope))
		require.Equal(t, map[string]any{"success": true, "message": "", "data": envelope["data"]}, envelope)
		return envelope["data"].(map[string]any)
	}
	for d := 1; d <= 3; d++ {
		view := readPublic(http.MethodPost, "/start", map[string]int{"difficulty": d})
		id := int(view["session_id"].(float64))
		session, err := model.GetUserGameSession(player.user.Id, gameFutoshiki, id)
		require.NoError(t, err)
		p, solution, err := futoshiki.Generate(d, uint32(session.Seed))
		require.NoError(t, err)
		givens := make([]any, len(p.Givens))
		require.Contains(t, p.Givens, 0)
		for i, given := range p.Givens {
			givens[i] = float64(given)
		}
		edges := make([]any, len(p.Inequalities))
		for i, e := range p.Inequalities {
			edges[i] = map[string]any{"cell": float64(e.Cell), "op": e.Op}
		}
		expected := map[string]any{"difficulty": float64(d), "size": float64(p.Size), "givens": givens, "inequalities": edges}
		var stored map[string]any
		require.NoError(t, common.UnmarshalJsonStr(session.State, &stored))
		started := stored["started_at_ns"]
		delete(stored, "started_at_ns")
		assert.Equal(t, expected, stored)

		// Even unexpected private metadata in a stored round or an individual
		// clue must never be reflected by the recovery endpoint.
		stored["started_at_ns"] = started
		stored["seed"], stored["solution"] = session.Seed, solution
		stored["inequalities"].([]any)[0].(map[string]any)["solution"] = solution
		data, err := common.Marshal(stored)
		require.NoError(t, err)
		require.NoError(t, model.DB.Model(session).Update("state", string(data)).Error)
		state := readPublic(http.MethodGet, "/state", nil)
		require.Len(t, state, 1)
		expected["session_id"] = float64(id)
		expected["started_at"] = float64(session.CreatedAt)
		for _, data := range []map[string]any{view, state["session"].(map[string]any)} {
			require.IsType(t, float64(0), data["elapsed"])
			expected["elapsed"] = data["elapsed"]
			assert.Equal(t, expected, data, "no seed, solution or extra fields, even inside clues")
		}
	}
}

func TestFutoshikiFinishChecksPublicCluesAndAcceptsAlternateSolution(t *testing.T) {
	env := futoshikiEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		// This stored puzzle deliberately has several solutions, independent
		// of the puzzle the current generator would create from seed 42.
		p := futoshiki.Puzzle{Difficulty: 1, Size: 4, Givens: make([]int, 16), Inequalities: []futoshiki.Inequality{
			{Cell: 0, Op: "<"}, {Cell: 0, Op: "^"},
		}}
		p.Givens[15] = 3
		state, err := common.Marshal(p)
		require.NoError(t, err)
		session, err := model.CreateGameSession(player.user.Id, gameFutoshiki, 42, string(state))
		require.NoError(t, err)
		time.Sleep(200 * time.Second)
		for name, grid := range map[string][]int{
			"edited given": {1, 3, 2, 4, 3, 2, 4, 1, 2, 4, 1, 3, 4, 1, 3, 2},
			"horizontal":   {2, 1, 3, 4, 3, 2, 4, 1, 4, 3, 1, 2, 1, 4, 2, 3},
			"vertical":     {2, 3, 4, 1, 1, 2, 3, 4, 3, 4, 1, 2, 4, 1, 2, 3},
			"duplicates":   {1, 2, 3, 4, 2, 3, 4, 1, 2, 3, 4, 1, 4, 1, 2, 3},
		} {
			message := player.fails(http.MethodPost, futoshikiPath+"/finish", map[string]any{"session_id": session.Id, "difficulty": 1, "grid": grid})
			assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameReplayInvalid), message, name)
		}
		answer := map[string]any{"session_id": session.Id, "difficulty": 1, "size": 4, "grid": []int{1, 4, 3, 2, 4, 3, 2, 1, 3, 2, 1, 4, 2, 1, 4, 3}}
		result := player.ok(http.MethodPost, futoshikiPath+"/finish", answer)
		assert.EqualValues(t, 1, result["score"])
		assert.Zero(t, result["reward"])
		answer["grid"] = []int{1, 2, 3, 4, 2, 3, 4, 1, 3, 4, 1, 2, 4, 1, 2, 3}
		assert.Equal(t, result, player.ok(http.MethodPost, futoshikiPath+"/finish", answer))
	})
}

func TestFutoshikiFinishRejectsMalformedSubmissions(t *testing.T) {
	env := futoshikiEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		session, p, solution := futoshikiRound(t, player, 2)
		time.Sleep(180 * time.Second)
		edited := func(value any) []any {
			grid := make([]any, len(solution))
			for i, digit := range solution {
				grid[i] = digit
			}
			grid[slices.Index(p.Givens, 0)] = value
			return grid
		}
		// The wire grid is a single row-major array, never an array of rows.
		for _, grid := range []any{
			nil, solution[1:], append(slices.Clone(solution), 1),
			edited(nil), edited(0), edited(-1), edited(6), edited(2.5), edited("2"),
			edited([]int{1}), [][]int{solution[:5], nil, solution[10:15], solution[15:20], solution[20:]},
			[][]int{solution[:4], solution[4:10], solution[10:15], solution[15:20], solution[20:]},
		} {
			message := player.fails(http.MethodPost, futoshikiPath+"/finish", map[string]any{"session_id": session.Id, "difficulty": 2, "grid": grid})
			assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameReplayInvalid), message)
		}
		// Exercise the envelope in a new rate-limit window so every case
		// reaches the handler, including the oversized request.
		time.Sleep(61 * time.Second)
		for _, change := range []struct {
			key   string
			value any
		}{
			{"session_id", 0}, {"difficulty", nil}, {"difficulty", 3}, {"size", 6}, {"size", nil}, {"size", "5"},
			{"givens", nil}, {"inequalities", []int{}}, {"padding", strings.Repeat(" ", gameRequestMaxBytes)},
		} {
			body := map[string]any{"session_id": session.Id, "difficulty": 2, "grid": solution}
			body[change.key] = change.value
			message := player.fails(http.MethodPost, futoshikiPath+"/finish", body)
			assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameReplayInvalid), message)
		}
		_, otherSize, err := futoshiki.Generate(3, 42)
		require.NoError(t, err)
		player.fails(http.MethodPost, futoshikiPath+"/finish", map[string]any{"session_id": session.Id, "difficulty": 3, "size": 6, "grid": otherSize})
		assert.Zero(t, player.balance())
		assert.NotNil(t, player.ok(http.MethodGet, futoshikiPath+"/state", nil)["session"])
	})
}

func TestFutoshikiFinishIsIdempotentAndHonorsDailyLimit(t *testing.T) {
	env := futoshikiEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		other := env.player(0, gameTestIpB)
		session, _, solution := futoshikiRound(t, player, 3)
		time.Sleep(180 * time.Second)
		body := map[string]any{"session_id": session.Id, "difficulty": 3, "grid": solution, "score": 99}
		message := other.fails(http.MethodPost, futoshikiPath+"/finish", body)
		assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameSessionNotFound), message)
		result := player.ok(http.MethodPost, futoshikiPath+"/finish", body)
		assert.EqualValues(t, 3, result["score"])
		assert.EqualValues(t, 1, result["reward"])
		assert.EqualValues(t, 180, result["progress"].(map[string]any)["seconds_today"])
		assert.Equal(t, result, player.ok(http.MethodPost, futoshikiPath+"/finish", body))
		body["grid"] = make([]int, 36)
		player.fails(http.MethodPost, futoshikiPath+"/finish", body)
		assert.Nil(t, player.ok(http.MethodGet, futoshikiPath+"/state", nil)["session"])
		second, p, next := futoshikiRound(t, player, 2)
		time.Sleep(600 * time.Second)
		again := player.ok(http.MethodPost, futoshikiPath+"/finish", map[string]any{"session_id": second.Id, "difficulty": 2, "grid": next})
		assert.Zero(t, again["reward"])
		progress := again["progress"].(map[string]any)
		assert.EqualValues(t, 2, progress["plays_today"])
		blanks := 0
		for _, v := range p.Givens {
			if v == 0 {
				blanks++
			}
		}
		assert.EqualValues(t, 180+15*blanks, progress["seconds_today"])
		assert.Equal(t, 1.0, player.balance())
		sameIP := env.player(0, gameTestIpA)
		shared, _, grid := futoshikiRound(t, sameIP, 2)
		time.Sleep(180 * time.Second)
		limited := sameIP.ok(http.MethodPost, futoshikiPath+"/finish", map[string]any{"session_id": shared.Id, "difficulty": 2, "grid": grid})
		assert.Equal(t, model.GameRewardLimitedByIp, limited["limited_by"])
		assert.Zero(t, limited["reward"])
		assert.Zero(t, sameIP.balance())
	})
}

func TestFutoshikiFinishRejectsTooFastExpiredAndSuperseded(t *testing.T) {
	env := futoshikiEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		// The start is deliberately near the end of a wall-clock second.
		time.Sleep(900 * time.Millisecond)
		for _, tc := range []struct {
			level int
			after time.Duration
		}{
			{1, 0}, {2, 0}, {3, 0},
			{1, time.Nanosecond}, {2, time.Nanosecond}, {3, time.Nanosecond},
		} {
			d := tc.level
			session, p, solution := futoshikiRound(t, player, d)
			body := map[string]any{"session_id": session.Id, "difficulty": d, "grid": solution, "elapsed": 999}
			blanks := 0
			for _, v := range p.Givens {
				if v == 0 {
					blanks++
				}
			}
			wait := (blanks + 1) / 2
			time.Sleep(time.Duration(wait-1) * time.Second)
			message := player.fails(http.MethodPost, futoshikiPath+"/finish", body)
			assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameReplayInvalid), message)
			time.Sleep(time.Second - time.Nanosecond)
			message = player.fails(http.MethodPost, futoshikiPath+"/finish", body)
			assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameReplayInvalid), message)
			state := player.ok(http.MethodGet, futoshikiPath+"/state", nil)["session"].(map[string]any)
			assert.EqualValues(t, wait-1, state["elapsed"])
			// Accept exactly at the threshold and just after it.
			time.Sleep(time.Nanosecond + tc.after)
			result := player.ok(http.MethodPost, futoshikiPath+"/finish", body)
			assert.EqualValues(t, d, result["score"])
			assert.Zero(t, result["reward"])
		}
		assert.Zero(t, player.balance())
		// Use a fresh player so the previous player's pending reward cannot
		// be paid by the long round at the expiry boundary.
		player = env.player(0, gameTestIpB)
		atLimit, _, grid := futoshikiRound(t, player, 1)
		time.Sleep(skillSessionTTL * time.Second)
		player.ok(http.MethodPost, futoshikiPath+"/finish", map[string]any{"session_id": atLimit.Id, "difficulty": 1, "grid": grid})
		old, _, first := futoshikiRound(t, player, 1)
		expired, _, solution := futoshikiRound(t, player, 1)
		time.Sleep(skillSessionTTL * time.Second)
		message := player.fails(http.MethodPost, futoshikiPath+"/finish", map[string]any{"session_id": old.Id, "difficulty": 1, "grid": first})
		assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameSessionNotFound), message)
		assert.NotNil(t, player.ok(http.MethodGet, futoshikiPath+"/state", nil)["session"])
		time.Sleep(time.Nanosecond)
		assert.Nil(t, player.ok(http.MethodGet, futoshikiPath+"/state", nil)["session"])
		message = player.fails(http.MethodPost, futoshikiPath+"/finish", map[string]any{"session_id": expired.Id, "difficulty": 1, "grid": solution})
		assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameSessionExpired), message)
		assert.Zero(t, player.balance())
	})
}

func TestFutoshikiRejectsAmbiguousAndUnstartedRounds(t *testing.T) {
	env := futoshikiEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		_, grid, err := futoshiki.Generate(1, 42)
		require.NoError(t, err)
		message := player.fails(http.MethodPost, futoshikiPath+"/finish", map[string]any{"session_id": 1, "difficulty": 1, "grid": grid})
		assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameSessionNotFound), message)
		player.fails(http.MethodPost, futoshikiPath+"/start", json.RawMessage(`{"difficulty":1,"difficulty":2}`))

		session, _, solution := futoshikiRound(t, player, 2)
		time.Sleep(180 * time.Second)
		digits, err := common.Marshal(solution)
		require.NoError(t, err)
		for _, extra := range []string{
			`"Grid":[` + strings.Repeat("null,", 24) + "null]",
			`"difficulty":null`, `"session_id":null`, `"size":6,"size":5`,
		} {
			body := fmt.Sprintf(`{"session_id":%d,"difficulty":2,"grid":%s,%s}`, session.Id, digits, extra)
			message := player.fails(http.MethodPost, futoshikiPath+"/finish", json.RawMessage(body))
			assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameReplayInvalid), message)
		}
		assert.Zero(t, player.balance())
		assert.NotNil(t, player.ok(http.MethodGet, futoshikiPath+"/state", nil)["session"])
	})
}

func TestFutoshikiRewardCountsOnlyCompletedSeconds(t *testing.T) {
	env := futoshikiEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		time.Sleep(750 * time.Millisecond)
		session, _, solution := futoshikiRound(t, player, 2)
		time.Sleep(180*time.Second - time.Nanosecond)
		body := map[string]any{"session_id": session.Id, "difficulty": 2, "grid": solution}
		result := player.ok(http.MethodPost, futoshikiPath+"/finish", body)
		assert.Zero(t, result["reward"])
		assert.Equal(t, model.GameRewardLimitedByTime, result["limited_by"])
		progress := result["progress"].(map[string]any)
		assert.EqualValues(t, 179, progress["seconds_today"])
		assert.EqualValues(t, 1, progress["pending_reward"])
		time.Sleep(time.Second)
		assert.Equal(t, result, player.ok(http.MethodPost, futoshikiPath+"/finish", body))
		assert.Zero(t, player.balance())

		next, _, grid := futoshikiRound(t, player, 1)
		time.Sleep(6 * time.Second)
		paid := player.ok(http.MethodPost, futoshikiPath+"/finish", map[string]any{"session_id": next.Id, "difficulty": 1, "grid": grid})
		assert.EqualValues(t, 1, paid["reward"])
		assert.Zero(t, paid["progress"].(map[string]any)["pending_reward"])
		assert.Equal(t, 1.0, player.balance())
	})
}

func TestFutoshikiConcurrentFinishCreditsOnlyOnce(t *testing.T) {
	env := futoshikiEnv(t)
	// SQLite serializes writes. Queue the transactions on one connection
	// while racing the two authenticated requests through the real router.
	db, err := env.db.DB()
	require.NoError(t, err)
	db.SetMaxOpenConns(1)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		session, _, solution := futoshikiRound(t, player, 3)
		time.Sleep(180 * time.Second)
		body := map[string]any{"session_id": session.Id, "difficulty": 3, "grid": solution}
		var responses [2]map[string]any
		var wg sync.WaitGroup
		start := make(chan struct{})
		for i := range responses {
			wg.Go(func() {
				<-start
				responses[i] = player.call(http.MethodPost, futoshikiPath+"/finish", body)
			})
		}
		close(start)
		wg.Wait()
		require.Equal(t, true, responses[0]["success"])
		require.Equal(t, responses[0], responses[1])
		result := responses[0]["data"].(map[string]any)
		assert.EqualValues(t, 1, result["reward"])
		progress := result["progress"].(map[string]any)
		assert.EqualValues(t, 1, progress["plays_today"])
		assert.EqualValues(t, 1, progress["rewards_today"])
		assert.EqualValues(t, 180, progress["seconds_today"])
		assert.Equal(t, 1.0, player.balance())
		var entries int64
		require.NoError(t, env.db.Model(&model.GameCoinLog{}).Where("user_id = ? AND type = ?", player.user.Id, model.GameCoinLogTypeGameReward).Count(&entries).Error)
		assert.EqualValues(t, 1, entries)
	})
}
