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

export const SIZES = [5, 6, 7];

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
  if (
    !SIZES.includes(n) ||
    !Number.isInteger(p.level) ||
    SIZES[p.level - 1] !== n ||
    !Array.isArray(p.clues) ||
    !p.clues.length ||
    p.clues.length > (n + 1) ** 2
  )
    return false;
  const seen = new Set();
  for (const clue of p.clues) {
    if (!clue || Object.keys(clue).length !== 4) return false;
    const { row, col, color, value } = clue;
    if (
      !unsigned(row) ||
      row > n ||
      !unsigned(col) ||
      col > n ||
      !unsigned(value) ||
      value < 2
    )
      return false;
    const index = row * (n + 1) + col;
    if (seen.has(index)) return false;
    seen.add(index);
    if (color === 1) {
      if (value > n || ((row === 0 || row === n) && (col === 0 || col === n)))
        return false;
    } else if (
      color !== 2 ||
      value > Math.max(row, n - row) + Math.max(col, n - col)
    )
      return false;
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

function validCoins(value) {
  return (
    Number.isFinite(value) &&
    value >= 0 &&
    value <= Number.MAX_SAFE_INTEGER &&
    !Object.is(value, -0)
  );
}

// The menu and settlement receipt feed the same reward and progress labels.
export function validRewardView(data) {
  const rule = data?.rule;
  return (
    validCoins(data?.balance) &&
    unsigned(data.best_score) &&
    data.best_score <= SIZES.length &&
    unsigned(data.free_daily_limit) &&
    validCoins(data.progress?.earned_today) &&
    unsigned(data.progress.seconds_today) &&
    unsigned(data.progress.rewards_today) &&
    unsigned(data.progress.ip_rewards_today) &&
    validCoins(data.progress.pending_reward) &&
    unsigned(rule?.daily_rewards) &&
    unsigned(rule.min_seconds_per_coin) &&
    Array.isArray(rule.tiers) &&
    rule.tiers.length > 0 &&
    rule.tiers.length <= SIZES.length &&
    Array.from(rule.tiers).every(
      (tier, i, tiers) =>
        Number.isInteger(tier?.score) &&
        tier.score >= 1 &&
        tier.score <= SIZES.length &&
        validCoins(tier.coins) &&
        tier.coins > 0 &&
        (!i ||
          (tier.score > tiers[i - 1].score &&
            tier.coins >= tiers[i - 1].coins)),
    )
  );
}

// Only a complete server receipt can retire a pending answer.
export function validReceipt(data, payload) {
  return (
    validRewardView(data) &&
    Object.keys(data).length === 9 &&
    data.session_id === payload.session_id &&
    SIZES.includes(payload.size) &&
    data.score === SIZES.indexOf(payload.size) + 1 &&
    data.best_score >= data.score &&
    validCoins(data.reward) &&
    ['', 'time', 'daily', 'ip', 'total', 'speed'].includes(data.limited_by) &&
    unsigned(data.progress.plays_today) &&
    validCoins(data.progress.free_earned_today) &&
    validCoins(data.progress.ip_free_earned_today)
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
  const target = Math.floor((w * w * (75 + pick(13))) / 100);
  while (path.length < target) {
    const m = path.length;
    const offset = pick(m),
      side = 1 - 2 * pick(2);
    for (let j = 0; j < 2 * m; j++) {
      const i = (offset + Math.floor(j / 2)) % m;
      const a = path[i],
        b = path[(i + 1) % m];
      let d = j % 2 ? -side : side;
      if (Math.floor(a / w) === Math.floor(b / w)) d *= w;
      else if ((a % w) + d < 0 || (a % w) + d >= w) continue;
      const u = a + d,
        v = b + d;
      if (u < 0 || u >= w * w || v < 0 || v >= w * w || used[u] || used[v])
        continue;
      path.splice(i + 1, 0, u, v);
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
  const w = n + 1;
  let pick = random(seed);
  for (let attempt = 0; attempt <= 32; attempt++) {
    if (attempt === 32) pick = random(0);
    const path = growLoop(w, pick),
      m = path.length;
    if (10 * m < 7 * w * w) continue;
    const turns = [];
    for (let i = 0; i < m; i++)
      if (path[(i + m - 1) % m] + path[(i + 1) % m] !== 2 * path[i])
        turns.push(i);
    if (turns.length < 2 * n || m - turns.length < n + 2) continue;
    const whites = [];
    const blacks = turns.map((i) => ({
      row: Math.floor(path[i] / w),
      col: path[i] % w,
      color: 2,
      value: 0,
    }));
    for (let j = 0; j < turns.length; j++) {
      const first = turns[j],
        next = (j + 1) % turns.length;
      const length = (turns[next] + m - first) % m;
      blacks[j].value += length;
      blacks[next].value += length;
      for (let k = 1; k < length; k++) {
        const v = path[(first + k) % m];
        whites.push({
          row: Math.floor(v / w),
          col: v % w,
          color: 1,
          value: length,
        });
      }
    }
    const clues = [];
    for (const [pool, count] of [
      [whites, n],
      [blacks, n + 1],
    ]) {
      for (let i = 0; i < count; i++) {
        const j = i + pick(pool.length - i);
        [pool[i], pool[j]] = [pool[j], pool[i]];
        clues.push(pool[i]);
      }
    }
    if (!clues.some(({ row, col }) => row > 0 && row < n && col > 0 && col < n))
      continue;
    const solution = emptyEdges(n);
    for (let i = 0; i < m; i++) {
      const v = path[i],
        next = path[(i + 1) % m],
        a = Math.min(v, next);
      const axis = Math.abs(v - next) === 1 ? 'hEdges' : 'vEdges';
      solution[axis][Math.floor(a / w)][a % w] = 1;
    }
    return { puzzle: { level, size: n, clues }, solution };
  }
  return null;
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

function signalStatus(i, clue, neighbors, closed) {
  const pair = neighbors[i];
  if (!pair.length) return closed ? 'violated' : 'pending';
  if (
    pair.length > 2 ||
    (pair.length === 2 && (pair[0] + pair[1] === 2 * i) !== (clue.color === 1))
  )
    return 'violated';
  // Count a missing second arm as at least one edge. Only a turn fixes
  // the end of a run. Reaching the target at a loose end is still pending.
  let length = 2 - pair.length,
    complete = pair.length === 2;
  for (let next of pair) {
    const step = next - i;
    length++;
    while (
      neighbors[next].length === 2 &&
      neighbors[next][0] + neighbors[next][1] === 2 * next
    ) {
      next += step;
      length++;
    }
    if (neighbors[next].length > 2) return 'violated';
    if (neighbors[next].length === 1) complete = false;
  }
  if (length > clue.value || (complete && length !== clue.value))
    return 'violated';
  return complete ? 'satisfied' : 'pending';
}

export function analyze(puzzle, edges) {
  if (!validPuzzle(puzzle)) return { solved: false };
  const { size: n, clues } = puzzle;
  const graph = topology(n, edges);
  if (!graph.neighbors) return { solved: false };
  const { neighbors, conflicts, closed, branch, open, split } = graph;
  const status = Array(neighbors.length).fill('');
  let satisfied = 0,
    violated = false;
  for (const clue of clues) {
    const i = clue.row * (n + 1) + clue.col;
    status[i] = signalStatus(i, clue, neighbors, closed);
    if (status[i] === 'satisfied') satisfied++;
    if (status[i] === 'violated') {
      violated = true;
      conflicts.add(i);
    }
  }
  return {
    status,
    conflicts,
    closed,
    branch,
    open,
    split,
    violated,
    satisfied,
    total: clues.length,
    solved: closed && satisfied === clues.length,
  };
}

export function verify(puzzle, edges) {
  return analyze(puzzle, edges).solved;
}
