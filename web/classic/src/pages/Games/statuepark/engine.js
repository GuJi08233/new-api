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

export const LEVELS = [6, 7, 8].map((size, i) => ({ level: i + 1, size }));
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

const BLACK = 1,
  WHITE = 2;

function square(grid, n, max = WHITE) {
  if (!Array.isArray(grid) || grid.length !== n) return false;
  for (const row of grid) {
    if (!Array.isArray(row) || row.length !== n) return false;
    for (const v of row) if (!inRange(v, max)) return false;
  }
  return true;
}

// Pairs of row and column digits, in the orientation shown in the tray.
export const PIECES = {
  I3: '000102',
  V3: '001011',
  I4: '00010203',
  O4: '00011011',
  T4: '00010211',
  L4: '00102021',
  S4: '01021011',
  F5: '0102101121',
};
export const BANKS = [
  ['I3', 'V3', 'L4', 'T4'],
  ['I4', 'O4', 'T4', 'L4', 'S4'],
  ['I4', 'O4', 'T4', 'L4', 'S4', 'F5'],
];

export function validPuzzle(puzzle) {
  const { level, size, bank, clues } = puzzle ?? {};
  if (!Number.isInteger(level)) return false;
  const expected = BANKS[level - 1];
  return (
    !!expected &&
    LEVELS[level - 1].size === size &&
    Array.isArray(bank) &&
    bank.length === expected.length &&
    expected.every((id, i) => bank[i] === id) &&
    square(clues, size)
  );
}

// Drafts distinguish a pencilled path (2) from untouched lawn (0).
export function initialMarks(puzzle) {
  return puzzle.clues.map((row) => row.slice());
}

export function validMarks(puzzle, marks) {
  return (
    square(marks, puzzle.size) &&
    marks.every((row, r) =>
      row.every((v, c) => !puzzle.clues[r][c] || puzzle.clues[r][c] === v),
    )
  );
}

export function toGrid(marks) {
  return marks.map((row) => row.map((v) => (v === BLACK ? 1 : 0)));
}

function transform(shape, symmetry) {
  const cells = [];
  let top = 8,
    left = 8;
  for (let i = 0; i < shape.length; i += 2) {
    let y = +shape[i],
      x = +shape[i + 1];
    if (symmetry & 1) [x, y] = [y, x];
    if (symmetry & 2) y = -y;
    if (symmetry & 4) x = -x;
    top = Math.min(top, y);
    left = Math.min(left, x);
    cells.push([y, x]);
  }
  return cells
    .map(([y, x]) => String(y - top) + (x - left))
    .sort()
    .join('');
}

function canonical(shape) {
  let best = transform(shape, 0);
  for (let s = 1; s < 8; s++) {
    const next = transform(shape, s);
    if (next < best) best = next;
  }
  return best;
}

const shapes = new Map(
  Object.entries(PIECES).map(([id, shape]) => [canonical(shape), id]),
);

function stream(seed) {
  return (limit) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor((seed * limit) / 0x100000000);
  };
}

// Offline generation only. Represent eight rows as two 32-bit words,
// with one byte per row so horizontal shifts never wrap around a corner.
const parks = new Map();
function placements(n, bank) {
  if (parks.has(n)) return parks.get(n);
  const options = [];
  for (const id of ['F5', 'I4', 'O4', 'T4', 'S4', 'L4', 'I3', 'V3']) {
    if (!bank.includes(id)) continue;
    const list = [];
    const variants = new Set();
    for (let s = 0; s < 8; s++) {
      const shape = transform(PIECES[id], s);
      if (variants.has(shape)) continue;
      variants.add(shape);
      const offsets = shape.match(/../g).map((pair) => [+pair[0], +pair[1]]);
      const rows = n - Math.max(...offsets.map(([r]) => r));
      const cols = n - Math.max(...offsets.map(([, c]) => c));
      for (let y = 0; y < rows; y++)
        for (let x = 0; x < cols; x++) {
          const cells = [],
            mask = [0, 0],
            blocked = [0, 0];
          for (const [dy, dx] of offsets) {
            const r = y + dy,
              c = x + dx;
            cells.push(r * n + c);
            mask[r >> 2] |= 1 << (r * 8 + c);
            for (const [dr, dc] of directions) {
              const a = r + dr,
                b = c + dc;
              if (a >= 0 && a < n && b >= 0 && b < n)
                blocked[a >> 2] |= 1 << (a * 8 + b);
            }
          }
          list.push({
            cells,
            lo: mask[0],
            hi: mask[1],
            blockLo: blocked[0] | mask[0],
            blockHi: blocked[1] | mask[1],
          });
        }
    }
    const mix = stream(n);
    for (let i = list.length - 1; i > 0; i--) {
      const j = mix(i + 1);
      [list[i], list[j]] = [list[j], list[i]];
    }
    options.push(list);
  }
  parks.set(n, options);
  return options;
}

// Expand a white flood in both halves, carrying the middle rows across.
function connected(lo, hi) {
  let a = lo & -lo,
    b = 0;
  while (true) {
    const x =
      a |
      (((a << 8) |
        (a >>> 8) |
        ((a & 0x7f7f7f7f) << 1) |
        ((a & 0xfefefefe) >>> 1) |
        (b << 24)) &
        lo);
    const y =
      b |
      (((b << 8) |
        (b >>> 8) |
        ((b & 0x7f7f7f7f) << 1) |
        ((b & 0xfefefefe) >>> 1) |
        (a >>> 24)) &
        hi);
    if (x === a && y === b) return a === lo && b === hi;
    a = x;
    b = y;
  }
}

export function generate(level, seed) {
  if (
    !Number.isInteger(level) ||
    !LEVELS[level - 1] ||
    !inRange(seed, 0xffffffff)
  )
    return null;
  const n = LEVELS[level - 1].size,
    bank = BANKS[level - 1].slice();
  const options = placements(n, bank),
    layout = [];
  const low = (((1 << n) - 1) * 0x01010101) | 0;
  const high = low >>> (8 * (8 - n));
  const draw = stream(seed);
  let budget;
  function place(depth, lo, hi, blockedLo, blockedHi, pick) {
    if (depth === options.length) return true;
    budget--;
    const list = options[depth],
      start = pick(list.length);
    for (let j = 0; j < list.length; j++) {
      const p = list[(start + j) % list.length];
      if (p.lo & blockedLo || p.hi & blockedHi) continue;
      const a = lo & ~p.lo,
        b = hi & ~p.hi;
      if (
        connected(a, b) &&
        place(
          depth + 1,
          a,
          b,
          blockedLo | p.blockLo,
          blockedHi | p.blockHi,
          pick,
        )
      ) {
        layout[depth] = p.cells;
        return true;
      }
      if (budget <= 0) return false;
    }
    return false;
  }
  for (let attempt = 0; ; attempt++) {
    budget = attempt === 8 ? 2048 : 18;
    if (place(0, low, high, 0, 0, attempt === 8 ? stream(0) : draw)) break;
    if (attempt === 8) return null;
  }
  const solution = blank(n),
    clues = blank(n);
  let dots = [11, 14, 17][level - 1];
  for (const cells of layout) {
    const first = draw(cells.length);
    const second = draw(2)
      ? (first + 1 + draw(cells.length - 1)) % cells.length
      : -1;
    for (let j = 0; j < cells.length; j++) {
      const i = cells[j],
        r = Math.floor(i / n),
        c = i % n;
      solution[r][c] = 1;
      if (j === first || j === second) {
        clues[r][c] = BLACK;
        dots--;
      }
    }
  }
  const paths = [];
  for (let i = 0; i < n * n; i++)
    if (!solution[Math.floor(i / n)][i % n]) paths.push(i);
  for (let k = 0; k < dots; k++) {
    const j = draw(paths.length),
      i = paths[j];
    clues[Math.floor(i / n)][i % n] = WHITE;
    paths[j] = paths[paths.length - 1];
    paths.pop();
  }
  return { puzzle: { level, size: n, bank, clues }, solution };
}

// This BFS sees only the player's grid. The generator's masks and
// candidate lists are neither needed nor consulted during play.
function components(grid) {
  const n = grid.length,
    seen = new Uint8Array(n * n);
  const statues = [],
    paths = [];
  for (let i = 0; i < n * n; i++) {
    if (seen[i]) continue;
    const color = grid[Math.floor(i / n)][i % n],
      cells = [i];
    seen[i] = 1;
    for (let head = 0; head < cells.length; head++) {
      const index = cells[head],
        r = Math.floor(index / n),
        c = index % n;
      for (const [dr, dc] of directions) {
        const y = r + dr,
          x = c + dc,
          k = y * n + x;
        if (!seen[k] && grid[y]?.[x] === color) {
          cells.push(k);
          seen[k] = 1;
        }
      }
    }
    if (!color) {
      paths.push(cells);
      continue;
    }
    const shape = cells
      .map((k) => String(Math.floor(k / n)) + (k % n))
      .join('');
    const id = cells.length <= 5 ? shapes.get(canonical(shape)) : undefined;
    statues.push({ id, cells });
  }
  return { statues, paths };
}

export function verify(puzzle, grid) {
  if (!validPuzzle(puzzle) || !square(grid, puzzle.size, 1)) return false;
  for (const [r, row] of puzzle.clues.entries())
    for (const [c, v] of row.entries()) {
      if ((v === BLACK && !grid[r][c]) || (v === WHITE && grid[r][c]))
        return false;
    }
  const { statues, paths } = components(grid);
  const remaining = puzzle.bank.slice();
  for (const { id } of statues) {
    const index = remaining.indexOf(id);
    if (index < 0) return false;
    remaining.splice(index, 1);
  }
  return !remaining.length && paths.length === 1;
}

// Incomplete fragments can still grow. Every four-cell shape in the
// master park already has a tray entry, even if it could grow into F5.
export function analyze(puzzle, marks) {
  const n = puzzle.size,
    grid = toGrid(marks);
  const { statues, paths } = components(grid);
  const counts = new Map(puzzle.bank.map((id) => [id, 0]));
  const invalid = new Set(),
    isolated = new Set();
  let matched = 0,
    duplicate = false,
    illegal = false;
  for (const { id } of statues)
    if (counts.has(id)) counts.set(id, counts.get(id) + 1);
  for (const { id, cells } of statues) {
    if (counts.get(id) === 1) {
      matched++;
      continue;
    }
    if (counts.get(id) > 1) duplicate = true;
    else {
      if (
        cells.length < 4 &&
        cells.some((i) =>
          directions.some(
            ([dr, dc]) => marks[Math.floor(i / n) + dr]?.[(i % n) + dc] === 0,
          ),
        )
      )
        continue;
      illegal = true;
    }
    for (const i of cells) invalid.add(i);
  }
  paths.sort((a, b) => b.length - a.length);
  for (const path of paths.slice(1))
    for (const i of path) {
      isolated.add(i);
      invalid.add(i);
    }
  const solved =
    matched === puzzle.bank.length &&
    statues.length === matched &&
    paths.length === 1 &&
    validMarks(puzzle, marks);
  return { counts, matched, duplicate, illegal, isolated, invalid, solved };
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
  return sessionShape(session, 5) && validPuzzle(session);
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
  const size = payload.grid.length;
  const level = LEVELS.find((spec) => spec.size === size)?.level;
  return (
    !!level &&
    verify(
      { level, size, bank: BANKS[level - 1], clues: blank(size) },
      payload.grid,
    )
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
    data.key === 'statuepark' &&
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
