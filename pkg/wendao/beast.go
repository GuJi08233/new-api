package wendao

import (
	"fmt"
	"math"
	"slices"
	"strings"
	"unicode/utf8"

	"github.com/QuantumNous/new-api/pkg/doufa"
	"github.com/QuantumNous/new-api/pkg/dungeon"
)

// 灵兽：养在洞府兽苑里的灵兽，可以带一只跟主角出战。
//   - 引兽：兽苑开辟以后每 LureCooldown 秒能引一次，付饵料引来一颗灵兽蛋，BeastHatch 秒后孵出来。饵料越好，资质越高，
//     也越容易引来九尾灵狐。
//   - 养成：喂灵草或丹药涨经验，每天喂 BeastFeeds 次；每天能嬉戏一次涨亲密。等级到 10、20 级要进化才能再往上，
//     等级还不能超过兽苑等级的三倍。
//   - 出战：历练(含问心阶)里每个回合结束时灵兽自己出手一次(dungeon.BattleBeast)，力道看种类、等级、资质、进化与亲密。
//     打赢了灵兽也得经验与亲密。灵兽带不进九幽秘境，不发游戏币。

const (
	RoomDen = "den" // 兽苑：洞府里养灵兽的地方

	// LureCooldown 是两次引兽之间要等多久，BeastHatch 是灵兽蛋孵化要多久。
	LureCooldown = 8 * 60 * 60
	BeastHatch   = 4 * 60 * 60
	// BeastFeeds 是每只灵兽每天能喂几次；MaxBond 是亲密的上限，嬉戏一次 bondPlay、喂一次 bondFeed、打赢一场 bondBattle。
	BeastFeeds = 6
	MaxBond    = 100
	bondPlay   = 5
	bondFeed   = 1
	bondBattle = 2
	// MaxBeastLevel 是灵兽的最高等级，beastStageLevels 是每一阶的等级上限(到了要进化)；兽苑每级让等级上限多 denLevelCap。
	MaxBeastLevel = 30
	denLevelCap   = 3
	// MaxBeastName 是灵兽名字最多几个字。
	MaxBeastName = 8

	// 万灵图鉴羁绊标识：永久生效且彼此叠加，仅作用于历练斗法，绝不带入九幽秘境。
	BondElementTrio = "element_trio" // 五行聚灵：收录 ≥3 种五行灵兽
	BondElementFull = "element_full" // 五行圆满：收录全部 5 种五行灵兽
	BondFoxAura     = "fox_aura"     // 九尾灵韵：收录九尾灵狐
	BondSageChorus  = "sage_chorus"  // 圣兽齐鸣：≥2 种灵兽达到圣兽阶(图鉴值 >= 3)

	// 灵兽洗髓换命规则：资质上限为 5(天品)，每次消耗 1 颗洗髓丹与 40 器魂。
	MaxBeastAptitude   = 5
	BeastRefineEssence = 40
	BeastRefinePill    = PillMarrow
)

// 灵兽的种类，按五行，九尾灵狐稀有。
const (
	BeastTiger  = "baihu" // 白虎(金)：扑击一个敌人
	BeastDeer   = "lu"    // 青鹿(木)：给主角回复生命
	BeastTurtle = "gui"   // 玄龟(水)：给主角护体
	BeastBird   = "que"   // 赤雀(火)：给所有敌人真火
	BeastApe    = "yuan"  // 石猿(土)：重击一个敌人并让它虚弱
	BeastFox    = "hu"    // 九尾灵狐：幻火灼伤所有敌人
)

// BeastKinds 是全部灵兽，按页面上的顺序；前五种按五行(金木水火土)排，下标就是灵根。
var BeastKinds = []string{BeastTiger, BeastDeer, BeastTurtle, BeastBird, BeastApe, BeastFox}

// beastMoves 是每种灵兽在战斗里的招式。
var beastMoves = map[string]string{
	BeastTiger:  dungeon.BeastStrike,
	BeastDeer:   dungeon.BeastHeal,
	BeastTurtle: dungeon.BeastGuard,
	BeastBird:   dungeon.BeastBurn,
	BeastApe:    dungeon.BeastMaul,
	BeastFox:    dungeon.BeastSweep,
}

// beastStages 是每一阶的力道倍数：幼兽、成兽、圣兽。
var beastStages = [...]float64{1, 1.25, 1.6}

// beastStageLevels 是每一阶的等级上限。
var beastStageLevels = [...]int{10, 20, MaxBeastLevel}

// Evolution 是进化到下一阶要花的资源与灵药。
type Evolution struct {
	Cost  Cost   `json:"cost"`
	Rare  string `json:"rare"`
	RareN int    `json:"rare_n"`
}

// Evolutions[s] 是从第 s 阶进化到第 s+1 阶。
var Evolutions = []Evolution{
	{Cost: Cost{Stone: 2000, Herb: 1000}, Rare: RareFruit, RareN: 2},
	{Cost: Cost{Stone: 8000, Herb: 4000, Ore: 2000}, Rare: RareLotus, RareN: 1},
}

// BeastAwakenCost 是圣兽化形觉醒一重的消耗，不涉及游戏币。
type BeastAwakenCost struct {
	Stone   int    `json:"stone"`
	Essence int    `json:"essence"`
	Rare    string `json:"rare"`
	RareN   int    `json:"rare_n"`
}

// 按当前重数索引，消耗用于升至下一重，力道加成是当前重数的总加成。
var beastAwakenCosts = [...]BeastAwakenCost{
	{Stone: 1200, Essence: 80, Rare: RareFruit, RareN: 1},
	{Stone: 2400, Essence: 160, Rare: RareLingzhi, RareN: 1},
	{Stone: 4500, Essence: 280, Rare: RareLotus, RareN: 2},
}

const MaxBeastAwaken = len(beastAwakenCosts)

var beastAwakenPowerPct = [MaxBeastAwaken + 1]int{0, 12, 25, 40}

// Bait 是一种引兽的饵料：花多少、要不要一份灵药，引来九尾灵狐的几率(%)与资质(1-5)的权重。
type Bait struct {
	Key      string `json:"key"`
	Cost     Cost   `json:"cost"`
	Rare     string `json:"rare,omitempty"`
	FoxPct   int    `json:"fox_pct"`
	Aptitude []int  `json:"aptitude"`
}

// Baits 是全部饵料，按页面上的顺序。
var Baits = []Bait{
	{Key: "plain", Cost: Cost{Stone: 300, Herb: 200}, Aptitude: []int{30, 35, 22, 10, 3}},
	{Key: "fruit", Cost: Cost{Stone: 300, Herb: 200}, Rare: RareFruit, FoxPct: 5, Aptitude: []int{10, 30, 35, 20, 5}},
	{Key: "lotus", Cost: Cost{Stone: 300, Herb: 200}, Rare: RareLotus, FoxPct: 25, Aptitude: []int{0, 10, 40, 35, 15}},
}

// Feed 是一种喂养：花什么、得几点经验。Pill 不为空时喂的是宗门的丹药。
type Feed struct {
	Key  string `json:"key"`
	Cost Cost   `json:"cost"`
	Pill string `json:"pill,omitempty"`
	Exp  int    `json:"exp"`
}

// Feeds 是全部喂养方式。
var Feeds = []Feed{
	{Key: "herb", Cost: Cost{Herb: 100}, Exp: 60},
	{Key: PillQi, Pill: PillQi, Exp: 400},
	{Key: PillPeiyuan, Pill: PillPeiyuan, Exp: 700},
}

// beastBattleExp 是打赢一场灵兽得的经验，按战斗种类，每往后一章多一半。
var beastBattleExp = map[string]int{NodeCombat: 30, NodeElite: 60, NodeBoss: 120}

// Beast 是一只灵兽。Hatch 不为 0 时还是一颗蛋，到时间孵化。FedDay、Fed 记今天喂了几次，Played 是今天嬉戏过的日期。
type Beast struct {
	Id       int     `json:"id"`
	Kind     string  `json:"kind"`
	Name     string  `json:"name,omitempty"`
	Aptitude int     `json:"aptitude"`
	Level    int     `json:"level"`
	Exp      float64 `json:"exp"`
	Stage    int     `json:"stage"`
	Awaken   int     `json:"awaken,omitempty"`
	Bond     int     `json:"bond"`
	Hatch    int64   `json:"hatch,omitempty"`
	FedDay   string  `json:"fed_day,omitempty"`
	Fed      int     `json:"fed,omitempty"`
	Played   string  `json:"played,omitempty"`
}

// validateBeasts 在回填图鉴前校验整份灵兽列表，避免把损坏的阶位记成永久进度。
func (h *Hero) validateBeasts() error {
	if h.BestBeastAwaken < 0 || h.BestBeastAwaken > MaxBeastAwaken {
		return fmt.Errorf("hero: invalid best_beast_awaken %d", h.BestBeastAwaken)
	}
	seen := make(map[int]bool, len(h.Beasts))
	for i, b := range h.Beasts {
		if b == nil {
			return fmt.Errorf("hero: beasts[%d] is null", i)
		}
		if b.Id <= 0 {
			return fmt.Errorf("hero: invalid beasts[%d].id %d", i, b.Id)
		}
		if seen[b.Id] {
			return fmt.Errorf("hero: duplicate beasts[%d].id %d", i, b.Id)
		}
		seen[b.Id] = true
		if !slices.Contains(BeastKinds, b.Kind) {
			return fmt.Errorf("hero: unknown beasts[%d].kind %q", i, b.Kind)
		}
		if b.Stage < 0 || b.Stage >= len(beastStages) {
			return fmt.Errorf("hero: invalid beasts[%d].stage %d", i, b.Stage)
		}
		if b.Awaken < 0 || b.Awaken > MaxBeastAwaken || (b.Awaken > 0 && (b.Stage < 2 || b.Hatch != 0)) {
			return fmt.Errorf("hero: invalid beasts[%d].awaken %d", i, b.Awaken)
		}
		if b.Aptitude < 1 || b.Aptitude > MaxBeastAptitude {
			return fmt.Errorf("hero: invalid beasts[%d].aptitude %d", i, b.Aptitude)
		}
	}
	return h.validateBeastCare()
}

// BeastExpNeed 是灵兽从 level 级升到下一级要的经验。
func BeastExpNeed(level int) float64 {
	return math.Round(40 * float64(level) * (1 + float64(level)/10))
}

// BeastSlots 是兽苑某一级能养几只灵兽(蛋也占一个位置)：开辟就有一只，4 级、8 级各多一只。
func BeastSlots(den int) int {
	if den <= 0 || den > MaxRoomLevel {
		return 0
	}
	return 1 + den/4
}

// LevelCap 是这只灵兽现在最多升到几级：本阶的上限与兽苑等级的三倍取小的。
func (b *Beast) LevelCap(den int) int {
	if den <= 0 || den > MaxRoomLevel {
		return 0
	}
	return min(beastStageLevels[b.Stage], denLevelCap*den)
}

// Power 是灵兽自身的力道，包含化形觉醒，用于历练被动与兽苑展示。
func (b *Beast) Power() int {
	return b.powerWithBonus(0)
}

// 历练主动技将觉醒、阳维脉和万灵羁绊的百分比相加后，只对基础力道加成一次。
func (b *Beast) powerWithBonus(extraPct int) int {
	if b.Hatch != 0 {
		return 0
	}
	p := (1 + 0.3*float64(b.Level)) * talentMult[b.Aptitude] * beastStages[b.Stage] * (1 + float64(b.Bond)/500)
	// 斗法力道上限为 200。异常等级或亲密度也要在转整数和乘百分比之前限幅。
	base := int(min(max(math.Round(p), 1), 200))
	pct := beastAwakenPowerPct[b.Awaken] + extraPct
	return (base*(100+pct) + 50) / 100
}

// BeastMods 返回某种灵兽按力道在历练斗法里提供的差异化被动加成(不带进九幽秘境)。
func BeastMods(kind string, power int) doufa.Mods {
	if power <= 0 {
		return doufa.Mods{}
	}
	switch kind {
	case BeastTiger:
		return doufa.Mods{Damage: 2 + power/4, Haste: min(4+power/3, 25)}
	case BeastDeer:
		return doufa.Mods{Vigor: power, Regen: min(8+power/2, 40)}
	case BeastTurtle:
		return doufa.Mods{Vigor: power, Ward: min(1+power/25, 2)}
	case BeastBird:
		return doufa.Mods{Damage: 2 + power/4, Speed: min(4+power/3, 20)}
	case BeastApe:
		return doufa.Mods{Damage: 2 + power/5, Reach: min(6+power/2, 30), Vigor: power / 2}
	case BeastFox:
		return doufa.Mods{Damage: 2 + power/4, Focus: min(5+power/3, 25), Regen: min(6+power/3, 30)}
	default:
		return doufa.Mods{Damage: 2 + power/4}
	}
}

// Mods 返回这只灵兽出战时的被动加成；未孵化的蛋返回零值。
func (b *Beast) Mods() doufa.Mods {
	if b.Hatch != 0 {
		return doufa.Mods{}
	}
	return BeastMods(b.Kind, min(b.Power(), dungeon.BattleMaxBeastPower))
}

func (h *Hero) beast(id int) *Beast {
	for _, b := range h.Beasts {
		if b.Id == id {
			return b
		}
	}
	return nil
}

// hatchBeasts 孵出到时间的灵兽蛋，并将新孵化的灵兽同步写入万灵图鉴。
func (h *Hero) hatchBeasts(now int64) []Ev {
	var evs []Ev
	for _, b := range h.Beasts {
		if b.Hatch != 0 && now >= b.Hatch {
			b.Hatch, b.Level = 0, 1
			evs = append(evs, Ev{K: "hero_beast_hatch", S: b.Kind, N: b.Id})
		}
	}
	if len(evs) > 0 {
		h.syncBeastDex()
	}
	return evs
}

// lure 付饵料引来一颗灵兽蛋：五行灵兽机会相同，好饵料有几率引来九尾灵狐，资质按饵料的权重。
func (h *Hero) lure(s *Sect, key string, now int64) ([]Ev, error) {
	index := slices.IndexFunc(Baits, func(b Bait) bool { return b.Key == key })
	if index < 0 {
		return nil, ErrAction
	}
	bait := Baits[index]
	if len(h.Beasts) >= BeastSlots(h.Cave[RoomDen]) || h.LureReady > now || h.NextBeast == math.MaxInt {
		return nil, ErrUnavailable
	}
	if bait.Rare != "" && s.Rare[bait.Rare] < 1 {
		return nil, ErrCost
	}
	if err := s.pay(bait.Cost); err != nil {
		return nil, err
	}
	evs := spentEvs(bait.Cost)
	if bait.Rare != "" {
		s.Rare[bait.Rare]--
		evs = append(evs, Ev{K: "rare", S: bait.Rare, N: -1})
	}
	kind := BeastKinds[s.Rng.Intn(Elements)]
	if s.Rng.Chance(bait.FoxPct) {
		kind = BeastFox
	}
	h.NextBeast++
	b := &Beast{Id: h.NextBeast, Kind: kind, Aptitude: 1 + pickWeighted(&s.Rng, bait.Aptitude), Hatch: now + BeastHatch}
	h.Beasts = append(h.Beasts, b)
	h.LureReady = now + LureCooldown
	return append(evs, Ev{K: "hero_beast_egg", S: kind, N: b.Aptitude}), nil
}

// beastGainExp 返回实际吸收的经验和升级事件，满级时扣除未能吸收的溢出部分。
func (h *Hero) beastGainExp(b *Beast, gain float64) (int, []Ev) {
	limit := b.LevelCap(h.Cave[RoomDen])
	if gain <= 0 || b.Hatch != 0 || b.Level >= limit {
		return 0, nil
	}
	b.Exp += gain
	startLevel := b.Level
	for b.Level < limit && b.Exp >= BeastExpNeed(b.Level) {
		b.Exp -= BeastExpNeed(b.Level)
		b.Level++
	}
	if b.Level >= limit {
		gain = max(0, gain-b.Exp)
		b.Exp = 0
	}
	if b.Level == startLevel {
		return int(gain), nil
	}
	return int(gain), []Ev{{K: "hero_beast_level", S: b.Kind, N: b.Level, V: b.Id}}
}

// availableBeast 返回已孵化、未外派的灵兽，供养成和出战操作使用。
func (h *Hero) availableBeast(id int) (*Beast, error) {
	b := h.beast(id)
	if b == nil {
		return nil, ErrAction
	}
	if b.Hatch != 0 || h.isBeastPatrolling(id) {
		return nil, ErrUnavailable
	}
	return b, nil
}

// BeastFeedExpAt 按指定日期的天地灵潮(百兽朝宗 +25%)计算灵兽喂养获得的经验。
func BeastFeedExpAt(baseExp int, day string) int {
	if bonus := TideBeastFeedPct(day); bonus > 0 && baseExp > 0 {
		return (baseExp*(100+bonus) + 50) / 100
	}
	return baseExp
}

// feedBeast 喂一只灵兽：灵草花宗门的灵草，丹药用宗门丹房的。每天每只喂 BeastFeeds 次，到了等级上限喂不进去。
func (h *Hero) feedBeast(s *Sect, id int, key, day string) ([]Ev, error) {
	index := slices.IndexFunc(Feeds, func(f Feed) bool { return f.Key == key })
	if index < 0 {
		return nil, ErrAction
	}
	feed := Feeds[index]
	b, err := h.availableBeast(id)
	if err != nil {
		return nil, err
	}
	if b.FedDay != day {
		b.FedDay, b.Fed = day, 0
	}
	if b.Fed >= BeastFeeds || b.Level >= b.LevelCap(h.Cave[RoomDen]) {
		return nil, ErrUnavailable
	}
	var evs []Ev
	if feed.Pill != "" {
		if s.Pills[feed.Pill] < 1 {
			return nil, ErrCost
		}
		s.Pills[feed.Pill]--
		evs = append(evs, Ev{K: "pill", S: feed.Pill, N: -1})
	} else {
		if err := s.pay(feed.Cost); err != nil {
			return nil, err
		}
		evs = append(evs, spentEvs(feed.Cost)...)
	}
	b.Fed++
	b.Bond = min(b.Bond+bondFeed, MaxBond)
	offered := h.beastFeedExpAt(feed.Exp, day)
	absorbed, levels := h.beastGainExp(b, float64(offered))
	evs = append(evs, Ev{K: "hero_beast_fed", S: b.Kind, N: absorbed, V: b.Id})
	return append(evs, levels...), nil
}

// feedBeastBatch 一键批量喂养灵兽：单次最多喂 count 次(1..BeastFeeds)，自动按今日剩余次数、灵兽等级上限与
// 当前可用灵草/丹药数量截断，避免浪费材料，并输出汇总后的消耗、经验与升级事件。
func (h *Hero) feedBeastBatch(s *Sect, id int, key string, count int, day string) ([]Ev, error) {
	if count < 1 || count > BeastFeeds {
		return nil, ErrAction
	}
	index := slices.IndexFunc(Feeds, func(f Feed) bool { return f.Key == key })
	if index < 0 {
		return nil, ErrAction
	}
	feed := Feeds[index]
	b, err := h.availableBeast(id)
	if err != nil {
		return nil, err
	}
	if b.FedDay != day {
		b.FedDay, b.Fed = day, 0
	}
	limit := b.LevelCap(h.Cave[RoomDen])
	remaining := BeastFeeds - b.Fed
	if remaining <= 0 || b.Level >= limit {
		return nil, ErrUnavailable
	}
	target := min(count, remaining)
	startLevel := b.Level
	fedCount := 0
	offered := h.beastFeedExpAt(feed.Exp, day)
	totalAbsorbed := 0
	var totalCost Cost

	for range target {
		if b.Level >= limit {
			break
		}
		if feed.Pill != "" {
			if s.Pills[feed.Pill] < 1 {
				if fedCount == 0 {
					return nil, ErrCost
				}
				break
			}
			s.Pills[feed.Pill]--
		} else {
			if err := s.pay(feed.Cost); err != nil {
				if fedCount == 0 {
					return nil, err
				}
				break
			}
			totalCost.Stone += feed.Cost.Stone
			totalCost.Herb += feed.Cost.Herb
			totalCost.Ore += feed.Cost.Ore
			totalCost.Rep += feed.Cost.Rep
		}
		b.Fed++
		b.Bond = min(b.Bond+bondFeed, MaxBond)
		absorbed, _ := h.beastGainExp(b, float64(offered))
		totalAbsorbed += absorbed
		fedCount++
	}
	if fedCount == 0 {
		return nil, ErrUnavailable
	}

	var evs []Ev
	if feed.Pill != "" {
		evs = append(evs, Ev{K: "pill", S: feed.Pill, N: -fedCount})
	} else {
		evs = append(evs, spentEvs(totalCost)...)
	}
	evs = append(evs,
		Ev{K: "hero_beast_fed", S: b.Kind, N: totalAbsorbed, V: b.Id},
		Ev{K: "hero_beast_feed_batch", S: b.Kind, N: fedCount, V: b.Id},
	)
	if b.Level > startLevel {
		evs = append(evs, Ev{K: "hero_beast_level", S: b.Kind, N: b.Level, V: b.Id})
	}
	return evs, nil
}

// playBeast 和灵兽嬉戏，每天一次，涨亲密。
func (h *Hero) playBeast(id int, day string) ([]Ev, error) {
	b, err := h.availableBeast(id)
	if err != nil {
		return nil, err
	}
	if b.Played == day || b.Bond >= MaxBond {
		return nil, ErrUnavailable
	}
	b.Played = day
	b.Bond = min(b.Bond+bondPlay, MaxBond)
	return []Ev{{K: "hero_beast_play", S: b.Kind, N: b.Bond, V: b.Id}}, nil
}

// evolveBeast 让到了本阶等级上限的灵兽进化到下一阶。
func (h *Hero) evolveBeast(s *Sect, id int) ([]Ev, error) {
	b, err := h.availableBeast(id)
	if err != nil {
		return nil, err
	}
	if b.Stage >= len(Evolutions) || b.Level < beastStageLevels[b.Stage] {
		return nil, ErrUnavailable
	}
	evo := Evolutions[b.Stage]
	if s.Rare[evo.Rare] < evo.RareN {
		return nil, ErrCost
	}
	if err := s.pay(evo.Cost); err != nil {
		return nil, err
	}
	s.Rare[evo.Rare] -= evo.RareN
	b.Stage++
	h.syncBeastDex()
	evs := append(spentEvs(evo.Cost), Ev{K: "rare", S: evo.Rare, N: -evo.RareN})
	return append(evs, Ev{K: "hero_beast_evolve", S: b.Kind, N: b.Stage, V: b.Id}), nil
}

func (b *Beast) nextAwakenCost() *BeastAwakenCost {
	if b.Hatch != 0 || b.Stage < 2 || b.Awaken < 0 || b.Awaken >= MaxBeastAwaken {
		return nil
	}
	cost := beastAwakenCosts[b.Awaken]
	return &cost
}

func (h *Hero) awakenBeast(s *Sect, id int, expected *int) ([]Ev, error) {
	b, err := h.availableBeast(id)
	if err != nil {
		return nil, err
	}
	if expected != nil && *expected != b.Awaken {
		return nil, ErrStaleState
	}
	cost := b.nextAwakenCost()
	if cost == nil {
		return nil, ErrUnavailable
	}
	if h.Essence < cost.Essence || s.Rare[cost.Rare] < cost.RareN {
		return nil, ErrCost
	}
	if err := s.pay(Cost{Stone: cost.Stone}); err != nil {
		return nil, err
	}
	h.Essence -= cost.Essence
	s.Rare[cost.Rare] -= cost.RareN
	b.Awaken++
	h.syncBeastDex()
	return []Ev{
		{K: "res", S: "stone", N: -cost.Stone},
		{K: "hero_essence", N: -cost.Essence},
		{K: "rare", S: cost.Rare, N: -cost.RareN},
		{K: "hero_beast_awaken", S: b.Kind, N: b.Awaken, V: b.Id},
	}, nil
}

// refineBeastAptitude 灵兽洗髓换命：对已孵化且资质低于天品(5)的灵兽消耗 1 颗洗髓丹与 40 器魂，资质 +1。
func (h *Hero) refineBeastAptitude(s *Sect, id int) ([]Ev, error) {
	b, err := h.availableBeast(id)
	if err != nil {
		return nil, err
	}
	if b.Aptitude >= MaxBeastAptitude {
		return nil, ErrUnavailable
	}
	if s.Pills[BeastRefinePill] < 1 || h.Essence < BeastRefineEssence {
		return nil, ErrCost
	}
	s.Pills[BeastRefinePill]--
	h.Essence -= BeastRefineEssence
	b.Aptitude++
	return []Ev{
		{K: "pill", S: BeastRefinePill, N: -1},
		{K: "hero_essence", N: -BeastRefineEssence},
		{K: "beast_refine", S: b.Kind, N: b.Aptitude},
	}, nil
}

// summonBeast 让一只孵出来的灵兽出战(id 为 0 时谁也不带)。
func (h *Hero) summonBeast(id int) error {
	if id == 0 {
		h.BeastOut = 0
		return nil
	}
	if _, err := h.availableBeast(id); err != nil {
		return err
	}
	h.BeastOut = id
	return nil
}

// renameBeast 给灵兽起名，空名字用回种类的名字。
func (h *Hero) renameBeast(id int, name string) error {
	b := h.beast(id)
	if b == nil {
		return ErrAction
	}
	name = strings.TrimSpace(name)
	if utf8.RuneCountInString(name) > MaxBeastName || strings.ContainsAny(name, "\r\n\t") {
		return ErrAction
	}
	b.Name = name
	return nil
}

// releaseBeast 放生一只灵兽(或一颗蛋)，给它腾出位置；宗门得到一点声望。
func (h *Hero) releaseBeast(s *Sect, id int) ([]Ev, error) {
	b := h.beast(id)
	if b == nil {
		return nil, ErrAction
	}
	if h.isBeastPatrolling(id) {
		return nil, ErrUnavailable
	}
	h.Beasts = slices.DeleteFunc(h.Beasts, func(other *Beast) bool { return other.Id == id })
	if h.BeastOut == id {
		h.BeastOut = 0
	}
	evs := []Ev{{K: "hero_beast_release", S: b.Kind}}
	rep := stockGain(s.Res.Rep, min(max(b.Level, 0), MaxBeastLevel))
	return append(evs, s.gain(Cost{Rep: rep})...), nil
}

// BeastElement 返回灵兽种类对应的五行(0 金、1 木、2 水、3 火、4 土)；九尾灵狐等稀有灵兽返回 -1(可与任意激活的五行套装共鸣)。
func BeastElement(kind string) int {
	switch kind {
	case BeastTiger:
		return 0
	case BeastDeer:
		return 1
	case BeastTurtle:
		return 2
	case BeastBird:
		return 3
	case BeastApe:
		return 4
	default:
		return -1
	}
}

// BeastSkillCooldownTicks 返回灵兽战场主动技能的触发冷却帧数(60 帧 = 1 秒)：300/270/240，五行共鸣时再减 30 帧。
func BeastSkillCooldownTicks(stage int, resonance bool) int {
	s := min(max(stage, 0), len(beastStages)-1)
	cd := 300 - s*30
	if resonance {
		cd -= 30
	}
	return cd
}

// resonates 判断这只已孵化的灵兽是否与主角当前激活的五行本命法器套装(2 件/4 件)产生共鸣。
// 五行灵兽需匹配对应五行套装，九尾灵狐只要激活任意一套五行套装即可共鸣。
func (b *Beast) resonates(counts [Elements]int) bool {
	if b == nil || b.Hatch != 0 {
		return false
	}
	if b.Kind == BeastFox {
		return activeSetElementFromCounts(counts) >= 0
	}
	el := BeastElement(b.Kind)
	if el < 0 {
		return false
	}
	return counts[el] >= 2
}

// ActiveBeastSetup 返回当前出战灵兽用于斗法的伙伴配置(含觉醒、五行共鸣、阳维脉与万灵羁绊力道增幅)；未出战或未孵化时返回 nil。
// 仅在历练、问心阶与周天试炼的斗法中传入，绝不带入九幽秘境。
func (h *Hero) ActiveBeastSetup() *doufa.BeastSetup {
	if h == nil {
		return nil
	}
	b, err := h.availableBeast(h.BeastOut)
	if err != nil {
		return nil
	}
	return b.fightSetup(h.MeridianBeastPct()+h.BeastBondPowerPct(), h.equipElementCounts())
}

func (b *Beast) fightSetup(bonusPct int, counts [Elements]int) *doufa.BeastSetup {
	power := b.powerWithBonus(bonusPct)
	return &doufa.BeastSetup{
		Kind:      b.Kind,
		Power:     min(max(power, 1), 200),
		Stage:     min(max(b.Stage, 0), 2),
		Resonance: b.resonates(counts),
	}
}

// BeastBondSpec 是一项万灵图鉴羁绊的静态规则定义。四项羁绊彼此累加、永久生效，仅作用于历练斗法，绝不带入九幽秘境。
type BeastBondSpec struct {
	Id       string     `json:"id"`
	Mods     doufa.Mods `json:"mods"`
	PowerPct int        `json:"power_pct"`
}

// BeastBondSpecs 是四项永久万灵羁绊：达成条件后彼此叠加生效。
var BeastBondSpecs = []BeastBondSpec{
	{Id: BondElementTrio, Mods: doufa.Mods{Vigor: 15}, PowerPct: 10},
	{Id: BondElementFull, Mods: doufa.Mods{Damage: 8, Regen: 10}, PowerPct: 20},
	{Id: BondFoxAura, Mods: doufa.Mods{Focus: 6}, PowerPct: 10},
	{Id: BondSageChorus, Mods: doufa.Mods{Damage: 10, Vigor: 30}, PowerPct: 15},
}

// BeastBondState 是一项万灵羁绊的当前激活状态与达成进度。
type BeastBondState struct {
	Id       string     `json:"id"`
	Active   bool       `json:"active"`
	Progress int        `json:"progress"`
	Target   int        `json:"target"`
	Mods     doufa.Mods `json:"mods"`
	PowerPct int        `json:"power_pct"`
}

// BeastBondSummary 是主角万灵图鉴与羁绊的汇总加成，供 HeroView 与 StatSheet 展示。
type BeastBondSummary struct {
	OwnedCount int              `json:"owned_count"`
	TotalCount int              `json:"total_count"`
	ActiveIds  []string         `json:"active_ids"`
	Bonds      []BeastBondState `json:"bonds"`
	Mods       doufa.Mods       `json:"mods"`
	PowerPct   int              `json:"power_pct"`
}

// BeastBondRules 是万灵羁绊与灵兽洗髓的完整规则，供前端展示。
type BeastBondRules struct {
	Bonds         []BeastBondSpec `json:"bonds"`
	MaxAptitude   int             `json:"max_aptitude"`
	RefinePill    string          `json:"refine_pill"`
	RefineEssence int             `json:"refine_essence"`
}

// BeastBondRulesOf 返回万灵羁绊与灵兽洗髓规则。
func BeastBondRulesOf() BeastBondRules {
	return BeastBondRules{
		Bonds:         slices.Clone(BeastBondSpecs),
		MaxAptitude:   MaxBeastAptitude,
		RefinePill:    BeastRefinePill,
		RefineEssence: BeastRefineEssence,
	}
}

// syncBeastDex 将主角当前已孵化的灵兽(含旧存档)回填至万灵图鉴，记录每种灵兽历史最高阶位+1(1=幼兽, 2=成兽, 3=圣兽)。
// 同步记录曾经达到的最高觉醒重数，放生灵兽不会减少图鉴记录。
func (h *Hero) syncBeastDex() {
	if h == nil {
		return
	}
	if h.BeastDex == nil {
		h.BeastDex = map[string]int{}
	}
	for k, v := range h.BeastDex {
		if !slices.Contains(BeastKinds, k) || v <= 0 {
			delete(h.BeastDex, k)
		} else if v > len(beastStages) {
			h.BeastDex[k] = len(beastStages)
		}
	}
	for _, b := range h.Beasts {
		if b == nil || b.Hatch != 0 || !slices.Contains(BeastKinds, b.Kind) {
			continue
		}
		tier := min(max(b.Stage, 0), len(beastStages)-1) + 1
		h.BestBeastAwaken = max(h.BestBeastAwaken, b.Awaken)
		if tier > h.BeastDex[b.Kind] {
			h.BeastDex[b.Kind] = tier
		}
	}
}

// BeastDexView 返回主角万灵图鉴的副本(种类 -> 最高阶位+1：1=幼兽, 2=成兽, 3=圣兽)。
func (h *Hero) BeastDexView() map[string]int {
	out := make(map[string]int, len(BeastKinds))
	if h == nil {
		return out
	}
	for _, k := range BeastKinds {
		if v := h.BeastDex[k]; v > 0 {
			out[k] = min(v, len(beastStages))
		}
	}
	return out
}

// BeastBondSummary 返回主角万灵图鉴与四项永久羁绊的当前状态与累加加成。
func (h *Hero) BeastBondSummary() BeastBondSummary {
	return beastBondSummary(h.BeastDexView())
}

func beastBondSummary(dex map[string]int) BeastBondSummary {
	elemCount, sageCount := 0, 0
	for _, k := range BeastKinds[:Elements] {
		if dex[k] >= 1 {
			elemCount++
		}
	}
	for _, k := range BeastKinds {
		if dex[k] >= len(beastStages) {
			sageCount++
		}
	}
	hasFox := dex[BeastFox] >= 1

	summary := BeastBondSummary{
		OwnedCount: len(dex),
		TotalCount: len(BeastKinds),
		ActiveIds:  []string{},
		Bonds:      make([]BeastBondState, 0, len(BeastBondSpecs)),
	}
	for _, spec := range BeastBondSpecs {
		var progress, target int
		switch spec.Id {
		case BondElementTrio:
			progress, target = elemCount, 3
		case BondElementFull:
			progress, target = elemCount, Elements
		case BondFoxAura:
			progress, target = boolInt(hasFox), 1
		case BondSageChorus:
			progress, target = sageCount, 2
		}
		active := progress >= target
		summary.Bonds = append(summary.Bonds, BeastBondState{
			Id:       spec.Id,
			Active:   active,
			Progress: min(progress, target),
			Target:   target,
			Mods:     spec.Mods,
			PowerPct: spec.PowerPct,
		})
		if active {
			summary.ActiveIds = append(summary.ActiveIds, spec.Id)
			addMods(&summary.Mods, spec.Mods)
			summary.PowerPct += spec.PowerPct
		}
	}
	clampMods(&summary.Mods)
	return summary
}

// BeastBondMods 返回主角当前已激活万灵羁绊累加提供的历练斗法被动加成(钳位至 doufa.Mods 合法上限)。
func (h *Hero) BeastBondMods() doufa.Mods {
	return h.BeastBondSummary().Mods
}

// BeastBondPowerPct 返回主角当前已激活万灵羁绊累加提供的出战灵兽技能威力百分比加成。
func (h *Hero) BeastBondPowerPct() int {
	return h.BeastBondSummary().PowerPct
}

// battleBeast 是这一场出战的灵兽，没有时为 nil。
func (h *Hero) battleBeast() *dungeon.BattleBeast {
	b, err := h.availableBeast(h.BeastOut)
	if err != nil {
		return nil
	}
	return &dungeon.BattleBeast{Kind: b.Kind, Move: beastMoves[b.Kind], Power: min(b.Power(), dungeon.BattleMaxBeastPower)}
}

// rewardBeast 打赢以后出战的灵兽得经验与亲密：按战斗种类，每往后一章多一半(问心阶按最后一章)。
func (h *Hero) rewardBeast(id int, kind string, chapter int) []Ev {
	b := h.beast(id)
	if b == nil || b.Hatch != 0 {
		return nil
	}
	b.Bond = min(b.Bond+bondBattle, MaxBond)
	gain := float64(beastBattleExp[kind]) * (1 + 0.5*float64(chapter))
	_, levels := h.beastGainExp(b, gain)
	return levels
}

// BeastRules 是灵兽的规则，页面按它显示饵料、喂养、进化、觉醒与等级。
type BeastRules struct {
	Kinds        []string    `json:"kinds"`
	Baits        []Bait      `json:"baits"`
	Feeds        []Feed      `json:"feeds"`
	Evolutions   []Evolution `json:"evolutions"`
	StageLevels  []int       `json:"stage_levels"`
	ExpNeed      []float64   `json:"exp_need"`
	Slots        []int       `json:"slots"`
	DenLevelCap  int         `json:"den_level_cap"`
	FeedsPerDay  int         `json:"feeds_per_day"`
	MaxBond      int         `json:"max_bond"`
	BondPlay     int         `json:"bond_play"`
	LureCooldown int         `json:"lure_cooldown"`
	Hatch        int         `json:"hatch"`
	MaxName      int         `json:"max_name"`

	MaxAwaken      int                             `json:"max_awaken"`
	AwakenCosts    [MaxBeastAwaken]BeastAwakenCost `json:"awaken_costs"`
	AwakenPowerPct [MaxBeastAwaken + 1]int         `json:"awaken_power_pct"`
}

// BeastRulesOf 返回灵兽的规则：ExpNeed[L] 是从 L 级升一级要的经验，Slots[L] 是兽苑 L 级能养几只。
func BeastRulesOf() BeastRules {
	rules := BeastRules{Kinds: BeastKinds, Baits: Baits, Feeds: Feeds, Evolutions: Evolutions,
		MaxAwaken: MaxBeastAwaken, AwakenCosts: beastAwakenCosts, AwakenPowerPct: beastAwakenPowerPct,
		StageLevels: beastStageLevels[:], DenLevelCap: denLevelCap, FeedsPerDay: BeastFeeds, MaxBond: MaxBond,
		BondPlay: bondPlay, LureCooldown: LureCooldown, Hatch: BeastHatch, MaxName: MaxBeastName}
	for level := 0; level <= MaxBeastLevel; level++ {
		rules.ExpNeed = append(rules.ExpNeed, BeastExpNeed(level))
	}
	for level := 0; level <= MaxRoomLevel; level++ {
		rules.Slots = append(rules.Slots, BeastSlots(level))
	}
	return rules
}
