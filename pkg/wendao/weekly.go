package wendao

import (
	"fmt"
	"math"
	"slices"
	"time"
)

// 周天试炼：打败第一章的首领以后开放，每周三关，第一关遭遇、第二关强敌、第三关首领。敌人取自主角打败了首领的最后一章的
// 节点，每关带一种「天象」改一改规则：敌人更硬、更凶、更多，或者不许带丹符、弟子与灵兽，或者主角开战多些力量与护体、
// 敌人也更强。三关在这一周第一次操作时按当时打到的章节定下，整周不变(之后规则改了也不影响这一周)；每关第一次打赢有
// 宗门资源与丹药，三关全过另有一颗洗髓丹与一份灵药。可以一直重试，过了的关不能再打。周天试炼不发游戏币，不算进九幽秘境
// 的成绩，也不影响问心阶。
//
// 周按服务器本地日期的 ISO 周算，在这一周第一次操作时换；有一场试炼没打完时不换，这一场打完照旧算开战的那一周。

// WeeklyTrials 是每周几关。
const WeeklyTrials = 3

// 天象。
const (
	SignIron    = "iron"    // 金石：敌人皮糙肉厚、出手轻
	SignFury    = "fury"    // 血月：敌人出手重、身子脆
	SignHorde   = "horde"   // 百鬼：多一个敌人，各自弱一些
	SignBare    = "bare"    // 空明：不带丹符、随行弟子与灵兽
	SignBlessed = "blessed" // 天助：主角开战有力量与护体，敌人也更强
)

// WeeklySign 是一种天象：敌人的生命、伤害再乘的百分比；Extra 多一个敌人(这一周遭遇那一关的第一个敌人)；Bare 不带丹符、
// 随行弟子与灵兽；Strength、Block 是主角开战多的力量与护体。
type WeeklySign struct {
	Key      string `json:"key"`
	HP       int    `json:"hp"`
	Dmg      int    `json:"dmg"`
	Extra    bool   `json:"extra,omitempty"`
	Bare     bool   `json:"bare,omitempty"`
	Strength int    `json:"strength,omitempty"`
	Block    int    `json:"block,omitempty"`
}

// WeeklySigns 是全部天象，每周按周数轮流取三种(一关一种，不重复)。数值按贪心机器人模拟定：刚打完一章的主角(不带丹符、
// 弟子、灵兽与洞府加成)第一次就赢的比例与这一章原样的节点相近，多在三成到全胜之间，各流派各有吃亏和占便宜的天象。
var WeeklySigns = []WeeklySign{
	{Key: SignIron, HP: 140, Dmg: 80},
	{Key: SignFury, HP: 70, Dmg: 120},
	{Key: SignHorde, HP: 70, Dmg: 85, Extra: true},
	{Key: SignBare, HP: 90, Dmg: 90, Bare: true},
	{Key: SignBlessed, HP: 110, Dmg: 100, Strength: 2, Block: 12},
}

// trialKinds 是三关的种类，trialReward 是每关第一次打赢的资源：敌人所在节点第一次通过的资源乘这个倍数；trialPills 是
// 每关另给的丹药。
var (
	trialKinds  = [WeeklyTrials]string{NodeCombat, NodeElite, NodeBoss}
	trialReward = map[string]float64{NodeCombat: 1.5, NodeElite: 1, NodeBoss: 0.6}
	trialPills  = map[string]string{NodeElite: PillQi, NodeBoss: PillBreak}
)

// WeeklyTrial 是一关：种类、敌人取自的节点、敌人与强度(已经乘上天象)、天象，以及第一次打赢的资源与丹药。
type WeeklyTrial struct {
	Kind    string   `json:"kind"`
	Node    string   `json:"node"`
	Enemies []string `json:"enemies"`
	HP      int      `json:"hp"`
	Dmg     int      `json:"dmg"`
	Sign    string   `json:"sign"`
	Reward  Cost     `json:"reward"`
	Pill    string   `json:"pill,omitempty"`
}

// Weekly 是主角的周天试炼。Week 是哪一周(如 2026-W45)，Chapter 是这一周的敌人取自第几章(从 0 起)，Trials 是这一周
// 的三关，Cleared 是哪几关打赢过；Weeks 是一共有几周三关全过(换周时留下)。
type Weekly struct {
	Week    string        `json:"week"`
	Chapter int           `json:"chapter"`
	Trials  []WeeklyTrial `json:"trials"`
	Cleared []bool        `json:"cleared"`
	Weeks   int           `json:"weeks,omitempty"`
}

// weekEpoch 是推算第几周用的一个周一。
var weekEpoch = time.Date(2024, 1, 1, 0, 0, 0, 0, time.UTC)

// ISOWeekKey 使用传入时区的 ISO 周年与周数。按 UTC 结算的活动先把时刻转为 UTC。
func ISOWeekKey(at time.Time) string {
	year, week := at.ISOWeek()
	return fmt.Sprintf("%d-W%02d", year, week)
}

// 星渊塔与周天试炼只比较规范的 ISO 周，避免损坏的旧存档阻止后续切周。
func isoWeekAhead(saved, week string) bool {
	if week == "" || saved <= week {
		return false
	}
	var year, n int
	if _, err := fmt.Sscanf(saved, "%d-W%d", &year, &n); err != nil || year < 1000 || year > 9999 {
		return false
	}
	// 12 月 28 日必在当年最后一个 ISO 周。
	_, last := time.Date(year, time.December, 28, 0, 0, 0, 0, time.UTC).ISOWeek()
	return n >= 1 && n <= last && saved == fmt.Sprintf("%d-W%02d", year, n)
}

// WeekOf 返回 day(服务器本地日期，2006-01-02)所在的 ISO 周(如 2026-W45)与从 weekEpoch 起的第几周，day 不是日期时周为空。
func WeekOf(day string) (string, int) {
	date, err := time.Parse(time.DateOnly, day)
	if err != nil {
		return "", 0
	}
	days := int(date.Sub(weekEpoch).Hours()) / 24
	index := days / 7
	if days%7 < 0 {
		index--
	}
	return ISOWeekKey(date), index
}

// WeekEnd 是 day 所在的这一周在服务器本地时间什么时候结束(下周一零点)，day 不是日期时为 0。
func WeekEnd(day string) int64 {
	date, err := time.Parse(time.DateOnly, day)
	if err != nil {
		return 0
	}
	ahead := (8 - int(date.Weekday())) % 7
	if ahead == 0 {
		ahead = 7
	}
	return time.Date(date.Year(), date.Month(), date.Day()+ahead, 0, 0, 0, 0, time.Local).Unix()
}

// weeklySign 是标识为 key 的天象。
func weeklySign(key string) WeeklySign {
	index := slices.IndexFunc(WeeklySigns, func(s WeeklySign) bool { return s.Key == key })
	if index < 0 {
		return WeeklySign{Key: key, HP: 100, Dmg: 100}
	}
	return WeeklySigns[index]
}

// trialChapter 是周天试炼取敌人的章节：打败了最后一位首领的最后一章，一章都没有打完时为 -1(还没开放)。
func (h *Hero) trialChapter() int {
	for c := Chapters - 1; c >= 0; c-- {
		last := ""
		for i := range JourneyNodes {
			if n := &JourneyNodes[i]; n.Side == "" && n.Chapter == c && n.Kind == NodeBoss {
				last = n.Id
			}
		}
		if last != "" && h.cleared(last) > 0 {
			return c
		}
	}
	return -1
}

// newWeekly 按第 index 周与章节 chapter 定下这一周的三关：每关取这一章主线上同种节点里轮到的那一个，天象按周数轮流取。
func newWeekly(week string, index int, chapter int) *Weekly {
	w := &Weekly{Week: week, Chapter: chapter, Cleared: make([]bool, WeeklyTrials)}
	var first string
	for k, kind := range trialKinds {
		var nodes []*JourneyNode
		for i := range JourneyNodes {
			if n := &JourneyNodes[i]; n.Side == "" && n.Chapter == chapter && n.Kind == kind {
				nodes = append(nodes, n)
			}
		}
		n := nodes[mod(index, len(nodes))]
		sign := WeeklySigns[mod(index+2*k, len(WeeklySigns))]
		hp, dmg := EnemyScale(n)
		enemies := slices.Clone(n.Enemies)
		if k == 0 {
			first = enemies[0]
		}
		if sign.Extra && len(enemies) < maxTrialEnemies {
			enemies = append(enemies, first)
		}
		w.Trials = append(w.Trials, WeeklyTrial{
			Kind: kind, Node: n.Id, Enemies: enemies, Sign: sign.Key,
			HP: min(max(hp*sign.HP/100, 50), 2000), Dmg: min(max(dmg*sign.Dmg/100, 50), 2000),
			Reward: n.First.scale(trialReward[kind]), Pill: trialPills[kind],
		})
	}
	return w
}

// maxTrialEnemies 是一关最多几个敌人(dungeon.BattleMaxEnemies)。
const maxTrialEnemies = 3

func mod(a, n int) int { return ((a % n) + n) % n }

// weeklyAt 是 day 这一周该看到的周天试炼，不改存档：存档里已经是这一周的、或者有一场试炼没打完(跨周的仗照旧算开战
// 那一周)时就是存档里的；否则按现在打到的章节新定三关(下一次操作时 rollWeekly 写进存档)。还没开放时为 nil。
func (h *Hero) weeklyAt(day string) *Weekly {
	return h.weeklyFor(WeekOf(day))
}

func (h *Hero) weeklyFor(week string, index int) *Weekly {
	if week == "" {
		return nil
	}
	// 在战时缺失周档也不能补造三关，否则同步后就能按新奖励结算旧战斗。
	if h.Battle != nil && h.Battle.Trial > 0 {
		return h.Weekly
	}
	if h.Weekly != nil && (h.Weekly.Week == week || isoWeekAhead(h.Weekly.Week, week)) {
		return h.Weekly
	}
	chapter := h.trialChapter()
	if chapter < 0 {
		return nil
	}
	w := newWeekly(week, index, chapter)
	if h.Weekly != nil {
		w.Weeks = h.Weekly.Weeks
	}
	return w
}

// left 只把能发起挑战的关卡计入待办。
func (w *Weekly) left() int {
	n := 0
	for index := 1; index <= WeeklyTrials; index++ {
		n += boolInt(w.pendingTrial(w.Week, index))
	}
	return n
}

// rollWeekly 把存档里的周天试炼换到 day 这一周(还没开放时什么都不做)。
func (h *Hero) rollWeekly(day string) {
	if w := h.weeklyAt(day); w != nil {
		h.Weekly = w
	}
}

// 开战和结算都要求完整的三关快照，缺失的进度不能视作未通关。
func (w *Weekly) pendingTrial(week string, index int) bool {
	if w == nil || week == "" || w.Week != week || index < 1 || index > WeeklyTrials ||
		len(w.Trials) != WeeklyTrials || len(w.Cleared) != WeeklyTrials || w.Cleared[index-1] {
		return false
	}
	trial := w.Trials[index-1]
	return trial.Kind == trialKinds[index-1] && trial.Reward.nonNegative()
}

// trial 挑战这一周的第 index 关(从 1 起)：打赢过的关不能再打；空明天象不带随行弟子。
func (h *Hero) trial(s *Sect, a HeroAction, seed uint64, now int64) error {
	w := h.Weekly
	if w == nil {
		return ErrUnavailable
	}
	if a.ExpectedWeek != nil && *a.ExpectedWeek != w.Week {
		return ErrStaleState
	}
	index, team := a.Index, a.Team
	if index < 1 || index > WeeklyTrials {
		return ErrAction
	}
	if !w.pendingTrial(w.Week, index) {
		return ErrUnavailable
	}
	t := w.Trials[index-1]
	sign := weeklySign(t.Sign)
	if sign.Bare && len(team) > 0 {
		return ErrAction
	}
	rules := battleRules{Bare: sign.Bare, Strength: sign.Strength, Block: sign.Block}
	return h.startBattle(s, &HeroBattle{Trial: index, Week: w.Week}, t.Kind, t.Enemies, t.HP, t.Dmg, team, rules, seed, now)
}

// clearTrial 按 FinishHeroFight 已核对的开战周进度发奖，三关都过了另开宝箱。
func (h *Hero) clearTrial(s *Sect, battle *HeroBattle) ([]Ev, string, int) {
	w := h.Weekly
	t := w.Trials[battle.Trial-1]
	w.Cleared[battle.Trial-1] = true
	evs := append([]Ev{{K: "hero_trial", S: t.Sign, N: battle.Trial}}, s.gain(t.Reward.cappedByStock(s.Res))...)
	if t.Pill != "" && s.Pills[t.Pill] < math.MaxInt {
		s.Pills[t.Pill]++
		evs = append(evs, Ev{K: "pill", S: t.Pill, N: 1})
	}
	if !slices.Contains(w.Cleared, false) {
		w.Weeks += stockGain(w.Weeks, 1)
		rare := RareKeys[pickWeighted(&s.Rng, chestRares)]
		evs = append(evs, Ev{K: "hero_trial_week", N: w.Weeks})
		if s.Pills[PillMarrow] < math.MaxInt {
			s.Pills[PillMarrow]++
			evs = append(evs, Ev{K: "pill", S: PillMarrow, N: 1})
		}
		if s.Rare[rare] < math.MaxInt {
			s.Rare[rare]++
			evs = append(evs, Ev{K: "rare", S: rare, N: 1})
		}
	}
	return evs, t.Kind, w.Chapter
}

// WeeklyView 是页面上的周天试炼：Ends 是这一周什么时候结束，跨周未结算的试炼为 0。
type WeeklyView struct {
	*Weekly
	Ends int64 `json:"ends"`
}

// WeeklyRules 是页面要的周天试炼规则：天象表，以及三关全过另给的丹药。
type WeeklyRules struct {
	Signs []WeeklySign `json:"signs"`
	Chest string       `json:"chest"`
}

// WeeklyRulesOf 返回周天试炼的规则。
func WeeklyRulesOf() WeeklyRules { return WeeklyRules{Signs: WeeklySigns, Chest: PillMarrow} }
