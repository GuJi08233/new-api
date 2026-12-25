package controller

import (
	"net/http"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/dungeon"
	"github.com/QuantumNous/new-api/pkg/wendao"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const agendaBase = "/api/game/wendao/agenda"

func TestWendaoActivityBeforeHeartbeatPreservesReturn(t *testing.T) {
	for _, path := range []string{travelBase, meditationBase} {
		t.Run(path, func(t *testing.T) {
			require.NoError(t, i18n.Init())
			env := newGameTestEnv(t, sectSettings())
			player := env.player(0, gameTestIpA)
			player.ok(http.MethodPost, "/api/game/wendao/hero/action", map[string]any{"action": "create", "class": dungeon.ClassWarrior})
			foundTestSect(t, player)
			editWendao(t, player, func(save *wendao.Save) {
				save.Seen = common.GetTimestamp() - 7200
				save.Hero.Last, save.Sect.Last = save.Seen, save.Seen
			})
			player.ok(http.MethodPost, path+"/action", map[string]any{"action": "start", "region": 0})
			player.ok(http.MethodPost, agendaBase+"/sync", map[string]any{})
			save, err := loadWendaoSave(player.user.Id)
			require.NoError(t, err)
			require.NotNil(t, save.Back)
			require.NotNil(t, save.Back.Sect)
			assert.Equal(t, save.Back.At-save.Back.Since, save.Back.Sect.Seconds)
			assert.Nil(t, save.Back.Travel)
			require.NotNil(t, save.Back.Cultivation)
			assert.Equal(t, "cave", save.Back.Cultivation.Kind)
			assert.Positive(t, save.Back.Cultivation.Exp)
			if path == travelBase {
				assert.NotNil(t, save.Hero.Travel)
			} else {
				assert.NotNil(t, save.Hero.Meditation)
			}
		})
	}
}

func TestWendaoAckPreviewsNewWeekWithoutSettling(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	player := env.player(0, gameTestIpA)
	lastWeek := time.Now().AddDate(0, 0, -7)
	editWendao(t, player, func(save *wendao.Save) {
		// 从上周的存档开始，已换到今天的功课不能再退回上周。
		save.Seen = lastWeek.Unix() - 3600
		save.Sect = wendao.NewSect(1, save.Seen)
		var err error
		save.Hero, err = wendao.NewHero(dungeon.ClassWarrior, save.Seen)
		require.NoError(t, err)
		for _, node := range wendao.JourneyNodes {
			if node.Chapter == 0 {
				save.Hero.Nodes[node.Id] = &wendao.NodeRecord{Clears: 1}
			}
		}
		require.True(t, save.RollSaveDaily(model.GameCenterDay(lastWeek), model.GameCenterDay(lastWeek.AddDate(0, 0, -1))))
		save.Resume(lastWeek.Unix())
		_, err = save.StartDuel(wendao.DuelBounty, "b1", 7, lastWeek.Unix())
		require.NoError(t, err)
	})
	before, err := loadWendaoSave(player.user.Id)
	require.NoError(t, err)
	require.NotNil(t, before.Back)
	ack := player.ok(http.MethodPost, agendaBase+"/ack", map[string]any{"id": before.Back.Id})
	preview := player.ok(http.MethodGet, agendaBase, nil)
	assert.Equal(t, preview["goal"], ack["goal"])
	var keys []string
	for _, raw := range ack["todos"].([]any) {
		keys = append(keys, raw.(map[string]any)["key"].(string))
	}
	assert.Contains(t, keys, "trial")
	assert.Contains(t, keys, "bounties")

	after, err := loadWendaoSave(player.user.Id)
	require.NoError(t, err)
	require.NotNil(t, after.Back)
	assert.True(t, after.Back.Seen)
	assert.Equal(t, before.Seen, after.Seen)
	assert.Equal(t, before.Hero.Last, after.Hero.Last)
	assert.Equal(t, before.Sect.Res, after.Sect.Res)
	assert.Equal(t, before.Duels.Day, after.Duels.Day)
	assert.NotNil(t, after.Duels.Active)
}

// 进入心跳持久化一次真实结算与固定的报告；只读预览不能重复入账、刷新报告时间，旧确认也不能隐藏新报告。
func TestWendaoAgendaPersistsReturnSettlementAndAcknowledgment(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	player := env.player(11, gameTestIpA)
	player.ok(http.MethodPost, "/api/game/wendao/hero/action", map[string]any{"action": "create", "class": dungeon.ClassWarrior})
	foundTestSect(t, player)
	editWendao(t, player, func(save *wendao.Save) {
		save.Seen = common.GetTimestamp() - 25*3600
		save.Sect.Last, save.Hero.Last = save.Seen, save.Seen
	})
	before, err := loadWendaoSave(player.user.Id)
	require.NoError(t, err)
	data, err := model.GetGameSave(player.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	assert.NotContains(t, player.ok(http.MethodGet, agendaBase, nil), "back", "only the explicit heartbeat creates a report")
	readData, err := model.GetGameSave(player.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	assert.Equal(t, data, readData)

	first := player.ok(http.MethodPost, agendaBase+"/sync", map[string]any{})
	back := first["back"].(map[string]any)
	id := back["id"]
	assert.NotEmpty(t, id)
	assert.EqualValues(t, wendao.OfflineCap, back["cap_seconds"])
	assert.Equal(t, "cave", back["cultivation"].(map[string]any)["kind"])
	assert.Positive(t, back["cultivation"].(map[string]any)["exp"])
	sect := back["sect"].(map[string]any)
	assert.Equal(t, true, sect["capped"])
	assert.NotContains(t, back, "travel")
	after, err := loadWendaoSave(player.user.Id)
	require.NoError(t, err)
	stone := sect["res"].(map[string]any)["stone"].(float64)
	assert.Equal(t, before.Sect.Res.Stone+int(stone), after.Sect.Res.Stone)
	assert.Greater(t, after.Hero.Layer, before.Hero.Layer)
	assert.Equal(t, back, player.ok(http.MethodPost, agendaBase+"/sync", map[string]any{})["back"])
	assert.Equal(t, back, player.ok(http.MethodGet, agendaBase, nil)["back"])
	assert.Equal(t, back, player.ok(http.MethodPost, agendaBase+"/ack", map[string]any{"id": "stale-report"})["back"])
	assert.NotContains(t, player.ok(http.MethodPost, agendaBase+"/ack", map[string]any{"id": id}), "back")
	assert.NotContains(t, player.ok(http.MethodGet, agendaBase, nil), "back", "acknowledgment also applies to another browser")
	assert.NotContains(t, player.ok(http.MethodPost, agendaBase+"/sync", map[string]any{}), "back")

	editWendao(t, player, func(save *wendao.Save) {
		save.Seen = common.GetTimestamp() - 2*3600
		save.Sect.Last, save.Hero.Last = save.Seen, save.Seen
	})
	newReport := player.ok(http.MethodPost, agendaBase+"/sync", map[string]any{})["back"].(map[string]any)
	assert.NotEqual(t, id, newReport["id"])
	assert.Equal(t, newReport, player.ok(http.MethodPost, agendaBase+"/ack", map[string]any{"id": id})["back"])
	editWendao(t, player, func(save *wendao.Save) { save.Back.At = common.GetTimestamp() - 31*60 })
	assert.NotContains(t, player.ok(http.MethodGet, agendaBase, nil), "back")
	assert.NotContains(t, player.ok(http.MethodGet, agendaBase, nil), "back", "reading does not refresh the report lifetime")
	assert.Equal(t, 11.0, player.balance())
	setting := sectSettings()
	setting.Wendao.Enabled = false
	operation_setting.SetGameSettingForTest(setting)
	player.fails(http.MethodPost, agendaBase+"/sync", map[string]any{})
	player.fails(http.MethodPost, agendaBase+"/ack", map[string]any{"id": id})
}

// 游历回流写明整次行程累计待领取，心跳只记报告和活动目标，不自动领取材料或恢复普通闭关。
func TestWendaoAgendaReportsTravelWithoutPayingItsPendingLoot(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	player := env.player(0, gameTestIpA)
	player.ok(http.MethodPost, "/api/game/wendao/hero/action", map[string]any{"action": "create", "class": dungeon.ClassRanger})
	player.ok(http.MethodPost, travelBase+"/action", map[string]any{"action": "start", "region": 0})
	editWendao(t, player, func(save *wendao.Save) {
		save.Seen = common.GetTimestamp() - 25*3600
		save.Hero.Travel.Started = save.Seen
		save.Hero.Last, save.Sect.Last = save.Seen, save.Seen
	})
	before, err := loadWendaoSave(player.user.Id)
	require.NoError(t, err)
	answer := player.ok(http.MethodPost, agendaBase+"/sync", map[string]any{})
	back := answer["back"].(map[string]any)
	assert.NotContains(t, back, "cultivation")
	travel := back["travel"].(map[string]any)
	assert.Equal(t, true, travel["capped"])
	assert.EqualValues(t, wendao.OfflineCap, travel["elapsed"])
	assert.Positive(t, travel["exp"])
	assert.Equal(t, "travel", answer["goal"].(map[string]any)["key"])
	assert.Equal(t, "world", answer["goal"].(map[string]any)["part"])
	var keys []string
	for _, raw := range answer["todos"].([]any) {
		keys = append(keys, raw.(map[string]any)["key"].(string))
	}
	assert.Contains(t, keys, "travel_ready")
	assert.NotContains(t, keys, "bounties")
	after, err := loadWendaoSave(player.user.Id)
	require.NoError(t, err)
	assert.Equal(t, before.Sect.Res, after.Sect.Res)
	assert.Equal(t, before.Hero.Exp, after.Hero.Exp)
	require.NotNil(t, after.Hero.Travel)
	assert.Equal(t, before.Hero.Travel.Token, after.Hero.Travel.Token)
}

// 恢复可见时两处心跳谁先到都保存同一报告，不能让宗门同步先吃掉回流明细，或在第二次同步再发一遍。
func TestWendaoReturnSurvivesEitherHeartbeatOrder(t *testing.T) {
	for _, sectFirst := range []bool{false, true} {
		t.Run(map[bool]string{false: "agenda-first", true: "sect-first"}[sectFirst], func(t *testing.T) {
			require.NoError(t, i18n.Init())
			env := newGameTestEnv(t, sectSettings())
			player := env.player(0, gameTestIpA)
			player.ok(http.MethodPost, "/api/game/wendao/hero/action", map[string]any{"action": "create", "class": dungeon.ClassMage})
			foundTestSect(t, player)
			editWendao(t, player, func(save *wendao.Save) {
				save.Seen = common.GetTimestamp() - 25*3600
				save.Hero.Last, save.Sect.Last = save.Seen, save.Seen
			})
			before, err := loadWendaoSave(player.user.Id)
			require.NoError(t, err)
			if sectFirst {
				player.ok(http.MethodPost, "/api/game/wendao/sect/action", map[string]any{"action": "sync"})
			} else {
				player.ok(http.MethodPost, agendaBase+"/sync", map[string]any{})
			}
			first, err := loadWendaoSave(player.user.Id)
			require.NoError(t, err)
			require.NotNil(t, first.Back)
			require.NotNil(t, first.Back.Cultivation)
			require.NotNil(t, first.Back.Sect)
			assert.Positive(t, first.Back.Cultivation.Exp)
			assert.Equal(t, first.Sect.Res.Stone-before.Sect.Res.Stone, first.Back.Sect.Res.Stone)
			assert.Positive(t, first.Back.Sect.Res.Stone)
			if sectFirst {
				player.ok(http.MethodPost, agendaBase+"/sync", map[string]any{})
			} else {
				player.ok(http.MethodPost, "/api/game/wendao/sect/action", map[string]any{"action": "sync"})
			}
			second, err := loadWendaoSave(player.user.Id)
			require.NoError(t, err)
			assert.Equal(t, first.Back, second.Back)
			assert.Less(t, second.Sect.Res.Stone-first.Sect.Res.Stone, first.Back.Sect.Res.Stone, "a second heartbeat only settles new elapsed time")
		})
	}
}

// 线上页面从心跳取引导，验证 Gin 的实际响应与持久化存档、游戏币账本互相独立。
func TestWendaoNewbieTrackThroughAgenda(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	player := env.player(0, gameTestIpA)
	player.ok(http.MethodPost, "/api/game/wendao/hero/action", map[string]any{"action": "create", "class": dungeon.ClassWarrior})
	editWendao(t, player, func(save *wendao.Save) {
		save.Hero.Stats.Wins = 1
		save.Hero.SpiritTree = &wendao.SpiritTreeState{TotalShakes: 1}
		save.Hero.Meridians = map[string]int{wendao.MeridianRen: 1}
	})

	active := player.ok(http.MethodPost, agendaBase+"/sync", map[string]any{})
	track, ok := active["newbie_track"].(map[string]any)
	require.True(t, ok)
	assert.Equal(t, "enter_sect", track["current_key"])
	assert.Equal(t, "sect", track["target_part"])
	assert.Equal(t, false, track["completed"])
	stored, err := model.GetGameSave(player.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	assert.NotContains(t, stored, "newbie_track")

	editWendao(t, player, func(save *wendao.Save) {
		require.NoError(t, save.JoinSect("tianjian", common.GetTimestamp()))
	})
	for _, response := range []map[string]any{
		player.ok(http.MethodGet, agendaBase, nil),
		player.ok(http.MethodPost, agendaBase+"/sync", map[string]any{}),
	} {
		assert.NotContains(t, response, "newbie_track")
		assert.Contains(t, response, "goal")
		assert.Contains(t, response, "todos")
	}
	assert.Zero(t, player.balance())
	var logs int64
	require.NoError(t, env.db.Model(&model.GameCoinLog{}).Where("user_id = ?", player.user.Id).Count(&logs).Error)
	assert.Zero(t, logs)
}
