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

const WHITE = 1,
  BLACK = 2;

function square(grid, n, clues = false) {
  if (!Array.isArray(grid) || grid.length !== n) return false;
  for (const row of grid) {
    if (!Array.isArray(row) || row.length !== n) return false;
    for (const v of row) {
      if (clues ? v !== -1 && (v === 1 || !inRange(v, n)) : !inRange(v, BLACK))
        return false;
    }
  }
  return true;
}

export function validPuzzle(puzzle) {
  const n = puzzle?.size;
  return (
    Number.isInteger(puzzle?.level) &&
    Number.isInteger(n) &&
    LEVELS[puzzle.level - 1]?.size === n &&
    square(puzzle.clues, n, true) &&
    puzzle.clues.some((row) => row.some(Boolean))
  );
}

export function initialMarks(puzzle) {
  return puzzle.clues.map((row) => row.map((k) => (k ? WHITE : 0)));
}

export function validMarks(puzzle, marks) {
  return (
    square(marks, puzzle.size) &&
    marks.every((row, r) =>
      row.every((v, c) => !puzzle.clues[r][c] || v === WHITE),
    )
  );
}

// Mirror pkg/nurimisaki's unsigned LCG, padded board and frontier order.
export function generate(level, seed) {
  if (
    !Number.isInteger(level) ||
    !LEVELS[level - 1] ||
    !inRange(seed, 0xffffffff)
  )
    return null;
  const draw = (limit) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor((seed * limit) / 0x100000000);
  };
  const n = LEVELS[level - 1].size,
    stride = n + 2;
  const steps = [-stride, stride, -1, 1];
  const sea = new Uint8Array(stride * stride);
  const degree = new Uint8Array(sea.length);
  const ray = new Uint8Array(sea.length);
  const frontier = new Uint8Array(n * n);
  const capes = [];
  const treeAttempts = 12;
  for (let attempt = 0; attempt <= treeAttempts; attempt++) {
    if (attempt < treeAttempts) {
      degree.fill(0);
      for (let r = 1; r <= n; r++)
        sea.fill(BLACK, r * stride + 1, r * stride + 1 + n);
      frontier[0] = (1 + draw(n)) * stride + 1 + draw(n);
      // Opening a cell with a second white neighbor would create a cycle.
      for (let count = 1; count > 0;) {
        const j = draw(count),
          i = frontier[j];
        frontier[j] = frontier[--count];
        if (degree[i] > 1) continue;
        sea[i] = WHITE;
        for (const step of steps) {
          const next = i + step;
          if (++degree[next] === 1 && sea[next] === BLACK)
            frontier[count++] = next;
        }
      }
    } else {
      // Every other row is a corridor, joined by one interior bridge.
      for (let r = 1; r <= n; r++) {
        const bridge = 2 + draw(n - 2);
        for (let c = 1; c <= n; c++)
          sea[r * stride + c] = r % 2 || c === bridge ? WHITE : BLACK;
      }
    }
    capes.length = 0;
    let black = 0,
      block = false;
    for (let r = 1; r <= n; r++) {
      for (let c = 1; c <= n; c++) {
        const i = r * stride + c;
        if (sea[i] === BLACK) {
          black++;
          if (
            sea[i - 1] === BLACK &&
            sea[i - stride] === BLACK &&
            sea[i - stride - 1] === BLACK
          )
            block = true;
          continue;
        }
        let neighbors = 0,
          direction = 0;
        for (const step of steps) {
          if (sea[i + step] === WHITE) {
            neighbors++;
            direction = step;
          }
        }
        if (neighbors === 1) {
          capes.push(i);
          ray[i] = 1;
          for (let j = i + direction; sea[j] === WHITE; j += direction)
            ray[i]++;
        }
      }
    }
    if (
      !block &&
      capes.length >= Math.max(5, n - 2) &&
      black * 4 >= n * n &&
      black * 100 <= 45 * n * n
    )
      break;
  }
  const clues = blank(n),
    solution = blank(n);
  for (let r = 0; r < n; r++)
    for (let c = 0; c < n; c++) solution[r][c] = sea[(r + 1) * stride + c + 1];
  const reveal = Math.floor((2 * capes.length + 1) / 3);
  for (let j = 0; j < capes.length; j++) {
    const k = j + draw(capes.length - j);
    const i = capes[k];
    capes[k] = capes[j];
    capes[j] = i;
    clues[Math.floor(i / stride) - 1][(i % stride) - 1] =
      j < reveal ? ray[i] : -1;
  }
  return { puzzle: { level, size: n, clues }, solution };
}

// Unknowns can still connect white cells. Only flag components containing
// committed whites, and only when they are cut off even through unknowns.
function layout(grid) {
  const n = grid.length,
    squares = new Set(),
    islands = new Set();
  const seen = new Uint8Array(n * n);
  let largest = [],
    unknown = 0;
  for (let i = 0; i < n * n; i++) {
    const r = Math.floor(i / n),
      c = i % n,
      v = grid[r][c];
    if (!v) unknown++;
    else if (
      r &&
      c &&
      grid[r - 1][c] === v &&
      grid[r][c - 1] === v &&
      grid[r - 1][c - 1] === v
    )
      squares
        .add(i)
        .add(i - 1)
        .add(i - n)
        .add(i - n - 1);
    if (seen[i] || v === BLACK) continue;
    const queue = [i],
      whites = [];
    seen[i] = 1;
    for (const cell of queue) {
      const y = Math.floor(cell / n),
        x = cell % n;
      if (grid[y][x] === WHITE) whites.push(cell);
      for (const [dy, dx] of directions) {
        const next = cell + dy * n + dx;
        if (
          !seen[next] &&
          grid[y + dy]?.[x + dx] !== undefined &&
          grid[y + dy][x + dx] !== BLACK
        ) {
          seen[next] = 1;
          queue.push(next);
        }
      }
    }
    if (whites.length > largest.length) {
      for (const cell of largest) islands.add(cell);
      largest = whites;
    } else for (const cell of whites) islands.add(cell);
  }
  return { squares, islands, unknown, hasWhite: largest.length > 0 };
}

// An opening must reach the number and stop exactly there. Once a white
// neighbor fixes the direction, other unmarked openings cannot rescue it.
function sightError(grid, r, c, k, degree) {
  let canReach = false;
  for (const [dy, dx] of directions) {
    if (degree && grid[r + dy]?.[c + dx] !== WHITE) continue;
    let length = 1;
    while (length < k) {
      const next = grid[r + dy * length]?.[c + dx * length];
      if (next === undefined || next === BLACK) break;
      length++;
    }
    if (length < k) continue;
    if (grid[r + dy * k]?.[c + dx * k] !== WHITE) return null;
    canReach = true;
  }
  return canReach ? 'over' : 'under';
}

export function analyze(puzzle, marks) {
  if (!validPuzzle(puzzle) || !validMarks(puzzle, marks))
    return { solved: false };
  const { squares, islands, unknown, hasWhite } = layout(marks);
  const n = puzzle.size,
    capes = new Set(),
    rays = new Map();
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (marks[r][c] !== WHITE) continue;
      const i = r * n + c,
        k = puzzle.clues[r][c];
      let degree = 0,
        open = 0;
      for (const [dy, dx] of directions) {
        const v = marks[r + dy]?.[c + dx];
        if (v === WHITE) degree++;
        if (v === 0) open++;
      }
      if (k ? degree > 1 || degree + open < 1 : degree + open < 2) capes.add(i);
      if (k >= 2 && degree <= 1) {
        const error = sightError(marks, r, c, k, degree);
        if (error) rays.set(i, error);
      }
    }
  }
  const invalid = new Set([...squares, ...islands, ...capes, ...rays.keys()]);
  return {
    squares,
    islands,
    capes,
    rays,
    unknown,
    invalid,
    solved: hasWhite && !unknown && !invalid.size,
  };
}

export function verify(puzzle, grid) {
  return analyze(puzzle, grid).solved;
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
  return LEVELS.some((spec) => spec.size === size) && square(value.marks, size)
    ? { session_id: value.session_id, marks: value.marks }
    : null;
}

// A replay has no clues. Recheck the sea here and let the server validate
// every circle against the original session, including receipt retries.
export function validReplay(payload) {
  if (!sessionShape(payload, 2) || !Array.isArray(payload.grid)) return false;
  const n = payload.grid.length;
  if (!LEVELS.some((spec) => spec.size === n) || !square(payload.grid, n))
    return false;
  const { unknown, squares, islands, hasWhite } = layout(payload.grid);
  return hasWhite && !unknown && !squares.size && !islands.size;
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
    Array.from(rule.tiers).every(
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
    data.key === 'nurimisaki' &&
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
