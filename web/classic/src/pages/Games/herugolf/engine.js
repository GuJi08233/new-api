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
    !unsigned(p?.level, 3) ||
    !p.level ||
    n !== SIZES[p.level - 1] ||
    !Array.isArray(p.balls) ||
    !p.balls.length ||
    p.balls.length > (n * n) / 2 ||
    !Array.isArray(p.holes) ||
    p.holes.length !== p.balls.length ||
    !square(p.water, n, (v) => unsigned(v, 1))
  )
    return false;
  const taken = new Set();
  for (const points of [p.balls, p.holes]) {
    const tees = points === p.balls;
    for (const point of points) {
      if (
        !unsigned(point?.r, n - 1) ||
        !unsigned(point.c, n - 1) ||
        Object.keys(point).length !== (tees ? 3 : 2) ||
        (tees && (!unsigned(point.value, n - 1) || !point.value))
      )
        return false;
      const id = point.r * n + point.c;
      if (taken.has(id) || p.water[point.r][point.c]) return false;
      taken.add(id);
    }
  }
  return true;
}

export function emptyPaths(puzzle) {
  return puzzle.balls.map(({ r, c }) => [[r, c]]);
}

const directions = [
  [-1, 0],
  [0, 1],
  [1, 0],
  [0, -1],
];

function boundedPaths(paths, n) {
  if (!Array.isArray(paths) || !paths.length || paths.length > (n * n) / 2)
    return false;
  let count = 0;
  for (const path of paths) {
    if (!Array.isArray(path) || !path.length || path.length > n) return false;
    count += path.length;
    if (count > n * n) return false;
    for (const pt of path) {
      if (
        !Array.isArray(pt) ||
        pt.length !== 2 ||
        !unsigned(pt[0], n - 1) ||
        !unsigned(pt[1], n - 1)
      )
        return false;
    }
  }
  return true;
}

// Enumerate at most four shots. This same sweep validates past strokes
// and highlights the next ones. Only open turf and water can be crossed.
function shots({ size, water }, owner, holes, [r, c], distance) {
  const choices = new Map();
  if (distance <= 0) return choices;
  for (const [dr, dc] of directions) {
    const y = r + dr * distance,
      x = c + dc * distance;
    if (y < 0 || y >= size || x < 0 || x >= size || water[y][x]) continue;
    const target = y * size + x;
    if (distance === 1 && !holes.has(target)) continue;
    const cells = [];
    for (let d = 1; d <= distance; d++) {
      const id = (r + dr * d) * size + c + dc * d;
      if (owner.has(id) || (holes.has(id) && d !== distance)) break;
      cells.push(id);
    }
    if (cells.length === distance) choices.set(target, cells);
  }
  return choices;
}

export function analyze(puzzle, paths) {
  const owner = new Map(),
    conflicts = new Set(),
    targets = [],
    finished = new Set();
  const result = {
    valid: false,
    solved: false,
    owner,
    conflicts,
    targets,
    finished,
  };
  if (
    !validPuzzle(puzzle) ||
    !boundedPaths(paths, puzzle.size) ||
    paths.length !== puzzle.balls.length
  )
    return result;
  const { size, balls } = puzzle;
  const holes = new Set(puzzle.holes.map(({ r, c }) => r * size + c));
  balls.forEach(({ r, c }, i) => owner.set(r * size + c, i));
  for (const [i, path] of paths.entries()) {
    const { r, c, value } = balls[i];
    if (path[0][0] !== r || path[0][1] !== c || path.length > value + 1)
      return result;
    for (let s = 1; s < path.length; s++) {
      const [y, x] = path[s];
      const id = y * size + x;
      const crossed = shots(
        puzzle,
        owner,
        holes,
        path[s - 1],
        value + 1 - s,
      ).get(id);
      if (!crossed || (holes.has(id) && s !== path.length - 1)) {
        conflicts.add(id);
        return result;
      }
      for (const cell of crossed) owner.set(cell, i);
      if (holes.has(id)) finished.add(i);
    }
  }
  // Recompute only after reserving every path, including later balls.
  for (const [i, path] of paths.entries()) {
    const end = path.at(-1);
    const choices = finished.has(i)
      ? new Map()
      : shots(puzzle, owner, holes, end, balls[i].value + 1 - path.length);
    targets.push(choices);
    if (!choices.size && !finished.has(i))
      conflicts.add(end[0] * size + end[1]);
  }
  return { ...result, valid: true, solved: finished.size === holes.size };
}

export function verify(puzzle, paths) {
  return analyze(puzzle, paths).solved;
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
    data.key === 'herugolf' &&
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

// A pending receipt has no board. Infer the tees and holes to reject
// malformed geometry locally. The server checks the real clues and water.
export function validReplay(payload) {
  const size = payload?.size;
  if (
    !unsigned(payload?.session_id) ||
    !payload.session_id ||
    Object.keys(payload).length !== 3 ||
    !SIZES.includes(size) ||
    !boundedPaths(payload.paths, size)
  )
    return false;
  const balls = [],
    holes = [];
  for (const path of payload.paths) {
    if (path.length < 2) return false;
    const [[r, c], [y, x]] = path;
    balls.push({ r, c, value: Math.abs(y - r) + Math.abs(x - c) });
    holes.push({ r: path.at(-1)[0], c: path.at(-1)[1] });
  }
  return verify(
    {
      size,
      level: SIZES.indexOf(size) + 1,
      balls,
      holes,
      water: emptyGrid(size),
    },
    payload.paths,
  );
}

export function publicBoard({ level, size, balls, holes, water }) {
  return { level, size, balls, holes, water };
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
    !analyze(board, marks.paths).valid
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
    return saved.paths;
  return emptyPaths(puzzle);
}

export function editDraft(state, action) {
  const { paths, history, future } = state;
  if (action.type === 'undo')
    return history.length
      ? {
          paths: history.at(-1),
          history: history.slice(0, -1),
          future: [...future, paths],
        }
      : state;
  if (action.type === 'redo')
    return future.length
      ? {
          paths: future.at(-1),
          history: [...history, paths],
          future: future.slice(0, -1),
        }
      : state;
  const next = paths.slice();
  const { index, type } = action;
  // A second input delivered in the same render must not reuse the first
  // input's landing list after the underlying paths have changed.
  if (action.paths && action.paths !== paths) return state;
  if (type === 'reset') {
    if (!paths.some((path) => path.length > 1)) return state;
    for (const [i, path] of paths.entries()) next[i] = path.slice(0, 1);
  } else {
    const path = paths[index];
    if (!path) return state;
    if (type === 'shot') next[index] = [...path, action.point];
    else if (path.length > 1 && (type === 'back' || type === 'clear'))
      next[index] = path.slice(0, type === 'back' ? -1 : 1);
    else return state;
  }
  return { paths: next, history: [...history.slice(-199), paths], future: [] };
}

// Deterministic mirror for cross-language fixtures. Live sessions never
// include a seed or need the generator to validate an answer.
export function generate(level, seed) {
  if (!unsigned(level, 3) || !level || !unsigned(seed, 0xffffffff))
    throw new RangeError('Invalid level or seed');
  const pick = (limit) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor((seed * limit) / 4294967296);
  };
  const n = SIZES[level - 1];
  const k = 3 + pick(level);
  let r = pick(n - k + 1),
    c = pick(n - k);
  const dr = pick(2) ? -1 : 1,
    dc = pick(2) ? -1 : 1;
  if (dr < 0) r += k - 1;
  if (dc < 0) c += k;
  const first = [
    [r, c],
    [r, c + dc * k],
    [r + dr * (k - 1), c + dc * k],
  ];
  if (pick(2)) first.push([r + dr * (k - 1), c + dc * 2]);
  if (pick(2)) for (const pt of first) pt.reverse();
  const solution = [];
  const balls = [];
  const occupied = emptyGrid(n);
  const flights = [];
  const free = (y, x) => occupied[y]?.[x] === 0;
  let route = { path: first, value: k };
  while (route) {
    const { path, value } = route;
    solution.push(path);
    let [y, x] = path[0];
    balls.push({ r: y, c: x, value });
    occupied[y][x] = 1;
    for (const [s, to] of path.slice(1).entries()) {
      const d = value - s;
      const dy = (to[0] - y) / d;
      const dx = (to[1] - x) / d;
      for (let j = 1; j <= d; j++) {
        y += dy;
        x += dx;
        occupied[y][x] = 1;
        if (j < d) flights.push([y, x]);
      }
    }
    if (solution.length === level + 2) break;
    route = nextRoute(level, n, pick, free);
  }
  const water = emptyGrid(n);
  const [py, px] = flights[pick(flights.length)];
  water[py][px] = 1;
  for (const [y, x] of flights) if (!pick(4)) water[y][x] = 1;
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) if (free(y, x) && !pick(6)) water[y][x] = 1;
  const holes = solution.map((path) => ({
    r: path.at(-1)[0],
    c: path.at(-1)[1],
  }));
  for (let i = solution.length - 1; i > 0; i--) {
    let j = pick(i + 1);
    [solution[i], solution[j]] = [solution[j], solution[i]];
    [balls[i], balls[j]] = [balls[j], balls[i]];
    j = pick(i + 1);
    [holes[i], holes[j]] = [holes[j], holes[i]];
  }
  const puzzle = { level, size: n, balls, holes, water };
  if (!verify(puzzle, solution)) throw new Error('Invalid generated board');
  return { puzzle, solution };
}

function nextRoute(level, n, pick, free) {
  candidate: for (let attempt = 0; attempt < 96; attempt++) {
    const value = 2 + pick(attempt >= 48 ? 1 : level + 1);
    const strokes = 1 + pick(Math.min(3, value));
    let y = pick(n);
    let x = pick(n);
    let dir = pick(4);
    if (!free(y, x)) continue;
    const path = [[y, x]];
    for (let s = 0; s < strokes; s++) {
      if (s) dir = (dir + 1 + 2 * pick(2)) % 4;
      for (let j = 0; j < value - s; j++) {
        y += directions[dir][0];
        x += directions[dir][1];
        if (!free(y, x)) continue candidate;
      }
      path.push([y, x]);
    }
    return { path, value };
  }
  const offset = pick(n * n);
  for (let j = 0; j < n * n; j++) {
    const index = (offset + j) % (n * n);
    const y = Math.floor(index / n);
    const x = index % n;
    if (!free(y, x)) continue;
    const step = directions.find(([dy, dx]) => free(y + dy, x + dx));
    if (step)
      return {
        path: [
          [y, x],
          [y + step[0], x + step[1]],
        ],
        value: 1,
      };
  }
  return null;
}
