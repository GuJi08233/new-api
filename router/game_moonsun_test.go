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
	"bytes"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"testing"
	"testing/synctest"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/moonsun"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-contrib/sessions"
	"github.com/gin-contrib/sessions/cookie"
	"github.com/gin-gonic/gin"
	"github.com/glebarez/sqlite"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

func TestGameMoonsunRoutesRequireLogin(t *testing.T) {
	require.NoError(t, i18n.Init())
	engine := gin.New()
	engine.Use(sessions.Sessions("session", cookie.NewStore([]byte("moonsun-test-cookie"))))
	SetApiRouter(engine)
	for _, route := range []struct{ method, path string }{
		{http.MethodGet, ""}, {http.MethodPost, "/start"}, {http.MethodGet, "/state"},
		{http.MethodPost, "/submit"}, {http.MethodPost, "/finish"},
	} {
		req := httptest.NewRequest(route.method, "/api/game/moonsun"+route.path, nil)
		rec := httptest.NewRecorder()
		engine.ServeHTTP(rec, req)
		assert.Equal(t, http.StatusUnauthorized, rec.Code, route.path)
	}
}

func TestGameMoonsunRoundTrip(t *testing.T) {
	require.NoError(t, i18n.Init())
	db, err := gorm.Open(sqlite.Open(filepath.Join(t.TempDir(), "game.db")), &gorm.Config{})
	require.NoError(t, err)
	sqlDB, err := db.DB()
	require.NoError(t, err)
	oldDB, oldLog, oldRedis := model.DB, model.LOG_DB, common.RedisEnabled
	oldSetting := operation_setting.GetGameSetting()
	t.Cleanup(func() {
		model.DB, model.LOG_DB, common.RedisEnabled = oldDB, oldLog, oldRedis
		operation_setting.SetGameSettingForTest(oldSetting)
		require.NoError(t, sqlDB.Close())
	})
	model.DB, model.LOG_DB, common.RedisEnabled = db, db, false
	require.NoError(t, db.AutoMigrate(&model.User{}, &model.SecurityFlow{}, &model.GameSession{}, &model.GameRewardDay{}, &model.GameRewardIpDay{}, &model.GameCoinAccount{}, &model.GameCoinLog{}, &model.Log{}))
	setting := operation_setting.DefaultGameSettingForTest()
	setting.Enabled, setting.Moonsun.Enabled, setting.PlayTurnstileEnabled = true, true, false
	operation_setting.SetGameSettingForTest(setting)
	user := model.User{Id: 125, Username: "luna", Role: common.RoleCommonUser, Status: common.UserStatusEnabled}
	require.NoError(t, db.Create(&user).Error)
	engine := gin.New()
	engine.Use(sessions.Sessions("session", cookie.NewStore([]byte("moonsun-test-cookie"))))
	SetApiRouter(engine)
	synctest.Test(t, func(t *testing.T) {
		engine.GET("/login", func(c *gin.Context) {
			sid, err := model.CreateSecurityFlow(model.SecurityFlow{UserID: user.Id, Version: user.AuthVersion, Kind: "session", ExpiresAt: time.Now().Add(time.Hour).Unix()})
			require.NoError(t, err)
			session := sessions.Default(c)
			session.Set("id", user.Id)
			session.Set("username", user.Username)
			session.Set("auth_version", user.AuthVersion)
			session.Set("security_session", model.SecurityTokenHash(sid))
			require.NoError(t, session.Save())
		})
		login := httptest.NewRecorder()
		engine.ServeHTTP(login, httptest.NewRequest(http.MethodGet, "/login", nil))
		cookies := login.Result().Cookies()
		require.NotEmpty(t, cookies)
		call := func(method, path string, body any) map[string]any {
			t.Helper()
			buf, err := common.Marshal(body)
			require.NoError(t, err)
			req := httptest.NewRequest(method, "/api/game/moonsun"+path, bytes.NewReader(buf))
			for _, c := range cookies {
				req.AddCookie(c)
			}
			req.Header.Set("Content-Type", "application/json")
			req.Header.Set("New-Api-User", "125")
			res := httptest.NewRecorder()
			engine.ServeHTTP(res, req)
			require.Equal(t, http.StatusOK, res.Code, res.Body.String())
			var reply struct {
				Success bool
				Data    map[string]any
			}
			require.NoError(t, common.Unmarshal(res.Body.Bytes(), &reply))
			require.True(t, reply.Success, res.Body.String())
			return reply.Data
		}
		assert.Equal(t, "moonsun", call(http.MethodGet, "", nil)["key"])
		view := call(http.MethodPost, "/start", map[string]int{"level": 2})
		assert.Equal(t, view, call(http.MethodGet, "/state", nil)["session"])
		s, err := model.GetLatestGameSession(user.Id, "moonsun")
		require.NoError(t, err)
		require.NotNil(t, s)
		_, edges, err := moonsun.Generate(2, uint32(s.Seed))
		require.NoError(t, err)
		body := map[string]any{"session_id": s.Id, "hEdges": edges.HEdges, "vEdges": edges.VEdges}
		time.Sleep(180 * time.Second)
		receipt := call(http.MethodPost, "/submit", body)
		assert.EqualValues(t, 1, receipt["reward"])
		assert.Equal(t, receipt, call(http.MethodPost, "/finish", body))
		assert.Nil(t, call(http.MethodGet, "/state", nil)["session"])
	})
}
