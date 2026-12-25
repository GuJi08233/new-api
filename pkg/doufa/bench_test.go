package doufa

import (
	"testing"

	"github.com/stretchr/testify/require"
)

// 按结算入口解码并校验整场浏览器回放，包含自动瞄准、远程飞弹与首领战。
func BenchmarkDoufaSimulateAndVerify(b *testing.B) {
	var record goldenReplay
	for _, r := range goldenReplays(b) {
		if r.Name == "ranger-unsigned-seed" {
			record = r
			break
		}
	}
	require.True(b, record.Summary.Over)
	require.GreaterOrEqual(b, record.Summary.Tick, 30*FPS)
	require.LessOrEqual(b, record.Summary.Tick, 60*FPS)
	b.ReportAllocs()
	for b.Loop() {
		inputs, err := DecodeInputs(record.Inputs)
		if err != nil {
			b.Fatal(err)
		}
		fight, err := Replay(record.Seed, record.Setup, inputs)
		if err != nil {
			b.Fatal(err)
		}
		if got := fight.Summary(); got != record.Summary {
			b.Fatalf("replay mismatch: got %+v, want %+v", got, record.Summary)
		}
	}
}
