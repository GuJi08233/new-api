package model

import (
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
