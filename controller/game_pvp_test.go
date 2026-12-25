package controller

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/landlord"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestPvpAiMultiplayerActionsRemainOrderedAndRecoverable(t *testing.T) {
	env := newGameTestEnv(t, gameSetting(func(s *operation_setting.GameSetting) {
		s.Landlord.Enabled = true
		s.Landlord.Ai.Enabled = true
	}))
	player := env.player(2, gameTestIpA)
	initial := landlordTestEndgame(t, 0, 0, [landlord.Players][]int{{0, 4}, {8, 12}, {16, 20}})
	data, err := common.Marshal(pvpAiState{Level: 2, Board: initial.Data, ToMove: 0, Winner: -1})
	require.NoError(t, err)
	session, err := model.CreateGameSession(player.user.Id, pvpAiGame(gameLandlord), 1, string(data))
	require.NoError(t, err)
	replied := player.ok(http.MethodPost, "/api/game/landlord/ai/move", map[string]any{
		"session_id": session.Id, "version": session.Version, "move": map[string]any{"cards": []int{4}},
	})["session"].(map[string]any)
	actions := replied["actions"].([]any)
	require.Len(t, actions, 3)
	next := initial
	for seat, entry := range actions {
		action := entry.(map[string]any)
		assert.EqualValues(t, seat, action["seat"])
		assert.Len(t, action, 2, "动作列表不带任何人的隐藏手牌")
		move, err := common.Marshal(action["move"])
		require.NoError(t, err)
		next, err = (landlordEngine{}).Play(next.Data, seat, move)
		require.NoError(t, err)
	}
	view, err := (landlordEngine{}).View(next.Data, 0)
	require.NoError(t, err)
	want, err := common.Marshal(view)
	require.NoError(t, err)
	got, err := common.Marshal(replied["state"])
	require.NoError(t, err)
	assert.JSONEq(t, string(want), string(got), "记录中的顺序可以重建实际返回的局面")
	restored := player.ok(http.MethodGet, fmt.Sprintf("/api/game/landlord/ai?session_id=%d", session.Id), nil)
	assert.Equal(t, actions, restored["session"].(map[string]any)["actions"])
	second := player.ok(http.MethodPost, "/api/game/landlord/ai/move", map[string]any{
		"session_id": session.Id, "version": replied["version"], "move": map[string]any{"pass": true},
	})["session"].(map[string]any)
	newActions := second["actions"].([]any)
	require.NotEmpty(t, newActions)
	assert.Equal(t, map[string]any{"pass": true}, newActions[0].(map[string]any)["move"], "下一次只保留新的动作批次")
}

func TestPvpInvitePreviewShowsStakeWithoutJoining(t *testing.T) {
	env := newGameTestEnv(t, gameSetting(func(s *operation_setting.GameSetting) {
		s.Rps = operation_setting.PvpRule{Enabled: true, MaxStake: 100, MoveSeconds: 20}
	}))
	host, guest := env.player(100, gameTestIpA), env.player(100, gameTestIpB)
	created := host.ok(http.MethodPost, "/api/game/rooms", map[string]any{
		"game": gameRps, "stake": 17, "private": true, "password": "secret",
	})
	preview := guest.ok(http.MethodGet, "/api/game/rooms/invite?code="+created["code"].(string), nil)
	assert.Equal(t, map[string]any{
		"game": gameRps, "stake": 17.0, "escrow": 17.0, "seats": 2.0,
		"rake_percent": 0.0, "move_seconds": 20.0,
		"player_count": 1.0, "locked": true, "status": model.GameRoomStatusWaiting,
	}, preview)
	assert.Equal(t, 100.0, guest.balance())
	room, err := model.GetGameRoom(jsonInt(t, created["id"]))
	require.NoError(t, err)
	assert.Equal(t, 1, room.Players)
	assert.EqualValues(t, created["version"], room.Version)
	guest.fails(http.MethodGet, "/api/game/rooms/invite?code=invalid", nil)
	guest.fails(http.MethodGet, "/api/game/rooms/invite?code=xxxxxxxx", nil)
	host.ok(http.MethodPost, gameRoomPath(room.Id, "cancel"), nil)
	guest.fails(http.MethodGet, "/api/game/rooms/invite?code="+created["code"].(string), nil)
	assert.Equal(t, 100.0, guest.balance())
}

func TestPvpEntryRequiresReconfirmationBeforeEscrow(t *testing.T) {
	setting := gameSetting(func(s *operation_setting.GameSetting) {
		s.Landlord = operation_setting.PvpRule{Enabled: true, MaxStake: 100, RakePercent: 5, MoveSeconds: 45}
	})
	env := newGameTestEnv(t, setting)
	host, guest := env.player(100, gameTestIpA), env.player(100, gameTestIpB)
	terms := map[string]any{
		"game": gameLandlord, "stake": 10.0, "escrow": 20.0, "seats": 3.0,
		"rake_percent": 5.0, "move_seconds": 45.0,
	}
	stale := map[string]any{
		"game": gameLandlord, "stake": 10, "escrow": 10, "seats": 3,
		"rake_percent": 5, "move_seconds": 45,
	}
	for _, path := range []string{"/api/game/rooms", "/api/game/rooms/match"} {
		refused := host.call(http.MethodPost, path, map[string]any{"game": gameLandlord, "stake": 10, "expected": stale})
		assert.Equal(t, false, refused["success"])
		assert.Equal(t, "room_terms_changed", refused["code"])
		assert.Equal(t, terms, refused["details"])
	}
	assert.Equal(t, 100.0, host.balance())
	created := host.ok(http.MethodPost, "/api/game/rooms", map[string]any{"game": gameLandlord, "stake": 10, "expected": terms})
	id := jsonInt(t, created["id"])
	assert.Equal(t, 80.0, host.balance())
	changed := setting.Clone()
	changed.Landlord.RakePercent = 7
	operation_setting.SetGameSettingForTest(changed)
	for _, path := range []string{"/api/game/lobby", "/api/game/rooms?game=landlord"} {
		rooms := guest.ok(http.MethodGet, path, nil)["rooms"].([]any)
		require.Len(t, rooms, 1)
		listed := rooms[0].(map[string]any)
		assert.Equal(t, 5.0, listed["rake_percent"])
		assert.Equal(t, 45.0, listed["move_seconds"])
	}
	// 快速匹配仍选择最早的房间。旧房间的抽成不同，必须让玩家再次确认。
	match := map[string]any{"game": gameLandlord, "stake": 10, "expected": map[string]any{
		"game": gameLandlord, "stake": 10, "escrow": 20, "seats": 3,
		"rake_percent": 7, "move_seconds": 45,
	}}
	refused := guest.call(http.MethodPost, "/api/game/rooms/match", match)
	assert.Equal(t, "room_terms_changed", refused["code"])
	assert.Equal(t, terms, refused["details"])
	for _, path := range []string{gameRoomPath(id, "join"), "/api/game/rooms/join"} {
		reply := guest.call(http.MethodPost, path, map[string]any{"code": created["code"], "expected": stale})
		assert.Equal(t, "room_terms_changed", reply["code"])
	}
	assert.Equal(t, 100.0, guest.balance())
	assert.Empty(t, guest.ok(http.MethodGet, "/api/game/lobby", nil)["active_rooms"])

	match["expected"] = refused["details"]
	joined := guest.ok(http.MethodPost, "/api/game/rooms/match", match)
	assert.Equal(t, created["id"], joined["id"])
	assert.Equal(t, 80.0, guest.balance())
	guest.fails(http.MethodPost, "/api/game/rooms/match", match)
	active := guest.ok(http.MethodGet, "/api/game/landlord", nil)["lobby"].(map[string]any)["active"].(map[string]any)
	assert.Equal(t, joined["id"], active["id"])
	assert.Equal(t, 2.0, active["player_count"])
	guest.ok(http.MethodPost, gameRoomPath(id, "leave"), nil)
	assert.Equal(t, 100.0, guest.balance())
	var logs []model.GameCoinLog
	require.NoError(t, env.db.Where("user_id = ? AND type = ?", guest.user.Id, model.GameCoinLogTypeGamePvp).Order("id").Find(&logs).Error)
	require.Len(t, logs, 2)
	assert.Equal(t, -20.0, coinsOf(t, logs[0].Amount))
	assert.Equal(t, 20.0, coinsOf(t, logs[1].Amount))
}

func TestPvpRoomPasswordAndSeatContract(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, gameSetting(func(s *operation_setting.GameSetting) {
		s.Rps = operation_setting.PvpRule{Enabled: true, MaxStake: 100, RakePercent: 5, MoveSeconds: 20}
	}))
	host, guest := env.player(100, gameTestIpA), env.player(100, gameTestIpB)
	password := strings.Repeat("密", 24) // 72 字节边界允许完整保存和验证。
	created := host.ok(http.MethodPost, "/api/game/rooms", map[string]any{
		"game": gameRps, "stake": 10, "seats": 2, "password": password,
	})
	id := jsonInt(t, created["id"])
	assert.EqualValues(t, 2, created["seats"])
	assert.EqualValues(t, 1, created["player_count"])
	assert.Equal(t, 10.0, created["escrow"])
	assert.Equal(t, true, created["locked"])
	for _, removed := range []string{"players", "guest_id", "host_net", "guest_net"} {
		assert.NotContains(t, created, removed)
	}
	assert.Equal(t, []any{map[string]any{"seat": 0.0, "user_id": float64(host.user.Id), "name": host.user.Username, "net": 0.0, "result": "", "auto": false}}, created["members"])
	assert.NotContains(t, created, "password")
	assert.NotContains(t, created, "password_hash")
	stored, err := model.GetGameRoom(id)
	require.NoError(t, err)
	assert.NotEqual(t, password, stored.PasswordHash)
	assert.True(t, common.ValidatePasswordAndHash(password, stored.PasswordHash))

	lobby := guest.ok(http.MethodGet, "/api/game/rooms?game=rps", nil)
	rooms := lobby["rooms"].([]any)
	require.Len(t, rooms, 1)
	listed := rooms[0].(map[string]any)
	assert.Equal(t, true, listed["locked"])
	assert.Equal(t, created["members"], listed["members"])
	assert.EqualValues(t, 1, listed["player_count"])
	assert.NotContains(t, listed, "code")
	wrong := i18n.Translate(i18n.DefaultLang, i18n.MsgGameRoomPassword)
	assert.Equal(t, wrong, guest.fails(http.MethodPost, gameRoomPath(id, "join"), nil))
	assert.Equal(t, wrong, guest.fails(http.MethodPost, "/api/game/rooms/join", map[string]any{"code": created["code"], "password": "wrong"}))
	guest.fails(http.MethodPost, gameRoomPath(id, "join"), map[string]any{"password": password + "密"})
	assert.Equal(t, 100.0, guest.balance(), "密码失败不能扣币或占座")
	assert.Equal(t, created["version"], host.ok(http.MethodGet, fmt.Sprintf("/api/game/rooms/%d", id), nil)["version"])

	joined := guest.ok(http.MethodPost, gameRoomPath(id, "join"), map[string]any{"password": password})
	assert.EqualValues(t, 2, joined["player_count"])
	assert.EqualValues(t, guest.user.Id, joined["members"].([]any)[1].(map[string]any)["user_id"])
	assert.NotContains(t, joined, "code")
	guest.fails(http.MethodPost, gameRoomPath(id, "leave"), nil)
	assert.Equal(t, 90.0, guest.balance(), "开局后不能离座退押注")
	finished := guest.ok(http.MethodPost, gameRoomPath(id, "resign"), nil)
	assert.EqualValues(t, host.user.Id, finished["winner_id"])
	assert.Equal(t, 1.0, finished["rake"])
	members := finished["members"].([]any)
	assert.Equal(t, 9.0, members[0].(map[string]any)["net"])
	assert.Equal(t, -10.0, members[1].(map[string]any)["net"])
	recent := host.ok(http.MethodGet, "/api/game/rps", nil)["recent"].([]any)
	require.Len(t, recent, 1)
	assert.Equal(t, "win", recent[0].(map[string]any)["result"])
	assert.Equal(t, 9.0, recent[0].(map[string]any)["net"])
	assert.Equal(t, 109.0, host.balance())
	assert.Equal(t, 90.0, guest.balance())
}

func TestPvpPrivatePasswordAndMatchIsolation(t *testing.T) {
	env := newGameTestEnv(t, gameSetting(func(s *operation_setting.GameSetting) {
		s.Rps = operation_setting.PvpRule{Enabled: true, MoveSeconds: 20}
	}))
	privateHost, lockedHost := env.player(0, gameTestIpA), env.player(0, gameTestIpB)
	guest, matcher := env.player(0, gameTestIpA), env.player(0, gameTestIpB)
	private := privateHost.ok(http.MethodPost, "/api/game/rooms", map[string]any{"game": gameRps, "private": true, "password": "private"})
	locked := lockedHost.ok(http.MethodPost, "/api/game/rooms", map[string]any{"game": gameRps, "password": "locked"})
	id := jsonInt(t, private["id"])
	guest.fails(http.MethodGet, fmt.Sprintf("/api/game/rooms/%d", id), nil)
	guest.fails(http.MethodPost, gameRoomPath(id, "join"), map[string]any{"password": "private"})
	lobby := guest.ok(http.MethodGet, "/api/game/rooms?game=rps", nil)["rooms"].([]any)
	require.Len(t, lobby, 1)
	assert.Equal(t, locked["id"], lobby[0].(map[string]any)["id"])
	matched := matcher.ok(http.MethodPost, "/api/game/rooms/match", map[string]any{"game": gameRps})
	assert.NotEqual(t, private["id"], matched["id"])
	assert.NotEqual(t, locked["id"], matched["id"])
	assert.Equal(t, model.GameRoomStatusWaiting, matched["status"])
	assert.Equal(t, false, matched["locked"])
	joined := guest.ok(http.MethodPost, "/api/game/rooms/join", map[string]any{"code": private["code"], "password": "private"})
	assert.Equal(t, private["id"], joined["id"])
	assert.NotContains(t, joined, "code")
	finished := guest.ok(http.MethodPost, gameRoomPath(id, "resign"), nil)
	assert.EqualValues(t, privateHost.user.Id, finished["winner_id"], "零押注也保留赢家")
	for _, member := range finished["members"].([]any) {
		assert.Equal(t, 0.0, member.(map[string]any)["net"])
	}
	recent := guest.ok(http.MethodGet, "/api/game/rps", nil)["recent"].([]any)
	require.Len(t, recent, 1)
	assert.Equal(t, "loss", recent[0].(map[string]any)["result"])
	matchedGuest := guest.ok(http.MethodPost, "/api/game/rooms/match", map[string]any{"game": gameRps})
	assert.Equal(t, matched["id"], matchedGuest["id"])
	assert.Equal(t, model.GameRoomStatusPlaying, matchedGuest["status"])
	assert.EqualValues(t, 2, matchedGuest["player_count"])
}

func TestPvpRoomRejectsUnsupportedSeatsAndOversizePassword(t *testing.T) {
	env := newGameTestEnv(t, gameSetting(func(s *operation_setting.GameSetting) {
		s.Rps = operation_setting.PvpRule{Enabled: true, MaxStake: 100, MoveSeconds: 20}
	}))
	for _, request := range []map[string]any{
		{"game": gameRps, "stake": 10, "seats": 0},
		{"game": gameRps, "stake": 10, "seats": 3},
		{"game": gameRps, "stake": 10, "password": strings.Repeat("密", 25)},
	} {
		player := env.player(100, gameTestIpA)
		player.fails(http.MethodPost, "/api/game/rooms", request)
		player.fails(http.MethodPost, "/api/game/rooms/match", request)
		assert.Equal(t, 100.0, player.balance())
		rooms, err := model.GetUserActiveGameRooms(player.user.Id)
		require.NoError(t, err)
		assert.Empty(t, rooms)
	}
}

func TestPvpLeaveRefundsAndRevokesPrivateRoomPolling(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, gameSetting(func(s *operation_setting.GameSetting) {
		s.Rps = operation_setting.PvpRule{Enabled: true, MaxStake: 100, MoveSeconds: 20}
	}))
	host, guest := env.player(100, gameTestIpA), env.player(100, gameTestIpB)
	// 直接准备尚未坐满的座位房间，验证通用离座接口；游戏开房接口仍只接受两人规则。
	room := &model.GameRoom{Game: gameRps, HostId: host.user.Id, Seats: 3, Stake: 10, Escrow: 10, Private: true}
	_, err := model.CreateGameRoom(room, gameTestIpA)
	require.NoError(t, err)
	_, err = model.JoinGameRoom(room, guest.user.Id, gameTestIpB, func([]model.GameRoomSeat) (model.GameRoomStart, error) {
		return model.GameRoomStart{}, fmt.Errorf("room must remain waiting")
	})
	require.NoError(t, err)
	path := fmt.Sprintf("/api/game/rooms/%d", room.Id)
	polled := make(chan *httptest.ResponseRecorder, 1)
	go func() { polled <- guest.send(http.MethodGet, fmt.Sprintf("%s?after=%d", path, room.Version), nil) }()
	waitForRoomWatcher(t, room.Id)
	left := guest.ok(http.MethodPost, path+"/leave", nil)
	assert.EqualValues(t, -1, left["seat"])
	assert.EqualValues(t, 1, left["player_count"])
	assert.Equal(t, 100.0, left["balance"])
	assert.NotContains(t, left, "code")
	assert.Equal(t, 100.0, guest.balance())
	select {
	case response := <-polled:
		var body map[string]any
		require.NoError(t, common.Unmarshal(response.Body.Bytes(), &body))
		assert.Equal(t, false, body["success"])
		assert.Equal(t, "room_not_player", body["code"])
		assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameRoomNotPlayer), body["message"])
	case <-time.After(10 * time.Second):
		require.FailNow(t, "leaving must wake the poll and revoke access")
	}
	guest.fails(http.MethodGet, path, nil)
	guest.fails(http.MethodPost, path+"/leave", nil)
	closed := host.ok(http.MethodPost, path+"/leave", nil)
	assert.Equal(t, model.GameRoomStatusCancelled, closed["status"])
	assert.Equal(t, 100.0, closed["balance"])
	assert.Equal(t, 100.0, host.balance())
	assert.Equal(t, 100.0, guest.balance())
}

func TestPvpAiRestoreCommittedMoveAfterStaleVersion(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, connect4Setting(boardAiRule()))
	fixBoardAiRandom(t, 7)
	player := env.player(0, gameTestIpA)
	started := player.ok(http.MethodPost, "/api/game/connect4/ai/start", map[string]any{"level": 1})["session"].(map[string]any)
	request := map[string]any{"session_id": started["session_id"], "version": started["version"], "move": map[string]any{"col": 0}}
	committed := player.ok(http.MethodPost, "/api/game/connect4/ai/move", request)["session"].(map[string]any)
	assert.Equal(t, i18n.Translate(i18n.DefaultLang, i18n.MsgGameRoundChanged), player.fails(http.MethodPost, "/api/game/connect4/ai/move", request))

	path := fmt.Sprintf("/api/game/connect4/ai?session_id=%d", jsonInt(t, started["session_id"]))
	restored := player.ok(http.MethodGet, path, nil)["session"].(map[string]any)
	assert.Equal(t, committed, restored)
	assert.Greater(t, jsonInt(t, restored["version"]), jsonInt(t, started["version"]))
	request["version"] = restored["version"]
	continued := player.ok(http.MethodPost, "/api/game/connect4/ai/move", request)["session"].(map[string]any)
	assert.Equal(t, model.GameSessionStatusPlaying, continued["status"])
	assert.EqualValues(t, jsonInt(t, restored["moves"])+2, continued["moves"])
	assert.Equal(t, continued, player.ok(http.MethodGet, "/api/game/connect4/ai", nil)["session"])
}

func TestPvpAiRestoreWinningResultDoesNotRewardAgain(t *testing.T) {
	env := newGameTestEnv(t, gameSetting(func(s *operation_setting.GameSetting) {
		s.Gomoku = operation_setting.PvpRule{Enabled: true, Ai: boardAiRule()}
	}))
	player := env.player(0, gameTestIpA)
	// 玩家执黑已有横向四子，双方棋谱合法，下一手连五即结束，不需要 AI 搜索。
	board, err := common.Marshal(gomokuState{Black: 0, Moves: []int{0, 15, 1, 16, 2, 17, 3, 18}})
	require.NoError(t, err)
	state, err := common.Marshal(pvpAiState{Level: 1, Board: board, ToMove: 0, Winner: -1, Moves: 8})
	require.NoError(t, err)
	session, err := model.CreateGameSession(player.user.Id, pvpAiGame(gameGomoku), 1, string(state))
	require.NoError(t, err)
	finished := player.ok(http.MethodPost, "/api/game/gomoku/ai/move", map[string]any{
		"session_id": session.Id, "version": session.Version, "move": map[string]any{"x": 4, "y": 0},
	})
	result := finished["result"].(map[string]any)
	require.Equal(t, 1.0, result["reward"])
	path := fmt.Sprintf("/api/game/gomoku/ai?session_id=%d", session.Id)
	for range 2 {
		restored := player.ok(http.MethodGet, path, nil)
		view := restored["session"].(map[string]any)
		assert.Equal(t, model.GameSessionStatusFinished, view["status"])
		assert.Equal(t, true, view["over"])
		assert.EqualValues(t, 0, view["winner"])
		assert.Equal(t, finished["session"].(map[string]any)["state"], view["state"])
		assert.Equal(t, result, restored["result"])
	}
	assert.Equal(t, 1.0, player.balance())
	progress, err := model.GetGameRewardProgress(player.user.Id, gameTestIpA, pvpAiGame(gameGomoku), gameCenterDay())
	require.NoError(t, err)
	assert.Equal(t, 1, progress.Plays)
	assert.Equal(t, 1, progress.Rewards)
	var rewards int64
	require.NoError(t, env.db.Model(&model.GameCoinLog{}).Where("user_id = ? AND type = ?", player.user.Id, model.GameCoinLogTypeGameReward).Count(&rewards).Error)
	assert.EqualValues(t, 1, rewards)
}

func TestPvpAiRestoreResignedSessionWhileAnotherIsPlaying(t *testing.T) {
	env := newGameTestEnv(t, connect4Setting(boardAiRule()))
	fixBoardAiRandom(t, 7)
	player := env.player(0, gameTestIpA)
	started := player.ok(http.MethodPost, "/api/game/connect4/ai/start", map[string]any{"level": 1})["session"].(map[string]any)
	finished := player.ok(http.MethodPost, "/api/game/connect4/ai/resign", map[string]any{"session_id": started["session_id"], "version": started["version"]})
	assert.Nil(t, player.ok(http.MethodGet, "/api/game/connect4/ai", nil)["session"])
	newer := player.ok(http.MethodPost, "/api/game/connect4/ai/start", map[string]any{"level": 1})["session"].(map[string]any)
	path := fmt.Sprintf("/api/game/connect4/ai?session_id=%d", jsonInt(t, started["session_id"]))
	restored := player.ok(http.MethodGet, path, nil)
	view := restored["session"].(map[string]any)
	assert.Equal(t, started["session_id"], view["session_id"])
	assert.Equal(t, model.GameSessionStatusFinished, view["status"])
	assert.Equal(t, true, view["over"])
	assert.EqualValues(t, 1, view["winner"])
	assert.Equal(t, finished["session"].(map[string]any)["state"], view["state"])
	assert.Equal(t, finished["result"], restored["result"])
	assert.Equal(t, newer, player.ok(http.MethodGet, "/api/game/connect4/ai", nil)["session"])
	assert.Zero(t, player.balance())
}

func TestPvpAiRestoreRejectsUnownedAndInvalidSessions(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, connect4Setting(boardAiRule()))
	fixBoardAiRandom(t, 7)
	player, other := env.player(0, gameTestIpA), env.player(0, gameTestIpB)
	started := player.ok(http.MethodPost, "/api/game/connect4/ai/start", map[string]any{"level": 1})["session"].(map[string]any)
	id := jsonInt(t, started["session_id"])
	missing := i18n.Translate(i18n.DefaultLang, i18n.MsgGameSessionNotFound)
	assert.Equal(t, missing, other.fails(http.MethodGet, fmt.Sprintf("/api/game/connect4/ai?session_id=%d", id), nil))
	assert.Equal(t, missing, player.fails(http.MethodGet, fmt.Sprintf("/api/game/gomoku/ai?session_id=%d", id), nil))
	for _, invalid := range []string{"", "0", "-1", "abc", "9223372036854775808", "999999999"} {
		assert.Equal(t, missing, player.fails(http.MethodGet, "/api/game/connect4/ai?session_id="+invalid, nil), "session_id=%q", invalid)
	}
	assert.Equal(t, started, player.ok(http.MethodGet, "/api/game/connect4/ai", nil)["session"])
}

func TestPvpAiRestoreExpiredSessionReturnsNoSession(t *testing.T) {
	env := newGameTestEnv(t, connect4Setting(boardAiRule()))
	fixBoardAiRandom(t, 7)
	player := env.player(0, gameTestIpA)
	started := player.ok(http.MethodPost, "/api/game/connect4/ai/start", map[string]any{"level": 1})["session"].(map[string]any)
	id := jsonInt(t, started["session_id"])
	require.NoError(t, env.db.Model(&model.GameSession{}).Where("id = ?", id).Update("created_at", common.GetTimestamp()-skillSessionTTL-1).Error)
	assert.Nil(t, player.ok(http.MethodGet, fmt.Sprintf("/api/game/connect4/ai?session_id=%d", id), nil)["session"])
	assert.Nil(t, player.ok(http.MethodGet, "/api/game/connect4/ai", nil)["session"])
}

func TestPvpEscrowAndNetOverflowSafety(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, gameSetting(func(s *operation_setting.GameSetting) {
		s.Landlord = operation_setting.PvpRule{Enabled: true, MaxStake: 1000, MoveSeconds: 30}
	}))
	host := env.player(100, gameTestIpA)

	// createPvpRoom must reject stake * maxLoss >= common.MaxQuota without int64 wrap-around.
	w := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(w)
	c.Request = httptest.NewRequest(http.MethodPost, "/api/game/rooms", nil)
	c.Set("id", host.user.Id)
	room, _ := createPvpRoom(c, gameRoomCreateRequest{
		Game: gameLandlord, Stake: model.GameCoins(common.MaxQuota/2 + 1),
	}, operation_setting.PvpRule{Enabled: true, MoveSeconds: 30}, model.GameRoomEntryReceipt{})
	assert.Nil(t, room)
	assert.Contains(t, w.Body.String(), `"success":false`)

	// finishPvpRoom must reject stake * |score| >= common.MaxQuota without int64 wrap-around.
	oversized := &model.GameRoom{
		Game:  gameLandlord,
		Seats: pvpGames[gameLandlord].seats,
		Stake: model.GameCoins(common.MaxQuota/2 + 1),
	}
	err := finishPvpRoom(oversized, pvpGames[gameLandlord], []int{2, -1, -1}, model.GameRoomEndWin, "{}")
	require.ErrorIs(t, err, model.ErrGameCoinAmountInvalid)
}

func TestPvpCancelReturnsRefundedBalanceAndInviteTrimsSpace(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, gameSetting(func(s *operation_setting.GameSetting) {
		s.Rps = operation_setting.PvpRule{Enabled: true, MaxStake: 100, MoveSeconds: 20}
	}))
	host, guest := env.player(100, gameTestIpA), env.player(100, gameTestIpB)
	created := host.ok(http.MethodPost, "/api/game/rooms", map[string]any{
		"game": gameRps, "stake": 25, "private": true,
	})
	code := created["code"].(string)
	assert.Equal(t, 75.0, host.balance())

	// Preview with surrounding whitespace succeeds.
	preview := guest.ok(http.MethodGet, "/api/game/rooms/invite?code=%20"+code+"%20", nil)
	assert.Equal(t, gameRps, preview["game"])
	assert.Equal(t, 25.0, preview["stake"])

	// Cancel returns the refunded balance directly.
	id := jsonInt(t, created["id"])
	cancelled := host.ok(http.MethodPost, gameRoomPath(id, "cancel"), nil)
	assert.Equal(t, 100.0, cancelled["balance"])
	assert.Equal(t, 100.0, host.balance())
	want, err := model.WholeGameCoins(100)
	require.NoError(t, err)
	account, err := model.GetGameCoinAccount(host.user.Id)
	require.NoError(t, err)
	assert.Equal(t, want, account.Balance)
	assert.Equal(t, want, account.WithdrawableBalance)
	assert.Zero(t, account.TotalWagered)
}

func TestPvpGomokuFriendlyReadyWindowStartsIdempotently(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, gameSetting(func(s *operation_setting.GameSetting) {
		s.Gomoku = operation_setting.PvpRule{Enabled: true, MaxStake: 100, MoveSeconds: 45}
	}))
	host, guest, viewer := env.player(0, gameTestIpA), env.player(0, gameTestIpB), env.player(0, "192.0.2.3")
	created := host.ok(http.MethodPost, "/api/game/rooms", map[string]any{"game": gameGomoku, "stake": 0})
	roomId := jsonInt(t, created["id"])
	assert.Equal(t, model.GameRoomStatusWaiting, created["status"])
	assert.Equal(t, false, created["ready_pending"])

	joined := guest.ok(http.MethodPost, gameRoomPath(roomId, "join"), nil)
	assert.Equal(t, model.GameRoomStatusWaiting, joined["status"])
	assert.Equal(t, true, joined["ready_pending"])
	assert.EqualValues(t, 0, joined["ready_seats"])
	assert.EqualValues(t, pvpReadySeconds, joined["ready_seconds"])
	assert.Greater(t, jsonInt(t, joined["deadline"]), 0)
	assert.Nil(t, joined["state"], "准备期间尚未生成棋盘")

	// 满员准备房不出现在公开列表，但双方刷新仍可恢复。
	publicLobby := viewer.ok(http.MethodGet, "/api/game/lobby?game="+gameGomoku, nil)
	assert.Empty(t, publicLobby["rooms"])
	hostLobby := host.ok(http.MethodGet, "/api/game/lobby?game="+gameGomoku, nil)
	require.Len(t, hostLobby["active_rooms"], 1)
	assert.Equal(t, true, hostLobby["active_rooms"].([]any)[0].(map[string]any)["ready_pending"])

	// 房主确认准备，重复点击幂等（不推进版本）。
	ready1 := host.ok(http.MethodPost, gameRoomPath(roomId, "ready"), nil)
	assert.Equal(t, model.GameRoomStatusWaiting, ready1["status"])
	assert.EqualValues(t, 1, ready1["ready_seats"])
	v1 := jsonInt(t, ready1["version"])
	ready1Again := host.ok(http.MethodPost, gameRoomPath(roomId, "ready"), nil)
	assert.EqualValues(t, v1, ready1Again["version"])
	assert.EqualValues(t, 1, ready1Again["ready_seats"])

	// 刷新恢复已准备状态。
	refreshed := host.ok(http.MethodGet, fmt.Sprintf("/api/game/rooms/%d", roomId), nil)
	assert.Equal(t, model.GameRoomStatusWaiting, refreshed["status"])
	assert.EqualValues(t, 1, refreshed["ready_seats"])
	assert.Equal(t, true, refreshed["ready_pending"])

	// 对手确认准备后立即开局，重复确认仍幂等。
	started := guest.ok(http.MethodPost, gameRoomPath(roomId, "ready"), nil)
	assert.Equal(t, model.GameRoomStatusPlaying, started["status"])
	assert.Equal(t, false, started["ready_pending"])
	require.NotNil(t, started["state"])
	againAfterStart := host.ok(http.MethodPost, gameRoomPath(roomId, "ready"), nil)
	assert.Equal(t, model.GameRoomStatusPlaying, againAfterStart["status"])
	assert.Equal(t, started["version"], againAfterStart["version"])
}

func TestPvpGomokuFriendlyReadyLeaveAndTimeoutCloseCleanly(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, gameSetting(func(s *operation_setting.GameSetting) {
		s.Gomoku = operation_setting.PvpRule{Enabled: true, MaxStake: 100, MoveSeconds: 45}
	}))
	host, guest := env.player(0, gameTestIpA), env.player(0, gameTestIpB)

	// 1. 准备期间客座离座，整间未开局房间关闭。
	c1 := host.ok(http.MethodPost, "/api/game/rooms", map[string]any{"game": gameGomoku, "stake": 0})
	id1 := jsonInt(t, c1["id"])
	guest.ok(http.MethodPost, gameRoomPath(id1, "join"), nil)
	host.ok(http.MethodPost, gameRoomPath(id1, "ready"), nil)
	left := guest.ok(http.MethodPost, gameRoomPath(id1, "leave"), nil)
	assert.Equal(t, model.GameRoomStatusCancelled, left["status"])
	assert.Equal(t, model.GameRoomEndReadyLeft, left["end_reason"])
	assert.EqualValues(t, 0, left["deadline"])

	// 2. 准备超时后，到期扫描与轮询均关闭房间并标明 ready_timeout。
	c2 := host.ok(http.MethodPost, "/api/game/rooms", map[string]any{"game": gameGomoku, "stake": 0})
	id2 := jsonInt(t, c2["id"])
	guest.ok(http.MethodPost, gameRoomPath(id2, "join"), nil)
	require.NoError(t, env.db.Model(&model.GameRoom{}).Where("id = ?", id2).
		Update("deadline", common.GetTimestamp()-1).Error)
	due, err := model.ListDueGameRooms(common.GetTimestamp(), common.GetTimestamp()-pvpWaitingSeconds, 10)
	require.NoError(t, err)
	require.Len(t, due, 1)
	assert.Equal(t, id2, due[0].Id)

	polled := host.ok(http.MethodGet, fmt.Sprintf("/api/game/rooms/%d", id2), nil)
	assert.Equal(t, model.GameRoomStatusCancelled, polled["status"])
	assert.Equal(t, model.GameRoomEndReadyTimeout, polled["end_reason"])
	assert.EqualValues(t, 0, polled["deadline"])
}

func TestPvpRematchZeroStakeAutoJoinsAndDeclineBlocks(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, gameSetting(func(s *operation_setting.GameSetting) {
		s.Rps = operation_setting.PvpRule{Enabled: true, MaxStake: 100, MoveSeconds: 20}
	}))
	host, guest := env.player(0, gameTestIpA), env.player(0, gameTestIpB)

	// 友谊赛先结束一局。
	c1 := host.ok(http.MethodPost, "/api/game/rooms", map[string]any{"game": gameRps, "stake": 0})
	id1 := jsonInt(t, c1["id"])
	guest.ok(http.MethodPost, gameRoomPath(id1, "join"), nil)
	finished := host.ok(http.MethodPost, gameRoomPath(id1, "resign"), nil)
	assert.Equal(t, model.GameRoomStatusFinished, finished["status"])
	assert.Equal(t, true, finished["rematch_enabled"])

	// 一方邀请再玩一局，重复邀请幂等。
	vote1 := host.ok(http.MethodPost, gameRoomPath(id1, "rematch"), map[string]any{"action": "accept"})
	assert.Equal(t, model.GameRoomStatusFinished, vote1["status"])
	assert.EqualValues(t, 1, vote1["rematch_seats"])
	assert.EqualValues(t, 0, vote1["rematch_room_id"])
	vote1Again := host.ok(http.MethodPost, gameRoomPath(id1, "rematch"), map[string]any{"action": "accept"})
	assert.Equal(t, vote1["version"], vote1Again["version"])

	// 另一方同意后，零押注自动建房并直接开局；旧局结算不变。
	nextRoom := guest.ok(http.MethodPost, gameRoomPath(id1, "rematch"), map[string]any{"action": "accept"})
	nextId := jsonInt(t, nextRoom["id"])
	assert.NotEqual(t, id1, nextId)
	assert.Equal(t, model.GameRoomStatusPlaying, nextRoom["status"])
	assert.EqualValues(t, id1, nextRoom["rematch_from"])

	oldAfter := host.ok(http.MethodGet, fmt.Sprintf("/api/game/rooms/%d", id1), nil)
	assert.Equal(t, model.GameRoomStatusFinished, oldAfter["status"])
	assert.Equal(t, model.GameRoomEndResign, oldAfter["end_reason"])
	assert.EqualValues(t, nextId, oldAfter["rematch_room_id"])

	// 结束新局后，若有人离开(decline)，另一方无法继续发起续局。
	guest.ok(http.MethodPost, gameRoomPath(nextId, "resign"), nil)
	declined := guest.ok(http.MethodPost, gameRoomPath(nextId, "rematch"), map[string]any{"action": "decline"})
	assert.NotZero(t, jsonInt(t, declined["rematch_declined"]))
	host.fails(http.MethodPost, gameRoomPath(nextId, "rematch"), map[string]any{"action": "accept"})
}

func TestPvpRematchStakedRequiresPerPlayerEscrowConfirmation(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, gameSetting(func(s *operation_setting.GameSetting) {
		s.Rps = operation_setting.PvpRule{Enabled: true, MaxStake: 100, RakePercent: 5, MoveSeconds: 20}
	}))
	host, guest := env.player(100, gameTestIpA), env.player(100, gameTestIpB)

	created := host.ok(http.MethodPost, "/api/game/rooms", map[string]any{"game": gameRps, "stake": 10})
	id1 := jsonInt(t, created["id"])
	guest.ok(http.MethodPost, gameRoomPath(id1, "join"), nil)
	host.ok(http.MethodPost, gameRoomPath(id1, "resign"), nil)
	hostAfter := host.balance()
	guestAfter := guest.balance()
	assert.Equal(t, 90.0, hostAfter)
	assert.Equal(t, 109.0, guestAfter)

	// 双方同意再玩一局时，押注局绝不自动扣币。
	host.ok(http.MethodPost, gameRoomPath(id1, "rematch"), map[string]any{"action": "accept"})
	bothAgreed := guest.ok(http.MethodPost, gameRoomPath(id1, "rematch"), map[string]any{"action": "accept"})
	assert.Equal(t, model.GameRoomStatusFinished, bothAgreed["status"])
	assert.EqualValues(t, 3, bothAgreed["rematch_seats"])
	assert.EqualValues(t, 0, bothAgreed["rematch_room_id"])
	assert.Equal(t, hostAfter, host.balance(), "押注续局确认前不得扣币")
	assert.Equal(t, guestAfter, guest.balance(), "押注续局确认前不得扣币")
	terms := bothAgreed["rematch_terms"].(map[string]any)
	assert.Equal(t, 10.0, terms["escrow"])

	// 过期条件返回 room_terms_changed 且不扣币。
	stale := map[string]any{"game": gameRps, "stake": 10, "escrow": 5, "seats": 2, "rake_percent": 5, "move_seconds": 20}
	refused := host.call(http.MethodPost, gameRoomPath(id1, "rematch/join"), map[string]any{"expected": stale})
	assert.Equal(t, false, refused["success"])
	assert.Equal(t, "room_terms_changed", refused["code"])
	assert.Equal(t, hostAfter, host.balance())

	// 房主确认预扣入座：仅扣房主，进入等待；客座尚未扣币。
	room2Host := host.ok(http.MethodPost, gameRoomPath(id1, "rematch/join"), map[string]any{"expected": terms})
	id2 := jsonInt(t, room2Host["id"])
	assert.Equal(t, model.GameRoomStatusWaiting, room2Host["status"])
	assert.Equal(t, hostAfter-10, host.balance())
	assert.Equal(t, guestAfter, guest.balance())

	// 客座确认预扣入座：扣客座并正式开局。
	request := map[string]any{"expected": terms, "request_id": "rematch-guest"}
	room2Guest := guest.ok(http.MethodPost, gameRoomPath(id1, "rematch/join"), request)
	replay := guest.ok(http.MethodPost, gameRoomPath(id1, "rematch/join"), request)
	assert.EqualValues(t, id2, replay["id"])
	assert.EqualValues(t, id1, replay["rematch_from"])
	assert.EqualValues(t, id2, room2Guest["id"])
	assert.Equal(t, model.GameRoomStatusPlaying, room2Guest["status"])
	assert.Equal(t, guestAfter-10, guest.balance())
}

func TestPvpMatchReplayAfterTimeout(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, gameSetting(func(s *operation_setting.GameSetting) {
		s.Rps = operation_setting.PvpRule{Enabled: true, MaxStake: 100, MoveSeconds: 20}
	}))
	host, guest := env.player(100, gameTestIpA), env.player(100, gameTestIpB)
	host.ok(http.MethodPost, "/api/game/rooms", map[string]any{"game": gameRps, "stake": 20})
	const path = "/api/game/rooms/match"
	request := map[string]any{"game": gameRps, "stake": 20, "request_id": "match-1"}
	guest.send(http.MethodPost, path, request) // 丢失首次响应，从已提交的房间恢复。
	rooms, err := model.GetUserActiveGameRooms(guest.user.Id)
	require.NoError(t, err)
	require.Len(t, rooms, 1)
	room := rooms[0]
	require.Equal(t, model.GameRoomStatusPlaying, room.Status)
	replay := guest.ok(http.MethodPost, path, request)
	assert.EqualValues(t, room.Id, replay["id"])
	assert.Equal(t, 80.0, replay["balance"])
	host.ok(http.MethodPost, gameRoomPath(room.Id, "move"), rpsMoveBody(room.Version, 1, "rock"))
	require.NoError(t, env.db.Model(&model.GameRoom{}).Where("id = ?", room.Id).Update("deadline", common.GetTimestamp()-1).Error)
	room, err = model.GetGameRoom(room.Id)
	require.NoError(t, err)
	changed, err := resolveGameRoom(t.Context(), room)
	require.NoError(t, err)
	require.True(t, changed)
	require.Equal(t, model.GameRoomEndTimeout, room.EndReason)
	afterTimeout, err := model.GetGameCoinAccount(guest.user.Id)
	require.NoError(t, err)
	replay = guest.ok(http.MethodPost, path, request)
	assert.EqualValues(t, room.Id, replay["id"])
	assert.Equal(t, model.GameRoomStatusFinished, replay["status"])
	assert.Equal(t, coinsOf(t, afterTimeout.Balance), replay["balance"])
	guest.fails(http.MethodPost, path, map[string]any{"game": gameRps, "stake": 10, "request_id": "match-1"})
	afterReplay, err := model.GetGameCoinAccount(guest.user.Id)
	require.NoError(t, err)
	assert.Equal(t, afterTimeout.Balance, afterReplay.Balance)
	assert.Equal(t, afterTimeout.WithdrawableBalance, afterReplay.WithdrawableBalance)
	var logs []model.GameCoinLog
	require.NoError(t, env.db.Where("user_id = ? AND type = ? AND amount < 0", guest.user.Id, model.GameCoinLogTypeGamePvp).Find(&logs).Error)
	require.Len(t, logs, 1)
	assert.Equal(t, fmt.Sprintf("room:%d", room.Id), logs[0].RefId)
	assert.Equal(t, gameRps+":stake", logs[0].Remark)
	rooms, err = model.GetUserActiveGameRooms(guest.user.Id)
	require.NoError(t, err)
	assert.Empty(t, rooms)
	request["request_id"] = "match-2"
	next := guest.ok(http.MethodPost, path, request)
	assert.NotEqual(t, room.Id, jsonInt(t, next["id"]))
	assert.Equal(t, coinsOf(t, afterTimeout.Balance)-20, next["balance"])
	assert.Equal(t, next["id"], guest.ok(http.MethodPost, path, request)["id"])
}

func TestPvpEntryReplayAfterCancelAndInviteExpiry(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, gameSetting(func(s *operation_setting.GameSetting) {
		s.Rps = operation_setting.PvpRule{Enabled: true, MaxStake: 100, MoveSeconds: 20}
	}))
	host, guest := env.player(100, gameTestIpA), env.player(100, gameTestIpB)
	const path = "/api/game/rooms"
	request := map[string]any{"game": gameRps, "stake": 10, "private": true, "request_id": "create-1"}
	created := host.ok(http.MethodPost, path, request)
	id := jsonInt(t, created["id"])
	host.ok(http.MethodPost, gameRoomPath(id, "cancel"), nil)
	replay := host.ok(http.MethodPost, path, request)
	assert.EqualValues(t, id, replay["id"])
	assert.Equal(t, model.GameRoomStatusCancelled, replay["status"])
	assert.Equal(t, 100.0, replay["balance"])
	request["request_id"] = "create-2"
	next := host.ok(http.MethodPost, path, request)
	join := map[string]any{"code": " " + next["code"].(string) + " ", "request_id": "invite-1"}
	guest.ok(http.MethodPost, path+"/join", join)
	host.ok(http.MethodPost, gameRoomPath(jsonInt(t, next["id"]), "resign"), nil)
	join["code"] = next["code"]
	replay = guest.ok(http.MethodPost, path+"/join", join)
	assert.Equal(t, next["id"], replay["id"])
	assert.Equal(t, model.GameRoomStatusFinished, replay["status"])
	assert.Equal(t, 110.0, replay["balance"])
	require.NoError(t, env.db.Delete(&model.GameRoom{}, id).Error)
	request["request_id"] = "create-1"
	host.fails(http.MethodPost, path, request)
	assert.Equal(t, 90.0, host.balance())
}

func TestPvpCancelReportsPendingCredit(t *testing.T) {
	env := newGameTestEnv(t, gameSetting(func(s *operation_setting.GameSetting) {
		s.Rps = operation_setting.PvpRule{Enabled: true, MaxStake: 100, MoveSeconds: 20}
	}))
	host := env.player(100, gameTestIpA)
	created := host.ok(http.MethodPost, "/api/game/rooms", map[string]any{"game": gameRps, "stake": 25})
	id := jsonInt(t, created["id"])
	require.NoError(t, env.db.Model(&model.GameCoinAccount{}).Where("user_id = ?", host.user.Id).Update("balance", common.MaxQuota-1).Error)
	result := host.ok(http.MethodPost, gameRoomPath(id, "cancel"), nil)
	assert.Equal(t, model.GameRoomStatusCancelled, result["status"])
	credits := result["pending_room_credits"].([]any)
	require.Len(t, credits, 1)
	credit := credits[0].(map[string]any)
	assert.Equal(t, "refund", credit["event"])
	assert.Equal(t, model.GameRoomCreditPending, credit["status"])
	assert.Equal(t, "balance_limit", credit["reason"])
	assert.Equal(t, 25.0, credit["amount"])
	assert.Equal(t, 25.0, credit["withdrawable"])
}

func TestGameRoomCreditSweepPassesBlockedPage(t *testing.T) {
	env := newGameTestEnv(t, gameSetting(nil))
	blocked, free := env.player(1, gameTestIpA), env.player(1, gameTestIpB)
	require.NoError(t, env.db.Model(&model.GameCoinAccount{}).Where("user_id = ?", blocked.user.Id).Update("balance", common.MaxQuota-1).Error)
	amount, err := model.WholeGameCoins(1)
	require.NoError(t, err)
	credits := make([]model.GameRoomCredit, gameCenterSweepBatch+1)
	for i := range credits {
		credits[i] = model.GameRoomCredit{SeatId: i + 1, RoomId: i + 1, Game: gameRps, UserId: blocked.user.Id, Event: "refund", Amount: amount, Status: model.GameRoomCreditPending, Attempts: 1}
	}
	credits[gameCenterSweepBatch].UserId = free.user.Id
	require.NoError(t, env.db.Create(&credits).Error)
	assert.True(t, gameCenterSweepHandler{}.Enabled())
	now := common.GetTimestamp()
	paid, failed, err := sweepGameRoomCredits(t.Context(), now)
	require.NoError(t, err)
	assert.Equal(t, 1, paid)
	assert.Zero(t, failed)
	assert.Equal(t, 2.0, free.balance())
	due, err := model.ListDueGameRoomCredits(now, 0, 1)
	require.NoError(t, err)
	assert.Empty(t, due)
	pending, err := model.PendingGameRoomCredits(blocked.user.Id, 0)
	require.NoError(t, err)
	assert.Len(t, pending, gameCenterSweepBatch)
}
