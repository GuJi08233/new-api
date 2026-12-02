package dungeon

// 保留问道历练、战斗与存档迁移共用的节点、天赋与局中状态结构。
const (
	NodeCombat = "combat"
	NodeElite  = "elite"
	NodeBoss   = "boss"
)

const (
	TalentVitality = "vitality"
	TalentPurse    = "purse"
	TalentDrill    = "drill"
	TalentPotion   = "potion"
	TalentHaggle   = "haggle"
	TalentMedic    = "medic"
	TalentRelic    = "relic"
)

// Run 保留兼容问道单场战斗与测试夹具的最小状态结构。
type Run struct {
	Potions []string `json:"potions"`
}

func upgradable(c Card) bool {
	d := c.def()
	return d != nil && !c.Up && d.Type != TypeCurse
}
