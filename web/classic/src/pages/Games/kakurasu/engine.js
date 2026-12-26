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

// Match pkg/kakurasu exactly, including the number and order of PRNG draws.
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
  const size = SIZES[level - 1];
  const order = [];
  for (let i = 0; i < size; i++) {
    const j = pick(i + 1);
    order[i] = order[j];
    order[j] = i;
  }
  // Offset permutations guarantee one black and one white in every line.
  const shift = 1 + pick(size - 1);
  const minimum = Math.ceil((35 * size * size) / 100);
  let black = minimum + pick(size * size - 2 * minimum + 1) - size;
  let free = size * (size - 2);
  const rowTargets = Array(size).fill(0);
  const colTargets = Array(size).fill(0);
  const solution = Array.from({ length: size }, () => Array(size).fill(0));
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (c === order[(r + shift) % size]) continue;
      if (c !== order[r]) {
        if (pick(free--) >= black) continue;
        black--;
      }
      solution[r][c] = 1;
      rowTargets[r] += c + 1;
      colTargets[c] += r + 1;
    }
  }
  return { puzzle: { level, size, rowTargets, colTargets }, solution };
}

function vector(value, length, max) {
  if (!Array.isArray(value) || value.length !== length) return false;
  for (const v of value) if (!inRange(v, max)) return false;
  return true;
}

export function validPuzzle(puzzle) {
  const { level, size: n, rowTargets, colTargets } = puzzle ?? {};
  if (!SIZES.includes(n) || level !== SIZES.indexOf(n) + 1) return false;
  const max = (n * (n + 1)) / 2 - 1;
  if (!vector(rowTargets, n, max) || !vector(colTargets, n, max)) return false;
  let difference = 0;
  for (let i = 0; i < n; i++) {
    if (!rowTargets[i] || !colTargets[i]) return false;
    difference += (i + 1) * (rowTargets[i] - colTargets[i]);
  }
  return difference === 0;
}

function binaryGrid(grid, n) {
  if (!Array.isArray(grid) || grid.length !== n) return false;
  for (const row of grid) if (!vector(row, n, 1)) return false;
  return true;
}

// Only the clues matter. The generator's choice of black cells is private.
export function verify(puzzle, grid) {
  if (!validPuzzle(puzzle) || !binaryGrid(grid, puzzle.size)) return false;
  const { size, rowTargets, colTargets } = puzzle;
  for (let i = 0; i < size; i++) {
    let row = 0,
      col = 0;
    for (let j = 0; j < size; j++) {
      if (grid[i][j]) row += j + 1;
      if (grid[j][i]) col += j + 1;
    }
    if (row !== rowTargets[i] || col !== colTargets[i]) return false;
  }
  return true;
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
  return record(value, 5) && validPuzzle(value);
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
    validReplay(payload) &&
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

// Drafts are flat arrays. A white dot (2) belongs only in local notes.
export function parseDraft(value) {
  if (!record(value, 2) || !SIZES.some((n) => vector(value.marks, n * n, 2)))
    return null;
  return { session_id: value.session_id, marks: value.marks };
}

export function restoreMarks(puzzle, saved) {
  return vector(saved, puzzle.size ** 2, 2) ? saved : initialMarks(puzzle);
}

export function validReplay(payload) {
  const grid = payload?.grid,
    n = grid?.length;
  if (!record(payload, 2) || !SIZES.includes(n) || !binaryGrid(grid, n))
    return false;
  for (let i = 0; i < n; i++) {
    if (
      !grid[i].includes(0) ||
      !grid[i].includes(1) ||
      grid.every((row) => row[i] === grid[0][i])
    )
      return false;
  }
  return true;
}

export function analyze(puzzle, marks) {
  if (!validPuzzle(puzzle) || !vector(marks, puzzle.size ** 2, 2)) return null;
  const { size: n, rowTargets, colTargets } = puzzle;
  const rows = Array(n).fill(0),
    cols = Array(n).fill(0);
  const grid = Array.from({ length: n }, () => Array(n).fill(0));
  for (let i = 0; i < marks.length; i++) {
    if (marks[i] !== 1) continue;
    const r = Math.floor(i / n),
      c = i % n;
    grid[r][c] = 1;
    rows[r] += c + 1;
    cols[c] += r + 1;
  }
  let matched = 0,
    over = false;
  for (let i = 0; i < n; i++) {
    if (rows[i] === rowTargets[i]) matched++;
    if (cols[i] === colTargets[i]) matched++;
    if (rows[i] > rowTargets[i] || cols[i] > colTargets[i]) over = true;
  }
  return { grid, rows, cols, matched, over, solved: matched === 2 * n };
}
