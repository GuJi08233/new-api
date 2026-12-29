package wendao

import (
	"math"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/pkg/dungeon"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestFolkloreGazetteRotationAndCollection(t *testing.T) {
	sv := newHeroSave(t, dungeon.ClassWarrior)
	h, s := sv.Hero, sv.Sect
	start := time.Date(2024, 2, 25, 0, 0, 0, 0, time.UTC)
	seen := map[string]bool{}
	regions := map[string]bool{}
	first := h.GazetteView(s, start.Unix())
	assert.Equal(t, 14, first.Total)
	for i := 0; i <= 14; i++ {
		now := start.AddDate(0, 0, i)
		h.Last = now.Unix() // 隔离每日微礼与离线闭关。
		day := now.Format(time.DateOnly)
		issue := h.GazetteView(s, now.Unix())
		assert.Equal(t, day, issue.Day)
		assert.False(t, issue.ReadToday)
		assert.Equal(t, issue, h.GazetteView(s, now.Unix()+86399))
		require.NotEmpty(t, issue.ArticleID)
		if i < 14 {
			assert.False(t, seen[issue.ArticleID])
		} else {
			assert.Equal(t, first.ArticleID, issue.ArticleID)
		}
		seen[issue.ArticleID], regions[issue.Region] = true, true
		before := s.Res
		events, err := sv.HeroApply(HeroAction{Type: "read_gazette", ExpectedDay: day}, now.Unix(), day, 0)
		require.NoError(t, err)
		assert.Contains(t, events, Ev{K: "read_gazette", S: issue.ArticleID, Stone: 12, Exp: 10})
		before.Stone += 12
		assert.Equal(t, before, s.Res)
		got := h.GazetteView(s, now.Unix())
		assert.True(t, got.ReadToday)
		assert.Equal(t, len(seen), got.Collected)
		for j, need := range []int{3, 7, 14} {
			m := got.Milestones[j]
			assert.Equal(t, j+1, m.Tier)
			assert.Equal(t, need, m.Need)
			assert.Equal(t, len(seen) >= need, m.Claimable)
		}
	}
	assert.Equal(t, map[string]bool{"qingyun": true, "chixia": true, "beiming": true, "wanyao": true, "guixu": true}, regions)
	assert.Equal(t, uint16(0x3fff), h.GazetteMask)
	assert.Equal(t, 2, h.Layer)
	assert.Equal(t, 50.0, h.Exp)
}

func TestFolkloreGazetteUTCAndRejectionsDoNotSettle(t *testing.T) {
	sv := newHeroSave(t, dungeon.ClassMage)
	now := time.Date(2026, 12, 31, 23, 59, 59, 0, time.UTC).Unix()
	const localDay = "2027-01-01"
	sv.Hero.Last = now
	read := HeroAction{Type: "read_gazette", ExpectedDay: "2026-12-31"}
	_, err := sv.HeroApply(read, now, localDay, 0)
	require.NoError(t, err)
	before, err := sv.Encode()
	require.NoError(t, err)
	for _, tc := range []struct {
		at  int64
		day string
	}{
		{now, read.ExpectedDay}, {now + 1, ""}, {now + 1, read.ExpectedDay},
		{now + 1, "2027-01-02"}, {now - 86400, "2026-12-30"},
	} {
		_, err = sv.HeroApply(HeroAction{Type: "read_gazette", ExpectedDay: tc.day}, tc.at, localDay, 0)
		require.ErrorIs(t, err, ErrStaleState)
	}
	// 未定义的高位不能凑满三篇。
	sv.Hero.GazetteMask |= 0xc000
	tier := 1
	_, err = sv.HeroApply(HeroAction{Type: "claim_gazette_milestone", Tier: &tier}, now+1, localDay, 0)
	require.ErrorIs(t, err, ErrUnavailable)
	sv.Hero.GazetteMask &^= 0xc000
	after, err := sv.Encode()
	require.NoError(t, err)
	assert.Equal(t, before, after)
	read.ExpectedDay = localDay
	_, err = sv.HeroApply(read, now+1, localDay, 0)
	require.NoError(t, err)
	assert.Equal(t, 2, sv.Hero.GazetteView(sv.Sect, now+1).Collected)
}

func TestFolkloreGazetteRejectsClockRollback(t *testing.T) {
	at := time.Date(2026, 12, 25, 4, 0, 0, 0, time.UTC)
	now, day := at.Unix(), at.Format(time.DateOnly)
	tier := 1
	for _, tc := range []struct {
		name                 string
		heroLast, sectLast   int64
		gazetteDay, dailyDay string
	}{
		{"hero already settled today", now + 1, now, "", day},
		{"storehouse already settled today", now, now + 1, "", day},
		{"later UTC stamp", now, now, "2026-12-26", day},
		{"later local tasks", now, now, "", "2026-12-26"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			sv := newHeroSave(t, dungeon.ClassWarrior)
			sv.Hero.Last, sv.Sect.Last = tc.heroLast, tc.sectLast
			sv.Hero.GazetteDay, sv.Sect.Daily.Day = tc.gazetteDay, tc.dailyDay
			sv.Hero.GazetteMask = 7
			// 本地功课日仅在 Save 层校验，UTC 笺的预览不能与它直接比较。
			if tc.dailyDay == day {
				view := sv.Hero.GazetteView(sv.Sect, now)
				assert.True(t, view.ClockSkew)
				assert.False(t, view.Milestones[0].Claimable)
			}
			before, err := sv.Encode()
			require.NoError(t, err)
			for _, action := range []HeroAction{
				{Type: "read_gazette", ExpectedDay: day},
				{Type: "claim_gazette_milestone", Tier: &tier},
			} {
				_, err = sv.HeroApply(action, now, day, 0)
				require.ErrorIs(t, err, ErrStaleState, action.Type)
			}
			after, err := sv.Encode()
			require.NoError(t, err)
			assert.Equal(t, before, after)
		})
	}
}

func TestFolkloreGazetteReprintIsNotANewArticle(t *testing.T) {
	sv := newHeroSave(t, dungeon.ClassMage)
	first := time.Date(2026, 12, 28, 0, 0, 0, 0, time.UTC)
	var original GazetteView
	for i := 0; i < 3; i++ {
		at := first.AddDate(0, 0, 14*i)
		sv.Hero.Last = at.Unix()
		day := at.Format(time.DateOnly)
		before := sv.Sect.Res.Stone
		_, err := sv.HeroApply(HeroAction{Type: "read_gazette", ExpectedDay: day}, at.Unix(), day, 0)
		require.NoError(t, err)
		view := sv.Hero.GazetteView(sv.Sect, at.Unix())
		if i == 0 {
			original = view
		}
		assert.Equal(t, original.ArticleID, view.ArticleID)
		assert.Equal(t, original.Mask, view.Mask)
		assert.Equal(t, 1, view.Collected)
		assert.False(t, view.Milestones[0].Claimable)
		assert.Equal(t, before+12, sv.Sect.Res.Stone)
	}
	assert.Equal(t, 30.0, sv.Hero.Exp)
}

func TestFolkloreGazetteMilestonesAndSchema23(t *testing.T) {
	sv := newHeroSave(t, dungeon.ClassRanger)
	legacy, err := sv.Encode()
	require.NoError(t, err)
	assert.NotContains(t, legacy, "gazette")
	sv, err = ParseSave(legacy)
	require.NoError(t, err)
	assert.Equal(t, 23, sv.Schema)
	rng := sv.Sect.Rng
	assert.Zero(t, sv.Hero.GazetteView(sv.Sect, 0).Collected)
	assert.Equal(t, rng, sv.Sect.Rng)
	unread, err := sv.Encode()
	require.NoError(t, err)
	assert.NotContains(t, unread, "gazette")

	sv.Hero.GazetteMask = 0x3fff
	// 三档互不依赖，每次领取后重新读档，确认位序与累计进度。
	for _, tc := range []struct {
		tier int
		gift Cost
	}{
		{3, Cost{Stone: 120, Herb: 48, Ore: 24}},
		{1, Cost{Stone: 30, Herb: 12, Ore: 6}},
		{2, Cost{Stone: 60, Herb: 24, Ore: 12}},
	} {
		want := sv.Sect.Res
		want.Stone += tc.gift.Stone
		want.Herb += tc.gift.Herb
		want.Ore += tc.gift.Ore
		action := HeroAction{Type: "claim_gazette_milestone", Tier: &tc.tier}
		_, err = sv.HeroApply(action, 0, "1970-01-01", 0)
		require.NoError(t, err)
		raw, err := sv.Encode()
		require.NoError(t, err)
		sv, err = ParseSave(raw)
		require.NoError(t, err)
		m := sv.Hero.GazetteView(sv.Sect, 0).Milestones[tc.tier-1]
		assert.True(t, m.Claimed)
		assert.False(t, m.Claimable)
		_, err = sv.HeroApply(action, 0, "1970-01-01", 0)
		require.ErrorIs(t, err, ErrUnavailable)
		assert.Equal(t, want, sv.Sect.Res)
	}
	assert.Equal(t, uint8(7), sv.Hero.GazetteClaimMask)
	assert.Equal(t, uint16(0x3fff), sv.Hero.GazetteMask)
}

func TestFolkloreGazetteActualRewardsAtCapacity(t *testing.T) {
	sv := newHeroSave(t, dungeon.ClassWarrior)
	h := sv.Hero
	h.Layer = MaxLayer
	h.Exp = ExpNeed(h.Realm, h.Layer) - 1.5
	sv.Sect.Res = Cost{Stone: math.MaxInt - 2, Herb: math.MaxInt, Ore: math.MaxInt - 1}
	v := h.GazetteView(sv.Sect, 0)
	assert.Equal(t, 1.5, v.Exp)
	assert.Equal(t, 2, v.Stone)
	events, err := sv.HeroApply(HeroAction{Type: "read_gazette", ExpectedDay: v.Day}, 0, v.Day, 0)
	require.NoError(t, err)
	assert.Contains(t, events, Ev{K: "read_gazette", S: v.ArticleID, Stone: 2, Exp: 1.5})
	assert.True(t, h.Bottleneck())
	h.GazetteMask |= 7
	tier := 1
	events, err = sv.HeroApply(HeroAction{Type: "claim_gazette_milestone", Tier: &tier}, 0, v.Day, 0)
	require.NoError(t, err)
	assert.Contains(t, events, Ev{K: "claim_gazette_milestone", N: 1, Ore: 1})
	assert.Equal(t, Cost{Stone: math.MaxInt, Herb: math.MaxInt, Ore: math.MaxInt}, sv.Sect.Res)
}

func TestWorldGazetteInvalidExperienceStopsBeforeTick(t *testing.T) {
	sv := newHearthSave(t, 100)
	sv.Hero.Exp = math.Inf(-1)
	v := sv.Hero.GazetteView(sv.Sect, 101)
	assert.Zero(t, v.Exp)
	_, err := sv.HeroApply(HeroAction{Type: "read_gazette", ExpectedDay: v.Day}, 101, v.Day, 0)
	assert.Error(t, err)
	assert.Equal(t, int64(100), sv.Hero.Last)
}
