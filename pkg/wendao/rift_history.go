package wendao

import (
	"cmp"
	"slices"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/pkg/doufa"
	"github.com/QuantumNous/new-api/pkg/dungeon"
)

const RiftHistoryLimit = 5

// RiftRecord 只保留结算快照。Floor 是到达的重数，Cleared 是打通的房间数。
type RiftRecord struct {
	At        int64
	Class     string
	Floor     int
	Cleared   int
	Crystals  int
	Synergies []string
	Abandoned bool
	Won       bool
}

// 存档用定长数组省去重复的键名，四系全开时五局仍小于 600 字节。
// 读写共用同一组字段指针，顺序属于存档格式。接口另用具名字段。
func (r *RiftRecord) fields() [8]any {
	return [8]any{&r.At, &r.Class, &r.Floor, &r.Cleared, &r.Crystals, &r.Synergies, &r.Abandoned, &r.Won}
}

func (r RiftRecord) MarshalJSON() ([]byte, error) {
	return common.Marshal(r.fields())
}

func (r *RiftRecord) UnmarshalJSON(data []byte) error {
	// 用切片读取实际列数。可选战报损坏时只丢弃这一条，避免影响整个问道存档。
	*r = RiftRecord{}
	var record RiftRecord
	fields := record.fields()
	row := fields[:]
	if err := common.Unmarshal(data, &row); err != nil || len(row) != len(fields) ||
		!dungeon.IsClass(record.Class) || record.At < 0 || (record.Won && record.Abandoned) {
		return nil
	}
	// 历史只允许目录内的羁绊，每系最多一次。坏行不占最近五局的位置。
	catalog := doufa.ComputeRiftSynergies(nil)
	if len(record.Synergies) > len(catalog) {
		return nil
	}
	for i, tag := range record.Synergies {
		if slices.Contains(record.Synergies[:i], tag) || !slices.ContainsFunc(catalog, func(s doufa.RiftSynergy) bool { return s.Tag == tag }) {
			return nil
		}
	}
	*r = record
	return nil
}

func (s *Save) normalizeRiftHistory() {
	s.RiftHistory = slices.DeleteFunc(s.RiftHistory, func(r RiftRecord) bool {
		return r.Floor < 1 || r.Class == "" || r.Cleared < 0 || r.Crystals < 0
	})
	// 同一秒结算的多局保留写入顺序，后结算的排在前面。
	slices.SortStableFunc(s.RiftHistory, func(a, b RiftRecord) int {
		return cmp.Compare(b.At, a.At)
	})
	if len(s.RiftHistory) > RiftHistoryLimit {
		s.RiftHistory = s.RiftHistory[:RiftHistoryLimit]
	}
}

// RecordRift 只在锁内结算成功后记录实际入账的道韵。通关判定与构筑战报一致。
func (s *Save) RecordRift(run *doufa.Run, at int64, crystals int, abandoned bool) {
	record := RiftRecord{
		At: at, Class: run.Class, Floor: run.Floor, Cleared: run.Cleared, Crystals: crystals,
		Synergies: []string{}, Abandoned: abandoned, Won: !abandoned && run.Floors() > 0,
	}
	for _, synergy := range run.Synergies() {
		if synergy.Tier > 0 {
			record.Synergies = append(record.Synergies, synergy.Tag)
		}
	}
	s.RiftHistory = append([]RiftRecord{record}, s.RiftHistory...)
	s.normalizeRiftHistory()
}
