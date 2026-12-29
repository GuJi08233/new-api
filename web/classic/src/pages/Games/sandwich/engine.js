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

export function emptyGrid(n) {
  return Array.from({ length: n }, () => Array(n).fill(0));
}

function unsigned(x, max = Number.MAX_SAFE_INTEGER) {
  return Number.isSafeInteger(x) && x <= max && x >= 0 && !Object.is(x, -0);
}

function square(rows, n, max) {
  if (!Array.isArray(rows) || rows.length !== n) return false;
  for (const row of rows) {
    if (!Array.isArray(row) || row.length !== n) return false;
    for (const v of row) if (!unsigned(v, max)) return false;
  }
  return true;
}

// Only called on complete permutations. The order of the endpoints is immaterial.
export function sandwichSum(line) {
  const first = line.indexOf(1);
  const last = line.indexOf(line.length);
  let sum = 0;
  for (let i = Math.min(first, last) + 1; i < Math.max(first, last); i++)
    sum += line[i];
  return sum;
}

// Search a single line, never the board. At most 6! permutations, and
// the scratch copy belongs to this check, not to React or a saved draft.
function possible(line, clue, used, pos = 0) {
  while (pos < line.length && line[pos]) pos++;
  if (pos === line.length) return sandwichSum(line) === clue;
  for (let v = 1; v <= line.length; v++) {
    if (used & (1 << v)) continue;
    line[pos] = v;
    if (possible(line, clue, used | (1 << v), pos + 1)) return true;
  }
  line[pos] = 0;
  return false;
}

function lineStatus(line, clue) {
  let used = 0;
  for (const v of line) {
    if (!v) continue;
    if (used & (1 << v)) return 'duplicate';
    used |= 1 << v;
  }
  const full = !line.includes(0);
  if (
    clue !== -1 &&
    !(full ? sandwichSum(line) === clue : possible(line.slice(), clue, used))
  )
    return 'impossible';
  return full ? 'complete' : 'open';
}

export function validPuzzle(p) {
  const n = p?.size;
  if (
    !unsigned(p?.level, SIZES.length) ||
    !p.level ||
    n !== SIZES[p.level - 1] ||
    !square(p.clues, n, n)
  )
    return false;
  for (const edge of [p.rowClues, p.colClues]) {
    if (!Array.isArray(edge) || edge.length !== n) return false;
    for (const v of edge)
      if (v !== -1 && !unsigned(v, ((n + 1) * (n - 2)) / 2)) return false;
  }
  const { rows, columns } = analyze(p, p.clues);
  return [...rows, ...columns].every(
    (status) => status === 'open' || status === 'complete',
  );
}

// The UI and submit gate share the same public constraints. No block
// constraint applies, even on 4×4 boards.
export function analyze(puzzle, grid) {
  const { size: n, rowClues, colClues } = puzzle;
  const rows = [],
    columns = [];
  const conflicts = new Set();
  let filled = 0,
    duplicate = false;
  for (let i = 0; i < n; i++) {
    rows.push(lineStatus(grid[i], rowClues[i]));
    columns.push(
      lineStatus(
        grid.map((row) => row[i]),
        colClues[i],
      ),
    );
  }
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      const v = grid[r][c];
      if (!v) continue;
      filled++;
      const repeated =
        (rows[r] === 'duplicate' &&
          grid[r].indexOf(v) !== grid[r].lastIndexOf(v)) ||
        (columns[c] === 'duplicate' &&
          grid.some((row, i) => i !== r && row[c] === v));
      if (repeated) duplicate = true;
      if (
        repeated ||
        rows[r] === 'impossible' ||
        columns[c] === 'impossible' ||
        (puzzle.clues[r][c] && puzzle.clues[r][c] !== v)
      )
        conflicts.add(r * n + c);
    }
  }
  return {
    rows,
    columns,
    filled,
    duplicate,
    conflicts,
    solved: filled === n * n && !conflicts.size,
  };
}

export function verify(puzzle, grid) {
  return (
    validPuzzle(puzzle) &&
    square(grid, puzzle.size, puzzle.size) &&
    analyze(puzzle, grid).solved
  );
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
    data.key === 'sandwich' &&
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

// A pending submission contains just the filled Latin square. The server
// checks the session's fixed digits and both sets of clues on every retry.
export function validReplay(payload) {
  const n = payload?.size;
  if (
    !SIZES.includes(n) ||
    !unsigned(payload.session_id) ||
    !payload.session_id ||
    Object.keys(payload).length !== 3 ||
    !square(payload.grid, n, n)
  )
    return false;
  return payload.grid.every(
    (row, i, grid) =>
      lineStatus(row, -1) === 'complete' &&
      lineStatus(
        grid.map((r) => r[i]),
        -1,
      ) === 'complete',
  );
}

export function publicBoard({ level, size, clues, rowClues, colClues }) {
  return { level, size, clues, rowClues, colClues };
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
    Object.keys(marks).length !== 3 ||
    !square(marks.grid, board.size, board.size) ||
    !square(marks.notes, board.size, (1 << board.size) - 1)
  )
    return null;
  for (const [r, row] of marks.grid.entries()) {
    for (const [c, v] of row.entries()) {
      const given = board.clues[r][c];
      if ((given && given !== v) || (v && marks.notes[r][c])) return null;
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
  const { clues, r, c, value, pencil } = action;
  const n = grid.length;
  let next;
  if (action.type === 'reset') next = { grid: clues, notes: emptyGrid(n) };
  else {
    if (
      action.type !== 'write' ||
      !unsigned(r, n - 1) ||
      !unsigned(c, n - 1) ||
      clues[r][c] ||
      !unsigned(value, n) ||
      (pencil && value && grid[r][c])
    )
      return state;
    const digit = pencil ? 0 : value;
    const mask = pencil && value ? notes[r][c] ^ (1 << (value - 1)) : 0;
    if (digit === grid[r][c] && mask === notes[r][c]) return state;
    next = {
      grid: grid.map((row) => row.slice()),
      notes: notes.map((row) => row.slice()),
    };
    next.grid[r][c] = digit;
    next.notes[r][c] = mask;
  }
  return { ...next, history: [...history.slice(-199), current], future: [] };
}

// Deterministic fixture generator mirroring pkg/sandwich/generate.go.
// Live sessions receive their public puzzle from /start or /state.
export function generate(level, seed) {
  if (!unsigned(level, SIZES.length) || !level || !unsigned(seed, 0xffffffff))
    return null;
  const n = SIZES[level - 1];
  const permutation = (size) => {
    const order = Array.from({ length: size }, (_, i) => i);
    for (let i = size - 1; i > 0; i--) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const j = Math.floor((seed * (i + 1)) / 4294967296);
      [order[i], order[j]] = [order[j], order[i]];
    }
    return order;
  };
  const axis = () => {
    for (let i = 0; i < 8; i++) {
      const order = permutation(n);
      let zeros = 0;
      for (let j = 1; j < n; j++) {
        const d = Math.abs(order[j] - order[j - 1]);
        if (d === 1 || d === n - 1) zeros++;
      }
      if (zeros && zeros <= n / 2) return order;
    }
    return [0, 1, 3, 2, 4, 5].slice(0, n);
  };
  const rows = axis(),
    columns = axis();
  const symbols = [1, n, ...permutation(n - 2).map((v) => v + 2)];
  const solution = rows.map((r) => columns.map((c) => symbols[(r + c) % n]));
  const rowClues = solution.map(sandwichSum);
  const colClues = columns.map((_, c) =>
    sandwichSum(solution.map((row) => row[c])),
  );
  if (level === 3) {
    for (const edge of [rowClues, colClues]) {
      const index = permutation(n).find((i) => edge[i] > 0);
      edge[index] = -1;
    }
  }
  const clues = emptyGrid(n);
  const givens = permutation(n);
  givens.forEach((c, r) => {
    clues[r][c] = solution[r][c];
  });
  for (const r of permutation(n).slice(0, level - 1)) {
    const c = givens[(r + 1) % n];
    clues[r][c] = solution[r][c];
  }
  return { puzzle: { level, size: n, clues, rowClues, colClues }, solution };
}
