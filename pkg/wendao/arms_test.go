package wendao

import (
	"strings"
	"testing"

	"github.com/QuantumNous/new-api/pkg/doufa"
	"github.com/QuantumNous/new-api/pkg/dungeon"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// 藏经阁里每一样法宝与法术斗法的规则都认识，换到手以后拿去开局不会出错；每家藏经阁两件法宝一个法术，法术要真传才能换。
func TestEveryLibraryGoodOpensInTheFightRules(t *testing.T) {
	for _, sect := range NpcSects {
		var weapons, skills int
		for _, g := range sect.Goods {
			switch {
			case strings.HasPrefix(g.Id, goodsArm):
				weapons++
				for _, class := range []string{dungeon.ClassWarrior, dungeon.ClassMage, dungeon.ClassRanger} {
					setup := doufa.TrialSetup(class)
					setup.Weapons = []string{g.Id[len(goodsArm):]}
					_, err := doufa.New(1, setup)
					require.NoError(t, err, "%s %s", sect.Id, g.Id)
				}
			case strings.HasPrefix(g.Id, goodsSkill):
				skills++
				assert.Equal(t, RankHeir, g.Rank, "a spell is for true disciples")
				setup := doufa.TrialSetup(dungeon.ClassWarrior)
				setup.Skill = g.Id[len(goodsSkill):]
				_, err := doufa.New(1, setup)
				require.NoError(t, err, "%s %s", sect.Id, g.Id)
			}
		}
		wantWeapons := 3
		if sect.Id == "wanhua" {
			wantWeapons = 4
		}
		assert.Equal(t, wantWeapons, weapons, sect.Id)
		wantSkills := 1
		if sect.Id == "tianjian" || sect.Id == "taixu" {
			wantSkills = 3
		}
		assert.Equal(t, wantSkills, skills, sect.Id)
	}
}

// 新主角带流派起手的两件法宝与自己的法术；没配置过的出战配置就是这些，契约开局不写法术。
func TestArmsStartAtTheClassDefaults(t *testing.T) {
	sv := looseSave(t)
	h := sv.Hero
	assert.Equal(t, doufa.StartingWeapons(dungeon.ClassWarrior), h.ownedWeapons())
	assert.Equal(t, []string{"quake"}, h.ownedSkills())
	assert.Equal(t, Loadout{Weapons: doufa.StartingWeapons(dungeon.ClassWarrior), Skill: "quake"}, h.Loadout())
	setup := h.duelSetup(doufa.Setup{})
	assert.Equal(t, doufa.StartingWeapons(dungeon.ClassWarrior), setup.Weapons)
	assert.Empty(t, setup.Skill)
	assert.Equal(t, ArmsView{Weapons: h.ownedWeapons(), Skills: h.ownedSkills(), Loadout: h.Loadout()}, h.ArmsView())
}

// 在藏经阁用贡献换：身份不够的换不了、贡献不够的换不了、已经有的(含流派起手的)换不了而且不扣贡献、货品不在这家的换不了；
// 换到的永久属于主角，退出宗门也在。
func TestLibraryExchangeUnlocksArms(t *testing.T) {
	sv := looseSave(t)
	require.NoError(t, sv.JoinSect("tianjian", 100))
	p := sv.Hero.Path
	p.Merit, p.Earned = 1000, 1000

	_, err := sv.Exchange(goodsArm + "spear")
	assert.ErrorIs(t, err, ErrUnavailable, "inner disciples only")
	_, err = sv.Exchange(goodsSkill + "blades")
	assert.ErrorIs(t, err, ErrUnavailable, "true disciples only")
	_, err = sv.Exchange(goodsArm + "thunder")
	assert.ErrorIs(t, err, ErrAction, "that is Jingang Temple's")
	_, err = sv.Exchange(goodsArm + "sword")
	assert.ErrorIs(t, err, ErrAction)

	evs, err := sv.Exchange(goodsArm + "flying_sword")
	require.NoError(t, err)
	assert.Equal(t, []Ev{{K: "path_exchange", S: goodsArm + "flying_sword", N: 180}}, evs)
	assert.Equal(t, 1000-180, p.Merit)
	assert.Equal(t, []string{"flying_sword"}, sv.Hero.Arms.Weapons)
	_, err = sv.Exchange(goodsArm + "flying_sword")
	assert.ErrorIs(t, err, ErrUnavailable, "already have it")
	assert.Equal(t, 1000-180, p.Merit, "a refused exchange costs nothing")

	p.Rank = RankHeir
	_, err = sv.Exchange(goodsArm + "spear")
	require.NoError(t, err)
	_, err = sv.Exchange(goodsSkill + "blades")
	require.NoError(t, err)
	assert.Equal(t, 1000-180-260-480, p.Merit)
	assert.Equal(t, []string{"flying_sword", "spear"}, sv.Hero.Arms.Weapons)
	assert.Equal(t, []string{"blades"}, sv.Hero.Arms.Skills)

	require.NoError(t, sv.LeaveSect(500))
	assert.Subset(t, sv.Hero.ownedWeapons(), []string{"flying_sword", "spear"}, "leaving the sect keeps what was bought")
	assert.Equal(t, []string{"quake", "blades"}, sv.Hero.ownedSkills())

	// 流派自己的法术(法修的焚天)换不了。
	require.NoError(t, sv.Hero.unlockArm(goodsSkill+"nova"))
	assert.ErrorIs(t, sv.Hero.unlockArm(goodsSkill+"quake"), ErrUnavailable)
	assert.ErrorIs(t, sv.Hero.unlockArm("pill_heal"), ErrAction)
}

// 配置出战：一到两件不同的、手上有的法宝与一个手上有的法术；配置以后契约开局用它(换了法术才写 Skill)；手上没有了的配置
// 自动退回默认。
func TestEquipSetsTheLoadoutContractsUse(t *testing.T) {
	sv := looseSave(t)
	h := sv.Hero
	h.Arms = &Arms{Weapons: []string{"spear"}, Skills: []string{"nova"}}

	assert.ErrorIs(t, h.Equip([]string{"thunder"}, "quake"), ErrAction, "not owned")
	assert.ErrorIs(t, h.Equip([]string{"spear", "spear"}, "quake"), ErrAction, "two of the same")
	assert.ErrorIs(t, h.Equip([]string{"spear", "sword", "talisman"}, "quake"), ErrAction, "three")
	assert.ErrorIs(t, h.Equip(nil, "quake"), ErrAction, "none")
	assert.ErrorIs(t, h.Equip([]string{"spear"}, "blades"), ErrAction, "a spell not owned")
	assert.Nil(t, h.Arms.Loadout, "a refused loadout changes nothing")

	require.NoError(t, h.Equip([]string{"spear", "sword"}, "nova"))
	assert.Equal(t, Loadout{Weapons: []string{"spear", "sword"}, Skill: "nova"}, h.Loadout())
	setup := h.duelSetup(doufa.Setup{})
	assert.Equal(t, []string{"spear", "sword"}, setup.Weapons)
	assert.Equal(t, "nova", setup.Skill)
	_, err := doufa.New(1, h.duelSetup(doufa.TrialSetup(dungeon.ClassWarrior)))
	require.NoError(t, err)

	require.NoError(t, h.Equip([]string{"sword"}, "quake"))
	assert.Empty(t, h.duelSetup(doufa.Setup{}).Skill, "the class's own spell needs no override")

	h.Arms.Loadout = &Loadout{Weapons: []string{"thunder"}, Skill: "quake"}
	assert.Equal(t, Loadout{Weapons: doufa.StartingWeapons(dungeon.ClassWarrior), Skill: "quake"}, h.Loadout(), "a stale loadout falls back")
}

func TestStaleInventoryFallsBackBeforeDuel(t *testing.T) {
	for _, tc := range []struct{ name, weapon, skill string }{
		{"weapon", "retired_weapon", "nova"},
		{"skill", "spear", "retired_skill"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			sv := looseSave(t)
			sv.RollDuels("d1")
			h := sv.Hero
			h.Arms = &Arms{
				Weapons: []string{tc.weapon},
				Skills:  []string{tc.skill},
				Loadout: &Loadout{Weapons: []string{tc.weapon}, Skill: tc.skill},
			}

			defaults := doufa.StartingWeapons(h.Class)
			view := h.ArmsView()
			assert.NotContains(t, view.Weapons, "retired_weapon")
			assert.NotContains(t, view.Skills, "retired_skill")
			assert.Equal(t, Loadout{Weapons: defaults, Skill: doufa.ClassSkill(h.Class)}, view.Loadout)
			assert.ErrorIs(t, h.Equip([]string{tc.weapon}, tc.skill), ErrAction)

			bounty := sv.Duels.Bounties[0]
			duel, err := sv.StartDuel(DuelBounty, bounty.Id, 77, 500)
			require.NoError(t, err)
			assert.Equal(t, defaults, duel.Setup.Weapons)
			assert.Empty(t, duel.Setup.Skill)
			_, err = doufa.New(duel.Seed, duel.Setup)
			assert.NoError(t, err)
			assert.Equal(t, ContractTries-1, bounty.Tries)
			assert.Equal(t, []string{tc.weapon}, h.Arms.Weapons)
			assert.Equal(t, []string{tc.skill}, h.Arms.Skills)
			assert.Equal(t, &Loadout{Weapons: []string{tc.weapon}, Skill: tc.skill}, h.Arms.Loadout)
		})
	}
}

// 散修与掌门也可消耗器魂与灵石直接参悟捆仙索、踏影连斩、陨星坠；装备后同步生效于历练与世界契约，不影响九幽秘境。
func TestComprehendArmAndJourneyLoadout(t *testing.T) {
	sv := looseSave(t)
	s, h := sv.Sect, sv.Hero
	s.Res.Stone = 10000
	h.Essence = 1000

	// Unknown item rejected.
	_, err := sv.HeroApply(HeroAction{Type: "comprehend_arm", Item: "arm_sword"}, 0, "d1", 0)
	assert.ErrorIs(t, err, ErrAction)

	// Realm 0 cannot comprehend whip (needs Realm >= 2) or skills (needs Realm >= 3 or gx_warden).
	_, err = sv.HeroApply(HeroAction{Type: "comprehend_arm", Item: goodsArm + "whip"}, 0, "d1", 0)
	assert.ErrorIs(t, err, ErrUnavailable)
	_, err = sv.HeroApply(HeroAction{Type: "comprehend_arm", Item: goodsSkill + "shadow_step"}, 0, "d1", 0)
	assert.ErrorIs(t, err, ErrUnavailable)

	// Realm 2 金丹 unlocks arm_whip.
	h.Realm = 2
	h.Essence = 10
	_, err = sv.HeroApply(HeroAction{Type: "comprehend_arm", Item: goodsArm + "whip"}, 0, "d1", 0)
	assert.ErrorIs(t, err, ErrCost)

	h.Essence = 500
	stoneBefore := s.Res.Stone
	evs, err := sv.HeroApply(HeroAction{Type: "comprehend_arm", Item: goodsArm + "whip"}, 0, "d1", 0)
	require.NoError(t, err)
	assert.True(t, hasEv(evs, "hero_comprehend_arm"))
	assert.Contains(t, h.ownedWeapons(), "whip")
	assert.Equal(t, 500-80, h.Essence)
	assert.Equal(t, stoneBefore-600, s.Res.Stone)

	// Already owned cannot comprehend again.
	_, err = sv.HeroApply(HeroAction{Type: "comprehend_arm", Item: goodsArm + "whip"}, 0, "d1", 0)
	assert.ErrorIs(t, err, ErrUnavailable)

	// Clearing gx_warden unlocks skill comprehension even before Realm 3.
	h.Nodes["gx_warden"] = &NodeRecord{Clears: 1}
	evs, err = sv.HeroApply(HeroAction{Type: "comprehend_arm", Item: goodsSkill + "shadow_step"}, 0, "d1", 0)
	require.NoError(t, err)
	assert.True(t, hasEv(evs, "hero_comprehend_arm"))
	assert.Contains(t, h.ownedSkills(), "shadow_step")

	// Realm 3 元婴 unlocks meteor_fall even without gx_warden.
	delete(h.Nodes, "gx_warden")
	h.Realm = 3
	evs, err = sv.HeroApply(HeroAction{Type: "comprehend_arm", Item: goodsSkill + "meteor_fall"}, 0, "d1", 0)
	require.NoError(t, err)
	assert.True(t, hasEv(evs, "hero_comprehend_arm"))
	assert.Contains(t, h.ownedSkills(), "meteor_fall")

	// Equipping whip + meteor_fall flows into both JourneySetup and duelSetup, and doufa.New succeeds.
	require.NoError(t, h.Equip([]string{"whip", "sword"}, "meteor_fall"))
	jSetup := h.JourneySetup(NodeCombat, []string{"slime"}, 100, 100, 0)
	assert.Equal(t, []string{"whip", "sword"}, jSetup.Weapons)
	assert.Equal(t, "meteor_fall", jSetup.Skill)
	_, err = doufa.New(1, jSetup)
	require.NoError(t, err)

	dSetup := h.duelSetup(doufa.TrialSetup(h.Class))
	assert.Equal(t, []string{"whip", "sword"}, dSetup.Weapons)
	assert.Equal(t, "meteor_fall", dSetup.Skill)
	_, err = doufa.New(1, dSetup)
	require.NoError(t, err)

	// HeroView exposes updated ArmsView.
	view := h.View(s, 0, "d1")
	assert.Equal(t, h.ArmsView(), view.Arms)

	// Nine-Abyss Rift remains strictly isolated from hero loadout.
	run, err := doufa.NewRun(1, h.Class, nil)
	require.NoError(t, err)
	require.NoError(t, run.Enter(0, 1000))
	require.NotNil(t, run.Room)
	assert.Equal(t, doufa.StartingWeapons(h.Class), run.Room.Setup.Weapons)
	assert.Empty(t, run.Room.Setup.Skill)
}

// Round 6 新增双神兵(日月双轮 chakram / 降魔禅杖 staff)与双绝学(万剑归宗 sword_rain / 归墟星爆 void_nova)参悟、门槛与斗法开局校验。
func TestComprehendRound6ArmsAndSkills(t *testing.T) {
	sv := looseSave(t)
	s, h := sv.Sect, sv.Hero
	s.Res.Stone = 20000
	h.Essence = 2000

	// Realm 2 cannot comprehend chakram/staff (Realm >= 3), sword_rain (Realm >= 4 or gx_warden), or void_nova (Realm >= 5 or gx_throne).
	h.Realm = 2
	for _, id := range []string{
		goodsArm + "chakram",
		goodsArm + "staff",
		goodsSkill + "sword_rain",
		goodsSkill + "void_nova",
	} {
		_, err := sv.HeroApply(HeroAction{Type: "comprehend_arm", Item: id}, 0, "2026-12-25", 0)
		assert.ErrorIs(t, err, ErrUnavailable, "realm 2 should reject %s", id)
	}

	// Realm 3 unlocks arm_chakram (70 Essence + 500 Stone) and arm_staff (70 Essence + 500 Stone).
	h.Realm = 3
	evs, err := sv.HeroApply(HeroAction{Type: "comprehend_arm", Item: goodsArm + "chakram"}, 0, "2026-12-25", 0)
	require.NoError(t, err)
	assert.True(t, hasEv(evs, "hero_comprehend_arm"))
	assert.Contains(t, h.ownedWeapons(), "chakram")
	assert.Equal(t, 2000-70, h.Essence)
	assert.Equal(t, 20000-500, s.Res.Stone)

	evs, err = sv.HeroApply(HeroAction{Type: "comprehend_arm", Item: goodsArm + "staff"}, 0, "2026-12-25", 0)
	require.NoError(t, err)
	assert.True(t, hasEv(evs, "hero_comprehend_arm"))
	assert.Contains(t, h.ownedWeapons(), "staff")
	assert.Equal(t, 2000-140, h.Essence)
	assert.Equal(t, 20000-1000, s.Res.Stone)

	// Clearing gx_warden unlocks skill_sword_rain even at Realm 3 (100 Essence + 800 Stone).
	h.Nodes["gx_warden"] = &NodeRecord{Clears: 1}
	evs, err = sv.HeroApply(HeroAction{Type: "comprehend_arm", Item: goodsSkill + "sword_rain"}, 0, "2026-12-25", 0)
	require.NoError(t, err)
	assert.True(t, hasEv(evs, "hero_comprehend_arm"))
	assert.Contains(t, h.ownedSkills(), "sword_rain")
	assert.Equal(t, 2000-240, h.Essence)
	assert.Equal(t, 20000-1800, s.Res.Stone)

	// gx_warden does NOT unlock skill_void_nova; gx_throne (or Realm 5) does (120 Essence + 1000 Stone).
	_, err = sv.HeroApply(HeroAction{Type: "comprehend_arm", Item: goodsSkill + "void_nova"}, 0, "2026-12-25", 0)
	assert.ErrorIs(t, err, ErrUnavailable)

	h.Nodes["gx_throne"] = &NodeRecord{Clears: 1}
	evs, err = sv.HeroApply(HeroAction{Type: "comprehend_arm", Item: goodsSkill + "void_nova"}, 0, "2026-12-25", 0)
	require.NoError(t, err)
	assert.True(t, hasEv(evs, "hero_comprehend_arm"))
	assert.Contains(t, h.ownedSkills(), "void_nova")
	assert.Equal(t, 2000-360, h.Essence)
	assert.Equal(t, 20000-2800, s.Res.Stone)

	// Equipping both new weapons + each new skill creates valid Journey and Contract fights.
	for _, skill := range []string{"sword_rain", "void_nova"} {
		require.NoError(t, h.Equip([]string{"chakram", "staff"}, skill))
		jSetup := h.JourneySetup(NodeBoss, []string{"leviathan"}, 100, 100, 5)
		assert.Equal(t, []string{"chakram", "staff"}, jSetup.Weapons)
		assert.Equal(t, skill, jSetup.Skill)
		_, err = doufa.New(1, jSetup)
		require.NoError(t, err, "journey fight with %s", skill)

		dSetup := h.duelSetup(doufa.TrialSetup(h.Class))
		assert.Equal(t, []string{"chakram", "staff"}, dSetup.Weapons)
		assert.Equal(t, skill, dSetup.Skill)
		_, err = doufa.New(1, dSetup)
		require.NoError(t, err, "contract fight with %s", skill)
	}
}

func TestWorldArmViewDetached(t *testing.T) {
	h := &Hero{Class: dungeon.ClassWarrior}
	l := h.Loadout()
	require.NoError(t, h.Equip(l.Weapons, l.Skill))
	v := h.ArmsView()
	v.Loadout.Weapons[0] = "forged"
	assert.Equal(t, l.Weapons, h.Arms.Loadout.Weapons)
}
