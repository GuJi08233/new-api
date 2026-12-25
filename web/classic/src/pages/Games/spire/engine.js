/*
Copyright (C) 2025 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

For commercial licensing, please contact support@quantumnous.com
*/

// Integer rules mirrored in pkg/spire. The UI only records accepted decisions.
export const MAX_HP = 80;
export const UPGRADE = 21;
export const MAX_ACTIONS = 1024;
const [BLADE, AEGIS, VIAL, SPRING, SPARK, BRIAR] = [0, 1, 2, 3, 4, 5];

export const FLOORS = [
  'normal',
  'normal',
  'camp',
  'normal',
  'elite',
  'treasure',
  'normal',
  'camp',
  'elite',
  'boss',
];
const PATTERNS = [
  ['attack', 'block', 'attack', 'charge', 'attack', 'attack'],
  ['poison', 'attack', 'attack', 'block', 'poison', 'attack'],
  ['attack', 'charge', 'attack', 'block', 'attack', 'poison'],
  ['block', 'attack', 'charge', 'attack', 'charge', 'attack'],
  ['poison', 'attack', 'charge', 'attack', 'poison', 'attack'],
  ['charge', 'attack', 'poison', 'attack', 'block', 'attack'],
];

function random(g, n) {
  g.rng = (Math.imul(g.rng, 1664525) + 1013904223) >>> 0;
  return Math.floor((g.rng * n) / 4294967296);
}

function shuffle(g, cards) {
  for (let i = cards.length - 1; i > 0; i--) {
    const j = random(g, i + 1);
    [cards[i], cards[j]] = [cards[j], cards[i]];
  }
}

export function createGame(seed) {
  const g = {
    rng: seed >>> 0,
    floor: 0,
    hp: MAX_HP,
    cleared: 0,
    score: 0,
    moves: 0,
    plays: 0,
    deck: [0, 0, 0, 0, 0, 1, 1, 1, 1, 2],
    pool: [0, 1, 2, 3, 4, 5],
    relics: [],
  };
  shuffle(g, g.pool);
  g.tower = FLOORS.map((kind, i) => {
    const room = {
      kind,
      enemy: 0,
      hp: 0,
      power: 0,
      opening: 0,
      draft: [0, 0, 0],
    };
    if (kind === 'normal') {
      room.enemy = random(g, 3);
      room.hp = 28 + i * 6 + random(g, 7);
      room.power = 8 + i;
    } else if (kind === 'elite') {
      room.enemy = 3 + random(g, 2);
      room.hp = 48 + i * 4 + random(g, 7);
      room.power = 12 + i;
    } else if (kind === 'boss') {
      room.enemy = 5;
      room.hp = 120 + random(g, 11);
      room.power = 24;
    } else return room;
    room.opening = random(g, 6);
    room.draft = [3, 9, 15].map((base) => base + random(g, 6));
    return room;
  });
  advance(g);
  return g;
}

function advance(g) {
  const room = g.tower[g.floor++];
  Object.assign(g, {
    turn: 0,
    block: 0,
    poison: 0,
    thorns: 0,
    energy: 0,
    combo: 0,
    enemyHP: room.hp,
    enemyBlock: 0,
    enemyPoison: 0,
    charge: 0,
    weak: 0,
    vulnerable: 0,
    hand: [],
    draw: [],
    discard: [],
  });
  if (room.kind === 'camp' || room.kind === 'treasure') {
    g.phase = room.kind;
    return;
  }
  g.phase = 'combat';
  if (g.relics.includes(VIAL)) g.enemyPoison = 6;
  if (g.relics.includes(BRIAR)) g.thorns = 4;
  g.draw = [...g.deck];
  shuffle(g, g.draw);
  beginTurn(g);
}

function draw(g, n) {
  for (; n > 0 && g.hand.length < 9; n--) {
    if (!g.draw.length) {
      g.draw = g.discard;
      g.discard = [];
      shuffle(g, g.draw);
    }
    if (!g.draw.length) return;
    g.hand.push(g.draw.pop());
  }
}

function beginTurn(g) {
  g.turn++;
  g.energy = g.turn === 1 && g.relics.includes(SPARK) ? 4 : 3;
  g.combo = 0;
  g.block = g.relics.includes(AEGIS) ? 5 : 0;
  draw(g, 5);
}

export function intent(g) {
  if (g.phase !== 'combat') return { type: '', value: 0 };
  const room = g.tower[g.floor - 1];
  const type = PATTERNS[room.enemy][(g.turn - 1 + room.opening) % 6];
  let value = room.power;
  if (type === 'attack') {
    value += g.charge + Math.floor((g.turn - 1) / 2);
    if (g.weak) value = Math.floor((value * 3) / 4);
  } else if (type === 'charge') value = Math.floor(room.power / 2) + 2;
  else if (type === 'poison') value = 2 + Math.floor(g.floor / 4);
  return { type, value };
}

function victory(g) {
  g.cleared = g.floor;
  g.phase = 'draft';
  if (g.relics.includes(SPRING)) g.hp = Math.min(MAX_HP, g.hp + 6);
  if (g.floor === 5) g.relics.push(g.pool[0]);
  if (g.floor === 9) g.relics.push(g.pool[1]);
  if (g.floor === 10) g.phase = 'won';
}

function endTurn(g) {
  g.enemyHP = Math.max(0, g.enemyHP - g.enemyPoison);
  g.enemyPoison = Math.max(0, g.enemyPoison - 1);
  if (!g.enemyHP) return victory(g);
  const { type, value } = intent(g);
  g.enemyBlock = 0;
  if (type === 'attack') {
    g.charge = 0;
    g.hp = Math.max(0, g.hp - Math.max(0, value - g.block));
    g.enemyHP = Math.max(0, g.enemyHP - g.thorns);
  } else if (type === 'block') g.enemyBlock = value;
  else if (type === 'charge') g.charge += value;
  else if (type === 'poison') g.poison += value;
  if (!g.hp) {
    g.phase = 'lost';
    return;
  }
  if (!g.enemyHP) return victory(g);
  g.hp = Math.max(0, g.hp - g.poison);
  g.poison = Math.max(0, g.poison - 1);
  if (!g.hp) {
    g.phase = 'lost';
    return;
  }
  g.weak = Math.max(0, g.weak - 1);
  g.vulnerable = Math.max(0, g.vulnerable - 1);
  g.discard.push(...g.hand);
  g.hand = [];
  beginTurn(g);
}

const cards = [0, 1].flatMap((u) => [
  { cost: 1, damage: 6 + 4 * u },
  { cost: 1, block: 6 + 4 * u },
  { cost: 0, energy: 1, draw: 1 + u },
  { cost: 0, damage: 4 + 3 * u },
  { cost: 1, damage: 7 + 3 * u, draw: 1 },
  { cost: 1, damage: 6 + 2 * u, combo: 5 + 2 * u },
  { cost: 1, damage: 7 + 3 * u, vulnerable: 2 },
  { cost: 2, damage: 18 + 6 * u },
  { cost: 2, damage: 12 + 4 * u, combo: 8 + 2 * u },
  { cost: 1, block: 10 + 4 * u },
  { cost: 1, block: 5 + 3 * u, thorns: 3 + u },
  { cost: 1, damage: 5 + 3 * u, bash: 1 },
  { cost: 1, block: 7 + 3 * u, weak: 2 },
  { cost: 0, block: 4 + 3 * u },
  { cost: 2, block: 14 + 4 * u, thorns: 5 + 2 * u },
  { cost: 1, poison: 6 + 3 * u },
  { cost: 1, damage: 6 + 3 * u, poison: 3 + u },
  { cost: 1, block: 6 + 2 * u, poison: 4 + u },
  { cost: 1, damage: 7 + 3 * u, burst: 2 + u },
  { cost: 0, poison: 3 + 2 * u },
  { cost: 2, poison: 9 + 3 * u, weak: 2 },
]);

export const cardFor = (id) => cards[id];
export const isOver = (g) => g.phase === 'won' || g.phase === 'lost';

export function damageFor(g, c) {
  if (!c.damage) return 0;
  const amount =
    c.damage +
    (c.combo || 0) * g.combo +
    (c.bash || 0) * g.block +
    (c.burst || 0) * g.enemyPoison +
    (g.relics.includes(BLADE) ? 2 : 0);
  return g.vulnerable ? Math.floor((amount * 3) / 2) : amount;
}

function play(g, i) {
  const [id] = g.hand.splice(i, 1);
  const c = cardFor(id);
  g.plays++;
  g.energy += (c.energy || 0) - c.cost;
  if (c.damage) {
    const amount = damageFor(g, c);
    g.enemyHP = Math.max(0, g.enemyHP - Math.max(0, amount - g.enemyBlock));
    g.enemyBlock = Math.max(0, g.enemyBlock - amount);
    g.combo++;
  }
  g.block += c.block || 0;
  g.thorns += c.thorns || 0;
  g.weak += c.weak || 0;
  g.vulnerable += c.vulnerable || 0;
  g.enemyPoison += c.poison || 0;
  draw(g, c.draw || 0);
  g.discard.push(id);
  if (!g.enemyHP) victory(g);
}

export function applyAction(game, action) {
  if (!action || isOver(game)) return game;
  const { type, index: i } = action;
  const indexed = ['play', 'draft', 'upgrade'].includes(type);
  if (
    Object.keys(action).length !== (indexed ? 2 : 1) ||
    (indexed && (!Number.isInteger(i) || i < 0))
  )
    return game;
  const g = {
    ...game,
    hand: [...game.hand],
    draw: [...game.draw],
    discard: [...game.discard],
    deck: [...game.deck],
    relics: [...game.relics],
  };
  switch (type) {
    case 'play':
      if (
        g.phase !== 'combat' ||
        i >= g.hand.length ||
        cardFor(g.hand[i]).cost > g.energy
      )
        return game;
      play(g, i);
      break;
    case 'end_turn':
      if (g.phase !== 'combat') return game;
      endTurn(g);
      break;
    case 'draft':
      if (i >= 3) return game;
      if (g.phase === 'draft') g.deck.push(g.tower[g.floor - 1].draft[i]);
      else if (g.phase === 'treasure') {
        g.relics.push(g.pool[2 + i]);
        g.cleared = g.floor;
      } else return game;
      advance(g);
      break;
    case 'skip_draft':
      if (g.phase !== 'draft') return game;
      advance(g);
      break;
    case 'rest':
      if (g.phase !== 'camp') return game;
      g.hp = Math.min(MAX_HP, g.hp + (MAX_HP * 3) / 10);
      g.cleared = g.floor;
      advance(g);
      break;
    case 'upgrade':
      if (g.phase !== 'camp' || i >= g.deck.length || g.deck[i] >= UPGRADE)
        return game;
      g.deck[i] += UPGRADE;
      g.cleared = g.floor;
      advance(g);
      break;
    default:
      return game;
  }
  if (++g.moves >= MAX_ACTIONS && !isOver(g)) g.phase = 'lost';
  g.score = g.cleared * 100 + g.relics.length * 25;
  if (g.cleared >= 5) g.score += 100;
  if (g.cleared >= 9) g.score += 100;
  if (g.phase === 'won') g.score += 300 + (g.hp <= MAX_HP / 4 ? 100 : 0);
  return g;
}
