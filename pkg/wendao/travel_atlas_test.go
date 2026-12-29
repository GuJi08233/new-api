package wendao

import (
	"math"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestTravelAtlasDiscoversOnePerSettlementAcrossAllRoutes(t *testing.T) {
	sv := newTravelSave(t)
	h := sv.Hero
	h.Realm = 4
	for _, id := range []string{"c2_arrive", "c3_arrive", "c4_arrive", "c5_arrive", "gx_tide"} {
		h.Nodes[id] = &NodeRecord{Clears: 1}
	}
	assert.Nil(t, (&Save{}).TravelAtlasView())
	assert.Equal(t, 18, sv.TravelAtlasView().Total)
	ids := make(map[string]bool)
	rng := sv.Sect.Rng
	for region, route := range Regions {
		for trip := 1; trip <= 4; trip++ {
			before := sv.TravelAtlasView()
			require.NoError(t, sv.StartTravel(region, 0))
			_, err := sv.FinishTravel("stale", 0)
			require.ErrorIs(t, err, ErrUnavailable)
			assert.Equal(t, before, sv.TravelAtlasView())
			_, err = sv.FinishTravel(h.Travel.Token, 0)
			require.NoError(t, err)
			after := sv.TravelAtlasView()
			row := after.Regions[region]
			assert.Equal(t, region, row.Region)
			assert.Equal(t, route.Id, row.Id)
			assert.Equal(t, 3*region+min(trip, 3), after.Found)
			assert.Equal(t, min(trip, 3), row.Found)
			assert.Equal(t, trip >= 3, row.Claimable)
			assert.False(t, row.Claimed)
			for i, c := range row.Curios {
				if before.Regions[region].Curios[i].Found {
					assert.True(t, c.Found)
				}
				assert.Equal(t, "wendao.atlas."+c.Id+".source", c.SourceKey)
				if c.Found {
					assert.Equal(t, "wendao.atlas."+c.Id+".name", c.NameKey)
					assert.Equal(t, "wendao.atlas."+c.Id+".story", c.StoryKey)
					ids[c.Id] = true
				} else {
					assert.Empty(t, c.NameKey)
					assert.Empty(t, c.StoryKey)
				}
			}
		}
	}
	assert.Len(t, ids, 18)
	assert.Equal(t, rng, sv.Sect.Rng)
	assert.Equal(t, 6, sv.TravelAtlasView().Claimable)
	assert.Empty(t, sv.Sect.Res)
	assert.Zero(t, h.Exp)
	region := 5
	events := heroAct(t, sv, HeroAction{Type: "atlas_claim", Region: &region})
	assert.Contains(t, events, Ev{K: "atlas_claim", S: "guixu", Exp: 800, Stone: 360})
	assert.Equal(t, 5, sv.TravelAtlasView().Claimable)
	assert.True(t, sv.TravelAtlasView().Regions[0].Claimable)
	assert.True(t, sv.TravelAtlasView().Regions[5].Claimed)
}

func TestTravelAtlasDiscoveryIsIndependentOfFinishTimeAndReload(t *testing.T) {
	sv := newTravelSave(t)
	require.NoError(t, sv.StartTravel(0, 1234))
	data, err := sv.Encode()
	require.NoError(t, err)
	assert.NotContains(t, data, `"atlas"`)
	again, err := ParseSave(data)
	require.NoError(t, err)
	_, err = sv.FinishTravel(sv.Hero.Travel.Token, 1235)
	require.NoError(t, err)
	_, err = again.FinishTravel(again.Hero.Travel.Token, 1234+OfflineCap)
	require.NoError(t, err)
	assert.Equal(t, sv.TravelAtlasView().Regions[0].Curios, again.TravelAtlasView().Regions[0].Curios)
}

func TestTravelAtlasLegacyCluesSurviveReceiptExpiry(t *testing.T) {
	sv, err := ParseSave(`{"schema":23,"hero":{"class":"warrior","layer":1,"realm":4,"nodes":{
		"c1_boss":{"clears":1},"c2_arrive":{"clears":1},"c3_drake":{"clears":1},
		"c4_arrive":{"clears":1},"gx_tide":{"clears":1},"gx_warden":{"clears":1}}},
		"sect":{"res":{"stone":93}},"receipts":[
		{"id":"a","travel_loot":{"region":1}},{"id":"b","travel_loot":{"region":1}},
		{"id":"c","travel_loot":{"region":3}},{"id":"d","travel_loot":{"region":99}}]}`)
	require.NoError(t, err)
	assert.Equal(t, 23, sv.Schema)
	v := sv.TravelAtlasView()
	assert.Equal(t, 4, v.Found)
	assert.Zero(t, v.Claimable)
	for i, want := range []int{1, 1, 1, 0, 0, 1} {
		assert.Equal(t, want, v.Regions[i].Found, Regions[i].Id)
		assert.Equal(t, want == 1, v.Regions[i].Curios[0].Found)
	}
	require.NoError(t, sv.Admit("fresh", "sum", ReceiptTTL+1))
	require.Len(t, sv.Receipts, 1)
	data, err := sv.Encode()
	require.NoError(t, err)
	assert.NotContains(t, data, "wendao.atlas.")
	again, err := ParseSave(data)
	require.NoError(t, err)
	assert.Equal(t, v, again.TravelAtlasView())
	assert.Equal(t, 93, again.Sect.Res.Stone)
	assert.Zero(t, again.Hero.Exp)
	require.NoError(t, again.StartTravel(1, 0))
	_, err = again.FinishTravel(again.Hero.Travel.Token, 0)
	require.NoError(t, err)
	assert.Equal(t, 2, again.TravelAtlasView().Regions[1].Found)
}

func TestTravelAtlasRejectedClaimsDoNotAdvanceCultivation(t *testing.T) {
	sv := newTravelSave(t)
	region := 0
	claim := HeroAction{Type: "atlas_claim", Region: &region}
	for range 3 {
		require.NoError(t, sv.StartTravel(region, 0))
		_, err := sv.FinishTravel(sv.Hero.Travel.Token, 0)
		require.NoError(t, err)
	}
	heroAct(t, sv, claim)
	h := sv.Hero
	day, last, exp, stock := h.Day, h.Last, h.Exp, sv.Sect.Res
	for _, tc := range []struct {
		region int
		want   error
	}{
		{0, ErrUnavailable}, // 已领，跨日重试
		{1, ErrUnavailable}, // 尚未集齐
		{len(Regions), ErrAction},
	} {
		_, err := sv.HeroApply(HeroAction{Type: "atlas_claim", Region: &tc.region}, 3600, "d2", 0)
		require.ErrorIs(t, err, tc.want)
		assert.Equal(t, day, h.Day)
		assert.Equal(t, last, h.Last)
		assert.Equal(t, exp, h.Exp)
		assert.Equal(t, stock, sv.Sect.Res)
	}
}

func TestTravelAtlasClaimCapsAndPermanentStamp(t *testing.T) {
	sv := newTravelSave(t)
	for i := range 3 {
		var err error
		if i == 2 {
			region := 0
			_, err = sv.HeroApply(HeroAction{Type: "atlas_claim", Region: &region}, 0, "d1", 0)
			require.ErrorIs(t, err, ErrUnavailable)
		}
		require.NoError(t, sv.StartTravel(0, 0))
		_, err = sv.FinishTravel(sv.Hero.Travel.Token, 0)
		require.NoError(t, err)
	}
	sv.Hero.Layer, sv.Hero.Exp = MaxLayer, ExpNeed(0, MaxLayer)-2.5
	sv.Sect.Res.Stone = math.MaxInt - 3
	reward := sv.TravelAtlasView().Regions[0]
	assert.Equal(t, 2.5, reward.Exp)
	assert.Equal(t, 3, reward.Stone)
	region := 0
	claim := HeroAction{Type: "atlas_claim", Region: &region}
	events := heroAct(t, sv, claim)
	assert.Contains(t, events, Ev{K: "atlas_claim", S: "qinglan", Exp: 2.5, Stone: 3})
	assert.True(t, sv.Hero.Bottleneck())
	assert.Equal(t, math.MaxInt, sv.Sect.Res.Stone)
	data, err := sv.Encode()
	require.NoError(t, err)
	again, err := ParseSave(data)
	require.NoError(t, err)
	stamped := again.TravelAtlasView().Regions[0]
	assert.True(t, stamped.Claimed)
	assert.False(t, stamped.Claimable)
	assert.Equal(t, 3, stamped.Found)
	_, err = again.HeroApply(claim, 0, "d1", 0)
	require.ErrorIs(t, err, ErrUnavailable)
}

func TestWorldTravelAtlasDamagedExperience(t *testing.T) {
	sv := looseSave(t)
	h := sv.Hero
	h.Exp = math.NaN()
	h.AtlasMask = atlasCurios
	v := sv.TravelAtlasView()
	assert.Zero(t, v.Regions[0].Exp)
	assert.False(t, v.Regions[0].Claimable)
	assert.False(t, h.canClaimTravelAtlas(-1))
}
