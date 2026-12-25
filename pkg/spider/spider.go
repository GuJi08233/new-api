// Package spider replays Spider Solitaire from a server seed and a decision log.
// Keep the deck and rules in sync with web/classic/src/pages/Games/spider/engine.js.
package spider

import (
	"errors"
	"slices"
)

const (
	Columns             = 10
	CardsPerRun         = 13
	MaxActions          = 4096
	MaxActionsPerSecond = 8
)

var ErrInvalid = errors.New("invalid spider replay")

// A deal or undo has no move fields. A move always includes both indices,
// including column zero, when encoded as a replay action.
type Action struct {
	Type string `json:"type"`
	*Move
}

type Move struct {
	From  int `json:"from"`
	To    int `json:"to"`
	Count int `json:"count"`
}

// Cards 1..13 are spades and 14..26 hearts. Columns run bottom to top.
// Completed records the suit of each collected run in column order.
type Position struct {
	Tableau   [Columns][]int `json:"tableau"`
	Hidden    [Columns]int   `json:"hidden"`
	Stock     []int          `json:"stock"`
	Completed []int          `json:"completed"`
	Moves     int            `json:"moves"`
}

type Game struct {
	Position
	history []Position
}

func New(difficulty int, seed uint32) (*Game, error) {
	if difficulty != 1 && difficulty != 2 {
		return nil, ErrInvalid
	}
	var deck [8 * CardsPerRun]int
	for i := range deck {
		deck[i] = i%(CardsPerRun*difficulty) + 1
	}
	// Fisher-Yates, scaling the high bits of the same uint32 LCG as JS.
	for i := len(deck) - 1; i > 0; i-- {
		seed = seed*1664525 + 1013904223
		j := uint64(seed) * uint64(i+1) >> 32
		deck[i], deck[j] = deck[j], deck[i]
	}
	g := &Game{}
	for i, card := range deck[:54] {
		col := i % Columns
		g.Tableau[col] = append(g.Tableau[col], card)
		g.Hidden[col] = len(g.Tableau[col]) - 1
	}
	g.Stock = deck[54:]
	g.Completed = []int{}
	return g, nil
}

func (g *Game) Won() bool   { return len(g.Completed) == 8 }
func (g *Game) Points() int { return len(g.Completed) * 100 }

func rank(card int) int { return (card-1)%CardsPerRun + 1 }

// RunLength counts the movable suffix. The rank check stops a heart ace
// and a spade king from crossing the suit boundary in the card encoding.
func (g *Game) RunLength(col int) int {
	if col < 0 || col >= Columns {
		return 0
	}
	pile := g.Tableau[col]
	if len(pile) == 0 {
		return 0
	}
	start := len(pile) - 1
	for start > g.Hidden[col] && rank(pile[start]) < CardsPerRun && pile[start-1] == pile[start]+1 {
		start--
	}
	return len(pile) - start
}

func (g *Game) CanMove(from, to, count int) bool {
	if g.Won() || from < 0 || from >= Columns || to < 0 || to >= Columns || from == to ||
		count < 1 || count > g.RunLength(from) {
		return false
	}
	src, dst := g.Tableau[from], g.Tableau[to]
	return len(dst) == 0 || rank(dst[len(dst)-1]) == rank(src[len(src)-count])+1
}

func (g *Game) CanDeal() bool {
	if g.Won() || len(g.Stock) < Columns {
		return false
	}
	for _, pile := range g.Tableau {
		if len(pile) == 0 {
			return false
		}
	}
	return true
}

func (g *Game) collect(col int) {
	for {
		pile := g.Tableau[col]
		if g.Hidden[col] > 0 && g.Hidden[col] == len(pile) {
			g.Hidden[col]--
		}
		if g.RunLength(col) < CardsPerRun {
			return
		}
		g.Completed = append(slices.Clip(g.Completed), (pile[len(pile)-1]-1)/CardsPerRun)
		g.Tableau[col] = pile[:len(pile)-CardsPerRun]
	}
}

func (g *Game) Apply(a Action) bool {
	if g.Won() {
		return false
	}
	// History shares untouched piles. Clip before appending so a later move
	// into a shortened pile cannot overwrite a previous turn's cards.
	before := g.Position
	switch a.Type {
	case "undo":
		n := len(g.history)
		if n == 0 || a.Move != nil {
			return false
		}
		g.Position = g.history[n-1]
		g.history = g.history[:n-1]
		return true
	case "deal":
		if !g.CanDeal() || a.Move != nil {
			return false
		}
		for col, card := range g.Stock[:Columns] {
			g.Tableau[col] = append(slices.Clip(g.Tableau[col]), card)
			g.collect(col)
		}
		g.Stock = g.Stock[Columns:]
	case "move":
		if a.Move == nil || !g.CanMove(a.From, a.To, a.Count) {
			return false
		}
		src := g.Tableau[a.From]
		cut := len(src) - a.Count
		g.Tableau[a.From] = src[:cut]
		g.Tableau[a.To] = slices.Concat(g.Tableau[a.To], src[cut:])
		g.collect(min(a.From, a.To))
		g.collect(max(a.From, a.To))
	default:
		return false
	}
	g.history = append(g.history, before)
	g.Moves++
	return true
}

func Replay(difficulty int, seed uint32, actions []Action) (*Game, error) {
	if len(actions) == 0 || len(actions) > MaxActions {
		return nil, ErrInvalid
	}
	g, err := New(difficulty, seed)
	if err != nil {
		return nil, err
	}
	for _, a := range actions {
		if !g.Apply(a) {
			return nil, ErrInvalid
		}
	}
	return g, nil
}
