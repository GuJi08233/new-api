package wendao

import (
	"math"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func gardenBrewTestTime() int64 {
	return time.Date(2026, 12, 25, 12, 0, 0, 0, time.UTC).Unix()
}

func gardenBrewAction(user int, day, id string, ratios [3]int) Action {
	return Action{Type: "garden_brew", UserID: user, ExpectedDay: day, RequestId: id,
		Ratios: []*int{&ratios[0], &ratios[1], &ratios[2]}}
}

func TestGardenBrewDailyBoardAndZeroKnowledge(t *testing.T) {
	now := gardenBrewTestTime()
	s := NewSect(7, now-3600)
	v := s.GardenBrewView(17, now)
	require.NotNil(t, v)
	assert.Len(t, v.Ingredients, 3)
	assert.NotEqual(t, v.Ingredients[0], v.Ingredients[1])
	assert.NotEqual(t, v.Ingredients[0], v.Ingredients[2])
	assert.NotEqual(t, v.Ingredients[1], v.Ingredients[2])
	assert.Nil(t, v.Target)
	assert.Nil(t, v.Reward)

	board := gardenBrewBoardFor(17, v.Day)
	a := gardenBrewAction(17, v.Day, "brew-1", board.target)
	_, err := s.Apply(a, now)
	require.NoError(t, err)
	finished := s.GardenBrewView(17, now)
	require.NotNil(t, finished)
	assert.True(t, finished.Done)
	assert.Equal(t, board.target, *finished.Target)
	assert.Equal(t, [3]int{0, 0, 0}, finished.Attempts[0].Heat)
	assert.NotEqual(t, Cost{}, finished.Reward.Gain)

	encoded, err := (&Save{Schema: SaveSchema, Sect: s}).Encode()
	require.NoError(t, err)
	assert.NotContains(t, encoded, "garden_brew_seed")
}

func TestGardenBrewRejectsInvalidFullAndRewinds(t *testing.T) {
	now := gardenBrewTestTime()
	s := NewSect(7, now-3600)
	day := gardenBrewDay(now)
	bad := gardenBrewAction(7, day, "bad", [3]int{1, 1, 8})
	bad.Ratios[1] = nil
	_, err := s.Apply(bad, now)
	require.ErrorIs(t, err, ErrAction)
	assert.Empty(t, s.GardenBrewAttempts)

	board := gardenBrewBoardFor(7, day)
	s.Res = Cost{Stone: math.MaxInt, Herb: math.MaxInt, Rep: math.MaxInt}
	before := s.GardenBrewDay
	_, err = s.Apply(gardenBrewAction(7, day, "full", board.target), now)
	require.ErrorIs(t, err, ErrItemLimit)
	assert.Equal(t, before, s.GardenBrewDay)
	assert.Empty(t, s.GardenBrewAttempts)

	s.Res = Cost{Stone: 100, Herb: 100, Rep: 100}
	_, err = s.Apply(gardenBrewAction(7, day, "retry", board.target), now)
	require.NoError(t, err)
	_, err = s.Apply(gardenBrewAction(7, day, "retry", board.target), now)
	require.ErrorIs(t, err, ErrReplayed)
}

func TestGardenBrewFourTrialConsolationAndClock(t *testing.T) {
	now := gardenBrewTestTime()
	s := NewSect(7, now-3600)
	day := gardenBrewDay(now)
	board := gardenBrewBoardFor(7, day)
	miss := [3]int{1, 1, 8}
	if miss == board.target {
		miss = [3]int{1, 2, 7}
	}
	for i := 0; i < gardenBrewLimit; i++ {
		_, err := s.Apply(gardenBrewAction(7, day, string(rune('a'+i)), miss), now)
		require.NoError(t, err)
	}
	v := s.GardenBrewView(7, now)
	assert.True(t, v.Done)
	assert.False(t, v.Solved)
	assert.Equal(t, "consolation", v.Reward.Outcome)
	assert.Zero(t, v.Reward.BonusPct)
	assert.Zero(t, s.GardenBrewCount)

	_, err := s.Apply(gardenBrewAction(7, day, "late", board.target), now)
	require.ErrorIs(t, err, ErrStaleState)
	assert.Equal(t, now, s.Last)
}

func TestGardenBrewSchema23Compatibility(t *testing.T) {
	save, err := ParseSave(`{"schema":23,"sect":{"version":1,"buildings":{"hall":1}}}`)
	require.NoError(t, err)
	require.NotNil(t, save.Sect)
	assert.Equal(t, SaveSchema, save.Schema)
	assert.Nil(t, save.Sect.GardenBrewReward)
	encoded, err := save.Encode()
	require.NoError(t, err)
	assert.Contains(t, encoded, `"schema":23`)
}

func TestGardenBrewCorruptStateIsResetWithoutTargetLeak(t *testing.T) {
	save, err := ParseSave(`{"schema":23,"sect":{"version":1,"buildings":{"hall":1},"garden_brew_day":"not-a-day","garden_brew_done":true,"garden_brew_attempts":[{"request_id":"bad","attempt":{"ratios":[1,1,8],"heat":[0,0,0],"fit":100}}],"garden_brew_reward":{"bonus_pct":70,"gain":{"stone":68,"herb":34,"rep":8},"outcome":"supreme"}}}`)
	require.NoError(t, err)
	require.NotNil(t, save.Sect)
	assert.Empty(t, save.Sect.GardenBrewDay)
	assert.False(t, save.Sect.GardenBrewDone)
	assert.Empty(t, save.Sect.GardenBrewAttempts)
	assert.Nil(t, save.Sect.GardenBrewReward)
	view := save.Sect.GardenBrewView(17, gardenBrewTestTime())
	require.NotNil(t, view)
	assert.Nil(t, view.Target)
	encoded, err := save.Encode()
	require.NoError(t, err)
	assert.NotContains(t, encoded, `garden_brew_reward`)
}

func TestGardenBrewFullStateAlwaysReturnsItemLimit(t *testing.T) {
	now := gardenBrewTestTime()
	s := NewSect(7, now)
	day := gardenBrewDay(now)
	s.GardenBrewDay = day
	s.GardenBrewDone = true
	s.GardenBrewAttempts = []GardenBrewRecord{{RequestID: "done", Attempt: GardenBrewAttempt{Ratios: [3]int{1, 1, 8}, Heat: [3]int{0, 0, 0}, Fit: 100}}}
	s.Res = Cost{Stone: math.MaxInt, Herb: math.MaxInt, Rep: math.MaxInt}
	_, err := s.Apply(gardenBrewAction(7, day, "new", [3]int{1, 1, 8}), now)
	require.ErrorIs(t, err, ErrItemLimit)
}
