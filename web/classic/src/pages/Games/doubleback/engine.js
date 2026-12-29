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

function matrix(rows, cols) {
  const result = new Array(rows);
  for (let r = 0; r < rows; r++) result[r] = new Array(cols).fill(0);
  return result;
}

export function emptyEdges(n) {
  return { hEdges: matrix(n, n - 1), vEdges: matrix(n - 1, n) };
}

function validMatrix(values, rows, cols, max) {
  if (!Array.isArray(values) || values.length !== rows) return false;
  for (const row of values) {
    if (!Array.isArray(row) || row.length !== cols) return false;
    for (const value of row) {
      if (
        !Number.isInteger(value) ||
        value < 0 ||
        Object.is(value, -0) ||
        value > max
      )
        return false;
    }
  }
  return true;
}

function unsigned(x, max = Number.MAX_SAFE_INTEGER) {
  return Number.isSafeInteger(x) && x <= max && x >= 0 && !Object.is(x, -0);
}

export function validEdges(n, edges, max = 1) {
  return (
    SIZES.includes(n) &&
    validMatrix(edges?.hEdges, n, n - 1, max) &&
    validMatrix(edges?.vEdges, n - 1, n, max)
  );
}

function regionCount(p) {
  const n = p?.size;
  if (
    !SIZES.includes(n) ||
    !Number.isInteger(p.level) ||
    SIZES[p.level - 1] !== n ||
    !validMatrix(p.regions, n, n, (n * n) / 2 - 1)
  )
    return 0;
  const cells = p.regions.flat();
  const seen = new Uint8Array(n * n);
  const labels = new Set();
  for (let start = 0; start < cells.length; start++) {
    if (seen[start]) continue;
    const id = cells[start];
    if (labels.has(id)) return 0;
    labels.add(id);
    seen[start] = 1;
    const queue = [start];
    for (const v of queue) {
      for (const u of [v - n, v + n, v - 1, v + 1]) {
        if (
          seen[u] ||
          cells[u] !== id ||
          (Math.floor(v / n) !== Math.floor(u / n) && v % n !== u % n)
        )
          continue;
        seen[u] = 1;
        queue.push(u);
      }
    }
    if (queue.length < 2) return 0;
  }
  return labels.size >= 2 && Math.max(...labels) + 1 === labels.size
    ? labels.size
    : 0;
}

export function validPuzzle(p) {
  return regionCount(p) > 0;
}

export function validSession(p) {
  return (
    validPuzzle(p) &&
    unsigned(p.session_id) &&
    p.session_id > 0 &&
    Object.keys(p).length === 4
  );
}

export function validState(data) {
  return (
    Object.keys(data ?? {}).length === 1 &&
    (data.session === null || validSession(data.session))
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
  return (
    Number.isFinite(value) &&
    value >= 0 &&
    value <= Number.MAX_SAFE_INTEGER &&
    !Object.is(value, -0)
  );
}

// These values feed both the sidebar and the result text. A partial response
// must not replace good data or consume a pending replay.
export function validRewardView(data) {
  const rule = data?.rule;
  const progress = data?.progress;
  if (
    rule === null ||
    typeof rule !== 'object' ||
    Array.isArray(rule) ||
    progress === null ||
    typeof progress !== 'object' ||
    Array.isArray(progress)
  )
    return false;
  return (
    nonnegative(data?.balance) &&
    unsigned(data.best_score, SIZES.length) &&
    unsigned(data.free_daily_limit) &&
    unsigned(rule?.daily_rewards) &&
    unsigned(rule.min_seconds_per_coin) &&
    Array.isArray(rule.tiers) &&
    rule.tiers.length > 0 &&
    rule.tiers.length <= SIZES.length &&
    Array.from(rule.tiers).every(
      (tier, index, tiers) =>
        unsigned(tier?.score, SIZES.length) &&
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
    progressCounts.every((key) => unsigned(progress[key])) &&
    progressCoins.every((key) => nonnegative(progress[key]))
  );
}

export function validInfo(data) {
  const turnstile = data?.play_turnstile;
  return (
    validRewardView(data) &&
    Object.keys(data).length === 14 &&
    data.key === 'doubleback' &&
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

export function validReceipt(data, payload) {
  return (
    validRewardView(data) &&
    Object.keys(data).length === 9 &&
    unsigned(payload?.session_id) &&
    payload.session_id > 0 &&
    topology(payload.size, payload).closed &&
    Object.keys(payload).length === 4 &&
    data.session_id === payload.session_id &&
    data.score === SIZES.indexOf(payload.size) + 1 &&
    data.best_score >= data.score &&
    nonnegative(data.reward) &&
    ['', 'time', 'daily', 'ip', 'total', 'speed'].includes(data.limited_by)
  );
}

// The server never sends a seed. This mirror is used by the parity fixtures.
function random(seed) {
  return (n) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor((seed * n) / 2 ** 32);
  };
}

// Each cell stores the two incident directions in a four-bit mask.
const RIGHT = 1,
  DOWN = 2,
  LEFT = 4,
  UP = 8;
const opposite = [0, LEFT, UP, 0, RIGHT, 0, 0, 0, DOWN];

function parallel(g, v, n) {
  const a = g[v] & (RIGHT | DOWN),
    b = g[v + n + 1] & (LEFT | UP);
  return (a === RIGHT && b === LEFT) || (a === DOWN && b === UP);
}

function flip(g, v, n) {
  g[v] ^= RIGHT | DOWN;
  g[v + 1] ^= LEFT | DOWN;
  g[v + n] ^= RIGHT | UP;
  g[v + n + 1] ^= LEFT | UP;
}

function trace(g, step, start, dir, path, component, round) {
  let v = start;
  for (let i = 0; ; i++) {
    if (round) component[v] = round;
    else path[i] = v;
    v += step[dir];
    if (v === start) return;
    dir = g[v] ^ opposite[dir];
  }
}

// The snake returns up column zero. The first square flip splits it.
// Only a second flip joining opposite components can preserve one cycle.
function loop(n, pick, path) {
  const m = n * n,
    g = new Uint8Array(m);
  for (let v = 0; v < m; v++) {
    const r = Math.floor(v / n),
      c = v % n;
    if (c < n - 1 && (c > 0 || r === 0 || r === n - 1)) {
      g[v] |= RIGHT;
      g[v + 1] |= LEFT;
    }
    if (
      r < n - 1 &&
      (c === 0 || (c === n - 1 && r % 2 === 0) || (c === 1 && r % 2 === 1))
    ) {
      g[v] |= DOWN;
      g[v + n] |= UP;
    }
  }
  const faces = (n - 1) ** 2;
  const corners = new Uint8Array(faces);
  for (let i = 0; i < faces; i++) corners[i] = i + Math.floor(i / (n - 1));
  const step = [0, 1, n, 0, -1, 0, 0, 0, -n];
  const component = new Uint8Array(m);
  for (let round = 1; round <= m / 2; round++) {
    let i = pick(faces);
    let v = corners[i];
    while (!parallel(g, v, n)) {
      if (++i === faces) i = 0;
      v = corners[i];
    }
    flip(g, v, n);
    trace(g, step, v, g[v] & (RIGHT | DOWN), path, component, round);
    let j = pick(faces);
    for (let k = 0; k < faces; k++) {
      const u = corners[j];
      if (
        u !== v &&
        (component[u] === round) !== (component[u + n + 1] === round) &&
        parallel(g, u, n)
      ) {
        v = u;
        break;
      }
      if (++j === faces) j = 0;
    }
    flip(g, v, n);
  }
  trace(g, step, 0, RIGHT, path, component, 0);
  return g;
}

// Each unused bridge ties together the two arcs of one region. Remove
// adjacent pairs, including the circular seam, before cutting the gaps.
function partition(n, limit, g, path, pick) {
  const m = n * n;
  const pool = new Uint16Array(m);
  let total = 0;
  for (let v = 0; v < m; v++) {
    if (v % n !== n - 1 && !(g[v] & RIGHT)) pool[total++] = (v << 8) | (v + 1);
    if (v < m - n && !(g[v] & DOWN)) pool[total++] = (v << 8) | (v + n);
  }
  const label = new Uint8Array(m);
  const anchors = new Uint8Array(m);
  for (let trial = 0; trial < 8; trial++) {
    label.fill(0);
    const want = limit + pick(n / 2);
    let count = 0;
    for (let i = 0; i < total && count < want; i++) {
      const j = i + pick(total - i),
        edge = pool[j];
      pool[j] = pool[i];
      pool[i] = edge;
      const a = edge >> 8,
        b = edge & 255;
      if (label[a] || label[b]) continue;
      label[a] = label[b] = ++count;
    }
    let start = 0,
      end = 0;
    for (let i = 0; i < m; i++) {
      const id = label[path[i]];
      if (!id) continue;
      if (end && label[path[anchors[end - 1]]] === id) end--;
      else anchors[end++] = i;
    }
    while (
      start < end &&
      label[path[anchors[start]]] === label[path[anchors[end - 1]]]
    ) {
      start++;
      end--;
    }
    if (end - start < 2 * n || end - start > 2 * limit) continue;
    const regions = matrix(n, n);
    for (let i = start; i < end; i++) {
      const a = anchors[i],
        b = i + 1 < end ? anchors[i + 1] : anchors[start] + m;
      const first = label[path[a]],
        second = label[path[b % m]];
      const cut = a + 1 + pick(b - a);
      for (let j = a; j < b; j++) {
        const v = path[j % m];
        regions[Math.floor(v / n)][v % n] = j < cut ? first : second;
      }
    }
    const ids = new Uint8Array(m);
    let nextID = 0;
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        const id = regions[r][c];
        if (!ids[id]) ids[id] = ++nextID;
        regions[r][c] = ids[id] - 1;
      }
    }
    return regions;
  }
  return null;
}

export function generate(level, seed) {
  if (!Number.isInteger(level) || !unsigned(seed, 2 ** 32 - 1)) return null;
  const n = SIZES[level - 1];
  if (!n) return null;
  let pick = random(seed);
  const path = new Uint8Array(n * n);
  for (let attempt = 0; attempt <= 16; attempt++) {
    if (attempt === 16) pick = random(0);
    const g = loop(n, pick, path);
    let turns = 0;
    for (let v = 0; v < g.length; v++) {
      if (g[v] !== (LEFT | RIGHT) && g[v] !== (UP | DOWN)) turns++;
    }
    if (turns < Math.floor((n * n * 2) / 5)) continue;
    const regions = partition(n, [9, 12, 16][level - 1], g, path, pick);
    if (!regions) continue;
    const solution = emptyEdges(n);
    for (let v = 0; v < g.length; v++) {
      if (g[v] & RIGHT) solution.hEdges[Math.floor(v / n)][v % n] = 1;
      if (g[v] & DOWN) solution.vEdges[Math.floor(v / n)][v % n] = 1;
    }
    return { puzzle: { level, size: n, regions }, solution };
  }
  return null;
}

// A replay with no local puzzle still has to cover every cell exactly once.
export function topology(n, edges) {
  if (!validEdges(n, edges)) return { closed: false };
  const neighbors = Array.from({ length: n * n }, () => []);
  for (const [rows, step] of [
    [edges.hEdges, 1],
    [edges.vEdges, n],
  ]) {
    rows.forEach((row, r) =>
      row.forEach((edge, c) => {
        if (!edge) return;
        const a = r * n + c,
          b = a + step;
        neighbors[a].push(b);
        neighbors[b].push(a);
      }),
    );
  }
  const conflicts = new Set();
  const seen = new Uint8Array(n * n);
  let branch = false,
    open = false,
    split = false,
    closed = false;
  for (let i = 0; i < n * n; i++) {
    const degree = neighbors[i].length;
    if (degree === 1) open = true;
    if (degree > 2) {
      branch = true;
      conflicts.add(i);
    }
    if (!degree || seen[i]) continue;
    const queue = [i];
    seen[i] = 1;
    let degreeSum = 0;
    for (const v of queue) {
      degreeSum += neighbors[v].length;
      for (const u of neighbors[v]) {
        if (seen[u]) continue;
        seen[u] = 1;
        queue.push(u);
      }
    }
    if (queue.length === n * n)
      closed = queue.every((v) => neighbors[v].length === 2);
    // A connected component containing at least as many edges as
    // vertices already contains a cycle, even if it also has a tail.
    else if (degreeSum >= 2 * queue.length) {
      split = true;
      for (const v of queue) conflicts.add(v);
    }
  }
  return { neighbors, conflicts, branch, open, split, closed };
}

export function analyze(puzzle, edges) {
  const total = regionCount(puzzle);
  if (!total) return { solved: false };
  const graph = topology(puzzle.size, edges);
  if (!graph.neighbors) return { solved: false };
  const cells = puzzle.regions.flat();
  const crossings = new Array(total).fill(0);
  graph.neighbors.forEach((adj, v) => {
    for (const u of adj) if (cells[u] !== cells[v]) crossings[cells[v]]++;
  });
  const status = crossings.map((count) =>
    count === 4
      ? 'satisfied'
      : count > 4 || graph.closed
        ? 'violated'
        : 'pending',
  );
  const satisfied = status.filter((state) => state === 'satisfied').length;
  return {
    ...graph,
    total,
    satisfied,
    crossings,
    status,
    violated: status.includes('violated'),
    solved: graph.closed && satisfied === total,
  };
}

export function verify(puzzle, edges) {
  return analyze(puzzle, edges).solved;
}
