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
export const MAX_REGION_SIZE = 6;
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
    for (const v of row) if (!inRange(v, max)) return false;
  }
  return true;
}

// Same ordered neighbors and 32-bit draws as pkg/nanro.
const graphs = new Map(
  LEVELS.map(({ size: n }) => [
    n,
    Array.from({ length: n * n }, (_, i) =>
      [i - n, i + 1, i + n, i - 1].filter(
        (j) => j >= 0 && j < n * n && Math.abs((i % n) - (j % n)) <= 1,
      ),
    ),
  ]),
);
// Record the other three corners for every square incident to a cell.
// This avoids coordinate conversions in the frontier loop.
const corners = new Map(
  LEVELS.map(({ size: n }) => [
    n,
    Array.from({ length: n * n }, (_, i) => {
      const triples = [];
      for (const row of [-n, n])
        for (const col of [-1, 1]) {
          if (
            i + row < 0 ||
            i + row >= n * n ||
            (i % n) + col < 0 ||
            (i % n) + col >= n
          )
            continue;
          triples.push(i + row, i + col, i + row + col);
        }
      return triples;
    }),
  ]),
);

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

// Each accepted frontier cell touches the network and closes no square.
// Each blank is then attached to a neighboring number with room to grow.
function grow(b, n, pick) {
  const { weight, degree, order, region, graph, limit } = b;
  const seen = new Uint8Array(n * n),
    frontier = [pick(n * n)],
    squares = corners.get(n);
  seen[frontier[0]] = 1;
  frontierLoop: while (frontier.length) {
    const index = pick(frontier.length),
      i = frontier[index];
    frontier[index] = frontier[frontier.length - 1];
    frontier.pop();
    const triples = squares[i];
    for (let k = 0; k < triples.length; k += 3) {
      if (
        weight[triples[k]] &&
        weight[triples[k + 1]] &&
        weight[triples[k + 2]]
      )
        continue frontierLoop;
    }
    weight[i] = 1;
    order.push(i);
    const adj = graph[i];
    for (let p = 0; p < adj.length; p++) {
      const j = adj[p];
      if (!seen[j]) {
        seen[j] = 1;
        frontier.push(j);
      } else if (weight[j]) {
        degree[i]++;
        degree[j]++;
      }
    }
  }
  const blanks = [];
  for (let i = 0; i < n * n; i++) if (!weight[i]) blanks.push(i);
  shuffle(blanks, pick);
  shuffle(order, pick);
  for (let k = 0; k < blanks.length; k++) {
    const i = blanks[k],
      adj = graph[i];
    let best = -1,
      min = limit;
    for (let p = 0; p < adj.length; p++) {
      const j = adj[p];
      if (weight[j] && weight[j] < min) {
        best = j;
        min = weight[j];
      }
    }
    if (best < 0) return false;
    region[i] = best;
    weight[best]++;
  }
  return true;
}

// Try connected prefixes from longest to shortest. The prefix's mask
// excludes digits used across its boundary by previously assigned regions.
function partition(b, offset, id) {
  const {
    order,
    degree,
    region,
    digit,
    weight,
    cells,
    forbidden,
    graph,
    limit,
  } = b;
  if (offset === order.length) {
    b.groups = id;
    return true;
  }
  if (!b.budget) return false;
  b.budget--;
  let next = -1,
    min = 5;
  for (let p = 0; p < order.length; p++) {
    const i = order[p];
    if (!digit[i] && degree[i] < min) {
      next = i;
      min = degree[i];
      if (!min) break;
    }
  }
  let k = 0,
    area = 0,
    mask = 0;
  while (next >= 0 && k < 5) {
    cells[offset + k] = next;
    digit[next] = -1;
    region[next] = id;
    area += weight[next];
    const adj = graph[next];
    for (let p = 0; p < adj.length; p++) {
      const j = adj[p];
      if (weight[j]) {
        degree[j]--;
        if (digit[j] > 0) mask |= 1 << digit[j];
      }
    }
    forbidden[offset + k] = mask;
    k++;
    next = -1;
    min = 5;
    for (let q = offset; q < offset + k; q++) {
      const neighbors = graph[cells[q]];
      for (let p = 0; p < neighbors.length; p++) {
        const j = neighbors[p];
        if (
          weight[j] &&
          !digit[j] &&
          degree[j] < min &&
          area + weight[j] <= limit
        ) {
          next = j;
          min = degree[j];
        }
      }
    }
  }
  while (k) {
    if (area >= 2 && !(forbidden[offset + k - 1] & (1 << k))) {
      for (let q = offset; q < offset + k; q++) digit[cells[q]] = k;
      if (partition(b, offset + k, id + 1)) return true;
    }
    const last = cells[offset + --k];
    digit[last] = 0;
    area -= weight[last];
    const adj = graph[last];
    for (let p = 0; p < adj.length; p++) if (weight[adj[p]]) degree[adj[p]]++;
  }
  return false;
}

// Each 3 bridges two bands. Alternating the 2s and 3s prevents both
// equal neighbors across borders and adjacent bridges.
function bands(b, n, pick) {
  b.groups = (n * n) / 4;
  const phase = pick(2);
  for (let r = 0; r < n; r += 2)
    for (let c = 0; c < n; c += 2) {
      const i = r * n + c,
        k = 2 + ((r / 2 + c / 2 + phase) % 2);
      for (const j of [i, i + 1, i + n, i + n + 1])
        b.region[j] = (r / 2) * (n / 2) + c / 2;
      b.digit[i] = b.digit[i + 1] = k;
      if (k === 3) b.digit[i + n + pick(2)] = k;
    }
}

export function generate(level, seed) {
  if (
    !Number.isInteger(level) ||
    !LEVELS[level - 1] ||
    !inRange(seed, 0xffffffff)
  )
    return null;
  const n = LEVELS[level - 1].size,
    pick = random(seed),
    length = n * n;
  let b;
  for (let attempt = 0; ; attempt++) {
    b = {
      graph: graphs.get(n),
      limit: level === 1 ? 5 : MAX_REGION_SIZE,
      budget: 80,
      groups: 0,
      order: [],
      degree: new Uint8Array(length),
      weight: new Uint8Array(length),
      region: new Uint8Array(length),
      digit: new Int8Array(length),
      cells: new Uint8Array(length),
      forbidden: new Uint8Array(length),
    };
    if (attempt === 16) {
      bands(b, n, pick);
      break;
    }
    if (grow(b, n, pick) && partition(b, 0, 0)) {
      for (let i = 0; i < length; i++)
        if (!b.weight[i]) b.region[i] = b.region[b.region[i]];
      break;
    }
  }
  const regions = blank(n),
    clues = blank(n),
    solution = blank(n);
  const order = [],
    counts = new Uint8Array(b.groups),
    choices = new Uint8Array(b.groups);
  for (let id = 0; id < b.groups; id++) order.push(id);
  for (let i = 0; i < length; i++) {
    const id = b.region[i],
      v = b.digit[i],
      r = Math.floor(i / n);
    regions[r][i % n] = id;
    solution[r][i % n] = v;
    if (v && !pick(++counts[id])) choices[id] = i;
  }
  shuffle(order, pick);
  const given = Math.floor((b.groups * [100, 80, 70][level - 1] + 50) / 100);
  for (let j = 0; j < given; j++) {
    const i = choices[order[j]];
    clues[Math.floor(i / n)][i % n] = b.digit[i];
  }
  return { puzzle: { level, size: n, regions, clues }, solution };
}

function areas(puzzle) {
  const n = puzzle?.size;
  if (
    !Number.isInteger(puzzle?.level) ||
    !LEVELS[puzzle.level - 1] ||
    LEVELS[puzzle.level - 1].size !== n ||
    !square(puzzle.regions, n, n * n - 1) ||
    !square(puzzle.clues, n, 9)
  )
    return null;
  const seen = new Uint8Array(n * n),
    sizes = [],
    labels = puzzle.regions.flat(),
    graph = graphs.get(n);
  for (let start = 0; start < n * n; start++) {
    if (seen[start]) continue;
    const id = labels[start];
    if (sizes[id] !== undefined) return null;
    const queue = [start];
    seen[start] = 1;
    for (let head = 0; head < queue.length; head++) {
      for (const j of graph[queue[head]]) {
        if (!seen[j] && labels[j] === id) {
          seen[j] = 1;
          queue.push(j);
        }
      }
    }
    sizes[id] = queue.length;
  }
  return sizes.includes(undefined) ? null : sizes;
}

// A replay no longer has the walls. Connectivity and solid squares can
// still be checked before it reaches the recovery queue.
function network(grid) {
  const n = grid.length,
    graph = graphs.get(n),
    values = grid.flat();
  const seen = new Uint8Array(n * n),
    blocks = new Set(),
    disconnected = new Set();
  let largest = [],
    parts = 0,
    filled = 0;
  for (let i = 0; i < values.length; i++) {
    if (!values[i]) continue;
    filled++;
    if (
      i >= n &&
      i % n &&
      values[i - 1] &&
      values[i - n] &&
      values[i - n - 1]
    ) {
      blocks.add(i);
      blocks.add(i - 1);
      blocks.add(i - n);
      blocks.add(i - n - 1);
    }
    if (seen[i]) continue;
    const queue = [i];
    parts++;
    seen[i] = 1;
    for (let head = 0; head < queue.length; head++) {
      for (const j of graph[queue[head]]) {
        if (!seen[j] && values[j]) {
          seen[j] = 1;
          queue.push(j);
        }
      }
    }
    const detached = queue.length > largest.length ? largest : queue;
    for (const j of detached) disconnected.add(j);
    if (queue.length > largest.length) largest = queue;
  }
  return { blocks, disconnected, parts, filled };
}

export function analyze(puzzle, grid) {
  const sizes = areas(puzzle),
    mixed = new Set(),
    over = new Set(),
    touching = new Set();
  if (!sizes || !square(grid, puzzle.size, 9))
    return {
      solved: false,
      consistent: false,
      filled: 0,
      complete: 0,
      parts: 0,
      sizes: [],
      mixed,
      over,
      touching,
      blocks: new Set(),
      disconnected: new Set(),
    };
  const { size: n, regions, clues } = puzzle,
    groups = sizes.map(() => []);
  let fixed = true,
    complete = 0;
  for (let r = 0; r < n; r++)
    for (let c = 0; c < n; c++) {
      const v = grid[r][c],
        id = regions[r][c],
        i = r * n + c;
      if (clues[r][c] && clues[r][c] !== v) fixed = false;
      if (!v) continue;
      groups[id].push(i);
      if (c && grid[r][c - 1] === v && regions[r][c - 1] !== id) {
        touching.add(i);
        touching.add(i - 1);
      }
      if (r && grid[r - 1][c] === v && regions[r - 1][c] !== id) {
        touching.add(i);
        touching.add(i - n);
      }
    }
  for (const [id, cells] of groups.entries()) {
    if (!cells.length) continue;
    const k = grid[Math.floor(cells[0] / n)][cells[0] % n];
    if (cells.some((i) => grid[Math.floor(i / n)][i % n] !== k)) {
      for (const i of cells) mixed.add(i);
    } else if (k > sizes[id] || cells.length > k) {
      for (const i of cells) over.add(i);
    } else if (cells.length === k) complete++;
  }
  const net = network(grid);
  const consistent =
    fixed && !mixed.size && !over.size && !touching.size && !net.blocks.size;
  return {
    ...net,
    sizes,
    mixed,
    over,
    touching,
    complete,
    consistent,
    solved: consistent && net.parts === 1 && complete === sizes.length,
  };
}

export function validPuzzle(puzzle) {
  return analyze(puzzle, puzzle?.clues).consistent;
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
  if (!sessionShape(session, 5)) return false;
  const result = analyze(session, session.clues);
  return result.consistent && result.filled > 0 && !result.solved;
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
    square(marks.grid, n, 9) &&
    square(marks.crosses, n, 1) &&
    marks.grid.every((row, r) =>
      row.every((v, c) => !v || !marks.crosses[r][c]),
    )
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
  return (
    draftShape(marks, puzzle.size) &&
    puzzle.clues.every((row, r) =>
      row.every((given, c) => !given || marks.grid[r][c] === given),
    )
  );
}
export function validReplay(payload) {
  if (!sessionShape(payload, 2)) return false;
  const n = payload.grid?.length;
  if (!LEVELS.some((x) => x.size === n) || !square(payload.grid, n, 9))
    return false;
  const counts = Array(10).fill(0);
  for (const row of payload.grid) for (const v of row) counts[v]++;
  if (counts.some((count, v) => v && count % v)) return false;
  const net = network(payload.grid);
  return net.parts === 1 && !net.blocks.size;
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
    Array.isArray(rule?.tiers) &&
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
          (tier.score > tiers[i - 1]?.score &&
            tier.coins >= tiers[i - 1]?.coins)),
    ) &&
    Object.keys(rule ?? {}).length === 3 &&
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
    data.key === 'nanro' &&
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
