// Package acesup deals solvable Aces Up Solitaire games and verifies clears.
// Keep the shuffle and search order in sync with acesup/engine.js.
package acesup

import (
	"bytes"
	"encoding/json"
	"errors"
	"slices"

	"github.com/QuantumNous/new-api/common"
)

const (
	Piles      = 4
	MinActions = 28 + 7 // 28 discards and seven additional deals on easy.
	MaxActions = 256    // Includes reversible moves into empty piles.
)

var (
	ErrDifficulty = errors.New("invalid acesup difficulty")
	ErrReplay     = errors.New("invalid acesup replay")
)

type Level struct {
	Difficulty int `json:"difficulty"`
	Rounds     int `json:"rounds"`
}

var Levels = [...]Level{{1, 8}, {2, 11}, {3, 13}}

type Action struct {
	Type string `json:"type"`
	Pile *int   `json:"pile,omitempty"`
	From *int   `json:"from,omitempty"`
	To   *int   `json:"to,omitempty"`
}

func validPile(p *int) bool {
	return p != nil && *p >= 0 && *p < Piles
}

// No legal action contains a colon inside a key or value. Counting the
// separators catches duplicate keys even when escaped in the input.
func (a *Action) UnmarshalJSON(data []byte) error {
	var fields map[string]json.RawMessage
	var step Action
	if common.Unmarshal(data, &fields) != nil || bytes.Count(data, []byte(":")) != len(fields) ||
		common.Unmarshal(fields["type"], &step.Type) != nil {
		return ErrReplay
	}
	switch step.Type {
	case "deal":
		if len(fields) != 1 {
			return ErrReplay
		}
	case "discard":
		if len(fields) != 2 || common.Unmarshal(fields["pile"], &step.Pile) != nil || !validPile(step.Pile) {
			return ErrReplay
		}
	case "move":
		if len(fields) != 3 || common.Unmarshal(fields["from"], &step.From) != nil ||
			common.Unmarshal(fields["to"], &step.To) != nil || !validPile(step.From) || !validPile(step.To) || *step.From == *step.To {
			return ErrReplay
		}
	default:
		return ErrReplay
	}
	*a = step
	return nil
}

// The top is last. Stock is dealt from the front, in pile order.
// Cards 1..52 are A..K in spades, hearts, diamonds and clubs.
type Game struct {
	Difficulty int          `json:"difficulty"`
	Board      [Piles][]int `json:"board"`
	Stock      []int        `json:"stock"`
	solution   []Action
}

func suit(card int) int { return (card - 1) / 13 }
func rank(card int) int { return (card+11)%13 + 2 } // 2..14

func (g *Game) CanDiscard(pile int) bool {
	if pile < 0 || pile >= Piles || len(g.Board[pile]) == 0 {
		return false
	}
	cards := g.Board[pile]
	card := cards[len(cards)-1]
	for _, other := range g.Board {
		if len(other) > 0 {
			top := other[len(other)-1]
			if suit(top) == suit(card) && rank(top) > rank(card) {
				return true
			}
		}
	}
	return false
}

func (g *Game) Won() bool {
	if len(g.Stock) != 0 {
		return false
	}
	var aces int
	for _, cards := range g.Board {
		if len(cards) != 1 || rank(cards[0]) != 14 {
			return false
		}
		aces |= 1 << suit(cards[0])
	}
	return aces == 15
}

func (g *Game) Apply(a Action) bool {
	switch a.Type {
	case "deal":
		if a.Pile != nil || a.From != nil || a.To != nil || len(g.Stock) < Piles {
			return false
		}
		for i, cards := range g.Board {
			g.Board[i] = append(cards, g.Stock[i])
		}
		g.Stock = g.Stock[Piles:]
	case "discard":
		if a.From != nil || a.To != nil || a.Pile == nil || !g.CanDiscard(*a.Pile) {
			return false
		}
		cards := g.Board[*a.Pile]
		g.Board[*a.Pile] = cards[:len(cards)-1]
	case "move":
		if a.Pile != nil || !validPile(a.From) || !validPile(a.To) || len(g.Board[*a.To]) != 0 || len(g.Board[*a.From]) == 0 {
			return false
		}
		cards := g.Board[*a.From]
		g.Board[*a.To] = []int{cards[len(cards)-1]}
		g.Board[*a.From] = cards[:len(cards)-1]
	default:
		return false
	}
	return true
}

func deal(deck []int, difficulty int) *Game {
	g := &Game{Difficulty: difficulty, Stock: deck[Piles:]}
	for i := range g.Board {
		g.Board[i] = deck[i : i+1 : i+1]
	}
	return g
}

// The bounded search takes available discards first. Splitting only
// multi-card piles rules out move cycles. Players can use any legal
// alternative, including dealing while a discard is available.
func (g Game) solve(budget *int, path *[]Action) bool {
	if *budget == 0 {
		return false
	}
	*budget--
	empty := -1
	for i, cards := range g.Board {
		if g.CanDiscard(i) {
			g.Board[i] = cards[:len(cards)-1]
			if g.solve(budget, path) {
				*path = append(*path, Action{Type: "discard", Pile: new(i)})
				return true
			}
			return false
		}
		if len(cards) == 0 && empty == -1 {
			empty = i
		}
	}
	if g.Won() {
		return true
	}
	if empty >= 0 {
		for i, cards := range g.Board {
			if len(cards) < 2 {
				continue
			}
			next := g
			next.Board[i] = cards[:len(cards)-1]
			next.Board[empty] = cards[len(cards)-1:]
			if next.solve(budget, path) {
				*path = append(*path, Action{Type: "move", From: new(i), To: new(empty)})
				return true
			}
		}
	}
	if len(g.Stock) > 0 && *budget > 0 {
		// Sibling branches share read-only prefixes.
		for i, cards := range g.Board {
			g.Board[i] = slices.Clip(cards)
		}
		g.Apply(Action{Type: "deal"})
		if g.solve(budget, path) {
			*path = append(*path, Action{Type: "deal"})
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

func fourSuits(row []int) bool {
	mask := 0
	for _, card := range row {
		mask |= 1 << suit(card)
	}
	return mask == 15
}

// Each completed row leaves only the highest card seen in each suit, in
// that suit's shuffled home. A repeated suit guarantees a spare and an
// absent suit's column. Place row leaders in those columns or in homes
// freed by earlier placements. In reverse order each leader can reach its
// home after comparing with the previous winner. By induction the final
// winners are the four aces. No card is copied between rows or reused.
func guaranteedDeal(deck []int, difficulty int, state uint32) *Game {
	state = shuffle(deck, state)
	for i := 0; i < len(deck); i += Piles {
		row := deck[i : i+Piles]
		if !fourSuits(row) {
			continue
		}
		// Trade with the next row, wrapping to the first if necessary.
		// Of the three suits unlike other[0], at most one can make
		// that row all-distinct. The current row always gains a pair.
		j := (i + Piles) % len(deck)
		other := deck[j : j+Piles]
		for k, card := range row {
			if suit(card) == suit(other[0]) {
				continue
			}
			row[k], other[0] = other[0], card
			if !fourSuits(other) {
				break
			}
			row[k], other[0] = card, row[k]
		}
	}

	home := []int{0, 1, 2, 3}
	state = shuffle(home, state)
	var highest [4]int
	var path []Action
	for i := 0; i < len(deck); i += Piles {
		if i > 0 {
			path = append(path, Action{Type: "deal"})
		}
		row := deck[i : i+Piles]
		var best, source [4]int
		var order, spare, free []int
		for _, card := range row {
			s := suit(card)
			if best[s] == 0 {
				order = append(order, s)
				best[s] = card
				continue
			}
			if rank(card) > rank(best[s]) {
				card, best[s] = best[s], card
			}
			spare = append(spare, card)
		}
		for s, card := range best {
			if card == 0 {
				free = append(free, home[s])
			}
		}
		for _, s := range order {
			state = shuffle(free, state)
			source[s] = free[0]
			row[free[0]] = best[s]
			free[0] = home[s]
		}
		state = shuffle(free, state)
		for k, card := range spare {
			row[free[k]] = card
			path = append(path, Action{Type: "discard", Pile: new(free[k])})
		}
		slices.Reverse(order)
		for _, s := range order {
			if highest[s] != 0 {
				pile := home[s]
				if rank(highest[s]) > rank(best[s]) {
					pile = source[s]
				}
				path = append(path, Action{Type: "discard", Pile: new(pile)})
				if pile == source[s] {
					continue
				}
			}
			path = append(path, Action{Type: "move", From: new(source[s]), To: new(home[s])})
			highest[s] = best[s]
		}
	}
	g := deal(deck, difficulty)
	g.solution = path
	return g
}

func New(seed uint32, difficulty int) (*Game, error) {
	if difficulty < 1 || difficulty > len(Levels) {
		return nil, ErrDifficulty
	}
	rounds := Levels[difficulty-1].Rounds
	deck := make([]int, 0, Piles*rounds)
	for card := 1; card <= 52; card++ {
		if rank(card) >= 15-rounds {
			deck = append(deck, card)
		}
	}
	state := seed
	for range 96 {
		state = shuffle(deck, state)
		if fourSuits(deck[:Piles]) {
			continue
		}
		g := deal(deck, difficulty)
		budget := 192
		if g.solve(&budget, &g.solution) {
			slices.Reverse(g.solution)
			return g, nil
		}
	}
	return guaranteedDeal(deck, difficulty, state), nil
}

// Solution returns a test witness. It is never part of the public deal.
func (g *Game) Solution() []Action { return slices.Clone(g.solution) }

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
