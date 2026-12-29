package wendao

import (
	"math"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// 一单的数量要在这种货物的范围里，价格在 0 到上限之间；0 灵石只能指名给道友(赠送)；符箓与不认识的货物不能卖。
func TestValidListing(t *testing.T) {
	cases := []struct {
		goods    string
		count    int
		price    int64
		targeted bool
		ok       bool
	}{
		{"herb", 10, 100, false, true},
		{"herb", 9, 100, false, false},
		{"herb", 100001, 100, false, false},
		{"essence", 1, 20, false, true},
		{"essence", 500, 5000, false, true},
		{"essence", 0, 20, false, false},
		{"essence", 501, 5000, false, false},
		{"essence", 10, 0, false, false},
		{"essence", 10, 0, true, true},
		{"pill_break", 1, 500, false, true},
		{"pill_break", 100, 500, false, false},
		{"rare_lotus", 1, 0, false, false},
		{"rare_lotus", 1, 0, true, true},
		{"pill_heal", 1, -1, true, false},
		{"pill_heal", 1, MarketMaxPrice + 1, false, false},
		{"spirit_talisman", 1, 10, false, false},
		{"pill_unknown", 1, 10, false, false},
	}
	for _, c := range cases {
		assert.Equal(t, c.ok, ValidListing(c.goods, c.count, c.price, c.targeted), "%+v", c)
	}
}

// 挂单取出货物，不够时什么都不改；撤单放回；丹药、灵药取完后不留空项。
func TestTakeAndPutGoods(t *testing.T) {
	s := NewSect(1, 0)
	s.Res.Herb = 50
	s.Pills[PillBreak] = 2
	assert.ErrorIs(t, s.TakeGoods("herb", 51), ErrCost)
	require.NoError(t, s.TakeGoods("herb", 50))
	assert.Equal(t, 0, s.Res.Herb)
	require.NoError(t, s.TakeGoods("pill_break", 2))
	_, left := s.Pills[PillBreak]
	assert.False(t, left)
	require.NoError(t, s.PutGoods("rare_lotus", 1))
	assert.Equal(t, 1, s.Rare[RareLotus])
	assert.ErrorIs(t, s.TakeGoods("spirit_talisman", 1), ErrAction)
}

// 成交：买家付全价拿货，卖家收到扣掉 5% 抽成的灵石，两边大事记各记一笔；买家灵石不够时什么都不改。
func TestSettleTrade(t *testing.T) {
	seller, buyer := NewSect(1, 0), NewSect(2, 0)
	seller.Res.Stone, buyer.Res.Stone = 0, 1000
	_, err := SettleTrade(seller, buyer, "pill_qi", 3, 1001, 10)
	assert.ErrorIs(t, err, ErrCost)
	assert.Equal(t, 0, buyer.Pills[PillQi])

	tax, err := SettleTrade(seller, buyer, "pill_qi", 3, 999, 10)
	require.NoError(t, err)
	assert.Equal(t, int64(49), tax)
	assert.Equal(t, 1, buyer.Res.Stone)
	assert.Equal(t, 3, buyer.Pills[PillQi])
	assert.Equal(t, 950, seller.Res.Stone)
	assert.Equal(t, Ev{K: "sold", S: "pill_qi", N: 3, V: 950, At: 10}, seller.Log[len(seller.Log)-1])
	assert.Equal(t, Ev{K: "bought", S: "pill_qi", N: 3, V: 999, At: 10}, buyer.Log[len(buyer.Log)-1])

	tax, err = SettleTrade(seller, buyer, "rare_lotus", 1, 0, 20)
	require.NoError(t, err, "a gift costs nothing")
	assert.Equal(t, int64(0), tax)
	assert.Equal(t, 1, buyer.Rare[RareLotus])
}

// 器魂(essence)归属 Save.Hero.Essence：买卖、挂单押货与撤单返还都需要已创建主角，未创建主角时拒绝且不扣买方灵石。
func TestMarketEssenceTradeOnSave(t *testing.T) {
	seller := &Save{Sect: NewSect(1, 0)}
	buyer := &Save{Sect: NewSect(2, 0)}
	seller.Sect.Res.Stone = 0
	buyer.Sect.Res.Stone = 1000

	// 卖家未创建主角时不能挂出器魂，也不能放回器魂。
	assert.ErrorIs(t, seller.TakeMarketGoods(MarketGoodEssence, 10), ErrUnavailable)
	assert.ErrorIs(t, seller.PutMarketGoods(MarketGoodEssence, 10), ErrUnavailable)

	// 创建卖家主角并持有器魂。
	var err error
	seller.Hero, err = NewHero("warrior", 0)
	require.NoError(t, err)
	seller.Hero.Essence = 80

	// 数量不足或非法时拒绝且不改动库存。
	assert.ErrorIs(t, seller.TakeMarketGoods(MarketGoodEssence, 0), ErrAction)
	assert.ErrorIs(t, seller.TakeMarketGoods(MarketGoodEssence, 81), ErrCost)
	assert.Equal(t, 80, seller.Hero.Essence)

	// 挂出 50 器魂，剩余 30。
	require.NoError(t, seller.TakeMarketGoods(MarketGoodEssence, 50))
	assert.Equal(t, 30, seller.Hero.Essence)

	// 买家未创建主角时不能买下器魂，买家灵石与卖家灵石保持不变。
	_, err = SettleMarketTrade(seller, buyer, MarketGoodEssence, 50, 400, 100)
	assert.ErrorIs(t, err, ErrUnavailable)
	assert.Equal(t, 1000, buyer.Sect.Res.Stone)
	assert.Equal(t, 0, seller.Sect.Res.Stone)

	// 创建买家主角后成交：买家扣 400 灵石得 50 器魂，卖家收 380 灵石(扣 5% = 20 税)。
	buyer.Hero, err = NewHero("mage", 0)
	require.NoError(t, err)
	tax, err := SettleMarketTrade(seller, buyer, MarketGoodEssence, 50, 400, 100)
	require.NoError(t, err)
	assert.Equal(t, int64(20), tax)
	assert.Equal(t, 600, buyer.Sect.Res.Stone)
	assert.Equal(t, 50, buyer.Hero.Essence)
	assert.Equal(t, 380, seller.Sect.Res.Stone)
	assert.Equal(t, Ev{K: "sold", S: MarketGoodEssence, N: 50, V: 380, At: 100}, seller.Sect.Log[len(seller.Sect.Log)-1])
	assert.Equal(t, Ev{K: "bought", S: MarketGoodEssence, N: 50, V: 400, At: 100}, buyer.Sect.Log[len(buyer.Sect.Log)-1])

	// 撤单/过期返还回卖家 Hero.Essence。
	require.NoError(t, seller.PutMarketGoods(MarketGoodEssence, 25))
	assert.Equal(t, 55, seller.Hero.Essence)
}

func TestMarketSettlementRejectsInvalidOrOverflowingTrade(t *testing.T) {
	for _, tc := range []string{"seller", "buyer", "essence", "negative", "self", "oversized", "missingHero"} {
		t.Run(tc, func(t *testing.T) {
			seller, buyer := newHeroSave(t, "mage"), newHeroSave(t, "mage")
			goods, count := "herb", 10
			switch tc {
			case "seller":
				seller.Sect.Res.Stone = math.MaxInt - 94
			case "buyer":
				buyer.Sect.Res.Herb = math.MaxInt - 9
			case "essence":
				goods = MarketGoodEssence
				buyer.Hero.Essence = math.MaxInt
			case "negative":
				buyer.Sect.Res.Herb = -1
			case "self":
				seller.Sect = buyer.Sect
			case "oversized":
				count = 100001
			case "missingHero":
				goods = MarketGoodEssence
				seller.Hero = nil
			}
			before := auditSnapshot(t, []*Save{seller, buyer})
			tax, err := SettleMarketTrade(seller, buyer, goods, count, 100, 0)
			require.Error(t, err)
			assert.Zero(t, tax)
			assert.Equal(t, before, auditSnapshot(t, []*Save{seller, buyer}))
		})
	}
	seller, buyer := NewSect(1, 0), NewSect(2, 0)
	seller.Res.Stone = math.MaxInt
	_, err := SettleTrade(seller, buyer, "ore", 10, 1, 0)
	assert.Error(t, err)
	assert.Zero(t, buyer.Res.Ore)
	buyer.Rare = nil
	require.NotPanics(t, func() { require.NoError(t, buyer.PutGoods("rare_lotus", 1)) })
	assert.Equal(t, 1, buyer.Rare[RareLotus])
}

func TestMarketTaxInt64Bounds(t *testing.T) {
	assert.Equal(t, int64(math.MaxInt64/20), MarketTax(math.MaxInt64))
	assert.Zero(t, MarketTax(-100))
}

func TestMarketEssenceSettlementRespectsBothHeroClocks(t *testing.T) {
	for _, side := range []string{"buyer", "seller"} {
		t.Run(side, func(t *testing.T) {
			seller, buyer := newHeroSave(t, "mage"), newHeroSave(t, "mage")
			if side == "seller" {
				seller.Hero.Last = hour
			} else {
				buyer.Hero.Last = hour
			}
			before := auditSnapshot(t, []*Save{seller, buyer})
			_, err := SettleMarketTrade(seller, buyer, MarketGoodEssence, 1, 15, 1)
			require.ErrorIs(t, err, ErrUnavailable)
			assert.Equal(t, before, auditSnapshot(t, []*Save{seller, buyer}))
		})
	}
}
