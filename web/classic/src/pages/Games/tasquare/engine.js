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
  const n = p?.size;
  if (
    !SIZES.includes(n) ||
    !Number.isInteger(p.level) ||
    SIZES[p.level - 1] !== n ||
    !square(p.clues, n, (v) => unsigned(v, n * n - 1))
  )
    return false;
  const hints = p.clues.flat().filter(Boolean);
  return hints.length > 0 && Math.max(...hints) <= n * n - hints.length;
}

function neighbors(v, n) {
  const cells = [];
  if (v >= n) cells.push(v - n);
  if (v % n > 0) cells.push(v - 1);
  if (v % n < n - 1) cells.push(v + 1);
  if (v < n * (n - 1)) cells.push(v + n);
  return cells;
}

// White dots are pencil marks. In the submitted binary grid they have
// exactly the same meaning as untouched cells.
export function answerGrid(grid) {
  return grid.map((row) => row.map((value) => (value === 1 ? 1 : 0)));
}

function components(grid) {
  const n = grid.length;
  const cells = grid.flat();
  const ids = [];
  const groups = [];
  for (let v = 0; v < cells.length; v++) {
    if (ids[v] !== undefined) continue;
    const id = groups.length;
    const black = cells[v] === 1;
    const members = [v];
    ids[v] = id;
    let top = n,
      left = n,
      bottom = 0,
      right = 0;
    for (const x of members) {
      const r = Math.floor(x / n);
      const c = x % n;
      top = Math.min(top, r);
      bottom = Math.max(bottom, r);
      left = Math.min(left, c);
      right = Math.max(right, c);
      for (const u of neighbors(x, n)) {
        if (ids[u] !== undefined || (cells[u] === 1) !== black) continue;
        ids[u] = id;
        members.push(u);
      }
    }
    const side = bottom - top + 1;
    groups.push({
      black,
      members,
      solid: right - left + 1 === side && members.length === side * side,
    });
  }
  return { groups, ids };
}

export function analyze(puzzle, grid) {
  const conflicts = new Set();
  const sums = new Map();
  const result = {
    total: 0,
    satisfied: 0,
    conflicts,
    sums,
    nonSquare: false,
    disconnected: false,
    over: false,
    solved: false,
  };
  if (!validPuzzle(puzzle) || !square(grid, puzzle.size, (v) => unsigned(v, 2)))
    return result;
  const { size: n, clues } = puzzle;
  const { groups, ids } = components(grid);
  const whites = groups.filter((group) => !group.black);
  result.disconnected = whites.length !== 1;
  for (const group of groups) {
    if (group.black && !group.solid) result.nonSquare = true;
    if (group.black ? !group.solid : result.disconnected)
      for (const cell of group.members) conflicts.add(cell);
  }
  for (const [v, clue] of clues.flat().entries()) {
    if (!clue) continue;
    result.total++;
    const adjacent = new Set(neighbors(v, n).map((u) => ids[u]));
    let sum = 0;
    for (const id of adjacent) {
      if (groups[id].black) sum += groups[id].members.length;
    }
    sums.set(v, sum);
    if (sum > clue) result.over = true;
    if (sum === clue && grid[Math.floor(v / n)][v % n] === 0)
      result.satisfied++;
    else conflicts.add(v);
  }
  result.solved = !conflicts.size && whites.length === 1 && groups.length > 1;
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
    data.key === 'tasquare' &&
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
  const { groups } = components(payload.grid);
  return (
    groups.length > 1 &&
    groups.filter((group) => !group.black).length === 1 &&
    groups.every((group) => !group.black || group.solid)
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
  const touching = bits.map(() => []);
  const anchored = bits.map((_, v) => {
    const blocks = [];
    const max = n - Math.max(Math.floor(v / n), v % n);
    for (let side = 1; side <= max; side++) {
      let cells = 0n;
      for (let i = 0; i < side; i++)
        cells |= ((1n << BigInt(side)) - 1n) << BigInt(v + i * n);
      const border = adjacent(cells) & ~cells;
      const block = { cells, border, area: side * side };
      blocks.push(block);
      for (const [u, bit] of bits.entries())
        if (border & bit) touching[u].push(block);
    }
    return blocks;
  });
  return { bits, all, anchored, touching, connected };
}

function unique(board, clues, order, numbers) {
  const { bits, all, anchored, touching, connected } = board;
  const chosen = [];
  let budget = 1200;
  // Count up to two. Exhaustion cannot prove uniqueness.
  function solutions(i, first, depth, black, blocked) {
    if (--budget < 0) return 2;
    while (i < order.length) {
      const v = order[i];
      let need = clues[v];
      if (need) {
        for (let j = 0; j < depth; j++)
          if (chosen[j].border & bits[v]) need -= chosen[j].area;
        if (need < 0) return 0;
        if (need > 0) {
          let count = 0;
          const options = touching[v];
          for (let j = first; j < options.length; j++) {
            const b = options[j];
            if (b.area > need || b.cells & blocked) continue;
            chosen[depth] = b;
            count += solutions(
              i,
              j + 1,
              depth + 1,
              black | b.cells,
              blocked | b.cells | b.border,
            );
            if (count >= 2) return 2;
          }
          return count;
        }
        blocked |= anchored[v][0].border;
      }
      i++;
      first = 0;
    }
    if (blocked === all) return connected(black) ? 1 : 0;
    const v = bits.findIndex((bit) => !(blocked & bit));
    let count = solutions(i, 0, depth, black, blocked | bits[v]);
    for (const b of anchored[v]) {
      if (count >= 2) return 2;
      if (!(b.cells & blocked))
        count += solutions(
          i,
          0,
          depth,
          black | b.cells,
          blocked | b.cells | b.border,
        );
    }
    return Math.min(count, 2);
  }
  return solutions(0, 0, 0, 0n, numbers) === 1;
}

const boards = new Map();

export function generate(level, seed) {
  if (!Number.isInteger(level) || !unsigned(seed, 0xffffffff)) return null;
  const n = SIZES[level - 1];
  if (!n) return null;
  if (!boards.has(n)) boards.set(n, geometry(n));
  const board = boards.get(n);
  const { bits, anchored, connected } = board;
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
  for (let attempt = 0; attempt < 8; attempt++) {
    clues.fill(0);
    black = 0n;
    let numbers = 0n;
    const sides = [2];
    if (level > 1) {
      if (level === 3 || pick(2) === 1) sides[0] = 3;
      sides.push(2);
    }
    if (level === 3 && pick(2) === 1) sides.push(2);
    while (sides.length < n + level - 1) sides.push(1);
    for (const side of sides) {
      shuffle();
      let placed = false;
      for (const v of order) {
        const b = anchored[v][side - 1];
        if (!b || (b.cells | b.border) & black || !connected(black | b.cells))
          continue;
        black |= b.cells;
        numbers |= b.border;
        for (const [u, bit] of bits.entries())
          if (b.border & bit) clues[u] += b.area;
        placed = true;
        break;
      }
      if (!placed && side === 1) break;
    }
    const hints = bits.flatMap((bit, i) => (numbers & bit ? [i] : []));
    if (!unique(board, clues, hints, numbers)) continue;
    shuffle();
    let remaining = hints.length;
    for (const v of order) {
      if (remaining <= 6) break;
      const clue = clues[v];
      if (!clue) continue;
      clues[v] = 0;
      const candidate = numbers & ~bits[v];
      if (unique(board, clues, hints, candidate)) {
        numbers = candidate;
        remaining--;
      } else clues[v] = clue;
    }
    break;
  }
  const rows = (values) =>
    Array.from({ length: n }, (_, r) => values.slice(r * n, (r + 1) * n));
  return {
    puzzle: { level, size: n, clues: rows(clues) },
    solution: rows(bits.map((bit) => (black & bit ? 1 : 0))),
  };
}
