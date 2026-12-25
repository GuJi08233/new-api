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
  { difficulty: 1, rows: 4, wrap: true },
  { difficulty: 2, rows: 5, wrap: true },
  { difficulty: 3, rows: 5, wrap: false },
];

const rank = (card) => (card - 1) % 13;

function adjacent(card, waste, wrap) {
  const diff = Math.abs(rank(card) - rank(waste));
  return diff === 1 || (wrap && diff === 12);
}

export function createGame(deal) {
  if (!deal) return null;
  const { difficulty, board, waste, stock, session_id } = deal;
  const level = LEVELS.find((l) => l.difficulty === difficulty);
  if (
    !level ||
    !Array.isArray(board) ||
    board.length !== 7 ||
    !Array.isArray(stock) ||
    stock.length !== 51 - 7 * level.rows ||
    board.some((cards) => !Array.isArray(cards) || cards.length !== level.rows)
  )
    return null;
  const cards = [...board.flat(), waste, ...stock];
  if (
    new Set(cards).size !== 52 ||
    cards.some((card) => !Number.isInteger(card) || card < 1 || card > 52)
  )
    return null;
  return {
    difficulty,
    session_id,
    board,
    waste,
    stock,
    streak: 0,
    bestStreak: 0,
    points: 0,
    actions: [],
    previous: null,
  };
}

function canPlay({ board, waste, difficulty }, col) {
  return (
    Number.isInteger(col) &&
    col >= 0 &&
    col < 7 &&
    board[col].length > 0 &&
    adjacent(board[col].at(-1), waste, LEVELS[difficulty - 1].wrap)
  );
}

export function availablePlays(game) {
  const moves = [];
  for (let col = 0; col < 7; col++) {
    if (canPlay(game, col)) moves.push(col);
  }
  return moves;
}

export function won(game) {
  return game.board.every((cards) => !cards.length);
}

export function perfect(game) {
  return won(game) && game.streak === 7 * LEVELS[game.difficulty - 1].rows;
}

export function play(game, col) {
  if (!canPlay(game, col)) return game;
  const board = game.board.slice();
  const waste = board[col].at(-1);
  board[col] = board[col].slice(0, -1);
  const streak = game.streak + 1;
  const next = {
    ...game,
    previous: game,
    board,
    waste,
    streak,
    bestStreak: Math.max(streak, game.bestStreak),
    points: game.points + 10 + (streak > 1 && streak > game.bestStreak ? 5 : 0),
    actions: [...game.actions, { type: 'play', col }],
  };
  if (won(next)) {
    next.points += 20 * next.stock.length + (perfect(next) ? 100 : 0);
  }
  return next;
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

// Offline reference for the Go generator. Live play uses only the server deal.
function solve({ board, waste, stock, difficulty }) {
  const { rows, wrap } = LEVELS[difficulty - 1];
  const seen = new Set();
  const heights = board.map(() => rows);
  const path = [];
  function visit(top, drawn, remaining) {
    if (remaining === 0) return true;
    let key = drawn * 13 + rank(top);
    for (const height of heights) key = key * 6 + height;
    if (seen.size >= 4096 || seen.has(key)) return false;
    seen.add(key);
    let hasPlay = false;
    for (let col = 0; col < 7; col++) {
      if (!heights[col]) continue;
      const card = board[col][heights[col] - 1];
      if (!adjacent(card, top, wrap)) continue;
      hasPlay = true;
      heights[col]--;
      if (visit(card, drawn, remaining - 1)) {
        path.push({ type: 'play', col });
        return true;
      }
      heights[col]++;
    }
    if (
      !hasPlay &&
      drawn < stock.length &&
      visit(stock[drawn], drawn + 1, remaining)
    ) {
      path.push({ type: 'draw' });
      return true;
    }
    return false;
  }
  return visit(waste, 0, 7 * rows) ? path.reverse() : null;
}

function shuffle(cards, state) {
  for (let i = cards.length - 1; i > 0; i--) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    const j = Math.floor((state * (i + 1)) / 0x100000000);
    [cards[i], cards[j]] = [cards[j], cards[i]];
  }
  return state;
}

// Mirror pkg/golf: the Euler circuit picks ranks independently of suits.
function guaranteedDeal(deck, { rows, difficulty, wrap }, state) {
  const cards = Array.from({ length: 13 }, () => []);
  state = shuffle(deck, state);
  for (const card of deck) cards[rank(card)].push(card);
  const edges = Array.from({ length: 13 }, (_, r) => {
    const neighbors = [];
    if (r > 0 || wrap) neighbors.push((r + 12) % 13, (r + 12) % 13);
    if (r < 12 || wrap) neighbors.push((r + 1) % 13, (r + 1) % 13);
    state = shuffle(neighbors, state);
    return neighbors;
  });
  const stack = [rank(deck[0])];
  const walk = [];
  while (stack.length) {
    const r = stack.at(-1);
    if (edges[r].length) {
      stack.push(edges[r].shift());
      continue;
    }
    stack.pop();
    if (stack.length) walk.push(cards[r].shift());
  }

  // Build in reverse, inserting draws only when the preceding waste has
  // no playable column. Never draw before the first or after the last play.
  let remaining = 7 * rows;
  const drawBudget = Math.floor(
    (state * (walk.length - remaining)) / 0x100000000,
  );
  const order = Array.from({ length: remaining + drawBudget }, (_, i) =>
    i < remaining ? i % 7 : -1,
  );
  state = shuffle(order, state);
  const board = Array.from({ length: 7 }, () => []);
  const stock = [];
  const solution = [];
  for (const col of order) {
    const card = walk[solution.length];
    if (col === -1) {
      const waste = walk[solution.length + 1];
      if (
        !solution.length ||
        availablePlays({ board, waste, difficulty }).length
      )
        continue;
      stock.push(card);
      solution.push({ type: 'draw' });
    } else {
      board[col].push(card);
      solution.push({ type: 'play', col });
      remaining--;
      if (!remaining) break;
    }
  }
  const waste = walk[solution.length];
  const rest = [...walk.slice(solution.length + 1), ...cards.flat()];
  shuffle(rest, state);
  stock.reverse().push(...rest);
  return {
    ...createGame({ difficulty, board, stock, waste }),
    solution: solution.reverse(),
  };
}

export function deal(seed, difficulty) {
  const level = LEVELS.find((item) => item.difficulty === difficulty);
  if (!level || !Number.isInteger(seed) || seed < 0 || seed > 0xffffffff)
    return null;
  const { rows } = level;
  let state = seed;
  const deck = Array.from({ length: 52 }, (_, i) => i + 1);
  for (let attempt = 0; attempt < 32; attempt++) {
    state = shuffle(deck, state);
    const game = createGame({
      difficulty,
      board: Array.from({ length: 7 }, (_, i) =>
        deck.slice(i * rows, (i + 1) * rows),
      ),
      waste: deck[7 * rows],
      stock: deck.slice(7 * rows + 1),
    });
    if (!availablePlays(game).length) continue;
    const solution = solve(game);
    if (solution) return { ...game, solution };
  }
  return guaranteedDeal(deck, level, state);
}

export function replay(seed, difficulty, actions) {
  if (!Array.isArray(actions) || actions.length < 28 || actions.length > 51)
    return null;
  let game = createGame(deal(seed, difficulty));
  if (!game) return null;
  for (const action of actions) {
    if (!action || typeof action !== 'object' || Array.isArray(action))
      return null;
    const fields = Object.keys(action);
    if (!fields.includes('type')) return null;
    let next;
    if (action.type === 'play' && fields.length === 2 && fields.includes('col'))
      next = play(game, action.col);
    else if (action.type === 'draw' && fields.length === 1) next = draw(game);
    else return null;
    if (next === game) return null;
    game = next;
  }
  return won(game) ? game : null;
}
