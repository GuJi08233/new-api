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
export const LEVELS = SIZES.map((size, i) => ({ level: i + 1, size }));
export const LETTERS = 'IOTLS';
export function blank(n) {
  const grid = Array(n);
  for (let i = 0; i < n; i++) grid[i] = Array(n).fill(0);
  return grid;
}

function inRange(value, max, min = 0) {
  return (
    Number.isSafeInteger(value) &&
    !Object.is(value, -0) &&
    value >= min &&
    value <= max
  );
}

// useSyncExternalStore compares successive snapshots by identity. Never
// return a newly parsed object from a malformed account record.
export function accountId(user) {
  if (!user || typeof user !== 'object' || Array.isArray(user)) return null;
  return inRange(user.id, Number.MAX_SAFE_INTEGER, 1) ? user.id : null;
}

class Random {
  constructor(seed) {
    this.seed = seed;
  }

  index(limit) {
    this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0;
    return Math.floor((this.seed * limit) / 0x100000000);
  }
}

// [letter, four offsets from the first uncovered cell] on a padded board.
// The order, search budgets and RNG calls match pkg/tetrominous.
const stride = 12;
const orientations = [
  [1, 0, 1, 2, 3],
  [1, 0, 12, 24, 36],
  [2, 0, 1, 12, 13],
  [3, 0, 1, 2, 13],
  [3, 0, 11, 12, 13],
  [3, 0, 12, 13, 24],
  [3, 0, 11, 12, 24],
  [4, 0, 1, 2, 12],
  [4, 0, 1, 2, 14],
  [4, 0, 12, 13, 14],
  [4, 0, 10, 11, 12],
  [4, 0, 1, 12, 24],
  [4, 0, 1, 13, 25],
  [4, 0, 12, 24, 25],
  [4, 0, 12, 23, 24],
  [5, 0, 1, 11, 12],
  [5, 0, 1, 13, 14],
  [5, 0, 12, 13, 25],
  [5, 0, 11, 12, 23],
];
const shortPaths = [
  [
    3, 6, 26, 38, 70, 80, 88, 90, 99, 106, 107, 110, 112, 117, 132, 135, 138,
    139, 142, 146, 149, 152, 153, 158, 160, 164, 168, 181, 187, 200, 204, 206,
  ],
  [
    16, 31, 47, 59, 78, 98, 101, 102, 113, 130, 159, 172, 199, 205, 251, 336,
    366, 369, 391, 417, 420, 448, 519, 525, 561, 600, 603, 619, 645, 665, 674,
    685,
  ],
  [
    136, 171, 444, 505, 606, 695, 794, 1152, 1179, 1707, 1946, 3014, 3409, 3722,
    3830, 3831, 4114, 5296, 5476, 6874, 7416, 7634, 7834, 8007, 8583, 8811,
    9408, 9464, 9977, 11188, 11443, 11894,
  ],
];

function cover(board, pieces, rng, first, remaining, used) {
  if (!remaining)
    return LETTERS.split('').filter((_, i) => used & (2 << i)).length >= 4;
  while (board[first]) first++;
  rng.budget--;
  let i = rng.index(19);
  const step = 1 + rng.index(18);
  candidates: for (let attempt = 0; attempt < 19 && rng.budget > 0; attempt++) {
    const p = orientations[i];
    i = (i + step) % 19;
    const v = p[0];
    for (let k = 1; k <= 4; k++) {
      const j = first + p[k];
      if (
        board[j] ||
        board[j - 1] === v ||
        board[j + 1] === v ||
        board[j - stride] === v ||
        board[j + stride] === v
      )
        continue candidates;
    }
    for (let k = 1; k <= 4; k++) board[first + p[k]] = v;
    if (cover(board, pieces, rng, first + 1, remaining - 1, used | (1 << v))) {
      pieces.push([first, p]);
      return true;
    }
    for (let k = 1; k <= 4; k++) board[first + p[k]] = 0;
  }
  return false;
}

// Offline deterministic generation. The live page receives public clues only.
export function generate(level, seed) {
  if (!inRange(level, 3, 1) || !inRange(seed, 0xffffffff)) return null;
  const size = SIZES[level - 1],
    count = (size * size) / 4;
  const board = new Int8Array(stride * 14).fill(-1);
  for (let r = 1; r <= size; r++)
    board.fill(0, r * stride + 1, r * stride + 1 + size);
  const pieces = [];
  const rng = new Random(seed);
  rng.budget = 96;
  if (!cover(board, pieces, rng, stride + 1, count, 0)) {
    const fallback = new Random(shortPaths[level - 1][rng.index(32)]);
    fallback.budget = count + 15;
    if (!cover(board, pieces, fallback, stride + 1, count, 0))
      throw new Error('Invalid short path');
  }
  const clues = blank(size),
    solution = blank(size);
  const symmetry = rng.index(8);
  let extra = [16, 25, 33][level - 1] - count;
  for (let i = 0; i < count; i++) {
    const [first, p] = pieces[i];
    const a = rng.index(4);
    let b = -1;
    if (rng.index(count - i) < extra) {
      extra--;
      b = (a + 1 + rng.index(3)) % 4;
    }
    for (let k = 0; k < 4; k++) {
      const j = first + p[k + 1];
      let r = Math.floor(j / stride) - 1,
        c = (j % stride) - 1;
      if (symmetry & 1) [r, c] = [c, r];
      if (symmetry & 2) r = size - 1 - r;
      if (symmetry & 4) c = size - 1 - c;
      solution[r][c] = p[0];
      if (k === a || k === b) clues[r][c] = p[0];
    }
  }
  return { puzzle: { level, size, clues }, solution };
}

function square(grid, n, min = 0) {
  if (!Array.isArray(grid) || grid.length !== n) return false;
  for (const row of grid) {
    if (!Array.isArray(row) || row.length !== n) return false;
    for (const v of row) if (!inRange(v, 5, min)) return false;
  }
  return true;
}

export function validPuzzle(p) {
  return (
    inRange(p?.level, 3, 1) &&
    p.size === SIZES[p.level - 1] &&
    square(p.clues, p.size)
  );
}

export function validMarks(p, marks) {
  return (
    validPuzzle(p) &&
    square(marks, p.size) &&
    p.clues.every((row, r) => row.every((v, c) => !v || marks[r][c] === v))
  );
}

// The bounding box of four orthogonally connected cells is 1×4, 2×2
// or 2×3 up to transposition. Normalize before checking the exact mask.
function shape(cells, n) {
  let top = n,
    left = n,
    bottom = 0,
    right = 0;
  for (const i of cells) {
    const r = Math.floor(i / n),
      c = i % n;
    top = Math.min(top, r);
    left = Math.min(left, c);
    bottom = Math.max(bottom, r);
    right = Math.max(right, c);
  }
  const h = bottom - top + 1,
    w = right - left + 1;
  if (h === 1 || w === 1) return 1;
  if (h === 2 && w === 2) return 2;
  let mask = 0;
  for (const i of cells) {
    const r = Math.floor(i / n) - top,
      c = (i % n) - left;
    mask |= 1 << (h > w ? 3 * c + r : 3 * r + c);
  }
  if ([0b111010, 0b010111].includes(mask)) return 3;
  if ([0b111001, 0b111100, 0b001111, 0b100111].includes(mask)) return 4;
  if ([0b011110, 0b110011].includes(mask)) return 5;
  return 0;
}

function neighbors(i, n) {
  return [i - n, i + n, i % n ? i - 1 : -1, i % n === n - 1 ? -1 : i + 1];
}

// Count reachable blanks and matching letters up to four. A single open
// edge into a sealed pocket may still leave the piece short of space.
function hasRoom(cells, values, n, v) {
  const reachable = cells.slice();
  for (const i of reachable) {
    for (const j of neighbors(i, n)) {
      if ((values[j] !== 0 && values[j] !== v) || reachable.includes(j))
        continue;
      reachable.push(j);
      if (reachable.length === 4) return true;
    }
  }
  return false;
}

// One BFS per maximal component drives both live feedback and verification.
function components(grid) {
  const n = grid.length,
    values = grid.flat();
  const seen = new Uint8Array(n * n);
  const conflicts = new Set();
  let filled = 0,
    complete = 0,
    large = false,
    wrong = false,
    trapped = false;
  for (let first = 0; first < n * n; first++) {
    const v = values[first];
    if (!v || seen[first]) continue;
    const cells = [first];
    seen[first] = 1;
    for (let head = 0; head < cells.length; head++) {
      const i = cells[head];
      for (const j of neighbors(i, n)) {
        if (seen[j] || values[j] !== v) continue;
        seen[j] = 1;
        cells.push(j);
      }
    }
    filled += cells.length;
    if (cells.length > 4) large = true;
    else if (cells.length === 4) {
      if (shape(cells, n) === v) {
        complete++;
        continue;
      }
      wrong = true;
    } else if (hasRoom(cells, values, n, v)) continue;
    else trapped = true;
    for (const cell of cells) conflicts.add(cell);
  }
  return {
    filled,
    complete,
    large,
    wrong,
    trapped,
    conflicts,
    solved: complete * 4 === n * n,
  };
}

export function analyze(puzzle, marks) {
  if (!validMarks(puzzle, marks)) return null;
  return components(marks);
}

export function verify(puzzle, grid) {
  return analyze(puzzle, grid)?.solved === true;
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
  return validPuzzle(session) && sessionShape(session, 4);
}

export function validState(data) {
  return (
    Object.keys(data ?? {}).length === 1 &&
    (data.session === null || validSession(data.session))
  );
}

export function parseDraft(value) {
  const n = value?.marks?.length;
  if (!sessionShape(value, 2) || !SIZES.includes(n) || !square(value.marks, n))
    return null;
  return { session_id: value.session_id, marks: value.marks };
}

export function validReplay(payload) {
  const n = payload?.grid?.length;
  return (
    sessionShape(payload, 2) &&
    SIZES.includes(n) &&
    square(payload.grid, n, 1) &&
    components(payload.grid).solved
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

// These values feed both the sidebar and the result text. A partial response
// must not replace good data or consume a pending replay.
export function validSummary(data) {
  const rule = data?.rule;
  const progress = data?.progress;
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
      (tier, index, tiers) =>
        inRange(tier?.score, LEVELS.length) &&
        tier.score > 0 &&
        Object.keys(tier).length === 2 &&
        nonnegative(tier.coins) &&
        tier.coins > 0 &&
        (!index ||
          (tier.score > tiers[index - 1].score &&
            tier.coins >= tiers[index - 1].coins)),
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
    data.key === 'tetrominous' &&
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
    LEVELS.every(({ level, size }, i) => {
      const spec = data.levels[i];
      return (
        spec?.level === level &&
        spec.size === size &&
        Object.keys(spec).length === 2
      );
    })
  );
}

export function validReceipt(data, payload) {
  return (
    validSummary(data) &&
    Object.keys(data).length === 9 &&
    validReplay(payload) &&
    data.session_id === payload.session_id &&
    data.score ===
      LEVELS.find((level) => level.size === payload.grid.length).level &&
    data.best_score >= data.score &&
    nonnegative(data.reward) &&
    ['', 'time', 'daily', 'ip', 'total', 'speed'].includes(data.limited_by)
  );
}
