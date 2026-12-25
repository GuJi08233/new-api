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

export const LEVELS = [5, 7, 9].map((size, i) => ({ level: i + 1, size }));

export function blank(size) {
  return Array.from({ length: size }, () => Array(size).fill(0));
}

const vertex = (size, row, col) => row * (size + 1) + col;

function find(parent, value) {
  let root = value;
  while (parent[root] !== root) root = parent[root];
  while (parent[value] !== value) {
    const next = parent[value];
    parent[value] = root;
    value = next;
  }
  return root;
}

function join(parent, rank, a, b) {
  a = find(parent, a);
  b = find(parent, b);
  if (a === b) return false;
  if (rank[a] < rank[b]) [a, b] = [b, a];
  parent[b] = a;
  if (rank[a] === rank[b]) rank[a]++;
  return true;
}

function edge(size, row, col, value) {
  return value === 1
    ? [vertex(size, row + 1, col), vertex(size, row, col + 1)]
    : [vertex(size, row, col), vertex(size, row + 1, col + 1)];
}

function permutation(n, pick) {
  const order = [];
  for (let i = 0; i < n; i++) {
    const j = pick(i + 1);
    order[i] = order[j];
    order[j] = i;
  }
  return order;
}

function chooseClues(level, degrees, pick) {
  const n = degrees.length;
  const target = [18, 25, 34][level - 1];
  const selected = new Uint8Array(n * n);
  let selectedCount = 0;
  const add = (index) => {
    if (!selected[index] && selectedCount < target) {
      selected[index] = 1;
      selectedCount++;
    }
  };
  [
    0,
    n - 1,
    n * (n - 1),
    n * n - 1,
    Math.floor(n / 2) * n + Math.floor(n / 2),
  ].forEach(add);
  permutation(n, pick).forEach((row) => add(row * n + pick(n)));
  permutation(n, pick).forEach((col) => add(pick(n) * n + col));
  permutation(n * n, pick).forEach(add);
  return degrees.map((row, r) =>
    row.map((value, c) => (selected[r * n + c] ? value : -1)),
  );
}

// Mirrors pkg/slant. The generator has no search budget and consumes the same
// 32-bit LCG draws as Go, including clue shuffles.
export function generate(level, seed) {
  if (!Number.isInteger(level)) return null;
  const spec = LEVELS[level - 1];
  if (
    !spec ||
    !Number.isInteger(seed) ||
    Object.is(seed, -0) ||
    seed < 0 ||
    seed > 0xffffffff
  )
    return null;
  const { size } = spec;
  const pick = (limit) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor((seed * limit) / 0x100000000);
  };
  const parent = Array.from({ length: (size + 1) * (size + 1) }, (_, i) => i);
  const rank = new Uint8Array(parent.length);
  const solution = Array.from({ length: size }, () => Array(size).fill(0));
  let slashes = 0;
  for (let row = 0; row < size; row++) {
    for (let col = 0; col < size; col++) {
      const slash = edge(size, row, col, 1);
      const slashOk = find(parent, slash[0]) !== find(parent, slash[1]);
      const value = slashOk && pick(2) === 0 ? 1 : 2;
      if (value === 1) slashes++;
      const chosen = edge(size, row, col, value);
      join(parent, rank, chosen[0], chosen[1]);
      solution[row][col] = value;
    }
  }
  if (slashes === 0 || slashes === size * size)
    solution[size - 1][size - 1] = 3 - solution[size - 1][size - 1];
  const degrees = Array.from({ length: size + 1 }, () =>
    Array(size + 1).fill(0),
  );
  solution.forEach((row, r) =>
    row.forEach((value, c) => {
      const [a, b] = edge(size, r, c, value);
      degrees[Math.floor(a / (size + 1))][a % (size + 1)]++;
      degrees[Math.floor(b / (size + 1))][b % (size + 1)]++;
    }),
  );
  return {
    puzzle: { level, size, clues: chooseClues(level, degrees, pick) },
    solution,
  };
}

function inRange(value, max) {
  return (
    Number.isInteger(value) &&
    !Object.is(value, -0) &&
    value >= 0 &&
    value <= max
  );
}

export function validPuzzle(puzzle) {
  if (!Number.isInteger(puzzle?.level)) return false;
  const spec = LEVELS[puzzle.level - 1];
  if (!spec || puzzle.size !== spec.size || !Array.isArray(puzzle.clues))
    return false;
  const n = spec.size;
  if (puzzle.clues.length !== n + 1) return false;
  let visible = false;
  for (const [r, row] of puzzle.clues.entries()) {
    if (!Array.isArray(row) || row.length !== n + 1) return false;
    for (const [c, value] of row.entries()) {
      if (value === -1) continue;
      const max = (r === 0 || r === n ? 1 : 2) * (c === 0 || c === n ? 1 : 2);
      if (!inRange(value, max)) return false;
      visible = true;
    }
  }
  return visible;
}

export function validGrid(grid, size, full = false) {
  if (
    !Array.isArray(grid) ||
    !Number.isInteger(size) ||
    size <= 0 ||
    grid.length !== size
  )
    return false;
  for (const row of grid) {
    if (!Array.isArray(row) || row.length !== size) return false;
    for (const value of row)
      if (!inRange(value, 2) || (full && value === 0)) return false;
  }
  return true;
}

function pathEdges(adjacency, from, to) {
  const previous = new Map([[from, null]]);
  const queue = [from];
  for (let head = 0; head < queue.length; head++) {
    const vertexId = queue[head];
    if (vertexId === to) break;
    for (const [next, edgeId] of adjacency[vertexId] ?? []) {
      if (previous.has(next)) continue;
      previous.set(next, [vertexId, edgeId]);
      queue.push(next);
    }
  }
  if (!previous.has(to)) return [];
  const result = [];
  for (let current = to; current !== from;) {
    const [prior, edgeId] = previous.get(current);
    result.push(edgeId);
    current = prior;
  }
  return result;
}

// analyze is deliberately independent of the server witness. cycleEdges is
// the complete set of segments in every cycle currently visible to the player.
export function analyze(puzzle, grid) {
  if (!validPuzzle(puzzle) || !validGrid(grid, puzzle.size))
    return { solved: false };
  const size = puzzle.size;
  const totalVertices = (size + 1) * (size + 1);
  const parent = Array.from({ length: totalVertices }, (_, i) => i);
  const rank = new Uint8Array(totalVertices);
  const adjacency = Array.from({ length: totalVertices }, () => []);
  const cycleEdges = new Set();
  const counts = Array.from({ length: size + 1 }, () =>
    Array(size + 1).fill(0),
  );
  const unknown = Array.from({ length: size + 1 }, () =>
    Array(size + 1).fill(0),
  );
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      const value = grid[r][c];
      if (value === 0) {
        for (const candidate of [1, 2]) {
          const [a, b] = edge(size, r, c, candidate);
          unknown[Math.floor(a / (size + 1))][a % (size + 1)]++;
          unknown[Math.floor(b / (size + 1))][b % (size + 1)]++;
        }
        continue;
      }
      const [a, b] = edge(size, r, c, value);
      const edgeId = r * size + c;
      if (!join(parent, rank, a, b)) {
        cycleEdges.add(edgeId);
        pathEdges(adjacency, a, b).forEach((id) => cycleEdges.add(id));
      } else {
        // Keep a spanning forest. Each rejected edge has one unique
        // tree path, and their union marks every edge on any cycle.
        adjacency[a].push([b, edgeId]);
        adjacency[b].push([a, edgeId]);
      }
      counts[Math.floor(a / (size + 1))][a % (size + 1)]++;
      counts[Math.floor(b / (size + 1))][b % (size + 1)]++;
    }
  }
  const clueStates = Array.from({ length: size + 1 }, () =>
    Array(size + 1).fill('hidden'),
  );
  let cluesMet = true;
  for (let r = 0; r <= size; r++) {
    for (let c = 0; c <= size; c++) {
      const clue = puzzle.clues[r][c];
      if (clue < 0) continue;
      const value = counts[r][c];
      const impossible = value > clue || value + unknown[r][c] < clue;
      clueStates[r][c] = impossible
        ? 'warning'
        : value === clue
          ? 'met'
          : 'open';
      cluesMet = cluesMet && value === clue;
    }
  }
  const complete = grid.every((row) => row.every((value) => value !== 0));
  return {
    counts,
    clueStates,
    cycleEdges,
    cycle: cycleEdges.size > 0,
    solved: complete && cycleEdges.size === 0 && cluesMet,
  };
}

export function verify(puzzle, grid) {
  return analyze(puzzle, grid).solved;
}

export function edit(grid, row, col, reverse = false) {
  if (
    !validGrid(grid, grid?.length) ||
    !inRange(row, grid.length - 1) ||
    !inRange(col, grid.length - 1)
  )
    return grid;
  const next = grid.slice();
  next[row] = grid[row].slice();
  next[row][col] = (grid[row][col] + (reverse ? 2 : 1)) % 3;
  return next;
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
  return sessionShape(session, 4) && validPuzzle(session);
}

export function parseDraft(value) {
  if (!sessionShape(value, 2) || !Array.isArray(value.marks)) return null;
  const size = value.marks.length;
  return LEVELS.some((spec) => spec.size === size) &&
    validGrid(value.marks, size)
    ? { session_id: value.session_id, marks: value.marks }
    : null;
}

export function validReplay(payload) {
  if (!sessionShape(payload, 2) || !Array.isArray(payload.grid)) return false;
  const size = payload.grid.length;
  if (
    !LEVELS.some((spec) => spec.size === size) ||
    !validGrid(payload.grid, size, true)
  )
    return false;
  const parent = Array.from({ length: (size + 1) ** 2 }, (_, i) => i);
  const rank = new Uint8Array(parent.length);
  return payload.grid.every((row, r) =>
    row.every((value, c) => join(parent, rank, ...edge(size, r, c, value))),
  );
}

const progressFields = [
  'plays_today',
  'rewards_today',
  'ip_rewards_today',
  'earned_today',
  'free_earned_today',
  'ip_free_earned_today',
  'seconds_today',
  'pending_reward',
];

function nonnegative(value) {
  return Number.isFinite(value) && value >= 0;
}

// These values feed both the sidebar and the result text. A partial response
// must not replace good data or consume a pending replay.
export function validSummary(data) {
  const rule = data?.rule;
  const progress = data?.progress;
  return (
    nonnegative(data?.balance) &&
    inRange(data.best_score, LEVELS.length) &&
    nonnegative(data.free_daily_limit) &&
    nonnegative(rule?.daily_rewards) &&
    nonnegative(rule.min_seconds_per_coin) &&
    Array.isArray(rule.tiers) &&
    rule.tiers.every(
      (tier) =>
        inRange(tier?.score, LEVELS.length) &&
        tier.score > 0 &&
        Object.keys(tier).length === 2 &&
        nonnegative(tier.coins),
    ) &&
    Object.keys(rule).length === 3 &&
    Object.keys(progress ?? {}).length === progressFields.length &&
    progressFields.every((key) => nonnegative(progress?.[key]))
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
    nonnegative(data.reward) &&
    ['', 'time', 'daily', 'ip', 'total', 'speed'].includes(data.limited_by)
  );
}
