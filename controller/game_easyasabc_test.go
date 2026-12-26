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
	"github.com/QuantumNous/new-api/pkg/easyasabc"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

const easyasabcPath = "/api/game/easyasabc"
const easyasabcFinish = easyasabcPath + "/finish"
const easyasabcSubmit = easyasabcPath + "/submit"

func easyasabcEnv(t *testing.T) *gameTestEnv {
	t.Helper()
	require.NoError(t, i18n.Init())
	return newGameTestEnv(t, gameSetting(func(s *operation_setting.GameSetting) {
		s.EasyAsABC.Enabled = true
	}))
}

func easyasabcAnswer(t *testing.T, player *gamePlayer, level int) map[string]any {
	t.Helper()
	view := player.ok(http.MethodPost, easyasabcPath+"/start", map[string]int{"level": level})
	id := int(view["session_id"].(float64))
	session, err := model.GetUserGameSession(player.user.Id, gameEasyAsABC, id)
	require.NoError(t, err)
	_, grid, err := easyasabc.Generate(level, uint32(session.Seed))
	require.NoError(t, err)
	return map[string]any{"session_id": id, "grid": grid}
}

func TestGameEasyAsABCDisabled(t *testing.T) {
	require.NoError(t, i18n.Init())
	player := newGameTestEnv(t, gameSetting(nil)).player(0, gameTestIpA)
	player.fails(http.MethodGet, easyasabcPath, nil)
	player.fails(http.MethodGet, easyasabcPath+"/state", nil)
	player.fails(http.MethodPost, easyasabcSubmit, nil)
	player.fails(http.MethodPost, easyasabcFinish, nil)
	assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGamePlayDisabled), player.fails(http.MethodPost, easyasabcPath+"/start", map[string]int{"level": 1}))
}

func TestGameEasyAsABCPublicCluesOnly(t *testing.T) {
	p := easyasabcEnv(t).player(0, gameTestIpA)
	info := p.ok(http.MethodGet, easyasabcPath, nil)
	assert.Equal(t, "skill", info["kind"])
	assert.ElementsMatch(t, []string{"key", "kind", "enabled", "balance", "symbol", "play_turnstile", "game_day", "server_time", "day_ends_at", "best_score", "progress", "rule", "free_daily_limit", "levels"}, slices.Collect(maps.Keys(info)))
	assert.Equal(t, []any{map[string]any{"level": 1.0, "size": 5.0}, map[string]any{"level": 2.0, "size": 6.0}, map[string]any{"level": 3.0, "size": 7.0}}, info["levels"])
	for level := 1; level <= 3; level++ {
		board := p.ok(http.MethodPost, easyasabcPath+"/start", map[string]int{"level": level})
		assert.Equal(t, level, int(board["level"].(float64)))
		assert.ElementsMatch(t, []string{"level", "size", "session_id", "top", "bottom", "left", "right"}, slices.Collect(maps.Keys(board)))
		state := p.ok(http.MethodGet, easyasabcPath+"/state", nil)
		assert.Equal(t, map[string]any{"session": board}, state)
		session, err := model.GetPlayingGameSession(p.user.Id, gameEasyAsABC)
		require.NoError(t, err)
		var stored map[string]json.RawMessage
		require.NoError(t, common.UnmarshalJsonStr(session.State, &stored))
		assert.NotContains(t, stored, "solution")
		assert.NotContains(t, stored, "seed")
		private := strings.TrimSuffix(session.State, "}") + `,"seed":12,"solution":[[1]],"detail":{"key":"secret"},"TOP":null}`
		require.NoError(t, p.env.db.Model(session).Update("state", private).Error)
		assert.Equal(t, state, p.ok(http.MethodGet, easyasabcPath+"/state", nil))
	}
}

func rejectEasyAsABCJSON(t *testing.T, p *gamePlayer, path, raw, message string) {
	t.Helper()
	req := httptest.NewRequest(http.MethodPost, easyasabcPath+path, strings.NewReader(raw))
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

func TestGameEasyAsABCStrictJSON(t *testing.T) {
	env := easyasabcEnv(t)
	p := env.player(0, gameTestIpA)
	invalidStart := i18n.Translate(i18n.DefaultLang, i18n.MsgInvalidParams)
	for _, raw := range []string{
		"null", "{}", `{"level":null}`, `{"level":-0}`, `{"level":0}`, `{"level":4}`,
		`{"level":1.0}`, `{"level":1e0}`, `{"le\u0076el":1,"level":2}`, `{"level":1.5}`, `{"level":"1"}`, `{"Level":1}`, `{"level":1,"level":2}`,
		`{"level":1,"seed":0}`, `{"level":1}{}`, "{\"level\":1}\x00", `{"level":1}` + strings.Repeat(" ", gameRequestMaxBytes),
	} {
		rejectEasyAsABCJSON(t, p, "/start", raw, invalidStart)
	}

	synctest.Test(t, func(t *testing.T) {
		answer := easyasabcAnswer(t, p, 1)
		time.Sleep(20 * time.Second)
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
			strings.Replace(wire, `"grid":`, `"size":5,"grid":`, 1),
			strings.Replace(wire, `"session_id":`, `"session_id":1,"session_id":`, 1),
		} {
			rejectEasyAsABCJSON(t, p, "/finish", raw, invalid)
		}
		_, wrongSize, err := easyasabc.Generate(2, 0)
		require.NoError(t, err)
		wrong, err := common.Marshal(wrongSize)
		require.NoError(t, err)
		for _, invalidGrid := range []string{string(wrong), "null", "[]", "[null]", "[[1]]", strings.Replace(string(grid), "[[", "[[1,", 1)} {
			rejectEasyAsABCJSON(t, p, "/submit", prefix+`"grid":`+invalidGrid+"}", invalid)
		}
		time.Sleep(time.Minute + time.Nanosecond)
		for _, id := range []string{"null", "-0", "1e0", "1.0", `"1"`, "18446744073709551616"} {
			rejectEasyAsABCJSON(t, p, "/submit", `{"session_id":`+id+`,"grid":`+string(grid)+"}", invalid)
		}
		for _, cell := range []string{"null", "false", "4", "1.0", "1e0", "-0", "-1", "1.5", `"1"`, "{}"} {
			raw := prefix + `"grid":` + strings.Replace(string(grid), "0", cell, 1) + "}"
			rejectEasyAsABCJSON(t, p, "/submit", raw, invalid)
		}
		assert.EqualValues(t, 1, p.ok(http.MethodPost, easyasabcFinish, answer)["score"])
	})
}

func TestGameEasyAsABCTimeAndReceipt(t *testing.T) {
	for _, tc := range []struct {
		level, seconds, reward int
		restart                bool
	}{
		{1, 12, 0, false}, {2, 18, 0, true}, {3, 24, 0, false},
		{2, 179, 0, false}, {3, 179, 0, true}, {2, 180, 1, true}, {3, 180, 1, false},
	} {
		t.Run(fmt.Sprintf("%d/%d", tc.level, tc.seconds), func(t *testing.T) {
			env := easyasabcEnv(t)
			synctest.Test(t, func(t *testing.T) {
				p := env.player(0, gameTestIpA)
				time.Sleep(875 * time.Millisecond)
				body := easyasabcAnswer(t, p, tc.level)
				session, err := model.GetLatestGameSession(p.user.Id, gameEasyAsABC)
				require.NoError(t, err)
				require.NotNil(t, session)
				var state easyasabcState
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
				minimum := time.Duration(state.Size*state.Size) * 500 * time.Millisecond
				if tc.seconds == int(minimum/time.Second) {
					time.Sleep(minimum - time.Nanosecond)
					assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameReplayInvalid), p.fails(http.MethodPost, easyasabcFinish, body))
					time.Sleep(time.Nanosecond)
				} else if tc.seconds == 179 && tc.restart {
					time.Sleep(180*time.Second - time.Nanosecond)
				} else {
					time.Sleep(time.Duration(tc.seconds) * time.Second)
				}
				first := p.ok(http.MethodPost, easyasabcSubmit, body)
				assert.ElementsMatch(t, []string{"session_id", "score", "reward", "balance", "best_score", "limited_by", "progress", "rule", "free_daily_limit"}, slices.Collect(maps.Keys(first)))
				assert.ElementsMatch(t, []string{"daily_rewards", "min_seconds_per_coin", "tiers"}, slices.Collect(maps.Keys(first["rule"].(map[string]any))))
				progress := first["progress"].(map[string]any)
				assert.ElementsMatch(t, []string{"plays_today", "rewards_today", "ip_rewards_today", "earned_today", "free_earned_today", "ip_free_earned_today", "seconds_today", "pending_reward"}, slices.Collect(maps.Keys(progress)))
				assert.EqualValues(t, tc.seconds, progress["seconds_today"])
				assert.EqualValues(t, tc.reward, first["reward"])
				assert.EqualValues(t, tc.level, first["score"])
				assert.Nil(t, p.ok(http.MethodGet, easyasabcPath+"/state", nil)["session"])
				time.Sleep(skillSessionTTL*time.Second + time.Nanosecond)
				next := easyasabcAnswer(t, p, 1)
				assert.Equal(t, first, p.ok(http.MethodPost, easyasabcFinish, body))
				assert.EqualValues(t, next["session_id"], p.ok(http.MethodGet, easyasabcPath+"/state", nil)["session"].(map[string]any)["session_id"])
				assert.EqualValues(t, tc.reward, p.balance())
			})
		})
	}
}

func TestGameEasyAsABCClockIsolation(t *testing.T) {
	env := easyasabcEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		body := easyasabcAnswer(t, p, 2)
		session, err := model.GetLatestGameSession(p.user.Id, gameEasyAsABC)
		require.NoError(t, err)
		require.NotNil(t, session)
		time.Sleep(180 * time.Second)

		// A fresh round sharing any two identifiers must not reset the
		// original round's elapsed time, even if a restored DB reused IDs.
		otherUser, otherRound, otherSeed := *session, *session, *session
		otherUser.UserId++
		otherRound.Id++
		otherSeed.Seed ^= 1
		for _, other := range []*model.GameSession{&otherUser, &otherRound, &otherSeed} {
			key := easyasabcKey(other)
			easyasabcStarts.Set(key, time.Now())
			defer easyasabcStarts.Delete(key)
		}
		receipt := p.ok(http.MethodPost, easyasabcSubmit, body)
		assert.EqualValues(t, 180, receipt["progress"].(map[string]any)["seconds_today"])
		assert.EqualValues(t, 1, receipt["reward"])
	})
}

func TestGameEasyAsABCQueryWaitDoesNotEarnTime(t *testing.T) {
	env := easyasabcEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		body := easyasabcAnswer(t, p, 2)
		start := time.Now()
		// Cross each boundary during the first session query, after the
		// server has received the answer but before it computes the score.
		require.NoError(t, env.db.Callback().Query().Before("gorm:query").Register("easyasabc:wait", func(tx *gorm.DB) {
			if _, ok := tx.Statement.Dest.(*[]model.GameSession); ok {
				time.Sleep(time.Nanosecond)
			}
		}))
		time.Sleep(18*time.Second - time.Nanosecond)
		assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameReplayInvalid), p.fails(http.MethodPost, easyasabcSubmit, body))
		require.GreaterOrEqual(t, time.Since(start), 18*time.Second)
		time.Sleep(180*time.Second - time.Nanosecond - time.Since(start))
		receipt := p.ok(http.MethodPost, easyasabcFinish, body)
		require.GreaterOrEqual(t, time.Since(start), 180*time.Second)
		assert.EqualValues(t, 179, receipt["progress"].(map[string]any)["seconds_today"])
		assert.Zero(t, receipt["reward"])
		assert.Zero(t, p.balance())
	})
}

func TestGameEasyAsABCExpiryDuringSettlement(t *testing.T) {
	env := easyasabcEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		other := env.player(0, gameTestIpB)
		body := easyasabcAnswer(t, p, 2)
		atLimit := easyasabcAnswer(t, other, 2)
		before, err := model.GetLatestGameSession(p.user.Id, gameEasyAsABC)
		require.NoError(t, err)
		require.NotNil(t, before)
		account, err := model.GetGameCoinAccount(p.user.Id)
		require.NoError(t, err)
		assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameSessionNotFound), other.fails(http.MethodPost, easyasabcFinish, body))
		time.Sleep(skillSessionTTL * time.Second)
		assert.NotNil(t, p.ok(http.MethodGet, easyasabcPath+"/state", nil)["session"])
		assert.EqualValues(t, 1, other.ok(http.MethodPost, easyasabcFinish, atLimit)["reward"])
		// Simulate a wallet/log lock becoming available just after the TTL.
		require.NoError(t, env.db.Callback().Create().Before("gorm:create").Register("easyasabc:delay-log", func(tx *gorm.DB) {
			if _, ok := tx.Statement.Dest.(*model.GameCoinLog); ok {
				time.Sleep(time.Nanosecond)
			}
		}))
		expired := i18n.Translate(i18n.DefaultLang, i18n.MsgGameSessionExpired)
		assert.Equal(t, expired, p.fails(http.MethodPost, easyasabcSubmit, body))
		assert.Nil(t, p.ok(http.MethodGet, easyasabcPath+"/state", nil)["session"])
		assert.Equal(t, expired, p.fails(http.MethodPost, easyasabcFinish, body))
		after, err := model.GetLatestGameSession(p.user.Id, gameEasyAsABC)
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

func TestGameEasyAsABCConcurrentStarts(t *testing.T) {
	env := easyasabcEnv(t)
	gameTestWAL(t, env)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		var responses [8]map[string]any
		var wg sync.WaitGroup
		start := make(chan struct{})
		for i := range responses {
			wg.Go(func() {
				<-start
				responses[i] = p.call(http.MethodPost, easyasabcPath+"/start", map[string]int{"level": 2})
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
		session, err := model.GetLatestGameSession(p.user.Id, gameEasyAsABC)
		require.NoError(t, err)
		require.NotNil(t, session)
		assert.Equal(t, boards[session.Id], p.ok(http.MethodGet, easyasabcPath+"/state", nil)["session"])
		_, grid, err := easyasabc.Generate(2, uint32(session.Seed))
		require.NoError(t, err)
		old := map[string]any{"session_id": session.Id, "grid": grid}
		// Reproduce a second committed playing row surviving a concurrent start.
		session.Id = 0
		require.NoError(t, env.db.Create(session).Error)
		time.Sleep(180 * time.Second)
		missing := i18n.Translate(i18n.DefaultLang, i18n.MsgGameSessionNotFound)
		assert.Equal(t, missing, p.fails(http.MethodPost, easyasabcSubmit, old))
		assert.EqualValues(t, 1, p.ok(http.MethodPost, easyasabcFinish, map[string]any{"session_id": session.Id, "grid": grid})["reward"])
		assert.Nil(t, p.ok(http.MethodGet, easyasabcPath+"/state", nil)["session"])
		assert.Equal(t, missing, p.fails(http.MethodPost, easyasabcFinish, old))
		assert.Equal(t, 1.0, p.balance())
	})
}

func easyasabcAlternatives(t *testing.T) (easyasabc.Puzzle, [][]int, [][]int) {
	t.Helper()
	// Swapping the last two rows only changes three hidden bottom clues.
	puzzle := easyasabc.Puzzle{
		Level: 2, Size: 6,
		Top: []int{1, 2, 3, 4, 1, 1}, Bottom: []int{4, 1, 0, 0, 0, 4},
		Left: []int{1, 2, 3, 4, 1, 1}, Right: []int{4, 1, 2, 3, 4, 4},
	}
	first := [][]int{
		{1, 2, 3, 4, 0, 0}, {2, 3, 4, 0, 0, 1}, {3, 4, 0, 0, 1, 2},
		{4, 0, 0, 1, 2, 3}, {0, 0, 1, 2, 3, 4}, {0, 1, 2, 3, 4, 0},
	}
	second := slices.Clone(first)
	second[4], second[5] = second[5], second[4]
	require.True(t, easyasabc.Verify(puzzle, first))
	require.True(t, easyasabc.Verify(puzzle, second))
	return puzzle, first, second
}

func TestGameEasyAsABCFixedLetters(t *testing.T) {
	env := easyasabcEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		puzzle, first, second := easyasabcAlternatives(t)
		puzzle.Givens = make([][]int, puzzle.Size)
		for i := range puzzle.Givens {
			puzzle.Givens[i] = make([]int, puzzle.Size)
		}
		puzzle.Givens[4][2] = first[4][2]
		raw, err := common.Marshal(easyasabcState{Puzzle: puzzle, StartedAtNS: time.Now().UnixNano()})
		require.NoError(t, err)
		session, err := model.CreateGameSession(p.user.Id, gameEasyAsABC, 0, string(raw))
		require.NoError(t, err)
		state := p.ok(http.MethodGet, easyasabcPath+"/state", nil)["session"].(map[string]any)
		assert.ElementsMatch(t, []string{"level", "session_id", "size", "top", "bottom", "left", "right", "givens"}, slices.Collect(maps.Keys(state)))
		assert.EqualValues(t, 1, state["givens"].([]any)[4].([]any)[2])
		time.Sleep(180 * time.Second)
		invalid := map[string]any{"session_id": session.Id, "grid": second}
		rejected := i18n.Translate(i18n.DefaultLang, i18n.MsgGameReplayInvalid)
		assert.Equal(t, rejected, p.fails(http.MethodPost, easyasabcSubmit, invalid))
		assert.Zero(t, p.balance())
		valid := map[string]any{"session_id": session.Id, "grid": first}
		assert.EqualValues(t, 1, p.ok(http.MethodPost, easyasabcSubmit, valid)["reward"])
		assert.Equal(t, rejected, p.fails(http.MethodPost, easyasabcFinish, invalid))
		assert.Equal(t, 1.0, p.balance())
	})
}

func TestGameEasyAsABCConcurrentFinishCreditsOnce(t *testing.T) {
	env := easyasabcEnv(t)
	gameTestWAL(t, env)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		puzzle, first, second := easyasabcAlternatives(t)
		raw, err := common.Marshal(easyasabcState{Puzzle: puzzle, StartedAtNS: time.Now().UnixNano()})
		require.NoError(t, err)
		session, err := model.CreateGameSession(p.user.Id, gameEasyAsABC, 0, string(raw))
		require.NoError(t, err)
		time.Sleep(180 * time.Second)
		// Swapping the first two rows breaks the top clues.
		wrong := slices.Clone(first)
		wrong[0], wrong[1] = wrong[1], wrong[0]
		invalid := map[string]any{"session_id": session.Id, "grid": wrong}
		rejected := i18n.Translate(i18n.DefaultLang, i18n.MsgGameReplayInvalid)
		assert.Equal(t, rejected, p.fails(http.MethodPost, easyasabcSubmit, invalid))
		var responses [8]map[string]any
		var wg sync.WaitGroup
		start := make(chan struct{})
		for i := range responses {
			wg.Go(func() {
				<-start
				grid := [][][]int{first, second}[i%2]
				responses[i] = p.call(http.MethodPost, []string{easyasabcFinish, easyasabcSubmit}[i%2], map[string]any{"session_id": session.Id, "grid": grid})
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
		original, err := model.GetUserGameSession(p.user.Id, gameEasyAsABC, session.Id)
		require.NoError(t, err)
		assert.Equal(t, rejected, p.fails(http.MethodPost, easyasabcFinish, invalid))
		first[0] = []int{1, 1, 3, 4, 0, 0}
		assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameReplayInvalid), p.fails(http.MethodPost, easyasabcFinish, map[string]any{"session_id": session.Id, "grid": first}))
		assert.Equal(t, receipt, p.ok(http.MethodPost, easyasabcSubmit, map[string]any{"session_id": session.Id, "grid": second}))
		replayed, err := model.GetUserGameSession(p.user.Id, gameEasyAsABC, session.Id)
		require.NoError(t, err)
		assert.Equal(t, original, replayed)
	})
}

func TestEasyAsABCCorruptState(t *testing.T) {
	env := easyasabcEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		body := easyasabcAnswer(t, p, 2)
		session, err := model.GetLatestGameSession(p.user.Id, gameEasyAsABC)
		require.NoError(t, err)
		require.NotNil(t, session)
		time.Sleep(180 * time.Second)
		for _, raw := range []string{
			strings.TrimSuffix(session.State, "}") + `,"si\u007ae":7}`,
			strings.Replace(session.State, "0", "null", 1),
			strings.Replace(session.State, "0", "-0", 1),
			strings.Replace(session.State, `"top":`, `"missing":`, 1),
			strings.Replace(session.State, `"top":[`, `"top":[5,`, 1),
			strings.TrimSuffix(session.State, "}") + `,"givens":null}`,
		} {
			require.NoError(t, env.db.Model(&model.GameSession{}).Where("id = ?", session.Id).Update("state", raw).Error)
			assert.Nil(t, p.ok(http.MethodGet, easyasabcPath+"/state", nil)["session"])
			assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameReplayInvalid), p.fails(http.MethodPost, easyasabcSubmit, body))
		}
		assert.Zero(t, p.balance())
	})
}

func TestEasyAsABCDailyLimit(t *testing.T) {
	env := easyasabcEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		for i, level := range []int{1, 2, 3} {
			body := easyasabcAnswer(t, p, level)
			time.Sleep(180 * time.Second)
			data := p.ok(http.MethodPost, easyasabcSubmit, body)
			assert.EqualValues(t, []int{0, 1, 0}[i], data["reward"])
			assert.EqualValues(t, []int{180, 360, 540}[i], data["progress"].(map[string]any)["seconds_today"])
		}
		assert.Equal(t, 1.0, p.balance())
	})
}

func TestEasyAsABCRestoredDeadline(t *testing.T) {
	env := easyasabcEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		for _, clock := range []string{"created_at", "started_at_ns", "cached"} {
			body := easyasabcAnswer(t, player, 2)
			session, err := model.GetLatestGameSession(player.user.Id, gameEasyAsABC)
			require.NoError(t, err)
			require.NotNil(t, session)
			var state easyasabcState
			require.True(t, state.load(session))
			// An evicted clock must never let the newer timestamp extend the
			// earlier one's deadline, even by a fraction of a second.
			if clock != "cached" {
				easyasabcStarts.Delete(easyasabcKey(session))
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
			assert.Nil(t, player.ok(http.MethodGet, easyasabcPath+"/state", nil)["session"], clock)
			assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameSessionExpired), player.fails(http.MethodPost, easyasabcFinish, body), clock)
		}
		assert.Zero(t, player.balance())
	})
}
