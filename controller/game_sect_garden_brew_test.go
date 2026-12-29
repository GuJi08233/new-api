package controller

import (
	"bytes"
	"net/http"
	"net/http/httptest"
	"strconv"
	"testing"
	"testing/synctest"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func gardenBrewFailsRaw(t *testing.T, player *gamePlayer, raw string) {
	t.Helper()
	request := httptest.NewRequest(http.MethodPost, gardenWardPath, bytes.NewReader([]byte(raw)))
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("New-Api-User", strconv.Itoa(player.user.Id))
	request.Header.Set("X-Forwarded-For", player.ip)
	for _, cookie := range player.cookies {
		request.AddCookie(cookie)
	}
	recorder := httptest.NewRecorder()
	player.env.router.ServeHTTP(recorder, request)
	var response map[string]any
	require.NoError(t, common.Unmarshal(recorder.Body.Bytes(), &response), recorder.Body.String())
	require.Equal(t, false, response["success"], recorder.Body.String())
}

func TestSectGardenBrewStrictReplayAndNoTargetLeak(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		foundTestSect(t, player)
		view := player.ok(http.MethodGet, "/api/game/wendao/sect/outpost", nil)
		brew := view["sect"].(map[string]any)["garden_brew"].(map[string]any)
		require.NotContains(t, brew, "target")
		require.Len(t, brew["ingredients"], 3)
		request := map[string]any{
			"action": "garden_brew", "type": "garden_brew", "expected_day": brew["day"],
			"request_id": "brew-1", "ratios": []int{3, 3, 4},
		}
		response := player.call(http.MethodPost, gardenWardPath, request)
		require.Equal(t, true, response["success"])
		first := response["data"].(map[string]any)
		result := first["garden_brew_result"].(map[string]any)
		// 首猜也可能正好命中，只有此时才应揭晓配比。
		attempts := result["attempts"].([]any)
		require.Len(t, attempts, 1)
		attempt := attempts[0].(map[string]any)
		hit := attempt["fit"] == float64(100)
		assert.Equal(t, hit, result["solved"])
		assert.Equal(t, hit, result["done"])
		if hit {
			assert.Equal(t, []any{float64(3), float64(3), float64(4)}, result["target"])
		} else {
			assert.NotContains(t, result, "target")
		}
		assert.NotContains(t, result, "seed")
		replay := player.ok(http.MethodPost, gardenWardPath, request)
		assert.Equal(t, true, replay["replayed"])
		assert.Equal(t, result, replay["garden_brew_result"])

		for _, raw := range []string{
			`{"action":"garden_brew","expected_day":"2000-01-01","request_id":"dup","ratios":[3,3,4],"ratios":[3,3,4]}`,
			`{"action":"garden_brew","expected_day":"2000-01-01","request_id":"extra","ratios":[3,3,4],"unknown":1}`,
			`{"action":"garden_brew","expected_day":"2000-01-01","request_id":"tail","ratios":[3,3,4]} {}`,
			`{"action":null,"expected_day":"2000-01-01","request_id":"null-action","ratios":[3,3,4]}`,
			`{"action":"garden_brew","expected_day":"2000-01-01","request_id":"null-ratio","ratios":[3,null,4]}`,
			`{"action":"garden_brew","expected_day":"2000-01-01","request_id":"range","ratios":[3,3,9]}`,
		} {
			gardenBrewFailsRaw(t, player, raw)
		}
	})
}
