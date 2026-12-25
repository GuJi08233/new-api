package controller

import (
	"net/http"
	"strconv"
	"testing"

	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/pkg/wendao"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestWendaoWeeklyDigest(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	player := env.player(777, gameTestIpA)
	other := env.player(0, gameTestIpB)
	editWendao(t, player, func(save *wendao.Save) {
		save.Hero = &wendao.Hero{Realm: 4, Layer: 6, Title: "star_walker"}
		save.Sect = wendao.NewSect(3, 0)
		save.Sect.Buildings[wendao.BuildingHall] = 4
		save.Sect.ExpeditionClears = 2
	})
	editWendao(t, other, func(save *wendao.Save) {
		save.Hero = &wendao.Hero{Realm: 6, Layer: 9, Title: "other_secret"}
	})

	rec := player.send(http.MethodGet, "/api/game/wendao/digest?user_id="+strconv.Itoa(other.user.Id), nil)
	digest := projectionResponse(t, rec)
	assert.EqualValues(t, 4, digest["realm"])
	assert.EqualValues(t, 6, digest["layer"])
	assert.Equal(t, "star_walker", digest["title"])
	assert.NotEqual(t, "other_secret", digest["title"])
	assert.NotContains(t, digest, "balance")
	assert.NotContains(t, digest, "coins")
	assert.NotContains(t, digest, "rift")
	assert.Less(t, rec.Body.Len(), 2048)
}
