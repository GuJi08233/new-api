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
  return Array.from({ length: rows }, () => Array(cols).fill(0));
}

export function emptyEdges(n) {
  return { hEdges: matrix(n + 1, n), vEdges: matrix(n, n + 1) };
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

function unsigned(x) {
  return Number.isSafeInteger(x) && x >= 0 && !Object.is(x, -0);
}

export function validEdges(n, edges, max = 1) {
  return (
    SIZES.includes(n) &&
    validMatrix(edges?.hEdges, n + 1, n, max) &&
    validMatrix(edges?.vEdges, n, n + 1, max)
  );
}

export function validPuzzle(p) {
  const n = p?.size;
  return (
    SIZES.includes(n) &&
    Number.isInteger(p.level) &&
    SIZES[p.level - 1] === n &&
    validMatrix(p.clues, n, n, 2 * n - 1) &&
    !p.clues.some((row) => row.includes(1)) &&
    p.clues.some((row) => row.some(Boolean))
  );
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

// Like the Go generator, use a padded board so all eight neighbors are
// addressable. New cells must attach on a single arc without a pinch.
const stride = 12;
const steps = [-stride, stride, -1, 1];

function canJoin(inRegion, i) {
  const u = inRegion[i - stride],
    d = inRegion[i + stride];
  const l = inRegion[i - 1],
    r = inRegion[i + 1];
  if ((u && d && l === r) || (l && r && u === d)) return false;
  return !(
    (!u && !l && inRegion[i - stride - 1]) ||
    (!u && !r && inRegion[i - stride + 1]) ||
    (!d && !l && inRegion[i + stride - 1]) ||
    (!d && !r && inRegion[i + stride + 1])
  );
}

function grow(n, area, pick, cells) {
  const inside = new Uint8Array(stride * stride);
  const queued = new Uint8Array(stride * stride);
  const frontier = [(n / 2 + pick(2)) * stride + n / 2 + pick(2)];
  cells.length = 0;
  while (cells.length < area && frontier.length) {
    const index = pick(frontier.length);
    const i = frontier[index];
    frontier[index] = frontier[frontier.length - 1];
    frontier.pop();
    queued[i] = 0;
    if (cells.length && !canJoin(inside, i)) continue;
    cells.push(i);
    inside[i] = 1;
    for (const step of steps) {
      const j = i + step;
      if (
        inside[j] ||
        queued[j] ||
        j < stride ||
        j >= (n + 1) * stride ||
        j % stride < 1 ||
        j % stride > n
      )
        continue;
      frontier.push(j);
      queued[j] = 1;
    }
  }
  if (cells.length !== area) return null;
  let bends = 0;
  for (const i of cells) {
    if (inside[i - 1] && inside[i - stride] && !inside[i - stride - 1]) bends++;
    if (inside[i + 1] && inside[i - stride] && !inside[i - stride + 1]) bends++;
    if (inside[i - 1] && inside[i + stride] && !inside[i + stride - 1]) bends++;
    if (inside[i + 1] && inside[i + stride] && !inside[i + stride + 1]) bends++;
    if (bends >= 2) return inside;
  }
  return null;
}

export function generate(level, seed) {
  if (!Number.isInteger(level) || !unsigned(seed) || seed >= 2 ** 32)
    return null;
  const size = SIZES[level - 1];
  if (!size) return null;
  const pick = (limit) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor((seed * limit) / 2 ** 32);
  };
  const min = Math.ceil((40 * size * size) / 100);
  const target = min + pick(Math.floor((65 * size * size) / 100) - min + 1);
  const cells = [];
  let inside;
  for (let attempt = 0; attempt < 4 && !inside; attempt++)
    inside = grow(size, target, pick, cells);
  if (!inside) {
    inside = new Uint8Array(stride * stride);
    cells.length = 0;
    for (let r = 1; r < size; r++)
      for (let c = 1; c <= size; c++) {
        if (r !== 1 && c % 2 === 0) continue;
        const i = r * stride + c;
        inside[i] = 1;
        cells.push(i);
      }
  }
  const area = cells.length;
  const distance = new Uint8Array(area).fill(2 * size * size);
  const clues = matrix(size, size);
  const solution = emptyEdges(size);
  const { hEdges: h, vEdges: v } = solution;
  const visibility = new Uint8Array(area).fill(1);
  for (let j = 0; j < area; j++) {
    const i = cells[j],
      r = Math.floor(i / stride) - 1,
      c = (i % stride) - 1;
    if (!inside[i - stride]) h[r][c] = 1;
    if (!inside[i + stride]) h[r + 1][c] = 1;
    if (!inside[i - 1]) v[r][c] = 1;
    if (!inside[i + 1]) v[r][c + 1] = 1;
    for (const step of steps)
      for (let k = i + step; inside[k]; k += step) visibility[j]++;
  }
  const givens = Math.min(
    Math.floor((area * 45) / 100),
    Math.floor((area * (50 - 6 * level) + 50) / 100),
  );
  let next = pick(area);
  for (let count = 0; count < givens; count++) {
    const i = cells[next],
      r = Math.floor(i / stride),
      c = i % stride;
    clues[r - 1][c - 1] = visibility[next];
    distance[next] = 0;
    for (let j = 0; j < area; j++) {
      const k = cells[j],
        dr = Math.floor(k / stride) - r,
        dc = (k % stride) - c;
      distance[j] = Math.min(distance[j], dr * dr + dc * dc);
      if (distance[j] > distance[next]) next = j;
    }
  }
  return { puzzle: { level, size, clues }, solution };
}

// Recover the graph directly from the answer. A single closed component
// is also required for replay records that no longer have a local board.
export function topology(n, edges) {
  if (!validEdges(n, edges)) return { closed: false };
  const w = n + 1;
  const neighbors = Array.from({ length: w * w }, () => []);
  for (const [rows, step] of [
    [edges.hEdges, 1],
    [edges.vEdges, w],
  ]) {
    rows.forEach((row, r) =>
      row.forEach((edge, c) => {
        if (!edge) return;
        const a = r * w + c,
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
    if (degree === 1 || degree > 2) conflicts.add(i);
    if (degree === 1) open = true;
    if (degree > 2) branch = true;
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

// Cell-center rays count every vertical crossing, including the border.
// While drawing, the current fence bounds the maximum remaining view.
// Until each ray hits a drawn fence, a long view can still shrink.
// Once all four hit, preview the current count even on an open loop.
export function analyze(puzzle, edges) {
  if (!validPuzzle(puzzle)) return { solved: false };
  const { size: n, clues } = puzzle;
  const graph = topology(n, edges);
  if (!graph.neighbors) return { solved: false };
  const { closed } = graph;
  const { hEdges: h, vEdges: v } = edges;
  const inside = matrix(n, n);
  const status = matrix(n, n);
  const visible = matrix(n, n);
  let satisfied = 0,
    total = 0,
    violated = false;
  for (let r = 0; r < n; r++) {
    let inner = false;
    for (let c = 0; c < n; c++) {
      if (v[r][c]) inner = !inner;
      inside[r][c] = closed && inner;
      const k = clues[r][c];
      if (!k) continue;
      total++;
      let view = 1;
      let bounded = true;
      for (const [dr, dc] of [
        [-1, 0],
        [1, 0],
        [0, -1],
        [0, 1],
      ]) {
        let y = r,
          x = c;
        while (!(dr ? h[y + Number(dr > 0)][x] : v[y][x + Number(dc > 0)])) {
          y += dr;
          x += dc;
          if (y < 0 || y >= n || x < 0 || x >= n) {
            bounded = false;
            break;
          }
          view++;
        }
      }
      visible[r][c] = view;
      if (closed && !inner) status[r][c] = 'outside';
      else if (view < k) status[r][c] = 'short';
      else if (!closed && !bounded) {
        status[r][c] = 'pending';
        continue;
      } else if (view > k) status[r][c] = 'long';
      else {
        status[r][c] = 'satisfied';
        satisfied++;
        continue;
      }
      violated = true;
    }
  }
  return {
    ...graph,
    inside,
    status,
    visible,
    violated,
    satisfied,
    total,
    solved: closed && satisfied === total,
  };
}

export function verify(puzzle, edges) {
  return analyze(puzzle, edges).solved;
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
    data.key === 'corral' &&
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
  return (
    unsigned(payload?.session_id) &&
    payload.session_id > 0 &&
    Object.keys(payload).length === 3 &&
    topology(payload.vEdges?.length, payload).closed
  );
}

export function validReceipt(data, payload) {
  return (
    validRewardView(data) &&
    Object.keys(data).length === 9 &&
    validReplay(payload) &&
    data.session_id === payload.session_id &&
    data.score === SIZES.indexOf(payload.vEdges.length) + 1 &&
    data.best_score >= data.score &&
    nonnegative(data.reward) &&
    ['', 'time', 'daily', 'ip', 'total', 'speed'].includes(data.limited_by)
  );
}
