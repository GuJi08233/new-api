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

export function blankGrid(size) {
  const grid = new Array(size);
  for (let r = 0; r < size; r++) grid[r] = Array(size).fill(0);
  return grid;
}

function random(seed) {
  return (n) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor((seed * n) / 2 ** 32);
  };
}

const dr = [-1, 0, 1, 0];
const dc = [0, 1, 0, -1];

// Mirror the frontier order and random draws in pkg/creek/generate.go.
// Favor new rows and columns, then narrow branches with one wet neighbor.
function grow(grid, pick) {
  const n = grid.length;
  for (const row of grid) row.fill(1);
  const wetRow = new Uint8Array(n);
  const wetCol = new Uint8Array(n);
  const frontier = new Uint8Array(n * n);
  const neighbors = new Uint8Array(n * n);
  frontier[0] = (1 + pick(n - 2)) * n + 1 + pick(n - 2);
  let length = 1;
  const target = Math.floor((n * n * (47 + pick(18)) + 50) / 100);
  for (let count = 0; count < target; count++) {
    let k = pick(length);
    for (let trial = 0; trial < 2; trial++) {
      const i = frontier[k];
      if (!wetRow[Math.floor(i / n)] || !wetCol[i % n]) break;
      const j = pick(length);
      const next = frontier[j];
      if (
        !wetRow[Math.floor(next / n)] ||
        !wetCol[next % n] ||
        neighbors[next] < neighbors[i]
      )
        k = j;
    }
    const i = frontier[k];
    frontier[k] = frontier[--length];
    const row = Math.floor(i / n);
    const col = i % n;
    grid[row][col] = 0;
    wetRow[row]++;
    wetCol[col]++;
    for (let d = 0; d < 4; d++) {
      const r = row + dr[d];
      const c = col + dc[d];
      if (r < 0 || r >= n || c < 0 || c >= n || grid[r][c] === 0) continue;
      const j = r * n + c;
      if (neighbors[j] === 0) frontier[length++] = j;
      neighbors[j]++;
    }
  }
  let open = 0;
  for (let i = 0; i < n; i++) {
    if (wetRow[i] === 0 || wetCol[i] === 0) return false;
    if (wetRow[i] === n) open++;
    if (wetCol[i] === n) open++;
  }
  return open <= 1;
}

function balancedClues(grid, clues) {
  const n = grid.length;
  for (const row of clues) row.fill(0);
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (!grid[r][c]) continue;
      clues[r][c]++;
      clues[r + 1][c]++;
      clues[r][c + 1]++;
      clues[r + 1][c + 1]++;
    }
  }
  let kinds = 0;
  for (let r = 0; r <= n; r++) {
    for (let c = 0; c <= n; c++) {
      const k = clues[r][c];
      kinds |= 1 << k;
      if (
        (k === 0 || k === 4) &&
        r >= 2 &&
        c >= 2 &&
        r < n &&
        c < n &&
        clues[r][c - 1] === k &&
        clues[r - 1][c] === k &&
        clues[r - 1][c - 1] === k
      )
        return false;
    }
  }
  return (kinds & 15) === 15;
}

export function generate(level, seed) {
  if (
    !Number.isInteger(level) ||
    level < 1 ||
    level > SIZES.length ||
    !Number.isInteger(seed) ||
    seed < 0 ||
    seed >= 2 ** 32 ||
    Object.is(seed, -0)
  )
    return null;
  const n = SIZES[level - 1];
  const v = n + 1;
  const solution = blankGrid(n);
  const clues = blankGrid(v);
  const pick = random(seed);
  const retries = 8;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const source = attempt === retries ? random(0) : pick;
    if (grow(solution, source) && balancedClues(solution, clues)) break;
  }
  const order = new Uint8Array(v * v);
  for (let i = 0; i < order.length; i++) {
    const j = pick(i + 1);
    order[i] = order[j];
    order[j] = i;
  }
  let remaining = [21, 26, 30][level - 1];
  const keep = new Uint8Array(v * v);
  const rows = new Uint8Array(v);
  const cols = new Uint8Array(v);
  const kinds = new Uint8Array(5);
  for (const i of order) {
    const r = Math.floor(i / v);
    const c = i % v;
    const k = clues[r][c];
    if (!kinds[k] || !rows[r] || !cols[c]) {
      kinds[k] = rows[r] = cols[c] = keep[i] = 1;
      remaining--;
    }
  }
  for (const i of order) {
    if (keep[i]) continue;
    if (remaining > 0) remaining--;
    else clues[Math.floor(i / v)][i % v] = -1;
  }
  return { puzzle: { level, size: n, clues }, solution };
}

export function validPuzzle(puzzle) {
  const n = puzzle?.size;
  if (
    !Number.isInteger(puzzle?.level) ||
    !SIZES.includes(n) ||
    SIZES[puzzle.level - 1] !== n ||
    !Array.isArray(puzzle.clues) ||
    puzzle.clues.length !== n + 1
  )
    return false;
  let visible = false;
  for (let r = 0; r <= n; r++) {
    const row = puzzle.clues[r];
    if (!Array.isArray(row) || row.length !== n + 1) return false;
    for (let c = 0; c <= n; c++) {
      const k = row[c];
      const capacity =
        (r === 0 || r === n ? 1 : 2) * (c === 0 || c === n ? 1 : 2);
      if (!Number.isInteger(k) || Object.is(k, -0) || k < -1 || k > capacity)
        return false;
      if (k >= 0) visible = true;
    }
  }
  return visible;
}

function sessionShape(value, count) {
  return (
    !Array.isArray(value) &&
    Number.isSafeInteger(value?.session_id) &&
    value.session_id > 0 &&
    Object.keys(value).length === count
  );
}

export function validSession(value) {
  return sessionShape(value, 4) && validPuzzle(value);
}

export function validMarks(grid, n, binary = false) {
  if (!SIZES.includes(n) || !Array.isArray(grid) || grid.length !== n)
    return false;
  for (const row of grid) {
    if (!Array.isArray(row) || row.length !== n) return false;
    for (const cell of row) {
      if (!Object.is(cell, 0) && cell !== 1 && (binary || cell !== 2))
        return false;
    }
  }
  return true;
}

export function parseDraft(value) {
  return sessionShape(value, 2) && validMarks(value.marks, value.marks?.length)
    ? { session_id: value.session_id, marks: value.marks }
    : null;
}

// Find every water component independently of the generator. The largest
// stays unmarked even when a tiny pool occupies the first cell in row order.
function water(grid) {
  const n = grid.length;
  const seen = new Uint8Array(n * n);
  const islands = new Set();
  let largest = [];
  let white = 0;
  for (let start = 0; start < n * n; start++) {
    if (seen[start] || grid[Math.floor(start / n)][start % n] !== 0) continue;
    const queue = [start];
    seen[start] = 1;
    for (let head = 0; head < queue.length; head++) {
      const i = queue[head];
      for (let d = 0; d < 4; d++) {
        const r = Math.floor(i / n) + dr[d];
        const c = (i % n) + dc[d];
        const j = r * n + c;
        if (r < 0 || r >= n || c < 0 || c >= n || seen[j] || grid[r][c] !== 0)
          continue;
        seen[j] = 1;
        queue.push(j);
      }
    }
    white += queue.length;
    const smaller = queue.length > largest.length ? largest : queue;
    for (const i of smaller) islands.add(i);
    if (queue.length > largest.length) largest = queue;
  }
  return { white, islands };
}

export function validReplay(payload) {
  if (
    !sessionShape(payload, 2) ||
    !validMarks(payload.grid, payload.grid?.length, true)
  )
    return false;
  const { white, islands } = water(payload.grid);
  // Every generated puzzle contains a 3. An empty draft cannot be a replay.
  return white > 0 && white < payload.grid.length ** 2 && islands.size === 0;
}

export function analyze(puzzle, grid) {
  if (!validPuzzle(puzzle) || !validMarks(grid, puzzle.size, true))
    return { solved: false, islands: new Set(), excess: new Set(), counts: [] };
  const n = puzzle.size;
  const { white, islands } = water(grid);
  const counts = blankGrid(n + 1);
  const excess = new Set();
  let cluesSatisfied = 0;
  let cluesTotal = 0;
  for (let vr = 0; vr <= n; vr++) {
    for (let vc = 0; vc <= n; vc++) {
      const k = puzzle.clues[vr][vc];
      if (k < 0) continue;
      let count = 0;
      for (let r = Math.max(0, vr - 1); r < Math.min(n, vr + 1); r++)
        for (let c = Math.max(0, vc - 1); c < Math.min(n, vc + 1); c++)
          count += grid[r][c];
      counts[vr][vc] = count;
      cluesTotal++;
      if (count === k) cluesSatisfied++;
      if (count > k) excess.add(vr * (n + 1) + vc);
    }
  }
  const solved =
    white > 0 && islands.size === 0 && cluesSatisfied === cluesTotal;
  return { solved, counts, cluesSatisfied, cluesTotal, white, islands, excess };
}

export function verify(puzzle, grid) {
  return analyze(puzzle, grid).solved;
}

const progressFields = [
  'plays_today',
  'rewards_today',
  'ip_rewards_today',
  'earned_today',
  'free_earned_today',
  'ip_free_earned_today',
  'seconds_today',
  'pending_reward',
];

function nonnegative(value) {
  return Number.isFinite(value) && value >= 0 && !Object.is(value, -0);
}

// A partial response must not replace good data or consume a pending replay.
export function validSummary(data) {
  const rule = data?.rule;
  const progress = data?.progress;
  return (
    nonnegative(data?.balance) &&
    Number.isInteger(data.best_score) &&
    data.best_score >= 0 &&
    data.best_score <= SIZES.length &&
    nonnegative(data.free_daily_limit) &&
    Number.isSafeInteger(rule?.daily_rewards) &&
    nonnegative(rule.daily_rewards) &&
    Number.isSafeInteger(rule.min_seconds_per_coin) &&
    nonnegative(rule.min_seconds_per_coin) &&
    Array.isArray(rule.tiers) &&
    rule.tiers.length > 0 &&
    rule.tiers.length <= SIZES.length &&
    rule.tiers.every(
      (tier, index) =>
        Number.isInteger(tier?.score) &&
        tier.score <= SIZES.length &&
        tier.score > (index === 0 ? 0 : rule.tiers[index - 1].score) &&
        Object.keys(tier).length === 2 &&
        nonnegative(tier.coins),
    ) &&
    Object.keys(rule).length === 3 &&
    Object.keys(progress ?? {}).length === progressFields.length &&
    progressFields.every((key) => nonnegative(progress?.[key]))
  );
}

export function validReceipt(data, payload) {
  return (
    validSummary(data) &&
    Object.keys(data).length === 9 &&
    validReplay(payload) &&
    data.session_id === payload.session_id &&
    data.score === SIZES.indexOf(payload.grid.length) + 1 &&
    data.best_score >= data.score &&
    nonnegative(data.reward) &&
    ['', 'time', 'daily', 'ip', 'total', 'speed'].includes(data.limited_by)
  );
}
