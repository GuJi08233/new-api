package wendao

import (
	"math/bits"

	"github.com/QuantumNous/new-api/pkg/dungeon"
)

// JourneyMemoir 是本人手札的分享白名单。章节按修行主题排列，旧档没有达成时间，不推测日期。
type JourneyMemoir struct {
	Persona  string            `json:"persona"`
	Title    string            `json:"title"`
	Radar    MemoirRadar       `json:"radar"`
	Chapters [10]MemoirChapter `json:"chapters"`
}

type MemoirRadar struct {
	Realm      int `json:"realm"`
	Relic      int `json:"relic"`
	Beast      int `json:"beast"`
	Sect       int `json:"sect"`
	Experience int `json:"experience"`
}

type MemoirChapter struct {
	ID    string         `json:"id"`
	Done  bool           `json:"done"`
	Stats map[string]int `json:"stats"`
}

// JourneyMemoirFromSave 只读本人进度。now 用于判断 UTC 论道连胜，仙盟仅需本人所在盟的等级。
func JourneyMemoirFromSave(save *Save, now int64, allianceLevel int) JourneyMemoir {
	var title string
	var realm, layer, refine, ascended, mastery, species, awaken, tree, found, tower int
	var hall, records, streak int
	if save == nil || save.Hero == nil {
		// 旧档可能先有宗门。主角建立前，十章都应保持未达成。
		allianceLevel = 0
	} else {
		h := save.Hero
		realm = min(max(h.Realm, 0), MaxRealm)
		layer = min(max(h.Layer, 1), MaxLayer)
		// 道号与旧图鉴称号共用佩戴位，手札不展示秘境称号。
		if spec := achieveIndex[titleToAchieve[h.Title]]; spec == nil || spec.Category != AchieveCatAbyss {
			title = h.DaoTitleViews(save.Sect).displayed(h.Title)
		}
		for _, id := range dungeon.Relics() {
			refine = max(refine, min(h.Refine[id], MaxRefine))
		}
		ascended = max(h.AscendedGears, 0)
		for _, recipe := range ElixirRecipes {
			mastery += min(max(h.Mastery[recipe.Id], 0), masteryMax)
		}
		species = len(h.BeastDexView())
		awaken = min(max(h.BestBeastAwaken, 0), MaxBeastAwaken)
		tree = h.SpiritTreeView(now, h.Day).Level
		// 每区只计三件风物，印章和未知高位不算。
		for region := range travelAtlasRoutes {
			found += bits.OnesCount32((h.AtlasMask >> (4 * region)) & atlasCurios)
		}
		tower = max(h.TowerBestFloor(), 0)
		if s := save.Sect; s != nil && s.IsFounded() {
			hall = min(s.Buildings[BuildingHall], MaxBuildingLevel)
			records = len(s.MentorTeachingView(now).Records)
			streak = max(s.DaoRiddleView(now).Streak, 0)
		}
		allianceLevel = min(max(allianceLevel, 0), AllianceMaxLevel)
	}

	// 无上限的实绩保留原值，仅在折算指数前封顶。星渊以六座首领层为满分。
	total := len(travelAtlasRoutes) * len(travelAtlasRoutes[0].curios)
	towerScore := min(tower, 6*TowerBossEvery) * 100 / (6 * TowerBossEvery)
	atlasScore := found * 100 / total
	radar := MemoirRadar{
		Realm: (realm*MaxLayer + layer) * 100 / ((MaxRealm + 1) * MaxLayer),
		Relic: refine*70/MaxRefine + min(ascended, 3)*10,
		Beast: species*60/len(BeastKinds) + awaken*40/MaxBeastAwaken,
		Sect: hall*50/MaxBuildingLevel + records*15/mentorRecordLimit +
			min(streak, 5)*4 + allianceLevel*15/AllianceMaxLevel,
		Experience: atlasScore/2 + towerScore*30/100 + max(tree-1, 0)*20/(len(treeThresholds)-1),
	}

	// 专长达到 15 分才定流派，同分按书写顺序取第一项。初入仙途或只修境界者为散仙。
	persona, best := "wanderer", 0
	for _, path := range []struct {
		id    string
		score int
	}{
		{"sword", max(radar.Relic, towerScore)},
		{"alchemy", mastery * 100 / (len(ElixirRecipes) * masteryMax)},
		{"beast", radar.Beast},
		{"sect", radar.Sect},
		{"ranger", atlasScore},
	} {
		if path.score >= 15 && path.score > best {
			persona, best = path.id, path.score
		}
	}

	return JourneyMemoir{
		Persona: persona, Title: title, Radar: radar,
		Chapters: [10]MemoirChapter{
			{"realm", layer > 0, map[string]int{"realm": realm, "layer": layer}},
			{"tree", tree >= 2, map[string]int{"level": tree}},
			{"relic", refine > 0 || ascended > 0, map[string]int{"refine": refine, "ascended": ascended}},
			{"alchemy", mastery > 0, map[string]int{"mastery": mastery}},
			{"beast", species > 0, map[string]int{"species": species, "awaken": awaken}},
			{"atlas", found > 0, map[string]int{"found": found, "total": total}},
			{"sect", hall > 0, map[string]int{"hall": hall, "records": records}},
			{"riddle", streak > 0, map[string]int{"streak": streak}},
			{"alliance", allianceLevel > 0, map[string]int{"level": allianceLevel}},
			{"tower", tower > 0, map[string]int{"best": tower}},
		},
	}
}
