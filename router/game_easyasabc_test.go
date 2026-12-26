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

func TestGameEasyAsABCRoutesRequireLogin(t *testing.T) {
	require.NoError(t, i18n.Init())
	engine := gin.New()
	engine.Use(sessions.Sessions("session", cookie.NewStore([]byte("easyasabc-test-cookie"))))
	SetApiRouter(engine)
	registered := make(map[string]bool)
	for _, route := range engine.Routes() {
		registered[route.Method+" "+route.Path] = true
	}
	for _, route := range []struct {
		method string
		path   string
	}{
		{http.MethodGet, ""},
		{http.MethodGet, "/state"},
		{http.MethodPost, "/start"},
		{http.MethodPost, "/submit"},
		{http.MethodPost, "/finish"},
	} {
		path := "/api/game/easyasabc" + route.path
		require.True(t, registered[route.method+" "+path], "%s %s", route.method, path)
		req := httptest.NewRequest(route.method, path, nil)
		rec := httptest.NewRecorder()
		engine.ServeHTTP(rec, req)
		assert.Equal(t, http.StatusUnauthorized, rec.Code, route.path)
	}
}
