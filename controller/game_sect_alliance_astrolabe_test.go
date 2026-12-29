package controller

import (
	"errors"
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
	astrolabePath = "/api/game/wendao/sect/alliance"
	infusePath    = astrolabePath + "/astrolabe/infuse"
	claimStarPath = astrolabePath + "/astrolabe/claim"
)

func astrolabeRequest(day, week, id string) map[string]any {
	return map[string]any{"expected_day": day, "expected_week": week, "request_id": id}
}

func TestSectAllianceAstrolabeDailyCoopAndCrossAllianceGuard(t *testing.T) {
	env, leader, member := newSectAlliancePair(t)
	// 当地仍是周日，UTC 已经进入下一周。
	now := time.Date(2027, 1, 3, 16, 0, 0, 0, time.FixedZone("UTC-8", -8*60*60))
	previous := wendaoNow
	wendaoNow = func() time.Time { return now }
	t.Cleanup(func() { wendaoNow = previous })
	const week = "2027-W01"
	day := "2027-01-04"
	request := astrolabeRequest(day, week, "astro-1")
	member.fails(http.MethodPost, infusePath, request)
	created := leader.ok(http.MethodPost, astrolabePath+"/create", map[string]any{"name": "星河盟"})
	id := created["alliance"].(map[string]any)["id"]
	empty := created["astrolabe"].(map[string]any)
	assert.Equal(t, week, empty["week"])
	assert.Equal(t, day, empty["day"])
	assert.Equal(t, 0.0, empty["points"])
	member.ok(http.MethodPost, astrolabePath+"/join", map[string]any{"id": id})

	first := leader.ok(http.MethodPost, infusePath, request)
	assert.Equal(t, 1.0, first["astrolabe"].(map[string]any)["points"])
	assert.Equal(t, false, first["replayed"])
	second := member.ok(http.MethodPost, infusePath, request)
	assert.Equal(t, 2.0, second["astrolabe"].(map[string]any)["points"])
	before := wendaoSaveRow(t, leader)
	replay := leader.ok(http.MethodPost, infusePath, request)
	assert.Equal(t, true, replay["replayed"])
	assert.Empty(t, replay["events"])
	assert.Equal(t, 2.0, replay["astrolabe"].(map[string]any)["points"])
	leader.fails(http.MethodPost, infusePath, astrolabeRequest(day, week, "again"))
	claim := map[string]any{"expected_week": week, "tier": 0, "request_id": "gift"}
	leader.fails(http.MethodPost, claimStarPath, claim)
	assert.Equal(t, before, wendaoSaveRow(t, leader))

	now = now.Add(24 * time.Hour)
	day = "2027-01-05"
	third := leader.ok(http.MethodPost, infusePath, astrolabeRequest(day, week, "astro-2"))
	assert.Equal(t, 3.0, third["astrolabe"].(map[string]any)["points"])
	for _, player := range []*gamePlayer{leader, member} {
		got := player.ok(http.MethodPost, claimStarPath, claim)
		assert.Equal(t, 10.0, got["astrolabe_contribution"])
		assert.Equal(t, true, got["astrolabe"].(map[string]any)["tiers"].([]any)[0].(map[string]any)["claimed"])
	}
	before = wendaoSaveRow(t, leader)
	replay = leader.ok(http.MethodPost, claimStarPath, claim)
	assert.Equal(t, true, replay["replayed"])
	assert.Empty(t, replay["events"])
	conflict := map[string]any{"expected_week": week, "tier": 1, "request_id": "gift"}
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoRequestReused), leader.fails(http.MethodPost, claimStarPath, conflict))
	assert.Equal(t, before, wendaoSaveRow(t, leader))

	leader.ok(http.MethodPost, astrolabePath+"/leave", nil)
	other := leader.ok(http.MethodPost, astrolabePath+"/create", map[string]any{"name": "天璇盟"})
	otherID := other["alliance"].(map[string]any)["id"]
	require.NoError(t, env.db.Model(&model.SectAlliance{}).Where("id = ?", otherID).
		Updates(map[string]any{"astrolabe_week": week, "astrolabe_points": 8}).Error)
	before = wendaoSaveRow(t, leader)
	leader.fails(http.MethodPost, infusePath, astrolabeRequest(day, week, "switch"))
	claim["request_id"] = "repeat"
	leader.fails(http.MethodPost, claimStarPath, claim)
	assert.Equal(t, before, wendaoSaveRow(t, leader))
	merge := map[string]any{"expected_week": week, "expected_points": 8, "request_id": "all"}
	next := leader.ok(http.MethodPost, claimStarPath, merge)
	assert.Equal(t, 18.0, next["astrolabe_contribution"], "换盟只能补领尚未领取的八点档")
	assert.Equal(t, 8.0, next["astrolabe"].(map[string]any)["points"])
	assert.Equal(t, false, next["astrolabe"].(map[string]any)["claimable"])

	// 通用收据只留一天。重试旧的合领请求不能领取随后才解锁的十五点档。
	now = now.Add(24 * time.Hour)
	require.NoError(t, env.db.Model(&model.SectAlliance{}).Where("id = ?", otherID).Update("astrolabe_points", 15).Error)
	before = wendaoSaveRow(t, leader)
	msg := leader.fails(http.MethodPost, claimStarPath, merge)
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState), msg)
	assert.Equal(t, before, wendaoSaveRow(t, leader))
	last := leader.ok(http.MethodPost, claimStarPath, map[string]any{"expected_week": week, "tier": 2, "request_id": "last"})
	assert.Equal(t, 30.0, last["astrolabe_contribution"])
}

func TestSectAllianceAstrolabeRewardsAndIsolation(t *testing.T) {
	env, leader, member := newSectAlliancePair(t)
	now := time.Date(2027, 1, 10, 23, 59, 59, 0, time.UTC)
	previous := wendaoNow
	wendaoNow = func() time.Time { return now }
	t.Cleanup(func() { wendaoNow = previous })
	const day, week = "2027-01-10", "2027-W01"
	created := leader.ok(http.MethodPost, astrolabePath+"/create", map[string]any{"name": "松风盟"})
	id := created["alliance"].(map[string]any)["id"]
	member.ok(http.MethodPost, astrolabePath+"/join", map[string]any{"id": id})
	require.NoError(t, env.db.Model(&model.SectAlliance{}).Where("id = ?", id).Updates(map[string]any{
		"astrolabe_week": week, "astrolabe_points": 14, "notice": "周末共建", "funds": 999,
		"banquet_state": `{"day":"2027-01-10","count":2}`, "bounty_state": `{"week":"2027-W01"}`,
	}).Error)
	var alliance model.SectAlliance
	require.NoError(t, env.db.Where("id = ?", id).First(&alliance).Error)
	_, err := model.UpdateGameSave(member.user.Id, wendao.SaveKey, func(data string) (string, error) {
		return wendao.UpdateSave(data, func(save *wendao.Save) error {
			save.Sect.Last = now.Unix() - 3600
			save.Sect.Res = wendao.Cost{}
			save.Rift.Crystals, save.Rift.Earned, save.Rift.Runs = 21, 42, 2
			save.AbyssLoot = wendao.LootDay{Day: day, Runs: 2}
			return nil
		})
	})
	require.NoError(t, err)
	before, err := loadWendaoSave(member.user.Id)
	require.NoError(t, err)
	const guard = "astrolabe-only-own-save"
	require.NoError(t, env.db.Callback().Query().After("gorm:query").Register(guard, func(tx *gorm.DB) {
		if tx.Statement.Table == "game_saves" {
			row, ok := tx.Statement.Dest.(*model.GameSave)
			if !ok || row.UserId != member.user.Id {
				tx.AddError(errors.New("unexpected GameSave read"))
			}
		}
	}))
	t.Cleanup(func() { require.NoError(t, env.db.Callback().Query().Remove(guard)) })
	claim := map[string]any{"expected_week": week, "expected_points": 15, "request_id": "all"}
	member.fails(http.MethodPost, claimStarPath, map[string]any{"expected_week": week, "tier": 0, "request_id": "guest"})
	first := member.ok(http.MethodPost, infusePath, astrolabeRequest(day, week, "star"))
	assert.NotContains(t, first, "members")
	assert.Equal(t, 6.0, first["member_contribution"])
	assert.Equal(t, 15.0, first["astrolabe"].(map[string]any)["points"])
	all := member.ok(http.MethodPost, claimStarPath, claim)
	assert.Equal(t, 58.0, all["astrolabe_contribution"])
	assert.Equal(t, 64.0, all["member_contribution"])
	for _, tier := range all["astrolabe"].(map[string]any)["tiers"].([]any) {
		assert.Equal(t, true, tier.(map[string]any)["claimed"])
	}
	member.fails(http.MethodPost, claimStarPath, map[string]any{"expected_week": week, "expected_points": 15, "request_id": "again"})
	var afterAlliance model.SectAlliance
	require.NoError(t, env.db.Where("id = ?", id).First(&afterAlliance).Error)
	alliance.AstrolabePoints = 15
	alliance.UpdatedAt = afterAlliance.UpdatedAt
	assert.Equal(t, alliance, afterAlliance, "注灵和领奖必须保留周首领、盟主、盟资、宴席等其他仙盟数据")
	_, self, err := model.GetSectAllianceOf(member.user.Id)
	require.NoError(t, err)
	require.NotNil(t, self)
	assert.Equal(t, int64(64), self.Contribution)
	after, err := wendao.ParseSave(wendaoSaveRow(t, member).Data)
	require.NoError(t, err)
	assert.Equal(t, wendao.Cost{Stone: 310, Herb: 65, Rep: 3}, after.Sect.Res)
	assert.Equal(t, before.Sect.Last, after.Sect.Last)
	assert.Greater(t, all["sect"].(map[string]any)["res"].(map[string]any)["stone"].(float64), 310.0)
	assert.Equal(t, before.Rift, after.Rift)
	assert.Equal(t, before.AbyssLoot, after.AbyssLoot)
	assert.Zero(t, member.balance())
	var logs int64
	require.NoError(t, env.db.Model(&model.GameCoinLog{}).Count(&logs).Error)
	assert.Zero(t, logs)

	now = now.Add(time.Second)
	replay := member.ok(http.MethodPost, claimStarPath, claim)
	assert.Equal(t, true, replay["replayed"])
	assert.Equal(t, 64.0, replay["member_contribution"])
	fresh := replay["astrolabe"].(map[string]any)
	assert.Equal(t, "2027-W02", fresh["week"])
	assert.Equal(t, 0.0, fresh["points"])
	assert.Equal(t, false, fresh["participated"])
	assert.Equal(t, false, fresh["infused"])
	for _, tier := range fresh["tiers"].([]any) {
		assert.Equal(t, false, tier.(map[string]any)["claimed"])
	}
	msg := member.fails(http.MethodPost, infusePath, astrolabeRequest(day, week, "late"))
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState), msg)
	next := member.ok(http.MethodPost, infusePath, astrolabeRequest("2027-01-11", "2027-W02", "new"))
	assert.Equal(t, 1.0, next["astrolabe"].(map[string]any)["points"])
}

func TestSectAllianceAstrolabeRollbackAndValidation(t *testing.T) {
	env, leader, _ := newSectAlliancePair(t)
	previous := wendaoNow
	wendaoNow = func() time.Time { return time.Date(2027, 1, 7, 12, 0, 0, 0, time.UTC) }
	t.Cleanup(func() { wendaoNow = previous })
	const day, week = "2027-01-07", "2027-W01"
	leader.ok(http.MethodPost, astrolabePath+"/create", map[string]any{"name": "听雨盟"})
	before := wendaoSaveRow(t, leader)
	for _, bad := range []map[string]any{
		astrolabeRequest(day, week, " "),
		astrolabeRequest("", week, "missing-day"),
		astrolabeRequest(day, "", "missing-week"),
	} {
		assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgInvalidParams), leader.fails(http.MethodPost, infusePath, bad))
	}
	for _, bad := range []map[string]any{
		{"expected_week": week, "tier": 0},
		{"expected_week": week, "request_id": "unbound"},
		{"expected_week": week, "tier": -1, "request_id": "unbound-all"},
		{"expected_week": week, "tier": 3, "request_id": "high"},
		{"expected_week": week, "tier": -2, "request_id": "low"},
	} {
		assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgInvalidParams), leader.fails(http.MethodPost, claimStarPath, bad))
	}
	const callback = "astrolabe-save-failure"
	require.NoError(t, env.db.Callback().Update().Before("gorm:update").Register(callback, func(tx *gorm.DB) {
		if _, ok := tx.Statement.Model.(*model.GameSave); ok {
			tx.AddError(errors.New("save unavailable"))
		}
	}))
	request := astrolabeRequest(day, week, "retry")
	leader.fails(http.MethodPost, infusePath, request)
	require.NoError(t, env.db.Callback().Update().Remove(callback))
	assert.Equal(t, before, wendaoSaveRow(t, leader))
	alliance, member, err := model.GetSectAllianceOf(leader.user.Id)
	require.NoError(t, err)
	require.NotNil(t, alliance)
	require.NotNil(t, member)
	assert.Zero(t, alliance.AstrolabePoints)
	assert.Zero(t, member.Contribution)
	retry := leader.ok(http.MethodPost, infusePath, request)
	assert.Equal(t, false, retry["replayed"])
	assert.Equal(t, 1.0, retry["astrolabe"].(map[string]any)["points"])
	assert.Equal(t, 6.0, retry["member_contribution"])
}

func TestSectAllianceAstrolabeSameWeekRollback(t *testing.T) {
	env, player, _ := newSectAlliancePair(t)
	at := time.Date(2027, 1, 6, 0, 0, 0, 0, time.UTC)
	previous := wendaoNow
	wendaoNow = func() time.Time { return at }
	t.Cleanup(func() { wendaoNow = previous })
	const week = "2027-W01"
	player.ok(http.MethodPost, astrolabePath+"/create", map[string]any{"name": "星河盟"})
	player.ok(http.MethodPost, infusePath, astrolabeRequest("2027-01-06", week, "star"))
	require.NoError(t, env.db.Model(&model.SectAlliance{}).Where("leader_id = ?", player.user.Id).Update("astrolabe_points", 8).Error)
	req := map[string]any{"expected_week": week, "tier": 0, "request_id": "claim"}
	before := wendaoSaveRow(t, player)
	at = at.Add(-time.Second)
	view := player.ok(http.MethodGet, astrolabePath, nil)["astrolabe"].(map[string]any)
	assert.Equal(t, false, view["participated"])
	assert.Equal(t, false, view["claimable"])
	for _, body := range []map[string]any{req, {"expected_week": week, "expected_points": 8, "request_id": "all"}} {
		msg := player.fails(http.MethodPost, claimStarPath, body)
		assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState), msg)
	}
	assert.Equal(t, before, wendaoSaveRow(t, player))
	_, member, err := model.GetSectAllianceOf(player.user.Id)
	require.NoError(t, err)
	assert.Equal(t, wendao.AllianceAstrolabeDailyContribution, member.Contribution)

	at = at.Add(time.Second)
	got := player.ok(http.MethodPost, claimStarPath, req)
	assert.Equal(t, 10.0, got["astrolabe_contribution"])
	after := wendaoSaveRow(t, player)
	at = at.Add(-time.Second)
	assert.Equal(t, true, player.ok(http.MethodPost, claimStarPath, req)["replayed"])
	assert.Equal(t, after, wendaoSaveRow(t, player))
}

func TestSectAllianceAstrolabeNegativeContributionRollsBackInfusion(t *testing.T) {
	env, player, _ := newSectAlliancePair(t)
	player.ok(http.MethodPost, astrolabePath+"/create", map[string]any{"name": "星河盟"})
	freezeSectClock(t)
	at := sectAllianceAstrolabeNow()
	require.NoError(t, env.db.Model(&model.SectAllianceMember{}).Where("user_id = ?", player.user.Id).Update("contribution", -1).Error)
	before := wendaoSaveRow(t, player)
	msg := player.fails(http.MethodPost, infusePath, astrolabeRequest(at.Day, at.Week, "star"))
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameAllianceFunds), msg)
	assert.Equal(t, before, wendaoSaveRow(t, player))
	alliance, member, err := model.GetSectAllianceOf(player.user.Id)
	require.NoError(t, err)
	assert.Zero(t, alliance.AstrolabePoints)
	assert.Equal(t, int64(-1), member.Contribution)
}
