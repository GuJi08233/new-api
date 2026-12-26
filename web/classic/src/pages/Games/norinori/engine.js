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
const MAX_REGION_SIZE = 7;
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

// Clockwise perimeters. Cutting two non-touching dominoes out of a ring
// leaves two arcs, each with one square of each domino at its ends.
function grow(n, pick) {
  const cells = n * n;
  const order = new Uint8Array(cells);
  const ink = new Uint8Array(cells),
    blocked = new Uint8Array(cells);
  const owner = new Uint8Array(cells),
    area = new Uint8Array(cells / 2 + 1);
  let count = 0,
    horizontal = 0;
  const claim = (i, id) => {
    owner[i] = id;
    area[id]++;
  };
  const domino = (a, z) => {
    if (Math.floor(a / n) === Math.floor(z / n)) horizontal++;
    for (const i of [a, z]) {
      ink[i] = blocked[i] = 1;
      if (i >= n) blocked[i - n] = 1;
      if (i + n < cells) blocked[i + n] = 1;
      if (i % n > 0) blocked[i - 1] = 1;
      if (i % n < n - 1) blocked[i + 1] = 1;
    }
  };
  for (let i = 0; i < cells; i++) {
    const j = pick(i + 1);
    order[i] = order[j];
    order[j] = i;
  }
  for (const i of order) {
    if (count >= Math.floor(cells / 9)) break;
    const shape = 1 + pick(3);
    if (
      (i % n) + 2 + (shape % 2) > n ||
      Math.floor(i / n) + 2 + Math.floor(shape / 2) > n
    )
      continue;
    let ring,
      split = 3;
    if (shape === 1) ring = [i + n, i, i + 1, i + 2, i + 2 + n, i + 1 + n];
    else if (shape === 2)
      ring = [i, i + 1, i + 1 + n, i + 1 + 2 * n, i + 2 * n, i + n];
    else {
      const path = [
        i,
        i + 1,
        i + 2,
        i + 2 + n,
        i + 2 + 2 * n,
        i + 1 + 2 * n,
        i + 2 * n,
        i + n,
      ];
      split = 3 + pick(3);
      const start = pick(8);
      ring = path.slice(start).concat(path.slice(0, start));
    }
    if (ring.some((cell) => owner[cell])) continue;
    const a = ring[0],
      z = ring[1],
      c = ring[split],
      d = ring[split + 1];
    if (blocked[a] || blocked[z] || blocked[c] || blocked[d]) continue;
    domino(a, z);
    domino(c, d);
    for (let k = 0; k < ring.length; k++)
      claim(ring[k], count + (k > 0 && k <= split ? 2 : 1));
    count += 2;
  }
  const crossed = count;
  for (const i of order) {
    if (blocked[i] || owner[i]) continue;
    const right = i % n < n - 1 && !blocked[i + 1] && !owner[i + 1];
    const down = i + n < cells && !blocked[i + n] && !owner[i + n];
    if (!right && !down) continue;
    const j = down && (!right || pick(2) === 1) ? i + n : i + 1;
    domino(i, j);
    count++;
    claim(i, count);
    claim(j, count);
  }
  if (
    !horizontal ||
    horizontal === count ||
    count * 6 < cells ||
    crossed * 5 < count * 2
  )
    return null;

  // Use the same stable tie order and compact the unclaimed frontier in
  // place, mirroring pkg/norinori. A surrounded pocket triggers a retry.
  let left = cells;
  while (left) {
    let pending = 0;
    for (let k = 0; k < left; k++) {
      const i = order[k];
      if (owner[i]) continue;
      let best = 0;
      for (const j of [i - n, i + n, i - 1, i + 1]) {
        if (
          j < 0 ||
          j >= cells ||
          (j === i - 1 && i % n === 0) ||
          (j === i + 1 && i % n === n - 1)
        )
          continue;
        const id = owner[j];
        if (
          id &&
          area[id] < MAX_REGION_SIZE &&
          (!best || area[id] < area[best])
        )
          best = id;
      }
      if (best) claim(i, best);
      else order[pending++] = i;
    }
    if (pending === left) return null;
    left = pending;
  }
  return { ink, owner };
}

export function generate(level, seed) {
  if (
    !Number.isInteger(level) ||
    !LEVELS[level - 1] ||
    !inRange(seed, 0xffffffff)
  )
    return null;
  const size = LEVELS[level - 1].size;
  const pick = (limit) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor((seed * limit) / 0x100000000);
  };
  for (let attempt = 0; attempt <= 16; attempt++) {
    if (attempt === 16) seed = 0;
    const layout = grow(size, pick);
    if (!layout) continue;
    const ids = new Map();
    const regions = blank(size),
      solution = blank(size);
    for (let i = 0; i < size * size; i++) {
      const r = Math.floor(i / size),
        c = i % size;
      const id = layout.owner[i];
      if (!ids.has(id)) ids.set(id, ids.size);
      regions[r][c] = ids.get(id);
      solution[r][c] = layout.ink[i];
    }
    return { puzzle: { level, size, regions }, solution };
  }
  return null;
}

// BFS uses only the given matrix. Walls do not participate in ink floods.
function flood(grid, first, seen) {
  const n = grid.length,
    queue = [first];
  seen[first] = 1;
  const label = grid[Math.floor(first / n)][first % n];
  for (let k = 0; k < queue.length; k++) {
    const r = Math.floor(queue[k] / n),
      c = queue[k] % n;
    for (const [dy, dx] of directions) {
      const y = r + dy,
        x = c + dx,
        j = y * n + x;
      if (!seen[j] && grid[y]?.[x] === label) {
        seen[j] = 1;
        queue.push(j);
      }
    }
  }
  return queue;
}

export function validPuzzle(puzzle, maxArea = Infinity) {
  const n = puzzle?.size;
  if (
    !Number.isInteger(puzzle?.level) ||
    !n ||
    LEVELS[puzzle.level - 1]?.size !== n ||
    !square(puzzle.regions, n, (n * n) / 2 - 1)
  )
    return false;
  const seen = new Uint8Array(n * n),
    ids = new Set();
  for (let i = 0; i < n * n; i++) {
    if (seen[i]) continue;
    const id = puzzle.regions[Math.floor(i / n)][i % n];
    const area = flood(puzzle.regions, i, seen).length;
    if (ids.has(id) || area < 2 || area > maxArea) return false;
    ids.add(id);
  }
  return Math.max(...ids) + 1 === ids.size;
}

export function validMarks(puzzle, marks) {
  return square(marks, puzzle.size, 2);
}

function dominoes(grid) {
  const n = grid.length,
    seen = new Uint8Array(n * n);
  const singles = new Set(),
    clusters = new Set(),
    partners = new Map();
  for (let i = 0; i < n * n; i++) {
    if (seen[i] || grid[Math.floor(i / n)][i % n] !== 1) continue;
    const group = flood(grid, i, seen);
    if (group.length === 1) singles.add(i);
    else if (group.length === 2) partners.set(i, group[1]).set(group[1], i);
    else for (const cell of group) clusters.add(cell);
  }
  return { singles, clusters, partners };
}

export function analyze(puzzle, marks) {
  if (!validPuzzle(puzzle) || !validMarks(puzzle, marks))
    return { solved: false };
  const { singles, clusters, partners } = dominoes(marks);
  const counts = [];
  puzzle.regions.forEach((row, r) =>
    row.forEach((id, c) => {
      counts[id] = (counts[id] ?? 0) + Number(marks[r][c] === 1);
    }),
  );
  const met = counts.filter((k) => k === 2).length;
  const total = counts.length;
  return {
    counts,
    met,
    total,
    singles,
    clusters,
    partners,
    solved: met === total && !singles.size && !clusters.size,
  };
}

export function verify(puzzle, grid) {
  return square(grid, puzzle?.size, 1) && analyze(puzzle, grid).solved;
}

export function answer(marks) {
  return marks.map((row) => row.map((value) => (value === 1 ? 1 : 0)));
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
  return sessionShape(session, 4) && validPuzzle(session, MAX_REGION_SIZE);
}

export function validState(data) {
  return (
    Object.keys(data ?? {}).length === 1 &&
    (data.session === null || validSession(data.session))
  );
}

export function parseDraft(value) {
  if (!sessionShape(value, 2) || !Array.isArray(value.marks)) return null;
  const size = value.marks.length;
  return LEVELS.some((spec) => spec.size === size) &&
    square(value.marks, size, 2)
    ? { session_id: value.session_id, marks: value.marks }
    : null;
}

export function validReplay(payload) {
  if (!sessionShape(payload, 2) || !Array.isArray(payload.grid)) return false;
  const n = payload.grid.length;
  if (!LEVELS.some((spec) => spec.size === n) || !square(payload.grid, n, 1))
    return false;
  const { singles, clusters, partners } = dominoes(payload.grid);
  // The replay has no partition. Each domino accounts for one region,
  // so the issued area limit gives a lower bound before the server checks it.
  return (
    partners.size * MAX_REGION_SIZE >= 2 * n * n &&
    !singles.size &&
    !clusters.size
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
    data.key === 'norinori' &&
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
