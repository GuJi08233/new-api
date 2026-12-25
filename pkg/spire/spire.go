// Package spire replays a complete tower from the server's seed and player decisions.
// Keep the integer rules in sync with web/classic/src/pages/Games/spire/engine.js.
package spire

import (
	"errors"
	"slices"
)

const (
	MaxActions          = 1024
	MaxActionsPerSecond = 5
	MaxHP               = 80
	Upgrade             = 21 // Card IDs 0..20, followed by their upgraded versions.
)

type Action struct {
	Type  string `json:"type"`
	Index *int   `json:"index,omitempty"`
}

type Room struct {
	Kind    string `json:"kind"`
	Enemy   int    `json:"enemy"`
	HP      int    `json:"hp"`
	Power   int    `json:"power"`
	Opening int    `json:"opening"`
	Draft   [3]int `json:"draft"`
}

type Intent struct {
	Type  string `json:"type"`
	Value int    `json:"value"`
}

type Game struct {
	Tower       [10]Room `json:"tower"`
	Pool        []int    `json:"pool"`
	RNG         uint32   `json:"rng"`
	Floor       int      `json:"floor"`
	Phase       string   `json:"phase"`
	Turn        int      `json:"turn"`
	HP          int      `json:"hp"`
	Block       int      `json:"block"`
	Poison      int      `json:"poison"`
	Thorns      int      `json:"thorns"`
	Energy      int      `json:"energy"`
	Combo       int      `json:"combo"`
	EnemyHP     int      `json:"enemyHP"`
	EnemyBlock  int      `json:"enemyBlock"`
	EnemyPoison int      `json:"enemyPoison"`
	Charge      int      `json:"charge"`
	Weak        int      `json:"weak"`
	Vulnerable  int      `json:"vulnerable"`
	Deck        []int    `json:"deck"`
	Hand        []int    `json:"hand"`
	Draw        []int    `json:"draw"`
	Discard     []int    `json:"discard"`
	Relics      []int    `json:"relics"`
	Cleared     int      `json:"cleared"`
	Score       int      `json:"score"`
	Moves       int      `json:"moves"`
	Plays       int      `json:"plays"`
}

// LCG modulo 2^32. Scale the high bits for Fisher-Yates. All JS products
// (after wrapping the LCG) are exact for these small arrays.
func (g *Game) random(n int) int {
	g.RNG = g.RNG*1664525 + 1013904223
	return int(uint64(g.RNG) * uint64(n) >> 32)
}

func (g *Game) shuffle(cards []int) {
	for i := len(cards) - 1; i > 0; i-- {
		j := g.random(i + 1)
		cards[i], cards[j] = cards[j], cards[i]
	}
}

// The entire tower is rolled before the opening hand. Drawing extra cards
// cannot reroll a later opponent, draft or relic.
func New(seed uint32) *Game {
	g := &Game{RNG: seed, HP: MaxHP, Deck: []int{0, 0, 0, 0, 0, 1, 1, 1, 1, 2}, Pool: []int{0, 1, 2, 3, 4, 5}, Relics: []int{}}
	g.shuffle(g.Pool)
	for i, kind := range [...]string{"normal", "normal", "camp", "normal", "elite", "treasure", "normal", "camp", "elite", "boss"} {
		r := &g.Tower[i]
		r.Kind = kind
		switch kind {
		case "normal":
			r.Enemy = g.random(3)
			r.HP, r.Power = 28+i*6+g.random(7), 8+i
		case "elite":
			r.Enemy = 3 + g.random(2)
			r.HP, r.Power = 48+i*4+g.random(7), 12+i
		case "boss":
			r.Enemy, r.HP, r.Power = 5, 120+g.random(11), 24
		default:
			continue
		}
		r.Opening = g.random(6)
		// One option per path: blade, ward and venom.
		for j := range r.Draft {
			r.Draft[j] = 3 + 6*j + g.random(6)
		}
	}
	g.advance()
	return g
}

const (
	blade  = iota // +2 attack damage
	aegis         // 5 block every turn
	vial          // 6 poison at battle start
	spring        // heal 6 on victory
	spark         // 1 extra energy on turn 1
	briar         // 4 thorns
)

func (g *Game) has(relic int) bool { return slices.Contains(g.Relics, relic) }

func (g *Game) advance() {
	g.Floor++
	r := g.Tower[g.Floor-1]
	g.Turn, g.Block, g.Poison, g.Thorns, g.Energy, g.Combo = 0, 0, 0, 0, 0, 0
	g.EnemyHP, g.EnemyBlock, g.EnemyPoison, g.Charge, g.Weak, g.Vulnerable = r.HP, 0, 0, 0, 0, 0
	g.Hand, g.Draw, g.Discard = []int{}, []int{}, []int{}
	if r.Kind == "camp" || r.Kind == "treasure" {
		g.Phase = r.Kind
		return
	}
	g.Phase = "combat"
	if g.has(vial) {
		g.EnemyPoison = 6
	}
	if g.has(briar) {
		g.Thorns = 4
	}
	g.Draw = slices.Clone(g.Deck)
	g.shuffle(g.Draw)
	g.beginTurn()
}

func (g *Game) draw(n int) {
	for ; n > 0 && len(g.Hand) < 9; n-- {
		if len(g.Draw) == 0 {
			g.Draw, g.Discard = g.Discard, []int{}
			g.shuffle(g.Draw)
		}
		last := len(g.Draw) - 1
		if last < 0 {
			return
		}
		g.Hand = append(g.Hand, g.Draw[last])
		g.Draw = g.Draw[:last]
	}
}

func (g *Game) beginTurn() {
	g.Turn++
	g.Energy, g.Combo, g.Block = 3, 0, 0
	if g.has(aegis) {
		g.Block = 5
	}
	if g.Turn == 1 && g.has(spark) {
		g.Energy++
	}
	g.draw(5)
}

var patterns = [...][6]string{
	{"attack", "block", "attack", "charge", "attack", "attack"},
	{"poison", "attack", "attack", "block", "poison", "attack"},
	{"attack", "charge", "attack", "block", "attack", "poison"},
	{"block", "attack", "charge", "attack", "charge", "attack"},
	{"poison", "attack", "charge", "attack", "poison", "attack"},
	{"charge", "attack", "poison", "attack", "block", "attack"},
}

// Intent is also used to resolve the enemy turn, including any newly applied weakness.
func (g *Game) Intent() Intent {
	if g.Phase != "combat" {
		return Intent{}
	}
	r := g.Tower[g.Floor-1]
	kind := patterns[r.Enemy][(g.Turn-1+r.Opening)%6]
	value := r.Power
	switch kind {
	case "attack":
		value += g.Charge + (g.Turn-1)/2
		if g.Weak > 0 {
			value = value * 3 / 4
		}
	case "charge":
		value = r.Power/2 + 2
	case "poison":
		value = 2 + g.Floor/4
	}
	return Intent{kind, value}
}

func (g *Game) victory() {
	g.Cleared = g.Floor
	g.Phase = "draft"
	if g.has(spring) {
		g.HP = min(MaxHP, g.HP+6)
	}
	switch g.Floor {
	case 5:
		g.Relics = append(g.Relics, g.Pool[0])
	case 9:
		g.Relics = append(g.Relics, g.Pool[1])
	case 10:
		g.Phase = "won"
	}
}

// Poison bypasses block at the start of the afflicted side's turn. A lethal
// attack takes priority over thorns, and a dead enemy cannot act or poison.
func (g *Game) endTurn() {
	g.EnemyHP = max(0, g.EnemyHP-g.EnemyPoison)
	g.EnemyPoison = max(0, g.EnemyPoison-1)
	if g.EnemyHP == 0 {
		g.victory()
		return
	}
	intent := g.Intent()
	g.EnemyBlock = 0
	switch intent.Type {
	case "attack":
		g.Charge = 0
		g.HP = max(0, g.HP-max(0, intent.Value-g.Block))
		g.EnemyHP = max(0, g.EnemyHP-g.Thorns)
	case "block":
		g.EnemyBlock = intent.Value
	case "charge":
		g.Charge += intent.Value
	case "poison":
		g.Poison += intent.Value
	}
	if g.HP == 0 {
		g.Phase = "lost"
		return
	}
	if g.EnemyHP == 0 {
		g.victory()
		return
	}
	g.HP = max(0, g.HP-g.Poison)
	g.Poison = max(0, g.Poison-1)
	if g.HP == 0 {
		g.Phase = "lost"
		return
	}
	g.Weak = max(0, g.Weak-1)
	g.Vulnerable = max(0, g.Vulnerable-1)
	g.Discard = append(g.Discard, g.Hand...)
	g.Hand = []int{}
	g.beginTurn()
}

func (g *Game) Over() bool { return g.Phase == "lost" || g.Phase == "won" }

func (g *Game) Apply(a Action) bool {
	if g.Over() {
		return false
	}
	indexed := a.Type == "play" || a.Type == "draft" || a.Type == "upgrade"
	if indexed != (a.Index != nil) {
		return false
	}
	i := 0
	if indexed {
		i = *a.Index
		if i < 0 {
			return false
		}
	}
	switch a.Type {
	case "play":
		if g.Phase != "combat" || i >= len(g.Hand) || !g.play(i) {
			return false
		}
	case "end_turn":
		if g.Phase != "combat" {
			return false
		}
		g.endTurn()
	case "draft":
		if i >= 3 {
			return false
		}
		switch g.Phase {
		case "draft":
			g.Deck = append(g.Deck, g.Tower[g.Floor-1].Draft[i])
		case "treasure":
			g.Relics = append(g.Relics, g.Pool[2+i])
			g.Cleared = g.Floor
		default:
			return false
		}
		g.advance()
	case "skip_draft":
		if g.Phase != "draft" {
			return false
		}
		g.advance()
	case "rest":
		if g.Phase != "camp" {
			return false
		}
		g.HP = min(MaxHP, g.HP+MaxHP*3/10)
		g.Cleared = g.Floor
		g.advance()
	case "upgrade":
		if g.Phase != "camp" || i >= len(g.Deck) || g.Deck[i] >= Upgrade {
			return false
		}
		g.Deck[i] += Upgrade
		g.Cleared = g.Floor
		g.advance()
	default:
		return false
	}
	g.Moves++
	if g.Moves >= MaxActions && !g.Over() {
		g.Phase = "lost"
	}
	g.Score = g.Cleared*100 + len(g.Relics)*25
	if g.Cleared >= 5 {
		g.Score += 100
	}
	if g.Cleared >= 9 {
		g.Score += 100
	}
	if g.Phase == "won" {
		g.Score += 300
		if g.HP <= MaxHP/4 {
			g.Score += 100
		}
	}
	return true
}

func Replay(seed uint32, actions []Action) (*Game, error) {
	if len(actions) == 0 || len(actions) > MaxActions {
		return nil, errors.New("invalid action count")
	}
	g := New(seed)
	for _, a := range actions {
		if !g.Apply(a) {
			return nil, errors.New("illegal action")
		}
	}
	if !g.Over() {
		return nil, errors.New("unfinished run")
	}
	return g, nil
}
