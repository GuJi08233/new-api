package dungeon

// CardView 是页面上的一张功法展示卡片。
type CardView struct {
	Id      string   `json:"id"`
	Up      bool     `json:"up,omitempty"`
	Type    string   `json:"type"`
	Rarity  int      `json:"rarity"`
	Class   string   `json:"class"`
	Cost    int      `json:"cost"`
	Target  int      `json:"target"`
	Exhaust bool     `json:"exhaust,omitempty"`
	Fx      []FxView `json:"fx"`
	Upgrade *CardView `json:"upgrade,omitempty"`
}

// FxView 是牌面上的一条效果。
type FxView struct {
	Fx
	B int `json:"b,omitempty"`
}

func cardCost(card Card) int {
	d := card.def()
	if card.Up {
		return d.Cost[1]
	}
	return d.Cost[0]
}

func cardExhausts(card Card) bool {
	d := card.def()
	if card.Up {
		return d.Exhaust[1]
	}
	return d.Exhaust[0]
}

func cardView(c Card) CardView {
	d := c.def()
	v := CardView{Id: c.Id, Up: c.Up, Type: d.Type, Rarity: d.Rarity, Class: d.Class, Cost: cardCost(c), Target: d.Target, Exhaust: cardExhausts(c)}
	for _, f := range d.Effects(c.Up) {
		v.Fx = append(v.Fx, FxView{Fx: f})
	}
	if v.Fx == nil {
		v.Fx = []FxView{}
	}
	return v
}

func cardViews(cards []Card) []CardView {
	views := make([]CardView, 0, len(cards))
	for _, c := range cards {
		views = append(views, cardView(c))
	}
	return views
}

// deckViews 是牌组里的牌，附带升级预览。
func deckViews(cards []Card) []CardView {
	views := cardViews(cards)
	for i, c := range cards {
		if upgradable(c) {
			up := cardView(Card{Id: c.Id, Up: true})
			views[i].Upgrade = &up
		}
	}
	return views
}
