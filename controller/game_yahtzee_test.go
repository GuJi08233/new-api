package controller

import (
	"fmt"
	"net/http"
	"sync"
	"testing"
	"testing/synctest"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/yahtzee"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const yachtPath = "/api/game/yahtzee"

func yahtzeeEnv(t *testing.T) *gameTestEnv {
	t.Helper()
	require.NoError(t, i18n.Init())
	return newGameTestEnv(t, gameSetting(func(s *operation_setting.GameSetting) {
		s.Yahtzee.Enabled = true
	}))
}

func TestGameYahtzeeDisabledAndExpired(t *testing.T) {
	env := yahtzeeEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		view := p.ok(http.MethodPost, yachtPath+"/start", nil)
		time.Sleep(skillSessionTTL * time.Second)
		assert.Equal(t, view, p.ok(http.MethodGet, yachtPath+"/state", nil)["session"])
		time.Sleep(time.Second)
		assert.Nil(t, p.ok(http.MethodGet, yachtPath+"/state", nil)["session"])
		p.fails(http.MethodPost, yachtPath+"/roll", puzzleAction(view, map[string]any{"hold": [5]bool{}}))
		assert.Equal(t, gameMessage(i18n.MsgGameSessionExpired), p.fails(http.MethodPost, yachtPath+"/score", puzzleAction(view, map[string]any{"category": "ones"})))
		fresh := p.ok(http.MethodPost, yachtPath+"/start", nil)
		assert.NotEqual(t, view["session_id"], fresh["session_id"])
		disabled := operation_setting.GetGameSetting().Clone()
		disabled.Yahtzee.Enabled = false
		operation_setting.SetGameSettingForTest(disabled)
		for _, path := range []string{"/start", "/state", "/roll", "/score", "/giveup"} {
			method := http.MethodPost
			if path == "/state" {
				method = http.MethodGet
			}
			assert.Equal(t, gameMessage(i18n.MsgGamePlayDisabled), p.fails(method, yachtPath+path, puzzleAction(fresh, nil)))
		}
	})
}

func assertYahtzeePublic(t *testing.T, view map[string]any) {
	t.Helper()
	fields := []string{"session_id", "version", "status", "dice", "rerolls_left", "scores", "filled", "candidates", "joker", "bonus_available", "upper_total", "upper_bonus", "yahtzee_bonus", "score"}
	if view["status"] == "finished" {
		fields = append(fields, "result")
		result := view["result"].(map[string]any)
		assert.Equal(t, map[string]any{
			"filled": view["filled"], "upper_total": view["upper_total"], "upper_bonus": view["upper_bonus"],
			"yahtzee_bonus": view["yahtzee_bonus"], "gave_up": view["filled"].(float64) < yahtzee.Rounds,
		}, result["detail"])
		assert.Empty(t, view["candidates"])
		assert.Zero(t, view["rerolls_left"])
	}
	require.Len(t, view, len(fields))
	require.Len(t, view["dice"], 5)
	for _, face := range view["dice"].([]any) {
		assert.GreaterOrEqual(t, face.(float64), 1.0)
		assert.LessOrEqual(t, face.(float64), 6.0)
	}
	for _, name := range fields {
		assert.Contains(t, view, name)
	}
	data, err := common.Marshal(view)
	require.NoError(t, err)
	for _, key := range []string{"seed", "key", "counter", "actions_ms", "final_category", "rng", "state", "future", "next_dice"} {
		assert.NotContains(t, string(data), `"`+key+`"`)
	}
}

func TestYahtzeeRollAndPrivateState(t *testing.T) {
	env := yahtzeeEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p, other := env.player(0, gameTestIpA), env.player(0, gameTestIpB)
		info := p.ok(http.MethodGet, yachtPath, nil)
		assert.EqualValues(t, 180, info["rule"].(map[string]any)["min_seconds_per_coin"])
		view := p.ok(http.MethodPost, yachtPath+"/start", map[string]any{"seed": 99, "score": 9999})
		assertYahtzeePublic(t, view)
		assert.EqualValues(t, 0, view["score"])
		assert.EqualValues(t, 2, view["rerolls_left"])
		assert.Empty(t, view["scores"])
		assert.Len(t, view["candidates"], 13)
		assert.Len(t, view["dice"], 5)
		var session model.GameSession
		require.NoError(t, env.db.First(&session, view["session_id"]).Error)
		var state yahtzee.State
		require.NoError(t, common.UnmarshalJsonStr(session.State, &state))
		require.True(t, state.Valid())
		assert.Zero(t, session.Seed)
		query := fmt.Sprintf("%s/state?session_id=%d", yachtPath, session.Id)
		other.fails(http.MethodGet, query, nil)
		for _, path := range []string{"/roll", "/score", "/giveup"} {
			other.fails(http.MethodPost, yachtPath+path, puzzleAction(view, map[string]any{"hold": [5]bool{}, "category": "chance"}))
		}
		for _, bad := range []any{nil, []bool{}, [4]bool{}, [6]bool{}, []any{true, false, nil, false, false}, []any{true, false, 0, false, false}, [5]bool{true, true, true, true, true}} {
			p.fails(http.MethodPost, yachtPath+"/roll", puzzleAction(view, map[string]any{"hold": bad}))
		}
		for _, bad := range []any{nil, "", "bonus", "Chance", "sevens", 9} {
			p.fails(http.MethodPost, yachtPath+"/score", puzzleAction(view, map[string]any{"category": bad}))
		}
		p.fails(http.MethodPost, yachtPath+"/roll", map[string]any{"session_id": session.Id, "hold": [5]bool{}})
		assert.Equal(t, view, p.ok(http.MethodPost, yachtPath+"/start", nil))
		for i, hold := range [][5]bool{{true, false, true, true, false}, {false, true, false, false, true}} {
			require.True(t, state.Roll(hold, 0))
			body := puzzleAction(view, map[string]any{"hold": hold, "dice": [5]int{6, 6, 6, 6, 6}, "score": 9999})
			view = p.ok(http.MethodPost, yachtPath+"/roll", body)
			assertYahtzeePublic(t, view)
			assert.EqualValues(t, 1-i, view["rerolls_left"])
			for j, face := range state.Dice {
				assert.EqualValues(t, face, view["dice"].([]any)[j])
			}
			assert.Equal(t, view, p.ok(http.MethodGet, query, nil)["session"])
			p.fails(http.MethodPost, yachtPath+"/roll", body)
		}
		p.fails(http.MethodPost, yachtPath+"/roll", puzzleAction(view, map[string]any{"hold": [5]bool{}}))
		want := view["candidates"].(map[string]any)["chance"]
		step := p.ok(http.MethodPost, yachtPath+"/score", puzzleAction(view, map[string]any{"category": "chance", "score": 12345, "bonus": 100}))
		assertYahtzeePublic(t, step)
		assert.Equal(t, want, step["score"])
		assert.Equal(t, want, step["scores"].(map[string]any)["chance"])
		assert.NotContains(t, step["candidates"], "chance")
		assert.EqualValues(t, 2, step["rerolls_left"])
		p.fails(http.MethodPost, yachtPath+"/score", puzzleAction(step, map[string]any{"category": "chance"}))
		assert.Equal(t, step, p.ok(http.MethodPost, yachtPath+"/start", nil))
		time.Sleep(3 * time.Minute)
		gaveUp := p.ok(http.MethodPost, yachtPath+"/giveup", puzzleAction(step, nil))
		assertYahtzeePublic(t, gaveUp)
		result := gaveUp["result"].(map[string]any)
		assert.Equal(t, true, result["detail"].(map[string]any)["gave_up"])
		assert.Zero(t, result["reward"])
		assert.Zero(t, result["score"])
		assert.Zero(t, result["progress"].(map[string]any)["seconds_today"])
		// Neither a retry nor a recovery read should forward raw audit fields.
		require.NoError(t, env.db.Model(&session).Update("detail", `{"key":"private","next_dice":[1,2,3,4,5]}`).Error)
		assert.Equal(t, gaveUp, p.ok(http.MethodPost, yachtPath+"/giveup", puzzleAction(step, nil)))
		assert.Equal(t, gaveUp, p.ok(http.MethodGet, query, nil)["session"])
		p.fails(http.MethodPost, yachtPath+"/score", puzzleAction(step, map[string]any{"category": "ones"}))
		p.fails(http.MethodPost, yachtPath+"/giveup", puzzleAction(view, nil))
		p.fails(http.MethodPost, yachtPath+"/roll", puzzleAction(gaveUp, map[string]any{"hold": [5]bool{}}))
		assert.Nil(t, p.ok(http.MethodGet, yachtPath+"/state", nil)["session"])
	})
}

// Queue SQLite transactions on one connection so lock contention cannot
// masquerade as a rejected, stale version. The HTTP requests still race.
func raceYahtzee(t *testing.T, p *gamePlayer, firstPath string, first map[string]any, secondPath string, second map[string]any) [2]map[string]any {
	t.Helper()
	db, err := p.env.db.DB()
	require.NoError(t, err)
	db.SetMaxOpenConns(1)
	var responses [2]map[string]any
	var wg sync.WaitGroup
	start := make(chan struct{})
	paths := [2]string{firstPath, secondPath}
	for i, body := range []map[string]any{first, second} {
		wg.Go(func() {
			<-start
			responses[i] = p.call(http.MethodPost, yachtPath+paths[i], body)
		})
	}
	close(start)
	wg.Wait()
	return responses
}

func TestYahtzeeConcurrentActions(t *testing.T) {
	env := yahtzeeEnv(t)
	p := env.player(0, gameTestIpA)
	starts := raceYahtzee(t, p, "/start", nil, "/start", nil)
	require.Equal(t, true, starts[0]["success"])
	require.Equal(t, starts[0], starts[1])
	view := starts[0]["data"].(map[string]any)
	for i, path := range []string{"/roll", "/score"} {
		first, second := map[string]any{"hold": [5]bool{}}, map[string]any{"hold": [5]bool{true}}
		if path == "/score" {
			first, second = map[string]any{"category": "ones"}, map[string]any{"category": "chance"}
		}
		responses := raceYahtzee(t, p, path, puzzleAction(view, first), path, puzzleAction(view, second))
		require.NotEqual(t, responses[0]["success"], responses[1]["success"])
		view = p.ok(http.MethodGet, yachtPath+"/state", nil)["session"].(map[string]any)
		for _, resp := range responses {
			if resp["success"] == true {
				assert.Equal(t, view, resp["data"])
			} else {
				assert.Equal(t, gameMessage(i18n.MsgGameRoundChanged), resp["message"])
				assert.NotContains(t, resp, "data")
			}
		}
		assert.EqualValues(t, i+1, view["version"])
		assert.EqualValues(t, i, view["filled"])
		assert.EqualValues(t, i+1, view["rerolls_left"])
	}
	mixed := raceYahtzee(t, p,
		"/roll", puzzleAction(view, map[string]any{"hold": [5]bool{}}),
		"/score", puzzleAction(view, map[string]any{"category": "twos"}))
	require.NotEqual(t, mixed[0]["success"], mixed[1]["success"])
	saved := p.ok(http.MethodGet, yachtPath+"/state", nil)["session"].(map[string]any)
	assert.EqualValues(t, 3, saved["version"])
	for _, resp := range mixed {
		if resp["success"] == true {
			assert.Equal(t, saved, resp["data"])
		} else {
			assert.Equal(t, gameMessage(i18n.MsgGameRoundChanged), resp["message"])
			assert.NotContains(t, resp, "data")
		}
	}
}

// A reproducible 217-point game, including a final five of a kind.
// All callers run inside synctest.Test, including the virtual wait per turn.
func yahtzeeFinalMove(t *testing.T, p *gamePlayer, interval time.Duration) map[string]any {
	t.Helper()
	data, err := common.Marshal(yahtzee.New([32]byte{99}, time.Now().UnixMilli()))
	require.NoError(t, err)
	_, err = model.CreateGameSession(p.user.Id, gameYahtzee, 0, string(data))
	require.NoError(t, err)
	view := p.ok(http.MethodPost, yachtPath+"/start", nil)
	for i, name := range []string{"four_kind", "sixes", "fours", "small_straight", "ones", "twos", "threes", "full_house", "chance", "large_straight", "three_kind", "fives"} {
		time.Sleep(interval)
		view = p.ok(http.MethodPost, yachtPath+"/score", puzzleAction(view, map[string]any{"category": name}))
		assert.EqualValues(t, i+1, view["filled"])
		assert.NotContains(t, view, "result")
	}
	time.Sleep(interval)
	return puzzleAction(view, map[string]any{"category": "yahtzee", "elapsed": 3600, "score": 9999})
}

func TestYahtzeeSettlement(t *testing.T) {
	for _, tc := range []struct {
		name           string
		interval       time.Duration
		waitBeforeLast time.Duration
		limit          string
		seconds        int
		reward         int
	}{
		{"exact threshold", 10 * time.Second, 50 * time.Second, "", 180, 1},
		{"one millisecond short", 10 * time.Second, 50*time.Second - time.Millisecond, model.GameRewardLimitedByTime, 179, 0},
		{"pending", time.Second, 0, model.GameRewardLimitedByTime, 13, 0},
		{"long pause capped", time.Second, 3 * time.Minute, model.GameRewardLimitedByTime, 72, 0},
		{"too short", 900 * time.Millisecond, 0, model.GameRewardLimitedBySpeed, 0, 0},
		{"burst then idle", 0, 3 * time.Minute, model.GameRewardLimitedBySpeed, 0, 0},
	} {
		t.Run(tc.name, func(t *testing.T) {
			// GORM caches schema channels, which must not cross synctest bubbles.
			env := yahtzeeEnv(t)
			synctest.Test(t, func(t *testing.T) {
				p := env.player(0, gameTestIpA)
				time.Sleep(500 * time.Millisecond)
				body := yahtzeeFinalMove(t, p, tc.interval)
				time.Sleep(tc.waitBeforeLast)
				var view map[string]any
				if tc.reward > 0 {
					final := raceYahtzee(t, p, "/score", body, "/score", body)
					require.Equal(t, true, final[0]["success"])
					require.Equal(t, final[0], final[1])
					view = final[0]["data"].(map[string]any)
				} else {
					view = p.ok(http.MethodPost, yachtPath+"/score", body)
				}
				assert.EqualValues(t, 13, view["filled"])
				assertYahtzeePublic(t, view)
				assert.Equal(t, "finished", view["status"])
				assert.EqualValues(t, 217, view["score"])
				result := view["result"].(map[string]any)
				assert.Equal(t, tc.limit, result["limited_by"])
				assert.EqualValues(t, tc.reward, result["reward"])
				progress := result["progress"].(map[string]any)
				assert.EqualValues(t, tc.seconds, progress["seconds_today"])
				assert.EqualValues(t, 1, progress["plays_today"])
				if tc.limit == model.GameRewardLimitedBySpeed {
					assert.Zero(t, result["score"])
					assert.Zero(t, progress["pending_reward"])
					assert.Zero(t, progress["rewards_today"])
				} else {
					assert.EqualValues(t, 217, result["score"])
					assert.EqualValues(t, 1-tc.reward, progress["pending_reward"])
					assert.EqualValues(t, 1, progress["rewards_today"])
				}
				assert.Equal(t, view, p.ok(http.MethodPost, yachtPath+"/score", body))
				p.fails(http.MethodPost, yachtPath+"/giveup", body)
				p.fails(http.MethodPost, yachtPath+"/score", puzzleAction(body, map[string]any{"category": "chance"}))
				p.fails(http.MethodPost, yachtPath+"/score", puzzleAction(body, map[string]any{"version": 0}))
				query := fmt.Sprintf("%s/state?session_id=%.0f", yachtPath, view["session_id"])
				assert.Equal(t, view, p.ok(http.MethodGet, query, nil)["session"])
				assert.Nil(t, p.ok(http.MethodGet, yachtPath+"/state", nil)["session"])
				assert.EqualValues(t, tc.reward, p.balance())

				if tc.reward == 0 {
					return
				}
				again := yahtzeeFinalMove(t, p, 15*time.Second)
				limited := p.ok(http.MethodPost, yachtPath+"/score", again)["result"].(map[string]any)
				assert.Zero(t, limited["reward"])
				assert.Equal(t, model.GameRewardLimitedByDaily, limited["limited_by"])
				assert.EqualValues(t, 1, p.balance())

				other := env.player(0, p.ip)
				again = yahtzeeFinalMove(t, other, 15*time.Second)
				limited = other.ok(http.MethodPost, yachtPath+"/score", again)["result"].(map[string]any)
				assert.Zero(t, limited["reward"])
				assert.Equal(t, model.GameRewardLimitedByIp, limited["limited_by"])
				assert.Zero(t, other.balance())
			})
		})
	}
}

func TestYahtzeeFinalScoreAndGiveUpRace(t *testing.T) {
	env := yahtzeeEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		score := yahtzeeFinalMove(t, p, 15*time.Second)
		giveUp := puzzleAction(score, nil)
		final := raceYahtzee(t, p, "/score", score, "/giveup", giveUp)
		require.NotEqual(t, final[0]["success"], final[1]["success"])
		query := fmt.Sprintf("%s/state?session_id=%.0f", yachtPath, score["session_id"])
		view := p.ok(http.MethodGet, query, nil)["session"].(map[string]any)
		assertYahtzeePublic(t, view)
		result := view["result"].(map[string]any)
		assert.EqualValues(t, 1, result["progress"].(map[string]any)["plays_today"])
		if final[0]["success"] == true {
			assert.Equal(t, gameMessage(i18n.MsgGameRoundChanged), final[1]["message"])
			assert.Equal(t, view, final[0]["data"])
			assert.EqualValues(t, 217, result["score"])
			assert.EqualValues(t, 1, p.balance())
		} else {
			assert.Equal(t, gameMessage(i18n.MsgGameRoundChanged), final[0]["message"])
			assert.Equal(t, view, final[1]["data"])
			assert.Zero(t, result["score"])
			assert.Zero(t, p.balance())
		}
	})
}

func TestYahtzeeBurstWindow(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		for _, seventh := range []time.Duration{999 * time.Millisecond, time.Second} {
			// The automatic opening roll is not one of the six player actions.
			actions := []int64{time.Now().UnixMilli()}
			for i := 1; i <= yahtzee.Rounds; i++ {
				switch {
				case i == 7:
					time.Sleep(seventh)
				case i > 7:
					time.Sleep(3 * time.Second)
				}
				actions = append(actions, time.Now().UnixMilli())
			}
			seconds, tooFast := yahtzeeTiming(actions)
			if seventh < time.Second {
				assert.True(t, tooFast)
				assert.Zero(t, seconds)
			} else {
				assert.False(t, tooFast)
				assert.Equal(t, 19, seconds)
			}
		}
	})
}
