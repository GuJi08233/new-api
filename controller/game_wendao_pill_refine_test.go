package controller

import (
	"bytes"
	"net/http"
	"net/http/httptest"
	"strconv"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/wendao"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const pillRefinePath = "/api/game/wendao/pill-refine"

func newPillRefinePlayer(t *testing.T) *gamePlayer {
	t.Helper()
	require.NoError(t, i18n.Init())
	p := newGameTestEnv(t, sectSettings()).player(0, gameTestIpA)
	at := time.Date(2024, 1, 1, 12, 0, 0, 0, time.UTC)
	previous := wendaoNow
	wendaoNow = func() time.Time { return at }
	t.Cleanup(func() { wendaoNow = previous })
	p.ok(http.MethodPost, "/api/game/wendao/hero/action", map[string]any{"action": "create", "class": "warrior"})
	return p
}

func TestWendaoPillRefineRoute(t *testing.T) {
	p := newPillRefinePlayer(t)
	view := p.ok(http.MethodGet, pillRefinePath, nil)
	assert.NotNil(t, view["pill_refine"])
	body := map[string]any{"expected_day": "2024-01-01", "request_id": "pill-1", "herbs": []int{0, 1, 2}, "fire": 0}
	probe := p.ok(http.MethodPost, pillRefinePath+"/probe", body)
	assert.NotContains(t, probe, "target_herbs")
	replayed := p.ok(http.MethodPost, pillRefinePath+"/probe", body)
	assert.Equal(t, true, replayed["replayed"])
	assert.NotContains(t, replayed, "target_herbs")
	settle := map[string]any{"expected_day": "2024-01-01", "request_id": "pill-2", "herbs": []int{0, 1, 2}, "fire": 0}
	final := p.ok(http.MethodPost, pillRefinePath+"/settle", settle)
	assert.NotNil(t, final["pill_refine_result"])
	old := p.ok(http.MethodPost, pillRefinePath+"/probe", body)
	assert.NotContains(t, old["pill_refine_result"], "target_herbs")
}

func rawPillRefineResponse(t *testing.T, p *gamePlayer, path, raw string) map[string]any {
	t.Helper()
	req := httptest.NewRequest(http.MethodPost, path, bytes.NewBufferString(raw))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("New-Api-User", strconv.Itoa(p.user.Id))
	req.Header.Set("X-Forwarded-For", p.ip)
	for _, cookie := range p.cookies {
		req.AddCookie(cookie)
	}
	rec := httptest.NewRecorder()
	p.env.router.ServeHTTP(rec, req)
	var response map[string]any
	require.NoError(t, common.Unmarshal(rec.Body.Bytes(), &response), rec.Body.String())
	return response
}

func TestWendaoPillRefineStrictJSON(t *testing.T) {
	p := newPillRefinePlayer(t)
	const path = pillRefinePath + "/probe"
	invalid := []string{
		`{"expected_day":"2024-01-01","request_id":"strict-1","herbs":[0,1,2],"fire":0,"extra":1}`,
		`{"expected_day":"2024-01-01","request_id":"strict-1","request_id":"strict-2","herbs":[0,1,2],"fire":0}`,
		`{"expected_day":"2024-01-01","request_id":"strict-1","herbs":[0,1,2],"fire":0} trailing`,
		`{"expected_day":"2024-01-01","request_id":"strict-1","herbs":[0,1,2],"fire":null}`,
		`{"expected_day":"2024-01-01","request_id":"strict-1","herbs":[0,1,2],"fire":0.0}`,
		`{"expected_day":"2024-01-01","request_id":"strict-1","herbs":[-0,1,2],"fire":0}`,
		`{"request_id":"strict-1","herbs":[0,1,2],"fire":0}`,
		`{"expected_day":"2024-01-01","request_id":"strict-1","herbs":[18446744073709551615,1,2],"fire":0}`,
	}
	for _, raw := range invalid {
		response := rawPillRefineResponse(t, p, path, raw)
		assert.Equal(t, false, response["success"], raw)
	}
}

func TestWendaoPillRefineConcurrentReplayIsIdempotent(t *testing.T) {
	p := newPillRefinePlayer(t)
	body := map[string]any{
		"expected_day": "2024-01-01",
		"request_id":   "same-probe",
		"herbs":        []int{0, 1, 2},
		"fire":         0,
	}
	replies := concurrentWendaoRequests(t, p, pillRefinePath+"/probe", 8, body, body, body, body, body, body, body, body)
	for _, reply := range replies {
		assert.Equal(t, true, reply["success"])
	}
	raw, err := model.GetGameSave(p.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	save, err := wendao.ParseSave(raw)
	require.NoError(t, err)
	require.NotNil(t, save.Hero.PillRefine)
	assert.Len(t, save.Hero.PillRefine.Probes, 1)
	assert.Len(t, save.Hero.PillRefine.RequestIDs, 1)
}
