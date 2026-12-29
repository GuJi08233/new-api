/*
Copyright (C) 2025 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

For commercial licensing, please contact support@quantumnous.com
*/

package controller

import (
	"net/http"
	"strconv"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/wendao"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// 每日功课跟着各处的操作走：宗门页同步时换到今天的三件；收获灵田、去道友那里浇灌、在万宝阁成交都记进功课；做满了才能领奖，
// 三件都领了才能开宝箱。
func TestWendaoDailyTasksThroughTheApi(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	player := env.player(0, gameTestIpA)
	friend := env.player(0, gameTestIpB)
	synced := sectView(t, player, map[string]any{"action": "sync"})
	daily := synced["daily"].(map[string]any)
	assert.Equal(t, model.GameCenterDay(time.Now()), daily["day"])
	day, err := time.ParseInLocation(time.DateOnly, daily["day"].(string), time.Local)
	require.NoError(t, err)
	assert.Equal(t, float64(day.AddDate(0, 0, 1).Unix()), daily["reset_at"])
	assert.Equal(t, float64(wendao.DailyStreakBonus), daily["streak_bonus"])
	assert.Equal(t, float64(0), daily["streak"])
	assert.Equal(t, false, daily["chest"])
	assert.Len(t, daily["tasks"], wendao.DailyTaskCount)
	sectView(t, friend, map[string]any{"action": "sync"})

	for _, p := range []*gamePlayer{player, friend} {
		editSect(t, p, func(s *wendao.Sect) {
			s.Buildings[wendao.BuildingHall] = 2
			s.Res.Stone = 2000
			s.Pills[wendao.PillHeal] = 3
			s.Daily.Tasks = []wendao.DailyTask{{Key: wendao.TaskHarvest, Need: 1}, {Key: wendao.TaskWater, Need: 1},
				{Key: wendao.TaskTrade, Need: 1}}
		})
	}
	sectView(t, friend, map[string]any{"action": "plant", "index": 0, "crop": "qingcao"})
	player.ok(http.MethodPost, "/api/game/wendao/sect/garden/visit", map[string]any{"user_id": friend.user.Id, "index": 0, "kind": "water"})
	listed := friend.ok(http.MethodPost, "/api/game/wendao/sect/market/list", map[string]any{"goods": "pill_heal", "count": 1, "price": 10})
	player.ok(http.MethodPost, "/api/game/wendao/sect/market/buy", map[string]any{"id": listed["mine"].([]any)[0].(map[string]any)["id"]})

	path := "/api/game/wendao/sect/action"
	player.fails(http.MethodPost, path, map[string]any{"action": "daily_claim", "index": 0})
	editSect(t, player, func(s *wendao.Sect) {
		s.Garden.Plots[0] = &wendao.Plot{Crop: "qingcao", Planted: 1, Ripe: 2}
	})
	sectView(t, player, map[string]any{"action": "harvest", "index": 0})
	player.fails(http.MethodPost, path, map[string]any{"action": "daily_chest"})
	for i := range 3 {
		sectView(t, player, map[string]any{"action": "daily_claim", "index": i})
	}
	opened := sectView(t, player, map[string]any{"action": "daily_chest"})
	openedDaily := opened["daily"].(map[string]any)
	assert.Equal(t, true, openedDaily["chest"])
	assert.Equal(t, float64(1), openedDaily["streak"])
	assert.Equal(t, daily["streak_bonus"], openedDaily["streak_bonus"])
	assert.Equal(t, daily["reset_at"], openedDaily["reset_at"])

	tasks := sectOf(t, friend).Daily.Tasks
	assert.Equal(t, 1, tasks[2].Have, "the seller's trade counts too")
	assert.Equal(t, 0, tasks[1].Have, "being watered is not watering")
}

func TestWendaoDailyPuzzlePrivateSaveErrors(t *testing.T) {
	p := newRelicPlayer(t)
	// 解码错误会包含存档字段路径和原始数值。任何读盘和写盘入口都只应返回公开错误。
	const raw = `{"schema":23,"hero":{"exp":1e999}}`
	require.NoError(t, p.env.db.Model(&model.GameSave{}).
		Where("user_id = ? AND game = ?", p.user.Id, wendao.SaveKey).Update("data", raw).Error)
	want := map[string]any{"success": false, "message": i18n.Translate(i18n.LangEn, i18n.MsgGamePlayFailed)}
	for _, path := range []string{
		lampPath, drillPath, relicPath, veinPath, graftPath, talismanPath, flowPath, "/api/game/wendao/pill-refine",
		"/api/game/wendao", "/api/game/wendao/hero", "/api/game/wendao/digest", "/api/game/wendao/agenda",
	} {
		assert.Equal(t, want, p.call(http.MethodGet, path, nil), path)
	}
	for _, tc := range []struct {
		path string
		body map[string]any
	}{
		{lampProbePath, map[string]any{"request_id": "probe", "expected_day": relicUTC}},
		{lampSettlePath, map[string]any{"request_id": "settle", "expected_day": relicUTC, "taps": []int{0}}},
		{drillPath + "/probe", drillBody("probe")},
		{relicProbePath, map[string]any{"request_id": "probe", "expected_day": relicUTC, "cell": 0}},
		{veinSettlePath, map[string]any{"request_id": "settle", "expected_day": relicUTC, "moves": []int{0}}},
		{graftSettlePath, map[string]any{"request_id": "settle", "expected_day": relicUTC, "moves": []int{0}}},
		{settleSealPath, sealSubmission("settle")},
		{settleFlowPath, map[string]any{"request_id": "settle", "expected_day": relicUTC, "path": []int{4, 1, 5, 3, 7, 0, 6, 2}}},
		{"/api/game/wendao/pill-refine/probe", map[string]any{"request_id": "probe", "expected_day": relicUTC, "herbs": []int{0, 1, 2}, "fire": 0}},
		{starPath, map[string]any{"request_id": "star", "expected_day": relicUTC, "cell": 0}},
		{temperPath, temperBody("gentle", "temper")},
	} {
		assert.Equal(t, want, p.call(http.MethodPost, tc.path, tc.body), tc.path)
	}
	saved, err := model.GetGameSave(p.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	assert.Equal(t, raw, saved)

	require.NoError(t, p.env.db.Model(&model.GameSave{}).
		Where("user_id = ? AND game = ?", p.user.Id, wendao.SaveKey).Update("data", `{"schema":23,"heart_lamp":{"head":X}}`).Error)
	assert.Equal(t, want, p.call(http.MethodGet, lampPath, nil))
}

func TestWendaoSaveValidationErrorsStayPrivate(t *testing.T) {
	owner := newRelicPlayer(t)
	visitor := owner.env.player(0, gameTestIpB)
	const visit = "/api/game/wendao/sect/garden/visit"
	const arena = "/api/game/wendao/sect/arena"
	_, err := model.SetSectArenaDefense(owner.user.Id, "[1]", 100)
	require.NoError(t, err)
	alliance := &model.SectAlliance{Name: "青云盟", Level: 1}
	require.NoError(t, owner.env.db.Create(alliance).Error)
	require.NoError(t, owner.env.db.Create(&model.SectAllianceMember{UserId: owner.user.Id, AllianceId: alliance.Id}).Error)
	for _, tc := range []struct {
		raw, message string
	}{
		{`{"schema":23,"hero":{"exp":1e999}}`, i18n.MsgGamePlayFailed},
		{`{"schema":23,"hero":{"beasts":[{"id":1,"kind":"private-kind"}]}}`, i18n.MsgGamePlayFailed},
		{`{"schema":23,"sect":{"disciples":[{"id":4711},{"id":4711}]}}`, i18n.MsgGamePlayFailed},
		{`{"schema":23,"array_align":{}}`, i18n.MsgGameWendaoStaleState},
		{`{"schema":24}`, i18n.MsgGameWendaoNewerSave},
	} {
		require.NoError(t, owner.env.db.Model(&model.GameSave{}).
			Where("user_id = ? AND game = ?", owner.user.Id, wendao.SaveKey).Update("data", tc.raw).Error)
		want := map[string]any{"success": false, "message": i18n.Translate(i18n.LangEn, tc.message)}
		for _, path := range []string{"/api/game/wendao", "/api/game/wendao/sect/market", "/api/game/wendao/sect/alliance", arena} {
			assert.Equal(t, want, owner.call(http.MethodGet, path, nil), path)
		}
		assert.Equal(t, want, owner.call(http.MethodPost, lampProbePath, map[string]any{"request_id": "probe", "expected_day": relicUTC}))
		assert.Equal(t, want, visitor.call(http.MethodGet, visit+"?user_id="+strconv.Itoa(owner.user.Id), nil))
		assert.Equal(t, want, visitor.call(http.MethodPost, visit, map[string]any{"user_id": owner.user.Id, "kind": "water", "index": 0}))
		assert.Equal(t, want, visitor.call(http.MethodGet, arena, nil))
		assert.Equal(t, want, visitor.call(http.MethodPost, arena+"/start", map[string]any{"opponent": owner.user.Id, "team": []int{1}}))
		saved, err := model.GetGameSave(owner.user.Id, wendao.SaveKey)
		require.NoError(t, err)
		assert.Equal(t, tc.raw, saved)
	}
}
