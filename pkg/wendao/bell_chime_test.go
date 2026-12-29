package wendao

import (
	"math"
	"slices"
	"strconv"
	"strings"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// 每口钟最多敲两次即可覆盖全部最短解。独立枚举次数向量，与逆向 BFS 对照。
func bellChimeSolutions() map[[5]int][]int {
	best := make(map[[5]int][]int)
	for code := range 243 {
		counts := [5]int{}
		var moves []int
		n := code
		for i := range counts {
			counts[i], n = n%3, n/3
			for range counts[i] {
				moves = append(moves, i)
			}
		}
		var initial [5]int
		for i := range initial {
			initial[i] = (8 - counts[(i+4)%5] - counts[i] - counts[(i+1)%5]) % 3
		}
		if old, ok := best[initial]; !ok || len(moves) < len(old) {
			best[initial] = moves
		}
	}
	return best
}

func TestBellChimeReachabilityAndGrades(t *testing.T) {
	assert.Equal(t, [5]int{0, 1, 1, 2, 2}, replayBellChime([5]int{2, 0, 1, 2, 1}, []int{0}))
	solutions := bellChimeSolutions()
	require.Len(t, solutions, 81)
	// 243 个状态中，音阶总和模 3 等于全宫的状态恰好组成可达集合。
	for code := range 243 {
		state := [5]int{}
		n, sum := code, 0
		for i := range state {
			state[i], n = n%3, n/3
			sum += state[i]
		}
		moves, reachable := solutions[state]
		par, found := bellChimeDistance[state]
		require.Equal(t, sum%3 == 1, reachable, "state=%v", state)
		require.Equal(t, reachable, found, "state=%v", state)
		if reachable {
			assert.Equal(t, len(moves), par, "state=%v", state)
		}
	}
	require.Len(t, bellChimeBoards, 60)
	count := map[int]int{}
	for _, initial := range bellChimeBoards {
		moves, ok := solutions[initial]
		require.True(t, ok)
		delete(solutions, initial)
		par := len(moves)
		require.Equal(t, par, bellChimeDistance[initial])
		count[par]++
		// 核由全 1 向量生成。检查三组解及其所有合法延长，覆盖 +1、+2、+4、+5 档界。
		var counts [5]int
		for _, bell := range moves {
			counts[bell]++
		}
		for offset := range 3 {
			var path []int
			for bell, n := range counts {
				for range (n + offset) % 3 {
					path = append(path, bell)
				}
			}
			for ; len(path) <= par+6; path = append(path, 4, 4, 4) {
				require.True(t, BellChimeAction{"grade", relicDay, path}.Valid())
				want := BellChimeResult{Final: [5]int{2, 2, 2, 2, 2}, Steps: len(path)}
				switch {
				case len(path) == par:
					want.Tier, want.Reward = "supreme", BellChimeReward{36, 12, 30}
				case len(path) <= par+3:
					want.Tier, want.Reward = "refined", BellChimeReward{24, 8, 20}
				default:
					want.Tier, want.Reward = "steady", BellChimeReward{12, 4, 10}
				}
				assert.Equal(t, want, bellChimeResult(initial, par, path), "state=%v", initial)
			}
			assert.Empty(t, bellChimeResult(initial, par, path).Tier)
		}
	}
	assert.Equal(t, map[int]int{3: 30, 4: 30}, count)
}

func TestBellChimeUniformCapacityBeforeAdmit(t *testing.T) {
	for _, tc := range []struct {
		name     string
		stock    Cost
		capacity float64
		idle     int64
	}{
		{"stone", Cost{Stone: math.MaxInt - 35}, 30, 0},
		{"rep", Cost{Rep: math.MaxInt - 11}, 30, 0},
		{"exp", Cost{}, 29.75, 0},
		{"idle first", Cost{}, 30, 60},
	} {
		t.Run(tc.name, func(t *testing.T) {
			s := relicFixture(t)
			s.Sect.Res = tc.stock
			s.Hero.Layer = MaxLayer
			s.Hero.Exp = ExpNeed(s.Hero.Realm, MaxLayer) - tc.capacity
			s.Hero.Last -= tc.idle
			s.Receipts = []Receipt{{Id: "expired", At: 1}}
			before, err := s.Encode()
			require.NoError(t, err)
			v := s.BellChimeViewForDay(42, relicNow, relicDay)
			require.NotNil(t, v)
			require.True(t, v.Full)
			moves := bellChimeSolutions()[v.Initial]
			for range 3 {
				view, events, err := s.ApplyBellChime(BellChimeAction{"full", relicDay, moves}, 42, relicNow, relicDay)
				require.ErrorIs(t, err, ErrItemLimit)
				assert.Nil(t, view)
				assert.Empty(t, events)
				moves = append(moves, 2, 2, 2)
			}
			after, err := s.Encode()
			require.NoError(t, err)
			assert.Equal(t, before, after)
		})
	}
	s := relicFixture(t)
	s.Hero.Layer = MaxLayer
	s.Hero.Exp = ExpNeed(s.Hero.Realm, MaxLayer) - 30
	s.Sect.Res = Cost{Stone: math.MaxInt - 36, Rep: math.MaxInt - 12}
	v := s.BellChimeViewForDay(42, relicNow, relicDay)
	require.NotNil(t, v)
	require.False(t, v.Full)
	result, _, err := s.ApplyBellChime(BellChimeAction{"boundary", relicDay, bellChimeSolutions()[v.Initial]}, 42, relicNow, relicDay)
	require.NoError(t, err)
	assert.True(t, s.Hero.Bottleneck())
	assert.Equal(t, Cost{Stone: math.MaxInt, Rep: math.MaxInt}, s.Sect.Res)
	assert.Equal(t, result, s.BellChimeViewForDay(42, relicNow, relicDay))
}

func TestBellChimeSaveAndTwoDayReplay(t *testing.T) {
	s := relicFixture(t)
	raw, err := s.Encode()
	require.NoError(t, err)
	require.Contains(t, raw, `"schema":23`)
	require.NotContains(t, raw, "bell_chime")
	s, err = ParseSave(raw)
	require.NoError(t, err)
	start := s.BellChimeViewForDay(42, relicNow, relicDay)
	require.NotNil(t, start)
	assert.Equal(t, start, s.BellChimeViewForDay(42, relicNow+86399, relicDay))
	again, err := s.Encode()
	require.NoError(t, err)
	assert.Equal(t, raw, again)

	solutions := bellChimeSolutions()
	a := BellChimeAction{"first", relicDay, slices.Clone(solutions[start.Initial])}
	result, events, err := s.ApplyBellChime(a, 42, relicNow, relicDay)
	require.NoError(t, err)
	// 后续读盘不能依赖调用方保留原手顺。
	a.Moves[0] = (a.Moves[0] + 1) % 5
	a.Moves = solutions[start.Initial]
	assert.Equal(t, result, s.BellChimeViewForDay(42, relicNow, relicDay))
	assert.Nil(t, s.BellChimeViewForDay(43, relicNow, relicDay))
	assert.Nil(t, s.BellChimeViewForDay(42, relicNow-1, "2023-12-31"))
	for i := range ReceiptKeep {
		require.NoError(t, s.Admit("other-"+strconv.Itoa(i), "other", relicNow))
	}
	require.Len(t, s.BellChimeArchive, 1)
	const tomorrow = "2024-01-02"
	const now = relicNow + 86400
	next := s.BellChimeViewForDay(42, now, tomorrow)
	require.NotNil(t, next)
	assert.Equal(t, result, next.History)
	s.Hero.Last = now
	second, _, err := s.ApplyBellChime(BellChimeAction{"second", tomorrow, solutions[next.Initial]}, 42, now, tomorrow)
	require.NoError(t, err)
	assert.Equal(t, 2, second.Solves)
	raw, err = s.Encode()
	require.NoError(t, err)
	s, err = ParseSave(raw)
	require.NoError(t, err)
	assert.Equal(t, second, s.BellChimeViewForDay(42, now, tomorrow))
	old, replay, err := s.ApplyBellChime(a, 42, now+86399, tomorrow)
	require.ErrorIs(t, err, ErrReplayed)
	assert.Equal(t, events, replay)
	assert.Equal(t, result, old)
	// 改写重放事件不能污染存档。
	replay[0].K = "other"
	a.Moves = slices.Clone(a.Moves)
	a.Moves[0] = (a.Moves[0] + 1) % 5
	_, _, err = s.ApplyBellChime(a, 42, now, tomorrow)
	require.ErrorIs(t, err, ErrRequestReused)
	a.Moves = solutions[start.Initial]
	_, _, err = s.ApplyBellChime(a, 42, now+86400, "2024-01-03")
	require.ErrorIs(t, err, ErrStaleState)
	again, err = s.Encode()
	require.NoError(t, err)
	assert.Equal(t, raw, again)
	archive := s.BellChimeArchive
	s.BellChimeArchive = nil
	assert.Nil(t, s.BellChimeViewForDay(42, now, tomorrow))
	// 清理会原地复用归档切片，单独保留第一天的真实签名收据用于后续回填。
	s.BellChimeArchive = slices.Clone(archive)

	require.NoError(t, s.Admit("third", "other", now+86400))
	require.Len(t, s.BellChimeArchive, 1)
	assert.Equal(t, "second", s.BellChimeArchive[0].Id)
	require.NoError(t, s.Admit("fourth", "other", now+2*86400))
	require.Empty(t, s.BellChimeArchive)
	raw, err = s.Encode()
	require.NoError(t, err)
	s, err = ParseSave(raw)
	require.NoError(t, err)
	fourth := s.BellChimeViewForDay(42, now+2*86400, "2024-01-04")
	require.NotNil(t, fourth)
	assert.Nil(t, fourth.History)
	assert.Equal(t, 2, fourth.Solves)
	s.BellChimeArchive = archive
	assert.Nil(t, s.BellChimeViewForDay(42, now+2*86400, "2024-01-04"), "过期的旧道印不能覆盖最新道印")
	_, _, err = s.ApplyBellChime(a, 42, now+2*86400, "2024-01-04")
	require.ErrorIs(t, err, ErrStaleState)
	raw, err = s.Encode()
	require.NoError(t, err)
	_, err = ParseSave(raw)
	assert.ErrorIs(t, err, ErrStaleState)
}

func TestBellChimeAndArrayAlignShareIDsButKeepIndependentArchives(t *testing.T) {
	s := relicFixture(t)
	array := s.ArrayAlignViewForDay(42, relicNow, relicDay)
	bell := s.BellChimeViewForDay(42, relicNow, relicDay)
	require.NotNil(t, array)
	require.NotNil(t, bell)
	align := ArrayAlignAction{"formation", relicDay, arrayAlignSolution(array.Initial)}
	aligned, _, err := s.ApplyArrayAlign(align, 42, relicNow, relicDay)
	require.NoError(t, err)
	chime := BellChimeAction{align.RequestID, relicDay, bellChimeSolutions()[bell.Initial]}
	_, _, err = s.ApplyBellChime(chime, 42, relicNow, relicDay)
	require.ErrorIs(t, err, ErrRequestReused)
	assert.Nil(t, s.BellChime)
	chime.RequestID = "morning"
	chime.Moves = append(chime.Moves, 1, 1, 1)
	tuned, _, err := s.ApplyBellChime(chime, 42, relicNow, relicDay)
	require.NoError(t, err)
	assert.Equal(t, "refined", tuned.Tier)
	assert.Equal(t, Cost{Stone: 60, Rep: 20}, s.Sect.Res)

	const now = relicNow + 86400
	const tomorrow = "2024-01-02"
	require.NoError(t, s.Admit("other", "other", now))
	raw, err := s.Encode()
	require.NoError(t, err)
	s, err = ParseSave(raw)
	require.NoError(t, err)
	require.Len(t, s.ArrayAlignArchive, 1)
	require.Len(t, s.BellChimeArchive, 1)
	first, _, err := s.ApplyArrayAlign(align, 42, now, tomorrow)
	require.ErrorIs(t, err, ErrReplayed)
	assert.Equal(t, aligned, first)
	second, _, err := s.ApplyBellChime(chime, 42, now, tomorrow)
	require.ErrorIs(t, err, ErrReplayed)
	assert.Equal(t, tuned, second)
	again, err := s.Encode()
	require.NoError(t, err)
	assert.Equal(t, raw, again)
	s.BellChimeArchive, s.ArrayAlignArchive = s.ArrayAlignArchive, s.BellChimeArchive
	assert.Nil(t, s.BellChimeViewForDay(42, now, tomorrow))
	assert.Nil(t, s.ArrayAlignViewForDay(42, now, tomorrow))
	raw, err = s.Encode()
	require.NoError(t, err)
	_, err = ParseSave(raw)
	assert.ErrorIs(t, err, ErrStaleState)
}

func TestBellChimeEnvelopeRejectsCorruption(t *testing.T) {
	s := relicFixture(t)
	v := s.BellChimeViewForDay(42, relicNow, relicDay)
	require.NotNil(t, v)
	a := BellChimeAction{"original", relicDay, bellChimeSolutions()[v.Initial]}
	_, _, err := s.ApplyBellChime(a, 42, relicNow, relicDay)
	require.NoError(t, err)
	require.NoError(t, s.Admit("other", "other", relicNow+86400))
	raw, err := s.Encode()
	require.NoError(t, err)
	initial, err := common.Marshal(v.Initial)
	require.NoError(t, err)
	for _, replacement := range [][2]string{
		{`"bell_chime":`, `"BELL_CHIME":`},
		{`"bell_chime":`, `"bell_chime":null,"bell_chime":`},
		{`"bell_chime":`, `"bell_\u0063hime":{},"bell_chime":`},
		{`"bell_chime":{`, `"bell_chime":{"seed":1,`},
		{`"bell_chime":{`, `"bell_chime":"bad","discard":{`},
		{`"solves":1`, `"solves":-1`},
		{`"solves":1`, `"solves":"1"`},
		{`"bell_chime_archive":`, `"tower_seal_archive":`},
		{`"bell_chime_archive":`, `"bell_chime_archive":[],"bell_chime_archive":`},
		{`"solves":1`, `"solves":99999999999999999999`},
		{`"initial":` + string(initial), `"initial":` + strings.TrimSuffix(string(initial), "]") + ",0]"},
		{`"initial":[`, `"initial":null,"initial":[`},
		{`"initial":[`, `"initial":[-0,`},
		{`"moves":[`, `"moves":[null,`},
		{`"moves":[`, `"moves":[-0,`},
		{`"moves":[`, `"moves":[5,`},
		{`"moves":[`, `"moves":[0,1,2,3,4,0,1,2,3,4,`},
		{`"reward":{`, `"reward":{"unexpected":0,`},
		{`"events":[{`, `"events":[{"exp":0,`},
		{`"rep":12,"exp":30`, `"rep":12,"exp":30.0000000000000001`},
		{`"n":30,"exp":30`, `"n":30,"exp":30.0000000000000001`},
		{`"stone":36,"rep":12,"exp":30`, `"stone":37,"rep":12,"exp":30`},
		{`"id":"original"`, `"id":"other"`},
	} {
		bad := strings.Replace(raw, replacement[0], replacement[1], 1)
		require.NotEqual(t, raw, bad, replacement[0])
		_, err = ParseSave(bad)
		assert.ErrorIs(t, err, ErrStaleState, replacement[1])
	}
	for _, bad := range []string{`{"bell_chime":null}`, `{"BELL_CHIME":null}`, `{"bell_\u0063hime":null}`, `{"receipts":[{"bell_chime":null}]}`, `{"bell_chime_archive":[]}`, raw + "{}"} {
		_, err = ParseSave(bad)
		assert.ErrorIs(t, err, ErrStaleState)
	}
	s.BellChime.MAC = strings.Repeat("a", 64)
	_, _, err = s.ApplyBellChime(a, 42, relicNow+86400, "2024-01-02")
	assert.ErrorIs(t, err, ErrStaleState)
}

func TestBellChimeRejectsClockRollbackPastReceipt(t *testing.T) {
	s := relicFixture(t)
	v := s.BellChimeViewForDay(42, relicNow, relicDay)
	require.NotNil(t, v)
	a := BellChimeAction{"first", relicDay, bellChimeSolutions()[v.Initial]}
	// 其他操作可以只记收据，不推进主角、心跳或宗门的时钟。
	require.NoError(t, s.Admit("later", "other", relicNow+86400))
	assert.Nil(t, s.BellChimeViewForDay(42, relicNow, relicDay))
	_, _, err := s.ApplyBellChime(a, 42, relicNow, relicDay)
	require.ErrorIs(t, err, ErrStaleState)
	assert.Nil(t, s.BellChime)
	assert.Empty(t, s.Sect.Res)
	assert.Len(t, s.Receipts, 1)
}

func TestBellChimeInvalidProgressNeverAdmitted(t *testing.T) {
	s := relicFixture(t)
	v := s.BellChimeViewForDay(42, relicNow, relicDay)
	require.NotNil(t, v)
	moves := bellChimeSolutions()[v.Initial]
	_, _, err := s.ApplyBellChime(BellChimeAction{"short", relicDay, moves[1:]}, 42, relicNow, relicDay)
	require.ErrorIs(t, err, ErrStaleState)
	assert.Empty(t, s.Receipts)
	for _, exp := range []float64{math.NaN(), math.Inf(1), -1} {
		s.Hero.Exp = exp
		assert.Nil(t, s.BellChimeViewForDay(42, relicNow, relicDay))
	}
	s.Hero.Exp = 0
	s.Hero.Day = "2024-01-02"
	assert.Nil(t, s.BellChimeViewForDay(42, relicNow, relicDay))
	s.Hero.Day = relicDay
	s.Sect.Res.Rep = -1
	assert.Nil(t, s.BellChimeViewForDay(42, relicNow, relicDay))
}
