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
	"github.com/QuantumNous/new-api/pkg/fillomino"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

const fillominoPath = "/api/game/fillomino"
const fillominoFinish = fillominoPath + "/finish"
const fillominoSubmit = fillominoPath + "/submit"

func fillominoEnv(t *testing.T) *gameTestEnv {
	t.Helper()
	require.NoError(t, i18n.Init())
	return newGameTestEnv(t, gameSetting(func(s *operation_setting.GameSetting) { s.Fillomino.Enabled = true }))
}

func startFillominoTest(t *testing.T, p *gamePlayer, level int) (*model.GameSession, map[string]any) {
	t.Helper()
	rec := p.send(http.MethodPost, fillominoPath+"/start", map[string]int{"level": level})
	session, err := model.GetLatestGameSession(p.user.Id, gameFillomino)
	require.NoError(t, err)
	require.NotNil(t, session, rec.Body.String())
	puzzle, grid, err := fillomino.Generate(level, uint32(session.Seed))
	require.NoError(t, err)
	public := map[string]any{"session_id": session.Id, "level": level, "size": puzzle.Size, "max_digit": puzzle.MaxDigit, "clues": puzzle.Clues}
	resume := p.send(http.MethodGet, fillominoPath+"/state", nil)
	for response, want := range map[*httptest.ResponseRecorder]any{rec: public, resume: map[string]any{"session": public}} {
		require.Equal(t, http.StatusOK, response.Code)
		expected, err := common.Marshal(map[string]any{"success": true, "message": "", "data": want})
		require.NoError(t, err)
		require.JSONEq(t, string(expected), response.Body.String())
		assert.Equal(t, "no-store", response.Header().Get("Cache-Control"))
	}
	return session, map[string]any{"session_id": session.Id, "grid": grid}
}

func TestGameFillominoRoutes(t *testing.T) {
	require.NoError(t, i18n.Init())
	disabled := newGameTestEnv(t, gameSetting(nil)).player(0, gameTestIpA)
	for path, method := range map[string]string{"": "GET", "/state": "GET", "/start": "POST", "/finish": "POST", "/submit": "POST"} {
		assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGamePlayDisabled), disabled.fails(method, fillominoPath+path, nil))
	}
	env := fillominoEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		info := p.ok("GET", fillominoPath, nil)
		assert.Equal(t, "skill", info["kind"])
		require.Len(t, info["levels"], 3)
		for i, size := range []int{5, 7, 9} {
			spec := info["levels"].([]any)[i].(map[string]any)
			assert.EqualValues(t, i+1, spec["level"])
			assert.EqualValues(t, size, spec["size"])
			assert.EqualValues(t, size, spec["max_digit"])
		}
		assert.EqualValues(t, 180, info["rule"].(map[string]any)["min_seconds_per_coin"])
		assert.Nil(t, p.ok("GET", fillominoPath+"/state", nil)["session"])
		s, body := startFillominoTest(t, p, 2)
		foreign := env.player(0, gameTestIpB)
		time.Sleep(180 * time.Second)
		assert.Nil(t, foreign.ok("GET", fillominoPath+"/state", nil)["session"])
		assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameSessionNotFound), foreign.fails("POST", fillominoFinish, body))
		var private map[string]json.RawMessage
		require.NoError(t, common.UnmarshalJsonStr(s.State, &private))
		assert.NotContains(t, private, "seed")
		assert.NotContains(t, private, "solution")
		// Future private state fields must never appear on resume.
		var err error
		private["seed"], err = common.Marshal(s.Seed)
		require.NoError(t, err)
		private["solution"], err = common.Marshal(body["grid"])
		require.NoError(t, err)
		private["detail"] = json.RawMessage(`"internal"`)
		raw, err := common.Marshal(private)
		require.NoError(t, err)
		require.NoError(t, env.db.Model(s).Update("state", string(raw)).Error)
		state := p.ok("GET", fillominoPath+"/state", nil)
		require.Len(t, state, 1)
		assert.ElementsMatch(t, []string{"session_id", "level", "size", "max_digit", "clues"}, slices.Collect(maps.Keys(state["session"].(map[string]any))))
		var receipt map[string]any
		for _, path := range []string{fillominoSubmit, fillominoFinish, fillominoSubmit} {
			rec := p.send("POST", path, body)
			require.Equal(t, http.StatusOK, rec.Code)
			assert.Equal(t, "no-store", rec.Header().Get("Cache-Control"))
			var result map[string]any
			require.NoError(t, common.Unmarshal(rec.Body.Bytes(), &result))
			require.Equal(t, true, result["success"], result)
			require.ElementsMatch(t, []string{"success", "message", "data"}, slices.Collect(maps.Keys(result)))
			data := result["data"].(map[string]any)
			require.ElementsMatch(t, []string{"session_id", "score", "reward", "limited_by", "balance", "best_score", "progress", "rule", "free_daily_limit"}, slices.Collect(maps.Keys(data)))
			assert.ElementsMatch(t, []string{"daily_rewards", "min_seconds_per_coin", "tiers"}, slices.Collect(maps.Keys(data["rule"].(map[string]any))))
			assert.ElementsMatch(t, []string{"plays_today", "rewards_today", "ip_rewards_today", "earned_today", "free_earned_today", "ip_free_earned_today", "seconds_today", "pending_reward"}, slices.Collect(maps.Keys(data["progress"].(map[string]any))))
			assert.Equal(t, []any{map[string]any{"score": float64(2), "coins": float64(1)}}, data["rule"].(map[string]any)["tiers"])
			for _, name := range []string{"seed", "solution", "detail", "grid", "started_at_ns"} {
				assert.NotContains(t, rec.Body.String(), strconv.Quote(name))
			}
			require.EqualValues(t, s.Id, data["session_id"])
			assert.EqualValues(t, 1, data["reward"])
			if receipt != nil {
				assert.Equal(t, receipt, data)
			}
			receipt = data
			time.Sleep((skillSessionTTL + 1) * time.Second)
		}
		assert.Nil(t, p.ok("GET", fillominoPath+"/state", nil)["session"])
		assert.Equal(t, 1.0, p.balance())
	})
}

func rejectFillominoJSON(t *testing.T, p *gamePlayer, path, raw, message string) {
	t.Helper()
	req := httptest.NewRequest("POST", fillominoPath+path, strings.NewReader(raw))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("New-Api-User", strconv.Itoa(p.user.Id))
	req.Header.Set("X-Forwarded-For", p.ip)
	for _, cookie := range p.cookies {
		req.AddCookie(cookie)
	}
	rec := httptest.NewRecorder()
	p.env.router.ServeHTTP(rec, req)
	require.Equal(t, http.StatusOK, rec.Code)
	var got map[string]any
	require.NoError(t, common.Unmarshal(rec.Body.Bytes(), &got))
	require.Equal(t, map[string]any{"success": false, "message": i18n.Translate(i18n.DefaultLang, message)}, got, "%.180s", raw)
}

func TestFillominoStrictJSON(t *testing.T) {
	env := fillominoEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		for _, raw := range []string{
			"", "null", "[]", "{}", `{"level":null}`, `{"Level":2}`,
			`{"level":2,"level":2}`, `{"level":1,"lev\u0065l":2}`, `{"level":2}x`, `{"level":2}{}`,
			`{"level":2,"seed":1}`, `{"level":2.0}`, `{"level":2e0}`, `{"level":"2"}`,
			`{"level":-0}`, `{"level":4}`, `{"level":2}` + strings.Repeat(" ", gameRequestMaxBytes),
		} {
			rejectFillominoJSON(t, p, "/start", raw, i18n.MsgInvalidParams)
		}
		s, body := startFillominoTest(t, p, 2)
		time.Sleep(180 * time.Second)
		grid := body["grid"].([][]int)
		b, err := common.Marshal(grid)
		require.NoError(t, err)
		prefix := fmt.Sprintf(`{"session_id":%d,"grid":`, s.Id)
		wire := prefix + string(b) + "}"
		for _, bad := range []string{
			"null", "{}", wire + "{}", wire + "x", wire + "\x00",
			wire + strings.Repeat(" ", gameRequestMaxBytes), prefix + "null}", prefix + "[]}", wire[:len(wire)-1],
		} {
			rejectFillominoJSON(t, p, "/finish", bad, i18n.MsgGameReplayInvalid)
		}
		for _, extra := range []string{
			`"level":null`, `"level":1`, `"level":2.0`, `"elapsed":999`,
			`"grid":` + string(b), `"gri\u0064":` + string(b), `"Grid":` + string(b),
			`"session_id":1`, `"level":2,"level":2`, `"solution":[]`,
		} {
			rejectFillominoJSON(t, p, "/submit", wire[:len(wire)-1]+","+extra+"}", i18n.MsgGameReplayInvalid)
		}
		time.Sleep(time.Minute + time.Second)
		for _, id := range []string{"null", "-0", "0", "-1", "1.0", "1e0", "18446744073709551616"} {
			rejectFillominoJSON(t, p, "/finish", `{"session_id":`+id+`,"grid":`+string(b)+"}", i18n.MsgGameReplayInvalid)
		}
		digit := strconv.Itoa(grid[0][0])
		for _, cell := range []string{"null", "-0", "0", "-1", "8", digit + ".0", digit + "e0", "1.5", strconv.Quote(digit), "false", "{}", "[]"} {
			rejectFillominoJSON(t, p, "/submit", prefix+"[["+cell+string(b[3:])+"}", i18n.MsgGameReplayInvalid)
		}
		time.Sleep(time.Minute + time.Second)
		for _, bad := range []any{
			grid[0], grid[:6], append(grid, grid[0]),
			append([][]int{nil}, grid[1:]...), append([][]int{grid[0][:6]}, grid[1:]...),
			append([][]int{append(grid[0], 1)}, grid[1:]...),
		} {
			assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameReplayInvalid), p.fails("POST", fillominoFinish, map[string]any{"session_id": s.Id, "grid": bad}))
		}
		// A legal solution with the wrong level's dimensions is invalid here too.
		_, wrongSize, err := fillomino.Generate(1, 0)
		require.NoError(t, err)
		assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameReplayInvalid), p.fails("POST", fillominoFinish, map[string]any{"session_id": s.Id, "grid": wrongSize}))
		assert.Zero(t, p.balance())
		body["level"] = 2
		assert.EqualValues(t, 1, p.ok("POST", fillominoFinish, body)["reward"])
		rejectFillominoJSON(t, p, "/finish", wire+"x", i18n.MsgGameReplayInvalid)
	})
}

func TestFillominoNanosecondClock(t *testing.T) {
	env := fillominoEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		time.Sleep(925 * time.Millisecond)
		for i, size := range []int{5, 7, 9} {
			s, body := startFillominoTest(t, p, i+1)
			// Also exercise the nanosecond fallback after an eviction.
			if i == 1 {
				fillominoStarts.Delete(fillominoKey(s))
			}
			time.Sleep(time.Duration(size*size)*250*time.Millisecond - time.Nanosecond)
			assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameReplayInvalid), p.fails("POST", fillominoSubmit, body))
			time.Sleep(time.Nanosecond)
			result := p.ok("POST", fillominoFinish, body)
			assert.EqualValues(t, i+1, result["score"])
			assert.Zero(t, result["reward"])
		}
		// Pending rewards consume an IP claim too. Keep the two limits independent.
		for i, seconds := range []int{179, 180} {
			player := env.player(0, []string{gameTestIpB, "192.0.2.10"}[i])
			_, body := startFillominoTest(t, player, 2)
			delay := 180 * time.Second
			if seconds == 179 {
				delay -= time.Nanosecond
			}
			time.Sleep(delay)
			result := player.ok("POST", fillominoSubmit, body)
			assert.EqualValues(t, seconds, result["progress"].(map[string]any)["seconds_today"])
			assert.EqualValues(t, seconds-179, result["reward"])
			assert.EqualValues(t, seconds-179, player.balance())
			if seconds == 179 {
				assert.Equal(t, model.GameRewardLimitedByTime, result["limited_by"])
			}
		}
	})
}

func TestFillominoClockIsolation(t *testing.T) {
	env := fillominoEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		time.Sleep(123456789 * time.Nanosecond)
		s, body := startFillominoTest(t, p, 2)
		var state fillominoState
		require.True(t, state.load(s))
		started := time.Now()
		assert.Equal(t, started.UnixNano(), state.StartedAtNS)
		// Simulate an older database clock. Only the same account, round
		// and seed may recover the local start time.
		state.StartedAtNS -= int64(time.Hour)
		s.CreatedAt -= 3600
		assert.Equal(t, started, state.startTime(s))
		for i := range 3 {
			other := *s
			switch i {
			case 0:
				other.UserId++
			case 1:
				other.Id++
			case 2:
				other.Seed++
			}
			assert.Equal(t, state.StartedAtNS, state.startTime(&other).UnixNano())
		}
		raw, err := common.Marshal(state)
		require.NoError(t, err)
		require.NoError(t, env.db.Model(s).Updates(map[string]any{"state": string(raw), "created_at": s.CreatedAt}).Error)
		time.Sleep(179 * time.Second)
		assert.Zero(t, p.ok("POST", fillominoFinish, body)["reward"])
	})
}

func TestFillominoTransactionExpiry(t *testing.T) {
	env := fillominoEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		s, body := startFillominoTest(t, p, 3)
		time.Sleep(skillSessionTTL*time.Second - time.Nanosecond)
		// Delay the last write inside the actual settlement transaction.
		// The preflight was in time, but a lock wait crossed the deadline.
		waited := false
		require.NoError(t, env.db.Callback().Create().Before("gorm:create").Register("test:fillomino_wait", func(tx *gorm.DB) {
			if _, ok := tx.Statement.Dest.(*model.GameCoinLog); ok {
				waited = true
				time.Sleep(2 * time.Nanosecond)
			}
		}))
		expired := i18n.Translate(i18n.DefaultLang, i18n.MsgGameSessionExpired)
		assert.Equal(t, expired, p.fails("POST", fillominoFinish, body))
		require.True(t, waited)
		assert.Nil(t, p.ok("GET", fillominoPath+"/state", nil)["session"])
		assert.Equal(t, expired, p.fails("POST", fillominoSubmit, body))
		assert.Zero(t, p.balance())
		current, err := model.GetLatestGameSession(p.user.Id, gameFillomino)
		require.NoError(t, err)
		require.Equal(t, s, current)
		assert.Zero(t, p.ok("GET", fillominoPath, nil)["progress"].(map[string]any)["plays_today"])
		var count int64
		require.NoError(t, env.db.Model(&model.GameCoinLog{}).Where("user_id = ?", p.user.Id).Count(&count).Error)
		assert.Zero(t, count)
	})
}

func TestFillominoOlderPlayingSessionNeverResumes(t *testing.T) {
	env := fillominoEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		old, body := startFillominoTest(t, p, 2)
		// Simulate the surviving rows of two racing starts.
		newer := *old
		newer.Id = 0
		require.NoError(t, env.db.Create(&newer).Error)
		require.Greater(t, newer.Id, old.Id)
		time.Sleep(179 * time.Second)
		assert.EqualValues(t, newer.Id, p.ok("GET", fillominoPath+"/state", nil)["session"].(map[string]any)["session_id"])
		missing := i18n.Translate(i18n.DefaultLang, i18n.MsgGameSessionNotFound)
		assert.Equal(t, missing, p.fails("POST", fillominoSubmit, body))
		newerBody := map[string]any{"session_id": newer.Id, "grid": body["grid"]}
		assert.Zero(t, p.ok("POST", fillominoFinish, newerBody)["reward"])
		time.Sleep(time.Second)
		assert.Nil(t, p.ok("GET", fillominoPath+"/state", nil)["session"])
		assert.Equal(t, missing, p.fails("POST", fillominoFinish, body))
		assert.Zero(t, p.balance())
	})
}

func TestFillominoConcurrentWALSettlement(t *testing.T) {
	env := fillominoEnv(t)
	// Reuse the eight-connection SQLite fixture, including a per-connection busy timeout.
	dominosaWAL(t, env)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		_, body := startFillominoTest(t, p, 3)
		time.Sleep(180 * time.Second)
		var responses [8]map[string]any
		var wg sync.WaitGroup
		gate := make(chan struct{})
		for i := range responses {
			wg.Go(func() {
				<-gate
				responses[i] = p.call("POST", []string{fillominoSubmit, fillominoFinish}[i%2], body)
			})
		}
		close(gate)
		wg.Wait()
		require.Equal(t, true, responses[0]["success"], responses[0])
		for _, r := range responses {
			require.Equal(t, responses[0], r)
		}
		data := responses[0]["data"].(map[string]any)
		assert.EqualValues(t, 1, data["reward"])
		assert.NotContains(t, data, "detail")
		progress := data["progress"].(map[string]any)
		assert.EqualValues(t, 1, progress["plays_today"])
		assert.EqualValues(t, 1, progress["rewards_today"])
		assert.EqualValues(t, 180, progress["seconds_today"])
		_, next := startFillominoTest(t, p, 2)
		time.Sleep(180 * time.Second)
		assert.Zero(t, p.ok("POST", fillominoFinish, next)["reward"])
		replay := p.ok("POST", fillominoSubmit, body)
		assert.EqualValues(t, 1, replay["reward"])
		assert.EqualValues(t, 2, replay["progress"].(map[string]any)["plays_today"])
		assert.Equal(t, 1.0, p.balance())
		var logs int64
		require.NoError(t, env.db.Model(&model.GameCoinLog{}).Where("user_id = ? AND type = ?", p.user.Id, model.GameCoinLogTypeGameReward).Count(&logs).Error)
		assert.EqualValues(t, 1, logs)
	})
}

func TestFillominoAcceptsAnotherSolutionAndBindsReceipt(t *testing.T) {
	env := fillominoEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		puzzle, grid, err := fillomino.Generate(1, 0)
		require.NoError(t, err)
		raw, err := common.Marshal(fillominoState{Puzzle: puzzle, StartedAtNS: time.Now().UnixNano()})
		require.NoError(t, err)
		s, err := model.CreateGameSession(p.user.Id, gameFillomino, 0, string(raw))
		require.NoError(t, err)
		grid[3][2], grid[4][0] = grid[4][0], grid[3][2]
		body := map[string]any{"session_id": s.Id, "grid": grid}
		time.Sleep(10 * time.Second)
		got := p.ok("POST", fillominoSubmit, body)
		assert.Equal(t, got, p.ok("POST", fillominoFinish, body))
		grid[3][2], grid[4][0] = grid[4][0], grid[3][2]
		assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameReplayInvalid), p.fails("POST", fillominoFinish, body))
	})
}

func TestFillominoConcurrentStarts(t *testing.T) {
	env := fillominoEnv(t)
	dominosaWAL(t, env)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		var replies [8]map[string]any
		var wg sync.WaitGroup
		gate := make(chan struct{})
		for i := range replies {
			wg.Go(func() {
				<-gate
				replies[i] = p.call("POST", fillominoPath+"/start", map[string]int{"level": 2})
			})
		}
		close(gate)
		wg.Wait()
		rounds := map[int]map[string]any{}
		latest := 0
		for _, r := range replies {
			require.Equal(t, true, r["success"], r)
			data := r["data"].(map[string]any)
			id := int(data["session_id"].(float64))
			rounds[id] = data
			latest = max(latest, id)
		}
		require.Len(t, rounds, 8)
		assert.Equal(t, rounds[latest], p.ok("GET", fillominoPath+"/state", nil)["session"])
		s, err := model.GetResumableSkillSession(p.user.Id, gameFillomino)
		require.NoError(t, err)
		require.NotNil(t, s)
		require.Equal(t, latest, s.Id)
		_, grid, err := fillomino.Generate(2, uint32(s.Seed))
		require.NoError(t, err)
		time.Sleep(skillSessionTTL * time.Second)
		// The deadline itself is inclusive. Older IDs remain dead even
		// when submitted after the latest round has been settled.
		receipt := p.ok("POST", fillominoFinish, map[string]any{"session_id": latest, "grid": grid})
		assert.EqualValues(t, 1, receipt["reward"])
		assert.EqualValues(t, 49*15, receipt["progress"].(map[string]any)["seconds_today"])
		for id := range rounds {
			if id == latest {
				continue
			}
			msg := p.fails("POST", fillominoSubmit, map[string]any{"session_id": id, "grid": grid})
			assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameSessionNotFound), msg)
		}
		assert.Nil(t, p.ok("GET", fillominoPath+"/state", nil)["session"])
		assert.Equal(t, 1.0, p.balance())
	})
}
