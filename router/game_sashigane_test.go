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
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
	"testing/synctest"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/sashigane"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-contrib/sessions"
	"github.com/gin-contrib/sessions/cookie"
	"github.com/gin-gonic/gin"
	"github.com/glebarez/sqlite"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

func TestGameSashiganeRoutesRequireLogin(t *testing.T) {
	require.NoError(t, i18n.Init())
	engine := gin.New()
	engine.Use(sessions.Sessions("session", cookie.NewStore([]byte("sashigane-test-cookie"))))
	SetApiRouter(engine)
	for _, route := range []struct{ method, path string }{
		{http.MethodGet, ""}, {http.MethodPost, "/start"}, {http.MethodGet, "/state"},
		{http.MethodPost, "/submit"}, {http.MethodPost, "/finish"},
	} {
		req := httptest.NewRequest(route.method, "/api/game/sashigane"+route.path, nil)
		rec := httptest.NewRecorder()
		engine.ServeHTTP(rec, req)
		assert.Equal(t, http.StatusUnauthorized, rec.Code, route.path)
	}
}

func TestGameSashiganeRoundTrip(t *testing.T) {
	require.NoError(t, i18n.Init())
	db, err := gorm.Open(sqlite.Open(filepath.Join(t.TempDir(), "game.db")), &gorm.Config{})
	require.NoError(t, err)
	sqlDB, err := db.DB()
	require.NoError(t, err)
	defer sqlDB.Close()
	require.NoError(t, db.AutoMigrate(&model.User{}, &model.SecurityFlow{}, &model.Log{}, &model.GameSession{}, &model.GameRewardDay{}, &model.GameRewardIpDay{}, &model.GameCoinAccount{}, &model.GameCoinLog{}))
	previous, logs, redis, settings := model.DB, model.LOG_DB, common.RedisEnabled, operation_setting.GetGameSetting()
	defer func() {
		model.DB, model.LOG_DB, common.RedisEnabled = previous, logs, redis
		operation_setting.SetGameSettingForTest(settings)
	}()
	model.DB, model.LOG_DB, common.RedisEnabled = db, db, false
	config := operation_setting.DefaultGameSettingForTest()
	config.Enabled, config.Sashigane.Enabled, config.PlayTurnstileEnabled = true, true, false
	operation_setting.SetGameSettingForTest(config)
	user := model.User{Id: 12701, Username: "player12701", Role: common.RoleCommonUser, Status: common.UserStatusEnabled}
	require.NoError(t, db.Create(&user).Error)
	// Supply the same session values as a successful login, then go through
	// the real router, cookie identity lookup and per-user middleware.
	sid := strings.Repeat("7", 64)
	require.NoError(t, db.Create(&model.SecurityFlow{ID: sid, Kind: "session", UserID: user.Id, Version: user.AuthVersion, ExpiresAt: time.Now().Add(time.Hour).Unix()}).Error)
	engine := gin.New()
	engine.Use(sessions.Sessions("session", cookie.NewStore([]byte("sashigane-test-cookie"))))
	engine.Use(func(c *gin.Context) {
		session := sessions.Default(c)
		session.Set("id", user.Id)
		session.Set("username", user.Username)
		session.Set("auth_version", user.AuthVersion)
		session.Set("security_session", sid)
	})
	SetApiRouter(engine)
	synctest.Test(t, func(t *testing.T) {
		request := func(method, path string, body any) map[string]any {
			t.Helper()
			data, err := common.Marshal(body)
			require.NoError(t, err)
			req := httptest.NewRequest(method, "/api/game/sashigane"+path, bytes.NewReader(data))
			req.Header.Set("New-Api-User", "12701")
			req.Header.Set("Content-Type", "application/json")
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
		assert.Equal(t, "skill", request(http.MethodGet, "", nil)["kind"])
		board := request(http.MethodPost, "/start", map[string]int{"level": 2})
		assert.Equal(t, board, request(http.MethodGet, "/state", nil)["session"])
		session, err := model.GetLatestGameSession(user.Id, "sashigane")
		require.NoError(t, err)
		require.NotNil(t, session)
		_, e, err := sashigane.Generate(2, uint32(session.Seed))
		require.NoError(t, err)
		body := map[string]any{"session_id": session.Id, "hEdges": e.HEdges, "vEdges": e.VEdges}
		time.Sleep(180 * time.Second)
		receipt := request(http.MethodPost, "/submit", body)
		assert.EqualValues(t, 1, receipt["reward"])
		assert.Equal(t, receipt, request(http.MethodPost, "/finish", body))
		assert.Nil(t, request(http.MethodGet, "/state", nil)["session"])
	})
}
