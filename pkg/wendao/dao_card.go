package wendao

import (
	"slices"
	"unicode/utf8"

	"github.com/QuantumNous/new-api/pkg/dungeon"
)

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
	equip, counts := h.previewEquipment()
	rank := DaoCardRankProjection{
		HeroClass: h.Class, HeroTitle: h.publicTitle(save.Sect), Transmog: h.activeTransmog(), Realm: h.Realm, Layer: h.Layer,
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
	// 与渡劫预演一致，六印齐全即展示圆满，即使旧档的境界落后。
	// 未集齐时不公开未解锁的孤印，斗法加成仍始终受当前境界限制。
	if h.Tribulation != nil && !slices.ContainsFunc(h.Tribulation.Trials[:], func(t TribulationTrial) bool { return t.Seal == nil }) {
		rank.DaoSeals = tribulationRealms
	} else {
		rank.DaoSeals = h.unlockedSealCount()
	}
	if b := h.hatchedBeast(h.BeastOut); b != nil {
		rank.BeastKind, rank.BeastStage, rank.BeastAwaken = b.Kind, b.Stage, b.Awaken
		rank.BeastResonance = b.resonates(counts)
	}
	return rank.publicFields()
}

// DaoCardViewFromSave 仅本人可见仙盟名和贡献。
func DaoCardViewFromSave(save *Save, week, allianceName string, allianceContribution int64) DaoCardView {
	view := DaoCardViewFromRank(DaoCardRankFromSave(save, week), week)
	if allianceName = publicAllianceName(allianceName); allianceName != "" {
		view.AllianceName, view.AllianceContribution = allianceName, max(allianceContribution, 0)
	}
	return view
}

// 盟名与创建时一样按字符计数，避免把合法的中文名当成超长字符串。
func publicAllianceName(name string) string {
	if !utf8.ValidString(name) || utf8.RuneCountInString(name) > AllianceNameMaxRunes {
		return ""
	}
	return name
}

func (b *Beast) validHatchedBeast() bool {
	return b != nil && b.Id > 0 && b.Hatch == 0 && containsBeastKind(b.Kind) &&
		b.Stage >= 0 && b.Stage < len(beastStages) && b.Awaken >= 0 && b.Awaken <= MaxBeastAwaken &&
		b.Bond >= 0 && b.Bond <= MaxBond
}

func (h *Hero) hatchedBeast(id int) *Beast {
	if id > 0 {
		for _, b := range h.Beasts {
			if b.validHatchedBeast() && b.Id == id {
				return b
			}
		}
	}
	return nil
}

// 排行记录也可能来自旧版本。只允许公开目录中的标识进入道牒。
func (r DaoCardRankProjection) publicFields() DaoCardRankProjection {
	if !dungeon.IsClass(r.HeroClass) {
		r.HeroClass = ""
	}
	if _, ok := titleToAchieve[r.HeroTitle]; !ok && r.HeroTitle != "" {
		titles := (&Hero{}).DaoTitleViews(nil)
		if !slices.ContainsFunc(titles, func(title DaoTitleView) bool { return title.Id == r.HeroTitle }) {
			r.HeroTitle = ""
		}
	}
	if _, ok := NpcSectOf(r.SectName); !ok {
		r.SectName = ""
	}
	if r.TowerWeek == "" {
		r.TowerWeekFloor = 0
	}
	r.Realm = min(max(0, r.Realm), MaxRealm)
	r.Layer = min(max(0, r.Layer), MaxLayer)
	r.SpiritTreeLevel = min(max(0, r.SpiritTreeLevel), len(treeThresholds))
	if !containsBeastKind(r.BeastKind) {
		r.BeastKind, r.BeastStage, r.BeastAwaken, r.BeastResonance = "", 0, 0, false
	}
	r.BeastStage = min(max(r.BeastStage, 0), len(beastStages)-1)
	r.BeastAwaken = min(max(r.BeastAwaken, 0), MaxBeastAwaken)
	return r
}

// DaoCardViewFromRank 从公开榜单投影构造道牒，绝不会触碰玩家完整存档。
func DaoCardViewFromRank(rank DaoCardRankProjection, week string) DaoCardView {
	rank = rank.publicFields()
	if transmogByID(rank.Transmog) == nil {
		rank.Transmog = defaultTransmog
	}
	activeSet := -1
	if rank.GearSetPieces >= 2 && rank.GearSetPieces <= len(EquipSlots) && rank.GearSetElement >= 0 && rank.GearSetElement < Elements {
		activeSet = rank.GearSetElement
	}
	towerWeek := rank.TowerWeekFloor
	if rank.TowerBestFloor <= 0 || week == "" || rank.TowerWeek != week {
		towerWeek = 0
	}
	return DaoCardView{
		Realm: rank.Realm, Layer: rank.Layer, Class: rank.HeroClass, Title: rank.HeroTitle,
		Seals: min(max(rank.DaoSeals, 0), tribulationRealms), GearScore: max(rank.GearScore, 0), ActiveSet: activeSet, Transmog: rank.Transmog,
		BeastKind: rank.BeastKind, BeastStage: rank.BeastStage, BeastAwaken: rank.BeastAwaken,
		BeastResonance: rank.BeastResonance, TowerBest: max(rank.TowerBestFloor, 0), TowerWeek: max(towerWeek, 0),
		CodexDone: min(max(rank.CodexDone, 0), DaoCardCodexTotal), CodexTotal: DaoCardCodexTotal,
		SpiritTreeLevel: rank.SpiritTreeLevel, Wins: max(rank.HeroWins, 0), SectName: rank.SectName,
	}
}
