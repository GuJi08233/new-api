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

// Same layouts as pkg/kakuro. The live game receives only the public cells.
const layouts = [
  ['######', '#..###', '#...##', '##...#', '###...', '####..'],
  ['#######', '#...###', '#...###', '##....#', '##....#', '####...', '####...'],
  [
    '########',
    '#..##..#',
    '#..#...#',
    '#.....##',
    '###...##',
    '###.....',
    '##...#..',
    '##..##..',
  ],
];
export const SIZES = layouts.map((layout) => layout.length);

function permutation(next, n) {
  const values = [];
  for (let i = 0; i < n; i++) {
    const j = next(i + 1);
    values[i] = values[j];
    values[j] = i;
  }
  return values;
}

function sumRun(row, col, n, white, grid, vertical) {
  let total = 0;
  while (row >= 0 && row < n && col >= 0 && col < n && white[row * n + col]) {
    total += grid[row * n + col];
    if (vertical) row += 1;
    else col += 1;
  }
  return total;
}

export function generate(difficulty, seed) {
  if (!Number.isInteger(difficulty) || difficulty < 1 || difficulty > 3)
    return null;
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) return null;
  const n = SIZES[difficulty - 1];
  const next = (limit) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor((seed * limit) / 0x100000000);
  };
  const rows = permutation(next, n);
  const cols = permutation(next, n);
  const digits = permutation(next, 9);
  const white = [...layouts[difficulty - 1].join('')].map(
    (cell) => cell === '.',
  );
  const solution = Array(n * n).fill(0);
  for (let row = 0; row < n; row += 1) {
    for (let col = 0; col < n; col += 1) {
      if (white[row * n + col])
        solution[row * n + col] = digits[(rows[row] + cols[col]) % 9] + 1;
    }
  }
  const cells = Array.from({ length: n * n }, (_, i) => ({
    kind: white[i] ? 'white' : 'black',
  }));
  for (let row = 0; row < n; row += 1) {
    for (let col = 0; col < n; col += 1) {
      const i = row * n + col;
      if (white[i]) continue;
      const cell = { kind: 'black' };
      if (col + 1 < n && white[i + 1]) {
        cell.kind = 'clue';
        cell.across = sumRun(row, col + 1, n, white, solution, false);
      }
      if (row + 1 < n && white[i + n]) {
        cell.kind = 'clue';
        cell.down = sumRun(row + 1, col, n, white, solution, true);
      }
      cells[i] = cell;
    }
  }
  return { puzzle: { difficulty, size: n, cells }, solution };
}

// Collect and validate runs together. Every run starts immediately after a
// non-white cell, including when the layout is missing a required clue.
function puzzleRuns(puzzle) {
  const { difficulty, size: n, cells } = puzzle ?? {};
  if (!Number.isInteger(difficulty) || n !== SIZES[difficulty - 1]) return null;
  if (!Array.isArray(cells) || cells.length !== n * n) return null;
  const runs = [];
  for (let i = 0; i < cells.length; i += 1) {
    const cell = cells[i];
    if (!cell || !['black', 'white', 'clue'].includes(cell.kind)) return null;
    const { across = 0, down = 0 } = cell;
    if (!Number.isInteger(across) || !Number.isInteger(down)) return null;
    if ((cell.kind === 'clue') !== (across !== 0 || down !== 0)) return null;
    if (cell.kind === 'white') {
      if (i < n || i % n === 0) return null;
      continue;
    }
    for (const vertical of [false, true]) {
      const target = vertical ? down : across;
      const step = vertical ? n : 1;
      const run = [];
      for (let j = i + step; j < cells.length; j += step) {
        if ((!vertical && j % n === 0) || cells[j]?.kind !== 'white') break;
        run.push(j);
      }
      const length = run.length;
      if (length === 0 && target === 0) continue;
      if (
        length < 2 ||
        length > 9 ||
        target < (length * (length + 1)) / 2 ||
        target > (length * (19 - length)) / 2
      )
        return null;
      runs.push({ clue: i, vertical, cells: run, target });
    }
  }
  return runs.length > 0 ? runs : null;
}

export function validPuzzle(puzzle) {
  return puzzleRuns(puzzle) !== null;
}

export function runForCell(puzzle, index, vertical) {
  return (
    puzzleRuns(puzzle)?.find(
      (run) => run.vertical === vertical && run.cells.includes(index),
    )?.cells ?? []
  );
}

// Drafts use zero for a blank. Only white squares may contain digits.
export function validDraftGrid(puzzle, grid) {
  if (!Array.isArray(grid) || grid.length !== puzzle.cells.length) return false;
  for (let i = 0; i < grid.length; i += 1) {
    if (puzzle.cells[i].kind !== 'white') {
      if (grid[i] !== 0) return false;
    } else if (!Number.isInteger(grid[i]) || grid[i] < 0 || grid[i] > 9) {
      return false;
    }
  }
  return true;
}

export function analyze(puzzle, grid) {
  const runs = puzzleRuns(puzzle);
  if (!runs || !validDraftGrid(puzzle, grid))
    return { solved: false, filled: 0, total: 0, conflicts: [], runs: [] };
  const conflicts = new Set();
  const total = puzzle.cells.filter((cell) => cell.kind === 'white').length;
  const filled = grid.filter(Boolean).length;
  for (const run of runs) {
    const seen = new Map();
    let sum = 0;
    let complete = true;
    for (const index of run.cells) {
      const value = grid[index];
      if (value === 0) {
        complete = false;
        continue;
      }
      if (seen.has(value)) {
        conflicts.add(index);
        conflicts.add(seen.get(value));
      }
      seen.set(value, index);
      sum += value;
    }
    run.sum = sum;
    run.complete = complete;
    run.exact =
      complete && sum === run.target && seen.size === run.cells.length;
    if (sum > run.target || (complete && sum !== run.target)) {
      for (const index of run.cells) conflicts.add(index);
    }
  }
  return {
    filled,
    total,
    conflicts: [...conflicts],
    runs,
    solved: filled === total && runs.every((run) => run.exact),
  };
}

export function verify(puzzle, grid) {
  return analyze(puzzle, grid).solved;
}
