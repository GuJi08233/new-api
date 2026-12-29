package wendao

import (
	"math"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestAllianceBanquetMilestones(t *testing.T) {
	b := ReadAllianceBanquet("", "2027-01-04")
	host := NewSect(1, 0)
	host.Res = Cost{}
	guest := BanquetGuest{UserId: 1, Name: "青云", At: 1799107200}
	_, err := host.ToastAllianceBanquet(&b, 2, guest, "tea")
	require.NoError(t, err)
	assert.Equal(t, Cost{Stone: 85, Herb: 22, Rep: 9}, host.Res)
	assert.Equal(t, []BanquetGuest{guest}, b.Guests)
	assert.False(t, b.View(host, 2).Claimable)

	for _, tc := range []struct {
		seat   int
		reward Cost
	}{
		{2, Cost{Stone: 80, Herb: 20, Rep: 8}},
		{3, Cost{Stone: 140, Herb: 35, Rep: 14}},
		{4, Cost{Stone: 140, Herb: 35, Rep: 14}},
		{5, Cost{Stone: 240, Herb: 60, Rep: 24}},
		{6, Cost{Stone: 240, Herb: 60, Rep: 24}},
		{7, Cost{Stone: 240, Herb: 60, Rep: 24}},
		{8, Cost{Stone: 400, Herb: 100, Rep: 40}},
	} {
		sect := NewSect(uint64(tc.seat), 0)
		sect.Res = Cost{}
		before := b.View(sect, 1)
		assert.False(t, before.Toasted)
		assert.False(t, before.Claimable)
		_, err := sect.ToastAllianceBanquet(&b, 1, BanquetGuest{UserId: tc.seat, At: guest.At}, "first")
		require.NoError(t, err)
		assert.Equal(t, tc.seat, b.Count)
		assert.Equal(t, tc.reward, sect.Res)
		assert.False(t, b.View(sect, 1).Claimable)
		assert.Equal(t, tc.seat >= 3, b.View(host, 2).Claimable)
	}
	// 即使通用收据已被挤出，原来的茶礼请求也不能把新增的祥瑞领走。
	_, err = host.ToastAllianceBanquet(&b, 2, guest, "tea")
	require.ErrorIs(t, err, ErrReplayed)
	require.True(t, b.View(host, 2).Claimable)
	events, err := host.ToastAllianceBanquet(&b, 2, guest, "all")
	require.NoError(t, err)
	assert.Equal(t, []Ev{
		{K: "res", S: "stone", N: 320},
		{K: "res", S: "herb", N: 80},
		{K: "res", S: "rep", N: 32},
	}, events)
	_, err = host.ToastAllianceBanquet(&b, 2, guest, "again")
	require.ErrorIs(t, err, ErrUnavailable)
	assert.Equal(t, Cost{Stone: 405, Herb: 102, Rep: 41}, host.Res)
	assert.Equal(t, 8, b.Count)
	assert.Len(t, b.Guests, 8)
	for _, tier := range b.View(host, 2).Tiers {
		assert.True(t, tier.Reached)
		assert.True(t, tier.Claimed)
	}
}

func TestAllianceBanquetFirst32AndRollover(t *testing.T) {
	b := ReadAllianceBanquet("", "2027-01-04")
	var last *Sect
	for i := 1; i <= 33; i++ {
		last = NewSect(uint64(i), 0)
		_, err := last.ToastAllianceBanquet(&b, 1, BanquetGuest{UserId: i, At: 1799107200}, "toast")
		require.NoError(t, err)
	}
	raw, err := common.Marshal(b)
	require.NoError(t, err)
	saved := ReadAllianceBanquet(string(raw), b.Day)
	assert.Equal(t, 33, saved.Count)
	require.Len(t, saved.Guests, 32)
	for i, guest := range saved.Guests {
		assert.Equal(t, i+1, guest.UserId)
	}
	assert.True(t, saved.View(last, 1).Toasted, "第 33 位的资格不依赖展示席")
	next := ReadAllianceBanquet(string(raw), "2027-01-05")
	assert.False(t, next.View(last, 1).Toasted)
	assert.Empty(t, next.Guests)
	last.Res = Cost{}
	guest := BanquetGuest{UserId: 33, At: 1799193600}
	_, err = last.ToastAllianceBanquet(&next, 1, guest, "next")
	require.NoError(t, err)
	assert.Equal(t, 1, next.Count)
	assert.Equal(t, Cost{Stone: 80, Herb: 20, Rep: 8}, last.Res)
	_, err = last.ToastAllianceBanquet(&saved, 1, guest, "clock-back")
	require.ErrorIs(t, err, ErrStaleState)
	assert.Equal(t, 33, saved.Count)
}

func TestAllianceBanquetDamagedState(t *testing.T) {
	const day = "2027-01-04"
	for _, raw := range []string{
		"", "null", "{",
		`{"day":"2027-01-04","count":8,"guests":[]}`,
		`{"day":"2027-01-04","count":1,"guests":[{"user_id":1,"at":1,"toast":-1}]}`,
		`{"day":"2027-01-04","count":2,"guests":[{"user_id":1,"at":1},{"user_id":1,"at":1}]}`,
		`{"day":"2027-01-04","count":1,"guests":[{"user_id":1,"at":"bad"}]}`,
	} {
		b := ReadAllianceBanquet(raw, day)
		assert.Equal(t, AllianceBanquetState{Day: day, Guests: []BanquetGuest{}}, b)
	}
}

func TestBanquetRejectsDuplicateSeatAndUnpayableTea(t *testing.T) {
	guest := BanquetGuest{UserId: 1, At: 1799107200}
	for _, tc := range []string{"duplicate", "count", "full", "emptyID"} {
		t.Run(tc, func(t *testing.T) {
			b := ReadAllianceBanquet("", "2027-01-04")
			s := NewSect(2, 0)
			id := "tea"
			switch tc {
			case "duplicate":
				b.Guests = []BanquetGuest{guest}
				b.Count = 1
			case "count":
				b.Count = math.MaxInt
			case "full":
				s.Res = Cost{Stone: math.MaxInt, Herb: math.MaxInt, Rep: math.MaxInt}
			case "emptyID":
				id = " "
			}
			before := auditSnapshot(t, []any{b, s})
			_, err := s.ToastAllianceBanquet(&b, 1, guest, id)
			require.Error(t, err)
			assert.Equal(t, before, auditSnapshot(t, []any{b, s}))
		})
	}
}

func TestBanquetFutureStateNotClaimable(t *testing.T) {
	const day = "2027-01-05"
	b := ReadAllianceBanquet(`{"day":"2027-01-05","count":3,"guests":[{"user_id":1,"at":1},{"user_id":2,"at":2},{"user_id":3,"at":3}]}`, "2027-01-04")
	s := NewSect(1, 0)
	s.BanquetDay, s.BanquetTierMask = day, 1
	assert.Equal(t, day, b.Day)
	assert.False(t, b.View(s, 1).Claimable)
	_, err := s.ToastAllianceBanquet(&b, 1, BanquetGuest{UserId: 1, At: 1799107200}, "future")
	assert.ErrorIs(t, err, ErrStaleState)
}
