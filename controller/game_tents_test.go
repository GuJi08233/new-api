package controller

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"testing/synctest"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/tents"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const tentsPath = "/api/game/tents"

func tentsEnv(t *testing.T) *gameTestEnv {
	t.Helper()
	require.NoError(t, i18n.Init())
	return newGameTestEnv(t, gameSetting(func(s *operation_setting.GameSetting) {
		s.Tents.Enabled = true
	}))
}

func tentsJSONContext(raw string) *gin.Context {
	gin.SetMode(gin.TestMode)
	context, _ := gin.CreateTestContext(httptest.NewRecorder())
	context.Request = httptest.NewRequest("POST", "/", strings.NewReader(raw))
	return context
}

func TestTentsStrictRequestRejectsDuplicateUnknownAndTrailingData(t *testing.T) {
	for _, raw := range []string{
		`{"level":1,"level":1}`,
		`{"level":1,"secret":2}`,
		`{"level":1} {"level":1}`,
		`{"level":null}`,
		`{"level":1.5}`,
		`{"level":-0}`,
	} {
		var level int
		_, ok := decodeTentsFields(tentsJSONContext(raw), map[string]any{"level": &level})
		assert.False(t, ok, raw)
	}
	var level int
	seen, ok := decodeTentsFields(tentsJSONContext(`{"level":2}`), map[string]any{"level": &level})
	require.True(t, ok)
	assert.Equal(t, map[string]bool{"level": true}, seen)
	assert.Equal(t, 2, level)
}

func TestTentsPlacementRejectsOutOfRangeAndDuplicateCoordinates(t *testing.T) {
	for _, raw := range []string{`[[-1,0]]`, `[[6,0]]`, `[[0,6]]`, `[[0,0],[0,0]]`, `[null]`, `[[0]]`} {
		placed, ok := decodeTentsPlacement([]byte(raw), 6)
		assert.False(t, ok, raw)
		assert.Nil(t, placed, raw)
	}
	placed, ok := decodeTentsPlacement([]byte(`[[0,1],[2,3]]`), 6)
	require.True(t, ok)
	assert.Equal(t, []int{1, 15}, placed)
}

func TestTentsElapsedKeepsNanosecondBoundary(t *testing.T) {
	session := &model.GameSession{CreatedAt: 100}
	state := &tentsState{StartedAtNS: time.Unix(100, 999_999_999).UnixNano()}
	now := time.Unix(101, 0)
	assert.Equal(t, time.Nanosecond, tentsElapsed(session, state.StartedAtNS, now))
	assert.False(t, tentsExpired(session, state, now))
}

func TestTentsPublicDTODoesNotExposePrivateFieldsOrDetail(t *testing.T) {
	env := tentsEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		start := player.ok(http.MethodPost, tentsPath+"/start", map[string]int{"level": 1})
		assert.NotContains(t, start, "seed")
		assert.NotContains(t, start, "solution")
		assert.NotContains(t, start, "detail")
		id := int(start["session_id"].(float64))
		session, err := model.GetUserGameSession(player.user.Id, gameTents, id)
		require.NoError(t, err)
		var private map[string]any
		require.NoError(t, common.UnmarshalJsonStr(session.State, &private))
		private["seed"], private["solution"], private["detail"] = session.Seed, []int{1}, "private"
		state, err := common.Marshal(private)
		require.NoError(t, err)
		require.NoError(t, model.DB.Model(session).Update("state", string(state)).Error)
		resumed := player.ok(http.MethodGet, tentsPath+"/state", nil)["session"].(map[string]any)
		assert.NotContains(t, resumed, "seed")
		assert.NotContains(t, resumed, "solution")
		assert.NotContains(t, resumed, "detail")

		_, solution, err := tents.Generate(1, uint32(session.Seed))
		require.NoError(t, err)
		time.Sleep(180 * time.Second)
		body := map[string]any{"session_id": id, "level": 1, "size": 6, "tents": []int{}}
		body["tents"] = tentIndexes(solution)
		for _, path := range []string{"/submit", "/finish"} {
			result := player.ok(http.MethodPost, tentsPath+path, body)
			assert.NotContains(t, result, "detail", path)
			assert.NotContains(t, result, "seed", path)
			assert.NotContains(t, result, "solution", path)
		}
	})
}

func TestTentsConcurrentReplaySettlesOnce(t *testing.T) {
	env := tentsEnv(t)
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		start := player.ok(http.MethodPost, tentsPath+"/start", map[string]int{"level": 2})
		sessionID := int(start["session_id"].(float64))
		session, err := model.GetUserGameSession(player.user.Id, gameTents, sessionID)
		require.NoError(t, err)
		_, solution, err := tents.Generate(2, uint32(session.Seed))
		require.NoError(t, err)
		time.Sleep(180 * time.Second)
		body := map[string]any{
			"session_id": sessionID,
			"level":      2,
			"size":       7,
			"tents":      tentIndexes(solution),
		}
		responses := make(chan map[string]any, 8)
		var group sync.WaitGroup
		for range 8 {
			group.Add(1)
			go func() {
				defer group.Done()
				responses <- player.call(http.MethodPost, tentsPath+"/submit", body)
			}()
		}
		group.Wait()
		close(responses)
		for response := range responses {
			require.Equal(t, true, response["success"], response)
			data := response["data"].(map[string]any)
			assert.NotContains(t, data, "detail")
		}
		assert.Equal(t, 1.0, player.balance())
		wrong := tentIndexes(solution)
		wrong[0] = int(start["trees"].([]any)[0].(float64))
		assert.Equal(t, gameMessage(i18n.MsgGameReplayInvalid), player.fails(http.MethodPost, tentsPath+"/submit", map[string]any{
			"session_id": sessionID,
			"level":      2,
			"size":       7,
			"tents":      wrong,
		}))
	})
}

func tentIndexes(solution []int) []int {
	indices := make([]int, 0)
	for cell, value := range solution {
		if value == 1 {
			indices = append(indices, cell)
		}
	}
	return indices
}
