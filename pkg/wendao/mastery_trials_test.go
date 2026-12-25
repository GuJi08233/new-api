package wendao

import (
	"math"
	"testing"

	"github.com/QuantumNous/new-api/pkg/dungeon"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestMasteryTrialOldSaveAndRewards(t *testing.T) {
	const day = "2026-12-25"
	save, err := ParseSave(`{"schema":23,"hero":{"class":"warrior","layer":1,"mastery":{"qi":3}},"sect":{}}`)
	require.NoError(t, err)
	initial := save.Hero.View(save.Sect, 0, day).MasteryTrials
	assert.Zero(t, initial.Mask)
	assert.False(t, initial.Graduated)
	assert.False(t, initial.GraduationClaimed)
	data, err := save.Encode()
	require.NoError(t, err)
	assert.NotContains(t, data, `"mastery_mask"`)
	assert.NotContains(t, data, `"mastery_trials"`)

	for _, tc := range []struct {
		index                      int
		key                        string
		stone, essence, herb, mask int
	}{
		{2, "burst", 250, 15, 0, 4},
		{0, "footwork", 150, 8, 0, 5},
		{3, "cleave", 300, 20, 0, 13},
		{1, "combo", 200, 12, 0, 15},
		{4, "graduation", 500, 30, 120, 31},
	} {
		a := HeroAction{Type: "claim_mastery_trial", Index: tc.index}
		before, essence := save.Sect.Res, save.Hero.Essence
		events, err := save.HeroApply(a, 0, day, 0)
		require.NoError(t, err)
		want := Cost{Stone: tc.stone, Herb: tc.herb}
		assert.Equal(t, MasteryTrialReward{Key: tc.key, Cost: want, Essence: tc.essence}, initial.Rewards[tc.index])
		assert.Contains(t, events, Ev{K: "hero_mastery_trial", S: tc.key, N: tc.index})
		assert.Contains(t, events, Ev{K: "res", S: "stone", N: tc.stone})
		assert.Contains(t, events, Ev{K: "hero_essence", N: tc.essence})
		if tc.herb > 0 {
			assert.Contains(t, events, Ev{K: "res", S: "herb", N: tc.herb})
		}
		data, err = save.Encode()
		require.NoError(t, err)
		save, err = ParseSave(data)
		require.NoError(t, err)
		assert.Equal(t, 23, save.Schema)
		assert.Equal(t, tc.mask, save.Hero.MasteryMask)
		assert.Equal(t, 3, save.Hero.Mastery["qi"])
		view := save.Hero.View(save.Sect, 0, day).MasteryTrials
		assert.Equal(t, tc.mask&15, view.Mask)
		assert.Equal(t, tc.mask == 15 || tc.mask == 31, view.Graduated)
		assert.Equal(t, tc.mask == 31, view.GraduationClaimed)
		_, err = save.HeroApply(a, 0, day, 0)
		require.ErrorIs(t, err, ErrUnavailable)
		before.Stone += tc.stone
		before.Herb += tc.herb
		assert.Equal(t, before, save.Sect.Res)
		assert.Equal(t, essence+tc.essence, save.Hero.Essence)
	}
	save.Hero.RollDaily("2026-12-26")
	assert.Equal(t, 31, save.Hero.MasteryMask)
	assert.Equal(t, HeroStats{}, save.Hero.Stats)
	assert.Nil(t, save.Hero.Battle)
}

func TestMasteryTrialRejectsInvalidOrIncompleteClaims(t *testing.T) {
	save := newHeroSave(t, dungeon.ClassWarrior)
	h, s := save.Hero, save.Sect
	s.Res = Cost{Stone: 13, Herb: 9}
	h.Essence = 2
	for _, tc := range []struct {
		index, mask int
		want        error
	}{
		{-1, 0, ErrAction}, {5, 15, ErrAction}, {math.MaxInt, 0, ErrAction},
		{4, 14, ErrUnavailable}, {4, 13, ErrUnavailable}, {4, 11, ErrUnavailable}, {4, 7, ErrUnavailable},
	} {
		h.MasteryMask = tc.mask
		_, err := save.HeroApply(HeroAction{Type: "claim_mastery_trial", Index: tc.index}, 0, "2026-12-25", 0)
		require.ErrorIs(t, err, tc.want)
		assert.Equal(t, tc.mask, h.MasteryMask)
		assert.Equal(t, Cost{Stone: 13, Herb: 9}, s.Res)
		assert.Equal(t, 2, h.Essence)
	}
	h.MasteryMask = 15
	s.Res.Herb = math.MaxInt - 119
	_, err := save.HeroApply(HeroAction{Type: "claim_mastery_trial", Index: 4}, 0, "2026-12-25", 0)
	require.ErrorIs(t, err, ErrItemLimit)
	assert.Equal(t, 15, h.MasteryMask)
	assert.Equal(t, Cost{Stone: 13, Herb: math.MaxInt - 119}, s.Res)
	assert.Equal(t, 2, h.Essence)
}
