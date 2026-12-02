package controller

import (
	"context"
	"net/http"
	"testing"

	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/mancala"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// 人机播棋走真实接口：玩家每走一步，AI 在同一个请求里走到又轮到玩家为止；空坑不能选。下到结束时子数守恒，按输赢结算。
func TestMancalaAiGameSettles(t *testing.T) {
	env := newGameTestEnv(t, gameSetting(func(s *operation_setting.GameSetting) {
		s.Mancala = operation_setting.PvpRule{Enabled: true, MaxStake: 100, RakePercent: 5, MoveSeconds: 30, Ai: boardAiRule()}
	}))
	fixBoardAiRandom(t, 5)
	player := env.player(0, gameTestIpA)

	session := player.ok(http.MethodPost, "/api/game/mancala/ai/start", map[string]any{"level": 1})["session"].(map[string]any)
	var result map[string]any
	rejectedEmpty := false
	for result == nil {
		state := session["state"].(map[string]any)
		board := state["board"].([]any)
		// 玩家坐座位 0：先走时是 0..5 号坑，后走时是 7..12 号坑。
		offset := 0
		if state["first"].(float64) != 0 {
			offset = mancala.Pits + 1
		}
		pit := -1
		for i := mancala.Pits - 1; i >= 0; i-- {
			if board[offset+i].(float64) > 0 {
				pit = i
				break
			}
		}
		require.GreaterOrEqual(t, pit, 0)
		for i := 0; i < mancala.Pits && !rejectedEmpty; i++ {
			if board[offset+i].(float64) == 0 {
				player.fails(http.MethodPost, "/api/game/mancala/ai/move", map[string]any{
					"session_id": session["session_id"], "version": session["version"], "move": map[string]any{"pit": i},
				})
				rejectedEmpty = true
			}
		}
		reply := player.ok(http.MethodPost, "/api/game/mancala/ai/move", map[string]any{
			"session_id": session["session_id"], "version": session["version"], "move": map[string]any{"pit": pit},
		})
		session = reply["session"].(map[string]any)
		result, _ = reply["result"].(map[string]any)
	}
	assert.True(t, rejectedEmpty)
	state := session["state"].(map[string]any)
	scores := state["scores"].([]any)
	assert.Equal(t, true, session["over"])
	assert.EqualValues(t, mancala.Total, scores[0].(float64)+scores[1].(float64))
	if session["winner"].(float64) == 0 {
		assert.Equal(t, 1.0, result["reward"])
	} else {
		assert.Equal(t, 0.0, result["reward"])
	}
}

func TestMancalaStakedRoomAiHintUndoAndCancel(t *testing.T) {
	env := newGameTestEnv(t, gameSetting(func(s *operation_setting.GameSetting) {
		s.Mancala = operation_setting.PvpRule{Enabled: true, MaxStake: 100, RakePercent: 10, MoveSeconds: 30, Ai: boardAiRule()}
	}))
	host, guest := env.player(100, gameTestIpA), env.player(100, gameTestIpB)
	created := host.ok(http.MethodPost, "/api/game/rooms", map[string]any{"game": gameMancala, "stake": 20})
	roomId := jsonInt(t, created["id"])
	joined := guest.ok(http.MethodPost, gameRoomPath(roomId, "join"), nil)
	firstSeat := jsonInt(t, joined["to_move"])
	players := [2]*gamePlayer{host, guest}
	first := players[firstSeat]
	second := players[1-firstSeat]

	// 走坑 0(无论先手谁，对 0..5 均有效)，随后同意悔棋再认输结算。
	first.ok(http.MethodPost, gameRoomPath(roomId, "move"), map[string]any{"version": joined["version"], "move": map[string]any{"pit": 0}})
	first.ok(http.MethodPost, gameRoomPath(roomId, "undo"), nil)
	undone := second.ok(http.MethodPost, gameRoomPath(roomId, "undo/answer"), map[string]any{"accept": true})
	assert.EqualValues(t, 0, undone["state"].(map[string]any)["moves"])
	resigned := second.ok(http.MethodPost, gameRoomPath(roomId, "resign"), nil)
	assert.Equal(t, model.GameRoomStatusFinished, resigned["status"])
	assert.Equal(t, 4.0, resigned["rake"])
	assert.Equal(t, 116.0, first.balance())
	assert.Equal(t, 80.0, second.balance())

	fixBoardAiRandom(t, 1)
	solo := env.player(0, "198.51.100.55")
	sess := solo.ok(http.MethodPost, "/api/game/mancala/ai/start", map[string]any{"level": 1})["session"].(map[string]any)
	hinted := solo.ok(http.MethodPost, "/api/game/mancala/ai/hint", map[string]any{"session_id": sess["session_id"], "version": sess["version"]})
	assert.NotNil(t, hinted["hint"])
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	_, err := (mancalaEngine{}).AiMoveContext(ctx, []byte("{}"), 0, 3)
	assert.ErrorIs(t, err, context.Canceled)
}
