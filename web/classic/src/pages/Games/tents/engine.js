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
export const SIZES = [6, 7, 8];
export const TENT_COUNTS = [7, 10, 13];
export const EMPTY = 0;
export const TENT = 1;
export const GRASS = 2;

function adjacent(a, b, n) {
  return (
    Math.abs(Math.floor(a / n) - Math.floor(b / n)) <= 1 &&
    Math.abs((a % n) - (b % n)) <= 1
  );
}

function orthogonal(a, b, n) {
  return (
    Math.abs(Math.floor(a / n) - Math.floor(b / n)) +
      Math.abs((a % n) - (b % n)) ===
    1
  );
}

function randomShuffle(values, pick) {
  for (let i = 0; i < values.length; i += 1) {
    const j = pick(i + 1);
    [values[i], values[j]] = [values[j], values[i]];
  }
  return values;
}

// Mirrors pkg/tents. Live rounds receive public clues and never receive seed.
export function generate(level, initialSeed) {
  if (
    !Number.isInteger(level) ||
    level < 1 ||
    level > SIZES.length ||
    !Number.isInteger(initialSeed) ||
    initialSeed < 0 ||
    initialSeed > 0xffffffff
  )
    return null;
  let seed = initialSeed >>> 0;
  const pick = (limit) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor((seed * limit) / 0x100000000);
  };
  const size = SIZES[level - 1];
  const candidates = [];
  for (let row = 0; row < size; row += 2) {
    for (let col = 0; col + 1 < size; col += 2)
      candidates.push(row * size + col);
  }
  randomShuffle(candidates, pick);
  const chosen = candidates
    .slice(0, TENT_COUNTS[level - 1])
    .sort((a, b) => a - b);
  const tentSet = new Set(chosen);
  const choices = chosen.map((tent) => {
    const row = Math.floor(tent / size);
    const col = tent % size;
    const cells = [-size, size, -1, 1]
      .map((delta) => tent + delta)
      .filter((cell, i) => {
        const delta = [-size, size, -1, 1][i];
        return (
          cell >= 0 &&
          cell < size * size &&
          !(delta === -1 && col === 0) &&
          !(delta === 1 && col === size - 1) &&
          !tentSet.has(cell) &&
          (cell === tent - size ||
            cell === tent + size ||
            (Math.floor(cell / size) === row && Math.abs(cell - tent) === 1))
        );
      });
    return randomShuffle(cells, pick);
  });
  const matchedTent = Array(size * size).fill(-1);
  const assign = (tent, seen) => {
    for (const tree of choices[tent]) {
      if (seen[tree]) continue;
      seen[tree] = true;
      if (matchedTent[tree] < 0 || assign(matchedTent[tree], seen)) {
        matchedTent[tree] = tent;
        return true;
      }
    }
    return false;
  };
  for (let i = 0; i < chosen.length; i += 1) {
    if (!assign(i, Array(size * size).fill(false))) return null;
  }
  const trees = chosen.map((_, i) =>
    matchedTent.findIndex((tent) => tent === i),
  );
  const order = randomShuffle(
    trees.map((_, i) => i),
    pick,
  );
  const visibleTrees = order.map((i) => trees[i]);
  const rowClues = Array(size).fill(0);
  const colClues = Array(size).fill(0);
  const solution = Array(size * size).fill(0);
  for (const tent of chosen) {
    solution[tent] = TENT;
    rowClues[Math.floor(tent / size)] += 1;
    colClues[tent % size] += 1;
  }
  return {
    puzzle: {
      level,
      size,
      trees: visibleTrees,
      row_clues: rowClues,
      col_clues: colClues,
    },
    solution,
  };
}

export function validPuzzle(puzzle) {
  const { level, size, trees, row_clues: rows, col_clues: cols } = puzzle ?? {};
  if (
    !Number.isInteger(level) ||
    level < 1 ||
    level > SIZES.length ||
    size !== SIZES[level - 1] ||
    !Array.isArray(trees) ||
    trees.length === 0 ||
    trees.length > size * size ||
    !Array.isArray(rows) ||
    rows.length !== size ||
    !Array.isArray(cols) ||
    cols.length !== size
  )
    return false;
  const seen = new Set();
  for (const tree of trees) {
    if (
      !Number.isInteger(tree) ||
      tree < 0 ||
      tree >= size * size ||
      seen.has(tree)
    )
      return false;
    seen.add(tree);
  }
  return (
    [...rows, ...cols].every(
      (clue) => Number.isInteger(clue) && clue >= 0 && clue <= size,
    ) &&
    rows.reduce((sum, clue) => sum + clue, 0) === trees.length &&
    cols.reduce((sum, clue) => sum + clue, 0) === trees.length
  );
}

export function validDraftGrid(puzzle, grid) {
  return (
    validPuzzle(puzzle) &&
    Array.isArray(grid) &&
    grid.length === puzzle.size * puzzle.size &&
    grid.every((value) => value === EMPTY || value === TENT || value === GRASS)
  );
}

function asTentSet(puzzle, placed) {
  if (!Array.isArray(placed)) return null;
  const total = puzzle.size * puzzle.size;
  const tents = new Set();
  if (placed.length === total) {
    if (!placed.every((value) => value === 0 || value === 1)) return null;
    placed.forEach((value, cell) => value && tents.add(cell));
  } else {
    if (placed.length !== puzzle.trees.length) return null;
    for (const cell of placed) {
      if (
        !Number.isInteger(cell) ||
        cell < 0 ||
        cell >= total ||
        tents.has(cell)
      )
        return null;
      tents.add(cell);
    }
  }
  return tents;
}

function hasPerfectMatching(puzzle, tentSet) {
  const matching = Array(puzzle.trees.length).fill(-1);
  const visit = (tent, seen) => {
    for (let i = 0; i < puzzle.trees.length; i += 1) {
      if (!orthogonal(tent, puzzle.trees[i], puzzle.size) || seen[i]) continue;
      seen[i] = true;
      if (matching[i] < 0 || visit(matching[i], seen)) {
        matching[i] = tent;
        return true;
      }
    }
    return false;
  };
  let count = 0;
  for (const tent of tentSet)
    if (visit(tent, Array(puzzle.trees.length).fill(false))) count += 1;
  return count === puzzle.trees.length;
}

export function analyze(puzzle, grid) {
  const result = {
    rowCounts: [],
    colCounts: [],
    collisions: [],
    orphanTents: [],
    matchedRows: 0,
    matchedCols: 0,
    solved: false,
  };
  if (!validDraftGrid(puzzle, grid)) return result;
  const n = puzzle.size;
  result.rowCounts = Array(n).fill(0);
  result.colCounts = Array(n).fill(0);
  const trees = new Set(puzzle.trees);
  const collisionSet = new Set();
  const orphanSet = new Set();
  for (let cell = 0; cell < grid.length; cell += 1) {
    if (grid[cell] !== TENT) continue;
    const row = Math.floor(cell / n);
    result.rowCounts[row] += 1;
    result.colCounts[cell % n] += 1;
    if (trees.has(cell)) orphanSet.add(cell);
    for (let other = 0; other < cell; other += 1) {
      if (grid[other] === TENT && adjacent(cell, other, n))
        collisionSet.add(cell);
    }
    if (!puzzle.trees.some((tree) => orthogonal(cell, tree, n)))
      orphanSet.add(cell);
  }
  result.collisions = [...collisionSet];
  result.orphanTents = [...orphanSet];
  result.matchedRows = result.rowCounts.filter(
    (value, i) => value === puzzle.row_clues[i],
  ).length;
  result.matchedCols = result.colCounts.filter(
    (value, i) => value === puzzle.col_clues[i],
  ).length;
  result.solved = verify(puzzle, grid);
  return result;
}

export function verify(puzzle, placed) {
  if (!validPuzzle(puzzle)) return false;
  const tentSet = asTentSet(puzzle, placed);
  if (!tentSet || tentSet.size !== puzzle.trees.length) return false;
  const treeSet = new Set(puzzle.trees);
  for (const tent of tentSet) {
    if (treeSet.has(tent)) return false;
    for (const other of tentSet)
      if (other !== tent && adjacent(tent, other, puzzle.size)) return false;
  }
  const rows = Array(puzzle.size).fill(0);
  const cols = Array(puzzle.size).fill(0);
  for (const tent of tentSet) {
    rows[Math.floor(tent / puzzle.size)] += 1;
    cols[tent % puzzle.size] += 1;
  }
  if (!rows.every((value, i) => value === puzzle.row_clues[i])) return false;
  if (!cols.every((value, i) => value === puzzle.col_clues[i])) return false;
  return hasPerfectMatching(puzzle, tentSet);
}
