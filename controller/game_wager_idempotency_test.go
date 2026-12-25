package controller

import (
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/baccarat"
	"github.com/QuantumNous/new-api/pkg/scratch"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestWagerOneShotEndpointsIdempotencyAndConflict(t *testing.T) {
	require.NoError(t, i18n.Init())
	day := gameCenterDay()

	type caseSpec struct {
		name      string
		game      string
		path      string
		setup     func(t *testing.T)
		body      map[string]any
		conflict  map[string]any
		checkKeys []string
		auditText string
	}

	cases := []caseSpec{
		{
			name: "slots",
			game: gameSlots,
			path: "/api/game/slots/spin",
			setup: func(t *testing.T) {
				stopSlotsAt(t, [3]int{0, 0, 0})
			},
			body:      map[string]any{"bet": 20, "request_id": "idem-slots-1"},
			conflict:  map[string]any{"bet": 10, "request_id": "idem-slots-1"},
			checkKeys: []string{"bet", "win", "net", "stops", "line", "multiplier", "matched"},
		},
		{
			name: "wheel_paid",
			game: gameWheel,
			path: "/api/game/wheel/spin",
			setup: func(t *testing.T) {
				stopWheelAt(t, 0)
			},
			body:      map[string]any{"free": false, "day": day, "request_id": "idem-wheel-paid-1"},
			conflict:  map[string]any{"free": true, "day": day, "request_id": "idem-wheel-paid-1"},
			checkKeys: []string{"bet", "win", "net", "free", "day", "segment", "multiplier"},
			auditText: "游戏大奖%",
		},
		{
			name: "plinko",
			game: gamePlinko,
			path: "/api/game/plinko/drop",
			setup: func(t *testing.T) {
				dropPlinkoAlong(t, 0)
			},
			body:      map[string]any{"stake": 10, "request_id": "idem-plinko-1"},
			conflict:  map[string]any{"stake": 1, "request_id": "idem-plinko-1"},
			checkKeys: []string{"bet", "win", "net", "stake", "path", "slot"},
			auditText: "游戏大奖%",
		},
		{
			name: "dice",
			game: gameDice,
			path: "/api/game/dice/roll",
			setup: func(t *testing.T) {
				rollDiceAt(t, 12)
			},
			body:      map[string]any{"bet": 20, "multiplier": 10, "direction": "under", "request_id": "idem-dice-1"},
			conflict:  map[string]any{"bet": 20, "multiplier": 10, "direction": "over", "request_id": "idem-dice-1"},
			checkKeys: []string{"bet", "win", "net", "roll", "threshold", "multiplier", "direction", "won"},
			auditText: "游戏大奖%",
		},
		{
			name: "roulette",
			game: gameRoulette,
			path: "/api/game/roulette/spin",
			setup: func(t *testing.T) {
				spinRouletteAt(t, 7)
			},
			body:      map[string]any{"bets": []map[string]any{{"type": "red", "value": 0, "amount": 5}}, "request_id": "idem-roulette-1"},
			conflict:  map[string]any{"bets": []map[string]any{{"type": "black", "value": 0, "amount": 5}}, "request_id": "idem-roulette-1"},
			checkKeys: []string{"bet", "win", "net", "number", "color", "bets"},
		},
		{
			name: "scratch",
			game: gameScratch,
			path: "/api/game/scratch/buy",
			setup: func(t *testing.T) {
				sellScratchTicket(t, scratch.Ticket{
					Multiple: 100,
					Cells:    [scratch.CellCount]int{100, 50, 100, 20, 100, 50, 1, 2, 3},
				})
			},
			body:      map[string]any{"price": 5, "request_id": "idem-scratch-1"},
			conflict:  map[string]any{"price": 1, "request_id": "idem-scratch-1"},
			checkKeys: []string{"bet", "win", "net", "price", "cells", "prize"},
			auditText: "游戏大奖%",
		},
		{
			name: "baccarat",
			game: gameBaccarat,
			path: "/api/game/baccarat/deal",
			setup: func(t *testing.T) {
				dealBaccaratAs(t, baccarat.Result{
					Player: baccarat.Hand{Total: 9},
					Banker: baccarat.Hand{Total: 7},
					Winner: baccarat.Player,
				})
			},
			body:      map[string]any{"bets": []map[string]any{{"spot": "player", "amount": 10}}, "request_id": "idem-baccarat-1"},
			conflict:  map[string]any{"bets": []map[string]any{{"spot": "banker", "amount": 10}}, "request_id": "idem-baccarat-1"},
			checkKeys: []string{"bet", "win", "net", "round", "bets"},
		},
		{
			name: "keno",
			game: gameKeno,
			path: "/api/game/keno/play",
			setup: func(t *testing.T) {
				drawKenoAs(t, []int{1, 2, 3, 4, 5, 6, 7, 8, 9, 10})
			},
			body:      map[string]any{"bet": 5, "picks": []int{1, 2, 3}, "request_id": "idem-keno-1"},
			conflict:  map[string]any{"bet": 5, "picks": []int{1, 2, 4}, "request_id": "idem-keno-1"},
			checkKeys: []string{"bet", "win", "net", "drawn", "hits", "multiplier"},
			auditText: "游戏大奖%",
		},
		{
			name: "horserace",
			game: gameHorserace,
			path: "/api/game/horserace/race",
			setup: func(t *testing.T) {
				raceHorsesAs(t, []int{2, 0, 1, 3, 4, 5})
			},
			body:      map[string]any{"bets": []map[string]any{{"kind": "win", "horse": 2, "amount": 5}}, "request_id": "idem-horserace-1"},
			conflict:  map[string]any{"bets": []map[string]any{{"kind": "place", "horse": 2, "amount": 5}}, "request_id": "idem-horserace-1"},
			checkKeys: []string{"bet", "win", "net", "order", "bets"},
		},
	}

	env := newGameTestEnv(t, gameSetting(func(s *operation_setting.GameSetting) {
		s.Slots = operation_setting.WagerRule{Enabled: true, MaxBet: 100}
		s.Wheel = operation_setting.WheelRule{Enabled: true, FreeSpins: 1, SpinCost: 5}
		s.Plinko = operation_setting.WagerRule{Enabled: true, MaxBet: 100}
		s.Dice = operation_setting.WagerRule{Enabled: true, MaxBet: 100, RtpPercent: 96}
		s.Roulette = operation_setting.WagerRule{Enabled: true, MaxBet: 100}
		s.Scratch = operation_setting.WagerRule{Enabled: true, MaxBet: 20}
		s.Baccarat = operation_setting.WagerRule{Enabled: true, MaxBet: 100}
		s.Keno = operation_setting.WagerRule{Enabled: true, MaxBet: 100}
		s.Horserace = operation_setting.WagerRule{Enabled: true, MaxBet: 100}
	}))

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			player := env.player(200, gameTestIpA)
			tc.setup(t)

			first := player.ok(http.MethodPost, tc.path, tc.body)
			assert.Equal(t, false, first["replayed"])
			assert.NotEmpty(t, first["session_id"])
			balanceAfterFirst := player.balance()

			// 修改服务端随机源后再按同一 request_id 重放，确认直接返回首次结果而不重掷、不重复扣款或加款。
			replay := player.ok(http.MethodPost, tc.path, tc.body)
			assert.Equal(t, true, replay["replayed"])
			assert.Equal(t, first["session_id"], replay["session_id"])
			assert.Equal(t, first["balance"], replay["balance"])
			assert.Equal(t, balanceAfterFirst, player.balance())
			assert.Equal(t, first["net_today"], replay["net_today"])
			assert.Equal(t, first["plays_today"], replay["plays_today"])
			for _, key := range tc.checkKeys {
				assert.Equal(t, first[key], replay[key], "replayed field %s must match first response", key)
			}

			var sessionCount, logCount int64
			require.NoError(t, env.db.Model(&model.GameSession{}).Where("user_id = ? AND game = ?", player.user.Id, tc.game).Count(&sessionCount).Error)
			require.NoError(t, env.db.Model(&model.GameCoinLog{}).Where("user_id = ? AND type = ?", player.user.Id, model.GameCoinLogTypeGameWager).Count(&logCount).Error)
			assert.EqualValues(t, 1, sessionCount)
			assert.EqualValues(t, 1, logCount)

			if tc.auditText != "" {
				var auditCount int64
				require.NoError(t, env.db.Model(&model.Log{}).Where("user_id = ? AND type = ? AND content LIKE ?", player.user.Id, model.LogTypeSystem, tc.auditText).Count(&auditCount).Error)
				assert.EqualValues(t, 1, auditCount, "replayed request must not duplicate win audit logs")
			}

			conflictMsg := player.fails(http.MethodPost, tc.path, tc.conflict)
			assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameRequestReused), conflictMsg)
			assert.Equal(t, balanceAfterFirst, player.balance())

			for _, badId := range []string{"bad request id!", strings.Repeat("a", maxGameRequestIdLen+1)} {
				badBody := make(map[string]any, len(tc.body))
				for k, v := range tc.body {
					badBody[k] = v
				}
				badBody["request_id"] = badId
				player.fails(http.MethodPost, tc.path, badBody)
			}
		})
	}
}

func TestWheelFreeSpinIdempotentReplayBypassesTurnstileAndDayMismatch(t *testing.T) {
	require.NoError(t, i18n.Init())
	setting := gameSetting(func(s *operation_setting.GameSetting) {
		s.PlayTurnstileEnabled = true
		s.Wheel = operation_setting.WheelRule{Enabled: true, FreeSpins: 1, SpinCost: 2}
	})
	env := newGameTestEnv(t, setting)
	player := env.player(3, gameTestIpA)
	stopWheelAt(t, 2)

	prevTurnstile := common.TurnstileCheckEnabled
	common.TurnstileCheckEnabled = false
	t.Cleanup(func() { common.TurnstileCheckEnabled = prevTurnstile })

	// 用昨天的 day 会被拒绝(未开启幂等前不会落库)。
	yesterday := model.GameCenterDay(time.Now().AddDate(0, 0, -1))
	player.fails(http.MethodPost, "/api/game/wheel/spin", map[string]any{
		"free": true, "day": yesterday, "request_id": "wheel-yesterday-bad",
	})

	today := gameCenterDay()
	reqBody := map[string]any{"free": true, "day": today, "request_id": "wheel-free-idem-1"}
	first := player.ok(http.MethodPost, "/api/game/wheel/spin", reqBody)
	assert.Equal(t, false, first["replayed"])
	assert.Equal(t, 6.0, first["win"])
	assert.Equal(t, 9.0, first["balance"])
	assert.Equal(t, 1.0, first["free_used_today"])
	assert.Equal(t, 1.0, first["ip_free_used_today"])
	assert.EqualValues(t, 2, first["segment"])
	assert.EqualValues(t, 3, first["multiplier"])

	// 打开 Turnstile 校验(且不带 token)、同时把随机结果改成别的格子，再用同 request_id 重放：
	// 即使免费次数已经用完、Turnstile 令牌已被消费，仍直接重放首次结果。
	common.TurnstileCheckEnabled = true
	stopWheelAt(t, 0)
	replay := player.ok(http.MethodPost, "/api/game/wheel/spin", reqBody)
	assert.Equal(t, true, replay["replayed"])
	assert.Equal(t, first["win"], replay["win"])
	assert.Equal(t, first["balance"], replay["balance"])
	assert.Equal(t, first["free_used_today"], replay["free_used_today"])
	assert.Equal(t, first["ip_free_used_today"], replay["ip_free_used_today"])
	assert.Equal(t, first["segment"], replay["segment"])
	assert.Equal(t, first["multiplier"], replay["multiplier"])
	assert.Equal(t, first["day"], replay["day"])
	assert.Equal(t, 9.0, player.balance())

	var rewardAuditLogs int64
	require.NoError(t, env.db.Model(&model.Log{}).Where("user_id = ? AND type = ? AND content LIKE ?", player.user.Id, model.LogTypeSystem, "游戏奖励%").Count(&rewardAuditLogs).Error)
	assert.EqualValues(t, 1, rewardAuditLogs)

	conflictMsg := player.fails(http.MethodPost, "/api/game/wheel/spin", map[string]any{
		"free": false, "day": today, "request_id": "wheel-free-idem-1",
	})
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameRequestReused), conflictMsg)
}
