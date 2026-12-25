package controller

import (
	"net/http"
	"testing"

	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/pkg/dungeon"
	"github.com/QuantumNous/new-api/pkg/wendao"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestHeroRequiredActionFields(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	player := env.player(0, gameTestIpA)
	const actionPath = "/api/game/wendao/hero/action"

	player.ok(http.MethodPost, actionPath, map[string]any{"action": "create", "class": dungeon.ClassWarrior})
	editWendao(t, player, func(save *wendao.Save) {
		h := save.Hero
		h.GearBag = []*wendao.Gear{
			{Id: 1, Slot: wendao.EquipPendant, Quality: 0, Base: wendao.GearAffix{Stat: "regen", Val: 8}},
			{Id: 2, Slot: wendao.EquipBoots, Quality: 0, Base: wendao.GearAffix{Stat: "speed", Val: 8}},
		}
		h.NextGear = 2
		h.BuildPresets = []*wendao.BuildPreset{{Name: "原方案"}}
		h.Furnaces = []*wendao.Brew{{Recipe: wendao.ElixirTemper, Fire: wendao.FireSteady}}
	})

	rejectUnchanged := func(body map[string]any, check func(*wendao.Save)) {
		t.Helper()
		before, err := loadWendaoSave(player.user.Id)
		require.NoError(t, err)
		message := player.fails(http.MethodPost, actionPath, body)
		assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgInvalidParams), message)
		after, err := loadWendaoSave(player.user.Id)
		require.NoError(t, err)
		assert.Equal(t, before.Receipts, after.Receipts, "rejected action must not leave a receipt")
		check(after)
	}

	for _, tc := range []struct {
		name string
		body map[string]any
	}{
		{name: "missing grade", body: map[string]any{"action": "batch_dismantle_gear", "request_id": "batch-missing"}},
		{name: "null grade", body: map[string]any{"action": "batch_dismantle_gear", "grade": nil, "request_id": "batch-null"}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			rejectUnchanged(tc.body, func(save *wendao.Save) {
				assert.Len(t, save.Hero.GearBag, 2, "凡品装备 must remain untouched")
			})
		})
	}
	player.ok(http.MethodPost, actionPath, map[string]any{"action": "batch_dismantle_gear", "grade": 0})
	save, err := loadWendaoSave(player.user.Id)
	require.NoError(t, err)
	assert.Empty(t, save.Hero.GearBag, "explicit grade 0 dismantles the凡品装备")

	for _, tc := range []struct {
		name string
		body map[string]any
	}{
		{name: "missing save index", body: map[string]any{"action": "save_build_preset", "name": "误覆盖", "request_id": "save-missing"}},
		{name: "null save index", body: map[string]any{"action": "save_build_preset", "index": nil, "name": "误覆盖", "request_id": "save-null"}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			rejectUnchanged(tc.body, func(save *wendao.Save) {
				require.Len(t, save.Hero.BuildPresets, 1)
				assert.Equal(t, "原方案", save.Hero.BuildPresets[0].Name, "槽 0 must not be overwritten")
			})
		})
	}
	player.ok(http.MethodPost, actionPath, map[string]any{"action": "save_build_preset", "index": 0, "name": "显式方案"})

	for _, tc := range []struct {
		name string
		body map[string]any
	}{
		{name: "missing apply index", body: map[string]any{"action": "apply_build_preset", "request_id": "apply-missing"}},
		{name: "null apply index", body: map[string]any{"action": "apply_build_preset", "index": nil, "request_id": "apply-null"}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			rejectUnchanged(tc.body, func(save *wendao.Save) {
				require.Len(t, save.Hero.BuildPresets, 1)
				assert.Equal(t, "显式方案", save.Hero.BuildPresets[0].Name, "槽 0 must remain available")
			})
		})
	}
	apply := player.ok(http.MethodPost, actionPath, map[string]any{"action": "apply_build_preset", "index": 0})
	events, ok := apply["events"].([]any)
	require.True(t, ok)
	require.NotEmpty(t, events)
	assert.Equal(t, "build_preset", events[0].(map[string]any)["k"], "explicit index 0 applies normally")

	for _, tc := range []struct {
		name string
		body map[string]any
	}{
		{name: "missing delete index", body: map[string]any{"action": "delete_build_preset", "request_id": "delete-missing"}},
		{name: "null delete index", body: map[string]any{"action": "delete_build_preset", "index": nil, "request_id": "delete-null"}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			rejectUnchanged(tc.body, func(save *wendao.Save) {
				require.Len(t, save.Hero.BuildPresets, 1)
				assert.Equal(t, "显式方案", save.Hero.BuildPresets[0].Name, "槽 0 must not be deleted")
			})
		})
	}
	player.ok(http.MethodPost, actionPath, map[string]any{"action": "delete_build_preset", "index": 0})
	save, err = loadWendaoSave(player.user.Id)
	require.NoError(t, err)
	assert.Empty(t, save.Hero.BuildPresets, "explicit index 0 deletes normally")

	// grade/index remain optional for the other hero actions that share these fields.
	collect := player.ok(http.MethodPost, actionPath, map[string]any{"action": "collect"})
	assert.NotEmpty(t, collect["events"], "single-furnace collection still defaults index to 0")
	editWendao(t, player, func(save *wendao.Save) {
		save.Hero.Elixirs[wendao.ElixirTemper] = [3]int{1, 0, 0}
	})
	player.ok(http.MethodPost, actionPath, map[string]any{"action": "elixir", "item": wendao.ElixirTemper})
}
