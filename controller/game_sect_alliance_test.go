package controller

import (
	"errors"
	"math"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/wendao"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

// 仙盟的一整轮：建盟扣宗门资源、盟名唯一；入盟、捐献记盟资与贡献；盟主花盟资升级，成员产出随之加成；每人每天讨伐一次周 Boss，
// 击杀时本周出过力的成员都记一份击杀奖励，领奖记进宗门且只能领一次；盟主退盟时盟主之位交给贡献最高的成员，最后一人离开时解散。
func TestSectAllianceLifecycle(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	leader := env.player(0, gameTestIpA)
	member := env.player(0, gameTestIpB)
	path := "/api/game/wendao/sect/alliance"
	sectView(t, leader, map[string]any{"action": "sync"})
	sectView(t, member, map[string]any{"action": "sync"})

	message := leader.fails(http.MethodPost, path+"/create", map[string]any{"name": "青云盟"})
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameSectUnavailable), message, "the main hall must reach level 2")
	editSect(t, leader, func(s *wendao.Sect) {
		s.Buildings[wendao.BuildingHall] = 2
		s.Res = wendao.Cost{Stone: 5000, Herb: 500, Ore: 100, Rep: 100}
	})
	leader.fails(http.MethodPost, path+"/create", map[string]any{"name": "   "})
	created := leader.ok(http.MethodPost, path+"/create", map[string]any{"name": " 青云盟 "})
	alliance := created["alliance"].(map[string]any)
	assert.Equal(t, "青云盟", alliance["name"])
	assert.Equal(t, float64(4000), created["sect"].(map[string]any)["res"].(map[string]any)["stone"])
	id := alliance["id"]

	editSect(t, member, func(s *wendao.Sect) {
		s.Buildings[wendao.BuildingHall] = 2
		s.Res = wendao.Cost{Stone: 2000, Herb: 200, Ore: 50, Rep: 100}
	})
	message = member.fails(http.MethodPost, path+"/create", map[string]any{"name": "青云盟"})
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameAllianceName), message)
	listed := member.ok(http.MethodGet, path, nil)
	require.Len(t, listed["list"], 1)
	member.ok(http.MethodPost, path+"/join", map[string]any{"id": id})
	message = member.fails(http.MethodPost, path+"/join", map[string]any{"id": id})
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameAllianceJoined), message)

	member.fails(http.MethodPost, path+"/donate", map[string]any{"stone": 99999})
	member.fails(http.MethodPost, path+"/donate", map[string]any{"rep": 10})
	donated := member.ok(http.MethodPost, path+"/donate", map[string]any{"stone": 100, "ore": 10})
	assert.Equal(t, float64(130), donated["alliance"].(map[string]any)["funds"])
	assert.Equal(t, float64(130), donated["member"].(map[string]any)["contribution"])
	message = member.fails(http.MethodPost, path+"/upgrade", nil)
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameAllianceNotLeader), message)
	message = leader.fails(http.MethodPost, path+"/upgrade", nil)
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameAllianceFunds), message)
	require.NoError(t, env.db.Model(&model.SectAlliance{}).Where("id = ?", int(id.(float64))).Update("funds", wendao.AllianceUpgradeFunds(1)).Error)
	upgraded := leader.ok(http.MethodPost, path+"/upgrade", nil)
	assert.Equal(t, float64(2), upgraded["alliance"].(map[string]any)["level"])
	assert.Equal(t, float64(0), upgraded["alliance"].(map[string]any)["funds"])
	rates := sectView(t, member, map[string]any{"action": "sync"})["rates"].(map[string]any)
	assert.InDelta(t, 2*20*(1+2*wendao.AllianceBonusPerLevel)+30*(1+2*wendao.AllianceBonusPerLevel), rates["stone"], 1e-9)

	team := func(player *gamePlayer) []any {
		disciples := sectView(t, player, map[string]any{"action": "sync"})["disciples"].([]any)
		return []any{disciples[0].(map[string]any)["id"], disciples[1].(map[string]any)["id"]}
	}
	hit := member.ok(http.MethodPost, path+"/attack", map[string]any{"team": team(member)})
	damage := hit["attack"].(map[string]any)["damage"].(float64)
	assert.Greater(t, damage, float64(0))
	assert.Equal(t, false, hit["attack"].(map[string]any)["killed"])
	message = member.fails(http.MethodPost, path+"/attack", map[string]any{"team": team(member)})
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameAllianceAttacked), message, "one attack a day")

	require.NoError(t, env.db.Model(&model.SectAlliance{}).Where("id = ?", int(id.(float64))).Update("boss_hp", 1).Error)
	killed := leader.ok(http.MethodPost, path+"/attack", map[string]any{"team": team(leader)})
	assert.Equal(t, true, killed["attack"].(map[string]any)["killed"])
	assert.Equal(t, float64(1), killed["attack"].(map[string]any)["damage"])

	_, row, err := model.GetSectAllianceOf(member.user.Id)
	require.NoError(t, err)
	attackReward := wendao.AllianceAttackReward(int64(damage))
	personal1, _ := wendao.AlliancePersonalReward(1, 1<<0)
	stage1, _ := wendao.AllianceStageReward(1, 1<<0)
	stage2, _ := wendao.AllianceStageReward(1, 1<<1)
	killReward := wendao.AllianceKillReward(1)
	assert.Equal(t, attackReward.Stone+personal1.Stone+stage1.Stone+stage2.Stone+killReward.Stone, row.PendingStone)
	assert.Equal(t, attackReward.Rep+personal1.Rep+stage1.Rep+stage2.Rep+killReward.Rep, row.PendingRep)
	assert.Equal(t, wendao.AllianceKillPills, row.PendingPills)

	before := sectView(t, member, map[string]any{"action": "sync"})
	claimed := member.ok(http.MethodPost, path+"/claim", nil)
	after := claimed["sect"].(map[string]any)
	assert.Equal(t, before["res"].(map[string]any)["rep"].(float64)+float64(row.PendingRep), after["res"].(map[string]any)["rep"])
	assert.Equal(t, float64(wendao.AllianceKillPills), after["pills"].(map[string]any)[wendao.PillBreak])
	message = member.fails(http.MethodPost, path+"/claim", nil)
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameAllianceNothing), message)
	assert.Equal(t, 0.0, member.balance(), "alliances never pay game coins")

	message = member.fails(http.MethodPost, path+"/leave", map[string]any{"user_id": leader.user.Id})
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameAllianceNotLeader), message)
	leader.ok(http.MethodPost, path+"/leave", nil)
	view := member.ok(http.MethodGet, path, nil)
	assert.Equal(t, float64(member.user.Id), view["alliance"].(map[string]any)["leader_id"], "the top contributor takes over")
	assert.Equal(t, model.SectAllianceRoleLeader, view["member"].(map[string]any)["role"])
	member.ok(http.MethodPost, path+"/leave", nil)
	var left int64
	require.NoError(t, env.db.Model(&model.SectAlliance{}).Count(&left).Error)
	assert.Zero(t, left, "the last member leaving dissolves the alliance")
}

// 仙盟周首领扩展契约：轮换机制展示、全盟协作与个人周目标、讨伐与领奖收据幂等、跨盟防重与待办提示。
func TestSectAllianceBossIdempotencyCrossAllianceAndAgenda(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	alice := env.player(0, gameTestIpA)
	bob := env.player(0, gameTestIpB)
	const path = "/api/game/wendao/sect/alliance"

	for _, p := range []*gamePlayer{alice, bob} {
		sectView(t, p, map[string]any{"action": "sync"})
		editSect(t, p, func(s *wendao.Sect) {
			s.Buildings[wendao.BuildingHall] = 2
			s.Res = wendao.Cost{Stone: 5000, Herb: 500, Ore: 100, Rep: 100}
		})
	}
	createdA := alice.ok(http.MethodPost, path+"/create", map[string]any{"name": "青岚盟"})
	bossView := createdA["boss"].(map[string]any)
	assert.Contains(t, wendao.AllianceBossKinds, bossView["kind"])
	assert.Len(t, bossView["stages"].([]any), 3)
	assert.Len(t, bossView["personal"].([]any), 3)

	// 入盟且未讨伐时，顶部待办提示讨伐仙盟妖王。
	todoKeys := func(p *gamePlayer) []string {
		var keys []string
		for _, raw := range p.ok(http.MethodGet, agendaBase, nil)["todos"].([]any) {
			keys = append(keys, raw.(map[string]any)["key"].(string))
		}
		return keys
	}
	assert.Contains(t, todoKeys(alice), "alliance_boss")
	assert.NotContains(t, todoKeys(alice), "alliance_reward")

	// 强行设为玄甲妖王并给满编三名弟子，核对 +20% 破甲加成与请求收据幂等。
	allianceAId := int(createdA["alliance"].(map[string]any)["id"].(float64))
	require.NoError(t, env.db.Model(&model.SectAlliance{}).Where("id = ?", allianceAId).
		Updates(map[string]any{"boss_kind": wendao.AllianceBossIronShell, "boss_hp": 10000, "boss_max_hp": 10000}).Error)
	editSect(t, alice, func(s *wendao.Sect) {
		c := s.Recruits[0]
		s.Disciples = append(s.Disciples, &wendao.Disciple{
			Id: s.NextId, Name: c.Name, Element: 0, Talent: 3, Trait: c.Trait, Realm: 0, Layer: 1, Job: wendao.JobCultivate, Generation: 1,
		})
		s.NextId++
	})
	disciples := sectView(t, alice, map[string]any{"action": "sync"})["disciples"].([]any)
	team3 := []any{disciples[0].(map[string]any)["id"], disciples[1].(map[string]any)["id"], disciples[2].(map[string]any)["id"]}
	hit := alice.ok(http.MethodPost, path+"/attack", map[string]any{"team": team3, "request_id": "atk-req-1"})
	atk := hit["attack"].(map[string]any)
	assert.Equal(t, float64(20), atk["bonus_pct"])
	assert.Equal(t, []any{float64(1)}, atk["personal_gained"])
	arr := hit["array"].(map[string]any)
	assert.Equal(t, float64(wendao.AllianceArrayTotal), arr["total"])
	assert.Equal(t, float64(1), arr["strokes"])
	assert.Equal(t, float64(1), arr["my_strokes"])
	assert.Equal(t, float64(1), arr["seals_lit"])
	assert.Equal(t, false, arr["completed"])

	gotAlliance := alice.ok(http.MethodGet, path, nil)
	assert.Equal(t, float64(1), gotAlliance["array"].(map[string]any)["strokes"])

	// 相同 request_id 重发讨伐返回 replayed 且不重复扣血/发奖；不同阵容复用同一 request_id 被拒绝。
	replay := alice.ok(http.MethodPost, path+"/attack", map[string]any{"team": team3, "request_id": "atk-req-1"})
	assert.Equal(t, true, replay["replayed"])
	alice.fails(http.MethodPost, path+"/attack", map[string]any{"team": team3[:1], "request_id": "atk-req-1"})

	// 讨伐后待办切换为待领奖励，不再提示今天讨伐。
	keys := todoKeys(alice)
	assert.Contains(t, keys, "alliance_reward")
	assert.NotContains(t, keys, "alliance_boss")

	// 领奖带 request_id，断网重发返回 replayed 且不二次入账。
	beforeClaim := sectView(t, alice, map[string]any{"action": "sync"})["res"].(map[string]any)["stone"].(float64)
	claimed := alice.ok(http.MethodPost, path+"/claim", map[string]any{"request_id": "claim-req-1"})
	afterClaim := claimed["sect"].(map[string]any)["res"].(map[string]any)["stone"].(float64)
	assert.Greater(t, afterClaim, beforeClaim)
	claimReplay := alice.ok(http.MethodPost, path+"/claim", map[string]any{"request_id": "claim-req-1"})
	assert.Equal(t, true, claimReplay["replayed"])
	assert.Equal(t, afterClaim, claimReplay["sect"].(map[string]any)["res"].(map[string]any)["stone"].(float64))
	assert.NotContains(t, todoKeys(alice), "alliance_reward")

	// 同一天退盟转投 Bob 的仙盟 B，当天不能再讨伐；即使跨日到明天(仍同周)讨伐，也不重复发个人 1 次目标奖。
	createdB := bob.ok(http.MethodPost, path+"/create", map[string]any{"name": "赤霞盟"})
	allianceBId := createdB["alliance"].(map[string]any)["id"]
	alice.ok(http.MethodPost, path+"/leave", nil)
	alice.ok(http.MethodPost, path+"/join", map[string]any{"id": allianceBId})
	message := alice.fails(http.MethodPost, path+"/attack", map[string]any{"team": team3, "request_id": "atk-req-2"})
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameAllianceAttacked), message, "same-day alliance switch cannot attack twice")

	// 模拟次日（仍在本周）讨伐仙盟 B，确认个人 1 次目标已记入位图不再重复发放。
	require.NoError(t, env.db.Model(&model.SectAllianceMember{}).Where("user_id = ?", alice.user.Id).Update("attack_day", "2000-01-01").Error)
	editSect(t, alice, func(s *wendao.Sect) {
		if s.AllianceBoss != nil {
			s.AllianceBoss.AttackDay = "2000-01-01"
		}
	})
	hitB := alice.ok(http.MethodPost, path+"/attack", map[string]any{"team": team3, "request_id": "atk-req-3"})
	assert.NotContains(t, hitB["attack"].(map[string]any), "personal_gained", "personal goal 1 was already awarded in alliance A this week")
	assert.Equal(t, 0.0, alice.balance(), "alliances never pay game coins")
}

func newSectAlliancePair(t *testing.T) (*gameTestEnv, *gamePlayer, *gamePlayer) {
	t.Helper()
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	leader, member := env.player(0, gameTestIpA), env.player(0, gameTestIpB)
	for _, player := range []*gamePlayer{leader, member} {
		editSect(t, player, func(s *wendao.Sect) {
			s.Buildings[wendao.BuildingHall] = 2
			s.Res = wendao.Cost{Stone: 5000, Rep: 100}
		})
	}
	return env, leader, member
}

func TestSectAllianceWeeklyReportStaysWithAlliance(t *testing.T) {
	env, leaderA, leaderB := newSectAlliancePair(t)
	member := env.player(0, "192.0.2.3")
	foundTestSect(t, member)
	require.NoError(t, env.db.Model(&member.user).Update("display_name", "青云").Error)
	monday := time.Date(2027, 1, 4, 12, 0, 0, 0, time.Local)
	now := monday
	previous := wendaoNow
	wendaoNow = func() time.Time { return now }
	t.Cleanup(func() { wendaoNow = previous })

	const path = "/api/game/wendao/sect/alliance"
	a := leaderA.ok(http.MethodPost, path+"/create", map[string]any{"name": "甲盟"})["alliance"].(map[string]any)
	b := leaderB.ok(http.MethodPost, path+"/create", map[string]any{"name": "乙盟"})["alliance"].(map[string]any)
	require.NoError(t, env.db.Model(&model.SectAlliance{}).Where("id = ?", a["id"]).
		Updates(map[string]any{"boss_hp": 10000, "boss_max_hp": 10000}).Error)
	joined := member.ok(http.MethodPost, path+"/join", map[string]any{"id": a["id"]})
	disciples := joined["sect"].(map[string]any)["disciples"].([]any)
	team := []any{disciples[0].(map[string]any)["id"]}
	empty := map[string]any{"entries": []any{}, "strokes": 0.0, "first_striker": nil, "killer": nil, "contributors": 0.0}
	assert.Equal(t, empty, joined["boss"].(map[string]any)["weekly_report"])

	var report map[string]any
	for day, requestID := range []string{"first", "second", "kill"} {
		now = monday.AddDate(0, 0, day)
		if day == 2 {
			require.NoError(t, env.db.Model(&model.SectAlliance{}).Where("id = ?", a["id"]).Update("boss_hp", 1).Error)
		}
		body := map[string]any{"team": team, "request_id": requestID}
		hit := member.ok(http.MethodPost, path+"/attack", body)
		report = hit["boss"].(map[string]any)["weekly_report"].(map[string]any)
		entries := report["entries"].([]any)
		require.Len(t, entries, day+1)
		assert.Equal(t, float64(day+1), report["strokes"])
		assert.Equal(t, 1.0, report["contributors"])
		assert.Equal(t, entries[0], report["first_striker"])
		assert.Equal(t, map[string]any{
			"stroke": float64(day + 1), "user_id": float64(member.user.Id), "name": "青云",
			"damage": hit["attack"].(map[string]any)["damage"], "at": float64(now.Unix()),
			"first_strike": day == 0, "killing_blow": day == 2,
		}, entries[day])
		if day == 2 {
			assert.Equal(t, entries[2], report["killer"])
			replay := member.ok(http.MethodPost, path+"/attack", body)
			assert.Equal(t, report, replay["boss"].(map[string]any)["weekly_report"])
		} else {
			assert.Nil(t, report["killer"])
		}
	}

	member.ok(http.MethodPost, path+"/claim", nil)
	member.ok(http.MethodPost, path+"/leave", nil)
	require.NoError(t, env.db.Model(&member.user).Update("display_name", "新名").Error)
	switched := member.ok(http.MethodPost, path+"/join", map[string]any{"id": b["id"]})
	retained := leaderA.ok(http.MethodGet, path, nil)
	assert.Equal(t, report, retained["boss"].(map[string]any)["weekly_report"])
	assert.Equal(t, 0.0, retained["boss"].(map[string]any)["other_attackers"], "a departed contributor does not grant a combat bonus")
	assert.Equal(t, 3.0, retained["array"].(map[string]any)["strokes"])
	assert.Equal(t, 1.0, retained["array"].(map[string]any)["contributors"])
	assert.NotContains(t, retained["alliance"], "boss_log")
	assert.Equal(t, empty, switched["boss"].(map[string]any)["weekly_report"])
	array := switched["array"].(map[string]any)
	assert.Equal(t, 0.0, array["strokes"])
	assert.Equal(t, 0.0, array["contributors"])
	assert.Equal(t, 3.0, array["my_strokes"])
	assert.Equal(t, 2.0, array["seals_lit"])

	now = monday.AddDate(0, 0, 3)
	require.NoError(t, env.db.Model(&model.SectAlliance{}).Where("id = ?", b["id"]).Update("boss_hp", 1).Error)
	hit := member.ok(http.MethodPost, path+"/attack", map[string]any{"team": team})
	assert.NotContains(t, hit["attack"], "stages_gained")
	assert.NotContains(t, hit["attack"], "personal_gained")
	assert.Equal(t, float64(wendao.AllianceAttackReward(1).Stone), hit["member"].(map[string]any)["pending_stone"])
	assert.Equal(t, 0.0, hit["member"].(map[string]any)["pending_pills"])
	assert.Equal(t, 1.0, hit["array"].(map[string]any)["strokes"])
	assert.Equal(t, 4.0, hit["array"].(map[string]any)["my_strokes"])
	next := hit["boss"].(map[string]any)["weekly_report"].(map[string]any)
	assert.Equal(t, next["first_striker"], next["killer"])
	assert.Equal(t, "新名", next["killer"].(map[string]any)["name"])
	assert.Zero(t, member.balance())

	now = monday.AddDate(0, 0, 7)
	view := member.ok(http.MethodGet, path, nil)
	assert.Equal(t, empty, view["boss"].(map[string]any)["weekly_report"])
	assert.Equal(t, 0.0, view["array"].(map[string]any)["my_strokes"])
	fresh := member.ok(http.MethodPost, path+"/attack", map[string]any{"team": team})
	newReport := fresh["boss"].(map[string]any)["weekly_report"].(map[string]any)
	assert.Equal(t, 1.0, newReport["strokes"])
	assert.Nil(t, newReport["killer"])
	assert.Equal(t, float64(now.Unix()), newReport["first_striker"].(map[string]any)["at"])
}

func TestSectAllianceCorruptWeeklyReportDoesNotBlockAttack(t *testing.T) {
	env, leader, member := newSectAlliancePair(t)
	const path = "/api/game/wendao/sect/alliance"
	created := leader.ok(http.MethodPost, path+"/create", map[string]any{"name": "修复盟"})
	id := created["alliance"].(map[string]any)["id"]
	joined := member.ok(http.MethodPost, path+"/join", map[string]any{"id": id})
	first := created["sect"].(map[string]any)["disciples"].([]any)[0].(map[string]any)
	leader.ok(http.MethodPost, path+"/attack", map[string]any{"team": []any{first["id"]}})
	// 类型错误会让 JSON 解码器填入部分字段，不能把这 99 笔带入下一次结算。
	require.NoError(t, env.db.Model(&model.SectAlliance{}).Where("id = ?", id).
		Updates(map[string]any{"boss_hp": 1, "boss_log": `{"strokes":99,"contributor_ids":[42],"entries":"bad"}`}).Error)
	view := member.ok(http.MethodGet, path, nil)
	assert.Equal(t, 1.0, view["array"].(map[string]any)["raw_strokes"])
	assert.Empty(t, view["boss"].(map[string]any)["weekly_report"].(map[string]any)["entries"])

	second := joined["sect"].(map[string]any)["disciples"].([]any)[0].(map[string]any)
	hit := member.ok(http.MethodPost, path+"/attack", map[string]any{"team": []any{second["id"]}})
	report := hit["boss"].(map[string]any)["weekly_report"].(map[string]any)
	assert.Equal(t, 2.0, report["strokes"])
	assert.Equal(t, 2.0, report["contributors"])
	assert.Nil(t, report["first_striker"])
	require.Len(t, report["entries"], 1)
	assert.Equal(t, 2.0, report["killer"].(map[string]any)["stroke"])
	assert.Equal(t, report, leader.ok(http.MethodGet, path, nil)["boss"].(map[string]any)["weekly_report"])
	assert.Zero(t, member.balance())
}

func TestSectAllianceStaleLeaveAndUpgradeExpectedLevel(t *testing.T) {
	env, leader, member := newSectAlliancePair(t)
	const path = "/api/game/wendao/sect/alliance"
	stale := i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState)

	first := leader.ok(http.MethodPost, path+"/create", map[string]any{"name": "青云盟"})
	oldID := first["alliance"].(map[string]any)["id"]
	member.ok(http.MethodPost, path+"/join", map[string]any{"id": oldID})
	leave := map[string]any{"expected_alliance_id": oldID}
	member.ok(http.MethodPost, path+"/leave", leave)
	leader.ok(http.MethodPost, path+"/leave", leave)

	// 盟主与成员一起换盟，旧确认框中的身份和目标仍然有效，只有盟号过期。
	second := leader.ok(http.MethodPost, path+"/create", map[string]any{"name": "赤霞盟"})
	id := int(second["alliance"].(map[string]any)["id"].(float64))
	require.NotEqualValues(t, oldID, id)
	member.ok(http.MethodPost, path+"/join", map[string]any{"id": id})
	before := wendaoSaveRow(t, member)
	assert.Equal(t, stale, member.fails(http.MethodPost, path+"/leave", leave))
	assert.Equal(t, stale, leader.fails(http.MethodPost, path+"/leave", map[string]any{
		"user_id": member.user.Id, "expected_alliance_id": oldID,
	}))
	assert.Equal(t, before, wendaoSaveRow(t, member))
	alliance, row, err := model.GetSectAllianceOf(member.user.Id)
	require.NoError(t, err)
	require.NotNil(t, row)
	require.NotNil(t, alliance)
	assert.Equal(t, id, row.AllianceId)
	assert.Equal(t, 2, alliance.Members)

	// 盟资刚好能连升两级，旧页面不能按第二级的价格继续扣款。
	require.NoError(t, env.db.Model(alliance).Update("funds", 13000).Error)
	for _, body := range []map[string]any{
		{"expected_alliance_id": oldID, "expected_level": 1},
		{"expected_alliance_id": 0},
		{"expected_level": 0},
	} {
		assert.Equal(t, stale, leader.fails(http.MethodPost, path+"/upgrade", body))
	}
	upgrade := map[string]any{"expected_alliance_id": id, "expected_level": 1}
	leader.ok(http.MethodPost, path+"/upgrade", upgrade)
	assert.Equal(t, stale, leader.fails(http.MethodPost, path+"/upgrade", upgrade))
	current, _, err := model.GetSectAllianceOf(leader.user.Id)
	require.NoError(t, err)
	require.NotNil(t, current)
	assert.Equal(t, 2, current.Level)
	assert.Equal(t, int64(10000), current.Funds)
}

func TestSectAllianceWeekAfterLockAndReplay(t *testing.T) {
	env, leader, member := newSectAlliancePair(t)
	const path = "/api/game/wendao/sect/alliance"
	before := time.Date(2027, 1, 3, 23, 59, 59, 0, time.Local)
	after := before.Add(time.Second)
	now := before
	previous := wendaoNow
	wendaoNow = func() time.Time { return now }
	t.Cleanup(func() { wendaoNow = previous })

	// 三种操作分别等到最后一把锁才跨入新周。
	const callback = "alliance-week-boundary"
	action := "create"
	require.NoError(t, env.db.Callback().Query().After("gorm:query").Register(callback, func(tx *gorm.DB) {
		_, save := tx.Statement.Dest.(*model.GameSave)
		_, alliance := tx.Statement.Dest.(*model.SectAlliance)
		_, row := tx.Statement.Dest.(*model.SectAllianceMember)
		if (action == "create" && save) || (action == "join" && alliance) || (action == "attack" && row) {
			now = after
		}
	}))
	t.Cleanup(func() { require.NoError(t, env.db.Callback().Query().Remove(callback)) })
	created := leader.ok(http.MethodPost, path+"/create", map[string]any{"name": "跨年盟"})
	alliance := created["alliance"].(map[string]any)
	assert.Equal(t, "2027-W01", alliance["week"])
	assert.Equal(t, float64(after.Unix()), alliance["created_at"])

	now, action = before, "join"
	joined := member.ok(http.MethodPost, path+"/join", map[string]any{"id": alliance["id"]})
	row := joined["member"].(map[string]any)
	assert.Equal(t, "2027-W01", row["week"])
	assert.Equal(t, float64(after.Unix()), row["joined_at"])

	now, action = before, "attack"
	disciples := joined["sect"].(map[string]any)["disciples"].([]any)
	body := map[string]any{"team": []any{disciples[0].(map[string]any)["id"]}, "request_id": "monday"}
	hit := member.ok(http.MethodPost, path+"/attack", body)
	assert.Equal(t, "2027-01-04", hit["member"].(map[string]any)["attack_day"])
	save, err := loadWendaoSave(member.user.Id)
	require.NoError(t, err)
	require.NotNil(t, save.Receipt("monday"))
	assert.Equal(t, after.Unix(), save.Receipt("monday").At)
	assert.Equal(t, "2027-W01", save.Sect.AllianceBoss.Week)

	now, action = before, ""
	replay := member.ok(http.MethodPost, path+"/attack", body)
	assert.Equal(t, true, replay["replayed"])
	assert.Equal(t, hit["boss"], replay["boss"])
	assert.Equal(t, hit["array"], replay["array"])
	body["request_id"] = "sunday"
	message := member.fails(http.MethodPost, path+"/attack", body)
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState), message)
	current, attacker, err := model.GetSectAllianceOf(member.user.Id)
	require.NoError(t, err)
	assert.Equal(t, "2027-W01", current.Week)
	assert.Equal(t, hit["alliance"].(map[string]any)["boss_hp"], float64(current.BossHp))
	assert.Equal(t, 1, attacker.WeekAttacks)
	unchanged, err := loadWendaoSave(member.user.Id)
	require.NoError(t, err)
	assert.Equal(t, save, unchanged)

	member.ok(http.MethodPost, path+"/leave", nil)
	member.fails(http.MethodPost, path+"/create", map[string]any{"name": "旧周盟"})
	member.fails(http.MethodPost, path+"/join", map[string]any{"id": alliance["id"]})
	now = after
	rejoined := member.ok(http.MethodPost, path+"/join", map[string]any{"id": alliance["id"]})
	assert.Equal(t, 1.0, rejoined["member"].(map[string]any)["week_attacks"])
}

func TestSectAllianceAssistRejectsOlderDay(t *testing.T) {
	env, leader, member := newSectAlliancePair(t)
	const path = "/api/game/wendao/sect/alliance"
	created := leader.ok(http.MethodPost, path+"/create", map[string]any{"name": "互助盟"})
	member.ok(http.MethodPost, path+"/join", map[string]any{"id": created["alliance"].(map[string]any)["id"]})

	before := time.Date(2027, 1, 3, 23, 59, 59, 0, time.Local)
	crossMidnightOnSaveLock(t, env, before)
	body := map[string]any{"target_user_id": member.user.Id, "request_id": "today"}
	leader.ok(http.MethodPost, path+"/assist", body)
	saved, err := loadWendaoSave(leader.user.Id)
	require.NoError(t, err)
	require.NotNil(t, saved.Receipt("today"))
	assert.Equal(t, before.Unix()+1, saved.Receipt("today").At)
	assert.Equal(t, "2027-01-04", saved.Sect.AllianceBoss.AssistDay)
	assert.Equal(t, []int{member.user.Id}, saved.Sect.AllianceBoss.Assisted)

	wendaoNow = func() time.Time { return before }
	replay := leader.ok(http.MethodPost, path+"/assist", body)
	assert.Equal(t, true, replay["replayed"])
	assert.Equal(t, 1.0, replay["assist_used"])
	assert.Equal(t, []any{float64(member.user.Id)}, replay["assisted_ids"])
	body["request_id"] = "yesterday"
	message := leader.fails(http.MethodPost, path+"/assist", body)
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameSectUnavailable), message)
	unchanged, err := loadWendaoSave(leader.user.Id)
	require.NoError(t, err)
	assert.Equal(t, saved, unchanged)
	alliance, sender, err := model.GetSectAllianceOf(leader.user.Id)
	require.NoError(t, err)
	assert.Equal(t, int64(wendao.AllianceAssistFunds), alliance.Funds)
	assert.Equal(t, int64(wendao.AllianceAssistContrib), sender.Contribution)
}

// 仙盟「同门灵气互助」：每日最多 3 次、同盟不同成员每人 1 次，不能互助自己或盟外之人；给发起者灵石 80 + 声望 10，
// 事务内同时增加盟资 +20 与贡献 +20，支持 request_id 幂等且绝不发游戏币。
func TestSectAllianceDailySpiritAssist(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	alice := env.player(0, gameTestIpA)
	bob := env.player(0, gameTestIpB)
	carol := env.player(0, gameTestIpA)
	dave := env.player(0, gameTestIpB)
	outsider := env.player(0, gameTestIpA)
	const path = "/api/game/wendao/sect/alliance"

	for _, p := range []*gamePlayer{alice, bob, carol, dave, outsider} {
		sectView(t, p, map[string]any{"action": "sync"})
		editSect(t, p, func(s *wendao.Sect) {
			s.Buildings[wendao.BuildingHall] = 2
			s.Res = wendao.Cost{Stone: 5000, Herb: 500, Ore: 100, Rep: 100}
		})
	}
	created := alice.ok(http.MethodPost, path+"/create", map[string]any{"name": "灵气盟"})
	allianceId := created["alliance"].(map[string]any)["id"]
	assert.Equal(t, float64(0), created["assist_used"])
	assert.Equal(t, float64(wendao.AllianceAssistDailyLimit), created["assist_limit"])
	assert.Empty(t, created["assisted_ids"])

	for _, p := range []*gamePlayer{bob, carol, dave} {
		p.ok(http.MethodPost, path+"/join", map[string]any{"id": allianceId})
	}

	// 不能互助自己或盟外成员。
	alice.fails(http.MethodPost, path+"/assist", map[string]any{"target_user_id": alice.user.Id})
	alice.fails(http.MethodPost, path+"/assist", map[string]any{"target_user_id": outsider.user.Id})

	beforeStone := sectView(t, alice, map[string]any{"action": "sync"})["res"].(map[string]any)["stone"].(float64)
	beforeRep := sectView(t, alice, map[string]any{"action": "sync"})["res"].(map[string]any)["rep"].(float64)

	res1 := alice.ok(http.MethodPost, path+"/assist", map[string]any{"target_user_id": bob.user.Id, "request_id": "assist-1"})
	assert.Equal(t, float64(1), res1["assist_used"])
	assert.Equal(t, []any{float64(bob.user.Id)}, res1["assisted_ids"])
	assert.Equal(t, float64(wendao.AllianceAssistFunds), res1["alliance"].(map[string]any)["funds"])
	assert.Equal(t, float64(wendao.AllianceAssistContrib), res1["member"].(map[string]any)["contribution"])
	assert.Equal(t, beforeStone+float64(wendao.AllianceAssistReward.Stone), res1["sect"].(map[string]any)["res"].(map[string]any)["stone"])
	assert.Equal(t, beforeRep+float64(wendao.AllianceAssistReward.Rep), res1["sect"].(map[string]any)["res"].(map[string]any)["rep"])

	// 幂等重发返回 replayed，不重复增加盟资、贡献与宗门灵石。
	replay1 := alice.ok(http.MethodPost, path+"/assist", map[string]any{"target_user_id": bob.user.Id, "request_id": "assist-1"})
	assert.Equal(t, true, replay1["replayed"])
	assert.Equal(t, float64(wendao.AllianceAssistFunds), replay1["alliance"].(map[string]any)["funds"])
	assert.Equal(t, float64(wendao.AllianceAssistContrib), replay1["member"].(map[string]any)["contribution"])

	// 同一天不能再次互助同一同门。
	alice.fails(http.MethodPost, path+"/assist", map[string]any{"target_user_id": bob.user.Id, "request_id": "assist-1-dup"})

	// 再助威 2 位同门达到 3/3 上限。
	alice.ok(http.MethodPost, path+"/assist", map[string]any{"target_user_id": carol.user.Id, "request_id": "assist-2"})
	res3 := alice.ok(http.MethodPost, path+"/assist", map[string]any{"target_user_id": dave.user.Id, "request_id": "assist-3"})
	assert.Equal(t, float64(3), res3["assist_used"])
	assert.Equal(t, float64(3*wendao.AllianceAssistFunds), res3["alliance"].(map[string]any)["funds"])
	assert.Equal(t, float64(3*wendao.AllianceAssistContrib), res3["member"].(map[string]any)["contribution"])
	assert.Equal(t, 0.0, alice.balance(), "alliance spirit assist never pays game coins")

	// 第 4 位同门超过每日 3 次上限，拒绝。
	fifth := env.player(0, gameTestIpB)
	sectView(t, fifth, map[string]any{"action": "sync"})
	editSect(t, fifth, func(s *wendao.Sect) { s.Buildings[wendao.BuildingHall] = 2 })
	fifth.ok(http.MethodPost, path+"/join", map[string]any{"id": allianceId})
	alice.fails(http.MethodPost, path+"/assist", map[string]any{"target_user_id": fifth.user.Id, "request_id": "assist-4"})
}

// 仙盟藏宝库端到端契约：GET 返回 5 件目录与本周已兑次数；POST /vault/buy 原子扣减成员个人贡献并发放物品（零游戏币），
// 校验仙盟等级门槛、周限购与 request_id 幂等，且退盟换盟无法绕过本周限购。
func TestSectAllianceVaultBuyIdempotencyAndCrossAllianceCap(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	alice := env.player(0, gameTestIpA)
	bob := env.player(0, gameTestIpB)
	const path = "/api/game/wendao/sect/alliance"

	for _, p := range []*gamePlayer{alice, bob} {
		p.ok(http.MethodPost, "/api/game/wendao/hero/action", map[string]any{"action": "create", "class": "warrior"})
		sectView(t, p, map[string]any{"action": "sync"})
		editSect(t, p, func(s *wendao.Sect) {
			s.Buildings[wendao.BuildingHall] = 2
			s.Res = wendao.Cost{Stone: 5000, Herb: 500, Ore: 100, Rep: 100}
		})
	}

	// 未入盟不能兑换藏宝库。
	alice.fails(http.MethodPost, path+"/vault/buy", map[string]any{"item": "vault_qi", "request_id": "v-no-alliance"})

	createdA := alice.ok(http.MethodPost, path+"/create", map[string]any{"name": "藏宝甲盟"})
	allianceAId := int(createdA["alliance"].(map[string]any)["id"].(float64))
	vaultList := createdA["vault"].([]any)
	require.Len(t, vaultList, 5)
	assert.Equal(t, "vault_essence", vaultList[0].(map[string]any)["id"])
	assert.Equal(t, true, vaultList[0].(map[string]any)["unlocked"])
	assert.Equal(t, false, vaultList[2].(map[string]any)["unlocked"], "vault_break requires alliance level 2")

	// 贡献为 0 时拒绝兑换。
	msg := alice.fails(http.MethodPost, path+"/vault/buy", map[string]any{"item": "vault_qi", "request_id": "v-no-contrib"})
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameSectResources), msg)

	// 捐献获得 500 贡献，先试 1 级仙盟下买 2 级好物被拒。
	alice.ok(http.MethodPost, path+"/donate", map[string]any{"stone": 500, "request_id": "v-don-1"})
	msg = alice.fails(http.MethodPost, path+"/vault/buy", map[string]any{"item": "vault_break", "request_id": "v-lv-low"})
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameSectUnavailable), msg)

	// 兑换 vault_essence (30 器魂，花 60 贡献)，校验贡献原子扣减、器魂到账与幂等重放。
	bought1 := alice.ok(http.MethodPost, path+"/vault/buy", map[string]any{"item": "vault_essence", "request_id": "v-ess-1"})
	assert.Equal(t, float64(440), bought1["member"].(map[string]any)["contribution"])
	assert.Equal(t, float64(30), bought1["hero_essence"])
	assert.Equal(t, float64(1), bought1["vault_bought"].(map[string]any)["vault_essence"])
	assert.Equal(t, float64(2), bought1["vault"].([]any)[0].(map[string]any)["remaining"])

	replay1 := alice.ok(http.MethodPost, path+"/vault/buy", map[string]any{"item": "vault_essence", "request_id": "v-ess-1"})
	assert.Equal(t, true, replay1["replayed"])
	assert.Equal(t, float64(440), replay1["member"].(map[string]any)["contribution"], "replayed request must not deduct contribution twice")

	// 不同商品复用同一 request_id 被拒绝。
	alice.fails(http.MethodPost, path+"/vault/buy", map[string]any{"item": "vault_qi", "request_id": "v-ess-1"})

	// 升到 3 级仙盟，买满 1 次七彩莲，确认跨盟换盟不能绕过每周限兑。
	require.NoError(t, env.db.Model(&model.SectAlliance{}).Where("id = ?", allianceAId).Update("level", 3).Error)
	lotusRes := alice.ok(http.MethodPost, path+"/vault/buy", map[string]any{"item": "vault_lotus", "request_id": "v-lotus-1"})
	assert.Equal(t, float64(440-180), lotusRes["member"].(map[string]any)["contribution"])
	assert.Equal(t, float64(1), lotusRes["sect"].(map[string]any)["rare"].(map[string]any)[wendao.RareLotus])
	assert.Equal(t, float64(0), lotusRes["vault"].([]any)[4].(map[string]any)["remaining"])

	// 再次买七彩莲超过周上限 1 次，拒绝。
	alice.fails(http.MethodPost, path+"/vault/buy", map[string]any{"item": "vault_lotus", "request_id": "v-lotus-2"})

	// 退盟加入 Bob 的 3 级仙盟并重新捐献贡献，仍不能再次兑换本周已满额的七彩莲。
	createdB := bob.ok(http.MethodPost, path+"/create", map[string]any{"name": "藏宝乙盟"})
	allianceBId := int(createdB["alliance"].(map[string]any)["id"].(float64))
	require.NoError(t, env.db.Model(&model.SectAlliance{}).Where("id = ?", allianceBId).Update("level", 3).Error)
	alice.ok(http.MethodPost, path+"/leave", nil)
	alice.ok(http.MethodPost, path+"/join", map[string]any{"id": allianceBId})
	alice.ok(http.MethodPost, path+"/donate", map[string]any{"stone": 300, "request_id": "v-don-2"})
	alice.fails(http.MethodPost, path+"/vault/buy", map[string]any{"item": "vault_lotus", "request_id": "v-lotus-cross"})

	// 但本周尚未满额的聚气丹可以正常兑换。
	qiBefore, _ := sectView(t, alice, map[string]any{"action": "sync"})["pills"].(map[string]any)[wendao.PillQi].(float64)
	qiRes := alice.ok(http.MethodPost, path+"/vault/buy", map[string]any{"item": "vault_qi", "request_id": "v-qi-1"})
	assert.Equal(t, float64(250), qiRes["member"].(map[string]any)["contribution"])
	assert.Equal(t, qiBefore+2, qiRes["sect"].(map[string]any)["pills"].(map[string]any)[wendao.PillQi])
	assert.Equal(t, 0.0, alice.balance(), "alliance vault never pays game coins")
}

const vaultAlliancePath = "/api/game/wendao/sect/alliance"

func newVaultBuyer(t *testing.T) (*gameTestEnv, *gamePlayer) {
	t.Helper()
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	player := env.player(0, gameTestIpA)
	player.ok(http.MethodPost, "/api/game/wendao/hero/action", map[string]any{"action": "create", "class": "warrior"})
	editSect(t, player, func(s *wendao.Sect) {
		s.Buildings[wendao.BuildingHall] = 2
		s.Res = wendao.Cost{Stone: 5000, Herb: 500, Ore: 100, Rep: 100}
	})
	player.ok(http.MethodPost, vaultAlliancePath+"/create", map[string]any{"name": "藏宝盟"})
	player.ok(http.MethodPost, vaultAlliancePath+"/donate", map[string]any{"stone": 500})
	return env, player
}

func TestVaultCommittedWhenViewReadFails(t *testing.T) {
	for _, failure := range []string{"alliance", "save", "parse"} {
		t.Run(failure, func(t *testing.T) {
			env, player := newVaultBuyer(t)
			const callback = "vault-view-fault"
			// 锁内和刷新都按主键读单行，只对事务外的刷新注入故障。
			require.NoError(t, env.db.Callback().Query().After("gorm:query").Register(callback, func(tx *gorm.DB) {
				if _, inTx := tx.Statement.ConnPool.(gorm.TxCommitter); inTx {
					return
				}
				switch row := tx.Statement.Dest.(type) {
				case *model.SectAlliance:
					if failure == "alliance" {
						tx.AddError(errors.New("alliance unavailable"))
					}
				case *model.GameSave:
					if failure == "save" {
						tx.AddError(errors.New("save unavailable"))
					} else if failure == "parse" && tx.RowsAffected > 0 {
						row.Data = "{"
					}
				}
			}))
			const path = vaultAlliancePath + "/vault/buy"
			body := map[string]any{"item": "vault_essence", "request_id": "buy", "supports_refresh": true}
			bought := player.ok(http.MethodPost, path, body)
			assert.Equal(t, true, bought["refresh_required"])
			assert.Equal(t, "vault_essence", bought["vault_item"])
			assert.Equal(t, 60.0, bought["vault_cost"])
			assert.Equal(t, 30.0, bought["hero_essence"])
			assert.Equal(t, 440.0, bought["member"].(map[string]any)["contribution"])
			assert.Equal(t, map[string]any{"vault_essence": 1.0}, bought["vault_bought"])

			// 丢失第一次响应，重放时刷新仍失败。能力标记不参与商品摘要。
			replay := player.ok(http.MethodPost, path, body)
			assert.Equal(t, true, replay["replayed"])
			assert.Equal(t, true, replay["refresh_required"])
			assert.Empty(t, replay["events"])
			assert.NotContains(t, replay, "member")
			assert.NotContains(t, replay, "vault_bought")
			delete(body, "supports_refresh")
			legacy := player.ok(http.MethodPost, path, body)
			assert.Equal(t, true, legacy["replayed"])
			assert.Len(t, legacy["vault"], 5)
			assert.Equal(t, 440.0, legacy["member"].(map[string]any)["contribution"])
			assert.NotNil(t, legacy["alliance"])
			assert.NotNil(t, legacy["sect"])

			require.NoError(t, env.db.Callback().Query().Remove(callback))
			view := player.ok(http.MethodGet, vaultAlliancePath, nil)
			assert.Equal(t, 440.0, view["member"].(map[string]any)["contribution"])
			assert.Equal(t, map[string]any{"vault_essence": 1.0}, view["vault_bought"])
			save, err := loadWendaoSave(player.user.Id)
			require.NoError(t, err)
			assert.Equal(t, 30, save.Hero.Essence)
			assert.Equal(t, map[string]int{"vault_essence": 1}, save.Sect.AllianceBoss.VaultBought)
		})
	}
}

func TestVaultUsesISOWeekAfterSaveLock(t *testing.T) {
	env, player := newVaultBuyer(t)
	// 2027 年第一个周日仍属 2026-W53，周一才进入 2027-W01。
	before := time.Date(2027, 1, 3, 23, 59, 59, 0, time.Local)
	crossMidnightOnSaveLock(t, env, before)
	body := map[string]any{"item": "vault_qi", "request_id": "new-week"}
	const path = vaultAlliancePath + "/vault/buy"
	bought := player.ok(http.MethodPost, path, body)
	assert.Equal(t, "2027-W01", bought["week"])
	assert.Equal(t, map[string]any{"vault_qi": 1.0}, bought["vault_bought"])
	replay := player.ok(http.MethodPost, path, body)
	assert.Equal(t, true, replay["replayed"])
	assert.Empty(t, replay["events"])
	assert.Equal(t, 450.0, replay["member"].(map[string]any)["contribution"])
	save, err := loadWendaoSave(player.user.Id)
	require.NoError(t, err)
	assert.Equal(t, "2027-W01", save.Sect.AllianceBoss.VaultWeek)
	assert.Equal(t, 2, save.Sect.Pills[wendao.PillQi])
	require.NotNil(t, save.Receipt("new-week"))
	assert.Equal(t, before.Unix()+1, save.Receipt("new-week").At)
}

func TestSectAllianceClaimRequiresFullCredit(t *testing.T) {
	const path = "/api/game/wendao/sect/alliance"
	for _, tc := range []struct {
		name           string
		stock, pending [3]int
		message        string
	}{
		{"full", [3]int{math.MaxInt, math.MaxInt, math.MaxInt}, [3]int{7, 2, 1}, i18n.MsgGameShopItemLimit},
		{"partial stone", [3]int{math.MaxInt - 2, 0, 0}, [3]int{7, 2, 1}, i18n.MsgGameShopItemLimit},
		{"partial pills", [3]int{0, 0, math.MaxInt - 1}, [3]int{7, 2, 2}, i18n.MsgGameShopItemLimit},
		{"negative pending", [3]int{}, [3]int{7, -1, 1}, i18n.MsgGameWendaoStaleState},
	} {
		t.Run(tc.name, func(t *testing.T) {
			env, player, _ := newSectAlliancePair(t)
			player.ok(http.MethodPost, path+"/create", map[string]any{"name": "青云盟"})
			editSect(t, player, func(s *wendao.Sect) {
				s.Res.Stone, s.Res.Rep, s.Pills[wendao.PillBreak] = tc.stock[0], tc.stock[1], tc.stock[2]
			})
			require.NoError(t, env.db.Model(&model.SectAllianceMember{}).Where("user_id = ?", player.user.Id).
				Updates(map[string]any{"pending_stone": tc.pending[0], "pending_rep": tc.pending[1], "pending_pills": tc.pending[2]}).Error)
			var beforeMember model.SectAllianceMember
			require.NoError(t, env.db.First(&beforeMember, player.user.Id).Error)
			before := wendaoSaveRow(t, player)
			req := map[string]any{"request_id": "claim-once"}
			msg := player.fails(http.MethodPost, path+"/claim", req)
			assert.Equal(t, i18n.Translate(i18n.LangEn, tc.message), msg)
			assert.Equal(t, before, wendaoSaveRow(t, player))
			var afterMember model.SectAllianceMember
			require.NoError(t, env.db.First(&afterMember, player.user.Id).Error)
			assert.Equal(t, beforeMember, afterMember)

			// 腾出容量或修复异常余额后，同一请求号仍能整笔入账一次。
			editSect(t, player, func(s *wendao.Sect) {
				s.Last = freezeSectClock(t)
				s.Res.Stone, s.Res.Rep, s.Pills[wendao.PillBreak] = 0, 0, 0
			})
			require.NoError(t, env.db.Model(&beforeMember).Update("pending_rep", 2).Error)
			claimed := player.ok(http.MethodPost, path+"/claim", req)
			assert.Len(t, claimed["events"], 3)
			s := saveOf(t, player).Sect
			assert.Equal(t, [3]int{7, 2, tc.pending[2]}, [3]int{s.Res.Stone, s.Res.Rep, s.Pills[wendao.PillBreak]})
			_, member, err := model.GetSectAllianceOf(player.user.Id)
			require.NoError(t, err)
			assert.Zero(t, [3]int{member.PendingStone, member.PendingRep, member.PendingPills})
			after := wendaoSaveRow(t, player)
			assert.Equal(t, true, player.ok(http.MethodPost, path+"/claim", req)["replayed"])
			assert.Equal(t, after, wendaoSaveRow(t, player))
		})
	}
}

func TestSectAllianceClaimChunkedReceipt(t *testing.T) {
	const path = "/api/game/wendao/sect/alliance"
	env, player, _ := newSectAlliancePair(t)
	player.ok(http.MethodPost, path+"/create", map[string]any{"name": "青云盟"})
	freezeSectClock(t)
	chunked := func(body string) map[string]any {
		t.Helper()
		req := httptest.NewRequest(http.MethodPost, path+"/claim", strings.NewReader(body))
		req.ContentLength = -1
		req.TransferEncoding = []string{"chunked"}
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("New-Api-User", strconv.Itoa(player.user.Id))
		req.Header.Set("X-Forwarded-For", player.ip)
		for _, cookie := range player.cookies {
			req.AddCookie(cookie)
		}
		rec := httptest.NewRecorder()
		env.router.ServeHTTP(rec, req)
		var response map[string]any
		require.NoError(t, common.Unmarshal(rec.Body.Bytes(), &response))
		return response
	}

	member := &model.SectAllianceMember{UserId: player.user.Id}
	require.NoError(t, env.db.Model(member).Update("pending_rep", 2).Error)
	const body = `{"request_id":"claim-once"}`
	before := saveOf(t, player).Sect.Res.Rep
	require.Equal(t, true, chunked(body)["success"])
	assert.Equal(t, before+2, saveOf(t, player).Sect.Res.Rep)
	after := wendaoSaveRow(t, player)

	// 第一次响应丢失后又有一笔奖励。重发原请求或提交损坏的请求都不能领走新余额。
	require.NoError(t, env.db.Model(member).Update("pending_rep", 3).Error)
	retry := player.ok(http.MethodPost, path+"/claim", map[string]any{"request_id": "claim-once"})
	assert.Equal(t, true, retry["replayed"])
	assert.Empty(t, retry["events"])
	for _, invalid := range []string{`{"request_id":`, `{}{}`} {
		response := chunked(invalid)
		assert.Equal(t, false, response["success"])
		assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgInvalidParams), response["message"])
	}
	assert.Equal(t, after, wendaoSaveRow(t, player))
	require.NoError(t, env.db.First(member).Error)
	assert.Equal(t, 3, member.PendingRep)
	require.Equal(t, true, chunked("")["success"], "legacy empty body")
	assert.Equal(t, before+5, saveOf(t, player).Sect.Res.Rep)
}
