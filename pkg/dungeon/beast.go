package dungeon

// 灵兽：问道历练里跟着主角出战的灵兽招式常量与通信结构。

// 灵兽的招式。
const (
	BeastStrike = "strike" // 扑击一个随机敌人，Power 点伤害
	BeastHeal   = "heal"   // 给主角回复 Power/2 点生命(至少 1 点)
	BeastGuard  = "guard"  // 给主角 Power 点护甲
	BeastBurn   = "burn"   // 给所有敌人 Power/4 层灼烧(至少 1 层)
	BeastMaul   = "maul"   // 重击一个随机敌人 Power/2 点伤害(至少 1 点)，再给它 1 层虚弱
	BeastSweep  = "sweep"  // 对所有敌人各 Power/2 点伤害(至少 1 点)
	// BattleMaxBeastPower 是灵兽力道的上限。
	BattleMaxBeastPower = 99
)

// BeastMoves 是全部招式。
var BeastMoves = []string{BeastStrike, BeastHeal, BeastGuard, BeastBurn, BeastMaul, BeastSweep}

// BattleBeast 是一场战斗里出战的灵兽：Kind 是种类(页面显示用)，Move 是招式，Power 是力道。
type BattleBeast struct {
	Kind  string `json:"kind"`
	Move  string `json:"move"`
	Power int    `json:"power"`
}
