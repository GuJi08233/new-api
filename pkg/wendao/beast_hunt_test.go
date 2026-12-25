package wendao

import (
	"math"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/pkg/dungeon"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// 固定测试服密钥，玩家 3 在 24 日的宝藏位于 0、6、11。
func newBeastHuntSave(t *testing.T) (*Save, int64) {
	t.Helper()
	previous := common.CryptoSecret
	common.CryptoSecret = "hunt-test"
	t.Cleanup(func() { common.CryptoSecret = previous })
	now := time.Date(2026, 12, 24, 23, 59, 59, 0, time.UTC).Unix()
	sv := newHeroSave(t, dungeon.ClassMage)
	sv.Hero.Last, sv.Sect.Res = now, Cost{}
	return sv, now
}

func TestBeastHuntHintsRewardsAndRoundTrip(t *testing.T) {
	sv, now := newBeastHuntSave(t)
	const day = "2026-12-24"
	raw, err := sv.Encode()
	require.NoError(t, err)
	assert.Contains(t, raw, `"schema":23`)
	assert.NotContains(t, raw, "beast_hunt")
	sv, err = ParseSave(raw)
	require.NoError(t, err)
	v := sv.Hero.View(sv.Sect, now, "2026-12-25").BeastHunt
	assert.Equal(t, &BeastHuntView{Day: day, Limit: 5, Remaining: 5, Total: 3, Cells: []BeastHuntCell{}}, v)
	assert.Nil(t, sv.Hero.BeastHunt)
	rng := sv.Sect.Rng

	want := []BeastHuntCell{
		{Cell: 1, Hint: "hot"},
		{Cell: 0, Hint: "found", Herb: 10},
		// 4 紧邻已挖出的 0，如今最近的是 6。格 1 的旧提示仍为炙热。
		{Cell: 4, Hint: "warm"},
		{Cell: 6, Hint: "found", Herb: 10},
		{Cell: 11, Hint: "found", Herb: 10, Stone: 20, Bonus: true},
	}
	for i, result := range want {
		a := HeroAction{Type: "beast_sniff", Cell: &result.Cell, UserID: 3, ExpectedDay: day, RequestId: strconv.Itoa(i)}
		events, err := sv.HeroApply(a, now, "2026-12-25", 0)
		require.NoError(t, err)
		assert.Equal(t, []Ev{{K: "beast_sniff", BeastSniff: &result}}, events)
		raw, err = sv.Encode()
		require.NoError(t, err)
		sv, err = ParseSave(raw)
		require.NoError(t, err)
		view := sv.Hero.BeastHuntView(now)
		require.NotNil(t, view)
		assert.Equal(t, want[:i+1], view.Cells)
		assert.Equal(t, 4-i, view.Remaining)
		assert.Equal(t, []int{0, 1, 1, 2, 3}[i], view.Found)
		assert.Equal(t, 10*view.Found, sv.Sect.Res.Herb)
		if i == 0 {
			// 模拟服务重启后密钥变化，不得重排已开始的盘面。
			common.CryptoSecret = "rotated"
		}
	}
	assert.Equal(t, Cost{Herb: 30, Stone: 20}, sv.Sect.Res)
	assert.Equal(t, rng, sv.Sect.Rng)
	assert.Equal(t, 23, sv.Schema)
}

func TestBeastHuntDailyBoardAndAttemptLimit(t *testing.T) {
	sv, now := newBeastHuntSave(t)
	const day = "2026-12-24"
	// 同一用户、日期在不同存档和请求编号下都有相同的三个命中点。
	for i, cell := range []int{11, 6, 0} {
		a := HeroAction{Type: "beast_sniff", Cell: &cell, UserID: 3, ExpectedDay: day, RequestId: "find-" + strconv.Itoa(cell)}
		evs, err := sv.HeroApply(a, now, day, 999)
		require.NoError(t, err)
		require.Len(t, evs, 1)
		assert.Equal(t, "found", evs[0].BeastSniff.Hint)
		assert.Equal(t, i == 2, evs[0].BeastSniff.Bonus)
	}
	a := HeroAction{Type: "beast_sniff", Cell: new(12), UserID: 3, ExpectedDay: day, RequestId: "extra"}
	_, err := sv.HeroApply(a, now, day, 0)
	require.ErrorIs(t, err, ErrUnavailable)
	assert.Equal(t, 0, sv.Hero.BeastHuntView(now).Remaining)

	other := newHeroSave(t, dungeon.ClassMage)
	other.Hero.Last = now
	a.UserID, a.Cell = 42, new(0)
	evs, err := other.HeroApply(a, now, day, 0)
	require.NoError(t, err)
	assert.Equal(t, "cool", evs[0].BeastSniff.Hint)

	misses := newHeroSave(t, dungeon.ClassMage)
	misses.Hero.Last = now
	a.UserID = 3
	for i, cell := range []int{12, 8, 3, 7, 15} {
		a.Cell, a.RequestId = &cell, strconv.Itoa(cell)
		events, err := misses.HeroApply(a, now, day, 0)
		require.NoError(t, err)
		assert.Equal(t, []string{"cool", "warm", "warm", "hot", "hot"}[i], events[0].BeastSniff.Hint)
	}
	before, err := misses.Encode()
	require.NoError(t, err)
	a.Cell, a.RequestId = new(0), "sixth"
	_, err = misses.HeroApply(a, now, day, 0)
	require.ErrorIs(t, err, ErrUnavailable)
	after, err := misses.Encode()
	require.NoError(t, err)
	assert.Equal(t, before, after)
}

func TestBeastHuntRejectionsAndUTCRollover(t *testing.T) {
	sv, now := newBeastHuntSave(t)
	const day, localDay = "2026-12-24", "2026-12-25"
	first := HeroAction{Type: "beast_sniff", UserID: 3, ExpectedDay: day, RequestId: "first", Cell: new(0)}
	_, err := sv.HeroApply(first, now, localDay, 0)
	require.NoError(t, err)
	before, err := sv.Encode()
	require.NoError(t, err)
	for _, tc := range []struct {
		cell         *int
		id, expected string
		at           int64
		want         error
	}{
		{nil, "missing", day, now, ErrAction},
		{new(-1), "negative", day, now, ErrAction},
		{new(16), "outside", day, now, ErrAction},
		{new(1), "", day, now, ErrAction},
		{new(1), "  ", day, now, ErrAction},
		{new(1), strings.Repeat("a", 65), day, now, ErrAction},
		{new(1), "missing", "", now, ErrAction},
		{new(1), "malformed", "2026-02-30", now, ErrStaleState},
		{new(0), "first", day, now, ErrReplayed},
		{new(1), "first", day, now, ErrRequestReused},
		{new(0), "repeat", day, now, ErrUnavailable},
		{new(1), "stale", day, now + 1, ErrStaleState},
		{new(1), "rollback", day, now - 1, ErrStaleState},
	} {
		a := first
		a.Cell, a.RequestId, a.ExpectedDay = tc.cell, tc.id, tc.expected
		_, err = sv.HeroApply(a, tc.at, localDay, 0)
		require.ErrorIs(t, err, tc.want, tc.id)
		after, err := sv.Encode()
		require.NoError(t, err)
		assert.Equal(t, before, after, tc.id)
	}
	assert.Nil(t, sv.Hero.BeastHuntView(now-1))
	assert.Equal(t, &BeastHuntView{Day: localDay, Limit: 5, Remaining: 5, Total: 3, Cells: []BeastHuntCell{}}, sv.Hero.BeastHuntView(now+1))
	assert.Equal(t, 4, sv.Hero.BeastHuntView(now).Remaining)
	today := first
	today.ExpectedDay, today.RequestId = localDay, "today"
	_, err = sv.HeroApply(today, now+1, localDay, 0)
	require.NoError(t, err)
	assert.Equal(t, 4, sv.Hero.BeastHuntView(now+1).Remaining)
	sv.Hero.Last = now // 即使闭关时间缺失，也不能覆盖未来的盘面。
	_, err = sv.HeroApply(first, now, localDay, 0)
	assert.ErrorIs(t, err, ErrStaleState)
	assert.Nil(t, sv.Hero.BeastHuntView(now))
}

func TestBeastHuntCappedGiftsStillSpendTheCell(t *testing.T) {
	sv, now := newBeastHuntSave(t)
	const day = "2026-12-24"
	sv.Sect.Res = Cost{Herb: math.MaxInt - 2, Stone: math.MaxInt}
	for _, result := range []BeastHuntCell{
		{Cell: 0, Hint: "found", Herb: 2, Capped: true},
		{Cell: 6, Hint: "found", Capped: true},
		{Cell: 11, Hint: "found", Bonus: true, Capped: true},
	} {
		a := HeroAction{Type: "beast_sniff", UserID: 3, ExpectedDay: day, RequestId: strconv.Itoa(result.Cell), Cell: &result.Cell}
		evs, err := sv.HeroApply(a, now, day, 0)
		require.NoError(t, err)
		assert.Equal(t, []Ev{{K: "beast_sniff", BeastSniff: &result}}, evs)
		assert.Equal(t, evs, sv.Hero.BeastHunt.Replay(a.RequestId))
		assert.Equal(t, Cost{Herb: math.MaxInt, Stone: math.MaxInt}, sv.Sect.Res)
	}
	assert.Equal(t, 3, sv.Hero.BeastHuntView(now).Found)
}
