package controller

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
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
	"github.com/QuantumNous/new-api/pkg/hanoi"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const hanoiPath = "/api/game/hanoi"

type hanoiFixture struct {
	Difficulty int         `json:"difficulty"`
	Moves      hanoi.Moves `json:"moves"`
	Optimal    bool        `json:"optimal"`
}

func hanoiEnv(t *testing.T) (*gameTestEnv, []hanoiFixture) {
	t.Helper()
	require.NoError(t, i18n.Init())
	raw, err := os.ReadFile("../pkg/hanoi/testdata/golden.json")
	require.NoError(t, err)
	var fixtures []hanoiFixture
	require.NoError(t, common.Unmarshal(raw, &fixtures))
	require.Len(t, fixtures, 6)
	return newGameTestEnv(t, gameSetting(func(s *operation_setting.GameSetting) { s.Hanoi.Enabled = true })), fixtures
}

func (r hanoiFixture) start(p *gamePlayer) map[string]any {
	view := p.ok(http.MethodPost, hanoiPath+"/start", map[string]int{"difficulty": r.Difficulty})
	return map[string]any{"session_id": view["session_id"], "difficulty": r.Difficulty, "moves": r.Moves}
}

func TestHanoiDisabled(t *testing.T) {
	require.NoError(t, i18n.Init())
	p := newGameTestEnv(t, gameSetting(nil)).player(0, gameTestIpA)
	p.fails(http.MethodGet, hanoiPath, nil)
	p.fails(http.MethodGet, hanoiPath+"/state", nil)
	p.fails(http.MethodPost, hanoiPath+"/start", map[string]int{"difficulty": 1})
	assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGamePlayDisabled), p.fails(http.MethodPost, hanoiPath+"/finish", nil))
}

func TestHanoiPublicRoundAndRestore(t *testing.T) {
	env, _ := hanoiEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		var entries []map[string]any
		for _, row := range p.ok(http.MethodGet, "/api/game/self", nil)["games"].([]any) {
			if item := row.(map[string]any); item["key"] == "hanoi" {
				entries = append(entries, item)
			}
		}
		require.Len(t, entries, 1)
		assert.Equal(t, "skill", entries[0]["kind"])
		assert.EqualValues(t, 1, entries[0]["daily_rewards"])
		assert.EqualValues(t, 1, entries[0]["max_reward"])
		assert.EqualValues(t, 180, entries[0]["min_seconds_per_coin"])
		info := p.ok(http.MethodGet, hanoiPath, nil)
		assert.Equal(t, "hanoi", info["key"])
		assert.Equal(t, "skill", info["kind"])
		assert.EqualValues(t, 180, info["rule"].(map[string]any)["min_seconds_per_coin"])
		assert.Nil(t, p.ok(http.MethodGet, hanoiPath+"/state", nil)["session"])
		assert.Equal(t, http.StatusNotFound, p.send(http.MethodPost, hanoiPath+"/action", nil).Code)

		public := func(method, path string, body any) map[string]any {
			t.Helper()
			response := p.send(method, hanoiPath+path, body)
			require.Equal(t, "no-store", response.Header().Get("Cache-Control"))
			var envelope map[string]any
			require.NoError(t, common.Unmarshal(response.Body.Bytes(), &envelope))
			require.Equal(t, true, envelope["success"])
			return envelope["data"].(map[string]any)
		}
		time.Sleep(900 * time.Millisecond)
		for d := 1; d <= 3; d++ {
			view := public(http.MethodPost, "/start", map[string]int{"difficulty": d})
			id := int(view["session_id"].(float64))
			require.Positive(t, id)
			expected := map[string]any{
				"session_id": float64(id), "difficulty": float64(d), "disks": float64(d + 3),
				"minimum_moves": []float64{15, 31, 63}[d-1], "max_moves": float64(512),
				"started_at": float64(time.Now().Unix()), "elapsed": float64(0),
			}
			assert.Equal(t, expected, view)
			session, err := model.GetUserGameSession(p.user.Id, gameHanoi, id)
			require.NoError(t, err)
			private, err := common.Marshal(map[string]any{"difficulty": d, "started_at_ns": time.Now().UnixNano(), "seed": 42, "solution": "secret"})
			require.NoError(t, err)
			require.NoError(t, env.db.Model(session).Update("state", string(private)).Error)
			time.Sleep(1100 * time.Millisecond)
			expected["elapsed"] = float64(1)
			assert.Equal(t, map[string]any{"session": expected}, public(http.MethodGet, "/state", nil))
		}
	})
}

// Send raw bytes through the authenticated router. Marshaling a Go map
// cannot represent duplicate keys, malformed arrays or a second document.
func hanoiRawPost(p *gamePlayer, path, body string) *httptest.ResponseRecorder {
	req := httptest.NewRequest(http.MethodPost, hanoiPath+path, strings.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("New-Api-User", strconv.Itoa(p.user.Id))
	req.Header.Set("X-Forwarded-For", p.ip)
	for _, cookie := range p.cookies {
		req.AddCookie(cookie)
	}
	recorder := httptest.NewRecorder()
	p.env.router.ServeHTTP(recorder, req)
	return recorder
}

func hanoiRawReject(t *testing.T, p *gamePlayer, path, body, want string) {
	t.Helper()
	recorder := hanoiRawPost(p, path, body)
	var result map[string]any
	require.NoError(t, common.Unmarshal(recorder.Body.Bytes(), &result))
	require.Equal(t, false, result["success"], body)
	assert.Equal(t, want, result["message"], body)
}

func TestGameHanoiStrictRequestsAndIllegalReplay(t *testing.T) {
	env, rounds := hanoiEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		for _, raw := range []string{
			"null", "{}", `{"difficulty":null}`, `{"difficulty":4}`, `{"difficulty":0}`,
			`{"difficulty":1.5}`, `{"difficulty":"1"}`, `{"difficulty":1,"difficulty":2}`,
			`{"Difficulty":1}`, `{"difficulty":1,"extra":1}`, `{"difficulty":1} []`,
			`{"difficulty":1}` + strings.Repeat(" ", gameRequestMaxBytes),
		} {
			hanoiRawReject(t, p, "/start", raw, i18n.Translate(i18n.DefaultLang, i18n.MsgInvalidParams))
		}
		round := rounds[2]
		body := round.start(p)
		time.Sleep(180 * time.Second)
		id := int(body["session_id"].(float64))
		wire, err := common.Marshal(body)
		require.NoError(t, err)
		moves, err := common.Marshal(round.Moves)
		require.NoError(t, err)
		prefix := fmt.Sprintf(`{"session_id":%d,"difficulty":2`, id)
		want := i18n.Translate(i18n.DefaultLang, i18n.MsgGameReplayInvalid)
		for _, raw := range []string{
			prefix + `}`, prefix + `,"moves":null}`, prefix + `,"moves":[[0,2]}`,
			fmt.Sprintf(`{"session_id":%d,"moves":%s}`, id, moves),
			fmt.Sprintf(`{"difficulty":2,"moves":%s}`, moves),
			string(wire) + "{}", string(wire) + "x", string(wire) + strings.Repeat(" ", gameRequestMaxBytes),
			strings.Replace(string(wire), `"moves":`, `"Moves":`, 1),
			strings.Replace(string(wire), `"moves":`, `"mo\u0076es":[[0,1]],"moves":`, 1),
			strings.Replace(string(wire), `"session_id":`, `"session_id":null,"session_id":`, 1),
			strings.Replace(string(wire), `"difficulty":`, `"difficulty":3,"difficulty":`, 1),
			strings.Replace(string(wire), `"difficulty":2`, `"difficulty":null`, 1),
			strings.Replace(string(wire), `"session_id":`, `"SESSION_ID":`, 1),
			strings.Replace(string(wire), `"moves":`, `"moves":[], "moves":`, 1),
			prefix + `,"moves":` + string(moves) + `,"optimal":true}`,
			prefix + `,"moves":` + string(moves) + `,"elapsed":180}`,
			prefix + `,"moves":` + string(moves) + `,"score":3}`,
		} {
			hanoiRawReject(t, p, "/finish", raw, want)
		}
		time.Sleep(61 * time.Second)
		for _, first := range []string{"null", "[]", "[0,2,0]", "[0]", "[null,2]", "[0,null]", `["0",2]`, "[0,2.5]", "[-1,2]", "[0,3]", "[0,0]", "[1,2]"} {
			hanoiRawReject(t, p, "/finish", strings.Replace(string(wire), "[0,2]", first, 1), want)
		}
		for _, invalid := range []hanoi.Moves{
			round.Moves[:30],
			append(hanoi.Moves{{0, 1}, {0, 1}}, round.Moves...),
			append(slices.Repeat(hanoi.Moves{{0, 1}, {1, 0}}, 241), round.Moves...),
		} {
			body["moves"] = invalid
			assert.Equal(t, want, p.fails(http.MethodPost, hanoiPath+"/finish", body))
		}
		body["difficulty"], body["moves"] = 1, rounds[0].Moves
		assert.Equal(t, want, p.fails(http.MethodPost, hanoiPath+"/finish", body))
		body["difficulty"], body["moves"] = 2, round.Moves
		assert.Zero(t, p.balance())
		assert.NotNil(t, p.ok(http.MethodGet, hanoiPath+"/state", nil)["session"])
		assert.EqualValues(t, 1, p.ok(http.MethodPost, hanoiPath+"/finish", body)["reward"])
		body["moves"] = round.Moves[:30]
		assert.Equal(t, want, p.fails(http.MethodPost, hanoiPath+"/finish", body))
	})
}

func TestHanoiMoveLimitAndSettledReplay(t *testing.T) {
	env, rounds := hanoiEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		body := rounds[2].start(p)
		loops := slices.Repeat(hanoi.Moves{{0, 1}, {1, 0}}, 239)
		tail := append(loops, rounds[2].Moves...)
		moves := append(hanoi.Moves{{0, 1}, {1, 2}, {2, 0}}, tail...)
		require.Len(t, moves, 512)
		invalid := i18n.Translate(i18n.DefaultLang, i18n.MsgGameReplayInvalid)
		time.Sleep(180 * time.Second)
		body["moves"] = append(hanoi.Moves{{0, 1}, {1, 0}, {0, 1}, {1, 0}}, tail...)
		assert.Equal(t, invalid, p.fails(http.MethodPost, hanoiPath+"/finish", body))
		body["moves"] = moves
		result := p.ok(http.MethodPost, hanoiPath+"/finish", body)
		assert.EqualValues(t, 1, result["reward"])
		assert.EqualValues(t, 512, result["detail"].(map[string]any)["moves"])
		// A receipt remains readable after expiry, but even a different valid
		// solution of the same length cannot claim this receipt.
		time.Sleep(skillSessionTTL * time.Second)
		other := append(hanoi.Moves{{0, 2}, {2, 1}, {1, 0}}, tail...)
		_, err := hanoi.Replay(2, other)
		require.NoError(t, err)
		for _, changed := range []hanoi.Moves{other, rounds[2].Moves, append(hanoi.Moves{{2, 0}}, moves[1:]...)} {
			body["moves"] = changed
			assert.Equal(t, invalid, p.fails(http.MethodPost, hanoiPath+"/finish", body))
		}
		body["moves"] = moves
		retry := p.ok(http.MethodPost, hanoiPath+"/finish", body)
		// Today’s progress can change if this crosses a local midnight.
		for _, field := range []string{"session_id", "reward", "score", "detail"} {
			assert.Equal(t, result[field], retry[field], field)
		}
		assert.Equal(t, 1.0, p.balance())
	})
}

func TestHanoiMoveRateAtNanosecondBoundary(t *testing.T) {
	env, rounds := hanoiEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		for _, r := range rounds {
			// Always cross a wall-clock second almost immediately after start.
			time.Sleep(time.Until(time.Now().Truncate(time.Second).Add(1900 * time.Millisecond)))
			body := r.start(p)
			time.Sleep(101 * time.Millisecond)
			assert.EqualValues(t, 0, p.ok(http.MethodGet, hanoiPath+"/state", nil)["session"].(map[string]any)["elapsed"])
			wait := time.Duration(len(r.Moves)) * 250 * time.Millisecond
			time.Sleep(wait - 101*time.Millisecond - time.Nanosecond)
			want := i18n.Translate(i18n.DefaultLang, i18n.MsgGameReplayInvalid)
			assert.Equal(t, want, p.fails(http.MethodPost, hanoiPath+"/finish", body))
			time.Sleep(time.Nanosecond)
			result := p.ok(http.MethodPost, hanoiPath+"/finish", body)
			assert.EqualValues(t, r.Difficulty, result["score"])
			assert.Equal(t, map[string]any{
				"difficulty": float64(r.Difficulty), "disks": float64(r.Difficulty + 3), "won": true,
				"minimum_moves": []float64{15, 31, 63}[r.Difficulty-1], "moves": float64(len(r.Moves)), "optimal": r.Optimal,
			}, result["detail"])
			assert.Zero(t, result["reward"])
		}
		assert.Zero(t, p.balance())
	})
}

func TestHanoiMissingExpiredAndSuperseded(t *testing.T) {
	env, rounds := hanoiEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p, other := env.player(0, gameTestIpA), env.player(0, gameTestIpB)
		missing := i18n.Translate(i18n.DefaultLang, i18n.MsgGameSessionNotFound)
		body := map[string]any{"session_id": 1, "difficulty": 1, "moves": rounds[0].Moves}
		assert.Equal(t, missing, p.fails(http.MethodPost, hanoiPath+"/finish", body))
		old, err := model.CreateGameSession(p.user.Id, gameHanoi, 42, `{"difficulty":1,"inputs":[2]}`)
		require.NoError(t, err)
		body["session_id"] = old.Id
		time.Sleep(180 * time.Second)
		assert.Nil(t, p.ok(http.MethodGet, hanoiPath+"/state", nil)["session"])
		p.fails(http.MethodPost, hanoiPath+"/finish", body)
		previous := rounds[0].start(p)
		active := rounds[0].start(p)
		time.Sleep(skillSessionTTL * time.Second)
		assert.Equal(t, missing, p.fails(http.MethodPost, hanoiPath+"/finish", previous))
		assert.Equal(t, missing, other.fails(http.MethodPost, hanoiPath+"/finish", active))
		assert.Nil(t, other.ok(http.MethodGet, hanoiPath+"/state", nil)["session"])
		result := p.ok(http.MethodPost, hanoiPath+"/finish", active)
		assert.EqualValues(t, 90, result["progress"].(map[string]any)["seconds_today"])
		expired := rounds[2].start(p)
		time.Sleep(skillSessionTTL * time.Second)
		assert.NotNil(t, p.ok(http.MethodGet, hanoiPath+"/state", nil)["session"])
		time.Sleep(time.Nanosecond)
		assert.Nil(t, p.ok(http.MethodGet, hanoiPath+"/state", nil)["session"])
		assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameSessionExpired), p.fails(http.MethodPost, hanoiPath+"/finish", expired))
		assert.Zero(t, p.balance())
	})
}

func TestHanoiRewardsOnlyCompletedSeconds(t *testing.T) {
	env, rounds := hanoiEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		time.Sleep(900 * time.Millisecond)
		body := rounds[2].start(p)
		time.Sleep(180*time.Second - time.Nanosecond)
		result := p.ok(http.MethodPost, hanoiPath+"/finish", body)
		assert.Zero(t, result["reward"])
		assert.Equal(t, model.GameRewardLimitedByTime, result["limited_by"])
		progress := result["progress"].(map[string]any)
		assert.EqualValues(t, 179, progress["seconds_today"])
		assert.EqualValues(t, 1, progress["pending_reward"])
		time.Sleep(time.Second)
		assert.Equal(t, result, p.ok(http.MethodPost, hanoiPath+"/finish", body))
		next := rounds[3].start(p)
		time.Sleep(600 * time.Second)
		paid := p.ok(http.MethodPost, hanoiPath+"/finish", next)
		assert.EqualValues(t, 1, paid["reward"])
		assert.EqualValues(t, 179+186, paid["progress"].(map[string]any)["seconds_today"])
		assert.Equal(t, false, paid["detail"].(map[string]any)["optimal"])
		last := rounds[4].start(p)
		time.Sleep(180 * time.Second)
		assert.Zero(t, p.ok(http.MethodPost, hanoiPath+"/finish", last)["reward"])
		assert.Equal(t, 1.0, p.balance())
	})
}

func TestHanoiConcurrentFinishAndLostResponse(t *testing.T) {
	env, rounds := hanoiEnv(t)
	db, err := env.db.DB()
	require.NoError(t, err)
	db.SetMaxOpenConns(1) // SQLite serializes writes, the HTTP requests still race.
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		time.Sleep(900 * time.Millisecond)
		body := rounds[2].start(p)
		time.Sleep(180 * time.Second)
		var requests [2]string
		for i := range requests {
			body["moves"] = rounds[2+i].Moves
			raw, err := common.Marshal(body)
			require.NoError(t, err)
			requests[i] = string(raw)
		}
		var responses [8]*httptest.ResponseRecorder
		var group sync.WaitGroup
		start := make(chan struct{})
		for i := range responses {
			group.Go(func() {
				<-start
				responses[i] = hanoiRawPost(p, "/finish", requests[i%2])
			})
		}
		close(start)
		group.Wait()
		// Each solution has four identical retries. Exactly one group wins.
		var replies [2]map[string]any
		for i, response := range responses {
			require.Equal(t, http.StatusOK, response.Code)
			var reply map[string]any
			require.NoError(t, common.Unmarshal(response.Body.Bytes(), &reply))
			if i < 2 {
				replies[i] = reply
			} else {
				require.Equal(t, replies[i%2], reply)
			}
		}
		winner := 0
		if replies[1]["success"] == true {
			winner = 1
		}
		require.Equal(t, true, replies[winner]["success"])
		assert.Equal(t, false, replies[1-winner]["success"])
		assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameReplayInvalid), replies[1-winner]["message"])
		body["moves"] = rounds[2+winner].Moves
		result := replies[winner]["data"].(map[string]any)
		assert.Equal(t, winner == 0, result["detail"].(map[string]any)["optimal"])
		assert.EqualValues(t, 1, result["reward"])
		progress := result["progress"].(map[string]any)
		assert.EqualValues(t, 1, progress["plays_today"])
		assert.EqualValues(t, 1, progress["rewards_today"])
		assert.EqualValues(t, 180, progress["seconds_today"])
		assert.Nil(t, p.ok(http.MethodGet, hanoiPath+"/state", nil)["session"])
		assert.Equal(t, result, p.ok(http.MethodPost, hanoiPath+"/finish", body))
		assert.Equal(t, 1.0, p.balance())
		var logs []model.GameCoinLog
		require.NoError(t, env.db.Where("user_id = ? AND type = ?", p.user.Id, model.GameCoinLogTypeGameReward).Find(&logs).Error)
		require.Len(t, logs, 1)
		assert.Equal(t, fmt.Sprint(body["session_id"]), logs[0].RefId)
		assert.Equal(t, "hanoi", logs[0].Remark)
		assert.Equal(t, 1.0, coinsOf(t, logs[0].Amount))
	})
}
