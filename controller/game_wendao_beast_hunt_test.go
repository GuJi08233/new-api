package controller

import (
	"math"
	"net/http"
	"strconv"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/dungeon"
	"github.com/QuantumNous/new-api/pkg/wendao"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func newBeastHuntPlayer(t *testing.T, at *time.Time) *gamePlayer {
	t.Helper()
	require.NoError(t, i18n.Init())
	player := newGameTestEnv(t, sectSettings()).player(0, gameTestIpA)
	previous := wendaoNow
	wendaoNow = func() time.Time { return *at }
	t.Cleanup(func() { wendaoNow = previous })
	player.ok(http.MethodPost, "/api/game/wendao/hero/action", map[string]any{"action": "create", "class": dungeon.ClassMage})
	return player
}

func beastHuntOf(data map[string]any) map[string]any {
	return data["hero"].(map[string]any)["beast_hunt"].(map[string]any)
}

func TestWendaoBeastHuntRequestAndProjection(t *testing.T) {
	const path, day = "/api/game/wendao/hero/action", "2026-12-24"
	at := time.Date(2026, 12, 25, 7, 59, 59, 0, time.FixedZone("UTC+8", 8*3600))
	p := newBeastHuntPlayer(t, &at)
	fresh := map[string]any{"day": day, "limit": 5.0, "remaining": 5.0, "found": 0.0, "total": 3.0, "cells": []any{}}
	assert.Equal(t, fresh, beastHuntOf(p.ok(http.MethodGet, "/api/game/wendao/hero", nil)))
	original, err := model.GetGameSave(p.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	for _, req := range []map[string]any{
		{"action": "beast_sniff", "cell": 0, "expected_day": day},
		{"action": "beast_sniff", "cell": 0, "expected_day": day, "request_id": " "},
		{"action": "beast_sniff", "cell": 0, "request_id": "zero"},
		{"action": "beast_sniff", "cell": 0, "expected_day": "2026-12-25", "request_id": "zero"},
		{"action": "sync", "type": "beast_sniff", "cell": 0, "expected_day": day, "request_id": "zero"},
	} {
		assert.NotEmpty(t, p.fails(http.MethodPost, path, req))
	}
	req := map[string]any{"type": "beast_sniff", "request_id": "zero", "expected_day": day, "user_id": p.user.Id + 1}
	assert.NotEmpty(t, p.fails(http.MethodPost, path, req))
	for _, cell := range []any{nil, -1, 16, 0.5, "0"} {
		req["cell"] = cell
		assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgInvalidParams), p.fails(http.MethodPost, path, req))
	}
	unchanged, err := model.GetGameSave(p.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	assert.Equal(t, original, unchanged)

	// 独立按登录身份结算，与携带伪造 user_id 的 HTTP 请求对比。
	expected, err := wendao.ParseSave(original)
	require.NoError(t, err)
	_, err = expected.HeroApply(wendao.HeroAction{Type: "beast_sniff", UserID: p.user.Id, RequestId: "zero", Cell: new(0), ExpectedDay: day}, at.Unix(), model.GameCenterDay(at), 0)
	require.NoError(t, err)
	req["cell"] = 0
	first := p.ok(http.MethodPost, path, req)
	saved, err := loadWendaoSave(p.user.Id)
	require.NoError(t, err)
	assert.Equal(t, expected.Hero.BeastHunt.Seed, saved.Hero.BeastHunt.Seed)
	assert.Equal(t, expected.Hero.BeastHuntView(at.Unix()), saved.Hero.BeastHuntView(at.Unix()))
	results := saved.Hero.BeastHuntView(at.Unix()).Cells
	require.Len(t, results, 1)
	result := results[0]
	cell := map[string]any{"cell": 0.0, "hint": result.Hint}
	found := 0.0
	if result.Hint == "found" {
		cell["herb"], found = 10.0, 1.0
	}
	// 严格比对整个视图与事件，未探坐标、种子和请求编号都不应出现。
	assert.Equal(t, map[string]any{"day": day, "limit": 5.0, "remaining": 4.0, "found": found, "total": 3.0, "cells": []any{cell}}, beastHuntOf(first))
	assert.Equal(t, []any{map[string]any{"k": "beast_sniff", "beast_sniff": cell}}, first["events"])
	assert.Equal(t, beastHuntOf(first), beastHuntOf(p.ok(http.MethodGet, "/api/game/wendao/hero", nil)))
	assert.Equal(t, beastHuntOf(first), beastHuntOf(p.ok(http.MethodGet, travelBase+"?summary=1", nil)))
	snapshot, err := model.GetGameSave(p.user.Id, wendao.SaveKey)
	require.NoError(t, err)

	req = map[string]any{"action": "beast_sniff", "request_id": "zero", "expected_day": day}
	for _, missing := range []bool{true, false} {
		if !missing {
			req["cell"] = nil
		}
		assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgInvalidParams), p.fails(http.MethodPost, path, req))
	}
	req["cell"] = 1
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoRequestReused), p.fails(http.MethodPost, path, req))
	req["cell"], req["request_id"] = 0, "again"
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameSectUnavailable), p.fails(http.MethodPost, path, req))

	at = at.Add(time.Second)
	fresh["day"] = "2026-12-25"
	assert.Equal(t, fresh, beastHuntOf(p.ok(http.MethodGet, "/api/game/wendao/hero", nil)))
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState), p.fails(http.MethodPost, path, req))
	req["request_id"] = "zero"
	replay := p.ok(http.MethodPost, path, req)
	assert.Equal(t, true, replay["replayed"])
	assert.Equal(t, first["events"], replay["events"])
	assert.Equal(t, fresh, beastHuntOf(replay))
	unchanged, err = model.GetGameSave(p.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	assert.Equal(t, snapshot, unchanged)
	req["expected_day"], req["request_id"] = fresh["day"], "new-day"
	assert.Equal(t, 4.0, beastHuntOf(p.ok(http.MethodPost, path, req))["remaining"])
	at = at.Add(-time.Second)
	req["cell"], req["expected_day"], req["request_id"] = 1, day, "rollback"
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState), p.fails(http.MethodPost, path, req))
}

func TestWendaoBeastHuntFullStockBonusAndReceiptEviction(t *testing.T) {
	const path, day = "/api/game/wendao/hero/action", "2026-12-24"
	at := time.Date(2026, 12, 24, 12, 0, 0, 0, time.UTC)
	p := newBeastHuntPlayer(t, &at)
	editWendao(t, p, func(s *wendao.Save) {
		// 已固定的盘面中 0、9、6 有宝。先得两份灵草，第三份和全收礼均已满仓。
		s.Hero.BeastHunt = &wendao.BeastHuntState{Day: day, Seed: 6}
		s.Hero.Beasts = []*wendao.Beast{{Id: 1, Kind: "lu", Aptitude: 2, Hatch: at.Unix()}}
		s.Sect.Res = wendao.Cost{Herb: math.MaxInt - 20, Stone: math.MaxInt}
		s.Rift.Crystals, s.Rift.Runs, s.Rift.BestTribulation = 125, 9, 2
		s.AbyssLoot = wendao.LootDay{Day: day, Runs: 2}
	})
	before, err := loadWendaoSave(p.user.Id)
	require.NoError(t, err)
	coins, err := model.GetGameCoinAccount(p.user.Id)
	require.NoError(t, err)
	req := map[string]any{"action": "beast_sniff", "expected_day": day, "cell": 0, "request_id": "first"}
	first := p.ok(http.MethodPost, path, req)
	assert.Equal(t, []any{map[string]any{"cell": 0.0, "hint": "found", "herb": 10.0}}, beastHuntOf(first)["cells"])

	require.Len(t, first["events"], 2)
	assert.Equal(t, "hero_beast_hatch", first["events"].([]any)[0].(map[string]any)["k"])

	req["count"] = 2
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoRequestReused), p.fails(http.MethodPost, path, req))
	delete(req, "count")

	// 用其他操作的收据挤出首格，此时尚有四次机会，不能换格复用编号。
	editWendao(t, p, func(s *wendao.Save) {
		for i := range wendao.ReceiptKeep {
			require.NoError(t, s.Admit("other-"+strconv.Itoa(i), "other", at.Unix()))
		}
		require.Nil(t, s.Receipt("first"))
	})
	req["cell"] = 9
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoRequestReused), p.fails(http.MethodPost, path, req))
	// 格号相同但请求正文变化，通用收据淘汰前后都应拒绝。
	req["cell"], req["count"] = 0, 2
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoRequestReused), p.fails(http.MethodPost, path, req))
	delete(req, "count")
	replay := p.ok(http.MethodPost, path, req)
	assert.Equal(t, true, replay["replayed"])
	assert.Equal(t, first["events"], replay["events"])
	assert.Equal(t, beastHuntOf(first), beastHuntOf(replay))
	req["request_id"] = "another"
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameSectUnavailable), p.fails(http.MethodPost, path, req))
	req["request_id"], req["cell"] = "second", 9
	p.ok(http.MethodPost, path, req)
	req["request_id"], req["cell"] = "third", 6
	last := p.ok(http.MethodPost, path, req)
	assert.Equal(t, 3.0, beastHuntOf(last)["found"])
	assert.Equal(t, 0.0, beastHuntOf(last)["remaining"])
	gift := map[string]any{"cell": 6.0, "hint": "found", "capped": true, "bonus": true}
	assert.Equal(t, []any{map[string]any{"k": "beast_sniff", "beast_sniff": gift}}, last["events"])
	editWendao(t, p, func(s *wendao.Save) {
		assert.Equal(t, wendao.Cost{Herb: math.MaxInt, Stone: math.MaxInt}, s.Sect.Res)
		s.Sect.Res = wendao.Cost{Herb: 10, Stone: 1}
		s.Receipts = nil
	})
	replay = p.ok(http.MethodPost, path, req)
	assert.Equal(t, true, replay["replayed"])
	assert.Equal(t, last["events"], replay["events"])
	assert.Equal(t, beastHuntOf(last), beastHuntOf(replay))
	req["request_id"], req["cell"] = "extra", 15
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameSectUnavailable), p.fails(http.MethodPost, path, req))
	after, err := loadWendaoSave(p.user.Id)
	require.NoError(t, err)
	assert.Equal(t, wendao.Cost{Herb: 10, Stone: 1}, after.Sect.Res)
	assert.Empty(t, after.Receipts)
	assert.Equal(t, before.Rift, after.Rift)
	assert.Equal(t, before.AbyssLoot, after.AbyssLoot)
	afterCoins, err := model.GetGameCoinAccount(p.user.Id)
	require.NoError(t, err)
	assert.Equal(t, coins, afterCoins)
}

// 两份存档只有私有布局不同，且三处藏宝互不重合。嗅探第 2 格都是炙热，
// 整份公开响应必须相同，防止从主角、游历或事件的旁支字段恢复布局。
func TestWendaoBeastHuntPrivateBoardDoesNotAffectResponses(t *testing.T) {
	const path, day = "/api/game/wendao/hero/action", "2026-12-24"
	at := time.Date(2026, 12, 24, 12, 0, 0, 0, time.UTC)
	p := newBeastHuntPlayer(t, &at)
	base, err := model.GetGameSave(p.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	var first map[string]map[string]any
	for _, seed := range []uint64{1, 6} {
		_, err := model.UpdateGameSave(p.user.Id, wendao.SaveKey, func(string) (string, error) {
			return wendao.UpdateSave(base, func(s *wendao.Save) error {
				s.Hero.BeastHunt = &wendao.BeastHuntState{Day: day, Seed: seed}
				return nil
			})
		})
		require.NoError(t, err)
		req := map[string]any{"action": "beast_sniff", "cell": 2, "request_id": "probe", "expected_day": day}
		data := p.ok(http.MethodPost, path, req)
		cell := map[string]any{"cell": 2.0, "hint": "hot"}
		require.Equal(t, []any{cell}, beastHuntOf(data)["cells"])
		require.Equal(t, []any{map[string]any{"k": "beast_sniff", "beast_sniff": cell}}, data["events"])
		responses := map[string]map[string]any{
			"action":  data,
			"hero":    p.ok(http.MethodGet, "/api/game/wendao/hero", nil),
			"travel":  p.ok(http.MethodGet, travelBase, nil),
			"summary": p.ok(http.MethodGet, travelBase+"?summary=1", nil),
			"replay":  p.ok(http.MethodPost, path, req),
		}
		for _, res := range responses {
			assert.Equal(t, beastHuntOf(data), beastHuntOf(res))
		}
		req["request_id"] = "duplicate"
		assert.Equal(t, map[string]any{
			"success": false, "message": i18n.Translate(i18n.LangEn, i18n.MsgGameSectUnavailable),
		}, p.call(http.MethodPost, path, req))
		if first == nil {
			first = responses
		} else {
			assert.Equal(t, first, responses)
		}
	}
}

func TestWendaoBeastHuntClockRollbackHidesBoardAndRejectsWrites(t *testing.T) {
	at := time.Date(2026, 12, 24, 12, 0, 0, 0, time.UTC)
	p := newBeastHuntPlayer(t, &at)
	req := map[string]any{"action": "beast_sniff", "cell": 0, "expected_day": "2026-12-24", "request_id": "blocked"}
	for _, clock := range []string{"heartbeat", "storehouse", "hero"} {
		editWendao(t, p, func(s *wendao.Save) {
			s.Seen, s.Sect.Last, s.Hero.Last = at.Unix(), at.Unix(), at.Unix()
			switch clock {
			case "heartbeat":
				s.Seen++
			case "storehouse":
				s.Sect.Last++
			case "hero":
				s.Hero.Last++
			}
		})
		before, err := model.GetGameSave(p.user.Id, wendao.SaveKey)
		require.NoError(t, err)
		for _, path := range []string{"/api/game/wendao/hero", travelBase, travelBase + "?summary=1"} {
			hero := p.ok(http.MethodGet, path, nil)["hero"].(map[string]any)
			assert.Nil(t, hero["beast_hunt"], "%s %s", clock, path)
			if path == travelBase+"?summary=1" {
				assert.Contains(t, hero, "beast_hunt", "摘要必须显式清除缓存的旧盘")
			}
		}
		assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState),
			p.fails(http.MethodPost, "/api/game/wendao/hero/action", req), clock)
		after, err := model.GetGameSave(p.user.Id, wendao.SaveKey)
		require.NoError(t, err)
		assert.Equal(t, before, after, clock)
	}
}

func TestWendaoBeastHuntFinalSniffAndReplay(t *testing.T) {
	const path, day = "/api/game/wendao/hero/action", "2026-12-24"
	for _, tc := range []struct {
		name  string
		cells []int
		found int
		gain  wendao.Cost
	}{
		{"five misses", []int{1, 2, 3, 4, 5}, 0, wendao.Cost{}},
		{"last chance bonus", []int{1, 0, 2, 9, 6}, 3, wendao.Cost{Herb: 30, Stone: 20}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			at := time.Date(2026, 12, 24, 12, 0, 0, 0, time.UTC)
			p := newBeastHuntPlayer(t, &at)
			editWendao(t, p, func(s *wendao.Save) {
				s.Hero.BeastHunt = &wendao.BeastHuntState{Day: day, Seed: 6}
				s.Sect.Res = wendao.Cost{}
			})
			req := map[string]any{"action": "beast_sniff", "expected_day": day}
			var last map[string]any
			for i, cell := range tc.cells {
				req["request_id"], req["cell"] = strconv.Itoa(i), cell
				last = p.ok(http.MethodPost, path, req)
				assert.EqualValues(t, 4-i, beastHuntOf(last)["remaining"])
			}
			assert.EqualValues(t, tc.found, beastHuntOf(last)["found"])
			if tc.found == 3 {
				assert.Equal(t, []any{map[string]any{"k": "beast_sniff", "beast_sniff": map[string]any{
					"cell": 6.0, "hint": "found", "bonus": true, "herb": 10.0, "stone": 20.0,
				}}}, last["events"])
			}
			for _, evict := range []bool{false, true} {
				if evict {
					editWendao(t, p, func(s *wendao.Save) { s.Receipts = nil })
				}
				before, err := model.GetGameSave(p.user.Id, wendao.SaveKey)
				require.NoError(t, err)
				replay := p.ok(http.MethodPost, path, req)
				assert.Equal(t, true, replay["replayed"])
				assert.Equal(t, last["events"], replay["events"])
				assert.Equal(t, beastHuntOf(last), beastHuntOf(replay))
				// 第六次无论命中还是落空都必须返回相同的拒绝文案。
				for _, cell := range []int{6, 15} {
					denied := map[string]any{"action": "beast_sniff", "expected_day": day, "request_id": "sixth", "cell": cell}
					assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameSectUnavailable), p.fails(http.MethodPost, path, denied))
				}
				after, err := model.GetGameSave(p.user.Id, wendao.SaveKey)
				require.NoError(t, err)
				assert.Equal(t, before, after)
			}
			s, err := loadWendaoSave(p.user.Id)
			require.NoError(t, err)
			assert.Equal(t, tc.gain, s.Sect.Res)
		})
	}
}
