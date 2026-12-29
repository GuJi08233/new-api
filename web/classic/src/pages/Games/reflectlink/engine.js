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

function matrix(rows, cols) {
  const result = new Array(rows);
  for (let r = 0; r < rows; r++) result[r] = new Array(cols).fill(0);
  return result;
}

export function emptyEdges(n) {
  return { hEdges: matrix(n, n - 1), vEdges: matrix(n - 1, n) };
}

function validMatrix(values, rows, cols, max, min = 0) {
  if (!Array.isArray(values) || values.length !== rows) return false;
  for (const row of values) {
    if (!Array.isArray(row) || row.length !== cols) return false;
    for (const value of row) {
      if (
        !Number.isInteger(value) ||
        value < min ||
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

// Clockwise incident bits for up, right, down, left. Codes 1–4 are NE, NW, SE, SW.
const openings = [0, 3, 9, 6, 12];
const dr = [-1, 0, 1, 0];
const dc = [0, 1, 0, -1];

export function validPuzzle(p) {
  if (!unsigned(p?.level, 3) || !p.level || p.size !== SIZES[p.level - 1])
    return false;
  const { size: n, mirrors, clues } = p;
  if (
    !validMatrix(mirrors, n, n, 4) ||
    !validMatrix(clues, n, n, 2 * n - 1, -1)
  )
    return false;
  for (let r = 0; r < n; r++)
    for (let c = 0; c < n; c++) {
      const mirror = mirrors[r][c],
        clue = clues[r][c];
      if (!mirror) {
        if (clue !== -1) return false;
        continue;
      }
      const height = mirror <= 2 ? r : n - 1 - r,
        width = mirror % 2 ? n - 1 - c : c;
      if (
        !height ||
        !width ||
        (clue !== -1 && (clue < 3 || clue > height + width + 1))
      )
        return false;
    }
  return true;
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
    data.key === 'reflectlink' &&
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

// Same sequence of random choices as Go. A detour adds two fresh vertices
// without changing any existing straight-through pairing.
export function generate(level, seed) {
  if (!Number.isInteger(level) || !unsigned(seed, 2 ** 32 - 1)) return null;
  const n = SIZES[level - 1];
  if (!n) return null;
  const pick = random(seed),
    row = (v) => Math.floor(v / n);
  let corners;
  if (level === 3) {
    const r = 2 + pick(n - 4),
      c = 2 + pick(n - 4);
    corners = [r * n, r * n + n - 1, n * n - 1, n * (n - 1) + c, c, 0];
  } else {
    const h = n - pick(2),
      w = n - pick(2);
    const top = pick(n - h + 1) * n + pick(n - w + 1),
      bottom = top + (h - 1) * n;
    corners = [top, top + w - 1, bottom + w - 1, bottom];
  }
  const path = [];
  for (const [i, a] of corners.entries()) {
    const b = corners[(i + 1) % corners.length];
    const step = Math.sign(b - a) * (row(a) === row(b) ? 1 : n);
    for (let v = a; v !== b; v += step) path.push(v);
  }
  const used = new Set(path);
  const steps = level + 1 + pick(level + 2);
  for (let step = 0; step < steps; step++) {
    const options = [];
    for (const [i, a] of path.entries()) {
      const b = path[(i + 1) % path.length];
      const offset = row(a) === row(b) ? n : 1;
      for (const d of [-offset, offset]) {
        const x = a + d,
          y = b + d;
        if (
          x < 0 ||
          x >= n * n ||
          y < 0 ||
          y >= n * n ||
          (offset === 1 && row(x) !== row(a)) ||
          used.has(x) ||
          used.has(y)
        )
          continue;
        options.push([i + 1, x, y]);
      }
    }
    if (!options.length) break;
    const [at, x, y] = options[pick(options.length)];
    path.splice(at, 0, x, y);
    used.add(x).add(y);
  }
  if (pick(2))
    for (const [i, v] of path.entries()) path[i] = row(v) * n + n - 1 - (v % n);
  const solution = emptyEdges(n);
  for (const [i, a] of path.entries()) {
    const b = path[(i + 1) % path.length],
      v = Math.min(a, b);
    solution[row(a) === row(b) ? 'hEdges' : 'vEdges'][row(v)][v % n] = 1;
  }
  const mirrors = matrix(n, n),
    clues = matrix(n, n);
  const turns = [],
    masks = incidentMasks(n, solution);
  for (const [v, mask] of masks.entries()) {
    const mirror = openings.indexOf(mask);
    clues[row(v)][v % n] = -1;
    if (mirror > 0) {
      mirrors[row(v)][v % n] = mirror;
      turns.push(v);
    }
  }
  const count = Math.floor((turns.length * (5 - level)) / 6);
  for (let i = 0; i < count; i++) {
    const j = i + pick(turns.length - i);
    [turns[i], turns[j]] = [turns[j], turns[i]];
    const v = turns[i];
    clues[row(v)][v % n] = armClue(masks, v, n);
  }
  return { puzzle: { level, size: n, mirrors, clues }, solution };
}

function incidentMasks(n, { hEdges, vEdges }) {
  const masks = new Uint8Array(n * n);
  for (let r = 0; r < n; r++)
    for (let c = 0; c < n; c++) {
      const v = r * n + c;
      if (hEdges[r][c]) {
        masks[v] |= 2;
        masks[v + 1] |= 8;
      }
      if (vEdges[r]?.[c]) {
        masks[v] |= 4;
        masks[v + n] |= 1;
      }
    }
  return masks;
}

// Count the mirror once plus the edges on its two straight rays. A crossing
// continues in the same direction. One right and two up means 1 + 2 + 1 = 4.
function armClue(masks, v, n) {
  let count = 1;
  for (let d = 0; d < 4; d++) {
    const step = dr[d] * n + dc[d];
    for (let i = v; masks[i] & (1 << d); i += step) count++;
  }
  return count;
}

// Split each crossing into independent horizontal and vertical vertices.
// Then a nonempty degree-two component is precisely one closed circuit.
function circuits(masks, n) {
  const links = new Map();
  const vertex = (v, vertical) => (masks[v] === 15 && vertical ? v + n * n : v);
  for (const [v, mask] of masks.entries()) {
    for (const vertical of [false, true]) {
      if (!(mask & (vertical ? 4 : 2))) continue;
      const end = v + (vertical ? n : 1);
      const a = vertex(v, vertical),
        b = vertex(end, vertical);
      if (!links.has(a)) links.set(a, []);
      if (!links.has(b)) links.set(b, []);
      links.get(a).push(b);
      links.get(b).push(a);
    }
  }
  const visited = new Set();
  const closed = [];
  let components = 0;
  for (const start of links.keys()) {
    if (visited.has(start)) continue;
    components++;
    const component = new Set([start]);
    let loop = true;
    for (const v of component) {
      visited.add(v);
      const adjacent = links.get(v);
      if (adjacent.length !== 2) loop = false;
      for (const next of adjacent) component.add(next);
    }
    if (loop) closed.push(component);
  }
  return { components, closed };
}

export function analyze(puzzle, edges) {
  const conflicts = new Set(),
    badEdges = new Set(),
    status = [];
  const result = {
    conflicts,
    badEdges,
    status,
    total: 0,
    satisfied: 0,
    solved: false,
  };
  if (!validPuzzle(puzzle) || !validEdges(puzzle.size, edges)) return result;
  const { size: n, mirrors, clues } = puzzle;
  const masks = incidentMasks(n, edges);
  const { components, closed } = circuits(masks, n);
  result.split = closed.length > 0 && components > 1;
  if (result.split) {
    for (const loop of closed) for (const v of loop) conflicts.add(v % (n * n));
  }
  for (const [v, mask] of masks.entries()) {
    const r = Math.floor(v / n),
      c = v % n;
    const mirror = mirrors[r][c],
      clue = clues[r][c];
    if (!mirror) {
      if ([1, 2, 4, 8].includes(mask)) {
        conflicts.add(v);
        result.open = true;
      } else if ([7, 11, 13, 14].includes(mask)) {
        conflicts.add(v);
        result.branch = true;
      }
      continue;
    }
    result.total++;
    if (!mask) {
      status[v] = 'missing';
      result.missing = true;
      continue;
    }
    if (mask !== openings[mirror]) {
      result.direction = true;
    } else if (clue !== -1 && armClue(masks, v, n) !== clue) {
      result.lengthError = true;
    } else {
      result.satisfied++;
      status[v] = 'satisfied';
      continue;
    }
    conflicts.add(v);
    status[v] = 'violated';
  }
  for (const v of conflicts) {
    for (let d = 0; d < 4; d++) {
      if (!(masks[v] & (1 << d))) continue;
      const end = v + dr[d] * n + dc[d];
      badEdges.add(Math.min(v, end) * 64 + Math.max(v, end));
    }
  }
  result.solved =
    components === 1 &&
    closed.length === 1 &&
    !conflicts.size &&
    result.satisfied === result.total;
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
  // Replay data contains no board. Check its topology before retrying.
  const { components, closed } = circuits(
    incidentMasks(payload.size, payload),
    payload.size,
  );
  return components === 1 && closed.length === 1;
}

export function publicBoard({ level, size, mirrors, clues }) {
  return { level, size, mirrors, clues };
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
