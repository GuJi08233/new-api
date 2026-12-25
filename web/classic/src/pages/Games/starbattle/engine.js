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

export const SIZES = Object.freeze([6, 7, 9]);
export const TARGETS = Object.freeze([1, 1, 2]);

function neighbors(i, n) {
  const cells = [];
  if (i >= n) cells.push(i - n);
  if (i + n < n * n) cells.push(i + n);
  if (i % n > 0) cells.push(i - 1);
  if (i % n < n - 1) cells.push(i + 1);
  return cells;
}

// Only fixture generation needs these layouts. Enumerate compatible row
// pairs lazily, in the same mask order as Go.
let layouts;
function masterLayouts() {
  if (layouts) return layouts;
  const n = SIZES[2],
    all = (1 << n) - 1;
  const masks = [];
  for (let right = 2; right < n; right++) {
    for (let left = 0; left < right - 1; left++)
      masks.push((1 << left) | (1 << right));
  }
  const next = [masks];
  for (const prev of masks) {
    next[prev] = masks.filter((m) => !(m & (prev | (prev << 1) | (prev >> 1))));
  }
  const layout = [],
    result = [];
  const visit = (r, prev, used, full) => {
    if (r === n) {
      result.push([...layout]);
      return;
    }
    let required = 0;
    if (n - r === 3) required = all & ~used;
    if (n - r === 1) required = all & ~full;
    for (const m of next[prev]) {
      if (m & full || (m & required) !== required) continue;
      layout[2 * r] = r * n + 31 - Math.clz32(m & -m);
      layout[2 * r + 1] = r * n + 31 - Math.clz32(m);
      visit(r + 1, m, used | m, full | (used & m));
    }
  };
  visit(0, 0, 0, 0);
  layouts = result;
  return result;
}

function singlePlacement(n, shuffle) {
  const options = Array.from({ length: n }, () =>
    shuffle(Array.from({ length: n }, (_, c) => 1 << c)),
  );
  const stars = [];
  const visit = (r, blocked, used) => {
    if (r === n) return true;
    for (const m of options[r]) {
      if (m & (blocked | used)) continue;
      stars[r] = r * n + 31 - Math.clz32(m);
      if (visit(r + 1, m | (m << 1) | (m >> 1), used | m)) return true;
    }
    return false;
  };
  return visit(0, 0, 0) ? stars : null;
}

// The stars in two adjacent rows occupy four distinct columns. Pair
// them left to right and connect each pair in its own rectangle.
function seedPairs(cells, ids, solution, pick) {
  const n = ids.length;
  const transpose = pick(2) === 1;
  const index = (r, c) => (transpose ? c * n + r : r * n + c);
  const single = 2 * pick((n + 1) / 2);
  for (let top = 0; top < n;) {
    const h = top === single ? 1 : 2;
    const pairs = [];
    for (let c = 0; c < n; c++) {
      for (let r = top; r < top + h; r++) {
        if (transpose ? solution[c][r] : solution[r][c]) pairs.push([r, c]);
      }
    }
    for (let j = 0; j < h; j++) {
      const [a, left] = pairs[2 * j],
        [b, right] = pairs[2 * j + 1];
      const id = ids[top + j];
      const turn = left + pick(right - left + 1);
      for (let c = left; c <= turn; c++) cells[index(a, c)] = id;
      for (let c = turn; c <= right; c++) cells[index(b, c)] = id;
      if (a === b && right - left === 2) {
        if (h === 2) cells[index(2 * top + 1 - a, turn)] = id;
        else if (left === 0 || (right < n - 1 && pick(2) === 1))
          cells[index(top, right + 1)] = id;
        else cells[index(top, left - 1)] = id;
      }
    }
    top += h;
  }
}

function solutionCount(cells, limit) {
  let count = 0;
  const totals = new Uint8Array(SIZES[2]);
  candidates: for (const layout of masterLayouts()) {
    totals.fill(0);
    for (const i of layout) {
      if (++totals[cells[i]] > 2) continue candidates;
    }
    if (++count >= limit) break;
  }
  return count;
}

function grow(cells, n, pick) {
  const frontier = [];
  const expand = (i) => {
    for (const j of neighbors(i, n)) {
      if (cells[j] < 0) frontier.push([j, cells[i]]);
    }
  };
  cells.forEach((id, i) => {
    if (id >= 0) expand(i);
  });
  while (frontier.length) {
    const index = pick(frontier.length);
    const [i, id] = frontier[index];
    frontier[index] = frontier.at(-1);
    frontier.pop();
    if (cells[i] >= 0) continue;
    cells[i] = id;
    expand(i);
  }
}

// Reproduce Go fixtures. The live page never receives a seed or generates a solution.
export function generate(level, seed) {
  if (
    !Number.isInteger(level) ||
    !SIZES[level - 1] ||
    !Number.isInteger(seed) ||
    seed < 0 ||
    seed > 0xffffffff
  )
    return null;
  const n = SIZES[level - 1],
    k = TARGETS[level - 1];
  const pick = (limit) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor((seed * limit) / 2 ** 32);
  };
  const shuffle = (a) => {
    for (let i = a.length - 1; i > 0; i--) {
      const j = pick(i + 1);
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  };
  const stars =
    k === 1
      ? singlePlacement(n, shuffle)
      : masterLayouts()[seed % masterLayouts().length];
  if (!stars) return null;
  const ids = shuffle(Array.from({ length: n }, (_, r) => r));
  const solution = ids.map(() => Array(n).fill(0));
  for (const i of stars) solution[Math.floor(i / n)][i % n] = 1;
  let cells,
    best = Infinity;
  for (let attempt = 0; attempt < 12; attempt++) {
    const candidate = Array(n * n).fill(-1);
    if (k === 1) {
      for (const [r, i] of stars.entries()) {
        const adj = neighbors(i, n);
        candidate[i] = candidate[adj[pick(adj.length)]] = ids[r];
      }
    } else seedPairs(candidate, ids, solution, pick);
    grow(candidate, n, pick);
    if (k === 1) {
      cells = candidate;
      break;
    }
    const count = solutionCount(candidate, best);
    if (count < best) {
      best = count;
      cells = candidate;
      if (best === 1) break;
    }
  }
  const regions = ids.map((_, r) => cells.slice(r * n, (r + 1) * n));
  return { puzzle: { level, size: n, stars_per_unit: k, regions }, solution };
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
  const { level, size: n, stars_per_unit: target, regions } = puzzle ?? {};
  if (
    !Number.isInteger(level) ||
    !SIZES.includes(n) ||
    n !== SIZES[level - 1] ||
    target !== TARGETS[level - 1] ||
    !validMatrix(regions, n, n - 1)
  )
    return false;
  const ids = regions.flat(),
    seen = new Set(),
    visited = new Set();
  for (const [i, id] of ids.entries()) {
    if (visited.has(i)) continue;
    if (seen.has(id)) return false;
    seen.add(id);
    const queue = [i];
    visited.add(i);
    for (const pos of queue) {
      for (const j of neighbors(pos, n)) {
        if (visited.has(j) || ids[j] !== id) continue;
        visited.add(j);
        queue.push(j);
      }
    }
    if (queue.length < 2 * target) return false;
    // Four cells in a 2×2 square leave no non-touching pair.
    if (
      target === 2 &&
      queue.length === 4 &&
      i % n < n - 1 &&
      ids[i + 1] === id &&
      ids[i + n] === id &&
      ids[i + n + 1] === id
    )
      return false;
  }
  return seen.size === n;
}

export function validSession(session) {
  return (
    Number.isSafeInteger(session?.session_id) &&
    session.session_id > 0 &&
    Object.keys(session).length === 5 &&
    validPuzzle(session)
  );
}

export function validMarks(marks, n) {
  return (
    SIZES.includes(n) &&
    Array.isArray(marks) &&
    marks.length === n * n &&
    Array.from(marks).every((m) => [-1, 0, 1].includes(m) && !Object.is(m, -0))
  );
}

// Drafts carry only a session reference and pencil marks. Clues and scores
// always come from the server, even when a saved board looks complete.
export function parseDraft(value) {
  if (
    !Number.isSafeInteger(value?.session_id) ||
    value.session_id <= 0 ||
    Object.keys(value).length !== 2 ||
    !SIZES.some((n) => validMarks(value.marks, n))
  )
    return null;
  return { session_id: value.session_id, marks: value.marks };
}

// Flag every star in an overfull unit and both endpoints of a collision.
// A replay recovered without public clues can only be checked along its axes.
function placement(grid, regions, target) {
  const n = grid.length;
  const rows = Array(n).fill(0),
    cols = Array(n).fill(0),
    zones = Array(n).fill(0);
  const conflicts = new Set(),
    violations = new Set(),
    stars = [];
  for (const [r, row] of grid.entries()) {
    for (const [c, value] of row.entries()) {
      if (!value) continue;
      rows[r]++;
      cols[c]++;
      if (regions) zones[regions[r][c]]++;
      stars.push([r, c]);
    }
  }
  for (const [r, c] of stars) {
    const pos = r * n + c;
    if (rows[r] > target) violations.add('row');
    if (cols[c] > target) violations.add('column');
    const regionOver = regions && zones[regions[r][c]] > target;
    if (regionOver) violations.add('region');
    if (rows[r] > target || cols[c] > target || regionOver) conflicts.add(pos);
    for (let y = r - 1; y <= r; y++) {
      for (let x = c - 1; x <= c + 1; x++) {
        if (y * n + x >= pos || !grid[y]?.[x]) continue;
        conflicts.add(pos);
        conflicts.add(y * n + x);
        violations.add('touch');
      }
    }
  }
  const count = stars.length;
  return {
    rows,
    cols,
    zones,
    count,
    conflicts,
    violations,
    solved: count === n * target && !conflicts.size,
  };
}

export function analyze(puzzle, grid) {
  if (!validPuzzle(puzzle) || !validMatrix(grid, puzzle.size, 1))
    return {
      count: 0,
      solved: false,
      conflicts: new Set(),
      violations: new Set(),
    };
  return placement(grid, puzzle.regions, puzzle.stars_per_unit);
}

export function verify(puzzle, grid) {
  return analyze(puzzle, grid).solved;
}

export function validReplay(payload) {
  const n = payload?.grid?.length;
  return (
    Number.isSafeInteger(payload?.session_id) &&
    payload.session_id > 0 &&
    Object.keys(payload).length === 2 &&
    SIZES.includes(n) &&
    validMatrix(payload.grid, n, 1) &&
    placement(payload.grid, null, TARGETS[SIZES.indexOf(n)]).solved
  );
}
