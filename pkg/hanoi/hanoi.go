// Package hanoi 实现汉诺塔：一次只能移动塔顶圆盘，大盘不能叠在小盘上，将所有盘移到第三座塔获胜。
package hanoi

import (
	"bytes"
	"errors"

	"github.com/QuantumNous/new-api/common"
)

const MaxMoves = 512

var ErrMove = errors.New("invalid hanoi move")

// Move is a zero-based [from, to] pair. Disks are always taken from the top.
type Move [2]int
type Moves []Move

// A fixed array would silently accept extra or missing coordinates. In
// particular, neither a missing source nor JSON null means the left peg.
func (moves *Moves) UnmarshalJSON(data []byte) error {
	// N pairs have exactly 2*N-1 commas. Reject oversized histories and
	// oversized individual pairs before allocating a pointer per coordinate.
	if bytes.Count(data, []byte{','}) >= 2*MaxMoves {
		return ErrMove
	}
	var pairs [][]*int
	if err := common.Unmarshal(data, &pairs); err != nil || len(pairs) == 0 || len(pairs) > MaxMoves {
		return ErrMove
	}
	decoded := make(Moves, len(pairs))
	for i, pair := range pairs {
		if len(pair) != 2 || pair[0] == nil || pair[1] == nil {
			return ErrMove
		}
		decoded[i] = Move{*pair[0], *pair[1]}
		if !validPegs(decoded[i][0], decoded[i][1]) {
			return ErrMove
		}
	}
	*moves = decoded
	return nil
}

func validPegs(from, to int) bool {
	return from >= 0 && from <= 2 && to >= 0 && to <= 2 && from != to
}

type Game struct {
	Difficulty int      `json:"difficulty"`
	Disks      int      `json:"disks"`
	Towers     [3][]int `json:"towers"`
	Moves      int      `json:"moves"`
}

func New(difficulty int) (*Game, error) {
	if difficulty < 1 || difficulty > 3 {
		return nil, ErrMove
	}
	g := &Game{Difficulty: difficulty, Disks: difficulty + 3, Towers: [3][]int{{}, {}, {}}}
	for disk := g.Disks; disk > 0; disk-- {
		g.Towers[0] = append(g.Towers[0], disk)
	}
	return g, nil
}

func (g *Game) Move(from, to int) error {
	if !validPegs(from, to) || g.Moves >= MaxMoves || g.Solved() {
		return ErrMove
	}
	source, target := g.Towers[from], g.Towers[to]
	if len(source) == 0 {
		return ErrMove
	}
	disk := source[len(source)-1]
	if len(target) > 0 && target[len(target)-1] <= disk {
		return ErrMove
	}
	g.Towers[from] = source[:len(source)-1]
	g.Towers[to] = append(target, disk)
	g.Moves++
	return nil
}

func (g *Game) Solved() bool { return g.Disks > 0 && len(g.Towers[2]) == g.Disks }

func (g *Game) MinimumMoves() int { return (1 << g.Disks) - 1 }

func (g *Game) Optimal() bool {
	return g.Solved() && g.Moves == g.MinimumMoves()
}

// Replay must reach the right peg for the first time on the final move.
func Replay(difficulty int, moves []Move) (*Game, error) {
	game, err := New(difficulty)
	if err != nil || len(moves) < game.MinimumMoves() || len(moves) > MaxMoves {
		return nil, ErrMove
	}
	for _, move := range moves {
		if err := game.Move(move[0], move[1]); err != nil {
			return nil, err
		}
	}
	if !game.Solved() {
		return nil, ErrMove
	}
	return game, nil
}
