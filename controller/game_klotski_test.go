package controller

import (
	"errors"
	"net/http"
	"strings"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/klotski"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

func klotskiSetting(rule operation_setting.SkillRule) *operation_setting.GameSetting {
	return gameSetting(func(setting *operation_setting.GameSetting) { setting.Klotski = rule })
}

// startNearSolvedKlotskiSession 构造一局只差曹操向下走 1 步即通关的困难局，用于快速验证结算与反作弊逻辑。
func startNearSolvedKlotskiSession(t *testing.T, env *gameTestEnv, userId int, startedAgo int64) *model.GameSession {
	t.Helper()
	game, err := klotski.New(3, 0)
	require.NoError(t, err)
	// 把曹操放在 (1,2)，底部 (1,4),(2,4) 为空：走 "0D" 即抵达 (1,3) 通关。
	game.Pieces = []klotski.Piece{
		{Id: 0, Role: "cao", Name: "曹操", X: 1, Y: 2, W: 2, H: 2},
		{Id: 1, Role: "guan", Name: "关羽", X: 1, Y: 0, W: 2, H: 1},
		{Id: 2, Role: "general", Name: "张飞", X: 0, Y: 0, W: 1, H: 2},
		{Id: 3, Role: "general", Name: "赵云", X: 3, Y: 0, W: 1, H: 2},
		{Id: 4, Role: "general", Name: "马超", X: 0, Y: 2, W: 1, H: 2},
		{Id: 5, Role: "general", Name: "黄忠", X: 3, Y: 2, W: 1, H: 2},
		{Id: 6, Role: "soldier", Name: "卒", X: 1, Y: 1, W: 1, H: 1},
		{Id: 7, Role: "soldier", Name: "卒", X: 2, Y: 1, W: 1, H: 1},
		{Id: 8, Role: "soldier", Name: "卒", X: 0, Y: 4, W: 1, H: 1},
		{Id: 9, Role: "soldier", Name: "卒", X: 3, Y: 4, W: 1, H: 1},
	}
	_, ok := klotski.BuildGrid(game.Pieces)
	require.True(t, ok)

	state, err := common.Marshal(game)
	require.NoError(t, err)
	session, err := model.CreateGameSession(userId, gameKlotski, 0, string(state))
	require.NoError(t, err)
	require.NoError(t, env.db.Model(session).Update("created_at", session.CreatedAt-startedAgo).Error)
	return session
}

func TestKlotskiStartDealsClassicFormation(t *testing.T) {
	env := newGameTestEnv(t, klotskiSetting(operation_setting.SkillRule{
		Enabled: true, DailyRewards: 3, Tiers: []operation_setting.RewardTier{{Score: 1, Coins: 1}},
	}))
	player := env.player(0, gameTestIpA)

	info := player.ok(http.MethodGet, "/api/game/klotski", nil)
	assert.Len(t, info["levels"], 3)
	assert.EqualValues(t, klotski.MaxMoves, info["max_moves"])
	assert.EqualValues(t, klotski.MaxMovesPerSecond, info["max_moves_per_second"])
	player.fails(http.MethodPost, "/api/game/klotski/start", map[string]any{"difficulty": 4})

	const statePath = "/api/game/klotski/state"
	empty := player.ok(http.MethodGet, statePath, nil)
	require.Contains(t, empty, "session")
	assert.Nil(t, empty["session"])

	started := player.ok(http.MethodPost, "/api/game/klotski/start", map[string]any{"difficulty": 3})
	assert.EqualValues(t, 3, started["difficulty"])
	assert.Equal(t, "hengdao", started["formation"])
	assert.EqualValues(t, 116, started["par"])
	assert.Len(t, started["pieces"], klotski.PieceCount)

	query := env.db.Callback().Query()
	require.NoError(t, query.Before("gorm:query").Register("klotski-read-failure", func(tx *gorm.DB) {
		if tx.Statement.Schema != nil && tx.Statement.Schema.Name == "GameSession" {
			tx.AddError(errors.New("temporary database failure"))
		}
	}))
	player.fails(http.MethodGet, statePath, nil)
	require.NoError(t, query.Remove("klotski-read-failure"))

	restored, ok := player.ok(http.MethodGet, statePath, nil)["session"].(map[string]any)
	require.True(t, ok)
	for _, field := range []string{"session_id", "started_at", "difficulty", "formation", "par", "pieces"} {
		assert.Equal(t, started[field], restored[field], field)
	}
	assert.GreaterOrEqual(t, restored["elapsed"], started["elapsed"])
}

func TestKlotskiFinishReplaysMovesAndEnforcesRateLimit(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, klotskiSetting(operation_setting.SkillRule{
		Enabled: true, DailyRewards: 3, Tiers: []operation_setting.RewardTier{{Score: 2, Coins: 1}, {Score: 3, Coins: 2}},
	}))
	player := env.player(0, gameTestIpA)
	invalid := i18n.Translate(i18n.DefaultLang, i18n.MsgGameReplayInvalid)
	// 先来回滑曹操再滑到底部出口，构造指定步数的合法通关串。
	solvedIn := func(moves int) string {
		// 曹操下移 1 步到 (1,3)，再上移下移凑齐奇数步。
		return "0D" + strings.Repeat("0U0D", (moves-1)/2)
	}

	session := startNearSolvedKlotskiSession(t, env, player.user.Id, 10)
	for name, moves := range map[string]string{
		"empty moves":     "",
		"odd length":      "0",
		"blocked move":    "0U",
		"off board":       "8D",
		"not solved":      "0D0U",
		"faster than cap": solvedIn(199), // (10+2)*15 = 180(最多 195)
	} {
		msg := player.fails(http.MethodPost, "/api/game/klotski/finish", map[string]any{
			"session_id": session.Id,
			"moves":      moves,
		})
		assert.Equal(t, invalid, msg, name)
	}
	assert.NotNil(t, player.ok(http.MethodGet, "/api/game/klotski/state", nil)["session"], "未通关不结算，对局保留")

	result := player.ok(http.MethodPost, "/api/game/klotski/finish", map[string]any{
		"session_id": session.Id,
		"moves":      solvedIn(15),
	})
	assert.EqualValues(t, 3, result["score"])
	assert.Equal(t, 2.0, result["reward"])
	assert.Equal(t, map[string]any{
		"difficulty": 3.0,
		"formation":  "hengdao",
		"moves":      15.0,
		"par":        116.0,
	}, result["detail"])

	again := player.ok(http.MethodPost, "/api/game/klotski/finish", map[string]any{
		"session_id": session.Id,
		"moves":      "0D",
	})
	assert.Equal(t, result, again, "重复提交返回第一次结算结果")
	assert.Nil(t, player.ok(http.MethodGet, "/api/game/klotski/state", nil)["session"])
	assert.Equal(t, 2.0, player.balance())
}
