/*
Copyright (C) 2025 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as published by
the Free Software Foundation, either version 3 of the License, or
(at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program.  If not, see <https://www.gnu.org/licenses/>.
*/

package controller

import (
	"bytes"
	"net/http"
	"net/http/httptest"
	"strconv"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/stretchr/testify/require"
)

func sendWendaoRulesRequest(t *testing.T, player *gamePlayer, etag string) *httptest.ResponseRecorder {
	t.Helper()
	request := httptest.NewRequest(http.MethodGet, "/api/game/wendao", bytes.NewReader(nil))
	request.Header.Set("New-Api-User", strconv.Itoa(player.user.Id))
	request.Header.Set("X-Forwarded-For", player.ip)
	for _, cookie := range player.cookies {
		request.AddCookie(cookie)
	}
	if etag != "" {
		request.Header.Set("If-None-Match", etag)
	}
	recorder := httptest.NewRecorder()
	player.env.router.ServeHTTP(recorder, request)
	return recorder
}

func TestWendaoRulesCache(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	player := env.player(0, gameTestIpA)

	first := player.send(http.MethodGet, "/api/game/wendao", nil)
	require.Equal(t, http.StatusOK, first.Code)
	etag := first.Header().Get("ETag")
	require.NotEmpty(t, etag)
	require.Equal(t, "private, max-age=0, must-revalidate", first.Header().Get("Cache-Control"))
	var response map[string]any
	require.NoError(t, common.Unmarshal(first.Body.Bytes(), &response))
	require.Equal(t, true, response["success"])
	data := response["data"].(map[string]any)
	require.Contains(t, data, "abyss")
	require.Contains(t, data, "sect")
	require.Contains(t, data, "journey")
	require.Contains(t, data, "world")
	require.Contains(t, data["abyss"].(map[string]any), "catalog")
	require.Contains(t, data["abyss"].(map[string]any), "progress")
	require.Contains(t, data["sect"].(map[string]any), "tournament")
	require.Contains(t, data["sect"].(map[string]any), "progress")
	require.Contains(t, data, "balance")
	require.Contains(t, data, "server_time")

	matched := sendWendaoRulesRequest(t, player, etag)
	require.Equal(t, http.StatusNotModified, matched.Code)
	require.Empty(t, matched.Body.Bytes())
	require.Equal(t, etag, matched.Header().Get("ETag"))
	require.Equal(t, "private, max-age=0, must-revalidate", matched.Header().Get("Cache-Control"))

	unmatched := sendWendaoRulesRequest(t, player, `"different"`)
	require.Equal(t, http.StatusOK, unmatched.Code)
	require.NotEmpty(t, unmatched.Body.Bytes())
	require.Equal(t, etag, unmatched.Header().Get("ETag"))
	var unmatchedResponse map[string]any
	require.NoError(t, common.Unmarshal(unmatched.Body.Bytes(), &unmatchedResponse))
	unmatchedData := unmatchedResponse["data"].(map[string]any)
	require.Contains(t, unmatchedData["abyss"].(map[string]any), "catalog")
	require.Contains(t, unmatchedData["sect"].(map[string]any), "tournament")
}
