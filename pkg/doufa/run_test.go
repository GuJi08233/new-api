package doufa

import (
	"slices"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// won 是一间打完的房：剩多少生命与灵力(灵力存成百分之一点)、打了几帧、杀了几只、拾了几块灵石。
func won(hp, mp int) *Fight {
	return &Fight{Over: true, Won: true, P: Player{HP: hp, MP: mp * 100}, Tick: 900, Kills: 6, Stones: 3}
}

func TestRunValidatePlaying(t *testing.T) {
	var missing *Run
	assert.Error(t, missing.ValidatePlaying())
	for _, tc := range []struct {
		name  string
		edit  func(*Run)
		valid bool
	}{
		{"boss blessing", func(r *Run) {
			r.Floor, r.Step, r.Cleared = 2, -1, 2
			r.Choices, r.Offer = nil, &Offer{Kind: "blessing", Items: []string{content.Blessings[0].Id}}
		}, true},
		{"empty blessing after first fight", func(r *Run) {
			r.Cleared, r.Choices, r.Offer = 1, nil, &Offer{Kind: "blessing"}
		}, true},
		{"legacy pools", func(r *Run) { r.Pools, r.Floor, r.Cleared = 0, 3, 3 }, true},
		{"old version", func(r *Run) { r.V-- }, false},
		{"already over", func(r *Run) { r.Over = true }, false},
		{"unknown class", func(r *Run) { r.Class = "unknown" }, false},
		{"negative tribulation", func(r *Run) { r.Tribulation = -1 }, false},
		{"excess tribulation", func(r *Run) { r.Tribulation = MaxTribulation + 1 }, false},
		{"no floor", func(r *Run) { r.Floor = 0 }, false},
		{"no clears", func(r *Run) { r.Floor, r.Cleared = 2, 0 }, false},
		{"missing first fight", func(r *Run) { r.Floor, r.Cleared = 2, 1 }, false},
		{"too many clears", func(r *Run) { r.Step, r.Cleared = 1, 3 }, false},
		{"first floor negative step", func(r *Run) { r.Step, r.Offer = -1, &Offer{Kind: "blessing"} }, false},
		{"missing boss offer", func(r *Run) { r.Floor, r.Step, r.Cleared = 2, -1, 2 }, false},
		{"wrong boss offer", func(r *Run) {
			r.Floor, r.Step, r.Cleared, r.Offer = 2, -1, 2, &Offer{Kind: "weapon"}
		}, false},
		{"step beyond boss", func(r *Run) { r.Step = FloorSteps }, false},
		{"negative kills", func(r *Run) { r.Kills = -1 }, false},
		{"negative stones", func(r *Run) { r.Stones = -1 }, false},
		{"negative ticks", func(r *Run) { r.Ticks = -1 }, false},
		{"excess items", func(r *Run) { r.Used = ItemsPerRun + 1 }, false},
		{"excess retreats", func(r *Run) { r.Retreats = r.MaxRetreats() + 1 }, false},
		{"invalid room", func(r *Run) { r.Room = &RunRoom{Kind: "fight"} }, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			run, err := NewRun(7, "warrior", nil)
			require.NoError(t, err)
			tc.edit(run)
			if !tc.valid {
				assert.Error(t, run.ValidatePlaying())
				return
			}
			require.NoError(t, run.ValidatePlaying())
			if run.Offer != nil {
				require.NoError(t, run.Pick(-1, 0))
				require.NoError(t, run.ValidatePlaying())
			} else {
				assert.Equal(t, "mist", run.PoolKey())
			}
		})
	}
}

// 一轮从满状态开始，第一步只有一间战斗房；进去以后按这一重的敌人与房间开局，带上生命、灵力、法宝与祝福。
func TestRunStartsWithAFightRoom(t *testing.T) {
	run, err := NewRun(7, "ranger", nil)
	require.NoError(t, err)
	spec := content.Classes["ranger"]
	assert.Equal(t, spec.HP, run.HP)
	assert.Equal(t, spec.Weapons, run.Weapons)
	assert.Equal(t, []string{"fight"}, run.Choices)
	_, err = NewRun(7, "monk", nil)
	assert.ErrorIs(t, err, ErrSetup)

	require.NoError(t, run.Enter(0, 1000))
	require.NotNil(t, run.Room)
	assert.Equal(t, "fight", run.Room.Kind)
	assert.Equal(t, int64(1000), run.Room.Issued)
	setup := run.Room.Setup
	assert.Contains(t, floorPools[0].Rooms, setup.Room)
	assert.Len(t, setup.Waves, 2)
	for _, wave := range setup.Waves {
		n := 0
		for _, g := range wave {
			assert.Contains(t, floorPools[0].Foes, g.Foe)
			n += g.N
		}
		assert.GreaterOrEqual(t, n, 3)
		assert.LessOrEqual(t, n, 4)
	}
	assert.Equal(t, FoeScale{HP: 100, Dmg: 100}, setup.Scale)
	_, err = New(run.Room.Seed, setup)
	require.NoError(t, err, "the server's setup opens in the fight rules")
	assert.ErrorIs(t, run.Enter(0, 1000), ErrRunAction, "a room in progress blocks the next one")
}

// 打赢一间房记下剩下的生命与灵力、击杀和灵石，然后给出下一步；倒下就结束这一轮。没打完的房不能记。
func TestRunClearsRooms(t *testing.T) {
	run, err := NewRun(11, "warrior", nil)
	require.NoError(t, err)
	assert.ErrorIs(t, run.Clear(won(10, 10), 0), ErrRunAction, "no room to clear")
	require.NoError(t, run.Enter(0, 0))
	assert.ErrorIs(t, run.Clear(&Fight{}, 0), ErrRunAction, "the room is not over")
	require.NoError(t, run.Clear(won(77, 40), 0))
	assert.Equal(t, 77, run.HP)
	assert.Equal(t, 40, run.MP)
	assert.Equal(t, 1, run.Cleared)
	assert.Equal(t, 6, run.Kills)
	assert.Equal(t, 3, run.Stones)
	if run.Offer != nil {
		require.NoError(t, run.Pick(0, 0))
	}
	assert.Equal(t, 1, run.Step)
	assert.NotEmpty(t, run.Choices)

	for run.Room == nil {
		i := indexOf(run.Choices, "fight")
		if i < 0 {
			i = indexOf(run.Choices, "elite")
		}
		require.GreaterOrEqual(t, i, 0, "every step offers a fight: %v", run.Choices)
		require.NoError(t, run.Enter(i, 0))
	}
	require.NoError(t, run.Clear(&Fight{Over: true, Tick: 300, P: Player{HP: 0}}, 0))
	assert.True(t, run.Over)
	assert.Zero(t, run.HP)
	assert.ErrorIs(t, run.Enter(0, 0), ErrRunAction)
	assert.ErrorIs(t, run.Abandon(), ErrRunAction)
}

func indexOf(list []string, v string) int {
	for i, s := range list {
		if s == v {
			return i
		}
	}
	return -1
}

// 每重最后一步只有首领；打倒首领回血、进下一重，并给三选一的祝福；下一重的敌人换成赤炎窟的，强度更高。
func TestRunBossLeadsToTheNextFloor(t *testing.T) {
	run, err := NewRun(5, "mage", nil)
	require.NoError(t, err)
	run.Step = FloorSteps - 2
	run.Choices = nil
	run.next()
	assert.Equal(t, []string{"boss"}, run.Choices)
	require.NoError(t, run.Enter(0, 0))
	assert.Equal(t, [][]Group{{{Foe: "slime_king", N: 1}}}, run.Room.Setup.Waves)
	assert.Equal(t, "glade", run.Room.Setup.Room)

	require.NoError(t, run.Clear(won(20, 0), 0))
	assert.Equal(t, 2, run.Floor)
	assert.Equal(t, min(run.MaxHP(), 20+run.MaxHP()*bossHeal/100), run.HP)
	require.NotNil(t, run.Offer)
	assert.Equal(t, "blessing", run.Offer.Kind)
	assert.Len(t, run.Offer.Items, 3)
	assert.Equal(t, FloorSteps, run.Score(), "a beaten boss counts as a whole floor")
	blessing := run.Offer.Items[1]
	require.NoError(t, run.Pick(1, 0))
	assert.Equal(t, []string{blessing}, run.Blessings)
	assert.Equal(t, 0, run.Step)

	for run.Room == nil {
		i := indexOf(run.Choices, "fight")
		if i < 0 {
			i = indexOf(run.Choices, "elite")
		}
		require.NoError(t, run.Enter(i, 0))
	}
	setup := run.Room.Setup
	assert.Equal(t, FoeScale{HP: 130, Dmg: 112}, setup.Scale)
	for _, wave := range setup.Waves {
		for _, g := range wave {
			assert.Contains(t, append(floorPools[1].Foes, floorPools[1].Elite), g.Foe)
		}
	}
	assert.Equal(t, run.Mods(), setup.Mods)
}

// 新局按五重轮换，旧局保留开局时的敌人表和地图。
func TestRunFloorEnemies(t *testing.T) {
	fresh, err := NewRun(5, "mage", nil)
	require.NoError(t, err)
	assert.Equal(t, len(floorPools), fresh.Pools)

	cases := []struct {
		name  string
		pools int
		floor int
		boss  string
		room  string
		scale FoeScale
	}{
		{"third floor", len(floorPools), 3, "abyss_drake", "ruins", FoeScale{HP: 160, Dmg: 124}},
		{"fourth floor wanyao", len(floorPools), 4, "fox_emperor", "bamboo", FoeScale{HP: 190, Dmg: 136}},
		{"fifth floor jiuyou", len(floorPools), 5, "patriarch", "altar", FoeScale{HP: 220, Dmg: 148}},
		{"sixth floor cycles to mist", len(floorPools), 6, "slime_king", "glade", FoeScale{HP: 250, Dmg: 160}},
		{"legacy 3-pool fourth floor", 3, 4, "flame_lord", "cavern", FoeScale{HP: 190, Dmg: 136}},
		{"legacy 0-pool third floor", 0, 3, "slime_king", "glade", FoeScale{HP: 160, Dmg: 124}},
		{"legacy 0-pool fourth floor", 0, 4, "flame_lord", "cavern", FoeScale{HP: 190, Dmg: 136}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			run, err := NewRun(5, "mage", nil)
			require.NoError(t, err)
			run.Pools, run.Floor, run.Step, run.Choices = tc.pools, tc.floor, FloorSteps-1, []string{"boss"}
			require.NoError(t, run.Enter(0, 0))
			require.NotNil(t, run.Room)
			assert.Equal(t, [][]Group{{{Foe: tc.boss, N: 1}}}, run.Room.Setup.Waves)
			assert.Equal(t, tc.room, run.Room.Setup.Room)
			assert.Equal(t, tc.scale, run.Room.Setup.Scale)
			_, err = New(run.Room.Seed, run.Room.Setup)
			require.NoError(t, err)
		})
	}

	// 固定开局种子，校验真实地图和波次，防止同图模拟影响线上抽取。
	waves := [][]Group{
		{{Foe: "void_walker", N: 1}, {Foe: "soul_eater", N: 1}, {Foe: "nether_hound", N: 3}},
		{{Foe: "abyss_guard", N: 1}, {Foe: "nether_hound", N: 2}, {Foe: "hungry_ghost", N: 2}},
		{{Foe: "void_walker", N: 1}, {Foe: "soul_eater", N: 2}, {Foe: "nether_hound", N: 2}, {Foe: "lich", N: 1}},
	}
	for _, tc := range []struct {
		kind  string
		step  int
		waves [][]Group
	}{
		{"fight", 1, waves[:2]},
		{"elite", 4, waves},
	} {
		run, err := NewRun(3, "warrior", nil)
		require.NoError(t, err)
		run.Floor, run.Step, run.Choices = 3, tc.step, []string{tc.kind}
		require.NoError(t, run.Enter(0, 0))
		require.NotNil(t, run.Room)
		assert.Equal(t, "frost", run.Room.Setup.Room, tc.kind)
		assert.Equal(t, tc.waves, run.Room.Setup.Waves, tc.kind)
		_, err = New(run.Room.Seed, run.Room.Setup)
		require.NoError(t, err)
	}

	// PoolKey follows floorPools and respects legacy Pools snapshot.
	poolCases := []struct {
		pools int
		floor int
		key   string
	}{
		{len(floorPools), 1, "mist"},
		{len(floorPools), 2, "flame"},
		{len(floorPools), 3, "nether"},
		{len(floorPools), 4, "wanyao"},
		{len(floorPools), 5, "jiuyou"},
		{len(floorPools), 6, "mist"},
		{3, 3, "nether"},
		{3, 4, "flame"},
		{2, 3, "mist"},
		{0, 3, "mist"},
	}
	for _, tc := range poolCases {
		r, err := NewRun(7, "warrior", nil)
		require.NoError(t, err)
		r.Pools, r.Floor = tc.pools, tc.floor
		assert.Equal(t, tc.key, r.PoolKey())
	}

	// RestHealPct and RestHealHP reflect the medic talent and clamp at MaxHP.
	healer, err := NewRun(7, "warrior", map[string]int{"medic": 1})
	require.NoError(t, err)
	assert.Equal(t, restHeal+10, healer.RestHealPct())
	assert.Zero(t, healer.RestHealHP(), "full HP heals 0")
	healer.HP = healer.MaxHP() - 10
	assert.Equal(t, 10, healer.RestHealHP(), "clamps to missing HP")
	healer.HP = 10
	assert.Equal(t, healer.MaxHP()*(restHeal+10)/100, healer.RestHealHP())
}

// 祝福叠成加成并进到开局里，生命上限跟着变；宝库的法宝换掉指定的那一件；静修回血；不要也可以。
func TestRunOffersAndRest(t *testing.T) {
	run, err := NewRun(3, "warrior", nil)
	require.NoError(t, err)
	run.Blessings = []string{"edge", "vigor", "ward"}
	assert.Equal(t, Mods{Damage: 20, Vigor: 25, Ward: 1}, run.Mods())
	assert.Equal(t, content.Classes["warrior"].HP+25, run.MaxHP())

	run.Choices = []string{"treasure"}
	require.NoError(t, run.Enter(0, 0))
	require.NotNil(t, run.Offer)
	assert.Equal(t, "weapon", run.Offer.Kind)
	require.Len(t, run.Offer.Items, 2)
	for _, w := range run.Offer.Items {
		assert.NotContains(t, run.Weapons, w, "the treasury offers weapons not already carried")
	}
	assert.ErrorIs(t, run.Pick(0, 2), ErrRunAction, "only two slots")
	picked := run.Offer.Items[0]
	kept := run.Weapons[0]
	require.NoError(t, run.Pick(0, 1))
	assert.Equal(t, []string{kept, picked}, run.Weapons)

	run.HP = 10
	run.Choices = []string{"rest"}
	require.NoError(t, run.Enter(0, 0))
	assert.Equal(t, 10+run.MaxHP()*restHeal/100, run.HP)

	run.Choices = []string{"shrine"}
	require.NoError(t, run.Enter(0, 0))
	require.NotNil(t, run.Offer)
	for _, b := range run.Offer.Items {
		assert.NotContains(t, run.Blessings, b, "a blessing is offered once")
	}
	require.NoError(t, run.Pick(-1, 0))
	assert.Nil(t, run.Offer)
	assert.Len(t, run.Blessings, 3)
}

// 同一个种子走同样的一轮：房间、敌人、选项都一样，服务端重启以后读回来的状态接着走也一样。
func TestRunIsDeterministic(t *testing.T) {
	play := func() []string {
		run, err := NewRun(99, "ranger", nil)
		require.NoError(t, err)
		var trace []string
		for step := 0; step < 12 && !run.Over; step++ {
			if run.Offer != nil {
				require.NoError(t, run.Pick(0, 1))
				continue
			}
			require.NoError(t, run.Enter(0, 0))
			if run.Room != nil {
				trace = append(trace, run.Room.Setup.Room)
				require.NoError(t, run.Clear(won(50, 50), 0))
			}
			trace = append(trace, run.Choices...)
		}
		return trace
	}
	assert.Equal(t, play(), play())
}

// 祝福、宝库与每一重的敌人和房间都要认识，祝福的加成要在规则允许的范围里，否则发出去的房间开不了局。
func TestRunContentIsKnown(t *testing.T) {
	seen := map[string]bool{}
	all := Mods{}
	for _, b := range content.Blessings {
		assert.False(t, seen[b.Id], b.Id)
		seen[b.Id] = true
		assert.True(t, b.Mods.valid(), b.Id)
		all.Damage += b.Mods.Damage
		all.Speed += b.Mods.Speed
		all.Haste += b.Mods.Haste
		all.Pierce += b.Mods.Pierce
		all.Regen += b.Mods.Regen
		all.Vigor += b.Mods.Vigor
		all.Dodge += b.Mods.Dodge
		all.Focus += b.Mods.Focus
		all.Reach += b.Mods.Reach
		all.Ward += b.Mods.Ward
	}
	for _, talent := range content.Talents {
		all.add(talent.Mods, len(talent.Costs))
	}
	assert.True(t, all.valid(), "every blessing and every talent level together stay within the rules")
	for _, w := range content.WeaponPool {
		assert.Contains(t, content.Weapons, w)
	}
	require.NoError(t, validateFloorPools(floorPools, content))
	require.NoError(t, validateFloorPools(floorPools[:2], content))
}

func TestValidateFloorPools(t *testing.T) {
	for _, pools := range [][]floorPool{nil, floorPools[:1]} {
		err := validateFloorPools(pools, content)
		require.Error(t, err)
		assert.ErrorContains(t, err, "floorPools")
	}
	cases := []struct {
		name   string
		change func(*floorPool, *Content)
		field  string
		id     string
	}{
		{"empty rooms", func(p *floorPool, _ *Content) { p.Rooms = nil }, "Rooms", ""},
		{"empty foes", func(p *floorPool, _ *Content) { p.Foes = nil }, "Foes", ""},
		{"unknown room", func(p *floorPool, _ *Content) { p.Rooms = []string{"missing"} }, "Rooms", "missing"},
		{"empty template", func(_ *floorPool, c *Content) { c.Rooms["frost"] = nil }, "Rooms", "frost"},
		{"no interior", func(_ *floorPool, c *Content) { c.Rooms["frost"] = []string{"##", "#P", "##"} }, "Rooms", "frost"},
		{"ragged rows", func(_ *floorPool, c *Content) { c.Rooms["frost"] = []string{"###", "#P#", "##"} }, "Rooms", "frost"},
		{"no player", func(_ *floorPool, c *Content) { c.Rooms["frost"] = []string{"###", "#.#", "###"} }, "Rooms", "frost"},
		{"unknown boss room", func(p *floorPool, _ *Content) { p.BossRoom = "missing" }, "BossRoom", "missing"},
		{"no boss spawn", func(p *floorPool, c *Content) { c.Rooms[p.BossRoom] = []string{"###", "#P#", "###"} }, "BossRoom", "ruins"},
		{"unknown foe", func(p *floorPool, _ *Content) { p.Foes = []string{"missing"} }, "Foes", "missing"},
		{"unknown elite", func(p *floorPool, _ *Content) { p.Elite = "missing" }, "Elite", "missing"},
		{"unknown boss", func(p *floorPool, _ *Content) { p.Boss = "missing" }, "Boss", "missing"},
		{"wrong boss AI", func(p *floorPool, _ *Content) { p.Boss = "slime" }, "AI", "slime"},
		{"missing skills", func(p *floorPool, c *Content) { c.Foes[p.Boss] = FoeSpec{AI: "boss"} }, "skills", "abyss_drake"},
		{"empty skills", func(p *floorPool, c *Content) { *c.Foes[p.Boss].Boss = BossSpec{} }, "skills", "abyss_drake"},
		{"unknown summon", func(p *floorPool, c *Content) { c.Foes[p.Boss].Boss.Summon.Kind = "missing" }, "summon.kind", "missing"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			pools := slices.Clone(floorPools)
			var c Content
			require.NoError(t, common.Unmarshal(contentJSON, &c))
			tc.change(&pools[2], &c)
			err := validateFloorPools(pools, &c)
			require.Error(t, err)
			assert.ErrorContains(t, err, "nether")
			assert.ErrorContains(t, err, tc.field)
			if tc.id != "" {
				assert.ErrorContains(t, err, tc.id)
			}
		})
	}
}

func TestExhaustedShrineAndTreasureFallback(t *testing.T) {
	run, err := NewRun(11, "warrior", nil)
	require.NoError(t, err)
	for _, b := range content.Blessings {
		run.Blessings = append(run.Blessings, b.Id)
	}
	assert.Empty(t, run.missingBlessings())
	// next() must not offer shrine when all blessings are owned.
	for i := 0; i < 15; i++ {
		run.Step = 1
		run.next()
		assert.NotContains(t, run.Choices, "shrine")
	}
	// Legacy choice "shrine" with 0 missing blessings heals 20% and advances instead of creating empty offer.
	run.HP = 50
	run.Step = 1
	run.Choices = []string{"shrine"}
	require.NoError(t, run.Enter(0, 0))
	assert.Nil(t, run.Offer)
	assert.Equal(t, 50+run.MaxHP()*20/100, run.HP)
	assert.NotEmpty(t, run.Choices)

	// Same fallback for exhausted treasure.
	run.Weapons = append([]string(nil), content.WeaponPool...)
	assert.Empty(t, run.missingWeapons())
	run.HP = 50
	run.Step = 1
	run.Choices = []string{"treasure"}
	require.NoError(t, run.Enter(0, 0))
	assert.Nil(t, run.Offer)
	assert.Equal(t, 50+run.MaxHP()*20/100, run.HP)
}

func TestShrineAfterFortuneGrantsLastBlessing(t *testing.T) {
	run, err := NewRun(11, "warrior", nil)
	require.NoError(t, err)
	run.Step = 1
	run.Choices = []string{"fight", "shrine"}
	for _, blessing := range content.Blessings[1:] {
		run.Blessings = append(run.Blessings, blessing.Id)
	}
	require.NoError(t, run.UseItem(ItemFortune))
	require.Contains(t, run.Blessings, content.Blessings[0].Id)
	run.HP = run.MaxHP() - 1

	require.NoError(t, run.Enter(1, 0))
	assert.Equal(t, run.MaxHP(), run.HP)
	assert.Equal(t, 2, run.Step)
	assert.Nil(t, run.Offer)
	assert.NotEmpty(t, run.Choices)
	assert.NotContains(t, run.Choices, "shrine")
}

func TestSavedEmptyBlessingOfferCanOnlyBeSkippedOnce(t *testing.T) {
	run, err := NewRun(11, "warrior", nil)
	require.NoError(t, err)
	run.Choices = nil
	run.Offer = &Offer{Kind: "blessing", Items: nil}
	run.HP = 50

	require.ErrorIs(t, run.Pick(0, 0), ErrRunAction)
	assert.Equal(t, 0, run.Step)
	assert.Equal(t, &Offer{Kind: "blessing"}, run.Offer)
	assert.Empty(t, run.Blessings)

	require.NoError(t, run.Pick(-1, 0))
	assert.Nil(t, run.Offer)
	assert.Equal(t, 1, run.Step)
	assert.NotEmpty(t, run.Choices)
	assert.Equal(t, 50, run.HP)
	assert.Empty(t, run.Blessings)
	require.ErrorIs(t, run.Pick(-1, 0), ErrRunAction)
	assert.Equal(t, 1, run.Step)
}

func TestNewBlessingsInContent(t *testing.T) {
	want := map[string]Mods{
		"star_pierce":  {Pierce: 2, Damage: 10},
		"gale_step":    {Speed: 15, Dodge: 15},
		"jade_barrier": {Ward: 2, Vigor: 35},
		"void_focus":   {Focus: 20, Regen: 25},
	}
	found := map[string]Mods{}
	for _, b := range content.Blessings {
		if _, ok := want[b.Id]; ok {
			found[b.Id] = b.Mods
		}
	}
	assert.Equal(t, want, found)

	run, err := NewRun(7, "warrior", nil)
	require.NoError(t, err)
	run.Blessings = []string{"star_pierce", "gale_step", "jade_barrier", "void_focus"}
	assert.Equal(t, Mods{Damage: 10, Speed: 15, Pierce: 2, Regen: 25, Vigor: 35, Dodge: 15, Focus: 20, Ward: 2}, run.Mods())
	assert.Equal(t, content.Classes["warrior"].HP+35, run.MaxHP())
}

func TestRunAltarEventRoom(t *testing.T) {
	run, err := NewRun(17, "warrior", map[string]int{"anchor": 1})
	require.NoError(t, err)
	assert.Equal(t, BaseRetreats+1+2, run.MaxRetreats())

	// Altar room appears naturally across non-boss steps.
	sawAltar := false
	for i := 0; i < 40 && !sawAltar; i++ {
		run.Step = 1
		run.next()
		if indexOf(run.Choices, "altar") >= 0 {
			sawAltar = true
		}
	}
	assert.True(t, sawAltar, "altar should appear in non-boss room choices")

	// Enter altar -> 3 deterministic choices, no combat room.
	run.Step = 1
	run.Choices = []string{"altar"}
	require.NoError(t, run.Enter(0, 100))
	assert.Nil(t, run.Room)
	require.NotNil(t, run.Offer)
	assert.Equal(t, "altar", run.Offer.Kind)
	assert.Equal(t, []string{AltarBloodPact, AltarSpiritSpring, AltarSoulForge}, run.Offer.Items)

	// blood_pact rejects when HP <= cost (never kills player).
	run.HP = 1
	assert.ErrorIs(t, run.Pick(0, 0), ErrRunAction)
	require.NotNil(t, run.Offer, "failed blood pact leaves altar offer open")
	assert.Equal(t, 1, run.HP)
	assert.Empty(t, run.Blessings)

	// blood_pact with HP == 2 pays 1 HP and grants 1 unowned blessing.
	run.HP = 2
	require.NoError(t, run.Pick(0, 0))
	assert.Nil(t, run.Offer)
	assert.Equal(t, 1, run.HP)
	assert.Len(t, run.Blessings, 1)

	// blood_pact at normal HP pays 20% current HP.
	run.HP = 100
	run.Step = 1
	run.Choices = []string{"altar"}
	require.NoError(t, run.Enter(0, 100))
	require.NoError(t, run.Pick(0, 0))
	assert.Equal(t, 80, run.HP)
	assert.Len(t, run.Blessings, 2)

	// spirit_spring restores 25% MaxHP + 50% MaxMP, clamped at max.
	run.HP = 10
	run.MP = 5
	run.Step = 1
	run.Choices = []string{"altar"}
	require.NoError(t, run.Enter(0, 100))
	require.NoError(t, run.Pick(1, 0))
	assert.Equal(t, 10+run.MaxHP()*25/100, run.HP)
	assert.Equal(t, 5+run.MaxMP()*50/100, run.MP)

	// soul_forge grants +1 Retreat (up to MaxRetreats) and +15 Stones.
	run.Retreats = run.MaxRetreats() - 1
	beforeStones := run.Stones
	run.Step = 1
	run.Choices = []string{"altar"}
	require.NoError(t, run.Enter(0, 100))
	require.NoError(t, run.Pick(2, 0))
	assert.Equal(t, run.MaxRetreats(), run.Retreats)
	assert.Equal(t, beforeStones+15, run.Stones)

	// At retreat cap, soul_forge caps retreats and still grants +15 Stones.
	run.Step = 1
	run.Choices = []string{"altar"}
	require.NoError(t, run.Enter(0, 100))
	require.NoError(t, run.Pick(2, 0))
	assert.Equal(t, run.MaxRetreats(), run.Retreats)
	assert.Equal(t, beforeStones+30, run.Stones)

	// Declining altar (-1) advances without modifying stats.
	hpBefore, mpBefore, stonesBefore := run.HP, run.MP, run.Stones
	run.Step = 1
	run.Choices = []string{"altar"}
	require.NoError(t, run.Enter(0, 100))
	require.NoError(t, run.Pick(-1, 0))
	assert.Nil(t, run.Offer)
	assert.Equal(t, hpBefore, run.HP)
	assert.Equal(t, mpBefore, run.MP)
	assert.Equal(t, stonesBefore, run.Stones)

	// When all blessings are already owned, blood_pact restores 15% MaxHP instead.
	run.Blessings = nil
	for _, b := range content.Blessings {
		run.Blessings = append(run.Blessings, b.Id)
	}
	run.HP = 1
	run.Step = 1
	run.Choices = []string{"altar"}
	require.NoError(t, run.Enter(0, 100))
	require.NoError(t, run.Pick(0, 0))
	assert.Equal(t, 1+run.MaxHP()*15/100, run.HP)
	assert.Len(t, run.Blessings, len(content.Blessings))
}

func TestRunTribulationScalingAndCrystals(t *testing.T) {
	_, err := NewRunWithTribulation(7, "warrior", nil, -1)
	assert.ErrorIs(t, err, ErrSetup)
	_, err = NewRunWithTribulation(7, "warrior", nil, MaxTribulation+1)
	assert.ErrorIs(t, err, ErrSetup)

	cases := []struct {
		tribulation int
		floor       int
		scale       FoeScale
		crystals    int // Cleared=8, Floors=floor-1
	}{
		{0, 1, FoeScale{HP: 100, Dmg: 100}, 16},
		{1, 1, FoeScale{HP: 115, Dmg: 112}, 19},
		{2, 1, FoeScale{HP: 130, Dmg: 124}, 22},
		{3, 1, FoeScale{HP: 145, Dmg: 136}, 25},
		{2, 2, FoeScale{HP: 160, Dmg: 136}, 39},
		{3, 2, FoeScale{HP: 175, Dmg: 148}, 44},
	}
	for _, tc := range cases {
		run, err := NewRunWithTribulation(9, "mage", nil, tc.tribulation)
		require.NoError(t, err)
		assert.Equal(t, RunStateVersion, run.V)
		assert.Equal(t, tc.tribulation, run.Tribulation)
		run.Floor = tc.floor
		run.Cleared = 8
		assert.Equal(t, tc.crystals, run.Crystals())
		require.NoError(t, run.Enter(0, 100))
		assert.Equal(t, tc.scale, run.Room.Setup.Scale)
		_, err = New(run.Room.Seed, run.Room.Setup)
		require.NoError(t, err, "tribulation room setup opens cleanly in fight rules")
	}
}
