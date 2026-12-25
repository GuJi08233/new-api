package doufa

import (
	"bytes"
	"os"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const browserContent = "../../web/classic/src/pages/Games/wendao/doufa/content.json"

type goldenReplay struct {
	Name    string  `json:"name"`
	Seed    uint32  `json:"seed"`
	Setup   Setup   `json:"setup"`
	Inputs  string  `json:"inputs"`
	Summary Summary `json:"summary"`
}

func goldenReplays(t testing.TB) []goldenReplay {
	t.Helper()
	data, err := os.ReadFile("testdata/golden.json")
	require.NoError(t, err)
	var records []goldenReplay
	require.NoError(t, common.Unmarshal(data, &records))
	require.NotEmpty(t, records)
	return records
}

// 浏览器那份规则跑出来的操作记录，在服务端重放要得到一模一样的结果(含逐帧校验和)：这是服务端能核对斗法胜负的前提。
// 规则改了就用 bun pkg/doufa/testdata/generate_golden.mjs 重新生成，前端的 engine.test.js 也按同一份记录核对。
func TestReplayMatchesBrowser(t *testing.T) {
	records := goldenReplays(t)
	won, lost := 0, 0
	for _, record := range records {
		t.Run(record.Name, func(t *testing.T) {
			t.Parallel()
			inputs, err := DecodeInputs(record.Inputs)
			require.NoError(t, err)
			fight, err := Replay(record.Seed, record.Setup, inputs)
			require.NoError(t, err)
			assert.Equal(t, record.Summary, fight.Summary())
		})
		if record.Summary.Won {
			won++
		} else if record.Summary.HP == 0 {
			lost++
		}
	}
	assert.Positive(t, won, "the records include a cleared room")
	assert.Positive(t, lost, "the records include a defeat")
}

// 试剑台模板、调用方的开局和各场返回的战局都可以独立调整，不能改到下一场。
func TestReplayOwnsSetupSlices(t *testing.T) {
	setup := TrialSetup("mage")
	weapon, group := setup.Weapons[0], setup.Waves[0][0]
	custom := TrialSetup("mage")
	custom.Weapons[0] = "fan"
	custom.Waves[0][0].N++
	assert.Equal(t, weapon, setup.Weapons[0])
	assert.Equal(t, group, setup.Waves[0][0])

	inputs := []int{Pack(-1, -1, BtnSkill)}
	first, err := Replay(17, setup, inputs)
	require.NoError(t, err)
	second, err := Replay(17, setup, inputs)
	require.NoError(t, err)
	require.NotEmpty(t, first.Shots)
	require.NotEmpty(t, second.Shots)
	damage := second.Shots[0].Dmg
	first.Shots[0].Dmg++
	first.P.Weapons[0] = "fan"
	first.Waves[0][0].N++
	assert.Equal(t, damage, second.Shots[0].Dmg)
	assert.Equal(t, weapon, second.P.Weapons[0])
	assert.Equal(t, group, second.Waves[0][0])
	assert.Equal(t, group, setup.Waves[0][0])
}

// 数值与房间只有 pkg/doufa/content.json 一份，前端读的复制件必须一字不差；UPDATE_CONTENT=1 时重新复制。
func TestBrowserContentIsCurrent(t *testing.T) {
	if os.Getenv("UPDATE_CONTENT") == "1" {
		require.NoError(t, os.WriteFile(browserContent, contentJSON, 0o644))
	}
	copied, err := os.ReadFile(browserContent)
	require.NoError(t, err)
	assert.True(t, bytes.Equal(contentJSON, copied), "run UPDATE_CONTENT=1 go test ./pkg/doufa to copy content.json to the browser")
}

// 每个流派的法宝与法术、试剑台的敌人与房间都要认识，房间要有主角与首领的站位，否则开不了局。
func TestContentIsWellFormed(t *testing.T) {
	for name, class := range content.Classes {
		require.Len(t, class.Weapons, 2, name)
		for _, w := range class.Weapons {
			assert.Contains(t, content.Weapons, w, name)
		}
		assert.Contains(t, []string{"quake", "nova", "blades"}, class.Skill.Kind, name)
		fight, err := New(1, TrialSetup(name))
		require.NoError(t, err, name)
		assert.Equal(t, class.HP, fight.P.HP)
		assert.Equal(t, class.MP*100, fight.P.MP)
	}
	for kind, skill := range content.Skills {
		assert.Equal(t, kind, skill.Kind, kind)
		assert.Positive(t, skill.Cost, kind)
		assert.Positive(t, skill.Cooldown, kind)
		spec, ok := SkillOfKind(kind)
		assert.True(t, ok, kind)
		assert.Equal(t, skill, spec, kind)
	}
	for name, foe := range content.Foes {
		assert.Contains(t, []string{"chase", "shoot", "charge", "turret", "boss", "dummy"}, foe.AI, name)
		if foe.AI == "boss" {
			require.NotNil(t, foe.Boss, name)
			if foe.Boss.Summon.Count > 0 {
				assert.Contains(t, content.Foes, foe.Boss.Summon.Kind, name)
			}
		}
		if foe.AI == "shoot" || foe.AI == "turret" {
			assert.Positive(t, foe.Shot.Count, name)
		}
	}
	for name, rows := range content.Rooms {
		players, bosses := 0, 0
		for _, row := range rows {
			assert.Len(t, row, len(rows[0]), name)
			players += bytes.Count([]byte(row), []byte("P"))
			bosses += bytes.Count([]byte(row), []byte("B"))
		}
		assert.Equal(t, 1, players, name)
		assert.Equal(t, 1, bosses, name)
	}
}

// 开局不认识的流派、法宝、房间或敌人都拒绝。
func TestNewRejectsUnknownSetup(t *testing.T) {
	good := TrialSetup("warrior")
	for _, edit := range []func(*Setup){
		func(s *Setup) { s.Class = "monk" },
		func(s *Setup) { s.Weapons = []string{"bow"} },
		func(s *Setup) { s.Mods.Haste = 81 },
		func(s *Setup) { s.Mods.Damage = -1 },
		func(s *Setup) { s.Mods.Ward = 6 },
		func(s *Setup) { s.Scale.HP = 1001 },
		func(s *Setup) { s.Weapons = nil },
		func(s *Setup) { s.Weapons = []string{"sword", "sword", "sword"} },
		func(s *Setup) { s.Room = "cave" },
		func(s *Setup) { s.Waves = nil },
		func(s *Setup) { s.Waves = [][]Group{{{Foe: "dragon", N: 1}}} },
		func(s *Setup) { s.Waves = [][]Group{{{Foe: "slime", N: 13}}} },
		func(s *Setup) { s.Beast = &BeastSetup{Kind: "dragon", Power: 10, Stage: 0} },
		func(s *Setup) { s.Beast = &BeastSetup{Kind: "baihu", Power: 0, Stage: 0} },
		func(s *Setup) { s.Beast = &BeastSetup{Kind: "baihu", Power: 201, Stage: 0} },
		func(s *Setup) { s.Beast = &BeastSetup{Kind: "baihu", Power: 10, Stage: -1} },
		func(s *Setup) { s.Beast = &BeastSetup{Kind: "baihu", Power: 10, Stage: 3} },
	} {
		setup := good
		edit(&setup)
		_, err := New(1, setup)
		assert.ErrorIs(t, err, ErrSetup)
	}
}

// 操作记录不合法时拒绝：超过帧数上限、输入越界、打完以后还有操作。
func TestReplayRejectsBadInputs(t *testing.T) {
	setup := TrialSetup("warrior")
	_, err := Replay(1, setup, make([]int, MaxTicks+1))
	assert.ErrorIs(t, err, ErrReplay)
	for _, bad := range []int{-1, 1 << 18, Pack(Dirs, -1, 0), Pack(-1, Dirs, 0)} {
		_, err := Replay(1, setup, []int{bad})
		assert.ErrorIs(t, err, ErrReplay, bad)
	}
	// 站着不动、一直不还手，迟早会倒下；倒下以后再多一帧就不合法。
	var inputs []int
	fight, err := New(1, setup)
	require.NoError(t, err)
	for !fight.Over {
		inputs = append(inputs, Pack(-1, -1, 0))
		fight.Step(Pack(-1, -1, 0))
	}
	require.Zero(t, fight.P.HP)
	_, err = Replay(1, setup, inputs)
	require.NoError(t, err)
	_, err = Replay(1, setup, append(inputs, Pack(-1, -1, 0)))
	assert.ErrorIs(t, err, ErrReplay)
}

// 传输格式压缩相邻相同的输入，往返不丢；坏的字符串、帧数为 0 的段、越界的输入与超长的记录都拒绝。
func TestInputsRoundTrip(t *testing.T) {
	inputs := []int{0, 0, 0, Pack(3, -1, BtnAttack), Pack(3, -1, BtnAttack), Pack(63, 12, BtnAttack|BtnDodge), 0}
	encoded := EncodeInputs(inputs)
	decoded, err := DecodeInputs(encoded)
	require.NoError(t, err)
	assert.Equal(t, inputs, decoded)
	assert.Equal(t, "", EncodeInputs(nil))

	for _, bad := range []string{"%%%", EncodeInputs([]int{1 << 18}), "AAA", EncodeInputs(make([]int, MaxTicks+1))} {
		_, err := DecodeInputs(bad)
		assert.ErrorIs(t, err, ErrReplay, bad)
	}
}

// 冲刺中与挨打后的无敌帧里不再受伤；近战扇形打得到身前的敌人，打不到身后的。
func TestDodgeAndMeleeArc(t *testing.T) {
	fight, err := New(1, TrialSetup("warrior"))
	require.NoError(t, err)
	fight.P.Dash = 3
	assert.False(t, fight.hurt(10))
	fight.P.Dash = 0
	assert.True(t, fight.hurt(10))
	assert.False(t, fight.hurt(10), "invulnerable right after a hit")
	assert.Equal(t, content.Classes["warrior"].HP-10, fight.P.HP)

	fight, err = New(1, TrialSetup("warrior"))
	require.NoError(t, err)
	fight.MarkT = 0
	fight.Marks = nil
	ahead := fight.spawn("slime", fight.P.X+px(40), fight.P.Y)
	behind := fight.spawn("slime", fight.P.X-px(40), fight.P.Y)
	fight.P.Face = 0
	fight.fire()
	assert.Less(t, ahead.HP, ahead.MaxHP)
	assert.Equal(t, behind.MaxHP, behind.HP)
}

// 法术可以换：Setup.Skill 指定种类时用那一种(世界里的契约让主角换用别家的法术)，不指定就是流派自己的；种类不认识开不了局。
func TestSetupCanSwapTheClassSkill(t *testing.T) {
	cast := func(skill string) *Fight {
		setup := TrialSetup("warrior")
		setup.Skill = skill
		f, err := New(5, setup)
		require.NoError(t, err)
		f.Step(Pack(-1, -1, BtnSkill))
		return f
	}
	own := cast("")
	assert.Equal(t, content.Classes["warrior"].Skill, own.P.Skill)
	assert.Empty(t, own.Shots, "a quake throws nothing")
	warrior := content.Classes["warrior"]
	assert.Equal(t, (warrior.MP-warrior.Skill.Cost)*100, own.P.MP, "the quake costs its own mana")

	nova := cast("nova")
	assert.Equal(t, "nova", nova.P.Skill.Kind)
	var fireballs int
	for _, shot := range nova.Shots {
		if !shot.Hostile && shot.Kind == "fire" {
			fireballs++
		}
	}
	assert.Equal(t, content.Classes["mage"].Skill.Count, fireballs)
	assert.Equal(t, "warrior", nova.P.Class, "only the spell changes")

	blades := cast("blades")
	assert.Positive(t, blades.P.Blades)

	setup := TrialSetup("warrior")
	setup.Skill = "teleport"
	_, err := New(5, setup)
	assert.ErrorIs(t, err, ErrSetup)
	assert.Equal(t, "quake", ClassSkill("warrior"))
	assert.Equal(t, "", ClassSkill("monk"))
	spec, ok := SkillOfKind("blades")
	assert.True(t, ok)
	assert.Equal(t, content.Classes["ranger"].Skill, spec)
	_, ok = SkillOfKind("teleport")
	assert.False(t, ok)
}

func TestExpandedWeaponsAndSkills(t *testing.T) {
	// bell hits all surrounding foes (360-degree arc) and deflects surrounding hostile shots.
	setup := TrialSetup("warrior")
	setup.Weapons = []string{"bell", "halberd"}
	f, err := New(1, setup)
	require.NoError(t, err)
	f.MarkT, f.Marks = 0, nil
	ahead := f.spawn("slime", f.P.X+px(50), f.P.Y)
	behind := f.spawn("slime", f.P.X-px(50), f.P.Y)
	f.shoot(f.P.X-px(40), f.P.Y, 0, 0, 200, 6, 5, 60, 0, true, "skeleton")
	f.P.Face = 0
	f.fire()
	assert.Less(t, ahead.HP, ahead.MaxHP)
	assert.Less(t, behind.HP, behind.MaxHP, "bell hits behind player too")
	assert.Empty(t, f.Shots, "bell deflects hostile shots in 360 degrees")

	// fan fires 5 knockback gusts that push foes back on hit.
	fanSetup := TrialSetup("mage")
	fanSetup.Weapons = []string{"fan", "sword"}
	ff, err := New(1, fanSetup)
	require.NoError(t, err)
	ff.MarkT, ff.Marks = 0, nil
	target := ff.spawn("slime", ff.P.X+px(30), ff.P.Y)
	ff.P.Face = 0
	ff.fire()
	require.Len(t, ff.Shots, 5)
	assert.Positive(t, ff.Shots[0].Knock)
	for i := 0; i < 6 && target.KX == 0; i++ {
		ff.stepShots()
	}
	assert.Positive(t, target.KX, "fan shots apply knockback on hit")

	// frost_ring damages, clears hostile shots, and slows surviving foes by half.
	frostSetup := TrialSetup("mage")
	frostSetup.Skill = "frost_ring"
	fr, err := New(1, frostSetup)
	require.NoError(t, err)
	fr.MarkT, fr.Marks = 0, nil
	slime := fr.spawn("beetle", fr.P.X+px(60), fr.P.Y)
	fr.shoot(fr.P.X+px(40), fr.P.Y, 0, 32, 200, 6, 5, 60, 0, true, "skeleton")
	fr.Step(Pack(-1, -1, BtnSkill))
	assert.Less(t, slime.HP, slime.MaxHP)
	assert.Equal(t, content.Skills["frost_ring"].Ticks-1, slime.Slow, "stepFoe decrements Slow on the same tick")
	assert.Empty(t, fr.Shots)
	x0 := slime.X
	fr.walk(slime, 0, pxs(120))
	slowStep := slime.X - x0
	slime.Slow = 0
	x1 := slime.X
	fr.walk(slime, 0, pxs(120))
	normalStep := slime.X - x1
	assert.Equal(t, normalStep/2, slowStep)

	// thunder_seal strikes up to 4 nearest foes within radius and splashes half damage.
	thunderSetup := TrialSetup("mage")
	thunderSetup.Skill = "thunder_seal"
	th, err := New(1, thunderSetup)
	require.NoError(t, err)
	th.MarkT, th.Marks = 0, nil
	near1 := th.spawn("beetle", th.P.X+px(50), th.P.Y)
	near2 := th.spawn("beetle", th.P.X+px(65), th.P.Y) // inside splash radius of near1
	far := th.spawn("beetle", th.P.X+px(320), th.P.Y)  // outside skill radius (260)
	th.Step(Pack(-1, -1, BtnSkill))
	dmg := content.Skills["thunder_seal"].Damage
	assert.Equal(t, near1.MaxHP-dmg-dmg/2, near1.HP, "direct strike plus splash from near2")
	assert.Equal(t, near2.MaxHP-dmg-dmg/2, near2.HP, "direct strike plus splash from near1")
	assert.Equal(t, far.MaxHP, far.HP, "out-of-range foe untouched")

	// lotus_ward heals 20% MaxHP, grants +1 Ward (capped at 5), pushes foes, and clears hostile shots.
	lotusSetup := TrialSetup("warrior")
	lotusSetup.Skill = "lotus_ward"
	lotusSetup.HP = 50
	lw, err := New(1, lotusSetup)
	require.NoError(t, err)
	lw.MarkT, lw.Marks = 0, nil
	foe := lw.spawn("beetle", lw.P.X+px(40), lw.P.Y)
	lw.shoot(lw.P.X+px(40), lw.P.Y, 0, 32, 200, 6, 5, 60, 0, true, "skeleton")
	lw.Step(Pack(-1, -1, BtnSkill))
	assert.Equal(t, 50+lw.P.MaxHP*20/100, lw.P.HP)
	assert.Equal(t, 1, lw.P.Ward)
	assert.Equal(t, foe.MaxHP, foe.HP, "lotus_ward pushes without dealing damage")
	assert.Positive(t, foe.KX)
	assert.Empty(t, lw.Shots)
}

func TestWhipMeteorFallAndShadowStep(t *testing.T) {
	// whip: medium-long wide melee lash hitting multiple foes in arc and deflecting hostile shots.
	whipSetup := TrialSetup("warrior")
	whipSetup.Weapons = []string{"whip", "sword"}
	wf, err := New(21, whipSetup)
	require.NoError(t, err)
	wf.MarkT, wf.Marks = 0, nil
	mid := wf.spawn("beetle", wf.P.X+px(75), wf.P.Y)          // inside whip range (82), beyond sword (50)
	flank := wf.spawn("beetle", wf.P.X+px(50), wf.P.Y+px(45)) // wide arc (11 dirs ~ 62 deg each side)
	behind := wf.spawn("beetle", wf.P.X-px(50), wf.P.Y)
	wf.shoot(wf.P.X+px(55), wf.P.Y, 0, 32, 200, 6, 5, 60, 0, true, "skeleton")
	wf.P.Face = 0
	wf.fire()
	assert.Equal(t, content.Weapons["whip"].Cooldown, wf.P.Cool)
	assert.Less(t, mid.HP, mid.MaxHP, "whip reaches medium-long targets")
	assert.Less(t, flank.HP, flank.MaxHP, "whip sweeps wide arc")
	assert.Positive(t, mid.KX, "whip applies moderate knockback")
	assert.Equal(t, behind.MaxHP, behind.HP, "whip does not hit directly behind")
	assert.Empty(t, wf.Shots, "whip deflects hostile shots inside sweep")

	// meteor_fall: schedules 3 staggered delayed AoE strikes that detonate onto foes.
	meteorSetup := TrialSetup("mage")
	meteorSetup.Skill = "meteor_fall"
	mf, err := New(23, meteorSetup)
	require.NoError(t, err)
	mf.MarkT, mf.Marks = 0, nil
	target := mf.spawn("beetle", mf.P.X+px(120), mf.P.Y)
	target.HP, target.MaxHP = 500, 500
	mf.Step(Pack(-1, -1, BtnSkill))
	require.Len(t, mf.Strikes, 3)
	assert.Equal(t, target.MaxHP, target.HP, "delayed strikes do not deal instant damage on cast tick")
	assert.Greater(t, mf.Strikes[1].Delay, mf.Strikes[0].Delay)
	assert.Greater(t, mf.Strikes[2].Delay, mf.Strikes[1].Delay)
	// Keep target stationary inside the strike zone and advance until all 3 meteors land.
	detonations := 0
	for tick := 0; tick < 60 && len(mf.Strikes) > 0; tick++ {
		target.X, target.Y = mf.Strikes[0].X, mf.Strikes[0].Y
		target.KX, target.KY = 0, 0
		mf.Step(Pack(-1, -1, 0))
		for _, ev := range mf.Events {
			if ev.K == "meteor" {
				detonations++
			}
		}
	}
	assert.Empty(t, mf.Strikes)
	assert.Equal(t, 3, detonations)
	assert.Equal(t, target.MaxHP-3*content.Skills["meteor_fall"].Damage, target.HP)

	// shadow_step: rapid dash-through slash granting invulnerability + multi-hit along the path.
	shadowSetup := TrialSetup("ranger")
	shadowSetup.Skill = "shadow_step"
	sf, err := New(29, shadowSetup)
	require.NoError(t, err)
	sf.MarkT, sf.Marks = 0, nil
	// Place a sturdy boss-sized foe along the dash path so multiple shadow slashes connect.
	foe := sf.spawn("troll", sf.P.X+px(90), sf.P.Y)
	foe.Cool = 999
	startX := sf.P.X
	sf.P.Face = 0
	sf.Step(Pack(-1, 0, BtnSkill))
	assert.Positive(t, sf.P.Shadow)
	assert.False(t, sf.hurt(50), "invulnerable during shadow_step")
	slashes := 0
	for tick := 0; tick < content.Skills["shadow_step"].Ticks+2; tick++ {
		sf.Step(Pack(-1, 0, 0))
		for _, ev := range sf.Events {
			if ev.K == "shadow_slash" {
				slashes++
			}
		}
	}
	assert.Zero(t, sf.P.Shadow)
	assert.Greater(t, sf.P.X, startX+px(100), "dashed forward along facing direction")
	assert.Equal(t, content.Skills["shadow_step"].Count, slashes)
	assert.LessOrEqual(t, foe.HP, foe.MaxHP-2*content.Skills["shadow_step"].Damage, "guaranteed multi-hit along path")
	assert.Zero(t, sf.Taken, "took zero damage while dashing through foe")
}

func TestArrayWardenTwoPhaseAndNodeShield(t *testing.T) {
	setup := Setup{
		Class:   "warrior",
		Skill:   "shadow_step",
		Weapons: []string{"whip", "sword"},
		Room:    "altar",
		Waves:   [][]Group{{{Foe: "array_warden", N: 1}}},
	}
	f, err := New(31, setup)
	require.NoError(t, err)
	// Let wave spawn.
	for i := 0; i < markTicks; i++ {
		f.Step(Pack(-1, -1, 0))
	}
	require.Len(t, f.Foes, 1)
	boss := f.Foes[0]
	require.Equal(t, "array_warden", boss.Kind)
	assert.Equal(t, 0, boss.Phase)

	// Phase 1: must NOT summon array_node; cycles ring (State 2) and telegraphed charge (State 3 -> 4 -> 5 rest).
	seenRing, seenCharge, seenRest := false, false, false
	for tick := 0; tick < 600; tick++ {
		f.Step(Pack(-1, -1, 0))
		if boss.State == 2 {
			seenRing = true
		}
		if boss.State == 3 {
			seenCharge = true
		}
		if boss.State == 5 {
			seenRest = true
		}
		for _, e := range f.Foes {
			assert.NotEqual(t, "array_node", e.Kind, "phase 1 must not summon array_node")
		}
		if seenRing && seenCharge && seenRest {
			break
		}
	}
	assert.True(t, seenRing, "phase 1 uses radial ring volleys")
	assert.True(t, seenCharge, "phase 1 uses telegraphed linear charge")
	assert.True(t, seenRest, "array_warden exposes post-charge recovery window")

	// Drop boss to <= 50% HP -> Phase 2 immediately summons 2 array_node turrets.
	boss.HP = boss.MaxHP / 2
	f.Step(Pack(-1, -1, 0))
	assert.Equal(t, 1, boss.Phase)
	var nodes []*Foe
	for _, e := range f.Foes {
		if e.Kind == "array_node" {
			nodes = append(nodes, e)
		}
	}
	require.Len(t, nodes, 2, "phase 2 summons 2 array_node turrets")

	// With 2 living array_nodes -> 50% damage reduction (100 -> 50).
	hpBefore := boss.HP
	f.hitFoe(boss, 100, 0, 0)
	assert.Equal(t, hpBefore-50, boss.HP, "2 living array_nodes reduce boss damage by 50%%")

	// Destroy 1 array_node -> 25% damage reduction (100 -> 75).
	nodes[0].HP = 0
	hpBefore = boss.HP
	f.hitFoe(boss, 100, 0, 0)
	assert.Equal(t, hpBefore-75, boss.HP, "1 living array_node reduces boss damage by 25%%")

	// Destroy 2nd array_node -> 0% reduction (full 100 damage).
	nodes[1].HP = 0
	hpBefore = boss.HP
	f.hitFoe(boss, 100, 0, 0)
	assert.Equal(t, hpBefore-100, boss.HP, "0 living array_nodes restore full damage")

	// Verify surviving array_nodes shatter when array_warden dies.
	f.reap()
	extra := f.spawn("array_node", boss.X+px(40), boss.Y)
	require.Positive(t, extra.HP)
	boss.HP = 0
	f.reap()
	assert.Empty(t, f.Foes, "all array_nodes shatter when array_warden falls")
}

// 核对新武器(whip)、新法术(meteor_fall、shadow_step)与双阶首领(array_warden + array_node)
// 在 Go 与前端 engine.js 里逐帧完全一致(与 engine.test.js 同输入、同种子、同校验和)。
func TestNewCombatMatchesBrowserPerTick(t *testing.T) {
	runScript := func(seed uint32, setup Setup) Summary {
		f, err := New(seed, setup)
		require.NoError(t, err)
		for tick := 0; tick < 900 && !f.Over; tick++ {
			move := 48
			if tick >= 80 {
				switch {
				case tick%90 < 30:
					move = 0
				case tick%90 < 60:
					move = 32
				default:
					move = 48
				}
			}
			buttons := 0
			if tick >= 52 && tick%2 == 0 {
				buttons |= BtnAttack
			}
			if tick >= 60 && tick%120 == 0 {
				buttons |= BtnSkill
			}
			if tick >= 70 && tick%150 == 0 {
				buttons |= BtnDodge
			}
			f.Step(Pack(move, -1, buttons))
		}
		return f.Summary()
	}

	s1 := runScript(20260401, Setup{
		Class:   "mage",
		Skill:   "meteor_fall",
		Weapons: []string{"whip", "talisman"},
		Room:    "altar",
		Waves:   [][]Group{{{Foe: "array_warden", N: 1}}},
		Mods:    Mods{Damage: 150, Vigor: 300, Regen: 80},
	})
	assert.Equal(t, Summary{
		Tick: 508, HP: 335, MP: 9486, X: 40782, Y: 4279,
		Kills: 4, Stones: 15, Taken: 70, Dealt: 1183,
		Wave: 1, Foes: 0, Over: true, Won: true, Hash: 3773307719,
	}, s1)

	s2 := runScript(20260402, Setup{
		Class:   "ranger",
		Skill:   "shadow_step",
		Weapons: []string{"whip", "flying_sword"},
		Room:    "altar",
		Waves:   [][]Group{{{Foe: "array_warden", N: 1}}},
		Mods:    Mods{Damage: 150, Vigor: 300, Regen: 80},
	})
	assert.Equal(t, Summary{
		Tick: 645, HP: 304, MP: 10000, X: 49132, Y: 4250,
		Kills: 3, Stones: 10, Taken: 106, Dealt: 1176,
		Wave: 1, Foes: 0, Over: true, Won: true, Hash: 4197988183,
	}, s2)
}

func TestSpiritBeastAllSpeciesAndResonance(t *testing.T) {
	newBeastFight := func(beast BeastSetup, hp int) *Fight {
		setup := Setup{
			Class:   "warrior",
			Weapons: []string{"sword", "talisman"},
			Room:    "altar",
			Waves:   [][]Group{{{Foe: "beetle", N: 1}}},
			HP:      hp,
			Beast:   &beast,
		}
		f, err := New(41, setup)
		require.NoError(t, err)
		f.MarkT, f.Marks = 0, nil
		return f
	}

	// Cooldown scaling by stage and resonance (-30 ticks when resonant), plus orbit progression.
	fCD := newBeastFight(BeastSetup{Kind: "baihu", Power: 40, Stage: 0, Resonance: false}, 0)
	assert.Equal(t, 300, fCD.Beast.MaxCD)
	fCD1 := newBeastFight(BeastSetup{Kind: "baihu", Power: 40, Stage: 1, Resonance: false}, 0)
	assert.Equal(t, 270, fCD1.Beast.MaxCD)
	fCD2 := newBeastFight(BeastSetup{Kind: "baihu", Power: 40, Stage: 2, Resonance: false}, 0)
	assert.Equal(t, 240, fCD2.Beast.MaxCD)
	fCD2Res := newBeastFight(BeastSetup{Kind: "baihu", Power: 40, Stage: 2, Resonance: true}, 0)
	assert.Equal(t, 210, fCD2Res.Beast.MaxCD)

	// Orbit moves deterministically around player and does not fire with no living foes.
	fCD.Beast.CD = 1
	x0, y0 := fCD.Beast.X, fCD.Beast.Y
	fCD.Step(Pack(-1, -1, 0))
	fCD.Step(Pack(-1, -1, 0))
	assert.Equal(t, 1, fCD.Beast.Angle)
	assert.True(t, fCD.Beast.X != x0 || fCD.Beast.Y != y0)
	assert.Empty(t, fCD.Shots, "beast does not fire when no foe is alive")
	assert.Zero(t, fCD.Beast.Flash)

	// 1) baihu: fast piercing golden slash (pierce=2, damage=14+Power/2, +20% with resonance).
	fTiger := newBeastFight(BeastSetup{Kind: "baihu", Power: 40, Stage: 1, Resonance: true}, 0)
	fTiger.spawn("beetle", fTiger.P.X+px(150), fTiger.P.Y)
	fTiger.Beast.CD = 1
	fTiger.Step(Pack(-1, -1, 0))
	require.Len(t, fTiger.Shots, 1)
	assert.Equal(t, "beast_baihu", fTiger.Shots[0].Kind)
	assert.Equal(t, 2, fTiger.Shots[0].Pierce)
	assert.Equal(t, (14+40/2)*120/100, fTiger.Shots[0].Dmg)
	assert.Equal(t, 24, fTiger.Beast.Flash)
	assert.Equal(t, 240, fTiger.Beast.CD)

	// 2) lu: heals player when injured; fires wood spirit bolt when at full HP.
	fDeerHeal := newBeastFight(BeastSetup{Kind: "lu", Power: 40, Stage: 0, Resonance: false}, 100)
	fDeerHeal.spawn("beetle", fDeerHeal.P.X+px(150), fDeerHeal.P.Y)
	fDeerHeal.Beast.CD = 1
	fDeerHeal.Step(Pack(-1, -1, 0))
	assert.Equal(t, 100+(8+40/4), fDeerHeal.P.HP)
	assert.Empty(t, fDeerHeal.Shots)

	fDeerBolt := newBeastFight(BeastSetup{Kind: "lu", Power: 30, Stage: 0, Resonance: false}, 0)
	fDeerBolt.spawn("beetle", fDeerBolt.P.X+px(150), fDeerBolt.P.Y)
	fDeerBolt.Beast.CD = 1
	fDeerBolt.Step(Pack(-1, -1, 0))
	require.Len(t, fDeerBolt.Shots, 1)
	assert.Equal(t, "beast_lu", fDeerBolt.Shots[0].Kind)
	assert.Equal(t, 10+30/3, fDeerBolt.Shots[0].Dmg)

	// 3) gui: grants +1 Ward (capped at 3), pushes nearby foes, and clears hostile bullets within 64 px.
	fTurtle := newBeastFight(BeastSetup{Kind: "gui", Power: 40, Stage: 0, Resonance: false}, 0)
	fTurtle.P.Ward = 2
	nearFoe := fTurtle.spawn("beetle", fTurtle.P.X+px(45), fTurtle.P.Y)
	fTurtle.shoot(fTurtle.P.X+px(40), fTurtle.P.Y, 0, 32, 200, 6, 5, 60, 0, true, "skeleton")
	fTurtle.Beast.CD = 1
	fTurtle.Step(Pack(-1, -1, 0))
	assert.Equal(t, 3, fTurtle.P.Ward)
	assert.Positive(t, nearFoe.KX, "gui wave knocks back nearby foes")
	assert.Empty(t, fTurtle.Shots, "gui wave destroys nearby hostile shots")
	// Trigger again at Ward=3: must stay capped at 3.
	fTurtle.Beast.CD = 1
	fTurtle.Step(Pack(-1, -1, 0))
	assert.Equal(t, 3, fTurtle.P.Ward)

	// 4) que: fires 3 fanned fire bolts toward nearest foe.
	fBird := newBeastFight(BeastSetup{Kind: "que", Power: 40, Stage: 0, Resonance: false}, 0)
	fBird.spawn("beetle", fBird.P.X+px(150), fBird.P.Y)
	fBird.Beast.CD = 1
	fBird.Step(Pack(-1, -1, 0))
	require.Len(t, fBird.Shots, 3)
	for _, sh := range fBird.Shots {
		assert.Equal(t, "beast_que", sh.Kind)
		assert.Equal(t, 7+40/4, sh.Dmg)
	}

	// 5) yuan: leaps/slams at nearest foe within 180 px dealing AoE damage + knockback in radius 80 px.
	fApe := newBeastFight(BeastSetup{Kind: "yuan", Power: 40, Stage: 0, Resonance: false}, 0)
	foe1 := fApe.spawn("beetle", fApe.P.X+px(120), fApe.P.Y)
	foe2 := fApe.spawn("beetle", fApe.P.X+px(160), fApe.P.Y)
	fApe.Beast.CD = 1
	fApe.Step(Pack(-1, -1, 0))
	assert.Equal(t, foe1.MaxHP-(12+40/2), foe1.HP)
	assert.Equal(t, foe2.MaxHP-(12+40/2), foe2.HP)
	assert.Positive(t, foe2.KX)

	// 6) hu: launches 2 piercing foxfire orbs applying 120-tick Slow on hit.
	fFox := newBeastFight(BeastSetup{Kind: "hu", Power: 30, Stage: 1, Resonance: false}, 0)
	foxTarget := fFox.spawn("beetle", fFox.P.X+px(90), fFox.P.Y)
	foxTarget.HP, foxTarget.MaxHP = 500, 500
	fFox.Beast.CD = 1
	fFox.Step(Pack(-1, -1, 0))
	require.Len(t, fFox.Shots, 2)
	assert.Equal(t, "beast_hu", fFox.Shots[0].Kind)
	assert.Equal(t, 1, fFox.Shots[0].Pierce)
	assert.Equal(t, 11+30/3, fFox.Shots[0].Dmg)
	assert.Equal(t, 120, fFox.Shots[0].Slow)
	for tick := 0; tick < 30 && foxTarget.Slow == 0; tick++ {
		fFox.Step(Pack(-1, -1, 0))
	}
	assert.GreaterOrEqual(t, foxTarget.Slow, 115, "foxfire orbs apply 120-tick slow on hit")
}

func TestMirrorCultivatorCombat(t *testing.T) {
	setup := Setup{
		Class:   "ranger",
		Weapons: []string{"flying_sword", "sword"},
		Room:    "altar",
		Waves:   [][]Group{{{Foe: "mirror_cultivator", N: 1}}},
	}
	f, err := New(77, setup)
	require.NoError(t, err)
	for i := 0; i < markTicks; i++ {
		f.Step(Pack(-1, -1, 0))
	}
	require.Len(t, f.Foes, 1)
	rival := f.Foes[0]
	assert.Equal(t, "mirror_cultivator", rival.Kind)
	assert.Equal(t, f.BossX, rival.X)
	assert.Equal(t, f.BossY, rival.Y)
	assert.Equal(t, 0, rival.Phase)

	seenSpray, seenRing, seenCharge, seenRest := false, false, false, false
	for tick := 0; tick < 700; tick++ {
		f.Step(Pack(-1, -1, 0))
		assert.Len(t, f.Foes, 1, "mirror_cultivator never summons extra minions")
		if rival.State == 1 {
			seenSpray = true
		}
		if rival.State == 2 {
			seenRing = true
		}
		if rival.State == 3 || rival.State == 4 {
			seenCharge = true
		}
		if rival.State == 5 {
			seenRest = true
		}
		if seenSpray && seenRing && seenCharge && seenRest {
			break
		}
	}
	assert.True(t, seenSpray, "mirror_cultivator uses talisman spray volleys")
	assert.True(t, seenRing, "mirror_cultivator uses radial talisman rings")
	assert.True(t, seenCharge, "mirror_cultivator uses telegraphed sword-dash")
	assert.True(t, seenRest, "mirror_cultivator exposes post-dash opening")

	// Drop below 50% HP -> immediate phase-2 radial talisman burst (14 shots).
	rival.X, rival.Y = f.BossX, f.BossY
	f.Shots = f.Shots[:0]
	rival.HP = rival.MaxHP / 2
	f.Step(Pack(-1, -1, 0))
	assert.Equal(t, 1, rival.Phase)
	hostile := 0
	for _, sh := range f.Shots {
		if sh.Hostile && sh.Kind == "mirror_cultivator" {
			hostile++
		}
	}
	assert.GreaterOrEqual(t, hostile, content.Foes["mirror_cultivator"].Boss.Ring.Count2, "phase-2 burst fires radial talismans")
}

// 核对六大灵兽主动技(含共鸣与阶数)及道友虚影(mirror_cultivator)在 Go 与前端 engine.js 里逐帧完全一致。
func TestBeastAndMirrorMatchesBrowserPerTick(t *testing.T) {
	runScript := func(seed uint32, setup Setup) Summary {
		f, err := New(seed, setup)
		require.NoError(t, err)
		for tick := 0; tick < 720 && !f.Over; tick++ {
			move := 48
			if tick >= 70 {
				switch {
				case tick%90 < 30:
					move = 0
				case tick%90 < 60:
					move = 32
				default:
					move = 48
				}
			}
			buttons := 0
			if tick >= 52 && tick%2 == 0 {
				buttons |= BtnAttack
			}
			if tick >= 60 && tick%120 == 0 {
				buttons |= BtnSkill
			}
			if tick >= 75 && tick%150 == 0 {
				buttons |= BtnDodge
			}
			f.Step(Pack(move, -1, buttons))
		}
		return f.Summary()
	}

	cases := []struct {
		name  string
		seed  uint32
		setup Setup
		want  Summary
	}{
		{
			name: "baihu-res",
			seed: 20260501,
			setup: Setup{
				Class: "warrior", Weapons: []string{"sword", "talisman"}, Room: "altar",
				Waves: [][]Group{{{Foe: "mirror_cultivator", N: 1}}},
				Mods:  Mods{Damage: 80, Vigor: 200},
				Beast: &BeastSetup{Kind: "baihu", Power: 60, Stage: 2, Resonance: true},
			},
			want: Summary{Tick: 317, HP: 299, MP: 5960, X: 38656, Y: 4200, Kills: 1, Stones: 10, Taken: 41, Dealt: 421, Wave: 1, Foes: 0, Over: true, Won: true, Hash: 901889449},
		},
		{
			name: "lu-heal",
			seed: 20260502,
			setup: Setup{
				Class: "mage", Weapons: []string{"talisman", "sword"}, Room: "altar",
				Waves: [][]Group{{{Foe: "mirror_cultivator", N: 1}}}, HP: 60,
				Mods:  Mods{Damage: 80, Vigor: 200},
				Beast: &BeastSetup{Kind: "lu", Power: 50, Stage: 1, Resonance: false},
			},
			want: Summary{Tick: 488, HP: 30, MP: 4650, X: 48602, Y: 4279, Kills: 1, Stones: 10, Taken: 70, Dealt: 442, Wave: 1, Foes: 0, Over: true, Won: true, Hash: 1868242545},
		},
		{
			name: "gui-res",
			seed: 20260503,
			setup: Setup{
				Class: "ranger", Weapons: []string{"flying_sword", "sword"}, Room: "glade",
				Waves: [][]Group{{{Foe: "goblin", N: 3}, {Foe: "skeleton", N: 2}}},
				Mods:  Mods{Vigor: 150},
				Beast: &BeastSetup{Kind: "gui", Power: 45, Stage: 1, Resonance: true},
			},
			want: Summary{Tick: 375, HP: 260, MP: 6020, X: 40390, Y: 4220, Kills: 5, Stones: 2, Taken: 14, Dealt: 216, Wave: 1, Foes: 0, Over: true, Won: true, Hash: 167536792},
		},
		{
			name: "que-fire",
			seed: 20260504,
			setup: Setup{
				Class: "mage", Weapons: []string{"fan", "sword"}, Room: "altar",
				Waves: [][]Group{{{Foe: "mirror_cultivator", N: 1}}},
				Mods:  Mods{Damage: 60, Vigor: 200},
				Beast: &BeastSetup{Kind: "que", Power: 80, Stage: 2, Resonance: false},
			},
			want: Summary{Tick: 272, HP: 268, MP: 9090, X: 40782, Y: 4279, Kills: 1, Stones: 10, Taken: 37, Dealt: 429, Wave: 1, Foes: 0, Over: true, Won: true, Hash: 3162874066},
		},
		{
			name: "yuan-slam",
			seed: 20260505,
			setup: Setup{
				Class: "warrior", Weapons: []string{"whip", "sword"}, Room: "glade",
				Waves: [][]Group{{{Foe: "beetle", N: 3}, {Foe: "goblin", N: 2}}},
				Mods:  Mods{Vigor: 200},
				Beast: &BeastSetup{Kind: "yuan", Power: 70, Stage: 0, Resonance: true},
			},
			want: Summary{Tick: 720, HP: 340, MP: 6390, X: 40000, Y: 4200, Kills: 4, Stones: 2, Taken: 0, Dealt: 338, Wave: 1, Foes: 1, Over: false, Won: false, Hash: 490606242},
		},
		{
			name: "hu-slow",
			seed: 20260506,
			setup: Setup{
				Class: "ranger", Weapons: []string{"flying_sword", "whip"}, Room: "altar",
				Waves: [][]Group{{{Foe: "mirror_cultivator", N: 1}}},
				Mods:  Mods{Damage: 60, Vigor: 200},
				Beast: &BeastSetup{Kind: "hu", Power: 90, Stage: 2, Resonance: true},
			},
			want: Summary{Tick: 262, HP: 281, MP: 6290, X: 40000, Y: 4220, Kills: 1, Stones: 10, Taken: 29, Dealt: 429, Wave: 1, Foes: 0, Over: true, Won: true, Hash: 1484738037},
		},
		{
			name: "mirror-solo",
			seed: 20260507,
			setup: Setup{
				Class: "warrior", Skill: "shadow_step", Weapons: []string{"whip", "sword"}, Room: "altar",
				Waves: [][]Group{{{Foe: "mirror_cultivator", N: 1}}},
				Mods:  Mods{Damage: 80, Vigor: 200},
			},
			want: Summary{Tick: 409, HP: 320, MP: 4280, X: 39274, Y: 6072, Kills: 1, Stones: 10, Taken: 20, Dealt: 447, Wave: 1, Foes: 0, Over: true, Won: true, Hash: 3229100856},
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			assert.Equal(t, tc.want, runScript(tc.seed, tc.setup))
		})
	}
}

func TestChakramStaffSwordRainVoidNova(t *testing.T) {
	assert.Contains(t, content.WeaponPool, "chakram")
	assert.Contains(t, content.WeaponPool, "staff")

	// chakram: twin piercing spread shots (count 2, spread 6, pierce 2, speed 660, dmg 11, cd 16, cost 2, life 58).
	chakramSetup := TrialSetup("ranger")
	chakramSetup.Weapons = []string{"chakram", "staff"}
	cf, err := New(61, chakramSetup)
	require.NoError(t, err)
	cf.MarkT, cf.Marks = 0, nil
	mpBefore := cf.P.MP
	cf.P.Face = 0
	cf.fire()
	require.Len(t, cf.Shots, 2)
	assert.Equal(t, content.Weapons["chakram"].Cooldown, cf.P.Cool)
	assert.Equal(t, mpBefore-content.Weapons["chakram"].Cost*100, cf.P.MP)
	assert.Equal(t, 6, angleGap(cf.Shots[0].A, cf.Shots[1].A), "twin chakrams fire at spread 6")
	for _, sh := range cf.Shots {
		assert.Equal(t, "chakram", sh.Kind)
		assert.Equal(t, 2, sh.Pierce)
		assert.Equal(t, 11, sh.Dmg)
		assert.Equal(t, 58, sh.Life)
	}
	// Verify piercing through 3 lined-up foes along one chakram path.
	cf.Shots = cf.Shots[:1]
	sh := cf.Shots[0]
	sh.A, sh.VX, sh.VY = 0, pxs(660), 0
	sh.X, sh.Y = cf.P.X+px(12), cf.P.Y
	f1 := cf.spawn("beetle", cf.P.X+px(30), cf.P.Y)
	f2 := cf.spawn("beetle", cf.P.X+px(60), cf.P.Y)
	f3 := cf.spawn("beetle", cf.P.X+px(90), cf.P.Y)
	for i := 0; i < 15 && len(cf.Shots) > 0; i++ {
		cf.stepShots()
	}
	assert.Equal(t, f1.MaxHP-11, f1.HP)
	assert.Equal(t, f2.MaxHP-11, f2.HP)
	assert.Equal(t, f3.MaxHP-11, f3.HP, "pierce=2 hits 3 lined-up foes before expiring")
	assert.Empty(t, cf.Shots)

	// staff: heavy sweeping shockwave melee (dmg 28, cd 26, range 84, arc 14, knock 880).
	staffSetup := TrialSetup("warrior")
	staffSetup.Weapons = []string{"staff", "chakram"}
	sf, err := New(62, staffSetup)
	require.NoError(t, err)
	sf.MarkT, sf.Marks = 0, nil
	front := sf.spawn("beetle", sf.P.X+px(78), sf.P.Y)
	wideFlank := sf.spawn("beetle", sf.P.X+px(30), sf.P.Y+px(58)) // inside arc 14 (~78 deg)
	behind := sf.spawn("beetle", sf.P.X-px(55), sf.P.Y)
	sf.shoot(sf.P.X+px(60), sf.P.Y, 0, 32, 200, 6, 5, 60, 0, true, "skeleton")
	sf.P.Face = 0
	sf.fire()
	assert.Equal(t, 26, sf.P.Cool)
	assert.Equal(t, front.MaxHP-28, front.HP)
	assert.Equal(t, wideFlank.MaxHP-28, wideFlank.HP, "staff sweeps wide arc")
	assert.Equal(t, behind.MaxHP, behind.HP, "staff does not hit behind")
	assert.Positive(t, front.KX, "staff applies heavy knockback")
	assert.Empty(t, sf.Shots, "staff deflects hostile projectiles in sweep")

	// sword_rain: 10-blade converging piercing salvo toward aimed/nearest enemy cluster.
	rainSetup := TrialSetup("ranger")
	rainSetup.Skill = "sword_rain"
	rf, err := New(63, rainSetup)
	require.NoError(t, err)
	rf.MarkT, rf.Marks = 0, nil
	cluster := rf.spawn("troll", rf.P.X+px(180), rf.P.Y)
	cluster.Cool = 999
	rf.P.Face = 0
	rf.Step(Pack(-1, 0, BtnSkill))
	require.Len(t, rf.Shots, 10)
	assert.Equal(t, 300, rf.P.SkillCool)
	for _, blade := range rf.Shots {
		assert.Equal(t, "sword_rain", blade.Kind)
		assert.Equal(t, 1, blade.Pierce)
		assert.Equal(t, 13, blade.Dmg)
	}
	assert.Contains(t, rf.Events, Ev{K: "sword_rain", X: rf.P.X, Y: rf.P.Y, N: 0})
	for i := 0; i < 30 && len(rf.Shots) > 0; i++ {
		rf.stepShots()
	}
	assert.LessOrEqual(t, cluster.HP, cluster.MaxHP-6*13, "converging sword_rain blades focus onto target cluster")

	// void_nova: AoE damage (32) within radius 150, Slow (150 ticks), knockback, and clears hostile projectiles.
	novaSetup := TrialSetup("mage")
	novaSetup.Skill = "void_nova"
	nf, err := New(64, novaSetup)
	require.NoError(t, err)
	nf.MarkT, nf.Marks = 0, nil
	inRange := nf.spawn("beetle", nf.P.X+px(130), nf.P.Y)
	outRange := nf.spawn("beetle", nf.P.X+px(220), nf.P.Y)
	nf.shoot(nf.P.X+px(120), nf.P.Y, 0, 32, 200, 6, 8, 60, 0, true, "leviathan")
	farShot := nf.shoot(nf.P.X+px(210), nf.P.Y, 0, 0, 200, 6, 8, 60, 0, true, "leviathan")
	nf.Step(Pack(-1, -1, BtnSkill))
	assert.Equal(t, inRange.MaxHP-32, inRange.HP)
	assert.Equal(t, 150-1, inRange.Slow, "stepFoe decrements 150-tick Slow on same tick")
	assert.Positive(t, inRange.KX, "void_nova knocks back foes")
	assert.Equal(t, outRange.MaxHP, outRange.HP)
	assert.Zero(t, outRange.Slow)
	require.Len(t, nf.Shots, 1, "clears hostile projectile inside 150px blast radius while leaving outside shot")
	assert.Equal(t, farShot.Id, nf.Shots[0].Id)
}

func TestLeviathanBossPhasesAndDualRingVortex(t *testing.T) {
	setup := Setup{
		Class:   "ranger",
		Skill:   "sword_rain",
		Weapons: []string{"chakram", "staff"},
		Room:    "frost",
		Waves:   [][]Group{{{Foe: "leviathan", N: 1}}},
	}
	f, err := New(65, setup)
	require.NoError(t, err)
	for i := 0; i < markTicks; i++ {
		f.Step(Pack(-1, -1, 0))
	}
	require.Len(t, f.Foes, 1)
	boss := f.Foes[0]
	assert.Equal(t, "leviathan", boss.Kind)
	assert.Equal(t, 1180, boss.MaxHP)
	assert.Equal(t, px(32), boss.R)
	assert.Equal(t, 0, boss.Phase)

	// Phase 1: uses spray (State 1), dual-ring vortex (State 2 -> 2*10=20 orbs), and charge (State 3/4/5); never summons void_walker.
	seenSpray, seenDualRing, seenCharge := false, false, false
	for tick := 0; tick < 800; tick++ {
		prevShots := len(f.Shots)
		wasRing := boss.State == 2
		f.Step(Pack(-1, -1, 0))
		if boss.State == 1 {
			seenSpray = true
		}
		if wasRing && len(f.Shots)-prevShots >= 20 {
			seenDualRing = true
		}
		if boss.State == 3 || boss.State == 4 {
			seenCharge = true
		}
		for _, e := range f.Foes {
			assert.NotEqual(t, "void_walker", e.Kind, "phase 1 must not summon void_walker escorts")
		}
		if seenSpray && seenDualRing && seenCharge {
			break
		}
	}
	assert.True(t, seenSpray, "leviathan uses sweeping tidal spray volleys")
	assert.True(t, seenDualRing, "leviathan fires swirling dual-ring vortex patterns")
	assert.True(t, seenCharge, "leviathan uses telegraphed surging charge")

	// Drop <= 50% HP -> Phase 2 immediately summons at most 2 void_walker escorts (cap 5).
	boss.HP = boss.MaxHP / 2
	f.Step(Pack(-1, -1, 0))
	assert.Equal(t, 1, boss.Phase)
	escorts := 0
	for _, e := range f.Foes {
		if e.Kind == "void_walker" {
			escorts++
		}
	}
	assert.Equal(t, 2, escorts, "phase 2 summons 2 void_walker escorts")

	// Re-invoking summon while 2 escorts are alive must not exceed 2 living escorts or cap 5.
	f.summon(boss, content.Foes["leviathan"].Boss)
	escorts = 0
	for _, e := range f.Foes {
		if e.Kind == "void_walker" {
			escorts++
		}
	}
	assert.Equal(t, 2, escorts)
	assert.LessOrEqual(t, len(f.Foes), 5)

	// Phase 2 dual-ring vortex fires 2*14 = 28 orbs in a single volley.
	f.Shots = f.Shots[:0]
	boss.State, boss.N, boss.T = 2, 1, 1
	f.Step(Pack(-1, -1, 0))
	hostile := 0
	for _, sh := range f.Shots {
		if sh.Hostile && sh.Kind == "leviathan" {
			hostile++
		}
	}
	assert.Equal(t, 28, hostile, "phase 2 dual-ring vortex fires 14 outer + 14 inner orbs")
}

// 核对新武器(chakram、staff)、新绝学(sword_rain、void_nova)与沧溟古鲲(leviathan)在 Go 与 engine.js 里逐帧完全一致。
func TestRound6CombatMatchesBrowserPerTick(t *testing.T) {
	runScript := func(seed uint32, setup Setup) Summary {
		f, err := New(seed, setup)
		require.NoError(t, err)
		for tick := 0; tick < 1100 && !f.Over; tick++ {
			move := 48
			if tick >= 70 {
				switch {
				case tick%90 < 30:
					move = 0
				case tick%90 < 60:
					move = 32
				default:
					move = 48
				}
			}
			buttons := 0
			if tick >= 52 && tick%2 == 0 {
				buttons |= BtnAttack
			}
			if tick >= 60 && tick%120 == 0 {
				buttons |= BtnSkill
			}
			if tick >= 75 && tick%150 == 0 {
				buttons |= BtnDodge
			}
			if tick >= 180 && tick%180 == 0 {
				buttons |= BtnSwap
			}
			f.Step(Pack(move, -1, buttons))
		}
		return f.Summary()
	}

	assert.Equal(t, Summary{
		Tick: 419, HP: 400, MP: 9800, X: 34566, Y: 4220,
		Kills: 5, Stones: 11, Taken: 60, Dealt: 1427,
		Wave: 1, Foes: 0, Over: true, Won: true, Hash: 746356393,
	}, runScript(20260601, Setup{
		Class:   "ranger",
		Skill:   "sword_rain",
		Weapons: []string{"chakram", "staff"},
		Room:    "frost",
		Waves:   [][]Group{{{Foe: "leviathan", N: 1}}},
		Mods:    Mods{Damage: 120, Vigor: 350, Regen: 100},
	}))

	assert.Equal(t, Summary{
		Tick: 485, HP: 425, MP: 3580, X: 49375, Y: 4200,
		Kills: 5, Stones: 10, Taken: 89, Dealt: 1398,
		Wave: 1, Foes: 0, Over: true, Won: true, Hash: 633644914,
	}, runScript(20260602, Setup{
		Class:   "warrior",
		Skill:   "void_nova",
		Weapons: []string{"staff", "chakram"},
		Room:    "frost",
		Waves:   [][]Group{{{Foe: "leviathan", N: 1}}},
		Mods:    Mods{Damage: 120, Vigor: 350, Regen: 100},
	}))
}

func TestTrainingDummyAndComboTelemetry(t *testing.T) {
	spec, ok := content.Foes["training_dummy"]
	require.True(t, ok)
	assert.Equal(t, "dummy", spec.AI)
	assert.Equal(t, 50000, spec.HP)
	assert.Equal(t, 22, spec.Radius)
	assert.Zero(t, spec.Speed)
	assert.Zero(t, spec.Touch)
	assert.Equal(t, 99999, spec.Cooldown)

	// Training dummy spawns at BossX/BossY, never attacks or hurts player, and ignores knockback.
	setup := Setup{
		Class:   "warrior",
		Skill:   "quake",
		Weapons: []string{"staff", "talisman"},
		Room:    "altar",
		Waves:   [][]Group{{{Foe: "training_dummy", N: 1}}},
		Beast:   &BeastSetup{Kind: "yuan", Power: 80, Stage: 2, Resonance: true},
	}
	f, err := New(701, setup)
	require.NoError(t, err)
	for i := 0; i < markTicks; i++ {
		f.Step(Pack(-1, -1, 0))
	}
	require.Len(t, f.Foes, 1)
	dummy := f.Foes[0]
	assert.Equal(t, "training_dummy", dummy.Kind)
	assert.Equal(t, f.BossX, dummy.X)
	assert.Equal(t, f.BossY, dummy.Y)
	assert.Equal(t, 50000, dummy.HP)

	// Stand directly on top of dummy, hit with staff + quake + yuan beast slam: zero damage taken, zero knockback.
	f.P.X, f.P.Y = dummy.X, dummy.Y+px(10)
	f.P.Face = 48
	f.Beast.CD = 1
	f.Step(Pack(-1, 48, BtnAttack|BtnSkill))
	assert.Zero(t, f.Taken, "training dummy never hurts player")
	assert.Equal(t, f.P.MaxHP, f.P.HP)
	assert.Equal(t, f.BossX, dummy.X, "training dummy ignores knockback")
	assert.Equal(t, f.BossY, dummy.Y)
	assert.Zero(t, dummy.KX)
	assert.Zero(t, dummy.KY)
	assert.Positive(t, f.WeaponDmg)
	assert.Positive(t, f.SkillDmg)
	assert.Positive(t, f.BeastDmg)
	assert.Equal(t, f.Dealt, f.WeaponDmg+f.SkillDmg+f.BeastDmg)
	assert.Equal(t, 3, f.Hits)
	assert.Equal(t, 3, f.Combo)
	assert.Equal(t, 3, f.PeakCombo)

	// Idle 119 ticks: combo stays active; on 120th idle tick: combo resets to 0 while PeakCombo remains.
	for i := 0; i < comboWindow-1; i++ {
		f.Beast.CD = 999
		f.Step(Pack(-1, -1, 0))
	}
	assert.Equal(t, 3, f.Combo, "combo stays alive for 119 idle ticks")
	f.Beast.CD = 999
	f.Step(Pack(-1, -1, 0))
	assert.Zero(t, f.Combo, "combo resets after 120 ticks without dealing damage")
	assert.Equal(t, 3, f.PeakCombo)

	// Ward absorbs hit without resetting combo; actual HP hit resets combo to 0.
	f.P.Ward = 1
	f.P.Cool = 0
	f.Step(Pack(-1, 48, BtnAttack))
	assert.Equal(t, 1, f.Combo)
	assert.True(t, f.hurt(10), "ward absorbs hit")
	assert.Equal(t, 1, f.Combo, "warded hit does not reset combo")
	f.P.Hurt = 0
	assert.True(t, f.hurt(10), "unwarded hit deals HP damage")
	assert.Zero(t, f.Combo, "taking HP damage resets combo")
	assert.Equal(t, 3, f.PeakCombo)
}

func TestTelemetryAndDummyMatchesBrowserPerTick(t *testing.T) {
	type telemetry struct {
		Summary   Summary
		WeaponDmg int
		SkillDmg  int
		BeastDmg  int
		Hits      int
		Combo     int
		PeakCombo int
	}

	run := func(seed uint32, setup Setup, ticks int) telemetry {
		f, err := New(seed, setup)
		require.NoError(t, err)
		for tick := 0; tick < ticks && !f.Over; tick++ {
			move := 48
			if tick >= 70 {
				switch {
				case tick%90 < 30:
					move = 0
				case tick%90 < 60:
					move = 32
				default:
					move = 48
				}
			}
			buttons := 0
			if tick >= 52 && tick%2 == 0 {
				buttons |= BtnAttack
			}
			if tick >= 60 && tick%120 == 0 {
				buttons |= BtnSkill
			}
			if tick >= 180 && tick%180 == 0 {
				buttons |= BtnSwap
			}
			f.Step(Pack(move, -1, buttons))
		}
		assert.Equal(t, f.Dealt, f.WeaponDmg+f.SkillDmg+f.BeastDmg)
		return telemetry{
			Summary:   f.Summary(),
			WeaponDmg: f.WeaponDmg,
			SkillDmg:  f.SkillDmg,
			BeastDmg:  f.BeastDmg,
			Hits:      f.Hits,
			Combo:     f.Combo,
			PeakCombo: f.PeakCombo,
		}
	}

	// 1) Full 30-second (1800 ticks) training_dummy DPS rotation with weapons + skill + beast.
	dummyRun := run(20260701, Setup{
		Class:   "ranger",
		Skill:   "sword_rain",
		Weapons: []string{"chakram", "staff"},
		Room:    "altar",
		Waves:   [][]Group{{{Foe: "training_dummy", N: 1}}},
		Mods:    Mods{Damage: 60, Haste: 20, Regen: 80},
		Beast:   &BeastSetup{Kind: "baihu", Power: 80, Stage: 2, Resonance: true},
	}, 30*FPS)
	assert.Equal(t, telemetry{
		Summary: Summary{
			Tick: 1800, HP: 110, MP: 9614, X: 40000, Y: 4200,
			Kills: 0, Stones: 0, Taken: 0, Dealt: 1224,
			Wave: 1, Foes: 1, Over: false, Won: false, Hash: 3927406084,
		},
		WeaponDmg: 136,
		SkillDmg:  640,
		BeastDmg:  448,
		Hits:      47,
		Combo:     1,
		PeakCombo: 17,
	}, dummyRun)

	// 2) Live boss combat with yuan beast slam + meteor_fall + whip (combo builds and resets on hit).
	bossRun := run(20260702, Setup{
		Class:   "mage",
		Skill:   "meteor_fall",
		Weapons: []string{"whip", "talisman"},
		Room:    "altar",
		Waves:   [][]Group{{{Foe: "mirror_cultivator", N: 1}}},
		Mods:    Mods{Damage: 80, Vigor: 200, Regen: 60},
		Beast:   &BeastSetup{Kind: "yuan", Power: 70, Stage: 1, Resonance: true},
	}, 720)
	assert.Equal(t, telemetry{
		Summary: Summary{
			Tick: 161, HP: 284, MP: 9640, X: 40000, Y: 4296,
			Kills: 1, Stones: 10, Taken: 21, Dealt: 438,
			Wave: 1, Foes: 0, Over: true, Won: true, Hash: 2190886173,
		},
		WeaponDmg: 210,
		SkillDmg:  172,
		BeastDmg:  56,
		Hits:      10,
		Combo:     5,
		PeakCombo: 5,
	}, bossRun)
}

// 相邻方向的等点积边界及两侧都必须和浏览器按编号逐个比较的结果相同，包括 63/0。
func TestAngleOfDirectionBoundaries(t *testing.T) {
	assert.Zero(t, angleOf(0, 0))
	for i := range Dirs {
		dx, dy := sinOf(i+1)-sinOf(i), cosOf(i)-cosOf(i+1)
		next := (i + 1) % Dirs
		assert.Equal(t, min(i, next), angleOf(dx, dy), "tie at %d", i)
		assert.Equal(t, i, angleOf(dx*100+dy, dy*100-dx), "before %d", i)
		assert.Equal(t, next, angleOf(dx*100-dy, dy*100+dx), "after %d", i)
	}
}
