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

function matrix(rows, cols) {
  const result = new Array(rows);
  for (let r = 0; r < rows; r++) result[r] = new Array(cols).fill(0);
  return result;
}

export function emptyEdges(n) {
  return { hEdges: matrix(n, n - 1), vEdges: matrix(n - 1, n) };
}

function validMatrix(values, rows, cols, max) {
  if (!Array.isArray(values) || values.length !== rows) return false;
  for (const row of values) {
    if (!Array.isArray(row) || row.length !== cols) return false;
    for (const value of row) {
      if (
        !Number.isInteger(value) ||
        value < 0 ||
        Object.is(value, -0) ||
        value > max
      )
        return false;
    }
  }
  return true;
}

function unsigned(x, max = Number.MAX_SAFE_INTEGER) {
  return Number.isSafeInteger(x) && x <= max && x >= 0 && !Object.is(x, -0);
}

export function validEdges(n, edges, max = 1) {
  return (
    SIZES.includes(n) &&
    validMatrix(edges?.hEdges, n, n - 1, max) &&
    validMatrix(edges?.vEdges, n - 1, n, max)
  );
}

export function validPuzzle(p) {
  const n = p?.size;
  if (
    !SIZES.includes(n) ||
    !Number.isInteger(p.level) ||
    SIZES[p.level - 1] !== n ||
    !validMatrix(p.regions, n, n, n * n - 1) ||
    !validMatrix(p.symbols, n, n, 2)
  )
    return false;
  const seen = new Set();
  const rooms = new Set();
  for (let i = 0; i < n * n; i++) {
    if (seen.has(i)) continue;
    const id = p.regions[Math.floor(i / n)][i % n];
    if (rooms.has(id)) return false;
    rooms.add(id);
    const queue = [i];
    seen.add(i);
    let marked = false;
    for (const v of queue) {
      const r = Math.floor(v / n),
        c = v % n;
      if (p.symbols[r][c]) marked = true;
      for (const [y, x] of [
        [r - 1, c],
        [r + 1, c],
        [r, c - 1],
        [r, c + 1],
      ]) {
        const w = y * n + x;
        if (p.regions[y]?.[x] !== id || seen.has(w)) continue;
        queue.push(w);
        seen.add(w);
      }
    }
    if (!marked) return false;
  }
  return (
    rooms.size >= 2 &&
    rooms.size % 2 === 0 &&
    Math.max(...rooms) === rooms.size - 1
  );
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
    data.key === 'moonsun' &&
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
    unsigned(payload?.session_id) &&
    payload.session_id > 0 &&
    topology(payload.size, payload).closed &&
    Object.keys(payload).length === 4 &&
    data.session_id === payload.session_id &&
    data.score === SIZES.indexOf(payload.size) + 1 &&
    data.best_score >= data.score &&
    nonnegative(data.reward) &&
    ['', 'time', 'daily', 'ip', 'total', 'speed'].includes(data.limited_by)
  );
}

// Recover the graph directly from the answer. A single closed component
// is also required for replay records that no longer have a local board.
export function topology(n, edges) {
  if (!validEdges(n, edges)) return { closed: false };
  const neighbors = Array.from({ length: n * n }, () => []);
  for (const [rows, step] of [
    [edges.hEdges, 1],
    [edges.vEdges, n],
  ]) {
    rows.forEach((row, r) =>
      row.forEach((edge, c) => {
        if (!edge) return;
        const a = r * n + c,
          b = a + step;
        neighbors[a].push(b);
        neighbors[b].push(a);
      }),
    );
  }
  const conflicts = new Set(),
    seen = new Set();
  let branch = false,
    open = false,
    components = 0,
    cycles = 0;
  for (let i = 0; i < neighbors.length; i++) {
    const degree = neighbors[i].length;
    if (degree === 1) open = true;
    if (degree > 2) {
      conflicts.add(i);
      branch = true;
    }
    if (!degree || seen.has(i)) continue;
    components++;
    const queue = [i];
    seen.add(i);
    for (const v of queue) {
      for (const next of neighbors[v]) {
        if (seen.has(next)) continue;
        seen.add(next);
        queue.push(next);
      }
    }
    if (queue.every((v) => neighbors[v].length === 2)) cycles++;
  }
  const closed = cycles === 1 && components === 1 && seen.size >= 4;
  const split = cycles > 0 && !closed;
  if (split) for (const v of seen) conflicts.add(v);
  return { neighbors, conflicts, branch, open, split, closed };
}

// A symbol is visited as soon as its first edge is drawn. Count each
// boundary edge once, including a crossing through two unmarked cells.
export function analyze(puzzle, edges) {
  if (!validPuzzle(puzzle)) return { solved: false };
  const graph = topology(puzzle.size, edges);
  const { neighbors, conflicts, closed, split } = graph;
  if (!neighbors) return { solved: false };
  const ids = puzzle.regions.flat();
  const symbols = puzzle.symbols.flat();
  const rooms = Array.from({ length: Math.max(...ids) + 1 }, () => ({
    clues: [],
    phase: 0,
    kinds: 0,
    crossed: [],
    mixed: false,
    mismatch: false,
  }));
  for (const [v, id] of ids.entries()) {
    const room = rooms[id];
    const s = symbols[v];
    if (s) {
      room.clues.push(v);
      room.kinds |= s;
      if (neighbors[v].length) room.phase |= s;
    }
    for (const w of neighbors[v]) {
      if (ids[w] !== id) room.crossed.push([v, w]);
    }
  }
  // A single-kind room is forced even before the line reaches its clues.
  for (const room of rooms) {
    room.mixed = room.phase === 3;
    if (!room.phase && room.kinds !== 3) room.phase = room.kinds;
  }
  let mixed = false,
    reentry = false,
    mismatch = false,
    satisfied = 0;
  const badRooms = new Set();
  for (const [id, room] of rooms.entries()) {
    const { phase, crossed, clues } = room;
    const excess = crossed.length > 2;
    for (const [v, w] of crossed) {
      if (phase && !room.mixed && rooms[ids[w]].phase === phase) {
        room.mismatch = true;
        conflicts.add(v);
        conflicts.add(w);
      }
      if (excess) {
        conflicts.add(v);
        conflicts.add(w);
      }
    }
    const complete =
      !!phase &&
      crossed.length === 2 &&
      clues.every(
        (v) => (symbols[v] === phase) === (neighbors[v].length === 2),
      );
    mixed ||= room.mixed;
    reentry ||= excess;
    mismatch ||= room.mismatch;
    if (room.mixed || room.mismatch || excess || (closed && !complete)) {
      badRooms.add(id);
      for (const v of clues) conflicts.add(v);
    } else if (complete) satisfied++;
  }
  const solved = closed && satisfied === rooms.length;
  const premature = split || (closed && !solved);
  return {
    ...graph,
    mixed,
    reentry,
    mismatch,
    premature,
    badRooms,
    violated: graph.branch || badRooms.size > 0 || premature,
    satisfied,
    total: rooms.length,
    solved,
  };
}

export function verify(puzzle, edges) {
  return analyze(puzzle, edges).solved;
}

function validRecord(value, fields) {
  return (
    Number.isSafeInteger(value?.session_id) &&
    value.session_id > 0 &&
    Object.keys(value).length === fields
  );
}

export function validReplay(payload) {
  return validRecord(payload, 4) && topology(payload.size, payload).closed;
}

export function publicBoard({ level, size, regions, symbols }) {
  return { level, size, regions, symbols };
}

export function parseDraft(value) {
  if (!validRecord(value, 2)) return null;
  const { marks } = value;
  const board = marks?.board;
  if (
    !validPuzzle(board) ||
    Object.keys(board).length !== 4 ||
    Object.keys(marks).length !== 3 ||
    !validEdges(board.size, marks, 2)
  )
    return null;
  return value;
}

// The server can reuse a session ID after a database switch.
export function restoreMarks(puzzle, saved) {
  if (
    !parseDraft({ session_id: puzzle.session_id, marks: saved }) ||
    JSON.stringify(publicBoard(saved.board)) !==
      JSON.stringify(publicBoard(puzzle))
  )
    return emptyEdges(puzzle.size);
  return { hEdges: saved.hEdges, vEdges: saved.vEdges };
}

export function linesOnly(marks) {
  const lines = (rows) => rows.map((row) => row.map((x) => Number(x === 1)));
  return { hEdges: lines(marks.hEdges), vEdges: lines(marks.vEdges) };
}

// Doubled vertex coordinates put each edge exactly halfway between its endpoints.
// A horizontal edge has odd x, a vertical one has odd y.
export function edgeValue(marks, { x, y }) {
  return marks[y % 2 ? 'vEdges' : 'hEdges'][y >> 1][x >> 1];
}

export function editDraft(state, action) {
  const { marks, history, future } = state;
  const { type } = action;
  if (type === 'undo')
    return history.length
      ? {
          marks: history.at(-1),
          history: history.slice(0, -1),
          future: [...future, marks],
        }
      : state;
  if (type === 'redo')
    return future.length
      ? {
          marks: future.at(-1),
          history: [...history, marks],
          future: future.slice(0, -1),
        }
      : state;

  if (type === 'reset')
    return {
      marks: emptyEdges(marks.hEdges.length),
      history: [...history.slice(-199), marks],
      future: [],
    };
  const { points, stroke, tool } = action;
  const value = tool ?? (edgeValue(marks, points[0]) + 1) % 3;
  if (points.every((point) => edgeValue(marks, point) === value)) return state;
  const next = { hEdges: marks.hEdges.slice(), vEdges: marks.vEdges.slice() };
  for (const { x, y } of points) {
    const axis = y % 2 ? 'vEdges' : 'hEdges';
    const row = y >> 1;
    if (next[axis][row] === marks[axis][row])
      next[axis][row] = marks[axis][row].slice();
    next[axis][row][x >> 1] = value;
  }
  return {
    marks: next,
    stroke,
    history:
      stroke && stroke === state.stroke
        ? history
        : [...history.slice(-199), marks],
    future: [],
  };
}
