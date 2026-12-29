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

// Only the four orthogonal endpoints exactly d steps away can count.
// No intervening black, white or numbered cell can stop a jump.
export function landings(v, n, d) {
  const cells = [];
  if (v >= d * n) cells.push(v - d * n);
  if (v < (n - d) * n) cells.push(v + d * n);
  if (v % n >= d) cells.push(v - d);
  if ((v % n) + d < n) cells.push(v + d);
  return cells;
}

export function validPuzzle(p) {
  const n = p?.size;
  if (
    !SIZES.includes(n) ||
    !Number.isInteger(p.level) ||
    SIZES[p.level - 1] !== n ||
    !square(p.clues, n, (v) => unsigned(v, n - 1))
  )
    return false;
  const clues = p.clues.flat();
  return (
    clues.some(Boolean) &&
    clues.every((d, v) => !d || landings(v, n, d).some((u) => !clues[u]))
  );
}

// A white dot is a pencil mark, not a third color in a submission.
export function answerGrid(grid) {
  return grid.map((row) => row.map((value) => (value === 1 ? 1 : 0)));
}

function analyzeColors(cells, n) {
  const conflicts = new Set();
  let adjacent = false;
  const white = new Set();
  for (const [v, color] of cells.entries()) {
    if (color !== 1) {
      white.add(v);
      continue;
    }
    for (const u of landings(v, n, 1)) {
      if (cells[u] !== 1) continue;
      adjacent = true;
      conflicts.add(v);
      conflicts.add(u);
    }
  }
  const reachable = new Set();
  if (white.size) reachable.add(white.values().next().value);
  for (const v of reachable) {
    for (const u of landings(v, n, 1)) if (white.has(u)) reachable.add(u);
  }
  const disconnected = !white.size || reachable.size !== white.size;
  if (disconnected) for (const v of white) conflicts.add(v);
  return {
    conflicts,
    adjacent,
    disconnected,
    hasBlack: white.size < cells.length,
  };
}

export function analyze(puzzle, grid) {
  const hits = new Map();
  const result = {
    total: 0,
    satisfied: 0,
    conflicts: new Set(),
    hits,
    adjacent: false,
    disconnected: false,
    over: false,
    solved: false,
  };
  if (!validPuzzle(puzzle) || !square(grid, puzzle.size, (v) => unsigned(v, 2)))
    return result;
  const cells = grid.flat();
  const { size: n, clues } = puzzle;
  Object.assign(result, analyzeColors(cells, n));
  for (const [v, d] of clues.flat().entries()) {
    if (!d) continue;
    result.total++;
    const targets = landings(v, n, d).filter((u) => cells[u] === 1);
    hits.set(v, targets.length);
    // Exactly one black landing is required. Zero and two or more fail.
    if (targets.length === 1 && cells[v] === 0) result.satisfied++;
    else result.conflicts.add(v);
    if (targets.length > 1) {
      result.over = true;
      for (const u of targets) result.conflicts.add(u);
    }
  }
  result.solved = result.hasBlack && !result.conflicts.size;
  return result;
}

export function verify(puzzle, grid) {
  return (
    validPuzzle(puzzle) &&
    square(grid, puzzle.size, (v) => unsigned(v, 1)) &&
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
    data.key === 'kuroshuto' &&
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
  const { adjacent, disconnected, hasBlack } = analyzeColors(
    payload.grid.flat(),
    payload.size,
  );
  return hasBlack && !adjacent && !disconnected;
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
    if (row.some((mark, c) => mark && board.clues[r][c])) return null;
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

// Seeded mirror for the shared fixtures. The live page never receives a
// seed and does not generate a solution. Each bit represents one cell.
function geometry(n) {
  const bits = Array.from({ length: n * n }, (_, i) => 1n << BigInt(i));
  const all = (1n << BigInt(n * n)) - 1n;
  const width = BigInt(n);
  let left = 0n;
  for (let r = 0; r < n; r++) left |= bits[r * n];
  const right = left << (width - 1n);
  const adjacent = (m) =>
    ((m << width) | (m >> width) | ((m & ~left) >> 1n) | ((m & ~right) << 1n)) &
    all;
  const connected = (black) => {
    const white = all & ~black;
    let seen = white & -white;
    for (;;) {
      const next = seen | (adjacent(seen) & white);
      if (next === seen) return seen !== 0n && seen === white;
      seen = next;
    }
  };
  const jumps = bits.map((_, v) =>
    Array.from({ length: n }, (_, d) =>
      d ? landings(v, n, d).reduce((mask, u) => mask | bits[u], 0n) : 0n,
    ),
  );
  return { bits, all, adjacent, jumps, connected };
}

// Match Go's uniqueness proof using only forced landings, never a seed
// or a reference grid. An undecided square prevents clue removal.
function forced({ bits, all, adjacent, jumps }, clues, numbers) {
  let black = 0n,
    white = numbers;
  for (;;) {
    const known = black | white;
    for (let v = 0; v < bits.length; v++) {
      if (!(numbers & bits[v])) continue;
      const targets = jumps[v][clues[v]] & ~white;
      if (targets & black) white |= targets & ~black;
      else if (targets && !(targets & (targets - 1n))) {
        black |= targets;
        white |= adjacent(targets);
      }
    }
    if ((black | white) === all) return true;
    if ((black | white) === known) return false;
  }
}

const boards = new Map();

export function generate(level, seed) {
  if (!Number.isInteger(level) || !unsigned(seed, 0xffffffff)) return null;
  const n = SIZES[level - 1];
  if (!n) return null;
  if (!boards.has(n)) boards.set(n, geometry(n));
  const board = boards.get(n);
  const { bits, jumps, connected } = board;
  const pick = (limit) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor((seed * limit) / 4294967296);
  };
  const order = bits.map((_, i) => i);
  const shuffle = () => {
    for (let i = order.length - 1; i > 0; i--) {
      const j = pick(i + 1);
      [order[i], order[j]] = [order[j], order[i]];
    }
  };
  const clues = new Array(n * n);
  let black;
  for (let attempt = 0; attempt < 16; attempt++) {
    shuffle();
    black = 0n;
    let count = 0;
    for (const v of order) {
      const next = black | bits[v];
      if (jumps[v][1] & black || !connected(next)) continue;
      black = next;
      if (++count === n + 2 * (level - 1)) break;
    }
    clues.fill(0);
    let numbers = 0n,
      covered = 0n;
    for (const v of order) {
      if (black & bits[v]) continue;
      const start = pick(n - 1);
      for (let i = 0; i < n - 1; i++) {
        const d = 1 + ((start + i) % (n - 1));
        const hit = jumps[v][d] & black;
        if (!hit || hit & (hit - 1n)) continue;
        clues[v] = d;
        numbers |= bits[v];
        if (!(hit & covered)) {
          covered |= hit;
          break;
        }
      }
    }
    if (!forced(board, clues, numbers)) continue;
    shuffle();
    let remaining = clues.filter(Boolean).length;
    for (const v of order) {
      if (remaining <= n + 2) break;
      if (!clues[v]) continue;
      const fewer = numbers & ~bits[v];
      if (forced(board, clues, fewer)) {
        clues[v] = 0;
        numbers = fewer;
        remaining--;
      }
    }
    break;
  }
  const rows = (cells) =>
    Array.from({ length: n }, (_, r) => cells.slice(r * n, (r + 1) * n));
  const puzzle = { level, size: n, clues: rows(clues) };
  const solution = rows(bits.map((bit) => Number(!!(bit & black))));
  return { puzzle, solution };
}
