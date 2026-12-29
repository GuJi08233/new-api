package wendao

import (
	"errors"
	"fmt"
	"maps"
	"math"
	"slices"
	"time"
)

var (
	// ErrAction 表示操作不认识或参数不对。
	ErrAction = errors.New("sect: invalid action")
	// ErrCost 表示资源或丹药不够。
	ErrCost = errors.New("sect: not enough resources")
	// ErrUnavailable 表示现在不能这样做：还没解锁、已满、弟子在外历练或受伤。
	ErrUnavailable = errors.New("sect: not available now")
	// ErrBattleMoved 表示历练的这一场已经在别处往下打了，页面看到的局面是旧的(HeroAction.Moves)。
	ErrBattleMoved = errors.New("wendao: the battle has moved on")
	// ErrStaleState 表示操作依据的远征进度、周次、装备预览、秘卷等级或灵兽觉醒重数已失效，需要刷新后重新确认。
	ErrStaleState = errors.New("wendao: stale game state")
	// ErrPendingStoryDisciple 表示弟子是当前待决山门纪事的主角，必须等故事处理完才能遣散。
	ErrPendingStoryDisciple = errors.New("sect: pending story disciple")
)

// Disciple 是一名弟子。Mission 是正在进行的历练编号(0 为在宗门里)，Injured 是伤好的时间。
type Disciple struct {
	Id      int     `json:"id"`
	Name    [3]int  `json:"name"`
	Element int     `json:"element"`
	Talent  int     `json:"talent"`
	Trait   string  `json:"trait"`
	Realm   int     `json:"realm"`
	Layer   int     `json:"layer"`
	Exp     float64 `json:"exp"`
	Job     string  `json:"job"`
	Mission int     `json:"mission"`
	// Outpost 为驻守的地域（0 为本宗），Token 用于拒绝旧页面召回后来重新开始的驻守。
	Outpost      int    `json:"outpost,omitempty"`
	OutpostToken string `json:"outpost_token,omitempty"`
	Injured      int64  `json:"injured"`
	// QiReady 是下一颗聚气丹什么时候能服：服一颗要等丹力化开，免得灵草堆起来就能一口气吃到化神。
	QiReady int64 `json:"qi_ready"`
	Joined  int64 `json:"joined"`
	// 师长姓名和代数在收徒时记下；师长离宗后保留谱系，授业加成停止。
	TeacherId   int     `json:"teacher_id,omitempty"`
	TeacherName *[3]int `json:"teacher_name,omitempty"`
	Generation  int     `json:"generation"`
	// 讲经积累悟性，演武振奋士气。旧档两项都从零开始。
	Insight     int   `json:"insight,omitempty"`
	MoraleUntil int64 `json:"morale_until,omitempty"`
	// Charm 是宗门赐予弟子的专属佩印(0 无, 1 青锋剑印 +15%战力, 2 玄铁甲印 +25%战力, 3 灵玉符印 +20%修炼速度)。
	Charm int `json:"charm,omitempty"`
}

// Candidate 是招募处的一个候选弟子。
type Candidate struct {
	Name    [3]int `json:"name"`
	Element int    `json:"element"`
	Talent  int    `json:"talent"`
	Trait   string `json:"trait"`
	Layer   int    `json:"layer"`
}

// Mission 是一支出发了的历练队伍，修为、成功率与受伤减免的秘卷加成按出发时锁定。
type Mission struct {
	Id    int    `json:"id"`
	Key   string `json:"key"`
	Team  []int  `json:"team"`
	Start int64  `json:"start"`
	End   int64  `json:"end"`

	ManualCultPct    int `json:"manual_cult_pct"`
	ManualMissionPct int `json:"manual_mission_pct"`
	ManualInjuryPct  int `json:"manual_injury_pct"`
}

func (m *Mission) snapshotManuals(b ManualBonuses) {
	m.ManualCultPct = b.CultivatePct
	m.ManualMissionPct = b.MissionPct
	m.ManualInjuryPct = b.InjuryReducePct
}

// Event 是一件等着掌门拿主意的奇遇，Target 是相关弟子(没有为 0)。
type Event struct {
	Key    string `json:"key"`
	At     int64  `json:"at"`
	Target int    `json:"target"`
}

// Ev 是一件发生了的事，回应给页面播放，重要的记进大事记：
//   - res：S 是资源(stone/herb/ore/rep)，N 是增减；pill：S 是丹药，N 是增减
//   - built：S 是建筑，N 是新等级；joined/left：Who 是弟子
//   - layer：Who 升了 N 层；bottleneck：Who 修到第九层圆满；realm：Who 突破到 N 境界；break_fail：Who 突破失败
//   - injured：Who 受伤 N 小时；healed：Who 伤愈；talent：Who 资质升到 N
//   - mission：S 是历练，N 是 0 失败 / 1 成功 / 2 大获全胜；event：S 是奇遇，N 是选项，Win 是比斗胜负(没有比斗为空)
//   - tournament：大比连胜 N 场；arena：论剑 N 为 1 赢 / 0 输；item：用掉符箓 S
//   - harvest：收获作物 S，N 为 2 是丰收；rare：灵药 S 增减 N
//   - sold/bought：在万宝阁卖出、买到 N 份货物 S，V 是灵石
//   - daily：领了功课 S(要做 N 次)的奖励；daily_chest：开了今天的宝箱，N 是连续天数
type Ev struct {
	K   string  `json:"k"`
	S   string  `json:"s,omitempty"`
	N   int     `json:"n,omitempty"`
	Who *[3]int `json:"who,omitempty"`
	Win *bool   `json:"win,omitempty"`
	At  int64   `json:"at,omitempty"`
	// V 是附带的数目，sold/bought 是成交的灵石。
	V int `json:"v,omitempty"`
	// hero_tower_jump 与 hero_spark 的实际入账。灵光的 S 是主题，N 是选项。
	Stone   int     `json:"stone,omitempty"`
	Essence int     `json:"essence,omitempty"`
	Herb    int     `json:"herb,omitempty"`
	Ore     int     `json:"ore,omitempty"`
	Exp     float64 `json:"exp,omitempty"`
	// spirit_tree：S 是枝条档位，N 是本批序号，Tree 是这一摇的收获。
	Tree *SpiritTreeReward `json:"tree,omitempty"`
	// tree_dew 是每日晨露润根的入账与确定性吉签。
	Dew         *SpiritTreeDewReward `json:"dew,omitempty"`
	BeastSniff  *BeastHuntCell       `json:"beast_sniff,omitempty"`
	FortuneTree *FortuneTreeReward   `json:"fortune_tree,omitempty"`
	Patrol      *PatrolBountyReward  `json:"patrol,omitempty"`
}

// logKinds 是要记进大事记的事。
var logKinds = map[string]bool{"built": true, "joined": true, "left": true, "bottleneck": true, "realm": true,
	"break_fail": true, "talent": true, "mission": true, "event": true, "tournament": true, "arena": true,
	"sold": true, "bought": true, "path_found": true, "outpost_build": true, "outpost_upgrade": true, "outpost_station": true, "outpost_recall": true,
	"lineage_recruit": true, "officer_appoint": true, "officer_vacate": true, "chronicle": true,
	"grand_array": true, "grand_array_stance": true, "charm": true, "expedition": true,
	"manual_author": true, "manual_upgrade": true, "hero_beast_patrol_claim": true, "patrol_bounty": true}

// Stats 是宗门的战绩。Day 与 DayRuns 记今天参加了几次大比：每天前几次大比才有声望与灵石。
type Stats struct {
	Tournaments   int    `json:"tournaments"`
	Wins          int    `json:"wins"`
	BestRounds    int    `json:"best_rounds"`
	Champions     int    `json:"champions"`
	Day           string `json:"day"`
	DayRuns       int    `json:"day_runs"`
	Missions      int    `json:"missions"`
	MissionWins   int    `json:"mission_wins,omitempty"`
	Breakthroughs int    `json:"breakthroughs"`
}

// SpringReport 是最近一次灵泉汲气的轻量战报。弟子姓名用存档里的字表下标保存，前端可按当前语言重建姓名。
type SpringReport struct {
	Day          string  `json:"day"`
	DiscipleId   int     `json:"disciple_id,omitempty"`
	DiscipleName *[3]int `json:"disciple_name,omitempty"`
	Event        string  `json:"event,omitempty"`
	Exp          int     `json:"exp,omitempty"`
	Gain         Cost    `json:"gain"`
}

type carry struct {
	Stone float64 `json:"stone"`
	Herb  float64 `json:"herb"`
	Ore   float64 `json:"ore"`
}

// Sect 是玩家的宗门，整份存进局外存档。Last 是上次结算产出与修炼的时间；Carry 是产出里还不满一个的零头。
type Sect struct {
	Version     int            `json:"version"`
	Rng         Rng            `json:"rng"`
	Created     int64          `json:"created"`
	Last        int64          `json:"last"`
	Buildings   map[string]int `json:"buildings"`
	Res         Cost           `json:"res"`
	Carry       carry          `json:"carry"`
	Pills       map[string]int `json:"pills"`
	Disciples   []*Disciple    `json:"disciples"`
	NextId      int            `json:"next_id"`
	Missions    []*Mission     `json:"missions"`
	Outposts    []Outpost      `json:"outposts,omitempty"`
	Recruits    []*Candidate   `json:"recruits"`
	RecruitAt   int64          `json:"recruit_at"`
	Event       *Event         `json:"event"`
	NextEventAt int64          `json:"next_event_at"`
	Log         []Ev           `json:"log"`
	Stats       Stats          `json:"stats"`
	// Items 是用游戏币买来、还没用掉的符箓。
	Items map[string]int `json:"items,omitempty"`
	// Arena 是论剑战绩。
	Arena ArenaStats `json:"arena"`
	// AllianceLevel 是宗门所在仙盟的等级(没有入盟为 0)，每级给产出加成 AllianceBonusPerLevel。每次经营操作前由调用方按仙盟表刷新。
	AllianceLevel int `json:"alliance_level,omitempty"`
	// AllianceBoss 记下掌门本周已取得的仙盟周首领讨伐日期、次数与已获阶段/个人目标位图，防止退盟换盟后在同一天重复讨伐或
	// 同一周跨盟重复领奖。
	AllianceBoss *AllianceBossRecord `json:"alliance_boss,omitempty"`
	// 论道宴资格跟随掌门。最低位是茶礼，随后三位依次是 3、5、8 人祥瑞。
	BanquetDay      string   `json:"banquet_day,omitempty"`
	BanquetTierMask int      `json:"banquet_tier_mask,omitempty"`
	BanquetReceipts []string `json:"banquet_receipts,omitempty"`
	// AllianceWishDay/AllianceBoostDay 记仙盟同心祈愿的跨盟每日资格。列表上限很小，旧的 SaveSchema 23 存档可直接读取。
	AllianceWishDay     string `json:"alliance_wish_day,omitempty"`
	AllianceWishKind    string `json:"alliance_wish_kind,omitempty"`
	AllianceWishClaimed bool   `json:"alliance_wish_claimed,omitempty"`
	AllianceBoostDay    string `json:"alliance_boost_day,omitempty"`
	AllianceBoostCount  int    `json:"alliance_boost_count,omitempty"`
	AllianceBoosted     []int  `json:"alliance_boosted,omitempty"`
	// 每个 UTC 日最多一愿、三次助力和一次领取，保留请求号与摘要，通用收据被挤出后仍可核对。
	AllianceWishRequests map[string]string `json:"alliance_wish_requests,omitempty"`
	// 灵礼的投赠与领取收据跟随掌门，退盟时不会随成员行删除。
	AllianceGift *AllianceGiftRecord `json:"alliance_gift,omitempty"`
	// 传功、参悟各保留一张当日收据。退盟撤帖，个人日限与累计授业次数仍在。
	AllianceMentor *AllianceMentorRecord `json:"alliance_mentor,omitempty"`
	// AstrolabeDay、AstrolabeWeek 与 AstrolabeTierMask 是星盘共建的紧凑个人资格，兼容 SaveSchema 23 旧档。
	AstrolabeDay      string `json:"astrolabe_day,omitempty"`
	AstrolabeWeek     string `json:"astrolabe_week,omitempty"`
	AstrolabeTierMask int    `json:"astrolabe_tier_mask,omitempty"`
	// Garden 是掌门亲手打理的灵田，Rare 是灵田种出来的灵药。
	Garden Garden         `json:"garden"`
	Rare   map[string]int `json:"rare,omitempty"`
	// 最近一次驱护的 UTC 日期独立于短期请求收据。徽章从永久次数推算。
	GardenWardLast  *GardenWardReport `json:"garden_ward_last,omitempty"`
	GardenWardCount int               `json:"garden_ward_count,omitempty"`
	// GardenBrew keeps only the public daily prefix. The target is derived from
	// the player id and UTC date and is never persisted before the puzzle ends.
	GardenBrewDay      string               `json:"garden_brew_day,omitempty"`
	GardenBrewDone     bool                 `json:"garden_brew_done,omitempty"`
	GardenBrewAttempts []GardenBrewRecord   `json:"garden_brew_attempts,omitempty"`
	GardenBrewReward   *GardenBrewReward    `json:"garden_brew_reward,omitempty"`
	GardenBrewCount    int                  `json:"garden_brew_count,omitempty"`
	MarketAppraise     *MarketAppraiseState `json:"market_appraise,omitempty"`
	// Daily 是今天的功课。主角身份、洞府和当日契约决定的抽取条件不存档。
	Daily          Daily `json:"daily"`
	hasHero        bool
	inSect         bool
	caveMaxed      bool
	bountySpent    bool
	sectTasksSpent bool
	// Back 是最近一次离开超过离线结算上限以后回来的那一次，问道页顶上据此说明补算了多少(见 Agenda)。
	Back *Comeback `json:"back,omitempty"`
	// Officers 是执事堂的四处执事位(职位键 -> 弟子编号)。
	Officers map[string]int `json:"officers,omitempty"`
	// PendingStory 是等待掌门抉择的弟子奇遇；Chronicles 是永久刻录的山门纪事碑。
	PendingStory *DiscipleStory   `json:"pending_story,omitempty"`
	Chronicles   []ChronicleEntry `json:"chronicles,omitempty"`
	// GrandArray 是宗门护山大阵(主殿 3 级解锁，0..5 级与五行阵势)。
	GrandArray *GrandArray `json:"grand_array,omitempty"`
	// Expedition 是正在进行中的三阶段苍穹远征；ExpeditionClears 是累计通关次数，ExpeditionDay/Runs 记当日出发次数。
	Expedition       *Expedition `json:"expedition,omitempty"`
	ExpeditionClears int         `json:"expedition_clears,omitempty"`
	ExpeditionDay    string      `json:"expedition_day,omitempty"`
	ExpeditionRuns   int         `json:"expedition_runs,omitempty"`
	// Manuals 是藏经楼自创镇派秘卷(主殿 4 级解锁，最多 3 部，每部 1..5 级)。
	Manuals []*SectManual `json:"manuals,omitempty"`
	// 首次温书或领印时才写入，兼容 SaveSchema 23 旧档。
	TomeStudy *TomeStudyRecord `json:"tome_study,omitempty"`
	// Spirit Spring 是每日一次的宗门福地仪式。字段可缺省，兼容 SaveSchema 23 旧档。
	SpringDay    string        `json:"spring_day,omitempty"`
	SpringStreak int           `json:"spring_streak,omitempty"`
	SpringLast   *SpringReport `json:"spring_last,omitempty"`
	// 传功纪要按新到旧排列，首条同时记录最近一次传功的 UTC 日期。
	MentorRecords []MentorRecord `json:"mentor_records,omitempty"`
	Haggle        *HaggleBooth   `json:"haggle,omitempty"`
	// 首次温养时才创建，按 UTC 日覆盖，旧档无需迁移。
	AlchemyHearth *AlchemyHearth `json:"alchemy_hearth,omitempty"`
	// 论道台与每日功课分开计日，UTC 零时换签。
	DaoRiddle *DaoRiddleRecord `json:"dao_riddle,omitempty"`
	// 功德碑只留最近一次领俸的 UTC 日期与实收，功德分和封号随宗门现状推算。
	MeritDay  string `json:"merit_day,omitempty"`
	MeritGain *Cost  `json:"merit_gain,omitempty"`
	// DiscipleStudy 是每日一次的两名弟子结伴游学。字段按日覆盖，旧存档缺省为空。
	DiscipleStudyDay  string               `json:"disciple_study_day,omitempty"`
	DiscipleStudyLast *DiscipleStudyReport `json:"disciple_study_last,omitempty"`
	// 山门景致仅改变外观。旧档缺省为青云竹苑，Themes 只保存额外解锁的景致。
	Theme  string   `json:"theme,omitempty"`
	Themes []string `json:"themes,omitempty"`
	// PatrolBounty 是每日巡山悬赏的 UTC 日状态。收据环会淘汰旧请求，
	// 因此当天的请求指纹与实收也跟随宗门保存，防止重发重复领奖。
	PatrolDay           string `json:"patrol_day,omitempty"`
	PatrolClaimed       bool   `json:"patrol_claimed,omitempty"`
	PatrolClaimSector   int    `json:"patrol_claim_sector,omitempty"`
	PatrolClaimDisciple int    `json:"patrol_claim_disciple,omitempty"`
	PatrolRequestID     string `json:"patrol_request_id,omitempty"`
	PatrolRequestSum    string `json:"patrol_request_sum,omitempty"`
	PatrolGain          *Cost  `json:"patrol_gain,omitempty"`
	PatrolBonusPct      int    `json:"patrol_bonus_pct,omitempty"`
	PatrolCount         int    `json:"patrol_count,omitempty"`
	PatrolMilestoneMask uint8  `json:"patrol_milestone_mask,omitempty"`
	// 首次计分才写入本周进度，未参与的 SaveSchema 23 旧档保持空值。
	WeeklyExamWeek         string            `json:"weekly_exam_week,omitempty"`
	WeeklyExamProgress     [examSubjects]int `json:"weekly_exam_progress,omitzero"`
	WeeklyExamMask         uint8             `json:"weekly_exam_mask,omitempty"`
	WeeklyExamPerfectWeeks int               `json:"weekly_exam_perfect_weeks,omitempty"`
	examContext            weeklyExamContext
}

// Comeback 是离开很久以后回来的一次结算：Since 是离开前最后一次结算的时间，At 是回来结算的时间；离线最多补算
// OfflineCap，Res 是这一次补算的宗门产出。主角的闭关修为也同样只补算 OfflineCap。
type Comeback struct {
	Since int64 `json:"since"`
	At    int64 `json:"at"`
	Res   Cost  `json:"res"`
}

// startBuildings 是开宗立派时的建筑：主殿、灵田、聚灵阵各一级。
var startBuildings = map[string]int{BuildingHall: 1, BuildingField: 1, BuildingArray: 1}

// NewSect 开宗立派：主殿、灵田、聚灵阵各一级，两名弟子(上品与良品资质)，一些灵石灵草与两颗回春丹。第一件奇遇半小时后出现。
func NewSect(seed uint64, now int64) *Sect {
	s := &Sect{
		Version:     StateVersion,
		Rng:         Rng{S: seed},
		Created:     now,
		Last:        now,
		Buildings:   maps.Clone(startBuildings),
		Res:         Cost{Stone: 200, Herb: 100},
		Pills:       map[string]int{PillHeal: 2},
		NextId:      1,
		Missions:    []*Mission{},
		NextEventAt: now + 30*60,
		Log:         []Ev{},
		Items:       map[string]int{},
		Rare:        map[string]int{},
	}
	s.normalizeGarden()
	for _, talent := range []int{3, 2} {
		c := s.newCandidate()
		c.Talent, c.Layer = talent, 1
		s.addDisciple(c, now)
	}
	s.refreshRecruits(now)
	return s
}

// ParseSect 从问道的存档里读出宗门，还没有宗门时返回 nil。只读的地方用它；要改写存档用 ParseSave 再 Save.Encode。
func ParseSect(data string) (*Sect, error) {
	save, err := ParseSave(data)
	if err != nil {
		return nil, err
	}
	return save.Sect, nil
}

// 游戏日和周键按固定宽度比较。损坏的旧键不能永久锁住后续日限。
func validGameDay(day string) bool {
	d, err := time.Parse(time.DateOnly, day)
	return err == nil && d.Year() >= 1000
}

func savedGameDay(day string) string {
	if validGameDay(day) {
		return day
	}
	return ""
}

// 四位年份是存档日键和周键可按字典序比较的前提。
const lastGameSecond int64 = 253402300799 // UTC 9999-12-31 23:59:59

func (s *Sect) clockAhead(now int64) bool {
	return now < max(0, s.Created, s.Last) || now > lastGameSecond
}

func (c *Candidate) valid() bool {
	return c != nil && c.Talent > 0 && c.Talent < len(talentMult) && c.Layer >= 1 && c.Layer <= MaxLayer && c.Element >= 0 && c.Element < Elements
}

// normalize 校验存档中的师承与共用编号，补上省略的空表。
func (s *Sect) normalize() error {
	if s.Last < 0 {
		return errors.New("sect: negative settlement time")
	}
	teachers := make(map[int]int, len(s.Disciples))
	maxId := 0
	for i, d := range s.Disciples {
		if d == nil || d.Id <= 0 || d.Injured < 0 {
			return fmt.Errorf("sect: invalid disciples[%d]", i)
		}
		if _, ok := teachers[d.Id]; ok {
			return fmt.Errorf("sect: duplicate disciple id %d", d.Id)
		}
		if d.Realm < 0 || d.Realm > MaxRealm || d.Layer < 0 || d.Layer > MaxLayer || d.Talent < 0 || d.Talent >= len(talentMult) || d.Element < 0 || d.Element >= Elements || d.Exp < 0 {
			return fmt.Errorf("sect: invalid cultivation at disciples[%d]", i)
		}
		// 早期存档可能省略 1 级初始值。
		d.Layer = max(1, d.Layer)
		d.Talent = max(1, d.Talent)
		d.Exp = min(d.Exp, ExpNeed(d.Realm, d.Layer))
		teachers[d.Id] = d.TeacherId
		// 师长离宗后，仍有徒弟记着他的编号，不能再分给新弟子。
		maxId = max(maxId, d.Id, d.TeacherId, d.Mission)
	}
	// 标记每条师承链的起点。遇到其他链已核验的部分或已离宗的师长即可停止。
	visited := make(map[int]int, len(teachers))
	for id, teacher := range teachers {
		if teacher == 0 {
			continue
		}
		for current := id; current != 0; current = teachers[current] {
			if visited[current] == id {
				return fmt.Errorf("sect: cyclic lineage at disciple %d", current)
			}
			if visited[current] != 0 {
				break
			}
			visited[current] = id
		}
	}
	for i, m := range s.Missions {
		if m == nil {
			return fmt.Errorf("sect: invalid missions[%d]", i)
		}
		maxId = max(maxId, m.Id)
	}
	// 未解锁的秘卷也保留编号。先计入全部有效编号，再补发缺失或重复的编号。
	maxId = max(maxId, s.normalizeManuals())
	if maxId == math.MaxInt {
		return errors.New("sect: id space exhausted")
	}
	s.NextId = max(s.NextId, maxId+1)
	for _, m := range s.Manuals {
		if m.Id != 0 {
			continue
		}
		if !s.canAllocateIds(1) {
			return errors.New("sect: id space exhausted")
		}
		m.Id = s.NextId
		s.NextId++
	}
	if s.Buildings == nil {
		s.Buildings = map[string]int{}
	}
	for key, level := range s.Buildings {
		if _, ok := buildingSpecs[key]; ok && (level < 0 || level > MaxBuildingLevel) {
			return fmt.Errorf("sect: invalid building level %s", key)
		}
	}
	for i, c := range s.Recruits {
		if !c.valid() {
			s.Recruits[i] = nil
		}
	}
	if s.Pills == nil {
		s.Pills = map[string]int{}
	}
	if s.Items == nil {
		s.Items = map[string]int{}
	}
	if s.Rare == nil {
		s.Rare = map[string]int{}
	}
	if s.SpringStreak < 0 || s.SpringStreak > 7 {
		s.SpringStreak = 0
	}
	if s.PatrolCount < 0 {
		s.PatrolCount = 0
	}
	s.PatrolMilestoneMask &= (1 << len(PatrolBountyMilestones)) - 1
	if s.PatrolBonusPct < 0 || s.PatrolBonusPct > PatrolBountyBonusPct {
		s.PatrolBonusPct = 0
	}
	for i, n := range s.WeeklyExamProgress {
		s.WeeklyExamProgress[i] = min(max(0, n), examLimit)
	}
	s.WeeklyExamMask &= (1 << WeeklyExamTierCount) - 1
	s.WeeklyExamPerfectWeeks = max(0, s.WeeklyExamPerfectWeeks)
	s.MentorRecords = normalizeMentorRecords(s.MentorRecords)
	for _, d := range s.Disciples {
		d.Insight = min(max(d.Insight, 0), mentorPreview.InsightMax)
		if d.Generation < 1 {
			d.Generation = 1
		}
		if d.Charm < CharmNone || d.Charm > CharmJade {
			d.Charm = CharmNone
		}
		if s.Expedition == nil && d.Mission == ExpeditionMissionMarker {
			d.Mission = 0
		} else if s.inExpedition(d.Id) {
			d.Mission = ExpeditionMissionMarker
		}
	}
	if s.GrandArray != nil {
		s.GrandArray.Level = min(max(s.GrandArray.Level, 0), GrandArrayMaxLevel)
		if s.GrandArray.Element < 0 || s.GrandArray.Element >= Elements {
			s.GrandArray.Element = GrandArrayMetal
		}
	}
	s.normalizeGarden()
	s.normalizeGardenBrew()
	s.normalizeMarketAppraise()
	return nil
}

// Cap 是弟子上限：主殿每级多一名。
func (s *Sect) Cap() int { return 2 + min(max(s.Buildings[BuildingHall], 0), MaxBuildingLevel) }

// MissionSlots 是同时能派出几支历练队伍：主殿每三级多一支。
func (s *Sect) MissionSlots() int {
	return 1 + min(max(s.Buildings[BuildingHall], 0), MaxBuildingLevel)/3
}

func (s *Sect) disciple(id int) *Disciple {
	for _, d := range s.Disciples {
		if d != nil && d.Id == id {
			return d
		}
	}
	return nil
}

// home 表示弟子在宗门里且没有受伤，可以派去历练、比斗或突破。
func (d *Disciple) home(now int64) bool { return d.Mission == 0 && d.Outpost == 0 && d.Injured <= now }

// 旧档中的个人标记可能缺失。结算时只排除本次历练，其他动作须核对所有在外名单。
func (s *Sect) assignedElsewhere(id int, current *Mission) bool {
	if s.inExpedition(id) {
		return true
	}
	for _, mission := range s.Missions {
		if mission != nil && mission != current && slices.Contains(mission.Team, id) {
			return true
		}
	}
	return false
}

func (s *Sect) challengeFighters(team []int, now int64) ([]*Fighter, error) {
	fighters, err := s.teamFighters(team, now)
	if err != nil {
		return nil, err
	}
	for _, f := range fighters {
		if f.Power <= 0 || s.assignedElsewhere(f.Id, nil) {
			return nil, ErrUnavailable
		}
	}
	return fighters, nil
}

// Power 是弟子的战力：境界与层数，乘资质、藏经阁与好战的加成。
func (s *Sect) Power(d *Disciple) int {
	if d == nil || d.Realm < 0 || d.Realm > MaxRealm || d.Talent < 1 || d.Talent >= len(talentMult) || d.Layer < 1 || d.Layer > MaxLayer {
		return 0
	}
	power := realmPower[d.Realm] * (1 + 0.1*float64(d.Layer-1)) * talentMult[d.Talent] * (1 + libraryPower*float64(min(max(s.Buildings[BuildingLibrary], 0), MaxBuildingLevel)))
	if d.Trait == TraitBrave {
		power *= braveCombat
	}
	return int(math.Round(power))
}

// cultivateRate 是弟子没有受伤时每小时的修为：资质、勤奋、聚灵阵、护山大阵(癸水)与差事(帮工只有一半)。
func (s *Sect) cultivateRate(d *Disciple, job string) float64 {
	return s.cultivateRateWithBonuses(d, job, s.ManualBonuses().CultivatePct, s.GrandArrayBonuses().CultivatePct)
}

func (s *Sect) cultivateRateWithBonuses(d *Disciple, job string, manualPct, arrayPct int) float64 {
	if d.Talent < 1 || d.Talent >= len(talentMult) {
		return 0
	}
	rate := baseExpPerHour * talentMult[d.Talent] * (1 + arrayCultivate*float64(min(max(s.Buildings[BuildingArray], 0), MaxBuildingLevel)))
	if d.Trait == TraitDiligent {
		rate *= diligentExp
	}
	if job != JobCultivate || d.Outpost != 0 {
		rate *= workExp
	}
	if arrayPct > 0 {
		rate *= 1 + float64(arrayPct)/100
	}
	if manualPct > 0 {
		rate *= 1 + float64(manualPct)/100
	}
	if pct := charmCultivatePct(d.Charm); pct > 0 {
		rate *= 1 + float64(pct)/100
	}
	return rate
}

// BreakChance 是弟子现在突破的成功率(%)，pill 表示服破境丹。
func BreakChance(d *Disciple, pill bool) int {
	if d.Realm < 0 || d.Realm >= MaxRealm || d.Talent < 1 || d.Talent >= len(talentMult) {
		return 0
	}
	chance := breakBase[d.Realm] + (d.Talent-3)*breakTalent
	if d.Trait == TraitSteady {
		chance += breakSteady
	}
	if pill {
		chance += breakPill
	}
	return min(max(chance, 5), breakMax)
}

// Bottleneck 表示弟子修到了本境界第九层圆满，要突破才能继续。
func (d *Disciple) Bottleneck() bool {
	return d.Layer == MaxLayer && d.Exp >= ExpNeed(d.Realm, d.Layer)
}

// addExp 加修为并自动升层；第九层修满后修为不再增加，等突破。
func (s *Sect) addExp(d *Disciple, gain float64) []Ev {
	if gain <= 0 || math.IsNaN(gain) || d.Layer < 1 || d.Layer > MaxLayer || d.Bottleneck() {
		return nil
	}
	var evs []Ev
	d.Exp += gain
	layers := 0
	for {
		need := ExpNeed(d.Realm, d.Layer)
		// 伤愈点分段累加会留下浮点尾差，升层和圆满按同一阈值归整。
		if math.Abs(d.Exp-need) < 1e-9 {
			d.Exp = need
		}
		if d.Layer >= MaxLayer || d.Exp < need {
			break
		}
		d.Exp -= need
		d.Layer++
		layers++
	}
	if layers > 0 {
		evs = append(evs, Ev{K: "layer", Who: &d.Name, N: layers})
	}
	if d.Bottleneck() {
		d.Exp = ExpNeed(d.Realm, d.Layer)
		if d.Realm < MaxRealm {
			evs = append(evs, Ev{K: "bottleneck", Who: &d.Name})
		}
	}
	return evs
}

// Rates 是每小时的产出。帮工按 at 时刻在宗门里、没受伤的弟子计算。
type Rates struct {
	Stone float64 `json:"stone"`
	Herb  float64 `json:"herb"`
	Ore   float64 `json:"ore"`
}

func (s *Sect) Rates(at int64) Rates {
	return s.rates(at, s.GrandArrayBonuses(), s.ManualBonuses())
}

func (s *Sect) rates(at int64, arrBonus GrandArrayBonuses, manual ManualBonuses) Rates {
	var array, field, mine float64
	for _, d := range s.Disciples {
		if d.Job == JobCultivate || !d.home(at) || s.assignedElsewhere(d.Id, nil) {
			continue
		}
		b := workerBonus + workerRealmBonus*float64(d.Realm)
		if d.Trait == TraitClever {
			b *= 1 + cleverBonus
		}
		switch d.Job {
		case JobArray:
			array += b
		case JobField:
			field += b
		case JobMine:
			mine += b
		}
	}
	level := func(b string) float64 { return float64(min(max(s.Buildings[b], 0), MaxBuildingLevel)) }
	alliance := 1 + AllianceBonusPerLevel*float64(min(max(s.AllianceLevel, 0), AllianceMaxLevel))
	manualProdMult := 1 + float64(manual.ProdPct)/100
	stoneOreMult := (1 + float64(arrBonus.StoneOrePct)/100) * manualProdMult
	herbMult := (1 + float64(arrBonus.HerbProdPct)/100) * manualProdMult
	rate := Rates{
		Stone: (hallStonePerLevel*level(BuildingHall) + arrayStonePerLevel*level(BuildingArray)*(1+array)) * alliance * stoneOreMult,
		Herb:  fieldHerbPerLevel * level(BuildingField) * (1 + field) * alliance * herbMult,
		Ore:   mineOrePerLevel * level(BuildingMine) * (1 + mine) * alliance * stoneOreMult,
	}
	if len(s.Outposts) == 0 {
		return rate
	}
	for region := 1; region < len(Regions); region++ {
		outpost := s.outpostRate(region, at)
		rate.Stone += outpost.Stone
		rate.Herb += outpost.Herb
		rate.Ore += outpost.Ore
	}
	return rate
}

// 预览和正式结算共用相同的伤愈分段与零头算法。只对值副本结算产出，不触及弟子与随机源。
func (s *Sect) projectedStock(now int64) Cost {
	if now <= s.Last || s.Last < 0 || s.clockAhead(now) {
		return s.Res
	}
	preview := *s
	preview.produce(max(s.Last, now-OfflineCap), now, s.GrandArrayBonuses(), s.ManualBonuses())
	return preview.Res
}

func (s *Sect) produce(from, now int64, array GrandArrayBonuses, manual ManualBonuses) {
	gain := func(stock *int, frac *float64, amount float64) {
		if *frac < -1e-9 || *frac >= 1 || math.IsNaN(*frac) {
			*frac = 0
		}
		*frac += amount
		// 留一点余量：每秒结算一次累加几千次，浮点误差会让刚好满一个的零头差一丝。
		whole := math.Floor(*frac + 1e-9)
		// 先按库存余量结算离线产出，避免满仓在温书、领印等行动前回绕成负数。
		if whole >= float64(math.MaxInt) {
			*stock = math.MaxInt
			*frac = 0
			return
		}
		*stock += stockGain(*stock, max(0, int(whole)))
		*frac -= whole
	}
	// 伤愈会恢复宗门帮工和下院的产出；按这些边界积分，避免整段离线都套用起点的低速率。
	for at := from; at < now; {
		until := now
		for _, d := range s.Disciples {
			if d.Injured > at && d.Injured < until {
				until = d.Injured
			}
		}
		rates := s.rates(at, array, manual)
		hours := float64(until-at) / 3600
		gain(&s.Res.Stone, &s.Carry.Stone, rates.Stone*hours)
		gain(&s.Res.Herb, &s.Carry.Herb, rates.Herb*hours)
		gain(&s.Res.Ore, &s.Carry.Ore, rates.Ore*hours)
		at = until
	}
}

// Tick 结算从上次到 now 的产出与修炼(最多 OfflineCap 秒)，到点换招募候选、出现新的奇遇。
func (s *Sect) Tick(now int64) []Ev {
	if s.Last < 0 || now <= s.Last || s.clockAhead(now) {
		return nil
	}
	from := max(s.Last, now-OfflineCap)
	elapsed := now - from
	before := s.Res
	array, manual := s.GrandArrayBonuses(), s.ManualBonuses()
	s.produce(from, now, array, manual)
	if from > s.Last {
		s.Back = &Comeback{Since: s.Last, At: now,
			Res: Cost{Stone: s.Res.Stone - before.Stone, Herb: s.Res.Herb - before.Herb, Ore: s.Res.Ore - before.Ore}}
	}

	var evs []Ev
	teachOfficer, teachOfficerPct := s.teachingOfficerBase()
	for _, d := range s.Disciples {
		if d.Mission != 0 || s.assignedElsewhere(d.Id, nil) {
			continue
		}
		rate := s.naturalCultivationRate(d, manual.CultivatePct, array.CultivatePct)
		var exp float64
		if teachOfficer == nil || teachOfficerPct <= 0 {
			injured := min(max(d.Injured, from), now) - from
			exp = rate * (float64(elapsed-injured) + injuredExp*float64(injured)) / 3600
		} else {
			// 按弟子与传功长老的伤愈边界精确分段积分，保证长老受伤期间暂停、伤愈后生效且分次结算结果一致。
			for at := from; at < now; {
				until := now
				if d.Injured > at && d.Injured < until {
					until = d.Injured
				}
				if teachOfficer.Injured > at && teachOfficer.Injured < until {
					until = teachOfficer.Injured
				}
				dFactor := 1.0
				if at < d.Injured {
					dFactor = injuredExp
				}
				oMult := 1.0
				if at >= teachOfficer.Injured {
					oMult = 1 + float64(teachOfficerPct)/100
				}
				exp += rate * dFactor * oMult * float64(until-at) / 3600
				at = until
			}
		}
		if teacher := s.teachingTeacher(d); teacher != nil {
			// 只有师徒同时痊愈后的交集时段有授业，分段结算与整段结算一致。
			healthy := now - min(max(from, d.Injured, teacher.Injured), now)
			exp += rate * float64(healthy) / 3600 * TeachingBonus / 100
		}
		evs = append(evs, s.addExp(d, exp)...)
	}
	// 散修与宗门弟子的储物处(没开宗)不招人、不出奇遇。
	if now >= s.RecruitAt && s.IsFounded() {
		s.refreshRecruits(now)
	}
	if s.Event == nil && now >= s.NextEventAt && s.IsFounded() {
		s.spawnEvent(now)
	}
	s.Last = now
	s.record(now, evs)
	return evs
}

// record 把重要的事记进大事记，只留最近 MaxLog 条。
func (s *Sect) record(now int64, evs []Ev) {
	for _, ev := range evs {
		if !logKinds[ev.K] {
			continue
		}
		ev.At = now
		if ev.Who != nil {
			who := *ev.Who
			ev.Who = &who
		}
		s.Log = append(s.Log, ev)
	}
	if len(s.Log) > MaxLog {
		s.Log = slices.Clone(s.Log[len(s.Log)-MaxLog:])
	}
}

func (s *Sect) afford(c Cost) bool {
	return c.nonNegative() && s.Res.Stone >= c.Stone && s.Res.Herb >= c.Herb && s.Res.Ore >= c.Ore && s.Res.Rep >= c.Rep
}

// pay 扣掉一笔花费，不够时什么都不扣。
func (s *Sect) pay(c Cost) error {
	if !s.afford(c) {
		return ErrCost
	}
	s.Res.Stone -= c.Stone
	s.Res.Herb -= c.Herb
	s.Res.Ore -= c.Ore
	s.Res.Rep -= c.Rep
	return nil
}

// gain 加一笔资源(可以为负，扣到 0 为止)，返回实际增减。
func (s *Sect) gain(c Cost) []Ev {
	var evs []Ev
	add := func(stock *int, n int, key string) {
		if *stock < 0 {
			return
		}
		n = min(max(n, -*stock), math.MaxInt-*stock)
		if n == 0 {
			return
		}
		*stock += n
		evs = append(evs, Ev{K: "res", S: key, N: n})
	}
	add(&s.Res.Stone, c.Stone, "stone")
	add(&s.Res.Herb, c.Herb, "herb")
	add(&s.Res.Ore, c.Ore, "ore")
	add(&s.Res.Rep, c.Rep, "rep")
	return evs
}

func (s *Sect) newCandidate() *Candidate {
	name := [3]int{s.Rng.Intn(NameSurnames), s.Rng.Intn(NameGivens), -1}
	if s.Rng.Chance(60) {
		name[2] = s.Rng.Intn(NameGivens)
	}
	return &Candidate{
		Name:    name,
		Element: s.Rng.Intn(Elements),
		Talent:  1 + pickWeighted(&s.Rng, recruitTalentWeights),
		Trait:   Traits[s.Rng.Intn(len(Traits))],
		Layer:   s.Rng.Range(1, 3),
	}
}

func (s *Sect) refreshRecruits(now int64) {
	s.Recruits = make([]*Candidate, RecruitCount)
	for i := range s.Recruits {
		s.Recruits[i] = s.newCandidate()
	}
	s.RecruitAt = now + RecruitInterval
}

func (s *Sect) canAllocateIds(count int) bool {
	return s.NextId > 0 && s.NextId <= math.MaxInt-count
}

func (s *Sect) addDisciple(c *Candidate, now int64) *Disciple {
	d := &Disciple{Id: s.NextId, Name: c.Name, Element: c.Element, Talent: c.Talent, Trait: c.Trait,
		Layer: c.Layer, Job: JobCultivate, Joined: now, Generation: 1}
	s.NextId++
	s.Disciples = append(s.Disciples, d)
	return d
}

// RecruitCost 是招募一名候选弟子的花费。
func RecruitCost(c *Candidate) Cost {
	if c == nil || c.Talent < 1 || c.Talent >= len(recruitStone) {
		return Cost{}
	}
	return Cost{Stone: recruitStone[c.Talent], Rep: recruitRep[c.Talent]}
}

// Action 是掌门的一次操作。
type Action struct {
	Type     string `json:"action"`
	Building string `json:"building"`
	Disciple int    `json:"disciple"`
	Job      string `json:"job"`
	Pill     string `json:"pill"`
	Count    int    `json:"count"`
	Mission  string `json:"mission"`
	Team     []int  `json:"team"`
	Id       int    `json:"id"`
	Index    int    `json:"index"`
	Choice   int    `json:"choice"`
	UsePill  bool   `json:"use_pill"`
	Item     string `json:"item"`
	Crop     string `json:"crop"`
	Post     string `json:"post,omitempty"`
	Option   string `json:"option,omitempty"`
	Style    string `json:"style,omitempty"`
	Element  int    `json:"element,omitempty"`
	// Sector is a pointer so a missing or null sector cannot be confused with
	// the valid east-route value 0.
	Sector *int   `json:"sector,omitempty"`
	Key    string `json:"key,omitempty"`
	Name   string `json:"name,omitempty"`
	// Milestone is an optional zero-based almanac tier. It accepts a number or a
	// tier key from lightweight clients. Index and Count remain accepted for
	// clients that reuse the garden action shape.
	Milestone any `json:"milestone,omitempty"`
	// ExpectedLevel 是研习秘卷时页面展示的当前重数。
	ExpectedLevel int `json:"expected_level,omitempty"`
	// 畦田和药剂都从 0 编号，缺省或 null 表示尚未选择。
	Bed    *int   `json:"bed,omitempty"`
	Ward   *int   `json:"ward,omitempty"`
	Ratios []*int `json:"ratios,omitempty"`
	// UserID is supplied by the controller and deliberately excluded from saves
	// and receipt payloads. It is part of the daily deterministic puzzle key.
	UserID int `json:"-"`
	// ExpectedDay 沿用对应视图的日期。灵泉按游戏中心日期，传功、游学、游商、温养、论道、温书、护园与功德碑按 UTC 换日。
	ExpectedDay string `json:"expected_day,omitempty"`
	Tier        int    `json:"tier,omitempty"`
	// 结伴游学可用 disciples 传入两名弟子编号。胜地编号从 0 起，接口另行校验是否提供。
	// 省略零值以保持旧宗门操作的收据摘要不变。
	Disciples []int  `json:"disciples,omitempty"`
	Route     int    `json:"route,omitempty"`
	Slot      *int   `json:"slot,omitempty"`
	Flame     string `json:"flame,omitempty"`
	// RequestId 是页面给这次操作的编号，见 Save.Admit。
	RequestId string `json:"request_id,omitempty"`
	// RunId 与 ExpectedStage 防止旧页面推进另一支远征或跳过重数。
	RunId         *string `json:"run_id,omitempty"`
	ExpectedStage *int    `json:"expected_stage,omitempty"`
}

// Tick 只原地修改弟子的层数与修为，其余变更是值字段、追加日志或换新候选和奇遇。
// 动作自身先校验再写入。拒绝动作时还原结算，保留外部持有的弟子指针。
func (s *Sect) guardSettlement(err *error) func() {
	before := *s
	disciples := make([]Disciple, len(s.Disciples))
	for i, d := range s.Disciples {
		disciples[i] = *d
	}
	return func() {
		if *err == nil {
			return
		}
		*s = before
		for i, d := range s.Disciples {
			*d = disciples[i]
		}
	}
}

// Apply 先结算到 now，再执行操作，返回这期间发生的事。拒绝动作时撤回本次结算。
func (s *Sect) Apply(a Action, now int64) ([]Ev, error) {
	return s.ApplyWithHero(a, now, nil)
}

// ApplyWithHero 将温书心得记入同一存档的主角修为。旧宗门可以没有主角。
func (s *Sect) ApplyWithHero(a Action, now int64, hero *Hero) ([]Ev, error) {
	return (&Save{Sect: s, Hero: hero}).ApplySectAction(a, now)
}

// ApplySectAction 在所有成功分支汇合后计分，包含护园、游学等提前返回的动作。
// 对允许继续执行的旧操作，心跳或修炼时间领先时也不倒记本周考核。
func (sv *Save) ApplySectAction(a Action, now int64) (events []Ev, err error) {
	if sv == nil || sv.Sect == nil {
		return nil, ErrUnavailable
	}
	// 迟到的心跳只读现状，不能以未来的结算时间补触发山门纪事。
	if a.Type == "sync" && sv.ActivityClockAhead(now) {
		return nil, nil
	}
	if now > sv.Sect.Last && a.Type != "sync" {
		defer sv.Sect.guardSettlement(&err)()
	}
	if sv.Hero != nil && sv.Hero.Battle != nil {
		team := sv.Hero.Battle.Team
		switch a.Type {
		case "dismiss", "assign", "breakthrough", "use_pill", "mentor_teach":
			if slices.Contains(team, a.Disciple) {
				return nil, ErrUnavailable
			}
		case "dispatch", "start_expedition":
			for _, id := range a.Team {
				if slices.Contains(team, id) {
					return nil, ErrUnavailable
				}
			}
		}
	}
	events, err = sv.Sect.applyAction(a, now, sv.Hero)
	if err == nil {
		sv.recordWeeklyExam(a.Type, events, now)
	}
	return events, err
}

func (s *Sect) applyAction(a Action, now int64, hero *Hero) ([]Ev, error) {
	if now < 0 || now > lastGameSecond {
		return nil, ErrStaleState
	}
	if a.Type == "disciple_study" {
		return s.discipleStudy(a, now, hero)
	}
	if s.clockAhead(now) {
		// 既有奇遇和功课已有独立的完成标记，允许结清，但后续时间不能倒退。
		switch a.Type {
		case "event", "daily_claim", "daily_claim_all", "daily_chest":
			now = max(s.Last, now)
			if s.clockAhead(now) {
				return nil, ErrStaleState
			}
		case "mentor_teach", "tome_study":
			return nil, ErrUnavailable
		default:
			return nil, ErrStaleState
		}
	}
	if a.Type == "tome_study" || a.Type == "tome_milestone_claim" {
		return s.applyTomeStudy(a, now, hero)
	}
	if a.Type == "mentor_teach" {
		if s.assignedElsewhere(a.Disciple, nil) {
			return nil, ErrUnavailable
		}
		return s.mentorTeach(a, now)
	}
	if a.Type == "garden_ward" {
		return s.gardenWard(a, now)
	}
	if a.Type == "garden_brew" {
		return s.gardenBrew(a, now)
	}
	// 旧客户端可省略任意一项；显式传入空编号或零阶段也必须校验。
	if a.Type == "expedition_step" && (a.RunId != nil || a.ExpectedStage != nil) {
		exp := s.Expedition
		if exp == nil || (a.RunId != nil && *a.RunId != expeditionRunID(exp)) ||
			(a.ExpectedStage != nil && *a.ExpectedStage != exp.Stage) {
			return nil, ErrStaleState
		}
	}
	if a.Type == "dao_riddle" {
		return s.answerDaoRiddle(a, now)
	}
	if a.Type == "merit_stipend" {
		return s.claimMeritStipend(a.ExpectedDay, now)
	}
	if a.Type == "patrol_bounty" {
		return s.claimPatrolBounty(a, now, hero)
	}
	// 灵泉请求的日期先于 Tick 校验。过期页面不能因为一次拒绝而推进宗门产出、修炼或招募状态。
	if a.Type == "spring_draw" {
		if err := s.validateSpiritSpringDay(a.ExpectedDay, spiritSpringDay(now)); err != nil {
			return nil, err
		}
	}
	if a.Type == "haggle_bid" || a.Type == "haggle_buy" {
		if !s.IsFounded() {
			return nil, ErrUnavailable
		}
		if a.ExpectedDay != haggleDay(now) || s.Haggle == nil || s.Haggle.Day != a.ExpectedDay {
			return nil, ErrStaleState
		}
	}
	evs := s.Tick(now)
	// 还没开宗时只能看看、做每日功课；建筑、弟子、派遣、灵田这些要开宗立派以后才有。
	if !s.IsFounded() && a.Type != "sync" && a.Type != "daily_claim" && a.Type != "daily_claim_all" && a.Type != "daily_chest" && a.Type != "daily_reroll" {
		return nil, ErrUnavailable
	}
	var more []Ev
	var err error
	switch a.Type {
	case "sync":
	case "upgrade":
		more, err = s.upgrade(a.Building)
	case "assign":
		err = s.assign(a.Disciple, a.Job, now)
	case "craft":
		more, err = s.craft(a.Pill, a.Count)
	case "use_pill":
		more, err = s.usePill(a.Pill, a.Disciple, now)
	case "breakthrough":
		more, err = s.breakthrough(a.Disciple, a.UsePill, now)
	case "dispatch":
		err = s.dispatch(a.Mission, a.Team, now)
	case "claim":
		more, err = s.claim(a.Id, now)
	case "claim_all":
		more, err = s.claimAll(now)
	case "recall":
		err = s.recall(a.Id)
	case "recruit":
		more, err = s.recruit(a.Index, now)
	case "refresh":
		err = s.pay(Cost{Stone: RecruitRefreshCost})
		if err == nil {
			s.refreshRecruits(now)
		}
	case "dismiss":
		more, err = s.dismiss(a.Disciple)
	case "event":
		// 这两种损失在奇遇内部先乘百分数再整除，须在掷骰和扣款前排除乘积越界。
		if e := s.Event; e != nil {
			switch {
			case e.Key == "raid" && a.Choice == 0 && s.Res.Stone > math.MaxInt/15,
				e.Key == "pest" && a.Choice == 1 && s.Res.Herb > math.MaxInt/40:
				return nil, ErrItemLimit
			case e.Key == "treasure" && a.Choice == 0:
				if !canReceiveOne(s.Pills[PillBreak]) || (s.Buildings[BuildingHall] >= 5 && !canReceiveOne(s.Pills[PillMarrow])) {
					return nil, ErrItemLimit
				}
			}
		}
		more, err = s.resolveEvent(a.Choice, now)
	case "item":
		more, err = s.useItem(a.Item, now)
	case "plant":
		more, err = s.plant(a.Index, a.Crop, now)
	case "plant_all":
		more, err = s.plantAll(a.Crop, now)
	case "harvest":
		more, err = s.harvest(a.Index, now)
	case "harvest_all":
		more, err = s.harvestAll(now)
	case "almanac_claim":
		more, err = s.claimGardenAlmanac(a)
	case "uproot":
		err = s.uproot(a.Index)
	case "daily_claim":
		more, err = s.claimDaily(a.Index)
	case "daily_claim_all":
		more, err = s.claimAllDaily()
	case "daily_chest":
		// 预演本次灵药抽取，仅检查实际会增加的库存，不因其他灵药满仓拒绝开箱。
		rng := s.Rng
		rare := RareKeys[pickWeighted(&rng, chestRares)]
		if !canReceiveOne(s.Daily.Streak) || !canReceiveOne(s.Pills[PillQi]) || !canReceiveOne(s.Rare[rare]) ||
			((s.Daily.Streak+1)%DailyStreakBonus == 0 && !canReceiveOne(s.Pills[PillMarrow])) {
			return nil, ErrItemLimit
		}
		more, err = s.openDailyChest()
	case "daily_reroll":
		err = s.rerollDaily(a.Index)
	case "appoint_officer":
		more, err = s.appointOfficer(a.Post, a.Disciple, now)
	case "vacate_officer":
		more, err = s.vacateOfficer(a.Post)
	case "resolve_chronicle":
		more, err = s.resolveChronicle(a.Option, now)
	case "upgrade_array":
		more, err = s.upgradeArray()
	case "switch_array":
		more, err = s.switchArray(a.Element, now)
	case "bestow_charm":
		discipleId := a.Id
		if discipleId == 0 {
			discipleId = a.Disciple
		}
		more, err = s.bestowCharm(discipleId, a.Item, now)
	case "start_expedition":
		for _, id := range a.Team {
			if s.assignedElsewhere(id, nil) {
				return nil, ErrUnavailable
			}
		}
		more, err = s.startExpedition(a.Key, a.Team, now)
	case "expedition_step":
		more, err = s.expeditionStep(a.Option, now)
	case "author_manual":
		more, err = s.authorManual(a.Name, a.Item)
	case "upgrade_manual":
		more, err = s.upgradeManual(a.Id, a.ExpectedLevel)
	case "spring_draw":
		more, err = s.drawSpiritSpring(a.ExpectedDay, now)
	case "haggle_bid", "haggle_buy":
		more, err = s.applyHaggle(a)
	case "unlock_sect_theme", "set_sect_theme":
		// 沿用正常的时间结算，换景本身不触发纪事、功课或战绩。
		more, err = s.applySectTheme(a)
		if err != nil {
			return nil, err
		}
		return append(evs, more...), nil
	default:
		err = ErrAction
	}
	if err != nil {
		return nil, err
	}
	s.checkChronicleTriggers(now, nil, false, nil, false, nil)
	s.trackDaily(a.Type, more)
	s.record(now, more)
	return append(evs, more...), nil
}

func (s *Sect) upgrade(building string) ([]Ev, error) {
	if _, ok := buildingSpecs[building]; !ok {
		return nil, ErrAction
	}
	level := s.Buildings[building]
	if level < 0 || level >= MaxBuildingLevel {
		return nil, ErrUnavailable
	}
	next := level + 1
	if building != BuildingHall && next > s.Buildings[BuildingHall] {
		return nil, ErrUnavailable
	}
	if err := s.pay(BuildingCost(building, next)); err != nil {
		return nil, err
	}
	s.Buildings[building] = next
	return []Ev{{K: "built", S: building, N: next}}, nil
}

// jobBuilding 是帮工的差事对应的建筑。
var jobBuilding = map[string]string{JobField: BuildingField, JobMine: BuildingMine, JobArray: BuildingArray}

func (s *Sect) assign(id int, job string, now int64) error {
	d := s.disciple(id)
	if d == nil || !slices.Contains(Jobs, job) {
		return ErrAction
	}
	if !d.home(now) || s.assignedElsewhere(id, nil) {
		return ErrUnavailable
	}
	if job == d.Job {
		return nil
	}
	if job != JobCultivate {
		if s.Buildings[jobBuilding[job]] <= 0 {
			return ErrUnavailable
		}
		workers := 0
		for _, other := range s.Disciples {
			if other.Job == job && other.Outpost == 0 {
				workers++
			}
		}
		if workers >= WorkersPerBuilding {
			return ErrUnavailable
		}
	}
	d.Job = job
	return nil
}

func canReceiveOne(stock int) bool {
	return stock >= 0 && stock < math.MaxInt
}

// craft 按丹方 id 炼 count 颗：花资源，要灵药的丹方再扣灵药；丹房每级有几率每颗多出一颗。
func (s *Sect) craft(id string, count int) ([]Ev, error) {
	spec, ok := pillSpec(id)
	if !ok || count < 1 || count > MaxCraft {
		return nil, ErrAction
	}
	alchemy := s.Buildings[BuildingAlchemy]
	if alchemy < spec.Alchemy {
		return nil, ErrUnavailable
	}
	if spec.Rare != "" && s.Rare[spec.Rare] < spec.RareN*count {
		return nil, ErrCost
	}
	// 用随机源副本确定实际产量，库存或材料不足不推进随机序列。
	rng := s.Rng
	made := count
	doublePct := s.alchemyModifiers().doublePct()
	for range count {
		if rng.Chance(doublePct) {
			made++
		}
	}
	if have := s.Pills[spec.Key]; have < 0 || have > math.MaxInt-made {
		return nil, ErrItemLimit
	}
	if err := s.pay(s.officerCraftCost(spec, count, s.Last)); err != nil {
		return nil, err
	}
	var evs []Ev
	if spec.Rare != "" {
		s.Rare[spec.Rare] -= spec.RareN * count
		evs = append(evs, Ev{K: "rare", S: spec.Rare, N: -spec.RareN * count})
	}
	s.Rng = rng
	if s.Pills == nil {
		s.Pills = map[string]int{}
	}
	s.Pills[spec.Key] += made
	return append(evs, Ev{K: "pill", S: spec.Key, N: made}), nil
}

func (s *Sect) usePill(key string, id int, now int64) ([]Ev, error) {
	d := s.disciple(id)
	if d == nil {
		return nil, ErrAction
	}
	if d.Outpost != 0 || d.Mission != 0 || s.assignedElsewhere(id, nil) || (key != PillHeal && d.Injured > now) {
		return nil, ErrUnavailable
	}
	if s.Pills[key] <= 0 {
		return nil, ErrCost
	}
	var evs []Ev
	switch key {
	case PillHeal:
		if d.Injured <= now {
			return nil, ErrUnavailable
		}
		d.Injured = 0
		evs = append(evs, Ev{K: "healed", Who: &d.Name})
	case PillQi, PillPeiyuan:
		if d.Bottleneck() || d.QiReady > now || now > math.MaxInt64-qiPillCooldown {
			return nil, ErrUnavailable
		}
		d.QiReady = now + qiPillCooldown
		evs = append(evs, s.addExp(d, s.cultivateRate(d, JobCultivate)*float64(QiPillHours(key)))...)
	case PillMarrow:
		if d.Talent >= len(talentMult)-1 {
			return nil, ErrUnavailable
		}
		d.Talent++
		evs = append(evs, Ev{K: "talent", Who: &d.Name, N: d.Talent})
	default:
		return nil, ErrAction
	}
	s.Pills[key]--
	return append(evs, Ev{K: "pill", S: key, N: -1}), nil
}

func (s *Sect) breakthrough(id int, pill bool, now int64) ([]Ev, error) {
	d := s.disciple(id)
	if d == nil {
		return nil, ErrAction
	}
	if !d.Bottleneck() || d.Realm < 0 || d.Realm >= MaxRealm || !d.home(now) || s.assignedElsewhere(id, nil) {
		return nil, ErrUnavailable
	}
	if pill && s.Pills[PillBreak] <= 0 {
		return nil, ErrCost
	}
	var evs []Ev
	if pill {
		s.Pills[PillBreak]--
		evs = append(evs, Ev{K: "pill", S: PillBreak, N: -1})
	}
	if s.Rng.Chance(BreakChance(d, pill)) {
		d.Realm++
		d.Layer, d.Exp = 1, 0
		s.Stats.Breakthroughs += stockGain(s.Stats.Breakthroughs, 1)
		s.checkChronicleTriggers(now, nil, false, d, false, nil)
		return append(evs, Ev{K: "realm", Who: &d.Name, N: d.Realm}), nil
	}
	d.Exp -= ExpNeed(d.Realm, d.Layer) * breakFailExp
	dur := s.injuryDuration(breakInjury)
	d.Injured = now + dur
	return append(evs, Ev{K: "break_fail", Who: &d.Name}, Ev{K: "injured", Who: &d.Name, N: max(1, int(math.Round(float64(dur)/3600)))}), nil
}

func (s *Sect) dispatch(key string, team []int, now int64) error {
	spec, ok := missionSpec(key)
	if !ok || len(team) < 1 || len(team) > spec.Size {
		return ErrAction
	}
	if s.clockAhead(now) || s.Buildings[BuildingHall] < spec.Hall || len(s.Missions) >= s.MissionSlots() || !s.canAllocateIds(1) {
		return ErrUnavailable
	}
	for _, m := range s.Missions {
		if m.Key == key {
			return ErrUnavailable
		}
	}
	members := make([]*Disciple, 0, len(team))
	for i, id := range team {
		d := s.disciple(id)
		if d == nil || slices.Contains(team[:i], id) {
			return ErrAction
		}
		if !d.home(now) || s.assignedElsewhere(id, nil) {
			return ErrUnavailable
		}
		members = append(members, d)
	}
	m := &Mission{Id: s.NextId, Key: key, Team: slices.Clone(team), Start: now, End: now + int64(spec.Seconds)}
	m.snapshotManuals(s.ManualBonuses())
	s.NextId++
	for _, d := range members {
		d.Mission = m.Id
	}
	s.Missions = append(s.Missions, m)
	return nil
}

func (s *Sect) takeMission(id int) *Mission {
	if id <= 0 {
		return nil
	}
	for i, m := range s.Missions {
		if m != nil && m.Id == id {
			s.Missions = slices.Delete(s.Missions, i, i+1)
			for _, d := range s.Disciples {
				if d.Mission == id {
					d.Mission = 0
				}
			}
			return m
		}
	}
	return nil
}

// recall 把还没回来的队伍叫回来，没有收获。
func (s *Sect) recall(id int) error {
	if s.takeMission(id) == nil {
		return ErrAction
	}
	return nil
}

// 任务行、队伍名单和弟子身上的任务编号必须一一对应，避免结算错队或释放另一支队伍。
func (s *Sect) missionForClaim(id int, now int64) (*Mission, error) {
	if id <= 0 {
		return nil, ErrAction
	}
	var mission *Mission
	for _, m := range s.Missions {
		if m != nil && m.Id == id {
			if mission != nil {
				return nil, ErrUnavailable
			}
			mission = m
		}
	}
	if mission == nil {
		return nil, ErrAction
	}
	spec, ok := missionSpec(mission.Key)
	if !ok || s.clockAhead(now) || mission.Start < 0 || mission.End < mission.Start || now < mission.End || len(mission.Team) < 1 || len(mission.Team) > spec.Size {
		return nil, ErrUnavailable
	}
	const maxManualRanks = MaxSectManuals * MaxManualLevel
	if mission.ManualCultPct < 0 || mission.ManualCultPct > maxManualRanks*manualSpiritCultPer ||
		mission.ManualMissionPct < 0 || mission.ManualMissionPct > maxManualRanks*manualBodyMissionPer ||
		mission.ManualInjuryPct < 0 || mission.ManualInjuryPct > maxManualRanks*manualBodyInjuryReducePer {
		return nil, ErrUnavailable
	}
	for i, member := range mission.Team {
		d := s.disciple(member)
		if d == nil || d.Mission != id || d.Outpost != 0 || d.Injured > now || s.assignedElsewhere(member, mission) || slices.Contains(mission.Team[:i], member) {
			return nil, ErrUnavailable
		}
	}
	for _, d := range s.Disciples {
		if d.Mission == id && !slices.Contains(mission.Team, d.Id) {
			return nil, ErrUnavailable
		}
	}
	return mission, nil
}

// claim 结算一支已经回来的历练队伍：按成功率判定成败，大获全胜收获翻一半，失败只有三成收获、一名队员受伤。
func (s *Sect) claim(id int, now int64) ([]Ev, error) {
	m, err := s.missionForClaim(id, now)
	if err != nil {
		return nil, err
	}
	return s.settleMission(m, now), nil
}

func (s *Sect) settleMission(mission *Mission, now int64) []Ev {
	spec, _ := missionSpec(mission.Key)
	s.takeMission(mission.Id)
	team := make([]*Disciple, len(mission.Team))
	for i, id := range mission.Team {
		team[i] = s.disciple(id)
	}
	powers, elements := make([]int, len(team)), make([]int, len(team))
	bonus, lucky := 1.0, 0
	for i, d := range team {
		powers[i], elements[i] = s.Power(d), d.Element
		if d.Trait == TraitClever {
			bonus += cleverReward
		}
		if d.Trait == TraitLucky {
			lucky++
		}
	}
	chance := MissionChance(spec, powers, elements, s.Buildings[BuildingLibrary])
	if bonusPct := s.OfficerBonuses(now).MissionPct + s.ChronicleCombatPct() + s.GrandArrayBonuses().MissionPct + mission.ManualMissionPct; bonusPct > 0 {
		chance = min(max(chance+bonusPct, missionMin), missionMax)
	}
	roll := s.Rng.Intn(100)
	outcome := 0
	switch {
	case roll < chance/3+lucky*missionLucky:
		outcome, bonus = 2, bonus*1.5
	case roll < chance:
		outcome = 1
	default:
		bonus *= 0.3
	}
	evs := []Ev{{K: "mission", S: spec.Key, N: outcome}}
	evs = append(evs, s.gain(spec.Reward.scale(bonus))...)
	if outcome > 0 {
		for _, drop := range spec.Drops {
			pct := drop.Pct
			if outcome == 2 {
				pct = pct * 3 / 2
			}
			if s.Rng.Chance(pct) && canReceiveOne(s.Pills[drop.Pill]) {
				if s.Pills == nil {
					s.Pills = map[string]int{}
				}
				s.Pills[drop.Pill]++
				evs = append(evs, Ev{K: "pill", S: drop.Pill, N: 1})
			}
		}
	}
	hours := float64(spec.Seconds) / 3600
	for _, d := range team {
		rate := s.cultivateRateWithBonuses(d, JobCultivate, mission.ManualCultPct, s.GrandArrayBonuses().CultivatePct)
		evs = append(evs, s.addExp(d, rate*hours*missionExp)...)
	}
	if outcome == 0 {
		hurt := team[s.Rng.Intn(len(team))]
		dur := reducedInjuryDuration(missionInjury, mission.ManualInjuryPct)
		hurt.Injured = max(hurt.Injured, now) + dur
		evs = append(evs, Ev{K: "injured", Who: &hurt.Name, N: max(1, int(math.Round(float64(dur)/3600)))})
	}
	s.Stats.Missions += stockGain(s.Stats.Missions, 1)
	if outcome > 0 {
		s.Stats.MissionWins += stockGain(s.Stats.MissionWins, 1)
	}
	s.checkChronicleTriggers(now, team[0], outcome > 0, nil, false, nil)
	return evs
}

// claimAll 按出发的先后结算所有已经回来的派遣，每支的成败与收获和一支支结算一样；一支都没回来时报错。结算过的派遣
// 已经不在了，重复的请求不会再拿一份。
func (s *Sect) claimAll(now int64) ([]Ev, error) {
	var ready []*Mission
	for _, m := range s.Missions {
		if m == nil {
			return nil, ErrUnavailable
		}
		if m.End > now {
			continue
		}
		if _, err := s.missionForClaim(m.Id, now); err != nil {
			return nil, err
		}
		ready = append(ready, m)
	}
	if len(ready) == 0 {
		return nil, ErrUnavailable
	}
	var evs []Ev
	for _, m := range ready {
		evs = append(evs, s.settleMission(m, now)...)
	}
	return evs, nil
}

func (s *Sect) recruit(index int, now int64) ([]Ev, error) {
	if index < 0 || index >= len(s.Recruits) || !s.Recruits[index].valid() {
		return nil, ErrAction
	}
	if len(s.Disciples) >= s.Cap() || !s.canAllocateIds(1) {
		return nil, ErrUnavailable
	}
	c := s.Recruits[index]
	if err := s.pay(RecruitCost(c)); err != nil {
		return nil, err
	}
	s.Recruits[index] = nil
	d := s.addDisciple(c, now)
	return []Ev{{K: "joined", Who: &d.Name}}, nil
}

// dismiss 让一名在宗门里的弟子下山，至少留一名。
func (s *Sect) dismiss(id int) ([]Ev, error) {
	d := s.disciple(id)
	if d == nil {
		return nil, ErrAction
	}
	if d.Mission != 0 || d.Outpost != 0 || s.assignedElsewhere(id, nil) || len(s.Disciples) <= 1 {
		return nil, ErrUnavailable
	}
	if s.PendingStory != nil && s.PendingStory.DiscipleId == id {
		return nil, ErrPendingStoryDisciple
	}
	s.Disciples = slices.DeleteFunc(s.Disciples, func(other *Disciple) bool { return other.Id == id })
	s.vacateDiscipleOfficer(id)
	if s.Event != nil && s.Event.Target == id {
		s.Event.Target = 0
	}
	return []Ev{{K: "left", Who: &d.Name}}, nil
}

// bestHome 是宗门里没受伤的弟子中战力最高的一名，没有时返回 nil。
func (s *Sect) bestHome(now int64) *Disciple {
	var best *Disciple
	for _, d := range s.Disciples {
		if d.home(now) && !s.assignedElsewhere(d.Id, nil) && (best == nil || s.Power(d) > s.Power(best)) {
			best = d
		}
	}
	return best
}
