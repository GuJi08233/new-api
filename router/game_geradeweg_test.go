/*
Copyright (C) 2025 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

For commercial licensing, please contact support@quantumnous.com
*/

package router

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/QuantumNous/new-api/i18n"
	"github.com/gin-contrib/sessions"
	"github.com/gin-contrib/sessions/cookie"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestGameGeradewegRoutesRequireLogin(t *testing.T) {
	require.NoError(t, i18n.Init())
	engine := gin.New()
	engine.Use(sessions.Sessions("session", cookie.NewStore([]byte("geradeweg-test-cookie"))))
	SetApiRouter(engine)
	for _, route := range []struct{ method, path string }{
		{http.MethodGet, ""}, {http.MethodPost, "/start"}, {http.MethodGet, "/state"},
		{http.MethodPost, "/submit"}, {http.MethodPost, "/finish"},
	} {
		req := httptest.NewRequest(route.method, "/api/game/geradeweg"+route.path, nil)
		rec := httptest.NewRecorder()
		engine.ServeHTTP(rec, req)
		assert.Equal(t, http.StatusUnauthorized, rec.Code, route.path)
	}
}
