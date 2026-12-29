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
  for (let r = 0; r < n; r++) {
    const row = rows[r];
    if (!Array.isArray(row) || row.length !== n) return false;
    for (let c = 0; c < n; c++) if (!test(row[c], r, c)) return false;
  }
  return true;
}

export function validPuzzle(p) {
  const n = p?.size;
  return (
    SIZES.includes(n) &&
    Number.isInteger(p.level) &&
    SIZES[p.level - 1] === n &&
    square(p.clues, n, (v, r, c) => {
      if (v === -1) return true;
      // Each ray can hold a ship every other cell, starting two cells away.
      const limit =
        Math.floor(r / 2) +
        Math.floor((n - 1 - r) / 2) +
        Math.floor(c / 2) +
        Math.floor((n - 1 - c) / 2);
      return unsigned(v, limit);
    }) &&
    p.clues.some((row) => row.some((v) => v >= 0))
  );
}

// A pencil mark records an empty sea cell and stays local.
export function answerGrid(grid) {
  return grid.map((row) => row.map((v) => Number(v === 1)));
}

function neighbors(v, n) {
  const r = Math.floor(v / n),
    c = v % n;
  const cells = [];
  for (let y = Math.max(0, r - 1); y <= Math.min(n - 1, r + 1); y++) {
    for (let x = Math.max(0, c - 1); x <= Math.min(n - 1, c + 1); x++) {
      if (y !== r || x !== c) cells.push(y * n + x);
    }
  }
  return cells;
}

// A lighthouse sees the full row and column, through other ships and towers.
export function sightLine(v, n) {
  const cells = [];
  const row = v - (v % n);
  for (let i = 0; i < n; i++) {
    if (row + i !== v) cells.push(row + i);
    const columnCell = i * n + (v % n);
    if (columnCell !== v) cells.push(columnCell);
  }
  return cells;
}

export function analyze(puzzle, grid) {
  const result = {
    total: 0,
    satisfied: 0,
    hits: new Map(),
    conflicts: new Set(),
    adjacent: false,
    nearTower: false,
    over: false,
    solved: false,
  };
  if (!validPuzzle(puzzle) || !square(grid, puzzle.size, (v) => unsigned(v, 2)))
    return result;
  const n = puzzle.size;
  for (let v = 0; v < n * n; v++) {
    const r = Math.floor(v / n);
    const c = v % n;
    const clue = puzzle.clues[r][c];
    if (grid[r][c] === 1) {
      for (const u of neighbors(v, n)) {
        const y = Math.floor(u / n);
        const x = u % n;
        if (puzzle.clues[y][x] >= 0) result.nearTower = true;
        else if (grid[y][x] === 1) result.adjacent = true;
        else continue;
        result.conflicts.add(v);
        result.conflicts.add(u);
      }
    }
    if (clue < 0) continue;
    result.total++;
    const seen = sightLine(v, n).filter(
      (u) => grid[Math.floor(u / n)][u % n] === 1,
    );
    result.hits.set(v, seen.length);
    if (seen.length === clue && grid[r][c] === 0) result.satisfied++;
    else result.conflicts.add(v);
    if (seen.length > clue) {
      result.over = true;
      for (const u of seen) result.conflicts.add(u);
    }
  }
  result.solved = result.conflicts.size === 0;
  return result;
}

export function verify(puzzle, grid) {
  // Analysis already validates both matrices, but a wire answer cannot
  // contain local pencil marks.
  return analyze(puzzle, grid).solved && grid.every((row) => !row.includes(2));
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
    data.key === 'lighthouses' &&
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

// Replays carry no board. Check everything except the private session's
// clue constraints here, then let the server verify the complete answer.
export function validReplay(payload) {
  if (
    !unsigned(payload?.session_id) ||
    !payload.session_id ||
    Object.keys(payload).length !== 3 ||
    !SIZES.includes(payload.size) ||
    !square(payload.grid, payload.size, (v) => unsigned(v, 1))
  )
    return false;
  const ships = payload.grid.flat();
  return ships.every(
    (value, v) => !value || neighbors(v, payload.size).every((u) => !ships[u]),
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
    !square(marks.grid, board.size, (v) => unsigned(v, 2))
  )
    return null;
  for (const [r, row] of marks.grid.entries())
    if (row.some((mark, c) => mark && board.clues[r][c] >= 0)) return null;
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

// Deterministic browser mirror for the Go fixtures. Live rounds use only
// the server's public clues and never call the generator.
export function generate(level, seed) {
  if (
    !Number.isInteger(level) ||
    level < 1 ||
    level > SIZES.length ||
    !unsigned(seed, 0xffffffff)
  )
    return null;
  const n = SIZES[level - 1];
  let state = seed;
  const shuffle = (values) => {
    for (let i = values.length - 1; i > 0; i--) {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      const j = Math.floor((state * (i + 1)) / 0x100000000);
      [values[i], values[j]] = [values[j], values[i]];
    }
    return values;
  };
  const cells = Array.from({ length: n * n }, (_, i) => i);
  const blocked = new Uint8Array(n * n);
  const ships = new Set();
  for (const v of shuffle(cells)) {
    if (blocked[v]) continue;
    ships.add(v);
    blocked[v] = 1;
    for (const u of neighbors(v, n)) blocked[u] = 1;
    if (ships.size === level + 2) break;
  }
  // Mirror the Go repair when four 3×3 exclusion zones cover the sea.
  if (n === 6 && blocked.every(Boolean)) {
    ships.delete(7);
    ships.add(0);
    // The zones are disjoint. Replace the northwest 3×3 zone with 2×2.
    for (const u of neighbors(7, n)) blocked[u] = 0;
    blocked[0] = 1;
    for (const u of neighbors(0, n)) blocked[u] = 1;
  }
  const candidates = [];
  for (let v = 0; v < blocked.length; v++) {
    if (!blocked[v]) candidates.push(v);
  }
  const clues = Array.from({ length: n }, () => Array(n).fill(-1));
  // As in Go, skip zeroes in the last slot until a ship is visible.
  let remaining = level + 1;
  let positive = false;
  for (const v of shuffle(candidates)) {
    const count = sightLine(v, n).filter((u) => ships.has(u)).length;
    if (count > 0) positive = true;
    if (remaining === 1 && !positive) continue;
    clues[Math.floor(v / n)][v % n] = count;
    remaining--;
    if (!remaining) break;
  }
  if (remaining) return null;
  const solution = emptyGrid(n);
  for (const v of ships) solution[Math.floor(v / n)][v % n] = 1;
  return { puzzle: { level, size: n, clues }, solution };
}
