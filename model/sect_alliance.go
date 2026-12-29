package model

import (
	"database/sql/driver"
	"errors"
	"fmt"
	"math"
	"slices"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/pkg/wendao"

	"gorm.io/gorm"
)

// 问道宗门的仙盟：几位掌门结成的同盟，一起捐资源升级仙盟、每周合力讨伐一个 Boss。规则(花费、上限、血量、奖励)在 pkg/sect，
// 这里只管把仙盟、成员与掌门的宗门存档在同一个事务里改对。加锁顺序固定为宗门存档、仙盟、成员，同时发生的操作不会互相等待。
// 仙盟只发宗门资源与丹药，不发游戏币。

// sectGameKey 是问道的存档标识(与 pkg/wendao.SaveKey 一致)：仙盟的花费与奖励记在掌门存档里的宗门上。
const sectGameKey = "wendao"

const (
	SectAllianceRoleLeader = "leader"
	SectAllianceRoleMember = "member"
)

var (
	// ErrSectAllianceJoined 表示已经在一个仙盟里了。
	ErrSectAllianceJoined = errors.New("already in a sect alliance")
	// ErrSectAllianceNotMember 表示不在仙盟里，或者要操作的成员不在同一个仙盟。
	ErrSectAllianceNotMember = errors.New("not a member of this sect alliance")
	// ErrSectAllianceNotLeader 表示只有盟主能这样做。
	ErrSectAllianceNotLeader = errors.New("only the alliance leader can do this")
	// ErrSectAllianceFull 表示仙盟满员了。
	ErrSectAllianceFull = errors.New("sect alliance is full")
	// ErrSectAllianceName 表示盟名已经有人用了。
	ErrSectAllianceName = errors.New("sect alliance name is taken")
	// ErrSectAllianceFunds 表示盟资不够或者已经满级。
	ErrSectAllianceFunds = errors.New("not enough alliance funds")
	// ErrSectAllianceAttacked 表示今天已经讨伐过，或者本周的 Boss 已经被击杀。
	ErrSectAllianceAttacked = errors.New("already attacked the boss today")
	// ErrSectAllianceNothing 表示没有待领的奖励。
	ErrSectAllianceNothing = errors.New("no alliance rewards to claim")
)

// SectAlliance 是一个仙盟。Week 是周 Boss 所在的周(例如 2026-W44)，换周时按上周是否击杀决定新 Boss 的等级、回满血、重置
// 阶段位图并快照本周轮换的首领机制(BossKind)。
type SectAlliance struct {
	Id              int    `json:"id" gorm:"index:idx_sect_alliance_rank,priority:3"`
	Name            string `json:"name" gorm:"type:varchar(64);uniqueIndex"`
	LeaderId        int    `json:"leader_id" gorm:"index"`
	Level           int    `json:"level" gorm:"index;index:idx_sect_alliance_rank,priority:1,sort:desc;not null;default:1"`
	Funds           int64  `json:"funds" gorm:"type:bigint;not null;default:0"`
	Members         int    `json:"members" gorm:"index:idx_sect_alliance_rank,priority:2,sort:desc;not null;default:0"`
	Notice          string `json:"notice" gorm:"type:varchar(255)"`
	Week            string `json:"week" gorm:"type:varchar(10)"`
	BossKind        string `json:"boss_kind" gorm:"type:varchar(32)"`
	BossLevel       int    `json:"boss_level" gorm:"not null;default:1"`
	BossHp          int64  `json:"boss_hp" gorm:"type:bigint;not null;default:0"`
	BossMaxHp       int64  `json:"boss_max_hp" gorm:"type:bigint;not null;default:0"`
	BossStageMask   int    `json:"boss_stage_mask" gorm:"not null;default:0"`
	BossLog         string `json:"-" gorm:"type:text"`
	BountyState     string `json:"-" gorm:"type:text"`
	BanquetState    string `json:"-" gorm:"type:text"`
	WishState       string `json:"-" gorm:"type:text"`
	GiftState       string `json:"-" gorm:"type:text"`
	MentorState     string `json:"-" gorm:"type:text"`
	AstrolabeWeek   string `json:"-" gorm:"type:varchar(10)"`
	AstrolabePoints int    `json:"-" gorm:"not null;default:0"`
	BossKills       int    `json:"boss_kills" gorm:"not null;default:0"`
	CreatedAt       int64  `json:"created_at" gorm:"bigint"`
	UpdatedAt       int64  `json:"updated_at" gorm:"bigint"`

	// BossStages 按周保存达成每一档时的首领等级与奖励，不对外暴露内部结算数据。
	BossStages allianceStageWeeks `json:"-" gorm:"type:text"`
}

// 同一周的首领等级固定。快照同时保留规则回调给出的数额，领取无需重新传入当时的奖励规则。
type allianceStageReward struct {
	Level int `json:"level"`
	Stone int `json:"stone"`
	Rep   int `json:"rep"`
	Pills int `json:"pills"`
}

type allianceStageWeek struct {
	Attackers int                    `json:"attackers"` // 在籍且成员行仍停留在这一周的参战人数
	Mask      int                    `json:"mask"`      // 换周时归档，当前周以 BossStageMask 为准
	Rewards   [3]allianceStageReward `json:"rewards"`
}

// 每名成员至多挂在一个周次。最后一人换周或离盟时回收旧快照，长期未登录也不会丢失待领奖励。
type allianceStageWeeks map[string]*allianceStageWeek

func (weeks allianceStageWeeks) Value() (driver.Value, error) {
	if weeks == nil {
		return nil, nil
	}
	data, err := common.Marshal(weeks)
	return string(data), err
}

func (weeks *allianceStageWeeks) Scan(value any) error {
	*weeks = nil
	switch data := value.(type) {
	case nil:
		return nil
	case []byte:
		return common.Unmarshal(data, weeks)
	case string:
		return common.UnmarshalJsonStr(data, weeks)
	default:
		return fmt.Errorf("invalid alliance stage snapshots: %T", value)
	}
}

// SectAllianceMember 是仙盟的一名成员(一位掌门只能在一个仙盟里)。WeekDamage 是本周对 Boss 造成的伤害，WeekAttacks 是本周
// 讨伐次数，WeekStageMask/WeekPersonalMask 记本周已记入待领的全盟阶段与个人周目标位图，AttackDay 是最近一次讨伐的日期；
// Pending* 是讨伐、阶段、个人目标与击杀攒下、还没领进宗门的奖励。
type SectAllianceMember struct {
	UserId           int    `json:"user_id" gorm:"primaryKey;autoIncrement:false"`
	AllianceId       int    `json:"alliance_id" gorm:"index;index:idx_sect_member_rank,priority:1"`
	Role             string `json:"role" gorm:"type:varchar(16)"`
	Contribution     int64  `json:"contribution" gorm:"index:idx_sect_member_rank,priority:2,sort:desc;type:bigint;not null;default:0"`
	Week             string `json:"week" gorm:"type:varchar(10)"`
	WeekDamage       int64  `json:"week_damage" gorm:"type:bigint;not null;default:0"`
	WeekAttacks      int    `json:"week_attacks" gorm:"not null;default:0"`
	WeekStageMask    int    `json:"week_stage_mask" gorm:"not null;default:0"`
	WeekPersonalMask int    `json:"week_personal_mask" gorm:"not null;default:0"`
	AttackDay        string `json:"attack_day" gorm:"type:varchar(10)"`
	PendingStone     int    `json:"pending_stone" gorm:"not null;default:0"`
	PendingRep       int    `json:"pending_rep" gorm:"not null;default:0"`
	PendingPills     int    `json:"pending_pills" gorm:"not null;default:0"`
	JoinedAt         int64  `json:"joined_at" gorm:"bigint;index:idx_sect_member_rank,priority:3"`
}

// SectAllianceBoss 是周 Boss 的规则：hp 按 Boss 等级与仙盟人数给出血量，kill 是击杀奖励，Kind/Stage*/Personal* 提供周机制
// 快照、全盟阶段目标与个人周目标规则。未提供 Stage*/Personal* 时退回仅按击杀发奖的最小行为。
type SectAllianceBoss struct {
	Hp             func(level int, members int) int64
	Kill           func(level int) (stone int, rep int, pills int)
	Kind           func(week string) string
	StageMask      func(hp int64, maxHp int64) int
	StageReward    func(level int, stageBit int) (stone int, rep int, pills int)
	PersonalMask   func(attacks int) int
	PersonalReward func(level int, goalBit int) (stone int, rep int, pills int)
}

var allianceGoalBits = [...]int{1 << 0, 1 << 1, 1 << 2}

func (b SectAllianceBoss) kindFor(week string) string {
	if b.Kind != nil {
		return b.Kind(week)
	}
	return ""
}

func (b SectAllianceBoss) stageMaskFor(hp int64, maxHp int64) int {
	if b.StageMask != nil {
		return b.StageMask(hp, maxHp)
	}
	if hp <= 0 {
		return 1 << 2
	}
	return 0
}

func (b SectAllianceBoss) stageRewardFor(level int, bit int) (int, int, int) {
	if b.StageReward != nil {
		return b.StageReward(level, bit)
	}
	if bit == 1<<2 && b.Kill != nil {
		return b.Kill(level)
	}
	return 0, 0, 0
}

func (b SectAllianceBoss) personalMaskFor(attacks int) int {
	if b.PersonalMask != nil {
		return b.PersonalMask(attacks)
	}
	return 0
}

func (b SectAllianceBoss) personalRewardFor(level int, bit int) (int, int, int) {
	if b.PersonalReward != nil {
		return b.PersonalReward(level, bit)
	}
	return 0, 0, 0
}

// SectAllianceCarry 是掌门存档里带进新仙盟的同周资格，防止退盟换盟重复讨伐或重复领取阶段、击杀与个人目标奖励。
type SectAllianceCarry struct {
	AttackDay    string
	Attacks      int
	StageMask    int
	PersonalMask int
}

// SectAllianceTime 是取得本次操作所需的锁后，从同一时刻得到的时间戳、记账日和 ISO 周。
type SectAllianceTime struct {
	Now  int64
	Day  string
	Week string
}

func fixedSectAlliancePeriod(day, week string) func() SectAllianceTime {
	return func() SectAllianceTime {
		return SectAllianceTime{Now: common.GetTimestamp(), Day: day, Week: week}
	}
}

// 旧盟没有在籍参战人数。战报包含已离盟的人，不能直接用贡献人数替代。
// 只在首次使用旧周数据时按仙盟和周次计数，不锁定或加载成员列表。
func (a *SectAlliance) restoreStageWeek(tx *gorm.DB) error {
	var attackers int64
	if err := tx.Model(&SectAllianceMember{}).
		Where("alliance_id = ? AND week = ? AND week_damage > 0", a.Id, a.Week).
		Select("COUNT(*)").Find(&attackers).Error; err != nil {
		return err
	}
	if a.BossStages == nil {
		a.BossStages = make(allianceStageWeeks)
	}
	a.BossStages[a.Week] = &allianceStageWeek{Attackers: int(attackers)}
	return nil
}

// 旧盟升级后可能直接由入盟、捐献或互助触发换周，不能等到首次讨伐才补齐旧周数据。
// 返回本次换周确实需要写回的列。同周入盟、捐献、互助不回写首领快照。
func (a *SectAlliance) rollWeekTx(tx *gorm.DB, week string, boss SectAllianceBoss) ([]string, error) {
	if week > a.Week && a.BossStageMask != 0 && a.BossStages[a.Week] == nil {
		if err := a.restoreStageWeek(tx); err != nil {
			return nil, err
		}
	}
	oldWeek, oldKind := a.Week, a.BossKind
	if err := a.rollWeek(week, boss); err != nil {
		return nil, err
	}
	if a.Week != oldWeek {
		return []string{"week", "boss_kind", "boss_level", "boss_hp", "boss_max_hp", "boss_stage_mask",
			"boss_stages", "boss_log", "bounty_state"}, nil
	}
	if a.BossKind != oldKind {
		return []string{"boss_kind"}, nil
	}
	return nil, nil
}

// NextBossLevel 供换周预览与实际结算共用，避免旧档最高等级击杀后回绕。
func (a *SectAlliance) NextBossLevel() int {
	level := max(a.BossLevel, 1)
	if a.Week != "" && a.BossHp <= 0 && level < math.MaxInt {
		level++
	}
	return level
}

// rollWeek 在换周时重置周 Boss：上周击杀了就升一级，血量按现在的人数回满，重置阶段位图并快照本周机制。
func (a *SectAlliance) rollWeek(week string, boss SectAllianceBoss) error {
	if week < a.Week {
		return wendao.ErrStaleState
	}
	if a.Week == week {
		if a.BossKind == "" {
			a.BossKind = boss.kindFor(week)
		}
		return nil
	}
	if a.BossStages == nil {
		a.BossStages = make(allianceStageWeeks)
	}
	if prev := a.BossStages[a.Week]; prev != nil && prev.Attackers > 0 && a.BossStageMask != 0 {
		prev.Mask = a.BossStageMask
		// 旧档位缺快照时必须在首领升级之前固化旧等级的金额。
		for i, bit := range allianceGoalBits {
			if prev.Mask&bit != 0 && prev.Rewards[i].Level == 0 {
				cost, pills := wendao.AllianceStageReward(a.BossLevel, bit)
				prev.Rewards[i] = allianceStageReward{Level: a.BossLevel, Stone: cost.Stone, Rep: cost.Rep, Pills: pills}
			}
		}
	} else {
		delete(a.BossStages, a.Week)
	}
	a.BossLevel = a.NextBossLevel()
	a.BossStages[week] = &allianceStageWeek{}
	a.Week = week
	a.BossKind = boss.kindFor(week)
	a.BossMaxHp = boss.Hp(a.BossLevel, a.Members)
	a.BossHp = a.BossMaxHp
	a.BossStageMask = 0
	a.BossLog = ""
	a.BountyState = ""
	return nil
}

// WeeklyBounties 读取旧行或尚未换周的仙盟时展示空进度。损坏的数据不能用于发奖。
func (a *SectAlliance) WeeklyBounties(week string) wendao.AllianceBountyState {
	if a.Week != week || a.BountyState == "" {
		return wendao.AllianceBountyState{}
	}
	// 直接解到定长数组会静默补零或截断。先检查三档是否齐全，拒绝 null 和溢出计数。
	var raw struct {
		Progress     []*int `json:"progress"`
		Contributors []int  `json:"contributors"`
	}
	if err := common.UnmarshalJsonStr(a.BountyState, &raw); err != nil {
		common.SysError(fmt.Sprintf("alliance %d weekly bounties: %v", a.Id, err))
		return wendao.AllianceBountyState{}
	}
	if len(raw.Progress) != wendao.AllianceBountyCount || len(raw.Contributors) == 0 {
		return wendao.AllianceBountyState{}
	}
	var state wendao.AllianceBountyState
	total := 0
	for i, count := range raw.Progress {
		if count == nil || *count < 0 || *count >= math.MaxInt-total {
			return wendao.AllianceBountyState{}
		}
		state.Progress[i] = *count
		total += *count
	}
	if len(raw.Contributors) > total {
		return wendao.AllianceBountyState{}
	}
	seen := make(map[int]bool, len(raw.Contributors))
	for _, id := range raw.Contributors {
		if id <= 0 || seen[id] {
			return wendao.AllianceBountyState{}
		}
		seen[id] = true
	}
	state.Contributors = raw.Contributors
	return state
}

// 已持有仙盟锁，进度随原有 saveAlliance 写回。
func (a *SectAlliance) recordBounty(index, userID int) error {
	state := a.WeeklyBounties(a.Week)
	state.Record(index, userID)
	data, err := common.Marshal(state)
	if err != nil {
		return err
	}
	a.BountyState = string(data)
	return nil
}

// WeeklyBossLog 旧表或损坏的战报回退到本周在籍成员汇总。解析错误仅用于告警，
// 不使用反序列化失败时可能已部分填入的字段。
func (a *SectAlliance) WeeklyBossLog(week string, members []SectAllianceMember) (wendao.AllianceBossLog, error) {
	if week != a.Week {
		return wendao.AllianceBossLog{}, nil
	}
	if a.BossLog != "" {
		var log wendao.AllianceBossLog
		if err := common.UnmarshalJsonStr(a.BossLog, &log); err != nil {
			return a.legacyBossLog(members), err
		}
		if log.Valid() {
			log.TrimEntries()
			return log, nil
		}
	}
	return a.legacyBossLog(members), nil
}

// 换盟带来的 WeekAttacks 不伴随 WeekDamage，不能算作新盟的笔画。
func (a *SectAlliance) legacyBossLog(members []SectAllianceMember) wendao.AllianceBossLog {
	var log wendao.AllianceBossLog
	for _, m := range members {
		if m.AllianceId == a.Id && m.Week == a.Week && m.WeekDamage > 0 && m.WeekAttacks > 0 {
			// 战报规则保留 MaxInt 作为无效值。
			log.Strokes += min(m.WeekAttacks, math.MaxInt-1-log.Strokes)
			log.ContributorIDs = append(log.ContributorIDs, m.UserId)
		}
	}
	return log
}

// 新周直接使用仙盟行上的在籍参战人数，战报中的贡献者还包括已离盟的人。
// 仅在旧表首次补齐人数或战报损坏时做一次无锁读取，已持有仙盟锁，无需锁住其他成员。
func (a *SectAlliance) bossLogForUpdate(tx *gorm.DB) (wendao.AllianceBossLog, error) {
	log, err := a.WeeklyBossLog(a.Week, nil)
	if err != nil {
		common.SysError(fmt.Sprintf("alliance %d weekly boss log: %v", a.Id, err))
	}
	state := a.BossStages[a.Week]
	if log.Strokes > 0 {
		if state == nil {
			return log, a.restoreStageWeek(tx)
		}
		return log, nil
	}
	if state != nil && state.Attackers == 0 && a.BossLog == "" {
		return log, nil
	}
	var members []SectAllianceMember
	if err := tx.Select("user_id", "alliance_id", "week", "week_damage", "week_attacks").
		Where("alliance_id = ? AND week = ? AND week_damage > 0", a.Id, a.Week).
		Order("user_id asc").Find(&members).Error; err != nil {
		return wendao.AllianceBossLog{}, err
	}
	if a.BossStages == nil {
		a.BossStages = make(allianceStageWeeks)
	}
	if state == nil {
		state = &allianceStageWeek{}
		a.BossStages[a.Week] = state
	}
	state.Attackers = len(members)
	return a.legacyBossLog(members), nil
}

func (a *SectAlliance) setBossLog(log wendao.AllianceBossLog) error {
	data, err := common.Marshal(log)
	if err != nil {
		return err
	}
	a.BossLog = string(data)
	return nil
}

func (m *SectAllianceMember) rollWeek(week string) error {
	if week < m.Week {
		return wendao.ErrStaleState
	}
	if week > m.Week {
		m.Week, m.WeekDamage, m.WeekAttacks, m.WeekStageMask, m.WeekPersonalMask = week, 0, 0, 0, 0
	}
	return nil
}

// 只更新本次操作的列。显式 Select 也会写入零值（例如清空待领奖励或首领血量）。
func saveAlliance(tx *gorm.DB, a *SectAlliance, columns ...string) error {
	a.UpdatedAt = common.GetTimestamp()
	return tx.Model(&SectAlliance{}).Where("id = ?", a.Id).
		Select(append(columns, "updated_at")).Updates(a).Error
}

func saveAllianceMember(tx *gorm.DB, m *SectAllianceMember, column string, more ...string) error {
	return tx.Model(&SectAllianceMember{}).Where("user_id = ? AND alliance_id = ?", m.UserId, m.AllianceId).
		Select(append(more, column)).Updates(m).Error
}

func lockAlliance(tx *gorm.DB, id int) (*SectAlliance, error) {
	var a SectAlliance
	if err := lockForUpdate(tx).Where("id = ?", id).First(&a).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, ErrSectAllianceNotMember
		}
		return nil, err
	}
	return &a, nil
}

func lockAllianceMember(tx *gorm.DB, userId int) (*SectAllianceMember, error) {
	var m SectAllianceMember
	row := lockForUpdate(tx).Where("user_id = ?", userId).Limit(1).Find(&m)
	if row.Error != nil {
		return nil, row.Error
	}
	if row.RowsAffected == 0 {
		return nil, ErrSectAllianceNotMember
	}
	return &m, nil
}

// allianceOf 读出玩家所在的仙盟 id(不加锁)，不在仙盟里时返回 ErrSectAllianceNotMember。
func allianceOf(tx *gorm.DB, userId int) (int, error) {
	var member SectAllianceMember
	row := tx.Select("alliance_id").Where("user_id = ?", userId).Limit(1).Find(&member)
	if row.Error != nil {
		return 0, row.Error
	}
	if row.RowsAffected == 0 {
		return 0, ErrSectAllianceNotMember
	}
	return member.AllianceId, nil
}

// 建盟、入盟与离盟都先锁本人存档，锁内查归属不依赖 MySQL 的 clientFoundRows。
// ON DUPLICATE KEY UPDATE 的空更新也可能报告一行，不能据此增加人数。
func requireNoSectAlliance(tx *gorm.DB, userId int) error {
	_, err := allianceOf(tx, userId)
	if errors.Is(err, ErrSectAllianceNotMember) {
		return nil
	}
	if err != nil {
		return err
	}
	return ErrSectAllianceJoined
}

// GetSectAllianceOf 返回玩家所在的仙盟与自己的成员行，不在仙盟里时都为 nil。
func GetSectAllianceOf(userId int) (*SectAlliance, *SectAllianceMember, error) {
	return getSectAllianceOfTx(DB, userId)
}

func getSectAllianceOfTx(tx *gorm.DB, userId int) (*SectAlliance, *SectAllianceMember, error) {
	var member SectAllianceMember
	row := tx.Where("user_id = ?", userId).Limit(1).Find(&member)
	if row.Error != nil || row.RowsAffected == 0 {
		return nil, nil, row.Error
	}
	var alliance SectAlliance
	row = tx.Where("id = ?", member.AllianceId).Limit(1).Find(&alliance)
	if row.Error != nil || row.RowsAffected == 0 {
		return nil, nil, row.Error
	}
	alliance.previewStages(&member)
	return &alliance, &member, nil
}

// GetSectAllianceLevel 返回玩家所在仙盟的等级，不在仙盟里为 0。
func GetSectAllianceLevel(userId int) (int, error) {
	return getSectAllianceLevelTx(DB, userId)
}

func getSectAllianceLevelTx(tx *gorm.DB, userId int) (int, error) {
	// 从成员主键关联仙盟主键，只取等级。成员查询失败时直接返回原始错误，避免子查询生成空 SQL。
	var level int
	err := tx.Model(&SectAllianceMember{}).Select("sect_alliances.level").
		Joins("JOIN sect_alliances ON sect_alliances.id = sect_alliance_members.alliance_id").
		Where("sect_alliance_members.user_id = ?", userId).Limit(1).Find(&level).Error
	return level, err
}

// ListSectAlliances 返回等级最高、人数最多的 limit 个仙盟。
func ListSectAlliances(limit int) ([]SectAlliance, error) {
	var rows []SectAlliance
	err := DB.Order("level desc").Order("members desc").Order("id asc").Limit(limit).Find(&rows).Error
	return rows, err
}

// ListSectAllianceMembers 返回仙盟的成员，贡献高的在前。
func ListSectAllianceMembers(allianceId int) ([]SectAllianceMember, error) {
	var alliance SectAlliance
	row := DB.Select("id", "week", "boss_level", "boss_stage_mask", "boss_stages").
		Where("id = ?", allianceId).Limit(1).Find(&alliance)
	if row.Error != nil || row.RowsAffected == 0 {
		return nil, row.Error
	}
	return alliance.ListMembers()
}

// ListMembers 按当前仙盟快照投影待领奖励，不写回成员行。
func (a *SectAlliance) ListMembers() ([]SectAllianceMember, error) {
	var rows []SectAllianceMember
	if err := DB.Where("alliance_id = ?", a.Id).Order("contribution desc").Order("joined_at asc").Find(&rows).Error; err != nil {
		return nil, err
	}
	for i := range rows {
		a.previewStages(&rows[i])
	}
	return rows, nil
}

// CreateSectAlliance 建一个仙盟，建盟的掌门当盟主。pay 从宗门存档里扣掉建盟的花费并返回掌门的本周周首领延续资格(与建盟在同一个事务里)。
func CreateSectAlliance(userId int, name string, week string, boss SectAllianceBoss, pay func(data string) (string, SectAllianceCarry, error)) (*SectAlliance, error) {
	return CreateSectAllianceWithClock(userId, name, fixedSectAlliancePeriod("", week), boss,
		func(data string, _ SectAllianceTime) (string, SectAllianceCarry, error) { return pay(data) })
}

// CreateSectAllianceWithClock 锁住存档后确定建盟时间，扣费与首领资格使用同一周次。
func CreateSectAllianceWithClock(userId int, name string, clock func() SectAllianceTime, boss SectAllianceBoss,
	pay func(data string, at SectAllianceTime) (string, SectAllianceCarry, error)) (*SectAlliance, error) {
	alliance := &SectAlliance{Name: name, LeaderId: userId, Level: 1, Members: 1, BossLevel: 1}
	err := DB.Transaction(func(tx *gorm.DB) error {
		var at SectAllianceTime
		var carry SectAllianceCarry
		if _, err := updateGameSaveTx(tx, userId, sectGameKey, func(data string) (string, error) {
			if err := requireNoSectAlliance(tx, userId); err != nil {
				return "", err
			}
			at = clock()
			updated, c, err := pay(data, at)
			carry = c
			return updated, err
		}); err != nil {
			return err
		}
		alliance.CreatedAt, alliance.UpdatedAt = at.Now, at.Now
		if err := alliance.rollWeek(at.Week, boss); err != nil {
			return err
		}
		var taken int64
		if err := tx.Model(&SectAlliance{}).Where("name = ?", name).Count(&taken).Error; err != nil {
			return err
		}
		if taken > 0 {
			return ErrSectAllianceName
		}
		if err := tx.Create(alliance).Error; err != nil {
			return err
		}
		member := &SectAllianceMember{
			UserId: userId, AllianceId: alliance.Id, Role: SectAllianceRoleLeader, Week: at.Week,
			AttackDay: carry.AttackDay, WeekAttacks: carry.Attacks, WeekStageMask: carry.StageMask,
			WeekPersonalMask: carry.PersonalMask, JoinedAt: at.Now,
		}
		if err := tx.Create(member).Error; err != nil {
			return err
		}
		return nil
	})
	if err != nil {
		if !errors.Is(err, ErrSectAllianceName) && !errors.Is(err, ErrSectAllianceJoined) {
			var taken int64
			if DB.Model(&SectAlliance{}).Where("name = ?", name).Count(&taken).Error == nil && taken > 0 {
				return nil, ErrSectAllianceName
			}
		}
		return nil, err
	}
	return alliance, nil
}

// JoinSectAlliance 加入一个仙盟(不用审批)，满员时返回 ErrSectAllianceFull。readCarry 在锁住掌门存档后校验开宗状态并读出本周
// 延续资格(保持 存档 → 仙盟 → 成员 的加锁顺序)，防止换盟重复讨伐或重复领奖。
func JoinSectAlliance(userId int, allianceId int, week string, boss SectAllianceBoss, capOf func(level int) int,
	readCarry func(data string) (SectAllianceCarry, error)) error {
	var readWeek func(string, string) (SectAllianceCarry, error)
	if readCarry != nil {
		readWeek = func(data string, _ string) (SectAllianceCarry, error) { return readCarry(data) }
	}
	return JoinSectAllianceWithClock(userId, allianceId, fixedSectAlliancePeriod("", week), boss, capOf, readWeek)
}

// JoinSectAllianceWithClock 按存档、仙盟的顺序加锁，等两把锁都拿到后再读取本周资格。
func JoinSectAllianceWithClock(userId int, allianceId int, clock func() SectAllianceTime, boss SectAllianceBoss, capOf func(level int) int,
	readCarry func(data string, week string) (SectAllianceCarry, error)) error {
	return DB.Transaction(func(tx *gorm.DB) error {
		save, err := lockGameSaveTx(tx, userId, sectGameKey)
		if err != nil {
			return err
		}
		if err := requireNoSectAlliance(tx, userId); err != nil {
			return err
		}
		alliance, err := lockAlliance(tx, allianceId)
		if err != nil {
			return err
		}
		at := clock()
		weekColumns, err := alliance.rollWeekTx(tx, at.Week, boss)
		if err != nil {
			return err
		}
		var carry SectAllianceCarry
		if readCarry != nil {
			carry, err = readCarry(save.Data, at.Week)
			if err != nil {
				return err
			}
		}
		if alliance.Members >= capOf(alliance.Level) {
			return ErrSectAllianceFull
		}
		member := &SectAllianceMember{
			UserId: userId, AllianceId: allianceId, Role: SectAllianceRoleMember, Week: at.Week,
			AttackDay: carry.AttackDay, WeekAttacks: carry.Attacks, WeekStageMask: carry.StageMask,
			WeekPersonalMask: carry.PersonalMask, JoinedAt: at.Now,
		}
		if err := tx.Create(member).Error; err != nil {
			return err
		}
		alliance.Members++
		return saveAlliance(tx, alliance, append(weekColumns, "members")...)
	})
}

// LeaveSectAlliance 让 target 离开仙盟：userId 等于 target 时是自己退盟，否则是盟主把 target 请出仙盟。盟主自己退盟时盟主之位交给
// 贡献最高的成员；最后一人离开时仙盟解散。没领的奖励随成员行一起作废；syncSave 把本周已用资格写回 target 的存档。
func LeaveSectAlliance(userId, target int, expectedAllianceID uint, syncSave func(data string, m *SectAllianceMember) (string, error)) error {
	return DB.Transaction(func(tx *gorm.DB) error {
		save, err := lockGameSaveTx(tx, target, sectGameKey)
		if err != nil {
			return err
		}
		allianceId, err := allianceOf(tx, target)
		if err != nil {
			return err
		}
		alliance, err := lockAlliance(tx, allianceId)
		if err != nil {
			return err
		}
		if expectedAllianceID > 0 && expectedAllianceID != uint(alliance.Id) {
			return wendao.ErrStaleState
		}
		if userId != target && alliance.LeaderId != userId {
			return ErrSectAllianceNotLeader
		}
		member, err := lockAllianceMember(tx, target)
		if err != nil {
			return err
		}
		if member.AllianceId != allianceId {
			return ErrSectAllianceNotMember
		}
		columns := []string{"members"}
		if alliance.Members > 1 && member.Week == alliance.Week && member.WeekDamage > 0 {
			columns = append(columns, "boss_log")
			log, err := alliance.bossLogForUpdate(tx)
			if err != nil {
				return err
			}
			if err := alliance.setBossLog(log); err != nil {
				return err
			}
		}
		// 离盟仍放弃待领余额，但已达成的阶段资格必须随存档带入新盟。
		if err := alliance.accrueStages(member, nil); err != nil {
			return err
		}
		if member.WeekDamage > 0 && alliance.BossStages[member.Week] != nil {
			alliance.removeAttacker(member)
			columns = append(columns, "boss_stages")
		}
		removed := tx.Where("user_id = ? AND alliance_id = ?", target, allianceId).Delete(&SectAllianceMember{})
		if removed.Error != nil {
			return removed.Error
		}
		if removed.RowsAffected != 1 {
			return ErrSectAllianceNotMember
		}
		alliance.Members--
		if alliance.Members <= 0 {
			if err := tx.Where("id = ?", allianceId).Delete(&SectAlliance{}).Error; err != nil {
				return err
			}
		} else {
			// 离盟时撤下本人的签，释放榜位。已经给别人的助力和个人当日限次均保留。
			if alliance.WishState != "" {
				state := wendao.ReadAllianceWish(alliance.WishState, "")
				if state.Find(target) != nil {
					state.Wishes = slices.DeleteFunc(state.Wishes, func(w wendao.AllianceWish) bool { return w.UserId == target })
					if err := alliance.saveWishes(tx, state); err != nil {
						return err
					}
				}
			}
			// 撤下离盟者的心法帖，重返同盟也不会恢复；已入账回礼和个人限次保留。
			if alliance.MentorState != "" {
				state := wendao.ReadAllianceMentor(alliance.MentorState, "")
				before := len(state.Posts)
				state.Posts = slices.DeleteFunc(state.Posts, func(p wendao.AllianceMentorEntry) bool { return p.UserID == target })
				if len(state.Posts) != before {
					if err := alliance.saveMentorWall(tx, state); err != nil {
						return err
					}
				}
			}
			if alliance.LeaderId == target {
				var next SectAllianceMember
				row := lockForUpdate(tx).Where("alliance_id = ?", allianceId).
					Order("contribution DESC, joined_at ASC, user_id ASC").Limit(1).Find(&next)
				if row.Error != nil {
					return row.Error
				}
				if row.RowsAffected == 0 {
					return ErrSectAllianceNotMember
				}
				promoted := tx.Model(&SectAllianceMember{}).
					Where("alliance_id = ? AND user_id = ?", allianceId, next.UserId).
					Update("role", SectAllianceRoleLeader)
				if promoted.Error != nil {
					return promoted.Error
				}
				if promoted.RowsAffected != 1 {
					return ErrSectAllianceNotMember
				}
				alliance.LeaderId = next.UserId
				columns = append(columns, "leader_id")
			}
			if err := saveAlliance(tx, alliance, columns...); err != nil {
				return err
			}
		}
		if syncSave != nil {
			updated, err := syncSave(save.Data, member)
			if err != nil {
				return err
			}
			if updated != save.Data {
				return writeGameSaveTx(tx, save, updated)
			}
		}
		return nil
	})
}

// lockAllianceAction 统一按掌门存档、仙盟、成员的顺序加锁，锁定后再次确认归属。
func lockAllianceAction(tx *gorm.DB, userId int) (*GameSave, *SectAlliance, *SectAllianceMember, error) {
	save, err := lockGameSaveTx(tx, userId, sectGameKey)
	if err != nil {
		return nil, nil, nil, err
	}
	allianceId, err := allianceOf(tx, userId)
	if err != nil {
		return nil, nil, nil, err
	}
	alliance, err := lockAlliance(tx, allianceId)
	if err != nil {
		return nil, nil, nil, err
	}
	member, err := lockAllianceMember(tx, userId)
	if err != nil {
		return nil, nil, nil, err
	}
	if member.AllianceId != allianceId {
		return nil, nil, nil, ErrSectAllianceNotMember
	}
	return save, alliance, member, nil
}

// 盟资与贡献沿用相同的余额上限。先拒绝负余额，再计算余量，避免减法本身溢出。
func canCreditAllianceBalance(balance, delta int64) bool {
	return balance >= 0 && delta >= 0 && delta < common.MaxQuota-balance
}

// DonateSectAlliance 把宗门的资源捐给仙盟：pay 从宗门存档里扣掉资源并返回折成的盟资，盟资与成员的贡献在同一个事务里增加。
func DonateSectAlliance(userId int, clock func() SectAllianceTime, boss SectAllianceBoss,
	pay func(data string, at SectAllianceTime) (string, int64, error)) (*SectAlliance, error) {
	var alliance *SectAlliance
	err := DB.Transaction(func(tx *gorm.DB) error {
		var save *GameSave
		var member *SectAllianceMember
		var err error
		save, alliance, member, err = lockAllianceAction(tx, userId)
		if err != nil {
			return err
		}
		at := clock()
		updated, funds, err := pay(save.Data, at)
		if err != nil {
			return err
		}
		weekColumns, err := alliance.rollWeekTx(tx, at.Week, boss)
		if err != nil {
			return err
		}
		if funds == 0 || !canCreditAllianceBalance(alliance.Funds, funds) || !canCreditAllianceBalance(member.Contribution, funds) {
			return ErrSectAllianceFunds
		}
		alliance.Funds += funds
		member.Contribution += funds
		if err := alliance.recordBounty(wendao.AllianceBountyDonate, userId); err != nil {
			return err
		}
		if err := writeGameSaveTx(tx, save, updated); err != nil {
			return err
		}
		if err := saveAllianceMember(tx, member, "contribution"); err != nil {
			return err
		}
		return saveAlliance(tx, alliance, append(weekColumns, "funds", "bounty_state")...)
	})
	return alliance, err
}

// AssistSectAlliance 同门灵气互助：锁住掌门存档、仙盟和双方成员后，同一时刻结算每日额度和每周悬赏。
func AssistSectAlliance(userId int, targetUserId int, funds int64, contrib int64, clock func() SectAllianceTime, boss SectAllianceBoss,
	updateSave func(data string, at SectAllianceTime) (string, error)) (*SectAlliance, error) {
	if targetUserId <= 0 || targetUserId == userId {
		return nil, ErrSectAllianceNotMember
	}
	var alliance *SectAlliance
	err := DB.Transaction(func(tx *gorm.DB) error {
		save, err := lockGameSaveTx(tx, userId, sectGameKey)
		if err != nil {
			return err
		}
		allianceId, err := allianceOf(tx, userId)
		if err != nil {
			return err
		}
		if alliance, err = lockAlliance(tx, allianceId); err != nil {
			return err
		}
		var rows []SectAllianceMember
		if err := lockForUpdate(tx).Where("alliance_id = ? AND user_id IN ?", allianceId, []int{userId, targetUserId}).Order("user_id asc").Find(&rows).Error; err != nil {
			return err
		}
		var sender *SectAllianceMember
		targetOk := false
		for i := range rows {
			if rows[i].AllianceId != allianceId {
				continue
			}
			if rows[i].UserId == userId {
				sender = &rows[i]
			}
			if rows[i].UserId == targetUserId {
				targetOk = true
			}
		}
		// 受助人事后离盟也应认出原收据。新请求在核实双方归属前不写回存档。
		at := clock()
		updated, err := updateSave(save.Data, at)
		if err != nil {
			return err
		}
		if sender == nil || !targetOk {
			return ErrSectAllianceNotMember
		}
		weekColumns, err := alliance.rollWeekTx(tx, at.Week, boss)
		if err != nil {
			return err
		}
		if !canCreditAllianceBalance(alliance.Funds, funds) || !canCreditAllianceBalance(sender.Contribution, contrib) {
			return ErrSectAllianceFunds
		}
		alliance.Funds += funds
		sender.Contribution += contrib
		if err := alliance.recordBounty(wendao.AllianceBountyAssist, userId); err != nil {
			return err
		}
		if err := writeGameSaveTx(tx, save, updated); err != nil {
			return err
		}
		if err := saveAllianceMember(tx, sender, "contribution"); err != nil {
			return err
		}
		return saveAlliance(tx, alliance, append(weekColumns, "funds", "bounty_state")...)
	})
	return alliance, err
}

// UpgradeSectAlliance 由盟主花盟资把仙盟升一级。costOf 返回 level 级升一级要的盟资，0 表示已经满级。
func UpgradeSectAlliance(userId int, expectedAllianceID, expectedLevel *int, costOf func(level int) int64) (*SectAlliance, error) {
	var alliance *SectAlliance
	err := DB.Transaction(func(tx *gorm.DB) error {
		allianceId, err := allianceOf(tx, userId)
		if err != nil {
			return err
		}
		if alliance, err = lockAlliance(tx, allianceId); err != nil {
			return err
		}
		if alliance.LeaderId != userId {
			return ErrSectAllianceNotLeader
		}
		if expectedAllianceID != nil && *expectedAllianceID != alliance.Id {
			return wendao.ErrStaleState
		}
		if expectedLevel != nil && *expectedLevel != alliance.Level {
			return wendao.ErrStaleState
		}
		cost := costOf(alliance.Level)
		if cost <= 0 || alliance.Funds < cost {
			return ErrSectAllianceFunds
		}
		alliance.Funds -= cost
		alliance.Level++
		return saveAlliance(tx, alliance, "level", "funds")
	})
	return alliance, err
}

// SetSectAllianceNotice 由盟主改仙盟公告。
func SetSectAllianceNotice(userId int, notice string) error {
	return DB.Transaction(func(tx *gorm.DB) error {
		allianceId, err := allianceOf(tx, userId)
		if err != nil {
			return err
		}
		alliance, err := lockAlliance(tx, allianceId)
		if err != nil {
			return err
		}
		if alliance.LeaderId != userId {
			return ErrSectAllianceNotLeader
		}
		alliance.Notice = notice
		return saveAlliance(tx, alliance, "notice")
	})
}

// SectAllianceAttackCtx 是锁住仙盟后交给规则层计算本次伤害的局面，含周机制、当前血量与本周已先出手的同盟人数。
type SectAllianceAttackCtx struct {
	At              SectAllianceTime
	StaleWeek       bool
	BossKind        string
	BossLevel       int
	BossHp          int64
	BossMaxHp       int64
	PriorAttackers  int
	AlreadyAttacked bool
}

// SectAllianceAttackPlan 是规则层算出的本次讨伐计划。
type SectAllianceAttackPlan struct {
	SaveData   string
	BaseDamage int64
	BonusPct   int
	Damage     int64
}

// SectAllianceAttack 是一次讨伐的结果：Damage 是实际打掉的血量(不超过剩余血量)，BonusPct 是周机制增伤百分数，
// Killed 表示这一下击杀了 Boss，StagesGained / PersonalGained 记本次新达成的全盟阶段与个人周目标。
type SectAllianceAttack struct {
	Damage         int64 `json:"damage"`
	BaseDamage     int64 `json:"base_damage"`
	BonusPct       int   `json:"bonus_pct"`
	Killed         bool  `json:"killed"`
	StagesGained   []int `json:"stages_gained,omitempty"`
	PersonalGained []int `json:"personal_gained,omitempty"`
	RewardStone    int   `json:"reward_stone"`
	RewardRep      int   `json:"reward_rep"`
	RewardPills    int   `json:"reward_pills,omitempty"`
}

// StageReward 优先使用达成时的快照，旧行与尚未达成的档位按页面对应的首领等级计算。
func (a *SectAlliance) StageReward(week string, level, bit int) (wendao.Cost, int) {
	if state := a.BossStages[week]; state != nil {
		for i, goal := range allianceGoalBits {
			if r := state.Rewards[i]; bit == goal && r.Level > 0 {
				return wendao.Cost{Stone: r.Stone, Rep: r.Rep}, r.Pills
			}
		}
	}
	return wendao.AllianceStageReward(level, bit)
}

// 讨伐、个人目标和阶段奖励共用待领余额。异常旧值不能由新奖励抵消。
func (m *SectAllianceMember) addBossReward(stone, rep, pills int) error {
	if min(m.PendingStone, m.PendingRep, m.PendingPills, stone, rep, pills) < 0 {
		return wendao.ErrStaleState
	}
	m.PendingStone += min(stone, math.MaxInt-m.PendingStone)
	m.PendingRep += min(rep, math.MaxInt-m.PendingRep)
	m.PendingPills += min(pills, math.MaxInt-m.PendingPills)
	return nil
}

// 旧行或快照损坏时只展示原余额，不展示部分补发的结果，也不影响其他成员读取页面。
func (a *SectAlliance) previewStages(m *SectAllianceMember) {
	preview := *m
	if a.accrueStages(&preview, nil) == nil {
		*m = preview
	}
}

// accrueStages 只补本人在本盟参战那一周的缺位。已落账的 Pending* 和跨盟带入的位图原样保留。
func (a *SectAlliance) accrueStages(m *SectAllianceMember, result *SectAllianceAttack) error {
	if m.AllianceId != a.Id || m.WeekDamage <= 0 {
		return nil
	}
	mask := a.BossStageMask
	if m.Week != a.Week {
		past := a.BossStages[m.Week]
		if past == nil || m.Week > a.Week {
			return nil
		}
		mask = past.Mask
	}
	missing := mask &^ m.WeekStageMask
	for i, bit := range allianceGoalBits {
		if missing&bit == 0 {
			continue
		}
		cost, pills := a.StageReward(m.Week, a.BossLevel, bit)
		if err := m.addBossReward(cost.Stone, cost.Rep, pills); err != nil {
			return err
		}
		m.WeekStageMask |= bit
		if result != nil {
			result.StagesGained = append(result.StagesGained, i+1)
		}
	}
	return nil
}

func (a *SectAlliance) removeAttacker(m *SectAllianceMember) {
	state := a.BossStages[m.Week]
	if m.WeekDamage <= 0 || state == nil {
		return
	}
	if state.Attackers > 0 {
		state.Attackers--
	}
	if state.Attackers == 0 && m.Week != a.Week {
		delete(a.BossStages, m.Week)
	}
}

// AttackSectAllianceBoss 讨伐本周的 Boss，每人每天一次。加锁顺序固定为 掌门存档 → 仙盟 → 本人成员行：
// prepare 先校验幂等收据再按周机制计算伤害，结算全盟阶段(30%/60%/击杀)与个人周目标(1/3/5 次)，并由 finish 把最新周期资格写回存档。
func AttackSectAllianceBoss(userId int, day string, week string, boss SectAllianceBoss,
	prepare func(data string, ctx SectAllianceAttackCtx) (SectAllianceAttackPlan, error),
	reward func(damage int64) (stone int, rep int),
	finish func(data string, m *SectAllianceMember) (string, error)) (*SectAllianceAttack, error) {
	return AttackSectAllianceBossWithClock(userId, fixedSectAlliancePeriod(day, week), boss, prepare, reward, finish)
}

// AttackSectAllianceBossWithClock 在存档、仙盟和成员都锁定后确定讨伐时间。
func AttackSectAllianceBossWithClock(userId int, clock func() SectAllianceTime, boss SectAllianceBoss,
	prepare func(data string, ctx SectAllianceAttackCtx) (SectAllianceAttackPlan, error),
	reward func(damage int64) (stone int, rep int),
	finish func(data string, m *SectAllianceMember) (string, error)) (*SectAllianceAttack, error) {
	result := &SectAllianceAttack{}
	err := DB.Transaction(func(tx *gorm.DB) error {
		save, alliance, member, err := lockAllianceAction(tx, userId)
		if err != nil {
			return err
		}
		at := clock()
		day, week := at.Day, at.Week
		// 别人已触发的阶段只补进余额，不能再次计作本次讨伐所得。换周前先保住原周的待领奖励。
		if err := alliance.accrueStages(member, nil); err != nil {
			return err
		}
		// 旧周也要先让 prepare 核对收据，已完成的同号请求仍然可以重放。
		weekColumns, weekErr := alliance.rollWeekTx(tx, week, boss)
		if weekErr != nil && !errors.Is(weekErr, wendao.ErrStaleState) {
			return weekErr
		}
		if weekErr == nil {
			if week > member.Week {
				alliance.removeAttacker(member)
			}
			weekErr = member.rollWeek(week)
		}
		log, err := alliance.bossLogForUpdate(tx)
		if err != nil {
			return err
		}
		state := alliance.BossStages[alliance.Week]
		prior := state.Attackers
		if member.WeekDamage > 0 && prior > 0 {
			prior--
		}
		already := member.AttackDay >= day || alliance.BossHp <= 0
		plan, err := prepare(save.Data, SectAllianceAttackCtx{
			At:              at,
			StaleWeek:       weekErr != nil,
			BossKind:        alliance.BossKind,
			BossLevel:       alliance.BossLevel,
			BossHp:          alliance.BossHp,
			BossMaxHp:       alliance.BossMaxHp,
			PriorAttackers:  prior,
			AlreadyAttacked: already,
		})
		if err != nil {
			return err
		}
		if weekErr != nil {
			return weekErr
		}
		if already {
			return ErrSectAllianceAttacked
		}
		if member.WeekDamage < 0 || member.WeekAttacks < 0 || state.Attackers < 0 || alliance.BossKills < 0 {
			return wendao.ErrStaleState
		}
		names, err := getGameDisplayNamesTx(tx, []int{userId})
		if err != nil {
			return err
		}
		result.BaseDamage = plan.BaseDamage
		result.BonusPct = plan.BonusPct
		result.Damage = min(max(plan.Damage, 1), alliance.BossHp)
		alliance.BossHp -= result.Damage
		member.AttackDay = day
		if member.WeekDamage == 0 && state.Attackers < math.MaxInt {
			state.Attackers++
		}
		member.WeekDamage += min(result.Damage, math.MaxInt64-member.WeekDamage)
		if member.WeekAttacks < math.MaxInt {
			member.WeekAttacks++
		}
		if err := alliance.recordBounty(wendao.AllianceBountyAttack, userId); err != nil {
			return err
		}
		// 从补齐旧阶段后的余额计算本次实得，避免叠加多档奖励时回执本身溢出。
		beforeStone, beforeRep, beforePills := member.PendingStone, member.PendingRep, member.PendingPills
		stone, rep := reward(result.Damage)
		if err := member.addBossReward(stone, rep, 0); err != nil {
			return err
		}

		// 个人周目标：只要本周讨伐次数达标即可入待领，不依赖全盟是否击杀。
		personalMask := boss.personalMaskFor(member.WeekAttacks)
		newPersonal := personalMask &^ member.WeekPersonalMask
		for idx, bit := range allianceGoalBits {
			if newPersonal&bit == 0 {
				continue
			}
			ps, pr, pp := boss.personalRewardFor(alliance.BossLevel, bit)
			if err := member.addBossReward(ps, pr, pp); err != nil {
				return err
			}
			member.WeekPersonalMask |= bit
			result.PersonalGained = append(result.PersonalGained, idx+1)
		}

		// 每档只在仙盟行上快照一次。其他参战者查看、领取、再次出手或离盟时各自补齐。
		reached := boss.stageMaskFor(alliance.BossHp, alliance.BossMaxHp)
		for i, bit := range allianceGoalBits {
			if reached&bit == 0 || state.Rewards[i].Level != 0 {
				continue
			}
			stone, rep, pills := boss.stageRewardFor(alliance.BossLevel, bit)
			if min(stone, rep, pills) < 0 {
				return wendao.ErrStaleState
			}
			state.Rewards[i] = allianceStageReward{Level: alliance.BossLevel, Stone: stone, Rep: rep, Pills: pills}
		}
		alliance.BossStageMask |= reached
		if err := alliance.accrueStages(member, result); err != nil {
			return err
		}
		result.RewardStone = member.PendingStone - beforeStone
		result.RewardRep = member.PendingRep - beforeRep
		result.RewardPills = member.PendingPills - beforePills
		if alliance.BossHp <= 0 {
			result.Killed = true
			if alliance.BossKills < math.MaxInt {
				alliance.BossKills++
			}
		}
		log.RecordAttack(userId, names[userId], result.Damage, at.Now, result.Killed)
		if err := alliance.setBossLog(log); err != nil {
			return err
		}
		finalData := plan.SaveData
		if finish != nil {
			if finalData, err = finish(finalData, member); err != nil {
				return err
			}
		}
		if err := writeGameSaveTx(tx, save, finalData); err != nil {
			return err
		}
		if err := saveAllianceMember(tx, member, "week", "week_damage", "week_attacks", "week_stage_mask",
			"week_personal_mask", "attack_day", "pending_stone", "pending_rep", "pending_pills"); err != nil {
			return err
		}
		return saveAlliance(tx, alliance, append(weekColumns, "boss_hp", "boss_stage_mask", "boss_kills",
			"boss_stages", "boss_log", "bounty_state")...)
	})
	if err != nil {
		return nil, err
	}
	return result, nil
}

// ClaimSectAllianceBounty 在同一事务中保存领取收据、跨盟位图、宗门资源与个人贡献。
func ClaimSectAllianceBounty(userId int, claim func(data string, alliance *SectAlliance) (string, int64, error)) error {
	return DB.Transaction(func(tx *gorm.DB) error {
		save, alliance, member, err := lockAllianceAction(tx, userId)
		if err != nil {
			return err
		}
		updated, contribution, err := claim(save.Data, alliance)
		if err != nil {
			return err
		}
		if contribution == 0 || !canCreditAllianceBalance(member.Contribution, contribution) {
			return ErrSectAllianceFunds
		}
		member.Contribution += contribution
		if err := writeGameSaveTx(tx, save, updated); err != nil {
			return err
		}
		return saveAllianceMember(tx, member, "contribution")
	})
}

// ClaimSectAllianceRewards 把攒下的讨伐、阶段、个人目标与击杀奖励领进宗门：claim 在校验幂等收据与待领数额后写进宗门存档，
// 成员的待领奖励在同一个事务里清零。
func ClaimSectAllianceRewards(userId int, claim func(data string, m *SectAllianceMember) (string, error)) error {
	return DB.Transaction(func(tx *gorm.DB) error {
		save, alliance, member, err := lockAllianceAction(tx, userId)
		if err != nil {
			return err
		}
		if min(member.PendingStone, member.PendingRep, member.PendingPills) < 0 {
			return wendao.ErrStaleState
		}
		if err := alliance.accrueStages(member, nil); err != nil {
			return err
		}
		// 先让回调识别重放收据，即使余额已清零也能返回原有的重放响应。
		updated, err := claim(save.Data, member)
		if err != nil {
			return err
		}
		if member.PendingStone == 0 && member.PendingRep == 0 && member.PendingPills == 0 {
			return ErrSectAllianceNothing
		}
		if err := writeGameSaveTx(tx, save, updated); err != nil {
			return err
		}
		member.PendingStone, member.PendingRep, member.PendingPills = 0, 0, 0
		return saveAllianceMember(tx, member, "week_stage_mask", "pending_stone", "pending_rep", "pending_pills")
	})
}

// RedeemSectAllianceVault 仙盟藏宝库兑换：严格按 掌门存档 → 仙盟 → 成员 的跨库加锁顺序（lockForUpdate），
// 在同一个事务里核验幂等收据、仙盟等级与周限购，扣减成员个人贡献并把藏宝库好物写进掌门存档。
func RedeemSectAllianceVault(userId int, redeem func(data string, allianceLevel int, contribution int64) (string, int64, error)) (*SectAlliance, *SectAllianceMember, error) {
	var alliance *SectAlliance
	var member *SectAllianceMember
	err := DB.Transaction(func(tx *gorm.DB) error {
		var save *GameSave
		var err error
		save, alliance, member, err = lockAllianceAction(tx, userId)
		if err != nil {
			return err
		}
		updated, cost, err := redeem(save.Data, alliance.Level, member.Contribution)
		if err != nil {
			return err
		}
		if cost <= 0 || member.Contribution < cost {
			return ErrSectAllianceFunds
		}
		member.Contribution -= cost
		if err := writeGameSaveTx(tx, save, updated); err != nil {
			return err
		}
		return saveAllianceMember(tx, member, "contribution")
	})
	// 重放未写库，锁内读到的仙盟与成员仍可供旧页面恢复视图。
	if err != nil && !errors.Is(err, wendao.ErrReplayed) {
		return nil, nil, err
	}
	alliance.previewStages(member)
	return alliance, member, err
}

// SectAllianceBanquetResult 使用事务内快照响应，无需重新读取整份仙盟成员列表。
type SectAllianceBanquetResult struct {
	AllianceLevel int
	AllianceId    int
	Now           int64
	Sect          *wendao.Sect
	Banquet       wendao.AllianceBanquetView
	Events        []wendao.Ev
	Replayed      bool
}

// ToastSectAllianceBanquet 入盟、退盟和被请出时都先锁本人存档，拿到锁后即可按主键只读归属。
// 只再锁定本盟一行，补领时甚至不必改写宴席。仅发宗门资源，不结算修炼或改写榜单。
func ToastSectAllianceBanquet(userId int, expectedDay, requestId, sum string, clock func() SectAllianceTime) (*SectAllianceBanquetResult, error) {
	var result SectAllianceBanquetResult
	err := DB.Transaction(func(tx *gorm.DB) error {
		row, err := lockGameSaveTx(tx, userId, sectGameKey)
		if err != nil {
			return err
		}
		id, err := allianceOf(tx, userId)
		if err != nil {
			return err
		}
		save, err := wendao.ParseSave(row.Data)
		if err != nil {
			return err
		}
		if save.Sect == nil || !save.Sect.IsFounded() {
			return wendao.ErrUnavailable
		}
		alliance, err := lockAlliance(tx.Select("id", "level", "banquet_state"), id)
		if err != nil {
			return err
		}
		at := clock()
		state := wendao.ReadAllianceBanquet(alliance.BanquetState, at.Day)
		count := state.Count
		err = save.Admit(requestId, sum, at.Now)
		if err == nil {
			if expectedDay != at.Day || state.Day != at.Day {
				return wendao.ErrStaleState
			}
			guest := wendao.BanquetGuest{UserId: userId, At: at.Now}
			if save.Sect.BanquetDay != at.Day {
				names, err := getGameDisplayNamesTx(tx, []int{userId})
				if err != nil {
					return err
				}
				guest.Name = names[userId]
			}
			result.Events, err = save.Sect.ToastAllianceBanquet(&state, alliance.Level, guest, requestId)
		}
		result.Replayed = errors.Is(err, wendao.ErrReplayed)
		if err != nil && !result.Replayed {
			return err
		}
		result.AllianceId, result.AllianceLevel = id, alliance.Level
		result.Now, result.Sect = at.Now, save.Sect
		result.Banquet = state.View(save.Sect, alliance.Level)
		if result.Replayed {
			result.Events = []wendao.Ev{}
			return nil
		}
		if state.Count != count {
			data, err := common.Marshal(state)
			if err != nil {
				return err
			}
			if err := tx.Model(alliance).Update("banquet_state", string(data)).Error; err != nil {
				return err
			}
		}
		updated, err := save.Encode()
		if err != nil {
			return err
		}
		return writeGameSaveRowTx(tx, row, updated, at.Now)
	})
	if err != nil {
		return nil, err
	}
	return &result, nil
}

// SectAllianceWishResult 只返回操作涉及的快照，避免提交后再查询整盟或重新加载存档。
type SectAllianceWishResult struct {
	AllianceId    int
	AllianceLevel int
	Now           int64
	Sect          *wendao.Sect
	Wish          wendao.AllianceWishView
	Contribution  *int64
	Events        []wendao.Ev
	Replayed      bool
}

func (a *SectAlliance) saveWishes(tx *gorm.DB, state wendao.AllianceWishState) error {
	data, err := common.Marshal(state)
	if err != nil {
		return err
	}
	return tx.Model(a).Update("wish_state", string(data)).Error
}

type sectAllianceWishAction struct {
	op           string
	kind         string
	targetUserId int
}

func PublishSectAllianceWish(userId int, expectedDay, kind, requestID, sum string, clock func() SectAllianceTime) (*SectAllianceWishResult, error) {
	return updateSectAllianceWish(userId, expectedDay, requestID, sum, clock, sectAllianceWishAction{op: "publish", kind: kind})
}

func BoostSectAllianceWish(userId, targetUserId int, expectedDay, requestID, sum string, clock func() SectAllianceTime) (*SectAllianceWishResult, error) {
	if targetUserId <= 0 || targetUserId == userId {
		return nil, ErrSectAllianceNotMember
	}
	return updateSectAllianceWish(userId, expectedDay, requestID, sum, clock, sectAllianceWishAction{op: "boost", targetUserId: targetUserId})
}

func ClaimSectAllianceWish(userId int, expectedDay, requestID, sum string, clock func() SectAllianceTime) (*SectAllianceWishResult, error) {
	return updateSectAllianceWish(userId, expectedDay, requestID, sum, clock, sectAllianceWishAction{op: "claim"})
}

// 入盟和退盟先锁本人存档，故拿锁后才查归属。只锁一行仙盟和点香所需的成员，不读取盟友存档。
func updateSectAllianceWish(userId int, expectedDay, requestID, sum string, clock func() SectAllianceTime, action sectAllianceWishAction) (*SectAllianceWishResult, error) {
	var result SectAllianceWishResult
	err := DB.Transaction(func(tx *gorm.DB) error {
		row, err := lockGameSaveTx(tx, userId, sectGameKey)
		if err != nil {
			return err
		}
		id, err := allianceOf(tx, userId)
		if err != nil {
			return err
		}
		save, err := wendao.ParseSave(row.Data)
		if err != nil {
			return err
		}
		alliance, err := lockAlliance(tx.Select("id", "level", "wish_state"), id)
		if err != nil {
			return err
		}
		var targetMember bool
		if action.op == "boost" {
			// 锁定读确保拿到最新贡献，且不会把已经离盟的目标当成本盟成员。
			var members []SectAllianceMember
			if err := lockForUpdate(tx).Select("user_id", "contribution").
				Where("alliance_id = ? AND user_id IN ?", id, []int{userId, action.targetUserId}).
				Order("user_id").Find(&members).Error; err != nil {
				return err
			}
			for i := range members {
				if members[i].UserId == userId {
					result.Contribution = &members[i].Contribution
				} else if members[i].UserId == action.targetUserId {
					targetMember = true
				}
			}
			if result.Contribution == nil {
				return ErrSectAllianceNotMember
			}
		}
		at := clock()
		state := wendao.ReadAllianceWish(alliance.WishState, at.Day)
		result.AllianceId, result.AllianceLevel = id, alliance.Level
		result.Now, result.Sect = at.Now, save.Sect
		result.Events = []wendao.Ev{}
		err = save.AdmitAllianceWish(requestID, sum, at.Now, at.Day)
		result.Replayed = errors.Is(err, wendao.ErrReplayed)
		if err != nil && !result.Replayed {
			return err
		}
		if result.Replayed {
			result.Wish = state.View(userId, save.Sect, nil)
			return nil
		}
		if expectedDay != at.Day || state.Day != at.Day {
			return wendao.ErrStaleState
		}
		switch action.op {
		case "publish":
			if err := save.Sect.PublishAllianceWish(at.Day, action.kind, userId); err != nil {
				return err
			}
			if err := state.Publish(userId, action.kind); err != nil {
				return err
			}
		case "boost":
			if !targetMember {
				return ErrSectAllianceNotMember
			}
			if err := save.Sect.BoostAllianceWish(at.Day, action.targetUserId); err != nil {
				return err
			}
			if err := state.Boost(action.targetUserId, userId); err != nil {
				return err
			}
			if !canCreditAllianceBalance(*result.Contribution, wendao.AllianceWishBoostContribution) {
				return ErrSectAllianceFunds
			}
			*result.Contribution += wendao.AllianceWishBoostContribution
			update := tx.Model(&SectAllianceMember{}).Where("user_id = ? AND alliance_id = ?", userId, id).
				Update("contribution", *result.Contribution)
			if update.Error != nil {
				return update.Error
			}
			if update.RowsAffected != 1 {
				return ErrSectAllianceNotMember
			}
			result.Events = save.Sect.ApplyAllianceWishBoostReward()
		case "claim":
			wish := state.Find(userId)
			if wish == nil || wish.Boosts != wendao.AllianceWishRequired {
				return wendao.ErrUnavailable
			}
			reward, err := save.Sect.ClaimAllianceWish(at.Day, wish.Kind)
			if err != nil {
				return err
			}
			result.Events = save.Sect.ApplyAllianceWishReward(reward)
		default:
			return wendao.ErrAction
		}
		if action.op != "claim" {
			if err := alliance.saveWishes(tx, state); err != nil {
				return err
			}
		}
		updated, err := save.Encode()
		if err != nil {
			return err
		}
		result.Wish = state.View(userId, save.Sect, nil)
		return writeGameSaveRowTx(tx, row, updated, at.Now)
	})
	if err != nil {
		return nil, err
	}
	return &result, nil
}

// SectAllianceAstrolabeResult 使用事务内快照响应，避免重新读取成员列表。贡献余额以锁内值为准，重放也不重复累加。
type SectAllianceAstrolabeResult struct {
	AllianceLevel      int
	AllianceId         int
	Now                int64
	Sect               *wendao.Sect
	Astrolabe          wendao.AllianceAstrolabeView
	Events             []wendao.Ev
	Contribution       int64
	MemberContribution int64
	Replayed           bool
}

// InfuseSectAllianceAstrolabe 每个 UTC 日注灵一次。
func InfuseSectAllianceAstrolabe(userId int, expectedDay, expectedWeek, requestId, sum string,
	clock func() SectAllianceTime) (*SectAllianceAstrolabeResult, error) {
	return updateSectAllianceAstrolabe(userId, expectedDay, expectedWeek, nil, requestId, sum, clock)
}

// SectAllianceAstrolabeClaim 选择单档，或以页面上的星辉快照合领已达成的档位。
type SectAllianceAstrolabeClaim struct {
	Tier           int  `json:"tier"`
	ExpectedPoints *int `json:"expected_points,omitempty"`
}

// ClaimSectAllianceAstrolabe 领取指定档位，-1 合并领取已经达标的未领档位。
func ClaimSectAllianceAstrolabe(userId int, expectedWeek string, claim SectAllianceAstrolabeClaim, requestId, sum string,
	clock func() SectAllianceTime) (*SectAllianceAstrolabeResult, error) {
	return updateSectAllianceAstrolabe(userId, "", expectedWeek, &claim, requestId, sum, clock)
}

// claim 为空表示注灵。只锁本人存档、仙盟和本人成员行。星盘与周首领独立换周，领奖不改写仙盟。
func updateSectAllianceAstrolabe(userId int, expectedDay, expectedWeek string, claim *SectAllianceAstrolabeClaim, requestId, sum string,
	clock func() SectAllianceTime) (*SectAllianceAstrolabeResult, error) {
	var result SectAllianceAstrolabeResult
	err := DB.Transaction(func(tx *gorm.DB) error {
		row, err := lockGameSaveTx(tx, userId, sectGameKey)
		if err != nil {
			return err
		}
		id, err := allianceOf(tx, userId)
		if err != nil {
			return err
		}
		save, err := wendao.ParseSave(row.Data)
		if err != nil {
			return err
		}
		if save.Sect == nil || !save.Sect.IsFounded() {
			return wendao.ErrUnavailable
		}
		alliance, err := lockAlliance(tx.Select("id", "level", "astrolabe_week", "astrolabe_points"), id)
		if err != nil {
			return err
		}
		member, err := lockAllianceMember(tx.Select("user_id", "alliance_id", "contribution"), userId)
		if err != nil {
			return err
		}
		if member.AllianceId != id {
			return ErrSectAllianceNotMember
		}
		at := clock()
		state := wendao.AllianceAstrolabeState{Week: alliance.AstrolabeWeek, Points: alliance.AstrolabePoints}
		result.AllianceId, result.AllianceLevel = id, alliance.Level
		result.Now, result.Sect = at.Now, save.Sect
		err = save.Admit(requestId, sum, at.Now)
		if errors.Is(err, wendao.ErrReplayed) {
			result.Replayed = true
			result.Events = []wendao.Ev{}
			result.MemberContribution = member.Contribution
			result.Astrolabe = save.Sect.AllianceAstrolabeView(state, at.Week, at.Day)
			return nil
		}
		if err != nil {
			return err
		}
		if expectedWeek != at.Week || state.Week > at.Week || (claim == nil && expectedDay != at.Day) {
			return wendao.ErrStaleState
		}
		if state.Week != at.Week {
			state = wendao.AllianceAstrolabeState{Week: at.Week}
		}
		if claim == nil {
			if state.Points >= math.MaxInt {
				return ErrSectAllianceFunds
			}
			result.Events, err = save.Sect.InfuseAllianceAstrolabe(at.Week, at.Day)
			if err != nil {
				return err
			}
			state.Points = max(state.Points, 0) + 1
			result.Contribution = wendao.AllianceAstrolabeDailyContribution
			if err := tx.Model(alliance).Updates(map[string]any{
				"astrolabe_week": state.Week, "astrolabe_points": state.Points,
			}).Error; err != nil {
				return err
			}
		} else {
			// 规则层领奖只接收周键。按锁内 UTC 日核对参与资格，不能在同周回拨后提前领取。
			if save.Sect.AstrolabeWeek == at.Week && !save.Sect.AllianceAstrolabeView(state, at.Week, at.Day).Participated {
				return wendao.ErrStaleState
			}
			if claim.Tier == -1 && (claim.ExpectedPoints == nil || *claim.ExpectedPoints != state.Points) {
				return wendao.ErrStaleState
			}
			before := save.Sect.AstrolabeTierMask
			result.Events, err = save.Sect.ClaimAllianceAstrolabe(at.Week, state.Points, claim.Tier)
			if err != nil {
				return err
			}
			claimed := save.Sect.AstrolabeTierMask &^ before
			for i, rule := range wendao.AllianceAstrolabeTiers {
				if claimed&(1<<i) != 0 {
					result.Contribution += rule.Contribution
				}
			}
		}
		if result.Contribution == 0 || !canCreditAllianceBalance(member.Contribution, result.Contribution) {
			return ErrSectAllianceFunds
		}
		result.MemberContribution = member.Contribution + result.Contribution
		if err := tx.Model(member).Update("contribution", result.MemberContribution).Error; err != nil {
			return err
		}
		result.Astrolabe = save.Sect.AllianceAstrolabeView(state, at.Week, at.Day)
		updated, err := save.Encode()
		if err != nil {
			return err
		}
		return writeGameSaveRowTx(tx, row, updated, at.Now)
	})
	if err != nil {
		return nil, err
	}
	return &result, nil
}
