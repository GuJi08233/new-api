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

func TestEventRejectsInvalidRosterAndPreservesDecision(t *testing.T) {
	for _, key := range []string{"raid", "insight"} {
		t.Run(key, func(t *testing.T) {
			s := NewSect(1, 100)
			s.Event = &Event{Key: key, Target: 1}
			s.Disciples[0].Talent = math.MaxInt
			rng, res := s.Rng, s.Res
			require.NotPanics(t, func() {
				assert.False(t, s.EventChoices(100)[0])
				_, err := s.resolveEvent(0, 100)
				assert.Error(t, err)
			})
			assert.Equal(t, rng, s.Rng)
			assert.Equal(t, res, s.Res)
			assert.NotNil(t, s.Event)
		})
	}
}

func TestEventBackdateAndMissingPillBag(t *testing.T) {
	s := NewSect(1, 100)
	s.Event = &Event{Key: "vein"}
	_, err := s.resolveEvent(0, 99)
	assert.Error(t, err)
	s.Disciples[0].Realm = MaxRealm
	s.Event, s.Pills = &Event{Key: "treasure"}, nil
	_, err = s.resolveEvent(0, 100)
	require.NoError(t, err)
	assert.Equal(t, 1, s.Pills[PillBreak])
}
