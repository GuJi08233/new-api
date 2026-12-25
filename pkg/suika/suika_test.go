package suika

import (
	"os"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// Browser fixtures include every turn's score and the full final board, so
// even a one-millipixel drift without a scoring change is observable.
func TestSuikaBrowserReplays(t *testing.T) {
	data, err := os.ReadFile("testdata/golden.json")
	require.NoError(t, err)
	var cases []struct {
		Name                                 string
		Seed                                 uint32
		Drops, Scores                        []int
		Score, MaxTier, Current, Next, Combo int
		Over                                 bool
		Fruits                               []Fruit
	}
	require.NoError(t, common.Unmarshal(data, &cases))
	require.NotEmpty(t, cases)
	for _, tc := range cases {
		t.Run(tc.Name, func(t *testing.T) {
			game := New(tc.Seed)
			require.Len(t, tc.Scores, len(tc.Drops))
			for i, x := range tc.Drops {
				require.True(t, game.Drop(x))
				require.Equal(t, tc.Scores[i], game.Score, "drop %d", i+1)
			}
			assert.Equal(t, len(tc.Drops), game.Drops)
			assert.Equal(t, tc.Score, game.Score)
			assert.Equal(t, tc.MaxTier, game.MaxTier)
			assert.Equal(t, tc.Current, game.Current)
			assert.Equal(t, tc.Next, game.Next)
			assert.Equal(t, tc.Combo, game.Combo)
			assert.Equal(t, tc.Over, game.Over)
			assert.Equal(t, tc.Fruits, game.Fruits)
			replayed, err := Replay(tc.Seed, tc.Drops)
			require.NoError(t, err)
			assert.Equal(t, game, replayed)
		})
	}
}

func TestSuikaContacts(t *testing.T) {
	game := New(0)
	game.Fruits = []Fruit{
		{Tier: 0, X: 108000, Y: 200000}, {Tier: 0, X: 132000, Y: 200000},
		{Tier: 1, X: 120000, Y: 200000}, {Tier: 2, X: 120000, Y: 200000},
	}
	game.contacts()
	require.Equal(t, []Fruit{{Tier: 3, X: 120000, Y: 200000}}, game.Fruits)
	assert.Equal(t, 3, game.Combo)
	assert.Equal(t, 2+9+24, game.Score)
	require.True(t, game.Drop(360))
	assert.Zero(t, game.Combo)

	game.Fruits = []Fruit{{Tier: 9, X: 90000, Y: 300000}, {Tier: 9, X: 230000, Y: 300000}}
	game.contacts()
	assert.Equal(t, 10, game.MaxTier)
	assert.Equal(t, 35+110+1000, game.Score)
	// Even coincident watermelons separate, with no further upgrade or bonus.
	game.Fruits = append(game.Fruits, game.Fruits[0])
	game.contacts()
	require.Len(t, game.Fruits, 2)
	assert.EqualValues(t, 168000, game.Fruits[1].X-game.Fruits[0].X)
	assert.Equal(t, 1145, game.Score)
}

func TestSuikaGravityAndRebounds(t *testing.T) {
	game := New(0)
	game.Fruits = []Fruit{
		{Tier: 0, X: 12000, Y: 100000, VX: -4000},
		{Tier: 1, X: 320000, Y: 484000, VY: 4000},
	}
	game.step()
	assert.Equal(t, Fruit{Tier: 0, X: 12000, Y: 100640, VX: 986, VY: 640}, game.Fruits[0])
	assert.Equal(t, Fruit{Tier: 1, X: 320000, Y: 484000, VY: -1160}, game.Fruits[1])

	game.Fruits = []Fruit{
		{Tier: 0, X: 100000, Y: 300000, VX: 2000},
		{Tier: 1, X: 126000, Y: 300000, VX: -2000},
	}
	game.contacts()
	assert.Equal(t, Fruit{Tier: 0, X: 99000, Y: 300000, VX: -400}, game.Fruits[0])
	assert.Equal(t, Fruit{Tier: 1, X: 127000, Y: 300000, VX: 400}, game.Fruits[1])
}

func TestSuikaInvalidReplays(t *testing.T) {
	for _, drops := range [][]int{nil, {}, {-1}, {Width + 1}, make([]int, MaxDrops+1)} {
		_, err := Replay(0, drops)
		require.Error(t, err)
	}
	tower := []int{180, 180, 180, 180, 180, 180, 180, 180, 180, 180, 180, 180, 180, 180, 180, 180}
	game, err := Replay(0xffffffff, tower)
	require.NoError(t, err)
	require.True(t, game.Over)
	assert.False(t, game.Drop(100))
	_, err = Replay(0xffffffff, append(tower, 100))
	assert.Error(t, err)
}
