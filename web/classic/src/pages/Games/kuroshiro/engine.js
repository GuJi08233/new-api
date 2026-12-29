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
const matrix = (rows, cols) =>
  Array.from({ length: rows }, () => Array(cols).fill(0));
export const emptyEdges = (n) => ({
  hEdges: matrix(n, n - 1),
  vEdges: matrix(n - 1, n),
});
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
    !unsigned(p.level) ||
    SIZES[p.level - 1] !== n ||
    !validMatrix(p.clues, n, n, 2)
  )
    return false;
  const colors = p.clues.flat();
  return (
    colors.includes(1) &&
    colors.includes(2) &&
    colors.filter(Boolean).length >= 4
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
    data.key === 'kuroshiro' &&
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

function graph(n, edges) {
  const adj = Array.from({ length: n * n }, () => []);
  let count = 0;
  const add = (a, b) => {
    adj[a].push(b);
    adj[b].push(a);
    count++;
  };
  edges.hEdges.forEach((row, r) =>
    row.forEach((v, c) => v && add(r * n + c, r * n + c + 1)),
  );
  edges.vEdges.forEach((row, r) =>
    row.forEach((v, c) => v && add(r * n + c, (r + 1) * n + c)),
  );
  // Track complete components separately. Two loose paths can still join.
  const seen = new Set();
  const cycle = new Set();
  let branch = false,
    open = !count,
    components = 0;
  for (let i = 0; i < adj.length; i++) {
    if (!adj[i].length || seen.has(i)) continue;
    components++;
    const queue = [i];
    seen.add(i);
    let complete = true;
    for (const cell of queue) {
      const degree = adj[cell].length;
      if (degree > 2) branch = true;
      if (degree === 1) open = true;
      if (degree !== 2) complete = false;
      for (const next of adj[cell]) {
        if (seen.has(next)) continue;
        queue.push(next);
        seen.add(next);
      }
    }
    if (complete) for (const cell of queue) cycle.add(cell);
  }
  const split = components > 1 && cycle.size > 0;
  const closed = count >= 4 && !branch && !open && components === 1;
  return { adj, cycle, closed, branch, open, split, count };
}
export function topology(n, edges) {
  if (!validEdges(n, edges))
    return { closed: false, branch: true, open: true, split: false };
  const { closed, branch, open, split } = graph(n, edges);
  return { closed, branch, open, split };
}

export function analyze(puzzle, edges) {
  const n = puzzle?.size;
  const conflicts = new Set();
  // Loose ends are useful while drawing. Highlight them separately from
  // conflicts that require erasing a line.
  const ends = new Set();
  const badEdges = new Set();
  if (!validPuzzle(puzzle) || !validEdges(n, edges))
    return {
      branch: true,
      open: true,
      split: false,
      closed: false,
      premature: false,
      violated: true,
      satisfied: 0,
      total: 0,
      solved: false,
      conflicts,
      ends,
      badEdges,
      status: [],
    };
  const { adj, cycle, closed, branch, open, split, count } = graph(n, edges);
  const colors = puzzle.clues.flat();
  const status = Array(n * n).fill('empty');
  let missed = false;
  let wrongTurns = false;
  for (let i = 0; i < adj.length; i++) {
    if (adj[i].length === 1) ends.add(i);
    if (adj[i].length > 2 || (split && cycle.has(i))) {
      conflicts.add(i);
      for (const neighbor of adj[i]) badEdges.add(edgeKey(i, neighbor));
    }
    if (!colors[i]) continue;
    if (cycle.size && !cycle.has(i)) {
      missed = true;
      conflicts.add(i);
    }
    // Follow both directions, stopping at the very next circle. Only empty
    // interior vertices count as bends. Neither endpoint contributes a turn.
    for (const first of adj[i]) {
      const arc = [i];
      let prev = i,
        cur = first,
        turns = 0;
      while (!colors[cur] && adj[cur].length === 2) {
        arc.push(cur);
        const [a, b] = adj[cur];
        const next = a === prev ? b : a;
        if (cur - prev !== next - cur) turns++;
        prev = cur;
        cur = next;
      }
      if (
        turns > 1 ||
        (colors[cur] && turns !== Number(colors[cur] !== colors[i]))
      ) {
        wrongTurns = true;
        arc.push(cur);
        for (const [j, cell] of arc.entries()) {
          conflicts.add(cell);
          if (j) badEdges.add(edgeKey(arc[j - 1], cell));
        }
      }
    }
  }
  let satisfied = 0,
    total = 0;
  colors.forEach((color, i) => {
    if (!color) return;
    total++;
    status[i] = conflicts.has(i)
      ? 'violated'
      : adj[i].length === 2
        ? 'satisfied'
        : 'pending';
    if (status[i] === 'satisfied') satisfied++;
  });
  const violated = missed || wrongTurns;
  return {
    branch,
    open,
    split,
    closed,
    premature: missed,
    count,
    violated,
    wrongTurns,
    satisfied,
    total,
    solved: closed && !violated && satisfied === total,
    conflicts,
    ends,
    badEdges,
    status,
  };
}

export function edgeKey(a, b) {
  return Math.min(a, b) + '-' + Math.max(a, b);
}

// The server never sends a seed. This mirror is used by the parity fixtures.
function random(seed) {
  return (limit) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor((seed * limit) / 2 ** 32);
  };
}
function growLoop(n, pick) {
  const width = 3 + pick(n - 2),
    height = 3 + pick(n - 2),
    left = pick(n - width + 1),
    top = pick(n - height + 1),
    path = [];
  for (let c = left; c < left + width; c++) path.push(top * n + c);
  for (let r = top + 1; r < top + height; r++)
    path.push(r * n + left + width - 1);
  for (let c = left + width - 2; c >= left; c--)
    path.push((top + height - 1) * n + c);
  for (let r = top + height - 2; r > top; r--) path.push(r * n + left);
  const used = new Uint8Array(n * n);
  path.forEach((v) => {
    used[v] = 1;
  });
  const target = Math.floor((n * n * (58 + pick(23))) / 100);
  while (path.length < target) {
    const m = path.length,
      offset = pick(m),
      side = 1 - 2 * pick(2);
    let changed = false;
    for (let j = 0; j < 2 * m; j++) {
      const i = (offset + Math.floor(j / 2)) % m,
        a = path[i],
        b = path[(i + 1) % m];
      let d = j % 2 ? -side : side;
      if (Math.floor(a / n) === Math.floor(b / n)) d *= n;
      else if ((a % n) + d < 0 || (a % n) + d >= n) continue;
      const u = a + d,
        v = b + d;
      if (u < 0 || u >= n * n || v < 0 || v >= n * n || used[u] || used[v])
        continue;
      path.splice(i + 1, 0, u, v);
      used[u] = used[v] = 1;
      changed = true;
      break;
    }
    if (!changed) break;
  }
  return path;
}
export function generate(level, seed) {
  if (
    !Number.isInteger(level) ||
    level < 1 ||
    level > 3 ||
    !unsigned(seed, 2 ** 32 - 1)
  )
    return null;
  const n = SIZES[level - 1];
  const pick = random(seed);
  for (let attempt = 0; attempt < 64; attempt++) {
    const path = growLoop(n, pick),
      m = path.length,
      corners = [];
    for (let i = 0; i < m; i++) {
      const a = path[(i + m - 1) % m],
        b = path[(i + 1) % m];
      if (Math.floor(a / n) !== Math.floor(b / n) && a % n !== b % n)
        corners.push(i);
    }
    const k = corners.length;
    if (k < 6) continue;
    // An even number of isolated hidden bends flips the colour back to
    // its starting value. Keep some straight arcs as well.
    const offset = pick(k),
      hidden = 2 * Math.floor((k - 2) / 4);
    const marked = new Set();
    for (let j = 0; j < k; j++) {
      if (j % 2 === 1 || j >= 2 * hidden) marked.add(corners[(offset + j) % k]);
    }
    const clues = matrix(n, n);
    let color = 1 + pick(2);
    for (let i = 0; i < m; i++) {
      const v = path[i],
        bend = v - path[(i + m - 1) % m] !== path[(i + 1) % m] - v;
      if (bend && !marked.has(i)) color = 3 - color;
      else if (bend || pick(5) < 4 - level)
        clues[Math.floor(v / n)][v % n] = color;
    }
    const solution = emptyEdges(n);
    path.forEach((v, i) => {
      const next = path[(i + 1) % m];
      if (Math.floor(v / n) === Math.floor(next / n))
        solution.hEdges[Math.floor(v / n)][Math.min(v % n, next % n)] = 1;
      else
        solution.vEdges[Math.min(Math.floor(v / n), Math.floor(next / n))][
          v % n
        ] = 1;
    });
    const puzzle = { level, size: n, clues };
    if (verify(puzzle, solution)) return { puzzle, solution };
  }
  return null;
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
