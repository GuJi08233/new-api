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
  [4, 6],
  [6, 6],
  [6, 8],
];
export const EXCLUDED = 2; // Pencil mark on both cells. Never sent as a pole.

export function blank(rows, cols) {
  return Array.from({ length: rows }, () => Array(cols).fill(0));
}

// Mirrors pkg/magnets for golden vectors. Live play uses server clues only.
export function generate(level, seed) {
  if (
    !Number.isInteger(level) ||
    level < 1 ||
    level > LEVELS.length ||
    !Number.isInteger(seed) ||
    seed < 0 ||
    seed > 0xffffffff
  )
    return null;
  const [rows, cols] = LEVELS[level - 1];
  const pick = (n) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor((seed * n) / 0x100000000);
  };
  const permutation = (n) => {
    const order = [];
    for (let i = 0; i < n; i++) {
      const j = pick(i + 1);
      order[i] = order[j];
      order[j] = i;
    }
    return order;
  };
  const mate = Array.from({ length: rows * cols }, (_, i) => i ^ 1);
  for (let i = 0; i < 6 * mate.length; i++) {
    const a = pick(rows - 1) * cols + pick(cols - 1);
    const b = a + 1,
      c = a + cols,
      d = c + 1;
    if (mate[a] === b && mate[c] === d)
      [mate[a], mate[c], mate[b], mate[d]] = [c, a, d, b];
    else if (mate[a] === c && mate[b] === d)
      [mate[a], mate[b], mate[c], mate[d]] = [b, a, d, c];
  }
  const dominoes = [];
  for (const [i, j] of mate.entries()) if (i < j) dominoes.push([i, j]);
  const n = dominoes.length;
  const minimum = Math.ceil((45 * n) / 100);
  const count = minimum + pick(Math.floor((70 * n) / 100) - minimum + 1);
  const active = new Set(
    permutation(n)
      .slice(0, count)
      .flatMap((i) => dominoes[i]),
  );
  const solution = blank(rows, cols);
  const [row_pos, row_neg] = blank(2, rows);
  const [col_pos, col_neg] = blank(2, cols);
  for (let i = 0; i < mate.length; i++) {
    const y = Math.floor(i / cols),
      x = i % cols;
    if (!active.has(i) || solution[y][x]) continue;
    solution[y][x] = 2 * pick(2) - 1;
    const queue = [i];
    for (const cell of queue) {
      const r = Math.floor(cell / cols),
        c = cell % cols;
      const pole = solution[r][c];
      if (pole === 1) {
        row_pos[r]++;
        col_pos[c]++;
      } else {
        row_neg[r]++;
        col_neg[c]++;
      }
      for (const [dy, dx] of [
        [r - 1, c],
        [r + 1, c],
        [r, c - 1],
        [r, c + 1],
      ]) {
        const j = dy * cols + dx;
        if (solution[dy]?.[dx] !== 0 || !active.has(j)) continue;
        solution[dy][dx] = -pole;
        queue.push(j);
      }
    }
  }
  if (level > 1) {
    for (const axis of [
      [row_pos, row_neg],
      [col_pos, col_neg],
    ]) {
      const lines = axis[0].length;
      for (const i of permutation(lines).slice(
        0,
        Math.floor(lines / (5 - level)),
      ))
        axis[pick(2)][i] = -1;
    }
  }
  return {
    puzzle: { level, rows, cols, dominoes, row_pos, row_neg, col_pos, col_neg },
    solution,
  };
}

export function validPuzzle(puzzle) {
  if (!Number.isInteger(puzzle?.level)) return false;
  const { level, rows, cols, dominoes, row_pos, row_neg, col_pos, col_neg } =
    puzzle;
  const size = LEVELS[level - 1];
  if (
    !size ||
    rows !== size[0] ||
    cols !== size[1] ||
    !Array.isArray(dominoes) ||
    dominoes.length !== (rows * cols) / 2
  )
    return false;
  const seen = new Set();
  for (const pair of dominoes) {
    if (!Array.isArray(pair) || pair.length !== 2) return false;
    for (const i of pair) {
      if (!Number.isInteger(i) || i < 0 || i >= rows * cols || seen.has(i))
        return false;
      seen.add(i);
    }
    const [a, b] = pair;
    const diff = Math.abs(a - b);
    if (
      diff !== cols &&
      (diff !== 1 || Math.floor(a / cols) !== Math.floor(b / cols))
    )
      return false;
  }
  let visible = false;
  for (const [clues, n, width] of [
    [row_pos, rows, cols],
    [row_neg, rows, cols],
    [col_pos, cols, rows],
    [col_neg, cols, rows],
  ]) {
    if (!Array.isArray(clues) || clues.length !== n) return false;
    for (const v of clues) {
      if (!Number.isInteger(v) || v < -1 || v > width / 2) return false;
      if (v >= 0) visible = true;
    }
  }
  return visible;
}

function validMatrix(grid, rows, cols, allowNotes) {
  if (!Array.isArray(grid) || grid.length !== rows) return false;
  for (const row of grid) {
    if (!Array.isArray(row) || row.length !== cols) return false;
    for (const v of row) {
      if (
        !Object.is(v, 0) &&
        v !== 1 &&
        v !== -1 &&
        !(allowNotes && v === EXCLUDED)
      )
        return false;
    }
  }
  return true;
}

// Before the server returns a puzzle only the shape can be trusted.
// Once resumed, even pencil marks must be paired in the current tiling.
export function validMarks(marks, puzzle) {
  if (!puzzle) return LEVELS.some(([r, c]) => validMatrix(marks, r, c, true));
  const { rows, cols, dominoes } = puzzle;
  if (!validMatrix(marks, rows, cols, true)) return false;
  const cells = marks.flat();
  return dominoes.every(([a, b]) =>
    cells[a] === EXCLUDED ? cells[b] === EXCLUDED : cells[a] === -cells[b],
  );
}

export function edit(puzzle, marks, i, action = 'cycle') {
  const { cols, dominoes } = puzzle;
  const [a, b] = dominoes.find((pair) => pair.includes(i));
  const mate = a === i ? b : a;
  const next = marks.map((row) => row.slice());
  const value = marks[Math.floor(i / cols)][i % cols];
  let pole;
  switch (action) {
    case 'mark':
      pole = value === EXCLUDED ? 0 : EXCLUDED;
      break;
    case 'erase':
      pole = 0;
      break;
    case '+':
      pole = 1;
      break;
    case '-':
      pole = -1;
      break;
    default:
      pole = value === 1 ? -1 : value === -1 ? 0 : 1;
  }
  next[Math.floor(i / cols)][i % cols] = pole;
  next[Math.floor(mate / cols)][mate % cols] =
    Math.abs(pole) === 1 ? -pole : pole;
  return next;
}

export function analyze(puzzle, marks) {
  if (!validPuzzle(puzzle) || !validMarks(marks, puzzle))
    return { solved: false };
  const { rows, cols } = puzzle;
  const counts = {
    row_pos: Array(rows).fill(0),
    row_neg: Array(rows).fill(0),
    col_pos: Array(cols).fill(0),
    col_neg: Array(cols).fill(0),
  };
  const conflicts = new Set();
  const grid = marks.map((row, r) =>
    row.map((pole, c) => {
      if (pole === EXCLUDED || pole === 0) return 0;
      if (pole === 1) {
        counts.row_pos[r]++;
        counts.col_pos[c]++;
      } else {
        counts.row_neg[r]++;
        counts.col_neg[c]++;
      }
      const i = r * cols + c;
      if (row[c - 1] === pole) conflicts.add(i - 1).add(i);
      if (marks[r - 1]?.[c] === pole) conflicts.add(i - cols).add(i);
      return pole;
    }),
  );
  let matched = 0,
    total = 0,
    over = 0;
  for (const [axis, values] of Object.entries(counts)) {
    for (const [i, value] of values.entries()) {
      const target = puzzle[axis][i];
      if (target < 0) continue;
      total++;
      if (value === target) matched++;
      if (value > target) over++;
    }
  }
  return {
    counts,
    grid,
    conflicts,
    matched,
    total,
    over,
    solved: matched === total && !conflicts.size,
  };
}

export function verify(puzzle, grid) {
  return (
    validPuzzle(puzzle) &&
    validMatrix(grid, puzzle.rows, puzzle.cols, false) &&
    analyze(puzzle, grid).solved
  );
}

export function matchesReceipt(payload, data) {
  const dims = LEVELS[data?.score - 1];
  return (
    Number.isSafeInteger(payload?.session_id) &&
    payload.session_id > 0 &&
    data?.session_id === payload.session_id &&
    Number.isInteger(data.score) &&
    !!dims &&
    validMatrix(payload.grid, ...dims, false) &&
    Number.isFinite(data.reward) &&
    data.reward >= 0 &&
    Number.isFinite(data.balance) &&
    Number.isFinite(data.progress?.plays_today) &&
    Array.isArray(data.rule?.tiers)
  );
}
