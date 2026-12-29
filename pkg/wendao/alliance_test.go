package wendao

import (
	"math"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// 仙盟规则：人数上限与升级盟资随等级增加，满级不能再升；玄铁一份折三点盟资，声望不能捐；周 Boss 血量随等级与人数增长。
func TestAllianceRules(t *testing.T) {
	assert.Equal(t, 10, AllianceCap(1))
	assert.Equal(t, 30, AllianceCap(AllianceMaxLevel))
	assert.Equal(t, int64(3000), AllianceUpgradeFunds(1))
	assert.Zero(t, AllianceUpgradeFunds(AllianceMaxLevel))
	assert.Equal(t, int64(100+3*10), DonationFunds(Cost{Stone: 100, Ore: 10}))
	assert.Equal(t, int64(-1), DonationFunds(Cost{Rep: 1}))
	assert.Equal(t, int64(-1), DonationFunds(Cost{Stone: -5}))
	assert.Equal(t, int64(1200), AllianceBossHp(1, 1))
	assert.Equal(t, int64(1920*3), AllianceBossHp(2, 3))

	s := NewSect(21, 0)
	assert.ErrorIs(t, s.FoundAlliance(), ErrUnavailable, "main hall level 2 is required")
	s.Buildings[BuildingHall] = AllianceMinHall
	assert.ErrorIs(t, s.FoundAlliance(), ErrCost)
	s.Res = Cost{Stone: 1000, Rep: 50}
	require.NoError(t, s.FoundAlliance())
	assert.Equal(t, Cost{}, s.Res)

	s.Res = Cost{Stone: 10}
	_, err := s.Donate(Cost{Stone: 11})
	assert.ErrorIs(t, err, ErrCost)
	_, err = s.Donate(Cost{})
	assert.ErrorIs(t, err, ErrAction)

	damage, err := s.AllianceAttack([]int{s.Disciples[0].Id}, 0)
	require.NoError(t, err)
	hp := s.Power(s.Disciples[0]) * hpPerPower
	assert.InDelta(t, hp, damage, float64(hp)/10+1)
	s.Disciples[0].Injured = hour
	_, err = s.AllianceAttack([]int{s.Disciples[0].Id}, 0)
	assert.ErrorIs(t, err, ErrUnavailable, "injured disciples cannot fight the boss")
}

func TestAllianceVaultRejectsFullInventoryBeforeCharging(t *testing.T) {
	sv := newHeroSave(t, "warrior")
	sv.Sect.Pills[PillQi] = MaxItemStack - 1
	_, _, err := sv.RedeemAllianceVault("vault_qi", 1, 50, "2027-W01")
	assert.ErrorIs(t, err, ErrItemLimit)
	assert.Equal(t, MaxItemStack-1, sv.Sect.Pills[PillQi])

	sv.Sect.Pills[PillQi] = MaxItemStack
	_, _, err = sv.RedeemAllianceVault("vault_qi", 1, 50, "2027-W01")
	assert.ErrorIs(t, err, ErrItemLimit)

	sv.Hero.Essence = math.MaxInt
	_, _, err = sv.RedeemAllianceVault("vault_essence", 1, 60, "2027-W01")
	assert.ErrorIs(t, err, ErrItemLimit)
}

// 周首领三套机制轮换、阵容/血量/同盟人数增伤、全盟三档与个人三档目标，以及跨盟周资格同步。
func TestAllianceBossMechanicsAndGoals(t *testing.T) {
	seen := map[string]bool{}
	for _, w := range []string{"2026-W44", "2026-W45", "2026-W46"} {
		seen[AllianceBossKindForWeek(w)] = true
	}
	assert.Len(t, seen, 3, "three consecutive weeks rotate through all three boss mechanics")
	assert.Equal(t, AllianceBossIronShell, AllianceBossKindForWeek("bad-week"))

	assert.Equal(t, 0, AllianceBossBonusPct(AllianceBossIronShell, 2, 2, 1000, 1000, 0))
	assert.Equal(t, 20, AllianceBossBonusPct(AllianceBossIronShell, 3, 1, 1000, 1000, 0))
	assert.Equal(t, 0, AllianceBossBonusPct(AllianceBossBloodFury, 3, 2, 500, 1000, 0))
	assert.Equal(t, 25, AllianceBossBonusPct(AllianceBossBloodFury, 1, 1, 499, 1000, 0))
	assert.Equal(t, 10, AllianceBossBonusPct(AllianceBossSpiritTide, 2, 2, 1000, 1000, 0))
	assert.Equal(t, 40, AllianceBossBonusPct(AllianceBossSpiritTide, 3, 2, 1000, 1000, 5), "peer bonus caps at 3 peers plus element diversity")

	assert.Equal(t, 0, AllianceStageReachedMask(710, 1000))
	assert.Equal(t, 1<<0, AllianceStageReachedMask(700, 1000))
	assert.Equal(t, (1<<0)|(1<<1), AllianceStageReachedMask(400, 1000))
	assert.Equal(t, (1<<0)|(1<<1)|(1<<2), AllianceStageReachedMask(0, 1000))
	assert.Equal(t, 0, AlliancePersonalReachedMask(0))
	assert.Equal(t, 1<<0, AlliancePersonalReachedMask(1))
	assert.Equal(t, (1<<0)|(1<<1), AlliancePersonalReachedMask(3))
	assert.Equal(t, (1<<0)|(1<<1)|(1<<2), AlliancePersonalReachedMask(5))

	cost1, pills1 := AllianceStageReward(2, 1<<0)
	assert.Equal(t, Cost{Stone: 240, Rep: 24}, cost1)
	assert.Zero(t, pills1)
	cost3, pills3 := AllianceStageReward(2, 1<<2)
	assert.Equal(t, AllianceKillReward(2), cost3)
	assert.Equal(t, AllianceKillPills, pills3)
	pCost3, pPills3 := AlliancePersonalReward(2, 1<<2)
	assert.Equal(t, Cost{Stone: 700, Rep: 70}, pCost3)
	assert.Equal(t, 1, pPills3)

	s := NewSect(42, 0)
	// 凑齐三名不同五行的弟子检验破甲与灵潮加成。
	c := s.newCandidate()
	c.Element = (s.Disciples[0].Element + 1) % Elements
	s.addDisciple(c, 0)
	team := []int{s.Disciples[0].Id, s.Disciples[1].Id, s.Disciples[2].Id}
	s.Disciples[0].Element, s.Disciples[1].Element, s.Disciples[2].Element = 0, 1, 2
	calc, err := s.AllianceAttackWithBoss(team, 0, AllianceBossContext{Kind: AllianceBossIronShell, Hp: 1000, MaxHp: 1000})
	require.NoError(t, err)
	assert.Equal(t, 20, calc.BonusPct)
	assert.Equal(t, calc.BaseDamage*120/100, calc.Damage)

	calc, err = s.AllianceAttackWithBoss(team[:2], 0, AllianceBossContext{Kind: AllianceBossSpiritTide, Hp: 1000, MaxHp: 1000, PriorAttackers: 2})
	require.NoError(t, err)
	assert.Equal(t, 30, calc.BonusPct)
	assert.Equal(t, calc.BaseDamage*130/100, calc.Damage)

	// 跨盟延续：同周合并位图，跨周清零周次数与位图但保留当日讨伐日期。
	s.SyncAllianceBoss("2026-W44", "2026-10-31", 2, 1<<0, 1<<0)
	s.SyncAllianceBoss("2026-W44", "2026-10-31", 1, 1<<1, 1<<1)
	day, attacks, stageMask, personalMask := s.AllianceBossState("2026-W44")
	assert.Equal(t, "2026-10-31", day)
	assert.Equal(t, 2, attacks)
	assert.Equal(t, (1<<0)|(1<<1), stageMask)
	assert.Equal(t, (1<<0)|(1<<1), personalMask)
	day, attacks, stageMask, personalMask = s.AllianceBossState("2026-W45")
	assert.Equal(t, "2026-10-31", day)
	assert.Zero(t, attacks)
	assert.Zero(t, stageMask)
	assert.Zero(t, personalMask)
}

func TestAllianceSyncWeekMonotonic(t *testing.T) {
	s := NewSect(42, 0)
	s.AllianceBoss = &AllianceBossRecord{
		VaultWeek: "2026-W53", VaultBought: map[string]int{"vault_qi": 2},
		AssistDay: "2027-01-05", AssistCount: 1, Assisted: []int{101},
	}
	s.SyncAllianceBoss("2027-W01", "2027-01-05", 2, 1, 1)
	s.SyncAllianceBoss("2026-W53", "2027-01-03", 5, 7, 7)
	rec := s.AllianceBoss
	assert.Equal(t, "2027-W01", rec.Week)
	assert.Equal(t, "2027-01-05", rec.AttackDay)
	assert.Equal(t, 2, rec.Attacks)
	assert.Equal(t, 1, rec.StageMask)
	assert.Equal(t, 1, rec.PersonalMask)

	s.SyncAllianceBoss("2027-W01", "2027-01-04", 1, 2, 2)
	assert.Equal(t, 2, rec.Attacks)
	assert.Equal(t, 3, rec.StageMask)
	assert.Equal(t, 3, rec.PersonalMask)
	s.SyncAllianceBoss("2027-W02", "", 0, 0, 0)
	assert.Equal(t, &AllianceBossRecord{
		Week: "2027-W02", AttackDay: "2027-01-05",
		VaultWeek: "2026-W53", VaultBought: map[string]int{"vault_qi": 2},
		AssistDay: "2027-01-05", AssistCount: 1, Assisted: []int{101},
	}, s.AllianceBoss)
}

func TestAllianceAssistDayMonotonic(t *testing.T) {
	s := NewSect(55, 0)
	_, err := s.AssistAllianceMember(101, "2027-01-01")
	require.NoError(t, err)
	before := s.Res
	_, err = s.AssistAllianceMember(102, "2026-12-31")
	require.ErrorIs(t, err, ErrUnavailable)
	assert.Equal(t, before, s.Res)
	used, ids := s.AllianceAssistState("2027-01-01")
	assert.Equal(t, 1, used)
	assert.Equal(t, []int{101}, ids)
	_, err = s.AssistAllianceMember(101, "2027-01-01")
	assert.ErrorIs(t, err, ErrUnavailable)
	_, err = s.AssistAllianceMember(102, "2027-01-02")
	require.NoError(t, err)
	used, ids = s.AllianceAssistState("2027-01-02")
	assert.Equal(t, 1, used)
	assert.Equal(t, []int{102}, ids)
}

func TestAllianceBossRotationAcrossISOYears(t *testing.T) {
	for _, tc := range []struct{ week, kind string }{
		{"2025-W51", AllianceBossBloodFury},
		{"2025-W52", AllianceBossSpiritTide},
		{"2026-W01", AllianceBossIronShell},
		{"2026-W52", AllianceBossIronShell},
		{"2026-W53", AllianceBossBloodFury},
		{"2027-W01", AllianceBossSpiritTide},
	} {
		assert.Equal(t, tc.kind, AllianceBossKindForWeek(tc.week), tc.week)
	}
}

func TestAllianceWeeklyReportKeepsArrayAndKillingBlow(t *testing.T) {
	var log AllianceBossLog
	empty := log.WeeklyReport()
	assert.Equal(t, []AllianceBossEntry{}, empty.Entries)
	assert.Nil(t, empty.FirstStriker)
	assert.Nil(t, empty.Killer)

	log.RecordAttack(1, "青云", 80, 101, false)
	for stroke := 2; stroke <= 12; stroke++ {
		log.RecordAttack(stroke, "同门", 10, int64(100+stroke), false)
	}
	log.RecordAttack(13, "离盟道友", 25, 113, false)
	for stroke := 14; stroke <= 25; stroke++ {
		log.RecordAttack(stroke-13, "同门", 12, int64(100+stroke), false)
	}
	log.RecordAttack(1, "青云", 3, 126, true)

	report := log.WeeklyReport()
	assert.Equal(t, 26, report.Strokes)
	assert.Equal(t, 13, report.Contributors)
	require.Len(t, report.Entries, 24)
	for i, entry := range report.Entries {
		want := i + 1
		if i >= 12 {
			want += 2
		}
		assert.Equal(t, want, entry.Stroke)
		assert.Equal(t, i == 0, entry.FirstStrike)
		assert.Equal(t, i == 23, entry.KillingBlow)
	}
	assert.Equal(t, &AllianceBossEntry{Stroke: 1, UserId: 1, Name: "青云", Damage: 80, At: 101, FirstStrike: true}, report.FirstStriker)
	assert.Equal(t, &AllianceBossEntry{Stroke: 26, UserId: 1, Name: "青云", Damage: 3, At: 126, KillingBlow: true}, report.Killer)
	array := report.Array(3)
	assert.Equal(t, 12, array.Strokes)
	assert.Equal(t, 26, array.RawStrokes)
	assert.Equal(t, 13, array.Contributors)
	assert.Equal(t, 2, array.SealsLit)
}

func TestAllianceGrandArraySummary(t *testing.T) {
	empty := ComputeAllianceArray(nil, 0)
	assert.Equal(t, AllianceArrayTotal, empty.Total)
	assert.Zero(t, empty.Strokes)
	assert.Zero(t, empty.Contributors)
	assert.False(t, empty.Completed)
	assert.Equal(t, []int{1, 3, 5}, empty.SoloSeals)
	assert.Zero(t, empty.SealsLit)

	mid := ComputeAllianceArray([]int{3, 0, 2, -1, 4}, 3)
	assert.Equal(t, 9, mid.Strokes)
	assert.Equal(t, 9, mid.RawStrokes)
	assert.Equal(t, 9, mid.Nodes)
	assert.Equal(t, 3, mid.MyStrokes)
	assert.Equal(t, 3, mid.Contributors)
	assert.Equal(t, 2, mid.SealsLit, "3 personal attacks lights seals 1 and 3")
	assert.False(t, mid.Completed)

	full := ComputeAllianceArray([]int{5, 5, 6}, 5)
	assert.Equal(t, AllianceArrayTotal, full.Strokes, "strokes cap cleanly at AllianceArrayTotal")
	assert.Equal(t, 16, full.RawStrokes)
	assert.Equal(t, 3, full.SealsLit)
	assert.True(t, full.Completed)
}

// 同门灵气互助：每日最多 3 次、同一位同门每天最多 1 次，发宗门灵石 80 + 声望 10，跨日自动重置。
func TestAllianceDailySpiritAssist(t *testing.T) {
	s := NewSect(55, 0)
	used, assisted := s.AllianceAssistState("2026-10-31")
	assert.Zero(t, used)
	assert.Empty(t, assisted)

	_, err := s.AssistAllianceMember(0, "2026-10-31")
	assert.ErrorIs(t, err, ErrAction)

	beforeStone, beforeRep := s.Res.Stone, s.Res.Rep
	for i, targetId := range []int{101, 102, 103} {
		evs, err := s.AssistAllianceMember(targetId, "2026-10-31")
		require.NoError(t, err)
		assert.NotEmpty(t, evs)
		u, list := s.AllianceAssistState("2026-10-31")
		assert.Equal(t, i+1, u)
		assert.Contains(t, list, targetId)
	}
	assert.Equal(t, beforeStone+3*AllianceAssistReward.Stone, s.Res.Stone)
	assert.Equal(t, beforeRep+3*AllianceAssistReward.Rep, s.Res.Rep)

	_, err = s.AssistAllianceMember(101, "2026-10-31")
	assert.ErrorIs(t, err, ErrUnavailable, "cannot assist same member twice in one day")
	_, err = s.AssistAllianceMember(104, "2026-10-31")
	assert.ErrorIs(t, err, ErrUnavailable, "daily assist limit is 3")

	usedNext, assistedNext := s.AllianceAssistState("2026-11-01")
	assert.Zero(t, usedNext)
	assert.Empty(t, assistedNext)
	_, err = s.AssistAllianceMember(101, "2026-11-01")
	require.NoError(t, err)
}

// 仙盟藏宝库：5 件按仙盟等级解锁的每周限兑好物，只花成员个人贡献、绝不发游戏币，跨周重置，换盟不绕过周上限。
func TestAllianceVaultRedemption(t *testing.T) {
	require.Len(t, AllianceVaultGoods, 5)
	assert.Equal(t, []string{"vault_essence", "vault_qi", "vault_break", "vault_fruit", "vault_lotus"}, []string{
		AllianceVaultGoods[0].Id,
		AllianceVaultGoods[1].Id,
		AllianceVaultGoods[2].Id,
		AllianceVaultGoods[3].Id,
		AllianceVaultGoods[4].Id,
	})

	sv := newHeroSave(t, "warrior")
	s, h := sv.Sect, sv.Hero
	week := "2026-W52"

	// 未知商品与空周次返回 ErrAction。
	_, _, err := sv.RedeemAllianceVault("unknown_good", 3, 999, week)
	assert.ErrorIs(t, err, ErrAction)
	_, _, err = sv.RedeemAllianceVault("vault_qi", 3, 999, "")
	assert.ErrorIs(t, err, ErrAction)

	// 仙盟等级不足时拒绝高级好物。
	_, _, err = sv.RedeemAllianceVault("vault_break", 1, 999, week)
	assert.ErrorIs(t, err, ErrUnavailable)
	_, _, err = sv.RedeemAllianceVault("vault_lotus", 2, 999, week)
	assert.ErrorIs(t, err, ErrUnavailable)

	// 个人贡献不足时返回 ErrCost，不消耗周限额、不发放物品。
	_, _, err = sv.RedeemAllianceVault("vault_essence", 1, 59, week)
	assert.ErrorIs(t, err, ErrCost)
	assert.Empty(t, s.AllianceVaultBought(week))

	// 兑换器魂（30/次，每周限 3 次）：第 4 次超过周上限拒绝。
	essBefore := h.Essence
	for i := 1; i <= 3; i++ {
		good, evs, redeemErr := sv.RedeemAllianceVault("vault_essence", 1, 60, week)
		require.NoError(t, redeemErr)
		assert.Equal(t, int64(60), good.Cost)
		assert.Contains(t, evs, Ev{K: "hero_essence", N: 30})
		assert.Equal(t, i, s.AllianceVaultBought(week)["vault_essence"])
	}
	assert.Equal(t, essBefore+90, h.Essence)
	_, _, err = sv.RedeemAllianceVault("vault_essence", 1, 600, week)
	assert.ErrorIs(t, err, ErrUnavailable, "weekly limit caps at 3 for vault_essence")

	// 兑换丹药与灵药（2 级破境丹、朱果；3 级七彩莲）。
	qiBefore := s.Pills[PillQi]
	breakBefore := s.Pills[PillBreak]
	fruitBefore := s.Rare[RareFruit]
	lotusBefore := s.Rare[RareLotus]

	_, evsQi, err := sv.RedeemAllianceVault("vault_qi", 1, 50, week)
	require.NoError(t, err)
	assert.Contains(t, evsQi, Ev{K: "pill", S: PillQi, N: 2})
	assert.Equal(t, qiBefore+2, s.Pills[PillQi])

	_, evsBreak, err := sv.RedeemAllianceVault("vault_break", 2, 100, week)
	require.NoError(t, err)
	assert.Contains(t, evsBreak, Ev{K: "pill", S: PillBreak, N: 1})
	assert.Equal(t, breakBefore+1, s.Pills[PillBreak])

	_, evsFruit, err := sv.RedeemAllianceVault("vault_fruit", 2, 90, week)
	require.NoError(t, err)
	assert.Contains(t, evsFruit, Ev{K: "rare", S: RareFruit, N: 2})
	assert.Equal(t, fruitBefore+2, s.Rare[RareFruit])

	_, evsLotus, err := sv.RedeemAllianceVault("vault_lotus", 3, 180, week)
	require.NoError(t, err)
	assert.Contains(t, evsLotus, Ev{K: "rare", S: RareLotus, N: 1})
	assert.Equal(t, lotusBefore+1, s.Rare[RareLotus])
	_, _, err = sv.RedeemAllianceVault("vault_lotus", 3, 500, week)
	assert.ErrorIs(t, err, ErrUnavailable, "vault_lotus weekly limit is 1")

	// 跨周自动重置限购。
	nextWeek := "2027-W01"
	assert.Empty(t, s.AllianceVaultBought(nextWeek))
	_, _, err = sv.RedeemAllianceVault("vault_lotus", 3, 180, nextWeek)
	require.NoError(t, err)
	assert.Equal(t, 1, s.AllianceVaultBought(nextWeek)["vault_lotus"])

	// 尚未创建主角时拒绝兑换器魂，不影响丹药兑换。
	noHeroSave := &Save{Sect: NewSect(77, 0)}
	_, _, err = noHeroSave.RedeemAllianceVault("vault_essence", 1, 100, week)
	assert.ErrorIs(t, err, ErrUnavailable)
	_, _, err = noHeroSave.RedeemAllianceVault("vault_qi", 1, 100, week)
	require.NoError(t, err)
}

func TestAllianceVaultCannotRollBackWeek(t *testing.T) {
	sv := newHeroSave(t, "warrior")
	const week = "2027-W01"
	for _, item := range []string{"vault_lotus", "vault_qi"} {
		_, _, err := sv.RedeemAllianceVault(item, 3, 500, week)
		require.NoError(t, err)
	}
	_, _, err := sv.RedeemAllianceVault("vault_essence", 3, 500, "2026-W53")
	require.ErrorIs(t, err, ErrUnavailable)
	_, _, err = sv.RedeemAllianceVault("vault_lotus", 3, 500, week)
	require.ErrorIs(t, err, ErrUnavailable)
	assert.Equal(t, week, sv.Sect.AllianceBoss.VaultWeek)
	assert.Equal(t, map[string]int{"vault_lotus": 1, "vault_qi": 1}, sv.Sect.AllianceVaultBought(week))
	assert.Equal(t, 1, sv.Sect.Rare[RareLotus])
	assert.Equal(t, 2, sv.Sect.Pills[PillQi])
	assert.Zero(t, sv.Hero.Essence)
}

func TestAllianceDonationAndClaimArithmetic(t *testing.T) {
	s := NewSect(1, 0)
	s.Res = Cost{Stone: math.MaxInt, Herb: math.MaxInt, Ore: math.MaxInt}
	before := s.Res
	for _, c := range []Cost{{Ore: math.MaxInt}, {Stone: math.MaxInt, Herb: math.MaxInt, Ore: 2}} {
		assert.Equal(t, int64(-1), DonationFunds(c))
		_, err := s.Donate(c)
		assert.Error(t, err)
		assert.Equal(t, before, s.Res)
	}
	store := NewStorehouse(3, 0)
	store.Res.Stone = 100
	_, err := store.Donate(Cost{Stone: 1})
	assert.Error(t, err)
	s.Pills[PillBreak] = math.MaxInt - 1
	assert.Equal(t, []Ev{{K: "pill", S: PillBreak, N: 1}}, s.ClaimAlliance(Cost{Herb: 2}, 3))
	assert.Equal(t, math.MaxInt, s.Pills[PillBreak])
	assert.Empty(t, s.ClaimAlliance(Cost{Stone: -1}, 0))
	assert.Equal(t, before, s.Res)
}

func TestAllianceBossExtremeHealthAndReports(t *testing.T) {
	assert.Zero(t, AllianceStageReachedMask(math.MaxInt64, math.MaxInt64))
	assert.Equal(t, 1, AllianceStageReachedMask(math.MaxInt64/2, math.MaxInt64))
	assert.Equal(t, 7, AllianceStageReachedMask(0, math.MaxInt64))
	assert.Zero(t, AllianceBossBonusPct(AllianceBossBloodFury, 1, 1, math.MaxInt64, math.MaxInt64, 0))
	assert.Equal(t, AllianceCap(AllianceMaxLevel), AllianceCap(math.MaxInt))
	assert.Positive(t, AllianceBossHp(math.MaxInt, math.MaxInt))
	assert.Equal(t, AllianceKillReward(AllianceMaxLevel), AllianceKillReward(math.MaxInt))
	assert.Equal(t, Cost{}, AllianceAttackReward(-1))
	assert.Equal(t, math.MaxInt, ComputeAllianceArray([]int{math.MaxInt, 1}, 0).RawStrokes)
	var log AllianceBossLog
	log.RecordAttack(1, "a", 20, 10, false)
	log.WeeklyReport().FirstStriker.Name = "edit"
	assert.Equal(t, "a", log.Entries[0].Name)
	log.Strokes = math.MaxInt
	log.RecordAttack(2, "b", 1, 12, false)
	assert.Equal(t, math.MaxInt, log.Strokes)
	assert.False(t, (AllianceBossLog{Strokes: 2, ContributorIDs: []int{1, 1}}).Valid())
}

func TestAllianceCannotBypassDailyAndWeeklyLimits(t *testing.T) {
	sv := newHeroSave(t, "mage")
	s := sv.Sect
	s.AllianceBoss = &AllianceBossRecord{VaultWeek: "2026-W53", VaultBought: map[string]int{"vault_qi": -2}, AssistDay: "2027-01-03", Assisted: []int{1, 2, 3}}
	for _, week := range []string{"2026-W53", "2027-W53", "2027-W1", "bad"} {
		before := auditSnapshot(t, s)
		_, _, err := sv.RedeemAllianceVault("vault_qi", 1, 50, week)
		assert.Error(t, err)
		assert.Equal(t, before, auditSnapshot(t, s))
	}
	_, err := s.AssistAllianceMember(4, "2027-01-03")
	assert.Error(t, err)
	_, err = s.AssistAllianceMember(4, "invalid")
	assert.Error(t, err)
	s.Res = Cost{Stone: math.MaxInt, Rep: math.MaxInt}
	_, err = s.AssistAllianceMember(4, "2027-01-04")
	assert.Error(t, err)
	assert.Equal(t, "2027-01-03", s.AllianceBoss.AssistDay)
	s.Last = 10
	rng := s.Rng
	_, err = s.AllianceAttack([]int{1}, 9)
	assert.Error(t, err)
	assert.Equal(t, rng, s.Rng)
}
