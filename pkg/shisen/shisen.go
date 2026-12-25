// Package shisen deals and verifies solvable single-layer mahjong boards.
package shisen

import (
	"errors"
	"slices"

	"github.com/QuantumNous/new-api/pkg/pairlink"
)

var (
	ErrDifficulty = errors.New("invalid shisen difficulty")
	ErrReplay     = errors.New("invalid shisen replay")
)

type Level struct {
	Difficulty int `json:"difficulty"`
	Cols       int `json:"cols"`
	Rows       int `json:"rows"`
}

func (l Level) PairCount() int { return l.Cols * l.Rows / 2 }

var Levels = []Level{{1, 10, 6}, {2, 12, 6}, {3, 14, 8}}

func LevelOf(difficulty int) (Level, bool) {
	if difficulty < 1 || difficulty > len(Levels) {
		return Level{}, false
	}
	return Levels[difficulty-1], true
}

const faceCount = 34

// Pair contains zero-based row-major tile positions, not face IDs.
type Pair [2]int

type Board struct {
	Level
	// 0 is empty. 1–9 characters, 10–18 bamboo, 19–27 dots, 28–31 winds,
	// 32–34 red, green and white dragons.
	Tiles    []int `json:"board"`
	solution []Pair
}

// FindPath uses the same orthogonal, two-turn rule as Pairlink. Path coordinates
// include the empty border, so the first tile is at (row 1, col 1).
func FindPath(board *Board, a, b int) []pairlink.Point {
	if board == nil || board.Cols <= 0 || board.Rows <= 0 ||
		len(board.Tiles)%board.Cols != 0 || len(board.Tiles)/board.Cols != board.Rows {
		return nil
	}
	// Path checks both positions for equality, so one valid face suffices.
	if a < 0 || a >= len(board.Tiles) || board.Tiles[a] < 1 || board.Tiles[a] > faceCount {
		return nil
	}
	grid := pairlink.Game{
		Level: pairlink.Level{Rows: board.Rows, Cols: board.Cols},
		Board: board.Tiles,
	}
	return grid.Path(a, b)
}

type generator uint32

// Take the high half of the product. engine.js mirrors this unsigned LCG.
func (g *generator) index(n int) int {
	*g = *g*1664525 + 1013904223
	return int(uint64(*g) * uint64(n) >> 32)
}

func (g *generator) shuffle(faces []int) {
	for i := len(faces) - 1; i > 0; i-- {
		j := g.index(i + 1)
		faces[i], faces[j] = faces[j], faces[i]
	}
}

func New(seed uint32, difficulty int) (*Board, error) {
	level, ok := LevelOf(difficulty)
	if !ok {
		return nil, ErrDifficulty
	}
	size := level.Rows * level.Cols
	board := &Board{Level: level, Tiles: make([]int, size), solution: make([]Pair, 0, level.PairCount())}
	random := generator(seed)
	for i := range board.Tiles {
		board.Tiles[i] = 1
	}

	// First peel pairs of identical placeholders. Every occupied cell has a
	// partner: its nearest neighbour in its column, or, if alone there, the
	// topmost tile in another column via the empty top border.
	candidates := make([]int, 0, size)
	for left := size; left > 0; left -= 2 {
		candidates = candidates[:0]
		for i, face := range board.Tiles {
			if face != 0 {
				candidates = append(candidates, i)
			}
		}
		a := candidates[random.index(left)]
		partners := candidates[:0]
		for _, b := range candidates {
			if FindPath(board, a, b) != nil {
				partners = append(partners, b)
			}
		}
		b := partners[random.index(len(partners))]
		board.solution = append(board.solution, Pair{a, b})
		board.Tiles[a], board.Tiles[b] = 0, 0
	}

	// Each face supplies at most two pairs. On the small board omit four
	// random numbered faces, keeping all seven honours.
	faces := make([]int, faceCount)
	for i := range faces {
		faces[i] = i + 1
	}
	if len(board.solution) < len(faces) {
		random.shuffle(faces[:27])
		faces = faces[len(faces)-len(board.solution):]
	}
	// Place pairs in reverse. At removal time only tiles that were already
	// present at placement can remain, so the original path is still open.
	var deck []int
	for _, pair := range slices.Backward(board.solution) {
		if len(deck) == 0 {
			random.shuffle(faces)
			deck = faces
		}
		board.Tiles[pair[0]], board.Tiles[pair[1]] = deck[0], deck[0]
		deck = deck[1:]
	}
	return board, nil
}

// Solution returns the generator's clearing order. Never include it in /start.
func (b *Board) Solution() []Pair { return slices.Clone(b.solution) }

// Replay accepts any legal clearing order, including alternative matches between
// identical faces. Each successful move consumes exactly two occupied cells.
func Replay(seed uint32, difficulty int, pairs []Pair) (*Board, error) {
	level, ok := LevelOf(difficulty)
	if !ok {
		return nil, ErrDifficulty
	}
	if len(pairs) != level.PairCount() {
		return nil, ErrReplay
	}
	board, err := New(seed, difficulty)
	if err != nil {
		return nil, err
	}
	for _, pair := range pairs {
		a, b := pair[0], pair[1]
		if FindPath(board, a, b) == nil {
			return nil, ErrReplay
		}
		board.Tiles[a], board.Tiles[b] = 0, 0
	}
	return board, nil
}
