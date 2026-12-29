package wendao

import (
	"slices"
	"strings"
	"unicode/utf8"

	"github.com/QuantumNous/new-api/pkg/doufa"
	"github.com/QuantumNous/new-api/pkg/dungeon"
)

// 战斗配装方案：将主角当前的四槽位本命法器、出战武器、法术与灵兽保存为至多 3 套方案，支持一键切换；
// 被任意方案引用的法器会受到「方案保护」，不会被一键批量熔炼误删。

const (
	// MaxBuildPresets 是流派配装方案的槽位数量。
	MaxBuildPresets = 3
	// MaxBuildPresetName 是配装方案名称的最大字符数(按 Unicode 字符计)。
	MaxBuildPresetName = 12
)

// BuildPreset 是一套保存好的流派战斗配装方案。
type BuildPreset struct {
	Name    string         `json:"name,omitempty"`
	Equip   map[string]int `json:"equip,omitempty"`   // slot -> gear ID
	Weapons []string       `json:"weapons,omitempty"` // 1..2 weapon IDs
	Skill   string         `json:"skill,omitempty"`
	Beast   int            `json:"beast,omitempty"` // beast ID (0 = none)
}

func (h *Hero) buildPreset(index int) *BuildPreset {
	if h == nil || index < 0 || index >= len(h.BuildPresets) {
		return nil
	}
	return h.BuildPresets[index]
}

// IsGearInPreset 返回指定编号的法器是否被任意已保存的战斗配装方案引用。
func (h *Hero) IsGearInPreset(gearId int) bool {
	if h == nil || gearId <= 0 {
		return false
	}
	for _, p := range h.BuildPresets {
		if p == nil {
			continue
		}
		for _, id := range p.Equip {
			if id == gearId {
				return true
			}
		}
	}
	return false
}

// SavedBuildPresetCount 返回主角当前已保存的非空战斗配装方案数量。
func (h *Hero) SavedBuildPresetCount() int {
	if h == nil {
		return 0
	}
	count := 0
	for _, p := range h.BuildPresets[:min(len(h.BuildPresets), MaxBuildPresets)] {
		// 旧方案可能早于现有法术名和持有记录，应用时再核对当前持有状态。
		if p == nil || p.Skill == "" || len(p.Weapons) < 1 || len(p.Weapons) > 2 || !doufa.HasWeapon(p.Weapons[0]) {
			continue
		}
		if len(p.Weapons) == 2 && (p.Weapons[0] == p.Weapons[1] || !doufa.HasWeapon(p.Weapons[1])) {
			continue
		}
		count++
	}
	return count
}

// saveBuildPreset 将主角当前的穿戴法器、出战武器与法术、出战灵兽快照保存到第 index(0..2) 个方案槽位。
func (h *Hero) saveBuildPreset(index int, name string) error {
	name = strings.TrimSpace(name)
	if index < 0 || index >= MaxBuildPresets || utf8.RuneCountInString(name) > MaxBuildPresetName || strings.ContainsAny(name, "\r\n\t") {
		return ErrAction
	}
	equip := map[string]int{}
	for _, slot := range EquipSlots {
		id := h.Equipped[slot]
		if id <= 0 {
			continue
		}
		if _, g := h.gearByID(id); g != nil && g.Slot == slot {
			equip[slot] = id
		}
	}
	if len(equip) == 0 {
		equip = nil
	}
	loadout := h.Loadout()
	beast := 0
	if h.BeastOut > 0 {
		if !h.isBeastPatrolling(h.BeastOut) && h.hatchedBeast(h.BeastOut) != nil {
			beast = h.BeastOut
		}
	}
	for len(h.BuildPresets) <= index {
		h.BuildPresets = append(h.BuildPresets, nil)
	}
	h.BuildPresets[index] = &BuildPreset{
		Name:    name,
		Equip:   equip,
		Weapons: slices.Clone(loadout.Weapons),
		Skill:   loadout.Skill,
		Beast:   beast,
	}
	return nil
}

// applyBuildPreset 一键应用第 index(0..2) 个战斗配装方案：
// 1. 按方案恢复仍存在于行囊中的本命法器(未在方案中的槽位卸空，已熔炼法器安全跳过)；
// 2. 出战武器与法术必须全部有效，否则整套方案不生效；
// 3. 若方案灵兽为 0 则撤下灵兽，否则在仍拥有且已孵化时切换出战。
func (h *Hero) applyBuildPreset(index int) ([]Ev, error) {
	if index < 0 || index >= MaxBuildPresets {
		return nil, ErrAction
	}
	p := h.buildPreset(index)
	if p == nil {
		return nil, ErrUnavailable
	}
	if !dungeon.IsClass(h.Class) {
		return nil, ErrAction
	}
	if p.Beast != 0 && h.isBeastPatrolling(p.Beast) {
		return nil, ErrUnavailable
	}

	nextEquip := map[string]int{}
	for _, slot := range EquipSlots {
		id := p.Equip[slot]
		if id <= 0 {
			continue
		}
		if _, g := h.gearByID(id); g != nil && g.Slot == slot {
			nextEquip[slot] = id
		}
	}
	// Equip 校验通过才写入配置，成功后再切换法器与灵兽。
	if err := h.Equip(p.Weapons, p.Skill); err != nil {
		return nil, err
	}
	h.Equipped = nextEquip

	if p.Beast == 0 {
		h.BeastOut = 0
	} else if h.hatchedBeast(p.Beast) != nil {
		h.BeastOut = p.Beast
	}

	return []Ev{{K: "build_preset", N: index}}, nil
}

// deleteBuildPreset 清除第 index(0..2) 个战斗配装方案槽位，并裁去末尾空槽。
func (h *Hero) deleteBuildPreset(index int) error {
	if index < 0 || index >= MaxBuildPresets {
		return ErrAction
	}
	if h.buildPreset(index) == nil {
		return ErrUnavailable
	}
	h.BuildPresets[index] = nil
	for len(h.BuildPresets) > 0 && h.BuildPresets[len(h.BuildPresets)-1] == nil {
		h.BuildPresets = h.BuildPresets[:len(h.BuildPresets)-1]
	}
	return nil
}
