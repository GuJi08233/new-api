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
	"strings"
	"testing"
	"testing/synctest"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/hotaru"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-contrib/sessions"
	"github.com/gin-contrib/sessions/cookie"
	"github.com/gin-gonic/gin"
	"github.com/glebarez/sqlite"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

func TestGameHotaruRoutesRequireLogin(t *testing.T) {
	require.NoError(t, i18n.Init())
	engine := gin.New()
	engine.Use(sessions.Sessions("session", cookie.NewStore([]byte("hotaru-test-cookie"))))
	SetApiRouter(engine)
	for _, route := range []struct{ method, path string }{
		{http.MethodGet, ""}, {http.MethodPost, "/start"}, {http.MethodGet, "/state"},
		{http.MethodPost, "/submit"}, {http.MethodPost, "/finish"},
	} {
		req := httptest.NewRequest(route.method, "/api/game/hotaru"+route.path, nil)
		rec := httptest.NewRecorder()
		engine.ServeHTTP(rec, req)
		assert.Equal(t, http.StatusUnauthorized, rec.Code, route.path)
	}
}

func TestGameHotaruRoundTrip(t *testing.T) {
	require.NoError(t, i18n.Init())
	db, err := gorm.Open(sqlite.Open(":memory:"), &gorm.Config{})
	require.NoError(t, err)
	sqlDB, err := db.DB()
	require.NoError(t, err)
	sqlDB.SetMaxOpenConns(1)
	oldDB, oldLog, redis := model.DB, model.LOG_DB, common.RedisEnabled
	oldSetting := operation_setting.GetGameSetting()
	t.Cleanup(func() {
		model.DB, model.LOG_DB, common.RedisEnabled = oldDB, oldLog, redis
		operation_setting.SetGameSettingForTest(oldSetting)
		require.NoError(t, sqlDB.Close())
	})
	model.DB, model.LOG_DB, common.RedisEnabled = db, db, false
	setting := operation_setting.DefaultGameSettingForTest()
	setting.Enabled, setting.Hotaru.Enabled, setting.PlayTurnstileEnabled = true, true, false
	operation_setting.SetGameSettingForTest(setting)
	require.NoError(t, db.AutoMigrate(&model.User{}, &model.SecurityFlow{}, &model.Log{}, &model.GameCoinAccount{}, &model.GameCoinLog{}, &model.GameSession{}, &model.GameRewardDay{}, &model.GameRewardIpDay{}))
	user := model.User{Id: 130, Username: "hotaru-player", Status: common.UserStatusEnabled, Role: common.RoleCommonUser}
	require.NoError(t, db.Create(&user).Error)
	engine := gin.New()
	engine.Use(sessions.Sessions("session", cookie.NewStore([]byte("hotaru-test-cookie"))))
	// Seed a test identity in the session before the real API auth chain.
	engine.Use(func(c *gin.Context) {
		s := sessions.Default(c)
		s.Set("id", user.Id)
		s.Set("username", user.Username)
		s.Set("auth_version", user.AuthVersion)
		s.Set("security_session", strings.Repeat("a", 64))
	})
	SetApiRouter(engine)
	synctest.Test(t, func(t *testing.T) {
		require.NoError(t, db.Create(&model.SecurityFlow{ID: strings.Repeat("a", 64), UserID: user.Id, Version: user.AuthVersion, Kind: "session", ExpiresAt: time.Now().Add(time.Hour).Unix()}).Error)
		call := func(path string, body any) map[string]any {
			t.Helper()
			method := http.MethodGet
			var payload []byte
			if body != nil {
				method = http.MethodPost
				data, err := common.Marshal(body)
				require.NoError(t, err)
				payload = data
			}
			req := httptest.NewRequest(method, "/api/game/hotaru"+path, bytes.NewReader(payload))
			req.Header.Set("Content-Type", "application/json")
			req.Header.Set("New-Api-User", "130")
			rec := httptest.NewRecorder()
			engine.ServeHTTP(rec, req)
			require.Equal(t, http.StatusOK, rec.Code, rec.Body.String())
			var response struct {
				Success bool           `json:"success"`
				Data    map[string]any `json:"data"`
			}
			require.NoError(t, common.Unmarshal(rec.Body.Bytes(), &response))
			require.True(t, response.Success, rec.Body.String())
			return response.Data
		}
		assert.Equal(t, "hotaru", call("", nil)["key"])
		start := call("/start", map[string]int{"level": 2})
		assert.Equal(t, start, call("/state", nil)["session"])
		session, err := model.GetLatestGameSession(user.Id, "hotaru")
		require.NoError(t, err)
		require.NotNil(t, session)
		_, solution, err := hotaru.Generate(2, uint32(session.Seed))
		require.NoError(t, err)
		time.Sleep(180 * time.Second)
		answer := gin.H{"session_id": session.Id, "hEdges": solution.HEdges, "vEdges": solution.VEdges}
		receipt := call("/submit", answer)
		assert.EqualValues(t, 1, receipt["reward"])
		assert.Equal(t, receipt, call("/finish", answer))
		assert.Nil(t, call("/state", nil)["session"])
	})
}
