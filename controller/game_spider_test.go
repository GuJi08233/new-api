package controller

import (
	"net/http"
	"os"
	"slices"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/spider"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const spiderPath = "/api/game/spider"

type spiderRun struct {
	Difficulty int
	Seed       uint32
	Actions    []spider.Action
}

func spiderWinningRuns(t *testing.T) []spiderRun {
	t.Helper()
	data, err := os.ReadFile("../pkg/spider/testdata/golden.json")
	require.NoError(t, err)
	var runs []spiderRun
	require.NoError(t, common.Unmarshal(data, &runs))
	require.Len(t, runs, 2)
	return runs
}

func TestSpiderStartAndAccess(t *testing.T) {
	settings := gameSetting(nil)
	env := newGameTestEnv(t, settings)
	p := env.player(0, gameTestIpA)
	p.fails(http.MethodGet, spiderPath, nil)
	p.fails(http.MethodPost, spiderPath+"/start", map[string]int{"difficulty": 1})
	p.fails(http.MethodPost, spiderPath+"/finish", nil)

	settings.Spider.Enabled = true
	info := p.ok(http.MethodGet, spiderPath, nil)
	assert.Equal(t, "spider", info["key"])
	assert.Equal(t, "skill", info["kind"])
	for _, difficulty := range []any{nil, 0, 3, 1.5, "2"} {
		p.fails(http.MethodPost, spiderPath+"/start", map[string]any{"difficulty": difficulty})
	}
	p.fails(http.MethodPost, spiderPath+"/start", map[string]any{"difficulty": 1, "seed": 42})
	var old any
	for _, difficulty := range []int{1, 2} {
		start := p.ok(http.MethodPost, spiderPath+"/start", map[string]int{"difficulty": difficulty})
		id := start["session_id"]
		assert.EqualValues(t, difficulty, start["difficulty"])
		assert.EqualValues(t, sessionSeed(t, env, id), start["seed"])
		var stored model.GameSession
		require.NoError(t, env.db.First(&stored, int(id.(float64))).Error)
		var state spiderSession
		require.NoError(t, common.UnmarshalJsonStr(stored.State, &state))
		assert.Equal(t, difficulty, state.Difficulty)
		if old != nil {
			p.fails(http.MethodPost, spiderPath+"/finish", map[string]any{"session_id": old, "actions": []any{}})
			_, err := model.GetUserGameSession(p.user.Id, gameSpider, int(old.(float64)))
			assert.ErrorIs(t, err, model.ErrGameSessionNotFound)
		}
		old = id
	}
}

func TestGameSpiderReplayAndRewards(t *testing.T) {
	env := newGameTestEnv(t, gameSetting(func(s *operation_setting.GameSetting) {
		s.Spider.Enabled = true
		s.Spider.Tiers = []operation_setting.RewardTier{{Score: 1, Coins: 0.5}, {Score: 2, Coins: 1}}
	}))
	for i, run := range spiderWinningRuns(t) {
		p := env.player(0, []string{gameTestIpA, gameTestIpB}[i])
		start := p.ok(http.MethodPost, spiderPath+"/start", map[string]int{"difficulty": run.Difficulty})
		id := start["session_id"]
		// Only pin the seed. The difficulty must come from the actual start request.
		require.NoError(t, env.db.Model(&model.GameSession{}).Where("id = ?", id).Update("seed", run.Seed).Error)
		body := map[string]any{"session_id": id, "actions": run.Actions}
		p.fails(http.MethodPost, spiderPath+"/finish", body) // Winning replay in less than a second.
		// With enough time for the net moves, undo pairs still count toward
		// the speed limit. Each pair would leave the winning board unchanged.
		ageSession(t, env, id, 30)
		extra := slices.Repeat([]spider.Action{{Type: "deal"}, {Type: "undo"}}, 128)
		body["actions"] = append(extra, run.Actions...)
		p.fails(http.MethodPost, spiderPath+"/finish", body)
		body["actions"] = run.Actions
		ageSession(t, env, id, 870)
		env.player(0, gameTestIpA).fails(http.MethodPost, spiderPath+"/finish", body)
		for field, value := range map[string]any{"score": 2, "won": true, "difficulty": 2, "seed": 0, "elapsed": 900} {
			body[field] = value
			p.fails(http.MethodPost, spiderPath+"/finish", body)
			delete(body, field)
		}
		body["actions"] = run.Actions[:len(run.Actions)-1]
		p.fails(http.MethodPost, spiderPath+"/finish", body)
		body["actions"] = append(run.Actions, spider.Action{Type: "undo"})
		p.fails(http.MethodPost, spiderPath+"/finish", body)
		assert.Zero(t, p.balance())

		body["actions"] = run.Actions
		result := p.ok(http.MethodPost, spiderPath+"/finish", body)
		assert.EqualValues(t, run.Difficulty, result["score"])
		reward := []float64{0.5, 1}[i]
		assert.Equal(t, reward, result["reward"])
		moves := []int{118, 125}[i]
		assert.EqualValues(t, 520, result["progress"].(map[string]any)["seconds_today"])
		detail := result["detail"].(map[string]any)
		assert.Equal(t, true, detail["won"])
		assert.EqualValues(t, 8, detail["completed"])
		assert.EqualValues(t, 800, detail["points"])
		assert.EqualValues(t, moves, detail["moves"])
		assert.Equal(t, result, p.ok(http.MethodPost, spiderPath+"/finish", body))
		assert.Equal(t, reward, p.balance())
	}
}

func TestSpiderIllegalActionsInvalidateWinningRun(t *testing.T) {
	env := newGameTestEnv(t, gameSetting(func(s *operation_setting.GameSetting) { s.Spider.Enabled = true }))
	p := env.player(0, gameTestIpA)
	run := spiderWinningRuns(t)[0]
	session, err := model.CreateGameSession(p.user.Id, gameSpider, run.Seed, `{"difficulty":1}`)
	require.NoError(t, err)
	ageSession(t, env, float64(session.Id), 600)
	actions := make([]any, len(run.Actions))
	for i, action := range run.Actions {
		actions[i] = action
	}
	// The first move is undone in the golden run. Replace it with invalid
	// actions, retaining the rest of the winning log.
	for _, bad := range []map[string]any{
		{"type": "move", "to": 2, "count": 1},
		{"type": "move", "from": 1, "to": nil, "count": 1},
		{"type": "move", "from": 1, "to": 2, "count": 1, "won": true},
		{"type": "move", "from": 1, "to": 2, "count": 2},
		{"type": "move", "from": 1, "to": 1, "count": 1},
		{"type": "deal", "from": 0},
		{"type": "undo"},
		{"type": "finish", "won": true},
	} {
		replay := append([]any{bad}, actions[1:]...)
		p.fails(http.MethodPost, spiderPath+"/finish", map[string]any{"session_id": session.Id, "actions": replay})
	}
	// At step six the real destination is zero. Silently defaulting a missing
	// or null destination to zero would turn this into a valid win.
	for _, bad := range []map[string]any{
		{"type": "move", "from": 5, "count": 1},
		{"type": "move", "from": 5, "to": nil, "count": 1},
		{"type": "move", "from": 5, "to": 0.1, "count": 1},
	} {
		replay := slices.Clone(actions)
		replay[5] = bad
		p.fails(http.MethodPost, spiderPath+"/finish", map[string]any{"session_id": session.Id, "actions": replay})
	}
	// Step 19 empties column six with all stock rows still present.
	replay := slices.Clone(actions[:19])
	replay = append(replay, map[string]any{"type": "deal"}, map[string]any{"type": "undo"})
	replay = append(replay, actions[19:]...)
	p.fails(http.MethodPost, spiderPath+"/finish", map[string]any{"session_id": session.Id, "actions": replay})
	assert.Zero(t, p.balance())
	body := map[string]any{"session_id": session.Id, "actions": actions}
	result := p.ok(http.MethodPost, spiderPath+"/finish", body)
	assert.EqualValues(t, 1, result["reward"])
	second, err := model.CreateGameSession(p.user.Id, gameSpider, run.Seed, `{"difficulty":1}`)
	require.NoError(t, err)
	ageSession(t, env, float64(second.Id), 600)
	body["session_id"] = second.Id
	assert.EqualValues(t, 0, p.ok(http.MethodPost, spiderPath+"/finish", body)["reward"])
	assert.Equal(t, 1.0, p.balance())
}

func TestSpiderRepeatedTransfersDoNotEarnTime(t *testing.T) {
	env := newGameTestEnv(t, gameSetting(func(s *operation_setting.GameSetting) { s.Spider.Enabled = true }))
	run := spiderWinningRuns(t)[0]
	// Column six is empty after step 19. Moving the top four cards there
	// and back is legal and restores the exact position without using undo.
	roundTrip := []spider.Action{
		{Type: "move", Move: &spider.Move{From: 0, To: 5, Count: 4}},
		{Type: "move", Move: &spider.Move{From: 5, To: 0, Count: 4}},
	}
	withTransfers := slices.Insert(slices.Clone(run.Actions), 19, slices.Repeat(roundTrip, 3)...)
	for _, tc := range []struct {
		ip      string
		actions []spider.Action
		moves   int
	}{
		{gameTestIpA, run.Actions, 118},
		{gameTestIpB, withTransfers, 124},
	} {
		p := env.player(0, tc.ip)
		session, err := model.CreateGameSession(p.user.Id, gameSpider, run.Seed, `{"difficulty":1}`)
		require.NoError(t, err)
		ageSession(t, env, float64(session.Id), 900)
		body := map[string]any{"session_id": session.Id, "actions": tc.actions}
		result := p.ok(http.MethodPost, spiderPath+"/finish", body)
		assert.EqualValues(t, tc.moves, result["detail"].(map[string]any)["moves"])
		assert.EqualValues(t, 520, result["progress"].(map[string]any)["seconds_today"])
		assert.Equal(t, result, p.ok(http.MethodPost, spiderPath+"/finish", body))
		assert.Equal(t, 1.0, p.balance())
	}
}

func TestSpiderReplayLimitsAndExpiry(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, gameSetting(func(s *operation_setting.GameSetting) { s.Spider.Enabled = true }))
	p := env.player(0, gameTestIpA)
	run := spiderWinningRuns(t)[0]
	session, err := model.CreateGameSession(p.user.Id, gameSpider, run.Seed, `{"difficulty":1}`)
	require.NoError(t, err)
	id := float64(session.Id)
	ageSession(t, env, id, 900)
	// This otherwise legal log fits the rate limit, but exceeds the session cap.
	extra := slices.Repeat([]spider.Action{{Type: "deal"}, {Type: "undo"}}, (spider.MaxActions-len(run.Actions))/2+1)
	body := map[string]any{"session_id": id, "actions": append(extra, run.Actions...)}
	assert.Equal(t, gameMessage(i18n.MsgGameReplayInvalid), p.fails(http.MethodPost, spiderPath+"/finish", body))
	ageSession(t, env, id, skillSessionTTL-900+1)
	body["actions"] = run.Actions
	assert.Equal(t, gameMessage(i18n.MsgGameSessionExpired), p.fails(http.MethodPost, spiderPath+"/finish", body))
	info := p.ok(http.MethodGet, spiderPath, nil)
	assert.Zero(t, info["progress"].(map[string]any)["seconds_today"])
	assert.Zero(t, p.balance())

	// A fast but permitted win earns only the real elapsed time. The reward
	// remains pending until the configured play-time threshold is met.
	fresh, err := model.CreateGameSession(p.user.Id, gameSpider, run.Seed, `{"difficulty":1}`)
	require.NoError(t, err)
	ageSession(t, env, float64(fresh.Id), 30)
	body["session_id"] = fresh.Id
	result := p.ok(http.MethodPost, spiderPath+"/finish", body)
	assert.Equal(t, model.GameRewardLimitedByTime, result["limited_by"])
	assert.EqualValues(t, 0, result["reward"])
	assert.EqualValues(t, 1, result["progress"].(map[string]any)["pending_reward"])
	assert.Equal(t, result, p.ok(http.MethodPost, spiderPath+"/finish", body))
	assert.Zero(t, p.balance())
}
