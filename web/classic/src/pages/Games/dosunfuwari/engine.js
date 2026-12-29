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

export const SIZES = [6, 7, 8];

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

function validGrid(grid, n) {
  return SIZES.includes(n) && square(grid, n, (v) => unsigned(v, 2));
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
    !square(p.walls, n, (v) => typeof v === 'boolean') ||
    !square(
      p.regions,
      n,
      (v) => v === -1 || unsigned(v, Math.floor((n * n) / 2) - 1),
    )
  )
    return 0;
  const ids = p.regions.flat(),
    walls = p.walls.flat();
  const seen = new Set(),
    labels = new Set();
  for (let v = 0; v < ids.length; v++) {
    const id = ids[v];
    if (walls[v] !== (id === -1)) return 0;
    if (walls[v] || seen.has(v)) continue;
    if (labels.has(id)) return 0;
    labels.add(id);
    seen.add(v);
    const queue = [v];
    for (const x of queue)
      for (const u of [x - n, x + 1, x + n, x - 1]) {
        if (!seen.has(u) && ids[u] === id && adjacent(x, u, n)) {
          seen.add(u);
          queue.push(u);
        }
      }
    if (queue.length < 2) return 0;
  }
  return Math.max(...labels) + 1 === labels.size ? labels.size : 0;
}

// Report duplicate balls separately from broken vertical support. Missing
// balls are unfinished work, so they don't turn untouched regions red.
export function analyze(puzzle, grid) {
  const total = regionCount(puzzle);
  const conflicts = new Set(),
    duplicates = new Set(),
    arrows = new Map();
  const result = {
    total,
    satisfied: 0,
    conflicts,
    duplicates,
    arrows,
    solved: false,
  };
  if (!total || !validGrid(grid, puzzle.size)) return result;
  const { size: n, walls, regions } = puzzle;
  const groups = Array.from({ length: total }, () => [[], []]);
  for (let r = 0; r < n; r++)
    for (let c = 0; c < n; c++) {
      const ball = grid[r][c];
      if (!ball) continue;
      const cell = r * n + c;
      if (walls[r][c]) {
        conflicts.add(cell);
        continue;
      }
      groups[regions[r][c]][ball - 1].push(cell);
      const y = r + (ball === 1 ? -1 : 1);
      if (y >= 0 && y < n && !walls[y][c] && grid[y][c] !== ball) {
        conflicts.add(cell);
        arrows.set(cell, ball === 1 ? '↑' : '↓');
      }
    }
  for (const [id, pair] of groups.entries()) {
    for (const cells of pair) {
      if (cells.length > 1) {
        duplicates.add(id);
        for (const v of cells) conflicts.add(v);
      }
    }
    if (pair.every((cells) => cells.length === 1 && !conflicts.has(cells[0])))
      result.satisfied++;
  }
  result.solved = result.satisfied === total && !conflicts.size;
  return result;
}

export function verify(puzzle, grid) {
  return analyze(puzzle, grid).solved;
}

export function validPuzzle(p) {
  return regionCount(p) > 0;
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
    data.key === 'dosunfuwari' &&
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

// The server never sends a seed. This mirror is used by the parity fixtures.
export function validReplay(payload) {
  if (
    !unsigned(payload?.session_id) ||
    !payload.session_id ||
    Object.keys(payload).length !== 3 ||
    !validGrid(payload.grid, payload.size)
  )
    return false;
  let white = 0,
    black = 0;
  for (const row of payload.grid)
    for (const ball of row) {
      if (ball === 1) white++;
      if (ball === 2) black++;
    }
  return white > 0 && white === black;
}

export function publicBoard({ level, size, walls, regions }) {
  return { level, size, walls, regions };
}

export function parseDraft(value) {
  const marks = value?.marks;
  const board = marks?.board;
  if (
    !unsigned(value?.session_id) ||
    !value.session_id ||
    Object.keys(value).length !== 2 ||
    !validPuzzle(board) ||
    Object.keys(board).length !== 4 ||
    Object.keys(marks).length !== 2 ||
    !validGrid(marks.grid, board.size)
  )
    return null;
  for (const [r, row] of marks.grid.entries())
    if (row.some((ball, c) => ball && board.walls[r][c])) return null;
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

// Mirror Go's unsigned LCG, neighbor order and Fisher-Yates shuffle.
// The live game receives only public cells and never generates its answer.
function shuffle(order, pick) {
  for (let i = order.length - 1; i > 0; i--) {
    const j = pick(i + 1);
    [order[i], order[j]] = [order[j], order[i]];
  }
}

function supported({ n, labels, balls }, v, ball) {
  const u = v + (ball === 1 ? -n : n);
  return u < 0 || u >= n * n || labels[u] === -1 || balls[u] === ball;
}

function pair(layout, start, ball, id, rotation) {
  const { n, labels, balls, dirs } = layout;
  const prev = new Int16Array(n * n).fill(-1);
  prev[start] = start;
  const queue = [start];
  for (const v of queue)
    for (let j = 0; j < 4; j++) {
      const u = v + dirs[(rotation + j) % 4];
      if (!adjacent(v, u, n) || labels[u] !== -2 || prev[u] !== -1) continue;
      prev[u] = v;
      if (supported(layout, u, 3 - ball)) {
        balls[start] = ball;
        balls[u] = 3 - ball;
        for (let x = u; x !== start; x = prev[x]) labels[x] = id;
        labels[start] = id;
        return true;
      }
      queue.push(u);
    }
  return false;
}

function grow({ n, labels, dirs }, order, pick) {
  for (;;) {
    let left = 0,
      added = 0;
    shuffle(order, pick);
    for (const v of order) {
      if (labels[v] !== -2) continue;
      left++;
      const rotation = pick(4);
      for (let j = 0; j < 4; j++) {
        const u = v + dirs[(rotation + j) % 4];
        if (adjacent(v, u, n) && labels[u] >= 0) {
          labels[v] = labels[u];
          added++;
          break;
        }
      }
    }
    if (left === added) return true;
    if (!added) return false;
  }
}

export function generate(level, seed) {
  if (!Number.isInteger(level) || !unsigned(seed, 0xffffffff)) return null;
  const n = SIZES[level - 1];
  if (!n) return null;
  const pick = (limit) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor((seed * limit) / 4294967296);
  };
  const labels = new Array(n * n),
    balls = new Array(n * n);
  const layout = { n, labels, balls, dirs: [-n, 1, n, -1] };
  for (let attempt = 0; ; attempt++) {
    balls.fill(0);
    if (attempt === 64) {
      for (let c = 0; c < n; c++) {
        const wall = 2 + pick(n - 4);
        for (let r = 0; r < n; r++) {
          const v = r * n + c;
          labels[v] = r === wall ? -1 : r > wall ? c + n : c;
          if (r === 0 || r === wall + 1) balls[v] = 1;
          if (r === n - 1 || r === wall - 1) balls[v] = 2;
        }
      }
      break;
    }
    labels.fill(-2);
    const order = Array.from(labels, (_, i) => i);
    shuffle(order, pick);
    for (const v of order.slice(0, n - 2 + pick(n))) labels[v] = -1;
    const target = n + pick(Math.floor(n / 2) + 1);
    let count = 0;
    while (count < target) {
      shuffle(order, pick);
      const ball = 1 + pick(2);
      if (
        !order.some(
          (v) =>
            labels[v] === -2 &&
            supported(layout, v, ball) &&
            pair(layout, v, ball, count, pick(4)),
        )
      )
        break;
      count++;
    }
    if (count >= n && grow(layout, order, pick)) break;
  }
  const rows = (values) =>
    Array.from({ length: n }, (_, r) => values.slice(r * n, (r + 1) * n));
  return {
    puzzle: {
      level,
      size: n,
      walls: rows(labels.map((id) => id === -1)),
      regions: rows(labels),
    },
    solution: rows(balls),
  };
}
