package controller

import (
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/dino"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

type dinoGoldenGame struct {
	Name   string `json:"name"`
	Seed   uint32 `json:"seed"`
	Ticks  int    `json:"ticks"`
	Events []int  `json:"events"`
	Score  int    `json:"score"`
	Jumps  int    `json:"jumps"`
	Over   bool   `json:"over"`
}

func loadDinoGolden(t *testing.T) map[string]dinoGoldenGame {
	t.Helper()
	data, err := os.ReadFile(filepath.Join("..", "pkg", "dino", "testdata", "golden.json"))
	require.NoError(t, err)
	var golden struct {
		Games []dinoGoldenGame `json:"games"`
	}
	require.NoError(t, common.Unmarshal(data, &golden))
	games := make(map[string]dinoGoldenGame, len(golden.Games))
	for _, game := range golden.Games {
		games[game.Name] = game
	}
	return games
}

func startDinoSession(t *testing.T, env *gameTestEnv, userId int, seed uint32, startedAgo int64) *model.GameSession {
	t.Helper()
	session, err := model.CreateGameSession(userId, gameDino, seed, "")
	require.NoError(t, err)
	require.NoError(t, env.db.Model(session).Update("created_at", session.CreatedAt-startedAgo).Error)
	return session
}

func finishDino(player *gamePlayer, sessionId int, ticks int, events []int) map[string]any {
	return player.call(http.MethodPost, "/api/game/dino/finish", map[string]any{
		"session_id": sessionId,
		"ticks":      ticks,
		"events":     events,
	})
}

func dinoSetting(rule operation_setting.SkillRule) *operation_setting.GameSetting {
	return gameSetting(func(setting *operation_setting.GameSetting) { setting.Dino = rule })
}

func TestStartDinoHandsOutReplaySeed(t *testing.T) {
	env := newGameTestEnv(t, dinoSetting(operation_setting.SkillRule{
		Enabled: true, DailyRewards: 3, Tiers: []operation_setting.RewardTier{{Score: 500, Coins: 1}},
	}))
	player := env.player(0, gameTestIpA)
	started := player.ok(http.MethodPost, "/api/game/dino/start", nil)
	sessionId := int(started["session_id"].(float64))

	local := dino.New(uint32(started["seed"].(float64)))
	local.Tick(dino.InputJump)
	for range 59 {
		local.Tick(dino.InputNone)
	}
	events := []int{0, dino.InputJump, 1, dino.InputNone}
	result := player.ok(http.MethodPost, "/api/game/dino/finish", map[string]any{
		"session_id": sessionId,
		"ticks":      60,
		"events":     events,
	})
	assert.EqualValues(t, local.Score, result["score"])
	assert.Equal(t, map[string]any{
		"ticks":        float64(local.Ticks),
		"jumps":        float64(local.Jumps),
		"over":         local.Over,
		"peak_presses": float64(1),
	}, result["detail"])
}

func TestFinishDinoSettlesReplayedScore(t *testing.T) {
	env := newGameTestEnv(t, dinoSetting(operation_setting.SkillRule{
		Enabled: true, DailyRewards: 3,
		Tiers:             []operation_setting.RewardTier{{Score: 100, Coins: 1}, {Score: 300, Coins: 2}},
		MinSecondsPerCoin: 20,
	}))
	player := env.player(0, gameTestIpA)
	game := loadDinoGolden(t)["human-run"]
	playedSeconds := int64(game.Ticks / dino.TicksPerSecond)

	rushed := finishDino(player, startDinoSession(t, env, player.user.Id, game.Seed, playedSeconds-5).Id, game.Ticks, game.Events)
	assert.Equal(t, false, rushed["success"], "游戏内时长超过开局以来实际时间必须拒绝")

	shifted := append([]int{1, dino.InputJump}, game.Events[2:]...)
	malformed := finishDino(player, startDinoSession(t, env, player.user.Id, game.Seed, 600).Id, game.Ticks, shifted)
	assert.Equal(t, false, malformed["success"], "第 0 帧必须按下跳跃")

	session := startDinoSession(t, env, player.user.Id, game.Seed, playedSeconds+10)
	settled := finishDino(player, session.Id, game.Ticks, game.Events)
	require.Equal(t, true, settled["success"], settled["message"])
	result := settled["data"].(map[string]any)
	assert.EqualValues(t, game.Score, result["score"])
	assert.Equal(t, 2.0, result["reward"])
	assert.Equal(t, 2.0, result["balance"])

	again := finishDino(player, session.Id, 1, []int{0, dino.InputJump})
	require.Equal(t, true, again["success"], again["message"])
	assert.Equal(t, result, again["data"], "重复提交返回第一次结算的结果")
	assert.Equal(t, 2.0, player.balance())
}

func TestFinishDinoExcludesReadyTime(t *testing.T) {
	env := newGameTestEnv(t, dinoSetting(operation_setting.SkillRule{
		Enabled: true, DailyRewards: 3, Tiers: []operation_setting.RewardTier{{Score: 1, Coins: 1}},
		MinSecondsPerCoin: 5,
	}))
	player := env.player(0, gameTestIpA)
	game := loadDinoGolden(t)["early-crash"]
	played := game.Ticks / dino.TicksPerSecond
	session := startDinoSession(t, env, player.user.Id, game.Seed, int64(played)+4)
	result := player.ok(http.MethodPost, "/api/game/dino/finish", map[string]any{
		"session_id": session.Id, "ticks": game.Ticks, "events": game.Events,
	})

	assert.EqualValues(t, game.Score, result["score"])
	assert.EqualValues(t, played, result["progress"].(map[string]any)["seconds_today"])
	assert.Equal(t, 0.0, result["reward"], "准备阶段等待不能补足奖励所需的游戏时长")
	assert.Equal(t, model.GameRewardLimitedByTime, result["limited_by"])
}

func TestFinishDinoRefusesScriptedInput(t *testing.T) {
	env := newGameTestEnv(t, dinoSetting(operation_setting.SkillRule{
		Enabled: true, DailyRewards: 3, Tiers: []operation_setting.RewardTier{{Score: 1, Coins: 3}},
	}))
	player := env.player(0, gameTestIpA)
	game := loadDinoGolden(t)["script"]

	session := startDinoSession(t, env, player.user.Id, game.Seed, int64(game.Ticks/dino.TicksPerSecond)+10)
	response := finishDino(player, session.Id, game.Ticks, game.Events)
	require.Equal(t, true, response["success"], response["message"])
	result := response["data"].(map[string]any)
	require.Greater(t, game.Score, 0)
	assert.EqualValues(t, 0, result["score"])
	assert.EqualValues(t, 0, result["best_score"])
	assert.Greater(t, result["detail"].(map[string]any)["peak_presses"], float64(dino.HumanPressLimit))
	assert.Equal(t, 0.0, result["reward"])
	assert.Equal(t, model.GameRewardLimitedBySpeed, result["limited_by"])
	assert.Equal(t, 0.0, player.balance())

	var alerts []model.RiskEvent
	require.NoError(t, env.db.Where("user_id = ? AND rule = ?", player.user.Id, "game:"+gameDino).Find(&alerts).Error)
	require.Len(t, alerts, 1)
	assert.Contains(t, alerts[0].Reason, fmt.Sprintf("重放成绩 %d", game.Score))
}
