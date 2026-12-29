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
export const BLACK = 1;
export const DOT = 2;
export const blank = (n) => Array.from({ length: n }, () => Array(n).fill(0));
const dirs = [
  [-1, 0],
  [1, 0],
  [0, -1],
  [0, 1],
];
const bases = {
  6: '..#...' + '###...' + '#.##.#' + '##.###' + '..###.' + '.##...',
  8:
    '..###...' +
    '...##...' +
    '..#.###.' +
    '###...##' +
    '#.#..##.' +
    '##.###..' +
    '.###.##.' +
    '.##...##',
  10:
    '...##..#..' +
    '...#..##..' +
    '..###..##.' +
    '###.###.##' +
    '...###.###' +
    '.###.###..' +
    '.#.#...##.' +
    '###.#.#.##' +
    '..#.###...' +
    '..###.#...',
};
const integer = (v) => Number.isInteger(v) && !Object.is(v, -0);
function inRange(value, max) {
  return integer(value) && value >= 0 && value <= max;
}
function square(grid, n, max) {
  if (!Array.isArray(grid) || grid.length !== n) return false;
  for (const row of grid) {
    if (!Array.isArray(row) || row.length !== n) return false;
    for (const v of row) if (!inRange(v, max)) return false;
  }
  return true;
}

export function validPuzzle(puzzle) {
  const n = puzzle?.size,
    regions = puzzle?.regions,
    clues = puzzle?.region_clues;
  if (
    !integer(puzzle?.level) ||
    !integer(n) ||
    LEVELS[puzzle.level - 1]?.size !== n ||
    !Array.isArray(clues) ||
    clues.length < 1 ||
    clues.length > n * n ||
    !square(regions, n, clues.length - 1)
  )
    return false;
  const seen = new Uint8Array(n * n),
    used = new Uint8Array(clues.length),
    queue = [];
  let count = 0;
  for (let i = 0; i < n * n; i++) {
    if (seen[i]) continue;
    const id = regions[Math.floor(i / n)][i % n];
    if (id < 0 || id >= clues.length || used[id]) return false;
    used[id] = 1;
    seen[i] = 1;
    queue.length = 0;
    queue.push(i);
    for (let head = 0; head < queue.length; head++) {
      const r = Math.floor(queue[head] / n),
        c = queue[head] % n;
      for (const [dy, dx] of dirs) {
        const y = r + dy,
          x = c + dx,
          j = y * n + x;
        if (regions[y]?.[x] === id && !seen[j]) {
          seen[j] = 1;
          queue.push(j);
        }
      }
    }
    if (!integer(clues[id]) || clues[id] < -1 || clues[id] > queue.length)
      return false;
    count++;
  }
  return count === clues.length;
}
export const initialMarks = (puzzle) => blank(puzzle.size);
export const validMarks = (puzzle, marks) => square(marks, puzzle.size, DOT);

// An empty mark is undecided during play. On submission it becomes white,
// just like a dot. Only collect cell indices when drawing feedback.
function longRun(grid, n, invalid, countBlanks = true) {
  const color = (value) => {
    if (value === BLACK) return BLACK;
    if (value === DOT) return 0;
    return countBlanks ? 0 : null;
  };
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      const value = color(grid[r][c]);
      if (value === null) continue;
      for (const [dy, dx] of [
        [1, 0],
        [0, 1],
      ]) {
        if (r + 3 * dy >= n || c + 3 * dx >= n) continue;
        let length = 1;
        while (length < 4) {
          const next = color(grid[r + length * dy][c + length * dx]);
          if (next === null || value !== next) break;
          length++;
        }
        if (length !== 4) continue;
        if (!invalid) return true;
        for (let k = 0; k < 4; k++) invalid.add((r + k * dy) * n + c + k * dx);
      }
    }
  }
  return !!invalid?.size;
}

function blackComponents(marks, n) {
  const seen = new Uint8Array(n * n),
    components = [];
  for (let i = 0; i < n * n; i++)
    if (marks[Math.floor(i / n)][i % n] === BLACK && !seen[i]) {
      const queue = [i];
      seen[i] = 1;
      for (let h = 0; h < queue.length; h++) {
        const r = Math.floor(queue[h] / n),
          c = queue[h] % n;
        for (const [dy, dx] of dirs) {
          const y = r + dy,
            x = c + dx,
            j = y * n + x;
          if (marks[y]?.[x] === BLACK && !seen[j]) {
            seen[j] = 1;
            queue.push(j);
          }
        }
      }
      components.push(queue);
    }
  return components;
}

function transform(grid, n, turn) {
  const out = blank(n);
  for (let r = 0; r < n; r++)
    for (let c = 0; c < n; c++) {
      let y = r,
        x = c;
      if (turn === 1) [y, x] = [c, n - 1 - r];
      else if (turn === 2) [y, x] = [n - 1 - r, n - 1 - c];
      else if (turn === 3) [y, x] = [n - 1 - c, r];
      else if (turn === 4) x = n - 1 - c;
      else if (turn === 5) y = n - 1 - r;
      else if (turn === 6) [y, x] = [c, r];
      else if (turn === 7) [y, x] = [n - 1 - c, n - 1 - r];
      out[y][x] = grid[r][c];
    }
  return out;
}
function makeRegions(grid, n, next, shuffle) {
  const path = [];
  for (let r = 0; r < n; r++)
    for (let k = 0; k < n; k++) path.push(r * n + (r % 2 ? n - 1 - k : k));
  for (let retry = 0; retry < 64; retry++) {
    const owner = new Array(n * n),
      sizes = [],
      counts = [];
    let at = 0,
      remaining = n * n;
    while (remaining > 0) {
      let length = 2 + next(5);
      if (remaining <= 6) length = remaining;
      else if (remaining - length === 1) length--;
      const id = sizes.length;
      for (const cell of path.slice(at, at + length)) owner[cell] = id;
      sizes.push(length);
      counts.push(0);
      at += length;
      remaining -= length;
    }
    owner.forEach((id, i) => {
      counts[id] += grid[Math.floor(i / n)][i % n];
    });
    const zero = counts.findIndex((v) => v === 0);
    if (zero < 0) continue;
    const ids = sizes.map((_, i) => i);
    shuffle(ids);
    const clues = sizes.map(() => -1);
    let shown = Math.ceil((ids.length * (60 + next(19))) / 100);
    clues[zero] = 0;
    shown--;
    for (const id of ids) {
      if (!shown) break;
      if (id === zero) continue;
      clues[id] = counts[id];
      shown--;
    }
    return { owner, clues };
  }
  return null;
}
export function generate(level, seed) {
  if (
    !integer(level) ||
    !LEVELS[level - 1] ||
    !integer(seed) ||
    seed < 0 ||
    seed > 0xffffffff
  )
    return null;
  const n = LEVELS[level - 1].size;
  for (let attempt = 0; attempt < 64; attempt++) {
    let state = (seed + Math.imul(attempt, 0x9e3779b9)) >>> 0;
    const next = (limit) => {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      return Math.floor((state * limit) / 0x100000000);
    };
    const shuffle = (a) => {
      for (let i = a.length - 1; i > 0; i--) {
        const j = next(i + 1);
        [a[i], a[j]] = [a[j], a[i]];
      }
    };
    let grid = blank(n),
      pattern = bases[n];
    for (let i = 0; i < n * n; i++)
      grid[Math.floor(i / n)][i % n] = pattern[i] === '#' ? BLACK : 0;
    grid = transform(grid, n, next(8));
    for (let i = 0; i < 28; i++) {
      const r1 = next(n),
        c1 = next(n),
        r2 = next(n),
        c2 = next(n);
      if (grid[r1][c1] === grid[r2][c2]) continue;
      [grid[r1][c1], grid[r2][c2]] = [grid[r2][c2], grid[r1][c1]];
      if (longRun(grid, n) || blackComponents(grid, n).length !== 1)
        [grid[r1][c1], grid[r2][c2]] = [grid[r2][c2], grid[r1][c1]];
    }
    const result = makeRegions(grid, n, next, shuffle);
    if (!result) continue;
    const regions = Array.from({ length: n }, (_, r) =>
      result.owner.slice(r * n, (r + 1) * n),
    );
    const puzzle = { level, size: n, regions, region_clues: result.clues };
    if (verify(puzzle, grid)) return { puzzle, solution: grid };
  }
  return null;
}
export function analyze(puzzle, marks) {
  const n = puzzle.size,
    areas = puzzle.region_clues.map((target) => ({
      target,
      count: 0,
      size: 0,
      remaining: 0,
      first: null,
    }));
  for (let r = 0; r < n; r++)
    for (let c = 0; c < n; c++) {
      const area = areas[puzzle.regions[r][c]];
      area.first ??= r * n + c;
      area.size++;
      if (marks[r][c] === BLACK) area.count++;
      else if (marks[r][c] === 0) area.remaining++;
    }
  let total = 0,
    satisfied = 0,
    excess = 0;
  for (const area of areas)
    if (area.target >= 0) {
      total++;
      area.status =
        area.count === area.target
          ? 'met'
          : area.count > area.target
            ? 'over'
            : area.count + area.remaining < area.target
              ? 'impossible'
              : 'under';
      if (area.status === 'met') satisfied++;
      if (area.status === 'over' || area.status === 'impossible') excess++;
    }
  const components = blackComponents(marks, n);
  const invalid = new Set();
  longRun(marks, n, invalid, satisfied === total);
  if (components.length > 1)
    for (const component of components)
      for (const index of component) invalid.add(index);
  return {
    components,
    invalid,
    areas,
    total,
    satisfied,
    excess,
    disconnected: components.length > 1,
    solved: satisfied === total && !invalid.size && components.length === 1,
  };
}
export function verify(puzzle, grid) {
  return (
    validPuzzle(puzzle) &&
    square(grid, puzzle.size, BLACK) &&
    analyze(puzzle, grid).solved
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
  return (
    sessionShape(session, 5) &&
    validPuzzle(session) &&
    session.region_clues.some((v) => v > 0)
  );
}
export function validState(data) {
  return (
    Object.keys(data ?? {}).length === 1 &&
    (data.session === null || validSession(data.session))
  );
}
export function parseDraft(value) {
  if (!sessionShape(value, 2) || !Array.isArray(value.marks)) return null;
  const n = value.marks.length;
  return LEVELS.some((x) => x.size === n) && square(value.marks, n, DOT)
    ? { session_id: value.session_id, marks: value.marks }
    : null;
}
export function validReplay(payload) {
  if (!sessionShape(payload, 2) || !Array.isArray(payload.grid)) return false;
  const n = payload.grid.length;
  if (!LEVELS.some((x) => x.size === n) || !square(payload.grid, n, BLACK))
    return false;
  return (
    !longRun(payload.grid, n) && blackComponents(payload.grid, n).length === 1
  );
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
    data.key === 'aqre' &&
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
