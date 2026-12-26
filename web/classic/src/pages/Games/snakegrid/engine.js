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
export const EMPTY = 0;
const directions = [
  [-1, 0],
  [1, 0],
  [0, -1],
  [0, 1],
];

export const blank = (n) => Array.from({ length: n }, () => Array(n).fill(0));

function integer(value, max = Number.MAX_SAFE_INTEGER) {
  return (
    Number.isSafeInteger(value) &&
    !Object.is(value, -0) &&
    value >= 0 &&
    value <= max
  );
}

function point(value, n) {
  return (
    value !== null &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    Object.keys(value).length === 2 &&
    integer(value.row, n - 1) &&
    integer(value.col, n - 1)
  );
}

function square(grid, n, max = DOT) {
  return (
    Array.isArray(grid) &&
    grid.length === n &&
    Array.from(grid).every(
      (row) =>
        Array.isArray(row) &&
        row.length === n &&
        Array.from(row).every((value) => integer(value, max)),
    )
  );
}

function obstacleSet(puzzle) {
  const points = [
    ...(Array.isArray(puzzle?.obstacles) ? puzzle.obstacles : []),
    ...(Array.isArray(puzzle?.blocked) ? puzzle.blocked : []),
  ];
  return new Set(points.map(({ row, col }) => row * puzzle.size + col));
}

export function validPuzzle(puzzle) {
  const n = puzzle?.size;
  if (
    !puzzle ||
    !integer(puzzle.level, LEVELS.length) ||
    LEVELS[puzzle.level - 1]?.size !== n ||
    !integer(n, 10) ||
    !Array.isArray(puzzle.row_clues) ||
    !Array.isArray(puzzle.col_clues) ||
    puzzle.row_clues.length !== n ||
    puzzle.col_clues.length !== n ||
    !Array.from(puzzle.row_clues).every((value) => integer(value, n)) ||
    !Array.from(puzzle.col_clues).every((value) => integer(value, n)) ||
    !point(puzzle.head, n) ||
    !point(puzzle.tail, n) ||
    (puzzle.head.row === puzzle.tail.row && puzzle.head.col === puzzle.tail.col)
  )
    return false;
  if (
    (puzzle.obstacles !== undefined && !Array.isArray(puzzle.obstacles)) ||
    (puzzle.blocked !== undefined && !Array.isArray(puzzle.blocked))
  )
    return false;
  if (
    (puzzle.obstacles?.length ?? 0) + (puzzle.blocked?.length ?? 0) >
    n * n - 2
  )
    return false;
  const obstacles = [...(puzzle.obstacles || []), ...(puzzle.blocked || [])];
  if (!obstacles.every((value) => point(value, n))) return false;
  const seen = new Set();
  for (const value of obstacles) {
    const index = value.row * n + value.col;
    if (
      seen.has(index) ||
      index === puzzle.head.row * n + puzzle.head.col ||
      index === puzzle.tail.row * n + puzzle.tail.col
    )
      return false;
    seen.add(index);
  }
  const rows = puzzle.row_clues.reduce((sum, value) => sum + value, 0);
  const cols = puzzle.col_clues.reduce((sum, value) => sum + value, 0);
  return rows === cols && rows >= 2 && rows <= n * n - seen.size;
}

export function initialMarks(puzzle) {
  const marks = blank(puzzle.size);
  for (const { row, col } of [puzzle.head, puzzle.tail])
    marks[row][col] = BLACK;
  return marks;
}

export function validMarks(puzzle, marks) {
  if (!validPuzzle(puzzle) || !square(marks, puzzle.size)) return false;
  for (const index of obstacleSet(puzzle))
    if (marks[Math.floor(index / puzzle.size)][index % puzzle.size] !== EMPTY)
      return false;
  return true;
}

function drawFactory(seed) {
  return (limit) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor((seed * limit) / 0x100000000);
  };
}

function shuffle(values, draw) {
  for (let i = values.length - 1; i > 0; i--) {
    const j = draw(i + 1);
    [values[i], values[j]] = [values[j], values[i]];
  }
}

function otherOrthogonalNeighbor(occupied, n, r, c, current) {
  return directions.some(([dr, dc]) => {
    const rr = r + dr;
    const cc = c + dc;
    return (
      rr >= 0 &&
      rr < n &&
      cc >= 0 &&
      cc < n &&
      occupied[rr * n + cc] &&
      rr * n + cc !== current
    );
  });
}

function checkerboardTouch(occupied, n, r, c) {
  for (let rr = Math.max(0, r - 1); rr <= Math.min(n - 2, r); rr++) {
    for (let cc = Math.max(0, c - 1); cc <= Math.min(n - 2, c); cc++) {
      const a = occupied[rr * n + cc];
      const b = occupied[rr * n + cc + 1];
      const c1 = occupied[(rr + 1) * n + cc];
      const d = occupied[(rr + 1) * n + cc + 1];
      if ((a && d && !b && !c1) || (b && c1 && !a && !d)) return true;
    }
  }
  return false;
}

// This mirrors pkg/snakegrid/generate.go byte for byte at the algorithmic
// level. It is useful for an offline puzzle preview and for cross-language
// golden tests, while the server remains authoritative for submissions.
export function generate(level, seed) {
  if (!integer(level, LEVELS.length) || level < 1 || !integer(seed, 0xffffffff))
    return null;
  const n = LEVELS[level - 1].size;
  const low = Math.ceil((n * n * 35) / 100);
  const high = Math.floor((n * n * 55) / 100);
  const draw = drawFactory(seed);
  let best = [];
  let bestBends = -1;
  for (let restart = 0; restart < 1024; restart++) {
    const target = low + draw(high - low + 1);
    const head = draw(n * n);
    const path = [head];
    const occupied = new Uint8Array(n * n);
    occupied[head] = 1;
    const taken = [];
    while (path.length < target) {
      const current = path[path.length - 1];
      const r = Math.floor(current / n);
      const c = current % n;
      const candidates = [];
      directions.forEach(([dr, dc], direction) => {
        const rr = r + dr;
        const cc = c + dc;
        if (rr < 0 || rr >= n || cc < 0 || cc >= n) return;
        const next = rr * n + cc;
        if (
          occupied[next] ||
          otherOrthogonalNeighbor(occupied, n, rr, cc, current)
        )
          return;
        occupied[next] = 1;
        if (!checkerboardTouch(occupied, n, rr, cc)) candidates.push(direction);
        occupied[next] = 0;
      });
      if (!candidates.length) break;
      shuffle(candidates, draw);
      const direction = candidates[0];
      const rr = r + directions[direction][0];
      const cc = c + directions[direction][1];
      const next = rr * n + cc;
      occupied[next] = 1;
      path.push(next);
      taken.push(direction);
    }
    let bends = 0;
    for (let i = 1; i < taken.length; i++)
      if (taken[i] !== taken[i - 1]) bends++;
    if (
      path.length > best.length ||
      (path.length === best.length && bends > bestBends)
    ) {
      best = path.slice();
      bestBends = bends;
    }
    if (path.length >= low && bends >= n - 1) return pathPuzzle(level, n, path);
  }
  return best.length >= 2 ? pathPuzzle(level, n, best) : null;
}

function pathPuzzle(level, n, path) {
  const rowClues = Array(n).fill(0);
  const colClues = Array(n).fill(0);
  const solution = blank(n);
  path.forEach((cell) => {
    const r = Math.floor(cell / n);
    const c = cell % n;
    solution[r][c] = 1;
    rowClues[r]++;
    colClues[c]++;
  });
  return {
    puzzle: {
      level,
      size: n,
      row_clues: rowClues,
      col_clues: colClues,
      head: { row: Math.floor(path[0] / n), col: path[0] % n },
      tail: { row: Math.floor(path.at(-1) / n), col: path.at(-1) % n },
      obstacles: [],
    },
    solution,
  };
}

export function analyze(puzzle, marks) {
  if (!validMarks(puzzle, marks))
    return {
      solved: false,
      violations: new Set(),
      reasons: new Set(),
      rowStatus: [],
      colStatus: [],
    };
  const n = puzzle.size;
  const grid = marks.map((row) =>
    row.map((value) => (value === BLACK ? 1 : 0)),
  );
  const violations = new Set();
  const reasons = new Set();
  const degrees = blank(n);
  const head = puzzle.head.row * n + puzzle.head.col;
  const tail = puzzle.tail.row * n + puzzle.tail.col;
  const cells = [];
  for (let r = 0; r < n; r++)
    for (let c = 0; c < n; c++) {
      if (!grid[r][c]) continue;
      const index = r * n + c;
      cells.push(index);
      degrees[r][c] = directions.reduce(
        (sum, [dr, dc]) => sum + (grid[r + dr]?.[c + dc] || 0),
        0,
      );
      if (degrees[r][c] > (index === head || index === tail ? 1 : 2)) {
        reasons.add('branch');
        violations.add(index);
      }
    }
  // Only highlight occupied corners. A three-cell L is a normal bend.
  for (let r = 1; r < n; r++)
    for (let c = 1; c < n; c++) {
      const a = grid[r - 1][c - 1],
        b = grid[r - 1][c];
      const left = grid[r][c - 1],
        d = grid[r][c];
      if (a && d && b === left) {
        reasons.add(b ? 'overlap' : 'diagonal');
        violations.add((r - 1) * n + c - 1);
        violations.add(r * n + c);
      }
      if (b && left && a === d) {
        reasons.add(a ? 'overlap' : 'diagonal');
        violations.add((r - 1) * n + c);
        violations.add(r * n + c - 1);
      }
    }
  const black = cells.length;
  const total = puzzle.row_clues.reduce((sum, value) => sum + value, 0);
  const full = black >= total;
  // Both ends may grow independently. Don't paint an unfinished line red
  // just because it has not reached its target yet.
  const seen = new Set();
  for (const start of cells) {
    if (seen.has(start)) continue;
    const component = [start];
    seen.add(start);
    for (const cell of component) {
      const r = Math.floor(cell / n),
        c = cell % n;
      for (const [dr, dc] of directions) {
        const next = (r + dr) * n + c + dc;
        if (!grid[r + dr]?.[c + dc] || seen.has(next)) continue;
        seen.add(next);
        component.push(next);
      }
    }
    const hasHead = component.includes(head);
    const hasTail = component.includes(tail);
    if ((!hasHead && !hasTail) || (full && hasHead !== hasTail)) {
      reasons.add('isolated');
      for (const cell of component) violations.add(cell);
    }
  }
  for (const { row, col } of [puzzle.head, puzzle.tail])
    if (!grid[row][col]) violations.add(row * n + col);
  const rowStatus = puzzle.row_clues.map((target, r) => {
    const value = grid[r].reduce((sum, cell) => sum + cell, 0);
    return value === target ? 'met' : value > target ? 'over' : 'under';
  });
  const colStatus = puzzle.col_clues.map((target, c) => {
    const value = grid.reduce((sum, row) => sum + row[c], 0);
    return value === target ? 'met' : value > target ? 'over' : 'under';
  });
  if (rowStatus.includes('over') || colStatus.includes('over'))
    reasons.add('over');
  for (const index of cells) {
    const r = Math.floor(index / n),
      c = index % n;
    if (
      rowStatus[r] === 'over' ||
      colStatus[c] === 'over' ||
      (full && degrees[r][c] !== (index === head || index === tail ? 1 : 2))
    )
      violations.add(index);
  }
  const solved = verify(puzzle, grid);
  return {
    solved,
    violations,
    reasons,
    degrees,
    rowStatus,
    colStatus,
    black,
    total,
  };
}

// The degree rule leaves one open chain and possibly disjoint cycles.
// Walk the chain and require it to exhaust all occupied cells. Replays
// carry no clues, so infer their ends from the two degree-one cells.
function singleChain(grid, puzzle) {
  const n = grid.length;
  const edges = new Map();
  const ends = [];
  for (let r = 0; r < n; r++)
    for (let c = 0; c < n; c++) {
      if (r && c) {
        const a = grid[r - 1][c - 1],
          b = grid[r - 1][c];
        const left = grid[r][c - 1],
          d = grid[r][c];
        if ((a && d && b === left) || (b && left && a === d)) return false;
      }
      if (!grid[r][c]) continue;
      const index = r * n + c;
      const neighbors = [];
      for (const [dr, dc] of directions)
        if (grid[r + dr]?.[c + dc]) neighbors.push((r + dr) * n + c + dc);
      if (neighbors.length === 1) ends.push(index);
      else if (neighbors.length !== 2) return false;
      edges.set(index, neighbors);
    }
  if (ends.length !== 2) return false;
  if (puzzle) {
    for (const { row, col } of [puzzle.head, puzzle.tail])
      if (!ends.includes(row * n + col)) return false;
  }
  let cell = ends[0];
  while (edges.has(cell)) {
    const neighbors = edges.get(cell);
    edges.delete(cell);
    cell = neighbors.find((next) => edges.has(next));
  }
  return edges.size === 0;
}

export function verify(puzzle, grid) {
  if (!validPuzzle(puzzle) || !square(grid, puzzle.size, BLACK)) return false;
  const n = puzzle.size;
  for (const index of obstacleSet(puzzle))
    if (grid[Math.floor(index / n)][index % n]) return false;
  for (let r = 0; r < n; r++)
    if (grid[r].reduce((sum, v) => sum + v, 0) !== puzzle.row_clues[r])
      return false;
  for (let c = 0; c < n; c++)
    if (grid.reduce((sum, row) => sum + row[c], 0) !== puzzle.col_clues[c])
      return false;
  return singleChain(grid, puzzle);
}

function sessionShape(value, count) {
  return (
    !Array.isArray(value) &&
    value &&
    Number.isSafeInteger(value.session_id) &&
    value.session_id > 0 &&
    Object.keys(value).length === count
  );
}

export function validSession(session) {
  return (
    sessionShape(session, 8) &&
    Array.isArray(session.obstacles) &&
    validPuzzle(session)
  );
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
  return LEVELS.some((spec) => spec.size === n) && square(value.marks, n, DOT)
    ? { session_id: value.session_id, marks: value.marks }
    : null;
}

export function validReplay(payload) {
  if (!sessionShape(payload, 2) || !Array.isArray(payload.grid)) return false;
  const n = payload.grid.length;
  return (
    LEVELS.some((spec) => spec.size === n) &&
    square(payload.grid, n, BLACK) &&
    singleChain(payload.grid)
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
  return Number.isFinite(value) && value >= 0 && !Object.is(value, -0);
}

// These values feed both the sidebar and the result text. A partial response
// must not replace good data or consume a pending replay.
export function validSummary(data) {
  const rule = data?.rule;
  const progress = data?.progress;
  return (
    nonnegative(data?.balance) &&
    integer(data.best_score, LEVELS.length) &&
    integer(data.free_daily_limit, Number.MAX_SAFE_INTEGER) &&
    integer(rule?.daily_rewards, Number.MAX_SAFE_INTEGER) &&
    integer(rule.min_seconds_per_coin, Number.MAX_SAFE_INTEGER) &&
    Array.isArray(rule.tiers) &&
    rule.tiers.length > 0 &&
    rule.tiers.length <= LEVELS.length &&
    Array.from(rule.tiers).every(
      (tier, index, tiers) =>
        integer(tier?.score, LEVELS.length) &&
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
      integer(progress[key], Number.MAX_SAFE_INTEGER),
    ) &&
    progressCoins.every((key) => nonnegative(progress[key]))
  );
}

export function validInfo(data) {
  const turnstile = data?.play_turnstile;
  return (
    validSummary(data) &&
    Object.keys(data).length === 14 &&
    data.key === 'snakegrid' &&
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
