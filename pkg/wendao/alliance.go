package wendao

import (
	"math"
	"slices"
	"strconv"
	"time"
)

// 仙盟：几位掌门结成的同盟。盟里的数据(等级、盟资、周 Boss)存在数据库的仙盟表里，这里只放规则：建盟花费、人数上限、升级要的
// 盟资、给成员的产出加成、周 Boss 的轮换机制/血量与讨伐伤害、全盟协作目标、个人周目标以及讨伐与击杀的奖励。
// 仙盟只发宗门资源与丹药，不发游戏币。

const (
	// AllianceMinHall 是建盟要求的主殿等级。
	AllianceMinHall = 2
	// AllianceMaxLevel 是仙盟的最高等级。
	AllianceMaxLevel = 5
	// AllianceNameMaxRunes 是盟名最多几个字。
	AllianceNameMaxRunes = 12
	// AllianceBonusPerLevel 是仙盟每级给成员宗门的产出加成。
	AllianceBonusPerLevel = 0.03
	// AllianceBossBaseHp 是一级周 Boss 每名成员对应的血量，每升一级乘 allianceBossGrowth。
	allianceBossBaseHp = 1200
	allianceBossGrowth = 1.6
	// AllianceArrayTotal 是仙盟「合力绘阵」八卦星阵的总笔画数。
	AllianceArrayTotal = 12
	// 成阵后保留最初十二笔和最近十二笔，最后一击始终可见。
	allianceBossLogLimit = 2 * AllianceArrayTotal
	// AllianceAssistDailyLimit 是每天最多「同门灵气互助」几次(每人每天只能互助同一位同门一次)。
	AllianceAssistDailyLimit = 3
	// AllianceAssistFunds 与 AllianceAssistContrib 是每次灵气互助增加的盟资与个人贡献。
	AllianceAssistFunds   = 20
	AllianceAssistContrib = 20
)

// AllianceAssistReward 是每次同门灵气互助发给自己的宗门资源(不发游戏币)。
var AllianceAssistReward = Cost{Stone: 80, Rep: 10}

// AllianceBossEntry 快照落墨时的道友名与实际扣血量。退盟、改名不改变笔迹。
type AllianceBossEntry struct {
	Stroke      int    `json:"stroke"`
	UserId      int    `json:"user_id"`
	Name        string `json:"name"`
	Damage      int64  `json:"damage"`
	At          int64  `json:"at"`
	FirstStrike bool   `json:"first_strike"`
	KillingBlow bool   `json:"killing_blow"`
}

// AllianceBossLog 随仙盟周首领一起保存，明细截断后仍按整周累计笔数和去重人数。
type AllianceBossLog struct {
	Strokes        int                 `json:"strokes"`
	ContributorIDs []int               `json:"contributor_ids"`
	Entries        []AllianceBossEntry `json:"entries"`
}

// Valid 允许旧数据只有本盟汇总，或从周中才开始保存明细。
func (log AllianceBossLog) Valid() bool {
	if log.Strokes <= 0 || log.Strokes == math.MaxInt || len(log.ContributorIDs) == 0 || len(log.ContributorIDs) > log.Strokes {
		return false
	}
	seen := make(map[int]bool, len(log.ContributorIDs))
	for _, id := range log.ContributorIDs {
		if id <= 0 || seen[id] {
			return false
		}
		seen[id] = true
	}
	previous := 0
	for _, entry := range log.Entries {
		if entry.Stroke <= previous || !seen[entry.UserId] || entry.Damage <= 0 ||
			entry.At < 0 || entry.At > lastGameSecond ||
			entry.FirstStrike != (entry.Stroke == 1) || (entry.KillingBlow && entry.Stroke != log.Strokes) {
			return false
		}
		previous = entry.Stroke
	}
	return len(log.Entries) == 0 || previous == log.Strokes
}

func (log *AllianceBossLog) RecordAttack(userId int, name string, damage, at int64, killed bool) {
	if userId <= 0 || damage <= 0 || at < 0 || at > lastGameSecond || log.Strokes < 0 || log.Strokes >= math.MaxInt-1 {
		return
	}
	log.Strokes++
	if !slices.Contains(log.ContributorIDs, userId) {
		log.ContributorIDs = append(log.ContributorIDs, userId)
	}
	log.Entries = append(log.Entries, AllianceBossEntry{
		Stroke: log.Strokes, UserId: userId, Name: name, Damage: damage, At: at,
		FirstStrike: log.Strokes == 1, KillingBlow: killed,
	})
	log.TrimEntries()
}

// TrimEntries 只移除中间的明细，整周总笔数和出战人数不受影响。
func (log *AllianceBossLog) TrimEntries() {
	if len(log.Entries) > allianceBossLogLimit {
		log.Entries = slices.Delete(log.Entries, AllianceArrayTotal, len(log.Entries)-AllianceArrayTotal)
	}
}

type AllianceWeeklyReport struct {
	Entries      []AllianceBossEntry `json:"entries"`
	Strokes      int                 `json:"strokes"`
	FirstStriker *AllianceBossEntry  `json:"first_striker"`
	Killer       *AllianceBossEntry  `json:"killer"`
	Contributors int                 `json:"contributors"`
}

func (log AllianceBossLog) WeeklyReport() AllianceWeeklyReport {
	report := AllianceWeeklyReport{
		Entries: slices.Clone(log.Entries), Strokes: log.Strokes, Contributors: len(log.ContributorIDs),
	}
	if len(report.Entries) == 0 {
		report.Entries = []AllianceBossEntry{}
		return report
	}
	if first := &report.Entries[0]; first.FirstStrike {
		report.FirstStriker = first
	}
	if last := &report.Entries[len(report.Entries)-1]; last.KillingBlow {
		report.Killer = last
	}
	return report
}

// AllianceArraySummary 是仙盟「合力绘阵」八卦星阵的本周进度快照。个人落印跨盟延续。
type AllianceArraySummary struct {
	Total        int   `json:"total"`
	Strokes      int   `json:"strokes"`
	RawStrokes   int   `json:"raw_strokes"`
	MyStrokes    int   `json:"my_strokes"`
	Nodes        int   `json:"nodes"`
	Contributors int   `json:"contributors"`
	Completed    bool  `json:"completed"`
	SoloSeals    []int `json:"solo_seals"`
	SealsLit     int   `json:"seals_lit"`
}

// ComputeAllianceArray 兼容只有成员讨伐次数的旧数据。
func ComputeAllianceArray(memberWeekAttacks []int, myWeekAttacks int) AllianceArraySummary {
	var report AllianceWeeklyReport
	for _, n := range memberWeekAttacks {
		if n > 0 {
			report.Strokes += stockGain(report.Strokes, n)
			report.Contributors++
		}
	}
	return report.Array(myWeekAttacks)
}

// Array 只以本盟周战报绘阵，查看者的跨盟讨伐次数只点亮个人印记。
func (report AllianceWeeklyReport) Array(myWeekAttacks int) AllianceArraySummary {
	strokes := min(max(0, report.Strokes), AllianceArrayTotal)
	mine := max(myWeekAttacks, 0)
	seals := make([]int, 0, len(AlliancePersonalGoals))
	sealsLit := 0
	for _, g := range AlliancePersonalGoals {
		seals = append(seals, g.Attacks)
		if mine >= g.Attacks {
			sealsLit++
		}
	}
	return AllianceArraySummary{
		Total:        AllianceArrayTotal,
		Strokes:      strokes,
		RawStrokes:   max(report.Strokes, 0),
		MyStrokes:    mine,
		Nodes:        strokes,
		Contributors: report.Contributors,
		Completed:    strokes >= AllianceArrayTotal,
		SoloSeals:    seals,
		SealsLit:     sealsLit,
	}
}

// 三套按 ISO 周轮换的仙盟周首领机制，换周时快照在仙盟表上，整周不变：
//   - iron_shell（玄甲妖王）：满编 3 名弟子同阵破甲，讨伐伤害 +20%；少于 3 人按常值结算。
//   - blood_fury（狂血魔尊）：妖王气血低于 50% 时露出破绽，讨伐伤害 +25%。
//   - spirit_tide（聚灵古蛟）：同盟本周每多 1 名其他道友先出手获得 +10% 共鸣（最多 +30%），且出战弟子涵盖至少 2 种五行另 +10%。
const (
	AllianceBossIronShell  = "iron_shell"
	AllianceBossBloodFury  = "blood_fury"
	AllianceBossSpiritTide = "spirit_tide"

	allianceIronShellBonus  = 20
	allianceBloodFuryBonus  = 25
	allianceSpiritPeerBonus = 10
	allianceSpiritPeerCap   = 3
	allianceSpiritElemBonus = 10
	allianceStageKillBit    = 1 << 2
)

// AllianceBossKinds 是按周轮换的三套周首领机制顺序。
var AllianceBossKinds = []string{AllianceBossIronShell, AllianceBossBloodFury, AllianceBossSpiritTide}

// AllianceBossRecord 记在掌门存档里，跨仙盟保留本周已取得的周首领资格与最近讨伐日期，防止退盟换盟重复讨伐或重复领奖；
// AssistDay/AssistCount/Assisted 记今天「同门灵气互助」的进度；VaultWeek/VaultBought 跨盟记录本周仙盟藏宝库已兑次数。
type AllianceBossRecord struct {
	Week         string         `json:"week,omitempty"`
	AttackDay    string         `json:"attack_day,omitempty"`
	Attacks      int            `json:"attacks,omitempty"`
	StageMask    int            `json:"stage_mask,omitempty"`
	PersonalMask int            `json:"personal_mask,omitempty"`
	AssistDay    string         `json:"assist_day,omitempty"`
	AssistCount  int            `json:"assist_count,omitempty"`
	Assisted     []int          `json:"assisted,omitempty"`
	VaultWeek    string         `json:"vault_week,omitempty"`
	VaultBought  map[string]int `json:"vault_bought,omitempty"`
	// 周悬赏的领取资格只随掌门走，退盟、换盟和首领资格同步均不清除。
	BountyWeek string `json:"bounty_week,omitempty"`
	BountyMask int    `json:"bounty_mask,omitempty"`
	// 每周至多三张成功收据。通用收据过期或被挤出后，旧的全领请求也不能领取新达标的档位。
	BountyReceipts map[string]int `json:"bounty_receipts,omitempty"`
}

const (
	VaultKindEssence = "essence"
	VaultKindPill    = "pill"
	VaultKindRare    = "rare"
)

// AllianceVaultGood 是仙盟藏宝库的一件每周限兑好物：只花成员个人仙盟贡献，按仙盟等级解锁，绝不发游戏币。
type AllianceVaultGood struct {
	Id          string `json:"id"`
	Kind        string `json:"kind"`
	Item        string `json:"item,omitempty"`
	Amount      int    `json:"amount"`
	Cost        int64  `json:"cost"`
	MinLevel    int    `json:"min_level"`
	WeeklyLimit int    `json:"weekly_limit"`
}

// AllianceVaultGoods 是仙盟藏宝库的 5 件每周限兑好物（只花个人仙盟贡献，零游戏币）。
var AllianceVaultGoods = []AllianceVaultGood{
	{Id: "vault_essence", Kind: VaultKindEssence, Amount: 30, Cost: 60, MinLevel: 1, WeeklyLimit: 3},
	{Id: "vault_qi", Kind: VaultKindPill, Item: PillQi, Amount: 2, Cost: 50, MinLevel: 1, WeeklyLimit: 3},
	{Id: "vault_break", Kind: VaultKindPill, Item: PillBreak, Amount: 1, Cost: 100, MinLevel: 2, WeeklyLimit: 2},
	{Id: "vault_fruit", Kind: VaultKindRare, Item: RareFruit, Amount: 2, Cost: 90, MinLevel: 2, WeeklyLimit: 2},
	{Id: "vault_lotus", Kind: VaultKindRare, Item: RareLotus, Amount: 1, Cost: 180, MinLevel: 3, WeeklyLimit: 1},
}

// AllianceVaultGoodOf 按编号查仙盟藏宝库好物。
func AllianceVaultGoodOf(id string) (AllianceVaultGood, bool) {
	for _, g := range AllianceVaultGoods {
		if g.Id == id {
			return g, true
		}
	}
	return AllianceVaultGood{}, false
}

// AllianceVaultBought 返回掌门在 week 这一周已从仙盟藏宝库兑换的各好物次数（只读拷贝）。
func (s *Sect) AllianceVaultBought(week string) map[string]int {
	out := map[string]int{}
	if s == nil || s.AllianceBoss == nil || week == "" || s.AllianceBoss.VaultWeek != week {
		return out
	}
	for id, count := range s.AllianceBoss.VaultBought {
		if count > 0 {
			out[id] = count
		}
	}
	return out
}

// RedeemAllianceVault 核验仙盟等级、每周跨盟限兑次数与个人贡献，并发放一件仙盟藏宝库好物到掌门存档（绝不发游戏币）。
// 个人贡献扣减由 model.RedeemSectAllianceVault 在同一数据库事务内完成。
func (sv *Save) RedeemAllianceVault(itemId string, allianceLevel int, contribution int64, week string) (AllianceVaultGood, []Ev, error) {
	if sv == nil || sv.Sect == nil || !sv.Sect.IsFounded() {
		return AllianceVaultGood{}, nil, ErrUnavailable
	}
	good, ok := AllianceVaultGoodOf(itemId)
	if !ok || !validGameWeek(week) {
		return AllianceVaultGood{}, nil, ErrAction
	}
	if allianceLevel < good.MinLevel || allianceLevel > AllianceMaxLevel {
		return AllianceVaultGood{}, nil, ErrUnavailable
	}
	if good.Kind == VaultKindEssence && sv.Hero == nil {
		return AllianceVaultGood{}, nil, ErrUnavailable
	}
	s := sv.Sect
	bought := 0
	if rec := s.AllianceBoss; rec != nil {
		// 服务器按 YYYY-Www 生成 ISO 周，跨年也按字典序递增。
		if isoWeekAhead(rec.VaultWeek, week) {
			return AllianceVaultGood{}, nil, ErrUnavailable
		}
		if week == rec.VaultWeek {
			bought = rec.VaultBought[good.Id]
		}
	}
	if bought < 0 || bought >= good.WeeklyLimit {
		return AllianceVaultGood{}, nil, ErrUnavailable
	}
	if contribution < good.Cost {
		return AllianceVaultGood{}, nil, ErrCost
	}
	// Vault rewards must fit before the member contribution is debited. This
	// keeps a full pill stack from becoming a paid no-op and guards malformed
	// negative or overflowing inventory values.
	switch good.Kind {
	case VaultKindEssence:
		if sv.Hero.Essence < 0 || sv.Hero.Essence > math.MaxInt-good.Amount {
			return AllianceVaultGood{}, nil, ErrItemLimit
		}
	case VaultKindPill:
		stock := s.Pills[good.Item]
		if stock < 0 || stock > MaxItemStack-good.Amount {
			return AllianceVaultGood{}, nil, ErrItemLimit
		}
	case VaultKindRare:
		stock := s.Rare[good.Item]
		if stock < 0 || stock > math.MaxInt-good.Amount {
			return AllianceVaultGood{}, nil, ErrItemLimit
		}
	}
	if s.AllianceBoss == nil {
		s.AllianceBoss = &AllianceBossRecord{}
	}
	rec := s.AllianceBoss
	if week != rec.VaultWeek || rec.VaultBought == nil {
		rec.VaultWeek = week
		rec.VaultBought = map[string]int{}
	}
	rec.VaultBought[good.Id]++
	var evs []Ev
	switch good.Kind {
	case VaultKindEssence:
		sv.Hero.Essence += good.Amount
		evs = []Ev{{K: "hero_essence", N: good.Amount}}
	case VaultKindPill:
		if s.Pills == nil {
			s.Pills = map[string]int{}
		}
		s.Pills[good.Item] += good.Amount
		evs = []Ev{{K: "pill", S: good.Item, N: good.Amount}}
	case VaultKindRare:
		if s.Rare == nil {
			s.Rare = map[string]int{}
		}
		s.Rare[good.Item] += good.Amount
		evs = []Ev{{K: "rare", S: good.Item, N: good.Amount}}
	default:
		return AllianceVaultGood{}, nil, ErrAction
	}
	return good, evs, nil
}

// AllianceAssistState 返回今天已经灵气互助了几次，以及已互助过的同门编号列表(只读)。
func (s *Sect) AllianceAssistState(day string) (int, []int) {
	if s == nil || s.AllianceBoss == nil || s.AllianceBoss.AssistDay != day {
		return 0, []int{}
	}
	rec := s.AllianceBoss
	count := rec.AssistCount
	if count != len(rec.Assisted) {
		count = AllianceAssistDailyLimit
	}
	return min(count, AllianceAssistDailyLimit), append([]int{}, rec.Assisted...)
}

// AssistAllianceMember 执行一次同门灵气互助：每天最多 AllianceAssistDailyLimit 次，且同一天对同一位同门最多一次；
// 发给宗门灵石与声望(不发游戏币)。
func (s *Sect) AssistAllianceMember(targetUserId int, day string) ([]Ev, error) {
	if s == nil || !s.IsFounded() {
		return nil, ErrUnavailable
	}
	if targetUserId <= 0 || !validGameDay(day) {
		return nil, ErrAction
	}
	if rec := s.AllianceBoss; rec != nil && validGameDay(rec.AssistDay) && day < rec.AssistDay {
		return nil, ErrUnavailable
	}
	used, assisted := s.AllianceAssistState(day)
	if used >= AllianceAssistDailyLimit || slices.Contains(assisted, targetUserId) || !s.Res.nonNegative() || AllianceAssistReward.cappedByStock(s.Res) == (Cost{}) {
		return nil, ErrUnavailable
	}
	if s.AllianceBoss == nil {
		s.AllianceBoss = &AllianceBossRecord{}
	}
	rec := s.AllianceBoss
	rec.AssistDay = day
	rec.AssistCount = used + 1
	rec.Assisted = append(assisted, targetUserId)
	return s.gain(AllianceAssistReward), nil
}

// AllianceBossState 返回掌门在 week 这一周的跨盟延续资格：AttackDay 始终保留（同日换盟不能再打），周次、全盟阶段与个人目标
// 位图只在同周内延续，跨周归零。
func (s *Sect) AllianceBossState(week string) (attackDay string, attacks int, stageMask int, personalMask int) {
	if s == nil || s.AllianceBoss == nil {
		return "", 0, 0, 0
	}
	rec := s.AllianceBoss
	if rec.Week == week {
		return rec.AttackDay, rec.Attacks, rec.StageMask, rec.PersonalMask
	}
	return rec.AttackDay, 0, 0, 0
}

// SyncAllianceBoss 合并成员行上的资格。退盟或领奖时成员行可能滞后，周资格和最近讨伐日期各自只向前推进。
func (s *Sect) SyncAllianceBoss(week string, attackDay string, attacks int, stageMask int, personalMask int) {
	if !validGameWeek(week) {
		week = ""
	}
	if !validGameDay(attackDay) {
		attackDay = ""
	}
	if s == nil || (week == "" && attackDay == "") {
		return
	}
	if s.AllianceBoss == nil {
		s.AllianceBoss = &AllianceBossRecord{}
	}
	rec := s.AllianceBoss
	if attackDay != "" && (!validGameDay(rec.AttackDay) || attackDay > rec.AttackDay) {
		rec.AttackDay = attackDay
	}
	if week == "" || isoWeekAhead(rec.Week, week) {
		return
	}
	if week != rec.Week {
		rec.Week = week
		rec.Attacks = max(attacks, 0)
		rec.StageMask = stageMask
		rec.PersonalMask = personalMask
		return
	}
	if attacks > rec.Attacks {
		rec.Attacks = attacks
	}
	rec.StageMask |= stageMask
	rec.PersonalMask |= personalMask
}

// AllianceBossKindForWeek 按 ISO 周字符串(如 "2026-W44")确定本周轮换的首领机制。
func AllianceBossKindForWeek(week string) string {
	return AllianceBossKinds[mod(allianceWeekOffset(week), len(AllianceBossKinds))]
}

// 1 月 4 日必在 ISO 第 1 周，按周一反查周年可排除不存在的第 53 周。
func gameWeekMonday(week string) (time.Time, bool) {
	if len(week) != 8 || week[4:6] != "-W" {
		return time.Time{}, false
	}
	year, errY := strconv.Atoi(week[:4])
	num, errW := strconv.Atoi(week[6:])
	if errY != nil || errW != nil || year < 1000 || num < 1 || num > 53 {
		return time.Time{}, false
	}
	jan4 := time.Date(year, time.January, 4, 0, 0, 0, 0, time.UTC)
	monday := jan4.AddDate(0, 0, (num-1)*7-(int(jan4.Weekday())+6)%7)
	return monday, ISOWeekKey(monday) == week
}

func validGameWeek(week string) bool {
	_, ok := gameWeekMonday(week)
	return ok
}

// 首领和悬赏沿用同一个周序，跨年（含第 53 周）也连续轮换。
func allianceWeekOffset(week string) int {
	monday, ok := gameWeekMonday(week)
	if !ok {
		return 0
	}
	epoch := time.Date(2025, time.December, 29, 0, 0, 0, 0, time.UTC)
	return int((monday.Unix() - epoch.Unix()) / (7 * 24 * 60 * 60))
}

// AllianceStageGoal 是全盟协作阶段目标：削血达到 DamagePct%（100% 为击杀）时，本周出过力的成员均记一份阶段奖励。
type AllianceStageGoal struct {
	Stage     int `json:"stage"`
	Bit       int `json:"bit"`
	DamagePct int `json:"damage_pct"`
}

// AllianceStageGoals 是全盟周首领的三档协作目标：削血 30%、削血 60% 与 100% 击杀。
var AllianceStageGoals = []AllianceStageGoal{
	{Stage: 1, Bit: 1 << 0, DamagePct: 30},
	{Stage: 2, Bit: 1 << 1, DamagePct: 60},
	{Stage: 3, Bit: allianceStageKillBit, DamagePct: 100},
}

// AlliancePersonalGoal 是个人周目标：只要本周累计讨伐达到 Attacks 次即可获得，保证低活跃仙盟也有稳定的个人目标。
type AlliancePersonalGoal struct {
	Id      int `json:"id"`
	Bit     int `json:"bit"`
	Attacks int `json:"attacks"`
}

// AlliancePersonalGoals 是每周三档个人讨伐目标：1 次、3 次、5 次。
var AlliancePersonalGoals = []AlliancePersonalGoal{
	{Id: 1, Bit: 1 << 0, Attacks: 1},
	{Id: 2, Bit: 1 << 1, Attacks: 3},
	{Id: 3, Bit: 1 << 2, Attacks: 5},
}

// AllianceStageReachedMask 返回当前血量下已达成的全盟协作阶段位图。
func AllianceStageReachedMask(hp int64, maxHp int64) int {
	if maxHp <= 0 {
		return 0
	}
	clamped := max(hp, int64(0))
	dealt := max(maxHp-clamped, int64(0))
	mask := 0
	for _, g := range AllianceStageGoals {
		if g.DamagePct >= 100 {
			if clamped <= 0 {
				mask |= g.Bit
			}
			continue
		}
		// 向上取整所需伤害，先分解为整百与余数，避免 int64 乘法回绕。
		pct := int64(g.DamagePct)
		threshold := maxHp/100*pct + (maxHp%100*pct+99)/100
		if dealt >= threshold {
			mask |= g.Bit
		}
	}
	return mask
}

// AllianceStageReward 返回 level 级周首领第 stageBit 档协作阶段的奖励（灵石、声望与破境丹）。
func AllianceStageReward(level int, stageBit int) (Cost, int) {
	lv := min(max(level, 1), AllianceMaxLevel)
	switch stageBit {
	case 1 << 0:
		return Cost{Stone: 120 * lv, Rep: 12 * lv}, 0
	case 1 << 1:
		return Cost{Stone: 200 * lv, Rep: 20 * lv}, 0
	case allianceStageKillBit:
		return AllianceKillReward(lv), AllianceKillPills
	default:
		return Cost{}, 0
	}
}

// AlliancePersonalReachedMask 返回本周讨伐 attacks 次已达成的个人周目标位图。
func AlliancePersonalReachedMask(attacks int) int {
	mask := 0
	for _, g := range AlliancePersonalGoals {
		if attacks >= g.Attacks {
			mask |= g.Bit
		}
	}
	return mask
}

// AlliancePersonalReward 返回 level 级周首领第 goalBit 档个人周目标的奖励（灵石、声望与破境丹）。
func AlliancePersonalReward(level int, goalBit int) (Cost, int) {
	lv := min(max(level, 1), AllianceMaxLevel)
	switch goalBit {
	case 1 << 0:
		return Cost{Stone: 100 * lv, Rep: 10 * lv}, 0
	case 1 << 1:
		return Cost{Stone: 200 * lv, Rep: 20 * lv}, 0
	case 1 << 2:
		return Cost{Stone: 350 * lv, Rep: 35 * lv}, 1
	default:
		return Cost{}, 0
	}
}

// AllianceBossContext 是本次讨伐时周首领的当前局面，用来计算周机制加成。
type AllianceBossContext struct {
	Kind           string
	Hp             int64
	MaxHp          int64
	PriorAttackers int
}

// AllianceAttackCalc 是单次讨伐的伤害拆分：BaseDamage 为弟子基础伤害，BonusPct 为周首领机制加成百分数，Damage 为最终伤害。
type AllianceAttackCalc struct {
	BaseDamage int64
	BonusPct   int
	Damage     int64
}

// AllianceBossBonusPct 按本周首领机制与当前阵容/局面算出增伤百分数（只增不减，不惩罚小盟）。
func AllianceBossBonusPct(kind string, teamCount int, distinctElements int, hp int64, maxHp int64, priorAttackers int) int {
	switch kind {
	case AllianceBossIronShell:
		if teamCount >= TeamSize {
			return allianceIronShellBonus
		}
	case AllianceBossBloodFury:
		if maxHp > 0 && hp >= 0 && hp <= (maxHp-1)/2 {
			return allianceBloodFuryBonus
		}
	case AllianceBossSpiritTide:
		bonus := min(max(priorAttackers, 0), allianceSpiritPeerCap) * allianceSpiritPeerBonus
		if distinctElements >= 2 {
			bonus += allianceSpiritElemBonus
		}
		return bonus
	}
	return 0
}

// AllianceCreateCost 是建盟的花费。
var AllianceCreateCost = Cost{Stone: 1000, Rep: 50}

// allianceUpgradeFunds[i] 是仙盟从 i+1 级升到 i+2 级要花的盟资。
var allianceUpgradeFunds = [AllianceMaxLevel - 1]int64{3000, 10000, 30000, 80000}

// FoundAlliance 扣掉建盟的花费：主殿要到 AllianceMinHall 级。
func (s *Sect) FoundAlliance() error {
	if s.Buildings[BuildingHall] < AllianceMinHall {
		return ErrUnavailable
	}
	return s.pay(AllianceCreateCost)
}

// AllianceCap 是 level 级仙盟的人数上限。
func AllianceCap(level int) int { return 5 + 5*min(max(level, 0), AllianceMaxLevel) }

// AllianceUpgradeFunds 是 level 级仙盟升一级要花的盟资，已经满级时返回 0。
func AllianceUpgradeFunds(level int) int64 {
	if level < 1 || level >= AllianceMaxLevel {
		return 0
	}
	return allianceUpgradeFunds[level-1]
}

// DonationFunds 是捐出这些资源折成的盟资(也是记给捐献者的贡献)：灵石、灵草一份算一点，玄铁难得，一份算三点。声望不能捐。
func DonationFunds(c Cost) int64 {
	if c.Stone < 0 || c.Herb < 0 || c.Ore < 0 || c.Rep != 0 {
		return -1
	}
	stone, herb, ore := int64(c.Stone), int64(c.Herb), int64(c.Ore)
	if stone > math.MaxInt64-herb || ore > (math.MaxInt64-stone-herb)/3 {
		return -1
	}
	return stone + herb + 3*ore
}

// Donate 从宗门里拿出要捐的资源，返回折成的盟资。资源不够或什么都没捐时宗门不变。
func (s *Sect) Donate(c Cost) (int64, error) {
	if s == nil || !s.IsFounded() {
		return 0, ErrUnavailable
	}
	funds := DonationFunds(c)
	if funds <= 0 {
		return 0, ErrAction
	}
	if err := s.pay(c); err != nil {
		return 0, err
	}
	return funds, nil
}

// AllianceBossHp 是 level 级周 Boss 的血量，按开周时仙盟的人数算：人多 Boss 也厚。
func AllianceBossHp(level int, members int) int64 {
	level = min(max(level, 1), AllianceMaxLevel)
	members = min(members, AllianceCap(level))
	return int64(math.Round(allianceBossBaseHp * math.Pow(allianceBossGrowth, float64(level-1)) * float64(max(members, 1))))
}

// AllianceAttack 是宗门派 team(一到 TeamSize 名在宗门里、没受伤的弟子)讨伐周 Boss 造成的基础伤害：出战弟子的生命总和上下浮动一成。
func (s *Sect) AllianceAttack(team []int, now int64) (int64, error) {
	calc, err := s.AllianceAttackWithBoss(team, now, AllianceBossContext{})
	if err != nil {
		return 0, err
	}
	return calc.Damage, nil
}

// AllianceAttackWithBoss 在基础伤害之上叠加上本周首领机制加成，返回基础伤害、加成比例与最终伤害。
func (s *Sect) AllianceAttackWithBoss(team []int, now int64, ctx AllianceBossContext) (AllianceAttackCalc, error) {
	if s == nil || !s.IsFounded() || s.clockAhead(now) {
		return AllianceAttackCalc{}, ErrUnavailable
	}
	fighters, err := s.challengeFighters(team, now)
	if err != nil {
		return AllianceAttackCalc{}, err
	}
	total := 0
	elemSeen := map[int]bool{}
	for i, f := range fighters {
		total += f.MaxHp
		if d := s.disciple(team[i]); d != nil {
			elemSeen[d.Element] = true
		}
	}
	base := int64(math.Round(float64(total) * float64(s.Rng.Range(90, 110)) / 100))
	bonusPct := AllianceBossBonusPct(ctx.Kind, len(fighters), len(elemSeen), ctx.Hp, ctx.MaxHp, ctx.PriorAttackers)
	damage := max(int64(1), base*int64(100+bonusPct)/100)
	return AllianceAttackCalc{BaseDamage: base, BonusPct: bonusPct, Damage: damage}, nil
}

// AllianceAttackReward 是一次讨伐记给成员的奖励：伤害的四分之一折成灵石，四十分之一折成声望(至少 1)。
func AllianceAttackReward(damage int64) Cost {
	if damage <= 0 {
		return Cost{}
	}
	return Cost{Stone: int(min(damage/4, int64(math.MaxInt))), Rep: int(min(max(damage/40, 1), int64(math.MaxInt)))}
}

// AllianceKillReward 是 level 级周 Boss 被击杀时，本周出过力的每名成员另得的奖励(丹药另给一颗破境丹)。
func AllianceKillReward(level int) Cost {
	level = min(max(level, 1), AllianceMaxLevel)
	return Cost{Stone: 400 * level, Rep: 40 * level}
}

// AllianceKillPills 是击杀周 Boss 时每名出过力的成员另得几颗破境丹。
const AllianceKillPills = 1

// ClaimAlliance 把仙盟里待领的奖励记进宗门。
func (s *Sect) ClaimAlliance(reward Cost, pills int) []Ev {
	if s == nil || !s.IsFounded() || !reward.nonNegative() || pills < 0 || (pills > 0 && s.Pills[PillBreak] < 0) {
		return nil
	}
	evs := s.gain(reward)
	pills = stockGain(s.Pills[PillBreak], pills)
	if pills > 0 {
		if s.Pills == nil {
			s.Pills = map[string]int{}
		}
		s.Pills[PillBreak] += pills
		evs = append(evs, Ev{K: "pill", S: PillBreak, N: pills})
	}
	return evs
}
