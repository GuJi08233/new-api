package controller

import (
	"net/http"
	"strings"
	"testing"
	"testing/synctest"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/pkg/wendao"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const mentorActionPath = "/api/game/wendao/sect/action"

func TestSectMentorActionReceiptsAndIsolation(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	// 固定结算时间，区分日常产出和敬师微礼。
	synctest.Test(t, func(t *testing.T) {
		for _, style := range []string{"dao", "body", "craft"} {
			player := env.player(7, gameTestIpA)
			id := prepareOutpostSect(t, player)
			before := saveOf(t, player)
			day := time.Now().UTC().Format(time.DateOnly)
			req := map[string]any{"action": "mentor_teach", "disciple": id, "style": style,
				"request_id": "teach-1", "expected_day": day}
			first := player.ok(http.MethodPost, mentorActionPath, req)
			assert.NotContains(t, first, "balance")
			assert.NotContains(t, first, "rift")
			view := first["sect"].(map[string]any)["mentor_teaching"].(map[string]any)
			assert.Equal(t, true, view["taught_today"])
			assert.Equal(t, day, view["day"])
			records := view["records"].([]any)
			require.Len(t, records, 1)
			assert.Equal(t, style, records[0].(map[string]any)["style"])
			assert.EqualValues(t, id, records[0].(map[string]any)["disciple_id"])
			after := saveOf(t, player)
			require.NotNil(t, after.Receipt("teach-1"))
			want := before.Sect.Res
			if style == "craft" {
				want.Stone += 30
				want.Herb += 12
			}
			assert.Equal(t, want, after.Sect.Res)
			assert.Equal(t, before.Rift, after.Rift)
			assert.Equal(t, before.AbyssLoot, after.AbyssLoot)

			row := wendaoSaveRow(t, player)
			replay := player.ok(http.MethodPost, mentorActionPath, req)
			assert.Equal(t, true, replay["replayed"])
			assert.Empty(t, replay["events"])
			assert.Equal(t, view, replay["sect"].(map[string]any)["mentor_teaching"])
			req["disciple"] = before.Sect.Disciples[1].Id
			assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoRequestReused),
				player.fails(http.MethodPost, mentorActionPath, req))
			req["request_id"] = "teach-2"
			assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameSectUnavailable),
				player.fails(http.MethodPost, mentorActionPath, req))
			assert.Equal(t, row, wendaoSaveRow(t, player))
			assert.Equal(t, 7.0, player.balance())
		}
	})
}

func TestSectMentorInvalidRequestsDoNotSpendDailyUse(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	player := env.player(0, gameTestIpA)
	foundTestSect(t, player)
	s := sectOf(t, player)
	id, departed := s.Disciples[0].Id, s.Disciples[1].Id
	player.ok(http.MethodPost, mentorActionPath, map[string]any{"action": "dismiss", "disciple": departed})
	before := wendaoSaveRow(t, player)
	for _, req := range []map[string]any{
		{"disciple": id, "style": "dao"},
		{"disciple": id, "style": "dao", "request_id": "  "},
		{"disciple": id, "style": "dao", "request_id": strings.Repeat("a", 65)},
		{"style": "dao", "request_id": "retry"},
		{"disciple": departed, "style": "dao", "request_id": "retry"},
		{"disciple": id, "request_id": "retry"},
		{"disciple": id, "style": "coins", "request_id": "retry"},
		{"disciple": id, "style": "dao", "expected_day": "1999-01-01", "request_id": "retry"},
	} {
		req["action"] = "mentor_teach"
		player.fails(http.MethodPost, mentorActionPath, req)
	}
	assert.Equal(t, before, wendaoSaveRow(t, player))
	player.ok(http.MethodPost, mentorActionPath, map[string]any{
		"action": "mentor_teach", "disciple": id, "style": "dao", "request_id": "retry",
	})
	assert.Equal(t, 1, sectOf(t, player).Disciples[0].Insight)
	confirmed := wendaoSaveRow(t, player)
	message := player.fails(http.MethodPost, mentorActionPath, map[string]any{
		"action": "mentor_teach", "disciple": id, "style": "craft", "request_id": "retry",
	})
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoRequestReused), message)
	assert.Equal(t, confirmed, wendaoSaveRow(t, player))
}

func TestSectMentorWaitsForActiveFighters(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	player := env.player(0, gameTestIpA)
	id := prepareOutpostSect(t, player)
	req := map[string]any{"action": "mentor_teach", "disciple": id, "style": "body", "request_id": "waiting"}
	editWendao(t, player, func(save *wendao.Save) {
		save.Hero.Battle = &wendao.HeroBattle{Team: []int{id}, Fight: &wendao.Duel{Issued: common.GetTimestamp()}}
	})
	before := wendaoSaveRow(t, player)
	player.fails(http.MethodPost, mentorActionPath, req)
	assert.Equal(t, before, wendaoSaveRow(t, player))
	editWendao(t, player, func(save *wendao.Save) { save.Hero.Battle = nil })
	round := player.ok(http.MethodPost, "/api/game/wendao/sect/tournament/start", map[string]any{"team": []int{id}})
	before = wendaoSaveRow(t, player)
	player.fails(http.MethodPost, mentorActionPath, req)
	assert.Equal(t, before, wendaoSaveRow(t, player))
	player.ok(http.MethodPost, "/api/game/wendao/sect/tournament/action", puzzleAction(round, map[string]any{"action": "abandon"}))
	player.ok(http.MethodPost, mentorActionPath, req)
	assert.Greater(t, sectOf(t, player).Disciples[0].MoraleUntil, common.GetTimestamp())
}

func TestSectMentorArenaOccupiesOnlyTheAttacker(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	attacker, defender := env.player(0, gameTestIpA), env.player(0, gameTestIpB)
	fighter := prepareOutpostSect(t, attacker)
	shadow := prepareOutpostSect(t, defender)
	defender.ok(http.MethodPost, "/api/game/wendao/sect/arena/defense", map[string]any{"team": []int{shadow}})
	attacker.ok(http.MethodPost, "/api/game/wendao/sect/arena/start", map[string]any{
		"team": []int{fighter}, "opponent": defender.user.Id,
	})
	before := wendaoSaveRow(t, attacker)
	message := attacker.fails(http.MethodPost, mentorActionPath, map[string]any{
		"action": "mentor_teach", "disciple": fighter, "style": "dao", "request_id": "attack",
	})
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameSectUnavailable), message)
	assert.Equal(t, before, wendaoSaveRow(t, attacker))
	defender.ok(http.MethodPost, mentorActionPath, map[string]any{
		"action": "mentor_teach", "disciple": shadow, "style": "dao", "request_id": "defense",
	})
	assert.Equal(t, 1, sectOf(t, defender).Disciples[0].Insight)
}
