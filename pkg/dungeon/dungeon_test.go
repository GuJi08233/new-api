package dungeon

import (
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestCatalogHelpersAndClassDefinitions(t *testing.T) {
	assert.Equal(t, []string{ClassWarrior, ClassMage, ClassRanger}, Classes)
	assert.True(t, IsClass(ClassWarrior))
	assert.False(t, IsClass("unknown"))
	assert.Positive(t, ClassHP(ClassWarrior))
	assert.Equal(t, RelicWarriorHeart, ClassRelic(ClassWarrior))
	assert.Len(t, StarterDeck(ClassWarrior), 10)
	assert.Empty(t, StarterDeck("unknown"))

	relics := Relics()
	assert.Len(t, relics, 20)
	assert.True(t, IsRelic(RelicCrystal))
	assert.False(t, IsRelic("not_a_relic"))

	potions := Potions()
	assert.Len(t, potions, 7)
	assert.True(t, IsPotion(PotionFire))
	assert.False(t, IsPotion("not_a_potion"))
	assert.Equal(t, 3, PotionSlotsWith([]string{RelicIronPlate}))
	assert.Equal(t, 4, PotionSlotsWith([]string{RelicPotionBelt}))

	assert.Equal(t, RarityStarter, CardRarity("w_strike"))
	assert.Equal(t, RarityCommon, CardRarity("w_sweep"))
	assert.Equal(t, -1, CardRarity("missing"))

	assert.True(t, Upgradable(Card{Id: "w_strike"}))
	assert.False(t, Upgradable(Card{Id: "w_strike", Up: true}))
	assert.False(t, Upgradable(Card{Id: DoubtCard}))
	assert.False(t, Upgradable(Card{Id: "missing"}))
}

func TestLegacyMigrationTypesRoundTrip(t *testing.T) {
	rawMeta := `{"crystals":42,"earned":99,"runs":5,"wins":2,"classes":["warrior","mage"],"talents":{"vitality":2},"items":{"elixir":3,"relic_box":1}}`
	var meta Meta
	require.NoError(t, common.UnmarshalJsonStr(rawMeta, &meta))
	assert.Equal(t, 42, meta.Crystals)
	assert.Equal(t, []string{ClassWarrior, ClassMage}, meta.Classes)
	assert.Equal(t, 2, meta.Talents[TalentVitality])
	assert.Equal(t, 3, meta.Items[ItemElixir])
	assert.Equal(t, 1, meta.Items[ItemRelic])

	rawRun := `{"potions":["fire","heal"]}`
	var run Run
	require.NoError(t, common.UnmarshalJsonStr(rawRun, &run))
	assert.Equal(t, []string{PotionFire, PotionHeal}, run.Potions)
}
