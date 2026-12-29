package wendao

import (
	"strconv"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/common"
)

const (
	haggleSlots    = 3
	hagglePatience = 3
)

// 只保存当天的私有种子、各摊进度和收据。货物、底价和各轮降幅都可重建，不消耗宗门随机数。
type HaggleBooth struct {
	Day      string                      `json:"day"`
	Seed     uint64                      `json:"seed"`
	Progress [haggleSlots]haggleProgress `json:"progress"`
	Receipts map[string]string           `json:"receipts,omitempty"`
}

type haggleProgress struct {
	Price   int  `json:"price,omitempty"`
	Spent   int  `json:"spent,omitempty"`
	Refused bool `json:"refused,omitempty"`
	Bought  bool `json:"bought,omitempty"`
}

type HaggleBoothView struct {
	Day   string                      `json:"day"`
	Items [haggleSlots]HaggleItemView `json:"items"`
}

type HaggleItemView struct {
	Slot         int    `json:"slot"`
	Goods        string `json:"goods"`
	Count        int    `json:"count"`
	ListPrice    int    `json:"list_price"`
	CurrentPrice int    `json:"current_price"`
	Patience     int    `json:"patience"`
	Status       string `json:"status"`
	Hint         string `json:"hint"`
	FloorPrice   int    `json:"floor_price,omitempty"`
}

func haggleDay(now int64) string {
	return time.Unix(now, 0).UTC().Format(time.DateOnly)
}

// RollHaggleBooth 只用登录用户和 UTC 日期开摊。读档预览与首次写入可独立生成同一批货。
func (s *Sect) RollHaggleBooth(userID int, now int64) {
	day := haggleDay(now)
	if !s.IsFounded() || (s.Haggle != nil && s.Haggle.Day >= day) {
		return
	}
	digest := common.GenerateHMAC("wendao.haggle/" + strconv.Itoa(userID) + "/" + day)
	seed, _ := strconv.ParseUint(digest[:16], 16, 64)
	s.Haggle = &HaggleBooth{Day: day, Seed: seed}
}

// Admit 在 Save.Admit 之后、同一存档事务内调用。共享收据可能在当天被其他玩法挤出，
// 每摊最多三次有效操作，保留这几笔的编号与摘要直到 UTC 换日。操作失败时一并回滚。
func (b *HaggleBooth) Admit(id, sum string) error {
	if b == nil {
		return ErrUnavailable
	}
	if previous, ok := b.Receipts[id]; ok {
		if previous == sum {
			return ErrReplayed
		}
		return ErrRequestReused
	}
	if b.Receipts == nil {
		b.Receipts = make(map[string]string)
	}
	b.Receipts[id] = sum
	return nil
}

type haggleOffer struct {
	goods string
	count int
	list  int
	floor int
}

func (o haggleOffer) currentPrice(p haggleProgress) int {
	if p.Spent == 0 {
		return o.list
	}
	return p.Price
}

func (b *HaggleBooth) offers() [haggleSlots]haggleOffer {
	catalog := [...]haggleOffer{
		{goods: "herb", count: 120, list: 120},
		{goods: "ore", count: 60, list: 120},
		{goods: "rare_" + RareFruit, count: 1, list: 160},
		{goods: "rare_" + RareLingzhi, count: 1, list: 320},
	}
	rng := Rng{S: b.Seed}
	var offers [haggleSlots]haggleOffer
	for i := range offers {
		j := i + rng.Intn(len(catalog)-i)
		catalog[i], catalog[j] = catalog[j], catalog[i]
		o := catalog[i]
		o.list += 20 * rng.Intn(3)
		// 首轮直砍至少降 15%，仍须留足两次婉言各降 8% 的空间。逐轮取整。
		ceiling := o.list * 85 / 100
		for left := hagglePatience - 1; left > 0; left-- {
			ceiling = ceiling * 92 / 100
		}
		o.floor = rng.Range((o.list*55+99)/100, min(o.list*75/100, ceiling))
		offers[i] = o
	}
	return offers
}

func (s *Sect) haggleBoothView(now int64) *HaggleBoothView {
	b := s.Haggle
	if b == nil || b.Day != haggleDay(now) || !s.IsFounded() {
		return nil
	}
	view := &HaggleBoothView{Day: b.Day}
	for i, o := range b.offers() {
		p := b.Progress[i]
		if p.Spent < 0 || p.Spent > hagglePatience || o.currentPrice(p) < o.floor || o.currentPrice(p) > o.list {
			return nil
		}
		item := HaggleItemView{
			Slot: i, Goods: o.goods, Count: o.count, ListPrice: o.list,
			CurrentPrice: o.currentPrice(p), Patience: hagglePatience - p.Spent, Status: "open", Hint: "welcome",
		}
		switch {
		case p.Bought:
			item.Status, item.Hint, item.FloorPrice = "bought", "bought", o.floor
		case item.Patience == 0:
			item.Status, item.Hint = "walked", "walked"
			if p.Refused {
				item.Hint = "refused"
			}
		case p.Spent > 0:
			item.Hint = "room"
			if item.CurrentPrice-o.floor <= o.list*15/100 {
				item.Hint = "near"
			}
		}
		view.Items[i] = item
	}
	return view
}

// 每个可接受的报价还须容得下剩余的婉言试探，避免到达底价后空扣耐心。
// 直砍按 15%、20%、25% 出价，低于底价的档位照常参与抽取并触发拒绝。
func (o haggleOffer) bid(price, patience int, option string, rng *Rng) int {
	reserve := o.floor
	for left := patience - 1; left > 0; left-- {
		reserve = (reserve*100 + 91) / 92
	}
	if option == "gentle" {
		return price - rng.Range((price*8+99)/100, min(price*14/100, price-reserve))
	}
	tiers := []int{price * 85 / 100, price * 80 / 100, (price*75 + 99) / 100}
	valid := tiers[:0]
	for _, next := range tiers {
		if next < o.floor || next >= reserve {
			valid = append(valid, next)
		}
	}
	return valid[rng.Intn(len(valid))]
}

func (s *Sect) applyHaggle(a Action) ([]Ev, error) {
	b := s.Haggle
	if b == nil {
		return nil, ErrUnavailable
	}
	if a.Slot == nil || *a.Slot < 0 || *a.Slot >= haggleSlots {
		return nil, ErrAction
	}
	slot := *a.Slot
	p := &b.Progress[slot]
	if p.Bought || p.Spent >= hagglePatience {
		return nil, ErrUnavailable
	}
	o := b.offers()[slot]
	price := o.currentPrice(*p)
	if p.Spent < 0 || price < o.floor || price > o.list {
		return nil, ErrStaleState
	}
	if a.Type == "haggle_buy" {
		if a.Option != "" {
			return nil, ErrAction
		}
		have, set, ok := s.stock(o.goods)
		if !ok || stockGain(have, o.count) != o.count {
			return nil, ErrFull
		}
		if err := s.pay(Cost{Stone: price}); err != nil {
			return nil, err
		}
		set(have + o.count)
		p.Bought = true
		gain := Ev{K: "res", S: o.goods, N: o.count}
		if key, rare := strings.CutPrefix(o.goods, "rare_"); rare {
			gain.K, gain.S = "rare", key
		}
		return []Ev{{K: "res", S: "stone", N: -price}, gain}, nil
	}
	if a.Option != "gentle" && a.Option != "firm" {
		return nil, ErrAction
	}
	rng := Rng{S: b.Seed + uint64(slot*hagglePatience+p.Spent+1)}
	next := o.bid(price, hagglePatience-p.Spent, a.Option, &rng)
	p.Refused = next < o.floor
	if p.Refused {
		p.Spent = min(hagglePatience, p.Spent+2)
	} else {
		p.Price = next
		p.Spent++
	}
	return nil, nil
}
