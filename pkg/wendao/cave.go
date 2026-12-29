package wendao

import "math"

// 洞府：宗主本人修行的地方，几间屋子各管一件事，花宗门库房的资源扩建，等级受主角境界限制。
//   - 静室：闭关更快(与宗门聚灵阵的加成相加)。
//   - 灵泉：最大生命更多。
//   - 丹室：开炉炼主角自己服的丹(elixir.go)，等级决定能炼哪些丹方、品质与几座丹炉。
//   - 器室：祭炼法宝(forge.go)，法宝最多祭炼到器室的等级。
//   - 兽苑：养灵兽(beast.go)，等级决定能养几只、灵兽最多练到几级。
// 洞府只管主角，不发游戏币；它给的生命、力量与护体只在历练(含问心阶)里生效，带不进九幽秘境。

const (
	RoomQuiet   = "quiet"
	RoomSpring  = "spring"
	RoomFurnace = "furnace"
	RoomForge   = "forge"
	// MaxRoomLevel 是洞府每间屋子的最高等级(合体境解锁 13-14 级)。
	MaxRoomLevel = 14
	// quietCultivate 是静室每级让主角闭关快多少，springHP 是灵泉每级多几点最大生命。
	quietCultivate = 0.06
	springHP       = 3

	// BasinUnlockLevels 是开启洞府「灵脉聚宝盆」所需的洞府屋子总等级门槛。
	BasinUnlockLevels = 4
	// BasinMinSeconds 是收取灵脉聚宝盆所需的最少凝聚秒数（10 分钟）。
	BasinMinSeconds int64 = 600
	// BasinCapSeconds 是灵脉聚宝盆的最大凝聚上限秒数（24 小时）。
	BasinCapSeconds int64 = 24 * 3600
)

// RoomOrder 是洞府的屋子，按页面上的顺序。
var RoomOrder = []string{RoomQuiet, RoomSpring, RoomFurnace, RoomForge, RoomDen}

type roomSpec struct {
	// Base 是建到 1 级的花费：建到 L 级花 Base × Growth^(L-1)。
	Base   Cost
	Growth float64
}

var roomSpecs = map[string]roomSpec{
	RoomQuiet:   {Base: Cost{Stone: 200, Herb: 60}, Growth: 1.8},
	RoomSpring:  {Base: Cost{Stone: 160, Herb: 120}, Growth: 1.8},
	RoomFurnace: {Base: Cost{Stone: 180, Herb: 100, Ore: 40}, Growth: 1.8},
	RoomForge:   {Base: Cost{Stone: 180, Ore: 120}, Growth: 1.8},
	RoomDen:     {Base: Cost{Stone: 220, Herb: 160}, Growth: 1.8},
}

// RoomCost 返回把洞府的一间屋子建到 level 级要花多少。
func RoomCost(room string, level int) Cost {
	spec := roomSpecs[room]
	return spec.Base.scale(math.Pow(spec.Growth, float64(level-1)))
}

// RoomCap 是主角在某个境界能把洞府的屋子建到几级：炼气 2 级，每高一个境界多两级，合体到顶(14 级)。
func RoomCap(realm int) int { return min(2*(realm+1), MaxRoomLevel) }

// buildRoom 花宗门的资源把洞府的一间屋子扩建一级。
func (h *Hero) buildRoom(s *Sect, room string, expectedLevel *int) ([]Ev, error) {
	if _, ok := roomSpecs[room]; !ok {
		return nil, ErrAction
	}
	current := h.Cave[room]
	if expectedLevel != nil && *expectedLevel != current {
		return nil, ErrStaleState
	}
	if current < 0 || current >= RoomCap(h.Realm) {
		return nil, ErrUnavailable
	}
	next := current + 1
	cost := RoomCost(room, next)
	if err := s.pay(cost); err != nil {
		return nil, err
	}
	h.Cave[room] = next
	s.Progress(TaskBuild, 1)
	return append(spentEvs(cost), Ev{K: "hero_room", S: room, N: next}), nil
}

// spentEvs 是花掉一笔资源对应的事。
func spentEvs(c Cost) []Ev {
	var evs []Ev
	for _, spent := range []struct {
		key string
		n   int
	}{{"stone", c.Stone}, {"herb", c.Herb}, {"ore", c.Ore}, {"rep", c.Rep}} {
		if spent.n > 0 {
			evs = append(evs, Ev{K: "res", S: spent.key, N: -spent.n})
		}
	}
	return evs
}

// CaveRules 是洞府的规则，页面按它显示每一级的花费与效果。
type CaveRules struct {
	Rooms    []string          `json:"rooms"`
	Costs    map[string][]Cost `json:"costs"`
	MaxLevel int               `json:"max_level"`
	QuietPct int               `json:"quiet_pct"`
	SpringHP int               `json:"spring_hp"`
}

// CaveRulesOf 返回洞府的规则：Costs[room][L-1] 是建到 L 级的花费。
func CaveRulesOf() CaveRules {
	rules := CaveRules{Rooms: RoomOrder, Costs: map[string][]Cost{}, MaxLevel: MaxRoomLevel,
		QuietPct: int(math.Round(quietCultivate * 100)), SpringHP: springHP}
	for _, room := range RoomOrder {
		for level := 1; level <= MaxRoomLevel; level++ {
			rules.Costs[room] = append(rules.Costs[room], RoomCost(room, level))
		}
	}
	return rules
}

// BasinYield 是灵脉聚宝盆的每小时产率或当前凝聚收益（仅限修仙资源与器魂，绝不含游戏币）。
type BasinYield struct {
	Stone   int `json:"stone"`
	Herb    int `json:"herb"`
	Ore     int `json:"ore"`
	Essence int `json:"essence"`
}

// BasinView 是洞府「灵脉聚宝盆」在当前时刻的状态视图。
type BasinView struct {
	Unlocked      bool       `json:"unlocked"`
	TotalLevels   int        `json:"total_levels"`
	NeedLevels    int        `json:"need_levels"`
	BasinAt       int64      `json:"basin_at,omitempty"`
	Elapsed       int64      `json:"elapsed"`
	CapSeconds    int64      `json:"cap_seconds"`
	MinSeconds    int64      `json:"min_seconds"`
	FillPct       int        `json:"fill_pct"`
	Full          bool       `json:"full"`
	CanCollect    bool       `json:"can_collect"`
	ThemeBonusPct int        `json:"theme_bonus_pct,omitempty"`
	Rates         BasinYield `json:"rates"`
	Pending       BasinYield `json:"pending"`
}

// BasinRules 是灵脉聚宝盆的静态规则，供前端展示门槛与上限。
type BasinRules struct {
	UnlockLevels int   `json:"unlock_levels"`
	MinSeconds   int64 `json:"min_seconds"`
	CapSeconds   int64 `json:"cap_seconds"`
}

// BasinRulesOf 返回灵脉聚宝盆的规则。
func BasinRulesOf() BasinRules {
	return BasinRules{
		UnlockLevels: BasinUnlockLevels,
		MinSeconds:   BasinMinSeconds,
		CapSeconds:   BasinCapSeconds,
	}
}

// CaveTotalLevels 返回主角洞府五间屋子的等级之和。
func (h *Hero) CaveTotalLevels() int {
	if h == nil {
		return 0
	}
	total := 0
	for _, room := range RoomOrder {
		if lv := h.Cave[room]; lv > 0 && lv <= MaxRoomLevel {
			total += lv
		}
	}
	return total
}

// BasinUnlocked 表示主角是否已开启洞府「灵脉聚宝盆」（洞府屋子总等级 >= 4）。
func (h *Hero) BasinUnlocked() bool {
	return h != nil && h.CaveTotalLevels() >= BasinUnlockLevels
}

// BasinRates 按洞府总等级、主角境界与可选洞天灵韵加成(%)计算聚宝盆每小时产率（灵石、灵草、玄铁、器魂，零游戏币）。
func BasinRates(totalLevels, realm int, bonusPct ...int) BasinYield {
	if totalLevels < BasinUnlockLevels {
		return BasinYield{}
	}
	r := min(max(realm, 0), MaxRealm)
	yield := BasinYield{
		Stone:   12 + totalLevels*4 + r*14,
		Herb:    6 + totalLevels*2 + r*7,
		Ore:     6 + totalLevels*2 + r*6,
		Essence: 6 + totalLevels/6 + r*2,
	}
	if len(bonusPct) > 0 && bonusPct[0] > 0 {
		pct := bonusPct[0]
		yield.Stone = (yield.Stone*(100+pct) + 50) / 100
		yield.Herb = (yield.Herb*(100+pct) + 50) / 100
		yield.Ore = (yield.Ore*(100+pct) + 50) / 100
		yield.Essence = (yield.Essence*(100+pct) + 50) / 100
	}
	return yield
}

func (h *Hero) ensureBasinStarted(now int64) {
	if h != nil && h.BasinAt == 0 && now > 0 && h.BasinUnlocked() {
		h.BasinAt = now
	}
}

// BasinView 返回主角在 now 时刻的洞府灵脉聚宝盆视图（不修改存档）。
func (h *Hero) BasinView(now int64) *BasinView {
	return h.basinView(now, Cost{})
}

// 主角面板和实际收取共用库存余量。单独查看洞府时没有宗门库存。
func (h *Hero) basinView(now int64, stock Cost) *BasinView {
	totalLevels := h.CaveTotalLevels()
	unlocked := totalLevels >= BasinUnlockLevels
	v := &BasinView{
		Unlocked:    unlocked,
		TotalLevels: totalLevels,
		NeedLevels:  BasinUnlockLevels,
		CapSeconds:  BasinCapSeconds,
		MinSeconds:  BasinMinSeconds,
	}
	if !unlocked {
		return v
	}
	v.BasinAt = h.BasinAt
	v.ThemeBonusPct = h.CaveThemeBonusPct()
	resonanceBonus := h.MeridianResonanceBonus().BasinPct
	v.Rates = BasinRates(totalLevels, h.Realm, v.ThemeBonusPct+resonanceBonus)
	var elapsed int64
	if h.BasinAt > 0 && now > h.BasinAt {
		elapsed = min(now-h.BasinAt, BasinCapSeconds)
	}
	v.Elapsed = elapsed
	v.FillPct = min(int(elapsed*100/BasinCapSeconds), 100)
	v.Full = elapsed >= BasinCapSeconds
	v.Pending = BasinYield{
		Stone:   stockGain(stock.Stone, int(int64(v.Rates.Stone)*elapsed/3600)),
		Herb:    stockGain(stock.Herb, int(int64(v.Rates.Herb)*elapsed/3600)),
		Ore:     stockGain(stock.Ore, int(int64(v.Rates.Ore)*elapsed/3600)),
		Essence: stockGain(h.Essence, int(int64(v.Rates.Essence)*elapsed/3600)),
	}
	hasYield := v.Pending.Stone > 0 || v.Pending.Herb > 0 || v.Pending.Ore > 0 || v.Pending.Essence > 0
	v.CanCollect = elapsed >= BasinMinSeconds && hasYield
	return v
}

// collectBasin 收取洞府灵脉聚宝盆已凝聚的修仙资源与器魂，并重置凝聚起点为 now。
func (h *Hero) collectBasin(s *Sect, now int64) ([]Ev, error) {
	if h == nil || s == nil || !h.BasinUnlocked() {
		return nil, ErrUnavailable
	}
	view := h.basinView(now, s.Res)
	if !view.CanCollect {
		return nil, ErrUnavailable
	}
	h.BasinAt = now
	evs := s.gain(Cost{
		Stone: view.Pending.Stone,
		Herb:  view.Pending.Herb,
		Ore:   view.Pending.Ore,
	})
	if view.Pending.Essence > 0 {
		h.Essence += view.Pending.Essence
	}
	evs = append(evs, Ev{K: "basin", N: view.Pending.Essence, V: view.Pending.Stone})
	return evs, nil
}

// 澄明心境礼按本境基础闭关 12 或 24 分钟计，灵气与灵石只记录实际入账。
func (h *Hero) heartMirrorGift(s *Sect, score int) (*HeartMirrorGift, []Ev) {
	tier, minutes, stone := "basic", 12, 12
	if score >= 5 {
		tier, minutes, stone = "superior", 24, 24
	}
	realm := min(max(h.Realm, 0), MaxRealm)
	exp := heroExpPerHour * float64(int(1)<<realm) * float64(minutes) / 60
	gift := &HeartMirrorGift{
		Tier:  tier,
		Exp:   min(h.expCapacity(), exp),
		Stone: stockGain(s.Res.Stone, stone),
	}
	evs := h.addExp(gift.Exp)
	s.gain(Cost{Stone: gift.Stone})
	return gift, evs
}
