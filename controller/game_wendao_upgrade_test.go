package controller

import (
	"net/http"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/doufa"
	"github.com/QuantumNous/new-api/pkg/dungeon"
	"github.com/QuantumNous/new-api/pkg/wendao"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestWendaoSelfSummaryAndRankingsEndpoint(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	alice := env.player(0, gameTestIpA)
	bob := env.player(0, gameTestIpB)

	currentWeek, _ := wendao.WeekOf(gameCenterDay())
	alice.ok(http.MethodPost, "/api/game/wendao/hero/action", map[string]any{"action": "create", "class": dungeon.ClassWarrior})
	foundTestSect(t, alice)
	editWendao(t, alice, func(sv *wendao.Save) {
		sv.Hero.Realm, sv.Hero.Layer, sv.Hero.Steps = 2, 5, 12
		sv.Hero.Title = "seal_forger"
		sv.Hero.Tower = &wendao.StarTower{Week: currentWeek, Floor: 9, BestFloor: 15}
		for i := 0; i < 4; i++ {
			id := i + 1
			slot := wendao.EquipSlots[i]
			sv.Hero.GearBag = append(sv.Hero.GearBag, &wendao.Gear{
				Id: id, Slot: slot, Quality: 3, Element: 0, Realm: 2,
				Base: wendao.GearAffix{Stat: "damage", Val: 14},
			})
			sv.Hero.Equipped[slot] = id
		}
		sv.Rift.Runs, sv.Rift.Earned, sv.Rift.BestTribulation = 4, 320, 2
		sv.Rift.Records[dungeon.ClassWarrior] = &doufa.Record{Runs: 2, Best: 18}
	})
	bob.ok(http.MethodPost, "/api/game/wendao/hero/action", map[string]any{"action": "create", "class": dungeon.ClassMage})
	editWendao(t, bob, func(sv *wendao.Save) {
		sv.Hero.Realm, sv.Hero.Layer = 1, 3
		sv.Hero.Tower = &wendao.StarTower{Week: currentWeek, Floor: 15, BestFloor: 15}
		sv.Hero.GearBag = append(sv.Hero.GearBag, &wendao.Gear{
			Id: 1, Slot: wendao.EquipWeaponCharm, Quality: 2, Element: 3, Realm: 1,
			Base: wendao.GearAffix{Stat: "damage", Val: 8},
		})
		sv.Hero.Equipped[wendao.EquipWeaponCharm] = 1
		sv.Rift.Runs, sv.Rift.Earned, sv.Rift.BestTribulation = 3, 500, 1
		sv.Rift.Records[dungeon.ClassMage] = &doufa.Record{Runs: 1, Best: 25}
	})

	// GET /api/game/self returns wendao summary both on games[wendao].wendao and top-level self.wendao.
	self := alice.ok(http.MethodGet, "/api/game/self", nil)
	top, ok := self["wendao"].(map[string]any)
	require.True(t, ok, "top-level self.wendao is present")
	assert.Equal(t, true, top["created"])
	assert.Equal(t, "master", top["identity"])
	assert.Equal(t, dungeon.ClassWarrior, top["class"])
	assert.EqualValues(t, 2, top["realm"])
	assert.EqualValues(t, 5, top["layer"])
	assert.EqualValues(t, 12, top["steps"])
	assert.Equal(t, true, top["sect_founded"])
	assert.Equal(t, "idle", top["activity"])

	var foundInGames bool
	for _, item := range self["games"].([]any) {
		g := item.(map[string]any)
		if g["key"] == wendaoGame {
			foundInGames = true
			assert.Equal(t, top, g["wendao"])
		}
	}
	assert.True(t, foundInGames)

	// GET /api/game/wendao/rankings returns all 7 boards and personal ranks.
	rank := alice.ok(http.MethodGet, "/api/game/wendao/rankings", nil)
	myRanks := rank["my_ranks"].(map[string]any)
	assert.EqualValues(t, 1, myRanks["realm"])
	assert.EqualValues(t, 1, myRanks["gear"])
	assert.EqualValues(t, 2, myRanks["tower"])
	assert.EqualValues(t, 2, myRanks["rift"])
	assert.EqualValues(t, 1, myRanks["tribulation"])

	realmBoard := rank["realm"].([]any)
	require.Len(t, realmBoard, 2)
	assert.EqualValues(t, alice.user.Id, realmBoard[0].(map[string]any)["user_id"])

	gearBoard := rank["gear"].([]any)
	require.Len(t, gearBoard, 2)
	topGear := gearBoard[0].(map[string]any)
	assert.EqualValues(t, alice.user.Id, topGear["user_id"])
	assert.Equal(t, dungeon.ClassWarrior, topGear["class"])
	assert.EqualValues(t, 0, topGear["set_element"])
	assert.EqualValues(t, 4, topGear["set_pieces"])
	assert.Equal(t, "seal_forger", topGear["title"])
	assert.Greater(t, topGear["score"].(float64), gearBoard[1].(map[string]any)["score"].(float64))

	towerBoard := rank["tower"].([]any)
	require.Len(t, towerBoard, 2)
	topTower := towerBoard[0].(map[string]any)
	assert.EqualValues(t, bob.user.Id, topTower["user_id"])
	assert.EqualValues(t, 15, topTower["best_floor"])
	assert.EqualValues(t, 15, topTower["week_floor"])
	secondTower := towerBoard[1].(map[string]any)
	assert.EqualValues(t, alice.user.Id, secondTower["user_id"])
	assert.EqualValues(t, 15, secondTower["best_floor"])
	assert.EqualValues(t, 9, secondTower["week_floor"])

	riftBoard := rank["rift"].([]any)
	require.Len(t, riftBoard, 2)
	assert.EqualValues(t, bob.user.Id, riftBoard[0].(map[string]any)["user_id"])
	assert.EqualValues(t, 25/doufa.FloorSteps, riftBoard[0].(map[string]any)["floors"])

	tribBoard := rank["tribulation"].([]any)
	require.Len(t, tribBoard, 2)
	topTrib := tribBoard[0].(map[string]any)
	assert.EqualValues(t, alice.user.Id, topTrib["user_id"])
	assert.EqualValues(t, 2, topTrib["best_tribulation"])
	assert.EqualValues(t, 18/doufa.FloorSteps, topTrib["best_floors"])
	assert.EqualValues(t, 4, topTrib["runs"])
	assert.EqualValues(t, 320, topTrib["earned"])
}

func TestWendaoBatchActionsAndOutpostUpgradeEndpoints(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	player := env.player(0, gameTestIpA)

	// Disciple daily_claim_all awards PathDailyMerit * claimed and replays idempotently.
	player.ok(http.MethodPost, "/api/game/wendao/hero/action", map[string]any{"action": "create", "class": dungeon.ClassMage})
	editWendao(t, player, func(sv *wendao.Save) {
		require.NoError(t, sv.JoinSect("taixu", common.GetTimestamp()))
		rollWendaoDaily(sv)
		for i := 0; i < 2; i++ {
			sv.Sect.Daily.Tasks[i].Have = sv.Sect.Daily.Tasks[i].Need
		}
	})
	req := map[string]any{"action": "daily_claim_all", "request_id": "daily-all-1"}
	claimed := player.ok(http.MethodPost, "/api/game/wendao/sect/action", req)
	pathMap := claimed["standing"].(map[string]any)["path"].(map[string]any)
	assert.EqualValues(t, 2*wendao.PathDailyMerit, pathMap["merit"])
	replayed := player.ok(http.MethodPost, "/api/game/wendao/sect/action", req)
	assert.Equal(t, true, replayed["replayed"])
	assert.EqualValues(t, 2*wendao.PathDailyMerit, replayed["standing"].(map[string]any)["path"].(map[string]any)["merit"])

	// Furnace collect_all collects all finished brews in one call.
	now := common.GetTimestamp()
	editWendao(t, player, func(sv *wendao.Save) {
		sv.Hero.Cave[wendao.RoomFurnace] = 9
		sv.Hero.Furnaces = []*wendao.Brew{
			{Recipe: wendao.ElixirTemper, Fire: wendao.FireSteady, Start: now - 3600, End: now - 10},
			{Recipe: wendao.ElixirTemper, Fire: wendao.FireSteady, Start: now - 3600, End: now - 5},
			{Recipe: wendao.ElixirTemper, Fire: wendao.FireSteady, Start: now, End: now + 3600},
		}
	})
	col := player.ok(http.MethodPost, "/api/game/wendao/hero/action", map[string]any{"action": "collect_all", "request_id": "col-all-1"})
	assert.Len(t, col["hero"].(map[string]any)["furnaces"].([]any), 1)

	// Outpost Lv1 -> Lv2 upgrade via POST /api/game/wendao/sect/outpost.
	foundTestSect(t, player)
	editWendao(t, player, func(sv *wendao.Save) {
		sv.Sect.Buildings[wendao.BuildingHall] = 7
		sv.Sect.Res = wendao.Cost{Stone: 50000, Herb: 20000, Ore: 20000, Rep: 5000}
		sv.Hero.Realm = 1
		sv.Hero.Nodes["c2_arrive"] = &wendao.NodeRecord{Clears: 1}
	})
	player.ok(http.MethodPost, outpostPath, map[string]any{"action": "build", "region": 1, "request_id": "op-b1"})
	before, err := loadWendaoSave(player.user.Id)
	require.NoError(t, err)
	refresh := i18n.Translate(i18n.LangEn, i18n.MsgGameOutpostLevelChanged)
	upgrade := map[string]any{"action": "upgrade", "region": 1, "request_id": "op-u1"}
	assert.Equal(t, refresh, player.fails(http.MethodPost, outpostPath, upgrade))
	upgrade["target_level"] = 2
	up := player.ok(http.MethodPost, outpostPath, upgrade)
	region := up["outposts"].(map[string]any)["regions"].([]any)[0].(map[string]any)
	assert.EqualValues(t, 2, region["level"])
	assert.EqualValues(t, 3, region["slots"])
	assert.EqualValues(t, 135, region["yield_pct"])

	upgrade["request_id"] = "op-u2"
	assert.Equal(t, refresh, player.fails(http.MethodPost, outpostPath, upgrade))
	upgrade["request_id"] = "op-u1"
	assert.Equal(t, true, player.ok(http.MethodPost, outpostPath, upgrade)["replayed"])
	upgrade["target_level"] = 3
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoRequestReused), player.fails(http.MethodPost, outpostPath, upgrade))

	after, err := loadWendaoSave(player.user.Id)
	require.NoError(t, err)
	before.Sect.Tick(after.Sect.Last) // 按同一时刻比较，排除离线产出。
	res := before.Sect.Res
	assert.Equal(t, wendao.Cost{Stone: res.Stone - 3000, Herb: res.Herb - 900, Ore: res.Ore - 600, Rep: res.Rep - 75}, after.Sect.Res)
	assert.Equal(t, 2, after.Sect.Outposts[0].Level)
	require.Len(t, after.Sect.Log, len(before.Sect.Log)+1)
	assert.Equal(t, "outpost_upgrade", after.Sect.Log[len(before.Sect.Log)].K)
}

func TestWendaoP0GuardsAndReceiptReplay(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	player := env.player(0, gameTestIpA)

	// 1. Unfounded storehouse must not receive tournament_reward todo in agenda.
	player.ok(http.MethodPost, "/api/game/wendao/hero/action", map[string]any{"action": "create", "class": dungeon.ClassWarrior})
	agenda := player.ok(http.MethodGet, "/api/game/wendao/agenda", nil)
	for _, item := range agenda["todos"].([]any) {
		assert.NotEqual(t, "tournament_reward", item.(map[string]any)["key"])
	}

	// 2. Rift <-> Hero.Battle mutual exclusion in both directions.
	player.ok(http.MethodPost, "/api/game/wendao/hero/action", map[string]any{"action": "visit", "node": "c1_oath"})
	started := player.ok(http.MethodPost, "/api/game/wendao/hero/action", map[string]any{"action": "fight", "duel_version": heroDuelVersion, "node": "c1_backhill"})
	token := started["fight"].(map[string]any)["token"].(string)
	player.fails(http.MethodPost, "/api/game/wendao/rift/start", map[string]any{"class": dungeon.ClassWarrior})
	player.ok(http.MethodPost, "/api/game/wendao/hero/action", map[string]any{"action": "flee", "battle_token": token})

	rift := player.ok(http.MethodPost, "/api/game/wendao/rift/start", map[string]any{"class": dungeon.ClassWarrior})
	sessionId := int(rift["session"].(map[string]any)["session_id"].(float64))
	version := int(rift["session"].(map[string]any)["version"].(float64))
	msg := player.fails(http.MethodPost, "/api/game/wendao/hero/action", map[string]any{"action": "fight", "duel_version": heroDuelVersion, "node": "c1_backhill"})
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameRoundOpen), msg)
	player.ok(http.MethodPost, "/api/game/wendao/rift/act", map[string]any{"session_id": sessionId, "version": version, "action": "abandon"})

	// 3. Cross-endpoint request_id collision rejected; travel finish replay returns cached loot.
	trStart := player.ok(http.MethodPost, "/api/game/wendao/travel/action", map[string]any{"action": "start", "region": 0, "request_id": "cross-id-1"})
	medErr := player.fails(http.MethodPost, "/api/game/wendao/meditation/action", map[string]any{"action": "start", "region": 0, "request_id": "cross-id-1"})
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoRequestReused), medErr)
	trToken := trStart["travel"].(map[string]any)["active"].(map[string]any)["token"].(string)
	editWendao(t, player, func(sv *wendao.Save) {
		sv.Hero.Travel.Started -= 3600
	})
	finReq := map[string]any{"action": "finish", "token": trToken, "request_id": "tr-fin-1"}
	finished := player.ok(http.MethodPost, "/api/game/wendao/travel/action", finReq)
	require.NotNil(t, finished["loot"])
	replayed := player.ok(http.MethodPost, "/api/game/wendao/travel/action", finReq)
	assert.Equal(t, true, replayed["replayed"])
	assert.Equal(t, finished["loot"], replayed["loot"])

	// 4. GET /sect/arena does not write power back to DB.
	foundTestSect(t, player)
	sv, err := loadWendaoSave(player.user.Id)
	require.NoError(t, err)
	lineup, err := common.Marshal([]int{sv.Sect.Disciples[0].Id})
	require.NoError(t, err)
	_, err = model.SetSectArenaDefense(player.user.Id, string(lineup), 1)
	require.NoError(t, err)
	arenaView := player.ok(http.MethodGet, "/api/game/wendao/sect/arena", nil)
	assert.Greater(t, arenaView["me"].(map[string]any)["row"].(map[string]any)["power"].(float64), float64(1))
	row, err := model.GetSectArena(player.user.Id)
	require.NoError(t, err)
	assert.Equal(t, 1, row.Power, "GET /sect/arena stays read-only on DB")
}

func TestWendaoBasinCollectEndpointAndIdempotency(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	player := env.player(0, gameTestIpA)

	player.ok(http.MethodPost, "/api/game/wendao/hero/action", map[string]any{"action": "create", "class": dungeon.ClassRanger})
	now := common.GetTimestamp()
	editWendao(t, player, func(sv *wendao.Save) {
		sv.Hero.Realm = 2
		sv.Hero.Cave[wendao.RoomQuiet] = 2
		sv.Hero.Cave[wendao.RoomForge] = 2
		sv.Hero.BasinAt = now - 6*3600
	})

	heroState := player.ok(http.MethodGet, "/api/game/wendao/hero", nil)
	basin := heroState["hero"].(map[string]any)["basin"].(map[string]any)
	assert.Equal(t, true, basin["unlocked"])
	assert.Equal(t, true, basin["can_collect"])
	pendingStone := int(basin["pending"].(map[string]any)["stone"].(float64))
	pendingEssence := int(basin["pending"].(map[string]any)["essence"].(float64))
	assert.Positive(t, pendingStone)
	assert.Positive(t, pendingEssence)

	stoneBefore := int(heroState["res"].(map[string]any)["stone"].(float64))
	essenceBefore := int(heroState["hero"].(map[string]any)["essence"].(float64))

	req := map[string]any{"action": "collect_basin", "request_id": "basin-collect-1"}
	collected := player.ok(http.MethodPost, "/api/game/wendao/hero/action", req)
	assert.EqualValues(t, stoneBefore+pendingStone, collected["res"].(map[string]any)["stone"])
	assert.EqualValues(t, essenceBefore+pendingEssence, collected["hero"].(map[string]any)["essence"])
	assert.Equal(t, false, collected["hero"].(map[string]any)["basin"].(map[string]any)["can_collect"])

	replayed := player.ok(http.MethodPost, "/api/game/wendao/hero/action", req)
	assert.Equal(t, true, replayed["replayed"])
	assert.EqualValues(t, stoneBefore+pendingStone, replayed["res"].(map[string]any)["stone"])
	assert.EqualValues(t, essenceBefore+pendingEssence, replayed["hero"].(map[string]any)["essence"])
}
