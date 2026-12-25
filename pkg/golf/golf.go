// Package golf deals solvable Golf Solitaire games and validates full clears.
// Keep the shuffle, search order and scoring in sync with golf/engine.js.
package golf

import (
	"bytes"
	"encoding/json"
	"errors"
	"slices"

	"github.com/QuantumNous/new-api/common"
)

const (
	Columns     = 7
	MinActions  = 28
	MaxActions  = 51 // The initial waste is the only card that cannot be played.
	searchLimit = 4096
)

var (
	ErrDifficulty = errors.New("invalid golf difficulty")
	ErrReplay     = errors.New("invalid golf replay")
)

type Level struct {
	Difficulty int  `json:"difficulty"`
	Rows       int  `json:"rows"`
	Wrap       bool `json:"wrap"`
}

var Levels = [...]Level{{1, 4, true}, {2, 5, true}, {3, 5, false}}

type Action struct {
	Type string `json:"type"`
	Col  *int   `json:"col,omitempty"`
}

// UnmarshalJSON distinguishes column zero from null and forbids a column
// even if null on a draw. No valid key or value contains a colon, so counting
// separators also catches duplicate fields collapsed by map decoding.
func (a *Action) UnmarshalJSON(data []byte) error {
	var fields map[string]json.RawMessage
	var action Action
	if common.Unmarshal(data, &fields) != nil || bytes.Count(data, []byte(":")) != len(fields) ||
		common.Unmarshal(fields["type"], &action.Type) != nil {
		return ErrReplay
	}
	switch action.Type {
	case "play":
		if len(fields) != 2 || common.Unmarshal(fields["col"], &action.Col) != nil ||
			action.Col == nil || *action.Col < 0 || *action.Col >= Columns {
			return ErrReplay
		}
	case "draw":
		if len(fields) != 1 {
			return ErrReplay
		}
	default:
		return ErrReplay
	}
	*a = action
	return nil
}

// Cards 1..52 run A..K in spades, hearts, diamonds and clubs. The last
// card of each column is exposed. Stock[0] is the next draw.
type Game struct {
	Difficulty int            `json:"difficulty"`
	Board      [Columns][]int `json:"board"`
	Stock      []int          `json:"stock"`
	Waste      int            `json:"waste"`
	Streak     int            `json:"-"`
	BestStreak int            `json:"-"`
	Points     int            `json:"-"`
	solution   []Action
}

func adjacent(card, waste int, wrap bool) bool {
	diff := (card-1)%13 - (waste-1)%13
	return diff == 1 || diff == -1 || wrap && (diff == 12 || diff == -12)
}

func (g *Game) CanPlay(col int) bool {
	if col < 0 || col >= Columns || len(g.Board[col]) == 0 {
		return false
	}
	cards := g.Board[col]
	return adjacent(cards[len(cards)-1], g.Waste, Levels[g.Difficulty-1].Wrap)
}

func (g *Game) hasPlay() bool {
	for col := range g.Board {
		if g.CanPlay(col) {
			return true
		}
	}
	return false
}

func (g *Game) Won() bool {
	for _, cards := range g.Board {
		if len(cards) != 0 {
			return false
		}
	}
	return true
}

func (g *Game) Perfect() bool {
	return g.Won() && g.Streak == Columns*Levels[g.Difficulty-1].Rows
}

func (g *Game) Apply(a Action) bool {
	switch a.Type {
	case "play":
		if a.Col == nil || !g.CanPlay(*a.Col) {
			return false
		}
		col := *a.Col
		cards := g.Board[col]
		g.Waste, g.Board[col] = cards[len(cards)-1], cards[:len(cards)-1]
		g.Streak++
		g.Points += 10
		if g.Streak > 1 && g.Streak > g.BestStreak {
			g.Points += 5
		}
		g.BestStreak = max(g.BestStreak, g.Streak)
		if g.Won() {
			g.Points += 20 * len(g.Stock)
			if g.Perfect() {
				g.Points += 100
			}
		}
	case "draw":
		if a.Col != nil || len(g.Stock) == 0 || g.Won() || g.hasPlay() {
			return false
		}
		g.Waste, g.Stock = g.Stock[0], g.Stock[1:]
		g.Streak = 0
	default:
		return false
	}
	return true
}

// Each move shortens one column or advances the stock, so revisiting a
// position can only repeat a failed branch. Suits and score do not affect it.
type position struct {
	heights     [Columns]uint8
	rank, drawn int
}

func (g *Game) solve(p position, remaining int, seen map[position]bool) bool {
	if remaining == 0 {
		return true
	}
	if seen[p] || len(seen) >= searchLimit {
		return false
	}
	seen[p] = true
	hasPlay := false
	for col, height := range p.heights {
		if height == 0 {
			continue
		}
		card := g.Board[col][height-1]
		if !adjacent(card, p.rank, Levels[g.Difficulty-1].Wrap) {
			continue
		}
		hasPlay = true
		next := p
		next.heights[col]--
		next.rank = (card-1)%13 + 1
		if g.solve(next, remaining-1, seen) {
			g.solution = append(g.solution, Action{Type: "play", Col: new(col)})
			return true
		}
	}
	if !hasPlay && p.drawn < len(g.Stock) {
		p.rank = (g.Stock[p.drawn]-1)%13 + 1
		p.drawn++
		if g.solve(p, remaining, seen) {
			g.solution = append(g.solution, Action{Type: "draw"})
			return true
		}
	}
	return false
}

func shuffle(cards []int, state uint32) uint32 {
	for i := len(cards) - 1; i > 0; i-- {
		state = state*1664525 + 1013904223
		j := uint64(state) * uint64(i+1) >> 32
		cards[i], cards[j] = cards[j], cards[i]
	}
	return state
}

// Build a connected, balanced graph with two edges in each direction
// between neighboring ranks. Its Euler circuit uses 52 cards (48 without
// wrapping), at most four per rank. Shuffle the edges independently of the
// physical cards so neither the suit nor a fixed set of reserves gives away
// the direction of the next play.
func guaranteedDeal(deck []int, level Level, state uint32) *Game {
	var cards, edges [13][]int
	state = shuffle(deck, state)
	for _, card := range deck {
		r := (card - 1) % 13
		cards[r] = append(cards[r], card)
	}
	for r := range edges {
		if r > 0 || level.Wrap {
			edges[r] = append(edges[r], (r+12)%13, (r+12)%13)
		}
		if r < 12 || level.Wrap {
			edges[r] = append(edges[r], (r+1)%13, (r+1)%13)
		}
		state = shuffle(edges[r], state)
	}

	// Hierholzer's algorithm. Skip the repeated closing vertex and take
	// one distinct card for each remaining vertex in the reverse walk.
	stack := []int{(deck[0] - 1) % 13}
	var walk []int
	for len(stack) > 0 {
		r := stack[len(stack)-1]
		if len(edges[r]) > 0 {
			stack = append(stack, edges[r][0])
			edges[r] = edges[r][1:]
			continue
		}
		stack = stack[:len(stack)-1]
		if len(stack) > 0 {
			walk = append(walk, cards[r][0])
			cards[r] = cards[r][1:]
		}
	}

	// Construct backwards from the last play. At a draw the board already
	// contains exactly the cards that will still be present at that step.
	// Reserve enough of the walk for every column and the initial waste.
	remaining := Columns * level.Rows
	drawBudget := int(uint64(state) * uint64(len(walk)-remaining) >> 32)
	order := make([]int, remaining+drawBudget)
	for i := range order {
		order[i] = -1 // Optional draw, shuffled among the mandatory plays.
		if i < remaining {
			order[i] = i % Columns
		}
	}
	state = shuffle(order, state)
	g := &Game{Difficulty: level.Difficulty}
	for _, col := range order {
		if col == -1 {
			g.Waste = walk[1]
			if len(g.solution) == 0 || g.hasPlay() {
				continue
			}
			g.Stock = append(g.Stock, walk[0])
			g.solution = append(g.solution, Action{Type: "draw"})
		} else {
			g.Board[col] = append(g.Board[col], walk[0])
			g.solution = append(g.solution, Action{Type: "play", Col: new(col)})
			remaining--
		}
		walk = walk[1:]
		if remaining == 0 {
			break
		}
	}
	g.Waste = walk[0]
	slices.Reverse(g.solution)
	slices.Reverse(g.Stock)
	draws := len(g.Stock)
	g.Stock = append(g.Stock, walk[1:]...)
	for _, rest := range cards {
		g.Stock = append(g.Stock, rest...)
	}
	shuffle(g.Stock[draws:], state)
	return g
}

func New(seed uint32, difficulty int) (*Game, error) {
	if difficulty < 1 || difficulty > len(Levels) {
		return nil, ErrDifficulty
	}
	level := Levels[difficulty-1]
	var deck [52]int
	for i := range deck {
		deck[i] = i + 1
	}
	size := Columns * level.Rows
	seen := make(map[position]bool)
	state := seed
	// Reshuffle the previous permutation, so consecutive seeds do not
	// converge on the same deal after a failed search.
	for range 32 {
		state = shuffle(deck[:], state)
		g := &Game{Difficulty: difficulty, Waste: deck[size], Stock: deck[size+1:]}
		p := position{rank: (g.Waste-1)%13 + 1}
		for col := range g.Board {
			start := col * level.Rows
			g.Board[col] = deck[start : start+level.Rows : start+level.Rows]
			p.heights[col] = uint8(level.Rows)
		}
		if !g.hasPlay() {
			continue
		}
		clear(seen)
		if g.solve(p, size, seen) {
			slices.Reverse(g.solution)
			return g, nil
		}
	}
	return guaranteedDeal(deck[:], level, state), nil
}

// Solution is a witness for tests, never included in the start response.
func (g *Game) Solution() []Action {
	return slices.Clone(g.solution)
}

func Replay(seed uint32, difficulty int, actions []Action) (*Game, error) {
	if len(actions) < MinActions || len(actions) > MaxActions {
		return nil, ErrReplay
	}
	g, err := New(seed, difficulty)
	if err != nil {
		return nil, err
	}
	for _, a := range actions {
		if !g.Apply(a) {
			return nil, ErrReplay
		}
	}
	if !g.Won() {
		return nil, ErrReplay
	}
	return g, nil
}
