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

// Cards 1..13 are spades, 14..26 hearts. Piles run bottom to top.
// Keep in sync with pkg/spider. Only touched piles change, so the previous
// position also restores exposed cards, a whole deal, and all collected runs.
export const COLUMNS = 10;
export const rank = (card) => ((card - 1) % 13) + 1;
export const suit = (card) => Math.floor((card - 1) / 13);
export const isWon = (game) => game.completed.length === 8;
export const points = (game) => game.completed.length * 100;
export const canUndo = (game) => !!game.previous && !isWon(game);
export const canDeal = (game) =>
  !isWon(game) &&
  game.stock.length >= COLUMNS &&
  game.tableau.every((pile) => pile.length > 0);

export function createGame(difficulty, seed) {
  if (![1, 2].includes(difficulty)) throw new RangeError('difficulty');
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff)
    throw new RangeError('seed');
  const deck = Array.from(
    { length: 104 },
    (_, i) => 1 + (i % (difficulty * 13)),
  );
  // Fisher-Yates using the high bits of a 32-bit LCG, including for seed zero.
  for (let i = deck.length - 1; i > 0; i--) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const j = Math.floor((seed * (i + 1)) / 0x100000000);
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  const tableau = Array.from({ length: COLUMNS }, () => []);
  for (let i = 0; i < 54; i++) tableau[i % COLUMNS].push(deck[i]);
  return {
    tableau,
    hidden: tableau.map((pile) => pile.length - 1),
    stock: deck.slice(54),
    completed: [],
    moves: 0,
    previous: null,
  };
}

// Consecutive cards of one suit are adjacent integers, except at A/K.
export function runLength(game, col) {
  if (!Number.isInteger(col) || col < 0 || col >= COLUMNS) return 0;
  const pile = game.tableau[col];
  if (!pile?.length) return 0;
  let start = pile.length - 1;
  while (
    start > game.hidden[col] &&
    rank(pile[start]) < 13 &&
    pile[start - 1] === pile[start] + 1
  ) {
    start--;
  }
  return pile.length - start;
}

export function canMove(game, from, to, count) {
  if (
    isWon(game) ||
    !Number.isInteger(from) ||
    !Number.isInteger(to) ||
    !Number.isInteger(count) ||
    from === to ||
    !game.tableau[to] ||
    count < 1 ||
    count > runLength(game, from)
  )
    return false;
  const dest = game.tableau[to];
  return (
    !dest.length ||
    rank(dest.at(-1)) === rank(game.tableau[from].at(-count)) + 1
  );
}

export function applyAction(game, action) {
  if (isWon(game) || !action) return game;
  const { type, from, to, count } = action;
  const keys = Object.keys(action).length;
  if (type === 'undo' && keys === 1) return game.previous || game;
  const tableau = game.tableau.slice();
  let stock = game.stock;
  if (type === 'deal' && keys === 1 && canDeal(game)) {
    for (let i = 0; i < COLUMNS; i++) tableau[i] = [...tableau[i], stock[i]];
    stock = stock.slice(COLUMNS);
  } else if (type === 'move' && keys === 4 && canMove(game, from, to, count)) {
    tableau[to] = tableau[to].concat(tableau[from].slice(-count));
    tableau[from] = tableau[from].slice(0, -count);
  } else {
    return game;
  }

  const next = {
    tableau,
    stock,
    hidden: game.hidden.slice(),
    completed: game.completed.slice(),
    moves: game.moves + 1,
    previous: game,
  };
  for (let col = 0; col < COLUMNS; col++) {
    if (tableau[col] === game.tableau[col]) continue;
    while (true) {
      if (next.hidden[col] && next.hidden[col] === tableau[col].length)
        next.hidden[col]--;
      if (runLength(next, col) < 13) break;
      next.completed.push(suit(tableau[col].at(-1)));
      tableau[col] = tableau[col].slice(0, -13);
    }
  }
  return next;
}

// A fixed selection ranks destinations for one-click play. A general hint also
// considers dealing, but never looks at a face-down card or the next stock row.
export function hint(game, selection) {
  if (isWon(game)) return null;
  let best = !selection && canDeal(game) ? { type: 'deal' } : null;
  let bestScore = best ? 0 : -Infinity;
  for (let from = 0; from < COLUMNS; from++) {
    if (selection && from !== selection.from) continue;
    const pile = game.tableau[from];
    const length = runLength(game, from);
    for (let count = length; count > 0; count--) {
      if (selection && count !== selection.count) continue;
      for (let to = 0; to < COLUMNS; to++) {
        if (!canMove(game, from, to, count)) continue;
        const dest = game.tableau[to];
        const rest = pile.length - count;
        // Relocating a whole column to another empty one gains nothing.
        if (!dest.length && !rest) continue;
        const joins =
          dest.length && suit(dest.at(-1)) === suit(pile.at(-count));
        const clears = joins && runLength(game, to) + count === 13;
        const reveals = rest > 0 && rest === game.hidden[from];
        let score = count;
        if (clears) score += 1000;
        if (reveals) score += 100;
        if (joins) score += 60;
        if (!rest) score += 30;
        if (!dest.length) score += 15;
        if (length > count) score -= 80;
        if (!joins && !reveals && rest && dest.length) score -= 20;
        // Don't immediately undo a move made to fill a column for the deal.
        const previous = game.previous;
        if (
          !selection &&
          previous &&
          previous.tableau[from].length === rest &&
          previous.tableau[to].length === dest.length + count
        )
          score -= 200;
        if (score > bestScore) {
          bestScore = score;
          best = { type: 'move', from, to, count };
        }
      }
    }
  }
  return best;
}
