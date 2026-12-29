package wendao

import (
	"math"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/pkg/dungeon"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const sparBountyMidnight = int64(1704067200)

func TestSparBountyDeterministicSealedView(t *testing.T) {
	sv := newHeroSave(t, dungeon.ClassWarrior)
	h := sv.Hero
	h.Last = sparBountyMidnight
	before, err := sv.Encode()
	require.NoError(t, err)
	first := h.SparBountyView(17, sparBountyMidnight+3600)
	require.NotNil(t, first)
	second := h.SparBountyView(17, sparBountyMidnight+86399)
	assert.Equal(t, first, second)
	assert.Len(t, first.Omens, 3)
	assert.False(t, first.Claimed)
	assert.Nil(t, first.Result)
	raw, err := common.Marshal(first)
	require.NoError(t, err)
	assert.NotContains(t, string(raw), "moves")
	after, err := sv.Encode()
	require.NoError(t, err)
	assert.Equal(t, before, after, "preview must not mutate the save")
	assert.NotEqual(t, first, h.SparBountyView(18, sparBountyMidnight))
}

func TestSparBountyTriangleSettlementAndRollover(t *testing.T) {
	sv := newHeroSave(t, dungeon.ClassMage)
	h := sv.Hero
	h.Last = sparBountyMidnight
	sv.Sect.Res = Cost{}
	challenge := sparBountyChallengeFor(9, sparBountyMidnight)
	winning := make([]int, 3)
	for i, friend := range challenge.Moves {
		winning[i] = (friend + 1) % 3
	}
	got, err := sv.HeroApply(HeroAction{Type: "spar_bounty", UserID: 9, ExpectedDay: challenge.Day, Moves: winning}, sparBountyMidnight, challenge.Day, 0)
	require.NoError(t, err)
	assert.Equal(t, 3, h.SparBountyResult.Wins)
	assert.Equal(t, "grand", h.SparBountyResult.Outcome)
	assert.Equal(t, 1, h.SparWins)
	assert.Equal(t, Cost{Stone: 80, Herb: 30}, sv.Sect.Res)
	assert.Contains(t, got, Ev{K: "hero_spar_bounty", S: "grand", N: 3, Stone: 80, Herb: 30, Exp: 120})
	revealed := h.SparBountyView(9, sparBountyMidnight)
	require.NotNil(t, revealed)
	assert.True(t, revealed.Claimed)
	assert.Equal(t, winning, revealed.Result.Moves)
	assert.Equal(t, challenge.Moves[:], revealed.Result.FriendMoves)
	_, err = sv.HeroApply(HeroAction{Type: "spar_bounty", UserID: 9, ExpectedDay: challenge.Day, Moves: winning}, sparBountyMidnight+1, challenge.Day, 0)
	require.ErrorIs(t, err, ErrStaleState)
	next := sparBountyMidnight + 86400
	nextChallenge := sparBountyChallengeFor(9, next)
	h.Last = next
	view := h.SparBountyView(9, next)
	require.NotNil(t, view)
	assert.Equal(t, nextChallenge.Day, view.Day)
	assert.False(t, view.Claimed)
	assert.Nil(t, view.Result)
	assert.Equal(t, 1, view.SparWins)
}

func TestSparBountyInvalidAndClockRollbackDoNotMutate(t *testing.T) {
	sv := newHeroSave(t, dungeon.ClassWarrior)
	h := sv.Hero
	h.Last = sparBountyMidnight
	before, err := sv.Encode()
	require.NoError(t, err)
	for _, action := range []HeroAction{
		{Type: "spar_bounty", UserID: 0, ExpectedDay: "2024-01-01", Moves: []int{0, 1, 2}},
		{Type: "spar_bounty", UserID: 3, ExpectedDay: "2024-01-01", Moves: []int{0, 1}},
		{Type: "spar_bounty", UserID: 3, ExpectedDay: "2024-01-01", Moves: []int{0, 1, 3}},
		{Type: "spar_bounty", UserID: 3, ExpectedDay: "2023-12-31", Moves: []int{0, 1, 2}},
	} {
		_, err = sv.HeroApply(action, sparBountyMidnight, "2024-01-01", 0)
		require.Error(t, err)
	}
	afterInvalid, err := sv.Encode()
	require.NoError(t, err)
	assert.Equal(t, before, afterInvalid)
	h.Last = sparBountyMidnight + 86400
	assert.Nil(t, h.SparBountyView(3, sparBountyMidnight))
}

func TestSparBountyCapacityAndPermanentWins(t *testing.T) {
	sv := newHeroSave(t, dungeon.ClassWarrior)
	h := sv.Hero
	h.Last = sparBountyMidnight
	h.Layer = MaxLayer
	h.Exp = ExpNeed(h.Realm, MaxLayer) - 0.5
	h.SparWins = math.MaxInt
	sv.Sect.Res = Cost{Stone: math.MaxInt, Herb: math.MaxInt - 2}
	challenge := sparBountyChallengeFor(2, sparBountyMidnight)
	moves := make([]int, 3)
	for i, friend := range challenge.Moves {
		moves[i] = (friend + 1) % 3
	}
	evs, err := sv.HeroApply(HeroAction{Type: "spar_bounty", UserID: 2, ExpectedDay: challenge.Day, Moves: moves}, sparBountyMidnight, challenge.Day, 0)
	require.NoError(t, err)
	assert.Equal(t, math.MaxInt, sv.Sect.Res.Stone)
	assert.Equal(t, math.MaxInt, sv.Sect.Res.Herb)
	assert.Equal(t, math.MaxInt, h.SparWins)
	assert.True(t, h.Bottleneck())
	require.NotNil(t, h.SparBountyResult)
	assert.Equal(t, Cost{Herb: 2}, h.SparBountyResult.Reward)
	assert.Equal(t, 0.5, h.SparBountyResult.Exp)
	assert.Contains(t, evs, Ev{K: "hero_exp", Exp: 0.5})
	assert.Contains(t, evs, Ev{K: "hero_spar_bounty", S: "grand", N: 3, Herb: 2, Exp: 0.5})
}

func TestSparBountyClockGuardsBeforeTick(t *testing.T) {
	const now = sparBountyMidnight + 100
	action := HeroAction{Type: "spar_bounty", UserID: 3, ExpectedDay: "2024-01-01", Moves: []int{1, 1, 2}}
	for _, tc := range []struct {
		name  string
		setup func(*Save)
	}{
		{"hero", func(s *Save) { s.Hero.Last = now + 1 }},
		{"storehouse", func(s *Save) { s.Sect.Last = now + 1 }},
		{"heartbeat", func(s *Save) { s.Seen = now + 1 }},
		{"later settlement", func(s *Save) { s.Hero.SparBountyDay = "2024-01-02" }},
		{"incomplete stamp", func(s *Save) { s.Hero.SparBountyDay = action.ExpectedDay }},
	} {
		t.Run(tc.name, func(t *testing.T) {
			sv := newHeroSave(t, dungeon.ClassWarrior)
			tc.setup(sv)
			before, err := sv.Encode()
			require.NoError(t, err)
			assert.Nil(t, sv.SparBountyView(action.UserID, now))
			_, err = sv.HeroApply(action, now, action.ExpectedDay, 0)
			require.ErrorIs(t, err, ErrStaleState)
			after, err := sv.Encode()
			require.NoError(t, err)
			assert.Equal(t, before, after)
		})
	}
}

func TestSparBountySchema23AndRewardTiers(t *testing.T) {
	legacy := newHeroSave(t, dungeon.ClassWarrior)
	legacy.Hero.Last = sparBountyMidnight
	legacy.Sect.Res = Cost{}
	raw, err := legacy.Encode()
	require.NoError(t, err)
	require.Contains(t, raw, `"schema":23`)
	require.NotContains(t, raw, "spar_bounty")
	require.NotContains(t, raw, "spar_wins")

	challenge := sparBountyChallengeFor(10, sparBountyMidnight)
	for _, tc := range []struct {
		outcome string
		wins    int
		reward  Cost
		exp     float64
	}{
		{"participation", 1, Cost{Stone: 15, Herb: 8}, 25},
		{"small", 2, Cost{Stone: 50, Herb: 20}, 70},
	} {
		t.Run(tc.outcome, func(t *testing.T) {
			sv, err := ParseSave(raw)
			require.NoError(t, err)
			start := sv.SparBountyView(10, sparBountyMidnight)
			require.NotNil(t, start)
			assert.False(t, start.Claimed)
			assert.Zero(t, start.SparWins)
			moves := []int{(challenge.Moves[0] + 1) % 3, challenge.Moves[1], (challenge.Moves[2] + 2) % 3}
			if tc.wins == 2 {
				moves[1] = (challenge.Moves[1] + 1) % 3
			}
			_, err = sv.HeroApply(HeroAction{Type: "spar_bounty", UserID: 10, ExpectedDay: start.Day, Moves: moves}, sparBountyMidnight, start.Day, 0)
			require.NoError(t, err)
			encoded, err := sv.Encode()
			require.NoError(t, err)
			restored, err := ParseSave(encoded)
			require.NoError(t, err)
			assert.Equal(t, 23, restored.Schema)
			got := restored.SparBountyView(10, sparBountyMidnight)
			require.NotNil(t, got)
			require.NotNil(t, got.Result)
			assert.Equal(t, moves, got.Result.Moves)
			assert.Equal(t, tc.wins, got.Result.Wins)
			assert.Equal(t, tc.outcome, got.Result.Outcome)
			assert.Equal(t, tc.reward, got.Result.Reward)
			assert.Equal(t, tc.reward, restored.Sect.Res)
			assert.Equal(t, tc.exp, got.Result.Exp)
			assert.Equal(t, tc.exp, restored.Hero.Exp)
			assert.Zero(t, got.SparWins)
			assert.Equal(t, "win", got.Result.Rounds[0].Result)
			assert.Equal(t, "loss", got.Result.Rounds[2].Result)
			if tc.wins == 1 {
				assert.Equal(t, "draw", got.Result.Rounds[1].Result)
			}
			restored.Hero.SparBountyResult.Rounds[0].FriendMove = -1
			assert.Nil(t, restored.SparBountyView(10, sparBountyMidnight))
		})
	}
}

func TestHeroMovesLegacyReceiptEncoding(t *testing.T) {
	// 老客户端的整数步数（包括 0）不能变成数组或从收据摘要中消失。
	var a HeroAction
	require.NoError(t, common.UnmarshalJsonStr(`{"action":"sync","moves":0}`, &a))
	data, err := common.Marshal(a)
	require.NoError(t, err)
	assert.Contains(t, string(data), `"moves":0`)
	require.Error(t, common.UnmarshalJsonStr(`{"action":"spar_bounty","moves":[1,null,2]}`, &a))
}

func TestSparBountyOmensDoNotIdentifyFinalMoves(t *testing.T) {
	original := common.CryptoSecret
	t.Cleanup(func() { common.CryptoSecret = original })
	const now = sparBountyMidnight
	action := HeroAction{Type: "spar_bounty", UserID: 9, ExpectedDay: "2024-01-01", Moves: []int{1, 0, 2}}
	first, second := newHeroSave(t, dungeon.ClassMage), newHeroSave(t, dungeon.ClassMage)
	first.Hero.Last, second.Hero.Last = now, now
	common.CryptoSecret = "test-spar-alpha"
	preview := first.SparBountyView(action.UserID, now)
	require.NotNil(t, preview)
	_, err := first.HeroApply(action, now, action.ExpectedDay, 0)
	require.NoError(t, err)
	report := first.SparBountyView(action.UserID, now)
	require.NotNil(t, report)
	require.NotNil(t, report.Result)

	// 同一份公开题面在不同的服务端密钥下可以有不同的真招。已落盘的战报不能受换钥影响。
	common.CryptoSecret = "test-spar-beta"
	assert.Equal(t, preview, second.SparBountyView(action.UserID, now))
	_, err = second.HeroApply(action, now, action.ExpectedDay, 0)
	require.NoError(t, err)
	other := second.SparBountyView(action.UserID, now)
	require.NotNil(t, other)
	require.NotNil(t, other.Result)
	assert.NotEqual(t, report.Result.FriendMoves, other.Result.FriendMoves)
	assert.Equal(t, report, first.SparBountyView(action.UserID, now))
}

func TestWorldSparReceiptBoundsAndIsolation(t *testing.T) {
	h := &Hero{Layer: 1}
	s := NewSect(1, 0)
	challenge := sparBountyChallengeFor(3, 100)
	h.applySparBounty(s, []int{1, 2, 0}, challenge)
	v := h.SparBountyView(3, 100)
	require.NotNil(t, v)
	v.Result.Moves[0] = -1
	assert.Equal(t, 1, h.SparBountyResult.Moves[0])
	h.SparBountyResult.Moves[0] = 1
	h.SparBountyResult.Reward.Rep = 1
	assert.Nil(t, h.SparBountyView(3, 100))
	h.SparBountyResult.Reward.Rep = 0
	h.SparBountyResult.Exp = math.NaN()
	assert.False(t, h.SparBountyResult.ValidForDay(challenge.Day))
}
