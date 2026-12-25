// Package triplematch deals layered tiles and verifies a complete action log.
package triplematch

import (
	"errors"
	"math/rand/v2"
	"slices"
)

const (
	Capacity = 7
	// Undo permits one extra pick and stash permits three. Each tool
	// also accounts for one action.
	MaxActions          = 108 + 1 + 3 + 3
	MaxActionsPerSecond = 10
)

var (
	ErrDifficulty = errors.New("invalid triplematch difficulty")
	ErrAction     = errors.New("invalid triplematch action")
)

// Each row is centered on a 14 × 12 half-cell board. Adjacent widths or
// heights of different parity offset the faces by half a tile.
var levels = [...]struct {
	kinds, dealLimit int
	layers           [][]int
}{
	1: {7, 4, [][]int{
		{3, 5, 7, 5, 3}, {2, 3, 3, 2}, {3, 3, 3},
	}},
	2: {10, 6, [][]int{
		{3, 5, 7, 5, 3}, {4, 5, 5, 4}, {3, 5, 3}, {2, 4, 4, 2}, {2, 4, 2},
	}},
	3: {12, 7, [][]int{
		{3, 5, 7, 7, 5, 3}, {3, 5, 7, 5, 3}, {4, 6, 6, 4}, {3, 5, 3},
		{2, 3, 3, 2}, {3, 3}, {2, 4, 2},
	}},
}

type Tile struct {
	ID         int `json:"id"`
	Kind       int `json:"kind"`
	Layer      int `json:"layer"`
	X          int `json:"x"`
	Y          int `json:"y"`
	offBoard   bool
	pickedAt   int
	stashOrder int
}

func (t Tile) covers(lower Tile) bool {
	return t.Layer > lower.Layer && abs(t.X-lower.X) < 2 && abs(t.Y-lower.Y) < 2
}

func abs(n int) int {
	if n < 0 {
		return -n
	}
	return n
}

// IDs start at one. An omitted tile_id cannot accidentally select a tile.
type Action struct {
	Type   string `json:"type"`
	TileID int    `json:"tile_id,omitempty"`
}

type Game struct {
	Tiles                            []Tile
	Tray, Stash                      []int
	ShuffleSeed                      uint32
	Score, Combo, Matches            int
	Picks, lastMatch                 int
	usedUndo, usedStash, usedShuffle bool
}

func New(difficulty int, seed uint32) (*Game, error) {
	game, _, err := deal(difficulty, seed)
	return game, err
}

// deal returns the witness separately so neither the solution nor the deal
// seed needs to be sent to the browser. Only shuffle uses the public seed.
func deal(difficulty int, seed uint32) (*Game, []int, error) {
	if difficulty < 1 || difficulty >= len(levels) {
		return nil, nil, ErrDifficulty
	}
	level := levels[difficulty]
	rng := rand.New(rand.NewPCG(uint64(seed), uint64(difficulty)))
	g := &Game{ShuffleSeed: rng.Uint32()}
	for layer, rows := range level.layers {
		for row, width := range rows {
			for col := 0; col < width; col++ {
				g.Tiles = append(g.Tiles, Tile{
					ID: len(g.Tiles) + 1, Layer: layer, X: 7 - width + 2*col, Y: 6 - len(rows) + 2*row,
				})
			}
		}
	}

	// Random topological order. A tile becomes available exactly when
	// the last intersecting tile on any higher layer has been removed.
	blockers := make([]int, len(g.Tiles))
	var open []int
	for i, tile := range g.Tiles {
		for _, other := range g.Tiles {
			if other.covers(tile) {
				blockers[i]++
			}
		}
		if blockers[i] == 0 {
			open = append(open, i)
		}
	}

	// Every face appears in whole triples. At limit-2, ensure there is
	// a pair before entering the last free slot. At limit-1, close a
	// pair. Its third copy must still be in the bag (counts mod 3).
	// Thus the witness always fits, even without using any tools.
	bag := make([]int, level.kinds)
	for i := 0; i < len(g.Tiles)/3; i++ {
		bag[i%level.kinds] += 3
	}
	rng.Shuffle(len(bag), func(i, j int) { bag[i], bag[j] = bag[j], bag[i] })
	hand := make([]int, level.kinds)
	order := make([]int, 0, len(g.Tiles))
	choices := make([]int, 0, level.kinds)
	held := 0
	for len(open) > 0 {
		n := rng.IntN(len(open))
		index := open[n]
		open = slices.Delete(open, n, n+1)
		tile := &g.Tiles[index]
		order = append(order, tile.ID)
		minHeld := 0
		if held == level.dealLimit-1 {
			minHeld = 2
		} else if held == level.dealLimit-2 && !slices.Contains(hand, 2) {
			minHeld = 1
		}
		choices = choices[:0]
		for kind, count := range bag {
			if count > 0 && hand[kind] >= minHeld {
				choices = append(choices, kind)
			}
		}
		kind := choices[rng.IntN(len(choices))]
		tile.Kind = kind
		bag[kind]--
		held++
		hand[kind]++
		if hand[kind] == 3 {
			hand[kind] = 0
			held -= 3
		}
		for i, lower := range g.Tiles {
			if tile.covers(lower) {
				blockers[i]--
				if blockers[i] == 0 {
					open = append(open, i)
				}
			}
		}
	}
	return g, order, nil
}

func (g *Game) Won() bool  { return g.Matches*3 == len(g.Tiles) }
func (g *Game) Over() bool { return g.Won() || len(g.Tray) == Capacity }

func (g *Game) pick(id int) error {
	if id < 1 || id > len(g.Tiles) {
		return ErrAction
	}
	tile := &g.Tiles[id-1]
	if tile.offBoard {
		index := slices.Index(g.Stash, id)
		if index == -1 {
			return ErrAction
		}
		g.Stash = slices.Delete(g.Stash, index, index+1)
	} else {
		for _, other := range g.Tiles {
			if !other.offBoard && other.covers(*tile) {
				return ErrAction
			}
		}
		tile.offBoard = true
	}
	g.Picks++
	tile.pickedAt = g.Picks
	pos, count := len(g.Tray), 0
	for i, other := range g.Tray {
		if g.Tiles[other-1].Kind == tile.Kind {
			count++
			pos = i + 1
		}
	}
	if count == 2 {
		g.Tray = slices.Delete(g.Tray, pos-2, pos)
		g.Matches++
		g.Combo++
		g.Score += 100 * g.Combo
		g.lastMatch = g.Picks
		return nil
	}
	g.Tray = slices.Insert(g.Tray, pos, id)
	if g.Picks-g.lastMatch >= 3 {
		g.Combo = 0
	}
	return nil
}

func (g *Game) Apply(a Action) error {
	if g.Over() || (a.Type != "pick" && a.TileID != 0) {
		return ErrAction
	}
	switch a.Type {
	case "pick":
		return g.pick(a.TileID)
	case "undo":
		if g.usedUndo || len(g.Tray) == 0 {
			return ErrAction
		}
		// Grouping changes tray order, so search by pick time.
		latest := 0
		for i, id := range g.Tray {
			if g.Tiles[id-1].pickedAt > g.Tiles[g.Tray[latest]-1].pickedAt {
				latest = i
			}
		}
		id := g.Tray[latest]
		tile := &g.Tiles[id-1]
		g.Tray = slices.Delete(g.Tray, latest, latest+1)
		if tile.stashOrder != 0 {
			pos := 0
			for pos < len(g.Stash) && g.Tiles[g.Stash[pos]-1].stashOrder < tile.stashOrder {
				pos++
			}
			g.Stash = slices.Insert(g.Stash, pos, id)
		} else {
			tile.offBoard = false
		}
		g.usedUndo = true
	case "stash":
		if g.usedStash || len(g.Tray) < 3 {
			return ErrAction
		}
		g.Stash = slices.Clone(g.Tray[:3])
		for i, id := range g.Stash {
			g.Tiles[id-1].stashOrder = i + 1
		}
		g.Tray = g.Tray[3:]
		g.usedStash = true
	case "shuffle":
		if g.usedShuffle {
			return ErrAction
		}
		var board []int
		for i, tile := range g.Tiles {
			if !tile.offBoard {
				board = append(board, i)
			}
		}
		if len(board) < 2 {
			return ErrAction
		}
		// Same uint32 LCG and Fisher-Yates order as engine.js.
		state := g.ShuffleSeed
		for i := len(board) - 1; i > 0; i-- {
			state = state*1664525 + 1013904223
			j := int(uint64(state) * uint64(i+1) >> 32)
			a, b := board[i], board[j]
			g.Tiles[a].Kind, g.Tiles[b].Kind = g.Tiles[b].Kind, g.Tiles[a].Kind
		}
		g.usedShuffle = true
	default:
		return ErrAction
	}
	return nil
}

func Replay(difficulty int, seed uint32, actions []Action) (*Game, error) {
	if len(actions) > MaxActions {
		return nil, ErrAction
	}
	game, err := New(difficulty, seed)
	if err != nil {
		return nil, err
	}
	for _, action := range actions {
		if err := game.Apply(action); err != nil {
			return nil, err
		}
	}
	return game, nil
}
