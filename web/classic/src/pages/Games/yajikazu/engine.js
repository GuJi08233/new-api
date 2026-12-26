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

export const LEVELS = [6, 8, 10].map((size, i) => ({ level: i + 1, size }));
export const BLANK = 0,
  WHITE = 1,
  BLACK = 2;
export const blank = (n) =>
  Array.from({ length: n }, () => Array(n).fill(BLANK));
const directions = [
  [-1, 0],
  [0, 1],
  [1, 0],
  [0, -1],
];
const diagonals = [
  [-1, -1],
  [-1, 1],
  [1, -1],
  [1, 1],
];

function inRange(value, max) {
  return (
    Number.isSafeInteger(value) &&
    !Object.is(value, -0) &&
    value >= 0 &&
    value <= max
  );
}

function square(grid, n, minimum) {
  if (!Array.isArray(grid) || grid.length !== n) return false;
  for (const row of grid) {
    if (!Array.isArray(row) || row.length !== n) return false;
    for (const cell of row)
      if (!inRange(cell, BLACK) || cell < minimum) return false;
  }
  return true;
}

export function validPuzzle(puzzle) {
  const n = puzzle?.size;
  if (
    !Number.isInteger(puzzle?.level) ||
    !n ||
    LEVELS[puzzle.level - 1]?.size !== n ||
    !Array.isArray(puzzle.clues) ||
    puzzle.clues.length !== n
  )
    return false;
  for (const row of puzzle.clues) {
    if (!Array.isArray(row) || row.length !== n) return false;
    for (const a of row) {
      if (
        !inRange(a?.dir, 4) ||
        a.dir === 0 ||
        !inRange(a.count, Number.MAX_SAFE_INTEGER) ||
        Object.keys(a).length !== 2
      )
        return false;
    }
  }
  return true;
}

export function validMarks(puzzle, marks) {
  return square(marks, puzzle?.size, BLANK);
}

// Mirrored in pkg/yajikazu. Joining a diagonal chain to itself or to
// the exterior twice would disconnect the remaining white squares.
function shading(n, pick) {
  const area = n * n;
  const order = new Uint8Array(area);
  const parent = new Uint8Array(area + 1);
  const roots = new Uint8Array(4);
  const grid = Array.from({ length: n }, () => Array(n).fill(WHITE));
  for (let i = 0; i < area; i++) {
    const j = pick(i + 1);
    order[i] = order[j];
    order[j] = i;
    parent[i] = i;
  }
  parent[area] = area;
  const minimum = Math.ceil((area * 24) / 100);
  const target = minimum + pick(Math.floor((area * 38) / 100) - minimum + 1);
  let black = 0;
  candidate: for (const i of order) {
    const r = Math.floor(i / n),
      c = i % n;
    if (
      grid[r - 1]?.[c] === BLACK ||
      grid[r + 1]?.[c] === BLACK ||
      grid[r][c - 1] === BLACK ||
      grid[r][c + 1] === BLACK
    )
      continue;
    let k = 0;
    if (r === 0 || r === n - 1 || c === 0 || c === n - 1) roots[k++] = area;
    for (const d of diagonals) {
      const y = r + d[0],
        x = c + d[1];
      if (grid[y]?.[x] !== BLACK) continue;
      let root = y * n + x;
      while (parent[root] !== root) root = parent[root];
      for (let j = 0; j < k; j++) if (roots[j] === root) continue candidate;
      roots[k++] = root;
    }
    if (k) {
      let root = roots[0];
      for (let j = 0; j < k; j++) if (roots[j] === area) root = area;
      parent[i] = root;
      for (let j = 0; j < k; j++) parent[roots[j]] = root;
    }
    grid[r][c] = BLACK;
    if (++black === target) break;
  }
  if (black < minimum) {
    const phase = pick(4);
    for (let r = 0; r < n; r++)
      for (let c = 0; c < n; c++)
        grid[r][c] = (r % 2) * 2 + (c % 2) === phase ? BLACK : WHITE;
    black = area / 4;
  }
  return { grid, black };
}

export function generate(level, seed) {
  if (
    !Number.isInteger(level) ||
    !LEVELS[level - 1] ||
    !inRange(seed, 0xffffffff)
  )
    return null;
  const pick = (limit) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor((seed * limit) / 0x100000000);
  };
  const n = LEVELS[level - 1].size;
  const { grid: solution, black } = shading(n, pick);
  let remaining = black,
    decoys = Math.ceil((black * 3) / 4);
  const clues = blank(n);
  const rows = new Uint8Array(n * (n + 1)),
    cols = new Uint8Array(rows.length);
  for (let r = 0; r < n; r++)
    for (let c = 0; c < n; c++) {
      const i = r * (n + 1) + c,
        j = c * (n + 1) + r;
      const ink = Number(solution[r][c] === BLACK);
      rows[i + 1] = rows[i] + ink;
      cols[j + 1] = cols[j] + ink;
    }
  for (let r = 0; r < n; r++)
    for (let c = 0; c < n; c++) {
      const i = r * (n + 1),
        j = c * (n + 1);
      const counts = [
        cols[j + r],
        rows[i + n] - rows[i + c + 1],
        cols[j + n] - cols[j + r + 1],
        rows[i + c],
      ];
      const lengths = [r, n - 1 - c, n - 1 - r, c];
      let best = -1,
        dir = 0,
        limit = 0;
      for (let d = 0; d < 4; d++) {
        if (!lengths[d]) continue;
        const rank = lengths[d] + pick(n / 2 + 1) + (counts[d] > 0 ? 2 * n : 0);
        if (rank > best) {
          best = rank;
          dir = d + 1;
          limit = Math.ceil(lengths[d] / 2);
        }
      }
      let count = counts[dir - 1];
      if (solution[r][c] === BLACK) {
        if (pick(remaining) < decoys) {
          count += count === limit || (count > 1 && pick(2) === 0) ? -1 : 1;
          decoys--;
        }
        remaining--;
      }
      clues[r][c] = { dir, count };
    }
  return { puzzle: { level, size: n, clues }, solution };
}

// All intervening squares, including other shaded clues, are transparent.
export function ray(puzzle, r, c) {
  const [dy, dx] = directions[puzzle.clues[r][c].dir - 1];
  const cells = [],
    n = puzzle.size;
  for (
    let y = r + dy, x = c + dx;
    y >= 0 && x >= 0 && y < n && x < n;
    y += dy, x += dx
  )
    cells.push(y * n + x);
  return cells;
}

// Label white components independently of the generator. Unmarked
// squares provide possible connections and count as white on submission.
function layout(grid) {
  const n = grid.length;
  const seen = new Uint8Array(n * n),
    adjacent = new Set(),
    islands = new Set();
  let largest = [],
    black = 0;
  for (let i = 0; i < n * n; i++) {
    const r = Math.floor(i / n),
      c = i % n;
    if (grid[r][c] === BLACK) {
      black++;
      if (grid[r][c + 1] === BLACK) adjacent.add(i).add(i + 1);
      if (grid[r + 1]?.[c] === BLACK) adjacent.add(i).add(i + n);
      continue;
    }
    if (seen[i]) continue;
    const queue = [i];
    seen[i] = 1;
    for (let head = 0; head < queue.length; head++) {
      const y = Math.floor(queue[head] / n),
        x = queue[head] % n;
      for (const [dy, dx] of directions) {
        const row = y + dy,
          col = x + dx,
          j = row * n + col;
        if (
          row < 0 ||
          col < 0 ||
          row >= n ||
          col >= n ||
          seen[j] ||
          grid[row][col] === BLACK
        )
          continue;
        seen[j] = 1;
        queue.push(j);
      }
    }
    const smaller = queue.length > largest.length ? largest : queue;
    if (queue.length > largest.length) largest = queue;
    for (const cell of smaller) islands.add(cell);
  }
  return { black, adjacent, islands };
}

export function analyze(puzzle, marks) {
  if (!validPuzzle(puzzle) || !validMarks(puzzle, marks))
    return { solved: false };
  const { black, adjacent, islands } = layout(marks);
  const n = puzzle.size,
    counts = blank(n),
    conflicts = new Set();
  const total = n * n - black;
  let met = 0;
  for (let r = 0; r < n; r++)
    for (let c = 0; c < n; c++) {
      for (const i of ray(puzzle, r, c))
        if (marks[Math.floor(i / n)][i % n] === BLACK) counts[r][c]++;
      if (marks[r][c] === BLACK) continue;
      if (counts[r][c] === puzzle.clues[r][c].count) met++;
      else if (marks[r][c] === WHITE) conflicts.add(r * n + c);
    }
  return {
    black,
    adjacent,
    islands,
    met,
    total,
    counts,
    conflicts,
    solved: total > 0 && met === total && !adjacent.size && !islands.size,
  };
}

export function verify(puzzle, grid) {
  return square(grid, puzzle?.size, WHITE) && analyze(puzzle, grid).solved;
}

// Only the wire copy collapses notes. The editor and draft keep all three values.
export function answer(marks) {
  return marks.map((row) =>
    row.map((value) => (value === BLACK ? BLACK : WHITE)),
  );
}

function sessionShape(value, count) {
  return (
    !Array.isArray(value) &&
    Number.isSafeInteger(value?.session_id) &&
    value.session_id > 0 &&
    Object.keys(value).length === count
  );
}

export function validSession(session) {
  return sessionShape(session, 4) && validPuzzle(session);
}

export function validState(data) {
  return (
    Object.keys(data ?? {}).length === 1 &&
    (data.session === null || validSession(data.session))
  );
}

export function parseDraft(value) {
  if (!sessionShape(value, 2) || !Array.isArray(value.marks)) return null;
  const size = value.marks.length;
  return LEVELS.some((spec) => spec.size === size) &&
    square(value.marks, size, BLANK)
    ? { session_id: value.session_id, marks: value.marks }
    : null;
}

export function validReplay(payload) {
  if (!sessionShape(payload, 2) || !Array.isArray(payload.grid)) return false;
  const n = payload.grid.length;
  if (
    !LEVELS.some((spec) => spec.size === n) ||
    !square(payload.grid, n, WHITE)
  )
    return false;
  const { black, adjacent, islands } = layout(payload.grid);
  return black < n * n && adjacent.size === 0 && islands.size === 0;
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
    value <= Number.MAX_SAFE_INTEGER &&
    value >= 0 &&
    !Object.is(value, -0)
  );
}

// These values feed both the sidebar and the result text. A partial response
// must not replace good data or consume a pending replay.
export function validSummary(data) {
  const rule = data?.rule;
  const progress = data?.progress;
  return (
    nonnegative(data?.balance) &&
    inRange(data.best_score, LEVELS.length) &&
    inRange(data.free_daily_limit, Number.MAX_SAFE_INTEGER) &&
    inRange(rule?.daily_rewards, Number.MAX_SAFE_INTEGER) &&
    inRange(rule.min_seconds_per_coin, Number.MAX_SAFE_INTEGER) &&
    Array.isArray(rule.tiers) &&
    rule.tiers.length > 0 &&
    rule.tiers.length <= LEVELS.length &&
    !rule.tiers.includes(undefined) &&
    rule.tiers.every(
      (tier, index, tiers) =>
        inRange(tier?.score, LEVELS.length) &&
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
    validSummary(data) &&
    Object.keys(data).length === 14 &&
    data.key === 'yajikazu' &&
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
    data.levels.length === LEVELS.length &&
    LEVELS.every(({ level, size }, i) => {
      const spec = data.levels[i];
      return (
        spec?.level === level &&
        spec.size === size &&
        Object.keys(spec).length === 2
      );
    })
  );
}

export function validReceipt(data, payload) {
  return (
    validSummary(data) &&
    Object.keys(data).length === 9 &&
    validReplay(payload) &&
    data.session_id === payload.session_id &&
    data.score ===
      LEVELS.find((level) => level.size === payload.grid.length).level &&
    data.best_score >= data.score &&
    nonnegative(data.reward) &&
    ['', 'time', 'daily', 'ip', 'total', 'speed'].includes(data.limited_by)
  );
}
