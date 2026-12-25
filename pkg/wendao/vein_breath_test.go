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

// 枚举 GF(3)^5 的全部次数向量。243 个不同的像等价于变换满秩；每式三次
// 回原点，所以每个向量的数字和正是最短长度，独立于出题器的反向 BFS。
func TestVeinBreathRankAndThousandDays(t *testing.T) {
	distance := make(map[veinBoard]int)
	for code := range 243 {
		n, steps, b := code, 0, veinGoal
		for i := range b {
			for range n % 3 {
				b[i] = (b[i] + 2) % 3
				b[(i+1)%5] = (b[(i+1)%5] + 2) % 3
				b[(i+2)%5] = (b[(i+2)%5] + 1) % 3
				steps++
			}
			n /= 3
		}
		distance[b] = steps
	}
	require.Len(t, distance, 243)
	for b, d := range distance {
		for i := range b {
			next := b.move(i, 1)
			assert.Equal(t, b, next.move(i, -1))
			assert.GreaterOrEqual(t, distance[next], d-1)
		}
	}
	s := relicFixture(t)
	pars := map[int]bool{}
	for n := range 1000 {
		now := relicNow + int64(n)*86400
		day := time.Unix(now, 0).UTC().Format(time.DateOnly)
		p := dailyVeinPuzzle(42, day)
		v := s.VeinBreathView(42, now)
		require.NotNil(t, v)
		require.Equal(t, v, s.VeinBreathView(42, now+86399))
		require.Equal(t, day, v.Day)
		require.Equal(t, distance[v.Initial], v.Par)
		require.Len(t, p.solution, v.Par)
		require.True(t, veinBoard(v.Initial).solved(p.solution))
		pars[v.Par] = true
		raw, err := common.Marshal(v)
		require.NoError(t, err)
		require.NotContains(t, string(raw), "moves")
		require.NotContains(t, string(raw), "reward")
	}
	assert.Equal(t, map[int]bool{2: true, 3: true, 4: true}, pars)
	assert.Nil(t, s.VeinBreath)
}

func TestVeinBreathGradeAndSchema23(t *testing.T) {
	old := common.CryptoSecret
	common.CryptoSecret = "vein-breath-grades"
	t.Cleanup(func() { common.CryptoSecret = old })
	legacy, err := relicFixture(t).Encode()
	require.NoError(t, err)
	require.Contains(t, legacy, `"schema":23`)
	require.NotContains(t, legacy, "vein_breath")

	// (1+x+x²)^5 中 x²、x³、x⁴ 的系数分别为 15、30、45。固定密钥遍历玩家，
	// 对每个不同的真实题面，从同一份旧档分别结算逆序最短解及带一、两轮冗余的解。
	seen := make(map[veinBoard]bool)
	counts := make(map[int]int)
	for uid := 1; uid <= 2000 && len(seen) < 90; uid++ {
		p := dailyVeinPuzzle(uid, relicDay)
		if seen[p.initial] {
			continue
		}
		seen[p.initial] = true
		counts[len(p.solution)]++
		alternate := slices.Clone(p.solution)
		slices.Reverse(alternate)
		for _, test := range []struct {
			moves  []int
			tier   string
			reward VeinBreathReward
		}{
			{alternate, "supreme", VeinBreathReward{Stone: 48, Exp: 36, Qi: 1}},
			{append([]int{4, 4, 4}, alternate...), "fine", VeinBreathReward{Stone: 32, Exp: 24, Qi: 1}},
			{append([]int{0, 0, 0, 4, 4, 4}, alternate...), "plain", VeinBreathReward{Stone: 16, Exp: 12, Qi: 1}},
		} {
			save, err := ParseSave(legacy)
			require.NoError(t, err)
			a := VeinBreathAction{"solve", relicDay, slices.Clone(test.moves)}
			v, ev, err := save.ApplyVeinBreath(a, uid, relicNow, relicDay)
			require.NoError(t, err)
			require.True(t, v.Done)
			assert.Equal(t, test.tier, v.Tier)
			assert.Equal(t, test.reward, *v.Reward)
			assert.Equal(t, p.solution, v.ReferenceMoves)
			assert.Equal(t, test.moves, v.Moves)
			assert.Equal(t, test.reward.Stone, save.Sect.Res.Stone)
			assert.Equal(t, test.reward.Exp, save.Hero.Exp)
			assert.Equal(t, 1, save.Sect.Pills[PillQi])
			assert.Equal(t, []Ev{{K: "res", S: "stone", N: test.reward.Stone}, {K: "pill", S: PillQi, N: 1}, {K: "hero_exp", N: int(test.reward.Exp), Exp: test.reward.Exp}}, ev)
			raw, err := save.Encode()
			require.NoError(t, err)
			assert.NotContains(t, raw, "reference_moves")
			roundTrip, err := ParseSave(raw)
			require.NoError(t, err)
			assert.Equal(t, v, roundTrip.VeinBreathView(uid, relicNow))
			a.Moves[0], v.Moves[0], v.ReferenceMoves[0], v.Reward.Exp, ev[0].N = 9, 9, 9, 0, 0
			assert.Equal(t, roundTrip.VeinBreathView(uid, relicNow), save.VeinBreathView(uid, relicNow))
		}
	}
	require.Equal(t, map[int]int{2: 15, 3: 30, 4: 45}, counts)
}

func TestVeinBreathFailuresAndCapacity(t *testing.T) {
	s := relicFixture(t)
	a := VeinBreathAction{"same-id", relicDay, dailyVeinPuzzle(1, relicDay).solution}
	for _, bad := range [][]int{nil, {}, {0}, {-1}, {5}, make([]int, 11)} {
		req := a
		req.Moves = bad
		_, _, err := s.ApplyVeinBreath(req, 1, relicNow, relicDay)
		assert.ErrorIs(t, err, ErrAction)
	}
	// 故意留一张过期收据，确认拒绝时不改动内存里的收据窗口。
	require.NoError(t, s.Admit("old", "other", relicNow-2*86400))
	for _, stock := range []struct{ stone, qi int }{{0, MaxItemStack}, {math.MaxInt - 47, 0}} {
		s.Sect.Pills[PillQi], s.Sect.Res.Stone = stock.qi, stock.stone
		before, err := s.Encode()
		require.NoError(t, err)
		require.True(t, s.VeinBreathView(1, relicNow).Full)
		for _, moves := range [][]int{{0}, a.Moves, append([]int{2, 2, 2}, a.Moves...), append([]int{2, 2, 2, 2, 2, 2}, a.Moves...)} {
			v, ev, err := s.ApplyVeinBreath(VeinBreathAction{a.RequestID, relicDay, moves}, 1, relicNow, relicDay)
			require.ErrorIs(t, err, ErrItemLimit)
			assert.Nil(t, v)
			assert.Nil(t, ev)
			assert.Nil(t, s.Receipt(a.RequestID))
			assert.Nil(t, s.archivedReceipt(a.RequestID))
		}
		assert.Nil(t, s.VeinBreath)
		after, err := s.Encode()
		require.NoError(t, err)
		assert.Equal(t, before, after)
	}
	s.Sect.Res.Stone, s.Sect.Pills[PillQi] = math.MaxInt-48, MaxItemStack-1
	s.Hero.Layer = MaxLayer
	s.Hero.Exp = ExpNeed(s.Hero.Realm, MaxLayer) - 0.25
	v, events, err := s.ApplyVeinBreath(a, 1, relicNow, relicDay)
	require.NoError(t, err)
	assert.Equal(t, 0.25, v.Reward.Exp)
	assert.True(t, s.Hero.Bottleneck())
	assert.Equal(t, math.MaxInt, s.Sect.Res.Stone)
	assert.Equal(t, MaxItemStack, s.Sect.Pills[PillQi])
	replay, ev, err := s.ApplyVeinBreath(a, 1, relicNow, relicDay)
	require.ErrorIs(t, err, ErrReplayed)
	assert.Equal(t, v, replay)
	assert.Equal(t, events, ev)
}

func TestVeinBreathHMACAndMissingEvidence(t *testing.T) {
	oldCrypto, oldSession := common.CryptoSecret, common.SessionSecret
	t.Cleanup(func() { common.CryptoSecret, common.SessionSecret = oldCrypto, oldSession })
	common.CryptoSecret, common.SessionSecret = "", "fallback"
	s := relicFixture(t)
	s.Hero.Layer = MaxLayer
	s.Hero.Exp = ExpNeed(s.Hero.Realm, MaxLayer)
	a := VeinBreathAction{"test", relicDay, dailyVeinPuzzle(1, relicDay).solution}
	result, _, err := s.ApplyVeinBreath(a, 1, relicNow, relicDay)
	require.NoError(t, err)
	require.Zero(t, result.Reward.Exp)
	require.Nil(t, s.VeinBreathView(2, relicNow))
	raw, err := s.Encode()
	require.NoError(t, err)
	_, err = ParseSave(strings.Replace(raw, `"stone":48,"exp":0,"qi":1`, `"stone":48,"qi":1`, 1))
	assert.ErrorIs(t, err, ErrStaleState)
	for _, change := range [][2]string{
		{`"vein_breath":{"day"`, `"vein_breath":null,"vein_breath":{"day"`},
		{`"receipts":[`, `"receipts":[],"receipts":[`},
		{`"vein_breath_events":[`, `"vein_breath_events":[],"vein_breath_events":[`},
		{`"vein_breath_mac":`, `"VEIN_BREATH_MAC":null,"vein_breath_mac":`},
		{`"k":"res"`, `"k":"res","reference_moves":[]`},
		{`"k":"res"`, `"k":"hero_exp","\u006b":"res"`},
		{`"k":"res"`, `"k":"res","exp":null`},
		{`"k":"res"`, `"k":"res","exp":0`},
		{`"exp":0,"qi":1`, `"exp":null,"qi":1`},
	} {
		corrupt := strings.Replace(raw, change[0], change[1], 1)
		require.NotEqual(t, raw, corrupt)
		_, err := ParseSave(corrupt)
		assert.ErrorIs(t, err, ErrStaleState, change[1])
	}
	for _, extra := range []string{`"done":false,`, `"solves":99,`, `"SOLVES":null,`} {
		bad, err := ParseSave(strings.Replace(raw, `"vein_breath":{"day":`, `"vein_breath":{`+extra+`"day":`, 1))
		require.NoError(t, err)
		assert.Nil(t, bad.VeinBreathView(1, relicNow))
	}
	for name, mutate := range map[string]func(*Save){
		"delete state":      func(s *Save) { s.VeinBreath = nil },
		"delete receipt":    func(s *Save) { s.Receipts = nil },
		"duplicate archive": func(s *Save) { s.VeinBreathArchive = s.Receipts },
		"progress":          func(s *Save) { s.VeinBreath.Solves++ },
		"date":              func(s *Save) { s.VeinBreath.Day = "2023-12-31" },
		"head":              func(s *Save) { s.VeinBreath.Head = "forged" },
		"mac":               func(s *Save) { s.Receipts[0].VeinBreathMAC = "forged" },
		"receipt count":     func(s *Save) { s.Receipts[0].VeinBreath.Solves++ },
		"move and digest": func(s *Save) {
			r := &s.Receipts[0]
			r.VeinBreath.Action.Moves = append(r.VeinBreath.Action.Moves, 1, 1, 1)
			r.Sum, _ = r.VeinBreath.Action.sum()
		},
		"timestamp": func(s *Save) { s.Receipts[0].At++ },
		"events": func(s *Save) {
			s.Receipts[0].VeinBreathEvents = append([]Ev{{K: "hero_layer", N: 1}}, s.Receipts[0].VeinBreathEvents...)
		},
		"matching reward and events": func(s *Save) {
			r := &s.Receipts[0]
			r.VeinBreath.Reward.Exp = 1
			r.VeinBreathEvents = append(r.VeinBreathEvents, Ev{K: "hero_exp", N: 1, Exp: 1})
		},
		"request": func(s *Save) { s.Receipts[0].Id = "other"; s.Receipts[0].VeinBreath.Action.RequestID = "other" },
	} {
		t.Run(name, func(t *testing.T) {
			save, err := ParseSave(raw)
			require.NoError(t, err)
			require.Equal(t, result, save.VeinBreathView(1, relicNow))
			mutate(save)
			assert.Nil(t, save.VeinBreathView(1, relicNow+1))
			_, _, err = save.ApplyVeinBreath(a, 1, relicNow+1, relicDay)
			assert.ErrorIs(t, err, ErrStaleState)
		})
	}
	common.SessionSecret = "other"
	assert.Nil(t, s.VeinBreathView(1, relicNow))
	common.SessionSecret = ""
	assert.Nil(t, relicFixture(t).VeinBreathView(1, relicNow))
}

func TestVeinBreathArchiveAndPermanentSeals(t *testing.T) {
	s := relicFixture(t)
	for i := range 25 {
		now := relicNow + int64(i)*86400
		day := time.Unix(now, 0).UTC().Format(time.DateOnly)
		a := VeinBreathAction{strconv.Itoa(i), day, dailyVeinPuzzle(1, day).solution}
		view, _, err := s.ApplyVeinBreath(a, 1, now, day)
		require.NoError(t, err)
		require.Equal(t, i+1, view.Solves)
		assert.Equal(t, [3]ArrayMilestone{{3, i >= 2}, {10, i >= 9}, {25, i >= 24}}, view.Milestones)
	}
	now := relicNow + 24*86400
	require.NoError(t, s.Admit("evict", "x", now+86401))
	require.Len(t, s.VeinBreathArchive, 1)
	r := s.VeinBreathArchive[0]
	a := r.VeinBreath.Action
	s.Sect.Pills[PillQi] = MaxItemStack
	v, events, err := s.ApplyVeinBreath(a, 1, now+86401, "2024-01-26")
	require.ErrorIs(t, err, ErrReplayed)
	assert.Equal(t, 25, v.Solves)
	require.Equal(t, r.VeinBreathEvents, events)
	events[0].K = "mutated"
	assert.NotEqual(t, events, s.VeinBreathArchive[0].VeinBreathEvents)
	for _, at := range []int64{now + 2*86400, now - 86400*3} {
		tampered := *r.VeinBreath
		tampered.Action.ExpectedDay = "2024-01-27"
		s.VeinBreathArchive[0].At = at
		s.VeinBreathArchive[0].VeinBreath = &tampered
		require.Nil(t, s.VeinBreathView(1, now+86401))
		_, _, err = s.ApplyVeinBreath(a, 1, now+86401, "2024-01-26")
		require.ErrorIs(t, err, ErrStaleState)
		require.Len(t, s.VeinBreathArchive, 1)
	}
	s.VeinBreathArchive[0] = r
	require.NoError(t, s.Admit("expired", "x", now+2*86400))
	require.Empty(t, s.VeinBreathArchive)
	today := s.VeinBreathView(1, now+2*86400)
	require.NotNil(t, today)
	assert.False(t, today.Done)
	assert.Equal(t, 25, today.Solves)
	assert.True(t, today.Milestones[2].Lit)
	s.VeinBreath.Solves = 100
	assert.Nil(t, s.VeinBreathView(1, now+2*86400))
}

func TestVeinBreathClockAndDuel(t *testing.T) {
	s := relicFixture(t)
	a := VeinBreathAction{"blocked", relicDay, dailyVeinPuzzle(1, relicDay).solution}
	s.Duels.Active = &Duel{Token: "in-progress"}
	_, _, err := s.ApplyVeinBreath(a, 1, relicNow, relicDay)
	require.ErrorIs(t, err, ErrUnavailable)
	assert.Nil(t, s.Receipt(a.RequestID))
	assert.Equal(t, "in-progress", s.Duels.Active.Token)
	s.Duels.Active = nil
	s.Hero.Day = "2024-01-02"
	assert.Nil(t, s.VeinBreathViewForDay(1, relicNow, relicDay))
	_, _, err = s.ApplyVeinBreath(a, 1, relicNow, relicDay)
	require.ErrorIs(t, err, ErrStaleState)
	assert.Nil(t, s.Receipt(a.RequestID))
	// 同一时刻本地记账日可以领先 UTC 一天。
	v, _, err := s.ApplyVeinBreath(a, 1, relicNow, s.Hero.Day)
	require.NoError(t, err)
	assert.Equal(t, relicDay, v.Day)
}
