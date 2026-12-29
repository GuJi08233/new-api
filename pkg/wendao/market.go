package wendao

import (
	"errors"
	"math"
	"slices"
	"strings"
)

// ErrMarketHall 表示主殿还没到 MarketMinHall 级，不能在万宝阁买卖。
var ErrMarketHall = errors.New("sect: main hall is too low for the market")

// CanTrade 表示宗门能在万宝阁买卖，不能时返回 ErrMarketHall。
func (s *Sect) CanTrade() error {
	if s.Buildings[BuildingHall] < MarketMinHall {
		return ErrMarketHall
	}
	return nil
}

// 万宝阁：掌门之间用灵石买卖灵草、玄铁、丹药与灵药。卖家挂单时货物从宗门里取出来押在阁里，有人买下时灵石扣掉一成的二十分之一
// (MarketTaxPct)作为阁里的抽成(直接销毁)，其余记给卖家；挂单可以指定只卖给某位道友，指定了的可以标 0 灵石，就是赠送。
// 挂单与成交记在数据库里(model.WendaoListing)，这里只管货物与价格的规则。万宝阁只流通宗门的东西，不涉及游戏币。

const (
	// MarketMinHall 是主殿几级才能在万宝阁买卖：新开的宗门不能马上进来倒卖。
	MarketMinHall = 2
	// MarketMaxListings 是一位掌门同时最多挂几单(过期还没取回的也算)。
	MarketMaxListings = 6
	// MarketTaxPct 是成交时抽走灵石的百分比。
	MarketTaxPct = 5
	// MarketListingSeconds 是一单挂多久，过期之后买不了，卖家取回货物。
	MarketListingSeconds = 3 * 24 * 60 * 60
	// MarketMaxPrice 是一单最多标多少灵石。
	MarketMaxPrice = 10_000_000
	// MarketGoodEssence 是器魂在万宝阁中的货物标识(存于 Save.Hero.Essence)。
	MarketGoodEssence = "essence"
)

// MarketGood 是万宝阁里能卖的一种货物：Min、Max 是一单的数量范围(灵草、玄铁按批卖，器魂、丹药、灵药按份/颗)。
type MarketGood struct {
	Key string `json:"key"`
	Min int    `json:"min"`
	Max int    `json:"max"`
}

// MarketGoods 是能在万宝阁买卖的货物，按页面上的顺序。符箓是用游戏币买的，只能自己用，不能转卖。
var MarketGoods = []MarketGood{
	{Key: "herb", Min: 10, Max: 100000},
	{Key: "ore", Min: 10, Max: 100000},
	{Key: MarketGoodEssence, Min: 1, Max: 500},
	{Key: "pill_" + PillHeal, Min: 1, Max: 99},
	{Key: "pill_" + PillQi, Min: 1, Max: 99},
	{Key: "pill_" + PillPeiyuan, Min: 1, Max: 99},
	{Key: "pill_" + PillBreak, Min: 1, Max: 99},
	{Key: "pill_" + PillMarrow, Min: 1, Max: 99},
	{Key: "rare_" + RareFruit, Min: 1, Max: 99},
	{Key: "rare_" + RareLingzhi, Min: 1, Max: 99},
	{Key: "rare_" + RareLotus, Min: 1, Max: 99},
}

// MarketGoodOf 返回一种货物，不能卖的 ok 为 false。
func MarketGoodOf(key string) (MarketGood, bool) {
	index := slices.IndexFunc(MarketGoods, func(g MarketGood) bool { return g.Key == key })
	if index < 0 {
		return MarketGood{}, false
	}
	return MarketGoods[index], true
}

// ValidListing 检查一单的货物、数量与价格：数量在这种货物的范围里，价格在 0 到 MarketMaxPrice 之间，0 灵石只能指定道友(赠送)。
func ValidListing(goods string, count int, price int64, targeted bool) bool {
	good, ok := MarketGoodOf(goods)
	if !ok || count < good.Min || count > good.Max || price < 0 || price > MarketMaxPrice {
		return false
	}
	return price > 0 || targeted
}

// MarketTax 是一单成交时抽走的灵石。
func MarketTax(price int64) int64 {
	if price <= 0 {
		return 0
	}
	return price/100*MarketTaxPct + price%100*MarketTaxPct/100
}

// stock 返回宗门里这种货物现在有多少，以及把它改成另一个数的方法；不能卖的货物 ok 为 false。
func (s *Sect) stock(goods string) (have int, set func(int), ok bool) {
	inMap := func(m *map[string]int, key string) (int, func(int), bool) {
		return (*m)[key], func(n int) {
			if n == 0 {
				delete(*m, key)
				return
			}
			if *m == nil {
				*m = map[string]int{}
			}
			(*m)[key] = n
		}, true
	}
	switch {
	case goods == "herb":
		return s.Res.Herb, func(n int) { s.Res.Herb = n }, true
	case goods == "ore":
		return s.Res.Ore, func(n int) { s.Res.Ore = n }, true
	case strings.HasPrefix(goods, "pill_") && slices.Contains(PillKeys, goods[5:]):
		return inMap(&s.Pills, goods[5:])
	case strings.HasPrefix(goods, "rare_") && slices.Contains(RareKeys, goods[5:]):
		return inMap(&s.Rare, goods[5:])
	}
	return 0, nil, false
}

// TakeGoods 从宗门里取出 n 份货物押到万宝阁，不够时什么都不改。
func (s *Sect) TakeGoods(goods string, n int) error {
	have, set, ok := s.stock(goods)
	if !ok || n < 1 {
		return ErrAction
	}
	if have < n {
		return ErrCost
	}
	set(have - n)
	return nil
}

// PutGoods 把 n 份货物放进宗门：买到的货，或者撤单、过期取回的货。
func (s *Sect) PutGoods(goods string, n int) error {
	have, set, ok := s.stock(goods)
	if !ok || n < 1 {
		return ErrAction
	}
	if have < 0 || have > math.MaxInt-n {
		return ErrItemLimit
	}
	set(have + n)
	return nil
}

// SettleTrade 结一单交易：买家付 price 灵石拿到货物，卖家收下扣掉抽成的灵石，两边的大事记各记一笔，返回抽走的灵石。买家灵石
// 不够时什么都不改。卖家的货物在挂单时已经取出。
func SettleTrade(seller *Sect, buyer *Sect, goods string, count int, price int64, now int64) (int64, error) {
	return SettleMarketTrade(&Save{Sect: seller}, &Save{Sect: buyer}, goods, count, price, now)
}

// TakeMarketGoods 从完整存档中取出 n 份万宝阁货物：宗门货物从 Save.Sect 扣减，器魂(essence)从 Save.Hero.Essence 扣减
// (要求已创建主角)；库存不足或状态不满足时什么都不改。
func (sv *Save) TakeMarketGoods(goods string, n int) error {
	if sv == nil || sv.Sect == nil {
		return ErrUnavailable
	}
	if goods == MarketGoodEssence {
		if n < 1 {
			return ErrAction
		}
		if sv.Hero == nil {
			return ErrUnavailable
		}
		if sv.Hero.Essence < n {
			return ErrCost
		}
		sv.Hero.Essence -= n
		return nil
	}
	return sv.Sect.TakeGoods(goods, n)
}

// PutMarketGoods 把 n 份万宝阁货物放回完整存档：宗门货物放进 Save.Sect，器魂(essence)放进 Save.Hero.Essence
// (要求已创建主角)。
func (sv *Save) PutMarketGoods(goods string, n int) error {
	if sv == nil || sv.Sect == nil {
		return ErrUnavailable
	}
	if goods == MarketGoodEssence {
		if n < 1 {
			return ErrAction
		}
		if sv.Hero == nil {
			return ErrUnavailable
		}
		if sv.Hero.Essence < 0 || sv.Hero.Essence > math.MaxInt-n {
			return ErrItemLimit
		}
		sv.Hero.Essence += n
		return nil
	}
	return sv.Sect.PutGoods(goods, n)
}

// SettleMarketTrade 在两份完整存档之间结清一单万宝阁交易，同时支持宗门货物与主角器魂(essence)。
func SettleMarketTrade(seller *Save, buyer *Save, goods string, count int, price int64, now int64) (int64, error) {
	if seller == nil || seller.Sect == nil || buyer == nil || buyer.Sect == nil {
		return 0, ErrUnavailable
	}
	if seller.Sect == buyer.Sect || !seller.Sect.IsFounded() || !buyer.Sect.IsFounded() || seller.Sect.clockAhead(now) || buyer.Sect.clockAhead(now) {
		return 0, ErrUnavailable
	}
	if goods == MarketGoodEssence && (seller.Hero == nil || seller.Hero == buyer.Hero ||
		seller.ActivityClockAhead(now) || buyer.ActivityClockAhead(now)) {
		return 0, ErrUnavailable
	}
	if price < 0 || price > MarketMaxPrice || int64(buyer.Sect.Res.Stone) < price {
		return 0, ErrCost
	}
	// 定向赠送由挂牌层核对收件人。这里再次核对货物和数量，避免损坏的旧订单成交。
	if !ValidListing(goods, count, price, true) {
		return 0, ErrAction
	}
	tax := MarketTax(price)
	proceeds := int(price - tax)
	if seller.Sect.Res.Stone < 0 || seller.Sect.Res.Stone > math.MaxInt-proceeds {
		return 0, ErrItemLimit
	}
	if pill, ok := strings.CutPrefix(goods, "pill_"); ok && buyer.Sect.Pills[pill] > MaxItemStack-count {
		return 0, ErrItemLimit
	}
	if err := buyer.PutMarketGoods(goods, count); err != nil {
		return 0, err
	}
	buyer.Sect.Res.Stone -= int(price)
	seller.Sect.Res.Stone += proceeds
	seller.Sect.record(now, []Ev{{K: "sold", S: goods, N: count, V: proceeds}})
	buyer.Sect.record(now, []Ev{{K: "bought", S: goods, N: count, V: int(price)}})
	return tax, nil
}
