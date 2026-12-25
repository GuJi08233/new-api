package wendao

import (
	"math"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func appraisalAction(day, id string, slot int, method string) MarketAppraiseAction {
	action := "probe"
	if method == "" {
		action = "open"
	}
	return MarketAppraiseAction{Action: action, Method: method, Slot: &slot, ExpectedDay: day, RequestID: id}
}

func TestMarketAppraiseDeduction(t *testing.T) {
	// 枚举等可能的六盘。每种手法单独都有歧义。先称一号再看三号的纹，
	// 以二号为共同参照，若两枚都胜过二号则先选一号，可中五盘。
	boards := map[[3]string]bool{}
	wins := 0
	frequencies := map[MarketAppraiseProbe]int{}
	for seed := range uint64(6) {
		board := marketAppraiseBoard(seed)
		grades := board.grades()
		assert.ElementsMatch(t, []string{"supreme", "fine", "common"}, grades[:])
		boards[grades] = true
		for slot := range 3 {
			for _, method := range []string{"weigh", "sense", "tap"} {
				clue := board.clue(slot, method)
				frequencies[MarketAppraiseProbe{slot, method, clue}]++
			}
			assert.Equal(t, grades[slot] == "common", board.clue(slot, "tap") == "dull")
		}
		selected := 1
		if board.clue(0, "weigh") == "heavier" {
			selected = 0
		} else if board.clue(2, "sense") == "brighter" {
			selected = 2
		}
		if grades[selected] == "supreme" {
			wins++
		}
	}
	assert.Len(t, boards, 6)
	assert.Equal(t, 5, wins)
	for clue, frequency := range frequencies {
		assert.GreaterOrEqual(t, frequency, 2, clue)
		assert.LessOrEqual(t, frequency, 4, clue)
	}
}

func TestMarketAppraiseProbesAndSettlement(t *testing.T) {
	const day = "2026-12-25"
	now := time.Date(2026, 12, 25, 23, 59, 59, 0, time.UTC).Unix()
	sv := &Save{Sect: NewSect(12, now)}
	start := sv.Sect.Res
	first, events, err := sv.ApplyMarketAppraise(8, appraisalAction(day, "p1", 0, "weigh"), now)
	require.NoError(t, err)
	assert.Empty(t, events)
	require.Len(t, first.Probes, 1)
	for _, invalid := range []MarketAppraiseAction{
		appraisalAction(day, "p2", 0, "sense"), appraisalAction(day, "p2", 1, "weigh"),
	} {
		_, _, err = sv.ApplyMarketAppraise(8, invalid, now)
		assert.ErrorIs(t, err, ErrStaleState)
	}
	_, _, err = sv.ApplyMarketAppraise(8, appraisalAction(day, "p1", 1, "sense"), now)
	assert.ErrorIs(t, err, ErrRequestReused)
	data, err := sv.Encode()
	require.NoError(t, err)
	sv, err = ParseSave(data)
	require.NoError(t, err)
	second, _, err := sv.ApplyMarketAppraise(8, appraisalAction(day, "p2", 2, "sense"), now)
	require.NoError(t, err)
	require.Len(t, second.Probes, 2)
	assert.Equal(t, first.Probes[0], second.Probes[0])
	assert.Equal(t, start, sv.Sect.Res)
	for _, view := range []any{first, second, sv.Sect.ViewForUser(8, now).MarketAppraise} {
		raw, err := common.Marshal(view)
		require.NoError(t, err)
		for _, hidden := range []string{"seed", "request_id", "grades", "reward", "opened", "supreme", "fine", "common"} {
			assert.NotContains(t, string(raw), hidden)
		}
	}
	_, _, err = sv.ApplyMarketAppraise(8, appraisalAction(day, "third", 1, "tap"), now)
	assert.ErrorIs(t, err, ErrStaleState)
	pick := 1
	if second.Probes[0].Clue == "heavier" {
		pick = 0
	} else if second.Probes[1].Clue == "brighter" {
		pick = 2
	}
	final, _, err := sv.ApplyMarketAppraise(8, appraisalAction(day, "cut", pick, ""), now)
	require.NoError(t, err)
	require.True(t, final.Done)
	require.NotNil(t, final.Grades)
	assert.Equal(t, pick, *final.Opened)
	assert.Nil(t, second.Grades)
	assert.Equal(t, second.Probes, final.Probes)
	for i, grade := range final.Grades {
		// 不探查直接落刀也必须是同一盘；三档均只改动宗门资源。
		mirror := &Save{Sect: NewSect(99, now)}
		result, events, err := mirror.ApplyMarketAppraise(8, appraisalAction(day, "cut", i, ""), now)
		require.NoError(t, err)
		assert.Equal(t, final.Grades, result.Grades)
		want := map[string]Cost{"common": {Stone: 20, Herb: 10, Ore: 6}, "fine": {Stone: 40, Herb: 20, Ore: 12}, "supreme": {Stone: 68, Herb: 34, Ore: 20}}[grade]
		require.Equal(t, &MarketAppraiseReward{Gain: want}, result.Reward)
		assert.Equal(t, Cost{Stone: start.Stone + want.Stone, Herb: start.Herb + want.Herb, Ore: want.Ore}, mirror.Sect.Res)
		assert.Equal(t, []Ev{{K: "res", S: "stone", N: want.Stone}, {K: "res", S: "herb", N: want.Herb}, {K: "res", S: "ore", N: want.Ore}}, events)
	}
	after := sv.Sect.Res
	for _, a := range []MarketAppraiseAction{appraisalAction(day, "again", 0, ""), appraisalAction(day, "late", 1, "tap")} {
		_, _, err = sv.ApplyMarketAppraise(8, a, now)
		assert.ErrorIs(t, err, ErrStaleState)
	}
	assert.Equal(t, after, sv.Sect.Res)
	require.True(t, sv.Sect.MarketAppraiseView(now).Done)
	tomorrow := sv.Sect.MarketAppraiseView(now + 1)
	assert.Equal(t, "2026-12-26", tomorrow.Day)
	assert.False(t, tomorrow.Done)
	assert.Empty(t, tomorrow.Probes)
	assert.Nil(t, tomorrow.Grades)
	assert.Equal(t, 1, tomorrow.Count)
	_, _, err = sv.ApplyMarketAppraise(8, appraisalAction(day, "stale", 0, ""), now+1)
	assert.ErrorIs(t, err, ErrStaleState)
}

func TestMarketAppraiseUniformCapacity(t *testing.T) {
	now := time.Date(2026, 12, 25, 0, 0, 0, 0, time.UTC).Unix()
	for slot := range 3 {
		sv := &Save{Sect: NewSect(32, now)}
		sv.Sect.Res = Cost{Stone: math.MaxInt, Herb: math.MaxInt, Ore: math.MaxInt}
		assert.True(t, sv.Sect.MarketAppraiseView(now).Full)
		for _, method := range []string{"weigh", "sense", "tap", ""} {
			_, _, err := sv.ApplyMarketAppraise(9, appraisalAction("2026-12-25", "full", slot, method), now)
			assert.ErrorIs(t, err, ErrItemLimit)
			assert.Nil(t, sv.Sect.MarketAppraise)
		}
		sv.Sect.Res.Herb -= 1
		_, _, err := sv.ApplyMarketAppraise(9, appraisalAction("2026-12-25", "tap", slot, "tap"), now)
		require.NoError(t, err)
		result, events, err := sv.ApplyMarketAppraise(9, appraisalAction("2026-12-25", "open", slot, ""), now)
		require.NoError(t, err)
		assert.Equal(t, &MarketAppraiseReward{Gain: Cost{Herb: 1}, Capped: true}, result.Reward)
		assert.Equal(t, []Ev{{K: "res", S: "herb", N: 1}}, events)
		assert.Equal(t, math.MaxInt, sv.Sect.Res.Herb)
	}
}

func TestMarketAppraiseSchemaMilestonesAndDamage(t *testing.T) {
	now := time.Date(2026, 12, 25, 0, 0, 0, 0, time.UTC)
	sv, err := ParseSave(`{"schema":23,"sect":{"buildings":{"hall":1}}}`)
	require.NoError(t, err)
	require.Nil(t, sv.Sect.MarketAppraise)
	old, err := sv.Encode()
	require.NoError(t, err)
	assert.Contains(t, old, `"schema":23`)
	assert.NotContains(t, old, "market_appraise")
	for i := 1; i <= 21; i++ {
		day := now.Format(time.DateOnly)
		a := appraisalAction(day, strconv.Itoa(i), 0, "")
		payload := a
		payload.RequestID = ""
		sum, sumErr := RequestSum(payload)
		require.NoError(t, sumErr)
		require.NoError(t, sv.Admit(a.RequestID, sum, now.Unix()))
		result, events, applyErr := sv.ApplyMarketAppraise(3, a, now.Unix())
		err = applyErr
		require.NoError(t, err)
		require.NotNil(t, sv.Receipt(a.RequestID))
		sv.Receipt(a.RequestID).MarketAppraise, sv.Receipt(a.RequestID).MarketAppraiseEvents = result, events
		now = now.AddDate(0, 0, 1)
		view := sv.Sect.MarketAppraiseView(now.Unix())
		require.Equal(t, i, view.Count)
		for j, threshold := range []int{1, 3, 7, 21} {
			assert.Equal(t, ArrayMilestone{At: threshold, Lit: i >= threshold}, view.Milestones[j])
		}
	}
	now = now.AddDate(0, 0, -1)
	state := sv.Sect.MarketAppraise
	state.Count = math.MaxInt
	encoded, err := sv.Encode()
	require.NoError(t, err)
	sv, err = ParseSave(encoded)
	require.NoError(t, err)
	require.True(t, sv.Sect.MarketAppraiseView(now.Unix()).Done)
	next := now.AddDate(0, 0, 1)
	_, _, err = sv.ApplyMarketAppraise(3, appraisalAction(next.Format(time.DateOnly), "saturated", 0, ""), next.Unix())
	require.NoError(t, err)
	assert.Equal(t, math.MaxInt, sv.Sect.MarketAppraise.Count)
	for _, change := range []func(*MarketAppraiseState){
		func(m *MarketAppraiseState) { m.Day = "broken" },
		func(m *MarketAppraiseState) { m.Seed = 0 },
		func(m *MarketAppraiseState) { m.Done = false },
		func(m *MarketAppraiseState) { m.Opened = new(int); *m.Opened = 3 },
		func(m *MarketAppraiseState) { m.Reward = nil },
		func(m *MarketAppraiseState) { m.Reward.Gain.Stone = math.MaxInt },
		func(m *MarketAppraiseState) { m.RequestIDs = nil },
		func(m *MarketAppraiseState) {
			m.Probes = []MarketAppraiseProbe{{Slot: -1, Method: "tap", Clue: "dull"}}
			m.RequestIDs = []string{"p", "cut"}
		},
	} {
		damaged, err := ParseSave(encoded)
		require.NoError(t, err)
		change(damaged.Sect.MarketAppraise)
		raw, err := damaged.Encode()
		require.NoError(t, err)
		damaged, err = ParseSave(raw)
		require.NoError(t, err)
		assert.Nil(t, damaged.Sect.ViewForUser(3, now.Unix()).MarketAppraise)
		_, _, err = damaged.ApplyMarketAppraise(3, appraisalAction(now.Format(time.DateOnly), "again", 0, ""), now.Unix())
		assert.ErrorIs(t, err, ErrStaleState)
		require.NotNil(t, damaged.Sect.MarketAppraiseView(next.Unix()))
	}
	_, err = ParseSave(`{"schema":23,"sect":{"market_appraise":{"seed":` + strings.Repeat("9", 30) + `}}}`)
	assert.ErrorIs(t, err, ErrStaleState)
}

func TestMarketAppraiseOpenedStateNeedsReceipt(t *testing.T) {
	now := time.Date(2026, 12, 25, 0, 0, 0, 0, time.UTC)
	sv := &Save{Sect: NewSect(41, now.Unix())}
	result, _, err := sv.ApplyMarketAppraise(3, appraisalAction("2026-12-25", "cut", 0, ""), now.Unix())
	require.NoError(t, err)
	require.True(t, result.Done)
	sv.Receipts = nil
	data, err := sv.Encode()
	require.NoError(t, err)
	loaded, err := ParseSave(data)
	require.NoError(t, err)
	assert.Nil(t, loaded.Sect.MarketAppraiseView(now.Unix()))
}
