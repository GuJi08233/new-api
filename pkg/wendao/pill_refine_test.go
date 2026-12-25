package wendao

import (
	"math"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestPillRefineSmoke(t *testing.T) {
	const now int64 = 1704067200
	sv, err := ParseSave(`{"schema":23,"sect":{"version":1},"hero":{"class":"warrior","layer":1,"last":1704067200}}`)
	require.NoError(t, err)
	a := PillRefineAction{Action: "probe", Herbs: []int{0, 1, 2}, Fire: 0, ExpectedDay: "2024-01-01", RequestID: "p1"}
	require.NoError(t, sv.Admit(a.RequestID, "sum", now))
	require.NoError(t, sv.ApplyPillRefine(a, 1, now, "2024-01-01"))
	require.Len(t, sv.Hero.PillRefine.Probes, 1)
	require.NotNil(t, sv.PillRefineReceipt(a, now))
	b := PillRefineAction{Action: "settle", Herbs: []int{0, 1, 2}, Fire: 0, ExpectedDay: "2024-01-01", RequestID: "s1"}
	require.NoError(t, sv.Admit(b.RequestID, "sum2", now))
	require.NoError(t, sv.ApplyPillRefine(b, 1, now, "2024-01-01"))
	require.True(t, sv.Hero.PillRefine.Done)
	require.NotNil(t, sv.PillRefineView(1, now).Reward)
}

func newPillRefineSave(t *testing.T, now int64) *Save {
	t.Helper()
	sv, err := ParseSave(`{"schema":23,"sect":{"version":1},"hero":{"class":"warrior","layer":1,"last":1704067200}}`)
	require.NoError(t, err)
	return sv
}

func applyPillRefineForTest(t *testing.T, sv *Save, a PillRefineAction, now int64) {
	t.Helper()
	sum, err := PillRefineRequestSum(a)
	require.NoError(t, err)
	require.NoError(t, sv.Admit(a.RequestID, sum, now))
	require.NoError(t, sv.ApplyPillRefine(a, 1, now, PillRefineDay(now)))
}

func TestPillRefineReceiptAndStateTamperAreHidden(t *testing.T) {
	const now int64 = 1704067200
	sv := newPillRefineSave(t, now)
	probe := PillRefineAction{Action: "probe", Herbs: []int{0, 1, 2}, Fire: 0, ExpectedDay: "2024-01-01", RequestID: "p1"}
	applyPillRefineForTest(t, sv, probe, now)
	settle := PillRefineAction{Action: "settle", Herbs: []int{2, 3, 4}, Fire: 1, ExpectedDay: "2024-01-01", RequestID: "s1"}
	applyPillRefineForTest(t, sv, settle, now)

	require.NotNil(t, sv.PillRefineView(1, now))
	sv.Receipts[1].PillRefine.Reward.Gain.Stone++
	assert.Nil(t, sv.PillRefineView(1, now), "a changed reward must invalidate the public board")

	sv.Receipts[1].PillRefine.Reward.Gain.Stone--
	sv.Hero.PillRefine.Seed++
	assert.Nil(t, sv.PillRefineView(1, now), "a changed private seed must invalidate the public board")
}

func TestPillRefineCapacityRejectionLeavesNoReservation(t *testing.T) {
	const now int64 = 1704067200
	sv := newPillRefineSave(t, now)
	sv.Sect.Res.Stone = math.MaxInt
	sv.Sect.Res.Herb = math.MaxInt
	sv.Hero.Essence = math.MaxInt
	a := PillRefineAction{Action: "probe", Herbs: []int{0, 1, 2}, Fire: 0, ExpectedDay: "2024-01-01", RequestID: "full"}
	sum, err := PillRefineRequestSum(a)
	require.NoError(t, err)
	require.NoError(t, sv.Admit(a.RequestID, sum, now))
	require.ErrorIs(t, sv.ApplyPillRefine(a, 1, now, PillRefineDay(now)), ErrItemLimit)
	assert.Nil(t, sv.Receipt(a.RequestID))
	assert.Nil(t, sv.Hero.PillRefine)

	sv.Sect.Res.Stone--
	require.NoError(t, sv.Admit(a.RequestID, sum, now))
	require.NoError(t, sv.ApplyPillRefine(a, 1, now, PillRefineDay(now)))
}

func TestPillRefineArchiveDoesNotBlockTheNextDay(t *testing.T) {
	const now int64 = 1704067200
	sv := newPillRefineSave(t, now)
	a := PillRefineAction{Action: "probe", Herbs: []int{0, 1, 2}, Fire: 0, ExpectedDay: "2024-01-01", RequestID: "archive-1"}
	applyPillRefineForTest(t, sv, a, now)
	// Force the normal receipt window to archive the prior day's receipt.
	require.NoError(t, sv.Admit("other", "other", now+ReceiptTTL))
	require.NotEmpty(t, sv.PillRefineArchive)
	next := time.Unix(now+86400, 0).UTC().Unix()
	view := sv.PillRefineView(1, next)
	require.NotNil(t, view)
	assert.Equal(t, PillRefineDay(next), view.Day)
}
