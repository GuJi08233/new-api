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

export const LEVELS = [6, 8, 10].map((size, i) => ({ level: i + 1, size }));
export const MAX_REGION_SIZE = 5;
const directions = [-1, 0, 1].flatMap((dy) =>
  [-1, 0, 1].flatMap((dx) => (dy || dx ? [[dy, dx]] : [])),
);
const orthogonal = [
  [-1, 0],
  [1, 0],
  [0, -1],
  [0, 1],
];
export const blank = (n) => Array.from({ length: n }, () => Array(n).fill(0));

function inRange(value, max) {
  return (
    Number.isInteger(value) &&
    !Object.is(value, -0) &&
    value >= 0 &&
    value <= max
  );
}
function square(grid, n, max = Number.MAX_SAFE_INTEGER) {
  if (!Array.isArray(grid) || grid.length !== n) return false;
  for (const row of grid) {
    if (!Array.isArray(row) || row.length !== n) return false;
    for (const v of row) if (!inRange(v, max)) return false;
  }
  return true;
}
function random(seed) {
  return (limit) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor((seed * limit) / 0x100000000);
  };
}
function shuffle(values, pick) {
  for (let i = values.length - 1; i > 0; i--) {
    const j = pick(i + 1);
    [values[i], values[j]] = [values[j], values[i]];
  }
}
export function generate(level, seed) {
  if (
    !Number.isInteger(level) ||
    !LEVELS[level - 1] ||
    !inRange(seed, 0xffffffff)
  )
    return null;
  const size = LEVELS[level - 1].size;
  const pick = random(seed);
  // Keep both the scan order and the random draws in sync with Go.
  const digits = [1, 2, 3, 4];
  shuffle(digits, pick);
  const transpose = pick(2) === 1;
  const regions = blank(size),
    solution = blank(size),
    fours = [];
  for (let r = 0; r < size; r++) {
    const phase = pick(2);
    for (let c = 0; c < size; c++) {
      const y = transpose ? c : r,
        x = transpose ? r : c;
      regions[y][x] = Math.floor(y / 2) * (size / 2) + Math.floor(x / 2);
      solution[y][x] = digits[(r % 2) * 2 + ((c + phase) % 2)];
      if (solution[y][x] === 4) fours.push(y * size + x);
    }
  }

  // Repartition pairs of 2×2 blocks into connected triples and quintuples.
  // The new 5s are a subset of the original mutually non-touching 4s.
  shuffle(fours, pick);
  const paired = new Uint8Array((size * size) / 4);
  for (const index of fours) {
    const r = Math.floor(index / size),
      c = index % size,
      from = regions[r][c];
    if (paired[from]) continue;
    const first = pick(2);
    for (let k = 0; k < 2; k++) {
      const horizontal = first ^ k;
      const y = horizontal ? r : r + 2 * (r % 2) - 1,
        x = horizontal ? c + 2 * (c % 2) - 1 : c;
      if (y < 0 || y >= size || x < 0 || x >= size) continue;
      const to = regions[y][x];
      if (paired[to]) continue;
      paired[from] = paired[to] = 1;
      regions[r][c] = to;
      solution[r][c] = 5;
      break;
    }
  }

  const clues = blank(size),
    count = Math.floor((size * size * (35 + pick(14))) / 100);
  const order = Array.from({ length: size * size }, (_, i) => i);
  shuffle(order, pick);
  for (const i of order.slice(0, count))
    clues[Math.floor(i / size)][i % size] =
      solution[Math.floor(i / size)][i % size];
  const puzzle = { level, size, regions, clues };
  return { puzzle, solution };
}

function areas(puzzle) {
  const n = puzzle?.size;
  if (
    !Number.isInteger(puzzle?.level) ||
    !LEVELS[puzzle.level - 1] ||
    LEVELS[puzzle.level - 1].size !== n ||
    !square(puzzle.regions, n, n * n - 1) ||
    !square(puzzle.clues, n, MAX_REGION_SIZE)
  )
    return null;
  const seen = new Uint8Array(n * n),
    sizes = [];
  for (let start = 0; start < n * n; start++) {
    if (seen[start]) continue;
    const id = puzzle.regions[Math.floor(start / n)][start % n];
    if (sizes[id] !== undefined) return null;
    const queue = [start];
    seen[start] = 1;
    for (let head = 0; head < queue.length; head++) {
      const r = Math.floor(queue[head] / n),
        c = queue[head] % n;
      for (const [dy, dx] of orthogonal) {
        const y = r + dy,
          x = c + dx;
        if (y < 0 || y >= n || x < 0 || x >= n) continue;
        const i = y * n + x;
        if (!seen[i] && puzzle.regions[y][x] === id) {
          seen[i] = 1;
          queue.push(i);
        }
      }
    }
    if (queue.length > MAX_REGION_SIZE) return null;
    sizes[id] = queue.length;
  }
  return sizes.includes(undefined) ? null : sizes;
}

function conflicts(grid, regions, sizes) {
  const n = grid.length,
    seen = new Map(),
    duplicates = new Set(),
    collisions = new Set();
  let filled = 0;
  for (let r = 0; r < n; r++)
    for (let c = 0; c < n; c++) {
      const value = grid[r][c];
      if (!value) continue;
      filled++;
      const i = r * n + c;
      if (regions) {
        const key = regions[r][c] * 8 + value;
        if (seen.has(key)) {
          duplicates.add(seen.get(key));
          duplicates.add(i);
        } else seen.set(key, i);
      }
      for (const [dy, dx] of directions) {
        const y = r + dy,
          x = c + dx;
        if (y < 0 || y >= n || x < 0 || x >= n || y < r || (y === r && x <= c))
          continue;
        if (grid[y][x] === value) {
          collisions.add(i);
          collisions.add(y * n + x);
        }
      }
    }
  return { collisions, duplicates, filled, sizes };
}

export function validPuzzle(puzzle) {
  const sizes = areas(puzzle);
  if (!sizes) return false;
  const result = conflicts(puzzle.clues, puzzle.regions, sizes);
  return (
    !result.collisions.size &&
    !result.duplicates.size &&
    puzzle.clues.every((row, r) =>
      row.every((v, c) => !v || v <= sizes[puzzle.regions[r][c]]),
    )
  );
}
export function analyze(puzzle, grid) {
  const sizes = areas(puzzle);
  if (!sizes || !square(grid, puzzle?.size, MAX_REGION_SIZE))
    return {
      solved: false,
      collisions: new Set(),
      duplicates: new Set(),
      filled: 0,
    };
  const { size, clues, regions } = puzzle;
  for (let r = 0; r < size; r++)
    for (let c = 0; c < size; c++) {
      const v = grid[r][c];
      if (v > sizes[regions[r][c]] || (clues[r][c] && clues[r][c] !== v))
        return { ...conflicts(grid, regions, sizes), sizes, solved: false };
    }
  const result = conflicts(grid, regions, sizes);
  return {
    ...result,
    sizes,
    solved:
      result.filled === size * size &&
      !result.duplicates.size &&
      !result.collisions.size,
  };
}
export function verify(puzzle, grid) {
  return analyze(puzzle, grid).solved;
}

function sessionShape(value, count) {
  return (
    !Array.isArray(value) &&
    Number.isSafeInteger(value?.session_id) &&
    value.session_id > 0 &&
    Object.keys(value).length === count
  );
}
export function validSession(session) {
  return (
    sessionShape(session, 5) &&
    validPuzzle(session) &&
    session.clues.flat().some(Boolean) &&
    session.clues.flat().some((v) => !v)
  );
}
export function validState(data) {
  return (
    Object.keys(data ?? {}).length === 1 &&
    (data.session === null || validSession(data.session))
  );
}
function draftShape(marks, n) {
  return (
    Object.keys(marks ?? {}).length === 2 &&
    square(marks.grid, n, MAX_REGION_SIZE) &&
    square(marks.notes, n, 31) &&
    marks.grid.every((row, r) => row.every((v, c) => !v || !marks.notes[r][c]))
  );
}
export function parseDraft(value) {
  if (!sessionShape(value, 2)) return null;
  const n = value.marks?.grid?.length;
  return LEVELS.some((x) => x.size === n) && draftShape(value.marks, n)
    ? { session_id: value.session_id, marks: value.marks }
    : null;
}
export function validMarks(puzzle, marks) {
  const sizes = areas(puzzle);
  if (!sizes || !draftShape(marks, puzzle.size)) return false;
  return marks.notes.every((row, r) =>
    row.every((mask, c) => {
      const limit = sizes[puzzle.regions[r][c]];
      const given = puzzle.clues[r][c];
      const digit = marks.grid[r][c];
      return digit <= limit && (!given || digit === given) && mask < 1 << limit;
    }),
  );
}
export function validReplay(payload) {
  if (!sessionShape(payload, 2)) return false;
  const n = payload.grid?.length;
  if (
    !LEVELS.some((x) => x.size === n) ||
    !square(payload.grid, n, MAX_REGION_SIZE)
  )
    return false;
  return (
    !conflicts(payload.grid).collisions.size &&
    payload.grid.every((row) => row.every((v) => v > 0))
  );
}

const progressCounts = [
  'plays_today',
  'rewards_today',
  'ip_rewards_today',
  'seconds_today',
];
const progressCoins = [
  'earned_today',
  'free_earned_today',
  'ip_free_earned_today',
  'pending_reward',
];
function nonnegative(value) {
  return Number.isFinite(value) && value >= 0 && !Object.is(value, -0);
}
export function validSummary(data) {
  const rule = data?.rule,
    progress = data?.progress;
  return (
    nonnegative(data?.balance) &&
    inRange(data.best_score, LEVELS.length) &&
    inRange(data.free_daily_limit, Number.MAX_SAFE_INTEGER) &&
    inRange(rule?.daily_rewards, Number.MAX_SAFE_INTEGER) &&
    inRange(rule.min_seconds_per_coin, Number.MAX_SAFE_INTEGER) &&
    Array.isArray(rule.tiers) &&
    rule.tiers.length > 0 &&
    rule.tiers.length <= LEVELS.length &&
    Array.from(rule.tiers).every(
      (tier, i, tiers) =>
        inRange(tier?.score, LEVELS.length) &&
        tier.score > 0 &&
        Object.keys(tier).length === 2 &&
        nonnegative(tier.coins) &&
        tier.coins > 0 &&
        (!i ||
          (tier.score > tiers[i - 1].score &&
            tier.coins >= tiers[i - 1].coins)),
    ) &&
    Object.keys(rule).length === 3 &&
    Object.keys(progress ?? {}).length ===
      progressCounts.length + progressCoins.length &&
    progressCounts.every((key) =>
      inRange(progress[key], Number.MAX_SAFE_INTEGER),
    ) &&
    progressCoins.every((key) => nonnegative(progress[key]))
  );
}
export function validInfo(data) {
  const turnstile = data?.play_turnstile;
  return (
    validSummary(data) &&
    Object.keys(data).length === 14 &&
    data.key === 'suguru' &&
    data.kind === 'skill' &&
    data.enabled === true &&
    typeof data.symbol === 'string' &&
    typeof data.game_day === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(data.game_day) &&
    Number.isSafeInteger(data.server_time) &&
    Number.isSafeInteger(data.day_ends_at) &&
    data.day_ends_at > data.server_time &&
    typeof turnstile?.required === 'boolean' &&
    typeof turnstile.site_key === 'string' &&
    Object.keys(turnstile).length === 2 &&
    Array.isArray(data.levels) &&
    data.levels.length === LEVELS.length &&
    LEVELS.every(
      ({ level, size }, i) =>
        data.levels[i]?.level === level &&
        data.levels[i].size === size &&
        Object.keys(data.levels[i]).length === 2,
    )
  );
}
export function validReceipt(data, payload) {
  return (
    validSummary(data) &&
    Object.keys(data).length === 9 &&
    validReplay(payload) &&
    data.session_id === payload.session_id &&
    data.score === LEVELS.find((x) => x.size === payload.grid.length).level &&
    data.best_score >= data.score &&
    nonnegative(data.reward) &&
    ['', 'time', 'daily', 'ip', 'total', 'speed'].includes(data.limited_by)
  );
}
