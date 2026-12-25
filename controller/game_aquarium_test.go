package controller

import (
	"encoding/json"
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
	"github.com/QuantumNous/new-api/pkg/aquarium"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const aquariumPath = "/api/game/aquarium"
const aquariumFinish = aquariumPath + "/finish"
const aquariumSubmit = aquariumPath + "/submit"

func aquariumEnv(t *testing.T) *gameTestEnv {
	t.Helper()
	require.NoError(t, i18n.Init())
	return newGameTestEnv(t, gameSetting(func(s *operation_setting.GameSetting) {
		s.Aquarium.Enabled = true
	}))
}

func aquariumAnswer(t *testing.T, player *gamePlayer, difficulty int) map[string]any {
	t.Helper()
	view := player.ok(http.MethodPost, aquariumPath+"/start", map[string]int{"difficulty": difficulty})
	id := int(view["session_id"].(float64))
	session, err := model.GetUserGameSession(player.user.Id, gameAquarium, id)
	require.NoError(t, err)
	_, grid, err := aquarium.Generate(difficulty, uint32(session.Seed))
	require.NoError(t, err)
	return map[string]any{"session_id": id, "grid": grid}
}

func TestGameAquariumDisabled(t *testing.T) {
	require.NoError(t, i18n.Init())
	player := newGameTestEnv(t, gameSetting(nil)).player(0, gameTestIpA)
	player.fails(http.MethodGet, aquariumPath, nil)
	player.fails(http.MethodGet, aquariumPath+"/state", nil)
	player.fails(http.MethodPost, aquariumSubmit, nil)
	player.fails(http.MethodPost, aquariumPath+"/start", map[string]int{"difficulty": 1})
	assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGamePlayDisabled), player.fails(http.MethodPost, aquariumFinish, nil))
}

func TestAquariumPublicCluesOnly(t *testing.T) {
	p := aquariumEnv(t).player(0, gameTestIpA)
	info := p.ok(http.MethodGet, aquariumPath, nil)
	assert.Equal(t, "skill", info["kind"])
	assert.Len(t, info["levels"], 3)
	assert.EqualValues(t, 180, info["rule"].(map[string]any)["min_seconds_per_coin"])
	assert.Nil(t, p.ok(http.MethodGet, aquariumPath+"/state", nil)["session"])
	for d := 1; d <= 3; d++ {
		start := p.send(http.MethodPost, aquariumPath+"/start", map[string]int{"difficulty": d})
		session, err := model.GetPlayingGameSession(p.user.Id, gameAquarium)
		require.NoError(t, err)
		require.NotNil(t, session)
		board, grid, err := aquarium.Generate(d, uint32(session.Seed))
		require.NoError(t, err)
		visible := map[string]any{
			"session_id": session.Id, "size": board.Size, "tanks": board.Tanks,
			"row_clues": board.RowClues, "col_clues": board.ColClues,
		}
		// Future private fields must not turn into response fields on resume.
		var stored map[string]json.RawMessage
		require.NoError(t, common.UnmarshalJsonStr(session.State, &stored))
		assert.NotContains(t, stored, "solution")
		assert.NotContains(t, stored, "seed")
		stored["solution"], err = common.Marshal(grid)
		require.NoError(t, err)
		stored["seed"], err = common.Marshal(session.Seed)
		require.NoError(t, err)
		private, err := common.Marshal(stored)
		require.NoError(t, err)
		require.NoError(t, model.DB.Model(session).Update("state", string(private)).Error)
		state := p.send(http.MethodGet, aquariumPath+"/state", nil)
		for response, want := range map[*httptest.ResponseRecorder]any{start: visible, state: map[string]any{"session": visible}} {
			expected, err := common.Marshal(map[string]any{"success": true, "message": "", "data": want})
			require.NoError(t, err)
			assert.JSONEq(t, string(expected), response.Body.String())
			assert.Equal(t, "no-store", response.Header().Get("Cache-Control"))
		}
	}
}

// The standard fixture marshals request bodies, which cannot represent
// duplicate keys, broken arrays or trailing documents.
func rejectAquariumJSON(t *testing.T, p *gamePlayer, path, raw, message string) {
	t.Helper()
	req := httptest.NewRequest(http.MethodPost, aquariumPath+path, strings.NewReader(raw))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("New-Api-User", strconv.Itoa(p.user.Id))
	req.Header.Set("X-Forwarded-For", p.ip)
	for _, cookie := range p.cookies {
		req.AddCookie(cookie)
	}
	rec := httptest.NewRecorder()
	p.env.router.ServeHTTP(rec, req)
	var result map[string]any
	require.NoError(t, common.Unmarshal(rec.Body.Bytes(), &result))
	require.Equal(t, false, result["success"], raw)
	assert.Equal(t, message, result["message"], raw)
}

func TestAquariumStrictRequests(t *testing.T) {
	env := aquariumEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		for _, raw := range []string{
			"null", "{}", `{"difficulty":null}`, `{"difficulty":0}`, `{"difficulty":4}`, `{"difficulty":1.5}`,
			`{"difficulty":"2"}`, `{"Difficulty":2}`, `{"difficulty":1,"difficulty":2}`,
			`{"difficulty":2,"seed":42}`, `{"difficulty":2}{}`, `{"difficulty":2}` + strings.Repeat(" ", gameRequestMaxBytes),
		} {
			rejectAquariumJSON(t, p, "/start", raw, i18n.Translate(i18n.DefaultLang, i18n.MsgInvalidParams))
		}
		body := aquariumAnswer(t, p, 2)
		time.Sleep(180 * time.Second)
		grid := body["grid"].([][]int)
		data, err := common.Marshal(grid)
		require.NoError(t, err)
		prefix := fmt.Sprintf(`{"session_id":%d,`, body["session_id"])
		wire := prefix + `"grid":` + string(data) + "}"
		invalid := i18n.Translate(i18n.DefaultLang, i18n.MsgGameReplayInvalid)
		for _, raw := range []string{
			wire + "{}", wire + "x", wire + strings.Repeat(" ", gameRequestMaxBytes), wire[:len(wire)-2],
			prefix + `"grid":null}`, prefix + `"grid":[null]}`, prefix + `"grid":[]}`,
			strings.Replace(wire, `"grid":`, `"gri\u0064":[],"grid":`, 1),
			strings.Replace(wire, `"grid":`, `"grid":[],"Grid":`, 1),
			strings.Replace(wire, `"grid":`, `"grid":[],"grid":`, 1),
			strings.Replace(wire, `"session_id":`, `"session_id":1,"session_id":`, 1),
			strings.Replace(wire, `"grid":`, `"difficulty":2,"difficulty":2,"grid":`, 1),
			strings.Replace(wire, `"grid":`, `"size":6,"size":6,"grid":`, 1),
			strings.Replace(wire, `"grid":`, `"difficulty":1,"grid":`, 1),
			strings.Replace(wire, `"grid":`, `"size":5,"grid":`, 1),
			strings.Replace(wire, `"grid":`, `"tanks":[],"grid":`, 1),
			strings.Replace(wire, `"grid":`, `"elapsed":999,"grid":`, 1),
		} {
			rejectAquariumJSON(t, p, "/finish", raw, invalid)
		}
		time.Sleep(61 * time.Second)
		for _, extra := range []string{
			`"difficulty":null`, `"size":null`, `"size":6.0`, `"difficulty":2e0`,
			`"session_\u0069d":1`, `"Grid":null`, `"solution":[]`, `"seed":0`,
		} {
			rejectAquariumJSON(t, p, "/submit", wire[:len(wire)-1]+","+extra+"}", invalid)
		}
		for _, id := range []string{"null", "0", "-1", "1.5", "18446744073709551616"} {
			rejectAquariumJSON(t, p, "/submit", `{"session_id":`+id+`,"grid":`+string(data)+"}", invalid)
		}
		time.Sleep(61 * time.Second)
		for _, cell := range []string{"null", "false", "2", "-1", "-0", "0.0", "0e0", "0.5", `"0"`, "{}", "[0]"} {
			// Replacing a zero with null must not decode back to a winning zero.
			raw := prefix + `"grid":` + strings.Replace(string(data), "0", cell, 1) + "}"
			rejectAquariumJSON(t, p, "/finish", raw, invalid)
		}
		for _, bad := range []any{nil, grid[:5], append(grid, grid[0]), grid[0],
			[][]int{grid[0], grid[1], nil, grid[3], grid[4], grid[5]},
			[][]int{grid[0][:5], grid[1], grid[2], grid[3], grid[4], grid[5]},
			[][]int{append(grid[0], 0), grid[1], grid[2], grid[3], grid[4], grid[5]},
		} {
			assert.Equal(t, invalid, p.fails(http.MethodPost, aquariumFinish, map[string]any{"session_id": body["session_id"], "grid": bad}))
		}
		assert.Zero(t, p.balance())
		assert.NotNil(t, p.ok(http.MethodGet, aquariumPath+"/state", nil)["session"])
		assert.EqualValues(t, 1, p.ok(http.MethodPost, aquariumFinish, body)["reward"])
		assert.Nil(t, p.ok(http.MethodGet, aquariumPath+"/state", nil)["session"])
		rejectAquariumJSON(t, p, "/finish", prefix+`"grid":`+strings.Replace(string(data), "0", "null", 1)+"}", invalid)
	})
}

func TestAquariumChecksEverySolutionIncludingRetries(t *testing.T) {
	env := aquariumEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		// Tank 0 has two separate top segments. Tank 13 is a vertical pair.
		board := aquarium.Puzzle{
			Difficulty: 1, Size: 5,
			Tanks: [][]int{
				{0, 1, 0, 2, 3}, {0, 0, 0, 4, 5}, {6, 7, 8, 9, 10},
				{11, 12, 13, 14, 15}, {16, 17, 13, 18, 19},
			},
			RowClues: []int{2, 3, 2, 2, 2}, ColClues: []int{2, 3, 2, 2, 2},
		}
		state, err := common.Marshal(aquariumState{Puzzle: board, StartedAtNS: time.Now().UnixNano()})
		require.NoError(t, err)
		session, err := model.CreateGameSession(p.user.Id, gameAquarium, 42, string(state))
		require.NoError(t, err)
		time.Sleep(200 * time.Second)
		grid := [][]int{
			{0, 1, 0, 1, 0}, {1, 1, 1, 0, 0}, {1, 0, 0, 0, 1},
			{0, 1, 0, 0, 1}, {0, 0, 1, 1, 0},
		}
		body := map[string]any{"session_id": session.Id}
		var receipt map[string]any
		for _, legal := range [][][]int{grid, {grid[0], grid[1], grid[3], grid[2], grid[4]}} {
			for name, bad := range map[string][][]int{
				"uneven":   {{1, 0, 0, 1, 0}, grid[1], grid[3], grid[3], grid[4]},
				"floating": {grid[0], grid[1], grid[2], grid[4], grid[3]},
				"column":   {grid[0], grid[1], grid[3], grid[3], grid[4]},
				"row":      {grid[0], grid[1], {0, 0, 0, 0, 1}, {1, 1, 0, 0, 1}, grid[4]},
			} {
				body["grid"] = bad
				assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameReplayInvalid), p.fails(http.MethodPost, aquariumFinish, body), name)
			}
			body["grid"] = legal
			got := p.ok(http.MethodPost, aquariumFinish, body)
			assert.EqualValues(t, 1, got["score"])
			assert.Zero(t, got["reward"])
			if receipt != nil {
				assert.Equal(t, receipt, got)
			}
			receipt = got
		}
	})
}

func TestAquariumServerClock(t *testing.T) {
	env := aquariumEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		time.Sleep(900 * time.Millisecond)
		for i, minTime := range []time.Duration{6250 * time.Millisecond, 9 * time.Second, 12250 * time.Millisecond} {
			body := aquariumAnswer(t, p, i+1)
			time.Sleep(minTime - time.Nanosecond)
			assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameReplayInvalid), p.fails(http.MethodPost, aquariumFinish, body))
			time.Sleep(time.Nanosecond)
			got := p.ok(http.MethodPost, aquariumFinish, body)
			assert.EqualValues(t, i+1, got["score"])
			assert.Zero(t, got["reward"])
		}
		other := env.player(0, gameTestIpB)
		body := aquariumAnswer(t, other, 2)
		time.Sleep(180*time.Second - time.Nanosecond)
		got := other.ok(http.MethodPost, aquariumFinish, body)
		assert.Zero(t, got["reward"])
		assert.EqualValues(t, 179, got["progress"].(map[string]any)["seconds_today"])
		assert.Equal(t, model.GameRewardLimitedByTime, got["limited_by"])
		time.Sleep(time.Second)
		assert.Equal(t, got, other.ok(http.MethodPost, aquariumFinish, body))
		assert.Zero(t, other.balance())
	})
}

func TestAquariumSubmitReceiptIsPublicEvenAfterExpiry(t *testing.T) {
	env := aquariumEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		time.Sleep(987 * time.Millisecond)
		body := aquariumAnswer(t, p, 2)
		time.Sleep(180 * time.Second)
		first := p.send(http.MethodPost, aquariumSubmit, body)
		assert.Equal(t, "no-store", first.Header().Get("Cache-Control"))
		var response struct {
			Success bool           `json:"success"`
			Data    map[string]any `json:"data"`
		}
		require.NoError(t, common.Unmarshal(first.Body.Bytes(), &response))
		require.True(t, response.Success)
		data := response.Data
		assert.Len(t, data, 10)
		assert.EqualValues(t, body["session_id"], data["session_id"])
		assert.EqualValues(t, 2, data["score"])
		assert.EqualValues(t, 2, data["best_score"])
		assert.EqualValues(t, 1, data["reward"])
		assert.EqualValues(t, 1, data["balance"])
		assert.Equal(t, "", data["limited_by"])
		assert.Contains(t, data, "free_daily_limit")
		assert.Equal(t, map[string]any{"difficulty": 2.0, "size": 6.0, "won": true}, data["detail"])
		assert.Equal(t, map[string]any{
			"daily_rewards": 1.0, "min_seconds_per_coin": 180.0,
			"tiers": []any{map[string]any{"score": 2.0, "coins": 1.0}},
		}, data["rule"])
		assert.Equal(t, map[string]any{
			"plays_today": 1.0, "rewards_today": 1.0, "ip_rewards_today": 1.0,
			"earned_today": 1.0, "free_earned_today": 1.0, "ip_free_earned_today": 1.0,
			"seconds_today": 180.0, "pending_reward": 0.0,
		}, data["progress"])

		require.NoError(t, env.db.Model(&model.GameSession{}).Where("id = ?", body["session_id"]).
			Update("detail", `{"seed":99,"solution":[1],"waterlines":[2],"started_at_ns":42}`).Error)
		time.Sleep(skillSessionTTL * time.Second)
		assert.Equal(t, data, p.ok(http.MethodPost, aquariumFinish, body))
		body["grid"].([][]int)[0][0] ^= 1
		assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameReplayInvalid), p.fails(http.MethodPost, aquariumSubmit, body))
		assert.Equal(t, 1.0, p.balance())
	})
}

func TestAquariumUnstartedSupersededAndExpired(t *testing.T) {
	env := aquariumEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p, other := env.player(0, gameTestIpA), env.player(0, gameTestIpB)
		missing := i18n.Translate(i18n.DefaultLang, i18n.MsgGameSessionNotFound)
		_, grid, err := aquarium.Generate(1, 42)
		require.NoError(t, err)
		assert.Equal(t, missing, p.fails(http.MethodPost, aquariumFinish, map[string]any{"session_id": 1, "grid": grid}))
		old := aquariumAnswer(t, p, 1)
		current := aquariumAnswer(t, p, 2)
		atLimit := aquariumAnswer(t, other, 1)
		time.Sleep(skillSessionTTL * time.Second)
		assert.Equal(t, missing, p.fails(http.MethodPost, aquariumFinish, old))
		assert.Equal(t, missing, other.fails(http.MethodPost, aquariumFinish, current))
		got := other.ok(http.MethodPost, aquariumFinish, atLimit)
		assert.EqualValues(t, 375, got["progress"].(map[string]any)["seconds_today"])
		assert.NotNil(t, p.ok(http.MethodGet, aquariumPath+"/state", nil)["session"])
		time.Sleep(time.Nanosecond)
		assert.Nil(t, p.ok(http.MethodGet, aquariumPath+"/state", nil)["session"])
		assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameSessionExpired), p.fails(http.MethodPost, aquariumFinish, current))
		assert.Zero(t, p.balance())
	})
}

func TestAquariumConcurrentFinishCreditsOnlyOnce(t *testing.T) {
	env := aquariumEnv(t)
	// SQLite serializes writes. Queue the transactions on one connection
	// while racing authenticated requests through the real router.
	db, err := env.db.DB()
	require.NoError(t, err)
	db.SetMaxOpenConns(1)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		body := aquariumAnswer(t, player, 3)
		time.Sleep(180 * time.Second)

		var responses [8]map[string]any
		var wg sync.WaitGroup
		start := make(chan struct{})
		for i := range responses {
			wg.Go(func() {
				<-start
				responses[i] = player.call(http.MethodPost, aquariumFinish, body)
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
		next := aquariumAnswer(t, player, 2)
		time.Sleep(180 * time.Second)
		second := player.ok(http.MethodPost, aquariumFinish, next)
		assert.Zero(t, second["reward"])
		assert.EqualValues(t, 2, second["progress"].(map[string]any)["plays_today"])
		assert.Equal(t, 1.0, player.balance())
		var entries int64
		require.NoError(t, env.db.Model(&model.GameCoinLog{}).Where("user_id = ? AND type = ?", player.user.Id, model.GameCoinLogTypeGameReward).Count(&entries).Error)
		assert.EqualValues(t, 1, entries)
	})
}

func TestAquariumConcurrentAlternativeSolutionsAndWrongBoards(t *testing.T) {
	env := aquariumEnv(t)
	db, err := env.db.DB()
	require.NoError(t, err)
	db.SetMaxOpenConns(1)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		board, grid, err := aquarium.Generate(2, 467)
		require.NoError(t, err)
		// Two pairs of tanks can exchange a layer without changing any clue.
		alternate := [][]int{grid[0], {1, 1, 1, 0, 0, 0}, grid[2], grid[3], {0, 1, 0, 0, 0, 1}, grid[5]}
		require.NotEqual(t, grid, alternate)
		require.True(t, aquarium.Verify(board, alternate))
		_, wrong, err := aquarium.Generate(2, 42)
		require.NoError(t, err)
		require.False(t, aquarium.Verify(board, wrong))
		// Simulate an older session or a different server process.
		state, err := common.Marshal(aquariumState{Puzzle: board, StartedAtNS: time.Now().UnixNano()})
		require.NoError(t, err)
		session, err := model.CreateGameSession(player.user.Id, gameAquarium, 467, string(state))
		require.NoError(t, err)
		time.Sleep(180 * time.Second)
		var receipt map[string]any
		for range 2 {
			var responses [8]map[string]any
			var wg sync.WaitGroup
			start := make(chan struct{})
			for i := range responses {
				wg.Go(func() {
					<-start
					path := []string{aquariumSubmit, aquariumFinish}[i%2]
					answer := [][][]int{grid, alternate, wrong, wrong}[i%4]
					responses[i] = player.call(http.MethodPost, path, map[string]any{"session_id": session.Id, "grid": answer})
				})
			}
			close(start)
			wg.Wait()
			for i, response := range responses {
				if i%4 >= 2 {
					assert.Equal(t, false, response["success"])
					assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameReplayInvalid), response["message"])
					assert.Nil(t, response["data"])
					continue
				}
				require.Equal(t, true, response["success"])
				if receipt == nil {
					receipt = response["data"].(map[string]any)
					assert.EqualValues(t, 1, receipt["reward"])
					assert.EqualValues(t, 1, receipt["progress"].(map[string]any)["plays_today"])
				}
				assert.Equal(t, receipt, response["data"])
			}
			assert.Equal(t, 1.0, player.balance())
		}
	})
}

func TestAquariumOlderConcurrentStartCannotResumeAfterNewerFinish(t *testing.T) {
	env := aquariumEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		old := aquariumAnswer(t, p, 2)
		// Two concurrent inserts can both survive the delete of the previous
		// playing session. Reproduce the committed rows without timing the DB.
		newer, err := model.GetPlayingGameSession(p.user.Id, gameAquarium)
		require.NoError(t, err)
		require.NotNil(t, newer)
		newer.Id = 0
		require.NoError(t, env.db.Create(newer).Error)
		require.Greater(t, newer.Id, old["session_id"].(int))
		active := p.ok(http.MethodGet, aquariumPath+"/state", nil)["session"].(map[string]any)
		assert.EqualValues(t, newer.Id, active["session_id"])
		time.Sleep(179 * time.Second)
		receipt := p.ok(http.MethodPost, aquariumSubmit, map[string]any{"session_id": newer.Id, "grid": old["grid"]})
		assert.EqualValues(t, 179, receipt["progress"].(map[string]any)["seconds_today"])
		assert.Zero(t, receipt["reward"])
		time.Sleep(time.Second)
		assert.Nil(t, p.ok(http.MethodGet, aquariumPath+"/state", nil)["session"])
		assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameSessionNotFound), p.fails(http.MethodPost, aquariumSubmit, old))
		assert.Zero(t, p.balance())
	})
}
