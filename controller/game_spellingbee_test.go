package controller

import (
	"fmt"
	"net/http"
	"strings"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/spellingbee"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const spellingBeePath = "/api/game/spellingbee"

func spellingBeeTestEnv(t *testing.T) *gameTestEnv {
	t.Helper()
	require.NoError(t, i18n.Init())
	return newGameTestEnv(t, gameSetting(func(s *operation_setting.GameSetting) {
		s.SpellingBee.Enabled = true
	}))
}

func TestSpellingBeePrivateDictionaryAndScoring(t *testing.T) {
	env := spellingBeeTestEnv(t)
	player := env.player(0, gameTestIpA)
	other := env.player(0, gameTestIpB)
	info := player.ok(http.MethodGet, spellingBeePath, nil)
	rule := info["rule"].(map[string]any)
	assert.EqualValues(t, 1, rule["daily_rewards"])
	assert.EqualValues(t, 180, rule["min_seconds_per_coin"])
	start := player.ok(http.MethodPost, spellingBeePath+"/start", map[string]any{"score": 9999})
	game, err := spellingbee.New(sessionSeed(t, env, start["session_id"]))
	require.NoError(t, err)
	assert.Equal(t, game.State.Center, start["center_letter"])
	assert.Len(t, start["outer_letters"], 6)
	assert.EqualValues(t, len(game.State.Words), start["word_count"])
	assert.EqualValues(t, 0, start["score"])
	assert.Empty(t, start["found_words"])
	require.Len(t, start["tiers"], 6)
	for _, tier := range start["tiers"].([]any) {
		row := tier.(map[string]any)
		percent := int(row["percent"].(float64))
		assert.EqualValues(t, (game.State.MaxScore*percent+99)/100, row["score"])
	}

	statePath := fmt.Sprintf("%s/state?session_id=%v", spellingBeePath, start["session_id"])
	word := game.State.Words[0]
	body := puzzleAction(start, map[string]any{"word": word, "score": 9999})
	other.fails(http.MethodGet, statePath, nil)
	other.fails(http.MethodPost, spellingBeePath+"/guess", body)
	other.fails(http.MethodPost, spellingBeePath+"/finish", body)
	for _, endpoint := range []string{"/guess", "/finish"} {
		player.fails(http.MethodPost, spellingBeePath+endpoint, map[string]any{"session_id": start["session_id"], "word": word})
	}
	for _, invalid := range []struct{ word, code string }{
		{"cat", i18n.MsgSpellingBeeTooShort},
		{strings.Repeat(game.State.Outer[0], 4), i18n.MsgSpellingBeeMissingCenter},
		{game.State.Center + "123", i18n.MsgSpellingBeeInvalidLetter},
		{strings.Repeat(game.State.Center, 4), i18n.MsgSpellingBeeNotInWordList},
	} {
		res := player.call(http.MethodPost, spellingBeePath+"/guess", puzzleAction(start, map[string]any{"word": invalid.word}))
		assert.Equal(t, false, res["success"])
		assert.Equal(t, invalid.code, res["code"])
	}
	step := player.ok(http.MethodPost, spellingBeePath+"/guess", body)
	require.NoError(t, game.Guess(word))
	assert.EqualValues(t, 1, step["version"])
	assert.EqualValues(t, game.State.Score, step["score"])
	assert.Len(t, step["found_words"], 1)
	assert.Equal(t, gameMessage(i18n.MsgGameRoundChanged), player.fails(http.MethodPost, spellingBeePath+"/guess", body))
	assert.Equal(t, gameMessage(i18n.MsgGameRoundChanged), player.fails(http.MethodPost, spellingBeePath+"/finish", body))
	duplicate := player.call(http.MethodPost, spellingBeePath+"/guess", puzzleAction(step, map[string]any{"word": strings.ToUpper(word)}))
	assert.Equal(t, false, duplicate["success"])
	assert.Equal(t, i18n.MsgSpellingBeeDuplicate, duplicate["code"])
	state := player.ok(http.MethodGet, statePath, nil)["session"]
	assert.Equal(t, step, state)
	assert.Equal(t, step, player.ok(http.MethodGet, spellingBeePath+"/state", nil)["session"])
	for _, view := range []map[string]any{start, step} {
		for _, private := range []string{"words", "answer", "seed", "puzzle_id", "state", "missing_pangrams"} {
			assert.NotContains(t, view, private)
		}
		data, err := common.Marshal(view)
		require.NoError(t, err)
		for _, answer := range game.State.Words {
			if answer != word || view["version"] == start["version"] {
				assert.NotContains(t, string(data), `"`+answer+`"`)
			}
		}
	}
}

func TestSpellingBeeFinishRejectsForgedScoreAndIdleTime(t *testing.T) {
	env := spellingBeeTestEnv(t)
	player := env.player(0, gameTestIpA)
	start := player.ok(http.MethodPost, spellingBeePath+"/start", nil)
	game, err := spellingbee.New(sessionSeed(t, env, start["session_id"]))
	require.NoError(t, err)
	idleSince := common.GetTimestamp() - 600
	require.NoError(t, env.db.Model(&model.GameSession{}).Where("id = ?", start["session_id"]).
		Updates(map[string]any{"played_at": idleSince, "created_at": idleSince}).Error)
	body := puzzleAction(start, map[string]any{"score": 9999, "seconds": 600, "found_words": game.State.Words})
	finished := player.ok(http.MethodPost, spellingBeePath+"/finish", body)
	assert.EqualValues(t, 0, finished["score"])
	assert.Empty(t, finished["found_words"])
	result := finished["result"].(map[string]any)
	assert.EqualValues(t, 0, result["score"])
	assert.EqualValues(t, 0, result["reward"])
	assert.EqualValues(t, 0, result["progress"].(map[string]any)["seconds_today"])
	for _, word := range game.MissingPangrams() {
		assert.Contains(t, finished["missing_pangrams"], word)
	}
	assert.Equal(t, finished, player.ok(http.MethodPost, spellingBeePath+"/finish", body))
	assert.Nil(t, player.ok(http.MethodGet, spellingBeePath+"/state", nil)["session"])
	state := player.ok(http.MethodGet, fmt.Sprintf("%s/state?session_id=%v", spellingBeePath, start["session_id"]), nil)
	assert.Equal(t, finished, state["session"])
	assert.Zero(t, player.balance())
}

func TestSpellingBeeGeniusWithoutEnoughTimeCannotCollect(t *testing.T) {
	env := spellingBeeTestEnv(t)
	player := env.player(0, gameTestIpA)
	round := player.ok(http.MethodPost, spellingBeePath+"/start", nil)
	game, err := spellingbee.New(sessionSeed(t, env, round["session_id"]))
	require.NoError(t, err)
	var last map[string]any
	for _, word := range game.State.Words {
		last = puzzleAction(round, map[string]any{"word": word, "seconds": 9999})
		round = player.ok(http.MethodPost, spellingBeePath+"/guess", last)
		if round["status"] == spellingbee.Finished {
			break
		}
	}
	require.Equal(t, spellingbee.Finished, round["status"])
	assert.Equal(t, "Genius", round["rank"].(map[string]any)["name"])
	result := round["result"].(map[string]any)
	assert.GreaterOrEqual(t, result["score"].(float64), 100.0)
	assert.EqualValues(t, 0, result["reward"])
	assert.Equal(t, model.GameRewardLimitedByTime, result["limited_by"])
	assert.Equal(t, round, player.ok(http.MethodPost, spellingBeePath+"/guess", last))
	assert.Equal(t, round, player.ok(http.MethodPost, spellingBeePath+"/finish", last))
	assert.Zero(t, player.balance())
}

func TestSpellingBeeEarnedRewardIsIdempotent(t *testing.T) {
	env := spellingBeeTestEnv(t)
	player := env.player(0, gameTestIpA)
	round := player.ok(http.MethodPost, spellingBeePath+"/start", nil)
	game, err := spellingbee.New(sessionSeed(t, env, round["session_id"]))
	require.NoError(t, err)
	// Simulate three full thinking intervals on real moves without sleeping.
	ageSession(t, env, round["session_id"], 180)
	for i, word := range game.State.Words {
		if i < 3 {
			require.NoError(t, env.db.Model(&model.GameSession{}).Where("id = ?", round["session_id"]).
				Update("played_at", common.GetTimestamp()-60).Error)
		}
		round = player.ok(http.MethodPost, spellingBeePath+"/guess", puzzleAction(round, map[string]any{"word": word}))
		if round["score"].(float64) >= 100 {
			break
		}
	}
	body := puzzleAction(round, map[string]any{"score": 9999})
	finished := player.ok(http.MethodPost, spellingBeePath+"/finish", body)
	result := finished["result"].(map[string]any)
	assert.Equal(t, round["score"], result["score"])
	assert.EqualValues(t, 1, result["reward"])
	assert.EqualValues(t, 1, result["progress"].(map[string]any)["rewards_today"])
	assert.Equal(t, finished, player.ok(http.MethodPost, spellingBeePath+"/finish", body))
	assert.Equal(t, 1.0, player.balance())

	// A second qualifying game has its own ID but shares the daily reward cap.
	round = player.ok(http.MethodPost, spellingBeePath+"/start", nil)
	game, err = spellingbee.New(sessionSeed(t, env, round["session_id"]))
	require.NoError(t, err)
	for _, word := range game.State.Words {
		round = player.ok(http.MethodPost, spellingBeePath+"/guess", puzzleAction(round, map[string]any{"word": word}))
		if round["status"] == spellingbee.Finished {
			break
		}
	}
	require.Equal(t, spellingbee.Finished, round["status"])
	result = round["result"].(map[string]any)
	assert.EqualValues(t, 0, result["reward"])
	assert.Equal(t, model.GameRewardLimitedByDaily, result["limited_by"])
	assert.Equal(t, 1.0, player.balance())
}

func TestSpellingBeeExpiredAndTamperedSession(t *testing.T) {
	env := spellingBeeTestEnv(t)
	player := env.player(0, gameTestIpA)
	start := player.ok(http.MethodPost, spellingBeePath+"/start", nil)
	body := puzzleAction(start, nil)
	ageSession(t, env, start["session_id"], skillSessionTTL+1)
	player.fails(http.MethodPost, spellingBeePath+"/finish", body)
	assert.Nil(t, player.ok(http.MethodGet, spellingBeePath+"/state", nil)["session"])

	start = player.ok(http.MethodPost, spellingBeePath+"/start", nil)
	var session model.GameSession
	require.NoError(t, env.db.First(&session, int(start["session_id"].(float64))).Error)
	var state map[string]any
	require.NoError(t, common.UnmarshalJsonStr(session.State, &state))
	assert.NotContains(t, state, "words")
	state["score"] = 9999
	data, err := common.Marshal(state)
	require.NoError(t, err)
	require.NoError(t, env.db.Model(&session).Update("state", string(data)).Error)
	player.fails(http.MethodPost, spellingBeePath+"/finish", puzzleAction(start, nil))
	assert.Zero(t, player.balance())
}
