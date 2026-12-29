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

export const SIZES = [4, 5, 6];

function nextFactory(seed) {
  let value = seed >>> 0;
  return (limit) => {
    value = (Math.imul(value, 1664525) + 1013904223) >>> 0;
    return Math.floor((value * limit) / 0x100000000);
  };
}

function permutation(next, n) {
  const values = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) {
    const j = next(i + 1);
    [values[i], values[j]] = [values[j], values[i]];
  }
  return values;
}

function neighbours(cell, n) {
  const row = Math.floor(cell / n);
  const col = cell % n;
  return [
    row === 0 ? -1 : cell - n,
    row === n - 1 ? -1 : cell + n,
    col === 0 ? -1 : cell - 1,
    col === n - 1 ? -1 : cell + 1,
  ];
}

function cageCanAdd(cage, cell, solution) {
  const value = solution[cell];
  const values = new Set();
  let min = value;
  let max = value;
  for (const index of cage) {
    const digit = solution[index];
    if (values.has(digit)) return false;
    values.add(digit);
    min = Math.min(min, digit);
    max = Math.max(max, digit);
  }
  if (values.has(value) || max - min >= 4) return false;
  for (let digit = min; digit <= max; digit++) {
    if (!values.has(digit) && digit !== value) return false;
  }
  return max - min === cage.length;
}

function partition(next, n, solution) {
  const assigned = Array(n * n).fill(false);
  const cages = [];
  for (const start of permutation(next, n * n)) {
    if (assigned[start]) continue;
    const cage = [start];
    assigned[start] = true;
    while (cage.length < 4) {
      const candidates = [];
      for (const cell of cage) {
        for (const candidate of neighbours(cell, n)) {
          if (
            candidate >= 0 &&
            !assigned[candidate] &&
            cageCanAdd(cage, candidate, solution)
          )
            candidates.push(candidate);
        }
      }
      if (!candidates.length || next(3) === 0) break;
      const cell = candidates[next(candidates.length)];
      assigned[cell] = true;
      cage.push(cell);
    }
    cages.push({ cells: cage });
  }
  return cages;
}

function candidate(difficulty, n, next) {
  const rows = Array.from({ length: n }, (_, i) =>
    n === 5 ? i * 3 : (i % 2) * (n / 2) + Math.floor(i / 2),
  );
  const cols = Array.from({ length: n }, (_, i) => i);
  if (n !== 5) {
    for (let i = 0; i < n; i += 2) {
      if (next(2) === 0) [rows[i], rows[i + 1]] = [rows[i + 1], rows[i]];
    }
    cols.splice(
      0,
      n,
      ...permutation(next, n / 2),
      ...permutation(next, n / 2).map((c) => c + n / 2),
    );
  }
  let solution, cages;
  for (let attempt = 0; attempt < 16; attempt++) {
    const digits = permutation(next, n);
    solution = Array.from(
      { length: n * n },
      (_, i) => 1 + digits[(rows[Math.floor(i / n)] + cols[i % n]) % n],
    );
    cages = partition(next, n, solution);
    // Full-size groups alone can just repeat the ordinary Sudoku units.
    const groups = cages.filter(({ cells }) => cells.length > 1);
    if (groups.length >= n - 1 && groups.some(({ cells }) => cells.length < n))
      break;
    cages = null;
  }
  if (!cages) {
    // Keep the same bounded fallback as the Go generator.
    cages = [];
    for (let i = 0; i < n * n; i++) {
      solution[i] = 1 + ((rows[Math.floor(i / n)] + (i % n)) % n);
      const last = cages.at(-1);
      if (i % n === 0 || solution[i] === 1 || last.cells.length === 2)
        cages.push({ cells: [i] });
      else last.cells.push(i);
    }
  }
  const givens = Array(n * n).fill(0);
  for (const index of permutation(next, cages.length).slice(
    0,
    n + Math.floor(n / 2) - 1,
  )) {
    const { cells } = cages[index];
    const cell = cells[next(cells.length)];
    givens[cell] = solution[cell];
  }
  return { puzzle: { difficulty, size: n, givens, cages }, solution };
}

export function generate(difficulty, seed) {
  if (
    !Number.isInteger(difficulty) ||
    difficulty < 1 ||
    difficulty > SIZES.length ||
    !Number.isInteger(seed) ||
    seed < 0 ||
    seed > 0xffffffff
  )
    return null;
  return candidate(difficulty, SIZES[difficulty - 1], nextFactory(seed));
}

function adjacent(a, b, n) {
  const ar = Math.floor(a / n);
  const ac = a % n;
  const br = Math.floor(b / n);
  const bc = b % n;
  return (
    (ar === br && Math.abs(ac - bc) === 1) ||
    (ac === bc && Math.abs(ar - br) === 1)
  );
}

function validGridValues(grid, n, complete) {
  return (
    Array.isArray(grid) &&
    grid.length === n * n &&
    Array.from(grid).every(
      (digit) =>
        Number.isInteger(digit) &&
        !Object.is(digit, -0) &&
        digit >= (complete ? 1 : 0) &&
        digit <= n,
    )
  );
}

const JIGSAW = '0001100211322213324433444';

export function box(cell, n) {
  return n === 5
    ? Number(JIGSAW[cell])
    : Math.floor(cell / (2 * n)) * 2 + Math.floor((cell % n) / (n / 2));
}

function duplicates(grid, n) {
  const found = new Set();
  const units = Array.from({ length: 3 * n }, () => new Map());
  grid.forEach((digit, i) => {
    if (!digit) return;
    for (const unit of [Math.floor(i / n), n + (i % n), 2 * n + box(i, n)]) {
      const seen = units[unit];
      if (seen.has(digit)) {
        found.add(seen.get(digit));
        found.add(i);
      } else seen.set(digit, i);
    }
  });
  return found;
}

function cageStatus(cage, grid) {
  const values = cage.cells.map((cell) => grid[cell]).filter(Boolean);
  const duplicate = new Set(values).size !== values.length;
  const sorted = [...new Set(values)].sort((a, b) => a - b);
  const contiguous = sorted.every(
    (value, i) => i === 0 || value === sorted[i - 1] + 1,
  );
  const complete = values.length === cage.cells.length;
  const tooWide =
    values.length > 0 &&
    sorted[sorted.length - 1] - sorted[0] >= cage.cells.length;
  return {
    status:
      duplicate || tooWide || (complete && !contiguous)
        ? 'violated'
        : complete
          ? 'satisfied'
          : 'pending',
    duplicate,
    contiguous,
    complete,
  };
}

export function validPuzzle(puzzle) {
  const { difficulty, size: n, givens, cages } = puzzle ?? {};
  if (
    !Number.isInteger(difficulty) ||
    !Number.isInteger(n) ||
    SIZES[difficulty - 1] !== n ||
    !validGridValues(givens, n, false) ||
    !Array.isArray(cages) ||
    !cages.length
  )
    return false;
  const seen = new Set();
  for (const cage of cages) {
    if (
      Object.keys(cage ?? {}).length !== 1 ||
      !Array.isArray(cage?.cells) ||
      cage.cells.length < 1 ||
      cage.cells.length > 4
    )
      return false;
    for (let i = 0; i < cage.cells.length; i++) {
      const cell = cage.cells[i];
      if (
        !Number.isInteger(cell) ||
        Object.is(cell, -0) ||
        cell < 0 ||
        cell >= n * n ||
        seen.has(cell)
      )
        return false;
      seen.add(cell);
    }
    const reached = new Set([cage.cells[0]]);
    for (const cell of reached) {
      for (const other of cage.cells)
        if (adjacent(cell, other, n)) reached.add(other);
    }
    if (reached.size !== cage.cells.length) return false;
  }
  if (seen.size !== n * n || duplicates(givens, n).size) return false;
  for (const cage of cages) {
    const status = cageStatus(cage, givens);
    if (status.status === 'violated') return false;
  }
  return true;
}

export function validDraftGrid(puzzle, grid) {
  const n = puzzle?.size;
  return (
    validPuzzle(puzzle) &&
    validGridValues(grid, n, false) &&
    grid.every((digit, i) => !puzzle.givens[i] || digit === puzzle.givens[i])
  );
}

export function analyze(puzzle, grid) {
  const result = {
    filled: 0,
    total: 0,
    solved: false,
    duplicates: new Set(),
    conflicts: new Set(),
    cages: [],
  };
  if (!validDraftGrid(puzzle, grid)) return result;
  const n = puzzle.size;
  grid.forEach((digit, i) => {
    if (!puzzle.givens[i]) {
      result.total++;
      if (digit) result.filled++;
    }
  });
  result.duplicates = duplicates(grid, n);
  result.duplicates.forEach((cell) => result.conflicts.add(cell));
  result.cages = puzzle.cages.map((cage) => {
    const status = cageStatus(cage, grid);
    if (status.status === 'violated')
      cage.cells.forEach((cell) => result.conflicts.add(cell));
    return { ...cage, ...status };
  });
  result.solved =
    result.filled === result.total &&
    !result.conflicts.size &&
    result.cages.every((cage) => cage.status === 'satisfied');
  return result;
}

export function verify(puzzle, grid) {
  if (!validPuzzle(puzzle) || !validGridValues(grid, puzzle.size, true))
    return false;
  return analyze(puzzle, grid).solved;
}

function unsigned(x, max = Number.MAX_SAFE_INTEGER) {
  return Number.isSafeInteger(x) && x <= max && x >= 0 && !Object.is(x, -0);
}

export function validSession(p) {
  return (
    validPuzzle(p) &&
    unsigned(p.session_id) &&
    p.session_id > 0 &&
    Object.keys(p).length === 5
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
    data.key === 'renban' &&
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
        spec?.difficulty === i + 1 &&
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
    data.score === payload.difficulty &&
    data.best_score >= data.score &&
    nonnegative(data.reward) &&
    ['', 'time', 'daily', 'ip', 'total', 'speed'].includes(data.limited_by)
  );
}

export function validReplay(payload) {
  if (!unsigned(payload?.difficulty, SIZES.length) || !payload.difficulty)
    return false;
  const n = SIZES[payload.difficulty - 1];
  return (
    unsigned(payload.session_id) &&
    payload.session_id > 0 &&
    Object.keys(payload).length === 3 &&
    validGridValues(payload.grid, n, true) &&
    !duplicates(payload.grid, n).size
  );
}

export function publicBoard({ difficulty, size, givens, cages }) {
  return { difficulty, size, givens, cages };
}

export function parseDraft(value) {
  const marks = value?.marks;
  const board = marks?.board;
  if (
    !unsigned(value?.session_id) ||
    !value.session_id ||
    Object.keys(value).length !== 2 ||
    !validDraftGrid(board, marks?.grid) ||
    Object.keys(board).length !== 4 ||
    Object.keys(marks).length !== 2
  )
    return null;
  return value;
}

export function restoreMarks(puzzle, saved) {
  if (
    parseDraft({ session_id: puzzle.session_id, marks: saved }) &&
    JSON.stringify(publicBoard(saved.board)) ===
      JSON.stringify(publicBoard(puzzle))
  )
    return saved.grid;
  return puzzle.givens;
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
  const { puzzle, cell, value } = action;
  let next;
  if (action.type === 'reset') next = puzzle.givens;
  else {
    if (
      action.type !== 'digit' ||
      !unsigned(cell, grid.length - 1) ||
      puzzle.givens[cell] ||
      !unsigned(value, puzzle.size) ||
      grid[cell] === value
    )
      return state;
    next = grid.slice();
    next[cell] = value;
  }
  if (next === grid) return state;
  return { grid: next, history: [...history.slice(-199), grid], future: [] };
}
