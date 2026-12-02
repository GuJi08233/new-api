package dungeon

import "slices"

// 单场战斗上限及问道主角共用的流派、功法、法宝、丹符查询助手。
const (
	BattleMaxDeck    = 40
	BattleMaxEnemies = 3
	BattleMaxScale   = 2000
	BattleMaxHP      = 999
	// BattleMaxStrength、BattleMaxBlock 是开战时力量与护甲的上限。
	BattleMaxStrength = 10
	BattleMaxBlock    = 99
)

// ClassHP 是流派的初始最大生命。
func ClassHP(class string) int { return classStats[class].HP }

// StarterDeck 返回流派的初始牌组，流派不认识时为空。
func StarterDeck(class string) []Card {
	cards := make([]Card, 0, len(starterDecks[class]))
	for _, id := range starterDecks[class] {
		cards = append(cards, Card{Id: id})
	}
	return cards
}

// ClassRelic 返回流派的本命法宝。
func ClassRelic(class string) string { return classStats[class].Relic }

// IsClass 表示 class 是一个流派。
func IsClass(class string) bool {
	_, ok := classStats[class]
	return ok
}

// CardRarity 返回功法的稀有度，不认识的功法返回 -1。
func CardRarity(id string) int {
	if d := cardDefs[id]; d != nil {
		return d.Rarity
	}
	return -1
}

// Upgradable 表示这张功法还能参悟(升级)。
func Upgradable(c Card) bool { return cardDefs[c.Id] != nil && upgradable(c) }

// IsRelic 表示 id 是一件法宝(含各流派的本命法宝)。
func IsRelic(id string) bool { return slices.Contains(Relics(), id) }

// IsPotion 表示 id 是一种丹符。
func IsPotion(id string) bool { return slices.Contains(potionList, id) }

// Potions 是所有丹符，按固定顺序。
func Potions() []string { return slices.Clone(potionList) }

// PotionSlotsWith 是带着这些法宝时的丹符栏格数。
func PotionSlotsWith(relics []string) int {
	if slices.Contains(relics, RelicPotionBelt) {
		return 4
	}
	return 3
}

// DeckViews 是一组功法在页面上的样子，附带参悟(升级)之后的预览。
func DeckViews(cards []Card) []CardView { return deckViews(cards) }
