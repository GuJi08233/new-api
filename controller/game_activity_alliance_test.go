package controller

import (
	"net/http"
	"testing"
	"testing/synctest"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/dungeon"
	"github.com/QuantumNous/new-api/pkg/wendao"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

func TestWendaoActivityAllianceAfterLeave(t *testing.T) {
	require.NoError(t, i18n.Init())
	for _, tc := range []struct {
		name, path, action string
	}{
		{"meditation-start", meditationBase + "/action", "start"},
		{"meditation-leave", meditationBase + "/action", "leave"},
		{"travel-start", travelBase + "/action", "start"},
		{"travel-finish", travelBase + "/action", "finish"},
		{"agenda-sync", agendaBase + "/sync", ""},
	} {
		t.Run(tc.name, func(t *testing.T) {
			env := newGameTestEnv(t, sectSettings())
			synctest.Test(t, func(t *testing.T) {
				player := env.player(0, gameTestIpA)
				userId, now := player.user.Id, common.GetTimestamp()

				body := map[string]any{}
				editWendao(t, player, func(save *wendao.Save) {
					var err error
					save.Hero, err = wendao.NewHero(dungeon.ClassWarrior, now)
					require.NoError(t, err)
					save.Sect = wendao.NewSect(1, now-7200)
					save.Sect.Disciples = nil
					save.Sect.Res = wendao.Cost{}
					save.Sect.AllianceLevel = 5
					switch tc.action {
					case "start":
						body["action"], body["region"] = tc.action, 0
					case "leave":
						require.NoError(t, save.StartMeditation(0, now))
						body["action"], body["token"] = tc.action, save.Hero.Meditation.Token
					case "finish":
						require.NoError(t, save.StartTravel(0, now))
						body["action"], body["token"] = tc.action, save.Hero.Travel.Token
					}
				})

				leaveAllianceBeforeSaveLock(t, player)

				player.ok(http.MethodPost, tc.path, body)
				level, err := model.GetSectAllianceLevel(userId)
				require.NoError(t, err)
				assert.Zero(t, level)
				settled := sectOf(t, player)
				assert.Zero(t, settled.AllianceLevel)
				assert.Equal(t, 100, settled.Res.Stone, "退盟后两小时产出不应多发 15 颗灵石")

				player.ok(http.MethodPost, agendaBase+"/sync", map[string]any{})
				again := sectOf(t, player)
				assert.Zero(t, again.AllianceLevel)
				assert.Equal(t, settled.Res, again.Res)
				assert.Equal(t, settled.Carry, again.Carry)
			})
		})
	}
}

// 让玩家从 5 级仙盟退盟，另一事务恰好在本次操作取得存档锁之前提交。
func leaveAllianceBeforeSaveLock(t *testing.T, player *gamePlayer) {
	t.Helper()
	env, userId := player.env, player.user.Id
	alliance := &model.SectAlliance{Name: "青云盟", LeaderId: userId, Level: 5, Members: 1}
	require.NoError(t, env.db.Create(alliance).Error)
	require.NoError(t, env.db.Create(&model.SectAllianceMember{
		UserId: userId, AllianceId: alliance.Id, Role: model.SectAllianceRoleLeader, Week: sectAllianceWeek(),
	}).Error)
	level, err := model.GetSectAllianceLevel(userId)
	require.NoError(t, err)
	require.Equal(t, 5, level)

	// 在活动事务首次写入存档占位行之前，让另一事务先完成退盟。退盟本身也要锁存档，只触发一次。
	const callback = "wendao-leave-before-save-lock"
	triggered := false
	require.NoError(t, env.db.Callback().Create().Before("gorm:create").Register(callback, func(tx *gorm.DB) {
		save, ok := tx.Statement.Dest.(*model.GameSave)
		if triggered || !ok || save.UserId != userId || save.Game != wendao.SaveKey {
			return
		}
		triggered = true
		if err := model.LeaveSectAlliance(userId, userId, 0, syncSectAllianceBossSave); err != nil {
			tx.AddError(err)
		}
	}))
	t.Cleanup(func() {
		assert.True(t, triggered)
		require.NoError(t, env.db.Callback().Create().Remove(callback))
	})
}

func TestSectLevelAtSaveLock(t *testing.T) {
	require.NoError(t, i18n.Init())
	for _, tc := range []struct {
		action, path string
	}{
		{"sync", "/api/game/wendao/sect/action"},
		{"build", outpostPath},
		{"recruit", lineagePath},
	} {
		t.Run(tc.action, func(t *testing.T) {
			env := newGameTestEnv(t, sectSettings())
			synctest.Test(t, func(t *testing.T) {
				player := env.player(0, gameTestIpA)
				teacher := prepareOutpostSect(t, player)
				body := map[string]any{"action": tc.action}
				cost := 0
				editSect(t, player, func(s *wendao.Sect) {
					s.Last = common.GetTimestamp() - 7200
					s.AllianceLevel = 5
					switch tc.action {
					case "build":
						body["region"] = 1
						cost = wendao.OutpostCost(1).Stone
					case "recruit":
						s.Disciples[0].Realm = wendao.LineageMinRealm
						sum, err := wendao.RequestSum(s.Recruits[0])
						require.NoError(t, err)
						body["teacher"], body["candidate_sum"] = teacher, sum
						cost = wendao.RecruitCost(s.Recruits[0]).Stone
					}
				})
				leaveAllianceBeforeSaveLock(t, player)
				player.ok(http.MethodPost, tc.path, body)
				settled := sectOf(t, player)
				assert.Zero(t, settled.AllianceLevel)
				assert.Equal(t, 10000+180-cost, settled.Res.Stone, "三级主殿两小时产出 180 灵石，退盟后无 15% 加成")
			})
		})
	}
}
