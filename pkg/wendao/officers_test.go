package wendao

import (
	"math"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestOfficerEligibilityAndBonusRanges(t *testing.T) {
	s := NewSect(11, 0)
	d1, d2 := s.Disciples[0], s.Disciples[1]

	// 炼气弟子不可担任执事。
	_, err := s.Apply(Action{Type: "appoint_officer", Post: OfficerTeaching, Disciple: d1.Id}, 0)
	require.ErrorIs(t, err, ErrUnavailable)

	// 无效职位报错。
	d1.Realm = OfficerMinRealm
	_, err = s.Apply(Action{Type: "appoint_officer", Post: "invalid", Disciple: d1.Id}, 0)
	require.ErrorIs(t, err, ErrAction)

	// 受伤/外出历练/驻守下院不可任命。
	d1.Injured = hour
	_, err = s.Apply(Action{Type: "appoint_officer", Post: OfficerTeaching, Disciple: d1.Id}, 0)
	require.ErrorIs(t, err, ErrUnavailable)
	d1.Injured = 0

	d1.Mission = 99
	_, err = s.Apply(Action{Type: "appoint_officer", Post: OfficerTeaching, Disciple: d1.Id}, 0)
	require.ErrorIs(t, err, ErrUnavailable)
	d1.Mission = 0

	d1.Outpost = 1
	_, err = s.Apply(Action{Type: "appoint_officer", Post: OfficerTeaching, Disciple: d1.Id}, 0)
	require.ErrorIs(t, err, ErrUnavailable)
	d1.Outpost = 0

	// 任命成功；同一弟子不可兼任另一执事位。
	evs, err := s.Apply(Action{Type: "appoint_officer", Post: OfficerTeaching, Disciple: d1.Id}, 0)
	require.NoError(t, err)
	require.Equal(t, d1.Id, s.Officers[OfficerTeaching])
	require.True(t, countEvs(evs, "officer_appoint") == 1)

	_, err = s.Apply(Action{Type: "appoint_officer", Post: OfficerAlchemy, Disciple: d1.Id}, 0)
	require.ErrorIs(t, err, ErrUnavailable, "a disciple cannot hold two officer posts")

	// 核对最低(筑基·凡品)与最高(化神·天品)四个职位的数值边界。
	minD := &Disciple{Realm: OfficerMinRealm, Talent: 1}
	maxD := &Disciple{Realm: MaxRealm, Talent: 5}

	assert.Equal(t, 12, officerPostBonus(OfficerTeaching, minD).TeachingPct)
	assert.Equal(t, 30, officerPostBonus(OfficerTeaching, maxD).TeachingPct)

	assert.Equal(t, 6, officerPostBonus(OfficerAlchemy, minD).AlchemyScore)
	assert.Equal(t, 18, officerPostBonus(OfficerAlchemy, maxD).AlchemyScore)
	assert.Equal(t, 10, officerPostBonus(OfficerAlchemy, minD).AlchemyDisc)
	assert.Equal(t, 20, officerPostBonus(OfficerAlchemy, maxD).AlchemyDisc)

	assert.Equal(t, 12, officerPostBonus(OfficerGarden, minD).GardenTimePct)
	assert.Equal(t, 25, officerPostBonus(OfficerGarden, maxD).GardenTimePct)
	assert.Equal(t, 10, officerPostBonus(OfficerGarden, minD).GardenYield)
	assert.Equal(t, 25, officerPostBonus(OfficerGarden, maxD).GardenYield)

	assert.Equal(t, 8, officerPostBonus(OfficerGuardian, minD).MissionPct)
	assert.Equal(t, 16, officerPostBonus(OfficerGuardian, maxD).MissionPct)
	assert.Equal(t, 6, officerPostBonus(OfficerGuardian, minD).CombatPct)
	assert.Equal(t, 15, officerPostBonus(OfficerGuardian, maxD).CombatPct)

	// 卸任成功；空位再次卸任报错。
	d2.Realm = 2
	_, err = s.Apply(Action{Type: "vacate_officer", Post: OfficerTeaching}, 0)
	require.NoError(t, err)
	assert.Empty(t, s.Officers)
	_, err = s.Apply(Action{Type: "vacate_officer", Post: OfficerTeaching}, 0)
	require.ErrorIs(t, err, ErrUnavailable)

	rules := OfficerRulesOf()
	assert.Equal(t, OfficerMinRealm, rules.MinRealm)
	assert.Len(t, rules.Posts, 4)
}

func TestOfficerTeachingNoRetroactiveAndInjurySuspension(t *testing.T) {
	// 1. 任命前先结算旧时段，传功长老加成绝不倒推。
	s := NewSect(12, 0)
	officer, student := s.Disciples[0], s.Disciples[1]
	officer.Realm, officer.Talent = 2, 3
	student.Realm, student.Layer, student.Exp = 1, 1, 0
	baseRate := s.cultivateRate(student, JobCultivate)

	_, err := s.Apply(Action{Type: "appoint_officer", Post: OfficerTeaching, Disciple: officer.Id}, 2*hour)
	require.NoError(t, err)
	assert.InDelta(t, baseRate*2, student.Exp, 1e-6, "prior 2h must settle without officer bonus")

	pct := s.OfficerBonuses(2 * hour).TeachingPct
	require.Greater(t, pct, 0)

	// 2. 任命后的 2 小时享受加成，卸任时先结清，卸任后再过 2 小时恢复基础速度。
	_, err = s.Apply(Action{Type: "vacate_officer", Post: OfficerTeaching}, 4*hour)
	require.NoError(t, err)
	afterBoost := baseRate*2 + baseRate*2*(1+float64(pct)/100)
	assert.InDelta(t, afterBoost, student.Exp, 1e-6, "boosted 2h must settle before vacating")

	s.Tick(6 * hour)
	assert.InDelta(t, afterBoost+baseRate*2, student.Exp, 1e-6, "post-vacate 2h has no bonus")

	// 3. 长老受伤期间暂停加成，伤愈后恢复，整段结算与分段结算严格一致。
	whole := NewSect(15, 0)
	split := NewSect(15, 0)
	for _, sec := range []*Sect{whole, split} {
		sec.Disciples[0].Realm, sec.Disciples[0].Talent, sec.Disciples[0].Injured = 2, 4, 2*hour
		sec.Disciples[1].Realm, sec.Disciples[1].Layer, sec.Disciples[1].Exp = 2, 1, 0
		sec.Officers = map[string]int{OfficerTeaching: sec.Disciples[0].Id}
	}
	whole.Tick(4 * hour)
	split.Tick(2 * hour)
	split.Tick(4 * hour)
	assert.InDelta(t, split.Disciples[1].Exp, whole.Disciples[1].Exp, 1e-6)
	expectedRate := whole.cultivateRate(whole.Disciples[1], JobCultivate)
	boostPct := officerPostBonus(OfficerTeaching, whole.Disciples[0]).TeachingPct
	assert.InDelta(t, expectedRate*2+expectedRate*2*(1+float64(boostPct)/100), whole.Disciples[1].Exp, 1e-6)
}

func TestOfficerLifecycleDismissAndOutpostVacate(t *testing.T) {
	sv := newOutpostSave(t)
	sv.Sect.Outposts = []Outpost{{Region: 1, Level: 1, Created: 0}}
	d1, d2 := sv.Sect.Disciples[0], sv.Sect.Disciples[1]
	d1.Realm, d2.Realm = 2, 2

	_, err := sv.Sect.Apply(Action{Type: "appoint_officer", Post: OfficerGuardian, Disciple: d1.Id}, 0)
	require.NoError(t, err)
	_, err = sv.Sect.Apply(Action{Type: "appoint_officer", Post: OfficerGarden, Disciple: d2.Id}, 0)
	require.NoError(t, err)

	// 派驻下院自动卸任执事位。
	_, err = sv.OutpostApply(OutpostAction{Type: "station", Region: 1, Disciple: d1.Id}, hour)
	require.NoError(t, err)
	assert.Empty(t, sv.Sect.OfficerPostOf(d1.Id))
	assert.Zero(t, sv.Sect.Officers[OfficerGuardian])

	// 逐出下山自动卸任执事位。
	_, err = sv.Sect.Apply(Action{Type: "dismiss", Disciple: d2.Id}, hour)
	require.NoError(t, err)
	assert.Empty(t, sv.Sect.OfficerPostOf(d2.Id))
	assert.Empty(t, sv.Sect.Officers)
}

func TestOfficerBonusesApplyAcrossAlchemyGardenAndCombat(t *testing.T) {
	sv := newBrewSave(t, 3)
	s := sv.Sect
	s.Buildings[BuildingHall] = 5
	s.Buildings[BuildingAlchemy] = 3
	s.Buildings[BuildingField] = 2
	s.Res = Cost{Stone: 5000, Herb: 5000, Ore: 5000, Rep: 500}

	// 准备三名高境界弟子分别担任丹鼎执事、灵田管事、护法统领。
	for len(s.Disciples) < 3 {
		s.addDisciple(&Candidate{Talent: 4, Trait: TraitSteady, Layer: 1}, 0)
	}
	alc, grd, gua := s.Disciples[0], s.Disciples[1], s.Disciples[2]
	alc.Realm, alc.Talent = 3, 4
	grd.Realm, grd.Talent = 2, 3
	gua.Realm, gua.Talent = 3, 5

	// 1. 丹鼎执事：提升洞府丹室品质分 + 宗门丹房灵草/灵石折扣。
	brew := &Brew{Recipe: ElixirTemper, Fire: FireSteady, Start: 0, End: hour}
	baseScore := sv.Hero.QualityScoreWithSect(s, brew, 0)
	_, err := s.Apply(Action{Type: "appoint_officer", Post: OfficerAlchemy, Disciple: alc.Id}, 0)
	require.NoError(t, err)
	alchemyBonus := s.OfficerAlchemyBonus(0)
	assert.GreaterOrEqual(t, alchemyBonus, 6)
	assert.LessOrEqual(t, alchemyBonus, 18)
	assert.Equal(t, baseScore+alchemyBonus, sv.Hero.QualityScoreWithSect(s, brew, 0))

	beforeStone, beforeHerb := s.Res.Stone, s.Res.Herb
	_, err = s.Apply(Action{Type: "craft", Pill: PillBreak, Count: 1}, 0)
	require.NoError(t, err)
	spec, ok := pillSpec(PillBreak)
	require.True(t, ok)
	disc := s.OfficerBonuses(0).AlchemyDisc
	assert.Equal(t, int(math.Round(float64(spec.Cost.Stone)*float64(100-disc)/100)), beforeStone-s.Res.Stone)
	assert.Equal(t, int(math.Round(float64(spec.Cost.Herb)*float64(100-disc)/100)), beforeHerb-s.Res.Herb)

	// 2. 灵田管事：缩短生长时间、提高作物收成。
	cropSpec, ok := CropOf("qingcao")
	require.True(t, ok)
	baseYield := s.cropYieldAt(cropSpec, 0)
	_, err = s.Apply(Action{Type: "appoint_officer", Post: OfficerGarden, Disciple: grd.Id}, 0)
	require.NoError(t, err)
	_, err = s.Apply(Action{Type: "plant", Index: 0, Crop: "qingcao"}, 0)
	require.NoError(t, err)
	assert.Less(t, s.Garden.Plots[0].Ripe, cropSpec.Seconds)
	assert.Greater(t, s.cropYieldAt(cropSpec, 0).Herb, baseYield.Herb)

	// 3. 护法统领：提升大比/论剑战队战力。
	baseFighter := s.fighterAt(alc, 0)
	_, err = s.Apply(Action{Type: "appoint_officer", Post: OfficerGuardian, Disciple: gua.Id}, 0)
	require.NoError(t, err)
	boostedFighter := s.fighterAt(alc, 0)
	combatPct := s.OfficerBonuses(0).CombatPct
	assert.GreaterOrEqual(t, combatPct, 6)
	assert.Equal(t, int(math.Round(float64(baseFighter.Power)*float64(100+combatPct)/100)), boostedFighter.Power)
	assert.Equal(t, boostedFighter.Power*hpPerPower, boostedFighter.MaxHp)
}

func TestWorldRejectedOfficerChangeDoesNotTick(t *testing.T) {
	s := NewSect(21, 100)
	rng := s.Rng
	_, err := s.AppointOfficer(OfficerTeaching, 999, 50000)
	require.ErrorIs(t, err, ErrAction)
	_, err = s.VacateOfficer(OfficerTeaching, 50000)
	require.ErrorIs(t, err, ErrUnavailable)
	assert.Equal(t, int64(100), s.Last)
	assert.Equal(t, rng, s.Rng)
}
