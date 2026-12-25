package wendao

import "slices"

// 仙府洞天：洞府 5 套水墨画境主题。青岚幽谷为默认免费洞天，其余 4 套按境界与修仙资源/器魂解锁（零游戏币）。
// 洞天灵韵：每解锁 1 套非默认主题，洞府「灵脉聚宝盆」每小时产率永久 +3%（解锁全部 4 套额外主题最高 +12%）。

const (
	CaveThemeQinglan = "qinglan" // 青岚幽谷（默认免费）
	CaveThemeChixia  = "chixia"  // 赤霞丹峰（筑基）
	CaveThemeBeiming = "beiming" // 北冥雪阁（金丹）
	CaveThemeWanyao  = "wanyao"  // 万妖灵林（元婴）
	CaveThemeGuixu   = "guixu"   // 归墟星殿（化神）

	// CaveThemeBasinBonusPct 是每解锁 1 个非默认洞天主题为灵脉聚宝盆提供的每小时产率加成(%)。
	CaveThemeBasinBonusPct = 3
)

// CaveThemeSpec 是一套洞府「仙府洞天」主题的静态规则。
type CaveThemeSpec struct {
	Key      string `json:"key"`
	MinRealm int    `json:"min_realm"`
	Cost     Cost   `json:"cost"`
	Essence  int    `json:"essence,omitempty"`
	Default  bool   `json:"default,omitempty"`
}

// CaveThemeSpecs 是全部 5 套洞天主题，按页面展示与境界顺序排列。
var CaveThemeSpecs = []CaveThemeSpec{
	{Key: CaveThemeQinglan, MinRealm: 0, Default: true},
	{Key: CaveThemeChixia, MinRealm: 1, Cost: Cost{Stone: 300, Herb: 150}},
	{Key: CaveThemeBeiming, MinRealm: 2, Cost: Cost{Stone: 500, Ore: 250}},
	{Key: CaveThemeWanyao, MinRealm: 3, Cost: Cost{Stone: 700, Herb: 350}},
	{Key: CaveThemeGuixu, MinRealm: 4, Cost: Cost{Stone: 1000}, Essence: 50},
}

func caveThemeSpec(key string) (CaveThemeSpec, bool) {
	idx := slices.IndexFunc(CaveThemeSpecs, func(spec CaveThemeSpec) bool {
		return spec.Key == key
	})
	if idx < 0 {
		return CaveThemeSpec{}, false
	}
	return CaveThemeSpecs[idx], true
}

// CaveThemeView 是主角洞天主题与「洞天灵韵」聚宝盆加成的当前视图。
type CaveThemeView struct {
	Active        string   `json:"active"`
	Unlocked      []string `json:"unlocked"`
	UnlockedCount int      `json:"unlocked_count"`
	TotalCount    int      `json:"total_count"`
	BasinBonusPct int      `json:"basin_bonus_pct"`
}

// CaveThemeRules 是洞天主题的静态规则，供前端展示门槛、消耗与聚宝盆加成。
type CaveThemeRules struct {
	Default       string          `json:"default"`
	BonusPerTheme int             `json:"bonus_per_theme"`
	MaxBonusPct   int             `json:"max_bonus_pct"`
	Themes        []CaveThemeSpec `json:"themes"`
}

// CaveThemeRulesOf 返回全部洞天主题规则。
func CaveThemeRulesOf() CaveThemeRules {
	extra := 0
	for _, spec := range CaveThemeSpecs {
		if !spec.Default {
			extra++
		}
	}
	return CaveThemeRules{
		Default:       CaveThemeQinglan,
		BonusPerTheme: CaveThemeBasinBonusPct,
		MaxBonusPct:   extra * CaveThemeBasinBonusPct,
		Themes:        slices.Clone(CaveThemeSpecs),
	}
}

// HasCaveTheme 返回主角是否已拥有指定洞天主题（默认主题青岚幽谷始终已解锁）。
func (h *Hero) HasCaveTheme(key string) bool {
	if h == nil {
		return false
	}
	spec, ok := caveThemeSpec(key)
	if !ok {
		return false
	}
	if spec.Default {
		return true
	}
	return slices.Contains(h.CaveThemes, key)
}

// ActiveCaveTheme 返回主角当前启用的洞天主题；若未设置或无效则回退为青岚幽谷。
func (h *Hero) ActiveCaveTheme() string {
	if h != nil && h.CaveTheme != "" && h.HasCaveTheme(h.CaveTheme) {
		return h.CaveTheme
	}
	return CaveThemeQinglan
}

// UnlockedCaveThemes 按规则顺序返回主角已解锁的全部洞天主题（含默认免费主题青岚幽谷）。
func (h *Hero) UnlockedCaveThemes() []string {
	if h == nil {
		return []string{}
	}
	unlocked := make([]string, 0, len(CaveThemeSpecs))
	for _, spec := range CaveThemeSpecs {
		if spec.Default || slices.Contains(h.CaveThemes, spec.Key) {
			unlocked = append(unlocked, spec.Key)
		}
	}
	return unlocked
}

// UnlockedCaveThemeCount 返回主角已解锁的洞天主题总数（含默认主题青岚幽谷，范围 1..5；h 为 nil 时返回 0）。
func (h *Hero) UnlockedCaveThemeCount() int {
	if h == nil {
		return 0
	}
	return len(h.UnlockedCaveThemes())
}

// CaveThemeBonusPct 返回洞天灵韵为灵脉聚宝盆提供的每小时产率加成(%)：每解锁 1 个非默认主题 +3%，最高 +12%。
func (h *Hero) CaveThemeBonusPct() int {
	if h == nil {
		return 0
	}
	extra := 0
	for _, spec := range CaveThemeSpecs {
		if !spec.Default && slices.Contains(h.CaveThemes, spec.Key) {
			extra++
		}
	}
	return extra * CaveThemeBasinBonusPct
}

// CaveThemeView 返回主角当前洞天主题与聚宝盆被动加成视图。
func (h *Hero) CaveThemeView() CaveThemeView {
	unlocked := h.UnlockedCaveThemes()
	return CaveThemeView{
		Active:        h.ActiveCaveTheme(),
		Unlocked:      unlocked,
		UnlockedCount: len(unlocked),
		TotalCount:    len(CaveThemeSpecs),
		BasinBonusPct: h.CaveThemeBonusPct(),
	}
}

// unlockCaveTheme 解锁一套非默认洞天主题：需达到境界门槛并消耗对应修仙资源/器魂（零游戏币）。
func (h *Hero) unlockCaveTheme(s *Sect, key string) ([]Ev, error) {
	if h == nil || s == nil {
		return nil, ErrUnavailable
	}
	spec, ok := caveThemeSpec(key)
	if !ok {
		return nil, ErrAction
	}
	if spec.Default || h.HasCaveTheme(key) {
		return nil, ErrUnavailable
	}
	if h.Realm < spec.MinRealm {
		return nil, ErrUnavailable
	}
	if spec.Essence > 0 && h.Essence < spec.Essence {
		return nil, ErrCost
	}
	if err := s.pay(spec.Cost); err != nil {
		return nil, err
	}
	if spec.Essence > 0 {
		h.Essence -= spec.Essence
	}
	h.CaveThemes = append(h.CaveThemes, key)
	evs := spentEvs(spec.Cost)
	if spec.Essence > 0 {
		evs = append(evs, Ev{K: "hero_essence", N: -spec.Essence})
	}
	evs = append(evs, Ev{K: "cave_theme_unlock", S: key, N: h.CaveThemeBonusPct()})
	return evs, nil
}

// setCaveTheme 切换洞府当前展示的洞天主题（必须已解锁）。
func (h *Hero) setCaveTheme(key string) ([]Ev, error) {
	if h == nil {
		return nil, ErrUnavailable
	}
	if _, ok := caveThemeSpec(key); !ok {
		return nil, ErrAction
	}
	if !h.HasCaveTheme(key) {
		return nil, ErrUnavailable
	}
	h.CaveTheme = key
	return []Ev{{K: "cave_theme_set", S: key}}, nil
}
