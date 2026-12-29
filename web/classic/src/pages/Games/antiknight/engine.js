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

export const SIZES = [5, 6, 9];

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

// Coordinates are zero-based. The introductory Latin square has no boxes.
export function relation(n, r, c, y, x) {
  if (r === y) return 'row';
  if (c === x) return 'column';
  if ((r - y) ** 2 + (c - x) ** 2 === 5) return 'knight';
  if (
    n !== 5 &&
    Math.floor(r / (n / 3)) === Math.floor(y / (n / 3)) &&
    Math.floor(c / 3) === Math.floor(x / 3)
  )
    return 'box';
  return null;
}

// Check each unordered pair once and mark both ends of every conflict.
function duplicates(grid, n) {
  const conflicts = new Set();
  let violation = null;
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      const digit = grid[r][c];
      if (!digit) continue;
      for (let y = 0; y <= r; y++) {
        for (let x = 0; x < (y === r ? c : n); x++) {
          if (grid[y][x] !== digit) continue;
          const kind = relation(n, r, c, y, x);
          if (!kind) continue;
          conflicts.add(r * n + c);
          conflicts.add(y * n + x);
          violation ??= kind;
        }
      }
    }
  }
  return { conflicts, violation };
}

export function validPuzzle(p) {
  const n = p?.size;
  return (
    SIZES.includes(n) &&
    Number.isInteger(p.level) &&
    SIZES[p.level - 1] === n &&
    square(p.clues, n, (v) => unsigned(v, n)) &&
    !duplicates(p.clues, n).violation
  );
}

export function analyze(puzzle, grid) {
  const n = puzzle?.size;
  if (!validPuzzle(puzzle) || !square(grid, n, (v) => unsigned(v, n)))
    return { solved: false, conflicts: new Set(), filled: 0, total: 0 };
  const { conflicts, violation } = duplicates(grid, n);
  let total = 0;
  let filled = 0;
  for (const [r, row] of puzzle.clues.entries()) {
    for (const [c, clue] of row.entries()) {
      if (clue) {
        if (grid[r][c] !== clue) conflicts.add(r * n + c);
      } else {
        total++;
        if (grid[r][c]) filled++;
      }
    }
  }
  return {
    filled,
    total,
    conflicts,
    violation,
    solved: filled === total && !conflicts.size,
  };
}

export function verify(puzzle, grid) {
  return analyze(puzzle, grid).solved;
}

export function validSession(p) {
  return (
    validPuzzle(p) &&
    unsigned(p.session_id) &&
    p.session_id > 0 &&
    Object.keys(p).length === 4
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
    data.key === 'antiknight' &&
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
    data.score === SIZES.indexOf(payload.size) + 1 &&
    data.best_score >= data.score &&
    nonnegative(data.reward) &&
    ['', 'time', 'daily', 'ip', 'total', 'speed'].includes(data.limited_by)
  );
}

// Only the server has the clues during replay. Validate all public rules
// and the exact payload shape before sending a saved answer.
export function validReplay(payload) {
  const n = payload?.size;
  return (
    unsigned(payload?.session_id) &&
    payload.session_id > 0 &&
    Object.keys(payload).length === 3 &&
    SIZES.includes(n) &&
    square(payload.grid, n, (v) => unsigned(v, n) && v > 0) &&
    !duplicates(payload.grid, n).violation
  );
}

export function publicBoard({ level, size, clues }) {
  return { level, size, clues };
}

// A draft can contain mistakes, but never changes a clue or puts pencil
// marks under a digit. Bit 0 represents candidate 1.
export function parseDraft(value) {
  const marks = value?.marks;
  const board = marks?.board;
  if (
    !unsigned(value?.session_id) ||
    !value.session_id ||
    Object.keys(value).length !== 2 ||
    !validPuzzle(board) ||
    Object.keys(board).length !== 3 ||
    Object.keys(marks).length !== 3 ||
    !square(marks.grid, board.size, (v) => unsigned(v, board.size)) ||
    !square(marks.notes, board.size, (v) => unsigned(v, (1 << board.size) - 1))
  )
    return null;
  for (const [r, row] of board.clues.entries()) {
    for (const [c, clue] of row.entries()) {
      const digit = marks.grid[r][c];
      if ((clue && digit !== clue) || (digit && marks.notes[r][c])) return null;
    }
  }
  return value;
}

export function restoreMarks(puzzle, saved) {
  if (
    parseDraft({ session_id: puzzle.session_id, marks: saved }) &&
    JSON.stringify(publicBoard(saved.board)) ===
      JSON.stringify(publicBoard(puzzle))
  )
    return { grid: saved.grid, notes: saved.notes };
  return { grid: puzzle.clues, notes: emptyGrid(puzzle.size) };
}

export function editDraft(state, action) {
  const { grid, notes, history, future } = state;
  const current = { grid, notes };
  if (action.type === 'undo')
    return history.length
      ? {
          ...history.at(-1),
          history: history.slice(0, -1),
          future: [...future, current],
        }
      : state;
  if (action.type === 'redo')
    return future.length
      ? {
          ...future.at(-1),
          history: [...history, current],
          future: future.slice(0, -1),
        }
      : state;

  const { puzzle, r, c, value, note } = action;
  let next;
  if (action.type === 'reset') {
    next = restoreMarks(puzzle);
  } else {
    if (
      action.type !== 'write' ||
      puzzle.clues[r]?.[c] !== 0 ||
      !unsigned(value, puzzle.size)
    )
      return state;
    const pencil = note && value > 0;
    if (pencil && grid[r][c]) return state;
    const digit = pencil ? 0 : value;
    const mask = pencil ? notes[r][c] ^ (1 << (value - 1)) : 0;
    if (grid[r][c] === digit && notes[r][c] === mask) return state;
    next = { grid: grid.slice(), notes: notes.slice() };
    next.grid[r] = grid[r].slice();
    next.grid[r][c] = digit;
    next.notes[r] = notes[r].slice();
    next.notes[r][c] = mask;
  }
  return { ...next, history: [...history.slice(-199), current], future: [] };
}

// Deterministic fixture generator matching pkg/antiknight. Live rounds
// receive only the public puzzle and never call this function.
const shifts = [
  [0, 1, 2, 3, 4],
  [0, 3, 2, 5, 4, 1],
  [0, 3, 6, 1, 4, 7, 2, 5, 8],
  [0, 3, 6, 1, 4, 7, 8, 2, 5],
  [0, 3, 6, 5, 2, 8, 4, 1, 7],
  [0, 3, 6, 7, 1, 4, 5, 2, 8],
];

export function generate(level, seed) {
  if (!unsigned(level, SIZES.length) || !level || !unsigned(seed, 0xffffffff))
    return null;
  const n = SIZES[level - 1];
  const pick = (limit) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor((seed * limit) / 0x100000000);
  };
  const shuffle = (values) => {
    for (let i = values.length - 1; i > 0; i--) {
      const j = pick(i + 1);
      [values[i], values[j]] = [values[j], values[i]];
    }
  };
  const offsets = shifts[n === 9 ? 2 + pick(4) : level - 1];
  const flipRows = pick(2);
  const flipCols = pick(2);
  const digits = Array.from({ length: n }, (_, i) => i + 1);
  shuffle(digits);
  const solution = emptyGrid(n).map((row, r) =>
    row.map((_, c) => {
      const y = flipRows ? n - 1 - r : r;
      const x = flipCols ? n - 1 - c : c;
      return digits[(offsets[y] + x) % n];
    }),
  );
  const target = n * n - [12, 14, 29][level - 1];
  const full = (1 << n) - 1;
  for (let attempt = 0; attempt < 3; attempt++) {
    const order = Array.from({ length: n * n }, (_, i) => i);
    if (attempt < 2) shuffle(order);
    const clues = solution.map((row) => row.slice());
    let removed = 0;
    for (const index of order) {
      const r = Math.floor(index / n);
      const c = index % n;
      let used = 0;
      for (let y = 0; y < n; y++) {
        for (let x = 0; x < n; x++) {
          const v = clues[y][x];
          if (v && relation(n, r, c, y, x)) used |= 1 << (v - 1);
        }
      }
      // Including the digit itself, all n values must be represented.
      if (used !== full) continue;
      clues[r][c] = 0;
      if (++removed === target) break;
    }
    if (removed >= Math.floor((n * n) / 2))
      return { puzzle: { level, size: n, clues }, solution };
  }
  return null;
}
