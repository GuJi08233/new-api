package wendao

import (
	"testing"

	"github.com/QuantumNous/new-api/pkg/doufa"
	"github.com/QuantumNous/new-api/pkg/dungeon"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// clearMainChapter 把第 chapter 章主线上的节点都记成走过，支线不动。
func clearMainChapter(h *Hero, chapter int) {
	for i := range JourneyNodes {
		if n := &JourneyNodes[i]; n.Side == "" && n.Chapter == chapter {
			h.Nodes[n.Id] = &NodeRecord{Clears: 1}
		}
	}
}

// 支线的抉择：剧情节点要选一个认识的抉择才能走过，选了记在通过记录里并加给那一个的奖励；剧情只走一次，奖励不会再拿。
// 没有抉择的节点不收抉择。
func TestSideStoryChoice(t *testing.T) {
	cases := []struct {
		pick    string
		rep     int
		peiyuan int
	}{
		{pick: "town", rep: 20},
		{pick: "sect", peiyuan: 2},
	}
	for _, c := range cases {
		save := newHeroSave(t, dungeon.ClassWarrior)
		h, s := save.Hero, save.Sect
		clearMainChapter(h, 0)
		heroAct(t, save, HeroAction{Type: "visit", Node: "qh_garden"})
		heroAct(t, save, HeroAction{Type: "fight", Node: "qh_miasma"})
		winHeroBattle(t, save, -1)

		for _, option := range []string{"", "river"} {
			_, err := save.HeroApply(HeroAction{Type: "visit", Node: "qh_herb", Option: option}, 0, "d1", 0)
			assert.ErrorIs(t, err, ErrAction, "option %q", option)
		}
		assert.Zero(t, h.cleared("qh_herb"), "a refused choice leaves the node untouched")

		rep, peiyuan := s.Res.Rep, s.Pills[PillPeiyuan]
		heroAct(t, save, HeroAction{Type: "visit", Node: "qh_herb", Option: c.pick})
		assert.Equal(t, c.pick, h.Nodes["qh_herb"].Pick)
		assert.Equal(t, rep+c.rep, s.Res.Rep, c.pick)
		assert.Equal(t, peiyuan+c.peiyuan, s.Pills[PillPeiyuan], c.pick)

		_, err := save.HeroApply(HeroAction{Type: "visit", Node: "qh_herb", Option: c.pick}, 0, "d1", 0)
		assert.ErrorIs(t, err, ErrUnavailable, "a story is walked once")
		assert.Equal(t, rep+c.rep, s.Res.Rep, "no second reward")
		assert.Equal(t, peiyuan+c.peiyuan, s.Pills[PillPeiyuan], "no second reward")

		heroAct(t, save, HeroAction{Type: "visit", Node: "qh_cure"})
		assert.Empty(t, h.Nodes["qh_cure"].Pick)
	}

	save := newHeroSave(t, dungeon.ClassWarrior)
	_, err := save.HeroApply(HeroAction{Type: "visit", Node: "c1_oath", Option: "town"}, 0, "d1", 0)
	assert.ErrorIs(t, err, ErrAction)
}

// 抉择存进存档，读回来还在。
func TestSideStoryPickIsSaved(t *testing.T) {
	save := newHeroSave(t, dungeon.ClassMage)
	clearMainChapter(save.Hero, 0)
	save.Hero.Nodes["qh_garden"] = &NodeRecord{Clears: 1}
	save.Hero.Nodes["qh_miasma"] = &NodeRecord{Clears: 1}
	heroAct(t, save, HeroAction{Type: "visit", Node: "qh_herb", Option: "town"})

	data, err := save.Encode()
	require.NoError(t, err)
	loaded, err := ParseSave(data)
	require.NoError(t, err)
	assert.Equal(t, "town", loaded.Hero.Nodes["qh_herb"].Pick)
}

// 支线不是主目标：走完第一章主线以后目标是修炼突破，支线是一件待办，点了去第一个能走的支线节点(保留「药香」在最前)。
// 林牧的最后一节要等第四章走完、断剑做过抉择才能去。
func TestSideStoriesInTheAgenda(t *testing.T) {
	save := newHeroSave(t, dungeon.ClassRanger)
	h := save.Hero
	clearMainChapter(h, 0)
	agenda := save.Agenda(0, "d1")
	assert.Equal(t, "cultivate", agenda.Goal.Key)
	assert.Contains(t, agenda.Todos, Todo{Key: "side", Part: PartJourney, Tab: "map", S: "qh_garden", N: 2})

	h.Realm = 3
	for chapter := 1; chapter <= 3; chapter++ {
		clearMainChapter(h, chapter)
	}
	assert.Contains(t, save.Agenda(0, "d1").Todos, Todo{Key: "side", Part: PartJourney, Tab: "map", S: "qh_garden", N: 3})
	assert.False(t, h.Unlocked(JourneyNodeOf("lm_vow")), "the sword comes first")

	for _, id := range []string{"qh_garden", "qh_miasma", "qh_herb", "qh_cure", "lm_letter", "lm_cliff", "lm_tomb"} {
		h.Nodes[id] = &NodeRecord{Clears: 1}
	}
	assert.Contains(t, save.Agenda(0, "d1").Todos, Todo{Key: "side", Part: PartJourney, Tab: "map", S: "lm_sword", N: 2})
	heroAct(t, save, HeroAction{Type: "visit", Node: "lm_sword", Option: "carry"})
	assert.True(t, h.Unlocked(JourneyNodeOf("lm_vow")))
	assert.Contains(t, save.Agenda(0, "d1").Todos, Todo{Key: "side", Part: PartJourney, Tab: "map", S: "lm_vow", N: 2})

	h.Nodes["lm_vow"] = &NodeRecord{Clears: 1}
	assert.Contains(t, save.Agenda(0, "d1").Todos, Todo{Key: "side", Part: PartJourney, Tab: "map", S: "ql_well", N: 1})
}

// 周天试炼只从主线节点里取敌人，支线的强敌与奇遇节点不会轮进来。
func TestWeeklyTrialsSkipSideStories(t *testing.T) {
	for chapter := 0; chapter < Chapters; chapter++ {
		for week := 0; week < 6; week++ {
			for _, trial := range newWeekly("2026-W45", week, chapter).Trials {
				assert.Empty(t, JourneyNodeOf(trial.Node).Side, "chapter %d week %d node %s", chapter, week, trial.Node)
			}
		}
	}
}

// 青岚山「井底回灯」双路线、前置拦截、跨路线/缺失选择拒收与首通奖励核对（覆盖 Q1–Q3）。
func TestQinglanLampRoutesAndValidation(t *testing.T) {
	routes := []struct {
		name      string
		wellPick  string
		wantCave  string
		wrongCave string
	}{
		{name: "lamp", wellPick: "lamp", wantCave: "spring_pine_moon", wrongCave: "moon_pine_spring"},
		{name: "reflection", wellPick: "reflection", wantCave: "moon_pine_spring", wrongCave: "spring_pine_moon"},
	}

	for _, tc := range routes {
		t.Run(tc.name, func(t *testing.T) {
			save := newHeroSave(t, dungeon.ClassWarrior)
			h, s := save.Hero, save.Sect

			// 未到落枫镇前无法开启井中灯。
			_, err := save.HeroApply(HeroAction{Type: "visit", Node: "ql_well", Option: tc.wellPick}, 0, "d1", 0)
			assert.ErrorIs(t, err, ErrUnavailable)

			// Q1：到达落枫镇、未过山魈时可完成第一步，第二步被前置拦截，主线目标仍指向山魈作乱。
			h.Nodes["c1_oath"] = &NodeRecord{Clears: 1}
			h.Nodes["c1_backhill"] = &NodeRecord{Clears: 1}
			h.Nodes["c1_town"] = &NodeRecord{Clears: 1}

			baseRes, baseExp := s.Res, h.Exp
			_, err = save.HeroApply(HeroAction{Type: "visit", Node: "ql_pavilion"}, 0, "d1", 0)
			assert.ErrorIs(t, err, ErrUnavailable, "cannot skip ql_well")

			heroAct(t, save, HeroAction{Type: "visit", Node: "ql_well", Option: tc.wellPick})
			assert.Equal(t, tc.wellPick, h.Nodes["ql_well"].Pick)
			assert.Equal(t, baseRes, s.Res, "ql_well grants no resources")
			assert.Equal(t, baseExp, h.Exp, "ql_well grants no exp")
			assert.Equal(t, "c1_imps", save.Agenda(0, "d1").Goal.S, "main goal stays on c1_imps")

			_, err = save.HeroApply(HeroAction{Type: "visit", Node: "ql_pavilion"}, 0, "d1", 0)
			assert.ErrorIs(t, err, ErrUnavailable, "ql_pavilion requires c1_imps")

			// 过山魈后可查松下碑，未查松下碑不能直开石门。
			h.Nodes["c1_imps"] = &NodeRecord{Clears: 1}
			_, err = save.HeroApply(HeroAction{Type: "visit", Node: "ql_cave", Option: tc.wantCave}, 0, "d1", 0)
			assert.ErrorIs(t, err, ErrUnavailable, "cannot skip ql_pavilion")

			heroAct(t, save, HeroAction{Type: "visit", Node: "ql_pavilion"})
			assert.Equal(t, 1, h.cleared("ql_pavilion"))
			assert.Equal(t, baseRes, s.Res, "ql_pavilion grants no resources")

			// Q2：提交反向次序或非法选项时拒绝，且不改写节点、收据与资源。
			receiptsBefore := len(save.Receipts)
			for _, bad := range []string{"", "pine_moon_spring", tc.wrongCave} {
				_, err = save.HeroApply(HeroAction{Type: "visit", Node: "ql_cave", Option: bad}, 0, "d1", 0)
				assert.ErrorIs(t, err, ErrAction, "cave option %q must be rejected", bad)
			}
			assert.Zero(t, h.cleared("ql_cave"))
			assert.Nil(t, h.Nodes["ql_cave"])
			assert.Equal(t, receiptsBefore, len(save.Receipts))
			assert.Equal(t, baseRes, s.Res)

			// 提交匹配次序开启石门，无即时资源与修为奖励。
			heroAct(t, save, HeroAction{Type: "visit", Node: "ql_cave", Option: tc.wantCave})
			assert.Equal(t, tc.wantCave, h.Nodes["ql_cave"].Pick)
			assert.Equal(t, baseRes, s.Res, "ql_cave grants no resources")
			assert.Equal(t, baseExp, h.Exp, "ql_cave grants no exp")

			// Q3：未过 c1_rift 前不可回访旧井。
			_, err = save.HeroApply(HeroAction{Type: "visit", Node: "ql_return"}, 0, "d1", 0)
			assert.ErrorIs(t, err, ErrUnavailable, "ql_return requires c1_rift")

			// 走完 c1_rift 后回访旧井，只发一次 30 灵石、20 灵草，不给修为、玄铁、声望或法宝机缘。
			h.Nodes["c1_rift"] = &NodeRecord{Clears: 1}
			relicCount := len(h.Relics)
			keyCount := len(h.Keys)
			pillCount := len(s.Pills)
			heroAct(t, save, HeroAction{Type: "visit", Node: "ql_return"})
			assert.Equal(t, 1, h.cleared("ql_return"))
			assert.Equal(t, baseRes.Stone+30, s.Res.Stone)
			assert.Equal(t, baseRes.Herb+20, s.Res.Herb)
			assert.Equal(t, baseRes.Ore, s.Res.Ore)
			assert.Equal(t, baseRes.Rep, s.Res.Rep)
			assert.Equal(t, baseExp, h.Exp)
			assert.Equal(t, relicCount, len(h.Relics))
			assert.Equal(t, keyCount, len(h.Keys))
			assert.Equal(t, pillCount, len(s.Pills))

			// 再次访问回灯被拒且不重复发奖。
			_, err = save.HeroApply(HeroAction{Type: "visit", Node: "ql_return"}, 0, "d1", 0)
			assert.ErrorIs(t, err, ErrUnavailable)
			assert.Equal(t, baseRes.Stone+30, s.Res.Stone)
			assert.Equal(t, baseRes.Herb+20, s.Res.Herb)
		})
	}
}

// 历史记录里 ql_well.Pick 缺失或损坏时，石门必须拒绝写入，不能静默回退到某一条分支。
func TestQinglanLampMissingWellPickRejected(t *testing.T) {
	for _, badPick := range []string{"", "unknown"} {
		save := newHeroSave(t, dungeon.ClassMage)
		h, s := save.Hero, save.Sect
		clearMainChapter(h, 0)
		h.Nodes["ql_well"] = &NodeRecord{Clears: 1, Pick: badPick}
		h.Nodes["ql_pavilion"] = &NodeRecord{Clears: 1}

		baseRes := s.Res
		for _, opt := range []string{"spring_pine_moon", "moon_pine_spring"} {
			_, err := save.HeroApply(HeroAction{Type: "visit", Node: "ql_cave", Option: opt}, 0, "d1", 0)
			assert.ErrorIs(t, err, ErrUnavailable, "bad well pick %q with cave option %q", badPick, opt)
		}
		assert.Nil(t, h.Nodes["ql_cave"])
		assert.Equal(t, baseRes, s.Res)
	}
}

// Q5：双端不同选择冲突、同编号重放、同编号变参、错误答案回滚以及收据过期后再访问均不可改写选择或重复发奖。
func TestQinglanLampReplayAndExpiryIdempotency(t *testing.T) {
	save := newHeroSave(t, dungeon.ClassRanger)
	clearMainChapter(save.Hero, 0)
	raw, err := save.Encode()
	require.NoError(t, err)

	applyWithReceipt := func(data string, req HeroAction, reqID string, now int64) (string, error) {
		sum, sumErr := RequestSum(req)
		require.NoError(t, sumErr)
		return UpdateSave(data, func(sv *Save) error {
			if err := sv.Admit(reqID, sum, now); err != nil {
				return err
			}
			_, err := sv.HeroApply(req, now, "d1", 0)
			return err
		})
	}

	const t0 int64 = 1_700_000_000
	wellLamp := HeroAction{Type: "visit", Node: "ql_well", Option: "lamp"}
	wellRefl := HeroAction{Type: "visit", Node: "ql_well", Option: "reflection"}

	// 第一端选提灯成功。
	raw, err = applyWithReceipt(raw, wellLamp, "req-well-1", t0)
	require.NoError(t, err)

	// 同编号重放返回 ErrReplayed。
	_, err = applyWithReceipt(raw, wellLamp, "req-well-1", t0+5)
	assert.ErrorIs(t, err, ErrReplayed)

	// 有效收据期间同编号变参返回 ErrRequestReused。
	_, err = applyWithReceipt(raw, wellRefl, "req-well-1", t0+5)
	assert.ErrorIs(t, err, ErrRequestReused)

	// 另一端用新编号提交相反路线，被一次性剧情拒收且原选择不变。
	_, err = applyWithReceipt(raw, wellRefl, "req-well-2", t0+10)
	assert.ErrorIs(t, err, ErrUnavailable)

	// 推进到松下碑，再用错误次序尝试石门：事务失败时收据和节点均不写入。
	raw, err = applyWithReceipt(raw, HeroAction{Type: "visit", Node: "ql_pavilion"}, "req-pav-1", t0+20)
	require.NoError(t, err)
	_, err = applyWithReceipt(raw, HeroAction{Type: "visit", Node: "ql_cave", Option: "moon_pine_spring"}, "req-cave-bad", t0+30)
	assert.ErrorIs(t, err, ErrAction)

	parsed, err := ParseSave(raw)
	require.NoError(t, err)
	assert.Nil(t, parsed.Receipt("req-cave-bad"), "rejected attempt must not persist a receipt")
	assert.Nil(t, parsed.Hero.Nodes["ql_cave"])
	assert.Equal(t, "lamp", parsed.Hero.Nodes["ql_well"].Pick)

	// 正确次序开启石门并回灯领奖。
	raw, err = applyWithReceipt(raw, HeroAction{Type: "visit", Node: "ql_cave", Option: "spring_pine_moon"}, "req-cave-ok", t0+40)
	require.NoError(t, err)
	beforeReturn, err := ParseSave(raw)
	require.NoError(t, err)
	stoneBefore, herbBefore := beforeReturn.Sect.Res.Stone, beforeReturn.Sect.Res.Herb

	retReq := HeroAction{Type: "visit", Node: "ql_return"}
	raw, err = applyWithReceipt(raw, retReq, "req-ret-1", t0+50)
	require.NoError(t, err)

	// 收据期内重发回灯返回 ErrReplayed，不重复发奖。
	_, err = applyWithReceipt(raw, retReq, "req-ret-1", t0+60)
	assert.ErrorIs(t, err, ErrReplayed)

	// 超过收据窗口（ReceiptTTL）后用同编号或新编号重发回灯，被拒且绝不再发 30 灵石 / 20 灵草。
	afterTTL := t0 + ReceiptTTL + 100
	_, err = applyWithReceipt(raw, retReq, "req-ret-1", afterTTL)
	assert.ErrorIs(t, err, ErrUnavailable)
	_, err = applyWithReceipt(raw, retReq, "req-ret-2", afterTTL+1)
	assert.ErrorIs(t, err, ErrUnavailable)

	finalSave, err := ParseSave(raw)
	require.NoError(t, err)
	assert.Equal(t, stoneBefore+30, finalSave.Sect.Res.Stone)
	assert.Equal(t, herbBefore+20, finalSave.Sect.Res.Herb)
	assert.Equal(t, 1, finalSave.Hero.cleared("ql_return"))
	assert.Equal(t, "lamp", finalSave.Hero.Nodes["ql_well"].Pick)
}

// Q4：已登顶且从未玩过新线的旧档（散修、弟子、掌门三种身份）都能补完「井底回灯」，且既有进度、选择与称号保持不变。
func TestQinglanLampOldSaveCompatibility(t *testing.T) {
	identities := []string{"loose", "disciple", "master"}
	for _, id := range identities {
		t.Run(id, func(t *testing.T) {
			var save *Save
			if id == "master" {
				save = newHeroSave(t, dungeon.ClassMage)
			} else {
				save = &Save{Schema: SaveSchema, Sect: NewStorehouse(1, 0), Rift: &doufa.Meta{}}
				h, err := NewHero(dungeon.ClassMage, 0)
				require.NoError(t, err)
				save.Hero = h
				if id == "disciple" {
					save.Hero.Path = &Path{Sect: "tianjian", Rank: RankInner, Merit: 400, Earned: 400}
				}
			}
			h := save.Hero
			h.Realm = MaxRealm
			h.Layer = MaxLayer
			h.Steps = MaxSteps
			for ch := 0; ch < Chapters; ch++ {
				clearMainChapter(h, ch)
			}
			h.Nodes["qh_herb"] = &NodeRecord{Clears: 1, Pick: "town"}
			h.Nodes["qh_cure"] = &NodeRecord{Clears: 1}
			h.Nodes["lm_sword"] = &NodeRecord{Clears: 1, Pick: "carry"}
			h.Nodes["lm_vow"] = &NodeRecord{Clears: 1}
			h.Weekly = newWeekly("2026-W50", 2, Chapters-1)

			raw, err := save.Encode()
			require.NoError(t, err)
			loaded, err := ParseSave(raw)
			require.NoError(t, err)
			require.Equal(t, id, loaded.Identity())

			baseStone, baseHerb := loaded.Sect.Res.Stone, loaded.Sect.Res.Herb
			heroAct(t, loaded, HeroAction{Type: "visit", Node: "ql_well", Option: "reflection"})
			heroAct(t, loaded, HeroAction{Type: "visit", Node: "ql_pavilion"})
			heroAct(t, loaded, HeroAction{Type: "visit", Node: "ql_cave", Option: "moon_pine_spring"})
			heroAct(t, loaded, HeroAction{Type: "visit", Node: "ql_return"})

			assert.Equal(t, id, loaded.Identity())
			assert.Equal(t, MaxRealm, loaded.Hero.Realm)
			assert.Equal(t, MaxSteps, loaded.Hero.Steps)
			assert.Equal(t, "summit", loaded.Agenda(0, "2026-12-10").Goal.Key)
			assert.Equal(t, "town", loaded.Hero.Nodes["qh_herb"].Pick)
			assert.Equal(t, "carry", loaded.Hero.Nodes["lm_sword"].Pick)
			assert.Equal(t, "2026-W50", loaded.Hero.Weekly.Week)
			assert.Equal(t, baseStone+30, loaded.Sect.Res.Stone)
			assert.Equal(t, baseHerb+20, loaded.Sect.Res.Herb)
		})
	}
}
