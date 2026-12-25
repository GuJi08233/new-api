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

import { lightsMinimum } from '../common/lightsout';

export const MAX_MOVES = 256;
export const LEVELS = [
  { size: 4, min: 4, max: 6, lit: 3 },
  { size: 5, min: 6, max: 10, lit: 1 },
  { size: 5, min: 10, max: 15, lit: 8 },
];

export function validPuzzle(puzzle) {
  if (!Number.isInteger(puzzle?.difficulty)) return false;
  const level = LEVELS[puzzle.difficulty - 1];
  const { size, par, grid } = puzzle;
  if (
    !level ||
    size !== level.size ||
    !Number.isInteger(par) ||
    par < level.min ||
    par > level.max ||
    !Array.isArray(grid) ||
    grid.length !== size * size
  )
    return false;
  let lit = 0;
  for (const lamp of grid) {
    if (typeof lamp !== 'boolean') return false;
    if (lamp) lit++;
  }
  return lit >= level.lit;
}

// Moves are zero-based row-major indices, just like the wire grid.
function toggle(grid, size, i) {
  grid[i] = !grid[i];
  if (i % size) grid[i - 1] = !grid[i - 1];
  if (i % size < size - 1) grid[i + 1] = !grid[i + 1];
  if (i >= size) grid[i - size] = !grid[i - size];
  if (i + size < grid.length) grid[i + size] = !grid[i + size];
}

// Drafts only contain presses. Never restore an untrusted final board.
export function replay(puzzle, moves) {
  if (!validPuzzle(puzzle) || !Array.isArray(moves) || moves.length > MAX_MOVES)
    return null;
  const grid = puzzle.grid.slice();
  for (const i of moves) {
    if (!Number.isInteger(i) || i < 0 || i >= grid.length) return null;
    toggle(grid, puzzle.size, i);
  }
  return grid;
}

export function verify(puzzle, moves) {
  const grid = replay(puzzle, moves);
  return grid !== null && !grid.includes(true);
}

// Golden-vector parity with Go. Live rounds only use the server's public
// grid. Neither the seed nor this witness is needed by the game component.
export function generate(difficulty, seed) {
  if (
    !Number.isInteger(difficulty) ||
    !Number.isInteger(seed) ||
    seed < 0 ||
    seed > 0xffffffff
  )
    return null;
  const level = LEVELS[difficulty - 1];
  if (!level) return null;
  const { size, min, max } = level;
  let state = seed;
  const index = (n) => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return Math.floor((state * n) / 0x100000000);
  };
  for (let attempt = 0; ; attempt++) {
    if (attempt === 32) state = 0;
    const order = [];
    for (let i = 0; i < size * size; i++) {
      const j = index(i + 1);
      order[i] = order[j];
      order[j] = i;
    }
    const par = min + index(max - min + 1);
    const solution = order.slice(0, par);
    const grid = Array(size * size).fill(false);
    for (const cell of solution) toggle(grid, size, cell);
    const puzzle = { difficulty, size, grid, par };
    if (
      attempt === 32 ||
      (validPuzzle(puzzle) && lightsMinimum(grid, size) >= min)
    )
      return { puzzle, solution };
  }
}
