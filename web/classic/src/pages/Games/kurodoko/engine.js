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

export const LEVELS = [5, 7, 9].map((size, i) => ({ level: i + 1, size }));
const directions = [
  [-1, 0],
  [1, 0],
  [0, -1],
  [0, 1],
];
export const blank = (n) => Array.from({ length: n }, () => Array(n).fill(0));

function inRange(value, max) {
  return (
    Number.isInteger(value) &&
    !Object.is(value, -0) &&
    value >= 0 &&
    value <= max
  );
}

function square(grid, n, max) {
  if (!Array.isArray(grid) || grid.length !== n) return false;
  for (const row of grid) {
    if (!Array.isArray(row) || row.length !== n) return false;
    for (const value of row) if (!inRange(value, max)) return false;
  }
  return true;
}

export function validPuzzle(puzzle) {
  const n = puzzle?.size;
  if (
    !Number.isInteger(puzzle?.level) ||
    !n ||
    LEVELS[puzzle.level - 1]?.size !== n ||
    !square(puzzle.clues, n, 2 * n - 1)
  )
    return false;
  let numbered = false;
  for (const row of puzzle.clues) {
    for (const k of row) {
      if (k === 1) return false;
      if (k > 0) numbered = true;
    }
  }
  return numbered;
}

export function validMarks(puzzle, marks) {
  return (
    square(marks, puzzle.size, 2) &&
    marks.every((row, r) => row.every((v, c) => !puzzle.clues[r][c] || v === 0))
  );
}

// Flood one white component. The generator reuses both buffers for each
// trial removal, while the editor uses the labels to highlight islands.
function flood(grid, first, labels, queue) {
  const n = grid.length;
  let tail = 1;
  queue[0] = first;
  labels[first] = 1;
  for (let head = 0; head < tail; head++) {
    const i = queue[head],
      r = Math.floor(i / n),
      c = i % n;
    for (let j = 0; j < 4; j++) {
      const y = r + directions[j][0],
        x = c + directions[j][1],
        next = y * n + x;
      if (
        y >= 0 &&
        y < n &&
        x >= 0 &&
        x < n &&
        !labels[next] &&
        grid[y][x] !== 1
      ) {
        labels[next] = 1;
        queue[tail++] = next;
      }
    }
  }
  return tail;
}

function inkLayout(n, target, order) {
  let grid = blank(n);
  const visited = new Uint8Array(n * n),
    queue = new Uint8Array(n * n);
  let placed = 0;
  for (const i of order) {
    const r = Math.floor(i / n),
      c = i % n;
    if (
      grid[r - 1]?.[c] === 1 ||
      grid[r + 1]?.[c] === 1 ||
      grid[r][c - 1] === 1 ||
      grid[r][c + 1] === 1
    )
      continue;
    grid[r][c] = 1;
    // With fewer than two gaps the local ring connects every neighbor.
    let gaps = Number(r === 0 || c === 0 || r === n - 1 || c === n - 1);
    for (const y of [r - 1, r + 1])
      gaps += (grid[y]?.[c - 1] ?? 0) + (grid[y]?.[c + 1] ?? 0);
    if (gaps > 1) visited.fill(0);
    if (
      gaps > 1 &&
      flood(grid, grid[0][0], visited, queue) !== n * n - placed - 1
    ) {
      grid[r][c] = 0;
      continue;
    }
    if (++placed === target) return grid;
  }
  grid = blank(n);
  for (const i of order) {
    const r = Math.floor(i / n),
      c = i % n;
    if (r % 2 === 0 && c % 2 === 0) {
      grid[r][c] = 1;
      if (--target === 0) break;
    }
  }
  return grid;
}

// Mirror pkg/kurodoko's inside-out shuffle, including the draw at i=0.
export function generate(level, seed) {
  if (
    !Number.isInteger(level) ||
    !LEVELS[level - 1] ||
    !inRange(seed, 0xffffffff)
  )
    return null;
  const n = LEVELS[level - 1].size;
  const shuffle = () => {
    const order = new Uint8Array(n * n);
    for (let i = 0; i < order.length; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const j = Math.floor((seed * (i + 1)) / 0x100000000);
      order[i] = order[j];
      order[j] = i;
    }
    return order;
  };
  const solution = inkLayout(n, [5, 11, 18][level - 1], shuffle());
  const order = shuffle();
  let remaining = [10, 15, 21][level - 1];
  const clues = blank(n),
    counts = new Uint8Array(n * n),
    covered = new Uint8Array(n * n);
  for (const i of order) {
    const r = Math.floor(i / n),
      c = i % n;
    if (solution[r][c]) continue;
    counts[i] = 1;
    let needed = false;
    for (const [dy, dx] of directions) {
      for (
        let y = r + dy, x = c + dx;
        y >= 0 && y < n && x >= 0 && x < n;
        y += dy, x += dx
      ) {
        if (solution[y][x]) {
          if (!covered[y * n + x]) {
            covered[y * n + x] = 1;
            needed = true;
          }
          break;
        }
        counts[i]++;
      }
    }
    if (needed) {
      clues[r][c] = counts[i];
      remaining--;
    }
  }
  for (const i of order) {
    if (!remaining) break;
    const r = Math.floor(i / n),
      c = i % n;
    if (counts[i] && !clues[r][c]) {
      clues[r][c] = counts[i];
      remaining--;
    }
  }
  return { puzzle: { level, size: n, clues }, solution };
}

function layout(grid) {
  const n = grid.length;
  const adjacent = new Set(),
    islands = new Set();
  const labels = new Uint8Array(n * n),
    queue = new Uint8Array(n * n);
  let largest = [],
    black = 0;
  for (let i = 0; i < n * n; i++) {
    const r = Math.floor(i / n),
      c = i % n;
    if (grid[r][c] === 1) {
      black++;
      if (grid[r][c + 1] === 1) adjacent.add(i).add(i + 1);
      if (grid[r + 1]?.[c] === 1) adjacent.add(i).add(i + n);
    } else if (!labels[i]) {
      const size = flood(grid, i, labels, queue);
      if (size > largest.length) {
        for (const cell of largest) islands.add(cell);
        largest = queue.slice(0, size);
      } else {
        for (let k = 0; k < size; k++) islands.add(queue[k]);
      }
    }
  }
  return { adjacent, islands, black };
}

export function sight(grid, r, c) {
  const n = grid.length,
    cells = [r * n + c];
  for (const [dy, dx] of directions) {
    for (
      let y = r + dy, x = c + dx;
      y >= 0 && y < n && x >= 0 && x < n && grid[y][x] !== 1;
      y += dy, x += dx
    )
      cells.push(y * n + x);
  }
  return cells;
}

// Dots (2) are local notes. All non-ink squares count as white.
export function analyze(puzzle, marks) {
  if (!validPuzzle(puzzle) || !validMarks(puzzle, marks))
    return { solved: false };
  const { adjacent, islands, black } = layout(marks);
  const counts = blank(puzzle.size);
  let met = 0,
    total = 0;
  puzzle.clues.forEach((row, r) =>
    row.forEach((k, c) => {
      if (!k) return;
      counts[r][c] = sight(marks, r, c).length;
      total++;
      if (counts[r][c] === k) met++;
    }),
  );
  return {
    adjacent,
    islands,
    black,
    met,
    total,
    counts,
    solved: black > 0 && met === total && !adjacent.size && !islands.size,
  };
}

export function verify(puzzle, grid) {
  return square(grid, puzzle?.size, 1) && analyze(puzzle, grid).solved;
}

export function answer(marks) {
  return marks.map((row) => row.map((value) => (value === 1 ? 1 : 0)));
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
    square(value.marks, size, 2)
    ? { session_id: value.session_id, marks: value.marks }
    : null;
}

export function validReplay(payload) {
  if (!sessionShape(payload, 2) || !Array.isArray(payload.grid)) return false;
  const n = payload.grid.length;
  if (!LEVELS.some((spec) => spec.size === n) || !square(payload.grid, n, 1))
    return false;
  const { black, adjacent, islands } = layout(payload.grid);
  return black > 0 && adjacent.size === 0 && islands.size === 0;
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
  return Number.isFinite(value) && value >= 0 && !Object.is(value, -0);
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
    data.key === 'kurodoko' &&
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
