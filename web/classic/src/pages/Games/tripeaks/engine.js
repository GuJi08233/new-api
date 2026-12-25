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
  { difficulty: 1, min_draws: 0, max_draws: 12 },
  { difficulty: 2, min_draws: 13, max_draws: 17 },
  { difficulty: 3, min_draws: 18, max_draws: 23 },
];
export const PEAK_BONUS = 10;
const LEFT = [
  3, 5, 7, 9, 10, 12, 13, 15, 16, 18, 19, 20, 21, 22, 23, 24, 25, 26,
];
const ALL_REMOVED = (1 << 28) - 1;
const SEARCH_LIMIT = 4096;
const BACKUP_SEEDS = [
  [3, 4, 11, 13, 14, 28, 32, 38, 55, 73, 84, 98, 107],
  [2, 9, 10, 12, 15, 19, 24, 25, 29, 30, 33, 34, 40],
  [0, 7, 18, 22, 23, 26, 27, 35, 36, 39, 41, 44, 47],
];

export function createGame(deal) {
  if (!deal || typeof deal !== 'object') return null;
  const { difficulty, board, stock, waste, session_id } = deal;
  if (
    !LEVELS.some((level) => level.difficulty === difficulty) ||
    !Array.isArray(board) ||
    board.length !== 28 ||
    !Array.isArray(stock) ||
    stock.length !== 23
  )
    return null;
  const cards = [...board, ...stock, waste];
  if (
    new Set(cards).size !== 52 ||
    cards.some((card) => !Number.isInteger(card) || card < 1 || card > 52)
  )
    return null;
  return {
    difficulty,
    session_id,
    board,
    stock,
    waste,
    removed: 0,
    streak: 0,
    bestStreak: 0,
    points: 0,
    peaks: 0,
    actions: [],
    previous: null,
  };
}

export function exposed(removed, pos) {
  return (
    Number.isInteger(pos) &&
    pos >= 0 &&
    pos < 28 &&
    !(removed & (1 << pos)) &&
    (pos >= 18 || ((removed >> LEFT[pos]) & 3) === 3)
  );
}

function playable(board, removed, waste, pos) {
  if (!exposed(removed, pos)) return false;
  const diff = Math.abs(((board[pos] - 1) % 13) - ((waste - 1) % 13));
  return diff === 1 || diff === 12;
}

export function availablePlays({ board, removed, waste }) {
  const moves = [];
  for (let pos = 0; pos < board.length; pos++) {
    if (playable(board, removed, waste, pos)) moves.push(pos);
  }
  return moves;
}

export function won(game) {
  return game.removed === ALL_REMOVED;
}

export function play(game, pos) {
  if (!playable(game.board, game.removed, game.waste, pos)) return game;
  const streak = game.streak + 1;
  return {
    ...game,
    previous: game,
    removed: game.removed | (1 << pos),
    waste: game.board[pos],
    points: game.points + streak + (pos < 3 ? PEAK_BONUS : 0),
    peaks: game.peaks + (pos < 3 ? 1 : 0),
    streak,
    bestStreak: Math.max(game.bestStreak, streak),
    actions: [...game.actions, { type: 'play', pos }],
  };
}

export function draw(game) {
  if (won(game) || !game.stock.length || availablePlays(game).length)
    return game;
  return {
    ...game,
    previous: game,
    waste: game.stock[0],
    stock: game.stock.slice(1),
    streak: 0,
    actions: [...game.actions, { type: 'draw' }],
  };
}

export function undo(game) {
  return game.previous ?? game;
}

// Same acyclic search as pkg/tripeaks. Ranks, stock offset and the 28 bits of
// removed cards fit exactly in a JS number. Ties favor the lower position.
function solve(game) {
  const { board, stock } = game;
  const memo = new Map();
  function visit(removed, waste, drawn) {
    if (removed === ALL_REMOVED) return { draws: drawn, next: null };
    const key = (removed * 24 + drawn) * 13 + ((waste - 1) % 13);
    if (memo.has(key)) return memo.get(key);
    memo.set(key, null);
    if (memo.size >= SEARCH_LIMIT) return null;
    let best = null;
    let hasPlay = false;
    for (let pos = 0; pos < board.length; pos++) {
      if (!playable(board, removed, waste, pos)) continue;
      hasPlay = true;
      const next = visit(removed | (1 << pos), board[pos], drawn);
      if (memo.size >= SEARCH_LIMIT) return null;
      if (next && (!best || next.draws < best.draws)) {
        best = { pos, draws: next.draws, next };
      }
    }
    if (!hasPlay && drawn < stock.length) {
      const next = visit(removed, stock[drawn], drawn + 1);
      if (next) best = { pos: -1, draws: next.draws, next };
    }
    memo.set(key, best);
    return best;
  }
  const path = visit(game.removed, game.waste, 0);
  return memo.size < SEARCH_LIMIT ? path : null;
}

// Search only on request. A legal move can leave no winning continuation.
export function hint(game) {
  const step = solve(game);
  if (!step?.next) return null;
  return step.pos === -1 ? { type: 'draw' } : { type: 'play', pos: step.pos };
}

// Offline generator for golden replays. Live games receive just the deal.
export function deal(seed, difficulty) {
  const level = LEVELS.find((item) => item.difficulty === difficulty);
  if (!level || !Number.isInteger(seed) || seed < 0 || seed > 0xffffffff)
    return null;
  let state = seed;
  const deck = Array.from({ length: 52 }, (_, i) => i + 1);
  for (let attempt = 0; attempt <= 32; attempt++) {
    if (attempt === 32) {
      state = BACKUP_SEEDS[difficulty - 1][seed % 13];
      const rankShift = Math.floor(seed / 13) % 13;
      const suitBits = Math.floor(seed / (13 * 13));
      for (let i = 0; i < deck.length; i++) {
        const rank = i % 13;
        const suit = Math.floor(i / 13) ^ ((suitBits >>> (2 * rank)) & 3);
        deck[i] = suit * 13 + ((rank + rankShift) % 13) + 1;
      }
    }
    for (let i = 51; i > 0; i--) {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      const j = Math.floor((state * (i + 1)) / 0x100000000);
      [deck[i], deck[j]] = [deck[j], deck[i]];
    }
    const game = createGame({
      difficulty,
      board: deck.slice(0, 28),
      waste: deck[28],
      stock: deck.slice(29),
    });
    if (!availablePlays(game).length) continue;
    const path = solve(game);
    if (!path || path.draws < level.min_draws || path.draws > level.max_draws)
      continue;
    const solution = [];
    for (let step = path; step.next; step = step.next) {
      solution.push(
        step.pos < 0 ? { type: 'draw' } : { type: 'play', pos: step.pos },
      );
    }
    return { ...game, solution };
  }
  return null;
}

export function replay(seed, difficulty, actions) {
  if (!Array.isArray(actions) || actions.length < 28 || actions.length > 51)
    return null;
  const initial = deal(seed, difficulty);
  if (!initial) return null;
  let game = createGame(initial);
  for (const action of actions) {
    if (!action || typeof action !== 'object' || Array.isArray(action))
      return null;
    const fields = Object.keys(action);
    if (!fields.includes('type')) return null;
    let next;
    if (action.type === 'play' && fields.length === 2 && fields.includes('pos'))
      next = play(game, action.pos);
    else if (action.type === 'draw' && fields.length === 1) next = draw(game);
    else return null;
    if (next === game) return null;
    game = next;
  }
  return won(game) ? game : null;
}
