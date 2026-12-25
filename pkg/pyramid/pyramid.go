// Package pyramid implements deterministic, replay-verified Pyramid Solitaire.
// The browser and server intentionally share the same compact action protocol.
package pyramid

import (
	"errors"
	"slices"

	"github.com/QuantumNous/new-api/common"
)

const (
	Easy     = 1
	Standard = 2
	Hard     = 3

	Layers              = 7
	PyramidCards        = 28
	StockCards          = 24
	MaxActions          = 4096
	MaxActionsPerSecond = 8

	// Source IDs used by pair and remove_king actions. Pyramid positions are 0..27.
	StockSource = -1
	WasteSource = -2
)

var ErrInvalidReplay = errors.New("invalid pyramid replay")
var ErrInvalidDifficulty = errors.New("invalid pyramid difficulty")

// Level describes one of the three deterministic difficulty modes.
type Level struct {
	Difficulty   int `json:"difficulty"`
	Layers       int `json:"layers"`
	PyramidCards int `json:"pyramid_cards"`
	MaxRecycles  int `json:"max_recycles"`
}

var Levels = [...]Level{
	{Difficulty: Easy, Layers: Layers, PyramidCards: PyramidCards, MaxRecycles: 2},
	{Difficulty: Standard, Layers: Layers, PyramidCards: PyramidCards, MaxRecycles: 1},
	{Difficulty: Hard, Layers: Layers, PyramidCards: PyramidCards, MaxRecycles: 0},
}

func LevelOf(difficulty int) (Level, bool) {
	if difficulty < Easy || difficulty > Hard {
		return Level{}, false
	}
	return Levels[difficulty-1], true
}

// Action is one accepted operation in a replay transcript. A and B are pyramid
// positions, StockSource, or WasteSource for pair/remove_king. draw/recycle do
// not use either field.
type Action struct {
	Type string `json:"type"`
	A    int    `json:"a,omitempty"`
	B    int    `json:"b,omitempty"`
}

// MarshalJSON keeps draw/recycle compact while retaining explicit zero-valued
// pyramid positions. omitempty alone would silently drop position zero, which
// would make a valid transcript impossible to submit.
func (a Action) MarshalJSON() ([]byte, error) {
	var wire struct {
		Type string `json:"type"`
		A    *int   `json:"a,omitempty"`
		B    *int   `json:"b,omitempty"`
	}
	wire.Type = a.Type
	switch a.Type {
	case "draw", "recycle":
	case "remove_king":
		wire.A = &a.A
	case "pair":
		wire.A, wire.B = &a.A, &a.B
	default:
		return nil, ErrInvalidReplay
	}
	return common.Marshal(wire)
}

// Position is the complete public game state. A zero pyramid card is removed.
// Stock and Waste are ordered from oldest to newest, with the last item on top.
type Position struct {
	Pyramid  [PyramidCards]int `json:"pyramid"`
	Stock    []int             `json:"stock"`
	Waste    []int             `json:"waste"`
	Recycles int               `json:"recycles"`
	Draws    int               `json:"draws"`
	Moves    int               `json:"moves"`
}

type Game struct {
	Position
	Difficulty  int `json:"difficulty"`
	MaxRecycles int `json:"max_recycles"`
	Actions     int `json:"actions"`
	solution    []Action
}

func cardRank(card int) int { return (card-1)%13 + 1 }
func cardSuit(card int) int { return (card - 1) / 13 }

// RankOf and SuitOf use the same 1..52 card encoding as the browser engine.
func RankOf(card int) int { return cardRank(card) }
func SuitOf(card int) int { return cardSuit(card) }

// generator mirrors the unsigned LCG used by engine.js.
type generator uint32

func (g *generator) next() uint32 {
	*g = *g*1664525 + 1013904223
	return uint32(*g)
}

func (g *generator) index(n int) int { return int(uint64(g.next()) * uint64(n) >> 32) }

func (g *generator) shuffle(cards []int) {
	for i := len(cards) - 1; i > 0; i-- {
		j := g.index(i + 1)
		cards[i], cards[j] = cards[j], cards[i]
	}
}

// New builds the deal in clearing order. Each row can be cleared once the
// rows below it are gone. Two odd rows get a king, the other two get a stock
// match. Each step up in difficulty splits one more pair in each of two rows
// into two stock matches. Thus 2, 6 or 10 of the 24 stock slots are reserved.
func New(seed uint32, difficulty int) (*Game, error) {
	level, ok := LevelOf(difficulty)
	if !ok {
		return nil, ErrInvalidDifficulty
	}
	random := generator(seed ^ uint32(difficulty)*0x9e3779b9)
	var inventory [14][]int
	for card := 1; card <= 52; card++ {
		rank := cardRank(card)
		inventory[rank] = append(inventory[rank], card)
	}
	for rank := 1; rank <= 13; rank++ {
		random.shuffle(inventory[rank])
	}

	// Four copies of each complementary rank pair account for every non-king.
	pairs := make([]int, 0, 24)
	for low := 1; low <= 6; low++ {
		for range 4 {
			pairs = append(pairs, low)
		}
	}
	random.shuffle(pairs)
	odd := []int{inventory[13][0], inventory[13][1], 0, 0}
	inventory[13] = inventory[13][2:]
	random.shuffle(odd)

	g := &Game{Difficulty: difficulty, MaxRecycles: level.MaxRecycles}
	g.Waste = []int{}
	var plan []Action
	var partners []int
	for width := Layers; width > 0; width-- {
		start := width * (width - 1) / 2
		slots := make([]int, width)
		for i := range slots {
			slots[i] = start + i
		}
		random.shuffle(slots)
		stockMatches := width % 2
		if width%2 == 1 {
			king := odd[0]
			odd = odd[1:]
			if king != 0 {
				g.Pyramid[slots[0]] = king
				plan = append(plan, RemoveKingAction(slots[0]))
				slots = slots[1:]
				stockMatches = 0
			}
		}
		if width > Layers-2*(difficulty-Easy) {
			stockMatches += 2
		}
		for len(slots) > 0 {
			low := pairs[0]
			pairs = pairs[1:]
			high := 13 - low
			a, b := inventory[low][0], inventory[high][0]
			inventory[low], inventory[high] = inventory[low][1:], inventory[high][1:]
			if random.index(2) == 1 {
				a, b = b, a
			}
			g.Pyramid[slots[0]] = a
			if stockMatches > 0 {
				stockMatches--
				partners = append(partners, b)
				plan = append(plan, PairAction(slots[0], StockSource))
				slots = slots[1:]
			} else {
				g.Pyramid[slots[1]] = b
				plan = append(plan, PairAction(slots[0], slots[1]))
				slots = slots[2:]
			}
		}
	}

	// Shuffle empty slots among the spare cards, then fill them from the top
	// in plan order. Even with no recycles, a single pass suffices.
	g.Stock = make([]int, len(partners), StockCards)
	for rank := 1; rank <= 13; rank++ {
		g.Stock = append(g.Stock, inventory[rank]...)
	}
	random.shuffle(g.Stock)
	top := len(g.Stock) - 1
	for _, action := range plan {
		if action.B == StockSource {
			for g.Stock[top] != 0 {
				g.solution = append(g.solution, DrawAction())
				top--
			}
			g.Stock[top] = partners[0]
			partners = partners[1:]
			top--
		}
		g.solution = append(g.solution, action)
	}
	return g, nil
}

// Solution returns the winning transcript for the initial deal. It is never
// included in the public position or the start response.
func (g *Game) Solution() []Action {
	return slices.Clone(g.solution)
}

func (g *Game) Won() bool {
	for _, card := range g.Pyramid {
		if card != 0 {
			return false
		}
	}
	return true
}

func (g *Game) Removed() int {
	n := 0
	for _, card := range g.Pyramid {
		if card == 0 {
			n++
		}
	}
	return n
}

func (g *Game) RewardMoves() int { return g.Removed() }

func (g *Game) CanDraw() bool { return !g.Won() && len(g.Stock) > 0 }

func (g *Game) CanRecycle() bool {
	return !g.Won() && len(g.Stock) == 0 && len(g.Waste) > 0 && g.Recycles < g.MaxRecycles
}

func (g *Game) exposedPyramid(index int) bool {
	if index < 0 || index >= PyramidCards || g.Pyramid[index] == 0 {
		return false
	}
	row := 0
	for row < Layers-1 && index >= (row+1)*(row+2)/2 {
		row++
	}
	if row == Layers-1 {
		return true
	}
	next := (row + 1) * (row + 2) / 2
	col := index - row*(row+1)/2
	return g.Pyramid[next+col] == 0 && g.Pyramid[next+col+1] == 0
}

func (g *Game) sourceCard(source int) (int, bool) {
	switch source {
	case StockSource:
		if len(g.Stock) == 0 {
			return 0, false
		}
		return g.Stock[len(g.Stock)-1], true
	case WasteSource:
		if len(g.Waste) == 0 {
			return 0, false
		}
		return g.Waste[len(g.Waste)-1], true
	default:
		if !g.exposedPyramid(source) {
			return 0, false
		}
		return g.Pyramid[source], true
	}
}

func (g *Game) Exposed(source int) bool { _, ok := g.sourceCard(source); return ok }

func (g *Game) Card(source int) int {
	card, _ := g.sourceCard(source)
	return card
}

func (g *Game) CanRemoveKing(source int) bool {
	card, ok := g.sourceCard(source)
	return ok && cardRank(card) == 13
}

func (g *Game) CanPair(a, b int) bool {
	if a == b {
		return false
	}
	ca, oka := g.sourceCard(a)
	cb, okb := g.sourceCard(b)
	return oka && okb && cardRank(ca)+cardRank(cb) == 13
}

func (g *Game) clearSource(source int) {
	switch source {
	case StockSource:
		g.Stock = g.Stock[:len(g.Stock)-1]
	case WasteSource:
		g.Waste = g.Waste[:len(g.Waste)-1]
	default:
		g.Pyramid[source] = 0
	}
}

// Apply validates and applies one transcript action. Invalid operations do not
// mutate the game or consume the action budget.
func (g *Game) Apply(action Action) error {
	if g == nil || g.Won() || g.Actions >= MaxActions {
		return ErrInvalidReplay
	}
	switch action.Type {
	case "remove_king":
		if action.B != 0 || !g.CanRemoveKing(action.A) {
			return ErrInvalidReplay
		}
		g.clearSource(action.A)
	case "pair":
		if !g.CanPair(action.A, action.B) {
			return ErrInvalidReplay
		}
		g.clearSource(action.A)
		g.clearSource(action.B)
	case "draw":
		if action.A != 0 || action.B != 0 || !g.CanDraw() {
			return ErrInvalidReplay
		}
		card := g.Stock[len(g.Stock)-1]
		g.Stock = g.Stock[:len(g.Stock)-1]
		g.Waste = append(g.Waste, card)
		g.Draws++
	case "recycle":
		if action.A != 0 || action.B != 0 || !g.CanRecycle() {
			return ErrInvalidReplay
		}
		for i := len(g.Waste) - 1; i >= 0; i-- {
			g.Stock = append(g.Stock, g.Waste[i])
		}
		g.Waste = []int{}
		g.Recycles++
	default:
		return ErrInvalidReplay
	}
	g.Moves++
	g.Actions++
	return nil
}

func Replay(seed uint32, difficulty int, actions []Action) (*Game, error) {
	if len(actions) == 0 || len(actions) > MaxActions {
		return nil, ErrInvalidReplay
	}
	g, err := New(seed, difficulty)
	if err != nil {
		return nil, err
	}
	for _, action := range actions {
		if err := g.Apply(action); err != nil {
			return nil, ErrInvalidReplay
		}
	}
	return g, nil
}

// Constructors make transcripts readable in Go fixtures and leave the wire
// representation in one place.
func PairAction(a, b int) Action         { return Action{Type: "pair", A: a, B: b} }
func RemoveKingAction(source int) Action { return Action{Type: "remove_king", A: source} }
func DrawAction() Action                 { return Action{Type: "draw"} }
func RecycleAction() Action              { return Action{Type: "recycle"} }
