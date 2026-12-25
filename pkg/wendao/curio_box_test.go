package wendao

import (
	"math"
	"strings"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/pkg/dungeon"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestCurioBoxSchema23Preview(t *testing.T) {
	sv, err := ParseSave(`{"schema":23,"sect":{"res":{"stone":20}},"hero":{"class":"warrior","layer":1}}`)
	require.NoError(t, err)
	at := time.Date(2026, 12, 25, 22, 0, 0, 0, time.UTC)
	v := sv.Hero.View(sv.Sect, at.Unix(), "2026-12-26").CurioBox
	require.NotNil(t, v)
	assert.Equal(t, "2026-12-25", v.Day)
	assert.Equal(t, 20, v.CostStone)
	assert.Equal(t, 2, v.DailyLimit)
	assert.Equal(t, 5, v.PityLimit)
	assert.Zero(t, v.Opened)
	assert.Zero(t, v.Pity)
	assert.Nil(t, v.Last)
	assert.Equal(t, [4]CurioBoxPrize{
		{Tier: "herb", Chance: 45, Herb: 40},
		{Tier: "ore", Chance: 30, Ore: 25},
		{Tier: "dew", Chance: 20, Herb: 10, Exp: 25},
		{Tier: "fortune", Chance: 5, Herb: 60, Ore: 40, Exp: 50},
	}, v.Pool)
	data, err := sv.Encode()
	require.NoError(t, err)
	assert.NotContains(t, data, "curio_box")
	assert.Equal(t, 23, sv.Schema)

	_, err = sv.HeroApply(HeroAction{Type: "open_curio_box", ExpectedDay: v.Day, RequestId: "first"}, at.Unix(), "2026-12-26", 0)
	require.NoError(t, err)
	assert.Zero(t, sv.Sect.Res.Stone)
	require.NotNil(t, sv.Hero.CurioBox)
	require.NotNil(t, sv.Hero.CurioBox.Last)
	data, err = sv.Encode()
	require.NoError(t, err)
	restored, err := ParseSave(data)
	require.NoError(t, err)
	assert.Equal(t, sv.Hero.CurioBox, restored.Hero.CurioBox)
	assert.Equal(t, 23, restored.Schema)
}

func TestCurioBoxDeterministicPoolBoundaries(t *testing.T) {
	// 固定建档时间覆盖每个公示区间的首尾签，不用随机采样估计概率。
	herb := CurioBoxResult{Tier: "herb", Herb: 40}
	ore := CurioBoxResult{Tier: "ore", Ore: 25}
	dew := CurioBoxResult{Tier: "dew", Herb: 10, Exp: 25}
	fortune := CurioBoxResult{Tier: "fortune", Herb: 60, Ore: 40, Exp: 50}
	for _, tc := range []struct {
		created int64
		want    CurioBoxResult
	}{
		{1767225619, herb}, {1767225808, herb}, // 0, 44
		{1767225635, ore}, {1767225732, ore}, // 45, 74
		{1767225839, dew}, {1767226007, dew}, // 75, 94
		{1767225645, fortune}, {1767225878, fortune}, // 95, 99
	} {
		for _, hour := range []int{0, 23} {
			now := time.Date(2026, 12, 25, hour, 0, 0, 0, time.UTC)
			sv := newHeroSave(t, dungeon.ClassMage)
			sv.Hero.Last, sv.Sect.Created = now.Unix(), tc.created
			sv.Sect.Res = Cost{Stone: 50, Herb: 5, Ore: 3}
			sv.Sect.Rng.S = uint64(hour)
			req := HeroAction{Type: "open_curio_box", ExpectedDay: "2026-12-25", RequestId: now.String()}
			events, err := sv.HeroApply(req, now.Unix(), req.ExpectedDay, uint64(hour))
			require.NoError(t, err)
			require.NotNil(t, sv.Hero.CurioBox)
			assert.Equal(t, &tc.want, sv.Hero.CurioBox.Last, "created=%d", tc.created)
			assert.Equal(t, 1, sv.Hero.CurioBox.Pity)
			assert.Equal(t, Cost{Stone: 30, Herb: 5 + tc.want.Herb, Ore: 3 + tc.want.Ore}, sv.Sect.Res)
			assert.Equal(t, tc.want.Exp, sv.Hero.Exp)
			assert.Equal(t, uint64(hour), sv.Sect.Rng.S)
			assert.Contains(t, events, Ev{K: "res", S: "stone", N: -20})
			assert.Contains(t, events, Ev{K: "curio_box", S: tc.want.Tier, Herb: tc.want.Herb, Ore: tc.want.Ore, Exp: tc.want.Exp})
		}
	}
}

func TestCurioBoxFiveOpensAcrossUTCDays(t *testing.T) {
	sv := newHeroSave(t, dungeon.ClassWarrior)
	sv.Sect.Created = 1767225645 // 第 1、4 匣自然上签，第 5 匣原本为露。
	start := time.Date(2026, 12, 25, 15, 59, 59, 0, time.UTC)
	local := time.FixedZone("UTC+8", 8*3600)
	for i, tier := range []string{"fortune", "herb", "herb", "fortune", "fortune", "ore"} {
		at := start.AddDate(0, 0, i/2).Add(time.Duration(i%2) * time.Second)
		now, day := at.Unix(), at.In(local).Format(time.DateOnly)
		sv.Hero.Last = now
		previous := sv.Hero.CurioBox
		v := sv.Hero.View(sv.Sect, now, day).CurioBox
		require.NotNil(t, v)
		assert.Equal(t, at.Format(time.DateOnly), v.Day)
		assert.Equal(t, i%2, v.Opened)
		assert.Equal(t, i%5, v.Pity)
		if previous != nil {
			assert.Equal(t, previous.Last, v.Last)
			assert.Equal(t, (i-1)%2+1, previous.Opened)
		}
		req := HeroAction{Type: "open_curio_box", ExpectedDay: v.Day, RequestId: at.String()}
		_, err := sv.HeroApply(req, now, day, 0)
		require.NoError(t, err)
		box := sv.Hero.CurioBox
		require.NotNil(t, box)
		require.NotNil(t, box.Last)
		assert.Equal(t, tier, box.Last.Tier)
		assert.Equal(t, i == 4, box.Last.Guaranteed)
		assert.Equal(t, (i+1)%5, box.Pity)
		assert.Equal(t, i%2+1, box.Opened)
		if i == 4 {
			assert.Equal(t, &CurioBoxResult{Tier: "fortune", Guaranteed: true, Herb: 60, Ore: 40, Exp: 50}, box.Last)
		}
		if box.Opened == 2 {
			req.RequestId = "third"
			_, err = sv.HeroApply(req, now, day, 0)
			require.ErrorIs(t, err, ErrUnavailable)
			assert.Equal(t, box, sv.Hero.CurioBox)
		}
		assert.Equal(t, 200-20*(i+1), sv.Sect.Res.Stone)
	}
}

func TestCurioBoxRejectedBeforeSettlement(t *testing.T) {
	const today = "2026-12-25"
	now := time.Date(2026, 12, 25, 0, 0, 0, 0, time.UTC).Unix()
	for _, tc := range []struct {
		name, expected, saved string
		stone                 int
		want                  error
	}{
		{"missing", "", today, 20, ErrAction},
		{"stale", "2026-12-24", today, 20, ErrStaleState},
		{"clock rollback", today, "2026-12-26", 20, ErrStaleState},
		{"short", today, "2026-12-24", 19, ErrCost},
		{"negative balance", today, today, -1, ErrCost},
		{"broken saved date", today, "2026-02-30", 20, ErrStaleState},
	} {
		t.Run(tc.name, func(t *testing.T) {
			sv := newHeroSave(t, dungeon.ClassWarrior)
			sv.Hero.CurioBox = &CurioBoxState{Day: tc.saved, Opened: 1, Pity: 4}
			sv.Sect.Res.Stone = tc.stone
			before, err := sv.Encode()
			require.NoError(t, err)
			_, err = sv.HeroApply(HeroAction{Type: "open_curio_box", ExpectedDay: tc.expected, RequestId: "try"}, now, today, 0)
			require.ErrorIs(t, err, tc.want)
			after, err := sv.Encode()
			require.NoError(t, err)
			assert.JSONEq(t, before, after)
		})
	}
}

func TestCurioBoxRequestScopeAndReplay(t *testing.T) {
	sv := newHeroSave(t, dungeon.ClassMage)
	const day = "1970-01-01"
	req := HeroAction{Type: "open_curio_box", ExpectedDay: day}
	for _, id := range []string{"", " ", "ticket ", strings.Repeat("x", RequestIdMaxLen+1)} {
		req.RequestId = id
		_, err := sv.HeroApply(req, 0, day, 0)
		require.Error(t, err)
	}
	assert.Nil(t, sv.Hero.CurioBox)
	assert.Equal(t, 200, sv.Sect.Res.Stone)

	req.RequestId = "ticket"
	_, err := sv.HeroApply(req, 0, day, 0)
	require.NoError(t, err)
	before, err := sv.Encode()
	require.NoError(t, err)
	sv, err = ParseSave(before)
	require.NoError(t, err)
	_, err = sv.HeroApply(req, 3600, day, 0)
	require.ErrorIs(t, err, ErrReplayed)
	req.ExpectedDay = "1970-01-02"
	_, err = sv.HeroApply(req, 86400, req.ExpectedDay, 0)
	require.ErrorIs(t, err, ErrRequestReused)
	after, err := sv.Encode()
	require.NoError(t, err)
	assert.JSONEq(t, before, after)
}

func TestCurioBoxInvalidProgressAndBattle(t *testing.T) {
	const day = "1970-01-01"
	for _, tc := range []struct {
		name         string
		opened, pity int
		battle       *HeroBattle
		want         error
	}{
		{"negative opened", -1, 4, nil, ErrStaleState},
		{"too many opened", 3, 4, nil, ErrStaleState},
		{"negative progress", 1, -1, nil, ErrStaleState},
		{"invalid guarantee", 1, 5, nil, ErrStaleState},
		{"hero in combat", 1, 4, &HeroBattle{Node: "c1_boss"}, ErrUnavailable},
	} {
		t.Run(tc.name, func(t *testing.T) {
			sv := newHeroSave(t, dungeon.ClassMage)
			sv.Hero.Battle = tc.battle
			sv.Hero.CurioBox = &CurioBoxState{Day: day, Opened: tc.opened, Pity: tc.pity}
			before, err := sv.Encode()
			require.NoError(t, err)
			_, err = sv.HeroApply(HeroAction{Type: "open_curio_box", ExpectedDay: day, RequestId: "try"}, 42, day, 0)
			require.ErrorIs(t, err, tc.want)
			after, err := sv.Encode()
			require.NoError(t, err)
			assert.JSONEq(t, before, after)
		})
	}
}

func TestCurioBoxRecordsActualGainsAtCapacity(t *testing.T) {
	sv := newHeroSave(t, dungeon.ClassWarrior)
	sv.Hero.CurioBox = &CurioBoxState{Day: "1970-01-01", Pity: 4}
	sv.Hero.Layer, sv.Hero.Exp = MaxLayer, ExpNeed(0, MaxLayer)-0.5
	sv.Sect.Res = Cost{Stone: 20, Herb: math.MaxInt - 1, Ore: math.MaxInt}
	_, err := sv.HeroApply(HeroAction{Type: "open_curio_box", ExpectedDay: "1970-01-01", RequestId: "cap"}, 0, "1970-01-01", 0)
	require.NoError(t, err)
	assert.Equal(t, Cost{Herb: math.MaxInt, Ore: math.MaxInt}, sv.Sect.Res)
	assert.True(t, sv.Hero.Bottleneck())
	assert.Equal(t, &CurioBoxResult{Tier: "fortune", Guaranteed: true, Herb: 1, Exp: 0.5}, sv.Hero.CurioBox.Last)
}
