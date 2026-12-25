package wendao

import (
	"math"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/pkg/doufa"
	"github.com/QuantumNous/new-api/pkg/dungeon"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestJourneyMemoirPersonas(t *testing.T) {
	sect := NewSect(1, 0)
	sect.Buildings[BuildingHall] = 5
	for _, tc := range []struct {
		want string
		hero Hero
		sect *Sect
	}{
		{"wanderer", Hero{Layer: 1, AtlasMask: 0xff888888, Mastery: map[string]int{"unknown": 999}}, nil},
		{"sword", Hero{Refine: map[string]int{dungeon.RelicJade: 6}}, nil},
		{"alchemy", Hero{Mastery: map[string]int{ElixirTemper: 10}}, nil},
		{"beast", Hero{BeastDex: map[string]int{BeastTiger: 2, BeastFox: 1}}, nil},
		{"sect", Hero{}, sect},
		{"ranger", Hero{AtlasMask: 0x777}, sect},
		// 星渊与风物均满分时，画像稳定，不依赖映射遍历顺序。
		{"sword", Hero{Tower: &StarTower{BestFloor: 50}, AtlasMask: 0x777777}, sect},
	} {
		t.Run(tc.want, func(t *testing.T) {
			m := JourneyMemoirFromSave(&Save{Hero: &tc.hero, Sect: tc.sect}, 0, 0)
			assert.Equal(t, tc.want, m.Persona)
		})
	}
}

func TestJourneyMemoirChaptersReadOnly(t *testing.T) {
	now := time.Date(2026, 12, 25, 0, 0, 0, 0, time.UTC)
	save := &Save{
		Hero: &Hero{
			Realm: 4, Layer: 6, Title: "dao_starwalker",
			Refine: map[string]int{dungeon.RelicJade: 5, "unknown": 10}, AscendedGears: 1,
			Mastery:  map[string]int{ElixirTemper: 6, ElixirGolden: 3, "unknown": 999},
			BeastDex: map[string]int{BeastFox: 3, "unknown": 1}, BestBeastAwaken: 2,
			Tower: &StarTower{Floor: 2, BestFloor: 12}, AtlasMask: 0xff00008f,
			SpiritTree: &SpiritTreeState{TotalShakes: 35},
		},
		Sect: NewSect(7, 0),
	}
	save.Sect.Buildings[BuildingHall] = 4
	save.Sect.MentorRecords = []MentorRecord{{Day: "2026-12-23"}, {Day: "2026-12-24"}, {Day: "2026-12-23"}}
	save.Sect.DaoRiddle = &DaoRiddleRecord{Day: "2026-12-24", Streak: 3, Gain: DaoRiddleGain{Stone: 888}}
	before, err := common.Marshal(save)
	require.NoError(t, err)
	m := JourneyMemoirFromSave(save, now.Unix(), 3)
	assert.Equal(t, "dao_starwalker", m.Title)
	assert.Equal(t, MemoirRadar{Realm: 66, Relic: 45, Beast: 36, Sect: 51, Experience: 26}, m.Radar)
	assert.Equal(t, [10]MemoirChapter{
		{"realm", true, map[string]int{"realm": 4, "layer": 6}},
		{"tree", true, map[string]int{"level": 4}},
		{"relic", true, map[string]int{"refine": 5, "ascended": 1}},
		{"alchemy", true, map[string]int{"mastery": 9}},
		{"beast", true, map[string]int{"species": 1, "awaken": 2}},
		{"atlas", true, map[string]int{"found": 3, "total": 18}},
		{"sect", true, map[string]int{"hall": 4, "records": 2}},
		{"riddle", true, map[string]int{"streak": 3}},
		{"alliance", true, map[string]int{"level": 3}},
		{"tower", true, map[string]int{"best": 12}},
	}, m.Chapters)
	next := JourneyMemoirFromSave(save, now.AddDate(0, 0, 1).Unix(), 0)
	assert.False(t, next.Chapters[7].Done)
	assert.Zero(t, next.Chapters[7].Stats["streak"])
	assert.False(t, next.Chapters[8].Done)
	after, err := common.Marshal(save)
	require.NoError(t, err)
	assert.JSONEq(t, string(before), string(after))
}

func TestJourneyMemoirBeforeAndAfterHeroCreation(t *testing.T) {
	empty := JourneyMemoirFromSave(nil, 0, 0)
	assert.Equal(t, "wanderer", empty.Persona)
	assert.Equal(t, MemoirRadar{}, empty.Radar)
	for _, chapter := range empty.Chapters {
		assert.False(t, chapter.Done, chapter.ID)
	}
	// 旧宗门档还未创建主角，即使仍有仙盟关系也不能凭空写出小传。
	sect := NewSect(1, 0)
	sect.Buildings[BuildingHall] = 10
	assert.Equal(t, empty, JourneyMemoirFromSave(&Save{Sect: sect}, 0, AllianceMaxLevel))
	assert.Equal(t, empty, JourneyMemoirFromSave(nil, 0, AllianceMaxLevel))

	h, err := NewHero(dungeon.ClassWarrior, 0)
	require.NoError(t, err)
	m := JourneyMemoirFromSave(&Save{Hero: h, Sect: NewStorehouse(1, 0)}, 0, 0)
	assert.Equal(t, "wanderer", m.Persona)
	assert.Equal(t, MemoirRadar{Realm: 1}, m.Radar)
	assert.Equal(t, MemoirChapter{"realm", true, map[string]int{"realm": 0, "layer": 1}}, m.Chapters[0])
	assert.Equal(t, 1, m.Chapters[1].Stats["level"])
	for _, chapter := range m.Chapters[1:] {
		assert.False(t, chapter.Done, chapter.ID)
	}
}

func TestJourneyMemoirBoundsAndPrivacy(t *testing.T) {
	save := &Save{Hero: &Hero{
		Realm: math.MaxInt, Layer: math.MaxInt, AscendedGears: math.MaxInt,
		Refine: map[string]int{dungeon.RelicJade: math.MaxInt}, BeastDex: map[string]int{},
		BestBeastAwaken: math.MaxInt, AtlasMask: math.MaxUint32, Tower: &StarTower{Floor: math.MaxInt},
		SpiritTree: &SpiritTreeState{TotalShakes: 600},
	}, Sect: NewSect(1, 0)}
	for _, kind := range BeastKinds {
		save.Hero.BeastDex[kind] = 3
	}
	save.Sect.Buildings[BuildingHall] = math.MaxInt
	save.Sect.MentorRecords = []MentorRecord{{Day: "2026-12-22"}, {Day: "2026-12-23"}, {Day: "2026-12-24"}}
	save.Sect.DaoRiddle = &DaoRiddleRecord{Day: "2026-12-25", Streak: math.MaxInt}
	now := time.Date(2026, 12, 25, 12, 0, 0, 0, time.UTC).Unix()
	m := JourneyMemoirFromSave(save, now, math.MaxInt)
	assert.Equal(t, MemoirRadar{Realm: 100, Relic: 100, Beast: 100, Sect: 100, Experience: 100}, m.Radar)
	encoded, err := common.Marshal(m)
	require.NoError(t, err)
	assert.Less(t, len(encoded), 3000)
	save.Rift = &doufa.Meta{BestTribulation: 3}
	save.AbyssLoot = LootDay{Runs: 2}
	save.Hero.Achieves = map[string]int64{"a_rift_floor2": 1, "rift_tribulation": 1}
	for _, title := range []string{"rift_walker", "rift_breaker", "tribulation_walker", "dao_alchemist", "private_data"} {
		save.Hero.Title = title
		assert.Equal(t, m, JourneyMemoirFromSave(save, now, math.MaxInt), title)
	}
	save.Hero.Title = "star_walker"
	assert.Equal(t, "star_walker", JourneyMemoirFromSave(save, now, 0).Title)
}

func TestJourneyMemoirNegativeProgress(t *testing.T) {
	h := &Hero{
		Realm: -1, Layer: -3, Title: "dao_smith", AscendedGears: -1,
		Refine: map[string]int{dungeon.RelicJade: -1}, Mastery: map[string]int{ElixirTemper: -1},
		BeastDex: map[string]int{BeastFox: -1}, BestBeastAwaken: -2,
		Tower: &StarTower{Floor: -1, BestFloor: -2}, SpiritTree: &SpiritTreeState{TotalShakes: -10},
	}
	s := &Sect{Buildings: map[string]int{BuildingHall: -1}}
	fresh := JourneyMemoirFromSave(&Save{Hero: &Hero{Layer: 1}}, 0, 0)
	assert.Equal(t, fresh, JourneyMemoirFromSave(&Save{Hero: h, Sect: s}, 0, -3))
}
