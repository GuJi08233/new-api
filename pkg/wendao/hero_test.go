package wendao

import (
	"testing"
	"time"

	"github.com/QuantumNous/new-api/pkg/doufa"
	"github.com/QuantumNous/new-api/pkg/dungeon"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func newHeroSave(t *testing.T, class string) *Save {
	t.Helper()
	save, err := ParseSave("")
	require.NoError(t, err)
	save.Sect = NewSect(5, 0)
	_, err = save.HeroApply(HeroAction{Type: "create", Class: class}, 0, "d1", 0)
	require.NoError(t, err)
	return save
}

func heroAct(t *testing.T, save *Save, a HeroAction) []Ev {
	t.Helper()
	if a.Type == "flee" && save.Hero != nil && save.Hero.Battle != nil {
		a.BattleToken = save.Hero.Battle.Token
	}

	evs, err := save.HeroApply(a, 0, "d1", 7)
	require.NoError(t, err)
	return evs
}

// winHeroBattle 单独验证历练结算；斗法重放的可信边界由接口与双端引擎测试覆盖。
func winHeroBattle(t *testing.T, save *Save, pick int) []Ev {
	t.Helper()
	require.NotNil(t, save.Hero.Battle)
	require.NotNil(t, save.Hero.Battle.Fight)
	evs, err := save.FinishHeroFight(&doufa.Fight{Over: true, Won: true}, save.Hero.Battle.Fight.Issued)
	require.NoError(t, err)
	return evs
}

func hasEv(evs []Ev, kind string) bool {
	for _, ev := range evs {
		if ev.K == kind {
			return true
		}
	}
	return false
}

// 创建主角：初始牌组都在牌组里，本命法宝戴在身上；不认识的流派、没有宗门、重复创建都不行。
func TestNewHero(t *testing.T) {
	save := newHeroSave(t, dungeon.ClassMage)
	h := save.Hero
	assert.Len(t, h.Cards, 10)
	assert.Equal(t, []int{0, 1, 2, 3, 4, 5, 6, 7, 8, 9}, h.Deck)
	assert.Equal(t, []string{dungeon.ClassRelic(dungeon.ClassMage)}, h.Worn)
	assert.Equal(t, dungeon.ClassHP(dungeon.ClassMage), h.MaxHP())

	_, err := save.HeroApply(HeroAction{Type: "create", Class: dungeon.ClassWarrior}, 0, "d1", 0)
	assert.ErrorIs(t, err, ErrUnavailable, "one hero per save")
	empty, err := ParseSave("")
	require.NoError(t, err)
	_, err = empty.HeroApply(HeroAction{Type: "create", Class: dungeon.ClassWarrior}, 0, "d1", 0)
	assert.ErrorIs(t, err, ErrUnavailable, "the sect comes first")
	empty.Sect = NewSect(1, 0)
	_, err = empty.HeroApply(HeroAction{Type: "create", Class: "bard"}, 0, "d1", 0)
	assert.ErrorIs(t, err, ErrAction)
}

// 剧情节点按顺序解锁、只走一次；首次斗法通关给修为、资源与节点掉落，开局丹符消耗，不再给卡牌奖励。
func TestJourneyFirstClearRewards(t *testing.T) {
	save := newHeroSave(t, dungeon.ClassWarrior)
	h := save.Hero
	_, err := save.HeroApply(HeroAction{Type: "fight", Node: "c1_backhill"}, 0, "d1", 1)
	assert.ErrorIs(t, err, ErrUnavailable, "the oath comes first")

	stone := save.Sect.Res.Stone
	heroAct(t, save, HeroAction{Type: "visit", Node: "c1_oath"})
	assert.Equal(t, stone+50, save.Sect.Res.Stone)
	_, err = save.HeroApply(HeroAction{Type: "visit", Node: "c1_oath"}, 0, "d1", 0)
	assert.ErrorIs(t, err, ErrUnavailable, "a story is told once")

	h.Potions[dungeon.PotionFire] = 1
	heroAct(t, save, HeroAction{Type: "fight", Node: "c1_backhill"})
	require.NotNil(t, h.Battle)
	assert.Equal(t, []string{dungeon.PotionFire}, h.Battle.Carried)
	assert.Empty(t, h.Potions, "carried potions leave the bag")
	_, err = save.HeroApply(HeroAction{Type: "deck", Deck: h.Deck}, 0, "d1", 0)
	assert.ErrorIs(t, err, ErrUnavailable, "no deck changes mid-battle")

	stone = save.Sect.Res.Stone
	evs := winHeroBattle(t, save, 0)
	assert.Nil(t, h.Battle)
	assert.False(t, hasEv(evs, "hero_card"))
	assert.Len(t, h.Cards, 10)
	assert.Len(t, h.Deck, 10, "duels no longer issue card rewards")
	assert.Equal(t, stone+40, save.Sect.Res.Stone)
	assert.Zero(t, h.Potions[dungeon.PotionFire], "the talisman took effect at the opening")
	assert.Equal(t, 1, h.Potions[dungeon.PotionHeal], "first-clear potion")
	assert.Equal(t, float64(40), h.Exp)
	assert.Equal(t, 1, h.Stats.Wins)
}

// 重复通过：修为减半，资源每天只有前 DailyRepeatRewards 次；输了没有奖励，逃跑算输。
func TestJourneyRepeatsAndDailyCap(t *testing.T) {
	save := newHeroSave(t, dungeon.ClassRanger)
	h := save.Hero
	heroAct(t, save, HeroAction{Type: "visit", Node: "c1_oath"})
	heroAct(t, save, HeroAction{Type: "fight", Node: "c1_backhill"})
	winHeroBattle(t, save, -1)
	assert.Len(t, h.Cards, 10, "skipping the reward keeps the collection")

	h.DayRepeats = DailyRepeatRewards - 1
	stone, exp := save.Sect.Res.Stone, h.Exp
	heroAct(t, save, HeroAction{Type: "fight", Node: "c1_backhill"})
	winHeroBattle(t, save, -1)
	assert.Equal(t, stone+10, save.Sect.Res.Stone)
	assert.Equal(t, exp+20, h.Exp, "repeat exp is halved")

	stone = save.Sect.Res.Stone
	heroAct(t, save, HeroAction{Type: "fight", Node: "c1_backhill"})
	winHeroBattle(t, save, -1)
	assert.Equal(t, stone, save.Sect.Res.Stone, "no resources past the daily cap")

	_, err := save.HeroApply(HeroAction{Type: "sync"}, 0, "d2", 0)
	require.NoError(t, err)
	assert.Equal(t, 0, h.DayRepeats, "a new day resets the cap")

	heroAct(t, save, HeroAction{Type: "fight", Node: "c1_backhill"})
	heroAct(t, save, HeroAction{Type: "flee"})
	assert.Nil(t, h.Battle)
	assert.Equal(t, 1, h.Stats.Losses)
	assert.Equal(t, 3, h.Nodes["c1_backhill"].Clears)
}

// 采集节点隔 Cooldown 秒才能再去。
func TestJourneyGatherCooldown(t *testing.T) {
	save := newHeroSave(t, dungeon.ClassWarrior)
	h := save.Hero
	for _, id := range []string{"c1_oath", "c1_backhill", "c1_town", "c1_imps"} {
		h.Nodes[id] = &NodeRecord{Clears: 1}
	}
	herb := save.Sect.Res.Herb
	_, err := save.HeroApply(HeroAction{Type: "visit", Node: "c1_herbs"}, 100, "d1", 0)
	require.NoError(t, err)
	assert.Equal(t, herb+60, save.Sect.Res.Herb)
	_, err = save.HeroApply(HeroAction{Type: "visit", Node: "c1_herbs"}, 100+3600, "d1", 0)
	assert.ErrorIs(t, err, ErrUnavailable)
	assert.Equal(t, int64(100+4*3600), h.GatherReady(JourneyNodeOf("c1_herbs"), 200))
	_, err = save.HeroApply(HeroAction{Type: "visit", Node: "c1_herbs"}, 100+4*3600, "d1", 0)
	require.NoError(t, err)
}

// 下一章要先突破到对应的境界；突破要第九层圆满与本境界的机缘，成功用掉机缘，失败损失修为、机缘还在；破境丹从宗门扣。
func TestHeroBreakthroughGatesChapters(t *testing.T) {
	save := newHeroSave(t, dungeon.ClassWarrior)
	h := save.Hero
	for i := range JourneyNodes {
		if JourneyNodes[i].Chapter == 0 {
			h.Nodes[JourneyNodes[i].Id] = &NodeRecord{Clears: 1}
		}
	}
	assert.False(t, h.Unlocked(JourneyNodeOf("c2_arrive")), "chapter two needs foundation establishment")

	_, err := save.HeroApply(HeroAction{Type: "breakthrough"}, 0, "d1", 0)
	assert.ErrorIs(t, err, ErrUnavailable, "not at the bottleneck yet")
	h.Layer, h.Exp = MaxLayer, ExpNeed(0, MaxLayer)
	_, err = save.HeroApply(HeroAction{Type: "breakthrough"}, 0, "d1", 0)
	assert.ErrorIs(t, err, ErrUnavailable, "needs the foundation dew")

	h.Keys[BreakKeys[0]] = 1
	save.Sect.Pills[PillBreak] = 0
	_, err = save.HeroApply(HeroAction{Type: "breakthrough", UsePill: true}, 0, "d1", 0)
	assert.ErrorIs(t, err, ErrCost)

	save.Sect.Pills[PillBreak] = 1
	for h.Realm == 0 {
		h.Layer, h.Exp = MaxLayer, ExpNeed(0, MaxLayer)
		evs := heroAct(t, save, HeroAction{Type: "breakthrough", UsePill: save.Sect.Pills[PillBreak] > 0})
		if hasEv(evs, "hero_break_fail") {
			assert.Equal(t, 1, h.Keys[BreakKeys[0]], "a failed attempt keeps the key")
			assert.Less(t, h.Exp, ExpNeed(0, MaxLayer))
		}
	}
	assert.Equal(t, 0, save.Sect.Pills[PillBreak])
	assert.Equal(t, 1, h.Layer)
	assert.Empty(t, h.Keys)
	assert.True(t, h.Unlocked(JourneyNodeOf("c2_arrive")))
	assert.Equal(t, dungeon.ClassHP(dungeon.ClassWarrior)+heroRealmHP, h.MaxHP())
	assert.Equal(t, 3, h.RelicSlots())
}

// 旧牌组接口仍校验下标，收藏整理后兼容索引跟随移动；参悟花灵石并为斗法提供常驻加成。
func TestHeroDeckForgetAndUpgrade(t *testing.T) {
	save := newHeroSave(t, dungeon.ClassWarrior)
	h := save.Hero
	for _, deck := range [][]int{{0, 1, 2}, {0, 0, 1, 2, 3, 4, 5, 6}, {0, 1, 2, 3, 4, 5, 6, 99}} {
		_, err := save.HeroApply(HeroAction{Type: "deck", Deck: deck}, 0, "d1", 0)
		assert.ErrorIs(t, err, ErrAction, "%v", deck)
	}
	heroAct(t, save, HeroAction{Type: "deck", Deck: []int{9, 1, 2, 3, 4, 5, 6, 7}})
	_, err := save.HeroApply(HeroAction{Type: "forget", Card: 99}, 0, "d1", 0)
	assert.ErrorIs(t, err, ErrAction, "unknown manuals are refused")
	heroAct(t, save, HeroAction{Type: "forget", Card: 0})
	assert.Equal(t, []int{8, 0, 1, 2, 3, 4, 5, 6}, h.Deck)
	assert.Len(t, h.Cards, 9)

	stone := save.Sect.Res.Stone
	heroAct(t, save, HeroAction{Type: "upgrade", Card: 0})
	assert.True(t, h.Cards[0].Up)
	assert.Equal(t, stone-UpgradeCost[dungeon.RarityStarter], save.Sect.Res.Stone)
	_, err = save.HeroApply(HeroAction{Type: "upgrade", Card: 0}, 0, "d1", 0)
	assert.ErrorIs(t, err, ErrAction, "already upgraded")
	save.Sect.Res.Stone = 0
	_, err = save.HeroApply(HeroAction{Type: "upgrade", Card: 1}, 0, "d1", 0)
	assert.ErrorIs(t, err, ErrCost)
}

// 随行弟子视图下发的伤害与生命加成与实际开战写入斗法 Setup.Mods 的一致。
func TestCompanionViewBonusesMatchBattleSetup(t *testing.T) {
	save := newHeroSave(t, dungeon.ClassWarrior)
	save.Sect.Disciples[0].Realm = 0
	save.Sect.Disciples[1].Realm = 3
	view := save.Hero.View(save.Sect, 0, "d1")
	require.Len(t, view.Companions, 2)
	assert.Equal(t, 3, view.Companions[0].DamagePct)
	assert.Equal(t, 5, view.Companions[0].HP)
	assert.Equal(t, 6, view.Companions[1].DamagePct)
	assert.Equal(t, 11, view.Companions[1].HP)

	heroAct(t, save, HeroAction{Type: "visit", Node: "c1_oath"})
	base := save.Hero.JourneySetup(NodeCombat, []string{"slime"}, 100, 100, 0).Mods
	team := []int{save.Sect.Disciples[0].Id, save.Sect.Disciples[1].Id}
	heroAct(t, save, HeroAction{Type: "fight", Node: "c1_backhill", Team: team})
	got := save.Hero.Battle.Fight.Setup.Mods
	assert.Equal(t, base.Damage+view.Companions[0].DamagePct+view.Companions[1].DamagePct, got.Damage)
	assert.Equal(t, base.Vigor+view.Companions[0].HP+view.Companions[1].HP, got.Vigor)
}

// 闭关修为按聚灵阵加快、每高一个大境界快一倍，离线最多结算 OfflineCap 秒；宗门的操作也会结算主角的修为。
func TestHeroCultivatesOffline(t *testing.T) {
	save := newHeroSave(t, dungeon.ClassWarrior)
	rate := save.Hero.CultivateRate(save.Sect)
	assert.InDelta(t, heroExpPerHour*(1+arrayCultivate), rate, 1e-9)
	h := save.Hero
	h.Last = time.Date(2024, 1, 3, 0, 0, 0, 0, time.Local).Unix() // 两天都没有星辉加成
	save.TickHero(h.Last + 30*3600)
	total := h.Exp
	for l := 1; l < h.Layer; l++ {
		total += ExpNeed(0, l)
	}
	assert.InDelta(t, rate*12, total, 1e-6, "capped at twelve hours")

	h.Realm = 3
	assert.InDelta(t, rate*8, h.CultivateRate(save.Sect), 1e-9, "each major realm doubles the pace")
}

// 每个节点的前置都存在且在它前面，敌人都存在，机缘是突破要用的，奖励的法宝与丹符都认识。支线接在主线后面、只接本支线的
// 节点，不掉机缘与法宝；抉择只在剧情节点上，至少两个、标识不重复，给的丹药都认识。
func TestJourneyContentIsWellFormed(t *testing.T) {
	seen := map[string]bool{}
	sideOf := map[string]string{}
	keys := map[string]bool{}
	first, last := map[int]*JourneyNode{}, map[int]*JourneyNode{}
	for i := range JourneyNodes {
		n := JourneyNodes[i]
		if n.Side == "" {
			if first[n.Chapter] == nil {
				first[n.Chapter] = &JourneyNodes[i]
			}
			last[n.Chapter] = &JourneyNodes[i]
		}
		assert.False(t, seen[n.Id], "duplicate %s", n.Id)
		for _, r := range n.Requires {
			assert.True(t, seen[r], "%s requires %s which comes later or is unknown", n.Id, r)
			assert.True(t, sideOf[r] == "" || sideOf[r] == n.Side, "%s requires %s from another story", n.Id, r)
		}
		seen[n.Id] = true
		sideOf[n.Id] = n.Side
		if n.Side != "" {
			if n.Side != "guixu_sea" {
				assert.Empty(t, n.Key, n.Id)
				assert.NotEqual(t, NodeBoss, n.Kind, n.Id)
			}
			assert.Empty(t, n.Relic, n.Id)
		}
		if len(n.Options) > 0 {
			assert.Equal(t, NodeStory, n.Kind, "%s: only story nodes ask for a choice", n.Id)
			assert.GreaterOrEqual(t, len(n.Options), 2, n.Id)
			picks := map[string]bool{}
			for _, o := range n.Options {
				assert.False(t, o.Key == "" || picks[o.Key], "%s: option %q", n.Id, o.Key)
				picks[o.Key] = true
				for pill := range o.Pills {
					assert.Contains(t, PillKeys, pill, n.Id)
				}
				for rare := range o.Rare {
					assert.Contains(t, RareKeys, rare, n.Id)
				}
			}
		}
		if n.Side == "guixu_sea" {
			assert.LessOrEqual(t, n.Chapter, MaxRealm, n.Id)
		} else {
			assert.Less(t, n.Chapter, Chapters, n.Id)
		}
		fights := n.Kind == NodeCombat || n.Kind == NodeElite || n.Kind == NodeBoss
		assert.Equal(t, fights, len(n.Enemies) > 0, n.Id)
		if fights {
			hero, _ := NewHero(dungeon.ClassWarrior, 0)
			_, err := doufa.New(1, hero.JourneySetup(n.Kind, n.Enemies, 100, 100, n.Chapter))
			assert.NoError(t, err, n.Id)
		}
		if n.Relic != "" {
			assert.True(t, dungeon.IsRelic(n.Relic), n.Id)
		}
		for _, p := range n.Potions {
			assert.True(t, dungeon.IsPotion(p), n.Id)
		}
		if n.Key != "" {
			assert.Equal(t, BreakKeys[n.Chapter], n.Key, "%s drops its own chapter's key", n.Id)
			assert.Equal(t, NodeBoss, n.Kind, n.Id)
			keys[n.Key] = true
		}
	}
	// 主线保持 5 章(0..4)，炼虚(5)通过归墟海守阵古尊掉落的归墟星核(guixu_core)突破并开放深海节点。
	assert.Equal(t, 5, Chapters)
	assert.Len(t, BreakKeys, MaxRealm)
	for realm := 0; realm < MaxRealm; realm++ {
		assert.True(t, keys[BreakKeys[realm]], "realm %d break key %s must drop", realm, BreakKeys[realm])
	}
	assert.Len(t, keys, MaxRealm)
	// 五章连成一条主线：每章主线的第一个节点接在上一章主线的最后一个节点后面，最后一个节点是剧情收尾。
	for chapter := 1; chapter < Chapters; chapter++ {
		assert.Equal(t, []string{last[chapter-1].Id}, first[chapter].Requires, "chapter %d", chapter+1)
		assert.Equal(t, NodeStory, last[chapter].Kind, "chapter %d ends with a story", chapter+1)
	}
}

// 元婴突破化神、化神凭归墟星核突破炼虚；炼虚已是最高境界，再没有可以突破的了，也没有对应的机缘。
func TestHeroReachesTheTopRealm(t *testing.T) {
	save := newHeroSave(t, dungeon.ClassRanger)
	h := save.Hero
	for _, n := range JourneyNodes {
		if n.Chapter <= 3 {
			h.Nodes[n.Id] = &NodeRecord{Clears: 1}
		}
	}
	h.Realm, h.Layer, h.Exp = 3, MaxLayer, ExpNeed(3, MaxLayer)
	h.Keys[BreakKeys[3]] = 1
	assert.False(t, h.Unlocked(JourneyNodeOf("c5_arrive")), "the fifth chapter needs Huashen")

	for h.Realm == 3 {
		h.Layer, h.Exp = MaxLayer, ExpNeed(3, MaxLayer)
		heroAct(t, save, HeroAction{Type: "breakthrough"})
	}
	assert.Equal(t, 4, h.Realm)
	assert.Empty(t, h.Keys)
	assert.True(t, h.Unlocked(JourneyNodeOf("c5_arrive")))
	assert.Equal(t, BreakKeys[4], h.View(save.Sect, 0, "d1").BreakKey)

	// 化神九层圆满 + 归墟星核 -> 突破炼虚(Realm = 5)
	h.Keys[BreakKeys[4]] = 1
	for h.Realm == 4 {
		h.Layer, h.Exp = MaxLayer, ExpNeed(4, MaxLayer)
		heroAct(t, save, HeroAction{Type: "breakthrough"})
	}
	assert.Equal(t, 5, h.Realm)
	assert.Empty(t, h.Keys)
	assert.Equal(t, BreakKeys[5], h.View(save.Sect, 0, "d1").BreakKey)

	// 炼虚九层圆满 + 天外星玉 -> 突破合体(MaxRealm = 6)
	h.Keys[BreakKeys[5]] = 1
	for h.Realm == 5 {
		h.Layer, h.Exp = MaxLayer, ExpNeed(5, MaxLayer)
		heroAct(t, save, HeroAction{Type: "breakthrough"})
	}
	assert.Equal(t, MaxRealm, h.Realm)
	assert.Empty(t, h.Keys)

	h.Layer, h.Exp = MaxLayer, ExpNeed(MaxRealm, MaxLayer)
	h.Keys["star_jade"] = 1
	_, err := save.HeroApply(HeroAction{Type: "breakthrough"}, 0, "d1", 0)
	assert.ErrorIs(t, err, ErrUnavailable, "nothing lies beyond the top realm")
	assert.Empty(t, save.Hero.View(save.Sect, 0, "d1").BreakKey)
}

// 第四章首领掉落天狐灵心与法宝；最后一章的首领战不再掉机缘，只给法宝。
func TestChapterBossesDrop(t *testing.T) {
	cases := []struct {
		realm int
		boss  string
		relic string
		key   string
	}{
		{3, "c4_boss", dungeon.RelicFlame, BreakKeys[3]},
		{4, "c5_taixu", dungeon.RelicTome, ""},
		{4, "c5_boss", dungeon.RelicCrown, ""},
	}
	for _, c := range cases {
		save := newHeroSave(t, dungeon.ClassWarrior)
		h := save.Hero
		h.Realm = c.realm
		for _, n := range JourneyNodes {
			if n.Id == c.boss {
				break
			}
			h.Nodes[n.Id] = &NodeRecord{Clears: 1}
		}
		heroAct(t, save, HeroAction{Type: "fight", Node: c.boss})
		evs := winHeroBattle(t, save, -1)
		assert.Contains(t, h.Relics, c.relic, c.boss)
		assert.Contains(t, h.Worn, c.relic, c.boss)
		assert.Equal(t, c.key != "", hasEv(evs, "hero_key"), c.boss)
		if c.key != "" {
			assert.Equal(t, 1, h.Keys[c.key], c.boss)
		} else {
			assert.Empty(t, h.Keys, c.boss)
		}
	}
}

// 随行弟子最多两名，必须在宗门里且未受伤，按境界提供斗法被动；赢了涨修为，输了或退走会受伤。
func TestHeroCompanions(t *testing.T) {
	save := newHeroSave(t, dungeon.ClassWarrior)
	h, s := save.Hero, save.Sect
	heroAct(t, save, HeroAction{Type: "visit", Node: "c1_oath"})
	a, b := s.Disciples[0], s.Disciples[1]
	a.Element, b.Element, b.Realm = 3, 0, 1

	for _, team := range [][]int{{a.Id, a.Id}, {99}, {a.Id, b.Id, a.Id}} {
		_, err := save.HeroApply(HeroAction{Type: "fight", Node: "c1_backhill", Team: team}, 0, "d1", 1)
		assert.ErrorIs(t, err, ErrAction, "%v", team)
	}
	a.Injured = 100
	_, err := save.HeroApply(HeroAction{Type: "fight", Node: "c1_backhill", Team: []int{a.Id}}, 0, "d1", 1)
	assert.ErrorIs(t, err, ErrUnavailable, "an injured disciple stays home")
	a.Injured = 0

	heroAct(t, save, HeroAction{Type: "fight", Node: "c1_backhill", Team: []int{a.Id, b.Id}})
	assert.Equal(t, []int{a.Id, b.Id}, h.Battle.Team)
	assert.Equal(t, 7, h.Battle.Fight.Setup.Mods.Damage)
	assert.Equal(t, 12, h.Battle.Fight.Setup.Mods.Vigor)
	expA, expB := a.Exp, b.Exp
	winHeroBattle(t, save, -1)
	assert.Equal(t, expA+20, a.Exp, "half of the node's cultivation")
	assert.Equal(t, expB+20, b.Exp)
	assert.Len(t, h.Cards, 10, "ally cards never join the collection")

	heroAct(t, save, HeroAction{Type: "fight", Node: "c1_backhill", Team: []int{a.Id}})
	heroAct(t, save, HeroAction{Type: "flee"})
	assert.Equal(t, int64(companionInjury), a.Injured)
	assert.Equal(t, int64(0), b.Injured)
}

// 丹房给主角炼丹符：花宗门资源，要丹房等级，每种最多存 MaxPotionStack 份；聚气丹给主角三小时闭关的修为，有冷却。
func TestHeroCraftAndQiPill(t *testing.T) {
	save := newHeroSave(t, dungeon.ClassMage)
	h, s := save.Hero, save.Sect
	s.Res = Cost{Stone: 1000, Herb: 1000, Ore: 1000}
	_, err := save.HeroApply(HeroAction{Type: "craft", Item: dungeon.PotionHeal, Count: 2}, 0, "d1", 0)
	assert.ErrorIs(t, err, ErrUnavailable, "needs an alchemy room")
	s.Buildings[BuildingAlchemy] = 1
	heroAct(t, save, HeroAction{Type: "craft", Item: dungeon.PotionHeal, Count: 2})
	assert.Equal(t, 2, h.Potions[dungeon.PotionHeal])
	assert.Equal(t, Cost{Stone: 960, Herb: 920, Ore: 1000}, s.Res)
	_, err = save.HeroApply(HeroAction{Type: "craft", Item: dungeon.PotionSwift, Count: 1}, 0, "d1", 0)
	assert.ErrorIs(t, err, ErrUnavailable, "swift talismans need alchemy 3")
	_, err = save.HeroApply(HeroAction{Type: "craft", Item: dungeon.PotionHeal, Count: MaxPotionStack - 1}, 0, "d1", 0)
	assert.ErrorIs(t, err, ErrUnavailable, "stack limit")
	_, err = save.HeroApply(HeroAction{Type: "craft", Item: "gold", Count: 1}, 0, "d1", 0)
	assert.ErrorIs(t, err, ErrAction)

	s.Pills[PillQi] = 1
	exp := h.Exp
	heroAct(t, save, HeroAction{Type: "qi"})
	assert.Equal(t, 2, h.Layer, "three hours of cultivation fill the first layer")
	assert.InDelta(t, exp+h.CultivateRate(s)*qiPillHours-ExpNeed(0, 1), h.Exp, 1e-6)
	assert.Equal(t, 0, s.Pills[PillQi])
	s.Pills[PillQi] = 1
	_, err = save.HeroApply(HeroAction{Type: "qi"}, 60, "d1", 0)
	assert.ErrorIs(t, err, ErrUnavailable, "the last pill is still working")
}

// 秘境斗法每天前 AbyssLootRuns 轮往宗门带回材料；还没有宗门、一间房也没打通时不给。
func TestRiftLootDailyCap(t *testing.T) {
	run, err := doufa.NewRun(1, "warrior", nil)
	require.NoError(t, err)
	run.Floor, run.Cleared = 3, 9
	save, err := ParseSave("")
	require.NoError(t, err)
	assert.Equal(t, Cost{}, save.GrantRiftLoot(run, "d1"), "no sect yet")

	save.Sect = NewSect(1, 0)
	want := Cost{Stone: 12*9 + 150*2, Herb: 5*9 + 50*2, Ore: 3*9 + 60*2}
	stone := save.Sect.Res.Stone
	for i := 0; i < AbyssLootRuns; i++ {
		assert.Equal(t, want, save.GrantRiftLoot(run, "d1"))
	}
	assert.Equal(t, Cost{}, save.GrantRiftLoot(run, "d1"), "daily cap")
	assert.Equal(t, stone+AbyssLootRuns*want.Stone, save.Sect.Res.Stone)
	assert.Equal(t, want, save.GrantRiftLoot(run, "d2"), "a new day")

	empty, err := doufa.NewRun(1, "mage", nil)
	require.NoError(t, err)
	assert.Equal(t, Cost{}, save.GrantRiftLoot(empty, "d3"), "a run that cleared nothing brings nothing back")
}

// 问心阶：第五章的尾声走过之后才开放，开放时有提示；只能挑战下一级，赢了登上一级并拿到修为、宗门资源，强敌那一级给破境丹、
// 首领那一级给洗髓丹，随行弟子分一半修为；输了停在原地；登顶以后不能再挑战。
func TestHeroClimbsTheSteps(t *testing.T) {
	save := newHeroSave(t, dungeon.ClassMage)
	h, s := save.Hero, save.Sect
	for _, n := range JourneyNodes {
		if n.Id != StepsUnlock {
			h.Nodes[n.Id] = &NodeRecord{Clears: 1}
		}
	}
	h.Realm = MaxRealm
	_, err := save.HeroApply(HeroAction{Type: "climb"}, 0, "d1", 1)
	assert.ErrorIs(t, err, ErrUnavailable, "the steps open after the epilogue")
	assert.False(t, save.Hero.View(s, 0, "d1").StepsOpen)

	evs := heroAct(t, save, HeroAction{Type: "visit", Node: StepsUnlock})
	assert.True(t, hasEv(evs, "hero_steps_open"))
	assert.True(t, save.Hero.View(s, 0, "d1").StepsOpen)

	d := s.Disciples[0]
	d.Realm = MaxRealm
	heroAct(t, save, HeroAction{Type: "climb", Team: []int{d.Id}})
	require.NotNil(t, h.Battle)
	first := StepOf(1)
	assert.Equal(t, 1, h.Battle.Step)
	assert.Empty(t, h.Battle.Node)
	assert.Equal(t, first.Enemies[0], h.Battle.Fight.Setup.Waves[1][0].Foe)
	assert.Equal(t, first.HP, h.Battle.Fight.Setup.Scale.HP)

	res, exp, dExp := s.Res, h.Exp, d.Exp
	evs = winHeroBattle(t, save, -1)
	assert.True(t, hasEv(evs, "hero_step"))
	assert.Equal(t, 1, h.Steps)
	assert.Equal(t, res.Stone+first.Reward.Stone, s.Res.Stone)
	assert.Equal(t, res.Ore+first.Reward.Ore, s.Res.Ore)
	assert.Equal(t, exp+24_000, h.Exp)
	assert.Equal(t, dExp+12_000, d.Exp, "a companion gets half")
	assert.Equal(t, 1, save.Hero.View(s, 0, "d1").Steps)

	heroAct(t, save, HeroAction{Type: "climb"})
	assert.Equal(t, 2, h.Battle.Step, "only the next step")
	heroAct(t, save, HeroAction{Type: "flee"})
	assert.Equal(t, 1, h.Steps, "a loss keeps the climber where they were")

	for _, c := range []struct {
		step int
		pill string
		exp  float64
	}{{5, PillBreak, 60_000}, {10, PillMarrow, 150_000}} {
		h.Steps = c.step - 1
		pills := s.Pills[c.pill]
		exp, dExp := h.Exp, d.Exp
		heroAct(t, save, HeroAction{Type: "climb", Team: []int{d.Id}})
		winHeroBattle(t, save, -1)
		assert.Equal(t, c.step, h.Steps)
		assert.Equal(t, pills+1, s.Pills[c.pill], "step %d", c.step)
		assert.Equal(t, exp+c.exp, h.Exp, "step %d", c.step)
		assert.Equal(t, dExp+c.exp/2, d.Exp, "companion at step %d", c.step)
	}

	h.Steps = MaxSteps
	_, err = save.HeroApply(HeroAction{Type: "climb"}, 0, "d1", 1)
	assert.ErrorIs(t, err, ErrUnavailable, "nothing above the top step")
}

func TestStepExpFixedAcrossMaxRealm(t *testing.T) {
	assert.Equal(t, 24_000, StepOf(1).Exp)
	assert.Equal(t, 60_000, StepOf(5).Exp)
	assert.Equal(t, 150_000, StepOf(10).Exp)

	steps := Steps()
	require.Len(t, steps, 50)
	total := 0
	for _, step := range steps {
		total += step.Exp
	}
	assert.Equal(t, 2_010_000, total)
}

// 问心阶的每一级都能开战：强敌在第 5、15…级，首领在第 10、20…级，各出现一次；同一种的一级越往上越强、奖励越多。
func TestStepsAreWellFormed(t *testing.T) {
	steps := Steps()
	require.Len(t, steps, MaxSteps)
	seen := map[string]bool{}
	last := map[string]Step{}
	for i, st := range steps {
		assert.Equal(t, i+1, st.Step)
		want := NodeCombat
		if st.Step%10 == 0 {
			want = NodeBoss
		} else if st.Step%5 == 0 {
			want = NodeElite
		}
		assert.Equal(t, want, st.Kind, "step %d", st.Step)
		hero, _ := NewHero(dungeon.ClassWarrior, 0)
		_, err := doufa.New(1, hero.JourneySetup(st.Kind, st.Enemies, st.HP, st.Dmg, Chapters-1))
		assert.NoError(t, err, "step %d", st.Step)
		if st.Kind != NodeCombat {
			id := st.Enemies[0]
			assert.False(t, seen[id], "%s guards one step", id)
			seen[id] = true
		}
		if prev, ok := last[st.Kind]; ok {
			assert.Greater(t, st.HP, prev.HP, "step %d", st.Step)
			assert.Greater(t, st.Dmg, prev.Dmg, "step %d", st.Step)
			assert.Greater(t, st.Reward.Stone, prev.Reward.Stone, "step %d", st.Step)
		}
		last[st.Kind] = st
		assert.Positive(t, st.Exp)
	}
	assert.Equal(t, []string{"patriarch"}, steps[MaxSteps-1].Enemies, "the patriarch waits at the top")
}
