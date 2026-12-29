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

const arrows = { U: [-1, 0], D: [1, 0], L: [0, -1], R: [0, 1] };

export function validPuzzle(p) {
  if (!unsigned(p?.level, 3) || !p.level || p.size !== SIZES[p.level - 1])
    return false;
  const { size: n, clues } = p;
  if (!Array.isArray(clues) || clues.length < 2 || clues.length > n * n)
    return false;
  const cells = new Set();
  for (const clue of clues) {
    if (!clue || Object.keys(clue).length !== 4) return false;
    const { row, col, dir, turns } = clue;
    if (
      !unsigned(row, n - 1) ||
      !unsigned(col, n - 1) ||
      !unsigned(turns, n * n - clues.length) ||
      typeof dir !== 'string' ||
      !Object.hasOwn(arrows, dir)
    )
      return false;
    const [dr, dc] = arrows[dir];
    const v = row * n + col;
    if (
      row + dr < 0 ||
      row + dr >= n ||
      col + dc < 0 ||
      col + dc >= n ||
      cells.has(v)
    )
      return false;
    cells.add(v);
  }
  return true;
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
    data.key === 'hotaru' &&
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
function random(seed) {
  return (n) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor((seed * n) / 2 ** 32);
  };
}

// Grow a simple cycle and attach incoming branches, using the same
// random choices as the Go generator for cross-language fixtures.
export function generate(level, seed) {
  if (!Number.isInteger(level) || !unsigned(seed, 2 ** 32 - 1)) return null;
  const n = SIZES[level - 1];
  if (!n) return null;
  const pick = random(seed);
  const dirs = [1, -1, n, -n];
  const row = (v) => Math.floor(v / n);
  const lamp = (v, next, turns) => ({
    row: row(v),
    col: v % n,
    dir: ['R', 'L', 'D', 'U'][dirs.indexOf(next - v)],
    turns,
  });
  for (let attempt = 0; attempt < 128; attempt++) {
    const start = pick(n - 1) * n + pick(n - 1);
    const loop = [start, start + 1, start + n + 1, start + n];
    const used = new Set(loop);
    const free = (v, d) =>
      v + d >= 0 &&
      v + d < n * n &&
      (row(v) === row(v + d) || v % n === (v + d) % n) &&
      !used.has(v + d);
    const target = Math.floor((n * n) / 2) + pick(n);
    while (loop.length < target) {
      const k = loop.length,
        offset = pick(2 * k);
      for (let j = 0; j < 2 * k; j++) {
        const index = (offset + j) % (2 * k),
          i = index >> 1;
        const a = loop[i],
          b = loop[(i + 1) % k];
        const d = (row(a) === row(b) ? n : 1) * (index % 2 ? -1 : 1);
        if (!free(a, d) || !free(b, d)) continue;
        loop.splice(i + 1, 0, a + d, b + d);
        used.add(a + d).add(b + d);
        break;
      }
      if (loop.length === k) break;
    }
    if (loop.length < Math.floor((n * n) / 2)) continue;
    if (pick(2)) loop.reverse();
    const pos = pick(loop.length);
    const path = loop.slice(pos).concat(loop.slice(0, pos + 1));
    const goals = [0, 1, 2, 3 + pick(level)];
    for (let i = 3; i > 0; i--) {
      const j = pick(i + 1);
      [goals[i], goals[j]] = [goals[j], goals[i]];
    }
    const clues = [];
    for (let i = 0; i < loop.length;) {
      const goal = goals[clues.length] ?? pick(level + 2);
      let j = i + 1,
        turns = 0;
      for (; j < loop.length; j++) {
        if (path[j + 1] - path[j] !== path[j] - path[j - 1]) {
          if (turns === goal) break;
          turns++;
        }
      }
      if (clues.length < 4 && turns !== goal) break;
      clues.push(lamp(path[i], path[i + 1], turns));
      i = j;
    }
    if (clues.length < 4) continue;
    const solution = emptyEdges(n);
    const connect = (a, b) => {
      const v = Math.min(a, b);
      const m = row(a) === row(b) ? solution.hEdges : solution.vEdges;
      m[row(v)][v % n] = 1;
    };
    for (let i = 0; i < loop.length; i++) connect(path[i], path[i + 1]);
    const base = clues.length;
    const branches = level + 2 + pick(3);
    for (let branch = 0; branch < branches; branch++) {
      const first = pick(clues.length);
      for (let j = 0; j < clues.length; j++) {
        const c = clues[(first + j) % clues.length];
        let v = c.row * n + c.col,
          prev = -1,
          turns = 0;
        const length = 2 + pick(level + 3);
        for (let step = 0; step < length; step++) {
          const offset = pick(4);
          let d = 0;
          for (let i = 0; i < 4; i++) {
            const delta = dirs[(offset + i) % 4];
            if (free(v, delta)) {
              d = delta;
              break;
            }
          }
          if (!d) break;
          if (prev >= 0 && v - prev !== d) turns++;
          prev = v;
          v += d;
          used.add(v);
          connect(prev, v);
        }
        if (prev >= 0) {
          clues.push(lamp(v, prev, turns));
          break;
        }
      }
    }
    if (clues.length >= base + 2) {
      clues.sort((a, b) => a.row - b.row || a.col - b.col);
      return { puzzle: { level, size: n, clues }, solution };
    }
  }
  return null;
}

const edgeId = (a, b) => Math.min(a, b) * 64 + Math.max(a, b);

function graph(n, edges) {
  const adj = Array.from({ length: n * n }, () => []);
  const active = [];
  for (const axis of ['hEdges', 'vEdges']) {
    const step = axis === 'hEdges' ? 1 : n;
    edges[axis].forEach((row, r) =>
      row.forEach((value, c) => {
        if (value !== 1) return;
        const a = r * n + c,
          b = a + step;
        adj[a].push(b);
        adj[b].push(a);
        active.push([a, b]);
      }),
    );
  }
  return { adj, active };
}

function component(adj, start) {
  const seen = new Set([start]);
  for (const cell of seen) for (const neighbor of adj[cell]) seen.add(neighbor);
  return seen;
}

// Trace each emitter to the first lamp, including the second traversal of
// opposing zero-turn beams. This works for partial drawings and alternate wins.
export function analyze(puzzle, edges) {
  const conflicts = new Set(),
    badEdges = new Set();
  const status = [],
    turns = [];
  const result = {
    solved: false,
    satisfied: 0,
    total: 0,
    conflicts,
    badEdges,
    status,
    turns,
  };
  if (!validPuzzle(puzzle) || !validEdges(puzzle.size, edges)) return result;
  const { size: n, clues } = puzzle;
  result.total = clues.length;
  const { adj, active } = graph(n, edges);
  const lamps = new Map();
  const outgoing = [];
  for (const c of clues) {
    const v = c.row * n + c.col;
    const [dr, dc] = arrows[c.dir];
    lamps.set(v, c);
    outgoing[v] = v + dr * n + dc;
  }
  for (let v = 0; v < adj.length; v++) {
    if (lamps.has(v)) continue;
    if (adj[v].length === 1) {
      result.open = true;
      conflicts.add(v);
    }
    if (adj[v].length > 2) {
      result.branch = true;
      conflicts.add(v);
    }
  }
  const traced = new Set();
  for (const [start, clue] of lamps) {
    let prev = start,
      v = outgoing[start],
      count = 0;
    if (!adj[start].includes(v)) {
      status[start] = 'missing';
      result.missing = true;
      continue;
    }
    const path = [];
    const visited = new Set([start]);
    let state = 'violated';
    while (true) {
      const id = edgeId(prev, v);
      path.push(id);
      traced.add(id);
      if (visited.has(v)) {
        result.self = true;
        break;
      }
      visited.add(v);
      if (lamps.has(v)) {
        if (count && outgoing[v] === prev) result.overlap = true;
        else if (count !== clue.turns) result.violation = true;
        else state = 'satisfied';
        break;
      }
      if (adj[v].length !== 2) {
        if (count > clue.turns) result.violation = true;
        break;
      }
      const next = adj[v][0] === prev ? adj[v][1] : adj[v][0];
      if (next - v !== v - prev) count++;
      prev = v;
      v = next;
    }
    turns[start] = count;
    status[start] = state;
    if (state === 'satisfied') result.satisfied++;
    else for (const id of path) badEdges.add(id);
  }
  for (const [a, b] of active) {
    const id = edgeId(a, b);
    if (traced.has(id)) continue;
    result.stray = true;
    badEdges.add(id);
    conflicts.add(a);
    conflicts.add(b);
  }
  const connected = component(adj, lamps.keys().next().value);
  result.split = [...lamps.keys()].some((v) => !connected.has(v));
  result.solved =
    result.satisfied === result.total &&
    !result.split &&
    !result.stray &&
    !conflicts.size;
  return result;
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
  if (!validRecord(payload, 4) || !validEdges(payload.size, payload))
    return false;
  // A replay carries no clues. It must still be a single tree (one
  // shared straight beam) or have exactly one cycle.
  const { adj, active } = graph(payload.size, payload);
  if (!active.length) return false;
  const seen = component(adj, active[0][0]);
  return (
    active.every(([a]) => seen.has(a)) &&
    (active.length === seen.size || active.length === seen.size - 1)
  );
}

export function publicBoard({ level, size, clues }) {
  return { level, size, clues };
}

export function parseDraft(value) {
  if (!validRecord(value, 2)) return null;
  const { marks } = value;
  const board = marks?.board;
  if (
    !validPuzzle(board) ||
    Object.keys(board).length !== 3 ||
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
  const value = tool ?? (edgeValue(marks, points[0]) ? 0 : 1);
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
