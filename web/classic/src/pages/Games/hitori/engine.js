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
export const BLANK = 0;
export const BLACK = 1;
export const CIRCLE = 2;

export function validPuzzle(puzzle) {
  const { grid, size, difficulty } = puzzle ?? {};
  if (
    !SIZES.includes(size) ||
    !Array.isArray(grid) ||
    grid.length !== size * size
  )
    return false;
  if (difficulty !== undefined && difficulty !== SIZES.indexOf(size) + 1)
    return false;
  for (const d of grid) {
    if (!Number.isInteger(d) || d < 1 || d > size) return false;
  }
  return true;
}

export function validMarks(marks, length) {
  if (!Array.isArray(marks) || marks.length !== length) return false;
  for (const value of marks) {
    if (value !== BLANK && value !== BLACK && value !== CIRCLE) return false;
  }
  return true;
}

function neighbors(i, n) {
  const result = [];
  if (i >= n) result.push(i - n);
  if (i + n < n * n) result.push(i + n);
  if (i % n) result.push(i - 1);
  if (i % n < n - 1) result.push(i + 1);
  return result;
}

function whiteRegions(marks, n) {
  const seen = new Set();
  const regions = [];
  for (let i = 0; i < marks.length; i++) {
    if (marks[i] === BLACK || seen.has(i)) continue;
    const region = [i];
    seen.add(i);
    for (const cell of region) {
      for (const next of neighbors(cell, n)) {
        if (marks[next] === BLACK || seen.has(next)) continue;
        seen.add(next);
        region.push(next);
      }
    }
    regions.push(region);
  }
  return regions;
}

// Circles are notes on white cells. Mark every conflicting cell, including
// the first instance of a digit that occurs three or more times.
export function analyze(puzzle, marks) {
  if (!validPuzzle(puzzle) || !validMarks(marks, puzzle.grid.length))
    return null;
  const { grid, size: n } = puzzle;
  const duplicates = new Set();
  const adjacent = new Set();
  const rows = new Map();
  const columns = new Map();
  let black = 0;
  for (const [i, value] of grid.entries()) {
    if (marks[i] === BLACK) {
      black++;
      if (neighbors(i, n).some((j) => marks[j] === BLACK)) adjacent.add(i);
      continue;
    }
    const row = Math.floor(i / n) * n + value;
    const col = (i % n) * n + value;
    if (rows.has(row)) duplicates.add(rows.get(row)).add(i);
    if (columns.has(col)) duplicates.add(columns.get(col)).add(i);
    rows.set(row, i);
    columns.set(col, i);
  }
  const regions = whiteRegions(marks, n);
  // Highlight the smaller fragments so that a split near a corner is visible.
  regions.sort((a, b) => b.length - a.length);
  const isolated = new Set(regions.slice(1).flat());
  return {
    black,
    duplicates,
    adjacent,
    isolated,
    regions: regions.length,
    solved: !duplicates.size && !adjacent.size && regions.length === 1,
  };
}

export function verify(puzzle, cells) {
  if (!Array.isArray(cells)) return false;
  for (const v of cells) {
    if (!Object.is(v, 0) && v !== 1) return false;
  }
  return analyze(puzzle, cells)?.solved === true;
}

// Cross-language fixture generator. Live rounds use only the server's grid.
export function generate(difficulty, seed) {
  if (
    !Number.isInteger(difficulty) ||
    !Number.isInteger(seed) ||
    seed < 0 ||
    seed > 0xffffffff
  )
    return null;
  const n = SIZES[difficulty - 1];
  if (!n) return null;
  const index = (limit) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor((seed * limit) / 2 ** 32);
  };
  const permutation = (length) => {
    const order = [];
    for (let i = 0; i < length; i++) {
      const j = index(i + 1);
      order[i] = order[j];
      order[j] = i;
    }
    return order;
  };
  const rows = permutation(n);
  const cols = permutation(n);
  const digits = permutation(n);
  const grid = Array.from(
    { length: n * n },
    (_, i) => 1 + digits[(rows[Math.floor(i / n)] + cols[i % n]) % n],
  );
  const solution = Array(n * n).fill(0);
  const order = permutation(n * n);
  const target = Math.floor((n * n) / 4);
  let black = 0;
  for (const i of order) {
    if (neighbors(i, n).some((j) => solution[j])) continue;
    solution[i] = 1;
    if (whiteRegions(solution, n).length !== 1) {
      solution[i] = 0;
      continue;
    }
    if (++black === target) break;
  }
  if (black < target) {
    solution.fill(0);
    const spaced = order.filter(
      (i) => !(Math.floor(i / n) % 2) && !((i % n) % 2),
    );
    for (const i of spaced.slice(0, target)) solution[i] = 1;
  }
  let rowRepeat = false;
  let colRepeat = false;
  for (let i = 0; i < grid.length; i++) {
    if (!solution[i]) continue;
    const choices = [];
    for (let k = 0; k < n; k++) {
      const row = Math.floor(i / n) * n + k;
      const col = k * n + (i % n);
      if (!solution[row]) choices.push(row);
      if (!solution[col]) choices.push(col);
    }
    grid[i] = grid[choices[index(choices.length)]];
    for (const j of choices) {
      if (grid[j] !== grid[i]) continue;
      rowRepeat ||= Math.floor(i / n) === Math.floor(j / n);
      colRepeat ||= i % n === j % n;
    }
  }
  if (!rowRepeat || !colRepeat) {
    const i = solution.indexOf(1);
    let step = colRepeat ? 1 : n;
    if (Math.floor(i / step) % n === n - 1) step = -step;
    grid[i] = grid[i + step];
  }
  return { puzzle: { difficulty, size: n, grid }, solution };
}
