// Package colorlines implements the deterministic Color Lines board and replay
// protocol. The arithmetic and random draw order are mirrored by the browser
// engine in pages/Games/colorlines/engine.js.
package colorlines

import "errors"

const (
	Size              = 9
	Colors            = 7
	InitialBalls      = 5
	PreviewBalls      = 3
	MaxMoves          = 8192
	MaxMovesPerSecond = 4
	MaxCombo          = 5
)

var ErrInvalidReplay = errors.New("invalid colorlines replay")

// Move is a compact zero-based board-index move. The browser sends the same
// values as [from, to] pairs, while the named fields make Go replays readable.
type Move struct {
	From int `json:"from"`
	To   int `json:"to"`
}

// Step describes the visible result of a legal move. It is useful to render a
// local game without duplicating line detection in the UI.
type Step struct {
	From, To int
	Moved    int
	Cleared  []int
	Spawned  []int
	Lines    int
	Points   int
	Combo    int
	Over     bool
}

type Game struct {
	rng       uint32
	Board     [Size * Size]int
	Next      [PreviewBalls]int
	Score     int
	Moves     int
	Combo     int
	BestCombo int
	Lines     int
	Over      bool
	Last      Step
}

// New creates a board from seed, placing five balls and reserving three next
// colours. Mulberry32 is deliberately kept in integer arithmetic for JS/Go
// parity, including uint32 wraparound.
func New(seed uint32) *Game {
	g := &Game{rng: seed}
	g.spawnRandom(InitialBalls)
	for i := range g.Next {
		g.Next[i] = g.draw(Colors) + 1
	}
	return g
}

func (g *Game) draw(n int) int {
	g.rng += 0x6D2B79F5
	t := g.rng
	t = (t ^ (t >> 15)) * (t | 1)
	t = (t + (t^(t>>7))*(t|61)) ^ t
	return int((t ^ (t >> 14)) % uint32(n))
}

func (g *Game) emptyCells() []int {
	empty := make([]int, 0, Size*Size)
	for i, value := range g.Board {
		if value == 0 {
			empty = append(empty, i)
		}
	}
	return empty
}

func (g *Game) spawnRandom(count int) []int {
	spawned := make([]int, 0, count)
	for i := 0; i < count; i++ {
		empty := g.emptyCells()
		if len(empty) == 0 {
			break
		}
		colour := g.draw(Colors) + 1
		index := empty[g.draw(len(empty))]
		g.Board[index] = colour
		spawned = append(spawned, index)
	}
	return spawned
}

func validIndex(index int) bool { return index >= 0 && index < Size*Size }

// Reachable reports whether a ball can travel through empty orthogonal cells
// from one board index to another. The source is treated as empty while the
// search runs, exactly as it is during a real move.
func Reachable(board [Size * Size]int, from, to int) bool {
	if !validIndex(from) || !validIndex(to) || from == to || board[from] == 0 || board[to] != 0 {
		return false
	}
	seen := [Size * Size]bool{}
	queue := make([]int, 1, Size*Size)
	queue[0] = from
	seen[from] = true
	for head := 0; head < len(queue); head++ {
		index := queue[head]
		if index == to {
			return true
		}
		_, col := index/Size, index%Size
		for _, next := range [4]int{
			index - Size,
			index + Size,
			index - 1,
			index + 1,
		} {
			if (next == index-1 && col == 0) || (next == index+1 && col == Size-1) || !validIndex(next) || seen[next] {
				continue
			}
			if next != from && board[next] != 0 {
				continue
			}
			seen[next] = true
			queue = append(queue, next)
		}
	}
	return false
}

func linePoints(length int) int {
	if length < 5 {
		return 0
	}
	return length * (length - 3)
}

// ScoreForLine returns the score for one maximal line and combo streak. The
// base sequence is 5→10, 6→18, 7→28, 8→40, then continues quadratically.
func ScoreForLine(length, combo int) int {
	if combo < 1 {
		combo = 1
	}
	if combo > MaxCombo {
		combo = MaxCombo
	}
	return linePoints(length) * combo
}

func collectLines(board [Size * Size]int, seeds []int, combo int) (cleared []int, lines, points int) {
	marked := [Size * Size]bool{}
	seen := make(map[[3]int]bool)
	directions := [][2]int{{0, 1}, {1, 0}, {1, 1}, {1, -1}}
	for _, seed := range seeds {
		if !validIndex(seed) || board[seed] == 0 {
			continue
		}
		colour := board[seed]
		for direction, delta := range directions {
			dr, dc := delta[0], delta[1]
			row, col := seed/Size, seed%Size
			for row-dr >= 0 && row-dr < Size && col-dc >= 0 && col-dc < Size && board[(row-dr)*Size+col-dc] == colour {
				row -= dr
				col -= dc
			}
			start := row*Size + col
			key := [3]int{start, direction, colour}
			if seen[key] {
				continue
			}
			seen[key] = true
			cells := make([]int, 0, Size)
			for row >= 0 && row < Size && col >= 0 && col < Size && board[row*Size+col] == colour {
				cells = append(cells, row*Size+col)
				row += dr
				col += dc
			}
			if len(cells) < 5 {
				continue
			}
			lines++
			points += ScoreForLine(len(cells), combo)
			for _, cell := range cells {
				marked[cell] = true
			}
		}
	}
	for cell, clear := range marked {
		if clear {
			cleared = append(cleared, cell)
		}
	}
	return cleared, lines, points
}

func (g *Game) clearAt(index int) (cleared []int, lines, points int) {
	cleared, lines, points = collectLines(g.Board, []int{index}, min(g.Combo+1, MaxCombo))
	if lines == 0 {
		g.Combo = 0
		return nil, 0, 0
	}
	g.Combo++
	if g.Combo > g.BestCombo {
		g.BestCombo = g.Combo
	}
	for _, cell := range cleared {
		g.Board[cell] = 0
	}
	g.Lines += lines
	return cleared, lines, points
}

func (g *Game) clearSpawned(seeds []int) (cleared []int, lines, points int) {
	cleared, lines, points = collectLines(g.Board, seeds, min(g.Combo+1, MaxCombo))
	if lines == 0 {
		return nil, 0, 0
	}
	g.Combo++
	if g.Combo > g.BestCombo {
		g.BestCombo = g.Combo
	}
	for _, cell := range cleared {
		g.Board[cell] = 0
	}
	g.Lines += lines
	return cleared, lines, points
}

// Place applies one move and reports whether it was legal. Invalid moves leave
// every field, including the RNG state, untouched.
func (g *Game) Place(from, to int) bool {
	if g.Over || g.Moves >= MaxMoves || !Reachable(g.Board, from, to) {
		return false
	}
	colour := g.Board[from]
	g.Board[from], g.Board[to] = 0, colour
	g.Moves++
	step := Step{From: from, To: to, Moved: colour}
	cleared, lines, points := g.clearAt(to)
	step.Cleared, step.Lines, step.Points = cleared, lines, points
	if lines == 0 {
		// The preview is consumed only when the move did not clear anything.
		for _, colour := range g.Next {
			empty := g.emptyCells()
			if len(empty) == 0 {
				break
			}
			cell := empty[g.draw(len(empty))]
			g.Board[cell] = colour
			step.Spawned = append(step.Spawned, cell)
		}
		for i := range g.Next {
			g.Next[i] = g.draw(Colors) + 1
		}
		if len(step.Spawned) > 0 {
			// All lines completed by one three-ball deal are one clear event.
			// This keeps the streak multiplier independent of scan order.
			more, moreLines, morePoints := g.clearSpawned(step.Spawned)
			step.Cleared = append(step.Cleared, more...)
			step.Lines += moreLines
			step.Points += morePoints
		}
	}
	g.Score += step.Points
	step.Combo = g.Combo
	g.Over = len(g.emptyCells()) == 0
	step.Over = g.Over
	g.Last = step
	return true
}

// Move is an alias used by callers that think in terms of turns.
func (g *Game) Move(from, to int) bool { return g.Place(from, to) }

func Replay(seed uint32, moves []Move) (*Game, error) {
	if len(moves) > MaxMoves {
		return nil, ErrInvalidReplay
	}
	game := New(seed)
	for _, move := range moves {
		if !game.Place(move.From, move.To) {
			return nil, ErrInvalidReplay
		}
	}
	return game, nil
}
