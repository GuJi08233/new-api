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

export const SIZES = [5, 6, 8];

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

function adjacent(v, u, n) {
  return (
    u >= 0 &&
    u < n * n &&
    (Math.floor(v / n) === Math.floor(u / n) || v % n === u % n)
  );
}

function regionCount(p) {
  const n = p?.size;
  if (
    !SIZES.includes(n) ||
    !Number.isInteger(p.level) ||
    SIZES[p.level - 1] !== n ||
    !square(p.regions, n, (v) => unsigned(v, n * n - 1))
  )
    return 0;
  let needsBlack = false,
    needsWhite = false;
  for (const clues of [p.row_clues, p.col_clues]) {
    if (!Array.isArray(clues) || clues.length !== n) return 0;
    for (const clue of clues) {
      if (clue !== -1 && !unsigned(clue, n)) return 0;
      needsBlack ||= clue > 0;
      needsWhite ||= clue >= 0 && clue < n;
    }
  }
  if (!needsBlack && !needsWhite) return 0;
  // With only zero or only full hints, a whole tile must remain free.
  let canMix = needsBlack && needsWhite;
  const ids = p.regions.flat();
  const seen = new Set(),
    labels = new Set();
  for (let v = 0; v < ids.length; v++) {
    const id = ids[v];
    if (seen.has(v)) continue;
    if (labels.has(id)) return 0;
    labels.add(id);
    seen.add(v);
    const queue = [v];
    let clued = false;
    for (const x of queue) {
      clued ||= p.row_clues[Math.floor(x / n)] >= 0 || p.col_clues[x % n] >= 0;
      for (const u of [x - n, x + 1, x + n, x - 1]) {
        if (!seen.has(u) && ids[u] === id && adjacent(x, u, n)) {
          seen.add(u);
          queue.push(u);
        }
      }
    }
    canMix ||= !clued;
  }
  return canMix && labels.size >= 2 && Math.max(...labels) + 1 === labels.size
    ? labels.size
    : 0;
}

// Draft cells are undecided (0), black (1) or marked white (2).
// A cross is an optional note. Only black cells count on submission.
function uniform(regions, grid) {
  const colors = [];
  for (const [r, row] of regions.entries()) {
    for (const [c, id] of row.entries()) {
      if (colors[id] !== undefined && colors[id] !== grid[r][c]) return false;
      colors[id] = grid[r][c];
    }
  }
  return true;
}

export function analyze(puzzle, grid) {
  const conflicts = new Set();
  const result = {
    total: 0,
    satisfied: 0,
    conflicts,
    lines: [],
    over: false,
    short: false,
    solved: false,
  };
  if (
    !validPuzzle(puzzle) ||
    !validGrid(grid, puzzle.size, 2) ||
    !uniform(puzzle.regions, grid)
  )
    return result;
  const n = puzzle.size;
  let blackCells = 0;
  for (const [i, clue] of [
    ...puzzle.row_clues,
    ...puzzle.col_clues,
  ].entries()) {
    let black = 0,
      unknown = 0;
    const cells = [];
    for (let j = 0; j < n; j++) {
      const r = i < n ? i : j,
        c = i < n ? j : i - n;
      cells.push(r * n + c);
      if (grid[r][c] === 1) black++;
      if (grid[r][c] === 0) unknown++;
    }
    if (i < n) blackCells += black;
    const over = clue >= 0 && black > clue;
    const short = black + unknown < clue;
    if (over || short) {
      result.over ||= over;
      result.short ||= short;
      for (const v of cells) conflicts.add(v);
    }
    if (clue >= 0) result.total++;
    if (black === clue) result.satisfied++;
    result.lines.push({ clue, black, bad: over || short });
  }
  result.solved =
    result.satisfied === result.total && blackCells > 0 && blackCells < n * n;
  return result;
}

// Validate the actual wire format independent of the generator or notes.
export function verify(puzzle, grid) {
  return validGrid(grid, puzzle?.size) && analyze(puzzle, grid).solved;
}

export function validPuzzle(p) {
  return regionCount(p) > 0;
}

export function validSession(p) {
  return (
    validPuzzle(p) &&
    unsigned(p.session_id) &&
    p.session_id > 0 &&
    Object.keys(p).length === 6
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
    data.key === 'tilepaint' &&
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

export function publicBoard({ level, size, regions, row_clues, col_clues }) {
  return { level, size, regions, row_clues, col_clues };
}

export function parseDraft(value) {
  const marks = value?.marks;
  const board = marks?.board;
  if (
    !unsigned(value?.session_id) ||
    !value.session_id ||
    Object.keys(value).length !== 2 ||
    !validPuzzle(board) ||
    Object.keys(board).length !== 5 ||
    Object.keys(marks).length !== 2 ||
    !validGrid(marks.grid, board.size, 2) ||
    !uniform(board.regions, marks.grid)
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
  const { regions, points, stroke, value } = action;
  let next;
  if (action.type === 'reset') next = emptyGrid(grid.length);
  else {
    if (points.every(([r, c]) => grid[r][c] === value)) return state;
    const tiles = new Set(points.map(([r, c]) => regions[r][c]));
    next = grid.map((row, r) =>
      row.map((old, c) => (tiles.has(regions[r][c]) ? value : old)),
    );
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

// Mirror Go's unsigned LCG, neighbor order and Fisher-Yates shuffle.
// The live game receives only public cells and never generates its answer.
function shuffle(order, pick) {
  for (let i = order.length - 1; i > 0; i--) {
    const j = pick(i + 1);
    [order[i], order[j]] = [order[j], order[i]];
  }
}

function partition(n, target, pick) {
  const labels = Array.from({ length: n * n }, (_, i) => i);
  const sizes = labels.map(() => 1),
    edges = [];
  for (const i of labels) {
    if (i % n) edges.push([i - 1, i]);
    if (i >= n) edges.push([i - n, i]);
  }
  const bend = pick(n * n);
  const x = bend % n,
    y = Math.floor(bend / n);
  let dx = x === n - 1 || (x > 0 && pick(2)) ? -1 : 1;
  const dy = y === n - 1 || (y > 0 && pick(2)) ? -n : n;
  if ((x === 1 || x === n - 2) && (y === 1 || y === n - 2))
    dx = x === 1 ? 1 : -1;
  labels[bend + dx] = labels[bend + dy] = bend;
  sizes[bend] = 3;
  let count = n * n - 2;
  shuffle(edges, pick);
  for (let pass = 0; pass < 4; pass++) {
    if (pass === 2) shuffle(edges, pick);
    for (const [u, v] of edges) {
      const a = labels[u],
        b = labels[v];
      if (a === b || a === bend || b === bend) continue;
      if (pass === 0 && (sizes[a] !== 1 || sizes[b] !== 1)) continue;
      if (pass === 1 && sizes[a] > 1 && sizes[b] > 1) continue;
      if (
        pass >= 2 &&
        (count <= target || (pass === 2 && sizes[a] + sizes[b] > 5))
      )
        continue;
      for (let j = 0; j < labels.length; j++)
        if (labels[j] === b) labels[j] = a;
      sizes[a] += sizes[b];
      count--;
    }
  }
  const ids = new Map();
  const regions = emptyGrid(n).map((row, r) =>
    row.map((_, c) => {
      const label = labels[r * n + c];
      if (!ids.has(label)) ids.set(label, ids.size);
      return ids.get(label);
    }),
  );
  return { regions, k: ids.size, bend: ids.get(bend) };
}

// Count distinct tile colorings, pruning a branch as soon as the remaining
// cells of any constrained line cannot cover its remaining black count.
function solutions(weights, remaining, id, need, limit) {
  if (id === weights.length) return 1;
  let total = 0;
  colors: for (let black = 0; black < 2; black++) {
    const next = need.slice();
    for (let i = 0; i < need.length; i++) {
      const w = weights[id][i];
      if (!w || need[i] < 0) continue;
      next[i] -= black * w;
      if (next[i] < 0 || next[i] > remaining[id + 1][i]) continue colors;
    }
    total += solutions(weights, remaining, id + 1, next, limit - total);
    if (total === limit) break;
  }
  return total;
}

export function generate(level, seed) {
  if (!Number.isInteger(level) || !unsigned(seed, 0xffffffff)) return null;
  const n = SIZES[level - 1];
  if (!n) return null;
  const pick = (limit) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor((seed * limit) / 4294967296);
  };
  const { regions, k, bend } = partition(n, [8, 10, 17][level - 1], pick);
  const weights = Array.from({ length: k }, () => Array(2 * n).fill(0));
  for (let r = 0; r < n; r++)
    for (let c = 0; c < n; c++) {
      const w = weights[regions[r][c]];
      w[r]++;
      w[n + c]++;
    }
  const remaining = [];
  remaining[k] = Array(2 * n).fill(0);
  for (let id = k - 1; id >= 0; id--)
    remaining[id] = weights[id].map((v, i) => v + remaining[id + 1][i]);
  const order = weights.map((_, i) => i),
    black = Array(k);
  const clues = Array(2 * n);
  const attempts = 8;
  for (let attempt = 0; attempt <= attempts; attempt++) {
    black.fill(0);
    if (attempt < attempts) {
      shuffle(order, pick);
      for (const id of order.slice(0, Math.floor((k + pick(2)) / 2)))
        black[id] = 1;
    } else black[bend] = 1;
    clues.fill(0);
    for (let id = 0; id < k; id++)
      for (let i = 0; i < 2 * n; i++) clues[i] += black[id] * weights[id][i];
    if (solutions(weights, remaining, 0, clues, 2) === 1) break;
  }
  const lines = clues.map((_, i) => i);
  shuffle(lines, pick);
  let left = [0, 2, 5][level - 1];
  for (const i of lines) {
    if (!left) break;
    const old = clues[i];
    clues[i] = -1;
    if (solutions(weights, remaining, 0, clues, 2) === 1) left--;
    else clues[i] = old;
  }
  return {
    puzzle: {
      level,
      size: n,
      regions,
      row_clues: clues.slice(0, n),
      col_clues: clues.slice(n),
    },
    solution: regions.map((row) => row.map((id) => black[id])),
  };
}
