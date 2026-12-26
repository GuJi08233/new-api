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

const flowEpoch = int64(1704067200)

func flowFixture(t *testing.T) *Save {
	t.Helper()
	s, err := ParseSave(`{"schema":23,"sect":{"version":1},"hero":{"class":"warrior","layer":1}}`)
	require.NoError(t, err)
	s.Hero.Last = flowEpoch
	s.Sect.Res = Cost{}
	return s
}

func submitFlow(s *Save, a MeridianFlowAction, now int64) (*MeridianFlowView, []Ev, error) {
	at := time.Unix(now, 0).UTC()
	return s.SettleMeridianFlow(a, 7, now, at.Format(time.DateOnly), at.AddDate(0, 0, -1).Format(time.DateOnly))
}

// 独立用星图邻接矩阵核分，不使用出题器的边表、路线或判分函数。矩阵内为通道号加一。
func replayFlow(v *MeridianFlowView, path []int) (int, int) {
	channels := [8][8]int{
		{0, 5, 3, 4, 0, 0, 12, 14},
		{5, 0, 1, 2, 7, 9, 0, 0},
		{3, 1, 0, 6, 8, 0, 11, 0},
		{4, 2, 6, 0, 0, 10, 0, 13},
		{0, 7, 8}, {0, 9, 0, 10}, {12, 0, 11}, {14, 0, 0, 13},
	}
	if len(path) != 8 || path[0] != v.Start {
		return 0, 0
	}
	score, hits := 0, 0
	for i, node := range path {
		if node < 0 || node > 7 || slices.Contains(path[:i], node) {
			return 0, 0
		}
		if i == 0 {
			continue
		}
		edge := channels[path[i-1]][node] - 1
		if edge < 0 {
			return 0, 0
		}
		score += v.Weights[edge]
		if slices.Contains(v.Resonance[:], edge) {
			hits++
			score += v.Bonus
		}
	}
	return score, hits
}

func allFlowPaths(t *testing.T) [8][][]int {
	t.Helper()
	var paths, accepted [8][][]int
	nodes := []int{0, 1, 2, 3, 4, 5, 6, 7}
	v := &MeridianFlowView{Weights: [14]int{1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1}}
	var permute func(int)
	permute = func(i int) {
		if i == len(nodes) {
			v.Start = nodes[0]
			score, _ := replayFlow(v, nodes)
			a := MeridianFlowAction{ExpectedDay: "2024-01-01", RequestID: "path", Path: nodes}
			if a.Valid() {
				accepted[v.Start] = append(accepted[v.Start], slices.Clone(nodes))
			}
			if score == 7 {
				paths[v.Start] = append(paths[v.Start], slices.Clone(nodes))
			}
			return
		}
		for j := i; j < len(nodes); j++ {
			nodes[i], nodes[j] = nodes[j], nodes[i]
			permute(i + 1)
			nodes[i], nodes[j] = nodes[j], nodes[i]
		}
	}
	permute(0)
	for start, count := range []int{2, 2, 2, 2, 8, 8, 8, 8} {
		require.Len(t, paths[start], count)
		require.Equal(t, paths[start], accepted[start])
	}
	return paths
}

func TestMeridianFlowThousandDays(t *testing.T) {
	paths := allFlowPaths(t)
	saves := []*Save{flowFixture(t), flowFixture(t), flowFixture(t)}
	before, err := saves[0].Encode()
	require.NoError(t, err)
	require.NotContains(t, before, "meridian_flow")
	require.Contains(t, before, `"schema":23`)
	starts := map[int]bool{}
	ties := 0
	for i := range 1000 {
		now := flowEpoch + int64(i)*86400
		v := saves[2].MeridianFlowView(7, now)
		require.NotNil(t, v)
		require.Equal(t, v, saves[2].MeridianFlowView(7, now+86399))
		require.False(t, v.Done)
		require.Zero(t, v.MinScore)
		require.Empty(t, v.ReferencePath)
		require.Empty(t, v.Path)
		require.Contains(t, []int{4, 5, 6, 7}, v.Start)
		starts[v.Start] = true
		for _, w := range v.Weights {
			require.True(t, w >= 1 && w <= 6)
		}
		require.Equal(t, 3, v.Bonus)
		require.NotEqual(t, v.Resonance[0], v.Resonance[1])
		scores := map[int][][]int{}
		maxHits := 0
		for _, path := range paths[v.Start] {
			score, hits := replayFlow(v, path)
			scores[score] = append(scores[score], path)
			maxHits = max(maxHits, hits)
		}
		require.Equal(t, 2, maxHits)
		var ranks []int
		for score := range scores {
			ranks = append(ranks, score)
		}
		slices.Sort(ranks)
		require.GreaterOrEqual(t, len(ranks), 3, v.Day)
		require.Equal(t, ranks[len(ranks)-1], v.BestScore)
		require.Equal(t, ranks[len(ranks)/2], v.GoodScore)
		for tier, score := range []int{ranks[0], v.GoodScore, v.BestScore} {
			path := scores[score][0]
			a := MeridianFlowAction{ExpectedDay: v.Day, RequestID: v.Day, Path: path}
			stock := saves[tier].Sect.Res
			done, _, err := submitFlow(saves[tier], a, now)
			require.NoError(t, err, v.Day)
			require.Equal(t, []string{"plain", "fine", "supreme"}[tier], done.Grade)
			require.Equal(t, score, done.Score)
			require.Equal(t, ranks[0], done.MinScore)
			require.Equal(t, path, done.Path)
			require.Equal(t, []Cost{{Stone: 18, Ore: 5}, {Stone: 36, Ore: 10}, {Stone: 60, Ore: 18}}[tier], *done.Reward)
			stock.Stone += done.Reward.Stone
			stock.Ore += done.Reward.Ore
			require.Equal(t, stock, saves[tier].Sect.Res)
			best, _ := replayFlow(v, done.ReferencePath)
			require.Equal(t, v.BestScore, best, v.Day)
			if tier < 2 {
				require.Zero(t, done.Solves)
				continue
			}
			require.Equal(t, i+1, done.Solves)
			for j, at := range []int{1, 3, 7, 15} {
				require.Equal(t, ArrayMilestone{At: at, Lit: i+1 >= at}, done.Milestones[j])
			}
			if len(scores[score]) > 1 {
				ties++
				for _, alt := range scores[score] {
					if slices.Equal(alt, done.ReferencePath) {
						continue
					}
					a.Path = alt
					other, _, err := submitFlow(flowFixture(t), a, now)
					require.NoError(t, err)
					require.Equal(t, "supreme", other.Grade)
					require.NotEqual(t, other.Path, other.ReferencePath)
				}
			}
		}
	}
	assert.Len(t, starts, 4)
	assert.Positive(t, ties)
}

func TestMeridianFlowFallback(t *testing.T) {
	paths := allFlowPaths(t)
	// 共鸣边 1+3，其他边 4，制造全盘同分。穷举起点和共鸣组合，独立验证兜底出题。
	for start := 4; start < 8; start++ {
		for a := range 14 {
			for b := a + 1; b < 14; b++ {
				board := &flowBoard{}
				board.Start, board.Bonus, board.Resonance = start, 3, [2]int{a, b}
				for i := range board.Weights {
					board.Weights[i] = 4
				}
				board.Weights[a], board.Weights[b] = 1, 1
				require.True(t, board.ensureGrades())
				var scores []int
				for _, path := range paths[start] {
					score, _ := replayFlow(&board.MeridianFlowView, path)
					scores = append(scores, score)
				}
				require.Equal(t, slices.Min(scores), board.minScore)
				require.Equal(t, slices.Max(scores), board.BestScore)
				require.Contains(t, scores, board.GoodScore)
				require.Less(t, board.minScore, board.GoodScore)
				require.Less(t, board.GoodScore, board.BestScore)
			}
		}
	}
}

func TestMeridianFlowCapacityAndInvalidPaths(t *testing.T) {
	s := flowFixture(t)
	v := s.MeridianFlowView(7, flowEpoch)
	paths := allFlowPaths(t)
	a := MeridianFlowAction{ExpectedDay: v.Day, RequestID: "again"}
	valid := paths[v.Start][0]
	for _, path := range [][]int{nil, {1, 2}, valid[:7], append(slices.Clone(valid), v.Start),
		{4, 1, 5, 3, 7, 0, 2, 2}, {4, 1, 5, 3, 7, 0, 2, 8}, {4, 5, 1, 3, 2, 0, 6, 7},
		paths[0][0], paths[v.Start^1][0]} {
		a.Path = path
		_, _, err := submitFlow(s, a, flowEpoch)
		require.ErrorIs(t, err, ErrAction)
	}
	for i := range valid {
		for _, node := range []int{-1, 8, math.MaxInt, valid[(i+1)%8]} {
			a.Path = slices.Clone(valid)
			a.Path[i] = node
			_, _, err := submitFlow(s, a, flowEpoch)
			require.ErrorIs(t, err, ErrAction)
		}
	}
	require.Empty(t, s.Receipts)
	a.Path = paths[v.Start][0]
	for _, day := range []string{"2023-12-31", "2024-01-02"} {
		a.ExpectedDay = day
		_, _, err := submitFlow(s, a, flowEpoch)
		require.ErrorIs(t, err, ErrStaleState)
	}
	a.ExpectedDay = v.Day
	s.Hero.Battle = &HeroBattle{}
	_, _, err := submitFlow(s, a, flowEpoch)
	require.ErrorIs(t, err, ErrUnavailable)
	s.Hero.Battle = nil
	// 满仓失败也不能顺手清掉无关的过期请求。
	require.NoError(t, s.Admit("other", "generic", flowEpoch-2*86400))
	for _, stock := range []Cost{{Stone: math.MaxInt - 59}, {Ore: math.MaxInt - 17}, {Stone: math.MaxInt, Ore: math.MaxInt}} {
		s.Sect.Res = stock
		before, err := s.Encode()
		require.NoError(t, err)
		for _, path := range paths[v.Start] {
			a.Path = path
			_, _, err = submitFlow(s, a, flowEpoch)
			require.ErrorIs(t, err, ErrItemLimit)
			require.Nil(t, s.Receipt("again"))
		}
		after, err := s.Encode()
		require.NoError(t, err)
		assert.Equal(t, before, after)
	}
	s.Sect.Res = Cost{Stone: math.MaxInt - 60, Ore: math.MaxInt - 18}
	for _, path := range paths[v.Start] {
		if score, _ := replayFlow(v, path); score == v.BestScore {
			a.Path = path
			break
		}
	}
	result, events, err := submitFlow(s, a, flowEpoch)
	require.NoError(t, err)
	assert.Equal(t, Cost{Stone: math.MaxInt, Ore: math.MaxInt}, s.Sect.Res)
	assert.Equal(t, []Ev{{K: "res", S: "stone", N: 60}, {K: "res", S: "ore", N: 18}, {K: "hero_meridian_flow", S: "supreme", N: v.BestScore}}, events)
	result.Path[0], events[0].N = 0, 0
	retry, replayed, err := submitFlow(s, a, flowEpoch)
	require.ErrorIs(t, err, ErrReplayed)
	assert.Equal(t, v.Start, retry.Path[0])
	assert.Equal(t, 60, replayed[0].N)
}

func TestMeridianFlowAuthenticatedArchive(t *testing.T) {
	s := flowFixture(t)
	v := s.MeridianFlowView(7, flowEpoch)
	paths := allFlowPaths(t)
	a := MeridianFlowAction{v.Day, paths[v.Start][0], "old"}
	done, events, err := submitFlow(s, a, flowEpoch)
	require.NoError(t, err)
	assert.Nil(t, s.MeridianFlowView(8, flowEpoch))
	for i := range ReceiptKeep {
		require.NoError(t, s.Admit(strconv.Itoa(i), "generic", flowEpoch))
	}
	require.Nil(t, s.Receipt("old"))
	require.Len(t, s.MeridianFlowArchive, 1)
	raw, err := s.Encode()
	require.NoError(t, err)
	for name, change := range map[string]func(*Save){
		"time ahead": func(s *Save) { s.MeridianFlowArchive[0].At++ },
		"future day with expired timestamp": func(s *Save) {
			s.MeridianFlowArchive[0].At -= 172800
			s.MeridianFlowArchive[0].MeridianFlow.Day = "2024-01-02"
		},
		"missing state":    func(s *Save) { s.MeridianFlow = nil },
		"missing archive":  func(s *Save) { s.MeridianFlowArchive = nil },
		"missing snapshot": func(s *Save) { s.MeridianFlowArchive[0].MeridianFlow = nil },
		"duplicate":        func(s *Save) { s.Receipts = append(s.Receipts, s.MeridianFlowArchive[0]) },
		"foreign archive": func(s *Save) {
			s.ForgeTemperArchive = s.MeridianFlowArchive
			s.MeridianFlowArchive = nil
		},
		"hidden settlement": func(s *Save) {
			s.ForgeTemperArchive = s.MeridianFlowArchive
			s.MeridianFlowArchive, s.MeridianFlow = nil, nil
		},
		"future foreign copy": func(s *Save) {
			s.ForgeTemperArchive = slices.Clone(s.MeridianFlowArchive)
			s.ForgeTemperArchive[0].At += 86400
		},
		"receipt id":  func(s *Save) { s.MeridianFlowArchive[0].Id = "forged" },
		"progress id": func(s *Save) { s.MeridianFlow.RequestID = "forged" },
		"settled score": func(s *Save) {
			events := s.MeridianFlowArchive[0].MeridianFlowEvents
			events[len(events)-1].N++
		},
		"sum": func(s *Save) { s.MeridianFlowArchive[0].Sum = "bad" },
		"valid extra sync event": func(s *Save) {
			r := &s.MeridianFlowArchive[0]
			r.MeridianFlowEvents = append([]Ev{{K: "hero_bottleneck"}}, r.MeridianFlowEvents...)
		},
		"counter": func(s *Save) {
			s.MeridianFlow.Solves++
			s.MeridianFlowArchive[0].MeridianFlow.Solves++
		},
		"reward and events": func(s *Save) {
			r := &s.MeridianFlowArchive[0]
			s.MeridianFlow.Reward.Ore++
			r.MeridianFlow.Reward.Ore++
			r.MeridianFlowEvents[1].N++
		},
		"path": func(s *Save) {
			s.MeridianFlowArchive[0].MeridianFlow.Path = slices.Clone(paths[v.Start][1])
		},
		"proof swap": func(s *Save) { s.MeridianFlow.Proof = s.MeridianFlowArchive[0].MeridianFlow.Proof },
	} {
		t.Run(name, func(t *testing.T) {
			copy, err := ParseSave(raw)
			require.NoError(t, err)
			change(copy)
			assert.Nil(t, copy.MeridianFlowView(7, flowEpoch))
			result, evs, err := submitFlow(copy, a, flowEpoch)
			require.ErrorIs(t, err, ErrStaleState)
			assert.Nil(t, result)
			assert.Empty(t, evs)
		})
	}
	_, err = ParseSave(strings.Replace(raw, `"path":[`, `"path":[null,`, 1))
	require.ErrorIs(t, err, ErrStaleState)
	for _, bad := range []string{
		strings.TrimSuffix(raw, "}") + `,"meridian_flow":null}`,
		strings.TrimSuffix(raw, "}") + `,"meridian_flow_archive":[]}`,
		strings.TrimSuffix(raw, "}") + `,"Receipts":[]}`,
		strings.Replace(raw, `"meridian_flow_archive":[{`, `"meridian_flow_archive":[{"at":0,`, 1),
		strings.Replace(raw, `"meridian_flow_archive":[{`, `"meridian_flow_archive":[{"extra":"unsigned",`, 1),
		strings.Replace(raw, `"solves":`, `"solves":99,"solves":`, 1),
	} {
		require.NotEqual(t, raw, bad)
		_, err = ParseSave(bad)
		assert.ErrorIs(t, err, ErrStaleState)
	}
	for _, extra := range []string{`"n":600,`, `"unknown":1,`, `"win":null,`, `"v":-0,`} {
		bad := strings.Replace(raw, `"meridian_flow_events":[{`, `"meridian_flow_events":[{`+extra, 1)
		require.NotEqual(t, raw, bad)
		_, err = ParseSave(bad)
		assert.ErrorIs(t, err, ErrStaleState, extra)
	}
	s, err = ParseSave(raw)
	require.NoError(t, err)
	now := flowEpoch + 172799
	next := s.MeridianFlowView(7, now)
	require.NotNil(t, next)
	require.Empty(t, next.ReferencePath)
	_, _, err = submitFlow(s, MeridianFlowAction{next.Day, paths[next.Start][0], "new"}, now)
	require.NoError(t, err)
	replay, evs, err := submitFlow(s, a, now)
	require.ErrorIs(t, err, ErrReplayed)
	assert.Equal(t, done, replay)
	assert.Equal(t, events, evs)
	_, _, err = submitFlow(s, a, now+1)
	require.ErrorIs(t, err, ErrStaleState)
	require.NoError(t, s.Admit("old", "other", now+1))
	assert.Empty(t, s.MeridianFlowArchive)
}

func TestMeridianFlowPermanentProgressAfterExpiry(t *testing.T) {
	crypto, session := common.CryptoSecret, common.SessionSecret
	t.Cleanup(func() { common.CryptoSecret, common.SessionSecret = crypto, session })
	common.CryptoSecret, common.SessionSecret = "", "flow-test"
	s := flowFixture(t)
	v := s.MeridianFlowView(7, flowEpoch)
	a := MeridianFlowAction{v.Day, allFlowPaths(t)[v.Start][0], "expired"}
	_, _, err := submitFlow(s, a, flowEpoch)
	require.NoError(t, err)
	now := flowEpoch + 2*86400
	require.NoError(t, s.Admit("new", "other", now))
	require.Nil(t, s.Receipt("expired"))
	require.Empty(t, s.MeridianFlowArchive)
	require.NotNil(t, s.MeridianFlowView(7, now))
	common.SessionSecret = "changed"
	assert.Nil(t, s.MeridianFlowView(7, now))
	common.SessionSecret = "flow-test"
	s.MeridianFlow.Solves++
	assert.Nil(t, s.MeridianFlowView(7, now))
}

func TestMeridianFlowLegacySaveAndSyncEvents(t *testing.T) {
	// 没有贯脉字段的历史存档在结算时恰逢孵化，重放必须保留完整的原始事件。
	s, err := ParseSave(`{"schema":18,"sect":{},"hero":{"class":"mage","layer":1,"last":1704067200,
		"beasts":[{"id":2,"kind":"hu","aptitude":1,"hatch":1704067200}]},
		"receipts":[{"id":"legacy","sum":"existing","at":1704067199}]}`)
	require.NoError(t, err)
	v := s.MeridianFlowView(7, flowEpoch)
	require.NotNil(t, v)
	require.False(t, v.Done)
	a := MeridianFlowAction{v.Day, allFlowPaths(t)[v.Start][0], "flow"}
	done, events, err := submitFlow(s, a, flowEpoch)
	require.NoError(t, err)
	require.Len(t, events, 4)
	assert.Equal(t, Ev{K: "hero_beast_hatch", S: "hu", N: 2}, events[0])
	raw, err := s.Encode()
	require.NoError(t, err)
	for _, key := range []string{`"id":"flow"`, `"sum":"bogus"`, `"meridian_flow_events":[]`} {
		bad := strings.Replace(raw, `"id":"flow"`, key+`,"id":"flow"`, 1)
		require.NotEqual(t, raw, bad)
		_, err = ParseSave(bad)
		assert.ErrorIs(t, err, ErrStaleState)
	}
	s, err = ParseSave(raw)
	require.NoError(t, err)
	assert.Equal(t, 23, s.Schema)
	require.NotNil(t, s.Receipt("legacy"))
	assert.Equal(t, "existing", s.Receipt("legacy").Sum)
	replay, again, err := submitFlow(s, a, flowEpoch+1)
	require.ErrorIs(t, err, ErrReplayed)
	assert.Equal(t, done, replay)
	assert.Equal(t, events, again)
	s.Receipt(a.RequestID).MeridianFlowEvents[0].N++
	_, _, err = submitFlow(s, a, flowEpoch+1)
	require.ErrorIs(t, err, ErrStaleState)
}
