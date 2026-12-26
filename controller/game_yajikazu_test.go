package controller

import (
	"encoding/json"
	"errors"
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
	"github.com/QuantumNous/new-api/pkg/yajikazu"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

const yajikazuPath = "/api/game/yajikazu"
const yajikazuFinish = yajikazuPath + "/finish"
const yajikazuSubmit = yajikazuPath + "/submit"

func yajikazuEnv(t *testing.T) *gameTestEnv {
	t.Helper()
	require.NoError(t, i18n.Init())
	return newGameTestEnv(t, gameSetting(func(s *operation_setting.GameSetting) {
		s.Yajikazu.Enabled = true
	}))
}

func yajikazuAnswer(t *testing.T, player *gamePlayer, level int) map[string]any {
	t.Helper()
	view := player.ok(http.MethodPost, yajikazuPath+"/start", map[string]int{"level": level})
	id := int(view["session_id"].(float64))
	session, err := model.GetUserGameSession(player.user.Id, gameYajikazu, id)
	require.NoError(t, err)
	_, grid, err := yajikazu.Generate(level, uint32(session.Seed))
	require.NoError(t, err)
	return map[string]any{"session_id": id, "grid": grid}
}

func TestGameYajikazuDisabled(t *testing.T) {
	require.NoError(t, i18n.Init())
	player := newGameTestEnv(t, gameSetting(nil)).player(0, gameTestIpA)
	player.fails(http.MethodGet, yajikazuPath, nil)
	player.fails(http.MethodGet, yajikazuPath+"/state", nil)
	player.fails(http.MethodPost, yajikazuSubmit, nil)
	player.fails(http.MethodPost, yajikazuFinish, nil)
	assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGamePlayDisabled), player.fails(http.MethodPost, yajikazuPath+"/start", map[string]int{"level": 1}))
}

func TestGameYajikazuPublicCluesOnly(t *testing.T) {
	p := yajikazuEnv(t).player(0, gameTestIpA)
	info := p.ok(http.MethodGet, yajikazuPath, nil)
	assert.Equal(t, "skill", info["kind"])
	assert.ElementsMatch(t, []string{"key", "kind", "enabled", "balance", "symbol", "play_turnstile", "game_day", "server_time", "day_ends_at", "best_score", "progress", "rule", "free_daily_limit", "levels"}, slices.Collect(maps.Keys(info)))
	assert.Equal(t, []any{map[string]any{"level": 1.0, "size": 6.0}, map[string]any{"level": 2.0, "size": 8.0}, map[string]any{"level": 3.0, "size": 10.0}}, info["levels"])
	for level := 1; level <= 3; level++ {
		board := p.ok(http.MethodPost, yajikazuPath+"/start", map[string]int{"level": level})
		assert.Equal(t, level, int(board["level"].(float64)))
		rows := board["clues"].([]any)
		require.Len(t, rows, 4+2*level)
		for _, row := range rows {
			require.Len(t, row, len(rows))
			for _, clue := range row.([]any) {
				require.ElementsMatch(t, []string{"dir", "count"}, slices.Collect(maps.Keys(clue.(map[string]any))))
			}
		}
		assert.ElementsMatch(t, []string{"level", "size", "session_id", "clues"}, slices.Collect(maps.Keys(board)))
		state := p.ok(http.MethodGet, yajikazuPath+"/state", nil)
		assert.Equal(t, map[string]any{"session": board}, state)
		session, err := model.GetPlayingGameSession(p.user.Id, gameYajikazu)
		require.NoError(t, err)
		var stored map[string]json.RawMessage
		require.NoError(t, common.UnmarshalJsonStr(session.State, &stored))
		assert.NotContains(t, stored, "solution")
		assert.NotContains(t, stored, "seed")
		private := strings.TrimSuffix(session.State, "}") + `,"seed":12,"solution":[[1]],"detail":{"key":"secret"},"CLUES":null}`
		require.NoError(t, p.env.db.Model(session).Update("state", private).Error)
		assert.Equal(t, state, p.ok(http.MethodGet, yajikazuPath+"/state", nil))
	}
}

func rejectYajikazuJSON(t *testing.T, p *gamePlayer, path, raw, message string) {
	t.Helper()
	req := httptest.NewRequest(http.MethodPost, yajikazuPath+path, strings.NewReader(raw))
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

func TestGameYajikazuStrictJSON(t *testing.T) {
	env := yajikazuEnv(t)
	p := env.player(0, gameTestIpA)
	invalidStart := i18n.Translate(i18n.DefaultLang, i18n.MsgInvalidParams)
	for _, raw := range []string{
		"null", "{}", `{"level":null}`, `{"level":-0}`, `{"level":0}`, `{"level":4}`,
		`{"level":1.0}`, `{"level":1e0}`, `{"le\u0076el":1,"level":2}`, `{"level":1.5}`, `{"level":"1"}`, `{"Level":1}`, `{"level":1,"level":2}`,
		`{"level":1,"seed":0}`, `{"level":1}{}`, "{\"level\":1}\x00", `{"level":1}` + strings.Repeat(" ", gameRequestMaxBytes),
	} {
		rejectYajikazuJSON(t, p, "/start", raw, invalidStart)
	}

	synctest.Test(t, func(t *testing.T) {
		answer := yajikazuAnswer(t, p, 1)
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
			strings.Replace(wire, `"grid":`, `"size":5,"grid":`, 1),
			strings.Replace(wire, `"session_id":`, `"session_id":1,"session_id":`, 1),
		} {
			rejectYajikazuJSON(t, p, "/finish", raw, invalid)
		}
		_, wrongSize, err := yajikazu.Generate(2, 0)
		require.NoError(t, err)
		wrong, err := common.Marshal(wrongSize)
		require.NoError(t, err)
		for _, invalidGrid := range []string{string(wrong), "null", "[]", "[null]", "[[1]]", strings.Replace(string(grid), "[[", "[[1,", 1)} {
			rejectYajikazuJSON(t, p, "/submit", prefix+`"grid":`+invalidGrid+"}", invalid)
		}
		time.Sleep(time.Minute + time.Nanosecond)
		for _, id := range []string{"null", "-0", "1e0", "1.0", `"1"`, "18446744073709551616"} {
			rejectYajikazuJSON(t, p, "/submit", `{"session_id":`+id+`,"grid":`+string(grid)+"}", invalid)
		}
		for _, cell := range []string{"null", "false", "0", "3", "1.0", "1e0", "-0", "1.5", `"0"`, "{}"} {
			raw := prefix + `"grid":` + strings.Replace(string(grid), "1", cell, 1) + "}"
			rejectYajikazuJSON(t, p, "/submit", raw, invalid)
		}
		assert.EqualValues(t, 1, p.ok(http.MethodPost, yajikazuFinish, answer)["score"])
	})
}

func TestGameYajikazuStartWaitDoesNotCountAsPlay(t *testing.T) {
	env := yajikazuEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		require.NoError(t, env.db.Callback().Create().Before("gorm:create").Register("yajikazu:wait-for-insert", func(tx *gorm.DB) {
			if tx.Statement.Table == "game_sessions" {
				time.Sleep(20*time.Second + 375*time.Millisecond)
			}
		}))
		body := yajikazuAnswer(t, player, 2)
		session, err := model.GetLatestGameSession(player.user.Id, gameYajikazu)
		require.NoError(t, err)
		require.NotNil(t, session)
		invalid := i18n.Translate(i18n.DefaultLang, i18n.MsgGameReplayInvalid)
		assert.Equal(t, invalid, player.fails(http.MethodPost, yajikazuSubmit, body))
		// A different process only has the persisted timestamps.
		yajikazuStarts.Delete(yajikazuKey(session))
		// Local clocks for other rounds must not shorten or extend this one.
		for _, key := range []yajikazuClockKey{
			{session.UserId + 1, session.Id, session.Seed},
			{session.UserId, session.Id + 1, session.Seed},
			{session.UserId, session.Id, session.Seed ^ 1},
		} {
			yajikazuStarts.Set(key, time.Now().Add(time.Minute))
			defer yajikazuStarts.Delete(key)
		}
		time.Sleep(16*time.Second - time.Nanosecond)
		assert.Equal(t, invalid, player.fails(http.MethodPost, yajikazuFinish, body))
		time.Sleep(164 * time.Second)
		result := player.ok(http.MethodPost, yajikazuFinish, body)
		assert.EqualValues(t, 179, result["progress"].(map[string]any)["seconds_today"])
		assert.Zero(t, result["reward"])
		assert.Zero(t, player.balance())
	})
}

func TestGameYajikazuRejectedStartKeepsPreviousBoard(t *testing.T) {
	env := yajikazuEnv(t)
	p := env.player(0, gameTestIpA)
	body := map[string]int{"level": 1}
	board := p.ok(http.MethodPost, yajikazuPath+"/start", body)

	previous := common.TurnstileCheckEnabled
	t.Cleanup(func() { common.TurnstileCheckEnabled = previous })
	common.TurnstileCheckEnabled = true
	setting := operation_setting.GetGameSetting().Clone()
	setting.PlayTurnstileEnabled = true
	operation_setting.SetGameSettingForTest(setting)
	assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameTurnstileRequired), p.fails(http.MethodPost, yajikazuPath+"/start", body))
	assert.Equal(t, board, p.ok(http.MethodGet, yajikazuPath+"/state", nil)["session"])

	common.TurnstileCheckEnabled = false
	require.NoError(t, env.db.Callback().Update().Before("gorm:update").Register("yajikazu:fail-state-write", func(tx *gorm.DB) {
		if tx.Statement.Table == "game_sessions" {
			tx.AddError(errors.New("cannot persist puzzle"))
		}
	}))
	assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameStartFailed), p.fails(http.MethodPost, yajikazuPath+"/start", body))
	assert.Equal(t, board, p.ok(http.MethodGet, yajikazuPath+"/state", nil)["session"])
}

func TestGameYajikazuTimeAndReceipt(t *testing.T) {
	for _, tc := range []struct {
		level, seconds, reward int
		restart                bool
	}{
		{1, 9, 0, false}, {2, 16, 0, true}, {3, 25, 0, false},
		{2, 179, 0, false}, {3, 179, 0, true}, {2, 180, 1, true}, {3, 180, 1, false},
	} {
		t.Run(fmt.Sprintf("%d/%d", tc.level, tc.seconds), func(t *testing.T) {
			env := yajikazuEnv(t)
			synctest.Test(t, func(t *testing.T) {
				p := env.player(0, gameTestIpA)
				time.Sleep(875 * time.Millisecond)
				body := yajikazuAnswer(t, p, tc.level)
				session, err := model.GetLatestGameSession(p.user.Id, gameYajikazu)
				require.NoError(t, err)
				require.NotNil(t, session)
				var state yajikazuState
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
					assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameReplayInvalid), p.fails(http.MethodPost, yajikazuFinish, body))
					time.Sleep(time.Nanosecond)
				} else if tc.seconds == 179 && tc.restart {
					time.Sleep(180*time.Second - time.Nanosecond)
				} else {
					time.Sleep(time.Duration(tc.seconds) * time.Second)
				}
				first := p.ok(http.MethodPost, yajikazuSubmit, body)
				assert.ElementsMatch(t, []string{"session_id", "score", "reward", "balance", "best_score", "limited_by", "progress", "rule", "free_daily_limit"}, slices.Collect(maps.Keys(first)))
				assert.ElementsMatch(t, []string{"daily_rewards", "min_seconds_per_coin", "tiers"}, slices.Collect(maps.Keys(first["rule"].(map[string]any))))
				progress := first["progress"].(map[string]any)
				assert.ElementsMatch(t, []string{"plays_today", "rewards_today", "ip_rewards_today", "earned_today", "free_earned_today", "ip_free_earned_today", "seconds_today", "pending_reward"}, slices.Collect(maps.Keys(progress)))
				assert.EqualValues(t, tc.seconds, progress["seconds_today"])
				assert.EqualValues(t, tc.reward, first["reward"])
				assert.EqualValues(t, tc.level, first["score"])
				assert.Nil(t, p.ok(http.MethodGet, yajikazuPath+"/state", nil)["session"])
				time.Sleep(skillSessionTTL*time.Second + time.Nanosecond)
				next := yajikazuAnswer(t, p, 1)
				assert.Equal(t, first, p.ok(http.MethodPost, yajikazuFinish, body))
				assert.EqualValues(t, next["session_id"], p.ok(http.MethodGet, yajikazuPath+"/state", nil)["session"].(map[string]any)["session_id"])
				assert.EqualValues(t, tc.reward, p.balance())
			})
		})
	}
}

func TestGameYajikazuExpiryDuringSettlement(t *testing.T) {
	env := yajikazuEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		other := env.player(0, gameTestIpB)
		body := yajikazuAnswer(t, p, 2)
		atLimit := yajikazuAnswer(t, other, 2)
		before, err := model.GetLatestGameSession(p.user.Id, gameYajikazu)
		require.NoError(t, err)
		require.NotNil(t, before)
		account, err := model.GetGameCoinAccount(p.user.Id)
		require.NoError(t, err)
		assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameSessionNotFound), other.fails(http.MethodPost, yajikazuFinish, body))
		time.Sleep(skillSessionTTL * time.Second)
		assert.NotNil(t, p.ok(http.MethodGet, yajikazuPath+"/state", nil)["session"])
		assert.EqualValues(t, 1, other.ok(http.MethodPost, yajikazuFinish, atLimit)["reward"])
		// Simulate a wallet/log lock becoming available just after the TTL.
		require.NoError(t, env.db.Callback().Create().Before("gorm:create").Register("yajikazu:delay-log", func(tx *gorm.DB) {
			if _, ok := tx.Statement.Dest.(*model.GameCoinLog); ok {
				time.Sleep(time.Nanosecond)
			}
		}))
		expired := i18n.Translate(i18n.DefaultLang, i18n.MsgGameSessionExpired)
		assert.Equal(t, expired, p.fails(http.MethodPost, yajikazuSubmit, body))
		assert.Nil(t, p.ok(http.MethodGet, yajikazuPath+"/state", nil)["session"])
		assert.Equal(t, expired, p.fails(http.MethodPost, yajikazuFinish, body))
		after, err := model.GetLatestGameSession(p.user.Id, gameYajikazu)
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

func TestGameYajikazuConcurrentStarts(t *testing.T) {
	env := yajikazuEnv(t)
	gameTestWAL(t, env)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		var responses [8]map[string]any
		var wg sync.WaitGroup
		start := make(chan struct{})
		for i := range responses {
			wg.Go(func() {
				<-start
				responses[i] = p.call(http.MethodPost, yajikazuPath+"/start", map[string]int{"level": 2})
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
		session, err := model.GetLatestGameSession(p.user.Id, gameYajikazu)
		require.NoError(t, err)
		require.NotNil(t, session)
		assert.Equal(t, boards[session.Id], p.ok(http.MethodGet, yajikazuPath+"/state", nil)["session"])
		_, grid, err := yajikazu.Generate(2, uint32(session.Seed))
		require.NoError(t, err)
		old := map[string]any{"session_id": session.Id, "grid": grid}
		time.Sleep(180 * time.Second)
		// Commit a newer playing row after the controller read the old one.
		// Only the in-transaction supersession check can reject this finish.
		session.Id = 0
		require.NoError(t, env.db.Callback().Query().After("gorm:query").Register("yajikazu:newer-round", func(tx *gorm.DB) {
			if tx.Statement.Table == "game_sessions" && session.Id == 0 {
				tx.AddError(env.db.Create(session).Error)
			}
		}))
		missing := i18n.Translate(i18n.DefaultLang, i18n.MsgGameSessionNotFound)
		assert.Equal(t, missing, p.fails(http.MethodPost, yajikazuSubmit, old))
		require.Greater(t, session.Id, old["session_id"].(int))
		assert.Zero(t, p.balance())
		assert.Equal(t, missing, p.fails(http.MethodPost, yajikazuFinish, old))
		assert.EqualValues(t, 1, p.ok(http.MethodPost, yajikazuFinish, map[string]any{"session_id": session.Id, "grid": grid})["reward"])
		assert.Nil(t, p.ok(http.MethodGet, yajikazuPath+"/state", nil)["session"])
		assert.Equal(t, missing, p.fails(http.MethodPost, yajikazuFinish, old))
		assert.Equal(t, 1.0, p.balance())
	})
}

func TestGameYajikazuConcurrentFinishCreditsOnce(t *testing.T) {
	env := yajikazuEnv(t)
	gameTestWAL(t, env)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		// No white arrow looks back at the first column. The two ends
		// of that column can be shaded independently.
		var clues [8][8]yajikazu.Clue
		var left, top [8][8]int
		for r := range clues {
			for c := range clues[r] {
				clues[r][c].Dir = 2
				left[r][c], top[r][c] = 1, 1
			}
		}
		left[7][0], top[0][0] = 2, 2
		raw, err := common.Marshal(map[string]any{"level": 2, "size": 8, "clues": clues, "started_at_ns": time.Now().UnixNano()})
		require.NoError(t, err)
		session, err := model.CreateGameSession(p.user.Id, gameYajikazu, 0, string(raw))
		require.NoError(t, err)
		time.Sleep(180 * time.Second)
		var responses [8]map[string]any
		var wg sync.WaitGroup
		start := make(chan struct{})
		for i := range responses {
			wg.Go(func() {
				<-start
				grid := [][8][8]int{left, top}[i%2]
				responses[i] = p.call(http.MethodPost, []string{yajikazuFinish, yajikazuSubmit}[i%2], map[string]any{"session_id": session.Id, "grid": grid})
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
		original, err := model.GetUserGameSession(p.user.Id, gameYajikazu, session.Id)
		require.NoError(t, err)
		left[0][0], left[0][1] = 2, 2
		assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameReplayInvalid), p.fails(http.MethodPost, yajikazuFinish, map[string]any{"session_id": session.Id, "grid": left}))
		assert.Equal(t, receipt, p.ok(http.MethodPost, yajikazuSubmit, map[string]any{"session_id": session.Id, "grid": top}))
		replayed, err := model.GetUserGameSession(p.user.Id, gameYajikazu, session.Id)
		require.NoError(t, err)
		assert.Equal(t, original, replayed)
	})
}

func TestYajikazuCorruptState(t *testing.T) {
	env := yajikazuEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		body := yajikazuAnswer(t, p, 2)
		session, err := model.GetLatestGameSession(p.user.Id, gameYajikazu)
		require.NoError(t, err)
		require.NotNil(t, session)
		time.Sleep(180 * time.Second)
		for _, raw := range []string{
			strings.TrimSuffix(session.State, "}") + `,"si\u007ae":7}`,
			strings.Replace(session.State, `"count":`, `"count":null,"count":`, 1),
			strings.Replace(session.State, `"count":`, `"Count":`, 1),
			strings.Replace(session.State, `"dir":`, `"dir":-0,"dir":`, 1),
			strings.Replace(session.State, `"dir":`, `"d\u0069r":1,"dir":`, 1),
			strings.Replace(session.State, `"dir":`, `"seed":42,"dir":`, 1),
			strings.Replace(session.State, `"clues":`, `"missing":`, 1),
		} {
			require.NoError(t, env.db.Model(&model.GameSession{}).Where("id = ?", session.Id).Update("state", raw).Error)
			assert.Nil(t, p.ok(http.MethodGet, yajikazuPath+"/state", nil)["session"])
			assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameReplayInvalid), p.fails(http.MethodPost, yajikazuSubmit, body))
		}
		assert.Zero(t, p.balance())
	})
}

func TestYajikazuDailyLimit(t *testing.T) {
	env := yajikazuEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		for i, level := range []int{1, 2, 3} {
			body := yajikazuAnswer(t, p, level)
			time.Sleep(180 * time.Second)
			data := p.ok(http.MethodPost, yajikazuSubmit, body)
			assert.EqualValues(t, []int{0, 1, 0}[i], data["reward"])
			assert.EqualValues(t, []int{180, 360, 540}[i], data["progress"].(map[string]any)["seconds_today"])
		}
		assert.Equal(t, 1.0, p.balance())
	})
}

func TestYajikazuRestoredDeadline(t *testing.T) {
	env := yajikazuEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		for _, clock := range []string{"created_at", "started_at_ns", "cached"} {
			body := yajikazuAnswer(t, player, 2)
			session, err := model.GetLatestGameSession(player.user.Id, gameYajikazu)
			require.NoError(t, err)
			require.NotNil(t, session)
			var state yajikazuState
			require.True(t, state.load(session))
			// An evicted clock must never let the newer timestamp extend the
			// earlier one's deadline, even by a fraction of a second.
			if clock != "cached" {
				yajikazuStarts.Delete(yajikazuKey(session))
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
			assert.Nil(t, player.ok(http.MethodGet, yajikazuPath+"/state", nil)["session"], clock)
			assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameSessionExpired), player.fails(http.MethodPost, yajikazuFinish, body), clock)
		}
		assert.Zero(t, player.balance())
	})
}
