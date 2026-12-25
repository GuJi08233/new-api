package controller

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"sync"
	"testing"
	"testing/synctest"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/takuzu"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const takuzuPath = "/api/game/takuzu"

func takuzuEnv(t *testing.T) *gameTestEnv {
	t.Helper()
	require.NoError(t, i18n.Init())
	return newGameTestEnv(t, gameSetting(func(setting *operation_setting.GameSetting) {
		setting.Takuzu.Enabled = true
	}))
}

func takuzuRound(t *testing.T, player *gamePlayer, difficulty int) (*model.GameSession, takuzu.Puzzle, []int) {
	t.Helper()
	view := player.ok(http.MethodPost, takuzuPath+"/start", map[string]any{"difficulty": difficulty})
	id := int(view["session_id"].(float64))
	session, err := model.GetUserGameSession(player.user.Id, gameTakuzu, id)
	require.NoError(t, err)
	puzzle, solution, err := takuzu.Generate(difficulty, uint32(session.Seed))
	require.NoError(t, err)
	return session, puzzle, solution
}

func takuzuRaw(t *testing.T, player *gamePlayer, method, path, body string) map[string]any {
	t.Helper()
	request := httptest.NewRequest(method, path, strings.NewReader(body))
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("New-Api-User", strconv.Itoa(player.user.Id))
	request.Header.Set("X-Forwarded-For", player.ip)
	for _, cookie := range player.cookies {
		request.AddCookie(cookie)
	}
	recorder := httptest.NewRecorder()
	player.env.router.ServeHTTP(recorder, request)
	var response map[string]any
	require.NoError(t, common.Unmarshal(recorder.Body.Bytes(), &response), recorder.Body.String())
	return response
}

func takuzuRawFailure(t *testing.T, player *gamePlayer, method, path, body string) string {
	t.Helper()
	response := takuzuRaw(t, player, method, path, body)
	require.Equal(t, false, response["success"], "%s %s should fail", method, path)
	return response["message"].(string)
}

func TestTakuzuDisabledAndPublicView(t *testing.T) {
	require.NoError(t, i18n.Init())
	player := newGameTestEnv(t, gameSetting(nil)).player(0, gameTestIpA)
	invalid := i18n.Translate(i18n.DefaultLang, i18n.MsgGamePlayDisabled)
	assert.Equal(t, invalid, player.fails(http.MethodGet, takuzuPath+"/state", nil))
	assert.Equal(t, invalid, player.fails(http.MethodPost, takuzuPath+"/start", map[string]any{"difficulty": 1}))
	assert.Equal(t, invalid, player.fails(http.MethodPost, takuzuPath+"/finish", nil))
}

func TestTakuzuStartStateAllowListAndStrictJSON(t *testing.T) {
	env := takuzuEnv(t)
	player := env.player(0, gameTestIpA)
	info := player.ok(http.MethodGet, takuzuPath, nil)
	rule := info["rule"].(map[string]any)
	assert.EqualValues(t, 1, rule["daily_rewards"])
	assert.EqualValues(t, 180, rule["min_seconds_per_coin"])
	assert.Len(t, info["levels"], 3)
	startMessage := i18n.Translate(i18n.DefaultLang, i18n.MsgInvalidParams)
	for _, body := range []string{
		`{"difficulty":0}`, `{"difficulty":4}`, `{"difficulty":1.0}`, `{"difficulty":"1"}`,
		`{"difficulty":1,"grid":[]}`, `{"difficulty":1,"difficulty":2}`,
		`{"difficulty":1} {}`, `{"difficulty":null}`,
	} {
		assert.Equal(t, startMessage, takuzuRawFailure(t, player, http.MethodPost, takuzuPath+"/start", body), body)
	}

	for difficulty := 1; difficulty <= 3; difficulty++ {
		view := player.ok(http.MethodPost, takuzuPath+"/start", map[string]any{"difficulty": difficulty})
		id := int(view["session_id"].(float64))
		session, err := model.GetUserGameSession(player.user.Id, gameTakuzu, id)
		require.NoError(t, err)
		puzzle, solution, err := takuzu.Generate(difficulty, uint32(session.Seed))
		require.NoError(t, err)
		for _, public := range []map[string]any{view, player.ok(http.MethodGet, takuzuPath+"/state", nil)["session"].(map[string]any)} {
			keys := make([]string, 0, len(public))
			for key := range public {
				keys = append(keys, key)
			}
			assert.ElementsMatch(t, []string{"session_id", "size", "givens"}, keys)
			assert.EqualValues(t, id, public["session_id"])
			assert.EqualValues(t, puzzle.Size, public["size"])
			assert.NotContains(t, public, "solution")
			assert.NotContains(t, public, "seed")
			assert.NotContains(t, public, "started_at_ns")
			got, err := common.Marshal(public["givens"])
			require.NoError(t, err)
			want, err := common.Marshal(puzzle.Givens)
			require.NoError(t, err)
			assert.JSONEq(t, string(want), string(got))
		}
		var stored map[string]any
		require.NoError(t, common.UnmarshalJsonStr(session.State, &stored))
		assert.NotContains(t, stored, "solution")
		assert.NotContains(t, stored, "seed")
		assert.True(t, takuzu.Verify(puzzle, solution))
	}
}

func TestTakuzuFinishStrictJSONAndImmutablePublicClues(t *testing.T) {
	env := takuzuEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		session, puzzle, solution := takuzuRound(t, player, 1)
		encoded, err := common.Marshal(solution)
		require.NoError(t, err)
		valid := string(encoded)
		invalid := i18n.Translate(i18n.DefaultLang, i18n.MsgGameReplayInvalid)
		bodies := []string{
			fmt.Sprintf(`{"session_id":%d,"difficulty":1,"grid":%s,"extra":1}`, session.Id, valid),
			fmt.Sprintf(`{"session_id":%d,"session_id":%d,"difficulty":1,"grid":%s}`, session.Id, session.Id, valid),
			fmt.Sprintf(`{"session_id":%d,"difficulty":1,"grid":%s} {}`, session.Id, valid),
			fmt.Sprintf(`{"session_id":%d,"difficulty":1,"size":null,"grid":%s}`, session.Id, valid),
			fmt.Sprintf(`{"session_id":%d,"difficulty":1,"size":0,"grid":%s}`, session.Id, valid),
			fmt.Sprintf(`{"session_id":%d,"difficulty":1,"size":11,"grid":%s}`, session.Id, valid),
			fmt.Sprintf(`{"session_id":%d,"difficulty":1,"grid":null}`, session.Id),
			fmt.Sprintf(`{"session_id":%d,"difficulty":1,"grid":[null]}`, session.Id),
			fmt.Sprintf(`{"session_id":%d,"difficulty":1,"grid":[2]}`, session.Id),
		}
		for _, body := range bodies {
			assert.Equal(t, invalid, takuzuRawFailure(t, player, http.MethodPost, takuzuPath+"/finish", body), body)
		}
		edited := append([]int(nil), solution...)
		given := 0
		for puzzle.Givens[given] < 0 {
			given++
		}
		edited[given] ^= 1
		assert.Equal(t, invalid, player.fails(http.MethodPost, takuzuPath+"/finish", map[string]any{
			"session_id": session.Id, "difficulty": 1, "grid": edited,
		}))
		assert.Zero(t, player.balance())
	})
}

func TestTakuzuAcceptsAnyLegalSolutionAndChecksIndependentRules(t *testing.T) {
	env := takuzuEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		firstPuzzle, firstSolution, err := takuzu.Generate(1, 0)
		require.NoError(t, err)
		secondPuzzle, secondSolution, err := takuzu.Generate(1, 1)
		require.NoError(t, err)
		require.NotEqual(t, firstSolution, secondSolution)
		puzzle := takuzu.Puzzle{Difficulty: 1, Size: 6, Givens: make([]int, 36)}
		for i := range puzzle.Givens {
			puzzle.Givens[i] = -1
		}
		state, err := common.Marshal(takuzuState{Puzzle: puzzle, StartedAtNS: time.Now().UnixNano()})
		require.NoError(t, err)
		session, err := model.CreateGameSession(player.user.Id, gameTakuzu, 42, string(state))
		require.NoError(t, err)
		time.Sleep(180*time.Second + time.Nanosecond)
		result := player.ok(http.MethodPost, takuzuPath+"/finish", map[string]any{
			"session_id": session.Id, "difficulty": 1, "grid": firstSolution,
		})
		assert.EqualValues(t, 1, result["score"])
		assert.Zero(t, result["reward"])
		assert.Equal(t, result, player.ok(http.MethodPost, takuzuPath+"/finish", map[string]any{
			"session_id": session.Id, "difficulty": 1, "grid": firstSolution,
		}))
		assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameReplayInvalid), player.fails(http.MethodPost, takuzuPath+"/finish", map[string]any{
			"session_id": session.Id, "difficulty": 1, "grid": secondSolution,
		}))
		assert.True(t, takuzu.Verify(firstPuzzle, firstSolution))
		assert.True(t, takuzu.Verify(secondPuzzle, secondSolution))
	})
}

func TestTakuzuNanosecondSpeedRewardAndExpiryBoundaries(t *testing.T) {
	env := takuzuEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		session, puzzle, solution := takuzuRound(t, player, 1)
		blanks := 0
		for _, value := range puzzle.Givens {
			if value < 0 {
				blanks++
			}
		}
		body := map[string]any{"session_id": session.Id, "difficulty": 1, "grid": solution}
		threshold := time.Duration(blanks) * takuzuMinCellTime
		time.Sleep(threshold - time.Nanosecond)
		assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameReplayInvalid), player.fails(http.MethodPost, takuzuPath+"/finish", body))
		time.Sleep(time.Nanosecond)
		result := player.ok(http.MethodPost, takuzuPath+"/finish", body)
		assert.EqualValues(t, 1, result["score"])
		assert.Zero(t, result["reward"])

		time.Sleep(time.Second)
		expired, puzzle, solution := takuzuRound(t, player, 2)
		body = map[string]any{"session_id": expired.Id, "difficulty": 2, "grid": solution}
		time.Sleep(skillSessionTTL*time.Second + time.Nanosecond)
		assert.Nil(t, player.ok(http.MethodGet, takuzuPath+"/state", nil)["session"])
		assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameSessionExpired), player.fails(http.MethodPost, takuzuPath+"/finish", body))
		assert.Zero(t, player.balance())
		assert.NotEmpty(t, puzzle.Givens)
	})
}

func TestTakuzuCreditsOnceUnderEightConcurrentReplays(t *testing.T) {
	env := takuzuEnv(t)
	db, err := env.db.DB()
	require.NoError(t, err)
	db.SetMaxOpenConns(1)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		session, _, solution := takuzuRound(t, player, 2)
		time.Sleep(180 * time.Second)
		body := map[string]any{"session_id": session.Id, "difficulty": 2, "grid": solution}
		responses := make([]map[string]any, 8)
		var wg sync.WaitGroup
		start := make(chan struct{})
		for index := range responses {
			index := index
			wg.Add(1)
			go func() {
				defer wg.Done()
				<-start
				responses[index] = player.call(http.MethodPost, takuzuPath+"/finish", body)
			}()
		}
		close(start)
		wg.Wait()
		for _, response := range responses {
			require.Equal(t, true, response["success"], response)
			assert.Equal(t, responses[0], response)
		}
		result := responses[0]["data"].(map[string]any)
		assert.EqualValues(t, 1, result["reward"])
		assert.EqualValues(t, 1, result["progress"].(map[string]any)["rewards_today"])
		assert.Equal(t, 1.0, player.balance())
		var entries int64
		require.NoError(t, env.db.Model(&model.GameCoinLog{}).Where("user_id = ? AND type = ?", player.user.Id, model.GameCoinLogTypeGameReward).Count(&entries).Error)
		assert.EqualValues(t, 1, entries)
	})
}

func TestTakuzuWrongBoardNeverCredits(t *testing.T) {
	env := takuzuEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		session, puzzle, solution := takuzuRound(t, player, 2)
		time.Sleep(180 * time.Second)
		wrong := append([]int(nil), solution...)
		wrong[0] ^= 1
		assert.False(t, takuzu.Verify(puzzle, wrong))
		assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameReplayInvalid), player.fails(http.MethodPost, takuzuPath+"/finish", map[string]any{
			"session_id": session.Id, "difficulty": 2, "grid": wrong,
		}))
		assert.Zero(t, player.balance())
		current, err := model.GetUserGameSession(player.user.Id, gameTakuzu, session.Id)
		require.NoError(t, err)
		assert.Equal(t, model.GameSessionStatusPlaying, current.Status)
	})
}

func TestTakuzuNoDuplicateRowsOrColumnsCanVerify(t *testing.T) {
	puzzle, solution, err := takuzu.Generate(1, 0)
	require.NoError(t, err)
	duplicateRow := append([]int(nil), solution...)
	copy(duplicateRow[6:12], duplicateRow[:6])
	duplicateColumn := append([]int(nil), solution...)
	for row := 0; row < puzzle.Size; row++ {
		duplicateColumn[row*puzzle.Size] = duplicateColumn[1+row*puzzle.Size]
	}
	assert.False(t, takuzu.Verify(puzzle, duplicateRow))
	assert.False(t, takuzu.Verify(puzzle, duplicateColumn))
}
