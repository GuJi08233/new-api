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
package fourwinds

import (
	"os"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestGoldenBoards(t *testing.T) {
	data, err := os.ReadFile("testdata/golden.json")
	require.NoError(t, err)
	var golden struct {
		Boards []struct {
			Seed     uint32 `json:"seed"`
			Puzzle   Puzzle `json:"puzzle"`
			Solution Edges  `json:"solution"`
		} `json:"boards"`
	}
	require.NoError(t, common.Unmarshal(data, &golden))
	require.Len(t, golden.Boards, 15)
	for _, b := range golden.Boards {
		p, e, err := Generate(b.Puzzle.Level, b.Seed)
		require.NoError(t, err)
		assert.Equal(t, b.Puzzle, p)
		assert.Equal(t, b.Solution, e)
		require.True(t, Verify(p, e))
		assert.GreaterOrEqual(t, e.Length(), 12)
	}
}
func BenchmarkGenerateAndVerify(b *testing.B) {
	for i := 0; i < b.N; i++ {
		p, e, err := Generate(i%3+1, uint32(i))
		if err != nil || !Verify(p, e) {
			b.Fatal("invalid generated puzzle", i)
		}
	}
}
