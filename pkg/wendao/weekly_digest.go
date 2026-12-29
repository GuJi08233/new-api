package wendao

// WeeklyDigestAlliance is the small, already-authorized slice of alliance data
// that may be added to a player's own digest. It deliberately has no save or
// account fields and is never populated from another player's save.
type WeeklyDigestAlliance struct {
	Name         string
	Level        int
	Contribution int64
	Week         string
	WeekDamage   int64
	WeekAttacks  int
}

// WeeklyDigest is a derived, shareable projection of the current player's
// cultivation progress. It contains no currency, Rift state, or private
// account identifiers.
type WeeklyDigest struct {
	Week                 string `json:"week"`
	Realm                int    `json:"realm"`
	Layer                int    `json:"layer"`
	Title                string `json:"title"`
	Seals                int    `json:"seals"`
	TowerWeek            int    `json:"tower_week"`
	TowerBest            int    `json:"tower_best"`
	CodexDone            int    `json:"codex_done"`
	CodexTotal           int    `json:"codex_total"`
	RoadPoints           int    `json:"road_points"`
	RoadMaxPoints        int    `json:"road_max_points"`
	RoadTier             int    `json:"road_tier"`
	Activity             int    `json:"activity"`
	ActivityMax          int    `json:"activity_max"`
	SpiritTreeLevel      int    `json:"spirit_tree_level"`
	SectName             string `json:"sect_name,omitempty"`
	SectHall             int    `json:"sect_hall"`
	SectDisciples        int    `json:"sect_disciples"`
	ExpeditionClears     int    `json:"expedition_clears"`
	Manuals              int    `json:"manuals"`
	AllianceName         string `json:"alliance_name,omitempty"`
	AllianceLevel        int    `json:"alliance_level"`
	AllianceContribution int64  `json:"alliance_contribution"`
	AllianceWeekDamage   int64  `json:"alliance_week_damage"`
	AllianceWeekAttacks  int    `json:"alliance_week_attacks"`
	Verdict              string `json:"verdict"`
}

// WeeklyDigestFromSave derives the digest without mutating save. day is the
// current game-center day, week is its ISO week, and now is used only for the
// read-only spirit-tree projection.
func WeeklyDigestFromSave(save *Save, day, week string, now int64, alliance WeeklyDigestAlliance) WeeklyDigest {
	if week == "" || alliance.Week != week {
		alliance.WeekDamage, alliance.WeekAttacks = 0, 0
	}
	digest := WeeklyDigest{
		Week:                 week,
		CodexTotal:           DaoCardCodexTotal,
		RoadMaxPoints:        RoadMaxPoints,
		ActivityMax:          100,
		AllianceName:         publicAllianceName(alliance.Name),
		AllianceLevel:        max(alliance.Level, 0),
		AllianceContribution: max(alliance.Contribution, 0),
		AllianceWeekDamage:   max(alliance.WeekDamage, 0),
		AllianceWeekAttacks:  max(alliance.WeekAttacks, 0),
		Verdict:              "steady",
	}
	if save == nil {
		return digest
	}
	if save.Hero != nil {
		h := save.Hero
		digest.Realm = min(max(h.Realm, 0), MaxRealm)
		digest.Layer = min(max(h.Layer, 0), MaxLayer)
		digest.Title = h.publicTitle(save.Sect)
		digest.Seals = h.unlockedSealCount()
		if week != "" {
			digest.TowerWeek = max(h.TowerWeekFloor(week), 0)
		}
		digest.TowerBest = max(h.TowerBestFloor(), 0)
		digest.CodexDone = min(max(AchieveView(save).Done, 0), DaoCardCodexTotal)
		road := h.RoadView(RoadMonth(day))
		digest.RoadPoints = min(max(road.Points, 0), RoadMaxPoints)
		digest.RoadTier = min(max(road.Tier, 0), RoadTiers)
		if save.Sect != nil {
			snapshot := *h
			snapshot.Beasts = make([]*Beast, 0, len(h.Beasts))
			for _, b := range h.Beasts {
				if b != nil {
					snapshot.Beasts = append(snapshot.Beasts, b)
				}
			}
			activity := snapshot.activityChestsView(save.Sect, day)
			digest.Activity = min(max(activity.Points, 0), activity.MaxPoints)
			digest.ActivityMax = max(activity.MaxPoints, 100)
		}
		digest.SpiritTreeLevel = min(max(h.SpiritTreeView(now, day).Level, 0), 10)
		if h.Path != nil {
			if sect, ok := NpcSectOf(h.Path.Sect); ok {
				digest.SectName = sect.Id
			}
		}
	}
	if save.Sect != nil {
		digest.SectHall = min(max(save.Sect.Buildings[BuildingHall], 0), MaxBuildingLevel)
		for _, disciple := range save.Sect.Disciples {
			if disciple != nil {
				digest.SectDisciples++
			}
		}
		digest.ExpeditionClears = max(save.Sect.ExpeditionClears, 0)
		digest.Manuals = save.Sect.ManualCount()
		// 只带编号的旧周报可统计册数，不计入图鉴、温书或战力。
		if digest.Manuals == 0 && save.Sect.manualsUnlocked() {
			ids := make(map[int]bool)
			for _, m := range save.Sect.Manuals {
				if m != nil && m.Id > 0 && m.School == "" && m.Level == 0 {
					ids[m.Id] = true
				}
				if len(ids) == MaxSectManuals {
					break
				}
			}
			digest.Manuals = len(ids)
		}
	}
	digest.Verdict = weeklyDigestVerdict(save, digest)
	return digest
}

func weeklyDigestVerdict(save *Save, digest WeeklyDigest) string {
	if save == nil || save.Hero == nil {
		return "steady"
	}
	h := save.Hero
	beastScore := 0
	if beast := h.hatchedBeast(h.BeastOut); beast != nil {
		beastScore = min(max(beast.Stage, 0), len(beastStages)-1)*15 + min(max(beast.Awaken, 0), MaxBeastAwaken)*3
	}
	scores := [5]float64{
		float64(max(h.Stats.Breakthroughs, 0))*100 + float64(digest.Realm*10+digest.Layer),
		float64(digest.TowerWeek)*4 + float64(digest.TowerBest),
		float64(digest.SectHall*2+digest.SectDisciples+digest.Manuals*5) + float64(digest.ExpeditionClears)*8,
		float64(beastScore),
		float64(max(digest.RoadTier, 0) + digest.Activity/20),
	}
	best := 4
	for i := 0; i < len(scores); i++ {
		if scores[i] > scores[best] {
			best = i
		}
	}
	return [...]string{"breakthrough", "tower", "sect", "beast", "steady"}[best]
}
