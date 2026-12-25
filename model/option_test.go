package model

import (
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/setting"
	"github.com/glebarez/sqlite"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

// TestUpdateOptionMapAppliesBooleanOptionsWithoutEnabledSuffix guards the
// dispatch gate in updateOptionMap: boolean options are only applied when the
// key ends with "Enabled" or is listed explicitly. A key that satisfies
// neither is silently persisted to the database while the in-memory flag stays
// at its default, so the feature it controls never turns on.
func TestUpdateOptionMapAppliesBooleanOptionsWithoutEnabledSuffix(t *testing.T) {
	original := common.IsHideModelMappingForUserEnabled()
	t.Cleanup(func() { common.SetHideModelMappingForUser(original) })
	common.SetHideModelMappingForUser(false)

	// updateOptionMap writes into the shared option map, which only exists
	// after InitOptionMap in a running server.
	if common.OptionMap == nil {
		common.OptionMap = make(map[string]string)
		t.Cleanup(func() { common.OptionMap = nil })
	}

	require.NoError(t, updateOptionMap("HideModelMappingForUser", "true"))
	assert.True(t, common.IsHideModelMappingForUserEnabled())
	assert.Equal(t, "true", common.OptionMap["HideModelMappingForUser"])

	require.NoError(t, updateOptionMap("HideModelMappingForUser", "false"))
	assert.False(t, common.IsHideModelMappingForUserEnabled())
}

func TestLoadOptionsUpgradesLegacyModelRequestRateLimitGroup(t *testing.T) {
	previousDB := DB
	db, err := gorm.Open(sqlite.Open(":memory:"), &gorm.Config{})
	require.NoError(t, err)
	DB = db
	require.NoError(t, db.AutoMigrate(&Option{}))
	sqlDB, err := db.DB()
	require.NoError(t, err)
	t.Cleanup(func() {
		DB = previousDB
		_ = sqlDB.Close()
	})

	prevGroups := setting.ModelRequestRateLimitGroup
	prevTokens := setting.ModelRequestRateLimitGroupTokens
	prevConc := setting.ModelRequestRateLimitGroupConcurrency
	common.OptionMapRWMutex.RLock()
	prevOptionMap := common.OptionMap
	common.OptionMapRWMutex.RUnlock()
	t.Cleanup(func() {
		setting.ModelRequestRateLimitMutex.Lock()
		setting.ModelRequestRateLimitGroup = prevGroups
		setting.ModelRequestRateLimitGroupTokens = prevTokens
		setting.ModelRequestRateLimitGroupConcurrency = prevConc
		setting.ModelRequestRateLimitMutex.Unlock()
		common.OptionMapRWMutex.Lock()
		common.OptionMap = prevOptionMap
		common.OptionMapRWMutex.Unlock()
	})

	require.NoError(t, DB.Create(&Option{
		Key:   "ModelRequestRateLimitGroup",
		Value: `{"default":[200,100],"vip":[0,1000]}`,
	}).Error)

	InitOptionMap()

	var saved Option
	require.NoError(t, DB.Where(&Option{Key: "ModelRequestRateLimitGroup"}).First(&saved).Error)
	_, changed, err := setting.NormalizeModelRequestRateLimitGroupJSON(saved.Value)
	require.NoError(t, err)
	assert.False(t, changed, "legacy 2-element JSON in DB must be upgraded to 4-element format")

	total, success, tokens, conc, found := setting.GetGroupRateLimitConfig("default")
	require.True(t, found)
	assert.Equal(t, 200, total)
	assert.Equal(t, 100, success)
	assert.EqualValues(t, 0, tokens)
	assert.Equal(t, 0, conc)

	total, success, tokens, conc, found = setting.GetGroupRateLimitConfig("vip")
	require.True(t, found)
	assert.Equal(t, 0, total)
	assert.Equal(t, 1000, success)
	assert.EqualValues(t, 0, tokens)
	assert.Equal(t, 0, conc)

	// Simulate another instance saving four fields after the replay SELECT.
	const newer = `{"vip":[20,10,800,3]}`
	require.NoError(t, db.Model(&Option{}).Where(&Option{Key: saved.Key}).Update("value", `{"vip":[20,10]}`).Error)
	updated := false
	require.NoError(t, db.Callback().Query().After("gorm:query").Register("test:concurrent_group_save", func(tx *gorm.DB) {
		if !updated && tx.Statement.Table == "options" {
			updated = true
			require.NoError(t, db.Model(&Option{}).Where(&Option{Key: saved.Key}).Update("value", newer).Error)
		}
	}))
	loadOptionsFromDatabase()
	require.True(t, updated)
	value, err := ReadOptionValue(saved.Key)
	require.NoError(t, err)
	assert.Equal(t, newer, value)
	assert.Equal(t, newer, common.OptionMap[saved.Key])
	_, _, tokens, conc, found = setting.GetGroupRateLimitConfig("vip")
	require.True(t, found)
	assert.EqualValues(t, 800, tokens)
	assert.Equal(t, 3, conc)
}

func TestModelRateLimitSnapshotDuringPublish(t *testing.T) {
	old := setting.GetModelRateLimitSnapshot()
	groups := setting.ModelRequestRateLimitGroup2JSONString()
	oldOptions := common.OptionMap
	common.OptionMap = make(map[string]string)
	t.Cleanup(func() {
		common.OptionMap = oldOptions
		setting.ModelRequestRateLimitEnabled = old.Enabled
		setting.ModelRequestRateLimitDurationMinutes = int(old.DurationSeconds / 60)
		setting.ModelRequestRateLimitCount, setting.ModelRequestRateLimitSuccessCount = old.Default.Total, old.Default.Success
		setting.ModelRequestRateLimitTokenCount, setting.ModelRequestRateLimitConcurrency = old.Default.Tokens, old.Default.Concurrency
		require.NoError(t, setting.UpdateModelRequestRateLimitGroupByJSONString(groups))
	})
	versions := []map[string]string{
		{"ModelRequestRateLimitEnabled": "true", "ModelRequestRateLimitDurationMinutes": "1", "ModelRequestRateLimitCount": "11", "ModelRequestRateLimitSuccessCount": "12", "ModelRequestRateLimitTokenCount": "13", "ModelRequestRateLimitConcurrency": "14", "ModelRequestRateLimitGroup": `{"A":[15,16,17,18]}`},
		{"ModelRequestRateLimitEnabled": "false", "ModelRequestRateLimitDurationMinutes": "2", "ModelRequestRateLimitCount": "21", "ModelRequestRateLimitSuccessCount": "22", "ModelRequestRateLimitTokenCount": "23", "ModelRequestRateLimitConcurrency": "24", "ModelRequestRateLimitGroup": `{"A":[25,26,27,28]}`},
	}
	require.NoError(t, publishOptions(versions[0]))
	done := make(chan error, 1)
	go func() {
		for i := range 32 {
			if err := publishOptions(versions[1-i%2]); err != nil {
				done <- err
				return
			}
		}
		done <- nil
	}()
	for range 32 {
		s := setting.GetModelRateLimitSnapshot()
		group, ok := s.LimitsForGroup("A")
		assert.True(t, ok)
		if s.Enabled {
			assert.EqualValues(t, 60, s.DurationSeconds)
			assert.Equal(t, setting.ModelRequestLimits{Total: 11, Success: 12, Tokens: 13, Concurrency: 14}, s.Default)
			assert.Equal(t, setting.ModelRequestLimits{Total: 15, Success: 16, Tokens: 17, Concurrency: 18}, group)
		} else {
			assert.EqualValues(t, 120, s.DurationSeconds)
			assert.Equal(t, setting.ModelRequestLimits{Total: 21, Success: 22, Tokens: 23, Concurrency: 24}, s.Default)
			assert.Equal(t, setting.ModelRequestLimits{Total: 25, Success: 26, Tokens: 27, Concurrency: 28}, group)
		}
	}
	require.NoError(t, <-done)
}
