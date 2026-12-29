/*
Copyright (C) 2025 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

For commercial licensing, please contact support@quantumnous.com
*/

package controller

import (
	"maps"
	"net/http"
	"slices"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/wendao"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const (
	pillBalancePath       = "/api/game/wendao/pill-balance"
	pillBalanceProbePath  = pillBalancePath + "/probe"
	pillBalanceSettlePath = pillBalancePath + "/settle"
)

func TestPillBalancePublicViewsAndWALReplay(t *testing.T) {
	p := newRelicPlayer(t)
	gameTestWAL(t, p.env)
	before := saveOf(t, p)
	view := p.ok(http.MethodGet, pillBalancePath, nil)
	assert.Equal(t, map[string]any{"day": relicUTC, "done": false, "solves": 0.0, "probes": []any{}}, view)
	assert.Equal(t, "private, no-store", p.send(http.MethodGet, pillBalancePath, nil).Header().Get("Cache-Control"))
	assert.Equal(t, before, saveOf(t, p))
	probe := map[string]any{"request_id": "first", "expected_day": relicUTC, "left": []int{0, 1, 2}, "right": []int{3, 4, 5}}
	pick := map[string]any{"request_id": "reveal", "expected_day": relicUTC, "pick": 0}
	var first map[string]any
	for _, path := range []string{pillBalanceProbePath, pillBalanceSettlePath} {
		body := probe
		if path == pillBalanceSettlePath {
			body = pick
		}
		var snapshot map[string]any
		writes := 0
		for _, reply := range concurrentWendaoRequests(t, p, path, 8, body, body, body, body, body, body, body, body) {
			require.Equal(t, true, reply["success"], "%v", reply["message"])
			data := reply["data"].(map[string]any)
			require.ElementsMatch(t, []string{"replayed", "events", "pill_balance_result"}, slices.Collect(maps.Keys(data)))
			if data["replayed"] == false {
				writes++
			}
			data["replayed"] = true
			if snapshot == nil {
				snapshot = data
			}
			assert.Equal(t, snapshot, data)
		}
		assert.Equal(t, 1, writes)
		result := snapshot["pill_balance_result"].(map[string]any)
		assert.Equal(t, result, p.ok(http.MethodGet, pillBalancePath, nil))
		if path == pillBalanceProbePath {
			first = snapshot
			assert.Empty(t, snapshot["events"])
			assert.ElementsMatch(t, []string{"day", "done", "solves", "probes"}, slices.Collect(maps.Keys(result)))
			require.Len(t, result["probes"], 1)
			clue := result["probes"].([]any)[0].(map[string]any)
			assert.ElementsMatch(t, []string{"left", "right", "result"}, slices.Collect(maps.Keys(clue)))
			assert.Contains(t, []string{"left", "right", "balanced"}, clue["result"])
			assert.Equal(t, []any{0.0, 1.0, 2.0}, clue["left"])
			assert.Equal(t, []any{3.0, 4.0, 5.0}, clue["right"])
			after := saveOf(t, p)
			assert.Equal(t, before.Hero, after.Hero)
			assert.Equal(t, before.Sect, after.Sect)
			bad := maps.Clone(pick)
			bad["request_id"] = "first"
			assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoRequestReused), p.fails(http.MethodPost, pillBalanceSettlePath, bad))
		} else {
			assert.Equal(t, true, result["done"])
			assert.Equal(t, 0.0, result["pick"])
			assert.Contains(t, result, "target")
			assert.Equal(t, 1.0, result["solves"])
			reward := map[string]any{"exp": 2.0, "herb": 1.0}
			if result["target"] == 0.0 {
				reward = map[string]any{"exp": 10.0, "herb": 6.0}
			}
			assert.Equal(t, reward, result["reward"])
			assert.Equal(t, []any{
				map[string]any{"k": "res", "s": "herb", "n": reward["herb"]},
				map[string]any{"k": "hero_exp", "n": reward["exp"], "exp": reward["exp"]},
			}, snapshot["events"])
		}
	}
	after := saveOf(t, p)
	assert.Equal(t, first, p.ok(http.MethodPost, pillBalanceProbePath, probe))
	pick["pick"] = 2
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoRequestReused), p.fails(http.MethodPost, pillBalanceSettlePath, pick))
	assert.Equal(t, after, saveOf(t, p))
	at := wendaoNow().Add(time.Second)
	wendaoNow = func() time.Time { return at }
	next := p.ok(http.MethodGet, pillBalancePath, nil)
	assert.Equal(t, map[string]any{"day": "2024-01-02", "done": false, "solves": 1.0, "probes": []any{}}, next)
	assert.Equal(t, first, p.ok(http.MethodPost, pillBalanceProbePath, probe))
	probe["request_id"] = "new"
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState), p.fails(http.MethodPost, pillBalanceProbePath, probe))
	assert.Equal(t, after, saveOf(t, p))
}

func TestPillBalanceWALProbeRacesDistinctSettlements(t *testing.T) {
	p := newRelicPlayer(t)
	gameTestWAL(t, p.env)
	before := saveOf(t, p)
	start := make(chan struct{})
	var wg sync.WaitGroup
	var replies [8]map[string]any
	for i := range replies {
		wg.Go(func() {
			path := pillBalanceSettlePath
			body := map[string]any{"expected_day": relicUTC, "request_id": strconv.Itoa(i)}
			if i < 4 {
				path = pillBalanceProbePath
				body["left"], body["right"] = []int{i}, []int{i + 4}
			} else {
				body["pick"] = i
			}
			<-start
			replies[i] = p.call(http.MethodPost, path, body)
		})
	}
	close(start)
	wg.Wait()
	probes, settled := 0, 0
	var report map[string]any
	for i, reply := range replies {
		if reply["success"] != true {
			assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState), reply["message"])
			continue
		}
		data := reply["data"].(map[string]any)
		assert.Equal(t, false, data["replayed"])
		if i < 4 {
			probes++
			assert.Empty(t, data["events"])
		} else {
			settled++
			report = data["pill_balance_result"].(map[string]any)
		}
	}
	require.Equal(t, 1, settled)
	assert.LessOrEqual(t, probes, 2)
	assert.Len(t, report["probes"], probes)
	assert.Equal(t, report, p.ok(http.MethodGet, pillBalancePath, nil))
	after := saveOf(t, p)
	assert.Len(t, after.Receipts, probes+1)
	reward := report["reward"].(map[string]any)
	assert.Equal(t, before.Hero.Exp+reward["exp"].(float64), after.Hero.Exp)
	assert.Equal(t, before.Sect.Res.Herb+int(reward["herb"].(float64)), after.Sect.Res.Herb)
	assert.Equal(t, before.Rift, after.Rift)
	assert.Equal(t, before.RiftHistory, after.RiftHistory)
	assert.Equal(t, before.AbyssLoot, after.AbyssLoot)
	assert.Zero(t, p.balance())
	var logs int64
	require.NoError(t, p.env.db.Model(&model.GameCoinLog{}).Where("user_id = ?", p.user.Id).Count(&logs).Error)
	assert.Zero(t, logs)
}

func TestPillBalanceStrictWireAndPrivateErrors(t *testing.T) {
	p := newRelicPlayer(t)
	before := saveOf(t, p)
	const prefix = `{"request_id":"step","expected_day":"2024-01-01",`
	const probe = prefix + `"left":[0],"right":[1]}`
	const settle = prefix + `"pick":0}`
	for _, path := range []string{pillBalanceProbePath, pillBalanceSettlePath} {
		invalid := []string{
			probe + "{}", probe + strings.Repeat(" ", gameRequestMaxBytes), prefix + `"left":[0],"right":[1],"pick":0}`,
			prefix + `"left":[0],"right":[1],"le\u0066t":[2]}`, prefix + `"left":[0],"Right":[1]}`,
			prefix + `"left":[0],"right":[0]}`, prefix + `"left":[],"right":[]}`,
			prefix + `"pick":0,"pick":0}`, prefix + `"Pick":1}`, prefix + `"pick":0,"extra":0}`,
			strings.Replace(probe, "step", " ", 1), strings.Replace(settle, "step", "\xff", 1),
			strings.Replace(probe, relicUTC, "2024-02-30", 1),
		}
		if path == pillBalanceProbePath {
			invalid = append(invalid, settle)
		} else {
			invalid = append(invalid, probe)
		}
		for _, n := range []string{"-0", "-1", "9", "0.0", "0e0", "null", "true", `"0"`, "99999999999999999999999999"} {
			invalid = append(invalid, prefix+`"pick":`+n+"}", prefix+`"left":[`+n+`],"right":[1]}`)
		}
		for _, raw := range invalid {
			reply := rawPillRefineResponse(t, p, path, raw)
			assert.Equal(t, false, reply["success"], "%.100s", raw)
			assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgInvalidParams), reply["message"], "%.100s", raw)
			assert.Empty(t, reply["data"])
		}
	}
	assert.Equal(t, before, saveOf(t, p))
	body := map[string]any{"request_id": "probe", "expected_day": relicUTC, "left": []int{0}, "right": []int{1}}
	p.ok(http.MethodPost, pillBalanceProbePath, body)
	raw, err := model.GetGameSave(p.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	for _, bad := range []string{
		strings.Replace(raw, `"left":[0]`, `"left":[123456789123456789123456789]`, 1),
		strings.Replace(raw, saveOf(t, p).PillBalance.MAC, strings.Repeat("0", 64), 1),
	} {
		require.NotEqual(t, raw, bad)
		_, err = model.UpdateGameSave(p.user.Id, wendao.SaveKey, func(string) (string, error) { return bad, nil })
		require.NoError(t, err)
		for _, reply := range []map[string]any{p.call(http.MethodGet, pillBalancePath, nil), p.call(http.MethodPost, pillBalanceProbePath, body)} {
			assert.Equal(t, false, reply["success"])
			assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState), reply["message"])
			assert.Empty(t, reply["data"])
			assert.NotContains(t, reply, "detail")
		}
	}
}

func TestPillBalanceWALOnlyTwoDistinctWeighings(t *testing.T) {
	p := newRelicPlayer(t)
	gameTestWAL(t, p.env)
	bodies := make([]map[string]any, 8)
	for i := range bodies {
		bodies[i] = map[string]any{"request_id": strconv.Itoa(i), "expected_day": relicUTC, "left": []int{i}, "right": []int{8}}
	}
	var steps []int
	for _, reply := range concurrentWendaoRequests(t, p, pillBalanceProbePath, 8, bodies...) {
		if reply["success"] != true {
			assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState), reply["message"])
			continue
		}
		data := reply["data"].(map[string]any)
		assert.Empty(t, data["events"])
		view := data["pill_balance_result"].(map[string]any)
		assert.NotContains(t, view, "target")
		steps = append(steps, len(view["probes"].([]any)))
	}
	assert.ElementsMatch(t, []int{1, 2}, steps)
	assert.Len(t, saveOf(t, p).Receipts, 2)
}
