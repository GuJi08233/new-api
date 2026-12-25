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
export const EMPTY = 0;
export const BLACK = 1;
export const CROSS = 2;

export function neighborhood(n, index) {
  const row = Math.floor(index / n);
  const col = index % n;
  const cells = [];
  for (let y = Math.max(0, row - 1); y <= Math.min(n - 1, row + 1); y++) {
    for (let x = Math.max(0, col - 1); x <= Math.min(n - 1, col + 1); x++) {
      cells.push(y * n + x);
    }
  }
  return cells;
}

// Mirrors pkg/mosaic for golden vectors only. Live games receive clues
// from the server and have no seed or reference solution.
export function generate(difficulty, seed) {
  if (
    !Number.isInteger(difficulty) ||
    difficulty < 1 ||
    difficulty > SIZES.length ||
    !Number.isInteger(seed) ||
    seed < 0 ||
    seed > 0xffffffff
  )
    return null;
  const size = SIZES[difficulty - 1];
  const total = size * size;
  const solution = Array(total).fill(-1);
  const clues = Array(total).fill(-1);
  const pick = (limit) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor((seed * limit) / 0x100000000);
  };
  const order = [];
  const areas = solution.map((_, i) => {
    const j = pick(i + 1);
    order[i] = order[j];
    order[j] = i;
    return neighborhood(size, i);
  });

  let filled = 0;
  let black = 0;
  let count = 0;
  while (filled < total) {
    for (const i of order) {
      if (clues[i] >= 0) continue;
      const area = areas[i];
      const unknown = area.filter((k) => solution[k] === -1);
      const length = unknown.length;
      if (!length || length > (filled ? 3 : 4)) continue;
      const dark = area.filter((k) => solution[k] === BLACK).length;
      const known = area.length - length;
      let color = pick(2);
      if (known && !dark) color = BLACK;
      else if (known && dark === known) color = EMPTY;
      if ((black + length) * 100 > total * 65) color = EMPTY;
      else if ((filled - black + length) * 100 > total * 60) color = BLACK;
      for (const k of unknown) solution[k] = color;
      clues[i] = dark + color * length;
      filled += length;
      black += color * length;
      count++;
      break;
    }
  }
  const minCluePercent = [56, 48, 40][difficulty - 1];
  for (const i of order) {
    if (count * 100 >= total * minCluePercent) break;
    if (clues[i] === -1) {
      clues[i] = areas[i].reduce((sum, k) => sum + solution[k], 0);
      count++;
    }
  }
  return { puzzle: { difficulty, size, clues }, solution };
}

export function validPuzzle(puzzle) {
  const { difficulty, size, clues } = puzzle ?? {};
  if (
    !Number.isInteger(difficulty) ||
    !Number.isInteger(size) ||
    size !== SIZES[difficulty - 1] ||
    !Array.isArray(clues) ||
    clues.length !== size * size
  )
    return false;
  let hasClue = false;
  for (const [i, clue] of clues.entries()) {
    if (clue === -1) continue;
    if (
      !Number.isInteger(clue) ||
      clue < 0 ||
      clue > neighborhood(size, i).length
    )
      return false;
    hasClue = true;
  }
  return hasClue;
}

export function validDraftGrid(puzzle, grid) {
  if (!Array.isArray(grid) || grid.length !== puzzle.size * puzzle.size)
    return false;
  for (const v of grid) {
    if (!Object.is(v, EMPTY) && v !== BLACK && v !== CROSS) return false;
  }
  return true;
}

// Count ink, never blank annotations. Keep zero clues active even when
// every surrounding cell is still untouched.
export function analyze(puzzle, grid) {
  const counts = [];
  let matched = 0;
  let excess = 0;
  let total = 0;
  if (validPuzzle(puzzle) && validDraftGrid(puzzle, grid)) {
    for (const [i, clue] of puzzle.clues.entries()) {
      if (clue < 0) continue;
      let ink = 0;
      for (const k of neighborhood(puzzle.size, i)) {
        if (grid[k] === BLACK) ink++;
      }
      counts[i] = ink;
      total++;
      if (ink === clue) matched++;
      if (ink > clue) excess++;
    }
  }
  return {
    counts,
    matched,
    excess,
    total,
    solved: total > 0 && matched === total,
  };
}

export function verify(puzzle, grid) {
  return analyze(puzzle, grid).solved && !grid.includes(CROSS);
}
