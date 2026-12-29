package wendao

import (
	"math"
	"slices"
	"testing"

	"github.com/QuantumNous/new-api/pkg/doufa"
	"github.com/QuantumNous/new-api/pkg/dungeon"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func looseSave(t *testing.T) *Save {
	t.Helper()
	hero, err := NewHero(dungeon.ClassWarrior, 1000)
	require.NoError(t, err)
	return &Save{Sect: NewStorehouse(7, 1000), Hero: hero, Rift: &doufa.Meta{}}
}

// 新主角是散修：储物处里有些灵石灵草，没有主殿、弟子与灵田，宗门经营的操作都做不了，每日功课只抽不用宗门的。
func TestNewHeroStartsLoose(t *testing.T) {
	sv := looseSave(t)
	assert.Equal(t, "loose", sv.Identity())
	assert.False(t, sv.Sect.IsFounded())
	assert.Empty(t, sv.Sect.Disciples)
	assert.Empty(t, sv.Sect.Garden.Plots)
	assert.Equal(t, Cost{Stone: 200, Herb: 100}, sv.Sect.Res)
	_, err := sv.Sect.Apply(Action{Type: "upgrade", Building: BuildingHall}, 2000)
	assert.ErrorIs(t, err, ErrUnavailable)
	_, err = sv.Sect.Apply(Action{Type: "sync"}, 2000)
	require.NoError(t, err)
	// 储物处比主角先有时抽不到历练、悬赏、游历，只有秘境与浇灌两件；同一天有了主角再补一件。散修不抽宗门任务，
	// 能抽的不止三种，所以还能换一件。
	sv.Sect.RollDaily("2026-11-03", "2026-11-02", false)
	assert.Len(t, sv.Sect.Daily.Tasks, 2)
	sv.Sect.RollDaily("2026-11-03", "2026-11-02", true)
	require.Len(t, sv.Sect.Daily.Tasks, DailyTaskCount)
	for _, task := range sv.Sect.Daily.Tasks {
		assert.Contains(t, []string{TaskJourney, TaskAbyss, TaskWater, TaskBounty, TaskTravel}, task.Key)
	}
	assert.Equal(t, 1, sv.Sect.View(2000).Daily.RerollsLeft)
	steps := []string{}
	for _, g := range sv.guide() {
		steps = append(steps, g.Key)
	}
	assert.Equal(t, []string{"hero", "win", "break", "abyss"}, steps)
}

// 拜入宗门以后有门派加成；俸禄一天一次；上交资源按比例换贡献，零头不收；贡献与境界够了自动晋升；宝库按身份换东西。
func TestDiscipleLife(t *testing.T) {
	sv := looseSave(t)
	baseHP, baseStrength := sv.Hero.MaxHP(), sv.Hero.Strength()
	assert.ErrorIs(t, sv.JoinSect("shaolin", 1000), ErrAction)
	require.NoError(t, sv.JoinSect("jingang", 1000))
	assert.Equal(t, "disciple", sv.Identity())
	assert.Equal(t, baseHP+perkHP, sv.Hero.MaxHP(), "Jingang Temple adds HP")
	assert.Equal(t, baseStrength, sv.Hero.Strength())
	assert.ErrorIs(t, sv.JoinSect("taixu", 1000), ErrUnavailable, "one sect at a time")

	evs, err := sv.ClaimStipend("2026-11-03")
	require.NoError(t, err)
	assert.Equal(t, "path_stipend", evs[0].K)
	assert.Equal(t, 200+RankStipend[RankOuter].Stone, sv.Sect.Res.Stone)
	_, err = sv.ClaimStipend("2026-11-03")
	assert.ErrorIs(t, err, ErrUnavailable, "once a day")

	_, err = sv.Donate(Cost{Stone: 59, Herb: 9})
	require.NoError(t, err)
	assert.Equal(t, 2, sv.Hero.Path.Merit, "59 stones make 2 merit; 9 herbs make none")
	assert.Equal(t, 200+RankStipend[RankOuter].Stone-40, sv.Sect.Res.Stone, "the leftover stones stay")
	assert.Equal(t, 100, sv.Sect.Res.Herb)
	_, err = sv.Donate(Cost{Herb: 5})
	assert.ErrorIs(t, err, ErrAction)

	sv.GrantMerit(RankMerit[RankInner])
	assert.Equal(t, RankOuter, sv.Hero.Path.Rank, "the inner rank also needs Foundation")
	sv.Hero.Realm = 1
	sv.GrantMerit(1)
	assert.Equal(t, RankInner, sv.Hero.Path.Rank)

	merit := sv.Hero.Path.Merit
	_, err = sv.Exchange("pill_" + PillMarrow)
	assert.ErrorIs(t, err, ErrUnavailable, "the marrow pill needs the heir rank")
	_, err = sv.Exchange("pill_" + PillBreak)
	require.NoError(t, err)
	assert.Equal(t, 1, sv.Sect.Pills[PillBreak])
	assert.Equal(t, merit-150, sv.Hero.Path.Merit)
	assert.Equal(t, RankInner, sv.Hero.Path.Rank, "spending merit keeps the rank")
	_, err = sv.Exchange("pill_unknown")
	assert.ErrorIs(t, err, ErrAction)
}

// 门派加成：天剑宗力量 +1，太虚观闭关更快，万花谷炼丹品质更高。
func TestSectPerks(t *testing.T) {
	sv := looseSave(t)
	strength, rate := sv.Hero.Strength(), sv.Hero.CultivateRate(sv.Sect)
	brew := &Brew{Recipe: ElixirTemper, Fire: "medium"}
	quality := sv.Hero.QualityScore(brew)
	require.NoError(t, sv.JoinSect("tianjian", 1000))
	assert.Equal(t, strength+1, sv.Hero.Strength())
	sv.Hero.Path.Sect = "taixu"
	assert.InDelta(t, rate*(1+perkInsight), sv.Hero.CultivateRate(sv.Sect), 1e-9)
	assert.Contains(t, sv.Hero.Sheet(sv.Sect).Rate, StatPart{Key: "sect", N: 20}, "the stat sheet explains the faster pace")
	sv.Hero.Path.Sect = "wanhua"
	assert.Equal(t, quality+perkAlchemy, sv.Hero.QualityScore(brew))
}

// 退出宗门身份与贡献清零，七天内不能再拜入；过了七天可以拜入别家。
func TestLeaveSectWaitsAWeek(t *testing.T) {
	sv := looseSave(t)
	require.NoError(t, sv.JoinSect("taixu", 1000))
	sv.GrantMerit(500)
	require.NoError(t, sv.LeaveSect(5000))
	assert.Equal(t, "loose", sv.Identity())
	assert.Zero(t, sv.Hero.Path.Merit)
	assert.ErrorIs(t, sv.LeaveSect(5000), ErrUnavailable)
	assert.ErrorIs(t, sv.JoinSect("wanhua", 5000+PathRejoinWait-1), ErrUnavailable)
	require.NoError(t, sv.JoinSect("wanhua", 5000+PathRejoinWait))
	assert.Equal(t, int64(5000), sv.Hero.Path.Left)
}

func TestLeaveSectReconcilesDaily(t *testing.T) {
	for _, state := range []string{"unfinished", "ready", "claimed"} {
		t.Run(state, func(t *testing.T) {
			sv := looseSave(t)
			s := NewStorehouse(11, 1000)
			sv.Sect = s
			require.NoError(t, sv.JoinSect("jingang", 1000))
			sv.RollSaveDaily("d1", "d0")
			_, err := s.Apply(Action{Type: "daily_reroll", Index: 0}, 1100)
			require.NoError(t, err)
			require.Equal(t, TaskSect, s.Daily.Tasks[0].Key)
			s.Daily.Streak = 3
			s.Progress(TaskWater, 1)
			if state != "unfinished" {
				s.Progress(TaskSect, 1)
			}
			if state == "claimed" {
				_, err = s.claimDaily(0)
				require.NoError(t, err)
			}
			want := s.Daily
			want.Tasks = slices.Clone(s.Daily.Tasks)
			require.NoError(t, sv.LeaveSect(1200))
			require.Len(t, s.Daily.Tasks, DailyTaskCount)
			if state == "unfinished" {
				assert.Contains(t, []DailyTask{
					{Key: TaskJourney, Need: 2}, {Key: TaskTravel, Need: 1}, {Key: TaskBounty, Need: 1},
				}, s.Daily.Tasks[0])
				want.Tasks[0] = s.Daily.Tasks[0]
			}
			assert.Equal(t, want, s.Daily)
			for _, task := range s.Daily.Tasks {
				s.Progress(task.Key, task.Need)
			}
			_, err = s.claimAllDaily()
			require.NoError(t, err)
			_, err = s.openDailyChest()
			require.NoError(t, err)
			_, err = s.openDailyChest()
			assert.ErrorIs(t, err, ErrUnavailable)
		})
	}
}

func TestRollSaveDailyRepairsFormerDisciple(t *testing.T) {
	sv := looseSave(t)
	sv.Hero.Path = &Path{Left: 1100}
	sv.RollDuels("d1")
	sv.Duels.Bounties = nil
	sv.Sect.Daily = Daily{Day: "d1", Tasks: []DailyTask{
		{Key: TaskWater, Need: 2, Have: 1}, {Key: TaskSect, Need: 1}, {Key: TaskAbyss, Need: 1},
	}}
	sv.RollSaveDaily("d1", "d0")
	s := sv.Sect
	require.Contains(t, []string{TaskJourney, TaskTravel}, s.Daily.Tasks[1].Key)
	assert.Zero(t, s.Daily.Rerolls)
	tasks, rng := slices.Clone(s.Daily.Tasks), s.Rng
	data, err := sv.Encode()
	require.NoError(t, err)
	sv, err = ParseSave(data)
	require.NoError(t, err)
	s = sv.Sect
	sv.RollSaveDaily("d1", "d0")
	assert.Equal(t, tasks, s.Daily.Tasks)
	assert.Equal(t, rng, s.Rng)
	sv.Hero.Realm = FoundRealm
	s.Res.Stone = FoundCost
	_, err = sv.FoundSect(1300)
	require.NoError(t, err)
	sv.RollSaveDaily("d1", "d0")
	assert.Equal(t, tasks, s.Daily.Tasks)
}

// 开宗立派：要散修、金丹、灵石够；开宗以后有主殿、灵田、聚灵阵与两名弟子，宗门经营都能做了，身份是掌门。
func TestFoundSect(t *testing.T) {
	sv := looseSave(t)
	_, err := sv.FoundSect(2000)
	assert.ErrorIs(t, err, ErrUnavailable, "needs the Golden Core realm")
	sv.Hero.Realm = FoundRealm
	_, err = sv.FoundSect(2000)
	assert.ErrorIs(t, err, ErrCost, "needs the stones")
	sv.Sect.Res.Stone = FoundCost + 50
	require.NoError(t, sv.JoinSect("tianjian", 2000))
	_, err = sv.FoundSect(2000)
	assert.ErrorIs(t, err, ErrUnavailable, "a disciple cannot found a sect")
	require.NoError(t, sv.LeaveSect(2000))

	evs, err := sv.FoundSect(3000)
	require.NoError(t, err)
	assert.Equal(t, "path_found", evs[len(evs)-1].K)
	assert.Equal(t, []Ev{{K: "path_found", At: 3000}}, sv.Sect.Log, "the chronicle starts with the founding")
	assert.Equal(t, "master", sv.Identity())
	assert.True(t, sv.Sect.IsFounded())
	assert.Equal(t, 50, sv.Sect.Res.Stone)
	assert.Len(t, sv.Sect.Disciples, 2)
	assert.Len(t, sv.Sect.Garden.Plots, PlotCount(1))
	_, err = sv.Sect.Apply(Action{Type: "sync"}, 3100)
	require.NoError(t, err)
	_, err = sv.FoundSect(3200)
	assert.ErrorIs(t, err, ErrUnavailable, "only once")
	assert.ErrorIs(t, sv.JoinSect("taixu", 3200+PathRejoinWait), ErrUnavailable, "a master does not join another sect")
}

func TestFoundSectDuringEntryTrial(t *testing.T) {
	sv := looseSave(t)
	sv.Hero.Realm = FoundRealm
	sv.Sect.Res.Stone = FoundCost + 50
	sv.RollDuels("d1")
	trial, err := sv.StartDuel(DuelTrial, "tianjian", 5, 1100)
	require.NoError(t, err)

	_, err = sv.FoundSect(1200)
	assert.ErrorIs(t, err, ErrUnavailable)
	assert.Equal(t, FoundCost+50, sv.Sect.Res.Stone)
	assert.False(t, sv.Sect.IsFounded())
	assert.Equal(t, "loose", sv.Identity())
	assert.Same(t, trial, sv.Duels.Active)

	require.NoError(t, sv.GiveUpDuel())
	_, err = sv.FoundSect(1300)
	require.NoError(t, err)
	assert.Equal(t, 50, sv.Sect.Res.Stone)
	assert.Equal(t, "master", sv.Identity())
	_, err = sv.StartDuel(DuelBounty, sv.Duels.Bounties[0].Id, 6, 1400)
	require.NoError(t, err)
}

// 散修没有宗门丹房，洞府的丹室也能炼战斗用的丹符：丹室没开辟时炼不了，开辟以后按丹室的等级解锁丹方。
func TestLooseCultivatorCraftsPotionsInTheCave(t *testing.T) {
	sv := looseSave(t)
	_, err := sv.Hero.craft(sv.Sect, dungeon.PotionHeal, 1)
	assert.ErrorIs(t, err, ErrUnavailable)
	sv.Hero.Cave[RoomFurnace] = 1
	_, err = sv.Hero.craft(sv.Sect, dungeon.PotionHeal, 1)
	require.NoError(t, err)
	assert.Equal(t, 1, sv.Hero.Potions[dungeon.PotionHeal])
	_, err = sv.Hero.craft(sv.Sect, dungeon.PotionIron, 1)
	assert.ErrorIs(t, err, ErrUnavailable, "the iron potion needs a level-2 furnace")
}

// 拜入和退出太虚观在身份变化前结清自然修为，入门试炼直接调用规则时也不能追溯获得门派加成。
func TestSectIdentityChangesSettleCultivationBeforeThePerkChanges(t *testing.T) {
	for _, meditate := range []bool{false, true} {
		name := "ordinary"
		if meditate {
			name = "meditating"
		}
		t.Run(name, func(t *testing.T) {
			save := looseSave(t)
			if meditate {
				require.NoError(t, save.StartMeditation(0, 1000))
			}
			require.NoError(t, save.JoinSect("taixu", 2800))
			beforeJoin, beforeLeave, afterLeave := 25.0, 55.0, 80.0
			if meditate {
				beforeJoin, beforeLeave, afterLeave = 41.25, 90.75, 132
			}
			assert.InDelta(t, beforeJoin, save.Hero.Exp, 1e-9)
			require.NoError(t, save.LeaveSect(4600))
			assert.InDelta(t, beforeLeave, save.Hero.Exp, 1e-9)
			save.TickHero(6400)
			if meditate {
				assert.Equal(t, 2, save.Hero.Layer)
				assert.InDelta(t, afterLeave-100, save.Hero.Exp, 1e-9)
			} else {
				assert.Equal(t, 1, save.Hero.Layer)
				assert.InDelta(t, afterLeave, save.Hero.Exp, 1e-9)
			}
		})
	}
}

// 开宗会建聚灵阵，开宗前的闭关或灵脉打坐不能带新建筑的加成。
func TestFoundingSettlesCultivationBeforeBuildingTheArray(t *testing.T) {
	for _, meditate := range []bool{false, true} {
		name := "ordinary"
		if meditate {
			name = "meditating"
		}
		t.Run(name, func(t *testing.T) {
			save := looseSave(t)
			save.Hero.Realm = FoundRealm
			save.Sect.Res.Stone = FoundCost
			if meditate {
				require.NoError(t, save.StartMeditation(0, 1000))
			}
			_, err := save.FoundSect(2800)
			require.NoError(t, err)
			before, after := 100.0, 206.0
			if meditate {
				before, after = 165, 339.9
			}
			assert.InDelta(t, before, save.Hero.Exp, 1e-9)
			save.TickHero(4600)
			assert.InDelta(t, after, save.Hero.Exp, 1e-9)
		})
	}
}

// 藏经阁新增三门绝学：万花谷捆仙索(内门 260)、天剑宗踏影连斩(真传 520)、太虚观陨星坠(真传 520)。
func TestSectLibraryNewRound2Arms(t *testing.T) {
	cases := []struct {
		sect  string
		goods string
		rank  int
		merit int
		isArm bool
	}{
		{sect: "wanhua", goods: goodsArm + "whip", rank: RankInner, merit: 260, isArm: true},
		{sect: "tianjian", goods: goodsSkill + "shadow_step", rank: RankHeir, merit: 520},
		{sect: "taixu", goods: goodsSkill + "meteor_fall", rank: RankHeir, merit: 520},
	}
	for _, tc := range cases {
		t.Run(tc.sect+"_"+tc.goods, func(t *testing.T) {
			sv := looseSave(t)
			require.NoError(t, sv.JoinSect(tc.sect, 1000))
			sv.Hero.Path.Merit = 1000
			sv.Hero.Path.Rank = tc.rank - 1
			_, err := sv.Exchange(tc.goods)
			assert.ErrorIs(t, err, ErrUnavailable)

			sv.Hero.Path.Rank = tc.rank
			evs, err := sv.Exchange(tc.goods)
			require.NoError(t, err)
			assert.Equal(t, []Ev{{K: "path_exchange", S: tc.goods, N: tc.merit}}, evs)
			assert.Equal(t, 1000-tc.merit, sv.Hero.Path.Merit)
			if tc.isArm {
				assert.Contains(t, sv.Hero.ownedWeapons(), tc.goods[len(goodsArm):])
			} else {
				assert.Contains(t, sv.Hero.ownedSkills(), tc.goods[len(goodsSkill):])
			}
		})
	}
}

func TestWorldPathClockBalanceAndIdentity(t *testing.T) {
	sv := &Save{Hero: &Hero{Layer: 1, Realm: 2, Last: 100}, Sect: NewStorehouse(7, 100)}
	sv.Sect.Res.Stone = 0
	_, err := sv.FoundSect(200)
	require.ErrorIs(t, err, ErrCost)
	assert.Equal(t, int64(100), sv.Sect.Last)
	p := &Path{Sect: "taixu", Rank: RankInner, Stipend: "2027-01-01", Merit: math.MaxInt, Earned: math.MaxInt}
	sv.Hero.Path = p
	assert.False(t, sv.PathView("2026-12-31").StipendReady)
	_, err = sv.ClaimStipend("2026-12-31")
	assert.ErrorIs(t, err, ErrUnavailable)
	assert.Equal(t, "2027-01-01", p.Stipend)
	sv.Sect.Res.Stone = 100
	_, err = sv.Donate(Cost{Stone: 20})
	assert.Error(t, err)
	assert.Equal(t, 100, sv.Sect.Res.Stone)
	sv.GrantMerit(20)
	assert.Equal(t, math.MaxInt, p.Merit)
	assert.Equal(t, math.MaxInt, p.Earned)
	sv.Sect.Pills[PillHeal] = math.MaxInt
	_, err = sv.Exchange("pill_" + PillHeal)
	assert.Error(t, err)
	assert.Equal(t, math.MaxInt, p.Merit)
	assert.Error(t, sv.LeaveSect(99))
}
func TestWorldPathInvalidRankOrSect(t *testing.T) {
	sv := &Save{Hero: &Hero{Path: &Path{Sect: "taixu", Rank: math.MaxInt}}, Sect: NewStorehouse(1, 0)}
	_, err := sv.ClaimStipend("2027-01-01")
	require.Error(t, err)
	sv.Hero.Path = &Path{Sect: "missing"}
	_, err = sv.Exchange("pill_" + PillHeal)
	assert.Error(t, err)
}

func TestWorldPathCannotBackdateLeaveOrClaimInvalidDay(t *testing.T) {
	sv := looseSave(t)
	require.NoError(t, sv.JoinSect("jingang", 1100))
	sv.Hero.Last = 2000
	_, err := sv.ClaimStipend("bad")
	assert.Error(t, err)
	assert.Empty(t, sv.Hero.Path.Stipend)
	assert.Error(t, sv.LeaveSect(1200))
	assert.Equal(t, "disciple", sv.Identity())
}

func TestFoundSectChecksHeartbeatAndRecruitDeadlineBeforePayment(t *testing.T) {
	for _, now := range []int64{1500, math.MaxInt64 - 3600} {
		save := looseSave(t)
		save.Hero.Realm, save.Sect.Res.Stone, save.Seen = FoundRealm, FoundCost, 2000
		rng := save.Sect.Rng
		_, err := save.FoundSect(now)
		assert.Error(t, err)
		assert.Equal(t, FoundCost, save.Sect.Res.Stone)
		assert.Equal(t, rng, save.Sect.Rng)
		assert.Equal(t, int64(1000), save.Sect.Last)
		assert.False(t, save.Sect.IsFounded())
	}
}

func TestJoinSectDoesNotBackdateSettledHero(t *testing.T) {
	sv := looseSave(t)
	sv.Hero.Last = 2000
	assert.ErrorIs(t, sv.JoinSect("taixu", 1500), ErrUnavailable)
	assert.Equal(t, "loose", sv.Identity())
	assert.Equal(t, int64(2000), sv.Hero.Last)
}

func TestPathStipendRejectsInvalidLedgerAndFullPreview(t *testing.T) {
	sv := looseSave(t)
	require.NoError(t, sv.JoinSect("taixu", 1000))
	sv.Hero.Path.Stipend = "1"
	const day = "2027-01-01"
	assert.False(t, sv.PathView(day).StipendReady)
	_, err := sv.ClaimStipend(day)
	assert.Error(t, err)
	sv.Hero.Path.Stipend = ""
	sv.Sect.Res.Stone = math.MaxInt
	assert.False(t, sv.PathView(day).StipendReady)
	_, err = sv.ClaimStipend(day)
	assert.ErrorIs(t, err, ErrItemLimit)
	assert.Empty(t, sv.Hero.Path.Stipend)
}
