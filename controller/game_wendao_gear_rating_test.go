package controller

import (
	"net/http"
	"testing"

	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/dungeon"
	"github.com/QuantumNous/new-api/pkg/wendao"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestWendaoGearRatingHeroViewIsDerived(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	player := env.player(0, gameTestIpA)
	player.ok(http.MethodPost, "/api/game/wendao/hero/action", map[string]any{
		"action": "create", "class": dungeon.ClassWarrior,
	})

	initial := player.ok(http.MethodGet, "/api/game/wendao/hero", nil)["hero"].(map[string]any)
	initialRating := initial["gear_rating"].(map[string]any)
	assert.Equal(t, float64(0), initialRating["score"])
	assert.Equal(t, "C", initialRating["grade"])
	assert.Equal(t, "equip_empty_slot", initialRating["recommendation"])
	assert.Len(t, initialRating["builds"], 3)

	editWendao(t, player, func(save *wendao.Save) {
		for i, slot := range wendao.EquipSlots {
			gear := &wendao.Gear{
				Id: i + 1, Slot: slot, Quality: 4, Element: 2, Enhance: 5,
				Base: wendao.GearAffix{Stat: "focus", Val: 10},
				Affixes: []wendao.GearAffix{
					{Stat: "focus", Val: 10}, {Stat: "regen", Val: 10}, {Stat: "haste", Val: 5},
				},
			}
			save.Hero.GearBag = append(save.Hero.GearBag, gear)
			save.Hero.Equipped[slot] = gear.Id
		}
	})

	updated := player.ok(http.MethodGet, "/api/game/wendao/hero", nil)["hero"].(map[string]any)
	rating := updated["gear_rating"].(map[string]any)
	assert.Equal(t, float64(4), rating["equipped_slots"])
	assert.Equal(t, float64(4), rating["best_set_pieces"])
	assert.Equal(t, float64(100), rating["affix_coverage"])
	assert.Equal(t, "all_optimal", rating["recommendation"])
	assert.Equal(t, "S", rating["grade"])

	raw, err := model.GetGameSave(player.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	assert.NotContains(t, raw, "gear_rating")
	assert.Zero(t, player.balance())
}
