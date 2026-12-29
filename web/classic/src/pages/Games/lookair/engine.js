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

export const SIZES = [5, 6, 7];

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

function validGrid(grid, n, max = 1) {
  return SIZES.includes(n) && square(grid, n, (v) => unsigned(v, max));
}

export function validPuzzle(p) {
  const n = p?.size;
  if (
    !unsigned(p?.level, SIZES.length) ||
    !p.level ||
    n !== SIZES[p.level - 1] ||
    !square(p.clues, n, (v) => v === -1 || unsigned(v, 9))
  )
    return false;
  return p.clues.every((row, r) =>
    row.every(
      (clue, c) =>
        clue <=
        (r === 0 || r === n - 1 ? 2 : 3) * (c === 0 || c === n - 1 ? 2 : 3),
    ),
  );
}

const directions = [
  [0, 1],
  [0, -1],
  [1, 0],
  [-1, 0],
];

// Label orthogonally connected components. A square bounding box is
// sufficient only when every cell inside it belongs to the component.
function inspectSquares(cells, n, result) {
  const owner = Array(n * n);
  let black = false;
  for (let i = 0; i < n * n; i++) {
    if (cells[i] !== 1 || owner[i]) continue;
    black = true;
    const block = { cells: [i], side: 0 };
    owner[i] = block;
    let top = n,
      left = n,
      bottom = 0,
      right = 0;
    for (const v of block.cells) {
      const r = Math.floor(v / n),
        c = v % n;
      top = Math.min(top, r);
      left = Math.min(left, c);
      bottom = Math.max(bottom, r);
      right = Math.max(right, c);
      for (const [dy, dx] of directions) {
        const y = r + dy,
          x = c + dx,
          j = y * n + x;
        if (x < 0 || x >= n || y < 0 || y >= n || owner[j] || cells[j] !== 1)
          continue;
        block.cells.push(j);
        owner[j] = block;
      }
    }
    const k = right - left + 1;
    if (k === bottom - top + 1 && k * k === block.cells.length) block.side = k;
    else {
      if (!result) return false;
      result.shape = true;
      for (const v of block.cells) result.conflicts.add(v);
    }
  }

  // The nearest black run blocks all more distant runs on this line.
  for (let line = 0; line < 2 * n; line++) {
    let previous;
    for (let j = 0; j < n; j++) {
      const block = owner[line < n ? line * n + j : j * n + line - n];
      if (!block || block === previous) continue;
      if (block.side && previous?.side === block.side) {
        if (!result) return false;
        result.sight = true;
        for (const v of previous.cells) result.conflicts.add(v);
        for (const v of block.cells) result.conflicts.add(v);
      }
      previous = block;
    }
  }
  return black && !result?.shape && !result?.sight;
}

function neighborhood(n, i) {
  const r = Math.floor(i / n),
    c = i % n;
  const cells = [];
  for (let y = Math.max(0, r - 1); y <= Math.min(n - 1, r + 1); y++)
    for (let x = Math.max(0, c - 1); x <= Math.min(n - 1, c + 1); x++)
      cells.push(y * n + x);
  return cells;
}

export function analyze(puzzle, grid) {
  const result = {
    total: 0,
    satisfied: 0,
    conflicts: new Set(),
    counts: [],
    shape: false,
    sight: false,
    over: false,
    short: false,
    solved: false,
  };
  if (!validPuzzle(puzzle) || !validGrid(grid, puzzle.size, 2)) return result;
  const n = puzzle.size;
  const cells = grid.flat();
  const legal = inspectSquares(cells, n, result);
  for (const [i, clue] of puzzle.clues.flat().entries()) {
    if (clue < 0) continue;
    result.total++;
    let black = 0,
      unknown = 0;
    const window = neighborhood(n, i);
    for (const j of window) {
      if (cells[j] === 1) black++;
      if (cells[j] === 0) unknown++;
    }
    result.counts[i] = black;
    if (black === clue) result.satisfied++;
    const over = black > clue,
      short = black + unknown < clue;
    if (over || short) {
      result.over ||= over;
      result.short ||= short;
      result.conflicts.add(i);
      for (const j of window)
        if (cells[j] === (over ? 1 : 2)) result.conflicts.add(j);
    }
  }
  result.solved = legal && result.satisfied === result.total;
  return result;
}

// White dots are local notes. The API accepts only binary grids.
export function verify(puzzle, grid) {
  return validGrid(grid, puzzle?.size) && analyze(puzzle, grid).solved;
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
    data.key === 'lookair' &&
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

export function validReplay(payload) {
  return (
    unsigned(payload?.session_id) &&
    payload.session_id > 0 &&
    Object.keys(payload).length === 3 &&
    validGrid(payload.grid, payload.size)
  );
}

export function publicBoard({ level, size, clues }) {
  return { level, size, clues };
}

export function parseDraft(value) {
  const marks = value?.marks;
  const board = marks?.board;
  if (
    !unsigned(value?.session_id) ||
    !value.session_id ||
    Object.keys(value).length !== 2 ||
    !validPuzzle(board) ||
    Object.keys(board).length !== 3 ||
    Object.keys(marks).length !== 2 ||
    !validGrid(marks.grid, board.size, 2)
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
  return emptyGrid(puzzle.size);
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
  const { points, stroke, value } = action;
  let next;
  if (action.type === 'reset') next = emptyGrid(grid.length);
  else {
    if (points.every(([r, c]) => grid[r][c] === value)) return state;
    next = grid.map((row) => row.slice());
    for (const [r, c] of points) next[r][c] = value;
  }
  return {
    grid: next,
    stroke,
    history:
      stroke && stroke === state.stroke
        ? history
        : [...history.slice(-199), grid],
    future: [],
  };
}

// Deterministic construction for cross-runtime fixtures. Live rounds only
// receive public clues, and verification never calls the generator.
function shuffle(order, pick) {
  for (let i = order.length - 1; i > 0; i--) {
    const j = pick(i + 1);
    [order[i], order[j]] = [order[j], order[i]];
  }
}

function layout(n, windows, order, pick) {
  const corner = (pick(2) * n + pick(2)) * (n - 1);
  const reserved = windows[corner];
  const sizes = [n > 5 && pick(4) === 0 ? 3 : 2];
  if (n >= 6 && pick(3) !== 0) sizes.push(2);
  const target = n - 2 + pick(3);
  while (sizes.length < target) sizes.push(1);
  let cells = Array(n * n).fill(0);
  for (const k of sizes) {
    shuffle(order, pick);
    let placed = false;
    for (const i of order) {
      if (Math.floor(i / n) + k > n || (i % n) + k > n) continue;
      const next = cells.slice();
      let fits = true;
      for (let y = 0; y < k; y++) {
        for (let x = 0; x < k; x++) {
          const j = i + y * n + x;
          if (cells[j] || reserved.includes(j)) fits = false;
          next[j] = 1;
        }
      }
      if (!fits || !inspectSquares(next, n)) continue;
      cells = next;
      placed = true;
      break;
    }
    if (!placed && k === 1) break;
  }
  return cells;
}

// Propagate forced colors, then branch in row order, white first. The
// shared branch budget conservatively treats an inconclusive search as 2.
function solutions(builder, cells) {
  const { n, clues, windows } = builder;
  let changed;
  do {
    changed = false;
    for (let i = 0; i < cells.length; i++) {
      if (clues[i] < 0) continue;
      const window = windows[i];
      let need = clues[i],
        free = 0;
      for (let j = 0; j < window.length; j++) {
        const color = cells[window[j]];
        if (color === -1) free++;
        else need -= color;
      }
      if (need < 0 || need > free) return 0;
      if (!free || (need && need !== free)) continue;
      for (let j = 0; j < window.length; j++) {
        const v = window[j];
        if (cells[v] === -1) cells[v] = need ? 1 : 0;
      }
      changed = true;
    }
  } while (changed);
  const i = cells.indexOf(-1);
  if (i < 0) return inspectSquares(cells, n) ? 1 : 0;
  if (!builder.budget) return 2;
  builder.budget--;
  cells[i] = 0;
  const white = solutions(builder, cells.slice());
  if (white === 2) return 2;
  cells[i] = 1;
  return Math.min(2, white + solutions(builder, cells));
}

export function generate(level, seed) {
  if (!unsigned(level, SIZES.length) || !level || !unsigned(seed, 0xffffffff))
    return null;
  const n = SIZES[level - 1];
  const pick = (limit) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor((seed * limit) / 4294967296);
  };
  const order = Array.from({ length: n * n }, (_, i) => i);
  const windows = order.map((i) => neighborhood(n, i));
  shuffle(order, pick);
  for (let attempt = 0; ; attempt++) {
    let cells;
    if (attempt < 5) cells = layout(n, windows, order, pick);
    else {
      cells = Array(n * n).fill(0);
      cells[0] = cells[1] = cells[n] = cells[n + 1] = 1;
    }
    const clues = windows.map((window) =>
      window.reduce((s, j) => s + cells[j], 0),
    );
    let zeros = clues.filter((v) => v === 0).length;
    let positive = n * n - zeros;
    shuffle(order, pick);
    const builder = { n, windows, clues, budget: 0 };
    for (const i of order) {
      const saved = clues[i];
      if ((saved ? positive : zeros) === 1) continue;
      clues[i] = -1;
      builder.budget = 12;
      if (solutions(builder, Array(n * n).fill(-1)) !== 1) clues[i] = saved;
      else if (saved) positive--;
      else zeros--;
    }
    if (positive + zeros > Math.floor((n * n * 2) / 3) && attempt < 5) continue;
    const matrix = (flat) =>
      Array.from({ length: n }, (_, i) => flat.slice(i * n, i * n + n));
    return {
      puzzle: { level, size: n, clues: matrix(clues) },
      solution: matrix(cells),
    };
  }
}
