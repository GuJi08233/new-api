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
  const grid = Array(rows);
  for (let i = 0; i < rows; i++) grid[i] = Array(cols).fill(0);
  return grid;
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

const N = 1,
  E = 2,
  S = 4,
  W = 8;
export const PORT = { N, E, S, W };

function boundary(r, c, n) {
  return (
    (r === 0 ? N : 0) |
    (c === n - 1 ? E : 0) |
    (r === n - 1 ? S : 0) |
    (c === 0 ? W : 0)
  );
}

function onBoard(cell, p) {
  return (
    unsigned(cell?.row) &&
    cell.row < p.size &&
    unsigned(cell.col) &&
    cell.col < p.size &&
    p.rowClues[cell.row] > 0 &&
    p.colClues[cell.col] > 0
  );
}

export function validPuzzle(p) {
  const n = p?.size;
  if (
    !SIZES.includes(n) ||
    !Number.isInteger(p.level) ||
    SIZES[p.level - 1] !== n ||
    !Array.isArray(p.rowClues) ||
    p.rowClues.length !== n ||
    !Array.isArray(p.colClues) ||
    p.colClues.length !== n ||
    !Array.isArray(p.givens) ||
    p.givens.length > n * n
  )
    return false;
  let rows = 0,
    cols = 0;
  for (let i = 0; i < n; i++) {
    const r = p.rowClues[i],
      c = p.colClues[i];
    if (!unsigned(r) || r > n || !unsigned(c) || c > n) return false;
    rows += r;
    cols += c;
  }
  if (rows !== cols || rows < 2) return false;
  const ports = new Uint8Array(n * n);
  for (const station of [p.start, p.end]) {
    if (!onBoard(station, p) || Object.keys(station).length !== 3) return false;
    const { row, col, side } = station,
      i = row * n + col;
    if (
      ports[i] ||
      typeof side !== 'string' ||
      !Object.hasOwn(PORT, side) ||
      !(boundary(row, col, n) & PORT[side])
    )
      return false;
    ports[i] = PORT[side];
  }
  const fixed = new Uint8Array(n * n);
  for (const g of p.givens) {
    if (
      !onBoard(g, p) ||
      Object.keys(g).length !== 3 ||
      ![3, 5, 6, 9, 10, 12].includes(g.mask)
    )
      return false;
    const i = g.row * n + g.col;
    if (fixed[i] || (boundary(g.row, g.col, n) & g.mask) !== ports[i])
      return false;
    fixed[i] = g.mask;
  }
  for (const { row, col, mask } of p.givens) {
    const i = row * n + col;
    if (col + 1 < n && fixed[i + 1] && !!(mask & E) !== !!(fixed[i + 1] & W))
      return false;
    if (row + 1 < n && fixed[i + n] && !!(mask & S) !== !!(fixed[i + n] & N))
      return false;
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

// Keep the draw order and integer rounding in sync with pkg/tracks.
function route(n, pick) {
  const from = (1 + pick(n - 2)) * n;
  let to = (1 + pick(n - 2)) * n + n - 1;
  if (!pick(2)) to = (n - 1) * n + n / 2 + pick(n / 2 - 1);
  const path = new Uint8Array(n * n),
    used = new Uint8Array(n * n);
  let length = 0;
  for (let i = from; ;) {
    path[length++] = i;
    used[i] = 1;
    if (i === to) break;
    const dx = (to % n) - (i % n),
      dy = Math.floor(to / n) - Math.floor(i / n);
    if (pick(dx + Math.abs(dy)) < dx) i++;
    else i += dy > 0 ? n : -n;
  }
  const low = Math.ceil((38 * n * n) / 100),
    high = Math.floor((68 * n * n) / 100);
  let target = low + pick(high - low + 1);
  if ((target - length) % 2) target += target === high ? -1 : 1;
  while (length < target) {
    const m = length,
      offset = pick(m - 1),
      side = pick(2);
    for (let k = 0; k < 2 * (m - 1); k++) {
      const i = (offset + Math.floor(k / 2)) % (m - 1),
        a = path[i],
        b = path[i + 1];
      let d = 1 - 2 * ((side + k) % 2);
      if (Math.abs(a - b) === 1) d *= n;
      else if ((a % n) + d < 0 || (a % n) + d >= n) continue;
      const u = a + d,
        v = b + d;
      if (u < 0 || u >= n * n || used[u] || used[v]) continue;
      path.copyWithin(i + 3, i + 1, m);
      path[i + 1] = u;
      path[i + 2] = v;
      length += 2;
      used[u] = used[v] = 1;
      break;
    }
    if (length === m) break;
  }
  let turns = 0;
  for (let i = 1; i < length - 1; i++)
    if (path[i - 1] + path[i + 1] !== 2 * path[i]) turns++;
  return length >= low && turns >= n ? path.subarray(0, length) : null;
}

function maskAt({ hLinks: h, vLinks: v }, r, c) {
  return (
    (v[r - 1]?.[c] === 1 ? N : 0) |
    (h[r][c] === 1 ? E : 0) |
    (v[r]?.[c] === 1 ? S : 0) |
    (h[r][c - 1] === 1 ? W : 0)
  );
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
  for (let attempt = 0; attempt < 12 && !path; attempt++) path = route(n, pick);
  if (!path) {
    path = [];
    for (let c = 0; c < n; c++)
      for (let j = 0; j < n / 2; j++)
        path.push((c % 2 ? n / 2 - j : 1 + j) * n + c);
  }
  let startSide = 'W',
    endSide = path.at(-1) % n === n - 1 ? 'E' : 'S';
  if (pick(2)) {
    for (let k = 0; k < path.length; k++) {
      const i = path[k];
      path[k] = (i % n) * n + Math.floor(i / n);
    }
    startSide = 'N';
    endSide = endSide === 'S' ? 'E' : 'S';
  }
  const start = {
      row: Math.floor(path[0] / n),
      col: path[0] % n,
      side: startSide,
    },
    end = {
      row: Math.floor(path.at(-1) / n),
      col: path.at(-1) % n,
      side: endSide,
    },
    rowClues = Array(n).fill(0),
    colClues = Array(n).fill(0),
    givens = [],
    solution = emptyLinks(n);
  for (let k = 0; k < path.length; k++) {
    const i = path[k];
    rowClues[Math.floor(i / n)]++;
    colClues[i % n]++;
    if (!k) continue;
    const j = path[k - 1],
      t = Math.min(i, j);
    const links = Math.abs(i - j) === 1 ? solution.hLinks : solution.vLinks;
    links[Math.floor(t / n)][t % n] = 1;
  }
  const count = level + 1 + pick(2);
  for (let k = 0; k < count; k++) {
    const lo = Math.floor((k * (path.length - 2)) / count),
      hi = Math.floor(((k + 1) * (path.length - 2)) / count);
    const i = path[1 + lo + pick(hi - lo)],
      row = Math.floor(i / n),
      col = i % n;
    givens.push({ row, col, mask: maskAt(solution, row, col) });
  }
  givens.sort((a, b) => a.row * n + a.col - b.row * n - b.col);
  return {
    puzzle: { level, size: n, rowClues, colClues, start, end, givens },
    solution,
  };
}

// A prelaid tile fixes both ends of every incident link. External station
// ports are implicit and never enter a submitted matrix.
export function initialLinks({ size: n, givens }) {
  const links = emptyLinks(n);
  for (const { row: r, col: c, mask: m } of givens) {
    if (r && m & N) links.vLinks[r - 1][c] = 1;
    if (c < n - 1 && m & E) links.hLinks[r][c] = 1;
    if (r < n - 1 && m & S) links.vLinks[r][c] = 1;
    if (c && m & W) links.hLinks[r][c - 1] = 1;
  }
  return links;
}

// Walk a nonbranching component from an endpoint and count every visit.
// A cycle has no exit, so always bound traversal by the board area.
function walk(masks, n, start, end, entry) {
  let i = start;
  for (let count = 1; count <= n * n; count++) {
    if (i === end) return count;
    switch (masks[i] & ~entry) {
      case N:
        i -= n;
        entry = S;
        break;
      case E:
        i++;
        entry = W;
        break;
      case S:
        i += n;
        entry = N;
        break;
      case W:
        i--;
        entry = E;
        break;
      default:
        return 0;
    }
  }
  return 0;
}

const degrees = [0, 1, 1, 2, 1, 2, 2, 3, 1, 2, 2, 3, 2, 3, 3, 4];

// Receipts contain links but no board. Check that they describe just one
// simple path between two distinct boundary cells before offering a retry.
export function singlePath(n, links) {
  if (!validLinks(n, links)) return false;
  const masks = new Uint8Array(n * n),
    ends = [];
  let count = 0;
  for (let i = 0; i < masks.length; i++) {
    const r = Math.floor(i / n),
      c = i % n,
      m = maskAt(links, r, c);
    if (!m) continue;
    if (degrees[m] > 2) return false;
    if (degrees[m] === 1) {
      if (!boundary(r, c, n)) return false;
      ends.push(i);
    }
    masks[i] = m;
    count++;
  }
  return ends.length === 2 && walk(masks, n, ends[0], ends[1], 0) === count;
}

export function analyze(p, links, allowCrosses = false) {
  if (!validPuzzle(p) || !validLinks(p.size, links, allowCrosses ? 2 : 1))
    return null;
  const { size: n, start, end } = p,
    a = start.row * n + start.col,
    b = end.row * n + end.col;
  const masks = new Uint8Array(n * n),
    rows = Array(n).fill(0),
    cols = Array(n).fill(0);
  masks[a] = PORT[start.side];
  masks[b] = PORT[end.side];
  const conflicts = new Set();
  let count = 0,
    branch = false,
    deadEnd = false,
    cycle = false,
    mismatch = false;
  for (let i = 0; i < masks.length; i++) {
    const r = Math.floor(i / n),
      c = i % n;
    masks[i] |= maskAt(links, r, c);
    if (!masks[i]) continue;
    count++;
    rows[r]++;
    cols[c]++;
    const deg = degrees[masks[i]];
    if (deg === 2) continue;
    conflicts.add(i);
    if (deg > 2) branch = true;
    else deadEnd = true;
  }
  for (const g of p.givens) {
    const i = g.row * n + g.col;
    if (masks[i] !== g.mask) {
      mismatch = true;
      conflicts.add(i);
    }
  }
  // Even while the main path is unfinished, highlight sealed components
  // that can no longer join it without removing an edge.
  const seen = new Uint8Array(n * n);
  for (let i = 0; i < masks.length; i++) {
    if (!masks[i] || seen[i]) continue;
    const queue = [i];
    seen[i] = 1;
    let closed = true;
    for (const v of queue) {
      const m = masks[v];
      if (v === a || v === b || degrees[m] !== 2) closed = false;
      const internal = m & ~boundary(Math.floor(v / n), v % n, n);
      for (let d = 0; d < 4; d++) {
        if (!(internal & (1 << d))) continue;
        const j = v + [-n, 1, n, -1][d];
        if (seen[j]) continue;
        seen[j] = 1;
        queue.push(j);
      }
    }
    if (closed) {
      cycle = true;
      for (const v of queue) conflicts.add(v);
    }
  }
  const excess =
    rows.some((v, i) => v > p.rowClues[i]) ||
    cols.some((v, i) => v > p.colClues[i]);
  const satisfied =
    rows.filter((v, i) => v === p.rowClues[i]).length +
    cols.filter((v, i) => v === p.colClues[i]).length;
  const single =
    !branch && !deadEnd && walk(masks, n, a, b, PORT[start.side]) === count;
  return {
    solved: single && !mismatch && satisfied === 2 * n,
    single,
    branch,
    deadEnd,
    cycle,
    mismatch,
    excess,
    conflicts,
    masks,
    rows,
    cols,
    count,
    satisfied,
    total: 2 * n,
  };
}

export function verify(p, links) {
  return analyze(p, links)?.solved === true;
}
