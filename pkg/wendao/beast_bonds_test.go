package wendao

import (
	"strings"
	"testing"

	"github.com/QuantumNous/new-api/pkg/doufa"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func bondByID(view BeastBondsView, id string) BeastCultivationBond {
	for _, bond := range view.Bonds {
		if bond.Id == id {
			return bond
		}
	}
	return BeastCultivationBond{}
}

func TestBeastBondCatalogDerivesOnlyFromCurrentHatchedBeasts(t *testing.T) {
	h := &Hero{
		BeastDex: map[string]int{BeastTiger: 3, BeastDeer: 3, BeastTurtle: 3, BeastFox: 3},
		Beasts: []*Beast{
			{Id: 1, Kind: BeastTiger, Aptitude: 3, Level: 1, Bond: 80},
			{Id: 2, Kind: BeastDeer, Aptitude: 3, Level: 1, Stage: 1, Bond: 80},
			{Id: 3, Kind: BeastTurtle, Aptitude: 3, Level: 1, Stage: 1, Bond: 80},
			{Id: 4, Kind: BeastFox, Aptitude: 5, Level: 1, Awaken: 1},
			{Id: 5, Kind: BeastBird, Aptitude: 3, Level: 1, Hatch: 100},
		},
	}
	view := h.BeastBondsView()
	require.Len(t, view.Bonds, 6)
	assert.Equal(t, view.Summary, h.BeastBondCultivationBonus())
	assert.Equal(t, 4, view.CurrentOwnedCount)
	assert.Equal(t, 5, view.Summary.CultivatePct)
	assert.Equal(t, 6, view.Summary.TravelPct)
	assert.Equal(t, 10, view.Summary.FeedExpPct)
	assert.True(t, bondByID(view, "element_trio").Unlocked)
	assert.False(t, bondByID(view, "element_full").Unlocked, "the egg is not a collected kind")
	assert.True(t, bondByID(view, "sacred_chorus").Unlocked)
	assert.True(t, bondByID(view, "awakened_echo").Unlocked)
	assert.ElementsMatch(t, []string{"baihu", "lu", "gui", "que", "yuan"}, bondByID(view, "element_full").RequiredKinds)

	// A historical dex entry cannot unlock the current catalog. This also proves that
	// releasing the fox immediately removes its travel and awakening effects.
	h.Beasts = h.Beasts[:3]
	view = h.BeastBondsView()
	assert.Equal(t, view.Summary, h.BeastBondCultivationBonus())
	assert.Equal(t, 4, view.Summary.TravelPct, "the two second-stage beasts remain")
	assert.False(t, bondByID(view, "fox_aura").Unlocked)
	assert.False(t, bondByID(view, "awakened_echo").Unlocked)
}

func TestBeastBondBonusesAffectCavePathsAndNeverPersist(t *testing.T) {
	save := newDenSave(t, MaxRoomLevel)
	h, s := save.Hero, save.Sect
	h.Beasts = []*Beast{
		{Id: 1, Kind: BeastTiger, Aptitude: 3, Level: 1, Bond: 80},
		{Id: 2, Kind: BeastDeer, Aptitude: 3, Level: 1, Stage: 1, Bond: 80},
		{Id: 3, Kind: BeastTurtle, Aptitude: 3, Level: 1, Stage: 1, Bond: 80},
		{Id: 4, Kind: BeastFox, Aptitude: 5, Level: 1, Awaken: 1},
		{Id: 5, Kind: BeastBird, Aptitude: 3, Level: 1},
		{Id: 6, Kind: BeastApe, Aptitude: 3, Level: 1},
	}
	baseBeasts := h.Beasts
	h.Beasts = nil
	base := h.CultivateRate(s)
	h.Beasts = baseBeasts
	assert.InDelta(t, base*1.10, h.CultivateRate(s), 1e-9)
	withBonds := h.TravelRateAt(s, 0, "").Exp
	h.Beasts = nil
	withoutBonds := h.TravelRateAt(s, 0, "").Exp
	h.Beasts = baseBeasts
	assert.InDelta(t, 1.166, withBonds/withoutBonds, 1e-9, "cultivation and travel bonuses are applied to the displayed rate")

	s.Res.Herb = 10000
	before := h.Beasts[0].Exp
	evs, err := h.feedBeast(s, 1, "herb", "bond-day")
	require.NoError(t, err)
	require.Contains(t, evs, Ev{K: "hero_beast_fed", S: BeastTiger, N: 66, V: 1}, "10% feeding bonus is settled, not just previewed")
	assert.GreaterOrEqual(t, h.Beasts[0].Exp, before)

	raw, err := save.Encode()
	require.NoError(t, err)
	assert.NotContains(t, raw, "beast_bonds", "the view is derived and adds no save field")
	assert.NotContains(t, raw, "cultivate_pct")

	trial := doufa.TrialSetup(h.Class)
	assert.Nil(t, trial.Beast, "Nine-Abyss setup never receives cave bond data")
	assert.False(t, strings.Contains(raw, "game_coin"))
}
