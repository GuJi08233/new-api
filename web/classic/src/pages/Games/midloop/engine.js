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

export function validPuzzle(p) {
  const n = p?.size;
  if (
    !SIZES.includes(n) ||
    !Number.isInteger(p.level) ||
    SIZES[p.level - 1] !== n ||
    !Array.isArray(p.dots) ||
    !p.dots.length ||
    p.dots.length > n * n
  )
    return false;
  const seen = new Set();
  const width = n * 2 - 1;
  for (const dot of p.dots) {
    if (!dot || Object.keys(dot).length !== 2) return false;
    const { dr, dc } = dot;
    if (
      !unsigned(dr, width - 1) ||
      !unsigned(dc, width - 1) ||
      (dr % 2 && dc % 2)
    )
      return false;
    const index = dr * width + dc;
    if (seen.has(index)) return false;
    seen.add(index);
  }
  return true;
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
    data.key === 'midloop' &&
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

// Match Go's arc replacements, including the order in which we try sides.
function growLoop(w, pick) {
  const width = 3 + pick(w - 3),
    height = 3 + pick(w - 3);
  const left = pick(w - width),
    top = pick(w - height);
  const path = [];
  for (let c = left; c < left + width; c++) path.push(top * w + c);
  for (let r = top; r < top + height; r++) path.push(r * w + left + width);
  for (let c = left + width; c > left; c--) path.push((top + height) * w + c);
  for (let r = top + height; r > top; r--) path.push(r * w + left);
  const used = new Uint8Array(w * w);
  for (const v of path) used[v] = 1;
  const target = Math.floor((w * w * (50 + pick(28))) / 100);
  while (path.length < target) {
    const m = path.length;
    const offset = pick(m),
      side = 1 - 2 * pick(2);
    for (let j = 0; j < 2 * m; j++) {
      const i = (offset + Math.floor(j / 2)) % m;
      const a = path[i],
        b = path[(i + 1) % m];
      let d = j % 2 ? -side : side;
      if (Math.abs(a - b) === 1) d *= w;
      else if ((a % w) + d < 0 || (a % w) + d >= w) continue;
      const u = a + d,
        v = b + d;
      if (u < 0 || u >= w * w || v < 0 || v >= w * w || used[u] || used[v])
        continue;
      // As in Go, shift the tail in place to avoid allocating a splice result.
      for (let k = m - 1; k > i; k--) path[k + 2] = path[k];
      path[i + 1] = u;
      path[i + 2] = v;
      used[u] = used[v] = 1;
      break;
    }
    if (path.length === m) break;
  }
  return path;
}

export function generate(level, seed) {
  if (!Number.isInteger(level) || !unsigned(seed) || seed >= 2 ** 32)
    return null;
  const n = SIZES[level - 1];
  if (!n) return null;
  let pick = random(seed);
  for (let attempt = 0; attempt <= 32; attempt++) {
    if (attempt === 32) pick = random(0);
    const path = growLoop(n, pick);
    const m = path.length;
    if (100 * m < 50 * n * n || 100 * m > 78 * n * n) continue;
    const turns = [];
    for (let i = 0; i < m; i++) {
      if (path[(i + m - 1) % m] + path[(i + 1) % m] !== 2 * path[i])
        turns.push(path[i]);
    }
    const count = turns.length;
    if (count < n + 2) continue;
    const low = Math.max([6, 10, 16][level - 1], Math.ceil((55 * count) / 100));
    const high = Math.floor((75 * count) / 100);
    if (low > high) continue;
    const total = low + pick(high - low + 1);
    // Each pair of consecutive turns gives one midpoint on the doubled
    // lattice. Partially shuffle them in exactly the same order as Go.
    const dots = new Array(count);
    for (let i = 0; i < count; i++) {
      const a = turns[i],
        b = turns[(i + 1) % count];
      dots[i] = {
        dr: Math.floor(a / n) + Math.floor(b / n),
        dc: (a % n) + (b % n),
      };
    }
    let vertex = false,
      edge = false;
    for (let i = 0; i < total; i++) {
      const j = i + pick(count - i);
      const chosen = dots[j];
      dots[j] = dots[i];
      dots[i] = chosen;
      if ((chosen.dr + chosen.dc) % 2) edge = true;
      else vertex = true;
    }
    if (!vertex || !edge) continue;
    dots.length = total;
    const solution = emptyEdges(n);
    for (let i = 0; i < m; i++) {
      const v = path[i],
        next = path[(i + 1) % m],
        a = Math.min(v, next);
      const rows = Math.abs(v - next) === 1 ? solution.hEdges : solution.vEdges;
      rows[Math.floor(a / n)][a % n] = 1;
    }
    return { puzzle: { level, size: n, dots }, solution };
  }
  return null;
}

// Recover the graph directly from the answer. A single closed component
// is also required for replay records that no longer have a local board.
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
  const conflicts = new Set(),
    seen = new Set();
  let branch = false,
    open = false,
    components = 0,
    cycles = 0;
  for (let i = 0; i < neighbors.length; i++) {
    const degree = neighbors[i].length;
    if (degree === 1) open = true;
    if (degree > 2) {
      conflicts.add(i);
      branch = true;
    }
    if (!degree || seen.has(i)) continue;
    components++;
    const queue = [i];
    seen.add(i);
    for (const v of queue) {
      for (const next of neighbors[v]) {
        if (seen.has(next)) continue;
        seen.add(next);
        queue.push(next);
      }
    }
    if (queue.every((v) => neighbors[v].length === 2)) cycles++;
  }
  const closed = cycles === 1 && components === 1 && seen.size >= 4;
  const split = cycles > 0 && !closed;
  if (split) for (const v of seen) conflicts.add(v);
  return { neighbors, conflicts, branch, open, split, closed };
}

// A drawn arm cannot shrink. A turn fixes its length, and even an
// unfinished arm cannot extend past the edge of the board.
function arm(at, step, neighbors, n) {
  const position = Math.abs(step) === 1 ? at % n : Math.floor(at / n);
  const limit = step > 0 ? n - 1 - position : position;
  let length = 0;
  while (neighbors[at].includes(at + step)) {
    at += step;
    length++;
  }
  return { length, max: neighbors[at].length === 2 ? length : limit };
}

function dotStatus({ dr, dc }, n, { neighbors, closed, split }) {
  const a = (dr >> 1) * n + (dc >> 1);
  const pair = neighbors[a];
  let step = dc % 2 ? 1 : dr % 2 ? n : 0;
  const b = a + step;
  if (pair.length > 2 || neighbors[b].length > 2) return 'violated';
  if (step) {
    if (!pair.includes(b)) {
      if (closed || split) return 'omitted';
      return pair.length === 2 || neighbors[b].length === 2
        ? 'violated'
        : 'pending';
    }
  } else {
    if (pair.length < 2 && (closed || split)) return 'omitted';
    if (!pair.length) return 'pending';
    if (pair.length === 2 && pair[0] + pair[1] !== 2 * a) return 'violated';
    step = pair[0] - a;
  }
  const left = arm(a, -step, neighbors, n);
  const right = arm(b, step, neighbors, n);
  if (left.max < right.length || right.max < left.length) return 'violated';
  return left.length === left.max && right.length === right.max
    ? 'satisfied'
    : 'pending';
}

export function analyze(puzzle, edges) {
  if (!validPuzzle(puzzle)) return { solved: false };
  const { size: n, dots } = puzzle;
  const graph = topology(n, edges);
  if (!graph.neighbors) return { solved: false };
  const { conflicts, closed, branch, open, split } = graph;
  const status = [];
  let satisfied = 0,
    premature = false,
    violated = false;
  for (const dot of dots) {
    const state = dotStatus(dot, n, graph);
    // Only a missed dot implicates the entire loop. For a misplaced
    // midpoint the ring identifies exactly which run needs editing.
    if (state === 'omitted') premature = true;
    if (state === 'satisfied') satisfied++;
    if (state === 'omitted' || state === 'violated') violated = true;
    status.push(state === 'omitted' ? 'violated' : state);
  }
  return {
    status,
    conflicts,
    closed,
    branch,
    open,
    split,
    violated,
    premature,
    satisfied,
    total: dots.length,
    solved: closed && satisfied === dots.length,
  };
}

export function verify(puzzle, edges) {
  return analyze(puzzle, edges).solved;
}
