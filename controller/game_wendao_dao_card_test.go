package controller

import (
	"maps"
	"net/http"
	"slices"
	"strconv"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/dungeon"
	"github.com/QuantumNous/new-api/pkg/wendao"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

// 同时检查 HTTP 包装和道牒白名单，新增任何字段都需要重新确认是否可公开。
func readDaoCard(t *testing.T, player *gamePlayer, path string, self bool) map[string]any {
	t.Helper()
	rec := player.send(http.MethodGet, path, nil)
	require.Equal(t, http.StatusOK, rec.Code)
	require.Less(t, rec.Body.Len(), 2048)
	var response map[string]any
	require.NoError(t, common.Unmarshal(rec.Body.Bytes(), &response))
	require.Equal(t, true, response["success"], "%v", response["message"])
	assert.Empty(t, response["message"])
	assert.ElementsMatch(t, []string{"success", "message", "data"}, slices.Collect(maps.Keys(response)))
	card, ok := response["data"].(map[string]any)
	require.True(t, ok)
	fields := []string{
		"realm", "layer", "class", "title", "seals", "gear_score", "active_set", "transmog",
		"beast_kind", "beast_stage", "beast_awaken", "beast_resonance", "tower_best",
		"tower_week", "codex_done", "codex_total", "spirit_tree_level", "wins", "sect_name",
	}
	if self {
		fields = append(fields, "alliance_name", "alliance_contribution")
	}
	assert.ElementsMatch(t, fields, slices.Collect(maps.Keys(card)))
	return card
}

func TestWendaoDaoCardSelfProjection(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	player := env.player(123, gameTestIpA)
	player.ok(http.MethodPost, "/api/game/wendao/hero/action", map[string]any{"action": "create", "class": dungeon.ClassMage})
	week, _ := wendao.WeekOf(gameCenterDay())
	editWendao(t, player, func(save *wendao.Save) {
		save.Hero.Realm, save.Hero.Layer = 5, 7
		save.Hero.Title, save.Hero.Stats.Wins = "star_walker", 42
		save.Hero.Path = &wendao.Path{Sect: "taixu"}
		save.Hero.Tower = &wendao.StarTower{Week: week, Floor: 11, BestFloor: 23}
		save.Hero.SpiritTree = &wendao.SpiritTreeState{TotalShakes: 570}
		save.Hero.Tribulation = &wendao.TribulationState{}
		for i := range save.Hero.Tribulation.Trials {
			save.Hero.Tribulation.Trials[i].Seal = &wendao.TribulationReward{}
		}
		save.Hero.BeastOut = 4
		save.Hero.Beasts = append(save.Hero.Beasts, &wendao.Beast{Id: 4, Kind: wendao.BeastFox, Aptitude: 3, Level: 30, Stage: 2, Awaken: 3})
		save.Hero.Achieves = make(map[string]int64)
		for _, spec := range wendao.AchieveRulesOf().Specs {
			save.Hero.Achieves[spec.Id] = 1
		}
	})
	alliance := &model.SectAlliance{Name: "星河同盟", LeaderId: player.user.Id, Level: 1, Members: 1}
	require.NoError(t, env.db.Create(alliance).Error)
	require.NoError(t, env.db.Create(&model.SectAllianceMember{UserId: player.user.Id, AllianceId: alliance.Id, Role: model.SectAllianceRoleLeader, Contribution: 321}).Error)

	card := readDaoCard(t, player, "/api/game/wendao/dao-card", true)
	assert.EqualValues(t, 5, card["realm"])
	assert.EqualValues(t, 7, card["layer"])
	assert.Equal(t, dungeon.ClassMage, card["class"])
	assert.Equal(t, "star_walker", card["title"])
	assert.Equal(t, "azure_frost", card["transmog"])
	assert.EqualValues(t, 6, card["seals"])
	assert.EqualValues(t, 23, card["tower_best"])
	assert.EqualValues(t, 11, card["tower_week"])
	assert.EqualValues(t, 50, card["codex_done"])
	assert.EqualValues(t, 50, card["codex_total"])
	assert.EqualValues(t, 10, card["spirit_tree_level"])
	assert.EqualValues(t, 42, card["wins"])
	assert.EqualValues(t, 3, card["beast_awaken"])
	assert.Equal(t, "星河同盟", card["alliance_name"])
	assert.EqualValues(t, 321, card["alliance_contribution"])
	// 同一玩家的公开投影必须和本人一致，只去掉仙盟字段。
	viewer := env.player(0, gameTestIpB)
	public := readDaoCard(t, viewer, "/api/game/wendao/dao-card?user_id="+strconv.Itoa(player.user.Id), false)
	delete(card, "alliance_name")
	delete(card, "alliance_contribution")
	assert.Equal(t, card, public)
}

func TestWendaoDaoCardOtherUserUsesRankProjectionOnly(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	viewer := env.player(0, gameTestIpA)
	target := env.player(0, gameTestIpB)
	viewer.ok(http.MethodPost, "/api/game/wendao/hero/action", map[string]any{"action": "create", "class": dungeon.ClassWarrior})
	target.ok(http.MethodPost, "/api/game/wendao/hero/action", map[string]any{"action": "create", "class": dungeon.ClassRanger})
	editWendao(t, target, func(save *wendao.Save) {
		save.Hero.Realm, save.Hero.Layer, save.Hero.Stats.Wins = 3, 4, 19
		save.Hero.Title = "seal_forger"
	})
	// 记录请求实际查询的游戏表。即便读存档后忽略错误，也会被发现。
	var reads []string
	const hook = "test:dao_card_queries"
	require.NoError(t, env.db.Callback().Query().Before("gorm:query").Register(hook, func(tx *gorm.DB) {
		if tx.Statement.Schema == nil {
			return
		}
		switch name := tx.Statement.Schema.Name; name {
		case "GameSave", "WendaoRank", "SectAlliance", "SectAllianceMember", "GameCoinAccount":
			reads = append(reads, name)
		}
	}))
	t.Cleanup(func() { require.NoError(t, env.db.Callback().Query().Remove(hook)) })
	path := "/api/game/wendao/dao-card?user_id=" + strconv.Itoa(target.user.Id)
	card := readDaoCard(t, viewer, path, false)
	assert.Equal(t, []string{"WendaoRank"}, reads)
	assert.EqualValues(t, 3, card["realm"])
	assert.EqualValues(t, 4, card["layer"])
	assert.Equal(t, dungeon.ClassRanger, card["class"])
	assert.Equal(t, "seal_forger", card["title"])
	assert.EqualValues(t, 19, card["wins"])

	// 有存档、无索引的玩家也不能触发他人读档或懒补。
	require.NoError(t, env.db.Delete(&model.WendaoRank{UserId: target.user.Id}).Error)
	reads = nil
	viewer.fails(http.MethodGet, path, nil)
	assert.Equal(t, []string{"WendaoRank"}, reads)
}
