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

export const SIZES = [4, 6, 6];

export function emptyGrid(n) {
  return Array.from({ length: n }, () => Array(n).fill(0));
}

function unsigned(x, max = Number.MAX_SAFE_INTEGER) {
  return Number.isSafeInteger(x) && x <= max && x >= 0 && !Object.is(x, -0);
}

function square(rows, n, test) {
  if (!Array.isArray(rows) || rows.length !== n) return false;
  for (const row of rows) {
    if (!Array.isArray(row) || row.length !== n) return false;
    for (const v of row) if (!test(v)) return false;
  }
  return true;
}

function adjacent(a, b, n) {
  const distance = Math.abs(a - b);
  return (
    distance === n ||
    (distance === 1 && Math.floor(a / n) === Math.floor(b / n))
  );
}

function validLevel(level, size) {
  return (
    unsigned(level, SIZES.length) && level > 0 && SIZES[level - 1] === size
  );
}

export function validPuzzle(p) {
  if (!validLevel(p?.level, p?.size)) return false;
  const { size: n, box_rows, box_cols, clues, cages } = p;
  if (
    box_rows !== 2 ||
    box_cols !== n / 2 ||
    !square(clues, n, (d) => unsigned(d, n)) ||
    !Array.isArray(cages) ||
    cages.length > n * n
  )
    return false;
  const covered = new Set();
  for (const cage of cages) {
    const cells = cage?.cells;
    if (
      !Array.isArray(cells) ||
      !cells.length ||
      cells.length > n ||
      !unsigned(cage.target, (n * (n + 1)) / 2) ||
      !cage.target ||
      Object.keys(cage).length !== 2
    )
      return false;
    for (const v of cells) {
      if (!unsigned(v, n * n - 1) || covered.has(v)) return false;
      covered.add(v);
    }
    const reached = new Set([cells[0]]);
    for (const v of reached) {
      for (const other of cells) if (adjacent(v, other, n)) reached.add(other);
    }
    if (reached.size !== cells.length) return false;
  }
  return covered.size === n * n && analyze(p, clues).conflicts.size === 0;
}

// Enumerate each subset of the remaining digits once. With at most six
// digits this also catches impossible partial sums between the min and max.
function possibleSum(n, used, count, sum) {
  if (!count) return sum === 0;
  for (let d = n; d >= count; d--) {
    if (!used.has(d) && possibleSum(d - 1, used, count - 1, sum - d))
      return true;
  }
  return false;
}

function duplicates(cells, values, conflicts) {
  const seen = new Map();
  for (const v of cells) {
    const digit = values[v];
    if (!digit) continue;
    if (seen.has(digit)) {
      conflicts.add(seen.get(digit));
      conflicts.add(v);
    }
    seen.set(digit, v);
  }
  return seen;
}

function sudokuConflicts(n, values) {
  const conflicts = new Set();
  const cols = n / 2;
  for (let i = 0; i < n; i++) {
    const row = [],
      column = [],
      box = [];
    const corner = Math.floor(i / 2) * 2 * n + (i % 2) * cols;
    for (let j = 0; j < n; j++) {
      row.push(i * n + j);
      column.push(j * n + i);
      box.push(corner + Math.floor(j / cols) * n + (j % cols));
    }
    duplicates(row, values, conflicts);
    duplicates(column, values, conflicts);
    duplicates(box, values, conflicts);
  }
  return conflicts;
}

// For a validated puzzle and a playable grid. Neither completion nor
// conflict feedback depends on how the puzzle was generated.
export function analyze(puzzle, grid) {
  const { size: n, cages, clues } = puzzle;
  const values = grid.flat();
  const conflicts = sudokuConflicts(n, values);
  let satisfied = 0;
  const badSums = new Set();
  const sums = [];
  for (const [i, { cells, target }] of cages.entries()) {
    const used = duplicates(cells, values, conflicts);
    let sum = 0,
      missing = 0;
    for (const v of cells) {
      const clue = clues[Math.floor(v / n)][v % n];
      if (clue && values[v] !== clue) conflicts.add(v);
      if (!values[v]) missing++;
      sum += values[v];
    }
    sums.push(sum);
    if (!possibleSum(n, used, missing, target - sum)) {
      badSums.add(i);
      for (const v of cells) conflicts.add(v);
    } else if (!missing && used.size === cells.length) satisfied++;
  }
  return {
    conflicts,
    badSums,
    sums,
    satisfied,
    total: cages.length,
    solved: !conflicts.size && satisfied === cages.length,
  };
}

export function verify(puzzle, grid) {
  return (
    validPuzzle(puzzle) &&
    square(grid, puzzle.size, (d) => unsigned(d, puzzle.size) && d > 0) &&
    analyze(puzzle, grid).solved
  );
}

export function validSession(p) {
  return (
    validPuzzle(p) &&
    unsigned(p.session_id) &&
    p.session_id > 0 &&
    Object.keys(p).length === 7
  );
}

export function validState(data) {
  return (
    Object.keys(data ?? {}).length === 1 &&
    (data.session === null || validSession(data.session))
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
  return (
    Number.isFinite(value) &&
    value >= 0 &&
    value <= Number.MAX_SAFE_INTEGER &&
    !Object.is(value, -0)
  );
}

// These values feed both the sidebar and the result text. A partial response
// must not replace good data or consume a pending replay.
export function validRewardView(data) {
  const rule = data?.rule;
  const progress = data?.progress;
  if (
    rule === null ||
    typeof rule !== 'object' ||
    Array.isArray(rule) ||
    progress === null ||
    typeof progress !== 'object' ||
    Array.isArray(progress)
  )
    return false;
  return (
    nonnegative(data?.balance) &&
    unsigned(data.best_score, SIZES.length) &&
    unsigned(data.free_daily_limit) &&
    unsigned(rule?.daily_rewards) &&
    unsigned(rule.min_seconds_per_coin) &&
    Array.isArray(rule.tiers) &&
    rule.tiers.length > 0 &&
    rule.tiers.length <= SIZES.length &&
    Array.from(rule.tiers).every(
      (tier, index, tiers) =>
        unsigned(tier?.score, SIZES.length) &&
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
    progressCounts.every((key) => unsigned(progress[key])) &&
    progressCoins.every((key) => nonnegative(progress[key]))
  );
}

export function validInfo(data) {
  const turnstile = data?.play_turnstile;
  return (
    validRewardView(data) &&
    Object.keys(data).length === 14 &&
    data.key === 'killer' &&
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
    data.levels.length === SIZES.length &&
    SIZES.every((size, i) => {
      const spec = data.levels[i];
      return (
        spec?.level === i + 1 &&
        spec.size === size &&
        Object.keys(spec).length === 2
      );
    })
  );
}

export function validReceipt(data, payload) {
  return (
    validRewardView(data) &&
    Object.keys(data).length === 9 &&
    validReplay(payload) &&
    data.session_id === payload.session_id &&
    data.score === payload.level &&
    data.best_score >= data.score &&
    nonnegative(data.reward) &&
    ['', 'time', 'daily', 'ip', 'total', 'speed'].includes(data.limited_by)
  );
}

// A pending replay carries the level (both upper tiers are 6×6) and the
// answer only. The server checks givens and cages against the stored round.
export function validReplay(payload) {
  if (
    !unsigned(payload?.session_id) ||
    !payload.session_id ||
    Object.keys(payload).length !== 4 ||
    !validLevel(payload.level, payload.size)
  )
    return false;
  const { grid, size } = payload;
  return (
    square(grid, size, (d) => unsigned(d, size) && d > 0) &&
    sudokuConflicts(size, grid.flat()).size === 0
  );
}

export function publicBoard({ level, size, box_rows, box_cols, clues, cages }) {
  return { level, size, box_rows, box_cols, clues, cages };
}

export function parseDraft(value) {
  const marks = value?.marks;
  const board = marks?.board;
  if (
    !unsigned(value?.session_id) ||
    !value.session_id ||
    Object.keys(value).length !== 2 ||
    !validPuzzle(board) ||
    Object.keys(board).length !== 6 ||
    Object.keys(marks).length !== 2 ||
    !square(marks.grid, board.size, (d) => unsigned(d, board.size))
  )
    return null;
  for (const [r, row] of board.clues.entries())
    if (row.some((d, c) => d && marks.grid[r][c] !== d)) return null;
  return value;
}

export function restoreMarks(puzzle, saved) {
  if (
    parseDraft({ session_id: puzzle.session_id, marks: saved }) &&
    JSON.stringify(publicBoard(saved.board)) ===
      JSON.stringify(publicBoard(puzzle))
  )
    return saved.grid;
  return puzzle.clues;
}

export function editDraft(state, action) {
  const { grid, history, future } = state;
  if (action.type === 'undo')
    return history.length
      ? {
          grid: history.at(-1),
          history: history.slice(0, -1),
          future: [...future, grid],
        }
      : state;
  if (action.type === 'redo')
    return future.length
      ? {
          grid: future.at(-1),
          history: [...history, grid],
          future: future.slice(0, -1),
        }
      : state;
  const { puzzle, cell, digit } = action;
  const n = puzzle.size;
  let next;
  if (action.type === 'reset') {
    if (grid.every((row, r) => row.every((d, c) => d === puzzle.clues[r][c])))
      return state;
    next = puzzle.clues;
  } else {
    if (
      action.type !== 'enter' ||
      !unsigned(cell, n * n - 1) ||
      !unsigned(digit, n)
    )
      return state;
    const r = Math.floor(cell / n),
      c = cell % n;
    if (puzzle.clues[r][c] || grid[r][c] === digit) return state;
    next = grid.slice();
    next[r] = grid[r].slice();
    next[r][c] = digit;
  }
  return { grid: next, history: [...history.slice(-199), grid], future: [] };
}

// Match pkg/killer's seeded fixtures. Live rounds receive only the public
// puzzle from the server and never generate or retain a reference answer.
export function generate(level, seed) {
  const n = SIZES[level - 1];
  if (!validLevel(level, n) || !unsigned(seed, 0xffffffff))
    throw new RangeError('Invalid puzzle parameters');
  const pick = (limit) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor((seed * limit) / 0x100000000);
  };
  const shuffle = (order) => {
    for (let i = order.length - 1; i > 0; i--) {
      const j = pick(i + 1);
      [order[i], order[j]] = [order[j], order[i]];
    }
    return order;
  };
  const indices = (length) => Array.from({ length }, (_, i) => i);
  const lines = (group) =>
    shuffle(indices(n / group)).flatMap((band) =>
      shuffle(indices(group)).map((line) => band * group + line),
    );
  const rows = lines(2),
    cols = lines(n / 2),
    digits = lines(n);
  const solution = rows.map((y) =>
    cols.map(
      (x) => 1 + digits[((y % 2) * (n / 2) + Math.floor(y / 2) + x) % n],
    ),
  );
  const values = solution.flat();
  const clues = emptyGrid(n);
  const cages = [];
  const taken = new Set(),
    hints = [];
  const all = indices(n * n);
  for (const first of shuffle(all.slice())) {
    if (taken.has(first)) continue;
    let limit = 2 + pick(level + 1);
    if (level === 3 && !cages.length) limit = 5;
    const cells = [],
      used = new Set();
    let v = first,
      target = 0;
    while (true) {
      cells.push(v);
      taken.add(v);
      used.add(values[v]);
      target += values[v];
      if (cells.length === limit) break;
      const choices = all.filter(
        (x) =>
          !taken.has(x) &&
          !used.has(values[x]) &&
          cells.some((cell) => adjacent(cell, x, n)),
      );
      if (!choices.length) break;
      v = choices[pick(choices.length)];
    }
    hints.push(...cells.slice(1));
    cages.push({ cells: cells.sort((a, b) => a - b), target });
  }
  for (const v of shuffle(hints).slice(0, [0, 4, 6, 2][level]))
    clues[Math.floor(v / n)][v % n] = values[v];
  return {
    puzzle: { level, size: n, box_rows: 2, box_cols: n / 2, clues, cages },
    solution,
  };
}
