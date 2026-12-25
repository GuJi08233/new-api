// Package doufa 是问道的斗法：俯视角的即时战斗，主角在一间由格子组成的房间里走位、挥砍、放飞弹与法术、冲刺闪避，
// 敌人分几波出现。浏览器逐帧记下操作(一帧一个整数，见 Pack)，服务端按同一个种子重放得出结果，不信浏览器报的胜负。
//
// 规则与浏览器的 web/classic/src/pages/Games/wendao/doufa/engine.js 逐行对应：只用整数，60 帧一秒，方向是 64 个角度
// (一张整数余弦表)，随机数是 32 位异或移位；实体每帧按固定顺序更新(主角、敌人按出场先后、飞弹、掉落)。改这里的任何
// 一处都要同样改 engine.js，再用 testdata/generate_golden.mjs 重新生成黄金回放，两边的测试都要过。
package doufa

import (
	"cmp"
	"errors"
	"slices"
	"strings"
)

const (
	// FPS 是每秒几帧；Scale 是一个像素合多少个单位；Tile 是一个格子多少个单位(32 像素)。
	FPS    = 60
	Scale  = 100
	TilePx = 32
	Tile   = TilePx * Scale
	// MaxTicks 是一间房最多打多久(五分钟)，到时没打完算输。
	MaxTicks = 5 * 60 * FPS
	// Dirs 是一圈分成几个方向；trig 是余弦表的放大倍数。
	Dirs = 64
	trig = 1024
)

// 按键位：攻击、法术、身法、换法宝。输入里记的是这一帧按住了哪些键，刚按下由规则自己比较上一帧得出。
const (
	BtnAttack = 1 << iota
	BtnSkill
	BtnDodge
	BtnSwap
)

// ErrSetup 表示开局的流派、法宝、房间或敌人不认识；ErrReplay 表示操作记录不合法(帧数超限、数值越界、打完以后还有操作)。
var (
	ErrSetup  = errors.New("doufa: invalid setup")
	ErrReplay = errors.New("doufa: invalid replay")
)

// cosTable 是 64 个方向的余弦乘 1024 取整；正弦是同一张表错开四分之一圈(sinOf)。方向 0 朝右，16 朝下(画面的 y 向下)。
var cosTable = [Dirs]int{
	1024, 1019, 1004, 980, 946, 903, 851, 792, 724, 650, 569, 483, 392, 297, 200, 100,
	0, -100, -200, -297, -392, -483, -569, -650, -724, -792, -851, -903, -946, -980, -1004, -1019,
	-1024, -1019, -1004, -980, -946, -903, -851, -792, -724, -650, -569, -483, -392, -297, -200, -100,
	0, 100, 200, 297, 392, 483, 569, 650, 724, 792, 851, 903, 946, 980, 1004, 1019,
}

func cosOf(a int) int { return cosTable[a&(Dirs-1)] }
func sinOf(a int) int { return cosTable[(a+48)&(Dirs-1)] }

// angleOf 返回 (dx, dy) 最接近的方向：点积最大的那个，一样大时取编号小的。不用三角函数，两边算得一样。
func angleOf(dx, dy int) int {
	// 只搜向量所在的象限。表中相邻方向的点积差在象限内由正变负，
	// 二分找第一个不再增大的方向。跨圈的 63 与 0 平手时选 0。
	lo := 0
	if dy < 0 {
		lo = Dirs * 3 / 4
		if dx < 0 {
			lo = Dirs / 2
		}
	} else if dx < 0 {
		lo = Dirs / 4
	}
	hi := lo + Dirs/4
	for lo < hi {
		i := (lo + hi) / 2
		diff := dx*(cosOf(i+1)-cosOf(i)) + dy*(sinOf(i+1)-sinOf(i))
		if diff > 0 || (diff == 0 && i == Dirs-1) {
			lo = i + 1
		} else {
			hi = i
		}
	}
	return lo & (Dirs - 1)
}

// angleGap 是两个方向差几格(0 到 32)。
func angleGap(a, b int) int {
	d := (a - b) & (Dirs - 1)
	if d > Dirs/2 {
		d = Dirs - d
	}
	return d
}

// px 把像素换成单位，pxs 把像素每秒换成单位每帧。
func px(v int) int  { return v * Scale }
func pxs(v int) int { return v * Scale / FPS }

// tileOf 负坐标也向下取整，和房间外的碰撞判定一致。
func tileOf(x int) int {
	if x < 0 {
		return (x+1)/Tile - 1
	}
	return x / Tile
}

func near(ax, ay, bx, by, d int) bool {
	dx, dy := ax-bx, ay-by
	return dx*dx+dy*dy <= d*d
}

func dist2(ax, ay, bx, by int) int {
	dx, dy := ax-bx, ay-by
	return dx*dx + dy*dy
}

// Pack 把一帧的操作压成一个整数：移动方向(-1 不动)、瞄准方向(-1 自动瞄最近的敌人)与按住的键。
func Pack(move, aim, buttons int) int {
	return (move + 1) | (aim+1)<<7 | (buttons&15)<<14
}

func unpack(in int) (move, aim, buttons int) {
	return (in & 127) - 1, (in>>7)&127 - 1, (in >> 14) & 15
}

// BeastSetup 是出战灵兽的配置：种类、力道(1..200)、进化阶段(0=幼兽、1=成兽、2=圣兽)与五行共鸣。
type BeastSetup struct {
	Kind      string `json:"kind"`
	Power     int    `json:"power"`
	Stage     int    `json:"stage"`
	Resonance bool   `json:"resonance"`
}

func (b *BeastSetup) valid() bool {
	if b == nil {
		return true
	}
	switch b.Kind {
	case "baihu", "lu", "gui", "que", "yuan", "hu":
	default:
		return false
	}
	return b.Power >= 1 && b.Power <= 200 && b.Stage >= 0 && b.Stage <= 2
}

// BeastState 是场上出战灵兽的实时状态：绕主角运转的位置、角度、主动技冷却与触发闪光。
type BeastState struct {
	Kind      string
	Power     int
	Stage     int
	Resonance bool
	X, Y      int
	CD        int
	MaxCD     int
	Flash     int
	Angle     int
}

// Setup 是开一间房要的东西：流派、两件法宝、房间模板与各波敌人；HP、MP 为 0 时满状态开局(都是点数，不是单位)。Skill 是
// 法术的种类(quake、nova、blades)，为空时用流派自己的；世界里的契约让主角换用换来的别家法术。
type Setup struct {
	Class   string      `json:"cls"`
	Skill   string      `json:"skill,omitempty"`
	Weapons []string    `json:"weapons"`
	Room    string      `json:"room"`
	Waves   [][]Group   `json:"waves"`
	HP      int         `json:"hp"`
	MP      int         `json:"mp"`
	Mods    Mods        `json:"mods"`
	Scale   FoeScale    `json:"scale"`
	Beast   *BeastSetup `json:"beast,omitempty"`
}

// PlayerMaxHP 返回合法开局的生命上限，预览时无需创建战局、生成敌人位置。
func (s Setup) PlayerMaxHP() int {
	return content.Classes[s.Class].HP + s.Mods.Vigor
}

// Valid 判断这份开局能否交给 New 创建战局。
func (s Setup) Valid() bool {
	_, ok := content.Classes[s.Class]
	_, roomOk := content.Rooms[s.Room]
	if !ok || !roomOk || len(s.Weapons) < 1 || len(s.Weapons) > 2 || len(s.Waves) < 1 || !s.Mods.valid() ||
		s.Scale.HP < 0 || s.Scale.HP > 1000 || s.Scale.Dmg < 0 || s.Scale.Dmg > 1000 || !s.Beast.valid() {
		return false
	}
	if s.Skill != "" {
		if _, ok := SkillOfKind(s.Skill); !ok {
			return false
		}
	}
	for _, w := range s.Weapons {
		if !HasWeapon(w) {
			return false
		}
	}
	for _, wave := range s.Waves {
		if len(wave) < 1 {
			return false
		}
		for _, g := range wave {
			if _, ok := content.Foes[g.Foe]; !ok || g.N < 1 || g.N > 12 {
				return false
			}
		}
	}
	return true
}

// Mods 是一轮里祝福叠出来的加成：百分数(伤害、移速、回灵、近战范围加多少，法宝、身法、法术冷却减多少)或点数(生命上限、
// 飞弹多穿几个敌人、每间房挡掉几次伤害)。全是 0 就是没有加成。
type Mods struct {
	Damage int `json:"damage,omitempty"`
	Speed  int `json:"speed,omitempty"`
	Haste  int `json:"haste,omitempty"`
	Pierce int `json:"pierce,omitempty"`
	Regen  int `json:"regen,omitempty"`
	Vigor  int `json:"vigor,omitempty"`
	Dodge  int `json:"dodge,omitempty"`
	Focus  int `json:"focus,omitempty"`
	Reach  int `json:"reach,omitempty"`
	Ward   int `json:"ward,omitempty"`
}

// 秘境合并加成和开局校验共用上限，回放仍拒绝越界的 Setup。
func (m Mods) clamped() Mods {
	return Mods{
		Damage: min(max(m.Damage, 0), 300),
		Speed:  min(max(m.Speed, 0), 300),
		Regen:  min(max(m.Regen, 0), 300),
		Reach:  min(max(m.Reach, 0), 300),
		Haste:  min(max(m.Haste, 0), 80),
		Dodge:  min(max(m.Dodge, 0), 80),
		Focus:  min(max(m.Focus, 0), 80),
		Pierce: min(max(m.Pierce, 0), 5),
		Vigor:  min(max(m.Vigor, 0), 500),
		Ward:   min(max(m.Ward, 0), 5),
	}
}

func (m Mods) valid() bool { return m == m.clamped() }

// FoeScale 是这间房敌人的强度：生命与伤害的百分数，0 按 100 算。
type FoeScale struct {
	HP  int `json:"hp,omitempty"`
	Dmg int `json:"dmg,omitempty"`
}

// Player 是主角。MP 以百分之一点计(灵力 100 点存成 10000)，速度是单位每帧。
type Player struct {
	X, Y      int
	R         int
	HP, MaxHP int
	MP, MaxMP int
	Speed     int
	Face      int
	Class     string
	Skill     SkillSpec
	Weapons   []string
	Slot      int
	Cool      int
	SkillCool int
	DodgeCool int
	Dash      int
	DashDir   int
	Shadow    int
	ShadowDir int
	Hurt      int
	Swing     int
	Blades    int
	Spin      int
	Regen     int
	Ward      int
}

// Foe 是一个敌人。State、T、A、N 由各自的行为解释(蓄力、冲撞方向、招式里第几发)；KX、KY 是被击退的速度。
type Foe struct {
	Id, X, Y, R int
	Kind        string
	HP, MaxHP   int
	State, T    int
	A, N        int
	Cool        int
	Touch       int
	BladeHit    int
	KX, KY      int
	Flash       int
	Slow        int
	Phase       int
	Pat         int

	// 只缓存静态规则，读回战局或种类变化时按 Kind 重建。
	specKind string
	spec     FoeSpec
}

func (e *Foe) rules() *FoeSpec {
	if e.specKind != e.Kind {
		e.specKind, e.spec = e.Kind, content.Foes[e.Kind]
	}
	return &e.spec
}

// Shot 是一发飞弹。Hostile 为真是敌人放的；Pierce 是还能再穿过几个敌人，Hit 记已经打中过的敌人。
type Shot struct {
	Id, X, Y, VX, VY, R int
	A                   int
	Dmg                 int
	Hostile             bool
	Life                int
	Pierce              int
	Splash              int
	Knock               int
	Slow                int
	Hit                 []int
	Kind                string
}

// Strike 是延迟落下的范围法术(如陨星坠)：Delay 倒计时到 0 时在 (X, Y) 半径 R 内爆发伤害。
type Strike struct {
	Id    int
	X, Y  int
	R     int
	Dmg   int
	Knock int
	Delay int
	Max   int
	Kind  string
}

// Drop 是地上的掉落：stone 灵石、heal 回血、mana 回灵力。
type Drop struct {
	Id   int
	Kind string
	X, Y int
	N    int
}

// Mark 是下一波敌人出现前地上的标记，MarkT 帧以后变成敌人。
type Mark struct {
	Kind string
	X, Y int
}

// Ev 是这一帧发生的事，只给画面用(打中、倒下、拾取、受伤……)，不参与规则。
type Ev struct {
	K    string
	X, Y int
	N    int
}

// Fight 是一间房的全部状态。
type Fight struct {
	Tick      int
	Rng       uint32
	W, H      int
	Solid     []bool
	Rocks     []bool
	BossX     int
	BossY     int
	P         Player
	Beast     *BeastState
	Foes      []*Foe
	Shots     []*Shot
	Strikes   []*Strike
	Drops     []*Drop
	Waves     [][]Group
	Wave      int
	Marks     []Mark
	MarkT     int
	NextId    int
	Kills     int
	Stones    int
	Taken     int
	Dealt     int
	WeaponDmg int
	SkillDmg  int
	BeastDmg  int
	Hits      int
	Combo     int
	PeakCombo int
	ComboTick int
	Prev      int
	Over      bool
	Won       bool
	Hash      uint32
	Events    []Ev
	Mods      Mods
	FoeHP     int
	FoeDmg    int

	// 仅 Replay 内部持有已退场的飞弹，逐帧调用 Step 的外部观察者仍可保留旧指针。
	spareShots []*Shot
}

// markTicks 是出怪标记亮多久；autoAimRange 是自动瞄准最远多少像素。
const (
	markTicks    = 50
	autoAimRange = 420
	touchCool    = 30
	beastOrbitPx = 36
	comboWindow  = 120
	hashStart    = 2166136261
	hashPrime    = 16777619
)

const (
	dmgWeapon = iota
	dmgSkill
	dmgBeast
)

// New 开一间房。种子为 0 时按 1 算。
func New(seed uint32, setup Setup) (*Fight, error) {
	if !setup.Valid() {
		return nil, ErrSetup
	}
	class := content.Classes[setup.Class]
	rows := content.Rooms[setup.Room]
	skill := class.Skill
	if setup.Skill != "" {
		skill, _ = SkillOfKind(setup.Skill)
	}
	if seed == 0 {
		seed = 1
	}
	f := &Fight{Rng: seed, H: len(rows), W: len(rows[0]), Waves: cloneWaves(setup.Waves), NextId: 1, Hash: hashStart}
	f.Solid = make([]bool, f.W*f.H)
	f.Rocks = make([]bool, f.W*f.H)
	px0, py0 := -1, -1
	for y, row := range rows {
		if len(row) != f.W {
			return nil, ErrSetup
		}
		for x := 0; x < f.W; x++ {
			switch row[x] {
			case '#':
				f.Solid[y*f.W+x] = true
			case 'o':
				f.Solid[y*f.W+x] = true
				f.Rocks[y*f.W+x] = true
			case 'P':
				px0, py0 = x, y
			case 'B':
				f.BossX, f.BossY = x*Tile+Tile/2, y*Tile+Tile/2
			}
		}
	}
	if px0 < 0 {
		return nil, ErrSetup
	}
	mods := setup.Mods
	maxHP := setup.PlayerMaxHP()
	f.P = Player{
		X: px0*Tile + Tile/2, Y: py0*Tile + Tile/2, R: px(content.Player.Radius),
		HP: maxHP, MaxHP: maxHP, MP: class.MP * 100, MaxMP: class.MP * 100,
		Speed: pxs(class.Speed) * (100 + mods.Speed) / 100, Face: 48, Class: setup.Class, Skill: skill,
		Weapons: append([]string(nil), setup.Weapons...),
		Regen:   (content.Player.MPRegen * 100 / FPS) * (100 + mods.Regen) / 100, Ward: mods.Ward,
	}
	f.Mods = mods
	f.FoeHP, f.FoeDmg = 100, 100
	if setup.Scale.HP > 0 {
		f.FoeHP = setup.Scale.HP
	}
	if setup.Scale.Dmg > 0 {
		f.FoeDmg = setup.Scale.Dmg
	}
	if setup.HP > 0 && setup.HP < maxHP {
		f.P.HP = setup.HP
	}
	if setup.MP > 0 && setup.MP < class.MP {
		f.P.MP = setup.MP * 100
	}
	if setup.Beast != nil {
		baseCD := 300 - setup.Beast.Stage*30
		if setup.Beast.Resonance {
			baseCD -= 30
		}
		orbit := px(beastOrbitPx)
		f.Beast = &BeastState{
			Kind:      setup.Beast.Kind,
			Power:     setup.Beast.Power,
			Stage:     setup.Beast.Stage,
			Resonance: setup.Beast.Resonance,
			X:         f.P.X + orbit*cosOf(0)/trig,
			Y:         f.P.Y + orbit*sinOf(0)/trig,
			CD:        baseCD / 2,
			MaxCD:     baseCD,
			Angle:     0,
		}
	}
	f.markWave()
	return f, nil
}

func (f *Fight) rand(n int) int {
	s := f.Rng
	s ^= s << 13
	s ^= s >> 17
	s ^= s << 5
	f.Rng = s
	return int(s % uint32(n))
}

func (f *Fight) ev(k string, x, y, n int) {
	f.Events = append(f.Events, Ev{K: k, X: x, Y: y, N: n})
}

func (f *Fight) solidAt(tx, ty int) bool {
	if tx < 0 || ty < 0 || tx >= f.W || ty >= f.H {
		return true
	}
	return f.Solid[ty*f.W+tx]
}

// blocked 判断半径 r 的圆放在 (x, y) 是否碰到墙或石头。
func (f *Fight) blocked(x, y, r int) bool {
	left, right := tileOf(x-r), tileOf(x+r)
	top, bottom := tileOf(y-r), tileOf(y+r)
	for ty := top; ty <= bottom; ty++ {
		for tx := left; tx <= right; tx++ {
			if !f.solidAt(tx, ty) {
				continue
			}
			cx := min(max(x, tx*Tile), tx*Tile+Tile)
			cy := min(max(y, ty*Tile), ty*Tile+Tile)
			if near(x, y, cx, cy, r-1) {
				return true
			}
		}
	}
	return false
}

// move 让半径 r 的圆走 (dx, dy)，先横后竖；撞墙时试着走一半、四分之一。hit 表示撞到了。
func (f *Fight) move(x, y, r, dx, dy int) (int, int, bool) {
	hit := false
	for i, step := 0, dx; i < 3 && step != 0; i, step = i+1, step/2 {
		if !f.blocked(x+step, y, r) {
			x += step
			break
		}
		hit = true
	}
	for i, step := 0, dy; i < 3 && step != 0; i, step = i+1, step/2 {
		if !f.blocked(x, y+step, r) {
			y += step
			break
		}
		hit = true
	}
	return x, y, hit
}

// markWave 在地上标出下一波敌人的位置：首领站在房间模板的 B 处，其余挑离主角至少五格的空地，彼此不重叠。
func (f *Fight) markWave() {
	if f.Wave >= len(f.Waves) {
		return
	}
	f.Marks = f.Marks[:0]
	for _, g := range f.Waves[f.Wave] {
		ai := content.Foes[g.Foe].AI
		f.Marks = slices.Grow(f.Marks, g.N)
		for n := 0; n < g.N; n++ {
			if ai == "boss" || (ai == "dummy" && n == 0) {
				f.Marks = append(f.Marks, Mark{Kind: g.Foe, X: f.BossX, Y: f.BossY})
				continue
			}
			x, y := f.freeSpot()
			f.Marks = append(f.Marks, Mark{Kind: g.Foe, X: x, Y: y})
		}
	}
	f.MarkT = markTicks
}

// freeSpot 随机挑一块离主角至少五格、离别的标记至少一格半的空地，挑两百次都不行就取最后一次的空地。
func (f *Fight) freeSpot() (int, int) {
	x, y := f.P.X, f.P.Y
	for try := 0; try < 200; try++ {
		tx, ty := 1+f.rand(f.W-2), 1+f.rand(f.H-2)
		if f.solidAt(tx, ty) {
			continue
		}
		x, y = tx*Tile+Tile/2, ty*Tile+Tile/2
		if near(x, y, f.P.X, f.P.Y, 5*Tile) {
			continue
		}
		crowded := false
		for _, m := range f.Marks {
			if near(x, y, m.X, m.Y, Tile*3/2) {
				crowded = true
				break
			}
		}
		if !crowded {
			return x, y
		}
	}
	return x, y
}

func (f *Fight) spawn(kind string, x, y int) *Foe {
	spec := content.Foes[kind]
	hp := max(1, spec.HP*f.FoeHP/100)
	e := &Foe{Id: f.NextId, Kind: kind, specKind: kind, spec: spec, X: x, Y: y, R: px(spec.Radius), HP: hp, MaxHP: hp}
	f.NextId++
	e.N = e.Id % 2
	e.Cool = 40 + f.rand(60)
	f.Foes = append(f.Foes, e)
	f.ev("spawn", x, y, 0)
	return e
}

// Step 走一帧。打完(赢、输或到时)以后什么都不做。
func (f *Fight) Step(in int) {
	if f.Over {
		return
	}
	f.Events = f.Events[:0]
	f.Tick++
	f.stepPlayer(in)
	f.stepBeast()
	n := len(f.Foes)
	for i := 0; i < n; i++ {
		if e := f.Foes[i]; e.HP > 0 {
			f.stepFoe(e)
		}
	}
	f.stepShots()
	f.stepStrikes()
	f.stepDrops()
	f.reap()
	if f.MarkT > 0 {
		if f.MarkT--; f.MarkT == 0 {
			f.Foes = slices.Grow(f.Foes, len(f.Marks))
			f.Events = slices.Grow(f.Events, len(f.Marks))
			for _, m := range f.Marks {
				f.spawn(m.Kind, m.X, m.Y)
			}
			f.Marks = f.Marks[:0]
			f.Wave++
		}
	} else if len(f.Foes) == 0 {
		if f.Wave < len(f.Waves) {
			f.markWave()
		} else {
			for _, d := range f.Drops {
				f.pick(d)
			}
			f.Drops = f.Drops[:0]
			f.Won, f.Over = true, true
		}
	}
	if f.P.HP <= 0 || f.Tick >= MaxTicks {
		f.Over = true
	}
	if f.Combo > 0 && f.Tick-f.ComboTick >= comboWindow {
		f.Combo = 0
	}
	f.mixHash()
}

func (f *Fight) mixHash() {
	h := f.Hash
	mix := func(v int) { h = (h ^ uint32(v)) * hashPrime }
	mix(f.Tick)
	mix(f.P.X)
	mix(f.P.Y)
	mix(f.P.HP)
	mix(f.P.MP)
	for _, e := range f.Foes {
		mix(e.X)
		mix(e.Y)
		mix(e.HP)
	}
	mix(len(f.Shots))
	if f.Beast != nil {
		mix(f.Beast.X)
		mix(f.Beast.Y)
		mix(f.Beast.CD)
		mix(f.Beast.Angle)
	}
	f.Hash = h
}

// stepBeast 更新场上灵兽同伴：绕主角平滑运转，冷却归零且场上有活敌时自动施放本命主动技。
func (f *Fight) stepBeast() {
	b := f.Beast
	if b == nil {
		return
	}
	if b.Flash > 0 {
		b.Flash--
	}
	if f.Tick%2 == 0 {
		b.Angle = (b.Angle + 1) & (Dirs - 1)
	}
	orbit := px(beastOrbitPx)
	b.X = f.P.X + orbit*cosOf(b.Angle)/trig
	b.Y = f.P.Y + orbit*sinOf(b.Angle)/trig
	if b.CD > 0 {
		b.CD--
	}
	if b.CD > 0 {
		return
	}
	var target *Foe
	bestD := 0
	for _, e := range f.Foes {
		if e.HP <= 0 {
			continue
		}
		d := dist2(e.X, e.Y, f.P.X, f.P.Y)
		if target == nil || d < bestD {
			target, bestD = e, d
		}
	}
	if target == nil {
		return
	}
	potency := func(base int) int {
		if b.Resonance {
			return base * 120 / 100
		}
		return base
	}
	b.CD = b.MaxCD
	b.Flash = 24
	switch b.Kind {
	case "baihu":
		a := angleOf(target.X-b.X, target.Y-b.Y)
		dmg := potency(14 + b.Power/2)
		f.shoot(b.X, b.Y, px(6), a, 760, 7, dmg, 65, 2, false, "beast_baihu")
		f.ev("beast_cast", b.X, b.Y, 0)
	case "lu":
		if f.P.HP < f.P.MaxHP {
			heal := potency(8 + b.Power/4)
			healed := min(f.P.MaxHP-f.P.HP, heal)
			f.P.HP += healed
			f.ev("beast_heal", f.P.X, f.P.Y, healed)
		} else {
			a := angleOf(target.X-b.X, target.Y-b.Y)
			dmg := potency(10 + b.Power/3)
			f.shoot(b.X, b.Y, px(6), a, 580, 6, dmg, 65, 0, false, "beast_lu")
			f.ev("beast_cast", b.X, b.Y, 1)
		}
	case "gui":
		if f.P.Ward < 3 {
			f.P.Ward++
		}
		reachPx := potency(64)
		reach := px(reachPx)
		knock := potency(520)
		for _, e := range f.Foes {
			if e.HP <= 0 || !near(e.X, e.Y, f.P.X, f.P.Y, reach+e.R) {
				continue
			}
			spec := e.rules()
			if spec.AI != "boss" && spec.AI != "turret" && spec.AI != "dummy" {
				a := angleOf(e.X-f.P.X, e.Y-f.P.Y)
				e.KX, e.KY = pxs(knock)*cosOf(a)/trig, pxs(knock)*sinOf(a)/trig
			}
		}
		kept := f.Shots[:0]
		for _, sh := range f.Shots {
			if sh.Hostile && near(sh.X, sh.Y, f.P.X, f.P.Y, reach+sh.R) {
				f.ev("deflect", sh.X, sh.Y, 0)
				f.retireShot(sh)
				continue
			}
			kept = append(kept, sh)
		}
		f.Shots = kept
		f.ev("beast_guard", f.P.X, f.P.Y, reachPx)
	case "que":
		a := angleOf(target.X-b.X, target.Y-b.Y)
		dmg := potency(7 + b.Power/4)
		for i := 0; i < 3; i++ {
			dir := (a + (2*i-2)*4/2) & (Dirs - 1)
			f.shoot(b.X, b.Y, px(6), dir, 580, 6, dmg, 60, 0, false, "beast_que")
		}
		f.ev("beast_cast", b.X, b.Y, 3)
	case "yuan":
		cx, cy := f.P.X, f.P.Y
		if near(target.X, target.Y, f.P.X, f.P.Y, px(180)) {
			cx, cy = target.X, target.Y
		}
		reach := px(80)
		dmg := potency(12 + b.Power/2)
		knock := potency(700)
		for _, e := range f.Foes {
			if e.HP > 0 && near(e.X, e.Y, cx, cy, reach+e.R) {
				f.hitFoeFrom(e, dmg, angleOf(e.X-cx, e.Y-cy), knock, dmgBeast)
			}
		}
		f.ev("beast_slam", cx, cy, 80)
	case "hu":
		a := angleOf(target.X-b.X, target.Y-b.Y)
		dmg := potency(11 + b.Power/3)
		for i := 0; i < 2; i++ {
			dir := (a + (2*i-1)*2) & (Dirs - 1)
			sh := f.shoot(b.X, b.Y, px(6), dir, 520, 6, dmg, 70, 1, false, "beast_hu")
			sh.Slow = 120
		}
		f.ev("beast_cast", b.X, b.Y, 5)
	}
}

func (f *Fight) stepPlayer(in int) {
	p := &f.P
	moveDir, aim, buttons := unpack(in)
	pressed := buttons &^ f.Prev
	f.Prev = buttons
	for _, t := range []*int{&p.Cool, &p.SkillCool, &p.DodgeCool, &p.Hurt, &p.Swing} {
		if *t > 0 {
			*t--
		}
	}
	p.MP = min(p.MaxMP, p.MP+p.Regen)
	if aim >= 0 {
		p.Face = aim
	} else if e := f.nearestFoe(); e != nil {
		p.Face = angleOf(e.X-p.X, e.Y-p.Y)
	} else if moveDir >= 0 {
		p.Face = moveDir
	}
	dodge := content.Player.Dodge
	if pressed&BtnDodge != 0 && p.DodgeCool == 0 && p.Dash == 0 && p.Shadow == 0 {
		p.Dash, p.DashDir, p.DodgeCool = dodge.Ticks, p.Face, dodge.Cooldown*(100-f.Mods.Dodge)/100
		if moveDir >= 0 {
			p.DashDir = moveDir
		}
		f.ev("dodge", p.X, p.Y, p.DashDir)
	}
	if p.Shadow > 0 {
		f.stepShadow(p.Skill)
	} else if p.Dash > 0 {
		sp := pxs(dodge.Speed)
		p.X, p.Y, _ = f.move(p.X, p.Y, p.R, sp*cosOf(p.DashDir)/trig, sp*sinOf(p.DashDir)/trig)
		p.Dash--
	} else if moveDir >= 0 {
		p.X, p.Y, _ = f.move(p.X, p.Y, p.R, p.Speed*cosOf(moveDir)/trig, p.Speed*sinOf(moveDir)/trig)
	}
	if pressed&BtnSwap != 0 && len(p.Weapons) > 1 {
		p.Slot = 1 - p.Slot
		p.Cool = max(p.Cool, 8)
		f.ev("swap", p.X, p.Y, p.Slot)
	}
	if buttons&BtnAttack != 0 && p.Cool == 0 && p.Dash == 0 && p.Shadow == 0 {
		f.fire()
	}
	skill := p.Skill
	if pressed&BtnSkill != 0 && p.SkillCool == 0 && p.Dash == 0 && p.Shadow == 0 {
		if p.MP >= skill.Cost*100 {
			f.cast(skill)
		} else {
			f.ev("dry", p.X, p.Y, 0)
		}
	}
	if p.Blades > 0 {
		f.stepBlades(skill)
	}
}

// nearestFoe 是自动瞄准的目标：自动瞄准范围内最近的敌人，一样近取先出场的。
func (f *Fight) nearestFoe() *Foe {
	var best *Foe
	bestD := px(autoAimRange) * px(autoAimRange)
	for _, e := range f.Foes {
		if e.HP <= 0 {
			continue
		}
		if d := dist2(e.X, e.Y, f.P.X, f.P.Y); d < bestD {
			best, bestD = e, d
		}
	}
	return best
}

// fire 用手上的法宝出手：近战挥砍扇形，顺手打掉扇形里的敌方飞弹；远程按发数散开放飞弹，灵力不够时只提示。
func (f *Fight) fire() {
	p := &f.P
	w := content.Weapons[p.Weapons[p.Slot]]
	dmg := w.Damage * (100 + f.Mods.Damage) / 100
	cool := max(4, w.Cooldown*(100-f.Mods.Haste)/100)
	if w.Kind == "melee" {
		p.Cool, p.Swing = cool, 10
		f.ev("swing", p.X, p.Y, p.Face)
		reach := px(w.Range) * (100 + f.Mods.Reach) / 100
		for _, e := range f.Foes {
			if e.HP <= 0 || !near(e.X, e.Y, p.X, p.Y, reach+e.R) {
				continue
			}
			a := angleOf(e.X-p.X, e.Y-p.Y)
			if angleGap(a, p.Face) <= w.Arc || near(e.X, e.Y, p.X, p.Y, p.R+e.R) {
				f.hitFoe(e, dmg, a, w.Knock)
			}
		}
		kept := f.Shots[:0]
		for _, s := range f.Shots {
			if s.Hostile && near(s.X, s.Y, p.X, p.Y, reach+s.R) && angleGap(angleOf(s.X-p.X, s.Y-p.Y), p.Face) <= w.Arc {
				f.ev("deflect", s.X, s.Y, 0)
				f.retireShot(s)
				continue
			}
			kept = append(kept, s)
		}
		f.Shots = kept
		return
	}
	if p.MP < w.Cost*100 {
		p.Cool = 10
		f.ev("dry", p.X, p.Y, 0)
		return
	}
	p.MP -= w.Cost * 100
	p.Cool = cool
	kind := p.Weapons[p.Slot]
	for i := 0; i < w.Count; i++ {
		a := (p.Face + (2*i-(w.Count-1))*w.Spread/2) & (Dirs - 1)
		sh := f.shoot(p.X, p.Y, p.R, a, w.Speed, w.Radius, dmg, w.Life, w.Pierce+f.Mods.Pierce, false, kind)
		sh.Splash = px(w.Splash)
		sh.Knock = w.Knock
	}
	f.ev("shoot", p.X, p.Y, p.Face)
}

// shoot 从半径 r 的身体边上朝方向 a 放一发飞弹。
func (f *Fight) shoot(x, y, r, a, speed, radius, dmg, life, pierce int, hostile bool, kind string) *Shot {
	sp := pxs(speed)
	off := r + px(2)
	var s *Shot
	if n := len(f.spareShots); n > 0 {
		s = f.spareShots[n-1]
		f.spareShots = f.spareShots[:n-1]
	} else {
		s = new(Shot)
	}
	*s = Shot{
		Id: f.NextId, X: x + off*cosOf(a)/trig, Y: y + off*sinOf(a)/trig, VX: sp * cosOf(a) / trig, VY: sp * sinOf(a) / trig,
		R: px(radius), A: a, Dmg: dmg, Hostile: hostile, Life: life, Pierce: pierce, Kind: kind,
	}
	f.Shots = append(f.Shots, s)
	f.NextId++
	return s
}

// cast 放流派法术。
func (f *Fight) cast(s SkillSpec) {
	p := &f.P
	p.MP -= s.Cost * 100
	p.SkillCool = s.Cooldown * (100 - f.Mods.Focus) / 100
	dmg := s.Damage * (100 + f.Mods.Damage) / 100
	f.ev("cast", p.X, p.Y, 0)
	switch s.Kind {
	case "quake":
		reach := px(s.Radius)
		for _, e := range f.Foes {
			if e.HP > 0 && near(e.X, e.Y, p.X, p.Y, reach+e.R) {
				f.hitFoeFrom(e, dmg, angleOf(e.X-p.X, e.Y-p.Y), s.Knock, dmgSkill)
			}
		}
		kept := f.Shots[:0]
		for _, sh := range f.Shots {
			if sh.Hostile && near(sh.X, sh.Y, p.X, p.Y, reach) {
				f.retireShot(sh)
				continue
			}
			kept = append(kept, sh)
		}
		f.Shots = kept
		p.Hurt = max(p.Hurt, 20)
	case "nova":
		for i := 0; i < s.Count; i++ {
			f.shoot(p.X, p.Y, p.R, i*Dirs/s.Count, s.Speed, s.Radius, dmg, s.Life, 0, false, "fire")
		}
	case "blades":
		p.Blades = s.Ticks
	case "frost_ring":
		reach := px(s.Radius)
		for _, e := range f.Foes {
			if e.HP > 0 && near(e.X, e.Y, p.X, p.Y, reach+e.R) {
				f.hitFoeFrom(e, dmg, angleOf(e.X-p.X, e.Y-p.Y), s.Knock, dmgSkill)
				if e.HP > 0 && s.Ticks > e.Slow {
					e.Slow = s.Ticks
				}
			}
		}
		kept := f.Shots[:0]
		for _, sh := range f.Shots {
			if sh.Hostile && near(sh.X, sh.Y, p.X, p.Y, reach) {
				f.retireShot(sh)
				continue
			}
			kept = append(kept, sh)
		}
		f.Shots = kept
		f.ev("frost", p.X, p.Y, s.Radius)
	case "thunder_seal":
		reach, splash := px(s.Radius), px(s.Splash)
		targets := make([]*Foe, 0, len(f.Foes))
		for _, e := range f.Foes {
			if e.HP > 0 && near(e.X, e.Y, p.X, p.Y, reach+e.R) {
				targets = append(targets, e)
			}
		}
		slices.SortFunc(targets, func(a, b *Foe) int {
			if c := cmp.Compare(dist2(a.X, a.Y, p.X, p.Y), dist2(b.X, b.Y, p.X, p.Y)); c != 0 {
				return c
			}
			return cmp.Compare(a.Id, b.Id)
		})
		if len(targets) > s.Count {
			targets = targets[:s.Count]
		}
		for _, e := range targets {
			if e.HP <= 0 {
				continue
			}
			f.hitFoeFrom(e, dmg, angleOf(e.X-p.X, e.Y-p.Y), 0, dmgSkill)
			f.ev("strike", e.X, e.Y, dmg)
			if splash > 0 {
				for _, o := range f.Foes {
					if o != e && o.HP > 0 && near(e.X, e.Y, o.X, o.Y, splash+o.R) {
						f.hitFoeFrom(o, dmg/2, angleOf(o.X-e.X, o.Y-e.Y), 0, dmgSkill)
					}
				}
			}
		}
	case "lotus_ward":
		healed := min(p.MaxHP, p.HP+p.MaxHP*s.Heal/100) - p.HP
		p.HP += healed
		p.Ward = min(p.Ward+s.Ward, 5)
		reach := px(s.Radius)
		for _, e := range f.Foes {
			if e.HP > 0 && near(e.X, e.Y, p.X, p.Y, reach+e.R) {
				spec := e.rules()
				if s.Knock > 0 && spec.AI != "boss" && spec.AI != "turret" && spec.AI != "dummy" {
					a := angleOf(e.X-p.X, e.Y-p.Y)
					e.KX, e.KY = pxs(s.Knock)*cosOf(a)/trig, pxs(s.Knock)*sinOf(a)/trig
				}
			}
		}
		kept := f.Shots[:0]
		for _, sh := range f.Shots {
			if sh.Hostile && near(sh.X, sh.Y, p.X, p.Y, reach) {
				f.retireShot(sh)
				continue
			}
			kept = append(kept, sh)
		}
		f.Shots = kept
		p.Hurt = max(p.Hurt, 20)
		f.ev("lotus", p.X, p.Y, healed)
	case "meteor_fall":
		reach, blastR := px(s.Radius), px(s.Splash)
		targets := make([]*Foe, 0, len(f.Foes))
		for _, e := range f.Foes {
			if e.HP > 0 && near(e.X, e.Y, p.X, p.Y, reach+e.R) {
				targets = append(targets, e)
			}
		}
		slices.SortFunc(targets, func(a, b *Foe) int {
			if c := cmp.Compare(dist2(a.X, a.Y, p.X, p.Y), dist2(b.X, b.Y, p.X, p.Y)); c != 0 {
				return c
			}
			return cmp.Compare(a.Id, b.Id)
		})
		for i := 0; i < s.Count; i++ {
			var sx, sy int
			if len(targets) > 0 {
				t := targets[i%len(targets)]
				sx, sy = t.X, t.Y
				if i >= len(targets) {
					ang := (p.Face + i*21) & (Dirs - 1)
					off := px(28)
					sx = min(max(sx+off*cosOf(ang)/trig, Tile), (f.W-1)*Tile)
					sy = min(max(sy+off*sinOf(ang)/trig, Tile), (f.H-1)*Tile)
				}
			} else {
				off := px(90 + i*60)
				sx = min(max(p.X+off*cosOf(p.Face)/trig, Tile), (f.W-1)*Tile)
				sy = min(max(p.Y+off*sinOf(p.Face)/trig, Tile), (f.H-1)*Tile)
			}
			delay := s.Ticks + i*10
			f.Strikes = append(f.Strikes, &Strike{
				Id: f.NextId, X: sx, Y: sy, R: blastR, Dmg: dmg, Knock: s.Knock, Delay: delay, Max: delay, Kind: "meteor",
			})
			f.NextId++
			f.ev("meteor_mark", sx, sy, s.Splash)
		}
	case "shadow_step":
		p.Shadow = s.Ticks
		p.ShadowDir = p.Face
		p.Hurt = max(p.Hurt, s.Ticks+12)
		f.ev("shadow", p.X, p.Y, p.ShadowDir)
	case "sword_rain":
		var target *Foe
		bestD := 0
		for _, e := range f.Foes {
			if e.HP <= 0 {
				continue
			}
			a := angleOf(e.X-p.X, e.Y-p.Y)
			if angleGap(a, p.Face) > 12 {
				continue
			}
			d := dist2(e.X, e.Y, p.X, p.Y)
			if target == nil || d < bestD {
				target, bestD = e, d
			}
		}
		tx := p.X + px(220)*cosOf(p.Face)/trig
		ty := p.Y + px(220)*sinOf(p.Face)/trig
		if target != nil {
			tx, ty = target.X, target.Y
			if near(tx, ty, p.X, p.Y, px(90)) {
				fa := p.Face
				if tx != p.X || ty != p.Y {
					fa = angleOf(tx-p.X, ty-p.Y)
				}
				tx = p.X + px(160)*cosOf(fa)/trig
				ty = p.Y + px(160)*sinOf(fa)/trig
			}
		}
		perp := (p.Face + 16) & (Dirs - 1)
		off := px(6)
		for i := 0; i < s.Count; i++ {
			lat := 2*i - (s.Count - 1)
			latOff := lat * px(5)
			backOff := abs(lat) * px(2)
			sx := p.X + latOff*cosOf(perp)/trig - backOff*cosOf(p.Face)/trig
			sy := p.Y + latOff*sinOf(perp)/trig - backOff*sinOf(p.Face)/trig
			dir := p.Face
			if tx != sx || ty != sy {
				dir = angleOf(tx-sx, ty-sy)
			}
			ox, oy := sx+off*cosOf(dir)/trig, sy+off*sinOf(dir)/trig
			if f.solidAt(tileOf(sx), tileOf(sy)) || f.solidAt(tileOf(ox), tileOf(oy)) {
				sx, sy = p.X, p.Y
				dir = (p.Face + lat/3) & (Dirs - 1)
			}
			f.shoot(sx, sy, px(4), dir, s.Speed, s.Radius, dmg, s.Life, s.Pierce+f.Mods.Pierce, false, "sword_rain")
		}
		f.ev("sword_rain", p.X, p.Y, p.Face)
	case "void_nova":
		reach := px(s.Radius)
		for _, e := range f.Foes {
			if e.HP > 0 && near(e.X, e.Y, p.X, p.Y, reach+e.R) {
				f.hitFoeFrom(e, dmg, angleOf(e.X-p.X, e.Y-p.Y), s.Knock, dmgSkill)
				if e.HP > 0 && s.Ticks > e.Slow {
					e.Slow = s.Ticks
				}
			}
		}
		kept := f.Shots[:0]
		for _, sh := range f.Shots {
			if sh.Hostile && near(sh.X, sh.Y, p.X, p.Y, reach+sh.R) {
				f.ev("deflect", sh.X, sh.Y, 0)
				f.retireShot(sh)
				continue
			}
			kept = append(kept, sh)
		}
		f.Shots = kept
		p.Hurt = max(p.Hurt, 18)
		f.ev("void_nova", p.X, p.Y, s.Radius)
	}
}

// stepShadow 踏影连斩的一帧：沿锁定方向高速穿刺，每隔数帧向身周斩出连击并斩碎近身敌弹。
func (f *Fight) stepShadow(s SkillSpec) {
	p := &f.P
	sp := pxs(s.Speed)
	p.X, p.Y, _ = f.move(p.X, p.Y, p.R, sp*cosOf(p.ShadowDir)/trig, sp*sinOf(p.ShadowDir)/trig)
	stepEvery := max(1, s.Ticks/max(1, s.Count))
	if (p.Shadow-1)%stepEvery == 0 {
		dmg := s.Damage * (100 + f.Mods.Damage) / 100
		reach := px(s.Radius)
		for _, e := range f.Foes {
			if e.HP > 0 && near(e.X, e.Y, p.X, p.Y, reach+e.R) {
				f.hitFoeFrom(e, dmg, p.ShadowDir, s.Knock, dmgSkill)
			}
		}
		kept := f.Shots[:0]
		for _, sh := range f.Shots {
			if sh.Hostile && near(sh.X, sh.Y, p.X, p.Y, reach+sh.R) {
				f.ev("deflect", sh.X, sh.Y, 0)
				f.retireShot(sh)
				continue
			}
			kept = append(kept, sh)
		}
		f.Shots = kept
		f.ev("shadow_slash", p.X, p.Y, p.ShadowDir)
	}
	p.Shadow--
}

func (f *Fight) stepStrikes() {
	if len(f.Strikes) == 0 {
		return
	}
	kept := f.Strikes[:0]
	for _, st := range f.Strikes {
		st.Delay--
		if st.Delay > 0 {
			kept = append(kept, st)
			continue
		}
		for _, e := range f.Foes {
			if e.HP > 0 && near(e.X, e.Y, st.X, st.Y, st.R+e.R) {
				f.hitFoeFrom(e, st.Dmg, angleOf(e.X-st.X, e.Y-st.Y), st.Knock, dmgSkill)
			}
		}
		f.ev("meteor", st.X, st.Y, st.R/Scale)
	}
	f.Strikes = kept
}

// stepBlades 转一格剑阵：每把飞剑碰到的敌人受伤(同一个敌人隔 Rehit 帧才再挨一下)，碰到的敌方飞弹打掉。
func (f *Fight) stepBlades(s SkillSpec) {
	p := &f.P
	p.Blades--
	p.Spin = (p.Spin + 2) & (Dirs - 1)
	orbit, br := px(s.Orbit), px(s.Radius)
	dmg := s.Damage * (100 + f.Mods.Damage) / 100
	for k := 0; k < s.Count; k++ {
		a := (p.Spin + k*Dirs/s.Count) & (Dirs - 1)
		bx, by := p.X+orbit*cosOf(a)/trig, p.Y+orbit*sinOf(a)/trig
		for _, e := range f.Foes {
			if e.HP > 0 && e.BladeHit == 0 && near(bx, by, e.X, e.Y, br+e.R) {
				f.hitFoeFrom(e, dmg, a, 0, dmgSkill)
				e.BladeHit = s.Rehit
			}
		}
		kept := f.Shots[:0]
		for _, sh := range f.Shots {
			if sh.Hostile && near(sh.X, sh.Y, bx, by, br+sh.R) {
				f.retireShot(sh)
				continue
			}
			kept = append(kept, sh)
		}
		f.Shots = kept
	}
}

func shotDamageSource(kind string) int {
	if kind == "fire" || kind == "sword_rain" {
		return dmgSkill
	}
	if strings.HasPrefix(kind, "beast_") {
		return dmgBeast
	}
	return dmgWeapon
}

// hitFoe 打中一个敌人；knock 大于 0 时朝方向 a 击退(首领与原地不动的不被击退)。
// 首领若带有阵眼护体(ShieldPct)，场上每存活一个对应阵眼减伤相应百分比(至多减免七成五)。
func (f *Fight) hitFoe(e *Foe, dmg, a, knock int) {
	f.hitFoeFrom(e, dmg, a, knock, dmgWeapon)
}

func (f *Fight) hitFoeFrom(e *Foe, dmg, a, knock, src int) {
	if e.HP <= 0 {
		return
	}
	spec := e.rules()
	if spec.AI == "boss" && spec.Boss != nil && spec.Boss.Summon.ShieldPct > 0 {
		nodes := 0
		for _, o := range f.Foes {
			if o.HP > 0 && o.Kind == spec.Boss.Summon.Kind {
				nodes++
			}
		}
		if nodes > 0 {
			red := min(nodes*spec.Boss.Summon.ShieldPct, 75)
			dmg = max(1, dmg*(100-red)/100)
		}
	}
	e.HP -= dmg
	f.Dealt += dmg
	switch src {
	case dmgSkill:
		f.SkillDmg += dmg
	case dmgBeast:
		f.BeastDmg += dmg
	default:
		f.WeaponDmg += dmg
	}
	f.Hits++
	if f.Combo > 0 && f.Tick-f.ComboTick >= comboWindow {
		f.Combo = 1
	} else {
		f.Combo++
	}
	f.ComboTick = f.Tick
	if f.Combo > f.PeakCombo {
		f.PeakCombo = f.Combo
	}
	e.Flash = 6
	f.ev("hit", e.X, e.Y, dmg)
	if knock > 0 && spec.AI != "boss" && spec.AI != "turret" && spec.AI != "dummy" {
		e.KX, e.KY = pxs(knock)*cosOf(a)/trig, pxs(knock)*sinOf(a)/trig
	}
}

// hurt 主角受伤；冲刺中、踏影中或刚受过伤(无敌帧)时不受。
func (f *Fight) hurt(dmg int) bool {
	p := &f.P
	if p.Hurt > 0 || p.Dash > 0 || p.Shadow > 0 {
		return false
	}
	if p.Ward > 0 {
		p.Ward--
		p.Hurt = content.Player.Iframes
		f.ev("ward", p.X, p.Y, 0)
		return true
	}
	p.HP = max(p.HP-dmg, 0)
	f.Taken += dmg
	f.Combo = 0
	f.ComboTick = 0
	p.Hurt = content.Player.Iframes
	f.ev("hurt", p.X, p.Y, dmg)
	return true
}

func (f *Fight) retireShot(s *Shot) {
	if f.spareShots != nil {
		f.spareShots = append(f.spareShots, s)
	}
}

func (f *Fight) stepShots() {
	p := &f.P
	kept := f.Shots[:0]
	for _, s := range f.Shots {
		s.X += s.VX
		s.Y += s.VY
		s.Life--
		if s.Life <= 0 || f.solidAt(tileOf(s.X), tileOf(s.Y)) {
			f.ev("fizzle", s.X, s.Y, 0)
			f.retireShot(s)
			continue
		}
		if s.Hostile {
			if near(s.X, s.Y, p.X, p.Y, s.R+p.R-px(2)) && f.hurt(s.Dmg) {
				f.retireShot(s)
				continue
			}
			kept = append(kept, s)
			continue
		}
		alive := true
		for _, e := range f.Foes {
			if e.HP <= 0 || !near(s.X, s.Y, e.X, e.Y, s.R+e.R) || containsId(s.Hit, e.Id) {
				continue
			}
			src := shotDamageSource(s.Kind)
			f.hitFoeFrom(e, s.Dmg, s.A, s.Knock, src)
			if s.Slow > 0 && e.HP > 0 && s.Slow > e.Slow {
				e.Slow = s.Slow
			}
			if s.Splash > 0 {
				for _, o := range f.Foes {
					if o != e && o.HP > 0 && near(s.X, s.Y, o.X, o.Y, s.Splash+o.R) {
						f.hitFoeFrom(o, s.Dmg/2, s.A, 0, src)
					}
				}
				f.ev("blast", s.X, s.Y, 0)
			}
			if s.Pierce <= 0 {
				f.retireShot(s)
				alive = false
				break
			}
			s.Pierce--
			s.Hit = append(s.Hit, e.Id)
		}
		if alive {
			kept = append(kept, s)
		}
	}
	f.Shots = kept
}

func containsId(ids []int, id int) bool {
	for _, v := range ids {
		if v == id {
			return true
		}
	}
	return false
}

func (f *Fight) stepDrops() {
	reach := f.P.R + px(content.Player.Pickup)
	kept := f.Drops[:0]
	for _, d := range f.Drops {
		if near(d.X, d.Y, f.P.X, f.P.Y, reach) {
			f.pick(d)
			continue
		}
		kept = append(kept, d)
	}
	f.Drops = kept
}

func (f *Fight) pick(d *Drop) {
	p := &f.P
	switch d.Kind {
	case "stone":
		f.Stones += d.N
	case "heal":
		p.HP = min(p.MaxHP, p.HP+d.N)
	case "mana":
		p.MP = min(p.MaxMP, p.MP+d.N*100)
	}
	f.ev("pick", d.X, d.Y, d.N)
}

// reap 收走倒下的敌人并掉落：首领掉十块灵石；小怪三成五掉灵石，一成回血，一成三回灵力。
func (f *Fight) reap() {
	dead := false
	for _, e := range f.Foes {
		if e.HP <= 0 {
			dead = true
			if spec := e.rules(); spec.AI == "boss" && spec.Boss != nil && spec.Boss.Summon.ShieldPct > 0 {
				for _, o := range f.Foes {
					if o.HP > 0 && o.Kind == spec.Boss.Summon.Kind {
						o.HP = 0
					}
				}
			}
		}
	}
	if !dead {
		return
	}
	kept := f.Foes[:0]
	for _, e := range f.Foes {
		if e.HP > 0 {
			kept = append(kept, e)
			continue
		}
		f.Kills++
		f.ev("die", e.X, e.Y, 0)
		if e.rules().AI == "boss" {
			f.drop("stone", e.X, e.Y, 10)
			continue
		}
		switch r := f.rand(100); {
		case r < 35:
			f.drop("stone", e.X, e.Y, 1+f.rand(2))
		case r < 45:
			f.drop("heal", e.X, e.Y, 12)
		case r < 58:
			f.drop("mana", e.X, e.Y, 20)
		}
	}
	f.Foes = kept
}

func (f *Fight) drop(kind string, x, y, n int) {
	f.Drops = append(f.Drops, &Drop{Id: f.NextId, Kind: kind, X: x, Y: y, N: n})
	f.NextId++
}

// Summary 是一间房打完(或打到这里)的要点与逐帧校验和，黄金回放按它核对两边的规则一致。
type Summary struct {
	Tick   int    `json:"tick"`
	HP     int    `json:"hp"`
	MP     int    `json:"mp"`
	X      int    `json:"x"`
	Y      int    `json:"y"`
	Kills  int    `json:"kills"`
	Stones int    `json:"stones"`
	Taken  int    `json:"taken"`
	Dealt  int    `json:"dealt"`
	Wave   int    `json:"wave"`
	Foes   int    `json:"foes"`
	Over   bool   `json:"over"`
	Won    bool   `json:"won"`
	Hash   uint32 `json:"hash"`
}

func (f *Fight) Summary() Summary {
	return Summary{Tick: f.Tick, HP: f.P.HP, MP: f.P.MP, X: f.P.X, Y: f.P.Y, Kills: f.Kills, Stones: f.Stones,
		Taken: f.Taken, Dealt: f.Dealt, Wave: f.Wave, Foes: len(f.Foes), Over: f.Over, Won: f.Won, Hash: f.Hash}
}

// Replay 按操作记录重放一间房。帧数超过上限、输入越界、打完以后还有操作都算不合法。
func Replay(seed uint32, setup Setup, inputs []int) (*Fight, error) {
	if len(inputs) > MaxTicks {
		return nil, ErrReplay
	}
	f, err := New(seed, setup)
	if err != nil {
		return nil, err
	}
	f.spareShots = []*Shot{}
	for _, in := range inputs {
		moveDir, aim, _ := unpack(in)
		if in < 0 || in >= 1<<18 || moveDir >= Dirs || aim >= Dirs || f.Over {
			return nil, ErrReplay
		}
		f.Step(in)
	}
	f.spareShots = nil
	return f, nil
}
