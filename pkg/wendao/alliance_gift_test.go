package wendao

import (
	"math"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestAllianceGiftSchema23AndOwnGift(t *testing.T) {
	const day = "2027-01-04"
	save, err := ParseSave(`{"schema":23,"sect":{"buildings":{"hall":1}}}`)
	require.NoError(t, err)
	data, err := save.Encode()
	require.NoError(t, err)
	assert.NotContains(t, data, "alliance_gift")

	pool := ReadAllianceGift("", day)
	send := AllianceGiftRequest{Action: AllianceGiftSend, ExpectedDay: day, RequestID: "send"}
	claim := AllianceGiftRequest{Action: AllianceGiftClaim, ExpectedDay: day, RequestID: "claim"}
	before := save.Sect.Res
	events, err := save.Sect.ApplyAllianceGift(&pool, 1, day, send)
	require.NoError(t, err)
	assert.Empty(t, events)
	assert.Equal(t, before, save.Sect.Res)
	assert.False(t, pool.View(1, save.Sect).Claimable)
	_, err = save.Sect.ApplyAllianceGift(&pool, 1, day, claim)
	assert.ErrorIs(t, err, ErrUnavailable)
	other := NewSect(2, 0)
	_, err = other.ApplyAllianceGift(&pool, 2, day, send)
	require.NoError(t, err)
	assert.True(t, pool.View(1, save.Sect).Claimable)
	events, err = save.Sect.ApplyAllianceGift(&pool, 1, day, claim)
	require.NoError(t, err)
	assert.Equal(t, []Ev{{K: "res", S: "stone", N: 20}, {K: "res", S: "herb", N: 5}}, events)
	assert.Equal(t, []int{1}, pool.Pending)
	assert.Equal(t, []int{2, 1}, pool.View(1, save.Sect).Recent)
	assert.False(t, pool.View(1, save.Sect).Claimable)
	assert.True(t, pool.View(2, other).Claimable)

	data, err = save.Encode()
	require.NoError(t, err)
	assert.Contains(t, data, `"schema":23`)
	save, err = ParseSave(data)
	require.NoError(t, err)
	otherPool := ReadAllianceGift(`{"day":"2027-01-04","pending":[3]}`, day)
	view := otherPool.View(1, save.Sect)
	assert.True(t, view.Sent)
	assert.Equal(t, 1, view.Claimed)
	for _, req := range []AllianceGiftRequest{send, claim} {
		_, err := save.Sect.ApplyAllianceGift(&otherPool, 1, day, req)
		assert.ErrorIs(t, err, ErrReplayed)
	}
	claim.RequestID = send.RequestID
	_, err = save.Sect.ApplyAllianceGift(&otherPool, 1, day, claim)
	assert.ErrorIs(t, err, ErrRequestReused)
	assert.Equal(t, []int{3}, otherPool.Pending)
}

func TestAllianceGiftLimitStockAndRollover(t *testing.T) {
	const day, next = "2027-01-04", "2027-01-05"
	sect := NewSect(1, 0)
	pool := ReadAllianceGift(`{"day":"2027-01-04","pending":[2,3,4,5]}`, day)
	sect.Res = Cost{Stone: math.MaxInt, Herb: math.MaxInt}
	claim := AllianceGiftRequest{Action: AllianceGiftClaim, ExpectedDay: day, RequestID: "one"}
	_, err := sect.ApplyAllianceGift(&pool, 1, day, claim)
	assert.ErrorIs(t, err, ErrUnavailable)
	assert.Nil(t, sect.AllianceGift)
	assert.True(t, pool.View(1, sect).StockFull)
	assert.Len(t, pool.Pending, 4)
	sect.Res.Herb -= 2
	events, err := sect.ApplyAllianceGift(&pool, 1, day, claim)
	require.NoError(t, err)
	assert.Equal(t, []Ev{{K: "res", S: "herb", N: 2}}, events)
	assert.Equal(t, Cost{Stone: math.MaxInt, Herb: math.MaxInt}, sect.Res)
	sect.Res = Cost{}
	for _, id := range []string{"two", "three"} {
		claim.RequestID = id
		_, err = sect.ApplyAllianceGift(&pool, 1, day, claim)
		require.NoError(t, err)
	}
	claim.RequestID = "four"
	_, err = sect.ApplyAllianceGift(&pool, 1, day, claim)
	assert.ErrorIs(t, err, ErrUnavailable)
	assert.Equal(t, Cost{Stone: 40, Herb: 10}, sect.Res)
	assert.False(t, pool.View(1, sect).Claimable)
	assert.Equal(t, []int{5}, pool.Pending)
	fresh := ReadAllianceGift(`{"day":"2027-01-04","pending":[5]}`, next)
	assert.Zero(t, fresh.View(1, sect).Claimed)
	assert.Empty(t, fresh.Pending)
	_, err = sect.ApplyAllianceGift(&fresh, 1, next, claim)
	assert.ErrorIs(t, err, ErrStaleState)
	send := AllianceGiftRequest{Action: AllianceGiftSend, ExpectedDay: next, RequestID: "tomorrow"}
	_, err = sect.ApplyAllianceGift(&fresh, 1, next, send)
	require.NoError(t, err)
	_, err = sect.ApplyAllianceGift(&pool, 1, day, claim)
	assert.ErrorIs(t, err, ErrStaleState)
	_, err = NewSect(6, 0).ApplyAllianceGift(&fresh, 6, day, claim)
	assert.ErrorIs(t, err, ErrStaleState)
}

func TestAllianceGiftInvalidPoolCannotPayOrBeOverwritten(t *testing.T) {
	const day = "2027-01-04"
	for _, data := range []string{
		`{"day":"2027-01-04","pending":[2,2]}`,
		`{"day":"2027-01-04","pending":[1,0]}`,
		`{"day":"2027-01-04","pending":[2,"3"]}`,
		`{"day":"invalid","pending":[2]}`,
		`{"day":"2027-01-04","pending":null}`,
		`{"day":"2027-01-04","pending":[2],"recent":[2,2]}`,
	} {
		pool := ReadAllianceGift(data, day)
		sect := NewSect(1, 0)
		before := sect.Res
		_, err := sect.ApplyAllianceGift(&pool, 1, day, AllianceGiftRequest{Action: AllianceGiftClaim, ExpectedDay: day, RequestID: "claim"})
		assert.ErrorIs(t, err, ErrUnavailable)
		assert.Equal(t, before, sect.Res)
		_, err = sect.ApplyAllianceGift(&pool, 1, day, AllianceGiftRequest{Action: AllianceGiftSend, ExpectedDay: day, RequestID: "send"})
		assert.ErrorIs(t, err, ErrUnavailable)
		assert.Nil(t, sect.AllianceGift)
	}
}

func TestAllianceGiftPreviewAndInvalidWallet(t *testing.T) {
	s := NewSect(1, 0)
	const day = "2027-01-04"
	pool := ReadAllianceGift(`{"day":"2027-01-04","pending":[2],"recent":[2]}`, day)
	v := pool.View(0, s)
	assert.False(t, v.Claimable)
	assert.False(t, v.Sendable)
	v.Recent[0] = 3
	assert.Equal(t, []int{2}, pool.Recent)
	s.Res.Stone = -1
	before := auditSnapshot(t, s)
	assert.False(t, pool.View(1, s).Claimable)
	_, err := s.ApplyAllianceGift(&pool, 1, day, AllianceGiftRequest{Action: AllianceGiftClaim, ExpectedDay: day, RequestID: "claim"})
	assert.Error(t, err)
	assert.Equal(t, before, auditSnapshot(t, s))
	assert.Equal(t, []int{2}, pool.Pending)
}
