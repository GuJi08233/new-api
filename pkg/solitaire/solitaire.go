// Package solitaire implements server-side Klondike with unlimited redeals.
package solitaire

import (
	"bytes"
	"crypto/sha256"
	"errors"
	"slices"
)

const (
	Classic   = 1
	Challenge = 2

	// Pile IDs used in move requests. Cards are stored bottom to top.
	Columns    = 7
	Foundation = Columns // 7..10 in suit order
	Waste      = Foundation + 4
	stock      = Waste + 1

	// Keep even very long games within the MySQL TEXT limit for session state.
	undoLimit = 1024
)

var ErrMove = errors.New("invalid solitaire move")

// Card is 1..52 in spades, hearts, diamonds, clubs order. Zero is a card back.
type Card int

func (c Card) Suit() int { return (int(c) - 1) / 13 }
func (c Card) Rank() int { return (int(c)-1)%13 + 1 }
func (c Card) red() bool { return c.Suit() == 1 || c.Suit() == 2 }

func (c Card) fits(below Card) bool {
	return c.Rank()+1 == below.Rank() && c.red() != below.red()
}

type turn struct {
	From     int
	To       int
	Count    int
	Revealed bool
}

// Game is private session data. Only View may be sent to a player.
type Game struct {
	Difficulty int
	Piles      [stock + 1][]Card
	Hidden     [Columns]int
	Moves      int
	History    []turn
}

type View struct {
	Difficulty      int             `json:"difficulty"`
	Tableau         [Columns][]Card `json:"tableau"`
	Foundations     [4]int          `json:"foundations"` // highest rank by suit, zero if empty
	StockCount      int             `json:"stock_count"`
	Waste           []Card          `json:"waste"`
	Moves           int             `json:"moves"`
	CanUndo         bool            `json:"can_undo"`
	CanAutoComplete bool            `json:"can_auto_complete"`
	Won             bool            `json:"won"`
}

func (g *Game) View() View {
	v := View{
		Difficulty:      g.Difficulty,
		StockCount:      len(g.Piles[stock]),
		Moves:           g.Moves,
		CanUndo:         len(g.History) > 0 && !g.Won(),
		CanAutoComplete: g.CanAutoComplete(),
		Won:             g.Won(),
	}
	for i, hidden := range g.Hidden {
		pile := g.Piles[i]
		v.Tableau[i] = make([]Card, len(pile))
		copy(v.Tableau[i][hidden:], pile[hidden:])
	}
	for i := range v.Foundations {
		v.Foundations[i] = len(g.Piles[Foundation+i])
	}
	waste := g.Piles[Waste]
	v.Waste = append([]Card{}, waste[max(0, len(waste)-g.drawSize()):]...)
	return v
}

// New verifies actual shuffled deals using the same moves as the player.
// The search is bounded; the fallback constructs a win in reverse.
func New(difficulty int, seed [32]byte) (*Game, error) {
	if difficulty != Classic && difficulty != Challenge {
		return nil, errors.New("invalid solitaire difficulty")
	}
	var deck [52]Card
	for attempt := range 64 {
		deck = shuffledDeck(seed, byte(attempt))
		// deal takes a value copy, so trying the solution cannot change the original.
		if deal(difficulty, deck).solve() {
			return deal(difficulty, deck), nil
		}
	}
	return reverseDeal(difficulty, deck), nil
}

// A card's shuffle key is SHA-256(seed || attempt || card), with both suffixes
// encoded as one byte. Stable byte ordering gives Go and Web Crypto the same
// permutation without depending on a specific runtime's random number stream.
func shuffledDeck(seed [32]byte, attempt byte) [52]Card {
	var deck [52]Card
	var keys [53][32]byte
	var input [34]byte
	copy(input[:], seed[:])
	input[32] = attempt
	for i := range deck {
		card := Card(i + 1)
		deck[i] = card
		input[33] = byte(card)
		keys[card] = sha256.Sum256(input[:])
	}
	slices.SortStableFunc(deck[:], func(a, b Card) int {
		return bytes.Compare(keys[a][:], keys[b][:])
	})
	return deck
}

func deal(difficulty int, deck [52]Card) *Game {
	g := &Game{Difficulty: difficulty}
	offset := 0
	for i := range g.Hidden {
		g.Hidden[i] = i
		end := offset + i + 1
		g.Piles[i] = deck[offset:end:end]
		offset = end
	}
	g.Piles[stock] = deck[offset:]
	return g
}

// solve only accepts a deal after a complete legal playthrough. It need not
// find every win. Moves either advance a foundation, reveal a card, free a
// column or consume waste. Never move an exposed king between empty columns.
func (g *Game) solve() bool {
	// Try the deepest columns before the waste.
	sources := [...]int{6, 5, 4, 3, 2, 1, 0, Waste}
	recycled := false
play:
	for !g.Won() {
		for _, from := range sources {
			pile := g.Piles[from]
			if len(pile) > 0 && g.Move(from, Foundation+pile[len(pile)-1].Suit(), 1) == nil {
				recycled = false
				continue play
			}
		}
		for _, from := range sources {
			count := 1
			if from != Waste {
				count = len(g.Piles[from]) - g.Hidden[from]
				if count == 0 || (g.Hidden[from] == 0 && g.Piles[from][0].Rank() == 13) {
					continue
				}
			}
			for to := range Columns {
				if g.Move(from, to, count) == nil {
					recycled = false
					continue play
				}
			}
		}
		if len(g.Piles[stock]) == 0 {
			if recycled {
				return false
			}
			recycled = true
		}
		if g.Draw() != nil {
			return false
		}
	}
	return true
}

// Place the cards of each shuffled pile from kings to aces. Drawing the
// entire stock reverses it, so build that pile in the opposite order. Then
// the lowest remaining rank is always exposed, even in draw-three mode.
func reverseDeal(difficulty int, deck [52]Card) *Game {
	game := deal(difficulty, deck)
	for col := range Columns {
		slices.SortStableFunc(game.Piles[col], func(a, b Card) int {
			return b.Rank() - a.Rank()
		})
	}
	slices.SortStableFunc(game.Piles[stock], func(a, b Card) int {
		return a.Rank() - b.Rank()
	})
	return game
}

func (g *Game) drawSize() int {
	if g.Difficulty == Challenge {
		return 3
	}
	return 1
}

// transfer also implements the inverse of draws and redeals. A packet
// turns over only when travelling between stock and waste.
func (g *Game) transfer(from, to, count int) {
	src := g.Piles[from]
	cut := len(src) - count
	g.Piles[to] = append(g.Piles[to], src[cut:]...)
	g.Piles[from] = src[:cut]
	if from == stock || to == stock {
		dst := g.Piles[to]
		slices.Reverse(dst[len(dst)-count:])
	}
}

func (g *Game) play(from, to, count int) {
	g.transfer(from, to, count)
	revealed := from < Columns && g.Hidden[from] > 0 && len(g.Piles[from]) == g.Hidden[from]
	if revealed {
		g.Hidden[from]--
	}
	g.Moves++
	if len(g.History) == undoLimit {
		g.History = g.History[1:]
	}
	g.History = append(g.History, turn{from, to, count, revealed})
}

func (g *Game) Draw() error {
	if left := len(g.Piles[stock]); left > 0 {
		g.play(stock, Waste, min(left, g.drawSize()))
	} else if left := len(g.Piles[Waste]); left > 0 {
		g.play(Waste, stock, left)
	} else {
		return ErrMove
	}
	return nil
}

func (g *Game) Move(from, to, count int) error {
	if from < 0 || from > Waste || to < 0 || to >= Waste || from == to || count < 1 || g.Won() {
		return ErrMove
	}
	src, dst := g.Piles[from], g.Piles[to]
	if count > len(src) || (from >= Columns && count != 1) || (from < Columns && count > len(src)-g.Hidden[from]) {
		return ErrMove
	}
	run := src[len(src)-count:]
	card := run[0]
	if to >= Foundation {
		if count != 1 || to != Foundation+card.Suit() || card.Rank() != len(dst)+1 {
			return ErrMove
		}
	} else {
		for i := 1; i < len(run); i++ {
			if !run[i].fits(run[i-1]) {
				return ErrMove
			}
		}
		if len(dst) == 0 {
			if card.Rank() != 13 {
				return ErrMove
			}
		} else if !card.fits(dst[len(dst)-1]) {
			return ErrMove
		}
	}
	g.play(from, to, count)
	return nil
}

func (g *Game) Undo() error {
	n := len(g.History)
	if n == 0 || g.Won() {
		return ErrMove
	}
	last := g.History[n-1]
	g.transfer(last.To, last.From, last.Count)
	if last.Revealed {
		g.Hidden[last.From]++
	}
	g.History = g.History[:n-1]
	g.Moves--
	return nil
}

func (g *Game) Won() bool {
	for suit := range 4 {
		if len(g.Piles[Foundation+suit]) != 13 {
			return false
		}
	}
	return true
}

// Score is the highest difficulty tier cleared in this session.
func (g *Game) Score() int {
	if g.Won() {
		return g.Difficulty
	}
	return 0
}

func (g *Game) CanAutoComplete() bool {
	return len(g.Piles[stock]) == 0 && len(g.Piles[Waste]) == 0 && g.Hidden == [Columns]int{} && !g.Won()
}

func (g *Game) AutoComplete() error {
	if !g.CanAutoComplete() {
		return ErrMove
	}
	// With descending runs, the lowest remaining rank is always exposed.
	// Collect in rank order, counting the whole operation as one action.
	for rank := 1; rank <= 13; rank++ {
		for i := range Columns {
			pile := g.Piles[i]
			if len(pile) == 0 || pile[len(pile)-1].Rank() != rank {
				continue
			}
			to := Foundation + pile[len(pile)-1].Suit()
			if len(g.Piles[to]) != rank-1 {
				return ErrMove
			}
			g.transfer(i, to, 1)
		}
	}
	if !g.Won() {
		return ErrMove
	}
	g.History = nil
	g.Moves++
	return nil
}
