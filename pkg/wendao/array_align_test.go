package wendao

import (
	"math"
	"strconv"
	"strings"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// 独立于服务端的 BFS。逆解 x+z=-外、x+y=-中、y+2z=-内 (mod 8)。
// 3 的模 8 逆元是 3，每个阵眼的净位移取离零更近的一侧就是最短解。
func arrayAlignSolution(initial [3]int) []ArrayAlignMove {
	outer, middle, inner := initial[0], initial[1], initial[2]
	z := 3 * (middle - outer - inner)
	x := -outer - z
	y := -middle - x
	var moves []ArrayAlignMove
	for lever, n := range [...]int{x, y, z} {
		n = (n%8 + 8) % 8
		dir := 1
		if n > 4 {
			dir, n = -1, 8-n
		}
		for range n {
			moves = append(moves, ArrayAlignMove{lever, dir})
		}
	}
	return moves
}

func TestArrayAlignDistancesAndAllThreeTiers(t *testing.T) {
	pool := map[int]int{}
	for i := range 512 {
		initial := [3]int{i / 64, i / 8 % 8, i % 8}
		moves := arrayAlignSolution(initial)
		par := len(moves)
		require.Equal(t, par, arrayAlignOpt(initial), "initial=%v", initial)
		require.Equal(t, [3]int{}, replayArrayAlign(initial, moves))
		if par < 4 || par > 6 {
			continue
		}
		pool[par]++
		for _, tc := range []struct {
			tier   string
			reward ArrayAlignReward
		}{
			{"supreme", ArrayAlignReward{36, 12, 30}},
			{"refined", ArrayAlignReward{24, 8, 20}},
			{"steady", ArrayAlignReward{12, 4, 10}},
		} {
			action := ArrayAlignAction{"tier", relicDay, moves}
			require.True(t, action.Valid())
			assert.Equal(t, ArrayAlignResult{Steps: len(moves), Tier: tc.tier, Reward: tc.reward}, arrayAlignResult(initial, par, moves))
			moves = append(moves, ArrayAlignMove{0, 1}, ArrayAlignMove{0, -1})
		}
		assert.Empty(t, arrayAlignResult(initial, par, moves).Tier)
	}
	assert.Equal(t, map[int]int{4: 63, 5: 84, 6: 92}, pool)
}

func TestArrayAlignUniformCapacityBeforeAdmit(t *testing.T) {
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
			v := s.ArrayAlignViewForDay(42, relicNow, relicDay)
			require.NotNil(t, v)
			require.True(t, v.Full)
			moves := arrayAlignSolution(v.Initial)
			for range 3 {
				view, events, err := s.ApplyArrayAlign(ArrayAlignAction{"full", relicDay, moves}, 42, relicNow, relicDay)
				require.ErrorIs(t, err, ErrItemLimit)
				assert.Nil(t, view)
				assert.Empty(t, events)
				moves = append(moves, ArrayAlignMove{2, 1}, ArrayAlignMove{2, -1})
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
	v := s.ArrayAlignViewForDay(42, relicNow, relicDay)
	require.NotNil(t, v)
	require.False(t, v.Full)
	result, _, err := s.ApplyArrayAlign(ArrayAlignAction{"boundary", relicDay, arrayAlignSolution(v.Initial)}, 42, relicNow, relicDay)
	require.NoError(t, err)
	assert.True(t, s.Hero.Bottleneck())
	assert.Equal(t, Cost{Stone: math.MaxInt, Rep: math.MaxInt}, s.Sect.Res)
	assert.Equal(t, result, s.ArrayAlignViewForDay(42, relicNow, relicDay))
}

func TestArrayAlignSaveSchemaSignedHistoryAndRotation(t *testing.T) {
	old, session := common.CryptoSecret, common.SessionSecret
	t.Cleanup(func() { common.CryptoSecret, common.SessionSecret = old, session })
	common.CryptoSecret, common.SessionSecret = "", "first,key"
	const env = "WENDAO_ARRAY_ALIGN_PREVIOUS_KEYS"
	t.Setenv(env, "")
	s := relicFixture(t)
	raw, err := s.Encode()
	require.NoError(t, err)
	require.Contains(t, raw, `"schema":23`)
	require.NotContains(t, raw, "array_align")
	s, err = ParseSave(raw)
	require.NoError(t, err)
	roundTrip, err := s.Encode()
	require.NoError(t, err)
	assert.Equal(t, raw, roundTrip)
	start := s.ArrayAlignViewForDay(42, relicNow, relicDay)
	require.NotNil(t, start)
	common.CryptoSecret = "second"
	for _, invalid := range []string{`["first,key",null]`, `["first,key",`, "a,,b", " ", "null", strings.Repeat("k", 257)} {
		t.Setenv(env, invalid)
		assert.Nil(t, s.ArrayAlignViewForDay(42, relicNow, relicDay))
	}
	t.Setenv(env, `["first,key"]`)
	assert.Equal(t, start, s.ArrayAlignViewForDay(42, relicNow, relicDay))
	a := ArrayAlignAction{"first", relicDay, arrayAlignSolution(start.Initial)}
	result, events, err := s.ApplyArrayAlign(a, 42, relicNow, relicDay)
	require.NoError(t, err)
	assert.Nil(t, s.ArrayAlignViewForDay(43, relicNow, relicDay))
	for i := range ReceiptKeep {
		require.NoError(t, s.Admit("other-"+strconv.Itoa(i), "other", relicNow))
	}
	require.Len(t, s.ArrayAlignArchive, 1)
	common.CryptoSecret = "third"
	t.Setenv(env, "")
	assert.Nil(t, s.ArrayAlignViewForDay(42, relicNow, relicDay))
	t.Setenv(env, `["second","first,key"]`)
	const tomorrow = "2024-01-02"
	now := relicNow + 86400
	next := s.ArrayAlignViewForDay(42, now, tomorrow)
	require.NotNil(t, next)
	assert.Equal(t, result, next.History)
	replayed, again, err := s.ApplyArrayAlign(a, 42, now, tomorrow)
	require.ErrorIs(t, err, ErrReplayed)
	assert.Equal(t, result, replayed)
	assert.Equal(t, events, again)
	assert.ErrorIs(t, s.Admit(a.RequestID, "different", now), ErrRequestReused)
	s.Hero.Last = now
	second, _, err := s.ApplyArrayAlign(ArrayAlignAction{"second", tomorrow, arrayAlignSolution(next.Initial)}, 42, now, tomorrow)
	require.NoError(t, err)
	require.Equal(t, 2, second.Solves)
	raw, err = s.Encode()
	require.NoError(t, err)
	s, err = ParseSave(raw)
	require.NoError(t, err)
	assert.Equal(t, second, s.ArrayAlignViewForDay(42, now, tomorrow))
	initial, err := common.Marshal(second.Initial)
	require.NoError(t, err)
	for _, bad := range []string{
		strings.Replace(raw, `"initial":`+string(initial), `"initial":`+strings.TrimSuffix(string(initial), "]")+",0]", 1),
		strings.Replace(raw, `"initial":[`, `"initial":null,"initial":[`, 1),
		strings.Replace(raw, `"array_align_archive":`, `"tower_seal_archive":`, 1),
		strings.Replace(raw, `"array_align":`, `"array_align":null,"array_align":`, 1),
		strings.Replace(raw, `"solves":2`, `"solves":2147483648123456789012345`, 1),
	} {
		require.NotEqual(t, raw, bad)
		_, err = ParseSave(bad)
		assert.ErrorIs(t, err, ErrStaleState)
	}
	archive := s.ArrayAlignArchive
	s.ArrayAlignArchive = nil
	assert.Nil(t, s.ArrayAlignViewForDay(42, now, tomorrow))
	s.ArrayAlignArchive = archive
	// 结构合法的状态仍必须使用进度域签名，不能挪用收据域。
	mac := s.ArrayAlign.MAC
	s.ArrayAlign.MAC = arrayAlignMAC(common.CryptoSecret, 42, "receipt", s.ArrayAlign.payload())
	assert.Nil(t, s.ArrayAlignViewForDay(42, now, tomorrow))
	s.ArrayAlign.MAC = mac
	// 前驱仍用旧密钥，不能只验最新的状态。
	t.Setenv(env, "")
	assert.Nil(t, s.ArrayAlignViewForDay(42, now, tomorrow))
	require.NoError(t, s.Admit("third", "other", now+86400))
	require.Len(t, s.ArrayAlignArchive, 1)
	assert.Equal(t, "second", s.ArrayAlignArchive[0].Id)
	third := s.ArrayAlignViewForDay(42, now+86400, "2024-01-03")
	require.NotNil(t, third)
	assert.Equal(t, second, third.History)
	require.NoError(t, s.Admit("fourth", "other", now+2*86400))
	raw, err = s.Encode()
	require.NoError(t, err)
	s, err = ParseSave(raw)
	require.NoError(t, err)
	fourth := s.ArrayAlignViewForDay(42, now+2*86400, "2024-01-04")
	require.NotNil(t, fourth)
	assert.Nil(t, fourth.History)
	assert.Equal(t, 2, fourth.Solves)
}

func TestArrayAlignSaveAcceptsLegacyExpNumbers(t *testing.T) {
	s := relicFixture(t)
	v := s.ArrayAlignViewForDay(42, relicNow, relicDay)
	require.NotNil(t, v)
	a := ArrayAlignAction{"legacy", relicDay, arrayAlignSolution(v.Initial)}
	want, events, err := s.ApplyArrayAlign(a, 42, relicNow, relicDay)
	require.NoError(t, err)
	raw, err := s.Encode()
	require.NoError(t, err)
	// 旧版按解码后的 float64 生成签名，JSON 数字的等价写法不应使旧档失效。
	for _, alt := range []string{"30.0", "3e1"} {
		legacy := strings.ReplaceAll(raw, `"exp":30}`, `"exp":`+alt+"}")
		require.NotEqual(t, raw, legacy)
		parsed, err := ParseSave(legacy)
		require.NoError(t, err)
		got, replay, err := parsed.ApplyArrayAlign(a, 42, relicNow, relicDay)
		require.ErrorIs(t, err, ErrReplayed)
		assert.Equal(t, want, got)
		assert.Equal(t, events, replay)
	}
}

func TestArrayAlignInvalidProgressCannotSettle(t *testing.T) {
	s := relicFixture(t)
	start := s.ArrayAlignViewForDay(42, relicNow, relicDay)
	require.NotNil(t, start)
	moves := arrayAlignSolution(start.Initial)
	_, _, err := s.ApplyArrayAlign(ArrayAlignAction{"short", relicDay, moves[:len(moves)-1]}, 42, relicNow, relicDay)
	require.ErrorIs(t, err, ErrStaleState)
	assert.Empty(t, s.Receipts)
	for _, exp := range []float64{math.NaN(), math.Inf(1), -1} {
		s.Hero.Exp = exp
		assert.Nil(t, s.ArrayAlignViewForDay(42, relicNow, relicDay))
	}
	s.Hero.Exp = 0
	s.Hero.Day = "2024-01-02"
	assert.Nil(t, s.ArrayAlignViewForDay(42, relicNow, relicDay))
	s.Hero.Day = relicDay
	s.Sect.Res.Rep = -1
	assert.Nil(t, s.ArrayAlignViewForDay(42, relicNow, relicDay))
}

func TestDailyReceiptArchivesRetainAllThroughNextUTCDate(t *testing.T) {
	s := &Save{}
	reports := []Receipt{
		{ArenaDrill: &ArenaDrillState{}}, {RelicDig: &RelicDigState{}}, {TalismanSeal: &TalismanSealState{}}, {PillRefine: &PillRefineResult{}},
		{VeinBreath: &VeinBreathReport{}}, {SteleCipher: &SteleCipherResult{}}, {RealmCompass: &RealmCompassResult{}}, {GardenBrew: &GardenBrewResult{}},
		{ForgeTemper: &ForgeTemperResult{}}, {StarObservatory: &StarObservatoryState{}}, {MarketAppraise: &MarketAppraiseResult{}}, {MeridianFlow: &MeridianFlowState{}},
		{SpiritGraft: &SpiritGraftReport{}}, {HeartLamp: &HeartLampReport{}}, {BeastLure: &BeastLureReport{}}, {TribulationWard: &TribulationWardReport{}},
		{TowerSeal: &TowerSealReport{}}, {ArrayAlign: &ArrayAlignReport{}}, {BellChime: &BellChimeReport{}}, {SwordStance: &SwordStanceReport{}},
		{FourPalace: &FourPalaceReport{}},
		{YinYangFlip: &YinYangFlipReport{}},
		{JadeSort: &JadeSortReport{}},
		{QiSlide: &QiSlideReport{}},
		{PillBalance: &PillBalanceReport{}},
		{RuneNonogram: &RuneNonogramReport{}},
		{LanternHall: &LanternHallReport{}},
		{LotusBalance: &LotusBalanceReport{}},
		{RuneSum: &RuneSumReport{}},
		{PeakSight: &PeakSightReport{}},
	}
	for i := range reports {
		reports[i].Id, reports[i].At, reports[i].Sum = strconv.Itoa(i), relicNow, "original"
	}
	s.Receipts = reports
	require.NoError(t, s.Admit("tomorrow", "new", relicNow+86400))
	require.Len(t, s.dailyReceiptArchives(), len(reports))
	require.Len(t, reports, 30)
	for _, archive := range s.dailyReceiptArchives() {
		require.Len(t, *archive, 1)
	}
	for i := range reports {
		id := strconv.Itoa(i)
		assert.ErrorIs(t, s.Admit(id, "original", relicNow+2*86400-1), ErrReplayed)
		assert.ErrorIs(t, s.Admit(id, "different", relicNow+2*86400-1), ErrRequestReused)
	}
	for i := range reports {
		require.NoError(t, s.Admit(strconv.Itoa(i), "new", relicNow+2*86400))
	}
}
