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

export function validPuzzle(p) {
  if (
    !unsigned(p?.level, 3) ||
    !p.level ||
    SIZES[p.level - 1] !== p.size ||
    !square(p.clues, p.size, (v) => unsigned(v, 4))
  )
    return false;
  const cells = p.clues.flat();
  return cells.some(Boolean) && cells.includes(0);
}

// Equal digits sharing an edge form one component. Diagonal contact is legal.
// A solid rectangle occupies every cell of its bounding box.
export function analyze(puzzle, grid) {
  const n = puzzle.size;
  const cells = grid.flat();
  const total = n * n;
  const filled = cells.filter(Boolean).length;
  const seen = new Set();
  const conflicts = new Set();
  let shape = false;
  let area = false;
  for (const [start, digit] of cells.entries()) {
    if (!digit || seen.has(start)) continue;
    const group = [start];
    seen.add(start);
    let top = n,
      left = n,
      bottom = 0,
      right = 0;
    let edited = false;
    let open = false;
    for (const pos of group) {
      const r = Math.floor(pos / n),
        c = pos % n;
      top = Math.min(top, r);
      bottom = Math.max(bottom, r);
      left = Math.min(left, c);
      right = Math.max(right, c);
      if (!puzzle.clues[r][c]) edited = true;
      const neighbors = [pos - n, pos + n];
      if (c) neighbors.push(pos - 1);
      if (c + 1 < n) neighbors.push(pos + 1);
      for (const next of neighbors) {
        if (cells[next] === 0) open = true;
        if (cells[next] !== digit || seen.has(next)) continue;
        seen.add(next);
        group.push(next);
      }
    }
    const solid = (bottom - top + 1) * (right - left + 1) === group.length;
    if (solid && digit === group.length) continue;
    // A given with room to grow is a starting point, not a player error.
    if (!edited && open && group.length < digit) continue;
    if (!solid) shape = true;
    if (digit !== group.length) area = true;
    for (const pos of group) conflicts.add(pos);
  }
  const solved = filled === total && !conflicts.size && validGrid(puzzle, grid);
  return { filled, total, shape, area, conflicts, solved };
}

function validGrid(puzzle, grid) {
  return (
    square(grid, puzzle.size, (v) => unsigned(v, 4)) &&
    puzzle.clues.every((row, r) =>
      row.every((clue, c) => !clue || grid[r][c] === clue),
    )
  );
}

export function verify(puzzle, grid) {
  return (
    validPuzzle(puzzle) &&
    square(grid, puzzle.size, (v) => unsigned(v, 4) && v > 0) &&
    analyze(puzzle, grid).solved
  );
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
    data.key === 'fillmat' &&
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
    !square(payload.grid, payload.size, (v) => unsigned(v, 4) && v > 0)
  )
    return false;
  return analyze(
    { size: payload.size, clues: emptyGrid(payload.size) },
    payload.grid,
  ).solved;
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
    !validGrid(board, marks.grid)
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
  const { points, stroke, value } = action;
  let next;
  if (action.type === 'reset') next = action.clues;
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

// Seeded mirror for the shared fixtures only. Live sessions contain no seed.
const shapes = [
  [1, 1],
  [1, 2],
  [2, 1],
  [1, 3],
  [3, 1],
  [1, 4],
  [4, 1],
  [2, 2],
];

export function generate(level, seed) {
  if (!Number.isInteger(level) || !unsigned(seed, 0xffffffff)) return null;
  const n = SIZES[level - 1];
  if (!n) return null;
  const grid = emptyGrid(n);
  const shuffle = (length) => {
    const order = Array.from({ length }, (_, i) => i);
    for (let i = length - 1; i > 0; i--) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const j = Math.floor((seed * (i + 1)) / 4294967296);
      [order[i], order[j]] = [order[j], order[i]];
    }
    return order;
  };
  let budget;
  const cover = (pos, digits) => {
    while (pos < n * n && grid[Math.floor(pos / n)][pos % n]) pos++;
    if (pos === n * n) return digits === 0b11110;
    if (budget-- <= 0) return false;
    const r = Math.floor(pos / n),
      c = pos % n;
    tiles: for (const i of shuffle(shapes.length)) {
      const [h, w] = shapes[i];
      if (r + h > n || c + w > n) continue;
      const d = h * w;
      for (let y = r; y < r + h; y++) {
        if (grid[y][c - 1] === d || grid[y][c + w] === d) continue tiles;
        for (let x = c; x < c + w; x++) {
          if (grid[y][x] || grid[r - 1]?.[x] === d || grid[r + h]?.[x] === d)
            continue tiles;
        }
      }
      for (let y = r; y < r + h; y++) grid[y].fill(d, c, c + w);
      if (cover(pos + 1, digits | (1 << d))) return true;
      for (let y = r; y < r + h; y++) grid[y].fill(0, c, c + w);
    }
    return false;
  };
  let covered = false;
  for (let i = 0; i < 3 && !covered; i++) {
    budget = 256;
    covered = cover(0, 0);
  }
  if (!covered) {
    const bands = [
      ['44441', '22333'],
      ['444422', '221333'],
      ['1444422', '3331333'],
    ][level - 1];
    for (let r = 0; r < n; r++) grid[r] = Array.from(bands[r % 2], Number);
  }
  const clues = grid.map((row) => row.slice());
  const remaining = [0, 0, 0, 0, 0];
  for (const d of grid.flat()) remaining[d]++;
  let holes = [12, 20, 30][level - 1];
  for (const pos of shuffle(n * n)) {
    const r = Math.floor(pos / n),
      c = pos % n,
      d = clues[r][c];
    if (remaining[d] <= 1) continue;
    clues[r][c] = 0;
    remaining[d]--;
    if (!--holes) break;
  }
  const puzzle = { level, size: n, clues };
  return holes || !verify(puzzle, grid) ? null : { puzzle, solution: grid };
}
