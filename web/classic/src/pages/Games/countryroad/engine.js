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
  return Array.from({ length: rows }, () => Array(cols).fill(0));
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

function adjacent(i, n) {
  return [
    i < n ? -1 : i - n,
    i >= n * (n - 1) ? -1 : i + n,
    i % n === 0 ? -1 : i - 1,
    i % n === n - 1 ? -1 : i + 1,
  ];
}

export function validPuzzle(p) {
  const n = p?.size,
    k = p?.clues?.length;
  if (
    !SIZES.includes(n) ||
    !Number.isInteger(p.level) ||
    SIZES[p.level - 1] !== n ||
    !Array.isArray(p.clues) ||
    k < 2 ||
    k > n * n ||
    !validMatrix(p.regions, n, n, k - 1)
  )
    return false;
  const seen = new Uint8Array(n * n),
    found = new Set();
  for (let i = 0; i < n * n; i++) {
    if (seen[i]) continue;
    const id = p.regions[Math.floor(i / n)][i % n];
    if (found.has(id)) return false;
    found.add(id);
    const queue = [i];
    seen[i] = 1;
    for (const cell of queue) {
      for (const j of adjacent(cell, n)) {
        if (j < 0 || seen[j] || p.regions[Math.floor(j / n)][j % n] !== id)
          continue;
        queue.push(j);
        seen[j] = 1;
      }
    }
    if (!unsigned(p.clues[id]) || p.clues[id] > queue.length) return false;
  }
  return found.size === k;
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

function growLoop(n, pick) {
  const w = n - pick(3),
    h = n - pick(3),
    x = pick(n - w + 1),
    y = pick(n - h + 1);
  const path = [];
  for (let c = x; c < x + w - 1; c++) path.push(y * n + c);
  for (let r = y; r < y + h - 1; r++) path.push(r * n + x + w - 1);
  for (let c = x + w - 1; c > x; c--) path.push((y + h - 1) * n + c);
  for (let r = y + h - 1; r > y; r--) path.push(r * n + x);
  const used = new Uint8Array(n * n);
  for (const i of path) used[i] = 1;
  const low = Math.ceil((3 * n * n) / 10),
    high = Math.floor((2 * n * n) / 5);
  const target = 2 * (low + pick(high - low + 1));
  while (path.length < target) {
    const m = path.length,
      offset = pick(m),
      side = pick(2);
    for (let k = 0; k < 2 * m; k++) {
      const i = (offset + Math.floor(k / 2)) % m,
        a = path[i],
        b = path[(i + 1) % m];
      const dir =
        ((side + k) % 2) + (Math.floor(a / n) === Math.floor(b / n) ? 0 : 2);
      const u = adjacent(a, n)[dir],
        v = adjacent(b, n)[dir];
      if (u < 0 || v < 0 || used[u] || used[v]) continue;
      path.splice(i + 1, 0, u, v);
      used[u] = used[v] = 1;
      break;
    }
    if (path.length === m) break;
  }
  const m = path.length;
  let turns = 0;
  for (let i = 0; i < m; i++)
    if (path[(i + m - 1) % m] + path[(i + 1) % m] !== 2 * path[i]) turns++;
  return m >= 2 * low && turns >= 2 * n ? path : null;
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
    pick = random(seed);
  let path;
  for (let attempt = 0; attempt < 16 && !path; attempt++)
    path = growLoop(n, pick);
  if (!path) path = growLoop(n, random(0));
  const solution = emptyLinks(n),
    cells = Array(n * n).fill(-1),
    lengths = [];
  const offset = pick(path.length);
  let left = 0;
  for (let i = 0; i < path.length; i++) {
    const u = path[(i + offset) % path.length],
      v = path[(i + offset + 1) % path.length];
    if (!left) {
      left = Math.min(1 + pick(4), path.length - i);
      lengths.push(left);
    }
    cells[u] = lengths.length - 1;
    left--;
    const t = Math.min(u, v);
    const links =
      Math.floor(u / n) === Math.floor(v / n)
        ? solution.hLinks
        : solution.vLinks;
    links[Math.floor(t / n)][t % n] = 1;
  }
  // A single reservoir sample assigns the whole unvisited component.
  for (let i = 0; i < cells.length; i++) {
    if (cells[i] !== -1) continue;
    const queue = [i];
    cells[i] = -2;
    let room = 0,
      contacts = 0;
    for (const cell of queue) {
      for (const j of adjacent(cell, n)) {
        if (j < 0) continue;
        if (cells[j] === -1) {
          cells[j] = -2;
          queue.push(j);
        } else if (cells[j] >= 0 && pick(++contacts) === 0) room = cells[j];
      }
    }
    for (const j of queue) cells[j] = room;
  }
  const k = lengths.length,
    labels = Array(k).fill(0);
  for (let i = 0; i < k; i++) {
    const j = pick(i + 1);
    labels[i] = labels[j];
    labels[j] = i;
  }
  const regions = matrix(n, n),
    clues = Array(k).fill(0);
  for (let i = 0; i < cells.length; i++)
    regions[Math.floor(i / n)][i % n] = labels[cells[i]];
  let reveal = Math.floor((k * 62 + 50) / 100);
  for (let i = 0; i < k; i++) {
    if (pick(k - i) < reveal) {
      clues[labels[i]] = lengths[i];
      reveal--;
    }
  }
  return { puzzle: { level, size: n, regions, clues }, solution };
}

// Inspect the submitted graph independently of the generator. A stored
// replay can be checked for a single cycle even without its original clues.
function graph(n, links) {
  const neighbors = Array.from({ length: n * n }, () => []);
  const free = Array(n * n).fill(0);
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
        } else if (!value) {
          free[i]++;
          free[j]++;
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
  return { neighbors, free, cycles, single, count };
}

export function singleLoop(n, links) {
  return validLinks(n, links) && graph(n, links).single;
}

export function analyze(p, links, allowCrosses = false) {
  if (!validPuzzle(p) || !validLinks(p.size, links, allowCrosses ? 2 : 1))
    return null;
  const { size: n, regions, clues } = p;
  const { neighbors, free, cycles, single, count } = graph(n, links);
  const ids = regions.flat(),
    visits = clues.map(() => 0),
    unfinished = new Uint8Array(clues.length),
    crossings = clues.map(() => 0);
  const conflicts = new Set(),
    badRooms = new Set();
  let branch = false,
    excess = false,
    reentry = false,
    emptyPair = false;
  for (const [i, edges] of neighbors.entries()) {
    if (!edges.length) continue;
    const id = ids[i];
    visits[id]++;
    if (edges.length !== 2) unfinished[id] = 1;
    if (edges.length > 2) {
      conflicts.add(i);
      branch = true;
    }
    for (const j of edges) if (ids[j] !== id) crossings[id]++;
  }
  const multiple = cycles.length > 0 && !single;
  if (multiple)
    for (const cycle of cycles) for (const i of cycle) conflicts.add(i);

  const complete = new Set();
  for (const [id, k] of clues.entries()) {
    if (k && visits[id] > k) excess = true;
    if (crossings[id] > 2) reentry = true;
    // Two crossings can still be loose ends while drawing. Once every
    // visited cell has degree two, any extra segment must be a separate
    // closed cycle, already marked as a conflict above.
    if (!unfinished[id] && crossings[id] === 2 && (!k || visits[id] === k))
      complete.add(id);
    else if (single || crossings[id] > 2 || (k && visits[id] > k))
      badRooms.add(id);
  }
  // While drawing, blanks are provisional. Warn only for forced blanks
  // (excluded edges or a full quota), or when the loop has closed.
  const empty = neighbors.map(
    (edges, i) =>
      !edges.length &&
      (single ||
        free[i] < 2 ||
        (clues[ids[i]] > 0 && visits[ids[i]] >= clues[ids[i]])),
  );
  for (let i = 0; i < n * n; i++) {
    if (badRooms.has(ids[i])) conflicts.add(i);
    if (!empty[i]) continue;
    for (const j of adjacent(i, n)) {
      if (j > i && empty[j] && ids[j] !== ids[i]) {
        conflicts.add(i).add(j);
        emptyPair = true;
      }
    }
  }
  for (const i of conflicts) badRooms.add(ids[i]);
  for (const id of badRooms) complete.delete(id);
  return {
    solved: single && !conflicts.size,
    visits,
    crossings,
    conflicts,
    badRooms,
    branch,
    multiple,
    reentry,
    excess,
    emptyPair,
    single,
    satisfied: complete.size,
    total: clues.length,
    count,
  };
}

export function verify(p, links) {
  return analyze(p, links)?.solved === true;
}
