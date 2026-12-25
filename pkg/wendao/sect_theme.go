package wendao

import "slices"

const (
	SectThemeBamboo    = "bamboo"
	SectThemeCrimson   = "crimson"
	SectThemeFrost     = "frost"
	SectThemeStarlight = "starlight"
)

// SectThemeSpec 只定义庭院的解锁条件，不提供修炼、战力或产出加成。
type SectThemeSpec struct {
	Key     string `json:"key"`
	MinHall int    `json:"min_hall"`
	Cost    Cost   `json:"cost"`
}

var sectThemeCatalog = []SectThemeSpec{
	{Key: SectThemeBamboo, MinHall: 1},
	{Key: SectThemeCrimson, MinHall: 2, Cost: Cost{Stone: 1200, Rep: 120}},
	{Key: SectThemeFrost, MinHall: 4, Cost: Cost{Stone: 2600, Rep: 280}},
	{Key: SectThemeStarlight, MinHall: 6, Cost: Cost{Stone: 4800, Rep: 520}},
}

type SectThemeView struct {
	Active   string          `json:"active"`
	Unlocked []string        `json:"unlocked"`
	Catalog  []SectThemeSpec `json:"catalog"`
}

func (s *Sect) ownsSectTheme(spec SectThemeSpec) bool {
	return spec.Key == SectThemeBamboo || slices.Contains(s.Themes, spec.Key)
}

// SectThemeView 按图录顺序展示已解锁的景致，忽略重复或未知的存档项。
func (s *Sect) SectThemeView() SectThemeView {
	v := SectThemeView{
		Active:   SectThemeBamboo,
		Unlocked: make([]string, 0, len(sectThemeCatalog)),
		Catalog:  slices.Clone(sectThemeCatalog),
	}
	for _, spec := range sectThemeCatalog {
		if !s.ownsSectTheme(spec) {
			continue
		}
		v.Unlocked = append(v.Unlocked, spec.Key)
		if s.Theme == spec.Key {
			v.Active = spec.Key
		}
	}
	return v
}

func (s *Sect) applySectTheme(a Action) ([]Ev, error) {
	i := slices.IndexFunc(sectThemeCatalog, func(spec SectThemeSpec) bool { return spec.Key == a.Key })
	if i < 0 {
		return nil, ErrAction
	}
	spec := sectThemeCatalog[i]
	if a.Type == "set_sect_theme" {
		if !s.ownsSectTheme(spec) {
			return nil, ErrUnavailable
		}
		s.Theme = spec.Key
		if spec.Key == SectThemeBamboo {
			s.Theme = ""
		}
		return []Ev{{K: "sect_theme_set", S: spec.Key}}, nil
	}

	if s.ownsSectTheme(spec) || s.Buildings[BuildingHall] < spec.MinHall {
		return nil, ErrUnavailable
	}
	if err := s.pay(spec.Cost); err != nil {
		return nil, err
	}
	s.Themes = append(s.Themes, spec.Key)
	return append(spentEvs(spec.Cost), Ev{K: "sect_theme_unlock", S: spec.Key}), nil
}
