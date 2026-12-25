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
	"github.com/QuantumNous/new-api/pkg/queens"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const queensPath = "/api/game/queens"

func queensEnv(t *testing.T) *gameTestEnv {
	t.Helper()
	require.NoError(t, i18n.Init())
	return newGameTestEnv(t, gameSetting(func(s *operation_setting.GameSetting) {
		s.Queens.Enabled = true
	}))
}

func queensRound(t *testing.T, p *gamePlayer, d int) map[string]any {
	t.Helper()
	view := p.ok(http.MethodPost, queensPath+"/start", map[string]int{"difficulty": d})
	session, err := model.GetUserGameSession(p.user.Id, gameQueens, int(view["session_id"].(float64)))
	require.NoError(t, err)
	_, grid, err := queens.Generate(d, uint32(session.Seed))
	require.NoError(t, err)
	return map[string]any{"session_id": session.Id, "grid": grid}
}

func TestQueensDisabled(t *testing.T) {
	require.NoError(t, i18n.Init())
	p := newGameTestEnv(t, gameSetting(nil)).player(0, gameTestIpA)
	p.fails(http.MethodGet, queensPath, nil)
	p.fails(http.MethodGet, queensPath+"/state", nil)
	p.fails(http.MethodPost, queensPath+"/start", map[string]int{"difficulty": 1})
	for _, path := range []string{"/finish", "/submit"} {
		assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGamePlayDisabled), p.fails(http.MethodPost, queensPath+path, nil))
	}
}

func TestQueensPublicStartAndResume(t *testing.T) {
	env := queensEnv(t)
	p := env.player(0, gameTestIpA)
	info := p.ok(http.MethodGet, queensPath, nil)
	assert.Equal(t, "skill", info["kind"])
	assert.Len(t, info["levels"], 3)
	assert.EqualValues(t, 180, info["rule"].(map[string]any)["min_seconds_per_coin"])
	assert.Nil(t, p.ok(http.MethodGet, queensPath+"/state", nil)["session"])
	for d := 1; d <= 3; d++ {
		start := p.send(http.MethodPost, queensPath+"/start", map[string]int{"difficulty": d})
		session, err := model.GetPlayingGameSession(p.user.Id, gameQueens)
		require.NoError(t, err)
		require.NotNil(t, session)
		puzzle, grid, err := queens.Generate(d, uint32(session.Seed))
		require.NoError(t, err)
		var stored map[string]any
		require.NoError(t, common.UnmarshalJsonStr(session.State, &stored))
		require.Len(t, stored, 4)
		assert.Positive(t, stored["started_at_ns"])
		assert.NotContains(t, stored, "seed")
		assert.NotContains(t, stored, "solution")
		// Even unexpected private fields in the database must stay private.
		stored["seed"], stored["solution"], stored["crowns"] = session.Seed, grid, grid
		data, err := common.Marshal(stored)
		require.NoError(t, err)
		require.NoError(t, env.db.Model(session).Update("state", string(data)).Error)
		resume := p.send(http.MethodGet, queensPath+"/state", nil)
		public := map[string]any{"session_id": session.Id, "size": 5 + d, "regions": puzzle.Regions}
		for recorder, want := range map[*httptest.ResponseRecorder]any{start: public, resume: map[string]any{"session": public}} {
			assert.Equal(t, "no-store", recorder.Header().Get("Cache-Control"))
			expected, err := common.Marshal(map[string]any{"success": true, "message": "", "data": want})
			require.NoError(t, err)
			assert.JSONEq(t, string(expected), recorder.Body.String())
		}
	}
}

// Send raw bytes through the authenticated route. Marshaling a fixture first
// would hide malformed JSON, whitespace padding and duplicate keys.
func queensRejectRaw(t *testing.T, p *gamePlayer, path, raw, want string) {
	t.Helper()
	req := httptest.NewRequest(http.MethodPost, queensPath+path, strings.NewReader(raw))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("New-Api-User", strconv.Itoa(p.user.Id))
	req.Header.Set("X-Forwarded-For", p.ip)
	for _, cookie := range p.cookies {
		req.AddCookie(cookie)
	}
	recorder := httptest.NewRecorder()
	p.env.router.ServeHTTP(recorder, req)
	var body map[string]any
	require.NoError(t, common.Unmarshal(recorder.Body.Bytes(), &body))
	require.Equal(t, false, body["success"])
	assert.Equal(t, want, body["message"])
}

func TestGameQueensRejectsAmbiguousAndMalformedPayloads(t *testing.T) {
	env := queensEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		for _, raw := range []string{
			"null", "{}", `{"difficulty":null}`, `{"difficulty":0}`, `{"difficulty":4}`, `{"difficulty":1.5}`,
			`{"difficulty":"1"}`, `{"difficulty":1,"difficulty":2}`, `{"Difficulty":1}`,
			`{"difficulty":1,"seed":1}`, `{"difficulty":1} []`, `{"difficulty":1}` + strings.Repeat(" ", gameRequestMaxBytes),
		} {
			queensRejectRaw(t, p, "/start", raw, i18n.Translate(i18n.DefaultLang, i18n.MsgInvalidParams))
		}
		body := queensRound(t, p, 2)
		time.Sleep(180 * time.Second)
		grid, err := common.Marshal(body["grid"])
		require.NoError(t, err)
		id := fmt.Sprint(body["session_id"])
		prefix := `{"session_id":` + id + `,"grid":`
		valid := prefix + string(grid) + "}"
		want := i18n.Translate(i18n.DefaultLang, i18n.MsgGameReplayInvalid)
		for _, raw := range []string{
			"null", `{"session_id":` + id + `}`, prefix + "null}", prefix + "[]}", valid + "\x00", valid + "{}", valid + "x", valid + strings.Repeat(" ", gameRequestMaxBytes),
			strings.Replace(valid, `"grid"`, `"Grid"`, 1),
			strings.Replace(valid, `"grid"`, `"gr\u0069d":null,"grid"`, 1),
			strings.Replace(valid, `"session_id"`, `"session_id":null,"session_id"`, 1),
			strings.Replace(valid, `"session_id"`, `"SESSION_ID"`, 1),
			`{"session_id":null,"grid":` + string(grid) + "}",
			prefix + string(grid) + `,"crowns":[]}`, prefix + string(grid) + `,"regions":[]}`,
			prefix + string(grid) + `,"score":3}`, prefix + string(grid) + `,"elapsed":500}`,
		} {
			queensRejectRaw(t, p, "/finish", raw, want)
		}
		time.Sleep(61 * time.Second)
		for _, v := range []string{"null", "true", "-1", "-0", "2", "1.0", "0e0", `"0"`, "[]", "9223372036854775808"} {
			queensRejectRaw(t, p, "/finish", prefix+strings.Replace(string(grid), "0", v, 1)+"}", want)
		}
		solution := body["grid"].([][]int)
		for _, bad := range []any{solution[1:], append(solution, solution[0]), solution[0], [][]int{nil, solution[1], solution[2], solution[3], solution[4], solution[5], solution[6]}} {
			assert.Equal(t, want, p.fails(http.MethodPost, queensPath+"/finish", map[string]any{"session_id": body["session_id"], "grid": bad}))
		}
		for _, coordinates := range []string{"null", "[]", "[[0.5,0]]", "[[0,0],[0,0]]"} {
			queensRejectRaw(t, p, "/submit", `{"session_id":`+id+`,"crowns":`+coordinates+"}", want)
		}
		assert.Zero(t, p.balance())
		assert.NotNil(t, p.ok(http.MethodGet, queensPath+"/state", nil)["session"])
	})
}

func TestGameQueensAllRulesAndAlternateSolutionsOnRetry(t *testing.T) {
	env := queensEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		// The saved regions, not the seed, define the round.
		puzzle, witness, err := queens.Generate(1, 0)
		require.NoError(t, err)
		state, err := common.Marshal(queensState{Puzzle: puzzle, StartedAtNS: time.Now().UnixNano()})
		require.NoError(t, err)
		session, err := model.CreateGameSession(p.user.Id, gameQueens, 42, string(state))
		require.NoError(t, err)
		time.Sleep(180 * time.Second)
		submit := func(pairs any) map[string]any { return map[string]any{"session_id": session.Id, "crowns": pairs} }
		want := i18n.Translate(i18n.DefaultLang, i18n.MsgGameReplayInvalid)
		for _, raw := range []string{
			`"crowns":[[0.0,0],[1,3],[2,1],[3,4],[4,2],[5,5]]`,
			`"crowns":[[0,-0],[1,3],[2,1],[3,4],[4,2],[5,5]]`,
			`"cro\u0077ns":[],"crowns":[[0,0],[1,3],[2,1],[3,4],[4,2],[5,5]]`,
		} {
			queensRejectRaw(t, p, "/submit", fmt.Sprintf(`{"session_id":%d,%s}`, session.Id, raw), want)
		}
		for _, first := range []any{nil, []any{0, nil}, []any{nil, 0}, []int{0}, []int{0, 0, 0}, []int{-1, 0}, []int{0, 6}, []int{1, 3}} {
			bad := []any{first, []int{1, 3}, []int{2, 1}, []int{3, 4}, []int{4, 2}, []int{5, 5}}
			assert.Equal(t, want, p.fails(http.MethodPost, queensPath+"/finish", submit(bad)))
		}
		violations := map[string][][]int{
			"row":      {{0, 0}, {1, 3}, {1, 5}, {2, 1}, {3, 4}, {4, 2}},
			"column":   {{0, 0}, {1, 3}, {2, 0}, {3, 4}, {4, 2}, {5, 5}},
			"region":   {{0, 0}, {1, 2}, {2, 4}, {3, 1}, {4, 3}, {5, 5}},
			"diagonal": {{0, 0}, {1, 3}, {2, 1}, {3, 4}, {4, 5}, {5, 2}},
			"missing":  {{0, 0}, {1, 3}, {2, 1}, {3, 4}, {4, 2}},
		}
		for name, pairs := range violations {
			assert.Equal(t, want, p.fails(http.MethodPost, queensPath+"/finish", submit(pairs)), name)
		}
		other := [][]int{{0, 0}, {1, 3}, {2, 1}, {3, 4}, {4, 2}, {5, 5}}
		result := p.ok(http.MethodPost, queensPath+"/finish", submit(other))
		assert.EqualValues(t, 1, result["score"])
		assert.Zero(t, result["reward"])
		assert.Equal(t, result, p.ok(http.MethodPost, queensPath+"/finish", map[string]any{"session_id": session.Id, "grid": witness}))
		time.Sleep(61 * time.Second)
		for name, pairs := range violations {
			assert.Equal(t, want, p.fails(http.MethodPost, queensPath+"/finish", submit(pairs)), name)
		}
		assert.Zero(t, p.balance())
	})
}

func TestGameQueensNanosecondThresholdExpiryAndOwnership(t *testing.T) {
	env := queensEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		other := env.player(0, gameTestIpB)
		notFound := i18n.Translate(i18n.DefaultLang, i18n.MsgGameSessionNotFound)
		assert.Equal(t, notFound, p.fails(http.MethodPost, queensPath+"/finish", map[string]any{"session_id": 1, "grid": [][]int{}}))
		time.Sleep(950 * time.Millisecond)
		for d := 1; d <= 3; d++ {
			body := queensRound(t, p, d)
			assert.Equal(t, notFound, other.fails(http.MethodPost, queensPath+"/finish", body))
			time.Sleep(999 * time.Millisecond)
			assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameReplayInvalid), p.fails(http.MethodPost, queensPath+"/submit", body))
			time.Sleep(time.Duration(5+d)*time.Second - 999*time.Millisecond - time.Nanosecond)
			assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameReplayInvalid), p.fails(http.MethodPost, queensPath+"/finish", body))
			time.Sleep(time.Nanosecond)
			result := p.ok(http.MethodPost, queensPath+"/finish", body)
			assert.EqualValues(t, d, result["score"])
			assert.Zero(t, result["reward"])
		}
		old := queensRound(t, other, 2)
		last := queensRound(t, other, 1)
		time.Sleep(skillSessionTTL * time.Second)
		assert.Equal(t, notFound, other.fails(http.MethodPost, queensPath+"/finish", old))
		assert.NotNil(t, other.ok(http.MethodGet, queensPath+"/state", nil)["session"])
		limit := other.ok(http.MethodPost, queensPath+"/finish", last)
		assert.EqualValues(t, 180, limit["progress"].(map[string]any)["seconds_today"])
		body := queensRound(t, other, 2)
		time.Sleep(skillSessionTTL*time.Second + time.Nanosecond)
		assert.Nil(t, other.ok(http.MethodGet, queensPath+"/state", nil)["session"])
		assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameSessionExpired), other.fails(http.MethodPost, queensPath+"/finish", body))
		assert.Zero(t, other.balance())
	})
}

func TestGameQueensOnlyCreditsWholeSeconds(t *testing.T) {
	env := queensEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		time.Sleep(800 * time.Millisecond)
		body := queensRound(t, p, 2)
		time.Sleep(180*time.Second - time.Nanosecond)
		result := p.ok(http.MethodPost, queensPath+"/finish", body)
		assert.Zero(t, result["reward"])
		assert.Equal(t, model.GameRewardLimitedByTime, result["limited_by"])
		progress := result["progress"].(map[string]any)
		assert.EqualValues(t, 179, progress["seconds_today"])
		assert.EqualValues(t, 1, progress["pending_reward"])
		time.Sleep(time.Second)
		assert.Equal(t, result, p.ok(http.MethodPost, queensPath+"/finish", body))
		assert.Zero(t, p.balance())
	})
}

func TestGameQueensSupersededBoardCannotReappear(t *testing.T) {
	env := queensEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		body := queensRound(t, p, 2)
		older, err := model.GetPlayingGameSession(p.user.Id, gameQueens)
		require.NoError(t, err)
		require.NotNil(t, older)
		// Two concurrent starts can both survive the delete-before-insert.
		newer := model.GameSession{UserId: p.user.Id, Game: gameQueens, Status: model.GameSessionStatusPlaying, State: older.State, CreatedAt: older.CreatedAt}
		require.NoError(t, env.db.Create(&newer).Error)
		time.Sleep(179 * time.Second)
		assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameSessionNotFound), p.fails(http.MethodPost, queensPath+"/submit", body))
		body["session_id"] = newer.Id
		result := p.ok(http.MethodPost, queensPath+"/submit", body)
		assert.Zero(t, result["reward"])
		assert.EqualValues(t, 179, result["progress"].(map[string]any)["seconds_today"])
		assert.Nil(t, p.ok(http.MethodGet, queensPath+"/state", nil)["session"])
		time.Sleep(time.Second)
		body["session_id"] = older.Id
		assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameSessionNotFound), p.fails(http.MethodPost, queensPath+"/finish", body))
		assert.Zero(t, p.balance())
	})
}

func TestGameQueensPublicReceiptAndReplay(t *testing.T) {
	env := queensEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		body := queensRound(t, p, 2)
		time.Sleep(180 * time.Second)
		first := p.send(http.MethodPost, queensPath+"/submit", body)
		assert.Equal(t, "no-store", first.Header().Get("Cache-Control"))
		var receipt struct {
			Success bool           `json:"success"`
			Data    map[string]any `json:"data"`
		}
		require.NoError(t, common.Unmarshal(first.Body.Bytes(), &receipt))
		require.True(t, receipt.Success)
		data := receipt.Data
		require.Len(t, data, 10)
		for _, key := range []string{"session_id", "score", "reward", "limited_by", "progress", "balance", "best_score", "rule", "free_daily_limit", "detail"} {
			assert.Contains(t, data, key)
		}
		assert.Equal(t, map[string]any{"size": 7.0, "difficulty": 2.0, "won": true}, data["detail"])
		assert.Equal(t, map[string]any{
			"daily_rewards": 1.0, "min_seconds_per_coin": 180.0, "tiers": []any{map[string]any{"score": 2.0, "coins": 1.0}},
		}, data["rule"])
		assert.Equal(t, map[string]any{
			"plays_today": 1.0, "rewards_today": 1.0, "ip_rewards_today": 1.0,
			"earned_today": 1.0, "free_earned_today": 1.0, "ip_free_earned_today": 1.0,
			"seconds_today": 180.0, "pending_reward": 0.0,
		}, data["progress"])
		// Internal audit data must not be relayed, even on a late retry.
		require.NoError(t, env.db.Model(&model.GameSession{}).Where("id = ?", body["session_id"]).
			Update("detail", `{"solution":[[0,1]],"seed":42,"crowns":[[1,2]],"started_at_ns":1}`).Error)
		time.Sleep(skillSessionTTL*time.Second + time.Nanosecond)
		for _, path := range []string{"/finish", "/submit"} {
			assert.Equal(t, data, p.ok(http.MethodPost, queensPath+path, body))
			assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameReplayInvalid),
				p.fails(http.MethodPost, queensPath+path, map[string]any{"session_id": body["session_id"], "grid": [][]int{}}))
		}
		assert.Equal(t, 1.0, p.balance())
	})
}

func TestGameQueensConcurrentFinishCreditsOnlyOnce(t *testing.T) {
	env := queensEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		puzzle, witness, err := queens.Generate(3, 0)
		require.NoError(t, err)
		state, err := common.Marshal(queensState{Puzzle: puzzle, StartedAtNS: time.Now().UnixNano()})
		require.NoError(t, err)
		session, err := model.CreateGameSession(p.user.Id, gameQueens, 42, string(state))
		require.NoError(t, err)
		body := map[string]any{"session_id": session.Id, "grid": witness}
		// Eight distinct solutions on the same public board, in row order.
		var alternatives [8]map[string]any
		for i, cols := range [8][8]int{
			{0, 4, 7, 2, 6, 1, 3, 5}, {1, 4, 7, 2, 0, 6, 3, 5},
			{1, 5, 7, 3, 6, 2, 0, 4}, {1, 7, 4, 6, 2, 5, 0, 3},
			{2, 6, 1, 4, 0, 3, 7, 5}, {3, 0, 4, 7, 1, 6, 2, 5},
			{4, 1, 3, 7, 0, 6, 2, 5}, {5, 1, 3, 6, 0, 2, 7, 4},
		} {
			var crowns [8][2]int
			for r, col := range cols {
				crowns[r] = [2]int{r, col}
			}
			alternatives[i] = map[string]any{"session_id": session.Id, "crowns": crowns}
		}
		invalid := map[string]any{"session_id": session.Id, "crowns": [][]int{
			{0, 0}, {1, 4}, {2, 7}, {3, 2}, {4, 6}, {5, 1}, {6, 3}, {6, 3},
		}}
		time.Sleep(180 * time.Second)
		var receipt map[string]any
		for _, mixed := range []bool{true, false} {
			// Race eight valid requests and a duplicate coordinate submission
			// through both routes, then repeat with eight identical grids.
			var responses [9]map[string]any
			var wg sync.WaitGroup
			start := make(chan struct{})
			for i := range responses {
				wg.Go(func() {
					<-start
					payload, path := body, "/finish"
					if i%2 == 1 {
						path = "/submit"
					}
					if i == len(alternatives) {
						payload = invalid
					} else if mixed {
						payload = alternatives[i]
					}
					responses[i] = p.call(http.MethodPost, queensPath+path, payload)
				})
			}
			close(start)
			wg.Wait()
			if receipt == nil {
				receipt = responses[0]
				require.Equal(t, true, receipt["success"], "%v", receipt)
			}
			for _, response := range responses[:8] {
				assert.Equal(t, receipt, response)
			}
			assert.Equal(t, false, responses[8]["success"])
			assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameReplayInvalid), responses[8]["message"])
			assert.NotContains(t, responses[8], "data")
		}
		result := receipt["data"].(map[string]any)
		assert.EqualValues(t, 3, result["score"])
		assert.EqualValues(t, 1, result["reward"])
		progress := result["progress"].(map[string]any)
		assert.EqualValues(t, 1, progress["plays_today"])
		assert.EqualValues(t, 1, progress["rewards_today"])
		assert.EqualValues(t, 180, progress["seconds_today"])
		assert.Nil(t, p.ok(http.MethodGet, queensPath+"/state", nil)["session"])
		next := queensRound(t, p, 2)
		time.Sleep(600 * time.Second)
		again := p.ok(http.MethodPost, queensPath+"/finish", next)
		assert.Zero(t, again["reward"])
		assert.EqualValues(t, 390, again["progress"].(map[string]any)["seconds_today"])
		assert.Equal(t, 1.0, p.balance())
		var entries int64
		require.NoError(t, env.db.Model(&model.GameCoinLog{}).Where("user_id = ? AND type = ?", p.user.Id, model.GameCoinLogTypeGameReward).Count(&entries).Error)
		assert.EqualValues(t, 1, entries)
	})
}
