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

export const LEVELS = [4, 5, 6].map((size, index) => ({
  level: index + 1,
  size,
}));

export function blank(rows, cols = rows) {
  const grid = [];
  for (let i = 0; i < rows; i++) grid.push(Array(cols).fill(0));
  return grid;
}

function isSafeInteger(value) {
  return Number.isSafeInteger(value) && !Object.is(value, -0);
}

// Take the high bits of the same 32-bit LCG as pkg/kropki.
class Random {
  constructor(seed) {
    this.seed = seed;
  }

  next(n) {
    this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0;
    return Math.floor((this.seed * n) / 0x100000000);
  }

  permutation(size) {
    const order = [];
    for (let i = 0; i < size; i++) {
      const j = this.next(i + 1);
      order[i] = order[j];
      order[j] = i;
    }
    return order;
  }

  dot(a, b) {
    if (a + b === 3) return 1 + this.next(2);
    if (Math.abs(a - b) === 1) return 1;
    return a === 2 * b || b === 2 * a ? 2 : 0;
  }
}

// Live sessions provide only public dots, never a seed.
export function generate(level, seed) {
  if (
    !isSafeInteger(level) ||
    level < 1 ||
    level > LEVELS.length ||
    !isSafeInteger(seed) ||
    seed < 0 ||
    seed > 0xffffffff
  )
    return null;
  const size = LEVELS[level - 1].size;
  const solution = blank(size);
  const hDots = blank(size, size - 1);
  const vDots = blank(size - 1, size);
  const rng = new Random(seed);
  for (let attempt = 0; ; attempt++) {
    // Seed zero has a balanced first board at all three sizes.
    if (attempt === 32) rng.seed = 0;
    const rows = rng.permutation(size);
    const cols = rng.permutation(size);
    const digits = rng.permutation(size);
    for (let r = 0; r < size; r++)
      for (let c = 0; c < size; c++)
        solution[r][c] = 1 + digits[(rows[r] + cols[c]) % size];

    const h = [0, 0, 0];
    const v = [0, 0, 0];
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size - 1; c++) {
        hDots[r][c] = rng.dot(solution[r][c], solution[r][c + 1]);
        h[hDots[r][c]]++;
      }
    }
    for (let r = 0; r < size - 1; r++) {
      for (let c = 0; c < size; c++) {
        vDots[r][c] = rng.dot(solution[r][c], solution[r + 1][c]);
        v[vDots[r][c]]++;
      }
    }
    if (
      attempt === 32 ||
      (Math.min(h[0], h[1], h[2], v[0], v[1], v[2]) > 0 &&
        Math.min(h[0] + v[0], h[1] + v[1], h[2] + v[2]) >= size)
    )
      return { puzzle: { level, size, hDots, vDots }, solution };
  }
}

function validMatrix(values, rows, cols, min, max) {
  if (!Array.isArray(values) || values.length !== rows) return false;
  for (const row of values) {
    if (!Array.isArray(row) || row.length !== cols) return false;
    for (const d of row)
      if (!isSafeInteger(d) || d < min || d > max) return false;
  }
  return true;
}

export function validPuzzle(puzzle) {
  const size = puzzle?.size;
  return (
    LEVELS.some((spec) => spec.level === puzzle?.level && spec.size === size) &&
    validMatrix(puzzle.hDots, size, size - 1, 0, 2) &&
    validMatrix(puzzle.vDots, size - 1, size, 0, 2)
  );
}

export function validGrid(grid, size, full = false) {
  return (
    LEVELS.some((spec) => spec.size === size) &&
    validMatrix(grid, size, size, full ? 1 : 0, size)
  );
}

function matches(dot, a, b) {
  const consecutive = Math.abs(a - b) === 1;
  const double = a === b * 2 || b === a * 2;
  if (dot === 1) return consecutive;
  if (dot === 2) return double;
  return dot === 0 && !consecutive && !double;
}

// A replay carries only a Latin square. Verify all its dots when the
// original puzzle is available, and again on the server during settlement.
function latinSquare(grid, size, puzzle) {
  if (!validGrid(grid, size, true)) return false;
  const columns = Array(size).fill(0);
  for (let r = 0; r < size; r++) {
    let seen = 0;
    for (let c = 0; c < size; c++) {
      const value = grid[r][c];
      const bit = 1 << value;
      if ((columns[c] | seen) & bit) return false;
      columns[c] |= bit;
      seen |= bit;
      if (!puzzle) continue;
      if (c && !matches(puzzle.hDots[r][c - 1], grid[r][c - 1], value))
        return false;
      if (r && !matches(puzzle.vDots[r - 1][c], grid[r - 1][c], value))
        return false;
    }
  }
  return true;
}

export function verify(puzzle, grid) {
  return validPuzzle(puzzle) && latinSquare(grid, puzzle.size, puzzle);
}

export function analyze(puzzle, grid) {
  const conflicts = new Set();
  const duplicates = new Set();
  const edges = [];
  let filled = 0;
  if (!validPuzzle(puzzle) || !validGrid(grid, puzzle.size))
    return { solved: false, conflicts, duplicates, filled, edges };
  const n = puzzle.size;
  const edge = (a, b, dot, first, second) => {
    let state = 'pending';
    if (a && b) {
      state = matches(dot, a, b) ? 'satisfied' : 'violated';
      if (state === 'violated') {
        conflicts.add(first);
        conflicts.add(second);
      }
    }
    edges.push({ first, second, dot, state });
  };
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      const i = r * n + c;
      const d = grid[r][c];
      if (c + 1 < n) edge(d, grid[r][c + 1], puzzle.hDots[r][c], i, i + 1);
      if (r + 1 < n) edge(d, grid[r + 1][c], puzzle.vDots[r][c], i, i + n);
      if (!d) continue;
      filled++;
      for (let k = 0; k < n; k++) {
        if ((c !== k && grid[r][k] === d) || (r !== k && grid[k][c] === d)) {
          duplicates.add(i);
          conflicts.add(i);
          break;
        }
      }
    }
  }
  return {
    solved: filled === n * n && verify(puzzle, grid),
    conflicts,
    duplicates,
    filled,
    edges,
  };
}

// A bit per digit keeps a full set of 6×6 pencil marks within the draft limit.
export function blankMarks(size) {
  return { grid: blank(size), notes: blank(size) };
}

export function validMarks(marks, size) {
  return (
    validGrid(marks?.grid, size) &&
    Object.keys(marks).length === 2 &&
    validMatrix(marks.notes, size, size, 0, (1 << size) - 1) &&
    marks.grid.every((row, r) => row.every((d, c) => !d || !marks.notes[r][c]))
  );
}

export function edit(marks, r, c, digit, pencil = false) {
  if (digit && pencil && marks.grid[r][c]) return marks;
  const value = pencil ? 0 : digit;
  const note = pencil && digit ? marks.notes[r][c] ^ (1 << (digit - 1)) : 0;
  if (marks.grid[r][c] === value && marks.notes[r][c] === note) return marks;
  const next = { ...marks };
  if (marks.grid[r][c] !== value) {
    next.grid = marks.grid.slice();
    next.grid[r] = marks.grid[r].slice();
    next.grid[r][c] = value;
  }
  if (marks.notes[r][c] !== note) {
    next.notes = marks.notes.slice();
    next.notes[r] = marks.notes[r].slice();
    next.notes[r][c] = note;
  }
  return next;
}

function hasSessionId(value, fieldCount) {
  return (
    Number.isSafeInteger(value?.session_id) &&
    value.session_id > 0 &&
    !Array.isArray(value) &&
    Object.keys(value).length === fieldCount
  );
}

export function validSession(session) {
  return hasSessionId(session, 5) && validPuzzle(session);
}

export function validReplay(replay) {
  return (
    hasSessionId(replay, 2) && latinSquare(replay.grid, replay.grid?.length)
  );
}

export function parseDraft(value) {
  if (
    !hasSessionId(value, 2) ||
    !validMarks(value.marks, value.marks?.grid?.length)
  )
    return null;
  return { session_id: value.session_id, marks: value.marks };
}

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

function nonnegativeInt(value) {
  return isSafeInteger(value) && value >= 0;
}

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
    nonnegativeInt(data.best_score) &&
    data.best_score <= LEVELS.length &&
    nonnegativeInt(data.free_daily_limit) &&
    nonnegativeInt(rule?.daily_rewards) &&
    nonnegativeInt(rule.min_seconds_per_coin) &&
    Array.isArray(rule.tiers) &&
    rule.tiers.length > 0 &&
    rule.tiers.length <= LEVELS.length &&
    Array.from(rule.tiers).every(
      (tier, index) =>
        isSafeInteger(tier?.score) &&
        tier.score <= LEVELS.length &&
        tier.score > 0 &&
        Object.keys(tier).length === 2 &&
        nonnegative(tier.coins) &&
        tier.coins > 0 &&
        (index === 0 ||
          (tier.score > rule.tiers[index - 1].score &&
            tier.coins >= rule.tiers[index - 1].coins)),
    ) &&
    Object.keys(rule).length === 3 &&
    Object.keys(progress ?? {}).length === progressFields.length &&
    progressFields.every((key) => nonnegative(progress?.[key])) &&
    nonnegativeInt(progress.plays_today) &&
    nonnegativeInt(progress.rewards_today) &&
    nonnegativeInt(progress.ip_rewards_today) &&
    nonnegativeInt(progress.seconds_today)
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
