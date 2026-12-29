package wendao

import (
	"math"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestCharmBestowValidationAndEffects(t *testing.T) {
	// 1. 未开宗储物处不能赐予佩印。
	storehouse := NewStorehouse(201, 0)
	_, err := storehouse.Apply(Action{Type: "bestow_charm", Id: 1, Item: CharmKeySword}, 0)
	require.ErrorIs(t, err, ErrUnavailable)

	s := NewSect(202, 0)
	d := s.Disciples[0]
	d.Realm, d.Layer, d.Exp = 1, 1, 0

	// 2. 非法参数与非法弟子编号返回 ErrAction。
	_, err = s.Apply(Action{Type: "bestow_charm", Id: d.Id, Item: "unknown"}, 0)
	require.ErrorIs(t, err, ErrAction)
	_, err = s.Apply(Action{Type: "bestow_charm", Id: 999, Item: CharmKeySword}, 0)
	require.ErrorIs(t, err, ErrAction)

	// 3. 受伤、外出历练、驻守下院时不可赐予。
	s.Res = Cost{Stone: 5000, Herb: 5000, Ore: 5000}
	d.Injured = hour
	_, err = s.Apply(Action{Type: "bestow_charm", Id: d.Id, Item: CharmKeySword}, 0)
	require.ErrorIs(t, err, ErrUnavailable)
	d.Injured = 0

	d.Mission = 7
	_, err = s.Apply(Action{Type: "bestow_charm", Id: d.Id, Item: CharmKeySword}, 0)
	require.ErrorIs(t, err, ErrUnavailable)
	d.Mission = 0

	d.Outpost = 1
	_, err = s.Apply(Action{Type: "bestow_charm", Id: d.Id, Item: CharmKeySword}, 0)
	require.ErrorIs(t, err, ErrUnavailable)
	d.Outpost = 0

	// 4. 资源不足返回 ErrCost 且不扣资源。
	s.Res = Cost{Stone: 100, Herb: 50, Ore: 10}
	_, err = s.Apply(Action{Type: "bestow_charm", Id: d.Id, Item: CharmKeyJade}, 0)
	require.ErrorIs(t, err, ErrCost)
	assert.Equal(t, Cost{Stone: 100, Herb: 50, Ore: 10}, s.Res)
	assert.Equal(t, CharmNone, d.Charm)

	// 5. 赐予灵玉符印前先结算旧时段，不倒推 +20% 修炼速度；之后时段享受 +20%。
	s.Res = Cost{Stone: 5000, Herb: 5000, Ore: 5000}
	baseRate := s.cultivateRate(d, JobCultivate)
	evs, err := s.Apply(Action{Type: "bestow_charm", Id: d.Id, Item: CharmKeyJade}, 2*hour)
	require.NoError(t, err)
	assert.Equal(t, CharmJade, d.Charm)
	assert.InDelta(t, baseRate*2, d.Exp, 1e-6, "prior 2h must settle before jade charm takes effect")
	assert.Equal(t, 1, countEvs(evs, "charm"))

	// 同一佩印不可重复赐予。
	_, err = s.Apply(Action{Type: "bestow_charm", Id: d.Id, Item: CharmKeyJade}, 2*hour)
	require.ErrorIs(t, err, ErrUnavailable)

	// 后续 2 小时按 +20% 修炼速度结算。
	s.Tick(4 * hour)
	expectedRate := baseRate * 1.2
	assert.InDelta(t, expectedRate, s.cultivateRate(d, JobCultivate), 1e-6)
	assert.InDelta(t, baseRate*2+expectedRate*2, d.Exp, 1e-6)
	view := s.View(4 * hour)
	assert.Equal(t, CharmJade, view.Disciples[0].Charm)

	// 6. 改赐青锋剑印 (+15% 战力) 与玄铁甲印 (+25% 战力)，校验 Sect.fighter / combatPower 加成。
	basePower := s.Power(d)
	assert.Equal(t, basePower, s.fighter(d).Power)

	evs, err = s.Apply(Action{Type: "bestow_charm", Id: d.Id, Item: CharmKeySword}, 4*hour)
	require.NoError(t, err)
	assert.Equal(t, CharmSword, d.Charm)
	assert.Equal(t, int(math.Round(float64(basePower)*1.15)), s.fighter(d).Power)
	assert.Equal(t, 1, countEvs(evs, "charm"))

	_, err = s.Apply(Action{Type: "bestow_charm", Id: d.Id, Item: CharmKeyArmor}, 4*hour)
	require.NoError(t, err)
	assert.Equal(t, CharmArmor, d.Charm)
	assert.Equal(t, int(math.Round(float64(basePower)*1.25)), s.fighter(d).Power)
	assert.Equal(t, s.fighter(d).Power, s.View(4 * hour).Disciples[0].CombatPower)
}

func TestExpeditionStartValidationLockingAndDailyLimit(t *testing.T) {
	now := int64(1700000000)
	s := NewSect(301, now)
	s.Buildings[BuildingHall] = 2
	s.Disciples[0].Realm = 1
	s.Disciples[1].Realm = 1

	// 参数非法：无效秘境、队伍不足 2 人或超过 3 人、重复成员。
	_, err := s.Apply(Action{Type: "start_expedition", Key: "bad_site", Team: []int{1, 2}}, now)
	require.ErrorIs(t, err, ErrAction)
	_, err = s.Apply(Action{Type: "start_expedition", Key: ExpeditionSiteEmber, Team: []int{1}}, now)
	require.ErrorIs(t, err, ErrAction)
	_, err = s.Apply(Action{Type: "start_expedition", Key: ExpeditionSiteEmber, Team: []int{1, 1}}, now)
	require.ErrorIs(t, err, ErrAction)

	// 主殿不足 3 级不可开启焚天古墟。
	_, err = s.Apply(Action{Type: "start_expedition", Key: ExpeditionSiteEmber, Team: []int{1, 2}}, now)
	require.ErrorIs(t, err, ErrUnavailable)

	// 升到主殿 3 级，但其中一名弟子境界不足。
	s.Buildings[BuildingHall] = 3
	s.Disciples[1].Realm = 0
	_, err = s.Apply(Action{Type: "start_expedition", Key: ExpeditionSiteEmber, Team: []int{1, 2}}, now)
	require.ErrorIs(t, err, ErrUnavailable)

	// 符合条件成功出发。
	s.Disciples[1].Realm = 1
	evs, err := s.Apply(Action{Type: "start_expedition", Key: ExpeditionSiteEmber, Team: []int{1, 2}}, now)
	require.NoError(t, err)
	require.NotNil(t, s.Expedition)
	assert.Equal(t, ExpeditionSiteEmber, s.Expedition.Site)
	assert.Equal(t, 1, s.Expedition.Stage)
	assert.Equal(t, []int{1, 2}, s.Expedition.Team)
	assert.Equal(t, 1, s.ExpeditionRuns)
	assert.Equal(t, 1, countEvs(evs, "expedition_start"))

	// 远征中的弟子不得同时派遣、任执事、大比、赐印或下山，且不重复开启第二支远征。
	assert.True(t, s.inExpedition(1))
	assert.False(t, s.Disciples[0].home(now))
	_, err = s.Apply(Action{Type: "start_expedition", Key: ExpeditionSiteEmber, Team: []int{1, 2}}, now)
	require.ErrorIs(t, err, ErrUnavailable)
	_, err = s.Apply(Action{Type: "dispatch", Mission: "patrol", Team: []int{1}}, now)
	require.ErrorIs(t, err, ErrUnavailable)
	_, err = s.Apply(Action{Type: "appoint_officer", Post: OfficerTeaching, Disciple: 1}, now)
	require.ErrorIs(t, err, ErrUnavailable)
	_, err = s.Apply(Action{Type: "bestow_charm", Id: 1, Item: CharmKeySword}, now)
	require.ErrorIs(t, err, ErrUnavailable)
	_, err = s.Apply(Action{Type: "dismiss", Disciple: 1}, now)
	require.ErrorIs(t, err, ErrUnavailable)
	_, err = NewTournament(99, s, []int{1}, now)
	require.ErrorIs(t, err, ErrUnavailable)

	// 见好就收立即释放队伍，第 2 次出发成功，第 3 次达到每日上限(2 次)被拒。
	_, err = s.Apply(Action{Type: "expedition_step", Option: ExpeditionOptExtract}, now)
	require.NoError(t, err)
	assert.Nil(t, s.Expedition)
	assert.True(t, s.Disciples[0].home(now))

	_, err = s.Apply(Action{Type: "start_expedition", Key: ExpeditionSiteEmber, Team: []int{1, 2}}, now)
	require.NoError(t, err)
	_, err = s.Apply(Action{Type: "expedition_step", Option: ExpeditionOptExtract}, now)
	require.NoError(t, err)

	_, err = s.Apply(Action{Type: "start_expedition", Key: ExpeditionSiteEmber, Team: []int{1, 2}}, now)
	require.ErrorIs(t, err, ErrUnavailable, "daily expedition limit of 2 must be enforced")

	// 次日自动重置每日次数。
	nextDay := now + 24*hour
	_, err = s.Apply(Action{Type: "start_expedition", Key: ExpeditionSiteEmber, Team: []int{1, 2}}, nextDay)
	require.NoError(t, err)
	assert.Equal(t, 1, s.ExpeditionRuns)
}

func TestExpeditionThreeStageClearExtractAndBoldFail(t *testing.T) {
	now := int64(1700000000)

	// 1. 完整打通三阶段：累计战利品 + 通关宝箱 + 器魂入账主角 + ExpeditionClears++ + 大事记。
	s := NewSect(401, now)
	s.Buildings[BuildingHall] = 5
	for _, d := range s.Disciples {
		d.Realm, d.Layer, d.Talent = 3, 9, 5
	}
	save := &Save{Sect: s, Hero: &Hero{Essence: 10}}

	_, err := s.Apply(Action{Type: "start_expedition", Key: ExpeditionSiteEmber, Team: []int{1, 2}}, now)
	require.NoError(t, err)

	// Stage 1: steady
	evs1, err := s.Apply(Action{Type: "expedition_step", Option: ExpeditionOptSteady}, now)
	require.NoError(t, err)
	require.NotNil(t, s.Expedition)
	assert.Equal(t, 2, s.Expedition.Stage)
	assert.Greater(t, s.Expedition.Loot.Stone, 0)
	assert.Greater(t, s.Expedition.Essence, 0)
	assert.Equal(t, 1, countEvs(evs1, "expedition_step"))

	// Stage 2: steady
	_, err = s.Apply(Action{Type: "expedition_step", Option: ExpeditionOptSteady}, now)
	require.NoError(t, err)
	require.NotNil(t, s.Expedition)
	assert.Equal(t, 3, s.Expedition.Stage)

	// Stage 3: steady -> 自动通关并发放全部战利品 + 通关宝箱
	beforeStone := s.Res.Stone
	evs3, err := s.Apply(Action{Type: "expedition_step", Option: ExpeditionOptSteady}, now)
	require.NoError(t, err)
	assert.Nil(t, s.Expedition)
	assert.Equal(t, 1, s.ExpeditionClears)
	assert.Greater(t, s.Res.Stone, beforeStone)
	assert.True(t, s.Disciples[0].home(now))
	assert.True(t, s.Disciples[1].home(now))

	var expEv *Ev
	for i := range evs3 {
		if evs3[i].K == "expedition" {
			expEv = &evs3[i]
		}
	}
	require.NotNil(t, expEv)
	assert.Equal(t, ExpeditionSiteEmber, expEv.S)
	assert.Equal(t, 1, expEv.N)

	credited := save.CreditExpeditionEssence(evs3)
	assert.Greater(t, credited, 0)
	assert.Equal(t, 10+credited, save.Hero.Essence)

	// 2. 第一重后见好就收：100% 交付已获战利品与器魂，不计入通关次数。
	s2 := NewSect(402, now)
	s2.Buildings[BuildingHall] = 4
	s2.Disciples[0].Realm, s2.Disciples[1].Realm = 2, 2
	save2 := &Save{Sect: s2, Hero: &Hero{Essence: 5}}
	_, err = s2.Apply(Action{Type: "start_expedition", Key: ExpeditionSiteFrost, Team: []int{1, 2}}, now)
	require.NoError(t, err)
	_, err = s2.Apply(Action{Type: "expedition_step", Option: ExpeditionOptSteady}, now)
	require.NoError(t, err)
	accStone := s2.Expedition.Loot.Stone
	accEssence := s2.Expedition.Essence
	s2.Expedition.Rare = RareLingzhi
	beforeStone2 := s2.Res.Stone

	evsExt, err := s2.Apply(Action{Type: "expedition_step", Option: ExpeditionOptExtract}, now)
	require.NoError(t, err)
	assert.Nil(t, s2.Expedition)
	assert.Equal(t, 0, s2.ExpeditionClears)
	assert.Equal(t, beforeStone2+accStone, s2.Res.Stone)
	assert.Equal(t, 1, s2.Rare[RareLingzhi])
	assert.Equal(t, accEssence, save2.CreditExpeditionEssence(evsExt))
	assert.Equal(t, 5+accEssence, save2.Hero.Essence)

	// 3. 强攻夺宝失利：必然伤一名队员 2 小时、仅带回一半累积战利品并强制结束远征。
	foundFail := false
	for seed := uint64(1); seed <= 200 && !foundFail; seed++ {
		sf := NewSect(seed, now)
		sf.Buildings[BuildingHall] = 5
		sf.Disciples[0].Realm, sf.Disciples[1].Realm = 3, 3
		sf.Disciples[0].Talent, sf.Disciples[1].Talent = 1, 1
		require.NoError(t, func() error {
			_, e := sf.Apply(Action{Type: "start_expedition", Key: ExpeditionSiteStar, Team: []int{1, 2}}, now)
			return e
		}())
		sf.Expedition.Loot = Cost{Stone: 400, Herb: 200}
		sf.Expedition.Essence = 20
		sf.Expedition.Rare = RareLotus
		beforeRes := sf.Res.Stone

		evsFail, err := sf.Apply(Action{Type: "expedition_step", Option: ExpeditionOptBold}, now)
		require.NoError(t, err)
		if sf.Expedition == nil {
			foundFail = true
			assert.Equal(t, 0, sf.ExpeditionClears)
			assert.Equal(t, beforeRes+200, sf.Res.Stone, "bold fail delivers half accumulated spoils")
			assert.Equal(t, 0, sf.Rare[RareLotus], "rare herb is lost on hasty retreat")
			assert.Equal(t, 1, countEvs(evsFail, "injured"))
			injuredCount := 0
			for _, d := range sf.Disciples {
				if d.Injured == now+ExpeditionFailInjury {
					injuredCount++
				}
				assert.Equal(t, 0, d.Mission, "team must be released on forced retreat")
			}
			assert.Equal(t, 1, injuredCount)
		}
	}
	assert.True(t, foundFail, "must hit bold fail branch deterministically across seeds")
}

func TestExpeditionRunIDAndExpectedStageRejectStaleTabs(t *testing.T) {
	now := int64(1700000000)
	s := NewSect(901, now)
	s.Buildings[BuildingHall] = 3
	for _, d := range s.Disciples {
		d.Realm = 1
	}

	_, err := s.Apply(Action{Type: "start_expedition", Key: ExpeditionSiteEmber, Team: []int{1, 2}}, now)
	require.NoError(t, err)
	firstRun := s.Expedition.RunId
	require.NotEmpty(t, firstRun)
	stage := 1
	_, err = s.Apply(Action{Type: "expedition_step", Option: ExpeditionOptSteady, RunId: &firstRun, ExpectedStage: &stage}, now)
	require.NoError(t, err)
	require.Equal(t, 2, s.Expedition.Stage)

	before := *s.Expedition
	oldRng := s.Rng.S
	_, err = s.Apply(Action{Type: "expedition_step", Option: ExpeditionOptSteady, RunId: &firstRun, ExpectedStage: &stage}, now)
	require.ErrorIs(t, err, ErrStaleState)
	assert.Equal(t, before.Stage, s.Expedition.Stage)
	assert.Equal(t, before.Loot, s.Expedition.Loot)
	assert.Equal(t, oldRng, s.Rng.S)

	currentStage := s.Expedition.Stage
	_, err = s.Apply(Action{Type: "expedition_step", Option: ExpeditionOptExtract, RunId: &firstRun, ExpectedStage: &currentStage}, now)
	require.NoError(t, err)
	_, err = s.Apply(Action{Type: "start_expedition", Key: ExpeditionSiteEmber, Team: []int{1, 2}}, now)
	require.NoError(t, err)
	secondRun := s.Expedition.RunId
	assert.NotEqual(t, firstRun, secondRun)
	_, err = s.Apply(Action{Type: "expedition_step", Option: ExpeditionOptExtract, RunId: &firstRun, ExpectedStage: &stage}, now)
	require.ErrorIs(t, err, ErrStaleState)
	assert.Equal(t, secondRun, s.Expedition.RunId)
}

func TestExpeditionCannotShareDisciplesWithMissions(t *testing.T) {
	now := int64(1700000000)
	first := NewSect(902, now)
	first.Buildings[BuildingHall] = 3
	for _, d := range first.Disciples {
		d.Realm = 1
	}
	_, err := first.Apply(Action{Type: "dispatch", Mission: "patrol", Team: []int{1}}, now)
	require.NoError(t, err)
	_, err = first.Apply(Action{Type: "start_expedition", Key: ExpeditionSiteEmber, Team: []int{1, 2}}, now)
	require.ErrorIs(t, err, ErrUnavailable)
	assert.Zero(t, first.ExpeditionRuns)

	second := NewSect(903, now)
	second.Buildings[BuildingHall] = 3
	for _, d := range second.Disciples {
		d.Realm = 1
	}
	_, err = second.Apply(Action{Type: "start_expedition", Key: ExpeditionSiteEmber, Team: []int{1, 2}}, now)
	require.NoError(t, err)
	_, err = second.Apply(Action{Type: "dispatch", Mission: "patrol", Team: []int{1}}, now)
	require.ErrorIs(t, err, ErrUnavailable)
}

func TestExpeditionLegacyRunAndPartialGuards(t *testing.T) {
	s := NewSect(91, 0)
	s.Expedition = &Expedition{Site: ExpeditionSiteEmber, Team: []int{1, 2}, Stage: 1, Started: 10}
	runID := s.View(10).Expedition.Active.RunId
	require.NotEmpty(t, runID)
	raw, err := (&Save{Sect: s}).Encode()
	require.NoError(t, err)
	save, err := ParseSave(raw)
	require.NoError(t, err)
	s = save.Sect
	require.Equal(t, runID, s.View(20).Expedition.Active.RunId)
	empty, zero := "", 0
	for _, step := range []Action{
		{Type: "expedition_step", Option: ExpeditionOptExtract, RunId: &empty},
		{Type: "expedition_step", Option: ExpeditionOptExtract, ExpectedStage: &zero},
	} {
		_, err = s.Apply(step, 20)
		require.ErrorIs(t, err, ErrStaleState)
		require.NotNil(t, s.Expedition)
	}
	_, err = s.Apply(Action{Type: "expedition_step", Option: ExpeditionOptSteady, RunId: &runID}, 20)
	require.NoError(t, err)
	active := s.View(20).Expedition.Active
	require.NotNil(t, active)
	assert.Equal(t, runID, active.RunId)
	assert.Equal(t, 2, active.Stage)
	step := Action{Type: "expedition_step", Option: ExpeditionOptExtract, ExpectedStage: &active.Stage}
	_, err = s.Apply(step, 20)
	require.NoError(t, err)
	_, err = s.Apply(step, 20)
	require.ErrorIs(t, err, ErrStaleState)
}

func TestExpeditionGuardianPreviewMatchesDeparture(t *testing.T) {
	s := NewSect(96, 0)
	s.Buildings[BuildingHall] = 3
	for _, d := range s.Disciples {
		d.Realm = 1
	}
	s.Officers = map[string]int{OfficerGuardian: 1}
	s.Disciples[1].Charm = CharmSword
	s.Chronicles = []ChronicleEntry{{Key: StoryAncientSword, Choice: ChoiceSwordTemperBlade}}
	before := s.View(0)
	power := 0
	for _, d := range before.Disciples {
		require.Positive(t, d.PowerWithoutGuardian)
		assert.Greater(t, d.CombatPower, d.PowerWithoutGuardian)
		assert.Greater(t, d.PowerWithoutGuardian, d.Power)
		power += d.PowerWithoutGuardian
	}
	_, err := s.Apply(Action{Type: "start_expedition", Key: ExpeditionSiteEmber, Team: []int{1, 2}}, 0)
	require.NoError(t, err)
	after := s.View(0)
	require.NotNil(t, after.Expedition.Active)
	assert.Equal(t, power, after.Expedition.Active.TeamPower)
	for i, d := range after.Disciples {
		assert.Equal(t, before.Disciples[i].PowerWithoutGuardian, d.CombatPower)
	}
}

func TestWorldExpeditionOddsLootAndClock(t *testing.T) {
	bold, steady := ExpeditionChances(math.MaxInt, 1, 3)
	assert.Equal(t, 90, bold)
	assert.Equal(t, 98, steady)
	sv := &Save{Hero: &Hero{Essence: math.MaxInt - 1}}
	assert.Equal(t, 1, sv.CreditExpeditionEssence([]Ev{{K: "expedition_essence", N: math.MaxInt}, {K: "expedition_essence", N: 2}}))
	assert.Equal(t, math.MaxInt, sv.Hero.Essence)
	s := NewSect(1, 0)
	s.Buildings[BuildingHall] = 3
	s.Disciples[0].Realm, s.Disciples[1].Realm = 1, 1
	s.ExpeditionDay = "1970-01-02"
	_, err := s.startExpedition(ExpeditionSiteEmber, []int{1, 2}, 100)
	assert.Error(t, err)
	s.Expedition = nil
	s.ExpeditionDay = ""
	s.Disciples[0].Mission, s.Disciples[1].Mission = 0, 0
	_, err = s.startExpedition(ExpeditionSiteEmber, []int{1, 2}, 100)
	require.NoError(t, err)
	s.Expedition.Stage = 3
	s.ExpeditionClears = math.MaxInt
	s.Res.Stone = math.MaxInt
	_, err = s.expeditionStep(ExpeditionOptSteady, 101)
	require.NoError(t, err)
	assert.Equal(t, math.MaxInt, s.ExpeditionClears)
	assert.Equal(t, math.MaxInt, s.Res.Stone)
}
func TestWorldExpeditionRejectsCorruptProgress(t *testing.T) {
	for _, exp := range []*Expedition{
		{Stage: 4, Team: []int{1, 2}}, {Stage: 1, Team: []int{1, 1}}, {Stage: 2, Team: []int{1, 2}, Loot: Cost{Stone: -120}},
		{Stage: 2, Team: []int{1, 2}, Essence: math.MaxInt}, {Stage: 1, Team: []int{1, 2}, Started: 101},
	} {
		s := NewSect(1, 0)
		exp.Site = ExpeditionSiteEmber
		s.Expedition = exp
		rng, stock := s.Rng, s.Res
		_, err := s.expeditionStep(ExpeditionOptSteady, 100)
		assert.Error(t, err)
		assert.Equal(t, rng, s.Rng)
		assert.Equal(t, stock, s.Res)
		assert.Same(t, exp, s.Expedition)
	}
}

func TestExpeditionRejectsUnusableTeamBeforeDailyCharge(t *testing.T) {
	s := NewSect(1, 100)
	s.Buildings[BuildingHall] = 3
	s.Disciples[0].Realm, s.Disciples[1].Realm = 1, 1
	s.Disciples[0].Id = 0
	_, err := s.startExpedition(ExpeditionSiteEmber, []int{0, 2}, 100)
	require.Error(t, err)
	assert.Zero(t, s.ExpeditionRuns)
	assert.Zero(t, s.Disciples[1].Mission)
	assert.Nil(t, s.Expedition)
}
