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

function square(grid, n, max = BLACK) {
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
    !square(puzzle.clues, n, (n * n) / 2)
  )
    return false;
  const { clues } = puzzle;
  let numbered = false;
  for (let r = 0; r < n; r++)
    for (let c = 0; c < n; c++) {
      if (!clues[r][c]) continue;
      if (clues[r - 1]?.[c] || clues[r][c - 1]) return false;
      numbered = true;
    }
  return numbered;
}

export function initialMarks(puzzle) {
  return puzzle.clues.map((row) => row.map((k) => (k ? BLACK : 0)));
}

export function validMarks(puzzle, marks) {
  return (
    square(marks, puzzle.size) &&
    marks.every((row, r) =>
      row.every((v, c) => !puzzle.clues[r][c] || v === BLACK),
    )
  );
}

// Build the transitions lazily. Online play only needs the verifier.
const transitions = new Map();
function rowChoices(n) {
  if (transitions.has(n)) return transitions.get(n);
  const limit = 1 << n,
    choices = [],
    masks = [];
  for (let mask = 0; mask < limit; mask++)
    if (!(mask & (mask << 1))) masks.push(mask);
  choices[limit] = masks;
  for (const a of masks) {
    choices[a] = masks.filter((b) => {
      const empty = (limit - 1) & ~(a | b);
      return !(a & b) && !(empty & (empty << 1));
    });
  }
  transitions.set(n, choices);
  return choices;
}

// Mirror pkg/aquapelago's row order, unsigned LCG and diagonal traversal.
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
    area = n * n;
  const choices = rowChoices(n);
  const rows = new Uint16Array(n),
    seen = new Uint16Array(n);
  const cells = new Uint8Array(area),
    lengths = new Uint8Array(area);
  let count, groups, last, begin, edge;
  // A diagonal cycle or a second border contact would split the sea.
  function trace(r, bit, parentRow, parentBit) {
    if (seen[r] & bit || count - begin === 5) return false;
    if (!r || r === n - 1 || bit === 1 || bit === 1 << (n - 1)) {
      if (edge) return false;
      edge = true;
    }
    seen[r] |= bit;
    cells[count++] = r * n + 31 - Math.clz32(bit);
    for (let y = r - 1; y <= r + 1; y += 2) {
      if (y < 0 || y > last) continue;
      let next = rows[y] & ((bit << 1) | (bit >> 1));
      if (y === parentRow) next &= ~parentBit;
      for (; next; next &= next - 1)
        if (!trace(y, next & -next, r, bit)) return false;
    }
    return true;
  }
  function allowed(row) {
    seen.fill(0);
    last = row;
    count = groups = 0;
    let singles = 0,
      pairs = 0,
      long = 0;
    for (let r = last; r >= 0; r--) {
      for (let mask = rows[r]; mask; mask &= mask - 1) {
        const bit = mask & -mask;
        if (seen[r] & bit) continue;
        begin = count;
        edge = false;
        if (!trace(r, bit, -1, 0)) return false;
        const size = count - begin;
        lengths[groups++] = size;
        if (size === 1) singles++;
        else if (size === 2) pairs++;
        else long++;
      }
      if (last < n - 1) return true;
    }
    return (
      singles > 0 &&
      pairs > 0 &&
      long > 0 &&
      pairs + long >= n / 2 - 1 &&
      groups >= n - 1 &&
      groups <= Math.floor(area / 6) + 2 &&
      (count - groups) * 10 >= area
    );
  }
  let budget;
  function fill(r, prev) {
    const options = choices[prev],
      start = draw(options.length);
    for (let j = 0; j < options.length; j++) {
      if (!budget) return false;
      budget--;
      const mask = options[(start + j) % options.length];
      rows[r] = mask;
      if (allowed(r) && (r === n - 1 || fill(r + 1, mask))) return true;
    }
    return false;
  }
  // Seed zero is a bounded fallback for the layout alone.
  for (let attempt = 0; ; attempt++) {
    budget = 96;
    if (attempt === 2) {
      const stream = seed;
      seed = 0;
      if (!fill(0, 1 << n)) return null;
      seed = stream;
      break;
    }
    if (fill(0, 1 << n)) break;
  }
  const symmetry = draw(8),
    clues = blank(n),
    solution = blank(n);
  for (const row of solution) row.fill(WHITE);
  let offset = 0;
  for (let g = 0; g < groups; g++) {
    const size = lengths[g],
      pick = draw(size);
    for (let j = 0; j < size; j++) {
      const i = cells[offset++];
      let r = Math.floor(i / n),
        c = i % n;
      if (symmetry & 1) [r, c] = [c, r];
      if (symmetry & 2) r = n - 1 - r;
      if (symmetry & 4) c = n - 1 - c;
      solution[r][c] = BLACK;
      if (j === pick) clues[r][c] = size;
    }
  }
  return { puzzle: { level, size: n, clues }, solution };
}

const diagonal = [
  [-1, -1],
  [-1, 1],
  [1, -1],
  [1, 1],
];

// Unknown cells are possible sea routes. Flag only committed white cells
// cut off from the largest connected sea, even through those routes.
function layout(grid) {
  const n = grid.length,
    squares = new Set(),
    islands = new Set(),
    touching = new Set();
  const seen = new Uint8Array(n * n);
  let largest = [],
    unknown = 0;
  for (let i = 0; i < n * n; i++) {
    const r = Math.floor(i / n),
      c = i % n,
      v = grid[r][c];
    if (v === BLACK) {
      if (grid[r - 1]?.[c] === BLACK) touching.add(i).add(i - n);
      if (grid[r][c - 1] === BLACK) touching.add(i).add(i - 1);
      continue;
    }
    if (!v) unknown++;
    else if (
      r &&
      c &&
      grid[r - 1][c] === WHITE &&
      grid[r][c - 1] === WHITE &&
      grid[r - 1][c - 1] === WHITE
    )
      squares
        .add(i)
        .add(i - 1)
        .add(i - n)
        .add(i - n - 1);
    if (seen[i]) continue;
    const queue = [i],
      whites = [];
    seen[i] = 1;
    for (const cell of queue) {
      const y = Math.floor(cell / n),
        x = cell % n;
      if (grid[y][x] === WHITE) whites.push(cell);
      for (const [dy, dx] of directions) {
        const next = cell + dy * n + dx,
          v = grid[y + dy]?.[x + dx];
        if (!seen[next] && (v === WHITE || v === 0)) {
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
  return { squares, islands, touching, unknown, hasWhite: largest.length > 0 };
}

// The verifier walks the marked cells directly, independent of generation.
// A short chain is an error only when it has no legal diagonal exit left.
export function analyze(puzzle, marks) {
  if (!validPuzzle(puzzle) || !validMarks(puzzle, marks))
    return { solved: false };
  const { squares, islands, touching, unknown, hasWhite } = layout(marks);
  const n = puzzle.size,
    seen = new Uint8Array(n * n),
    chains = new Map();
  for (let i = 0; i < n * n; i++) {
    if (seen[i] || marks[Math.floor(i / n)][i % n] !== BLACK) continue;
    const queue = [i],
      clues = [];
    seen[i] = 1;
    let open = false;
    for (const cell of queue) {
      const r = Math.floor(cell / n),
        c = cell % n;
      const k = puzzle.clues[r][c];
      if (k) clues.push([cell, k]);
      for (const [dy, dx] of diagonal) {
        const y = r + dy,
          x = c + dx,
          next = y * n + x;
        const v = marks[y]?.[x];
        if (v === BLACK && !seen[next]) {
          seen[next] = 1;
          queue.push(next);
        } else if (!open && v === 0) {
          open = directions.every(([a, b]) => marks[y + a]?.[x + b] !== BLACK);
        }
      }
    }
    const conflict = clues.some(([, k]) => k !== clues[0][1]);
    for (const [cell, k] of clues) {
      if (queue.length > k) chains.set(cell, 'over');
      else if (queue.length < k && !open) chains.set(cell, 'under');
      else if (conflict) chains.set(cell, 'conflict');
    }
  }
  const invalid = new Set([
    ...squares,
    ...islands,
    ...touching,
    ...chains.keys(),
  ]);
  return {
    squares,
    islands,
    touching,
    chains,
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

// Replays contain only the public session ID and a completed grid.
// Recheck its geometry before allowing a retry. The server owns the clues.
export function validReplay(payload) {
  if (!sessionShape(payload, 2) || !Array.isArray(payload.grid)) return false;
  const n = payload.grid.length;
  if (
    !LEVELS.some((spec) => spec.size === n) ||
    !square(payload.grid, n, BLACK)
  )
    return false;
  const { unknown, squares, islands, hasWhite, touching } = layout(
    payload.grid,
  );
  return (
    hasWhite && !unknown && !squares.size && !islands.size && !touching.size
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
    data.key === 'aquapelago' &&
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
