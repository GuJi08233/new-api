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

export const LEVELS = [5, 6, 7].map((size, i) => ({ level: i + 1, size }));
export const LETTERS = 'ABCDE';
// In a draft 0 means undecided. Only a confirmed cross becomes a wire zero.
export const CROSS = -1;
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
  return inRange(user?.id, Number.MAX_SAFE_INTEGER, 1) ? user.id : null;
}

class Random {
  constructor(seed) {
    this.seed = seed;
  }

  index(limit) {
    this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0;
    return Math.floor((this.seed * limit) / 0x100000000);
  }

  permutation(n) {
    const order = Array(n);
    for (let i = 0; i < n; i++) {
      const j = this.index(i + 1);
      order[i] = order[j];
      order[j] = i;
    }
    return order;
  }

  // Opposite sides never hide both clues of the same line.
  thin(a, b) {
    const n = a.length;
    const order = this.permutation(n);
    if (n === 6 && this.index(2)) [a, b] = [b, a];
    for (let i = 0; i < n - 3; i++) {
      (i % 2 ? b : a)[order[i]] = 0;
    }
  }
}

// Offline parity with pkg/easyasabc. Live games never receive a seed.
export function generate(level, seed) {
  if (!inRange(level, 3, 1) || !inRange(seed, 0xffffffff)) return null;
  const size = LEVELS[level - 1].size;
  const rng = new Random(seed);
  const rows = rng.permutation(size);
  const cols = rng.permutation(size);
  const symbols = rng.permutation(size);
  const solution = blank(size);
  const top = Array(size).fill(0),
    bottom = Array(size).fill(0);
  const left = Array(size).fill(0),
    right = Array(size).fill(0);
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      const d = 1 + symbols[(rows[r] + cols[c]) % size];
      if (d > size - 2) continue;
      solution[r][c] = d;
      top[c] ||= d;
      left[r] ||= d;
      bottom[c] = right[r] = d;
    }
  }
  rng.thin(top, bottom);
  rng.thin(right, left);
  return { puzzle: { level, size, top, bottom, left, right }, solution };
}

function vector(values, n, min = 0) {
  if (!Array.isArray(values) || values.length !== n) return false;
  for (const v of values) if (!inRange(v, n - 2, min)) return false;
  return true;
}

function square(values, n, min = 0) {
  if (!Array.isArray(values) || values.length !== n) return false;
  for (const row of values) if (!vector(row, n, min)) return false;
  return true;
}

export function validPuzzle(puzzle) {
  const n = puzzle?.size;
  if (
    !LEVELS.some((spec) => spec.level === puzzle?.level && spec.size === n) ||
    ![puzzle.top, puzzle.bottom, puzzle.left, puzzle.right].every((side) =>
      vector(side, n),
    )
  )
    return false;
  if (!Object.hasOwn(puzzle, 'givens')) return true;
  if (!square(puzzle.givens, n)) return false;
  const columns = Array(n).fill(0);
  for (const row of puzzle.givens) {
    let seen = 0;
    for (let c = 0; c < n; c++) {
      if (!row[c]) continue;
      const bit = 1 << row[c];
      if ((columns[c] | seen) & bit) return false;
      columns[c] |= bit;
      seen |= bit;
    }
  }
  return true;
}

function matches(line, near, far) {
  let seen = 0,
    first = 0,
    last = 0,
    blanks = 0;
  for (const d of line) {
    if (!d) {
      blanks++;
      continue;
    }
    if (seen & (1 << d)) return false;
    seen |= 1 << d;
    first ||= d;
    last = d;
  }
  // K distinct letters in range and two blanks exhaust the alphabet.
  return blanks === 2 && (!near || near === first) && (!far || far === last);
}

function completeGrid(grid, n, puzzle) {
  if (!square(grid, n)) return false;
  for (let i = 0; i < n; i++) {
    if (
      !matches(grid[i], puzzle?.left[i], puzzle?.right[i]) ||
      !matches(
        grid.map((row) => row[i]),
        puzzle?.top[i],
        puzzle?.bottom[i],
      )
    )
      return false;
  }
  return true;
}

function preservesGivens(puzzle, grid) {
  return (
    !puzzle.givens ||
    puzzle.givens.every((row, r) => row.every((v, c) => !v || grid[r][c] === v))
  );
}

export function verify(puzzle, grid) {
  return (
    validPuzzle(puzzle) &&
    completeGrid(grid, puzzle.size, puzzle) &&
    preservesGivens(puzzle, grid)
  );
}

export function validMarks(puzzle, marks) {
  return square(marks, puzzle.size, CROSS) && preservesGivens(puzzle, marks);
}

export function submission(marks) {
  return marks.map((row) => row.map((v) => (v === CROSS ? 0 : v)));
}

// Inspect a partial line from an edge. An undecided square can still hide
// a later letter, so only a confirmed prefix can settle the sight line.
function sight(line, indices, clue, conflicts) {
  if (!clue) return 'hidden';
  const first = line.findIndex((v) => v !== CROSS);
  if (first < 0) return 'conflict';
  if (!line[first]) return 'pending';
  if (line[first] === clue) return 'satisfied';
  conflicts.add(indices[first]);
  return 'conflict';
}

export function analyze(puzzle, marks) {
  const conflicts = new Set();
  const edges = { top: [], bottom: [], left: [], right: [] };
  const result = {
    conflicts,
    edges,
    filled: 0,
    solved: false,
    duplicate: false,
    overflow: false,
    wrongView: false,
  };
  if (!validPuzzle(puzzle) || !validMarks(puzzle, marks)) return result;
  const n = puzzle.size;
  for (let i = 0; i < n; i++) {
    result.filled += marks[i].filter(Boolean).length;
    for (const [near, far] of [
      ['left', 'right'],
      ['top', 'bottom'],
    ]) {
      const vertical = near === 'top';
      const line = vertical ? marks.map((row) => row[i]) : marks[i].slice();
      const indices = line.map((_, j) => (vertical ? j * n + i : i * n + j));
      const blanks = line.filter((v) => v === CROSS).length;
      for (const [j, v] of line.entries()) {
        if (v === CROSS && blanks > 2) {
          result.overflow = true;
          conflicts.add(indices[j]);
        }
        if (v > 0 && line.indexOf(v) !== line.lastIndexOf(v)) {
          result.duplicate = true;
          conflicts.add(indices[j]);
        }
      }
      edges[near][i] = sight(line, indices, puzzle[near][i], conflicts);
      edges[far][i] = sight(
        line.reverse(),
        indices.reverse(),
        puzzle[far][i],
        conflicts,
      );
      if (edges[near][i] === 'conflict' || edges[far][i] === 'conflict')
        result.wrongView = true;
    }
  }
  result.solved = result.filled === n * n && verify(puzzle, submission(marks));
  return result;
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
  return validPuzzle(session) && sessionShape(session, session.givens ? 8 : 7);
}

export function validState(data) {
  return (
    Object.keys(data ?? {}).length === 1 &&
    (data.session === null || validSession(data.session))
  );
}

export function parseDraft(value) {
  const n = value?.marks?.length;
  if (
    !sessionShape(value, 2) ||
    !inRange(n, 7, 5) ||
    !square(value.marks, n, CROSS)
  )
    return null;
  return { session_id: value.session_id, marks: value.marks };
}

export function validReplay(payload) {
  const n = payload?.grid?.length;
  return (
    sessionShape(payload, 2) &&
    inRange(n, 7, 5) &&
    completeGrid(payload.grid, n)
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
    data.key === 'easyasabc' &&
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
