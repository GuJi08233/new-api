package wendao

import (
	"math"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestBeastCareGuideAndLegacySave(t *testing.T) {
	save := newDenSave(t, MaxRoomLevel)
	save.Hero.Beasts = []*Beast{{Id: 1, Kind: BeastFox, Level: 1, Aptitude: 4, Bond: 9}}
	save.Hero.NextBeast = 1
	legacy, err := save.Encode()
	require.NoError(t, err)
	require.Contains(t, legacy, `"schema":23`)
	require.NotContains(t, legacy, "beast_pet")
	save, err = ParseSave(legacy)
	require.NoError(t, err)

	guide := BeastCareRulesOf()
	require.Len(t, guide.Palates, len(BeastKinds))
	for i, kind := range BeastKinds {
		base := "wendao.beastCare." + kind
		assert.Equal(t, BeastPalate{
			Kind: kind, FruitKey: base + ".fruit", HabitKey: base + ".habit", ReactionKey: base + ".reaction",
		}, guide.Palates[i])
	}
	view := save.Hero.View(save.Sect, 0, "1970-01-01")
	assert.Equal(t, BeastCareView{Day: "1970-01-01", Limit: 2, Remaining: 2, PettedIDs: []int{}}, view.BeastCare)
	assert.Equal(t, 9, view.Beasts[0].Bond)
	data, err := save.Encode()
	require.NoError(t, err)
	assert.NotContains(t, data, "beast_pet")
	assert.NotContains(t, data, "beast_care")
	assert.NotContains(t, data, "wendao.beastCare")
}

func TestBeastCareUTCQuotaSurvivesReleaseAndReload(t *testing.T) {
	const localDay = "2026-01-05"
	now := time.Date(2026, 1, 4, 23, 59, 59, 0, time.UTC).Unix()
	save := newDenSave(t, MaxRoomLevel)
	h := save.Hero
	h.Last = now
	h.Beasts = []*Beast{
		{Id: 1, Kind: BeastDeer, Level: 1, Aptitude: 2, Played: localDay},
		{Id: 2, Kind: BeastDeer, Level: 1, Aptitude: 3},
		{Id: 3, Kind: BeastBird, Level: 1, Aptitude: 4},
	}
	h.NextBeast = 3
	pet := HeroAction{Type: "beast_pet", BeastId: 1, ExpectedDay: "2026-01-04"}
	beastAct(t, save, pet, now, localDay)
	_, err := save.HeroApply(pet, now, localDay, 0)
	assert.ErrorIs(t, err, ErrUnavailable)
	assert.Equal(t, 2, h.Beasts[0].Bond)
	beastAct(t, save, HeroAction{Type: "release", Beast: 1}, now, localDay)
	data, err := save.Encode()
	require.NoError(t, err)
	require.Contains(t, data, `"beast_pet_day":"2026-01-04"`)
	require.Contains(t, data, `"beast_pet_ids":[1]`)
	assert.NotContains(t, data, "wendao.beastCare")
	save, err = ParseSave(data)
	require.NoError(t, err)
	h = save.Hero
	pet.BeastId = 2
	beastAct(t, save, pet, now, localDay)
	assert.Empty(t, h.Beasts[0].Played)
	pet.BeastId = 3
	_, err = save.HeroApply(pet, now, localDay, 0)
	assert.ErrorIs(t, err, ErrUnavailable)
	assert.Equal(t, BeastCareView{Day: "2026-01-04", Limit: 2, PettedIDs: []int{1, 2}}, h.BeastCareView(now))

	// 同一个本地日内越过 UTC 零点。预览和过期请求不能提前写回或触发孵化。
	h.Beasts[1].Hatch = now + 1
	before, err := save.Encode()
	require.NoError(t, err)
	assert.Equal(t, BeastCareView{Day: localDay, Limit: 2, Remaining: 2, PettedIDs: []int{}}, h.BeastCareView(now+1))
	_, err = save.HeroApply(pet, now+1, localDay, 0)
	assert.ErrorIs(t, err, ErrStaleState)
	after, err := save.Encode()
	require.NoError(t, err)
	assert.Equal(t, before, after)
	pet.BeastId, pet.ExpectedDay = 2, localDay
	beastAct(t, save, pet, now+1, localDay)
	assert.Equal(t, []int{2}, h.BeastPetIDs)
	assert.Equal(t, 4, h.Beasts[0].Bond)
	pet.ExpectedDay = "2026-01-04"
	_, err = save.HeroApply(pet, now, localDay, 0)
	assert.ErrorIs(t, err, ErrStaleState, "clock rollback must not reopen yesterday")
	beastAct(t, save, HeroAction{Type: "sync"}, now+86401, "2026-01-06")
	data, err = save.Encode()
	require.NoError(t, err)
	assert.NotContains(t, data, "beast_pet")
}

func TestBeastCareEligibilityAndRewards(t *testing.T) {
	const day = "1970-01-01"
	save := newDenSave(t, MaxRoomLevel)
	h := save.Hero
	h.Last = 10
	h.Beasts = []*Beast{
		{Id: 5, Kind: BeastTiger, Aptitude: 1, Hatch: 10},
		{Id: 6, Kind: BeastApe, Aptitude: 2, Level: 2},
	}
	h.BeastPatrols = []BeastPatrol{{Id: 1, BeastId: 6, Site: BeastPatrolMistValley, EndAt: 100}}
	for _, tc := range []struct {
		id       int
		expected string
		want     error
	}{
		{0, day, ErrAction}, {-1, day, ErrAction}, {7, day, ErrAction},
		{5, "", ErrAction}, {5, "1970-01-02", ErrStaleState},
		{5, day, ErrUnavailable}, {6, day, ErrUnavailable},
	} {
		_, err := save.HeroApply(HeroAction{Type: "beast_pet", BeastId: tc.id, ExpectedDay: tc.expected}, 9, day, 0)
		assert.ErrorIs(t, err, tc.want)
	}
	require.Empty(t, h.BeastPetIDs)
	save.Rift.Crystals, save.Rift.BestTribulation = 42, 2
	save.AbyssLoot = LootDay{Day: day, Runs: 2}
	rift, err := common.Marshal(save.Rift)
	require.NoError(t, err)
	stock, rng := save.Sect.Res, save.Sect.Rng
	evs := beastAct(t, save, HeroAction{Type: "beast_pet", BeastId: 5, ExpectedDay: day}, 10, day)
	assert.Contains(t, evs, Ev{K: "hero_beast_hatch", S: BeastTiger, N: 5})
	assert.Contains(t, evs, Ev{K: "hero_beast_pet", S: BeastTiger, N: 2, V: 5, Exp: 20})
	assert.Contains(t, evs, Ev{K: "res", S: "herb", N: 12})
	assert.Contains(t, evs, Ev{K: "hero_exp", N: 5, Exp: 5})
	assert.Equal(t, 2, h.Beasts[0].Bond)
	assert.Equal(t, 20.0, h.Beasts[0].Exp)
	assert.Equal(t, 5.0, h.Exp)
	stock.Herb += 12
	assert.Equal(t, stock, save.Sect.Res)
	assert.Equal(t, rng, save.Sect.Rng)
	after, err := common.Marshal(save.Rift)
	require.NoError(t, err)
	assert.Equal(t, rift, after)
	assert.Equal(t, LootDay{Day: day, Runs: 2}, save.AbyssLoot)
}

func TestBeastCareSyncCannotReopenPreviousUTCDay(t *testing.T) {
	// UTC 零点前后仍在同一个本地记账日，不能依赖本地的切日保护。
	const localDay = "1970-01-02"
	save := newDenSave(t, MaxRoomLevel)
	h := save.Hero
	h.Last = 86399
	h.Beasts = []*Beast{{Id: 1, Kind: BeastDeer, Level: 1, Aptitude: 2}}
	pet := HeroAction{Type: "beast_pet", BeastId: 1, ExpectedDay: "1970-01-01"}
	beastAct(t, save, pet, 86399, localDay)
	beastAct(t, save, HeroAction{Type: "sync"}, 86400, localDay)
	before, err := save.Encode()
	require.NoError(t, err)
	save, err = ParseSave(before)
	require.NoError(t, err)
	assert.Zero(t, save.Hero.BeastCareView(86399).Remaining)
	_, err = save.HeroApply(pet, 86399, localDay, 0)
	assert.ErrorIs(t, err, ErrStaleState)
	assert.Equal(t, 2, save.Hero.Beasts[0].Bond)
	pet.ExpectedDay = localDay
	beastAct(t, save, pet, 86400, localDay)
	assert.Equal(t, 4, save.Hero.Beasts[0].Bond)
}

func TestBeastCareReleasedIDNotReusedWhenCounterMissing(t *testing.T) {
	const day = "1970-01-01"
	save := newDenSave(t, MaxRoomLevel)
	save.Hero.Beasts = []*Beast{{Id: 1, Kind: BeastFox, Level: 1, Aptitude: 3}}
	beastAct(t, save, HeroAction{Type: "beast_pet", BeastId: 1, ExpectedDay: day}, 0, day)
	beastAct(t, save, HeroAction{Type: "release", Beast: 1}, 0, day)
	data, err := save.Encode()
	require.NoError(t, err)
	save, err = ParseSave(data)
	require.NoError(t, err)
	beastAct(t, save, HeroAction{Type: "lure", Item: "plain"}, 0, day)
	require.Len(t, save.Hero.Beasts, 1)
	egg := save.Hero.Beasts[0]
	require.Greater(t, egg.Id, 1)
	beastAct(t, save, HeroAction{Type: "beast_pet", BeastId: egg.Id, ExpectedDay: day}, egg.Hatch, day)
	assert.Zero(t, save.Hero.BeastCareView(egg.Hatch).Remaining)
}

func TestBeastCareMaxLevelAndBottleneckStillFindHerbs(t *testing.T) {
	save := newDenSave(t, MaxRoomLevel)
	h := save.Hero
	b := &Beast{Id: 1, Kind: BeastFox, Level: MaxBeastLevel, Stage: 2, Aptitude: 5, Bond: MaxBond}
	h.Beasts = []*Beast{b}
	h.Layer, h.Exp = MaxLayer, ExpNeed(h.Realm, MaxLayer)
	before, herb := *b, save.Sect.Res.Herb
	const day = "1970-01-01"
	evs := beastAct(t, save, HeroAction{Type: "beast_pet", BeastId: 1, ExpectedDay: day}, 0, day)
	assert.Equal(t, before, *b)
	assert.Equal(t, ExpNeed(h.Realm, MaxLayer), h.Exp)
	assert.Equal(t, herb+12, save.Sect.Res.Herb)
	assert.Equal(t, 1, h.BeastCareView(0).Remaining)
	assert.ElementsMatch(t, []Ev{
		{K: "hero_beast_pet", S: BeastFox, V: 1},
		{K: "res", S: "herb", N: 12},
	}, evs)
}

func TestBeastCareCapsAndLevelUp(t *testing.T) {
	save := newDenSave(t, 1)
	h := save.Hero
	b := &Beast{Id: 1, Kind: BeastTurtle, Aptitude: 3, Level: 2, Exp: BeastExpNeed(2) - 3, Bond: MaxBond - 1}
	h.Beasts = []*Beast{b}
	h.Layer = MaxLayer
	h.Exp = ExpNeed(h.Realm, h.Layer) - 1.5
	save.Sect.Res.Herb = math.MaxInt - 1
	pet := HeroAction{Type: "beast_pet", BeastId: 1, ExpectedDay: "1970-01-01"}
	evs := beastAct(t, save, pet, 0, pet.ExpectedDay)
	assert.Contains(t, evs, Ev{K: "hero_beast_pet", S: BeastTurtle, N: 1, V: 1, Exp: 3})
	assert.Contains(t, evs, Ev{K: "hero_beast_level", S: BeastTurtle, N: 3, V: 1})
	assert.Contains(t, evs, Ev{K: "res", S: "herb", N: 1})
	assert.Contains(t, evs, Ev{K: "hero_exp", N: 1, Exp: 1.5})
	assert.Equal(t, MaxBond, b.Bond)
	assert.Equal(t, 3, b.Level)
	assert.Zero(t, b.Exp)
	assert.True(t, h.Bottleneck())
	assert.Equal(t, math.MaxInt, save.Sect.Res.Herb)

	pet.ExpectedDay = "1970-01-02"
	evs = beastAct(t, save, pet, 86400, pet.ExpectedDay)
	assert.Equal(t, []Ev{{K: "hero_beast_pet", S: BeastTurtle, V: 1}}, evs)
	assert.Equal(t, math.MaxInt, save.Sect.Res.Herb)
}

func TestBeastCareRejectsMalformedDailyRecords(t *testing.T) {
	for _, record := range []struct {
		day string
		ids []int
	}{
		{"", []int{1}}, {"2026-02-30", []int{1}}, {"2026-01-01", nil},
		{"2026-01-01", []int{0}}, {"2026-01-01", []int{1, 1}}, {"2026-01-01", []int{1, 2, 3}},
	} {
		save := newDenSave(t, MaxRoomLevel)
		save.Hero.BeastPetDay, save.Hero.BeastPetIDs = record.day, record.ids
		data, err := save.Encode()
		require.NoError(t, err)
		_, err = ParseSave(data)
		assert.Error(t, err, "%+v", record)
	}
}
