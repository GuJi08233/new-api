package controller

import (
	"net/http"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/keno"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestKenoInfoInvalidRequestsAndOverflowGuard(t *testing.T) {
	require.NoError(t, i18n.Init())
	setting := gameSetting(func(s *operation_setting.GameSetting) {
		s.Keno = operation_setting.WagerRule{Enabled: true, MaxBet: 10}
	})
	env := newGameTestEnv(t, setting)
	player := env.player(10, gameTestIpA)

	info := player.ok(http.MethodGet, "/api/game/keno", nil)
	assert.EqualValues(t, keno.Draws, info["draws"])
	assert.EqualValues(t, keno.MaxPicks, info["max_picks"])
	chances := info["chances"].([]any)
	require.Len(t, chances, keno.MaxPicks+1)
	assert.InDelta(t, keno.HitChance(3, 3), chances[3].([]any)[3].(float64), 1e-9)

	for _, body := range []map[string]any{
		{"bet": 0, "picks": []int{1}},
		{"bet": 10.001, "picks": []int{1}},
		{"bet": 11, "picks": []int{1}},
		{"bet": 1, "picks": []int{1, 1}},
		{"bet": 1, "picks": []int{0}},
		{"bet": 1, "picks": []int{keno.Numbers + 1}},
	} {
		player.fails(http.MethodPost, "/api/game/keno/play", body)
	}
	assert.Equal(t, 10.0, player.balance())

	// 即使在极大的 QuotaPerUnit 下押注乘以最高 1000 倍也不允许 int64 回绕或生成负派彩，必须被拦截并原样保住余额。
	prevUnit := common.QuotaPerUnit
	common.QuotaPerUnit = float64(int64(1) << 48)
	t.Cleanup(func() { common.QuotaPerUnit = prevUnit })

	highSetting := gameSetting(func(s *operation_setting.GameSetting) {
		s.Keno = operation_setting.WagerRule{Enabled: true, MaxBet: 10}
	})
	highEnv := newGameTestEnv(t, highSetting)
	whale := highEnv.player(5, gameTestIpB)
	drawKenoAs(t, []int{1, 2, 3, 4, 5, 6, 7, 8, 9, 10})
	msg := whale.fails(http.MethodPost, "/api/game/keno/play", map[string]any{
		"bet":   1,
		"picks": []int{1, 2, 3, 4, 5, 6, 7, 8, 9, 10},
	})
	assert.Equal(t, gameMessage(i18n.MsgGameCoinAmountInvalid), msg)
	assert.Equal(t, 5.0, whale.balance())
	var sessions int64
	require.NoError(t, highEnv.db.Model(&model.GameSession{}).Where("user_id = ?", whale.user.Id).Count(&sessions).Error)
	assert.Zero(t, sessions)
}
