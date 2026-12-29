package model

import (
	"errors"
	"math"
	"testing"

	"github.com/QuantumNous/new-api/pkg/wendao"
	"github.com/glebarez/sqlite"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

// testAllianceBoss 是测试用的周 Boss：每名成员 100 血，击杀奖励 10 灵石、1 声望、1 颗丹。
var testAllianceBoss = SectAllianceBoss{
	Hp:   func(level int, members int) int64 { return int64(100 * level * members) },
	Kill: func(level int) (int, int, int) { return 10 * level, level, 1 },
	Kind: func(week string) string {
		if week == "2026-W45" {
			return "blood_fury"
		}
		return "iron_shell"
	},
}

// 仙盟的写入要么全成要么全不成：建盟时宗门付不起就没有仙盟；满员不能再进；捐献、讨伐与领奖和宗门存档在同一个事务里；击杀时
// 本周出过力的成员都记一份击杀奖励；盟主退盟由贡献最高的成员接任，最后一人离开时解散。
func TestSectAllianceTransactions(t *testing.T) {
	truncateTables(t)
	const leader, member, late = 3101, 3102, 3103
	for _, id := range []int{leader, member, late} {
		seedGameUser(t, id, 0)
	}
	week, day := "2026-W44", "2026-10-31"
	broke := errors.New("cannot pay")
	_, err := CreateSectAlliance(leader, "青云盟", week, testAllianceBoss, func(string) (string, SectAllianceCarry, error) {
		return "", SectAllianceCarry{}, broke
	})
	assert.ErrorIs(t, err, broke)
	var count int64
	require.NoError(t, DB.Model(&SectAlliance{}).Count(&count).Error)
	assert.Zero(t, count, "a failed payment leaves no alliance behind")

	alliance, err := CreateSectAlliance(leader, "青云盟", week, testAllianceBoss, func(string) (string, SectAllianceCarry, error) {
		return "paid", SectAllianceCarry{}, nil
	})
	require.NoError(t, err)
	assert.Equal(t, "iron_shell", alliance.BossKind)
	_, err = CreateSectAlliance(member, "青云盟", week, testAllianceBoss, func(string) (string, SectAllianceCarry, error) {
		return "paid", SectAllianceCarry{}, nil
	})
	assert.ErrorIs(t, err, ErrSectAllianceName)
	require.NoError(t, JoinSectAlliance(member, alliance.Id, week, testAllianceBoss, func(int) int { return 2 }, nil))
	assert.ErrorIs(t, JoinSectAlliance(late, alliance.Id, week, testAllianceBoss, func(int) int { return 2 }, nil), ErrSectAllianceFull)
	assert.ErrorIs(t, JoinSectAlliance(member, alliance.Id, week, testAllianceBoss, func(int) int { return 9 }, nil), ErrSectAllianceJoined)

	_, err = DonateSectAlliance(member, fixedSectAlliancePeriod(day, week), testAllianceBoss, func(string, SectAllianceTime) (string, int64, error) { return "donated", 50, nil })
	require.NoError(t, err)
	_, err = UpgradeSectAlliance(member, nil, nil, func(int) int64 { return 10 })
	assert.ErrorIs(t, err, ErrSectAllianceNotLeader)
	upgraded, err := UpgradeSectAlliance(leader, nil, nil, func(int) int64 { return 40 })
	require.NoError(t, err)
	assert.Equal(t, 2, upgraded.Level)
	assert.Equal(t, int64(10), upgraded.Funds)

	// 建盟时一个人，周 Boss 是 100 血：成员打 60，盟主打满补刀。
	reward := func(damage int64) (int, int) { return int(damage), 1 }
	planHit := func(dmg int64) func(string, SectAllianceAttackCtx) (SectAllianceAttackPlan, error) {
		return func(_ string, ctx SectAllianceAttackCtx) (SectAllianceAttackPlan, error) {
			if ctx.AlreadyAttacked {
				return SectAllianceAttackPlan{}, ErrSectAllianceAttacked
			}
			return SectAllianceAttackPlan{SaveData: "hit", BaseDamage: dmg, Damage: dmg}, nil
		}
	}
	hit, err := AttackSectAllianceBoss(member, day, week, testAllianceBoss, planHit(60), reward, nil)
	require.NoError(t, err)
	assert.Equal(t, int64(60), hit.Damage)
	assert.False(t, hit.Killed)
	_, err = AttackSectAllianceBoss(member, day, week, testAllianceBoss, planHit(60), reward, nil)
	assert.ErrorIs(t, err, ErrSectAllianceAttacked)
	hit, err = AttackSectAllianceBoss(leader, day, week, testAllianceBoss, planHit(500), reward, nil)
	require.NoError(t, err)
	assert.Equal(t, int64(40), hit.Damage, "damage is capped at the remaining HP")
	assert.True(t, hit.Killed)

	current, row, err := GetSectAllianceOf(member)
	require.NoError(t, err)
	log, err := current.WeeklyBossLog(week, nil)
	require.NoError(t, err)
	report := log.WeeklyReport()
	require.Len(t, report.Entries, 2, "the rejected duplicate must not add a stroke")
	assert.Equal(t, 2, report.Strokes)
	assert.Equal(t, 2, report.Contributors)
	assert.Equal(t, member, report.Entries[0].UserId)
	assert.Equal(t, int64(60), report.Entries[0].Damage)
	assert.Equal(t, &report.Entries[0], report.FirstStriker)
	assert.Equal(t, leader, report.Entries[1].UserId)
	assert.Equal(t, int64(40), report.Entries[1].Damage)
	assert.Equal(t, &report.Entries[1], report.Killer)
	assert.Equal(t, []int{60 + 10, 1 + 1, 1}, []int{row.PendingStone, row.PendingRep, row.PendingPills})
	var claimed []int
	require.NoError(t, ClaimSectAllianceRewards(member, func(data string, m *SectAllianceMember) (string, error) {
		if m.PendingStone == 0 && m.PendingRep == 0 && m.PendingPills == 0 {
			return "", ErrSectAllianceNothing
		}
		claimed = []int{m.PendingStone, m.PendingRep, m.PendingPills}
		return "claimed", nil
	}))
	assert.Equal(t, []int{70, 2, 1}, claimed)
	assert.ErrorIs(t, ClaimSectAllianceRewards(member, func(_ string, m *SectAllianceMember) (string, error) {
		if m.PendingStone == 0 && m.PendingRep == 0 && m.PendingPills == 0 {
			return "", ErrSectAllianceNothing
		}
		return "", nil
	}), ErrSectAllianceNothing)
	save, err := GetGameSave(member, sectGameKey)
	require.NoError(t, err)
	assert.Equal(t, "claimed", save)

	assert.ErrorIs(t, LeaveSectAlliance(member, leader, 0, nil), ErrSectAllianceNotLeader)
	require.NoError(t, LeaveSectAlliance(leader, leader, 0, nil))
	current, row, err = GetSectAllianceOf(member)
	require.NoError(t, err)
	afterLeave, err := current.WeeklyBossLog(week, nil)
	require.NoError(t, err)
	assert.Equal(t, report, afterLeave.WeeklyReport(), "the departing leader's killing blow stays with the alliance")
	assert.Equal(t, member, current.LeaderId, "the top contributor takes over")
	assert.Equal(t, SectAllianceRoleLeader, row.Role)
	assert.Equal(t, 1, current.Members)
	require.NoError(t, LeaveSectAlliance(member, member, 0, nil))
	require.NoError(t, DB.Model(&SectAlliance{}).Count(&count).Error)
	assert.Zero(t, count, "the last member leaving dissolves the alliance")
}

func TestSectAllianceBossLogMigration(t *testing.T) {
	db, err := gorm.Open(sqlite.Open(":memory:"), &gorm.Config{})
	require.NoError(t, err)
	conn, err := db.DB()
	require.NoError(t, err)
	conn.SetMaxOpenConns(1)
	t.Cleanup(func() { require.NoError(t, conn.Close()) })

	// 在独立内存库中还原无周战报、悬赏和论道宴的旧表，验证加列和再次启动均保留原行。
	require.NoError(t, db.AutoMigrate(&SectAlliance{}))
	before := SectAlliance{Name: "旧盟", Week: "2026-W44", LeaderId: 12, Members: 2, BossHp: 40, BossMaxHp: 100, BossStageMask: 3}
	require.NoError(t, db.Create(&before).Error)
	require.NoError(t, db.Migrator().DropColumn(&SectAlliance{}, "BossStages"))
	require.False(t, db.Migrator().HasColumn(&SectAlliance{}, "BossStages"))
	require.NoError(t, db.Migrator().DropColumn(&SectAlliance{}, "BossLog"))
	require.False(t, db.Migrator().HasColumn(&SectAlliance{}, "BossLog"))
	require.NoError(t, db.Migrator().DropColumn(&SectAlliance{}, "BountyState"))
	require.False(t, db.Migrator().HasColumn(&SectAlliance{}, "BountyState"))
	require.NoError(t, db.Migrator().DropColumn(&SectAlliance{}, "BanquetState"))
	require.False(t, db.Migrator().HasColumn(&SectAlliance{}, "BanquetState"))
	require.NoError(t, db.Migrator().DropColumn(&SectAlliance{}, "GiftState"))
	require.False(t, db.Migrator().HasColumn(&SectAlliance{}, "GiftState"))
	require.NoError(t, db.AutoMigrate(&SectAlliance{}))
	var after SectAlliance
	require.NoError(t, db.First(&after, before.Id).Error)
	assert.Equal(t, before, after)
	var log wendao.AllianceBossLog
	log.RecordAttack(12, "青云", 60, 1793000000, false)
	require.NoError(t, after.setBossLog(log))
	require.NoError(t, after.recordBounty(wendao.AllianceBountyAttack, 12))
	const banquet = `{"day":"2026-10-27","count":1,"guests":[{"user_id":12,"name":"青云","at":1793100000,"toast":0}]}`
	const gift = `{"day":"2026-10-27","pending":[12],"recent":[12]}`
	require.NoError(t, db.Model(&after).Updates(map[string]any{"banquet_state": banquet, "gift_state": gift}).Error)
	require.NoError(t, saveAlliance(db, &after, "boss_log", "bounty_state"))
	require.NoError(t, db.AutoMigrate(&SectAlliance{}))
	var restarted SectAlliance
	require.NoError(t, db.First(&restarted, before.Id).Error)
	assert.Equal(t, banquet, restarted.BanquetState)
	assert.Equal(t, gift, restarted.GiftState)
	loaded, err := restarted.WeeklyBossLog(before.Week, nil)
	require.NoError(t, err)
	assert.Equal(t, log, loaded)
	bounties := restarted.WeeklyBounties(before.Week)
	assert.Equal(t, 1, bounties.Progress[wendao.AllianceBountyAttack])
	assert.True(t, bounties.Active(12))
}

func TestSectAllianceLegacyWeeklyReport(t *testing.T) {
	truncateTables(t)
	const leader, member, week = 3130, 3131, "2026-W44"
	seedGameUser(t, leader, 0)
	seedGameUser(t, member, 0)
	// 模拟旧表加列后本周尚未写过战报。盟主只带入了个人次数，成员在本盟打过三次。
	a := SectAlliance{Name: "墨云盟", LeaderId: leader, Members: 2, Week: week, BossHp: 40, BossMaxHp: 100}
	require.NoError(t, DB.Create(&a).Error)
	require.NoError(t, DB.Model(&a).Update("boss_log", nil).Error)
	require.NoError(t, DB.Create(&[]SectAllianceMember{
		{UserId: leader, AllianceId: a.Id, Role: SectAllianceRoleLeader, Week: week, WeekAttacks: 2},
		{UserId: member, AllianceId: a.Id, Role: SectAllianceRoleMember, Week: week, WeekAttacks: 3, WeekDamage: 60},
	}).Error)
	current, _, err := GetSectAllianceOf(leader)
	require.NoError(t, err)
	members, err := ListSectAllianceMembers(a.Id)
	require.NoError(t, err)
	for _, raw := range []string{current.BossLog, "null", "{}", `{"strokes":-1,"contributor_ids":[3131]}`, `{"strokes":3,"contributor_ids":[3131],"entries":[null]}`} {
		current.BossLog = raw
		log, err := current.WeeklyBossLog(week, members)
		require.NoError(t, err)
		assert.Equal(t, 3, log.Strokes, raw)
		assert.Equal(t, 1, log.WeeklyReport().Contributors, raw)
		assert.Empty(t, log.Entries, raw)
	}
	// 损坏的战报也必须在删除出战成员之前，先把本盟可恢复的笔数固化。
	require.NoError(t, DB.Model(&a).Update("boss_log", "{").Error)
	require.NoError(t, LeaveSectAlliance(leader, member, 0, nil))

	plan := func(string, SectAllianceAttackCtx) (SectAllianceAttackPlan, error) {
		return SectAllianceAttackPlan{SaveData: "hit", Damage: 50}, nil
	}
	reward := func(int64) (int, int) { return 0, 0 }
	_, err = AttackSectAllianceBoss(leader, "2026-10-30", week, testAllianceBoss, plan, reward, nil)
	require.NoError(t, err)
	current, _, err = GetSectAllianceOf(leader)
	require.NoError(t, err)
	log, err := current.WeeklyBossLog(week, nil)
	require.NoError(t, err)
	report := log.WeeklyReport()
	assert.Equal(t, 4, report.Strokes)
	assert.Equal(t, 2, report.Contributors)
	assert.Nil(t, report.FirstStriker, "old aggregate data cannot identify the first striker")
	require.Len(t, report.Entries, 1)
	require.NotNil(t, report.Killer)
	assert.Equal(t, 4, report.Killer.Stroke)
	assert.Equal(t, int64(40), report.Killer.Damage)

	// 入盟触发换周，即使还无人出手也要持久化清空的周战报。
	require.NoError(t, JoinSectAlliance(member, a.Id, "2026-W45", testAllianceBoss, wendao.AllianceCap, nil))
	current, _, err = GetSectAllianceOf(leader)
	require.NoError(t, err)
	assert.Equal(t, "2026-W45", current.Week)
	assert.Empty(t, current.BossLog)
}

func TestSectAllianceSuccessorSelection(t *testing.T) {
	truncateTables(t)
	const leader, successor = 3110, 3113
	alliance := SectAlliance{Name: "青云盟", LeaderId: leader, Members: 5}
	other := SectAlliance{Name: "赤霞盟", LeaderId: 3115, Members: 1}
	require.NoError(t, DB.Create(&alliance).Error)
	require.NoError(t, DB.Create(&other).Error)
	require.NoError(t, DB.Create(&[]SectAllianceMember{
		{AllianceId: alliance.Id, UserId: leader, Role: SectAllianceRoleLeader, Contribution: 500},
		{AllianceId: alliance.Id, UserId: 3111, Role: SectAllianceRoleMember, Contribution: 10, JoinedAt: 1},
		{AllianceId: alliance.Id, UserId: 3112, Role: SectAllianceRoleMember, Contribution: 20, JoinedAt: 3},
		{AllianceId: alliance.Id, UserId: 3114, Role: SectAllianceRoleMember, Contribution: 20, JoinedAt: 2},
		{AllianceId: alliance.Id, UserId: successor, Role: SectAllianceRoleMember, Contribution: 20, JoinedAt: 2},
		{AllianceId: other.Id, UserId: other.LeaderId, Role: SectAllianceRoleLeader, Contribution: 1000},
	}).Error)

	// 在选出继任者和更新角色之间模拟候选人已换盟，原盟主的删除也必须回滚。
	const callback = "alliance-successor-moved"
	require.NoError(t, DB.Callback().Query().After("gorm:query").Register(callback, func(tx *gorm.DB) {
		if row, ok := tx.Statement.Dest.(*SectAllianceMember); ok && row.UserId == successor {
			tx.AddError(tx.Session(&gorm.Session{NewDB: true}).Model(&SectAllianceMember{}).
				Where("user_id = ?", successor).Update("alliance_id", other.Id).Error)
		}
	}))
	err := LeaveSectAlliance(leader, leader, 0, nil)
	require.NoError(t, DB.Callback().Query().Remove(callback))
	require.ErrorIs(t, err, ErrSectAllianceNotMember)
	current, member, err := GetSectAllianceOf(leader)
	require.NoError(t, err)
	require.NotNil(t, member)
	assert.Equal(t, leader, current.LeaderId)
	assert.Equal(t, 5, current.Members)
	assert.Equal(t, SectAllianceRoleLeader, member.Role)

	require.NoError(t, LeaveSectAlliance(leader, leader, 0, nil))
	current, member, err = GetSectAllianceOf(successor)
	require.NoError(t, err)
	require.NotNil(t, member)
	assert.Equal(t, alliance.Id, current.Id)
	assert.Equal(t, successor, current.LeaderId)
	assert.Equal(t, 4, current.Members)
	assert.Equal(t, SectAllianceRoleLeader, member.Role)
}

func TestSectAllianceJoinPreservesNewerWeek(t *testing.T) {
	truncateTables(t)
	const leader, newcomer = 3120, 3121
	const oldWeek, week = "2026-W53", "2027-W01"
	seedGameUser(t, leader, 0)
	seedGameUser(t, newcomer, 0)
	alliance := SectAlliance{Name: "凌霄盟", LeaderId: leader, Members: 1, Week: week,
		BossKind: "spirit_tide", BossHp: 30, BossMaxHp: 100, BossStageMask: 3}
	require.NoError(t, DB.Create(&alliance).Error)
	member := SectAllianceMember{UserId: leader, AllianceId: alliance.Id, Role: SectAllianceRoleLeader,
		Week: oldWeek, WeekAttacks: 2, WeekStageMask: 1, WeekPersonalMask: 1, WeekDamage: 80}
	require.NoError(t, DB.Create(&member).Error)

	err := JoinSectAlliance(newcomer, alliance.Id, oldWeek, testAllianceBoss, wendao.AllianceCap, nil)
	require.ErrorIs(t, err, wendao.ErrStaleState)
	_, joined, err := GetSectAllianceOf(newcomer)
	require.NoError(t, err)
	assert.Nil(t, joined)

	// 仙盟或成员任一方已经进入新周，就不能再写旧周的伤害和奖励。
	for _, newer := range []string{"alliance", "member"} {
		if newer == "member" {
			alliance.Week, member.Week = oldWeek, week
			require.NoError(t, DB.Model(&alliance).Update("week", oldWeek).Error)
			require.NoError(t, DB.Model(&member).Update("week", week).Error)
		}
		_, err = AttackSectAllianceBoss(leader, "2027-01-03", oldWeek, testAllianceBoss,
			func(string, SectAllianceAttackCtx) (SectAllianceAttackPlan, error) {
				return SectAllianceAttackPlan{SaveData: "hit", Damage: 5}, nil
			}, func(int64) (int, int) { return 1, 1 }, nil)
		require.ErrorIs(t, err, wendao.ErrStaleState, newer)
		after, row, err := GetSectAllianceOf(leader)
		require.NoError(t, err)
		assert.Equal(t, &alliance, after)
		assert.Equal(t, &member, row)
	}
}

// 换周时周 Boss 回满血，上周击杀了就升一级，并重置全盟阶段位图与快照新一周机制。
func TestSectAllianceBossRollsOverWeekly(t *testing.T) {
	alliance := &SectAlliance{Members: 3, BossLevel: 1}
	alliance.rollWeek("2026-W44", testAllianceBoss)
	assert.Equal(t, int64(300), alliance.BossHp)
	assert.Equal(t, "iron_shell", alliance.BossKind)
	alliance.BossHp = 0
	alliance.BossStageMask = 7
	alliance.rollWeek("2026-W44", testAllianceBoss)
	assert.Zero(t, alliance.BossHp, "the same week keeps a defeated boss down")
	assert.Equal(t, 7, alliance.BossStageMask)
	alliance.rollWeek("2026-W45", testAllianceBoss)
	assert.Equal(t, 2, alliance.BossLevel)
	assert.Equal(t, int64(600), alliance.BossMaxHp)
	assert.Equal(t, "blood_fury", alliance.BossKind)
	assert.Zero(t, alliance.BossStageMask)
	alliance.BossHp = 10
	alliance.rollWeek("2026-W46", testAllianceBoss)
	assert.Equal(t, 2, alliance.BossLevel, "a boss that survived the week keeps its level")
	assert.Zero(t, alliance.BossStageMask)
}

// 全盟协作阶段(30%/60%/100%)、个人周目标(1/3/5 次)、跨盟资格延续防重与击败后补刀拒收。
func TestSectAllianceMilestonesPersonalAndCrossAllianceGuard(t *testing.T) {
	truncateTables(t)
	const alice, bob, carol = 3201, 3202, 3203
	for _, id := range []int{alice, bob, carol} {
		seedGameUser(t, id, 0)
	}
	fullBoss := SectAllianceBoss{
		Hp:   func(level int, members int) int64 { return 1000 },
		Kind: func(week string) string { return "spirit_tide" },
		StageMask: func(hp, maxHp int64) int {
			dealt := maxHp - max(hp, int64(0))
			mask := 0
			if dealt*100 >= 30*maxHp {
				mask |= 1 << 0
			}
			if dealt*100 >= 60*maxHp {
				mask |= 1 << 1
			}
			if hp <= 0 {
				mask |= 1 << 2
			}
			return mask
		},
		StageReward: func(level, bit int) (int, int, int) {
			switch bit {
			case 1 << 0:
				return 120 * level, 12 * level, 0
			case 1 << 1:
				return 200 * level, 20 * level, 0
			case 1 << 2:
				return 400 * level, 40 * level, 1
			default:
				return 0, 0, 0
			}
		},
		PersonalMask: func(attacks int) int {
			mask := 0
			if attacks >= 1 {
				mask |= 1 << 0
			}
			if attacks >= 3 {
				mask |= 1 << 1
			}
			if attacks >= 5 {
				mask |= 1 << 2
			}
			return mask
		},
		PersonalReward: func(level, bit int) (int, int, int) {
			switch bit {
			case 1 << 0:
				return 100 * level, 10 * level, 0
			case 1 << 1:
				return 200 * level, 20 * level, 0
			case 1 << 2:
				return 350 * level, 35 * level, 1
			default:
				return 0, 0, 0
			}
		},
	}
	week := "2026-W44"
	reward := func(damage int64) (int, int) { return int(damage / 10), 1 }
	planHit := func(dmg int64, seenPrior *int) func(string, SectAllianceAttackCtx) (SectAllianceAttackPlan, error) {
		return func(_ string, ctx SectAllianceAttackCtx) (SectAllianceAttackPlan, error) {
			if seenPrior != nil {
				*seenPrior = ctx.PriorAttackers
			}
			if ctx.AlreadyAttacked {
				return SectAllianceAttackPlan{}, ErrSectAllianceAttacked
			}
			return SectAllianceAttackPlan{SaveData: "ok", BaseDamage: dmg, Damage: dmg}, nil
		}
	}

	allianceA, err := CreateSectAlliance(alice, "青岚盟", week, fullBoss, func(string) (string, SectAllianceCarry, error) {
		return "ok", SectAllianceCarry{}, nil
	})
	require.NoError(t, err)
	require.NoError(t, JoinSectAlliance(bob, allianceA.Id, week, fullBoss, func(int) int { return 10 }, nil))

	// Alice 打掉 350（35%），触发个人 1 次目标与全盟 30% 阶段；此时 priorAttackers=0。
	prior := -1
	hitA, err := AttackSectAllianceBoss(alice, "2026-10-26", week, fullBoss, planHit(350, &prior), reward, nil)
	require.NoError(t, err)
	assert.Zero(t, prior)
	assert.Equal(t, []int{1}, hitA.PersonalGained)
	assert.Equal(t, []int{1}, hitA.StagesGained)

	// Bob 紧接着出手打掉 300（累计 65%）：priorAttackers=1，Bob 拿到个人 1 次 + 全盟 30% 与 60%；Alice 同步获得全盟 60%。
	hitB, err := AttackSectAllianceBoss(bob, "2026-10-26", week, fullBoss, planHit(300, &prior), reward, nil)
	require.NoError(t, err)
	assert.Equal(t, 1, prior)
	assert.Equal(t, []int{1}, hitB.PersonalGained)
	assert.Equal(t, []int{1, 2}, hitB.StagesGained)
	_, aliceRow, err := GetSectAllianceOf(alice)
	require.NoError(t, err)
	assert.Equal(t, (1<<0)|(1<<1), aliceRow.WeekStageMask)
	assert.Equal(t, 35+100+120+200, aliceRow.PendingStone)

	// Alice 带着本周已获得的资格（day + attacks=1 + stageMask=0b11 + personalMask=0b1）退盟并转投另一个仙盟 B。
	var carried SectAllianceCarry
	require.NoError(t, LeaveSectAlliance(alice, alice, 0, func(data string, m *SectAllianceMember) (string, error) {
		carried = SectAllianceCarry{AttackDay: m.AttackDay, Attacks: m.WeekAttacks, StageMask: m.WeekStageMask, PersonalMask: m.WeekPersonalMask}
		return data, nil
	}))
	assert.Equal(t, 3, carried.StageMask, "离盟即使放弃待领奖励，也必须带走他人触发的阶段资格")
	allianceB, err := CreateSectAlliance(carol, "赤霞盟", week, fullBoss, func(string) (string, SectAllianceCarry, error) {
		return "ok", SectAllianceCarry{}, nil
	})
	require.NoError(t, err)
	require.NoError(t, JoinSectAlliance(alice, allianceB.Id, week, fullBoss, func(int) int { return 10 },
		func(string) (SectAllianceCarry, error) { return carried, nil }))

	// 当天换盟后不能再讨伐。
	_, err = AttackSectAllianceBoss(alice, "2026-10-26", week, fullBoss, planHit(400, nil), reward, nil)
	assert.ErrorIs(t, err, ErrSectAllianceAttacked)

	// 次日在仙盟 B 讨伐击杀（打 1000 血）：不再重复发个人 1 次、全盟 30% 和全盟 60%，只发新达成的击杀阶段(3)！
	hitA2, err := AttackSectAllianceBoss(alice, "2026-10-27", week, fullBoss, planHit(1000, nil), reward, nil)
	require.NoError(t, err)
	assert.True(t, hitA2.Killed)
	assert.Empty(t, hitA2.PersonalGained)
	assert.Equal(t, []int{3}, hitA2.StagesGained)
	assert.Equal(t, 100+400, hitA2.RewardStone)
	assert.Equal(t, 1, hitA2.RewardPills)

	// 已经被击杀后，同盟 Carol 再补刀必须被拒且 BossKills 保持 1。
	_, err = AttackSectAllianceBoss(carol, "2026-10-27", week, fullBoss, planHit(100, nil), reward, nil)
	assert.ErrorIs(t, err, ErrSectAllianceAttacked)
	afterB, _, err := GetSectAllianceOf(carol)
	require.NoError(t, err)
	assert.Equal(t, 1, afterB.BossKills)

	// 低活跃单人盟：Bob 在次周连续 5 天独自讨伐，即使没击杀妖王也能拿满 1/3/5 次三档个人目标含破境丹。
	nextWeek := "2026-W45"
	for i, d := range []string{"2026-11-02", "2026-11-03", "2026-11-04", "2026-11-05", "2026-11-06"} {
		hit, err := AttackSectAllianceBoss(bob, d, nextWeek, fullBoss, planHit(50, nil), reward, nil)
		require.NoError(t, err)
		assert.False(t, hit.Killed)
		switch i + 1 {
		case 1:
			assert.Equal(t, []int{1}, hit.PersonalGained)
		case 3:
			assert.Equal(t, []int{2}, hit.PersonalGained)
		case 5:
			assert.Equal(t, []int{3}, hit.PersonalGained)
			assert.Equal(t, 1, hit.RewardPills)
		default:
			assert.Empty(t, hit.PersonalGained)
		}
	}
}

const vaultTestUser = 3150

func setupVault(t *testing.T) {
	t.Helper()
	truncateTables(t)
	seedGameUser(t, vaultTestUser, 0)
	save := &wendao.Save{Sect: wendao.NewSect(1, 0)}
	data, err := save.Encode()
	require.NoError(t, err)
	alliance, err := CreateSectAlliance(vaultTestUser, "藏宝盟", "2027-W01", testAllianceBoss, func(string) (string, SectAllianceCarry, error) {
		return data, SectAllianceCarry{}, nil
	})
	require.NoError(t, err)
	require.NoError(t, DB.Model(alliance).Update("level", 3).Error)
	require.NoError(t, DB.Model(&SectAllianceMember{}).Where("user_id = ?", vaultTestUser).Update("contribution", 500).Error)
}

func redeemVaultItem(id, item string) error {
	_, _, err := RedeemSectAllianceVault(vaultTestUser, func(data string, level int, contribution int64) (string, int64, error) {
		var good wendao.AllianceVaultGood
		updated, err := wendao.UpdateSave(data, func(save *wendao.Save) error {
			if err := save.Admit(id, item, 1); err != nil {
				return err
			}
			var err error
			good, _, err = save.RedeemAllianceVault(item, level, contribution, "2027-W01")
			return err
		})
		return updated, good.Cost, err
	})
	return err
}

func TestVaultMemberWriteFailureRollsBackReceipt(t *testing.T) {
	setupVault(t)
	var before, after GameSave
	require.NoError(t, DB.Where("user_id = ? AND game = ?", vaultTestUser, sectGameKey).First(&before).Error)
	writeErr := errors.New("member write failed")
	const callback = "vault-member-write-fault"
	require.NoError(t, DB.Callback().Update().Before("gorm:update").Register(callback, func(tx *gorm.DB) {
		if _, ok := tx.Statement.Model.(*SectAllianceMember); ok {
			tx.AddError(writeErr)
		}
	}))
	err := redeemVaultItem("purchase", "vault_lotus")
	require.NoError(t, DB.Callback().Update().Remove(callback))
	require.ErrorIs(t, err, writeErr)
	require.NoError(t, DB.Where("user_id = ? AND game = ?", vaultTestUser, sectGameKey).First(&after).Error)
	assert.Equal(t, before, after, "version, inventory, cap and receipt must roll back together")
	_, member, err := GetSectAllianceOf(vaultTestUser)
	require.NoError(t, err)
	assert.Equal(t, int64(500), member.Contribution)
	require.NoError(t, redeemVaultItem("purchase", "vault_lotus"))
	require.ErrorIs(t, redeemVaultItem("purchase", "vault_lotus"), wendao.ErrReplayed)
	_, member, err = GetSectAllianceOf(vaultTestUser)
	require.NoError(t, err)
	assert.Equal(t, int64(320), member.Contribution)
}

func TestVaultConcurrentLastPurchase(t *testing.T) {
	for _, tc := range []struct {
		name, secondID, secondItem string
		wantErr                    error
	}{
		{"same request", "first", "vault_lotus", wendao.ErrReplayed},
		{"last lotus", "second", "vault_lotus", wendao.ErrUnavailable},
		{"different goods", "second", "vault_qi", nil},
	} {
		t.Run(tc.name, func(t *testing.T) {
			setupVault(t)
			start, results := make(chan struct{}), make(chan error, 2)
			for id, item := range []string{"vault_lotus", tc.secondItem} {
				requestID := "first"
				if id == 1 {
					requestID = tc.secondID
				}
				go func() {
					<-start
					results <- redeemVaultItem(requestID, item)
				}()
			}
			close(start)
			first, second := <-results, <-results
			if first != nil {
				first, second = second, first
			}
			require.NoError(t, first)
			require.ErrorIs(t, second, tc.wantErr)
			data, err := GetGameSave(vaultTestUser, sectGameKey)
			require.NoError(t, err)
			save, err := wendao.ParseSave(data)
			require.NoError(t, err)
			_, member, err := GetSectAllianceOf(vaultTestUser)
			require.NoError(t, err)
			want := map[string]int{"vault_lotus": 1}
			if tc.secondItem == "vault_qi" {
				want["vault_qi"] = 1
			}
			assert.Equal(t, want, save.Sect.AllianceVaultBought("2027-W01"))
			assert.Equal(t, 1, save.Sect.Rare[wendao.RareLotus])
			assert.Equal(t, 2*want["vault_qi"], save.Sect.Pills[wendao.PillQi])
			assert.Equal(t, int64(320-50*want["vault_qi"]), member.Contribution)
			assert.Len(t, save.Receipts, len(want))
		})
	}
}

func TestSectAllianceBountyInvalidState(t *testing.T) {
	// 语法错误、缺档、计数越界或虚假的参与名单均不能让旧进度变成可领奖励。
	for _, raw := range []string{
		"", "null", "{}", `{"progress":[6,0,0],`,
		`{"progress":[6,"bad",0],"contributors":[12]}`,
		`{"progress":[6],"contributors":[12]}`,
		`{"progress":[6,0,0,0],"contributors":[12]}`,
		`{"progress":[6,null,0],"contributors":[12]}`,
		`{"progress":[6,-1,0],"contributors":[12]}`,
		`{"progress":[9223372036854775807,0,0],"contributors":[12]}`,
		`{"progress":[6,0,0],"contributors":[]}`,
		`{"progress":[6,0,0],"contributors":[12,0]}`,
		`{"progress":[6,0,0],"contributors":[12,12]}`,
		`{"progress":[1,0,0],"contributors":[12,13]}`,
	} {
		alliance := SectAlliance{Week: "2027-W01", BountyState: raw}
		assert.Zero(t, alliance.WeeklyBounties(alliance.Week), "raw=%s", raw)
		require.NoError(t, alliance.recordBounty(wendao.AllianceBountyDonate, 13))
		recovered := alliance.WeeklyBounties(alliance.Week)
		assert.Equal(t, [3]int{1, 0, 0}, recovered.Progress, "raw=%s", raw)
		assert.False(t, recovered.Active(12), "raw=%s", raw)
		assert.True(t, recovered.Active(13), "raw=%s", raw)
	}
}

// 旧战报补建与同一次击杀兼容。成员可以有不同余额，也可能已跨盟领过部分奖励。
func TestSectAllianceStageRewardsPreserveMemberBalances(t *testing.T) {
	truncateTables(t)
	const week = "2026-W44"
	const leader = 3441
	seedGameUser(t, leader, 0)
	a := SectAlliance{Name: "星河盟", LeaderId: leader, Level: 3, Week: week, Members: 5, BossHp: 80, BossMaxHp: 100, BossLevel: 1}
	require.NoError(t, DB.Create(&a).Error)
	members := []SectAllianceMember{
		{UserId: leader, AllianceId: a.Id, Week: week, Role: SectAllianceRoleLeader, WeekDamage: 5, WeekAttacks: 1},
		{UserId: 3442, AllianceId: a.Id, Week: week, WeekDamage: 5, WeekAttacks: 1, PendingStone: 5, PendingPills: 2},
		{UserId: 3443, AllianceId: a.Id, Week: week, WeekDamage: 5, WeekAttacks: 1, PendingStone: 7, PendingRep: 4},
		{UserId: 3444, AllianceId: a.Id, Week: week, WeekDamage: 5, WeekAttacks: 1, WeekStageMask: 1},
		{UserId: 3445, AllianceId: a.Id, Week: week, WeekDamage: 0, WeekAttacks: 1, WeekStageMask: 1},
	}
	require.NoError(t, DB.Create(&members).Error)
	level, err := GetSectAllianceLevel(3442)
	require.NoError(t, err)
	assert.Equal(t, 3, level)
	level, err = GetSectAllianceLevel(3446)
	require.NoError(t, err)
	assert.Zero(t, level)
	boss := testAllianceBoss
	boss.StageMask = func(hp, maxHp int64) int { return 7 }
	boss.StageReward = func(level, bit int) (int, int, int) { return bit * 10, bit, 1 }
	prepare := func(data string, ctx SectAllianceAttackCtx) (SectAllianceAttackPlan, error) {
		return SectAllianceAttackPlan{Damage: 80, SaveData: "hit"}, nil
	}
	reward := func(int64) (int, int) { return 0, 0 }

	// 最后写回仙盟失败时，已写入的攻击者存档与成员行也必须回滚，所有人都不能领到阶段奖。
	const callback = "alliance-stage-write-fault"
	writeErr := errors.New("stage snapshot write failed")
	require.NoError(t, DB.Callback().Update().Before("gorm:update").Register(callback, func(tx *gorm.DB) {
		if _, ok := tx.Statement.Model.(*SectAlliance); ok {
			tx.AddError(writeErr)
		}
	}))
	_, err = AttackSectAllianceBoss(leader, "2026-10-31", week, boss, prepare, reward, nil)
	require.NoError(t, DB.Callback().Update().Remove(callback))
	require.ErrorIs(t, err, writeErr)
	data, err := GetGameSave(leader, sectGameKey)
	require.NoError(t, err)
	assert.Empty(t, data)
	var beforeRetry []SectAllianceMember
	require.NoError(t, DB.Where("alliance_id = ?", a.Id).Order("user_id").Find(&beforeRetry).Error)
	assert.Equal(t, members, beforeRetry)

	_, err = AttackSectAllianceBoss(leader, "2026-10-31", week, boss, prepare, reward, nil)
	require.NoError(t, err)
	rows, err := ListSectAllianceMembers(a.Id)
	require.NoError(t, err)
	got := map[int][4]int{}
	for _, row := range rows {
		got[row.UserId] = [4]int{row.PendingStone, row.PendingRep, row.PendingPills, row.WeekStageMask}
	}
	assert.Equal(t, map[int][4]int{
		leader: {70, 7, 3, 7}, 3442: {75, 7, 5, 7}, 3443: {77, 11, 3, 7}, 3444: {60, 6, 2, 7}, 3445: {0, 0, 0, 1},
	}, got)
	current, _, err := GetSectAllianceOf(leader)
	require.NoError(t, err)
	require.NotNil(t, current)
	log, err := current.WeeklyBossLog(week, nil)
	require.NoError(t, err)
	assert.Equal(t, 5, log.Strokes)

	// 新成员入盟触发换周。上周的快照不能被新首领的等级与奖励覆盖。
	const nextWeek = "2026-W45"
	require.NoError(t, JoinSectAlliance(3446, a.Id, nextWeek, testAllianceBoss, wendao.AllianceCap, nil))
	_, err = AttackSectAllianceBoss(3443, "2026-11-02", nextWeek, testAllianceBoss, prepare, reward, nil)
	require.NoError(t, err)
	// 已在新周出手的人，旧奖励应进入余额，旧位图不能带到新周。
	_, row, err := GetSectAllianceOf(3443)
	require.NoError(t, err)
	assert.Equal(t, [4]int{77, 11, 3, 0}, [4]int{row.PendingStone, row.PendingRep, row.PendingPills, row.WeekStageMask})
	kill := func(data string, ctx SectAllianceAttackCtx) (SectAllianceAttackPlan, error) {
		assert.Equal(t, 1, ctx.PriorAttackers)
		return SectAllianceAttackPlan{Damage: ctx.BossHp, SaveData: "kill"}, nil
	}
	_, err = AttackSectAllianceBoss(leader, "2026-11-02", nextWeek, testAllianceBoss, kill, reward, nil)
	require.NoError(t, err)
	// 3442 只领上周本盟的奖励，3443 另外获得这周二级首领的击杀奖。
	for id, want := range map[int][3]int{3442: {75, 7, 5}, 3443: {97, 13, 4}} {
		require.NoError(t, ClaimSectAllianceRewards(id, func(_ string, m *SectAllianceMember) (string, error) {
			assert.Equal(t, want, [3]int{m.PendingStone, m.PendingRep, m.PendingPills})
			return "claimed", nil
		}))
	}
}

func TestSectAllianceLazyStageRewards(t *testing.T) {
	truncateTables(t)
	const leader, idle, week = 3501, 3511, "2026-W44"
	boss := testAllianceBoss
	boss.StageMask = wendao.AllianceStageReachedMask
	boss.StageReward = func(level, bit int) (int, int, int) {
		cost, pills := wendao.AllianceStageReward(level, bit)
		return cost.Stone, cost.Rep, pills
	}
	a, err := CreateSectAlliance(leader, "云海盟", week, boss, func(string) (string, SectAllianceCarry, error) {
		return "created", SectAllianceCarry{}, nil
	})
	require.NoError(t, err)
	// 十名在籍成员都已打过一次。第十一人从别盟带来次数，尚未在本盟出手。
	reward := func(int64) (int, int) { return 0, 0 }
	for id := leader; id <= idle; id++ {
		seedGameUser(t, id, 0)
		if id != leader {
			require.NoError(t, JoinSectAlliance(id, a.Id, week, boss, func(int) int { return 11 },
				func(string) (SectAllianceCarry, error) {
					if id == idle {
						return SectAllianceCarry{Attacks: 1}, nil
					}
					return SectAllianceCarry{}, nil
				}))
		}
		if id != idle {
			_, err = AttackSectAllianceBoss(id, "2026-10-26", week, boss, func(data string, ctx SectAllianceAttackCtx) (SectAllianceAttackPlan, error) {
				assert.Equal(t, id-leader, ctx.PriorAttackers)
				return SectAllianceAttackPlan{SaveData: "first", Damage: 1}, nil
			}, reward, nil)
			require.NoError(t, err)
		}
	}
	var before, after []SectAllianceMember
	require.NoError(t, DB.Order("user_id").Find(&before).Error)
	require.Len(t, before, 11)
	var memberWrites, allianceWrites int64
	const callback = "count-alliance-stage-writes"
	require.NoError(t, DB.Callback().Update().After("gorm:update").Register(callback, func(tx *gorm.DB) {
		switch tx.Statement.Model.(type) {
		case *SectAllianceMember:
			memberWrites += tx.RowsAffected
		case *SectAlliance:
			allianceWrites += tx.RowsAffected
		}
	}))
	hit, err := AttackSectAllianceBoss(leader, "2026-10-27", week, boss, func(data string, ctx SectAllianceAttackCtx) (SectAllianceAttackPlan, error) {
		assert.Equal(t, 9, ctx.PriorAttackers)
		return SectAllianceAttackPlan{SaveData: "killed", Damage: 100}, nil
	}, reward, nil)
	require.NoError(t, DB.Callback().Update().Remove(callback))
	require.NoError(t, err)
	assert.True(t, hit.Killed)
	assert.Equal(t, []int{1, 2, 3}, hit.StagesGained)
	assert.Equal(t, [3]int{720, 72, 1}, [3]int{hit.RewardStone, hit.RewardRep, hit.RewardPills})
	assert.Equal(t, int64(1), memberWrites)
	assert.Equal(t, int64(1), allianceWrites)
	current, preview, err := GetSectAllianceOf(leader + 1)
	require.NoError(t, err)
	assert.Equal(t, 7, current.BossStageMask)
	assert.Equal(t, [4]int{720, 72, 1, 7}, [4]int{preview.PendingStone, preview.PendingRep, preview.PendingPills, preview.WeekStageMask})
	require.NoError(t, DB.Order("user_id").Find(&after).Error)
	require.Len(t, after, len(before))
	assert.Equal(t, before[1:], after[1:], "跨阶段及预览均不写回其他成员")
	assert.Equal(t, int64(91), after[0].WeekDamage)

	claim := func(_ string, m *SectAllianceMember) (string, error) {
		assert.Equal(t, [4]int{720, 72, 1, 7}, [4]int{m.PendingStone, m.PendingRep, m.PendingPills, m.WeekStageMask})
		return "claimed", nil
	}
	emptyClaim := func(data string, m *SectAllianceMember) (string, error) {
		assert.Zero(t, [3]int{m.PendingStone, m.PendingRep, m.PendingPills})
		return data, nil
	}
	for id := leader; id < idle; id++ {
		require.NoError(t, ClaimSectAllianceRewards(id, claim))
		assert.ErrorIs(t, ClaimSectAllianceRewards(id, emptyClaim), ErrSectAllianceNothing)
		var m SectAllianceMember
		require.NoError(t, DB.First(&m, id).Error)
		assert.Equal(t, [4]int{0, 0, 0, 7}, [4]int{m.PendingStone, m.PendingRep, m.PendingPills, m.WeekStageMask})
		assert.Zero(t, gameBalance(t, id))
	}
	assert.ErrorIs(t, ClaimSectAllianceRewards(idle, emptyClaim), ErrSectAllianceNothing)

	// 已领过三档的成员被请出后，即使在新盟亲自击杀也不能再拿一份。
	var carry SectAllianceCarry
	require.NoError(t, LeaveSectAlliance(leader, leader+1, 0, func(data string, m *SectAllianceMember) (string, error) {
		carry = SectAllianceCarry{AttackDay: m.AttackDay, Attacks: m.WeekAttacks, StageMask: m.WeekStageMask}
		return data, nil
	}))
	_, err = CreateSectAlliance(leader+1, "星月盟", week, boss, func(data string) (string, SectAllianceCarry, error) {
		return data, carry, nil
	})
	require.NoError(t, err)
	hit, err = AttackSectAllianceBoss(leader+1, "2026-10-27", week, boss, func(data string, ctx SectAllianceAttackCtx) (SectAllianceAttackPlan, error) {
		return SectAllianceAttackPlan{SaveData: data, Damage: 100}, nil
	}, reward, nil)
	require.NoError(t, err)
	assert.True(t, hit.Killed)
	assert.Empty(t, hit.StagesGained)
	assert.ErrorIs(t, ClaimSectAllianceRewards(leader+1, emptyClaim), ErrSectAllianceNothing)
}

func TestSectAllianceLegacyPendingAndClaimRollback(t *testing.T) {
	truncateTables(t)
	const week = "2026-W44"
	a := SectAlliance{Name: "旧盟", LeaderId: 3520, Week: week, BossLevel: 2, BossStageMask: 3, Members: 2}
	require.NoError(t, DB.Create(&a).Error)
	members := []SectAllianceMember{
		{UserId: 3520, AllianceId: a.Id, Week: week, WeekDamage: 10, WeekStageMask: 1, PendingStone: 245, PendingRep: 26, PendingPills: 2},
		{UserId: 3521, AllianceId: a.Id, Week: week, WeekDamage: 10, WeekStageMask: 3, PendingStone: 8, PendingRep: 3, PendingPills: 1},
	}
	require.NoError(t, DB.Create(&members).Error)
	// 没有快照的旧行按首领等级补缺位，已入账的各档不重算。收据失败不能消费阶段资格。
	require.ErrorIs(t, ClaimSectAllianceRewards(3520, func(_ string, m *SectAllianceMember) (string, error) {
		return "", wendao.ErrReplayed
	}), wendao.ErrReplayed)
	var unchanged SectAllianceMember
	require.NoError(t, DB.First(&unchanged, 3520).Error)
	assert.Equal(t, members[0], unchanged)
	for id, want := range map[int][3]int{3520: {645, 66, 2}, 3521: {8, 3, 1}} {
		require.NoError(t, ClaimSectAllianceRewards(id, func(_ string, m *SectAllianceMember) (string, error) {
			assert.Equal(t, want, [3]int{m.PendingStone, m.PendingRep, m.PendingPills})
			assert.Equal(t, 3, m.WeekStageMask)
			return "claimed", nil
		}))
		_, m, err := GetSectAllianceOf(id)
		require.NoError(t, err)
		assert.Equal(t, [4]int{0, 0, 0, 3}, [4]int{m.PendingStone, m.PendingRep, m.PendingPills, m.WeekStageMask})
	}
}

func TestSectAllianceLegacyStageRolloverBeforeFirstAttack(t *testing.T) {
	truncateTables(t)
	const oldWeek, newWeek = "2026-W44", "2026-W45"
	a := SectAlliance{Name: "旧周盟", LeaderId: 3530, Members: 1, Week: oldWeek,
		BossLevel: 2, BossMaxHp: 100, BossHp: 0, BossStageMask: 7}
	require.NoError(t, DB.Create(&a).Error)
	m := SectAllianceMember{UserId: a.LeaderId, AllianceId: a.Id, Week: oldWeek, WeekDamage: 100,
		WeekAttacks: 1, WeekStageMask: 3, PendingStone: 9, PendingRep: 5, PendingPills: 2}
	require.NoError(t, DB.Create(&m).Error)
	// 旧盟直接换周，未入账的击杀奖仍按二级计算，旧余额不丢失也不重复发前两档。
	require.NoError(t, JoinSectAlliance(3531, a.Id, newWeek, testAllianceBoss, wendao.AllianceCap, nil))
	current, preview, err := GetSectAllianceOf(a.LeaderId)
	require.NoError(t, err)
	assert.Equal(t, 3, current.BossLevel)
	assert.Zero(t, current.BossStageMask)
	assert.Equal(t, [3]int{809, 85, 3}, [3]int{preview.PendingStone, preview.PendingRep, preview.PendingPills})
	require.NoError(t, ClaimSectAllianceRewards(a.LeaderId, func(_ string, row *SectAllianceMember) (string, error) {
		assert.Equal(t, oldWeek, row.Week)
		assert.Equal(t, 7, row.WeekStageMask)
		assert.Equal(t, [3]int{809, 85, 3}, [3]int{row.PendingStone, row.PendingRep, row.PendingPills})
		return "claimed", nil
	}))
	_, claimed, err := GetSectAllianceOf(a.LeaderId)
	require.NoError(t, err)
	assert.Zero(t, [3]int{claimed.PendingStone, claimed.PendingRep, claimed.PendingPills})
}

func TestSectAllianceBossSaturatesBalancesAndReportsActualGain(t *testing.T) {
	truncateTables(t)
	const user, other, week = 3540, 3541, "2026-W44"
	seedGameUser(t, user, 0)
	a := SectAlliance{Name: "满月盟", LeaderId: user, Week: week, Members: 2, BossLevel: 1,
		BossHp: 5, BossMaxHp: 100, BossKills: math.MaxInt,
		BossLog: `{"strokes":2,"contributor_ids":[3540,3541]}`}
	require.NoError(t, DB.Create(&a).Error)
	members := []SectAllianceMember{
		{UserId: user, AllianceId: a.Id, Week: week, WeekAttacks: math.MaxInt, WeekDamage: math.MaxInt64 - 1,
			PendingStone: math.MaxInt - 1, PendingRep: math.MaxInt - 3, PendingPills: math.MaxInt - 2},
		{UserId: other, AllianceId: a.Id, Week: week, WeekAttacks: 1, WeekDamage: 10,
			PendingStone: math.MaxInt - 1, PendingRep: math.MaxInt, PendingPills: math.MaxInt},
	}
	require.NoError(t, DB.Create(&members).Error)
	boss := testAllianceBoss
	boss.PersonalMask = func(int) int { return 1 }
	boss.PersonalReward = func(int, int) (int, int, int) { return math.MaxInt, math.MaxInt, math.MaxInt }
	hit, err := AttackSectAllianceBoss(user, "2026-10-31", week, boss,
		func(string, SectAllianceAttackCtx) (SectAllianceAttackPlan, error) {
			return SectAllianceAttackPlan{Damage: 5, SaveData: "hit"}, nil
		}, func(int64) (int, int) { return 5, 2 }, nil)
	require.NoError(t, err)
	assert.True(t, hit.Killed)
	assert.Equal(t, [3]int{1, 3, 2}, [3]int{hit.RewardStone, hit.RewardRep, hit.RewardPills})
	current, attacker, err := GetSectAllianceOf(user)
	require.NoError(t, err)
	assert.Equal(t, math.MaxInt, current.BossKills)
	assert.Equal(t, math.MaxInt, attacker.WeekAttacks)
	assert.Equal(t, int64(math.MaxInt64), attacker.WeekDamage)
	full := [3]int{math.MaxInt, math.MaxInt, math.MaxInt}
	assert.Equal(t, full, [3]int{attacker.PendingStone, attacker.PendingRep, attacker.PendingPills})

	// 未出手的成员从阶段快照补领。预览不能写回，实际领取与预览必须一致。
	_, preview, err := GetSectAllianceOf(other)
	require.NoError(t, err)
	assert.Equal(t, full, [3]int{preview.PendingStone, preview.PendingRep, preview.PendingPills})
	var stored SectAllianceMember
	require.NoError(t, DB.First(&stored, other).Error)
	assert.Equal(t, members[1], stored)
	require.NoError(t, ClaimSectAllianceRewards(other, func(_ string, m *SectAllianceMember) (string, error) {
		assert.Equal(t, full, [3]int{m.PendingStone, m.PendingRep, m.PendingPills})
		return "claimed", nil
	}))
	_, claimed, err := GetSectAllianceOf(other)
	require.NoError(t, err)
	assert.Equal(t, 4, claimed.WeekStageMask)
	assert.Zero(t, [3]int{claimed.PendingStone, claimed.PendingRep, claimed.PendingPills})
}

func TestSectAllianceBossRejectsInvalidAccounting(t *testing.T) {
	const user, week = 3542, "2026-W44"
	for _, tc := range []struct {
		name        string
		member      SectAllianceMember
		attackStone int
		killPills   int
	}{
		{"negative attacks", SectAllianceMember{WeekAttacks: -1}, 1, 1},
		{"negative damage", SectAllianceMember{WeekDamage: -1}, 1, 1},
		{"negative stone", SectAllianceMember{PendingStone: -1}, 1, 1},
		{"negative rep", SectAllianceMember{PendingRep: -1}, 1, 1},
		{"negative pills", SectAllianceMember{PendingPills: -1}, 1, 1},
		{"negative attack reward", SectAllianceMember{PendingStone: 3}, -1, 1},
		{"negative stage reward", SectAllianceMember{PendingPills: 3}, 1, -1},
	} {
		t.Run(tc.name, func(t *testing.T) {
			truncateTables(t)
			seedGameUser(t, user, 0)
			a := SectAlliance{Name: "流云盟", LeaderId: user, Week: week, Members: 1, BossHp: 1, BossMaxHp: 100}
			require.NoError(t, DB.Create(&a).Error)
			m := tc.member
			m.UserId, m.AllianceId, m.Week = user, a.Id, week
			require.NoError(t, DB.Create(&m).Error)
			boss := testAllianceBoss
			boss.Kill = func(int) (int, int, int) { return 10, 1, tc.killPills }
			_, err := AttackSectAllianceBoss(user, "2026-10-31", week, boss,
				func(string, SectAllianceAttackCtx) (SectAllianceAttackPlan, error) {
					return SectAllianceAttackPlan{Damage: 1, SaveData: "hit"}, nil
				}, func(int64) (int, int) { return tc.attackStone, 1 }, nil)
			assert.ErrorIs(t, err, wendao.ErrStaleState)
			var stored SectAllianceMember
			require.NoError(t, DB.First(&stored, user).Error)
			assert.Equal(t, m, stored)
			var current SectAlliance
			require.NoError(t, DB.First(&current, a.Id).Error)
			assert.Equal(t, a, current)
			data, err := GetGameSave(user, sectGameKey)
			require.NoError(t, err)
			assert.Empty(t, data)
		})
	}
}

func TestSectAllianceInvalidPendingCannotConsumeStage(t *testing.T) {
	truncateTables(t)
	const user, week = 3543, "2026-W44"
	a := SectAlliance{Name: "春风盟", LeaderId: user, Week: week, Members: 1, BossStageMask: 4}
	require.NoError(t, DB.Create(&a).Error)
	m := SectAllianceMember{UserId: user, AllianceId: a.Id, Week: week, WeekDamage: 1, PendingPills: -1, PendingStone: 5}
	require.NoError(t, DB.Create(&m).Error)
	err := ClaimSectAllianceRewards(user, func(string, *SectAllianceMember) (string, error) { return "claimed", nil })
	assert.ErrorIs(t, err, wendao.ErrStaleState)
	var stored SectAllianceMember
	require.NoError(t, DB.First(&stored, user).Error)
	assert.Equal(t, m, stored)
}

func TestSectAllianceRejectsNegativeFundsAndContributions(t *testing.T) {
	truncateTables(t)
	const user, other, week = 3544, 3545, "2026-W44"
	a := SectAlliance{Name: "山海盟", LeaderId: user, Week: week, Members: 2, Funds: -1}
	require.NoError(t, DB.Create(&a).Error)
	require.NoError(t, DB.Create(&[]SectAllianceMember{
		{UserId: user, AllianceId: a.Id, Week: week},
		{UserId: other, AllianceId: a.Id, Week: week, Contribution: -1},
	}).Error)
	clock := fixedSectAlliancePeriod("2026-10-31", week)
	_, err := DonateSectAlliance(user, clock, testAllianceBoss, func(string, SectAllianceTime) (string, int64, error) {
		return "paid", 10, nil
	})
	assert.ErrorIs(t, err, ErrSectAllianceFunds)
	require.NoError(t, DB.Model(&a).Update("funds", 0).Error)
	_, err = AssistSectAlliance(other, user, 2, 2, clock, testAllianceBoss, func(string, SectAllianceTime) (string, error) {
		return "assisted", nil
	})
	assert.ErrorIs(t, err, ErrSectAllianceFunds)
	err = ClaimSectAllianceBounty(other, func(string, *SectAlliance) (string, int64, error) { return "claimed", 10, nil })
	assert.ErrorIs(t, err, ErrSectAllianceFunds)
	current, member, err := GetSectAllianceOf(other)
	require.NoError(t, err)
	assert.Zero(t, current.Funds)
	assert.Equal(t, int64(-1), member.Contribution)
	for _, id := range []int{user, other} {
		data, err := GetGameSave(id, sectGameKey)
		require.NoError(t, err)
		assert.Empty(t, data)
	}
}

func TestSectAllianceLegacyBossLogAndRolloverAtLimit(t *testing.T) {
	truncateTables(t)
	const week = "2026-W44"
	a := SectAlliance{Name: "秋水盟", LeaderId: 3546, Week: week, Members: 2, BossLevel: math.MaxInt}
	require.NoError(t, DB.Create(&a).Error)
	members := []SectAllianceMember{
		{UserId: 3546, AllianceId: a.Id, Week: week, WeekAttacks: math.MaxInt - 1, WeekDamage: 1},
		{UserId: 3547, AllianceId: a.Id, Week: week, WeekAttacks: 2, WeekDamage: 1},
	}
	require.NoError(t, DB.Create(&members).Error)
	log, err := a.WeeklyBossLog(week, members)
	require.NoError(t, err)
	assert.True(t, log.Valid())
	assert.Equal(t, math.MaxInt-1, log.Strokes)
	assert.Equal(t, 2, log.WeeklyReport().Contributors)
	boss := SectAllianceBoss{Hp: wendao.AllianceBossHp}
	require.NoError(t, JoinSectAlliance(3548, a.Id, "2026-W45", boss, wendao.AllianceCap, nil))
	next, _, err := GetSectAllianceOf(3548)
	require.NoError(t, err)
	assert.Equal(t, math.MaxInt, next.BossLevel)
	assert.Equal(t, wendao.AllianceBossHp(wendao.AllianceMaxLevel, 2), next.BossHp)
}
