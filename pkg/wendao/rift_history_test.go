package wendao

import (
	"math"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/pkg/doufa"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestRiftHistorySchema23AndOutcomes(t *testing.T) {
	save, err := ParseSave(`{"schema":23,"rift":{"crystals":17,"runs":4}}`)
	require.NoError(t, err)
	assert.Empty(t, save.RiftHistory)
	data, err := save.Encode()
	require.NoError(t, err)
	assert.NotContains(t, data, "rift_history")

	run := &doufa.Run{Class: "mage", Floor: 1, Cleared: 2, Blessings: []string{"edge", "reach", "swift", "swift", "vigor", "spring", "aegis"}}
	save.RecordRift(run, 100, 4, false) // 旧局没有启用羁绊
	run.UseSynergy, run.Floor = true, 2
	save.RecordRift(run, 101, 16, true)
	save.RecordRift(run, 101, 16, false)
	data, err = save.Encode()
	require.NoError(t, err)
	restored, err := ParseSave(data)
	require.NoError(t, err)
	assert.Equal(t, 23, restored.Schema)
	assert.Equal(t, 17, restored.Rift.Crystals)
	assert.Equal(t, 4, restored.Rift.Runs)
	assert.Equal(t, []RiftRecord{
		{At: 101, Class: "mage", Floor: 2, Cleared: 2, Crystals: 16, Synergies: []string{"sword", "vital"}, Won: true},
		{At: 101, Class: "mage", Floor: 2, Cleared: 2, Crystals: 16, Synergies: []string{"sword", "vital"}, Abandoned: true},
		{At: 100, Class: "mage", Floor: 1, Cleared: 2, Crystals: 4, Synergies: []string{}},
	}, restored.RiftHistory)
}

func TestRiftHistoryBoundedAndCompact(t *testing.T) {
	save, err := ParseSave("")
	require.NoError(t, err)
	empty, err := save.Encode()
	require.NoError(t, err)
	run := &doufa.Run{
		Class: "warrior", Floor: math.MaxInt32, Cleared: math.MaxInt32, Tribulation: doufa.MaxTribulation,
		UseSynergy: true, Blessings: []string{"edge", "reach", "focus", "haste", "vigor", "spring", "swift", "dash"},
	}
	for _, at := range []int64{1800000000, 1800000002, 1800000001, 1800000004, 1800000003, 1800000005} {
		save.RecordRift(run, at, run.Crystals(), true)
	}
	require.Len(t, save.RiftHistory, 5)
	for i, record := range save.RiftHistory {
		assert.Equal(t, int64(1800000005-i), record.At)
		assert.Equal(t, []string{"sword", "thunder", "vital", "wind"}, record.Synergies)
	}
	data, err := save.Encode()
	require.NoError(t, err)
	assert.Less(t, len(data)-len(empty), 600)
	restored, err := ParseSave(data)
	require.NoError(t, err)
	assert.Equal(t, save.RiftHistory, restored.RiftHistory)

	// 即使读到超长的战报，接口和下次存档也只保留最新五局。
	older := save.RiftHistory[0]
	older.At = 1
	oversized, err := common.Marshal(map[string]any{"schema": 23, "rift_history": append([]RiftRecord{older}, save.RiftHistory...)})
	require.NoError(t, err)
	restored, err = ParseSave(string(oversized))
	require.NoError(t, err)
	assert.Equal(t, save.RiftHistory, restored.RiftHistory)
}

func TestRiftHistoryDamagedEntryDoesNotBlockSave(t *testing.T) {
	// 战报是可选信息，单行损坏不应挡住读写存档，也不能挤掉较早的有效战报。
	const data = `{"schema":23,"rift":{"crystals":17,"runs":4},"rift_history":[
		[104,"mage",2,3,"bad",[],false,true],
		[103,"mage",2],
		null,
		[100,"ranger",2,3,18,["sword"],false,true]
	]}`
	save, err := ParseSave(data)
	require.NoError(t, err)
	require.Equal(t, []RiftRecord{
		{At: 100, Class: "ranger", Floor: 2, Cleared: 3, Crystals: 18, Synergies: []string{"sword"}, Won: true},
	}, save.RiftHistory)
	encoded, err := save.Encode()
	require.NoError(t, err)
	restored, err := ParseSave(encoded)
	require.NoError(t, err)
	assert.Equal(t, save.RiftHistory, restored.RiftHistory)
	assert.Equal(t, 17, restored.Rift.Crystals)
	assert.Equal(t, 4, restored.Rift.Runs)
}

func TestRiftHistoryDropsUnknownIdentifiersWithoutChangingProgress(t *testing.T) {
	const data = `{"schema":23,"rift":{"crystals":17,"runs":4},"rift_history":[
		[106,"private",2,3,18,[],false,true],
		[105,"mage",2,3,18,["private"],false,true],
		[104,"mage",2,3,18,["sword","sword"],false,true],
		[103,"mage",2,3,18,[],true,true],
		[102,"mage",2,3,18,["wind"],false,true]
	]}`
	save, err := ParseSave(data)
	require.NoError(t, err)
	require.Len(t, save.RiftHistory, 1)
	assert.Equal(t, int64(102), save.RiftHistory[0].At)
	assert.Equal(t, []string{"wind"}, save.RiftHistory[0].Synergies)
	assert.Equal(t, 17, save.Rift.Crystals)
	assert.Equal(t, 4, save.Rift.Runs)
}
