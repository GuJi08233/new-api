package controller

import (
	"fmt"
	"net/http"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/model"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const (
	bountyAlliancePath = "/api/game/wendao/sect/alliance"
	bountyClaimPath    = bountyAlliancePath + "/bounty/claim"
)

func bountyRequest(week string, index int, id string) map[string]any {
	return map[string]any{"bounty_index": index, "expected_week": week, "request_id": id}
}

func TestSectAllianceBountyProgressAndClaims(t *testing.T) {
	env, leader, member := newSectAlliancePair(t)
	monday := time.Date(2027, 1, 4, 12, 0, 0, 0, time.Local)
	now := monday
	previous := wendaoNow
	wendaoNow = func() time.Time { return now }
	t.Cleanup(func() { wendaoNow = previous })

	created := leader.ok(http.MethodPost, bountyAlliancePath+"/create", map[string]any{"name": "同心盟"})
	id := created["alliance"].(map[string]any)["id"]
	require.NoError(t, env.db.Model(&model.SectAlliance{}).Where("id = ?", id).
		Updates(map[string]any{"boss_hp": 100000, "boss_max_hp": 100000}).Error)
	joined := member.ok(http.MethodPost, bountyAlliancePath+"/join", map[string]any{"id": id})
	const week = "2027-W01"
	require.Equal(t, week, joined["bounty_week"])
	require.Len(t, joined["bounties"], 3)
	disciples := created["sect"].(map[string]any)["disciples"].([]any)
	team := []any{disciples[0].(map[string]any)["id"]}
	leader.fails(http.MethodPost, bountyAlliancePath+"/donate", map[string]any{"stone": 99999999})
	for day := 0; day < 6; day++ {
		now = monday.AddDate(0, 0, day)
		for _, action := range []struct {
			path string
			body map[string]any
		}{
			{"/donate", map[string]any{"stone": 7}},
			{"/assist", map[string]any{"target_user_id": member.user.Id}},
			{"/attack", map[string]any{"team": team}},
		} {
			action.body["request_id"] = fmt.Sprintf("%s-%d", action.path, day)
			result := leader.ok(http.MethodPost, bountyAlliancePath+action.path, action.body)
			if day == 0 {
				replay := leader.ok(http.MethodPost, bountyAlliancePath+action.path, action.body)
				assert.Equal(t, true, replay["replayed"])
				assert.Equal(t, result["bounties"], replay["bounties"])
			}
		}
		if day == 4 {
			leader.fails(http.MethodPost, bountyClaimPath, bountyRequest(week, -1, "early"))
		}
	}
	view := member.ok(http.MethodGet, bountyAlliancePath, nil)
	assert.Equal(t, week, view["bounty_week"])
	assert.Equal(t, false, view["bounty_active"], "receiving help is not an action")
	assert.NotContains(t, view["alliance"], "bounty_state")
	assert.Positive(t, view["boss"].(map[string]any)["hp"].(float64))
	for i, item := range view["bounties"].([]any) {
		row := item.(map[string]any)
		assert.Equal(t, float64(i), row["index"])
		assert.Equal(t, 6.0, row["progress"])
		assert.Equal(t, 6.0, row["target"])
		assert.Equal(t, true, row["completed"])
		assert.Equal(t, false, row["claimed"])
		assert.Equal(t, false, row["claimable"])
	}
	single := bountyRequest(week, 0, "single")
	member.fails(http.MethodPost, bountyClaimPath, single)
	assist := map[string]any{"target_user_id": leader.user.Id, "request_id": "member-assist"}
	active := member.ok(http.MethodPost, bountyAlliancePath+"/assist", assist)
	assert.Equal(t, true, active["bounty_active"])
	assert.Equal(t, true, active["bounties"].([]any)[0].(map[string]any)["claimable"])
	for _, bad := range []map[string]any{
		{"expected_week": week, "request_id": "missing-index"},
		bountyRequest(week, -2, "low"), bountyRequest(week, 3, "high"),
		bountyRequest("", 0, "missing-week"), bountyRequest(week, 0, ""),
	} {
		msg := member.fails(http.MethodPost, bountyClaimPath, bad)
		assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgInvalidParams), msg)
	}

	before, err := loadWendaoSave(member.user.Id)
	require.NoError(t, err)
	first := member.ok(http.MethodPost, bountyClaimPath, single)
	assert.Equal(t, true, first["bounties"].([]any)[0].(map[string]any)["claimed"])
	assert.Equal(t, 20.0, first["bounty_contribution"])
	assert.Equal(t, 40.0, first["member"].(map[string]any)["contribution"])
	replay := member.ok(http.MethodPost, bountyClaimPath, single)
	assert.Equal(t, true, replay["replayed"])
	assert.Empty(t, replay["events"])
	assert.Equal(t, first["member"], replay["member"])
	message := member.fails(http.MethodPost, bountyClaimPath, bountyRequest(week, -1, "single"))
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoRequestReused), message)
	member.fails(http.MethodPost, bountyClaimPath, bountyRequest(week, 0, "duplicate"))
	all := bountyRequest(week, -1, "all")
	rest := member.ok(http.MethodPost, bountyClaimPath, all)
	assert.Equal(t, 40.0, rest["bounty_contribution"])
	assert.Equal(t, 80.0, rest["member"].(map[string]any)["contribution"])
	assert.Equal(t, active["alliance"], rest["alliance"])
	for _, item := range rest["bounties"].([]any) {
		assert.Equal(t, true, item.(map[string]any)["claimed"])
		assert.Equal(t, false, item.(map[string]any)["claimable"])
	}
	replay = member.ok(http.MethodPost, bountyClaimPath, all)
	assert.Equal(t, true, replay["replayed"])
	assert.Empty(t, replay["events"])
	member.fails(http.MethodPost, bountyClaimPath, bountyRequest(week, -1, "nothing-left"))
	after, err := loadWendaoSave(member.user.Id)
	require.NoError(t, err)
	want := before.Sect.Res
	want.Stone += 480
	want.Herb += 120
	want.Rep += 48
	assert.Equal(t, want, after.Sect.Res)
	leader.ok(http.MethodPost, bountyAlliancePath+"/leave", nil)
	replay = member.ok(http.MethodPost, bountyAlliancePath+"/assist", assist)
	assert.Equal(t, true, replay["replayed"])
	assert.Equal(t, rest["bounties"], replay["bounties"])
	assert.Zero(t, member.balance())
	assert.Zero(t, leader.balance())
	var logs int64
	require.NoError(t, env.db.Model(&model.GameCoinLog{}).Count(&logs).Error)
	assert.Zero(t, logs)
}

func TestSectAllianceBountySwitchAndRollover(t *testing.T) {
	env, leaderA, leaderB := newSectAlliancePair(t)
	member := env.player(0, "192.0.2.3")
	foundTestSect(t, member)
	now := time.Date(2027, 1, 3, 23, 59, 59, 0, time.Local)
	previous := wendaoNow
	wendaoNow = func() time.Time { return now }
	t.Cleanup(func() { wendaoNow = previous })
	const oldWeek, nextWeek = "2026-W53", "2027-W01"
	a := leaderA.ok(http.MethodPost, bountyAlliancePath+"/create", map[string]any{"name": "甲盟"})
	b := leaderB.ok(http.MethodPost, bountyAlliancePath+"/create", map[string]any{"name": "乙盟"})
	donate := map[string]any{"stone": 1}
	for i := 0; i < 6; i++ {
		leaderA.ok(http.MethodPost, bountyAlliancePath+"/donate", donate)
		leaderB.ok(http.MethodPost, bountyAlliancePath+"/donate", donate)
	}
	joined := member.ok(http.MethodPost, bountyAlliancePath+"/join", map[string]any{"id": a["alliance"].(map[string]any)["id"]})
	disciples := joined["sect"].(map[string]any)["disciples"].([]any)
	hit := member.ok(http.MethodPost, bountyAlliancePath+"/attack", map[string]any{"team": []any{disciples[0].(map[string]any)["id"]}})
	assert.Equal(t, true, hit["bounty_active"])
	old := bountyRequest(oldWeek, 0, "sunday")
	member.ok(http.MethodPost, bountyClaimPath, old)
	member.ok(http.MethodPost, bountyAlliancePath+"/leave", nil)
	switched := member.ok(http.MethodPost, bountyAlliancePath+"/join", map[string]any{"id": b["alliance"].(map[string]any)["id"]})
	assert.Equal(t, false, switched["bounty_active"])
	assert.Equal(t, 1.0, switched["member"].(map[string]any)["week_attacks"])
	assert.Equal(t, 0.0, switched["bounties"].([]any)[2].(map[string]any)["progress"])
	active := member.ok(http.MethodPost, bountyAlliancePath+"/donate", donate)
	assert.Equal(t, true, active["bounty_active"])
	assert.Equal(t, true, active["bounties"].([]any)[0].(map[string]any)["claimed"])
	member.fails(http.MethodPost, bountyClaimPath, bountyRequest(oldWeek, 0, "switched"))
	member.fails(http.MethodPost, bountyClaimPath, bountyRequest(oldWeek, -1, "switched-all"))

	now = now.Add(time.Second)
	reset := member.ok(http.MethodGet, bountyAlliancePath, nil)
	assert.Equal(t, nextWeek, reset["bounty_week"])
	assert.Equal(t, false, reset["bounty_active"])
	for _, item := range reset["bounties"].([]any) {
		assert.Equal(t, 0.0, item.(map[string]any)["progress"])
		assert.Equal(t, false, item.(map[string]any)["claimed"])
	}
	first := leaderB.ok(http.MethodPost, bountyAlliancePath+"/assist", map[string]any{"target_user_id": member.user.Id})
	assert.Equal(t, 0.0, first["bounties"].([]any)[0].(map[string]any)["progress"])
	assert.Equal(t, 1.0, first["bounties"].([]any)[1].(map[string]any)["progress"])
	for i := 0; i < 6; i++ {
		member.ok(http.MethodPost, bountyAlliancePath+"/donate", donate)
	}
	replay := member.ok(http.MethodPost, bountyClaimPath, old)
	assert.Equal(t, true, replay["replayed"])
	assert.Equal(t, 7.0, replay["member"].(map[string]any)["contribution"])
	assert.Equal(t, true, replay["bounties"].([]any)[0].(map[string]any)["claimable"])
	msg := member.fails(http.MethodPost, bountyClaimPath, bountyRequest(oldWeek, 0, "stale"))
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState), msg)
	// 贡献溢出时，宗门资源、位图和收据也要一起回滚。
	require.NoError(t, env.db.Model(&model.SectAllianceMember{}).Where("user_id = ?", member.user.Id).Update("contribution", common.MaxQuota-1).Error)
	claim := bountyRequest(nextWeek, -1, "monday")
	before, err := loadWendaoSave(member.user.Id)
	require.NoError(t, err)
	member.fails(http.MethodPost, bountyClaimPath, claim)
	after, err := loadWendaoSave(member.user.Id)
	require.NoError(t, err)
	assert.Equal(t, before, after)
	require.NoError(t, env.db.Model(&model.SectAllianceMember{}).Where("user_id = ?", member.user.Id).Update("contribution", 7).Error)
	claimed := member.ok(http.MethodPost, bountyClaimPath, claim)
	assert.Equal(t, 27.0, claimed["member"].(map[string]any)["contribution"])
	assert.Equal(t, true, claimed["bounties"].([]any)[0].(map[string]any)["claimed"])
	assert.Zero(t, member.balance())
}

func TestSectAllianceBountyClaimAllAfterReceiptExpiry(t *testing.T) {
	_, leader, member := newSectAlliancePair(t)
	now := time.Date(2027, 1, 4, 12, 0, 0, 0, time.Local)
	previous := wendaoNow
	wendaoNow = func() time.Time { return now }
	t.Cleanup(func() { wendaoNow = previous })

	created := leader.ok(http.MethodPost, bountyAlliancePath+"/create", map[string]any{"name": "悬赏盟"})
	member.ok(http.MethodPost, bountyAlliancePath+"/join", map[string]any{"id": created["alliance"].(map[string]any)["id"]})
	for i := 0; i < 6; i++ {
		leader.ok(http.MethodPost, bountyAlliancePath+"/donate", map[string]any{"stone": 1})
	}
	const week = "2027-W01"
	claim := bountyRequest(week, -1, "claim-monday")
	first := leader.ok(http.MethodPost, bountyClaimPath, claim)
	require.Equal(t, 20.0, first["bounty_contribution"])

	// 通用收据只保留一天。数日后另一档达标，周一的重试不应领走新奖励。
	var ready map[string]any
	for day := 0; day < 6; day++ {
		now = now.AddDate(0, 0, 1)
		ready = leader.ok(http.MethodPost, bountyAlliancePath+"/assist", map[string]any{"target_user_id": member.user.Id})
	}
	require.Equal(t, true, ready["bounties"].([]any)[1].(map[string]any)["claimable"])
	replay := leader.ok(http.MethodPost, bountyClaimPath, claim)
	assert.Equal(t, true, replay["replayed"])
	assert.Empty(t, replay["events"])
	assert.Equal(t, ready["member"], replay["member"])
	assert.Equal(t, ready["bounties"], replay["bounties"])
	message := leader.fails(http.MethodPost, bountyClaimPath, bountyRequest(week, 1, "claim-monday"))
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoRequestReused), message)
	next := leader.ok(http.MethodPost, bountyClaimPath, bountyRequest(week, -1, "claim-sunday"))
	assert.Equal(t, 20.0, next["bounty_contribution"])
	assert.Zero(t, leader.balance())
}
