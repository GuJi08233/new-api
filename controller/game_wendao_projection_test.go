package controller

import (
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/dungeon"
	"github.com/QuantumNous/new-api/pkg/wendao"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

const wendaoRankingsURL = "/api/game/wendao/rankings"

func projectionResponse(t *testing.T, rec *httptest.ResponseRecorder) map[string]any {
	t.Helper()
	require.Equal(t, http.StatusOK, rec.Code)
	var result struct {
		Success bool           `json:"success"`
		Data    map[string]any `json:"data"`
	}
	require.NoError(t, common.Unmarshal(rec.Body.Bytes(), &result))
	require.True(t, result.Success, rec.Body.String())
	return result.Data
}

func TestWendaoProjectionRankings(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	player := env.player(0, gameTestIpA)
	week, _ := wendao.WeekOf(gameCenterDay())
	id := player.user.Id
	require.NoError(t, env.db.Create(&model.WendaoRank{
		UserId: id, HeroClass: dungeon.ClassMage, Realm: 3, Layer: 4, GearScore: 150,
		TowerWeek: week, TowerBestFloor: 15, TowerWeekFloor: 9, RiftScore: 18, RiftRuns: 3,
	}).Error)
	require.NoError(t, env.db.Create(&model.SectArena{UserId: id, Rating: 1100}).Error)
	alliance := model.SectAlliance{Name: "青岚", LeaderId: id, Members: 1}
	require.NoError(t, env.db.Create(&alliance).Error)
	require.NoError(t, env.db.Create(&model.SectAllianceMember{UserId: id, AllianceId: alliance.Id}).Error)

	fullRec := player.send(http.MethodGet, wendaoRankingsURL, nil)
	full := projectionResponse(t, fullRec)
	require.Len(t, full, 9)
	assert.Equal(t, full, player.ok(http.MethodGet, wendaoRankingsURL+"?legacy=%zz", nil))
	assert.EqualValues(t, id, full["self"])
	ranks := full["my_ranks"].(map[string]any)
	require.Len(t, ranks, 7)
	for _, board := range []string{"tower", "realm", "gear", "rift", "tribulation", "arena", "alliance", "sect"} {
		key := board
		if board == "sect" {
			key = "arena"
		}
		require.Len(t, full[key], 1, board)
		rec := player.send(http.MethodGet, wendaoRankingsURL+"?board="+board, nil)
		data := projectionResponse(t, rec)
		require.Len(t, data, 3)
		assert.Equal(t, board, data["board"])
		assert.Equal(t, full[key], data[board], board)
		me := data["me"].(map[string]any)
		assert.EqualValues(t, id, me["user_id"])
		if board == "alliance" {
			assert.Equal(t, ranks["alliance_id"], me["alliance_id"])
			assert.EqualValues(t, 1, me["rank"])
		} else {
			assert.Equal(t, ranks[key], me["rank"], board)
		}
		if board == "tower" {
			assert.Less(t, 2*rec.Body.Len(), fullRec.Body.Len())
			assert.Equal(t, player.user.Username, data[board].([]any)[0].(map[string]any)["name"])
			t.Logf("rankings: %d bytes, tower: %d bytes", fullRec.Body.Len(), rec.Body.Len())
		}
	}

	for _, query := range []string{"?board=unknown", "?board=", "?board=tower&board=gear", "?board=tower&%62oard=gear", "?board=%zz", "?board=tower;gear"} {
		rec := player.send(http.MethodGet, wendaoRankingsURL+query, nil)
		require.Equal(t, http.StatusBadRequest, rec.Code, query)
		var result map[string]any
		require.NoError(t, common.Unmarshal(rec.Body.Bytes(), &result))
		assert.Equal(t, false, result["success"], query)
		assert.NotEmpty(t, result["message"], query)
		assert.NotContains(t, result, "data", query)
	}
}

func TestWendaoProjectionRankOutsideTopTwenty(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	player := env.player(0, gameTestIpA)
	week, _ := wendao.WeekOf(gameCenterDay())
	opponent := env.player(0, gameTestIpB)
	rows := []model.WendaoRank{{
		UserId: player.user.Id, HeroClass: dungeon.ClassMage, TowerBestFloor: 10, TowerWeek: "2020-W01", TowerWeekFloor: 10,
		Realm: 1, GearScore: 1, RiftScore: 1, RiftRuns: 1,
	}}
	arena := []model.SectArena{{UserId: player.user.Id, Rating: 1000}}
	for i := 0; i < 20; i++ {
		id := opponent.user.Id + i
		rows = append(rows, model.WendaoRank{
			UserId: id, HeroClass: dungeon.ClassMage, TowerBestFloor: 10, TowerWeek: week, TowerWeekFloor: 1,
			Realm: 1, Layer: 2, GearScore: 2, RiftScore: 2, BestTribulation: 1,
		})
		arena = append(arena, model.SectArena{UserId: id, Rating: 1100})
	}
	require.NoError(t, env.db.Create(&rows).Error)
	require.NoError(t, env.db.Create(&arena).Error)
	alliance := model.SectAlliance{Name: "青岚", LeaderId: opponent.user.Id, Members: 2}
	require.NoError(t, env.db.Create(&alliance).Error)
	require.NoError(t, env.db.Create(&model.SectAllianceMember{UserId: player.user.Id, AllianceId: alliance.Id}).Error)

	// 只计处理器实际执行的 SQL，不计登录中间件及 GORM 编译子查询时的 DryRun。
	queries := 0
	require.NoError(t, env.db.Callback().Query().Before("gorm:query").Register("test:count_rank_queries", func(tx *gorm.DB) {
		if !tx.DryRun {
			queries++
		}
	}))
	request := func(query string) (map[string]any, int) {
		t.Helper()
		queries = 0
		rec := httptest.NewRecorder()
		c, _ := gin.CreateTestContext(rec)
		c.Request = httptest.NewRequest(http.MethodGet, wendaoRankingsURL+query, nil)
		c.Set("id", player.user.Id)
		getWendaoRankings(c)
		return projectionResponse(t, rec), queries
	}
	full, fullQueries := request("")
	for _, board := range []string{"tower", "realm", "gear", "rift", "tribulation", "arena", "alliance"} {
		data, boardQueries := request("?board=" + board)
		assert.Equal(t, 2, boardQueries, board)
		assert.Less(t, boardQueries*2, fullQueries, board)
		t.Logf("%s: %d queries, all boards: %d", board, boardQueries, fullQueries)
		assert.Equal(t, full[board], data[board], board)
		me := data["me"].(map[string]any)
		if board == "alliance" {
			assert.EqualValues(t, alliance.Id, me["alliance_id"])
			assert.EqualValues(t, 1, me["rank"])
			assert.Equal(t, opponent.user.Username, data[board].([]any)[0].(map[string]any)["leader_name"])
			continue
		}
		require.Len(t, data[board], 20, board)
		assert.Equal(t, opponent.user.Username, data[board].([]any)[0].(map[string]any)["name"], board)
		assert.EqualValues(t, 21, me["rank"], board)
	}
}

func TestWendaoProjectionTravel(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	player := env.player(0, gameTestIpA)
	now := time.Date(2026, 12, 1, 10, 0, 0, 0, time.Local)
	previous := wendaoNow
	wendaoNow = func() time.Time { return now }
	t.Cleanup(func() { wendaoNow = previous })
	assert.Nil(t, player.ok(http.MethodGet, travelBase+"?summary=1", nil)["hero"])

	for _, action := range []string{"finish", "leave"} {
		at := now.Unix() - 300
		prepareWorldActivity(t, player, action, at, at, at)
		editWendao(t, player, func(save *wendao.Save) {
			save.Sect.Res.Stone = 321
			save.Sect.Daily.Day = model.GameCenterDay(now)
		})
		fullRec := player.send(http.MethodGet, travelBase, nil)
		full := projectionResponse(t, fullRec)
		smallRec := player.send(http.MethodGet, travelBase+"?summary=1", nil)
		small := projectionResponse(t, smallRec)
		assert.NotContains(t, full, "summary")
		assert.Equal(t, true, small["summary"])
		assert.EqualValues(t, 321, small["res"].(map[string]any)["stone"])
		assert.Equal(t, player.ok(http.MethodGet, "/api/game/wendao/hero", nil)["hero"], full["hero"])
		assert.Less(t, 5*smallRec.Body.Len(), 2*fullRec.Body.Len())
		t.Logf("travel (%s): %d bytes, summary: %d bytes", action, fullRec.Body.Len(), smallRec.Body.Len())
		assert.Equal(t, small, player.ok(http.MethodGet, travelBase+"?view=summary", nil))
		assert.Equal(t, full, player.ok(http.MethodGet, travelBase+"?summary=0", nil))
		for _, field := range []string{"travel", "meditation", "res", "rare", "pills", "rift_active"} {
			assert.Contains(t, small, field)
			assert.Equal(t, full[field], small[field], field)
		}
		hero, summary := full["hero"].(map[string]any), small["hero"].(map[string]any)
		for _, key := range []string{"nodes", "cards", "gear_bag", "beasts", "achieves"} {
			assert.Contains(t, hero, key)
			assert.NotContains(t, summary, key)
		}
		for _, key := range []string{"now", "identity", "class", "realm", "layer", "steps", "exp", "need", "rate", "bottleneck", "qi_ready", "essence", "travel", "meditation", "tide", "battle"} {
			assert.Contains(t, summary, key)
			assert.Equal(t, hero[key], summary[key], key)
		}
	}
}
