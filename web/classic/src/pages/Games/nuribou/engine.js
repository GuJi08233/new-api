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
  if (
    !Number.isInteger(puzzle?.level) ||
    !Number.isInteger(n) ||
    LEVELS[puzzle.level - 1]?.size !== n ||
    !square(puzzle.clues, n, n * n)
  )
    return false;
  let area = 0;
  for (const row of puzzle.clues) for (const k of row) area += k;
  return area > 0 && area <= n * n;
}

export const initialMarks = (puzzle) => blank(puzzle.size);

export function validMarks(puzzle, marks) {
  return (
    square(marks, puzzle.size, DOT) &&
    marks.every((row, r) => row.every((v, c) => !v || !puzzle.clues[r][c]))
  );
}

const shortFirst = [1, 2, 3, 4],
  twoFirst = [2, 1, 3, 4];

// Keep the draw order, padded positions and island traversal identical to
// pkg/nuribou/generate.go. Reuse the scratch buffers across attempts.
class Layout {
  constructor(n, seed) {
    this.seed = seed;
    this.n = n;
    const stride = n + 2;
    this.stride = stride;
    this.steps = [-stride, stride, -1, 1];
    this.diagonals = [-stride - 1, -stride + 1, stride - 1, stride + 1];
    this.bar = new Int8Array(stride * stride);
    this.blocked = new Uint8Array(stride * stride);
    this.seen = new Int8Array(stride * stride);
    this.cells = new Uint8Array(n * n);
    this.ends = new Uint8Array(n * n);
  }

  draw(limit) {
    this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0;
    return Math.floor((this.seed * limit) / 0x100000000);
  }

  place(i, step, length) {
    const { stride, bar, blocked, diagonals } = this;
    const end = i + (length - 1) * step;
    for (let j = i; j <= end; j += step) if (blocked[j]) return false;
    // Inside the bar a diagonal contact would also be an orthogonal
    // contact, which the blocked mask already excludes.
    let pairs = this.pairs;
    for (let j = i; j <= end; j += Math.max(1, end - i)) {
      for (let d = 0; d < 4; d++) {
        const k = bar[j + diagonals[d]];
        if (k === length) return false;
        if (k > 0)
          pairs |= 1 << (4 * Math.min(k, length) + Math.max(k, length));
      }
    }
    for (let j = i; j <= end; j += step) {
      bar[j] = length;
      blocked[j] = blocked[j - 1] = blocked[j + 1] = 1;
      blocked[j - stride] = blocked[j + stride] = 1;
    }
    if (length > 1) this.axes |= step === 1 ? 1 : 2;
    this.black += length;
    this.pairs = pairs;
    this.lengths |= 1 << length;
    return true;
  }

  build(minimum) {
    const { n, stride, blocked, bar } = this;
    blocked.fill(0);
    bar.fill(0);
    this.black = this.axes = this.pairs = this.lengths = 0;
    for (let i = 0; i < stride; i++) {
      const bottom = stride * (stride - 1) + i,
        left = i * stride,
        right = left + stride - 1;
      blocked[i] = blocked[bottom] = blocked[left] = blocked[right] = 1;
      bar[i] = bar[bottom] = bar[left] = bar[right] = -1;
    }
    for (let length = 4; length >= 3; length--) {
      for (let attempt = 0; attempt < 16; attempt++) {
        let i = (this.draw(2) + 1) * stride + this.draw(n - length + 1) + 1,
          step = 1;
        if (this.draw(2) === 0) {
          step = stride;
          i = (i % stride) * stride + Math.floor(i / stride);
        }
        if (this.place(i, step, length)) break;
      }
    }
    for (let r = 1; r <= n; r++) {
      for (let c = 1; c <= n; c++) {
        const i = r * stride + c;
        if (blocked[i]) continue;
        const step = this.draw(2) === 0 ? stride : 1;
        const order = this.draw(4) === 0 ? twoFirst : shortFirst;
        for (let k = 0; k < 4; k++) {
          const length = order[k];
          if (
            this.place(i, step, length) ||
            (length > 1 && this.place(i, stride + 1 - step, length))
          )
            break;
        }
      }
      if (
        r < n - 1 ||
        this.black * 100 < 35 * n * n ||
        this.black * 100 > 55 * n * n ||
        this.lengths !== 0b11110 ||
        this.axes !== 3
      )
        continue;
      let pairs = 0;
      for (let bits = this.pairs; bits; bits &= bits - 1) pairs++;
      if (pairs >= 3 && this.islands(minimum)) return true;
    }
    return false;
  }

  islands(minimum) {
    const { n, stride, steps, cells, ends, seen, bar } = this;
    seen.set(bar);
    this.count = 0;
    let tail = 0;
    for (let r = 1; r <= n; r++) {
      for (let c = 1; c <= n; c++) {
        const i = r * stride + c;
        if (seen[i]) continue;
        const start = tail;
        cells[tail++] = i;
        seen[i] = 1;
        for (let head = start; head < tail; head++) {
          for (let d = 0; d < 4; d++) {
            const j = cells[head] + steps[d];
            if (seen[j]) continue;
            seen[j] = 1;
            cells[tail++] = j;
          }
          if (tail - start > 12) return false;
        }
        ends[this.count++] = tail;
      }
    }
    return this.count >= minimum;
  }
}

export function generate(level, seed) {
  if (
    !Number.isInteger(level) ||
    !LEVELS[level - 1] ||
    !inRange(seed, 0xffffffff)
  )
    return null;
  const n = LEVELS[level - 1].size;
  const layout = new Layout(n, seed);
  for (let attempt = 0; ; attempt++) {
    if (attempt === 32) {
      // The same first-pass fallback as Go. Keep clue draws seed-specific.
      const saved = layout.seed;
      layout.seed = 5;
      if (!layout.build(4 * level)) return null;
      layout.seed = saved;
      break;
    }
    if (layout.build(4 * level)) break;
  }
  const { bar, cells, ends, count, stride } = layout;
  for (let start = 0, k = 0; k < count; k++) {
    const area = ends[k] - start;
    bar[cells[start + layout.draw(area)]] = -area;
    start = ends[k];
  }
  const orientation = layout.draw(8),
    solution = blank(n),
    clues = blank(n);
  for (let r = 0; r < n; r++)
    for (let c = 0; c < n; c++) {
      let y = orientation & 1 ? n - 1 - r : r,
        x = orientation & 2 ? n - 1 - c : c;
      if (orientation & 4) [y, x] = [x, y];
      const value = bar[(r + 1) * stride + c + 1];
      if (value > 0) solution[y][x] = BLACK;
      if (value < 0) clues[y][x] = -value;
    }
  return { puzzle: { level, size: n, clues }, solution };
}

// The solution checker walks the player's grid, independent of Layout.
// A second pass over only locked clues and pencil dots locates definite
// white conflicts without treating every undecided cell as a commitment.
function components(marks, clues, confirmedOnly = false) {
  const n = marks.length;
  const ids = blank(n),
    groups = [null];
  for (let r = 0; r < n; r++)
    for (let c = 0; c < n; c++) {
      if (ids[r][c] || (confirmedOnly && !clues[r][c] && marks[r][c] !== DOT))
        continue;
      const black = marks[r][c] === BLACK;
      const id = groups.length,
        cells = [r * n + c];
      ids[r][c] = id;
      let minR = r,
        maxR = r,
        minC = c,
        maxC = c,
        target = 0,
        numbers = 0;
      for (const i of cells) {
        const y = Math.floor(i / n),
          x = i % n;
        minR = Math.min(minR, y);
        maxR = Math.max(maxR, y);
        minC = Math.min(minC, x);
        maxC = Math.max(maxC, x);
        if (clues?.[y][x]) {
          numbers++;
          target = clues[y][x];
        }
        for (const [dy, dx] of directions) {
          const rr = y + dy,
            cc = x + dx;
          if (
            rr < 0 ||
            cc < 0 ||
            rr >= n ||
            cc >= n ||
            ids[rr][cc] ||
            (marks[rr][cc] === BLACK) !== black
          )
            continue;
          if (confirmedOnly && !clues[rr][cc] && marks[rr][cc] !== DOT)
            continue;
          ids[rr][cc] = id;
          cells.push(rr * n + cc);
        }
      }
      const straight =
        (minR === maxR || minC === maxC) &&
        cells.length === (maxR - minR + 1) * (maxC - minC + 1);
      groups.push({
        black,
        cells,
        numbers,
        target,
        straight,
        vertical: minR !== maxR,
      });
    }
  return { ids, groups };
}

// The bar rules can also reject corrupt replays, whose payload has no clues.
function inspectBars({ ids, groups }) {
  const n = ids.length;
  const errors = new Set(),
    conflicts = new Set();
  for (const group of groups.slice(1)) {
    if (group.black && !group.straight) {
      errors.add('bend');
      conflicts.add(group);
    }
  }
  for (let r = 1; r < n; r++)
    for (let c = 0; c < n; c++) {
      const a = groups[ids[r][c]];
      if (!a.black) continue;
      for (const x of [c - 1, c + 1]) {
        const b = groups[ids[r - 1][x]];
        if (b?.black && a !== b && a.cells.length === b.cells.length) {
          errors.add('equal');
          conflicts.add(a);
          conflicts.add(b);
        }
      }
    }
  return { errors, conflicts };
}

export function analyze(puzzle, marks) {
  if (!validPuzzle(puzzle) || !validMarks(puzzle, marks))
    return { solved: false };
  const board = components(marks, puzzle.clues);
  const { ids, groups } = board;
  const { errors, conflicts } = inspectBars(board);
  let total = 0,
    satisfied = 0,
    remaining = puzzle.size * puzzle.size;
  for (const row of puzzle.clues) {
    for (const k of row) {
      if (k) total++;
      remaining -= k;
    }
  }
  const regions = groups.slice(1);
  for (const group of regions) {
    if (group.black) remaining -= group.cells.length;
  }
  // Once all black cells are placed, every remaining cell must be white.
  // Until then only flag definite conflicts in the partial islands.
  let solved = !errors.size;
  for (const group of regions) {
    if (group.black) continue;
    if (group.numbers === 1 && group.cells.length === group.target) {
      satisfied++;
      continue;
    }
    solved = false;
    if (
      remaining <= 0 ||
      group.numbers === 0 ||
      group.cells.length < group.target
    ) {
      errors.add('area');
      conflicts.add(group);
    }
  }
  if (remaining > 0) {
    for (const group of components(marks, puzzle.clues, true).groups.slice(1)) {
      if (
        group.numbers > 1 ||
        (group.target && group.cells.length > group.target)
      ) {
        errors.add('area');
        conflicts.add(group);
      }
    }
  }
  const invalid = new Set();
  for (const group of conflicts) for (const i of group.cells) invalid.add(i);
  return { solved, ids, groups, invalid, errors, satisfied, total };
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
    payload.grid.some((row) => row.includes(0)) &&
    !inspectBars(components(payload.grid)).errors.size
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
    data.key === 'nuribou' &&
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
