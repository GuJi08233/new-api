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
export function blank(n) {
  const grid = new Array(n);
  for (let r = 0; r < n; r++) grid[r] = new Array(n).fill(0);
  return grid;
}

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

function square(grid, n, max) {
  if (!Array.isArray(grid) || grid.length !== n) return false;
  for (const row of grid) {
    if (!Array.isArray(row) || row.length !== n) return false;
    for (const v of row) if (!inRange(v, max)) return false;
  }
  return true;
}

export function validPuzzle(puzzle) {
  const n = puzzle?.size;
  return (
    Number.isInteger(puzzle?.level) &&
    Number.isInteger(n) &&
    LEVELS[puzzle.level - 1]?.size === n &&
    square(puzzle.clues, n, n * n)
  );
}

export const initialMarks = (puzzle) => blank(puzzle.size);

export function validMarks(puzzle, marks) {
  return (
    square(marks, puzzle.size, DOT) &&
    marks.every((row, r) => row.every((v, c) => !v || puzzle.clues[r][c] === 0))
  );
}

// The same unsigned LCG and row masks as pkg/mochikoro. A set bit is
// white. The complementary first pair creates a connected zigzag.
// Extend one complete run, or omit one cell from the complement. Within
// a gap at most one black pair can line up vertically, preventing pools.
function nextRow(mask, prev, older, oldest, bit) {
  const complement = mask ^ prev;
  let row = complement;
  if (prev & bit) {
    if (bit & older & oldest) return row;
    let run = bit;
    for (let more = bit << 1; more & prev; more <<= 1) run |= more;
    for (let more = bit >> 1; more & prev; more >>= 1) run |= more;
    row = (row & ~((run << 1) | (run >> 1))) | run;
  } else {
    row &= ~bit;
  }
  const gaps = mask ^ row;
  if (gaps & (gaps >> 1) & (gaps >> 2) & (gaps >> 3)) return complement;
  const contacts = prev | (prev << 1) | (prev >> 1);
  for (let rest = row; rest;) {
    const start = rest & -rest;
    const run = rest & ~(rest + start);
    if (!(run & contacts)) return complement;
    rest &= ~run;
  }
  return row;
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
    mask = (1 << n) - 1;
  const rows = new Uint16Array(n),
    blocks = [];
  for (let attempt = 0; attempt <= 32; attempt++) {
    if (attempt === 32) seed = 4;
    let top = 0;
    for (let i = 0, color = draw(2); i < n; color ^= 1) {
      const length = 1 + draw(3);
      if (color) top |= ((1 << length) - 1) << i;
      i += length;
    }
    rows[0] = top & mask;
    rows[1] = mask & ~top;
    for (let r = 2; r < n; r++)
      rows[r] = nextRow(
        mask,
        rows[r - 1],
        rows[r - 2],
        rows[r - 3] ?? 0,
        1 << draw(n),
      );
    blocks.length = 0;
    let white = 0,
      bars = 0,
      boxes = 0;
    for (let r = 0; r < n; r++) {
      const row = rows[r];
      for (let c = 0; c < n; c++) {
        if (
          !(row & (1 << c)) ||
          (c && row & (1 << (c - 1))) ||
          (r && rows[r - 1] & (1 << c))
        )
          continue;
        let w = 1,
          h = 1;
        while (row & (1 << (c + w))) w++;
        while (r + h < n && rows[r + h] & (1 << c)) h++;
        blocks.push({ r, c, w, h });
        white += w * h;
        if (w > 1 && h > 1) boxes++;
        else if (w + h > 2) bars++;
      }
    }
    if (
      white * 100 >= 45 * n * n &&
      white * 100 <= 65 * n * n &&
      blocks.length >= 5 &&
      boxes &&
      bars
    )
      break;
  }
  const turn = draw(8);
  const put = (grid, r, c, value) => {
    if (turn & 1) r = n - 1 - r;
    if (turn & 2) c = n - 1 - c;
    if (turn & 4) grid[c][r] = value;
    else grid[r][c] = value;
  };
  const solution = blank(n),
    clues = blank(n);
  for (let r = 0; r < n; r++)
    for (let c = 0; c < n; c++)
      if (!(rows[r] & (1 << c))) put(solution, r, c, BLACK);
  const count = blocks.length;
  const low = Math.ceil((count * 65) / 100),
    high = Math.floor((count * 85) / 100);
  const shown = low + draw(high - low + 1);
  for (let i = 0; i < count; i++) {
    const j = i + draw(count - i);
    [blocks[i], blocks[j]] = [blocks[j], blocks[i]];
  }
  for (let i = 0; i < shown; i++) {
    if (i < 2) {
      for (let j = i; j < count; j++) {
        const { w, h } = blocks[j];
        if (
          (!i && Math.min(w, h) > 1) ||
          (i === 1 && Math.min(w, h) === 1 && w + h > 2)
        ) {
          [blocks[i], blocks[j]] = [blocks[j], blocks[i]];
          break;
        }
      }
    }
    const { r, c, w, h } = blocks[i];
    put(clues, r + draw(h), c + draw(w), w * h);
  }
  return { puzzle: { level, size: n, clues }, solution };
}

// Work solely from the public board. Each flood stores one island object
// per component so a cursor anywhere on its boundary sees the same count.
export function analyze(puzzle, marks) {
  if (!validPuzzle(puzzle) || !validMarks(puzzle, marks))
    return { solved: false };
  const n = puzzle.size,
    islands = [],
    byCell = new Array(n * n);
  const invalid = new Set(),
    pools = new Set();
  let satisfied = 0,
    total = 0;
  for (let r = 0; r < n; r++)
    for (let c = 0; c < n; c++) {
      const i = r * n + c;
      if (marks[r][c] === BLACK) {
        if (
          r &&
          c &&
          marks[r - 1][c] === BLACK &&
          marks[r][c - 1] === BLACK &&
          marks[r - 1][c - 1] === BLACK
        ) {
          for (const cell of [i, i - 1, i - n, i - n - 1]) {
            pools.add(cell);
            invalid.add(cell);
          }
        }
        continue;
      }
      if (byCell[i]) continue;
      const cells = [i];
      const island = { cells };
      islands.push(island);
      byCell[i] = island;
      let left = c,
        right = c,
        bottom = r,
        count = 0,
        target = 0;
      for (const cell of cells) {
        const y = Math.floor(cell / n),
          x = cell % n;
        left = Math.min(left, x);
        right = Math.max(right, x);
        bottom = Math.max(bottom, y);
        if (puzzle.clues[y][x]) {
          target = puzzle.clues[y][x];
          count++;
        }
        for (const [dy, dx] of directions) {
          const rr = y + dy,
            cc = x + dx,
            j = rr * n + cc;
          if (
            rr < 0 ||
            rr >= n ||
            cc < 0 ||
            cc >= n ||
            marks[rr][cc] === BLACK ||
            byCell[j]
          )
            continue;
          cells.push(j);
          byCell[j] = island;
        }
      }
      const width = right - left + 1,
        height = bottom - r + 1,
        area = cells.length;
      let status = 'met';
      if (count > 1) status = 'multiple';
      else if (width * height !== area) status = 'corner';
      else if (target && area !== target)
        status = area > target ? 'over' : 'under';
      Object.assign(island, { width, height, area, target, count, status });
      total += count;
      if (status === 'met') satisfied += count;
      else if (status !== 'under') {
        for (const cell of cells) invalid.add(cell);
      }
    }
  // Traverse the diagonal contact graph. Orthogonal edges are already
  // accounted for by visiting every cell of each reached rectangle.
  const connected = new Set(islands.slice(0, 1));
  for (const island of connected) {
    for (const i of island.cells) {
      const r = Math.floor(i / n),
        c = i % n;
      for (const dy of [-1, 1]) {
        const j = (r + dy) * n + c;
        if (c > 0 && byCell[j - 1]) connected.add(byCell[j - 1]);
        if (c + 1 < n && byCell[j + 1]) connected.add(byCell[j + 1]);
      }
    }
  }
  const disconnected = connected.size !== islands.length;
  if (disconnected) {
    for (const island of islands) {
      for (const i of island.cells) invalid.add(i);
    }
  }
  return {
    islands,
    byCell,
    invalid,
    pools,
    disconnected,
    satisfied,
    total,
    solved: islands.length > 0 && !invalid.size && satisfied === total,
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
    sessionShape(session, 4) &&
    validPuzzle(session) &&
    session.clues.some((row) => row.some(Boolean))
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
  const spec = LEVELS.find(({ size }) => size === payload.grid.length);
  return (
    !!spec &&
    verify({ ...spec, clues: blank(spec.size) }, payload.grid) &&
    payload.grid.some((row) => row.includes(BLACK))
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
    data.key === 'mochikoro' &&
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
