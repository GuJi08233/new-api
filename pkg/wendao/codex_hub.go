package wendao

import (
	"math"
	"math/bits"
	"sort"
)

// CodexHubTarget is a regular in-game navigation target.  It is part of the
// derived response so the client can open the owning module without another
// rules request or a hard-coded module map.
type CodexHubTarget struct {
	Part string `json:"part"`
	Tab  string `json:"tab,omitempty"`
	View string `json:"view,omitempty"`
}

// CodexHubDimension is one of the collectible progress dimensions shown by
// the museum overview.  Every value is calculated from the current save and
// is deliberately absent from the save schema itself.
type CodexHubDimension struct {
	Key       string         `json:"key"`
	Collected int            `json:"collected"`
	Total     int            `json:"total"`
	Percent   int            `json:"percent"`
	Target    CodexHubTarget `json:"target"`
}

// CodexHubHint is a deterministic, one-tap suggestion for the next easy
// dimension to advance.
type CodexHubHint struct {
	Key       string         `json:"key"`
	Collected int            `json:"collected"`
	Total     int            `json:"total"`
	Percent   int            `json:"percent"`
	Target    CodexHubTarget `json:"target"`
}

// CodexHubView is the pure derived museum overview.  It is sent alongside
// HeroView and never participates in Save encoding or mutation.
type CodexHubView struct {
	Dimensions []CodexHubDimension `json:"dimensions"`
	Collected  int                 `json:"collected"`
	Total      int                 `json:"total"`
	Percent    int                 `json:"percent"`
	Rank       int                 `json:"rank"`
	NextHints  []CodexHubHint      `json:"next_hints"`
}

type codexHubProgress struct {
	key       string
	collected int
	total     int
	target    CodexHubTarget
}

var codexHubTargets = [...]CodexHubTarget{
	{Part: "world", View: "travel"},
	{Part: "world", View: "travel"},
	{Part: "journey", Tab: "gear"},
	{Part: "cave", View: "beasts"},
	{Part: "cave", View: "meridian"},
	{Part: "journey", Tab: "codex"},
	{Part: "sect", Tab: "garden"},
	{Part: "sect", Tab: "overview"},
}

// codexHubPercent uses half-up integer rounding, matching the percentages
// already shown by the front end while keeping small dimensions legible.
func codexHubPercent(collected, total int) int {
	if total <= 0 {
		return 0
	}
	collected = min(max(collected, 0), total)
	return min(100, max(0, int(math.Round(float64(collected)*100/float64(total)))))
}

func codexHubDimensionOf(progress codexHubProgress) CodexHubDimension {
	progress.total = max(progress.total, 0)
	progress.collected = min(max(progress.collected, 0), progress.total)
	return CodexHubDimension{
		Key: progress.key, Collected: progress.collected, Total: progress.total,
		Percent: codexHubPercent(progress.collected, progress.total), Target: progress.target,
	}
}

// CodexHubView derives the eight museum dimensions from existing Hero and
// Sect state.  GardenAlmanac and Manuals remain zero-progress until a real
// sect has been founded, while their fixed catalogue totals keep the response
// shape stable for every save.
func (h *Hero) CodexHubView(s *Sect, now int64) CodexHubView {
	view := CodexHubView{
		Dimensions: make([]CodexHubDimension, 0, len(codexHubTargets)),
		NextHints:  make([]CodexHubHint, 0, 3),
	}
	if h == nil {
		return view
	}

	affix := h.AffixCodexView()
	var companions Hero
	for _, b := range h.Beasts {
		if b.validHatchedBeast() {
			companions.Beasts = append(companions.Beasts, b)
		}
	}
	bonds := companions.BeastBondsView()
	meridian := h.MeridianSummary()
	titles := h.DaoTitleViews(s)
	progress := []codexHubProgress{
		{key: "travel_atlas", collected: bits.OnesCount32(h.AtlasMask & 0x777777), total: len(Regions) * 3, target: codexHubTargets[0]},
		{key: "gazette", collected: bits.OnesCount16(h.GazetteMask & gazetteAll), total: len(gazetteArticles), target: codexHubTargets[1]},
		{key: "affix_codex", collected: affix.FamilyCount, total: len(affix.Families), target: codexHubTargets[2]},
		{key: "beast_bonds", collected: len(bonds.CurrentActiveIds), total: len(bonds.Bonds), target: codexHubTargets[3]},
		{key: "meridian", collected: meridian.TotalLevels, total: meridian.MaxLevels, target: codexHubTargets[4]},
		{key: "dao_titles", collected: countUnlockedDaoTitles(titles), total: len(titles), target: codexHubTargets[5]},
	}
	gardenCollected, manuals := 0, 0
	if s != nil && s.IsFounded() {
		almanac := s.GardenAlmanacView(now)
		for _, entry := range almanac.Entries {
			if entry.Count > 0 {
				gardenCollected++
			}
		}
		manuals = s.ManualCount()
	}
	progress = append(progress,
		codexHubProgress{key: "garden_almanac", collected: gardenCollected, total: len(Crops), target: codexHubTargets[6]},
		codexHubProgress{key: "manuals", collected: min(manuals, MaxSectManuals), total: MaxSectManuals, target: codexHubTargets[7]},
	)

	for _, item := range progress {
		dimension := codexHubDimensionOf(item)
		view.Dimensions = append(view.Dimensions, dimension)
		view.Collected += dimension.Collected
		view.Total += dimension.Total
	}
	view.Percent = codexHubPercent(view.Collected, view.Total)
	view.Rank = min(view.Percent/25, 4)

	// Stable order is part of the response contract.  The ratio makes a small
	// nearly-complete dimension outrank a large dimension with the same raw gap,
	// and the original dimension order breaks ties deterministically.
	hints := make([]struct {
		dimension CodexHubDimension
		gap       int
		order     int
	}, 0, len(view.Dimensions))
	for order, dimension := range view.Dimensions {
		if dimension.Collected >= dimension.Total || dimension.Total <= 0 {
			continue
		}
		gap := dimension.Total - dimension.Collected
		gap = (gap*100 + dimension.Total - 1) / dimension.Total
		hints = append(hints, struct {
			dimension CodexHubDimension
			gap       int
			order     int
		}{dimension: dimension, gap: gap, order: order})
	}
	sort.SliceStable(hints, func(i, j int) bool {
		if hints[i].gap != hints[j].gap {
			return hints[i].gap < hints[j].gap
		}
		return hints[i].order < hints[j].order
	})
	for _, hint := range hints[:min(3, len(hints))] {
		view.NextHints = append(view.NextHints, CodexHubHint{
			Key: hint.dimension.Key, Collected: hint.dimension.Collected, Total: hint.dimension.Total,
			Percent: hint.dimension.Percent, Target: hint.dimension.Target,
		})
	}
	return view
}

// CodexHubView returns the same derived overview from a complete save.  The
// convenience wrapper mirrors other save-level read models and keeps callers
// from reaching into Hero/Sect when they already have a Save.
func (sv *Save) CodexHubView(now int64) CodexHubView {
	if sv == nil || sv.Hero == nil {
		return CodexHubView{Dimensions: []CodexHubDimension{}, NextHints: []CodexHubHint{}}
	}
	return sv.Hero.CodexHubView(sv.Sect, now)
}

func countUnlockedDaoTitles(titles DaoTitles) int {
	count := 0
	for _, title := range titles {
		if title.Unlocked {
			count++
		}
	}
	return count
}
