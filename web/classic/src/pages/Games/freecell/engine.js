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

// Cards 1..52, in suit order ♠ ♥ ♦ ♣. Piles 0..7 are columns, 8..11 cells,
// 12..15 suit foundations. Keep this protocol in sync with pkg/freecell.
export const CELL = 8;
export const FOUNDATION = 12;
export const MAX_ACTIONS = 4096;
export const MAX_ACTIONS_PER_SECOND = 8;
export const AUTO = '+';
export const UNDO = '-';
export const suitOf = (card) => Math.floor((card - 1) / 13);
export const rankOf = (card) => ((card - 1) % 13) + 1;
const red = (suit) => suit === 1 || suit === 2;
const stacks = (card, base) =>
  rankOf(card) + 1 === rankOf(base) && red(suitOf(card)) !== red(suitOf(base));

export function newGame(seed, difficulty) {
  if (
    !Number.isInteger(seed) ||
    seed < 0 ||
    seed > 0xffffffff ||
    (difficulty !== 1 && difficulty !== 2)
  )
    return null;
  // Every base shuffle has a replay certificate in golden.json. Higher bits
  // only permute equal-height columns and rename suits, preserving solutions.
  let state = Math.imul(1 + (seed % 128) + (difficulty - 1) * 128, 0x9e3779b9);
  const deck = Array.from({ length: 52 }, (_, i) => i + 1);
  for (let i = 51; i > 0; i--) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    const j = Math.floor((state * (i + 1)) / 4294967296);
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  if (difficulty === 1) {
    // Keep the six lowest ranks in the lower half, and expose two aces.
    let next = 28;
    for (let i = 0; i < 28; i++) {
      if (rankOf(deck[i]) > 6) continue;
      while (rankOf(deck[next]) <= 6) next++;
      [deck[i], deck[next]] = [deck[next], deck[i]];
      next++;
    }
    for (let i = 0; i < 2; i++) {
      const j = deck.findIndex(
        (card, k) => k >= 28 && k < 52 - i && rankOf(card) === 1,
      );
      [deck[51 - i], deck[j]] = [deck[j], deck[51 - i]];
    }
  }

  let variant = Math.floor(seed / 128);
  const mask = variant % 4;
  variant = Math.floor(variant / 4);
  const columns = Array.from({ length: CELL }, (_, i) => i);
  for (let i = 0; i < CELL; i++) {
    const remaining = 4 - (i % 4);
    const j = i + (variant % remaining);
    variant = Math.floor(variant / remaining);
    [columns[i], columns[j]] = [columns[j], columns[i]];
  }
  const piles = Array.from({ length: FOUNDATION }, () => []);
  deck.forEach((card, i) => {
    piles[columns[i % CELL]].push((suitOf(card) ^ mask) * 13 + rankOf(card));
  });
  return {
    piles,
    foundations: [0, 0, 0, 0],
    moves: 0,
    actions: 0,
    won: false,
    previous: null,
  };
}

export function supermoveLimit(game, to) {
  let capacity = 1;
  for (let i = CELL; i < FOUNDATION; i++) {
    if (!game.piles[i].length) capacity++;
  }
  for (let i = 0; i < CELL; i++) {
    if (i !== to && !game.piles[i].length) capacity *= 2;
  }
  return capacity;
}

export function canMove(game, from, to, count) {
  if (
    game.won ||
    !Number.isInteger(from) ||
    from < 0 ||
    from >= FOUNDATION ||
    !Number.isInteger(to) ||
    to < 0 ||
    to >= 16 ||
    from === to ||
    !Number.isInteger(count) ||
    count < 1
  )
    return false;
  const source = game.piles[from];
  const start = source.length - count;
  if (start < 0) return false;
  const card = source[start];
  if (to >= FOUNDATION) {
    return (
      count === 1 &&
      to === FOUNDATION + suitOf(card) &&
      game.foundations[suitOf(card)] + 1 === rankOf(card)
    );
  }
  const target = game.piles[to];
  if (to >= CELL) return count === 1 && !target.length;
  if (target.length && !stacks(card, target.at(-1))) return false;
  if (count > supermoveLimit(game, to)) return false;
  for (let i = start + 1; i < source.length; i++) {
    if (!stacks(source[i], source[i - 1])) return false;
  }
  return true;
}

export function legalTargets(game, from, count) {
  const targets = [];
  for (let to = 0; to < 16; to++) {
    if (canMove(game, from, to, count)) targets.push(to);
  }
  return targets;
}

// Aces and twos are always safe. Higher cards can still support a smaller
// card of either opposite suit until both of those ranks are home.
function isSafe(game, from) {
  const card = game.piles[from].at(-1);
  if (!card || !canMove(game, from, FOUNDATION + suitOf(card), 1)) return false;
  return (
    rankOf(card) <= 2 ||
    game.foundations.every(
      (rank, suit) =>
        red(suit) === red(suitOf(card)) || rank >= rankOf(card) - 1,
    )
  );
}

export function safeSource(game) {
  return game.piles.findIndex((_, from) => isSafe(game, from));
}

export const moveCode = (from, to, count) =>
  from.toString(16) + to.toString(16) + count.toString(16);

// One manual move (three hex digits) or a whole safe cascade (+) counts
// as one step. Undo (-) restores the exact preceding immutable position.
export function applyAction(game, action) {
  if (game.won || game.actions >= MAX_ACTIONS || typeof action !== 'string')
    return null;
  const actions = game.actions + 1;
  if (action === UNDO) return game.previous && { ...game.previous, actions };
  const piles = game.piles.slice();
  const foundations = game.foundations.slice();
  const next = {
    piles,
    foundations,
    moves: game.moves + 1,
    actions,
    won: false,
    previous: game,
  };
  if (action === AUTO) {
    let from = safeSource(next);
    if (from < 0) return null;
    do {
      foundations[suitOf(piles[from].at(-1))]++;
      piles[from] = piles[from].slice(0, -1);
      from = safeSource(next);
    } while (from >= 0);
  } else {
    if (!/^[0-9a-f]{3}$/.test(action)) return null;
    const [from, to, count] = [...action].map((c) => parseInt(c, 16));
    if (!canMove(game, from, to, count)) return null;
    if (to >= FOUNDATION) foundations[to - FOUNDATION]++;
    else piles[to] = piles[to].concat(piles[from].slice(-count));
    piles[from] = piles[from].slice(0, -count);
  }
  next.won = foundations.every((rank) => rank === 13);
  return next;
}

export function replay(seed, difficulty, actions) {
  if (
    typeof actions !== 'string' ||
    !actions.length ||
    actions.length > MAX_ACTIONS * 3
  )
    return null;
  let game = newGame(seed, difficulty);
  for (let i = 0; game && i < actions.length;) {
    const width = actions[i] === AUTO || actions[i] === UNDO ? 1 : 3;
    game = applyAction(game, actions.slice(i, i + width));
    i += width;
  }
  return game;
}

// Prefer a safe foundation or an existing build over using storage. Avoid
// moving whole columns to empty columns and swapping one cell for another.
export function smartTarget(game, from, count) {
  const targets = legalTargets(game, from, count);
  const home = targets.find((to) => to >= FOUNDATION);
  if (home !== undefined && isSafe(game, from)) return home;
  const build = targets.find((to) => to < CELL && game.piles[to].length);
  if (build !== undefined) return build;
  if (from < CELL && game.piles[from].length > count) {
    return targets.find((to) => to < FOUNDATION);
  }
  return targets.find((to) =>
    from >= CELL ? to < CELL : to >= CELL && to < FOUNDATION,
  );
}

// Look one move ahead. Prefer freeing a cell, uncovering a safe card or
// opening a column. Don't break a build just to reassemble it elsewhere.
export function hint(game) {
  if (game.won || game.actions >= MAX_ACTIONS) return null;
  const safe = safeSource(game);
  if (safe >= 0)
    return {
      from: safe,
      to: FOUNDATION + suitOf(game.piles[safe].at(-1)),
      count: 1,
    };
  let best = null;
  let high = -Infinity;
  for (const [from, pile] of game.piles.entries()) {
    for (let count = 1; count <= pile.length; count++) {
      const card = pile.at(-count);
      if (count > 1 && !stacks(pile.at(1 - count), card)) break;
      const below = pile.at(-count - 1);
      for (const to of legalTargets(game, from, count)) {
        const home = to >= FOUNDATION;
        const cell = to >= CELL && !home;
        const empty = to < CELL && !game.piles[to].length;
        if ((empty && !below && from < CELL) || (cell && from >= CELL))
          continue;
        const next = applyAction(game, moveCode(from, to, count));
        let score = count;
        if (safeSource(next) >= 0) score += 100;
        if (!below) score += 30;
        if (home) score += 8;
        if (cell || empty) score -= 15;
        if (below && stacks(card, below)) score -= 25;
        if (
          game.previous?.piles[from].length === pile.length - count &&
          game.previous.piles[to]?.at(-1) === pile.at(-1)
        )
          score -= 80;
        if (score > high) {
          high = score;
          best = { from, to, count };
        }
      }
    }
  }
  return best;
}
