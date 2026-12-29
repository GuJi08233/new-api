package wendao

import (
	"errors"
	"slices"
	"time"
)

// 沧澜天地灵潮与每日山河奇遇：六重天象按日期确定性轮转，为闭关打坐、洞府炼丹、宗门灵田、法器锻造熔炼、
// 外出游历与灵兽喂养提供当日加成，并每日生成一桩与天象呼应的山河奇遇(二选一)。零数据库表变更，不发游戏币。

const (
	TideStarSurge    = "star_surge"    // 星辉灵潮：自然闭关与灵脉打坐修为 +15%
	TideAlchemyFlame = "alchemy_flame" // 地火丹旺：洞府炼丹品质 +12
	TideJadeRain     = "jade_rain"     // 甘霖润田：宗门灵田收成 +15%
	TideIronVein     = "iron_vein"     // 玄铁脉涌：锻造法器花费 -15%，熔炼法器器魂 +20%
	TideSwordWind    = "sword_wind"    // 剑气凌霄：外出游历收获 +15%
	TideBeastHarmony = "beast_harmony" // 百兽朝宗：灵兽喂养经验 +25%

	TideStarSurgePct             = 15
	TideAlchemyFlameBonus        = 12
	TideJadeRainPct              = 15
	TideIronVeinForgeDiscountPct = 15
	TideIronVeinDismantlePct     = 20
	TideSwordWindPct             = 15
	TideBeastHarmonyPct          = 25
)

// TideSpec 描述沧澜界六重天地灵潮之一。
type TideSpec struct {
	Key       string `json:"key"`
	Index     int    `json:"index"`
	EffectKey string `json:"effect_key"`
	BonusPct  int    `json:"bonus_pct,omitempty"`
	BonusFlat int    `json:"bonus_flat,omitempty"`
	SecondPct int    `json:"second_pct,omitempty"`
}

// Tides 是六重天地灵潮的固定循环顺序。
var Tides = []TideSpec{
	{Key: TideStarSurge, Index: 0, EffectKey: "cultivate", BonusPct: TideStarSurgePct},
	{Key: TideAlchemyFlame, Index: 1, EffectKey: "alchemy", BonusFlat: TideAlchemyFlameBonus},
	{Key: TideJadeRain, Index: 2, EffectKey: "garden", BonusPct: TideJadeRainPct},
	{Key: TideIronVein, Index: 3, EffectKey: "forge", BonusPct: TideIronVeinForgeDiscountPct, SecondPct: TideIronVeinDismantlePct},
	{Key: TideSwordWind, Index: 4, EffectKey: "travel", BonusPct: TideSwordWindPct},
	{Key: TideBeastHarmony, Index: 5, EffectKey: "beast", BonusPct: TideBeastHarmonyPct},
}

// TideRules 是天地灵潮规则表，供页面展示六重天象循环。
type TideRules struct {
	Cycle []TideSpec `json:"cycle"`
}

// TideRulesOf 返回天地灵潮循环规则。
func TideRulesOf() TideRules {
	return TideRules{Cycle: slices.Clone(Tides)}
}

// TideOfDay 按日期(2006-01-02)确定性返回当日的天地灵潮；非合法日期或空字符串时返回零值(不触发任何加成)。
func TideOfDay(day string) TideSpec {
	if day == "" {
		return TideSpec{}
	}
	date, err := time.Parse(time.DateOnly, day)
	if err != nil {
		return TideSpec{}
	}
	days := int(date.Sub(weekEpoch).Hours()) / 24
	return Tides[mod(days, len(Tides))]
}

// TideCultivateBonusPct 返回当日星辉灵潮对自然闭关与灵脉打坐的修为加成百分比。
func TideCultivateBonusPct(day string) int {
	if TideOfDay(day).Key == TideStarSurge {
		return TideStarSurgePct
	}
	return 0
}

// TideAlchemyBonus 返回当日地火丹旺对洞府炼丹品质分的加成。
func TideAlchemyBonus(day string) int {
	if TideOfDay(day).Key == TideAlchemyFlame {
		return TideAlchemyFlameBonus
	}
	return 0
}

// TideGardenYieldPct 返回当日甘霖润田对宗门灵田收成的加成百分比。
func TideGardenYieldPct(day string) int {
	if TideOfDay(day).Key == TideJadeRain {
		return TideJadeRainPct
	}
	return 0
}

// TideForgeDiscountPct 返回当日玄铁脉涌对锻造法器灵石与玄铁消耗的折扣百分比。
func TideForgeDiscountPct(day string) int {
	if TideOfDay(day).Key == TideIronVein {
		return TideIronVeinForgeDiscountPct
	}
	return 0
}

// TideDismantleBonusPct 返回当日玄铁脉涌对熔炼法器所得器魂的加成百分比。
func TideDismantleBonusPct(day string) int {
	if TideOfDay(day).Key == TideIronVein {
		return TideIronVeinDismantlePct
	}
	return 0
}

// TideTravelLootPct 返回当日剑气凌霄对游历收益的加成百分比。
func TideTravelLootPct(day string) int {
	if TideOfDay(day).Key == TideSwordWind {
		return TideSwordWindPct
	}
	return 0
}

// TideBeastFeedPct 返回当日百兽朝宗对灵兽喂养经验的加成百分比。
func TideBeastFeedPct(day string) int {
	if TideOfDay(day).Key == TideBeastHarmony {
		return TideBeastHarmonyPct
	}
	return 0
}

// activeTideDay 从宗门每日记录或主角日期中取最新的合法日历日期；若均为空或非日期字符串则返回空。
func activeTideDay(h *Hero, s *Sect) string {
	best := ""
	if s != nil && TideOfDay(s.Daily.Day).Key != "" {
		best = s.Daily.Day
	}
	if h != nil && TideOfDay(h.Day).Key != "" && h.Day > best {
		best = h.Day
	}
	return best
}

// activityDay 只读预览可能早于首次换日。新行程与打坐都按当前本地日期取灵潮和卦象，
// 尚无合法记账日的旧档保持基础速率。
func activityDay(h *Hero, s *Sect, now int64) string {
	if activeTideDay(h, s) == "" {
		return ""
	}
	return time.Unix(now, 0).Format(time.DateOnly)
}

// TideChoice 描述今日山河奇遇的一个抉择及其确定性花费与奖励。
type TideChoice struct {
	Option    string         `json:"option"`
	Key       string         `json:"key"`
	Cost      Cost           `json:"cost,omitempty"`
	Reward    Cost           `json:"reward,omitempty"`
	Exp       int            `json:"exp,omitempty"`
	Essence   int            `json:"essence,omitempty"`
	Pills     map[string]int `json:"pills,omitempty"`
	Rare      map[string]int `json:"rare,omitempty"`
	BeastBond int            `json:"beast_bond,omitempty"`
}

// WorldEncounter 描述当日与天地灵潮呼应的每日山河奇遇。
type WorldEncounter struct {
	Key     string       `json:"key"`
	Tide    string       `json:"tide"`
	Choices []TideChoice `json:"choices"`
}

// TideView 是页面展示的今日天象与山河奇遇状态。
type TideView struct {
	Day       string          `json:"day"`
	Tide      TideSpec        `json:"tide"`
	Encounter *WorldEncounter `json:"encounter,omitempty"`
	Done      bool            `json:"done"`
	Count     int             `json:"count"`
}

// WorldEncounterOfDay 返回 day 这一天对应天地灵潮的山河奇遇与按主角境界微调的确定性奖励。
func WorldEncounterOfDay(day string, hero *Hero) *WorldEncounter {
	tide := TideOfDay(day)
	if tide.Key == "" {
		return nil
	}
	r := 0
	if hero != nil {
		r = min(max(hero.Realm, 0), MaxRealm)
	}
	switch tide.Key {
	case TideStarSurge:
		return &WorldEncounter{
			Key:  "stargaze_terrace",
			Tide: tide.Key,
			Choices: []TideChoice{
				{Option: "a", Key: "absorb", Exp: 80 * (1 + r), Essence: 12 + 4*r},
				{Option: "b", Key: "inscribe", Reward: Cost{Stone: 90 + 35*r, Rep: 3 + r}},
			},
		}
	case TideAlchemyFlame:
		return &WorldEncounter{
			Key:  "wandering_alchemist",
			Tide: tide.Key,
			Choices: []TideChoice{
				{Option: "a", Key: "trade_herb", Cost: Cost{Herb: 40}, Reward: Cost{Stone: 80 + 30*r}, Pills: map[string]int{PillQi: 1}},
				{Option: "b", Key: "learn_fire", Essence: 14 + 4*r, Reward: Cost{Rep: 3 + r}},
			},
		}
	case TideJadeRain:
		return &WorldEncounter{
			Key:  "spirit_rain_sprout",
			Tide: tide.Key,
			Choices: []TideChoice{
				{Option: "a", Key: "gather_dew", Reward: Cost{Herb: 75 + 25*r}, Pills: map[string]int{PillHeal: 1}},
				{Option: "b", Key: "bless_soil", Reward: Cost{Stone: 85 + 30*r, Herb: 35 + 15*r}, Rare: map[string]int{RareFruit: 1}},
			},
		}
	case TideIronVein:
		return &WorldEncounter{
			Key:  "ancient_sword_tomb",
			Tide: tide.Key,
			Choices: []TideChoice{
				{Option: "a", Key: "salvage_ore", Reward: Cost{Ore: 55 + 20*r}, Essence: 12 + 4*r},
				{Option: "b", Key: "offer_respect", Reward: Cost{Stone: 90 + 35*r, Rep: 4 + r}},
			},
		}
	case TideSwordWind:
		return &WorldEncounter{
			Key:  "plank_road_escort",
			Tide: tide.Key,
			Choices: []TideChoice{
				{Option: "a", Key: "escort", Reward: Cost{Stone: 100 + 35*r, Rep: 3 + r}},
				{Option: "b", Key: "spar_bandit", Essence: 14 + 4*r, Reward: Cost{Ore: 50 + 20*r}},
			},
		}
	case TideBeastHarmony:
		return &WorldEncounter{
			Key:  "spirit_cub_feeding",
			Tide: tide.Key,
			Choices: []TideChoice{
				{Option: "a", Key: "feed_beast", Reward: Cost{Herb: 65 + 25*r, Rep: 3 + r}, BeastBond: 3},
				{Option: "b", Key: "share_stone", Reward: Cost{Stone: 85 + 30*r}, Pills: map[string]int{PillQi: 1}},
			},
		}
	default:
		return nil
	}
}

// TideView 返回主角在 day 这一天看到的今日天象与山河奇遇状态；day 非合法日期时返回 nil。
func (h *Hero) TideView(day string) *TideView {
	tide := TideOfDay(day)
	if tide.Key == "" {
		return nil
	}
	return &TideView{
		Day:       day,
		Tide:      tide,
		Encounter: WorldEncounterOfDay(day, h),
		Done:      h.TideDay == day && h.TideDone,
		Count:     h.TideCount,
	}
}

// ErrTideChanged 表示页面上的奇遇已失效，需要按最新天象重新选择。
var ErrTideChanged = errors.New("wendao: tide encounter changed")

// resolveTideEncounter 结算今日山河奇遇的一次二选一("a" / "b")抉择，每天至多完成一次，不发游戏币。
func (h *Hero) resolveTideEncounter(s *Sect, a HeroAction, day string) ([]Ev, error) {
	if a.Option != "a" && a.Option != "b" {
		return nil, ErrAction
	}
	enc := WorldEncounterOfDay(day, h)
	if enc == nil || len(enc.Choices) < 2 {
		return nil, ErrUnavailable
	}
	if a.Day != day || a.EncounterKey != enc.Key || day < h.TideDay {
		return nil, ErrTideChanged
	}
	if day == h.TideDay && h.TideDone {
		return nil, ErrUnavailable
	}
	choice := enc.Choices[0]
	if a.Option == "b" {
		choice = enc.Choices[1]
	}
	if choice.Exp > 0 && !h.validCultivation() {
		return nil, ErrUnavailable
	}
	if choice.Reward.cappedByStock(s.Res) != choice.Reward || stockGain(h.Essence, choice.Essence) != choice.Essence || !s.canStoreDrops(choice.Pills, choice.Rare) {
		return nil, ErrItemLimit
	}
	var evs []Ev
	if choice.Cost != (Cost{}) {
		if err := s.pay(choice.Cost); err != nil {
			return nil, err
		}
		evs = append(evs, spentEvs(choice.Cost)...)
	}
	if choice.Reward != (Cost{}) {
		evs = append(evs, s.gain(choice.Reward)...)
	}
	if choice.Exp > 0 {
		if exp := min(float64(choice.Exp), h.expCapacity()); exp > 0 {
			evs = append(evs, Ev{K: "hero_exp", N: int(exp), Exp: exp})
			evs = append(evs, h.addExp(exp)...)
		}
	}
	if choice.Essence > 0 {
		h.Essence += choice.Essence
		evs = append(evs, Ev{K: "hero_essence", N: choice.Essence})
	}
	for _, pill := range PillKeys {
		if count := choice.Pills[pill]; count > 0 {
			s.Pills[pill] += count
			evs = append(evs, Ev{K: "pill", S: pill, N: count})
		}
	}
	for _, rare := range RareKeys {
		if count := choice.Rare[rare]; count > 0 {
			s.Rare[rare] += count
			evs = append(evs, Ev{K: "rare", S: rare, N: count})
		}
	}
	if choice.BeastBond > 0 {
		if b := h.hatchedBeast(h.BeastOut); b != nil {
			b.Bond = min(min(max(b.Bond, 0), MaxBond)+choice.BeastBond, MaxBond)
			evs = append(evs, Ev{K: "hero_beast_bond", S: b.Kind, N: b.Bond, V: b.Id})
		}
	}
	h.TideDay = day
	h.TideDone = true
	h.TideCount = max(0, h.TideCount) + stockGain(h.TideCount, 1)
	return append([]Ev{{K: "tide_encounter", S: enc.Tide}}, evs...), nil
}
