package controller

import (
	"net/http"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/pkg/wendao"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestSectGardenAlmanacClaimReceiptAndIsolation(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	player := env.player(3, gameTestIpA)
	foundTestSect(t, player)
	editSect(t, player, func(s *wendao.Sect) {
		s.Last = common.GetTimestamp()
		s.Garden.Almanac = map[string]int{"qingcao": 1}
		s.Rng = wendao.Rng{S: 17}
	})
	before := saveOf(t, player)
	coins := player.balance()
	path := "/api/game/wendao/sect/action"

	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgInvalidParams), player.fails(http.MethodPost, path, map[string]any{
		"action": "almanac_claim", "crop": "qingcao",
	}))
	claim := map[string]any{"action": "almanac_claim", "crop": "qingcao", "index": 0, "request_id": "almanac-1"}
	result := player.ok(http.MethodPost, path, claim)
	sect := result["sect"].(map[string]any)
	assert.Equal(t, float64(before.Sect.Res.Herb+wendao.GardenAlmanacMilestones[0].Reward.Herb), sect["res"].(map[string]any)["herb"])
	assert.NotContains(t, result, "balance")
	assert.Equal(t, coins, player.balance())
	assert.NotNil(t, saveOf(t, player).Receipt("almanac-1"))

	replayed := player.ok(http.MethodPost, path, claim)
	assert.Equal(t, true, replayed["replayed"])
	assert.Empty(t, replayed["events"])
	assert.Equal(t, sect["res"], replayed["sect"].(map[string]any)["res"])
	assert.True(t, saveOf(t, player).Sect.Garden.AlmanacClaims["qingcao:first"])

	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameSectUnavailable), player.fails(http.MethodPost, path, map[string]any{
		"action": "almanac_claim", "crop": "qingcao", "index": 0, "request_id": "almanac-2",
	}))
	after := saveOf(t, player)
	assert.Equal(t, before.Rift, after.Rift)
}
