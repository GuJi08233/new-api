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

export const LEVELS = [6, 8, 10].map((size, i) => ({ level: i + 1, size }));
export const BLACK = 1;
export const DOT = 2;
export const blank = (n) => Array.from({ length: n }, () => Array(n).fill(0));
const dirs = [
  [-1, 0],
  [1, 0],
  [0, -1],
  [0, 1],
];
const integer = (v) => Number.isInteger(v) && !Object.is(v, -0);
function inRange(value, max) {
  return integer(value) && value >= 0 && value <= max;
}
function square(grid, n, max) {
  if (!Array.isArray(grid) || grid.length !== n) return false;
  for (const row of grid) {
    if (!Array.isArray(row) || row.length !== n) return false;
    for (const v of row) if (!inRange(v, max)) return false;
  }
  return true;
}

const neighbors = [];
for (const { size: n } of LEVELS) {
  neighbors[n] = Array.from({ length: n * n }, (_, i) => {
    const adjacent = [];
    for (const [dy, dx] of dirs) {
      const y = Math.floor(i / n) + dy,
        x = (i % n) + dx;
      if (y >= 0 && y < n && x >= 0 && x < n) adjacent.push(y * n + x);
    }
    return adjacent;
  });
}

export function validPuzzle(puzzle) {
  const n = puzzle?.size,
    level = puzzle?.level;
  if (
    !integer(level) ||
    !integer(n) ||
    LEVELS[level - 1]?.size !== n ||
    !square(puzzle.regions, n, n * n - 1) ||
    !Array.isArray(puzzle.symbols) ||
    puzzle.symbols.length !== n
  )
    return false;
  let starts = 0,
    goals = 0;
  for (const row of puzzle.symbols) {
    if (!Array.isArray(row) || row.length !== n) return false;
    for (const s of row) {
      if (s === 'S') starts++;
      else if (s === 'G') goals++;
      else if (s !== 'O' && s !== 'T' && s !== '.') return false;
    }
  }
  if (starts !== 1 || goals !== 1) return false;
  const used = new Set(),
    seen = new Uint8Array(n * n);
  const ids = puzzle.regions.flat();
  for (let i = 0; i < ids.length; i++) {
    if (seen[i]) continue;
    const id = ids[i];
    if (used.has(id)) return false;
    used.add(id);
    const queue = [i];
    seen[i] = 1;
    for (const cell of queue) {
      for (const j of neighbors[n][cell]) {
        if (!seen[j] && ids[j] === id) {
          seen[j] = 1;
          queue.push(j);
        }
      }
    }
  }
  return Math.max(...used) + 1 === used.size;
}

// Keep traversal order and unsigned arithmetic in sync with pkg/nurimaze.
// The scratch buffers belong to one generation, including its retries.
export function generate(level, seed) {
  if (!integer(level) || !LEVELS[level - 1] || !inRange(seed, 0xffffffff))
    return null;
  const n = LEVELS[level - 1].size,
    length = n * n,
    adj = neighbors[n];
  let state = seed;
  const next = (limit) => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return Math.floor((state * limit) / 0x100000000);
  };
  const white = new Uint8Array(length),
    degree = new Uint8Array(length);
  const stack = new Uint8Array(length),
    choices = new Uint8Array(8);
  const parent = new Int16Array(length),
    leaves = new Uint8Array(length);
  const paint = (i, value) => {
    white[i] = value;
    for (const j of adj[i]) degree[j] += value ? 1 : -1;
  };
  const farthest = (start) => {
    stack[0] = start;
    parent[start] = -1;
    let tail = 1;
    for (let head = 0; head < tail; head++) {
      const i = stack[head];
      for (const j of adj[i]) {
        if (white[j] && j !== parent[i]) {
          stack[tail++] = j;
          parent[j] = i;
        }
      }
    }
    return stack[tail - 1];
  };
  for (let attempt = 0; attempt < 128; attempt++) {
    if (attempt === 64) state = 0;
    white.fill(0);
    degree.fill(0);
    stack[0] = next(length);
    paint(stack[0], 1);
    for (let depth = 0; depth >= 0;) {
      let count = 0;
      for (const j of adj[stack[depth]]) {
        if (!white[j] && degree[j] === 1) choices[count++] = j;
      }
      if (!count) {
        depth--;
        continue;
      }
      const cell = choices[next(count)];
      stack[++depth] = cell;
      paint(cell, 1);
    }
    if (!repair(n, white, degree, paint)) continue;
    let count = 0;
    for (let i = 0; i < length; i++)
      if (white[i] && degree[i] === 1) leaves[count++] = i;
    if (count < level + 2) continue;
    const start = farthest(leaves[0]),
      goal = farthest(start);
    let distance = 0,
      turns = 0;
    for (let i = goal; i !== -1; i = parent[i]) {
      if (
        distance >= 2 &&
        stack[distance - 2] - stack[distance - 1] !== stack[distance - 1] - i
      )
        turns++;
      stack[distance++] = i;
    }
    if (distance < 2 * n || turns < Math.floor(n / 2)) continue;
    const symbols = Array(length).fill('.');
    symbols[start] = 'S';
    symbols[goal] = 'G';
    for (let k = 0; k < level + 1; k++) {
      const lo = Math.floor((k * (distance - 2)) / (level + 1));
      const hi = Math.floor(((k + 1) * (distance - 2)) / (level + 1));
      symbols[stack[1 + lo + next(hi - lo)]] = 'O';
    }
    for (let placed = 0; placed < level;) {
      const k = next(count),
        i = leaves[k];
      leaves[k] = leaves[--count];
      if (symbols[i] === '.') {
        symbols[i] = 'T';
        placed++;
      }
    }

    const regions = Array(length).fill(-1),
      grid = Array(length);
    for (let i = 0; i < length; i++) {
      stack[i] = i;
      grid[i] = 1 - white[i];
    }
    for (let i = length - 1; i > 0; i--) {
      const j = next(i + 1);
      const temp = stack[i];
      stack[i] = stack[j];
      stack[j] = temp;
    }
    let id = 0;
    const cells = new Uint8Array(3);
    for (const i of stack) {
      if (regions[i] >= 0) continue;
      regions[i] = id;
      let target = level > 1 ? 2 + next(2) : 2;
      if (next(6) === 0) target = 1;
      cells[0] = i;
      for (let size = 1; size < target; size++) {
        let count = 0;
        for (let cell = 0; cell < size; cell++) {
          for (const j of adj[cells[cell]]) {
            if (regions[j] < 0 && grid[j] === grid[i]) choices[count++] = j;
          }
        }
        if (!count) break;
        cells[size] = choices[next(count)];
        regions[cells[size]] = id;
      }
      id++;
    }
    const matrix = (a) =>
      Array.from({ length: n }, (_, r) => a.slice(r * n, r * n + n));
    return {
      puzzle: {
        level,
        size: n,
        regions: matrix(regions),
        symbols: matrix(symbols),
      },
      solution: matrix(grid),
    };
  }
  return null;
}

// Swap a leaf for a corner of a solid block, then check the result again.
function repair(n, white, degree, paint) {
  for (let pass = 0; pass < 2; pass++) {
    for (let i = n + 1; i < n * n; i++) {
      if (
        i % n === 0 ||
        white[i] ||
        white[i - 1] ||
        white[i - n] ||
        white[i - n - 1]
      )
        continue;
      if (pass === 1) return false;
      let fixed = false;
      for (const corner of [i, i - 1, i - n, i - n - 1]) {
        if (degree[corner] === 2) {
          for (const j of neighbors[n][corner]) {
            if (white[j] && degree[j] === 1) {
              paint(j, 0);
              break;
            }
          }
        }
        if (degree[corner] === 1) {
          paint(corner, 1);
          fixed = true;
          break;
        }
      }
      if (!fixed) return false;
    }
  }
  return true;
}

export const initialMarks = (puzzle) => blank(puzzle.size);

function areasOf(puzzle) {
  const areas = [];
  for (let r = 0; r < puzzle.size; r++) {
    for (let c = 0; c < puzzle.size; c++) {
      const id = puzzle.regions[r][c];
      const area = (areas[id] ??= { cells: [], locked: false });
      area.cells.push(r * puzzle.size + c);
      if (puzzle.symbols[r][c] !== '.') area.locked = true;
    }
  }
  return areas;
}

// An unfinished draft may contain pencil marks, but each stroke changes a
// whole region. Reject split regions before restoring any part of the draft.
export function validMarks(puzzle, marks) {
  if (!square(marks, puzzle.size, DOT)) return false;
  const flat = marks.flat();
  return areasOf(puzzle).every(
    ({ cells, locked }) =>
      (!locked || flat[cells[0]] !== BLACK) &&
      cells.every((i) => flat[i] === flat[cells[0]]),
  );
}

// Flood every component. Non-tree edges identify the exact cycles, including
// large ones enclosing walls. The first BFS also provides the preview route.
function inspectGrid(grid, n, start) {
  const parent = new Int16Array(n * n).fill(-1);
  const depth = new Uint8Array(n * n);
  const loops = new Set(),
    detached = new Set(),
    blocks = new Set();
  let edges = 0,
    white = 0,
    components = 0;
  for (let i = 0; i < grid.length; i++) {
    if (
      i > n &&
      i % n &&
      grid[i] === grid[i - 1] &&
      grid[i] === grid[i - n] &&
      grid[i] === grid[i - n - 1]
    )
      blocks.add(i);
    if (grid[i] === BLACK) continue;
    white++;
    if (i >= n && grid[i - n] !== BLACK) edges++;
    if (i % n && grid[i - 1] !== BLACK) edges++;
  }
  for (let k = -1; k < grid.length; k++) {
    const root = k < 0 ? start : k;
    if (grid[root] === BLACK || parent[root] !== -1) continue;
    components++;
    parent[root] = root;
    const queue = [root];
    for (const i of queue) {
      if (components > 1) detached.add(i);
      for (const j of neighbors[n][i]) {
        if (grid[j] === BLACK) continue;
        if (parent[j] === -1) {
          parent[j] = i;
          depth[j] = depth[i] + 1;
          queue.push(j);
        } else if (i < j && parent[i] !== j && parent[j] !== i) {
          let a = i,
            b = j;
          while (a !== b) {
            if (depth[a] >= depth[b]) {
              loops.add(a);
              a = parent[a];
            } else {
              loops.add(b);
              b = parent[b];
            }
          }
          loops.add(a);
        }
      }
    }
  }
  return {
    blocks,
    loops,
    detached,
    parent,
    components,
    tree: components === 1 && edges === white - 1,
  };
}

export function analyze(puzzle, marks) {
  const n = puzzle.size,
    symbols = puzzle.symbols.flat();
  // Blank and pencilled white cells both submit as passages.
  const grid = marks.flat().map((v) => (v === BLACK ? BLACK : 0));
  const areas = areasOf(puzzle);
  const start = symbols.indexOf('S'),
    goal = symbols.indexOf('G');
  const { blocks, loops, detached, parent, components, tree } = inspectGrid(
    grid,
    n,
    start,
  );
  const blockCells = new Set();
  for (const i of blocks) {
    for (const j of [i, i - 1, i - n, i - n - 1]) blockCells.add(j);
  }
  const invalid = new Set([...loops, ...detached, ...blockCells]);
  for (const { cells, locked } of areas) {
    if (
      (locked && grid[cells[0]] === BLACK) ||
      cells.some((i) => grid[i] !== grid[cells[0]])
    )
      for (const i of cells) invalid.add(i);
  }
  const path = [];
  if (grid[start] !== BLACK && parent[goal] !== -1 && !detached.has(goal)) {
    for (let i = goal; i !== start; i = parent[i]) path.push(i);
    path.push(start);
    path.reverse();
  }
  const route = new Set(path),
    missed = new Set(),
    forbidden = new Set();
  let total = 0;
  for (let i = 0; i < symbols.length; i++) {
    if (symbols[i] === 'O') {
      total++;
      if (path.length && !route.has(i)) missed.add(i);
    }
    if (symbols[i] === 'T' && route.has(i)) forbidden.add(i);
  }
  for (const i of missed) invalid.add(i);
  for (const i of forbidden) invalid.add(i);
  return {
    areas,
    invalid,
    blockCells,
    blocks,
    loops,
    detached,
    disconnected: components > 1,
    path,
    route,
    missed,
    forbidden,
    total,
    satisfied: path.length ? total - missed.size : 0,
    solved: tree && path.length > 0 && !invalid.size,
  };
}

export function verify(puzzle, grid) {
  return (
    validPuzzle(puzzle) &&
    square(grid, puzzle.size, BLACK) &&
    analyze(puzzle, grid).solved
  );
}
function sessionShape(value, count) {
  return (
    !Array.isArray(value) &&
    Number.isSafeInteger(value?.session_id) &&
    value.session_id > 0 &&
    Object.keys(value).length === count
  );
}
export function validSession(session) {
  if (!sessionShape(session, 5) || !validPuzzle(session)) return false;
  const symbols = session.symbols.flat();
  const pearls = symbols.filter((v) => v === 'O').length;
  const triangles = symbols.filter((v) => v === 'T').length;
  return pearls === session.level + 1 && triangles === session.level;
}
export function validState(data) {
  return (
    Object.keys(data ?? {}).length === 1 &&
    (data.session === null || validSession(data.session))
  );
}
export function parseDraft(value) {
  if (!sessionShape(value, 2) || !Array.isArray(value.marks)) return null;
  const n = value.marks.length;
  return LEVELS.some((x) => x.size === n) && square(value.marks, n, DOT)
    ? { session_id: value.session_id, marks: value.marks }
    : null;
}
export function validReplay(payload) {
  if (!sessionShape(payload, 2) || !Array.isArray(payload.grid)) return false;
  const n = payload.grid.length;
  if (!LEVELS.some((x) => x.size === n) || !square(payload.grid, n, BLACK))
    return false;
  const { blocks, tree } = inspectGrid(payload.grid.flat(), n, 0);
  return tree && !blocks.size;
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
  return Number.isFinite(value) && value >= 0 && !Object.is(value, -0);
}

// These values feed both the sidebar and the result text. A partial response
// must not replace good data or consume a pending replay.
export function validSummary(data) {
  const rule = data?.rule;
  const progress = data?.progress;
  return (
    nonnegative(data?.balance) &&
    inRange(data.best_score, LEVELS.length) &&
    inRange(data.free_daily_limit, Number.MAX_SAFE_INTEGER) &&
    inRange(rule?.daily_rewards, Number.MAX_SAFE_INTEGER) &&
    inRange(rule.min_seconds_per_coin, Number.MAX_SAFE_INTEGER) &&
    Array.isArray(rule.tiers) &&
    rule.tiers.length > 0 &&
    rule.tiers.length <= LEVELS.length &&
    Array.from(rule.tiers).every(
      (tier, index, tiers) =>
        inRange(tier?.score, LEVELS.length) &&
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
    progressCounts.every((key) =>
      inRange(progress[key], Number.MAX_SAFE_INTEGER),
    ) &&
    progressCoins.every((key) => nonnegative(progress[key]))
  );
}

export function validInfo(data) {
  const turnstile = data?.play_turnstile;
  return (
    validSummary(data) &&
    Object.keys(data).length === 14 &&
    data.key === 'nurimaze' &&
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
    data.levels.length === LEVELS.length &&
    LEVELS.every(({ level, size }, i) => {
      const spec = data.levels[i];
      return (
        spec?.level === level &&
        spec.size === size &&
        Object.keys(spec).length === 2
      );
    })
  );
}

export function validReceipt(data, payload) {
  return (
    validSummary(data) &&
    Object.keys(data).length === 9 &&
    validReplay(payload) &&
    data.session_id === payload.session_id &&
    data.score ===
      LEVELS.find((level) => level.size === payload.grid.length).level &&
    data.best_score >= data.score &&
    nonnegative(data.reward) &&
    ['', 'time', 'daily', 'ip', 'total', 'speed'].includes(data.limited_by)
  );
}
