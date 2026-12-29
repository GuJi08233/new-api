package wendao

import (
	"math"
	"slices"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/common"
)

const (
	banquetSeats  = 32
	banquetToasts = 4
	banquetTea    = 1
)

// BanquetGuest 只快照举杯时的名字和祝酒辞序号，展示时按来访者的语言翻译。
type BanquetGuest struct {
	UserId int    `json:"user_id"`
	Name   string `json:"name"`
	At     int64  `json:"at"`
	Toast  int    `json:"toast"`
}

type AllianceBanquetState struct {
	Day        string         `json:"day"`
	Count      int            `json:"count"`
	Guests     []BanquetGuest `json:"guests"`
	clockStale bool
}

// ReadAllianceBanquet 旧行、跨日或损坏的宴席从空席开始。保留有效的未来记录，防止时钟回拨覆盖它。
// 即使当天退盟换人，始终只解码有界的前 32 席，不从当前在籍名单反推人数。
func ReadAllianceBanquet(data, day string) AllianceBanquetState {
	empty := AllianceBanquetState{Day: day, Guests: []BanquetGuest{}}
	var b AllianceBanquetState
	if data == "" || len(data) > 32*1024 || common.UnmarshalJsonStr(data, &b) != nil ||
		b.Day < day || b.Count <= 0 || b.Count == math.MaxInt || len(b.Guests) != min(b.Count, banquetSeats) {
		return empty
	}
	if _, err := time.Parse(time.DateOnly, b.Day); err != nil {
		return empty
	}
	seen := make(map[int]bool, len(b.Guests))
	for _, guest := range b.Guests {
		if guest.UserId <= 0 || seen[guest.UserId] || guest.At <= 0 || guest.Toast < 0 || guest.Toast >= banquetToasts {
			return empty
		}
		seen[guest.UserId] = true
	}
	b.clockStale = b.Day > day
	return b
}

type BanquetTier struct {
	Target  int  `json:"target"`
	Reward  Cost `json:"reward"`
	Reached bool `json:"reached"`
	Claimed bool `json:"claimed"`
}

type AllianceBanquetView struct {
	AllianceBanquetState
	Tea       Cost           `json:"tea"`
	Tiers     [3]BanquetTier `json:"tiers"`
	Toasted   bool           `json:"toasted"`
	Claimable bool           `json:"claimable"`
}

func (b AllianceBanquetState) View(s *Sect, level int) AllianceBanquetView {
	extra := min(max(level, 1), AllianceMaxLevel) - 1
	mask := 0
	if s != nil && s.IsFounded() && s.BanquetDay == b.Day {
		mask = s.BanquetTierMask
	}
	b.Guests = slices.Clone(b.Guests)
	view := AllianceBanquetView{
		AllianceBanquetState: b,
		Tea:                  Cost{Stone: 80 + 5*extra, Herb: 20 + 2*extra, Rep: 8 + extra},
		Toasted:              mask&banquetTea != 0,
		Tiers: [3]BanquetTier{
			{Target: 3, Reward: Cost{Stone: 60, Herb: 15, Rep: 6}},
			{Target: 5, Reward: Cost{Stone: 100, Herb: 25, Rep: 10}},
			{Target: 8, Reward: Cost{Stone: 160, Herb: 40, Rep: 16}},
		},
	}
	for i := range view.Tiers {
		tier := &view.Tiers[i]
		tier.Reached = b.Count >= tier.Target
		tier.Claimed = mask&(2<<i) != 0
		if !b.clockStale && view.Toasted && tier.Reached && !tier.Claimed && s.Res.nonNegative() && tier.Reward.cappedByStock(s.Res) != (Cost{}) {
			view.Claimable = true
		}
	}
	return view
}

// ToastAllianceBanquet 先入席再按新人数一次补齐所有祥瑞。只有第一次举杯增加本盟人数。
// 当天最多四次成功，保留这些请求号，通用收据被挤出后重试也不能领走新达标的档位。
func (s *Sect) ToastAllianceBanquet(b *AllianceBanquetState, level int, guest BanquetGuest, requestID string) ([]Ev, error) {
	if s == nil || !s.IsFounded() {
		return nil, ErrUnavailable
	}
	if b == nil || !validGameDay(b.Day) || guest.UserId <= 0 || guest.At <= 0 || strings.TrimSpace(requestID) == "" || len(requestID) > RequestIdMaxLen {
		return nil, ErrAction
	}
	if b.clockStale || s.clockAhead(guest.At) || (validGameDay(s.BanquetDay) && s.BanquetDay > b.Day) {
		return nil, ErrStaleState
	}
	if s.BanquetDay == b.Day && slices.Contains(s.BanquetReceipts, requestID) {
		return nil, ErrReplayed
	}
	first := s.BanquetDay != b.Day || s.BanquetTierMask&banquetTea == 0
	if b.Count < 0 || b.Count >= math.MaxInt-1 || len(b.Guests) != min(b.Count, banquetSeats) {
		return nil, ErrUnavailable
	}
	next := *b
	if first {
		for _, prior := range b.Guests {
			if prior.UserId == guest.UserId {
				return nil, ErrUnavailable
			}
		}
		next.Count++
	}
	view := next.View(s, level)
	if !first && !view.Claimable {
		return nil, ErrUnavailable
	}
	var reward Cost
	mask := s.BanquetTierMask
	if first {
		mask = banquetTea
		reward = view.Tea
	}
	for i, tier := range view.Tiers {
		if tier.Reached && !tier.Claimed {
			mask |= 2 << i
			reward.Stone += tier.Reward.Stone
			reward.Herb += tier.Reward.Herb
			reward.Rep += tier.Reward.Rep
		}
	}
	if !s.Res.nonNegative() || reward.cappedByStock(s.Res) == (Cost{}) {
		return nil, ErrUnavailable
	}
	if first {
		if b.Count < banquetSeats {
			guest.Toast = b.Count % banquetToasts
			b.Guests = append(b.Guests, guest)
		}
		b.Count = next.Count
		s.BanquetDay, s.BanquetReceipts = b.Day, nil
	}
	s.BanquetTierMask = mask
	s.BanquetReceipts = append(s.BanquetReceipts, requestID)
	return s.gain(reward), nil
}
