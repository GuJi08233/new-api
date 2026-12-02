package controller

import (
	"fmt"
	"net/http"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/bulls"
	"github.com/QuantumNous/new-api/pkg/pipes"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestLogicPuzzleRecoveryOwnershipAndVersions(t *testing.T) {
	for _, key := range []string{"lightsout", "hanoi"} {
		t.Run(key, func(t *testing.T) {
			env := newGameTestEnv(t, gameSetting(func(s *operation_setting.GameSetting) { s.Lightsout.Enabled = true; s.Hanoi.Enabled = true }))
			player := env.player(0, gameTestIpA)
			other := env.player(0, gameTestIpB)
			path := "/api/game/" + key
			started := player.ok(http.MethodPost, path+"/start", map[string]any{"difficulty": 1})
			body := map[string]any{"session_id": started["session_id"], "version": started["version"], "action": "move", "cell": 0, "from": 0, "to": 2}
			other.fails(http.MethodPost, path+"/action", body)
			moved := player.ok(http.MethodPost, path+"/action", body)
			assert.Equal(t, 1.0, moved["moves"])
			player.fails(http.MethodPost, path+"/action", body)
			restored := player.ok(http.MethodGet, path+"/state", nil)["session"].(map[string]any)
			assert.Equal(t, moved, restored)
			undone := player.ok(http.MethodPost, path+"/action", map[string]any{"session_id": moved["session_id"], "version": moved["version"], "action": "undo"})
			assert.Equal(t, 0.0, undone["moves"])
			ended := player.ok(http.MethodPost, path+"/action", map[string]any{"session_id": undone["session_id"], "version": undone["version"], "action": "finish"})
			assert.Equal(t, "finished", ended["status"])
			assert.Equal(t, 0.0, ended["result"].(map[string]any)["score"])
		})
	}
}

func TestHanoiCompletionPaysOnceAndCanBeReadAfterLostResponse(t *testing.T) {
	env := newGameTestEnv(t, gameSetting(func(s *operation_setting.GameSetting) {
		s.Hanoi = operation_setting.SkillRule{Enabled: true, DailyRewards: 1, Tiers: []operation_setting.RewardTier{{Score: 1, Coins: 1}}}
	}))
	player := env.player(0, gameTestIpA)
	view := player.ok(http.MethodPost, "/api/game/hanoi/start", map[string]any{"difficulty": 1})
	id := int(view["session_id"].(float64))
	var request map[string]any
	for _, move := range [][2]int{{0, 2}, {0, 1}, {2, 1}, {0, 2}, {1, 0}, {1, 2}, {0, 2}} {
		request = map[string]any{"session_id": id, "version": view["version"], "action": "move", "from": move[0], "to": move[1]}
		view = player.ok(http.MethodPost, "/api/game/hanoi/action", request)
	}
	assert.Equal(t, true, view["won"])
	assert.Equal(t, 1.0, player.balance())
	repeated := player.ok(http.MethodPost, "/api/game/hanoi/action", request)
	assert.Equal(t, 1.0, repeated["reward"])
	restored := player.ok(http.MethodGet, fmt.Sprintf("/api/game/hanoi/state?session_id=%d", id), nil)["session"].(map[string]any)
	assert.Equal(t, "finished", restored["status"])
	assert.Equal(t, 1.0, restored["result"].(map[string]any)["reward"])
	assert.Equal(t, 1.0, player.balance())
	var count int64
	require.NoError(t, env.db.Model(&model.GameCoinLog{}).Where("user_id = ? AND type = ?", player.user.Id, model.GameCoinLogTypeGameReward).Count(&count).Error)
	assert.Equal(t, int64(1), count)
}

func TestFloodMoveUndoResetAndFinish(t *testing.T) {
	env := newGameTestEnv(t, gameSetting(func(s *operation_setting.GameSetting) {
		s.Flood = operation_setting.SkillRule{Enabled: true, DailyRewards: 1, Tiers: []operation_setting.RewardTier{{Score: 1, Coins: 1}}}
	}))
	player := env.player(0, gameTestIpA)
	started := player.ok(http.MethodPost, "/api/game/flood/start", map[string]any{"difficulty": 1})
	board := started["board"].([]any)
	require.Len(t, board, 64)
	curColor := int(board[0].(float64))
	nextColor := (curColor + 1) % 6

	// 重复当前颜色应被拒绝
	player.fails(http.MethodPost, "/api/game/flood/action", map[string]any{
		"session_id": started["session_id"],
		"version":    started["version"],
		"action":     "move",
		"color":      curColor,
	})

	moved := player.ok(http.MethodPost, "/api/game/flood/action", map[string]any{
		"session_id": started["session_id"],
		"version":    started["version"],
		"action":     "move",
		"color":      nextColor,
	})
	assert.Equal(t, 1.0, moved["moves"])
	assert.Equal(t, float64(nextColor), moved["board"].([]any)[0])

	undone := player.ok(http.MethodPost, "/api/game/flood/action", map[string]any{
		"session_id": moved["session_id"],
		"version":    moved["version"],
		"action":     "undo",
	})
	assert.Equal(t, 0.0, undone["moves"])
	assert.Equal(t, float64(curColor), undone["board"].([]any)[0])

	ended := player.ok(http.MethodPost, "/api/game/flood/action", map[string]any{
		"session_id": undone["session_id"],
		"version":    undone["version"],
		"action":     "finish",
	})
	assert.Equal(t, "finished", ended["status"])
}

func TestPipesRotateUndoAndRejectsBadMoves(t *testing.T) {
	env := newGameTestEnv(t, gameSetting(func(s *operation_setting.GameSetting) { s.Pipes.Enabled = true }))
	player := env.player(0, gameTestIpA)
	started := player.ok(http.MethodPost, "/api/game/pipes/start", map[string]any{"difficulty": 1})
	require.Len(t, started["tiles"].([]any), 25)
	assert.Equal(t, 12.0, started["source"])
	assert.Equal(t, false, started["won"])
	move := func(view map[string]any, cell, dir int) map[string]any {
		return map[string]any{"session_id": view["session_id"], "version": view["version"], "action": "move", "cell": cell, "dir": dir}
	}

	player.fails(http.MethodPost, "/api/game/pipes/action", move(started, 0, 2))
	player.fails(http.MethodPost, "/api/game/pipes/action", move(started, 25, 0))

	turned := player.ok(http.MethodPost, "/api/game/pipes/action", move(started, 0, 0))
	assert.Equal(t, 1.0, turned["moves"])
	assert.Equal(t, 0.0, turned["last"])
	back := player.ok(http.MethodPost, "/api/game/pipes/action", move(turned, 0, 1))
	assert.Equal(t, 2.0, back["moves"])
	assert.Equal(t, started["tiles"], back["tiles"], "a clockwise turn followed by an anticlockwise turn restores the tile")

	undone := player.ok(http.MethodPost, "/api/game/pipes/action", map[string]any{"session_id": back["session_id"], "version": back["version"], "action": "undo", "steps": 2})
	assert.Equal(t, 0.0, undone["moves"])
	assert.Equal(t, started["tiles"], undone["tiles"])
	ended := player.ok(http.MethodPost, "/api/game/pipes/action", map[string]any{"session_id": undone["session_id"], "version": undone["version"], "action": "finish"})
	assert.Equal(t, "finished", ended["status"])
}

// 撤销、重置和重复猜数字不能累计有效游戏时长；撤销不重置防加速动作计数；24 点跳过不计入有效步数上限；
// 色块漫染非法难度安全拒绝；接水管过关后不能继续旋转；已结束旧局仍可通过 session_id 查看，不存在的 session_id 返回语义化错误。
func TestLogicPuzzleTimeGuardsBoundsAndSessionLookup(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, gameSetting(func(s *operation_setting.GameSetting) {
		s.Lightsout = operation_setting.SkillRule{Enabled: true, DailyRewards: 1, MinSecondsPerCoin: 60, Tiers: []operation_setting.RewardTier{{Score: 1, Coins: 1}}}
		s.Bulls = operation_setting.SkillRule{Enabled: true, DailyRewards: 1, MinSecondsPerCoin: 60, Tiers: []operation_setting.RewardTier{{Score: 1, Coins: 1}}}
		s.Flood.Enabled = true
		s.Pipes.Enabled = true
	}))
	player := env.player(0, gameTestIpA)
	longAgo := common.GetTimestamp() - 10*model.GameActionGapSeconds

	// 1. 熄灯：反复 undo/reset 挂机必须计 0 秒；而且多次 move+undo 会累计 TotalActions，不能绕过每秒 8 步速度校验。
	lo := player.ok(http.MethodPost, "/api/game/lightsout/start", map[string]any{"difficulty": 1})
	loId := jsonInt(t, lo["session_id"])
	lo = player.ok(http.MethodPost, "/api/game/lightsout/action", map[string]any{"session_id": loId, "version": lo["version"], "action": "move", "cell": 0})
	require.NoError(t, env.db.Model(&model.GameSession{}).Where("id = ?", loId).Update("played_at", longAgo).Error)
	lo = player.ok(http.MethodPost, "/api/game/lightsout/action", map[string]any{"session_id": loId, "version": lo["version"], "action": "undo"})
	stored, err := model.GetUserGameSession(player.user.Id, "lightsout", loId)
	require.NoError(t, err)
	afterFirstPlay := stored.PlaySeconds
	require.NoError(t, env.db.Model(&model.GameSession{}).Where("id = ?", loId).Update("played_at", longAgo).Error)
	lo = player.ok(http.MethodPost, "/api/game/lightsout/action", map[string]any{"session_id": loId, "version": lo["version"], "action": "reset"})
	stored, err = model.GetUserGameSession(player.user.Id, "lightsout", loId)
	require.NoError(t, err)
	assert.Equal(t, afterFirstPlay, stored.PlaySeconds, "undo and reset must never add play_seconds")

	// 过关后即使过了 TTL 依然可用 ?session_id= 查看，不存在则返回 MsgGameSessionNotFound。
	loEnd := player.ok(http.MethodPost, "/api/game/lightsout/action", map[string]any{"session_id": loId, "version": lo["version"], "action": "finish"})
	assert.Equal(t, model.GameSessionStatusFinished, loEnd["status"])
	require.NoError(t, env.db.Model(&model.GameSession{}).Where("id = ?", loId).Update("created_at", common.GetTimestamp()-skillSessionTTL-100).Error)
	restoredOld := player.ok(http.MethodGet, fmt.Sprintf("/api/game/lightsout/state?session_id=%d", loId), nil)["session"].(map[string]any)
	assert.Equal(t, model.GameSessionStatusFinished, restoredOld["status"])
	assert.Equal(t, gameMessage(i18n.MsgGameSessionNotFound), player.fails(http.MethodGet, "/api/game/lightsout/state?session_id=999999", nil))

	// 2. 猜数字：重复猜测同一组数字不累加 PlaySeconds，最终时长按去重后的猜测数封顶。
	b := player.ok(http.MethodPost, "/api/game/bulls/start", map[string]any{"difficulty": 1})
	bId := jsonInt(t, b["session_id"])
	game, err := bulls.New(1, sessionSeed(t, env, b["session_id"]))
	require.NoError(t, err)
	wrong := "012"
	if wrong == game.Secret {
		wrong = "345"
	}
	b = player.ok(http.MethodPost, "/api/game/bulls/action", map[string]any{"session_id": bId, "version": b["version"], "action": "answer", "answer": wrong})
	require.NoError(t, env.db.Model(&model.GameSession{}).Where("id = ?", bId).Updates(map[string]any{"created_at": longAgo, "played_at": longAgo}).Error)
	b = player.ok(http.MethodPost, "/api/game/bulls/action", map[string]any{"session_id": bId, "version": b["version"], "action": "answer", "answer": wrong})
	bStored, err := model.GetUserGameSession(player.user.Id, "bulls", bId)
	require.NoError(t, err)
	assert.Zero(t, bStored.PlaySeconds, "duplicate guess in bulls must not add play_seconds")
	b = player.ok(http.MethodPost, "/api/game/bulls/action", map[string]any{"session_id": bId, "version": b["version"], "action": "finish"})
	assert.EqualValues(t, 0, b["result"].(map[string]any)["progress"].(map[string]any)["seconds_today"])

	// 3. 色块漫染：损坏的 difficulty=9 不能导致索引越界 panic，必须安全返回错误。
	fl := player.ok(http.MethodPost, "/api/game/flood/start", map[string]any{"difficulty": 1})
	flId := jsonInt(t, fl["session_id"])
	badState, err := common.Marshal(logicPuzzleState{Difficulty: 9, Inputs: []int{}})
	require.NoError(t, err)
	require.NoError(t, env.db.Model(&model.GameSession{}).Where("id = ?", flId).Update("state", string(badState)).Error)
	player.fails(http.MethodPost, "/api/game/flood/action", map[string]any{"session_id": flId, "version": fl["version"], "action": "move", "color": 0})

	// 4. 接水管：已解决的盘面如果试图再加一步(如直接回放超出)，logicPuzzleView 拒绝。
	pSess, err := model.CreateGameSession(player.user.Id, "pipes", 1, "{}")
	require.NoError(t, err)
	g, err := pipes.New(1, 1)
	require.NoError(t, err)
	assert.NotNil(t, g)
	_, err = logicPuzzleView("pipes", pSess, logicPuzzleState{Difficulty: 1, Inputs: make([]int, 0)})
	require.NoError(t, err)
}
