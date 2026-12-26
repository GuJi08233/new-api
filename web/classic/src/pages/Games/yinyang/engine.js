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
const directions = [
  [-1, 0],
  [0, 1],
  [1, 0],
  [0, -1],
];

function inRange(value, max) {
  return (
    Number.isInteger(value) &&
    !Object.is(value, -0) &&
    value >= 0 &&
    value <= max
  );
}

function square(grid, n) {
  if (!Array.isArray(grid) || grid.length !== n) return false;
  for (const row of grid) {
    if (!Array.isArray(row) || row.length !== n) return false;
    for (const v of row) if (!inRange(v, 2)) return false;
  }
  return true;
}

export function validPuzzle(puzzle) {
  const n = puzzle?.size;
  if (
    !Number.isInteger(puzzle?.level) ||
    !n ||
    LEVELS[puzzle.level - 1]?.size !== n ||
    !square(puzzle.clues, n)
  )
    return false;
  return (
    puzzle.clues.some((row) => row.includes(1)) &&
    puzzle.clues.some((row) => row.includes(2))
  );
}

export function validMarks(puzzle, marks) {
  return (
    square(marks, puzzle.size) &&
    marks.every((row, r) =>
      row.every((v, c) => !puzzle.clues[r][c] || v === puzzle.clues[r][c]),
    )
  );
}

// Number the boundary edges clockwise, starting at the top left.
function exit(vertex, n, draw) {
  const r = Math.floor(vertex / (n - 1)) + 1,
    c = (vertex % (n - 1)) + 1;
  let pos = -1;
  if (r === 1) pos = c;
  else if (r === n - 1) pos = 3 * n - c;
  if ((c === 1 || c === n - 1) && (pos < 0 || draw(2) === 0))
    return c === 1 ? 4 * n - r : n + r;
  return pos;
}

// The divider visits each interior intersection once. As in pkg/yinyang,
// join one end to a neighbor and reverse the intervening segment, keeping
// the last path that reaches the boundary at both ends with balanced areas.
function divider(n, draw) {
  const m = n - 1,
    last = m * m - 1;
  const path = new Uint8Array(last + 1);
  for (let i = 0; i <= last; i++)
    path[i] = Math.floor(i / m) % 2 ? i + m - 1 - 2 * (i % m) : i;
  const best = path.slice(),
    exits = [1, 2 * n + 1];
  for (let k = 0; k < 2 * m * m; k++) {
    const move = draw(8),
      end = path[move < 4 ? 0 : last],
      d = directions[move % 4];
    const r = Math.floor(end / m) + d[0],
      c = (end % m) + d[1];
    if (r < 0 || r >= m || c < 0 || c >= m) continue;
    const j = path.indexOf(r * m + c);
    let lo = move < 4 ? 0 : j + 1,
      hi = move < 4 ? j - 1 : last;
    if (lo >= hi) continue;
    while (lo < hi) {
      const v = path[lo];
      path[lo++] = path[hi];
      path[hi--] = v;
    }
    const a = exit(path[0], n, draw),
      b = exit(path[last], n, draw);
    if (a < 0 || b < 0 || 5 * Math.abs(Math.abs(a - b) - 2 * n) > n * n)
      continue;
    best.set(path);
    exits[0] = a;
    exits[1] = b;
  }
  return { path: best, exits };
}

// A leaf has one like neighbor and at least one opposite neighbor.
// Removing it and attaching it to the other tree preserves both components.
function safeFlip(grid, r, c) {
  const old = grid[r][c];
  let same = 0;
  for (const [dy, dx] of directions) if (grid[r + dy]?.[c + dx] === old) same++;
  if (same !== 1) return false;
  for (const y of [r - 1, r + 1]) {
    for (const x of [c - 1, c + 1]) {
      if (
        grid[y]?.[x] &&
        grid[y][c] !== old &&
        grid[r][x] !== old &&
        grid[y][x] !== old
      )
        return false;
    }
  }
  grid[r][c] = 3 - old;
  return true;
}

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
    m = n - 1;
  const { path, exits } = divider(n, draw);
  const solution = blank(n);
  // Record crossings on the top row and down each column.
  for (const pos of exits) {
    const edge = Math.floor(pos / n);
    if (edge === 0) solution[0][pos] = 1;
    if (edge === 1) solution[pos - n][n - 1] = 1;
    if (edge === 3) solution[4 * n - pos][0] = 1;
  }
  for (let i = 1; i < path.length; i++) {
    const a = path[i],
      b = path[i - 1],
      r = Math.floor(a / m);
    if (r === Math.floor(b / m)) solution[r + 1][Math.max(a, b) % m] = 1;
  }
  let white = 0;
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      const color = r
        ? solution[r - 1][c]
        : c
          ? solution[r][c - 1]
          : draw(2) + 1;
      solution[r][c] = solution[r][c] ? 3 - color : color;
      if (solution[r][c] === 1) white++;
    }
  }
  for (const pos of exits) {
    const first = draw(2);
    for (let step = 0; step < 2; step++) {
      const side = (pos % n) - (first ^ step);
      let r = 0,
        c = side;
      switch (Math.floor(pos / n)) {
        case 1:
          r = side;
          c = n - 1;
          break;
        case 2:
          r = n - 1;
          c = n - 1 - side;
          break;
        case 3:
          r = n - 1 - side;
          c = 0;
          break;
      }
      const next = white + 2 * solution[r][c] - 3;
      if (
        5 * next >= 2 * n * n &&
        5 * next <= 3 * n * n &&
        safeFlip(solution, r, c)
      ) {
        white = next;
        break;
      }
    }
  }
  if (draw(2)) {
    for (let r = 0; r < n; r++)
      for (let c = 0; c < r; c++) {
        const v = solution[r][c];
        solution[r][c] = solution[c][r];
        solution[c][r] = v;
      }
  }
  // Shuffle disjoint 2x2 tiles. Reveal one clue per tile before adding
  // any second clues, which always take the opposite color.
  const clues = blank(n),
    tiles = (n * n) / 4,
    order = new Uint8Array(tiles);
  for (let i = 0; i < tiles; i++) {
    const j = draw(i + 1);
    order[i] = order[j];
    order[j] = i;
  }
  const count = [14, 24, 32][level - 1],
    first = draw(2);
  for (let i = 0; i < count; i++) {
    const tile = order[i % tiles],
      r = Math.floor(tile / (n / 2)) * 2,
      c = (tile % (n / 2)) * 2;
    const color =
      i < tiles ? 1 + ((i + first) % 2) : 2 - ((i - tiles + first) % 2);
    const start = draw(4);
    for (let k = 0; k < 4; k++) {
      const j = (start + k) % 4,
        y = r + Math.floor(j / 2),
        x = c + (j % 2);
      if (solution[y][x] === color) {
        clues[y][x] = color;
        break;
      }
    }
  }
  return { puzzle: { level, size: n, clues }, solution };
}

// Empty cells are potential bridges during play. Only mark islands
// that cannot be joined even if every remaining space takes this color.
// On a full board these are two ordinary four-neighbor BFS passes.
function islandsOf(grid, color) {
  const n = grid.length;
  const seen = new Uint8Array(n * n),
    queue = new Uint8Array(n * n);
  const islands = new Set();
  let largest = [];
  for (let start = 0; start < n * n; start++) {
    if (seen[start] || grid[Math.floor(start / n)][start % n] !== color)
      continue;
    const group = [];
    queue[0] = start;
    seen[start] = 1;
    let tail = 1;
    for (let head = 0; head < tail; head++) {
      const index = queue[head],
        r = Math.floor(index / n),
        c = index % n;
      if (grid[r][c] === color) group.push(index);
      for (const [dy, dx] of directions) {
        const y = r + dy,
          x = c + dx,
          next = y * n + x;
        if (
          y < 0 ||
          y >= n ||
          x < 0 ||
          x >= n ||
          seen[next] ||
          grid[y][x] === 3 - color
        )
          continue;
        seen[next] = 1;
        queue[tail++] = next;
      }
    }
    if (group.length > largest.length) {
      for (const i of largest) islands.add(i);
      largest = group;
    } else {
      for (const i of group) islands.add(i);
    }
  }
  return islands;
}

function layout(grid) {
  const n = grid.length;
  const blocks = new Set();
  let white = 0,
    black = 0;
  for (let r = 0; r < n; r++)
    for (let c = 0; c < n; c++) {
      const v = grid[r][c];
      if (!v) continue;
      if (v === 1) white++;
      else black++;
      if (
        r &&
        c &&
        grid[r - 1][c] === v &&
        grid[r][c - 1] === v &&
        grid[r - 1][c - 1] === v
      ) {
        const i = r * n + c;
        blocks
          .add(i)
          .add(i - 1)
          .add(i - n)
          .add(i - n - 1);
      }
    }
  const whiteIslands = islandsOf(grid, 1),
    blackIslands = islandsOf(grid, 2);
  return {
    white,
    black,
    blocks,
    whiteIslands,
    blackIslands,
    solved:
      white > 0 &&
      black > 0 &&
      white + black === n * n &&
      !blocks.size &&
      !whiteIslands.size &&
      !blackIslands.size,
  };
}

export function analyze(puzzle, marks) {
  if (!validPuzzle(puzzle) || !validMarks(puzzle, marks))
    return { solved: false };
  return layout(marks);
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

export function validReplay(payload) {
  if (!sessionShape(payload, 2) || !Array.isArray(payload.grid)) return false;
  const n = payload.grid.length;
  if (!LEVELS.some((spec) => spec.size === n) || !square(payload.grid, n))
    return false;
  return layout(payload.grid).solved;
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
    data.key === 'yinyang' &&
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
