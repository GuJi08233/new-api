package wendao

import (
	"maps"
	"slices"

	"github.com/QuantumNous/new-api/pkg/doufa"
	"github.com/QuantumNous/new-api/pkg/dungeon"
)

// 仙途图鉴与称号：跨历练、洞府、世界、宗门、秘境五大板块的 50 项服务端核验里程碑。
// 每项里程碑直接根据 Save 实时状态判定进度与达成状态，领取只发放游戏内修行资源、丹药、灵药或器魂，绝不发游戏币；
// 关键里程碑在领取后解锁可佩戴称号(Hero.Title)。

const (
	AchieveCatJourney = "journey"
	AchieveCatCave    = "cave"
	AchieveCatWorld   = "world"
	AchieveCatSect    = "sect"
	AchieveCatAbyss   = "abyss"
)

// AchieveCategories 是图鉴分类顺序。
var AchieveCategories = []string{
	AchieveCatJourney,
	AchieveCatCave,
	AchieveCatWorld,
	AchieveCatSect,
	AchieveCatAbyss,
}

// AchieveSpec 是一项仙途图鉴里程碑的规则定义。
type AchieveSpec struct {
	Id       string         `json:"id"`
	Category string         `json:"category"`
	Reward   Cost           `json:"reward"`
	Pills    map[string]int `json:"pills,omitempty"`
	Rare     map[string]int `json:"rare,omitempty"`
	Essence  int            `json:"essence,omitempty"`
	Title    string         `json:"title,omitempty"`
	eval     func(sv *Save) (progress, target int)
}

// AchieveItemView 是页面看到的单项图鉴状态。
type AchieveItemView struct {
	Id        string         `json:"id"`
	Category  string         `json:"category"`
	Done      bool           `json:"done"`
	Claimed   bool           `json:"claimed"`
	ClaimedAt int64          `json:"claimed_at,omitempty"`
	Progress  int            `json:"progress"`
	Target    int            `json:"target"`
	Reward    Cost           `json:"reward"`
	Pills     map[string]int `json:"pills,omitempty"`
	Rare      map[string]int `json:"rare,omitempty"`
	Essence   int            `json:"essence,omitempty"`
	Title     string         `json:"title,omitempty"`
}

// AchieveOverview 是主角仙途图鉴的完整视图。
type AchieveOverview struct {
	Total     int               `json:"total"`
	Done      int               `json:"done"`
	Claimed   int               `json:"claimed"`
	Unclaimed int               `json:"unclaimed"`
	Titles    []string          `json:"titles"`
	Items     []AchieveItemView `json:"items"`
}

// AchieveRules 是图鉴规则清单，供页面静态展示。
type AchieveRules struct {
	Categories []string      `json:"categories"`
	Specs      []AchieveSpec `json:"specs"`
}

// 有物理上限的存档字段越界时，不将其折算为满进度。
func milestoneProgress(value, limit int) int {
	if value < 0 || value > limit {
		return 0
	}
	return value
}

func (g *Gear) validForCodex() bool {
	return g != nil && g.Id > 0 && isValidEquipSlot(g.Slot) && g.Quality >= 0 && g.Quality < EquipQualities
}

// achieveSpecs 是全部 50 项仙途图鉴里程碑：历练 15、洞府 17、世界 6、宗门 8、秘境 4。
var achieveSpecs = []AchieveSpec{
	// —— 历练 (15) ——
	{
		Id: "j_first_win", Category: AchieveCatJourney,
		Reward: Cost{Stone: 120, Herb: 60},
		eval: func(sv *Save) (int, int) {
			return boolInt(sv.Hero != nil && sv.Hero.cleared("c1_backhill") > 0), 1
		},
	},
	{
		Id: "j_qinglan_lamp", Category: AchieveCatJourney,
		Reward: Cost{Stone: 240, Herb: 120, Rep: 20},
		Title:  "lamp_keeper",
		eval: func(sv *Save) (int, int) {
			return boolInt(sv.Hero != nil && sv.Hero.cleared("ql_return") > 0), 1
		},
	},
	{
		Id: "j_golden_core", Category: AchieveCatJourney,
		Reward: Cost{Stone: 600},
		Pills:  map[string]int{PillBreak: 1},
		Title:  "golden_core",
		eval: func(sv *Save) (int, int) {
			if sv.Hero == nil {
				return 0, 2
			}
			return min(milestoneProgress(sv.Hero.Realm, MaxRealm), 2), 2
		},
	},
	{
		Id: "j_reseal", Category: AchieveCatJourney,
		Reward: Cost{Stone: 2000, Rep: 120},
		Pills:  map[string]int{PillMarrow: 1},
		Title:  "seal_forger",
		eval: func(sv *Save) (int, int) {
			return boolInt(sv.Hero != nil && sv.Hero.cleared("c5_epilogue") > 0), 1
		},
	},
	{
		Id: "j_steps_10", Category: AchieveCatJourney,
		Reward: Cost{Stone: 1600, Ore: 600},
		Title:  "steadfast_heart",
		eval: func(sv *Save) (int, int) {
			if sv.Hero == nil {
				return 0, 10
			}
			return min(milestoneProgress(sv.Hero.Steps, MaxSteps), 10), 10
		},
	},
	{
		Id: "j_steps_50", Category: AchieveCatJourney,
		Reward: Cost{Stone: 5000, Rep: 300},
		Rare:   map[string]int{RareLotus: 1},
		Title:  "clear_conscience",
		eval: func(sv *Save) (int, int) {
			if sv.Hero == nil {
				return 0, 50
			}
			return min(milestoneProgress(sv.Hero.Steps, MaxSteps), 50), 50
		},
	},
	{
		Id: "j_guixu_stele", Category: AchieveCatJourney,
		Reward: Cost{Stone: 4000, Herb: 1500, Ore: 1500},
		Rare:   map[string]int{RareLotus: 1},
		Title:  "guixu_pioneer",
		eval: func(sv *Save) (int, int) {
			return boolInt(sv.Hero != nil && sv.Hero.cleared("gx_stele") > 0), 1
		},
	},
	{
		Id: "void_ascend", Category: AchieveCatJourney,
		Reward:  Cost{Stone: 6000, Herb: 2500, Ore: 2500, Rep: 300},
		Pills:   map[string]int{PillMarrow: 1},
		Essence: 120,
		Title:   "void_ascender",
		eval: func(sv *Save) (int, int) {
			if sv.Hero == nil {
				return 0, 5
			}
			return min(milestoneProgress(sv.Hero.Realm, MaxRealm), 5), 5
		},
	},
	{
		Id: "gx_throne", Category: AchieveCatJourney,
		Reward:  Cost{Stone: 8000, Herb: 3000, Ore: 3000, Rep: 400},
		Rare:    map[string]int{RareLotus: 2},
		Essence: 180,
		Title:   "star_walker",
		eval: func(sv *Save) (int, int) {
			return boolInt(sv.Hero != nil && sv.Hero.cleared("gx_throne") > 0), 1
		},
	},
	{
		Id: "tower_floor_5", Category: AchieveCatJourney,
		Reward:  Cost{Stone: 1800, Ore: 600},
		Essence: 80,
		Title:   "spire_scout",
		eval: func(sv *Save) (int, int) {
			if sv.Hero == nil {
				return 0, 5
			}
			return min(sv.Hero.TowerBestFloor(), 5), 5
		},
	},
	{
		Id: "tower_floor_15", Category: AchieveCatJourney,
		Reward:  Cost{Stone: 5000, Herb: 1500, Ore: 1500, Rep: 200},
		Rare:    map[string]int{RareLotus: 1},
		Essence: 180,
		Title:   "spire_warden",
		eval: func(sv *Save) (int, int) {
			if sv.Hero == nil {
				return 0, 15
			}
			return min(sv.Hero.TowerBestFloor(), 15), 15
		},
	},
	{
		Id: "road_tier_5", Category: AchieveCatJourney,
		Reward:  Cost{Stone: 1800, Herb: 600, Ore: 600},
		Pills:   map[string]int{PillBreak: 1},
		Essence: 100,
		Title:   "dao_devotee",
		eval: func(sv *Save) (int, int) {
			if sv.Hero == nil {
				return 0, 5
			}
			return min(sv.Hero.RoadBestTier(), 5), 5
		},
	},
	{
		Id: "leviathan_slayer", Category: AchieveCatJourney,
		Reward:  Cost{Stone: 5000, Herb: 1800, Ore: 1800, Rep: 250},
		Rare:    map[string]int{RareLotus: 1},
		Essence: 150,
		Title:   "tide_vanquisher",
		eval: func(sv *Save) (int, int) {
			return boolInt(sv.Hero != nil && sv.Hero.cleared("gx_leviathan") > 0), 1
		},
	},
	{
		Id: "body_merge", Category: AchieveCatJourney,
		Reward:  Cost{Stone: 10000, Herb: 4000, Ore: 4000, Rep: 500},
		Pills:   map[string]int{PillMarrow: 2},
		Essence: 200,
		Title:   "body_sovereign",
		eval: func(sv *Save) (int, int) {
			if sv.Hero == nil {
				return 0, MaxRealm
			}
			return min(milestoneProgress(sv.Hero.Realm, MaxRealm), MaxRealm), MaxRealm
		},
	},
	{
		Id: "star_emperor", Category: AchieveCatJourney,
		Reward:  Cost{Stone: 12000, Herb: 4500, Ore: 4500, Rep: 600},
		Rare:    map[string]int{RareLotus: 2},
		Essence: 240,
		Title:   "primordial_dao",
		eval: func(sv *Save) (int, int) {
			return boolInt(sv.Hero != nil && sv.Hero.cleared("gx_star_emperor") > 0), 1
		},
	},

	// —— 洞府 (17) ——
	{
		Id: "c_forge_spirit", Category: AchieveCatCave,
		Reward:  Cost{Stone: 500, Ore: 300},
		Essence: 60,
		eval: func(sv *Save) (int, int) {
			if sv.Hero == nil {
				return 0, 1
			}
			for _, g := range sv.Hero.GearBag {
				if g.validForCodex() && g.Quality >= 3 {
					return 1, 1
				}
			}
			return 0, 1
		},
	},
	{
		Id: "c_forge_immortal", Category: AchieveCatCave,
		Reward:  Cost{Stone: 1500, Ore: 800},
		Essence: 150,
		Title:   "immortal_smith",
		eval: func(sv *Save) (int, int) {
			if sv.Hero == nil {
				return 0, 1
			}
			for _, g := range sv.Hero.GearBag {
				if g.validForCodex() && g.Quality >= 4 {
					return 1, 1
				}
			}
			return 0, 1
		},
	},
	{
		Id: "c_element_set", Category: AchieveCatCave,
		Reward:  Cost{Stone: 1200, Ore: 600},
		Essence: 120,
		Title:   "element_master",
		eval: func(sv *Save) (int, int) {
			if sv.Hero == nil {
				return 0, 4
			}
			summary, _ := sv.Hero.previewEquipment()
			if slices.ContainsFunc(summary.Sets, func(s EquipSetBonus) bool { return s.Pieces == 4 }) {
				return 4, 4
			}
			var counts [Elements]int
			best := 0
			for _, g := range summary.Equipped {
				if g != nil && g.Element >= 0 && g.Element < Elements {
					counts[g.Element]++
					if counts[g.Element] > best {
						best = counts[g.Element]
					}
				}
			}
			return min(best, 4), 4
		},
	},
	{
		Id: "c_elixir_high", Category: AchieveCatCave,
		Reward: Cost{Stone: 600, Herb: 400},
		Rare:   map[string]int{RareFruit: 1},
		Title:  "pill_sage",
		eval: func(sv *Save) (int, int) {
			if sv.Hero == nil {
				return 0, 5
			}
			if milestoneProgress(sv.Hero.Golden, GoldenMax) > 0 {
				return 5, 5
			}
			total := 0
			for _, recipe := range ElixirRecipes {
				if milestoneProgress(sv.Hero.Elixirs[recipe.Id][GradeHigh], MaxElixirStack) > 0 {
					return 5, 5
				}
				total += milestoneProgress(sv.Hero.Mastery[recipe.Id], masteryMax)
			}
			return min(total, 5), 5
		},
	},
	{
		Id: "c_beast_evolve", Category: AchieveCatCave,
		Reward: Cost{Stone: 800, Herb: 500},
		Rare:   map[string]int{RareFruit: 1},
		Title:  "beast_tamer",
		eval: func(sv *Save) (int, int) {
			if sv.Hero == nil {
				return 0, 1
			}
			for _, b := range sv.Hero.Beasts {
				if b.validHatchedBeast() && b.Stage >= 1 {
					return 1, 1
				}
			}
			return 0, 1
		},
	},
	{
		Id: "gear_enhance5", Category: AchieveCatCave,
		Reward:  Cost{Stone: 2400, Ore: 1200},
		Essence: 160,
		Title:   "divine_smith",
		eval: func(sv *Save) (int, int) {
			if sv.Hero == nil {
				return 0, 5
			}
			best := 0
			for _, g := range sv.Hero.GearBag {
				if g.validForCodex() && g.Enhance <= MaxGearEnhance && g.Enhance > best {
					best = g.Enhance
				}
			}
			return min(best, 5), 5
		},
	},
	{
		Id: "meridian_open", Category: AchieveCatCave,
		Reward:  Cost{Stone: 800, Ore: 300},
		Essence: 60,
		Title:   "meridian_initiate",
		eval: func(sv *Save) (int, int) {
			if sv.Hero == nil {
				return 0, 3
			}
			return min(sv.Hero.MeridianTotalLevels(), 3), 3
		},
	},
	{
		Id: "meridian_master", Category: AchieveCatCave,
		Reward:  Cost{Stone: 3000, Herb: 1000, Ore: 1000},
		Pills:   map[string]int{PillMarrow: 1},
		Essence: 180,
		Title:   "meridian_master",
		eval: func(sv *Save) (int, int) {
			if sv.Hero == nil {
				return 0, 12
			}
			return min(sv.Hero.MeridianTotalLevels(), 12), 12
		},
	},
	{
		Id: "beast_dex_3", Category: AchieveCatCave,
		Reward: Cost{Stone: 900, Herb: 500},
		Rare:   map[string]int{RareFruit: 1},
		Title:  "beast_walker",
		eval: func(sv *Save) (int, int) {
			if sv.Hero == nil {
				return 0, 3
			}
			return min(len(sv.Hero.BeastDexView()), 3), 3
		},
	},
	{
		Id: "beast_dex_all", Category: AchieveCatCave,
		Reward:  Cost{Stone: 3600, Herb: 1800, Rep: 180},
		Rare:    map[string]int{RareLotus: 1},
		Essence: 120,
		Title:   "beast_sovereign",
		eval: func(sv *Save) (int, int) {
			if sv.Hero == nil {
				return 0, 6
			}
			return min(len(sv.Hero.BeastDexView()), 6), 6
		},
	},
	{
		Id: "beast_awaken", Category: AchieveCatCave,
		Reward:  Cost{Stone: 600},
		Essence: 40,
		Title:   "beast_shaper",
		eval: func(sv *Save) (int, int) {
			return boolInt(sv.Hero != nil && milestoneProgress(sv.Hero.BestBeastAwaken, MaxBeastAwaken) >= 1), 1
		},
	},
	{
		Id: "beast_awaken_max", Category: AchieveCatCave,
		Reward:  Cost{Stone: 1800},
		Essence: 120,
		Title:   "beast_ascendant",
		eval: func(sv *Save) (int, int) {
			if sv.Hero == nil {
				return 0, MaxBeastAwaken
			}
			return milestoneProgress(sv.Hero.BestBeastAwaken, MaxBeastAwaken), MaxBeastAwaken
		},
	},
	{
		Id: "build_preset", Category: AchieveCatCave,
		Reward:  Cost{Stone: 800, Ore: 400},
		Essence: 80,
		Title:   "myriad_dao",
		eval: func(sv *Save) (int, int) {
			if sv.Hero == nil {
				return 0, 1
			}
			return min(sv.Hero.SavedBuildPresetCount(), 1), 1
		},
	},
	{
		Id: "gear_enchant", Category: AchieveCatCave,
		Reward:  Cost{Stone: 1200, Ore: 500},
		Essence: 90,
		Title:   "rune_artisan",
		eval: func(sv *Save) (int, int) {
			if sv.Hero != nil {
				for _, g := range sv.Hero.GearBag {
					if !g.validForCodex() {
						continue
					}
					if _, ok := GearEnchantOf(g.Enchant); ok {
						return 1, 1
					}
				}
			}
			return 0, 1
		},
	},
	{
		Id: "cave_themes", Category: AchieveCatCave,
		Reward:  Cost{Stone: 2000, Herb: 800, Ore: 800},
		Essence: 100,
		Title:   "sanctum_lord",
		eval: func(sv *Save) (int, int) {
			if sv.Hero == nil {
				return 0, 3
			}
			return min(sv.Hero.UnlockedCaveThemeCount(), 3), 3
		},
	},
	{
		Id: "gear_ascend", Category: AchieveCatCave,
		Reward:  Cost{Stone: 3600, Ore: 1800},
		Rare:    map[string]int{RareLotus: 1},
		Essence: 180,
		Title:   "immortal_forger",
		eval: func(sv *Save) (int, int) {
			if sv.Hero == nil {
				return 0, 1
			}
			return min(sv.Hero.AscendedGears, 1), 1
		},
	},
	{
		Id: "cave_realm_cap", Category: AchieveCatCave,
		Reward:  Cost{Stone: 5000, Herb: 2000, Ore: 2000, Rep: 250},
		Essence: 160,
		Title:   "sanctum_apex",
		eval: func(sv *Save) (int, int) {
			if sv.Hero == nil {
				return 0, 50
			}
			return min(sv.Hero.CaveTotalLevels(), 50), 50
		},
	},

	// —— 世界 (6) ——
	{
		Id: "w_five_regions", Category: AchieveCatWorld,
		Reward: Cost{Stone: 1200, Rep: 80},
		Title:  "realm_walker",
		eval: func(sv *Save) (int, int) {
			target := min(len(Regions), Chapters)
			if sv.Hero == nil {
				return 0, target
			}
			reached := 0
			for r := range target {
				if sv.Hero.TravelReached(r) {
					reached++
				}
			}
			return reached, target
		},
	},
	{
		Id: "w_contract_done", Category: AchieveCatWorld,
		Reward: Cost{Stone: 400, Herb: 200, Ore: 200},
		eval: func(sv *Save) (int, int) {
			if sv.Hero != nil && sv.Hero.Weekly != nil && sv.Hero.Weekly.Weeks >= 1 {
				return 1, 1
			}
			if sv.Duels != nil {
				for _, c := range sv.Duels.Bounties {
					if c != nil && c.Done {
						return 1, 1
					}
				}
				for _, c := range sv.Duels.Tasks {
					if c != nil && c.Done {
						return 1, 1
					}
				}
			}
			return 0, 1
		},
	},
	{
		Id: "w_arms_collector", Category: AchieveCatWorld,
		Reward: Cost{Stone: 600, Ore: 300},
		Title:  "armory_sage",
		eval: func(sv *Save) (int, int) {
			if sv.Hero == nil {
				return 0, 2
			}
			if len(sv.Hero.Relics) >= 6 {
				collected := 0
				for _, id := range dungeon.Relics() {
					if slices.Contains(sv.Hero.Relics, id) {
						collected++
					}
				}
				if collected >= 6 {
					return 2, 2
				}
			}
			unlocked := 0
			if sv.Hero.Arms != nil {
				unlocked = len(sv.Hero.ownedWeapons()) - len(doufa.StartingWeapons(sv.Hero.Class)) + len(sv.Hero.ownedSkills()) - 1
			}
			return min(unlocked, 2), 2
		},
	},
	{
		Id: "w_weekly_triumph", Category: AchieveCatWorld,
		Reward: Cost{Stone: 1000, Herb: 400},
		Pills:  map[string]int{PillMarrow: 1},
		eval: func(sv *Save) (int, int) {
			return boolInt(sv.Hero != nil && sv.Hero.Weekly != nil && sv.Hero.Weekly.Weeks >= 1), 1
		},
	},
	{
		Id: "tide_traveler", Category: AchieveCatWorld,
		Reward: Cost{Stone: 600, Herb: 300, Rep: 60},
		Title:  "tide_observer",
		eval: func(sv *Save) (int, int) {
			if sv.Hero == nil {
				return 0, 1
			}
			return min(sv.Hero.TideCount, 1), 1
		},
	},
	{
		Id: "world_explorer", Category: AchieveCatWorld,
		Reward:  Cost{Stone: 2000, Herb: 800, Ore: 800, Rep: 120},
		Pills:   map[string]int{PillMarrow: 1},
		Essence: 100,
		Title:   "realm_wanderer",
		eval: func(sv *Save) (int, int) {
			if sv.Hero == nil {
				return 0, 4
			}
			done := 0
			for _, id := range []string{"ql_return", "cx_legacy", "bm_oath", "wy_pact"} {
				if sv.Hero.cleared(id) > 0 {
					done++
				}
			}
			return done, 4
		},
	},

	// —— 宗门 (8) ——
	{
		Id: "s_found_sect", Category: AchieveCatSect,
		Reward: Cost{Stone: 500, Herb: 300, Ore: 200, Rep: 50},
		Title:  "sect_founder",
		eval: func(sv *Save) (int, int) {
			return boolInt(sv.Sect != nil && sv.Sect.IsFounded()), 1
		},
	},
	{
		Id: "s_appoint_officer", Category: AchieveCatSect,
		Reward: Cost{Stone: 600, Rep: 60},
		eval: func(sv *Save) (int, int) {
			if s := sv.Sect; s != nil {
				for _, post := range OfficerPosts {
					if id := s.Officers[post]; id > 0 && s.disciple(id) != nil {
						return 1, 1
					}
				}
			}
			return 0, 1
		},
	},
	{
		Id: "s_chronicle", Category: AchieveCatSect,
		Reward: Cost{Stone: 800, Herb: 400},
		Rare:   map[string]int{RareFruit: 1},
		Title:  "chronicler",
		eval: func(sv *Save) (int, int) {
			herbal := sv.Sect.chronicleChoice(StoryHerbalCodex)
			sword := sv.Sect.chronicleChoice(StoryAncientSword)
			orphan := sv.Sect.chronicleChoice(StorySpiritOrphan)
			return boolInt(herbal == ChoiceHerbalRestore || herbal == ChoiceHerbalVisitOutpost ||
				sword == ChoiceSwordTemperBlade || sword == ChoiceSwordReturnTomb ||
				orphan == ChoiceOrphanShelter || orphan == ChoiceOrphanGuideWild), 1
		},
	},
	{
		Id: "s_alliance_raid", Category: AchieveCatSect,
		Reward: Cost{Stone: 800, Ore: 400, Rep: 80},
		eval: func(sv *Save) (int, int) {
			if sv.Sect == nil || sv.Sect.AllianceBoss == nil {
				return 0, 1
			}
			rec := sv.Sect.AllianceBoss
			return boolInt(rec.Attacks >= 1 || rec.AttackDay != ""), 1
		},
	},
	{
		Id: "s_outpost_lineage", Category: AchieveCatSect,
		Reward: Cost{Stone: 900, Herb: 300, Ore: 300},
		Pills:  map[string]int{PillQi: 2},
		Title:  "lineage_keeper",
		eval: func(sv *Save) (int, int) {
			if sv.Sect == nil {
				return 0, 1
			}
			for _, o := range sv.Sect.Outposts {
				if o.Region > 0 && o.Region < len(Regions) {
					return 1, 1
				}
			}
			for _, d := range sv.Sect.Disciples {
				if d != nil && d.Generation >= 2 {
					return 1, 1
				}
			}
			return 0, 1
		},
	},
	{
		Id: "arena_season", Category: AchieveCatSect,
		Reward: Cost{Stone: 2000, Rep: 200},
		Pills:  map[string]int{PillBreak: 2},
		Title:  "sword_champion",
		eval: func(sv *Save) (int, int) {
			if sv.Sect == nil {
				return 0, 5
			}
			if sv.Sect.Arena.SeasonPeak >= 1150 || sv.Sect.Arena.SeasonWins >= 5 {
				return 5, 5
			}
			return min(sv.Sect.Arena.SeasonWins, 5), 5
		},
	},
	{
		Id: "grand_array", Category: AchieveCatSect,
		Reward: Cost{Stone: 1800, Ore: 900, Rep: 120},
		Pills:  map[string]int{PillQi: 2},
		Title:  "array_grandmaster",
		eval: func(sv *Save) (int, int) {
			if sv.Sect == nil || sv.Sect.GrandArray == nil {
				return 0, 1
			}
			a := sv.Sect.GrandArray
			return boolInt(a.Level >= 1 && a.Level <= GrandArrayMaxLevel && a.Element >= 0 && a.Element < Elements), 1
		},
	},
	{
		Id: "expedition_clear", Category: AchieveCatSect,
		Reward:  Cost{Stone: 2400, Ore: 800, Rep: 150},
		Pills:   map[string]int{PillBreak: 1},
		Essence: 100,
		Title:   "expedition_marshal",
		eval: func(sv *Save) (int, int) {
			if sv.Sect == nil {
				return 0, 1
			}
			return min(sv.Sect.ExpeditionClears, 1), 1
		},
	},

	// —— 秘境 (4) ——
	{
		Id: "a_rift_floor1", Category: AchieveCatAbyss,
		Reward: Cost{Stone: 300, Herb: 150, Ore: 150},
		eval: func(sv *Save) (int, int) {
			return min(bestRiftFloors(sv), 1), 1
		},
	},
	{
		Id: "a_rift_floor2", Category: AchieveCatAbyss,
		Reward: Cost{Stone: 900, Herb: 400, Ore: 400},
		Title:  "rift_walker",
		eval: func(sv *Save) (int, int) {
			return min(bestRiftFloors(sv), 2), 2
		},
	},
	{
		Id: "a_rift_floor3", Category: AchieveCatAbyss,
		Reward: Cost{Stone: 2000, Ore: 800},
		Rare:   map[string]int{RareLingzhi: 1},
		Title:  "rift_breaker",
		eval: func(sv *Save) (int, int) {
			return min(bestRiftFloors(sv), 3), 3
		},
	},
	{
		Id: "rift_tribulation", Category: AchieveCatAbyss,
		Reward:  Cost{Stone: 1800, Herb: 600, Ore: 600},
		Rare:    map[string]int{RareFruit: 1},
		Essence: 90,
		Title:   "tribulation_walker",
		eval: func(sv *Save) (int, int) {
			if sv.Rift == nil {
				return 0, 1
			}
			return min(sv.Rift.BestTribulation, 1), 1
		},
	},
}

var achieveIndex = func() map[string]*AchieveSpec {
	m := make(map[string]*AchieveSpec, len(achieveSpecs))
	for i := range achieveSpecs {
		m[achieveSpecs[i].Id] = &achieveSpecs[i]
	}
	return m
}()

var titleToAchieve = func() map[string]string {
	m := map[string]string{}
	for i := range achieveSpecs {
		if achieveSpecs[i].Title != "" {
			m[achieveSpecs[i].Title] = achieveSpecs[i].Id
		}
	}
	return m
}()

func bestRiftFloors(sv *Save) int {
	if sv == nil || sv.Rift == nil {
		return 0
	}
	best := 0
	for class, rec := range sv.Rift.Records {
		if dungeon.IsClass(class) && rec != nil && rec.Best > best {
			best = rec.Best
		}
	}
	return best / doufa.FloorSteps
}

// AchieveRulesOf 返回 50 项图鉴规则供前端读取。
func AchieveRulesOf() AchieveRules {
	specs := make([]AchieveSpec, len(achieveSpecs))
	copy(specs, achieveSpecs)
	for i := range specs {
		specs[i].Pills = maps.Clone(specs[i].Pills)
		specs[i].Rare = maps.Clone(specs[i].Rare)
	}
	return AchieveRules{
		Categories: slices.Clone(AchieveCategories),
		Specs:      specs,
	}
}

// progress 统一图鉴与榜单的达成判定。领取后即使当前条件不再满足，仍计为完成。
func (spec *AchieveSpec) progress(sv *Save) (progress, target int, claimedAt int64) {
	progress, target = spec.eval(sv)
	target = max(target, 1)
	if sv.Hero != nil {
		claimedAt = sv.Hero.Achieves[spec.Id]
	}
	if claimedAt > 0 {
		return target, target, claimedAt
	}
	return min(max(progress, 0), target), target, claimedAt
}

// AchieveView 按当前存档状态核验全部 50 项图鉴进度、可领数量与已解锁称号。
func AchieveView(sv *Save) *AchieveOverview {
	if sv == nil {
		return &AchieveOverview{Total: len(achieveSpecs), Titles: []string{}, Items: []AchieveItemView{}}
	}
	overview := &AchieveOverview{
		Total:  len(achieveSpecs),
		Titles: []string{},
		Items:  make([]AchieveItemView, 0, len(achieveSpecs)),
	}
	for i := range achieveSpecs {
		spec := &achieveSpecs[i]
		prog, target, claimedAt := spec.progress(sv)
		claimed := claimedAt > 0
		done := prog == target
		if done {
			overview.Done++
		}
		if claimed {
			overview.Claimed++
			if spec.Title != "" {
				overview.Titles = append(overview.Titles, spec.Title)
			}
		} else if done {
			overview.Unclaimed++
		}
		overview.Items = append(overview.Items, AchieveItemView{
			Id:        spec.Id,
			Category:  spec.Category,
			Done:      done,
			Claimed:   claimed,
			ClaimedAt: claimedAt,
			Progress:  prog,
			Target:    target,
			Reward:    spec.Reward,
			Pills:     maps.Clone(spec.Pills),
			Rare:      maps.Clone(spec.Rare),
			Essence:   spec.Essence,
			Title:     spec.Title,
		})
	}
	return overview
}

// claimAchieve 服务端核验并领取一项仙途图鉴里程碑奖励，只发修行资源/丹药/灵药/器魂，绝不发游戏币。
func (sv *Save) claimAchieve(id string, now int64) ([]Ev, error) {
	if sv.Hero == nil || sv.Sect == nil {
		return nil, ErrUnavailable
	}
	spec := achieveIndex[id]
	if spec == nil {
		return nil, ErrAction
	}
	h, s := sv.Hero, sv.Sect
	if h.Achieves[id] > 0 {
		return nil, ErrUnavailable
	}
	prog, target := spec.eval(sv)
	if prog < max(target, 1) {
		return nil, ErrUnavailable
	}
	if spec.Reward.cappedByStock(s.Res) != spec.Reward || stockGain(h.Essence, spec.Essence) != spec.Essence || !s.canStoreDrops(spec.Pills, spec.Rare) {
		return nil, ErrItemLimit
	}
	if h.Achieves == nil {
		h.Achieves = map[string]int64{}
	}
	if now <= 0 {
		now = 1
	}
	h.Achieves[id] = now
	evs := []Ev{{K: "hero_achieve", S: id}}
	evs = append(evs, s.gain(spec.Reward)...)
	for _, pill := range PillKeys {
		if count := spec.Pills[pill]; count > 0 {
			s.Pills[pill] += count
			evs = append(evs, Ev{K: "pill", S: pill, N: count})
		}
	}
	for _, rare := range RareKeys {
		if count := spec.Rare[rare]; count > 0 {
			s.Rare[rare] += count
			evs = append(evs, Ev{K: "rare", S: rare, N: count})
		}
	}
	if spec.Essence > 0 {
		h.Essence += spec.Essence
		evs = append(evs, Ev{K: "hero_essence", N: spec.Essence})
	}
	return evs, nil
}

// setTitle 切换主角当前佩戴的图鉴称号；空字符串表示卸下（回退默认称号）。
func (sv *Save) setTitle(title string) error {
	if sv.Hero == nil {
		return ErrUnavailable
	}
	if title == "" {
		sv.Hero.Title = ""
		return nil
	}
	achieveId, ok := titleToAchieve[title]
	if !ok {
		return ErrAction
	}
	if sv.Hero.Achieves[achieveId] <= 0 {
		return ErrUnavailable
	}
	sv.Hero.Title = title
	return nil
}
