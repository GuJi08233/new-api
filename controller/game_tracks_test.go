package controller

import (
	"errors"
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
	"github.com/QuantumNous/new-api/pkg/tracks"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

const tracksPath = "/api/game/tracks"

func tracksEnv(t *testing.T) *gameTestEnv {
	t.Helper()
	require.NoError(t, i18n.Init())
	return newGameTestEnv(t, gameSetting(func(setting *operation_setting.GameSetting) {
		setting.Tracks.Enabled = true
	}))
}

func tracksAnswer(id int, e tracks.Answer) map[string]any {
	return map[string]any{"session_id": id, "hLinks": e.HLinks, "vLinks": e.VLinks}
}

func customTracksRound(t *testing.T, player *gamePlayer) (*model.GameSession, tracks.Answer, tracks.Answer) {
	t.Helper()
	// Traverse the same 3x3 square by rows or by columns, then follow
	// a common tail through two fixed bends to the opposite station.
	p := tracks.Puzzle{
		Level: 2, Size: 8,
		Start:    tracks.Station{Row: 0, Col: 0, Side: "W"},
		End:      tracks.Station{Row: 7, Col: 7, Side: "E"},
		RowClues: []int{3, 3, 5, 1, 2, 1, 1, 5}, ColClues: []int{3, 3, 3, 5, 4, 1, 1, 1},
		Givens: []tracks.Given{{Row: 2, Col: 4, Mask: 12}, {Row: 4, Col: 4, Mask: 9}},
	}
	var routes [2]tracks.Answer
	for k, path := range [][]int{{0, 1, 2, 10, 9, 8, 16, 17, 18}, {0, 8, 16, 17, 9, 1, 2, 10, 18}} {
		path = append(path, 19, 20, 28, 36, 35, 43, 51, 59, 60, 61, 62, 63)
		e := tracks.Answer{HLinks: make([][]int, 8), VLinks: make([][]int, 7)}
		for r := range e.HLinks {
			e.HLinks[r] = make([]int, 7)
		}
		for r := range e.VLinks {
			e.VLinks[r] = make([]int, 8)
		}
		for j, i := range path[1:] {
			u := min(i, path[j])
			if i/8 == path[j]/8 {
				e.HLinks[u/8][u%8] = 1
			} else {
				e.VLinks[u/8][u%8] = 1
			}
		}
		require.True(t, tracks.Verify(p, e))
		routes[k] = e
	}
	state, err := common.Marshal(tracksState{Puzzle: p, StartedAtNS: time.Now().UnixNano()})
	require.NoError(t, err)
	session, err := model.CreateGameSession(player.user.Id, gameTracks, 42, string(state))
	require.NoError(t, err)
	return session, routes[0], routes[1]
}

func TestTracksDisabled(t *testing.T) {
	require.NoError(t, i18n.Init())
	player := newGameTestEnv(t, gameSetting(nil)).player(0, gameTestIpA)
	disabled := gameMessage(i18n.MsgGamePlayDisabled)
	assert.Equal(t, disabled, player.fails(http.MethodGet, tracksPath, nil))
	assert.Equal(t, disabled, player.fails(http.MethodGet, tracksPath+"/state", nil))
	assert.Equal(t, disabled, player.fails(http.MethodPost, tracksPath+"/start", map[string]int{"level": 1}))
	assert.Equal(t, disabled, player.fails(http.MethodPost, tracksPath+"/finish", nil))
	assert.Equal(t, disabled, player.fails(http.MethodPost, tracksPath+"/submit", nil))
}

func TestTracksInfoHidesStorageErrors(t *testing.T) {
	env := tracksEnv(t)
	player := env.player(0, gameTestIpA)
	var failedTable string
	fail := func(tx *gorm.DB) {
		if tx.Statement.Table == failedTable {
			tx.AddError(errors.New("private database detail: seed, solution"))
		}
	}
	require.NoError(t, env.db.Callback().Row().Before("gorm:row").Register("test:tracks_progress", fail))
	require.NoError(t, env.db.Callback().Query().Before("gorm:query").Register("test:tracks_account", fail))
	for _, failedTable = range []string{"game_reward_days", "game_coin_accounts"} {
		response := player.call(http.MethodGet, tracksPath, nil)
		assert.Equal(t, map[string]any{
			"success": false,
			"message": gameMessage(i18n.MsgGamePlayFailed),
		}, response, failedTable)
	}
}

func TestTracksPublicViewAndStrictFinishEnvelope(t *testing.T) {
	env := tracksEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		reject := func(path, raw, message string) {
			t.Helper()
			req := httptest.NewRequest(http.MethodPost, tracksPath+path, strings.NewReader(raw))
			req.Header.Set("Content-Type", "application/json")
			req.Header.Set("New-Api-User", strconv.Itoa(player.user.Id))
			req.Header.Set("X-Forwarded-For", player.ip)
			for _, cookie := range player.cookies {
				req.AddCookie(cookie)
			}
			response := httptest.NewRecorder()
			env.router.ServeHTTP(response, req)
			var envelope map[string]any
			require.NoError(t, common.Unmarshal(response.Body.Bytes(), &envelope))
			require.Equal(t, false, envelope["success"])
			require.Nil(t, envelope["data"])
			require.Equal(t, "no-store", response.Header().Get("Cache-Control"))
			require.Equal(t, gameMessage(message), envelope["message"])
		}
		for _, raw := range []string{
			`{"level":2,"le\u0076el":2}`, `{"Level":2}`, `{"level":2,"seed":11}`,
			`{"level":2} {}`, `{"level":null}`, `{"level":-0}`, `{"level":2.0}`, `{"level":4}`, `{"level":-1}`, `{"level":2e0}`, `[]`,
		} {
			reject("/start", raw, i18n.MsgInvalidParams)
		}
		info := player.ok(http.MethodGet, tracksPath, nil)
		assert.Len(t, info["levels"], 3)
		expectedInfo := []string{"key", "kind", "enabled", "balance", "symbol", "game_day", "server_time", "day_ends_at", "play_turnstile", "rule", "levels", "progress", "best_score", "free_daily_limit"}
		require.Len(t, info, len(expectedInfo))
		for _, k := range expectedInfo {
			assert.Contains(t, info, k)
		}
		assert.EqualValues(t, 180, info["rule"].(map[string]any)["min_seconds_per_coin"])
		view := player.ok(http.MethodPost, tracksPath+"/start", map[string]int{"level": 2})
		id := int(view["session_id"].(float64))
		session, err := model.GetUserGameSession(player.user.Id, gameTracks, id)
		require.NoError(t, err)
		_, solution, err := tracks.Generate(2, uint32(session.Seed))
		require.NoError(t, err)
		var state map[string]any
		require.NoError(t, common.UnmarshalJsonStr(session.State, &state))
		assert.NotContains(t, state, "solution")
		assert.NotContains(t, state, "seed")
		expected := map[string]any{
			"session_id": float64(id), "level": float64(2), "size": float64(8), "start": state["start"], "end": state["end"], "rowClues": state["rowClues"], "colClues": state["colClues"], "givens": state["givens"],
		}
		require.Equal(t, expected, view)
		private := strings.TrimSuffix(session.State, "}") + `,"solution":[],"detail":{"seed":42},"seed":42,"GIVENS":[]}`
		require.NoError(t, env.db.Model(session).Update("state", private).Error)
		assert.Equal(t, map[string]any{"session": view}, player.ok(http.MethodGet, tracksPath+"/state", nil))
		time.Sleep(180 * time.Second)
		h, err := common.Marshal(solution.HLinks)
		require.NoError(t, err)
		v, err := common.Marshal(solution.VLinks)
		require.NoError(t, err)
		prefix := `{"session_id":` + strconv.Itoa(id) + `,"hLinks":`
		body := prefix + string(h) + `,"vLinks":` + string(v)
		for _, extra := range []string{
			`"level":1`, `"size":10`, `"level":null`, `"size":8,"size":8`, `"seed":42`, `"elapsed":300`,
			`"session_id":` + strconv.Itoa(id), `"h\u004cinks":` + string(h), `"vLinks":` + string(v), `"HLinks":[]`,
		} {
			reject("/submit", body+","+extra+"}", i18n.MsgGameReplayInvalid)
		}
		for _, suffix := range []string{" garbage", "{}", " null", strings.Repeat(" ", gameRequestMaxBytes)} {
			reject("/finish", body+"}"+suffix, i18n.MsgGameReplayInvalid)
		}
		time.Sleep(61 * time.Second)
		for _, token := range []string{"null", "-0", "0.0", "0e0", `"0"`, "2", "-1", "false", "18446744073709551616"} {
			reject("/submit", prefix+strings.Replace(string(h), "0", token, 1)+`,"vLinks":`+string(v)+"}", i18n.MsgGameReplayInvalid)
		}
		for _, raw := range []string{
			prefix + "[]}", prefix + string(h) + "}", prefix + `null,"vLinks":` + string(v) + "}",
			strings.Replace(body, "[[", "[[0,", 1) + "}", strings.Replace(body, "[[", "[[],[", 1) + "}",
			strings.Replace(body, string(v), "[[1]]", 1) + "}", strings.Replace(body, string(h), "[1,0]", 1) + "}",
			strings.Replace(body, strconv.Itoa(id), "-0", 1) + "}",
		} {
			reject("/finish", raw, i18n.MsgGameReplayInvalid)
		}
		assert.Zero(t, player.balance())
		valid := tracksAnswer(id, solution)
		valid["size"], valid["level"] = 8, 2
		receipt := player.ok(http.MethodPost, tracksPath+"/submit", valid)
		require.Len(t, receipt, 9)
		for _, key := range []string{"session_id", "score", "reward", "limited_by", "progress", "balance", "best_score", "rule", "free_daily_limit"} {
			assert.Contains(t, receipt, key)
		}
		assert.EqualValues(t, 1, receipt["reward"])
		require.NoError(t, env.db.Model(session).Update("detail", `{"solution":[1],"seed":42}`).Error)
		assert.Equal(t, receipt, player.ok(http.MethodPost, tracksPath+"/finish", valid))
		reject("/finish", body+`,"solution":[]}`, i18n.MsgGameReplayInvalid)
		time.Sleep(61 * time.Second)
		for _, extra := range []string{`"size":6`, `"level":3`, `"detail":{}`, `"reward":99`, `"v\u004cinks":` + string(v)} {
			reject("/finish", body+","+extra+"}", i18n.MsgGameReplayInvalid)
		}
		solution.HLinks[0][0] ^= 1
		assert.Equal(t, gameMessage(i18n.MsgGameReplayInvalid), player.fails(http.MethodPost, tracksPath+"/submit", tracksAnswer(id, solution)))
		assert.Equal(t, 1.0, player.balance())
	})
}

func TestTracksConcurrentSettlement(t *testing.T) {
	for _, scenario := range []string{"same", "alternate", "mixed"} {
		t.Run(scenario, func(t *testing.T) {
			env := tracksEnv(t)
			gameTestWAL(t, env)
			synctest.Test(t, func(t *testing.T) {
				player := env.player(0, gameTestIpA)
				session, grid, alternate := customTracksRound(t, player)
				// Breaking a single edge is invalid even after settlement.
				wrong := grid
				wrong.HLinks = append([][]int(nil), grid.HLinks...)
				wrong.HLinks[0] = append([]int(nil), grid.HLinks[0]...)
				wrong.HLinks[0][0] = 0
				time.Sleep(180 * time.Second)
				var receipt map[string]any
				for range 2 {
					var responses [8]map[string]any
					var wg sync.WaitGroup
					start := make(chan struct{})
					for i := range responses {
						wg.Go(func() {
							<-start
							path := []string{tracksPath + "/submit", tracksPath + "/finish"}[i%2]
							answer := grid
							if scenario != "same" && i%2 == 1 {
								answer = alternate
							}
							if scenario == "mixed" && i%4 >= 2 {
								answer = wrong
							}
							responses[i] = player.call(http.MethodPost, path, tracksAnswer(session.Id, answer))
						})
					}
					close(start)
					wg.Wait()
					for i, response := range responses {
						if scenario == "mixed" && i%4 >= 2 {
							assert.Equal(t, false, response["success"])
							assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameReplayInvalid), response["message"])
							assert.Nil(t, response["data"])
							continue
						}
						require.Equal(t, true, response["success"])
						if receipt == nil {
							receipt = response["data"].(map[string]any)
							assert.EqualValues(t, 1, receipt["reward"])
							assert.NotContains(t, receipt, "detail")
							progress := receipt["progress"].(map[string]any)
							assert.EqualValues(t, 1, progress["plays_today"])
							assert.EqualValues(t, 1, progress["rewards_today"])
							assert.EqualValues(t, 180, progress["seconds_today"])
						}
						assert.Equal(t, receipt, response["data"])
					}
					assert.Equal(t, 1.0, player.balance())
				}
				next := player.ok(http.MethodPost, tracksPath+"/start", map[string]int{"level": 1})
				assert.Equal(t, receipt, player.ok(http.MethodPost, tracksPath+"/submit", tracksAnswer(session.Id, alternate)))
				active := player.ok(http.MethodGet, tracksPath+"/state", nil)["session"]
				assert.Equal(t, next, active)
				var entries int64
				require.NoError(t, env.db.Model(&model.GameCoinLog{}).Where("user_id = ? AND type = ?", player.user.Id, model.GameCoinLogTypeGameReward).Count(&entries).Error)
				assert.EqualValues(t, 1, entries)
			})
		})
	}
}

func TestTracksServerTimeBoundaries(t *testing.T) {
	env := tracksEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		time.Sleep(900 * time.Millisecond)
		session, first, _ := customTracksRound(t, player)
		// An unrelated start with a reused row ID must not block this
		// persisted round after a database switch or process restart.
		other := *session
		other.Seed++
		foreign := *session
		foreign.UserId++
		previous := *session
		previous.Id++
		tracksStarts.Set(tracksClockFor(&previous), time.Now().Add(time.Hour))
		defer tracksStarts.Delete(tracksClockFor(&previous))
		tracksStarts.Set(tracksClockFor(&foreign), time.Now().Add(time.Hour))
		defer tracksStarts.Delete(tracksClockFor(&foreign))
		tracksStarts.Set(tracksClockFor(&other), time.Now().Add(time.Hour))
		defer tracksStarts.Delete(tracksClockFor(&other))
		body := tracksAnswer(session.Id, first)
		time.Sleep(5*time.Second - time.Nanosecond)
		assert.Equal(t, gameMessage(i18n.MsgGameReplayInvalid), player.fails(http.MethodPost, tracksPath+"/finish", body))
		time.Sleep(time.Nanosecond)
		result := player.ok(http.MethodPost, tracksPath+"/finish", body)
		assert.Zero(t, result["reward"])
		assert.EqualValues(t, 5, result["progress"].(map[string]any)["seconds_today"])

		player = env.player(0, gameTestIpB)
		session, first, _ = customTracksRound(t, player)
		body = tracksAnswer(session.Id, first)
		time.Sleep(180*time.Second - time.Nanosecond)
		limited := player.ok(http.MethodPost, tracksPath+"/finish", body)
		assert.Zero(t, limited["reward"])
		assert.EqualValues(t, 179, limited["progress"].(map[string]any)["seconds_today"])
		assert.Equal(t, model.GameRewardLimitedByTime, limited["limited_by"])

		player = env.player(0, "192.0.2.10")
		session, first, _ = customTracksRound(t, player)
		body = tracksAnswer(session.Id, first)
		time.Sleep(180 * time.Second)
		exact := player.ok(http.MethodPost, tracksPath+"/finish", body)
		assert.EqualValues(t, 1, exact["reward"])
		assert.EqualValues(t, 180, exact["progress"].(map[string]any)["seconds_today"])
	})
}

func TestTracksSessionReadDoesNotEarnPlayTime(t *testing.T) {
	env := tracksEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		session, answer, _ := customTracksRound(t, player)
		// The request reaches the handler at 179s. The session read only
		// completes when the wall clock has reached the reward threshold.
		var delay sync.Once
		require.NoError(t, env.db.Callback().Query().Before("gorm:query").Register("test:tracks_read_delay", func(tx *gorm.DB) {
			if tx.Statement.Table == "game_sessions" {
				delay.Do(func() { time.Sleep(time.Second) })
			}
		}))
		time.Sleep(179 * time.Second)
		result := player.ok(http.MethodPost, tracksPath+"/submit", tracksAnswer(session.Id, answer))
		assert.EqualValues(t, 180, time.Now().Unix()-session.CreatedAt)
		assert.EqualValues(t, 179, result["progress"].(map[string]any)["seconds_today"])
		assert.Equal(t, model.GameRewardLimitedByTime, result["limited_by"])
		assert.Zero(t, result["reward"])
		assert.Zero(t, player.balance())
	})
}

func TestGameTracksStoredBoardAndOwnership(t *testing.T) {
	env := tracksEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		other := env.player(0, gameTestIpB)
		session, _, second := customTracksRound(t, player)
		time.Sleep(180 * time.Second)
		body := tracksAnswer(session.Id, second)
		assert.Nil(t, other.ok(http.MethodGet, tracksPath+"/state", nil)["session"])
		assert.Equal(t, gameMessage(i18n.MsgGameSessionNotFound), other.fails(http.MethodPost, tracksPath+"/finish", body))

		for _, corrupt := range []string{
			strings.Replace(session.State, `"rowClues":[3`, `"rowClues":[null`, 1),
			strings.Replace(session.State, `"colClues":[3`, `"colClues":[-0`, 1),
			strings.Replace(session.State, `"colClues":[3`, `"colClues":[9`, 1),
			strings.Replace(session.State, `"row":0,`, ``, 1),
			strings.Replace(session.State, `"row":0`, `"row":0,"r\u006fw":0`, 1),
			strings.Replace(session.State, `"side":"W"`, `"side":"E"`, 1),
			strings.Replace(session.State, `"mask":12`, `"mask":12,"seed":42`, 1),
			strings.Replace(session.State, `"mask":12`, `"mask":12,"mask":12`, 1),
			strings.TrimSuffix(session.State, "}") + `,"si\u007ae":8}`,
		} {
			require.NoError(t, env.db.Model(&model.GameSession{}).Where("id = ?", session.Id).Update("state", corrupt).Error)
			assert.Equal(t, gameMessage(i18n.MsgGamePlayFailed), player.fails(http.MethodGet, tracksPath+"/state", nil))
			assert.Equal(t, gameMessage(i18n.MsgGamePlayFailed), player.fails(http.MethodPost, tracksPath+"/finish", body))
		}
	})
}

func TestGameTracksLocalClockAndRestart(t *testing.T) {
	env := tracksEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		for _, level := range []int{1, 2, 3} {
			time.Sleep(950 * time.Millisecond)
			start := player.ok(http.MethodPost, tracksPath+"/start", map[string]int{"level": level})
			session, err := model.GetUserGameSession(player.user.Id, gameTracks, int(start["session_id"].(float64)))
			require.NoError(t, err)
			_, e, err := tracks.Generate(level, uint32(session.Seed))
			require.NoError(t, err)
			body := tracksAnswer(session.Id, e)
			if level == 2 {
				// A wall clock jump cannot add time while the local clock exists.
				var state tracksState
				require.NoError(t, common.UnmarshalJsonStr(session.State, &state))
				state.StartedAtNS -= int64(180 * time.Second)
				data, err := common.Marshal(state)
				require.NoError(t, err)
				require.NoError(t, env.db.Model(session).Updates(map[string]any{"state": string(data), "created_at": session.CreatedAt - 180}).Error)
			} else {
				tracksStarts.Delete(tracksClockFor(session))
			}
			time.Sleep(time.Duration(e.Length())*250*time.Millisecond - time.Nanosecond)
			assert.Equal(t, gameMessage(i18n.MsgGameReplayInvalid), player.fails(http.MethodPost, tracksPath+"/finish", body))
			time.Sleep(time.Nanosecond)
			result := player.ok(http.MethodPost, tracksPath+"/submit", body)
			assert.EqualValues(t, level, result["score"])
			assert.Zero(t, result["reward"])
		}
	})
}

func TestGameTracksExpiry(t *testing.T) {
	env := tracksEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		exact, grid, _ := customTracksRound(t, player)
		body := tracksAnswer(exact.Id, grid)
		time.Sleep(skillSessionTTL * time.Second)
		assert.NotNil(t, player.ok(http.MethodGet, tracksPath+"/state", nil)["session"])
		result := player.ok(http.MethodPost, tracksPath+"/finish", body)
		assert.EqualValues(t, 20*15, result["progress"].(map[string]any)["seconds_today"])
		old, grid, _ := customTracksRound(t, player)
		body = tracksAnswer(old.Id, grid)
		// The coarse timestamp alone can expire a round even if the
		// nanosecond timestamp has not yet reached the TTL.
		require.NoError(t, env.db.Model(&model.GameSession{}).Where("id = ?", old.Id).
			Update("created_at", old.CreatedAt-skillSessionTTL-1).Error)
		assert.Nil(t, player.ok(http.MethodGet, tracksPath+"/state", nil)["session"])
		assert.Equal(t, gameMessage(i18n.MsgGameSessionExpired), player.fails(http.MethodPost, tracksPath+"/finish", body))
		require.NoError(t, env.db.Model(old).Update("created_at", old.CreatedAt).Error)
		time.Sleep(skillSessionTTL*time.Second + time.Nanosecond)
		assert.Nil(t, player.ok(http.MethodGet, tracksPath+"/state", nil)["session"])
		assert.Equal(t, gameMessage(i18n.MsgGameSessionExpired), player.fails(http.MethodPost, tracksPath+"/finish", body))
	})
}

func TestGameTracksSupersededRoundCannotResume(t *testing.T) {
	env := tracksEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		old, grid, _ := customTracksRound(t, player)
		// Model the two rows left by concurrent starts on different nodes.
		newest := *old
		newest.Id = 0
		require.NoError(t, env.db.Create(&newest).Error)
		time.Sleep(180 * time.Second)
		view := player.ok(http.MethodGet, tracksPath+"/state", nil)["session"].(map[string]any)
		assert.EqualValues(t, newest.Id, view["session_id"])
		body := tracksAnswer(old.Id, grid)
		assert.Equal(t, gameMessage(i18n.MsgGameSessionNotFound), player.fails(http.MethodPost, tracksPath+"/finish", body))
		body["session_id"] = newest.Id
		assert.EqualValues(t, 1, player.ok(http.MethodPost, tracksPath+"/finish", body)["reward"])
		assert.Nil(t, player.ok(http.MethodGet, tracksPath+"/state", nil)["session"])
		body["session_id"] = old.Id
		assert.Equal(t, gameMessage(i18n.MsgGameSessionNotFound), player.fails(http.MethodPost, tracksPath+"/finish", body))
		assert.Equal(t, 1.0, player.balance())
	})
}

func TestTracksNewerRoundAppearsDuringSubmission(t *testing.T) {
	env := tracksEnv(t)
	gameTestWAL(t, env)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		old, answer, _ := customTracksRound(t, player)
		time.Sleep(180 * time.Second)
		// The controller has already read the old round as latest. Simulate a
		// competing node committing a second playing row before settlement.
		puzzle, nextAnswer, err := tracks.Generate(2, 43)
		require.NoError(t, err)
		state, err := common.Marshal(tracksState{Puzzle: puzzle, StartedAtNS: time.Now().UnixNano()})
		require.NoError(t, err)
		newer := model.GameSession{
			UserId: player.user.Id, Game: gameTracks, Seed: 43, State: string(state),
			CreatedAt: time.Now().Unix(), Status: model.GameSessionStatusPlaying,
		}
		require.NoError(t, env.db.Callback().Query().After("gorm:query").Register("test:tracks_new_round", func(tx *gorm.DB) {
			if tx.Statement.Table == "game_sessions" && newer.Id == 0 {
				require.NoError(t, env.db.Create(&newer).Error)
			}
		}))
		body := tracksAnswer(old.Id, answer)
		assert.Equal(t, gameMessage(i18n.MsgGameSessionNotFound), player.fails(http.MethodPost, tracksPath+"/finish", body))
		require.Greater(t, newer.Id, old.Id)
		stored, err := model.GetUserGameSession(player.user.Id, gameTracks, old.Id)
		require.NoError(t, err)
		assert.Equal(t, model.GameSessionStatusPlaying, stored.Status)
		assert.Zero(t, player.balance())
		info := player.ok(http.MethodGet, tracksPath, nil)
		assert.Zero(t, info["progress"].(map[string]any)["plays_today"])
		active := player.ok(http.MethodGet, tracksPath+"/state", nil)["session"].(map[string]any)
		assert.EqualValues(t, newer.Id, active["session_id"])
		time.Sleep(180 * time.Second)
		receipt := player.ok(http.MethodPost, tracksPath+"/finish", tracksAnswer(newer.Id, nextAnswer))
		assert.EqualValues(t, 1, receipt["reward"])
		assert.Nil(t, player.ok(http.MethodGet, tracksPath+"/state", nil)["session"])
	})
}

func TestTracksLevelAndDailyReward(t *testing.T) {
	env := tracksEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		for _, tc := range []struct{ level, reward, balance int }{{1, 0, 0}, {2, 1, 1}, {3, 0, 1}} {
			start := player.ok(http.MethodPost, tracksPath+"/start", map[string]int{"level": tc.level})
			session, err := model.GetUserGameSession(player.user.Id, gameTracks, int(start["session_id"].(float64)))
			require.NoError(t, err)
			_, edges, err := tracks.Generate(tc.level, uint32(session.Seed))
			require.NoError(t, err)
			time.Sleep(180 * time.Second)
			receipt := player.ok(http.MethodPost, tracksPath+"/finish", tracksAnswer(session.Id, edges))
			assert.EqualValues(t, tc.reward, receipt["reward"])
			assert.EqualValues(t, tc.balance, player.balance())
		}
	})
}

func TestTracksConcurrentStarts(t *testing.T) {
	env := tracksEnv(t)
	gameTestWAL(t, env)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		var starts [8]map[string]any
		var wg sync.WaitGroup
		gate := make(chan struct{})
		for i := range starts {
			wg.Go(func() {
				<-gate
				starts[i] = player.call(http.MethodPost, tracksPath+"/start", map[string]int{"level": 2})
			})
		}
		close(gate)
		wg.Wait()
		latest, err := model.GetLatestGameSession(player.user.Id, gameTracks)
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
				assert.Equal(t, view, player.ok(http.MethodGet, tracksPath+"/state", nil)["session"])
			}
		}
		require.Contains(t, ids, latest.Id)
		_, edges, err := tracks.Generate(2, uint32(latest.Seed))
		require.NoError(t, err)
		time.Sleep(180 * time.Second)
		for _, id := range ids {
			if id == latest.Id {
				continue
			}
			assert.Equal(t, gameMessage(i18n.MsgGameSessionNotFound), player.fails(http.MethodPost, tracksPath+"/submit", tracksAnswer(id, edges)))
		}
		answer := tracksAnswer(latest.Id, edges)
		receipt := player.ok(http.MethodPost, tracksPath+"/finish", answer)
		assert.EqualValues(t, 1, receipt["reward"])
		time.Sleep(skillSessionTTL*time.Second + time.Nanosecond)
		assert.Nil(t, player.ok(http.MethodGet, tracksPath+"/state", nil)["session"])
		assert.Equal(t, receipt, player.ok(http.MethodPost, tracksPath+"/submit", answer))
		assert.Equal(t, 1.0, player.balance())
	})
}

func TestGameTracksExpiresDuringSettlement(t *testing.T) {
	env := tracksEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		session, edges, _ := customTracksRound(t, player)
		// Simulate a wait for the row lock that crosses the inclusive deadline.
		require.NoError(t, env.db.Callback().Update().Before("gorm:update").Register("test:tracks_delay", func(tx *gorm.DB) {
			if tx.Statement.Table == "game_sessions" {
				time.Sleep(time.Nanosecond)
			}
		}))
		time.Sleep(skillSessionTTL * time.Second)
		assert.Equal(t, gameMessage(i18n.MsgGameSessionExpired), player.fails(http.MethodPost, tracksPath+"/finish", tracksAnswer(session.Id, edges)))
		stored, err := model.GetUserGameSession(player.user.Id, gameTracks, session.Id)
		require.NoError(t, err)
		assert.Equal(t, model.GameSessionStatusPlaying, stored.Status)
		assert.Zero(t, player.balance())
		info := player.ok(http.MethodGet, tracksPath, nil)
		assert.Zero(t, info["progress"].(map[string]any)["plays_today"])
		assert.Nil(t, player.ok(http.MethodGet, tracksPath+"/state", nil)["session"])
	})
}

func TestGameTracksLocalExpiryRollsBackReward(t *testing.T) {
	env := tracksEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		session, answer, _ := customTracksRound(t, player)
		// The local clock reaches the limit a second before the stored one.
		key := tracksClockFor(session)
		tracksStarts.Set(key, time.Now().Add(-time.Second))
		defer tracksStarts.Delete(key)
		require.NoError(t, env.db.Callback().Create().After("gorm:create").Register("test:tracks_reward_delay", func(tx *gorm.DB) {
			if tx.Statement.Table == "game_coin_logs" {
				// Eviction must not relax the deadline of an in-flight request.
				tracksStarts.Delete(key)
				time.Sleep(time.Nanosecond)
			}
		}))
		time.Sleep((skillSessionTTL - 1) * time.Second)
		require.NotNil(t, player.ok(http.MethodGet, tracksPath+"/state", nil)["session"])
		assert.Equal(t, gameMessage(i18n.MsgGameSessionExpired), player.fails(http.MethodPost, tracksPath+"/submit", tracksAnswer(session.Id, answer)))
		stored, err := model.GetUserGameSession(player.user.Id, gameTracks, session.Id)
		require.NoError(t, err)
		assert.Equal(t, model.GameSessionStatusPlaying, stored.Status)
		assert.Zero(t, player.balance())
		var entries int64
		require.NoError(t, env.db.Model(&model.GameCoinLog{}).Where("user_id = ?", player.user.Id).Count(&entries).Error)
		assert.Zero(t, entries)
		info := player.ok(http.MethodGet, tracksPath, nil)
		assert.Zero(t, info["progress"].(map[string]any)["plays_today"])
	})
}

func TestTracksRejectedStartPreservesCurrentBoard(t *testing.T) {
	env := tracksEnv(t)
	player := env.player(0, gameTestIpA)
	body := map[string]int{"level": 1}
	first := player.ok(http.MethodPost, tracksPath+"/start", body)

	previous := common.TurnstileCheckEnabled
	common.TurnstileCheckEnabled = true
	t.Cleanup(func() { common.TurnstileCheckEnabled = previous })
	setting := operation_setting.GetGameSetting().Clone()
	setting.PlayTurnstileEnabled = true
	operation_setting.SetGameSettingForTest(setting)
	assert.Equal(t, gameMessage(i18n.MsgGameTurnstileRequired), player.fails(http.MethodPost, tracksPath+"/start", body))
	assert.Equal(t, first, player.ok(http.MethodGet, tracksPath+"/state", nil)["session"])

	// A storage failure after the new ID was allocated must roll back
	// both that row and the deletion of the previous game.
	common.TurnstileCheckEnabled = false
	require.NoError(t, env.db.Callback().Update().Before("gorm:update").Register("test:tracks_start_failure", func(tx *gorm.DB) {
		if tx.Statement.Table == "game_sessions" {
			tx.AddError(errors.New("failed to persist private game state"))
		}
	}))
	assert.Equal(t, gameMessage(i18n.MsgGameStartFailed), player.fails(http.MethodPost, tracksPath+"/start", body))
	assert.Equal(t, first, player.ok(http.MethodGet, tracksPath+"/state", nil)["session"])
}

func TestTracksStartWaitIsNotPlayTime(t *testing.T) {
	env := tracksEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		// A delayed write must not let a player submit immediately or
		// reach the reward threshold a second before the board is old enough.
		require.NoError(t, env.db.Callback().Create().Before("gorm:create").Register("test:tracks_start_wait", func(tx *gorm.DB) {
			if tx.Statement.Table == "game_sessions" {
				time.Sleep(20 * time.Second)
			}
		}))
		start := player.ok(http.MethodPost, tracksPath+"/start", map[string]int{"level": 2})
		session, err := model.GetUserGameSession(player.user.Id, gameTracks, int(start["session_id"].(float64)))
		require.NoError(t, err)
		_, edges, err := tracks.Generate(2, uint32(session.Seed))
		require.NoError(t, err)
		answer := tracksAnswer(session.Id, edges)
		assert.Equal(t, gameMessage(i18n.MsgGameReplayInvalid), player.fails(http.MethodPost, tracksPath+"/submit", answer))

		tracksStarts.Delete(tracksClockFor(session))
		time.Sleep(180*time.Second - time.Nanosecond)
		result := player.ok(http.MethodPost, tracksPath+"/finish", answer)
		assert.Zero(t, result["reward"])
		assert.EqualValues(t, 179, result["progress"].(map[string]any)["seconds_today"])
		assert.Zero(t, player.balance())
	})
}
