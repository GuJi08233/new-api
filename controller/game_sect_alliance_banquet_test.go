package controller

import (
	"errors"
	"fmt"
	"net/http"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/wendao"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

const (
	banquetAlliancePath = "/api/game/wendao/sect/alliance"
	banquetToastPath    = banquetAlliancePath + "/banquet/toast"
)

func banquetRequest(day, id string) map[string]any {
	return map[string]any{"expected_day": day, "request_id": id}
}

func TestSectAllianceBanquetToastAndClaimAll(t *testing.T) {
	env, leader, member := newSectAlliancePair(t)
	now := time.Date(2027, 1, 4, 23, 59, 59, 0, time.Local)
	previous := wendaoNow
	wendaoNow = func() time.Time { return now }
	t.Cleanup(func() { wendaoNow = previous })
	const day = "2027-01-04"
	request := banquetRequest(day, "tea")
	member.fails(http.MethodPost, banquetToastPath, request)
	created := leader.ok(http.MethodPost, banquetAlliancePath+"/create", map[string]any{"name": "松风盟"})
	id := created["alliance"].(map[string]any)["id"]
	assert.NotContains(t, created["alliance"], "banquet_state")
	empty := created["banquet"].(map[string]any)
	assert.Equal(t, day, empty["day"])
	assert.Equal(t, []any{}, empty["guests"])
	assert.Equal(t, false, empty["toasted"])
	require.Len(t, empty["tiers"], 3)
	for _, bad := range []map[string]any{banquetRequest("", "id"), banquetRequest(day, " ")} {
		msg := leader.fails(http.MethodPost, banquetToastPath, bad)
		assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgInvalidParams), msg)
	}
	require.NoError(t, env.db.Model(&leader.user).Update("display_name", "云岫").Error)
	// 九幽已有局外进度和当日带回次数，举杯与补领均不得改变。
	_, err := model.UpdateGameSave(leader.user.Id, wendao.SaveKey, func(data string) (string, error) {
		return wendao.UpdateSave(data, func(save *wendao.Save) error {
			save.Rift.Crystals, save.Rift.Earned, save.Rift.Runs = 21, 42, 2
			save.AbyssLoot = wendao.LootDay{Day: day, Runs: 2}
			return nil
		})
	})
	require.NoError(t, err)
	before, err := loadWendaoSave(leader.user.Id)
	require.NoError(t, err)
	first := leader.ok(http.MethodPost, banquetToastPath, request)
	assert.NotContains(t, first, "members")
	assert.Equal(t, id, first["alliance_id"])
	unlocked := first["banquet"].(map[string]any)
	assert.Equal(t, true, unlocked["toasted"])
	assert.Equal(t, false, unlocked["claimable"])
	assert.Equal(t, []any{map[string]any{
		"user_id": float64(leader.user.Id), "name": "云岫", "at": float64(now.Unix()), "toast": 0.0,
	}}, unlocked["guests"])
	require.NoError(t, env.db.Model(&leader.user).Update("display_name", "新名").Error)
	leader.fails(http.MethodPost, banquetToastPath, banquetRequest(day, "early"))
	for seat := 2; seat <= 8; seat++ {
		player := member
		if seat > 2 {
			player = env.player(0, fmt.Sprintf("192.0.2.%d", seat))
			foundTestSect(t, player)
		}
		player.ok(http.MethodPost, banquetAlliancePath+"/join", map[string]any{"id": id})
		result := player.ok(http.MethodPost, banquetToastPath, request)
		b := result["banquet"].(map[string]any)
		assert.Equal(t, float64(seat), b["count"])
		assert.Len(t, b["guests"], seat)
		for i, target := range []int{3, 5, 8} {
			row := b["tiers"].([]any)[i].(map[string]any)
			assert.Equal(t, float64(target), row["target"])
			assert.Equal(t, seat >= target, row["reached"])
			assert.Equal(t, seat >= target, row["claimed"])
		}
		assert.Zero(t, player.balance())
	}
	ready := leader.ok(http.MethodGet, banquetAlliancePath, nil)["banquet"].(map[string]any)
	assert.Equal(t, "云岫", ready["guests"].([]any)[0].(map[string]any)["name"])
	assert.Equal(t, true, ready["claimable"])
	beforeReplay := wendaoSaveRow(t, leader)
	retry := leader.ok(http.MethodPost, banquetToastPath, request)
	assert.Equal(t, true, retry["replayed"])
	assert.Equal(t, beforeReplay, wendaoSaveRow(t, leader), "重放不能改变存档内容或版本")
	assert.Empty(t, retry["events"])
	assert.Equal(t, ready, retry["banquet"])
	claim := banquetRequest(day, "all")
	all := leader.ok(http.MethodPost, banquetToastPath, claim)
	claimed := all["banquet"].(map[string]any)
	assert.Equal(t, false, claimed["claimable"])
	assert.Equal(t, 8.0, claimed["count"])
	for _, tier := range claimed["tiers"].([]any) {
		assert.Equal(t, true, tier.(map[string]any)["claimed"])
	}
	assert.Empty(t, leader.ok(http.MethodPost, banquetToastPath, claim)["events"])
	leader.fails(http.MethodPost, banquetToastPath, banquetRequest(day, "again"))
	after, err := loadWendaoSave(leader.user.Id)
	require.NoError(t, err)
	want := before.Sect.Res
	want.Stone += 400
	want.Herb += 100
	want.Rep += 40
	assert.Equal(t, want, after.Sect.Res)
	assert.Equal(t, before.Rift, after.Rift)
	assert.Equal(t, before.AbyssLoot, after.AbyssLoot)
	assert.Zero(t, leader.balance())
	var logs int64
	require.NoError(t, env.db.Model(&model.GameCoinLog{}).Count(&logs).Error)
	assert.Zero(t, logs)

	now = now.Add(time.Second)
	tomorrow := leader.ok(http.MethodGet, banquetAlliancePath, nil)["banquet"].(map[string]any)
	assert.Equal(t, "2027-01-05", tomorrow["day"])
	assert.Equal(t, 0.0, tomorrow["count"])
	assert.Empty(t, tomorrow["guests"])
	assert.Equal(t, false, tomorrow["toasted"])
	retry = leader.ok(http.MethodPost, banquetToastPath, claim)
	assert.Equal(t, true, retry["replayed"])
	assert.Equal(t, tomorrow, retry["banquet"])
	msg := leader.fails(http.MethodPost, banquetToastPath, banquetRequest(day, "old"))
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState), msg)
	msg = leader.fails(http.MethodPost, banquetToastPath, banquetRequest("2027-01-05", "tea"))
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoRequestReused), msg)
	fresh := leader.ok(http.MethodPost, banquetToastPath, banquetRequest("2027-01-05", "new"))
	assert.Equal(t, 1.0, fresh["banquet"].(map[string]any)["count"])
	for _, tier := range fresh["banquet"].(map[string]any)["tiers"].([]any) {
		assert.Equal(t, false, tier.(map[string]any)["claimed"])
	}
}

func TestSectAllianceBanquetSwitchAndCorruptState(t *testing.T) {
	env, leaderA, leaderB := newSectAlliancePair(t)
	previous := wendaoNow
	wendaoNow = func() time.Time { return time.Date(2027, 1, 6, 12, 0, 0, 0, time.Local) }
	t.Cleanup(func() { wendaoNow = previous })
	const day = "2027-01-06"
	a := leaderA.ok(http.MethodPost, banquetAlliancePath+"/create", map[string]any{"name": "甲盟"})
	b := leaderB.ok(http.MethodPost, banquetAlliancePath+"/create", map[string]any{"name": "乙盟"})
	idA, idB := a["alliance"].(map[string]any)["id"], b["alliance"].(map[string]any)["id"]
	require.NoError(t, env.db.Model(&model.SectAlliance{}).Where("id = ?", idA).
		Update("banquet_state", `{"day":"2027-01-06","count":8,"guests":`).Error)
	recovered := leaderA.ok(http.MethodGet, banquetAlliancePath, nil)
	assert.Equal(t, a["banquet"], recovered["banquet"])
	tea := banquetRequest(day, "drink")
	for _, leader := range []*gamePlayer{leaderA, leaderB} {
		result := leader.ok(http.MethodPost, banquetToastPath, tea)
		assert.Equal(t, 1.0, result["banquet"].(map[string]any)["count"])
	}
	for i, id := range []any{idA, idA, idB, idB, idB, idB} {
		member := env.player(0, fmt.Sprintf("192.0.2.%d", i+3))
		foundTestSect(t, member)
		member.ok(http.MethodPost, banquetAlliancePath+"/join", map[string]any{"id": id})
		member.ok(http.MethodPost, banquetToastPath, tea)
	}
	leaderA.ok(http.MethodPost, banquetToastPath, banquetRequest(day, "three"))
	before, err := loadWendaoSave(leaderA.user.Id)
	require.NoError(t, err)
	leaderA.ok(http.MethodPost, banquetAlliancePath+"/leave", nil)
	switched := leaderA.ok(http.MethodPost, banquetAlliancePath+"/join", map[string]any{"id": idB})
	view := switched["banquet"].(map[string]any)
	assert.Equal(t, true, view["toasted"])
	assert.Equal(t, true, view["claimable"])
	assert.Equal(t, true, view["tiers"].([]any)[0].(map[string]any)["claimed"])
	assert.Equal(t, true, leaderA.ok(http.MethodPost, banquetToastPath, tea)["replayed"])
	claim := leaderA.ok(http.MethodPost, banquetToastPath, banquetRequest(day, "five"))
	assert.Equal(t, view["guests"], claim["banquet"].(map[string]any)["guests"])
	assert.Equal(t, 5.0, claim["banquet"].(map[string]any)["count"])
	leaderA.fails(http.MethodPost, banquetToastPath, banquetRequest(day, "duplicate"))
	after, err := loadWendaoSave(leaderA.user.Id)
	require.NoError(t, err)
	want := before.Sect.Res
	want.Stone += 100
	want.Herb += 25
	want.Rep += 10
	assert.Equal(t, want, after.Sect.Res, "换盟后只能补领从未领过的五人档")
	assert.Zero(t, leaderA.balance())
}

func TestSectAllianceBanquetRollbackAndRetry(t *testing.T) {
	env, leader, _ := newSectAlliancePair(t)
	now := time.Date(2027, 1, 7, 12, 0, 0, 0, time.Local)
	previous := wendaoNow
	wendaoNow = func() time.Time { return now }
	t.Cleanup(func() { wendaoNow = previous })
	leader.ok(http.MethodPost, banquetAlliancePath+"/create", map[string]any{"name": "听雨盟"})
	editSect(t, leader, func(s *wendao.Sect) {
		s.Last = now.Unix() - 3600
		s.Res = wendao.Cost{}
	})
	before, err := loadWendaoSave(leader.user.Id)
	require.NoError(t, err)
	const callback = "banquet-save-failure"
	require.NoError(t, env.db.Callback().Update().Before("gorm:update").Register(callback, func(tx *gorm.DB) {
		if _, ok := tx.Statement.Model.(*model.GameSave); ok {
			tx.AddError(errors.New("save unavailable"))
		}
	}))
	request := banquetRequest("2027-01-07", "retry")
	leader.fails(http.MethodPost, banquetToastPath, request)
	require.NoError(t, env.db.Callback().Update().Remove(callback))
	after, err := loadWendaoSave(leader.user.Id)
	require.NoError(t, err)
	assert.Equal(t, before, after)
	empty := leader.ok(http.MethodGet, banquetAlliancePath, nil)["banquet"].(map[string]any)
	assert.Equal(t, 0.0, empty["count"])
	assert.Empty(t, empty["guests"])

	retry := leader.ok(http.MethodPost, banquetToastPath, request)
	assert.Equal(t, false, retry["replayed"])
	assert.Equal(t, 1.0, retry["banquet"].(map[string]any)["count"])
	res := retry["sect"].(map[string]any)["res"].(map[string]any)
	assert.Greater(t, res["stone"].(float64), 80.0, "响应保留宗门页的一小时产出预览")
	saved, err := loadWendaoSave(leader.user.Id)
	require.NoError(t, err)
	assert.Equal(t, wendao.Cost{Stone: 80, Herb: 20, Rep: 8}, saved.Sect.Res)
	assert.Equal(t, before.Sect.Last, saved.Sect.Last, "茶礼不提前结算离线修炼")
}
