package controller

import (
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"testing"
	"testing/synctest"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/akari"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const akariPath = "/api/game/akari"

func akariEnv(t *testing.T) *gameTestEnv {
	t.Helper()
	require.NoError(t, i18n.Init())
	return newGameTestEnv(t, gameSetting(func(s *operation_setting.GameSetting) { s.Akari.Enabled = true }))
}

func akariRaw(t *testing.T, p *gamePlayer, path, raw string) map[string]any {
	t.Helper()
	request := httptest.NewRequest(http.MethodPost, akariPath+path, strings.NewReader(raw))
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("New-Api-User", strconv.Itoa(p.user.Id))
	request.Header.Set("X-Forwarded-For", p.ip)
	for _, cookie := range p.cookies {
		request.AddCookie(cookie)
	}
	recorder := httptest.NewRecorder()
	p.env.router.ServeHTTP(recorder, request)
	var response map[string]any
	require.NoError(t, common.Unmarshal(recorder.Body.Bytes(), &response), recorder.Body.String())
	return response
}

func akariRejectRaw(t *testing.T, p *gamePlayer, path, raw string) {
	t.Helper()
	response := akariRaw(t, p, path, raw)
	assert.Equal(t, false, response["success"])
	assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameReplayInvalid), response["message"])
}

func TestGameAkariPublicPuzzleDoesNotLeakWitness(t *testing.T) {
	env := akariEnv(t)
	p := env.player(0, gameTestIpA)
	info := p.ok(http.MethodGet, akariPath, nil)
	assert.Len(t, info["levels"], 3)
	assert.EqualValues(t, 180, info["rule"].(map[string]any)["min_seconds_per_coin"])
	start := p.ok(http.MethodPost, akariPath+"/start", map[string]int{"level": 2})
	session, err := model.GetPlayingGameSession(p.user.Id, gameAkari)
	require.NoError(t, err)
	require.NotNil(t, session)
	var stored map[string]any
	require.NoError(t, common.UnmarshalJsonStr(session.State, &stored))
	assert.NotContains(t, stored, "seed")
	assert.NotContains(t, stored, "solution")
	assert.EqualValues(t, session.Id, start["session_id"])
	assert.EqualValues(t, 2, start["level"])
	assert.EqualValues(t, 8, start["size"])
	assert.NotNil(t, start["walls"])
	state := p.ok(http.MethodGet, akariPath+"/state", nil)
	assert.Equal(t, start, state["session"])
}

func TestGameAkariRejectsMalformedAndAcceptsGeneratedSolution(t *testing.T) {
	env := akariEnv(t)
	synctest.Test(t, func(t *testing.T) {
		p := env.player(0, gameTestIpA)
		for _, body := range []map[string]any{
			nil,
			{"level": 0},
			{"level": 4},
			{"level": 1.5},
			{"level": "1"},
			{"level": 1, "seed": 1},
		} {
			assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgInvalidParams), p.fails(http.MethodPost, akariPath+"/start", body))
		}
		start := p.ok(http.MethodPost, akariPath+"/start", map[string]int{"level": 1})
		session, err := model.GetPlayingGameSession(p.user.Id, gameAkari)
		require.NoError(t, err)
		_, witness, err := akari.Generate(1, uint32(session.Seed))
		require.NoError(t, err)
		assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameReplayInvalid), p.fails(http.MethodPost, akariPath+"/finish", map[string]any{"session_id": start["session_id"], "bulbs": witness}))
		time.Sleep(time.Second)
		result := p.ok(http.MethodPost, akariPath+"/submit", map[string]any{"session_id": start["session_id"], "bulbs": witness})
		assert.EqualValues(t, 1, result["score"])
		assert.Equal(t, result, p.ok(http.MethodPost, akariPath+"/finish", map[string]any{"session_id": start["session_id"], "bulbs": witness}))
		coordinates := make([][]int, 0)
		for index, value := range witness {
			if value == 1 {
				coordinates = append(coordinates, []int{index / 7, index % 7})
			}
		}
		assert.Equal(t, result, p.ok(http.MethodPost, akariPath+"/submit", map[string]any{"session_id": start["session_id"], "bulbs": coordinates}))
	})
}

func TestGameAkariRejectsAmbiguousCoordinateTokens(t *testing.T) {
	env := akariEnv(t)
	p := env.player(0, gameTestIpA)
	start := p.ok(http.MethodPost, akariPath+"/start", map[string]int{"level": 1})
	id := strconv.FormatInt(int64(start["session_id"].(float64)), 10)
	for _, raw := range []string{
		`{"level":1,"level":1}`,
		`{"level":1}x`,
		`{"level":1,"seed":1}`,
	} {
		response := akariRaw(t, p, "/start", raw)
		assert.Equal(t, false, response["success"])
		assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgInvalidParams), response["message"])
	}
	for _, coordinates := range []string{`[[null,0]]`, `[[0.0,0]]`, `[[-0,0]]`, `[[0,0],[0,0]]`} {
		akariRejectRaw(t, p, "/submit", `{"session_id":`+id+`,"bulbs":`+coordinates+`}`)
	}
	akariRejectRaw(t, p, "/submit", `{"session_id":`+id+`,"bulbs":[],"grid":[]}`)
	akariRejectRaw(t, p, "/submit", `{"session_id":`+id+`,"bulbs":[]}`+" garbage")
}
