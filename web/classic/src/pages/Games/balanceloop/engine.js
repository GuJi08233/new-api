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
    !Array.isArray(p.pearls) ||
    !p.pearls.length ||
    p.pearls.length > n * n
  )
    return false;
  const seen = new Set();
  for (const pearl of p.pearls) {
    if (!pearl || Object.keys(pearl).length !== 4) return false;
    const { row, col, color, num } = pearl;
    if (
      !unsigned(row) ||
      row >= n ||
      !unsigned(col) ||
      col >= n ||
      !unsigned(num)
    )
      return false;
    const index = row * n + col;
    if (seen.has(index)) return false;
    seen.add(index);
    const vertical = Math.max(row, n - 1 - row);
    const horizontal = Math.max(col, n - 1 - col);
    if (color === 'white') {
      if (num % 2 || num > 2 * Math.min(vertical, horizontal)) return false;
    } else if (color === 'black') {
      if (
        num &&
        (num < 3 ||
          num > vertical + horizontal ||
          (vertical === horizontal && num === 2 * vertical))
      )
        return false;
    } else return false;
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
    data.key === 'balanceloop' &&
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
  const target = Math.floor((w * w * (50 + pick(23))) / 100);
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
    if (attempt === 32) pick = random(1);
    const path = growLoop(n, pick);
    const m = path.length;
    if (100 * m < 45 * n * n || 100 * m > 75 * n * n) continue;
    const turns = [];
    for (let i = 0; i < m; i++) {
      if (path[(i + m - 1) % m] + path[(i + 1) % m] !== 2 * path[i])
        turns.push(i);
    }
    if (turns.length < n) continue;
    // Walk each straight run once, including its starting corner.
    const pool = Array(m);
    let previous = (turns[0] + m - turns.at(-1)) % m;
    for (let j = 0; j < turns.length; j++) {
      const first = turns[j];
      const length = (turns[(j + 1) % turns.length] + m - first) % m;
      for (let k = 0; k < length; k++) {
        const i = (first + k) % m,
          v = path[i];
        const left = k || previous,
          right = length - k;
        pool[i] = {
          row: Math.floor(v / n),
          col: v % n,
          color: left === right ? 'white' : 'black',
          num: left + right,
        };
      }
      previous = length;
    }
    const total = Math.floor((m * (30 + pick(15))) / 100);
    const minimum = Math.ceil((55 * total) / 100);
    const numbered =
      minimum + pick(Math.floor((75 * total) / 100) - minimum + 1);
    let both = false;
    for (let i = 0; i < total; i++) {
      const j = i + pick(m - i);
      const chosen = pool[j];
      pool[j] = pool[i];
      pool[i] = chosen;
      if (pool[i].color !== pool[0].color) both = true;
      if (i >= numbered) pool[i].num = 0;
    }
    if (!both) continue;
    const pearls = pool.slice(0, total);
    const solution = emptyEdges(n);
    for (let i = 0; i < m; i++) {
      const v = path[i],
        next = path[(i + 1) % m],
        a = Math.min(v, next);
      const rows = Math.abs(v - next) === 1 ? solution.hEdges : solution.vEdges;
      rows[Math.floor(a / n)][a % n] = 1;
    }
    return { puzzle: { level, size: n, pearls }, solution };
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

// An open end can still grow. Only a turn fixes the exact length.
function measurePearl(center, pearl, neighbors, closed) {
  const pair = neighbors[center];
  const arms = [];
  let fixed = 0;
  let invalid = pair.length > 2 || (closed && !pair.length);
  for (let next of pair) {
    const step = next - center;
    let length = 1;
    while (
      neighbors[next].length === 2 &&
      neighbors[next][0] + neighbors[next][1] === 2 * next
    ) {
      next += step;
      length++;
    }
    if (neighbors[next].length > 2) invalid = true;
    const done = neighbors[next].length === 2;
    if (done) fixed++;
    arms.push({ length, done });
  }
  const white = pearl.color === 'white';
  const [a = 1, b = 1] = arms.map((arm) => arm.length);
  if (pearl.num) {
    if (a + b > pearl.num || (fixed === 2 && a + b !== pearl.num))
      invalid = true;
    if (
      white &&
      arms.some(
        ({ length, done }) =>
          length > pearl.num / 2 || (done && length !== pearl.num / 2),
      )
    )
      invalid = true;
    if (!white && a === b && a + b === pearl.num) invalid = true;
  }
  if (fixed === 2 && (a === b) !== white) invalid = true;
  if (
    white &&
    fixed === 1 &&
    arms.some((arm) => arm.done && arm.length < Math.max(a, b))
  )
    invalid = true;
  return {
    arms,
    status: invalid ? 'violated' : fixed === 2 ? 'satisfied' : 'pending',
  };
}

export function analyze(puzzle, edges) {
  if (!validPuzzle(puzzle)) return { solved: false };
  const { size: n, pearls } = puzzle;
  const graph = topology(n, edges);
  if (!graph.neighbors) return { solved: false };
  const { neighbors, conflicts, closed, branch, open, split } = graph;
  const status = Array(neighbors.length).fill('');
  const arms = Array(neighbors.length);
  let satisfied = 0,
    violated = false,
    premature = false;
  for (const pearl of pearls) {
    const i = pearl.row * n + pearl.col;
    if (closed && !neighbors[i].length) premature = true;
    const measurement = measurePearl(i, pearl, neighbors, closed);
    status[i] = measurement.status;
    arms[i] = measurement.arms;
    if (status[i] === 'satisfied') satisfied++;
    if (status[i] === 'violated') {
      violated = true;
      conflicts.add(i);
    }
  }
  return {
    status,
    arms,
    conflicts,
    closed,
    branch,
    open,
    split,
    violated,
    premature,
    satisfied,
    total: pearls.length,
    solved: closed && satisfied === pearls.length,
  };
}

export function verify(puzzle, edges) {
  return analyze(puzzle, edges).solved;
}
