package wendao

import (
	"math"
	"slices"
)

// 论剑：掌门之间的异步对战。每个宗门设一套守擂阵容(最多 TeamSize 名弟子)，别的掌门带自己的弟子来挑战，规则与大比的斗法相同：
// 守擂弟子按顺序满血上场、由电脑按亮出的招式出手，挑战方依次打败全部守擂弟子就赢，输一场就结束；回春丹同样从库存里带。
// 守擂阵容只记弟子编号，被挑战时按守擂宗门当时的实力上场(弟子在外历练或受伤也照常守擂)。论剑只发宗门资源，不发游戏币。

const (
	// ArenaDailyRuns 是每天前几次论剑有声望与灵石。之后照常能挑战、照常计积分，只是没有资源。
	ArenaDailyRuns = 5
)

// ArenaRank 是论剑的六档段位：按当前积分确定，完全由服务端按固定阈值算出。
type ArenaRank struct {
	Key       string `json:"key"`
	Tier      int    `json:"tier"`
	MinRating int    `json:"min_rating"`
	NextMin   int    `json:"next_min,omitempty"`
}

// ArenaRanks 是六档论剑段位：青铜剑徒、白银剑士、黄金剑宗、玄玉剑尊、紫微剑圣、问道绝巅。
var ArenaRanks = [...]ArenaRank{
	{Key: "bronze", Tier: 1, MinRating: 0, NextMin: 1050},
	{Key: "silver", Tier: 2, MinRating: 1050, NextMin: 1150},
	{Key: "gold", Tier: 3, MinRating: 1150, NextMin: 1300},
	{Key: "jade", Tier: 4, MinRating: 1300, NextMin: 1500},
	{Key: "purple", Tier: 5, MinRating: 1500, NextMin: 1750},
	{Key: "apex", Tier: 6, MinRating: 1750, NextMin: 0},
}

// ArenaRankOf 按积分返回对应的论剑段位。
func ArenaRankOf(rating int) ArenaRank {
	for i := len(ArenaRanks) - 1; i >= 0; i-- {
		if rating >= ArenaRanks[i].MinRating {
			return ArenaRanks[i]
		}
	}
	return ArenaRanks[0]
}

// ArenaSeasonGoal 是每月论剑赛季的四档里程碑，只发宗门资源、丹药与灵药，不发游戏币。
type ArenaSeasonGoal struct {
	Id        int    `json:"id"`
	Bit       int    `json:"bit"`
	Kind      string `json:"kind"`
	Target    int    `json:"target"`
	Reward    Cost   `json:"reward"`
	Pill      string `json:"pill,omitempty"`
	PillCount int    `json:"pill_count,omitempty"`
	Rare      string `json:"rare,omitempty"`
	RareCount int    `json:"rare_count,omitempty"`
}

// ArenaSeasonGoals 是月度赛季的四档目标：参战 5 场、胜场 5 场、参战 12 场、赛季峰值 1150+。
var ArenaSeasonGoals = [...]ArenaSeasonGoal{
	{Id: 1, Bit: 1 << 0, Kind: "battles", Target: 5, Reward: Cost{Stone: 300, Rep: 30}},
	{Id: 2, Bit: 1 << 1, Kind: "wins", Target: 5, Reward: Cost{Stone: 500, Herb: 250, Rep: 50}, Pill: PillQi, PillCount: 1},
	{Id: 3, Bit: 1 << 2, Kind: "battles", Target: 12, Reward: Cost{Stone: 800, Ore: 300, Rep: 80}, Pill: PillBreak, PillCount: 1},
	{Id: 4, Bit: 1 << 3, Kind: "peak", Target: 1150, Reward: Cost{Stone: 1200, Rep: 120}, Rare: RareFruit, RareCount: 1},
}

// ArenaSeasonGoalOf 按编号找对应的赛季目标。
func ArenaSeasonGoalOf(id int) (ArenaSeasonGoal, bool) {
	for _, g := range ArenaSeasonGoals {
		if g.Id == id {
			return g, true
		}
	}
	return ArenaSeasonGoal{}, false
}

// ArenaStats 是宗门的论剑战绩，Day 与 DayRuns 记今天挑战了几次，Season* 记本月赛季的进度与已领位图。
type ArenaStats struct {
	Battles       int    `json:"battles"`
	Wins          int    `json:"wins"`
	Day           string `json:"day"`
	DayRuns       int    `json:"day_runs"`
	Season        string `json:"season,omitempty"`
	SeasonBattles int    `json:"season_battles,omitempty"`
	SeasonWins    int    `json:"season_wins,omitempty"`
	SeasonPeak    int    `json:"season_peak,omitempty"`
	SeasonClaimed int    `json:"season_claimed,omitempty"`
}

// ArenaSeasonOfDay 从 YYYY-MM-DD 日期字符串里切出 YYYY-MM 赛季标识。
func ArenaSeasonOfDay(day string) string {
	if !validGameDay(day) {
		return ""
	}
	return day[:7]
}

// 切月时在值副本上生成新赛季，预览和领奖失败均不写入。
func (a ArenaStats) seasonAt(season string, rating int) (ArenaStats, bool) {
	if !validGameDay(season+"-01") || (validGameDay(a.Season+"-01") && season < a.Season) || season < ArenaSeasonOfDay(a.Day) {
		return ArenaStats{}, false
	}
	if a.Season != season {
		a.Season = season
		a.SeasonBattles, a.SeasonWins, a.SeasonPeak, a.SeasonClaimed = 0, 0, 0, 0
	}
	a.SeasonPeak = max(a.SeasonPeak, rating, 0)
	return a, true
}

// RollArenaSeason 在换月时重置赛季战绩与领奖位图，并把当前积分记入本月峰值。
func (s *Sect) RollArenaSeason(season string, rating int) {
	if s == nil {
		return
	}
	if stats, ok := s.Arena.seasonAt(season, rating); ok {
		s.Arena = stats
	}
}

// SeasonGoalProgress 返回该赛季目标当前的进度值。
func (a ArenaStats) SeasonGoalProgress(g ArenaSeasonGoal) int {
	switch g.Kind {
	case "battles":
		return a.SeasonBattles
	case "wins":
		return a.SeasonWins
	case "peak":
		return a.SeasonPeak
	default:
		return 0
	}
}

// SeasonGoalReached 表示是否已达到该赛季目标。
func (a ArenaStats) SeasonGoalReached(g ArenaSeasonGoal) bool {
	return a.SeasonGoalProgress(g) >= g.Target
}

// ArenaSeasonGoalView 是页面展示用的单档赛季里程碑。
type ArenaSeasonGoalView struct {
	Id        int    `json:"id"`
	Kind      string `json:"kind"`
	Target    int    `json:"target"`
	Progress  int    `json:"progress"`
	Reached   bool   `json:"reached"`
	Claimed   bool   `json:"claimed"`
	Reward    Cost   `json:"reward"`
	Pill      string `json:"pill,omitempty"`
	PillCount int    `json:"pill_count,omitempty"`
	Rare      string `json:"rare,omitempty"`
	RareCount int    `json:"rare_count,omitempty"`
}

// ArenaSeasonSummary 是论剑页展示用的当月赛季总览。
type ArenaSeasonSummary struct {
	Season  string                `json:"season"`
	Battles int                   `json:"battles"`
	Wins    int                   `json:"wins"`
	Peak    int                   `json:"peak"`
	Claimed int                   `json:"claimed"`
	Rank    ArenaRank             `json:"rank"`
	Goals   []ArenaSeasonGoalView `json:"goals"`
}

// ArenaSeasonSummary 返回当月赛季只读快照，不改写宗门存档。rating 为玩家当前的论剑积分(未上榜时传 0)。
func (s *Sect) ArenaSeasonSummary(season string, rating int) ArenaSeasonSummary {
	var stats ArenaStats
	if s != nil && s.IsFounded() {
		stats, _ = s.Arena.seasonAt(season, rating)
	}
	goals := make([]ArenaSeasonGoalView, 0, len(ArenaSeasonGoals))
	for _, g := range ArenaSeasonGoals {
		progress := stats.SeasonGoalProgress(g)
		goals = append(goals, ArenaSeasonGoalView{
			Id:        g.Id,
			Kind:      g.Kind,
			Target:    g.Target,
			Progress:  progress,
			Reached:   progress >= g.Target,
			Claimed:   stats.SeasonClaimed&g.Bit != 0,
			Reward:    g.Reward,
			Pill:      g.Pill,
			PillCount: g.PillCount,
			Rare:      g.Rare,
			RareCount: g.RareCount,
		})
	}
	return ArenaSeasonSummary{
		Season:  stats.Season,
		Battles: stats.SeasonBattles,
		Wins:    stats.SeasonWins,
		Peak:    stats.SeasonPeak,
		Claimed: stats.SeasonClaimed,
		Rank:    ArenaRankOf(rating),
		Goals:   goals,
	}
}

// ClaimArenaSeasonGoal 领取当月第 goalId 档论剑赛季奖励：先同步赛季与峰值，再校验达标且未领过，发宗门资源/丹药/灵药(不发游戏币)。
func (s *Sect) ClaimArenaSeasonGoal(goalId int, season string, rating int) ([]Ev, error) {
	if s == nil || !s.IsFounded() {
		return nil, ErrUnavailable
	}
	g, ok := ArenaSeasonGoalOf(goalId)
	if !ok {
		return nil, ErrAction
	}
	stats, valid := s.Arena.seasonAt(season, rating)
	if !valid || !stats.SeasonGoalReached(g) || stats.SeasonClaimed&g.Bit != 0 {
		return nil, ErrUnavailable
	}
	if !s.Res.nonNegative() || g.Reward.cappedByStock(s.Res) != g.Reward ||
		(g.Pill != "" && (s.Pills[g.Pill] < 0 || s.Pills[g.Pill] > math.MaxInt-g.PillCount)) ||
		(g.Rare != "" && (s.Rare[g.Rare] < 0 || s.Rare[g.Rare] > math.MaxInt-g.RareCount)) {
		return nil, ErrItemLimit
	}
	s.Arena = stats
	s.Arena.SeasonClaimed |= g.Bit
	evs := s.gain(g.Reward)
	if g.Pill != "" && g.PillCount > 0 {
		if s.Pills == nil {
			s.Pills = map[string]int{}
		}
		s.Pills[g.Pill] += g.PillCount
		evs = append(evs, Ev{K: "pill", S: g.Pill, N: g.PillCount})
	}
	if g.Rare != "" && g.RareCount > 0 {
		if s.Rare == nil {
			s.Rare = map[string]int{}
		}
		s.Rare[g.Rare] += g.RareCount
		evs = append(evs, Ev{K: "rare", S: g.Rare, N: g.RareCount})
	}
	return evs, nil
}

// ArenaLineup 校验并整理守擂阵容：一到 TeamSize 名宗门里的弟子，不能重复。弟子在不在宗门里不要紧。
func (s *Sect) ArenaLineup(ids []int) ([]int, error) {
	if s == nil || !s.IsFounded() {
		return nil, ErrUnavailable
	}
	if len(ids) < 1 || len(ids) > TeamSize {
		return nil, ErrAction
	}
	for i, id := range ids {
		if s.disciple(id) == nil || slices.Contains(ids[:i], id) {
			return nil, ErrAction
		}
	}
	return slices.Clone(ids), nil
}

// ArenaDefenders 是守擂阵容按宗门现在的实力上场的样子。已经离开宗门的弟子跳过；一个都不剩时返回空。
func (s *Sect) ArenaDefenders(ids []int) []*Fighter {
	if s == nil || !s.IsFounded() {
		return nil
	}
	var fighters []*Fighter
	for i, id := range ids {
		if len(fighters) == TeamSize {
			break
		}
		if slices.Contains(ids[:i], id) {
			continue
		}
		if d := s.disciple(id); d != nil {
			f := s.fighter(d)
			f.Sect = -1
			fighters = append(fighters, f)
		}
	}
	return fighters
}

// ArenaPower 是守擂阵容的总战力。
func ArenaPower(defenders []*Fighter) int {
	sum := 0
	for _, f := range defenders {
		if f != nil && f.Power > 0 {
			sum += stockGain(sum, f.Power)
		}
	}
	return sum
}

// NewArenaBattle 让宗门里的 team 挑战 defenders(守擂宗门的 ArenaDefenders)，带上最多三颗回春丹(调用方从库存里扣掉 Taken 颗)。
func NewArenaBattle(seed uint64, s *Sect, team []int, defenders []*Fighter, now int64) (*Tournament, error) {
	if len(defenders) < 1 || len(defenders) > TeamSize {
		return nil, ErrAction
	}
	if s == nil || !s.IsFounded() || s.clockAhead(now) || s.Pills[PillHeal] < 0 {
		return nil, ErrUnavailable
	}
	for _, f := range defenders {
		if f == nil || f.MaxHp <= 0 || f.Power <= 0 {
			return nil, ErrAction
		}
	}
	fighters, err := s.challengeFighters(team, now)
	if err != nil {
		return nil, err
	}
	t := &Tournament{Version: StateVersion, Rng: Rng{S: seed}, Hall: s.Buildings[BuildingHall], Phase: PhasePick,
		Fighters: fighters, Arena: defenders}
	t.Taken = min(s.Pills[PillHeal], PouchPills)
	t.Pills = t.Taken
	t.nextOpponent()
	return t, nil
}

// ArenaReward 是一场论剑给宗门的声望与灵石：每打败一名守擂弟子 4 声望、20×主殿等级灵石，全部打败另加 8 声望。
func ArenaReward(t *Tournament, hall int) Cost {
	if t == nil || len(t.Arena) < 1 || len(t.Arena) > TeamSize || t.Wins < 0 || t.Wins > len(t.Arena) || hall < 1 || hall > MaxBuildingLevel {
		return Cost{}
	}
	reward := Cost{Stone: 20 * hall * t.Wins, Rep: 4 * t.Wins}
	if t.Champion() {
		reward.Rep += 8
	}
	return reward
}

// RecordArena 把论剑的结果记进宗门：放回没用完的回春丹，记战绩与本月赛季场次，今天前 ArenaDailyRuns 次论剑发声望与灵石，返回发了多少。
func (s *Sect) RecordArena(t *Tournament, day string, now int64) Cost {
	if s == nil || !s.IsFounded() || !s.Res.nonNegative() || s.clockAhead(now) || t == nil || len(t.Arena) < 1 || len(t.Arena) > TeamSize ||
		t.Wins < 0 || t.Wins > len(t.Arena) || t.Pills < 0 || t.Pills > t.Taken || t.Taken > PouchPills || s.Pills[PillHeal] < 0 ||
		(validGameDay(s.Arena.Day) && day < s.Arena.Day) || (day == s.Arena.Day && s.Arena.DayRuns < 0) {
		return Cost{}
	}
	stats, ok := s.Arena.seasonAt(ArenaSeasonOfDay(day), 0)
	if !ok {
		return Cost{}
	}
	if t.Pills > 0 {
		if s.Pills == nil {
			s.Pills = map[string]int{}
		}
		s.Pills[PillHeal] += stockGain(s.Pills[PillHeal], t.Pills)
	}
	s.Arena = stats
	if s.Arena.Day != day {
		s.Arena.Day, s.Arena.DayRuns = day, 0
	}
	s.Arena.Battles += stockGain(s.Arena.Battles, 1)
	s.Arena.SeasonBattles += stockGain(s.Arena.SeasonBattles, 1)
	if t.Champion() {
		s.Arena.Wins += stockGain(s.Arena.Wins, 1)
		s.Arena.SeasonWins += stockGain(s.Arena.SeasonWins, 1)
	}
	var reward Cost
	if s.Arena.DayRuns < ArenaDailyRuns {
		reward = ArenaReward(t, s.Buildings[BuildingHall]).cappedByStock(s.Res)
		s.gain(reward)
	}
	s.Arena.DayRuns += stockGain(s.Arena.DayRuns, 1)
	n := 0
	if t.Champion() {
		n = 1
	}
	s.record(now, []Ev{{K: "arena", N: n}})
	return reward
}
