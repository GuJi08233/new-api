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

export const SIZES = [5, 7, 9];

const TEMPLATES = {
  5: '.###....#..#....#.#..#.#.',
  7: [
    '#..#.#.',
    '.#...#.',
    '...###.',
    '#.#..#.',
    '...#...',
    '.#.#.#.',
    '.#...##',
  ].join(''),
  9: [
    '.........',
    '.#.#.#.#.',
    '.#..##...',
    '#.#....#.',
    '#.#.#.#..',
    '.......#.',
    '#.#.##...',
    '#......#.',
    '##.###...',
  ].join(''),
};

function transformCell(size, transform, row, col) {
  switch (transform) {
    case 1:
      return [col, size - 1 - row];
    case 2:
      return [size - 1 - row, size - 1 - col];
    case 3:
      return [size - 1 - col, row];
    case 4:
      return [row, size - 1 - col];
    case 5:
      return [size - 1 - row, col];
    case 6:
      return [col, row];
    case 7:
      return [size - 1 - col, size - 1 - row];
    default:
      return [row, col];
  }
}

function adjacent(size, cell) {
  const row = Math.floor(cell / size);
  const col = cell % size;
  return [
    row > 0 ? cell - size : -1,
    row + 1 < size ? cell + size : -1,
    col > 0 ? cell - 1 : -1,
    col + 1 < size ? cell + 1 : -1,
  ].filter((next) => next >= 0);
}

function islandClues(cells, size) {
  const clues = Array(size * size).fill(-1);
  const seen = Array(cells.length).fill(false);
  for (let start = 0; start < cells.length; start++) {
    if (!cells[start] || seen[start]) continue;
    const queue = [start];
    const component = [];
    seen[start] = true;
    for (let head = 0; head < queue.length; head++) {
      const cell = queue[head];
      component.push(cell);
      for (const next of adjacent(size, cell)) {
        if (cells[next] && !seen[next]) {
          seen[next] = true;
          queue.push(next);
        }
      }
    }
    clues[component[0]] = component.length;
  }
  return clues;
}

function transformedCells(difficulty, seed) {
  const size = SIZES[difficulty - 1];
  const pattern = TEMPLATES[size];
  if (!pattern) return null;
  const cells = Array(size * size).fill(false);
  const transform = seed % 8;
  for (let index = 0; index < pattern.length; index++) {
    if (pattern[index] !== '#') continue;
    const row = Math.floor(index / size);
    const col = index % size;
    const [nextRow, nextCol] = transformCell(size, transform, row, col);
    cells[nextRow * size + nextCol] = true;
  }
  return cells;
}

// This mirrors pkg/nurikabe exactly. The solution is returned for fixture
// parity tests only and is never included in a live API response.
export function generate(difficulty, seed) {
  if (
    !Number.isInteger(difficulty) ||
    difficulty < 1 ||
    difficulty > 3 ||
    !Number.isInteger(seed) ||
    seed < 0 ||
    seed > 0xffffffff
  )
    return null;
  const size = SIZES[difficulty - 1];
  const cells = transformedCells(difficulty, seed);
  return {
    puzzle: { difficulty, size, clues: islandClues(cells, size) },
    solution: { cells },
  };
}

export function validPuzzle(puzzle) {
  const { size, difficulty, clues } = puzzle ?? {};
  if (
    !Number.isInteger(size) ||
    !Number.isInteger(difficulty) ||
    size !== SIZES[difficulty - 1] ||
    !Array.isArray(clues) ||
    clues.length !== size * size
  )
    return false;
  return (
    clues.some((clue) => clue > 0) &&
    clues.every(
      (clue) =>
        Number.isInteger(clue) &&
        clue !== 0 &&
        clue >= -1 &&
        clue <= size * size,
    )
  );
}

function connected(size, cells, wanted) {
  const start = cells.findIndex((cell) => cell === wanted);
  if (start < 0) return false;
  const seen = Array(cells.length).fill(false);
  const queue = [start];
  seen[start] = true;
  for (let head = 0; head < queue.length; head++) {
    for (const next of adjacent(size, queue[head])) {
      if (cells[next] === wanted && !seen[next]) {
        seen[next] = true;
        queue.push(next);
      }
    }
  }
  return queue.length === cells.filter((cell) => cell === wanted).length;
}

// Verify all four Nurikabe axioms. It accepts any legal solution, including a
// solution different from the deterministic generator's witness.
export function verify(puzzle, cells) {
  if (
    !validPuzzle(puzzle) ||
    !Array.isArray(cells) ||
    cells.length !== puzzle.size * puzzle.size ||
    cells.some((cell) => typeof cell !== 'boolean')
  )
    return false;
  const { size, clues } = puzzle;
  if (!clues.some((clue) => clue > 0)) return false;
  for (let i = 0; i < clues.length; i++) {
    if (clues[i] > 0 && !cells[i]) return false;
  }

  const seen = Array(cells.length).fill(false);
  for (let start = 0; start < cells.length; start++) {
    if (!cells[start] || seen[start]) continue;
    const queue = [start];
    seen[start] = true;
    let islandClueCount = 0;
    let islandClue = 0;
    for (let head = 0; head < queue.length; head++) {
      const cell = queue[head];
      if (clues[cell] > 0) {
        islandClueCount++;
        islandClue = clues[cell];
      }
      for (const next of adjacent(size, cell)) {
        if (cells[next] && !seen[next]) {
          seen[next] = true;
          queue.push(next);
        }
      }
    }
    if (islandClueCount !== 1 || islandClue !== queue.length) return false;
  }

  if (!cells.includes(false) || !connected(size, cells, false)) return false;
  for (let row = 0; row < size - 1; row++) {
    for (let col = 0; col < size - 1; col++) {
      const i = row * size + col;
      if (
        !cells[i] &&
        !cells[i + 1] &&
        !cells[i + size] &&
        !cells[i + size + 1]
      )
        return false;
    }
  }
  return true;
}

export function analyze(puzzle, marks) {
  const cells = marks.map((mark) => mark === 2);
  const blackCells = marks.map((mark) => mark === 1);
  const black = marks.filter((mark) => mark === 1).length;
  const white = marks.filter((mark) => mark === 2).length;
  const complete = marks.every((mark) => mark !== 0);
  const pool = [];
  for (let row = 0; row < puzzle.size - 1; row++) {
    for (let col = 0; col < puzzle.size - 1; col++) {
      const i = row * puzzle.size + col;
      if (
        marks[i] === 1 &&
        marks[i + 1] === 1 &&
        marks[i + puzzle.size] === 1 &&
        marks[i + puzzle.size + 1] === 1
      )
        pool.push(i);
    }
  }
  const seaConnected = black === 0 || connected(puzzle.size, blackCells, true);
  const islandStates = puzzle.clues.map((clue, index) => {
    if (clue < 1 || marks[index] !== 2) return 'open';
    const seen = new Set([index]);
    const queue = [index];
    let clueCount = 0;
    for (let head = 0; head < queue.length; head++) {
      const cell = queue[head];
      if (puzzle.clues[cell] > 0) clueCount++;
      for (const next of adjacent(puzzle.size, cell)) {
        if (marks[next] === 2 && !seen.has(next)) {
          seen.add(next);
          queue.push(next);
        }
      }
    }
    return clueCount === 1 && queue.length === clue ? 'complete' : 'open';
  });
  return {
    black,
    white,
    complete,
    pool,
    seaConnected,
    islandStates,
    solved: complete && verify(puzzle, cells),
  };
}
