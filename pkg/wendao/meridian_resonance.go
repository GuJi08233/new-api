package wendao

import "slices"

// MeridianResonanceBonus 是周天经脉共鸣对洞府修行路径的百分比加成。
// 它只从 Hero.Meridians 推导，不会写入存档，也不会参与九幽秘境斗法。
type MeridianResonanceBonus struct {
	CultivatePct int `json:"cultivate_pct,omitempty"`
	TravelPct    int `json:"travel_pct,omitempty"`
	FeedExpPct   int `json:"feed_exp_pct,omitempty"`
	BasinPct     int `json:"basin_pct,omitempty"`
}

const (
	MeridianResonanceRendu      = "rendu"
	MeridianResonanceChongdai   = "chongdai"
	MeridianResonanceYinyang    = "yinyang"
	MeridianResonanceGrandCycle = "grand_cycle"

	MeridianResonanceStateLocked  = "locked"
	MeridianResonanceStateNascent = "nascent"
	MeridianResonanceStateGrand   = "grand"
)

// MeridianResonanceSet 是一套共鸣当前的派生进度。Progress 是组成经脉的最低重数，
// 因而一条经脉落后时不会提前点亮套装效果。
type MeridianResonanceSet struct {
	Id       string                 `json:"id"`
	Unlocked bool                   `json:"unlocked"`
	Progress int                    `json:"progress"`
	Target   int                    `json:"target"`
	Stage    int                    `json:"stage"`
	State    string                 `json:"state"`
	Required []string               `json:"required"`
	Bonus    MeridianResonanceBonus `json:"bonus"`
	Master   bool                   `json:"master,omitempty"`
	Summary  string                 `json:"summary,omitempty"`
}

// MeridianResonance 是 HeroView 中的周天经脉共鸣图谱。所有字段均由已有八脉等级
// 即时计算，散功、旧存档和新存档都不需要额外字段。
type MeridianResonance struct {
	Sets        []MeridianResonanceSet `json:"sets"`
	Summary     MeridianResonanceBonus `json:"summary"`
	TotalLevel  int                    `json:"total_level"`
	MaxLevel    int                    `json:"max_level"`
	TotalLevels int                    `json:"total_levels"`
	MaxLevels   int                    `json:"max_levels"`
	Master      bool                   `json:"master"`
}

// MeridianResonanceView is an explicit alias for callers following the naming
// convention of the other derived HeroView sections.
type MeridianResonanceView = MeridianResonance

// MeridianResonanceRule 是一套共鸣的静态定义，供规则接口与前端展示。
type MeridianResonanceRule struct {
	Id       string                 `json:"id"`
	Required []string               `json:"required"`
	Target   int                    `json:"target"`
	Nascent  MeridianResonanceBonus `json:"nascent"`
	Grand    MeridianResonanceBonus `json:"grand"`
	Summary  string                 `json:"summary,omitempty"`
}

// MeridianResonanceRules 是周天经脉共鸣的静态规则。
type MeridianResonanceRules struct {
	Target int                     `json:"target"`
	Rules  []MeridianResonanceRule `json:"rules"`
}

var meridianResonanceRules = []MeridianResonanceRule{
	{
		Id: MeridianResonanceRendu, Required: []string{MeridianRen, MeridianDu}, Target: MaxMeridianLevel,
		Nascent: MeridianResonanceBonus{CultivatePct: 5}, Grand: MeridianResonanceBonus{CultivatePct: 10},
		Summary: "任督相接，洞府吐纳更稳",
	},
	{
		Id: MeridianResonanceChongdai, Required: []string{MeridianChong, MeridianDai}, Target: MaxMeridianLevel,
		Nascent: MeridianResonanceBonus{TravelPct: 5}, Grand: MeridianResonanceBonus{TravelPct: 10},
		Summary: "冲带环抱，游历灵石更丰",
	},
	{
		Id: MeridianResonanceYinyang, Required: []string{MeridianYangqiao, MeridianYinqiao}, Target: MaxMeridianLevel,
		Nascent: MeridianResonanceBonus{FeedExpPct: 5, BasinPct: 5}, Grand: MeridianResonanceBonus{FeedExpPct: 10, BasinPct: 10},
		Summary: "阴阳相济，灵兽与灵韵同养",
	},
	{
		Id:       MeridianResonanceGrandCycle,
		Required: append([]string(nil), meridianResonanceAllMeridians...), Target: MaxMeridianLevel,
		Nascent: MeridianResonanceBonus{CultivatePct: 5}, Grand: MeridianResonanceBonus{CultivatePct: 10},
		Summary: "奇经俱通，周天宗师印记",
	},
}

var meridianResonanceAllMeridians = []string{
	MeridianRen, MeridianDu, MeridianChong, MeridianDai,
	MeridianYangqiao, MeridianYinqiao, MeridianYangwei, MeridianYinwei,
}

// MeridianResonanceRulesOf 返回共鸣规则的副本，防止调用方修改全局规则。
func MeridianResonanceRulesOf() MeridianResonanceRules {
	rules := make([]MeridianResonanceRule, 0, len(meridianResonanceRules))
	for _, rule := range meridianResonanceRules {
		rule.Required = slices.Clone(rule.Required)
		rules = append(rules, rule)
	}
	return MeridianResonanceRules{Target: MaxMeridianLevel, Rules: rules}
}

func meridianResonanceProgress(h *Hero, required []string) int {
	progress := MaxMeridianLevel
	for _, id := range required {
		progress = min(progress, h.MeridianLevel(id))
	}
	return progress
}

func meridianResonanceBonus(rule MeridianResonanceRule, progress int) (int, MeridianResonanceBonus) {
	switch {
	case progress >= rule.Target:
		return 2, rule.Grand
	case progress >= 1:
		return 1, rule.Nascent
	default:
		return 0, MeridianResonanceBonus{}
	}
}

// 结算与图谱共用同一套判定。按地域计算收益时只求和，避免反复复制整张图谱。
func (h *Hero) meridianResonance(details bool) MeridianResonance {
	var view MeridianResonance
	if details {
		view.Sets = make([]MeridianResonanceSet, 0, len(meridianResonanceRules))
		view.MaxLevel = len(MeridianSpecs) * MaxMeridianLevel
		view.TotalLevel = h.MeridianTotalLevels()
		view.TotalLevels, view.MaxLevels = view.TotalLevel, view.MaxLevel
	} else if h == nil || len(h.Meridians) < 2 {
		return view
	}
	for _, rule := range meridianResonanceRules {
		progress := meridianResonanceProgress(h, rule.Required)
		stage, bonus := meridianResonanceBonus(rule, progress)
		view.Summary.CultivatePct += bonus.CultivatePct
		view.Summary.TravelPct += bonus.TravelPct
		view.Summary.FeedExpPct += bonus.FeedExpPct
		view.Summary.BasinPct += bonus.BasinPct
		if !details {
			continue
		}
		set := MeridianResonanceSet{
			Id: rule.Id, Unlocked: stage > 0, Progress: progress, Target: rule.Target,
			Stage: stage, State: MeridianResonanceStateLocked, Required: slices.Clone(rule.Required),
			Bonus: bonus, Summary: rule.Summary,
		}
		if stage == 1 {
			set.State = MeridianResonanceStateNascent
		} else if stage == 2 {
			set.State = MeridianResonanceStateGrand
			set.Master = rule.Id == MeridianResonanceGrandCycle
		}
		view.Sets = append(view.Sets, set)
		if set.Master {
			view.Master = true
		}
	}
	return view
}

// MeridianResonanceView 返回实时周天图谱。nil Hero 也返回结构完整的空图。
func (h *Hero) MeridianResonanceView() MeridianResonance {
	return h.meridianResonance(true)
}

// MeridianResonance 返回主角当前的周天经脉共鸣图谱。
func (h *Hero) MeridianResonance() MeridianResonance {
	return h.MeridianResonanceView()
}

// MeridianResonanceBonus 返回共鸣汇总加成，便于闭关、游历和洞府养成路径复用。
func (h *Hero) MeridianResonanceBonus() MeridianResonanceBonus {
	return h.meridianResonance(false).Summary
}
