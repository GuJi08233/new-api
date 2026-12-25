package main

import (
	"testing"

	"github.com/QuantumNous/new-api/pkg/doufa"
	"github.com/QuantumNous/new-api/pkg/dungeon"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestRiftScenariosPairedRooms(t *testing.T) {
	type key struct {
		class, training, kind string
		step                  int
		seed                  uint32
	}
	actual := make(map[key]map[string]doufa.Setup)
	paired := make(map[key]map[string]doufa.Setup)
	var fourthBoss bool
	for _, s := range riftScenarios() {
		_, err := doufa.New(1, s.Setup)
		require.NoError(t, err, "%s %s %s", s.ID, s.Variant, s.Comparison)
		if s.Floor != 3 {
			assert.Equal(t, "actual", s.Comparison)
			assert.Equal(t, "new", s.Variant)
			if s.Floor == 4 && s.Kind == "boss" {
				fourthBoss = true
				assert.Equal(t, "bamboo", s.Setup.Room)
				assert.Equal(t, [][]doufa.Group{{{Foe: "fox_emperor", N: 1}}}, s.Setup.Waves)
			}
			continue
		}

		k := key{s.Class, s.Training, s.Kind, s.Step, s.RunSeed}
		group := actual
		if s.Comparison == "paired" {
			group = paired
		} else {
			require.Equal(t, "actual", s.Comparison)
		}
		if group[k] == nil {
			group[k] = make(map[string]doufa.Setup)
		}
		require.NotContains(t, group[k], s.Variant, "%+v %s", k, s.Comparison)
		group[k][s.Variant] = s.Setup
	}
	require.True(t, fourthBoss)
	// 每流派两种培养，普通两步和精英各三个开局种子，首领一个。
	require.Len(t, actual, len(dungeon.Classes)*2*(3*3+1))
	require.Len(t, paired, len(actual))
	// 同种子在真实精英房中仍应各自抽图。
	elite := actual[key{"warrior", "fresh", "elite", 4, 3}]
	assert.Equal(t, "bamboo", elite["old"].Room)
	assert.Equal(t, "frost", elite["new"].Room)
	for k, rooms := range actual {
		require.Len(t, rooms, 2, "%+v", k)
		require.Len(t, paired[k], 2, "%+v", k)
		for _, variant := range []string{"old", "new"} {
			require.Contains(t, rooms, variant)
			require.Contains(t, paired[k], variant)
			want := rooms[variant]
			want.Room = "glade"
			assert.Equal(t, want, paired[k][variant], "%+v %s", k, variant)
		}
		old, current := paired[k]["old"], paired[k]["new"]
		old.Waves, current.Waves = nil, nil
		assert.Equal(t, old, current, "%+v", k)
		if k.kind == "boss" {
			assert.Equal(t, "glade", rooms["old"].Room)
			assert.Equal(t, [][]doufa.Group{{{Foe: "slime_king", N: 1}}}, rooms["old"].Waves)
			assert.Equal(t, "ruins", rooms["new"].Room)
			assert.Equal(t, [][]doufa.Group{{{Foe: "abyss_drake", N: 1}}}, rooms["new"].Waves)
		}
	}
}
