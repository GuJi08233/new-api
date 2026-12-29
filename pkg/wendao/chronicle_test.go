package wendao

import (
	"math"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestChronicleHerbalCodexBothChoicesAndFallback(t *testing.T) {
	// 选项一：留守丹室修复 -> 永久 +5 炼丹品质、+200 灵草、+1 聚气丹，且永不重复触发。
	s1 := NewSect(31, 0)
	d1 := s1.Disciples[0]
	d1.Realm, d1.Layer, d1.Exp = 0, MaxLayer, ExpNeed(0, MaxLayer)
	// 用固定成功路径触发筑基。
	s1.Pills[PillBreak] = 1
	d1.Talent = 5
	for seed := uint64(1); seed <= 50; seed++ {
		s1.Rng = Rng{S: seed}
		d1.Realm, d1.Layer, d1.Exp, d1.Injured = 0, MaxLayer, ExpNeed(0, MaxLayer), 0
		s1.PendingStory = nil
		_, err := s1.Apply(Action{Type: "breakthrough", Disciple: d1.Id, UsePill: true}, 0)
		require.NoError(t, err)
		if d1.Realm == 1 {
			break
		}
		s1.Pills[PillBreak] = 1
	}
	require.Equal(t, 1, d1.Realm)
	require.NotNil(t, s1.PendingStory)
	assert.Equal(t, StoryHerbalCodex, s1.PendingStory.Key)
	assert.Equal(t, d1.Id, s1.PendingStory.DiscipleId)

	// 无效选项被拒。
	_, err := s1.Apply(Action{Type: "resolve_chronicle", Option: "unknown"}, 0)
	require.ErrorIs(t, err, ErrAction)

	beforeHerb, beforeQi := s1.Res.Herb, s1.Pills[PillQi]
	evs, err := s1.Apply(Action{Type: "resolve_chronicle", Option: ChoiceHerbalRestore}, 100)
	require.NoError(t, err)
	assert.Nil(t, s1.PendingStory)
	assert.Equal(t, beforeHerb+200, s1.Res.Herb)
	assert.Equal(t, beforeQi+1, s1.Pills[PillQi])
	assert.Equal(t, 5, s1.ChronicleAlchemyBonus())
	assert.Equal(t, 1, countEvs(evs, "chronicle"))
	require.Len(t, s1.Chronicles, 1)
	assert.Equal(t, StoryHerbalCodex, s1.Chronicles[0].Key)
	assert.Equal(t, ChoiceHerbalRestore, s1.Chronicles[0].Choice)
	assert.Equal(t, int64(100), s1.Chronicles[0].At)

	// 再次同步不会重复触发残缺药典。
	_, err = s1.Apply(Action{Type: "sync"}, 200)
	require.NoError(t, err)
	assert.Nil(t, s1.PendingStory)

	// 选项二：无下院时也能顺利走山路完成「携师赴下院寻访故人」，获得 +2 朱果、+150 声望与 +1800 修为。
	s2 := NewSect(32, 0)
	d2 := s2.Disciples[0]
	d2.Realm, d2.Layer, d2.Exp = 1, 1, 0
	_, err = s2.Apply(Action{Type: "sync"}, 10)
	require.NoError(t, err)
	require.NotNil(t, s2.PendingStory)
	assert.Equal(t, StoryHerbalCodex, s2.PendingStory.Key)

	beforeRep := s2.Res.Rep
	_, err = s2.Apply(Action{Type: "resolve_chronicle", Option: ChoiceHerbalVisitOutpost}, 20)
	require.NoError(t, err)
	assert.Equal(t, 2, s2.Rare[RareFruit])
	assert.Equal(t, beforeRep+150, s2.Res.Rep)
	assert.Greater(t, d2.Layer, 1, "1800 exp should advance disciple layers")
	require.Len(t, s2.Chronicles, 1)
	assert.True(t, s2.Chronicles[0].UsedRoad, "without outpost, should gracefully record mountain road fallback")
}

func TestChronicleAncientSwordAndSpiritOrphan(t *testing.T) {
	// 古剑问心：金丹弟子触发，淬剑铸锋赋予永久 +5% 战力与 +300 玄铁。
	s := NewSect(41, 0)
	s.Chronicles = []ChronicleEntry{{Key: StoryHerbalCodex, Choice: ChoiceHerbalRestore, At: 1}}
	s.Disciples[0].Realm = 2
	_, err := s.Apply(Action{Type: "sync"}, 10)
	require.NoError(t, err)
	require.NotNil(t, s.PendingStory)
	assert.Equal(t, StoryAncientSword, s.PendingStory.Key)

	beforeOre := s.Res.Ore
	baseFighter := s.fighterAt(s.Disciples[0], 10)
	_, err = s.Apply(Action{Type: "resolve_chronicle", Option: ChoiceSwordTemperBlade}, 20)
	require.NoError(t, err)
	assert.Equal(t, beforeOre+300, s.Res.Ore)
	assert.Equal(t, 5, s.ChronicleCombatPct())
	assert.Greater(t, s.fighterAt(s.Disciples[0], 20).Power, baseFighter.Power)

	// 归剑入冢分支：+200 声望、+2 破境丹。
	sTomb := NewSect(42, 0)
	sTomb.Chronicles = []ChronicleEntry{{Key: StoryHerbalCodex, Choice: ChoiceHerbalRestore, At: 1}}
	sTomb.Stats.Wins = 1
	_, err = sTomb.Apply(Action{Type: "sync"}, 10)
	require.NoError(t, err)
	require.NotNil(t, sTomb.PendingStory)
	assert.Equal(t, StoryAncientSword, sTomb.PendingStory.Key)
	_, err = sTomb.Apply(Action{Type: "resolve_chronicle", Option: ChoiceSwordReturnTomb}, 20)
	require.NoError(t, err)
	assert.Equal(t, 200, sTomb.Res.Rep)
	assert.Equal(t, 2, sTomb.Pills[PillBreak])

	// 灵兽托孤：灵田 >= 2 且弟子 >= 3 触发，收入灵田庇护赋予永久 +5% 灵田收成、+250 灵草、+1 九叶灵芝。
	sOrphan := NewSect(43, 0)
	sOrphan.Chronicles = []ChronicleEntry{
		{Key: StoryHerbalCodex, Choice: ChoiceHerbalRestore, At: 1},
		{Key: StoryAncientSword, Choice: ChoiceSwordReturnTomb, At: 2},
	}
	sOrphan.Buildings[BuildingField] = 2
	sOrphan.addDisciple(&Candidate{Talent: 2, Layer: 1}, 0)
	_, err = sOrphan.Apply(Action{Type: "sync"}, 10)
	require.NoError(t, err)
	require.NotNil(t, sOrphan.PendingStory)
	assert.Equal(t, StorySpiritOrphan, sOrphan.PendingStory.Key)

	crop, ok := CropOf("qingcao")
	require.True(t, ok)
	baseYield := sOrphan.cropYieldAt(crop, 10)
	beforeHerb := sOrphan.Res.Herb
	_, err = sOrphan.Apply(Action{Type: "resolve_chronicle", Option: ChoiceOrphanShelter}, 20)
	require.NoError(t, err)
	assert.Equal(t, beforeHerb+250, sOrphan.Res.Herb)
	assert.Equal(t, 1, sOrphan.Rare[RareLingzhi])
	assert.Equal(t, 5, sOrphan.ChronicleGardenYieldPct())
	assert.Greater(t, sOrphan.cropYieldAt(crop, 20).Herb, baseYield.Herb)

	// 引归深山灵脉分支：+250 灵石、+120 声望、+2 聚气丹。
	sWild := NewSect(44, 0)
	sWild.Chronicles = []ChronicleEntry{
		{Key: StoryHerbalCodex, Choice: ChoiceHerbalRestore, At: 1},
		{Key: StoryAncientSword, Choice: ChoiceSwordReturnTomb, At: 2},
	}
	sWild.Buildings[BuildingField] = 2
	sWild.addDisciple(&Candidate{Talent: 2, Layer: 1}, 0)
	_, err = sWild.Apply(Action{Type: "sync"}, 10)
	require.NoError(t, err)
	beforeStone := sWild.Res.Stone
	_, err = sWild.Apply(Action{Type: "resolve_chronicle", Option: ChoiceOrphanGuideWild}, 20)
	require.NoError(t, err)
	assert.Equal(t, beforeStone+250, sWild.Res.Stone)
	assert.Equal(t, 120, sWild.Res.Rep)
	assert.Equal(t, 2, sWild.Pills[PillQi])

	// 序列化往返保留执事、纪事与奇遇状态。
	raw, err := (&Save{Sect: sOrphan}).Encode()
	require.NoError(t, err)
	loaded, err := ParseSave(raw)
	require.NoError(t, err)
	require.Len(t, loaded.Sect.Chronicles, 3)
	assert.Equal(t, 5, loaded.Sect.ChronicleGardenYieldPct())
}

func TestChroniclePendingDiscipleCannotBeDismissed(t *testing.T) {
	s := NewSect(51, 0)
	d := s.Disciples[0]
	s.PendingStory = &DiscipleStory{Key: StoryHerbalCodex, DiscipleId: d.Id, Name: d.Name}
	_, err := s.Apply(Action{Type: "dismiss", Disciple: d.Id}, 0)
	require.ErrorIs(t, err, ErrPendingStoryDisciple)
	require.Len(t, s.Disciples, 2)
	_, err = s.Apply(Action{Type: "resolve_chronicle", Option: ChoiceHerbalRestore}, 0)
	require.NoError(t, err)
	_, err = s.Apply(Action{Type: "dismiss", Disciple: d.Id}, 0)
	require.NoError(t, err)
	assert.Nil(t, s.disciple(d.Id))
}

func TestChronicleMissingProtagonistAwardsCultivationOnce(t *testing.T) {
	s := NewSect(51, 0)
	s.PendingStory = &DiscipleStory{Key: StoryHerbalCodex, DiscipleId: 999}
	for _, d := range s.Disciples {
		d.Realm, d.Layer, d.Exp = 3, MaxLayer, ExpNeed(3, MaxLayer)
	}
	visit := Action{Type: "resolve_chronicle", Option: ChoiceHerbalVisitOutpost}
	// 暂无可接收修为的弟子时，不消耗故事，也不提前发放物品。
	_, err := s.Apply(visit, 0)
	require.ErrorIs(t, err, ErrUnavailable)
	require.NotNil(t, s.PendingStory)
	assert.Empty(t, s.Chronicles)
	assert.Zero(t, s.Rare[RareFruit])

	d := s.Disciples[1]
	d.Layer, d.Exp = 1, 20
	_, err = s.Apply(visit, 0)
	require.NoError(t, err)
	assert.Equal(t, 1820.0, d.Exp)
	require.Len(t, s.Chronicles, 1)
	assert.Equal(t, d.Id, s.Chronicles[0].DiscipleId)
	assert.Equal(t, d.Name, s.Chronicles[0].Name)
	_, err = s.Apply(visit, 0)
	require.ErrorIs(t, err, ErrAction)
	assert.Equal(t, 1820.0, d.Exp)
	assert.Equal(t, 2, s.Rare[RareFruit])
}

func TestChronicleMissionWinSurvivesPendingStoryAndReload(t *testing.T) {
	for _, tc := range []struct {
		name string
		seed uint64
		wins int
	}{
		{"首胜", 29, 1},
		{"落败", 13, 0},
	} {
		t.Run(tc.name, func(t *testing.T) {
			s := NewSect(52, 0)
			_, err := s.Apply(Action{Type: "dispatch", Mission: "patrol", Team: []int{1}}, 0)
			require.NoError(t, err)
			m := s.Missions[0]
			m.End = 0
			s.Rng = Rng{S: tc.seed}
			_, err = s.Apply(Action{Type: "claim", Id: m.Id}, 0)
			require.NoError(t, err)
			raw, err := (&Save{Sect: s}).Encode()
			require.NoError(t, err)
			save, err := ParseSave(raw)
			require.NoError(t, err)
			s = save.Sect
			assert.Equal(t, 1, s.Stats.Missions)
			assert.Equal(t, tc.wins, s.Stats.MissionWins)
			require.NotNil(t, s.PendingStory)
			require.Equal(t, StoryHerbalCodex, s.PendingStory.Key)
			_, err = s.Apply(Action{Type: "resolve_chronicle", Option: ChoiceHerbalRestore}, 0)
			require.NoError(t, err)
			if tc.wins == 0 {
				assert.Nil(t, s.PendingStory)
				return
			}
			require.NotNil(t, s.PendingStory)
			assert.Equal(t, StoryAncientSword, s.PendingStory.Key)
		})
	}
}

func TestWorldChronicleRejectsFullOrDuplicateWithoutMutation(t *testing.T) {
	s := NewSect(1, 0)
	story := &DiscipleStory{Key: StoryAncientSword}
	s.PendingStory = story
	s.Pills[PillBreak] = math.MaxInt - 1
	before := s.Res
	_, err := s.resolveChronicle(ChoiceSwordReturnTomb, 1)
	assert.Error(t, err)
	assert.Equal(t, before, s.Res)
	assert.Equal(t, math.MaxInt-1, s.Pills[PillBreak])
	s.Chronicles = []ChronicleEntry{{Key: story.Key}}
	s.PendingStory = story
	_, err = s.resolveChronicle(ChoiceSwordReturnTomb, 1)
	assert.Error(t, err)
	assert.Same(t, story, s.PendingStory)
}
