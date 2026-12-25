package controller

import (
	"encoding/json"
	"net/http"
	"os"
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
	"github.com/QuantumNous/new-api/pkg/knightstour"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const (
	knightsTourPath   = "/api/game/knightstour"
	knightsTourStart  = knightsTourPath + "/start"
	knightsTourFinish = knightsTourPath + "/finish"
)

type knightsTourFixture struct {
	knightstour.Board
	Seed   uint32  `json:"seed"`
	Steps  [][]int `json:"steps"`
	Closed bool    `json:"closed"`
}

func knightsTourEnv(t *testing.T) (*gameTestEnv, []knightsTourFixture) {
	t.Helper()
	require.NoError(t, i18n.Init())
	data, err := os.ReadFile("../pkg/knightstour/testdata/golden.json")
	require.NoError(t, err)
	var fixtures []knightsTourFixture
	require.NoError(t, common.Unmarshal(data, &fixtures))
	require.Len(t, fixtures, 3)
	return newGameTestEnv(t, gameSetting(func(s *operation_setting.GameSetting) {
		s.KnightsTour.Enabled = true
	})), fixtures
}

func (f knightsTourFixture) start(t *testing.T, player *gamePlayer) map[string]any {
	t.Helper()
	state, err := common.Marshal(knightsTourRound{Board: f.Board, StartedAt: time.Now().UTC()})
	require.NoError(t, err)
	session, err := model.CreateGameSession(player.user.Id, gameKnightsTour, f.Seed, string(state))
	require.NoError(t, err)
	return map[string]any{"session_id": session.Id, "difficulty": f.Difficulty, "steps": f.Steps}
}

func TestKnightsTourDisabled(t *testing.T) {
	require.NoError(t, i18n.Init())
	player := newGameTestEnv(t, gameSetting(nil)).player(0, gameTestIpA)
	player.fails(http.MethodGet, knightsTourPath, nil)
	for _, path := range []string{knightsTourStart, knightsTourFinish} {
		assert.Equal(t, gameMessage(i18n.MsgGamePlayDisabled), player.fails(http.MethodPost, path, map[string]int{"difficulty": 1}))
	}
}

func TestKnightsTourStartFinishAndIdempotency(t *testing.T) {
	env, fixtures := knightsTourEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		info := player.ok(http.MethodGet, knightsTourPath, nil)
		assert.Equal(t, "skill", info["kind"])
		assert.EqualValues(t, 180, info["rule"].(map[string]any)["min_seconds_per_coin"])
		for _, invalid := range []any{nil, 0, 4, "1", 1.5} {
			player.fails(http.MethodPost, knightsTourStart, map[string]any{"difficulty": invalid})
		}
		time.Sleep(875 * time.Millisecond)
		var start map[string]any
		for _, f := range fixtures {
			start = player.ok(http.MethodPost, knightsTourStart, map[string]int{"difficulty": f.Difficulty})
			id := int(start["session_id"].(float64))
			session, err := model.GetUserGameSession(player.user.Id, gameKnightsTour, id)
			require.NoError(t, err)
			board, err := knightstour.New(f.Difficulty, uint32(session.Seed))
			require.NoError(t, err)
			assert.Equal(t, map[string]any{
				"session_id": float64(id), "difficulty": float64(f.Difficulty), "size": float64(f.Size),
				"start_r": float64(board.StartR), "start_c": float64(board.StartC),
			}, start)
		}

		// A closed tour can start at any square. Rotate the 8x8 fixture to the
		// actual server opening without relying on a particular random seed.
		f := fixtures[2]
		require.True(t, f.Closed)
		path := append([][]int{{f.StartR, f.StartC}}, f.Steps...)
		index := slices.IndexFunc(path, func(p []int) bool {
			return start["start_r"] == float64(p[0]) && start["start_c"] == float64(p[1])
		})
		require.GreaterOrEqual(t, index, 0)
		body := map[string]any{"session_id": start["session_id"], "difficulty": 3,
			"start_r": start["start_r"], "start_c": start["start_c"],
			"steps": slices.Concat(path[index+1:], path[:index]), "closed_tour": false, "score": 99,
		}
		time.Sleep(32*time.Second - time.Nanosecond)
		player.fails(http.MethodPost, knightsTourFinish, body)
		time.Sleep(148*time.Second + time.Nanosecond)
		result := player.ok(http.MethodPost, knightsTourFinish, body)
		assert.EqualValues(t, 3, result["score"])
		assert.EqualValues(t, 1, result["reward"])
		assert.EqualValues(t, 180, result["progress"].(map[string]any)["seconds_today"])
		assert.Equal(t, true, result["detail"].(map[string]any)["closed_tour"])
		assert.Equal(t, result, player.ok(http.MethodPost, knightsTourFinish, body))
		body["start_r"] = 8
		player.fails(http.MethodPost, knightsTourFinish, body)
		delete(body, "start_r")
		delete(body, "start_c")
		// A valid tour from a different starting square must also fail on retry.
		otherStart := (index + 1) % len(path)
		body["steps"] = slices.Concat(path[otherStart+1:], path[:otherStart])
		player.fails(http.MethodPost, knightsTourFinish, body)
		body["steps"] = append([][]int{path[1]}, path[1:63]...)
		player.fails(http.MethodPost, knightsTourFinish, body)
		assert.Equal(t, 1.0, player.balance())
	})
}

func TestKnightsTourRejectsInvalidReplay(t *testing.T) {
	env, fixtures := knightsTourEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		f := fixtures[1]
		body := f.start(t, player)
		time.Sleep(600 * time.Second)
		steps := make([]any, len(f.Steps))
		for i, pair := range f.Steps {
			steps[i] = pair
		}
		// Change one destination in an otherwise valid, exact-length tour.
		for _, tc := range []struct {
			index int
			value any
		}{
			{0, nil}, {0, []int{2}}, {0, []int{2, 1, 0}}, {0, []int{-2, 1}}, {0, []int{6, 1}},
			{0, []any{2.5, 1}}, {0, []any{"2", 1}}, {0, []any{2, nil}}, {5, []any{nil, 4}},
			{1, []int{0, 0}}, {34, steps[32]}, {0, []int{1, 1}},
		} {
			invalid := slices.Clone(steps)
			invalid[tc.index] = tc.value
			body["steps"] = invalid
			assert.Equal(t, gameMessage(i18n.MsgGameReplayInvalid), player.fails(http.MethodPost, knightsTourFinish, body))
		}
		for _, invalid := range []any{nil, []any{}, steps[:34], append(slices.Clone(steps), steps[0]), slices.Repeat(steps, 2)} {
			body["steps"] = invalid
			player.fails(http.MethodPost, knightsTourFinish, body)
		}
		body["steps"] = steps
		session, err := model.GetUserGameSession(player.user.Id, gameKnightsTour, body["session_id"].(int))
		require.NoError(t, err)
		assert.Equal(t, model.GameSessionStatusPlaying, session.Status)
		assert.Zero(t, player.balance())
		result := player.ok(http.MethodPost, knightsTourFinish, body)
		assert.EqualValues(t, 1, result["reward"])
		assert.EqualValues(t, 210, result["progress"].(map[string]any)["seconds_today"])
	})
}

func TestKnightsTourRejectsAmbiguousReplay(t *testing.T) {
	env, fixtures := knightsTourEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		f := fixtures[1]
		body := f.start(t, player)
		time.Sleep(180 * time.Second)
		for _, fields := range []map[string]any{
			{"difficulty": 1}, {"difficulty": nil}, {"size": 8},
			{"start_r": 0}, {"start_c": 0}, {"start_r": nil, "start_c": nil},
			{"start_r": 0, "start_c": 1}, {"start_r": 1, "start_c": 0},
			{"path": f.Steps}, {"moves": f.Steps}, {"path": nil}, {"steps": nil, "moves": f.Steps},
			{"padding": strings.Repeat("x", 8192)},
		} {
			request := map[string]any{"session_id": body["session_id"], "steps": f.Steps}
			for key, value := range fields {
				request[key] = value
			}
			player.fails(http.MethodPost, knightsTourFinish, request)
		}
		raw, err := common.Marshal(body)
		require.NoError(t, err)
		duplicate := strings.Replace(string(raw), `"steps":`, `"steps":[],"steps":`, 1)
		player.fails(http.MethodPost, knightsTourFinish, json.RawMessage(duplicate))
		player.fails(http.MethodPost, knightsTourFinish, map[string]any{
			"session_id": body["session_id"], "path": append([][]int{{0, 0}}, f.Steps...),
		})
		assert.Zero(t, player.balance())
		body["start_r"], body["start_c"] = 0, 0
		receipt := player.ok(http.MethodPost, knightsTourFinish, body)
		for _, alias := range []string{"moves", "path"} {
			retry := map[string]any{"session_id": body["session_id"], alias: f.Steps}
			assert.Equal(t, receipt, player.ok(http.MethodPost, knightsTourFinish, retry))
		}
	})
}

func TestGameKnightsTourSessionBoundaries(t *testing.T) {
	env, fixtures := knightsTourEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		other := env.player(0, gameTestIpB)
		old := fixtures[1].start(t, player)
		current := fixtures[1].start(t, player)
		time.Sleep(180 * time.Second)
		enabled := operation_setting.GetGameSetting()
		operation_setting.SetGameSettingForTest(gameSetting(nil))
		assert.Equal(t, gameMessage(i18n.MsgGamePlayDisabled), player.fails(http.MethodPost, knightsTourFinish, current))
		operation_setting.SetGameSettingForTest(enabled)
		time.Sleep((skillSessionTTL - 180) * time.Second)
		assert.Equal(t, gameMessage(i18n.MsgGameSessionNotFound), player.fails(http.MethodPost, knightsTourFinish, old))
		assert.Equal(t, gameMessage(i18n.MsgGameSessionNotFound), other.fails(http.MethodPost, knightsTourFinish, current))
		time.Sleep(time.Nanosecond)
		assert.Equal(t, gameMessage(i18n.MsgGameSessionExpired), player.fails(http.MethodPost, knightsTourFinish, current))
		assert.Zero(t, player.balance())
		assert.Zero(t, other.balance())
		expired := fixtures[1].start(t, player)
		ageSession(t, env, float64(expired["session_id"].(int)), skillSessionTTL+1)
		assert.Equal(t, gameMessage(i18n.MsgGameSessionExpired), player.fails(http.MethodPost, knightsTourFinish, expired))
	})
}

func TestKnightsTourRejectsFastFinish(t *testing.T) {
	env, fixtures := knightsTourEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		total := 0
		for i, minimum := range []int{12, 18, 32} {
			time.Sleep(750 * time.Millisecond)
			f := fixtures[i]
			body := f.start(t, player)
			body["elapsed"], body["closed_tour"] = 600, !f.Closed
			player.fails(http.MethodPost, knightsTourFinish, body)
			time.Sleep(time.Duration(minimum)*time.Second - time.Nanosecond)
			assert.Equal(t, gameMessage(i18n.MsgGameReplayInvalid), player.fails(http.MethodPost, knightsTourFinish, body))
			time.Sleep(time.Nanosecond)
			result := player.ok(http.MethodPost, knightsTourFinish, body)
			total += minimum
			assert.EqualValues(t, total, result["progress"].(map[string]any)["seconds_today"])
			assert.EqualValues(t, 0, result["reward"])
			assert.EqualValues(t, i+1, result["score"])
			assert.Equal(t, map[string]any{
				"difficulty": float64(i + 1), "size": float64(f.Size), "steps": float64(len(f.Steps)),
				"won": true, "closed_tour": f.Closed,
			}, result["detail"])
		}
		assert.Zero(t, player.balance())
	})
}

func TestGameKnightsTourDailyReward(t *testing.T) {
	env, fixtures := knightsTourEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		time.Sleep(900 * time.Millisecond)
		body := fixtures[1].start(t, player)
		time.Sleep(180*time.Second - time.Nanosecond)
		result := player.ok(http.MethodPost, knightsTourFinish, body)
		assert.EqualValues(t, 0, result["reward"])
		assert.Equal(t, model.GameRewardLimitedByTime, result["limited_by"])
		assert.EqualValues(t, 179, result["progress"].(map[string]any)["seconds_today"])
		assert.EqualValues(t, 1, result["progress"].(map[string]any)["pending_reward"])
		body = fixtures[1].start(t, player)
		time.Sleep(20 * time.Second)
		assert.EqualValues(t, 1, player.ok(http.MethodPost, knightsTourFinish, body)["reward"])
		body = fixtures[2].start(t, player)
		time.Sleep(skillSessionTTL * time.Second)
		result = player.ok(http.MethodPost, knightsTourFinish, body)
		assert.EqualValues(t, 0, result["reward"])
		assert.Equal(t, model.GameRewardLimitedByDaily, result["limited_by"])
		assert.EqualValues(t, 1, result["progress"].(map[string]any)["rewards_today"])
		assert.Equal(t, 1.0, player.balance())
	})
}

func TestGameKnightsTourConcurrentFinish(t *testing.T) {
	env, fixtures := knightsTourEnv(t)
	db, err := env.db.DB()
	require.NoError(t, err)
	// SQLite has one writer. Let concurrent HTTP calls queue database operations
	// instead of turning lock contention into an unrelated "database is locked".
	db.SetMaxOpenConns(1)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		body := fixtures[1].start(t, player)
		time.Sleep(180 * time.Second)
		var replies [4]map[string]any
		var group sync.WaitGroup
		start := make(chan struct{})
		for i := range replies {
			group.Go(func() {
				<-start
				replies[i] = player.call(http.MethodPost, knightsTourFinish, body)
			})
		}
		close(start)
		group.Wait()
		for _, reply := range replies {
			require.Equal(t, true, reply["success"], "%v", reply)
			assert.Equal(t, replies[0], reply)
		}
		result := replies[0]["data"].(map[string]any)
		assert.EqualValues(t, 1, result["reward"])
		assert.EqualValues(t, 1, result["progress"].(map[string]any)["plays_today"])
		assert.EqualValues(t, 180, result["progress"].(map[string]any)["seconds_today"])
		assert.Equal(t, 1.0, player.balance())
		var logs []model.GameCoinLog
		require.NoError(t, env.db.Where("user_id = ?", player.user.Id).Find(&logs).Error)
		require.Len(t, logs, 1)
		assert.Equal(t, model.GameCoinLogTypeGameReward, logs[0].Type)
		assert.Equal(t, strconv.Itoa(body["session_id"].(int)), logs[0].RefId)
		assert.Equal(t, 1.0, coinsOf(t, logs[0].Amount))
	})
}
