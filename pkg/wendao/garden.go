package wendao

import (
	"maps"
	"math"
	"slices"
	"time"
)

// 宗门灵田：灵田建筑之外，掌门亲手打理的几块灵田。种下灵种，过几个小时收获灵草、玄铁、丹药或灵药；灵药是丹房几张
// 新丹方的材料，也能在坊市里卖给别的掌门。道友可以来帮忙浇灌(作物长得更快、更容易丰收)，熟了很久没收的灵田会被
// 顺手摘走一点(只有灵草、玄铁这样的大宗作物，灵药摘不走)。灵田不发游戏币。

const (
	// MaxPlots 是灵田最多几块：开局两块，灵田建筑每两级多一块。
	MaxPlots = 7
	// MaxWaters 是一茬作物最多被几位道友浇灌，每次缩短 waterCut 的生长时间、丰收几率多 waterBumper 个百分点。
	MaxWaters   = 3
	waterCut    = 0.1
	waterBumper = 5
	// bumperBase 是收获时丰收(收成翻倍、灵药多一份)的基础几率(%)。
	bumperBase = 10
	// MaxPicks 是一块熟了的灵田最多被摘几次，每次摘走收成的 pickShare；熟了 PickGrace 秒之后还没收才能摘。
	MaxPicks  = 2
	pickShare = 0.1
	PickGrace = 30 * 60
	// GardenWaterDaily 与 GardenPickDaily 是每位掌门每天最多帮几次浇灌、摘几次。
	GardenWaterDaily = 10
	GardenPickDaily  = 5
	// maxGardenLog 是灵田来访记录保留几条。
	maxGardenLog = 12
	// fieldYieldPerLevel 是灵田建筑每高一级，作物里的灵草、玄铁多几成。
	fieldYieldPerLevel = 0.1
)

// WaterReward 是帮道友浇灌一次得到的谢礼。
var WaterReward = Cost{Stone: 30, Rep: 1}

// 灵药：灵田种出来的稀罕材料，存在宗门的 Rare 里。
const (
	RareFruit   = "zhuguo"  // 朱果：炼培元丹
	RareLingzhi = "lingzhi" // 九叶灵芝：另一种破境丹的丹方
	RareLotus   = "lotus"   // 七彩莲：另一种洗髓丹的丹方
)

// RareKeys 是全部灵药，按页面上的顺序。
var RareKeys = []string{RareFruit, RareLingzhi, RareLotus}

// CropSpec 是一种灵种：灵田建筑几级解锁、长多久、种子花多少，收获什么。Yield 是灵草、玄铁(按灵田等级加成)，Pill 与
// Rare 是收获的丹药或灵药，N 是几份。
type CropSpec struct {
	Key     string `json:"key"`
	Field   int    `json:"field"`
	Seconds int64  `json:"seconds"`
	Seed    Cost   `json:"seed"`
	Yield   Cost   `json:"yield"`
	Pill    string `json:"pill,omitempty"`
	Rare    string `json:"rare,omitempty"`
	N       int    `json:"n,omitempty"`
}

// Crops 是全部灵种，按解锁顺序。
var Crops = []CropSpec{
	{Key: "qingcao", Field: 1, Seconds: 60 * 60, Seed: Cost{Stone: 10}, Yield: Cost{Herb: 60}},
	{Key: "xueshen", Field: 2, Seconds: 2 * 60 * 60, Seed: Cost{Stone: 30, Herb: 20}, Pill: PillHeal, N: 2},
	{Key: "tieteng", Field: 3, Seconds: 3 * 60 * 60, Seed: Cost{Stone: 60}, Yield: Cost{Ore: 90}},
	{Key: RareFruit, Field: 4, Seconds: 6 * 60 * 60, Seed: Cost{Stone: 80, Herb: 40}, Rare: RareFruit, N: 2},
	{Key: RareLingzhi, Field: 5, Seconds: 8 * 60 * 60, Seed: Cost{Stone: 150, Herb: 80, Ore: 20}, Rare: RareLingzhi, N: 1},
	{Key: RareLotus, Field: 7, Seconds: 12 * 60 * 60, Seed: Cost{Stone: 400, Herb: 200, Ore: 80}, Rare: RareLotus, N: 1},
}

// CropOf 返回一种灵种，不认识时 ok 为 false。
func CropOf(key string) (CropSpec, bool) {
	index := slices.IndexFunc(Crops, func(c CropSpec) bool { return c.Key == key })
	if index < 0 {
		return CropSpec{}, false
	}
	return Crops[index], true
}

// Plot 是一块灵田。Crop 为空表示空着；Ripe 是熟的时间(被浇灌会提前)；Waters 与 Picks 是浇灌过、摘过这一茬的掌门；
// Taken 是被摘走了几成(百分点)。
type Plot struct {
	Crop          string `json:"crop,omitempty"`
	Planted       int64  `json:"planted,omitempty"`
	Ripe          int64  `json:"ripe,omitempty"`
	ArrayYieldPct int    `json:"array_yield_pct,omitempty"` // 种下时的木阵收成加成，旧存档为 0。
	Waters        []int  `json:"waters,omitempty"`
	Picks         []int  `json:"picks,omitempty"`
	Taken         int    `json:"taken,omitempty"`
}

// GardenVisit 是一条来访记录：谁(名字记在当时)、浇灌还是摘取、哪种作物、摘走多少。
type GardenVisit struct {
	Name string `json:"name"`
	Kind string `json:"kind"`
	Crop string `json:"crop"`
	N    int    `json:"n,omitempty"`
	At   int64  `json:"at"`
}

// Garden 是宗门的灵田。Water 与 Pick 记今天去道友那里浇灌、摘取了几次；Harvests 是每种作物收过几茬(图鉴)。
type Garden struct {
	Plots    []*Plot        `json:"plots"`
	Water    LootDay        `json:"water"`
	Pick     LootDay        `json:"pick"`
	Log      []GardenVisit  `json:"log"`
	Harvests map[string]int `json:"harvests"`
	// Almanac records one entry per harvested crop. It stays nil in old saves
	// until the first harvest, keeping SaveSchema 23 payloads compact.
	Almanac       map[string]int  `json:"almanac,omitempty"`
	AlmanacClaims map[string]bool `json:"almanac_claims,omitempty"`
}

// PlotCount 是灵田建筑某一级时有几块灵田。
func PlotCount(field int) int {
	if field <= 0 {
		return 0
	}
	return min(2+field/2, MaxPlots)
}

// normalizeGarden 补上空表，灵田建筑升级之后补上新开出来的地。
func (s *Sect) normalizeGarden() {
	g := &s.Garden
	if g.Harvests == nil {
		g.Harvests = map[string]int{}
	}
	if g.Log == nil {
		g.Log = []GardenVisit{}
	}
	for i, p := range g.Plots {
		if p == nil {
			g.Plots[i] = &Plot{}
		}
	}
	for len(g.Plots) < PlotCount(s.Buildings[BuildingField]) {
		g.Plots = append(g.Plots, &Plot{})
	}
}

// ready 表示这块地上的作物到 now 已经熟了。
func (p *Plot) ready(now int64) bool { return p != nil && p.Crop != "" && now >= p.Ripe }

func (p *Plot) validCrop() bool {
	if p == nil || p.Planted < 0 || p.Ripe <= p.Planted || len(p.Waters) > MaxWaters || len(p.Picks) > MaxPicks ||
		p.Taken != len(p.Picks)*int(pickShare*100) || p.ArrayYieldPct < 0 || p.ArrayYieldPct > grandArrayWoodGardenPer*GrandArrayMaxLevel {
		return false
	}
	spec, ok := CropOf(p.Crop)
	return ok && (p.Taken == 0 || spec.Yield != (Cost{}))
}

// 旧档缺少的空地只在写操作成功时补齐。
func (s *Sect) gardenPlots() []*Plot {
	plots := make([]*Plot, PlotCount(s.Buildings[BuildingField]))
	copy(plots, s.Garden.Plots)
	for i, p := range plots {
		if p == nil {
			plots[i] = &Plot{}
		}
	}
	return plots
}

// cropYield 是一茬作物的收成(不算丰收与被摘)：灵草、玄铁按灵田建筑等级、灵田管事与山门纪事加成。
func (s *Sect) cropYield(spec CropSpec) Cost {
	return s.cropYieldAt(spec, s.Last)
}

// cropYieldAt 预览现在种下的作物，收获与摘取则用地块记录的木阵加成。
func (s *Sect) cropYieldAt(spec CropSpec, now int64) Cost {
	return s.cropYieldAtDay(spec, now, s.Daily.Day, s.GrandArrayBonuses().GardenYield)
}

func (s *Sect) cropYieldAtDay(spec CropSpec, now int64, day string, arrayYieldPct int) Cost {
	bonus := s.OfficerBonuses(now).GardenYield + s.ChronicleGardenYieldPct() + TideGardenYieldPct(day) + arrayYieldPct
	return spec.Yield.scale(s.cropYieldMultiplier(bonus))
}

func (s *Sect) cropYieldMultiplier(bonusPct int) float64 {
	mult := 1 + fieldYieldPerLevel*float64(min(max(s.Buildings[BuildingField], 1), MaxBuildingLevel)-1)
	if bonusPct > 0 {
		mult *= 1 + float64(bonusPct)/100
	}
	return mult
}

// cropSeconds 返回种下一茬灵种的生长时间(秒)，受灵田管事缩短。
func (spec CropSpec) cropSeconds(cut int) int64 {
	if cut <= 0 {
		return spec.Seconds
	}
	return max(int64(60), int64(math.Round(float64(spec.Seconds)*float64(100-cut)/100)))
}

func (s *Sect) plot(index int) (*Plot, error) {
	if index < 0 || index >= PlotCount(s.Buildings[BuildingField]) {
		return nil, ErrAction
	}
	if index >= len(s.Garden.Plots) || s.Garden.Plots[index] == nil {
		return &Plot{}, nil
	}
	return s.Garden.Plots[index], nil
}

// plant 在一块空地上种下灵种。
func (s *Sect) plant(index int, crop string, now int64) ([]Ev, error) {
	spec, ok := CropOf(crop)
	if !ok {
		return nil, ErrAction
	}
	p, err := s.plot(index)
	if err != nil {
		return nil, err
	}
	if p.Crop != "" || s.Buildings[BuildingField] < spec.Field || s.clockAhead(now) {
		return nil, ErrUnavailable
	}
	if err := s.pay(spec.Seed); err != nil {
		return nil, err
	}
	s.normalizeGarden()
	*s.Garden.Plots[index] = Plot{
		Crop: crop, Planted: now, Ripe: now + spec.cropSeconds(s.OfficerBonuses(now).GardenTimePct),
		ArrayYieldPct: s.GrandArrayBonuses().GardenYield,
	}
	return s.spent(spec.Seed), nil
}

// plantAll 在每块空地上种同一种灵种，种子钱够几块种几块，一块都种不了时报错。
func (s *Sect) plantAll(crop string, now int64) ([]Ev, error) {
	var evs []Ev
	var firstErr error
	for i, p := range s.gardenPlots() {
		if p.Crop != "" {
			continue
		}
		more, err := s.plant(i, crop, now)
		if err != nil {
			firstErr = err
			break
		}
		evs = append(evs, more...)
	}
	if len(evs) == 0 {
		if firstErr == nil {
			firstErr = ErrUnavailable
		}
		return nil, firstErr
	}
	return evs, nil
}

// harvest 收一块熟了的地：收成减去被摘走的几成，按浇灌次数有几率丰收。
func (s *Sect) harvest(index int, now int64) ([]Ev, error) {
	p, err := s.plot(index)
	if err != nil {
		return nil, err
	}
	if !p.ready(now) || !p.validCrop() || s.clockAhead(now) {
		return nil, ErrUnavailable
	}
	spec, _ := CropOf(p.Crop)
	rng := s.Rng
	bumper := rng.Chance(bumperBase + waterBumper*len(p.Waters))
	n := spec.N
	yield := s.cropYieldAtDay(spec, now, s.Daily.Day, p.ArrayYieldPct)
	yield = s.applyGardenSolarTerm(spec, yield, now)
	if bumper {
		yield = yield.scale(2)
		n++
	}
	yield = yield.scale(1 - float64(p.Taken)/100)
	if !s.Res.nonNegative() || yield.cappedByStock(s.Res) != yield ||
		(spec.Pill != "" && (s.Pills[spec.Pill] < 0 || s.Pills[spec.Pill] > math.MaxInt-n)) ||
		(spec.Rare != "" && (s.Rare[spec.Rare] < 0 || s.Rare[spec.Rare] > math.MaxInt-n)) {
		return nil, ErrItemLimit
	}
	s.Rng = rng
	evs := []Ev{{K: "harvest", S: spec.Key, N: boolInt(bumper) + 1}}
	evs = append(evs, s.gain(yield)...)
	if spec.Pill != "" {
		if s.Pills == nil {
			s.Pills = map[string]int{}
		}
		s.Pills[spec.Pill] += n
		evs = append(evs, Ev{K: "pill", S: spec.Pill, N: n})
	}
	if spec.Rare != "" {
		if s.Rare == nil {
			s.Rare = map[string]int{}
		}
		s.Rare[spec.Rare] += n
		evs = append(evs, Ev{K: "rare", S: spec.Rare, N: n})
	}
	if s.Garden.Harvests == nil {
		s.Garden.Harvests = map[string]int{}
	}
	count := s.gardenAlmanacCount(spec.Key)
	count += stockGain(count, 1)
	s.Garden.Harvests[spec.Key] = count
	if s.Garden.Almanac == nil {
		s.Garden.Almanac = map[string]int{}
	}
	s.Garden.Almanac[spec.Key] = count
	*p = Plot{}
	return evs, nil
}

// harvestAll 收所有熟了的地，一块都没熟时报错。
func (s *Sect) harvestAll(now int64) ([]Ev, error) {
	// 在副本上按顺序结算，后面的地块无法入库时也不消耗前面的地块和随机数。
	batch := *s
	batch.Pills, batch.Rare = maps.Clone(s.Pills), maps.Clone(s.Rare)
	batch.Garden.Harvests = maps.Clone(s.Garden.Harvests)
	batch.Garden.Almanac = maps.Clone(s.Garden.Almanac)
	batch.Garden.Plots = slices.Clone(s.Garden.Plots)
	var evs []Ev
	for i, p := range s.Garden.Plots {
		if !p.ready(now) {
			continue
		}
		batch.Garden.Plots[i] = new(*p)
		more, err := batch.harvest(i, now)
		if err != nil {
			return nil, err
		}
		evs = append(evs, more...)
	}
	if len(evs) == 0 {
		return nil, ErrUnavailable
	}
	*s = batch
	return evs, nil
}

// uproot 铲掉一块地上的作物，种子钱不退。
func (s *Sect) uproot(index int) error {
	p, err := s.plot(index)
	if err != nil {
		return err
	}
	if p.Crop == "" {
		return ErrUnavailable
	}
	*p = Plot{}
	return nil
}

func boolInt(b bool) int {
	if b {
		return 1
	}
	return 0
}

// countDay 只在记账日向前推进时重置次数，拒绝迟到的旧日请求。
func countDay(d *LootDay, day string, limit int) bool {
	if !validGameDay(day) || limit <= 0 || (validGameDay(d.Day) && day < d.Day) {
		return false
	}
	if day != d.Day {
		*d = LootDay{Day: day}
	}
	if d.Runs < 0 || d.Runs >= limit {
		return false
	}
	d.Runs++
	return true
}

// CanWater 表示 visitor 现在能给这块地浇灌：在长、还没熟，这一茬没满 MaxWaters 次，自己没浇过。
func (p *Plot) CanWater(visitor int, now int64) bool {
	return visitor > 0 && p.validCrop() && now >= p.Planted && now < p.Ripe && len(p.Waters) < MaxWaters && !slices.Contains(p.Waters, visitor)
}

// CanPick 表示 visitor 现在能摘这块地：熟了 PickGrace 秒还没收、是灵草玄铁这样的大宗作物、没满 MaxPicks 次、自己没摘过。
func (p *Plot) CanPick(visitor int, now int64) bool {
	if visitor <= 0 || !p.validCrop() || now < p.Ripe || now-p.Ripe < PickGrace || len(p.Picks) >= MaxPicks || slices.Contains(p.Picks, visitor) {
		return false
	}
	spec, _ := CropOf(p.Crop)
	return spec.Yield != (Cost{})
}

// recordVisit 记一条来访记录，只留最近 maxGardenLog 条。
func (g *Garden) recordVisit(v GardenVisit) {
	g.Log = append(g.Log, v)
	if len(g.Log) > maxGardenLog {
		g.Log = slices.Clone(g.Log[len(g.Log)-maxGardenLog:])
	}
}

// WaterFor 是道友 visitor(名字 name)给这座宗门的第 index 块地浇灌：作物早熟 waterCut 的生长时间。谢礼由调用方用
// GardenThanks 记到道友自己的宗门上(两份存档在同一个事务里改)。
func (s *Sect) WaterFor(visitor int, name string, index int, now int64) error {
	p, err := s.plot(index)
	if err != nil {
		return err
	}
	if !s.IsFounded() || s.clockAhead(now) || !p.CanWater(visitor, now) {
		return ErrUnavailable
	}
	spec, _ := CropOf(p.Crop)
	p.Ripe = max(now, p.Ripe-int64(math.Round(float64(spec.Seconds)*waterCut)))
	p.Waters = append(p.Waters, visitor)
	s.Garden.recordVisit(GardenVisit{Name: name, Kind: "water", Crop: p.Crop, At: now})
	return nil
}

// PickFrom 是道友 visitor 从这座宗门的第 index 块地上摘走收成的 pickShare，返回摘走的数量(放进道友宗门由调用方做)。
func (s *Sect) PickFrom(visitor int, name string, index int, now int64) (Cost, error) {
	return s.PickFromAtDay(visitor, name, index, now, time.Unix(now, 0).Format(time.DateOnly))
}

// PickFromAtDay 按本次拜访的记账日计算灵潮，保留田主的日常进度与种下时的木阵加成。
func (s *Sect) PickFromAtDay(visitor int, name string, index int, now int64, day string) (Cost, error) {
	p, err := s.plot(index)
	if err != nil {
		return Cost{}, err
	}
	if !s.IsFounded() || s.clockAhead(now) || !validGameDay(day) || !p.CanPick(visitor, now) {
		return Cost{}, ErrUnavailable
	}
	spec, _ := CropOf(p.Crop)
	taken := s.cropYieldAtDay(spec, now, day, p.ArrayYieldPct).scale(pickShare)
	p.Picks = append(p.Picks, visitor)
	p.Taken += int(pickShare * 100)
	s.Garden.recordVisit(GardenVisit{Name: name, Kind: "pick", Crop: p.Crop, N: taken.Herb + taken.Ore, At: now})
	return taken, nil
}

// GardenThanks 记下这座宗门的掌门今天又去道友那里浇灌(或摘取)了一次，浇灌给谢礼、摘取给摘到的东西。今天的次数用完时
// 返回 ErrUnavailable，调用方整笔不保存。
func (s *Sect) GardenThanks(kind string, got Cost, day string) ([]Ev, error) {
	if !s.IsFounded() || !s.Res.nonNegative() {
		return nil, ErrUnavailable
	}
	switch kind {
	case "water":
		if WaterReward.cappedByStock(s.Res) == (Cost{}) || !countDay(&s.Garden.Water, day, GardenWaterDaily) {
			return nil, ErrUnavailable
		}
		return s.gain(WaterReward), nil
	case "pick":
		if !got.nonNegative() || got.Stone != 0 || got.Rep != 0 || (got.Herb > 0) == (got.Ore > 0) {
			return nil, ErrAction
		}
		if got.cappedByStock(s.Res) != got || !countDay(&s.Garden.Pick, day, GardenPickDaily) {
			return nil, ErrUnavailable
		}
		return s.gain(got), nil
	}
	return nil, ErrAction
}

// GardenDayLeft 是今天还能去道友那里浇灌、摘取几次。
func (s *Sect) GardenDayLeft(day string) (water, pick int) {
	if !validGameDay(day) || !s.IsFounded() {
		return 0, 0
	}
	left := func(d LootDay, limit int) int {
		if !validGameDay(d.Day) || d.Day < day {
			return limit
		}
		if d.Day > day || d.Runs < 0 {
			return 0
		}
		return max(0, limit-d.Runs)
	}
	return left(s.Garden.Water, GardenWaterDaily), left(s.Garden.Pick, GardenPickDaily)
}

// PlotView 是页面上的一块灵田：只给出浇灌、摘取的次数，不露出是哪些掌门。
type PlotView struct {
	Crop    string `json:"crop,omitempty"`
	Planted int64  `json:"planted,omitempty"`
	Ripe    int64  `json:"ripe,omitempty"`
	Waters  int    `json:"waters,omitempty"`
	Picks   int    `json:"picks,omitempty"`
	Taken   int    `json:"taken,omitempty"`
	// CanWater 与 CanPick 只在道友来访时给出：来访的掌门现在能不能浇灌、摘取。
	CanWater bool `json:"can_water,omitempty"`
	CanPick  bool `json:"can_pick,omitempty"`
}

// GardenView 是宗门页里的灵田。
type GardenView struct {
	Plots    []PlotView        `json:"plots"`
	Crops    []CropSpec        `json:"crops"`
	Log      []GardenVisit     `json:"log"`
	Harvests map[string]int    `json:"harvests"`
	Almanac  GardenAlmanacView `json:"almanac"`
	// Bumper 是不浇灌时丰收的几率，WaterBumper 是每次浇灌多几个百分点。
	Bumper      int `json:"bumper"`
	WaterBumper int `json:"water_bumper"`
}

func (s *Sect) gardenView(now int64, officer OfficerBonuses, chronicleYield, arrayYield int) GardenView {
	plots := s.gardenPlots()
	log := append([]GardenVisit{}, s.Garden.Log...)
	harvests := map[string]int{}
	maps.Copy(harvests, s.Garden.Harvests)
	v := GardenView{Plots: make([]PlotView, 0, len(plots)), Log: log, Harvests: harvests,
		Almanac: s.GardenAlmanacView(now),
		Bumper:  bumperBase, WaterBumper: waterBumper}
	for _, p := range plots {
		v.Plots = append(v.Plots, PlotView{Crop: p.Crop, Planted: p.Planted, Ripe: p.Ripe, Waters: len(p.Waters),
			Picks: len(p.Picks), Taken: p.Taken})
	}
	mult := s.cropYieldMultiplier(officer.GardenYield + chronicleYield + TideGardenYieldPct(s.Daily.Day) + arrayYield)
	v.Crops = slices.Grow(v.Crops, len(Crops))
	for _, spec := range Crops {
		spec.Seconds = spec.cropSeconds(officer.GardenTimePct)
		spec.Yield = spec.Yield.scale(mult)
		v.Crops = append(v.Crops, spec)
	}
	return v
}

// VisitView 是道友 visitor 来访时看到的灵田。
func (s *Sect) VisitView(visitor int, now int64) []PlotView {
	fields := s.gardenPlots()
	eligible := s.IsFounded() && !s.clockAhead(now)
	plots := make([]PlotView, 0, len(fields))
	for _, p := range fields {
		plots = append(plots, PlotView{Crop: p.Crop, Planted: p.Planted, Ripe: p.Ripe, Waters: len(p.Waters),
			Picks: len(p.Picks), Taken: p.Taken, CanWater: eligible && p.CanWater(visitor, now), CanPick: eligible && p.CanPick(visitor, now)})
	}
	return plots
}

// GardenNeeds 是给道友列表用的：这座宗门现在有几块地能让 visitor 浇灌、摘取。
func (s *Sect) GardenNeeds(visitor int, now int64) (water, pick int) {
	if !s.IsFounded() || s.clockAhead(now) {
		return 0, 0
	}
	for _, p := range s.Garden.Plots[:min(len(s.Garden.Plots), PlotCount(s.Buildings[BuildingField]))] {
		if p.CanWater(visitor, now) {
			water++
		}
		if p.CanPick(visitor, now) {
			pick++
		}
	}
	return water, pick
}
