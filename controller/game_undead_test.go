package controller

import (
	"encoding/json"
	"fmt"
	"maps"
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
	"github.com/QuantumNous/new-api/pkg/undead"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

const undeadPath = "/api/game/undead"
const undeadFinish = undeadPath + "/finish"
const undeadSubmit = undeadPath + "/submit"

func undeadEnv(t *testing.T) *gameTestEnv {
	t.Helper()
	require.NoError(t, i18n.Init())
	return newGameTestEnv(t, gameSetting(func(s *operation_setting.GameSetting) {
		s.Undead.Enabled = true
	}))
}

func undeadAnswer(t *testing.T, player *gamePlayer, level int) map[string]any {
	t.Helper()
	view := player.ok(http.MethodPost, undeadPath+"/start", map[string]int{"level": level})
	id := int(view["session_id"].(float64))
	session, err := model.GetUserGameSession(player.user.Id, gameUndead, id)
	require.NoError(t, err)
	_, grid, err := undead.Generate(level, uint32(session.Seed))
	require.NoError(t, err)
	return map[string]any{"session_id": id, "grid": grid}
}

func TestGameUndeadDisabled(t *testing.T) {
	require.NoError(t, i18n.Init())
	player := newGameTestEnv(t, gameSetting(nil)).player(0, gameTestIpA)
	player.fails(http.MethodGet, undeadPath, nil)
	player.fails(http.MethodGet, undeadPath+"/state", nil)
	player.fails(http.MethodPost, undeadSubmit, nil)
	player.fails(http.MethodPost, undeadFinish, nil)
	assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGamePlayDisabled), player.fails(http.MethodPost, undeadPath+"/start", map[string]int{"level": 1}))
}

func TestGameUndeadPublicCluesOnly(t *testing.T) {
	p := undeadEnv(t).player(0, gameTestIpA)
	info := p.ok(http.MethodGet, undeadPath, nil)
	assert.Equal(t, "skill", info["kind"])
	assert.ElementsMatch(t, []string{"key", "kind", "enabled", "balance", "symbol", "play_turnstile", "game_day", "server_time", "day_ends_at", "best_score", "progress", "rule", "free_daily_limit", "levels"}, slices.Collect(maps.Keys(info)))
	assert.Equal(t, []any{map[string]any{"level": 1.0, "size": 4.0}, map[string]any{"level": 2.0, "size": 5.0}, map[string]any{"level": 3.0, "size": 6.0}}, info["levels"])
	for level := 1; level <= 3; level++ {
		board := p.ok(http.MethodPost, undeadPath+"/start", map[string]int{"level": level})
		assert.Equal(t, level, int(board["level"].(float64)))
		assert.ElementsMatch(t, []string{"level", "size", "session_id", "mirrors", "counts", "top", "bottom", "left", "right"}, slices.Collect(maps.Keys(board)))
		assert.ElementsMatch(t, []string{"ghost", "vampire", "zombie"}, slices.Collect(maps.Keys(board["counts"].(map[string]any))))
		state := p.ok(http.MethodGet, undeadPath+"/state", nil)
		assert.Equal(t, map[string]any{"session": board}, state)
		session, err := model.GetPlayingGameSession(p.user.Id, gameUndead)
		require.NoError(t, err)
		var stored map[string]json.RawMessage
		require.NoError(t, common.UnmarshalJsonStr(session.State, &stored))
		assert.NotContains(t, stored, "solution")
		assert.NotContains(t, stored, "seed")
		private := strings.TrimSuffix(session.State, "}") + `,"seed":12,"solution":[[1]],"detail":{"key":"secret"},"MIRRORS":null}`
		require.NoError(t, p.env.db.Model(session).Update("state", private).Error)
		assert.Equal(t, state, p.ok(http.MethodGet, undeadPath+"/state", nil))
	}
}

func TestGameUndeadInfoHidesDatabaseErrors(t *testing.T) {
	for _, query := range []string{"progress", "balance"} {
		t.Run(query, func(t *testing.T) {
			env := undeadEnv(t)
			player := env.player(0, gameTestIpA)
			private := fmt.Errorf("private database detail: seed, solution")
			if query == "progress" {
				require.NoError(t, env.db.Callback().Row().Before("gorm:row").Register("undead:progress", func(tx *gorm.DB) {
					if _, ok := tx.Statement.Model.(*model.GameRewardDay); ok {
						tx.AddError(private)
					}
				}))
			} else {
				require.NoError(t, env.db.Callback().Query().Before("gorm:query").Register("undead:balance", func(tx *gorm.DB) {
					if _, ok := tx.Statement.Dest.(*[]model.GameCoinAccount); ok {
						tx.AddError(private)
					}
				}))
			}
			response := player.call(http.MethodGet, undeadPath, nil)
			assert.Equal(t, map[string]any{
				"success": false, "message": i18n.Translate(i18n.DefaultLang, i18n.MsgGamePlayFailed),
			}, response)
		})
	}
}

func rejectUndeadJSON(t *testing.T, p *gamePlayer, path, raw, message string) {
	t.Helper()
	req := httptest.NewRequest(http.MethodPost, undeadPath+path, strings.NewReader(raw))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("New-Api-User", strconv.Itoa(p.user.Id))
	req.Header.Set("X-Forwarded-For", p.ip)
	for _, cookie := range p.cookies {
		req.AddCookie(cookie)
	}
	rec := httptest.NewRecorder()
	p.env.router.ServeHTTP(rec, req)
	require.Equal(t, http.StatusOK, rec.Code, raw)
	assert.Equal(t, "no-store", rec.Header().Get("Cache-Control"))
	var response map[string]any
	require.NoError(t, common.Unmarshal(rec.Body.Bytes(), &response))
	assert.Equal(t, false, response["success"], raw)
	assert.Equal(t, message, response["message"], raw)
	assert.Nil(t, response["data"], raw)
}

func TestGameUndeadStrictJSON(t *testing.T) {
	env := undeadEnv(t)
	p := env.player(0, gameTestIpA)
	invalidStart := i18n.Translate(i18n.DefaultLang, i18n.MsgInvalidParams)
	for _, raw := range []string{
		"null", "{}", `{"level":null}`, `{"level":-0}`, `{"level":0}`, `{"level":4}`,
		`{"level":1.0}`, `{"level":1e0}`, `{"le\u0076el":1,"level":2}`, `{"level":1.5}`, `{"level":"1"}`, `{"Level":1}`, `{"level":1,"level":2}`,
		`{"level":1,"seed":0}`, `{"level":1}{}`, "{\"level\":1}\x00", `{"level":1}` + strings.Repeat(" ", gameRequestMaxBytes),
	} {
		rejectUndeadJSON(t, p, "/start", raw, invalidStart)
	}

	synctest.Test(t, func(t *testing.T) {
		answer := undeadAnswer(t, p, 1)
		time.Sleep(10 * time.Second)
		grid, err := common.Marshal(answer["grid"])
		require.NoError(t, err)
		prefix := fmt.Sprintf(`{"session_id":%d,`, answer["session_id"])
		wire := prefix + `"grid":` + string(grid) + "}"
		invalid := i18n.Translate(i18n.DefaultLang, i18n.MsgGameReplayInvalid)
		for _, raw := range []string{
			wire + "{}", wire + "x", wire + "\x00", wire + strings.Repeat(" ", gameRequestMaxBytes),
			wire[:len(wire)-1] + `,"seed":0}`,
			strings.Replace(wire, `"grid":`, `"gri\u0064":[],"grid":`, 1),
			strings.Replace(wire, `"grid":`, `"grid":null,"grid":`, 1),
			strings.Replace(wire, `"grid":`, `"size":6,"grid":`, 1),
			strings.Replace(wire, `"session_id":`, `"session_id":1,"session_id":`, 1),
		} {
			rejectUndeadJSON(t, p, "/finish", raw, invalid)
		}
		_, wrongSize, err := undead.Generate(2, 0)
		require.NoError(t, err)
		wrong, err := common.Marshal(wrongSize)
		require.NoError(t, err)
		for _, invalidGrid := range []string{string(wrong), "null", "[]", "[null]", "[[1]]", strings.Replace(string(grid), "[[", "[[1,", 1)} {
			rejectUndeadJSON(t, p, "/submit", prefix+`"grid":`+invalidGrid+"}", invalid)
		}
		time.Sleep(time.Minute + time.Nanosecond)
		for _, id := range []string{"null", "-0", "1e0", "1.0", `"1"`, "18446744073709551616"} {
			rejectUndeadJSON(t, p, "/submit", `{"session_id":`+id+`,"grid":`+string(grid)+"}", invalid)
		}
		// Replace a room value, never a digit inside a negative mirror.
		idx := 0
		for grid[idx] != '1' || grid[idx-1] == '-' {
			idx++
		}
		for _, cell := range []string{"null", "false", "0", "-1", "-2", "-3", "4", "1.0", "1e0", "-0", "1.5", `"1"`, "{}"} {
			raw := prefix + `"grid":` + string(grid[:idx]) + cell + string(grid[idx+1:]) + "}"
			rejectUndeadJSON(t, p, "/submit", raw, invalid)
		}
		assert.EqualValues(t, 1, p.ok(http.MethodPost, undeadFinish, answer)["score"])
	})
}

func TestGameUndeadStartLockWaitIsNotPlayTime(t *testing.T) {
	env := undeadEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		// Simulate waiting for the writer during insertion, including a
		// fractional second that a seconds-only timestamp would lose.
		require.NoError(t, env.db.Callback().Create().Before("gorm:create").Register("undead:delay-insert", func(tx *gorm.DB) {
			if _, ok := tx.Statement.Dest.(*model.GameSession); ok {
				time.Sleep(180*time.Second + 875*time.Millisecond)
			}
		}))
		body := undeadAnswer(t, p, 2)
		session, err := model.GetLatestGameSession(p.user.Id, gameUndead)
		require.NoError(t, err)
		require.NotNil(t, session)
		var state undeadState
		require.True(t, state.load(session))
		assert.Equal(t, time.Now().UnixNano(), state.StartedAtNS)
		assert.Equal(t, time.Now().Unix(), session.CreatedAt)
		assert.Equal(t, session.CreatedAt, session.PlayedAt)
		invalid := i18n.Translate(i18n.DefaultLang, i18n.MsgGameReplayInvalid)
		assert.Equal(t, invalid, p.fails(http.MethodPost, undeadSubmit, body))
		undeadStarts.Delete(undeadKey(session))
		time.Sleep(6250*time.Millisecond - time.Nanosecond)
		assert.Equal(t, invalid, p.fails(http.MethodPost, undeadFinish, body))
		time.Sleep(time.Nanosecond)
		result := p.ok(http.MethodPost, undeadSubmit, body)
		assert.EqualValues(t, 6, result["progress"].(map[string]any)["seconds_today"])
		assert.Zero(t, result["reward"])
		assert.Zero(t, p.balance())
	})
}

func TestGameUndeadTimedStartRollback(t *testing.T) {
	env := undeadEnv(t)
	p := env.player(0, gameTestIpA)
	first := p.ok(http.MethodPost, undeadPath+"/start", map[string]int{"level": 1})
	// A failure while persisting the timestamp must roll back both the
	// replacement row and the deletion of the previous playable session.
	require.NoError(t, env.db.Callback().Update().Before("gorm:update").Register("undead:fail-state", func(tx *gorm.DB) {
		if _, ok := tx.Statement.Model.(*model.GameSession); ok {
			tx.AddError(fmt.Errorf("private session write failure"))
		}
	}))
	message := p.fails(http.MethodPost, undeadPath+"/start", map[string]int{"level": 2})
	assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameStartFailed), message)
	assert.Equal(t, first, p.ok(http.MethodGet, undeadPath+"/state", nil)["session"])
}

func TestGameUndeadTimeAndReceipt(t *testing.T) {
	for _, tc := range []struct {
		level, seconds, reward int
		restart                bool
	}{
		{1, 4, 0, false}, {2, 6, 0, true}, {3, 9, 0, false},
		{2, 179, 0, false}, {3, 179, 0, true}, {2, 180, 1, true}, {3, 180, 1, false},
	} {
		t.Run(fmt.Sprintf("%d/%d", tc.level, tc.seconds), func(t *testing.T) {
			// GORM caches schema channels, which cannot cross synctest bubbles.
			env := undeadEnv(t)
			synctest.Test(t, func(t *testing.T) {
				p := env.player(0, gameTestIpA)
				time.Sleep(875 * time.Millisecond)
				body := undeadAnswer(t, p, tc.level)
				session, err := model.GetLatestGameSession(p.user.Id, gameUndead)
				require.NoError(t, err)
				require.NotNil(t, session)
				var state undeadState
				require.True(t, state.load(session))
				if tc.restart {
					// Same user and synthetic SQLite ID, but a different session.
					session.Seed ^= 1
					state.StartedAtNS += int64(250 * time.Millisecond)
					time.Sleep(250 * time.Millisecond)
				} else {
					state.StartedAtNS -= int64(time.Hour)
				}
				raw, err := common.Marshal(state)
				require.NoError(t, err)
				require.NoError(t, env.db.Model(session).Updates(map[string]any{"state": string(raw), "seed": session.Seed}).Error)
				minimum := time.Duration(state.Size*state.Size) * 250 * time.Millisecond
				if tc.seconds == int(minimum/time.Second) {
					time.Sleep(minimum - time.Nanosecond)
					assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameReplayInvalid), p.fails(http.MethodPost, undeadFinish, body))
					time.Sleep(time.Nanosecond)
				} else if tc.seconds == 179 && tc.restart {
					time.Sleep(180*time.Second - time.Nanosecond)
				} else {
					time.Sleep(time.Duration(tc.seconds) * time.Second)
				}
				first := p.ok(http.MethodPost, undeadSubmit, body)
				assert.ElementsMatch(t, []string{"session_id", "score", "reward", "balance", "best_score", "limited_by", "progress", "rule", "free_daily_limit"}, slices.Collect(maps.Keys(first)))
				assert.ElementsMatch(t, []string{"daily_rewards", "min_seconds_per_coin", "tiers"}, slices.Collect(maps.Keys(first["rule"].(map[string]any))))
				progress := first["progress"].(map[string]any)
				assert.ElementsMatch(t, []string{"plays_today", "rewards_today", "ip_rewards_today", "earned_today", "free_earned_today", "ip_free_earned_today", "seconds_today", "pending_reward"}, slices.Collect(maps.Keys(progress)))
				assert.EqualValues(t, tc.seconds, progress["seconds_today"])
				assert.EqualValues(t, tc.reward, first["reward"])
				assert.EqualValues(t, tc.level, first["score"])
				assert.Nil(t, p.ok(http.MethodGet, undeadPath+"/state", nil)["session"])
				time.Sleep(skillSessionTTL*time.Second + time.Nanosecond)
				next := undeadAnswer(t, p, 1)
				assert.Equal(t, first, p.ok(http.MethodPost, undeadFinish, body))
				assert.EqualValues(t, next["session_id"], p.ok(http.MethodGet, undeadPath+"/state", nil)["session"].(map[string]any)["session_id"])
				assert.EqualValues(t, tc.reward, p.balance())
			})
		})
	}
}

func TestGameUndeadClockIsolation(t *testing.T) {
	env := undeadEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		body := undeadAnswer(t, p, 2)
		session, err := model.GetLatestGameSession(p.user.Id, gameUndead)
		require.NoError(t, err)
		require.NotNil(t, session)
		time.Sleep(180 * time.Second)
		// A new clock sharing any two identifiers must not turn an eligible
		// submission into an early one, including after a database restore.
		otherUser, otherID, otherSeed := *session, *session, *session
		otherUser.UserId++
		otherID.Id++
		otherSeed.Seed ^= 1
		for _, other := range []*model.GameSession{&otherUser, &otherID, &otherSeed} {
			key := undeadKey(other)
			undeadStarts.Set(key, time.Now())
			defer undeadStarts.Delete(key)
		}
		receipt := p.ok(http.MethodPost, undeadSubmit, body)
		assert.EqualValues(t, 180, receipt["progress"].(map[string]any)["seconds_today"])
		assert.EqualValues(t, 1, receipt["reward"])
	})
}

func TestGameUndeadExpiryDuringSettlement(t *testing.T) {
	env := undeadEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		other := env.player(0, gameTestIpB)
		atLimit := undeadAnswer(t, other, 2)
		localStart := time.Now()
		time.Sleep(time.Second)
		body := undeadAnswer(t, p, 2)
		before, err := model.GetLatestGameSession(p.user.Id, gameUndead)
		require.NoError(t, err)
		require.NotNil(t, before)
		// The persisted deadline remains one second away when the local
		// monotonic clock expires. Only the in-transaction Deadline check
		// can prevent the late credit.
		undeadStarts.Set(undeadKey(before), localStart)
		defer undeadStarts.Delete(undeadKey(before))
		account, err := model.GetGameCoinAccount(p.user.Id)
		require.NoError(t, err)
		assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameSessionNotFound), other.fails(http.MethodPost, undeadFinish, body))
		time.Sleep((skillSessionTTL - 1) * time.Second)
		assert.NotNil(t, p.ok(http.MethodGet, undeadPath+"/state", nil)["session"])
		assert.EqualValues(t, 1, other.ok(http.MethodPost, undeadFinish, atLimit)["reward"])
		// Simulate a wallet/log lock becoming available just after the TTL.
		require.NoError(t, env.db.Callback().Create().Before("gorm:create").Register("undead:delay-log", func(tx *gorm.DB) {
			if _, ok := tx.Statement.Dest.(*model.GameCoinLog); ok {
				time.Sleep(time.Nanosecond)
			}
		}))
		expired := i18n.Translate(i18n.DefaultLang, i18n.MsgGameSessionExpired)
		assert.Equal(t, expired, p.fails(http.MethodPost, undeadSubmit, body))
		assert.Nil(t, p.ok(http.MethodGet, undeadPath+"/state", nil)["session"])
		assert.Equal(t, expired, p.fails(http.MethodPost, undeadFinish, body))
		after, err := model.GetLatestGameSession(p.user.Id, gameUndead)
		require.NoError(t, err)
		assert.Equal(t, before, after)
		current, err := model.GetGameCoinAccount(p.user.Id)
		require.NoError(t, err)
		assert.Equal(t, account, current)
		var count int64
		require.NoError(t, env.db.Model(&model.GameRewardDay{}).Where("user_id = ?", p.user.Id).Count(&count).Error)
		assert.Zero(t, count)
		require.NoError(t, env.db.Model(&model.GameRewardIpDay{}).Where("ip = ?", gameRewardIpKey(p.ip)).Count(&count).Error)
		assert.Zero(t, count)
		require.NoError(t, env.db.Model(&model.GameCoinLog{}).Where("user_id = ?", p.user.Id).Count(&count).Error)
		assert.Zero(t, count)
	})
}

func TestGameUndeadConcurrentStarts(t *testing.T) {
	env := undeadEnv(t)
	gameTestWAL(t, env)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		var responses [8]map[string]any
		var wg sync.WaitGroup
		start := make(chan struct{})
		for i := range responses {
			wg.Go(func() {
				<-start
				responses[i] = p.call(http.MethodPost, undeadPath+"/start", map[string]int{"level": 2})
			})
		}
		close(start)
		wg.Wait()
		boards := map[int]map[string]any{}
		for _, res := range responses {
			require.Equal(t, true, res["success"], res["message"])
			data := res["data"].(map[string]any)
			boards[int(data["session_id"].(float64))] = data
		}
		require.Len(t, boards, 8)
		session, err := model.GetLatestGameSession(p.user.Id, gameUndead)
		require.NoError(t, err)
		require.NotNil(t, session)
		assert.Equal(t, boards[session.Id], p.ok(http.MethodGet, undeadPath+"/state", nil)["session"])
		_, grid, err := undead.Generate(2, uint32(session.Seed))
		require.NoError(t, err)
		old := map[string]any{"session_id": session.Id, "grid": grid}
		// Reproduce a second committed playing row surviving a concurrent start.
		session.Id = 0
		require.NoError(t, env.db.Create(session).Error)
		time.Sleep(180 * time.Second)
		missing := i18n.Translate(i18n.DefaultLang, i18n.MsgGameSessionNotFound)
		assert.Equal(t, missing, p.fails(http.MethodPost, undeadSubmit, old))
		assert.EqualValues(t, 1, p.ok(http.MethodPost, undeadFinish, map[string]any{"session_id": session.Id, "grid": grid})["reward"])
		assert.Nil(t, p.ok(http.MethodGet, undeadPath+"/state", nil)["session"])
		assert.Equal(t, missing, p.fails(http.MethodPost, undeadFinish, old))
		assert.Equal(t, 1.0, p.balance())
	})
}

func TestGameUndeadConcurrentFinishCreditsOnce(t *testing.T) {
	env := undeadEnv(t)
	gameTestWAL(t, env)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		// Swapping the zombie and vampire in the first column preserves
		// every boundary clue as well as the global counts.
		puzzle, originalGrid, err := undead.Generate(2, 0)
		require.NoError(t, err)
		alternative := slices.Clone(originalGrid)
		for i, row := range originalGrid {
			alternative[i] = slices.Clone(row)
		}
		alternative[2][0], alternative[3][0] = alternative[3][0], alternative[2][0]
		require.NotEqual(t, originalGrid, alternative)
		require.True(t, undead.Verify(puzzle, alternative))
		raw, err := common.Marshal(undeadState{Puzzle: puzzle, StartedAtNS: time.Now().UnixNano()})
		require.NoError(t, err)
		session, err := model.CreateGameSession(p.user.Id, gameUndead, 0, string(raw))
		require.NoError(t, err)
		time.Sleep(180 * time.Second)
		var responses [8]map[string]any
		var wg sync.WaitGroup
		start := make(chan struct{})
		for i := range responses {
			wg.Go(func() {
				<-start
				grid := [][][]int{originalGrid, alternative}[i%2]
				responses[i] = p.call(http.MethodPost, []string{undeadFinish, undeadSubmit}[i%2], map[string]any{"session_id": session.Id, "grid": grid})
			})
		}
		close(start)
		wg.Wait()
		for _, r := range responses {
			require.Equal(t, true, r["success"], r["message"])
			assert.Equal(t, responses[0]["data"], r["data"])
		}
		receipt := responses[0]["data"].(map[string]any)
		assert.EqualValues(t, 1, receipt["progress"].(map[string]any)["plays_today"])
		assert.EqualValues(t, 1, receipt["reward"])
		assert.NotContains(t, receipt, "detail")
		assert.Equal(t, 1.0, p.balance())
		var count int64
		require.NoError(t, env.db.Model(&model.GameCoinLog{}).Where("user_id = ? AND type = ?", p.user.Id, model.GameCoinLogTypeGameReward).Count(&count).Error)
		assert.EqualValues(t, 1, count)
		// An already settled session still requires a valid board for a receipt.
		require.NoError(t, env.db.Model(session).Update("detail", `{"solution":[[3]],"seed":7,"detail":"secret"}`).Error)
		original, err := model.GetUserGameSession(p.user.Id, gameUndead, session.Id)
		require.NoError(t, err)
		originalGrid[0][3] = undead.M_SLASH
		assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameReplayInvalid), p.fails(http.MethodPost, undeadFinish, map[string]any{"session_id": session.Id, "grid": originalGrid}))
		assert.Equal(t, receipt, p.ok(http.MethodPost, undeadSubmit, map[string]any{"session_id": session.Id, "grid": alternative}))
		replayed, err := model.GetUserGameSession(p.user.Id, gameUndead, session.Id)
		require.NoError(t, err)
		assert.Equal(t, original, replayed)
	})
}

func TestUndeadCorruptState(t *testing.T) {
	env := undeadEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		body := undeadAnswer(t, p, 2)
		session, err := model.GetLatestGameSession(p.user.Id, gameUndead)
		require.NoError(t, err)
		require.NotNil(t, session)
		time.Sleep(180 * time.Second)
		for _, raw := range []string{
			strings.TrimSuffix(session.State, "}") + `,"si\u007ae":8}`,
			strings.Replace(session.State, "0", "null", 1),
			strings.Replace(session.State, "0", "-0", 1),
			strings.Replace(session.State, `"mirrors":`, `"missing":`, 1),
			strings.Replace(session.State, `"top":`, `"TOP":`, 1),
			strings.Replace(session.State, `"ghost":`, `"ghost":0,"gh\u006fst":`, 1),
			strings.Replace(session.State, `"ghost":`, `"g":`, 1),
			strings.Replace(session.State, `"ghost":`, `"extra":1,"ghost":`, 1),
		} {
			require.NoError(t, env.db.Model(&model.GameSession{}).Where("id = ?", session.Id).Update("state", raw).Error)
			assert.Nil(t, p.ok(http.MethodGet, undeadPath+"/state", nil)["session"])
			assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameReplayInvalid), p.fails(http.MethodPost, undeadSubmit, body))
		}
		assert.Zero(t, p.balance())
	})
}

func TestUndeadDailyLimit(t *testing.T) {
	env := undeadEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		for i, level := range []int{1, 2, 3} {
			body := undeadAnswer(t, p, level)
			time.Sleep(180 * time.Second)
			data := p.ok(http.MethodPost, undeadSubmit, body)
			assert.EqualValues(t, []int{0, 1, 0}[i], data["reward"])
			assert.EqualValues(t, []int{180, 360, 540}[i], data["progress"].(map[string]any)["seconds_today"])
		}
		assert.Equal(t, 1.0, p.balance())
	})
}

func TestUndeadRestoredDeadline(t *testing.T) {
	env := undeadEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		for _, clock := range []string{"created_at", "started_at_ns", "cached"} {
			body := undeadAnswer(t, player, 2)
			session, err := model.GetLatestGameSession(player.user.Id, gameUndead)
			require.NoError(t, err)
			require.NotNil(t, session)
			var state undeadState
			require.True(t, state.load(session))
			// An evicted clock must never let the newer timestamp extend the
			// earlier one's deadline, even by a fraction of a second.
			if clock != "cached" {
				undeadStarts.Delete(undeadKey(session))
			}
			if clock == "created_at" {
				session.CreatedAt -= skillSessionTTL + 1
			} else {
				state.StartedAtNS -= int64(skillSessionTTL*time.Second + time.Nanosecond)
			}
			if clock == "cached" {
				// Still eligible on the local clock but expired on the stored clock.
				time.Sleep(180 * time.Second)
			}
			raw, err := common.Marshal(state)
			require.NoError(t, err)
			require.NoError(t, env.db.Model(session).Updates(map[string]any{"created_at": session.CreatedAt, "state": string(raw)}).Error)
			assert.Nil(t, player.ok(http.MethodGet, undeadPath+"/state", nil)["session"], clock)
			assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameSessionExpired), player.fails(http.MethodPost, undeadFinish, body), clock)
		}
		assert.Zero(t, player.balance())
	})
}
