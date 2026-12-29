package wendao

import (
	"testing"

	"github.com/QuantumNous/new-api/pkg/dungeon"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestCodexHubViewIsDerivedAndKeepsSaveSchema23(t *testing.T) {
	save := newHeroSave(t, dungeon.ClassMage)
	save.Hero.AtlasMask = 0x777777
	save.Hero.GazetteMask = gazetteAll
	save.Sect.Garden.Harvests[Crops[0].Key] = 1
	save.Sect.Manuals = []*SectManual{{Id: 1, Level: 2}}

	before, err := save.Encode()
	require.NoError(t, err)
	riftBefore := *save.Rift
	view := save.Hero.CodexHubView(save.Sect, 86_400)
	after, err := save.Encode()
	require.NoError(t, err)

	assert.Equal(t, before, after)
	assert.Equal(t, riftBefore, *save.Rift, "the derived view must not change Nine Nether state")
	require.Len(t, view.Dimensions, 8)
	assert.Equal(t, 18, view.Dimensions[0].Collected)
	assert.Equal(t, 18, view.Dimensions[0].Total)
	assert.Equal(t, 14, view.Dimensions[1].Collected)
	assert.Equal(t, 14, view.Dimensions[1].Total)
	assert.Equal(t, "garden_almanac", view.Dimensions[6].Key)
	assert.Equal(t, "manuals", view.Dimensions[7].Key)
	assert.LessOrEqual(t, view.Percent, 100)
	assert.GreaterOrEqual(t, view.Percent, 0)
	assert.LessOrEqual(t, view.Rank, 4)
	assert.GreaterOrEqual(t, view.Rank, 0)
	assert.LessOrEqual(t, len(view.NextHints), 3)
	wantTargets := map[string]CodexHubTarget{
		"travel_atlas":   {Part: "world", View: "travel"},
		"gazette":        {Part: "world", View: "travel"},
		"affix_codex":    {Part: "journey", Tab: "gear"},
		"beast_bonds":    {Part: "cave", View: "beasts"},
		"meridian":       {Part: "cave", View: "meridian"},
		"dao_titles":     {Part: "journey", Tab: "codex"},
		"garden_almanac": {Part: "sect", Tab: "garden"},
		"manuals":        {Part: "sect", Tab: "overview"},
	}
	for _, dimension := range view.Dimensions {
		want, ok := wantTargets[dimension.Key]
		require.True(t, ok, "unexpected codex dimension %q", dimension.Key)
		assert.Equal(t, want, dimension.Target)
	}
	for _, hint := range view.NextHints {
		assert.Less(t, hint.Collected, hint.Total)
		assert.Equal(t, wantTargets[hint.Key], hint.Target)
	}
}

func TestCodexHubViewKeepsAllDimensionsForStorehouse(t *testing.T) {
	h, err := NewHero(dungeon.ClassWarrior, 0)
	require.NoError(t, err)
	view := h.CodexHubView(NewStorehouse(7, 0), 0)
	require.Len(t, view.Dimensions, 8)
	assert.Equal(t, "garden_almanac", view.Dimensions[6].Key)
	assert.Equal(t, "manuals", view.Dimensions[7].Key)
	assert.Equal(t, 0, view.Dimensions[6].Collected)
	assert.Equal(t, len(Crops), view.Dimensions[6].Total)
	assert.Equal(t, 0, view.Dimensions[7].Collected)
	assert.Equal(t, MaxSectManuals, view.Dimensions[7].Total)
}

func TestWorldCodexHidesLockedAndDuplicateManuals(t *testing.T) {
	s := NewSect(1, 0)
	s.Manuals = []*SectManual{{School: ManualSchoolSword, Level: 5}, {School: ManualSchoolSword, Level: 5}, {School: "bad", Level: 1}}
	h := &Hero{}
	assert.Zero(t, h.CodexHubView(s, 10).Dimensions[7].Collected)
	s.Buildings[BuildingHall] = ManualMinHall
	assert.Equal(t, 1, h.CodexHubView(s, 10).Dimensions[7].Collected)
	assert.Equal(t, 5, s.ManualTotalLevel())
	assert.Equal(t, 20, s.ManualBonuses().CombatPct)
}
