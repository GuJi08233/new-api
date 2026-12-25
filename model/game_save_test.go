package model

import (
	"errors"
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestGameSaveReadByUserAndGame(t *testing.T) {
	truncateTables(t)
	saves := []GameSave{
		{UserId: 42, Game: "wendao", Data: "甲"},
		{UserId: 42, Game: "other", Data: "乙"},
		{UserId: 43, Game: "wendao", Data: "丙"},
	}
	require.NoError(t, DB.Create(&saves).Error)
	for _, save := range saves {
		data, err := GetGameSave(save.UserId, save.Game)
		require.NoError(t, err)
		assert.Equal(t, save.Data, data)
	}
	data, err := GetGameSave(43, "other")
	require.NoError(t, err)
	assert.Empty(t, data)
}

func TestGameSaveMetricsAndSoftSizeWarning(t *testing.T) {
	truncateTables(t)
	const game = "metrics"
	const threshold = 64 * 1024
	// JSON 包含多字节字符，按 UTF-8 字节数而非字符数计量。
	atLimit := `{"data":"` + strings.Repeat("a", threshold-len(`{"data":"道"}`)) + `道"}`
	overLimit := " " + atLimit
	larger := "  " + atLimit
	before := GameSaveMetricsSnapshot()
	_, err := UpdateGameSave(41, game, func(string) (string, error) { return atLimit, nil })
	require.NoError(t, err)
	at := GameSaveMetricsSnapshot()
	assert.Equal(t, before.Writes+1, at.Writes)
	assert.Equal(t, before.OversizeWrites, at.OversizeWrites)
	assert.Equal(t, max(before.MaxJSONBytes, int64(threshold)), at.MaxJSONBytes)

	_, err = UpdateGameSave(41, game, func(string) (string, error) { return overLimit, nil })
	require.NoError(t, err)
	require.NoError(t, UpdateTwoGameSaves(42, 41, game, func(a, b string) (string, string, error) {
		assert.Empty(t, a)
		assert.Equal(t, overLimit, b)
		return larger, atLimit, nil
	}))
	after := GameSaveMetricsSnapshot()
	assert.Equal(t, before.Transactions+3, after.Transactions)
	assert.Equal(t, before.Writes+4, after.Writes)
	assert.Equal(t, before.OversizeWrites+2, after.OversizeWrites)
	assert.Equal(t, max(before.MaxJSONBytes, int64(threshold+2)), after.MaxJSONBytes)
	assert.Greater(t, after.TotalDuration, before.TotalDuration)
	assert.Positive(t, after.MaxDuration)
	assert.GreaterOrEqual(t, after.MaxDuration, before.MaxDuration)
	assert.LessOrEqual(t, after.MaxDuration, after.TotalDuration)

	rejected := errors.New("cancelled")
	err = UpdateTwoGameSaves(41, 42, game, func(string, string) (string, string, error) {
		return larger, larger, rejected
	})
	require.ErrorIs(t, err, rejected)
	assert.Equal(t, after, GameSaveMetricsSnapshot())
	for id, want := range map[int]string{41: atLimit, 42: larger} {
		got, err := GetGameSave(id, game)
		require.NoError(t, err)
		assert.Equal(t, want, got)
	}
}

func TestGameSaveConcurrentMetrics(t *testing.T) {
	truncateTables(t)
	const game = "metrics-concurrent"
	large := `"` + strings.Repeat("a", 64*1024) + `"`
	before := GameSaveMetricsSnapshot()
	start := make(chan struct{})
	done := make(chan error, 2)
	go func() {
		<-start
		_, err := UpdateGameSave(51, game, func(string) (string, error) { return large, nil })
		done <- err
	}()
	go func() {
		<-start
		done <- UpdateTwoGameSaves(52, 53, game, func(string, string) (string, string, error) {
			return "{}", large, nil
		})
	}()
	close(start)
	first := <-done
	during := GameSaveMetricsSnapshot()
	second := <-done
	require.NoError(t, first)
	require.NoError(t, second)
	after := GameSaveMetricsSnapshot()
	assert.GreaterOrEqual(t, during.Writes, before.Writes+1)
	assert.LessOrEqual(t, during.Writes, after.Writes)
	assert.Equal(t, before.Transactions+2, after.Transactions)
	assert.Equal(t, before.Writes+3, after.Writes)
	assert.Equal(t, before.OversizeWrites+2, after.OversizeWrites)
	assert.Equal(t, max(before.MaxJSONBytes, int64(len(large))), after.MaxJSONBytes)
}
