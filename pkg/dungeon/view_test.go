package dungeon

import (
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestDeckViewsIncludesUpgradePreviewAndFlags(t *testing.T) {
	views := DeckViews([]Card{
		{Id: "w_strike"},
		{Id: "m_meditate"},
		{Id: DoubtCard},
		{Id: "w_heavy", Up: true},
	})
	require.Len(t, views, 4)

	assert.Equal(t, 1, views[0].Cost)
	require.NotNil(t, views[0].Upgrade)
	assert.True(t, views[0].Upgrade.Up)

	assert.True(t, views[1].Exhaust)
	require.NotNil(t, views[1].Upgrade)

	assert.Equal(t, -1, views[2].Cost)
	assert.Nil(t, views[2].Upgrade)

	assert.True(t, views[3].Up)
	assert.Nil(t, views[3].Upgrade)
}
