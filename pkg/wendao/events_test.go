package wendao

import (
	"math"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestWorldEventLossAndCapacity(t *testing.T) {
	s := NewSect(1, 0)
	s.Res.Herb = math.MaxInt
	s.Event = &Event{Key: "pest"}
	_, err := s.resolveEvent(1, 0)
	require.NoError(t, err)
	assert.Equal(t, math.MaxInt-(math.MaxInt/5*2+math.MaxInt%5*2/5), s.Res.Herb)
	s.Res.Ore = math.MaxInt - 1
	s.Event = &Event{Key: "vein"}
	_, err = s.resolveEvent(0, 0)
	require.NoError(t, err)
	assert.Equal(t, math.MaxInt, s.Res.Ore)
	s.Buildings[BuildingHall] = math.MaxInt
	s.Event = &Event{Key: "caravan"}
	_, err = s.resolveEvent(0, 0)
	assert.Error(t, err)
}
