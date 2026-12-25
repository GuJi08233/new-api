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

export const LEVELS = [
  { difficulty: 1, rounds: 8 },
  { difficulty: 2, rounds: 11 },
  { difficulty: 3, rounds: 13 },
];
export const MAX_ACTIONS = 256;
const suit = (card) => Math.floor((card - 1) / 13);
const rank = (card) => ((card + 11) % 13) + 2;
const validPile = (i) => Number.isInteger(i) && i >= 0 && i < 4;

export function createGame(deal) {
  if (!deal) return null;
  const { difficulty, session_id, board, stock } = deal;
  const level = LEVELS.find((item) => item.difficulty === difficulty);
  if (
    !level ||
    !Array.isArray(board) ||
    board.length !== 4 ||
    board.some((cards) => !Array.isArray(cards) || cards.length !== 1) ||
    !Array.isArray(stock) ||
    stock.length !== 4 * (level.rounds - 1)
  )
    return null;
  const cards = [...board.flat(), ...stock];
  if (
    new Set(cards).size !== 4 * level.rounds ||
    cards.some(
      (c) =>
        !Number.isInteger(c) || c < 1 || c > 52 || rank(c) < 15 - level.rounds,
    )
  )
    return null;
  return { difficulty, session_id, board, stock, actions: [], previous: null };
}

export function canDiscard({ board }, pile) {
  if (!validPile(pile) || !board[pile].length) return false;
  const card = board[pile].at(-1);
  return board.some((cards) => {
    const top = cards.at(-1);
    return top && suit(top) === suit(card) && rank(top) > rank(card);
  });
}

export function won({ board, stock }) {
  return (
    !stock.length &&
    board.length === 4 &&
    [1, 14, 27, 40].every((ace) =>
      board.some((pile) => pile.length === 1 && pile[0] === ace),
    )
  );
}

// Once the stock is empty only splitting a stack can expose a new match.
// Moving a singleton just swaps two columns. All empty targets are equivalent.
export function deadlocked(game) {
  if (
    game.stock.length ||
    won(game) ||
    game.board.some((_, i) => canDiscard(game, i))
  )
    return false;
  const empty = game.board.findIndex((cards) => !cards.length);
  if (empty < 0) return true;
  return game.board.every((cards, from) => {
    if (cards.length < 2) return true;
    const board = game.board.slice();
    board[from] = cards.slice(0, -1);
    board[empty] = cards.slice(-1);
    return deadlocked({ board, stock: game.stock });
  });
}

export function apply(game, action) {
  if (
    !action ||
    typeof action !== 'object' ||
    Array.isArray(action) ||
    game.actions.length >= MAX_ACTIONS
  )
    return game;
  const keys = Object.keys(action);
  if (!keys.includes('type')) return game;
  const { type, pile, from, to } = action;
  let { board, stock } = game;
  if (type === 'deal' && keys.length === 1 && stock.length >= 4) {
    board = board.map((cards, i) => [...cards, stock[i]]);
    stock = stock.slice(4);
  } else if (
    type === 'discard' &&
    keys.length === 2 &&
    keys.includes('pile') &&
    canDiscard(game, pile)
  ) {
    board = board.slice();
    board[pile] = board[pile].slice(0, -1);
  } else if (
    type === 'move' &&
    keys.length === 3 &&
    keys.includes('from') &&
    keys.includes('to') &&
    validPile(from) &&
    validPile(to) &&
    board[from].length &&
    !board[to].length
  ) {
    board = board.slice();
    board[to] = board[from].slice(-1);
    board[from] = board[from].slice(0, -1);
  } else return game;
  return {
    ...game,
    board,
    stock,
    previous: game,
    actions: [...game.actions, action],
  };
}

export function undo(game) {
  return game.previous ?? game;
}

// Restore only actions that are legal on the server's original deal.
export function restore(deal, actions) {
  if (!Array.isArray(actions) || actions.length > MAX_ACTIONS) return null;
  let game = createGame(deal);
  if (!game) return null;
  for (const action of actions) {
    const next = apply(game, action);
    if (next === game) return null;
    game = next;
  }
  return game;
}

// Offline reference for the shared fixtures. Live games never use a seed.
function solve({ board, stock }) {
  let budget = 192;
  const path = [];
  const piles = board.map((pile) => pile.slice());
  function visit(drawn) {
    if (!budget) return false;
    budget--;
    const pile = piles.findIndex((_, i) => canDiscard({ board: piles }, i));
    if (pile >= 0) {
      const card = piles[pile].pop();
      if (visit(drawn)) {
        path.push({ type: 'discard', pile });
        return true;
      }
      piles[pile].push(card);
      return false;
    }
    if (drawn === stock.length && won({ board: piles, stock: [] })) return true;
    const to = piles.findIndex((cards) => !cards.length);
    if (to >= 0) {
      for (let from = 0; from < 4; from++) {
        if (piles[from].length < 2) continue;
        piles[to].push(piles[from].pop());
        if (visit(drawn)) {
          path.push({ type: 'move', from, to });
          return true;
        }
        piles[from].push(piles[to].pop());
      }
    }
    if (drawn < stock.length && budget) {
      piles.forEach((cards, i) => cards.push(stock[drawn + i]));
      if (visit(drawn + 4)) {
        path.push({ type: 'deal' });
        return true;
      }
      piles.forEach((cards) => cards.pop());
    }
    return false;
  }
  return visit(0) ? path.reverse() : null;
}

function shuffle(cards, state) {
  for (let i = cards.length - 1; i > 0; i--) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    const j = Math.floor((state * (i + 1)) / 0x100000000);
    [cards[i], cards[j]] = [cards[j], cards[i]];
  }
  return state;
}

const fourSuits = (deck, i) =>
  new Set(deck.slice(i, i + 4).map(suit)).size === 4;
const fromDeck = (deck, difficulty) =>
  createGame({
    difficulty,
    board: deck.slice(0, 4).map((card) => [card]),
    stock: deck.slice(4),
  });

// Mirror pkg/acesup. A spare card starts each row's chain of discards,
// exposing the previous high cards in reverse order of placement.
function guaranteedDeal(deck, difficulty, state) {
  state = shuffle(deck, state);
  for (let i = 0; i < deck.length; i += 4) {
    if (!fourSuits(deck, i)) continue;
    const j = (i + 4) % deck.length;
    for (let k = i; k < i + 4; k++) {
      if (suit(deck[k]) === suit(deck[j])) continue;
      [deck[k], deck[j]] = [deck[j], deck[k]];
      if (!fourSuits(deck, j)) break;
      [deck[k], deck[j]] = [deck[j], deck[k]];
    }
  }
  const home = [0, 1, 2, 3];
  state = shuffle(home, state);
  const highest = [];
  const solution = [];
  for (let i = 0; i < deck.length; i += 4) {
    if (i) solution.push({ type: 'deal' });
    const best = [],
      source = [],
      order = [],
      spare = [];
    for (let card of deck.slice(i, i + 4)) {
      const s = suit(card);
      if (!best[s]) {
        order.push(s);
        best[s] = card;
        continue;
      }
      if (rank(card) > rank(best[s])) [card, best[s]] = [best[s], card];
      spare.push(card);
    }
    const free = home.filter((_, s) => !best[s]);
    for (const s of order) {
      state = shuffle(free, state);
      source[s] = free[0];
      deck[i + free[0]] = best[s];
      free[0] = home[s];
    }
    state = shuffle(free, state);
    spare.forEach((card, k) => {
      deck[i + free[k]] = card;
      solution.push({ type: 'discard', pile: free[k] });
    });
    for (const s of order.reverse()) {
      if (highest[s]) {
        const pile = rank(highest[s]) > rank(best[s]) ? source[s] : home[s];
        solution.push({ type: 'discard', pile });
        if (pile === source[s]) continue;
      }
      solution.push({ type: 'move', from: source[s], to: home[s] });
      highest[s] = best[s];
    }
  }
  return { ...fromDeck(deck, difficulty), solution };
}

export function deal(seed, difficulty) {
  const level = LEVELS.find((item) => item.difficulty === difficulty);
  if (!level || !Number.isInteger(seed) || seed < 0 || seed > 0xffffffff)
    return null;
  const deck = Array.from({ length: 52 }, (_, i) => i + 1).filter(
    (card) => rank(card) >= 15 - level.rounds,
  );
  let state = seed;
  for (let attempt = 0; attempt < 96; attempt++) {
    state = shuffle(deck, state);
    if (fourSuits(deck, 0)) continue;
    const game = fromDeck(deck, difficulty);
    const solution = solve(game);
    if (solution) return { ...game, solution };
  }
  return guaranteedDeal(deck, difficulty, state);
}

export function replay(seed, difficulty, actions) {
  if (
    !Array.isArray(actions) ||
    actions.length < 35 ||
    actions.length > MAX_ACTIONS
  )
    return null;
  const game = restore(deal(seed, difficulty), actions);
  return game && won(game) ? game : null;
}
