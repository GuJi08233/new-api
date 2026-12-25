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

const FACE_COUNT = 34;

export const LEVELS = [
  { difficulty: 1, cols: 10, rows: 6 },
  { difficulty: 2, cols: 12, rows: 6 },
  { difficulty: 3, cols: 14, rows: 8 },
];

// Indices are zero-based. Path coordinates include one empty border cell,
// so (1, 1) is the centre of the first tile, just like pairlink.Point in Go.
export function findPath(grid, a, b) {
  const { rows, cols, board } = grid || {};
  if (
    !Array.isArray(board) ||
    !Number.isInteger(rows) ||
    rows <= 0 ||
    !Number.isInteger(cols) ||
    cols <= 0 ||
    !Number.isInteger(a) ||
    !Number.isInteger(b) ||
    a === b ||
    a < 0 ||
    b < 0 ||
    a >= board.length ||
    b >= board.length ||
    board.length !== rows * cols ||
    !Number.isInteger(board[a]) ||
    board[a] < 1 ||
    board[a] > FACE_COUNT ||
    board[a] !== board[b]
  )
    return null;

  const start = { row: Math.floor(a / cols) + 1, col: (a % cols) + 1 };
  const end = { row: Math.floor(b / cols) + 1, col: (b % cols) + 1 };
  function clear(from, to) {
    const dr = Math.sign(to.row - from.row);
    const dc = Math.sign(to.col - from.col);
    if (dr && dc) return false;
    let { row, col } = from;
    for (;;) {
      if (row > 0 && row <= rows && col > 0 && col <= cols) {
        const index = (row - 1) * cols + col - 1;
        if (index !== a && index !== b && board[index]) return false;
      }
      if (row === to.row && col === to.col) return true;
      row += dr;
      col += dc;
    }
  }

  // Canonical order matters for the light trail as well as legality.
  if (clear(start, end)) return [start, end];
  for (const corner of [
    { row: start.row, col: end.col },
    { row: end.row, col: start.col },
  ]) {
    if (clear(start, corner) && clear(corner, end)) return [start, corner, end];
  }
  for (let row = 0; row <= rows + 1; row++) {
    const p = { row, col: start.col };
    const q = { row, col: end.col };
    if (clear(start, p) && clear(p, q) && clear(q, end))
      return [start, p, q, end];
  }
  for (let col = 0; col <= cols + 1; col++) {
    const p = { row: start.row, col };
    const q = { row: end.row, col };
    if (clear(start, p) && clear(p, q) && clear(q, end))
      return [start, p, q, end];
  }
  return null;
}

// Offline deterministic deal. A live round receives only the board, never
// the seed or the clearing order.
export function deal(seed, difficulty) {
  const level = LEVELS.find((item) => item.difficulty === difficulty);
  if (!level || !Number.isInteger(seed) || seed < 0 || seed > 0xffffffff)
    return null;
  let state = seed >>> 0;
  function index(n) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return Math.floor((state * n) / 0x100000000);
  }
  const board = Array(level.rows * level.cols).fill(1);
  const solution = [];
  const grid = { ...level, board };
  for (let left = board.length; left > 0; left -= 2) {
    const cells = [];
    board.forEach((face, i) => {
      if (face) cells.push(i);
    });
    const a = cells[index(left)];
    const partners = cells.filter((b) => findPath(grid, a, b));
    const b = partners[index(partners.length)];
    solution.push([a, b]);
    board[a] = board[b] = 0;
  }

  const faces = Array.from({ length: FACE_COUNT }, (_, i) => i + 1);
  function shuffle(n) {
    for (let i = n - 1; i > 0; i--) {
      const j = index(i + 1);
      [faces[i], faces[j]] = [faces[j], faces[i]];
    }
  }
  if (solution.length < faces.length) {
    shuffle(27);
    faces.splice(0, faces.length - solution.length);
  }
  for (let i = 0; i < solution.length; i++) {
    const draw = i % faces.length;
    if (draw === 0) shuffle(faces.length);
    const [a, b] = solution[solution.length - 1 - i];
    board[a] = board[b] = faces[draw];
  }
  return { ...grid, solution };
}

export function availablePairs(game) {
  const pairs = [];
  const { board } = game;
  for (let a = 0; a < board.length; a++) {
    if (!board[a]) continue;
    for (let b = a + 1; b < board.length; b++) {
      if (board[a] === board[b] && findPath(game, a, b)) pairs.push([a, b]);
    }
  }
  return pairs;
}

export function createGame({ rows, cols, board }) {
  return { rows, cols, board, initial: board, pairs: [], path: null };
}

export function match(game, a, b) {
  const path = findPath(game, a, b);
  if (!path) return game;
  const board = game.board.slice();
  board[a] = board[b] = 0;
  return { ...game, board, pairs: [...game.pairs, [a, b]], path };
}

export function undo(game) {
  if (!game.pairs.length) return game;
  const [a, b] = game.pairs.at(-1);
  const board = game.board.slice();
  board[a] = board[b] = game.initial[a];
  return { ...game, board, pairs: game.pairs.slice(0, -1), path: null };
}

export function replay(seed, difficulty, pairs) {
  const grid = deal(seed, difficulty);
  if (!grid || !Array.isArray(pairs) || pairs.length * 2 !== grid.board.length)
    return null;
  let game = createGame(grid);
  for (const pair of pairs) {
    if (!Array.isArray(pair) || pair.length !== 2) return null;
    const next = match(game, pair[0], pair[1]);
    if (next === game) return null;
    game = next;
  }
  return game;
}
