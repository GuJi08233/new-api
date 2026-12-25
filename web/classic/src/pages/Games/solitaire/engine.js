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

import { isRedSuit } from '../common/cards';

// The live UI works exclusively with the server's public view. Zero is a
// card back, never a playable rank. Pile IDs and suits match pkg/solitaire.
export const FOUNDATION = 7;
export const WASTE = 11;
const STOCK = 12;
export const suitOf = (card) => Math.floor((card - 1) / 13);
export const rankOf = (card) => ((card - 1) % 13) + 1;

const fits = (card, below) =>
  rankOf(card) + 1 === rankOf(below) &&
  isRedSuit(suitOf(card)) !== isRedSuit(suitOf(below));

export function canAutoComplete(board) {
  return (
    !board.won &&
    board.stock_count === 0 &&
    !board.waste.length &&
    board.tableau.every((pile) => !pile.includes(0))
  );
}

export function legalTargets(board, selection) {
  if (!selection || board.won) return [];
  const { from, count } = selection;
  if (
    !Number.isInteger(from) ||
    from < 0 ||
    from > WASTE ||
    !Number.isInteger(count) ||
    count < 1
  )
    return [];

  let card;
  if (from < FOUNDATION) {
    const pile = board.tableau[from];
    const start = pile.length - count;
    if (start < 0 || !pile[start]) return [];
    for (let i = start + 1; i < pile.length; i++) {
      if (!fits(pile[i], pile[i - 1])) return [];
    }
    card = pile[start];
  } else {
    if (count !== 1) return [];
    if (from === WASTE) card = board.waste.at(-1);
    else {
      const suit = from - FOUNDATION;
      if (!board.foundations[suit]) return [];
      card = 13 * suit + board.foundations[suit];
    }
  }
  if (!card || (selection.card !== undefined && selection.card !== card))
    return [];

  const suit = suitOf(card);
  const rank = rankOf(card);
  const targets = [];
  if (
    count === 1 &&
    from !== FOUNDATION + suit &&
    board.foundations[suit] === rank - 1
  )
    targets.push(FOUNDATION + suit);
  board.tableau.forEach((pile, col) => {
    if (col === from) return;
    if (pile.length ? fits(card, pile.at(-1)) : rank === 13) targets.push(col);
  });
  return targets;
}

// Offline replay for parity tests only. Live deals never send a seed or a
// full deck to the browser. Keep these exports out of the page's imports.
class ReplayGame {
  constructor(difficulty, deck, reverse = false) {
    this.difficulty = difficulty;
    this.piles = Array.from({ length: STOCK + 1 }, () => []);
    this.hidden = Array.from({ length: FOUNDATION }, (_, col) => col);
    this.history = [];
    this.moves = 0;
    let offset = 0;
    for (const col of this.hidden) {
      this.piles[col] = deck.slice(offset, offset + col + 1);
      if (reverse) this.piles[col].sort((a, b) => rankOf(b) - rankOf(a));
      offset += col + 1;
    }
    this.piles[STOCK] = deck.slice(offset);
    if (reverse) this.piles[STOCK].sort((a, b) => rankOf(a) - rankOf(b));
  }

  get drawSize() {
    return this.difficulty === 2 ? 3 : 1;
  }

  get score() {
    return this.piles
      .slice(FOUNDATION, WASTE)
      .every((pile) => pile.length === 13)
      ? this.difficulty
      : 0;
  }

  view() {
    const won = this.score > 0;
    const board = {
      difficulty: this.difficulty,
      tableau: this.piles
        .slice(0, FOUNDATION)
        .map((pile, col) => pile.slice().fill(0, 0, this.hidden[col])),
      foundations: this.piles
        .slice(FOUNDATION, WASTE)
        .map((pile) => pile.length),
      stock_count: this.piles[STOCK].length,
      waste: this.piles[WASTE].slice(-this.drawSize),
      moves: this.moves,
      can_undo: !!this.history.length && !won,
      can_auto_complete: false,
      won,
    };
    board.can_auto_complete = canAutoComplete(board);
    return board;
  }

  transfer(from, to, count) {
    const cards = this.piles[from].splice(-count);
    if (from === STOCK || to === STOCK) cards.reverse();
    this.piles[to].push(...cards);
  }

  apply(step) {
    if (!step || this.score) return false;
    if (step.action === 'undo') {
      const last = this.history.pop();
      if (!last) return false;
      this.transfer(last.to, last.from, last.count);
      if (last.revealed) this.hidden[last.from]++;
      this.moves--;
      return true;
    }
    if (step.action === 'auto_complete') {
      if (!canAutoComplete(this.view())) return false;
      for (let rank = 1; rank <= 13; rank++) {
        for (let col = 0; col < FOUNDATION; col++) {
          const top = this.piles[col].at(-1);
          if (top && rankOf(top) === rank)
            this.transfer(col, FOUNDATION + suitOf(top), 1);
        }
      }
      this.history.length = 0;
      this.moves++;
      return this.score > 0;
    }

    let { from, to } = step;
    let count = step.count ?? 1;
    if (step.action === 'draw') {
      const left = this.piles[STOCK].length;
      from = left ? STOCK : WASTE;
      to = left ? WASTE : STOCK;
      count = left ? Math.min(left, this.drawSize) : this.piles[WASTE].length;
      if (!count) return false;
    } else if (
      step.action !== 'move' ||
      !legalTargets(this.view(), { from, count }).includes(to)
    ) {
      return false;
    }
    this.transfer(from, to, count);
    const revealed =
      from < FOUNDATION &&
      this.hidden[from] > 0 &&
      this.piles[from].length === this.hidden[from];
    if (revealed) this.hidden[from]--;
    if (this.history.length === 1024) this.history.shift();
    this.history.push({ from, to, count, revealed });
    this.moves++;
    return true;
  }
}

// Verify a candidate with the same priority as Go. The first winning
// permutation, rather than just the first shuffle, determines the deal.
function solves(game) {
  const sources = [6, 5, 4, 3, 2, 1, 0, WASTE];
  let recycled = false;
  play: while (!game.score) {
    const board = game.view();
    for (const from of sources) {
      const [to] = legalTargets(board, { from, count: 1 });
      if (to >= FOUNDATION) {
        game.apply({ action: 'move', from, to, count: 1 });
        recycled = false;
        continue play;
      }
    }
    for (const from of sources) {
      let count = 1;
      if (from !== WASTE) {
        const pile = board.tableau[from];
        if (!pile.length || rankOf(pile[0]) === 13) continue;
        count = pile.length - game.hidden[from];
      }
      const to = legalTargets(board, { from, count }).find(
        (target) => target < FOUNDATION,
      );
      if (to !== undefined) {
        game.apply({ action: 'move', from, to, count });
        recycled = false;
        continue play;
      }
    }
    if (!board.stock_count) {
      if (recycled) return false;
      recycled = true;
    }
    if (!game.apply({ action: 'draw' })) return false;
  }
  return true;
}

export async function createGame(difficulty, seed) {
  if (![1, 2].includes(difficulty) || seed.length !== 32)
    throw new RangeError('Invalid solitaire deal');
  let deck;
  for (let attempt = 0; attempt < 64; attempt++) {
    const keyed = await Promise.all(
      Array.from({ length: 52 }, async (_, i) => {
        const card = i + 1;
        const data = new Uint8Array([...seed, attempt, card]);
        const key = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
        return { card, key };
      }),
    );
    keyed.sort((a, b) => {
      for (let i = 0; i < a.key.length; i++) {
        if (a.key[i] !== b.key[i]) return a.key[i] - b.key[i];
      }
      return 0;
    });
    deck = keyed.map(({ card }) => card);
    if (solves(new ReplayGame(difficulty, deck)))
      return new ReplayGame(difficulty, deck);
  }
  return new ReplayGame(difficulty, deck, true);
}
