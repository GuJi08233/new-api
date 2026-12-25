// Package pegsolitaire implements the English, European and diamond boards.
package pegsolitaire

import "errors"

var (
	ErrDifficulty = errors.New("invalid peg solitaire difficulty")
	ErrReplay     = errors.New("invalid peg solitaire replay")
)

const (
	Outside = -1
	Empty   = 0
	Peg     = 1
)

// Jump contains the source and destination indices in the full row-major square.
type Jump [2]int

type Board struct {
	Difficulty int   `json:"difficulty"`
	Size       int   `json:"size"`
	Cells      []int `json:"board"`
}

func boardSpec(difficulty int) ([]int, int, bool) {
	switch difficulty {
	case 1:
		return []int{3, 3, 7, 7, 7, 3, 3}, 24, true
	case 2:
		return []int{3, 5, 7, 7, 7, 5, 3}, 10, true
	case 3:
		return []int{1, 3, 5, 7, 9, 7, 5, 3, 1}, 22, true
	default:
		return nil, 0, false
	}
}

// New uses a fixed vacancy per shape. Only the English board starts in the
// center. The other two start two rows above it. testdata/golden.json contains
// a complete single-peg solution for each of these three openings.
func New(difficulty int) (*Board, error) {
	widths, vacancy, ok := boardSpec(difficulty)
	if !ok {
		return nil, ErrDifficulty
	}
	n := len(widths)
	cells := make([]int, n*n)
	for row, width := range widths {
		margin := (n - width) / 2
		for col := range n {
			i := row*n + col
			cells[i] = Outside
			if col >= margin && col < n-margin {
				cells[i] = Peg
			}
		}
	}
	cells[vacancy] = Empty
	return &Board{Difficulty: difficulty, Size: n, Cells: cells}, nil
}

func (b *Board) Remaining() int {
	count := 0
	for _, cell := range b.Cells {
		if cell == Peg {
			count++
		}
	}
	return count
}

// isHole derives the shape from the difficulty instead of trusting mutable
// outside-cell markers when validating a jump.
func (b *Board) isHole(index int) bool {
	widths, _, ok := boardSpec(b.Difficulty)
	if !ok || b.Size != len(widths) || index < 0 || index >= len(b.Cells) {
		return false
	}
	row, col := index/b.Size, index%b.Size
	margin := (b.Size - widths[row]) / 2
	return col >= margin && col < b.Size-margin
}

func (b *Board) CanJump(from, to int) bool {
	if b == nil || b.Size <= 0 || len(b.Cells)%b.Size != 0 || len(b.Cells)/b.Size != b.Size {
		return false
	}
	if from < 0 || from >= len(b.Cells) || to < 0 || to >= len(b.Cells) {
		return false
	}
	// A difference of two indices alone could wrap into the next row.
	dx := from%b.Size - to%b.Size
	dy := from/b.Size - to/b.Size
	if !((dx == 0 && (dy == 2 || dy == -2)) || (dy == 0 && (dx == 2 || dx == -2))) {
		return false
	}
	middle := (from + to) / 2
	if !b.isHole(from) || !b.isHole(middle) || !b.isHole(to) {
		return false
	}
	return b.Cells[from] == Peg && b.Cells[middle] == Peg && b.Cells[to] == Empty
}

func (b *Board) Apply(jump Jump) bool {
	from, to := jump[0], jump[1]
	if !b.CanJump(from, to) {
		return false
	}
	b.Cells[from], b.Cells[(from+to)/2], b.Cells[to] = Empty, Empty, Peg
	return true
}

func (b *Board) CenterFinish() bool {
	if b == nil || b.Size <= 0 || len(b.Cells) == 0 ||
		len(b.Cells)%b.Size != 0 || len(b.Cells)/b.Size != b.Size ||
		!b.isHole(len(b.Cells)/2) {
		return false
	}
	return b.Remaining() == 1 && b.Cells[len(b.Cells)/2] == Peg
}

// Replay accepts any legal solution, including a finish away from the center.
func Replay(difficulty int, jumps []Jump) (*Board, error) {
	board, err := New(difficulty)
	if err != nil {
		return nil, err
	}
	if len(jumps) != board.Remaining()-1 {
		return nil, ErrReplay
	}
	for _, jump := range jumps {
		if !board.Apply(jump) {
			return nil, ErrReplay
		}
	}
	if board.Remaining() != 1 {
		return nil, ErrReplay
	}
	return board, nil
}
