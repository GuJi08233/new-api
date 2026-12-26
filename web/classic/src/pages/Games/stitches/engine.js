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

export const SIZES = [5, 7, 9];
const MAX_CELLS = SIZES.at(-1) ** 2;

function unsigned(x) {
  return Number.isSafeInteger(x) && x >= 0 && !Object.is(x, -0);
}

function pairKey(a, b) {
  return Math.min(a, b) * MAX_CELLS + Math.max(a, b);
}

export function validPuzzle(p) {
  const n = p?.size;
  if (
    !SIZES.includes(n) ||
    !Number.isInteger(p.level) ||
    SIZES[p.level - 1] !== n
  )
    return false;
  const { regions, rowCounts, colCounts } = p;
  if (!Array.isArray(regions) || regions.length !== n) return false;
  for (const row of regions) {
    if (!Array.isArray(row) || row.length !== n) return false;
    for (const id of row) if (!unsigned(id) || id >= n * n) return false;
  }
  const seen = new Set(),
    labels = new Set(),
    pairs = new Set();
  for (let i = 0; i < n * n; i++) {
    if (seen.has(i)) continue;
    const id = regions[Math.floor(i / n)][i % n];
    if (labels.has(id)) return false;
    labels.add(id);
    const queue = [i];
    seen.add(i);
    for (const v of queue) {
      const r = Math.floor(v / n),
        c = v % n;
      for (const [y, x] of [
        [r - 1, c],
        [r + 1, c],
        [r, c - 1],
        [r, c + 1],
      ]) {
        const other = regions[y]?.[x];
        if (other === undefined) continue;
        const j = y * n + x;
        if (other !== id) pairs.add(pairKey(id, other));
        else if (!seen.has(j)) {
          seen.add(j);
          queue.push(j);
        }
      }
    }
  }
  if (!pairs.size) return false;
  for (const counts of [rowCounts, colCounts]) {
    if (!Array.isArray(counts) || counts.length !== n) return false;
    let total = 0;
    for (const count of counts) {
      if (!unsigned(count) || count > n) return false;
      total += count;
    }
    if (total !== 2 * pairs.size) return false;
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

// Multi-source flood, shuffling each distance layer in Go encounter order.
function grow(n, patches, pick) {
  const cells = Array(n * n).fill(-1);
  const order = Array.from({ length: n * n }, (_, i) => i);
  const queue = [];
  for (let left = n * n; left > 0 && queue.length < patches; left--) {
    const k = pick(left),
      i = order[k];
    order[k] = order[left - 1];
    if (
      cells[i - n] >= 0 ||
      cells[i + n] >= 0 ||
      (i % n > 0 && cells[i - 1] >= 0) ||
      (i % n < n - 1 && cells[i + 1] >= 0)
    )
      continue;
    cells[i] = queue.length;
    queue.push(i);
  }
  if (queue.length < patches) return null;
  for (let head = 0; head < queue.length;) {
    const end = queue.length;
    for (; head < end; head++) {
      const k = head + pick(end - head);
      [queue[head], queue[k]] = [queue[k], queue[head]];
      const i = queue[head];
      for (const j of [i - n, i + n, i - 1, i + 1]) {
        if (
          cells[j] !== -1 ||
          (Math.floor(j / n) !== Math.floor(i / n) && j % n !== i % n)
        )
          continue;
        cells[j] = cells[i];
        queue.push(j);
      }
    }
  }
  return cells;
}

function match(n, cells, pick) {
  const byPair = new Map();
  for (let i = 0; i < n * n; i++) {
    for (const j of [i + 1, i + n]) {
      if (j >= n * n || (j === i + 1 && j % n === 0) || cells[i] === cells[j])
        continue;
      const key = pairKey(cells[i], cells[j]);
      if (!byPair.has(key)) byPair.set(key, []);
      byPair.get(key).push([i, j]);
    }
  }
  const seams = [...byPair.values()].sort((a, b) => a.length - b.length);
  const count = seams.length;
  if (count * 5 < n * n || seams[Math.floor(count / 2)].length < 2) return null;
  let budget = count * 3;
  const used = Array(n * n).fill(false),
    answer = [];
  function assign(s, horizontal) {
    if (s === count) return horizontal >= 2 && count - horizontal >= 2;
    if (!budget) return false;
    budget--;
    const edges = seams[s],
      start = pick(edges.length);
    for (let offset = 0; offset < edges.length; offset++) {
      const [i, j] = edges[(start + offset) % edges.length];
      if (used[i] || used[j]) continue;
      used[i] = used[j] = true;
      answer[s] = [Math.floor(i / n), i % n, Math.floor(j / n), j % n];
      if (assign(s + 1, horizontal + Number(j === i + 1))) return true;
      used[i] = used[j] = false;
    }
    return false;
  }
  return assign(0, 0) ? answer : null;
}

export function generate(level, seed) {
  if (
    !Number.isInteger(level) ||
    !SIZES[level - 1] ||
    !unsigned(seed) ||
    seed >= 2 ** 32
  )
    return null;
  const n = SIZES[level - 1];
  let pick = random(seed);
  for (let attempt = 0; attempt <= 48; attempt++) {
    if (attempt === 48) pick = random(9);
    const cells = grow(n, [4, 7, 10][level - 1] + pick(2), pick);
    if (!cells) continue;
    const solution = match(n, cells, pick);
    if (!solution) continue;
    const regions = Array.from({ length: n }, (_, r) =>
      cells.slice(r * n, (r + 1) * n),
    );
    const rowCounts = Array(n).fill(0),
      colCounts = Array(n).fill(0);
    for (const [r, c, y, x] of solution) {
      rowCounts[r]++;
      rowCounts[y]++;
      colCounts[c]++;
      colCounts[x]++;
    }
    return {
      puzzle: { level, size: n, regions, rowCounts, colCounts },
      solution,
    };
  }
  return null;
}

// Drafts may contain conflicting stitches, but never malformed geometry.
export function validEdges(n, edges) {
  if (
    !SIZES.includes(n) ||
    !Array.isArray(edges) ||
    edges.length > 2 * n * (n - 1)
  )
    return false;
  const seen = new Set();
  for (const edge of edges) {
    if (!Array.isArray(edge) || edge.length !== 4) return false;
    for (const v of edge) if (!unsigned(v) || v >= n) return false;
    const [r, c, y, x] = edge;
    if (Math.abs(r - y) + Math.abs(c - x) !== 1) return false;
    const key = pairKey(r * n + c, y * n + x);
    if (seen.has(key)) return false;
    seen.add(key);
  }
  return true;
}

// Count occupied cells, even when two provisional stitches share a hole.
export function analyze(puzzle, stitches) {
  if (!validPuzzle(puzzle) || !validEdges(puzzle.size, stitches))
    return { solved: false };
  const { size: n, regions, rowCounts, colCounts } = puzzle;
  const rows = Array(n).fill(0),
    cols = Array(n).fill(0);
  const holes = Array(n * n).fill(0);
  const pairs = new Map(),
    conflicts = new Set();
  let overlap = false,
    duplicate = false;
  for (const [r, c, y, x] of stitches) {
    if (regions[r][c] === regions[y][x]) return { solved: false };
    const pair = pairKey(regions[r][c], regions[y][x]);
    if (pairs.has(pair)) duplicate = true;
    pairs.set(pair, (pairs.get(pair) || 0) + 1);
    for (const i of [r * n + c, y * n + x]) {
      if (++holes[i] > 1) overlap = true;
      else {
        rows[Math.floor(i / n)]++;
        cols[i % n]++;
      }
    }
  }
  const excess = rows.some(
    (count, i) => count > rowCounts[i] || cols[i] > colCounts[i],
  );
  for (const [r, c, y, x] of stitches) {
    const a = r * n + c,
      b = y * n + x;
    if (
      holes[a] > 1 ||
      holes[b] > 1 ||
      pairs.get(pairKey(regions[r][c], regions[y][x])) > 1 ||
      rows[r] > rowCounts[r] ||
      rows[y] > rowCounts[y] ||
      cols[c] > colCounts[c] ||
      cols[x] > colCounts[x]
    )
      conflicts.add(a).add(b);
  }
  const total = rowCounts.reduce((sum, v) => sum + v, 0) / 2;
  const satisfied = [...pairs.values()].filter((count) => count === 1).length;
  const solved =
    !conflicts.size &&
    satisfied === total &&
    rows.every((v, i) => v === rowCounts[i] && cols[i] === colCounts[i]);
  return {
    rows,
    cols,
    holes,
    conflicts,
    overlap,
    duplicate,
    excess,
    satisfied,
    total,
    solved,
  };
}

export function verify(puzzle, stitches) {
  return analyze(puzzle, stitches).solved;
}
