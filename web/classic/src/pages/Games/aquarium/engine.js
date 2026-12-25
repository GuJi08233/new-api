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

export const SIZES = [5, 6, 7];

export function blank(n) {
  return Array.from({ length: n }, () => Array(n).fill(0));
}

// Reproduce Go fixtures. The live game uses only the server's public clues.
export function generate(difficulty, seed) {
  if (
    !Number.isInteger(difficulty) ||
    difficulty < 1 ||
    difficulty > 3 ||
    !Number.isInteger(seed) ||
    seed < 0 ||
    seed > 0xffffffff
  )
    return null;
  const n = SIZES[difficulty - 1];
  const pick = (count) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor((seed * count) / 0x100000000);
  };
  for (let attempt = 0; attempt < 32; attempt++) {
    const board = candidate(difficulty, n, pick);
    if (board) return board;
  }
  seed = 0;
  return candidate(difficulty, n, pick);
}

function candidate(difficulty, n, pick) {
  const owner = Array.from({ length: n * n }, (_, i) => i);
  const groups = owner.map((i) => [i]);
  const walls = [];
  for (const i of owner) {
    if (i % n) walls.push([i - 1, i]);
    if (i >= n) walls.push([i - n, i]);
  }
  for (let i = walls.length - 1; i > 0; i--) {
    const j = pick(i + 1);
    [walls[i], walls[j]] = [walls[j], walls[i]];
  }
  for (let pass = 0; pass < 2; pass++) {
    for (const [left, right] of walls) {
      const a = owner[left],
        b = owner[right];
      if (a === b) continue;
      const x = groups[a].length,
        y = groups[b].length;
      if (pass === 0 ? x + y > 5 : Math.min(x, y) > 1) continue;
      for (const i of groups[b]) owner[i] = a;
      groups[a].push(...groups[b]);
      groups[b] = [];
    }
  }
  const tanks = blank(n),
    solution = blank(n);
  const row_clues = Array(n).fill(0),
    col_clues = Array(n).fill(0);
  const limit = Math.floor((n * n * 65) / 100);
  let remaining = n * n,
    filled = 0;
  let partial = 0;
  const regions = groups.filter((group) => group.length);
  for (const [id, group] of regions.entries()) {
    const rows = group.map((i) => Math.floor(i / n));
    remaining -= group.length;
    const levels = [];
    for (let line = Math.max(...rows) + 1; line >= Math.min(...rows); line--) {
      const count = filled + rows.filter((r) => r >= line).length;
      if (count <= limit && count + remaining >= n * n - limit)
        levels.push(line);
    }
    const line = levels[pick(levels.length)];
    if (line > Math.min(...rows) && line <= Math.max(...rows)) partial++;
    for (const i of group) {
      const r = Math.floor(i / n),
        c = i % n;
      tanks[r][c] = id;
      if (r < line) continue;
      solution[r][c] = 1;
      row_clues[r]++;
      col_clues[c]++;
      filled++;
    }
  }
  if (partial < difficulty + 1) return null;
  for (const axis of [row_clues, col_clues]) {
    if (axis.filter((v) => v > 0 && v < n).length < 3) return null;
  }
  return {
    puzzle: { difficulty, size: n, tanks, row_clues, col_clues },
    solution,
  };
}

function square(grid, n, accepts) {
  if (!Array.isArray(grid) || grid.length !== n) return false;
  for (const row of grid) {
    if (!Array.isArray(row) || row.length !== n) return false;
    for (const value of row) if (!accepts(value)) return false;
  }
  return true;
}

export function validPuzzle(puzzle) {
  if (!SIZES.includes(puzzle?.size)) return false;
  const { size: n, tanks, row_clues, col_clues, difficulty } = puzzle;
  if (difficulty !== undefined && difficulty !== SIZES.indexOf(n) + 1)
    return false;
  if (!square(tanks, n, (id) => Number.isInteger(id) && id >= 0 && id < n * n))
    return false;
  for (const clues of [row_clues, col_clues]) {
    if (!Array.isArray(clues) || clues.length !== n) return false;
    for (const count of clues)
      if (!Number.isInteger(count) || count < 0 || count > n) return false;
  }
  const total = row_clues.reduce((a, b) => a + b, 0);
  if (
    total === 0 ||
    total === n * n ||
    total !== col_clues.reduce((a, b) => a + b, 0)
  )
    return false;

  const seen = new Set(),
    visited = new Set();
  for (let i = 0; i < n * n; i++) {
    if (visited.has(i)) continue;
    const id = tanks[Math.floor(i / n)][i % n];
    if (seen.has(id)) return false;
    seen.add(id);
    const queue = [i];
    visited.add(i);
    for (const cell of queue) {
      const row = Math.floor(cell / n),
        col = cell % n;
      for (const [r, c] of [
        [row - 1, col],
        [row + 1, col],
        [row, col - 1],
        [row, col + 1],
      ]) {
        if (tanks[r]?.[c] !== id || visited.has(r * n + c)) continue;
        visited.add(r * n + c);
        queue.push(r * n + c);
      }
    }
  }
  return true;
}

// -1 is a pencil mark for a dry cell. It never goes on the wire.
export function validMarks(marks, n) {
  return (
    SIZES.includes(n) &&
    square(
      marks,
      n,
      (value) => Object.is(value, 0) || value === 1 || value === -1,
    )
  );
}

export function edit(tanks, marks, row, col, tool) {
  const id = tanks[row][col],
    value = marks[row][col];
  if (tool === 'level') {
    // Tapping a wet layer drains it and everything above it. Preserve
    // handwritten crosses wherever the new waterline leaves the tank dry.
    const line = row + (value === 1 ? 1 : 0);
    return marks.map((cells, r) =>
      cells.map((v, c) => {
        if (tanks[r][c] !== id) return v;
        if (r >= line) return 1;
        return v === -1 ? -1 : 0;
      }),
    );
  }
  const next = marks.slice();
  next[row] = marks[row].slice();
  const target = tool === 'mark' ? -1 : tool === 'water' ? 1 : 0;
  next[row][col] = value === target ? 0 : target;
  return next;
}

export function analyze({ size: n, tanks, row_clues, col_clues }, marks) {
  if (!validMarks(marks, n)) return { solved: false };
  const rows = Array(n).fill(0),
    cols = Array(n).fill(0);
  const wet = Array(n * n).fill(n),
    dry = Array(n * n).fill(-1);
  const conflicts = new Set();
  const grid = marks.map((cells, r) =>
    cells.map((value, c) => {
      const id = tanks[r][c];
      if (value === 1) {
        rows[r]++;
        cols[c]++;
        wet[id] = Math.min(wet[id], r);
      } else dry[id] = r;
      if (dry[id] >= wet[id]) conflicts.add(id);
      return value === 1 ? 1 : 0;
    }),
  );
  const matched =
    rows.filter((v, i) => v === row_clues[i]).length +
    cols.filter((v, i) => v === col_clues[i]).length;
  return {
    grid,
    rows,
    cols,
    waterlines: wet,
    conflicts,
    matched,
    solved: matched === 2 * n && !conflicts.size,
  };
}

export function verify(puzzle, grid) {
  return (
    validPuzzle(puzzle) &&
    square(grid, puzzle.size, (v) => v === 0 || v === 1) &&
    analyze(puzzle, grid).solved
  );
}

export function matchesReceipt(payload, data) {
  const n = payload?.grid?.length;
  return (
    SIZES.includes(n) &&
    Number.isSafeInteger(payload.session_id) &&
    payload.session_id > 0 &&
    data?.session_id === payload.session_id &&
    data.score === SIZES.indexOf(n) + 1 &&
    data.detail?.difficulty === data.score &&
    data.detail.size === n &&
    data.detail.won === true &&
    Number.isFinite(data.reward) &&
    data.reward >= 0 &&
    Number.isFinite(data.balance) &&
    Number.isFinite(data.progress?.plays_today) &&
    Array.isArray(data.rule?.tiers)
  );
}
