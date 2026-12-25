// Package mahjong implements the deterministic rules for Mahjong Solitaire.
package mahjong

import (
	"errors"
	"slices"
)

const (
	MaxShuffles         = 2
	MaxActions          = 256
	MaxActionsPerSecond = 8
)

var (
	ErrDifficulty = errors.New("invalid mahjong difficulty")
	ErrAction     = errors.New("invalid mahjong action")
)

type Level struct {
	Difficulty int    `json:"difficulty"`
	Key        string `json:"key"`
	Tiles      int    `json:"tiles"`
	Layers     int    `json:"layers"`
}

var Levels = []Level{
	{Difficulty: 1, Key: "pagoda", Tiles: 48, Layers: 3},
	{Difficulty: 2, Key: "pyramid", Tiles: 72, Layers: 4},
	{Difficulty: 3, Key: "tortoise", Tiles: 108, Layers: 5},
}

func LevelOf(difficulty int) (Level, bool) {
	for _, level := range Levels {
		if level.Difficulty == difficulty {
			return level, true
		}
	}
	return Level{}, false
}

type Tile struct {
	ID      int  `json:"id"`
	Kind    int  `json:"kind"`
	Layer   int  `json:"layer"`
	X       int  `json:"x"`
	Y       int  `json:"y"`
	Removed bool `json:"removed,omitempty"`
}

type Action struct {
	Type   string `json:"type"`
	First  int    `json:"first,omitempty"`
	Second int    `json:"second,omitempty"`
	TileID int    `json:"tile_id,omitempty"`
	PairID int    `json:"pair_id,omitempty"`
}

type Game struct {
	Difficulty int    `json:"difficulty"`
	Tiles      []Tile `json:"tiles"`
	Score      int    `json:"score"`
	Combo      int    `json:"combo"`
	Matches    int    `json:"matches"`
	Shuffles   int    `json:"shuffles"`
	Actions    int    `json:"actions"`
	// History is deliberately private. A session stores only the public setup and
	// the server rebuilds this history while replaying the browser log.
	history      []matchRecord
	shuffleState uint32
	witness      []Action
}

type matchRecord struct {
	first, second int
	score, combo  int
}

// Each layer lists its row widths. Centering rows in half-tile units lets an
// upper tile overlap two rows or columns while neighbors on a row touch.
var layouts = map[int][][]int{
	1: {{8, 8, 8}, {5, 6, 5}, {4, 4}},
	2: {{8, 8, 8, 8}, {6, 8, 6}, {6, 6}, {4, 4}},
	3: {{6, 8, 10, 10, 8, 6}, {6, 8, 8, 6}, {5, 6, 5}, {4, 4, 4}, {2, 2}},
}

func next(state *uint32) uint32 {
	*state = *state*1664525 + 1013904223
	return *state
}

func randomIndex(state *uint32, n int) int { return int(uint64(next(state)) * uint64(n) >> 32) }

func abs(n int) int {
	if n < 0 {
		return -n
	}
	return n
}

func covers(higher, lower Tile) bool {
	return higher.Layer > lower.Layer && abs(higher.X-lower.X) < 2 && abs(higher.Y-lower.Y) < 2
}

func sideTouch(a, b Tile) bool { return a.Layer == b.Layer && abs(a.Y-b.Y) < 2 && abs(a.X-b.X) == 2 }

func CanPair(a, b int) bool {
	if a == b {
		return true
	}
	season := func(k int) bool { return k >= 14 && k <= 17 }
	flower := func(k int) bool { return k >= 18 && k <= 21 }
	return (season(a) && season(b)) || (flower(a) && flower(b))
}

func tileIndex(g *Game, id int) int {
	if id < 1 || id > len(g.Tiles) {
		return -1
	}
	return id - 1
}

func (g *Game) Free(id int) bool {
	i := tileIndex(g, id)
	if i < 0 || g.Tiles[i].Removed {
		return false
	}
	t := g.Tiles[i]
	left, right := false, false
	for _, other := range g.Tiles {
		if other.Removed {
			continue
		}
		if covers(other, t) {
			return false
		}
		if sideTouch(other, t) {
			if other.X < t.X {
				left = true
			} else {
				right = true
			}
		}
	}
	return !left || !right
}

func (g *Game) FreeTileIDs() []int {
	ids := make([]int, 0)
	for _, t := range g.Tiles {
		if g.Free(t.ID) {
			ids = append(ids, t.ID)
		}
	}
	return ids
}

func (g *Game) PairFor(id int) (int, bool) {
	i := tileIndex(g, id)
	if i < 0 || !g.Free(id) {
		return 0, false
	}
	for _, t := range g.Tiles {
		if t.ID != id && !t.Removed && CanPair(g.Tiles[i].Kind, t.Kind) && g.Free(t.ID) {
			return t.ID, true
		}
	}
	return 0, false
}

func (g *Game) Hint() (int, int, bool) {
	for _, action := range g.witness {
		i, j := tileIndex(g, action.First), tileIndex(g, action.Second)
		if i >= 0 && j >= 0 && !g.Tiles[i].Removed && !g.Tiles[j].Removed && g.Free(action.First) && g.Free(action.Second) && CanPair(g.Tiles[i].Kind, g.Tiles[j].Kind) {
			return action.First, action.Second, true
		}
	}
	for _, id := range g.FreeTileIDs() {
		if pair, ok := g.PairFor(id); ok {
			return id, pair, true
		}
	}
	return 0, 0, false
}

func (g *Game) Won() bool { return g.Matches*2 == len(g.Tiles) }

func (g *Game) Deadlocked() bool {
	if g.Won() {
		return false
	}
	_, _, ok := g.Hint()
	return !ok
}

func (g *Game) Over() bool { return g.Won() || g.Actions >= MaxActions || g.Deadlocked() }

// ShuffleSeed is the deterministic state reserved for the remaining-face shuffle.
// It depends only on public tile faces, never on the private generator state.
func (g *Game) ShuffleSeed() uint32 { return g.shuffleState }

func (g *Game) Remaining() int {
	n := 0
	for _, t := range g.Tiles {
		if !t.Removed {
			n++
		}
	}
	return n
}

func New(difficulty int, seed uint32) (*Game, error) {
	level, ok := LevelOf(difficulty)
	if !ok {
		return nil, ErrDifficulty
	}
	g := &Game{Difficulty: difficulty, Tiles: make([]Tile, 0, level.Tiles)}
	for layer, rows := range layouts[difficulty] {
		for row, width := range rows {
			for col := 0; col < width; col++ {
				g.Tiles = append(g.Tiles, Tile{
					ID: len(g.Tiles) + 1, Layer: layer,
					X: 2*col + 1 - width, Y: 2*row + 1 - len(rows),
				})
			}
		}
	}
	if len(g.Tiles) != level.Tiles {
		return nil, ErrDifficulty
	}

	// Remove two free positions on the same layer at a time. Every layer
	// stays even, so the highest nonempty layer always has at least two
	// exposed row ends (or two singletons). No seed can strand a tile.
	state := seed ^ (0x9e3779b9 + uint32(difficulty)*0x85ebca6b)
	free := make([][]int, level.Layers)
	layers := make([]int, 0, level.Layers)
	for len(g.witness) < level.Tiles/2 {
		for i := range free {
			free[i] = free[i][:0]
		}
		for _, tile := range g.Tiles {
			if g.Free(tile.ID) {
				free[tile.Layer] = append(free[tile.Layer], tile.ID)
			}
		}
		layers = layers[:0]
		for layer, ids := range free {
			if len(ids) >= 2 {
				layers = append(layers, layer)
			}
		}
		if len(layers) == 0 {
			return nil, ErrDifficulty
		}
		ids := free[layers[randomIndex(&state, len(layers))]]
		i := randomIndex(&state, len(ids))
		ids[0], ids[i] = ids[i], ids[0]
		first, second := ids[0], ids[1+randomIndex(&state, len(ids)-1)]
		g.Tiles[first-1].Removed, g.Tiles[second-1].Removed = true, true
		g.witness = append(g.witness, Action{Type: "match", First: first, Second: second})
	}

	// Rebuild in reverse, drawing two pairs of each kind without replacement.
	kinds := make([]int, level.Tiles/2)
	for i := range kinds {
		kinds[i] = i / 2
	}
	for i := len(g.witness) - 1; i >= 0; i-- {
		j := randomIndex(&state, i+1)
		pair := g.witness[i]
		for _, id := range []int{pair.First, pair.Second} {
			g.Tiles[id-1].Kind = kinds[j]
			g.Tiles[id-1].Removed = false
		}
		kinds[j] = kinds[i]
	}
	for _, tile := range g.Tiles {
		g.shuffleState ^= uint32(tile.Kind)
		next(&g.shuffleState)
	}
	return g, nil
}

func (g *Game) match(first, second int) error {
	i, j := tileIndex(g, first), tileIndex(g, second)
	if i < 0 || j < 0 || i == j || !g.Free(first) || !g.Free(second) || !CanPair(g.Tiles[i].Kind, g.Tiles[j].Kind) {
		return ErrAction
	}
	g.Tiles[i].Removed = true
	g.Tiles[j].Removed = true
	g.Matches++
	g.Combo++
	g.Score += 100 * g.Combo
	g.history = append(g.history, matchRecord{first, second, g.Score, g.Combo})
	return nil
}

func (g *Game) Apply(a Action) error {
	if g.Won() || g.Actions >= MaxActions {
		return ErrAction
	}
	if a.Type != "match" && (a.First != 0 || a.Second != 0 || a.TileID != 0 || a.PairID != 0) {
		return ErrAction
	}
	switch a.Type {
	case "match":
		if a.TileID != 0 || a.PairID != 0 {
			if a.First != 0 || a.Second != 0 {
				return ErrAction
			}
			a.First, a.Second = a.TileID, a.PairID
		}
		if err := g.match(a.First, a.Second); err != nil {
			return err
		}
	case "shuffle":
		if g.Shuffles >= MaxShuffles || len(g.FreeTileIDs()) < 2 {
			return ErrAction
		}
		g.shuffleRemaining()
		g.Shuffles++
	case "undo":
		if len(g.history) == 0 {
			return ErrAction
		}
		last := g.history[len(g.history)-1]
		g.Tiles[last.first-1].Removed = false
		g.Tiles[last.second-1].Removed = false
		g.history = g.history[:len(g.history)-1]
		g.Matches--
		g.Score, g.Combo = 0, 0
		if len(g.history) > 0 {
			prev := g.history[len(g.history)-1]
			g.Score, g.Combo = prev.score, prev.combo
		}
	default:
		return ErrAction
	}
	g.Actions++
	return nil
}

func (g *Game) shuffleRemaining() {
	idx := make([]int, 0, len(g.Tiles))
	for i, t := range g.Tiles {
		if !t.Removed {
			idx = append(idx, i)
		}
	}
	for i := len(idx) - 1; i > 0; i-- {
		a, b := idx[i], idx[randomIndex(&g.shuffleState, i+1)]
		g.Tiles[a].Kind, g.Tiles[b].Kind = g.Tiles[b].Kind, g.Tiles[a].Kind
	}
	if _, _, ok := g.Hint(); ok {
		return
	}
	// A season or flower may have no identical twin left. Its matching
	// group still has an even count, so swap a compatible face into view.
	free := g.FreeTileIDs()
	a, b := free[0]-1, free[1]-1
	for k, t := range g.Tiles {
		if !t.Removed && k != a && CanPair(g.Tiles[a].Kind, t.Kind) {
			g.Tiles[b].Kind, g.Tiles[k].Kind = t.Kind, g.Tiles[b].Kind
			return
		}
	}
}

func Replay(difficulty int, seed uint32, actions []Action) (*Game, error) {
	if len(actions) > MaxActions {
		return nil, ErrAction
	}
	g, err := New(difficulty, seed)
	if err != nil {
		return nil, err
	}
	for _, a := range actions {
		if err := g.Apply(a); err != nil {
			return nil, err
		}
	}
	return g, nil
}

func Solution(g *Game) []Action {
	return slices.Clone(g.witness)
}
