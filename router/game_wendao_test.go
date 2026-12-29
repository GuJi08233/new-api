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

func TestWendaoArrayAlignBellChimeSwordStanceFourPalaceRoutesRequireLogin(t *testing.T) {
	require.NoError(t, i18n.Init())
	engine := gin.New()
	engine.Use(sessions.Sessions("session", cookie.NewStore([]byte("array-align-test-cookie"))))
	SetApiRouter(engine)
	for _, route := range []struct {
		method string
		path   string
	}{
		{http.MethodGet, "/api/game/wendao/array-align"},
		{http.MethodPost, "/api/game/wendao/array-align"},
		{http.MethodPost, "/api/game/wendao/array-align/solve"},
		{http.MethodGet, "/api/game/wendao/bell-chime"},
		{http.MethodPost, "/api/game/wendao/bell-chime"},
		{http.MethodPost, "/api/game/wendao/bell-chime/solve"},
		{http.MethodGet, "/api/game/wendao/sword-stance"},
		{http.MethodPost, "/api/game/wendao/sword-stance"},
		{http.MethodPost, "/api/game/wendao/sword-stance/solve"},
		{http.MethodGet, "/api/game/wendao/four-palace"},
		{http.MethodPost, "/api/game/wendao/four-palace"},
		{http.MethodPost, "/api/game/wendao/four-palace/solve"},
		{http.MethodGet, "/api/game/wendao/yin-yang-flip"},
		{http.MethodPost, "/api/game/wendao/yin-yang-flip"},
		{http.MethodPost, "/api/game/wendao/yin-yang-flip/solve"},
		{http.MethodGet, "/api/game/wendao/pill-balance"},
		{http.MethodPost, "/api/game/wendao/pill-balance/probe"},
		{http.MethodPost, "/api/game/wendao/pill-balance/settle"},
		{http.MethodGet, "/api/game/wendao/jade-sort"},
		{http.MethodPost, "/api/game/wendao/jade-sort"},
		{http.MethodPost, "/api/game/wendao/jade-sort/solve"},
		{http.MethodGet, "/api/game/wendao/qi-slide"},
		{http.MethodPost, "/api/game/wendao/qi-slide"},
		{http.MethodPost, "/api/game/wendao/qi-slide/solve"},
		{http.MethodGet, "/api/game/wendao/rune-nonogram"},
		{http.MethodPost, "/api/game/wendao/rune-nonogram"},
		{http.MethodPost, "/api/game/wendao/rune-nonogram/solve"},
		{http.MethodGet, "/api/game/wendao/lantern-hall"},
		{http.MethodPost, "/api/game/wendao/lantern-hall"},
		{http.MethodPost, "/api/game/wendao/lantern-hall/solve"},
		{http.MethodGet, "/api/game/wendao/lotus-balance"},
		{http.MethodPost, "/api/game/wendao/lotus-balance"},
		{http.MethodPost, "/api/game/wendao/lotus-balance/solve"},
		{http.MethodGet, "/api/game/wendao/rune-sum"},
		{http.MethodPost, "/api/game/wendao/rune-sum"},
		{http.MethodPost, "/api/game/wendao/rune-sum/solve"},
		{http.MethodGet, "/api/game/wendao/peak-sight"},
		{http.MethodPost, "/api/game/wendao/peak-sight"},
		{http.MethodPost, "/api/game/wendao/peak-sight/solve"},
	} {
		req := httptest.NewRequest(route.method, route.path, nil)
		rec := httptest.NewRecorder()
		engine.ServeHTTP(rec, req)
		assert.Equal(t, http.StatusUnauthorized, rec.Code, route.path)
	}
}
