package wendao

import (
	"math"
	"strings"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestHaggleBoothUTCRefreshAndSave23(t *testing.T) {
	now := time.Date(2026, 12, 25, 23, 59, 59, 0, time.UTC).Unix()
	save, err := ParseSave(`{"schema":23,"sect":{"buildings":{"hall":1},"res":{"stone":1000}}}`)
	require.NoError(t, err)
	s := save.Sect
	s.Last = now
	s.RollHaggleBooth(42, now)
	first := s.View(now).HaggleBooth
	require.NotNil(t, first)
	assert.Equal(t, "2026-12-25", first.Day)
	require.Len(t, first.Items, 3)
	seen := map[string]bool{}
	for i, item := range first.Items {
		assert.False(t, seen[item.Goods])
		seen[item.Goods] = true
		assert.Equal(t, i, item.Slot)
		assert.Equal(t, item.ListPrice, item.CurrentPrice)
		assert.Positive(t, item.CurrentPrice)
		assert.Equal(t, 3, item.Patience)
		assert.Equal(t, "open", item.Status)
	}

	// 另一份只读快照即使招募、修炼进度不同，也必须展示相同的价格和货物。
	preview := NewSect(91, now-3600)
	rng := preview.Rng
	preview.RollHaggleBooth(42, now-3600)
	assert.Equal(t, first, preview.View(now-3600).HaggleBooth)
	assert.Equal(t, rng, preview.Rng)
	other := NewSect(91, now)
	other.RollHaggleBooth(43, now)
	assert.NotEqual(t, s.Haggle, other.Haggle)

	bid := Action{Type: "haggle_bid", Slot: new(0), Option: "gentle", ExpectedDay: first.Day}
	_, err = s.Apply(bid, now)
	require.NoError(t, err)
	data, err := save.Encode()
	require.NoError(t, err)
	assert.NotContains(t, data, "floor_price")
	restored, err := ParseSave(data)
	require.NoError(t, err)
	assert.Equal(t, 23, restored.Schema)
	s = restored.Sect
	s.RollHaggleBooth(42, now)
	assert.Equal(t, save.Sect.View(now).HaggleBooth, s.View(now).HaggleBooth)
	assert.Equal(t, 2, s.View(now).HaggleBooth.Items[0].Patience)
	assert.Equal(t, first.Items[1:], s.View(now).HaggleBooth.Items[1:])

	s.RollHaggleBooth(42, now+1)
	_, err = s.Apply(bid, now+1)
	require.ErrorIs(t, err, ErrStaleState)
	assert.Equal(t, now, s.Last)
	tomorrow := s.View(now + 1).HaggleBooth
	require.NotNil(t, tomorrow)
	assert.Equal(t, "2026-12-26", tomorrow.Day)
	for _, item := range tomorrow.Items {
		assert.Equal(t, 3, item.Patience)
		assert.Equal(t, "open", item.Status)
		assert.Equal(t, item.ListPrice, item.CurrentPrice)
	}
	s.RollHaggleBooth(42, now)
	assert.Equal(t, tomorrow, s.View(now+1).HaggleBooth, "a delayed request cannot reopen yesterday's booth")
}

func TestHaggleBoothBidsAndWalkout(t *testing.T) {
	const now = 1700000000
	for _, tc := range []struct {
		name    string
		seed    uint64
		options []string
		hints   []string
	}{
		{"gentle", 4, []string{"gentle", "gentle", "gentle"}, []string{"room", "near", "walked"}},
		{"mixed", 5, []string{"firm", "gentle", "gentle"}, []string{"room", "near", "walked"}},
		{"rejected", 3, []string{"firm", "firm"}, []string{"room", "refused"}},
		{"last point refusal", 1, []string{"firm", "firm", "firm"}, []string{"room", "near", "refused"}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			s := NewSect(77, now)
			s.Haggle = &HaggleBooth{Day: "2023-11-14", Seed: tc.seed}
			before, rng := s.Res, s.Rng
			prev := s.View(now).HaggleBooth.Items[0]
			for i, option := range tc.options {
				_, err := s.Apply(Action{Type: "haggle_bid", Slot: new(0), Option: option, ExpectedDay: s.Haggle.Day}, now)
				require.NoError(t, err)
				item := s.View(now).HaggleBooth.Items[0]
				assert.Equal(t, tc.hints[i], item.Hint)
				if item.Hint == "refused" {
					assert.Equal(t, prev.CurrentPrice, item.CurrentPrice)
					assert.Equal(t, max(0, prev.Patience-2), item.Patience)
				} else {
					low, high := 8, 14
					if option == "firm" {
						low, high = 15, 25
					}
					drop := (prev.CurrentPrice - item.CurrentPrice) * 100
					assert.GreaterOrEqual(t, drop, prev.CurrentPrice*low)
					assert.LessOrEqual(t, drop, prev.CurrentPrice*high)
					assert.Equal(t, prev.Patience-1, item.Patience)
				}
				response, err := common.Marshal(s.View(now))
				require.NoError(t, err)
				assert.NotContains(t, string(response), "floor_price")
				prev = item
			}
			assert.Equal(t, "walked", prev.Status)
			for _, action := range []string{"haggle_buy", "haggle_bid"} {
				_, err := s.Apply(Action{Type: action, Slot: new(0), ExpectedDay: s.Haggle.Day}, now)
				assert.ErrorIs(t, err, ErrUnavailable)
			}
			assert.Equal(t, before, s.Res)
			assert.Equal(t, rng, s.Rng)
		})
	}
}

func TestHaggleBoothPurchase(t *testing.T) {
	const now = 1700000000
	for _, tc := range []struct {
		seed  uint64
		goods string
		count int
	}{
		{1, "ore", 60}, {6, "herb", 120}, {2, "rare_zhuguo", 1}, {7, "rare_lingzhi", 1},
	} {
		t.Run(tc.goods, func(t *testing.T) {
			s := NewSect(77, now)
			s.Haggle = &HaggleBooth{Day: "2023-11-14", Seed: tc.seed}
			_, err := s.Apply(Action{Type: "haggle_bid", Slot: new(0), Option: "gentle", ExpectedDay: s.Haggle.Day}, now)
			require.NoError(t, err)
			quote := s.View(now).HaggleBooth.Items[0]
			require.Equal(t, tc.goods, quote.Goods)
			require.Equal(t, tc.count, quote.Count)
			buy := Action{Type: "haggle_buy", Slot: new(0), ExpectedDay: s.Haggle.Day}
			before, set, ok := s.stock(tc.goods)
			require.True(t, ok)
			s.Res.Stone = quote.CurrentPrice - 1
			_, err = s.Apply(buy, now)
			assert.ErrorIs(t, err, ErrCost)
			assert.Equal(t, quote.CurrentPrice-1, s.Res.Stone)
			assert.Equal(t, quote, s.View(now).HaggleBooth.Items[0])

			s.Res.Stone++
			set(math.MaxInt)
			_, err = s.Apply(buy, now)
			assert.ErrorIs(t, err, ErrFull)
			assert.Equal(t, quote.CurrentPrice, s.Res.Stone)
			set(before)
			_, err = s.Apply(buy, now)
			require.NoError(t, err)
			assert.Zero(t, s.Res.Stone)
			stock, _, _ := s.stock(tc.goods)
			assert.Equal(t, before+tc.count, stock)
			item := s.View(now).HaggleBooth.Items[0]
			assert.Equal(t, "bought", item.Status)
			assert.Equal(t, quote.CurrentPrice, item.CurrentPrice)
			assert.GreaterOrEqual(t, item.FloorPrice*100, item.ListPrice*55)
			assert.LessOrEqual(t, item.FloorPrice*100, item.ListPrice*75)
			assert.LessOrEqual(t, item.FloorPrice, item.CurrentPrice)
			body, err := common.Marshal(s.View(now))
			require.NoError(t, err)
			assert.Equal(t, 1, strings.Count(string(body), "floor_price"))
			_, err = s.Apply(buy, now)
			assert.ErrorIs(t, err, ErrUnavailable)
		})
	}
}

func TestWorldHaggleRejectsDamagedPatience(t *testing.T) {
	s := NewSect(1, 100)
	s.RollHaggleBooth(1, 100)
	slot := 0
	s.Haggle.Progress[0].Spent = math.MinInt
	assert.Nil(t, s.haggleBoothView(100))
	s.Haggle = nil
	_, err := s.applyHaggle(Action{Type: "haggle_buy", Slot: &slot})
	assert.Error(t, err)
}
