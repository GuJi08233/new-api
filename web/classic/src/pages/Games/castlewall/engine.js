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

function unsigned(x) {
  return Number.isSafeInteger(x) && x >= 0 && !Object.is(x, -0);
}

function matrix(rows, cols) {
  const result = new Array(rows);
  for (let r = 0; r < rows; r++) result[r] = new Array(cols).fill(0);
  return result;
}

export function emptyLinks(n) {
  return { hLinks: matrix(n, n - 1), vLinks: matrix(n - 1, n) };
}

function validMatrix(rows, n, m, max) {
  if (!Array.isArray(rows) || rows.length !== n) return false;
  for (const row of rows) {
    if (!Array.isArray(row) || row.length !== m) return false;
    for (const v of row) if (!unsigned(v) || v > max) return false;
  }
  return true;
}

export function validLinks(n, a, max = 1) {
  return (
    SIZES.includes(n) &&
    validMatrix(a?.hLinks, n, n - 1, max) &&
    validMatrix(a?.vLinks, n - 1, n, max)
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
    p.clues.length > n * n - 4
  )
    return false;
  const seen = new Set();
  for (const wall of p.clues) {
    if (!wall || Object.keys(wall).length !== 5) return false;
    const { row: r, col: c, color, dir, value } = wall;
    if (
      !unsigned(r) ||
      r >= n ||
      !unsigned(c) ||
      c >= n ||
      seen.has(r * n + c) ||
      (color !== 1 && color !== 2) ||
      !unsigned(dir) ||
      dir > 4 ||
      !unsigned(value)
    )
      return false;
    if (color === 1 && (r === 0 || c === 0 || r === n - 1 || c === n - 1))
      return false;
    if (value > Math.max(0, [0, r, n - 1 - c, n - 1 - r, c][dir] - 1))
      return false;
    seen.add(r * n + c);
  }
  return true;
}

export function validSession(p) {
  return validPuzzle(p) && unsigned(p.session_id) && p.session_id > 0;
}

// The menu and settlement receipt feed the same reward and progress labels.
export function validRewardView(data) {
  const rule = data?.rule;
  return (
    Number.isFinite(data?.balance) &&
    unsigned(data.best_score) &&
    data.best_score <= SIZES.length &&
    unsigned(data.free_daily_limit) &&
    Number.isFinite(data.progress?.earned_today) &&
    unsigned(data.progress.seconds_today) &&
    unsigned(data.progress.rewards_today) &&
    unsigned(data.progress.ip_rewards_today) &&
    Number.isFinite(data.progress.pending_reward) &&
    unsigned(rule?.daily_rewards) &&
    unsigned(rule.min_seconds_per_coin) &&
    Array.isArray(rule.tiers) &&
    rule.tiers.length > 0 &&
    rule.tiers.every(
      (tier) =>
        Number.isInteger(tier?.score) &&
        tier.score >= 1 &&
        tier.score <= SIZES.length &&
        Number.isFinite(tier.coins) &&
        tier.coins > 0,
    )
  );
}

// The server never sends a seed. This mirror is used by the parity fixtures.
function random(seed) {
  return (n) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor((seed * n) / 2 ** 32);
  };
}

const DR = [-1, 0, 1, 0],
  DC = [0, 1, 0, -1];

// The clockwise walk keeps the interior on its right. Each detour adds
// two unused vertices from the same side. The first detour goes inward.
function growLoop(n, reserve, pick) {
  const w = n - 1 - pick(n / 2 - 2),
    h = n - 1 - pick(n / 2 - 2),
    x = pick(n - w + 1),
    y = pick(n - h + 1);
  const path = [];
  for (let c = x; c < x + w - 1; c++) path.push(y * n + c);
  for (let r = y; r < y + h - 1; r++) path.push(r * n + x + w - 1);
  for (let c = x + w - 1; c > x; c--) path.push((y + h - 1) * n + c);
  for (let r = y + h - 1; r > y; r--) path.push(r * n + x);
  const used = new Uint8Array(n * n);
  for (const i of path) used[i] = 1;
  const free = [(w - 2) * (h - 2), n * n - w * h];
  const initial = path.length,
    target = 2 * (Math.floor((3 * n * n) / 10) + 1 + pick(n - 2));
  while (path.length < target) {
    const m = path.length;
    let i = pick(m);
    const side = pick(2);
    const inside = free[0] >= reserve + 2;
    const outside = m !== initial && free[1] >= reserve + 2;
    if (!inside && !outside) break;
    // Rotate the unit step clockwise to find the inner square. Try
    // both sides before advancing, in the same order as the Go walk.
    search: for (let k = 0; k < m; k++) {
      const next = i + 1 === m ? 0 : i + 1;
      const a = path[i],
        b = path[next],
        step = b - a;
      const inward = step === 1 ? n : step === -1 ? -n : step === n ? -1 : 1;
      for (let j = 0; j < 2; j++) {
        const s = side ^ j;
        if (s ? !outside : !inside) continue;
        const delta = s ? -inward : inward;
        if ((delta === 1 && a % n === n - 1) || (delta === -1 && a % n === 0))
          continue;
        const u = a + delta,
          v = b + delta;
        if (u < 0 || u >= n * n || used[u] || used[v]) continue;
        path.splice(i + 1, 0, u, v);
        used[u] = used[v] = 1;
        free[s] -= 2;
        break search;
      }
      i = next;
    }
    if (path.length === m) break;
  }
  return { path, used };
}

function wallClue(i, n, color, a, pick) {
  const wall = { row: Math.floor(i / n), col: i % n, color, dir: 0, value: 0 };
  const first = pick(4);
  for (let k = 0; k < 4; k++) {
    const d = (first + k) % 4,
      dy = DR[d],
      dx = DC[d];
    let r = wall.row,
      c = wall.col,
      length = 0,
      total = 0;
    while (r + dy >= 0 && r + dy < n && c + dx >= 0 && c + dx < n) {
      total +=
        dx === 0
          ? a.vLinks[Math.min(r, r + dy)][c]
          : a.hLinks[r][Math.min(c, c + dx)];
      length++;
      r += dy;
      c += dx;
    }
    if (total > 0) {
      wall.dir = d + 1;
      wall.value = total;
      return wall;
    }
    if (!wall.dir && length >= 3) wall.dir = d + 1;
  }
  if (pick(4) === 0) wall.dir = 0;
  return wall;
}

export function generate(level, seed) {
  if (
    !Number.isInteger(level) ||
    !SIZES[level - 1] ||
    !unsigned(seed) ||
    seed >= 2 ** 32
  )
    return null;
  const n = SIZES[level - 1],
    pick = random(seed),
    reserve = Math.floor((n * n) / 12);
  const { path, used } = growLoop(n, reserve, pick),
    solution = emptyLinks(n);
  for (let j = 0; j < path.length; j++) {
    const i = path[j],
      next = path[(j + 1) % path.length],
      t = Math.min(i, next);
    const links = Math.abs(i - next) === 1 ? solution.hLinks : solution.vLinks;
    links[Math.floor(t / n)][t % n] = 1;
  }
  const cells = [[], []],
    clues = [];
  for (let r = 0; r < n; r++) {
    let side = 1;
    for (let c = n - 1; c >= 0; c--) {
      if (r < n - 1) side ^= solution.vLinks[r][c];
      if (!used[r * n + c]) cells[side].push(r * n + c);
    }
  }
  for (let side = 0; side < 2; side++) {
    const pool = cells[side];
    for (let j = 0; j < reserve; j++) {
      const k = pick(pool.length - j),
        i = pool[k];
      pool[k] = pool[pool.length - j - 1];
      clues.push(wallClue(i, n, side + 1, solution, pick));
    }
  }
  return { puzzle: { level, size: n, clues }, solution };
}

// Inspect the submitted graph independently of the generator. A stored
// replay can be checked for a single cycle even without its original clues.
function graph(n, links) {
  const neighbors = Array.from({ length: n * n }, () => []);
  let count = 0;
  for (const [rows, step] of [
    [links.hLinks, 1],
    [links.vLinks, n],
  ]) {
    for (const [r, row] of rows.entries()) {
      for (const [c, value] of row.entries()) {
        const i = r * n + c,
          j = i + step;
        if (value === 1) {
          neighbors[i].push(j);
          neighbors[j].push(i);
          count++;
        }
      }
    }
  }
  const cycles = [],
    seen = new Uint8Array(n * n);
  for (let i = 0; i < n * n; i++) {
    if (!neighbors[i].length || seen[i]) continue;
    const queue = [i];
    seen[i] = 1;
    for (const v of queue) {
      for (const j of neighbors[v]) {
        if (seen[j]) continue;
        seen[j] = 1;
        queue.push(j);
      }
    }
    if (queue.every((v) => neighbors[v].length === 2)) cycles.push(queue);
  }
  const single =
    count >= 4 && cycles.length === 1 && cycles[0].length === count;
  return { neighbors, cycles, single, count };
}

export function singleLoop(n, links) {
  return validLinks(n, links) && graph(n, links).single;
}

// Count unit edges on the whole ray, including segments beyond other walls.
// Pencil marks never contribute to a count.
function arrowCount({ row: r, col: c, dir }, { hLinks: h, vLinks: v }) {
  let sum = 0;
  if (dir === 1) for (let i = 0; i < r; i++) sum += Number(v[i][c] === 1);
  if (dir === 2)
    for (let i = c; i < h[r].length; i++) sum += Number(h[r][i] === 1);
  if (dir === 3)
    for (let i = r; i < v.length; i++) sum += Number(v[i][c] === 1);
  if (dir === 4) for (let i = 0; i < c; i++) sum += Number(h[r][i] === 1);
  return sum;
}

export function analyze(p, links, allowCrosses = false) {
  if (!validPuzzle(p) || !validLinks(p.size, links, allowCrosses ? 2 : 1))
    return null;
  const { size: n, clues } = p;
  const { neighbors, cycles, single, count } = graph(n, links);
  const conflicts = new Set(),
    inside = new Set(),
    badWalls = new Set(),
    counts = [];
  const multiple = cycles.length > 0 && !single;
  let branch = false,
    open = false,
    excess = false,
    misplaced = false,
    blocked = false;
  for (const [i, edges] of neighbors.entries()) {
    if (edges.length > 2) branch = true;
    if (edges.length === 1) open = true;
    if (edges.length && (edges.length !== 2 || multiple)) conflicts.add(i);
  }
  if (single) {
    // Intersect vertical rays at c + epsilon with horizontal links. This
    // also paints the enclosed free cells when the player closes the loop.
    for (let c = 0; c < n - 1; c++) {
      let parity = 0;
      for (let r = 0; r < n; r++) {
        const i = r * n + c;
        if (parity && !neighbors[i].length) inside.add(i);
        if (links.hLinks[r][c] === 1) parity ^= 1;
      }
    }
  }
  let satisfied = 0;
  for (const [id, wall] of clues.entries()) {
    const i = wall.row * n + wall.col,
      seen = arrowCount(wall, links);
    counts.push(seen);
    const through = neighbors[i].length > 0;
    const wrongSide = single && inside.has(i) !== (wall.color === 1);
    if (through) blocked = true;
    if (wrongSide) misplaced = true;
    if (seen > wall.value) excess = true;
    if (
      through ||
      wrongSide ||
      seen > wall.value ||
      (single && seen !== wall.value)
    ) {
      badWalls.add(id);
      conflicts.add(i);
    } else if (single) satisfied++;
  }
  return {
    solved: single && !conflicts.size,
    single,
    branch,
    open,
    multiple,
    blocked,
    excess,
    misplaced,
    conflicts,
    inside,
    badWalls,
    counts,
    satisfied,
    total: clues.length,
    count,
  };
}

export function verify(p, links) {
  return analyze(p, links)?.solved === true;
}
