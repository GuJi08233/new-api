package wendao

import (
	"maps"

	"github.com/QuantumNous/new-api/pkg/doufa"
)

// ArtifactCompareStats retains the original six comparison aliases for the
// golden vector. Defense and Crit are aliases for Vigor and Focus, not separate
// combat stats. Use CurrentMods and PreviewMods for actual journey effects.
type ArtifactCompareStats struct {
	Attack  int `json:"attack"`
	Defense int `json:"defense"`
	HP      int `json:"hp"`
	Speed   int `json:"speed"`
	Crit    int `json:"crit"`
	Block   int `json:"block"`
}

// ArtifactSetChange describes whether a 2-piece or 4-piece resonance is
// active before and after trying on a candidate.
type ArtifactSetChange struct {
	Element int  `json:"element"`
	Pieces  int  `json:"pieces"`
	Current bool `json:"current"`
	Preview bool `json:"preview"`
}

// ArtifactCompare is a read-only comparison between the current equipment and
// one candidate in the matching slot.  It contains both the total artifact
// score and GearRating's 0..100 build score because the page presents both
// values for different purposes.
type ArtifactCompare struct {
	Slot               string               `json:"slot"`
	CandidateID        int                  `json:"candidate_id"`
	Current            *GearView            `json:"current,omitempty"`
	Candidate          *GearView            `json:"candidate,omitempty"`
	CurrentMods        doufa.Mods           `json:"current_mods"`
	PreviewMods        doufa.Mods           `json:"preview_mods"`
	CurrentStats       ArtifactCompareStats `json:"current_stats"`
	PreviewStats       ArtifactCompareStats `json:"preview_stats"`
	Delta              ArtifactCompareStats `json:"delta"`
	CurrentSets        []EquipSetBonus      `json:"current_sets"`
	PreviewSets        []EquipSetBonus      `json:"preview_sets"`
	SetChanges         []ArtifactSetChange  `json:"set_changes"`
	CurrentScore       int                  `json:"current_score"`
	PreviewScore       int                  `json:"preview_score"`
	ScoreDelta         int                  `json:"score_delta"`
	CurrentRating      GearRating           `json:"current_rating"`
	PreviewRating      GearRating           `json:"preview_rating"`
	RatingScoreDelta   int                  `json:"rating_score_delta"`
	RecommendedUpgrade bool                 `json:"recommended_upgrade"`
}

// CompareArtifact previews a single replacement without changing the save.
// Invalid IDs and slots leave both sides of the comparison identical.
func CompareArtifact(h *Hero, id int) ArtifactCompare {
	current, counts := h.previewEquipment()
	currentRating := h.GearRating()
	preview, previewCounts, previewRating := current, counts, currentRating
	var slot string
	if h != nil && id > 0 {
		_, gear := h.gearByID(id)
		if gear != nil && isValidEquipSlot(gear.Slot) {
			slot = gear.Slot
			trial := *h
			trial.Equipped = make(map[string]int, len(h.Equipped)+1)
			maps.Copy(trial.Equipped, h.Equipped)
			trial.Equipped[slot] = id
			preview, previewCounts = trial.previewEquipment()
			previewRating = trial.GearRating()
		}
	}

	// Match EquipSummary's order. A four-piece set retains its two-piece bonus.
	changes := []ArtifactSetChange{}
	for element, count := range counts {
		for _, pieces := range []int{2, 4} {
			before, after := count >= pieces, previewCounts[element] >= pieces
			if before != after {
				changes = append(changes, ArtifactSetChange{
					Element: element, Pieces: pieces, Current: before, Preview: after,
				})
			}
		}
	}

	currentStats := artifactStats(current.TotalMods)
	previewStats := artifactStats(preview.TotalMods)
	delta := ArtifactCompareStats{
		Attack:  previewStats.Attack - currentStats.Attack,
		Defense: previewStats.Defense - currentStats.Defense,
		HP:      previewStats.HP - currentStats.HP,
		Speed:   previewStats.Speed - currentStats.Speed,
		Crit:    previewStats.Crit - currentStats.Crit,
		Block:   previewStats.Block - currentStats.Block,
	}
	result := ArtifactCompare{
		Slot:             slot,
		Current:          current.Equipped[slot],
		Candidate:        preview.Equipped[slot],
		CurrentMods:      current.TotalMods,
		PreviewMods:      preview.TotalMods,
		CurrentStats:     currentStats,
		PreviewStats:     previewStats,
		Delta:            delta,
		CurrentSets:      current.Sets,
		PreviewSets:      preview.Sets,
		SetChanges:       changes,
		CurrentScore:     current.Score,
		PreviewScore:     preview.Score,
		ScoreDelta:       preview.Score - current.Score,
		CurrentRating:    currentRating,
		PreviewRating:    previewRating,
		RatingScoreDelta: previewRating.Score - currentRating.Score,
	}
	if result.Candidate != nil {
		result.CandidateID = result.Candidate.Id
		result.RecommendedUpgrade = result.ScoreDelta > 0 || result.RatingScoreDelta > 0
	}
	return result
}

// CompareArtifactGear resolves the ID and slot against the bag. Only the
// owned item's attributes may contribute to the preview.
func CompareArtifactGear(h *Hero, candidate *Gear) ArtifactCompare {
	if h == nil || candidate == nil {
		return CompareArtifact(h, 0)
	}
	_, owned := h.gearByID(candidate.Id)
	if owned == nil || owned.Slot != candidate.Slot {
		return CompareArtifact(h, 0)
	}
	return CompareArtifact(h, candidate.Id)
}

func artifactStats(mods doufa.Mods) ArtifactCompareStats {
	return ArtifactCompareStats{
		Attack:  mods.Damage,
		Defense: mods.Vigor,
		HP:      mods.Vigor,
		Speed:   mods.Speed,
		Crit:    mods.Focus,
		Block:   mods.Ward,
	}
}
