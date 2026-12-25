package wendao

// TransmogState 只在首次解锁非默认外观时落盘。空装备标识代表青霜剑影。
type TransmogState struct {
	Mask     uint8  `json:"mask,omitempty"`
	Equipped string `json:"equipped,omitempty"`
}

type AffixFamilyView struct {
	Stat  string `json:"stat"`
	Count int    `json:"count"`
	Rare  bool   `json:"rare,omitempty"`
}

// AffixCodexView 只反映现有法器，洗练、熔炼后重新计算，不影响已解锁外观。
type AffixCodexView struct {
	Families     []AffixFamilyView   `json:"families"`
	Qualities    [EquipQualities]int `json:"qualities"`
	FamilyCount  int                 `json:"family_count"`
	RareCount    int                 `json:"rare_count"`
	QualityCount int                 `json:"quality_count"`
}

// AffixCodexView 按词条池展示副词条族，有限定最低品质的为稀有族。
// 穿戴槽位引用行囊编号，遍历一次行囊即含穿戴。
func (h *Hero) AffixCodexView() AffixCodexView {
	c := AffixCodexView{Families: make([]AffixFamilyView, len(gearAffixPool))}
	for i, spec := range gearAffixPool {
		c.Families[i] = AffixFamilyView{Stat: spec.stat, Rare: spec.minQual > 0}
	}
	for _, g := range h.GearBag {
		if g == nil || g.Quality < 0 || g.Quality >= EquipQualities {
			continue
		}
		if c.Qualities[g.Quality] == 0 {
			c.QualityCount++
		}
		c.Qualities[g.Quality]++
		for i, spec := range gearAffixPool {
			if !g.hasRolledAffix(spec) {
				continue
			}
			family := &c.Families[i]
			if family.Count == 0 {
				c.FamilyCount++
				c.RareCount += boolInt(family.Rare)
			}
			family.Count++
		}
	}
	return c
}

type TransmogSkinView struct {
	ID       string `json:"id"`
	Unlocked bool   `json:"unlocked"`
	Progress int    `json:"progress"`
	Target   int    `json:"target"`
	Stone    int    `json:"stone"`
}

type TransmogView struct {
	Equipped string             `json:"equipped"`
	Skins    []TransmogSkinView `json:"skins"`
}

const defaultTransmog = "azure_frost"

type transmogSpec struct {
	id       string
	bit      uint8
	target   int
	stone    int
	progress func(*Hero, AffixCodexView) int
}

// 位值是存档协议，与展示顺序无关。NextGear 累计锻造和掉落入袋的件数，熔炼不回退。
var transmogSkins = [...]transmogSpec{
	{id: defaultTransmog},
	{id: "crimson_flame", bit: 1, target: 5, stone: 60,
		progress: func(h *Hero, _ AffixCodexView) int { return h.NextGear }},
	{id: "violet_thunder", bit: 2, target: 6, stone: 90,
		progress: func(_ *Hero, c AffixCodexView) int { return c.FamilyCount }},
	{id: "abyss_mist", bit: 4, target: 2, stone: 120,
		progress: func(_ *Hero, c AffixCodexView) int { return c.RareCount }},
	{id: "jade_bamboo", bit: 8, target: 4, stone: 100,
		progress: func(_ *Hero, c AffixCodexView) int { return c.QualityCount }},
	{id: "star_river", bit: 16, target: 1, stone: 180,
		progress: func(h *Hero, c AffixCodexView) int {
			achieved := h.Achieves["c_forge_immortal"] > 0 || h.Achieves["gear_ascend"] > 0
			return boolInt(c.Qualities[4] > 0 || h.AscendedGears > 0 || achieved)
		}},
}

func transmogByID(id string) *transmogSpec {
	for i := range transmogSkins {
		if transmogSkins[i].id == id {
			return &transmogSkins[i]
		}
	}
	return nil
}

func (skin transmogSpec) unlocked(state *TransmogState) bool {
	return skin.bit == 0 || (state != nil && state.Mask&skin.bit != 0)
}

func (h *Hero) activeTransmog() string {
	if h.Transmog != nil {
		skin := transmogByID(h.Transmog.Equipped)
		if skin != nil && skin.unlocked(h.Transmog) {
			return skin.id
		}
	}
	return defaultTransmog
}

func (skin transmogSpec) view(h *Hero, codex AffixCodexView) TransmogSkinView {
	v := TransmogSkinView{ID: skin.id, Unlocked: skin.unlocked(h.Transmog), Target: skin.target}
	if skin.progress != nil {
		v.Progress = min(max(skin.progress(h, codex), 0), skin.target)
	}
	if !v.Unlocked && v.Progress < v.Target {
		v.Stone = skin.stone
	}
	return v
}

func (h *Hero) transmogView(codex AffixCodexView) TransmogView {
	v := TransmogView{Equipped: h.activeTransmog(), Skins: make([]TransmogSkinView, 0, len(transmogSkins))}
	for _, skin := range transmogSkins {
		v.Skins = append(v.Skins, skin.view(h, codex))
	}
	return v
}

func (h *Hero) applyTransmog(s *Sect, a HeroAction) ([]Ev, error) {
	skin := transmogByID(a.Item)
	if skin == nil {
		return nil, ErrAction
	}
	if a.Type == "transmog_equip" {
		if !skin.unlocked(h.Transmog) {
			return nil, ErrUnavailable
		}
		if h.Transmog == nil {
			return nil, nil // 旧档重复穿戴默认外观，无需创建状态。
		}
		h.Transmog.Equipped = skin.id
		if skin.id == defaultTransmog {
			h.Transmog.Equipped = ""
		}
		return nil, nil
	}
	if skin.unlocked(h.Transmog) {
		return nil, ErrUnavailable
	}
	if a.Option != "" && a.Option != "stone" {
		return nil, ErrAction
	}
	// 免费领取时若另一页已熔炼或洗练，不能把过期的免费请求变成扣款。
	price := skin.view(h, h.AffixCodexView()).Stone
	if price > 0 && a.Option != "stone" {
		return nil, ErrStaleState
	}
	cost := Cost{Stone: price}
	if err := s.pay(cost); err != nil {
		return nil, err
	}
	if h.Transmog == nil {
		h.Transmog = &TransmogState{}
	}
	h.Transmog.Mask |= skin.bit
	return spentEvs(cost), nil
}
