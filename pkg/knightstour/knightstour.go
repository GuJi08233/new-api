// Package knightstour contains the deterministic board and replay rules for
// the Knight's Tour skill game.
package knightstour

import "errors"

var (
	ErrDifficulty = errors.New("invalid knight's tour difficulty")
	ErrStart      = errors.New("invalid knight's tour start")
	ErrReplay     = errors.New("invalid knight's tour replay")
)

// Position is a zero-based row and column on the board.
type Position struct {
	R int `json:"r"`
	C int `json:"c"`
}

// Board describes a deterministic opening. The path contains the starting
// square only when returned by Replay, so clients can keep their move list
// separately while a session stores the opening parameters.
type Board struct {
	Difficulty int `json:"difficulty"`
	Size       int `json:"size"`
	StartR     int `json:"start_r"`
	StartC     int `json:"start_c"`
}

// Result is a validated complete tour.
type Result struct {
	Board  *Board     `json:"board"`
	Path   []Position `json:"path"`
	Closed bool       `json:"closed"`
}

// Size returns the board side for a difficulty level.
func Size(difficulty int) (int, bool) {
	switch difficulty {
	case 1:
		return 5, true
	case 2:
		return 6, true
	case 3:
		return 8, true
	default:
		return 0, false
	}
}

// StartPosition deterministically maps a session seed to a solvable opening.
// On 5x5, only the 13 even-colour squares admit a full tour. Every square is
// valid on the 6x6 and 8x8 boards.
func StartPosition(difficulty int, seed uint32) (Position, error) {
	size, ok := Size(difficulty)
	if !ok {
		return Position{}, ErrDifficulty
	}
	index := int(seed % uint32(size*size))
	if size == 5 {
		// With an odd row width, the row-major index has parity (r+c)%2.
		// The 13 even indices are exactly the possible starting squares.
		index = 2 * int(seed%13)
	}
	return Position{R: index / size, C: index % size}, nil
}

// New creates the opening selected by seed.
func New(difficulty int, seed uint32) (*Board, error) {
	size, ok := Size(difficulty)
	if !ok {
		return nil, ErrDifficulty
	}
	start, err := StartPosition(difficulty, seed)
	if err != nil {
		return nil, err
	}
	return &Board{Difficulty: difficulty, Size: size, StartR: start.R, StartC: start.C}, nil
}

// IsKnightMove reports whether two positions are a legal chess knight move.
func IsKnightMove(from, to Position) bool {
	dr, dc := abs(from.R-to.R), abs(from.C-to.C)
	return (dr == 2 && dc == 1) || (dr == 1 && dc == 2)
}

// Replay validates exactly N*N-1 destinations after the supplied opening.
// It rejects out-of-range, malformed, repeated and non-knight moves.
func Replay(difficulty, startR, startC int, steps []Position) (*Result, error) {
	size, ok := Size(difficulty)
	if !ok {
		return nil, ErrDifficulty
	}
	start := Position{R: startR, C: startC}
	if !onBoard(size, start) || difficulty == 1 && (startR+startC)%2 != 0 {
		return nil, ErrStart
	}
	if len(steps) != size*size-1 {
		return nil, ErrReplay
	}
	seen := make([]bool, size*size)
	seen[start.R*size+start.C] = true
	path := make([]Position, 0, size*size)
	path = append(path, start)
	previous := start
	for _, next := range steps {
		if !onBoard(size, next) || !IsKnightMove(previous, next) {
			return nil, ErrReplay
		}
		index := next.R*size + next.C
		if seen[index] {
			return nil, ErrReplay
		}
		seen[index] = true
		path = append(path, next)
		previous = next
	}
	return &Result{
		Board:  &Board{Difficulty: difficulty, Size: size, StartR: start.R, StartC: start.C},
		Path:   path,
		Closed: ClosedTour(path),
	}, nil
}

// Validate is an alias useful to callers that only need the replay check.
func Validate(difficulty int, start Position, steps []Position) (*Result, error) {
	return Replay(difficulty, start.R, start.C, steps)
}

// ReplaySeed validates a replay against the opening selected by seed.
func ReplaySeed(difficulty int, seed uint32, steps []Position) (*Result, error) {
	board, err := New(difficulty, seed)
	if err != nil {
		return nil, err
	}
	return Replay(difficulty, board.StartR, board.StartC, steps)
}

// ClosedTour reports whether a complete path returns to its opening square in
// one legal knight move. It deliberately does not check coverage, so callers
// that accept untrusted paths should validate with Replay first.
func ClosedTour(path []Position) bool {
	return len(path) > 1 && IsKnightMove(path[len(path)-1], path[0])
}

func onBoard(size int, position Position) bool {
	return position.R >= 0 && position.R < size && position.C >= 0 && position.C < size
}

func abs(value int) int {
	if value < 0 {
		return -value
	}
	return value
}
