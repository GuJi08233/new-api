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

// 独立于出题器：按行枚举每格朝向，利用已经固定的上、左邻剪枝。
// 终盘用并查集验证 8 条边无环。9 个顶点必然全部连通。
func graftDistance(b [9]int, cell int) int {
	if cell == len(b) {
		components := [9]int{0, 1, 2, 3, 4, 5, 6, 7, 8}
		edges := 0
		for i, mask := range b {
			for bit, delta := range map[int]int{2: 1, 4: 3} {
				if mask&bit == 0 || i+delta >= 9 {
					continue
				}
				left, right := components[i], components[i+delta]
				if left == right {
					return 99
				}
				edges++
				for j, c := range components {
					if c == right {
						components[j] = left
					}
				}
			}
		}
		if edges == 8 {
			return 0
		}
		return 99
	}
	top := cell < 3 || b[cell-3]&4 != 0
	left := cell%3 != 0 && b[cell-1]&2 != 0
	best := 99
	for turns := range 4 {
		m := b[cell]
		if (m&1 != 0) == top && (m&8 != 0) == left && (cell%3 < 2 || m&2 == 0) &&
			(cell < 6 || (m&4 != 0) == (cell == 7)) {
			best = min(best, turns+graftDistance(b, cell+1))
		}
		b[cell] = m * 2 % 15
	}
	return best
}

func TestSpiritGraftThousandDays(t *testing.T) {
	old := common.CryptoSecret
	t.Cleanup(func() { common.CryptoSecret = old })
	common.CryptoSecret = "graft-thousand-days"
	s := relicFixture(t)
	legacy, err := s.Encode()
	require.NoError(t, err)
	require.Contains(t, legacy, `"schema":23`)
	require.NotContains(t, legacy, "spirit_graft")
	s, err = ParseSave(legacy)
	require.NoError(t, err)
	pars := map[int]bool{}
	for offset := range 1000 {
		now := relicNow + int64(offset)*86400
		day := time.Unix(now, 0).UTC().Format(time.DateOnly)
		v := s.SpiritGraftView(42, now)
		require.NotNil(t, v)
		require.Equal(t, day, v.Day)
		require.Equal(t, v, s.SpiritGraftView(42, now+86399))
		require.False(t, v.Done)
		raw, err := common.Marshal(v)
		require.NoError(t, err)
		require.NotContains(t, string(raw), "moves")
		require.NotContains(t, string(raw), "reward")
		straight := -1
		for i, mask := range v.Initial {
			require.True(t, mask > 0 && mask < 15)
			if mask == 5 || mask == 10 {
				straight = i
			}
		}
		require.NotEqual(t, -1, straight)
		require.Equal(t, graftDistance(v.Initial, 0), v.Par)
		require.True(t, v.Par >= 4 && v.Par <= 12)
		pars[v.Par] = true
		optimal := v.Initial.shortest()
		require.Len(t, optimal, v.Par)
		alternate := slices.Clone(optimal)
		slices.Reverse(alternate)
		for _, tc := range []struct {
			moves  []int
			tier   string
			reward SpiritGraftReward
		}{
			{alternate, "supreme", SpiritGraftReward{36, 18, 1}},
			{append([]int{straight, straight}, alternate...), "fine", SpiritGraftReward{24, 12, 1}},
			{append([]int{0, 0, 0, 0}, alternate...), "plain", SpiritGraftReward{12, 6, 1}},
		} {
			save := relicFixture(t)
			save.Hero.Last = now
			a := SpiritGraftAction{"solve", day, tc.moves}
			result, events, err := save.ApplySpiritGraft(a, 42, now, day)
			require.NoError(t, err, day)
			require.True(t, result.Done)
			require.Equal(t, tc.tier, result.Tier)
			require.Equal(t, tc.reward, *result.Reward)
			require.Equal(t, tc.moves, result.Moves)
			require.Equal(t, optimal, result.ReferenceMoves)
			require.Len(t, result.ReferenceMoves, result.Par)
			end := v.Initial
			for _, i := range result.ReferenceMoves {
				end[i] = end[i] * 2 % 15
			}
			require.Zero(t, graftDistance(end, 0))
			require.Equal(t, Cost{Stone: tc.reward.Stone, Herb: tc.reward.Herb}, save.Sect.Res)
			require.Equal(t, 1, save.Sect.Pills[PillQi])
			require.Equal(t, []Ev{
				{K: "res", S: "stone", N: tc.reward.Stone},
				{K: "res", S: "herb", N: tc.reward.Herb},
				{K: "pill", S: PillQi, N: 1},
			}, events)
		}
	}
	assert.Len(t, pars, 9)
	assert.Nil(t, s.SpiritGraft)
	assert.NotEqual(t, s.SpiritGraftView(1, relicNow).Initial, s.SpiritGraftView(2, relicNow).Initial)
	first := s.SpiritGraftView(1, relicNow).Initial
	common.CryptoSecret = "different-graft-key"
	assert.NotEqual(t, first, s.SpiritGraftView(1, relicNow).Initial)
}

func TestSpiritGraftLegacyReplay(t *testing.T) {
	legacy, err := ParseSave(`{"schema":23,"receipts":null,"duels":{"active":{"token":"spirit_graft"}}}`)
	require.NoError(t, err)
	require.NotNil(t, legacy.Duels.Active)
	assert.Equal(t, "spirit_graft", legacy.Duels.Active.Token)
	assert.Nil(t, legacy.SpiritGraft)

	// 旧版真实序列化格式，固定签名以验证兼容读取，不用当前实现重签。
	old := common.CryptoSecret
	t.Cleanup(func() { common.CryptoSecret = old })
	common.CryptoSecret = "legacy-graft-test"
	raw, err := relicFixture(t).Encode()
	require.NoError(t, err)
	save, err := ParseSave(strings.TrimSuffix(raw, "}") + `,
		"spirit_graft":{"day":"2024-01-01","solves":1,
			"head":"12988a64264c0505e4ecc8ce85b1e84fb9c08fa541def20d48d6e9d343df3e8c",
			"mac":"805d1ea063bd5f02e9e3a8d0256c85d2cf8824f60bda542becb5b48b26281f18"},
		"receipts":[{"id":"legacy","sum":"68ee155c9d686031ae62c189cebf72c3","at":1704067200,
			"spirit_graft":{"action":{"request_id":"legacy","expected_day":"2024-01-01","moves":[0,1,2,2,3,3,4,4,6,7,8,8]},
				"solves":1,"reward":{"stone":36,"herb":18,"qi":1}},
			"spirit_graft_events":[{"k":"res","s":"stone","n":36},{"k":"res","s":"herb","n":18},{"k":"pill","s":"qi","n":1}],
			"spirit_graft_mac":"12988a64264c0505e4ecc8ce85b1e84fb9c08fa541def20d48d6e9d343df3e8c"}]}`)
	require.NoError(t, err)
	v := save.SpiritGraftView(1, relicNow)
	require.NotNil(t, v)
	assert.Equal(t, graftBoard{10, 11, 7, 13, 7, 5, 8, 10, 4}, v.Initial)
	assert.Equal(t, "supreme", v.Tier)
	replay, _, err := save.ApplySpiritGraft(save.Receipts[0].SpiritGraft.Action, 1, relicNow, relicDay)
	require.ErrorIs(t, err, ErrReplayed)
	assert.Equal(t, v, replay)
	assert.Empty(t, save.Sect.Res)
}

func TestSpiritGraftClosedTree(t *testing.T) {
	b := graftBoard{7, 11, 13, 7, 12, 5, 1, 5, 1}
	require.True(t, b.solved(nil))
	for i := range b {
		assert.False(t, b.solved([]int{i}))
	}
	// 保持总口数不变，分别断开主根、外果、内缝或向外漏水。
	for _, broken := range []graftBoard{
		{7, 11, 13, 7, 12, 5, 1, 3, 1},
		{14, 11, 13, 7, 12, 5, 1, 5, 1},
		{7, 14, 13, 7, 12, 5, 1, 5, 1},
		{7, 11, 14, 7, 12, 5, 1, 5, 1},
		{7, 11, 13, 7, 6, 5, 1, 5, 1},
		{7, 11, 13, 7, 12, 5, 8, 5, 1},
	} {
		assert.False(t, broken.solved(nil), "%v", broken)
	}
	// 所有接缝和四个外口吻合，主根却是孤岛，其他八格自成环路。
	assert.False(t, (graftBoard{7, 11, 13, 7, 10, 13, 1, 4, 1}).solved(nil))
}

func TestSpiritGraftMoveLimit(t *testing.T) {
	old := common.CryptoSecret
	t.Cleanup(func() { common.CryptoSecret = old })
	common.CryptoSecret = "graft-boundary-test"
	for _, limit := range []int{24, 25} {
		s := relicFixture(t)
		now := relicNow + int64(limit-24)*86400
		v := s.SpiritGraftView(1, now)
		require.NotNil(t, v)
		moves := v.Initial.shortest()
		straight := slices.IndexFunc(v.Initial[:], straightBranch)
		require.GreaterOrEqual(t, straight, 0)
		for len(moves) < limit {
			moves = append(moves, straight, straight)
		}
		// 两份手顺都真实接通，唯一区别是能否在 24 步内提交。
		require.Len(t, moves, limit)
		require.True(t, v.Initial.solved(moves))
		result, _, err := s.ApplySpiritGraft(SpiritGraftAction{"limit", v.Day, moves}, 1, now, v.Day)
		if limit == 24 {
			require.NoError(t, err)
			assert.Equal(t, "plain", result.Tier)
			assert.Equal(t, SpiritGraftReward{12, 6, 1}, *result.Reward)
		} else {
			require.ErrorIs(t, err, ErrAction)
			assert.Nil(t, result)
			assert.Empty(t, s.Receipts)
			assert.Empty(t, s.Sect.Res)
		}
	}
}

func TestSpiritGraftCapacityAndRetry(t *testing.T) {
	s := relicFixture(t)
	b := dailyGraftBoard(1, relicDay)
	a := SpiritGraftAction{"same-id", relicDay, b.shortest()}
	for _, moves := range [][]int{nil, {}, {0}, {-1}, {9}, make([]int, 25)} {
		_, _, err := s.ApplySpiritGraft(SpiritGraftAction{a.RequestID, relicDay, moves}, 1, relicNow, relicDay)
		require.ErrorIs(t, err, ErrAction)
		assert.Nil(t, s.Receipt(a.RequestID))
	}
	require.NoError(t, s.Admit("old", "other", relicNow-2*86400))
	for _, stock := range []struct{ stone, herb, qi int }{{0, 0, MaxItemStack}, {math.MaxInt - 35, 0, 0}, {0, math.MaxInt - 17, 0}} {
		s.Sect.Res.Stone, s.Sect.Res.Herb, s.Sect.Pills[PillQi] = stock.stone, stock.herb, stock.qi
		before, err := s.Encode()
		require.NoError(t, err)
		require.True(t, s.SpiritGraftView(1, relicNow).Full)
		straight := slices.IndexFunc(b[:], func(m int) bool { return m == 5 || m == 10 })
		for _, moves := range [][]int{{0}, a.Moves, append([]int{straight, straight}, a.Moves...), append([]int{0, 0, 0, 0}, a.Moves...)} {
			v, events, err := s.ApplySpiritGraft(SpiritGraftAction{a.RequestID, relicDay, moves}, 1, relicNow, relicDay)
			require.ErrorIs(t, err, ErrItemLimit)
			assert.Nil(t, v)
			assert.Nil(t, events)
			assert.Nil(t, s.Receipt(a.RequestID))
			assert.Nil(t, s.archivedReceipt(a.RequestID))
		}
		after, err := s.Encode()
		require.NoError(t, err)
		assert.Equal(t, before, after)
	}
	s.Sect.Res.Stone, s.Sect.Res.Herb, s.Sect.Pills[PillQi] = math.MaxInt-36, math.MaxInt-18, MaxItemStack-1
	v, events, err := s.ApplySpiritGraft(a, 1, relicNow, relicDay)
	require.NoError(t, err)
	assert.Equal(t, math.MaxInt, s.Sect.Res.Stone)
	assert.Equal(t, math.MaxInt, s.Sect.Res.Herb)
	assert.Equal(t, MaxItemStack, s.Sect.Pills[PillQi])
	replay, ev, err := s.ApplySpiritGraft(a, 1, relicNow, relicDay)
	require.ErrorIs(t, err, ErrReplayed)
	assert.Equal(t, v, replay)
	assert.Equal(t, events, ev)
	a.Moves[0], v.Moves[0], v.ReferenceMoves[0], v.Reward.Herb, events[0].N, ev[1].N = 9, 9, 9, 0, 0, 0
	assert.Equal(t, replay, s.SpiritGraftView(1, relicNow))
}

func TestSpiritGraftHMACAndStrictEvidence(t *testing.T) {
	oldCrypto, oldSession := common.CryptoSecret, common.SessionSecret
	t.Cleanup(func() { common.CryptoSecret, common.SessionSecret = oldCrypto, oldSession })
	common.CryptoSecret, common.SessionSecret = "", "fallback"
	s := relicFixture(t)
	a := SpiritGraftAction{"signed", relicDay, dailyGraftBoard(1, relicDay).shortest()}
	v, _, err := s.ApplySpiritGraft(a, 1, relicNow, relicDay)
	require.NoError(t, err)
	require.Nil(t, s.SpiritGraftView(2, relicNow))
	raw, err := s.Encode()
	require.NoError(t, err)
	require.NotContains(t, raw, "reference_moves")
	for _, change := range [][2]string{
		{`"spirit_graft":{"day"`, `"spirit_graft":null,"spirit_graft":{"day"`},
		{`"receipts":[`, `"receipts":[],"receipts":[`},
		{`"spirit_graft_events":[`, `"spirit_graft_events":[],"spirit_graft_events":[`},
		{`"spirit_graft_mac":`, `"SPIRIT_GRAFT_MAC":null,"spirit_graft_mac":`},
		{`"k":"res"`, `"k":"res","reference_moves":[]`},
		{`"k":"res"`, `"k":"hero_exp","\u006b":"res"`},
		{`"k":"res"`, `"k":"res","exp":0`},
		{`"stone":36,"herb":18`, `"stone":36,"herb":null,"herb":18`},
		{`"solves":1`, `"solves":1,"solves":1`},
		{`"moves":[`, `"moves":[],"moves":[`},
		{`"receipts":[`, `"receipts":[{"id":"other","sum":"x","at":1,"SPIRIT_GRAFT_EVENTS":null},`},
	} {
		corrupt := strings.ReplaceAll(raw, change[0], change[1])
		require.NotEqual(t, raw, corrupt)
		_, err := ParseSave(corrupt)
		assert.ErrorIs(t, err, ErrStaleState, change[1])
	}
	for name, mutate := range map[string]func(*Save){
		"missing state":   func(s *Save) { s.SpiritGraft = nil },
		"missing receipt": func(s *Save) { s.Receipts = nil },
		"duplicate":       func(s *Save) { s.SpiritGraftArchive = s.Receipts },
		"progress":        func(s *Save) { s.SpiritGraft.Solves++ },
		"date":            func(s *Save) { s.SpiritGraft.Day = "2023-12-31" },
		"head":            func(s *Save) { s.SpiritGraft.Head = "forged" },
		"mac":             func(s *Save) { s.Receipts[0].SpiritGraftMAC = "forged" },
		"report":          func(s *Save) { s.Receipts[0].SpiritGraft.Solves++ },
		"board version":   func(s *Save) { s.Receipts[0].SpiritGraft.BoardVersion = 0 },
		"move and digest": func(s *Save) {
			r := &s.Receipts[0]
			r.SpiritGraft.Action.Moves = append(r.SpiritGraft.Action.Moves, 1, 1, 1, 1)
			r.Sum, _ = r.SpiritGraft.Action.sum()
		},
		"timestamp": func(s *Save) { s.Receipts[0].At++ },
		"settlement": func(s *Save) {
			r := &s.Receipts[0]
			r.SpiritGraftEvents = append([]Ev{{K: "hero_layer", N: 1}}, r.SpiritGraftEvents...)
		},
		"reward and events": func(s *Save) {
			r := &s.Receipts[0]
			r.SpiritGraft.Reward.Herb++
			r.SpiritGraftEvents[1].N++
		},
		"request": func(s *Save) { s.Receipts[0].Id = "other"; s.Receipts[0].SpiritGraft.Action.RequestID = "other" },
	} {
		t.Run(name, func(t *testing.T) {
			save, err := ParseSave(raw)
			require.NoError(t, err)
			require.Equal(t, v, save.SpiritGraftView(1, relicNow))
			mutate(save)
			assert.Nil(t, save.SpiritGraftView(1, relicNow+1))
			_, _, err = save.ApplySpiritGraft(a, 1, relicNow+1, relicDay)
			assert.ErrorIs(t, err, ErrStaleState)
		})
	}
	common.CryptoSecret = "primary"
	assert.Nil(t, s.SpiritGraftView(1, relicNow))
	common.CryptoSecret, common.SessionSecret = "", ""
	assert.Nil(t, relicFixture(t).SpiritGraftView(1, relicNow))
}

func TestSpiritGraftArchiveAndPermanentSeals(t *testing.T) {
	s := relicFixture(t)
	for i := range 25 {
		now := relicNow + int64(i)*86400
		day := time.Unix(now, 0).UTC().Format(time.DateOnly)
		a := SpiritGraftAction{strconv.Itoa(i), day, dailyGraftBoard(1, day).shortest()}
		view, _, err := s.ApplySpiritGraft(a, 1, now, day)
		require.NoError(t, err)
		require.Equal(t, i+1, view.Solves)
		assert.Equal(t, [3]ArrayMilestone{{3, i >= 2}, {10, i >= 9}, {25, i >= 24}}, view.Milestones)
	}
	now := relicNow + 24*86400
	require.NoError(t, s.Admit("evict", "x", now+86401))
	require.Len(t, s.SpiritGraftArchive, 1)
	r := s.SpiritGraftArchive[0]
	a := r.SpiritGraft.Action
	s.Sect.Pills[PillQi] = MaxItemStack
	v, events, err := s.ApplySpiritGraft(a, 1, now+86401, "2024-01-26")
	require.ErrorIs(t, err, ErrReplayed)
	assert.Equal(t, 25, v.Solves)
	require.Equal(t, r.SpiritGraftEvents, events)
	events[0].K = "mutated"
	assert.NotEqual(t, events, s.SpiritGraftArchive[0].SpiritGraftEvents)
	for _, at := range []int64{now + 2*86400, now - 86400*3} {
		tampered := *r.SpiritGraft
		tampered.Action.ExpectedDay = "2024-01-27"
		s.SpiritGraftArchive[0].At = at
		s.SpiritGraftArchive[0].SpiritGraft = &tampered
		require.Nil(t, s.SpiritGraftView(1, now+86401))
		_, _, err = s.ApplySpiritGraft(a, 1, now+86401, "2024-01-26")
		require.ErrorIs(t, err, ErrStaleState)
		require.Len(t, s.SpiritGraftArchive, 1)
	}
	s.SpiritGraftArchive[0] = r
	require.NoError(t, s.Admit("expired", "x", now+2*86400))
	require.Empty(t, s.SpiritGraftArchive)
	today := s.SpiritGraftView(1, now+2*86400)
	require.NotNil(t, today)
	assert.False(t, today.Done)
	assert.Equal(t, 25, today.Solves)
	assert.True(t, today.Milestones[2].Lit)
	s.SpiritGraft.Solves = 100
	assert.Nil(t, s.SpiritGraftView(1, now+2*86400))
}

func TestSpiritGraftClockAndDuel(t *testing.T) {
	s := relicFixture(t)
	a := SpiritGraftAction{"blocked", relicDay, dailyGraftBoard(1, relicDay).shortest()}
	s.Duels.Active = &Duel{Token: "in-progress"}
	_, _, err := s.ApplySpiritGraft(a, 1, relicNow, relicDay)
	require.ErrorIs(t, err, ErrUnavailable)
	assert.Nil(t, s.Receipt(a.RequestID))
	assert.Equal(t, "in-progress", s.Duels.Active.Token)
	s.Duels.Active = nil
	s.Hero.Day = "2024-01-02"
	assert.Nil(t, s.SpiritGraftViewForDay(1, relicNow, relicDay))
	_, _, err = s.ApplySpiritGraft(a, 1, relicNow, relicDay)
	require.ErrorIs(t, err, ErrStaleState)
	assert.Nil(t, s.Receipt(a.RequestID))
	// 同一时刻本地记账日可以领先 UTC 一天。
	v, _, err := s.ApplySpiritGraft(a, 1, relicNow, s.Hero.Day)
	require.NoError(t, err)
	assert.Equal(t, relicDay, v.Day)
}

// 即使未来战报来自真实签名的同一玩家，今天也不能接受或清掉它。
func TestSpiritGraftFutureArchive(t *testing.T) {
	const next = "2024-01-02"
	future := relicFixture(t)
	a := SpiritGraftAction{"tomorrow", next, dailyGraftBoard(1, next).shortest()}
	_, _, err := future.ApplySpiritGraft(a, 1, relicNow+86400, next)
	require.NoError(t, err)
	s := relicFixture(t)
	today := SpiritGraftAction{"today", relicDay, dailyGraftBoard(1, relicDay).shortest()}
	_, _, err = s.ApplySpiritGraft(today, 1, relicNow, relicDay)
	require.NoError(t, err)
	s.SpiritGraftArchive = slices.Clone(future.Receipts)
	before, err := s.Encode()
	require.NoError(t, err)
	assert.Nil(t, s.SpiritGraftView(1, relicNow))
	_, _, err = s.ApplySpiritGraft(today, 1, relicNow, relicDay)
	require.ErrorIs(t, err, ErrStaleState)
	after, err := s.Encode()
	require.NoError(t, err)
	assert.Equal(t, before, after)
}

func TestSpiritGraftSharedReceiptWindow(t *testing.T) {
	s := relicFixture(t)
	breath := VeinBreathAction{"breath", relicDay, dailyVeinPuzzle(1, relicDay).solution}
	breathView, _, err := s.ApplyVeinBreath(breath, 1, relicNow, relicDay)
	require.NoError(t, err)
	a := SpiritGraftAction{breath.RequestID, relicDay, dailyGraftBoard(1, relicDay).shortest()}
	_, _, err = s.ApplySpiritGraft(a, 1, relicNow, relicDay)
	require.ErrorIs(t, err, ErrRequestReused)
	a.RequestID = "graft"
	graft, events, err := s.ApplySpiritGraft(a, 1, relicNow, relicDay)
	require.NoError(t, err)
	for i := range ReceiptKeep {
		require.NoError(t, s.Admit("other-"+strconv.Itoa(i), "other", relicNow))
	}
	raw, err := s.Encode()
	require.NoError(t, err)
	restored, err := ParseSave(raw)
	require.NoError(t, err)
	require.Nil(t, restored.Receipt(a.RequestID))
	assert.Equal(t, breathView, restored.VeinBreathView(1, relicNow))
	assert.Equal(t, graft, restored.SpiritGraftView(1, relicNow))
	require.ErrorIs(t, restored.Admit(a.RequestID, "another-game", relicNow), ErrRequestReused)
	replay, ev, err := restored.ApplySpiritGraft(a, 1, relicNow, relicDay)
	require.ErrorIs(t, err, ErrReplayed)
	assert.Equal(t, graft, replay)
	assert.Equal(t, events, ev)
}
