package controller

import (
	"fmt"
	"net/http"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestGameWagerRouteLimits(t *testing.T) {
	env, _ := newWagerRoundEnv(t, func(s *operation_setting.GameSetting) {
		minesSetting(s)
		crashSetting(s)
		hiloSetting(s)
		blackjackSetting(s)
		s.Plinko = operation_setting.WagerRule{Enabled: true, MaxBet: 100}
	})
	player := env.player(100, gameTestIpA)
	var logsBefore int64
	require.NoError(t, env.db.Model(&model.GameCoinLog{}).Count(&logsBefore).Error)

	// 空请求对象的下注额和投入档位均为零，限额内应由游戏拒绝，不会实际扣注。
	invalidBet := i18n.Translate(i18n.LangEn, i18n.MsgGameBetInvalid, map[string]any{"Min": gameMinBetText, "Max": 100})
	invalidStep := i18n.Translate(i18n.LangEn, i18n.MsgGameBetStepInvalid, map[string]any{"Steps": fmt.Sprint(operation_setting.GameBetSteps(gamePlinko))})
	for _, tc := range []struct {
		path    string
		limit   int
		message string
	}{
		{"/api/game/mines/start", 60, invalidBet},
		{"/api/game/crash/start", 60, invalidBet},
		{"/api/game/hilo/start", 60, invalidBet},
		{"/api/game/blackjack/deal", 60, invalidBet},
		{"/api/game/plinko/drop", 120, invalidStep},
	} {
		t.Run(tc.path, func(t *testing.T) {
			for i := 1; i <= tc.limit; i++ {
				rec := player.send(http.MethodPost, tc.path, struct{}{})
				require.Equal(t, http.StatusOK, rec.Code, "request %d", i)
				var response map[string]any
				require.NoError(t, common.Unmarshal(rec.Body.Bytes(), &response))
				require.Equal(t, false, response["success"])
				require.Equal(t, tc.message, response["message"])
			}
			rec := player.send(http.MethodPost, tc.path, struct{}{})
			require.Equal(t, http.StatusTooManyRequests, rec.Code, "request %d", tc.limit+1)
		})
	}

	assert.Equal(t, 100.0, player.balance())
	var sessions, logsAfter int64
	require.NoError(t, env.db.Model(&model.GameSession{}).Count(&sessions).Error)
	require.NoError(t, env.db.Model(&model.GameCoinLog{}).Count(&logsAfter).Error)
	assert.Zero(t, sessions)
	assert.Equal(t, logsBefore, logsAfter)
}
