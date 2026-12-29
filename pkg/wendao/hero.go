package wendao

import (
	"math"
	"slices"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/pkg/doufa"
	"github.com/QuantumNous/new-api/pkg/dungeon"
)

// Hero 是玩家在历练里的主角。境界与弟子共用一张表；历史收藏里的功法参悟后提供斗法伤害加成，旧牌组与预设只兼容保存。
// 佩戴法宝的祭炼提供养成加成，斗法使用 Arms 配置的武器与法术；丹符开战生效，机缘用于突破，资源与丹药用 Save.Sect。
type Hero struct {
	Class string  `json:"class"`
	Realm int     `json:"realm"`
	Layer int     `json:"layer"`
	Exp   float64 `json:"exp"`
	// Last 是上次结算闭关修为的时间。
	Last  int64          `json:"last"`
	Cards []dungeon.Card `json:"cards"`
	Deck  []int          `json:"deck"`
	// Presets 是存起来的几套牌组(presets.go)，没存过的格子为 nil。
	Presets []*DeckPreset  `json:"presets,omitempty"`
	Relics  []string       `json:"relics"`
	Worn    []string       `json:"worn"`
	Potions map[string]int `json:"potions"`
	Keys    map[string]int `json:"keys"`
	// Nodes 是走过的节点：通过次数与上次通过的时间(采集按它算间隔)。
	Nodes map[string]*NodeRecord `json:"nodes"`
	// Steps 是问心阶已经登到第几级。
	Steps int `json:"steps,omitempty"`
	// QiReady 是下一颗聚气丹什么时候能服(与弟子相同，服一颗要等丹力化开)。
	QiReady int64 `json:"qi_ready,omitempty"`
	// Cave 是洞府里每间屋子的等级(cave.go)，BasinAt 是灵脉聚宝盆上次收取或开启的时间戳，
	// CaveTheme 与 CaveThemes 是洞府「仙府洞天」当前主题与已解锁的非默认主题(sanctum.go)。
	Cave        map[string]int    `json:"cave,omitempty"`
	BasinAt     int64             `json:"basin_at,omitempty"`
	CaveTheme   string            `json:"cave_theme,omitempty"`
	CaveThemes  []string          `json:"cave_themes,omitempty"`
	BeastHunt   *BeastHuntState   `json:"beast_hunt,omitempty"`
	HeartMirror *HeartMirrorState `json:"heart_mirror,omitempty"`
	// 校阵按 UTC 日封账，独立于通用收据窗口与本地记账日。
	ArrayDay    string `json:"array_day,omitempty"`
	ArraySolves int    `json:"array_solves,omitempty"`
	// UTC 日期独立于通用收据窗口。最近一次采集和永久次数兼容 23 版旧档。
	LeylineDay     string               `json:"leyline_day,omitempty"`
	LeylineResult  *LeylineGatherResult `json:"leyline_result,omitempty"`
	LeylineCount   int                  `json:"leyline_count,omitempty"`
	LeylinePerfect int                  `json:"leyline_perfect,omitempty"`
	// 演阵按 UTC 日期防重领，战报和累计徽印进度不依赖收据窗口。
	BeastFormationDay     string                `json:"beast_formation_day,omitempty"`
	BeastFormationResult  *BeastFormationResult `json:"beast_formation_result,omitempty"`
	BeastFormationCount   int                   `json:"beast_formation_count,omitempty"`
	BeastFormationPerfect int                   `json:"beast_formation_perfect,omitempty"`
	// 仅保留最近一个 UTC 日的残卷，结案标记独立于通用收据，徽印累计成功次数。
	SteleCipherDay      string              `json:"stele_cipher_day,omitempty"`
	SteleCipherDone     bool                `json:"stele_cipher_done,omitempty"`
	SteleCipherSolves   int                 `json:"stele_cipher_solves,omitempty"`
	SteleCipherSeed     uint64              `json:"stele_cipher_seed,omitempty"`
	SteleCipherAttempts []steleCipherRecord `json:"stele_cipher_attempts,omitempty"`
	SteleCipherReward   *SteleCipherReward  `json:"stele_cipher_reward,omitempty"`
	// 淬锋试炼只保留最近一炉与永久印记，独立于温炉共鸣。
	ForgeTemper *ForgeTemperState `json:"forge_temper,omitempty"`
	// 秘境探幽只保留最近一次开盘，UTC 日与结案标记独立于收据窗口。
	RealmCompassDay      string               `json:"realm_compass_day,omitempty"`
	RealmCompassDone     bool                 `json:"realm_compass_done,omitempty"`
	RealmCompassSolves   int                  `json:"realm_compass_solves,omitempty"`
	RealmCompassSeed     uint64               `json:"realm_compass_seed,omitempty"`
	RealmCompassAttempts []realmCompassRecord `json:"realm_compass_attempts,omitempty"`
	RealmCompassReward   *RealmCompassReward  `json:"realm_compass_reward,omitempty"`
	// 观星台沿用 23 版存档，首次感应前不写盘面。
	StarObservatory *StarObservatoryState `json:"star_observatory,omitempty"`
	// 丹室每日阴阳火候配伍。种子和请求收据只在服务端保存，公开视图仅有脱敏反馈。
	PillRefine *PillRefineState `json:"pill_refine,omitempty"`
	// SpiritTree 首次摇树时落盘，旧档首次查看即有满额灵露。
	SpiritTree *SpiritTreeState `json:"spirit_tree,omitempty"`
	// SpiritTreeDew 是每日 UTC 晨露润根的紧凑进度。旧档缺失时按未领取处理。
	SpiritTreeDew *SpiritTreeDewState `json:"spirit_tree_dew,omitempty"`
	FortuneTree   *FortuneTreeState   `json:"fortune_tree,omitempty"`
	Spark         *SparkState         `json:"spark,omitempty"`
	// 奇闻志按 UTC 日盖章，篇目和赏格的收录进度永久保留。
	GazetteDay       string `json:"gazette_day,omitempty"`
	GazetteMask      uint16 `json:"gazette_mask,omitempty"`
	GazetteClaimMask uint8  `json:"gazette_claim_mask,omitempty"`
	// 静心香炉按 UTC 日记最后一炷与累计天数，断签不清零。只保留最近一次实收。
	IncenseDay    string         `json:"incense_day,omitempty"`
	IncenseKind   int            `json:"incense_kind,omitempty"`
	IncenseDays   int            `json:"incense_days,omitempty"`
	IncenseReward *IncenseReward `json:"incense_reward,omitempty"`
	// 聚宝奇珍阁按记账日换货，旧档没有货架时可直接预览。
	TreasureShop *TreasureShopState `json:"treasure_shop,omitempty"`
	CurioBox     *CurioBoxState     `json:"curio_box,omitempty"`
	// Refine 是每件法宝祭炼到几级，Bless 是祭炼失败攒下的祝福(下一次成功率多几个百分点)，见 forge.go。
	Refine map[string]int `json:"refine,omitempty"`
	Bless  map[string]int `json:"bless,omitempty"`
	// Furnaces 是丹室里正在炼的几炉，Elixirs 是炼好的丹(按下品、中品、上品)，Buffs 是服下还有药力的金刚丹、龙虎丹，
	// Mastery 是每张丹方炼成过几炉；Tempered 是淬体丹加了多少生命，Golden 是服了几颗九转金丹。见 elixir.go。
	Furnaces []*Brew           `json:"furnaces,omitempty"`
	Elixirs  map[string][3]int `json:"elixirs,omitempty"`
	Buffs    map[string]*Buff  `json:"buffs,omitempty"`
	Mastery  map[string]int    `json:"mastery,omitempty"`
	Tempered int               `json:"tempered,omitempty"`
	Golden   int               `json:"golden,omitempty"`
	// Beasts 是兽苑里的灵兽(含还没孵出来的蛋)，BeastOut 是出战的那只(0 为不带)，NextBeast 是已用过的最大编号，LureReady
	// 是下一次能引兽的时间，BeastDex 记录每种灵兽曾经达到的最高阶位+1(1=幼兽, 2=成兽, 3=圣兽)。见 beast.go。
	Beasts    []*Beast       `json:"beasts,omitempty"`
	BeastOut  int            `json:"beast_out,omitempty"`
	NextBeast int            `json:"next_beast,omitempty"`
	LureReady int64          `json:"lure_ready,omitempty"`
	BeastDex  map[string]int `json:"beast_dex,omitempty"`
	// BestBeastAwaken 是任意圣兽历史最高觉醒重数，放生后保留。
	BestBeastAwaken int `json:"best_beast_awaken,omitempty"`
	// BeastPatrols 是最多两支灵兽寻宝巡游，旧存档缺失时按空列表处理。
	BeastPatrols    []BeastPatrol `json:"beast_patrols,omitempty"`
	NextBeastPatrol int           `json:"next_beast_patrol,omitempty"`
	// 抚灵仅记 UTC 日期与当日已抚灵的编号，反应与食谱按种类派生。
	BeastPetDay string `json:"beast_pet_day,omitempty"`
	BeastPetIDs []int  `json:"beast_pet_ids,omitempty"`
	// Weekly 是这一周的周天试炼(weekly.go)，打败第一章首领之前为 nil。
	Weekly *Weekly `json:"weekly,omitempty"`
	// Tower 是每周轮换双词缀的星渊无尽塔进度(tower.go)。
	Tower *StarTower `json:"tower,omitempty"`
	// 星渊里程碑只保存最近领箱的周号和三档领取位，旧档缺省均为未领。
	TowerMilestoneWeek string `json:"tower_milestone_week,omitempty"`
	TowerMilestoneMask uint8  `json:"tower_milestone_mask,omitempty"`
	// Day 与 DayRepeats、Salvaged 记今天重复通过节点拿了几次资源、拆解了几张功法。
	Day        string      `json:"day"`
	DayRepeats int         `json:"day_repeats"`
	Salvaged   int         `json:"salvaged,omitempty"`
	Battle     *HeroBattle `json:"battle,omitempty"`
	Stats      HeroStats   `json:"stats"`
	// Path 是主角的宗门身份(拜入了哪个正道宗门、身份与贡献)，见 path.go。
	Path *Path `json:"path,omitempty"`
	// Arms 是在宗门藏经阁换来的斗法法宝与法术，以及出战的配置，见 arms.go。
	Arms *Arms `json:"arms,omitempty"`
	// Travel 是正在进行、等待结束领取的游历；这期间暂停普通闭关，见 travel.go。
	Travel *Travel `json:"travel,omitempty"`
	// 每个地域占四位，依次记录三件风物和一枚已领印章。
	AtlasMask uint32 `json:"atlas,omitempty"`
	// Meditation 是正在打坐的灵脉，自然闭关获得独立倍率，见 meditation.go。
	Meditation *Meditation `json:"meditation,omitempty"`
	// GearBag 是行囊里的本命法器，Equipped 是四槽位当前穿戴的法器编号，NextGear 是自增编号，Essence 是熔炼所得器魂，
	// AscendedGears 记下灵宝蜕仙(+5 灵宝升为仙器)的累计次数。见 equip.go。
	GearBag       []*Gear        `json:"gear_bag,omitempty"`
	Equipped      map[string]int `json:"equip,omitempty"`
	NextGear      int            `json:"next_gear,omitempty"`
	Essence       int            `json:"essence,omitempty"`
	AscendedGears int            `json:"ascended_gears,omitempty"`
	Transmog      *TransmogState `json:"transmog,omitempty"`
	// 只保存共鸣点数和最近一次免费温炉的 UTC 日期，旧档默认零点、未温炉。
	ForgePity      int    `json:"fp,omitempty"`
	ForgeTemperDay string `json:"ft,omitempty"`
	// BuildPresets 是最多 3 套流派战斗配装方案(法器/武器/法术/灵兽)，没存过的格子为 nil，见 build_preset.go。
	BuildPresets []*BuildPreset `json:"build_presets,omitempty"`
	// Achieves 是已领取的仙途图鉴里程碑(标识 -> 领取时间戳)，图鉴称号与成就碑道号共用 Title。
	Achieves map[string]int64 `json:"achieves,omitempty"`
	Title    string           `json:"title,omitempty"`
	// Meridians 是奇经八脉各脉的贯通重数(0..3)，见 meridian.go。
	Meridians map[string]int `json:"meridians,omitempty"`
	// TideDay、TideDone、TideCount 记当日已结缘的山河奇遇日期、完成标记与累计结缘次数，见 tide.go。
	TideDay   string `json:"tide_day,omitempty"`
	TideDone  bool   `json:"tide_done,omitempty"`
	TideCount int    `json:"tide_count,omitempty"`
	// Divination 保留最近一次求签结果，旧档未求签时省略。
	Divination  *DivinationState  `json:"divination,omitempty"`
	DuelInsight *DuelInsightState `json:"duel_insight,omitempty"`
	// 演武只存最近一次结算与累计全胜次数。收据淘汰后仍按 UTC 日期防止重领。
	SparBountyDay     string            `json:"spar_bounty_day,omitempty"`
	SparBountyClaimed bool              `json:"spar_bounty_claimed,omitempty"`
	SparBountyResult  *SparBountyResult `json:"spar_bounty_result,omitempty"`
	SparWins          int               `json:"spar_wins,omitempty"`
	// 低四位记录剑心试炼首通赏赐，第五位记录结业礼。跨日保留。
	MasteryMask int `json:"mastery_mask,omitempty"`
	// 仅保存领过活跃礼盒的日期及 30、60、100 三档位图，分数从当日行为推导。
	ActivityDay       string `json:"activity_day,omitempty"`
	ActivityClaimMask int    `json:"activity_claim_mask,omitempty"`
	// Road 是「问道路引」10 档免费月度修仙通行证的进度与领奖位图，见 road.go。
	Road *DaoRoad `json:"road,omitempty"`
	// 天劫独立于突破，首次开劫才写入存档。
	Tribulation *TribulationState `json:"tribulation,omitempty"`
}

// NodeRecord 是一个节点的通过记录。Pick 是剧情抉择选了哪一个(JourneyOption.Key)，没有抉择的节点为空。
type NodeRecord struct {
	Clears int    `json:"clears"`
	Last   int64  `json:"last"`
	Pick   string `json:"pick,omitempty"`
}

// HeroBattle 记下历练斗法的节点、问心阶、周天试炼或星渊塔层，以及服务端发出的开局快照。
// Carried 是已经生效并消耗的丹符，Team 与 Beast 用于结算经验和落败受伤。
type HeroBattle struct {
	Node       string `json:"node"`
	Step       int    `json:"step,omitempty"`
	Trial      int    `json:"trial,omitempty"`
	TowerFloor int    `json:"tower_floor,omitempty"`
	Week       string `json:"week,omitempty"`
	// Run 只在迁移旧版卡牌战斗时读取；新战斗只保存 Fight。
	Run       *dungeon.Run `json:"run,omitempty"`
	Fight     *Duel        `json:"fight,omitempty"`
	RequestId string       `json:"request_id,omitempty"`
	Token     string       `json:"token,omitempty"`
	Carried   []string     `json:"carried"`
	// Team 是随行的弟子编号，Beast 是出战的灵兽编号(没有为 0)。
	Team  []int `json:"team,omitempty"`
	Beast int   `json:"beast,omitempty"`
}

// HeroStats 是主角的战绩。
type HeroStats struct {
	Wins          int `json:"wins"`
	Losses        int `json:"losses"`
	Breakthroughs int `json:"breakthroughs"`
}

// HeroAction 是历练里的一次操作。Choice 为灵光或拆招三选一，Move、Target、Potion 只兼容旧请求形状，旧出牌操作会拒绝；Team 是开战(或登
// 问心阶)时随行的弟子；Item、Count 是在丹房炼的丹符与份数(洞府的操作里 Item 是屋子、法宝或丹方，摇树时 Count 为 1 或 5)；Fire 是开炉的火候，
// Index 是第几座丹炉(牌组预设的操作里是第几格)，Grade 是服哪个品质的丹；Beast 是灵兽的编号，Name 是给灵兽或牌组预设
// 起的名字；Option 是走剧情节点时选的抉择。
type HeroAction struct {
	// UserID 只由控制器从登录上下文注入，用于心魔镜、校阵、灵兽寻宝、灵兽演阵、灵脉采集、古碑破译、秘境探幽与每日拆招选题。
	UserID   int      `json:"-"`
	Type     string   `json:"action"`
	Class    string   `json:"class"`
	Node     string   `json:"node"`
	Team     []int    `json:"team"`
	Item     string   `json:"item"`
	Title    string   `json:"title,omitempty"`
	Count    int      `json:"count"`
	Deck     []int    `json:"deck"`
	Relics   []string `json:"relics"`
	Card     int      `json:"card"`
	UsePill  bool     `json:"use_pill"`
	Move     string   `json:"move"`
	Target   int      `json:"target"`
	Choice   *int     `json:"choice"`
	Step     *int     `json:"step,omitempty"`
	Steps    []int    `json:"steps,omitempty"`
	SparkId  string   `json:"spark_id,omitempty"`
	Potion   int      `json:"potion"`
	Fire     string   `json:"fire"`
	Index    int      `json:"index"`
	Grade    int      `json:"grade"`
	Beast    int      `json:"beast"`
	BeastId  int      `json:"beast_id,omitempty"`
	Site     string   `json:"site,omitempty"`
	PatrolId int      `json:"patrol_id,omitempty"`
	Name     string   `json:"name"`
	Option   string   `json:"option"`
	// 奇遇选项只在页面所见的日期与奇遇内有效。旧请求省略这两项时保持原收据摘要。
	Day          string `json:"day,omitempty"`
	EncounterKey string `json:"encounter_key,omitempty"`
	// 活跃礼盒从 0 起，博闻赏格从 1 起，必须与省略或 null 区分。
	Tier *int `json:"tier,omitempty"`
	// 青岚山的地域编号为 0，省略或 null 均不能领印。
	Region *int `json:"region,omitempty"`
	// 灵脉采集按点击顺序、灵兽演阵按前中后三路参与收据摘要。
	Picks ElementPicks `json:"picks,omitempty"`
	// 古碑的四枚铭文按试译顺序参与收据摘要。
	Guess SteleGuess `json:"guess,omitempty"`
	// 罗盘的第零行与第零列都是有效选择，不能把缺参当成零。
	Row *int `json:"row,omitempty"`
	Col *int `json:"col,omitempty"`
	// 灵兽寻宝左上角为 0，缺失或 null 不能代选。
	Cell *int `json:"cell,omitempty"`
	// 安神檀香为 0，不能把省略或 null 当作选择了免费香。
	Kind *int `json:"kind,omitempty"`
	// 求签、焚香、奇珍阁与活跃礼盒须携带页面所见的记账日，温炉、抚灵、青云奇匣、晨露、静心香炉与奇闻志携带页面所见的 UTC 日期。
	ExpectedDay string `json:"expected_day,omitempty"`
	// 路引和试炼按页面所见周期校验；旧请求可省略周期，但满包熔炼必须明确确认。
	ExpectedMonth   *string `json:"expected_month,omitempty"`
	ConfirmOverflow bool    `json:"confirm_overflow,omitempty"`
	ExpectedWeek    *string `json:"expected_week,omitempty"`
	// 星渊挑战可带上预览时的周次与目标层数，旧客户端同时省略两项。
	ExpectedTowerWeek  *string `json:"expected_tower_week,omitempty"`
	ExpectedTowerFloor *int    `json:"expected_tower_floor,omitempty"`
	// 聚宝奇珍阁的格子编号只在同一天、同一版货架内有效（复用 ExpectedDay）。
	ExpectedVersion *int `json:"expected_version,omitempty"`
	// 渡劫校验当前大境界与所选天劫的操作序号，首次开劫也必须明确传 0。
	ExpectedRealm *int `json:"expected_realm,omitempty"`
	ExpectedStep  *int `json:"expected_step,omitempty"`
	// ExpectedAwaken 是页面看到的觉醒重数，显式 0 也参与校验。
	ExpectedAwaken *int `json:"expected_awaken,omitempty"`
	// 摇树、扩建和开脉按页面所见等级报价，显式 0 表示未开辟或未贯通。
	ExpectedLevel *int `json:"expected_level,omitempty"`
	// 只有 nil 兼容旧请求。显式空快照表示确认时没有任何已开经脉。
	ExpectedMeridians map[string]int `json:"expected_meridians,omitempty"`
	// ExpectedBuff 是确认覆盖时看到的同类药力，未确认时留空。
	ExpectedBuff *Buff `json:"expected_buff,omitempty"`
	// InheritPreview 仅用于灵韵继承，Index 为目标，Target 为供体。
	InheritPreview *GearInheritPreview `json:"inherit_preview,omitempty"`
	// 旧客户端批量熔炼只提交 Grade，省略预览时保留原收据摘要。
	DismantlePreview *BatchDismantlePreview `json:"dismantle_preview,omitempty"`
	// DuelVersion 区分实时斗法开局与旧卡牌页面的同名请求。
	DuelVersion int `json:"duel_version,omitempty"`
	// RequestId 是页面给这次操作的编号，见 Save.Admit。
	RequestId   string    `json:"request_id,omitempty"`
	BattleToken string    `json:"battle_token,omitempty"`
	Moves       HeroMoves `json:"moves,omitempty"`
}

// HeroMoves 兼容旧页面的整数步数（单个值）和每日演武的三招数组。
// 拒绝单元素数组，避免它和旧请求的收据摘要混淆。
type HeroMoves []int

func (moves *HeroMoves) UnmarshalJSON(data []byte) error {
	if common.GetJsonType(data) != "array" {
		var count *int
		if err := common.Unmarshal(data, &count); err != nil {
			return err
		}
		*moves = nil
		if count != nil {
			*moves = HeroMoves{*count}
		}
		return nil
	}
	// 直接解成 []int 会将 null 当成强攻 0，可能误中合法提交的收据。
	var choices []*int
	if err := common.Unmarshal(data, &choices); err != nil || len(choices) != 3 {
		return ErrAction
	}
	for _, choice := range choices {
		if choice == nil || *choice < SparBountyStrong || *choice > SparBountyBreak {
			return ErrAction
		}
	}
	*moves = HeroMoves{*choices[0], *choices[1], *choices[2]}
	return nil
}

func (moves HeroMoves) MarshalJSON() ([]byte, error) {
	if len(moves) == 1 {
		return common.Marshal(moves[0])
	}
	return common.Marshal([]int(moves))
}

// normalize 补上存档里省略的空表，恢复灵兽和法器已用过的最大编号。
func (h *Hero) normalize() {
	if h.Cards == nil {
		h.Cards = []dungeon.Card{}
	}
	if h.Deck == nil {
		h.Deck = []int{}
	}
	if h.Relics == nil {
		h.Relics = []string{}
	}
	if h.Worn == nil {
		h.Worn = []string{}
	}
	if h.Potions == nil {
		h.Potions = map[string]int{}
	}
	if h.Keys == nil {
		h.Keys = map[string]int{}
	}
	if h.Nodes == nil {
		h.Nodes = map[string]*NodeRecord{}
	}
	if h.Cave == nil {
		h.Cave = map[string]int{}
	}
	// 在 tick 推进 Last 之前修复缺失的灵露回复时间，未开启的旧档保持 nil。
	if h.SpiritTree != nil {
		h.SpiritTree.normalize(h.Last)
	}
	if h.DuelInsight != nil {
		h.DuelInsight.Wins = max(h.DuelInsight.Wins, 0)
	}
	h.SparWins = max(h.SparWins, 0)
	if h.SpiritTreeDew != nil {
		h.SpiritTreeDew.Streak = max(h.SpiritTreeDew.Streak, 0)
		h.SpiritTreeDew.TotalDays = max(h.SpiritTreeDew.TotalDays, 0)
		h.SpiritTreeDew.CycleCount = max(h.SpiritTreeDew.CycleCount, 0)
		h.SpiritTreeDew.Nourishment = max(h.SpiritTreeDew.Nourishment, 0)
	}
	if h.Refine == nil {
		h.Refine = map[string]int{}
	}
	if h.Bless == nil {
		h.Bless = map[string]int{}
	}
	if h.Furnaces == nil {
		h.Furnaces = []*Brew{}
	}
	if h.Elixirs == nil {
		h.Elixirs = map[string][3]int{}
	}
	if h.Buffs == nil {
		h.Buffs = map[string]*Buff{}
	}
	if h.Mastery == nil {
		h.Mastery = map[string]int{}
	}
	if h.Beasts == nil {
		h.Beasts = []*Beast{}
	}
	if h.BeastPatrols == nil {
		h.BeastPatrols = []BeastPatrol{}
	}
	for _, patrol := range h.BeastPatrols {
		h.NextBeastPatrol = max(h.NextBeastPatrol, patrol.Id)
	}
	// 已放生的灵兽仍可能被出战配置、配装方案或当日抚灵记录引用，不能把它的编号分给新蛋。
	h.NextBeast = max(0, h.NextBeast, h.BeastOut)
	for _, b := range h.Beasts {
		h.NextBeast = max(h.NextBeast, b.Id)
	}
	for _, id := range h.BeastPetIDs {
		h.NextBeast = max(h.NextBeast, id)
	}
	for _, p := range h.BuildPresets {
		if p != nil {
			h.NextBeast = max(h.NextBeast, p.Beast)
		}
	}
	h.syncBeastDex()
	if h.GearBag == nil {
		h.GearBag = []*Gear{}
	}
	h.ForgePity = min(max(h.ForgePity, 0), ForgePityMax)
	if h.Equipped == nil {
		h.Equipped = map[string]int{}
	}
	if h.Achieves == nil {
		h.Achieves = map[string]int64{}
	}
	if h.Meridians == nil {
		h.Meridians = map[string]int{}
	}
	for _, g := range h.GearBag {
		if g != nil && g.Id > h.NextGear {
			h.NextGear = g.Id
		}
	}
}

// NewHero 按流派创建主角：初始牌组全部放进牌组，本命法宝戴在身上，炼气一层。
func NewHero(class string, now int64) (*Hero, error) {
	if !dungeon.IsClass(class) {
		return nil, ErrAction
	}
	h := &Hero{Class: class, Layer: 1, Last: now, Cards: dungeon.StarterDeck(class)}
	h.normalize()
	for i := range h.Cards {
		h.Deck = append(h.Deck, i)
	}
	relic := dungeon.ClassRelic(class)
	h.Relics = append(h.Relics, relic)
	h.Worn = append(h.Worn, relic)
	return h, nil
}

// StatPart 是一项属性的一份来源，N 是这一份给了多少。Key：
//   - 永久的：class 流派、layer 层数、realm 境界、spring 灵泉、temper 淬体丹、golden 九转金丹、array 聚灵阵、quiet 静室
//   - 戴着才有的：refine 祭炼过的法宝
//   - 药力：jingang 金刚丹、longhu 龙虎丹，Left 是还管几场
//   - 闭关速度另有 base 每小时的基数
type StatPart struct {
	Key  string `json:"key"`
	N    int    `json:"n"`
	Left int    `json:"left,omitempty"`
}

func partsSum(parts []StatPart) int {
	sum := 0
	for _, p := range parts {
		sum += p.N
	}
	return sum
}

// hpParts 是最大生命的来源：流派的初始生命，每多一层、每高一个境界都更多，洞府的灵泉、戴着的命路法宝与淬体丹再加；
// 金刚寺的弟子另有门派加成。
func (h *Hero) hpParts(refine RefineBonus) []StatPart {
	parts := []StatPart{
		{Key: "class", N: dungeon.ClassHP(h.Class)}, {Key: "layer", N: heroLayerHP * (h.Layer - 1)},
		{Key: "realm", N: heroRealmHP * h.Realm}, {Key: "spring", N: springHP * h.Cave[RoomSpring]},
		{Key: "refine", N: refine.HP}, {Key: "temper", N: h.Tempered},
	}
	if h.npcPerk() == PerkVitality {
		parts = append(parts, StatPart{Key: "sect", N: perkHP})
	}
	return parts
}

// strengthParts 是开战力量的来源：每高一个境界多一点，戴着的锋路法宝与九转金丹再加；天剑宗的弟子另有门派加成。
// 龙虎丹的药力另算(StatSheet)。
func (h *Hero) strengthParts(refine RefineBonus) []StatPart {
	parts := []StatPart{{Key: "realm", N: h.Realm}, {Key: "refine", N: refine.Strength}, {Key: "golden", N: h.Golden}}
	if h.npcPerk() == PerkStrength {
		parts = append(parts, StatPart{Key: "sect", N: 1})
	}
	return parts
}

// MaxHP 是主角的最大生命，不超过战斗的上限。
func (h *Hero) MaxHP() int { return min(partsSum(h.hpParts(h.refineBonus())), dungeon.BattleMaxHP) }

// Strength 是主角开战时的力量(不含药力)，不超过战斗的上限。
func (h *Hero) Strength() int {
	return min(partsSum(h.strengthParts(h.refineBonus())), dungeon.BattleMaxStrength)
}

// Block 是主角开战时的护体：戴着的御路法宝给的(金刚丹的药力另算)。
func (h *Hero) Block() int { return min(h.refineBonus().Block, dungeon.BattleMaxBlock) }

// StatSheet 是主角的属性与来源，页面拿它解释数字是怎么来的。生命、开战力量、开战护体是各来源加起来再按战斗的上限
// (Cap)截断，力量与护体含下一场开战会用上的药力；闭关每小时的修为是 base × 2^境界 × (1 + 聚灵阵 + 静室)，Rate 里
// realm 是这个倍数，array、quiet 是百分点。
type StatSheet struct {
	HP          []StatPart `json:"hp"`
	HPCap       int        `json:"hp_cap"`
	Strength    []StatPart `json:"strength"`
	StrengthCap int        `json:"strength_cap"`
	Block       []StatPart `json:"block"`
	BlockCap    int        `json:"block_cap"`
	Rate        []StatPart `json:"rate"`
	// MeditationPct 是自然闭关额外相乘的灵脉百分点，不混入 Rate 中相加的聚灵阵、静室与门派来源。
	MeditationPct int `json:"meditation_pct"`
	// Equip 是当前穿戴本命法器与五行套装的加成明细。
	Equip *EquipSummary `json:"equip,omitempty"`
	// Meridian 是奇经八脉的修炼加成明细(仅在历练生效)。
	Meridian *MeridianSummary `json:"meridian,omitempty"`
	// MeridianResonance 是由八脉等级即时推导的周天共鸣加成明细。
	MeridianResonance *MeridianResonance `json:"meridian_resonance,omitempty"`
	// BeastBond 是万灵图鉴羁绊的实时明细。旧的历练 Mods 字段仍在视图中兼容，
	// 洞府羁绊的修行加成只作用于闭关、游历和兽苑喂养。
	BeastBond *BeastBondsView `json:"beast_bond,omitempty"`
}

// heroStats 只在本次构建视图或开局时复用。基础力量、护体先封顶，药力随后单独计算。
type heroStats struct {
	refine                 RefineBonus
	hpParts, strengthParts []StatPart
	maxHP, strength, block int
	equip                  EquipSummary
	elements               [Elements]int
	meridian               MeridianSummary
	meridianResonance      MeridianResonance
	dex                    map[string]int
	bond                   BeastBondSummary
	bonds                  BeastBondsView
}

func (h *Hero) stats() heroStats {
	refine := h.refineBonus()
	equip, elements := h.equipSummary()
	dex := h.BeastDexView()
	bond := beastBondSummary(dex)
	hp, strength := h.hpParts(refine), h.strengthParts(refine)
	return heroStats{
		refine: refine, hpParts: hp, strengthParts: strength,
		maxHP:    min(partsSum(hp), dungeon.BattleMaxHP),
		strength: min(partsSum(strength), dungeon.BattleMaxStrength),
		block:    min(refine.Block, dungeon.BattleMaxBlock),
		equip:    equip, elements: elements, meridian: h.MeridianSummary(), meridianResonance: h.MeridianResonanceView(),
		dex: dex, bond: bond, bonds: h.beastBondsView(bond),
	}
}

// Sheet 返回主角现在的属性与来源，s 是宗门(闭关速度看聚灵阵)。
func (h *Hero) Sheet(s *Sect) StatSheet {
	stats := h.stats()
	return h.sheet(s, &stats)
}

func (h *Hero) sheet(s *Sect, stats *heroStats) StatSheet {
	sheet := StatSheet{
		HP: stats.hpParts, HPCap: dungeon.BattleMaxHP,
		Strength: stats.strengthParts, StrengthCap: dungeon.BattleMaxStrength,
		Block: []StatPart{{Key: "refine", N: stats.refine.Block}}, BlockCap: dungeon.BattleMaxBlock,
		Rate:              make([]StatPart, 0, 6), // 四项基础来源，另有门派和经脉。
		Equip:             &stats.equip,
		Meridian:          &stats.meridian,
		MeridianResonance: &stats.meridianResonance,
		BeastBond:         &stats.bonds,
	}
	sheet.Rate = append(sheet.Rate,
		StatPart{Key: "base", N: heroExpPerHour}, StatPart{Key: "realm", N: 1 << h.Realm},
		StatPart{Key: "array", N: int(math.Round(arrayCultivate * 100 * float64(s.Buildings[BuildingArray])))},
		StatPart{Key: "quiet", N: int(math.Round(quietCultivate * 100 * float64(h.Cave[RoomQuiet])))},
	)
	if h.npcPerk() == PerkInsight {
		sheet.Rate = append(sheet.Rate, StatPart{Key: "sect", N: int(math.Round(perkInsight * 100))})
	}
	if pct := stats.meridian.CultivatePct; pct > 0 {
		sheet.Rate = append(sheet.Rate, StatPart{Key: "meridian", N: pct})
	}
	if pct := stats.meridianResonance.Summary.CultivatePct; pct > 0 {
		sheet.Rate = append(sheet.Rate, StatPart{Key: "meridian_resonance", N: pct})
	}
	if h.Meditation != nil {
		sheet.MeditationPct = MeditationBonus(h.Meditation.Region)
	}
	if buff := h.Buffs[ElixirTiger]; buff != nil {
		sheet.Strength = append(sheet.Strength, StatPart{Key: ElixirTiger, N: buff.Power, Left: buff.Left})
	}
	if buff := h.Buffs[ElixirGuard]; buff != nil {
		sheet.Block = append(sheet.Block, StatPart{Key: ElixirGuard, N: buff.Power, Left: buff.Left})
	}
	return sheet
}

// RelicSlots 是能同时佩戴几件法宝。
func (h *Hero) RelicSlots() int { return 2 + h.Realm }

// Bottleneck 表示修到了本境界第九层圆满，要突破才能继续。
func (h *Hero) Bottleneck() bool {
	return h.Layer == MaxLayer && h.Exp >= ExpNeed(h.Realm, h.Layer)
}

// CultivateRate 是主角闭关每小时的修为：每高一个大境界快一倍(境界越高每层要的修为越多，主角靠它跟上章节)，聚灵阵每级
// 再加快(与弟子相同)，洞府的静室与太虚观的门派加成也加快，几项相加。
func (h *Hero) CultivateRate(s *Sect) float64 {
	bonus := arrayCultivate*float64(s.Buildings[BuildingArray]) + quietCultivate*float64(h.Cave[RoomQuiet])
	if h.npcPerk() == PerkInsight {
		bonus += perkInsight
	}
	if pct := h.MeridianCultivatePct(); pct > 0 {
		bonus += float64(pct) / 100
	}
	if pct := h.MeridianResonanceCultivatePct(); pct > 0 {
		bonus += float64(pct) / 100
	}
	rate := heroExpPerHour * float64(int(1)<<h.Realm) * (1 + bonus)
	if pct := h.BeastBondCultivationBonus().CultivatePct; pct > 0 {
		rate *= 1 + float64(pct)/100
	}
	return rate
}

// addExp 加修为并自动升层；第九层修满后修为不再增加，等突破。
func (h *Hero) addExp(gain float64) []Ev {
	if gain <= 0 || h.Bottleneck() {
		return nil
	}
	h.Exp += gain
	layers := 0
	for h.Layer < MaxLayer && h.Exp >= ExpNeed(h.Realm, h.Layer) {
		h.Exp -= ExpNeed(h.Realm, h.Layer)
		h.Layer++
		layers++
	}
	var evs []Ev
	if layers > 0 {
		evs = append(evs, Ev{K: "hero_layer", N: layers})
	}
	if h.Layer == MaxLayer && h.Exp >= ExpNeed(h.Realm, h.Layer) {
		h.Exp = ExpNeed(h.Realm, h.Layer)
		evs = append(evs, Ev{K: "hero_bottleneck"})
	}
	return evs
}

// tick 结算从上次到 now 的闭关修为(最多 OfflineCap 秒)，打仗时也在修炼。
func (h *Hero) tick(s *Sect, now int64) []Ev {
	h.ensureBasinStarted(now)
	if now <= h.Last {
		return nil
	}
	from := max(h.Last, now-OfflineCap)
	h.Last = now
	if h.Travel != nil || h.Bottleneck() {
		return nil
	}
	// 最近十二小时最多跨一次本地零点。按实际日期分段算灵潮，合并后一次入账。
	today := time.Unix(now, 0)
	year, month, day := today.Date()
	midnight := time.Date(year, month, day, 0, 0, 0, 0, time.Local).Unix()
	var gain float64
	if from < midnight {
		previous := time.Unix(from, 0).Format(time.DateOnly)
		gain = h.IdleRateAt(s, previous) * float64(midnight-from) / 3600
		from = midnight
	}
	gain += h.IdleRateAt(s, today.Format(time.DateOnly)) * float64(now-from) / 3600
	return h.addExp(gain)
}

// BreakChance 是主角现在突破的成功率(%)，pill 表示服破境丹。
func (h *Hero) BreakChance(pill bool) int {
	if h.Realm >= MaxRealm {
		return 0
	}
	chance := breakBase[h.Realm]
	if pill {
		chance += breakPill
	}
	return min(chance, breakMax)
}

// Unlocked 表示这个节点现在能去：章节对应的境界已经到了，前置节点都走过了。
func (h *Hero) Unlocked(n *JourneyNode) bool {
	if n.Chapter > h.Realm {
		return false
	}
	for _, id := range n.Requires {
		if h.cleared(id) == 0 {
			return false
		}
	}
	return true
}

func (h *Hero) cleared(id string) int {
	if r := h.Nodes[id]; r != nil {
		return r.Clears
	}
	return 0
}

// GatherReady 返回采集节点下一次能去的时间，现在就能去时为 0。
func (h *Hero) GatherReady(n *JourneyNode, now int64) int64 {
	if n.Kind != NodeGather {
		return 0
	}
	r := h.Nodes[n.Id]
	if r == nil || r.Clears == 0 || r.Last+n.Cooldown <= now {
		return 0
	}
	return r.Last + n.Cooldown
}

// RollDaily 将主角的每日计数和礼盒领取状态切换到当前记账日。
func (h *Hero) RollDaily(day string) {
	// 延迟的旧日结算不能重置今天已经用掉的灵光次数。
	if s := h.Spark; s != nil && s.Day < day {
		s.Day, s.UsedToday, s.Primed = day, 0, false
	}
	if h.ActivityDay != "" && h.ActivityDay < day {
		h.ActivityDay, h.ActivityClaimMask = "", 0
	}
	if h.Day != day {
		h.Day, h.DayRepeats, h.Salvaged = day, 0, 0
		if h.SpiritTree != nil {
			h.SpiritTree.Today = 0
		}
	}
}

// ActivityClockAhead 同时检查心跳、宗门与主角的结算时间，三者可能分别由不同操作推进。
func (sv *Save) ActivityClockAhead(now int64) bool {
	return now < sv.Seen || (sv.Sect != nil && now < sv.Sect.Last) || (sv.Hero != nil && now < sv.Hero.Last)
}

// HeroApply 执行一次历练操作：先结算闭关修为，再执行操作，返回这期间发生的事。还没有主角时只能创建；资源与丹药用宗门的，
// 宗门要已经建好。seed 只在开战时用到。出错时存档可能已经改了一部分，调用方不要保存。
func (sv *Save) HeroApply(a HeroAction, now int64, day string, seed uint64) ([]Ev, error) {
	s := sv.Sect
	if s == nil {
		return nil, ErrUnavailable
	}
	if a.Type == "create" {
		if sv.Hero != nil {
			return nil, ErrUnavailable
		}
		hero, err := NewHero(a.Class, now)
		if err != nil {
			return nil, err
		}
		// 兼容先开宗后创角的旧档。传功时已到账的器魂只转入一次。
		if r := s.AllianceMentor; r != nil && r.PendingEssence > 0 {
			hero.Essence += stockGain(hero.Essence, r.PendingEssence)
			r.PendingEssence = 0
		}
		sv.Hero = hero
		return []Ev{}, nil
	}
	h := sv.Hero
	if h == nil {
		return nil, ErrUnavailable
	}
	// 过期、重复和未达标请求不能推进闭关、孵化或切日。
	if a.Type == "tune_array" {
		if err := sv.checkArrayTuning(a, now, day); err != nil {
			return nil, err
		}
	}
	var leylineView *LeylineGatherView
	if a.Type == "leyline_gather" {
		var err error
		leylineView, err = sv.checkLeylineGather(a, now, day)
		if err != nil {
			return nil, err
		}
	}
	var formation *BeastFormationView
	if a.Type == "beast_formation" {
		var err error
		formation, err = sv.checkBeastFormation(a, now, day)
		if err != nil {
			return nil, err
		}
	}
	var steleTurn *steleCipherTurn
	if a.Type == "stele_cipher" {
		var err error
		steleTurn, err = sv.checkSteleCipher(a, now, day)
		if err != nil {
			return nil, err
		}
	}
	var observation *starObservation
	if a.Type == "star_observatory" {
		var err error
		observation, err = sv.checkStarObservatory(a, now, day)
		if err != nil {
			return nil, err
		}
	}
	if a.Type == "realm_compass" {
		if err := sv.checkRealmCompass(a, now, day); err != nil {
			return nil, err
		}
	}
	if a.Type == "read_gazette" || a.Type == "claim_gazette_milestone" {
		if err := sv.validateGazetteAction(a, now, day); err != nil {
			return nil, err
		}
	}
	if a.Type == "light_incense" {
		if sv.dailyAheadOf(day) {
			return nil, ErrStaleState
		}
		if err := h.checkIncense(s, a, now); err != nil {
			return nil, err
		}
	}
	// 印章资格只依赖已到达的地域和图鉴，拒绝重领时不推进闭关或切日。
	if a.Type == "atlas_claim" {
		if a.Region == nil || *a.Region < 0 || *a.Region >= len(Regions) {
			return nil, ErrAction
		}
		if h.Battle != nil || !h.canClaimTravelAtlas(*a.Region) {
			return nil, ErrUnavailable
		}
	}
	// 过期或错号在切日、闭关、孵化之前拒绝，连内存里的存档也不改变。
	if a.Type == "claim_spark" {
		p := h.Spark.active(now, day)
		if p == nil || a.SparkId == "" || a.SparkId != p.Id {
			return nil, ErrStaleState
		}
		if a.Choice == nil || *a.Choice < 0 || *a.Choice > 2 {
			return nil, ErrAction
		}
	}
	var mirror *HeartMirrorView
	if a.Type == "heart_mirror_choose" {
		if a.UserID <= 0 || a.Step == nil || *a.Step < 0 || *a.Step >= heartMirrorSteps ||
			a.Choice == nil || *a.Choice < 0 || *a.Choice > 1 || a.ExpectedDay == "" {
			return nil, ErrAction
		}
		mirror = h.HeartMirrorView(a.UserID, now)
		if mirror == nil || a.ExpectedDay != mirror.Day || *a.Step != mirror.Step || sv.dailyAheadOf(day) {
			return nil, ErrStaleState
		}
	}
	week, _ := WeekOf(day)
	if h.Tower.aheadOf(week) || (h.Weekly != nil && isoWeekAhead(h.Weekly.Week, week)) {
		return nil, ErrStaleState
	}
	// 过期的签文请求不能先切日、结算闭关或重置当日次数。
	if a.Type == "divine_lot" || a.Type == "reroll_lot" {
		if week == "" || a.ExpectedDay != day || sv.dailyAheadOf(day) || (h.Divination != nil && h.Divination.Day > day) {
			return nil, ErrStaleState
		}
	}
	if a.Type == "beast_sniff" {
		if err := sv.checkBeastSniff(a, now, day); err != nil {
			return nil, err
		}
	}
	if a.Type == "shake_fortune_tree" {
		if err := h.checkFortuneTree(a, now); err != nil {
			return nil, err
		}
	}
	var insight duelInsightQuestion
	if a.Type == "duel_insight_answer" {
		if a.UserID <= 0 || a.Choice == nil || *a.Choice < 0 || *a.Choice > 2 {
			return nil, ErrAction
		}
		var utcDay string
		utcDay, insight = h.duelInsightForDay(a.UserID, now)
		if utcDay == "" || a.ExpectedDay != utcDay || (h.DuelInsight != nil && h.DuelInsight.Day == utcDay) {
			return nil, ErrStaleState
		}
	}
	if a.Type == "spar_bounty" {
		if a.UserID <= 0 || !validSparBountyMoves(a.Moves) {
			return nil, ErrAction
		}
		if sv.sparBountyClockAhead(now) || sv.dailyAheadOf(day) || h.Day > day ||
			a.ExpectedDay != sparBountyDay(now) || h.SparBountyDay >= a.ExpectedDay ||
			(h.SparBountyResult != nil && h.SparBountyResult.Day >= a.ExpectedDay) {
			return nil, ErrStaleState
		}
	}
	// 晨露按 UTC 日校验，过期页面不能先推进闭关或每日状态。
	if a.Type == "tree_dew" {
		day := spiritTreeDewDay(now)
		if a.ExpectedDay == "" || a.ExpectedDay != day ||
			(h.SpiritTreeDew != nil && h.SpiritTreeDew.LastDay == day) {
			return nil, ErrStaleState
		}
	}
	// 宗门或契约可能已先切日，迟到的请求不能按旧周进度开战或领奖。
	if (a.Type == "tower" || a.Type == "trial" || a.Type == "tower_jump" || a.Type == "tower_milestone_claim") && sv.dailyAheadOf(day) {
		return nil, ErrStaleState
	}
	if a.Type == "tower_jump" || a.Type == "tower_milestone_claim" {
		if a.ExpectedWeek == nil || *a.ExpectedWeek == "" {
			return nil, ErrAction
		}
		if *a.ExpectedWeek != week {
			return nil, ErrStaleState
		}
	}
	var temper ForgePityView
	if a.Type == "forge_temper" {
		if _, err := time.Parse(time.DateOnly, a.ExpectedDay); err != nil {
			return nil, ErrAction
		}
		temper = h.forgePityView(s, now)
		if a.ExpectedDay != temper.Day || h.ForgeTemperDay > temper.Day || sv.dailyAheadOf(day) {
			return nil, ErrStaleState
		}
		if temper.Tempered {
			return nil, ErrUnavailable
		}
	}
	var milestone TowerMilestone
	if a.Type == "tower_milestone_claim" {
		if h.TowerMilestoneWeek > week {
			return nil, ErrStaleState
		}
		boxes := h.towerMilestones(week)
		if a.Tier == nil || *a.Tier < 1 || *a.Tier > len(boxes) {
			return nil, ErrAction
		}
		milestone = boxes[*a.Tier-1]
		if !milestone.Claimable {
			return nil, ErrUnavailable
		}
	}
	if a.Type == "beast_pet" {
		if a.BeastId <= 0 || a.ExpectedDay == "" {
			return nil, ErrAction
		}
		if a.ExpectedDay != beastCareDay(now) || h.beastCareAheadOf(now, a.ExpectedDay) || sv.dailyAheadOf(day) {
			return nil, ErrStaleState
		}
	}
	if a.Type == "claim_activity_chest" {
		if a.Tier == nil || a.ExpectedDay == "" {
			return nil, ErrAction
		}
		if a.ExpectedDay != day || h.ActivityDay > day || sv.dailyAheadOf(day) {
			return nil, ErrStaleState
		}
	}
	var curio *CurioBoxState
	if a.Type == "open_curio_box" {
		var err error
		curio, err = sv.prepareCurioBox(a, now, day)
		if err != nil {
			return nil, err
		}
	}
	if h.Day > day && TideOfDay(h.Day).Key != "" {
		return nil, ErrUnavailable
	}
	// 只读预览当天货架。过期请求在切日、闭关结算和孵化前拒绝。
	shop := h.treasureShopAt(s, day)
	if a.Type == "treasure_buy" || a.Type == "treasure_refresh" {
		if a.ExpectedDay == "" || a.ExpectedVersion == nil {
			return nil, ErrAction
		}
		if sv.dailyAheadOf(day) || a.ExpectedDay != day || shop == nil || shop.Day != day || *a.ExpectedVersion != shop.Version {
			return nil, ErrStaleState
		}
	}
	if h.BeastPetDay != "" && h.BeastPetDay < beastCareDay(now) {
		h.BeastPetDay, h.BeastPetIDs = "", nil
	}
	h.RollDaily(day)
	// 在突破前固定当天报价。无法换版时保留原货架，不能退回第 1 版。
	if shop != nil {
		h.TreasureShop = shop
	}
	evs := append(h.tick(s, now), h.hatchBeasts(now)...)
	h.rollWeekly(day)
	h.rollTower(week)
	if h.Battle != nil && a.Type != "sync" && a.Type != "flee" {
		return nil, ErrUnavailable
	}
	if sv.Duels != nil && sv.Duels.Active != nil && (a.Type == "fight" || a.Type == "climb" || a.Type == "trial" || a.Type == "tower") {
		return nil, ErrUnavailable
	}
	if (h.Travel != nil || h.Meditation != nil) && (a.Type == "fight" || a.Type == "climb" || a.Type == "trial" || a.Type == "tower") {
		return nil, ErrUnavailable
	}
	var more []Ev
	var err error
	switch a.Type {
	case "sync":
	case "deck":
		err = h.setDeck(a.Deck)
	case "preset_save":
		err = h.savePreset(a.Index, a.Name)
	case "preset_load":
		err = h.loadPreset(a.Index)
	case "preset_delete":
		err = h.deletePreset(a.Index)
	case "wear":
		err = h.wear(a.Relics)
	case "upgrade":
		more, err = h.upgrade(s, a.Card)
	case "forget":
		err = h.forget(a.Card)
	case "salvage":
		more, err = h.salvage(s, a.Card)
	case "breakthrough":
		more, err = h.breakthrough(s, a.UsePill)
	case "tribulation_start", "tribulation_strike":
		more, err = h.applyTribulation(s, a, now)
	case "visit":
		more, err = h.visit(s, a.Node, a.Option, now)
	case "fight":
		err = h.fight(s, a.Node, a.Team, seed, now)
	case "climb":
		err = h.climb(s, a.Team, seed, now)
	case "trial":
		err = h.trial(s, a, seed, now)
	case "tower":
		err = h.challengeTower(s, a, seed, now)
	case "tower_milestone_claim":
		more = h.claimTowerMilestone(s, week, milestone)
	case "tower_jump":
		more, err = h.jumpTower(s)
		if err == nil {
			h.AddRoadPoints(day, RoadPtsBattle)
		}
	case "craft":
		more, err = h.craft(s, a.Item, a.Count)
	case "qi":
		more, err = h.takeQi(s, a.Item, now)
	case "room", "build_room":
		more, err = h.buildRoom(s, a.Item, a.ExpectedLevel)
		if err == nil {
			h.ensureBasinStarted(now)
		}
	case "duel_insight_answer":
		more = h.answerDuelInsight(s, a.ExpectedDay, insight, *a.Choice)
	case "spar_bounty":
		more = h.applySparBounty(s, a.Moves, sparBountyChallengeFor(a.UserID, now))
	case "claim_spark":
		more = h.claimSpark(s, *a.Choice)
	case "treasure_buy", "treasure_refresh":
		more, err = sv.applyTreasureShop(a)
	case "open_curio_box":
		more, err = h.openCurioBox(s, curio, now)
	case "shake_spirit_tree":
		more, err = h.shakeSpiritTree(s, a, now, day)
	case "shake_fortune_tree":
		more = h.shakeFortuneTree(s, a, now)
	case "tree_dew":
		more, err = h.waterSpiritTree(s, a, now)
	case "heart_mirror_choose":
		more = h.chooseHeartMirror(s, mirror, *a.Choice)
	case "tune_array":
		h.ArrayDay, h.ArraySolves = a.ExpectedDay, max(0, h.ArraySolves)+1
		more = s.gain(Cost{Stone: arrayStone})
	case "leyline_gather":
		more = h.applyLeylineGather(s, leylineView, a.Picks)
	case "beast_formation":
		more = h.applyBeastFormation(s, formation, a.Picks)
	case "stele_cipher":
		more = sv.applySteleCipher(a, steleTurn, evs)
	case "star_observatory":
		more, err = sv.applyStarObservatory(a, observation, evs, now)
	case "realm_compass":
		more = sv.applyRealmCompass(a, evs)
	case "read_gazette":
		more = h.readGazette(s, now)
	case "claim_gazette_milestone":
		more = h.claimGazetteMilestone(s, *a.Tier)
	case "light_incense":
		more, err = h.lightIncense(s, *a.Kind, a.ExpectedDay)
	case "collect_basin":
		more, err = h.collectBasin(s, now)
		if err == nil {
			h.AddRoadPoints(day, RoadPtsBasin)
		}
	case "unlock_cave_theme":
		more, err = h.unlockCaveTheme(s, a.Item)
	case "set_cave_theme":
		more, err = h.setCaveTheme(a.Item)
	case "refine":
		more, err = h.refine(s, a.Item)
	case "transmog_unlock", "transmog_equip":
		more, err = h.applyTransmog(s, a)
	case "forge_temper":
		more = h.temperForge(s, temper)
	case "forge_gear":
		more, err = h.forgeGear(s, a.Item, a.Option)
		if err == nil {
			h.AddRoadPoints(day, RoadPtsCraft)
		}
	case "equip_gear":
		more, err = h.equipGear(a.Index)
	case "unequip_gear":
		more, err = h.unequipGear(a.Item)
	case "enhance_gear":
		more, err = h.enhanceGear(s, a.Index)
		if err == nil {
			h.AddRoadPoints(day, RoadPtsCraft)
		}
	case "reforge_gear":
		more, err = h.reforgeGear(s, a.Index, a.Option)
	case "dismantle_gear":
		more, err = h.dismantleGear(s, a.Index)
	case "batch_dismantle_gear":
		more, err = h.batchDismantleGear(s, a.Grade, a.DismantlePreview)
	case "enchant_gear":
		more, err = h.enchantGear(s, a.Index, a.Option)
		if err == nil {
			h.AddRoadPoints(day, RoadPtsCraft)
		}
	case "inherit_gear":
		more, err = h.inheritGear(s, a.Index, a.Target, a.InheritPreview)
	case "ascend_gear":
		more, err = h.ascendGear(s, a.Index)
		if err == nil {
			h.AddRoadPoints(day, RoadPtsCraft)
		}
	case "save_build_preset":
		err = h.saveBuildPreset(a.Index, a.Name)
	case "apply_build_preset":
		more, err = h.applyBuildPreset(a.Index)
	case "delete_build_preset":
		err = h.deleteBuildPreset(a.Index)
	case "comprehend_arm":
		more, err = h.comprehendArm(s, a.Item)
	case "open_meridian":
		more, err = h.openMeridian(s, a.Item, a.ExpectedLevel)
		if err == nil {
			h.AddRoadPoints(day, RoadPtsCraft)
		}
	case "reset_meridians":
		more, err = h.resetMeridians(s, a.UsePill, a.ExpectedMeridians)
	case "divine_lot", "reroll_lot":
		more, err = h.divineLot(s, a.Type == "reroll_lot", day)
	case "resolve_tide_encounter":
		more, err = h.resolveTideEncounter(s, a, day)
		if err == nil {
			h.AddRoadPoints(day, RoadPtsTide)
		}
	case "claim_mastery_trial":
		more, err = h.claimMasteryTrial(s, a.Index)
	case "claim_activity_chest":
		more, err = h.claimActivityChest(s, *a.Tier, day)
	case "claim_road":
		roadMonth := RoadMonth(day)
		if roadMonth == "" {
			roadMonth = roadMonthFor(h, s, now)
		}
		more, err = h.claimRoad(s, a, roadMonth)
	case "claim_achieve":
		more, err = sv.claimAchieve(a.Item, now)
	case "atlas_claim":
		more = h.claimTravelAtlas(s, *a.Region)
	case "set_title":
		err = sv.setTitle(a.Item)
	case "equip_title":
		if err := h.DaoTitleViews(s).check(a.Title); err != nil {
			return nil, err
		}
		h.Title = a.Title
	case "brew":
		more, err = h.brew(s, a.Item, a.Fire, now)
	case "stoke":
		more, err = h.stoke(a.Index, now)
	case "collect":
		more, err = h.collect(s, a.Index, now)
	case "collect_all", "claim_all_elixirs":
		more, err = h.collectAll(s, now)
	case "elixir":
		more, err = h.takeElixir(s, a.Item, a.Grade, a.ExpectedBuff, now)
	case "lure":
		more, err = h.lure(s, a.Item, now)
	case "feed":
		more, err = h.feedBeast(s, a.Beast, a.Item, day)
	case "feed_beast_batch":
		more, err = h.feedBeastBatch(s, a.Beast, a.Item, a.Count, day)
	case "play":
		more, err = h.playBeast(a.Beast, day)
	case "beast_sniff":
		more = sv.sniffBeastHunt(a, evs)
	case "beast_pet":
		more, err = h.petBeast(s, a.BeastId, a.ExpectedDay)
	case "evolve":
		more, err = h.evolveBeast(s, a.Beast)
	case "awaken_beast":
		more, err = h.awakenBeast(s, a.Beast, a.ExpectedAwaken)
		if err == nil {
			h.AddRoadPoints(day, RoadPtsCraft)
		}
	case "refine_beast_aptitude":
		more, err = h.refineBeastAptitude(s, a.Beast)
	case "summon":
		err = h.summonBeast(a.Beast)
	case "rename":
		err = h.renameBeast(a.Beast, a.Name)
	case "release":
		more, err = h.releaseBeast(s, a.Beast)
	case "start_beast_patrol":
		more, err = h.startBeastPatrol(a.Beast, a.Site, now)
	case "claim_beast_patrol":
		more, err = h.claimBeastPatrol(s, a.PatrolId, now)
	case "cancel_beast_patrol":
		more, err = h.cancelBeastPatrol(a.PatrolId, now)
	case "flee":
		if h.Battle == nil {
			return nil, ErrUnavailable
		}
		if a.BattleToken != h.Battle.Token {
			return nil, ErrBattleMoved
		}
		more = h.injureTeam(s, now)
		h.endBattle()
		h.Stats.Losses++
	default:
		err = ErrAction
	}
	if err != nil {
		return nil, err
	}
	switch a.Type {
	case "shake_spirit_tree", "tree_dew", "forge_gear", "enhance_gear", "collect", "collect_all", "claim_all_elixirs",
		"room", "build_room", "open_meridian":
		h.advanceSpark(now)
	}
	return append(evs, more...), nil
}

// setDeck 按收藏里的下标重新挑选牌组，同一张不能挑两次。
func (h *Hero) setDeck(deck []int) error {
	if len(deck) < DeckMin || len(deck) > DeckMax {
		return ErrAction
	}
	seen := map[int]bool{}
	for _, i := range deck {
		if i < 0 || i >= len(h.Cards) || seen[i] {
			return ErrAction
		}
		seen[i] = true
	}
	h.Deck = slices.Clone(deck)
	return nil
}

// wear 换上一组法宝：只能戴自己有的，数量不超过佩戴上限。
func (h *Hero) wear(relics []string) error {
	if len(relics) > h.RelicSlots() {
		return ErrUnavailable
	}
	seen := map[string]bool{}
	for _, id := range relics {
		if seen[id] || !slices.Contains(h.Relics, id) {
			return ErrAction
		}
		seen[id] = true
	}
	h.Worn = slices.Clone(relics)
	return nil
}

// upgrade 花灵石参悟收藏里的一张功法。
func (h *Hero) upgrade(s *Sect, index int) ([]Ev, error) {
	if index < 0 || index >= len(h.Cards) || !dungeon.Upgradable(h.Cards[index]) {
		return nil, ErrAction
	}
	cost := Cost{Stone: UpgradeCost[dungeon.CardRarity(h.Cards[index].Id)]}
	if err := s.pay(cost); err != nil {
		return nil, err
	}
	h.Cards[index].Up = true
	return []Ev{{K: "res", S: "stone", N: -cost.Stone}, {K: "hero_upgrade", S: h.Cards[index].Id}}, nil
}

// SalvageYield 是拆解这张功法得的灵石：按稀有度，参悟过的另退一半参悟的灵石。不认识的功法为 -1。
func SalvageYield(c dungeon.Card) int {
	rarity := dungeon.CardRarity(c.Id)
	if rarity < 0 || rarity >= len(SalvageStone) {
		return -1
	}
	if c.Up {
		return SalvageStone[rarity] + UpgradeCost[rarity]/2
	}
	return SalvageStone[rarity]
}

// salvage 拆解一张收藏里的功法换灵石(与丢掉一样，牌组预设里有这张的一起拿掉)，每天最多 SalvageDaily 张。事件
// hero_salvage 的 N 是得的灵石，V 为 1 表示拆的是参悟过的。
func (h *Hero) salvage(s *Sect, index int) ([]Ev, error) {
	if index < 0 || index >= len(h.Cards) {
		return nil, ErrAction
	}
	card := h.Cards[index]
	stone := SalvageYield(card)
	if stone < 0 {
		return nil, ErrAction
	}
	if h.Salvaged >= SalvageDaily {
		return nil, ErrUnavailable
	}
	if err := h.forget(index); err != nil {
		return nil, err
	}
	h.Salvaged++
	ev := Ev{K: "hero_salvage", S: card.Id, N: stone}
	if card.Up {
		ev.V = 1
	}
	return append([]Ev{ev}, s.gain(Cost{Stone: stone})...), nil
}

// forget 从收藏里丢掉一张功法，给新的功法腾地方；牌组预设里有这张的一起拿掉。
func (h *Hero) forget(index int) error {
	if index < 0 || index >= len(h.Cards) {
		return ErrAction
	}
	h.Cards = slices.Delete(h.Cards, index, index+1)
	h.Deck = slices.DeleteFunc(h.Deck, func(i int) bool { return i == index })
	for i, d := range h.Deck {
		if d > index {
			h.Deck[i] = d - 1
		}
	}
	h.dropFromPresets(index)
	return nil
}

// breakthrough 第九层圆满时冲击下一个境界，要用掉本境界的机缘；可以服宗门的破境丹。失败损失一部分修为，机缘不会丢。
func (h *Hero) breakthrough(s *Sect, pill bool) ([]Ev, error) {
	if h.Realm >= MaxRealm || !h.Bottleneck() {
		return nil, ErrUnavailable
	}
	key := BreakKeys[h.Realm]
	if key == "" || h.Keys[key] < 1 {
		return nil, ErrUnavailable
	}
	if pill {
		if s.Pills[PillBreak] < 1 {
			return nil, ErrCost
		}
		s.Pills[PillBreak]--
	}
	var evs []Ev
	if pill {
		evs = append(evs, Ev{K: "pill", S: PillBreak, N: -1})
	}
	if !s.Rng.Chance(h.BreakChance(pill)) {
		h.Exp = math.Max(0, h.Exp-breakFailExp*ExpNeed(h.Realm, h.Layer))
		return append(evs, Ev{K: "hero_break_fail"}), nil
	}
	h.Keys[key]--
	if h.Keys[key] == 0 {
		delete(h.Keys, key)
	}
	h.Realm++
	h.Layer, h.Exp = 1, 0
	h.Stats.Breakthroughs++
	return append(evs, Ev{K: "hero_realm", N: h.Realm}), nil
}

// visit 走过一个剧情或采集节点。剧情只走一次，有抉择的要选一个(option)；采集隔 Cooldown 秒可以再去。
func (h *Hero) visit(s *Sect, id, option string, now int64) ([]Ev, error) {
	n := JourneyNodeOf(id)
	if n == nil || (n.Kind != NodeStory && n.Kind != NodeGather) {
		return nil, ErrAction
	}
	pick, err := n.option(option)
	if err != nil {
		return nil, err
	}
	if !h.Unlocked(n) {
		return nil, ErrUnavailable
	}
	if n.Kind == NodeStory && h.cleared(id) > 0 {
		return nil, ErrUnavailable
	}
	if h.GatherReady(n, now) > 0 {
		return nil, ErrUnavailable
	}
	// 山河奇遇解谜节点校验：答案必须与前置起始节点的抉择一致，前置抉择缺失时拒绝写入。
	var puzzleSource string
	var puzzleMap map[string]string
	switch n.Id {
	case "ql_cave":
		puzzleSource = "ql_well"
		puzzleMap = map[string]string{"lamp": "spring_pine_moon", "reflection": "moon_pine_spring"}
	case "cx_ember":
		puzzleSource = "cx_ruin"
		puzzleMap = map[string]string{"rekindle": "amber_flame", "quench": "crimson_forge"}
	case "bm_echo":
		puzzleSource = "bm_stele"
		puzzleMap = map[string]string{"listen": "still_frost", "draw": "shatter_ice"}
	case "wy_mist":
		puzzleSource = "wy_shrine"
		puzzleMap = map[string]string{"ring": "follow_chime", "offer": "follow_scent"}
	}
	if puzzleSource != "" {
		var want string
		if prev := h.Nodes[puzzleSource]; prev != nil {
			want = puzzleMap[prev.Pick]
		}
		if want == "" {
			return nil, ErrUnavailable
		}
		if pick == nil || pick.Key != want {
			return nil, ErrAction
		}
	}
	evs := h.clear(s, n, now)
	var bonusEssence int
	switch n.Id {
	case "cx_legacy":
		bonusEssence = 25
	case "bm_oath":
		bonusEssence = 35
	case "wy_pact":
		bonusEssence = 45
	}
	if bonusEssence > 0 {
		h.Essence += bonusEssence
		evs = append(evs, Ev{K: "hero_essence", N: bonusEssence})
	}
	if pick == nil {
		return evs, nil
	}
	// 抉择只在第一次走过时做(剧情只走一次)：记下选了哪一个，再加给它的奖励。
	h.Nodes[n.Id].Pick = pick.Key
	evs = append(evs, s.gain(pick.Reward)...)
	for _, pill := range PillKeys {
		if count := pick.Pills[pill]; count > 0 {
			s.Pills[pill] += count
			evs = append(evs, Ev{K: "pill", S: pill, N: count})
		}
	}
	for _, rare := range RareKeys {
		if count := pick.Rare[rare]; count > 0 {
			s.Rare[rare] += count
			evs = append(evs, Ev{K: "rare", S: rare, N: count})
		}
	}
	return evs, nil
}

// clear 记下通过一个节点并发奖励：第一次给全部修为、资源与法宝丹符机缘，之后修为减半、资源按每天的次数。
func (h *Hero) clear(s *Sect, n *JourneyNode, now int64) []Ev {
	r := h.Nodes[n.Id]
	if r == nil {
		r = &NodeRecord{}
		h.Nodes[n.Id] = r
	}
	first := r.Clears == 0
	r.Clears++
	r.Last = now
	evs := []Ev{{K: "hero_clear", S: n.Id, N: r.Clears}}
	exp := float64(n.Exp)
	reward := n.First
	if !first {
		exp /= 2
		reward = Cost{}
		if h.DayRepeats < DailyRepeatRewards && n.Repeat != (Cost{}) {
			h.DayRepeats++
			reward = n.Repeat
		}
	}
	if exp > 0 {
		evs = append(evs, Ev{K: "hero_exp", N: int(math.Round(exp))})
		evs = append(evs, h.addExp(exp)...)
	}
	evs = append(evs, s.gain(reward)...)
	if !first {
		return evs
	}
	if n.Relic != "" && !slices.Contains(h.Relics, n.Relic) {
		h.Relics = append(h.Relics, n.Relic)
		evs = append(evs, Ev{K: "hero_relic", S: n.Relic})
		if len(h.Worn) < h.RelicSlots() {
			h.Worn = append(h.Worn, n.Relic)
		}
	}
	for _, p := range n.Potions {
		if h.Potions[p] < MaxPotionStack {
			h.Potions[p]++
			evs = append(evs, Ev{K: "hero_potion", S: p, N: 1})
		}
	}
	if n.Key != "" {
		h.Keys[n.Key]++
		evs = append(evs, Ev{K: "hero_key", S: n.Key})
	}
	if n.Id == StepsUnlock {
		evs = append(evs, Ev{K: "hero_steps_open"})
	}
	return evs
}

// clearStep 记下登上问心阶的一级并发奖励：修为、宗门资源，强敌与首领那一级另给丹药。
func (h *Hero) clearStep(s *Sect, st Step) []Ev {
	h.Steps = st.Step
	evs := []Ev{{K: "hero_step", N: st.Step}, {K: "hero_exp", N: st.Exp}}
	evs = append(evs, h.addExp(float64(st.Exp))...)
	evs = append(evs, s.gain(st.Reward)...)
	if st.Pill != "" {
		s.Pills[st.Pill]++
		evs = append(evs, Ev{K: "pill", S: st.Pill, N: 1})
	}
	return evs
}

// fight 在一个战斗节点开战。
func (h *Hero) fight(s *Sect, id string, team []int, seed uint64, now int64) error {
	n := JourneyNodeOf(id)
	if n == nil || (n.Kind != NodeCombat && n.Kind != NodeElite && n.Kind != NodeBoss) {
		return ErrAction
	}
	if !h.Unlocked(n) {
		return ErrUnavailable
	}
	hp, dmg := EnemyScale(n)
	return h.startBattle(s, &HeroBattle{Node: id}, n.Kind, n.Enemies, hp, dmg, team, battleRules{}, seed, now)
}

// climb 挑战问心阶的下一级。
func (h *Hero) climb(s *Sect, team []int, seed uint64, now int64) error {
	if !h.StepsOpen() || h.Steps >= MaxSteps {
		return ErrUnavailable
	}
	st := StepOf(h.Steps + 1)
	return h.startBattle(s, &HeroBattle{Step: st.Step}, st.Kind, st.Enemies, st.HP, st.Dmg, team, battleRules{}, seed, now)
}

// battleRules 是周天试炼的天象或星渊无尽塔词缀对主角这一边的改动：Bare 不带丹符、随行弟子与灵兽，
// Strength、Block 是开战多的力量与护体，ExtraMods 是星渊词缀的额外历练斗法加成。主线节点与问心阶为零值。
type battleRules struct {
	Bare      bool
	Strength  int
	Block     int
	ExtraMods doufa.Mods
}

// JourneySetup 把主角养成与一组历练敌人换成斗法开局。境界、层数、洞府、祭炼、丹药与参悟均在此生效，
// 不影响九幽秘境；普通敌人分两波，精英与首领前有一波地域敌人。
func (h *Hero) JourneySetup(kind string, enemies []string, hp, dmg, chapter int) doufa.Setup {
	stats := h.stats()
	return h.journeySetup(kind, enemies, hp, dmg, chapter, &stats)
}

func (h *Hero) journeySetup(kind string, enemies []string, hp, dmg, chapter int, stats *heroStats) doufa.Setup {
	region := Regions[min(max(chapter, 0), len(Regions)-1)]
	count := 1
	if kind == NodeCombat {
		count = 3
	}
	var last []doufa.Group
	if len(enemies) > 0 {
		last = make([]doufa.Group, len(enemies))
		for i, enemy := range enemies {
			last[i] = doufa.Group{Foe: enemy, N: count}
		}
	}
	waves := [][]doufa.Group{{{Foe: region.Foes[0], N: 3}}, last}
	setup := h.duelSetup(doufa.Setup{Room: region.Rooms[0], Waves: waves, Scale: doufa.FoeScale{HP: hp, Dmg: dmg}})
	block, strength := h.buffPower()
	block += stats.block
	strength += stats.strength
	setup.Mods = doufa.Mods{
		Vigor:  max(stats.maxHP-dungeon.ClassHP(h.Class), 0) + block,
		Damage: 5 * strength, Ward: block / 12,
	}
	// 参悟的功法作为常驻修行所得，不再依赖牌组或出牌。
	for _, card := range h.Cards {
		if card.Up {
			setup.Mods.Damage++
		}
	}
	// 佩戴法宝的固有被动在历练、问心阶与周天试炼里生效，带不进九幽秘境。
	for _, relic := range h.Worn {
		addMods(&setup.Mods, RelicMods(relic))
	}
	// 穿戴的本命法器与五行套装加成仅在历练(含问心阶、周天试炼)生效，不影响九幽秘境。
	addMods(&setup.Mods, stats.equip.TotalMods)
	// 奇经八脉加成仅在历练(含问心阶、周天试炼)生效，不影响九幽秘境。
	addMods(&setup.Mods, stats.meridian.Mods)
	// 万灵图鉴羁绊加成仅在历练(含问心阶、周天试炼)生效，不影响九幽秘境。
	addMods(&setup.Mods, stats.bond.Mods)
	// 天劫道印只计入历练，和其他养成一起截断。
	addMods(&setup.Mods, h.tribulationMods())
	// 出战灵兽作为战场伙伴随行出击(含五行共鸣与万灵羁绊加成)，同样仅在历练斗法生效，绝不带入九幽秘境。
	if b, err := h.availableBeast(h.BeastOut); err == nil {
		setup.Beast = b.fightSetup(stats.meridian.BeastPct+stats.bond.PowerPct, stats.elements)
	}
	clampMods(&setup.Mods)
	return setup
}

// companionBonus 是随行弟子按境界提供的本场斗法伤害百分数与额外生命，开战与界面展示共用。
func companionBonus(realm int) (damagePct, hp int) {
	return 3 + realm, 5 + 2*realm
}

// startBattle 开始一场斗法：先验证随行弟子，再把丹符与灵兽折成本场加成。丹符在开战时生效并消耗；
// 退走不退已生效的丹符。种子与开局只在发起操作的回应里交给浏览器，读取状态只给战斗概况。
func (h *Hero) startBattle(s *Sect, battle *HeroBattle, kind string, enemies []string, hp, dmg int, team []int,
	rules battleRules, seed uint64, now int64) error {
	if len(team) > CompanionMax {
		return ErrAction
	}
	if rules.Bare && len(team) > 0 {
		return ErrAction
	}
	for i, id := range team {
		d := s.disciple(id)
		if d == nil || slices.Contains(team[:i], id) {
			return ErrAction
		}
		if !d.home(now) {
			return ErrUnavailable
		}
	}
	chapter := Chapters - 1
	if n := JourneyNodeOf(battle.Node); n != nil {
		chapter = n.Chapter
	}
	if battle.Trial > 0 && h.Weekly != nil {
		chapter = h.Weekly.Chapter
	}
	if battle.TowerFloor > 0 {
		chapter = MaxRealm
	}
	setup := h.JourneySetup(kind, enemies, hp, dmg, chapter)
	setup.Mods.Damage += 5 * rules.Strength
	setup.Mods.Vigor += rules.Block
	setup.Mods.Ward += rules.Block / 12
	addMods(&setup.Mods, rules.ExtraMods)
	carried := []string{}
	if rules.Bare {
		setup.Beast = nil
	} else {
		for _, id := range team {
			d := s.disciple(id)
			dmgBonus, hpBonus := companionBonus(d.Realm)
			setup.Mods.Damage += dmgBonus
			setup.Mods.Vigor += hpBonus
		}
		if beast := h.battleBeast(); beast != nil {
			battle.Beast = h.BeastOut
			addMods(&setup.Mods, BeastMods(beast.Kind, beast.Power))
		}
		slots := dungeon.PotionSlotsWith(h.Worn)
		for _, potion := range dungeon.Potions() {
			for h.Potions[potion] > 0 && len(carried) < slots {
				carried = append(carried, potion)
				switch potion {
				case dungeon.PotionHeal:
					setup.Mods.Vigor += 20
				case dungeon.PotionFire, dungeon.PotionStrength:
					setup.Mods.Damage += 10
				case dungeon.PotionIron:
					setup.Mods.Ward++
				case dungeon.PotionWeakness:
					setup.Scale.Dmg = max(1, setup.Scale.Dmg*90/100)
				case dungeon.PotionSwift:
					setup.Mods.Speed += 8
					setup.Mods.Dodge += 5
				case dungeon.PotionEnergy:
					setup.Mods.Regen += 25
				}
				h.Potions[potion]--
			}
			if h.Potions[potion] == 0 {
				delete(h.Potions, potion)
			}
		}
	}
	clampMods(&setup.Mods)
	if _, err := doufa.New(uint32(seed), setup); err != nil {
		return err
	}
	h.spendBuffs()
	battle.Fight = &Duel{Kind: kind, Id: battle.Node, Seed: uint32(seed), Setup: setup, Issued: now}
	battle.Token = common.GetUUID()
	battle.Carried, battle.Team = carried, slices.Clone(team)
	h.Battle = battle
	return nil
}

// injureTeam 让随行的弟子受伤(输了或退走)。已经离开宗门的弟子不管。
func (h *Hero) injureTeam(s *Sect, now int64) []Ev {
	// 先结清受伤之前的自然修为与授业，避免新的伤势追溯覆盖此前的健康时段。
	evs := s.Tick(now)
	for _, id := range h.Battle.Team {
		if d := s.disciple(id); d != nil {
			d.Injured = max(d.Injured, now+companionInjury)
			evs = append(evs, Ev{K: "injured", Who: &d.Name, N: companionInjury / 3600})
		}
	}
	return evs
}

// alchemyLevel 是主角炼丹符能用的丹房等级：宗门丹房与洞府丹室取高的，散修靠洞府丹室也能炼。
func (h *Hero) alchemyLevel(s *Sect) int {
	return max(s.Buildings[BuildingAlchemy], h.Cave[RoomFurnace])
}

// craft 在丹房给主角炼丹符(等级见 alchemyLevel)，花库房的资源；每种丹符最多存 MaxPotionStack 份。
func (h *Hero) craft(s *Sect, potion string, count int) ([]Ev, error) {
	index := slices.IndexFunc(PotionRecipes, func(r PotionRecipe) bool { return r.Potion == potion })
	if index < 0 || count < 1 || count > MaxPotionStack {
		return nil, ErrAction
	}
	recipe := PotionRecipes[index]
	if h.alchemyLevel(s) < recipe.Alchemy || h.Potions[potion]+count > MaxPotionStack {
		return nil, ErrUnavailable
	}
	cost := recipe.Cost.scale(float64(count))
	if err := s.pay(cost); err != nil {
		return nil, err
	}
	h.Potions[potion] += count
	return append(spentEvs(cost), Ev{K: "hero_potion", S: potion, N: count}), nil
}

// takeQi 服一颗宗门的聚气丹(pill 为空或 qi)或培元丹：马上得到几个小时闭关的修为，要等丹力化开才能服下一颗。
func (h *Hero) takeQi(s *Sect, pill string, now int64) ([]Ev, error) {
	if pill == "" {
		pill = PillQi
	}
	if pill != PillQi && pill != PillPeiyuan {
		return nil, ErrAction
	}
	if h.Bottleneck() || h.QiReady > now {
		return nil, ErrUnavailable
	}
	if s.Pills[pill] < 1 {
		return nil, ErrCost
	}
	s.Pills[pill]--
	h.QiReady = now + qiPillCooldown
	gain := h.CultivateRate(s) * float64(QiPillHours(pill))
	evs := []Ev{{K: "pill", S: pill, N: -1}, {K: "hero_exp", N: int(math.Round(gain))}}
	return append(evs, h.addExp(gain)...), nil
}

// endBattle 结束这一场。斗法丹符已在开局生效；旧卡牌战斗只由迁移流程退还未使用的丹符。
func (h *Hero) endBattle() { h.Battle = nil }

// FinishHeroFight 结算服务端重放出来的一场历练斗法；浏览器不能通过 HeroApply 自报胜负。
func (sv *Save) FinishHeroFight(f *doufa.Fight, now int64) ([]Ev, error) {
	h, s := sv.Hero, sv.Sect
	if h == nil || s == nil || h.Battle == nil || h.Battle.Fight == nil || f == nil || !f.Over {
		return nil, ErrUnavailable
	}
	battle := h.Battle
	// 先确认唯一的战斗目标，避免无效战斗结束或领取共用奖励。
	targets := boolInt(battle.Node != "") + boolInt(battle.Step != 0) +
		boolInt(battle.Trial != 0) + boolInt(battle.TowerFloor != 0)
	if now < battle.Fight.Issued || targets != 1 || battle.Step < 0 || battle.Step > MaxSteps || battle.Trial < 0 || battle.Trial > WeeklyTrials {
		return nil, ErrBattleMoved
	}
	n := JourneyNodeOf(battle.Node)
	if battle.Node != "" && n == nil {
		return nil, ErrBattleMoved
	}
	if battle.Trial > 0 {
		w := h.Weekly
		if !w.pendingTrial(battle.Week, battle.Trial) || battle.Fight.Kind != w.Trials[battle.Trial-1].Kind {
			return nil, ErrBattleMoved
		}
	}
	var tower *TowerFloor
	if battle.TowerFloor != 0 {
		// 跨周仍按开战时保留的塔档结算。
		if battle.TowerFloor < 1 || h.Tower == nil || battle.Week == "" || battle.Week != h.Tower.Week {
			return nil, ErrBattleMoved
		}
		tower = h.Tower.nextFloor()
		if tower == nil || battle.TowerFloor != tower.Floor || battle.Fight.Kind != tower.Kind {
			return nil, ErrBattleMoved
		}
	}
	if !f.Won {
		lostN := battle.Step
		if battle.TowerFloor > 0 {
			lostN = battle.TowerFloor
		}
		evs := append([]Ev{{K: "hero_lost", S: battle.Node, N: lostN}}, h.injureTeam(s, now)...)
		h.endBattle()
		h.Stats.Losses++
		return append(evs, h.reviewDefeat(s, battle, f, now)...), nil
	}
	h.endBattle()
	h.Stats.Wins++
	s.Progress(TaskJourney, 1)
	h.AddRoadPoints(roadMonthFor(h, s, now), RoadPtsBattle)
	var evs []Ev
	var exp int
	if battle.Step > 0 {
		st := StepOf(battle.Step)
		evs, exp = h.clearStep(s, st), st.Exp
		evs = append(evs, h.rewardBeast(battle.Beast, st.Kind, Chapters-1)...)
		evs = append(evs, h.RollGearDrop(s, h.Realm, st.Kind)...)
	} else if battle.Trial > 0 {
		var kind string
		var chapter int
		evs, kind, chapter = h.clearTrial(s, battle)
		evs = append(evs, h.rewardBeast(battle.Beast, kind, chapter)...)
		evs = append(evs, h.RollGearDrop(s, chapter, kind)...)
	} else if tower != nil {
		evs, exp = h.clearTowerFloor(s, tower), tower.Exp
		evs = append(evs, h.rewardBeast(battle.Beast, tower.Kind, MaxRealm)...)
	} else {
		firstClear := h.cleared(n.Id) == 0
		evs, exp = h.clear(s, n, now), n.Exp
		evs = append(evs, h.rewardBeast(battle.Beast, n.Kind, n.Chapter)...)
		if n.Id == StarEmperorID {
			if firstClear {
				h.Essence += StarEmperorFirstEssence
				evs = append(evs, Ev{K: "hero_essence", N: StarEmperorFirstEssence})
				evs = append(evs, h.RollGuaranteedGearDrop(s, n.Chapter, StarEmperorFirstMinQuality)...)
			} else {
				evs = append(evs, h.RollGearDrop(s, n.Chapter, n.Kind)...)
			}
		} else if n.Kind == NodeElite || n.Kind == NodeBoss {
			evs = append(evs, h.RollGearDrop(s, n.Chapter, n.Kind)...)
		}
	}
	for _, id := range battle.Team {
		if d := s.disciple(id); d != nil {
			evs = append(evs, s.addExp(d, float64(exp)/2)...)
		}
	}
	h.advanceSpark(now)
	return evs, nil
}

// HeroView 是主角在页面上的样子。Open 是现在能去的节点；Ready 是采集节点下一次能去的时间。
type HeroView struct {
	Spark           *SparkView          `json:"spark,omitempty"`
	TreasureShop    *TreasureShopView   `json:"treasure_shop,omitempty"`
	CurioBox        *CurioBoxView       `json:"curio_box,omitempty"`
	Tribulation     TribulationView     `json:"tribulation"`
	TribulationPrep TribulationPrepView `json:"tribulation_prep"`
	// Identity 是身份：master 掌门、disciple 宗门弟子、loose 散修；Path 是宗门身份的细节。
	Identity     string              `json:"identity"`
	Path         *Path               `json:"path,omitempty"`
	Class        string              `json:"class"`
	Realm        int                 `json:"realm"`
	Layer        int                 `json:"layer"`
	Exp          float64             `json:"exp"`
	Need         float64             `json:"need"`
	Rate         float64             `json:"rate"`
	Travel       *TravelProgress     `json:"travel,omitempty"`
	Meditation   *MeditationProgress `json:"meditation,omitempty"`
	Bottleneck   bool                `json:"bottleneck"`
	BreakKey     string              `json:"break_key"`
	BreakKeyNode string              `json:"break_key_node,omitempty"`
	BreakChance  [2]int              `json:"break_chance"`
	MaxHP        int                 `json:"max_hp"`
	// FightMaxHP 与 FightMods 是实际斗法的基础属性，包含修行与丹药药力；未计本场丹符、随行和灵兽。
	FightMaxHP  int                    `json:"fight_max_hp"`
	FightMods   doufa.Mods             `json:"fight_mods"`
	Strength    int                    `json:"strength"`
	RelicSlots  int                    `json:"relic_slots"`
	PotionSlots int                    `json:"potion_slots"`
	Cards       []dungeon.CardView     `json:"cards"`
	Deck        []int                  `json:"deck"`
	Presets     []*DeckPreset          `json:"presets"`
	Relics      []string               `json:"relics"`
	Worn        []string               `json:"worn"`
	Potions     map[string]int         `json:"potions"`
	Keys        map[string]int         `json:"keys"`
	Nodes       map[string]*NodeRecord `json:"nodes"`
	Open        []string               `json:"open"`
	Ready       map[string]int64       `json:"ready"`
	RepeatsLeft int                    `json:"repeats_left"`
	// SalvageLeft 是今天还能拆解几张功法，Salvage 是收藏里每张功法拆解得的灵石(与 Cards 同下标)。
	SalvageLeft int       `json:"salvage_left"`
	Salvage     []int     `json:"salvage"`
	Stats       HeroStats `json:"stats"`
	// StepsOpen 表示问心阶已经开放，Steps 是登到了第几级。
	StepsOpen bool            `json:"steps_open"`
	Steps     int             `json:"steps"`
	Battle    *HeroBattleView `json:"battle,omitempty"`
	Now       int64           `json:"now"`
	QiReady   int64           `json:"qi_ready"`
	// Alchemy 是宗门丹房的等级，决定能炼哪些丹符。
	Alchemy int `json:"alchemy"`
	// Companions 是宗门里的弟子，Ready 表示现在能随行(在宗门里、没受伤)。
	Companions     []CompanionView     `json:"companions"`
	HeartLamp      *HeartLampMarks     `json:"heart_lamp,omitempty"`
	HeartMirror    *HeartMirrorView    `json:"heart_mirror,omitempty"`
	ArrayTuning    *ArrayTuningView    `json:"array_tuning,omitempty"`
	LeylineGather  *LeylineGatherView  `json:"leyline_gather,omitempty"`
	SpiritTree     SpiritTreeView      `json:"spirit_tree"`
	SpiritTreeDew  SpiritTreeDewView   `json:"spirit_tree_dew"`
	Gazette        GazetteView         `json:"gazette"`
	BeastFormation *BeastFormationView `json:"beast_formation,omitempty"`
	ForgeTemper    *ForgeTemperView    `json:"forge_temper,omitempty"`
	RelicDig       *RelicDigView       `json:"relic_dig,omitempty"`
	RealmCompass   *RealmCompassView   `json:"realm_compass,omitempty"`
	SteleCipher    *SteleCipherView    `json:"stele_cipher,omitempty"`
	BeastHunt      *BeastHuntView      `json:"beast_hunt,omitempty"`
	FortuneTree    *FortuneTreeView    `json:"fortune_tree,omitempty"`
	Incense        *CaveIncenseView    `json:"incense,omitempty"`
	// 观星台仅由带登录用户身份的视图填入公开线索。
	StarObservatory *StarObservatoryView `json:"star_observatory,omitempty"`
	PillRefine      *PillRefineView      `json:"pill_refine,omitempty"`
	// Cave 是洞府每间屋子的等级，RoomCap 是现在的境界能建到几级，Basin 是灵脉聚宝盆当前凝聚状态，
	// CaveTheme / CaveThemes / CaveSanctum 是仙府洞天主题与灵韵加成视图。
	Cave        map[string]int `json:"cave"`
	RoomCap     int            `json:"room_cap"`
	Basin       *BasinView     `json:"basin,omitempty"`
	CaveTheme   string         `json:"cave_theme"`
	CaveThemes  []string       `json:"cave_themes"`
	CaveSanctum CaveThemeView  `json:"cave_sanctum"`
	// Block 是开战时的护体；Refine、Bless 是法宝的祭炼等级与祝福，RefineBonus 是戴着的法宝祭炼给的加成。
	Block        int              `json:"block"`
	Refine       map[string]int   `json:"refine"`
	Bless        map[string]int   `json:"bless"`
	RefineBonus  RefineBonus      `json:"refine_bonus"`
	RelicBonuses []RelicBonusView `json:"relic_bonuses"`
	// 新炉的品质基准，尚未计入所选火候、丹方熟练度与调火。
	FurnaceBaseScore int `json:"furnace_base_score"`
	// AlchemyBonuses 是丹方图录使用的实时派生快照，不写入存档。
	AlchemyBonuses AlchemyBonusesView `json:"alchemy_bonuses"`
	// 丹室：正在炼的几炉(Score 是不含随机数的品质分)、丹炉数、炼好的丹、身上的药力、熟练、淬体与九转金丹。
	Furnaces     []BrewView        `json:"furnaces"`
	FurnaceSlots int               `json:"furnace_slots"`
	Elixirs      map[string][3]int `json:"elixirs"`
	Buffs        map[string]*Buff  `json:"buffs"`
	Mastery      map[string]int    `json:"mastery"`
	Tempered     int               `json:"tempered"`
	TemperCap    int               `json:"temper_cap"`
	Golden       int               `json:"golden"`
	// 兽苑：灵兽、出战的那只、下一次能引兽的时间、能养几只与万灵图鉴羁绊。
	Beasts           []BeastView           `json:"beasts"`
	BeastOut         int                   `json:"beast_out"`
	BeastMods        *doufa.Mods           `json:"beast_mods,omitempty"`
	BeastResonance   bool                  `json:"beast_resonance"`
	BeastDex         map[string]int        `json:"beast_dex"`
	BeastBonds       BeastBondsView        `json:"beast_bonds"`
	BeastLureMarks   *BeastLureMarks       `json:"beast_lure_marks,omitempty"`
	BeastCare        BeastCareView         `json:"beast_care"`
	BeastPatrols     []BeastPatrolView     `json:"beast_patrols"`
	BeastPatrolRules []BeastPatrolSiteRule `json:"beast_patrol_rules"`
	LureReady        int64                 `json:"lure_ready"`
	BeastSlots       int                   `json:"beast_slots"`
	// Weekly 是这一周的周天试炼，还没开放时为空。
	Weekly *WeeklyView `json:"weekly,omitempty"`
	// Tower 是星渊无尽塔的本周进度、历史纪录与下一层预览。
	Tower *StarTowerView `json:"tower,omitempty"`
	// Sheet 是生命、开战力量与护体、闭关速度的来源。
	Sheet StatSheet `json:"sheet"`
	// 今日锻造实际消耗与各灵药对应的最终品质概率，空键表示不放灵药。
	ForgeCost Cost                           `json:"forge_cost"`
	ForgeOdds map[string][EquipQualities]int `json:"forge_odds"`
	ForgePity ForgePityView                  `json:"forge_pity"`
	// 本命法器行囊、四槽位穿戴、器魂、灵宝蜕仙次数、主激活五行套装、汇总加成与 3 套流派配装方案。
	GearBag          []GearView     `json:"gear_bag"`
	Equip            map[string]int `json:"equip"`
	Essence          int            `json:"essence"`
	AscendedGears    int            `json:"ascended_gears,omitempty"`
	ActiveSetElement int            `json:"active_set_element"`
	EquipSummary     EquipSummary   `json:"equip_summary"`
	GearRating       GearRating     `json:"gear_rating"`
	AffixCodex       AffixCodexView `json:"affix_codex"`
	CodexHub         CodexHubView   `json:"codex_hub"`
	Transmog         TransmogView   `json:"transmog"`
	BuildPresets     []*BuildPreset `json:"build_presets"`
	// 已解锁的斗法法宝、法术与当前出战配置。
	Arms ArmsView `json:"arms"`
	// 仙途图鉴、成就碑与当前佩戴称号。
	Achieves  *AchieveOverview `json:"achieves,omitempty"`
	DaoTitles DaoTitles        `json:"dao_titles"`
	Title     string           `json:"title,omitempty"`
	// 奇经八脉各脉等级与汇总加成。
	Meridians         map[string]int    `json:"meridians"`
	MeridianSummary   MeridianSummary   `json:"meridian_summary"`
	MeridianResonance MeridianResonance `json:"meridian_resonance"`
	// 今日天地灵潮、山河奇遇与签文。
	Tide        *TideView        `json:"tide,omitempty"`
	Divination  *DivinationView  `json:"divination,omitempty"`
	DuelInsight *DuelInsightView `json:"duel_insight,omitempty"`
	SparBounty  *SparBountyView  `json:"spar_bounty,omitempty"`
	// 剑心试炼首通与结业礼。
	MasteryTrials MasteryTrialsView `json:"mastery_trials"`
	// 仙途日课活跃度与当日礼盒。
	ActivityChests ActivityChestsView `json:"activity_chests"`
	// 问道路引 10 档免费月度通行证视图。
	Road *DaoRoadView `json:"road,omitempty"`
}

// AlchemyBonusSourceView 是炼丹品质或双倍出丹的一个实时来源。
// Current/Next 都是展示用派生值，Next 为当前来源能取得的下一档提升，无法再提升时为 0。
type AlchemyBonusSourceView struct {
	Key     string `json:"key"`
	Kind    string `json:"kind"`
	Current int    `json:"current"`
	Next    int    `json:"next,omitempty"`
}

// AlchemyBonusesView 汇总洞府丹方图录所需的当前炼丹加成。
// 该结构只存在于 HeroView，SaveSchema 不包含任何对应字段。
type AlchemyBonusesView struct {
	QualityScore int                      `json:"quality_score"`
	DoublePct    int                      `json:"double_pct"`
	Sources      []AlchemyBonusSourceView `json:"sources"`
}

// BeastView 是一只灵兽：Power 是出手的力道，Cap 是现在的等级上限，FedToday、PlayedToday 是今天喂了几次、嬉戏过没有，
// Resonance 与 SkillCD 是战场主动技的五行共鸣状态与冷却帧数(60 帧 = 1 秒)。
type BeastView struct {
	Beast
	Power          int        `json:"power"`
	Cap            int        `json:"cap"`
	FedToday       int        `json:"fed_today"`
	PlayedToday    bool       `json:"played_today"`
	Mods           doufa.Mods `json:"mods"`
	Element        int        `json:"element"`
	Resonance      bool       `json:"resonance"`
	SkillCD        int        `json:"skill_cd"`
	PatrolBonusPct int        `json:"patrol_bonus_pct"`

	Awaken         int              `json:"awaken"` // 视图显式返回未觉醒的 0，存档可省略。
	MaxAwaken      int              `json:"max_awaken"`
	NextAwakenCost *BeastAwakenCost `json:"next_awaken_cost"`
}

// BrewView 的 Score 是此刻收取的品质分，含开炉时的阵法、典籍和当前灵潮，不含出炉随机数。
type BrewView struct {
	Brew
	StokeFrom int64 `json:"stoke_from"`
	StokeTo   int64 `json:"stoke_to"`
	Score     int   `json:"score"`
}

// alchemyBonusesView 只拆解新炉基准与宗门丹房的双倍几率，不包含具体丹方的火候、调火和熟练。
func (h *Hero) alchemyBonusesView(s *Sect, q elixirQuality) AlchemyBonusesView {
	a := s.alchemyModifiers()
	v := AlchemyBonusesView{
		QualityScore: q.baseScore(a.newBrew()),
		DoublePct:    a.doublePct(),
		Sources:      make([]AlchemyBonusSourceView, 0, 11),
	}
	add := func(key, kind string, current, next int) {
		if current != 0 || next != 0 {
			v.Sources = append(v.Sources, AlchemyBonusSourceView{Key: key, Kind: kind, Current: current, Next: next})
		}
	}
	add("furnace", "quality", q.furnace, boolInt(h.Cave[RoomFurnace] < RoomCap(h.Realm))*furnaceScore)
	add("path", "quality", q.path, 0)
	add("officer", "quality", q.officer, 0)
	add("chronicle", "quality", q.chronicle, 0)
	add("tide", "quality", q.tide, 0)
	add("divination", "quality", q.divination, 0)

	arrayNext := GrandArrayBonuses{}
	if a.array.AlchemyScore > 0 && s.GrandArrayLevel() < GrandArrayMaxLevel && s.Buildings[BuildingHall] >= GrandArrayMinHall {
		arrayNext = grandArrayBonusesFor(1, GrandArrayFire)
	}
	manualNext := ManualBonuses{}
	if a.manual.AlchemyScore > 0 && a.manual.AlchemyScore < manualAlchemyQualityPer*MaxManualLevel {
		manualNext = manualBonusesFor(ManualSchoolAlchemy, 1)
	}
	buildingCap := min(MaxBuildingLevel, s.Buildings[BuildingHall])
	add("array", "quality", a.array.AlchemyScore, arrayNext.AlchemyScore)
	add("manual", "quality", a.manual.AlchemyScore, manualNext.AlchemyScore)
	add("building", "double", a.buildingDouble, boolInt(s.Buildings[BuildingAlchemy] < buildingCap)*alchemyDouble)
	add("array", "double", a.array.DoublePillPct, arrayNext.DoublePillPct)
	add("manual", "double", a.manual.DoublePillPct, manualNext.DoublePillPct)
	return v
}

// CompanionView 是一名可以随行的弟子。
type CompanionView struct {
	Id           int    `json:"id"`
	Name         [3]int `json:"name"`
	Element      int    `json:"element"`
	Realm        int    `json:"realm"`
	Layer        int    `json:"layer"`
	DamagePct    int    `json:"damage_pct"`
	HP           int    `json:"hp"`
	Ready        bool   `json:"ready"`
	Outpost      int    `json:"outpost,omitempty"`
	OutpostToken string `json:"outpost_token,omitempty"`
}

// HeroBattleView 是正在打的一场仗。
type HeroBattleView struct {
	Token      string   `json:"token"`
	Node       string   `json:"node"`
	Step       int      `json:"step,omitempty"`
	Trial      int      `json:"trial,omitempty"`
	TowerFloor int      `json:"tower_floor,omitempty"`
	Week       string   `json:"week,omitempty"`
	Team       []int    `json:"team"`
	Beast      int      `json:"beast,omitempty"`
	Issued     int64    `json:"issued"`
	Carried    []string `json:"carried"`
}

// BattleView 只返回活动状态，完整视图和世界页摘要都不下发战斗种子与开局。
func (h *Hero) BattleView() *HeroBattleView {
	b := h.Battle
	if b == nil {
		return nil
	}
	view := &HeroBattleView{Node: b.Node, Step: b.Step, Trial: b.Trial,
		TowerFloor: b.TowerFloor, Week: b.Week,
		Token: b.Token, Team: b.Team, Beast: b.Beast, Carried: b.Carried}
	if b.Fight != nil {
		view.Issued = b.Fight.Issued
	}
	return view
}

// View 返回主角在 now 时刻的样子，s 是宗门(闭关速度看聚灵阵)。
func (h *Hero) View(s *Sect, now int64, day string) HeroView {
	presets := h.Presets
	if presets == nil {
		presets = []*DeckPreset{}
	}
	buildPresets := h.BuildPresets
	if buildPresets == nil {
		buildPresets = []*BuildPreset{}
	}
	stats := h.stats()
	gearViews := make([]GearView, 0, len(h.GearBag))
	for _, g := range h.GearBag {
		if g != nil {
			gearViews = append(gearViews, g.View())
		}
	}
	codex := h.AffixCodexView()
	sanctum := h.CaveThemeView()
	titles := h.DaoTitleViews(s)
	v := HeroView{Identity: heroIdentity(h, s), Path: h.Path,
		Class: h.Class, Realm: h.Realm, Layer: h.Layer, Exp: h.Exp, Need: ExpNeed(h.Realm, h.Layer), Rate: h.IdleRateAt(s, day),
		Bottleneck: h.Bottleneck(), BreakChance: [2]int{h.BreakChance(false), h.BreakChance(true)},
		MaxHP: stats.maxHP, Strength: stats.strength, RelicSlots: h.RelicSlots(), PotionSlots: dungeon.PotionSlotsWith(h.Worn),
		Cards: dungeon.DeckViews(h.Cards), Deck: h.Deck, Presets: presets, Relics: h.Relics, Worn: h.Worn, Potions: h.Potions,
		Keys:  h.Keys,
		Nodes: h.Nodes, Open: make([]string, 0, min(len(h.Nodes)+1, len(JourneyNodes))), Ready: map[string]int64{}, Stats: h.Stats, Now: now,
		RepeatsLeft: DailyRepeatRewards, QiReady: h.QiReady, Companions: make([]CompanionView, 0, len(s.Disciples)),
		Alchemy: h.alchemyLevel(s), StepsOpen: h.StepsOpen(), Steps: h.Steps,
		SpiritTree:    h.SpiritTreeView(now, day),
		SpiritTreeDew: h.SpiritTreeDewView(now),
		Gazette:       h.GazetteView(s, now),
		BeastHunt:     h.BeastHuntView(now),
		FortuneTree:   h.FortuneTreeView(now),
		Incense:       h.CaveIncenseView(s, now),
		Spark:         h.sparkView(now, day),
		TreasureShop:  h.treasureShopView(s, day),
		CurioBox:      h.CurioBoxView(now),
		Cave:          h.Cave, RoomCap: RoomCap(h.Realm), Basin: h.basinView(now, s.Res),
		CaveTheme: sanctum.Active, CaveThemes: sanctum.Unlocked, CaveSanctum: sanctum,
		Block: stats.block, Refine: h.Refine, Bless: h.Bless,
		RefineBonus: stats.refine, RelicBonuses: h.relicBonuses(), Beasts: make([]BeastView, 0, len(h.Beasts)), BeastOut: h.BeastOut,
		BeastDex: stats.dex, BeastBonds: stats.bonds, BeastCare: h.BeastCareView(now),
		BeastPatrols: h.BeastPatrolViews(now), BeastPatrolRules: BeastPatrolRulesOf(), LureReady: h.LureReady,
		BeastSlots: BeastSlots(h.Cave[RoomDen]), Furnaces: make([]BrewView, 0, len(h.Furnaces)), FurnaceSlots: FurnaceSlots(h.Cave[RoomFurnace]),
		Elixirs: h.Elixirs, Buffs: h.Buffs, Mastery: h.Mastery, Tempered: h.Tempered, TemperCap: TemperCap(h.Realm),
		Golden: h.Golden, Sheet: h.sheet(s, &stats),
		ForgeCost: ForgeGearCostAt(h.Realm, day), ForgeOdds: make(map[string][EquipQualities]int, len(equipCatalysts)),
		ForgePity: h.forgePityView(s, now),
		GearBag:   gearViews, Equip: h.Equipped, Essence: h.Essence, AscendedGears: h.AscendedGears, ActiveSetElement: stats.equip.ActiveElement, EquipSummary: stats.equip, GearRating: h.GearRatingView(),
		AffixCodex: codex, CodexHub: h.CodexHubView(s, now), Transmog: h.transmogView(codex),
		BuildPresets:      buildPresets,
		Arms:              h.ArmsView(),
		DaoTitles:         titles,
		Title:             titles.displayed(h.Title),
		Meridians:         stats.meridian.Levels,
		MeridianSummary:   stats.meridian,
		MeridianResonance: stats.meridianResonance,
		Tribulation:       h.tribulationView(),
		Tide:              h.TideView(day),
		Divination:        h.DivinationView(s, day),
		MasteryTrials:     h.masteryTrialsView(),
		ActivityChests:    h.activityChestsView(s, day),
		Road:              h.RoadView(RoadMonth(day)),
	}
	if h.Travel != nil {
		v.Travel, v.Rate = h.travelProgress(s.Res, now), 0
	}
	v.Meditation = h.meditationProgress(s, day)
	base := h.journeySetup(NodeCombat, []string{"slime"}, 100, 100, 0, &stats)
	if base.Valid() {
		v.FightMaxHP, v.FightMods = base.PlayerMaxHP(), base.Mods
	}
	v.TribulationPrep = v.tribulationPrepView(s)
	for _, b := range h.Beasts {
		res := b.resonates(stats.elements)
		power := b.Power()
		v.Beasts = append(v.Beasts, BeastView{Beast: *b, Power: power, Cap: b.LevelCap(h.Cave[RoomDen]),
			Awaken: b.Awaken, MaxAwaken: MaxBeastAwaken, NextAwakenCost: b.nextAwakenCost(),
			FedToday: b.Fed * boolInt(b.FedDay == day), PlayedToday: b.Played == day, Mods: BeastMods(b.Kind, min(power, dungeon.BattleMaxBeastPower)),
			Element: BeastElement(b.Kind), Resonance: res, SkillCD: BeastSkillCooldownTicks(b.Stage, res), PatrolBonusPct: BeastPatrolBonusPct(b)})
	}
	if beast := h.battleBeast(); beast != nil {
		m := BeastMods(beast.Kind, beast.Power)
		v.BeastMods = &m
		if base.Beast != nil {
			v.BeastResonance = base.Beast.Resonance
		}
	}
	for _, cat := range equipCatalysts {
		v.ForgeOdds[cat.Key] = h.forgeOdds(cat.Key)
	}
	// 新炉按当前阵法与秘卷预览，已开炉沿用各自的快照。
	quality := h.elixirQualityAt(s, now, day)
	v.AlchemyBonuses = h.alchemyBonusesView(s, quality)
	v.FurnaceBaseScore = v.AlchemyBonuses.QualityScore
	for _, b := range h.Furnaces {
		from, to := b.StokeWindow()
		score := quality.baseScore(b) + h.recipeScore(b)
		v.Furnaces = append(v.Furnaces, BrewView{Brew: *b, StokeFrom: from, StokeTo: to, Score: score})
	}
	for _, d := range s.Disciples {
		dmgBonus, hpBonus := companionBonus(d.Realm)
		v.Companions = append(v.Companions, CompanionView{Id: d.Id, Name: d.Name, Element: d.Element, Realm: d.Realm,
			Layer: d.Layer, DamagePct: dmgBonus, HP: hpBonus, Ready: d.home(now), Outpost: d.Outpost, OutpostToken: d.OutpostToken})
	}
	if h.Realm < MaxRealm {
		v.BreakKey = BreakKeys[h.Realm]
		if v.BreakKey != "" && h.Keys[v.BreakKey] == 0 {
			for i := range JourneyNodes {
				if JourneyNodes[i].Key == v.BreakKey {
					v.BreakKeyNode = JourneyNodes[i].Id
					break
				}
			}
		}
	}
	v.SalvageLeft = SalvageDaily
	if h.Day == day {
		v.RepeatsLeft = max(DailyRepeatRewards-h.DayRepeats, 0)
		v.SalvageLeft = max(SalvageDaily-h.Salvaged, 0)
	}
	v.Salvage = make([]int, len(h.Cards))
	for i, c := range h.Cards {
		v.Salvage[i] = SalvageYield(c)
	}
	for i := range JourneyNodes {
		n := &JourneyNodes[i]
		if !h.Unlocked(n) || (n.Kind == NodeStory && h.cleared(n.Id) > 0) {
			continue
		}
		v.Open = append(v.Open, n.Id)
		if ready := h.GatherReady(n, now); ready > 0 {
			v.Ready[n.Id] = ready
		}
	}
	v.Battle = h.BattleView()
	week, index := WeekOf(day)
	if w := h.weeklyFor(week, index); w != nil {
		v.Weekly = &WeeklyView{Weekly: w}
		if w.Week == week {
			v.Weekly.Ends = WeekEnd(day)
		}
	}
	if tv := h.TowerView(week); tv != nil {
		if tv.Unlocked && tv.Week == week {
			tv.Ends = WeekEnd(day)
		}
		if tv.CanJump && s != nil {
			tv.JumpStone = stockGain(s.Res.Stone, tv.JumpStone)
		}
		if s != nil {
			for i := range tv.Milestones {
				tv.Milestones[i].capReward(h, s)
			}
		}
		v.Tower = tv
	}
	return v
}

// heroIdentity 是主角在储物处(或宗门) s 之下的身份，与 Save.Identity 一样。
func heroIdentity(h *Hero, s *Sect) string {
	switch {
	case s.IsFounded():
		return "master"
	case h.Path != nil && h.Path.Sect != "":
		return "disciple"
	}
	return "loose"
}
