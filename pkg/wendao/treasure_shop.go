package wendao

import (
	"math"
	"strings"
	"time"
)

// 聚宝奇珍阁只用储物处灵石。普通货物沿用万宝阁的标识，破障宝匣当场开出两种丹药。
const treasureChest = "break_chest"

var treasureRefreshCosts = [...]int{80, 160, 280}

type TreasureOffer struct {
	Item        string `json:"item"`
	Count       int    `json:"count"`
	BaseStone   int    `json:"base_stone"`
	PriceStone  int    `json:"price_stone"`
	DiscountPct int    `json:"discount_pct"`
	Bought      bool   `json:"bought"`
}

// Realm 固定本版的刷新报价。买走一格不换版，其他格仍可按原报价购买。
type TreasureShopState struct {
	Day       string           `json:"day"`
	Refreshes int              `json:"refreshes"`
	Version   int              `json:"version"`
	Realm     int              `json:"realm,omitempty"`
	Offers    [4]TreasureOffer `json:"offers"`
}

type TreasureShopView struct {
	TreasureShopState
	RefreshLimit int     `json:"refresh_limit"`
	RefreshStone int     `json:"refresh_stone"`
	Full         [4]bool `json:"full"`
}

type treasureGood struct {
	item        string
	count, base int
}

// 大包逐境增加，珍品每两境多一份。货架生成和旧报价上限检查使用同一张表。
func treasureCatalog(realm int) []treasureGood {
	n := 1 + realm/2
	return []treasureGood{
		{"herb", 200 + 60*realm, 100 + 30*realm},
		{"ore", 150 + 50*realm, 120 + 40*realm},
		{MarketGoodEssence, 20 + 5*realm, 160 + 40*realm},
		{"rare_" + RareFruit, 2 * n, 140 * n},
		{"rare_" + RareLingzhi, n, 180 * n},
		{"rare_" + RareLotus, n, 360 * n},
		{"pill_" + PillQi, 3 * n, 180 * n},
		{"pill_" + PillPeiyuan, 2 * n, 220 * n},
		{"pill_" + PillMarrow, n, 600 * n},
		{treasureChest, n, 320 * n},
	}
}

// 首次查看和锁内换日使用相同的独立随机序列，不推进宗门随机数，也不在 GET 时改档。
func (h *Hero) treasureShopAt(s *Sect, day string) *TreasureShopState {
	if h.TreasureShop != nil && savedGameDay(h.TreasureShop.Day) >= day {
		return h.TreasureShop
	}
	return h.newTreasureShop(s, day, 0)
}

func (h *Hero) newTreasureShop(s *Sect, day string, refreshes int) *TreasureShopState {
	date, err := time.Parse(time.DateOnly, day)
	if err != nil {
		return nil
	}
	realm := min(max(h.Realm, 0), MaxRealm)
	shop := &TreasureShopState{Day: day, Refreshes: refreshes, Version: 1, Realm: realm}
	if h.TreasureShop != nil && h.TreasureShop.Version > 0 {
		if h.TreasureShop.Version == math.MaxInt {
			return nil
		}
		shop.Version = h.TreasureShop.Version + 1
	}
	rng := Rng{S: uint64(s.Created)}
	rng.S = rng.Next() ^ uint64(date.Unix()) ^ uint64(shop.Version)

	pool := treasureCatalog(realm)
	// 付费刷新时先移除上一架的四种货，再无放回地抽商品和朱印。
	left := len(pool)
	if refreshes > 0 {
		for _, old := range h.TreasureShop.Offers {
			for i := range left {
				if pool[i].item == old.Item {
					left--
					pool[i] = pool[left]
					break
				}
			}
		}
	}
	discounts := [...]int{50, 60, 70, 80}
	for i := range shop.Offers {
		j := rng.Intn(left)
		good := pool[j]
		left--
		pool[j] = pool[left]
		k := i + rng.Intn(len(discounts)-i)
		discounts[i], discounts[k] = discounts[k], discounts[i]
		pct := discounts[i]
		shop.Offers[i] = TreasureOffer{Item: good.item, Count: good.count, BaseStone: good.base,
			DiscountPct: pct, PriceStone: good.base * pct / 100}
	}
	return shop
}

func (shop *TreasureShopState) refreshStone() int {
	if shop.Refreshes < 0 || shop.Refreshes >= len(treasureRefreshCosts) || shop.Realm < 0 || shop.Realm > MaxRealm {
		return 0
	}
	return treasureRefreshCosts[shop.Refreshes] + 10*shop.Realm
}

// 冻结报价不随主角境界变化。兼容只存成交价的旧报价，有原价时核对折扣关系。
func (offer TreasureOffer) valid() bool {
	if offer.Count <= 0 || offer.PriceStone <= 0 || offer.PriceStone > MarketMaxPrice {
		return false
	}
	if offer.BaseStone != 0 || offer.DiscountPct != 0 {
		if offer.BaseStone <= 0 || offer.BaseStone > MarketMaxPrice || offer.DiscountPct < 50 || offer.DiscountPct > 80 || offer.DiscountPct%10 != 0 || offer.PriceStone*100 != offer.BaseStone*offer.DiscountPct {
			return false
		}
	}
	for _, good := range treasureCatalog(MaxRealm) {
		if offer.Item == good.item {
			return offer.Count <= good.count
		}
	}
	return false
}

func (offer TreasureOffer) stockFull(s *Sect, h *Hero) bool {
	if offer.Item == treasureChest {
		return min(s.Pills[PillBreak], s.Pills[PillQi]) < 0 || max(s.Pills[PillBreak], s.Pills[PillQi]) > MaxItemStack-offer.Count
	}
	stock, limit := h.Essence, math.MaxInt
	if offer.Item != MarketGoodEssence {
		stock, _, _ = s.stock(offer.Item)
		if strings.HasPrefix(offer.Item, "pill_") {
			limit = MaxItemStack
		}
	}
	return stock < 0 || stock > limit-offer.Count
}

func (h *Hero) treasureShopView(s *Sect, day string) *TreasureShopView {
	shop := h.treasureShopAt(s, day)
	if shop == nil || shop.Day != day || shop.Version <= 0 || !validGameDay(day) {
		return nil
	}
	view := &TreasureShopView{TreasureShopState: *shop, RefreshLimit: len(treasureRefreshCosts), RefreshStone: shop.refreshStone()}
	for i, offer := range shop.Offers {
		view.Full[i] = !offer.valid() || offer.stockFull(s, h)
	}
	return view
}

// HeroApply 已在结算前核对日期和版本，买卖只使用服务端冻结的报价。
func (sv *Save) applyTreasureShop(a HeroAction) ([]Ev, error) {
	if sv == nil || sv.Hero == nil || sv.Sect == nil {
		return nil, ErrUnavailable
	}
	h, s := sv.Hero, sv.Sect
	shop := h.TreasureShop
	if shop == nil || shop.Version <= 0 || a.ExpectedVersion == nil || *a.ExpectedVersion != shop.Version || a.ExpectedDay != shop.Day || !validGameDay(shop.Day) {
		return nil, ErrStaleState
	}
	if a.Type == "treasure_refresh" {
		price := shop.refreshStone()
		if price <= 0 {
			return nil, ErrUnavailable
		}
		if s.Res.Stone < price {
			return nil, ErrCost
		}
		next := h.newTreasureShop(s, shop.Day, shop.Refreshes+1)
		if next == nil {
			return nil, ErrStaleState
		}
		h.TreasureShop = next
		s.Res.Stone -= price
		return []Ev{{K: "res", S: "stone", N: -price}}, nil
	}
	if a.Type != "treasure_buy" || a.Index < 0 || a.Index >= len(shop.Offers) {
		return nil, ErrAction
	}
	offer := &shop.Offers[a.Index]
	if offer.Bought || !offer.valid() {
		return nil, ErrUnavailable
	}
	if s.Res.Stone < offer.PriceStone {
		return nil, ErrCost
	}
	if offer.stockFull(s, h) {
		return nil, ErrItemLimit
	}
	if offer.Item == treasureChest {
		if s.Pills == nil {
			s.Pills = map[string]int{}
		}
		s.Pills[PillBreak] += offer.Count
		s.Pills[PillQi] += offer.Count
	} else if err := sv.PutMarketGoods(offer.Item, offer.Count); err != nil {
		return nil, err
	}
	s.Res.Stone -= offer.PriceStone
	offer.Bought = true
	return []Ev{{K: "bought", S: offer.Item, N: offer.Count, V: offer.PriceStone}}, nil
}
