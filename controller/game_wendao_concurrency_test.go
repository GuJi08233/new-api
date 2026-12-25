package controller

import (
	"database/sql"
	"net/http"
	"net/http/httptest"
	"sync"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/require"
)

// 各玩法通过真实路由争用同一存档。先同时占住全部连接，逐个配置 SQLite
// 写锁等待，再归还连接池，避免后建的连接丢失连接级 PRAGMA。
func concurrentWendaoRequests(t *testing.T, p *gamePlayer, path string, connections int, bodies ...map[string]any) []map[string]any {
	t.Helper()
	pool, err := p.env.db.DB()
	require.NoError(t, err)
	pool.SetMaxOpenConns(connections)
	pool.SetMaxIdleConns(connections)
	if p.env.db.Dialector.Name() == "sqlite" {
		var conns []*sql.Conn
		for range connections {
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
	recorders := make([]*httptest.ResponseRecorder, len(bodies))
	start := make(chan struct{})
	var wg sync.WaitGroup
	for i, body := range bodies {
		wg.Go(func() {
			<-start
			recorders[i] = p.send(http.MethodPost, path, body)
		})
	}
	close(start)
	wg.Wait()
	replies := make([]map[string]any, len(bodies))
	for i, rec := range recorders {
		require.NoError(t, common.Unmarshal(rec.Body.Bytes(), &replies[i]), rec.Body.String())
	}
	return replies
}
