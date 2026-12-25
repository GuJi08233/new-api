package controller

import (
	"net/http"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/pkg/doufa"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestWendaoRiftHistorySettlementAndReplay(t *testing.T) {
	player := newGameTestEnv(t, riftSettings()).player(0, gameTestIpA)
	foundTestSect(t, player)
	before := saveOf(t, player).Sect.Res
	assert.Equal(t, []any{}, player.ok(http.MethodGet, riftBase, nil)["history"])

	// 空局也可以回顾，原有局数、道韵、游戏币与宗门材料均不增加。
	empty := player.ok(http.MethodPost, riftBase+"/start", map[string]any{"class": "mage"})["session"].(map[string]any)
	riftAct(player, empty, map[string]any{"action": "abandon"})
	saved := saveOf(t, player)
	require.Len(t, saved.RiftHistory, 1)
	assert.True(t, saved.RiftHistory[0].Abandoned)
	assert.Zero(t, saved.RiftHistory[0].Crystals)
	assert.Zero(t, saved.Rift.Runs)
	assert.Zero(t, saved.Rift.Crystals)
	assert.Zero(t, saved.AbyssLoot.Runs)
	assert.Equal(t, before, saved.Sect.Res)
	assert.Zero(t, player.balance())

	start := player.ok(http.MethodPost, riftBase+"/start", map[string]any{"class": "ranger", "tribulation": 2})["session"].(map[string]any)
	start["version"] = editRift(t, player.user.Id, func(run *doufa.Run) {
		run.Floor, run.Step, run.Cleared = 2, 3, 8
		run.Blessings = []string{"edge", "reach", "fury", "swift", "dash", "vigor"}
	})
	entered := riftAct(player, start, map[string]any{"action": "enter"})
	entered["version"] = editRift(t, player.user.Id, func(run *doufa.Run) { run.Retreats = 0 })
	require.Len(t, player.ok(http.MethodGet, riftBase+"/state", nil)["history"], 1)

	// 退路耗尽算倒下，已打通一重。2 劫道韵和材料按 140% 取整，游戏币仍为 1。
	finish := map[string]any{"action": "retreat"}
	result := riftAct(player, entered, finish)["result"].(map[string]any)
	assert.Equal(t, 1.0, result["score"])
	assert.Equal(t, 1.0, result["reward"])
	detail := result["detail"].(map[string]any)
	assert.Equal(t, 39.0, detail["crystals"])
	assert.Equal(t, map[string]any{"stone": 344.0, "herb": 126.0, "ore": 117.0}, detail["loot"])
	row := wendaoSaveRow(t, player)
	replay := riftAct(player, entered, finish)["result"].(map[string]any)
	assert.Equal(t, detail, replay["detail"])
	assert.Equal(t, row, wendaoSaveRow(t, player))
	assert.Equal(t, 1.0, player.balance())
	saved = saveOf(t, player)
	assert.Equal(t, 1, saved.Rift.Runs)
	assert.Equal(t, 39, saved.Rift.Crystals)
	assert.Equal(t, 39, saved.Rift.Earned)
	assert.Equal(t, 1, saved.AbyssLoot.Runs)
	before.Stone += 344
	before.Herb += 126
	before.Ore += 117
	assert.Equal(t, before, saved.Sect.Res)

	history := player.ok(http.MethodGet, riftBase, nil)["history"].([]any)
	require.Len(t, history, 2)
	require.Len(t, saved.RiftHistory, 2)
	assert.Positive(t, saved.RiftHistory[0].At)
	assert.Equal(t, map[string]any{
		"at": float64(saved.RiftHistory[0].At), "class": "ranger", "floor": 2.0, "cleared": 8.0,
		"crystals": 39.0, "synergies": []any{"sword", "wind"}, "abandoned": false, "won": true,
	}, history[0])
	assert.Equal(t, history, player.ok(http.MethodGet, riftBase+"/state", nil)["history"])
	assert.Equal(t, history, player.ok(http.MethodGet, "/api/game/wendao", nil)["abyss"].(map[string]any)["history"])
}

func TestWendaoRiftHistoryLastFiveAndDailyLimits(t *testing.T) {
	player := newGameTestEnv(t, riftSettings()).player(0, gameTestIpA)
	foundTestSect(t, player)
	stock := saveOf(t, player).Sect.Res
	base := time.Now().Truncate(time.Minute)
	now := base
	previous := wendaoNow
	wendaoNow = func() time.Time { return now }
	t.Cleanup(func() { wendaoNow = previous })

	for i := 1; i <= 6; i++ {
		now = base.Add(time.Duration(i) * time.Second)
		start := player.ok(http.MethodPost, riftBase+"/start", map[string]any{"class": "warrior"})["session"].(map[string]any)
		start["version"] = editRift(t, player.user.Id, func(run *doufa.Run) {
			run.Floor, run.Cleared = i+1, i+1
		})
		done := riftAct(player, start, map[string]any{"action": "abandon"})
		detail := done["result"].(map[string]any)["detail"].(map[string]any)
		assert.EqualValues(t, 14*i+2, detail["crystals"])
		if i > 3 {
			assert.Equal(t, map[string]any{}, detail["loot"])
		}
		assert.Equal(t, 1.0, player.balance())
	}

	saved := saveOf(t, player)
	assert.Equal(t, 6, saved.Rift.Runs)
	assert.Equal(t, 306, saved.Rift.Crystals)
	assert.Equal(t, 3, saved.AbyssLoot.Runs)
	// 前三局共打通 9 间房、6 重。
	stock.Stone += 1008
	stock.Herb += 345
	stock.Ore += 387
	assert.Equal(t, stock, saved.Sect.Res)
	require.Len(t, saved.RiftHistory, 5)
	history := player.ok(http.MethodGet, riftBase, nil)["history"].([]any)
	require.Len(t, history, 5)
	for i, entry := range history {
		n := 6 - i
		row := entry.(map[string]any)
		assert.EqualValues(t, base.Unix()+int64(n), row["at"])
		assert.EqualValues(t, n+1, row["floor"])
		assert.EqualValues(t, 14*n+2, row["crystals"])
		assert.Equal(t, true, row["abandoned"])
		assert.Equal(t, false, row["won"])
		assert.Equal(t, []any{}, row["synergies"])
	}
}
