package spire

import "slices"

// Values are integers for both versions of each card. The three opening
// cards never appear in rewards. Each path has six distinct draft cards.
type card struct {
	cost, damage, combo, draw, energy, vulnerable, weak int
	block, thorns, bash, poison, burst                  int
}

func cardFor(id int) card {
	u := id / Upgrade
	switch id % Upgrade {
	case 0:
		return card{cost: 1, damage: 6 + 4*u}
	case 1:
		return card{cost: 1, block: 6 + 4*u}
	case 2:
		return card{energy: 1, draw: 1 + u}
	// Blade
	case 3:
		return card{damage: 4 + 3*u}
	case 4:
		return card{cost: 1, damage: 7 + 3*u, draw: 1}
	case 5:
		return card{cost: 1, damage: 6 + 2*u, combo: 5 + 2*u}
	case 6:
		return card{cost: 1, damage: 7 + 3*u, vulnerable: 2}
	case 7:
		return card{cost: 2, damage: 18 + 6*u}
	case 8:
		return card{cost: 2, damage: 12 + 4*u, combo: 8 + 2*u}
	// Ward
	case 9:
		return card{cost: 1, block: 10 + 4*u}
	case 10:
		return card{cost: 1, block: 5 + 3*u, thorns: 3 + u}
	case 11:
		return card{cost: 1, damage: 5 + 3*u, bash: 1}
	case 12:
		return card{cost: 1, block: 7 + 3*u, weak: 2}
	case 13:
		return card{block: 4 + 3*u}
	case 14:
		return card{cost: 2, block: 14 + 4*u, thorns: 5 + 2*u}
	// Venom
	case 15:
		return card{cost: 1, poison: 6 + 3*u}
	case 16:
		return card{cost: 1, damage: 6 + 3*u, poison: 3 + u}
	case 17:
		return card{cost: 1, block: 6 + 2*u, poison: 4 + u}
	case 18:
		return card{cost: 1, damage: 7 + 3*u, burst: 2 + u}
	case 19:
		return card{poison: 3 + 2*u}
	default:
		return card{cost: 2, poison: 9 + 3*u, weak: 2}
	}
}

func (g *Game) play(i int) bool {
	id := g.Hand[i]
	c := cardFor(id)
	if g.Energy < c.cost {
		return false
	}
	g.Plays++
	g.Hand = slices.Delete(g.Hand, i, i+1)
	g.Energy += c.energy - c.cost
	if c.damage > 0 {
		damage := c.damage + c.combo*g.Combo + c.bash*g.Block + c.burst*g.EnemyPoison
		if g.has(blade) {
			damage += 2
		}
		if g.Vulnerable > 0 {
			damage = damage * 3 / 2
		}
		g.EnemyHP = max(0, g.EnemyHP-max(0, damage-g.EnemyBlock))
		g.EnemyBlock = max(0, g.EnemyBlock-damage)
		g.Combo++
	}
	g.Block += c.block
	g.Thorns += c.thorns
	g.Weak += c.weak
	g.Vulnerable += c.vulnerable
	g.EnemyPoison += c.poison
	// A draw effect cannot redraw the card that triggered it.
	g.draw(c.draw)
	g.Discard = append(g.Discard, id)
	if g.EnemyHP == 0 {
		g.victory()
	}
	return true
}
