package controller

import (
	"fmt"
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
	"github.com/QuantumNous/new-api/pkg/lightsout"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const lightsOutPath = "/api/game/lightsout"

func lightsOutEnv(t *testing.T) *gameTestEnv {
	t.Helper()
	require.NoError(t, i18n.Init())
	return newGameTestEnv(t, gameSetting(func(s *operation_setting.GameSetting) { s.Lightsout.Enabled = true }))
}

func lightsOutRound(t *testing.T, player *gamePlayer, d int) (int, []int) {
	t.Helper()
	view := player.ok(http.MethodPost, lightsOutPath+"/start", map[string]int{"difficulty": d})
	id := jsonInt(t, view["session_id"])
	session, err := model.GetUserGameSession(player.user.Id, gameLightsOut, id)
	require.NoError(t, err)
	_, solution, err := lightsout.Generate(d, uint32(session.Seed))
	require.NoError(t, err)
	return id, solution
}

func TestLightsOutDisabled(t *testing.T) {
	require.NoError(t, i18n.Init())
	player := newGameTestEnv(t, gameSetting(nil)).player(0, gameTestIpA)
	player.fails(http.MethodGet, lightsOutPath, nil)
	player.fails(http.MethodGet, lightsOutPath+"/state", nil)
	player.fails(http.MethodPost, lightsOutPath+"/start", map[string]int{"difficulty": 1})
	assert.Equal(t, gameMessage(i18n.MsgGamePlayDisabled), player.fails(http.MethodPost, lightsOutPath+"/finish", nil))
}

func TestLightsOutStartAndResumeAllowlist(t *testing.T) {
	player := lightsOutEnv(t).player(0, gameTestIpA)
	info := player.ok(http.MethodGet, lightsOutPath, nil)
	assert.Equal(t, "skill", info["kind"])
	assert.Len(t, info["levels"], 3)
	assert.Nil(t, player.ok(http.MethodGet, lightsOutPath+"/state", nil)["session"])
	for _, bad := range []any{0, 4, nil, "1", 1.5, true} {
		player.fails(http.MethodPost, lightsOutPath+"/start", map[string]any{"difficulty": bad})
	}
	for d := 1; d <= 3; d++ {
		start := player.send(http.MethodPost, lightsOutPath+"/start", map[string]int{"difficulty": d})
		var envelope struct {
			Data struct {
				ID int `json:"session_id"`
			} `json:"data"`
		}
		require.NoError(t, common.Unmarshal(start.Body.Bytes(), &envelope))
		id := envelope.Data.ID
		session, err := model.GetUserGameSession(player.user.Id, gameLightsOut, id)
		require.NoError(t, err)
		p, solution, err := lightsout.Generate(d, uint32(session.Seed))
		require.NoError(t, err)
		var stored map[string]any
		require.NoError(t, common.UnmarshalJsonStr(session.State, &stored))
		assert.Positive(t, stored["started_at_ns"])
		delete(stored, "started_at_ns")
		clean, err := common.Marshal(stored)
		require.NoError(t, err)
		puzzle, err := common.Marshal(p)
		require.NoError(t, err)
		assert.JSONEq(t, string(puzzle), string(clean))

		// Even if private fields are later added to the stored state they
		// must never reach a client, including on the recovery path.
		stored["started_at_ns"] = time.Now().UnixNano()
		stored["seed"], stored["solution"], stored["moves"] = session.Seed, solution, solution
		data, err := common.Marshal(stored)
		require.NoError(t, err)
		require.NoError(t, model.DB.Model(session).Update("state", string(data)).Error)
		resume := player.send(http.MethodGet, lightsOutPath+"/state", nil)
		public := map[string]any{"session_id": id, "grid": p.Grid, "size": p.Size, "par": p.Par}
		for recorder, want := range map[*httptest.ResponseRecorder]any{start: public, resume: map[string]any{"session": public}} {
			assert.Equal(t, "no-store", recorder.Header().Get("Cache-Control"))
			expected, err := common.Marshal(map[string]any{"success": true, "message": "", "data": want})
			require.NoError(t, err)
			assert.JSONEq(t, string(expected), recorder.Body.String())
		}
	}
}

func TestLightsOutUpgradeDiscardsUnverifiableStepSession(t *testing.T) {
	player := lightsOutEnv(t).player(0, gameTestIpA)
	session, err := model.CreateGameSession(player.user.Id, gameLightsOut, 1, `{"difficulty":3,"inputs":[0,1],"total_actions":2}`)
	require.NoError(t, err)
	assert.Nil(t, player.ok(http.MethodGet, lightsOutPath+"/state", nil)["session"])
	body := map[string]any{"session_id": session.Id, "moves": []int{0, 1}}
	assert.Equal(t, gameMessage(i18n.MsgGamePlayFailed), player.fails(http.MethodPost, lightsOutPath+"/finish", body))
	assert.Equal(t, http.StatusNotFound, player.send(http.MethodPost, lightsOutPath+"/action", body).Code)
	id, _ := lightsOutRound(t, player, 3)
	assert.NotEqual(t, session.Id, id)
	assert.Zero(t, player.balance())
}

func TestLightsOutFinishReplaysStoredBoardAndAcceptsEquivalentSolutions(t *testing.T) {
	env := lightsOutEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		p, constructed, err := lightsout.Generate(3, 1)
		require.NoError(t, err)
		data, err := common.Marshal(lightsOutState{Puzzle: p, StartedAtNS: time.Now().UnixNano()})
		require.NoError(t, err)
		// Deliberately store a seed for a different puzzle.
		session, err := model.CreateGameSession(player.user.Id, gameLightsOut, 42, string(data))
		require.NoError(t, err)
		time.Sleep(180 * time.Second)
		body := map[string]any{"session_id": session.Id, "moves": []int{0, 2, 3, 5, 6, 7, 8, 13, 15, 18, 21, 23}}
		result := player.ok(http.MethodPost, lightsOutPath+"/finish", body)
		assert.EqualValues(t, 3, result["score"])
		assert.EqualValues(t, 1, result["reward"])
		assert.Equal(t, map[string]any{"won": true, "difficulty": 3.0, "moves": 12.0, "par": 14.0, "par_master": true}, result["detail"])
		body["moves"] = constructed
		assert.Equal(t, result, player.ok(http.MethodPost, lightsOutPath+"/finish", body))
		// A full-length replay that also solves the board must retrieve
		// the original receipt, without changing its badge or move count.
		body["moves"] = append(make([]int, 256-len(constructed)), constructed...)
		assert.Equal(t, result, player.ok(http.MethodPost, lightsOutPath+"/finish", body))
		for _, bad := range []any{
			constructed[1:],
			append([]int{25, 25}, constructed...),
			append(make([]int, 258-len(constructed)), constructed...),
			[]any{nil},
		} {
			body["moves"] = bad
			assert.Equal(t, gameMessage(i18n.MsgGameReplayInvalid), player.fails(http.MethodPost, lightsOutPath+"/finish", body))
		}
		assert.Nil(t, player.ok(http.MethodGet, lightsOutPath+"/state", nil)["session"])

		id, moves := lightsOutRound(t, player, 2)
		time.Sleep(600 * time.Second)
		result = player.ok(http.MethodPost, lightsOutPath+"/finish", map[string]any{"session_id": id, "moves": append([]int{0, 0}, moves...)})
		assert.False(t, result["detail"].(map[string]any)["par_master"].(bool))
		assert.Zero(t, result["reward"])
		assert.EqualValues(t, 180+len(moves)*30, result["progress"].(map[string]any)["seconds_today"])
		assert.Equal(t, 1.0, player.balance())
	})
}

func TestLightsOutMalformedRequestsCannotSettle(t *testing.T) {
	env := lightsOutEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		// The normal fixture marshals its input, which cannot represent a
		// second top-level value. Send the exact bytes through the router.
		reject := func(route, body, want string) {
			t.Helper()
			req := httptest.NewRequest(http.MethodPost, lightsOutPath+route, strings.NewReader(body))
			req.Header.Set("Content-Type", "application/json")
			req.Header.Set("New-Api-User", strconv.Itoa(player.user.Id))
			req.Header.Set("X-Forwarded-For", player.ip)
			for _, cookie := range player.cookies {
				req.AddCookie(cookie)
			}
			recorder := httptest.NewRecorder()
			env.router.ServeHTTP(recorder, req)
			var result map[string]any
			require.NoError(t, common.Unmarshal(recorder.Body.Bytes(), &result))
			require.Equal(t, false, result["success"])
			assert.Equal(t, want, result["message"])
		}
		for _, body := range []string{`{"difficulty":2,"difficulty":2}`, `{"difficulty":1,"Difficulty":2}`, `{"difficulty":2} {}`, `{"difficulty":1,"seed":5}`} {
			reject("/start", body, gameMessage(i18n.MsgInvalidParams))
		}
		id, moves := lightsOutRound(t, player, 2)
		time.Sleep(180 * time.Second)
		for _, bad := range []any{
			nil, []int{}, moves[1:], true, 2, "0", [][]int{moves},
			[]any{nil}, []any{0.5}, []any{"0"}, []any{false}, []any{map[string]int{"r": 0, "c": 0}},
			append([]int{-1, -1}, moves...), append([]int{25, 25}, moves...),
			append(make([]int, 256), moves...),
		} {
			message := player.fails(http.MethodPost, lightsOutPath+"/finish", map[string]any{"session_id": id, "moves": bad})
			assert.Equal(t, gameMessage(i18n.MsgGameReplayInvalid), message)
		}
		time.Sleep(61 * time.Second)
		data, err := common.Marshal(moves)
		require.NoError(t, err)
		fields := fmt.Sprintf(`"session_id":%d,"moves":%s`, id, data)
		for _, extra := range []string{`"session_id":null`, `"difficulty":null`, `"difficulty":3`, `"difficulty":1,"difficulty":2`, `"moves":` + string(data), `"Moves":null`, `"mo\u0076es":` + string(data), `"grid":[]`, `"score":3`, `"par":999`} {
			reject("/finish", "{"+fields+","+extra+"}", gameMessage(i18n.MsgGameReplayInvalid))
		}
		for _, extra := range []string{"{}", "null", "x", strings.Repeat(" ", gameRequestMaxBytes)} {
			reject("/finish", "{"+fields+"}"+extra, gameMessage(i18n.MsgGameReplayInvalid))
		}
		// Null decoded as integer zero would cancel the first press and win.
		reject("/finish", "{"+strings.Replace(fields, "[", "[0,null,", 1)+"}", gameMessage(i18n.MsgGameReplayInvalid))
		for _, invalid := range []string{"1e0", "1.0", "9223372036854775808", "[1]"} {
			reject("/finish", "{"+strings.Replace(fields, "[", "[1,"+invalid+",", 1)+"}", gameMessage(i18n.MsgGameReplayInvalid))
		}
		assert.Zero(t, player.balance())
		assert.NotNil(t, player.ok(http.MethodGet, lightsOutPath+"/state", nil)["session"])
	})
}

func TestLightsOutNanosecondBoundariesAndOwnership(t *testing.T) {
	env := lightsOutEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		other := env.player(0, gameTestIpB)
		path := lightsOutPath + "/finish"
		body := map[string]any{"session_id": 1, "moves": []int{0}}
		assert.Equal(t, gameMessage(i18n.MsgGameSessionNotFound), player.fails(http.MethodPost, path, body))
		time.Sleep(950 * time.Millisecond)
		for d := 1; d <= 3; d++ {
			id, moves := lightsOutRound(t, player, d)
			body = map[string]any{"session_id": id, "difficulty": d, "moves": moves}
			time.Sleep(time.Duration(len(moves))*125*time.Millisecond - time.Nanosecond)
			assert.Equal(t, gameMessage(i18n.MsgGameReplayInvalid), player.fails(http.MethodPost, path, body))
			time.Sleep(time.Nanosecond)
			result := player.ok(http.MethodPost, path, body)
			assert.EqualValues(t, d, result["score"])
			assert.Equal(t, true, result["detail"].(map[string]any)["par_master"])
			assert.Zero(t, result["reward"])
			// Even after settlement a longer, equivalent sequence needs
			// another 250 ms. At the boundary it reads the same receipt.
			body["moves"] = append([]int{0, 0}, moves...)
			time.Sleep(250*time.Millisecond - time.Nanosecond)
			assert.Equal(t, gameMessage(i18n.MsgGameReplayInvalid), player.fails(http.MethodPost, path, body))
			time.Sleep(time.Nanosecond)
			assert.Equal(t, result, player.ok(http.MethodPost, path, body))
		}
		id, moves := lightsOutRound(t, other, 2)
		body = map[string]any{"session_id": id, "moves": moves}
		time.Sleep(180*time.Second - time.Nanosecond)
		assert.Equal(t, gameMessage(i18n.MsgGameSessionNotFound), player.fails(http.MethodPost, path, body))
		result := other.ok(http.MethodPost, path, body)
		assert.EqualValues(t, 179, result["progress"].(map[string]any)["seconds_today"])
		assert.Equal(t, model.GameRewardLimitedByTime, result["limited_by"])
		assert.Zero(t, result["reward"])
		id, moves = lightsOutRound(t, other, 1)
		body = map[string]any{"session_id": id, "moves": moves}
		time.Sleep(skillSessionTTL * time.Second)
		other.ok(http.MethodPost, path, body)
		old, first := lightsOutRound(t, other, 2)
		id, moves = lightsOutRound(t, other, 3)
		assert.Equal(t, gameMessage(i18n.MsgGameSessionNotFound), other.fails(http.MethodPost, path, map[string]any{"session_id": old, "moves": first}))
		time.Sleep(skillSessionTTL * time.Second)
		assert.NotNil(t, other.ok(http.MethodGet, lightsOutPath+"/state", nil)["session"])
		time.Sleep(time.Nanosecond)
		assert.Nil(t, other.ok(http.MethodGet, lightsOutPath+"/state", nil)["session"])
		assert.Equal(t, gameMessage(i18n.MsgGameSessionExpired), other.fails(http.MethodPost, path, map[string]any{"session_id": id, "moves": moves}))
	})
}

func TestGameLightsOutConcurrentFinishCreditsOnce(t *testing.T) {
	env := lightsOutEnv(t)
	db, err := env.db.DB()
	require.NoError(t, err)
	// SQLite serializes writers. Race authenticated requests while queuing
	// their transactions on the same connection as in Futoshiki.
	db.SetMaxOpenConns(1)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		id, moves := lightsOutRound(t, player, 3)
		time.Sleep(180 * time.Second)
		body := map[string]any{"session_id": id, "moves": moves}
		var responses [2]map[string]any
		var wg sync.WaitGroup
		start := make(chan struct{})
		for i := range responses {
			wg.Go(func() {
				<-start
				responses[i] = player.call(http.MethodPost, lightsOutPath+"/finish", body)
			})
		}
		close(start)
		wg.Wait()
		require.Equal(t, true, responses[0]["success"])
		require.Equal(t, responses[0], responses[1])
		result := responses[0]["data"].(map[string]any)
		assert.EqualValues(t, 1, result["reward"])
		progress := result["progress"].(map[string]any)
		assert.EqualValues(t, 1, progress["plays_today"])
		assert.EqualValues(t, 1, progress["rewards_today"])
		assert.EqualValues(t, 180, progress["seconds_today"])
		assert.Equal(t, 1.0, player.balance())
		var entries int64
		require.NoError(t, env.db.Model(&model.GameCoinLog{}).Where("user_id = ? AND type = ?", player.user.Id, model.GameCoinLogTypeGameReward).Count(&entries).Error)
		assert.EqualValues(t, 1, entries)
	})
}
