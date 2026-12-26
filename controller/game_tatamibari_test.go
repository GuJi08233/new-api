package controller

import (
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
	"github.com/QuantumNous/new-api/pkg/tatamibari"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

const tatamibariPath = "/api/game/tatamibari"

func tatamibariEnv(t *testing.T) *gameTestEnv {
	t.Helper()
	require.NoError(t, i18n.Init())
	return newGameTestEnv(t, gameSetting(func(setting *operation_setting.GameSetting) {
		setting.Tatamibari.Enabled = true
	}))
}

func tatamibariRound(t *testing.T, p *gamePlayer, level int) (*model.GameSession, map[string]any) {
	t.Helper()
	board := p.ok(http.MethodPost, tatamibariPath+"/start", map[string]int{"level": level})
	session, err := model.GetUserGameSession(p.user.Id, gameTatamibari, int(board["session_id"].(float64)))
	require.NoError(t, err)
	puzzle, solution, err := tatamibari.Generate(level, uint32(session.Seed))
	require.NoError(t, err)
	require.True(t, tatamibari.Verify(puzzle, solution))
	t.Cleanup(func() { forgetTatamibariStart(session) })
	return session, map[string]any{"session_id": session.Id, "level": level, "rects": solution}
}

func TestGameTatamibariDisabled(t *testing.T) {
	require.NoError(t, i18n.Init())
	p := newGameTestEnv(t, gameSetting(nil)).player(0, gameTestIpA)
	for _, path := range []string{"", "/state"} {
		assert.Equal(t, gameMessage(i18n.MsgGamePlayDisabled), p.fails(http.MethodGet, tatamibariPath+path, nil))
	}
	for _, path := range []string{"/start", "/submit", "/finish"} {
		assert.Equal(t, gameMessage(i18n.MsgGamePlayDisabled), p.fails(http.MethodPost, tatamibariPath+path, nil))
	}
}

func TestTatamibariPublicViews(t *testing.T) {
	env := tatamibariEnv(t)
	p := env.player(0, gameTestIpA)
	info := p.ok(http.MethodGet, tatamibariPath, nil)
	assert.ElementsMatch(t, []string{"key", "kind", "enabled", "balance", "symbol", "play_turnstile", "game_day", "server_time", "day_ends_at", "best_score", "progress", "rule", "free_daily_limit", "levels"}, slices.Collect(maps.Keys(info)))
	assert.Equal(t, []any{map[string]any{"level": 1.0, "size": 6.0}, map[string]any{"level": 2.0, "size": 8.0}, map[string]any{"level": 3.0, "size": 10.0}}, info["levels"])
	assert.EqualValues(t, 180, info["rule"].(map[string]any)["min_seconds_per_coin"])
	for level := 1; level <= 3; level++ {
		view := p.ok(http.MethodPost, tatamibariPath+"/start", map[string]int{"level": level})
		assert.ElementsMatch(t, []string{"session_id", "level", "size", "clues"}, slices.Collect(maps.Keys(view)))
		session, err := model.GetUserGameSession(p.user.Id, gameTatamibari, int(view["session_id"].(float64)))
		require.NoError(t, err)
		assert.NotContains(t, session.State, "solution")
		assert.NotContains(t, session.State, "seed")
		private := strings.TrimSuffix(session.State, "}") + `,"seed":12,"solution":[1],"detail":{"secret":true}}`
		require.NoError(t, env.db.Model(session).Update("state", private).Error)
		assert.Equal(t, map[string]any{"session": view}, p.ok(http.MethodGet, tatamibariPath+"/state", nil))
		forgetTatamibariStart(session)
	}
}

func TestTatamibariStrictEnvelopeAndSettlement(t *testing.T) {
	env := tatamibariEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		session, answer := tatamibariRound(t, p, 1)
		reject := func(path, raw, message string) {
			t.Helper()
			req := httptest.NewRequest(http.MethodPost, tatamibariPath+path, strings.NewReader(raw))
			req.Header.Set("Content-Type", "application/json")
			req.Header.Set("New-Api-User", strconv.Itoa(p.user.Id))
			req.Header.Set("X-Forwarded-For", p.ip)
			for _, cookie := range p.cookies {
				req.AddCookie(cookie)
			}
			rec := httptest.NewRecorder()
			env.router.ServeHTTP(rec, req)
			require.Equal(t, http.StatusOK, rec.Code)
			assert.Equal(t, "no-store", rec.Header().Get("Cache-Control"))
			var response map[string]any
			require.NoError(t, common.Unmarshal(rec.Body.Bytes(), &response))
			assert.Equal(t, false, response["success"], "%.200s", raw)
			assert.Equal(t, gameMessage(message), response["message"], "%.200s", raw)
			assert.Nil(t, response["data"])
		}
		for _, raw := range []string{
			"null", "{}", `{"Level":1}`, `{"level":0}`, `{"level":4}`, `{"level":null}`, `{"level":"1"}`,
			`{"level":1.0}`, `{"level":1e0}`, `{"level":-0}`, `{"level":1,"seed":0}`,
			`{"level":1,"le\u0076el":2}`, `{"level":1}{}`, `{"level":1}` + strings.Repeat(" ", gameRequestMaxBytes),
		} {
			reject("/start", raw, i18n.MsgInvalidParams)
		}
		time.Sleep(10 * time.Second)
		raw, err := common.Marshal(answer["rects"])
		require.NoError(t, err)
		prefix := fmt.Sprintf(`{"session_id":%d,"rects":`, session.Id)
		wire := prefix + string(raw) + "}"
		for _, body := range []string{
			wire + "x", wire + "\x00", wire + strings.Repeat(" ", gameRequestMaxBytes),
			wire[:len(wire)-1] + `,"detail":{}}`, wire[:len(wire)-1] + `,"rec\u0074s":[]}`,
			wire[:len(wire)-1] + `,"level":null}`, wire[:len(wire)-1] + `,"size":null}`,
			wire[:len(wire)-1] + `,"level":2}`, wire[:len(wire)-1] + `,"size":8}`,
			prefix + "null}", prefix + "[]}", prefix + "[null]}", prefix + "[{}]}", prefix + "[[0,0,1,6]]}",
			strings.Replace(wire, `"rects":`, `"session_id":1,"rects":`, 1),
			strings.Replace(wire, `"rects":`, `"Rects":`, 1),
			strings.Replace(wire, `,"rects":`, `.0,"rects":`, 1),
		} {
			reject("/finish", body, i18n.MsgGameReplayInvalid)
		}
		// Both aliases share the same per-minute request budget.
		time.Sleep(time.Minute + time.Nanosecond)
		for _, field := range []string{
			"", `"R":0,`, `"r":null,`, `"r":false,`, `"r":-0,`, `"r":0.0,`, `"r":0e0,`, `"r":"0",`,
			`"r":6,`, `"r":-1,`, `"r":18446744073709551616,`, `"r":0,"reward":1,`, `"r":0,"\u0072":0,`,
		} {
			reject("/submit", strings.Replace(wire, `"r":0,`, field, 1), i18n.MsgGameReplayInvalid)
		}
		response := p.ok(http.MethodPost, tatamibariPath+"/submit", answer)
		assert.ElementsMatch(t, []string{"session_id", "score", "reward", "balance", "best_score", "limited_by", "progress", "rule", "free_daily_limit"}, slices.Collect(maps.Keys(response)))
		assert.EqualValues(t, 1, response["score"])
		assert.Equal(t, response, p.ok(http.MethodPost, tatamibariPath+"/finish", answer))
		reject("/finish", strings.Replace(wire, `"w":6`, `"w":5`, 1), i18n.MsgGameReplayInvalid)
	})
}

func TestTatamibariTimedStartAndMinimum(t *testing.T) {
	env := tatamibariEnv(t)
	synctest.Test(t, func(t *testing.T) {
		require.NoError(t, env.db.Callback().Create().After("gorm:create").Register("tatamibari:wait", func(tx *gorm.DB) {
			if tx.Statement.Table == "game_sessions" {
				time.Sleep(30 * time.Second)
			}
		}))
		time.Sleep(875 * time.Millisecond)
		for level := 1; level <= 3; level++ {
			p := env.player(0, gameTestIpA)
			session, answer := tatamibariRound(t, p, level)
			var state tatamibariState
			require.NoError(t, common.UnmarshalJsonStr(session.State, &state))
			assert.Equal(t, time.Now().UnixNano(), state.StartedAtNS)
			assert.Equal(t, time.Now().Unix(), session.CreatedAt)
			assert.Equal(t, session.CreatedAt, session.PlayedAt)
			if level == 2 {
				forgetTatamibariStart(session)
			}
			floor := time.Duration(len(answer["rects"].([]tatamibari.Rect))) * 100 * time.Millisecond
			time.Sleep(floor - time.Nanosecond)
			assert.Equal(t, gameMessage(i18n.MsgGameReplayInvalid), p.fails(http.MethodPost, tatamibariPath+"/submit", answer))
			time.Sleep(time.Nanosecond)
			result := p.ok(http.MethodPost, tatamibariPath+"/finish", answer)
			assert.EqualValues(t, int(floor/time.Second), result["progress"].(map[string]any)["seconds_today"])
			assert.Zero(t, result["reward"])
		}
	})
}

func TestTatamibariRewardThresholdExcludesQueryWait(t *testing.T) {
	env := tatamibariEnv(t)
	synctest.Test(t, func(t *testing.T) {
		// The shortest generated level 2 board has ten rectangles.
		puzzle, solution, err := tatamibari.Generate(2, 2000)
		require.NoError(t, err)
		require.Len(t, solution, 10)
		require.NoError(t, env.db.Callback().Query().Before("gorm:query").Register("tatamibari:wait-for-read", func(tx *gorm.DB) {
			if tx.Statement.Table == "game_sessions" {
				time.Sleep(time.Nanosecond)
			}
		}))
		for i, duration := range []time.Duration{179 * time.Second, 180*time.Second - time.Nanosecond, 180 * time.Second} {
			p := env.player(0, fmt.Sprintf("192.0.2.%d", i+1))
			raw, err := common.Marshal(tatamibariState{Puzzle: puzzle, StartedAtNS: time.Now().UnixNano()})
			require.NoError(t, err)
			session, err := model.CreateGameSession(p.user.Id, gameTatamibari, 2000, string(raw))
			require.NoError(t, err)
			time.Sleep(duration)
			result := p.ok(http.MethodPost, tatamibariPath+"/finish", map[string]any{"session_id": session.Id, "rects": solution})
			assert.EqualValues(t, duration/time.Second, result["progress"].(map[string]any)["seconds_today"])
			if duration < 180*time.Second {
				assert.Zero(t, result["reward"])
				assert.Equal(t, model.GameRewardLimitedByTime, result["limited_by"])
			} else {
				assert.EqualValues(t, 1, result["reward"])
				assert.Equal(t, 1.0, p.balance())
			}
		}
	})
}

func TestTatamibariClockIsolationAndRollback(t *testing.T) {
	env := tatamibariEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		session, answer := tatamibariRound(t, p, 2)
		require.NoError(t, env.db.Callback().Update().After("gorm:update").Register("tatamibari:fail-state", func(tx *gorm.DB) {
			if tx.Statement.Table == "game_sessions" {
				tx.AddError(errors.New("cannot persist timed state"))
			}
		}))
		assert.Equal(t, gameMessage(i18n.MsgGameStartFailed), p.fails(http.MethodPost, tatamibariPath+"/start", map[string]int{"level": 3}))
		require.NoError(t, env.db.Callback().Update().Remove("tatamibari:fail-state"))
		current, err := model.GetLatestGameSession(p.user.Id, gameTatamibari)
		require.NoError(t, err)
		require.Equal(t, session, current)
		foreign, next, reused := *session, *session, *session
		foreign.UserId++
		next.Id++
		reused.Seed ^= 1
		for _, other := range []*model.GameSession{&foreign, &next, &reused} {
			rememberTatamibariStart(other, time.Now().Add(time.Hour))
			defer forgetTatamibariStart(other)
		}
		// The persisted clock advances while the monotonic reading stays put.
		var state tatamibariState
		require.NoError(t, common.UnmarshalJsonStr(session.State, &state))
		state.StartedAtNS -= int64(180 * time.Second)
		data, err := common.Marshal(state)
		require.NoError(t, err)
		require.NoError(t, env.db.Model(session).Updates(map[string]any{"state": string(data), "created_at": session.CreatedAt - 180}).Error)
		assert.NotNil(t, p.ok(http.MethodGet, tatamibariPath+"/state", nil)["session"])
		time.Sleep(2 * time.Second)
		result := p.ok(http.MethodPost, tatamibariPath+"/submit", answer)
		assert.Zero(t, result["reward"])
		assert.EqualValues(t, 2, result["progress"].(map[string]any)["seconds_today"])
	})
}

func TestTatamibariDeadlineDuringSettlement(t *testing.T) {
	env := tatamibariEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		other := env.player(0, gameTestIpB)
		old, answer := tatamibariRound(t, p, 2)
		_, otherAnswer := tatamibariRound(t, other, 2)
		assert.Equal(t, gameMessage(i18n.MsgGameSessionNotFound), other.fails(http.MethodPost, tatamibariPath+"/submit", answer))
		rememberTatamibariStart(old, time.Now().Add(-time.Second))
		time.Sleep((skillSessionTTL - 1) * time.Second)
		assert.NotNil(t, p.ok(http.MethodGet, tatamibariPath+"/state", nil)["session"])
		// Only the monotonic deadline elapses during the log write.
		require.NoError(t, env.db.Callback().Create().After("gorm:create").Register("tatamibari:wait-log", func(tx *gorm.DB) {
			if _, ok := tx.Statement.Dest.(*model.GameCoinLog); ok {
				time.Sleep(time.Nanosecond)
			}
		}))
		assert.Equal(t, gameMessage(i18n.MsgGameSessionExpired), p.fails(http.MethodPost, tatamibariPath+"/submit", answer))
		assert.Nil(t, p.ok(http.MethodGet, tatamibariPath+"/state", nil)["session"])
		stored, err := model.GetLatestGameSession(p.user.Id, gameTatamibari)
		require.NoError(t, err)
		assert.Equal(t, old, stored)
		assert.Zero(t, p.balance())
		var count int64
		for _, table := range []any{&model.GameRewardDay{}, &model.GameCoinLog{}} {
			require.NoError(t, env.db.Model(table).Where("user_id = ?", p.user.Id).Count(&count).Error)
			assert.Zero(t, count)
		}
		require.NoError(t, env.db.Callback().Create().Remove("tatamibari:wait-log"))
		time.Sleep(time.Second - time.Nanosecond)
		assert.EqualValues(t, 1, other.ok(http.MethodPost, tatamibariPath+"/finish", otherAnswer)["reward"])
	})
}

func TestTatamibariSupersededRoundCannotResume(t *testing.T) {
	env := tatamibariEnv(t)
	gameTestWAL(t, env)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		old, answer := tatamibariRound(t, p, 2)
		// Model two concurrent starts that both left a playing row.
		newest := *old
		newest.Id = 0
		require.NoError(t, env.db.Create(&newest).Error)
		time.Sleep(180 * time.Second)
		board := p.ok(http.MethodGet, tatamibariPath+"/state", nil)["session"].(map[string]any)
		assert.EqualValues(t, newest.Id, board["session_id"])
		assert.Equal(t, gameMessage(i18n.MsgGameSessionNotFound), p.fails(http.MethodPost, tatamibariPath+"/submit", answer))
		latest := maps.Clone(answer)
		latest["session_id"] = newest.Id
		assert.EqualValues(t, 1, p.ok(http.MethodPost, tatamibariPath+"/submit", latest)["reward"])
		assert.Nil(t, p.ok(http.MethodGet, tatamibariPath+"/state", nil)["session"])
		assert.Equal(t, gameMessage(i18n.MsgGameSessionNotFound), p.fails(http.MethodPost, tatamibariPath+"/finish", answer))
		assert.Equal(t, 1.0, p.balance())
	})
}

func TestTatamibariConcurrentWALStarts(t *testing.T) {
	env := tatamibariEnv(t)
	gameTestWAL(t, env)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		var responses [8]map[string]any
		var wg sync.WaitGroup
		start := make(chan struct{})
		for i := range responses {
			wg.Go(func() {
				<-start
				responses[i] = p.call(http.MethodPost, tatamibariPath+"/start", map[string]int{"level": 2})
			})
		}
		close(start)
		wg.Wait()
		boards := map[int]map[string]any{}
		for _, response := range responses {
			require.Equal(t, true, response["success"], response["message"])
			board := response["data"].(map[string]any)
			boards[int(board["session_id"].(float64))] = board
		}
		require.Len(t, boards, 8)
		latest := slices.Max(slices.Collect(maps.Keys(boards)))
		assert.Equal(t, boards[latest], p.ok(http.MethodGet, tatamibariPath+"/state", nil)["session"])
		var active []model.GameSession
		require.NoError(t, env.db.Where("user_id = ? AND game = ? AND status = ?", p.user.Id, gameTatamibari, model.GameSessionStatusPlaying).Find(&active).Error)
		require.Len(t, active, 1)
		assert.Equal(t, latest, active[0].Id)
	})
}

func TestTatamibariConcurrentWALSettlement(t *testing.T) {
	env := tatamibariEnv(t)
	gameTestWAL(t, env)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		// Two exact covers with different boundaries on the same public board.
		board := tatamibari.Puzzle{Level: 2, Size: 8, Clues: make([][]string, 8)}
		var first []tatamibari.Rect
		for row := range board.Clues {
			board.Clues[row] = make([]string, 8)
			board.Clues[row][0] = "-"
			if row == 0 || row == 2 {
				board.Clues[row][7] = "-"
				first = append(first, tatamibari.Rect{R: row, H: 1, W: 4}, tatamibari.Rect{R: row, C: 4, H: 1, W: 4})
			} else {
				first = append(first, tatamibari.Rect{R: row, H: 1, W: 8})
			}
		}
		other := slices.Clone(first)
		other[0].W, other[1].C, other[1].W = 3, 3, 5
		require.True(t, tatamibari.Verify(board, first))
		require.True(t, tatamibari.Verify(board, other))
		raw, err := common.Marshal(tatamibariState{Puzzle: board, StartedAtNS: time.Now().UnixNano()})
		require.NoError(t, err)
		session, err := model.CreateGameSession(p.user.Id, gameTatamibari, 0, string(raw))
		require.NoError(t, err)
		time.Sleep(180 * time.Second)
		var responses [8]map[string]any
		var wg sync.WaitGroup
		start := make(chan struct{})
		for i := range responses {
			wg.Go(func() {
				<-start
				path := []string{"/submit", "/finish"}[i/2%2]
				responses[i] = p.call(http.MethodPost, tatamibariPath+path, map[string]any{"session_id": session.Id, "rects": [][]tatamibari.Rect{first, other}[i%2]})
			})
		}
		close(start)
		wg.Wait()
		for _, response := range responses {
			require.Equal(t, true, response["success"], response["message"])
			assert.Equal(t, responses[0]["data"], response["data"])
		}
		receipt := responses[0]["data"].(map[string]any)
		assert.NotContains(t, receipt, "detail")
		assert.EqualValues(t, 1, receipt["reward"])
		progress := receipt["progress"].(map[string]any)
		assert.EqualValues(t, 1, progress["plays_today"])
		assert.EqualValues(t, 1, progress["rewards_today"])
		assert.EqualValues(t, 180, progress["seconds_today"])
		next := p.ok(http.MethodPost, tatamibariPath+"/start", map[string]int{"level": 1})
		first[0].W--
		assert.Equal(t, gameMessage(i18n.MsgGameReplayInvalid), p.fails(http.MethodPost, tatamibariPath+"/finish", map[string]any{"session_id": session.Id, "rects": first}))
		assert.Equal(t, receipt, p.ok(http.MethodPost, tatamibariPath+"/finish", map[string]any{"session_id": session.Id, "rects": other}))
		assert.Equal(t, next, p.ok(http.MethodGet, tatamibariPath+"/state", nil)["session"])
		assert.Equal(t, 1.0, p.balance())
		var n int64
		require.NoError(t, env.db.Model(&model.GameCoinLog{}).Where("user_id = ? AND type = ?", p.user.Id, model.GameCoinLogTypeGameReward).Count(&n).Error)
		assert.EqualValues(t, 1, n)
	})
}

func TestTatamibariPersistedClocksAndCorruptState(t *testing.T) {
	env := tatamibariEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		session, answer := tatamibariRound(t, p, 2)
		forgetTatamibariStart(session)
		for _, bad := range []string{
			"null",
			strings.TrimSuffix(session.State, "}") + `,"started_at_ns":1}`,
			strings.Replace(session.State, `"clues":[`, `"clues":[null,`, 1),
			strings.Replace(session.State, `""`, `null`, 1),
			strings.Replace(session.State, `""`, `"?"`, 1),
		} {
			require.NoError(t, env.db.Model(&model.GameSession{}).Where("id = ?", session.Id).Update("state", bad).Error)
			assert.Equal(t, gameMessage(i18n.MsgGamePlayFailed), p.fails(http.MethodGet, tatamibariPath+"/state", nil))
			assert.Equal(t, gameMessage(i18n.MsgGamePlayFailed), p.fails(http.MethodPost, tatamibariPath+"/finish", answer))
		}
		require.NoError(t, env.db.Model(&model.GameSession{}).Where("id = ?", session.Id).Updates(map[string]any{"state": session.State, "created_at": session.CreatedAt - skillSessionTTL - 1}).Error)
		assert.Nil(t, p.ok(http.MethodGet, tatamibariPath+"/state", nil)["session"])
		assert.Equal(t, gameMessage(i18n.MsgGameSessionExpired), p.fails(http.MethodPost, tatamibariPath+"/finish", answer))
		require.NoError(t, env.db.Model(&model.GameSession{}).Where("id = ?", session.Id).Update("created_at", time.Now().Unix()).Error)
		time.Sleep(skillSessionTTL*time.Second + time.Nanosecond)
		assert.Nil(t, p.ok(http.MethodGet, tatamibariPath+"/state", nil)["session"])
		assert.Equal(t, gameMessage(i18n.MsgGameSessionExpired), p.fails(http.MethodPost, tatamibariPath+"/finish", answer))
		assert.Zero(t, p.balance())
	})
}
