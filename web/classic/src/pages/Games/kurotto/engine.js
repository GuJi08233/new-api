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

// A dot is a local pencil mark. Empty squares and dots both submit as white.
export const BLACK = 1;
export const DOT = 2;

function square(grid, n, max, clues = false) {
  if (!Array.isArray(grid) || grid.length !== n) return false;
  for (const row of grid) {
    if (!Array.isArray(row) || row.length !== n) return false;
    for (const v of row)
      if (!(clues && v === -1) && !inRange(v, max)) return false;
  }
  return true;
}

export function validPuzzle(puzzle) {
  const n = puzzle?.size;
  return (
    Number.isInteger(puzzle?.level) &&
    Number.isInteger(n) &&
    LEVELS[puzzle.level - 1]?.size === n &&
    square(puzzle.clues, n, n * n - 1, true) &&
    puzzle.clues.some((row) => row.some((k) => k >= 0))
  );
}

export const initialMarks = (puzzle) => blank(puzzle.size);

export function validMarks(puzzle, marks) {
  return (
    square(marks, puzzle.size, DOT) &&
    marks.every((row, r) =>
      row.every((v, c) => !v || puzzle.clues[r][c] === -1),
    )
  );
}

// Keep the unsigned LCG, inside-out shuffle, and tie breaks in sync with
// pkg/kurotto. One padded square supplies the order for shading and clues.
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
    cells = n * n,
    stride = n + 2,
    padded = stride * stride;
  const steps = [-stride, stride, -1, 1];
  const order = new Uint8Array(cells),
    stack = new Uint8Array(cells);
  const island = new Int8Array(padded),
    sum = new Uint8Array(padded),
    show = new Uint8Array(padded);
  const area = new Uint8Array(cells),
    sizes = new Uint8Array(cells),
    seen = new Uint8Array(cells);
  const covered = new Uint8Array(cells),
    chosen = new Uint8Array(cells);
  for (let attempt = 0; attempt <= 16; attempt++) {
    // Seed zero passes the first attempt at every level.
    if (attempt === 16) seed = 0;
    if (attempt) {
      island.fill(0);
      sum.fill(0);
      show.fill(0);
      area.fill(0);
      sizes.fill(0);
      seen.fill(0);
      covered.fill(0);
      chosen.fill(0);
    }
    for (let i = 0; i < cells; i++) {
      const j = draw(i + 1);
      order[i] = order[j];
      order[j] = (Math.floor(i / n) + 1) * stride + (i % n) + 1;
    }
    const black = Math.floor((cells * (37 + draw(11))) / 100);
    for (let i = 0; i < black; i++) island[order[i]] = -1;
    let islands = 0,
      distinct = 0;
    for (let j = 0; j < black; j++) {
      const i = order[j];
      if (island[i] !== -1) continue;
      island[i] = ++islands;
      stack[0] = i;
      for (let count = 1; count > 0;) {
        const cell = stack[--count];
        area[islands]++;
        for (let direction = 0; direction < 4; direction++) {
          const step = steps[direction];
          const next = cell + step;
          if (island[next] === -1) {
            island[next] = islands;
            stack[count++] = next;
          }
        }
      }
      if (!sizes[area[islands]]) {
        distinct++;
        sizes[area[islands]] = 1;
      }
    }
    if (distinct < 3) continue;
    const target = Math.floor((cells * (29 + draw(6))) / 100);
    let zeros = 0,
      multi = 0,
      total = 0;
    for (let j = black; j < cells; j++) {
      const i = order[j];
      let neighbors = 0;
      for (let direction = 0; direction < 4; direction++) {
        const step = steps[direction];
        const id = island[i + step];
        if (id !== 0 && seen[id] !== i) {
          seen[id] = i;
          sum[i] += area[id];
          neighbors++;
        }
      }
      if (!neighbors && zeros < level) zeros++;
      else if (
        neighbors >= 2 &&
        !chosen[sum[i]] &&
        multi < Math.floor(target / 2)
      ) {
        multi++;
        chosen[sum[i]] = 1;
        for (let d = 0; d < 4; d++) covered[island[i + steps[d]]] = 1;
      } else continue;
      show[i] = 1;
      total++;
    }
    if (!zeros || multi < 2) continue;
    covered[0] = 1;
    for (let j = black; j < cells; j++) {
      const i = order[j];
      for (let direction = 0; direction < 4; direction++) {
        const step = steps[direction];
        if (!covered[island[i + step]]) {
          show[i] = 1;
          total++;
          for (let d = 0; d < 4; d++) covered[island[i + steps[d]]] = 1;
          break;
        }
      }
    }
    for (let j = black; j < cells && total < target; j++) {
      const i = order[j];
      if (!show[i] && sum[i] > 0) {
        show[i] = 1;
        total++;
      }
    }
    if (total === target) break;
  }
  const clues = [],
    solution = [];
  for (let r = 0; r < n; r++) {
    clues.push(new Array(n));
    solution.push(new Array(n));
    for (let c = 0; c < n; c++) {
      const i = (r + 1) * stride + c + 1;
      solution[r][c] = island[i] ? 1 : 0;
      clues[r][c] = show[i] ? sum[i] : -1;
    }
  }
  return { puzzle: { level, size: n, clues }, solution };
}

// The interactive inspector and verifier share a BFS over the public
// board. Component identity, not area or number of contacts, is the key.
export function analyze(puzzle, marks) {
  if (!validPuzzle(puzzle) || !validMarks(puzzle, marks))
    return { solved: false };
  const n = puzzle.size,
    ids = blank(n),
    areas = [0],
    circles = new Map();
  for (let r = 0; r < n; r++)
    for (let c = 0; c < n; c++) {
      if (marks[r][c] !== BLACK || ids[r][c]) continue;
      const id = areas.length;
      const queue = [r * n + c];
      ids[r][c] = id;
      for (const i of queue) {
        const y = Math.floor(i / n),
          x = i % n;
        for (const [dy, dx] of directions) {
          const rr = y + dy,
            cc = x + dx;
          if (marks[rr]?.[cc] !== BLACK || ids[rr][cc]) continue;
          ids[rr][cc] = id;
          queue.push(rr * n + cc);
        }
      }
      areas.push(queue.length);
    }
  let satisfied = 0,
    excess = 0;
  for (let r = 0; r < n; r++)
    for (let c = 0; c < n; c++) {
      const target = puzzle.clues[r][c];
      if (target < 0) continue;
      const islands = new Set();
      let sum = 0;
      for (const [dy, dx] of directions) {
        const id = ids[r + dy]?.[c + dx];
        if (id && !islands.has(id)) {
          islands.add(id);
          sum += areas[id];
        }
      }
      const status = sum === target ? 'met' : sum > target ? 'over' : 'under';
      if (status === 'met') satisfied++;
      if (status === 'over') excess++;
      circles.set(r * n + c, { sum, target, islands, status });
    }
  return {
    ids,
    areas,
    circles,
    satisfied,
    excess,
    solved: satisfied === circles.size,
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
    square(value.marks, size, DOT)
    ? { session_id: value.session_id, marks: value.marks }
    : null;
}

// The replay deliberately carries no clues. The server rechecks those
// against the persisted puzzle even when returning a previous receipt.
export function validReplay(payload) {
  if (!sessionShape(payload, 2) || !Array.isArray(payload.grid)) return false;
  const n = payload.grid.length;
  return (
    LEVELS.some((spec) => spec.size === n) &&
    square(payload.grid, n, BLACK) &&
    payload.grid.some((row) => row.includes(BLACK)) &&
    payload.grid.some((row) => row.includes(0))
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
    data.key === 'kurotto' &&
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
