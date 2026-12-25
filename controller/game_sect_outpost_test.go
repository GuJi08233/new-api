package controller

import (
	"errors"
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

const outpostPath = "/api/game/wendao/sect/outpost"

func prepareOutpostSect(t *testing.T, player *gamePlayer) int {
	t.Helper()
	player.ok(http.MethodPost, "/api/game/wendao/hero/action", map[string]any{"action": "create", "class": dungeon.ClassWarrior})
	foundTestSect(t, player)
	var disciple int
	editWendao(t, player, func(save *wendao.Save) {
		save.Sect.Buildings[wendao.BuildingHall] = 3
		save.Sect.Res = wendao.Cost{Stone: 10000, Herb: 5000, Ore: 5000, Rep: 1000}
		save.Hero.Realm = 1
		save.Hero.Nodes["c2_arrive"] = &wendao.NodeRecord{Clears: 1}
		save.Sect.Disciples[0].Realm = 1
		disciple = save.Sect.Disciples[0].Id
	})
	return disciple
}

func wendaoSaveRow(t *testing.T, player *gamePlayer) model.GameSave {
	t.Helper()
	var row model.GameSave
	require.NoError(t, player.env.db.Where("user_id = ? AND game = ?", player.user.Id, wendao.SaveKey).Take(&row).Error)
	return row
}

func TestWendaoOutpostAlliancePreview(t *testing.T) {
	require.NoError(t, i18n.Init())
	const alliancePath = "/api/game/wendao/sect/alliance"
	const actionPath = "/api/game/wendao/sect/action"
	for _, tc := range []struct {
		name     string
		from, to int
	}{
		{"leave", 5, 0},
		{"switch", 5, 2},
		{"upgrade", 4, 5},
	} {
		t.Run(tc.name, func(t *testing.T) {
			env := newGameTestEnv(t, sectSettings())
			synctest.Test(t, func(t *testing.T) {
				player := env.player(0, gameTestIpA)
				disciple := prepareOutpostSect(t, player)
				player.ok(http.MethodPost, alliancePath+"/create", map[string]any{"name": "青云盟"})
				require.NoError(t, env.db.Model(&model.SectAlliance{}).Where("leader_id = ?", player.user.Id).
					Updates(map[string]any{"level": tc.from, "funds": wendao.AllianceUpgradeFunds(tc.from)}).Error)

				var teacher int
				editWendao(t, player, func(save *wendao.Save) {
					save.Hero.Realm = 2
					save.Hero.Nodes["c3_arrive"] = &wendao.NodeRecord{Clears: 1}
					save.Sect.Buildings[wendao.BuildingAlchemy] = 1
					save.Sect.Disciples[0].Trait = wendao.TraitSteady
					save.Sect.Disciples[1].Realm = wendao.LineageMinRealm
					teacher = save.Sect.Disciples[1].Id
				})
				built := player.ok(http.MethodPost, outpostPath, map[string]any{"action": "build", "region": 1})
				candidate := built["sect"].(map[string]any)["recruits"].([]any)[0].(map[string]any)
				receipts := []struct {
					path string
					body map[string]any
				}{
					{outpostPath, map[string]any{"action": "station", "region": 1, "disciple": disciple, "request_id": "station"}},
					{lineagePath, map[string]any{"action": "recruit", "teacher": teacher, "index": 0, "candidate_sum": candidate["sum"], "request_id": "recruit"}},
					{actionPath, map[string]any{"action": "craft", "pill": wendao.PillHeal, "count": 1, "request_id": "craft"}},
				}
				for _, req := range receipts {
					player.ok(http.MethodPost, req.path, req.body)
				}
				editSect(t, player, func(s *wendao.Sect) {
					s.Last = common.GetTimestamp() - 7200
					s.Carry.Stone = 0.5
				})

				if tc.name == "upgrade" {
					player.ok(http.MethodPost, alliancePath+"/upgrade", nil)
				} else {
					player.ok(http.MethodPost, alliancePath+"/leave", nil)
					if tc.name == "switch" {
						other := &model.SectAlliance{Name: "赤霞盟", Level: tc.to, LeaderId: env.player(0, gameTestIpB).user.Id, Members: 1}
						require.NoError(t, env.db.Create(other).Error)
						player.ok(http.MethodPost, alliancePath+"/join", map[string]any{"id": other.Id})
					}
				}

				// 仙盟变化后不发心跳，存档仍保留旧等级和两小时待结算的产出。
				before := wendaoSaveRow(t, player)
				old := sectOf(t, player)
				require.Equal(t, tc.from, old.AllianceLevel)
				preview := player.ok(http.MethodGet, outpostPath, nil)
				assert.Equal(t, before, wendaoSaveRow(t, player))
				lineage := player.ok(http.MethodGet, lineagePath, nil)
				assert.Equal(t, before, wendaoSaveRow(t, player))
				assert.Equal(t, preview["sect"], lineage["sect"])
				assert.Equal(t, preview["outposts"], lineage["outposts"])
				for _, req := range receipts {
					replay := player.ok(http.MethodPost, req.path, req.body)
					assert.Equal(t, true, replay["replayed"], req.path)
					assert.Equal(t, []any{}, replay["events"], req.path)
					assert.Equal(t, preview["sect"], replay["sect"], req.path)
					assert.Equal(t, preview["outposts"], replay["outposts"], req.path)
					assert.Equal(t, before, wendaoSaveRow(t, player), req.path)
				}

				// 同一时刻建第二座空院，产率不变；加回建院费用后应与预览逐项相等。
				post := player.ok(http.MethodPost, outpostPath, map[string]any{"action": "build", "region": 2})
				settled := sectOf(t, player)
				require.Equal(t, tc.to, settled.AllianceLevel)
				assert.Equal(t, before.Version+1, wendaoSaveRow(t, player).Version)
				sect := preview["sect"].(map[string]any)
				assert.Equal(t, post["sect"].(map[string]any)["rates"], sect["rates"])
				total := preview["outposts"].(map[string]any)["total"].(map[string]any)
				assert.Equal(t, post["outposts"].(map[string]any)["total"], total)
				assert.InDelta(t, 20*(1+wendao.AllianceBonusPerLevel*float64(tc.to)), total["stone"], 1e-9)
				cost := wendao.OutpostCost(2)
				assert.Greater(t, settled.Res.Stone+cost.Stone, old.Res.Stone)
				assert.Equal(t, map[string]any{
					"stone": float64(settled.Res.Stone + cost.Stone),
					"herb":  float64(settled.Res.Herb + cost.Herb),
					"ore":   float64(settled.Res.Ore + cost.Ore),
					"rep":   float64(settled.Res.Rep + cost.Rep),
				}, sect["res"])
			})
		})
	}
}

func TestWendaoOutpostPreviewAllianceQueryFailure(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	player := env.player(0, gameTestIpA)
	prepareOutpostSect(t, player)
	build := map[string]any{"action": "build", "region": 1, "request_id": "build"}
	player.ok(http.MethodPost, outpostPath, build)
	before := wendaoSaveRow(t, player)

	// 只让预览查询失败，重放仍能在事务内查到等级并识别收据。
	const callback = "sect-alliance-preview-failure"
	failure := errors.New("alliance preview unavailable")
	require.NoError(t, env.db.Callback().Query().Before("gorm:query").Register(callback, func(tx *gorm.DB) {
		if _, inTx := tx.Statement.ConnPool.(gorm.TxCommitter); !inTx && tx.Statement.Table == "sect_alliance_members" {
			tx.AddError(failure)
		}
	}))
	t.Cleanup(func() { require.NoError(t, env.db.Callback().Query().Remove(callback)) })
	assert.Equal(t, failure.Error(), player.fails(http.MethodGet, outpostPath, nil))
	assert.Equal(t, failure.Error(), player.fails(http.MethodPost, outpostPath, build))
	assert.Equal(t, before, wendaoSaveRow(t, player))
}

func assertAllDisciplesBusy(t *testing.T, answer map[string]any) {
	t.Helper()
	disciples := answer["sect"].(map[string]any)["disciples"].([]any)
	require.NotEmpty(t, disciples)
	var ids []any
	for _, disciple := range disciples {
		ids = append(ids, disciple.(map[string]any)["id"])
	}
	for _, key := range []string{"outposts", "lineage"} {
		assert.ElementsMatch(t, ids, answer[key].(map[string]any)["busy"], key)
	}
}

func TestSectCraftSurvivesSessionQueryFailure(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	player := env.player(0, gameTestIpA)
	prepareOutpostSect(t, player)
	editSect(t, player, func(s *wendao.Sect) {
		s.Buildings[wendao.BuildingAlchemy] = 1
		s.Pills[wendao.PillHeal] = 0
		s.Last = common.GetTimestamp() + 60 // 排除自然产出
	})
	before := wendaoSaveRow(t, player)
	const callback = "sect-session-preview-failure"
	require.NoError(t, env.db.Callback().Query().Before("gorm:query").Register(callback, func(tx *gorm.DB) {
		if _, inTx := tx.Statement.ConnPool.(gorm.TxCommitter); !inTx && tx.Statement.Table == "game_sessions" {
			tx.AddError(errors.New("session preview unavailable"))
		}
	}))
	t.Cleanup(func() { require.NoError(t, env.db.Callback().Query().Remove(callback)) })

	const path = "/api/game/wendao/sect/action"
	request := map[string]any{"action": "craft", "pill": wendao.PillHeal, "count": 1, "request_id": "craft-once"}
	answer := player.ok(http.MethodPost, path, request)
	assertAllDisciplesBusy(t, answer)
	after := wendaoSaveRow(t, player)
	assert.Equal(t, before.Version+1, after.Version)
	save, err := wendao.ParseSave(after.Data)
	require.NoError(t, err)
	assert.Equal(t, 10000-20, save.Sect.Res.Stone)
	assert.Equal(t, 5000-40, save.Sect.Res.Herb)
	made := save.Sect.Pills[wendao.PillHeal]
	assert.Positive(t, made)
	require.Len(t, answer["events"], 1)
	event := answer["events"].([]any)[0].(map[string]any)
	assert.Equal(t, "pill", event["k"])
	assert.Equal(t, wendao.PillHeal, event["s"])
	assert.EqualValues(t, made, event["n"])
	sect := answer["sect"].(map[string]any)
	assert.EqualValues(t, save.Sect.Res.Herb, sect["res"].(map[string]any)["herb"])
	assert.EqualValues(t, made, sect["pills"].(map[string]any)[wendao.PillHeal])

	retry := player.ok(http.MethodPost, path, request)
	assert.Equal(t, true, retry["replayed"])
	assert.Equal(t, []any{}, retry["events"])
	assertAllDisciplesBusy(t, retry)
	assert.Equal(t, after, wendaoSaveRow(t, player))
}

func TestSectInvalidSessionAllowsSyncButBlocksStationAndRecruit(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	player := env.player(0, gameTestIpA)
	id := prepareOutpostSect(t, player)
	editSect(t, player, func(s *wendao.Sect) { s.Disciples[0].Realm = wendao.LineageMinRealm })
	player.ok(http.MethodPost, outpostPath, map[string]any{"action": "build", "region": 1})
	session, err := model.CreateGameSession(player.user.Id, sectTournamentGame, 1, "{}")
	require.NoError(t, err)

	sync := player.ok(http.MethodPost, "/api/game/wendao/sect/action", map[string]any{"action": "sync"})
	assertAllDisciplesBusy(t, sync)
	sect := sync["sect"].(map[string]any)
	before := wendaoSaveRow(t, player)
	save, err := wendao.ParseSave(before.Data)
	require.NoError(t, err)
	assert.EqualValues(t, save.Sect.Res.Stone, sect["res"].(map[string]any)["stone"])
	assert.EqualValues(t, save.Sect.Res.Herb, sect["res"].(map[string]any)["herb"])
	candidate := sect["recruits"].([]any)[0].(map[string]any)
	player.fails(http.MethodPost, outpostPath, map[string]any{"action": "station", "region": 1, "disciple": id})
	player.fails(http.MethodPost, lineagePath, map[string]any{"action": "recruit", "teacher": id, "index": 0, "candidate_sum": candidate["sum"]})
	assert.Equal(t, before, wendaoSaveRow(t, player))

	require.NoError(t, env.db.Model(session).Update("created_at", common.GetTimestamp()-skillSessionTTL-1).Error)
	refreshed := player.ok(http.MethodGet, outpostPath, nil)
	assert.Equal(t, []any{}, refreshed["outposts"].(map[string]any)["busy"])
	assert.Equal(t, []any{}, refreshed["lineage"].(map[string]any)["busy"])
}

// 建院、派驻、召回与收据一起保存；只读预览不发资源，旧驻守token不能结束同一地域后来的一次派驻。
func TestWendaoOutpostThroughTheApi(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	player := env.player(4, gameTestIpA)
	assert.Nil(t, player.ok(http.MethodGet, outpostPath, nil)["outposts"])
	id := prepareOutpostSect(t, player)
	before, err := loadWendaoSave(player.user.Id)
	require.NoError(t, err)
	build := map[string]any{"action": "build", "region": 1, "request_id": "build-outpost-1"}
	built := player.ok(http.MethodPost, outpostPath, build)
	assert.Equal(t, true, built["outposts"].(map[string]any)["regions"].([]any)[0].(map[string]any)["built"])
	assert.Equal(t, before.Sect.Res.Stone-wendao.OutpostCost(1).Stone, int(built["sect"].(map[string]any)["res"].(map[string]any)["stone"].(float64)))
	retried := player.ok(http.MethodPost, outpostPath, build)
	assert.Equal(t, true, retried["replayed"])
	assert.Equal(t, built["sect"].(map[string]any)["res"], retried["sect"].(map[string]any)["res"])
	player.fails(http.MethodPost, outpostPath, map[string]any{"action": "build", "region": 0})
	player.fails(http.MethodPost, outpostPath, map[string]any{"action": "build", "region": 2})
	station := map[string]any{"action": "station", "region": 1, "disciple": id, "request_id": "station-outpost-1"}
	stationed := player.ok(http.MethodPost, outpostPath, station)
	disciple := stationed["sect"].(map[string]any)["disciples"].([]any)[0].(map[string]any)
	token := disciple["outpost_token"]
	assert.NotEmpty(t, token)
	assert.EqualValues(t, 1, disciple["outpost"])
	assert.Positive(t, stationed["outposts"].(map[string]any)["total"].(map[string]any)["stone"])
	player.fails(http.MethodPost, "/api/game/wendao/sect/action", map[string]any{"action": "dispatch", "mission": "patrol", "team": []int{id}})
	player.fails(http.MethodPost, "/api/game/wendao/sect/tournament/start", map[string]any{"team": []int{id}})
	view := player.ok(http.MethodGet, "/api/game/wendao/hero", nil)["hero"].(map[string]any)
	assert.Equal(t, false, view["companions"].([]any)[0].(map[string]any)["ready"])
	data, err := model.GetGameSave(player.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	player.ok(http.MethodGet, outpostPath, nil)
	afterRead, err := model.GetGameSave(player.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	assert.Equal(t, data, afterRead)
	recall := map[string]any{"action": "recall", "region": 1, "disciple": id, "token": token, "request_id": "recall-outpost-1"}
	player.ok(http.MethodPost, outpostPath, recall)
	newStation := player.ok(http.MethodPost, outpostPath, map[string]any{"action": "station", "region": 1, "disciple": id})
	newToken := newStation["sect"].(map[string]any)["disciples"].([]any)[0].(map[string]any)["outpost_token"]
	assert.NotEqual(t, token, newToken)
	again := player.ok(http.MethodPost, outpostPath, recall)
	assert.Equal(t, true, again["replayed"])
	assert.Equal(t, newToken, again["sect"].(map[string]any)["disciples"].([]any)[0].(map[string]any)["outpost_token"])
	player.fails(http.MethodPost, outpostPath, map[string]any{"action": "recall", "region": 1, "disciple": id, "token": token})
	assert.Equal(t, 4.0, player.balance())
}

// 大比先开局时派驻被拒绝，结算后才可派驻；有效期限以外的会话不占用弟子。
func TestWendaoOutpostWaitsForActiveDisciples(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	player := env.player(0, gameTestIpA)
	id := prepareOutpostSect(t, player)
	player.ok(http.MethodPost, outpostPath, map[string]any{"action": "build", "region": 1})
	round := player.ok(http.MethodPost, "/api/game/wendao/sect/tournament/start", map[string]any{"team": []int{id}})
	busy := player.ok(http.MethodGet, outpostPath, nil)["outposts"].(map[string]any)["busy"].([]any)
	assert.Contains(t, busy, float64(id))
	player.fails(http.MethodPost, outpostPath, map[string]any{"action": "station", "region": 1, "disciple": id})
	player.ok(http.MethodPost, "/api/game/wendao/sect/tournament/action", puzzleAction(round, map[string]any{"action": "abandon"}))
	stationed := player.ok(http.MethodPost, outpostPath, map[string]any{"action": "station", "region": 1, "disciple": id})
	token := stationed["sect"].(map[string]any)["disciples"].([]any)[0].(map[string]any)["outpost_token"]
	player.ok(http.MethodPost, outpostPath, map[string]any{"action": "recall", "region": 1, "disciple": id, "token": token})
	round = player.ok(http.MethodPost, "/api/game/wendao/sect/tournament/start", map[string]any{"team": []int{id}})
	require.NoError(t, env.db.Model(&model.GameSession{}).Where("id = ?", round["session_id"]).Update("created_at", common.GetTimestamp()-skillSessionTTL-1).Error)
	player.ok(http.MethodPost, outpostPath, map[string]any{"action": "station", "region": 1, "disciple": id})
}
