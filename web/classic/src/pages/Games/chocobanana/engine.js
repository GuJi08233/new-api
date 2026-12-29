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
  return square(marks, puzzle.size, DOT);
}

// A white rectangle has the same maximal horizontal run in every row.
// Check the entire run, including both edges, until it stops or branches.
function whiteBox(rows, n, r, bit) {
  const row = rows[r];
  let run = bit;
  for (let b = bit << 1; row & b; b <<= 1) run |= b;
  for (let b = bit >> 1; row & b; b >>= 1) run |= b;
  const border = run | (run << 1) | (run >> 1);
  for (let y = r - 1; y >= 0 && rows[y] & run; y--)
    if ((rows[y] & border) !== run) return false;
  for (let y = r + 1; y < n && rows[y] & run; y++)
    if ((rows[y] & border) !== run) return false;
  return true;
}

// Require a white perimeter. Each side is contiguous, so one probe per
// side covers every white component that could change shape.
function place(rows, n, r, c, h, w) {
  if (r + h > n || c + w > n) return false;
  const run = ((1 << w) - 1) << c;
  const sides = ((run << 1) | (run >> 1) | run) & ((1 << n) - 1);
  if (
    (r && (rows[r - 1] & run) !== run) ||
    (r + h < n && (rows[r + h] & run) !== run)
  )
    return false;
  for (let y = r; y < r + h; y++) if ((rows[y] & sides) !== sides) return false;
  for (let y = r; y < r + h; y++) rows[y] ^= run;
  if (
    (c && whiteBox(rows, n, r, 1 << (c - 1))) ||
    (c + w < n && whiteBox(rows, n, r, 1 << (c + w))) ||
    (r && whiteBox(rows, n, r - 1, 1 << c)) ||
    (r + h < n && whiteBox(rows, n, r + h, 1 << c))
  ) {
    for (let y = r; y < r + h; y++) rows[y] ^= run;
    return false;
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
  const draw = (limit) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor((seed * limit) / 0x100000000);
  };
  const n = LEVELS[level - 1].size,
    cells = n * n,
    required = [5, 8, 12][level - 1];
  const rows = new Uint16Array(n),
    order = new Uint8Array(cells),
    queue = new Uint8Array(cells);
  const solution = blank(n),
    clues = blank(n),
    groups = [];
  for (let attempt = 0; attempt <= 32; attempt++) {
    // A known first-pass layout bounds work even for adversarial seeds.
    if (attempt === 32) seed = 0;
    for (let i = 0; i < cells; i++) order[i] = i;
    rows.fill((1 << n) - 1);
    groups.length = 0;
    let black = 0,
      kinds = 0;
    const target = Math.ceil((cells * (39 + draw(13))) / 100);
    for (let j = 0; j < cells && black < target; j++) {
      const k = j + draw(cells - j),
        i = order[k];
      order[k] = order[j];
      const r = Math.floor(i / n),
        c = i % n,
        bit = 1 << c;
      const need = (bit | (bit << 1) | (bit >> 1)) & ((1 << n) - 1);
      if (
        (rows[r] & need) !== need ||
        (r && !(rows[r - 1] & bit)) ||
        (r + 1 < n && !(rows[r + 1] & bit))
      )
        continue;
      // Begin with a box. In narrower gaps try both dominoes, then a square.
      let h = !black || draw(5) === 0 ? 2 : 1;
      let w = 2 + draw(2);
      if (draw(2)) [w, h] = [h, w];
      if (!place(rows, n, r, c, h, w)) {
        if (!black) continue;
        h = h >= 2 ? 2 : 1;
        w = 3 - h;
        if (!place(rows, n, r, c, h, w)) {
          [w, h] = [h, w];
          if (!place(rows, n, r, c, h, w)) {
            if (!place(rows, n, r, c, 1, 1)) continue;
            w = h = 1;
          }
        }
      }
      const area = w * h,
        kind = area === 1 ? 1 : area <= 3 ? 2 : 3;
      kinds |= 1 << kind;
      black += area;
      groups.push({ kind, area, cell: i + draw(h) * n + draw(w) });
    }
    if (
      kinds !== ((1 << 1) | (1 << 2) | (1 << 3)) ||
      black * 100 < 35 * cells ||
      black * 100 > 62 * cells
    )
      continue;
    const rectangles = groups.length;
    for (let r = 0; r < n; r++)
      for (let c = 0; c < n; c++)
        solution[r][c] = rows[r] & (1 << c) ? 0 : BLACK;
    // Consume the remaining white bits, sampling one cell of each region.
    for (let r = 0; r < n; r++)
      while (rows[r]) {
        let tail = 1;
        const bit = rows[r] & -rows[r];
        queue[0] = r * n + (31 - Math.clz32(bit));
        rows[r] ^= bit;
        for (let j = 0; j < tail; j++) {
          const v = queue[j],
            y = Math.floor(v / n),
            b = 1 << (v % n);
          if (rows[y] & (b >> 1)) {
            rows[y] ^= b >> 1;
            queue[tail++] = v - 1;
          }
          if (rows[y] & (b << 1)) {
            rows[y] ^= b << 1;
            queue[tail++] = v + 1;
          }
          if (y && rows[y - 1] & b) {
            rows[y - 1] ^= b;
            queue[tail++] = v - n;
          }
          if (y + 1 < n && rows[y + 1] & b) {
            rows[y + 1] ^= b;
            queue[tail++] = v + n;
          }
        }
        groups.push({ kind: 0, area: tail, cell: queue[draw(tail)] });
      }
    if (groups.length >= rectangles + 2 && groups.length * 65 >= 100 * required)
      break;
  }
  const count = groups.length;
  const low = Math.max(required, Math.ceil((count * 45) / 100)),
    high = Math.floor((count * 65) / 100);
  const shown = low + draw(high - low + 1);
  for (let i = 0; i < count; i++) {
    const j = i + draw(count - i);
    [groups[i], groups[j]] = [groups[j], groups[i]];
  }
  // Reserve one white region, singleton, bar and box before taking the rest.
  for (let i = 0; i < shown; i++) {
    if (i < 4) {
      let j = i;
      while (groups[j].kind !== i) j++;
      [groups[i], groups[j]] = [groups[j], groups[i]];
    }
    const { cell, area } = groups[i];
    clues[Math.floor(cell / n)][cell % n] = area;
  }
  return { puzzle: { level, size: n, clues }, solution };
}

// Match the submitted coloring even during play. In an unfinished white
// area, flag wrong numbers individually so the whole board doesn't turn
// red on the first edit. Shape errors concern the entire component.
export function analyze(puzzle, marks) {
  if (!validPuzzle(puzzle) || !validMarks(puzzle, marks))
    return { solved: false };
  const n = puzzle.size,
    byCell = new Array(n * n),
    groups = [],
    invalid = new Set();
  let total = 0,
    satisfied = 0,
    blackShape = false,
    whiteShape = false,
    over = false,
    under = false;
  for (let r = 0; r < n; r++)
    for (let c = 0; c < n; c++) {
      const start = r * n + c;
      if (byCell[start]) continue;
      const black = marks[r][c] === BLACK;
      const cells = [start],
        group = { black, cells };
      byCell[start] = group;
      groups.push(group);
      let left = c,
        right = c,
        bottom = r,
        open = false;
      for (const i of cells) {
        const y = Math.floor(i / n),
          x = i % n;
        left = Math.min(left, x);
        right = Math.max(right, x);
        bottom = Math.max(bottom, y);
        if (!marks[y][x]) open = true;
        for (const [dy, dx] of directions) {
          const rr = y + dy,
            cc = x + dx,
            j = rr * n + cc;
          if (
            rr < 0 ||
            rr >= n ||
            cc < 0 ||
            cc >= n ||
            byCell[j] ||
            (marks[rr][cc] === BLACK) !== black
          )
            continue;
          byCell[j] = group;
          cells.push(j);
        }
      }
      const area = cells.length,
        width = right - left + 1,
        height = bottom - r + 1;
      const shapeError = (area === width * height) !== black;
      let mismatch = false,
        target = 0;
      for (const i of cells) {
        const k = puzzle.clues[Math.floor(i / n)][i % n];
        if (!k) continue;
        total++;
        if (!target) target = k;
        if (k === area) {
          satisfied++;
        } else {
          mismatch = true;
          invalid.add(i);
          if (area > k) over = true;
          else under = true;
        }
      }
      if (shapeError && black) blackShape = true;
      if (shapeError && !black) whiteShape = true;
      if (shapeError || (mismatch && !open)) {
        for (const i of cells) invalid.add(i);
      }
      Object.assign(group, {
        area,
        width,
        height,
        target,
        status: shapeError || mismatch ? 'invalid' : 'met',
      });
    }
  return {
    groups,
    byCell,
    invalid,
    blackShape,
    whiteShape,
    over,
    under,
    satisfied,
    total,
    solved: invalid.size === 0,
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
    data.key === 'chocobanana' &&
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
