// Package tripeaks deals solvable TriPeaks boards and checks complete replays.
// Keep the shuffle, search order and scoring in sync with tripeaks/engine.js.
package tripeaks

import "errors"

const (
	BoardSize   = 28
	StockSize   = 23
	MaxActions  = BoardSize + StockSize
	PeakBonus   = 10
	allRemoved  = 1<<BoardSize - 1
	searchLimit = 4096
)

var (
	ErrDifficulty = errors.New("invalid tripeaks difficulty")
	ErrReplay     = errors.New("invalid tripeaks replay")
)

type Level struct {
	Difficulty int `json:"difficulty"`
	MinDraws   int `json:"min_draws"`
	MaxDraws   int `json:"max_draws"`
}

// These ranges classify the shortest clear. All players get the full stock.
var Levels = [...]Level{{1, 0, 12}, {2, 13, 17}, {3, 18, StockSize}}

type Action struct {
	Type string `json:"type"`
	Pos  *int   `json:"pos,omitempty"`
}

// Cards 1..52 are A..K in spades, hearts, diamonds, clubs. Board indices run
// left to right from the three summits to the ten exposed cards. Stock[0] is next.
type Game struct {
	Difficulty int            `json:"difficulty"`
	Board      [BoardSize]int `json:"board"`
	Stock      []int          `json:"stock"`
	Waste      int            `json:"waste"`
	Removed    uint32         `json:"-"`
	Streak     int            `json:"-"`
	BestStreak int            `json:"-"`
	Points     int            `json:"-"`
	Peaks      int            `json:"-"`
	solution   *route
}

// The right child always follows the left one. Adjacent peaks share the
// fourth and seventh cards of the base.
var leftChild = [...]int{3, 5, 7, 9, 10, 12, 13, 15, 16, 18, 19, 20, 21, 22, 23, 24, 25, 26}

func playable(board *[BoardSize]int, removed uint32, waste, pos int) bool {
	if pos < 0 || pos >= BoardSize || removed&(1<<pos) != 0 {
		return false
	}
	if pos < len(leftChild) && (removed>>leftChild[pos])&3 != 3 {
		return false
	}
	diff := (board[pos]-1)%13 - (waste-1)%13
	return diff == 1 || diff == -1 || diff == 12 || diff == -12
}

func (g *Game) CanPlay(pos int) bool { return playable(&g.Board, g.Removed, g.Waste, pos) }
func (g *Game) Won() bool            { return g.Removed == allRemoved }

func (g *Game) hasPlay() bool {
	for pos := range g.Board {
		if g.CanPlay(pos) {
			return true
		}
	}
	return false
}

func (g *Game) Apply(a Action) bool {
	if g.Won() {
		return false
	}
	switch a.Type {
	case "play":
		if a.Pos == nil || !g.CanPlay(*a.Pos) {
			return false
		}
		pos := *a.Pos
		g.Removed |= 1 << pos
		g.Waste = g.Board[pos]
		g.Streak++
		g.BestStreak = max(g.BestStreak, g.Streak)
		g.Points += g.Streak
		if pos < 3 {
			g.Peaks++
			g.Points += PeakBonus
		}
	case "draw":
		if a.Pos != nil || len(g.Stock) == 0 || g.hasPlay() {
			return false
		}
		g.Waste, g.Stock = g.Stock[0], g.Stock[1:]
		g.Streak = 0
	default:
		return false
	}
	return true
}

// Scores and suits cannot change the set of legal continuations.
type position struct {
	removed     uint32
	rank, drawn int
}

type route struct {
	pos   int // -1 draws
	draws int // total stock consumed at the end of this route
	next  *route
}

// Every edge removes one card or advances the stock, so the search is acyclic.
// A nil route is a dead end. Keep the first shortest route in board order.
// Discard the entire candidate on budget exhaustion, even if a win was found.
func (g *Game) solve(removed uint32, waste, drawn int, memo map[position]*route) *route {
	if removed == allRemoved {
		return &route{draws: drawn}
	}
	key := position{removed, (waste - 1) % 13, drawn}
	if known, ok := memo[key]; ok {
		return known
	}
	memo[key] = nil
	if len(memo) >= searchLimit {
		return nil
	}
	var best *route
	hasPlay := false
	for pos, card := range g.Board {
		if !playable(&g.Board, removed, waste, pos) {
			continue
		}
		hasPlay = true
		tail := g.solve(removed|1<<pos, card, drawn, memo)
		if len(memo) >= searchLimit {
			return nil
		}
		if tail != nil && (best == nil || tail.draws < best.draws) {
			best = &route{pos, tail.draws, tail}
		}
	}
	if !hasPlay && drawn < len(g.Stock) {
		if tail := g.solve(removed, g.Stock[drawn], drawn+1, memo); tail != nil {
			best = &route{-1, tail.draws, tail}
		}
	}
	memo[key] = best
	return best
}

// Each row contains shuffles whose shortest clears are in the requested band.
// Only used after the bounded search misses. Rotating the rank cycle and
// permuting suits independently for each rank preserve every legal move.
var backupSeeds = [...][13]uint32{
	{3, 4, 11, 13, 14, 28, 32, 38, 55, 73, 84, 98, 107},
	{2, 9, 10, 12, 15, 19, 24, 25, 29, 30, 33, 34, 40},
	{0, 7, 18, 22, 23, 26, 27, 35, 36, 39, 41, 44, 47},
}

func New(seed uint32, difficulty int) (*Game, error) {
	return deal(seed, difficulty, 32)
}

func deal(seed uint32, difficulty, attempts int) (*Game, error) {
	if difficulty < 1 || difficulty > len(Levels) {
		return nil, ErrDifficulty
	}
	level := Levels[difficulty-1]
	// Reshuffle the previous permutation on retries. Restarting with an
	// incremented seed makes adjacent search windows share entire deals.
	memo := make(map[position]*route)
	state := seed
	var deck [52]int
	for i := range deck {
		deck[i] = i + 1
	}
	for attempt := 0; attempt <= attempts; attempt++ {
		if attempt == attempts {
			state = backupSeeds[difficulty-1][seed%13]
			rankShift, suitBits := int(seed/13%13), seed/(13*13)
			for i := range deck {
				rank := i % 13
				suit := i/13 ^ int(suitBits>>(2*rank)&3)
				deck[i] = suit*13 + (rank+rankShift)%13 + 1
			}
		}
		for i := len(deck) - 1; i > 0; i-- {
			state = state*1664525 + 1013904223
			j := uint64(state) * uint64(i+1) >> 32
			deck[i], deck[j] = deck[j], deck[i]
		}
		g := &Game{Difficulty: difficulty, Waste: deck[BoardSize], Stock: deck[BoardSize+1:]}
		copy(g.Board[:], deck[:BoardSize])
		if !g.hasPlay() {
			continue
		}
		clear(memo)
		path := g.solve(0, g.Waste, 0, memo)
		if len(memo) < searchLimit && path != nil && path.draws >= level.MinDraws && path.draws <= level.MaxDraws {
			g.solution = path
			return g, nil
		}
	}
	return nil, errors.New("invalid certified tripeaks deal")
}

// Solution returns a clearing witness for the original deal. Never send it to players.
func (g *Game) Solution() []Action {
	actions := make([]Action, 0, MaxActions)
	for step := g.solution; step != nil && step.next != nil; step = step.next {
		if step.pos < 0 {
			actions = append(actions, Action{Type: "draw"})
		} else {
			pos := step.pos
			actions = append(actions, Action{Type: "play", Pos: &pos})
		}
	}
	return actions
}

// Replay accepts any legal clear, including routes longer than the witness.
func Replay(seed uint32, difficulty int, actions []Action) (*Game, error) {
	if len(actions) < BoardSize || len(actions) > MaxActions {
		return nil, ErrReplay
	}
	g, err := New(seed, difficulty)
	if err != nil {
		return nil, err
	}
	for _, action := range actions {
		if !g.Apply(action) {
			return nil, ErrReplay
		}
	}
	if !g.Won() {
		return nil, ErrReplay
	}
	return g, nil
}
