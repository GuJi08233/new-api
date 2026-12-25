package wendao

import (
	"os"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// The same JSON feeds talisman_codex.test.jsx. Project the wire data after
// marshaling so changes to HeroView tags or omitempty are visible to both tests.
func TestTalismanCodexContract(t *testing.T) {
	const now = 1751328000
	h, err := NewHero("warrior", now)
	require.NoError(t, err)
	s := NewStorehouse(1, now)
	s.Res = Cost{Stone: 3000, Herb: 500, Ore: 1300}
	s.Rare = map[string]int{RareLingzhi: 2, RareLotus: 0}
	h.Path = &Path{Sect: "wanhua", Rank: RankInner, Merit: 300, Earned: 300}
	h.Realm, h.Essence, h.Cave[RoomForge] = 2, 110, 6
	h.Relics = append(h.Relics, "whetstone", "iron_plate", "jade")
	h.Worn = append(h.Worn, "whetstone", "iron_plate")
	h.Refine = map[string]int{"iron_plate": 5, "whetstone": 4, "jade": 3}
	h.Bless["iron_plate"] = 20
	h.Buffs[ElixirGuard] = &Buff{Power: 2, Left: 1}
	h.Nodes["c1_boss"] = &NodeRecord{Clears: 1, Last: now}
	var nodes []map[string]string
	for _, node := range JourneyNodes {
		if node.Relic != "" {
			nodes = append(nodes, map[string]string{"id": node.Id, "relic": node.Relic})
		}
	}
	raw, err := common.Marshal(map[string]any{
		"hero": h.View(s, now, "2025-07-01"), "res": s.Res, "rare": s.Rare, "sects": NpcSects,
		"rules": map[string]any{
			"refine": RefineRulesOf(), "arm_comprehend": ArmComprehendRulesOf(),
			"nodes": nodes, "cave": CaveRulesOf(),
		},
	})
	require.NoError(t, err)
	var actual, want map[string]any
	require.NoError(t, common.Unmarshal(raw, &actual))
	data, err := os.ReadFile("testdata/talisman_codex.json")
	require.NoError(t, err)
	require.NoError(t, common.Unmarshal(data, &want))

	// Ignore unrelated HeroView fields and costs for rooms other than the forge.
	for _, key := range []string{"res", "rare", "sects"} {
		assert.Equal(t, want[key], actual[key], key)
	}
	hero := want["hero"].(map[string]any)
	sheet := hero["sheet"]
	delete(hero, "sheet")
	assert.Subset(t, actual["hero"], hero)
	assert.Subset(t, actual["hero"].(map[string]any)["sheet"], sheet)
	rules := want["rules"].(map[string]any)
	costs := rules["cave"].(map[string]any)["costs"]
	delete(rules, "cave")
	assert.Subset(t, actual["rules"], rules)
	assert.Subset(t, actual["rules"].(map[string]any)["cave"].(map[string]any)["costs"], costs)
}
