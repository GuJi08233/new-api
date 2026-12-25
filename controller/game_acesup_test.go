package controller

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"sync"
	"testing"
	"testing/synctest"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/acesup"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const acesUpPath = "/api/game/acesup"

func acesUpEnv(t *testing.T) *gameTestEnv {
	t.Helper()
	require.NoError(t, i18n.Init())
	return newGameTestEnv(t, gameSetting(func(s *operation_setting.GameSetting) { s.AcesUp.Enabled = true }))
}

func acesUpRound(t *testing.T, p *gamePlayer, seed uint32, difficulty int, age time.Duration) (*model.GameSession, []acesup.Action) {
	t.Helper()
	start := time.Now().Add(-age)
	state, err := common.Marshal(acesUpSession{Difficulty: difficulty, StartedAtNS: start.UnixNano()})
	require.NoError(t, err)
	session, err := model.CreateGameSession(p.user.Id, gameAcesUp, seed, string(state))
	require.NoError(t, err)
	require.NoError(t, p.env.db.Model(session).Update("created_at", start.Unix()).Error)
	g, err := acesup.New(seed, difficulty)
	require.NoError(t, err)
	return session, g.Solution()
}

func TestAcesUpDisabled(t *testing.T) {
	p := acesUpEnv(t).player(0, gameTestIpA)
	for _, enabled := range []bool{true, false} {
		operation_setting.SetGameSettingForTest(gameSetting(func(s *operation_setting.GameSetting) {
			s.Enabled = enabled
			s.AcesUp.Enabled = !enabled
		}))
		p.fails(http.MethodGet, acesUpPath, nil)
		disabled := gameMessage(i18n.MsgGamePlayDisabled)
		assert.Equal(t, disabled, p.fails(http.MethodGet, acesUpPath+"/state", nil))
		assert.Equal(t, disabled, p.fails(http.MethodPost, acesUpPath+"/start", map[string]int{"difficulty": 1}))
		assert.Equal(t, disabled, p.fails(http.MethodPost, acesUpPath+"/finish", nil))
	}
}

func TestAcesUpPublicDealAndState(t *testing.T) {
	env := acesUpEnv(t)
	p := env.player(0, gameTestIpA)
	peer := env.player(0, gameTestIpB)
	info := p.ok(http.MethodGet, acesUpPath, nil)
	assert.Equal(t, "skill", info["kind"])
	assert.Equal(t, map[string]any{
		"daily_rewards": 1.0, "min_seconds_per_coin": 180.0,
		"tiers": []any{map[string]any{"score": 2.0, "coins": 1.0}},
	}, info["rule"])
	assert.EqualValues(t, 4, info["max_actions_per_second"])
	assert.Equal(t, []any{
		map[string]any{"difficulty": 1.0, "rounds": 8.0},
		map[string]any{"difficulty": 2.0, "rounds": 11.0},
		map[string]any{"difficulty": 3.0, "rounds": 13.0},
	}, info["levels"])
	assert.Nil(t, p.ok(http.MethodGet, acesUpPath+"/state", nil)["session"])
	for _, bad := range []any{nil, 0, 4, 1.5, "2", false} {
		p.fails(http.MethodPost, acesUpPath+"/start", map[string]any{"difficulty": bad})
	}
	p.fails(http.MethodPost, acesUpPath+"/start", json.RawMessage(`{"difficulty":null,"diffic\u0075lty":1}`))
	p.fails(http.MethodPost, acesUpPath+"/start", map[string]int{"difficulty": 2, "seed": 7})
	var prev int
	for d := 1; d <= 3; d++ {
		start := p.ok(http.MethodPost, acesUpPath+"/start", map[string]int{"difficulty": d})
		require.Len(t, start, 4)
		id := int(start["session_id"].(float64))
		session, err := model.GetUserGameSession(p.user.Id, gameAcesUp, id)
		require.NoError(t, err)
		if prev != 0 {
			_, err = model.GetUserGameSession(p.user.Id, gameAcesUp, prev)
			assert.ErrorIs(t, err, model.ErrGameSessionNotFound)
		}
		prev = id
		game, err := acesup.New(uint32(session.Seed), d)
		require.NoError(t, err)
		wire, err := common.Marshal(start)
		require.NoError(t, err)
		var public acesup.Game
		require.NoError(t, common.Unmarshal(wire, &public))
		assert.Equal(t, d, public.Difficulty)
		assert.Equal(t, game.Board, public.Board)
		assert.Equal(t, game.Stock, public.Stock)
		assert.Equal(t, start, p.ok(http.MethodGet, acesUpPath+"/state", nil)["session"])
		assert.Nil(t, peer.ok(http.MethodGet, acesUpPath+"/state", nil)["session"])
		assert.Equal(t, "no-store", p.send(http.MethodGet, acesUpPath+"/state", nil).Header().Get("Cache-Control"))
		assert.Equal(t, gameMessage(i18n.MsgGameSessionNotFound), peer.fails(http.MethodPost, acesUpPath+"/finish", map[string]any{"session_id": id, "actions": game.Solution()}))
	}
}

func TestGameAcesUpStrictFinishAndRetries(t *testing.T) {
	p := acesUpEnv(t).player(0, gameTestIpA)
	session, actions := acesUpRound(t, p, 0, 2, 10*time.Minute)
	body := map[string]any{"session_id": session.Id, "actions": actions}
	invalid := gameMessage(i18n.MsgGameReplayInvalid)
	for _, field := range []string{"score", "elapsed", "reward", "seed", "board", "stock"} {
		body[field] = 123
		assert.Equal(t, invalid, p.fails(http.MethodPost, acesUpPath+"/finish", body))
		delete(body, field)
	}
	for _, bad := range []any{nil, 1, 4, "2"} {
		body["difficulty"] = bad
		assert.Equal(t, invalid, p.fails(http.MethodPost, acesUpPath+"/finish", body))
	}
	body["difficulty"] = 2
	late := slices.Clone(actions)
	late[len(late)-1] = acesup.Action{Type: "deal"}
	for _, bad := range []any{nil, "[]", actions[:len(actions)-1], late} {
		body["actions"] = bad
		assert.Equal(t, invalid, p.fails(http.MethodPost, acesUpPath+"/finish", body))
	}
	// Every action, including the final clear, would otherwise be valid.
	// The 257-step replay fits inside the request byte limit.
	firstPile := *actions[0].Pile
	steps := []acesup.Action{actions[0]}
	for range 100 {
		steps = append(steps, acesup.Action{Type: "move", From: new(0), To: &firstPile}, acesup.Action{Type: "move", From: &firstPile, To: new(0)})
	}
	steps = append(steps, actions[1:]...)
	require.Len(t, steps, acesup.MaxActions+1)
	body["actions"] = steps
	assert.Equal(t, invalid, p.fails(http.MethodPost, acesUpPath+"/finish", body))
	assert.Zero(t, p.balance())
	body["actions"] = actions
	receipt := p.ok(http.MethodPost, acesUpPath+"/finish", body)
	assert.EqualValues(t, 1, receipt["reward"])
	assert.EqualValues(t, 2, receipt["score"])
	assert.Equal(t, map[string]any{
		"difficulty": 2.0, "won": true, "deals": 10.0, "discarded": 40.0, "moves": float64(len(actions) - 50), "stock_left": 0.0,
	}, receipt["detail"])
	assert.Nil(t, p.ok(http.MethodGet, acesUpPath+"/state", nil)["session"])
	body["actions"] = late
	assert.Equal(t, invalid, p.fails(http.MethodPost, acesUpPath+"/finish", body))
	body["actions"] = actions
	body["difficulty"] = 3
	assert.Equal(t, invalid, p.fails(http.MethodPost, acesUpPath+"/finish", body))
	delete(body, "difficulty")
	assert.Equal(t, receipt, p.ok(http.MethodPost, acesUpPath+"/finish", body))
	assert.Equal(t, 1.0, p.balance())
}

func TestGameAcesUpIllegalSteps(t *testing.T) {
	p := acesUpEnv(t).player(0, gameTestIpA)
	session, actions := acesUpRound(t, p, 0, 1, time.Minute)
	// Both opening discards are diamonds. The next move after discarding
	// both may neither discard an empty pile nor move onto an occupied one.
	for _, tc := range []struct {
		at   int
		step acesup.Action
	}{
		{0, acesup.Action{Type: "discard", Pile: new(-1)}},
		{0, acesup.Action{Type: "discard", Pile: new(4)}},
		{0, acesup.Action{Type: "discard", Pile: new(1)}},
		{2, acesup.Action{Type: "discard", Pile: new(3)}},
		{2, acesup.Action{Type: "move", From: new(0), To: new(3)}},
		{2, acesup.Action{Type: "move", From: new(1), To: new(1)}},
		{2, acesup.Action{Type: "move", From: new(1), To: new(2)}},
		{2, acesup.Action{Type: "move", From: new(4), To: new(0)}},
		{len(actions), acesup.Action{Type: "deal"}},
	} {
		steps := slices.Insert(slices.Clone(actions), tc.at, tc.step)
		body := map[string]any{"session_id": session.Id, "actions": steps}
		assert.Equal(t, gameMessage(i18n.MsgGameReplayInvalid), p.fails(http.MethodPost, acesUpPath+"/finish", body))
	}
	// A valid alternate solution is fine on first submission. Key order,
	// JSON escapes and the optional matching difficulty are immaterial.
	actions[0], actions[1] = actions[1], actions[0]
	body := map[string]any{"session_id": session.Id, "actions": actions}
	receipt := p.ok(http.MethodPost, acesUpPath+"/finish", body)
	body["difficulty"] = 1
	wire, err := common.Marshal(body)
	require.NoError(t, err)
	retry := strings.Replace(string(wire), `{"type":"discard","pile":3}`, `{"p\u0069le":3, "type":"discard"}`, 1)
	require.NotEqual(t, string(wire), retry)
	assert.Equal(t, receipt, p.ok(http.MethodPost, acesUpPath+"/finish", json.RawMessage(retry)))
	// The original solution still clears this deal but is not the one
	// that was settled, even though it produces exactly the same counts.
	actions[0], actions[1] = actions[1], actions[0]
	assert.Equal(t, gameMessage(i18n.MsgGameReplayInvalid), p.fails(http.MethodPost, acesUpPath+"/finish", body))
}

func TestGameAcesUpMalformedRequests(t *testing.T) {
	p := acesUpEnv(t).player(0, gameTestIpA)
	session, actions := acesUpRound(t, p, 0, 1, 10*time.Minute)
	wire, err := common.Marshal(map[string]any{"session_id": session.Id, "actions": actions})
	require.NoError(t, err)
	body := string(wire)
	// Send raw bytes so the test client does not compact or parse them.
	for _, raw := range []string{
		"null", "[]", body[:len(body)-1], body + " null",
		body + "{}", body + strings.Repeat(" ", gameRequestMaxBytes),
		strings.Replace(body, `"actions":[`, `"actions":[null,`, 1),
		strings.Replace(body, `"actions":[`, `"actions":[{"type":"discard","pile":null},`, 1),
		strings.Replace(body, `"actions":[`, `"actions":[{"type":"move","from":0,"to":null},`, 1),
		strings.Replace(body, `"session_id":`, `"session_id":0,"session_id":`, 1),
		strings.Replace(body, `"actions":`, `"acti\u006fns":null,"actions":`, 1),
		strings.Replace(body, `"pile":0`, `"pile":null,"p\u0069le":0`, 1),
		strings.Replace(body, `"from":`, `"from":null,"from":`, 1),
		strings.Replace(body, `"type":"deal"`, `"type":"deal","to":null`, 1),
		strings.Replace(body, `"pile":0`, `"pile":1`, 1),
	} {
		w := httptest.NewRecorder()
		c, _ := gin.CreateTestContext(w)
		c.Set("id", p.user.Id)
		c.Request = httptest.NewRequest(http.MethodPost, acesUpPath+"/finish", strings.NewReader(raw))
		FinishAcesUp(c)
		var response map[string]any
		require.NoError(t, common.Unmarshal(w.Body.Bytes(), &response))
		assert.Equal(t, false, response["success"])
		assert.Equal(t, gameMessage(i18n.MsgGameReplayInvalid), response["message"])
	}
	assert.NotNil(t, p.ok(http.MethodGet, acesUpPath+"/state", nil)["session"])
}

func TestAcesUpClockRateAndExpiry(t *testing.T) {
	env := acesUpEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		time.Sleep(750 * time.Millisecond)
		total := 0
		for d := 1; d <= 3; d++ {
			start := p.ok(http.MethodPost, acesUpPath+"/start", map[string]int{"difficulty": d})
			session, err := model.GetUserGameSession(p.user.Id, gameAcesUp, int(start["session_id"].(float64)))
			require.NoError(t, err)
			g, err := acesup.New(uint32(session.Seed), d)
			require.NoError(t, err)
			actions := g.Solution()
			first := (len(actions)+3)/4 - 2
			body := map[string]any{"session_id": session.Id, "actions": actions}
			time.Sleep(250 * time.Millisecond)
			assert.Equal(t, gameMessage(i18n.MsgGameReplayInvalid), p.fails(http.MethodPost, acesUpPath+"/finish", body))
			time.Sleep(time.Duration(first)*time.Second - 250*time.Millisecond - time.Nanosecond)
			assert.Equal(t, gameMessage(i18n.MsgGameReplayInvalid), p.fails(http.MethodPost, acesUpPath+"/finish", body))
			time.Sleep(time.Nanosecond)
			result := p.ok(http.MethodPost, acesUpPath+"/finish", body)
			total += first
			assert.EqualValues(t, total, result["progress"].(map[string]any)["seconds_today"])
			assert.EqualValues(t, 0, result["reward"])
		}
		peer := env.player(0, gameTestIpB)
		session, actions := acesUpRound(t, p, 0, 2, 0)
		atLimit, _ := acesUpRound(t, peer, 0, 2, 0)
		time.Sleep(skillSessionTTL * time.Second)
		body := map[string]any{"session_id": atLimit.Id, "actions": actions}
		receipt := peer.ok(http.MethodPost, acesUpPath+"/finish", body)
		assert.EqualValues(t, 1, receipt["reward"])
		assert.NotNil(t, p.ok(http.MethodGet, acesUpPath+"/state", nil)["session"])
		time.Sleep(time.Nanosecond)
		assert.Equal(t, receipt, peer.ok(http.MethodPost, acesUpPath+"/finish", body))
		assert.Nil(t, p.ok(http.MethodGet, acesUpPath+"/state", nil)["session"])
		body["session_id"] = session.Id
		assert.Equal(t, gameMessage(i18n.MsgGameSessionExpired), p.fails(http.MethodPost, acesUpPath+"/finish", body))
		assert.Zero(t, p.balance())
	})
}

func TestAcesUpRewardBoundary(t *testing.T) {
	env := acesUpEnv(t)
	synctest.Test(t, func(t *testing.T) {
		time.Sleep(900 * time.Millisecond)
		for _, tc := range []struct {
			ip              string
			delta           time.Duration
			seconds, reward int
		}{
			{gameTestIpA, -time.Nanosecond, 179, 0}, {gameTestIpB, 0, 180, 1},
		} {
			p := env.player(0, tc.ip)
			session, actions := acesUpRound(t, p, 80, 3, 0)
			time.Sleep(180*time.Second + tc.delta)
			result := p.ok(http.MethodPost, acesUpPath+"/finish", map[string]any{"session_id": session.Id, "actions": actions})
			progress := result["progress"].(map[string]any)
			assert.EqualValues(t, tc.seconds, progress["seconds_today"])
			assert.EqualValues(t, 1-tc.reward, progress["pending_reward"])
			assert.EqualValues(t, 1, progress["rewards_today"])
			assert.EqualValues(t, tc.reward, result["reward"])
			assert.EqualValues(t, tc.reward, p.balance())
			if tc.reward == 0 {
				// Time carries over to the next clear. Even an easy round can
				// release a pending coin without granting a second claim.
				session, actions = acesUpRound(t, p, 0, 1, 0)
				time.Sleep(time.Minute)
				paid := p.ok(http.MethodPost, acesUpPath+"/finish", map[string]any{"session_id": session.Id, "actions": actions})
				assert.EqualValues(t, 1, paid["reward"])
				assert.EqualValues(t, 0, paid["progress"].(map[string]any)["pending_reward"])
				assert.Equal(t, 1.0, p.balance())
			}
			peer := env.player(0, tc.ip)
			session, actions = acesUpRound(t, peer, 80, 3, 0)
			time.Sleep(180 * time.Second)
			limited := peer.ok(http.MethodPost, acesUpPath+"/finish", map[string]any{"session_id": session.Id, "actions": actions})
			assert.Equal(t, "ip", limited["limited_by"])
			assert.EqualValues(t, 0, limited["reward"])
			assert.Zero(t, peer.balance())
		}
	})
}

func TestAcesUpConcurrentFinish(t *testing.T) {
	env := acesUpEnv(t)
	p := env.player(0, gameTestIpA)
	// Race independent HTTP requests while queuing SQLite's single writer.
	pool, err := env.db.DB()
	require.NoError(t, err)
	pool.SetMaxOpenConns(1)
	session, actions := acesUpRound(t, p, 0, 2, 10*time.Minute)
	body := map[string]any{"session_id": session.Id, "actions": actions}
	var responses [4]map[string]any
	var wg sync.WaitGroup
	start := make(chan struct{})
	for i := range responses {
		wg.Go(func() {
			<-start
			responses[i] = p.call(http.MethodPost, acesUpPath+"/finish", body)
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
	assert.EqualValues(t, 250, progress["seconds_today"])
	assert.Equal(t, 1.0, p.balance())
	var logs []model.GameCoinLog
	require.NoError(t, env.db.Where("user_id = ? AND type = ?", p.user.Id, model.GameCoinLogTypeGameReward).Find(&logs).Error)
	require.Len(t, logs, 1)
	assert.Equal(t, 1.0, coinsOf(t, logs[0].Amount))
}

func TestAcesUpConcurrentDistinctClears(t *testing.T) {
	env := acesUpEnv(t)
	p := env.player(0, gameTestIpA)
	pool, err := env.db.DB()
	require.NoError(t, err)
	pool.SetMaxOpenConns(1)
	session, actions := acesUpRound(t, p, 1, 2, 3*time.Minute)
	// Two legal clears with identical counts, but different discard order.
	alternate := slices.Clone(actions)
	alternate[0], alternate[1] = alternate[1], alternate[0]
	_, err = acesup.Replay(1, 2, alternate)
	require.NoError(t, err)
	requests := []map[string]any{
		{"session_id": session.Id, "actions": actions},
		{"session_id": session.Id, "actions": alternate},
	}
	var responses [2]map[string]any
	var wg sync.WaitGroup
	start := make(chan struct{})
	for i, body := range requests {
		wg.Go(func() {
			<-start
			responses[i] = p.call(http.MethodPost, acesUpPath+"/finish", body)
		})
	}
	close(start)
	wg.Wait()
	require.NotEqual(t, responses[0]["success"], responses[1]["success"])
	for i, response := range responses {
		if response["success"] == false {
			assert.Equal(t, gameMessage(i18n.MsgGameReplayInvalid), response["message"])
			assert.NotContains(t, response, "data")
		}
		assert.Equal(t, response, p.call(http.MethodPost, acesUpPath+"/finish", requests[i]))
	}
	assert.Equal(t, 1.0, p.balance())
}

func TestGameAcesUpDailyRewardAndTimeCap(t *testing.T) {
	env := acesUpEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		seconds := 0
		for _, tc := range []struct{ difficulty, credit, reward int }{
			{1, 175, 0}, {2, 250, 1}, {3, 300, 0},
		} {
			session, actions := acesUpRound(t, player, 0, tc.difficulty, 0)
			// A round trip from a singleton to the first vacant pile is legal.
			// It cannot inflate the per-round cap or the difficulty score.
			g, err := acesup.New(0, tc.difficulty)
			require.NoError(t, err)
			require.True(t, g.Apply(actions[0]))
			empty := *actions[0].Pile
			from := (empty + 1) % acesup.Piles
			steps := []acesup.Action{
				actions[0], {Type: "move", From: &from, To: &empty},
				{Type: "move", From: &empty, To: &from},
			}
			steps = append(steps, actions[1:]...)
			time.Sleep(600 * time.Second)
			result := player.ok(http.MethodPost, acesUpPath+"/finish", map[string]any{
				"session_id": session.Id, "actions": steps,
			})
			seconds += tc.credit
			assert.EqualValues(t, tc.difficulty, result["score"])
			assert.EqualValues(t, tc.reward, result["reward"])
			assert.EqualValues(t, seconds, result["progress"].(map[string]any)["seconds_today"])
		}
		assert.Equal(t, 1.0, player.balance())
	})
}
