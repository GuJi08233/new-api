package controller

import (
	"context"
	"fmt"
	"math/rand/v2"
	"net/http"
	"testing"

	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/dots"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// 人机点格棋走真实接口：玩家每连一条边，AI 在同一个请求里连到又轮到玩家为止，局面和本地按双方着法重放的一致；
// 连过的边不能再连。玩家用困难难度对简单难度的 AI，赢下后领奖。
func TestDotsAiGameSettles(t *testing.T) {
	env := newGameTestEnv(t, gameSetting(func(s *operation_setting.GameSetting) {
		s.Dots = operation_setting.PvpRule{Enabled: true, MaxStake: 100, RakePercent: 5, MoveSeconds: 30, Ai: boardAiRule()}
	}))
	fixBoardAiRandom(t, 11)
	player := env.player(0, gameTestIpA)

	session := player.ok(http.MethodPost, "/api/game/dots/ai/start", map[string]any{"level": 1})["session"].(map[string]any)
	rng := rand.New(rand.NewPCG(2, 2))
	var result map[string]any
	for result == nil {
		state := session["state"].(map[string]any)
		game := replayDotsView(t, state)
		edge, err := dots.BestMove(game, 3, rng)
		require.NoError(t, err)
		if state["moves"].(float64) > 0 && state["last"].(float64) >= 0 {
			player.fails(http.MethodPost, "/api/game/dots/ai/move", map[string]any{
				"session_id": session["session_id"], "version": session["version"], "move": map[string]any{"edge": state["last"]},
			})
		}
		reply := player.ok(http.MethodPost, "/api/game/dots/ai/move", map[string]any{
			"session_id": session["session_id"], "version": session["version"], "move": map[string]any{"edge": edge},
		})
		session = reply["session"].(map[string]any)
		result, _ = reply["result"].(map[string]any)
	}
	state := session["state"].(map[string]any)
	scores := state["scores"].([]any)
	assert.Equal(t, true, session["over"])
	assert.EqualValues(t, dots.Boxes, scores[0].(float64)+scores[1].(float64))
	assert.EqualValues(t, 0, session["winner"], "困难难度赢下简单难度")
	assert.Equal(t, 1.0, result["reward"])
}

// replayDotsView 按视图里连上的边还原一局，供本地 AI 选下一步。边的先后不影响之后的选择(局面只由连过的边决定)，
// 轮到谁由视图给出。
func replayDotsView(t *testing.T, state map[string]any) *dots.Game {
	t.Helper()
	edges := state["edges"].(string)
	g := dots.New()
	for e := 0; e < dots.Edges; e++ {
		if edges[e] == '1' {
			require.NoError(t, g.Play(e))
		}
	}
	return g
}

func TestDotsStakedRoomAiHintUndoAndCancel(t *testing.T) {
	env := newGameTestEnv(t, gameSetting(func(s *operation_setting.GameSetting) {
		s.Dots = operation_setting.PvpRule{Enabled: true, MaxStake: 100, RakePercent: 10, MoveSeconds: 30, Ai: boardAiRule()}
	}))
	host, guest := env.player(100, gameTestIpA), env.player(100, gameTestIpB)
	created := host.ok(http.MethodPost, "/api/game/rooms", map[string]any{"game": gameDots, "stake": 20})
	roomId := jsonInt(t, created["id"])
	joined := guest.ok(http.MethodPost, gameRoomPath(roomId, "join"), nil)
	firstSeat := jsonInt(t, joined["to_move"])
	players := [2]*gamePlayer{host, guest}
	first := players[firstSeat]
	second := players[1-firstSeat]

	// 房间里走一步后，提出悔棋并同意，双方都能接着走，随后认输按抽成结算。
	moved := first.ok(http.MethodPost, gameRoomPath(roomId, "move"), map[string]any{"version": joined["version"], "move": map[string]any{"edge": 0}})
	asked := first.ok(http.MethodPost, gameRoomPath(roomId, "undo"), nil)
	undone := second.ok(http.MethodPost, gameRoomPath(roomId, "undo/answer"), map[string]any{"accept": true})
	assert.EqualValues(t, 0, undone["state"].(map[string]any)["moves"])
	assert.Greater(t, jsonInt(t, undone["version"]), jsonInt(t, asked["version"]))
	_ = moved

	resigned := second.ok(http.MethodPost, gameRoomPath(roomId, "resign"), nil)
	assert.Equal(t, model.GameRoomStatusFinished, resigned["status"])
	assert.Equal(t, 4.0, resigned["rake"])
	assert.Equal(t, 116.0, first.balance())
	assert.Equal(t, 80.0, second.balance())

	// 人机提示与悔棋接口可用，且 AiMoveContext 响应取消。
	fixBoardAiRandom(t, 1)
	solo := env.player(0, "198.51.100.44")
	sess := solo.ok(http.MethodPost, "/api/game/dots/ai/start", map[string]any{"level": 1})["session"].(map[string]any)
	hinted := solo.ok(http.MethodPost, "/api/game/dots/ai/hint", map[string]any{"session_id": sess["session_id"], "version": sess["version"]})
	assert.NotNil(t, hinted["hint"])
	state := hinted["session"].(map[string]any)["state"].(map[string]any)
	assert.NotNil(t, state)
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	_, err := (dotsEngine{}).AiMoveContext(ctx, []byte("{}"), 0, 1)
	assert.ErrorIs(t, err, context.Canceled)
	_ = fmt.Sprint(roomId)
}
