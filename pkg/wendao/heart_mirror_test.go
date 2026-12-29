package wendao

import (
	"math"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/pkg/dungeon"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func mirrorChoice(userID int, day string, step, choice int) HeroAction {
	return HeroAction{Type: "heart_mirror_choose", UserID: userID, ExpectedDay: day, Step: &step, Choice: &choice}
}

func TestHeartMirrorLegacySaveAndUTCRotation(t *testing.T) {
	sv, err := ParseSave(`{"schema":23,"hero":{"class":"warrior","layer":1},"sect":{"rng":{"s":20}}}`)
	require.NoError(t, err)
	const day = "2026-12-24"
	now := time.Date(2026, 12, 24, 0, 0, 0, 0, time.UTC).Unix()
	h := sv.Hero
	h.Last = now
	first := h.HeartMirrorView(1, now)
	raw, err := common.Marshal(first)
	require.NoError(t, err)
	assert.JSONEq(t, `{"day":"2026-12-24","step":0,"score":0,"scene":"doubt"}`, string(raw))
	assert.Equal(t, first, h.HeartMirrorView(1, now+86399))
	assert.Equal(t, "illusion", h.HeartMirrorView(3, now).Scene)
	encoded, err := sv.Encode()
	require.NoError(t, err)
	assert.Equal(t, 23, sv.Schema)
	assert.NotContains(t, encoded, `"heart_mirror"`)

	// 记账日比 UTC 慢一天，本地切日不应清掉第一境。
	_, err = sv.HeroApply(mirrorChoice(1, day, 0, 1), now, "2026-12-23", 0)
	require.NoError(t, err)
	h.RollDaily(day)
	assert.Equal(t, 1, h.HeartMirrorView(1, now+86399).Step)
	next := h.HeartMirrorView(1, now+86400)
	assert.Equal(t, &HeartMirrorView{Day: "2026-12-25", Scene: "illusion"}, next)
	assert.Equal(t, day, h.HeartMirror.Day)
	_, err = sv.HeroApply(mirrorChoice(1, next.Day, 0, 0), now+86400, day, 0)
	require.NoError(t, err)
	assert.Equal(t, []int{0}, h.HeartMirror.Choices)
	assert.Equal(t, 2, h.HeartMirrorView(1, now+86400).Score)
	_, err = sv.HeroApply(mirrorChoice(1, day, 0, 1), now, day, 0)
	assert.ErrorIs(t, err, ErrStaleState)
	assert.Equal(t, next.Day, h.HeartMirror.Day)
}

func TestHeartMirrorScoresAndSettlement(t *testing.T) {
	const day = "2026-12-25"
	now := time.Date(2026, 12, 25, 8, 0, 0, 0, time.UTC).Unix()
	for _, tc := range []struct {
		name            string
		choices, points [3]int
		gift            HeartMirrorGift
	}{
		{"three", [3]int{1, 0, 1}, [3]int{1, 1, 1}, HeartMirrorGift{"basic", 10, 12}},
		{"four", [3]int{0, 0, 1}, [3]int{2, 1, 1}, HeartMirrorGift{"basic", 10, 12}},
		{"five", [3]int{1, 1, 0}, [3]int{1, 2, 2}, HeartMirrorGift{"superior", 20, 24}},
		{"six", [3]int{0, 1, 0}, [3]int{2, 2, 2}, HeartMirrorGift{"superior", 20, 24}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			sv := newHeroSave(t, dungeon.ClassWarrior)
			sv.Hero.Last, sv.Sect.Res = now, Cost{Stone: 1}
			rng := sv.Sect.Rng
			score := 0
			for i, scene := range []string{"illusion", "wrath", "delusion"} {
				before := sv.Hero.HeartMirrorView(1, now)
				require.Equal(t, scene, before.Scene)
				assert.Equal(t, i, before.Step)
				assert.Len(t, before.Results, i)
				assert.Nil(t, before.Gift)
				assert.Equal(t, Cost{Stone: 1}, sv.Sect.Res)
				assert.Zero(t, sv.Hero.Exp)

				evs, err := sv.HeroApply(mirrorChoice(1, day, i, tc.choices[i]), now, day, 0)
				require.NoError(t, err)
				require.Len(t, evs, 1)
				encoded, err := sv.Encode()
				require.NoError(t, err)
				sv, err = ParseSave(encoded)
				require.NoError(t, err)
				v := sv.Hero.HeartMirrorView(1, now)
				require.Len(t, v.Results, i+1)
				score += tc.points[i]
				assert.Equal(t, score, v.Score)
				result := v.Results[i]
				comment := scene + ".ripple"
				if tc.points[i] == 2 {
					comment = scene + ".still"
				}
				assert.Equal(t, HeartMirrorResult{scene, []string{"clear", "temper"}[tc.choices[i]], tc.points[i], comment}, result)
				assert.Equal(t, comment, evs[0].S)
				assert.Equal(t, tc.points[i], evs[0].N)
				assert.Equal(t, score, evs[0].V)
			}
			done := sv.Hero.HeartMirrorView(1, now)
			assert.Equal(t, 3, done.Step)
			assert.Empty(t, done.Scene)
			assert.Equal(t, &tc.gift, done.Gift)
			assert.Equal(t, tc.gift.Exp, sv.Hero.Exp)
			assert.Equal(t, Cost{Stone: 1 + tc.gift.Stone}, sv.Sect.Res)
			assert.Equal(t, rng, sv.Sect.Rng)
			_, err := sv.HeroApply(mirrorChoice(1, day, 2, 1), now+1, day, 0)
			assert.ErrorIs(t, err, ErrStaleState)
			assert.Equal(t, tc.gift.Exp, sv.Hero.Exp)
			assert.Equal(t, 1+tc.gift.Stone, sv.Sect.Res.Stone)
			sv.Hero.Realm++
			assert.Equal(t, &tc.gift, sv.Hero.HeartMirrorView(1, now).Gift)
		})
	}
}

func TestHeartMirrorGiftAtCapacity(t *testing.T) {
	const day = "2026-12-25"
	now := time.Date(2026, 12, 25, 12, 0, 0, 0, time.UTC).Unix()
	sv := newHeroSave(t, dungeon.ClassWarrior)
	h := sv.Hero
	h.Last, h.Layer, h.Realm = now, MaxLayer, 2
	h.Exp = ExpNeed(h.Realm, h.Layer) - 0.5
	sv.Sect.Res.Stone = math.MaxInt - 3
	h.HeartMirror = &HeartMirrorState{Day: day, Choices: []int{0, 1}}
	evs, err := sv.HeroApply(mirrorChoice(1, day, 2, 0), now, day, 0)
	require.NoError(t, err)
	assert.True(t, h.Bottleneck())
	assert.Equal(t, math.MaxInt, sv.Sect.Res.Stone)
	assert.Equal(t, &HeartMirrorGift{"superior", 0.5, 3}, h.HeartMirrorView(1, now).Gift)
	assert.Contains(t, evs, Ev{K: "heart_mirror", S: "delusion.still", N: 2, V: 6, Exp: 0.5, Stone: 3})
}

func TestHeartMirrorRejectBeforeTick(t *testing.T) {
	const day = "2026-12-25"
	now := time.Date(2026, 12, 25, 1, 0, 0, 0, time.UTC).Unix()
	sv := newHeroSave(t, dungeon.ClassWarrior)
	sv.Hero.Last = now - 3600
	sv.Hero.HeartMirror = &HeartMirrorState{Day: day, Choices: []int{0}}
	before, err := sv.Encode()
	require.NoError(t, err)
	for _, tc := range []struct {
		action HeroAction
		want   error
	}{
		{mirrorChoice(1, day, -1, 0), ErrAction},
		{mirrorChoice(1, day, 3, 0), ErrAction},
		{mirrorChoice(1, day, 1, -1), ErrAction},
		{mirrorChoice(1, day, 1, 2), ErrAction},
		{mirrorChoice(1, day, 0, 0), ErrStaleState},
		{mirrorChoice(1, day, 2, 1), ErrStaleState},
		{mirrorChoice(1, "2026-12-24", 1, 1), ErrStaleState},
		{mirrorChoice(1, "2026-12-26", 1, 1), ErrStaleState},
	} {
		_, err = sv.HeroApply(tc.action, now, day, 0)
		assert.ErrorIs(t, err, tc.want)
	}
	after, err := sv.Encode()
	require.NoError(t, err)
	assert.Equal(t, before, after)
}

func TestHeartMirrorRejectPreviousUTCTrialAfterIdleSettlement(t *testing.T) {
	// UTC 换日时本地仍是 24 日。先由其他操作结算到 UTC 零点，慢节点再收到昨日的末境。
	const day = "2026-12-24"
	midnight := time.Date(2026, 12, 25, 0, 0, 0, 0, time.UTC).Unix()
	sv := newHeroSave(t, dungeon.ClassWarrior)
	sv.Hero.Last = midnight - 1
	sv.Hero.HeartMirror = &HeartMirrorState{Day: day, Choices: []int{0, 1}}
	sv.TickHero(midnight)
	before, err := sv.Encode()
	require.NoError(t, err)
	assert.Nil(t, sv.Hero.HeartMirrorView(1, midnight-1))
	_, err = sv.HeroApply(mirrorChoice(1, day, 2, 0), midnight-1, day, 0)
	require.ErrorIs(t, err, ErrStaleState)
	after, err := sv.Encode()
	require.NoError(t, err)
	assert.Equal(t, before, after)
	_, err = sv.HeroApply(mirrorChoice(1, "2026-12-25", 0, 1), midnight, day, 0)
	require.NoError(t, err)
	assert.Equal(t, []int{1}, sv.Hero.HeartMirror.Choices)
}

func TestHeartMirrorPartialDisclosureAndCorruptProgress(t *testing.T) {
	const day = "2026-12-25"
	now := time.Date(2026, 12, 25, 12, 0, 0, 0, time.UTC).Unix()
	sv := newHeroSave(t, dungeon.ClassWarrior)
	h := sv.Hero
	h.Last = now
	_, err := sv.HeroApply(mirrorChoice(2, day, 0, 0), now, day, 0)
	require.NoError(t, err)
	_, err = sv.HeroApply(mirrorChoice(2, day, 1, 1), now, day, 0)
	require.NoError(t, err)
	raw, err := common.Marshal(h.HeartMirrorView(2, now))
	require.NoError(t, err)
	assert.JSONEq(t, `{"day":"2026-12-25","step":2,"score":2,"scene":"greed","results":[
		{"scene":"pride","choice":"clear","points":1,"comment":"pride.ripple"},
		{"scene":"illusion","choice":"temper","points":1,"comment":"illusion.ripple"}
	]}`, string(raw))

	for _, state := range []HeartMirrorState{
		{Day: day, Choices: []int{0, 2}},
		{Day: day, Choices: []int{0, 1}, Gift: &HeartMirrorGift{Tier: "basic"}},
		{Day: day, Choices: []int{0, 1, 0}},
		{Day: day, Choices: []int{0, 1, 0, 1}},
	} {
		h.HeartMirror = &state
		assert.Nil(t, h.HeartMirrorView(2, now))
		before := sv.Sect.Res
		_, err = sv.HeroApply(mirrorChoice(2, day, 2, 0), now, day, 0)
		assert.ErrorIs(t, err, ErrStaleState)
		assert.Equal(t, before, sv.Sect.Res)
		assert.Zero(t, h.Exp)
	}
}

func TestWorldSameDayActivityRollback(t *testing.T) {
	sv := newHearthSave(t, 101)
	h, s := sv.Hero, sv.Sect
	assert.Nil(t, h.HeartMirrorView(1, 100))
	assert.Nil(t, h.DuelInsightView(1, 100))
	assert.Nil(t, h.CaveIncenseView(s, 100))
	assert.Nil(t, h.CurioBoxView(100))
	assert.Nil(t, s.AlchemyHearthView(1, 100))
	_, err := sv.prepareCurioBox(HeroAction{ExpectedDay: "1970-01-01", RequestId: "x"}, 100, "1970-01-01")
	assert.ErrorIs(t, err, ErrStaleState)
	h.Last = 100
	assert.Nil(t, h.ArrayTuningView(s, 1, 100))
}
