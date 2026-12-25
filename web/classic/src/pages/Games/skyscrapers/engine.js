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

export const SIZES = [4, 5, 6];

function line(grid, n, index, vertical, reverse) {
  return Array.from({ length: n }, (_, i) => {
    const at = reverse ? n - 1 - i : i;
    return grid[vertical ? at * n + index : index * n + at];
  });
}

function visible(lineValues) {
  let highest = 0;
  let count = 0;
  for (const height of lineValues) {
    if (height > highest) {
      highest = height;
      count++;
    }
  }
  return count;
}

function permutation(next, n) {
  const order = [];
  for (let i = 0; i < n; i++) {
    const j = next(i + 1);
    order[i] = order[j];
    order[j] = i;
  }
  return order;
}

function fullClues(grid, n) {
  return {
    top: Array.from({ length: n }, (_, i) =>
      visible(line(grid, n, i, true, false)),
    ),
    bottom: Array.from({ length: n }, (_, i) =>
      visible(line(grid, n, i, true, true)),
    ),
    left: Array.from({ length: n }, (_, i) =>
      visible(line(grid, n, i, false, false)),
    ),
    right: Array.from({ length: n }, (_, i) =>
      visible(line(grid, n, i, false, true)),
    ),
  };
}

export function generate(level, seed) {
  if (
    !Number.isInteger(level) ||
    level < 1 ||
    level > SIZES.length ||
    !Number.isInteger(seed) ||
    seed < 0 ||
    seed > 0xffffffff
  )
    return null;
  const n = SIZES[level - 1];
  const next = (limit) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor((seed * limit) / 0x100000000);
  };
  const rows = permutation(next, n);
  const cols = permutation(next, n);
  const digits = permutation(next, n);
  const solution = Array.from(
    { length: n * n },
    (_, i) => 1 + digits[(rows[Math.floor(i / n)] + cols[i % n]) % n],
  );
  const all = fullClues(solution, n);
  const puzzle = {
    level,
    size: n,
    top: Array(n).fill(0),
    bottom: Array(n).fill(0),
    left: Array(n).fill(0),
    right: Array(n).fill(0),
    givens: Array(n * n).fill(0),
  };
  const visibleCount = [3, 3, 2][level - 1];
  for (const side of ['top', 'bottom', 'left', 'right']) {
    for (const index of permutation(next, n).slice(0, visibleCount)) {
      puzzle[side][index] = all[side][index];
    }
  }
  const anchors = [2, 3, 4][level - 1];
  for (const index of permutation(next, n * n).slice(0, anchors))
    puzzle.givens[index] = solution[index];
  return { puzzle, solution };
}

export function validDraftGrid(puzzle, grid) {
  const { size: n, givens } = puzzle ?? {};
  if (!SIZES.includes(n) || !Array.isArray(givens) || !Array.isArray(grid))
    return false;
  if (givens.length !== n * n || grid.length !== n * n) return false;
  return Array.from(grid).every(
    (digit, i) =>
      Number.isInteger(digit) &&
      digit >= 0 &&
      digit <= n &&
      (givens[i] === 0 || givens[i] === digit),
  );
}

export function validPuzzle(puzzle) {
  const { level, size: n, top, bottom, left, right, givens } = puzzle ?? {};
  if (!Number.isInteger(level) || SIZES[level - 1] !== n) return false;
  if (
    ![top, bottom, left, right].every(
      (clues) =>
        Array.isArray(clues) &&
        clues.length === n &&
        Array.from(clues).every(
          (clue) => Number.isInteger(clue) && clue >= 0 && clue <= n,
        ),
    ) ||
    !validDraftGrid(puzzle, givens)
  )
    return false;
  if (![top, bottom, left, right].some((clues) => clues.some(Boolean)))
    return false;
  const rows = Array(n).fill(0);
  const cols = Array(n).fill(0);
  for (let i = 0; i < givens.length; i++) {
    const digit = givens[i];
    if (!digit) continue;
    const bit = 1 << digit;
    const row = Math.floor(i / n);
    const col = i % n;
    if ((rows[row] | cols[col]) & bit) return false;
    rows[row] |= bit;
    cols[col] |= bit;
  }
  // A clue of one forces the nearest tower to be the tallest.
  for (let i = 0; i < n; i++) {
    if (top[i] === 1 && givens[i] && givens[i] !== n) return false;
    const bottomCell = givens[(n - 1) * n + i];
    if (bottom[i] === 1 && bottomCell && bottomCell !== n) return false;
    const leftCell = givens[i * n];
    if (left[i] === 1 && leftCell && leftCell !== n) return false;
    const rightCell = givens[i * n + n - 1];
    if (right[i] === 1 && rightCell && rightCell !== n) return false;
  }
  return true;
}

export function verify(puzzle, grid) {
  if (
    !validPuzzle(puzzle) ||
    !Array.isArray(grid) ||
    grid.length !== puzzle.size ** 2
  )
    return false;
  const { size: n, givens } = puzzle;
  const rows = Array(n).fill(0);
  const cols = Array(n).fill(0);
  for (let i = 0; i < grid.length; i++) {
    const digit = grid[i];
    if (!Number.isInteger(digit) || digit < 1 || digit > n) return false;
    const bit = 1 << digit;
    const row = Math.floor(i / n);
    const col = i % n;
    if ((rows[row] | cols[col]) & bit) return false;
    if (givens[i] && givens[i] !== digit) return false;
    rows[row] |= bit;
    cols[col] |= bit;
  }
  for (const [side, vertical, reverse] of [
    ['top', true, false],
    ['bottom', true, true],
    ['left', false, false],
    ['right', false, true],
  ]) {
    for (let i = 0; i < n; i++) {
      const clue = puzzle[side][i];
      if (clue && visible(line(grid, n, i, vertical, reverse)) !== clue)
        return false;
    }
  }
  return true;
}

function markLineDuplicates(grid, n, duplicates, vertical, index) {
  const seen = new Map();
  for (let i = 0; i < n; i++) {
    const cell = vertical ? i * n + index : index * n + i;
    const value = grid[cell];
    if (!value) continue;
    if (seen.has(value)) {
      duplicates.add(cell);
      duplicates.add(seen.get(value));
    } else seen.set(value, cell);
  }
}

export function analyze(puzzle, grid) {
  if (!validPuzzle(puzzle))
    return {
      filled: 0,
      total: 0,
      duplicates: new Set(),
      conflicts: new Set(),
      clues: [],
      solved: false,
    };
  const n = puzzle.size;
  const safeGrid = Array.isArray(grid) ? grid : [];
  const editable = puzzle.givens.reduce((total, value) => total + !value, 0);
  const filled = puzzle.givens.reduce(
    (total, value, i) => total + (!value && safeGrid[i] ? 1 : 0),
    0,
  );
  const duplicates = new Set();
  for (let i = 0; i < n; i++) {
    markLineDuplicates(safeGrid, n, duplicates, false, i);
    markLineDuplicates(safeGrid, n, duplicates, true, i);
  }
  const clues = [];
  const conflicts = new Set(duplicates);
  for (const [side, vertical, reverse] of [
    ['top', true, false],
    ['bottom', true, true],
    ['left', false, false],
    ['right', false, true],
  ]) {
    for (let i = 0; i < n; i++) {
      const value = puzzle[side][i];
      if (!value) continue;
      const values = line(safeGrid, n, i, vertical, reverse);
      const complete = values.every(
        (digit) => Number.isInteger(digit) && digit > 0,
      );
      const status = complete
        ? visible(values) === value
          ? 'satisfied'
          : 'violated'
        : 'pending';
      const cells = Array.from({ length: n }, (_, j) => {
        const at = reverse ? n - 1 - j : j;
        return vertical ? at * n + i : i * n + at;
      });
      if (status === 'violated') cells.forEach((cell) => conflicts.add(cell));
      clues.push({ side, index: i, value, status, cells });
    }
  }
  return {
    filled,
    total: editable,
    duplicates,
    conflicts,
    clues,
    solved:
      filled === editable && conflicts.size === 0 && verify(puzzle, safeGrid),
  };
}
