package doufa

import (
	"slices"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestRiftSynergyTiers(t *testing.T) {
	cases := []struct {
		tag        string
		boons      []string
		two, three RiftSynergyEffects
	}{
		{"sword", []string{"edge", "reach", "star_pierce"},
			RiftSynergyEffects{Mods: Mods{Damage: 12}},
			RiftSynergyEffects{Mods: Mods{Damage: 25, Reach: 20}}},
		{"thunder", []string{"focus", "lotus", "void_focus"},
			RiftSynergyEffects{Mods: Mods{Focus: 10, Pierce: 1}},
			RiftSynergyEffects{Mods: Mods{Focus: 20, Pierce: 2, Regen: 30}}},
		{"vital", []string{"vigor", "aegis", "jade_barrier"},
			RiftSynergyEffects{Mods: Mods{Ward: 1}, RoomHealPct: 8},
			RiftSynergyEffects{Mods: Mods{Ward: 2}, RoomHealPct: 15}},
		{"wind", []string{"swift", "dash", "gale_step"},
			RiftSynergyEffects{Mods: Mods{Speed: 10, Dodge: 12}},
			RiftSynergyEffects{Mods: Mods{Speed: 20, Dodge: 20, Haste: 10}}},
	}
	for index, tc := range cases {
		t.Run(tc.tag, func(t *testing.T) {
			for n, want := range []RiftSynergy{
				{Tag: tc.tag, NextNeed: 2},
				{Tag: tc.tag, Count: 1, NextNeed: 1},
				{Tag: tc.tag, Count: 2, Tier: 1, NextNeed: 1, ActiveEffects: tc.two},
				{Tag: tc.tag, Count: 3, Tier: 2, ActiveEffects: tc.three},
			} {
				got := ComputeRiftSynergies(tc.boons[:n])
				require.Len(t, got, 4)
				assert.Equal(t, want, got[index])
			}
		})
	}
}

func TestRiftSynergyBuildIsDeterministic(t *testing.T) {
	r, err := NewRun(17, "mage", map[string]int{"might": 1})
	require.NoError(t, err)
	r.Blessings = []string{"swift", "edge", "gale", "reach", "fury"}
	want := r.Synergies()
	require.Len(t, want, 4)
	assert.Equal(t, 2, want[0].Tier)
	assert.Equal(t, 1, want[3].Tier)
	reordered := slices.Clone(r.Blessings)
	slices.Reverse(reordered)
	assert.Equal(t, want, ComputeRiftSynergies(append(reordered, "unknown", "swift")))
	assert.Equal(t, want, r.Synergies())
	assert.Equal(t, Mods{Damage: 64, Haste: 10, Reach: 45, Speed: 32, Dodge: 24}, r.Mods())

	snapshot, err := common.Marshal(r)
	require.NoError(t, err)
	var restored Run
	require.NoError(t, common.Unmarshal(snapshot, &restored))
	require.NoError(t, r.Enter(0, 100))
	require.NoError(t, restored.Enter(0, 100))
	assert.Equal(t, r.Room, restored.Room)
	assert.Equal(t, r.Mods(), r.Room.Setup.Mods)
}

func TestRiftSynergyFullBuildLimits(t *testing.T) {
	talents := map[string]int{}
	for _, talent := range content.Talents {
		talents[talent.Id] = len(talent.Costs)
	}
	r, err := NewRun(42, "warrior", talents)
	require.NoError(t, err)
	r.Blessings = nil
	for _, b := range content.Blessings {
		r.Blessings = append(r.Blessings, b.Id)
	}
	total := 0
	for _, s := range r.Synergies() {
		assert.Equal(t, 2, s.Tier)
		assert.Zero(t, s.NextNeed)
		total += s.Count
	}
	assert.Equal(t, len(content.Blessings), total, "every blessing has a recognized tag")
	require.NoError(t, r.Enter(0, 1))
	setup := r.Room.Setup
	assert.Equal(t, Mods{Damage: 92, Speed: 69, Haste: 48, Pierce: 5, Regen: 185, Vigor: 134, Dodge: 80, Focus: 80, Reach: 65, Ward: 5}, setup.Mods)
	assert.True(t, setup.Mods.valid())
	_, err = New(r.Room.Seed, setup)
	require.NoError(t, err)
	setup.Mods.Focus++
	_, err = Replay(r.Room.Seed, setup, nil)
	assert.ErrorIs(t, err, ErrSetup, "replay still rejects invalid snapshots")
}

func TestRiftSynergyHealOnVictoryOnly(t *testing.T) {
	for _, tc := range []struct {
		boons []string
		pct   int
	}{{[]string{"vigor", "aegis"}, 8}, {[]string{"vigor", "aegis", "spring"}, 15}} {
		r, err := NewRun(5, "warrior", nil)
		require.NoError(t, err)
		r.Blessings, r.HP = tc.boons, 10
		require.NoError(t, r.Enter(0, 1))
		require.NoError(t, r.Retreat(2))
		assert.Equal(t, 10, r.Room.Setup.HP)
		require.NoError(t, r.Clear(won(25, 0), 3))
		assert.Equal(t, 25+r.MaxHP()*tc.pct/100, r.HP)
		require.ErrorIs(t, r.Clear(won(25, 0), 4), ErrRunAction)
		assert.Equal(t, 25+r.MaxHP()*tc.pct/100, r.HP)
	}
	r, err := NewRun(5, "warrior", nil)
	require.NoError(t, err)
	r.Blessings = []string{"vigor", "aegis"}
	require.NoError(t, r.Enter(0, 1))
	require.NoError(t, r.Clear(won(r.MaxHP()-1, 0), 2))
	assert.Equal(t, r.MaxHP(), r.HP)
}

func TestRiftSynergyLegacyRunKeepsOriginalRules(t *testing.T) {
	var r Run
	require.NoError(t, common.UnmarshalJsonStr(`{"v":2,"rng":7,"cls":"warrior","floor":1,"hp":60,"weapons":["sword"],"blessings":["edge","reach","vigor","aegis"],"choices":["fight"]}`, &r))
	require.NoError(t, r.ValidatePlaying())
	assert.Empty(t, r.Synergies())
	require.NoError(t, r.Enter(0, 1))
	assert.Equal(t, Mods{Damage: 20, Reach: 25, Vigor: 55, Ward: 1}, r.Room.Setup.Mods)
	require.NoError(t, r.Clear(won(25, 0), 2))
	assert.Equal(t, 25, r.HP)
}

func TestRiftSynergyLegacyBlessingStack(t *testing.T) {
	// 旧存档按条目叠加生命上限。去重会让原本合法的满血对局在读档校验时作废。
	var legacy Run
	require.NoError(t, common.UnmarshalJsonStr(`{"v":2,"rng":7,"cls":"warrior","floor":1,"weapons":["sword"],"blessings":["vigor","vigor"],"choices":["fight"]}`, &legacy))
	legacy.HP = content.Classes[legacy.Class].HP + 50
	require.NoError(t, legacy.ValidatePlaying())
	require.NoError(t, legacy.Enter(0, 1))
	assert.Equal(t, Mods{Vigor: 50}, legacy.Room.Setup.Mods)
	assert.Equal(t, legacy.HP, legacy.Room.Setup.HP)

	fresh, err := NewRun(7, legacy.Class, nil)
	require.NoError(t, err)
	fresh.Blessings = slices.Clone(legacy.Blessings)
	assert.Equal(t, Mods{Vigor: 25}, fresh.Mods(), "new runs count each distinct blessing only once")
}
