package wendao

import (
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestSectThemeSave23(t *testing.T) {
	save, err := ParseSave(`{"schema":23,"sect":{"buildings":{"hall":6},"res":{"stone":4800,"rep":520}}}`)
	require.NoError(t, err)
	require.NotNil(t, save.Sect)
	view := save.Sect.View(0).CourtyardThemes
	assert.Equal(t, "bamboo", view.Active)
	assert.Equal(t, []string{"bamboo"}, view.Unlocked)
	assert.Equal(t, []SectThemeSpec{
		{Key: "bamboo", MinHall: 1},
		{Key: "crimson", MinHall: 2, Cost: Cost{Stone: 1200, Rep: 120}},
		{Key: "frost", MinHall: 4, Cost: Cost{Stone: 2600, Rep: 280}},
		{Key: "starlight", MinHall: 6, Cost: Cost{Stone: 4800, Rep: 520}},
	}, view.Catalog)
	data, err := save.Encode()
	require.NoError(t, err)
	assert.NotContains(t, data, `"theme":`)
	assert.NotContains(t, data, `"themes":`)
	assert.NotContains(t, data, `"courtyard_themes":`)

	_, err = save.Sect.Apply(Action{Type: "unlock_sect_theme", Key: "starlight"}, 0)
	require.NoError(t, err)
	_, err = save.Sect.Apply(Action{Type: "set_sect_theme", Key: "starlight"}, 0)
	require.NoError(t, err)
	data, err = save.Encode()
	require.NoError(t, err)
	restored, err := ParseSave(data)
	require.NoError(t, err)
	assert.Equal(t, 23, restored.Schema)
	assert.Equal(t, "starlight", restored.Sect.Theme)
	assert.Equal(t, []string{"starlight"}, restored.Sect.Themes)
	assert.Equal(t, Cost{}, restored.Sect.Res)

	// 损坏的旧选择不授予所有权，图录仍按门槛排序。
	restored.Sect.Themes = []string{"starlight", "unknown", "crimson", "bamboo", "crimson"}
	restored.Sect.Theme = "frost"
	view = restored.Sect.SectThemeView()
	assert.Equal(t, "bamboo", view.Active)
	assert.Equal(t, []string{"bamboo", "crimson", "starlight"}, view.Unlocked)
	_, err = restored.Sect.Apply(Action{Type: "set_sect_theme", Key: "unknown"}, 0)
	assert.ErrorIs(t, err, ErrAction)
}

func TestSectThemeUnlockAndSwitch(t *testing.T) {
	const now = 1700000000
	for _, tc := range []struct {
		key              string
		hall, stone, rep int
	}{
		{"crimson", 2, 1200, 120},
		{"frost", 4, 2600, 280},
		{"starlight", 6, 4800, 520},
	} {
		t.Run(tc.key, func(t *testing.T) {
			s := NewSect(13, now)
			s.Buildings[BuildingHall] = tc.hall - 1
			s.Res = Cost{Stone: tc.stone, Rep: tc.rep, Herb: 15, Ore: 17}
			s.Stats.Missions = 1
			unlock := Action{Type: "unlock_sect_theme", Key: tc.key}
			apply := Action{Type: "set_sect_theme", Key: tc.key}
			full := s.Res
			_, err := s.Apply(unlock, now)
			require.ErrorIs(t, err, ErrUnavailable)
			assert.Equal(t, full, s.Res)
			s.Buildings[BuildingHall] = tc.hall
			_, err = s.Apply(apply, now)
			require.ErrorIs(t, err, ErrUnavailable)
			for _, short := range []Cost{{Stone: tc.stone - 1, Rep: tc.rep}, {Stone: tc.stone, Rep: tc.rep - 1}} {
				s.Res = short
				_, err = s.Apply(unlock, now)
				require.ErrorIs(t, err, ErrCost)
				assert.Equal(t, short, s.Res)
				assert.Empty(t, s.Themes)
			}
			s.Res = full
			before := s.View(now)
			events, err := s.Apply(unlock, now)
			require.NoError(t, err)
			assert.Equal(t, []Ev{
				{K: "res", S: "stone", N: -tc.stone},
				{K: "res", S: "rep", N: -tc.rep},
				{K: "sect_theme_unlock", S: tc.key},
			}, events)
			assert.Equal(t, "bamboo", s.SectThemeView().Active)
			assert.Equal(t, []string{"bamboo", tc.key}, s.SectThemeView().Unlocked)
			_, err = s.Apply(unlock, now)
			require.ErrorIs(t, err, ErrUnavailable)
			events, err = s.Apply(apply, now)
			require.NoError(t, err)
			assert.Equal(t, []Ev{{K: "sect_theme_set", S: tc.key}}, events)
			after := s.View(now)
			assert.Equal(t, tc.key, after.CourtyardThemes.Active)
			assert.Equal(t, before.Rates, after.Rates)
			assert.Equal(t, before.Power, after.Power)
			assert.Equal(t, before.Disciples, after.Disciples)
			assert.Nil(t, after.PendingStory)
			_, err = s.Apply(Action{Type: "set_sect_theme", Key: "bamboo"}, now)
			require.NoError(t, err)
			assert.Equal(t, "bamboo", s.SectThemeView().Active)
			assert.Empty(t, s.Theme)
			assert.Equal(t, Cost{Herb: 15, Ore: 17}, s.Res)
		})
	}
}

func TestSectThemeInvalidActions(t *testing.T) {
	const now = 1700000000
	s := NewSect(7, now)
	_, err := s.Apply(Action{Type: "unlock_sect_theme", Key: "bamboo"}, now)
	assert.ErrorIs(t, err, ErrUnavailable)
	for _, action := range []string{"unlock_sect_theme", "set_sect_theme"} {
		_, err = s.Apply(Action{Type: action, Key: "unknown"}, now)
		assert.ErrorIs(t, err, ErrAction)
		_, err = NewStorehouse(7, now).Apply(Action{Type: action, Key: "bamboo"}, now)
		assert.ErrorIs(t, err, ErrUnavailable)
	}
}
