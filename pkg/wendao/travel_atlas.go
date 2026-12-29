package wendao

import "math/bits"

// 地域与 Regions 同序，每行三件风物的顺序就是存档位序。归墟海前篇也属归墟海，
// 不能按 gx_warden 的章节号把线索发给九幽。
var travelAtlasRoutes = [len(Regions)]struct {
	boss   string
	curios [3]string
}{
	{"c1_boss", [3]string{"pine", "lamp", "maple"}},
	{"c2_boss", [3]string{"ember", "sand", "shard"}},
	{"c3_drake", [3]string{"frost", "scale", "echo"}},
	{"c4_boss", [3]string{"bell", "leaf", "silk"}},
	{"c5_boss", [3]string{"wick", "ink", "ferry"}},
	{"gx_warden", [3]string{"shell", "lens", "star"}},
}

const (
	atlasCurios = 0b0111
	atlasSeal   = 0b1000
)

type TravelCurioView struct {
	Id        string `json:"id"`
	Found     bool   `json:"found"`
	SourceKey string `json:"source_key"`
	NameKey   string `json:"name_key,omitempty"`
	StoryKey  string `json:"story_key,omitempty"`
}

type TravelAtlasRegion struct {
	Region    int                `json:"region"`
	Id        string             `json:"id"`
	Curios    [3]TravelCurioView `json:"curios"`
	Found     int                `json:"found"`
	Claimable bool               `json:"claimable"`
	Claimed   bool               `json:"claimed"`
	Exp       float64            `json:"exp"`
	Stone     int                `json:"stone"`
}

type TravelAtlasView struct {
	Found     int                             `json:"found"`
	Total     int                             `json:"total"`
	Claimable int                             `json:"claimable"`
	Regions   [len(Regions)]TravelAtlasRegion `json:"regions"`
}

// 第 23 版没有累计游历次数。按本区首领通关或至少两份归来收据补首件，
// 只补空白地域，不把自然发现的非首件误当作缺失，也不自动领奖。
func (sv *Save) restoreTravelAtlas() {
	h := sv.Hero
	var trips [len(Regions)]int
	for _, receipt := range sv.Receipts {
		if loot := receipt.TravelLoot; loot != nil && loot.Region >= 0 && loot.Region < len(trips) {
			trips[loot.Region]++
		}
	}
	for region, route := range travelAtlasRoutes {
		if (h.AtlasMask>>(4*region))&atlasCurios != 0 {
			continue
		}
		if (h.cleared(route.boss) > 0 || trips[region] >= 2) && h.TravelReached(region) {
			h.AtlasMask |= 1 << (4 * region)
		}
	}
}

// 同一行程早领、迟领或重试都抽中同一件。独立种子不消耗宗门随机序列。
func (sv *Save) discoverTravelCurio(t *Travel) {
	if t.Region < 0 || t.Region >= len(Regions) {
		return
	}
	shift := 4 * t.Region
	missing := atlasCurios &^ (sv.Hero.AtlasMask >> shift)
	if missing == 0 {
		return
	}
	rng := Rng{S: uint64(sv.Sect.Created)<<32 ^ uint64(t.Started)<<3 ^ uint64(t.Region)}
	for range rng.Intn(bits.OnesCount32(missing)) {
		missing &= missing - 1
	}
	sv.Hero.AtlasMask |= 1 << (shift + bits.TrailingZeros32(missing))
}

func (h *Hero) canClaimTravelAtlas(region int) bool {
	if region < 0 || region >= len(Regions) || !h.validCultivation() {
		return false
	}
	mask := h.AtlasMask >> (4 * region)
	return mask&atlasCurios == atlasCurios && mask&atlasSeal == 0 && h.TravelReached(region)
}

// 半小时基础修行奖励，灵气直接计入修为。预览与领印共用容量限制。
func (h *Hero) travelAtlasReward(s *Sect, region int) (exp float64, stone int) {
	if !h.validCultivation() {
		return 0, 0
	}
	exp = min(h.expCapacity(), heroExpPerHour*float64(int(1)<<region)/2)
	stone = stockGain(s.Res.Stone, 60*(region+1))
	return exp, stone
}

func (h *Hero) atlasRegion(s *Sect, region int) TravelAtlasRegion {
	mask := h.AtlasMask >> (4 * region)
	r := TravelAtlasRegion{
		Region: region, Id: Regions[region].Id,
		Found: bits.OnesCount32(mask & atlasCurios), Claimed: mask&atlasSeal != 0,
		Claimable: h.canClaimTravelAtlas(region),
	}
	r.Exp, r.Stone = h.travelAtlasReward(s, region)
	for i, id := range travelAtlasRoutes[region].curios {
		key := "wendao.atlas." + id
		c := TravelCurioView{Id: id, Found: mask&(1<<i) != 0, SourceKey: key + ".source"}
		if c.Found {
			c.NameKey, c.StoryKey = key+".name", key+".story"
		}
		r.Curios[i] = c
	}
	return r
}

// TravelAtlasView 只在全量游历和领奖响应中展开。未发现的风物只显示出处线索。
func (sv *Save) TravelAtlasView() *TravelAtlasView {
	if sv.Hero == nil || sv.Sect == nil {
		return nil
	}
	v := &TravelAtlasView{}
	for region := range Regions {
		r := sv.Hero.atlasRegion(sv.Sect, region)
		v.Regions[region] = r
		v.Found += r.Found
		v.Total += len(r.Curios)
		if r.Claimable {
			v.Claimable++
		}
	}
	return v
}

// HeroApply 已在切日前校验资格，结清闭关之后才计算实际可领的灵气。
func (h *Hero) claimTravelAtlas(s *Sect, region int) []Ev {
	exp, stone := h.travelAtlasReward(s, region)
	h.AtlasMask |= atlasSeal << (4 * region)
	evs := h.addExp(exp)
	s.gain(Cost{Stone: stone})
	return append(evs, Ev{K: "atlas_claim", S: Regions[region].Id, Exp: exp, Stone: stone})
}
