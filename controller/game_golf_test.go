package controller

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"testing/synctest"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/golf"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const golfPath = "/api/game/golf"

func TestGolfDisabled(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, gameSetting(nil))
	player := env.player(0, gameTestIpA)
	for _, centerEnabled := range []bool{true, false} {
		operation_setting.SetGameSettingForTest(gameSetting(func(s *operation_setting.GameSetting) {
			s.Enabled = centerEnabled
			s.Golf.Enabled = !centerEnabled
		}))
		player.fails(http.MethodGet, golfPath, nil)
		disabled := gameMessage(i18n.MsgGamePlayDisabled)
		assert.Equal(t, disabled, player.fails(http.MethodPost, golfPath+"/start", map[string]int{"difficulty": 1}))
		assert.Equal(t, disabled, player.fails(http.MethodPost, golfPath+"/finish", map[string]int{"session_id": 1}))
	}
}

func TestGolfStartAndSettleOnce(t *testing.T) {
	env := newGameTestEnv(t, gameSetting(func(s *operation_setting.GameSetting) { s.Golf.Enabled = true }))
	player := env.player(0, gameTestIpA)
	info := player.ok(http.MethodGet, golfPath, nil)
	assert.Equal(t, "skill", info["kind"])
	assert.Equal(t, []any{
		map[string]any{"difficulty": 1.0, "rows": 4.0, "wrap": true},
		map[string]any{"difficulty": 2.0, "rows": 5.0, "wrap": true},
		map[string]any{"difficulty": 3.0, "rows": 5.0, "wrap": false},
	}, info["levels"])
	assert.EqualValues(t, 4, info["max_actions_per_second"])
	for _, bad := range []any{nil, 0, 4, 1.5, "2"} {
		player.fails(http.MethodPost, golfPath+"/start", map[string]any{"difficulty": bad})
	}
	player.fails(http.MethodPost, golfPath+"/start", json.RawMessage(`{"difficulty":null,"difficulty":1}`))
	player.fails(http.MethodPost, golfPath+"/start", map[string]int{"difficulty": 2, "seed": 3})
	secondsToday := 0
	for _, tc := range []struct{ difficulty, reward int }{{1, 0}, {2, 1}, {3, 0}} {
		start := player.ok(http.MethodPost, golfPath+"/start", map[string]int{"difficulty": tc.difficulty})
		require.Len(t, start, 5) // No seed or solution.
		session, err := model.GetUserGameSession(player.user.Id, gameGolf, int(start["session_id"].(float64)))
		require.NoError(t, err)
		g, err := golf.New(uint32(session.Seed), tc.difficulty)
		require.NoError(t, err)
		data, err := common.Marshal(start)
		require.NoError(t, err)
		var public golf.Game
		require.NoError(t, common.Unmarshal(data, &public))
		assert.Equal(t, tc.difficulty, public.Difficulty)
		assert.Equal(t, g.Board, public.Board)
		assert.Equal(t, g.Stock, public.Stock)
		assert.Equal(t, g.Waste, public.Waste)
		ageSession(t, env, start["session_id"], 600)
		actions := g.Solution()
		body := map[string]any{"session_id": session.Id, "actions": actions}
		result := player.ok(http.MethodPost, golfPath+"/finish", body)
		for _, a := range actions {
			require.True(t, g.Apply(a))
		}
		assert.EqualValues(t, tc.difficulty, result["score"])
		assert.Equal(t, map[string]any{
			"difficulty": float64(tc.difficulty), "won": true, "stock_left": float64(len(g.Stock)), "perfect": g.Perfect(),
			"points": float64(g.Points), "best_streak": float64(g.BestStreak),
		}, result["detail"])
		secondsToday += len(actions) * 5
		assert.EqualValues(t, secondsToday, result["progress"].(map[string]any)["seconds_today"])
		assert.EqualValues(t, tc.reward, result["reward"])
		assert.Equal(t, result, player.ok(http.MethodPost, golfPath+"/finish", body))
		body["actions"] = nil
		player.fails(http.MethodPost, golfPath+"/finish", body)
	}
	assert.Equal(t, 1.0, player.balance())
}

func TestGameGolfRejectsIllegalActions(t *testing.T) {
	env := newGameTestEnv(t, gameSetting(func(s *operation_setting.GameSetting) { s.Golf.Enabled = true }))
	player := env.player(0, gameTestIpA)
	session, err := model.CreateGameSession(player.user.Id, gameGolf, 0, `{"difficulty":1}`)
	require.NoError(t, err)
	require.NoError(t, env.db.Model(session).Update("created_at", common.GetTimestamp()-600).Error)
	g, err := golf.New(0, 1)
	require.NoError(t, err)
	actions := g.Solution()
	wire := make([]any, len(actions))
	zero, draw := -1, -1
	for i, a := range actions {
		wire[i] = a
		if a.Type == "draw" {
			draw = i
		} else if *a.Col == 0 {
			zero = i
		}
	}
	require.Positive(t, zero)
	require.Positive(t, draw)
	body := map[string]any{"session_id": session.Id, "actions": wire}
	for _, bad := range []any{nil, 0, 2, "1"} {
		body["difficulty"] = bad
		player.fails(http.MethodPost, golfPath+"/finish", body)
	}
	body["difficulty"] = 1
	for _, bad := range []any{nil, wire[:len(wire)-1], append(wire, actions[0]), make([]any, 52)} {
		body["actions"] = bad
		player.fails(http.MethodPost, golfPath+"/finish", body)
	}
	body["actions"] = wire
	// Column 0 is the only legal opener. A draw here must fail even
	// though the stock is full.
	for _, bad := range []any{nil, actions[draw], map[string]any{"type": "play", "col": 1},
		map[string]any{"type": "play", "col": -1}, map[string]any{"type": "play", "col": 7},
		map[string]any{"type": "undo"},
		json.RawMessage(`{"type":"play","col":null,"c\u006fl":0}`)} {
		wire[0] = bad
		player.fails(http.MethodPost, golfPath+"/finish", body)
	}
	wire[0] = actions[0]
	wire[zero] = map[string]any{"type": "play", "col": nil}
	player.fails(http.MethodPost, golfPath+"/finish", body)
	wire[zero] = actions[zero]
	wire[draw] = map[string]any{"type": "draw", "col": nil}
	player.fails(http.MethodPost, golfPath+"/finish", body)
	wire[draw] = actions[draw]
	env.player(0, gameTestIpB).fails(http.MethodPost, golfPath+"/finish", body)
	current, err := model.GetUserGameSession(player.user.Id, gameGolf, session.Id)
	require.NoError(t, err)
	assert.Equal(t, model.GameSessionStatusPlaying, current.Status)
	assert.Zero(t, player.balance())
	assert.EqualValues(t, 1, player.ok(http.MethodPost, golfPath+"/finish", body)["score"])
}

func TestGameGolfSessionBoundaries(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, gameSetting(func(s *operation_setting.GameSetting) { s.Golf.Enabled = true }))
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		g, err := golf.New(2, 2)
		require.NoError(t, err)
		actions := g.Solution()
		other, err := model.CreateGameSession(player.user.Id, gameSpider, 2, `{"difficulty":2}`)
		require.NoError(t, err)
		old, err := model.CreateGameSession(player.user.Id, gameGolf, 2, `{"difficulty":2}`)
		require.NoError(t, err)
		current, err := model.CreateGameSession(player.user.Id, gameGolf, 2, `{"difficulty":2}`)
		require.NoError(t, err)
		peer := env.player(0, gameTestIpB)
		boundary, err := model.CreateGameSession(peer.user.Id, gameGolf, 2, `{"difficulty":2}`)
		require.NoError(t, err)
		time.Sleep(180 * time.Second)
		body := map[string]any{"actions": actions}
		for _, id := range []int{other.Id, old.Id, current.Id + 1} {
			body["session_id"] = id
			assert.Equal(t, gameMessage(i18n.MsgGameSessionNotFound), player.fails(http.MethodPost, golfPath+"/finish", body))
		}
		body["session_id"] = current.Id
		wire, err := common.Marshal(body)
		require.NoError(t, err)
		// Send raw bytes here: the normal test client re-encodes JSON,
		// rejecting trailing documents and stripping oversized whitespace.
		for _, raw := range []string{
			strings.Replace(string(wire), `"actions":`, `"acti\u006fns":null,"actions":`, 1),
			string(wire) + `{}`,
			string(wire) + strings.Repeat(" ", gameRequestMaxBytes),
		} {
			w := httptest.NewRecorder()
			c, _ := gin.CreateTestContext(w)
			c.Set("id", player.user.Id)
			c.Request = httptest.NewRequest(http.MethodPost, golfPath+"/finish", strings.NewReader(raw))
			FinishGolf(c)
			var response map[string]any
			require.NoError(t, common.Unmarshal(w.Body.Bytes(), &response))
			assert.Equal(t, false, response["success"])
			assert.Equal(t, gameMessage(i18n.MsgGameReplayInvalid), response["message"])
		}
		time.Sleep((skillSessionTTL - 180) * time.Second)
		atLimit := map[string]any{"session_id": boundary.Id, "actions": actions}
		receipt := peer.ok(http.MethodPost, golfPath+"/finish", atLimit)
		assert.EqualValues(t, 1, receipt["reward"])
		time.Sleep(time.Nanosecond)
		assert.Equal(t, receipt, peer.ok(http.MethodPost, golfPath+"/finish", atLimit))
		assert.Equal(t, gameMessage(i18n.MsgGameSessionExpired), player.fails(http.MethodPost, golfPath+"/finish", body))
		stored, err := model.GetUserGameSession(player.user.Id, gameGolf, current.Id)
		require.NoError(t, err)
		assert.Equal(t, model.GameSessionStatusPlaying, stored.Status)
		assert.Zero(t, player.balance())
	})
}

func TestGameGolfRejectsFastClear(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, gameSetting(func(s *operation_setting.GameSetting) { s.Golf.Enabled = true }))
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		// An integer Unix timestamp would accept each request up to 750ms early.
		time.Sleep(750 * time.Millisecond)
		secondsToday := 0
		for _, tc := range []struct {
			seed                     uint32
			difficulty, firstAllowed int
		}{
			{0, 1, 9},   // 42 actions at four per second, with two seconds of clock slack.
			{1, 2, 11},  // 51 actions, last stock card
			{59, 3, 8},  // 40 actions, exact rate boundary
			{473, 3, 7}, // 35 actions, perfect clear
		} {
			state, err := common.Marshal(golfSession{Difficulty: tc.difficulty, StartedAtNS: time.Now().UnixNano()})
			require.NoError(t, err)
			session, err := model.CreateGameSession(player.user.Id, gameGolf, tc.seed, string(state))
			require.NoError(t, err)
			g, err := golf.New(tc.seed, tc.difficulty)
			require.NoError(t, err)
			body := map[string]any{"session_id": session.Id, "actions": g.Solution()}
			time.Sleep(250 * time.Millisecond)
			assert.Equal(t, gameMessage(i18n.MsgGameReplayInvalid), player.fails(http.MethodPost, golfPath+"/finish", body))
			time.Sleep(time.Duration(tc.firstAllowed)*time.Second - 250*time.Millisecond - time.Nanosecond)
			assert.Equal(t, gameMessage(i18n.MsgGameReplayInvalid), player.fails(http.MethodPost, golfPath+"/finish", body))
			time.Sleep(time.Nanosecond)
			result := player.ok(http.MethodPost, golfPath+"/finish", body)
			secondsToday += tc.firstAllowed
			assert.EqualValues(t, secondsToday, result["progress"].(map[string]any)["seconds_today"])
			assert.EqualValues(t, 0, result["reward"])
		}
		assert.Zero(t, player.balance())
	})
}

func TestGolfFinishRejectsForgedResultsAndChangedRetries(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, gameSetting(func(s *operation_setting.GameSetting) { s.Golf.Enabled = true }))
	p := env.player(0, gameTestIpA)
	// Seed 1 gives exactly the same deck at both levels, but the medium
	// solution plays an ace on a king on move 17.
	medium, err := golf.New(1, 2)
	require.NoError(t, err)
	hard, err := golf.New(1, 3)
	require.NoError(t, err)
	require.Equal(t, medium.Board, hard.Board)
	require.Equal(t, medium.Stock, hard.Stock)
	require.Equal(t, medium.Waste, hard.Waste)
	session, err := model.CreateGameSession(p.user.Id, gameGolf, 1, `{"difficulty":3}`)
	require.NoError(t, err)
	require.NoError(t, env.db.Model(session).Update("created_at", common.GetTimestamp()-600).Error)
	body := map[string]any{"session_id": session.Id, "actions": hard.Solution()}
	invalid := gameMessage(i18n.MsgGameReplayInvalid)
	for _, field := range []string{"points", "score", "stock_left", "remaining", "elapsed", "seed", "reward"} {
		body[field] = 999
		assert.Equal(t, invalid, p.fails(http.MethodPost, golfPath+"/finish", body))
		delete(body, field)
	}
	tooMany := make([]golf.Action, 52)
	for i := range tooMany {
		tooMany[i] = golf.Action{Type: "draw"}
	}
	for _, bad := range []any{tooMany, "[]", map[string]any{"0": hard.Solution()}, medium.Solution()} {
		body["actions"] = bad
		assert.Equal(t, invalid, p.fails(http.MethodPost, golfPath+"/finish", body))
	}
	assert.Zero(t, p.balance())
	body["actions"] = hard.Solution()
	result := p.ok(http.MethodPost, golfPath+"/finish", body)
	assert.EqualValues(t, 1, result["reward"])
	body["actions"] = medium.Solution()
	assert.Equal(t, invalid, p.fails(http.MethodPost, golfPath+"/finish", body))
	body["actions"] = hard.Solution()
	body["difficulty"] = 2
	assert.Equal(t, invalid, p.fails(http.MethodPost, golfPath+"/finish", body))
	body["difficulty"] = 3
	assert.Equal(t, result, p.ok(http.MethodPost, golfPath+"/finish", body))
	assert.Equal(t, 1.0, p.balance())
}

func TestGolfFinishLateIllegalMoves(t *testing.T) {
	env := newGameTestEnv(t, gameSetting(func(s *operation_setting.GameSetting) { s.Golf.Enabled = true }))
	p := env.player(0, gameTestIpA)
	g, err := golf.New(7, 1)
	require.NoError(t, err)
	session, err := model.CreateGameSession(p.user.Id, gameGolf, 7, `{"difficulty":1}`)
	require.NoError(t, err)
	require.NoError(t, env.db.Model(session).Update("created_at", common.GetTimestamp()-600).Error)
	for _, tc := range []struct {
		index int
		move  golf.Action
	}{
		{18, golf.Action{Type: "play", Col: new(0)}}, // Column 0 already cleared.
		{50, golf.Action{Type: "draw"}},              // No stock left.
	} {
		moves := g.Solution()
		moves[tc.index] = tc.move
		p.fails(http.MethodPost, golfPath+"/finish", map[string]any{"session_id": session.Id, "actions": moves})
	}
	result := p.ok(http.MethodPost, golfPath+"/finish", map[string]any{"session_id": session.Id, "actions": g.Solution()})
	assert.EqualValues(t, 0, result["detail"].(map[string]any)["stock_left"])
	assert.EqualValues(t, 1, result["progress"].(map[string]any)["plays_today"])
}

func TestGolfServerClockAndRewardBoundary(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, gameSetting(func(s *operation_setting.GameSetting) { s.Golf.Enabled = true }))
	synctest.Test(t, func(t *testing.T) {
		time.Sleep(900 * time.Millisecond)
		for _, tc := range []struct {
			ip            string
			total, reward int
		}{{gameTestIpA, 179, 0}, {gameTestIpB, 180, 1}} {
			p := env.player(0, tc.ip)
			start := p.ok(http.MethodPost, golfPath+"/start", map[string]int{"difficulty": 1})
			session, err := model.GetUserGameSession(p.user.Id, gameGolf, int(start["session_id"].(float64)))
			require.NoError(t, err)
			g, err := golf.New(uint32(session.Seed), 1)
			require.NoError(t, err)
			// More than enough for even the longest clear. Crossing the
			// 13th Unix second must only credit 12 full seconds of play.
			time.Sleep(13*time.Second - time.Nanosecond)
			first := p.ok(http.MethodPost, golfPath+"/finish", map[string]any{"session_id": session.Id, "actions": g.Solution()})
			assert.EqualValues(t, 12, first["progress"].(map[string]any)["seconds_today"])
			assert.EqualValues(t, 0, first["reward"])

			g, err = golf.New(0, 2)
			require.NoError(t, err)
			session, err = model.CreateGameSession(p.user.Id, gameGolf, 0, `{"difficulty":2}`)
			require.NoError(t, err)
			time.Sleep(time.Duration(tc.total-12) * time.Second)
			second := p.ok(http.MethodPost, golfPath+"/finish", map[string]any{"session_id": session.Id, "actions": g.Solution()})
			progress := second["progress"].(map[string]any)
			assert.EqualValues(t, tc.total, progress["seconds_today"])
			assert.EqualValues(t, 1-tc.reward, progress["pending_reward"])
			assert.EqualValues(t, tc.reward, second["reward"])
			assert.EqualValues(t, tc.reward, p.balance())
		}
	})
}

func TestGolfConcurrentFinish(t *testing.T) {
	env := newGameTestEnv(t, gameSetting(func(s *operation_setting.GameSetting) { s.Golf.Enabled = true }))
	p := env.player(0, gameTestIpA)
	// Race independent HTTP requests while queuing SQLite's single writer.
	pool, err := env.db.DB()
	require.NoError(t, err)
	pool.SetMaxOpenConns(1)
	session, err := model.CreateGameSession(p.user.Id, gameGolf, 0, `{"difficulty":2}`)
	require.NoError(t, err)
	require.NoError(t, env.db.Model(session).Update("created_at", common.GetTimestamp()-600).Error)
	g, err := golf.New(0, 2)
	require.NoError(t, err)
	body := map[string]any{"session_id": session.Id, "actions": g.Solution()}
	var responses [4]map[string]any
	var wg sync.WaitGroup
	start := make(chan struct{})
	for i := range responses {
		wg.Go(func() {
			<-start
			responses[i] = p.call(http.MethodPost, golfPath+"/finish", body)
		})
	}
	close(start)
	wg.Wait()
	for _, response := range responses {
		require.Equal(t, true, response["success"])
		assert.Equal(t, responses[0], response)
	}
	result := responses[0]["data"].(map[string]any)
	assert.EqualValues(t, 1, result["reward"])
	progress := result["progress"].(map[string]any)
	assert.EqualValues(t, 1, progress["plays_today"])
	assert.EqualValues(t, 1, progress["rewards_today"])
	assert.EqualValues(t, 245, progress["seconds_today"])
	assert.Equal(t, 1.0, p.balance())
	var logs []model.GameCoinLog
	require.NoError(t, env.db.Where("user_id = ? AND type = ?", p.user.Id, model.GameCoinLogTypeGameReward).Find(&logs).Error)
	require.Len(t, logs, 1)
	assert.Equal(t, 1.0, coinsOf(t, logs[0].Amount))
}
