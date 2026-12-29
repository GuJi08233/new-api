package wendao

import (
	"math"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const hour = int64(3600)

func TestDiscipleLayerRoundingAndBottleneck(t *testing.T) {
	s := NewSect(1, 0)
	d := s.Disciples[0]
	assert.Empty(t, s.addExp(d, 100-1e-6))
	assert.Equal(t, 1, d.Layer)
	d.Layer, d.Exp = MaxLayer-1, 0
	need := ExpNeed(0, MaxLayer)
	evs := s.addExp(d, math.Nextafter(ExpNeed(0, MaxLayer-1)+need, 0))
	assert.True(t, d.Bottleneck())
	assert.Equal(t, need, d.Exp)
	assert.Equal(t, []Ev{{K: "layer", Who: &d.Name, N: 1}, {K: "bottleneck", Who: &d.Name}}, evs)
	assert.Empty(t, s.addExp(d, 1))
}

// 离线收益最多结算 12 小时：隔 30 小时上线与隔 12 小时上线拿到的一样多。
func TestTickCapsOfflineProgress(t *testing.T) {
	capped := NewSect(1, 0)
	capped.Tick(30 * hour)
	exact := NewSect(1, 0)
	exact.Tick(OfflineCap)

	assert.Equal(t, exact.Res, capped.Res)
	assert.Equal(t, exact.Disciples[0].Layer, capped.Disciples[0].Layer)
	assert.InDelta(t, exact.Disciples[0].Exp, capped.Disciples[0].Exp, 1e-9)
	// 开局主殿 1 级、聚灵阵 1 级、灵田 1 级：每小时 50 灵石、25 灵草。
	assert.Equal(t, 200+50*12, capped.Res.Stone)
	assert.Equal(t, 100+25*12, capped.Res.Herb)
	assert.Equal(t, int64(30*hour), capped.Last)
}

// 产出的零头留到下一次，分几次结算与一次结算拿到的一样多。
func TestTickKeepsFractionalProduction(t *testing.T) {
	split := NewSect(1, 0)
	for at := int64(1); at <= 3600; at++ {
		split.Tick(at)
	}
	whole := NewSect(1, 0)
	whole.Tick(3600)
	assert.Equal(t, whole.Res.Stone, split.Res.Stone)
	assert.Equal(t, whole.Res.Herb, split.Res.Herb)
}

// A settlement that refreshes the alliance level before Tick must apply the
// level's production multiplier to the whole offline interval.
func TestTickUsesTheCurrentAllianceLevel(t *testing.T) {
	base := NewSect(1, 0)
	base.Res = Cost{}
	base.AllianceLevel = 0
	base.Tick(hour)

	upgraded := NewSect(1, 0)
	upgraded.Res = Cost{}
	upgraded.AllianceLevel = 3
	upgraded.Tick(hour)

	assert.Equal(t, int(upgraded.Rates(0).Stone), upgraded.Res.Stone)
	assert.Equal(t, int(upgraded.Rates(0).Herb), upgraded.Res.Herb)
	assert.Greater(t, upgraded.Res.Stone, base.Res.Stone)
	assert.Greater(t, upgraded.Res.Herb, base.Res.Herb)
}

// 受伤期间只按三成速度修炼，伤好之后恢复。
func TestInjuryOnlySlowsTheInjuredPart(t *testing.T) {
	s := NewSect(1, 0)
	d := s.Disciples[0]
	d.Exp, d.Layer = 0, 1
	d.Injured = 2 * hour
	rate := s.cultivateRate(d, JobCultivate)
	s.Tick(4 * hour)
	expected := rate*2*injuredExp + rate*2
	total := d.Exp
	for layer := 1; layer < d.Layer; layer++ {
		total += ExpNeed(0, layer)
	}
	assert.InDelta(t, expected, total, 1e-6)
}

func TestRecoveredWorkersProduceForHealthyOfflineTime(t *testing.T) {
	for _, job := range []string{JobArray, JobField, JobMine, "outpost"} {
		t.Run(job, func(t *testing.T) {
			const start = int64(100000)
			sect := NewSect(1, start)
			sect.Res = Cost{}
			sect.Buildings[BuildingMine] = 1
			worker := sect.Disciples[0]
			worker.Job, worker.Injured = job, start+2*hour
			if job == "outpost" {
				sect.Outposts = []Outpost{{Region: 1}}
				worker.Job, worker.Outpost = JobCultivate, 1
			}
			for _, d := range sect.Disciples[1:] {
				d.Job = JobCultivate
			}
			before, after := sect.Rates(start), sect.Rates(start+2*hour)
			raw, err := (&Save{Sect: sect}).Encode()
			require.NoError(t, err)
			whole, err := ParseSave(raw)
			require.NoError(t, err)
			split, err := ParseSave(raw)
			require.NoError(t, err)
			whole.Sect.Tick(start + 4*hour)
			split.Sect.Tick(start + 2*hour)
			split.Sect.Tick(start + 4*hour)
			assert.Equal(t, split.Sect.Res, whole.Sect.Res)
			assert.InDelta(t, 2*(before.Stone+after.Stone), float64(whole.Sect.Res.Stone)+whole.Sect.Carry.Stone, 1e-9)
			assert.InDelta(t, 2*(before.Herb+after.Herb), float64(whole.Sect.Res.Herb)+whole.Sect.Carry.Herb, 1e-9)
			assert.InDelta(t, 2*(before.Ore+after.Ore), float64(whole.Sect.Res.Ore)+whole.Sect.Carry.Ore, 1e-9)
		})
	}
}

// 主殿之外的建筑不能高过主殿；资源不够什么都不扣。
func TestUpgradeIsCappedByHallAndCost(t *testing.T) {
	s := NewSect(1, 0)
	_, err := s.Apply(Action{Type: "upgrade", Building: BuildingField}, 0)
	require.ErrorIs(t, err, ErrUnavailable)

	s.Res = Cost{Stone: 10}
	_, err = s.Apply(Action{Type: "upgrade", Building: BuildingHall}, 0)
	require.ErrorIs(t, err, ErrCost)
	assert.Equal(t, 10, s.Res.Stone)

	s.Res = Cost{Stone: 1000, Rep: 100}
	evs, err := s.Apply(Action{Type: "upgrade", Building: BuildingHall}, 0)
	require.NoError(t, err)
	assert.Equal(t, 2, s.Buildings[BuildingHall])
	assert.Equal(t, Cost{Stone: 1000 - BuildingCost(BuildingHall, 2).Stone, Rep: 100 - BuildingCost(BuildingHall, 2).Rep}, s.Res)
	assert.Equal(t, []Ev{{K: "built", S: BuildingHall, N: 2}}, evs)
}

// 第九层修满之前不能突破；突破成功进入下一境界第一层，失败损失修为并受伤。
func TestBreakthrough(t *testing.T) {
	s := NewSect(7, 0)
	d := s.Disciples[0]
	_, err := s.Apply(Action{Type: "breakthrough", Disciple: d.Id}, 0)
	require.ErrorIs(t, err, ErrUnavailable)

	successes, failures := 0, 0
	for seed := uint64(1); seed <= 200; seed++ {
		s.Rng = Rng{S: seed}
		d.Realm, d.Layer, d.Exp, d.Injured = 0, MaxLayer, ExpNeed(0, MaxLayer), 0
		_, err := s.Apply(Action{Type: "breakthrough", Disciple: d.Id}, 0)
		require.NoError(t, err)
		if d.Realm == 1 {
			successes++
			assert.Equal(t, 1, d.Layer)
			assert.Zero(t, d.Exp)
			continue
		}
		failures++
		assert.Equal(t, MaxLayer, d.Layer)
		assert.InDelta(t, ExpNeed(0, MaxLayer)*(1-breakFailExp), d.Exp, 1e-9)
		assert.Equal(t, int64(breakInjury), d.Injured)
	}
	assert.Positive(t, successes)
	assert.Positive(t, failures)
}

// 破境丹加成功率，稳重加成功率，最高 95%。
func TestBreakChance(t *testing.T) {
	d := &Disciple{Realm: 0, Talent: 3, Trait: TraitBrave}
	assert.Equal(t, 80, BreakChance(d, false))
	assert.Equal(t, 95, BreakChance(d, true))
	d.Realm, d.Talent = 3, 1
	assert.Equal(t, 20, BreakChance(d, false))
	d.Trait = TraitSteady
	assert.Equal(t, 55, BreakChance(d, true))
	d.Realm = MaxRealm
	assert.Zero(t, BreakChance(d, true))
}

// 聚气丹服一颗要等六小时才能服下一颗。
func TestQiPillCooldown(t *testing.T) {
	s := NewSect(1, 0)
	d := s.Disciples[0]
	s.Pills[PillQi] = 2
	_, err := s.Apply(Action{Type: "use_pill", Pill: PillQi, Disciple: d.Id}, 0)
	require.NoError(t, err)
	_, err = s.Apply(Action{Type: "use_pill", Pill: PillQi, Disciple: d.Id}, hour)
	require.ErrorIs(t, err, ErrUnavailable)
	assert.Equal(t, 1, s.Pills[PillQi])
	_, err = s.Apply(Action{Type: "use_pill", Pill: PillQi, Disciple: d.Id}, qiPillCooldown)
	require.NoError(t, err)
	assert.Zero(t, s.Pills[PillQi])
}

// 历练回来之前不能结算；回来后弟子回到宗门，收获进库，同一种历练同时只能派一队。
func TestMissionRoundTrip(t *testing.T) {
	s := NewSect(3, 0)
	a, b := s.Disciples[0], s.Disciples[1]
	require.NoError(t, s.dispatch("herbs", []int{a.Id}, 0))
	require.ErrorIs(t, s.dispatch("herbs", []int{b.Id}, 0), ErrUnavailable, "同一种历练只能派一队")
	require.ErrorIs(t, s.dispatch("patrol", []int{a.Id}, 0), ErrUnavailable, "弟子已经出发了")
	require.ErrorIs(t, s.dispatch("ore", []int{b.Id}, 0), ErrUnavailable, "主殿 2 级才解锁")
	require.ErrorIs(t, s.dispatch("patrol", []int{b.Id}, 0), ErrUnavailable, "主殿 1 级只能派一队")

	id := s.Missions[0].Id
	_, err := s.Apply(Action{Type: "claim", Id: id}, hour-1)
	require.ErrorIs(t, err, ErrUnavailable)

	herb := s.Res.Herb
	evs, err := s.Apply(Action{Type: "claim", Id: id}, hour)
	require.NoError(t, err)
	assert.Empty(t, s.Missions)
	assert.Zero(t, a.Mission)
	require.NotEmpty(t, evs)
	var outcome *Ev
	for i := range evs {
		if evs[i].K == "mission" {
			outcome = &evs[i]
		}
	}
	require.NotNil(t, outcome)
	assert.Greater(t, s.Res.Herb, herb)
	assert.Equal(t, 1, s.Stats.Missions)
}

// 一键结算：只结算已经回来的派遣，每支各算成败与收获，功课按结算了几支记；没有回来的照旧在外，重复点不会再拿一份。
func TestClaimAllReturnedMissions(t *testing.T) {
	s := NewSect(3, 0)
	s.Buildings[BuildingHall] = 6
	a, b := s.Disciples[0], s.Disciples[1]
	c := s.addDisciple(&Candidate{Layer: 1}, 0)
	_, err := s.Apply(Action{Type: "claim_all"}, 0)
	require.ErrorIs(t, err, ErrUnavailable, "nothing to claim")

	require.NoError(t, s.dispatch("patrol", []int{a.Id}, 0))
	require.NoError(t, s.dispatch("herbs", []int{b.Id}, 0))
	require.NoError(t, s.dispatch("ore", []int{c.Id}, 0))
	s.Daily.Tasks = []DailyTask{{Key: TaskClaim, Need: 3}}

	evs, err := s.Apply(Action{Type: "claim_all"}, hour)
	require.NoError(t, err)
	assert.Equal(t, 2, countEvs(evs, "mission"), "patrol and herbs are back")
	require.Len(t, s.Missions, 1)
	assert.Equal(t, "ore", s.Missions[0].Key)
	assert.Zero(t, a.Mission)
	assert.Zero(t, b.Mission)
	assert.NotZero(t, c.Mission)
	assert.Equal(t, 2, s.Stats.Missions)
	assert.Equal(t, 2, s.Daily.Tasks[0].Have)

	res := s.Res
	_, err = s.Apply(Action{Type: "claim_all"}, hour)
	require.ErrorIs(t, err, ErrUnavailable, "a repeated request finds nothing left")
	assert.Equal(t, res, s.Res)
	assert.Equal(t, 2, s.Stats.Missions)
}

// 叫回的队伍没有收获。
func TestRecallReturnsTeamWithoutReward(t *testing.T) {
	s := NewSect(3, 0)
	a := s.Disciples[0]
	require.NoError(t, s.dispatch("patrol", []int{a.Id}, 0))
	before := s.Res
	_, err := s.Apply(Action{Type: "recall", Id: s.Missions[0].Id}, 0)
	require.NoError(t, err)
	assert.Zero(t, a.Mission)
	assert.Empty(t, s.Missions)
	assert.Equal(t, before, s.Res)
}

// 成功率：总战力等于推荐战力时七成，五行相合与藏经阁加成，夹在 10%~95%。
func TestMissionChance(t *testing.T) {
	spec, ok := missionSpec("herbs")
	require.True(t, ok)
	assert.Equal(t, 70, MissionChance(spec, []int{16}, []int{0}, 0))
	assert.Equal(t, 84, MissionChance(spec, []int{16}, []int{1}, 2))
	assert.Equal(t, 95, MissionChance(spec, []int{40, 40}, []int{1, 1}, 0))
	assert.Equal(t, 10, MissionChance(spec, []int{1}, []int{0}, 0))
}

// 招募要有空位、付得起；弟子上限是主殿等级加二。
func TestRecruitNeedsRoomAndCost(t *testing.T) {
	s := NewSect(5, 0)
	s.Recruits[0] = &Candidate{Name: [3]int{1, 2, -1}, Talent: 3, Trait: TraitBrave, Layer: 1}
	s.Res = Cost{Stone: 50}
	_, err := s.Apply(Action{Type: "recruit", Index: 0}, 0)
	require.ErrorIs(t, err, ErrCost)
	s.Res = Cost{Stone: 500, Rep: 10}
	_, err = s.Apply(Action{Type: "recruit", Index: 0}, 0)
	require.NoError(t, err)
	assert.Len(t, s.Disciples, 3)
	assert.Equal(t, Cost{Stone: 300}, s.Res, "良品资质花 200 灵石、10 声望")
	assert.Nil(t, s.Recruits[0])

	s.Recruits[1] = &Candidate{Talent: 1, Layer: 1}
	_, err = s.Apply(Action{Type: "recruit", Index: 1}, 0)
	require.ErrorIs(t, err, ErrUnavailable, "主殿 1 级最多三名弟子")
}

// 帮工的弟子提高建筑产出，每座最多两名，建筑没建时不能去。
func TestWorkersBoostProduction(t *testing.T) {
	s := NewSect(5, 0)
	base := s.Rates(0)
	require.NoError(t, s.assign(s.Disciples[0].Id, JobField, 0))
	assert.InDelta(t, base.Herb*(1+workerBonus), s.Rates(0).Herb, 1e-9)
	require.ErrorIs(t, s.assign(s.Disciples[1].Id, JobMine, 0), ErrUnavailable)

	s.Disciples[0].Injured = hour
	assert.InDelta(t, base.Herb, s.Rates(0).Herb, 1e-9, "受伤的弟子不能帮工")
}

// 建筑视图同时给出当前等级和下一级基准效果：未建无当前效果，满级无下一级效果，丹房给出新解锁丹药。
func TestBuildingViewIncludesCurrentAndNextEffects(t *testing.T) {
	s := NewSect(7, 0)
	s.Buildings[BuildingHall] = 2
	s.Buildings[BuildingAlchemy] = 1
	s.Buildings[BuildingMine] = 0
	s.Buildings[BuildingLibrary] = MaxBuildingLevel
	view := s.View(0)
	byKey := map[string]BuildingView{}
	for _, b := range view.Buildings {
		byKey[b.Key] = b
	}

	assert.Equal(t, &BuildingEffect{StonePerHour: 40, Cap: 4, Missions: 1}, byKey[BuildingHall].Current)
	assert.Equal(t, &BuildingEffect{StonePerHour: 60, Cap: 5, Missions: 2}, byKey[BuildingHall].Next)
	assert.Nil(t, byKey[BuildingMine].Current)
	assert.Equal(t, &BuildingEffect{OrePerHour: 12}, byKey[BuildingMine].Next)
	assert.Equal(t, &BuildingEffect{DoublePct: 4, Unlocks: []string{PillHeal}}, byKey[BuildingAlchemy].Current)
	assert.Equal(t, &BuildingEffect{DoublePct: 8, Unlocks: []string{PillQi, PillPeiyuan}}, byKey[BuildingAlchemy].Next)
	assert.Equal(t, &BuildingEffect{PowerPct: 60, MissionPct: 20}, byKey[BuildingLibrary].Current)
	assert.Nil(t, byKey[BuildingLibrary].Next)
}

// 奇遇处理之前不会出现新的；花费不够的选项不能选。
func TestEventChoices(t *testing.T) {
	s := NewSect(9, 0)
	s.Tick(s.NextEventAt)
	require.NotNil(t, s.Event)
	s.Event = &Event{Key: "caravan"}
	s.Res = Cost{Stone: 100, Ore: 0}
	assert.Equal(t, [2]bool{true, false}, s.EventChoices(0))
	_, err := s.Apply(Action{Type: "event", Choice: 1}, 0)
	require.ErrorIs(t, err, ErrUnavailable)
	evs, err := s.Apply(Action{Type: "event", Choice: 0}, 0)
	require.NoError(t, err)
	assert.Nil(t, s.Event)
	assert.Equal(t, 0, s.Res.Stone)
	assert.Equal(t, 250, s.Res.Herb)
	assert.Contains(t, evs, Ev{K: "res", S: "herb", N: 250})
	assert.GreaterOrEqual(t, s.NextEventAt, int64(eventMinGap))
}

// 五行相克：金克木、木克土、土克水、水克火、火克金。
func TestElementEdge(t *testing.T) {
	const metal, wood, water, fire, earth = 0, 1, 2, 3, 4
	for _, pair := range [][2]int{{metal, wood}, {wood, earth}, {earth, water}, {water, fire}, {fire, metal}} {
		assert.Equal(t, 1, ElementEdge(pair[0], pair[1]))
		assert.Equal(t, -1, ElementEdge(pair[1], pair[0]))
	}
	assert.Zero(t, ElementEdge(metal, water))
	assert.Zero(t, ElementEdge(fire, fire))
}

func newTestTournament(t *testing.T) (*Sect, *Tournament) {
	s := NewSect(11, 0)
	s.Pills[PillHeal] = 5
	tour, err := NewTournament(21, s, []int{s.Disciples[0].Id, s.Disciples[1].Id}, 0)
	require.NoError(t, err)
	return s, tour
}

// 大比最多带三颗回春丹；受伤或外出的弟子不能报名。
func TestNewTournamentChecksTeam(t *testing.T) {
	s, tour := newTestTournament(t)
	assert.Equal(t, PouchPills, tour.Taken)
	assert.Len(t, tour.Fighters, 2)
	assert.Equal(t, PhasePick, tour.Phase)
	require.NotNil(t, tour.Opponent)

	s.Disciples[0].Injured = hour
	_, err := NewTournament(1, s, []int{s.Disciples[0].Id}, 0)
	require.ErrorIs(t, err, ErrUnavailable)
	_, err = NewTournament(1, s, []int{s.Disciples[1].Id, s.Disciples[1].Id}, 0)
	require.ErrorIs(t, err, ErrAction)
	_, err = NewTournament(1, s, nil, 0)
	require.ErrorIs(t, err, ErrAction)
}

// 法术要两点灵力；回春丹满血时不能服；输了一场大比就结束。
func TestDuelRules(t *testing.T) {
	_, tour := newTestTournament(t)
	require.ErrorIs(t, tour.Play(MoveStrike, 0), ErrAction, "先选人上场")
	require.NoError(t, tour.Play("pick", 0))
	require.ErrorIs(t, tour.Play(MoveSpell, 0), ErrAction)
	require.ErrorIs(t, tour.Play(MovePill, 0), ErrAction)

	me := tour.Fighters[0]
	tour.Intent = MoveGuard
	require.NoError(t, tour.Play(MoveMeditate, 0))
	assert.Equal(t, 2, me.Qi)
	assert.Equal(t, 1, tour.Turn)

	// 让对手一击必杀：这一场输掉，大比结束，成绩是之前赢的场数。
	tour.Opponent.Power = me.Hp * 10
	tour.Intent = MoveStrike
	require.NoError(t, tour.Play(MoveSpell, 0))
	assert.Zero(t, me.Hp)
	assert.True(t, tour.Over())
	assert.Zero(t, tour.Score())
	assert.Empty(t, tour.View().Intent, "结束后不再显示对手的下一招")
}

// 赢一场进入下一轮选人，对手变强；五轮全胜就是夺魁。
func TestDuelWinAdvancesRound(t *testing.T) {
	_, tour := newTestTournament(t)
	first := tour.Opponent.Power
	for round := 0; round < TournamentRounds; round++ {
		require.NoError(t, tour.Play("pick", 0))
		tour.Opponent.Hp = 1
		tour.Intent = MoveGuard
		require.NoError(t, tour.Play(MoveStrike, 0))
		assert.Equal(t, round+1, tour.Wins)
	}
	assert.True(t, tour.Over())
	assert.True(t, tour.Champion())
	assert.Greater(t, tour.Opponent.Power, first)
}

// 回合用完按剩余生命比例判，一样多算输。
func TestDuelTimeout(t *testing.T) {
	_, tour := newTestTournament(t)
	require.NoError(t, tour.Play("pick", 0))
	me, o := tour.Fighters[0], tour.Opponent
	tour.Turn = DuelTurns - 1
	o.Power, me.Power = 0, 0
	me.Hp, o.Hp = me.MaxHp/2, o.MaxHp/2
	tour.Intent = MoveGuard
	require.NoError(t, tour.Play(MoveGuard, 0))
	assert.True(t, tour.Over())
	assert.Zero(t, tour.Wins)
}

// 结算放回没用完的回春丹；每天前三次大比给声望与灵石，之后只记战绩。
func TestRecordTournament(t *testing.T) {
	s, tour := newTestTournament(t)
	s.Pills[PillHeal] -= tour.Taken
	tour.Wins, tour.Pills = 3, 1
	s.Res = Cost{}
	s.RecordTournament(tour, "d1", 0)
	assert.Equal(t, 5-PouchPills+1, s.Pills[PillHeal])
	assert.Equal(t, Cost{Stone: 40 * 3, Rep: 8 * 3}, s.Res)
	for range DailyRewardRuns - 1 {
		tour.Pills = 0
		s.RecordTournament(tour, "d1", 0)
	}
	before := s.Res
	s.RecordTournament(tour, "d1", 0)
	assert.Equal(t, before, s.Res, "第四次没有奖励")
	s.RecordTournament(tour, "d2", 0)
	assert.Greater(t, s.Res.Rep, before.Rep, "第二天重新计数")
	assert.Equal(t, DailyRewardRuns+2, s.Stats.Tournaments)
	assert.Equal(t, 3, s.Stats.BestRounds)
}

// 存档读写往返不丢东西；空存档还没有宗门，秘境斗法的局外成长是一份新的。
func TestSaveEncodeRoundTrip(t *testing.T) {
	s := NewSect(13, 100)
	s.Tick(5 * hour)
	save, err := ParseSave("")
	require.NoError(t, err)
	assert.Nil(t, save.Sect)
	assert.Zero(t, save.Rift.Crystals)
	assert.Contains(t, save.Rift.Records, "warrior")

	save.Sect = s
	save.Rift.Crystals = 7
	data, err := save.Encode()
	require.NoError(t, err)
	back, err := ParseSave(data)
	require.NoError(t, err)
	assert.Equal(t, save, back)
}

// 聚灵符按现在的产量给两小时的资源；招贤令不花灵石换一批候选；丹药买了直接进丹房，超过上限不收。
func TestShopItems(t *testing.T) {
	s := NewSect(9, 0)
	rates := s.Rates(0)
	res := s.Res
	require.NoError(t, s.AddItem(ItemSpirit, 1))
	require.NoError(t, s.AddItem(ItemRecruit, 1))
	evs, err := s.Apply(Action{Type: "item", Item: ItemSpirit}, 0)
	require.NoError(t, err)
	assert.Equal(t, res.Stone+int(rates.Stone*spiritHours), s.Res.Stone)
	assert.Equal(t, res.Herb+int(rates.Herb*spiritHours), s.Res.Herb)
	assert.Equal(t, Ev{K: "item", S: ItemSpirit}, evs[len(evs)-1])
	_, err = s.Apply(Action{Type: "item", Item: ItemSpirit}, 0)
	assert.ErrorIs(t, err, ErrNoItem)

	recruits := s.Recruits
	_, err = s.Apply(Action{Type: "item", Item: ItemRecruit}, 0)
	require.NoError(t, err)
	assert.NotSame(t, recruits[0], s.Recruits[0])
	assert.Equal(t, res.Stone+int(rates.Stone*spiritHours), s.Res.Stone, "the recruit order costs no spirit stones")
	assert.Empty(t, s.Items)

	_, err = s.Apply(Action{Type: "item", Item: "pill_" + PillHeal}, 0)
	assert.ErrorIs(t, err, ErrAction, "pills go straight to the alchemy room and are used as pills")
	require.NoError(t, s.AddItem("pill_"+PillHeal, MaxItemStack-s.Pills[PillHeal]))
	assert.ErrorIs(t, s.AddItem("pill_"+PillHeal, 1), ErrItemLimit)
	assert.Equal(t, MaxItemStack, s.Pills[PillHeal])
}

// 检查拒绝路径的完整持久化状态，包括 RNG、弟子、资源零头和收据。
func auditSnapshot(t *testing.T, value any) string {
	t.Helper()
	data, err := common.Marshal(value)
	require.NoError(t, err)
	return string(data)
}

func TestSectResourceBounds(t *testing.T) {
	s := NewSect(1, 0)
	s.Res = Cost{Stone: math.MaxInt - 2, Herb: math.MaxInt, Ore: 1, Rep: math.MaxInt - 1}
	assert.Equal(t, []Ev{{K: "res", S: "stone", N: 2}, {K: "res", S: "ore", N: -1}, {K: "res", S: "rep", N: 1}}, s.gain(Cost{Stone: 10, Herb: 1, Ore: math.MinInt, Rep: 2}))
	assert.Equal(t, Cost{Stone: math.MaxInt, Herb: math.MaxInt, Rep: math.MaxInt}, s.Res)
	s.Res = Cost{Stone: 1}
	assert.Error(t, s.pay(Cost{Stone: -1}))
	assert.Equal(t, 1, s.Res.Stone)
	s.Buildings[BuildingMine] = math.MaxInt
	_, err := s.upgrade(BuildingMine)
	assert.Error(t, err)
	assert.Equal(t, math.MaxInt, s.Buildings[BuildingMine])
}

func TestSectRefusalPreservesOfflineSettlement(t *testing.T) {
	for _, a := range []Action{{Type: "switch_array", Element: Elements}, {Type: "upgrade_array"}, {Type: "unlock_sect_theme", Key: SectThemeStarlight}, {Type: "set_sect_theme", Key: "unknown"}, {Type: "claim", Id: 77}, {Type: "craft", Pill: PillHeal, Count: 2}} {
		t.Run(a.Type, func(t *testing.T) {
			s := NewSect(42, 0)
			s.Buildings[BuildingAlchemy] = 1
			s.Res = Cost{Stone: 5000, Herb: 5000}
			s.Pills[PillHeal] = math.MaxInt - 1
			before := auditSnapshot(t, s)
			d := s.Disciples[0]
			ev, err := s.Apply(a, 24*hour)
			require.Error(t, err)
			assert.Empty(t, ev)
			assert.Same(t, d, s.Disciples[0])
			assert.Equal(t, before, auditSnapshot(t, s))
		})
	}
}

func TestSectLegacyAttributesAndRecruitment(t *testing.T) {
	for _, key := range []string{"talent", "realm", "layer"} {
		sv, err := ParseSave(`{"schema":23,"sect":{"buildings":{"hall":1},"disciples":[{"id":1,"` + key + `":-9}]}}`)
		if err == nil {
			d := sv.Sect.Disciples[0]
			assert.True(t, d.Realm >= 0 && d.Realm <= MaxRealm && d.Layer >= 1 && d.Layer <= MaxLayer && d.Talent >= 1 && d.Talent < len(talentMult))
			require.NotPanics(t, func() { sv.Sect.Tick(hour); sv.Sect.View(hour) })
		}
	}
	for _, talent := range []int{0, math.MaxInt} {
		s := NewSect(1, 0)
		s.Recruits[0].Talent = talent
		before := auditSnapshot(t, s)
		require.NotPanics(t, func() { _, err := s.recruit(0, 0); assert.Error(t, err) })
		assert.Equal(t, before, auditSnapshot(t, s))
	}
}

func TestSectMissionOwnershipBeforeClaimAll(t *testing.T) {
	for _, tc := range []string{"missing", "away", "duplicate", "unknown", "duplicateID", "injured", "stationed"} {
		t.Run(tc, func(t *testing.T) {
			s := NewSect(7, 0)
			s.Buildings[BuildingHall] = 3
			require.NoError(t, s.dispatch("patrol", []int{1}, 0))
			require.NoError(t, s.dispatch("herbs", []int{2}, 0))
			m := s.Missions[1]
			switch tc {
			case "missing":
				m.Team[0] = 999
			case "away":
				s.Disciples[1].Mission = 8
			case "duplicate":
				m.Team = []int{2, 2}
			case "unknown":
				m.Key = "gone"
			case "duplicateID":
				m.Id = s.Missions[0].Id
			case "injured":
				s.Disciples[1].Injured = 3 * hour
			case "stationed":
				s.Disciples[1].Outpost = 1
			}
			before := auditSnapshot(t, s)
			_, err := s.claimAll(2 * hour)
			require.Error(t, err)
			assert.Equal(t, before, auditSnapshot(t, s))
		})
	}
}

func TestSectMissionSaturatedCountersAndLoot(t *testing.T) {
	s := NewSect(7, 0)
	s.Disciples[0].Realm = MaxRealm
	require.NoError(t, s.dispatch("herbs", []int{1}, 0))
	s.Stats.Missions, s.Stats.MissionWins = math.MaxInt, math.MaxInt
	s.Pills[PillHeal] = math.MaxInt
	s.Rng = Rng{S: 1}
	ev, err := s.claim(s.Missions[0].Id, hour)
	require.NoError(t, err)
	assert.Equal(t, math.MaxInt, s.Stats.Missions)
	assert.Equal(t, math.MaxInt, s.Stats.MissionWins)
	assert.Equal(t, math.MaxInt, s.Pills[PillHeal])
	assert.Zero(t, countEvs(ev, "pill"))
}

func TestSectBusyDiscipleActions(t *testing.T) {
	for _, a := range []Action{{Type: "assign", Disciple: 1, Job: JobField}, {Type: "use_pill", Disciple: 1, Pill: PillMarrow}, {Type: "use_pill", Disciple: 1, Pill: PillQi}} {
		for _, injured := range []bool{true, false} {
			s := NewSect(12, 0)
			s.Pills[a.Pill] = 1
			if injured {
				s.Disciples[0].Injured = hour
			} else {
				s.Disciples[0].Mission = 4
			}
			before := auditSnapshot(t, s)
			_, err := s.Apply(a, 0)
			assert.ErrorIs(t, err, ErrUnavailable)
			assert.Equal(t, before, auditSnapshot(t, s))
		}
	}
}

func TestSectActiveBattleAndExpeditionOwnership(t *testing.T) {
	for _, a := range []Action{{Type: "dispatch", Mission: "patrol", Team: []int{2}}, {Type: "dismiss", Disciple: 2}, {Type: "disciple_study", Team: []int{0, 1}, ExpectedDay: "1970-01-01"}} {
		t.Run(a.Type, func(t *testing.T) {
			sv := newHeroSave(t, "mage")
			sv.Hero.Battle = &HeroBattle{Team: []int{2}}
			before := auditSnapshot(t, sv)
			_, err := sv.ApplySectAction(a, 100)
			require.ErrorIs(t, err, ErrUnavailable)
			assert.Equal(t, before, auditSnapshot(t, sv))
		})
	}
	s := NewSect(1, 0)
	s.Expedition = &Expedition{Team: []int{1, 2}}
	d := s.Disciples[0]
	d.Layer, d.Exp = MaxLayer, ExpNeed(0, MaxLayer)
	before := auditSnapshot(t, s)
	_, err := s.AllianceAttack([]int{1}, 0)
	assert.ErrorIs(t, err, ErrUnavailable)
	_, err = NewArenaBattle(1, s, []int{1}, NewSect(2, 0).ArenaDefenders([]int{1}), 0)
	assert.ErrorIs(t, err, ErrUnavailable)
	_, err = s.Apply(Action{Type: "breakthrough", Disciple: 1}, 0)
	assert.ErrorIs(t, err, ErrUnavailable)
	assert.Equal(t, before, auditSnapshot(t, s))
}
func TestMissionInvalidDepartureBonuses(t *testing.T) {
	s := NewSect(2, 0)
	require.NoError(t, s.dispatch("patrol", []int{1}, 0))
	m := s.Missions[0]
	m.ManualMissionPct, m.ManualCultPct = math.MaxInt, math.MaxInt
	before := auditSnapshot(t, s)
	_, err := s.claim(m.Id, hour)
	assert.Error(t, err)
	assert.Equal(t, before, auditSnapshot(t, s))
}

func TestSectStaleSyncAndEarlyActions(t *testing.T) {
	s := NewSect(42, 0)
	s.Last = 86400
	s.Stats.Missions = 1 // 正常同步会触发山门纪事
	before := auditSnapshot(t, s)
	evs, err := s.Apply(Action{Type: "sync"}, hour)
	require.NoError(t, err)
	assert.Empty(t, evs)
	assert.Equal(t, before, auditSnapshot(t, s))
	_, err = s.Apply(Action{Type: "dao_riddle", ExpectedDay: "1970-01-01"}, hour)
	require.ErrorIs(t, err, ErrStaleState)
	assert.Equal(t, before, auditSnapshot(t, s))
}

func TestSectMissionRosterConflict(t *testing.T) {
	for _, action := range []Action{
		{Type: "dispatch", Mission: "herbs", Team: []int{1}},
		{Type: "assign", Disciple: 1, Job: JobField},
		{Type: "dismiss", Disciple: 1},
		{Type: "disciple_study", Team: []int{1, 2}, ExpectedDay: "1970-01-01"},
	} {
		t.Run(action.Type, func(t *testing.T) {
			s := NewSect(1, 0)
			s.Buildings[BuildingHall] = 3
			require.NoError(t, s.dispatch("patrol", []int{1}, 0))
			s.Disciples[0].Mission = 0
			before := auditSnapshot(t, s)
			_, err := s.Apply(action, hour)
			require.ErrorIs(t, err, ErrUnavailable)
			assert.Equal(t, before, auditSnapshot(t, s))
		})
	}
	s := NewSect(1, 0)
	require.NoError(t, s.dispatch("patrol", []int{1}, 0))
	s.Disciples[0].Mission = 0
	before := auditSnapshot(t, s)
	_, err := s.AllianceAttack([]int{1}, 0)
	assert.ErrorIs(t, err, ErrUnavailable)
	_, err = NewArenaBattle(3, s, []int{1}, NewSect(4, 0).ArenaDefenders([]int{1}), 0)
	assert.ErrorIs(t, err, ErrUnavailable)
	assert.Equal(t, before, auditSnapshot(t, s))
	require.NoError(t, s.recall(s.Missions[0].Id))
	require.NoError(t, s.dispatch("patrol", []int{1}, 0))
}

func TestSectMissionCannotClaimOverlappingRoster(t *testing.T) {
	s := NewSect(1, 0)
	s.Buildings[BuildingHall] = 3
	require.NoError(t, s.dispatch("patrol", []int{1}, 0))
	require.NoError(t, s.dispatch("herbs", []int{2}, 0))
	s.Missions[1].Team[0] = 1
	before := auditSnapshot(t, s)
	_, err := s.Apply(Action{Type: "claim", Id: s.Missions[0].Id}, hour)
	require.ErrorIs(t, err, ErrUnavailable)
	assert.Equal(t, before, auditSnapshot(t, s))
}

func TestSectHeroCompanionCannotReceiveTeaching(t *testing.T) {
	sv := newHeroSave(t, "mage")
	sv.Hero.Battle = &HeroBattle{Team: []int{1}}
	before := auditSnapshot(t, sv)
	_, err := sv.ApplySectAction(Action{Type: "mentor_teach", Disciple: 1, Style: "dao"}, hour)
	require.ErrorIs(t, err, ErrUnavailable)
	assert.Equal(t, before, auditSnapshot(t, sv))
}

func TestSectActionRejectsOverflowingChest(t *testing.T) {
	for _, target := range []string{"qi", "marrow", "rare", "streak"} {
		t.Run(target, func(t *testing.T) {
			s := NewSect(1, 0)
			s.Daily = Daily{Streak: DailyStreakBonus - 1, Tasks: []DailyTask{{Key: TaskClaim, Need: 1, Have: 1, Claimed: true}}}
			switch target {
			case "qi":
				s.Pills[PillQi] = math.MaxInt
			case "marrow":
				s.Pills[PillMarrow] = math.MaxInt
			case "rare":
				for _, key := range RareKeys {
					s.Rare[key] = math.MaxInt
				}
			case "streak":
				s.Daily.Streak = math.MaxInt
			}
			before := auditSnapshot(t, s)
			evs, err := s.Apply(Action{Type: "daily_chest"}, hour)
			require.ErrorIs(t, err, ErrItemLimit)
			assert.Empty(t, evs)
			assert.Equal(t, before, auditSnapshot(t, s))
		})
	}
}

func TestSectEventLossAndPillBoundaries(t *testing.T) {
	for _, tc := range []struct {
		key    string
		choice int
	}{
		{"pest", 1}, {"raid", 0}, {"treasure", 0},
	} {
		t.Run(tc.key, func(t *testing.T) {
			s := NewSect(11, 0)
			s.Event = &Event{Key: tc.key}
			s.Res.Stone, s.Res.Herb = math.MaxInt/2, math.MaxInt/2
			if tc.key == "raid" {
				s.Buildings[BuildingHall] = MaxBuildingLevel
			}
			if tc.key == "treasure" {
				s.Disciples[0].Realm = MaxRealm
				s.Pills[PillBreak] = math.MaxInt
			}
			before := auditSnapshot(t, s)
			evs, err := s.Apply(Action{Type: "event", Choice: tc.choice}, 0)
			require.ErrorIs(t, err, ErrItemLimit)
			assert.Empty(t, evs)
			assert.Equal(t, before, auditSnapshot(t, s))
		})
	}
}
