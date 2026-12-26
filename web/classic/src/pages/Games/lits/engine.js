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

function neighbors(n) {
  return Array.from({ length: n * n }, (_, i) => {
    const cells = [];
    if (i >= n) cells.push(i - n);
    if (i + n < n * n) cells.push(i + n);
    if (i % n) cells.push(i - 1);
    if (i % n < n - 1) cells.push(i + 1);
    return cells;
  });
}

// Lazily index the same 18 orientations as pkg/lits. A production game
// loads a public partition from the server and never needs these tables.
const boards = new Map();
function boardFor(n) {
  if (boards.has(n)) return boards.get(n);
  const templates = [
    [1, '0124'],
    [1, '0126'],
    [1, '0456'],
    [1, '2456'],
    [2, '0123'],
    [3, '0125'],
    [3, '1456'],
    [4, '0156'],
    [4, '1245'],
  ];
  const choices = Array.from({ length: n * n }, () => []);
  for (let i = 0; i < n * n; i++) {
    const r = Math.floor(i / n),
      c = i % n;
    for (const [kind, form] of templates) {
      for (let axis = 0; axis < 2; axis++) {
        const cells = [];
        for (const digit of form) {
          const y = r + (axis ? digit % 4 : Math.floor(digit / 4));
          const x = c + (axis ? Math.floor(digit / 4) : digit % 4);
          if (y >= n || x >= n) break;
          cells.push(y * n + x);
        }
        if (cells.length !== 4) continue;
        // Visit the anchor first, then wrap around the template.
        // This also determines the order of the next frontier.
        for (let k = 0; k < 4; k++) {
          const piece = cells.slice(k).concat(cells.slice(0, k));
          choices[piece[0]].push({ kind, cells: piece });
        }
      }
    }
  }
  const board = { choices, adjacent: neighbors(n) };
  boards.set(n, board);
  return board;
}

// Attach each piece by exactly one edge, then expand every region by
// one adjacent white cell per pass until the board is covered.
function grow({ choices, adjacent }, pick, owners, black) {
  const area = owners.length;
  const touch = new Int8Array(area);
  const frontier = [pick(area)],
    regions = [],
    kinds = new Set();
  while (frontier.length && regions.length < Math.ceil(area / 7)) {
    const k = pick(frontier.length),
      anchor = frontier[k];
    frontier[k] = frontier[frontier.length - 1];
    frontier.pop();
    if (touch[anchor] < 0) continue;
    const options = choices[anchor],
      start = pick(options.length);
    for (let j = 0; j < options.length; j++) {
      const { kind, cells } = options[(start + j) % options.length];
      if (
        touch[anchor] === kind ||
        touch[cells[1]] ||
        touch[cells[2]] ||
        touch[cells[3]]
      )
        continue;
      for (const i of cells) {
        touch[i] = -1;
        owners[i] = regions.length + 1;
        black[i] = 1;
      }
      for (const i of cells) {
        for (const next of adjacent[i]) {
          if (!touch[next]) {
            touch[next] = kind;
            frontier.push(next);
          } else touch[next] = -1;
        }
      }
      regions.push(cells.slice());
      kinds.add(kind);
      break;
    }
  }
  const count = regions.length;
  if (count * 9 < area || kinds.size < 3) return false;
  const edges = [];
  let remaining = area - 4 * count;
  while (remaining) {
    const before = remaining,
      start = pick(count);
    for (let j = 0; j < count; j++) {
      const id = (start + j) % count,
        region = regions[id];
      if (region.length === 10) continue;
      edges.length = 0;
      for (const i of region)
        for (const next of adjacent[i]) if (!owners[next]) edges.push(next);
      if (!edges.length) {
        if (region.length === 4) return false;
        continue;
      }
      const cell = edges[pick(edges.length)];
      owners[cell] = id + 1;
      region.push(cell);
      remaining--;
    }
    if (before === remaining) return false;
  }
  return true;
}

export function generate(level, seed) {
  if (
    !Number.isInteger(level) ||
    !LEVELS[level - 1] ||
    !inRange(seed, 0xffffffff)
  )
    return null;
  const n = LEVELS[level - 1].size,
    board = boardFor(n);
  const pick = (limit) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor((seed * limit) / 0x100000000);
  };
  const owners = new Uint8Array(n * n),
    black = new Uint8Array(n * n);
  for (let attempt = 0; ; attempt++) {
    if (attempt === 12) seed = [1, 1, 0][level - 1];
    if (grow(board, pick, owners, black)) break;
    owners.fill(0);
    black.fill(0);
  }
  const regions = blank(n),
    solution = blank(n);
  for (let i = 0; i < n * n; i++) {
    regions[Math.floor(i / n)][i % n] = owners[i] - 1;
    solution[Math.floor(i / n)][i % n] = black[i];
  }
  return { puzzle: { level, size: n, regions }, solution };
}

// Partition checks and answer checks never use the generator's placements.
function component(values, first, seen, adjacent) {
  const queue = [first];
  seen[first] = 1;
  for (let head = 0; head < queue.length; head++)
    for (const next of adjacent[queue[head]]) {
      if (!seen[next] && values[next] === values[first]) {
        seen[next] = 1;
        queue.push(next);
      }
    }
  return queue;
}

function partition(puzzle) {
  const n = puzzle?.size;
  if (
    !Number.isInteger(puzzle?.level) ||
    !n ||
    LEVELS[puzzle.level - 1]?.size !== n ||
    !square(puzzle.regions, n, (n * n) / 4 - 1)
  )
    return null;
  const owners = puzzle.regions.flat(),
    adjacent = neighbors(n);
  const seen = new Uint8Array(n * n),
    regions = [];
  let count = 0;
  for (let i = 0; i < owners.length; i++) {
    if (seen[i]) continue;
    const id = owners[i];
    if (regions[id]) return null;
    const region = component(owners, i, seen, adjacent);
    if (region.length < 4) return null;
    regions[id] = region;
    count++;
  }
  return count === regions.length ? { regions, owners, adjacent } : null;
}

export function validPuzzle(puzzle) {
  return !!partition(puzzle);
}

export function validMarks(puzzle, marks) {
  return square(marks, puzzle?.size, 2);
}

// Transpose tall pieces into a 3×2 bounding box. The eight masks include
// both mirror images, but no square or disconnected arrangement.
function letter(cells, n) {
  if (cells.length !== 4) return null;
  const rows = cells.map((i) => Math.floor(i / n)),
    cols = cells.map((i) => i % n);
  const top = Math.min(...rows),
    left = Math.min(...cols);
  const h = Math.max(...rows) - top + 1,
    w = Math.max(...cols) - left + 1;
  if (Math.max(h, w) === 4 && Math.min(h, w) === 1) return 'I';
  if (Math.max(h, w) !== 3 || Math.min(h, w) !== 2) return null;
  let mask = 0;
  for (let i = 0; i < 4; i++) {
    const r = rows[i] - top,
      c = cols[i] - left;
    mask |= 1 << (h > w ? 3 * c + r : 3 * r + c);
  }
  switch (mask) {
    case 0b111001:
    case 0b111100:
    case 0b001111:
    case 0b100111:
      return 'L';
    case 0b111010:
    case 0b010111:
      return 'T';
    case 0b011110:
    case 0b110011:
      return 'S';
    default:
      return null;
  }
}

function network(values, n, adjacent) {
  const squares = new Set(),
    islands = new Set(),
    seen = new Uint8Array(n * n);
  let largest = [],
    black = 0;
  for (let i = 0; i < n * n; i++) {
    if (values[i] !== 1) continue;
    black++;
    if (
      i >= n &&
      i % n &&
      values[i - 1] === 1 &&
      values[i - n] === 1 &&
      values[i - n - 1] === 1
    )
      squares
        .add(i)
        .add(i - 1)
        .add(i - n)
        .add(i - n - 1);
    if (seen[i]) continue;
    const group = component(values, i, seen, adjacent);
    if (group.length > largest.length) {
      for (const cell of largest) islands.add(cell);
      largest = group;
    } else for (const cell of group) islands.add(cell);
  }
  return { black, squares, islands };
}

// Dots are local notes. Show unfinished regions separately from complete
// but illegal sets, and label valid pieces even if two labels conflict.
export function analyze(puzzle, marks) {
  const layout = partition(puzzle);
  if (!layout || !validMarks(puzzle, marks)) return { solved: false };
  const { regions, owners, adjacent } = layout;
  const n = puzzle.size,
    values = marks.flat();
  const { black, squares, islands } = network(values, n, adjacent);
  const pieces = regions.map((region) => region.filter((i) => values[i] === 1));
  const shapes = pieces.map((cells) => letter(cells, n));
  const invalidRegions = new Set(),
    incomplete = new Set(),
    same = new Set();
  let met = 0;
  for (const [id, region] of regions.entries()) {
    const cells = pieces[id];
    if (!shapes[id]) {
      if (cells.length >= 4 || region.filter((i) => values[i] !== 2).length < 4)
        invalidRegions.add(id);
      else if (cells.length) incomplete.add(id);
      continue;
    }
    met++;
    for (const i of cells) {
      for (const next of adjacent[i]) {
        const other = owners[next];
        if (values[next] === 1 && other !== id && shapes[id] === shapes[other])
          same.add(i).add(next);
      }
    }
  }
  return {
    pieces,
    shapes,
    invalidRegions,
    incomplete,
    same,
    squares,
    islands,
    black,
    met,
    total: regions.length,
    solved:
      met === regions.length && !same.size && !squares.size && !islands.size,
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
  // The replay contains no partition. Check the network locally, then
  // let the server validate each region against the original session.
  const { black, squares, islands } = network(
    payload.grid.flat(),
    n,
    neighbors(n),
  );
  return black > 0 && black % 4 === 0 && !squares.size && !islands.size;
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
    value >= 0 &&
    value <= Number.MAX_SAFE_INTEGER &&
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
    inRange(rule?.daily_rewards, 100) &&
    inRange(rule.min_seconds_per_coin, 3600) &&
    Array.isArray(rule.tiers) &&
    rule.tiers.length > 0 &&
    rule.tiers.length <= LEVELS.length &&
    // Array.every skips holes, but the reward display reads every tier.
    Array.from(rule.tiers).every(
      (tier, index, tiers) =>
        inRange(tier?.score, LEVELS.length) &&
        tier.score > 0 &&
        Object.keys(tier).length === 2 &&
        nonnegative(tier.coins) &&
        tier.coins >= 0.01 &&
        tier.coins <= 100 &&
        Number(tier.coins.toFixed(2)) === tier.coins &&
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
    data.key === 'lits' &&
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
