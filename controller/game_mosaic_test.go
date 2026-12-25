package controller

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"slices"
	"strconv"
	"strings"
	"sync"
	"testing"
	"testing/synctest"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/mosaic"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const mosaicPath = "/api/game/mosaic"

func mosaicEnv(t *testing.T) *gameTestEnv {
	t.Helper()
	require.NoError(t, i18n.Init())
	return newGameTestEnv(t, gameSetting(func(s *operation_setting.GameSetting) {
		s.Mosaic.Enabled = true
	}))
}

func mosaicRound(t *testing.T, player *gamePlayer, difficulty int) (*model.GameSession, mosaic.Puzzle, []int) {
	t.Helper()
	view := player.ok(http.MethodPost, mosaicPath+"/start", map[string]any{"difficulty": difficulty})
	id := int(view["session_id"].(float64))
	session, err := model.GetUserGameSession(player.user.Id, gameMosaic, id)
	require.NoError(t, err)
	p, solution, err := mosaic.Generate(difficulty, uint32(session.Seed))
	require.NoError(t, err)
	return session, p, solution
}

func TestMosaicDisabled(t *testing.T) {
	require.NoError(t, i18n.Init())
	player := newGameTestEnv(t, gameSetting(nil)).player(0, gameTestIpA)
	player.fails(http.MethodGet, mosaicPath, nil)
	player.fails(http.MethodGet, mosaicPath+"/state", nil)
	player.fails(http.MethodPost, mosaicPath+"/start", map[string]int{"difficulty": 1})
	message := player.fails(http.MethodPost, mosaicPath+"/finish", nil)
	assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGamePlayDisabled), message)
}

func TestMosaicStartAndRestoreExposeOnlyPublicClues(t *testing.T) {
	player := mosaicEnv(t).player(0, gameTestIpA)
	info := player.ok(http.MethodGet, mosaicPath, nil)
	assert.Equal(t, "skill", info["kind"])
	assert.Len(t, info["levels"], 3)
	assert.EqualValues(t, 180, info["rule"].(map[string]any)["min_seconds_per_coin"])
	assert.Nil(t, player.ok(http.MethodGet, mosaicPath+"/state", nil)["session"])
	for _, invalid := range []any{nil, 0, 4, 1.5, "1", true} {
		player.fails(http.MethodPost, mosaicPath+"/start", map[string]any{"difficulty": invalid})
	}
	player.fails(http.MethodPost, mosaicPath+"/start", map[string]any{"difficulty": 1, "extra": strings.Repeat("x", gameRequestMaxBytes)})
	readPublic := func(method, path string, body any) map[string]any {
		t.Helper()
		recorder := player.send(method, mosaicPath+path, body)
		require.Equal(t, "no-store", recorder.Header().Get("Cache-Control"))
		var envelope map[string]any
		require.NoError(t, common.Unmarshal(recorder.Body.Bytes(), &envelope))
		require.Equal(t, map[string]any{"success": true, "message": "", "data": envelope["data"]}, envelope)
		return envelope["data"].(map[string]any)
	}
	for d := 1; d <= 3; d++ {
		view := readPublic(http.MethodPost, "/start", map[string]int{"difficulty": d})
		id := int(view["session_id"].(float64))
		session, err := model.GetUserGameSession(player.user.Id, gameMosaic, id)
		require.NoError(t, err)
		p, solution, err := mosaic.Generate(d, uint32(session.Seed))
		require.NoError(t, err)
		clues := make([]any, len(p.Clues))
		for i, clue := range p.Clues {
			clues[i] = float64(clue)
		}
		expected := map[string]any{"difficulty": float64(d), "size": float64(p.Size), "clues": clues}
		var stored map[string]any
		require.NoError(t, common.UnmarshalJsonStr(session.State, &stored))
		require.Positive(t, stored["started_at_ns"])
		delete(stored, "started_at_ns")
		assert.Equal(t, expected, stored)
		// Simulate private fields in a later revision of stored state.
		// Neither the original response nor recovery may reflect them.
		augmented := strings.TrimSuffix(session.State, "}")
		private, err := common.Marshal(solution)
		require.NoError(t, err)
		// Go's default struct decoder would also accept CLUES as clues.
		augmented += fmt.Sprintf(`,"solution":%[1]s,"seed":%[2]d,"CLUES":%[1]s,"private":{"clues":%[1]s}}`, private, session.Seed)
		require.NoError(t, model.DB.Model(session).Update("state", augmented).Error)
		delete(expected, "difficulty")
		expected["session_id"] = float64(id)
		assert.Equal(t, expected, view)
		assert.Equal(t, map[string]any{"session": expected}, readPublic(http.MethodGet, "/state", nil))
	}
}

func TestMosaicRejectsAmbiguousStoredClues(t *testing.T) {
	env := mosaicEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		session, p, solution := mosaicRound(t, player, 2)
		time.Sleep(180 * time.Second)
		body := map[string]any{"session_id": session.Id, "difficulty": 2, "grid": solution}
		clues, err := common.Marshal(p.Clues)
		require.NoError(t, err)
		// A missing clue must not silently become a zero. Duplicates must
		// not let the last occurrence replace the published board either.
		for _, bad := range []string{
			strings.Replace(session.State, "-1", "null", 1),
			strings.TrimSuffix(session.State, "}") + `,"cl\u0075es":` + string(clues) + "}",
		} {
			require.NoError(t, env.db.Model(session).Update("state", bad).Error)
			expected := i18n.Translate(i18n.DefaultLang, i18n.MsgGamePlayFailed)
			assert.Equal(t, expected, player.fails(http.MethodGet, mosaicPath+"/state", nil))
			assert.Equal(t, expected, player.fails(http.MethodPost, mosaicPath+"/finish", body))
		}
		assert.Zero(t, player.balance())
	})
}

func TestMosaicAcceptsAlternateSolutionsToStoredClues(t *testing.T) {
	env := mosaicEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		p := mosaic.Puzzle{Difficulty: 1, Size: 5, Clues: []int{
			1, -1, -1, -1, 0,
			-1, -1, -1, -1, -1,
			-1, -1, 1, -1, -1,
			-1, -1, -1, -1, -1,
			-1, -1, -1, -1, -1,
		}}
		state, err := common.Marshal(mosaicState{Puzzle: p, StartedAtNS: time.Now().UnixNano()})
		require.NoError(t, err)
		session, err := model.CreateGameSession(player.user.Id, gameMosaic, 42, string(state))
		require.NoError(t, err)
		time.Sleep(30 * time.Second)
		grid := make([]int, 25)
		body := map[string]any{"session_id": session.Id, "difficulty": 1, "size": 5, "grid": grid}
		grid[0] = 1
		player.fails(http.MethodPost, mosaicPath+"/finish", body)
		grid[12] = 1
		grid[3] = 1
		player.fails(http.MethodPost, mosaicPath+"/finish", body)
		grid[3] = 0
		result := player.ok(http.MethodPost, mosaicPath+"/finish", body)
		assert.EqualValues(t, 1, result["score"])
		assert.Zero(t, result["reward"])
		clear(grid)
		grid[6] = 1
		assert.Equal(t, result, player.ok(http.MethodPost, mosaicPath+"/finish", body))
		valid, err := common.Marshal(body)
		require.NoError(t, err)
		for _, extra := range []string{`"size":null`, `"size":5`, `"Grid":[]`, `"difficulty":1`} {
			raw := strings.TrimSuffix(string(valid), "}") + "," + extra + "}"
			player.fails(http.MethodPost, mosaicPath+"/finish", json.RawMessage(raw))
		}
		grid[0] = 1
		player.fails(http.MethodPost, mosaicPath+"/finish", body)
	})
}

func TestMosaicRejectsMalformedAndUnstartedRounds(t *testing.T) {
	env := mosaicEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		message := player.fails(http.MethodPost, mosaicPath+"/finish", map[string]any{"session_id": 1, "difficulty": 1, "grid": make([]int, 25)})
		assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameSessionNotFound), message)
		for _, bad := range []string{
			`{"difficulty":1,"difficulty":2}`, `{"difficulty":1,"Difficulty":1}`,
			`{"difficulty":2,"seed":42}`, `{"difficulty":1,"clues":[]}`,
		} {
			player.fails(http.MethodPost, mosaicPath+"/start", json.RawMessage(bad))
		}
		session, _, solution := mosaicRound(t, player, 2)
		time.Sleep(180 * time.Second)
		invalid := i18n.Translate(i18n.DefaultLang, i18n.MsgGameReplayInvalid)
		body := map[string]any{"session_id": session.Id, "difficulty": 2}
		for _, grid := range []any{nil, solution[1:], append(slices.Clone(solution), 0), make([]int, 49), [][]int{solution[:7], nil, solution[14:]}} {
			body["grid"] = grid
			assert.Equal(t, invalid, player.fails(http.MethodPost, mosaicPath+"/finish", body))
		}
		// In particular a null replacing an actual zero must be rejected.
		edited := make([]any, len(solution))
		for i, v := range solution {
			edited[i] = v
		}
		body["grid"] = edited
		for _, value := range []any{nil, 2, -1, 0.5, "0", false, []int{0}, json.RawMessage("-0"), json.RawMessage("0e0"), json.RawMessage("0.0")} {
			edited[slices.Index(solution, 0)] = value
			assert.Equal(t, invalid, player.fails(http.MethodPost, mosaicPath+"/finish", body))
		}
		time.Sleep(61 * time.Second)
		body["grid"] = solution
		encoded, err := common.Marshal(body)
		require.NoError(t, err)
		bitmap, err := common.Marshal(solution)
		require.NoError(t, err)
		for _, extra := range []string{
			`"grid":` + string(bitmap), `"gr\u0069d":` + string(bitmap), `"Grid":null`,
			`"session_id":` + strconv.Itoa(session.Id), `"difficulty":2`, `"size":7,"size":7`,
			`"size":5`, `"size":null`, `"clues":null`, `"elapsed":999`, `"score":3`,
		} {
			bad := strings.TrimSuffix(string(encoded), "}") + "," + extra + "}"
			assert.Equal(t, invalid, player.fails(http.MethodPost, mosaicPath+"/finish", json.RawMessage(bad)), extra)
		}
		// Bypass the fixture's JSON encoder to exercise invalid wire syntax.
		for _, raw := range []string{string(encoded) + " {}", string(encoded) + " null", string(encoded[:len(encoded)-1]), string(encoded) + strings.Repeat(" ", gameRequestMaxBytes)} {
			req := httptest.NewRequest(http.MethodPost, mosaicPath+"/finish", strings.NewReader(raw))
			req.Header.Set("Content-Type", "application/json")
			req.Header.Set("New-Api-User", strconv.Itoa(player.user.Id))
			req.Header.Set("X-Forwarded-For", player.ip)
			for _, cookie := range player.cookies {
				req.AddCookie(cookie)
			}
			w := httptest.NewRecorder()
			env.router.ServeHTTP(w, req)
			var response map[string]any
			require.NoError(t, common.Unmarshal(w.Body.Bytes(), &response))
			assert.Equal(t, false, response["success"])
			assert.Equal(t, invalid, response["message"])
		}
		_, other, err := mosaic.Generate(3, 42)
		require.NoError(t, err)
		body["difficulty"], body["grid"] = 3, other
		assert.Equal(t, invalid, player.fails(http.MethodPost, mosaicPath+"/finish", body))
		assert.Zero(t, player.balance())
		assert.NotNil(t, player.ok(http.MethodGet, mosaicPath+"/state", nil)["session"])
	})
}

func TestMosaicFinishIsIdempotentAndHonorsDailyLimit(t *testing.T) {
	env := mosaicEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		other := env.player(0, gameTestIpB)
		session, _, solution := mosaicRound(t, player, 3)
		time.Sleep(180 * time.Second)
		body := map[string]any{"session_id": session.Id, "difficulty": 3, "grid": solution}
		message := other.fails(http.MethodPost, mosaicPath+"/finish", body)
		assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameSessionNotFound), message)
		result := player.ok(http.MethodPost, mosaicPath+"/finish", body)
		assert.EqualValues(t, 3, result["score"])
		assert.EqualValues(t, 1, result["reward"])
		assert.EqualValues(t, 180, result["progress"].(map[string]any)["seconds_today"])
		assert.Equal(t, result, player.ok(http.MethodPost, mosaicPath+"/finish", body))
		body["grid"] = make([]int, 81)
		player.fails(http.MethodPost, mosaicPath+"/finish", body)
		assert.Nil(t, player.ok(http.MethodGet, mosaicPath+"/state", nil)["session"])
		second, p, next := mosaicRound(t, player, 2)
		time.Sleep(600 * time.Second)
		again := player.ok(http.MethodPost, mosaicPath+"/finish", map[string]any{"session_id": second.Id, "difficulty": 2, "grid": next})
		assert.Zero(t, again["reward"])
		progress := again["progress"].(map[string]any)
		assert.EqualValues(t, 2, progress["plays_today"])
		assert.EqualValues(t, 180+5*p.Size*p.Size, progress["seconds_today"])
		assert.Equal(t, 1.0, player.balance())
		sameIP := env.player(0, gameTestIpA)
		shared, _, grid := mosaicRound(t, sameIP, 2)
		time.Sleep(180 * time.Second)
		limited := sameIP.ok(http.MethodPost, mosaicPath+"/finish", map[string]any{"session_id": shared.Id, "difficulty": 2, "grid": grid})
		assert.Equal(t, model.GameRewardLimitedByIp, limited["limited_by"])
		assert.Zero(t, limited["reward"])
		assert.Zero(t, sameIP.balance())
	})
}

func TestMosaicFinishRejectsTooFastExpiredAndSuperseded(t *testing.T) {
	env := mosaicEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		// The start is deliberately near the end of a wall-clock second.
		time.Sleep(900 * time.Millisecond)
		for _, tc := range []struct {
			level, seconds int
			after          time.Duration
		}{
			{1, 7, 0}, {2, 13, 0}, {3, 21, 0},
			{1, 7, time.Nanosecond}, {2, 13, time.Nanosecond}, {3, 21, time.Nanosecond},
		} {
			d := tc.level
			session, _, solution := mosaicRound(t, player, d)
			body := map[string]any{"session_id": session.Id, "difficulty": d, "grid": solution}
			time.Sleep(time.Duration(tc.seconds-1) * time.Second)
			message := player.fails(http.MethodPost, mosaicPath+"/finish", body)
			assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameReplayInvalid), message)
			time.Sleep(time.Second - time.Nanosecond)
			message = player.fails(http.MethodPost, mosaicPath+"/finish", body)
			assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameReplayInvalid), message)
			// Accept exactly at the threshold and just after it.
			time.Sleep(time.Nanosecond + tc.after)
			result := player.ok(http.MethodPost, mosaicPath+"/finish", body)
			assert.EqualValues(t, d, result["score"])
			assert.Zero(t, result["reward"])
		}
		assert.Zero(t, player.balance())
		// Use a fresh player so the previous player's pending reward cannot
		// be paid by the long round at the expiry boundary.
		player = env.player(0, gameTestIpB)
		atLimit, _, grid := mosaicRound(t, player, 1)
		time.Sleep(skillSessionTTL * time.Second)
		player.ok(http.MethodPost, mosaicPath+"/finish", map[string]any{"session_id": atLimit.Id, "difficulty": 1, "grid": grid})
		old, _, first := mosaicRound(t, player, 1)
		expired, _, solution := mosaicRound(t, player, 1)
		time.Sleep(skillSessionTTL * time.Second)
		message := player.fails(http.MethodPost, mosaicPath+"/finish", map[string]any{"session_id": old.Id, "difficulty": 1, "grid": first})
		assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameSessionNotFound), message)
		assert.NotNil(t, player.ok(http.MethodGet, mosaicPath+"/state", nil)["session"])
		time.Sleep(time.Nanosecond)
		assert.Nil(t, player.ok(http.MethodGet, mosaicPath+"/state", nil)["session"])
		message = player.fails(http.MethodPost, mosaicPath+"/finish", map[string]any{"session_id": expired.Id, "difficulty": 1, "grid": solution})
		assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameSessionExpired), message)
		assert.Zero(t, player.balance())
	})
}

func TestMosaicRewardCountsOnlyCompletedSeconds(t *testing.T) {
	env := mosaicEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		time.Sleep(750 * time.Millisecond)
		session, _, solution := mosaicRound(t, player, 2)
		time.Sleep(180*time.Second - time.Nanosecond)
		body := map[string]any{"session_id": session.Id, "difficulty": 2, "grid": solution}
		result := player.ok(http.MethodPost, mosaicPath+"/finish", body)
		assert.Zero(t, result["reward"])
		assert.Equal(t, model.GameRewardLimitedByTime, result["limited_by"])
		progress := result["progress"].(map[string]any)
		assert.EqualValues(t, 179, progress["seconds_today"])
		assert.EqualValues(t, 1, progress["pending_reward"])
		time.Sleep(time.Second)
		assert.Equal(t, result, player.ok(http.MethodPost, mosaicPath+"/finish", body))
		assert.Zero(t, player.balance())

		next, _, grid := mosaicRound(t, player, 1)
		time.Sleep(7 * time.Second)
		paid := player.ok(http.MethodPost, mosaicPath+"/finish", map[string]any{"session_id": next.Id, "difficulty": 1, "grid": grid})
		assert.EqualValues(t, 1, paid["reward"])
		assert.Zero(t, paid["progress"].(map[string]any)["pending_reward"])
		assert.Equal(t, 1.0, player.balance())

		// The same fractional start earns a coin at exactly 180s.
		other := env.player(0, gameTestIpB)
		session, _, solution = mosaicRound(t, other, 2)
		time.Sleep(180 * time.Second)
		result = other.ok(http.MethodPost, mosaicPath+"/finish", map[string]any{"session_id": session.Id, "difficulty": 2, "grid": solution})
		assert.EqualValues(t, 180, result["progress"].(map[string]any)["seconds_today"])
		assert.EqualValues(t, 1, result["reward"])
		assert.Equal(t, 1.0, other.balance())
	})
}

func TestMosaicExpiryCannotBeExtendedByEitherClock(t *testing.T) {
	env := mosaicEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		session, p, grid := mosaicRound(t, player, 2)
		time.Sleep(180 * time.Second)
		body := map[string]any{"session_id": session.Id, "difficulty": 2, "grid": grid}
		old := time.Now().Add(-skillSessionTTL*time.Second - time.Nanosecond)
		stale, err := common.Marshal(mosaicState{Puzzle: p, StartedAtNS: old.UnixNano()})
		require.NoError(t, err)
		for _, fields := range []map[string]any{
			{"created_at": old.Unix(), "state": session.State},
			{"created_at": session.CreatedAt, "state": string(stale)},
		} {
			require.NoError(t, env.db.Model(&model.GameSession{}).Where("id = ?", session.Id).Updates(fields).Error)
			assert.Nil(t, player.ok(http.MethodGet, mosaicPath+"/state", nil)["session"])
			assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameSessionExpired),
				player.fails(http.MethodPost, mosaicPath+"/finish", body))
		}
		assert.Zero(t, player.balance())
	})
}

func TestMosaicConcurrentFinishCreditsOnlyOnce(t *testing.T) {
	env := mosaicEnv(t)
	// SQLite serializes writes. Queue the transactions on one connection
	// while racing authenticated requests through the real router.
	db, err := env.db.DB()
	require.NoError(t, err)
	db.SetMaxOpenConns(1)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		session, _, solution := mosaicRound(t, player, 3)
		time.Sleep(180 * time.Second)
		body := map[string]any{"session_id": session.Id, "difficulty": 3, "grid": solution}
		var responses [8]map[string]any
		var wg sync.WaitGroup
		start := make(chan struct{})
		for i := range responses {
			wg.Go(func() {
				<-start
				responses[i] = player.call(http.MethodPost, mosaicPath+"/finish", body)
			})
		}
		close(start)
		wg.Wait()
		require.Equal(t, true, responses[0]["success"])
		for _, response := range responses[1:] {
			require.Equal(t, responses[0], response)
		}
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
