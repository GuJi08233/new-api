package wendao

import (
	"fmt"
	"math"
	"slices"
	"strconv"
	"strings"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// 从一座洛书旋转、反射，逐格就位构造解，独立于服务端的目标表和环计数。
func towerSealSolution(board [9]int) [][2]int {
	goal := [9]int{8, 1, 6, 3, 5, 7, 4, 9, 2}
	var best [][2]int
	for symmetry := range 8 {
		current := board
		var moves [8][2]int
		n := 0
		for i, want := range goal {
			if current[i] == want {
				continue
			}
			j := slices.Index(current[:], want)
			moves[n] = [2]int{i, j}
			n++
			current[i], current[j] = current[j], current[i]
		}
		if symmetry == 0 || n < len(best) {
			best = append(best[:0], moves[:n]...)
		}
		for i, value := range goal {
			if symmetry == 3 {
				goal[i/3*3+2-i%3] = value
			} else {
				goal[i%3*3+2-i/3] = value
			}
		}
	}
	return best
}

func TestTowerSealAllPermutations(t *testing.T) {
	counts := map[int]int{}
	total, magic := 0, 0
	board := [9]int{1, 2, 3, 4, 5, 6, 7, 8, 9}
	var walk func(int)
	walk = func(i int) {
		if i < 9 {
			for j := i; j < 9; j++ {
				board[i], board[j] = board[j], board[i]
				walk(i + 1)
				board[i], board[j] = board[j], board[i]
			}
			return
		}
		total++
		missing := 0
		for _, sum := range []int{
			board[0] + board[1] + board[2], board[3] + board[4] + board[5], board[6] + board[7] + board[8],
			board[0] + board[3] + board[6], board[1] + board[4] + board[7], board[2] + board[5] + board[8],
			board[0] + board[4] + board[8], board[2] + board[4] + board[6],
		} {
			if sum != 15 {
				missing++
			}
		}
		best := towerSealSolution(board)
		d := len(best)
		if missing == 0 {
			magic++
			require.Equal(t, 5, board[4])
			require.Zero(t, d)
			require.Equal(t, "supreme", towerSealResult(board, 0, nil).Tier)
		}
		par, ok := towerSealInitial(board)
		eligible := d >= 3 && d <= 5 && missing >= 4
		if ok != eligible || (ok && par != d) {
			require.Equal(t, eligible, ok, "board %v", board)
			require.Equal(t, d, par, "board %v", board)
		}
		if !ok {
			if distance := towerSealPar(board); distance != d {
				require.Equal(t, d, distance, "board %v", board)
			}
			return
		}
		counts[par]++
		// 在最短解前插入一对或两对相消的交换，不依赖终盘的奇偶性。
		var path [16][2]int
		for extra, tier := range []string{"supreme", "refined", "steady"} {
			n := extra * 2
			for k := range n {
				path[k] = [2]int{8, 0}
			}
			copy(path[n:], best)
			got := towerSealResult(board, par, path[:n+par])
			if got.Tier != tier || got.Steps != n+par || got.Final[4] != 5 {
				require.Equal(t, tier, got.Tier, "board %v", board)
				require.Equal(t, n+par, got.Steps)
				require.Equal(t, 5, got.Final[4])
			}
		}
	}
	walk(0)
	assert.Equal(t, 362880, total)
	assert.Equal(t, 8, magic)
	assert.Equal(t, map[int]int{3: 31904, 4: 120728, 5: 169760}, counts)
}

func TestTowerSealAlternateGoalAndLimit(t *testing.T) {
	// 这个盘面到最近洛书只需三步，到另一座恰好四步。
	board := [9]int{1, 2, 3, 6, 5, 7, 4, 9, 8}
	par, ok := towerSealInitial(board)
	require.True(t, ok)
	require.Equal(t, 3, par)
	swaps := [][2]int{{0, 1}, {1, 5}, {2, 3}, {3, 7}}
	mid := towerSealResult(board, par, swaps)
	assert.Equal(t, "refined", mid.Tier)
	assert.Equal(t, [9]int{2, 7, 6, 9, 5, 1, 4, 3, 8}, mid.Final)
	swaps = append(swaps, slices.Repeat([][2]int{{0, 8}}, 12)...)
	last := towerSealResult(board, par, swaps)
	assert.Equal(t, mid.Final, last.Final)
	assert.Equal(t, "steady", last.Tier)
	assert.Equal(t, 16, last.Steps)
}

func TestTowerSealGradesAndMilestones(t *testing.T) {
	s := relicFixture(t)
	for i := range 15 {
		now := relicNow + int64(i)*86400
		day := fmt.Sprintf("2024-01-%02d", i+1)
		s.Hero.Last = now
		v := s.TowerSealViewForDay(42, now, day)
		require.NotNil(t, v)
		require.False(t, v.Done)
		require.Equal(t, v, s.TowerSealViewForDay(42, now+86399, day))
		best := towerSealSolution(v.Initial)
		require.Equal(t, len(best), v.Par)
		cases := []struct {
			swaps  [][2]int
			tier   string
			reward TowerSealReward
		}{
			{best, "supreme", TowerSealReward{36, 18, 30}},
			{append(slices.Clone(best), [2]int{1, 6}, [2]int{1, 6}), "refined", TowerSealReward{24, 12, 20}},
			{[][2]int{}, "steady", TowerSealReward{12, 6, 10}},
			{slices.Repeat([][2]int{{0, 8}}, 16), "steady", TowerSealReward{12, 6, 10}},
		}
		tc := cases[i%len(cases)]
		tc.reward.Exp = min(tc.reward.Exp, s.Hero.expCapacity())
		a := TowerSealAction{day, day, tc.swaps}
		before := s.Sect.Res
		result, events, err := s.ApplyTowerSeal(a, 42, now, day)
		require.NoError(t, err)
		assert.Equal(t, tc.reward, result.Reward)
		assert.Equal(t, tc.tier, result.Tier)
		assert.Equal(t, before.Stone+tc.reward.Stone, s.Sect.Res.Stone)
		assert.Equal(t, before.Ore+tc.reward.Ore, s.Sect.Res.Ore)
		assert.Contains(t, events, Ev{K: "res", S: "ore", N: tc.reward.Ore})
		assert.Equal(t, [3]ArrayMilestone{{1, true}, {5, i >= 4}, {15, i >= 14}}, result.Milestones)
		assert.Equal(t, i+1, result.Solves)
		raw, err := s.Encode()
		require.NoError(t, err)
		s, err = ParseSave(raw)
		require.NoError(t, err)
		assert.Equal(t, result, s.TowerSealViewForDay(42, now, day))
	}
}

func TestTowerSealKeyRotationAndArchive(t *testing.T) {
	old, session := common.CryptoSecret, common.SessionSecret
	t.Cleanup(func() { common.CryptoSecret, common.SessionSecret = old, session })
	common.CryptoSecret, common.SessionSecret = "", "tower-first"
	t.Setenv("WENDAO_TOWER_SEAL_PREVIOUS_KEYS", "")
	s := relicFixture(t)
	raw, err := s.Encode()
	require.NoError(t, err)
	require.Contains(t, raw, `"schema":23`)
	require.NotContains(t, raw, "tower_seal")
	s, err = ParseSave(raw)
	require.NoError(t, err)
	roundTrip, err := s.Encode()
	require.NoError(t, err)
	require.Equal(t, raw, roundTrip)
	a := TowerSealAction{"tower-old", relicDay, [][2]int{{8, 1}}}
	oldView, ev, err := s.ApplyTowerSeal(a, 42, relicNow, relicDay)
	require.NoError(t, err)
	for i := range ReceiptKeep {
		require.NoError(t, s.Admit(strconv.Itoa(i), "other", relicNow))
	}
	require.Len(t, s.TowerSealArchive, 1)
	common.CryptoSecret = "tower-second"
	for _, bad := range []string{"", `["wrong"]`, `["tower-first",17]`, `not-json`} {
		t.Setenv("WENDAO_TOWER_SEAL_PREVIOUS_KEYS", bad)
		assert.Nil(t, s.TowerSealViewForDay(42, relicNow, relicDay))
	}
	t.Setenv("WENDAO_TOWER_SEAL_PREVIOUS_KEYS", "other, tower-first")
	assert.Equal(t, oldView, s.TowerSealViewForDay(42, relicNow, relicDay))
	assert.Nil(t, s.TowerSealViewForDay(43, relicNow, relicDay))
	const day2 = "2024-01-02"
	now := relicNow + 86400 + 1
	require.ErrorIs(t, s.Admit(a.RequestID, "different", now), ErrRequestReused)
	start := s.TowerSealViewForDay(42, now, day2)
	require.NotNil(t, start)
	assert.Equal(t, oldView, start.History)
	b := TowerSealAction{"tower-new", day2, [][2]int{}}
	second, _, err := s.ApplyTowerSeal(b, 42, now, day2)
	require.NoError(t, err)
	replay, events, err := s.ApplyTowerSeal(a, 42, now, day2)
	require.ErrorIs(t, err, ErrReplayed)
	assert.Equal(t, oldView, replay)
	assert.Equal(t, ev, events)
	b.RequestID = a.RequestID
	_, _, err = s.ApplyTowerSeal(b, 42, now, day2)
	require.ErrorIs(t, err, ErrRequestReused)
	saved := s.TowerSealArchive
	s.TowerSealArchive = nil
	assert.Nil(t, s.TowerSealViewForDay(42, now, day2))
	s.TowerSealArchive = saved
	t.Setenv("WENDAO_TOWER_SEAL_PREVIOUS_KEYS", "")
	assert.Nil(t, s.TowerSealViewForDay(42, now, day2))
	require.NoError(t, s.Admit("refresh", "other", relicNow+2*86400))
	next := s.TowerSealViewForDay(42, relicNow+2*86400, "2024-01-03")
	require.NotNil(t, next)
	assert.Equal(t, second, next.History)
	require.NoError(t, s.Admit("expire", "other", relicNow+3*86400))
	require.Empty(t, s.TowerSealArchive)
	common.CryptoSecret = "tower-third"
	assert.Nil(t, s.TowerSealViewForDay(42, relicNow+3*86400, "2024-01-04"))
	t.Setenv("WENDAO_TOWER_SEAL_PREVIOUS_KEYS", `["tower-second"]`)
	next = s.TowerSealViewForDay(42, relicNow+3*86400, "2024-01-04")
	require.NotNil(t, next)
	assert.Equal(t, 2, next.Solves)
	assert.Nil(t, next.History)
}

func TestTowerSealFullAndFractionalExp(t *testing.T) {
	s := relicFixture(t)
	s.Hero.Layer = MaxLayer
	s.Hero.Exp = ExpNeed(s.Hero.Realm, MaxLayer) - 0.25
	s.Receipts = []Receipt{{Id: "expired", At: 1}}
	a := TowerSealAction{"preserved", relicDay, [][2]int{}}
	start := s.TowerSealViewForDay(42, relicNow, relicDay)
	require.NotNil(t, start)
	best := towerSealSolution(start.Initial)
	for _, cost := range []Cost{{Stone: math.MaxInt - 35}, {Ore: math.MaxInt - 17}} {
		s.Sect.Res = cost
		before, err := s.Encode()
		require.NoError(t, err)
		for _, moves := range [][][2]int{best, append(slices.Clone(best), [2]int{0, 8}, [2]int{0, 8}), {}} {
			a.Swaps = moves
			view, events, err := s.ApplyTowerSeal(a, 42, relicNow, relicDay)
			require.ErrorIs(t, err, ErrItemLimit)
			assert.Nil(t, view)
			assert.Empty(t, events)
			after, err := s.Encode()
			require.NoError(t, err)
			assert.Equal(t, before, after)
		}
	}
	s.Sect.Res = Cost{Stone: math.MaxInt - 36, Ore: math.MaxInt - 18}
	a.Swaps = best
	v, events, err := s.ApplyTowerSeal(a, 42, relicNow, relicDay)
	require.NoError(t, err)
	assert.Equal(t, Cost{Stone: math.MaxInt, Ore: math.MaxInt}, s.Sect.Res)
	assert.Equal(t, 0.25, v.Reward.Exp)
	assert.Contains(t, events, Ev{K: "hero_exp", Exp: 0.25})
	a.Swaps[0][0], a.Swaps[0][1] = a.Swaps[0][1], a.Swaps[0][0]
	events[0].N = -1
	v.Reward.Stone = 1
	_, _, err = s.ApplyTowerSeal(a, 42, relicNow, relicDay)
	require.ErrorIs(t, err, ErrRequestReused)
	assert.Equal(t, 36, s.TowerSealViewForDay(42, relicNow, relicDay).Reward.Stone)
}

func TestTowerSealRotationBeforeSettlement(t *testing.T) {
	const env = "WENDAO_TOWER_SEAL_PREVIOUS_KEYS"
	old := common.CryptoSecret
	t.Cleanup(func() { common.CryptoSecret = old })
	common.CryptoSecret = "tower-original"
	t.Setenv(env, "")
	s := relicFixture(t)
	initial := s.TowerSealViewForDay(42, relicNow, relicDay)
	require.NotNil(t, initial)
	a := TowerSealAction{"after-rotation", relicDay, towerSealSolution(initial.Initial)}
	common.CryptoSecret = "tower-replacement"
	t.Setenv(env, `["tower-original"]`)
	require.Equal(t, initial, s.TowerSealViewForDay(42, relicNow, relicDay))
	common.CryptoSecret = "tower-latest"
	t.Setenv(env, "tower-replacement , tower-original")
	require.Equal(t, initial, s.TowerSealViewForDay(42, relicNow, relicDay))
	settled, events, err := s.ApplyTowerSeal(a, 42, relicNow, relicDay)
	require.NoError(t, err)
	require.Equal(t, "supreme", settled.Tier)
	require.Equal(t, initial.Initial, settled.Initial)
	raw, err := s.Encode()
	require.NoError(t, err)
	s, err = ParseSave(raw)
	require.NoError(t, err)
	// 新收据只依赖结算时的签名密钥。
	t.Setenv(env, "")
	require.Equal(t, settled, s.TowerSealViewForDay(42, relicNow, relicDay))
	replay, got, err := s.ApplyTowerSeal(a, 42, relicNow+86400, "2024-01-02")
	require.ErrorIs(t, err, ErrReplayed)
	assert.Equal(t, settled, replay)
	assert.Equal(t, events, got)
}

func TestTowerSealInvalidKeyConfigurationDoesNotIssueBoardsOrReceipts(t *testing.T) {
	old, session := common.CryptoSecret, common.SessionSecret
	t.Cleanup(func() { common.CryptoSecret, common.SessionSecret = old, session })
	common.CryptoSecret, common.SessionSecret = "current", ""
	s := relicFixture(t)
	before, err := s.Encode()
	require.NoError(t, err)
	a := TowerSealAction{"key-config", relicDay, [][2]int{}}
	for _, invalid := range []string{
		"  ", ",first", "old, ", "first,,old", "first, \t ,old", "first,broken\nkey",
		"null", `["old"`, `["first",null]`, `["first","   "]`, `["\ud800"]`, `["old"]junk`,
		"first," + strings.Repeat("a", 257), `["` + strings.Repeat("字", 86) + `"]`, "old,\xff",
	} {
		t.Setenv("WENDAO_TOWER_SEAL_PREVIOUS_KEYS", invalid)
		assert.Nil(t, s.TowerSealViewForDay(42, relicNow, relicDay), "%q", invalid)
		_, _, err := s.ApplyTowerSeal(a, 42, relicNow, relicDay)
		require.ErrorIs(t, err, ErrStaleState)
	}
	t.Setenv("WENDAO_TOWER_SEAL_PREVIOUS_KEYS", "older")
	for _, active := range []string{"", " ", strings.Repeat("x", 257)} {
		common.CryptoSecret = active
		assert.Nil(t, s.TowerSealViewForDay(42, relicNow, relicDay))
	}
	after, err := s.Encode()
	require.NoError(t, err)
	assert.Equal(t, before, after)
}

func TestTowerSealSignedHistoryRejectsRewrittenChain(t *testing.T) {
	s := relicFixture(t)
	a := TowerSealAction{"yesterday", relicDay, [][2]int{}}
	_, _, err := s.ApplyTowerSeal(a, 42, relicNow, relicDay)
	require.NoError(t, err)
	const today = "2024-01-02"
	b := TowerSealAction{"today", today, [][2]int{}}
	_, _, err = s.ApplyTowerSeal(b, 42, relicNow+86400, today)
	require.NoError(t, err)
	require.Len(t, s.TowerSealArchive, 1)
	require.Len(t, s.Receipts, 1)
	// 用真实收据签名替换进度签名，不能跨域重用。
	s.TowerSeal.MAC = s.Receipts[0].TowerSeal.MAC
	assert.Nil(t, s.TowerSealViewForDay(42, relicNow+86400, today))
	// 单独伪造昨日收据。给今日收据和进度签上有效签名，确保验证确实覆盖前驱。
	key := loadTowerSealKeys()[0]
	previous := &s.TowerSealArchive[0]
	previous.TowerSeal.MAC = strings.Repeat("0", 64)
	current := &s.Receipts[0]
	current.TowerSeal.Previous, err = previous.towerSealDigest()
	require.NoError(t, err)
	payload, err := current.towerSealPayload()
	require.NoError(t, err)
	current.TowerSeal.MAC = towerSealMAC(key, 42, "receipt", payload)
	s.TowerSeal.Head, err = current.towerSealDigest()
	require.NoError(t, err)
	s.TowerSeal.MAC = towerSealMAC(key, 42, "progress", s.TowerSeal.payload())
	before, err := s.Encode()
	require.NoError(t, err)
	s, err = ParseSave(before)
	require.NoError(t, err)
	assert.Nil(t, s.TowerSealViewForDay(42, relicNow+86400, today))
	for _, action := range []TowerSealAction{a, b, {"tomorrow", "2024-01-03", [][2]int{}}} {
		_, _, err = s.ApplyTowerSeal(action, 42, relicNow+2*86400, "2024-01-03")
		require.ErrorIs(t, err, ErrStaleState)
	}
	after, err := s.Encode()
	require.NoError(t, err)
	assert.Equal(t, before, after)
}

func TestTowerSealIdleCultivationFillsCapacityFirst(t *testing.T) {
	s := relicFixture(t)
	s.Hero.Layer = MaxLayer
	s.Hero.Exp = ExpNeed(s.Hero.Realm, MaxLayer) - 0.25
	s.Hero.Last = relicNow - 3600
	a := TowerSealAction{"after-idle", relicDay, [][2]int{}}
	result, events, err := s.ApplyTowerSeal(a, 42, relicNow, relicDay)
	require.NoError(t, err)
	assert.True(t, s.Hero.Bottleneck())
	assert.Zero(t, result.Reward.Exp)
	assert.Equal(t, []Ev{{K: "hero_bottleneck"}, {K: "res", S: "stone", N: 12}, {K: "res", S: "ore", N: 6}}, events)
	raw, err := s.Encode()
	require.NoError(t, err)
	s, err = ParseSave(raw)
	require.NoError(t, err)
	assert.Equal(t, result, s.TowerSealViewForDay(42, relicNow, relicDay))
}

func TestTowerSealSaveIntegrity(t *testing.T) {
	for _, raw := range []string{
		`{"schema":23,"Tower_Seal":null}`,
		`{"schema":23,"tower_ſeal":null}`,
		`{"schema":23,"receiptſ":[{"tower_seal":null}]}`,
		`{"schema":23,"Tower_Seal":{"head":X}}`,
		`{"schema":23,"receipts":[{"tower_\u0073eal":null}]}`,
		`{"schema":23,"talisman_seal_archive":[{"Tower_Seal":null}]}`,
	} {
		_, err := ParseSave(raw)
		assert.ErrorIs(t, err, ErrStaleState)
	}
	s := relicFixture(t)
	a := TowerSealAction{"seal", relicDay, [][2]int{{0, 1}}}
	_, _, err := s.ApplyTowerSeal(a, 42, relicNow, relicDay)
	require.NoError(t, err)
	raw, err := s.Encode()
	require.NoError(t, err)
	for _, pair := range [][2]string{
		{`"swaps":[[0,1]]`, `"swaps":[[-0,1]]`}, {`"swaps":[[0,1]]`, `"swaps":[[null,1]]`},
		{`"swaps":[[0,1]]`, `"swaps":[[0,1,2]]`}, {`"swaps":[[0,1]]`, `"swaps":[[0,2]]`},
		{`"solves":1`, `"solves":1,"solves":1`}, {`"solves":1`, `"solves":99999999999999999999999`},
		{`"solves":1`, `"solves":1,"unused":0`}, {`"tower_seal":`, `"Tower_Seal":`},
		{`"reward":{`, `"reward":{"foreign":1,`}, {`"events":[{`, `"events":[{"unknown":false,`},
		{`"receipts":[`, `"receipts":[],"receipts":[`}, {`"head":`, `"head":null,"head":`},
		{`"day":"2024-01-01","solves":1`, `"day":"2024-02-30","solves":1`},
		{`"board":[`, `"board":[5,`}, {`"board":`, `"board":null,"board":`},
		{`"stone":12,"ore":6,"exp":10`, `"stone":12,"ore":6,"exp":null`}, {`"mac":"`, `"mac":"broken`},
		{`"day":"2024-01-01","swaps"`, `"expected_day":"2024-01-01","swaps"`},
	} {
		bad := strings.Replace(raw, pair[0], pair[1], 1)
		require.NotEqual(t, raw, bad)
		_, err := ParseSave(bad)
		assert.ErrorIs(t, err, ErrStaleState, pair)
	}
	_, _, err = s.ApplyTowerSeal(TowerSealAction{"next", "2024-01-02", [][2]int{}}, 42, relicNow+86400, "2024-01-02")
	require.NoError(t, err)
	require.Len(t, s.TowerSealArchive, 1)
	raw, err = s.Encode()
	require.NoError(t, err)
	for name, edit := range map[string]func(*Save){
		"progress":            func(s *Save) { s.TowerSeal.Solves++ },
		"head":                func(s *Save) { s.TowerSeal.Head = strings.Repeat("1", 64) },
		"summary":             func(s *Save) { s.Receipts[0].Sum = "changed" },
		"initial":             func(s *Save) { s.Receipts[0].TowerSeal.Board[0] = 0 },
		"reward":              func(s *Save) { s.Receipts[0].TowerSeal.Reward.Exp = 1 },
		"events":              func(s *Save) { s.Receipts[0].TowerSeal.Events[0].N++ },
		"timestamp":           func(s *Save) { s.Receipts[0].At += 86400 },
		"rolled back hero":    func(s *Save) { s.Hero.Last-- },
		"two owners":          func(s *Save) { s.Receipts[0].HeartLampMAC = "foreign" },
		"duplicate id":        func(s *Save) { s.BeastLureArchive = []Receipt{{Id: "seal"}} },
		"foreign archive":     func(s *Save) { s.TalismanSealArchive, s.TowerSealArchive = s.TowerSealArchive, nil },
		"orphan archive":      func(s *Save) { s.TowerSealArchive[0].TowerSeal = nil },
		"orphan state":        func(s *Save) { s.TowerSeal = nil },
		"missing receipt":     func(s *Save) { s.Receipts = nil },
		"missing predecessor": func(s *Save) { s.TowerSealArchive = nil },
		"broken chain":        func(s *Save) { s.Receipts[0].TowerSeal.Previous = strings.Repeat("0", 64) },
	} {
		t.Run(name, func(t *testing.T) {
			bad, err := ParseSave(raw)
			require.NoError(t, err)
			edit(bad)
			data, err := bad.Encode()
			require.NoError(t, err)
			_, err = ParseSave(data)
			assert.ErrorIs(t, err, ErrStaleState)
		})
	}
	// 日期、摘要和档位仍然自洽，但原手顺已改。账号级验签必须拒绝。
	r := &s.TowerSealArchive[0]
	r.TowerSeal.Action.Swaps[0] = [2]int{1, 2}
	r.Sum, err = r.TowerSeal.Action.sum()
	require.NoError(t, err)
	assert.Nil(t, s.TowerSealViewForDay(42, relicNow+86400, "2024-01-02"))
}

func TestTowerSealPreservesTowerAndWeekly(t *testing.T) {
	s := relicFixture(t)
	week, index := WeekOf(relicDay)
	s.Hero.Steps = TowerUnlockSteps
	s.Hero.Tower = &StarTower{Week: week, Floor: 17, BestFloor: 23, TotalClear: 52, Affixes: TowerAffixesForWeek(week)}
	s.Hero.Weekly = newWeekly(week, index, 0)
	s.Hero.Weekly.Cleared[0], s.Hero.Weekly.Weeks = true, 3
	a := TowerSealAction{"sync", relicDay, [][2]int{}}
	for _, field := range []*string{&s.Hero.Tower.Week, &s.Hero.Weekly.Week, &s.Hero.Day} {
		original := *field
		*field = "2024-W02"
		if field == &s.Hero.Day {
			*field = "2024-01-02"
		}
		before, err := s.Encode()
		require.NoError(t, err)
		_, _, err = s.ApplyTowerSeal(a, 42, relicNow, relicDay)
		require.ErrorIs(t, err, ErrStaleState)
		after, err := s.Encode()
		require.NoError(t, err)
		assert.Equal(t, before, after)
		*field = original
	}
	s.Sect.Last = relicNow + 1
	assert.Nil(t, s.TowerSealViewForDay(42, relicNow, relicDay))
	s.Sect.Last = relicNow
	before, err := s.Encode()
	require.NoError(t, err)
	original, err := ParseSave(before)
	require.NoError(t, err)
	_, _, err = s.ApplyTowerSeal(a, 42, relicNow, relicDay)
	require.NoError(t, err)
	assert.Equal(t, original.Hero.Weekly, s.Hero.Weekly)
	assert.Equal(t, original.Hero.Tower, s.Hero.Tower)
}
