package controller

import (
	"net/http"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/doufa"
	"github.com/QuantumNous/new-api/pkg/wendao"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

const riftBase = "/api/game/wendao/rift"

// riftSettings 打开问道：九幽秘境打通一重奖励 1 个游戏币，不限游戏时长。
func riftSettings() *operation_setting.GameSetting {
	return gameSetting(func(s *operation_setting.GameSetting) { s.Wendao = puzzleRule() })
}

// editRift 改写玩家进行中的那一轮(测试用：换成好打的房间、把发房时间往前挪、造出要打很久才到的局面)，返回改写后的对局版本。
func editRift(t *testing.T, userId int, edit func(run *doufa.Run)) int {
	t.Helper()
	session, err := model.GetPlayingGameSession(userId, riftGame)
	require.NoError(t, err)
	require.NotNil(t, session)
	state := parseRiftState(session)
	edit(state.Run)
	data, err := common.Marshal(state)
	require.NoError(t, err)
	require.NoError(t, model.UpdateGameSessionState(session, string(data), ""))
	return session.Version
}

// playRoom 在服务端规则上把这间房打到结束：attack 为真时站着自动瞄准一直攻击，否则站着不动。返回操作记录。
func playRoom(t *testing.T, room *doufa.RunRoom, attack bool) string {
	t.Helper()
	fight, err := doufa.New(room.Seed, room.Setup)
	require.NoError(t, err)
	input := doufa.Pack(-1, -1, 0)
	if attack {
		input = doufa.Pack(-1, -1, doufa.BtnAttack)
	}
	var inputs []int
	for !fight.Over {
		inputs = append(inputs, input)
		fight.Step(input)
	}
	return doufa.EncodeInputs(inputs)
}

func riftRun(t *testing.T, userId int) *doufa.Run {
	t.Helper()
	session, err := model.GetPlayingGameSession(userId, riftGame)
	require.NoError(t, err)
	require.NotNil(t, session)
	return parseRiftState(session).Run
}

// riftMeta 读出玩家问道存档里秘境斗法的局外成长。
func riftMeta(t *testing.T, player *gamePlayer) map[string]any {
	t.Helper()
	return player.ok(http.MethodGet, "/api/game/wendao", nil)["abyss"].(map[string]any)["meta"].(map[string]any)
}

// editRiftMeta 直接改写玩家存档里的局外成长(测试用：攒好道韵)。
func editRiftMeta(t *testing.T, player *gamePlayer, edit func(meta *doufa.Meta)) {
	t.Helper()
	_, err := model.UpdateGameSave(player.user.Id, wendao.SaveKey, func(data string) (string, error) {
		return wendao.UpdateSave(data, func(save *wendao.Save) error {
			edit(save.Rift)
			return nil
		})
	})
	require.NoError(t, err)
}

// riftAct 对进行中的一轮走一步，返回回应里的局面。
func riftAct(player *gamePlayer, session map[string]any, body map[string]any) map[string]any {
	body["session_id"], body["version"] = session["session_id"], session["version"]
	return player.ok(http.MethodPost, riftBase+"/act", body)["session"].(map[string]any)
}

// riftReject 走一步，要求被拒绝，返回提示。
func riftReject(player *gamePlayer, session map[string]any, body map[string]any) string {
	body["session_id"], body["version"] = session["session_id"], session["version"]
	return player.fails(http.MethodPost, riftBase+"/act", body)
}

// The save callback is the last write point after the session has been read. It
// must reject an expired session or a newly started travel and leave both rows
// untouched so a later retry cannot observe a half-applied move.
func TestWendaoRiftSaveWriteRechecksExpiryAndActivity(t *testing.T) {
	env := newGameTestEnv(t, riftSettings())
	player := env.player(0, gameTestIpA)
	player.ok(http.MethodPost, "/api/game/wendao/hero/action", map[string]any{"action": "create", "class": "warrior"})
	player.ok(http.MethodPost, riftBase+"/start", map[string]any{"class": "warrior"})
	session, err := model.GetPlayingGameSession(player.user.Id, riftGame)
	require.NoError(t, err)
	require.NotNil(t, session)
	baseline, err := model.GetGameSave(player.user.Id, wendao.SaveKey)
	require.NoError(t, err)

	// Simulate a request that passed its initial read just before the deadline.
	expiredAt := common.GetTimestamp() - riftRunTTL - 1
	require.NoError(t, env.db.Model(&model.GameSession{}).Where("id = ?", session.Id).Update("created_at", expiredAt).Error)
	session.CreatedAt = expiredAt
	err = model.UpdateGameSessionAndSave(session, session.State, "", wendao.SaveKey, func(data string) (string, error) {
		save, parseErr := wendao.ParseSave(data)
		if parseErr != nil {
			return "", parseErr
		}
		return data, checkRiftSaveWrite(session, save, common.GetTimestamp())
	})
	require.ErrorIs(t, err, errRiftSessionExpired)
	current, err := model.GetPlayingGameSession(player.user.Id, riftGame)
	require.NoError(t, err)
	assert.Equal(t, session.Version, current.Version)
	after, err := model.GetGameSave(player.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	assert.Equal(t, baseline, after)

	// An activity started by another page is rejected by the same locked callback.
	require.NoError(t, env.db.Model(&model.GameSession{}).Where("id = ?", session.Id).Update("created_at", common.GetTimestamp()).Error)
	session.CreatedAt = common.GetTimestamp()
	_, err = model.UpdateGameSave(player.user.Id, wendao.SaveKey, func(data string) (string, error) {
		return wendao.UpdateSave(data, func(save *wendao.Save) error {
			save.Hero.Travel = &wendao.Travel{Token: "other-page"}
			return nil
		})
	})
	require.NoError(t, err)
	err = model.UpdateGameSessionAndSave(session, session.State, "", wendao.SaveKey, func(data string) (string, error) {
		save, parseErr := wendao.ParseSave(data)
		if parseErr != nil {
			return "", parseErr
		}
		return data, checkRiftSaveWrite(session, save, common.GetTimestamp())
	})
	require.ErrorIs(t, err, wendao.ErrUnavailable)
	current, err = model.GetPlayingGameSession(player.user.Id, riftGame)
	require.NoError(t, err)
	assert.Equal(t, session.Version, current.Version)
	after, err = model.GetGameSave(player.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	active, err := wendao.ParseSave(after)
	require.NoError(t, err)
	assert.Equal(t, "other-page", active.Hero.Travel.Token)
}

// 秘境斗法一间房一间房地核对：服务端按房间的种子与开局重放操作记录，记录不对、提交得比帧数对应的时长快太多、或是
// 另一个页面已经走了这一步都拒绝；倒下以后按打通的重数结算，记下最好成绩，可以再开一轮。
func TestWendaoRiftReplaysEachRoom(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	player := env.player(0, gameTestIpA)
	message := func(key string) string { return i18n.Translate(i18n.LangEn, key) }

	state := player.ok(http.MethodGet, riftBase+"/state", nil)
	assert.Nil(t, state["session"])
	assert.Equal(t, message(i18n.MsgInvalidParams), player.fails(http.MethodPost, riftBase+"/start", map[string]any{"class": "monk"}))
	started := player.ok(http.MethodPost, riftBase+"/start", map[string]any{"class": "warrior"})["session"].(map[string]any)
	assert.Equal(t, "mist", started["floor_pool"])
	assert.Equal(t, float64(35), started["rest_heal_pct"])
	assert.Equal(t, float64(0), started["rest_heal_hp"])
	assert.Equal(t, float64(0), started["crystals"])
	assert.Equal(t, map[string]any{}, started["mods"])
	assert.Equal(t, message(i18n.MsgGameRoundOpen), player.fails(http.MethodPost, riftBase+"/start", map[string]any{"class": "mage"}))
	assert.Equal(t, []any{"fight"}, started["run"].(map[string]any)["choices"])

	entered := riftAct(player, started, map[string]any{"action": "enter", "choice": 0})
	room := entered["run"].(map[string]any)["room"].(map[string]any)
	assert.NotZero(t, room["seed"], "entering a room delivers its seed and setup")
	assert.NotNil(t, room["setup"])
	assert.Equal(t, message(i18n.MsgGameMoveInvalid), riftReject(player, entered, map[string]any{"action": "enter", "choice": 0}))
	assert.Equal(t, message(i18n.MsgGameReplayInvalid), riftReject(player, entered, map[string]any{"action": "clear", "inputs": "%%%"}))

	// 读状态拿不到已经发出的房间的种子与开局，只知道有这么一间房。
	hidden := player.ok(http.MethodGet, riftBase+"/state", nil)["session"].(map[string]any)["run"].(map[string]any)["room"].(map[string]any)
	assert.Equal(t, true, hidden["hidden"])
	assert.Equal(t, "fight", hidden["kind"])
	assert.Zero(t, hidden["seed"])

	// 换成一只青泥怪的房间：站着攻击就能打赢。刚发出的房间马上交上几百帧的记录，比真打快太多，拒绝。
	version := editRift(t, player.user.Id, func(run *doufa.Run) {
		run.Room.Setup.Room = "glade"
		run.Room.Setup.Waves = [][]doufa.Group{{{Foe: "slime", N: 1}}}
		run.Room.Issued = common.GetTimestamp()
	})
	entered["version"] = version
	inputs := playRoom(t, riftRun(t, player.user.Id).Room, true)
	assert.Equal(t, message(i18n.MsgGameReplayInvalid), riftReject(player, entered, map[string]any{"action": "clear", "inputs": inputs}))
	// 少一帧就没打完，也拒绝。
	short, err := doufa.DecodeInputs(inputs)
	require.NoError(t, err)
	entered["version"] = editRift(t, player.user.Id, func(run *doufa.Run) { run.Room.Issued -= 600 })
	assert.Equal(t, message(i18n.MsgGameReplayInvalid), riftReject(player, entered, map[string]any{"action": "clear", "inputs": doufa.EncodeInputs(short[:len(short)-1])}))

	cleared := riftAct(player, entered, map[string]any{"action": "clear", "inputs": inputs})
	run := cleared["run"].(map[string]any)
	assert.Equal(t, float64(1), run["cleared"])
	assert.Nil(t, run["room"])
	assert.Equal(t, message(i18n.MsgGameRoundChanged), riftReject(player, entered, map[string]any{"action": "clear", "inputs": inputs}),
		"the same room cannot be cleared twice from a page that fell behind")
	if run["offer"] != nil {
		cleared = riftAct(player, cleared, map[string]any{"action": "pick", "choice": 0, "slot": 1})
	}

	// 下一间战斗房换成四只青泥怪，站着不动迟早倒下：这一轮结束并按打通的重数结算。
	next := cleared
	for riftRun(t, player.user.Id).Room == nil {
		choice := 0
		for i, k := range riftRun(t, player.user.Id).Choices {
			if k == "fight" || k == "elite" {
				choice = i
			}
		}
		next = riftAct(player, next, map[string]any{"action": "enter", "choice": choice})
		if next["run"].(map[string]any)["offer"] != nil {
			next = riftAct(player, next, map[string]any{"action": "pick", "choice": -1})
		}
	}
	next["version"] = editRift(t, player.user.Id, func(run *doufa.Run) {
		run.Room.Setup.Room = "glade"
		run.Room.Setup.Waves = [][]doufa.Group{{{Foe: "slime", N: 4}}}
		run.Room.Issued -= 3600
	})
	over := riftAct(player, next, map[string]any{"action": "clear", "inputs": playRoom(t, riftRun(t, player.user.Id).Room, false)})
	assert.Equal(t, model.GameSessionStatusFinished, over["status"])
	assert.Equal(t, true, over["run"].(map[string]any)["over"])
	require.NotNil(t, over["result"])

	state = player.ok(http.MethodGet, riftBase+"/state", nil)
	assert.Nil(t, state["session"])
	assert.Equal(t, float64(0), state["best"], "no boss beaten, no floor cleared")
	player.ok(http.MethodPost, riftBase+"/start", map[string]any{"class": "ranger"})
}

// 一轮结束按打通的重数领游戏币，道韵、战绩和带回宗门的材料在同一次结算里记进存档；最后一步的请求重发拿到同一次结算，
// 游戏币与道韵都不会记两遍。一间房也没打通就放弃，什么都不记。
func TestWendaoRiftSettlesCoinsAndCrystalsOnce(t *testing.T) {
	env := newGameTestEnv(t, riftSettings())
	player := env.player(0, gameTestIpA)
	foundTestSect(t, player)
	stone := sectView(t, player, map[string]any{"action": "sync"})["res"].(map[string]any)["stone"].(float64)

	empty := player.ok(http.MethodPost, riftBase+"/start", map[string]any{"class": "warrior"})["session"].(map[string]any)
	over := riftAct(player, empty, map[string]any{"action": "abandon"})
	assert.Equal(t, model.GameSessionStatusFinished, over["status"])
	assert.Equal(t, 0.0, player.balance())
	assert.Equal(t, float64(0), riftMeta(t, player)["runs"], "a run that cleared no room is not a finished run")

	started := player.ok(http.MethodPost, riftBase+"/start", map[string]any{"class": "mage"})["session"].(map[string]any)
	started["version"] = editRift(t, player.user.Id, func(run *doufa.Run) {
		run.Floor, run.Step, run.Cleared = 2, 3, 8 // 打通了第一重
	})
	abandon := map[string]any{"action": "abandon", "session_id": started["session_id"], "version": started["version"]}
	finished := player.ok(http.MethodPost, riftBase+"/act", abandon)["session"].(map[string]any)
	assert.Equal(t, model.GameSessionStatusFinished, finished["status"])
	result := finished["result"].(map[string]any)
	assert.Equal(t, float64(1), result["score"], "the score is the number of floors cleared")
	assert.Equal(t, 1.0, player.balance())
	detail := result["detail"].(map[string]any)
	crystals := float64(2*8 + 12)
	assert.Equal(t, crystals, detail["crystals"])
	loot := detail["loot"].(map[string]any)
	assert.Equal(t, float64(12*8+150), loot["stone"])
	meta := riftMeta(t, player)
	assert.Equal(t, crystals, meta["crystals"])
	assert.Equal(t, float64(1), meta["runs"])
	assert.Equal(t, float64(1*doufa.FloorSteps+3), meta["records"].(map[string]any)["mage"].(map[string]any)["best"])
	after := sectView(t, player, map[string]any{"action": "sync"})["res"].(map[string]any)["stone"].(float64)
	assert.GreaterOrEqual(t, after, stone+12*8+150, "the loot lands in the sect storehouse")

	again := player.ok(http.MethodPost, riftBase+"/act", abandon)["session"].(map[string]any)
	assert.Equal(t, model.GameSessionStatusFinished, again["status"])
	assert.Equal(t, result["session_id"], again["result"].(map[string]any)["session_id"])
	assert.Equal(t, crystals, riftMeta(t, player)["crystals"], "a repeated settlement does not credit crystals again")
	assert.Equal(t, 1.0, player.balance())
	assert.Nil(t, player.ok(http.MethodGet, riftBase+"/state", nil)["session"], "no run in progress after settling")

	// 今天的奖励领过了：再打通一重照样记道韵，不再发游戏币。
	second := player.ok(http.MethodPost, riftBase+"/start", map[string]any{"class": "warrior"})["session"].(map[string]any)
	second["version"] = editRift(t, player.user.Id, func(run *doufa.Run) { run.Floor, run.Cleared = 3, 5 })
	done := riftAct(player, second, map[string]any{"action": "abandon"})["result"].(map[string]any)
	assert.Equal(t, float64(2), done["score"])
	assert.Equal(t, 1.0, player.balance(), "one coin reward a day")
	assert.Equal(t, crystals+float64(2*5+12*2), riftMeta(t, player)["crystals"])
}

// 退路：从发出的房间里退出来要用一次，同一间房换个种子、回应里带着新的种子；退路用完再退出这一轮就结束。
// 没有房间可退，或者拿旧版本号来退，都拒绝。
func TestWendaoRiftRetreatIsHowARoomIsReissued(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, riftSettings())
	player := env.player(0, gameTestIpA)
	message := func(key string) string { return i18n.Translate(i18n.LangEn, key) }
	started := player.ok(http.MethodPost, riftBase+"/start", map[string]any{"class": "warrior"})["session"].(map[string]any)
	assert.Equal(t, float64(doufa.BaseRetreats), started["run"].(map[string]any)["retreats"])
	assert.Equal(t, message(i18n.MsgGameMoveInvalid), riftReject(player, started, map[string]any{"action": "retreat"}), "no room to leave")

	entered := riftAct(player, started, map[string]any{"action": "enter", "choice": 0})
	room := entered["run"].(map[string]any)["room"].(map[string]any)
	retreated := riftAct(player, entered, map[string]any{"action": "retreat"})
	assert.Equal(t, message(i18n.MsgGameRoundChanged), riftReject(player, entered, map[string]any{"action": "retreat"}), "a stale page cannot spend another retreat")
	again := retreated["run"].(map[string]any)
	assert.Equal(t, float64(doufa.BaseRetreats-1), again["retreats"])
	assert.NotEqual(t, room["seed"], again["room"].(map[string]any)["seed"])
	assert.Equal(t, room["setup"], again["room"].(map[string]any)["setup"], "same enemies, same health")

	for range doufa.BaseRetreats - 1 {
		retreated = riftAct(player, retreated, map[string]any{"action": "retreat"})
	}
	assert.Equal(t, float64(0), retreated["run"].(map[string]any)["retreats"])
	over := riftAct(player, retreated, map[string]any{"action": "retreat"})
	assert.Equal(t, model.GameSessionStatusFinished, over["status"], "leaving with no retreat left is falling in the room")
	assert.Equal(t, true, over["run"].(map[string]any)["over"])
	player.ok(http.MethodPost, riftBase+"/start", map[string]any{"class": "mage"})
}

// 道韵买天赋、天赋在下一轮开局生效；游戏币买商店道具，道具在两间房之间用，用掉一件背包少一件，与新局面一起保存。
func TestWendaoRiftTalentsAndItems(t *testing.T) {
	require.NoError(t, i18n.Init())
	message := func(key string) string { return i18n.Translate(i18n.LangEn, key) }
	env := newGameTestEnv(t, riftSettings())
	player := env.player(5, gameTestIpA)
	assert.Equal(t, message(i18n.MsgGameDungeonCrystals), player.fails(http.MethodPost, riftBase+"/talent", map[string]any{"id": "anchor"}))
	assert.Equal(t, message(i18n.MsgInvalidParams), player.fails(http.MethodPost, riftBase+"/talent", map[string]any{"id": "nonsense"}))
	editRiftMeta(t, player, func(meta *doufa.Meta) { meta.Crystals = 100 })
	meta := player.ok(http.MethodPost, riftBase+"/talent", map[string]any{"id": "anchor"})["meta"].(map[string]any)
	assert.Equal(t, float64(60), meta["crystals"])
	assert.Equal(t, map[string]any{"anchor": float64(1)}, meta["talents"])
	assert.Equal(t, message(i18n.MsgGameDungeonMaxed), player.fails(http.MethodPost, riftBase+"/talent", map[string]any{"id": "anchor"}))

	started := player.ok(http.MethodPost, riftBase+"/start", map[string]any{"class": "ranger"})["session"].(map[string]any)
	run := started["run"].(map[string]any)
	assert.Equal(t, float64(doufa.BaseRetreats+1), run["retreats"], "the talent comes along from the start")
	assert.Equal(t, map[string]any{"anchor": float64(1)}, run["tal"])

	// 背包里没有的道具用不了；买来以后生命是满的时候续命丹不能用，也不扣。
	assert.Equal(t, message(i18n.MsgGameShopNoItem), riftReject(player, started, map[string]any{"action": "item", "item": doufa.ItemElixir}))
	bought := player.ok(http.MethodPost, riftBase+"/shop/buy", map[string]any{"item": doufa.ItemElixir, "count": 2})
	assert.Equal(t, map[string]any{doufa.ItemElixir: float64(2)}, bought["meta"].(map[string]any)["items"])
	assert.Equal(t, message(i18n.MsgGameShopItemLimit), riftReject(player, started, map[string]any{"action": "item", "item": doufa.ItemElixir}))
	assert.Equal(t, map[string]any{doufa.ItemElixir: float64(2)}, riftMeta(t, player)["items"])

	started["version"] = editRift(t, player.user.Id, func(run *doufa.Run) { run.HP = 10 })
	used := riftAct(player, started, map[string]any{"action": "item", "item": doufa.ItemElixir})
	healed := used["run"].(map[string]any)["hp"].(float64)
	assert.Greater(t, healed, float64(10))
	assert.Equal(t, float64(1), used["run"].(map[string]any)["used"])
	assert.Equal(t, map[string]any{doufa.ItemElixir: float64(1)}, used["meta"].(map[string]any)["items"])
	assert.Equal(t, used["version"], player.ok(http.MethodGet, riftBase+"/state", nil)["session"].(map[string]any)["version"], "the item and the new state were saved together")
}

func TestWendaoRiftTalentIdempotencyAndExpectedLevel(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, riftSettings())
	player := env.player(0, gameTestIpA)
	editRiftMeta(t, player, func(meta *doufa.Meta) { meta.Crystals = 200 })

	request := map[string]any{
		"id":             "vitality",
		"request_id":     "talent-page-a",
		"expected_level": 0,
	}
	first := player.ok(http.MethodPost, riftBase+"/talent", request)["meta"].(map[string]any)
	assert.Equal(t, float64(1), first["talents"].(map[string]any)["vitality"])
	assert.Equal(t, float64(180), first["crystals"])

	replayed := player.ok(http.MethodPost, riftBase+"/talent", request)["meta"].(map[string]any)
	assert.Equal(t, first, replayed, "replaying a request receipt must not spend crystals twice")

	stale := map[string]any{
		"id":             "vitality",
		"request_id":     "talent-page-b",
		"expected_level": 0,
	}
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState),
		player.fails(http.MethodPost, riftBase+"/talent", stale),
	)
	afterStale := riftMeta(t, player)
	assert.Equal(t, float64(1), afterStale["talents"].(map[string]any)["vitality"])
	assert.Equal(t, float64(180), afterStale["crystals"])

	legacy := player.ok(http.MethodPost, riftBase+"/talent", map[string]any{"id": "vitality"})["meta"].(map[string]any)
	assert.Equal(t, float64(2), legacy["talents"].(map[string]any)["vitality"], "old clients without expected_level remain supported")
	assert.Equal(t, float64(140), legacy["crystals"])
}

// 旧版卡牌秘境留在对局里的一局(或坏掉的状态)读不成斗法的一轮：当作按旧版规则开始的，只能放弃，放弃以后能开新的一轮。
func TestWendaoRiftOldSessionCanOnlyBeAbandoned(t *testing.T) {
	require.NoError(t, i18n.Init())
	for _, tc := range []struct {
		name  string
		state string
	}{
		{"legacy run", `{"steps":3,"run":{"phase":"map","choices":[{"id":4}],"hp":"many"}}`},
		{"missing run", `{"steps":3}`},
	} {
		t.Run(tc.name, func(t *testing.T) {
			env := newGameTestEnv(t, riftSettings())
			player := env.player(0, gameTestIpA)
			old, err := model.CreateGameSession(player.user.Id, riftGame, 7, tc.state)
			require.NoError(t, err)

			state := player.ok(http.MethodGet, riftBase+"/state", nil)["session"].(map[string]any)
			assert.Equal(t, true, state["outdated"])
			assert.Equal(t, float64(old.Id), state["session_id"])
			assert.Equal(t, float64(old.Version), state["version"])
			assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameRoundOpen), player.fails(http.MethodPost, riftBase+"/start", map[string]any{"class": "warrior"}))
			assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameDungeonOutdated), riftReject(player, state, map[string]any{"action": "enter", "choice": 0}))

			over := riftAct(player, state, map[string]any{"action": "abandon"})
			assert.Equal(t, model.GameSessionStatusFinished, over["status"])
			assert.Equal(t, float64(0), over["result"].(map[string]any)["score"])
			player.ok(http.MethodPost, riftBase+"/start", map[string]any{"class": "warrior"})
		})
	}
}

func TestWendaoRiftInvalidRunClosesWithoutReward(t *testing.T) {
	require.NoError(t, i18n.Init())
	for _, tc := range []struct {
		name string
		edit func(*doufa.Run)
	}{
		{"old version", func(r *doufa.Run) { r.V-- }},
		{"finished run still playing", func(r *doufa.Run) { r.Over = true }},
		{"unearned floor", func(r *doufa.Run) { r.Cleared = 0 }},
		{"broken room", func(r *doufa.Run) { r.Room = &doufa.RunRoom{Kind: "fight", Seed: 42} }},
	} {
		t.Run(tc.name, func(t *testing.T) {
			setting := riftSettings()
			setting.Wendao.DailyRewards = 2
			env := newGameTestEnv(t, setting)
			player := env.player(0, gameTestIpA)
			foundTestSect(t, player)
			userId, ip, day := player.user.Id, gameRewardIpKey(player.ip), gameCenterDay()
			// 此前按时长限制留下待发奖励。当前规则已不限时长，哪怕零分结算也会把它发出去。
			coin, err := model.WholeGameCoins(1)
			require.NoError(t, err)
			prior, err := model.CreateGameSession(userId, riftGame, 7, "")
			require.NoError(t, err)
			pending, err := model.FinishGameSession(prior, model.GameSettlement{
				Score: 1, Reward: coin, SecondsPerCoin: 60, DailyRewards: 2, Day: day, Ip: ip,
			})
			require.NoError(t, err)
			require.Equal(t, coin, pending.PendingReward)

			run, err := doufa.NewRun(7, "warrior", nil)
			require.NoError(t, err)
			run.Floor, run.Step, run.Cleared, run.Ticks = 2, 3, 8, 60*doufa.FPS
			tc.edit(run)
			data, err := common.Marshal(riftState{Run: run})
			require.NoError(t, err)
			session, err := model.CreateGameSession(userId, riftGame, 7, string(data))
			require.NoError(t, err)
			before := wendaoSaveRow(t, player)
			view := player.ok(http.MethodGet, riftBase+"/state", nil)["session"].(map[string]any)
			assert.Equal(t, true, view["outdated"])
			assert.Zero(t, view["floors"])
			assert.Zero(t, view["crystals"])
			assert.Empty(t, view["run"].(map[string]any)["cls"])
			assert.Nil(t, view["run"].(map[string]any)["room"])
			for _, action := range []string{"enter", "clear", "item", "pick", "retreat"} {
				assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameDungeonOutdated), riftReject(player, view, map[string]any{"action": action}))
			}

			closed := riftAct(player, view, map[string]any{"action": "abandon"})
			assert.Equal(t, model.GameSessionStatusFinished, closed["status"])
			assert.EqualValues(t, session.Version+1, closed["version"])
			assert.Equal(t, true, closed["run"].(map[string]any)["over"])
			result := closed["result"].(map[string]any)
			assert.Zero(t, result["score"])
			assert.Zero(t, result["reward"])
			assert.Equal(t, map[string]any{"abandoned": true, "outdated": true}, result["detail"])
			assert.Equal(t, closed, riftAct(player, view, map[string]any{"action": "abandon"}))
			assert.Equal(t, before, wendaoSaveRow(t, player))
			progress, err := model.GetGameRewardProgress(userId, ip, riftGame, day)
			require.NoError(t, err)
			assert.Equal(t, pending.GameRewardProgress, progress)
			assert.Zero(t, player.balance())
			var logs int64
			require.NoError(t, env.db.Model(&model.GameCoinLog{}).Where("user_id = ?", userId).Count(&logs).Error)
			assert.Zero(t, logs)
		})
	}
}

// 预读与锁内结算不一致时，只有另一请求独立提交的存档变化能留下。
func assertRiftSettlementRolledBack(t *testing.T, player *gamePlayer, round wendaoEconomyRound, saved model.GameSave) {
	t.Helper()
	session, err := model.GetPlayingGameSession(player.user.Id, riftGame)
	require.NoError(t, err)
	require.NotNil(t, session)
	assert.EqualValues(t, round.request["session_id"], session.Id)
	assert.Equal(t, round.request["version"], session.Version)
	assert.Empty(t, session.Detail)
	assert.Equal(t, saved, wendaoSaveRow(t, player))
	assert.Zero(t, player.balance())
	for _, table := range []any{&model.GameRewardDay{}, &model.GameRewardIpDay{}, &model.GameCoinLog{}} {
		var rows int64
		require.NoError(t, player.env.db.Model(table).Count(&rows).Error)
		assert.Zero(t, rows, "%T", table)
	}
}

func TestWendaoRiftSettlementCrossesMidnight(t *testing.T) {
	env := newGameTestEnv(t, riftSettings())
	player := env.player(0, gameTestIpA)
	foundTestSect(t, player)
	before := time.Date(2024, 1, 1, 23, 59, 59, 0, time.Local)
	editWendao(t, player, func(save *wendao.Save) {
		rollWendaoDailyAt(save, before.Unix())
		save.AbyssLoot = wendao.LootDay{Day: "2024-01-01", Runs: wendao.AbyssLootRuns}
	})
	round := startWendaoEconomyRound(t, env, player, "rift")
	saved := wendaoSaveRow(t, player)
	crossMidnightOnSaveLock(t, env, before)
	response := player.send(http.MethodPost, round.path, round.request)
	require.Equal(t, http.StatusServiceUnavailable, response.Code, response.Body.String())
	assertRiftSettlementRolledBack(t, player, round, saved)

	result := round.settle(player)
	assert.EqualValues(t, round.crystals, result["detail"].(map[string]any)["crystals"])
	assert.Equal(t, result["detail"], round.settle(player)["detail"])
	save, err := loadWendaoSave(player.user.Id)
	require.NoError(t, err)
	assert.Equal(t, "2024-01-02", save.Sect.Daily.Day)
	assert.Equal(t, wendao.LootDay{Day: "2024-01-02", Runs: 1}, save.AbyssLoot)
	assert.Equal(t, round.crystals, save.Rift.Crystals)
	assert.Equal(t, 1, save.Rift.Runs)
	assert.Equal(t, 1.0, player.balance())
	ip := gameRewardIpKey(player.ip)
	yesterday, err := model.GetGameRewardProgress(player.user.Id, ip, riftGame, "2024-01-01")
	require.NoError(t, err)
	assert.Zero(t, yesterday)
	today, err := model.GetGameRewardProgress(player.user.Id, ip, riftGame, "2024-01-02")
	require.NoError(t, err)
	assert.Equal(t, 1, today.Plays)
	assert.Equal(t, 1, today.Rewards)
	assert.Equal(t, 1, today.IpRewards)
	assert.Equal(t, 1.0, coinsOf(t, today.Earned))
}

func TestWendaoRiftSettlementLootMatchesLockedSave(t *testing.T) {
	for _, tc := range []struct {
		name       string
		createHero bool
		capped     bool
	}{
		{"new storehouse", true, false},
		{"null becomes empty loot", true, true},
		{"daily limit reached", false, true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			env := newGameTestEnv(t, riftSettings())
			player := env.player(0, gameTestIpA)
			if !tc.createHero {
				foundTestSect(t, player)
			}
			round := startWendaoEconomyRound(t, env, player, "rift")
			// 预读已取到旧存档，结算事务尚未开始，此时让另一页面完成创角或用完材料次数。
			var changed model.GameSave
			triggered := false
			const callback = "rift-concurrent-save"
			require.NoError(t, env.db.Callback().Query().After("gorm:query").Register(callback, func(tx *gorm.DB) {
				if _, inTx := tx.Statement.ConnPool.(gorm.TxCommitter); inTx || triggered {
					return
				}
				if _, preview := tx.Statement.Dest.(*model.GameSave); !preview {
					return
				}
				triggered = true
				if tc.createHero {
					player.ok(http.MethodPost, "/api/game/wendao/hero/action", map[string]any{"action": "create", "class": "warrior"})
				}
				if tc.capped {
					editWendao(t, player, func(save *wendao.Save) {
						save.AbyssLoot = wendao.LootDay{Day: gameCenterDay(), Runs: wendao.AbyssLootRuns}
					})
				}
				changed = wendaoSaveRow(t, player)
			}))
			t.Cleanup(func() { require.NoError(t, env.db.Callback().Query().Remove(callback)) })
			response := player.send(http.MethodPost, round.path, round.request)
			require.Equal(t, http.StatusServiceUnavailable, response.Code, response.Body.String())
			require.Equal(t, player.user.Id, changed.UserId)
			assertRiftSettlementRolledBack(t, player, round, changed)

			before, err := wendao.ParseSave(changed.Data)
			require.NoError(t, err)
			require.NotNil(t, before.Sect)
			detail := round.settle(player)["detail"].(map[string]any)
			loot, ok := detail["loot"].(map[string]any)
			require.True(t, ok, "有库房时即使没获得材料也要返回对象")
			want := round.loot
			if tc.capped {
				want = wendao.Cost{}
				assert.Empty(t, loot)
			} else {
				assert.Equal(t, map[string]any{"stone": float64(want.Stone), "herb": float64(want.Herb), "ore": float64(want.Ore)}, loot)
			}
			assert.EqualValues(t, round.crystals, detail["crystals"])
			assert.Equal(t, detail, round.settle(player)["detail"])
			after, err := loadWendaoSave(player.user.Id)
			require.NoError(t, err)
			stock := before.Sect.Res
			stock.Stone += want.Stone
			stock.Herb += want.Herb
			stock.Ore += want.Ore
			assert.Equal(t, stock, after.Sect.Res)
			assert.Equal(t, before.Rift.Crystals+round.crystals, after.Rift.Crystals)
			assert.Equal(t, 1, after.Rift.Runs)
			assert.Equal(t, 1.0, player.balance())
		})
	}
}

// 九幽秘境零通房且未打怪直接挂机吃药或放弃时，不能累计有效时长去释放待发游戏币。
func TestRiftZeroPlayAbandonAndItemUseDoNotGrantPlaySeconds(t *testing.T) {
	env := newGameTestEnv(t, gameSetting(func(s *operation_setting.GameSetting) {
		s.Wendao = operation_setting.SkillRule{Enabled: true, DailyRewards: 1, MinSecondsPerCoin: 60, Tiers: []operation_setting.RewardTier{{Score: 1, Coins: 1}}}
	}))
	player := env.player(5, gameTestIpA)
	coin, err := model.WholeGameCoins(1)
	require.NoError(t, err)
	prior, err := model.CreateGameSession(player.user.Id, riftGame, 0, "")
	require.NoError(t, err)
	pending, err := model.FinishGameSession(prior, model.GameSettlement{
		Score: 1, Reward: coin, SecondsPerCoin: 60, DailyRewards: 1, Day: gameCenterDay(), Ip: gameRewardIpKey(gameTestIpA),
	})
	require.NoError(t, err)
	require.Equal(t, coin, pending.PendingReward)

	started := player.ok(http.MethodPost, riftBase+"/start", map[string]any{"class": "warrior"})["session"].(map[string]any)
	player.ok(http.MethodPost, riftBase+"/shop/buy", map[string]any{"item": doufa.ItemElixir, "count": 1})
	started["version"] = editRift(t, player.user.Id, func(run *doufa.Run) { run.HP = 10 })
	longAgo := common.GetTimestamp() - 10*model.GameActionGapSeconds
	require.NoError(t, env.db.Model(&model.GameSession{}).Where("id = ?", started["session_id"]).
		Updates(map[string]any{"created_at": longAgo, "played_at": longAgo}).Error)

	used := riftAct(player, started, map[string]any{"action": "item", "item": doufa.ItemElixir})
	stored, err := model.GetUserGameSession(player.user.Id, riftGame, jsonInt(t, used["session_id"]))
	require.NoError(t, err)
	assert.Zero(t, stored.PlaySeconds, "using a shop item must not add play_seconds")

	abandoned := riftAct(player, used, map[string]any{"action": "abandon"})
	result := abandoned["result"].(map[string]any)
	assert.EqualValues(t, 0, result["reward"])
	assert.EqualValues(t, 0, result["progress"].(map[string]any)["seconds_today"])
	assert.Equal(t, 4.8, player.balance(), "pending reward stays locked on 0-play abandon")
}

// 劫数挑战(0..3)与神秘祭坛奇遇：校验参数边界、敌人缩放、祭坛选项与不增加游戏币奖励的安全不变量。
func TestWendaoRiftTribulationAndAltar(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, riftSettings())
	player := env.player(0, gameTestIpA)
	message := func(key string) string { return i18n.Translate(i18n.LangEn, key) }

	abyss := player.ok(http.MethodGet, "/api/game/wendao", nil)["abyss"].(map[string]any)
	assert.Equal(t, float64(doufa.MaxTribulation), abyss["catalog"].(map[string]any)["max_tribulation"])
	assert.Equal(t, float64(0), abyss["meta"].(map[string]any)["best_tribulation"])

	assert.Equal(t, message(i18n.MsgInvalidParams), player.fails(http.MethodPost, riftBase+"/start", map[string]any{"class": "warrior", "tribulation": -1}))
	assert.Equal(t, message(i18n.MsgInvalidParams), player.fails(http.MethodPost, riftBase+"/start", map[string]any{"class": "warrior", "tribulation": doufa.MaxTribulation + 1}))

	started := player.ok(http.MethodPost, riftBase+"/start", map[string]any{"class": "warrior", "tribulation": 2})["session"].(map[string]any)
	assert.Equal(t, float64(2), started["tribulation"])
	assert.Equal(t, float64(2), started["run"].(map[string]any)["tribulation"])

	// Enter fight room at Floor 1, Tribulation 2 -> scale is HP 130 (+30%), Dmg 124 (+24%).
	entered := riftAct(player, started, map[string]any{"action": "enter", "choice": 0})
	scale := entered["run"].(map[string]any)["room"].(map[string]any)["setup"].(map[string]any)["scale"].(map[string]any)
	assert.Equal(t, float64(130), scale["hp"])
	assert.Equal(t, float64(124), scale["dmg"])

	// Exercise Mystery Altar room through /act.
	entered["version"] = editRift(t, player.user.Id, func(run *doufa.Run) {
		run.Room = nil
		run.HP = 1
		run.MP = 10
		run.Choices = []string{"altar"}
	})
	atAltar := riftAct(player, entered, map[string]any{"action": "enter", "choice": 0})
	offer := atAltar["run"].(map[string]any)["offer"].(map[string]any)
	assert.Equal(t, "altar", offer["kind"])
	assert.Equal(t, []any{doufa.AltarBloodPact, doufa.AltarSpiritSpring, doufa.AltarSoulForge}, offer["items"])
	// Blood pact must reject at 1 HP so it never kills the player.
	assert.Equal(t, message(i18n.MsgGameMoveInvalid), riftReject(player, atAltar, map[string]any{"action": "pick", "choice": 0}))

	// Spirit spring heals HP and MP cleanly.
	afterSpring := riftAct(player, atAltar, map[string]any{"action": "pick", "choice": 1})
	assert.Nil(t, afterSpring["run"].(map[string]any)["offer"])
	assert.Greater(t, afterSpring["run"].(map[string]any)["hp"].(float64), float64(1))
	assert.Greater(t, afterSpring["run"].(map[string]any)["mp"].(float64), float64(10))

	// Soul forge grants +1 retreat and +15 stones.
	afterSpring["version"] = editRift(t, player.user.Id, func(run *doufa.Run) {
		run.Choices = []string{"altar"}
	})
	atAltar2 := riftAct(player, afterSpring, map[string]any{"action": "enter", "choice": 0})
	afterForge := riftAct(player, atAltar2, map[string]any{"action": "pick", "choice": 2})
	assert.Equal(t, float64(doufa.BaseRetreats+1), afterForge["run"].(map[string]any)["retreats"])
	assert.Equal(t, float64(15), afterForge["run"].(map[string]any)["stones"])

	// Settle with 1 floor cleared at Tribulation 2: bonus crystals (+40%), BestTribulation = 2,
	// and EXACT same 1.0 GameCoin reward (tribulation never grants extra coins).
	afterForge["version"] = editRift(t, player.user.Id, func(run *doufa.Run) {
		run.Floor, run.Step, run.Cleared = 2, 2, 8
	})
	finished := riftAct(player, afterForge, map[string]any{"action": "abandon"})
	assert.Equal(t, model.GameSessionStatusFinished, finished["status"])
	result := finished["result"].(map[string]any)
	assert.Equal(t, float64(1), result["score"])
	assert.Equal(t, 1.0, player.balance(), "tribulation must never grant extra game coins")
	detail := result["detail"].(map[string]any)
	assert.Equal(t, float64(2), detail["tribulation"])
	assert.Equal(t, float64((2*8+12)*140/100), detail["crystals"])
	assert.Equal(t, float64(2), riftMeta(t, player)["best_tribulation"])
}

func TestWendaoRiftExcludesAwakenedBeast(t *testing.T) {
	require.NoError(t, i18n.Init())
	player := newGameTestEnv(t, riftSettings()).player(7, gameTestIpA)
	const heroPath = "/api/game/wendao/hero"
	const action = heroPath + "/action"
	player.ok(http.MethodPost, action, map[string]any{"action": "create", "class": "warrior"})
	editWendao(t, player, func(save *wendao.Save) {
		save.Sect.Res.Stone = 8100
		save.Sect.Rare = map[string]int{wendao.RareFruit: 1, wendao.RareLingzhi: 1, wendao.RareLotus: 2}
		save.Hero.Essence = 520
		save.Hero.Beasts = []*wendao.Beast{{Id: 1, Kind: wendao.BeastDeer, Level: 30, Stage: 2, Aptitude: 3}}
		save.Hero.BeastOut = 1
	})
	hero := player.ok(http.MethodGet, heroPath, nil)["hero"].(map[string]any)
	beast := hero["beasts"].([]any)[0].(map[string]any)
	assert.Equal(t, 0.0, beast["awaken"])
	assert.Equal(t, 3.0, beast["max_awaken"])
	assert.Equal(t, map[string]any{"stone": 1200.0, "essence": 80.0, "rare": wendao.RareFruit, "rare_n": 1.0}, beast["next_awaken_cost"])

	// 两页同时看到 0 重，第二页的请求不能再扣一次材料。
	first := map[string]any{"action": "awaken_beast", "beast": 1, "expected_awaken": 0, "request_id": "awaken-a"}
	player.ok(http.MethodPost, action, first)
	assert.Equal(t, true, player.ok(http.MethodPost, action, first)["replayed"])
	player.fails(http.MethodPost, action, map[string]any{"action": "awaken_beast", "beast": 1, "expected_awaken": 0, "request_id": "awaken-b"})
	for _, level := range []int{1, 2} {
		player.ok(http.MethodPost, action, map[string]any{"action": "awaken_beast", "beast": 1, "expected_awaken": level})
	}
	for _, id := range []string{"beast_awaken", "beast_awaken_max"} {
		player.ok(http.MethodPost, action, map[string]any{"action": "claim_achieve", "item": id})
	}
	assert.Equal(t, 7.0, player.balance())
	save, err := loadWendaoSave(player.user.Id)
	require.NoError(t, err)
	require.NotNil(t, save.Hero.ActiveBeastSetup())
	assert.Equal(t, 22, save.Hero.ActiveBeastSetup().Power)

	started := player.ok(http.MethodPost, riftBase+"/start", map[string]any{"class": "warrior"})["session"].(map[string]any)
	riftAct(player, started, map[string]any{"action": "enter", "choice": 0})
	room := riftRun(t, player.user.Id).Room
	require.NotNil(t, room)
	assert.Nil(t, room.Setup.Beast)
	assert.Equal(t, doufa.Mods{}, room.Setup.Mods)
}

func TestWendaoRiftSynergyViewAndSettlement(t *testing.T) {
	env := newGameTestEnv(t, riftSettings())
	player := env.player(5, gameTestIpA)
	started := player.ok(http.MethodPost, riftBase+"/start", map[string]any{"class": "warrior"})["session"].(map[string]any)
	require.Len(t, started["synergies"], 4)
	started["version"] = editRift(t, player.user.Id, func(run *doufa.Run) {
		run.Blessings = []string{"edge", "reach"}
	})
	entered := riftAct(player, started, map[string]any{"action": "enter", "choice": 0})
	synergies := entered["synergies"].([]any)
	require.Len(t, synergies, 4)
	assert.Equal(t, map[string]any{
		"tag": "sword", "count": float64(2), "tier": float64(1), "next_need": float64(1),
		"active_effects": map[string]any{"damage": float64(12)},
	}, synergies[0])
	assert.Equal(t, float64(32), entered["mods"].(map[string]any)["damage"])
	assert.Equal(t, 32, riftRun(t, player.user.Id).Room.Setup.Mods.Damage)
	assert.Equal(t, 5.0, player.balance(), "activating a synergy costs no coins")
	finished := riftAct(player, entered, map[string]any{"action": "abandon"})
	assert.Equal(t, synergies, finished["synergies"])
	assert.Equal(t, float64(0), finished["crystals"])
	assert.EqualValues(t, 0, finished["result"].(map[string]any)["reward"])
	retry := riftAct(player, entered, map[string]any{"action": "abandon"})
	assert.Equal(t, synergies, retry["synergies"])
	assert.Equal(t, 5.0, player.balance(), "the build and repeated settlement grant no extra coins")
}
