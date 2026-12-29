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

export function validEdges(n, edges) {
  return (
    SIZES.includes(n) &&
    validMatrix(edges?.hEdges, n, n - 1, 1) &&
    validMatrix(edges?.vEdges, n - 1, n, 1)
  );
}

export function validPuzzle(puzzle) {
  const n = puzzle?.size;
  if (
    !SIZES.includes(n) ||
    !Number.isInteger(puzzle.level) ||
    SIZES[puzzle.level - 1] !== n ||
    !validMatrix(puzzle.clues, n, n, 2 * (n - 1), -1)
  )
    return false;
  // Each numbered square accounts for itself and exactly its clue in blanks.
  return puzzle.clues.flat().reduce((sum, v) => sum + v + 1, 0) === n * n;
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
    data.key === 'fourwinds' &&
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

const directions = [
  [-1, 0],
  [0, 1],
  [1, 0],
  [0, -1],
];

function neighbor(n, cell, [dy, dx]) {
  const y = Math.floor(cell / n) + dy;
  const x = (cell % n) + dx;
  return x >= 0 && y >= 0 && x < n && y < n ? y * n + x : -1;
}

// Both axes use the upper or left endpoint as the array index.
function connect(edges, n, a, b, value) {
  const i = Math.min(a, b);
  const axis = Math.abs(a - b) === 1 ? edges.hEdges : edges.vEdges;
  axis[Math.floor(i / n)][i % n] = value;
}

// Fixture generator only. Live sessions contain just the public puzzle.
export function generate(level, seed) {
  const n = SIZES[level - 1];
  if (!Number.isInteger(level) || !n || !unsigned(seed, 0xffffffff))
    throw new RangeError('Invalid level or seed');
  const pick = random(seed);
  const order = [];
  for (let i = 0; i < n * n; i++) {
    const j = pick(i + 1);
    order[i] = order[j];
    order[j] = i;
  }
  const first = order[0];
  const middle = Math.floor(n / 2);
  let long = Math.floor(first / n) < middle ? 2 : 0;
  let side = first % n >= middle ? 3 : 1;
  if (pick(2)) [long, side] = [side, long];

  const clues = matrix(n, n).map((row) => row.fill(-1));
  const solution = emptyEdges(n);
  const taken = new Set();
  const active = [];
  let sources = 0;
  for (const source of order) {
    if (taken.has(source)) continue;
    taken.add(source);
    const row = clues[Math.floor(source / n)];
    row[source % n] = 0;
    for (const [dir, delta] of directions.entries()) {
      let tip = source;
      const length =
        source !== first ? 0 : dir === long ? 2 : dir === side ? 1 : 0;
      for (let i = 0; i < length; i++) {
        const next = neighbor(n, tip, delta);
        connect(solution, n, tip, next, 1);
        taken.add(next);
        tip = next;
      }
      row[source % n] += length;
      active.push({ source, tip, delta });
    }
    if (++sources < n) continue;
    while (active.length) {
      const i = pick(active.length);
      const ray = active[i];
      const next = neighbor(n, ray.tip, ray.delta);
      if (next < 0 || taken.has(next)) {
        active[i] = active.at(-1);
        active.pop();
        continue;
      }
      connect(solution, n, ray.tip, next, 1);
      taken.add(next);
      ray.tip = next;
      clues[Math.floor(ray.source / n)][ray.source % n]++;
    }
  }
  return { puzzle: { level, size: n, clues }, solution };
}

// Trace outward without changing direction. Only a previously unclaimed
// blank can consume a link. Untraced links include bends and orphan segments.
export function analyze(puzzle, edges) {
  const result = {
    valid: false,
    solved: false,
    satisfied: 0,
    total: 0,
    covered: 0,
    conflicts: new Set(),
    counts: [],
    owner: [],
    rays: [],
  };
  if (!validPuzzle(puzzle) || !validEdges(puzzle.size, edges)) return result;
  const n = puzzle.size;
  const cells = puzzle.clues.flat();
  result.owner = Array(n * n).fill(-1);
  const { hEdges, vEdges } = edges;
  const links = hEdges
    .flat()
    .concat(vEdges.flat())
    .reduce((a, b) => a + b, 0);
  for (const [source, target] of cells.entries()) {
    if (target < 0) continue;
    result.total++;
    let count = 0;
    for (const delta of directions) {
      let tip = source;
      for (;;) {
        const next = neighbor(n, tip, delta);
        if (next < 0) break;
        const i = Math.min(tip, next);
        const axis = delta[0] ? vEdges : hEdges;
        if (!axis[Math.floor(i / n)][i % n]) break;
        if (cells[next] !== -1 || result.owner[next] !== -1) return result;
        result.owner[next] = source;
        tip = next;
        count++;
      }
      if (tip !== source) result.rays.push({ source, tip });
    }
    result.counts[source] = count;
    result.covered += count;
    if (count === target) result.satisfied++;
    if (count > target) result.conflicts.add(source);
  }
  result.valid = result.covered === links;
  result.solved =
    result.valid &&
    result.satisfied === result.total &&
    result.covered + result.total === n * n;
  return result;
}

export function verify(puzzle, edges) {
  return analyze(puzzle, edges).solved;
}

// Endpoints are selectable only along uninterrupted lanes. Reusing the
// current arm lets a player shorten or erase it without disturbing siblings.
export function rayTargets(puzzle, analysis, source) {
  const targets = new Map();
  const n = puzzle.size;
  const cells = puzzle.clues.flat();
  if (!analysis.valid || !(cells[source] > 0)) return targets;
  for (const delta of directions) {
    const lane = [];
    let length = 0;
    let tip = source;
    for (;;) {
      const next = neighbor(n, tip, delta);
      if (next < 0 || cells[next] !== -1) break;
      const owner = analysis.owner[next];
      if (owner !== -1 && owner !== source) break;
      if (owner === source) length++;
      lane.push(next);
      tip = next;
    }
    for (const [i, cell] of lane.entries()) {
      targets.set(cell, { source, lane, length, distance: i + 1 });
    }
  }
  return targets;
}

export function editDraft(state, action) {
  const { marks, history, future } = state;
  if (action.type === 'undo')
    return history.length
      ? {
          marks: history.at(-1),
          history: history.slice(0, -1),
          future: [...future, marks],
        }
      : state;
  if (action.type === 'redo')
    return future.length
      ? {
          marks: future.at(-1),
          history: [...history, marks],
          future: future.slice(0, -1),
        }
      : state;
  const n = marks.hEdges.length;
  let next;
  if (action.type === 'reset') {
    next = emptyEdges(n);
  } else {
    const { source, lane, length, distance } = action.target;
    const count = action.erase || length === distance ? 0 : distance;
    if (count === length) return state;
    next = {
      hEdges: marks.hEdges.map((row) => row.slice()),
      vEdges: marks.vEdges.map((row) => row.slice()),
    };
    for (let i = 0; i < Math.max(count, length); i++) {
      connect(next, n, i ? lane[i - 1] : source, lane[i], Number(i < count));
    }
  }
  return { marks: next, history: [...history.slice(-199), marks], future: [] };
}

export function validReplay(payload) {
  if (
    !unsigned(payload?.session_id) ||
    !payload.session_id ||
    Object.keys(payload).length !== 4 ||
    !validEdges(payload.size, payload)
  )
    return false;
  // The replay has no clues. Each component may contain only one point
  // where axes meet, since that point must be a source.
  const { size: n, hEdges, vEdges } = payload;
  const seen = new Set();
  let linked = false;
  for (let i = 0; i < n * n; i++) {
    if (seen.has(i)) continue;
    const queue = [i];
    seen.add(i);
    let junction = false;
    for (const cell of queue) {
      const y = Math.floor(cell / n),
        x = cell % n;
      const links = [
        vEdges[y - 1]?.[x],
        hEdges[y][x],
        vEdges[y]?.[x],
        hEdges[y][x - 1],
      ];
      if ((links[0] || links[2]) && (links[1] || links[3])) {
        if (junction) return false;
        junction = true;
      }
      for (const [dir, value] of links.entries()) {
        if (!value) continue;
        linked = true;
        const next = neighbor(n, cell, directions[dir]);
        if (!seen.has(next)) {
          seen.add(next);
          queue.push(next);
        }
      }
    }
  }
  return linked;
}

export function publicBoard({ level, size, clues }) {
  return { level, size, clues };
}

export function parseDraft(value) {
  const marks = value?.marks;
  if (
    !unsigned(value?.session_id) ||
    !value.session_id ||
    Object.keys(value).length !== 2 ||
    Object.keys(marks ?? {}).length !== 3 ||
    Object.keys(marks.board ?? {}).length !== 3 ||
    !analyze(marks.board, marks).valid
  )
    return null;
  return value;
}

export function restoreMarks(puzzle, saved) {
  if (
    parseDraft({ session_id: puzzle.session_id, marks: saved }) &&
    JSON.stringify(publicBoard(saved.board)) ===
      JSON.stringify(publicBoard(puzzle))
  ) {
    return { hEdges: saved.hEdges, vEdges: saved.vEdges };
  }
  return emptyEdges(puzzle.size);
}
