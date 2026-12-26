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

export const LEVELS = [5, 6, 7].map((size, index) => ({
  level: index + 1,
  size,
}));

export function blank(size) {
  return Array.from({ length: size }, () => Array(size).fill(0));
}

function isSafeInteger(value) {
  return Number.isSafeInteger(value) && !Object.is(value, -0);
}

function validSeed(seed) {
  return isSafeInteger(seed) && seed >= 0 && seed <= 0xffffffff;
}

function transform(size, row, col, mode) {
  const last = size - 1;
  switch (mode) {
    case 0:
      return [row, col];
    case 1:
      return [col, last - row];
    case 2:
      return [last - row, last - col];
    case 3:
      return [last - col, row];
    case 4:
      return [row, last - col];
    case 5:
      return [last - row, col];
    case 6:
      return [col, row];
    default:
      return [last - col, last - row];
  }
}

function permutation(size, pick) {
  const order = [];
  for (let index = 0; index < size; index++) {
    const position = pick(index + 1);
    order[index] = order[position];
    order[position] = index;
  }
  return order;
}

function chooseClues(level, size, grid, pick) {
  const target = [12, 15, 18][level - 1];
  const selected = new Uint8Array(size * size);
  let start = 0;
  let finish = 0;
  grid.forEach((row, r) =>
    row.forEach((value, c) => {
      if (value === 1) start = r * size + c;
      if (value === size * size) finish = r * size + c;
    }),
  );
  selected[start] = 1;
  selected[finish] = 1;
  let count = start === finish ? 1 : 2;
  for (const index of permutation(size * size, pick)) {
    if (count >= target) break;
    if (!selected[index]) {
      selected[index] = 1;
      count++;
    }
  }
  return grid.map((row, r) =>
    row.map((value, c) => (selected[r * size + c] ? value : 0)),
  );
}

// The LCG and the walk order mirror pkg/hidato exactly.
export function generate(level, seed) {
  if (!isSafeInteger(level) || !validSeed(seed)) return null;
  const spec = LEVELS[level - 1];
  if (!spec) return null;
  let state = seed >>> 0;
  const pick = (limit) => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return Math.floor((state * limit) / 0x100000000);
  };
  const { size } = spec;
  const grid = blank(size);
  const mode = pick(8);
  const reverse = pick(2) === 1;
  const path = [];
  for (let index = 0; index < size * size; index++) {
    const row = Math.floor(index / size);
    let col = index % size;
    if (row % 2 === 1) col = size - 1 - col;
    path.push([row, col]);
  }
  // A two-opt swap at a row turn changes A-B-C-D into A-C-B-D. Every new
  // edge remains a king move, and the mandatory pivot keeps the path varied.
  const pivot = pick(size - 1);
  for (let row = 0; row < size - 1; row++) {
    if (row === pivot || pick(2) === 1) {
      const left = row * size + size - 1;
      [path[left], path[left + 1]] = [path[left + 1], path[left]];
    }
  }
  for (let index = 0; index < size * size; index++) {
    const [r, c] = transform(size, path[index][0], path[index][1], mode);
    grid[r][c] = reverse ? size * size - index : index + 1;
  }
  return {
    puzzle: { level, size, clues: chooseClues(level, size, grid, pick) },
    solution: grid,
  };
}

export function validPuzzle(puzzle) {
  if (!puzzle || !isSafeInteger(puzzle.level)) return false;
  const spec = LEVELS[puzzle.level - 1];
  if (
    !spec ||
    puzzle.size !== spec.size ||
    !Array.isArray(puzzle.clues) ||
    puzzle.clues.length !== spec.size
  )
    return false;
  const total = spec.size * spec.size;
  const seen = new Uint8Array(total + 1);
  for (const row of puzzle.clues) {
    if (!Array.isArray(row) || row.length !== spec.size) return false;
    for (const value of row) {
      if (!isSafeInteger(value) || value < 0 || value > total) return false;
      if (value && seen[value]) return false;
      if (value) seen[value] = 1;
    }
  }
  return seen[1] === 1 && seen[total] === 1;
}

export function validGrid(grid, size, full = false) {
  if (
    !Array.isArray(grid) ||
    !LEVELS.some((level) => level.size === size) ||
    grid.length !== size
  )
    return false;
  const total = size * size;
  for (const row of grid) {
    if (!Array.isArray(row) || row.length !== size) return false;
    for (const value of row) {
      if (
        !isSafeInteger(value) ||
        value < 0 ||
        value > total ||
        (full && value === 0)
      )
        return false;
    }
  }
  return true;
}

export function verify(puzzle, grid) {
  return validPuzzle(puzzle) && validPath(grid, puzzle.size, puzzle.clues);
}

// Replays only contain a grid. The server separately checks the session clues.
function validPath(grid, size, clues) {
  if (!validGrid(grid, size, true)) return false;
  const total = size * size;
  const positions = Array(total + 1).fill(-1);
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      const value = grid[r][c];
      if (positions[value] !== -1) return false;
      positions[value] = r * size + c;
      const clue = clues?.[r][c];
      if (clue && clue !== value) return false;
    }
  }
  for (let value = 1; value < total; value++) {
    const a = positions[value];
    const b = positions[value + 1];
    const ar = Math.floor(a / size);
    const ac = a % size;
    const br = Math.floor(b / size);
    const bc = b % size;
    if (
      Math.abs(ar - br) > 1 ||
      Math.abs(ac - bc) > 1 ||
      (ar === br && ac === bc)
    )
      return false;
  }
  return true;
}

export function analyze(puzzle, grid) {
  if (!validPuzzle(puzzle) || !validGrid(grid, puzzle.size))
    return {
      solved: false,
      duplicate: new Set(),
      broken: new Set(),
      filled: 0,
    };
  const total = puzzle.size * puzzle.size;
  const positions = Array(total + 1).fill(null);
  const duplicate = new Set();
  let filled = 0;
  grid.forEach((row, r) =>
    row.forEach((value, c) => {
      if (!value) return;
      filled++;
      if (positions[value]) {
        duplicate.add(r * puzzle.size + c);
        duplicate.add(positions[value].index);
      } else positions[value] = { row: r, col: c, index: r * puzzle.size + c };
    }),
  );
  const broken = new Set();
  for (let value = 1; value < total; value++) {
    const a = positions[value];
    const b = positions[value + 1];
    if (!a || !b) continue;
    if (Math.abs(a.row - b.row) > 1 || Math.abs(a.col - b.col) > 1) {
      broken.add(a.index);
      broken.add(b.index);
    }
  }
  return { solved: verify(puzzle, grid), duplicate, broken, filled };
}

export function edit(grid, row, col, value) {
  const next = grid.map((line) => line.slice());
  next[row][col] = value;
  return next;
}

function hasSessionId(value, fieldCount) {
  return (
    Number.isSafeInteger(value?.session_id) &&
    value.session_id > 0 &&
    !Array.isArray(value) &&
    Object.keys(value).length === fieldCount
  );
}

export function validSession(session) {
  return hasSessionId(session, 4) && validPuzzle(session);
}

export function validReplay(replay) {
  return hasSessionId(replay, 2) && validPath(replay.grid, replay.grid?.length);
}

export function parseDraft(value) {
  if (!hasSessionId(value, 2) || !validGrid(value.marks, value.marks?.length))
    return null;
  return { session_id: value.session_id, marks: value.marks };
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

function nonnegativeInt(value) {
  return isSafeInteger(value) && value >= 0;
}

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
    nonnegativeInt(data.best_score) &&
    data.best_score <= LEVELS.length &&
    nonnegativeInt(data.free_daily_limit) &&
    nonnegativeInt(rule?.daily_rewards) &&
    nonnegativeInt(rule.min_seconds_per_coin) &&
    Array.isArray(rule.tiers) &&
    rule.tiers.length > 0 &&
    rule.tiers.length <= LEVELS.length &&
    rule.tiers.every(
      (tier, index) =>
        isSafeInteger(tier?.score) &&
        tier.score <= LEVELS.length &&
        tier.score > 0 &&
        Object.keys(tier).length === 2 &&
        nonnegative(tier.coins) &&
        tier.coins > 0 &&
        (index === 0 ||
          (tier.score > rule.tiers[index - 1].score &&
            tier.coins >= rule.tiers[index - 1].coins)),
    ) &&
    Object.keys(rule).length === 3 &&
    Object.keys(progress ?? {}).length === progressFields.length &&
    progressFields.every((key) => nonnegative(progress?.[key])) &&
    nonnegativeInt(progress.plays_today) &&
    nonnegativeInt(progress.rewards_today) &&
    nonnegativeInt(progress.ip_rewards_today) &&
    nonnegativeInt(progress.seconds_today)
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
