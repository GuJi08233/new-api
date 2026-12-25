package doufa

import (
	"errors"
	"fmt"
	"math"
	"strings"
)

// 秘境斗法的一轮：从第一重往下打，每重 FloorSteps 步。每一步从两三间房里挑一间进去：战斗、精英、宝库(换法宝)、
// 静修(回血)、祠堂(祝福)；每重最后一步是首领。战斗房由浏览器打、服务端按房间的种子与开局重放操作记录核对(Clear)，
// 一轮的状态只在服务端。祝福是这一轮里的加成，出了秘境就没有；道韵天赋是开局时带进来的加成(见 Talent)。
//
// 一间战斗房发出以后只能打完它：交上操作记录(赢了往下走，倒下这一轮结束)，或者用一次退路重新开始(Retreat)。页面刷新、
// 换设备、半路退出都不会让房间回到没发出的样子，所以"打不过就刷新重来"换不来第二次机会——重来的次数就是退路。
// 一轮的状态存在对局里(game_sessions)，与浏览器的规则无关，所以只有 Go 这一份。

const (
	FloorSteps = 7
	// RunStateVersion 是一轮状态的格式版本，改了 Run 的字段含义要加一，旧版本的进行中的一轮按作废处理。
	RunStateVersion = 2
	// restHeal、bossHeal 是静修与打倒首领回复的生命(生命上限的百分数)；fightOffer 是普通战斗以后给祝福的机会(百分数)。
	restHeal   = 35
	bossHeal   = 40
	fightOffer = 40
	// BaseRetreats 是一轮开局有几次退路：从没打完的房间里退出来(撤退、刷新、换设备)，同一间房换个种子重新开始；
	// 用完以后再退出就算倒下。道韵天赋「定魂」可以多几次。
	BaseRetreats = 2
	// elixirHeal、wardHeal 是续命丹回复、护命符复活时的生命(生命上限的百分数)。
	elixirHeal = 40
	wardHeal   = 50
	// MaxTribulation 是秘境最高劫数挑战等级(0..3)：提高敌人生命(+15%/级)与伤害(+12%/级)，按比例增加道韵与宗门带回材料，不改变游戏币奖励规则。
	MaxTribulation = 3
	// 神秘祭坛三个奇遇选项：血祭秘法、幽泉涤魂、魂火淬器。
	AltarBloodPact    = "blood_pact"
	AltarSpiritSpring = "spirit_spring"
	AltarSoulForge    = "soul_forge"
	altarBloodPct     = 20
	altarFallbackHeal = 15
	altarSpringHPPct  = 25
	altarSpringMPPct  = 50
	altarForgeStones  = 15
	altarRetreatBonus = 2
)

// ErrRunAction 表示这一步现在不能做：一轮已经结束、房间没打完、还没挑祝福、选项不存在……
var ErrRunAction = errors.New("doufa: run action not available")

// floorPool 是一重的敌人与房间，轮换方式由开局时记录的表数决定。
type floorPool struct {
	Key      string
	Rooms    []string
	Foes     []string
	Elite    string
	Boss     string
	BossRoom string
}

var floorPools = []floorPool{
	{Key: "mist", Rooms: []string{"glade", "bamboo"}, Foes: []string{"slime", "skeleton", "moth", "goblin", "gargoyle"}, Elite: "goblin_chief", Boss: "slime_king", BossRoom: "glade"},
	{Key: "flame", Rooms: []string{"cavern", "ruins"}, Foes: []string{"werewolf", "shade_mage", "lava_elemental", "beetle", "goblin"}, Elite: "troll", Boss: "flame_lord", BossRoom: "cavern"},
	{Key: "nether", Rooms: []string{"ruins", "frost"}, Foes: []string{"abyss_guard", "void_walker", "soul_eater", "nether_hound", "hungry_ghost"}, Elite: "lich", Boss: "abyss_drake", BossRoom: "ruins"},
	{Key: "wanyao", Rooms: []string{"bamboo", "glade"}, Foes: []string{"treant", "viper", "fox_guard"}, Elite: "bear", Boss: "fox_emperor", BossRoom: "bamboo"},
	{Key: "jiuyou", Rooms: []string{"altar", "frost"}, Foes: []string{"nether_hound", "hungry_ghost", "abyss_guard", "soul_eater"}, Elite: "judge", Boss: "patriarch", BossRoom: "altar"},
}

// cyclePools 是旧局轮换用的份数。没记下份数的一轮也只有这两份，第三重照旧是迷雾林。
const cyclePools = 2

// validateFloorPools 在加载时校验静态表，保证读档选池和进房抽取都有可用的候选项。
func validateFloorPools(pools []floorPool, c *Content) error {
	if len(pools) < cyclePools {
		return fmt.Errorf("floorPools: need at least %d pools, got %d", cyclePools, len(pools))
	}
	for _, pool := range pools {
		if len(pool.Rooms) == 0 {
			return fmt.Errorf("%s: empty Rooms", pool.Key)
		}
		if len(pool.Foes) == 0 {
			return fmt.Errorf("%s: empty Foes", pool.Key)
		}
		for _, room := range pool.Rooms {
			if !validRoomTemplate(c.Rooms[room], false) {
				return fmt.Errorf("%s: invalid Rooms template %q", pool.Key, room)
			}
		}
		if !validRoomTemplate(c.Rooms[pool.BossRoom], true) {
			return fmt.Errorf("%s: invalid BossRoom template %q", pool.Key, pool.BossRoom)
		}
		for _, foe := range pool.Foes {
			if _, ok := c.Foes[foe]; !ok {
				return fmt.Errorf("%s: unknown Foes entry %q", pool.Key, foe)
			}
		}
		if _, ok := c.Foes[pool.Elite]; !ok {
			return fmt.Errorf("%s: unknown Elite %q", pool.Key, pool.Elite)
		}
		boss, ok := c.Foes[pool.Boss]
		if !ok || boss.AI != "boss" {
			return fmt.Errorf("%s: invalid Boss %q, expected boss AI", pool.Key, pool.Boss)
		}
		if boss.Boss == nil || *boss.Boss == (BossSpec{}) {
			return fmt.Errorf("%s: Boss %q has no skills", pool.Key, pool.Boss)
		}
		summon := boss.Boss.Summon
		if summon.Count > 0 || summon.Kind != "" {
			if _, ok := c.Foes[summon.Kind]; !ok {
				return fmt.Errorf("%s: Boss %q has unknown summon.kind %q", pool.Key, pool.Boss, summon.Kind)
			}
		}
	}
	return nil
}

// freeSpot 只抽边框内的格子，New 需要玩家出生点，首领还需要固定出生点。
func validRoomTemplate(rows []string, boss bool) bool {
	if len(rows) < 3 || len(rows[0]) < 3 {
		return false
	}
	var hasPlayer, hasBoss bool
	for _, row := range rows {
		if len(row) != len(rows[0]) {
			return false
		}
		hasPlayer = hasPlayer || strings.Contains(row, "P")
		hasBoss = hasBoss || strings.Contains(row, "B")
	}
	return hasPlayer && (!boss || hasBoss)
}

// RunRoom 是正在打的一间战斗房：浏览器按 Seed 与 Setup 开局，打完提交操作记录；Issued 是发出房间的时间(秒)，
// 提交时不能早于"帧数 ÷ 60"秒的八成。Hidden 的房间是给页面看的样子(见 Public)，不带种子和开局。
type RunRoom struct {
	Kind   string `json:"kind"`
	Seed   uint32 `json:"seed"`
	Setup  Setup  `json:"setup"`
	Issued int64  `json:"issued"`
	Hidden bool   `json:"hidden,omitempty"`
}

// Offer 是等着挑的东西：blessing 三选一的祝福，weapon 二选一的法宝，altar 神秘祭坛三选一奇遇。
type Offer struct {
	Kind  string   `json:"kind"`
	Items []string `json:"items"`
}

// Run 是一轮的全部状态。Floor 从 1 起；Step 是这一重第几步(从 0 起)，Choices 是这一步能进的房间。Pools 是开局时有几份
// 敌人表，一轮里不再变(没有记的按 cyclePools)。Talents 是开局时带进来的天赋等级(这一轮里不再变)；Retreats 是还剩几次
// 退路；Ward 为真是身上挂着护命符；Used 是用过几件商店道具；Tribulation 是开局选定的劫数挑战等级(0..MaxTribulation)。
type Run struct {
	V           int            `json:"v"`
	Rng         uint32         `json:"rng"`
	Class       string         `json:"cls"`
	Floor       int            `json:"floor"`
	Pools       int            `json:"pools,omitempty"`
	Step        int            `json:"step"`
	HP          int            `json:"hp"`
	MP          int            `json:"mp"`
	Weapons     []string       `json:"weapons"`
	Blessings   []string       `json:"blessings"`
	UseSynergy  bool           `json:"use_synergy,omitempty"`
	Talents     map[string]int `json:"tal,omitempty"`
	Retreats    int            `json:"retreats"`
	Ward        bool           `json:"ward,omitempty"`
	Used        int            `json:"used,omitempty"`
	Stones      int            `json:"stones"`
	Kills       int            `json:"kills"`
	Cleared     int            `json:"cleared"`
	Ticks       int            `json:"ticks"`
	Tribulation int            `json:"tribulation,omitempty"`
	Choices     []string       `json:"choices,omitempty"`
	Room        *RunRoom       `json:"room,omitempty"`
	Offer       *Offer         `json:"offer,omitempty"`
	Over        bool           `json:"over"`
}

// ValidatePlaying 校验从进行中对局读出的一轮。旧局的 Pools 仍由 pool 回退，空候选仍可用 Pick(-1, ...) 跳过。
func (r *Run) ValidatePlaying() error {
	if r == nil || r.Over || r.V != RunStateVersion {
		return ErrRunAction
	}
	if _, ok := content.Classes[r.Class]; !ok || r.Tribulation < 0 || r.Tribulation > MaxTribulation {
		return ErrSetup
	}
	if r.Floor < 1 || r.Step < -1 || r.Step >= FloorSteps {
		return ErrRunAction
	}
	// 首领倒下时已升重，选完祝福才进新一重的第 0 步。
	if r.Step == -1 && (r.Floor < 2 || r.Room != nil || r.Offer == nil || r.Offer.Kind != "blessing") {
		return ErrRunAction
	}
	// 每过一重至少打过一个首领，第一重还必打首战。先限制计数再算步数、道韵和材料，避免损坏的值溢出。
	if r.Cleared < r.Floor-1 || (r.Floor > 1 && r.Cleared == r.Floor-1) || r.Cleared > math.MaxInt32 {
		return ErrRunAction
	}
	maxCleared := r.Score()
	if r.Step >= 0 && r.Offer != nil && r.Offer.Kind == "blessing" {
		maxCleared++ // 普通战斗和精英房先记通房，选完祝福才走下一步。
	}
	if r.Cleared > maxCleared || r.Kills < 0 || r.Kills > math.MaxInt32 || r.Stones < 0 || r.Stones > math.MaxInt32 ||
		r.Ticks < 0 || r.Ticks > math.MaxInt32 || r.Used < 0 || r.Used > ItemsPerRun {
		return ErrRunAction
	}
	for _, talent := range content.Talents {
		if level := r.Talents[talent.Id]; level < 0 || level > len(talent.Costs) {
			return ErrSetup
		}
	}
	if r.Retreats < 0 || r.Retreats > r.MaxRetreats() || r.HP <= 0 || r.HP > r.MaxHP() || r.MP < 0 || r.MP > r.MaxMP() {
		return ErrRunAction
	}
	if r.Room != nil && (r.Offer != nil || !r.Room.Setup.Valid()) {
		return ErrSetup
	}
	return nil
}

// NewRun 开一轮常境(劫数 0)：带上道韵天赋(talents 是天赋标识到等级)，满状态、流派起手的两件法宝，第一步只有一间战斗房。
func NewRun(seed uint32, class string, talents map[string]int) (*Run, error) {
	return NewRunWithTribulation(seed, class, talents, 0)
}

// NewRunWithTribulation 按指定劫数等级(0..MaxTribulation)开一轮。
func NewRunWithTribulation(seed uint32, class string, talents map[string]int, tribulation int) (*Run, error) {
	spec, ok := content.Classes[class]
	if !ok || tribulation < 0 || tribulation > MaxTribulation {
		return nil, ErrSetup
	}
	if seed == 0 {
		seed = 1
	}
	r := &Run{V: RunStateVersion, Rng: seed, Class: class, Floor: 1, Pools: len(floorPools), Weapons: append([]string(nil), spec.Weapons...),
		Blessings: []string{}, UseSynergy: true, Choices: []string{"fight"}, Retreats: BaseRetreats, Tribulation: tribulation}
	for _, t := range content.Talents {
		if level := min(talents[t.Id], len(t.Costs)); level > 0 {
			if r.Talents == nil {
				r.Talents = map[string]int{}
			}
			r.Talents[t.Id] = level
		}
	}
	r.Retreats += r.talentTotal(func(t Talent) int { return t.Retreats })
	for range r.talentTotal(func(t Talent) int { return t.Blessings }) {
		r.Blessings = append(r.Blessings, r.draw(r.missingBlessings(), 1)...)
	}
	r.HP, r.MP = r.MaxHP(), spec.MP
	return r, nil
}

// talentTotal 把带进来的每种天赋按等级折算，加起来：pick 取每一级给的那一项。
func (r *Run) talentTotal(pick func(Talent) int) int {
	total := 0
	for _, t := range content.Talents {
		total += pick(t) * r.Talents[t.Id]
	}
	return total
}

func (r *Run) rand(n int) int {
	s := r.Rng
	s ^= s << 13
	s ^= s >> 17
	s ^= s << 5
	r.Rng = s
	return int(s % uint32(n))
}

// add 把 o 的每一项乘上 times 加进 m。
func (m *Mods) add(o Mods, times int) {
	m.Damage += o.Damage * times
	m.Speed += o.Speed * times
	m.Haste += o.Haste * times
	m.Pierce += o.Pierce * times
	m.Regen += o.Regen * times
	m.Vigor += o.Vigor * times
	m.Dodge += o.Dodge * times
	m.Focus += o.Focus * times
	m.Reach += o.Reach * times
	m.Ward += o.Ward * times
}

// Mods 合并本轮的祝福、天赋与羁绊。
func (r *Run) Mods() Mods {
	var m Mods
	for _, b := range content.Blessings {
		for _, id := range r.Blessings {
			if id != b.Id {
				continue
			}
			m.add(b.Mods, 1)
			// 旧局逐条累计，去重可能降低存档的生命上限，导致读档失败。
			if r.UseSynergy {
				break
			}
		}
	}
	for _, t := range content.Talents {
		m.add(t.Mods, r.Talents[t.Id])
	}
	if !r.UseSynergy {
		return m
	}
	for _, s := range r.Synergies() {
		m.add(s.ActiveEffects.Mods, 1)
	}
	return m.clamped()
}

// MaxHP 是现在的生命上限：流派的生命加上祝福与天赋。
func (r *Run) MaxHP() int { return content.Classes[r.Class].HP + r.Mods().Vigor }

// MaxMP 是现在的灵力上限。
func (r *Run) MaxMP() int { return content.Classes[r.Class].MP }

// MaxRetreats 是本轮退路上限(含天赋与祭坛可获得的上限)。
func (r *Run) MaxRetreats() int {
	return BaseRetreats + r.talentTotal(func(t Talent) int { return t.Retreats }) + altarRetreatBonus
}

// AltarBloodCost 是神秘祭坛「血祭秘法」此刻需献祭的生命点数。
func (r *Run) AltarBloodCost() int { return max(1, r.HP*altarBloodPct/100) }

// pool 是这一重的敌人表：开局有完整五重表的新局从五重里按重循环，旧局(Pools<=3)沿用旧轮换以免中途改变敌人。
func (r *Run) pool() floorPool {
	n := r.Pools
	if n < cyclePools || n > len(floorPools) {
		n = cyclePools
	}
	i := max(r.Floor-1, 0)
	if n >= len(floorPools) {
		return floorPools[i%len(floorPools)]
	}
	if i < n {
		return floorPools[i]
	}
	return floorPools[i%cyclePools]
}

// PoolKey 返回这一重对应的境域标识(mist 迷雾林、flame 赤炎窟、nether 幽冥渊)，兼容旧局份数。
func (r *Run) PoolKey() string { return r.pool().Key }

// RestHealPct 是静修回复的生命上限百分数(含调息天赋)。
func (r *Run) RestHealPct() int {
	return restHeal + r.talentTotal(func(t Talent) int { return t.Rest })
}

// RestHealHP 是此刻进静修房实际能回复多少生命(不超过生命上限)。
func (r *Run) RestHealHP() int {
	maxHP := r.MaxHP()
	if r.HP >= maxHP {
		return 0
	}
	return min(maxHP, r.HP+maxHP*r.RestHealPct()/100) - r.HP
}

// Score 是这一轮走了多深：每重 FloorSteps 步，打倒首领算走完一重。
func (r *Run) Score() int { return max(0, (r.Floor-1)*FloorSteps+max(r.Step, 0)) }

// Floors 是打通了几重(打倒了几位首领)，游戏币的奖励按它取档。
func (r *Run) Floors() int { return max(0, r.Floor-1) }

// Crystals 是这一轮结束时得到的道韵：打通的房间和打通的重数，按劫数加成。
func (r *Run) Crystals() int {
	base := 2*r.Cleared + 12*r.Floors()
	trib := max(0, min(r.Tribulation, MaxTribulation))
	return base * (100 + 20*trib) / 100
}

// Public 是给页面看的一轮。deliver 为真(刚进房或刚重新开始)时带着房间的种子与开局，由浏览器去打；其余时候已经发出
// 的房间只留下种类，种子和开局要用一次退路才能再拿到。
func (r *Run) Public(deliver bool) *Run {
	if deliver || r.Room == nil {
		return r
	}
	view := *r
	view.Room = &RunRoom{Kind: r.Room.Kind, Hidden: true}
	return &view
}

// Enter 进入这一步的第 choice 间房。战斗房发出房间等浏览器来打；宝库与祠堂给出要挑的东西；静修直接回血往下走。
func (r *Run) Enter(choice int, now int64) error {
	if r.Over || r.Room != nil || r.Offer != nil || choice < 0 || choice >= len(r.Choices) {
		return ErrRunAction
	}
	kind := r.Choices[choice]
	r.Choices = nil
	switch kind {
	case "fight", "elite", "boss":
		seed := uint32(1 + r.rand(1<<30))
		r.Room = &RunRoom{Kind: kind, Seed: seed, Setup: r.setup(kind), Issued: now}
	case "treasure":
		if items := r.draw(r.missingWeapons(), 2); len(items) > 0 {
			r.Offer = &Offer{Kind: "weapon", Items: items}
		} else {
			r.HP = min(r.MaxHP(), r.HP+r.MaxHP()*20/100)
			r.next()
		}
	case "shrine":
		if items := r.draw(r.missingBlessings(), 3); len(items) > 0 {
			r.Offer = &Offer{Kind: "blessing", Items: items}
		} else {
			r.HP = min(r.MaxHP(), r.HP+r.MaxHP()*20/100)
			r.next()
		}
	case "rest":
		r.HP += r.RestHealHP()
		r.next()
	case "altar":
		r.Offer = &Offer{Kind: "altar", Items: []string{AltarBloodPact, AltarSpiritSpring, AltarSoulForge}}
	}
	return nil
}

// setup 是一间战斗房的开局：这一重的房间与敌人，带上现在的生命、灵力、法宝与祝福。普通战斗两波(第四步起三波)，
// 每波三到四只(重数越深越多)；精英房最后一波多一只精英；首领房只有首领。敌人的生命与伤害按重数加强。
func (r *Run) setup(kind string) Setup {
	pool := r.pool()
	room := pool.Rooms[r.rand(len(pool.Rooms))]
	var waves [][]Group
	if kind == "boss" {
		room = pool.BossRoom
		waves = [][]Group{{{Foe: pool.Boss, N: 1}}}
	} else {
		count := 2
		if r.Step >= 3 {
			count = 3
		}
		for w := 0; w < count; w++ {
			n := min(3+r.rand(2)+(r.Floor-1)/2, 7)
			counts := make([]int, len(pool.Foes))
			for k := 0; k < n; k++ {
				counts[r.rand(len(pool.Foes))]++
			}
			var wave []Group
			for i, foe := range pool.Foes {
				if counts[i] > 0 {
					wave = append(wave, Group{Foe: foe, N: counts[i]})
				}
			}
			if kind == "elite" && w == count-1 {
				wave = append(wave, Group{Foe: pool.Elite, N: 1})
			}
			waves = append(waves, wave)
		}
	}
	trib := max(0, min(r.Tribulation, MaxTribulation))
	return Setup{Class: r.Class, Weapons: append([]string(nil), r.Weapons...), Room: room, Waves: waves, HP: r.HP, MP: r.MP,
		Mods: r.Mods(), Scale: FoeScale{HP: min(100+30*(r.Floor-1)+15*trib, 1000), Dmg: min(100+12*(r.Floor-1)+12*trib, 1000)}}
}

// Clear 记下打完的房间(now 是提交的时间)：倒下(或到时)就结束这一轮，身上有护命符的话以半条命复活、同一间房重新打；
// 赢了按房间给祝福(精英与首领必给，普通战斗有时给)，首领打倒后回血进下一重。
func (r *Run) Clear(f *Fight, now int64) error {
	if r.Over || r.Room == nil || !f.Over {
		return ErrRunAction
	}
	r.Ticks += f.Tick
	if !f.Won {
		if !r.Ward {
			r.Kills += f.Kills
			r.Stones += f.Stones
		}
		r.fall(now)
		return nil
	}
	kind := r.Room.Kind
	r.Room = nil
	r.Kills += f.Kills
	r.Stones += f.Stones
	r.Cleared++
	r.HP = f.P.HP
	r.MP = f.P.MP / 100
	// 仅在战斗胜利时回一次血，撤退、重发房间和挑选新祝福均不触发。
	for _, s := range r.Synergies() {
		if pct := s.ActiveEffects.RoomHealPct; pct > 0 {
			maxHP := r.MaxHP()
			r.HP = min(maxHP, r.HP+maxHP*pct/100)
		}
	}
	offer := kind != "fight" || r.rand(100) < fightOffer
	if kind == "boss" {
		r.HP = min(r.MaxHP(), r.HP+r.MaxHP()*bossHeal/100)
		r.Floor++
		r.Step = -1
	}
	if items := r.draw(r.missingBlessings(), 3); offer && len(items) > 0 {
		r.Offer = &Offer{Kind: "blessing", Items: items}
		return nil
	}
	r.next()
	return nil
}

// Retreat 从没打完的战斗房里退出来：用掉一次退路，同一间房换个种子重新开始，生命与灵力和进房时一样；没有退路了，退出
// 就算倒下。撤退、刷新页面、换设备后重新进房都是它。
func (r *Run) Retreat(now int64) error {
	if r.Over || r.Room == nil {
		return ErrRunAction
	}
	if r.Retreats > 0 {
		r.Retreats--
		r.reissue(now)
		return nil
	}
	r.fall(now)
	return nil
}

// fall 是在房间里倒下(或退无可退)：身上有护命符就以半条命复活、同一间房重新打，否则这一轮结束。
func (r *Run) fall(now int64) {
	if r.Ward {
		r.Ward = false
		r.HP = max(1, r.MaxHP()*wardHeal/100)
		r.Room.Setup.HP = r.HP
		r.reissue(now)
		return
	}
	r.HP, r.Room, r.Over = 0, nil, true
}

// reissue 把这间房换个种子重新发出：敌人不变，随机数和发出时间重新算。新种子由旧种子走一步异或移位得到，不动一轮的随机数，
// 退路换不来别的随机结果。
func (r *Run) reissue(now int64) {
	seed := r.Room.Seed
	seed ^= seed << 13
	seed ^= seed >> 17
	seed ^= seed << 5
	r.Room.Seed = seed
	r.Room.Issued = now
}

// UseItem 在两间房之间用掉一件商店道具(背包里的数量由调用方扣)：续命丹回复生命，福缘匣送一样还没有的祝福，护命符挂在身上。
// 每轮最多用 ItemsPerRun 件；这件道具现在用不了(生命是满的、祝福已经齐了、护命符已经挂着)返回 ErrItemLimit，状态不变。
func (r *Run) UseItem(id string) error {
	if r.Over || r.Room != nil || r.Offer != nil {
		return ErrRunAction
	}
	if r.Used >= ItemsPerRun {
		return ErrItemLimit
	}
	switch id {
	case ItemElixir:
		if r.HP >= r.MaxHP() {
			return ErrItemLimit
		}
		r.HP = min(r.MaxHP(), r.HP+r.MaxHP()*elixirHeal/100)
	case ItemFortune:
		items := r.draw(r.missingBlessings(), 1)
		if len(items) == 0 {
			return ErrItemLimit
		}
		r.Blessings = append(r.Blessings, items...)
	case ItemWard:
		if r.Ward {
			return ErrItemLimit
		}
		r.Ward = true
	default:
		return ErrRunAction
	}
	r.Used++
	return nil
}

// Pick 挑一样：祝福收下；法宝换掉第 slot 件(只有一件时加在后面)；祭坛奇遇兑现对应效果。挑完往下一步走。choice 为 -1 是都不要。
func (r *Run) Pick(choice, slot int) error {
	if r.Over || r.Offer == nil || choice < -1 || choice >= len(r.Offer.Items) {
		return ErrRunAction
	}
	if choice >= 0 {
		item := r.Offer.Items[choice]
		switch {
		case r.Offer.Kind == "blessing":
			r.Blessings = append(r.Blessings, item)
		case r.Offer.Kind == "altar":
			if err := r.applyAltar(item); err != nil {
				return err
			}
		case len(r.Weapons) < 2:
			r.Weapons = append(r.Weapons, item)
		case slot == 0 || slot == 1:
			r.Weapons[slot] = item
		default:
			return ErrRunAction
		}
	}
	r.Offer = nil
	r.next()
	return nil
}

// applyAltar 兑现神秘祭坛的一个选项：血祭秘法(献血换祝福，祝福已全则回血)、幽泉涤魂(回血回灵)、魂火淬器(加退路与灵珠)。
func (r *Run) applyAltar(item string) error {
	switch item {
	case AltarBloodPact:
		missing := r.missingBlessings()
		if len(missing) == 0 {
			maxHP := r.MaxHP()
			if r.HP < maxHP {
				r.HP = min(maxHP, r.HP+maxHP*altarFallbackHeal/100)
			}
			return nil
		}
		cost := r.AltarBloodCost()
		if r.HP <= cost {
			return ErrRunAction
		}
		r.HP -= cost
		r.Blessings = append(r.Blessings, r.draw(missing, 1)...)
		return nil
	case AltarSpiritSpring:
		maxHP := r.MaxHP()
		if r.HP < maxHP {
			r.HP = min(maxHP, r.HP+maxHP*altarSpringHPPct/100)
		}
		maxMP := r.MaxMP()
		if r.MP < maxMP {
			r.MP = min(maxMP, r.MP+maxMP*altarSpringMPPct/100)
		}
		return nil
	case AltarSoulForge:
		if capRetreats := r.MaxRetreats(); r.Retreats < capRetreats {
			r.Retreats++
		}
		r.Stones += altarForgeStones
		return nil
	default:
		return ErrRunAction
	}
}

// Abandon 放弃这一轮。
func (r *Run) Abandon() error {
	if r.Over {
		return ErrRunAction
	}
	r.Room, r.Offer, r.Choices, r.Over = nil, nil, nil, true
	return nil
}

// next 走到下一步并给出能进的房间：最后一步只有首领；其余从战斗、精英(第三步起)、宝库、静修(没满血时)、祠堂里
// 按权重挑两到三间不重样的，至少有一间要打的。
func (r *Run) next() {
	r.Step++
	if r.Step >= FloorSteps-1 {
		r.Choices = []string{"boss"}
		return
	}
	type option struct {
		kind   string
		weight int
	}
	options := []option{{"fight", 40}}
	if len(r.missingWeapons()) > 0 {
		options = append(options, option{"treasure", 12})
	}
	if len(r.missingBlessings()) > 0 {
		options = append(options, option{"shrine", 18})
	}
	if r.Step >= 2 {
		options = append(options, option{"elite", 16})
	}
	if r.HP < r.MaxHP() {
		options = append(options, option{"rest", 14})
	}
	options = append(options, option{"altar", 14})
	want := 2 + r.rand(2)
	var picked []string
	for len(picked) < want && len(options) > 0 {
		total := 0
		for _, o := range options {
			total += o.weight
		}
		roll := r.rand(total)
		for i, o := range options {
			if roll < o.weight {
				picked = append(picked, o.kind)
				options = append(options[:i], options[i+1:]...)
				break
			}
			roll -= o.weight
		}
	}
	fights := false
	for _, k := range picked {
		fights = fights || k == "fight" || k == "elite"
	}
	if !fights {
		picked[0] = "fight"
	}
	r.Choices = picked
}

// draw 从候选里不放回地随机挑 n 个(不够就全给)。
func (r *Run) draw(from []string, n int) []string {
	pool := append([]string(nil), from...)
	var out []string
	for len(out) < n && len(pool) > 0 {
		i := r.rand(len(pool))
		out = append(out, pool[i])
		pool = append(pool[:i], pool[i+1:]...)
	}
	return out
}

func (r *Run) missingBlessings() []string {
	var out []string
	for _, b := range content.Blessings {
		if !containsString(r.Blessings, b.Id) {
			out = append(out, b.Id)
		}
	}
	return out
}

func (r *Run) missingWeapons() []string {
	var out []string
	for _, w := range content.WeaponPool {
		if !containsString(r.Weapons, w) {
			out = append(out, w)
		}
	}
	return out
}

func containsString(list []string, v string) bool {
	for _, s := range list {
		if s == v {
			return true
		}
	}
	return false
}
