package wendao

import (
	"math"
	"slices"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const sealStart = int64(1704067200) // 2024-01-01 UTC

func talismanFixture(t *testing.T) *Save {
	t.Helper()
	sv, err := ParseSave(`{"schema":23,"sect":{"version":1},"hero":{"class":"warrior","layer":1}}`)
	require.NoError(t, err)
	sv.Hero.Last = sealStart
	sv.Sect.Res = Cost{}
	return sv
}

// 独立按行列距离翻格。重复点击两次抵消，穷举所有子集正好覆盖每个最短解。
func replaySeals(mask int, moves []int) int {
	for _, cell := range moves {
		for i := range 9 {
			dr, dc := cell/3-i/3, cell%3-i%3
			if max(dr, -dr)+max(dc, -dc) <= 1 {
				mask ^= 1 << i
			}
		}
	}
	return mask
}

func optimalSeals(t *testing.T, v *TalismanSealView) []int {
	t.Helper()
	require.NotNil(t, v)
	var best []int
	for subset := range 512 {
		var moves []int
		for cell := range 9 {
			if subset&(1<<cell) != 0 {
				moves = append(moves, cell)
			}
		}
		if replaySeals(v.InitialMask, moves) == 511 && (best == nil || len(moves) < len(best)) {
			best = moves
		}
	}
	require.Contains(t, []int{3, 4}, v.Par)
	require.Len(t, best, v.Par)
	return best
}

func submitSeals(sv *Save, a TalismanSealAction, now int64) (*TalismanSealView, []Ev, error) {
	at := time.Unix(now, 0).UTC()
	return sv.SettleTalismanSeal(a, 7, now, at.Format(time.DateOnly), at.AddDate(0, 0, -1).Format(time.DateOnly))
}

func TestTalismanSealOpeningAndExactPar(t *testing.T) {
	sv := talismanFixture(t)
	before, err := sv.Encode()
	require.NoError(t, err)
	assert.NotContains(t, before, "talisman_seal")
	seen := map[int]bool{}
	for i := range 15 {
		now := sealStart + int64(i)*86400
		v := sv.TalismanSealView(7, now)
		best := optimalSeals(t, v)
		seen[len(best)] = true
		assert.Equal(t, v, sv.TalismanSealView(7, now+86399))
		assert.Equal(t, time.Unix(now, 0).UTC().Format(time.DateOnly), v.Day)
		raw, err := common.Marshal(v)
		require.NoError(t, err)
		var opening map[string]any
		require.NoError(t, common.Unmarshal(raw, &opening))
		assert.Len(t, opening, 6)
		for _, key := range []string{"day", "initial_mask", "par", "done", "solves", "milestones"} {
			assert.Contains(t, opening, key)
		}
	}
	assert.Equal(t, map[int]bool{3: true, 4: true}, seen)
	after, err := sv.Encode()
	require.NoError(t, err)
	assert.Equal(t, before, after)
	assert.Nil(t, sv.TalismanSealView(0, sealStart))
	assert.Nil(t, sv.TalismanSealView(7, sealStart-1))
}

func TestTalismanSealGradesAndReceipts(t *testing.T) {
	for _, tc := range []struct {
		grade  string
		reward TalismanSealReward
		solves int
	}{
		{"supreme", TalismanSealReward{Stone: 68, Herb: 34, Essence: 9}, 1},
		{"fine", TalismanSealReward{Stone: 40, Herb: 20, Essence: 5}, 0},
		{"plain", TalismanSealReward{Stone: 20, Herb: 10, Essence: 2}, 0},
	} {
		t.Run(tc.grade, func(t *testing.T) {
			sv := talismanFixture(t)
			v := sv.TalismanSealView(7, sealStart)
			moves := optimalSeals(t, v)
			switch tc.grade {
			case "fine":
				moves = append(moves, 8, 8)
			case "plain":
				moves = []int{0, 1, 2, 3, 4, 5, 6, 7, 8}
			}
			a := TalismanSealAction{v.Day, moves, "seal"}
			done, events, err := submitSeals(sv, a, sealStart)
			require.NoError(t, err)
			require.NotNil(t, done)
			assert.Equal(t, v.InitialMask, done.InitialMask)
			assert.True(t, done.Done)
			assert.Equal(t, tc.grade, done.Grade)
			assert.Equal(t, tc.solves, done.Solves)
			assert.Equal(t, moves, done.Moves)
			require.Len(t, done.ReferenceMoves, v.Par)
			assert.Equal(t, 511, replaySeals(v.InitialMask, done.ReferenceMoves))
			assert.Equal(t, &tc.reward, done.Reward)
			assert.Equal(t, Cost{Stone: tc.reward.Stone, Herb: tc.reward.Herb}, sv.Sect.Res)
			assert.Equal(t, tc.reward.Essence, sv.Hero.Essence)
			assert.Equal(t, []Ev{
				{K: "res", S: "stone", N: tc.reward.Stone},
				{K: "res", S: "herb", N: tc.reward.Herb},
				{K: "hero_essence", N: tc.reward.Essence},
				{K: "hero_talisman_seal", S: tc.grade, N: len(moves)},
			}, events)
			raw, err := sv.Encode()
			require.NoError(t, err)
			assert.NotContains(t, raw, "reference_moves")
			sv, err = ParseSave(raw)
			require.NoError(t, err)
			assert.Equal(t, 23, sv.Schema)
			assert.Equal(t, done, sv.TalismanSealView(7, sealStart))
			retry, replayed, err := submitSeals(sv, a, sealStart+1)
			require.ErrorIs(t, err, ErrReplayed)
			assert.Equal(t, done, retry)
			assert.Equal(t, events, replayed)
			a.Moves = []int{0}
			_, _, err = submitSeals(sv, a, sealStart+1)
			require.ErrorIs(t, err, ErrRequestReused)
			a.RequestID = "other"
			_, _, err = submitSeals(sv, a, sealStart+1)
			require.ErrorIs(t, err, ErrStaleState)
			assert.Nil(t, sv.Receipt("other"))
			assert.Equal(t, Cost{Stone: tc.reward.Stone, Herb: tc.reward.Herb}, sv.Sect.Res)
		})
	}
}

func TestTalismanSealMilestonesAndRollover(t *testing.T) {
	sv := talismanFixture(t)
	for i := range 16 {
		now := sealStart + int64(i)*86400
		v := sv.TalismanSealView(7, now)
		moves := optimalSeals(t, v)
		require.False(t, v.Done)
		assert.Empty(t, v.ReferenceMoves)
		if i == 1 {
			moves = []int{4}
		}
		a := TalismanSealAction{v.Day, moves, v.Day}
		done, _, err := submitSeals(sv, a, now)
		require.NoError(t, err)
		count := max(1, i)
		assert.Equal(t, count, done.Solves)
		for j, at := range [...]int{1, 3, 7, 15} {
			assert.Equal(t, ArrayMilestone{At: at, Lit: count >= at}, done.Milestones[j])
		}
		require.Equal(t, done, sv.TalismanSealView(7, now))
	}
	// 长期未登录，通用收据与昨日归档均过期，永久印记仍保留。
	now := sealStart + 30*86400
	require.NoError(t, sv.Admit("sync", "different", now))
	v := sv.TalismanSealView(7, now)
	require.NotNil(t, v)
	assert.Equal(t, 15, v.Solves)
	assert.True(t, v.Milestones[3].Lit)
}

func TestTalismanSealCapacityBeforeAdmission(t *testing.T) {
	sv := talismanFixture(t)
	v := sv.TalismanSealView(7, sealStart)
	best := optimalSeals(t, v)
	sv.Sect.Res = Cost{Stone: math.MaxInt, Herb: math.MaxInt}
	sv.Hero.Essence = math.MaxInt
	before, err := sv.Encode()
	require.NoError(t, err)
	for _, moves := range [][]int{{0}, best, append(slices.Clone(best), 0, 0)} {
		result, events, err := submitSeals(sv, TalismanSealAction{v.Day, moves, "retry"}, sealStart)
		require.ErrorIs(t, err, ErrItemLimit)
		assert.Nil(t, result)
		assert.Empty(t, events)
		assert.Nil(t, sv.Receipt("retry"))
		assert.Nil(t, sv.TalismanSeal)
		after, err := sv.Encode()
		require.NoError(t, err)
		assert.Equal(t, before, after)
	}
	sv.Hero.Essence--
	done, events, err := submitSeals(sv, TalismanSealAction{v.Day, best, "retry"}, sealStart)
	require.NoError(t, err)
	assert.Equal(t, &TalismanSealReward{Essence: 1, Capped: true}, done.Reward)
	assert.Equal(t, math.MaxInt, sv.Hero.Essence)
	assert.Equal(t, []Ev{{K: "hero_essence", N: 1}, {K: "hero_talisman_seal", S: "supreme", N: v.Par}}, events)
	assert.Equal(t, done, sv.TalismanSealView(7, sealStart))
}

func TestTalismanSealRejectsMisfiledReceipt(t *testing.T) {
	a := TalismanSealAction{"2024-01-01", []int{0}, "misfiled"}
	source := talismanFixture(t)
	_, _, err := submitSeals(source, a, sealStart)
	require.NoError(t, err)
	sv := talismanFixture(t)
	sv.ForgeTemperArchive = []Receipt{*source.Receipt(a.RequestID)}
	sv.ForgeTemperArchive[0].TalismanSealEvents[0].N++
	v, events, err := submitSeals(sv, a, sealStart)
	require.ErrorIs(t, err, ErrStaleState)
	assert.Nil(t, v)
	assert.Empty(t, events)
	assert.Nil(t, sv.TalismanSeal)
}

func TestTalismanSealArchiveIntegrity(t *testing.T) {
	sv := talismanFixture(t)
	a := TalismanSealAction{"2024-01-01", []int{0}, "old"}
	first, events, err := submitSeals(sv, a, sealStart)
	require.NoError(t, err)
	for i := range ReceiptKeep {
		require.NoError(t, sv.Admit(strconv.Itoa(i), "other", sealStart))
	}
	require.Nil(t, sv.Receipt("old"))
	require.Len(t, sv.TalismanSealArchive, 1)
	raw, err := sv.Encode()
	require.NoError(t, err)
	for name, corrupt := range map[string]func(*Save){
		"future time":      func(s *Save) { s.TalismanSealArchive[0].At++ },
		"future day":       func(s *Save) { s.TalismanSealArchive[0].TalismanSeal.Day = "2024-01-02" },
		"missing progress": func(s *Save) { s.TalismanSeal = nil },
		"missing receipt":  func(s *Save) { s.TalismanSealArchive = nil },
		"missing snapshot": func(s *Save) { s.TalismanSealArchive[0].TalismanSeal = nil },
		"duplicate":        func(s *Save) { s.TalismanSealArchive = append(s.TalismanSealArchive, s.TalismanSealArchive[0]) },
		"forged sum":       func(s *Save) { s.TalismanSealArchive[0].Sum = "altered" },
		"forged moves":     func(s *Save) { s.TalismanSealArchive[0].TalismanSeal.Moves[0] = 8 },
		"forged events": func(s *Save) {
			r := &s.TalismanSealArchive[0]
			r.TalismanSealEvents = append([]Ev{{K: "secret"}}, r.TalismanSealEvents...)
		},
		"forged reward": func(s *Save) { s.TalismanSeal.Reward.Stone++ },
		"forged count":  func(s *Save) { s.TalismanSeal.Solves++ },
	} {
		t.Run(name, func(t *testing.T) {
			s, err := ParseSave(raw)
			require.NoError(t, err)
			corrupt(s)
			assert.Nil(t, s.TalismanSealView(7, sealStart))
			result, evs, err := submitSeals(s, a, sealStart)
			require.ErrorIs(t, err, ErrStaleState)
			assert.Nil(t, result)
			assert.Empty(t, evs)
		})
	}
	_, err = ParseSave(strings.ReplaceAll(raw, `"moves":[0]`, `"moves":[null]`))
	require.ErrorIs(t, err, ErrStaleState)
	now := sealStart + 2*86400 - 1
	next := sv.TalismanSealView(7, now)
	second, _, err := submitSeals(sv, TalismanSealAction{next.Day, optimalSeals(t, next), "new"}, now)
	require.NoError(t, err)
	replay, evs, err := submitSeals(sv, a, now)
	require.ErrorIs(t, err, ErrReplayed)
	assert.Equal(t, first, replay)
	assert.Equal(t, events, evs)
	assert.Equal(t, second, sv.TalismanSealView(7, now))
	_, _, err = submitSeals(sv, a, now+1)
	require.ErrorIs(t, err, ErrStaleState)
	require.NoError(t, sv.Admit("old", "other", now+1))
}

func TestTalismanSealRejectedBeforeMutation(t *testing.T) {
	sv := talismanFixture(t)
	input := TalismanSealAction{ExpectedDay: "2024-01-01", Moves: []int{0}, RequestID: "retry"}
	before, err := sv.Encode()
	require.NoError(t, err)
	for _, moves := range [][]int{nil, {}, {-1}, {9}, {0, 1, 2, 3, 4, 5, 6, 7, 8, 0}} {
		a := input
		a.Moves = moves
		_, _, err := submitSeals(sv, a, sealStart)
		require.ErrorIs(t, err, ErrAction)
	}
	for _, date := range []string{"2023-12-31", "2024-01-02"} {
		a := input
		a.ExpectedDay = date
		_, _, err := submitSeals(sv, a, sealStart)
		require.ErrorIs(t, err, ErrStaleState)
	}
	sv.Hero.Battle = &HeroBattle{}
	_, _, err = submitSeals(sv, input, sealStart)
	require.ErrorIs(t, err, ErrUnavailable)
	sv.Hero.Battle = nil
	sv.Hero.Tower = &StarTower{Week: "2024-W02"}
	_, _, err = submitSeals(sv, input, sealStart)
	require.ErrorIs(t, err, ErrStaleState)
	assert.Nil(t, sv.Receipt(input.RequestID))
	sv.Hero.Tower = nil
	after, err := sv.Encode()
	require.NoError(t, err)
	assert.Equal(t, before, after)
}

// 十字翻转可交换，同一格翻转两次抵消，所以最短解一定是某个格子子集的排列。
// 独立穷举验证 512 个子集恰好覆盖 512 个盘面，每盘只需比较该子集的长度。
func TestTalismanSealThousandDailySolutions(t *testing.T) {
	best := make(map[int][]int, 512)
	for subset := range 512 {
		var moves []int
		for cell := range 9 {
			if subset&(1<<cell) != 0 {
				moves = append(moves, cell)
			}
		}
		mask := replaySeals(0x1ff, moves)
		require.NotContains(t, best, mask)
		best[mask] = moves
	}
	require.Len(t, best, 512)
	optimal, extra := talismanFixture(t), talismanFixture(t)
	seen := map[int]bool{}
	for i := range 1000 {
		now := sealStart + int64(i)*86400
		v := optimal.TalismanSealView(7, now)
		require.NotNil(t, v, "day %d", i)
		require.False(t, v.Done)
		require.Empty(t, v.ReferenceMoves)
		require.Contains(t, []int{3, 4}, v.Par)
		seen[v.Par] = true
		moves := best[v.InitialMask]
		require.Len(t, moves, v.Par, v.Day)
		a := TalismanSealAction{v.Day, moves, v.Day}
		done, _, err := submitSeals(optimal, a, now)
		require.NoError(t, err, v.Day)
		require.Equal(t, "supreme", done.Grade, v.Day)
		require.Equal(t, i+1, done.Solves)
		require.Len(t, done.ReferenceMoves, v.Par, v.Day)
		require.Equal(t, 0x1ff, replaySeals(v.InitialMask, done.ReferenceMoves), v.Day)

		// 将一对相同的点击分隔到首尾，途中和最终盘面均由实际印序决定。
		a.Moves = append([]int{i % 9}, moves...)
		a.Moves = append(a.Moves, i%9)
		require.Equal(t, 0x1ff, replaySeals(v.InitialMask, a.Moves))
		fine, _, err := submitSeals(extra, a, now)
		require.NoError(t, err, v.Day)
		require.Equal(t, "fine", fine.Grade, v.Day)
		require.Zero(t, fine.Solves)
		require.Equal(t, done.ReferenceMoves, fine.ReferenceMoves)
	}
	assert.Equal(t, map[int]bool{3: true, 4: true}, seen)
}

func TestTalismanSealAlternateOptimalOrder(t *testing.T) {
	sv := talismanFixture(t)
	a := TalismanSealAction{"2024-01-01", []int{0}, "plain"}
	first, _, err := submitSeals(sv, a, sealStart)
	require.NoError(t, err)
	moves := slices.Clone(first.ReferenceMoves)
	slices.Reverse(moves)
	require.NotEqual(t, first.ReferenceMoves, moves)
	require.Equal(t, 0x1ff, replaySeals(first.InitialMask, moves))
	a.Moves, a.RequestID = moves, "alternate"
	done, _, err := submitSeals(talismanFixture(t), a, sealStart)
	require.NoError(t, err)
	assert.Equal(t, "supreme", done.Grade)
	assert.Equal(t, moves, done.Moves)
	assert.Equal(t, first.ReferenceMoves, done.ReferenceMoves)
	assert.Equal(t, &TalismanSealReward{Stone: 68, Herb: 34, Essence: 9}, done.Reward)
}

func TestTalismanSealAuthenticatedHistory(t *testing.T) {
	sv := talismanFixture(t)
	a := TalismanSealAction{"2024-01-01", []int{0}, "first"}
	_, _, err := submitSeals(sv, a, sealStart)
	require.NoError(t, err)
	require.Nil(t, sv.TalismanSealView(8, sealStart), "同一份存档不能移交给另一玩家")
	raw, err := sv.Encode()
	require.NoError(t, err)
	fakeSum, err := (TalismanSealAction{a.ExpectedDay, []int{8}, a.RequestID}).sum()
	require.NoError(t, err)
	for name, corrupt := range map[string]func(*Save, *Receipt){
		"both totals": func(s *Save, r *Receipt) {
			s.TalismanSeal.Solves, r.TalismanSeal.Solves = 15, 15
		},
		"plausible capped payout": func(s *Save, r *Receipt) {
			s.TalismanSeal.Reward.Stone--
			s.TalismanSeal.Reward.Capped = true
			r.TalismanSeal.Reward = s.TalismanSeal.Reward
			r.TalismanSealEvents[0].N--
		},
		"rewritten moves and digest": func(s *Save, r *Receipt) {
			s.TalismanSeal.Moves[0], r.TalismanSeal.Moves[0] = 8, 8
			r.Sum = fakeSum
		},
		"valid looking prefix": func(_ *Save, r *Receipt) {
			r.TalismanSealEvents = append([]Ev{{K: "hero_bottleneck"}}, r.TalismanSealEvents...)
		},
		"moved within day":    func(_ *Save, r *Receipt) { r.At++ },
		"unsigned state":      func(s *Save, _ *Receipt) { s.TalismanSeal.Proof = "" },
		"substituted receipt": func(s *Save, r *Receipt) { r.TalismanSeal.Proof = s.TalismanSeal.Proof },
	} {
		t.Run(name, func(t *testing.T) {
			s, err := ParseSave(raw)
			require.NoError(t, err)
			corrupt(s, s.Receipt(a.RequestID))
			require.Nil(t, s.TalismanSealView(7, sealStart+10))
			_, events, err := submitSeals(s, a, sealStart+10)
			require.ErrorIs(t, err, ErrStaleState)
			assert.Empty(t, events)
			assert.Nil(t, s.TalismanSealView(7, sealStart+86400))
		})
	}
	now := sealStart + 2*86400
	require.NoError(t, sv.Admit("other", "different", now))
	require.NotNil(t, sv.TalismanSealView(7, now))
	sv.TalismanSeal.Solves = 15
	assert.Nil(t, sv.TalismanSealView(7, now))
}

func TestTalismanSealFutureArchiveCannotReopen(t *testing.T) {
	sv := talismanFixture(t)
	now := sealStart + 86400
	a := TalismanSealAction{"2024-01-02", []int{0}, "future"}
	_, _, err := submitSeals(sv, a, now)
	require.NoError(t, err)
	for i := range ReceiptKeep {
		require.NoError(t, sv.Admit(strconv.Itoa(i), "other", now))
	}
	earlier := talismanFixture(t)
	earlier.TalismanSealArchive = sv.TalismanSealArchive
	require.Len(t, earlier.TalismanSealArchive, 1)
	assert.Nil(t, earlier.TalismanSealView(7, sealStart))
	_, _, err = submitSeals(earlier, TalismanSealAction{"2024-01-01", []int{1}, "today"}, sealStart)
	require.ErrorIs(t, err, ErrStaleState)
	assert.Nil(t, earlier.Receipt("today"))
}
