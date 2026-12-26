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

const directions = [
  [-1, -1],
  [-1, 0],
  [-1, 1],
  [0, 1],
  [1, 1],
  [1, 0],
  [1, -1],
  [0, -1],
];

function matrix(rows, cols, value = 0) {
  return Array.from({ length: rows }, () => Array(cols).fill(value));
}

function random(seed) {
  let state = seed >>> 0;
  return (n) => {
    if (!n) return 0;
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return Math.floor((state * n) / 2 ** 32);
  };
}

function ring(grid, row, col) {
  const values = directions.map(([dr, dc]) => {
    const r = row + dr;
    const c = col + dc;
    return r >= 0 &&
      r < grid.length &&
      c >= 0 &&
      c < grid.length &&
      grid[r][c] === 1
      ? 1
      : 0;
  });
  if (values.every(Boolean)) return [8];
  if (values.every((value) => !value)) return [0];
  const result = [];
  values.forEach((value, i) => {
    if (!value || values[(i + 7) % 8]) return;
    let length = 0;
    while (length < 8 && values[(i + length) % 8]) length += 1;
    result.push(length);
  });
  return result.sort((a, b) => a - b);
}

function same(a, b) {
  return a.length === b.length && a.every((value, index) => value === b[index]);
}

export function validPuzzle(puzzle) {
  const n = puzzle?.size;
  if (
    !Number.isInteger(puzzle?.level) ||
    !SIZES.includes(n) ||
    SIZES[puzzle.level - 1] !== n
  )
    return false;
  if (!Array.isArray(puzzle.clues) || puzzle.clues.length !== n) return false;
  let visible = false;
  for (const row of puzzle.clues) {
    if (!Array.isArray(row) || row.length !== n) return false;
    for (const clue of row) {
      if (clue === null) continue;
      visible = true;
      if (!Array.isArray(clue) || clue.length < 1 || clue.length > 4)
        return false;
      if (clue.length === 1 && Object.is(clue[0], 0)) continue;
      let length = 0;
      for (const value of clue) {
        if (!Number.isInteger(value) || value < 1 || value > 8) return false;
        length += value;
      }
      if (clue.length > 1 && length + clue.length > 8) return false;
    }
  }
  return visible;
}

function sessionShape(value, count) {
  return (
    Number.isSafeInteger(value?.session_id) &&
    value.session_id > 0 &&
    Object.keys(value).length === count
  );
}

export function validSession(value) {
  return sessionShape(value, 4) && validPuzzle(value);
}

export function validMarks(grid, n, binary = false) {
  if (!SIZES.includes(n) || !Array.isArray(grid) || grid.length !== n)
    return false;
  for (const row of grid) {
    if (!Array.isArray(row) || row.length !== n) return false;
    for (const cell of row) {
      if (!Object.is(cell, 0) && cell !== 1 && (binary || cell !== 2))
        return false;
    }
  }
  return true;
}

export function parseDraft(value) {
  return sessionShape(value, 2) && validMarks(value.marks, value.marks?.length)
    ? { session_id: value.session_id, marks: value.marks }
    : null;
}

export function validReplay(payload) {
  if (
    !sessionShape(payload, 2) ||
    !validMarks(payload.grid, payload.grid?.length, true)
  )
    return false;
  const { black, conflicts } = analyzeWall(payload.grid);
  return black > 0 && conflicts.size === 0;
}

export function verify(puzzle, grid) {
  return analyze(puzzle, grid).solved;
}

function hasNeighbor(grid, row, col) {
  return [
    [-1, 0],
    [0, 1],
    [1, 0],
    [0, -1],
  ].some(([dr, dc]) => {
    const r = row + dr;
    const c = col + dc;
    return (
      r >= 0 && r < grid.length && c >= 0 && c < grid.length && grid[r][c] === 1
    );
  });
}

function canAdd(grid, row, col) {
  if (grid[row][col] || !hasNeighbor(grid, row, col)) return false;
  grid[row][col] = 1;
  let legal = true;
  for (
    let r = Math.max(0, row - 1);
    r < Math.min(grid.length - 1, row + 1);
    r += 1
  ) {
    for (
      let c = Math.max(0, col - 1);
      c < Math.min(grid.length - 1, col + 1);
      c += 1
    ) {
      if (grid[r][c] && grid[r + 1][c] && grid[r][c + 1] && grid[r + 1][c + 1])
        legal = false;
    }
  }
  grid[row][col] = 0;
  return legal;
}

function build(level, seed) {
  const n = SIZES[level - 1];
  const pick = random(seed);
  const grid = matrix(n, n);
  const start = pick(n * n);
  grid[Math.floor(start / n)][start % n] = 1;
  const target = Math.floor((n * n * (30 + pick(21))) / 100);
  let count = 1;
  while (count < target) {
    const candidates = [];
    for (let r = 0; r < n; r += 1)
      for (let c = 0; c < n; c += 1)
        if (canAdd(grid, r, c)) candidates.push(r * n + c);
    if (!candidates.length) break;
    const index = candidates[pick(candidates.length)];
    grid[Math.floor(index / n)][index % n] = 1;
    count += 1;
  }
  const all = [];
  const composite = [];
  for (let r = 0; r < n; r += 1) {
    for (let c = 0; c < n; c += 1) {
      if (grid[r][c]) continue;
      const values = ring(grid, r, c);
      if (values.length > 4) continue;
      const index = r * n + c;
      all.push(index);
      if (values.length > 1) composite.push(index);
    }
  }
  if (composite.length < 2 || !all.length) return null;
  for (let i = all.length - 1; i > 0; i -= 1) {
    const j = pick(i + 1);
    [all[i], all[j]] = [all[j], all[i]];
  }
  const targetClues = Math.min(
    Math.max(4, Math.floor((n * n) / 3)),
    all.length,
  );
  const selected = new Set();
  for (const index of composite) {
    if (selected.size === 2) break;
    selected.add(index);
  }
  for (const index of all) {
    if (selected.size >= targetClues) break;
    selected.add(index);
  }
  const clues = Array.from({ length: n }, () =>
    Array.from({ length: n }, () => null),
  );
  for (const index of selected) {
    const r = Math.floor(index / n);
    const c = index % n;
    clues[r][c] = ring(grid, r, c);
  }
  const puzzle = { level, size: n, clues };
  return verify(puzzle, grid) ? { puzzle, solution: grid } : null;
}

export function generate(level, seed) {
  if (
    !Number.isInteger(level) ||
    level < 1 ||
    level > SIZES.length ||
    !Number.isInteger(seed) ||
    seed < 0 ||
    seed >= 2 ** 32 ||
    Object.is(seed, -0)
  )
    return null;
  for (let attempt = 0; attempt < 64; attempt += 1) {
    const candidateSeed = (seed + Math.imul(attempt, 0x9e3779b9)) >>> 0;
    const result = build(level, candidateSeed);
    if (result) return result;
  }
  return null;
}

function analyzeWall(grid) {
  const n = grid.length;
  const conflicts = new Set();
  let black = 0;
  for (const row of grid) for (const value of row) black += value;
  for (let r = 0; r < n - 1; r += 1)
    for (let c = 0; c < n - 1; c += 1)
      if (
        grid[r][c] &&
        grid[r + 1][c] &&
        grid[r][c + 1] &&
        grid[r + 1][c + 1]
      ) {
        conflicts.add(r * n + c);
        conflicts.add(r * n + c + 1);
        conflicts.add((r + 1) * n + c);
        conflicts.add((r + 1) * n + c + 1);
      }
  if (black) {
    const seen = new Set();
    const queue = [];
    for (let i = 0; i < n * n; i += 1)
      if (grid[Math.floor(i / n)][i % n]) {
        queue.push(i);
        seen.add(i);
        break;
      }
    for (let head = 0; head < queue.length; head += 1) {
      const i = queue[head];
      const r = Math.floor(i / n);
      const c = i % n;
      for (const [dr, dc] of [
        [-1, 0],
        [0, 1],
        [1, 0],
        [0, -1],
      ]) {
        const r2 = r + dr;
        const c2 = c + dc;
        const j = r2 * n + c2;
        if (
          r2 >= 0 &&
          r2 < n &&
          c2 >= 0 &&
          c2 < n &&
          grid[r2][c2] &&
          !seen.has(j)
        ) {
          seen.add(j);
          queue.push(j);
        }
      }
    }
    if (seen.size !== black)
      for (let r = 0; r < n; r += 1)
        for (let c = 0; c < n; c += 1)
          if (grid[r][c] && !seen.has(r * n + c)) conflicts.add(r * n + c);
  }
  return { black, conflicts };
}

export function analyze(puzzle, grid) {
  if (!validPuzzle(puzzle) || !validMarks(grid, puzzle.size, true))
    return { solved: false, conflicts: new Set(), mismatch: [] };
  const n = puzzle.size;
  const { black, conflicts } = analyzeWall(grid);
  const mismatch = [];
  let cluesSatisfied = 0;
  let cluesTotal = 0;
  for (let r = 0; r < n; r += 1)
    for (let c = 0; c < n; c += 1) {
      const clue = puzzle.clues[r][c];
      if (clue == null) continue;
      cluesTotal += 1;
      if (
        grid[r][c] === 0 &&
        same(
          [...clue].sort((a, b) => a - b),
          ring(grid, r, c),
        )
      )
        cluesSatisfied += 1;
      else {
        mismatch.push(r * n + c);
        conflicts.add(r * n + c);
      }
    }
  const solved = black > 0 && conflicts.size === 0;
  return { solved, conflicts, mismatch, cluesSatisfied, cluesTotal, black };
}

export { ring as clueRuns };

const progressFields = [
  'plays_today',
  'rewards_today',
  'ip_rewards_today',
  'earned_today',
  'free_earned_today',
  'ip_free_earned_today',
  'seconds_today',
  'pending_reward',
];

function nonnegative(value) {
  return Number.isFinite(value) && value >= 0;
}

// A partial response must not replace good data or consume a pending replay.
export function validSummary(data) {
  const rule = data?.rule;
  const progress = data?.progress;
  return (
    nonnegative(data?.balance) &&
    Number.isInteger(data.best_score) &&
    data.best_score >= 0 &&
    data.best_score <= SIZES.length &&
    nonnegative(data.free_daily_limit) &&
    nonnegative(rule?.daily_rewards) &&
    nonnegative(rule.min_seconds_per_coin) &&
    Array.isArray(rule.tiers) &&
    rule.tiers.length > 0 &&
    rule.tiers.every(
      (tier) =>
        Number.isInteger(tier?.score) &&
        tier.score <= SIZES.length &&
        tier.score > 0 &&
        Object.keys(tier).length === 2 &&
        nonnegative(tier.coins),
    ) &&
    Object.keys(rule).length === 3 &&
    Object.keys(progress ?? {}).length === progressFields.length &&
    progressFields.every((key) => nonnegative(progress?.[key]))
  );
}

export function validReceipt(data, payload) {
  return (
    validSummary(data) &&
    Object.keys(data).length === 9 &&
    validReplay(payload) &&
    data.session_id === payload.session_id &&
    data.score === SIZES.indexOf(payload.grid.length) + 1 &&
    nonnegative(data.reward) &&
    ['', 'time', 'daily', 'ip', 'total', 'speed'].includes(data.limited_by)
  );
}
