package controller

import (
	"fmt"
	"net/http"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/wordle"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const wordlePath = "/api/game/wordle"

func wordleTestEnv(t *testing.T) *gameTestEnv {
	t.Helper()
	require.NoError(t, i18n.Init())
	return newGameTestEnv(t, gameSetting(func(s *operation_setting.GameSetting) {
		s.Wordle = operation_setting.SkillRule{Enabled: true, DailyRewards: 3, Tiers: []operation_setting.RewardTier{{Score: 1, Coins: 1}, {Score: 2, Coins: 2}, {Score: 3, Coins: 3}}}
	}))
}

func TestWordlePrivateUntilWin(t *testing.T) {
	env := wordleTestEnv(t)
	player := env.player(0, gameTestIpA)
	other := env.player(0, gameTestIpB)
	player.ok(http.MethodGet, wordlePath, nil)
	for _, level := range []int{0, 4} {
		player.fails(http.MethodPost, wordlePath+"/start", map[string]any{"difficulty": level})
	}
	start := player.ok(http.MethodPost, wordlePath+"/start", map[string]any{"difficulty": 2, "answer": "zzzzz"})
	assert.Equal(t, []any{}, start["guesses"])
	game, err := wordle.New(2, sessionSeed(t, env, start["session_id"]))
	require.NoError(t, err)
	answer := game.State.Answer
	url := fmt.Sprintf("%s/state?session_id=%v", wordlePath, start["session_id"])
	other.fails(http.MethodGet, url, nil)
	other.fails(http.MethodPost, wordlePath+"/guess", puzzleAction(start, map[string]any{"word": answer}))
	player.fails(http.MethodPost, wordlePath+"/guess", map[string]any{"session_id": start["session_id"], "word": answer})
	for _, invalid := range []string{"a", "zzzzz", "a!ple", " apple"} {
		res := player.call(http.MethodPost, wordlePath+"/guess", puzzleAction(start, map[string]any{"word": invalid}))
		assert.Equal(t, false, res["success"])
		assert.Equal(t, i18n.MsgWordleInvalid, res["code"])
	}
	wrong := "crane"
	if answer == wrong {
		wrong = "apple"
	}
	step := player.ok(http.MethodPost, wordlePath+"/guess", puzzleAction(start, map[string]any{"word": wrong, "score": 3, "won": true}))
	assert.EqualValues(t, 1, step["version"])
	assert.Equal(t, wordle.Playing, step["status"])
	assert.Equal(t, gameMessage(i18n.MsgGameRoundChanged), player.fails(http.MethodPost, wordlePath+"/guess", puzzleAction(start, map[string]any{"word": answer})))
	restored := player.ok(http.MethodGet, wordlePath+"/state", nil)["session"]
	assert.Equal(t, step, restored)
	assert.Equal(t, step, player.ok(http.MethodGet, url, nil)["session"])
	for _, v := range []any{start, step, restored} {
		data, err := common.Marshal(v)
		require.NoError(t, err)
		for _, field := range []string{`"answer"`, `"seed"`, `"state"`, `"result"`, `:"` + answer + `"`} {
			assert.NotContains(t, string(data), field)
		}
	}
	body := puzzleAction(step, map[string]any{"word": answer})
	won := player.ok(http.MethodPost, wordlePath+"/guess", body)
	assert.Equal(t, wordle.Won, won["status"])
	assert.Equal(t, answer, won["answer"])
	assert.Equal(t, []any{2., 2., 2., 2., 2.}, won["feedback"])
	assert.EqualValues(t, 2, won["version"])
	result := won["result"].(map[string]any)
	assert.EqualValues(t, 2, result["score"])
	assert.EqualValues(t, 2, result["reward"])
	assert.Equal(t, won, player.ok(http.MethodPost, wordlePath+"/guess", body))
	assert.Equal(t, won, player.ok(http.MethodGet, url, nil)["session"])
	assert.Nil(t, player.ok(http.MethodGet, wordlePath+"/state", nil)["session"])
	assert.Equal(t, 2., player.balance())
}

func TestGameWordleHardHintsAndLastTurn(t *testing.T) {
	env := wordleTestEnv(t)
	player := env.player(0, gameTestIpA)
	data, err := common.Marshal(wordle.State{Difficulty: 3, Answer: "apple"})
	require.NoError(t, err)
	session, err := model.CreateGameSession(player.user.Id, gameWordle, 1, string(data))
	require.NoError(t, err)
	view := player.ok(http.MethodPost, wordlePath+"/guess", map[string]any{"session_id": session.Id, "version": 0, "word": "ALLEY"})
	assert.Equal(t, []any{2., 1., 0., 1., 0.}, view["feedback"])
	assert.Equal(t, map[string]any{"a": 2., "l": 1., "e": 1., "y": 0.}, view["keyboard"])
	for word, code := range map[string]string{"eagle": i18n.MsgWordleGreen, "actor": i18n.MsgWordlePresent} {
		res := player.call(http.MethodPost, wordlePath+"/guess", puzzleAction(view, map[string]any{"word": word}))
		assert.Equal(t, false, res["success"])
		assert.Equal(t, code, res["code"])
		assert.Equal(t, gameMessage(code), res["message"])
	}
	assert.Equal(t, view, player.ok(http.MethodGet, wordlePath+"/state", nil)["session"])
	for i := 2; i <= 6; i++ {
		assert.NotContains(t, view, "answer")
		view = player.ok(http.MethodPost, wordlePath+"/guess", puzzleAction(view, map[string]any{"word": "angle"}))
		assert.Len(t, view["guesses"], i)
	}
	assert.Equal(t, wordle.Lost, view["status"])
	assert.Equal(t, "apple", view["answer"])
	assert.EqualValues(t, 0, view["result"].(map[string]any)["score"])
	assert.EqualValues(t, 0, view["result"].(map[string]any)["reward"])
	assert.Equal(t, view, player.ok(http.MethodPost, wordlePath+"/guess", puzzleAction(view, map[string]any{"word": "apple"})))
	assert.Equal(t, 0., player.balance())
}

func TestWordleExpiryAndSwitch(t *testing.T) {
	env := wordleTestEnv(t)
	player := env.player(0, gameTestIpA)
	start := player.ok(http.MethodPost, wordlePath+"/start", map[string]any{"difficulty": 1})
	ageSession(t, env, start["session_id"], skillSessionTTL+1)
	assert.Nil(t, player.ok(http.MethodGet, wordlePath+"/state", nil)["session"])
	body := puzzleAction(start, map[string]any{"word": "apple"})
	assert.Equal(t, gameMessage(i18n.MsgGameSessionExpired), player.fails(http.MethodPost, wordlePath+"/guess", body))
	disabled := operation_setting.GetGameSetting().Clone()
	disabled.Wordle.Enabled = false
	operation_setting.SetGameSettingForTest(disabled)
	assert.Equal(t, gameMessage(i18n.MsgGamePlayDisabled), player.fails(http.MethodGet, wordlePath+"/state", nil))
	assert.Equal(t, gameMessage(i18n.MsgGamePlayDisabled), player.fails(http.MethodPost, wordlePath+"/guess", body))
}
