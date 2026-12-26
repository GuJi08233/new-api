package wendao

import (
	"math"
	"strconv"
	"strings"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/pkg/doufa"
	"github.com/QuantumNous/new-api/pkg/dungeon"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const drillStart = int64(1704067200)
const drillDay = "2024-01-01"

func drillSave(t *testing.T) *Save {
	t.Helper()
	s := newHeroSave(t, dungeon.ClassWarrior)
	s.Hero.Last = drillStart
	s.Sect.Res = Cost{}
	return s
}

func drillTurn(s *Save, id string, combo ArenaDrillCombo, settle bool) (*ArenaDrillView, error) {
	return s.ApplyArenaDrill(ArenaDrillAction{RequestID: id, ExpectedDay: drillDay, Combo: combo, Settle: settle}, 7, drillStart, drillDay, "2023-12-31")
}

// 只按公开的 (正克数, 错位数) 分组，不使用种子、位置提示或金人招式。
func drillBuckets(choices []ArenaDrillCombo, guess ArenaDrillCombo) map[ArenaDrillProbe][]ArenaDrillCombo {
	buckets := make(map[ArenaDrillProbe][]ArenaDrillCombo)
	for _, answer := range choices {
		clue := guess.probe(answer)
		buckets[clue] = append(buckets[clue], answer)
	}
	return buckets
}

func TestArenaDrillOptimalTwoProbes(t *testing.T) {
	assert.Equal(t, []int{1, 3, 0, 2}, []int{counterOf(0), counterOf(1), counterOf(2), counterOf(3)})
	var answers []ArenaDrillCombo
	for seed := 1; seed <= 24; seed++ {
		enemy := arenaDrillEnemy(uint64(seed))
		require.True(t, enemy.valid())
		require.NotContains(t, answers, enemy.counters())
		answers = append(answers, enemy.counters())
	}
	// 穷举首招。每个首招反馈下选择能划分出最多非空组的第二招，同分取首个。
	// 末次每组最多猜中一个答案，取该组首个即能达到这个上界。
	for _, first := range answers {
		wins, total := 0, 0
		for _, remaining := range drillBuckets(answers, first) {
			var best map[ArenaDrillProbe][]ArenaDrillCombo
			for _, next := range answers {
				if next == first {
					continue
				}
				if groups := drillBuckets(remaining, next); len(groups) > len(best) {
					best = groups
				}
			}
			for _, group := range best {
				for _, answer := range group {
					total++
					if group[0].probe(answer).Exact == 3 {
						wins++
					}
				}
			}
		}
		assert.Equal(t, 24, total)
		assert.Equal(t, 18, wins, "first %v", first)
	}
}

func TestArenaDrillSchemaAndClues(t *testing.T) {
	s, err := ParseSave(`{"schema":23,"sect":{"version":1},"hero":{"class":"warrior","layer":1}}`)
	require.NoError(t, err)
	s.Hero.Last = drillStart
	before, err := s.Encode()
	require.NoError(t, err)
	require.NotContains(t, before, "arena_drill")
	open := s.ArenaDrillView(7, drillStart)
	require.NotNil(t, open)
	assert.Equal(t, open, s.ArenaDrillView(7, drillStart+86399))
	after, err := s.Encode()
	require.NoError(t, err)
	assert.Equal(t, before, after)
	enemy := arenaDrillEnemy(arenaDrillSeed(7, drillDay))
	a := enemy.counters()
	swap := ArenaDrillCombo{a[0], a[2], a[1]}
	first, err := drillTurn(s, "a", swap, false)
	require.NoError(t, err)
	assert.Equal(t, []ArenaDrillProbe{{Combo: swap, Exact: 1, Misplaced: 2}}, first.Probes)
	raw, err := s.Encode()
	require.NoError(t, err)
	s, err = ParseSave(raw)
	require.NoError(t, err)
	assert.Equal(t, 23, s.Schema)
	assert.Equal(t, first, s.ArenaDrillView(7, drillStart))
	second, err := drillTurn(s, "b", a, false)
	require.NoError(t, err)
	assert.Equal(t, ArenaDrillProbe{Combo: a, Exact: 3}, second.Probes[1])
	assert.False(t, second.Done)
	assert.Nil(t, second.Enemy)
	assert.Nil(t, second.Counters)
	assert.Nil(t, second.Reward)
	assert.Zero(t, s.Sect.Res.Stone)
	assert.Zero(t, s.Hero.Essence)
	assert.Zero(t, s.Hero.Exp)
	done, err := drillTurn(s, "c", a, true)
	require.NoError(t, err)
	assert.Equal(t, &enemy, done.Enemy)
	assert.Equal(t, &a, done.Counters)
	assert.Equal(t, "perfect", done.Grade)
	assert.Equal(t, 68, s.Sect.Res.Stone)
	assert.Equal(t, 9, s.Hero.Essence)
	assert.Equal(t, 50.0, s.Hero.Exp)
	replayed, err := drillTurn(s, "a", swap, false)
	require.ErrorIs(t, err, ErrReplayed)
	assert.Equal(t, first, replayed)
	_, err = drillTurn(s, "d", a, true)
	assert.ErrorIs(t, err, ErrStaleState)
}

func TestArenaDrillPayoutAndCapacity(t *testing.T) {
	a := arenaDrillEnemy(arenaDrillSeed(7, drillDay)).counters()
	missing := 6 - a[0] - a[1] - a[2]
	for _, tc := range []struct {
		combo            ArenaDrillCombo
		exact, misplaced int
		grade            string
		reward           ArenaDrillReward
	}{
		{ArenaDrillCombo{a[2], a[0], missing}, 0, 2, "practice", ArenaDrillReward{20, 2, 10}},
		{ArenaDrillCombo{a[0], a[2], a[1]}, 1, 2, "practice", ArenaDrillReward{20, 2, 10}},
		{ArenaDrillCombo{missing, a[1], a[2]}, 2, 0, "break", ArenaDrillReward{44, 5, 30}},
		{a, 3, 0, "perfect", ArenaDrillReward{68, 9, 50}},
	} {
		s := drillSave(t)
		done, err := drillTurn(s, "win", tc.combo, true)
		require.NoError(t, err)
		assert.Empty(t, done.Probes)
		assert.Equal(t, &ArenaDrillProbe{tc.combo, tc.exact, tc.misplaced}, done.Final)
		assert.Equal(t, tc.grade, done.Grade)
		assert.Equal(t, &tc.reward, done.Reward)
		assert.Equal(t, tc.reward, ArenaDrillReward{s.Sect.Res.Stone, s.Hero.Essence, s.Hero.Exp})
		for _, settle := range []bool{false, true} {
			for _, stoneFull := range []bool{false, true} {
				blocked := drillSave(t)
				if stoneFull {
					blocked.Sect.Res.Stone = math.MaxInt - 67
				} else {
					blocked.Hero.Essence = math.MaxInt - 8
				}
				require.True(t, blocked.ArenaDrillView(7, drillStart).Full)
				_, err := drillTurn(blocked, "full", tc.combo, settle)
				assert.ErrorIs(t, err, ErrItemLimit)
				assert.Nil(t, blocked.ArenaDrill)
			}
		}
	}
	s := drillSave(t)
	s.Hero.Layer = MaxLayer
	s.Hero.Exp = ExpNeed(0, MaxLayer) - 0.5
	s.Sect.Res.Stone, s.Hero.Essence = math.MaxInt-68, math.MaxInt-9
	_, err := drillTurn(s, "look", a, false)
	require.NoError(t, err)
	done, err := drillTurn(s, "end", a, true)
	require.NoError(t, err)
	assert.Equal(t, &ArenaDrillReward{68, 9, 0.5}, done.Reward)
	assert.True(t, s.Hero.Bottleneck())
	assert.Equal(t, math.MaxInt, s.Hero.Essence)
	assert.Equal(t, math.MaxInt, s.Sect.Res.Stone)
}

func TestArenaDrillEvictionReplayAndRollover(t *testing.T) {
	s := drillSave(t)
	a := ArenaDrillCombo{0, 1, 2}
	open, err := drillTurn(s, "probe", a, false)
	require.NoError(t, err)
	done, err := drillTurn(s, "settle", a, true)
	require.NoError(t, err)
	for i := range ReceiptKeep {
		require.NoError(t, s.Admit(strconv.Itoa(i), "other", drillStart))
	}
	assert.Nil(t, s.Receipt("probe"))
	assert.Equal(t, done, s.ArenaDrillView(7, drillStart))
	require.ErrorIs(t, s.Admit("settle", "other", drillStart+86401), ErrRequestReused)
	second := ArenaDrillAction{ExpectedDay: "2024-01-02", RequestID: "new", Combo: a}
	today, err := s.ApplyArenaDrill(second, 7, drillStart+86401, second.ExpectedDay, drillDay)
	require.NoError(t, err)
	require.False(t, today.Done)
	for _, tc := range []struct {
		id     string
		settle bool
		want   *ArenaDrillView
	}{{"probe", false, open}, {"settle", true, done}} {
		history, err := s.ApplyArenaDrill(ArenaDrillAction{ExpectedDay: drillDay, RequestID: tc.id, Combo: a, Settle: tc.settle}, 7, drillStart+86402, second.ExpectedDay, drillDay)
		require.ErrorIs(t, err, ErrReplayed)
		assert.Equal(t, tc.want, history)
	}
	assert.Equal(t, today, s.ArenaDrillView(7, drillStart+86402))
	assert.Nil(t, s.ArenaDrillView(7, drillStart))
	assert.Equal(t, done.Reward.Stone, s.Sect.Res.Stone)
	// 旧收据的种子损坏，拒绝伪造的探测反馈，但不锁住新盘。
	s.archivedReceipt("probe").ArenaDrill.Seed++
	history, err := s.ApplyArenaDrill(ArenaDrillAction{ExpectedDay: drillDay, RequestID: "probe", Combo: a}, 7, drillStart+86402, second.ExpectedDay, drillDay)
	require.ErrorIs(t, err, ErrStaleState)
	assert.Nil(t, history)
	assert.Equal(t, today, s.ArenaDrillView(7, drillStart+86402))
	require.NoError(t, s.Admit("cleanup", "other", drillStart+2*86400))
	assert.Empty(t, s.ArenaDrillArchive)
}

func TestArenaDrillRejectDamagedProgress(t *testing.T) {
	a := ArenaDrillCombo{0, 1, 2}
	for name, damage := range map[string]func(*Save){
		"missing state": func(s *Save) { s.ArenaDrill = nil },
		"lost step":     func(s *Save) { s.Receipts = nil },
		"forged ending": func(s *Save) { s.ArenaDrill.Reward = &ArenaDrillReward{20, 2, 10} },
		"swapped":       func(s *Save) { s.ArenaDrill.Moves[0].Combo = ArenaDrillCombo{2, 1, 0} },
		"seed":          func(s *Save) { s.ArenaDrill.Seed++ },
		"foreign event": func(s *Save) { s.Receipt("probe").ArenaDrillEvents = []Ev{{K: "res", S: "stone", N: 5}} },
		"future":        func(s *Save) { s.Seen = drillStart + 1 },
		"negative":      func(s *Save) { s.Hero.Essence = -1 },
	} {
		t.Run(name, func(t *testing.T) {
			s := drillSave(t)
			_, err := drillTurn(s, "probe", a, false)
			require.NoError(t, err)
			damage(s)
			assert.Nil(t, s.ArenaDrillView(7, drillStart))
			_, err = drillTurn(s, "settle", a, true)
			assert.ErrorIs(t, err, ErrStaleState)
			assert.Zero(t, s.Sect.Res.Stone)
		})
	}
	s := drillSave(t)
	_, err := drillTurn(s, "ok", a, true)
	require.NoError(t, err)
	body, err := common.Marshal(s)
	require.NoError(t, err)
	for _, bad := range []string{"[0,1]", "[0,1,2,3]", "[null,1,2]", "[-0,1,2]"} {
		_, err := ParseSave(strings.Replace(string(body), `"combo":[0,1,2]`, `"combo":`+bad, 1))
		assert.ErrorIs(t, err, ErrStaleState)
	}
}

func TestArenaDrillBottleneckRequiresExplicitExp(t *testing.T) {
	s := drillSave(t)
	s.Hero.Layer = MaxLayer
	s.Hero.Exp = ExpNeed(s.Hero.Realm, MaxLayer)
	done, err := drillTurn(s, "finish", ArenaDrillCombo{1, 2, 3}, true)
	require.NoError(t, err)
	assert.Zero(t, done.Reward.Exp)
	raw, err := s.Encode()
	require.NoError(t, err)
	restored, err := ParseSave(raw)
	require.NoError(t, err)
	assert.Equal(t, done, restored.ArenaDrillView(7, drillStart))
	for _, replacement := range []string{"", `,"exp":null`} {
		bad := strings.ReplaceAll(raw, `,"exp":0}`, replacement+"}")
		_, err := ParseSave(bad)
		assert.ErrorIs(t, err, ErrStaleState)
	}
}

func TestArenaDrillArchiveIntegrity(t *testing.T) {
	a := ArenaDrillCombo{0, 1, 2}
	s := drillSave(t)
	done, err := drillTurn(s, "finish", a, true)
	require.NoError(t, err)
	for i := range ReceiptKeep {
		require.NoError(t, s.Admit(strconv.Itoa(i), "other", drillStart))
	}
	require.Nil(t, s.Receipt("finish"))
	raw, err := s.Encode()
	require.NoError(t, err)
	for name, damage := range map[string]func(*Save, *Receipt){
		"lost reward": func(_ *Save, r *Receipt) { r.ArenaDrill.Reward = nil },
		"lost events": func(_ *Save, r *Receipt) { r.ArenaDrillEvents = nil },
		"extra payout": func(_ *Save, r *Receipt) {
			r.ArenaDrillEvents = append(r.ArenaDrillEvents, Ev{K: "res", S: "stone", N: 1})
		},
		"reopened": func(s *Save, r *Receipt) {
			s.ArenaDrill.Reward, r.ArenaDrill.Reward, r.ArenaDrillEvents = nil, nil, nil
		},
		"edited actual gains": func(s *Save, r *Receipt) {
			s.ArenaDrill.Reward.Exp, r.ArenaDrill.Reward.Exp = 0, 0
			r.ArenaDrillEvents = r.ArenaDrillEvents[:len(r.ArenaDrillEvents)-1]
		},
		"double receipt": func(s *Save, r *Receipt) { s.Receipts = append(s.Receipts, *r) },
		"request id also used elsewhere": func(s *Save, r *Receipt) {
			s.Receipts = append(s.Receipts, Receipt{Id: r.Id, At: r.At, Sum: "other"})
		},
		"future archive": func(s *Save, r *Receipt) {
			s.ArenaDrill = nil
			r.At += 86400
			r.ArenaDrill.Day = "2024-01-02"
		},
	} {
		t.Run(name, func(t *testing.T) {
			copy, err := ParseSave(raw)
			require.NoError(t, err)
			damage(copy, copy.archivedReceipt("finish"))
			assert.Nil(t, copy.ArenaDrillView(7, drillStart))
			got, err := drillTurn(copy, "again", a, true)
			assert.ErrorIs(t, err, ErrStaleState)
			assert.Nil(t, got)
			assert.Equal(t, done.Reward.Stone, copy.Sect.Res.Stone)
		})
	}
}

func TestArenaDrillSingleStepReplayAfterRollover(t *testing.T) {
	originalSecret := common.CryptoSecret
	t.Cleanup(func() { common.CryptoSecret = originalSecret })
	a := ArenaDrillAction{RequestID: "only", ExpectedDay: drillDay, Combo: ArenaDrillCombo{0, 1, 2}, Settle: true}
	var (
		s    *Save
		done *ArenaDrillView
		err  error
		user int
	)
	// 满分档在 24 种排列里只有唯一一组敌招，换用户 ID 重抽直到出现存在同档异招的样本，避免 1/24 偶发失败。
	for u := 7; u < 7+64; u++ {
		s = drillSave(t)
		done, err = s.ApplyArenaDrill(a, u, drillStart, drillDay, "2023-12-31")
		require.NoError(t, err)
		if a.Combo.probe(done.Enemy.counters()).Exact < 3 {
			user = u
			break
		}
	}
	require.NotZero(t, user)
	require.Less(t, a.Combo.probe(done.Enemy.counters()).Exact, 3)
	common.CryptoSecret = "drill-rotated"
	assert.Equal(t, done, s.ArenaDrillView(user, drillStart))
	assert.Nil(t, s.ArenaDrillView(user+1, drillStart))
	const tomorrow = "2024-01-02"
	now := drillStart + 2*86400 - 1
	today, err := s.ApplyArenaDrill(ArenaDrillAction{RequestID: "today", ExpectedDay: tomorrow, Combo: a.Combo}, user, now, tomorrow, drillDay)
	require.NoError(t, err)
	got, err := s.ApplyArenaDrill(a, user, now, tomorrow, drillDay)
	require.ErrorIs(t, err, ErrReplayed)
	assert.Equal(t, done, got)
	// 仅有一张旧收据时，换成同档次的另一组金人招式也不能改写昨日战报。
	r := s.archivedReceipt(a.RequestID)
	require.NotNil(t, r)
	for seed := uint64(1); seed <= 24; seed++ {
		enemy := arenaDrillEnemy(seed)
		grade, _ := arenaDrillPayout(a.Combo.probe(enemy.counters()).Exact)
		if grade == done.Grade && enemy != *done.Enemy {
			r.ArenaDrill.Seed = seed
			break
		}
	}
	require.NotEqual(t, *done.Enemy, arenaDrillEnemy(r.ArenaDrill.Seed))
	got, err = s.ApplyArenaDrill(a, user, now, tomorrow, drillDay)
	assert.ErrorIs(t, err, ErrStaleState)
	assert.Nil(t, got)
	assert.Equal(t, today, s.ArenaDrillView(user, now))
}

func TestArenaDrillCapacityAfterProbe(t *testing.T) {
	s := drillSave(t)
	a := ArenaDrillCombo{0, 1, 2}
	first, err := drillTurn(s, "first", a, false)
	require.NoError(t, err)
	s.Sect.Res.Stone = math.MaxInt - 67
	for _, settle := range []bool{false, true} {
		for seed := 1; seed <= 24; seed++ {
			combo := arenaDrillEnemy(uint64(seed))
			got, err := drillTurn(s, "try", combo, settle)
			require.ErrorIs(t, err, ErrItemLimit)
			assert.Nil(t, got)
			assert.Nil(t, s.Receipt("try"))
		}
	}
	got, err := drillTurn(s, "first", a, false)
	require.ErrorIs(t, err, ErrReplayed)
	assert.Equal(t, first, got)
	assert.Zero(t, s.Hero.Essence)
	assert.Equal(t, math.MaxInt-67, s.Sect.Res.Stone)
}

func TestArenaDrillRiftIsolation(t *testing.T) {
	s := drillSave(t)
	s.Hero.Exp = ExpNeed(s.Hero.Realm, s.Hero.Layer) - 1
	raw, err := s.Encode()
	require.NoError(t, err)
	control, err := ParseSave(raw)
	require.NoError(t, err)
	combo := arenaDrillEnemy(arenaDrillSeed(7, drillDay)).counters()
	_, err = drillTurn(s, "look", combo, false)
	require.NoError(t, err)
	_, err = drillTurn(s, "finish", combo, true)
	require.NoError(t, err)
	require.Greater(t, s.Hero.Layer, control.Hero.Layer)
	before, err := doufa.NewRun(7, control.Hero.Class, control.Rift.Talents)
	require.NoError(t, err)
	after, err := doufa.NewRun(7, s.Hero.Class, s.Rift.Talents)
	require.NoError(t, err)
	assert.Equal(t, before.Mods(), after.Mods())
	assert.Equal(t, before.MaxHP(), after.MaxHP())
	before.Floor, before.Cleared = 3, 9
	after.Floor, after.Cleared = 3, 9
	assert.Equal(t, control.Rift.Settle(before), s.Rift.Settle(after))
	assert.Equal(t, control.GrantRiftLoot(before, drillDay), s.GrantRiftLoot(after, drillDay))
	assert.Equal(t, control.Rift, s.Rift)
	assert.Equal(t, control.AbyssLoot, s.AbyssLoot)
}
