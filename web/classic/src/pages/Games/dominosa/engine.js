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

export const LEVELS = [3, 4, 5].map((n, i) => ({
  level: i + 1,
  n,
  rows: n + 1,
  cols: n + 2,
}));

export function deck(n) {
  const tiles = [];
  for (let a = 0; a <= n; a++) {
    for (let b = a; b <= n; b++) tiles.push([a, b]);
  }
  return tiles;
}

// Kept in lockstep with pkg/dominosa. Live games only consume server clues.
export function generate(level, seed) {
  const spec = LEVELS[level - 1];
  if (!spec || spec.level !== level || !inRange(seed, 0x100000000))
    throw new RangeError('Invalid Dominosa level or seed');
  const { n, rows: h, cols: w } = spec;
  const pick = (limit) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor((seed * limit) / 0x100000000);
  };
  const mate = Array.from({ length: h * w }, (_, i) =>
    w % 2 === 0 ? i ^ 1 : (Math.floor(i / w) ^ 1) * w + (i % w),
  );
  let horizontal = w % 2 === 0 ? (h * w) / 2 : 0;
  const flip = (a) => {
    const b = a + 1,
      c = a + w,
      d = c + 1;
    if (mate[a] === b && mate[c] === d) {
      [mate[a], mate[b], mate[c], mate[d]] = [c, d, a, b];
      horizontal -= 2;
    } else if (mate[a] === c && mate[b] === d) {
      [mate[a], mate[b], mate[c], mate[d]] = [b, a, d, c];
      horizontal += 2;
    }
  };
  for (let i = 0; i < 32 * h * w; i++) flip(pick(h - 1) * w + pick(w - 1));
  if (horizontal === 0) flip(2 * pick(h / 2) * w + pick(w - 1));
  else if (horizontal === (h * w) / 2) flip(pick(h - 1) * w + 2 * pick(w / 2));

  const tiles = deck(n);
  for (let i = tiles.length - 1; i > 0; i--) {
    const j = pick(i + 1);
    [tiles[i], tiles[j]] = [tiles[j], tiles[i]];
  }
  const grid = Array.from({ length: h }, () => Array(w));
  const solution = [];
  mate.forEach((j, i) => {
    if (j < i) return;
    const r = Math.floor(i / w),
      c = i % w,
      y = Math.floor(j / w),
      x = j % w;
    const tile = tiles[solution.length],
      side = pick(2);
    grid[r][c] = tile[side];
    grid[y][x] = tile[1 - side];
    solution.push([r, c, y, x]);
  });
  return { puzzle: { ...spec, grid }, solution };
}

function inRange(value, limit) {
  return (
    Number.isInteger(value) &&
    value >= 0 &&
    value < limit &&
    !Object.is(value, -0)
  );
}

export function validPuzzle(p) {
  if (!Number.isInteger(p?.level)) return false;
  const spec = LEVELS[p.level - 1];
  if (
    !spec ||
    spec.n !== p.n ||
    spec.rows !== p.rows ||
    spec.cols !== p.cols ||
    !Array.isArray(p.grid) ||
    p.grid.length !== p.rows
  )
    return false;
  const counts = Array(p.n + 1).fill(0);
  for (const row of p.grid) {
    if (!Array.isArray(row) || row.length !== p.cols) return false;
    for (const v of row) {
      if (!inRange(v, p.n + 1)) return false;
      counts[v]++;
    }
  }
  return counts.every((value) => value === p.n + 2);
}

function sessionShape(value, count) {
  return (
    Number.isSafeInteger(value?.session_id) &&
    value.session_id > 0 &&
    Object.keys(value).length === count
  );
}

export function validSession(session) {
  return sessionShape(session, 6) && validPuzzle(session);
}

function matesFor({ rows, cols }, pairs) {
  if (!Array.isArray(pairs) || pairs.length > (rows * cols) / 2) return null;
  const mates = Array(rows * cols).fill(-1);
  for (const edge of pairs) {
    if (!Array.isArray(edge) || edge.length !== 4) return null;
    const [r, c, y, x] = edge;
    if (
      !inRange(r, rows) ||
      !inRange(y, rows) ||
      !inRange(c, cols) ||
      !inRange(x, cols) ||
      Math.abs(r - y) + Math.abs(c - x) !== 1
    )
      return null;
    const a = r * cols + c,
      b = y * cols + x;
    if (mates[a] !== -1 || mates[b] !== -1) return null;
    mates[a] = b;
    mates[b] = a;
  }
  return mates;
}

export function analyze(puzzle, pairs) {
  const mates = validPuzzle(puzzle) && matesFor(puzzle, pairs);
  if (!mates) return { solved: false };
  const counts = new Map();
  const conflicts = new Set();
  const keys = pairs.map(([r, c, y, x]) => {
    const a = puzzle.grid[r][c],
      b = puzzle.grid[y][x];
    const key = Math.min(a, b) + '-' + Math.max(a, b);
    counts.set(key, (counts.get(key) ?? 0) + 1);
    return key;
  });
  pairs.forEach(([r, c, y, x], index) => {
    if (counts.get(keys[index]) > 1) {
      conflicts.add(r * puzzle.cols + c);
      conflicts.add(y * puzzle.cols + x);
    }
  });
  return { mates, counts, conflicts, solved: counts.size === mates.length / 2 };
}

export function verify(puzzle, pairs) {
  return analyze(puzzle, pairs).solved;
}

// A pending submission has no clues. Validate the exact cover locally;
// only the server can check the tile values after the session has closed.
export function replayLevel(payload) {
  return LEVELS.find(
    (spec) => spec.rows * spec.cols === payload?.pairs?.length * 2,
  )?.level;
}

export function validReplay(payload) {
  if (!sessionShape(payload, 2) || !Array.isArray(payload.pairs)) return false;
  const spec = LEVELS[replayLevel(payload) - 1];
  return !!spec && !!matesFor(spec, payload.pairs);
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

function nonnegative(value) {
  return Number.isFinite(value) && value >= 0;
}

// These values feed both the sidebar and the result text. A partial response
// must not replace good data or consume a pending replay.
export function validSummary(data) {
  const rule = data?.rule;
  const progress = data?.progress;
  return (
    nonnegative(data?.balance) &&
    inRange(data.best_score, LEVELS.length + 1) &&
    nonnegative(data.free_daily_limit) &&
    nonnegative(rule?.daily_rewards) &&
    nonnegative(rule.min_seconds_per_coin) &&
    Array.isArray(rule.tiers) &&
    rule.tiers.every(
      (tier) =>
        inRange(tier?.score, LEVELS.length + 1) &&
        tier.score > 0 &&
        nonnegative(tier.coins),
    ) &&
    progressFields.every((key) => nonnegative(progress?.[key]))
  );
}

export function validReceipt(data, payload) {
  return (
    validSummary(data) &&
    Object.keys(data).length === 9 &&
    data.session_id === payload.session_id &&
    data.score === replayLevel(payload) &&
    nonnegative(data.reward) &&
    typeof data.limited_by === 'string'
  );
}

// Two entries per cell, always in board coordinates: right then down.
// 1 joins neighbors, -1 bars the seam, 0 leaves it open.
export function edgeIndex(a, b, cols) {
  const i = Math.min(a, b),
    distance = Math.abs(b - a);
  if (distance === cols) return 2 * i + 1;
  if (distance === 1 && i % cols !== cols - 1) return 2 * i;
  return -1;
}

export function pairsFrom(marks, cols) {
  const pairs = [];
  marks.forEach((mark, k) => {
    if (mark !== 1) return;
    const i = Math.floor(k / 2),
      r = Math.floor(i / cols),
      c = i % cols;
    pairs.push([r, c, r + (k % 2), c + 1 - (k % 2)]);
  });
  return pairs;
}

export function validMarks(marks, { rows, cols }) {
  if (!Array.isArray(marks) || marks.length !== 2 * rows * cols) return false;
  for (const [k, value] of marks.entries()) {
    if (![-1, 0, 1].includes(value) || Object.is(value, -0)) return false;
    const i = Math.floor(k / 2);
    if (value && (k % 2 ? i + cols >= rows * cols : i % cols === cols - 1))
      return false;
  }
  return !!matesFor({ rows, cols }, pairsFrom(marks, cols));
}

export function parseDraft(value) {
  if (
    !sessionShape(value, 2) ||
    !LEVELS.some((spec) => validMarks(value.marks, spec))
  )
    return null;
  return { session_id: value.session_id, marks: value.marks };
}
