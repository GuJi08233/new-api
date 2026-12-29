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
	"github.com/QuantumNous/new-api/pkg/nanro"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

const nanroPath = "/api/game/nanro"

func nanroTestEnv(t *testing.T) *gameTestEnv {
	t.Helper()
	require.NoError(t, i18n.Init())
	return newGameTestEnv(t, gameSetting(func(s *operation_setting.GameSetting) { s.Nanro.Enabled = true }))
}

func nanroRound(t *testing.T, p *gamePlayer, level int) (*model.GameSession, map[string]any) {
	t.Helper()
	board := p.ok(http.MethodPost, nanroPath+"/start", map[string]int{"level": level})
	session, err := model.GetPlayingGameSession(p.user.Id, gameNanro)
	require.NoError(t, err)
	require.NotNil(t, session)
	require.EqualValues(t, session.Id, board["session_id"])
	_, grid, err := nanro.Generate(level, uint32(session.Seed))
	require.NoError(t, err)
	return session, map[string]any{"session_id": session.Id, "grid": grid}
}

func TestGameNanroDisabled(t *testing.T) {
	require.NoError(t, i18n.Init())
	p := newGameTestEnv(t, gameSetting(nil)).player(0, gameTestIpA)
	for _, path := range []string{"", "/state"} {
		assert.Equal(t, gameMessage(i18n.MsgGamePlayDisabled), p.fails(http.MethodGet, nanroPath+path, nil))
	}
	for _, path := range []string{"/start", "/submit", "/finish"} {
		assert.Equal(t, gameMessage(i18n.MsgGamePlayDisabled), p.fails(http.MethodPost, nanroPath+path, nil))
	}
}

func TestGameNanroPublicPuzzleOnly(t *testing.T) {
	env := nanroTestEnv(t)
	p := env.player(0, gameTestIpA)
	info := p.ok(http.MethodGet, nanroPath, nil)
	assert.ElementsMatch(t, []string{"key", "kind", "enabled", "balance", "symbol", "play_turnstile", "game_day", "server_time", "day_ends_at", "best_score", "progress", "rule", "free_daily_limit", "levels"}, slices.Collect(maps.Keys(info)))
	assert.Equal(t, gameNanro, info["key"])
	assert.Equal(t, "skill", info["kind"])
	assert.Equal(t, []any{map[string]any{"level": 1.0, "size": 6.0}, map[string]any{"level": 2.0, "size": 8.0}, map[string]any{"level": 3.0, "size": 10.0}}, info["levels"])
	for i, size := range []int{6, 8, 10} {
		board := p.ok(http.MethodPost, nanroPath+"/start", map[string]int{"level": i + 1})
		assert.ElementsMatch(t, []string{"session_id", "level", "size", "regions", "clues"}, slices.Collect(maps.Keys(board)))
		assert.EqualValues(t, size, board["size"])
		assert.EqualValues(t, i+1, board["level"])
		session, err := model.GetPlayingGameSession(p.user.Id, gameNanro)
		require.NoError(t, err)
		require.NotNil(t, session)
		assert.NotContains(t, session.State, "solution")
		assert.NotContains(t, session.State, "seed")
		// Extra persisted metadata must never be echoed on resume.
		private := strings.TrimSuffix(session.State, "}") + `,"seed":12,"solution":[[1]],"detail":{"hidden":true}}`
		require.NoError(t, env.db.Model(session).Update("state", private).Error)
		assert.Equal(t, map[string]any{"session": board}, p.ok(http.MethodGet, nanroPath+"/state", nil))
	}
}

func TestGameNanroStrictJSON(t *testing.T) {
	env := nanroTestEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		session, answer := nanroRound(t, p, 3)
		reject := func(path, raw, message string) {
			t.Helper()
			req := httptest.NewRequest(http.MethodPost, nanroPath+path, strings.NewReader(raw))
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
			assert.Equal(t, false, response["success"], raw)
			assert.Equal(t, gameMessage(message), response["message"], raw)
			assert.Nil(t, response["data"])
		}
		for _, raw := range []string{
			"null", "{}", `{"Level":1}`, `{"level":0}`, `{"level":4}`, `{"level":null}`, `{"level":"1"}`,
			`{"level":1.0}`, `{"level":1e0}`, `{"level":-0}`, `{"level":1,"seed":0}`,
			`{"level":1,"le\u0076el":2}`, `{"level":1}{}`, `{"level":1}` + strings.Repeat(" ", gameRequestMaxBytes),
		} {
			reject("/start", raw, i18n.MsgInvalidParams)
		}
		time.Sleep(25 * time.Second)
		grid, err := common.Marshal(answer["grid"])
		require.NoError(t, err)
		prefix := fmt.Sprintf(`{"session_id":%d,"grid":`, session.Id)
		wire := prefix + string(grid) + "}"
		for _, raw := range []string{
			wire + "x", wire + "\x00", wire + strings.Repeat(" ", gameRequestMaxBytes),
			wire[:len(wire)-1] + `,"detail":{}}`, wire[:len(wire)-1] + `,"gri\u0064":[]}`,
			strings.Replace(wire, `"grid":`, `"session_id":1,"grid":`, 1),
			strings.Replace(wire, `"grid":`, `"Grid":`, 1),
			prefix + "null}", prefix + "[null]}", prefix + "[[1]]}",
			strings.Replace(wire, "],[", ",1],[", 1),
			strings.Replace(wire, "],[", "],[],[", 1),
			strings.Replace(wire, prefix, fmt.Sprintf(`{"session_id":%d.0,"grid":`, session.Id), 1),
		} {
			reject("/finish", raw, i18n.MsgGameReplayInvalid)
		}
		// Exercise both routes beyond their shared per-minute request window.
		time.Sleep(time.Minute + time.Nanosecond)
		for _, cell := range []string{"null", "false", "10", "-1", "-0", string(grid[2]) + "e0", string(grid[2]) + ".0", `"1"`, "{}"} {
			reject("/submit", prefix+"[["+cell+string(grid[3:])+"}", i18n.MsgGameReplayInvalid)
		}
		result := p.ok(http.MethodPost, nanroPath+"/submit", answer)
		assert.EqualValues(t, 3, result["score"])
		assert.ElementsMatch(t, []string{"session_id", "score", "reward", "balance", "best_score", "limited_by", "progress", "rule", "free_daily_limit"}, slices.Collect(maps.Keys(result)))
		assert.Equal(t, result, p.ok(http.MethodPost, nanroPath+"/finish", answer))
		reject("/finish", wire[:len(wire)-1]+`,"reward":1}`, i18n.MsgGameReplayInvalid)
	})
}

func TestNanroStartWaitAndClockBoundaries(t *testing.T) {
	env := nanroTestEnv(t)
	synctest.Test(t, func(t *testing.T) {
		require.NoError(t, env.db.Callback().Create().Before("gorm:create").Register("nanro:wait-for-write", func(tx *gorm.DB) {
			if tx.Statement.Table == "game_sessions" {
				time.Sleep(30 * time.Second)
			}
		}))
		// CreatedAt is in whole seconds. The saved nanosecond clock must
		// still enforce the exact threshold after the local entry is lost.
		time.Sleep(875 * time.Millisecond)
		for i, tc := range []struct {
			level, seconds, reward int
			restart                bool
		}{{1, 9, 0, false}, {2, 16, 0, true}, {3, 25, 0, false}, {2, 179, 0, true}, {2, 180, 1, false}, {3, 180, 1, true}} {
			p := env.player(0, fmt.Sprintf("192.0.2.%d", i+1))
			session, answer := nanroRound(t, p, tc.level)
			var state nanroState
			require.NoError(t, common.UnmarshalJsonStr(session.State, &state))
			assert.Equal(t, time.Now().UnixNano(), state.StartedAtNS)
			assert.Equal(t, time.Now().Unix(), session.CreatedAt)
			assert.Equal(t, session.CreatedAt, session.PlayedAt)
			if tc.restart {
				nanroStarts.Delete(nanroClockFor(session))
			}
			time.Sleep(time.Duration(tc.seconds)*time.Second - time.Nanosecond)
			if tc.seconds < 179 {
				assert.Equal(t, gameMessage(i18n.MsgGameReplayInvalid), p.fails(http.MethodPost, nanroPath+"/submit", answer))
			}
			time.Sleep(time.Nanosecond)
			receipt := p.ok(http.MethodPost, nanroPath+"/finish", answer)
			assert.EqualValues(t, tc.reward, receipt["reward"])
			assert.EqualValues(t, tc.seconds, receipt["progress"].(map[string]any)["seconds_today"])
		}

		// A fractional final second cannot round up to a paid game.
		p := env.player(0, "192.0.2.10")
		_, answer := nanroRound(t, p, 2)
		time.Sleep(180*time.Second - time.Nanosecond)
		receipt := p.ok(http.MethodPost, nanroPath+"/submit", answer)
		assert.EqualValues(t, 0, receipt["reward"])
		assert.EqualValues(t, 179, receipt["progress"].(map[string]any)["seconds_today"])
	})
}

func TestNanroFailedStartPreservesPlayingRound(t *testing.T) {
	env := nanroTestEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		old, answer := nanroRound(t, p, 2)
		// Fail the final timed write, after the previous row has been
		// deleted and the replacement has already been inserted.
		require.NoError(t, env.db.Callback().Update().After("gorm:update").Register("nanro:fail-state", func(tx *gorm.DB) {
			if tx.Statement.Table == "game_sessions" {
				tx.AddError(errors.New("cannot persist timed state"))
			}
		}))
		assert.Equal(t, gameMessage(i18n.MsgGameStartFailed), p.fails(http.MethodPost, nanroPath+"/start", map[string]int{"level": 3}))
		require.NoError(t, env.db.Callback().Update().Remove("nanro:fail-state"))
		current, err := model.GetLatestGameSession(p.user.Id, gameNanro)
		require.NoError(t, err)
		assert.Equal(t, old, current)
		time.Sleep(180 * time.Second)
		assert.EqualValues(t, 1, p.ok(http.MethodPost, nanroPath+"/submit", answer)["reward"])
	})
}

func TestNanroClockIsolation(t *testing.T) {
	env := nanroTestEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		session, answer := nanroRound(t, p, 2)
		foreign, next, reused := *session, *session, *session
		foreign.UserId++
		next.Id++
		reused.Seed ^= 1
		for _, other := range []*model.GameSession{&foreign, &next, &reused} {
			key := nanroClockFor(other)
			nanroStarts.Set(key, time.Now().Add(time.Hour))
			defer nanroStarts.Delete(key)
		}

		// Simulate a wall clock 180s ahead of this process's elapsed time.
		var state nanroState
		require.NoError(t, common.UnmarshalJsonStr(session.State, &state))
		state.StartedAtNS -= int64(180 * time.Second)
		raw, err := common.Marshal(state)
		require.NoError(t, err)
		require.NoError(t, env.db.Model(session).Updates(map[string]any{
			"state": string(raw), "created_at": session.CreatedAt - 180,
		}).Error)
		assert.NotNil(t, p.ok(http.MethodGet, nanroPath+"/state", nil)["session"])
		time.Sleep(16*time.Second - time.Nanosecond)
		assert.Equal(t, gameMessage(i18n.MsgGameReplayInvalid), p.fails(http.MethodPost, nanroPath+"/submit", answer))
		time.Sleep(time.Nanosecond)
		receipt := p.ok(http.MethodPost, nanroPath+"/submit", answer)
		assert.Zero(t, receipt["reward"])
		assert.EqualValues(t, 16, receipt["progress"].(map[string]any)["seconds_today"])
	})
}

func TestNanroSupersededRoundCannotResume(t *testing.T) {
	env := nanroTestEnv(t)
	gameTestWAL(t, env)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		old, answer := nanroRound(t, p, 2)
		// Model two concurrent starts that both left a playing row.
		newest := *old
		newest.Id = 0
		require.NoError(t, env.db.Create(&newest).Error)
		time.Sleep(180 * time.Second)
		board := p.ok(http.MethodGet, nanroPath+"/state", nil)["session"].(map[string]any)
		assert.EqualValues(t, newest.Id, board["session_id"])
		assert.Equal(t, gameMessage(i18n.MsgGameSessionNotFound), p.fails(http.MethodPost, nanroPath+"/submit", answer))
		latest := maps.Clone(answer)
		latest["session_id"] = newest.Id
		assert.EqualValues(t, 1, p.ok(http.MethodPost, nanroPath+"/submit", latest)["reward"])
		assert.Nil(t, p.ok(http.MethodGet, nanroPath+"/state", nil)["session"])
		assert.Equal(t, gameMessage(i18n.MsgGameSessionNotFound), p.fails(http.MethodPost, nanroPath+"/finish", answer))
		assert.Equal(t, 1.0, p.balance())
	})
}

func TestNanroExpiryDuringSettlement(t *testing.T) {
	env := nanroTestEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		other := env.player(0, gameTestIpB)
		before, answer := nanroRound(t, p, 2)
		_, atLimit := nanroRound(t, other, 2)
		assert.Equal(t, gameMessage(i18n.MsgGameSessionNotFound), other.fails(http.MethodPost, nanroPath+"/finish", answer))
		time.Sleep(2 * time.Hour)
		assert.NotNil(t, p.ok(http.MethodGet, nanroPath+"/state", nil)["session"])
		exact := other.ok(http.MethodPost, nanroPath+"/submit", atLimit)
		assert.EqualValues(t, 320, exact["progress"].(map[string]any)["seconds_today"])
		require.NoError(t, env.db.Callback().Create().Before("gorm:create").Register("nanro:wait-for-log", func(tx *gorm.DB) {
			if _, ok := tx.Statement.Dest.(*model.GameCoinLog); ok {
				time.Sleep(time.Nanosecond)
			}
		}))
		assert.Equal(t, gameMessage(i18n.MsgGameSessionExpired), p.fails(http.MethodPost, nanroPath+"/submit", answer))
		assert.Nil(t, p.ok(http.MethodGet, nanroPath+"/state", nil)["session"])
		after, err := model.GetLatestGameSession(p.user.Id, gameNanro)
		require.NoError(t, err)
		assert.Equal(t, before, after)
		assert.Zero(t, p.balance())
		var n int64
		require.NoError(t, env.db.Model(&model.GameRewardDay{}).Where("user_id = ?", p.user.Id).Count(&n).Error)
		assert.Zero(t, n)
	})
}

func TestNanroConcurrentWALStarts(t *testing.T) {
	env := nanroTestEnv(t)
	gameTestWAL(t, env)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		var responses [8]map[string]any
		var wg sync.WaitGroup
		start := make(chan struct{})
		for i := range responses {
			wg.Go(func() {
				<-start
				responses[i] = p.call(http.MethodPost, nanroPath+"/start", map[string]int{"level": 2})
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
		assert.Equal(t, boards[latest], p.ok(http.MethodGet, nanroPath+"/state", nil)["session"])
		var active []model.GameSession
		require.NoError(t, env.db.Where("user_id = ? AND game = ? AND status = ?", p.user.Id, gameNanro, model.GameSessionStatusPlaying).Find(&active).Error)
		require.Len(t, active, 1)
		assert.Equal(t, latest, active[0].Id)
	})
}

func TestNanroConcurrentWALSettlement(t *testing.T) {
	env := nanroTestEnv(t)
	gameTestWAL(t, env)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		// Two legal placements of the same bridge must race for one receipt.
		board := nanro.Puzzle{Level: 2, Size: 8}
		var first, other [][]int
		for r := 0; r < 8; r++ {
			regions, row := make([]int, 8), make([]int, 8)
			for c := range row {
				regions[c] = r/2*4 + c/2
				k := 2 + (r/2+c/2)%2
				if r%2 == 0 || k == 3 && c%2 == 0 {
					row[c] = k
				}
			}
			board.Regions = append(board.Regions, regions)
			board.Clues = append(board.Clues, make([]int, 8))
			first = append(first, row)
			other = append(other, slices.Clone(row))
		}
		board.Clues[0][1] = 2
		other[1][2], other[1][3] = 0, 3
		require.True(t, nanro.Verify(board, first))
		require.NotEqual(t, first, other)
		require.True(t, nanro.Verify(board, other))
		raw, err := common.Marshal(nanroState{Puzzle: board, StartedAtNS: time.Now().UnixNano()})
		require.NoError(t, err)
		session, err := model.CreateGameSession(p.user.Id, gameNanro, 0, string(raw))
		require.NoError(t, err)
		time.Sleep(180 * time.Second)
		var responses [8]map[string]any
		var wg sync.WaitGroup
		start := make(chan struct{})
		for i := range responses {
			wg.Go(func() {
				<-start
				path := []string{"/submit", "/finish"}[i/2%2]
				responses[i] = p.call(http.MethodPost, nanroPath+path, map[string]any{"session_id": session.Id, "grid": [][][]int{first, other}[i%2]})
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
		next := p.ok(http.MethodPost, nanroPath+"/start", map[string]int{"level": 1})
		first[0][1] = 0
		assert.Equal(t, gameMessage(i18n.MsgGameReplayInvalid), p.fails(http.MethodPost, nanroPath+"/finish", map[string]any{"session_id": session.Id, "grid": first}))
		assert.Equal(t, receipt, p.ok(http.MethodPost, nanroPath+"/finish", map[string]any{"session_id": session.Id, "grid": other}))
		assert.Equal(t, next, p.ok(http.MethodGet, nanroPath+"/state", nil)["session"])
		assert.Equal(t, 1.0, p.balance())
		var n int64
		require.NoError(t, env.db.Model(&model.GameCoinLog{}).Where("user_id = ? AND type = ?", p.user.Id, model.GameCoinLogTypeGameReward).Count(&n).Error)
		assert.EqualValues(t, 1, n)
	})
}
