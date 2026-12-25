package controller

import (
	"fmt"
	"math"
	"net/http"
	"testing"
	"testing/synctest"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/dungeon"
	"github.com/QuantumNous/new-api/pkg/wendao"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const meditationBase = "/api/game/wendao/meditation"

func TestWendaoWorldPreviewWithClockBehindSave(t *testing.T) {
	now := time.Date(2024, 1, 7, 23, 59, 59, 0, time.Local)
	save, err := wendao.ParseSave("")
	require.NoError(t, err)
	save.Sect = wendao.NewSect(1, now.Unix())
	save.Hero, err = wendao.NewHero(dungeon.ClassWarrior, now.Unix())
	require.NoError(t, err)
	require.True(t, save.RollSaveDaily("2024-01-08", "2024-01-07"))
	save.Hero.Day, save.Hero.DayRepeats = "2024-01-08", 1
	before, err := save.Encode()
	require.NoError(t, err)

	view := worldActivityAnswer(save, now.Unix(), false, 1)
	hero := view["hero"].(wendao.HeroView)
	assert.Equal(t, "2024-01-07", hero.Tide.Day)
	assert.InDelta(t, save.Hero.IdleRateAt(save.Sect, "2024-01-07"), hero.Rate, 1e-9)
	after, err := save.Encode()
	require.NoError(t, err)
	assert.Equal(t, before, after, "预览只能调整副本上的日期和计数")
}

func TestWendaoWorldActivityPreviewAndReplayAcrossMidnight(t *testing.T) {
	require.NoError(t, i18n.Init())
	for _, tc := range []struct {
		base string
		day  int
	}{
		{travelBase, 5},     // 剑气凌霄
		{meditationBase, 7}, // 星辉灵潮
	} {
		t.Run(tc.base, func(t *testing.T) {
			env := newGameTestEnv(t, sectSettings())
			player := env.player(0, gameTestIpA)
			now := time.Date(2024, 1, tc.day-1, 23, 59, 59, 0, time.Local)
			previous := wendaoNow
			wendaoNow = func() time.Time { return now }
			t.Cleanup(func() { wendaoNow = previous })
			body := prepareWorldActivity(t, player, "start", now.Unix(), now.Unix(), now.Unix())
			body["request_id"] = "before-midnight"
			started := player.ok(http.MethodPost, tc.base+"/action", body)
			var original, after model.GameSave
			require.NoError(t, env.db.First(&original, "user_id = ? AND game = ?", player.user.Id, wendao.SaveKey).Error)
			before, err := wendao.ParseSave(original.Data)
			require.NoError(t, err)
			require.Equal(t, model.GameCenterDay(now), before.Sect.Daily.Day)

			now = now.Add(time.Second)
			day := model.GameCenterDay(now)
			preview := player.ok(http.MethodGet, tc.base, nil)
			replay := player.ok(http.MethodPost, tc.base+"/action", body)
			assert.Equal(t, true, replay["replayed"])
			for _, answer := range []map[string]any{preview, replay} {
				hero := answer["hero"].(map[string]any)
				assert.Equal(t, day, hero["tide"].(map[string]any)["day"])
				assert.EqualValues(t, now.Unix(), hero["now"])
				if tc.base == travelBase {
					travel := answer["travel"].(map[string]any)
					frozen := started["travel"].(map[string]any)["active"].(map[string]any)["rate"]
					assert.Equal(t, frozen, travel["active"].(map[string]any)["rate"])
					rate := travel["rates"].([]any)[0].(map[string]any)
					assert.NotEqual(t, frozen, rate)
					want := before.Hero.TravelRateAt(before.Sect, 0, day)
					assert.InDelta(t, want.Exp, rate["exp"], 1e-9)
					assert.EqualValues(t, want.Res.Stone, rate["res"].(map[string]any)["stone"])
				} else {
					meditation := answer["meditation"].(map[string]any)
					want := before.Hero.IdleRateAt(before.Sect, day)
					assert.InDelta(t, want, hero["rate"], 1e-9)
					assert.InDelta(t, want, meditation["rates"].([]any)[0], 1e-9)
					assert.InDelta(t, want, meditation["active"].(map[string]any)["rate"], 1e-9)
				}
			}
			require.NoError(t, env.db.First(&after, "user_id = ? AND game = ?", player.user.Id, wendao.SaveKey).Error)
			assert.Equal(t, original, after, "预览和收据重放均不能改变存档内容或版本")
		})
	}
}

func TestWendaoWorldClockAfterSaveLock(t *testing.T) {
	require.NoError(t, i18n.Init())
	before := time.Date(2026, 12, 31, 23, 59, 59, 0, time.Local)
	midnight := before.Add(time.Second)
	for _, path := range []string{agendaBase + "/sync", travelBase + "/action", meditationBase + "/action"} {
		t.Run(path, func(t *testing.T) {
			env := newGameTestEnv(t, sectSettings())
			player := env.player(0, gameTestIpA)
			last := before.Unix() - wendao.ReturnAfter
			body := prepareWorldActivity(t, player, "start", last, last, last)
			editWendao(t, player, func(save *wendao.Save) {
				save.RollSaveDaily("2026-12-31", "2026-12-30")
				save.Sect.Daily.Chest, save.Sect.Daily.Streak = true, 7
			})
			if path == agendaBase+"/sync" {
				body = map[string]any{}
			} else {
				body["request_id"] = "after-lock"
				// 拿锁时刚过互斥期，若用锁前时间判断就会误拦。
				require.NoError(t, env.db.Create(&model.GameSession{UserId: player.user.Id, Game: riftGame,
					Status: model.GameSessionStatusPlaying, CreatedAt: before.Unix() - riftRunTTL}).Error)
			}
			crossMidnightOnSaveLock(t, env, before)
			answer := player.ok(http.MethodPost, path, body)
			save := saveOf(t, player)
			assert.Equal(t, "2027-01-01", save.Sect.Daily.Day)
			assert.Equal(t, "2027-01-01", save.Duels.Day)
			assert.Equal(t, 7, save.Sect.Daily.Streak)
			assert.False(t, save.Sect.Daily.Chest)
			assert.Equal(t, midnight.Unix(), save.Seen)
			assert.Equal(t, midnight.Unix(), save.Sect.Last)
			assert.Equal(t, midnight.Unix(), save.Hero.Last)
			if path == agendaBase+"/sync" {
				require.Contains(t, answer, "back")
				assert.EqualValues(t, midnight.Unix(), answer["back"].(map[string]any)["at"])
			} else {
				require.NotNil(t, save.Receipt("after-lock"))
				assert.Equal(t, midnight.Unix(), save.Receipt("after-lock").At)
				hero := answer["hero"].(map[string]any)
				assert.EqualValues(t, midnight.Unix(), hero["now"])
				assert.Equal(t, "2027-01-01", hero["tide"].(map[string]any)["day"])
				assert.Equal(t, false, answer["rift_active"])
			}
		})
	}
}

func TestWendaoWorldClockRejectsStaleWrites(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	player := env.player(0, gameTestIpA)
	now := time.Date(2027, 1, 1, 0, 0, 0, 0, time.Local)
	previous := wendaoNow
	wendaoNow = func() time.Time { return now }
	t.Cleanup(func() { wendaoNow = previous })
	last := now.Unix() - 60
	body := prepareWorldActivity(t, player, "start", last, last, last)
	body["request_id"] = "late"
	editWendao(t, player, func(save *wendao.Save) {
		save.RollSaveDaily("2027-01-01", "2026-12-31")
		save.Sect.Daily.Chest, save.Sect.Daily.Streak = true, 7
	})
	// 仅日键领先时也须拒绝。随后模拟同一天已有更新的心跳。
	now = now.Add(-time.Second)
	for _, offset := range []time.Duration{0, time.Minute} {
		if offset > 0 {
			now = now.Add(offset)
			editWendao(t, player, func(save *wendao.Save) { save.Resume(now.Unix() + 1) })
		}
		before := saveOf(t, player)
		player.fails(http.MethodPost, agendaBase+"/sync", map[string]any{})
		player.fails(http.MethodPost, travelBase+"/action", body)
		player.fails(http.MethodPost, meditationBase+"/action", body)
		assert.Equal(t, before, saveOf(t, player), "过期时钟不能回退连签、结算进度或写入收据")
	}
}

// 玩家已退盟，存档仍记着五级仙盟。离座和结束游历使用原活动的真实 token。
func prepareWorldActivity(t *testing.T, player *gamePlayer, action string, seen, heroLast, sectLast int64) map[string]any {
	t.Helper()
	body := map[string]any{"action": action, "region": 0}
	editWendao(t, player, func(save *wendao.Save) {
		var err error
		save.Seen = seen
		save.Hero, err = wendao.NewHero(dungeon.ClassWarrior, heroLast)
		require.NoError(t, err)
		save.Sect = wendao.NewSect(1, sectLast)
		save.Sect.Disciples = nil
		save.Sect.Res = wendao.Cost{}
		save.Sect.AllianceLevel = 5
		switch action {
		case "leave":
			require.NoError(t, save.StartMeditation(0, heroLast))
			body["token"] = save.Hero.Meditation.Token
		case "finish":
			require.NoError(t, save.StartTravel(0, heroLast))
			body["token"] = save.Hero.Travel.Token
		}
	})
	return body
}

func assertWorldActivityHeartbeats(t *testing.T, player *gamePlayer, settled *wendao.Save, msg string) {
	t.Helper()
	now := common.GetTimestamp()
	for range 2 {
		player.ok(http.MethodPost, agendaBase+"/sync", map[string]any{})
		got := saveOf(t, player)
		assert.Equal(t, now, got.Seen, msg)
		assert.Equal(t, settled.Back, got.Back, msg)
		assert.Equal(t, now, got.Sect.Last, msg)
		assert.Equal(t, settled.Sect.Res, got.Sect.Res, msg)
		assert.Equal(t, settled.Sect.Carry, got.Sect.Carry, msg)
		assert.Equal(t, now, got.Hero.Last, msg)
		assert.Equal(t, settled.Hero.Layer, got.Hero.Layer, msg)
		assert.Equal(t, settled.Hero.Exp, got.Hero.Exp, msg)
	}
}

// 旧存档没有 Seen，主角刚结算过。即使宗门积攒了两小时产出，也只按退盟后的等级结清宗门和零头。
func TestWendaoWorldActivityLegacyClock(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	synctest.Test(t, func(t *testing.T) {
		now := common.GetTimestamp()
		for _, tc := range []struct {
			base, action string
			seconds      int64
		}{
			{meditationBase, "start", 7200},
			{meditationBase, "leave", 7200},
			{meditationBase, "start", 30},
			{meditationBase, "leave", 30},
			{travelBase, "start", 7200},
			{travelBase, "finish", 7200},
		} {
			msg := fmt.Sprintf("%s %s %ds", tc.base, tc.action, tc.seconds)
			player := env.player(0, gameTestIpA)
			body := prepareWorldActivity(t, player, tc.action, 0, now, now-tc.seconds)
			direct := saveOf(t, player)
			direct.Sect.AllianceLevel = 0
			direct.Sect.Tick(now)
			player.ok(http.MethodPost, tc.base+"/action", body)
			settled := saveOf(t, player)
			assert.Zero(t, settled.Seen, msg)
			assert.Nil(t, settled.Back, msg)
			assert.Equal(t, now, settled.Sect.Last, msg)
			assert.Zero(t, settled.Sect.AllianceLevel, msg)
			assert.Equal(t, direct.Sect.Res, settled.Sect.Res, msg)
			assert.Equal(t, direct.Sect.Carry, settled.Sect.Carry, msg)
			if tc.seconds == 7200 {
				assert.Equal(t, 100, settled.Sect.Res.Stone, msg)
			}
			assertWorldActivityHeartbeats(t, player, settled, msg)
		}
	})
}

// 活动请求先于心跳到达时，满半小时就要按切换前的活动保存回流。游历收获与宗门产出分开记账。
func TestWendaoWorldActivityReturnBeforeSync(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	synctest.Test(t, func(t *testing.T) {
		now := common.GetTimestamp()
		for _, tc := range []struct {
			seconds                int64
			sectStone, afterTravel int
		}{
			{30, 0, 0},
			{1799, 24, 35},
			{1800, 25, 37},
			{7200, 100, 148},
		} {
			left := now - tc.seconds
			for _, activity := range []struct{ base, action, kind string }{
				{meditationBase, "start", "cave"},
				{meditationBase, "leave", "vein"},
				{travelBase, "start", "cave"},
				{travelBase, "finish", "travel"},
			} {
				msg := fmt.Sprintf("%s %s %ds", activity.base, activity.action, tc.seconds)
				player := env.player(0, gameTestIpA)
				body := prepareWorldActivity(t, player, activity.action, left, left, left)
				player.ok(http.MethodPost, activity.base+"/action", body)
				settled := saveOf(t, player)
				assert.Zero(t, settled.Sect.AllianceLevel, msg)
				assert.Equal(t, now, settled.Sect.Last, msg)
				assert.Equal(t, now, settled.Hero.Last, msg)
				stone := tc.sectStone
				if activity.action == "finish" {
					stone = tc.afterTravel
					assert.Nil(t, settled.Hero.Travel, msg)
				}
				assert.Equal(t, stone, settled.Sect.Res.Stone, msg)
				if tc.seconds == 30 {
					assert.InDelta(t, 50.0*30/3600, settled.Sect.Carry.Stone, 1e-9, msg)
				}

				back := settled.Back
				if tc.seconds < 1800 {
					assert.Equal(t, left, settled.Seen, msg)
					assert.Nil(t, back, msg)
				} else {
					assert.Equal(t, now, settled.Seen, msg)
					require.NotNil(t, back, msg)
					assert.NotEmpty(t, back.Id, msg)
					assert.Equal(t, left, back.Since, msg)
					assert.Equal(t, now, back.At, msg)
					require.NotNil(t, back.Sect, msg)
					assert.Equal(t, tc.seconds, back.Sect.Seconds, msg)
					assert.Equal(t, tc.sectStone, back.Sect.Res.Stone, msg)
					if activity.kind == "travel" {
						assert.Nil(t, back.Cultivation, msg)
						require.NotNil(t, back.Travel, msg)
						assert.Equal(t, body["token"], back.Travel.Token, msg)
						assert.Equal(t, tc.seconds, back.Travel.Elapsed, msg)
						assert.Equal(t, tc.afterTravel-tc.sectStone, back.Travel.Res.Stone, msg)
					} else {
						assert.Nil(t, back.Travel, msg)
						require.NotNil(t, back.Cultivation, msg)
						assert.Equal(t, activity.kind, back.Cultivation.Kind, msg)
						assert.Equal(t, tc.seconds, back.Cultivation.Seconds, msg)
						assert.Positive(t, back.Cultivation.Exp, msg)
					}
				}
				assertWorldActivityHeartbeats(t, player, settled, msg)
			}
		}
	})
}

// 打坐的只读预览不写存档，离座结清同一段修为；重发和旧 token 都不能重复结清或离开新的灵脉。
func TestWendaoMeditationSettlesAtTheActivityBoundary(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	player := env.player(3, gameTestIpA)
	assert.Nil(t, player.ok(http.MethodGet, meditationBase, nil)["meditation"])
	player.ok(http.MethodPost, "/api/game/wendao/hero/action", map[string]any{"action": "create", "class": dungeon.ClassMage})
	player.fails(http.MethodPost, meditationBase+"/action", map[string]any{"action": "start"})
	player.fails(http.MethodPost, meditationBase+"/action", map[string]any{"action": "start", "region": 1})
	start := map[string]any{"action": "start", "region": 0, "request_id": "meditate-1"}
	started := player.ok(http.MethodPost, meditationBase+"/action", start)
	active := started["meditation"].(map[string]any)["active"].(map[string]any)
	token := active["token"]
	assert.NotEmpty(t, token)
	assert.Equal(t, active["rate"], started["hero"].(map[string]any)["rate"])
	assert.Equal(t, active["bonus_pct"], started["hero"].(map[string]any)["sheet"].(map[string]any)["meditation_pct"])
	assert.InDelta(t, active["base_rate"].(float64)*1.65, active["rate"], 1e-9)
	retried := player.ok(http.MethodPost, meditationBase+"/action", start)
	assert.Equal(t, true, retried["replayed"])
	assert.Equal(t, token, retried["meditation"].(map[string]any)["active"].(map[string]any)["token"])
	player.fails(http.MethodPost, travelBase+"/action", map[string]any{"action": "start", "region": 0, "request_id": "meditate-1"})

	editWendao(t, player, func(save *wendao.Save) {
		save.Hero.Layer, save.Hero.Exp = wendao.MaxLayer, 0
		save.Hero.Last = common.GetTimestamp() - 25*3600
		save.Hero.Meditation.Started = save.Hero.Last
	})
	before, err := loadWendaoSave(player.user.Id)
	require.NoError(t, err)
	read := player.ok(http.MethodGet, meditationBase, nil)["hero"].(map[string]any)
	expected := math.Min(before.Hero.IdleRate(before.Sect)*12, read["need"].(float64))
	assert.InDelta(t, expected, read["exp"], 1e-9)
	stillSaved, err := loadWendaoSave(player.user.Id)
	require.NoError(t, err)
	assert.Zero(t, stillSaved.Hero.Exp)
	leave := map[string]any{"action": "leave", "token": token, "request_id": "leave-1"}
	left := player.ok(http.MethodPost, meditationBase+"/action", leave)
	assert.InDelta(t, expected, left["hero"].(map[string]any)["exp"], 1e-9)
	assert.NotContains(t, left["meditation"].(map[string]any), "active")
	assert.Equal(t, 3.0, player.balance())
	newTrip := player.ok(http.MethodPost, meditationBase+"/action", map[string]any{"action": "start", "region": 0})
	newToken := newTrip["meditation"].(map[string]any)["active"].(map[string]any)["token"]
	assert.NotEqual(t, token, newToken)
	again := player.ok(http.MethodPost, meditationBase+"/action", leave)
	assert.Equal(t, true, again["replayed"])
	assert.Equal(t, newToken, again["meditation"].(map[string]any)["active"].(map[string]any)["token"])
	player.fails(http.MethodPost, meditationBase+"/action", map[string]any{"action": "leave", "token": token})
}

func TestWendaoMeditationExcludesTravelAndEveryDuel(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	player := env.player(0, gameTestIpA)
	hero := "/api/game/wendao/hero/action"
	player.ok(http.MethodPost, hero, map[string]any{"action": "create", "class": dungeon.ClassWarrior})
	player.ok(http.MethodPost, hero, map[string]any{"action": "visit", "node": "c1_oath"})
	started := player.ok(http.MethodPost, meditationBase+"/action", map[string]any{"action": "start", "region": 0})
	for _, action := range []string{"fight", "climb", "trial"} {
		player.fails(http.MethodPost, hero, map[string]any{"action": action, "node": "c1_backhill", "duel_version": heroDuelVersion})
	}
	player.fails(http.MethodPost, "/api/game/wendao/duel/start", map[string]any{"kind": "trial", "id": "tianjian"})
	player.fails(http.MethodPost, riftBase+"/start", map[string]any{"class": dungeon.ClassWarrior})
	player.fails(http.MethodPost, travelBase+"/action", map[string]any{"action": "start", "region": 0})
	assert.NotNil(t, player.ok(http.MethodGet, riftBase+"/state", nil)["meditation"].(map[string]any)["active"])
	token := started["meditation"].(map[string]any)["active"].(map[string]any)["token"]
	player.ok(http.MethodPost, meditationBase+"/action", map[string]any{"action": "leave", "token": token})
	trip := player.ok(http.MethodPost, travelBase+"/action", map[string]any{"action": "start", "region": 0})
	player.fails(http.MethodPost, meditationBase+"/action", map[string]any{"action": "start", "region": 0})
	player.ok(http.MethodPost, travelBase+"/action", map[string]any{"action": "finish", "token": trip["travel"].(map[string]any)["active"].(map[string]any)["token"]})
	rift := player.ok(http.MethodPost, riftBase+"/start", map[string]any{"class": dungeon.ClassWarrior})["session"].(map[string]any)
	player.fails(http.MethodPost, meditationBase+"/action", map[string]any{"action": "start", "region": 0})
	riftAct(player, rift, map[string]any{"action": "abandon"})
	player.ok(http.MethodPost, meditationBase+"/action", map[string]any{"action": "start", "region": 0})
}
