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
const MAX_REGION_SIZE = 5;
const directions = [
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

function square(grid, n, max) {
  if (!Array.isArray(grid) || grid.length !== n) return false;
  for (const row of grid) {
    if (!Array.isArray(row) || row.length !== n) return false;
    for (const value of row) if (!inRange(value, max)) return false;
  }
  return true;
}

// Same lexicographic permutations, bounded row search and border exchanges
// as pkg/ripple. Only the offline generator needs this small catalogue.
const catalogue = new Map();
function strips(n, minimum) {
  const key = n * 10 + minimum;
  if (catalogue.has(key)) return catalogue.get(key);
  const rows = [],
    values = [];
  function extend(split, c, used) {
    if (c === n) {
      rows.push({ split, values: values.slice() });
      return;
    }
    if (c === split) used = 0;
    const limit = c < split ? split : n - split;
    digits: for (let v = 1; v <= limit; v++) {
      if (used & (1 << v)) continue;
      for (let d = 1; d <= v && d <= c; d++)
        if (values[c - d] === v) continue digits;
      values[c] = v;
      extend(split, c + 1, used | (1 << v));
    }
  }
  for (let k = minimum; k <= MAX_REGION_SIZE; k++) {
    if (n - k !== 0 && n - k < minimum) continue;
    extend(k, 0, 0);
  }
  catalogue.set(key, rows);
  return rows;
}

function stack(n, pick) {
  const rows = [],
    blocked = new Uint8Array(n * n);
  let budget = 24;
  function place(r) {
    if (r === n) return true;
    budget--;
    for (let c = 0; c < n; c++) {
      let mask = 0;
      for (let d = 1; d <= MAX_REGION_SIZE && d <= r; d++) {
        const v = rows[r - d].values[c];
        if (v >= d) mask |= 1 << v;
      }
      blocked[r * n + c] = mask;
    }
    const choices = strips(n, n === 6 && r === 0 ? 1 : 2);
    const start = pick(choices.length);
    next: for (let i = 0; i < choices.length; i++) {
      const row = choices[(start + i) % choices.length];
      for (let c = 0; c < n; c++)
        if (blocked[r * n + c] & (1 << row.values[c])) continue next;
      rows[r] = row;
      if (place(r + 1)) return true;
      if (budget <= 0) return false;
    }
    return false;
  }
  return place(0) ? rows : null;
}

function random(seed) {
  return (limit) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor((seed * limit) / 0x100000000);
  };
}

function permutation(length, pick) {
  const order = new Uint8Array(length);
  for (let i = 0; i < length; i++) {
    const j = pick(i + 1);
    order[i] = order[j];
    order[j] = i;
  }
  return order;
}

// The extra column of the padded grid prevents horizontal wraparound.
function connected(group) {
  const points = group.slice();
  let end = 1;
  for (let i = 0; i < end; i++) {
    for (let j = end; j < points.length; j++) {
      const d = Math.abs(points[i] - points[j]);
      if (d !== 1 && d !== 8) continue;
      const next = points[j];
      points[j] = points[end];
      points[end++] = next;
    }
  }
  return end === points.length;
}

function grow(rows, pick) {
  const n = rows.length,
    groups = Array.from({ length: 2 * n }, () => []),
    owner = new Uint8Array(64);
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      const id = 2 * r + Number(c >= rows[r].split);
      const i = r * 8 + c;
      owner[i] = id;
      groups[id][rows[r].values[c] - 1] = i;
    }
  }
  for (const edge of permutation(n * (n - 1), pick)) {
    const i = Math.floor(edge / n) * 8 + (edge % n);
    const x = owner[i],
      y = owner[i + 8];
    if (x === y) continue;
    const k = Math.min(groups[x].length, groups[y].length);
    let limit = (1 << k) - 1;
    if (groups[x].length === groups[y].length) limit >>= 1;
    const start = pick(limit);
    for (let j = 0; j < Math.min(limit, 5); j++) {
      const mask = 1 + ((start + j) % limit);
      const a = groups[x].slice(),
        b = groups[y].slice();
      for (let v = 0; v < k; v++) {
        if (mask & (1 << v)) {
          a[v] = groups[y][v];
          b[v] = groups[x][v];
        }
      }
      if (!connected(a) || !connected(b)) continue;
      groups[x] = a;
      groups[y] = b;
      for (let v = 0; v < k; v++) {
        owner[a[v]] = x;
        owner[b[v]] = y;
      }
      break;
    }
  }
  return owner;
}

export function generate(level, seed) {
  if (
    !Number.isInteger(level) ||
    !LEVELS[level - 1] ||
    !inRange(seed, 0xffffffff)
  )
    return null;
  const size = LEVELS[level - 1].size,
    pick = random(seed);
  let rows;
  for (let i = 0; i < 4 && !rows; i++) rows = stack(size, pick);
  rows ??= stack(size, random(10));
  const owner = grow(rows, pick);
  const mode = pick(8),
    ids = new Map(),
    left = new Uint8Array(2 * size);
  const regions = blank(size),
    clues = blank(size),
    solution = blank(size);
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      let y = mode & 1 ? size - 1 - r : r,
        x = mode & 2 ? size - 1 - c : c;
      if (mode & 4) [y, x] = [x, y];
      const key = owner[y * 8 + x];
      if (!ids.has(key)) ids.set(key, ids.size);
      const id = ids.get(key);
      regions[r][c] = id;
      left[id]++;
      solution[r][c] = rows[y].values[x];
    }
  }
  // Reserve enough clues to leave one blank in the closest region.
  let starter = 0;
  for (let id = 0; id < ids.size; id++)
    if (left[id] < left[starter]) starter = id;
  let remaining = 2 * size - 1;
  const order = permutation(size * size, pick);
  for (const i of order) {
    const r = Math.floor(i / size),
      c = i % size,
      id = regions[r][c];
    if (left[id] === 1 || (remaining === left[starter] - 1 && id !== starter))
      continue;
    left[id]--;
    if (left[id] < left[starter]) starter = id;
    clues[r][c] = solution[r][c];
    if (--remaining === 0) break;
  }
  return { puzzle: { level, size, regions, clues }, solution };
}

// Check the public partition independently of the generator. A second
// component with the same label, or a missing label, is invalid.
function areas(puzzle) {
  const n = puzzle?.size;
  if (
    !Number.isInteger(puzzle?.level) ||
    !n ||
    LEVELS[puzzle.level - 1]?.size !== n ||
    !square(puzzle.regions, n, n * n - 1) ||
    !square(puzzle.clues, n, MAX_REGION_SIZE)
  )
    return null;
  const seen = new Uint8Array(n * n),
    sizes = [];
  for (let start = 0; start < n * n; start++) {
    if (seen[start]) continue;
    const id = puzzle.regions[Math.floor(start / n)][start % n];
    if (sizes[id]) return null;
    const queue = [start];
    seen[start] = 1;
    for (let i = 0; i < queue.length; i++) {
      const r = Math.floor(queue[i] / n),
        c = queue[i] % n;
      for (const [dy, dx] of directions) {
        const y = r + dy,
          x = c + dx,
          j = y * n + x;
        if (!seen[j] && puzzle.regions[y]?.[x] === id) {
          seen[j] = 1;
          queue.push(j);
        }
      }
    }
    if (queue.length > MAX_REGION_SIZE) return null;
    sizes[id] = queue.length;
  }
  return sizes.includes(undefined) ? null : sizes;
}

// Mark both endpoints of every offending pair, plus the cells between
// them. Test through walls and past intervening digits, in both axes.
function conflicts(grid, regions) {
  const n = grid.length,
    seen = new Map();
  const ripples = new Set(),
    blocked = new Set(),
    duplicates = new Set();
  let filled = 0;
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      const v = grid[r][c];
      if (!v) continue;
      filled++;
      const i = r * n + c;
      if (regions) {
        const key = regions[r][c] * MAX_REGION_SIZE + v;
        if (seen.has(key)) duplicates.add(seen.get(key)).add(i);
        else seen.set(key, i);
      }
      for (let d = 1; d <= v; d++) {
        if (grid[r][c - d] === v) {
          ripples.add(i - d).add(i);
          for (let j = 1; j < d; j++) blocked.add(i - j);
        }
        if (grid[r - d]?.[c] === v) {
          ripples.add(i - d * n).add(i);
          for (let j = 1; j < d; j++) blocked.add(i - j * n);
        }
      }
    }
  }
  return { ripples, blocked, duplicates, filled };
}

export function validPuzzle(puzzle) {
  const sizes = areas(puzzle);
  if (!sizes) return false;
  const { clues, regions } = puzzle;
  const { ripples, duplicates } = conflicts(clues, regions);
  return (
    !ripples.size &&
    !duplicates.size &&
    clues.every((row, r) => row.every((v, c) => v <= sizes[regions[r][c]]))
  );
}

export function analyze(puzzle, grid) {
  const sizes = areas(puzzle);
  if (!sizes || !square(grid, puzzle.size, MAX_REGION_SIZE))
    return { solved: false };
  const { size, clues, regions } = puzzle;
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      const v = grid[r][c];
      if (v > sizes[regions[r][c]] || (clues[r][c] && clues[r][c] !== v))
        return { solved: false };
    }
  }
  const result = conflicts(grid, regions);
  return {
    ...result,
    sizes,
    solved:
      result.filled === size * size &&
      !result.duplicates.size &&
      !result.ripples.size,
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
  if (!sessionShape(session, 5) || !validPuzzle(session)) return false;
  const clues = session.clues.flat();
  return clues.some(Boolean) && clues.includes(0);
}

export function validState(data) {
  return (
    Object.keys(data ?? {}).length === 1 &&
    (data.session === null || validSession(data.session))
  );
}

// Notes are five bits per cell. Never accept notes over a digit or
// rehydrate an editable value over an immutable clue.
function draftShape(marks, n) {
  return (
    Object.keys(marks ?? {}).length === 2 &&
    square(marks.grid, n, 5) &&
    square(marks.notes, n, 31) &&
    marks.grid.every((row, r) => row.every((v, c) => !v || !marks.notes[r][c]))
  );
}

export function parseDraft(value) {
  if (!sessionShape(value, 2)) return null;
  const { session_id, marks } = value,
    n = marks?.grid?.length;
  return LEVELS.some((spec) => spec.size === n) && draftShape(marks, n)
    ? { session_id, marks }
    : null;
}

export function validMarks(puzzle, marks) {
  if (!draftShape(marks, puzzle.size)) return false;
  const { sizes } = analyze(puzzle, marks.grid);
  return (
    !!sizes &&
    marks.notes.every((row, r) =>
      row.every((mask, c) => mask < 1 << sizes[puzzle.regions[r][c]]),
    )
  );
}

export function validReplay(payload) {
  if (!sessionShape(payload, 2)) return false;
  const grid = payload.grid,
    n = grid?.length;
  if (
    !LEVELS.some((spec) => spec.size === n) ||
    !square(grid, n, MAX_REGION_SIZE)
  )
    return false;
  const { filled, ripples } = conflicts(grid);
  if (filled !== n * n || ripples.size) return false;
  // Without the partition we can still require at least as many occurrences
  // of v as of v+1. The server checks the actual clues and regions.
  const counts = [0, 0, 0, 0, 0];
  for (const row of grid) for (const v of row) counts[v - 1]++;
  return counts.every((count, i) => !i || count <= counts[i - 1]);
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
    data.key === 'ripple' &&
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
