package wendao

import (
	"math"
	"testing"

	"github.com/QuantumNous/new-api/pkg/dungeon"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const treasureDay = "2026-12-25"

var treasureShopItems = []string{"herb", "ore", "essence", "rare_zhuguo", "rare_lingzhi", "rare_lotus",
	"pill_qi", "pill_peiyuan", "pill_marrow", "break_chest"}

func TestTreasureShopSchema23PreviewAndQuotes(t *testing.T) {
	sv, err := ParseSave(`{"schema":23,"sect":{"res":{"stone":800}},"hero":{"class":"warrior","layer":1}}`)
	require.NoError(t, err)
	data, err := sv.Encode()
	require.NoError(t, err)
	assert.NotContains(t, data, "treasure_shop")
	assert.Equal(t, 800, sv.Sect.Res.Stone)
	h, s := sv.Hero, sv.Sect
	rng := s.Rng
	shop := h.View(s, 0, treasureDay).TreasureShop
	require.NotNil(t, shop)
	assert.Equal(t, shop, h.View(s, 0, treasureDay).TreasureShop)
	assert.Nil(t, h.TreasureShop, "GET must leave a legacy save untouched")
	assert.Equal(t, 1, shop.Version)
	assert.Equal(t, 3, shop.RefreshLimit)
	assert.Equal(t, 80, shop.RefreshStone)
	assert.Equal(t, rng, s.Rng)

	h.Realm = MaxRealm
	high := h.View(s, 0, treasureDay).TreasureShop
	require.NotNil(t, high)
	for i, lot := range shop.Offers {
		assert.Equal(t, lot.Item, high.Offers[i].Item)
		assert.Greater(t, high.Offers[i].Count, lot.Count)
		assert.Greater(t, high.Offers[i].BaseStone, lot.BaseStone)
		assert.Positive(t, high.Offers[i].PriceStone)
		assert.Equal(t, int64(high.Offers[i].BaseStone)*int64(high.Offers[i].DiscountPct), int64(high.Offers[i].PriceStone)*100)
	}
	assert.Greater(t, high.RefreshStone, shop.RefreshStone)
	h.Realm = 0
	_, err = sv.HeroApply(HeroAction{Type: "sync"}, 0, treasureDay, 0)
	require.NoError(t, err)
	h.Realm = 1
	assert.Equal(t, shop, h.View(s, 0, treasureDay).TreasureShop, "realm changes cannot reprice an existing quote")
}

func TestTreasureShopRefreshAndDailyReset(t *testing.T) {
	sv := newHeroSave(t, dungeon.ClassMage)
	h, s := sv.Hero, sv.Sect
	s.Res.Stone = 2000
	rng := s.Rng
	var previous []string
	for i, price := range []int{80, 160, 280, 0} {
		shop := h.View(s, 0, treasureDay).TreasureShop
		require.NotNil(t, shop)
		assert.Equal(t, treasureDay, shop.Day)
		assert.Equal(t, i, shop.Refreshes)
		assert.Equal(t, i+1, shop.Version)
		assert.Equal(t, price, shop.RefreshStone)
		var items []string
		var discounts []int
		for _, offer := range shop.Offers {
			assert.Contains(t, treasureShopItems, offer.Item)
			assert.NotContains(t, previous, offer.Item, "paid refresh should replace all four items")
			assert.NotContains(t, items, offer.Item)
			items = append(items, offer.Item)
			discounts = append(discounts, offer.DiscountPct)
			assert.Positive(t, offer.Count)
			assert.Positive(t, offer.PriceStone)
			assert.Equal(t, offer.BaseStone*offer.DiscountPct, offer.PriceStone*100)
			assert.False(t, offer.Bought)
		}
		assert.ElementsMatch(t, []int{50, 60, 70, 80}, discounts)
		previous = items
		a := HeroAction{Type: "treasure_refresh", ExpectedDay: shop.Day, ExpectedVersion: &shop.Version}
		before := s.Res.Stone
		_, err := sv.HeroApply(a, 0, treasureDay, 0)
		if price == 0 {
			require.ErrorIs(t, err, ErrUnavailable)
			assert.Equal(t, shop, h.View(s, 0, treasureDay).TreasureShop)
		} else {
			require.NoError(t, err)
			_, err = sv.HeroApply(a, 0, treasureDay, 0)
			assert.ErrorIs(t, err, ErrStaleState)
			a.Type = "treasure_buy"
			_, err = sv.HeroApply(a, 0, treasureDay, 0)
			assert.ErrorIs(t, err, ErrStaleState)
		}
		assert.Equal(t, before-price, s.Res.Stone)
	}
	const tomorrow = "2026-12-26"
	next := h.View(s, 0, tomorrow).TreasureShop
	require.NotNil(t, next)
	assert.Equal(t, 5, next.Version)
	assert.Zero(t, next.Refreshes)
	assert.Equal(t, 80, next.RefreshStone)
	assert.Equal(t, 4, h.TreasureShop.Version)
	_, err := sv.HeroApply(HeroAction{Type: "sync"}, 0, tomorrow, 0)
	require.NoError(t, err)
	assert.Equal(t, next.TreasureShopState, *h.TreasureShop)
	assert.Equal(t, rng, s.Rng)
}

func TestTreasureShopBuy(t *testing.T) {
	for _, item := range treasureShopItems {
		t.Run(item, func(t *testing.T) {
			sv := newHeroSave(t, dungeon.ClassMage)
			s, h := sv.Sect, sv.Hero
			s.Res = Cost{Stone: 60}
			s.Pills = map[string]int{}
			h.TreasureShop = &TreasureShopState{Day: treasureDay, Version: 8}
			h.TreasureShop.Offers[3] = TreasureOffer{Item: item, Count: 2, BaseStone: 100, DiscountPct: 60, PriceStone: 60}
			version := 8
			a := HeroAction{Type: "treasure_buy", Index: 3, ExpectedDay: treasureDay, ExpectedVersion: &version}
			_, err := sv.HeroApply(a, 0, treasureDay, 0)
			require.NoError(t, err)
			assert.True(t, h.TreasureShop.Offers[3].Bought)
			assert.Equal(t, version, h.TreasureShop.Version)
			assert.Zero(t, s.Res.Stone)
			s.Res.Stone = 100
			_, err = sv.HeroApply(a, 0, treasureDay, 0)
			assert.ErrorIs(t, err, ErrUnavailable)
			assert.Equal(t, 100, s.Res.Stone)
			switch item {
			case "essence":
				assert.Equal(t, 2, h.Essence)
			case "break_chest":
				assert.Equal(t, map[string]int{PillQi: 2, PillBreak: 2}, s.Pills)
			default:
				have, _, ok := s.stock(item)
				require.True(t, ok)
				assert.Equal(t, 2, have)
			}
			assert.Empty(t, s.Items)
		})
	}
}

func TestTreasureShopStaleQuoteDoesNotAdvanceSave(t *testing.T) {
	const tomorrow = "2026-12-26"
	sv := newHeroSave(t, dungeon.ClassMage)
	_, err := sv.HeroApply(HeroAction{Type: "sync"}, 0, treasureDay, 0)
	require.NoError(t, err)
	sv.Hero.DayRepeats = 2
	sv.Sect.Res.Stone = 2000
	before, err := sv.Encode()
	require.NoError(t, err)
	for _, kind := range []string{"treasure_buy", "treasure_refresh"} {
		for _, quote := range []struct {
			day     string
			version int
		}{{treasureDay, 2}, {tomorrow, 1}} {
			a := HeroAction{Type: kind, ExpectedDay: quote.day, ExpectedVersion: &quote.version}
			_, err = sv.HeroApply(a, 3600, tomorrow, 0)
			require.ErrorIs(t, err, ErrStaleState)
			after, err := sv.Encode()
			require.NoError(t, err)
			require.Equal(t, before, after, "stale requests cannot roll the day or settle cultivation")
		}
	}
}

func TestTreasureShopOverflowCannotChargeOrResetVersion(t *testing.T) {
	sv := newHeroSave(t, dungeon.ClassMage)
	_, err := sv.HeroApply(HeroAction{Type: "sync"}, 0, treasureDay, 0)
	require.NoError(t, err)
	sv.Hero.TreasureShop.Version = math.MaxInt
	sv.Sect.Res.Stone = 1000
	a := HeroAction{Type: "treasure_refresh", ExpectedDay: treasureDay, ExpectedVersion: &sv.Hero.TreasureShop.Version}
	_, err = sv.HeroApply(a, 0, treasureDay, 0)
	require.Error(t, err)
	assert.Equal(t, 1000, sv.Sect.Res.Stone)
	_, err = sv.HeroApply(HeroAction{Type: "sync"}, 0, "2026-12-26", 0)
	require.NoError(t, err)
	require.NotNil(t, sv.Hero.TreasureShop)
	assert.Equal(t, math.MaxInt, sv.Hero.TreasureShop.Version)
	assert.Nil(t, sv.Hero.View(sv.Sect, 0, "2026-12-26").TreasureShop)
}

func TestTreasureShopRejectsStaleOrUnaffordable(t *testing.T) {
	sv := newHeroSave(t, dungeon.ClassWarrior)
	sv.Sect.Res.Stone = 0
	_, err := sv.HeroApply(HeroAction{Type: "sync"}, 0, treasureDay, 0)
	require.NoError(t, err)
	before := *sv.Hero.TreasureShop
	for _, kind := range []string{"treasure_buy", "treasure_refresh"} {
		a := HeroAction{Type: kind, ExpectedDay: treasureDay}
		_, err = sv.HeroApply(a, 0, treasureDay, 0)
		assert.ErrorIs(t, err, ErrAction)
		a.ExpectedVersion = &before.Version
		a.ExpectedDay = "2026-12-24"
		_, err = sv.HeroApply(a, 0, treasureDay, 0)
		assert.ErrorIs(t, err, ErrStaleState)
		a.ExpectedDay = treasureDay
		_, err = sv.HeroApply(a, 0, treasureDay, 0)
		assert.ErrorIs(t, err, ErrCost)
	}
	for _, index := range []int{-1, 4} {
		_, err = sv.HeroApply(HeroAction{Type: "treasure_buy", Index: index, ExpectedDay: treasureDay, ExpectedVersion: &before.Version}, 0, treasureDay, 0)
		assert.ErrorIs(t, err, ErrAction)
	}
	assert.Equal(t, before, *sv.Hero.TreasureShop)
	assert.Zero(t, sv.Sect.Res.Stone)
}

func TestTreasureShopPillLimitAtomic(t *testing.T) {
	for _, tc := range []struct{ item, pill string }{
		{"pill_marrow", PillMarrow}, {"break_chest", PillBreak}, {"break_chest", PillQi},
	} {
		sv := newHeroSave(t, dungeon.ClassMage)
		s, h := sv.Sect, sv.Hero
		s.Pills = map[string]int{tc.pill: MaxItemStack - 1}
		h.TreasureShop = &TreasureShopState{Day: treasureDay, Version: 1}
		h.TreasureShop.Offers[0] = TreasureOffer{Item: tc.item, Count: 2, PriceStone: 100}
		view := h.View(s, 0, treasureDay).TreasureShop
		assert.True(t, view.Full[0])
		a := HeroAction{Type: "treasure_buy", ExpectedDay: treasureDay, ExpectedVersion: &view.Version}
		_, err := sv.HeroApply(a, 0, treasureDay, 0)
		require.ErrorIs(t, err, ErrItemLimit)
		assert.Equal(t, 200, s.Res.Stone)
		assert.Equal(t, map[string]int{tc.pill: MaxItemStack - 1}, s.Pills)
		assert.False(t, h.TreasureShop.Offers[0].Bought)
		s.Pills[tc.pill]--
		_, err = sv.HeroApply(a, 0, treasureDay, 0)
		require.NoError(t, err)
		assert.Equal(t, MaxItemStack, s.Pills[tc.pill])
	}
}

func TestTreasureShopDamagedStockAndOffers(t *testing.T) {
	for _, item := range []string{"herb", "ore", "rare_lotus", "essence", "break_chest", "pill_qi", "pill_heal", "invalid_count", "invalid_quote"} {
		t.Run(item, func(t *testing.T) {
			sv := newHeroSave(t, dungeon.ClassMage)
			s, h := sv.Sect, sv.Hero
			offer := TreasureOffer{Item: item, Count: 2, PriceStone: 60, BaseStone: 100, DiscountPct: 60}
			switch item {
			case "herb":
				s.Res.Herb = math.MaxInt - 1
			case "ore":
				s.Res.Ore = -1
			case "rare_lotus":
				s.Rare[RareLotus] = math.MaxInt
			case "essence":
				h.Essence = math.MaxInt
			case "break_chest":
				s.Pills[PillBreak] = -1
			case "pill_qi":
				s.Pills[PillQi] = -1
			case "invalid_count":
				offer.Item = "herb"
				offer.Count = math.MaxInt
			case "invalid_quote":
				offer.Item = "ore"
				offer.PriceStone = 1
			}
			h.TreasureShop = &TreasureShopState{Day: treasureDay, Version: 1, Offers: [4]TreasureOffer{offer}}
			before := auditSnapshot(t, sv)
			v := h.treasureShopView(s, treasureDay)
			assert.True(t, v.Full[0])
			_, err := sv.applyTreasureShop(HeroAction{Type: "treasure_buy", ExpectedDay: treasureDay, ExpectedVersion: new(1)})
			require.Error(t, err)
			assert.Equal(t, before, auditSnapshot(t, sv))
		})
	}
}

func TestTreasureShopInvalidLegacyDateAndVersion(t *testing.T) {
	sv := newHeroSave(t, dungeon.ClassMage)
	for _, day := range []string{"zzz", "2026-12-24"} {
		sv.Hero.TreasureShop = &TreasureShopState{Day: day, Version: -1}
		quote := sv.Hero.treasureShopView(sv.Sect, treasureDay)
		require.NotNil(t, quote)
		assert.Equal(t, 1, quote.Version)
		assert.Equal(t, -1, sv.Hero.TreasureShop.Version)
	}
}
