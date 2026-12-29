package wendao

import (
	"math"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestAllianceWishPublishBoostAndClaim(t *testing.T) {
	const day = "2027-01-04"
	save := &Save{Schema: SaveSchema, Sect: NewSect(1, 1)}
	state := ReadAllianceWish("", day)
	require.NoError(t, save.Sect.PublishAllianceWish(day, "stone", 1))
	require.NoError(t, state.Publish(1, "stone"))
	assert.ErrorIs(t, save.Sect.PublishAllianceWish(day, "herb", 1), ErrUnavailable)
	assert.ErrorIs(t, state.Boost(1, 1), ErrAction)
	require.NoError(t, state.Boost(1, 2))
	assert.ErrorIs(t, state.Boost(1, 2), ErrUnavailable)
	assert.False(t, state.View(1, save.Sect, nil).Claimable)
	require.NoError(t, state.Boost(1, 3))
	assert.ErrorIs(t, state.Boost(1, 4), ErrUnavailable)
	assert.True(t, state.View(1, save.Sect, nil).Claimable)
	_, err := save.Sect.ClaimAllianceWish(day, "herb")
	assert.ErrorIs(t, err, ErrUnavailable)
	reward, err := save.Sect.ClaimAllianceWish(day, "stone")
	require.NoError(t, err)
	assert.Equal(t, Cost{Stone: 100}, reward)
	_, err = save.Sect.ClaimAllianceWish(day, "stone")
	assert.ErrorIs(t, err, ErrUnavailable)
}

func TestAllianceWishDropsInvalidRowsAndPreservesFutureDays(t *testing.T) {
	day := "2027-01-04"
	for _, raw := range []string{
		`{"day":"2027-01-04","wishes":[{"user_id":1,"kind":"stone","boosts":1,"boosters":[2,3]}]}`,
		`{"day":"2027-01-04","wishes":[{"user_id":1,"kind":"bad","boosts":0}]}`,
		`{"day":"2027-01-04","wishes":[{"user_id":1,"kind":"stone","boosts":3,"boosters":[2,3,4]}]}`,
		`{"day":"2027-01-04","wishes":[{"user_id":1,"kind":"stone","boosts":2,"boosters":[2,2]}]}`,
		`{"day":"2027-01-04","wishes":[{"user_id":1,"kind":"stone"},{"user_id":1,"kind":"herb"}]}`,
		`{"day":"2027-01-03","wishes":[{"user_id":1,"kind":"stone"}]}`,
		`{"day":"2027-01-04","wishes":[{"user_id":1,"kind":"stone","boosts":1,"boosters":[1]}]}`,
	} {
		assert.Equal(t, AllianceWishState{Day: day, Wishes: []AllianceWish{}}, ReadAllianceWish(raw, day))
	}
	future := ReadAllianceWish(`{"day":"2027-01-05","wishes":[]}`, day)
	assert.Equal(t, "2027-01-05", future.Day)
}

func TestAllianceWishSchema23RoundTripAndStockLimits(t *testing.T) {
	const day = "2027-01-04"
	save, err := ParseSave(`{"schema":23,"sect":{"buildings":{"hall":1},"res":{"stone":17}},"abyss_loot":{"day":"2027-01-04","runs":2}}`)
	require.NoError(t, err)
	require.NotNil(t, save.Sect)
	assert.False(t, ReadAllianceWish("", day).View(1, save.Sect, nil).Published)
	require.NoError(t, save.Sect.PublishAllianceWish(day, "aura", 1))
	require.NoError(t, save.Sect.BoostAllianceWish(day, 2))
	data, err := save.Encode()
	require.NoError(t, err)
	reloaded, err := ParseSave(data)
	require.NoError(t, err)
	assert.Equal(t, 23, reloaded.Schema)
	assert.Equal(t, LootDay{Day: day, Runs: 2}, reloaded.AbyssLoot)
	sect := reloaded.Sect
	assert.Equal(t, 17, sect.Res.Stone)
	assert.ErrorIs(t, sect.PublishAllianceWish(day, "herb", 1), ErrUnavailable)
	assert.ErrorIs(t, sect.BoostAllianceWish(day, 2), ErrUnavailable)
	assert.ErrorIs(t, sect.BoostAllianceWish("2027-01-03", 3), ErrStaleState)
	sect.Res.Stone, sect.Res.Rep = math.MaxInt-2, math.MaxInt-6
	sect.ApplyAllianceWishBoostReward()
	reward, err := sect.ClaimAllianceWish(day, "aura")
	require.NoError(t, err)
	assert.Equal(t, Cost{Rep: 30}, reward)
	sect.ApplyAllianceWishReward(reward)
	assert.Equal(t, Cost{Stone: math.MaxInt, Rep: math.MaxInt}, sect.Res)
}

func TestAllianceWishFullStockOfflinePreview(t *testing.T) {
	sect := NewSect(1, 0)
	sect.Res.Stone = math.MaxInt - 1
	sect.ApplyAllianceWishBoostReward()
	sect.Tick(hour)
	assert.Equal(t, math.MaxInt, sect.Res.Stone, "点香后预览离线产出不能把满仓库存变成负数")
}

func TestAllianceWishRefusalDoesNotReserveReceipt(t *testing.T) {
	const day = "2027-01-04"
	sv := &Save{Sect: NewSect(1, 0)}
	s := sv.Sect
	s.AllianceWishDay, s.AllianceWishKind = day, "stone"
	s.AllianceWishRequests = map[string]string{"repeat": "sum"}
	for _, tc := range []struct {
		id, day string
		want    error
	}{{"repeat", day, ErrReplayed}, {"old", "2027-01-03", ErrStaleState}} {
		before := auditSnapshot(t, sv)
		assert.ErrorIs(t, sv.AdmitAllianceWish(tc.id, "sum", 1799107200, tc.day), tc.want)
		assert.Equal(t, before, auditSnapshot(t, sv))
	}
	state := AllianceWishState{Day: day, Wishes: []AllianceWish{{UserId: 1, Kind: "stone", Boosts: 2, Boosters: []int{2, 3}}}}
	s.AllianceBoostDay = "2027-01-05"
	assert.False(t, state.View(1, s, nil).Claimable)
	s.AllianceBoostDay = day
	s.Res.Stone = math.MaxInt
	assert.False(t, state.View(1, s, nil).Claimable)
	_, err := s.ClaimAllianceWish(day, "stone")
	assert.Error(t, err)
	assert.False(t, s.AllianceWishClaimed)
}

func TestAllianceWishFutureWallAndFullBoost(t *testing.T) {
	state := ReadAllianceWish(`{"day":"2027-01-05","wishes":[{"user_id":1,"kind":"stone","boosts":2,"boosters":[2,3]}]}`, "2027-01-04")
	s := NewSect(1, 0)
	s.AllianceWishDay, s.AllianceWishKind = "2027-01-05", "stone"
	assert.False(t, state.View(1, s, nil).Claimable)
	s.Res.Stone, s.Res.Rep = math.MaxInt, math.MaxInt
	assert.Error(t, s.BoostAllianceWish("2027-01-05", 2))
	assert.Zero(t, s.AllianceBoostCount)
}

func TestAllianceWishReplayPreservesOtherReceipts(t *testing.T) {
	const now = 1799020800
	sv := &Save{Sect: NewSect(1, 0)}
	require.NoError(t, sv.Admit("same", "sum", now))
	sv.Receipts = append(sv.Receipts, Receipt{Id: "older", Sum: "other", At: now - 3*86400})
	before := auditSnapshot(t, sv)
	err := sv.AdmitAllianceWish("same", "sum", now, "2027-01-04")
	require.ErrorIs(t, err, ErrReplayed)
	assert.Equal(t, before, auditSnapshot(t, sv))
}
