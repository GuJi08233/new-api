// Copyright (C) 2025 QuantumNous
//
// This program is free software: you can redistribute it and/or modify
// it under the terms of the GNU Affero General Public License as published by
// the Free Software Foundation, either version 3 of the License, or
// (at your option) any later version.
//
// This program is distributed in the hope that it will be useful,
// but WITHOUT ANY WARRANTY; without even the implied warranty of
// MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
// GNU Affero General Public License for more details.

package router

import (
	"bytes"
	"path/filepath"
	"strconv"
	"strings"
	"testing/synctest"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/pentominous"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/glebarez/sqlite"
	"gorm.io/gorm"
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

func TestGamePentominousRoutesRequireLogin(t *testing.T) {
	require.NoError(t, i18n.Init())
	engine := gin.New()
	engine.Use(sessions.Sessions("session", cookie.NewStore([]byte("pentominous-test-cookie"))))
	SetApiRouter(engine)
	for _, route := range []struct{ method, path string }{
		{http.MethodGet, ""}, {http.MethodPost, "/start"}, {http.MethodGet, "/state"},
		{http.MethodPost, "/submit"}, {http.MethodPost, "/finish"},
	} {
		req := httptest.NewRequest(route.method, "/api/game/pentominous"+route.path, nil)
		rec := httptest.NewRecorder()
		engine.ServeHTTP(rec, req)
		assert.Equal(t, http.StatusUnauthorized, rec.Code, route.path)
	}
}

func TestGamePentominousRoundTrip(t *testing.T) {
	require.NoError(t, i18n.Init())
	db, err := gorm.Open(sqlite.Open(filepath.Join(t.TempDir(), "pentominous.db")), &gorm.Config{})
	require.NoError(t, err)
	previousDB, logs, redis := model.DB, model.LOG_DB, common.RedisEnabled
	model.DB, model.LOG_DB, common.RedisEnabled = db, db, false
	previous := operation_setting.GetGameSetting()
	setting := operation_setting.DefaultGameSettingForTest()
	setting.Enabled, setting.Pentominous.Enabled, setting.PlayTurnstileEnabled = true, true, false
	operation_setting.SetGameSettingForTest(setting)
	t.Cleanup(func() {
		operation_setting.SetGameSettingForTest(previous)
		model.DB, model.LOG_DB, common.RedisEnabled = previousDB, logs, redis
		sqlDB, err := db.DB()
		require.NoError(t, err)
		require.NoError(t, sqlDB.Close())
	})
	require.NoError(t, db.AutoMigrate(&model.User{}, &model.SecurityFlow{}, &model.GameCoinAccount{}, &model.GameCoinLog{}, &model.GameRewardDay{}, &model.GameRewardIpDay{}, &model.GameSession{}, &model.Log{}))
	user := model.User{Username: "pentominous-player", Role: common.RoleCommonUser, Status: common.UserStatusEnabled}
	require.NoError(t, db.Create(&user).Error)
	engine := gin.New()
	engine.Use(sessions.Sessions("session", cookie.NewStore([]byte("pentominous-test-cookie"))))
	// Bind a test login to the real cookie identity lookup and UserAuth.
	sid := strings.Repeat("a", 64)
	engine.POST("/login", func(c *gin.Context) {
		s := sessions.Default(c)
		s.Set("id", user.Id)
		s.Set("username", user.Username)
		s.Set("auth_version", user.AuthVersion)
		s.Set("security_session", sid)
		require.NoError(t, s.Save())
	})
	SetApiRouter(engine)
	synctest.Test(t, func(t *testing.T) {
		require.NoError(t, db.Create(&model.SecurityFlow{ID: sid, UserID: user.Id, Kind: "session", Version: user.AuthVersion, ExpiresAt: time.Now().Add(time.Hour).Unix()}).Error)
		login := httptest.NewRecorder()
		engine.ServeHTTP(login, httptest.NewRequest(http.MethodPost, "/login", nil))
		call := func(method, path string, body any) map[string]any {
			raw, err := common.Marshal(body)
			require.NoError(t, err)
			req := httptest.NewRequest(method, "/api/game/pentominous"+path, bytes.NewReader(raw))
			req.Header.Set("New-Api-User", strconv.Itoa(user.Id))
			req.Header.Set("Content-Type", "application/json")
			for _, c := range login.Result().Cookies() {
				req.AddCookie(c)
			}
			rec := httptest.NewRecorder()
			engine.ServeHTTP(rec, req)
			require.Equal(t, http.StatusOK, rec.Code, rec.Body.String())
			assert.Equal(t, "no-store", rec.Header().Get("Cache-Control"))
			var res struct {
				Success bool           `json:"success"`
				Data    map[string]any `json:"data"`
			}
			require.NoError(t, common.Unmarshal(rec.Body.Bytes(), &res))
			require.True(t, res.Success, rec.Body.String())
			for _, field := range []string{"solution", "seed", "detail"} {
				assert.NotContains(t, res.Data, field)
			}
			return res.Data
		}
		assert.Equal(t, "pentominous", call(http.MethodGet, "", nil)["key"])
		board := call(http.MethodPost, "/start", gin.H{"level": 3})
		assert.Equal(t, board, call(http.MethodGet, "/state", nil)["session"])
		session, err := model.GetLatestGameSession(user.Id, "pentominous")
		require.NoError(t, err)
		require.NotNil(t, session)
		_, walls, err := pentominous.Generate(3, uint32(session.Seed))
		require.NoError(t, err)
		time.Sleep(180 * time.Second)
		answer := gin.H{"session_id": session.Id, "hWalls": walls.HWalls, "vWalls": walls.VWalls}
		receipt := call(http.MethodPost, "/submit", answer)
		assert.EqualValues(t, 1, receipt["reward"])
		assert.Equal(t, receipt, call(http.MethodPost, "/finish", answer))
		assert.Nil(t, call(http.MethodGet, "/state", nil)["session"])
	})
}
