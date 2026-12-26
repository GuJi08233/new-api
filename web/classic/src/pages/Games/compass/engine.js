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
export const DIRECTIONS = ['north', 'south', 'east', 'west'];
const limits = [
  [5, 7],
  [8, 11],
  [11, 15],
];

function unsigned(x) {
  return Number.isSafeInteger(x) && x >= 0 && !Object.is(x, -0);
}

export function validPuzzle(p) {
  const n = p?.size;
  if (
    !SIZES.includes(n) ||
    !Number.isInteger(p.level) ||
    SIZES[p.level - 1] !== n ||
    !Array.isArray(p.compasses)
  )
    return false;
  const [min, max] = limits[p.level - 1];
  if (p.compasses.length < min || p.compasses.length > max) return false;
  const seen = new Set();
  for (const a of p.compasses) {
    if (
      !unsigned(a?.row) ||
      !unsigned(a.col) ||
      a.row >= n ||
      a.col >= n ||
      Object.keys(a).length !== 6
    )
      return false;
    const cell = a.row * n + a.col;
    if (seen.has(cell)) return false;
    seen.add(cell);
    const bounds = [a.row, n - 1 - a.row, n - 1 - a.col, a.col];
    if (
      !DIRECTIONS.every(
        (key, i) =>
          a[key] === -1 || (unsigned(a[key]) && a[key] <= bounds[i] * n),
      )
    )
      return false;
  }
  return true;
}

export function validState(data) {
  return (
    !!data &&
    Object.keys(data).length === 1 &&
    (data.session === null || validSession(data.session))
  );
}

export function validSession(p) {
  return (
    validPuzzle(p) &&
    unsigned(p.session_id) &&
    p.session_id > 0 &&
    Object.keys(p).length === 4
  );
}

function validGrid(grid, n, k, partial) {
  if (!Array.isArray(grid) || grid.length !== n) return false;
  for (const row of grid) {
    if (!Array.isArray(row) || row.length !== n) return false;
    for (const id of row) {
      if (partial && id === -1) continue;
      if (!unsigned(id) || id >= k) return false;
    }
  }
  return true;
}

export function validMarks(p, grid) {
  return (
    validGrid(grid, p.size, p.compasses.length, true) &&
    p.compasses.every(({ row, col }, id) => grid[row][col] === id)
  );
}

export function emptyGrid(p) {
  const grid = Array.from({ length: p.size }, () => Array(p.size).fill(-1));
  p.compasses.forEach(({ row, col }, id) => {
    grid[row][col] = id;
  });
  return grid;
}

// Keep the initial elbow, frontier order and random draws in sync with Go.
function grow(n, k, pick, grid) {
  const half = n / 2;
  const tiles = Array.from({ length: half * half }, (_, i) => i);
  const regions = [];
  grid.fill(-1);
  for (let id = 0; id < k; id++) {
    const index = pick(tiles.length);
    const tile = tiles[index];
    tiles[index] = tiles[tiles.length - 1];
    tiles.pop();
    const top = 2 * Math.floor(tile / half) * n + 2 * (tile % half);
    const corner = pick(4);
    const cells = [];
    for (const pos of [corner, corner ^ 1, corner ^ 2]) {
      const cell = top + (pos >> 1) * n + (pos & 1);
      cells.push(cell);
      grid[cell] = id;
    }
    regions.push(cells);
  }
  const frontier = [];
  const expose = (cell, id) => {
    // Pack a cell and a four-bit owner in each frontier entry.
    if (grid[cell - n] === -1) frontier.push((cell - n) * 16 + id);
    if (grid[cell + n] === -1) frontier.push((cell + n) * 16 + id);
    if (cell % n && grid[cell - 1] === -1) frontier.push((cell - 1) * 16 + id);
    if (cell % n !== n - 1 && grid[cell + 1] === -1)
      frontier.push((cell + 1) * 16 + id);
  };
  for (let i = 0; i < grid.length; i++) if (grid[i] >= 0) expose(i, grid[i]);
  while (frontier.length) {
    const i = pick(frontier.length);
    const edge = frontier[i];
    frontier[i] = frontier[frontier.length - 1];
    frontier.pop();
    const cell = edge >> 4,
      id = edge & 15;
    if (grid[cell] !== -1) continue;
    grid[cell] = id;
    regions[id].push(cell);
    expose(cell, id);
  }
  return regions.map((cells) => {
    let top = n,
      left = n,
      bottom = 0,
      right = 0;
    for (const cell of cells) {
      const r = Math.floor(cell / n),
        c = cell % n;
      top = Math.min(top, r);
      bottom = Math.max(bottom, r);
      left = Math.min(left, c);
      right = Math.max(right, c);
    }
    return { cells, top, bottom, left, right };
  });
}

function clue({ cells, top, bottom, left, right }, n, rank, k, pick) {
  const offset = pick(cells.length);
  let best = -1,
    anchor = 0;
  for (let j = 0; j < cells.length; j++) {
    const cell = cells[(j + offset) % cells.length];
    const r = Math.floor(cell / n),
      c = cell % n;
    const score =
      rank === 0 && r === top
        ? 3
        : Number(r > top && r < bottom) + Number(c > left && c < right);
    if (score > best) {
      best = score;
      anchor = cell;
    }
  }
  const row = Math.floor(anchor / n),
    col = anchor % n;
  const counts = [0, 0, 0, 0];
  for (const cell of cells) {
    const y = Math.floor(cell / n),
      x = cell % n;
    if (y < row) counts[0]++;
    if (y > row) counts[1]++;
    if (x > col) counts[2]++;
    if (x < col) counts[3]++;
  }
  const quarter = Math.floor(k / 4);
  const hidden = rank < quarter ? 0 : rank >= k - quarter ? 2 : 1;
  for (let h = 0; h < hidden; h++) {
    const start = pick(4);
    let hide = -1;
    for (let j = 0; j < 4; j++) {
      const i = (start + j) % 4;
      if (counts[i] === 0) {
        hide = i;
        break;
      }
      if (hide < 0 && counts[i] > 0) hide = i;
    }
    counts[hide] = -1;
  }
  const [north, south, east, west] = counts;
  return { row, col, north, south, east, west };
}

export function generate(level, seed) {
  if (!Number.isInteger(level)) return null;
  const size = SIZES[level - 1];
  if (!size || !unsigned(seed) || seed >= 2 ** 32) return null;
  const pick = (n) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor((seed * n) / 2 ** 32);
  };
  pick(1);
  const [min, max] = limits[level - 1];
  const k = min + pick(max - min + 1);
  const grid = Array(size * size);
  let regions;
  for (let attempt = 0; attempt < 32; attempt++) {
    regions = grow(size, k, pick, grid);
    const irregular = regions.filter(
      ({ cells, top, bottom, left, right }) =>
        (bottom - top + 1) * (right - left + 1) > cells.length,
    );
    if (irregular.length * 2 >= k) break;
  }
  const offset = pick(k);
  const compasses = regions.map((region, i) =>
    clue(region, size, (offset + i) % k, k, pick),
  );
  const solution = Array.from({ length: size }, (_, i) =>
    grid.slice(i * size, (i + 1) * size),
  );
  return { puzzle: { level, size, compasses }, solution };
}

// A second flood for the same ID means the territory has an island.
// This also checks saved submissions before the board is available.
function disconnectedRegions(grid) {
  const n = grid.length;
  const seen = new Uint8Array(n * n);
  const visited = new Set();
  const split = new Set();
  const queue = [];
  for (let start = 0; start < n * n; start++) {
    if (seen[start]) continue;
    const id = grid[Math.floor(start / n)][start % n];
    if (id === -1) continue;
    if (visited.has(id)) split.add(id);
    visited.add(id);
    queue.length = 0;
    queue.push(start);
    seen[start] = 1;
    for (let i = 0; i < queue.length; i++) {
      const cell = queue[i],
        c = cell % n;
      for (const next of [cell - n, cell + n, cell - 1, cell + 1]) {
        if (
          next < 0 ||
          next >= n * n ||
          seen[next] ||
          Math.abs((next % n) - c) > 1 ||
          grid[Math.floor(next / n)][next % n] !== id
        )
          continue;
        seen[next] = 1;
        queue.push(next);
      }
    }
  }
  return split;
}

// Count both axes for every painted cell, including islands.
export function analyze(p, grid) {
  const n = p.size;
  const regions = p.compasses.map(() => ({
    north: 0,
    south: 0,
    east: 0,
    west: 0,
    area: 0,
  }));
  let filled = 0,
    satisfied = 0;
  for (let r = 0; r < n; r++)
    for (let c = 0; c < n; c++) {
      const id = grid[r][c];
      if (id === -1) continue;
      const a = p.compasses[id],
        region = regions[id];
      filled++;
      region.area++;
      if (r < a.row) region.north++;
      if (r > a.row) region.south++;
      if (c > a.col) region.east++;
      if (c < a.col) region.west++;
    }
  const split = disconnectedRegions(grid);
  for (const [id, a] of p.compasses.entries()) {
    const region = regions[id];
    region.split = split.has(id);
    region.excess = DIRECTIONS.some(
      (key) => a[key] >= 0 && region[key] > a[key],
    );
    region.complete =
      !region.split &&
      DIRECTIONS.every((key) => a[key] < 0 || a[key] === region[key]);
    if (region.complete) satisfied++;
  }
  return {
    regions,
    filled,
    satisfied,
    solved: filled === n * n && satisfied === regions.length,
  };
}

export function verify(p, grid) {
  return validPuzzle(p) && validMarks(p, grid) && analyze(p, grid).solved;
}
const inRange = (v, max) => unsigned(v) && v <= max;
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
  return (
    Number.isFinite(value) &&
    value <= Number.MAX_SAFE_INTEGER &&
    value >= 0 &&
    !Object.is(value, -0)
  );
}

// These values feed both the sidebar and the result text. A partial response
// must not replace good data or consume a pending replay.
export function validRewardView(data) {
  const rule = data?.rule;
  const progress = data?.progress;
  return (
    nonnegative(data?.balance) &&
    inRange(data.best_score, SIZES.length) &&
    inRange(data.free_daily_limit, Number.MAX_SAFE_INTEGER) &&
    inRange(rule?.daily_rewards, Number.MAX_SAFE_INTEGER) &&
    inRange(rule.min_seconds_per_coin, Number.MAX_SAFE_INTEGER) &&
    Array.isArray(rule.tiers) &&
    rule.tiers.length > 0 &&
    rule.tiers.length <= SIZES.length &&
    Array.from(rule.tiers).every(
      (tier, index, tiers) =>
        inRange(tier?.score, SIZES.length) &&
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
    validRewardView(data) &&
    Object.keys(data).length === 14 &&
    data.key === 'compass' &&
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
    data.levels.length === SIZES.length &&
    SIZES.every((size, i) => {
      const spec = data.levels[i];
      return (
        spec?.level === i + 1 &&
        spec.size === size &&
        Object.keys(spec).length === 2
      );
    })
  );
}

export function validReplay(payload) {
  const grid = payload?.grid;
  const index = SIZES.indexOf(grid?.length);
  if (
    !unsigned(payload?.session_id) ||
    !payload.session_id ||
    Object.keys(payload).length !== 2 ||
    index < 0
  )
    return false;
  const [min, max] = limits[index];
  if (!validGrid(grid, SIZES[index], max, false)) return false;
  const ids = new Set(grid.flat());
  return (
    ids.size >= min &&
    Math.max(...ids) === ids.size - 1 &&
    disconnectedRegions(grid).size === 0
  );
}

export function validReceipt(data, payload) {
  return (
    validRewardView(data) &&
    Object.keys(data).length === 9 &&
    validReplay(payload) &&
    data.session_id === payload.session_id &&
    data.score === SIZES.indexOf(payload.grid.length) + 1 &&
    data.best_score >= data.score &&
    nonnegative(data.reward) &&
    ['', 'time', 'daily', 'ip', 'total', 'speed'].includes(data.limited_by)
  );
}
