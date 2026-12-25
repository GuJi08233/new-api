// Package freecell implements the deterministic, fully exposed FreeCell deal
// and validates the browser's compact action log.
package freecell

import (
	"errors"
	"strings"
)

const (
	Casual              = 1
	Classic             = 2
	Cell                = 8
	Foundation          = 12
	MaxActions          = 4096
	MaxActionsPerSecond = 8
)

var ErrInvalidReplay = errors.New("invalid freecell replay")

// Cards 1..52 are ordered by suit (spades, hearts, diamonds, clubs).
// Piles 0..7 are columns, 8..11 cells. Foundations 12..15 store top ranks.
type Position struct {
	Piles       [Foundation][]int `json:"piles"`
	Foundations [4]int            `json:"foundations"`
}

type Game struct {
	Position
	Actions int // Includes undos, for the replay speed limit.
	history []Position
}

func suit(card int) int { return (card - 1) / 13 }
func rank(card int) int { return (card-1)%13 + 1 }
func red(s int) bool    { return s == 1 || s == 2 }
func stacks(card, base int) bool {
	return rank(card)+1 == rank(base) && red(suit(card)) != red(suit(base))
}

// New uses a certified base shuffle, then renames suits and permutes columns
// of equal length. XOR preserves both suit equality and opposite colors.
// Thus each solution in testdata/golden.json works for every variant after
// applying the same permutation to the pile numbers.
func New(seed uint32, difficulty int) (*Game, error) {
	if difficulty != Casual && difficulty != Classic {
		return nil, ErrInvalidReplay
	}
	state := (1 + seed%128 + uint32(difficulty-1)*128) * 0x9e3779b9
	var deck [52]int
	for i := range deck {
		deck[i] = i + 1
	}
	for i := len(deck) - 1; i > 0; i-- {
		state = state*1664525 + 1013904223
		j := int(uint64(state) * uint64(i+1) >> 32)
		deck[i], deck[j] = deck[j], deck[i]
	}
	if difficulty == Casual {
		// Keep the six lowest ranks in the lower half and expose two aces.
		next := 28
		for i := 0; i < 28; i++ {
			if rank(deck[i]) > 6 {
				continue
			}
			for rank(deck[next]) <= 6 {
				next++
			}
			deck[i], deck[next] = deck[next], deck[i]
			next++
		}
		for i := 51; i >= 50; i-- {
			j := 28
			for rank(deck[j]) != 1 {
				j++
			}
			deck[i], deck[j] = deck[j], deck[i]
		}
	}
	variant := int(seed / 128)
	mask := variant % 4
	variant /= 4
	columns := [Cell]int{0, 1, 2, 3, 4, 5, 6, 7}
	for i := range columns {
		remaining := 4 - i%4
		j := i + variant%remaining
		variant /= remaining
		columns[i], columns[j] = columns[j], columns[i]
	}
	g := &Game{}
	for i := range g.Piles {
		g.Piles[i] = []int{}
	}
	for i, card := range deck {
		col := columns[i%Cell]
		g.Piles[col] = append(g.Piles[col], (suit(card)^mask)*13+rank(card))
	}
	return g, nil
}

func (g *Game) Moves() int { return len(g.history) }
func (g *Game) Won() bool  { return g.Foundations == [4]int{13, 13, 13, 13} }

// The card immediately above each card identifies every stack regardless
// of column order. A zero denotes a collected card. The two values outside
// the deck distinguish a column head from a card in a free cell.
func (p *Position) layout() [52]byte {
	var links [52]byte
	for i, pile := range p.Piles {
		above := byte(53)
		if i >= Cell {
			above = 54
		}
		for _, card := range pile {
			links[card-1] = above
			above = byte(card)
		}
	}
	return links
}

// RewardMoves caps credited time using distinct positions on the final
// path. Repeated transfers between cells and cycles still count toward the
// speed limit and the player's move counter.
func (g *Game) RewardMoves() int {
	seen := make(map[[52]byte]struct{}, len(g.history)+1)
	seen[g.layout()] = struct{}{}
	for i := range g.history {
		seen[g.history[i].layout()] = struct{}{}
	}
	return len(seen) - 1
}

func (g *Game) SupermoveLimit(to int) int {
	capacity := 1
	for _, pile := range g.Piles[Cell:] {
		if len(pile) == 0 {
			capacity++
		}
	}
	for i, pile := range g.Piles[:Cell] {
		if i != to && len(pile) == 0 {
			capacity *= 2
		}
	}
	return capacity
}

func (g *Game) CanMove(from, to, count int) bool {
	if g.Won() || from < 0 || from >= Foundation || to < 0 || to >= 16 || from == to || count < 1 {
		return false
	}
	source := g.Piles[from]
	start := len(source) - count
	if start < 0 {
		return false
	}
	card := source[start]
	if to >= Foundation {
		return count == 1 && to == Foundation+suit(card) && g.Foundations[suit(card)]+1 == rank(card)
	}
	target := g.Piles[to]
	if to >= Cell {
		return count == 1 && len(target) == 0
	}
	if len(target) > 0 && !stacks(card, target[len(target)-1]) {
		return false
	}
	if count > g.SupermoveLimit(to) {
		return false
	}
	for i := start + 1; i < len(source); i++ {
		if !stacks(source[i], source[i-1]) {
			return false
		}
	}
	return true
}

// Only collect a higher rank when neither opposite suit can still need it
// as a base. Aces and twos are unconditionally safe.
func (g *Game) safeSource() int {
nextPile:
	for from, pile := range g.Piles {
		if len(pile) == 0 {
			continue
		}
		card := pile[len(pile)-1]
		s, r := suit(card), rank(card)
		if g.Foundations[s]+1 != r {
			continue
		}
		if r > 2 {
			for other, top := range g.Foundations {
				if red(other) != red(s) && top < r-1 {
					continue nextPile
				}
			}
		}
		return from
	}
	return -1
}

func (g *Game) move(from, to, count int) {
	source := g.Piles[from]
	start := len(source) - count
	if to >= Foundation {
		g.Foundations[to-Foundation]++
	} else {
		// Previous positions share slices. Never overwrite their backing data.
		dest := g.Piles[to]
		g.Piles[to] = append(dest[:len(dest):len(dest)], source[start:]...)
	}
	g.Piles[from] = source[:start]
}

// Apply accepts one three-digit lowercase hex move (from, to, count),
// a safe cascade (+) or an undo (-). A cascade is one reversible step.
func (g *Game) Apply(action string) error {
	if g.Won() || g.Actions >= MaxActions {
		return ErrInvalidReplay
	}
	switch action {
	case "-":
		last := len(g.history) - 1
		if last < 0 {
			return ErrInvalidReplay
		}
		g.Position = g.history[last]
		g.history = g.history[:last]
	case "+":
		from := g.safeSource()
		if from < 0 {
			return ErrInvalidReplay
		}
		g.history = append(g.history, g.Position)
		for from >= 0 {
			p := g.Piles[from]
			g.move(from, Foundation+suit(p[len(p)-1]), 1)
			from = g.safeSource()
		}
	default:
		if len(action) != 3 {
			return ErrInvalidReplay
		}
		const digits = "0123456789abcdef"
		from := strings.IndexByte(digits, action[0])
		to := strings.IndexByte(digits, action[1])
		count := strings.IndexByte(digits, action[2])
		if !g.CanMove(from, to, count) {
			return ErrInvalidReplay
		}
		g.history = append(g.history, g.Position)
		g.move(from, to, count)
	}
	g.Actions++
	return nil
}

func Replay(seed uint32, difficulty int, actions string) (*Game, error) {
	if len(actions) == 0 || len(actions) > 3*MaxActions {
		return nil, ErrInvalidReplay
	}
	g, err := New(seed, difficulty)
	if err != nil {
		return nil, err
	}
	for len(actions) > 0 {
		n := 3
		if actions[0] == '+' || actions[0] == '-' {
			n = 1
		}
		if len(actions) < n || g.Apply(actions[:n]) != nil {
			return nil, ErrInvalidReplay
		}
		actions = actions[n:]
	}
	return g, nil
}
