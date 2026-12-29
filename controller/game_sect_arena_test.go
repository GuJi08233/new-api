package controller

import (
	"errors"
	"math"
	"net/http"
	"testing"

	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/wendao"
	"github.com/go-sql-driver/mysql"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

// 论剑：设了守擂阵容的宗门出现在别人的对手列表里；打败全部守擂弟子就赢，按 Elo 改双方积分，资源记进挑战方的宗门，
// 不发游戏币；重复结算不会再改积分。
func TestSectArenaChallengeMovesRatingsOnce(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	defender := env.player(0, gameTestIpA)
	attacker := env.player(0, gameTestIpB)
	path := "/api/game/wendao/sect/arena"

	view := sectView(t, defender, map[string]any{"action": "sync"})
	guard := view["disciples"].([]any)[0].(map[string]any)["id"]
	defender.fails(http.MethodPost, path+"/defense", map[string]any{"team": []any{guard, guard}})
	defender.fails(http.MethodPost, path+"/defense", map[string]any{"team": []any{99}})
	set := defender.ok(http.MethodPost, path+"/defense", map[string]any{"team": []any{guard}})
	assert.Equal(t, []any{guard}, set["lineup"])
	assert.Equal(t, float64(model.SectArenaStartRating), set["row"].(map[string]any)["rating"])

	view = sectView(t, attacker, map[string]any{"action": "sync"})
	first := view["disciples"].([]any)[0].(map[string]any)["id"]
	overview := attacker.ok(http.MethodGet, path, nil)
	assert.Nil(t, overview["me"])
	opponents := overview["opponents"].([]any)
	require.Len(t, opponents, 1)
	assert.Len(t, opponents[0].(map[string]any)["defenders"], 1)

	attacker.fails(http.MethodPost, path+"/start", map[string]any{"opponent": attacker.user.Id, "team": []any{first}})
	round := attacker.ok(http.MethodPost, path+"/start", map[string]any{"opponent": defender.user.Id, "team": []any{first}})
	initial, err := model.GetSectArena(attacker.user.Id)
	require.NoError(t, err)
	require.NotNil(t, initial)
	assert.Equal(t, model.SectArenaStartRating, initial.Rating)
	assert.Equal(t, float64(defender.user.Id), round["defender"])
	assert.Equal(t, float64(1), round["tournament"].(map[string]any)["rounds"])
	attacker.fails(http.MethodPost, path+"/start", map[string]any{"opponent": defender.user.Id, "team": []any{first}})

	ageSession(t, env, round["session_id"], 60)
	round = attacker.ok(http.MethodPost, path+"/action", puzzleAction(round, map[string]any{"action": "pick", "index": 0}))
	editSectTournament(t, env, round["session_id"], func(tour *wendao.Tournament) {
		tour.Opponent.Hp, tour.Intent = 1, wendao.MoveGuard
	})
	// 第一次记分失败应回滚整局；原样重交时再遇一次死锁，服务端可安全重试。
	attempts := 0
	require.NoError(t, env.db.Callback().Update().Before("gorm:update").Register("test:arena_score", func(tx *gorm.DB) {
		if _, ok := tx.Statement.Model.(*model.SectArena); !ok {
			return
		}
		attempts++
		switch attempts {
		case 1:
			tx.AddError(errors.New("arena unavailable"))
		case 2:
			tx.AddError(&mysql.MySQLError{Number: 1213})
		}
	}))
	strike := puzzleAction(round, map[string]any{"action": wendao.MoveStrike})
	require.Equal(t, http.StatusServiceUnavailable, attacker.send(http.MethodPost, path+"/action", strike).Code)
	playing, err := model.GetPlayingGameSession(attacker.user.Id, sectArenaGame)
	require.NoError(t, err)
	require.NotNil(t, playing)
	assert.EqualValues(t, round["version"], playing.Version)
	battles, err := model.ListSectArenaBattles(attacker.user.Id, 10)
	require.NoError(t, err)
	assert.Empty(t, battles)
	save, err := loadWendaoSave(attacker.user.Id)
	require.NoError(t, err)
	assert.Zero(t, save.Sect.Arena.Battles)

	finished := attacker.ok(http.MethodPost, path+"/action", strike)
	assert.Equal(t, model.GameSessionStatusFinished, finished["status"])
	detail := finished["result"].(map[string]any)["detail"].(map[string]any)
	assert.Equal(t, true, detail["champion"])
	assert.Equal(t, float64(4+8), detail["rep"])
	battle := finished["battle"].(map[string]any)
	assert.Equal(t, float64(16), battle["attacker_delta"])
	assert.Equal(t, float64(-16), battle["defender_delta"])
	assert.Equal(t, 0.0, attacker.balance(), "the arena never pays game coins")

	again := attacker.ok(http.MethodPost, path+"/action", puzzleAction(round, map[string]any{"action": "abandon"}))
	assert.Equal(t, finished["session_id"], again["session_id"])
	defenderRow, err := model.GetSectArena(defender.user.Id)
	require.NoError(t, err)
	assert.Equal(t, model.SectArenaStartRating-16, defenderRow.Rating)
	assert.Equal(t, 1, defenderRow.DefendLosses)
	attackerRow, err := model.GetSectArena(attacker.user.Id)
	require.NoError(t, err)
	assert.Equal(t, model.SectArenaStartRating+16, attackerRow.Rating)
	assert.Equal(t, 1, attackerRow.Wins)
	save, err = loadWendaoSave(attacker.user.Id)
	require.NoError(t, err)
	assert.Equal(t, attackerRow.Rating, save.Sect.Arena.SeasonPeak)
	assert.Equal(t, 1, save.Sect.Arena.SeasonWins)
	assert.Empty(t, attackerRow.Lineup, "an attacker without a defense cannot be challenged")

	view = sectView(t, attacker, map[string]any{"action": "sync"})
	assert.Equal(t, float64(4+8), view["res"].(map[string]any)["rep"])
	arena := view["arena"].(map[string]any)
	assert.Equal(t, float64(1), arena["battles"])
	assert.Equal(t, float64(1), arena["wins"])

	overview = defender.ok(http.MethodGet, path, nil)
	assert.Empty(t, overview["opponents"], "attackers without a defense are not listed")
	assert.Len(t, overview["battles"], 1)
}

// 论剑段位与月度赛季里程碑：GET 返回段位与四档赛季目标；POST /season/claim 幂等领取宗门资源/丹药/灵药，不发游戏币。
func TestSectArenaSeasonRanksAndClaimIdempotency(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	player := env.player(0, gameTestIpA)
	const path = "/api/game/wendao/sect/arena"

	sectView(t, player, map[string]any{"action": "sync"})
	overview := player.ok(http.MethodGet, path, nil)
	assert.Equal(t, "bronze", overview["rank"].(map[string]any)["key"])
	season := overview["season"].(map[string]any)
	assert.Equal(t, arenaSeason(), season["season"])
	assert.Len(t, season["goals"].([]any), 4)

	// 未达标不可领取，非法 goal 返回错误。
	player.fails(http.MethodPost, path+"/season/claim", map[string]any{"goal": 0})
	player.fails(http.MethodPost, path+"/season/claim", map[string]any{"goal": 5})
	player.fails(http.MethodPost, path+"/season/claim", map[string]any{"goal": 1, "request_id": "too-early"})

	// 写入本月 12 战 5 胜并设积分为 1180（黄金剑宗），核对四档均可领且幂等不重复入账。
	editSect(t, player, func(s *wendao.Sect) {
		s.Arena.Season = arenaSeason()
		s.Arena.SeasonBattles = 12
		s.Arena.SeasonWins = 5
		s.Arena.SeasonPeak = 1180
	})
	_, err := model.SetSectArenaDefense(player.user.Id, "[1]", 100)
	require.NoError(t, err)
	require.NoError(t, env.db.Model(&model.SectArena{}).Where("user_id = ?", player.user.Id).Update("rating", 1180).Error)

	overview = player.ok(http.MethodGet, path, nil)
	assert.Equal(t, "gold", overview["rank"].(map[string]any)["key"])
	assert.Equal(t, float64(1180), overview["season"].(map[string]any)["peak"])

	before := sectView(t, player, map[string]any{"action": "sync"})
	beforeStone := before["res"].(map[string]any)["stone"].(float64)

	claimed1 := player.ok(http.MethodPost, path+"/season/claim", map[string]any{"goal": 1, "request_id": "season-g1"})
	after1Stone := claimed1["sect"].(map[string]any)["res"].(map[string]any)["stone"].(float64)
	assert.Equal(t, beforeStone+300, after1Stone)
	assert.Equal(t, true, claimed1["season"].(map[string]any)["goals"].([]any)[0].(map[string]any)["claimed"])

	// 相同 request_id 重发返回 replayed 且不重复入账；换新 request_id 再领同一档被拒绝。
	replay1 := player.ok(http.MethodPost, path+"/season/claim", map[string]any{"goal": 1, "request_id": "season-g1"})
	assert.Equal(t, true, replay1["replayed"])
	assert.Equal(t, after1Stone, replay1["sect"].(map[string]any)["res"].(map[string]any)["stone"].(float64))
	player.fails(http.MethodPost, path+"/season/claim", map[string]any{"goal": 1, "request_id": "season-g1-dup"})

	claimed2 := player.ok(http.MethodPost, path+"/season/claim", map[string]any{"goal": 2, "request_id": "season-g2"})
	assert.Equal(t, float64(1), claimed2["sect"].(map[string]any)["pills"].(map[string]any)[wendao.PillQi])

	claimed3 := player.ok(http.MethodPost, path+"/season/claim", map[string]any{"goal": 3, "request_id": "season-g3"})
	assert.Equal(t, float64(1), claimed3["sect"].(map[string]any)["pills"].(map[string]any)[wendao.PillBreak])

	claimed4 := player.ok(http.MethodPost, path+"/season/claim", map[string]any{"goal": 4, "request_id": "season-g4"})
	assert.Equal(t, float64(1), claimed4["sect"].(map[string]any)["rare"].(map[string]any)[wendao.RareFruit])
	assert.Equal(t, 0.0, player.balance(), "arena season milestones never pay game coins")
}

func TestSectArenaRecordRollback(t *testing.T) {
	require.NoError(t, i18n.Init())
	const path = "/api/game/wendao/sect/arena"
	for _, tc := range []struct {
		name              string
		staleAfterPreview bool
		before, after     int
	}{
		{"clock behind save", false, 0, 1},
		{"save advances after preview", true, 0, 1},
		{"saturated battle count", true, math.MaxInt, math.MaxInt},
	} {
		t.Run(tc.name, func(t *testing.T) {
			env := newGameTestEnv(t, sectSettings())
			defender, attacker := env.player(0, gameTestIpA), env.player(0, gameTestIpB)
			foundTestSect(t, defender)
			foundTestSect(t, attacker)
			guard := saveOf(t, defender).Sect.Disciples[0].Id
			defender.ok(http.MethodPost, path+"/defense", map[string]any{"team": []int{guard}})
			first := saveOf(t, attacker).Sect.Disciples[0].Id
			round := attacker.ok(http.MethodPost, path+"/start", map[string]any{"opponent": defender.user.Id, "team": []int{first}})
			request := puzzleAction(round, map[string]any{"action": "abandon"})
			if tc.before != 0 {
				editSect(t, attacker, func(s *wendao.Sect) { s.Arena.Battles = tc.before })
			}
			original := wendaoSaveRow(t, attacker)
			editSect(t, attacker, func(s *wendao.Sect) { s.Last += 3600 })
			before := wendaoSaveRow(t, attacker)
			defense, err := model.GetSectArena(defender.user.Id)
			require.NoError(t, err)
			attack, err := model.GetSectArena(attacker.user.Id)
			require.NoError(t, err)

			const callback = "arena-old-preview"
			if tc.staleAfterPreview {
				// 模拟预览读取旧版本，事务加锁后才看到领先于结算时钟的存档。
				require.NoError(t, env.db.Callback().Query().After("gorm:query").Register(callback, func(tx *gorm.DB) {
					_, locked := tx.Statement.ConnPool.(gorm.TxCommitter)
					if row, ok := tx.Statement.Dest.(*model.GameSave); ok && !locked {
						row.Data = original.Data
					}
				}))
			}
			response := attacker.send(http.MethodPost, path+"/action", request)
			if tc.staleAfterPreview {
				require.NoError(t, env.db.Callback().Query().Remove(callback))
			}
			assert.Equal(t, http.StatusServiceUnavailable, response.Code)
			playing, err := model.GetPlayingGameSession(attacker.user.Id, sectArenaGame)
			require.NoError(t, err)
			require.NotNil(t, playing)
			assert.EqualValues(t, round["version"], playing.Version)
			assert.Equal(t, before, wendaoSaveRow(t, attacker))
			battles, err := model.ListSectArenaBattles(attacker.user.Id, 10)
			require.NoError(t, err)
			assert.Empty(t, battles)
			for _, expected := range []*model.SectArena{defense, attack} {
				got, err := model.GetSectArena(expected.UserId)
				require.NoError(t, err)
				assert.Equal(t, expected, got)
			}

			// 时钟恢复后，零胜认输虽然没有资源，也应正常记战绩、退丹并结算双方评分。
			editSect(t, attacker, func(s *wendao.Sect) { s.Last -= 3600 })
			done := attacker.ok(http.MethodPost, path+"/action", request)
			assert.Equal(t, model.GameSessionStatusFinished, done["status"])
			detail := done["result"].(map[string]any)["detail"].(map[string]any)
			assert.Zero(t, detail["stone"])
			assert.Zero(t, detail["rep"])
			s := saveOf(t, attacker).Sect
			assert.Equal(t, tc.after, s.Arena.Battles)
			assert.Equal(t, 1, s.Arena.SeasonBattles)
			assert.Equal(t, 1, s.Arena.DayRuns)
			assert.Equal(t, 2, s.Pills[wendao.PillHeal])
			battles, err = model.ListSectArenaBattles(attacker.user.Id, 10)
			require.NoError(t, err)
			require.Len(t, battles, 1)
			assert.Equal(t, -16, battles[0].AttackerDelta)
			assert.Equal(t, 16, battles[0].DefenderDelta)
		})
	}
}
