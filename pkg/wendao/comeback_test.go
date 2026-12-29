package wendao

import (
	"math"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/pkg/dungeon"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestTravelAndHeartbeatPreserveReturnInEitherOrder(t *testing.T) {
	const left, now, level = 100, 7300, 3
	for _, first := range []string{"heartbeat", "travel"} {
		t.Run(first, func(t *testing.T) {
			save := newHeroSave(t, dungeon.ClassWarrior)
			save.Seen, save.Hero.Last, save.Sect.Last = left, left, left
			before := save.Sect.Res
			if first == "heartbeat" {
				save.Sect.AllianceLevel = level
				save.Resume(now)
			}
			save.SettleBeforeActivity(now, level)
			require.NoError(t, save.StartTravel(0, now))
			require.NotNil(t, save.Hero.Travel)
			back := save.Back
			require.NotNil(t, back)
			require.NotNil(t, back.Sect)
			assert.EqualValues(t, 7200, back.Sect.Seconds)
			assert.Positive(t, back.Sect.Res.Stone)
			assert.Equal(t, level, save.Sect.AllianceLevel)
			require.NotNil(t, back.Cultivation)
			assert.Equal(t, "cave", back.Cultivation.Kind)
			assert.EqualValues(t, 7200, back.Cultivation.Seconds)
			assert.Positive(t, back.Cultivation.Exp)
			assert.Nil(t, back.Travel)

			exp := save.Hero.Exp
			save.Resume(now)
			assert.Equal(t, back, save.Back)
			assert.Equal(t, before.Stone+back.Sect.Res.Stone, save.Sect.Res.Stone)
			assert.Equal(t, exp, save.Hero.Exp)
		})
	}
}

func TestActivityReturnThresholdUsesLatestLegacySettlement(t *testing.T) {
	save := newHeroSave(t, dungeon.ClassWarrior)
	save.Hero.Last, save.Sect.Last = 100, 200
	save.SettleBeforeActivity(200+ReturnAfter-1, 3)
	assert.Nil(t, save.Back)
	assert.Zero(t, save.Seen)
	assert.EqualValues(t, 200+ReturnAfter-1, save.Sect.Last)
	assert.EqualValues(t, 100, save.Hero.Last)

	save = newHeroSave(t, dungeon.ClassWarrior)
	save.Hero.Last, save.Sect.Last = 200, 100
	require.NoError(t, save.StartMeditation(0, 200))
	save.SettleBeforeActivity(200+ReturnAfter, 3)
	require.NoError(t, save.LeaveMeditation(save.Hero.Meditation.Token, 200+ReturnAfter))
	require.Nil(t, save.Hero.Meditation)
	require.NotNil(t, save.Back)
	assert.EqualValues(t, 200, save.Back.Since)
	require.NotNil(t, save.Back.Cultivation)
	assert.Equal(t, "vein", save.Back.Cultivation.Kind)
	assert.EqualValues(t, ReturnAfter, save.Back.Cultivation.Seconds)
}

// 回流把本次实际入账分项记下：跨层修为不能只拿经验条的前后差；每项最多补算十二小时。
func TestResumeRecordsActualCultivationAndSectIncome(t *testing.T) {
	left := time.Date(2024, 1, 3, 0, 0, 0, 0, time.Local).Unix() // 两天都没有星辉加成
	save := newHeroSave(t, dungeon.ClassWarrior)
	h, s := save.Hero, save.Sect
	save.Seen, h.Last, s.Last = left, left, left
	h.Exp = ExpNeed(h.Realm, h.Layer) - 5
	rate, beforeRes := h.IdleRate(s), s.Res
	now := left + 30*hour
	save.Resume(now)
	report := save.Back
	require.NotNil(t, report)
	assert.NotEmpty(t, report.Id)
	assert.Equal(t, left, report.Since)
	assert.Equal(t, now, report.At)
	assert.EqualValues(t, OfflineCap, report.CapSeconds)
	require.NotNil(t, report.Cultivation)
	assert.Equal(t, "cave", report.Cultivation.Kind)
	assert.InDelta(t, rate*12, report.Cultivation.Exp, 1e-9)
	assert.Greater(t, h.Layer, 1, "the returned experience includes levels gained during settlement")
	assert.EqualValues(t, OfflineCap, report.Cultivation.Seconds)
	assert.True(t, report.Cultivation.Capped)
	require.NotNil(t, report.Sect)
	assert.Equal(t, Cost{Stone: s.Res.Stone - beforeRes.Stone, Herb: s.Res.Herb - beforeRes.Herb, Ore: s.Res.Ore - beforeRes.Ore}, report.Sect.Res)
	assert.Positive(t, report.Sect.Res.Stone)
	assert.EqualValues(t, OfflineCap, report.Sect.Seconds)
	assert.True(t, report.Sect.Capped)
	assert.Nil(t, report.Travel)
	assert.Equal(t, now, save.Seen)
	assert.Equal(t, now, h.Last)
	assert.Equal(t, now, s.Last)
}

func TestResumeCapsOfflineTimeBeforeStarSurgeSplit(t *testing.T) {
	now := time.Date(2024, 1, 7, 3, 0, 0, 0, time.Local).Unix()
	save := looseSave(t)
	save.Seen = now - 24*hour
	save.Hero.Last, save.Sect.Last = save.Seen, save.Seen
	save.RollSaveDaily("2024-01-07", "2024-01-06")
	save.Resume(now)
	require.NotNil(t, save.Back)
	require.NotNil(t, save.Back.Cultivation)
	report := save.Back.Cultivation
	assert.True(t, report.Capped)
	assert.EqualValues(t, 43_200, report.Seconds)
	assert.InDelta(t, 9*50+3*57.5, report.Exp, 1e-9)
	assert.Equal(t, now, save.Hero.Last)
	exp := save.Hero.Exp
	save.Resume(now)
	assert.Equal(t, exp, save.Hero.Exp)
}

// 灵脉的加速只进自然修为；游历的收获仍待领取，回来本身不把它发进储物处。
func TestResumeSeparatesVeinIncomeAndPendingTravel(t *testing.T) {
	for _, mode := range []string{"cave", "vein", "travel"} {
		t.Run(mode, func(t *testing.T) {
			const left = int64(100)
			save := newHeroSave(t, dungeon.ClassMage)
			save.Sect = NewStorehouse(1, left)
			save.Seen, save.Hero.Last = left, left
			switch mode {
			case "vein":
				require.NoError(t, save.StartMeditation(0, left))
			case "travel":
				require.NoError(t, save.StartTravel(0, left))
			}
			beforeRes, beforeExp, rate := save.Sect.Res, save.Hero.Exp, save.Hero.IdleRate(save.Sect)
			now := left + 2*hour
			pending := save.Hero.travelProgress(save.Sect.Res, now)
			save.Resume(now)
			report := save.Back
			require.NotNil(t, report)
			assert.Nil(t, report.Sect, "a loose cultivator's storehouse has no sect income")
			assert.Equal(t, beforeRes, save.Sect.Res)
			if mode == "travel" {
				assert.Nil(t, report.Cultivation)
				require.NotNil(t, report.Travel)
				assert.Equal(t, pending, report.Travel)
				assert.Positive(t, report.Travel.Res.Stone)
				assert.Equal(t, beforeExp, save.Hero.Exp)
				assert.NotNil(t, save.Hero.Travel, "returning does not finish or claim the trip")
			} else {
				assert.Nil(t, report.Travel)
				require.NotNil(t, report.Cultivation)
				assert.Equal(t, mode, report.Cultivation.Kind)
				assert.InDelta(t, rate*2, report.Cultivation.Exp, 1e-9)
				assert.Equal(t, int64(2*hour), report.Cultivation.Seconds)
				assert.False(t, report.Cultivation.Capped)
			}
		})
	}
}

// 心跳小于门槛时不弹说明；回归记录的标识与时间保持固定，已读跨存档读写保留，旧关闭请求不收起新的一回。
func TestResumeKeepsOneStableReturnUntilTheNextAbsence(t *testing.T) {
	const left = int64(100)
	save := newHeroSave(t, dungeon.ClassRanger)
	save.Seen, save.Hero.Last, save.Sect.Last = left, left, left
	first := left + ReturnAfter - 1
	save.Resume(first)
	assert.Nil(t, save.Back)
	now := first + ReturnAfter
	save.Resume(now)
	require.NotNil(t, save.Back)
	id := save.Back.Id
	assert.Equal(t, first, save.Back.Since)
	save.Resume(now + 60)
	assert.Equal(t, id, save.Back.Id)
	assert.Equal(t, now, save.Back.At, "ordinary polling cannot renew the display window")
	assert.NotNil(t, save.Agenda(now+60, "d1").Back)
	save.AcknowledgeReturn("older-return")
	assert.False(t, save.Back.Seen)
	save.AcknowledgeReturn(id)
	assert.True(t, save.Back.Seen)
	assert.Nil(t, save.Agenda(now+60, "d1").Back)

	encoded, err := save.Encode()
	require.NoError(t, err)
	loaded, err := ParseSave(encoded)
	require.NoError(t, err)
	assert.Equal(t, save.Seen, loaded.Seen)
	assert.Equal(t, save.Back, loaded.Back)
	loaded.Resume(now + 120)
	assert.Equal(t, id, loaded.Back.Id)
	assert.Nil(t, loaded.Agenda(now+120, "d1").Back)

	later := now + 120 + ReturnAfter
	loaded.Resume(later)
	require.NotNil(t, loaded.Back)
	assert.NotEqual(t, id, loaded.Back.Id)
	loaded.AcknowledgeReturn(id)
	assert.False(t, loaded.Back.Seen)
	assert.NotNil(t, loaded.Agenda(later+comebackShown, "d1").Back)
	assert.Nil(t, loaded.Agenda(later+comebackShown+1, "d1").Back)

	beforeSeen, beforeHero, beforeSect := loaded.Seen, loaded.Hero.Last, loaded.Sect.Last
	loaded.Resume(later - 1)
	assert.Equal(t, beforeSeen, loaded.Seen)
	assert.Equal(t, beforeHero, loaded.Hero.Last)
	assert.Equal(t, beforeSect, loaded.Sect.Last)
}

// 旧存档缺少可见心跳时间时从最后一次结算起算；瓶颈只报告实际还能获得的修为。
func TestResumeOldSaveFallbackAndBottleneck(t *testing.T) {
	save := newHeroSave(t, dungeon.ClassWarrior)
	save.Hero.Last, save.Sect.Last = 100, 200
	save.Hero.Layer = MaxLayer
	save.Hero.Exp = ExpNeed(save.Hero.Realm, MaxLayer) - 3
	save.Resume(200 + 2*hour)
	require.NotNil(t, save.Back)
	assert.Equal(t, int64(200), save.Back.Since)
	require.NotNil(t, save.Back.Cultivation)
	assert.InDelta(t, 3, save.Back.Cultivation.Exp, 1e-9)
	assert.True(t, save.Hero.Bottleneck())

	empty, err := ParseSave("")
	require.NoError(t, err)
	empty.Resume(100000)
	assert.Nil(t, empty.Back, "a player without idle progress has no income to summarize")
	assert.Equal(t, int64(100000), empty.Seen)
}

func TestWorldResumeDoesNotPartiallySettleBackdatedSave(t *testing.T) {
	sv := looseSave(t)
	sv.Seen, sv.Hero.Last = 1000, 4000
	sv.Resume(3000)
	assert.Equal(t, int64(1000), sv.Sect.Last)
	assert.Equal(t, int64(1000), sv.Seen)
	assert.Nil(t, sv.Back)
}

func TestWorldSettlementInvalidInputsStayAtomic(t *testing.T) {
	for _, field := range []string{"carry", "production", "exp", "recruit"} {
		t.Run(field, func(t *testing.T) {
			s := tomeSect(100, 3)
			now := int64(3700)
			switch field {
			case "carry":
				s.Carry.Stone = math.Inf(1)
			case "production":
				s.Buildings[BuildingArray] = math.MaxInt
			case "exp":
				s.Disciples[0].Exp = math.NaN()
			case "recruit":
				now = math.MaxInt64
			}
			before, rng := s.Res, s.Rng
			_, err := s.Apply(Action{Type: "tome_milestone_claim", Tier: 1, RequestId: "book"}, now)
			require.Error(t, err)
			assert.Nil(t, s.TomeStudy)
			assert.Equal(t, before, s.Res)
			assert.Equal(t, rng, s.Rng)
			assert.Equal(t, int64(100), s.Last)
		})
	}
}

func TestWorldDamagedRosterStopsDailySettlement(t *testing.T) {
	for _, a := range []Action{
		{Type: "mentor_teach", Disciple: 1, Style: "dao"},
		{Type: "dao_riddle", Choice: 1, ExpectedDay: "1970-01-01"},
		{Type: "tome_study", RequestId: "book", ExpectedDay: "1970-01-01"},
	} {
		t.Run(a.Type, func(t *testing.T) {
			s := tomeSect(100, 3)
			s.Disciples[1].Talent = math.MaxInt
			before, rng := s.Res, s.Rng
			require.NotPanics(t, func() {
				_, err := s.Apply(a, 3700)
				assert.Error(t, err)
			})
			assert.Equal(t, before, s.Res)
			assert.Equal(t, rng, s.Rng)
			assert.Equal(t, int64(100), s.Last)
		})
	}
}

func TestResumeSkipsDamagedCultivationBeforeSettlingSect(t *testing.T) {
	sv := looseSave(t)
	sv.Hero.Exp = math.NaN()
	sv.Resume(5000)
	assert.Nil(t, sv.Back)
	assert.Equal(t, int64(1000), sv.Sect.Last)
	assert.Equal(t, int64(1000), sv.Hero.Last)
	assert.Zero(t, sv.Seen)
}
