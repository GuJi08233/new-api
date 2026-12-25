package controller

import (
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/wendao"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

const journeyMemoirURL = "/api/game/wendao/memoir"

func TestWendaoJourneyMemoirSelfOnly(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	player := env.player(777, gameTestIpA)
	other := env.player(0, gameTestIpB)
	id := player.user.Id
	editWendao(t, player, func(save *wendao.Save) {
		save.Hero = &wendao.Hero{
			Realm: 4, Layer: 6, Title: "dao_starwalker", AtlasMask: 0xf,
			Tower: &wendao.StarTower{BestFloor: 17}, Essence: 993383,
			Path: &wendao.Path{Sect: strings.Repeat("private", 600)},
		}
		save.Sect = wendao.NewSect(3, 0)
		save.Sect.MentorRecords = []wendao.MentorRecord{{Day: "2026-12-24"}}
		save.Rift.BestTribulation = 3
	})
	editWendao(t, other, func(save *wendao.Save) {
		save.Hero = &wendao.Hero{Realm: 6, Layer: 9, Title: "star_walker"}
	})
	alliance := model.SectAlliance{Name: "青岚", LeaderId: id, Level: 4, Members: 1}
	require.NoError(t, env.db.Create(&alliance).Error)
	require.NoError(t, env.db.Create(&model.SectAllianceMember{UserId: id, AllianceId: alliance.Id}).Error)
	before, err := model.GetGameSave(id, wendao.SaveKey)
	require.NoError(t, err)

	// 记录实际读档的用户参数，防止先读目标玩家再丢弃结果。
	reads := 0
	const hook = "test:memoir_reads"
	require.NoError(t, env.db.Callback().Query().After("gorm:query").Register(hook, func(tx *gorm.DB) {
		if tx.Statement.Schema == nil || tx.DryRun {
			return
		}
		switch tx.Statement.Schema.Name {
		case "GameSave":
			reads++
			assert.Contains(t, tx.Statement.Vars, id)
			assert.NotContains(t, tx.Statement.Vars, other.user.Id)
			assert.LessOrEqual(t, tx.RowsAffected, int64(1))
		case "GameCoinAccount", "WendaoRank":
			assert.Failf(t, "unexpected read", "accessed %s", tx.Statement.Schema.Name)
		}
	}))
	rec := player.send(http.MethodGet, journeyMemoirURL+"?user_id="+strconv.Itoa(other.user.Id), nil)
	require.NoError(t, env.db.Callback().Query().Remove(hook))
	assert.Equal(t, 1, reads)
	assert.Contains(t, rec.Header().Get("Cache-Control"), "no-store")
	data := projectionResponse(t, rec)
	assert.Less(t, rec.Body.Len(), 3000)
	t.Logf("memoir response including envelope: %d bytes", rec.Body.Len())
	assert.NotRegexp(t, `(?i)coin|balance|reward|rift|abyss|tribulation|loot|stone|essence|private|user_id|993383`, rec.Body.String())
	assert.Equal(t, "dao_starwalker", data["title"])
	assert.Equal(t, "sword", data["persona"])
	assert.Len(t, data["radar"], 5)
	require.IsType(t, []any{}, data["chapters"])
	require.Len(t, data["chapters"], 10)
	chapters := data["chapters"].([]any)
	assert.Equal(t, map[string]any{"id": "realm", "done": true, "stats": map[string]any{"realm": 4.0, "layer": 6.0}}, chapters[0])
	assert.Equal(t, map[string]any{"id": "alliance", "done": true, "stats": map[string]any{"level": 4.0}}, chapters[8])
	after, err := model.GetGameSave(id, wendao.SaveKey)
	require.NoError(t, err)
	assert.Equal(t, before, after)
	assert.Equal(t, 777.0, player.balance())
}

func TestWendaoJourneyMemoirEmptyAndNewerSave(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	player := env.player(0, gameTestIpA)
	data := player.ok(http.MethodGet, journeyMemoirURL, nil)
	assert.Equal(t, "wanderer", data["persona"])
	assert.Len(t, data["chapters"], 10)
	var count int64
	require.NoError(t, env.db.Model(&model.GameSave{}).Where("user_id = ?", player.user.Id).Count(&count).Error)
	assert.Zero(t, count)
	for _, chapter := range data["chapters"].([]any) {
		assert.Equal(t, false, chapter.(map[string]any)["done"])
	}
	save := model.GameSave{UserId: player.user.Id, Game: wendao.SaveKey, Data: `{"schema":` + strconv.Itoa(wendao.SaveSchema+1) + `}`}
	require.NoError(t, env.db.Create(&save).Error)
	message := player.fails(http.MethodGet, journeyMemoirURL, nil)
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoNewerSave), message)
}

func TestWendaoJourneyMemoirRequiresViewer(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	reads := 0
	const hook = "test:memoir_missing_viewer"
	require.NoError(t, env.db.Callback().Query().Before("gorm:query").Register(hook, func(tx *gorm.DB) {
		if tx.Statement.Schema != nil && tx.Statement.Schema.Name == "GameSave" {
			reads++
		}
	}))
	rec := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(rec)
	c.Request = httptest.NewRequest(http.MethodGet, journeyMemoirURL+"?user_id=42", nil)
	getWendaoJourneyMemoir(c)
	require.NoError(t, env.db.Callback().Query().Remove(hook))
	assert.Zero(t, reads)
	var result map[string]any
	require.NoError(t, common.Unmarshal(rec.Body.Bytes(), &result))
	assert.Equal(t, false, result["success"])
	assert.NotContains(t, result, "data")
}
