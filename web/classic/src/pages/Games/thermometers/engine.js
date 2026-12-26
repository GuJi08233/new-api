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

function inRange(value, max) {
  return (
    Number.isInteger(value) &&
    !Object.is(value, -0) &&
    value >= 0 &&
    value <= max
  );
}

// Match pkg/thermometers exactly, including the number and order of PRNG draws.
export function generate(level, seed) {
  if (
    !Number.isInteger(level) ||
    !SIZES[level - 1] ||
    !inRange(seed, 0xffffffff)
  )
    return null;
  const pick = (bound) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor((seed * bound) / 0x100000000);
  };
  const span = (remaining) => {
    if (remaining <= 3) return remaining;
    if (remaining === 4) return 2 + 2 * pick(2);
    return 2 + pick(remaining === 5 ? 2 : 3);
  };
  const size = SIZES[level - 1];
  const transpose = pick(2) === 1;
  const tubes = [];
  for (let top = 0; top < size;) {
    const height = span(size - top);
    const width = 2 + pick(size - 2);
    const left = pick(size - width + 1);
    for (let col = 0; col < size; col++) {
      if (col < left || col >= left + width)
        tubes.push({ row: top, col, dr: 1, dc: 0, length: height });
    }
    for (let row = top; row < top + height; row++) {
      for (let col = left; col < left + width;) {
        const length = span(left + width - col);
        tubes.push({ row, col, dr: 0, dc: 1, length });
        col += length;
      }
    }
    top += height;
  }
  const rowCounts = Array(size).fill(0);
  const colCounts = Array(size).fill(0);
  const solution = Array.from({ length: size }, () => Array(size).fill(0));
  let total = 0;
  for (const tube of tubes) {
    if (transpose) {
      [tube.row, tube.col] = [tube.col, tube.row];
      [tube.dr, tube.dc] = [tube.dc, tube.dr];
    }
    if (pick(2) === 1) {
      tube.row += (tube.length - 1) * tube.dr;
      tube.col += (tube.length - 1) * tube.dc;
      // Keep zero coordinates canonical when reversing the direction.
      tube.dr = 0 - tube.dr;
      tube.dc = 0 - tube.dc;
    }
    let fill = pick(tube.length + 1);
    if (
      tube === tubes[tubes.length - 1] &&
      (total + fill === 0 || total + fill === size * size)
    )
      fill = 1;
    total += fill;
    for (let k = 0; k < fill; k++) {
      const r = tube.row + k * tube.dr;
      const c = tube.col + k * tube.dc;
      solution[r][c] = 1;
      rowCounts[r]++;
      colCounts[c]++;
    }
  }
  return { puzzle: { level, size, tubes, rowCounts, colCounts }, solution };
}

function vector(value, length, max) {
  if (!Array.isArray(value) || value.length !== length) return false;
  for (const v of value) if (!inRange(v, max)) return false;
  return true;
}

// The ordered cell lists are also the hit map for the board. Reject invalid
// geometry before using coordinates to index any submitted or saved data.
function tubeMap(puzzle) {
  const { level, size: n, tubes, rowCounts, colCounts } = puzzle ?? {};
  if (
    !Number.isInteger(level) ||
    level < 1 ||
    level > SIZES.length ||
    n !== SIZES[level - 1] ||
    !Array.isArray(tubes) ||
    tubes.length < n ||
    tubes.length > (n * n) / 2 ||
    !vector(rowCounts, n, n) ||
    !vector(colCounts, n, n)
  )
    return null;
  const total = rowCounts.reduce((a, b) => a + b, 0);
  if (
    !total ||
    total === n * n ||
    total !== colCounts.reduce((a, b) => a + b, 0)
  )
    return null;
  const owner = Array(n * n);
  const paths = [];
  let covered = 0;
  for (const tube of tubes) {
    if (!tube || Array.isArray(tube) || Object.keys(tube).length !== 5)
      return null;
    const { row, col, dr, dc, length } = tube;
    if (
      !inRange(row, n - 1) ||
      !inRange(col, n - 1) ||
      !inRange(length, n) ||
      length < 2 ||
      !Number.isInteger(dr) ||
      !Number.isInteger(dc) ||
      Object.is(dr, -0) ||
      Object.is(dc, -0) ||
      Math.abs(dr) + Math.abs(dc) !== 1
    )
      return null;
    const path = [];
    for (let k = 0; k < length; k++) {
      const r = row + k * dr,
        c = col + k * dc;
      const i = r * n + c;
      if (r < 0 || r >= n || c < 0 || c >= n || owner[i]) return null;
      owner[i] = path;
      path.push(i);
      covered++;
    }
    paths.push(path);
  }
  return covered === n * n ? { owner, paths } : null;
}

export function validPuzzle(puzzle) {
  return !!tubeMap(puzzle);
}

function record(value, count) {
  return (
    Number.isSafeInteger(value?.session_id) &&
    value.session_id > 0 &&
    !Array.isArray(value) &&
    Object.keys(value).length === count
  );
}

export function validSession(value) {
  return record(value, 6) && validPuzzle(value);
}

export function validState(value) {
  return (
    value != null &&
    Object.keys(value).length === 1 &&
    (value.session === null || validSession(value.session))
  );
}

// Both the menu and the receipt render the server's reward tiers. Validate
// them before rendering or acknowledging a pending answer.
export function validRewardView(value) {
  const { balance, best_score, free_daily_limit, progress, rule } = value ?? {};
  return (
    Number.isFinite(balance) &&
    balance >= 0 &&
    inRange(best_score, SIZES.length) &&
    inRange(free_daily_limit, Number.MAX_SAFE_INTEGER) &&
    Number.isFinite(progress?.earned_today) &&
    progress.earned_today >= 0 &&
    inRange(rule?.daily_rewards, Number.MAX_SAFE_INTEGER) &&
    inRange(rule.min_seconds_per_coin, Number.MAX_SAFE_INTEGER) &&
    Array.isArray(rule.tiers) &&
    rule.tiers.length > 0 &&
    rule.tiers.every(
      (tier) =>
        inRange(tier?.score, SIZES.length) &&
        tier.score > 0 &&
        Number.isFinite(tier.coins) &&
        tier.coins > 0,
    )
  );
}

export function validReceipt(data, payload) {
  return (
    record(data, 9) &&
    data.session_id === payload.session_id &&
    data.score === SIZES.indexOf(payload.grid.length) + 1 &&
    validRewardView(data) &&
    data.best_score >= data.score &&
    Number.isFinite(data.reward) &&
    data.reward >= 0 &&
    typeof data.limited_by === 'string'
  );
}

export function initialMarks(puzzle) {
  return Array(puzzle.size ** 2).fill(0);
}

// 0 = undecided, 1 = mercury, 2 = a pencil dot. Dots never enter a replay.
export function parseDraft(value) {
  if (!record(value, 2) || !SIZES.some((n) => vector(value.marks, n * n, 2)))
    return null;
  return { session_id: value.session_id, marks: value.marks };
}

export function restoreMarks(puzzle, saved) {
  return analyze(puzzle, saved)?.continuous ? saved : initialMarks(puzzle);
}

function binaryGrid(grid, n) {
  if (!Array.isArray(grid) || grid.length !== n) return false;
  for (const row of grid) if (!vector(row, n, 1)) return false;
  return true;
}

export function validReplay(payload) {
  const grid = payload?.grid,
    n = grid?.length;
  if (!record(payload, 2) || !SIZES.includes(n) || !binaryGrid(grid, n))
    return false;
  return (
    grid.some((row) => row.includes(1)) && grid.some((row) => row.includes(0))
  );
}

export function analyze(puzzle, marks) {
  const map = tubeMap(puzzle);
  if (!map || !vector(marks, puzzle.size ** 2, 2)) return null;
  const { size: n, rowCounts, colCounts } = puzzle;
  const rows = Array(n).fill(0),
    cols = Array(n).fill(0);
  const grid = Array.from({ length: n }, () => Array(n).fill(0));
  let continuous = true;
  const fills = map.paths.map((path) => {
    let fill = 0;
    for (const [k, i] of path.entries()) {
      if (marks[i] !== 1) continue;
      if (k !== fill) continuous = false;
      fill++;
      const r = Math.floor(i / n),
        c = i % n;
      grid[r][c] = 1;
      rows[r]++;
      cols[c]++;
    }
    return fill;
  });
  let matched = 0,
    over = false;
  for (let i = 0; i < n; i++) {
    if (rows[i] === rowCounts[i]) matched++;
    if (cols[i] === colCounts[i]) matched++;
    if (rows[i] > rowCounts[i] || cols[i] > colCounts[i]) over = true;
  }
  return {
    ...map,
    grid,
    rows,
    cols,
    fills,
    continuous,
    matched,
    over,
    solved: continuous && matched === 2 * n,
  };
}

export function verify(puzzle, grid) {
  return (
    SIZES.includes(puzzle?.size) &&
    binaryGrid(grid, puzzle.size) &&
    analyze(puzzle, grid.flat())?.solved === true
  );
}

export function editTube(marks, path, cell, action) {
  const next = marks.slice();
  const k = path.indexOf(cell);
  if (action === 'dot' && marks[cell] !== 1) {
    next[cell] = marks[cell] === 2 ? 0 : 2;
    return next;
  }
  const retreat = action === 'dot' || (action === 'tap' && marks[cell] === 1);
  const fill = retreat ? k : k + 1;
  for (const [j, i] of path.entries()) {
    if (action === 'clear') next[i] = 0;
    else if (j < fill) next[i] = 1;
    else if (next[i] === 1) next[i] = 0;
  }
  if (action === 'dot') next[cell] = 2;
  return next;
}
