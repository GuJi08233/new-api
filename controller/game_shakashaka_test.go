package controller

import (
	"database/sql"
	"gorm.io/gorm"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"sync"
	"testing"
	"testing/synctest"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/shakashaka"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const shakashakaPath = "/api/game/shakashaka"

func shakashakaEnv(t *testing.T) *gameTestEnv {
	t.Helper()
	require.NoError(t, i18n.Init())
	return newGameTestEnv(t, gameSetting(func(setting *operation_setting.GameSetting) {
		setting.Shakashaka.Enabled = true
	}))
}

// Four independent 2x2 regions, one required diamond and three optional
// ones. Both answers satisfy the public puzzle, regardless of its seed.
func shakashakaRound(t *testing.T, p *gamePlayer) (*model.GameSession, shakashaka.Solution, shakashaka.Solution) {
	t.Helper()
	board := shakashaka.Puzzle{Level: 2, Size: 8, Walls: make([]int, 64)}
	first, other := make(shakashaka.Solution, 8), make(shakashaka.Solution, 8)
	for r := range first {
		first[r], other[r] = make([]int, 8), make([]int, 8)
		for c := range first[r] {
			board.Walls[r*8+c], first[r][c], other[r][c] = -1, -1, -1
			if r%4 < 2 && c%4 < 2 {
				board.Walls[r*8+c] = shakashaka.White
				other[r][c] = [2][2]int{{1, 2}, {4, 3}}[r%4][c%4]
				first[r][c] = 0
				if r < 2 && c < 2 {
					first[r][c] = other[r][c]
				}
			}
		}
	}
	board.Walls[2] = 1
	require.True(t, shakashaka.Verify(board, first))
	require.True(t, shakashaka.Verify(board, other))
	data, err := common.Marshal(shakashakaState{Puzzle: board, StartedAtNS: time.Now().UnixNano()})
	require.NoError(t, err)
	session, err := model.CreateGameSession(p.user.Id, gameShakashaka, 42, string(data))
	require.NoError(t, err)
	return session, first, other
}

func TestShakashakaRoutes(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, gameSetting(nil))
	p := env.player(0, gameTestIpA)
	for _, path := range []string{"", "/start", "/state", "/submit", "/finish"} {
		method := http.MethodPost
		if path == "" || path == "/state" {
			method = http.MethodGet
		}
		w := httptest.NewRecorder()
		env.router.ServeHTTP(w, httptest.NewRequest(method, shakashakaPath+path, nil))
		assert.Equal(t, http.StatusUnauthorized, w.Code, path)
		assert.Equal(t, gameMessage(i18n.MsgGamePlayDisabled), p.fails(method, shakashakaPath+path, nil))
	}
}

func TestShakashakaPublicViewAndStrictRequests(t *testing.T) {
	env := shakashakaEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		info := p.ok("GET", shakashakaPath, nil)
		require.Len(t, info, 14)
		for _, k := range strings.Fields("key kind enabled balance symbol game_day server_time day_ends_at play_turnstile rule levels progress best_score free_daily_limit") {
			assert.Contains(t, info, k)
		}
		require.Len(t, info["levels"], 3)
		reject := func(path, body, msg string) {
			t.Helper()
			req := httptest.NewRequest("POST", shakashakaPath+path, strings.NewReader(body))
			req.Header.Set("Content-Type", "application/json")
			req.Header.Set("New-Api-User", strconv.Itoa(p.user.Id))
			for _, cookie := range p.cookies {
				req.AddCookie(cookie)
			}
			w := httptest.NewRecorder()
			env.router.ServeHTTP(w, req)
			var result map[string]any
			require.NoError(t, common.Unmarshal(w.Body.Bytes(), &result))
			assert.Equal(t, "no-store", w.Header().Get("Cache-Control"))
			require.Equal(t, false, result["success"], body)
			assert.Nil(t, result["data"])
			assert.Equal(t, gameMessage(msg), result["message"], body)
		}
		for _, bad := range []string{`{"level":2,"le\u0076el":2}`, `{"level":2,"seed":3}`, `{"level":2}{}`, `{"level":2}x`, `{"level":null}`, `{"level":-0}`, `{"level":2.0}`, `{"level":2e0}`, `{"level":"2"}`, `{"level":4}`, `null`, `[]`, `{"level":2}` + strings.Repeat(" ", gameRequestMaxBytes)} {
			reject("/start", bad, i18n.MsgInvalidParams)
		}
		view := p.ok("POST", shakashakaPath+"/start", map[string]int{"level": 2})
		id := int(view["session_id"].(float64))
		session, err := model.GetUserGameSession(p.user.Id, gameShakashaka, id)
		require.NoError(t, err)
		var saved map[string]any
		require.NoError(t, common.UnmarshalJsonStr(session.State, &saved))
		assert.NotContains(t, saved, "solution")
		assert.NotContains(t, saved, "seed")
		assert.Equal(t, map[string]any{"session_id": float64(id), "level": float64(2), "size": float64(8), "walls": saved["walls"]}, view)
		private := strings.TrimSuffix(session.State, "}") + `,"seed":77,"solution":[1],"detail":"private"}`
		require.NoError(t, env.db.Model(session).Update("state", private).Error)
		assert.Equal(t, map[string]any{"session": view}, p.ok("GET", shakashakaPath+"/state", nil))
		_, a, err := shakashaka.Generate(2, uint32(session.Seed))
		require.NoError(t, err)
		body := map[string]any{"session_id": id, "marks": a}
		foreign := env.player(0, gameTestIpB)
		assert.Nil(t, foreign.ok("GET", shakashakaPath+"/state", nil)["session"])
		assert.Equal(t, gameMessage(i18n.MsgGameSessionNotFound), foreign.fails("POST", shakashakaPath+"/finish", body))
		time.Sleep(180 * time.Second)
		raw, err := common.Marshal(a)
		require.NoError(t, err)
		matrix := string(raw)
		prefix := `{"session_id":` + strconv.Itoa(id) + `,"marks":`
		for _, bad := range []string{
			prefix + matrix + `,"marks":` + matrix + `}`, prefix + matrix + `,"solution":` + matrix + `}`,
			prefix + matrix + `,"level":null}`, prefix + matrix + `,"size":6}`, prefix + matrix + `,"level":1}`,
			prefix + matrix + "}!", prefix + matrix + "} {}", prefix + "null}", prefix + "[[0]]}",
			prefix + strings.Replace(matrix, "[[", "[[0,", 1) + "}",
			prefix + strings.Replace(matrix, "-1", "1", 1) + "}",
			prefix + strings.Replace(matrix, "0", "-0", 1) + "}",
			prefix + strings.Replace(matrix, "0", "0.0", 1) + "}",
			prefix + strings.Replace(matrix, "0", "null", 1) + "}",
		} {
			reject("/submit", bad, i18n.MsgGameReplayInvalid)
		}
		receipt := p.ok("POST", shakashakaPath+"/finish", body)
		require.Len(t, receipt, 9)
		for _, k := range strings.Fields("session_id score reward limited_by progress balance best_score rule free_daily_limit") {
			assert.Contains(t, receipt, k)
		}
		assert.EqualValues(t, 1, receipt["reward"])
		assert.Equal(t, receipt, p.ok("POST", shakashakaPath+"/submit", body))
		assert.Nil(t, p.ok("GET", shakashakaPath+"/state", nil)["session"])
	})
}

func TestShakashakaTimeBoundaries(t *testing.T) {
	env := shakashakaEnv(t)
	synctest.Test(t, func(t *testing.T) {
		time.Sleep(900 * time.Millisecond)
		for i, elapsed := range []time.Duration{4 * time.Second, 180*time.Second - time.Nanosecond, 180 * time.Second} {
			p := env.player(0, "192.0.2."+strconv.Itoa(i+10))
			session, a, _ := shakashakaRound(t, p)
			body := map[string]any{"session_id": session.Id, "marks": a}
			// A reused database ID must never apply another start's clock.
			for j := range 3 {
				other := *session
				switch j {
				case 0:
					other.Id++
				case 1:
					other.UserId++
				case 2:
					other.Seed++
				}
				rememberShakashakaStart(&other, time.Now().Add(time.Hour))
				defer forgetShakashakaStart(&other)
			}
			if i == 0 {
				time.Sleep(elapsed - time.Nanosecond)
				assert.Equal(t, gameMessage(i18n.MsgGameReplayInvalid), p.fails("POST", shakashakaPath+"/submit", body))
				time.Sleep(time.Nanosecond)
			} else {
				time.Sleep(elapsed)
			}
			result := p.ok("POST", shakashakaPath+"/finish", body)
			assert.EqualValues(t, elapsed/time.Second, result["progress"].(map[string]any)["seconds_today"])
			if i < 2 {
				assert.Zero(t, result["reward"])
				assert.Equal(t, model.GameRewardLimitedByTime, result["limited_by"])
			} else {
				assert.EqualValues(t, 1, result["reward"])
			}
		}
		p := env.player(0, gameTestIpA)
		session, a, _ := shakashakaRound(t, p)
		time.Sleep(180 * time.Second)
		rememberShakashakaStart(session, time.Now())
		body := map[string]any{"session_id": session.Id, "marks": a}
		assert.Equal(t, gameMessage(i18n.MsgGameReplayInvalid), p.fails("POST", shakashakaPath+"/finish", body))
		forgetShakashakaStart(session)
		assert.EqualValues(t, 1, p.ok("POST", shakashakaPath+"/submit", body)["reward"])
	})
}

func TestGameShakashakaExpiryRollsBack(t *testing.T) {
	for _, table := range []string{"game_sessions", "game_coin_logs"} {
		t.Run(table, func(t *testing.T) {
			env := shakashakaEnv(t)
			synctest.Test(t, func(t *testing.T) {
				p := env.player(0, gameTestIpA)
				session, a, _ := shakashakaRound(t, p)
				delay := func(tx *gorm.DB) {
					if tx.Statement.Table == table {
						time.Sleep(time.Nanosecond)
					}
				}
				if table == "game_sessions" {
					require.NoError(t, env.db.Callback().Update().Before("gorm:update").Register("test:session_wait", delay))
				} else {
					require.NoError(t, env.db.Callback().Create().After("gorm:create").Register("test:log_wait", delay))
				}
				time.Sleep(skillSessionTTL * time.Second)
				require.NotNil(t, p.ok("GET", shakashakaPath+"/state", nil)["session"])
				body := map[string]any{"session_id": session.Id, "marks": a}
				for _, path := range []string{"/submit", "/finish"} {
					assert.Equal(t, gameMessage(i18n.MsgGameSessionExpired), p.fails("POST", shakashakaPath+path, body))
				}
				assert.Nil(t, p.ok("GET", shakashakaPath+"/state", nil)["session"])
				stored, err := model.GetUserGameSession(p.user.Id, gameShakashaka, session.Id)
				require.NoError(t, err)
				assert.Equal(t, session, stored)
				for _, row := range []any{&model.GameCoinLog{}, &model.GameCoinAccount{}, &model.GameRewardDay{}, &model.GameRewardIpDay{}} {
					var count int64
					require.NoError(t, env.db.Model(row).Count(&count).Error)
					assert.Zero(t, count, "%T", row)
				}
			})
		})
	}
}

func TestShakashakaSuperseded(t *testing.T) {
	env := shakashakaEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		old, a, b := shakashakaRound(t, p)
		newer := *old
		newer.Id = 0
		require.NoError(t, env.db.Create(&newer).Error)
		time.Sleep(180 * time.Second)
		oldBody := map[string]any{"session_id": old.Id, "marks": a}
		body := map[string]any{"session_id": newer.Id, "marks": b}
		assert.Equal(t, gameMessage(i18n.MsgGameSessionNotFound), p.fails("POST", shakashakaPath+"/submit", oldBody))
		result := p.ok("POST", shakashakaPath+"/finish", body)
		assert.Nil(t, p.ok("GET", shakashakaPath+"/state", nil)["session"])
		assert.Equal(t, gameMessage(i18n.MsgGameSessionNotFound), p.fails("POST", shakashakaPath+"/finish", oldBody))
		p.ok("POST", shakashakaPath+"/start", map[string]int{"level": 1})
		time.Sleep(skillSessionTTL*time.Second + time.Nanosecond)
		assert.Equal(t, result, p.ok("POST", shakashakaPath+"/submit", body))
		body["marks"] = a
		assert.Equal(t, gameMessage(i18n.MsgGameReplayInvalid), p.fails("POST", shakashakaPath+"/submit", body))
		assert.Equal(t, 1.0, p.balance())
	})
}
func shakashakaWALEnv(t *testing.T) *gameTestEnv {
	t.Helper()
	env := shakashakaEnv(t)
	// Give every request an independent WAL connection. Configure the
	// busy timeout on each connection before releasing it to the pool.
	db, err := env.db.DB()
	require.NoError(t, err)
	db.SetMaxOpenConns(8)
	db.SetMaxIdleConns(8)
	var mode string
	require.NoError(t, env.db.Raw("PRAGMA journal_mode = WAL").Scan(&mode).Error)
	require.Equal(t, "wal", mode)
	var conns []*sql.Conn
	for range 8 {
		conn, err := db.Conn(t.Context())
		require.NoError(t, err)
		_, err = conn.ExecContext(t.Context(), "PRAGMA busy_timeout = 5000")
		require.NoError(t, err)
		conns = append(conns, conn)
	}
	for _, conn := range conns {
		require.NoError(t, conn.Close())
	}
	return env
}

func TestShakashakaConcurrentSettlement(t *testing.T) {
	env := shakashakaWALEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		session, a, b := shakashakaRound(t, p)
		time.Sleep(180 * time.Second)
		// Two legal answers race. Only retries of the committed one get its receipt.
		var receipt map[string]any
		winner := -1
		for range 2 {
			var results [8]map[string]any
			var wg sync.WaitGroup
			gate := make(chan struct{})
			for i := range results {
				wg.Go(func() {
					<-gate
					answer := []shakashaka.Solution{a, b}[i%2]
					path := []string{"/submit", "/finish"}[(i/2)%2]
					results[i] = p.call("POST", shakashakaPath+path, map[string]any{"session_id": session.Id, "marks": answer})
				})
			}
			close(gate)
			wg.Wait()
			for i, res := range results {
				if res["success"] == true && winner == -1 {
					winner = i % 2
					receipt = res["data"].(map[string]any)
					assert.EqualValues(t, 1, receipt["reward"])
					assert.EqualValues(t, 1, receipt["progress"].(map[string]any)["plays_today"])
					assert.NotContains(t, receipt, "detail")
				}
			}
			require.NotEqual(t, -1, winner)
			for i, res := range results {
				require.Equal(t, i%2 == winner, res["success"], "%v", res)
				if i%2 == winner {
					assert.Equal(t, receipt, res["data"])
				} else {
					assert.Equal(t, gameMessage(i18n.MsgGameReplayInvalid), res["message"])
					assert.Nil(t, res["data"])
				}
			}
		}
		assert.Equal(t, 1.0, p.balance())
		var logs []model.GameCoinLog
		require.NoError(t, env.db.Find(&logs).Error)
		require.Len(t, logs, 1)
		assert.Equal(t, strconv.Itoa(session.Id), logs[0].RefId)
		assert.Equal(t, 1.0, coinsOf(t, logs[0].Amount))
	})
}
func TestShakashakaConcurrentStarts(t *testing.T) {
	env := shakashakaWALEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		var starts [8]map[string]any
		var wg sync.WaitGroup
		gate := make(chan struct{})
		for i := range starts {
			wg.Go(func() {
				<-gate
				starts[i] = player.call(http.MethodPost, shakashakaPath+"/start", map[string]int{"level": 2})
			})
		}
		close(gate)
		wg.Wait()
		latest, err := model.GetLatestGameSession(player.user.Id, gameShakashaka)
		require.NoError(t, err)
		require.NotNil(t, latest)
		var ids []int
		for _, result := range starts {
			require.Equal(t, true, result["success"])
			view := result["data"].(map[string]any)
			id := int(view["session_id"].(float64))
			require.NotContains(t, ids, id)
			ids = append(ids, id)
			if id == latest.Id {
				assert.Equal(t, view, player.ok(http.MethodGet, shakashakaPath+"/state", nil)["session"])
			}
		}
		require.Contains(t, ids, latest.Id)
		_, marks, err := shakashaka.Generate(2, uint32(latest.Seed))
		require.NoError(t, err)
		time.Sleep(180 * time.Second)
		for _, id := range ids {
			if id == latest.Id {
				continue
			}
			assert.Equal(t, gameMessage(i18n.MsgGameSessionNotFound), player.fails(http.MethodPost, shakashakaPath+"/submit", map[string]any{"session_id": id, "marks": marks}))
		}
		answer := map[string]any{"session_id": latest.Id, "marks": marks}
		receipt := player.ok(http.MethodPost, shakashakaPath+"/finish", answer)
		assert.EqualValues(t, 1, receipt["reward"])
		time.Sleep(skillSessionTTL*time.Second + time.Nanosecond)
		assert.Nil(t, player.ok(http.MethodGet, shakashakaPath+"/state", nil)["session"])
		assert.Equal(t, receipt, player.ok(http.MethodPost, shakashakaPath+"/submit", answer))
		assert.Equal(t, 1.0, player.balance())
	})
}
