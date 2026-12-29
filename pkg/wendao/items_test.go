package wendao

import (
	"math"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestWorldItemStackAndSpiritOverflow(t *testing.T) {
	s := NewSect(1, 0)
	for _, id := range []string{ItemRecruit, "pill_" + PillQi} {
		require.NoError(t, s.AddItem(id, 1))
		assert.ErrorIs(t, s.AddItem(id, math.MaxInt), ErrItemLimit)
	}
	s.Res.Stone = math.MaxInt
	s.Items[ItemSpirit] = 1
	_, err := s.useItem(ItemSpirit, 0)
	require.NoError(t, err)
	assert.Equal(t, math.MaxInt, s.Res.Stone)
	s.Buildings[BuildingHall] = math.MaxInt
	s.Items[ItemSpirit] = 1
	_, err = s.useItem(ItemSpirit, 0)
	assert.Error(t, err)
	assert.Equal(t, 1, s.Items[ItemSpirit])
}

func TestItemsRejectBadProductionAndDeadline(t *testing.T) {
	s := NewSect(1, 100)
	s.Items[ItemRecruit], s.Items[ItemSpirit] = 1, 1
	rng := s.Rng
	_, err := s.useItem(ItemRecruit, math.MaxInt64-1)
	assert.Error(t, err)
	assert.Equal(t, rng, s.Rng)
	assert.Equal(t, 1, s.Items[ItemRecruit])
	s.Disciples = append(s.Disciples, nil)
	_, err = s.useItem(ItemSpirit, 100)
	assert.Error(t, err)
	assert.Equal(t, 1, s.Items[ItemSpirit])
}
