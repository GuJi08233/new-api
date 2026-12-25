package wendao

import "unicode/utf8"

// DaoCardCodexTotal 是问道仙途图鉴的固定总数。道牒只展示进度，不下发图鉴明细。
const DaoCardCodexTotal = 50

// DaoCardView 是可公开分享的轻量身份投影。它只包含长期成就，不包含资源、游戏币、日志或任何局内状态。
type DaoCardView struct {
	Realm                int    `json:"realm"`
	Layer                int    `json:"layer"`
	Class                string `json:"class"`
	Title                string `json:"title"`
	Seals                int    `json:"seals"`
	GearScore            int    `json:"gear_score"`
	ActiveSet            int    `json:"active_set"`
	Transmog             string `json:"transmog"`
	BeastKind            string `json:"beast_kind"`
	BeastStage           int    `json:"beast_stage"`
	BeastAwaken          int    `json:"beast_awaken"`
	BeastResonance       bool   `json:"beast_resonance"`
	TowerBest            int    `json:"tower_best"`
	TowerWeek            int    `json:"tower_week"`
	CodexDone            int    `json:"codex_done"`
	CodexTotal           int    `json:"codex_total"`
	SpiritTreeLevel      int    `json:"spirit_tree_level"`
	Wins                 int    `json:"wins"`
	SectName             string `json:"sect_name"`
	AllianceName         string `json:"alliance_name,omitempty"`
	AllianceContribution int64  `json:"alliance_contribution,omitempty"`
}

// DaoCardRankProjection 是 WendaoRank 为公开道牒保留的字段。它刻意不带 GameSave.Data。
type DaoCardRankProjection struct {
	HeroClass       string
	HeroTitle       string
	Transmog        string
	Realm           int
	Layer           int
	DaoSeals        int
	GearScore       int
	GearSetElement  int
	GearSetPieces   int
	BeastKind       string
	BeastStage      int
	BeastAwaken     int
	BeastResonance  bool
	TowerBestFloor  int
	TowerWeekFloor  int
	TowerWeek       string
	CodexDone       int
	SpiritTreeLevel int
	HeroWins        int
	SectName        string
}

// DaoCardRankFromSave 在本人读档或写榜时计算同一份长期进度，不保存仙盟信息。
func DaoCardRankFromSave(save *Save, week string) DaoCardRankProjection {
	if save == nil || save.Hero == nil {
		return DaoCardRankProjection{}
	}
	h := save.Hero
	equip, counts := h.equipSummary()
	rank := DaoCardRankProjection{
		HeroClass: h.Class, HeroTitle: h.DaoTitleViews(save.Sect).displayed(h.Title), Transmog: h.activeTransmog(), Realm: h.Realm, Layer: h.Layer,
		HeroWins: h.Stats.Wins, GearScore: equip.Score,
		TowerBestFloor: h.TowerBestFloor(), TowerWeekFloor: h.TowerWeekFloor(week), TowerWeek: week,
		SpiritTreeLevel: h.SpiritTreeView(h.Last, h.Day).Level,
	}
	// 榜单只需完成数，无需分配整份图鉴明细和称号列表。
	for i := range achieveSpecs {
		progress, target, _ := achieveSpecs[i].progress(save)
		if progress == target {
			rank.CodexDone++
		}
	}
	for _, set := range equip.Sets {
		if set.Pieces > rank.GearSetPieces || (set.Pieces == rank.GearSetPieces && set.Element < rank.GearSetElement) {
			rank.GearSetElement, rank.GearSetPieces = set.Element, set.Pieces
		}
	}
	if h.Path != nil {
		rank.SectName = h.Path.Sect
	}
	if h.Tribulation != nil {
		for _, trial := range h.Tribulation.Trials {
			if trial.Seal != nil {
				rank.DaoSeals++
			}
		}
	}
	if h.BeastOut > 0 {
		if b := h.beast(h.BeastOut); b != nil && b.Hatch == 0 {
			rank.BeastKind, rank.BeastStage, rank.BeastAwaken = b.Kind, b.Stage, b.Awaken
			rank.BeastResonance = b.resonates(counts)
		}
	}
	return rank
}

// DaoCardViewFromSave 仅本人可见仙盟名和贡献。
func DaoCardViewFromSave(save *Save, week, allianceName string, allianceContribution int64) DaoCardView {
	view := DaoCardViewFromRank(DaoCardRankFromSave(save, week), week)
	if allianceName != "" && utf8.RuneCountInString(allianceName) <= AllianceNameMaxRunes {
		view.AllianceName, view.AllianceContribution = allianceName, allianceContribution
	}
	return view
}

// 道牒只传短标识。SQLite 不强制 varchar 长度，超长的异常值不能进入分享内容。
func daoCardID(id string, maxBytes int) string {
	if len(id) > maxBytes {
		return ""
	}
	return id
}

// DaoCardViewFromRank 从公开榜单投影构造道牒，绝不会触碰玩家完整存档。
func DaoCardViewFromRank(rank DaoCardRankProjection, week string) DaoCardView {
	if transmogByID(rank.Transmog) == nil {
		rank.Transmog = defaultTransmog
	}
	activeSet := -1
	if rank.GearSetPieces >= 2 {
		activeSet = rank.GearSetElement
	}
	towerWeek := rank.TowerWeekFloor
	if rank.TowerBestFloor <= 0 || week == "" || rank.TowerWeek != week {
		towerWeek = 0
	}
	return DaoCardView{
		Realm: rank.Realm, Layer: rank.Layer, Class: daoCardID(rank.HeroClass, 24), Title: daoCardID(rank.HeroTitle, 48),
		Seals: min(max(rank.DaoSeals, 0), tribulationRealms), GearScore: max(rank.GearScore, 0), ActiveSet: activeSet, Transmog: rank.Transmog,
		BeastKind: daoCardID(rank.BeastKind, 24), BeastStage: max(rank.BeastStage, 0), BeastAwaken: min(max(rank.BeastAwaken, 0), MaxBeastAwaken),
		BeastResonance: rank.BeastResonance, TowerBest: max(rank.TowerBestFloor, 0), TowerWeek: max(towerWeek, 0),
		CodexDone: min(max(rank.CodexDone, 0), DaoCardCodexTotal), CodexTotal: DaoCardCodexTotal,
		SpiritTreeLevel: max(rank.SpiritTreeLevel, 0), Wins: max(rank.HeroWins, 0), SectName: daoCardID(rank.SectName, 32),
	}
}
