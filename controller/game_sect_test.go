package controller

import (
	"net/http"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/wendao"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// sectSettings 打开问道与宗门大比：大比连胜三场奖励 1 个游戏币，不限游戏时长。
func sectSettings() *operation_setting.GameSetting {
	return gameSetting(func(s *operation_setting.GameSetting) {
		s.Wendao = operation_setting.SkillRule{Enabled: true}
		s.WendaoTournament = operation_setting.SkillRule{Enabled: true, DailyRewards: 1, Tiers: []operation_setting.RewardTier{{Score: 3, Coins: 1}}}
	})
}

func sectView(t *testing.T, player *gamePlayer, body map[string]any) map[string]any {
	t.Helper()
	if body["action"] == "sync" {
		foundTestSect(t, player)
	}
	return player.ok(http.MethodPost, "/api/game/wendao/sect/action", body)["sect"].(map[string]any)
}

// foundTestSect 让玩家有一个开过宗的宗门(测试夹具)：经营类测试从宗门开始，不走散修、金丹、灵石这些开宗条件。已经有
// 储物处的保留里面的资源、丹药与道具。
func foundTestSect(t *testing.T, player *gamePlayer) {
	t.Helper()
	now := common.GetTimestamp()
	_, err := model.UpdateGameSave(player.user.Id, wendao.SaveKey, func(data string) (string, error) {
		return wendao.UpdateSave(data, func(save *wendao.Save) error {
			if save.Sect != nil && save.Sect.IsFounded() {
				return nil
			}
			sect := wendao.NewSect(uint64(player.user.Id)+7, now)
			if old := save.Sect; old != nil {
				sect.Res, sect.Pills, sect.Rare, sect.Items, sect.Daily = old.Res, old.Pills, old.Rare, old.Items, old.Daily
			}
			save.Sect = sect
			return nil
		})
	})
	require.NoError(t, err)
}

// editSect 改玩家的宗门(还没开宗的先开宗)。
func editSect(t *testing.T, player *gamePlayer, edit func(s *wendao.Sect)) {
	t.Helper()
	foundTestSect(t, player)
	_, err := model.UpdateGameSave(player.user.Id, wendao.SaveKey, func(data string) (string, error) {
		return updateSectSave(data, func(s *wendao.Sect) error {
			edit(s)
			return nil
		})
	})
	require.NoError(t, err)
}

func editSectTournament(t *testing.T, env *gameTestEnv, id any, edit func(tour *wendao.Tournament)) {
	t.Helper()
	var session model.GameSession
	require.NoError(t, env.db.First(&session, int(id.(float64))).Error)
	var state sectTournamentState
	require.NoError(t, common.UnmarshalJsonStr(session.State, &state))
	edit(state.Tournament)
	data, err := common.Marshal(state)
	require.NoError(t, err)
	require.NoError(t, env.db.Model(&session).Update("state", string(data)).Error)
}

// 开过宗的宗门：经营操作改写存档并保留下来，资源不够时什么都不改。
func TestSectActionsPersistInTheSave(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	player := env.player(0, gameTestIpA)
	view := sectView(t, player, map[string]any{"action": "sync"})
	disciples := view["disciples"].([]any)
	require.Len(t, disciples, 2)
	assert.Nil(t, view["rng"], "the random state never reaches the browser")

	message := player.fails(http.MethodPost, "/api/game/wendao/sect/action", map[string]any{"action": "upgrade", "building": wendao.BuildingHall})
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameSectResources), message)
	player.fails(http.MethodPost, "/api/game/wendao/sect/action", map[string]any{"action": "fly"})

	first := disciples[0].(map[string]any)["id"]
	sectView(t, player, map[string]any{"action": "assign", "disciple": first, "job": wendao.JobField})
	view = sectView(t, player, map[string]any{"action": "sync"})
	assert.Equal(t, wendao.JobField, view["disciples"].([]any)[0].(map[string]any)["job"])
	assert.Equal(t, float64(200), view["res"].(map[string]any)["stone"])
}

// 大比结束时按连胜场数发游戏币，声望、灵石与没用完的回春丹记回宗门；重复提交拿到同一次结算，不会记两次。
func TestSectTournamentSettlesOnce(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	player := env.player(0, gameTestIpA)
	path := "/api/game/wendao/sect/tournament"
	view := sectView(t, player, map[string]any{"action": "sync"})
	first := view["disciples"].([]any)[0].(map[string]any)["id"]
	second := view["disciples"].([]any)[1].(map[string]any)["id"]

	editSect(t, player, func(s *wendao.Sect) { s.Disciples[1].Injured = common.GetTimestamp() + 3600 })
	message := player.fails(http.MethodPost, path+"/start", map[string]any{"team": []any{first, second}})
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameSectUnavailable), message)

	round := player.ok(http.MethodPost, path+"/start", map[string]any{"team": []any{first}})
	player.fails(http.MethodPost, path+"/start", map[string]any{"team": []any{first}})
	assert.Equal(t, float64(2), round["tournament"].(map[string]any)["pills"])
	view = sectView(t, player, map[string]any{"action": "sync"})
	assert.Equal(t, float64(0), view["pills"].(map[string]any)[wendao.PillHeal], "the pills travel with the team")

	ageSession(t, env, round["session_id"], 60)
	round = player.ok(http.MethodPost, path+"/action", puzzleAction(round, map[string]any{"action": "pick", "index": 0}))
	player.fails(http.MethodPost, path+"/action", puzzleAction(round, map[string]any{"action": wendao.MoveSpell}))
	editSectTournament(t, env, round["session_id"], func(tour *wendao.Tournament) {
		tour.Wins, tour.Round = 2, 2
		tour.Opponent.Hp, tour.Intent = 1, wendao.MoveGuard
	})
	round = player.ok(http.MethodPost, path+"/action", puzzleAction(round, map[string]any{"action": wendao.MoveStrike}))
	assert.Equal(t, wendao.PhasePick, round["tournament"].(map[string]any)["phase"])

	abandon := puzzleAction(round, map[string]any{"action": "abandon"})
	finished := player.ok(http.MethodPost, path+"/action", abandon)
	assert.Equal(t, model.GameSessionStatusFinished, finished["status"])
	result := finished["result"].(map[string]any)
	assert.Equal(t, float64(3), result["score"])
	assert.Equal(t, 1.0, player.balance())
	detail := result["detail"].(map[string]any)
	assert.Equal(t, float64(3*8), detail["rep"])
	assert.Equal(t, float64(3*40), detail["stone"])

	view = sectView(t, player, map[string]any{"action": "sync"})
	assert.Equal(t, float64(2), view["pills"].(map[string]any)[wendao.PillHeal])
	assert.Equal(t, float64(3*8), view["res"].(map[string]any)["rep"])

	again := player.ok(http.MethodPost, path+"/action", abandon)
	assert.Equal(t, result["session_id"], again["session_id"])
	view = sectView(t, player, map[string]any{"action": "sync"})
	assert.Equal(t, float64(3*8), view["res"].(map[string]any)["rep"], "a repeated settlement does not credit the sect again")
	assert.Equal(t, 1.0, player.balance())

	state := player.ok(http.MethodGet, path, nil)
	assert.Nil(t, state["session"])
	player.ok(http.MethodPost, path+"/start", map[string]any{"team": []any{first}})
}

// 执事堂任命/卸任、弟子奇遇结算与请求幂等、sectInfo 规则暴露及不发游戏币契约。
func TestSectOfficersAndChronicleActions(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	player := env.player(0, gameTestIpA)
	sectView(t, player, map[string]any{"action": "sync"})

	info := player.ok(http.MethodGet, "/api/game/wendao", nil)
	sectRules := info["sect"].(map[string]any)
	officerRules := sectRules["officers"].(map[string]any)
	assert.Equal(t, float64(wendao.OfficerMinRealm), officerRules["min_realm"])
	assert.Len(t, officerRules["posts"].([]any), 4)

	editSect(t, player, func(s *wendao.Sect) {
		s.Disciples[0].Realm = 2
		s.Disciples[0].Talent = 4
	})
	view := sectView(t, player, map[string]any{"action": "sync"})
	firstId := view["disciples"].([]any)[0].(map[string]any)["id"]

	// 筑基以上弟子自动触发「残缺药典」，支持幂等结算并记入山门纪事碑。
	pending := view["pending_story"].(map[string]any)
	assert.Equal(t, wendao.StoryHerbalCodex, pending["key"])
	beforeHerb := view["res"].(map[string]any)["herb"].(float64)

	resolved := player.ok(http.MethodPost, "/api/game/wendao/sect/action", map[string]any{
		"action":     "resolve_chronicle",
		"option":     wendao.ChoiceHerbalRestore,
		"request_id": "chronicle-req-1",
	})
	sectAfter := resolved["sect"].(map[string]any)
	// 此弟子已达金丹，药典落碑后应在同一份响应中接上古剑问心。
	nextStory, ok := sectAfter["pending_story"].(map[string]any)
	require.True(t, ok)
	assert.Equal(t, wendao.StoryAncientSword, nextStory["key"])
	assert.Equal(t, firstId, nextStory["disciple_id"])
	assert.GreaterOrEqual(t, sectAfter["res"].(map[string]any)["herb"].(float64), beforeHerb+200)
	chronicles := sectAfter["chronicles"].([]any)
	require.Len(t, chronicles, 1)
	assert.Equal(t, wendao.ChoiceHerbalRestore, chronicles[0].(map[string]any)["choice"])

	// 重发相同 request_id 幂等返回，不重复发灵草。
	replayed := player.ok(http.MethodPost, "/api/game/wendao/sect/action", map[string]any{
		"action":     "resolve_chronicle",
		"option":     wendao.ChoiceHerbalRestore,
		"request_id": "chronicle-req-1",
	})
	assert.Equal(t, true, replayed["replayed"])
	replayedSect := replayed["sect"].(map[string]any)
	assert.Len(t, replayedSect["chronicles"].([]any), 1)
	assert.Equal(t, nextStory, replayedSect["pending_story"])

	// 任命与卸任执事支持幂等，并反映在 sect.officers / officer_bonus。
	appointed := player.ok(http.MethodPost, "/api/game/wendao/sect/action", map[string]any{
		"action":     "appoint_officer",
		"post":       wendao.OfficerTeaching,
		"disciple":   firstId,
		"request_id": "officer-req-1",
	})
	assert.Greater(t, appointed["sect"].(map[string]any)["officer_bonus"].(map[string]any)["teaching_pct"].(float64), float64(0))
	replayAppoint := player.ok(http.MethodPost, "/api/game/wendao/sect/action", map[string]any{
		"action":     "appoint_officer",
		"post":       wendao.OfficerTeaching,
		"disciple":   firstId,
		"request_id": "officer-req-1",
	})
	assert.Equal(t, true, replayAppoint["replayed"])

	vacated := player.ok(http.MethodPost, "/api/game/wendao/sect/action", map[string]any{
		"action":     "vacate_officer",
		"post":       wendao.OfficerTeaching,
		"request_id": "officer-vac-1",
	})
	assert.Nil(t, vacated["sect"].(map[string]any)["officer_bonus"].(map[string]any)["teaching_pct"])
	assert.Equal(t, 0.0, player.balance(), "officers and chronicles never pay game coins")
}

// 护山大阵：sectInfo 规则下发、开启/升级/切换阵势、冷却校验、request_id 幂等与零游戏币契约。
func TestSectGrandArrayActionsAndIdempotency(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	player := env.player(0, gameTestIpA)
	sectView(t, player, map[string]any{"action": "sync"})

	info := player.ok(http.MethodGet, "/api/game/wendao", nil)
	sectRules := info["sect"].(map[string]any)
	arrayRules := sectRules["grand_array"].(map[string]any)
	assert.Equal(t, float64(wendao.GrandArrayMinHall), arrayRules["min_hall"])
	assert.Equal(t, float64(wendao.GrandArrayMaxLevel), arrayRules["max_level"])
	assert.Equal(t, float64(wendao.GrandArraySwitchCooldown), arrayRules["switch_cooldown"])
	assert.Len(t, arrayRules["costs"].([]any), wendao.GrandArrayMaxLevel)
	assert.Len(t, arrayRules["stances"].([]any), wendao.Elements)

	// 主殿 1 级时开启大阵失败。
	msg := player.fails(http.MethodPost, "/api/game/wendao/sect/action", map[string]any{
		"action":     "upgrade_array",
		"request_id": "arr-locked-1",
	})
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameSectUnavailable), msg)

	// 升到主殿 3 级并准备足够资源后开启护山大阵。
	editSect(t, player, func(s *wendao.Sect) {
		s.Buildings[wendao.BuildingHall] = wendao.GrandArrayMinHall
		s.Res = wendao.Cost{Stone: 5000, Ore: 2000, Rep: 500}
	})
	upgraded := player.ok(http.MethodPost, "/api/game/wendao/sect/action", map[string]any{
		"action":     "upgrade_array",
		"request_id": "arr-up-1",
	})
	arrView := upgraded["sect"].(map[string]any)["grand_array"].(map[string]any)
	assert.Equal(t, float64(1), arrView["level"])
	assert.Equal(t, float64(wendao.GrandArrayMetal), arrView["element"])
	assert.Equal(t, float64(5), arrView["bonus"].(map[string]any)["combat_pct"])

	// 重发相同 request_id 幂等返回，不重复扣费或二次升级。
	replayedUp := player.ok(http.MethodPost, "/api/game/wendao/sect/action", map[string]any{
		"action":     "upgrade_array",
		"request_id": "arr-up-1",
	})
	assert.Equal(t, true, replayedUp["replayed"])
	assert.Equal(t, float64(1), replayedUp["sect"].(map[string]any)["grand_array"].(map[string]any)["level"])

	// 切换至离火炼丹阵（3 火），验证幂等与冷却阻止连续切换。
	switched := player.ok(http.MethodPost, "/api/game/wendao/sect/action", map[string]any{
		"action":     "switch_array",
		"element":    wendao.GrandArrayFire,
		"request_id": "arr-sw-1",
	})
	swArr := switched["sect"].(map[string]any)["grand_array"].(map[string]any)
	assert.Equal(t, float64(wendao.GrandArrayFire), swArr["element"])
	assert.Equal(t, float64(3), swArr["bonus"].(map[string]any)["alchemy_score"])
	assert.Greater(t, swArr["switch_at"].(float64), float64(0))

	replayedSw := player.ok(http.MethodPost, "/api/game/wendao/sect/action", map[string]any{
		"action":     "switch_array",
		"element":    wendao.GrandArrayFire,
		"request_id": "arr-sw-1",
	})
	assert.Equal(t, true, replayedSw["replayed"])

	// 冷却期内再次切换至癸水聚灵阵必须被拒。
	msg = player.fails(http.MethodPost, "/api/game/wendao/sect/action", map[string]any{
		"action":     "switch_array",
		"element":    wendao.GrandArrayWater,
		"request_id": "arr-sw-2",
	})
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameSectUnavailable), msg)
	assert.Equal(t, 0.0, player.balance(), "grand array never pays or consumes game coins")
}

func TestSectDailyRoadPoints(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	player := env.player(0, gameTestIpA)
	editWendao(t, player, func(save *wendao.Save) {
		save.Hero = &wendao.Hero{Realm: 1, Layer: 1}
		save.Sect = wendao.NewSect(401, common.GetTimestamp())
		rollWendaoDaily(save)
		for i := range save.Sect.Daily.Tasks {
			task := &save.Sect.Daily.Tasks[i]
			task.Have = task.Need
		}
	})

	const path = "/api/game/wendao/sect/action"
	day := gameCenterDay()
	player.ok(http.MethodPost, path, map[string]any{"action": "daily_claim", "index": 0})
	assert.Equal(t, wendao.RoadPtsActivity, saveOf(t, player).Hero.RoadView(day).Points)
	player.fails(http.MethodPost, path, map[string]any{"action": "daily_chest"})
	assert.Equal(t, wendao.RoadPtsActivity, saveOf(t, player).Hero.RoadView(day).Points)

	// 剩余两件功课一次领完，整批只计一次，重放和空领都不再计分。
	batch := map[string]any{"action": "daily_claim_all", "request_id": "daily-batch"}
	player.ok(http.MethodPost, path, batch)
	assert.Equal(t, 2*wendao.RoadPtsActivity, saveOf(t, player).Hero.RoadView(day).Points)
	assert.Equal(t, true, player.ok(http.MethodPost, path, batch)["replayed"])
	player.fails(http.MethodPost, path, map[string]any{"action": "daily_claim_all"})
	assert.Equal(t, 2*wendao.RoadPtsActivity, saveOf(t, player).Hero.RoadView(day).Points)

	player.ok(http.MethodPost, path, map[string]any{"action": "daily_chest"})
	assert.Equal(t, 3*wendao.RoadPtsActivity, saveOf(t, player).Hero.RoadView(day).Points)
}

// 弟子佩印赐予与三阶段苍穹远征：规则下发、request_id 幂等、器魂入账主角与零游戏币契约。
func TestSectCharmAndExpeditionActions(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	player := env.player(0, gameTestIpA)
	sectView(t, player, map[string]any{"action": "sync"})

	// 1. 校验 sectInfo 规则下发。
	info := player.ok(http.MethodGet, "/api/game/wendao", nil)
	sectRules := info["sect"].(map[string]any)
	assert.Len(t, sectRules["charms"].([]any), 3)
	expRules := sectRules["expedition"].(map[string]any)
	assert.Equal(t, float64(wendao.ExpeditionDailyLimit), expRules["daily_limit"])
	assert.Equal(t, float64(wendao.ExpeditionMaxStage), expRules["max_stage"])
	assert.Len(t, expRules["sites"].([]any), 3)

	// 2. 准备主殿 3 级、两名筑基弟子、充足资源与主角存档。
	_, err := model.UpdateGameSave(player.user.Id, wendao.SaveKey, func(data string) (string, error) {
		return wendao.UpdateSave(data, func(save *wendao.Save) error {
			save.Hero = &wendao.Hero{Realm: 1, Layer: 1, Essence: 5}
			save.Sect.Buildings[wendao.BuildingHall] = 3
			save.Sect.Res = wendao.Cost{Stone: 5000, Herb: 3000, Ore: 2000, Rep: 200}
			for _, d := range save.Sect.Disciples {
				d.Realm = 2
				d.Layer = 5
				d.Talent = 4
			}
			return nil
		})
	})
	require.NoError(t, err)

	// 3. 赐予青锋剑印 + 幂等重放校验。
	bestowed := player.ok(http.MethodPost, "/api/game/wendao/sect/action", map[string]any{
		"action":     "bestow_charm",
		"id":         1,
		"item":       wendao.CharmKeySword,
		"request_id": "charm-req-1",
	})
	d0 := bestowed["sect"].(map[string]any)["disciples"].([]any)[0].(map[string]any)
	assert.Equal(t, float64(wendao.CharmSword), d0["charm"])
	stoneAfterCharm := bestowed["sect"].(map[string]any)["res"].(map[string]any)["stone"].(float64)

	replayedCharm := player.ok(http.MethodPost, "/api/game/wendao/sect/action", map[string]any{
		"action":     "bestow_charm",
		"id":         1,
		"item":       wendao.CharmKeySword,
		"request_id": "charm-req-1",
	})
	assert.Equal(t, true, replayedCharm["replayed"])
	assert.Equal(t, stoneAfterCharm, replayedCharm["sect"].(map[string]any)["res"].(map[string]any)["stone"].(float64))

	// 4. 开启苍穹远征(焚天古墟) + 幂等重放校验。
	started := player.ok(http.MethodPost, "/api/game/wendao/sect/action", map[string]any{
		"action":     "start_expedition",
		"key":        wendao.ExpeditionSiteEmber,
		"team":       []any{1, 2},
		"request_id": "exp-start-1",
	})
	expView := started["sect"].(map[string]any)["expedition"].(map[string]any)
	assert.Equal(t, float64(1), expView["runs_today"])
	active := expView["active"].(map[string]any)
	assert.Equal(t, wendao.ExpeditionSiteEmber, active["site"])
	assert.Equal(t, float64(1), active["stage"])

	replayedStart := player.ok(http.MethodPost, "/api/game/wendao/sect/action", map[string]any{
		"action":     "start_expedition",
		"key":        wendao.ExpeditionSiteEmber,
		"team":       []any{1, 2},
		"request_id": "exp-start-1",
	})
	assert.Equal(t, true, replayedStart["replayed"])
	assert.Equal(t, float64(1), replayedStart["sect"].(map[string]any)["expedition"].(map[string]any)["runs_today"])
	day := gameCenterDay()
	assert.Zero(t, saveOf(t, player).Hero.RoadView(day).Points)

	// 5. 连走三步稳健探查完成远征：校验通关计数递增、器魂入账主角、零游戏币。
	var lastResp map[string]any
	for stage := 1; stage <= 3; stage++ {
		step := map[string]any{
			"action":     "expedition_step",
			"option":     wendao.ExpeditionOptSteady,
			"request_id": "exp-step-" + string(rune('0'+stage)),
		}
		lastResp = player.ok(http.MethodPost, "/api/game/wendao/sect/action", step)
		assert.Equal(t, stage*wendao.RoadPtsActivity, saveOf(t, player).Hero.RoadView(day).Points)
		if stage == 1 {
			replayed := player.ok(http.MethodPost, "/api/game/wendao/sect/action", step)
			assert.Equal(t, true, replayed["replayed"])
			assert.Equal(t, wendao.RoadPtsActivity, saveOf(t, player).Hero.RoadView(day).Points)
		}
	}
	finalExp := lastResp["sect"].(map[string]any)["expedition"].(map[string]any)
	assert.Nil(t, finalExp["active"])
	assert.Equal(t, float64(1), finalExp["clears"])

	saved, err := loadWendaoSave(player.user.Id)
	require.NoError(t, err)
	assert.Equal(t, 1, saved.Sect.ExpeditionClears)
	assert.Greater(t, saved.Hero.Essence, 5, "expedition essence must be credited to Hero.Essence")
	assert.Equal(t, 0.0, player.balance(), "charms and expeditions never pay or consume game coins")
}

func TestSectExpeditionRejectsStaleRunAndStageRequests(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	player := env.player(0, gameTestIpA)
	foundTestSect(t, player)
	editSect(t, player, func(s *wendao.Sect) {
		s.Buildings[wendao.BuildingHall] = 3
		for _, d := range s.Disciples {
			d.Realm = 1
		}
	})
	started := player.ok(http.MethodPost, "/api/game/wendao/sect/action", map[string]any{
		"action": "start_expedition", "key": wendao.ExpeditionSiteEmber, "team": []any{1, 2},
		"request_id": "run-start",
	})
	active := started["sect"].(map[string]any)["expedition"].(map[string]any)["active"].(map[string]any)
	runID := active["run_id"].(string)
	step := map[string]any{
		"action": "expedition_step", "option": wendao.ExpeditionOptSteady,
		"run_id": runID, "expected_stage": 1, "request_id": "tab-a",
	}
	for _, bad := range []map[string]any{
		{"run_id": ""}, {"expected_stage": 0}, {"run_id": nil}, {"expected_stage": nil},
	} {
		bad["action"], bad["option"] = "expedition_step", wendao.ExpeditionOptExtract
		msg := player.fails(http.MethodPost, "/api/game/wendao/sect/action", bad)
		assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState), msg)
	}
	advanced := player.ok(http.MethodPost, "/api/game/wendao/sect/action", step)
	assert.Equal(t, float64(2), advanced["sect"].(map[string]any)["expedition"].(map[string]any)["active"].(map[string]any)["stage"])
	replay := player.ok(http.MethodPost, "/api/game/wendao/sect/action", step)
	assert.Equal(t, true, replay["replayed"])
	assert.Empty(t, replay["events"])
	message := player.fails(http.MethodPost, "/api/game/wendao/sect/action", map[string]any{
		"action": "expedition_step", "option": wendao.ExpeditionOptSteady,
		"run_id": runID, "expected_stage": 1, "request_id": "tab-b",
	})
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState), message)

	// 旧队伍的撤离请求不能结束新一轮远征。
	player.ok(http.MethodPost, "/api/game/wendao/sect/action", map[string]any{
		"action": "expedition_step", "option": wendao.ExpeditionOptExtract,
		"run_id": runID, "expected_stage": 2, "request_id": "old-extract",
	})
	newRun := player.ok(http.MethodPost, "/api/game/wendao/sect/action", map[string]any{
		"action": "start_expedition", "key": wendao.ExpeditionSiteEmber, "team": []any{1, 2},
		"request_id": "run-start-2",
	})["sect"].(map[string]any)["expedition"].(map[string]any)["active"].(map[string]any)
	assert.NotEqual(t, runID, newRun["run_id"])
	player.fails(http.MethodPost, "/api/game/wendao/sect/action", map[string]any{
		"action": "expedition_step", "option": wendao.ExpeditionOptExtract,
		"run_id": runID, "expected_stage": 1, "request_id": "old-extract-2",
	})
	current := sectView(t, player, map[string]any{"action": "sync"})
	assert.Equal(t, newRun["run_id"], current["expedition"].(map[string]any)["active"].(map[string]any)["run_id"])
}

func TestSectExpeditionRespectsActiveBattlesAndArenaShadows(t *testing.T) {
	require.NoError(t, i18n.Init())
	const path = "/api/game/wendao/sect"
	env := newGameTestEnv(t, sectSettings())
	attacker := env.player(0, gameTestIpA)
	defender := env.player(0, gameTestIpB)
	prepareOutpostSect(t, attacker)
	for _, player := range []*gamePlayer{attacker, defender} {
		editSect(t, player, func(s *wendao.Sect) {
			s.Buildings[wendao.BuildingHall] = 3
			for _, d := range s.Disciples {
				d.Realm = 1
			}
		})
	}
	start := map[string]any{"action": "start_expedition", "key": wendao.ExpeditionSiteEmber, "team": []int{1, 2}, "request_id": "expedition"}
	assertBlocked := func(player *gamePlayer, id int) {
		t.Helper()
		preview := player.ok(http.MethodGet, outpostPath, nil)["sect"].(map[string]any)
		assert.Contains(t, preview["expedition"].(map[string]any)["busy"], float64(id))
		before := wendaoSaveRow(t, player)
		message := player.fails(http.MethodPost, path+"/action", start)
		assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameSectUnavailable), message)
		assert.Equal(t, before, wendaoSaveRow(t, player), "拒绝出征不能扣次数、锁定弟子或保存收据")
	}

	editWendao(t, attacker, func(save *wendao.Save) {
		save.Hero.Battle = &wendao.HeroBattle{Team: []int{2}, Fight: &wendao.Duel{Issued: common.GetTimestamp()}}
	})
	assertBlocked(attacker, 2)
	editWendao(t, attacker, func(save *wendao.Save) { save.Hero.Battle = nil })

	// 没有主角与下院的旧档也要展示大比占用，过期会话不再阻止出征。
	round := defender.ok(http.MethodPost, path+"/tournament/start", map[string]any{"team": []int{1}})
	assertBlocked(defender, 1)
	require.NoError(t, env.db.Model(&model.GameSession{}).Where("id = ?", round["session_id"]).Update("created_at", common.GetTimestamp()-skillSessionTTL-1).Error)
	defender.ok(http.MethodPost, path+"/arena/defense", map[string]any{"team": []int{1}})
	attacker.ok(http.MethodPost, path+"/arena/start", map[string]any{"opponent": defender.user.Id, "team": []int{2}})
	assertBlocked(attacker, 2)
	defender.ok(http.MethodPost, path+"/action", start)
	assert.Equal(t, 1, sectOf(t, defender).ExpeditionRuns)
	defender.fails(http.MethodPost, path+"/tournament/start", map[string]any{"team": []int{1}})
}

// 藏经楼自创秘卷：sectInfo 规则下发、主殿门槛校验、编纂与研习精进、request_id 幂等及零游戏币契约。
func TestSectManualActionsAndIdempotency(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	player := env.player(0, gameTestIpA)
	sectView(t, player, map[string]any{"action": "sync"})

	// 1. 校验 sectInfo 规则下发。
	info := player.ok(http.MethodGet, "/api/game/wendao", nil)
	sectRules := info["sect"].(map[string]any)
	manualRules := sectRules["manuals"].(map[string]any)
	assert.Equal(t, float64(wendao.ManualMinHall), manualRules["min_hall"])
	assert.Equal(t, float64(wendao.MaxSectManuals), manualRules["max_manuals"])
	assert.Equal(t, float64(wendao.MaxManualLevel), manualRules["max_level"])
	assert.Equal(t, float64(wendao.MaxManualNameRunes), manualRules["max_name_runes"])
	assert.Len(t, manualRules["upgrade_costs"].([]any), wendao.MaxManualLevel-1)
	assert.Len(t, manualRules["schools"].([]any), len(wendao.ManualSchools))

	// 2. 主殿不足 4 级时编纂被拒。
	msg := player.fails(http.MethodPost, "/api/game/wendao/sect/action", map[string]any{
		"action":     "author_manual",
		"name":       "青莲剑诀",
		"item":       wendao.ManualSchoolSword,
		"request_id": "manual-locked-1",
	})
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameSectUnavailable), msg)

	// 3. 升至主殿 4 级并备齐资源，编纂剑道秘卷 + 幂等重放校验。
	editSect(t, player, func(s *wendao.Sect) {
		s.Buildings[wendao.BuildingHall] = wendao.ManualMinHall
		s.Res = wendao.Cost{Stone: 10000, Ore: 4000, Rep: 1000}
	})
	authored := player.ok(http.MethodPost, "/api/game/wendao/sect/action", map[string]any{
		"action":     "author_manual",
		"name":       "青莲剑诀",
		"item":       wendao.ManualSchoolSword,
		"request_id": "manual-author-1",
	})
	sectAfter := authored["sect"].(map[string]any)
	manuals := sectAfter["manuals"].([]any)
	require.Len(t, manuals, 1)
	m0 := manuals[0].(map[string]any)
	assert.Equal(t, "青莲剑诀", m0["name"])
	assert.Equal(t, wendao.ManualSchoolSword, m0["school"])
	assert.Equal(t, float64(1), m0["level"])
	assert.Equal(t, float64(4), sectAfter["manual_bonuses"].(map[string]any)["combat_pct"])
	stoneAfterAuthor := sectAfter["res"].(map[string]any)["stone"].(float64)

	replayedAuthor := player.ok(http.MethodPost, "/api/game/wendao/sect/action", map[string]any{
		"action":     "author_manual",
		"name":       "青莲剑诀",
		"item":       wendao.ManualSchoolSword,
		"request_id": "manual-author-1",
	})
	assert.Equal(t, true, replayedAuthor["replayed"])
	assert.Len(t, replayedAuthor["sect"].(map[string]any)["manuals"].([]any), 1)
	assert.Equal(t, stoneAfterAuthor, replayedAuthor["sect"].(map[string]any)["res"].(map[string]any)["stone"].(float64))

	// 4. 研习精进至 2 级 + 幂等重放校验。
	manualId := m0["id"]
	upgraded := player.ok(http.MethodPost, "/api/game/wendao/sect/action", map[string]any{
		"action":         "upgrade_manual",
		"id":             manualId,
		"expected_level": 1,
		"request_id":     "manual-up-1",
	})
	upSect := upgraded["sect"].(map[string]any)
	upManual := upSect["manuals"].([]any)[0].(map[string]any)
	assert.Equal(t, float64(2), upManual["level"])
	assert.Equal(t, float64(8), upSect["manual_bonuses"].(map[string]any)["combat_pct"])
	stoneAfterUp := upSect["res"].(map[string]any)["stone"].(float64)

	replayedUp := player.ok(http.MethodPost, "/api/game/wendao/sect/action", map[string]any{
		"action":         "upgrade_manual",
		"id":             manualId,
		"expected_level": 1,
		"request_id":     "manual-up-1",
	})
	assert.Equal(t, true, replayedUp["replayed"])
	assert.Equal(t, float64(2), replayedUp["sect"].(map[string]any)["manuals"].([]any)[0].(map[string]any)["level"])
	assert.Equal(t, stoneAfterUp, replayedUp["sect"].(map[string]any)["res"].(map[string]any)["stone"].(float64))
	assert.Equal(t, 0.0, player.balance(), "custom manuals never pay or consume game coins")
}

// 固定操作时钟，让本次动作与初始存档处于同一秒，排除自然产出。
func freezeSectClock(t *testing.T) int64 {
	t.Helper()
	previous := wendaoNow
	at := previous()
	wendaoNow = func() time.Time { return at }
	t.Cleanup(func() { wendaoNow = previous })
	return at.Unix()
}

func TestSectManualUpgradeExpectedLevel(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	player := env.player(0, gameTestIpA)
	const path = "/api/game/wendao/sect/action"
	editSect(t, player, func(s *wendao.Sect) {
		s.Last = freezeSectClock(t)
		s.Buildings[wendao.BuildingHall] = wendao.ManualMinHall
		s.Manuals = []*wendao.SectManual{{Id: 7, Name: "青莲剑诀", School: wendao.ManualSchoolSword, Level: 2}}
		// 足够连升两重，确保第二次被拒只因页面上的重数过期。
		s.Res = wendao.Cost{Stone: 10000, Ore: 4000, Rep: 1000}
		s.Rare[wendao.RareFruit] = 2
	})
	stale := i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState)
	msg := player.fails(http.MethodPost, path, map[string]any{
		"action": "upgrade_manual", "id": 7, "request_id": "manual-no-level",
	})
	assert.Equal(t, stale, msg)

	first := map[string]any{
		"action": "upgrade_manual", "id": 7, "expected_level": 2, "request_id": "manual-page-a",
	}
	upgraded := player.ok(http.MethodPost, path, first)
	sect := upgraded["sect"].(map[string]any)
	assert.Equal(t, float64(3), sect["manuals"].([]any)[0].(map[string]any)["level"])
	msg = player.fails(http.MethodPost, path, map[string]any{
		"action": "upgrade_manual", "id": 7, "expected_level": 2, "request_id": "manual-page-b",
	})
	assert.Equal(t, stale, msg)
	refreshed := player.ok(http.MethodGet, "/api/game/wendao/sect/outpost", nil)
	assert.Equal(t, sect["manuals"], refreshed["sect"].(map[string]any)["manuals"])

	// 同号原样重放优先于重数校验，同号改成当前重数也不能再扣一次。
	replayed := player.ok(http.MethodPost, path, first)
	assert.Equal(t, true, replayed["replayed"])
	assert.Equal(t, sect["manuals"], replayed["sect"].(map[string]any)["manuals"])
	first["expected_level"] = 3
	msg = player.fails(http.MethodPost, path, first)
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoRequestReused), msg)

	s := saveOf(t, player).Sect
	require.Len(t, s.Manuals, 1)
	assert.Equal(t, 3, s.Manuals[0].Level)
	assert.Equal(t, wendao.Cost{Stone: 7600, Ore: 3200, Rep: 760}, s.Res)
	assert.Equal(t, 2, s.Rare[wendao.RareFruit])
}

// 跨日切换货架、闭关结算和收据都发生在商店检查余额之前，失败必须丢弃整个副本。
func TestSectTreasureShopInsufficientStoneRollsBackHeroTick(t *testing.T) {
	player, before := newTreasurePlayer(t)
	editWendao(t, player, func(save *wendao.Save) { save.Sect.Res.Stone = 0 })
	row := wendaoSaveRow(t, player)
	at := before.Add(time.Hour)
	wendaoNow = func() time.Time { return at }
	const path = treasureHeroPath + "/action"
	req := map[string]any{"action": "treasure_buy", "index": 0, "expected_day": model.GameCenterDay(at),
		"expected_version": 1, "request_id": "buy"}
	for _, kind := range []string{"treasure_refresh", "treasure_buy"} {
		req["action"] = kind
		assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameSectResources), player.fails(http.MethodPost, path, req))
		assert.Equal(t, row, wendaoSaveRow(t, player))
	}
	editWendao(t, player, func(save *wendao.Save) { save.Sect.Res.Stone = 2000 })
	player.ok(http.MethodPost, path, req)
	save := saveOf(t, player)
	assert.Equal(t, at.Unix(), save.Hero.Last)
	require.NotNil(t, save.Hero.TreasureShop)
	assert.True(t, save.Hero.TreasureShop.Offers[0].Bought)
	assert.Equal(t, 2000-save.Hero.TreasureShop.Offers[0].PriceStone, save.Sect.Res.Stone)
}
