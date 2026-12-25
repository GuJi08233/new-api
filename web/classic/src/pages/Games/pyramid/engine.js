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

/*
 * Deterministic Pyramid Solitaire engine. Keep the deal and action protocol in
 * sync with pkg/pyramid/pyramid.go.
 */
export const EASY = 1;
export const STANDARD = 2;
export const HARD = 3;
export const LAYERS = 7;
export const PYRAMID_CARDS = 28;
export const STOCK_CARDS = 24;
export const STOCK = -1;
export const WASTE = -2;
export const MAX_ACTIONS = 4096;
export const MAX_ACTIONS_PER_SECOND = 8;
export const RECYCLES_BY_DIFFICULTY = [2, 1, 0];
export const UNDO = 'undo';

export const rankOf = (card) => ((card - 1) % 13) + 1;
export const suitOf = (card) => Math.floor((card - 1) / 13);
export const isRed = (suit) => suit === 1 || suit === 2;

class Generator {
  constructor(seed) {
    this.state = seed >>> 0;
  }

  next() {
    this.state = (Math.imul(this.state, 1664525) + 1013904223) >>> 0;
    return this.state;
  }

  index(size) {
    return Math.floor((this.next() * size) / 0x100000000);
  }

  shuffle(values) {
    for (let i = values.length - 1; i > 0; i -= 1) {
      const j = this.index(i + 1);
      [values[i], values[j]] = [values[j], values[i]];
    }
  }
}

const cloneArrays = (game) => ({
  pyramid: game.pyramid.slice(),
  stock: game.stock.slice(),
  waste: game.waste.slice(),
});

export function createGame(seed, difficulty) {
  if (
    !Number.isInteger(seed) ||
    seed < 0 ||
    seed > 0xffffffff ||
    !Number.isInteger(difficulty) ||
    difficulty < EASY ||
    difficulty > HARD
  )
    throw new RangeError('pyramid difficulty or seed');

  const random = new Generator(
    (seed ^ Math.imul(difficulty, 0x9e3779b9)) >>> 0,
  );
  const inventory = Array.from({ length: 14 }, () => []);
  for (let card = 1; card <= 52; card += 1) inventory[rankOf(card)].push(card);
  for (let rank = 1; rank <= 13; rank += 1) random.shuffle(inventory[rank]);

  // See pkg/pyramid.New. Consume the same random numbers in the same order.
  const pairs = [];
  for (let low = 1; low <= 6; low += 1) {
    for (let i = 0; i < 4; i += 1) pairs.push(low);
  }
  random.shuffle(pairs);
  const odd = [...inventory[13].splice(0, 2), 0, 0];
  random.shuffle(odd);

  const pyramid = Array(PYRAMID_CARDS).fill(0);
  const partners = [];
  for (let width = LAYERS; width > 0; width -= 1) {
    const start = (width * (width - 1)) / 2;
    const slots = Array.from({ length: width }, (_, i) => start + i);
    random.shuffle(slots);
    let stockMatches = width % 2;
    if (width % 2 === 1) {
      const king = odd.shift();
      if (king) {
        pyramid[slots.shift()] = king;
        stockMatches = 0;
      }
    }
    if (width > LAYERS - 2 * (difficulty - EASY)) stockMatches += 2;
    while (slots.length) {
      const low = pairs.shift();
      let a = inventory[low].shift();
      let b = inventory[13 - low].shift();
      if (random.index(2) === 1) [a, b] = [b, a];
      pyramid[slots.shift()] = a;
      if (stockMatches > 0) {
        stockMatches -= 1;
        partners.push(b);
      } else {
        pyramid[slots.shift()] = b;
      }
    }
  }

  const stock = Array(partners.length).fill(0);
  for (let rank = 1; rank <= 13; rank += 1) stock.push(...inventory[rank]);
  random.shuffle(stock);
  for (let i = stock.length - 1; i >= 0; i -= 1) {
    if (!stock[i]) stock[i] = partners.shift();
  }
  return {
    difficulty,
    maxRecycles: RECYCLES_BY_DIFFICULTY[difficulty - 1],
    pyramid,
    stock,
    waste: [],
    recycles: 0,
    draws: 0,
    moves: 0,
    actions: 0,
    won: false,
    previous: null,
  };
}

export const isWon = (game) => game.pyramid.every((card) => !card);
export const removedCount = (game) =>
  game.pyramid.reduce((count, card) => count + (!card ? 1 : 0), 0);
export const canDraw = (game) => !isWon(game) && game.stock.length > 0;
export const canRecycle = (game) =>
  !isWon(game) &&
  game.stock.length === 0 &&
  game.waste.length > 0 &&
  game.recycles < game.maxRecycles;

export function exposed(game, source) {
  if (source === STOCK) return game.stock.length > 0;
  if (source === WASTE) return game.waste.length > 0;
  if (!Number.isInteger(source) || source < 0 || source >= PYRAMID_CARDS)
    return false;
  if (!game.pyramid[source]) return false;
  let row = 0;
  while (row < LAYERS - 1 && source >= ((row + 1) * (row + 2)) / 2) row += 1;
  if (row === LAYERS - 1) return true;
  const next = ((row + 1) * (row + 2)) / 2;
  const col = source - (row * (row + 1)) / 2;
  return !game.pyramid[next + col] && !game.pyramid[next + col + 1];
}

export function cardAt(game, source) {
  if (!exposed(game, source)) return 0;
  if (source === STOCK) return game.stock.at(-1);
  if (source === WASTE) return game.waste.at(-1);
  return game.pyramid[source];
}

export const canRemoveKing = (game, source) =>
  rankOf(cardAt(game, source)) === 13;
export function canPair(game, a, b) {
  if (a === b) return false;
  const first = cardAt(game, a);
  const second = cardAt(game, b);
  return first > 0 && second > 0 && rankOf(first) + rankOf(second) === 13;
}

const removeSource = (arrays, source) => {
  if (source === STOCK) arrays.stock.pop();
  else if (source === WASTE) arrays.waste.pop();
  else arrays.pyramid[source] = 0;
};

const validActionShape = (action) => {
  if (!action || typeof action !== 'object' || Array.isArray(action))
    return false;
  const count = Object.keys(action).length;
  if (!Object.hasOwn(action, 'type')) return false;
  if (
    action.type === 'draw' ||
    action.type === 'recycle' ||
    action.type === UNDO
  )
    return count === 1;
  if (action.type === 'remove_king')
    return count === 2 && Object.hasOwn(action, 'a');
  if (action.type === 'pair')
    return (
      count === 3 && Object.hasOwn(action, 'a') && Object.hasOwn(action, 'b')
    );
  return false;
};

export function applyAction(game, action) {
  if (
    !game ||
    game.won ||
    game.actions >= MAX_ACTIONS ||
    !validActionShape(action)
  )
    return game;
  if (action.type === UNDO) {
    if (!game.previous) return game;
    return { ...game.previous, actions: game.actions + 1 };
  }
  const arrays = cloneArrays(game);
  const next = {
    ...game,
    ...arrays,
    actions: game.actions + 1,
    moves: game.moves + 1,
    previous: game,
    won: false,
  };
  if (action.type === 'draw') {
    if (!canDraw(game)) return game;
    next.waste.push(next.stock.pop());
    next.draws += 1;
  } else if (action.type === 'recycle') {
    if (!canRecycle(game)) return game;
    for (let i = next.waste.length - 1; i >= 0; i -= 1)
      next.stock.push(next.waste[i]);
    next.waste = [];
    next.recycles += 1;
  } else if (action.type === 'remove_king') {
    if (!canRemoveKing(game, action.a)) return game;
    removeSource(next, action.a);
  } else if (action.type === 'pair') {
    if (!canPair(game, action.a, action.b)) return game;
    removeSource(next, action.a);
    removeSource(next, action.b);
  } else return game;
  next.won = isWon(next);
  return next;
}

export function replay(seed, difficulty, actions) {
  if (
    !Array.isArray(actions) ||
    actions.length === 0 ||
    actions.length > MAX_ACTIONS
  )
    return null;
  let game;
  try {
    game = createGame(seed, difficulty);
  } catch {
    return null;
  }
  for (const action of actions) {
    // Undo is local. The submitted transcript only contains retained moves.
    if (action?.type === UNDO) return null;
    const next = applyAction(game, action);
    if (next === game) return null;
    game = next;
  }
  return game;
}

export function hint(game, selection = null) {
  if (!game || isWon(game)) return null;
  const sources = [
    ...game.pyramid.map((_, index) => index),
    STOCK,
    WASTE,
  ].filter((source) => cardAt(game, source));
  const from = selection == null ? sources : [selection, ...sources];
  for (const a of from) {
    if (!cardAt(game, a)) continue;
    if (canRemoveKing(game, a)) return { type: 'remove_king', a };
    for (const b of sources) {
      if (canPair(game, a, b)) return { type: 'pair', a, b };
    }
  }
  if (canDraw(game)) return { type: 'draw' };
  if (canRecycle(game)) return { type: 'recycle' };
  return null;
}

export const legalTargets = (game, source) => {
  const targets = [];
  for (const candidate of [
    ...game.pyramid.map((_, index) => index),
    STOCK,
    WASTE,
  ]) {
    if (candidate !== source && canPair(game, source, candidate))
      targets.push(candidate);
  }
  return targets;
};
