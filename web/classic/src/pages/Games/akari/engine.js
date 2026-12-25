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

export const SIZES = [7, 8, 9];
export const WHITE = -2;
export const PLAIN_WALL = -1;
export const FLOOR = WHITE;
export const WALL = PLAIN_WALL;
export const EMPTY = 0;
export const BULB = 1;
export const MARK = 2;

export function adjacent(n, index) {
  const row = Math.floor(index / n);
  const col = index % n;
  return [row > 0 ? index - n : -1, row + 1 < n ? index + n : -1, col > 0 ? index - 1 : -1, col + 1 < n ? index + 1 : -1].filter((value) => value >= 0);
}
function adjacentCount(n, index) { return adjacent(n, index).length; }
function adjacentBulbs(n, index, bulbs) { return adjacent(n, index).reduce((sum, cell) => sum + (bulbs[cell] === BULB ? 1 : 0), 0); }
function visibleBulb(puzzle, bulbs, index) {
  if (bulbs[index] === BULB) return true;
  const n = puzzle.size;
  const row = Math.floor(index / n);
  const col = index % n;
  for (let r = row - 1; r >= 0 && puzzle.walls[r * n + col] === WHITE; r--) if (bulbs[r * n + col] === BULB) return true;
  for (let r = row + 1; r < n && puzzle.walls[r * n + col] === WHITE; r++) if (bulbs[r * n + col] === BULB) return true;
  for (let c = col - 1; c >= 0 && puzzle.walls[row * n + c] === WHITE; c--) if (bulbs[row * n + c] === BULB) return true;
  for (let c = col + 1; c < n && puzzle.walls[row * n + c] === WHITE; c++) if (bulbs[row * n + c] === BULB) return true;
  return false;
}

export function validPuzzle(puzzle) {
  const level = puzzle?.level;
  const n = puzzle?.size;
  const walls = puzzle?.walls;
  if (!Number.isInteger(level) || level < 1 || level > SIZES.length || n !== SIZES[level - 1] || !Array.isArray(walls) || walls.length !== n * n) return false;
  let white = 0, wall = 0, clues = 0;
  for (const [index, value] of walls.entries()) {
    if (value === WHITE) white++;
    else if (value === PLAIN_WALL) wall++;
    else if (Number.isInteger(value) && value >= 0 && value <= 4) {
      wall++; clues++;
      if (value > adjacentCount(n, index)) return false;
    } else return false;
  }
  return white > 0 && wall > 0 && clues > 0;
}

export function validDraftGrid(puzzle, grid) {
  return validPuzzle(puzzle) && Array.isArray(grid) && grid.length === puzzle.size * puzzle.size && grid.every((value, index) => (value === EMPTY || value === BULB || value === MARK) && (value !== BULB || puzzle.walls[index] === WHITE));
}

export function analyze(puzzle, grid) {
  const lit = [], conflicts = [], clueCounts = [];
  let litCount = 0, clueMatched = 0, clueTotal = 0, clueOver = 0;
  if (!validDraftGrid(puzzle, grid)) return { lit, conflicts, clueCounts, litCount, clueMatched, clueTotal, clueOver, solved: false };
  const n = puzzle.size;
  for (let i = 0; i < grid.length; i++) if (puzzle.walls[i] === WHITE && visibleBulb(puzzle, grid, i)) { lit[i] = true; litCount++; }
  for (let i = 0; i < grid.length; i++) {
    if (grid[i] !== BULB) continue;
    const row = Math.floor(i / n), col = i % n;
    for (let r = row - 1; r >= 0 && puzzle.walls[r * n + col] === WHITE; r--) if (grid[r * n + col] === BULB) conflicts[i] = conflicts[r * n + col] = true;
    for (let r = row + 1; r < n && puzzle.walls[r * n + col] === WHITE; r++) if (grid[r * n + col] === BULB) conflicts[i] = conflicts[r * n + col] = true;
    for (let c = col - 1; c >= 0 && puzzle.walls[row * n + c] === WHITE; c--) if (grid[row * n + c] === BULB) conflicts[i] = conflicts[row * n + c] = true;
    for (let c = col + 1; c < n && puzzle.walls[row * n + c] === WHITE; c++) if (grid[row * n + c] === BULB) conflicts[i] = conflicts[row * n + c] = true;
  }
  for (const [index, value] of puzzle.walls.entries()) {
    if (value < 0) continue;
    const count = adjacentBulbs(n, index, grid);
    clueCounts[index] = count; clueTotal++;
    if (count === value) clueMatched++;
    if (count > value) clueOver++;
  }
  const floorCount = puzzle.walls.filter((value) => value === WHITE).length;
  return { lit, conflicts, clueCounts, litCount, clueMatched, clueTotal, clueOver, solved: litCount === floorCount && clueMatched === clueTotal && !conflicts.some(Boolean) };
}
export function verify(puzzle, bulbs) {
  if (!validPuzzle(puzzle) || !Array.isArray(bulbs) || bulbs.length !== puzzle.size * puzzle.size || bulbs.some((value, index) => (value !== EMPTY && value !== BULB) || (value === BULB && puzzle.walls[index] !== WHITE))) return false;
  return analyze(puzzle, bulbs).solved;
}
function makeRandom(seed) {
  return { next(limit) { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return Math.floor((seed * limit) / 0x100000000); }, permutation(length) { const order = []; for (let i = 0; i < length; i++) { const j = this.next(i + 1); order[i] = order[j]; order[j] = i; } return order; } };
}
export function generate(level, seed) {
  if (!Number.isInteger(level) || level < 1 || level > SIZES.length || !Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) return null;
  const n = SIZES[level - 1], total = n * n, rng = makeRandom(seed >>> 0);
  const cols = rng.permutation(n), solution = Array(total).fill(EMPTY);
  cols.forEach((col, row) => { solution[row * n + col] = BULB; });
  const walls = Array(total).fill(WHITE), order = rng.permutation(total), target = Math.floor((total * (18 + level * 4)) / 100);
  let added = 0;
  for (const index of order) {
    if (solution[index] === BULB) continue;
    walls[index] = adjacentBulbs(n, index, solution);
    if (verify({ level, size: n, walls }, solution)) { walls[index] = PLAIN_WALL; added++; if (added >= target) break; } else walls[index] = WHITE;
  }
  const wallOrder = walls.flatMap((value, index) => value === PLAIN_WALL ? [index] : []);
  for (const index of wallOrder) if (rng.next(100) < 28 + level * 17) walls[index] = adjacentBulbs(n, index, solution);
  let clueCount = walls.filter((value) => value >= 0).length;
  for (const index of wallOrder) {
    if (clueCount >= level + 1) break;
    if (walls[index] === PLAIN_WALL) { walls[index] = adjacentBulbs(n, index, solution); clueCount++; }
  }
  if (!walls.some((value) => value >= 0) && wallOrder.length) walls[wallOrder[0]] = adjacentBulbs(n, wallOrder[0], solution);
  return { puzzle: { level, size: n, walls }, solution };
}
