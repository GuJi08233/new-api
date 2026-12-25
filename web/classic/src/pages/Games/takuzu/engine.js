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

export const SIZES = [6, 8, 10];

const BASE_BOARDS = {
  6: [
    0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1,
    1, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 1,
    1, 0, 1, 1, 0, 0, 1, 1, 0, 1, 0, 0,
  ],
  8: [
    0, 0, 1, 0, 1, 0, 1, 1, 0, 1, 0, 1,
    0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1, 0,
    0, 0, 1, 0, 1, 1, 0, 1, 1, 1, 0, 1,
    0, 1, 0, 0, 1, 0, 1, 0, 1, 0, 1, 0,
    0, 1, 1, 0, 0, 1, 0, 1, 1, 1, 0, 1,
    0, 0, 1, 0,
  ],
  10: [
    0, 0, 1, 0, 0, 1, 1, 0, 1, 1, 0, 1,
    0, 0, 1, 0, 1, 1, 0, 1, 1, 0, 0, 1,
    0, 1, 0, 1, 1, 0, 1, 0, 1, 0, 1, 0,
    1, 0, 1, 0, 0, 1, 1, 0, 0, 1, 1, 0,
    0, 1, 1, 1, 0, 1, 1, 0, 0, 1, 0, 0,
    1, 0, 1, 1, 0, 1, 0, 0, 1, 0, 0, 1,
    1, 0, 1, 0, 1, 0, 0, 1, 0, 1, 0, 1,
    0, 1, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0,
    0, 1, 1, 0,
  ],
};

function reverseRows(board, n) {
  for (let row = 0; row < n / 2; row++) {
    const other = n - row - 1;
    for (let col = 0; col < n; col++) {
      [board[row * n + col], board[other * n + col]] = [
        board[other * n + col],
        board[row * n + col],
      ];
    }
  }
}

function reverseColumns(board, n) {
  for (let col = 0; col < n / 2; col++) {
    const other = n - col - 1;
    for (let row = 0; row < n; row++) {
      [board[row * n + col], board[row * n + other]] = [
        board[row * n + other],
        board[row * n + col],
      ];
    }
  }
}

function nextRandom(state) {
  return (Math.imul(state, 1664525) + 1013904223) >>> 0;
}

export function generate(difficulty, seed) {
  if (
    !Number.isInteger(difficulty) ||
    difficulty < 1 ||
    difficulty > SIZES.length ||
    !Number.isInteger(seed) ||
    seed < 0 ||
    seed > 0xffffffff
  )
    return null;
  const n = SIZES[difficulty - 1];
  const solution = BASE_BOARDS[n].slice();
  if (seed & 1) reverseRows(solution, n);
  if (seed & 2) reverseColumns(solution, n);
  if (seed & 4) {
    for (let i = 0; i < solution.length; i++) solution[i] ^= 1;
  }
  let state = (seed ^ Math.imul(n, 0x9e3779b9)) >>> 0;
  const order = Array.from({ length: n * n }, (_, i) => i);
  for (let i = order.length - 1; i > 0; i--) {
    state = nextRandom(state);
    const j = state % (i + 1);
    [order[i], order[j]] = [order[j], order[i]];
  }
  const blankTarget = Math.max(
    n * n / 2 - 1,
    Math.min(n * n - n, n * n / 2 + (seed % Math.max(1, n / 2)) - n / 4),
  );
  const selected = Array(n * n).fill(false);
  const rowBlanks = Array(n).fill(0);
  const colBlanks = Array(n).fill(0);
  const rowOrder = [];
  const colOrder = [];
  const seenRows = Array(n).fill(false);
  const seenCols = Array(n).fill(false);
  for (const cell of order) {
    const row = Math.floor(cell / n);
    const col = cell % n;
    if (!seenRows[row]) {
      seenRows[row] = true;
      rowOrder.push(row);
    }
    if (!seenCols[col]) {
      seenCols[col] = true;
      colOrder.push(col);
    }
    if (rowOrder.length === n && colOrder.length === n) break;
  }
  for (let i = 0; i < n; i++) {
    const cell = rowOrder[i] * n + colOrder[i];
    selected[cell] = true;
    rowBlanks[rowOrder[i]]++;
    colBlanks[colOrder[i]]++;
  }
  let blanks = n;
  for (const cell of order) {
    if (blanks >= blankTarget) break;
    if (selected[cell]) continue;
    const row = Math.floor(cell / n);
    const col = cell % n;
    if (rowBlanks[row] >= n - 1 || colBlanks[col] >= n - 1) continue;
    selected[cell] = true;
    rowBlanks[row]++;
    colBlanks[col]++;
    blanks++;
  }
  const givens = solution.map((value, i) => (selected[i] ? -1 : value));
  return { puzzle: { difficulty, size: n, givens }, solution };
}

export function validPuzzle(puzzle) {
  const { difficulty, size, givens } = puzzle ?? {};
  return (
    Number.isInteger(difficulty) &&
    SIZES[difficulty - 1] === size &&
    Array.isArray(givens) &&
    givens.length === size * size &&
    givens.every((value) => value === -1 || value === 0 || value === 1) &&
    givens.includes(-1)
  );
}

export function validGrid(puzzle, grid) {
  return (
    validPuzzle(puzzle) &&
    Array.isArray(grid) &&
    grid.length === puzzle.size * puzzle.size &&
    grid.every((value, i) =>
      (value === -1 || value === 0 || value === 1) &&
      (puzzle.givens[i] < 0 || puzzle.givens[i] === value),
    )
  );
}

function lineValid(line, n) {
  let zeros = 0;
  let ones = 0;
  for (let i = 0; i < line.length; i++) {
    if (line[i] === 0) zeros++;
    if (line[i] === 1) ones++;
    if (i >= 2 && line[i] >= 0 && line[i] === line[i - 1] && line[i] === line[i - 2])
      return false;
  }
  return zeros <= n / 2 && ones <= n / 2;
}

export function analyze(puzzle, grid) {
  const empty = new Set();
  const triples = new Set();
  const over = new Set();
  const duplicates = { rows: new Set(), cols: new Set() };
  if (!validGrid(puzzle, grid))
    return { valid: false, solved: false, filled: 0, total: 0, empty, triples, over, duplicates };
  const n = puzzle.size;
  let filled = 0;
  for (let i = 0; i < grid.length; i++) if (grid[i] >= 0) filled++;
  const inspect = (line, indexes, duplicateLines) => {
    const zeros = line.filter((value) => value === 0).length;
    const ones = line.filter((value) => value === 1).length;
    if (zeros > n / 2 || ones > n / 2) indexes.forEach((i) => over.add(i));
    for (let i = 0; i < n - 2; i++) {
      if (line[i] >= 0 && line[i] === line[i + 1] && line[i] === line[i + 2]) {
        triples.add(indexes[i]);
        triples.add(indexes[i + 1]);
        triples.add(indexes[i + 2]);
      }
    }
    if (line.every((value) => value >= 0)) {
      const text = line.join('');
      const previous = duplicateLines.get(text);
      if (previous) {
        previous.forEach((i) => duplicateLines.cells.add(i));
        indexes.forEach((i) => duplicateLines.cells.add(i));
      } else {
        duplicateLines.set(text, indexes);
      }
    }
  };
  const rowSeen = new Map();
  rowSeen.cells = duplicates.rows;
  const colSeen = new Map();
  colSeen.cells = duplicates.cols;
  for (let row = 0; row < n; row++) {
    const indexes = Array.from({ length: n }, (_, col) => row * n + col);
    inspect(indexes.map((i) => grid[i]), indexes, rowSeen);
  }
  for (let col = 0; col < n; col++) {
    const indexes = Array.from({ length: n }, (_, row) => row * n + col);
    inspect(indexes.map((i) => grid[i]), indexes, colSeen);
  }
  for (let i = 0; i < grid.length; i++) if (grid[i] < 0) empty.add(i);
  const solved = filled === n * n && !triples.size && !over.size && !duplicates.rows.size && !duplicates.cols.size;
  return { valid: true, solved, filled, total: n * n, empty, triples, over, duplicates };
}
