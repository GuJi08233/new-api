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

export const SIZES = Object.freeze([6, 7, 8]);

function neighbors(i, n) {
  const cells = [];
  if (i >= n) cells.push(i - n);
  if (i + n < n * n) cells.push(i + n);
  if (i % n > 0) cells.push(i - 1);
  if (i % n < n - 1) cells.push(i + 1);
  return cells;
}

// Reproduce the Go fixtures. Live sessions only need the public regions.
export function generate(difficulty, seed) {
  if (
    !Number.isInteger(difficulty) ||
    !Number.isInteger(seed) ||
    seed < 0 ||
    seed > 0xffffffff
  )
    return null;
  const n = SIZES[difficulty - 1];
  if (!n) return null;
  const pick = (limit) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor((seed * limit) / 2 ** 32);
  };
  const permutation = () => {
    const order = [];
    for (let i = 0; i < n; i++) {
      const j = pick(i + 1);
      order[i] = order[j];
      order[j] = i;
    }
    return order;
  };
  const cols = [];
  const place = (row, used) => {
    if (row === n) return true;
    for (const col of permutation()) {
      if (used & (1 << col) || (row && Math.abs(cols[row - 1] - col) <= 1))
        continue;
      cols[row] = col;
      if (place(row + 1, used | (1 << col))) return true;
    }
    return false;
  };
  place(0, 0);
  const ids = permutation();
  const cells = Array(n * n).fill(-1);
  const solution = cols.map((col, r) => {
    cells[r * n + col] = ids[r];
    const line = Array(n).fill(0);
    line[col] = 1;
    return line;
  });

  const frontier = [];
  const expand = (i, id) => {
    for (const j of neighbors(i, n)) {
      if (cells[j] === -1) frontier.push([j, id]);
    }
  };
  for (const [r, col] of cols.entries()) {
    const crown = r * n + col;
    const options = neighbors(crown, n);
    const second = options[pick(options.length)];
    cells[second] = ids[r];
    expand(crown, ids[r]);
    expand(second, ids[r]);
  }
  while (frontier.length) {
    const index = pick(frontier.length);
    const [i, id] = frontier[index];
    frontier[index] = frontier[frontier.length - 1];
    frontier.pop();
    if (cells[i] !== -1) continue;
    cells[i] = id;
    expand(i, id);
  }
  const regions = cols.map((_, r) => cells.slice(r * n, (r + 1) * n));
  return { puzzle: { difficulty, size: n, regions }, solution };
}

function validMatrix(rows, n, max) {
  if (!Array.isArray(rows) || rows.length !== n) return false;
  for (const row of rows) {
    if (!Array.isArray(row) || row.length !== n) return false;
    for (const value of row) {
      if (
        !Number.isInteger(value) ||
        Object.is(value, -0) ||
        value < 0 ||
        value > max
      )
        return false;
    }
  }
  return true;
}

export function validPuzzle(puzzle) {
  const { size: n, regions, difficulty } = puzzle ?? {};
  if (!SIZES.includes(n) || !validMatrix(regions, n, n - 1)) return false;
  if (difficulty !== undefined && difficulty !== SIZES.indexOf(n) + 1)
    return false;
  const ids = regions.flat();
  const visited = new Set();
  const seen = new Set();
  for (const [start, id] of ids.entries()) {
    if (visited.has(start)) continue;
    if (seen.has(id)) return false;
    seen.add(id);
    const queue = [start];
    visited.add(start);
    for (const i of queue) {
      for (const j of neighbors(i, n)) {
        if (visited.has(j) || ids[j] !== id) continue;
        visited.add(j);
        queue.push(j);
      }
    }
    if (queue.length < 2) return false;
  }
  return seen.size === n;
}

export function validMarks(marks, n) {
  return (
    Array.isArray(marks) &&
    marks.length === n * n &&
    Array.from(marks).every((m) => [-1, 0, 1].includes(m) && !Object.is(m, -0))
  );
}

// Treat malformed snapshots like missing drafts. Comparing untrusted nested
// objects by reference can otherwise prevent a clean board from ever saving.
export function parseDraft(value) {
  const { session_id, marks } = value ?? {};
  if (
    !Number.isSafeInteger(session_id) ||
    session_id <= 0 ||
    !SIZES.some((n) => validMarks(marks, n))
  )
    return null;
  return { session_id, marks };
}

export function sameDraft(a, b) {
  if (!a || !b) return a === b;
  return (
    a.session_id === b.session_id &&
    a.marks.length === b.marks.length &&
    a.marks.every((mark, i) => mark === b.marks[i])
  );
}

// The generic replay store checks ownership and TTL only. A recovered
// submission must still have a complete binary board, with no extra keys.
export function validReplay(payload) {
  const n = payload?.grid?.length;
  if (
    !Number.isSafeInteger(payload?.session_id) ||
    payload.session_id <= 0 ||
    Object.keys(payload).length !== 2 ||
    !SIZES.includes(n) ||
    !validMatrix(payload.grid, n, 1)
  )
    return false;
  const columns = new Set();
  let previous = -2;
  for (const row of payload.grid) {
    const col = row.indexOf(1);
    if (
      col < 0 ||
      row.lastIndexOf(1) !== col ||
      columns.has(col) ||
      Math.abs(previous - col) <= 1
    )
      return false;
    columns.add(col);
    previous = col;
  }
  return true;
}

// Only the public board DTO is authoritative for start and resume.
export function validSession(session) {
  return (
    Number.isSafeInteger(session?.session_id) &&
    session.session_id > 0 &&
    Object.keys(session).length === 3 &&
    validPuzzle(session)
  );
}

// Mark both ends of each conflict, including conflicts in partial boards.
// Exclusion marks are local notes and never part of this binary grid.
export function analyze(puzzle, grid) {
  const conflicts = new Set();
  const violations = new Set();
  const crowns = [];
  if (!validPuzzle(puzzle) || !validMatrix(grid, puzzle.size, 1)) {
    return { conflicts, violations, count: 0, solved: false };
  }
  const { size: n, regions } = puzzle;
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (!grid[r][c]) continue;
      for (const [y, x] of crowns) {
        const sameRow = r === y;
        const sameCol = c === x;
        const sameRegion = regions[r][c] === regions[y][x];
        const touching = Math.max(Math.abs(y - r), Math.abs(x - c)) <= 1;
        if (sameRow) violations.add('row');
        if (sameCol) violations.add('column');
        if (sameRegion) violations.add('region');
        if (touching) violations.add('touch');
        if (sameRow || sameCol || sameRegion || touching) {
          conflicts.add(r * n + c);
          conflicts.add(y * n + x);
        }
      }
      crowns.push([r, c]);
    }
  }
  const count = crowns.length;
  return {
    conflicts,
    violations,
    count,
    solved: count === n && conflicts.size === 0,
  };
}

export function verify(puzzle, grid) {
  return analyze(puzzle, grid).solved;
}
