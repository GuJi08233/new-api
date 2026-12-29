package wendao

import (
	"math"
	"testing"

	"github.com/QuantumNous/new-api/pkg/doufa"
	"github.com/QuantumNous/new-api/pkg/dungeon"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

var (
	duelWon  = &doufa.Fight{Over: true, Won: true}
	duelLost = &doufa.Fight{Over: true}
)

// 每个地域、每一档难度、每个流派排出来的敌人与房间斗法的规则都认识，入门试炼也一样；难度越高敌人越强，斩首档有首领，
// 讨伐档末一波有精英，地域越远敌人越强。
func TestEveryContractOpensInTheFightRules(t *testing.T) {
	for _, class := range []string{dungeon.ClassWarrior, dungeon.ClassMage, dungeon.ClassRanger} {
		hero, err := NewHero(class, 0)
		require.NoError(t, err)
		hero.Realm = len(Regions) - 1
		book := &DuelBook{Rng: 99}
		for region := range Regions {
			var scales []int
			for tier := 1; tier <= MaxTier; tier++ {
				setup := hero.duelSetup(book.contractSetup(&Contract{Region: region, Tier: tier}))
				_, err := doufa.New(1, setup)
				require.NoError(t, err, "%s region %d tier %d", class, region, tier)
				scales = append(scales, setup.Scale.HP)
				last := setup.Waves[len(setup.Waves)-1]
				switch tier {
				case 1:
					assert.Len(t, setup.Waves, 2)
				case 2:
					assert.Len(t, setup.Waves, 3)
					assert.Equal(t, Regions[region].Elite, last[len(last)-1].Foe)
				case MaxTier:
					assert.Equal(t, []doufa.Group{{Foe: Regions[region].Boss, N: 1}}, last)
				}
			}
			assert.Equal(t, []int{102 + 8*region, 114 + 8*region, 126 + 8*region}, scales)
		}
		for sect := range trialWaves {
			_, err := doufa.New(1, hero.duelSetup(doufa.Setup{Room: Regions[0].Rooms[0], Waves: trialWaves[sect]}))
			require.NoError(t, err, sect)
		}
	}
	for _, sect := range NpcSects {
		assert.Contains(t, trialWaves, sect.Id, "every sect has an entry trial")
	}
}

// 榜单一天一换：悬赏与宗门任务各排好几张，只出在主角够得着的地域；同一天再换不变，换天以后整个换一批、入门试炼的次数清零、
// 昨天没打完的一场作废；存档没写回时再排一遍结果相同(只读的接口可以先在副本上算)。
func TestDuelBoardRollsOncePerDay(t *testing.T) {
	sv := looseSave(t)
	sv.Hero.Realm = 2
	sv.RollDuels("d1")
	require.Len(t, sv.Duels.Bounties, BountySlots)
	require.Len(t, sv.Duels.Tasks, TaskSlots)
	for _, c := range append(append([]*Contract(nil), sv.Duels.Bounties...), sv.Duels.Tasks...) {
		assert.True(t, sv.Hero.RegionOpen(c.Region), "%s is in an open region", c.Id)
		assert.GreaterOrEqual(t, c.Region, 1, "the board favors the farthest regions")
		assert.GreaterOrEqual(t, c.Tier, 1)
		assert.LessOrEqual(t, c.Tier, MaxTier)
		assert.Equal(t, ContractTries, c.Tries)
		size := (c.Region + 1) * c.Tier
		if c.Kind == DuelBounty {
			assert.Equal(t, Cost{Stone: 20 * size, Herb: 8 * size, Ore: 4 * size}, c.Reward)
		} else {
			assert.Equal(t, 30*c.Tier, c.Merit)
		}
	}
	first := append([]*Contract(nil), sv.Duels.Bounties...)
	sv.RollDuels("d1")
	assert.Equal(t, first, sv.Duels.Bounties, "the same day keeps its board")

	other := looseSave(t)
	other.Hero.Realm = 2
	other.RollDuels("d1")
	assert.Equal(t, sv.Duels.Bounties, other.Duels.Bounties, "the roll depends only on what the save already holds")

	sv.Duels.Trials = map[string]int{"jingang": TrialTries}
	sv.Duels.Active = &Duel{Kind: DuelBounty, Id: "b1"}
	sv.RollDuels("d2")
	assert.NotEqual(t, first, sv.Duels.Bounties)
	assert.Empty(t, sv.Duels.Trials)
	assert.Nil(t, sv.Duels.Active)

	fresh := looseSave(t)
	fresh.Hero = nil
	fresh.RollDuels("d1")
	assert.Empty(t, fresh.Duels.Bounties, "no hero, no board")
}

func TestInvalidDuelSetupPreservesTries(t *testing.T) {
	sv := looseSave(t)
	sv.RollDuels("d1")
	sv.Hero.Class = "retired_class"
	bounty := sv.Duels.Bounties[0]
	tries := bounty.Tries

	_, err := sv.StartDuel(DuelBounty, bounty.Id, 77, 500)
	assert.Equal(t, tries, bounty.Tries)
	require.ErrorIs(t, err, ErrUnavailable)
	assert.Nil(t, sv.Duels.Active)

	_, err = sv.StartDuel(DuelTrial, "taixu", 78, 501)
	require.ErrorIs(t, err, ErrUnavailable)
	assert.Zero(t, sv.Duels.Trials["taixu"])
	assert.Nil(t, sv.Duels.Active)

	_, err = sv.StartSpar(SparTarget{UserId: 88, Class: dungeon.ClassMage}, 79, 502)
	require.ErrorIs(t, err, ErrUnavailable)
	assert.Nil(t, sv.Duels.Active)
}

// 接下一张契约就用掉一次挑战，发出种子与开局；一次只能有一场；放弃不退次数；次数用完或做完就不能再接；够不着的地域、
// 不是宗门弟子都接不了宗门任务。
func TestStartingADuelSpendsATry(t *testing.T) {
	sv := looseSave(t)
	sv.RollDuels("d1")
	bounty := sv.Duels.Bounties[0]
	bounty.Region = 0

	duel, err := sv.StartDuel(DuelBounty, bounty.Id, 77, 500)
	require.NoError(t, err)
	assert.Equal(t, uint32(77), duel.Seed)
	assert.Equal(t, int64(500), duel.Issued)
	assert.Equal(t, ContractTries-1, bounty.Tries)
	assert.Equal(t, sv.Hero.Class, duel.Setup.Class)
	assert.Equal(t, doufa.StartingWeapons(sv.Hero.Class), duel.Setup.Weapons)
	_, err = doufa.New(duel.Seed, duel.Setup)
	require.NoError(t, err)
	_, err = sv.StartDuel(DuelBounty, sv.Duels.Bounties[1].Id, 78, 501)
	assert.ErrorIs(t, err, ErrUnavailable, "one fight at a time")

	require.NoError(t, sv.GiveUpDuel())
	assert.Equal(t, ContractTries-1, bounty.Tries, "giving up does not refund the try")
	assert.ErrorIs(t, sv.GiveUpDuel(), ErrUnavailable)
	_, err = sv.StartDuel(DuelBounty, bounty.Id, 79, 502)
	require.NoError(t, err)
	sv.Duels.Active = nil
	_, err = sv.StartDuel(DuelBounty, bounty.Id, 80, 503)
	assert.ErrorIs(t, err, ErrUnavailable, "both tries are used")

	far := sv.Duels.Bounties[1]
	far.Region = 3
	_, err = sv.StartDuel(DuelBounty, far.Id, 81, 504)
	assert.ErrorIs(t, err, ErrUnavailable, "a region the hero cannot reach yet")
	_, err = sv.StartDuel(DuelBounty, "nope", 82, 505)
	assert.ErrorIs(t, err, ErrAction)
	_, err = sv.StartDuel(DuelTask, sv.Duels.Tasks[0].Id, 83, 506)
	assert.ErrorIs(t, err, ErrUnavailable, "sect tasks are for sect disciples")
	_, err = sv.StartDuel("raid", "x", 84, 507)
	assert.ErrorIs(t, err, ErrAction)
}

// 打赢悬赏给资源并算完成，打输什么都没有；任务给贡献与一点灵石，宗门弟子才有；做完的契约不能再接。
func TestFinishingADuelPaysTheContract(t *testing.T) {
	sv := looseSave(t)
	sv.RollDuels("d1")
	bounty := sv.Duels.Bounties[0]
	bounty.Region = 0
	stone := sv.Sect.Res.Stone

	_, err := sv.StartDuel(DuelBounty, bounty.Id, 5, 100)
	require.NoError(t, err)
	evs, err := sv.FinishDuel(duelLost, 200)
	require.NoError(t, err)
	assert.Equal(t, []Ev{{K: "duel_lost", S: DuelBounty}}, evs)
	assert.Equal(t, stone, sv.Sect.Res.Stone)
	assert.False(t, bounty.Done)
	assert.Nil(t, sv.Duels.Active)

	_, err = sv.StartDuel(DuelBounty, bounty.Id, 6, 300)
	require.NoError(t, err)
	_, err = sv.FinishDuel(&doufa.Fight{}, 400)
	assert.ErrorIs(t, err, ErrUnavailable, "a fight that is not over settles nothing")
	evs, err = sv.FinishDuel(duelWon, 400)
	require.NoError(t, err)
	assert.Equal(t, "duel_won", evs[0].K)
	assert.Equal(t, stone+bounty.Reward.Stone, sv.Sect.Res.Stone)
	assert.True(t, bounty.Done)
	_, err = sv.StartDuel(DuelBounty, bounty.Id, 7, 500)
	assert.ErrorIs(t, err, ErrUnavailable, "a finished contract is gone")
	_, err = sv.FinishDuel(duelWon, 600)
	assert.ErrorIs(t, err, ErrUnavailable, "nothing in progress")

	require.NoError(t, sv.JoinSect("jingang", 1000))
	task := sv.Duels.Tasks[0]
	task.Region = 0
	_, err = sv.StartDuel(DuelTask, task.Id, 8, 1100)
	require.NoError(t, err)
	_, err = sv.FinishDuel(duelWon, 1200)
	require.NoError(t, err)
	assert.Equal(t, task.Merit, sv.Hero.Path.Merit)
	assert.Equal(t, task.Reward.Stone, sv.Sect.Res.Stone-stone-bounty.Reward.Stone)
}

func startSectTask(t *testing.T) (*Save, *Contract) {
	t.Helper()
	sv := looseSave(t)
	require.NoError(t, sv.JoinSect("jingang", 1000))
	sv.RollDuels("d1")
	sv.Sect.Daily.Tasks = []DailyTask{{Key: TaskSect, Need: 1}}
	task := sv.Duels.Tasks[0]
	_, err := sv.StartDuel(DuelTask, task.Id, 8, 1100)
	require.NoError(t, err)
	return sv, task
}

func TestTaskRequiresMembershipUntilSettlement(t *testing.T) {
	t.Run("leave blocked until victory", func(t *testing.T) {
		sv, task := startSectTask(t)
		active, path := sv.Duels.Active, *sv.Hero.Path
		stone := sv.Sect.Res.Stone
		require.ErrorIs(t, sv.LeaveSect(1150), ErrUnavailable)
		assert.Equal(t, path, *sv.Hero.Path)
		assert.Same(t, active, sv.Duels.Active)

		_, err := sv.FinishDuel(duelWon, 1200)
		require.NoError(t, err)
		_, err = sv.FinishDuel(duelWon, 1201)
		assert.ErrorIs(t, err, ErrUnavailable)
		assert.True(t, task.Done)
		assert.Equal(t, 1, sv.Sect.Daily.Tasks[0].Have)
		assert.Equal(t, stone+task.Reward.Stone, sv.Sect.Res.Stone)
		assert.Equal(t, task.Merit, sv.Hero.Path.Merit)
		assert.Equal(t, task.Merit, sv.Hero.Path.Earned)
	})

	t.Run("legacy task after leaving", func(t *testing.T) {
		sv, task := startSectTask(t)
		sv.Hero.Path = &Path{Left: 1150}
		active, resources := sv.Duels.Active, sv.Sect.Res
		_, err := sv.FinishDuel(duelWon, 1200)
		assert.ErrorIs(t, err, ErrUnavailable)
		assert.Same(t, active, sv.Duels.Active)
		assert.False(t, task.Done)
		assert.Zero(t, sv.Sect.Daily.Tasks[0].Have)
		assert.Equal(t, resources, sv.Sect.Res)
		require.NoError(t, sv.GiveUpDuel())
	})

	t.Run("only active tasks block leaving", func(t *testing.T) {
		sv, _ := startSectTask(t)
		require.NoError(t, sv.GiveUpDuel())
		bounty, err := sv.StartDuel(DuelBounty, sv.Duels.Bounties[0].Id, 9, 1200)
		require.NoError(t, err)
		require.NoError(t, sv.LeaveSect(1250))
		assert.Equal(t, "loose", sv.Identity())
		assert.Same(t, bounty, sv.Duels.Active)
	})
}

// 入门试炼：散修才能打，打赢就拜入那个宗门(退出宗门不满七天还不能)；每个宗门每天最多 TrialTries 次，输了也用掉一次。
func TestEntryTrialGatesJoiningASect(t *testing.T) {
	sv := looseSave(t)
	sv.RollDuels("d1")
	_, err := sv.StartDuel(DuelTrial, "shaolin", 1, 10)
	assert.ErrorIs(t, err, ErrAction)

	for i := 0; i < TrialTries; i++ {
		_, err = sv.StartDuel(DuelTrial, "taixu", uint32(2+i), 20)
		require.NoError(t, err)
		_, err = sv.FinishDuel(duelLost, 30)
		require.NoError(t, err)
	}
	assert.Equal(t, "loose", sv.Identity())
	_, err = sv.StartDuel(DuelTrial, "taixu", 9, 40)
	assert.ErrorIs(t, err, ErrUnavailable, "five tries a day per sect")
	_, err = sv.StartDuel(DuelTrial, "wanhua", 10, 40)
	require.NoError(t, err, "another sect has its own tries")
	evs, err := sv.FinishDuel(duelWon, 50)
	require.NoError(t, err)
	assert.Equal(t, Ev{K: "path_join", S: "wanhua"}, evs[len(evs)-1])
	assert.Equal(t, "disciple", sv.Identity())
	assert.Equal(t, "wanhua", sv.Hero.Path.Sect)
	_, err = sv.StartDuel(DuelTrial, "jingang", 11, 60)
	assert.ErrorIs(t, err, ErrUnavailable, "a disciple does not take another entry trial")

	require.NoError(t, sv.LeaveSect(100))
	sv.RollDuels("d2")
	_, err = sv.StartDuel(DuelTrial, "jingang", 12, 100+PathRejoinWait-1)
	assert.ErrorIs(t, err, ErrUnavailable, "seven days after leaving a sect")
	_, err = sv.StartDuel(DuelTrial, "jingang", 13, 100+PathRejoinWait)
	require.NoError(t, err)
}

// 页面看到的契约：宗门任务只有宗门弟子看得到；进行中的一场只给种类与编号，不带种子与开局；够不着的地域标出来。
func TestDuelViewHidesTheIssuedFight(t *testing.T) {
	sv := looseSave(t)
	sv.RollDuels("d1")
	sv.Duels.Bounties[0].Region = 0
	view := sv.DuelView()
	assert.Empty(t, view.Tasks)
	assert.Equal(t, []bool{true, false, false, false, false, false}, view.Open)
	assert.Nil(t, view.Active)
	_, err := sv.StartDuel(DuelBounty, sv.Duels.Bounties[0].Id, 31, 10)
	require.NoError(t, err)
	assert.Equal(t, &ActiveDuel{Kind: DuelBounty, Id: "b1", Token: sv.Duels.Active.Token}, sv.DuelView().Active)
	require.NoError(t, sv.JoinSect("jingang", 20))
	assert.Len(t, sv.DuelView().Tasks, TaskSlots)

	empty := &Save{}
	assert.Nil(t, empty.DuelView())
}

// 道友镜像切磋：按对方境界、层数与流派确定性生成 1 波 mirror_cultivator，每日首 3 胜发宗门灵石/声望与器魂，之后可无限友谊切磋；
// 归墟海(地域 5)在突破炼虚或通关退潮礁滩(gx_tide)后开放。
func TestDuelMirrorSparAndRegionFiveOpen(t *testing.T) {
	sv := looseSave(t)
	sv.RollDuels("d1")
	assert.False(t, sv.Hero.RegionOpen(5))
	sv.Hero.Nodes["gx_tide"] = &NodeRecord{Clears: 1}
	assert.True(t, sv.Hero.RegionOpen(5))

	for _, class := range []string{dungeon.ClassWarrior, dungeon.ClassMage, dungeon.ClassRanger} {
		for realm := 0; realm <= MaxRealm; realm++ {
			setup := sv.Hero.duelSetup(SparSetup(SparTarget{UserId: 99, Name: "道友", Class: class, Realm: realm, Layer: 5}))
			require.Len(t, setup.Waves, 1)
			assert.Equal(t, []doufa.Group{{Foe: SparFoeId, N: 1}}, setup.Waves[0])
			_, err := doufa.New(42, setup)
			require.NoError(t, err, "%s realm %d", class, realm)
		}
	}

	target := SparTarget{UserId: 88, Name: "太虚道友", Class: dungeon.ClassMage, Realm: 2, Layer: 4}
	beforeStone := sv.Sect.Res.Stone
	beforeRep := sv.Sect.Res.Rep
	beforeEssence := sv.Hero.Essence

	for i := 1; i <= SparDailyRewardWins; i++ {
		duel, err := sv.StartSpar(target, uint32(10+i), int64(100*i))
		require.NoError(t, err)
		assert.Equal(t, DuelKindSpar, duel.Kind)
		assert.Equal(t, "88", duel.Id)
		assert.Equal(t, "太虚道友", duel.TargetName)
		evs, err := sv.FinishDuel(duelWon, int64(100*i+50))
		require.NoError(t, err)
		assert.Contains(t, evs, Ev{K: "essence", N: SparRewardEssence})
		assert.Equal(t, i, sv.DuelView().SparWins)
	}
	assert.Equal(t, beforeStone+3*(120+2*40), sv.Sect.Res.Stone)
	assert.Equal(t, beforeRep+3*SparRewardRep, sv.Sect.Res.Rep)
	assert.Equal(t, beforeEssence+3*SparRewardEssence, sv.Hero.Essence)

	// 第 4 次及以后为无奖友谊切磋，不阻拦发起也不发额外奖励。
	_, err := sv.StartSpar(target, 99, 500)
	require.NoError(t, err)
	evs, err := sv.FinishDuel(duelWon, 550)
	require.NoError(t, err)
	assert.Equal(t, []Ev{{K: "duel_won", S: DuelKindSpar}}, evs)
	assert.Equal(t, beforeStone+3*(120+2*40), sv.Sect.Res.Stone)
	assert.Equal(t, beforeEssence+3*SparRewardEssence, sv.Hero.Essence)

	// 换日后有奖切磋次数重置。
	sv.RollDuels("d2")
	assert.Equal(t, 0, sv.DuelView().SparWins)
	_, err = sv.StartSpar(target, 100, 600)
	require.NoError(t, err)
	evs, err = sv.FinishDuel(duelWon, 650)
	require.NoError(t, err)
	assert.Contains(t, evs, Ev{K: "essence", N: SparRewardEssence})
}

// 炼虚和合体共用归墟海房间，镜像强度和读档后的胜场奖励仍按各自的境界计算。
func TestSparHetiSnapshotAndReward(t *testing.T) {
	for _, tc := range []struct {
		realm int
		scale doufa.FoeScale
		stone int
	}{
		{5, doufa.FoeScale{HP: 195, Dmg: 165}, 320},
		{6, doufa.FoeScale{HP: 217, Dmg: 180}, 360},
	} {
		sv := looseSave(t)
		sv.RollDuels("d1")
		target := SparTarget{UserId: 88, Class: dungeon.ClassRanger, Realm: tc.realm, Layer: 1}
		duel, err := sv.StartSpar(target, 42, 1000)
		require.NoError(t, err)
		assert.Equal(t, Regions[5].Rooms[0], duel.Setup.Room, "realm %d", tc.realm)
		assert.Equal(t, tc.scale, duel.Setup.Scale, "realm %d", tc.realm)
		assert.Equal(t, tc.realm, duel.TargetRealm)

		data, err := sv.Encode()
		require.NoError(t, err)
		restored, err := ParseSave(data)
		require.NoError(t, err)
		require.NotNil(t, restored.Duels.Active)
		assert.Equal(t, tc.realm, restored.Duels.Active.TargetRealm)

		before := restored.Sect.Res.Stone
		_, err = restored.FinishDuel(duelWon, 1050)
		require.NoError(t, err)
		assert.Equal(t, tc.stone, restored.Sect.Res.Stone-before, "realm %d", tc.realm)
	}
}

func TestDuelInvalidSettlementKeepsContract(t *testing.T) {
	for _, tc := range []struct {
		name   string
		change func(*Save)
	}{
		{"future issue", func(s *Save) { s.Duels.Active.Issued = 1201 }},
		{"unknown kind", func(s *Save) { s.Duels.Active.Kind = "missing" }},
		{"bounty as spar", func(s *Save) { s.Duels.Active.Kind = DuelKindSpar }},
		{"other unstarted bounty", func(s *Save) {
			first, second := s.Duels.Bounties[0], s.Duels.Bounties[1]
			second.Region, second.Tier = first.Region, first.Tier
			s.Duels.Active.Id = second.Id
		}},
		{"different valid tier", func(s *Save) {
			b := s.Duels.Bounties[0]
			b.Tier = b.Tier%MaxTier + 1
		}},
		{"negative payout", func(s *Save) { s.Duels.Bounties[0].Reward.Herb = -1 }},
		{"invalid region", func(s *Save) { s.Duels.Bounties[0].Region = -1 }},
		{"mismatched kind", func(s *Save) { s.Duels.Bounties[0].Kind = DuelTask }},
		{"invalid tier", func(s *Save) { s.Duels.Bounties[0].Tier = MaxTier + 1 }},
	} {
		t.Run(tc.name, func(t *testing.T) {
			save := looseSave(t)
			save.RollDuels(weekMonday)
			save.Sect.Res.Herb = 10
			_, err := save.StartDuel(DuelBounty, "b1", 7, 1100)
			require.NoError(t, err)
			tc.change(save)
			before, err := save.Encode()
			require.NoError(t, err)
			_, err = save.FinishDuel(duelWon, 1200)
			require.ErrorIs(t, err, ErrUnavailable)
			after, err := save.Encode()
			require.NoError(t, err)
			assert.Equal(t, before, after)
		})
	}
}

func TestDuelFailedEntryKeepsActive(t *testing.T) {
	save := looseSave(t)
	save.RollDuels(weekMonday)
	active, err := save.StartDuel(DuelTrial, "jingang", 19, 100)
	require.NoError(t, err)
	// 旧档中身份已经改变，入门失败后仍能放弃这一场。
	save.Hero.Path = &Path{Sect: "taixu"}
	evs, err := save.FinishDuel(duelWon, 200)
	require.ErrorIs(t, err, ErrUnavailable)
	assert.Empty(t, evs)
	assert.Same(t, active, save.Duels.Active)
	assert.Equal(t, "taixu", save.Hero.Path.Sect)
	require.NoError(t, save.GiveUpDuel())
}

func TestDuelActualRewardAtCapacity(t *testing.T) {
	save, task := startSectTask(t)
	save.Sect.Res.Stone = math.MaxInt - 1
	save.Hero.Path.Merit, save.Hero.Path.Earned = math.MaxInt-10, math.MaxInt-2
	evs, err := save.FinishDuel(duelWon, 1200)
	require.NoError(t, err)
	assert.True(t, task.Done)
	assert.Equal(t, math.MaxInt, save.Sect.Res.Stone)
	assert.Contains(t, evs, Ev{K: "res", S: "stone", N: 1})
	assert.Equal(t, math.MaxInt, save.Hero.Path.Earned)
	assert.Equal(t, math.MaxInt-8, save.Hero.Path.Merit)
	assert.Contains(t, evs, Ev{K: "path_merit", N: 2})

	save.Hero.Essence, save.Sect.Res.Rep = math.MaxInt-1, math.MaxInt
	_, err = save.StartSpar(SparTarget{UserId: 88, Class: dungeon.ClassMage}, 9, 1300)
	require.NoError(t, err)
	evs, err = save.FinishDuel(duelWon, 1400)
	require.NoError(t, err)
	assert.Equal(t, math.MaxInt, save.Hero.Essence)
	assert.Equal(t, math.MaxInt, save.Sect.Res.Stone)
	assert.Equal(t, math.MaxInt, save.Sect.Res.Rep)
	assert.Contains(t, evs, Ev{K: "essence", N: 1})
	assert.False(t, hasEv(evs, "res"))
	assert.Equal(t, 1, save.Duels.SparWins)
}
