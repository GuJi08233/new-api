package controller

import (
	"database/sql"
	"fmt"
	"math"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/wendao"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const appraisePath = "/api/game/wendao/sect/market/appraise"

func newAppraiser(t *testing.T) *gamePlayer {
	t.Helper()
	require.NoError(t, i18n.Init())
	p := newGameTestEnv(t, sectSettings()).player(5, gameTestIpA)
	prev := wendaoNow
	wendaoNow = func() time.Time { return time.Date(2026, 12, 25, 0, 0, 0, 0, time.UTC) }
	t.Cleanup(func() { wendaoNow = prev })
	editWendao(t, p, func(s *wendao.Save) {
		s.Sect = wendao.NewSect(34, wendaoNow().Unix())
		s.Rift.Crystals = 123
	})
	return p
}

func TestSectMarketAppraiseStrictJSONAndFounded(t *testing.T) {
	p := newAppraiser(t)
	open := `{"action":"open","slot":0,"request_id":"cut","expected_day":"2026-12-25"}`
	before := wendaoSaveRow(t, p)
	for _, bad := range []string{
		"null", "[]", open + " {}", open + "trailing", open + strings.Repeat(" ", gameRequestMaxBytes),
		strings.Replace(open, `"slot":0,`, "", 1),
		strings.Replace(open, `"slot"`, `"Slot"`, 1),
		strings.Replace(open, `"slot":0`, `"slot":null`, 1),
		strings.Replace(open, `"slot":0`, `"slot":-1`, 1),
		strings.Replace(open, `"slot":0`, `"slot":3`, 1),
		strings.Replace(open, `"slot":0`, `"slot":"0"`, 1),
		strings.Replace(open, `"slot":0`, `"slot":0.0`, 1),
		strings.Replace(open, `"slot":0`, `"slot":1,"sl\u006ft":0`, 1),
		strings.Replace(open, `"cut"`, `"cut","request_id":"cut"`, 1),
		strings.Replace(open, `"cut"`, `null`, 1),
		strings.Replace(open, "cut", " ", 1),
		strings.Replace(open, "cut", " invalid", 1),
		strings.Replace(open, "cut", strings.Repeat("i", 65), 1),
		strings.Replace(open, `"request_id":"cut",`, "", 1),
		strings.Replace(open, `,"expected_day":"2026-12-25"`, "", 1),
		strings.Replace(open, `"2026-12-25"`, "null", 1),
		strings.Replace(open, "2026-12-25", "2026-02-30", 1),
		strings.Replace(open, "open", "probe", 1),
		strings.Replace(open, "open", "reveal", 1),
		strings.Replace(open, `"open"`, `"probe","method":null`, 1),
		strings.Replace(open, `"open"`, `"probe","method":"scan"`, 1),
		strings.Replace(open, `"open"`, `"open","method":""`, 1),
		strings.Replace(open, `"open"`, `"open","method":null`, 1),
		strings.Replace(open, `"open"`, `"open","seed":0`, 1),
	} {
		req := httptest.NewRequest(http.MethodPost, appraisePath, strings.NewReader(bad))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("New-Api-User", strconv.Itoa(p.user.Id))
		req.Header.Set("X-Forwarded-For", p.ip)
		for _, cookie := range p.cookies {
			req.AddCookie(cookie)
		}
		rec := httptest.NewRecorder()
		p.env.router.ServeHTTP(rec, req)
		var response map[string]any
		require.NoError(t, common.Unmarshal(rec.Body.Bytes(), &response))
		assert.Equal(t, false, response["success"], bad)
		assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgInvalidParams), response["message"], bad)
		assert.Empty(t, response["data"])
	}
	assert.Equal(t, before, wendaoSaveRow(t, p))
	req := map[string]any{"action": "open", "slot": 0, "expected_day": "2026-12-25", "request_id": "cut"}
	other := p.env.player(0, gameTestIpB)
	for _, sect := range []*wendao.Sect{nil, wendao.NewStorehouse(12, wendaoNow().Unix())} {
		editWendao(t, other, func(s *wendao.Save) { s.Sect = sect })
		assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameSectUnavailable), other.fails(http.MethodPost, appraisePath, req))
		assert.Nil(t, saveOf(t, other).Receipt("cut"))
	}
	p.fails(http.MethodPost, "/api/game/wendao/sect/action", req)
	assert.Equal(t, before, wendaoSaveRow(t, p))
}

func TestSectMarketAppraiseReplayAndMidnight(t *testing.T) {
	p := newAppraiser(t)
	get := p.ok(http.MethodGet, "/api/game/wendao/sect/outpost", nil)
	board := get["sect"].(map[string]any)["market_appraise"].(map[string]any)
	assert.Equal(t, "2026-12-25", board["day"])
	assert.Empty(t, board["probes"])
	assert.NotContains(t, board, "seed")
	assert.NotContains(t, board, "grades")
	probe := map[string]any{"action": "probe", "slot": 0, "method": "weigh", "request_id": "inspect", "expected_day": board["day"]}
	first := p.ok(http.MethodPost, appraisePath, probe)
	result := first["market_appraise_result"].(map[string]any)
	require.Len(t, result["probes"], 1)
	// 宗门整页另有作物种子成本和功德碑评分，分别核对两份鉴宝输出。
	public := first["sect"].(map[string]any)["market_appraise"]
	raw, err := common.Marshal([]any{result, public, first["events"]})
	require.NoError(t, err)
	for _, s := range []string{`"seed":`, `"grades":`, `"opened":`, `"request_ids":`, `"receipts":`, `"market_appraise_archive":`, `"supreme"`} {
		assert.NotContains(t, string(raw), s)
	}
	assert.NotContains(t, result, "reward")
	assert.NotContains(t, public, "reward")
	assert.NotContains(t, first, "receipts")
	assert.NotContains(t, first, "market_appraise_archive")
	assert.Equal(t, true, p.ok(http.MethodPost, appraisePath, probe)["replayed"])
	probe["method"] = "sense"
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoRequestReused), p.fails(http.MethodPost, appraisePath, probe))
	probe["method"] = "weigh"
	open := map[string]any{"action": "open", "slot": 0, "request_id": "cut", "expected_day": board["day"]}
	opened := p.ok(http.MethodPost, appraisePath, open)
	end := opened["market_appraise_result"].(map[string]any)
	assert.Equal(t, true, end["done"])
	assert.Equal(t, 0.0, end["opened"])
	assert.ElementsMatch(t, []any{"common", "fine", "supreme"}, end["grades"])
	assert.Contains(t, end, "reward")
	require.Len(t, opened["events"], 3)
	editWendao(t, p, func(s *wendao.Save) {
		for i := range wendao.ReceiptKeep {
			require.NoError(t, s.Admit("other-"+strconv.Itoa(i), "other", wendaoNow().Unix()))
		}
		require.Nil(t, s.Receipt("cut"))
	})
	saved := wendaoSaveRow(t, p)
	again := p.ok(http.MethodPost, appraisePath, probe)
	assert.Equal(t, result, again["market_appraise_result"])
	assert.Equal(t, true, again["replayed"])
	assert.Empty(t, again["events"])
	replayedSect := again["sect"].(map[string]any)["market_appraise"].(map[string]any)
	assert.Equal(t, false, replayedSect["done"])
	assert.NotContains(t, replayedSect, "grades")
	assert.NotContains(t, replayedSect, "reward")
	assert.NotContains(t, replayedSect, "opened")
	wendaoNow = func() time.Time { return time.Date(2026, 12, 26, 1, 0, 0, 0, time.UTC) }
	replay := p.ok(http.MethodPost, appraisePath, open)
	assert.Equal(t, end, replay["market_appraise_result"])
	assert.Equal(t, opened["events"], replay["events"])
	today := replay["sect"].(map[string]any)["market_appraise"].(map[string]any)
	assert.Equal(t, "2026-12-26", today["day"])
	assert.Equal(t, false, today["done"])
	assert.NotContains(t, today, "grades")
	assert.Equal(t, 1.0, today["count"])
	open["request_id"] = "late"
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState), p.fails(http.MethodPost, appraisePath, open))
	assert.Equal(t, saved, wendaoSaveRow(t, p))
	open["expected_day"] = today["day"]
	p.ok(http.MethodPost, appraisePath, open)
	assert.Equal(t, result, p.ok(http.MethodPost, appraisePath, probe)["market_appraise_result"])
	assert.Equal(t, 2, sectOf(t, p).MarketAppraise.Count)
}

func TestSectMarketAppraiseCapacityClockAndCorruptReceipt(t *testing.T) {
	p := newAppraiser(t)
	probe := map[string]any{"action": "probe", "slot": 2, "method": "tap", "request_id": "test", "expected_day": "2026-12-25"}
	editWendao(t, p, func(s *wendao.Save) { s.Seen = wendaoNow().Unix() + 1 })
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState), p.fails(http.MethodPost, appraisePath, probe))
	editWendao(t, p, func(s *wendao.Save) {
		s.Seen = 0
		s.Sect.Res = wendao.Cost{Stone: math.MaxInt, Herb: math.MaxInt, Ore: math.MaxInt}
	})
	before := wendaoSaveRow(t, p)
	full := i18n.Translate(i18n.LangEn, i18n.MsgGameShopItemLimit)
	assert.Equal(t, full, p.fails(http.MethodPost, appraisePath, probe))
	for slot := range 3 {
		assert.Equal(t, full, p.fails(http.MethodPost, appraisePath, map[string]any{"action": "open", "slot": slot, "request_id": "test", "expected_day": "2026-12-25"}))
	}
	assert.Equal(t, before, wendaoSaveRow(t, p))
	editSect(t, p, func(s *wendao.Sect) { s.Res.Ore-- })
	p.ok(http.MethodPost, appraisePath, probe)
	editWendao(t, p, func(s *wendao.Save) {
		s.Receipt("test").MarketAppraise.Grades = &[3]string{"supreme", "common", "fine"}
	})
	bad := p.call(http.MethodPost, appraisePath, probe)
	assert.Equal(t, false, bad["success"])
	assert.Empty(t, bad["data"])
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState), bad["message"])
	editWendao(t, p, func(s *wendao.Save) {
		receipt := s.Receipt("test")
		receipt.MarketAppraise.Grades = nil
		receipt.MarketAppraiseEvents = []wendao.Ev{{K: "res", S: "stone", N: 68}}
	})
	assert.Equal(t, bad, p.call(http.MethodPost, appraisePath, probe))
}

func TestSectMarketAppraiseConcurrentProbesAndOpen(t *testing.T) {
	p := newAppraiser(t)
	original := saveOf(t, p)
	// 八个请求同时争用同一行。SQLite 的等待时间按连接设置。
	pool, err := p.env.db.DB()
	require.NoError(t, err)
	const workers = 8
	pool.SetMaxOpenConns(workers)
	pool.SetMaxIdleConns(workers)
	if p.env.db.Dialector.Name() == "sqlite" {
		var conns []*sql.Conn
		for range workers {
			conn, err := pool.Conn(t.Context())
			require.NoError(t, err)
			_, err = conn.ExecContext(t.Context(), "PRAGMA busy_timeout = 5000")
			require.NoError(t, err)
			conns = append(conns, conn)
		}
		for _, conn := range conns {
			require.NoError(t, conn.Close())
		}
	}
	for round, method := range []string{"weigh", "sense", ""} {
		var batch sync.WaitGroup
		start := make(chan struct{})
		var replies [workers]*httptest.ResponseRecorder
		for i := range workers {
			body := map[string]any{"action": "open", "expected_day": "2026-12-25", "slot": round, "request_id": fmt.Sprintf("race-%d-%d", round, i%2)}
			if method != "" {
				body["method"] = method
				body["action"] = "probe"
			} else {
				body["slot"] = i % 2
			}
			batch.Go(func() { <-start; replies[i] = p.send(http.MethodPost, appraisePath, body) })
		}
		close(start)
		batch.Wait()
		var fresh, replays, denied int
		var first any
		for _, rec := range replies {
			var reply map[string]any
			require.NoError(t, common.Unmarshal(rec.Body.Bytes(), &reply), rec.Body.String())
			if reply["success"] != true {
				require.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState), reply["message"])
				denied++
				continue
			}
			data := reply["data"].(map[string]any)
			if first == nil {
				first = data["market_appraise_result"]
			}
			assert.Equal(t, first, data["market_appraise_result"])
			if data["replayed"] == true {
				replays++
			} else {
				fresh++
			}
		}
		assert.Equal(t, 1, fresh)
		assert.Equal(t, 3, replays)
		assert.Equal(t, 4, denied)
	}
	got := saveOf(t, p)
	require.Len(t, got.Sect.MarketAppraise.Probes, 2)
	require.Equal(t, 1, got.Sect.MarketAppraise.Count)
	require.True(t, got.Sect.MarketAppraise.Done)
	gain := got.Sect.MarketAppraise.Reward.Gain
	assert.Equal(t, wendao.Cost{Stone: original.Sect.Res.Stone + gain.Stone, Herb: original.Sect.Res.Herb + gain.Herb, Ore: gain.Ore}, got.Sect.Res)
	assert.Equal(t, original.Rift, got.Rift)
	assert.Equal(t, original.AbyssLoot, got.AbyssLoot)
	assert.Equal(t, 5.0, p.balance())
	var logs int64
	require.NoError(t, p.env.db.Model(&model.GameCoinLog{}).Where("user_id = ?", p.user.Id).Count(&logs).Error)
	assert.Equal(t, int64(1), logs)
}
