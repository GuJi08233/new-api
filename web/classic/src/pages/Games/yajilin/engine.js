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
const directions = [
  ['N', -1, 0],
  ['E', 0, 1],
  ['S', 1, 0],
  ['W', 0, -1],
];

function matrix(rows, cols) {
  return Array.from({ length: rows }, () => Array(cols).fill(0));
}

export function emptyAnswer(n) {
  return { black: matrix(n, n), h: matrix(n, n - 1), v: matrix(n - 1, n) };
}

function binary(grid, rows, cols) {
  if (!Array.isArray(grid) || grid.length !== rows) return false;
  for (const row of grid) {
    if (!Array.isArray(row) || row.length !== cols) return false;
    for (const x of row) if (x !== 1 && !Object.is(x, 0)) return false;
  }
  return true;
}

export function validAnswer(n, a) {
  return (
    SIZES.includes(n) &&
    binary(a?.black, n, n) &&
    binary(a.h, n, n - 1) &&
    binary(a.v, n - 1, n)
  );
}

function unsigned(x) {
  return Number.isSafeInteger(x) && x >= 0 && !Object.is(x, -0);
}

export function validPuzzle(p) {
  if (
    !Number.isInteger(p?.level) ||
    !SIZES.includes(p.size) ||
    SIZES[p.level - 1] !== p.size
  )
    return false;
  const { size: n, clues } = p;
  if (!Array.isArray(clues) || !clues.length || clues.length > n * n - 4)
    return false;
  const seen = new Set();
  for (const clue of clues) {
    if (!clue) return false;
    const { row, col, dir, count } = clue;
    if (
      !unsigned(row) ||
      row >= n ||
      !unsigned(col) ||
      col >= n ||
      !unsigned(count)
    )
      return false;
    const i = row * n + col;
    const d = directions.findIndex(([name]) => name === dir);
    if (
      seen.has(i) ||
      d < 0 ||
      count > Math.ceil([row, n - 1 - col, n - 1 - row, col][d] / 2)
    )
      return false;
    seen.add(i);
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

function growLoop(n, pick, used) {
  const first = pick(n - 1) * n + pick(n - 1);
  const path = [first, first + 1, first + n + 1, first + n];
  for (const v of path) used[v] = true;
  const target = Math.floor((n * n * (68 + pick(8))) / 100);
  while (path.length < target) {
    const m = path.length,
      offset = pick(m),
      side = 1 - 2 * pick(2);
    for (let k = 0; k < 2 * m; k++) {
      const i = (offset + Math.floor(k / 2)) % m;
      const a = path[i],
        b = path[(i + 1) % m];
      let delta = k % 2 ? -side : side;
      if (Math.floor(a / n) === Math.floor(b / n)) delta *= n;
      else if ((a % n) + delta < 0 || (a % n) + delta >= n) continue;
      const u = a + delta,
        v = b + delta;
      if (u < 0 || u >= n * n || v < 0 || v >= n * n || used[u] || used[v])
        continue;
      path.splice(i + 1, 0, u, v);
      used[u] = used[v] = true;
      break;
    }
    if (path.length === m) break;
  }
  const m = path.length;
  for (let j = 0; j < m; j++) {
    const i = pick(m),
      v = path[i];
    const opposite = path[(i + m - 1) % m] + path[(i + 1) % m] - v;
    if (!used[opposite]) {
      path[i] = opposite;
      used[v] = false;
      used[opposite] = true;
    }
  }
  return path;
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
  for (let attempt = 0; attempt <= 32; attempt++) {
    if (attempt === 32) pick = random(17);
    const used = Array(n * n).fill(false);
    const path = growLoop(n, pick, used),
      m = path.length;
    if (m * 3 < 2 * n * n) continue;
    let bends = 0;
    for (let i = 0; i < m; i++)
      if (path[(i + m - 1) % m] + path[(i + 1) % m] !== 2 * path[i]) bends++;
    if (
      bends < 2 * n ||
      !path.some((v) => v < n) ||
      !path.some((v) => v % n === n - 1) ||
      !path.some((v) => v >= n * (n - 1)) ||
      !path.some((v) => v % n === 0)
    )
      continue;
    const free = [];
    for (let i = 0; i < n * n; i++) if (!used[i]) free.push(i);
    const solution = emptyAnswer(n);
    const { black } = solution;
    const target = Math.floor((free.length * 4) / 9);
    let placed = 0;
    for (let j = 0; j < free.length; j++) {
      const k = j + pick(free.length - j);
      [free[j], free[k]] = [free[k], free[j]];
      const r = Math.floor(free[j] / n),
        c = free[j] % n;
      if (
        placed === target ||
        black[r - 1]?.[c] ||
        black[r + 1]?.[c] ||
        black[r][c - 1] ||
        black[r][c + 1]
      )
        continue;
      black[r][c] = 1;
      placed++;
    }
    if (placed < target) continue;
    const clues = [],
      seen = new Set();
    for (const i of free) {
      const row = Math.floor(i / n),
        col = i % n;
      if (black[row][col]) continue;
      const offset = pick(4);
      let best,
        bestHits,
        score = 0;
      for (let k = 0; k < 4; k++) {
        const [dir, dr, dc] = directions[(offset + k) % 4];
        const hits = [];
        let value = 0;
        for (
          let y = row + dr, x = col + dc;
          y >= 0 && y < n && x >= 0 && x < n;
          y += dr, x += dc
        ) {
          const j = y * n + x;
          if (black[y][x]) {
            hits.push(j);
            value += 1 + (seen.has(j) ? 0 : n);
          } else if (used[j]) value++;
        }
        if (value > score) {
          score = value;
          best = { row, col, dir, count: hits.length };
          bestHits = hits;
        }
      }
      if (!best) break;
      clues.push(best);
      for (const j of bestHits) seen.add(j);
    }
    if (
      clues.length !== free.length - placed ||
      seen.size * 2 < placed ||
      !clues.some(
        ({ row, col }) => row > 0 && row < n - 1 && col > 0 && col < n - 1,
      )
    )
      continue;
    path.forEach((v, i) => {
      const w = path[(i + 1) % m],
        j = Math.min(v, w);
      solution[Math.abs(v - w) === 1 ? 'h' : 'v'][Math.floor(j / n)][j % n] = 1;
    });
    return { puzzle: { level, size: n, clues }, solution };
  }
  return null;
}

export function analyze(puzzle, answer) {
  if (!validPuzzle(puzzle) || !validAnswer(puzzle.size, answer))
    return { solved: false };
  const { size: n, clues } = puzzle;
  const { black, h, v } = answer;
  const neighbors = Array.from({ length: n * n }, () => []);
  const arrows = new Map(clues.map((clue) => [clue.row * n + clue.col, clue]));
  const conflicts = new Set();
  let branch = false,
    adjacent = false,
    excess = false;
  let satisfied = 0,
    remaining = 0;
  for (let i = 0; i < n * n; i++) {
    const r = Math.floor(i / n),
      c = i % n;
    const list = neighbors[i];
    if (h[r][c - 1]) list.push(i - 1);
    if (h[r][c]) list.push(i + 1);
    if (v[r - 1]?.[c]) list.push(i - n);
    if (v[r]?.[c]) list.push(i + n);
    if (list.length > 2) {
      branch = true;
      conflicts.add(i);
    }
    if (black[r][c]) {
      if (arrows.has(i)) conflicts.add(i);
      if (black[r][c - 1]) {
        adjacent = true;
        conflicts.add(i).add(i - 1);
      }
      if (black[r - 1]?.[c]) {
        adjacent = true;
        conflicts.add(i).add(i - n);
      }
    }
    if (black[r][c] || arrows.has(i)) {
      if (list.length) conflicts.add(i);
    } else if (list.length !== 2) remaining++;
  }
  const status = new Map();
  let missedRay = false;
  for (const [i, { row, col, dir, count }] of arrows) {
    const [, dr, dc] = directions.find(([key]) => key === dir);
    let found = 0,
      outside = 0;
    for (
      let r = row + dr, c = col + dc;
      r >= 0 && r < n && c >= 0 && c < n;
      r += dr, c += dc
    ) {
      found += black[r][c];
      const j = r * n + c;
      if (!arrows.has(j) && !neighbors[j].length) outside++;
    }
    if (outside !== count) missedRay = true;
    if (found > count) {
      conflicts.add(i);
      excess = true;
    }
    if (found === count) satisfied++;
    status.set(
      i,
      found === count ? 'met' : found > count ? 'excess' : 'pending',
    );
  }

  // Trace every component. A closed path is isolated when other edges
  // remain, or when the remaining cells cannot all be painted black.
  const seen = new Set(),
    cycles = [];
  for (let i = 0; i < n * n; i++) {
    if (!neighbors[i].length || seen.has(i)) continue;
    const component = [i];
    seen.add(i);
    for (const cell of component) {
      for (const next of neighbors[cell]) {
        if (seen.has(next)) continue;
        seen.add(next);
        component.push(next);
      }
    }
    if (component.every((j) => neighbors[j].length === 2))
      cycles.push(component);
  }
  const closed = cycles.length === 1 && cycles[0].length === seen.size;
  let split = cycles.length > 0 && !closed;
  if (closed && remaining) {
    const outside = neighbors.map((list, i) => !list.length && !arrows.has(i));
    split =
      missedRay ||
      outside.some(
        (out, i) => out && ((i % n > 0 && outside[i - 1]) || outside[i - n]),
      );
  }
  if (split)
    for (const cycle of cycles) for (const i of cycle) conflicts.add(i);
  const total = clues.length;
  return {
    conflicts,
    branch,
    adjacent,
    excess,
    split,
    closed,
    satisfied,
    total,
    remaining,
    status,
    arrows,
    neighbors,
    solved: closed && !remaining && !conflicts.size && satisfied === total,
  };
}

export function verify(puzzle, answer) {
  return analyze(puzzle, answer).solved;
}
