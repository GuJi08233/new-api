package controller

import (
	"errors"
	"net/http"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/doufa"
	"github.com/QuantumNous/new-api/pkg/dungeon"
	"github.com/QuantumNous/new-api/pkg/wendao"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

const duelBase = "/api/game/wendao/duel"

// duelHero 给玩家建一个主角(散修)，并让榜单排到今天。
func duelHero(t *testing.T, player *gamePlayer) {
	t.Helper()
	player.ok(http.MethodPost, "/api/game/wendao/hero/action", map[string]any{"action": "create", "class": dungeon.ClassWarrior})
	player.ok(http.MethodPost, "/api/game/wendao/sect/action", map[string]any{"action": "sync"})
	player.ok(http.MethodGet, duelBase+"/state", nil)
}

func duelClearBody(t *testing.T, player *gamePlayer, inputs string) map[string]any {
	t.Helper()
	save, err := loadWendaoSave(player.user.Id)
	require.NoError(t, err)
	require.NotNil(t, save.Duels.Active)
	return map[string]any{"inputs": inputs, "battle_token": save.Duels.Active.Token}
}

func giveUpCurrentDuel(t *testing.T, player *gamePlayer) map[string]any {
	t.Helper()
	active := player.ok(http.MethodGet, duelBase+"/state", nil)["book"].(map[string]any)["active"].(map[string]any)
	return player.ok(http.MethodPost, duelBase+"/giveup", map[string]any{"battle_token": active["token"]})
}

// failNextDuelSaveRead makes the first post-commit save read fail. A successful
// duel start must still answer from the save returned by its write transaction.
func failNextDuelSaveRead(t *testing.T, env *gameTestEnv) (func(), func()) {
	t.Helper()
	arm := false
	armed := false
	const updateCallback = "duel-test-arm-save-read"
	const queryCallback = "duel-test-fail-save-read"
	require.NoError(t, env.db.Callback().Update().After("gorm:update").Register(updateCallback, func(tx *gorm.DB) {
		if arm && tx.Statement.Schema != nil && tx.Statement.Schema.Name == "GameSave" {
			arm = false
			armed = true
		}
	}))
	require.NoError(t, env.db.Callback().Query().Before("gorm:query").Register(queryCallback, func(tx *gorm.DB) {
		if armed && tx.Statement.Schema != nil && tx.Statement.Schema.Name == "GameSave" {
			armed = false
			tx.AddError(errors.New("temporary save read failure"))
		}
	}))
	t.Cleanup(func() {
		_ = env.db.Callback().Update().Remove(updateCallback)
		_ = env.db.Callback().Query().Remove(queryCallback)
	})
	return func() { arm = true }, func() {
		arm = false
		armed = false
	}
}

func TestWendaoDuelStartsUseCommittedSaveAfterReadFailure(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	player := env.player(0, gameTestIpA)
	duelHero(t, player)
	failRead, clearReadFailure := failNextDuelSaveRead(t, env)
	failRead()
	started := player.ok(http.MethodPost, duelBase+"/start", map[string]any{
		"kind": wendao.DuelTrial, "id": "tianjian", "request_id": "start-read-failure",
	})
	assert.NotNil(t, started["duel"], "the committed transaction already contains the issued duel")

	clearReadFailure()
	giveUpCurrentDuel(t, player)
	target := env.player(0, gameTestIpB)
	duelHero(t, target)
	failRead()
	spar := player.ok(http.MethodPost, duelBase+"/spar", map[string]any{
		"target_user_id": target.user.Id, "request_id": "spar-read-failure",
	})
	assert.NotNil(t, spar["duel"], "spar must also answer from the committed save")
	clearReadFailure()
}

// rigDuel 把进行中的一场换成好打或必输的房间(站着攻击能打赢一只青泥怪，站着不动被四只青泥怪打倒)，并把发出时间往前挪，
// 免得提交得比真打快。返回对应的操作记录。
func rigDuel(t *testing.T, player *gamePlayer, win bool) string {
	t.Helper()
	editWendao(t, player, func(save *wendao.Save) {
		active := save.Duels.Active
		require.NotNil(t, active)
		active.Setup.Room = "glade"
		if active.Kind == wendao.DuelKindSpar {
			if win {
				active.Setup.Scale = doufa.FoeScale{HP: 50, Dmg: 50}
			}
		} else {
			active.Setup.Waves = [][]doufa.Group{{{Foe: "slime", N: 1}}}
			if !win {
				active.Setup.Waves = [][]doufa.Group{{{Foe: "slime", N: 4}}}
			}
			// 契约结算核对开战时的 foeScale，仅试炼沿用固定的基础倍率。
			if active.Kind == wendao.DuelTrial {
				active.Setup.Scale = doufa.FoeScale{HP: 100, Dmg: 100}
			}
		}
		active.Seed = 1
		active.Issued -= 3600
	})
	save, err := loadWendaoSave(player.user.Id)
	require.NoError(t, err)
	fight, err := doufa.New(save.Duels.Active.Seed, save.Duels.Active.Setup)
	require.NoError(t, err)
	input := doufa.Pack(-1, -1, 0)
	if win {
		input = doufa.Pack(-1, -1, doufa.BtnAttack)
	}
	var inputs []int
	for !fight.Over {
		inputs = append(inputs, input)
		fight.Step(input)
	}
	require.Equal(t, win, fight.Won, "rigged duel must reach expected outcome")
	return doufa.EncodeInputs(inputs)
}

// joinThroughTrial 拜入 sect：接下入门试炼，换成好打的房间，交上记录。返回提交的回应。
func joinThroughTrial(t *testing.T, player *gamePlayer, sect string) map[string]any {
	t.Helper()
	player.ok(http.MethodPost, duelBase+"/start", map[string]any{"kind": wendao.DuelTrial, "id": sect})
	res := player.ok(http.MethodPost, duelBase+"/clear", duelClearBody(t, player, rigDuel(t, player, true)))
	require.Equal(t, true, res["won"], "entry trial must be won before joining sect")
	return res
}

// bounty 返回今天榜上第 i 张悬赏，并把它挪到第一个地域(新主角只够得着那里)。
func bountyAt(t *testing.T, player *gamePlayer, i int) string {
	t.Helper()
	var id string
	editWendao(t, player, func(save *wendao.Save) {
		save.Duels.Bounties[i].Region = 0
		id = save.Duels.Bounties[i].Id
	})
	return id
}

func TestDuelStartRejectsStaleBoard(t *testing.T) {
	require.NoError(t, i18n.Init())
	for _, tc := range []struct{ kind, id, list string }{
		{wendao.DuelBounty, "b1", "bounties"},
		{wendao.DuelTask, "t1", "tasks"},
	} {
		t.Run(tc.kind, func(t *testing.T) {
			env := newGameTestEnv(t, sectSettings())
			player := env.player(0, gameTestIpA)
			duelHero(t, player)
			if tc.kind == wendao.DuelTask {
				joinThroughTrial(t, player, "tianjian")
			}
			yesterday := model.GameCenterDay(time.Now().AddDate(0, 0, -1))
			editWendao(t, player, func(save *wendao.Save) {
				save.Duels.Day = yesterday
			})

			const requestID = "board-start"
			start := map[string]any{"kind": tc.kind, "id": tc.id, "day": yesterday, "request_id": requestID}
			refresh := i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoBoardChanged)
			assert.Equal(t, refresh, player.fails(http.MethodPost, duelBase+"/start", start))
			delete(start, "day")
			assert.Equal(t, refresh, player.fails(http.MethodPost, duelBase+"/start", start))
			save, err := loadWendaoSave(player.user.Id)
			require.NoError(t, err)
			assert.Nil(t, save.Receipt(requestID))
			book := player.ok(http.MethodGet, duelBase+"/state", nil)["book"].(map[string]any)
			require.Equal(t, gameCenterDay(), book["day"])
			assert.Nil(t, book["active"])
			assert.Equal(t, float64(2), book[tc.list].([]any)[0].(map[string]any)["tries"])

			start["day"] = book["day"]
			for _, replay := range []bool{false, true} {
				res := player.ok(http.MethodPost, duelBase+"/start", start)
				assert.Equal(t, replay, res["replayed"] == true)
				assert.NotNil(t, res["duel"])
				book := res["book"].(map[string]any)
				assert.Equal(t, float64(1), book[tc.list].([]any)[0].(map[string]any)["tries"])
			}
			start["day"] = yesterday
			assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoRequestReused), player.fails(http.MethodPost, duelBase+"/start", start))
		})
	}
}

// 入门试炼：接下的回应里有种子与开局，读取状态拿不到；打赢才拜入宗门；记录对不上或交得太快拒绝；没打完的一场只能放弃，
// 放弃不退次数；每个宗门每天五次。
func TestWendaoDuelEntryTrialDecidesJoining(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	player := env.player(0, gameTestIpA)
	message := func(key string) string { return i18n.Translate(i18n.LangEn, key) }
	player.fails(http.MethodPost, duelBase+"/start", map[string]any{"kind": wendao.DuelTrial, "id": "jingang"})
	duelHero(t, player)

	started := player.ok(http.MethodPost, duelBase+"/start", map[string]any{"kind": wendao.DuelTrial, "id": "jingang"})
	duel := started["duel"].(map[string]any)
	assert.NotZero(t, duel["seed"], "the answer to starting carries the fight")
	assert.NotNil(t, duel["setup"])
	require.NotEmpty(t, duel["token"])
	expectedActive := map[string]any{"kind": "trial", "id": "jingang", "token": duel["token"]}
	assert.Equal(t, expectedActive, started["book"].(map[string]any)["active"])
	assert.Equal(t, float64(1), started["book"].(map[string]any)["trials"].(map[string]any)["jingang"])

	// 读取状态只知道有这么一场，没有种子；另一个页面不能再开一场。
	state := player.ok(http.MethodGet, duelBase+"/state", nil)
	assert.Equal(t, expectedActive, state["book"].(map[string]any)["active"])
	assert.NotContains(t, state["book"].(map[string]any)["active"], "seed")
	player.fails(http.MethodPost, duelBase+"/start", map[string]any{"kind": wendao.DuelTrial, "id": "taixu"})

	// 刚发出就交几百帧记录，比真打快太多；没打完的记录也不行。
	save, err := loadWendaoSave(player.user.Id)
	require.NoError(t, err)
	editWendao(t, player, func(save *wendao.Save) {
		save.Duels.Active.Setup.Room, save.Duels.Active.Setup.Waves = "glade", [][]doufa.Group{{{Foe: "slime", N: 1}}}
		save.Duels.Active.Issued = common.GetTimestamp()
	})
	save, err = loadWendaoSave(player.user.Id)
	require.NoError(t, err)
	fight, err := doufa.New(save.Duels.Active.Seed, save.Duels.Active.Setup)
	require.NoError(t, err)
	var inputs []int
	for !fight.Over {
		inputs = append(inputs, doufa.Pack(-1, -1, doufa.BtnAttack))
		fight.Step(inputs[len(inputs)-1])
	}
	assert.Equal(t, message(i18n.MsgGameReplayInvalid), player.fails(http.MethodPost, duelBase+"/clear", duelClearBody(t, player, doufa.EncodeInputs(inputs))))
	assert.Equal(t, message(i18n.MsgGameReplayInvalid), player.fails(http.MethodPost, duelBase+"/clear", duelClearBody(t, player, doufa.EncodeInputs(inputs[:10]))))
	assert.Equal(t, message(i18n.MsgGameReplayInvalid), player.fails(http.MethodPost, duelBase+"/clear", duelClearBody(t, player, "%%%")))

	// 打输了不拜入，这一场结束、次数用掉。
	lost := player.ok(http.MethodPost, duelBase+"/clear", duelClearBody(t, player, rigDuel(t, player, false)))
	assert.Equal(t, false, lost["won"])
	assert.Equal(t, "loose", lost["standing"].(map[string]any)["identity"])
	assert.Nil(t, lost["book"].(map[string]any)["active"])
	assert.Equal(t, float64(1), lost["book"].(map[string]any)["trials"].(map[string]any)["jingang"])
	assert.Equal(t, message(i18n.MsgGameSectUnavailable), player.fails(http.MethodPost, duelBase+"/clear", map[string]any{"inputs": "AA", "battle_token": duel["token"]}), "nothing in progress")

	// 放弃：一次也不退。
	player.ok(http.MethodPost, duelBase+"/start", map[string]any{"kind": wendao.DuelTrial, "id": "jingang"})
	gave := giveUpCurrentDuel(t, player)
	assert.Nil(t, gave["book"].(map[string]any)["active"])
	assert.Equal(t, float64(2), gave["book"].(map[string]any)["trials"].(map[string]any)["jingang"])

	won := joinThroughTrial(t, player, "jingang")
	assert.Equal(t, true, won["won"])
	assert.Equal(t, "disciple", won["standing"].(map[string]any)["identity"])
	assert.Equal(t, "jingang", won["standing"].(map[string]any)["path"].(map[string]any)["sect"])
	player.fails(http.MethodPost, duelBase+"/start", map[string]any{"kind": wendao.DuelTrial, "id": "taixu"})
}

// 悬赏：打赢给资源、这张算完成；输了或放弃都用掉一次挑战，每张两次；清算的请求带着编号重发不会发第二遍奖励。
func TestWendaoDuelBountyPaysOnce(t *testing.T) {
	env := newGameTestEnv(t, sectSettings())
	player := env.player(0, gameTestIpA)
	duelHero(t, player)
	id := bountyAt(t, player, 0)
	book := player.ok(http.MethodGet, duelBase+"/state", nil)["book"].(map[string]any)
	reward := book["bounties"].([]any)[0].(map[string]any)["reward"].(map[string]any)["stone"].(float64)
	assert.Equal(t, []any{true, false, false, false, false, false}, book["open"])
	stone := player.ok(http.MethodPost, "/api/game/wendao/sect/action", map[string]any{"action": "sync"})["sect"].(map[string]any)["res"].(map[string]any)["stone"].(float64)

	start := map[string]any{"kind": wendao.DuelBounty, "id": id, "day": book["day"], "request_id": "start-1"}
	player.ok(http.MethodPost, duelBase+"/start", start)
	again := player.ok(http.MethodPost, duelBase+"/start", start)
	assert.Equal(t, true, again["replayed"])
	assert.NotNil(t, again["duel"], "a start whose answer was lost gets the fight again, without spending another try")
	assert.Equal(t, float64(wendao.ContractTries-1), again["book"].(map[string]any)["bounties"].([]any)[0].(map[string]any)["tries"])

	lost := player.ok(http.MethodPost, duelBase+"/clear", duelClearBody(t, player, rigDuel(t, player, false)))
	assert.Equal(t, false, lost["won"])
	player.ok(http.MethodPost, duelBase+"/start", map[string]any{"kind": wendao.DuelBounty, "id": id, "day": book["day"]})
	clear := duelClearBody(t, player, rigDuel(t, player, true))
	clear["request_id"] = "clear-1"
	won := player.ok(http.MethodPost, duelBase+"/clear", clear)
	assert.Equal(t, true, won["won"])
	assert.Equal(t, stone+reward, won["sect"].(map[string]any)["res"].(map[string]any)["stone"])
	assert.Equal(t, true, won["book"].(map[string]any)["bounties"].([]any)[0].(map[string]any)["done"])

	retried := player.ok(http.MethodPost, duelBase+"/clear", clear)
	assert.Equal(t, true, retried["replayed"])
	for _, key := range []string{"won", "kills", "ticks", "events"} {
		assert.Equal(t, won[key], retried[key], "retry preserves %s", key)
	}
	assert.Equal(t, stone+reward, retried["sect"].(map[string]any)["res"].(map[string]any)["stone"], "a retried submission pays once")
	player.fails(http.MethodPost, duelBase+"/start", map[string]any{"kind": wendao.DuelBounty, "id": id, "day": book["day"]})
	player.fails(http.MethodPost, duelBase+"/start", map[string]any{"kind": wendao.DuelBounty, "id": "b9", "day": book["day"]})
	player.fails(http.MethodPost, duelBase+"/start", map[string]any{"kind": wendao.DuelTask, "id": "t1", "day": book["day"]})
}

// 宗门任务：宗门弟子才有，打赢记贡献并给一点灵石；贡献够了自动晋升。
func TestWendaoDuelTaskGivesMerit(t *testing.T) {
	env := newGameTestEnv(t, sectSettings())
	player := env.player(0, gameTestIpA)
	duelHero(t, player)
	assert.Empty(t, player.ok(http.MethodGet, duelBase+"/state", nil)["book"].(map[string]any)["tasks"], "a rogue cultivator has no sect tasks")
	joinThroughTrial(t, player, "tianjian")

	var merit int
	editWendao(t, player, func(save *wendao.Save) {
		save.Duels.Tasks[0].Region = 0
		merit = save.Duels.Tasks[0].Merit
	})
	book := player.ok(http.MethodGet, duelBase+"/state", nil)["book"].(map[string]any)
	require.Len(t, book["tasks"], wendao.TaskSlots)
	player.ok(http.MethodPost, duelBase+"/start", map[string]any{"kind": wendao.DuelTask, "id": "t1", "day": book["day"]})
	won := player.ok(http.MethodPost, duelBase+"/clear", duelClearBody(t, player, rigDuel(t, player, true)))
	assert.Equal(t, float64(merit), won["standing"].(map[string]any)["path"].(map[string]any)["merit"])
	assert.Contains(t, won["events"], map[string]any{"k": "path_merit", "n": float64(merit)})
}

// 藏经阁换来的法宝与法术：用贡献在宝库里换(身份不够、已经有的不行)，配置出战要手上有的；配置以后契约开局用它，法术写进开局。
func TestWendaoDuelUsesTheLoadoutBoughtInTheLibrary(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	player := env.player(0, gameTestIpA)
	duelHero(t, player)
	player.fails(http.MethodPost, duelBase+"/arms", map[string]any{"weapons": []string{"sword"}, "skill": "nova"})
	joinThroughTrial(t, player, "taixu")
	editWendao(t, player, func(save *wendao.Save) {
		save.Hero.Path.Merit, save.Hero.Path.Earned = 1000, 1000
		save.Hero.Path.Rank = wendao.RankHeir
	})

	path := "/api/game/wendao/sect/path"
	player.fails(http.MethodPost, path, map[string]any{"action": "exchange", "goods": "arm_spear"}) // 太虚观没有
	bought := player.ok(http.MethodPost, path, map[string]any{"action": "exchange", "goods": "skill_nova"})
	assert.Equal(t, 520.0, bought["standing"].(map[string]any)["path"].(map[string]any)["merit"])
	player.ok(http.MethodPost, path, map[string]any{"action": "exchange", "goods": "arm_thunder"})
	player.fails(http.MethodPost, path, map[string]any{"action": "exchange", "goods": "arm_thunder"})

	arms := player.ok(http.MethodGet, duelBase+"/state", nil)["book"].(map[string]any)["arms"].(map[string]any)
	assert.Equal(t, []any{"sword", "talisman", "thunder"}, arms["weapons"])
	assert.Equal(t, []any{"quake", "nova"}, arms["skills"])
	player.fails(http.MethodPost, duelBase+"/arms", map[string]any{"weapons": []string{"spear"}, "skill": "nova"})
	equipped := player.ok(http.MethodPost, duelBase+"/arms", map[string]any{"weapons": []string{"thunder", "sword"}, "skill": "nova"})
	assert.Equal(t, map[string]any{"weapons": []any{"thunder", "sword"}, "skill": "nova"}, equipped["book"].(map[string]any)["arms"].(map[string]any)["loadout"])

	id := bountyAt(t, player, 0)
	started := player.ok(http.MethodPost, duelBase+"/start", map[string]any{"kind": wendao.DuelBounty, "id": id, "day": gameCenterDay()})
	setup := started["duel"].(map[string]any)["setup"].(map[string]any)
	assert.Equal(t, []any{"thunder", "sword"}, setup["weapons"])
	assert.Equal(t, "nova", setup["skill"])
	won := player.ok(http.MethodPost, duelBase+"/clear", duelClearBody(t, player, rigDuel(t, player, true)))
	assert.Equal(t, true, won["won"])
}

func TestWendaoDuelStaleRequestsKeepLaterAttempt(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	player := env.player(0, gameTestIpA)
	duelHero(t, player)
	start := map[string]any{"kind": wendao.DuelTrial, "id": "tianjian", "request_id": "first-start"}
	first := player.ok(http.MethodPost, duelBase+"/start", start)["duel"].(map[string]any)
	giveUp := map[string]any{"battle_token": first["token"], "request_id": "first-giveup"}
	player.ok(http.MethodPost, duelBase+"/giveup", giveUp)
	second := player.ok(http.MethodPost, duelBase+"/start", map[string]any{"kind": wendao.DuelTrial, "id": "tianjian", "request_id": "second-start"})
	active := second["book"].(map[string]any)["active"]
	assert.NotEqual(t, first["token"], second["duel"].(map[string]any)["token"])

	// 重发第一次开局不能拿到同一契约的第二次种子；第一次放弃的收据也不能再放弃第二次。
	oldStart := player.ok(http.MethodPost, duelBase+"/start", start)
	assert.NotContains(t, oldStart, "duel")
	oldGiveUp := player.ok(http.MethodPost, duelBase+"/giveup", giveUp)
	assert.Equal(t, true, oldGiveUp["replayed"])
	assert.Equal(t, active, oldGiveUp["book"].(map[string]any)["active"])
	player.fails(http.MethodPost, duelBase+"/giveup", map[string]any{"battle_token": first["token"], "request_id": "stale-page-giveup"})
	player.fails(http.MethodPost, duelBase+"/giveup", map[string]any{"request_id": "unbound-giveup"})
	player.fails(http.MethodPost, duelBase+"/clear", map[string]any{"battle_token": first["token"], "inputs": "AA", "request_id": "stale-page-clear"})
	state := player.ok(http.MethodGet, duelBase+"/state", nil)["book"].(map[string]any)
	assert.Equal(t, active, state["active"])
	assert.Equal(t, float64(2), state["trials"].(map[string]any)["tianjian"])
}

func TestWendaoDuelClearRetryKeepsResultAfterNextFight(t *testing.T) {
	for _, win := range []bool{false, true} {
		t.Run(map[bool]string{false: "defeat", true: "victory"}[win], func(t *testing.T) {
			env := newGameTestEnv(t, sectSettings())
			player := env.player(0, gameTestIpA)
			duelHero(t, player)
			firstId, nextId := bountyAt(t, player, 0), bountyAt(t, player, 1)
			player.ok(http.MethodPost, duelBase+"/start", map[string]any{"kind": wendao.DuelBounty, "id": firstId, "day": gameCenterDay()})
			request := duelClearBody(t, player, rigDuel(t, player, win))
			request["request_id"] = "lost-clear-answer"
			settled := player.ok(http.MethodPost, duelBase+"/clear", request)
			require.Equal(t, win, settled["won"])
			require.NotZero(t, settled["ticks"])

			next := player.ok(http.MethodPost, duelBase+"/start", map[string]any{"kind": wendao.DuelBounty, "id": nextId, "day": gameCenterDay()})
			retry := player.ok(http.MethodPost, duelBase+"/clear", request)
			assert.Equal(t, true, retry["replayed"])
			for _, key := range []string{"won", "ticks", "kills", "events"} {
				assert.Equal(t, settled[key], retry[key], "the original %s survives a new fight", key)
			}
			assert.Equal(t, settled["sect"].(map[string]any)["res"], retry["sect"].(map[string]any)["res"], "retry cannot issue resources twice")
			assert.Equal(t, next["book"].(map[string]any)["active"], retry["book"].(map[string]any)["active"])
			request["battle_token"] = next["duel"].(map[string]any)["token"]
			player.fails(http.MethodPost, duelBase+"/clear", request)
		})
	}
}

func TestWendaoLegacyDuelCanBeAbandonedAfterRefresh(t *testing.T) {
	env := newGameTestEnv(t, sectSettings())
	player := env.player(0, gameTestIpA)
	duelHero(t, player)
	player.ok(http.MethodPost, duelBase+"/start", map[string]any{"kind": wendao.DuelTrial, "id": "tianjian"})
	editWendao(t, player, func(save *wendao.Save) { save.Duels.Active.Token = "" })
	first := player.ok(http.MethodGet, duelBase+"/state", nil)["book"].(map[string]any)["active"]
	second := player.ok(http.MethodGet, duelBase+"/state", nil)["book"].(map[string]any)["active"]
	assert.Equal(t, first, second, "an old save has a stable battle identity before any write")
	require.NotEmpty(t, first.(map[string]any)["token"])
	gaveUp := giveUpCurrentDuel(t, player)
	assert.Nil(t, gaveUp["book"].(map[string]any)["active"])
	assert.Equal(t, float64(1), gaveUp["book"].(map[string]any)["trials"].(map[string]any)["tianjian"])
}

// 异步道友镜像切磋：不能切磋自己或未建主角的玩家；发起返回 1 波 mirror_cultivator，走同一套 clear / giveup 重放核对；
// 每日首 3 胜发灵石(120 + 目标境界*40)、声望 15 与器魂 15（零游戏币），第 4 胜起为无奖友谊切磋。
func TestWendaoDuelMirrorSparFlow(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	alice := env.player(0, gameTestIpA)
	bob := env.player(0, gameTestIpB)
	noHero := env.player(0, gameTestIpA)
	duelHero(t, alice)
	duelHero(t, bob)
	editWendao(t, bob, func(save *wendao.Save) {
		save.Hero.Realm = 2
		save.Hero.Layer = 5
	})

	alice.fails(http.MethodPost, duelBase+"/spar", map[string]any{"target_user_id": alice.user.Id})
	alice.fails(http.MethodPost, duelBase+"/spar", map[string]any{"target_user_id": noHero.user.Id})

	startReq := map[string]any{"target_user_id": bob.user.Id, "request_id": "spar-start-1"}
	started := alice.ok(http.MethodPost, duelBase+"/spar", startReq)
	duel := started["duel"].(map[string]any)
	assert.Equal(t, wendao.DuelKindSpar, duel["kind"])
	waves := duel["setup"].(map[string]any)["waves"].([]any)
	require.Len(t, waves, 1)
	assert.Equal(t, wendao.SparFoeId, waves[0].([]any)[0].(map[string]any)["foe"])

	// 同 request_id 重发返回原开局且不重开。
	replayed := alice.ok(http.MethodPost, duelBase+"/spar", startReq)
	assert.Equal(t, true, replayed["replayed"])
	assert.Equal(t, duel["token"], replayed["duel"].(map[string]any)["token"])

	// 放弃切磋正常结束。
	gaveUp := giveUpCurrentDuel(t, alice)
	assert.Nil(t, gaveUp["book"].(map[string]any)["active"])

	beforeSave, err := loadWendaoSave(alice.user.Id)
	require.NoError(t, err)
	beforeStone := beforeSave.Sect.Res.Stone
	beforeRep := beforeSave.Sect.Res.Rep
	beforeEssence := beforeSave.Hero.Essence

	// 连续打赢 3 场有奖切磋，再打第 4 场无奖友谊切磋。
	for i := 1; i <= 4; i++ {
		alice.ok(http.MethodPost, duelBase+"/spar", map[string]any{"target_user_id": bob.user.Id})
		won := alice.ok(http.MethodPost, duelBase+"/clear", duelClearBody(t, alice, rigDuel(t, alice, true)))
		assert.Equal(t, true, won["won"])
		expectedWins := min(i, wendao.SparDailyRewardWins)
		assert.Equal(t, float64(expectedWins), won["book"].(map[string]any)["spar_wins"])
		if i <= wendao.SparDailyRewardWins {
			assert.Contains(t, won["events"], map[string]any{"k": "essence", "n": float64(wendao.SparRewardEssence)})
		} else {
			assert.Equal(t, []any{map[string]any{"k": "duel_won", "s": wendao.DuelKindSpar}}, won["events"])
		}
	}
	afterSave, err := loadWendaoSave(alice.user.Id)
	require.NoError(t, err)
	assert.Equal(t, beforeStone+3*(120+2*40), afterSave.Sect.Res.Stone)
	assert.Equal(t, beforeRep+3*wendao.SparRewardRep, afterSave.Sect.Res.Rep)
	assert.Equal(t, beforeEssence+3*wendao.SparRewardEssence, afterSave.Hero.Essence)
	assert.Equal(t, 0.0, alice.balance(), "mirror sparring never pays game coins")
}

func TestWendaoSparHetiSnapshot(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	alice := env.player(0, gameTestIpA)
	bob := env.player(0, gameTestIpB)
	duelHero(t, alice)
	duelHero(t, bob)
	editWendao(t, bob, func(save *wendao.Save) { save.Hero.Realm = 6 })

	req := map[string]any{"target_user_id": bob.user.Id, "request_id": "spar-heti"}
	started := alice.ok(http.MethodPost, duelBase+"/spar", req)
	duel := started["duel"].(map[string]any)
	assert.Equal(t, float64(6), duel["target_realm"])
	require.NotEmpty(t, duel["token"])

	// 对方境界变化后，重发同一请求仍返回起局时的快照。
	editWendao(t, bob, func(save *wendao.Save) { save.Hero.Realm = 5 })
	replayed := alice.ok(http.MethodPost, duelBase+"/spar", req)
	assert.Equal(t, true, replayed["replayed"])
	snapshot := replayed["duel"].(map[string]any)
	assert.Equal(t, duel["token"], snapshot["token"])
	assert.Equal(t, float64(6), snapshot["target_realm"])
}
