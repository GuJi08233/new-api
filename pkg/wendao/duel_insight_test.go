package wendao

import (
	"fmt"
	"math"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/pkg/dungeon"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const insightMidnight = int64(1704067200) // 2024-01-01 00:00 UTC

func TestDuelInsightPreviewBeforeHeroCreation(t *testing.T) {
	h := &Hero{}
	const now = insightMidnight + 86399
	view := h.DuelInsightView(7, now)
	require.NotNil(t, view)
	assert.Equal(t, &DuelInsightView{Day: "2024-01-01", Key: "q03"}, view)
	assert.Equal(t, &DuelInsightView{Day: "2024-01-02", Key: "q04"}, h.DuelInsightView(7, now+1))
	assert.Nil(t, h.DuelInsightView(0, now))
	assert.Nil(t, (*Hero)(nil).DuelInsightView(7, now))
	assert.Equal(t, Hero{}, *h)

	// 能预览题号不代表能用未初始化的主角领取奖励。
	sv := &Save{Hero: h, Sect: NewSect(1, now)}
	before := sv.Sect.Res
	choice := 0
	evs, err := sv.HeroApply(HeroAction{Type: "duel_insight_answer", UserID: 7, ExpectedDay: view.Day, Choice: &choice}, now, view.Day, 0)
	require.ErrorIs(t, err, ErrStaleState)
	assert.Empty(t, evs)
	assert.Equal(t, Hero{}, *h)
	assert.Equal(t, before, sv.Sect.Res)
}

func TestDuelInsightRotationAndSealedView(t *testing.T) {
	sv, err := ParseSave(`{"schema":23,"hero":{"class":"warrior","layer":1},"sect":{"rng":{"s":20}}}`)
	require.NoError(t, err)
	before, err := sv.Encode()
	require.NoError(t, err)
	require.NotContains(t, before, "duel_insight")
	h := sv.Hero
	first := h.DuelInsightView(5, insightMidnight)
	assert.NotEqual(t, first.Key, h.DuelInsightView(6, insightMidnight).Key)
	for i := range 12 {
		now := insightMidnight + int64(i)*86400
		v := h.DuelInsightView(5, now)
		assert.Equal(t, v, h.DuelInsightView(5, now+86399))
		raw, err := common.Marshal(v)
		require.NoError(t, err)
		assert.JSONEq(t, fmt.Sprintf(`{"day":"2024-01-%02d","key":"q%02d","answered":false,"wins":0}`, i+1, i+1), string(raw))
	}
	after, err := sv.Encode()
	require.NoError(t, err)
	assert.Equal(t, before, after)
}

func TestDuelInsightRewardsAndRollover(t *testing.T) {
	const now = insightMidnight + 86399
	sv := newHeroSave(t, dungeon.ClassWarrior)
	sv.Hero.Last = now
	sv.Sect.Res = Cost{}
	// 此时当地已是 1 月 2 日。第 3 局的最优应手和实际选择均为 0。
	choice := 0
	a := HeroAction{Type: "duel_insight_answer", UserID: 7, ExpectedDay: "2024-01-01", Choice: &choice}
	evs, err := sv.HeroApply(a, now, "2024-01-02", 0)
	require.NoError(t, err)
	assert.Equal(t, []Ev{{K: "res", S: "stone", N: 30}, {K: "hero_exp", N: 30}}, evs)
	assert.Equal(t, 30.0, sv.Hero.Exp)
	assert.Equal(t, Cost{Stone: 30}, sv.Sect.Res)
	raw, err := sv.Encode()
	require.NoError(t, err)
	assert.NotContains(t, raw, "commentary")
	assert.NotContains(t, raw, "q03")
	sv, err = ParseSave(raw)
	require.NoError(t, err)
	assert.Equal(t, 23, sv.Schema)
	assert.Equal(t, &DuelInsightState{Day: a.ExpectedDay, Won: true, Wins: 1}, sv.Hero.DuelInsight)
	v := sv.Hero.DuelInsightView(7, now)
	assert.True(t, v.Answered)
	require.NotNil(t, v.Chosen)
	require.NotNil(t, v.Correct)
	assert.Zero(t, *v.Chosen)
	assert.Zero(t, *v.Correct)
	assert.Equal(t, "wendao.duelInsight.q03.note", v.CommentaryKey)
	assert.Len(t, v.Commentary, 7)
	_, err = sv.HeroApply(a, now, "2024-01-02", 0)
	require.ErrorIs(t, err, ErrStaleState)
	_, err = sv.HeroApply(a, now+1, "2024-01-02", 0)
	require.ErrorIs(t, err, ErrStaleState)
	next := sv.Hero.DuelInsightView(7, now+1)
	assert.Equal(t, &DuelInsightView{Day: "2024-01-02", Key: "q04", Wins: 1}, next)
	a.ExpectedDay = next.Day
	sv.Hero.Last = now + 1
	evs, err = sv.HeroApply(a, now+1, "2024-01-02", 0)
	require.NoError(t, err)
	assert.Equal(t, []Ev{{K: "res", S: "stone", N: 8}}, evs)
	assert.Equal(t, 30.0, sv.Hero.Exp)
	assert.Equal(t, Cost{Stone: 38}, sv.Sect.Res)
	assert.Equal(t, &DuelInsightState{Day: next.Day, Wins: 1}, sv.Hero.DuelInsight)
	v = sv.Hero.DuelInsightView(7, now+1)
	require.NotNil(t, v.Correct)
	assert.Equal(t, 2, *v.Correct)
	assert.Equal(t, "wendao.duelInsight.q04.note", v.CommentaryKey)
}

func TestDuelInsightRejectsInvalidActionsBeforeTick(t *testing.T) {
	sv := newHeroSave(t, dungeon.ClassWarrior)
	before, err := sv.Encode()
	require.NoError(t, err)
	negative, high, valid := -1, 3, 0
	for _, tc := range []struct {
		userID int
		choice *int
	}{
		{0, &valid}, {5, nil}, {5, &negative}, {5, &high},
	} {
		_, err = sv.HeroApply(HeroAction{Type: "duel_insight_answer", UserID: tc.userID, Choice: tc.choice, ExpectedDay: "2024-01-01"}, insightMidnight, "2024-01-01", 0)
		require.ErrorIs(t, err, ErrAction)
	}
	after, err := sv.Encode()
	require.NoError(t, err)
	assert.Equal(t, before, after)
}

func TestDuelInsightCappedRewardsStillRecordWin(t *testing.T) {
	sv := newHeroSave(t, dungeon.ClassMage)
	h := sv.Hero
	h.Last, h.Layer = insightMidnight, MaxLayer
	h.Exp = ExpNeed(0, MaxLayer) - 4
	h.DuelInsight = &DuelInsightState{Day: "2023-12-31", Wins: 5}
	sv.Sect.Res = Cost{Stone: math.MaxInt - 1}
	choice := 1
	evs, err := sv.HeroApply(HeroAction{Type: "duel_insight_answer", UserID: 5, Choice: &choice, ExpectedDay: "2024-01-01"}, insightMidnight, "2024-01-01", 0)
	require.NoError(t, err)
	assert.Equal(t, []Ev{{K: "res", S: "stone", N: 1}, {K: "hero_exp", N: 4}, {K: "hero_bottleneck"}}, evs)
	assert.True(t, h.Bottleneck())
	assert.Equal(t, math.MaxInt, sv.Sect.Res.Stone)
	assert.Equal(t, 6, h.DuelInsight.Wins)
}

// 题面和选项顺序是跨语言契约。每题的三种提交都应揭晓同一应手，且恰有一种领取上乘奖励。
func TestDuelInsightAllCountersAndCommentary(t *testing.T) {
	for i, best := range []int{1, 2, 0, 2, 1, 0, 2, 0, 1, 1, 0, 2} {
		now := insightMidnight + int64(i)*86400
		day := fmt.Sprintf("2024-01-%02d", i+1)
		for choice := range 3 {
			sv := newHeroSave(t, dungeon.ClassWarrior)
			sv.Hero.Last = now
			sv.Sect.Res = Cost{}
			a := HeroAction{Type: "duel_insight_answer", UserID: 5, ExpectedDay: day, Choice: &choice}
			_, err := sv.HeroApply(a, now, day, 0)
			require.NoError(t, err)
			v := sv.Hero.DuelInsightView(5, now)
			require.NotNil(t, v, "day=%s choice=%d", day, choice)
			require.True(t, v.Answered)
			require.NotNil(t, v.Correct)
			require.NotNil(t, v.Chosen)
			assert.Equal(t, best, *v.Correct, v.Key)
			assert.Equal(t, choice, *v.Chosen)
			assert.Equal(t, "wendao.duelInsight."+v.Key+".note", v.CommentaryKey)
			assert.Len(t, v.Commentary, 7, v.Key)
			if choice == best {
				assert.Equal(t, 1, v.Wins)
				assert.Equal(t, 30.0, sv.Hero.Exp)
				assert.Equal(t, Cost{Stone: 30}, sv.Sect.Res)
			} else {
				assert.Zero(t, v.Wins)
				assert.Zero(t, sv.Hero.Exp)
				assert.Equal(t, Cost{Stone: 8}, sv.Sect.Res)
			}
		}
	}
}

func TestDuelInsightRollbackAndInvalidRecordsStaySealed(t *testing.T) {
	for _, tc := range []struct {
		last   int64
		record *DuelInsightState
	}{
		{insightMidnight + 86400, nil},
		{insightMidnight, &DuelInsightState{Day: "2024-01-02", Chosen: 2}},
		{insightMidnight, &DuelInsightState{Day: "2024-01-01", Chosen: 3}},
		{insightMidnight, &DuelInsightState{Day: "2024-01-01", Chosen: 1, Won: false}},
	} {
		sv := newHeroSave(t, dungeon.ClassWarrior)
		sv.Hero.Last, sv.Hero.DuelInsight = tc.last, tc.record
		before, err := sv.Encode()
		require.NoError(t, err)
		assert.Nil(t, sv.Hero.DuelInsightView(5, insightMidnight))
		choice := 1
		a := HeroAction{Type: "duel_insight_answer", UserID: 5, ExpectedDay: "2024-01-01", Choice: &choice}
		_, err = sv.HeroApply(a, insightMidnight, "2024-01-01", 0)
		require.ErrorIs(t, err, ErrStaleState)
		after, err := sv.Encode()
		require.NoError(t, err)
		assert.Equal(t, before, after)
	}
}

func TestDuelInsightBottleneckReportsOnlyStoredExp(t *testing.T) {
	for _, tc := range []struct {
		remaining float64
		want      []Ev
	}{
		{0, nil},
		{0.75, []Ev{{K: "hero_bottleneck"}}},
		{3.75, []Ev{{K: "hero_exp", N: 3}, {K: "hero_bottleneck"}}},
	} {
		sv := newHeroSave(t, dungeon.ClassMage)
		sv.Hero.Last, sv.Hero.Layer = insightMidnight, MaxLayer
		sv.Hero.Exp = ExpNeed(0, MaxLayer) - tc.remaining
		sv.Sect.Res.Stone = math.MaxInt
		choice := 1
		a := HeroAction{Type: "duel_insight_answer", UserID: 5, ExpectedDay: "2024-01-01", Choice: &choice}
		evs, err := sv.HeroApply(a, insightMidnight, "2024-01-01", 0)
		require.NoError(t, err)
		assert.Equal(t, tc.want, evs)
		assert.Equal(t, ExpNeed(0, MaxLayer), sv.Hero.Exp)
		assert.Equal(t, math.MaxInt, sv.Sect.Res.Stone)
		assert.Equal(t, 1, sv.Hero.DuelInsight.Wins)
	}
}

func TestWorldInsightNoNegativeWinsOrViewAlias(t *testing.T) {
	h := &Hero{Layer: 1, DuelInsight: &DuelInsightState{Day: "2026-12-31", Wins: -8}}
	now := time.Date(2027, 1, 1, 0, 0, 0, 0, time.UTC).Unix()
	day, q := h.duelInsightForDay(1, now)
	h.answerDuelInsight(NewSect(1, now), day, q, q.correct)
	v := h.DuelInsightView(1, now)
	require.NotNil(t, v)
	assert.Equal(t, 1, v.Wins)
	*v.Chosen = -1
	assert.Equal(t, q.correct, h.DuelInsight.Chosen)
}

func TestInvalidCultivationCannotSpendInsightOrSparAttempt(t *testing.T) {
	choice := 0
	for _, a := range []HeroAction{
		{Type: "duel_insight_answer", UserID: 1, Choice: &choice, ExpectedDay: "1970-01-01"},
		{Type: "spar_bounty", UserID: 1, Moves: []int{0, 1, 2}, ExpectedDay: "1970-01-01"},
	} {
		t.Run(a.Type, func(t *testing.T) {
			sv := newHearthSave(t, 100)
			sv.Hero.Exp = math.NaN()
			before := sv.Sect.Res
			_, err := sv.HeroApply(a, 101, a.ExpectedDay, 0)
			require.Error(t, err)
			assert.Equal(t, int64(100), sv.Hero.Last)
			assert.Equal(t, before, sv.Sect.Res)
			assert.Nil(t, sv.Hero.DuelInsight)
			assert.Nil(t, sv.Hero.SparBountyResult)
		})
	}
}
