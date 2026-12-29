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
	"strconv"
	"strings"
	"testing"
	"testing/synctest"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/regionalyajilin"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-contrib/sessions"
	"github.com/gin-contrib/sessions/cookie"
	"github.com/gin-gonic/gin"
	"github.com/glebarez/sqlite"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

func TestGameRegionalyajilinRoutesRequireLogin(t *testing.T) {
	require.NoError(t, i18n.Init())
	engine := gin.New()
	engine.Use(sessions.Sessions("session", cookie.NewStore([]byte("regionalyajilin-test-cookie"))))
	SetApiRouter(engine)
	for _, route := range []struct{ method, path string }{
		{http.MethodGet, ""}, {http.MethodPost, "/start"}, {http.MethodGet, "/state"},
		{http.MethodPost, "/submit"}, {http.MethodPost, "/finish"},
	} {
		req := httptest.NewRequest(route.method, "/api/game/regionalyajilin"+route.path, nil)
		rec := httptest.NewRecorder()
		engine.ServeHTTP(rec, req)
		assert.Equal(t, http.StatusUnauthorized, rec.Code, route.path)
	}
}

func TestGameRegionalyajilinRoundTrip(t *testing.T) {
	require.NoError(t, i18n.Init())
	db, err := gorm.Open(sqlite.Open(filepath.Join(t.TempDir(), "game.db")), &gorm.Config{})
	require.NoError(t, err)
	conn, err := db.DB()
	require.NoError(t, err)
	previous, logs, redis := model.DB, model.LOG_DB, common.RedisEnabled
	old := operation_setting.GetGameSetting()
	t.Cleanup(func() {
		model.DB, model.LOG_DB, common.RedisEnabled = previous, logs, redis
		operation_setting.SetGameSettingForTest(old)
		require.NoError(t, conn.Close())
	})
	model.DB, model.LOG_DB, common.RedisEnabled = db, db, false
	setting := operation_setting.DefaultGameSettingForTest()
	setting.Enabled, setting.Regionalyajilin.Enabled, setting.PlayTurnstileEnabled = true, true, false
	operation_setting.SetGameSettingForTest(setting)
	require.NoError(t, db.AutoMigrate(&model.User{}, &model.SecurityFlow{}, &model.GameSession{}, &model.GameCoinLog{}, &model.GameCoinAccount{}, &model.GameRewardDay{}, &model.GameRewardIpDay{}))
	player := model.User{Id: 130, Username: "puzzle130", Role: common.RoleCommonUser, Status: common.UserStatusEnabled}
	require.NoError(t, db.Create(&player).Error)
	flow := model.SecurityFlow{ID: strings.Repeat("d", 64), Kind: "session", UserID: player.Id, Version: player.AuthVersion, ExpiresAt: 1 << 40}
	require.NoError(t, db.Create(&flow).Error)
	engine := gin.New()
	engine.Use(sessions.Sessions("session", cookie.NewStore([]byte("regionalyajilin-test-cookie"))))
	engine.Use(func(c *gin.Context) {
		session := sessions.Default(c)
		session.Set("username", player.Username)
		session.Set("id", player.Id)
		session.Set("auth_version", player.AuthVersion)
		session.Set("security_session", flow.ID)
		c.Next()
	})
	SetApiRouter(engine)
	synctest.Test(t, func(t *testing.T) {
		call := func(method, path string, body any) map[string]any {
			t.Helper()
			data, err := common.Marshal(body)
			require.NoError(t, err)
			req := httptest.NewRequest(method, "/api/game/regionalyajilin"+path, bytes.NewReader(data))
			req.Header.Set("Content-Type", "application/json")
			req.Header.Set("New-Api-User", strconv.Itoa(player.Id))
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
		assert.Equal(t, "regionalyajilin", call(http.MethodGet, "", nil)["key"])
		board := call(http.MethodPost, "/start", map[string]int{"level": 2})
		assert.Equal(t, board, call(http.MethodGet, "/state", nil)["session"])
		round, err := model.GetLatestGameSession(player.Id, "regionalyajilin")
		require.NoError(t, err)
		require.NotNil(t, round)
		_, grid, err := regionalyajilin.Generate(2, uint32(round.Seed))
		require.NoError(t, err)
		time.Sleep(180 * time.Second)
		submission := gin.H{"session_id": board["session_id"], "size": 6, "shaded": grid.Shaded, "hEdges": grid.HEdges, "vEdges": grid.VEdges}
		receipt := call(http.MethodPost, "/submit", submission)
		assert.EqualValues(t, 1, receipt["reward"])
		assert.Equal(t, receipt, call(http.MethodPost, "/finish", submission))
		assert.Nil(t, call(http.MethodGet, "/state", nil)["session"])
	})
}
